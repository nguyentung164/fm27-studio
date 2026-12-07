use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock, RwLock};
use std::thread;
use std::time::Duration;
use unicode_normalization::UnicodeNormalization;

pub const LOCAL_IMAGE_SERVER_ADDR: &str = "127.0.0.1:27028";
const MAX_PNG_CACHE_ENTRIES: usize = 512;
const MAX_PNG_CACHE_BYTES: usize = 24 * 1024 * 1024;
const MAX_MISS_CACHE_ENTRIES: usize = 8192;
const MAX_USER_PACK_FILE_BYTES: u64 = 4 * 1024 * 1024;
const MAX_HTTP_HEADER_BYTES: usize = 8 * 1024;
const MAX_HTTP_BODY_BYTES: usize = 64 * 1024;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AssetPathConfig {
    #[serde(default, alias = "addrDataRoot")]
    pub custom_addr_data_root: String,
    #[serde(default, alias = "graphicsRoot")]
    pub custom_graphics_root: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetStatus {
    pub ok: bool,
    pub detected: bool,
    pub graphics_pack_detected: bool,
    pub addr_data_root: String,
    pub graphics_root: String,
    pub custom_addr_data_root: String,
    pub custom_graphics_root: String,
    pub generation: u64,
    pub indexed_clubs: usize,
    pub indexed_competitions: usize,
    pub indexed_players: usize,
    pub indexed_kits: usize,
    pub custom_faces: usize,
    pub custom_logos: usize,
    pub custom_kits: usize,
    pub cached_images: usize,
}

#[derive(Debug, Clone)]
struct BundleBlock {
    uncompressed_size: u32,
    compressed_size: u32,
    flags: u16,
    uncompressed_offset: u64,
    compressed_offset: u64,
}

#[derive(Debug, Clone)]
struct BundleMeta {
    path: PathBuf,
    data_start: u64,
    blocks: Vec<BundleBlock>,
}

#[derive(Debug, Clone)]
struct TextureEntry {
    bundle_idx: usize,
    width: u32,
    height: u32,
    tex_format: u32,
    stream_offset: u64, // Absolute offset within decompressed bundle data stream (includes resS node offset)
    stream_size: u32,
}

#[derive(Default)]
struct AssetIndex {
    addr_data_root: Option<PathBuf>,
    graphics_root: Option<PathBuf>,
    bundles: Vec<BundleMeta>,
    clubs: HashMap<String, TextureEntry>,
    competitions: HashMap<String, TextureEntry>,
    players: HashMap<String, TextureEntry>,
    /// Secondary player index by "first last" tokens for names with middle names
    players_first_last: HashMap<String, TextureEntry>,
    kits: HashMap<String, TextureEntry>,
    /// Custom graphics pack index: "{kind}:{uid}" -> file path
    custom_files: HashMap<String, PathBuf>,
    custom_faces: usize,
    custom_logos: usize,
    custom_kits: usize,
}

struct ImageCache {
    map: HashMap<String, (Vec<u8>, &'static str)>,
    order: VecDeque<String>,
    total_bytes: usize,
    misses: HashSet<String>,
}

impl ImageCache {
    fn new() -> Self {
        Self {
            map: HashMap::new(),
            order: VecDeque::new(),
            total_bytes: 0,
            misses: HashSet::new(),
        }
    }

    fn get(&self, key: &str) -> Option<(Vec<u8>, &'static str)> {
        self.map.get(key).cloned()
    }

    fn is_miss(&self, key: &str) -> bool {
        self.misses.contains(key)
    }

    fn put(&mut self, key: String, bytes: Vec<u8>, ct: &'static str) {
        self.misses.remove(&key);
        if self.map.contains_key(&key) {
            return;
        }
        let sz = bytes.len();
        while (self.map.len() >= MAX_PNG_CACHE_ENTRIES
            || self.total_bytes + sz > MAX_PNG_CACHE_BYTES)
            && !self.order.is_empty()
        {
            if let Some(old_k) = self.order.pop_front() {
                if let Some((old_b, _)) = self.map.remove(&old_k) {
                    self.total_bytes = self.total_bytes.saturating_sub(old_b.len());
                }
            }
        }
        self.total_bytes += sz;
        self.order.push_back(key.clone());
        self.map.insert(key, (bytes, ct));
    }

    fn put_miss(&mut self, key: String) {
        if self.misses.len() >= MAX_MISS_CACHE_ENTRIES {
            self.misses.clear();
        }
        self.misses.insert(key);
    }

    fn clear(&mut self) {
        self.map.clear();
        self.order.clear();
        self.total_bytes = 0;
        self.misses.clear();
    }
}

static ASSET_INDEX: OnceLock<RwLock<Option<Arc<AssetIndex>>>> = OnceLock::new();
static ASSET_CONFIG: OnceLock<RwLock<AssetPathConfig>> = OnceLock::new();
static ASSET_GENERATION: AtomicU64 = AtomicU64::new(1);
static IMAGE_CACHE: OnceLock<Mutex<ImageCache>> = OnceLock::new();
static RESCAN_LOCK: Mutex<()> = Mutex::new(());
static SERVER_STARTED: OnceLock<()> = OnceLock::new();

fn cache() -> &'static Mutex<ImageCache> {
    IMAGE_CACHE.get_or_init(|| Mutex::new(ImageCache::new()))
}

fn index_lock() -> &'static RwLock<Option<Arc<AssetIndex>>> {
    ASSET_INDEX.get_or_init(|| RwLock::new(None))
}

fn config_lock() -> &'static RwLock<AssetPathConfig> {
    ASSET_CONFIG.get_or_init(|| RwLock::new(AssetPathConfig::default()))
}

fn current_generation() -> u64 {
    ASSET_GENERATION.load(Ordering::SeqCst)
}

pub fn get_path_config() -> AssetPathConfig {
    config_lock()
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
}

pub fn set_path_config(config: AssetPathConfig) {
    let mut guard = config_lock().write().unwrap_or_else(|e| e.into_inner());
    *guard = config;
}

fn index() -> Arc<AssetIndex> {
    {
        let guard = index_lock().read().unwrap_or_else(|e| e.into_inner());
        if let Some(ref arc) = *guard {
            return Arc::clone(arc);
        }
    }
    let _rescan_guard = RESCAN_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    {
        let guard = index_lock().read().unwrap_or_else(|e| e.into_inner());
        if let Some(ref arc) = *guard {
            return Arc::clone(arc);
        }
    }
    let built = Arc::new(build_asset_index());
    let mut guard = index_lock().write().unwrap_or_else(|e| e.into_inner());
    *guard = Some(Arc::clone(&built));
    built
}

/// Rebuilds the asset index cleanly using the active `AssetPathConfig`,
/// clears `ImageCache`, increments `ASSET_GENERATION`, and returns the fresh `AssetStatus`.
pub fn rescan_assets() -> AssetStatus {
    let _rescan_guard = RESCAN_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let built = Arc::new(build_asset_index());
    {
        let mut idx_guard = index_lock().write().unwrap_or_else(|e| e.into_inner());
        *idx_guard = Some(Arc::clone(&built));
    }
    ASSET_GENERATION.fetch_add(1, Ordering::SeqCst);
    {
        let mut cache_guard = cache().lock().unwrap_or_else(|e| e.into_inner());
        cache_guard.clear();
    }
    build_status_from_index(&built)
}

/// Pre-warms the asset index in a background thread so UI startup stays instant.
pub fn warm_index_background() {
    thread::spawn(|| {
        let _ = index();
    });
}

/// Starts a lightweight local HTTP image server on 127.0.0.1:27028
/// (for browser preview / dev tools; Tauri desktop uses fmimg:// directly).
pub fn start_local_image_server() {
    SERVER_STARTED.get_or_init(|| {
        thread::spawn(|| {
            serve_local_image_server_blocking();
        });
    });
}

/// Runs the local HTTP image server in the current thread (used by `--asset-server`).
pub fn serve_local_image_server_blocking() {
    let listener = match TcpListener::bind(LOCAL_IMAGE_SERVER_ADDR) {
        Ok(l) => l,
        Err(_) => return,
    };
    warm_index_background();
    for stream in listener.incoming().flatten() {
        thread::spawn(move || {
            handle_http_client(stream);
        });
    }
}

fn build_status_from_index(idx: &AssetIndex) -> AssetStatus {
    let cfg = get_path_config();
    let generation = current_generation();
    let cached_images = cache().lock().unwrap_or_else(|e| e.into_inner()).map.len();
    let custom_total = idx.custom_faces + idx.custom_logos + idx.custom_kits;
    let bundle_total = idx.clubs.len() + idx.competitions.len() + idx.players.len() + idx.kits.len();
    AssetStatus {
        ok: true,
        detected: bundle_total > 0 || custom_total > 0,
        graphics_pack_detected: custom_total > 0,
        addr_data_root: idx
            .addr_data_root
            .as_ref()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default(),
        graphics_root: idx
            .graphics_root
            .as_ref()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default(),
        custom_addr_data_root: cfg.custom_addr_data_root,
        custom_graphics_root: cfg.custom_graphics_root,
        generation,
        indexed_clubs: idx.clubs.len(),
        indexed_competitions: idx.competitions.len(),
        indexed_players: idx.players.len(),
        indexed_kits: idx.kits.len(),
        custom_faces: idx.custom_faces,
        custom_logos: idx.custom_logos,
        custom_kits: idx.custom_kits,
        cached_images,
    }
}

pub fn get_asset_status() -> AssetStatus {
    let idx = index();
    build_status_from_index(&idx)
}

/// Resolves an image by `(kind, uid, name)` into `(image_bytes, mime_type)`.
/// Priority 1: User custom graphics pack (`Documents\Sports Interactive\...\graphics` or custom dir).
/// Priority 2: Official FM27 `AddrData\*.bundle` UnityFS Texture2D (BC7 / DXT5Crunched).
pub fn resolve_image(kind_raw: &str, uid: u64, name_raw: &str) -> Option<(Vec<u8>, &'static str)> {
    let kind = normalize_kind(kind_raw);
    let norm_name = normalize_asset_name(name_raw);
    if uid == 0 && norm_name.is_empty() {
        return None;
    }

    let gen_start = current_generation();
    let cache_key = format!("{kind}:{uid}:{norm_name}");
    {
        let guard = cache().lock().unwrap_or_else(|e| e.into_inner());
        if let Some(hit) = guard.get(&cache_key) {
            return Some(hit);
        }
        if guard.is_miss(&cache_key) {
            return None;
        }
    }

    let idx = index();

    // 1) Custom graphics pack by UID (highest priority — respects user facepacks/logopacks!)
    if uid > 0 {
        let custom_kind = match kind {
            "kit_away" | "kit_third" => "kit",
            other => other,
        };
        let ckey = format!("{custom_kind}:{uid}");
        if let Some(path) = idx.custom_files.get(&ckey) {
            if let Ok(meta) = fs::metadata(path) {
                if meta.len() > 0 && meta.len() <= MAX_USER_PACK_FILE_BYTES {
                    if let Ok(bytes) = fs::read(path) {
                        let ct = detect_mime(&bytes, path);
                        if current_generation() == gen_start {
                            let mut guard = cache().lock().unwrap_or_else(|e| e.into_inner());
                            if current_generation() == gen_start {
                                guard.put(cache_key, bytes.clone(), ct);
                            }
                        }
                        return Some((bytes, ct));
                    }
                }
            }
        }
    }

    // 2) Built-in FM27 official AddrData UnityFS Texture2D by normalized name + smart aliases
    if !norm_name.is_empty() {
        if let Some(entry) = lookup_texture_entry(&idx, kind, &norm_name) {
            let bundle_key = format!("bundle:{}:{}", entry.bundle_idx, entry.stream_offset);
            {
                let guard = cache().lock().unwrap_or_else(|e| e.into_inner());
                if let Some(hit) = guard.get(&bundle_key) {
                    return Some(hit);
                }
            }
            if let Some(png_bytes) = decode_bundle_texture_to_png(&idx.bundles[entry.bundle_idx], entry) {
                if current_generation() == gen_start {
                    let mut guard = cache().lock().unwrap_or_else(|e| e.into_inner());
                    if current_generation() == gen_start {
                        guard.put(bundle_key, png_bytes.clone(), "image/png");
                        guard.put(cache_key, png_bytes.clone(), "image/png");
                    }
                }
                return Some((png_bytes, "image/png"));
            }
        }
    }

    if current_generation() == gen_start {
        let mut guard = cache().lock().unwrap_or_else(|e| e.into_inner());
        if current_generation() == gen_start {
            guard.put_miss(cache_key);
        }
    }
    None
}

/// Parses query string from `/image?kind=...&uid=...&name=...`
pub fn parse_query_params(query: &str) -> HashMap<String, String> {
    let mut map = HashMap::new();
    for pair in query.split('&') {
        if pair.is_empty() {
            continue;
        }
        let mut it = pair.splitn(2, '=');
        let k = url_decode(it.next().unwrap_or(""));
        let v = url_decode(it.next().unwrap_or(""));
        if !k.is_empty() {
            map.insert(k, v);
        }
    }
    map
}

fn url_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'+' => {
                out.push(b' ');
                i += 1;
            }
            b'%' if i + 2 < bytes.len() => {
                if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                    out.push((hi << 4) | lo);
                    i += 3;
                } else {
                    out.push(b'%');
                    i += 1;
                }
            }
            b => {
                out.push(b);
                i += 1;
            }
        }
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn normalize_kind(raw: &str) -> &'static str {
    match raw.trim().to_ascii_lowercase().as_str() {
        "club" | "team" | "logo" | "badge" => "club",
        "competition" | "comp" | "league" => "competition",
        "nation" | "flag" | "national_team" => "nation",
        "kit" | "kit_home" | "home_kit" => "kit",
        "kit_away" | "away_kit" => "kit_away",
        "kit_third" | "third_kit" => "kit_third",
        _ => "person",
    }
}

pub fn normalize_asset_name(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut prev_space = true;
    for ch in raw.trim().nfd() {
        // Skip combining diacritical marks (U+0300..U+036F etc.)
        if ('\u{0300}'..='\u{036F}').contains(&ch)
            || ('\u{1AB0}'..='\u{1AFF}').contains(&ch)
            || ('\u{1DC0}'..='\u{1DFF}').contains(&ch)
        {
            continue;
        }
        let lower = ch.to_lowercase().next().unwrap_or(ch);
        match lower {
            'đ' | 'ð' => {
                out.push('d');
                prev_space = false;
            }
            'ı' | '\u{0130}' => {
                out.push('i');
                prev_space = false;
            }
            'ł' => {
                out.push('l');
                prev_space = false;
            }
            'ø' => {
                out.push('o');
                prev_space = false;
            }
            'ħ' => {
                out.push('h');
                prev_space = false;
            }
            'ß' => {
                out.push_str("ss");
                prev_space = false;
            }
            'æ' => {
                out.push_str("ae");
                prev_space = false;
            }
            'œ' => {
                out.push_str("oe");
                prev_space = false;
            }
            'þ' => {
                out.push_str("th");
                prev_space = false;
            }
            'a'..='z' | '0'..='9' | '-' | '\'' | '.' => {
                out.push(lower);
                prev_space = false;
            }
            c if c.is_whitespace() || c == '_' || c == '/' => {
                if !prev_space {
                    out.push(' ');
                    prev_space = true;
                }
            }
            _ => {}
        }
    }
    out.trim().to_string()
}

fn strip_punctuation_spaces(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut prev_space = true;
    for ch in s.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            prev_space = false;
        } else if !prev_space {
            out.push(' ');
            prev_space = true;
        }
    }
    out.trim().to_string()
}

fn club_alias_candidates(norm: &str) -> Vec<String> {
    let mut cands = Vec::with_capacity(8);
    cands.push(norm.to_string());
    let plain = strip_punctuation_spaces(norm);
    if plain != norm {
        cands.push(plain.clone());
    }

    // Known FM27 licensed short/full club aliases
    const ALIASES: &[(&str, &str)] = &[
        ("manchester united", "man utd"),
        ("manchester utd", "man utd"),
        ("man united", "man utd"),
        ("manchester city", "man city"),
        ("tottenham hotspur", "spurs"),
        ("tottenham", "spurs"),
        ("nottingham forest", "nottm forest"),
        ("wolverhampton wanderers", "wolves"),
        ("wolverhampton", "wolves"),
        ("newcastle united", "newcastle"),
        ("west ham united", "west ham"),
        ("brighton & hove albion", "brighton"),
        ("brighton and hove albion", "brighton"),
        ("brighton hove albion", "brighton"),
        ("leicester city", "leicester"),
        ("leeds united", "leeds"),
        ("ipswich town", "ipswich"),
        ("coventry city", "coventry"),
        ("hull city", "hull"),
        ("sheffield united", "sheff utd"),
        ("sheffield wednesday", "sheff wed"),
        ("west bromwich albion", "west brom"),
        ("afc bournemouth", "bournemouth"),
        ("fc bayern munchen", "fc bayern"),
        ("bayern munich", "fc bayern"),
        ("bayern munchen", "fc bayern"),
        ("borussia dortmund", "dortmund"),
        ("bayer 04 leverkusen", "bayer 04"),
        ("bayer leverkusen", "bayer 04"),
        ("rb leipzig", "rb leipzig"),
        ("eintracht frankfurt", "frankfurt"),
        ("paris saint-germain", "paris sg"),
        ("paris saint germain", "paris sg"),
        ("psg", "paris sg"),
        ("olympique de marseille", "om"),
        ("olympique lyonnais", "ol"),
        ("as monaco", "monaco"),
        ("inter milan", "inter"),
        ("fc internazionale", "inter"),
        ("ac milan", "ac milan"),
        ("atletico madrid", "atletico"),
        ("real madrid", "real madrid"),
        ("fc barcelona", "barcelona"),
    ];

    for (from, to) in ALIASES {
        if norm == *from || plain == *from {
            cands.push((*to).to_string());
        } else if norm == *to || plain == *to {
            cands.push((*from).to_string());
        }
    }

    // Strip common prefixes/suffixes (fc, cf, sc, ac, afc, united, city, town, wanderers, albion)
    let stripped: Vec<&str> = plain
        .split_whitespace()
        .filter(|w| {
            !matches!(
                *w,
                "fc" | "cf" | "sc" | "ac" | "afc" | "as" | "sv" | "fk" | "sk" | "club"
            )
        })
        .collect();
    if !stripped.is_empty() {
        let joined = stripped.join(" ");
        if joined != plain {
            cands.push(joined);
        }
    }
    let stripped_eng: Vec<&str> = plain
        .split_whitespace()
        .filter(|w| !matches!(*w, "fc" | "afc" | "united" | "utd" | "city" | "town" | "albion" | "hotspur" | "wanderers"))
        .collect();
    if !stripped_eng.is_empty() {
        let joined = stripped_eng.join(" ");
        if joined.len() >= 3 && joined != plain {
            cands.push(joined);
        }
    }
    cands
}

fn comp_alias_candidates(norm: &str) -> Vec<String> {
    let mut cands = Vec::with_capacity(6);
    cands.push(norm.to_string());
    let plain = strip_punctuation_spaces(norm);
    if plain != norm {
        cands.push(plain.clone());
    }

    const COMP_ALIASES: &[(&str, &str)] = &[
        ("english premier division", "premier league"),
        ("english premier league", "premier league"),
        ("barclays premier league", "premier league"),
        ("uefa champions league", "champions league"),
        ("european champions cup", "champions league"),
        ("uefa europa league", "europa league"),
        ("uefa conference league", "europa conference league"),
        ("uefa europa conference league", "europa conference league"),
        ("uefa super cup", "supercup"),
        ("uefa youth league", "youth league"),
        ("fifa club world cup", "club world cup"),
        ("sky bet championship", "championship"),
        ("sky bet league one", "league one"),
        ("sky bet league two", "league two"),
        ("emirates fa cup", "fa cup"),
        ("carabao cup", "efl cup"),
        ("bundesliga", "bundesliga"),
        ("2. bundesliga", "2 bundesliga"),
        ("serie a", "serie a"),
        ("ligue 1 mcdonald's", "ligue 1"),
        ("ligue 1 uber eats", "ligue 1"),
        ("eredivisie", "eredivisie"),
    ];
    for (from, to) in COMP_ALIASES {
        if norm == *from || plain == *from {
            cands.push((*to).to_string());
        }
    }

    for prefix in ["uefa ", "fifa ", "english ", "sky bet ", "emirates ", "barclays "] {
        if let Some(rest) = plain.strip_prefix(prefix) {
            if !rest.is_empty() {
                cands.push(rest.to_string());
            }
        }
    }
    cands
}

fn lookup_texture_entry<'a>(
    idx: &'a AssetIndex,
    kind: &str,
    norm_name: &str,
) -> Option<&'a TextureEntry> {
    match kind {
        "club" => {
            for cand in club_alias_candidates(norm_name) {
                if let Some(e) = idx.clubs.get(&cand) {
                    return Some(e);
                }
            }
            None
        }
        "competition" => {
            for cand in comp_alias_candidates(norm_name) {
                if let Some(e) = idx.competitions.get(&cand) {
                    return Some(e);
                }
            }
            None
        }
        "kit" | "kit_away" | "kit_third" => {
            let suffix = match kind {
                "kit_away" => "away",
                "kit_third" => "third",
                _ => "home",
            };
            // Direct check if caller already passed "man utd home"
            if let Some(e) = idx.kits.get(norm_name) {
                return Some(e);
            }
            for cand in club_alias_candidates(norm_name) {
                let k = format!("{cand} {suffix}");
                if let Some(e) = idx.kits.get(&k) {
                    return Some(e);
                }
            }
            // Fallback to home kit if away/third missing
            if suffix != "home" {
                for cand in club_alias_candidates(norm_name) {
                    let k = format!("{cand} home");
                    if let Some(e) = idx.kits.get(&k) {
                        return Some(e);
                    }
                }
            }
            None
        }
        "person" => {
            if let Some(e) = idx.players.get(norm_name) {
                return Some(e);
            }
            let plain = strip_punctuation_spaces(norm_name);
            if plain != norm_name {
                if let Some(e) = idx.players.get(&plain) {
                    return Some(e);
                }
            }
            let tokens: Vec<&str> = plain.split_whitespace().collect();
            if tokens.len() >= 2 {
                let first_last = format!("{} {}", tokens[0], tokens[tokens.len() - 1]);
                if let Some(e) = idx.players.get(&first_last) {
                    return Some(e);
                }
                if let Some(e) = idx.players_first_last.get(&first_last) {
                    return Some(e);
                }
                // Known single-name mononym fallback (e.g., "amad diallo" -> "amad")
                if tokens[0].len() >= 4 {
                    if let Some(e) = idx.players.get(tokens[0]) {
                        return Some(e);
                    }
                }
            }
            None
        }
        _ => None,
    }
}

// ============================================================================
// Auto-Detection of FM27 AddrData & User Graphics Packs
// ============================================================================

#[cfg(target_os = "windows")]
#[link(name = "shell32")]
extern "system" {
    fn SHGetFolderPathW(
        hwnd: *mut std::ffi::c_void,
        csidl: i32,
        token: *mut std::ffi::c_void,
        flags: u32,
        path: *mut u16,
    ) -> i32;
}

#[cfg(target_os = "windows")]
fn get_windows_documents_dir() -> Option<PathBuf> {
    const CSIDL_PERSONAL: i32 = 0x0005;
    let mut buf = [0u16; 520];
    // SAFETY: `buf` is stack-allocated with length >= MAX_PATH (260) UTF-16 code units.
    let hr = unsafe {
        SHGetFolderPathW(
            std::ptr::null_mut(),
            CSIDL_PERSONAL,
            std::ptr::null_mut(),
            0,
            buf.as_mut_ptr(),
        )
    };
    if hr == 0 {
        let len = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
        if len > 0 {
            let s = String::from_utf16_lossy(&buf[..len]);
            let p = PathBuf::from(s);
            if p.exists() {
                return Some(p);
            }
        }
    }
    std::env::var_os("USERPROFILE").map(|u| PathBuf::from(u).join("Documents"))
}

#[cfg(not(target_os = "windows"))]
fn get_windows_documents_dir() -> Option<PathBuf> {
    std::env::var_os("HOME").map(|h| PathBuf::from(h).join("Documents"))
}

fn find_fm27_addr_data_dir() -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(custom) = std::env::var("FM27_ADDR_DATA") {
        candidates.push(PathBuf::from(custom));
    }
    if let Ok(game_dir) = std::env::var("FM27_GAME_DIR") {
        candidates.push(
            PathBuf::from(game_dir)
                .join("fm_Data")
                .join("StreamingAssets")
                .join("AddrData"),
        );
    }

    let roots = [
        r"B:\_AntiDenuvo\Football Manager 27",
        r"C:\Program Files (x86)\Steam\steamapps\common\Football Manager 27",
        r"D:\SteamLibrary\steamapps\common\Football Manager 27",
        r"E:\SteamLibrary\steamapps\common\Football Manager 27",
        r"B:\SteamLibrary\steamapps\common\Football Manager 27",
        r"G:\SteamLibrary\steamapps\common\Football Manager 27",
        r"C:\Program Files\Epic Games\FootballManager27",
        r"D:\Games\Football Manager 27",
        r"E:\Games\Football Manager 27",
    ];
    for r in roots {
        candidates.push(
            PathBuf::from(r)
                .join("fm_Data")
                .join("StreamingAssets")
                .join("AddrData"),
        );
    }

    // Also inspect Steam libraryfolders.vdf if present
    let vdf_path = PathBuf::from(r"C:\Program Files (x86)\Steam\steamapps\libraryfolders.vdf");
    if let Ok(text) = fs::read_to_string(&vdf_path) {
        for line in text.lines() {
            if let Some(pos) = line.find("\"path\"") {
                let rest = &line[pos + 6..];
                let mut quotes = rest.split('"');
                let _ = quotes.next();
                if let Some(lib_raw) = quotes.next() {
                    let lib = lib_raw.replace("\\\\", "\\");
                    candidates.push(
                        PathBuf::from(lib)
                            .join("steamapps")
                            .join("common")
                            .join("Football Manager 27")
                            .join("fm_Data")
                            .join("StreamingAssets")
                            .join("AddrData"),
                    );
                }
            }
        }
    }

    for cand in candidates {
        if cand.is_dir() {
            return Some(cand);
        }
    }
    None
}

fn dir_has_bundle_files(dir: &Path) -> bool {
    let Ok(entries) = fs::read_dir(dir) else {
        return false;
    };
    entries.flatten().any(|entry| {
        let path = entry.path();
        path.is_file()
            && path
                .extension()
                .and_then(|e| e.to_str())
                .map(|e| e.eq_ignore_ascii_case("bundle"))
                .unwrap_or(false)
    })
}

/// Resolves a user-supplied FM27 directory to the concrete `AddrData` folder containing `*.bundle` files.
/// Accepts either `AddrData` directly (has `*.bundle` files), `StreamingAssets` (contains `AddrData`),
/// `fm_Data` (contains `StreamingAssets\AddrData`), or game root `Football Manager 27`
/// (contains `fm_Data\StreamingAssets\AddrData`).
pub fn resolve_custom_addr_data_dir(input: &Path) -> Option<PathBuf> {
    if !input.is_dir() {
        return None;
    }
    let candidates = [
        input.to_path_buf(),
        input.join("AddrData"),
        input.join("StreamingAssets").join("AddrData"),
        input
            .join("fm_Data")
            .join("StreamingAssets")
            .join("AddrData"),
    ];
    for cand in candidates {
        if cand.is_dir() && dir_has_bundle_files(&cand) {
            return Some(cand);
        }
    }
    None
}

/// Resolves a user-supplied custom graphics / facepack directory.
/// Accepts either `graphics` directly, a parent FM user directory containing `graphics`,
/// or any existing custom graphics/facepack directory.
pub fn resolve_custom_graphics_dir(input: &Path) -> Option<PathBuf> {
    if !input.is_dir() {
        return None;
    }
    let is_named_graphics = input
        .file_name()
        .and_then(|n| n.to_str())
        .map(|n| n.eq_ignore_ascii_case("graphics"))
        .unwrap_or(false);
    if is_named_graphics {
        return Some(input.to_path_buf());
    }
    let nested = input.join("graphics");
    if nested.is_dir() {
        return Some(nested);
    }
    Some(input.to_path_buf())
}

pub fn validate_and_normalize_asset_paths(
    addr_data_root: &str,
    graphics_root: &str,
) -> Result<AssetPathConfig, String> {
    let trimmed_addr = addr_data_root.trim();
    let resolved_addr = if trimmed_addr.is_empty() {
        String::new()
    } else {
        let p = Path::new(trimmed_addr);
        if !p.exists() || !p.is_dir() {
            return Err(format!(
                "Thư mục game FM27 / AddrData không tồn tại hoặc không phải thư mục hợp lệ: '{trimmed_addr}'."
            ));
        }
        let resolved = resolve_custom_addr_data_dir(p).ok_or_else(|| {
            format!(
                "Không tìm thấy dữ liệu FM27 (thư mục AddrData chứa file *.bundle) trong: '{trimmed_addr}'. Hãy chọn thư mục Football Manager 27, fm_Data, StreamingAssets hoặc AddrData."
            )
        })?;
        resolved.to_string_lossy().into_owned()
    };

    let trimmed_graphics = graphics_root.trim();
    let resolved_graphics = if trimmed_graphics.is_empty() {
        String::new()
    } else {
        let p = Path::new(trimmed_graphics);
        if !p.exists() || !p.is_dir() {
            return Err(format!(
                "Thư mục Graphics / Facepack không tồn tại hoặc không phải thư mục hợp lệ: '{trimmed_graphics}'."
            ));
        }
        let resolved = resolve_custom_graphics_dir(p).ok_or_else(|| {
            format!("Thư mục Graphics / Facepack không hợp lệ: '{trimmed_graphics}'.")
        })?;
        resolved.to_string_lossy().into_owned()
    };

    Ok(AssetPathConfig {
        custom_addr_data_root: resolved_addr,
        custom_graphics_root: resolved_graphics,
    })
}

fn count_custom_assets(idx: &mut AssetIndex) {
    for key in idx.custom_files.keys() {
        if key.starts_with("person:") {
            idx.custom_faces += 1;
        } else if key.starts_with("club:")
            || key.starts_with("competition:")
            || key.starts_with("nation:")
        {
            idx.custom_logos += 1;
        } else if key.starts_with("kit:") {
            idx.custom_kits += 1;
        }
    }
}

// ============================================================================
// Index Builder (Custom Graphics Packs + Official UnityFS AddrData Bundles)
// ============================================================================

fn build_asset_index() -> AssetIndex {
    let mut idx = AssetIndex::default();
    let cfg = get_path_config();
    let custom_graphics = cfg.custom_graphics_root.trim();
    let custom_addr = cfg.custom_addr_data_root.trim();

    // 1) Scan custom graphics packs (configured path takes precedence; auto-detect only when empty)
    if !custom_graphics.is_empty() {
        if let Some(root) = resolve_custom_graphics_dir(Path::new(custom_graphics)) {
            idx.graphics_root = Some(root.clone());
            let mut priorities: HashMap<String, i32> = HashMap::new();
            scan_custom_graphics_tree(&root, 100, 0, &mut idx.custom_files, &mut priorities);
            count_custom_assets(&mut idx);
        }
    } else if let Some(docs) = get_windows_documents_dir() {
        let si_root = docs.join("Sports Interactive");
        let pack_roots = [
            si_root.join("Football Manager 27").join("graphics"),
            si_root.join("Football Manager 2027").join("graphics"),
            si_root.join("Football Manager 26").join("graphics"),
            si_root.join("Football Manager 2026").join("graphics"),
            si_root.join("Football Manager 24").join("graphics"),
            si_root.join("Football Manager 2024").join("graphics"),
        ];
        let mut priorities: HashMap<String, i32> = HashMap::new();
        for (i, root) in pack_roots.iter().enumerate() {
            if !root.is_dir() {
                continue;
            }
            if idx.graphics_root.is_none() {
                idx.graphics_root = Some(root.clone());
            }
            let root_bonus = ((pack_roots.len() - i) as i32) * 10;
            scan_custom_graphics_tree(root, root_bonus, 0, &mut idx.custom_files, &mut priorities);
        }
        count_custom_assets(&mut idx);
    }

    // 2) Scan official FM27 AddrData UnityFS bundles (configured path takes precedence; auto-detect only when empty)
    let addr_dir_opt = if !custom_addr.is_empty() {
        resolve_custom_addr_data_dir(Path::new(custom_addr))
    } else {
        find_fm27_addr_data_dir()
    };
    if let Some(addr_dir) = addr_dir_opt {
        idx.addr_data_root = Some(addr_dir.clone());
        if let Ok(entries) = fs::read_dir(&addr_dir) {
            let mut bundle_paths: Vec<PathBuf> = entries
                .flatten()
                .map(|e| e.path())
                .filter(|p| {
                    p.extension()
                        .and_then(|e| e.to_str())
                        .map(|e| e.eq_ignore_ascii_case("bundle"))
                        .unwrap_or(false)
                })
                .collect();
            bundle_paths.sort();

            for path in bundle_paths {
                let fname = match path.file_name().and_then(|n| n.to_str()) {
                    Some(n) => n.to_ascii_lowercase(),
                    None => continue,
                };
                let bucket = if fname.starts_with("club-") {
                    "club"
                } else if fname.starts_with("comp-") {
                    "competition"
                } else if fname.starts_with("players-") {
                    "person"
                } else if fname.starts_with("kits2d-") {
                    "kit"
                } else {
                    continue;
                };

                if let Some((meta, textures)) = parse_bundle_texture_index(&path) {
                    let b_idx = idx.bundles.len();
                    idx.bundles.push(meta);
                    for (raw_name, mut tex) in textures {
                        tex.bundle_idx = b_idx;
                        let norm = normalize_asset_name(&raw_name);
                        if norm.is_empty() {
                            continue;
                        }
                        match bucket {
                            "club" => {
                                idx.clubs.entry(norm.clone()).or_insert_with(|| tex.clone());
                                let plain = strip_punctuation_spaces(&norm);
                                if plain != norm {
                                    idx.clubs.entry(plain).or_insert(tex);
                                }
                            }
                            "competition" => {
                                idx.competitions
                                    .entry(norm.clone())
                                    .or_insert_with(|| tex.clone());
                                let plain = strip_punctuation_spaces(&norm);
                                if plain != norm {
                                    idx.competitions.entry(plain).or_insert(tex);
                                }
                            }
                            "kit" => {
                                idx.kits.entry(norm.clone()).or_insert_with(|| tex.clone());
                                let plain = strip_punctuation_spaces(&norm);
                                if plain != norm {
                                    idx.kits.entry(plain).or_insert(tex);
                                }
                            }
                            "person" => {
                                idx.players
                                    .entry(norm.clone())
                                    .or_insert_with(|| tex.clone());
                                let plain = strip_punctuation_spaces(&norm);
                                if plain != norm {
                                    idx.players.entry(plain.clone()).or_insert_with(|| tex.clone());
                                }
                                let parts: Vec<&str> = plain.split_whitespace().collect();
                                if parts.len() >= 2 {
                                    let fl = format!("{} {}", parts[0], parts[parts.len() - 1]);
                                    idx.players_first_last.entry(fl).or_insert(tex);
                                }
                            }
                            _ => {}
                        }
                    }
                }
            }
        }
    }

    idx
}

fn scan_custom_graphics_tree(
    dir: &Path,
    root_bonus: i32,
    depth: usize,
    out: &mut HashMap<String, PathBuf>,
    priorities: &mut HashMap<String, i32>,
) {
    if depth > 6 {
        return;
    }
    let cfg = dir.join("config.xml");
    if cfg.is_file() {
        parse_fm_config_xml(&cfg, dir, root_bonus, out, priorities);
    }
    if let Ok(read_dir) = fs::read_dir(dir) {
        for entry in read_dir.flatten() {
            let p = entry.path();
            if p.is_dir() {
                scan_custom_graphics_tree(&p, root_bonus, depth + 1, out, priorities);
            }
        }
    }
}

fn parse_fm_config_xml(
    cfg_path: &Path,
    base_dir: &Path,
    root_bonus: i32,
    out: &mut HashMap<String, PathBuf>,
    priorities: &mut HashMap<String, i32>,
) {
    let text = match fs::read_to_string(cfg_path) {
        Ok(t) => t,
        Err(_) => return,
    };
    for line in text.lines() {
        if !line.contains("<record") || !line.contains("from=") || !line.contains("to=") {
            continue;
        }
        let from_val = match extract_xml_attr(line, "from") {
            Some(v) => v,
            None => continue,
        };
        let to_val = match extract_xml_attr(line, "to") {
            Some(v) => v.to_ascii_lowercase(),
            None => continue,
        };

        let (kind, uid, prio) = if let Some(u) = extract_path_uid(&to_val, "person/") {
            ("person", u, 5)
        } else if let Some(u) = extract_path_uid(&to_val, "club/") {
            let p = if to_val.contains("/logo") { 6 } else { 3 };
            ("club", u, p)
        } else if let Some(u) = extract_path_uid(&to_val, "comp/") {
            ("competition", u, 6)
        } else if let Some(u) = extract_path_uid(&to_val, "nation/") {
            ("nation", u, 5)
        } else if let Some(u) = extract_path_uid(&to_val, "kits/") {
            let p = if to_val.contains("/home") { 6 } else { 3 };
            ("kit", u, p)
        } else {
            continue;
        };

        if let Some(resolved) = resolve_graphics_file(base_dir, from_val) {
            let key = format!("{kind}:{uid}");
            let score = root_bonus + prio;
            if priorities.get(&key).copied().unwrap_or(i32::MIN) < score {
                priorities.insert(key.clone(), score);
                out.insert(key, resolved);
            }
        }
    }
}

fn extract_xml_attr<'a>(line: &'a str, attr: &str) -> Option<&'a str> {
    let needle = format!("{attr}=");
    let pos = line.find(&needle)?;
    let rest = &line[pos + needle.len()..];
    let quote = rest.as_bytes().first().copied()?;
    if quote != b'"' && quote != b'\'' {
        return None;
    }
    let after = &rest[1..];
    let end = after.find(quote as char)?;
    Some(after[..end].trim())
}

fn extract_path_uid(to_lower: &str, marker: &str) -> Option<u64> {
    let pos = to_lower.find(marker)?;
    let rest = &to_lower[pos + marker.len()..];
    let digits: String = rest
        .trim_start_matches("r-")
        .chars()
        .take_while(|c| c.is_ascii_digit())
        .collect();
    if digits.is_empty() {
        return None;
    }
    digits.parse::<u64>().ok().filter(|&u| u > 0)
}

fn resolve_graphics_file(base_dir: &Path, from_val: &str) -> Option<PathBuf> {
    let rel = from_val.trim_start_matches(['/', '\\', '.']);
    if rel.is_empty() || rel.contains("..") {
        return None;
    }
    let cand = base_dir.join(rel);
    if cand.is_file() {
        return Some(cand);
    }
    for ext in ["png", "jpg", "jpeg", "webp"] {
        let with_ext = base_dir.join(format!("{rel}.{ext}"));
        if with_ext.is_file() {
            return Some(with_ext);
        }
    }
    None
}

// ============================================================================
// Pure-Rust UnityFS Parser + Selective LZ4 Decompressor + BC7/Crunch -> PNG
// ============================================================================

fn read_be_u16(buf: &[u8], pos: &mut usize) -> Option<u16> {
    let slice: [u8; 2] = buf.get(*pos..*pos + 2)?.try_into().ok()?;
    *pos += 2;
    Some(u16::from_be_bytes(slice))
}

fn read_be_u32(buf: &[u8], pos: &mut usize) -> Option<u32> {
    let slice: [u8; 4] = buf.get(*pos..*pos + 4)?.try_into().ok()?;
    *pos += 4;
    Some(u32::from_be_bytes(slice))
}

fn read_be_u64(buf: &[u8], pos: &mut usize) -> Option<u64> {
    let slice: [u8; 8] = buf.get(*pos..*pos + 8)?.try_into().ok()?;
    *pos += 8;
    Some(u64::from_be_bytes(slice))
}

fn read_le_u32(buf: &[u8], pos: usize) -> Option<u32> {
    let slice: [u8; 4] = buf.get(pos..pos + 4)?.try_into().ok()?;
    Some(u32::from_le_bytes(slice))
}

fn read_le_u64(buf: &[u8], pos: usize) -> Option<u64> {
    let slice: [u8; 8] = buf.get(pos..pos + 8)?.try_into().ok()?;
    Some(u64::from_le_bytes(slice))
}

fn read_cstr(buf: &[u8], pos: &mut usize) -> Option<String> {
    let start = *pos;
    let rel_end = buf.get(start..)?.iter().position(|&b| b == 0)?;
    let s = String::from_utf8_lossy(&buf[start..start + rel_end]).into_owned();
    *pos = start + rel_end + 1;
    Some(s)
}

fn decompress_unity_block(raw: &[u8], uncompressed_size: usize, flags: u16) -> Option<Vec<u8>> {
    match flags & 0x3F {
        0 => Some(raw.to_vec()),
        2 | 3 => lz4_flex::block::decompress(raw, uncompressed_size).ok(),
        _ => None,
    }
}

fn parse_bundle_texture_index(path: &Path) -> Option<(BundleMeta, Vec<(String, TextureEntry)>)> {
    let mut file = File::open(path).ok()?;
    let file_len = file.metadata().ok()?.len();
    if file_len < 64 {
        return None;
    }

    // Read header prefix (first 256 bytes is always more than enough for UnityFS header)
    let hdr_len = (file_len as usize).min(256);
    let mut hdr = vec![0u8; hdr_len];
    file.read_exact(&mut hdr).ok()?;

    let mut pos = 0usize;
    let sig = read_cstr(&hdr, &mut pos)?;
    if sig != "UnityFS" {
        return None;
    }
    let ver = read_be_u32(&hdr, &mut pos)?;
    let _player_ver = read_cstr(&hdr, &mut pos)?;
    let _engine_ver = read_cstr(&hdr, &mut pos)?;
    let _bundle_size = read_be_u64(&hdr, &mut pos)?;
    let c_info_sz = read_be_u32(&hdr, &mut pos)? as usize;
    let u_info_sz = read_be_u32(&hdr, &mut pos)? as usize;
    let flags = read_be_u32(&hdr, &mut pos)?;

    if ver >= 7 {
        pos = (pos + 15) & !15;
    }

    let info_at_end = (flags & 0x80) != 0;
    let mut info_raw = vec![0u8; c_info_sz];
    let data_start: u64 = if info_at_end {
        let info_pos = file_len.checked_sub(c_info_sz as u64)?;
        file.seek(SeekFrom::Start(info_pos)).ok()?;
        file.read_exact(&mut info_raw).ok()?;
        let mut ds = pos as u64;
        if (flags & 0x200) != 0 {
            ds = (ds + 15) & !15;
        }
        ds
    } else {
        file.seek(SeekFrom::Start(pos as u64)).ok()?;
        file.read_exact(&mut info_raw).ok()?;
        let mut ds = (pos + c_info_sz) as u64;
        if (flags & 0x200) != 0 {
            ds = (ds + 15) & !15;
        }
        ds
    };

    let info = decompress_unity_block(&info_raw, u_info_sz, (flags & 0x3F) as u16)?;
    let mut ip = 16usize; // Skip 16-byte uncompressedDataHash
    let block_count = read_be_u32(&info, &mut ip)? as usize;
    let mut blocks = Vec::with_capacity(block_count);
    let mut u_off = 0u64;
    let mut c_off = 0u64;
    for _ in 0..block_count {
        let us = read_be_u32(&info, &mut ip)?;
        let cs = read_be_u32(&info, &mut ip)?;
        let bf = read_be_u16(&info, &mut ip)?;
        blocks.push(BundleBlock {
            uncompressed_size: us,
            compressed_size: cs,
            flags: bf,
            uncompressed_offset: u_off,
            compressed_offset: c_off,
        });
        u_off += us as u64;
        c_off += cs as u64;
    }

    let node_count = read_be_u32(&info, &mut ip)? as usize;
    if node_count < 2 {
        return None;
    }
    let mut cab_offset = 0u64;
    let mut cab_size = 0u64;
    let mut ress_offset = 0u64;
    for i in 0..node_count {
        let n_off = read_be_u64(&info, &mut ip)?;
        let n_sz = read_be_u64(&info, &mut ip)?;
        let _n_flags = read_be_u32(&info, &mut ip)?;
        let n_name = read_cstr(&info, &mut ip)?;
        if i == 0 {
            cab_offset = n_off;
            cab_size = n_sz;
        } else if n_name.ends_with(".resS") {
            ress_offset = n_off;
        }
    }
    if cab_size == 0 || cab_size > 32 * 1024 * 1024 {
        return None;
    }

    let meta = BundleMeta {
        path: path.to_path_buf(),
        data_start,
        blocks,
    };

    // Read ONLY the CAB metadata bytes (usually 4KB–500KB)
    let cab = read_bundle_range(&mut file, &meta, cab_offset, cab_size as usize)?;
    if cab.len() < 48 {
        return None;
    }

    // SerializedFile v22: data_offset sits at big-endian u64 offset 32
    let mut d_pos = 32usize;
    let d_off = read_be_u64(&cab, &mut d_pos)? as usize;
    if d_off >= cab.len() {
        return None;
    }
    let ds = &cab[d_off..];

    let mut textures = Vec::new();
    let needle_ress = b".resS";
    let needle_mg = b"MG_LicenseData";

    let mut search_from = 0usize;
    while let Some(rel) = find_subslice(&ds[search_from..], needle_ress) {
        let ress_end = search_from + rel + needle_ress.len();
        search_from = ress_end;

        // Find start of "archive:/CAB-..." preceding ".resS"
        let win_arch_start = ress_end.saturating_sub(140);
        let arch_rel = match find_subslice(&ds[win_arch_start..ress_end], b"archive:/") {
            Some(r) => r,
            None => continue,
        };
        let arch_start = win_arch_start + arch_rel;
        if arch_start < 16 {
            continue;
        }

        // StreamingInfo sits immediately before `archive:/...` path:
        // [offset: u64 LE] [size: u32 LE] [path_len: u32 LE] [path bytes...]
        let s_off = match read_le_u64(ds, arch_start - 16) {
            Some(v) => v,
            None => continue,
        };
        let s_sz = match read_le_u32(ds, arch_start - 8) {
            Some(v) if v > 0 => v,
            _ => continue,
        };

        // Locate `MG_LicenseData` inside the Texture2D header window before StreamingInfo
        let win_mg_start = arch_start.saturating_sub(260);
        let mg_rel = match rfind_subslice(&ds[win_mg_start..arch_start], needle_mg) {
            Some(r) => r,
            None => continue,
        };
        let mg_start = win_mg_start + mg_rel;
        if mg_start < 36 {
            continue;
        }
        // 4 bytes before "MG_LicenseData" is its string length (14u32).
        // 28 bytes before that length sit: [width, height, completeImageSize, mipsStripped, textureFormat, mipCount]
        let len_pos = mg_start - 4;
        if read_le_u32(ds, len_pos) != Some(14) {
            continue;
        }
        let header_pos = len_pos - 28;
        let width = read_le_u32(ds, header_pos).unwrap_or(0);
        let height = read_le_u32(ds, header_pos + 4).unwrap_or(0);
        let tex_format = read_le_u32(ds, header_pos + 16).unwrap_or(0);

        if width < 16 || height < 16 || width > 4096 || height > 4096 {
            continue;
        }
        if !matches!(tex_format, 4 | 10 | 12 | 25 | 28 | 29) {
            continue;
        }

        // m_Name sits right before [forcedFallbackFormat(4B)] before `width`
        let name_end = len_pos.saturating_sub(32);
        let mut parsed_name: Option<String> = None;
        for nlen in 2usize..=96usize {
            let padded = (nlen + 3) & !3;
            if name_end < padded + 4 {
                break;
            }
            let cand = name_end - padded - 4;
            if read_le_u32(ds, cand) == Some(nlen as u32) {
                let raw_bytes = &ds[cand + 4..cand + 4 + nlen];
                if let Ok(s) = std::str::from_utf8(raw_bytes) {
                    if s.chars().all(|c| !c.is_control()) {
                        parsed_name = Some(s.to_string());
                        break;
                    }
                }
            }
        }

        if let Some(name) = parsed_name {
            textures.push((
                name,
                TextureEntry {
                    bundle_idx: 0,
                    width,
                    height,
                    tex_format,
                    stream_offset: ress_offset + s_off,
                    stream_size: s_sz,
                },
            ));
        }
    }

    if textures.is_empty() {
        return None;
    }
    Some((meta, textures))
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

fn rfind_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    haystack.windows(needle.len()).rposition(|w| w == needle)
}

fn read_bundle_range(
    file: &mut File,
    meta: &BundleMeta,
    start: u64,
    len: usize,
) -> Option<Vec<u8>> {
    if len == 0 {
        return Some(Vec::new());
    }
    let end = start.checked_add(len as u64)?;
    let mut out = Vec::with_capacity(len);

    // Binary search first block whose uncompressed end > start
    let first_idx = meta
        .blocks
        .partition_point(|b| b.uncompressed_offset + (b.uncompressed_size as u64) <= start);

    for blk in meta.blocks.get(first_idx..)? {
        if blk.uncompressed_offset >= end {
            break;
        }
        let mut comp_buf = vec![0u8; blk.compressed_size as usize];
        file.seek(SeekFrom::Start(meta.data_start + blk.compressed_offset))
            .ok()?;
        file.read_exact(&mut comp_buf).ok()?;
        let decomp = decompress_unity_block(&comp_buf, blk.uncompressed_size as usize, blk.flags)?;

        let blk_start = blk.uncompressed_offset;
        let slice_start = start.saturating_sub(blk_start) as usize;
        let slice_end = (end.min(blk_start + decomp.len() as u64) - blk_start) as usize;
        if slice_start < slice_end && slice_end <= decomp.len() {
            out.extend_from_slice(&decomp[slice_start..slice_end]);
        }
    }

    if out.len() == len {
        Some(out)
    } else {
        None
    }
}

fn decode_bundle_texture_to_png(meta: &BundleMeta, entry: &TextureEntry) -> Option<Vec<u8>> {
    let mut file = File::open(&meta.path).ok()?;
    let raw = read_bundle_range(&mut file, meta, entry.stream_offset, entry.stream_size as usize)?;
    let w = entry.width as usize;
    let h = entry.height as usize;

    let mut rgba_top_down: Vec<u8> = if entry.tex_format == 4 {
        // Uncompressed RGBA32 (flip vertically)
        if raw.len() < w * h * 4 {
            return None;
        }
        let mut out = vec![0u8; w * h * 4];
        for y in 0..h {
            let src_row = (h - 1 - y) * w * 4;
            let dst_row = y * w * 4;
            out[dst_row..dst_row + w * 4].copy_from_slice(&raw[src_row..src_row + w * 4]);
        }
        out
    } else {
        let mut pixels_u32 = vec![0u32; w * h];
        let decode_res = match entry.tex_format {
            25 => texture2ddecoder::decode_bc7(&raw, w, h, &mut pixels_u32),
            29 | 28 => texture2ddecoder::decode_unity_crunch(&raw, w, h, &mut pixels_u32)
                .or_else(|_| texture2ddecoder::decode_crunch(&raw, w, h, &mut pixels_u32)),
            12 => texture2ddecoder::decode_bc3(&raw, w, h, &mut pixels_u32),
            10 => texture2ddecoder::decode_bc1(&raw, w, h, &mut pixels_u32),
            _ => return None,
        };
        if decode_res.is_err() {
            return None;
        }

        // Convert texture2ddecoder BGRA u32 -> RGBA u8 while flipping vertically (Unity bottom-up -> PNG top-down)
        let mut out = vec![0u8; w * h * 4];
        for y in 0..h {
            let src_y = h - 1 - y;
            let src_row = src_y * w;
            let dst_row = y * w * 4;
            for x in 0..w {
                let [b, g, r, a] = pixels_u32[src_row + x].to_le_bytes();
                let o = dst_row + x * 4;
                out[o] = r;
                out[o + 1] = g;
                out[o + 2] = b;
                out[o + 3] = a;
            }
        }
        out
    };

    // Crisp box-downsample large 512/1024 logos & kits to <= 256px for fast UI transfer & rendering
    let mut cur_w = w;
    let mut cur_h = h;
    while cur_w > 256 && cur_h > 256 && cur_w % 2 == 0 && cur_h % 2 == 0 {
        rgba_top_down = downsample_2x_rgba(&rgba_top_down, cur_w, cur_h);
        cur_w /= 2;
        cur_h /= 2;
    }

    encode_rgba_to_png(&rgba_top_down, cur_w as u32, cur_h as u32)
}

fn downsample_2x_rgba(src: &[u8], w: usize, h: usize) -> Vec<u8> {
    let nw = w / 2;
    let nh = h / 2;
    let mut dst = vec![0u8; nw * nh * 4];
    for y in 0..nh {
        for x in 0..nw {
            let coords = [
                (y * 2 * w + x * 2) * 4,
                (y * 2 * w + x * 2 + 1) * 4,
                ((y * 2 + 1) * w + x * 2) * 4,
                ((y * 2 + 1) * w + x * 2 + 1) * 4,
            ];
            let mut r_sum = 0u32;
            let mut g_sum = 0u32;
            let mut b_sum = 0u32;
            let mut a_sum = 0u32;
            for idx in coords {
                let a = src[idx + 3] as u32;
                r_sum += (src[idx] as u32) * a;
                g_sum += (src[idx + 1] as u32) * a;
                b_sum += (src[idx + 2] as u32) * a;
                a_sum += a;
            }
            let o = (y * nw + x) * 4;
            if a_sum > 0 {
                dst[o] = (r_sum / a_sum).min(255) as u8;
                dst[o + 1] = (g_sum / a_sum).min(255) as u8;
                dst[o + 2] = (b_sum / a_sum).min(255) as u8;
                dst[o + 3] = (a_sum / 4).min(255) as u8;
            }
        }
    }
    dst
}

fn encode_rgba_to_png(rgba: &[u8], width: u32, height: u32) -> Option<Vec<u8>> {
    let mut buf = Vec::with_capacity((width as usize * height as usize) / 2);
    {
        let mut encoder = png::Encoder::new(&mut buf, width, height);
        encoder.set_color(png::ColorType::Rgba);
        encoder.set_depth(png::BitDepth::Eight);
        encoder.set_compression(png::Compression::Fast);
        let mut writer = encoder.write_header().ok()?;
        writer.write_image_data(rgba).ok()?;
    }
    Some(buf)
}

fn detect_mime(bytes: &[u8], path: &Path) -> &'static str {
    if bytes.len() >= 8 && &bytes[0..4] == b"\x89PNG" {
        return "image/png";
    }
    if bytes.len() >= 3 && bytes[0] == 0xFF && bytes[1] == 0xD8 && bytes[2] == 0xFF {
        return "image/jpeg";
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return "image/webp";
    }
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("webp") => "image/webp",
        _ => "image/png",
    }
}

// ============================================================================
// Lightweight Local HTTP Server (127.0.0.1:27028)
// ============================================================================

fn read_http_request(stream: &mut TcpStream) -> Option<(String, String, Vec<u8>)> {
    let mut raw = Vec::with_capacity(4096);
    let mut chunk = [0u8; 4096];
    let mut header_end: Option<usize> = None;

    while header_end.is_none() {
        let n = match stream.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => n,
            Err(_) => return None,
        };
        raw.extend_from_slice(&chunk[..n]);
        if let Some(pos) = raw.windows(4).position(|w| w == b"\r\n\r\n") {
            header_end = Some(pos);
            break;
        }
        if raw.len() > MAX_HTTP_HEADER_BYTES {
            return None;
        }
    }

    let hdr_end = header_end?;
    let header_str = String::from_utf8_lossy(&raw[..hdr_end]);
    let mut lines = header_str.lines();
    let first_line = lines.next().unwrap_or("");
    let mut parts = first_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let raw_target = parts.next().unwrap_or("/").to_string();

    let mut content_length: usize = 0;
    for line in lines {
        if let Some((name, val)) = line.split_once(':') {
            if name.trim().eq_ignore_ascii_case("content-length") {
                if let Ok(len) = val.trim().parse::<usize>() {
                    content_length = len.min(MAX_HTTP_BODY_BYTES);
                }
            }
        }
    }

    let body_start = hdr_end + 4;
    if method.eq_ignore_ascii_case("POST") && content_length > 0 {
        let target_len = body_start + content_length;
        while raw.len() < target_len {
            let n = match stream.read(&mut chunk) {
                Ok(0) => break,
                Ok(n) => n,
                Err(_) => break,
            };
            raw.extend_from_slice(&chunk[..n]);
            if raw.len() > body_start + MAX_HTTP_BODY_BYTES {
                break;
            }
        }
    }

    let body_end = (body_start + content_length).min(raw.len());
    let body = if body_start < body_end {
        raw[body_start..body_end].to_vec()
    } else {
        Vec::new()
    };

    Some((method, raw_target, body))
}

fn write_http_response(stream: &mut TcpStream, header: &str, body: Option<&[u8]>) {
    let _ = stream.write_all(header.as_bytes());
    if let Some(bytes) = body {
        let _ = stream.write_all(bytes);
    }
    let _ = stream.flush();
    let _ = stream.shutdown(std::net::Shutdown::Write);
}

fn write_json_response(stream: &mut TcpStream, status_line: &str, body: &[u8], include_body: bool) {
    let header = format!(
        "HTTP/1.1 {status_line}\r\nContent-Type: application/json; charset=utf-8\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-cache\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    write_http_response(stream, &header, include_body.then_some(body));
}

fn handle_http_client(mut stream: TcpStream) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(3)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(5)));

    let Some((method, raw_target, req_body)) = read_http_request(&mut stream) else {
        return;
    };

    if method.eq_ignore_ascii_case("OPTIONS") {
        let resp = "HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, POST, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        write_http_response(&mut stream, resp, None);
        return;
    }

    let is_get = method.eq_ignore_ascii_case("GET");
    let is_head = method.eq_ignore_ascii_case("HEAD");
    let is_post = method.eq_ignore_ascii_case("POST");

    let (path, query) = match raw_target.split_once('?') {
        Some((p, q)) => (p, q),
        None => (raw_target.as_str(), ""),
    };

    if is_post {
        if path == "/rescan" || path == "/api/image/rescan" {
            let body = serde_json::to_vec(&rescan_assets()).unwrap_or_else(|_| b"{}".to_vec());
            write_json_response(&mut stream, "200 OK", &body, true);
            return;
        }
        if path == "/config" || path == "/api/image/config" {
            let parsed = match serde_json::from_slice::<serde_json::Value>(&req_body) {
                Ok(val) if val.is_object() => {
                    match serde_json::from_value::<AssetPathConfig>(val) {
                        Ok(cfg) => cfg,
                        Err(e) => {
                            let body = serde_json::to_vec(&serde_json::json!({
                                "ok": false,
                                "error": format!("JSON cấu hình đường dẫn không hợp lệ: {e}")
                            }))
                            .unwrap_or_else(|_| b"{\"ok\":false,\"error\":\"Invalid JSON\"}".to_vec());
                            write_json_response(&mut stream, "400 Bad Request", &body, true);
                            return;
                        }
                    }
                }
                _ => {
                    let body = serde_json::to_vec(&serde_json::json!({
                        "ok": false,
                        "error": "Body JSON cấu hình đường dẫn phải là một JSON object hợp lệ."
                    }))
                    .unwrap_or_else(|_| b"{\"ok\":false,\"error\":\"Invalid JSON\"}".to_vec());
                    write_json_response(&mut stream, "400 Bad Request", &body, true);
                    return;
                }
            };
            match validate_and_normalize_asset_paths(
                &parsed.custom_addr_data_root,
                &parsed.custom_graphics_root,
            ) {
                Ok(normalized) => {
                    set_path_config(normalized);
                    let body =
                        serde_json::to_vec(&rescan_assets()).unwrap_or_else(|_| b"{}".to_vec());
                    write_json_response(&mut stream, "200 OK", &body, true);
                }
                Err(err_msg) => {
                    let body = serde_json::to_vec(&serde_json::json!({
                        "ok": false,
                        "error": err_msg
                    }))
                    .unwrap_or_else(|_| b"{\"ok\":false,\"error\":\"Invalid paths\"}".to_vec());
                    write_json_response(&mut stream, "400 Bad Request", &body, true);
                }
            }
            return;
        }
        if matches!(
            path,
            "/status" | "/api/image/status" | "/image" | "/api/image"
        ) {
            let resp = "HTTP/1.1 405 Method Not Allowed\r\nAccess-Control-Allow-Origin: *\r\nAllow: GET, HEAD, OPTIONS\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
            write_http_response(&mut stream, resp, None);
            return;
        }
        let resp = "HTTP/1.1 404 Not Found\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        write_http_response(&mut stream, resp, None);
        return;
    }

    if !is_get && !is_head {
        let resp = "HTTP/1.1 405 Method Not Allowed\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        write_http_response(&mut stream, resp, None);
        return;
    }

    if path == "/status" || path == "/api/image/status" {
        let body = serde_json::to_vec(&get_asset_status()).unwrap_or_else(|_| b"{}".to_vec());
        write_json_response(&mut stream, "200 OK", &body, !is_head);
        return;
    }

    if matches!(
        path,
        "/rescan" | "/api/image/rescan" | "/config" | "/api/image/config"
    ) {
        let resp = "HTTP/1.1 405 Method Not Allowed\r\nAccess-Control-Allow-Origin: *\r\nAllow: POST, OPTIONS\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        write_http_response(&mut stream, resp, None);
        return;
    }

    if path == "/image" || path == "/api/image" {
        let qs = parse_query_params(query);
        let kind = qs.get("kind").map(|s| s.as_str()).unwrap_or("person");
        let uid = qs
            .get("uid")
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(0);
        let name = qs.get("name").map(|s| s.as_str()).unwrap_or("");

        if let Some((bytes, mime)) = resolve_image(kind, uid, name) {
            let header = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: {mime}\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: public, max-age=86400\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                bytes.len()
            );
            write_http_response(&mut stream, &header, (!is_head).then_some(bytes.as_slice()));
            return;
        }

        let body = b"{\"ok\":false,\"error\":\"Not found\"}";
        let header = format!(
            "HTTP/1.1 404 Not Found\r\nContent-Type: application/json\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: public, max-age=60\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            body.len()
        );
        write_http_response(&mut stream, &header, (!is_head).then_some(&body[..]));
        return;
    }

    let resp = "HTTP/1.1 404 Not Found\r\nAccess-Control-Allow-Origin: *\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
    write_http_response(&mut stream, resp, None);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicU64;

    static TEST_GLOBAL_ASSET_LOCK: Mutex<()> = Mutex::new(());
    static TEST_DIR_SEQ: AtomicU64 = AtomicU64::new(0);

    fn temp_assets_test_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "fm27_assets_test_{tag}_{}_{}",
            std::process::id(),
            TEST_DIR_SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).expect("create temp test dir");
        dir
    }

    struct ConfigRestoreGuard {
        prev: AssetPathConfig,
    }

    impl ConfigRestoreGuard {
        fn new() -> Self {
            Self {
                prev: get_path_config(),
            }
        }
    }

    impl Drop for ConfigRestoreGuard {
        fn drop(&mut self) {
            set_path_config(self.prev.clone());
            {
                let mut idx_guard = index_lock().write().unwrap_or_else(|e| e.into_inner());
                *idx_guard = None;
            }
            {
                let mut cache_guard = cache().lock().unwrap_or_else(|e| e.into_inner());
                cache_guard.clear();
            }
        }
    }

    #[test]
    fn normalize_folds_accents_and_aliases() {
        assert_eq!(normalize_asset_name("Benjamin Šeško"), "benjamin sesko");
        assert_eq!(normalize_asset_name("Lisandro Martínez"), "lisandro martinez");
        assert_eq!(normalize_asset_name("Kylian Mbappé"), "kylian mbappe");
        assert_eq!(normalize_asset_name("Martin Ødegaard"), "martin odegaard");
        assert!(club_alias_candidates("manchester united").contains(&"man utd".to_string()));
        assert!(comp_alias_candidates("uefa champions league").contains(&"champions league".to_string()));
    }

    #[test]
    fn resolve_custom_addr_data_dir_supports_all_hierarchy_levels() {
        let base = temp_assets_test_dir("addr_data_resolve");
        let game_root = base.join("Football Manager 27");
        let fm_data = game_root.join("fm_Data");
        let streaming = fm_data.join("StreamingAssets");
        let addr_data = streaming.join("AddrData");
        fs::create_dir_all(&addr_data).expect("create AddrData hierarchy");

        // Before any *.bundle file exists, resolution should reject empty folders.
        assert_eq!(resolve_custom_addr_data_dir(&addr_data), None);
        assert_eq!(resolve_custom_addr_data_dir(&game_root), None);

        // Once a *.bundle file is present in AddrData, all 4 directory levels resolve to AddrData.
        fs::write(addr_data.join("club-0.bundle"), b"UnityFS").expect("write dummy bundle");
        assert_eq!(resolve_custom_addr_data_dir(&addr_data), Some(addr_data.clone()));
        assert_eq!(resolve_custom_addr_data_dir(&streaming), Some(addr_data.clone()));
        assert_eq!(resolve_custom_addr_data_dir(&fm_data), Some(addr_data.clone()));
        assert_eq!(resolve_custom_addr_data_dir(&game_root), Some(addr_data.clone()));

        // Non-existent path and regular file must return None.
        assert_eq!(resolve_custom_addr_data_dir(&base.join("missing")), None);
        assert_eq!(
            resolve_custom_addr_data_dir(&addr_data.join("club-0.bundle")),
            None
        );

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn resolve_custom_graphics_dir_handles_direct_parent_and_missing() {
        let base = temp_assets_test_dir("graphics_resolve");
        let fm_user_dir = base.join("Football Manager 27");
        let graphics_dir = fm_user_dir.join("graphics");
        let standalone_pack = base.join("DF11_Facepack");
        let regular_file = base.join("not_a_dir.txt");

        fs::create_dir_all(&graphics_dir).expect("create graphics dir");
        fs::create_dir_all(&standalone_pack).expect("create standalone pack dir");
        fs::write(&regular_file, "hello").expect("create regular file");

        assert_eq!(
            resolve_custom_graphics_dir(&graphics_dir),
            Some(graphics_dir.clone())
        );
        assert_eq!(
            resolve_custom_graphics_dir(&fm_user_dir),
            Some(graphics_dir.clone())
        );
        assert_eq!(
            resolve_custom_graphics_dir(&standalone_pack),
            Some(standalone_pack.clone())
        );
        assert_eq!(resolve_custom_graphics_dir(&base.join("does_not_exist")), None);
        assert_eq!(resolve_custom_graphics_dir(&regular_file), None);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn rescan_assets_clears_image_cache_and_increments_generation() {
        let _lock = TEST_GLOBAL_ASSET_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let _restore = ConfigRestoreGuard::new();

        let base = temp_assets_test_dir("rescan_live");
        let addr_dir = base.join("AddrData");
        let graphics_dir = base.join("graphics");
        fs::create_dir_all(&addr_dir).expect("create dummy addr_dir");
        fs::create_dir_all(&graphics_dir).expect("create graphics_dir");
        // Dummy non-matching bundle so resolve_custom_addr_data_dir accepts addr_dir while keeping rescan instant.
        fs::write(addr_dir.join("dummy.bundle"), b"not-unity").expect("write dummy bundle");

        let png_v1 = encode_rgba_to_png(&[255, 0, 0, 255], 1, 1).expect("encode png v1");
        let png_v2 = encode_rgba_to_png(&[0, 255, 0, 255], 1, 1).expect("encode png v2");
        let png_second = encode_rgba_to_png(&[0, 0, 255, 255], 1, 1).expect("encode png 2");

        fs::write(graphics_dir.join("999001.png"), &png_v1).expect("write face v1");
        fs::write(
            graphics_dir.join("config.xml"),
            "<record from=\"999001\" to=\"graphics/pictures/person/999001/portrait\"/>\n",
        )
        .expect("write config.xml v1");

        set_path_config(AssetPathConfig {
            custom_addr_data_root: addr_dir.to_string_lossy().into_owned(),
            custom_graphics_root: graphics_dir.to_string_lossy().into_owned(),
        });

        let status1 = rescan_assets();
        assert_eq!(status1.custom_faces, 1);
        assert_eq!(status1.cached_images, 0);
        assert_eq!(
            status1.custom_graphics_root,
            graphics_dir.to_string_lossy()
        );
        assert_eq!(status1.graphics_root, graphics_dir.to_string_lossy());

        // Populate both hit cache and miss cache.
        let (bytes1, mime1) =
            resolve_image("person", 999001, "Alpha").expect("face 999001 should resolve");
        assert_eq!(mime1, "image/png");
        assert_eq!(bytes1, png_v1);
        assert!(resolve_image("person", 999002, "Beta").is_none());

        {
            let guard = cache().lock().unwrap_or_else(|e| e.into_inner());
            assert_eq!(guard.map.len(), 1);
            assert_eq!(guard.order.len(), 1);
            assert!(guard.total_bytes > 0);
            assert_eq!(guard.misses.len(), 1);
        }
        assert_eq!(get_asset_status().cached_images, 1);

        // Update face v1 -> v2 and add previously-missed player 999002.
        fs::write(graphics_dir.join("999001.png"), &png_v2).expect("write face v2");
        fs::write(graphics_dir.join("999002.png"), &png_second).expect("write face 999002");
        fs::write(
            graphics_dir.join("config.xml"),
            concat!(
                "<record from=\"999001\" to=\"graphics/pictures/person/999001/portrait\"/>\n",
                "<record from=\"999002\" to=\"graphics/pictures/person/999002/portrait\"/>\n"
            ),
        )
        .expect("write config.xml v2");

        let status2 = rescan_assets();
        assert_eq!(status2.generation, status1.generation + 1);
        assert_eq!(status2.custom_faces, 2);
        assert_eq!(status2.cached_images, 0);

        {
            let guard = cache().lock().unwrap_or_else(|e| e.into_inner());
            assert!(guard.map.is_empty());
            assert!(guard.order.is_empty());
            assert_eq!(guard.total_bytes, 0);
            assert!(guard.misses.is_empty());
        }

        // Verify fresh images are served (both updated face and previously-missed UID).
        let (bytes1_updated, _) =
            resolve_image("person", 999001, "Alpha").expect("updated 999001 should resolve");
        assert_eq!(bytes1_updated, png_v2);
        let (bytes2, _) =
            resolve_image("person", 999002, "Beta").expect("new 999002 should now resolve");
        assert_eq!(bytes2, png_second);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn local_http_server_supports_cors_rescan_and_config_endpoints() {
        let _lock = TEST_GLOBAL_ASSET_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let _restore = ConfigRestoreGuard::new();

        let base = temp_assets_test_dir("http_rescan");
        let addr_dir = base.join("AddrData");
        let graphics_dir = base.join("graphics");
        fs::create_dir_all(&addr_dir).expect("create addr_dir");
        fs::create_dir_all(&graphics_dir).expect("create graphics_dir");
        fs::write(addr_dir.join("dummy.bundle"), b"dummy").expect("write dummy bundle");

        set_path_config(AssetPathConfig {
            custom_addr_data_root: addr_dir.to_string_lossy().into_owned(),
            custom_graphics_root: graphics_dir.to_string_lossy().into_owned(),
        });
        let baseline = rescan_assets();

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind ephemeral port");
        let addr = listener.local_addr().expect("local addr");

        let send_raw = |req: &str| -> String {
            let server_listener = listener.try_clone().expect("clone listener");
            let server_thread = thread::spawn(move || {
                if let Ok((stream, _)) = server_listener.accept() {
                    handle_http_client(stream);
                }
            });
            let mut client = TcpStream::connect(addr).expect("connect test server");
            client.write_all(req.as_bytes()).expect("write request");
            let mut resp = String::new();
            client.read_to_string(&mut resp).expect("read response");
            server_thread.join().expect("join server");
            resp
        };

        // 1. OPTIONS preflight advertises POST and Content-Type.
        let opt_resp = send_raw("OPTIONS /rescan HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n");
        assert!(opt_resp.starts_with("HTTP/1.1 204 No Content\r\n"));
        assert!(opt_resp.contains("Access-Control-Allow-Origin: *"));
        assert!(opt_resp.contains("POST"));

        // 2. POST /rescan increments generation and returns full AssetStatus JSON.
        let rescan_resp = send_raw("POST /rescan HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 0\r\n\r\n");
        assert!(rescan_resp.starts_with("HTTP/1.1 200 OK\r\n"));
        assert!(rescan_resp.contains("Access-Control-Allow-Origin: *"));
        let (_, rescan_body) = rescan_resp.split_once("\r\n\r\n").expect("split rescan resp");
        let parsed: serde_json::Value = serde_json::from_str(rescan_body).expect("parse rescan json");
        assert_eq!(parsed["generation"].as_u64(), Some(baseline.generation + 1));
        assert_eq!(
            parsed["customGraphicsRoot"].as_str(),
            Some(graphics_dir.to_string_lossy().as_ref())
        );

        // 3. POST /config rejects invalid non-existent directory with 400 JSON.
        let bad_payload = r#"{"customAddrDataRoot":"Z:\\fm27_definitely_nonexistent_dir_xyz","customGraphicsRoot":""}"#;
        let bad_req = format!(
            "POST /config HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{bad_payload}",
            bad_payload.len()
        );
        let bad_resp = send_raw(&bad_req);
        assert!(bad_resp.starts_with("HTTP/1.1 400 Bad Request\r\n"));
        assert!(bad_resp.contains("Access-Control-Allow-Origin: *"));

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn extract_real_fm27_sample_pngs_if_installed() {
        let _lock = TEST_GLOBAL_ASSET_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let status = get_asset_status();
        println!(
            "AssetStatus: detected={} clubs={} comps={} players={} kits={} root={}",
            status.detected,
            status.indexed_clubs,
            status.indexed_competitions,
            status.indexed_players,
            status.indexed_kits,
            status.addr_data_root
        );
        if !status.detected {
            return;
        }
        assert!(status.indexed_clubs >= 20, "expected official club logos");
        assert!(status.indexed_players >= 500, "expected official player faces");
        assert!(status.indexed_competitions >= 10, "expected official comp logos");
        assert!(status.indexed_kits >= 50, "expected official 2D kits");

        let out_dir = PathBuf::from(
            r"C:\Users\NQT\.t3\userdata\providers\antigravity\dabf9ae2e694b88ffc659507984f6919958fe1698b889feb59e7f30c0becf4a5\antigravity-acp\brain\2b8ae472-87f0-474e-984b-e83efceb8df1\v6_assets_verify",
        );
        let _ = fs::create_dir_all(&out_dir);

        let samples = [
            ("club", 680u64, "Man Utd", "club_man_utd.png"),
            ("club", 602u64, "Arsenal", "club_arsenal.png"),
            ("competition", 11u64, "Premier League", "comp_premier_league.png"),
            ("competition", 1301394u64, "UEFA Champions League", "comp_ucl.png"),
            ("person", 43124203u64, "Bruno Fernandes", "player_bruno_fernandes.png"),
            ("person", 2000123586u64, "Kobbie Mainoo", "player_kobbie_mainoo.png"),
            ("person", 62246288u64, "Benjamin Šeško", "player_benjamin_sesko.png"),
            ("kit", 680u64, "Man Utd", "kit_man_utd_home.png"),
        ];
        for (kind, uid, name, filename) in samples {
            let (bytes, mime) = resolve_image(kind, uid, name)
                .unwrap_or_else(|| panic!("Missing FM27 asset: {kind} / {name}"));
            assert_eq!(mime, "image/png");
            assert!(bytes.len() > 1000 && &bytes[0..4] == b"\x89PNG");
            let _ = fs::write(out_dir.join(filename), &bytes);
            println!("Extracted {filename} ({} bytes)", bytes.len());
        }
    }
}
