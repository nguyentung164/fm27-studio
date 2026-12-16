//! Atomic local JSON persistence, rolling 3-generation backups, corrupt-file
//! recovery, storage health inspection, and sanitized JSON export helpers for
//! FM27 Studio (`vault.json`, `freezes.json`, `presets.json`, `action_log.json`,
//! `dev_snapshots.json`, `settings.json`, `asset_paths.json`).

use crate::game_assets;
use crate::game_launcher;
use serde::de::{self, MapAccess, Visitor};
use serde::{Deserialize, Serialize};
use std::fmt;
use std::fs;
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

pub(crate) const ROLLING_BACKUP_GENERATIONS: usize = 3;
pub(crate) const MAX_EXPORT_STEM_CHARS: usize = 120;
pub(crate) const MAX_EXPORT_STEM_BYTES: usize = 200;
pub(crate) const DEV_SNAPSHOTS_FILE: &str = "dev_snapshots.json";
pub(crate) const DEV_SNAPSHOTS_DEFAULT: &str = "[]";
pub(crate) const ASSET_PATHS_FILE: &str = "asset_paths.json";
pub(crate) const GAME_LAUNCH_FILE: &str = "game_launch.json";
pub(crate) const MONITORED_STORAGE_FILES: [&str; 6] = [
    "vault.json",
    "freezes.json",
    "presets.json",
    "action_log.json",
    DEV_SNAPSHOTS_FILE,
    "settings.json",
];

static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);
static STORAGE_LOCK: Mutex<()> = Mutex::new(());

fn format_f64_clean(v: f64) -> Result<String, &'static str> {
    if !v.is_finite() {
        return Err("non-finite floating point number");
    }
    if v == 0.0 {
        return Ok("0".to_string());
    }
    Ok(v.to_string())
}

fn deserialize_scalar_to_string<'de, D>(deserializer: D) -> Result<String, D::Error>
where
    D: serde::Deserializer<'de>,
{
    struct ScalarToStringVisitor;

    impl Visitor<'_> for ScalarToStringVisitor {
        type Value = String;

        fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
            formatter.write_str("a string, number, or boolean")
        }

        fn visit_str<E>(self, v: &str) -> Result<Self::Value, E>
        where
            E: de::Error,
        {
            Ok(v.to_string())
        }

        fn visit_string<E>(self, v: String) -> Result<Self::Value, E>
        where
            E: de::Error,
        {
            Ok(v)
        }

        fn visit_i64<E>(self, v: i64) -> Result<Self::Value, E>
        where
            E: de::Error,
        {
            Ok(v.to_string())
        }

        fn visit_u64<E>(self, v: u64) -> Result<Self::Value, E>
        where
            E: de::Error,
        {
            Ok(v.to_string())
        }

        fn visit_f64<E>(self, v: f64) -> Result<Self::Value, E>
        where
            E: de::Error,
        {
            format_f64_clean(v).map_err(E::custom)
        }

        fn visit_bool<E>(self, v: bool) -> Result<Self::Value, E>
        where
            E: de::Error,
        {
            Ok(if v { "true" } else { "false" }.to_string())
        }
    }

    deserializer.deserialize_any(ScalarToStringVisitor)
}

struct ScalarString(String);

impl<'de> Deserialize<'de> for ScalarString {
    fn deserialize<D>(deserializer: D) -> Result<Self, D::Error>
    where
        D: serde::Deserializer<'de>,
    {
        deserialize_scalar_to_string(deserializer).map(ScalarString)
    }
}

fn deserialize_preset_values<'de, D>(
    deserializer: D,
) -> Result<serde_json::Map<String, serde_json::Value>, D::Error>
where
    D: serde::Deserializer<'de>,
{
    struct PresetValuesMapVisitor;

    impl<'de> Visitor<'de> for PresetValuesMapVisitor {
        type Value = serde_json::Map<String, serde_json::Value>;

        fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
            formatter.write_str("a JSON object of scalar values")
        }

        fn visit_map<A>(self, mut map: A) -> Result<Self::Value, A::Error>
        where
            A: MapAccess<'de>,
        {
            let mut out = serde_json::Map::new();
            while let Some((k, v)) = map.next_entry::<String, ScalarString>()? {
                out.insert(k, serde_json::Value::String(v.0));
            }
            Ok(out)
        }
    }

    struct OptionalPresetValuesVisitor;

    impl<'de> Visitor<'de> for OptionalPresetValuesVisitor {
        type Value = serde_json::Map<String, serde_json::Value>;

        fn expecting(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
            formatter.write_str("a JSON object or null")
        }

        fn visit_none<E>(self) -> Result<Self::Value, E>
        where
            E: de::Error,
        {
            Ok(serde_json::Map::new())
        }

        fn visit_unit<E>(self) -> Result<Self::Value, E>
        where
            E: de::Error,
        {
            Ok(serde_json::Map::new())
        }

        fn visit_some<D2>(self, deserializer: D2) -> Result<Self::Value, D2::Error>
        where
            D2: serde::Deserializer<'de>,
        {
            deserializer.deserialize_map(PresetValuesMapVisitor)
        }
    }

    deserializer.deserialize_option(OptionalPresetValuesVisitor)
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct PresetEntry {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path: Option<String>,
    pub name: String,
    #[serde(deserialize_with = "deserialize_scalar_to_string")]
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PresetItem {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub category: String,
    #[serde(default)]
    pub description: String,
    #[serde(default, deserialize_with = "deserialize_preset_values")]
    pub values: serde_json::Map<String, serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub entries: Option<Vec<PresetEntry>>,
    #[serde(default, rename = "builtIn", skip_serializing_if = "Option::is_none")]
    pub built_in: Option<bool>,
    #[serde(default)]
    pub created_at: String,
}

fn app_data_file(app: &AppHandle, file_name: &str) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("Failed to create dir: {e}"))?;
    Ok(dir.join(file_name))
}

fn allocate_unique_backup_file(path: &Path) -> Result<(PathBuf, fs::File), String> {
    let file_name = path
        .file_name()
        .ok_or_else(|| format!("Invalid backup path (missing file name): {}", path.display()))?;
    let unix_ms = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);

    for attempt in 0u64..10_000 {
        let mut bak_name = file_name.to_os_string();
        if attempt == 0 {
            bak_name.push(format!(".corrupt.{unix_ms}.bak"));
        } else {
            bak_name.push(format!(".corrupt.{unix_ms}.{attempt}.bak"));
        }
        let bak_path = path.with_file_name(bak_name);
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&bak_path)
        {
            Ok(file) => return Ok((bak_path, file)),
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            Err(e) => {
                return Err(format!(
                    "Failed to create corrupt backup file '{}': {e}",
                    bak_path.display()
                ));
            }
        }
    }

    Err(format!(
        "Failed to allocate unique corrupt backup filename for '{}'",
        path.display()
    ))
}

fn backup_corrupt_file_inner(path: &Path, remove_source: bool) -> Result<PathBuf, String> {
    clear_readonly_if_exists(path);

    let mut src = fs::File::open(path).map_err(|e| {
        format!(
            "Failed to open corrupt file '{}' for backup: {e}",
            path.display()
        )
    })?;

    let (bak_path, mut dst) = allocate_unique_backup_file(path)?;

    if let Err(e) = std::io::copy(&mut src, &mut dst).and_then(|_| dst.sync_all()) {
        drop(dst);
        let _ = fs::remove_file(&bak_path);
        return Err(format!(
            "Failed to copy corrupt file '{}' to '{}': {e}",
            path.display(),
            bak_path.display()
        ));
    }
    drop(dst);
    drop(src);

    if remove_source {
        clear_readonly_if_exists(path);
        const RETRY_DELAYS_MS: [u64; 3] = [15, 30, 60];
        let mut last_err: Option<std::io::Error> = None;
        for next_delay_ms in RETRY_DELAYS_MS
            .iter()
            .copied()
            .map(Some)
            .chain(std::iter::once(None))
        {
            match fs::remove_file(path) {
                Ok(()) => {
                    last_err = None;
                    break;
                }
                Err(e) if e.kind() == ErrorKind::NotFound => {
                    last_err = None;
                    break;
                }
                Err(e) => {
                    let retryable = is_retryable_rename_error(&e);
                    last_err = Some(e);
                    match (retryable, next_delay_ms) {
                        (true, Some(delay_ms)) => {
                            clear_readonly_if_exists(path);
                            thread::sleep(Duration::from_millis(delay_ms));
                        }
                        _ => break,
                    }
                }
            }
        }
        if let Some(e) = last_err {
            return Err(format!(
                "Backed up corrupt file to '{}', but failed to remove original '{}': {e}",
                bak_path.display(),
                path.display()
            ));
        }
    }

    Ok(bak_path)
}

fn backup_corrupt_file(path: &Path) -> Result<PathBuf, String> {
    backup_corrupt_file_inner(path, true)
}

fn backup_corrupt_file_copy(path: &Path) -> Result<PathBuf, String> {
    backup_corrupt_file_inner(path, false)
}

fn is_retryable_rename_error(err: &std::io::Error) -> bool {
    matches!(
        err.kind(),
        ErrorKind::PermissionDenied | ErrorKind::AlreadyExists
    ) || matches!(err.raw_os_error(), Some(5 | 32 | 33 | 183))
}

fn clear_readonly_if_exists(path: &Path) {
    if let Ok(meta) = fs::metadata(path) {
        let mut perms = meta.permissions();
        if perms.readonly() {
            #[allow(clippy::permissions_set_readonly_false)]
            perms.set_readonly(false);
            let _ = fs::set_permissions(path, perms);
        }
    }
}

pub(crate) fn atomic_write_string(path: &Path, content: &str) -> Result<(), String> {
    let parent = path
        .parent()
        .ok_or_else(|| "Invalid storage path: missing parent directory".to_string())?;
    let parent = if parent.as_os_str().is_empty() {
        Path::new(".")
    } else {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create dir: {e}"))?;
        parent
    };

    let file_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("data.json");
    let pid = std::process::id();

    let mut opened: Option<(PathBuf, fs::File)> = None;
    for _ in 0..8 {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let seq = TMP_COUNTER.fetch_add(1, Ordering::Relaxed);
        let candidate = parent.join(format!(".{file_name}.{pid}.{nanos}.{seq}.tmp"));
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => {
                opened = Some((candidate, file));
                break;
            }
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(format!("Failed to create temp file: {e}")),
        }
    }

    let (tmp_path, mut file) = opened
        .ok_or_else(|| "Failed to create unique temp file after 8 attempts".to_string())?;

    if let Err(e) = file
        .write_all(content.as_bytes())
        .and_then(|_| file.sync_all())
    {
        drop(file);
        let _ = fs::remove_file(&tmp_path);
        return Err(format!("Write error: {e}"));
    }
    drop(file);

    const RETRY_DELAYS_MS: [u64; 5] = [15, 30, 60, 120, 240];
    let mut last_err: Option<std::io::Error> = None;

    for next_delay_ms in RETRY_DELAYS_MS
        .iter()
        .copied()
        .map(Some)
        .chain(std::iter::once(None))
    {
        match fs::rename(&tmp_path, path) {
            Ok(()) => return Ok(()),
            Err(e) => {
                let retryable = is_retryable_rename_error(&e);
                last_err = Some(e);
                match (retryable, next_delay_ms) {
                    (true, Some(delay_ms)) => {
                        clear_readonly_if_exists(path);
                        thread::sleep(Duration::from_millis(delay_ms));
                    }
                    _ => break,
                }
            }
        }
    }

    let _ = fs::remove_file(&tmp_path);
    let err = last_err
        .map(|e| e.to_string())
        .unwrap_or_else(|| "unknown error".to_string());
    Err(format!("Atomic rename error: {err}"))
}

fn rolling_backup_path(target: &Path, generation: usize) -> Option<PathBuf> {
    let file_name = target.file_name()?;
    let mut bak_name = file_name.to_os_string();
    bak_name.push(format!(".bak.{generation}"));
    Some(target.with_file_name(bak_name))
}

/// Rotates up to `max_generations` rolling backups (`.bak.1`, `.bak.2`, `.bak.3`) before an
/// overwrite of `target`. Best-effort by design: filesystem errors are swallowed so they never
/// block or fail the primary atomic write.
fn rotate_rolling_backups(target: &Path, max_generations: usize) {
    if max_generations == 0 {
        return;
    }

    let meta = match fs::metadata(target) {
        Ok(m) if m.is_file() && m.len() > 0 => m,
        _ => return,
    };
    let _ = meta;

    for gen in (1..max_generations).rev() {
        let (Some(src), Some(dst)) = (
            rolling_backup_path(target, gen),
            rolling_backup_path(target, gen + 1),
        ) else {
            continue;
        };
        if !src.exists() {
            continue;
        }
        clear_readonly_if_exists(&dst);
        clear_readonly_if_exists(&src);
        if fs::rename(&src, &dst).is_err() {
            let _ = fs::remove_file(&dst);
            let _ = fs::rename(&src, &dst);
        }
    }

    if let Some(bak1) = rolling_backup_path(target, 1) {
        clear_readonly_if_exists(&bak1);
        if fs::copy(target, &bak1).is_ok() {
            clear_readonly_if_exists(&bak1);
        }
    }
}

fn atomic_write_with_rolling_backup(path: &Path, content: &str) -> Result<(), String> {
    rotate_rolling_backups(path, ROLLING_BACKUP_GENERATIONS);
    atomic_write_string(path, content)
}

fn is_critical_json_store(file_name: &str) -> bool {
    matches!(
        file_name,
        "vault.json" | "freezes.json" | "presets.json" | "action_log.json" | DEV_SNAPSHOTS_FILE
    )
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StorageFileHealth {
    name: String,
    exists: bool,
    size_bytes: u64,
    backup_count: usize,
    modified_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct StorageHealthReport {
    ok: bool,
    data_dir: String,
    stores: Vec<StorageFileHealth>,
}

pub(crate) fn collect_storage_health(dir: &Path) -> StorageHealthReport {
    let mut stores = Vec::with_capacity(MONITORED_STORAGE_FILES.len());
    for file_name in MONITORED_STORAGE_FILES {
        let path = dir.join(file_name);
        let (exists, size_bytes, modified_ms) = match fs::metadata(&path) {
            Ok(meta) if meta.is_file() => {
                let mtime_ms = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_millis().min(u128::from(u64::MAX)) as u64)
                    .unwrap_or(0);
                (true, meta.len(), mtime_ms)
            }
            _ => (false, 0, 0),
        };
        let mut backup_count = 0usize;
        for gen in 1..=ROLLING_BACKUP_GENERATIONS {
            if let Some(bak) = rolling_backup_path(&path, gen) {
                if bak.is_file() {
                    backup_count += 1;
                }
            }
        }
        stores.push(StorageFileHealth {
            name: file_name.to_string(),
            exists,
            size_bytes,
            backup_count,
            modified_ms,
        });
    }

    StorageHealthReport {
        ok: true,
        data_dir: dir.to_string_lossy().into_owned(),
        stores,
    }
}

pub(crate) fn get_storage_health_json(app: &AppHandle) -> Result<String, String> {
    let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;
    let report = collect_storage_health(&dir);
    serde_json::to_string(&report).map_err(|e| format!("Failed to serialize storage health: {e}"))
}

fn is_windows_reserved_stem(stem: &str) -> bool {
    matches!(
        stem.to_ascii_uppercase().as_str(),
        "CON"
            | "PRN"
            | "AUX"
            | "NUL"
            | "COM1"
            | "COM2"
            | "COM3"
            | "COM4"
            | "COM5"
            | "COM6"
            | "COM7"
            | "COM8"
            | "COM9"
            | "LPT1"
            | "LPT2"
            | "LPT3"
            | "LPT4"
            | "LPT5"
            | "LPT6"
            | "LPT7"
            | "LPT8"
            | "LPT9"
    )
}

fn truncate_stem(input: &str) -> String {
    let mut out = String::new();
    for (char_count, ch) in input.chars().enumerate() {
        let ch_len = ch.len_utf8();
        if char_count >= MAX_EXPORT_STEM_CHARS || out.len() + ch_len > MAX_EXPORT_STEM_BYTES {
            break;
        }
        out.push(ch);
    }
    out.trim_matches(|c: char| c.is_whitespace() || c == '.')
        .to_string()
}

pub(crate) fn sanitize_export_filename(filename: &str) -> String {
    let raw_base = filename
        .rsplit(['/', '\\'])
        .find(|seg| !seg.trim().is_empty())
        .unwrap_or("");

    let mut cleaned: String = raw_base
        .chars()
        .filter(|&c| {
            !matches!(c, '/' | '\\' | '<' | '>' | ':' | '"' | '|' | '?' | '*') && !c.is_control()
        })
        .collect();

    cleaned = cleaned
        .trim_matches(|c: char| c.is_whitespace() || c == '.')
        .to_string();

    if cleaned.is_empty() {
        return "fm27-export.json".to_string();
    }

    let stem_raw = if cleaned.len() >= 5
        && cleaned.as_bytes()[cleaned.len() - 5..].eq_ignore_ascii_case(b".json")
    {
        &cleaned[..cleaned.len() - 5]
    } else {
        cleaned.as_str()
    };

    let mut stem = truncate_stem(stem_raw.trim_matches(|c: char| c.is_whitespace() || c == '.'));
    if stem.is_empty() {
        return "fm27-export.json".to_string();
    }

    let first_component = stem.split('.').next().unwrap_or("").trim_end();
    if is_windows_reserved_stem(first_component) {
        stem = truncate_stem(&format!("export-{stem}"));
    }

    format!("{stem}.json")
}

fn write_validated_export_json(
    dir: &Path,
    filename: &str,
    content: &str,
) -> Result<PathBuf, String> {
    fs::create_dir_all(dir)
        .map_err(|e| format!("Failed to create export directory '{}': {e}", dir.display()))?;

    let sanitized = sanitize_export_filename(filename);
    let stem = Path::new(&sanitized)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or("fm27-export");
    let ext = Path::new(&sanitized)
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("json");

    let mut allocated: Option<(PathBuf, fs::File)> = None;
    for idx in 0u32..=10_000 {
        let candidate = if idx == 0 {
            dir.join(&sanitized)
        } else {
            dir.join(format!("{stem}-{idx}.{ext}"))
        };
        match fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&candidate)
        {
            Ok(file) => {
                allocated = Some((candidate, file));
                break;
            }
            Err(e) if e.kind() == ErrorKind::AlreadyExists => continue,
            Err(e) => {
                return Err(format!(
                    "Failed to create export file '{}': {e}",
                    candidate.display()
                ));
            }
        }
    }

    let (target_path, mut file) = allocated.ok_or_else(|| {
        format!("Unable to find available filename for '{sanitized}' in export directory")
    })?;

    if let Err(e) = file
        .write_all(content.as_bytes())
        .and_then(|_| file.sync_all())
    {
        drop(file);
        let _ = fs::remove_file(&target_path);
        return Err(format!(
            "Failed to write export file '{}': {e}",
            target_path.display()
        ));
    }

    Ok(target_path)
}

fn export_json_to_candidates(
    dir_candidates: &[PathBuf],
    filename: &str,
    content: &str,
    mut errors: Vec<String>,
) -> Result<PathBuf, String> {
    for dir in dir_candidates {
        match write_validated_export_json(dir, filename, content) {
            Ok(saved_path) => return Ok(saved_path),
            Err(e) => errors.push(format!("{}: {e}", dir.display())),
        }
    }

    Err(format!(
        "Failed to resolve or write export directory ({})",
        errors.join("; ")
    ))
}

#[cfg(test)]
fn export_json_to_dir(dir: &Path, filename: &str, content: &str) -> Result<PathBuf, String> {
    serde_json::from_str::<serde_json::Value>(content)
        .map_err(|e| format!("Invalid JSON content for export: {e}"))?;
    write_validated_export_json(dir, filename, content)
}

pub(crate) fn export_json_file_sync(
    app: &AppHandle,
    filename: &str,
    content: &str,
) -> Result<String, String> {
    serde_json::from_str::<serde_json::Value>(content)
        .map_err(|e| format!("Invalid JSON content for export: {e}"))?;

    let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());

    let mut dir_candidates = Vec::new();
    let mut resolve_errors = Vec::new();
    match app.path().download_dir() {
        Ok(d) => dir_candidates.push(d),
        Err(e) => resolve_errors.push(format!("download_dir: {e}")),
    }
    match app.path().desktop_dir() {
        Ok(d) => dir_candidates.push(d),
        Err(e) => resolve_errors.push(format!("desktop_dir: {e}")),
    }
    match app.path().app_data_dir() {
        Ok(d) => dir_candidates.push(d),
        Err(e) => resolve_errors.push(format!("app_data_dir: {e}")),
    }

    let saved_path = export_json_to_candidates(&dir_candidates, filename, content, resolve_errors)?;
    Ok(saved_path.to_string_lossy().into_owned())
}

fn load_presets_unlocked(path: &Path) -> Result<Vec<PresetItem>, String> {
    if !path.exists() {
        return Ok(Vec::new());
    }
    let content = fs::read_to_string(path).map_err(|e| format!("Read error: {e}"))?;
    let parsed: serde_json::Value = match serde_json::from_str(&content) {
        Ok(val) => val,
        Err(_) => {
            backup_corrupt_file(path)?;
            return Ok(Vec::new());
        }
    };

    let Some(elements) = parsed.as_array() else {
        backup_corrupt_file(path)?;
        return Ok(Vec::new());
    };

    let mut recovered = Vec::with_capacity(elements.len());
    let mut skipped = 0usize;
    for elem in elements {
        match serde_json::from_value::<PresetItem>(elem.clone()) {
            Ok(item) => recovered.push(item),
            Err(e) => {
                skipped += 1;
                eprintln!("[FM27 Studio] Skipping malformed preset entry during recovery: {e}");
            }
        }
    }

    if skipped > 0 {
        backup_corrupt_file_copy(path)?;
    }

    Ok(recovered)
}

pub(crate) fn load_presets_sync(app: &AppHandle) -> Result<Vec<PresetItem>, String> {
    let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = app_data_file(app, "presets.json")?;
    load_presets_unlocked(&path)
}

pub(crate) fn save_preset_sync(
    app: &AppHandle,
    preset: PresetItem,
) -> Result<Vec<PresetItem>, String> {
    let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = app_data_file(app, "presets.json")?;
    let mut items = load_presets_unlocked(&path)?;
    if let Some(existing) = items.iter_mut().find(|p| p.id == preset.id) {
        *existing = preset;
    } else {
        items.insert(0, preset);
    }
    let json =
        serde_json::to_string_pretty(&items).map_err(|e| format!("Serialize error: {e}"))?;
    atomic_write_with_rolling_backup(&path, &json)?;
    Ok(items)
}

pub(crate) fn delete_preset_sync(app: &AppHandle, id: &str) -> Result<Vec<PresetItem>, String> {
    let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = app_data_file(app, "presets.json")?;
    let mut items = load_presets_unlocked(&path)?;
    items.retain(|p| p.id != id);
    let json =
        serde_json::to_string_pretty(&items).map_err(|e| format!("Serialize error: {e}"))?;
    atomic_write_with_rolling_backup(&path, &json)?;
    Ok(items)
}

fn json_root_matches_default(val: &serde_json::Value, default_json: &str) -> bool {
    match default_json.trim() {
        "[]" => val.is_array(),
        "{}" => val.is_object(),
        _ => true,
    }
}

fn load_json_store_from_path(
    path: &Path,
    file_name: &str,
    default_json: &str,
) -> Result<String, String> {
    if !path.exists() {
        return Ok(default_json.to_string());
    }
    let content =
        fs::read_to_string(path).map_err(|e| format!("Failed to read {file_name}: {e}"))?;
    let is_valid = match serde_json::from_str::<serde_json::Value>(&content) {
        Ok(val) => json_root_matches_default(&val, default_json),
        Err(_) => false,
    };
    if !is_valid {
        backup_corrupt_file(path)?;
        return Ok(default_json.to_string());
    }
    Ok(content)
}

pub(crate) fn load_json_store(
    app: &AppHandle,
    file_name: &str,
    default_json: &str,
) -> Result<String, String> {
    let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = app_data_file(app, file_name)?;
    load_json_store_from_path(&path, file_name, default_json)
}

fn save_json_store_with<F>(
    file_name: &str,
    json: &str,
    expected_default: &str,
    resolve_path: F,
) -> Result<(), String>
where
    F: FnOnce() -> Result<PathBuf, String>,
{
    let val = serde_json::from_str::<serde_json::Value>(json)
        .map_err(|e| format!("Invalid JSON for {file_name}: {e}"))?;
    if !json_root_matches_default(&val, expected_default) {
        return Err(format!(
            "Invalid JSON root type for {file_name}: expected {expected_default}"
        ));
    }
    let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = resolve_path()?;
    if is_critical_json_store(file_name) {
        atomic_write_with_rolling_backup(&path, json)
    } else {
        atomic_write_string(&path, json)
    }
}

pub(crate) fn save_json_store(
    app: &AppHandle,
    file_name: &str,
    json: &str,
    expected_default: &str,
) -> Result<(), String> {
    save_json_store_with(file_name, json, expected_default, || {
        app_data_file(app, file_name)
    })
}

fn load_asset_path_config_from_path(
    path: &Path,
) -> Result<game_assets::AssetPathConfig, String> {
    if !path.exists() {
        return Ok(game_assets::AssetPathConfig::default());
    }
    let content = fs::read_to_string(path)
        .map_err(|e| format!("Failed to read {ASSET_PATHS_FILE}: {e}"))?;
    let parsed = serde_json::from_str::<serde_json::Value>(&content)
        .ok()
        .filter(|val| val.is_object())
        .and_then(|val| serde_json::from_value::<game_assets::AssetPathConfig>(val).ok());
    match parsed {
        Some(mut cfg) => {
            cfg.custom_addr_data_root = cfg.custom_addr_data_root.trim().to_string();
            cfg.custom_graphics_root = cfg.custom_graphics_root.trim().to_string();
            Ok(cfg)
        }
        None => {
            backup_corrupt_file(path)?;
            Ok(game_assets::AssetPathConfig::default())
        }
    }
}

fn save_asset_path_config_to_path(
    path: &Path,
    config: &game_assets::AssetPathConfig,
) -> Result<(), String> {
    let json = serde_json::to_string_pretty(config)
        .map_err(|e| format!("Serialize error for {ASSET_PATHS_FILE}: {e}"))?;
    atomic_write_string(path, &json)
}

pub(crate) fn save_asset_path_config(
    app: &AppHandle,
    config: &game_assets::AssetPathConfig,
) -> Result<(), String> {
    let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = app_data_file(app, ASSET_PATHS_FILE)?;
    save_asset_path_config_to_path(&path, config)
}

pub(crate) fn load_asset_path_config_or_default(app: &AppHandle) -> game_assets::AssetPathConfig {
    let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    match app_data_file(app, ASSET_PATHS_FILE)
        .and_then(|path| load_asset_path_config_from_path(&path))
    {
        Ok(cfg) => cfg,
        Err(e) => {
            eprintln!("[FM27 Studio] Failed to load {ASSET_PATHS_FILE}: {e}");
            game_assets::AssetPathConfig::default()
        }
    }
}

pub(crate) fn load_existing_asset_path_config(
    app: &AppHandle,
) -> Option<game_assets::AssetPathConfig> {
    let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    app_data_file(app, ASSET_PATHS_FILE)
        .ok()
        .filter(|p| p.exists())
        .and_then(|p| load_asset_path_config_from_path(&p).ok())
}

fn load_game_launch_config_from_path(
    path: &Path,
) -> Result<game_launcher::GameLaunchConfig, String> {
    if !path.exists() {
        return Ok(game_launcher::GameLaunchConfig::default());
    }
    let content = fs::read_to_string(path)
        .map_err(|e| format!("Failed to read {GAME_LAUNCH_FILE}: {e}"))?;
    let parsed = serde_json::from_str::<serde_json::Value>(&content)
        .ok()
        .filter(|val| val.is_object())
        .and_then(|val| serde_json::from_value::<game_launcher::GameLaunchConfig>(val).ok());
    match parsed {
        Some(mut cfg) => {
            cfg.custom_exe_path = cfg.custom_exe_path.trim().to_string();
            cfg.custom_args = cfg.custom_args.trim().to_string();
            Ok(cfg)
        }
        None => {
            backup_corrupt_file(path)?;
            Ok(game_launcher::GameLaunchConfig::default())
        }
    }
}

pub(crate) fn save_game_launch_config(
    app: &AppHandle,
    config: &game_launcher::GameLaunchConfig,
) -> Result<(), String> {
    let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let path = app_data_file(app, GAME_LAUNCH_FILE)?;
    let json = serde_json::to_string_pretty(config)
        .map_err(|e| format!("Serialize error for {GAME_LAUNCH_FILE}: {e}"))?;
    atomic_write_string(&path, &json)
}

pub(crate) fn load_game_launch_config_or_default(
    app: &AppHandle,
) -> game_launcher::GameLaunchConfig {
    let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    match app_data_file(app, GAME_LAUNCH_FILE)
        .and_then(|path| load_game_launch_config_from_path(&path))
    {
        Ok(cfg) => cfg,
        Err(e) => {
            eprintln!("[FM27 Studio] Failed to load {GAME_LAUNCH_FILE}: {e}");
            game_launcher::GameLaunchConfig::default()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_test_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "fm27_studio_storage_test_{tag}_{}_{}",
            std::process::id(),
            TMP_COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).expect("create test dir");
        dir
    }

    fn list_corrupt_backups(dir: &Path, orig_name: &str) -> Vec<PathBuf> {
        let prefix = format!("{orig_name}.corrupt.");
        let mut backups: Vec<PathBuf> = fs::read_dir(dir)
            .expect("read dir")
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .filter(|p| {
                p.file_name()
                    .and_then(|n| n.to_str())
                    .map(|n| n.starts_with(&prefix) && n.ends_with(".bak"))
                    .unwrap_or(false)
            })
            .collect();
        backups.sort();
        backups
    }

    #[test]
    fn corrupt_presets_is_backed_up_not_wiped() {
        let dir = temp_test_dir("corrupt_presets");
        let path = dir.join("presets.json");
        fs::write(&path, "{ invalid json").expect("write corrupt presets");

        let loaded = load_presets_unlocked(&path).expect("load should succeed with empty vec");
        assert!(loaded.is_empty());
        assert!(!path.exists());

        let backups = list_corrupt_backups(&dir, "presets.json");
        assert_eq!(backups.len(), 1);
        assert_eq!(
            fs::read_to_string(&backups[0]).expect("backup should exist"),
            "{ invalid json"
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn backup_corrupt_file_timestamped_non_clobbering_and_readonly() {
        let dir = temp_test_dir("corrupt_backup_unique");
        let path = dir.join("vault.json");

        // First corrupt file (read-only) must still be backed up and removed.
        fs::write(&path, "first-corrupt").expect("write first");
        let mut perms = fs::metadata(&path).unwrap().permissions();
        perms.set_readonly(true);
        fs::set_permissions(&path, perms).expect("set readonly");
        let bak1 = backup_corrupt_file(&path).expect("first backup should succeed");
        assert!(!path.exists());
        assert_eq!(fs::read_to_string(&bak1).unwrap(), "first-corrupt");

        // Immediate second corrupt file (potentially within the same millisecond) must NOT overwrite bak1.
        fs::write(&path, "second-corrupt").expect("write second");
        let bak2 = backup_corrupt_file(&path).expect("second backup should succeed");
        assert!(!path.exists());
        assert_ne!(bak1, bak2);
        assert_eq!(fs::read_to_string(&bak1).unwrap(), "first-corrupt");
        assert_eq!(fs::read_to_string(&bak2).unwrap(), "second-corrupt");

        // Backing up a nonexistent file must return Err (never silently succeed).
        assert!(backup_corrupt_file(&dir.join("missing.json")).is_err());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn load_json_store_validates_root_type_and_backs_up_mismatch() {
        let dir = temp_test_dir("json_store_root_type");

        // "null" inside array store vault.json -> treated as corrupt, backed up, returns "[]".
        let vault_path = dir.join("vault.json");
        fs::write(&vault_path, "null").expect("write null vault");
        let res = load_json_store_from_path(&vault_path, "vault.json", "[]")
            .expect("should recover array store");
        assert_eq!(res, "[]");
        assert!(!vault_path.exists());
        let backups1 = list_corrupt_backups(&dir, "vault.json");
        assert_eq!(backups1.len(), 1);
        assert_eq!(fs::read_to_string(&backups1[0]).unwrap(), "null");

        // "{}" inside array store vault.json -> treated as corrupt, backed up without clobbering first backup.
        fs::write(&vault_path, "{}").expect("write object vault");
        let res2 = load_json_store_from_path(&vault_path, "vault.json", "[]")
            .expect("should recover object-in-array store");
        assert_eq!(res2, "[]");
        assert!(!vault_path.exists());
        let backups2 = list_corrupt_backups(&dir, "vault.json");
        assert_eq!(backups2.len(), 2);

        // Valid array store is returned verbatim with no extra backup.
        fs::write(&vault_path, r#"[{"id":"v1"}]"#).expect("write valid vault");
        let res3 = load_json_store_from_path(&vault_path, "vault.json", "[]")
            .expect("should read valid array store");
        assert_eq!(res3, r#"[{"id":"v1"}]"#);
        assert_eq!(list_corrupt_backups(&dir, "vault.json").len(), 2);

        // "[]" inside object store settings.json -> treated as corrupt, backed up, returns "{}".
        let settings_path = dir.join("settings.json");
        fs::write(&settings_path, "[]").expect("write array settings");
        let res4 = load_json_store_from_path(&settings_path, "settings.json", "{}")
            .expect("should recover array-in-object store");
        assert_eq!(res4, "{}");
        assert!(!settings_path.exists());
        assert_eq!(list_corrupt_backups(&dir, "settings.json").len(), 1);

        // Valid object store returns verbatim.
        fs::write(&settings_path, r#"{"dark":true}"#).expect("write valid settings");
        let res5 = load_json_store_from_path(&settings_path, "settings.json", "{}")
            .expect("should read valid object store");
        assert_eq!(res5, r#"{"dark":true}"#);
        assert_eq!(list_corrupt_backups(&dir, "settings.json").len(), 1);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn load_presets_per_item_recovery_and_scalar_coercion() {
        let dir = temp_test_dir("presets_recovery");
        let path = dir.join("presets.json");

        // Non-array root JSON (e.g. "{}") must be backed up and return empty vec.
        fs::write(&path, r#"{"not":"an array"}"#).expect("write non-array presets");
        let empty = load_presets_unlocked(&path).expect("non-array should recover to empty");
        assert!(empty.is_empty());
        assert!(!path.exists());
        assert_eq!(list_corrupt_backups(&dir, "presets.json").len(), 1);

        // Array with 1 malformed entry + 2 valid entries (numeric/bool PresetEntry.value & null values).
        let mixed_raw = r#"[
            {
                "id": "good_1",
                "name": "Scalar Coercion Preset",
                "category": "Player",
                "values": { "CA": 195, "Flag": true, "Ratio": 19.5, "Tag": "star" },
                "entries": [
                    { "name": "Current Ability", "value": 195 },
                    { "name": "Fatigue", "value": -500 },
                    { "name": "Height", "value": 185.5 },
                    { "name": "WholeFloat", "value": 20.0 },
                    { "name": "IsStarter", "value": true },
                    { "name": "IsInjured", "value": false },
                    { "path": "Technical", "name": "Passing", "value": "20" }
                ],
                "builtIn": false
            },
            {
                "id": 999,
                "name": null,
                "entries": "broken"
            },
            {
                "id": "good_2",
                "name": "Null Values Preset",
                "values": null,
                "entries": [
                    { "name": "Determination", "value": 20 }
                ]
            }
        ]"#;
        fs::write(&path, mixed_raw).expect("write mixed presets");

        let recovered = load_presets_unlocked(&path).expect("should recover valid items");
        assert_eq!(recovered.len(), 2);

        assert_eq!(recovered[0].id, "good_1");
        assert_eq!(recovered[0].values.get("CA"), Some(&serde_json::json!("195")));
        assert_eq!(
            recovered[0].values.get("Flag"),
            Some(&serde_json::json!("true"))
        );
        assert_eq!(
            recovered[0].values.get("Ratio"),
            Some(&serde_json::json!("19.5"))
        );
        assert_eq!(
            recovered[0].values.get("Tag"),
            Some(&serde_json::json!("star"))
        );
        let entries0 = recovered[0].entries.as_ref().expect("entries present");
        let vals0: Vec<&str> = entries0.iter().map(|e| e.value.as_str()).collect();
        assert_eq!(vals0, vec!["195", "-500", "185.5", "20", "true", "false", "20"]);

        assert_eq!(recovered[1].id, "good_2");
        assert!(recovered[1].values.is_empty());
        assert_eq!(recovered[1].entries.as_ref().unwrap()[0].value, "20");

        // Original file stays intact and a timestamped backup copy was written with exact original bytes.
        assert!(path.exists());
        let backups = list_corrupt_backups(&dir, "presets.json");
        assert_eq!(backups.len(), 2);
        assert!(backups
            .iter()
            .any(|b| fs::read_to_string(b).unwrap() == mixed_raw));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn preset_item_round_trip_preserves_entries_and_built_in() {
        let mut values = serde_json::Map::new();
        values.insert("CA".to_string(), serde_json::json!("195"));
        values.insert("PA".to_string(), serde_json::json!("200"));

        let original = PresetItem {
            id: "preset_superstar".to_string(),
            name: "Superstar".to_string(),
            category: "player".to_string(),
            description: "Max CA/PA with entries".to_string(),
            values,
            entries: Some(vec![
                PresetEntry {
                    path: Some("Attributes.Technical".to_string()),
                    name: "Finishing".to_string(),
                    value: "20".to_string(),
                },
                PresetEntry {
                    path: None,
                    name: "Determination".to_string(),
                    value: "20".to_string(),
                },
            ]),
            built_in: Some(true),
            created_at: "2026-12-06T00:00:00Z".to_string(),
        };

        let serialized = serde_json::to_string(&original).expect("serialize preset");
        let raw_val: serde_json::Value = serde_json::from_str(&serialized).expect("parse value");
        assert_eq!(raw_val.get("builtIn"), Some(&serde_json::json!(true)));
        assert!(raw_val.get("built_in").is_none());
        assert_eq!(raw_val["entries"].as_array().map(|a| a.len()), Some(2));
        assert!(raw_val["entries"][1].get("path").is_none());

        let decoded: PresetItem = serde_json::from_str(&serialized).expect("deserialize preset");
        assert_eq!(decoded, original);

        // Legacy JSON missing optional fields should deserialize with defaults and omit None fields.
        let legacy: PresetItem =
            serde_json::from_str(r#"{"id":"legacy_1","name":"Legacy"}"#).expect("legacy preset");
        assert_eq!(legacy.category, "");
        assert_eq!(legacy.entries, None);
        assert_eq!(legacy.built_in, None);
        let legacy_json = serde_json::to_string(&legacy).expect("serialize legacy");
        assert!(!legacy_json.contains("entries"));
        assert!(!legacy_json.contains("builtIn"));
    }

    #[test]
    fn atomic_write_overwrites_cleanly_including_readonly() {
        let dir = temp_test_dir("atomic_write");
        let path = dir.join("vault.json");

        atomic_write_string(&path, "[{\"a\":1}]").expect("first write");
        assert_eq!(fs::read_to_string(&path).unwrap(), "[{\"a\":1}]");

        // Mark destination read-only to exercise Windows permission clearing and retry.
        let mut perms = fs::metadata(&path).unwrap().permissions();
        perms.set_readonly(true);
        fs::set_permissions(&path, perms).expect("set readonly");

        atomic_write_string(&path, "[{\"a\":2}]").expect("overwrite readonly target");
        assert_eq!(fs::read_to_string(&path).unwrap(), "[{\"a\":2}]");

        atomic_write_string(&path, "[{\"a\":3}]").expect("third write");
        assert_eq!(fs::read_to_string(&path).unwrap(), "[{\"a\":3}]");

        let leftover_tmps: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().ends_with(".tmp"))
            .collect();
        assert!(leftover_tmps.is_empty());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn is_retryable_rename_error_includes_lock_violation() {
        assert!(is_retryable_rename_error(
            &std::io::Error::from_raw_os_error(5)
        ));
        assert!(is_retryable_rename_error(
            &std::io::Error::from_raw_os_error(32)
        ));
        assert!(is_retryable_rename_error(
            &std::io::Error::from_raw_os_error(33)
        ));
        assert!(is_retryable_rename_error(
            &std::io::Error::from_raw_os_error(183)
        ));
    }

    #[test]
    fn export_json_sanitizes_filename_and_avoids_clobbering() {
        assert_eq!(
            sanitize_export_filename("../../secret/backup"),
            "backup.json"
        );
        assert_eq!(
            sanitize_export_filename(r"C:\Temp\my:bad*name?.json"),
            "mybadname.json"
        );
        assert_eq!(sanitize_export_filename("..."), "fm27-export.json");
        assert_eq!(sanitize_export_filename("CON.json"), "export-CON.json");
        assert_eq!(
            sanitize_export_filename("CON.backup.json"),
            "export-CON.backup.json"
        );
        assert_eq!(sanitize_export_filename("NUL .json"), "export-NUL.json");
        assert_eq!(
            sanitize_export_filename("NUL .backup.json"),
            "export-NUL .backup.json"
        );
        assert_eq!(
            sanitize_export_filename("LPT1.foo.json"),
            "export-LPT1.foo.json"
        );
        assert_eq!(
            sanitize_export_filename("COM1.a.b.json"),
            "export-COM1.a.b.json"
        );

        // Overlong 300-char ASCII name must be capped at 120-char stem + ".json".
        let long_ascii = format!("{}.json", "a".repeat(300));
        let sanitized_long = sanitize_export_filename(&long_ascii);
        assert!(sanitized_long.ends_with(".json"));
        let stem_long = Path::new(&sanitized_long)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap();
        assert_eq!(stem_long.chars().count(), MAX_EXPORT_STEM_CHARS);

        // Overlong 300-char multi-byte Unicode name must never panic and must stay within caps.
        let long_unicode = format!("{}.json", "ầ".repeat(300));
        let sanitized_uni = sanitize_export_filename(&long_unicode);
        assert!(sanitized_uni.ends_with(".json"));
        let stem_uni = Path::new(&sanitized_uni)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap();
        assert!(stem_uni.chars().count() <= MAX_EXPORT_STEM_CHARS);
        assert!(stem_uni.len() <= MAX_EXPORT_STEM_BYTES);

        // Reserved prefix + overlong name stays within 120-char stem cap.
        let long_reserved = format!("CON.{}.json", "x".repeat(300));
        let sanitized_res = sanitize_export_filename(&long_reserved);
        assert!(sanitized_res.starts_with("export-CON."));
        assert!(sanitized_res.ends_with(".json"));
        let stem_res = Path::new(&sanitized_res)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap();
        assert!(stem_res.chars().count() <= MAX_EXPORT_STEM_CHARS);

        let dir = temp_test_dir("export_json");
        assert!(export_json_to_dir(&dir, "bad.json", "{ not json").is_err());

        let p1 = export_json_to_dir(&dir, "../presets", r#"{"v":1}"#).expect("first export");
        let p2 = export_json_to_dir(&dir, "presets.json", r#"{"v":2}"#).expect("second export");
        let p3 = export_json_to_dir(&dir, "presets.json", r#"{"v":3}"#).expect("third export");

        assert_eq!(p1.file_name().unwrap(), "presets.json");
        assert_eq!(p2.file_name().unwrap(), "presets-1.json");
        assert_eq!(p3.file_name().unwrap(), "presets-2.json");
        assert_eq!(fs::read_to_string(&p1).unwrap(), r#"{"v":1}"#);
        assert_eq!(fs::read_to_string(&p2).unwrap(), r#"{"v":2}"#);
        assert_eq!(fs::read_to_string(&p3).unwrap(), r#"{"v":3}"#);

        // Fallback test: first candidate is a regular file (not a writable directory), second is valid dir.
        let blocked_dir = dir.join("not_a_dir");
        fs::write(&blocked_dir, "blocker").expect("create blocker file");
        let fallback_dir = dir.join("fallback");
        let saved = export_json_to_candidates(
            &[blocked_dir, fallback_dir.clone()],
            "export.json",
            r#"{"ok":true}"#,
            Vec::new(),
        )
        .expect("should fall back to second writable directory");
        assert_eq!(saved, fallback_dir.join("export.json"));
        assert_eq!(fs::read_to_string(&saved).unwrap(), r#"{"ok":true}"#);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn dev_snapshots_round_trip_and_corrupt_backup_recovery() {
        let dir = temp_test_dir("dev_snapshots");
        let path = dir.join(DEV_SNAPSHOTS_FILE);

        // Missing file defaults cleanly to empty JSON array.
        let initial = load_json_store_from_path(&path, DEV_SNAPSHOTS_FILE, DEV_SNAPSHOTS_DEFAULT)
            .expect("missing dev_snapshots.json should default to []");
        assert_eq!(initial, "[]");

        // Save valid JSON array and read back verbatim.
        let payload = r#"[{"id":"snap_1","playerId":12345,"ca":165,"pa":188,"capturedAt":"2026-12-06T11:00:00Z"}]"#;
        save_json_store_with(DEV_SNAPSHOTS_FILE, payload, DEV_SNAPSHOTS_DEFAULT, || {
            Ok(path.clone())
        })
        .expect("valid JSON array should save cleanly");
        let loaded = load_json_store_from_path(&path, DEV_SNAPSHOTS_FILE, DEV_SNAPSHOTS_DEFAULT)
            .expect("valid dev_snapshots.json should load cleanly");
        assert_eq!(loaded, payload);

        // Saving invalid JSON or non-array root must error WITHOUT overwriting existing data.
        assert!(save_json_store_with(
            DEV_SNAPSHOTS_FILE,
            r#"{"not":"an_array"}"#,
            DEV_SNAPSHOTS_DEFAULT,
            || Ok(path.clone())
        )
        .is_err());
        assert!(save_json_store_with(
            DEV_SNAPSHOTS_FILE,
            "null",
            DEV_SNAPSHOTS_DEFAULT,
            || Ok(path.clone())
        )
        .is_err());
        assert!(save_json_store_with(
            DEV_SNAPSHOTS_FILE,
            "{ broken json",
            DEV_SNAPSHOTS_DEFAULT,
            || Ok(path.clone())
        )
        .is_err());
        assert_eq!(
            fs::read_to_string(&path).expect("existing valid file must remain untouched"),
            payload
        );

        // Overwrite read-only target cleanly via atomic write + retry path.
        let mut perms = fs::metadata(&path).unwrap().permissions();
        perms.set_readonly(true);
        fs::set_permissions(&path, perms).expect("set readonly");
        let payload2 = r#"[{"id":"snap_1","ca":165},{"id":"snap_2","ca":170}]"#;
        save_json_store_with(DEV_SNAPSHOTS_FILE, payload2, DEV_SNAPSHOTS_DEFAULT, || {
            Ok(path.clone())
        })
        .expect("save should overwrite readonly dev_snapshots.json");
        assert_eq!(
            load_json_store_from_path(&path, DEV_SNAPSHOTS_FILE, DEV_SNAPSHOTS_DEFAULT).unwrap(),
            payload2
        );

        // Corrupt non-array root ("{}") must be backed up to timestamped .bak and recover to "[]".
        fs::write(&path, r#"{"corrupt":true}"#).expect("write non-array dev_snapshots");
        let recovered1 =
            load_json_store_from_path(&path, DEV_SNAPSHOTS_FILE, DEV_SNAPSHOTS_DEFAULT)
                .expect("non-array dev_snapshots should recover");
        assert_eq!(recovered1, "[]");
        assert!(!path.exists());
        let backups1 = list_corrupt_backups(&dir, DEV_SNAPSHOTS_FILE);
        assert_eq!(backups1.len(), 1);
        assert_eq!(
            fs::read_to_string(&backups1[0]).unwrap(),
            r#"{"corrupt":true}"#
        );

        // Corrupt malformed JSON must create a second distinct .bak without clobbering the first.
        fs::write(&path, "[{ broken").expect("write malformed dev_snapshots");
        let recovered2 =
            load_json_store_from_path(&path, DEV_SNAPSHOTS_FILE, DEV_SNAPSHOTS_DEFAULT)
                .expect("malformed dev_snapshots should recover");
        assert_eq!(recovered2, "[]");
        assert!(!path.exists());
        let backups2 = list_corrupt_backups(&dir, DEV_SNAPSHOTS_FILE);
        assert_eq!(backups2.len(), 2);
        assert!(backups2
            .iter()
            .any(|b| fs::read_to_string(b).unwrap() == "[{ broken"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn asset_path_config_save_load_roundtrip_and_corrupt_backup_recovery() {
        let dir = temp_test_dir("asset_paths_store");
        let path = dir.join(ASSET_PATHS_FILE);

        // Missing file defaults cleanly to empty paths.
        let initial = load_asset_path_config_from_path(&path)
            .expect("missing asset_paths.json should return default");
        assert_eq!(initial, game_assets::AssetPathConfig::default());

        // Save custom paths, verify camelCase JSON schema, and read back identically.
        let cfg = game_assets::AssetPathConfig {
            custom_addr_data_root: r"D:\Games\Football Manager 27\fm_Data\StreamingAssets\AddrData"
                .to_string(),
            custom_graphics_root: r"D:\FM27_Packs\graphics".to_string(),
        };
        save_asset_path_config_to_path(&path, &cfg).expect("save asset_paths.json");

        let raw = fs::read_to_string(&path).expect("read raw json");
        let val: serde_json::Value = serde_json::from_str(&raw).expect("parse raw json");
        assert_eq!(
            val.get("customAddrDataRoot").and_then(|v| v.as_str()),
            Some(cfg.custom_addr_data_root.as_str())
        );
        assert_eq!(
            val.get("customGraphicsRoot").and_then(|v| v.as_str()),
            Some(cfg.custom_graphics_root.as_str())
        );
        assert!(val.get("custom_addr_data_root").is_none());

        let loaded = load_asset_path_config_from_path(&path).expect("load saved asset_paths.json");
        assert_eq!(loaded, cfg);

        // Partial JSON with surrounding whitespace trims cleanly and defaults omitted field.
        fs::write(&path, r#"{"customAddrDataRoot":"  E:\\FM27\\AddrData  "}"#)
            .expect("write partial json");
        let partial = load_asset_path_config_from_path(&path).expect("load partial config");
        assert_eq!(partial.custom_addr_data_root, r"E:\FM27\AddrData");
        assert_eq!(partial.custom_graphics_root, "");

        // Corrupt malformed JSON must be backed up to timestamped .bak and recover to defaults.
        fs::write(&path, "{ invalid json").expect("write corrupt json");
        let recovered1 = load_asset_path_config_from_path(&path)
            .expect("corrupt asset_paths.json should recover");
        assert_eq!(recovered1, game_assets::AssetPathConfig::default());
        assert!(!path.exists());
        let backups1 = list_corrupt_backups(&dir, ASSET_PATHS_FILE);
        assert_eq!(backups1.len(), 1);
        assert_eq!(
            fs::read_to_string(&backups1[0]).unwrap(),
            "{ invalid json"
        );

        // Corrupt wrong root type ("[]") creates a second distinct backup without clobbering the first.
        fs::write(&path, "[]").expect("write array json");
        let recovered2 = load_asset_path_config_from_path(&path)
            .expect("wrong root type asset_paths.json should recover");
        assert_eq!(recovered2, game_assets::AssetPathConfig::default());
        assert!(!path.exists());
        let backups2 = list_corrupt_backups(&dir, ASSET_PATHS_FILE);
        assert_eq!(backups2.len(), 2);
        assert!(backups2
            .iter()
            .any(|b| fs::read_to_string(b).unwrap() == "[]"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rolling_backups_rotate_three_generations_and_storage_health_reports_counts() {
        let dir = temp_test_dir("rolling_backups");
        let vault_path = dir.join("vault.json");

        // 1st write when file does not exist -> creates vault.json, no .bak.1 yet.
        atomic_write_with_rolling_backup(&vault_path, r#"["v1"]"#).expect("write v1");
        assert_eq!(fs::read_to_string(&vault_path).unwrap(), r#"["v1"]"#);
        assert!(!rolling_backup_path(&vault_path, 1).unwrap().exists());

        // 2nd write -> .bak.1 = v1.
        atomic_write_with_rolling_backup(&vault_path, r#"["v2"]"#).expect("write v2");
        assert_eq!(fs::read_to_string(&vault_path).unwrap(), r#"["v2"]"#);
        assert_eq!(
            fs::read_to_string(rolling_backup_path(&vault_path, 1).unwrap()).unwrap(),
            r#"["v1"]"#
        );
        assert!(!rolling_backup_path(&vault_path, 2).unwrap().exists());

        // 3rd write -> .bak.1 = v2, .bak.2 = v1.
        atomic_write_with_rolling_backup(&vault_path, r#"["v3"]"#).expect("write v3");
        assert_eq!(
            fs::read_to_string(rolling_backup_path(&vault_path, 1).unwrap()).unwrap(),
            r#"["v2"]"#
        );
        assert_eq!(
            fs::read_to_string(rolling_backup_path(&vault_path, 2).unwrap()).unwrap(),
            r#"["v1"]"#
        );
        assert!(!rolling_backup_path(&vault_path, 3).unwrap().exists());

        // 4th write -> .bak.1 = v3, .bak.2 = v2, .bak.3 = v1.
        atomic_write_with_rolling_backup(&vault_path, r#"["v4"]"#).expect("write v4");
        assert_eq!(
            fs::read_to_string(rolling_backup_path(&vault_path, 1).unwrap()).unwrap(),
            r#"["v3"]"#
        );
        assert_eq!(
            fs::read_to_string(rolling_backup_path(&vault_path, 2).unwrap()).unwrap(),
            r#"["v2"]"#
        );
        assert_eq!(
            fs::read_to_string(rolling_backup_path(&vault_path, 3).unwrap()).unwrap(),
            r#"["v1"]"#
        );

        // 5th write (even when target is read-only) -> .bak.1 = v4, .bak.2 = v3, .bak.3 = v2, no .bak.4.
        let mut perms = fs::metadata(&vault_path).unwrap().permissions();
        perms.set_readonly(true);
        fs::set_permissions(&vault_path, perms).expect("set readonly");

        atomic_write_with_rolling_backup(&vault_path, r#"["v5"]"#).expect("write v5");
        assert_eq!(fs::read_to_string(&vault_path).unwrap(), r#"["v5"]"#);
        assert_eq!(
            fs::read_to_string(rolling_backup_path(&vault_path, 1).unwrap()).unwrap(),
            r#"["v4"]"#
        );
        assert_eq!(
            fs::read_to_string(rolling_backup_path(&vault_path, 2).unwrap()).unwrap(),
            r#"["v3"]"#
        );
        assert_eq!(
            fs::read_to_string(rolling_backup_path(&vault_path, 3).unwrap()).unwrap(),
            r#"["v2"]"#
        );
        assert!(!rolling_backup_path(&vault_path, 4).unwrap().exists());

        // Empty 0-byte target must NOT overwrite existing .bak.1 when rotate_rolling_backups runs.
        let empty_path = dir.join("freezes.json");
        fs::write(&empty_path, "").expect("write empty freezes");
        rotate_rolling_backups(&empty_path, ROLLING_BACKUP_GENERATIONS);
        assert!(!rolling_backup_path(&empty_path, 1).unwrap().exists());

        // Verify collect_storage_health JSON schema & exact values.
        let health = collect_storage_health(&dir);
        let health_json = serde_json::to_value(&health).expect("serialize health");
        assert_eq!(health_json["ok"], serde_json::json!(true));
        assert_eq!(
            health_json["dataDir"].as_str(),
            Some(dir.to_string_lossy().as_ref())
        );
        let stores = health_json["stores"].as_array().expect("stores array");
        assert_eq!(stores.len(), MONITORED_STORAGE_FILES.len());

        let vault_entry = stores
            .iter()
            .find(|s| s["name"] == "vault.json")
            .expect("vault.json entry");
        assert_eq!(vault_entry["exists"], serde_json::json!(true));
        assert_eq!(vault_entry["sizeBytes"], serde_json::json!(6));
        assert_eq!(vault_entry["backupCount"], serde_json::json!(3));
        assert!(vault_entry["modifiedMs"].as_u64().unwrap_or(0) > 0);

        let presets_entry = stores
            .iter()
            .find(|s| s["name"] == "presets.json")
            .expect("presets.json entry");
        assert_eq!(presets_entry["exists"], serde_json::json!(false));
        assert_eq!(presets_entry["sizeBytes"], serde_json::json!(0));
        assert_eq!(presets_entry["backupCount"], serde_json::json!(0));
        assert_eq!(presets_entry["modifiedMs"], serde_json::json!(0));

        let _ = fs::remove_dir_all(&dir);
    }
}
