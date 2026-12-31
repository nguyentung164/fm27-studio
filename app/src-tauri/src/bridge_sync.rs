//! Automatic FM27StudioBridge.dll synchronization between the signed FM27 Studio app bundle
//! and the user's Football Manager 27 `BepInEx\plugins\FM27StudioBridge\` folder.
//!
//! Responsibilities:
//! - Locate the bundled `FM27StudioBridge.dll` packaged inside the signed Tauri installer.
//! - Parse the embedded `[BepInPlugin(..., "FM27 Studio Bridge", "<version>")]` metadata directly
//!   from DLL bytes so version drift can be detected even when FM27 is closed.
//! - Atomically deploy/replace the DLL with `.staging` + `.prev.bak` rollback protection when
//!   FM27 is not running, without ever downgrading a newer developer Bridge unless forced.

use crate::game_launcher;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::cmp::Ordering;
use std::fs::{self, File};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

pub const BRIDGE_DLL_NAME: &str = "FM27StudioBridge.dll";
pub const BEPINEX_VERSION: &str = "6.0.0-be.791";
pub const BEPINEX_DOWNLOAD_URL: &str =
    "https://builds.bepinex.dev/projects/bepinex_be/791/BepInEx-Unity.IL2CPP-win-x64-6.0.0-be.791%2Bb782da4.zip";
pub const BEPINEX_EXPECTED_SHA256: &str =
    "bb1c510909b69522733791f3a0817a487379a52da6468a492f1c9c19b3ec6f9a";
pub const BEPINEX_PROGRESS_EVENT: &str = "bepinex-install-progress";
const BEPIN_PLUGIN_NAME_MARKER: &[u8] = b"FM27 Studio Bridge";
const MIN_VALID_DLL_BYTES: usize = 1024;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct BridgeSyncStatus {
    pub ok: bool,
    pub app_version: String,
    pub bundled_available: bool,
    pub bundled_path: String,
    pub bundled_version: String,
    pub game_root: String,
    pub game_source: String,
    pub bepinex_installed: bool,
    pub target_dll_path: String,
    pub installed_exists: bool,
    pub installed_version: String,
    pub is_up_to_date: bool,
    pub is_ahead: bool,
    pub needs_update: bool,
    pub game_running: bool,
    pub can_auto_sync: bool,
    pub state: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BridgeSyncResult {
    pub ok: bool,
    pub updated: bool,
    pub already_up_to_date: bool,
    pub waiting_for_game_close: bool,
    pub needs_game_dir: bool,
    pub needs_bepinex: bool,
    pub closed_game: bool,
    pub target_dll_path: String,
    pub installed_version: String,
    pub bundled_version: String,
    pub message: String,
    pub status: BridgeSyncStatus,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BepInExInstallProgress {
    pub stage: String,
    pub percent: Option<u8>,
    pub downloaded_bytes: u64,
    pub total_bytes: Option<u64>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallBepInExResult {
    pub ok: bool,
    pub bepinex_version: String,
    pub bridge_updated: bool,
    pub bridge_version: String,
    pub game_root: String,
    pub message: String,
    pub status: BridgeSyncStatus,
}

fn is_doorstop_config_enabled(config_path: &Path) -> bool {
    let Ok(content) = fs::read_to_string(config_path) else {
        return false;
    };
    let mut in_general = false;
    for raw_line in content.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') || line.starts_with(';') {
            continue;
        }
        if line.starts_with('[') && line.ends_with(']') {
            in_general = line[1..line.len() - 1].trim().eq_ignore_ascii_case("General");
            continue;
        }
        if in_general {
            if let Some((key, val)) = line.split_once('=') {
                if key.trim().eq_ignore_ascii_case("enabled") {
                    let v = val.trim();
                    return !(v.eq_ignore_ascii_case("false") || v == "0");
                }
            }
        }
    }
    true
}

/// Returns the list of missing or disabled BepInEx 6 IL2CPP components inside `game_root`.
/// Proton uses the Windows loader. Native macOS uses the script next to the game bundle.
pub fn missing_bepinex_components(game_root: &Path) -> Vec<&'static str> {
    let mut missing = Vec::new();
    let core_dll = game_root
        .join("BepInEx")
        .join("core")
        .join("BepInEx.Unity.IL2CPP.dll");
    if !core_dll.is_file() {
        missing.push("BepInEx/core/BepInEx.Unity.IL2CPP.dll");
    }
    if game_launcher::is_macos_game_root(game_root) {
        for file in ["libdoorstop.dylib", "dotnet/libcoreclr.dylib"] {
            if !game_root.join(file).is_file() {
                missing.push(file);
            }
        }
        // Read the stock script's setting without executing user-controlled shell code.
        match fs::read_to_string(game_root.join("run_bepinex.sh")) {
            Err(_) => missing.push("run_bepinex.sh"),
            Ok(script) => {
                let enabled = script.lines().find_map(|line| {
                    line.trim()
                        .strip_prefix("enabled=")
                        .map(|value| value.trim_end_matches(';').trim_matches(['"', '\'']))
                });
                if matches!(enabled, Some("0" | "false")) {
                    missing.push("run_bepinex.sh (enabled=0)");
                }
            }
        }
        return missing;
    }
    let winhttp = game_root.join("winhttp.dll");
    let doorstop_cfg = game_root.join("doorstop_config.ini");
    let coreclr = game_root.join("dotnet").join("coreclr.dll");
    if !winhttp.is_file() {
        missing.push("winhttp.dll");
    }
    if !doorstop_cfg.is_file() {
        missing.push("doorstop_config.ini");
    } else if !is_doorstop_config_enabled(&doorstop_cfg) {
        missing.push("doorstop_config.ini (enabled=false)");
    }
    if !coreclr.is_file() {
        missing.push("dotnet/coreclr.dll");
    }
    missing
}

#[allow(dead_code)]
pub fn is_bepinex_installed(game_root: &Path) -> bool {
    missing_bepinex_components(game_root).is_empty()
}

/// Parses `MAJOR.MINOR.PATCH` from a SemVer string (with optional `v` prefix / prerelease suffix).
pub fn parse_semver_tuple(raw: &str) -> Option<(u64, u64, u64)> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    if trimmed.is_empty() {
        return None;
    }
    let core = trimmed
        .split(['-', '+'])
        .next()
        .unwrap_or("")
        .trim();
    let mut parts = core.split('.');
    let major: u64 = parts.next()?.parse().ok()?;
    let minor: u64 = parts.next()?.parse().ok()?;
    let patch: u64 = match parts.next() {
        Some(p) => p.parse().ok()?,
        None => 0,
    };
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

pub fn compare_semver(a: &str, b: &str) -> Option<Ordering> {
    let pa = parse_semver_tuple(a)?;
    let pb = parse_semver_tuple(b)?;
    Some(pa.cmp(&pb))
}

/// Extracts the SemVer version embedded in the ECMA-335 `[BepInPlugin]` custom attribute blob:
/// `"FM27 Studio Bridge"` followed by a 1-byte length prefix and ASCII SemVer string.
pub fn extract_bepin_plugin_version(bytes: &[u8]) -> Option<String> {
    if bytes.len() < BEPIN_PLUGIN_NAME_MARKER.len() + 4 {
        return None;
    }
    let marker_len = BEPIN_PLUGIN_NAME_MARKER.len();
    for idx in 0..=bytes.len().saturating_sub(marker_len + 2) {
        if &bytes[idx..idx + marker_len] != BEPIN_PLUGIN_NAME_MARKER {
            continue;
        }
        let ver_len = bytes[idx + marker_len] as usize;
        if !(3..=48).contains(&ver_len) {
            continue;
        }
        let start = idx + marker_len + 1;
        let end = start.saturating_add(ver_len);
        if end > bytes.len() {
            continue;
        }
        let Ok(candidate) = std::str::from_utf8(&bytes[start..end]) else {
            continue;
        };
        if parse_semver_tuple(candidate).is_some() {
            return Some(candidate.trim().to_string());
        }
    }
    None
}

fn is_valid_pe_dll(bytes: &[u8]) -> bool {
    bytes.len() >= MIN_VALID_DLL_BYTES && bytes.starts_with(b"MZ")
}

fn read_dll_if_valid(path: &Path) -> Option<Vec<u8>> {
    let bytes = fs::read(path).ok()?;
    is_valid_pe_dll(&bytes).then_some(bytes)
}

fn target_dll_path_for_game_root(game_root: &Path) -> PathBuf {
    game_root
        .join("BepInEx")
        .join("plugins")
        .join("FM27StudioBridge")
        .join(BRIDGE_DLL_NAME)
}

/// Locates the bundled `FM27StudioBridge.dll` shipped with this FM27 Studio installation.
pub fn resolve_bundled_bridge_dll(app: &AppHandle) -> Option<PathBuf> {
    let mut candidates: Vec<PathBuf> = Vec::new();

    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join(BRIDGE_DLL_NAME));
        candidates.push(res_dir.join("resources").join(BRIDGE_DLL_NAME));
    }

    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(exe_dir) = exe_path.parent() {
            candidates.push(exe_dir.join(BRIDGE_DLL_NAME));
            candidates.push(exe_dir.join("resources").join(BRIDGE_DLL_NAME));
        }
    }

    // Local developer workspace fallback (only when built & version-matched).
    let dev_candidate = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("bridge")
        .join("bin")
        .join(BRIDGE_DLL_NAME);
    if dev_candidate.is_file() {
        if let Some(bytes) = read_dll_if_valid(&dev_candidate) {
            let app_ver = env!("CARGO_PKG_VERSION");
            let dev_ver = extract_bepin_plugin_version(&bytes);
            if dev_ver.as_deref() == Some(app_ver) {
                candidates.push(dev_candidate);
            }
        }
    }

    for cand in candidates {
        if cand.is_file() && read_dll_if_valid(&cand).is_some() {
            return Some(cand);
        }
    }
    None
}

pub fn inspect_bridge_sync_status_with(
    bundled_path: Option<&Path>,
    game_root: Option<(&Path, &str)>,
    game_running: bool,
    app_version: &str,
) -> BridgeSyncStatus {
    let bundled_bytes = bundled_path.and_then(read_dll_if_valid);
    let bundled_available = bundled_bytes.is_some();
    let bundled_version = bundled_bytes
        .as_deref()
        .and_then(extract_bepin_plugin_version)
        .unwrap_or_else(|| app_version.to_string());

    let (game_root_str, game_source, bepinex_installed, missing_bepinex, target_path) =
        match game_root {
            Some((root, source)) if root.is_dir() => {
                let missing = missing_bepinex_components(root);
                (
                    root.to_string_lossy().into_owned(),
                    source.to_string(),
                    missing.is_empty(),
                    missing,
                    Some(target_dll_path_for_game_root(root)),
                )
            }
            _ => (String::new(), "none".to_string(), false, Vec::new(), None),
        };

    let installed_bytes = target_path
        .as_deref()
        .and_then(|p| fs::read(p).ok());
    let installed_exists = installed_bytes.is_some();
    let installed_version = installed_bytes
        .as_deref()
        .and_then(extract_bepin_plugin_version)
        .unwrap_or_default();

    let is_up_to_date = match (&bundled_bytes, &installed_bytes) {
        (Some(b), Some(i)) => b == i,
        _ => false,
    };

    let is_ahead = !is_up_to_date
        && installed_exists
        && !installed_version.is_empty()
        && compare_semver(&installed_version, &bundled_version) == Some(Ordering::Greater);

    let needs_update = bundled_available && !is_up_to_date && !is_ahead;

    let (state, message) = if !bundled_available {
        (
            "no_bundled_dll",
            "Bản cài đặt này chưa đính kèm FM27StudioBridge.dll. Bạn có thể tải Bridge DLL từ GitHub Releases.".to_string(),
        )
    } else if game_root_str.is_empty() {
        (
            "needs_game_dir",
            format!(
                "Chưa tìm thấy thư mục cài đặt FM27 để tự cập nhật FM27StudioBridge.dll v{bundled_version}."
            ),
        )
    } else if !bepinex_installed {
        let has_partial_bepinex = game_root
            .map(|(root, _)| root.join("BepInEx").is_dir())
            .unwrap_or(false);
        let msg = if game_root.is_some_and(|(root, _)| game_launcher::is_macos_game_root(root)) {
            format!(
                "Hãy cài BepInEx 6 Unity.IL2CPP macOS x64 cạnh gói .app của FM27 và cấu hình run_bepinex.sh. Tệp thiếu hoặc bị tắt: {}.",
                missing_bepinex.join(", ")
            )
        } else if cfg!(target_os = "linux") {
            format!(
                "Với Proton, hãy cài BepInEx 6 Unity.IL2CPP Windows x64 cạnh fm.exe và cấu hình Proton dùng winhttp.dll của BepInEx. Tệp thiếu hoặc bị tắt: {}.",
                missing_bepinex.join(", ")
            )
        } else if has_partial_bepinex && !missing_bepinex.is_empty() {
            format!(
                "BepInEx 6 trong thư mục FM27 bị thiếu tệp khởi chạy ({}) — thường xảy ra sau khi cập nhật game. Hãy bấm Cài BepInEx 6 & Bridge để khôi phục.",
                missing_bepinex.join(", ")
            )
        } else {
            "Thư mục FM27 hiện tại chưa có BepInEx. Hãy cài BepInEx 6 IL2CPP hoặc chọn lại đúng thư mục game."
                .to_string()
        };
        ("needs_bepinex", msg)
    } else if is_up_to_date {
        (
            "synced",
            format!("FM27StudioBridge.dll đã đồng bộ ở bản v{bundled_version}."),
        )
    } else if is_ahead {
        (
            "ahead",
            format!(
                "FM27StudioBridge.dll trong game (v{installed_version}) mới hơn bản đi kèm app (v{bundled_version})."
            ),
        )
    } else if game_running {
        (
            "waiting_for_game_close",
            if installed_exists && !installed_version.is_empty() {
                format!(
                    "FM27 đang chạy với Bridge v{installed_version}. Hãy lưu game và đóng FM27 — app sẽ tự cập nhật lên v{bundled_version} ngay khi game tắt."
                )
            } else {
                format!(
                    "FM27 đang chạy. Hãy đóng FM27 để app tự cài đặt FM27StudioBridge.dll v{bundled_version}."
                )
            },
        )
    } else {
        (
            "ready_to_sync",
            if installed_exists && !installed_version.is_empty() {
                format!(
                    "Sẵn sàng cập nhật FM27StudioBridge.dll từ v{installed_version} lên v{bundled_version}."
                )
            } else {
                format!(
                    "Sẵn sàng cài đặt FM27StudioBridge.dll v{bundled_version} vào thư mục FM27."
                )
            },
        )
    };

    BridgeSyncStatus {
        ok: true,
        app_version: app_version.to_string(),
        bundled_available,
        bundled_path: bundled_path
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default(),
        bundled_version,
        game_root: game_root_str,
        game_source,
        bepinex_installed,
        target_dll_path: target_path
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default(),
        installed_exists,
        installed_version,
        is_up_to_date,
        is_ahead,
        needs_update,
        game_running,
        can_auto_sync: state == "ready_to_sync",
        state: state.to_string(),
        message,
    }
}

pub fn get_bridge_sync_status(app: &AppHandle) -> BridgeSyncStatus {
    let bundled = resolve_bundled_bridge_dll(app);
    let game_root = game_launcher::resolve_game_root_and_source();
    let running = game_launcher::is_fm_running();
    inspect_bridge_sync_status_with(
        bundled.as_deref(),
        game_root
            .as_ref()
            .map(|(root, src)| (root.as_path(), src.as_str())),
        running,
        env!("CARGO_PKG_VERSION"),
    )
}

#[cfg(target_os = "windows")]
fn replace_file_atomic(staging: &Path, target: &Path) -> std::io::Result<()> {
    use std::os::windows::ffi::OsStrExt;

    const MOVEFILE_REPLACE_EXISTING: u32 = 0x1;
    const MOVEFILE_WRITE_THROUGH: u32 = 0x8;

    #[link(name = "kernel32")]
    extern "system" {
        fn MoveFileExW(
            lp_existing_file_name: *const u16,
            lp_new_file_name: *const u16,
            dw_flags: u32,
        ) -> i32;
    }

    let src: Vec<u16> = staging
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let dst: Vec<u16> = target
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    // SAFETY: `src` and `dst` are valid NUL-terminated UTF-16 paths living across the Win32 call.
    let ok = unsafe {
        MoveFileExW(
            src.as_ptr(),
            dst.as_ptr(),
            MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH,
        )
    };
    if ok != 0 {
        Ok(())
    } else {
        Err(std::io::Error::last_os_error())
    }
}

#[cfg(not(target_os = "windows"))]
fn replace_file_atomic(staging: &Path, target: &Path) -> std::io::Result<()> {
    fs::rename(staging, target)
}

/// Atomically installs or replaces `FM27StudioBridge.dll` using `.staging` + `.prev.bak` rollback.
pub fn deploy_bridge_dll_atomic(bundled_path: &Path, target_dll_path: &Path) -> Result<(), String> {
    let bundled_bytes = read_dll_if_valid(bundled_path).ok_or_else(|| {
        format!(
            "File Bridge đi kèm không hợp lệ hoặc bị hỏng: {}",
            bundled_path.display()
        )
    })?;

    let plugin_dir = target_dll_path.parent().ok_or_else(|| {
        format!(
            "Đường dẫn đích FM27StudioBridge.dll không hợp lệ: {}",
            target_dll_path.display()
        )
    })?;

    fs::create_dir_all(plugin_dir).map_err(|e| {
        format!(
            "Không thể tạo thư mục plugin '{}': {e}",
            plugin_dir.display()
        )
    })?;

    let staging_path = plugin_dir.join(format!("{BRIDGE_DLL_NAME}.staging"));
    let backup_path = plugin_dir.join(format!("{BRIDGE_DLL_NAME}.prev.bak"));

    fs::write(&staging_path, &bundled_bytes).map_err(|e| {
        format!(
            "Không thể ghi tệp tạm Bridge tại '{}': {e}",
            staging_path.display()
        )
    })?;

    let had_existing = target_dll_path.is_file();
    let mut backed_up = false;
    if had_existing {
        if fs::copy(target_dll_path, &backup_path).is_ok() {
            backed_up = true;
        }
    }

    // Retry briefly in case FM27 just exited and Windows is still releasing the DLL file handle.
    let mut last_err: Option<std::io::Error> = None;
    for attempt in 0..6 {
        match replace_file_atomic(&staging_path, target_dll_path) {
            Ok(()) => {
                last_err = None;
                break;
            }
            Err(err) => {
                last_err = Some(err);
                if attempt < 5 {
                    thread::sleep(Duration::from_millis(220));
                }
            }
        }
    }

    if let Some(err) = last_err {
        let _ = fs::remove_file(&staging_path);
        if backed_up && !target_dll_path.is_file() && backup_path.is_file() {
            let _ = fs::copy(&backup_path, target_dll_path);
        }
        return Err(format!(
            "Không thể ghi đè FM27StudioBridge.dll (tệp có thể đang bị FM27 khóa hoặc thiếu quyền ghi): {err}"
        ));
    }

    // Verify deployed DLL byte-for-byte against bundled bytes.
    let verified = fs::read(target_dll_path)
        .map(|actual| actual == bundled_bytes)
        .unwrap_or(false);
    if !verified {
        if backed_up && backup_path.is_file() {
            let _ = fs::copy(&backup_path, target_dll_path);
        }
        return Err(
            "Kiểm tra toàn vẹn FM27StudioBridge.dll sau khi chép không khớp — đã khôi phục bản cũ."
                .to_string(),
        );
    }

    // Remove legacy duplicate `BepInEx\plugins\FM27StudioBridge.dll` if present alongside
    // the canonical `BepInEx\plugins\FM27StudioBridge\FM27StudioBridge.dll` path.
    if let Some(plugins_dir) = plugin_dir.parent() {
        let legacy_root_dll = plugins_dir.join(BRIDGE_DLL_NAME);
        if legacy_root_dll != target_dll_path && legacy_root_dll.is_file() {
            let _ = fs::remove_file(&legacy_root_dll);
        }
    }

    Ok(())
}

fn sync_bridge_dll_with_hooks<FClose, FRunning>(
    bundled_path: Option<&Path>,
    game_root: Option<(&Path, &str)>,
    app_version: &str,
    close_game_first: bool,
    force_close: bool,
    force_downgrade: bool,
    mut close_game: FClose,
    mut check_running: FRunning,
) -> Result<BridgeSyncResult, String>
where
    FClose: FnMut(bool) -> Result<bool, String>,
    FRunning: FnMut() -> bool,
{
    let mut closed_game = false;
    let mut running = check_running();
    let mut status = inspect_bridge_sync_status_with(bundled_path, game_root, running, app_version);

    if !status.bundled_available {
        return Ok(BridgeSyncResult {
            ok: false,
            updated: false,
            already_up_to_date: false,
            waiting_for_game_close: false,
            needs_game_dir: false,
            needs_bepinex: false,
            closed_game: false,
            target_dll_path: status.target_dll_path.clone(),
            installed_version: status.installed_version.clone(),
            bundled_version: status.bundled_version.clone(),
            message: status.message.clone(),
            status,
        });
    }

    if status.state == "needs_game_dir" {
        return Ok(BridgeSyncResult {
            ok: false,
            updated: false,
            already_up_to_date: false,
            waiting_for_game_close: false,
            needs_game_dir: true,
            needs_bepinex: false,
            closed_game: false,
            target_dll_path: status.target_dll_path.clone(),
            installed_version: status.installed_version.clone(),
            bundled_version: status.bundled_version.clone(),
            message: status.message.clone(),
            status,
        });
    }

    if status.state == "needs_bepinex" {
        return Ok(BridgeSyncResult {
            ok: false,
            updated: false,
            already_up_to_date: false,
            waiting_for_game_close: false,
            needs_game_dir: false,
            needs_bepinex: true,
            closed_game: false,
            target_dll_path: status.target_dll_path.clone(),
            installed_version: status.installed_version.clone(),
            bundled_version: status.bundled_version.clone(),
            message: status.message.clone(),
            status,
        });
    }

    if status.is_up_to_date {
        return Ok(BridgeSyncResult {
            ok: true,
            updated: false,
            already_up_to_date: true,
            waiting_for_game_close: false,
            needs_game_dir: false,
            needs_bepinex: false,
            closed_game: false,
            target_dll_path: status.target_dll_path.clone(),
            installed_version: status.installed_version.clone(),
            bundled_version: status.bundled_version.clone(),
            message: status.message.clone(),
            status,
        });
    }

    if status.is_ahead && !force_downgrade {
        return Ok(BridgeSyncResult {
            ok: true,
            updated: false,
            already_up_to_date: false,
            waiting_for_game_close: false,
            needs_game_dir: false,
            needs_bepinex: false,
            closed_game: false,
            target_dll_path: status.target_dll_path.clone(),
            installed_version: status.installed_version.clone(),
            bundled_version: status.bundled_version.clone(),
            message: status.message.clone(),
            status,
        });
    }

    if running && close_game_first {
        if close_game(force_close)? {
            closed_game = true;
            let deadline = Instant::now() + Duration::from_millis(2400);
            while Instant::now() < deadline && check_running() {
                thread::sleep(Duration::from_millis(160));
            }
            thread::sleep(Duration::from_millis(250));
        }
        running = check_running();
        status = inspect_bridge_sync_status_with(bundled_path, game_root, running, app_version);
    }

    if running {
        return Ok(BridgeSyncResult {
            ok: false,
            updated: false,
            already_up_to_date: false,
            waiting_for_game_close: true,
            needs_game_dir: false,
            needs_bepinex: false,
            closed_game,
            target_dll_path: status.target_dll_path.clone(),
            installed_version: status.installed_version.clone(),
            bundled_version: status.bundled_version.clone(),
            message: status.message.clone(),
            status,
        });
    }

    let bundled = bundled_path.expect("bundled_available checked above");
    let target = PathBuf::from(&status.target_dll_path);
    deploy_bridge_dll_atomic(bundled, &target)?;

    let updated_status =
        inspect_bridge_sync_status_with(bundled_path, game_root, check_running(), app_version);
    let ver = updated_status.bundled_version.clone();
    let msg = format!("Đã cập nhật FM27StudioBridge.dll lên v{ver}.");

    Ok(BridgeSyncResult {
        ok: true,
        updated: true,
        already_up_to_date: false,
        waiting_for_game_close: false,
        needs_game_dir: false,
        needs_bepinex: false,
        closed_game,
        target_dll_path: updated_status.target_dll_path.clone(),
        installed_version: updated_status.installed_version.clone(),
        bundled_version: ver,
        message: msg,
        status: updated_status,
    })
}

pub fn sync_bridge_dll_sync(
    app: &AppHandle,
    close_game_first: bool,
    force_close: bool,
    force_downgrade: bool,
) -> Result<BridgeSyncResult, String> {
    let bundled = resolve_bundled_bridge_dll(app);
    let game_root = game_launcher::resolve_game_root_and_source();
    sync_bridge_dll_with_hooks(
        bundled.as_deref(),
        game_root
            .as_ref()
            .map(|(root, src)| (root.as_path(), src.as_str())),
        env!("CARGO_PKG_VERSION"),
        close_game_first,
        force_close,
        force_downgrade,
        |force| game_launcher::close_fm27_game_sync(force).map(|res| res.closed || res.already_closed),
        game_launcher::is_fm_running,
    )
}

pub fn compute_file_sha256_hex(path: &Path) -> Result<String, String> {
    let mut file = File::open(path)
        .map_err(|e| format!("Không thể mở tệp '{}': {e}", path.display()))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Lỗi đọc tệp '{}': {e}", path.display()))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let digest = hasher.finalize();
    let mut out = String::with_capacity(digest.len() * 2);
    for b in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    Ok(out)
}

/// Verifies the BepInEx archive SHA-256 and extracts it safely into `game_root` with zip-slip protection.
pub fn extract_bepinex_zip_safe(
    zip_path: &Path,
    game_root: &Path,
    expected_sha256: &str,
) -> Result<usize, String> {
    if !game_root.join("fm.exe").is_file() {
        return Err(format!(
            "Thư mục '{}' không chứa fm.exe. Hãy chọn đúng thư mục cài đặt Football Manager 27.",
            game_root.display()
        ));
    }

    let actual_hash = compute_file_sha256_hex(zip_path)?;
    if !actual_hash.eq_ignore_ascii_case(expected_sha256.trim()) {
        return Err(format!(
            "Mã kiểm tra SHA-256 của gói BepInEx 6 không khớp (nhận {actual_hash}, kỳ vọng {expected_sha256}). Đã hủy giải nén để đảm bảo an toàn."
        ));
    }

    let file = File::open(zip_path)
        .map_err(|e| format!("Không thể mở gói BepInEx 6 đã tải: {e}"))?;
    let mut archive = zip::ZipArchive::new(file)
        .map_err(|e| format!("Gói BepInEx 6 không hợp lệ hoặc bị hỏng: {e}"))?;

    // First pass: validate every entry path against zip-slip traversal before writing anything.
    for idx in 0..archive.len() {
        let entry = archive
            .by_index(idx)
            .map_err(|e| format!("Lỗi đọc mục #{idx} trong gói BepInEx 6: {e}"))?;
        if entry.enclosed_name().is_none() {
            let raw_name = String::from_utf8_lossy(entry.name_raw());
            return Err(format!(
                "Gói BepInEx 6 chứa đường dẫn không an toàn ('{raw_name}'). Đã hủy cài đặt."
            ));
        }
    }

    // Second pass: extract cleanly into game_root without removing existing user plugins.
    let mut extracted_files = 0usize;
    for idx in 0..archive.len() {
        let mut entry = archive
            .by_index(idx)
            .map_err(|e| format!("Lỗi giải nén mục #{idx} trong gói BepInEx 6: {e}"))?;
        let rel_path = entry
            .enclosed_name()
            .ok_or_else(|| "Đường dẫn không an toàn trong gói BepInEx 6.".to_string())?
            .to_path_buf();
        let out_path = game_root.join(&rel_path);

        if entry.is_dir() {
            fs::create_dir_all(&out_path).map_err(|e| {
                format!(
                    "Không thể tạo thư mục '{}': {e}",
                    out_path.display()
                )
            })?;
        } else {
            if let Some(parent) = out_path.parent() {
                fs::create_dir_all(parent).map_err(|e| {
                    format!(
                        "Không thể tạo thư mục '{}': {e}",
                        parent.display()
                    )
                })?;
            }
            let mut out_file = File::create(&out_path).map_err(|e| {
                format!(
                    "Không thể ghi tệp '{}' (kiểm tra quyền ghi thư mục FM27): {e}",
                    out_path.display()
                )
            })?;
            io::copy(&mut entry, &mut out_file).map_err(|e| {
                format!(
                    "Lỗi ghi nội dung tệp '{}': {e}",
                    out_path.display()
                )
            })?;
            extracted_files += 1;
        }
    }

    let missing_after = missing_bepinex_components(game_root);
    if !missing_after.is_empty() {
        return Err(format!(
            "Giải nén hoàn tất nhưng thiếu tệp lõi BepInEx ({}).",
            missing_after.join(", ")
        ));
    }

    Ok(extracted_files)
}

#[cfg(target_os = "windows")]
fn emit_bepinex_progress(
    app: &AppHandle,
    stage: &str,
    percent: Option<u8>,
    downloaded_bytes: u64,
    total_bytes: Option<u64>,
    message: impl Into<String>,
) {
    let _ = app.emit(
        BEPINEX_PROGRESS_EVENT,
        BepInExInstallProgress {
            stage: stage.to_string(),
            percent,
            downloaded_bytes,
            total_bytes,
            message: message.into(),
        },
    );
}

pub fn bepinex_cfg_path_for_game_root(game_root: &Path) -> PathBuf {
    game_root.join("BepInEx").join("config").join("BepInEx.cfg")
}

/// Updates or creates `<game_root>\BepInEx\config\BepInEx.cfg` so `[Logging.Console]`
/// has `Enabled = false` (when `hide_console == true`) or `Enabled = true`.
pub fn configure_bepinex_console_visibility(
    game_root: &Path,
    hide_console: bool,
) -> Result<(), String> {
    if !game_root.join("fm.exe").is_file() {
        return Err(format!(
            "Không tìm thấy fm.exe trong '{}'.",
            game_root.display()
        ));
    }
    let cfg_path = bepinex_cfg_path_for_game_root(game_root);
    if let Some(parent) = cfg_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Không thể tạo thư mục cấu hình BepInEx: {e}"))?;
    }

    let enabled_val = if hide_console { "false" } else { "true" };
    let next_content = if cfg_path.is_file() {
        let existing = fs::read_to_string(&cfg_path)
            .map_err(|e| format!("Không thể đọc BepInEx.cfg: {e}"))?;
        let line_ending = if existing.contains("\r\n") {
            "\r\n"
        } else {
            "\n"
        };
        let mut out_lines: Vec<String> = Vec::new();
        let mut in_console_section = false;
        let mut found_section = false;
        let mut replaced_enabled = false;

        for raw_line in existing.lines() {
            let trimmed = raw_line.trim();
            if trimmed.starts_with('[') && trimmed.ends_with(']') {
                if in_console_section && !replaced_enabled {
                    out_lines.push(format!("Enabled = {enabled_val}"));
                    replaced_enabled = true;
                }
                let is_target = trimmed.eq_ignore_ascii_case("[Logging.Console]");
                in_console_section = is_target;
                if is_target {
                    found_section = true;
                }
                out_lines.push(raw_line.to_string());
                continue;
            }

            if in_console_section && !replaced_enabled {
                if let Some((key, _val)) = trimmed.split_once('=') {
                    if key.trim().eq_ignore_ascii_case("Enabled") {
                        out_lines.push(format!("Enabled = {enabled_val}"));
                        replaced_enabled = true;
                        continue;
                    }
                }
            }

            out_lines.push(raw_line.to_string());
        }

        if in_console_section && !replaced_enabled {
            out_lines.push(format!("Enabled = {enabled_val}"));
        } else if !found_section {
            if !out_lines.is_empty() && !out_lines.last().is_some_and(|l| l.trim().is_empty()) {
                out_lines.push(String::new());
            }
            out_lines.push("[Logging.Console]".to_string());
            out_lines.push(format!("Enabled = {enabled_val}"));
        }

        let mut joined = out_lines.join(line_ending);
        joined.push_str(line_ending);
        joined
    } else {
        format!("[Logging.Console]\r\nEnabled = {enabled_val}\r\n")
    };

    fs::write(&cfg_path, next_content)
        .map_err(|e| format!("Không thể ghi BepInEx.cfg: {e}"))?;
    Ok(())
}

pub fn set_bepinex_console_hidden_sync(hide_console: bool) -> Result<bool, String> {
    let Some((game_root, _source)) = game_launcher::resolve_game_root_and_source() else {
        return Err("Chưa tìm thấy thư mục cài đặt Football Manager 27.".to_string());
    };
    configure_bepinex_console_visibility(&game_root, hide_console)?;
    Ok(hide_console)
}

#[cfg(target_os = "windows")]
pub async fn install_bepinex_and_bridge_async(
    app: AppHandle,
    hide_console: Option<bool>,
) -> Result<InstallBepInExResult, String> {
    use futures_util::StreamExt;

    let Some((game_root, _source)) = game_launcher::resolve_game_root_and_source() else {
        return Err(
            "Chưa tìm thấy thư mục cài đặt Football Manager 27. Hãy chọn thư mục chứa fm.exe trước."
                .to_string(),
        );
    };

    if !game_root.join("fm.exe").is_file() {
        return Err(format!(
            "Không tìm thấy fm.exe trong '{}'. Hãy chọn lại đúng thư mục FM27.",
            game_root.display()
        ));
    }

    if game_launcher::is_fm_running() {
        return Err(
            "Football Manager 27 đang chạy. Hãy lưu game và đóng FM27 trước khi cài BepInEx 6."
                .to_string(),
        );
    }

    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();

    emit_bepinex_progress(
        &app,
        "downloading",
        Some(0),
        0,
        None,
        format!("Đang kết nối tải BepInEx {BEPINEX_VERSION}…"),
    );

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .connect_timeout(Duration::from_secs(20))
        .user_agent(concat!("FM27-Studio/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("Không thể khởi tạo kết nối tải BepInEx 6: {e}"))?;

    let resp = client
        .get(BEPINEX_DOWNLOAD_URL)
        .send()
        .await
        .map_err(|e| format!("Không thể tải BepInEx 6 từ builds.bepinex.dev: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!(
            "Máy chủ BepInEx trả về lỗi HTTP {} khi tải BepInEx {BEPINEX_VERSION}.",
            resp.status().as_u16()
        ));
    }

    let total_bytes = resp.content_length();
    let temp_zip = std::env::temp_dir().join(format!(
        "fm27_bepinex_{}_{}.zip",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_millis())
            .unwrap_or(0)
    ));

    let download_result: Result<(), String> = async {
        let mut out_file = File::create(&temp_zip)
            .map_err(|e| format!("Không thể tạo tệp tạm để tải BepInEx 6: {e}"))?;
        let mut downloaded: u64 = 0;
        let mut last_percent: i16 = -1;
        let mut stream = resp.bytes_stream();

        while let Some(chunk_res) = stream.next().await {
            let chunk = chunk_res.map_err(|e| format!("Lỗi mạng khi đang tải BepInEx 6: {e}"))?;
            out_file
                .write_all(&chunk)
                .map_err(|e| format!("Lỗi ghi tệp tạm BepInEx 6: {e}"))?;
            downloaded = downloaded.saturating_add(chunk.len() as u64);
            let pct = total_bytes
                .filter(|&t| t > 0)
                .map(|t| ((downloaded.saturating_mul(100)) / t).min(100) as u8);
            if let Some(p) = pct {
                if i16::from(p) != last_percent {
                    last_percent = i16::from(p);
                    emit_bepinex_progress(
                        &app,
                        "downloading",
                        Some(p),
                        downloaded,
                        total_bytes,
                        format!("Đang tải BepInEx {BEPINEX_VERSION} ({p}%)…"),
                    );
                }
            }
        }
        out_file
            .flush()
            .map_err(|e| format!("Lỗi hoàn tất tệp tạm BepInEx 6: {e}"))?;
        Ok(())
    }
    .await;

    if let Err(err) = download_result {
        let _ = fs::remove_file(&temp_zip);
        return Err(err);
    }

    emit_bepinex_progress(
        &app,
        "verifying",
        None,
        total_bytes.unwrap_or(0),
        total_bytes,
        "Đang xác minh chữ ký SHA-256 và giải nén BepInEx 6 vào thư mục FM27…",
    );

    let zip_for_blocking = temp_zip.clone();
    let root_for_blocking = game_root.clone();
    let app_for_blocking = app.clone();
    let should_hide_console = hide_console.unwrap_or(false);

    let install_outcome = tauri::async_runtime::spawn_blocking(move || {
        let extract_res = extract_bepinex_zip_safe(
            &zip_for_blocking,
            &root_for_blocking,
            BEPINEX_EXPECTED_SHA256,
        );
        let _ = fs::remove_file(&zip_for_blocking);
        extract_res?;

        if should_hide_console {
            let _ = configure_bepinex_console_visibility(&root_for_blocking, true);
        }

        emit_bepinex_progress(
            &app_for_blocking,
            "syncing_bridge",
            None,
            0,
            None,
            "Đang cài đặt FM27StudioBridge.dll vào BepInEx…",
        );

        let mut bridge_updated = false;
        let mut bridge_version = env!("CARGO_PKG_VERSION").to_string();
        if let Some(bundled) = resolve_bundled_bridge_dll(&app_for_blocking) {
            let target = target_dll_path_for_game_root(&root_for_blocking);
            deploy_bridge_dll_atomic(&bundled, &target)?;
            bridge_updated = true;
            if let Some(bytes) = read_dll_if_valid(&target) {
                if let Some(ver) = extract_bepin_plugin_version(&bytes) {
                    bridge_version = ver;
                }
            }
        }

        let status = get_bridge_sync_status(&app_for_blocking);
        emit_bepinex_progress(
            &app_for_blocking,
            "done",
            Some(100),
            0,
            None,
            "Đã cài đặt xong BepInEx 6 và FM27StudioBridge.dll.",
        );

        let message = if bridge_updated {
            format!(
                "Đã cài xong BepInEx {BEPINEX_VERSION} và FM27StudioBridge.dll v{bridge_version}. Lần đầu mở FM27 sau khi cài BepInEx có thể mất 30–60 giây để khởi tạo."
            )
        } else {
            format!(
                "Đã cài xong BepInEx {BEPINEX_VERSION} vào thư mục FM27."
            )
        };

        Ok::<InstallBepInExResult, String>(InstallBepInExResult {
            ok: true,
            bepinex_version: BEPINEX_VERSION.to_string(),
            bridge_updated,
            bridge_version,
            game_root: root_for_blocking.to_string_lossy().into_owned(),
            message,
            status,
        })
    })
    .await
    .map_err(|e| format!("Lỗi luồng cài đặt BepInEx 6: {e}"))?;

    install_outcome
}

#[cfg(not(target_os = "windows"))]
pub async fn install_bepinex_and_bridge_async(
    _app: AppHandle,
    _hide_console: Option<bool>,
) -> Result<InstallBepInExResult, String> {
    Err("Tự động cài đặt BepInEx 6 hiện chỉ hỗ trợ trên Windows.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering as AtomicOrdering};

    static SYNC_TEST_SEQ: AtomicU64 = AtomicU64::new(0);

    fn temp_sync_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "fm27_studio_bridge_sync_{tag}_{}_{}",
            std::process::id(),
            SYNC_TEST_SEQ.fetch_add(1, AtomicOrdering::Relaxed)
        ));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    fn install_fake_bepinex(game_root: &Path) {
        let core_dir = game_root.join("BepInEx").join("core");
        let dotnet_dir = game_root.join("dotnet");
        fs::create_dir_all(&core_dir).unwrap();
        fs::create_dir_all(&dotnet_dir).unwrap();
        fs::write(core_dir.join("BepInEx.Unity.IL2CPP.dll"), b"MZcore").unwrap();
        fs::write(dotnet_dir.join("coreclr.dll"), b"MZclr").unwrap();
        fs::write(game_root.join("winhttp.dll"), b"MZdoorstop").unwrap();
        fs::write(
            game_root.join("doorstop_config.ini"),
            b"[General]\nenabled = true\ntarget_assembly = BepInEx\\core\\BepInEx.Unity.IL2CPP.dll\n",
        )
        .unwrap();
    }

    fn make_fake_bridge_dll(version: &str, payload_byte: u8) -> Vec<u8> {
        let mut buf = vec![payload_byte; 2048];
        buf[0] = b'M';
        buf[1] = b'Z';
        let ver_bytes = version.as_bytes();
        let mut blob = Vec::new();
        blob.extend_from_slice(BEPIN_PLUGIN_NAME_MARKER);
        blob.push(ver_bytes.len() as u8);
        blob.extend_from_slice(ver_bytes);
        blob.push(0);
        buf.extend_from_slice(&blob);
        buf
    }

    #[test]
    fn syncs_managed_plugin_beside_macos_bundle_or_proton_executable() {
        for native_mac in [true, false] {
            let dir = temp_sync_dir("platform");
            let root = dir.join("Football Manager 27");
            let bundled = dir.join(BRIDGE_DLL_NAME);
            let bytes = make_fake_bridge_dll("7.3.6", 0x22);
            fs::write(&bundled, &bytes).unwrap();
            if native_mac {
                for file in [
                    "fm.app/Contents/MacOS/fm",
                    "BepInEx/core/BepInEx.Unity.IL2CPP.dll",
                    "dotnet/libcoreclr.dylib",
                    "libdoorstop.dylib",
                ] {
                    let path = root.join(file);
                    fs::create_dir_all(path.parent().unwrap()).unwrap();
                    fs::write(path, b"fixture").unwrap();
                }
                let script = root.join("run_bepinex.sh");
                assert_eq!(missing_bepinex_components(&root), ["run_bepinex.sh"]);
                fs::write(&script, "enabled=\"0\"\n").unwrap();
                assert_eq!(
                    missing_bepinex_components(&root),
                    ["run_bepinex.sh (enabled=0)"]
                );
                fs::write(script, "enabled=\"1\"\n").unwrap();
            } else {
                install_fake_bepinex(&root);
                fs::write(root.join("fm.exe"), b"MZ").unwrap();
            }
            let result = sync_bridge_dll_with_hooks(
                Some(&bundled),
                Some((&root, "standard")),
                "7.3.6",
                false,
                false,
                false,
                |_| panic!("must not close the game"),
                || false,
            )
            .unwrap();
            assert!(result.updated);
            assert_eq!(result.status.state, "synced");
            let plugin = root
                .join("BepInEx/plugins/FM27StudioBridge")
                .join(BRIDGE_DLL_NAME);
            assert_eq!(fs::read(plugin).unwrap(), bytes);
            fs::remove_dir_all(dir).unwrap();
        }
    }

    #[test]
    fn extracts_bepin_plugin_version_from_dll_blob() {
        let dll = make_fake_bridge_dll("7.3.6", 0x11);
        assert_eq!(extract_bepin_plugin_version(&dll).as_deref(), Some("7.3.6"));

        let dll_double_digit = make_fake_bridge_dll("10.12.34", 0x22);
        assert_eq!(
            extract_bepin_plugin_version(&dll_double_digit).as_deref(),
            Some("10.12.34")
        );

        assert_eq!(extract_bepin_plugin_version(b"MZnot-a-plugin"), None);
    }

    #[test]
    fn compares_semver_versions_accurately() {
        assert_eq!(compare_semver("7.3.5", "7.3.6"), Some(Ordering::Less));
        assert_eq!(compare_semver("v7.3.6", "7.3.6"), Some(Ordering::Equal));
        assert_eq!(compare_semver("7.4.0", "7.3.9"), Some(Ordering::Greater));
        assert_eq!(compare_semver("bad", "7.3.6"), None);
    }

    #[test]
    fn reports_all_sync_states_accurately() {
        let dir = temp_sync_dir("states");
        let bundled_path = dir.join("bundled").join(BRIDGE_DLL_NAME);
        fs::create_dir_all(bundled_path.parent().unwrap()).unwrap();
        let bundled_dll = make_fake_bridge_dll("7.3.6", 0xAA);
        fs::write(&bundled_path, &bundled_dll).unwrap();

        // 1. No bundled DLL
        let st_no_bundle = inspect_bridge_sync_status_with(None, None, false, "7.3.6");
        assert_eq!(st_no_bundle.state, "no_bundled_dll");
        assert!(!st_no_bundle.needs_update);

        // 2. Needs game dir
        let st_no_game = inspect_bridge_sync_status_with(Some(&bundled_path), None, false, "7.3.6");
        assert_eq!(st_no_game.state, "needs_game_dir");
        assert!(st_no_game.needs_update);

        // 3. Needs BepInEx (both missing folder and empty BepInEx folder)
        let game_root = dir.join("FM27");
        fs::create_dir_all(game_root.join("BepInEx")).unwrap();
        let st_no_bepinex = inspect_bridge_sync_status_with(
            Some(&bundled_path),
            Some((&game_root, "standard")),
            false,
            "7.3.6",
        );
        assert_eq!(st_no_bepinex.state, "needs_bepinex");
        assert!(!st_no_bepinex.bepinex_installed);

        // 4. Ready to sync (fresh install with complete BepInEx 6)
        install_fake_bepinex(&game_root);
        let st_ready = inspect_bridge_sync_status_with(
            Some(&bundled_path),
            Some((&game_root, "standard")),
            false,
            "7.3.6",
        );
        assert_eq!(st_ready.state, "ready_to_sync");
        assert!(st_ready.can_auto_sync);
        assert!(!st_ready.installed_exists);

        // 4b. Partial BepInEx after a game update wipes `winhttp.dll` (doorstop_config.ini & core still present)
        fs::remove_file(game_root.join("winhttp.dll")).unwrap();
        let st_missing_winhttp = inspect_bridge_sync_status_with(
            Some(&bundled_path),
            Some((&game_root, "standard")),
            false,
            "7.3.6",
        );
        assert_eq!(st_missing_winhttp.state, "needs_bepinex");
        assert!(!st_missing_winhttp.bepinex_installed);
        assert!(st_missing_winhttp.message.contains("winhttp.dll"));
        fs::write(game_root.join("winhttp.dll"), b"MZdoorstop").unwrap();

        // 4c. Disabled doorstop_config.ini (`enabled = false`) must also be flagged as needs_bepinex
        fs::write(
            game_root.join("doorstop_config.ini"),
            b"[General]\nenabled = false\n",
        )
        .unwrap();
        let st_disabled_doorstop = inspect_bridge_sync_status_with(
            Some(&bundled_path),
            Some((&game_root, "standard")),
            false,
            "7.3.6",
        );
        assert_eq!(st_disabled_doorstop.state, "needs_bepinex");
        assert!(!st_disabled_doorstop.bepinex_installed);
        assert!(st_disabled_doorstop.message.contains("enabled=false"));
        fs::write(
            game_root.join("doorstop_config.ini"),
            b"[General]\nenabled = true\n",
        )
        .unwrap();

        // 4d. Missing dotnet/coreclr.dll must also be flagged as needs_bepinex
        fs::remove_file(game_root.join("dotnet").join("coreclr.dll")).unwrap();
        let st_missing_clr = inspect_bridge_sync_status_with(
            Some(&bundled_path),
            Some((&game_root, "standard")),
            false,
            "7.3.6",
        );
        assert_eq!(st_missing_clr.state, "needs_bepinex");
        assert!(!st_missing_clr.bepinex_installed);
        assert!(st_missing_clr.message.contains("coreclr.dll"));
        fs::write(game_root.join("dotnet").join("coreclr.dll"), b"MZclr").unwrap();

        // 5. Waiting for game close (outdated DLL while running)
        let target_dll = target_dll_path_for_game_root(&game_root);
        fs::create_dir_all(target_dll.parent().unwrap()).unwrap();
        fs::write(&target_dll, make_fake_bridge_dll("7.3.5", 0x55)).unwrap();
        let st_waiting = inspect_bridge_sync_status_with(
            Some(&bundled_path),
            Some((&game_root, "shortcut")),
            true,
            "7.3.6",
        );
        assert_eq!(st_waiting.state, "waiting_for_game_close");
        assert_eq!(st_waiting.installed_version, "7.3.5");
        assert!(st_waiting.needs_update);
        assert!(!st_waiting.can_auto_sync);

        // 6. Ahead (newer dev DLL must not be marked as needing update)
        fs::write(&target_dll, make_fake_bridge_dll("7.4.0", 0x77)).unwrap();
        let st_ahead = inspect_bridge_sync_status_with(
            Some(&bundled_path),
            Some((&game_root, "shortcut")),
            false,
            "7.3.6",
        );
        assert_eq!(st_ahead.state, "ahead");
        assert!(st_ahead.is_ahead);
        assert!(!st_ahead.needs_update);

        // 7. Synced (exact byte match)
        fs::write(&target_dll, &bundled_dll).unwrap();
        let st_synced = inspect_bridge_sync_status_with(
            Some(&bundled_path),
            Some((&game_root, "shortcut")),
            false,
            "7.3.6",
        );
        assert_eq!(st_synced.state, "synced");
        assert!(st_synced.is_up_to_date);
        assert!(!st_synced.needs_update);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn deploys_and_atomically_replaces_bridge_dll_with_backup() {
        let dir = temp_sync_dir("atomic");
        let bundled_path = dir.join("bundled").join(BRIDGE_DLL_NAME);
        fs::create_dir_all(bundled_path.parent().unwrap()).unwrap();
        let v736 = make_fake_bridge_dll("7.3.6", 0xCC);
        fs::write(&bundled_path, &v736).unwrap();

        let game_root = dir.join("FM27");
        install_fake_bepinex(&game_root);
        let target_dll = target_dll_path_for_game_root(&game_root);

        // Fresh install creates plugins/FM27StudioBridge folder, deploys DLL, and removes legacy root duplicate.
        let legacy_dup = game_root
            .join("BepInEx")
            .join("plugins")
            .join(BRIDGE_DLL_NAME);
        fs::create_dir_all(legacy_dup.parent().unwrap()).unwrap();
        fs::write(&legacy_dup, make_fake_bridge_dll("7.3.2", 0x11)).unwrap();

        deploy_bridge_dll_atomic(&bundled_path, &target_dll).expect("fresh deploy should succeed");
        assert_eq!(fs::read(&target_dll).unwrap(), v736);
        assert!(!legacy_dup.exists(), "legacy root duplicate DLL should be removed");

        // Overwrite with older version, then upgrade and verify backup + staging cleanup.
        let v735 = make_fake_bridge_dll("7.3.5", 0x33);
        fs::write(&target_dll, &v735).unwrap();
        deploy_bridge_dll_atomic(&bundled_path, &target_dll).expect("upgrade should succeed");
        assert_eq!(fs::read(&target_dll).unwrap(), v736);

        let backup_path = target_dll
            .parent()
            .unwrap()
            .join(format!("{BRIDGE_DLL_NAME}.prev.bak"));
        let staging_path = target_dll
            .parent()
            .unwrap()
            .join(format!("{BRIDGE_DLL_NAME}.staging"));
        assert_eq!(fs::read(&backup_path).unwrap(), v735);
        assert!(!staging_path.exists());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sync_hooks_respect_running_game_and_close_game_first() {
        let dir = temp_sync_dir("hooks");
        let bundled_path = dir.join("bundled").join(BRIDGE_DLL_NAME);
        fs::create_dir_all(bundled_path.parent().unwrap()).unwrap();
        let v736 = make_fake_bridge_dll("7.3.6", 0xDD);
        fs::write(&bundled_path, &v736).unwrap();

        let game_root = dir.join("FM27");
        install_fake_bepinex(&game_root);
        let target_dll = target_dll_path_for_game_root(&game_root);
        fs::create_dir_all(target_dll.parent().unwrap()).unwrap();
        let v735 = make_fake_bridge_dll("7.3.5", 0x22);
        fs::write(&target_dll, &v735).unwrap();

        // While FM27 is running and close_game_first is false -> waits without touching DLL.
        let waiting = sync_bridge_dll_with_hooks(
            Some(&bundled_path),
            Some((&game_root, "custom")),
            "7.3.6",
            false,
            false,
            false,
            |_| unreachable!("should not attempt close"),
            || true,
        )
        .expect("waiting result should succeed");
        assert!(waiting.waiting_for_game_close);
        assert!(!waiting.updated);
        assert_eq!(fs::read(&target_dll).unwrap(), v735);

        // When close_game_first is true -> closes game and upgrades DLL.
        let is_running = std::sync::atomic::AtomicBool::new(true);
        let updated = sync_bridge_dll_with_hooks(
            Some(&bundled_path),
            Some((&game_root, "custom")),
            "7.3.6",
            true,
            false,
            false,
            |_| {
                is_running.store(false, AtomicOrdering::SeqCst);
                Ok(true)
            },
            || is_running.load(AtomicOrdering::SeqCst),
        )
        .expect("sync after close should succeed");
        assert!(updated.ok);
        assert!(updated.updated);
        assert!(updated.closed_game);
        assert_eq!(updated.installed_version, "7.3.6");
        assert_eq!(fs::read(&target_dll).unwrap(), v736);

        // Running again is a no-op (already_up_to_date).
        let noop = sync_bridge_dll_with_hooks(
            Some(&bundled_path),
            Some((&game_root, "custom")),
            "7.3.6",
            false,
            false,
            false,
            |_| Ok(false),
            || false,
        )
        .expect("noop sync should succeed");
        assert!(noop.ok);
        assert!(noop.already_up_to_date);
        assert!(!noop.updated);

        let _ = fs::remove_dir_all(&dir);
    }

    fn build_test_zip(zip_path: &Path, entries: &[(&str, &[u8])]) {
        let file = File::create(zip_path).expect("create test zip");
        let mut writer = zip::ZipWriter::new(file);
        let opts = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        for (name, data) in entries {
            writer.start_file(*name, opts).expect("start zip entry");
            writer.write_all(data).expect("write zip entry");
        }
        writer.finish().expect("finish zip");
    }

    #[test]
    fn extracts_verified_bepinex_zip_and_rejects_hash_mismatch_or_zip_slip() {
        let dir = temp_sync_dir("bepinex_zip");
        let game_root = dir.join("FM27");
        fs::create_dir_all(&game_root).unwrap();

        let good_zip = dir.join("bepinex-good.zip");
        build_test_zip(
            &good_zip,
            &[
                ("winhttp.dll", b"MZdoorstop"),
                ("doorstop_config.ini", b"[General]\nenabled=true\n"),
                ("BepInEx/core/BepInEx.Unity.IL2CPP.dll", b"MZil2cpp"),
                ("dotnet/coreclr.dll", b"MZclr"),
            ],
        );
        let good_hash = compute_file_sha256_hex(&good_zip).unwrap();

        // 1. Rejects when fm.exe is missing.
        let err_no_exe = extract_bepinex_zip_safe(&good_zip, &game_root, &good_hash)
            .expect_err("must reject folder without fm.exe");
        assert!(err_no_exe.contains("fm.exe"));

        fs::write(game_root.join("fm.exe"), b"MZfm").unwrap();

        // 2. Rejects SHA-256 mismatch without extracting anything.
        let err_hash = extract_bepinex_zip_safe(&good_zip, &game_root, "0000deadbeef")
            .expect_err("must reject SHA-256 mismatch");
        assert!(err_hash.contains("SHA-256"));
        assert!(!is_bepinex_installed(&game_root));

        // 3. Rejects zip-slip traversal entry before writing anything.
        let evil_zip = dir.join("bepinex-evil.zip");
        build_test_zip(
            &evil_zip,
            &[
                ("winhttp.dll", b"MZdoorstop"),
                ("../escaped.dll", b"evil"),
            ],
        );
        let evil_hash = compute_file_sha256_hex(&evil_zip).unwrap();
        let err_slip = extract_bepinex_zip_safe(&evil_zip, &game_root, &evil_hash)
            .expect_err("must reject zip-slip traversal");
        assert!(err_slip.contains("không an toàn"));
        assert!(!dir.join("escaped.dll").exists());

        // 4. Succeeds on verified archive and installs BepInEx core + doorstop + coreclr.
        let count = extract_bepinex_zip_safe(&good_zip, &game_root, &good_hash)
            .expect("verified BepInEx archive should extract cleanly");
        assert_eq!(count, 4);
        assert!(is_bepinex_installed(&game_root));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn configures_bepinex_console_visibility_cleanly() {
        let dir = temp_sync_dir("bepinex_console_cfg");
        let game_root = dir.join("FM27");
        fs::create_dir_all(&game_root).unwrap();
        fs::write(game_root.join("fm.exe"), b"MZfm").unwrap();

        // 1. Creates new BepInEx.cfg with Enabled = false.
        configure_bepinex_console_visibility(&game_root, true)
            .expect("should create BepInEx.cfg");
        let cfg_path = bepinex_cfg_path_for_game_root(&game_root);
        let content1 = fs::read_to_string(&cfg_path).unwrap();
        assert!(content1.contains("[Logging.Console]"));
        assert!(content1.contains("Enabled = false"));

        // 2. Updates existing Enabled = false back to true while preserving other sections.
        fs::write(
            &cfg_path,
            "[Chainloader]\r\nHideManagerGameObject = false\r\n\r\n[Logging.Console]\r\nEnabled = true\r\nLogLevels = Fatal, Error\r\n",
        )
        .unwrap();
        configure_bepinex_console_visibility(&game_root, true)
            .expect("should toggle existing Enabled = true to false");
        let content2 = fs::read_to_string(&cfg_path).unwrap();
        assert!(content2.contains("HideManagerGameObject = false"));
        assert!(content2.contains("Enabled = false"));
        assert!(content2.contains("LogLevels = Fatal, Error"));
        assert!(!content2.contains("Enabled = true"));

        // 3. Re-enables console when hide_console = false.
        configure_bepinex_console_visibility(&game_root, false)
            .expect("should toggle Enabled back to true");
        let content3 = fs::read_to_string(&cfg_path).unwrap();
        assert!(content3.contains("Enabled = true"));
        assert!(!content3.contains("Enabled = false"));

        let _ = fs::remove_dir_all(&dir);
    }
}
