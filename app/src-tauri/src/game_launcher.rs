//! FM27 game process detection, smart auto-discovery (shortcut + AddrData + install roots),
//! detached launcher (`Mở game`), window focusing, and safe OS-level fallback close (`Thoát game`).
//!
//! All `unsafe` Win32 FFI calls are confined to narrow helpers in this module.

use crate::game_assets;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{OnceLock, RwLock};
#[cfg(target_os = "windows")]
use std::time::{Duration, Instant};

#[cfg(target_os = "windows")]
use std::ffi::c_void;

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GameLaunchConfig {
    #[serde(default, alias = "exePath")]
    pub custom_exe_path: String,
    #[serde(default, alias = "launchArgs")]
    pub custom_args: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameLaunchStatus {
    pub ok: bool,
    pub is_running: bool,
    pub pid: Option<u32>,
    pub detected_exe_path: String,
    pub detected_args: String,
    pub detected_source: String,
    pub custom_exe_path: String,
    pub custom_args: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LaunchGameResult {
    pub ok: bool,
    pub launched: bool,
    pub already_running: bool,
    pub pid: Option<u32>,
    pub exe_path: String,
    pub args: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CloseGameResult {
    pub ok: bool,
    pub closed: bool,
    pub already_closed: bool,
    pub method: String,
    pub message: String,
}

#[derive(Debug, Clone)]
struct ResolvedLaunchTarget {
    exe_path: PathBuf,
    args: String,
    working_dir: PathBuf,
    source: &'static str,
}

#[derive(Debug, Clone)]
struct ShortcutTarget {
    exe_path: PathBuf,
    args: String,
    working_dir: Option<PathBuf>,
}

static LAUNCH_CONFIG: OnceLock<RwLock<GameLaunchConfig>> = OnceLock::new();
static CACHED_SHORTCUT: OnceLock<RwLock<Option<Option<ShortcutTarget>>>> = OnceLock::new();

fn config_lock() -> &'static RwLock<GameLaunchConfig> {
    LAUNCH_CONFIG.get_or_init(|| RwLock::new(GameLaunchConfig::default()))
}

fn shortcut_cache_lock() -> &'static RwLock<Option<Option<ShortcutTarget>>> {
    CACHED_SHORTCUT.get_or_init(|| RwLock::new(None))
}

pub fn get_launch_config() -> GameLaunchConfig {
    config_lock()
        .read()
        .unwrap_or_else(|e| e.into_inner())
        .clone()
}

pub fn set_launch_config(config: GameLaunchConfig) {
    let mut guard = config_lock().write().unwrap_or_else(|e| e.into_inner());
    *guard = config;
}

pub fn validate_and_normalize_launch_config(
    exe_path_raw: &str,
    args_raw: &str,
) -> Result<GameLaunchConfig, String> {
    let trimmed_exe = exe_path_raw.trim().trim_matches('"');
    let normalized_exe = if trimmed_exe.is_empty() {
        String::new()
    } else {
        let p = Path::new(trimmed_exe);
        let resolved = resolve_exe_from_user_input(p).ok_or_else(|| {
            format!(
                "Không tìm thấy FM27 tại '{trimmed_exe}'. Hãy chọn thư mục cài đặt, fm.exe hoặc ứng dụng FM27 trên macOS."
            )
        })?;
        resolved.to_string_lossy().into_owned()
    };

    Ok(GameLaunchConfig {
        custom_exe_path: normalized_exe,
        custom_args: args_raw.trim().to_string(),
    })
}

const MAC_APP_NAMES: [&str; 3] = [
    "fm.app",
    "Football Manager 27.app",
    "Football Manager 2027.app",
];

fn is_fm_app(bundle: &Path) -> bool {
    let Some(name) = bundle.file_name().and_then(|name| name.to_str()) else {
        return false;
    };
    MAC_APP_NAMES
        .iter()
        .any(|app| name.eq_ignore_ascii_case(app))
        && ["fm", "Football Manager 27", "Football Manager 2027"]
            .iter()
            .any(|binary| bundle.join("Contents/MacOS").join(binary).is_file())
}

fn macos_game_bundle(root: &Path) -> Option<PathBuf> {
    MAC_APP_NAMES
        .iter()
        .map(|name| root.join(name))
        .find(|app| is_fm_app(app))
}

pub(crate) fn is_macos_game_root(root: &Path) -> bool {
    macos_game_bundle(root).is_some()
}

/// Keep the app bundle as the launch target so Bridge lives beside it.
pub fn resolve_exe_from_user_input(input: &Path) -> Option<PathBuf> {
    if cfg!(target_os = "macos") {
        if is_fm_app(input) {
            return Some(input.to_path_buf());
        }
        if let Some(bundle) = macos_game_bundle(input) {
            return Some(bundle);
        }
    }
    if input.is_file() {
        #[cfg(target_os = "windows")]
        if input
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("exe"))
        {
            return Some(input.to_path_buf());
        }
        let name = input.file_name()?.to_str()?;
        return name
            .eq_ignore_ascii_case("fm.exe")
            .then(|| input.to_path_buf());
    }
    let direct = input.join("fm.exe");
    direct.is_file().then_some(direct)
}

pub fn derive_exe_from_addr_data_root(addr_data_root: &Path) -> Option<PathBuf> {
    addr_data_root
        .ancestors()
        .take(6)
        .find_map(resolve_exe_from_user_input)
}

/// Infers `--user_data_location="..."` when a custom graphics pack lives outside the standard
/// `Documents\Sports Interactive\...` directory.
pub fn infer_user_data_location_arg_from_graphics(graphics_root: &Path) -> Option<String> {
    let dir = if graphics_root
        .file_name()
        .and_then(|n| n.to_str())
        .map(|n| n.eq_ignore_ascii_case("graphics"))
        .unwrap_or(false)
    {
        graphics_root.parent()?
    } else {
        graphics_root
    };

    if !dir.is_dir() {
        return None;
    }
    let normalized = dir.to_string_lossy().replace('/', "\\");
    let lower = normalized.to_ascii_lowercase();
    if lower.contains(r"\documents\sports interactive\") {
        return None;
    }
    Some(format!("--user_data_location=\"{normalized}\""))
}

// ============================================================================
// Windows Native Process Inspection, Window Focus & Graceful Close
// ============================================================================

#[cfg(target_os = "windows")]
mod win_proc {
    use super::*;
    use std::os::windows::process::CommandExt;

    const TH32CS_SNAPPROCESS: u32 = 0x0000_0002;
    const INVALID_HANDLE_VALUE: *mut c_void = (-1isize) as *mut c_void;
    const PROCESS_TERMINATE: u32 = 0x0001;
    const SW_SHOW: i32 = 5;
    const SW_RESTORE: i32 = 9;
    const WM_CLOSE: u32 = 0x0010;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;

    #[repr(C)]
    pub(super) struct ProcessEntry32W {
        pub dw_size: u32,
        pub cnt_usage: u32,
        pub th32_process_id: u32,
        pub th32_default_heap_id: usize,
        pub th32_module_id: u32,
        pub cnt_threads: u32,
        pub th32_parent_process_id: u32,
        pub pc_pri_class_base: i32,
        pub dw_flags: u32,
        pub sz_exe_file: [u16; 260],
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> *mut c_void;
        fn Process32FirstW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(h_snapshot: *mut c_void, lppe: *mut ProcessEntry32W) -> i32;
        fn OpenProcess(
            dw_desired_access: u32,
            b_inherit_handle: i32,
            dw_process_id: u32,
        ) -> *mut c_void;
        fn TerminateProcess(h_process: *mut c_void, u_exit_code: u32) -> i32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    #[link(name = "user32")]
    extern "system" {
        fn EnumWindows(
            lp_enum_func: extern "system" fn(*mut c_void, isize) -> i32,
            lparam: isize,
        ) -> i32;
        fn GetWindowThreadProcessId(hwnd: *mut c_void, lpdw_process_id: *mut u32) -> u32;
        fn IsWindowVisible(hwnd: *mut c_void) -> i32;
        fn IsIconic(hwnd: *mut c_void) -> i32;
        fn ShowWindow(hwnd: *mut c_void, n_cmd_show: i32) -> i32;
        fn SetForegroundWindow(hwnd: *mut c_void) -> i32;
        fn AllowSetForegroundWindow(dw_process_id: u32) -> i32;
        fn PostMessageW(hwnd: *mut c_void, msg: u32, wparam: usize, lparam: isize) -> i32;
    }

    struct EnumState {
        target_pids: Vec<u32>,
        visible_only: bool,
        found_hwnds: Vec<*mut c_void>,
    }

    extern "system" fn enum_windows_cb(hwnd: *mut c_void, lparam: isize) -> i32 {
        if lparam == 0 {
            return 0;
        }
        // SAFETY: `lparam` is a valid mutable pointer to `EnumState` for the synchronous duration of `EnumWindows`.
        let state = unsafe { &mut *(lparam as *mut EnumState) };
        let mut pid: u32 = 0;
        unsafe {
            let _ = GetWindowThreadProcessId(hwnd, &mut pid);
        }
        if pid != 0 && state.target_pids.contains(&pid) {
            if !state.visible_only || unsafe { IsWindowVisible(hwnd) } != 0 {
                state.found_hwnds.push(hwnd);
            }
        }
        1
    }

    /// Fast (<0.3ms), zero-subprocess lookup of all running `fm.exe` PIDs.
    pub(super) fn find_running_fm_pids() -> Vec<u32> {
        let mut pids = Vec::new();
        // SAFETY: `CreateToolhelp32Snapshot` returns either a valid handle or `INVALID_HANDLE_VALUE`.
        let snap = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
        if snap.is_null() || snap == INVALID_HANDLE_VALUE {
            return pids;
        }

        let mut entry = ProcessEntry32W {
            dw_size: std::mem::size_of::<ProcessEntry32W>() as u32,
            cnt_usage: 0,
            th32_process_id: 0,
            th32_default_heap_id: 0,
            th32_module_id: 0,
            cnt_threads: 0,
            th32_parent_process_id: 0,
            pc_pri_class_base: 0,
            dw_flags: 0,
            sz_exe_file: [0u16; 260],
        };

        // SAFETY: `snap` is a valid snapshot handle and `entry.dw_size` is initialized to the exact struct size.
        let mut ok = unsafe { Process32FirstW(snap, &mut entry) };
        while ok != 0 {
            let nul_pos = entry
                .sz_exe_file
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(entry.sz_exe_file.len());
            let exe_name = String::from_utf16_lossy(&entry.sz_exe_file[..nul_pos]);
            if exe_name.eq_ignore_ascii_case("fm.exe") {
                pids.push(entry.th32_process_id);
            }
            ok = unsafe { Process32NextW(snap, &mut entry) };
        }

        // SAFETY: `snap` is a valid handle owned by this function.
        unsafe {
            let _ = CloseHandle(snap);
        }
        pids
    }

    pub(super) fn focus_windows_for_pids(pids: &[u32]) -> bool {
        if pids.is_empty() {
            return false;
        }
        let mut state = EnumState {
            target_pids: pids.to_vec(),
            visible_only: true,
            found_hwnds: Vec::new(),
        };
        // SAFETY: `state` lives for the entire synchronous `EnumWindows` call.
        unsafe {
            let _ = EnumWindows(enum_windows_cb, (&mut state as *mut EnumState) as isize);
        }
        let Some(&hwnd) = state.found_hwnds.first() else {
            return false;
        };
        // SAFETY: `hwnd` was enumerated synchronously as a live top-level window for one of `pids`.
        unsafe {
            let _ = AllowSetForegroundWindow(pids[0]);
            if IsIconic(hwnd) != 0 {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            } else {
                let _ = ShowWindow(hwnd, SW_SHOW);
            }
            let _ = SetForegroundWindow(hwnd);
        }
        true
    }

    pub(super) fn post_wm_close_to_pids(pids: &[u32]) -> usize {
        if pids.is_empty() {
            return 0;
        }
        let mut state = EnumState {
            target_pids: pids.to_vec(),
            visible_only: false,
            found_hwnds: Vec::new(),
        };
        unsafe {
            let _ = EnumWindows(enum_windows_cb, (&mut state as *mut EnumState) as isize);
        }
        let mut sent = 0usize;
        for hwnd in state.found_hwnds {
            unsafe {
                if PostMessageW(hwnd, WM_CLOSE, 0, 0) != 0 {
                    sent += 1;
                }
            }
        }
        sent
    }

    pub(super) fn terminate_pids(pids: &[u32]) -> usize {
        let mut terminated = 0usize;
        for &pid in pids {
            // SAFETY: `OpenProcess` returns null on failure; `CloseHandle` balances every non-null handle.
            unsafe {
                let h = OpenProcess(PROCESS_TERMINATE, 0, pid);
                if !h.is_null() {
                    if TerminateProcess(h, 0) != 0 {
                        terminated += 1;
                    }
                    let _ = CloseHandle(h);
                }
            }
        }
        terminated
    }

    pub(super) fn spawn_detached_exe(
        exe_path: &Path,
        args: &str,
        working_dir: &Path,
    ) -> Result<u32, String> {
        let mut cmd = std::process::Command::new(exe_path);
        cmd.current_dir(working_dir)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .creation_flags(CREATE_NEW_PROCESS_GROUP);

        let trimmed_args = args.trim();
        if !trimmed_args.is_empty() {
            cmd.raw_arg(trimmed_args);
        }

        let child = cmd.spawn().map_err(|e| {
            format!(
                "Không thể khởi chạy FM27 ({}): {e}",
                exe_path.display()
            )
        })?;
        Ok(child.id())
    }

    const SHORTCUT_DISCOVERY_SCRIPT: &str = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$roots = @(
    [Environment]::GetFolderPath('Desktop'),
    [Environment]::GetFolderPath('CommonDesktopDirectory'),
    (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs')
)
$ws = New-Object -ComObject WScript.Shell
$bestScore = -1
$bestLine = ''
foreach ($root in $roots) {
    if (-not $root -or -not (Test-Path -LiteralPath $root)) { continue }
    $links = Get-ChildItem -LiteralPath $root -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue
    foreach ($lnk in $links) {
        if ($lnk.Name -notmatch 'Football|FM') { continue }
        try {
            $sc = $ws.CreateShortcut($lnk.FullName)
            $target = ($sc.TargetPath + '').Trim()
            if (-not $target -or -not $target.ToLowerInvariant().EndsWith('\fm.exe')) { continue }
            if (-not (Test-Path -LiteralPath $target -PathType Leaf)) { continue }
            $score = 10
            if ($target -match '27' -or $lnk.Name -match '27') { $score += 50 }
            $argsStr = ($sc.Arguments + '').Trim()
            if ($argsStr -match 'user_data_location') { $score += 15 }
            if ($score -gt $bestScore) {
                $bestScore = $score
                $workDir = ($sc.WorkingDirectory + '').Trim()
                $bestLine = "$target`t$argsStr`t$workDir"
            }
        } catch {}
    }
}
if ($bestLine) { [Console]::Out.Write($bestLine) }
"#;

    pub(super) fn discover_fm_shortcut() -> Option<ShortcutTarget> {
        let output = std::process::Command::new("powershell.exe")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-Command",
                SHORTCUT_DISCOVERY_SCRIPT,
            ])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .ok()?;
        if !output.status.success() {
            return None;
        }
        let line = String::from_utf8_lossy(&output.stdout)
            .trim_end_matches(&['\r', '\n'][..])
            .to_string();
        if line.is_empty() {
            return None;
        }
        parse_shortcut_discovery_line(&line)
    }
}

fn parse_shortcut_discovery_line(line: &str) -> Option<ShortcutTarget> {
    let mut parts = line.split('\t');
    let exe_str = parts.next()?.trim();
    if exe_str.is_empty() {
        return None;
    }
    let exe_path = PathBuf::from(exe_str);
    let args = parts.next().unwrap_or("").trim().to_string();
    let work_str = parts.next().unwrap_or("").trim();
    let working_dir = if work_str.is_empty() {
        None
    } else {
        Some(PathBuf::from(work_str))
    };
    Some(ShortcutTarget {
        exe_path,
        args,
        working_dir,
    })
}

fn get_cached_shortcut() -> Option<ShortcutTarget> {
    #[cfg(target_os = "windows")]
    {
        {
            let guard = shortcut_cache_lock()
                .read()
                .unwrap_or_else(|e| e.into_inner());
            if let Some(ref cached) = *guard {
                return cached.clone();
            }
        }
        let discovered = win_proc::discover_fm_shortcut();
        let mut guard = shortcut_cache_lock()
            .write()
            .unwrap_or_else(|e| e.into_inner());
        *guard = Some(discovered.clone());
        discovered
    }
    #[cfg(not(target_os = "windows"))]
    {
        None
    }
}

fn find_steam_game(steam: &Path) -> Option<PathBuf> {
    let game =
        |lib: &Path| resolve_exe_from_user_input(&lib.join("steamapps/common/Football Manager 27"));
    if let Some(target) = game(steam) {
        return Some(target);
    }
    let vdf = fs::read_to_string(steam.join("steamapps/libraryfolders.vdf")).ok()?;
    vdf.lines().find_map(|line| {
        let value = line
            .trim()
            .strip_prefix("\"path\"")?
            .trim()
            .strip_prefix('"')?
            .split('"')
            .next()?;
        let lib = PathBuf::from(value.replace("\\\\", "\\"));
        if !lib.is_absolute() {
            return None;
        }
        game(&lib)
    })
}

fn find_standard_fm_exe() -> Option<PathBuf> {
    if let Some(target) = std::env::var_os("FM27_GAME_DIR")
        .filter(|dir| !dir.is_empty())
        .and_then(|dir| resolve_exe_from_user_input(Path::new(&dir)))
    {
        return Some(target);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let home = PathBuf::from(std::env::var_os("HOME")?);
        let roots: &[&str] = if cfg!(target_os = "macos") {
            &["Library/Application Support/Steam"]
        } else {
            &[
                ".local/share/Steam",
                ".steam/steam",
                ".var/app/com.valvesoftware.Steam/.local/share/Steam",
            ]
        };
        roots
            .iter()
            .find_map(|dir| find_steam_game(&home.join(dir)))
    }
    #[cfg(target_os = "windows")]
    {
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
        roots
            .iter()
            .find_map(|dir| resolve_exe_from_user_input(Path::new(dir)))
            .or_else(|| find_steam_game(Path::new(r"C:\Program Files (x86)\Steam")))
    }
}

fn resolve_launch_target() -> Option<ResolvedLaunchTarget> {
    let cfg = get_launch_config();
    let shortcut = get_cached_shortcut();
    let asset_status = game_assets::get_asset_status();

    let fallback_args = || -> String {
        if !cfg.custom_args.trim().is_empty() {
            return cfg.custom_args.trim().to_string();
        }
        if let Some(ref sc) = shortcut {
            if !sc.args.trim().is_empty() {
                return sc.args.trim().to_string();
            }
        }
        if !asset_status.graphics_root.trim().is_empty() {
            if let Some(inferred) =
                infer_user_data_location_arg_from_graphics(Path::new(&asset_status.graphics_root))
            {
                return inferred;
            }
        }
        String::new()
    };

    // Priority 1: User-configured game path
    if !cfg.custom_exe_path.trim().is_empty() {
        if let Some(exe) = resolve_exe_from_user_input(Path::new(cfg.custom_exe_path.trim())) {
            let working_dir = exe
                .parent()
                .map(Path::to_path_buf)
                .unwrap_or_else(|| PathBuf::from("."));
            return Some(ResolvedLaunchTarget {
                exe_path: exe,
                args: fallback_args(),
                working_dir,
                source: "custom",
            });
        }
    }

    // Priority 2: Windows Desktop / Start Menu shortcut (preserves exact --user_data_location!)
    if let Some(ref sc) = shortcut {
        if sc.exe_path.is_file() {
            let working_dir = sc
                .working_dir
                .clone()
                .filter(|d| d.is_dir())
                .or_else(|| sc.exe_path.parent().map(Path::to_path_buf))
                .unwrap_or_else(|| PathBuf::from("."));
            let args = if !cfg.custom_args.trim().is_empty() {
                cfg.custom_args.trim().to_string()
            } else {
                sc.args.trim().to_string()
            };
            return Some(ResolvedLaunchTarget {
                exe_path: sc.exe_path.clone(),
                args,
                working_dir,
                source: "shortcut",
            });
        }
    }

    // Priority 3: Derive launch target from detected/configured AddrData folder
    if !asset_status.addr_data_root.trim().is_empty() {
        if let Some(exe) = derive_exe_from_addr_data_root(Path::new(&asset_status.addr_data_root)) {
            let working_dir = exe
                .parent()
                .map(Path::to_path_buf)
                .unwrap_or_else(|| PathBuf::from("."));
            return Some(ResolvedLaunchTarget {
                exe_path: exe,
                args: fallback_args(),
                working_dir,
                source: "assets",
            });
        }
    }

    // Priority 4: Standard install roots & Steam libraryfolders.vdf
    if let Some(exe) = find_standard_fm_exe() {
        let working_dir = exe
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_else(|| PathBuf::from("."));
        return Some(ResolvedLaunchTarget {
            exe_path: exe,
            args: fallback_args(),
            working_dir,
            source: "standard",
        });
    }

    None
}

#[cfg(any(not(target_os = "windows"), test))]
fn parse_fm_pid(line: &str) -> Option<u32> {
    let (pid, command) = line.trim().split_once(char::is_whitespace)?;
    let name = Path::new(command.trim()).file_name()?.to_str()?;
    let matches = [
        "fm.exe",
        "fm",
        "Football Manager 27",
        "Football Manager 2027",
    ]
    .iter()
    .any(|expected| name.eq_ignore_ascii_case(expected));
    if matches {
        pid.parse().ok()
    } else {
        None
    }
}

#[cfg(not(target_os = "windows"))]
fn unix_fm_pids() -> Option<Vec<u32>> {
    let output = std::process::Command::new("/bin/ps")
        .args(["-ax", "-o", "pid=,comm="])
        .output()
        .ok()?;
    if !output.status.success() || output.stdout.is_empty() {
        return None;
    }
    Some(
        String::from_utf8_lossy(&output.stdout)
            .lines()
            .filter_map(parse_fm_pid)
            .collect(),
    )
}

#[cfg(target_os = "windows")]
fn find_running_fm_pids() -> Vec<u32> {
    win_proc::find_running_fm_pids()
}

#[cfg(not(target_os = "windows"))]
fn find_running_fm_pids() -> Vec<u32> {
    unix_fm_pids().unwrap_or_default()
}

pub fn is_fm_running() -> bool {
    #[cfg(target_os = "windows")]
    return !find_running_fm_pids().is_empty();
    // Block plugin replacement if we cannot confirm that FM has exited.
    #[cfg(not(target_os = "windows"))]
    return unix_fm_pids().is_none_or(|pids| !pids.is_empty());
}

pub fn resolve_game_root_and_source() -> Option<(PathBuf, String)> {
    let target = resolve_launch_target()?;
    let root = target.exe_path.parent()?.to_path_buf();
    Some((root, target.source.to_string()))
}

pub fn get_game_launch_status() -> GameLaunchStatus {
    let cfg = get_launch_config();
    let pids = find_running_fm_pids();
    let target = resolve_launch_target();
    GameLaunchStatus {
        ok: true,
        is_running: !pids.is_empty(),
        pid: pids.first().copied(),
        detected_exe_path: target
            .as_ref()
            .map(|t| t.exe_path.to_string_lossy().into_owned())
            .unwrap_or_default(),
        detected_args: target.as_ref().map(|t| t.args.clone()).unwrap_or_default(),
        detected_source: target.as_ref().map(|t| t.source).unwrap_or("none").to_string(),
        custom_exe_path: cfg.custom_exe_path,
        custom_args: cfg.custom_args,
    }
}

pub fn launch_fm27_game_sync() -> Result<LaunchGameResult, String> {
    let pids = find_running_fm_pids();
    let target = resolve_launch_target();

    if !pids.is_empty() {
        #[cfg(target_os = "windows")]
        let focused = win_proc::focus_windows_for_pids(&pids);
        #[cfg(not(target_os = "windows"))]
        let focused = false;

        return Ok(LaunchGameResult {
            ok: true,
            launched: false,
            already_running: true,
            pid: pids.first().copied(),
            exe_path: target
                .as_ref()
                .map(|t| t.exe_path.to_string_lossy().into_owned())
                .unwrap_or_default(),
            args: target.as_ref().map(|t| t.args.clone()).unwrap_or_default(),
            message: if focused {
                "FM27 đang chạy — đã chuyển sang cửa sổ game.".to_string()
            } else {
                "FM27 đang chạy nền hoặc đang khởi động...".to_string()
            },
        });
    }

    let Some(target) = target else {
        return Err(
            "Không tìm thấy Football Manager 27. Hãy chọn thư mục cài đặt game trong Kho ảnh & Đường dẫn FM27."
                .to_string(),
        );
    };

    #[cfg(target_os = "windows")]
    {
        let pid = win_proc::spawn_detached_exe(&target.exe_path, &target.args, &target.working_dir)?;
        Ok(LaunchGameResult {
            ok: true,
            launched: true,
            already_running: false,
            pid: Some(pid),
            exe_path: target.exe_path.to_string_lossy().into_owned(),
            args: target.args,
            message: "Đang khởi chạy Football Manager 27...".to_string(),
        })
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = target;
        Err("Khởi chạy FM27 tự động hiện chỉ hỗ trợ trên Windows.".to_string())
    }
}

pub fn close_fm27_game_sync(force: bool) -> Result<CloseGameResult, String> {
    let pids = find_running_fm_pids();
    if pids.is_empty() {
        return Ok(CloseGameResult {
            ok: true,
            closed: false,
            already_closed: true,
            method: "already_closed".to_string(),
            message: "FM27 hiện không chạy.".to_string(),
        });
    }

    #[cfg(target_os = "windows")]
    {
        let sent = win_proc::post_wm_close_to_pids(&pids);
        if sent > 0 {
            let deadline = Instant::now() + Duration::from_millis(3200);
            while Instant::now() < deadline {
                if win_proc::find_running_fm_pids().is_empty() {
                    return Ok(CloseGameResult {
                        ok: true,
                        closed: true,
                        already_closed: false,
                        method: "wm_close".to_string(),
                        message: "Đã đóng Football Manager 27 an toàn.".to_string(),
                    });
                }
                std::thread::sleep(Duration::from_millis(160));
            }
        }

        let remaining = win_proc::find_running_fm_pids();
        if remaining.is_empty() {
            return Ok(CloseGameResult {
                ok: true,
                closed: true,
                already_closed: false,
                method: "wm_close".to_string(),
                message: "Đã đóng Football Manager 27 an toàn.".to_string(),
            });
        }

        if force {
            let killed = win_proc::terminate_pids(&remaining);
            if killed > 0 {
                return Ok(CloseGameResult {
                    ok: true,
                    closed: true,
                    already_closed: false,
                    method: "terminate_process".to_string(),
                    message: "Đã buộc đóng tiến trình Football Manager 27.".to_string(),
                });
            }
        }

        Ok(CloseGameResult {
            ok: false,
            closed: false,
            already_closed: false,
            method: "wm_close_timeout".to_string(),
            message: "Đã gửi yêu cầu đóng nhưng FM27 vẫn đang chờ phản hồi trong cửa sổ game."
                .to_string(),
        })
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = force;
        Err("Đóng tiến trình FM27 tự động hiện chỉ hỗ trợ trên Windows.".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static TEST_SEQ: AtomicU64 = AtomicU64::new(0);

    fn make_temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "fm27_studio_launcher_{tag}_{}_{}",
            std::process::id(),
            TEST_SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[cfg(all(target_os = "windows", target_pointer_width = "64"))]
    #[test]
    fn process_entry_32w_matches_win64_abi_size() {
        assert_eq!(std::mem::size_of::<win_proc::ProcessEntry32W>(), 568);
    }

    #[test]
    fn parses_shortcut_discovery_line_with_args_and_workdir() {
        let parsed = parse_shortcut_discovery_line(
            "B:\\_AntiDenuvo\\Football Manager 27\\fm.exe\t--user_data_location=\"B:\\Sport\\Football Manager\\Football Manager Graphics\"\tB:\\_AntiDenuvo\\Football Manager 27",
        )
        .expect("should parse shortcut line");
        assert_eq!(
            parsed.exe_path,
            PathBuf::from(r"B:\_AntiDenuvo\Football Manager 27\fm.exe")
        );
        assert_eq!(
            parsed.args,
            r#"--user_data_location="B:\Sport\Football Manager\Football Manager Graphics""#
        );
        assert_eq!(
            parsed.working_dir,
            Some(PathBuf::from(r"B:\_AntiDenuvo\Football Manager 27"))
        );
        assert!(parse_shortcut_discovery_line("").is_none());
    }

    #[test]
    fn derives_fm_exe_from_addr_data_and_user_input() {
        let root = make_temp_dir("addr_derive");
        let exe = root.join("fm.exe");
        let addr = root
            .join("fm_Data")
            .join("StreamingAssets")
            .join("AddrData");
        fs::create_dir_all(&addr).expect("create AddrData");
        fs::write(&exe, b"stub").expect("write stub exe");

        assert_eq!(derive_exe_from_addr_data_root(&addr), Some(exe.clone()));
        assert_eq!(resolve_exe_from_user_input(&root), Some(exe.clone()));
        assert_eq!(resolve_exe_from_user_input(&exe), Some(exe.clone()));

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn macos_bundle_requires_game_binary() {
        let root = make_temp_dir("mac_bundle");
        let bundle = root.join("Football Manager 27.app");
        let binaries = bundle.join("Contents/MacOS");
        fs::create_dir_all(&binaries).unwrap();
        assert!(!is_macos_game_root(&root));
        fs::write(binaries.join("fm"), b"stub").unwrap();
        assert!(is_macos_game_root(&root));
        assert_eq!(macos_game_bundle(&root), Some(bundle.clone()));
        if cfg!(target_os = "macos") {
            assert_eq!(resolve_exe_from_user_input(&bundle), Some(bundle.clone()));
            assert_eq!(resolve_exe_from_user_input(&root), Some(bundle));
        }
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn finds_proton_install_in_secondary_steam_library() {
        let root = make_temp_dir("steam");
        let library = root.join("Second Library");
        let game = library.join("steamapps/common/Football Manager 27");
        fs::create_dir_all(&game).unwrap();
        fs::create_dir_all(root.join("steamapps")).unwrap();
        fs::write(
            root.join("steamapps/libraryfolders.vdf"),
            format!(
                "\t\"path\"\t\"{}\"",
                library.to_string_lossy().replace('\\', "\\\\")
            ),
        )
        .unwrap();
        let other = game.join("other.exe");
        fs::write(&other, b"stub").unwrap();
        #[cfg(not(target_os = "windows"))]
        assert!(resolve_exe_from_user_input(&other).is_none());
        assert!(find_steam_game(&root).is_none());
        let exe = game.join("fm.exe");
        fs::write(&exe, b"stub").unwrap();
        assert_eq!(find_steam_game(&root), Some(exe));
        fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn matches_only_game_process_names() {
        assert_eq!(parse_fm_pid("  345 fm.exe"), Some(345));
        assert_eq!(
            parse_fm_pid("12 /Game/Football Manager 27.app/Contents/MacOS/fm"),
            Some(12)
        );
        assert_eq!(parse_fm_pid("12 /Game/FM27 Studio"), None);
        assert_eq!(parse_fm_pid("12 fm.exe.old"), None);
    }

    #[test]
    fn infers_user_data_location_for_custom_graphics_only() {
        let custom_root = make_temp_dir("custom_udl");
        let graphics = custom_root.join("graphics");
        fs::create_dir_all(&graphics).expect("create graphics dir");

        let arg = infer_user_data_location_arg_from_graphics(&graphics)
            .expect("custom non-Documents graphics dir should infer --user_data_location");
        assert!(arg.starts_with("--user_data_location=\""));
        assert!(arg.contains(&custom_root.to_string_lossy().replace('/', "\\")));

        let _ = fs::remove_dir_all(&custom_root);
    }
}
