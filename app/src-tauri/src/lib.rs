mod bridge_http;
mod bridge_sync;
mod game_assets;
mod game_launcher;
mod storage;
mod win32;

pub use storage::{PresetEntry, PresetItem};

use std::sync::atomic::{AtomicBool, Ordering as AtomicOrdering};
use std::sync::Mutex;
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Manager};

static SPLASH_CLOSED: AtomicBool = AtomicBool::new(false);

const HUD_MIN_WIDTH: f64 = 340.0;
const HUD_MIN_HEIGHT: f64 = 260.0;
const HUD_WIDTH: f64 = 388.0;
const HUD_HEIGHT: f64 = 470.0;
const HUD_MARGIN: f64 = 20.0;
const NORMAL_MIN_WIDTH: f64 = 1060.0;
const NORMAL_MIN_HEIGHT: f64 = 700.0;
const NORMAL_FALLBACK_WIDTH: f64 = 1360.0;
const NORMAL_FALLBACK_HEIGHT: f64 = 860.0;
const MIN_VALID_SAVED_DIMENSION: f64 = 100.0;
const MIN_VALID_SAVED_COORD: i32 = -10_000;

#[derive(Debug, Clone, Copy, PartialEq)]
struct SavedWindowRect {
    width: f64,
    height: f64,
    position: Option<(i32, i32)>,
    was_maximized: bool,
}

#[derive(Debug, Clone, Copy, PartialEq)]
struct WorkAreaRect {
    x: i32,
    y: i32,
    width: u32,
    height: u32,
    scale_factor: f64,
}

static SAVED_HUD_RECT: Mutex<Option<SavedWindowRect>> = Mutex::new(None);

async fn run_blocking<T, F>(task_name: &'static str, f: F) -> Result<T, String>
where
    T: Send + 'static,
    F: FnOnce() -> Result<T, String> + Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| format!("{task_name} task join error: {e}"))?
}

#[tauri::command]
async fn bridge_request(
    method: String,
    path: String,
    body: Option<String>,
) -> Result<String, String> {
    run_blocking("Bridge", move || {
        bridge_http::bridge_request_sync(method, path, body)
    })
    .await
}

#[tauri::command]
fn get_bridge_telemetry() -> Result<String, String> {
    bridge_http::get_bridge_telemetry_json()
}

#[tauri::command]
fn get_platform() -> String {
    std::env::consts::OS.to_string()
}

#[tauri::command]
fn set_window_theme(window: tauri::WebviewWindow, dark: bool) -> Result<(), String> {
    let (r, g, b) = if dark {
        win32::DARK_BG_RGB
    } else {
        win32::LIGHT_BG_RGB
    };
    let color = tauri::window::Color(r, g, b, 255);
    let theme = if dark {
        tauri::Theme::Dark
    } else {
        tauri::Theme::Light
    };

    let mut errors = Vec::new();
    if let Err(e) = window.set_theme(Some(theme)) {
        eprintln!("[FM27 Studio] Failed to update window theme: {e}");
        errors.push(format!("Failed to update window theme: {e}"));
    }
    if let Err(e) = window.set_background_color(Some(color)) {
        eprintln!("[FM27 Studio] Failed to update window background color: {e}");
        errors.push(format!("Failed to update window background color: {e}"));
    }
    win32::apply_windows_borderless_dwm(&window, Some(dark));

    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors.join("; "))
    }
}

fn sanitize_scale_factor(scale_factor: f64) -> f64 {
    if scale_factor.is_finite() && scale_factor > 0.0 {
        scale_factor
    } else {
        1.0
    }
}

fn is_valid_saved_rect(rect: SavedWindowRect) -> bool {
    if !rect.width.is_finite()
        || !rect.height.is_finite()
        || rect.width < MIN_VALID_SAVED_DIMENSION
        || rect.height < MIN_VALID_SAVED_DIMENSION
    {
        return false;
    }
    if let Some((x, y)) = rect.position {
        if x <= MIN_VALID_SAVED_COORD || y <= MIN_VALID_SAVED_COORD {
            return false;
        }
    }
    true
}

fn build_saved_window_rect(
    was_maximized: bool,
    logical_inner_size: Option<(f64, f64)>,
    physical_outer_position: Option<(i32, i32)>,
) -> Option<SavedWindowRect> {
    if was_maximized {
        return Some(SavedWindowRect {
            width: NORMAL_FALLBACK_WIDTH,
            height: NORMAL_FALLBACK_HEIGHT,
            position: None,
            was_maximized: true,
        });
    }

    let (width, height) = logical_inner_size?;
    let rect = SavedWindowRect {
        width,
        height,
        position: physical_outer_position,
        was_maximized: false,
    };
    is_valid_saved_rect(rect).then_some(rect)
}

fn capture_saved_hud_rect(slot: &mut Option<SavedWindowRect>, rect: SavedWindowRect) -> bool {
    if slot.is_none() && is_valid_saved_rect(rect) {
        *slot = Some(rect);
        true
    } else {
        false
    }
}

fn restore_dimensions_from_saved(
    saved: Option<SavedWindowRect>,
) -> (f64, f64, Option<(i32, i32)>, bool) {
    match saved {
        Some(rect) if is_valid_saved_rect(rect) => {
            let width = rect.width.max(NORMAL_MIN_WIDTH);
            let height = rect.height.max(NORMAL_MIN_HEIGHT);
            (width, height, rect.position, rect.was_maximized)
        }
        _ => (NORMAL_FALLBACK_WIDTH, NORMAL_FALLBACK_HEIGHT, None, false),
    }
}

fn monitor_to_work_area(monitor: &tauri::Monitor, fallback_scale: f64) -> WorkAreaRect {
    let wa = monitor.work_area();
    let (area_pos, area_size) = if wa.size.width > 0 && wa.size.height > 0 {
        (wa.position, wa.size)
    } else {
        (*monitor.position(), *monitor.size())
    };
    let ms = monitor.scale_factor();
    let monitor_scale = if ms.is_finite() && ms > 0.0 {
        ms
    } else {
        sanitize_scale_factor(fallback_scale)
    };
    WorkAreaRect {
        x: area_pos.x,
        y: area_pos.y,
        width: area_size.width,
        height: area_size.height,
        scale_factor: monitor_scale,
    }
}

fn compute_centered_position(
    work_area: WorkAreaRect,
    logical_width: f64,
    logical_height: f64,
) -> (i32, i32) {
    let scale = sanitize_scale_factor(work_area.scale_factor);
    let win_w = if logical_width.is_finite() {
        (logical_width.max(0.0) * scale).round() as i64
    } else {
        0
    };
    let win_h = if logical_height.is_finite() {
        (logical_height.max(0.0) * scale).round() as i64
    } else {
        0
    };

    let min_x = i64::from(work_area.x);
    let min_y = i64::from(work_area.y);
    let avail_w = i64::from(work_area.width);
    let avail_h = i64::from(work_area.height);

    let offset_x = ((avail_w - win_w) / 2).max(0);
    let offset_y = ((avail_h - win_h) / 2).max(0);

    let x = min_x.saturating_add(offset_x);
    let y = min_y.saturating_add(offset_y);

    (
        x.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32,
        y.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32,
    )
}

fn is_position_visible_on_any_monitor(
    pos: (i32, i32),
    logical_width: f64,
    logical_height: f64,
    monitors: &[WorkAreaRect],
) -> bool {
    let win_left = i64::from(pos.0);
    let win_top = i64::from(pos.1);
    monitors.iter().any(|wa| {
        let scale = sanitize_scale_factor(wa.scale_factor);
        let win_w = if logical_width.is_finite() {
            (logical_width.max(NORMAL_MIN_WIDTH) * scale).round() as i64
        } else {
            (NORMAL_FALLBACK_WIDTH * scale).round() as i64
        };
        let win_h = if logical_height.is_finite() {
            (logical_height.max(NORMAL_MIN_HEIGHT) * scale).round() as i64
        } else {
            (NORMAL_FALLBACK_HEIGHT * scale).round() as i64
        };
        let win_right = win_left.saturating_add(win_w);
        let win_bottom = win_top.saturating_add(win_h);

        let mon_left = i64::from(wa.x);
        let mon_top = i64::from(wa.y);
        let mon_w = i64::from(wa.width);
        let mon_h = i64::from(wa.height);
        let mon_right = mon_left.saturating_add(mon_w);
        let mon_bottom = mon_top.saturating_add(mon_h);

        let overlap_w = win_right.min(mon_right) - win_left.max(mon_left);
        let overlap_h = win_bottom.min(mon_bottom) - win_top.max(mon_top);
        let min_visible_w = (win_w / 4)
            .max((160.0 * scale).round() as i64)
            .min(mon_w.max(1));
        let min_visible_h = (win_h / 4)
            .max((80.0 * scale).round() as i64)
            .min(mon_h.max(1));
        let top_tolerance = (48.0 * scale).round() as i64;
        let min_titlebar_h = (40.0 * scale).round() as i64;

        overlap_w >= min_visible_w
            && overlap_h >= min_visible_h
            && win_top >= mon_top.saturating_sub(top_tolerance)
            && win_top <= mon_bottom.saturating_sub(min_titlebar_h)
    })
}

fn resolve_restore_position(
    saved_pos: Option<(i32, i32)>,
    logical_width: f64,
    logical_height: f64,
    available_work_areas: &[WorkAreaRect],
    fallback_work_area: Option<WorkAreaRect>,
) -> Option<(i32, i32)> {
    if let Some(pos) = saved_pos {
        if available_work_areas.is_empty()
            || is_position_visible_on_any_monitor(
                pos,
                logical_width,
                logical_height,
                available_work_areas,
            )
        {
            return Some(pos);
        }
    }
    fallback_work_area.map(|wa| compute_centered_position(wa, logical_width, logical_height))
}

fn compute_hud_position(
    work_area: WorkAreaRect,
    hud_logical_width: f64,
    hud_logical_height: f64,
    margin_logical: f64,
) -> (i32, i32) {
    let scale = sanitize_scale_factor(work_area.scale_factor);
    let hud_w = if hud_logical_width.is_finite() {
        (hud_logical_width.max(0.0) * scale).round() as i64
    } else {
        0
    };
    let hud_h = if hud_logical_height.is_finite() {
        (hud_logical_height.max(0.0) * scale).round() as i64
    } else {
        0
    };
    let margin = if margin_logical.is_finite() {
        (margin_logical.max(0.0) * scale).round() as i64
    } else {
        0
    };

    let min_x = i64::from(work_area.x);
    let min_y = i64::from(work_area.y);
    let avail_w = i64::from(work_area.width);
    let avail_h = i64::from(work_area.height);

    let max_x = min_x + (avail_w - hud_w).max(0);
    let max_y = min_y + (avail_h - hud_h).max(0);

    let desired_x = min_x + avail_w - hud_w - margin;
    let desired_y = min_y + margin;

    let clamped_x = desired_x.clamp(min_x, max_x);
    let clamped_y = desired_y.clamp(min_y, max_y);

    (
        clamped_x.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32,
        clamped_y.clamp(i64::from(i32::MIN), i64::from(i32::MAX)) as i32,
    )
}

#[tauri::command]
fn set_hud_window_mode(
    window: tauri::WebviewWindow,
    enabled: bool,
    restore_always_on_top: Option<bool>,
    custom_width: Option<f64>,
    custom_height: Option<f64>,
) -> Result<(), String> {
    let mut errors = Vec::new();
    let target_w = custom_width
        .filter(|v| v.is_finite() && *v > 0.0)
        .map(|v| v.clamp(320.0, 900.0))
        .unwrap_or(HUD_WIDTH);
    let target_h = custom_height
        .filter(|v| v.is_finite() && *v > 0.0)
        .map(|v| v.clamp(140.0, 900.0))
        .unwrap_or(HUD_HEIGHT);
    let target_min_w = HUD_MIN_WIDTH.min(target_w);
    let target_min_h = HUD_MIN_HEIGHT.min(target_h);

    if enabled {
        if window.is_minimized().unwrap_or(false) {
            let _ = window.unminimize();
        }

        let scale_factor = sanitize_scale_factor(window.scale_factor().unwrap_or(1.0));
        let was_maximized = window.is_maximized().unwrap_or(false);

        let needs_capture = SAVED_HUD_RECT
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .is_none();
        if needs_capture {
            let rect = if was_maximized {
                build_saved_window_rect(true, None, None)
            } else {
                let logical_inner_size = window.inner_size().ok().map(|s| {
                    let logical = s.to_logical::<f64>(scale_factor);
                    (logical.width, logical.height)
                });
                let physical_outer_pos = window.outer_position().ok().map(|p| (p.x, p.y));
                build_saved_window_rect(false, logical_inner_size, physical_outer_pos)
            };
            if let Some(rect) = rect {
                let mut saved_guard = SAVED_HUD_RECT.lock().unwrap_or_else(|e| e.into_inner());
                capture_saved_hud_rect(&mut saved_guard, rect);
            }
        }

        if was_maximized {
            let _ = window.unmaximize();
        }

        if let Err(e) = window.set_min_size(Some(tauri::LogicalSize::new(
            target_min_w,
            target_min_h,
        ))) {
            eprintln!("[FM27 Studio] Failed to update HUD min window size: {e}");
            errors.push(format!("Failed to update HUD min window size: {e}"));
        }

        if let Err(e) = window.set_size(tauri::LogicalSize::new(target_w, target_h)) {
            eprintln!("[FM27 Studio] Failed to resize window for HUD mode: {e}");
            errors.push(format!("Failed to resize window for HUD mode: {e}"));
        }

        let monitor = window
            .current_monitor()
            .ok()
            .flatten()
            .or_else(|| window.primary_monitor().ok().flatten());
        if let Some(monitor) = monitor {
            let work_area = monitor_to_work_area(&monitor, scale_factor);
            let (hud_x, hud_y) =
                compute_hud_position(work_area, target_w, target_h, HUD_MARGIN);
            if let Err(e) = window.set_position(tauri::PhysicalPosition::new(hud_x, hud_y)) {
                eprintln!("[FM27 Studio] Failed to position HUD window: {e}");
                errors.push(format!("Failed to position HUD window: {e}"));
            }
        }

        let _ = window.set_always_on_top(true);
    } else {
        if window.is_minimized().unwrap_or(false) {
            let _ = window.unminimize();
        }

        let saved = {
            let mut saved_guard = SAVED_HUD_RECT.lock().unwrap_or_else(|e| e.into_inner());
            saved_guard.take()
        };
        let (restore_w, restore_h, saved_pos, was_maximized) =
            restore_dimensions_from_saved(saved);

        if !was_maximized && window.is_maximized().unwrap_or(false) {
            let _ = window.unmaximize();
        }

        let scale_factor = sanitize_scale_factor(window.scale_factor().unwrap_or(1.0));
        let available_work_areas: Vec<WorkAreaRect> = window
            .available_monitors()
            .ok()
            .map(|monitors| {
                monitors
                    .iter()
                    .map(|m| monitor_to_work_area(m, scale_factor))
                    .collect()
            })
            .unwrap_or_default();
        let fallback_work_area = window
            .current_monitor()
            .ok()
            .flatten()
            .or_else(|| window.primary_monitor().ok().flatten())
            .map(|m| monitor_to_work_area(&m, scale_factor));

        let restore_pos = resolve_restore_position(
            saved_pos,
            restore_w,
            restore_h,
            &available_work_areas,
            fallback_work_area,
        );

        if let Some((x, y)) = restore_pos {
            if let Err(e) = window.set_position(tauri::PhysicalPosition::new(x, y)) {
                eprintln!("[FM27 Studio] Failed to restore window position: {e}");
                errors.push(format!("Failed to restore window position: {e}"));
            }
        }

        if let Err(e) = window.set_size(tauri::LogicalSize::new(restore_w, restore_h)) {
            eprintln!("[FM27 Studio] Failed to restore window size: {e}");
            errors.push(format!("Failed to restore window size: {e}"));
        }

        if restore_pos.is_none() {
            let _ = window.center();
        }

        if let Err(e) = window.set_min_size(Some(tauri::LogicalSize::new(
            NORMAL_MIN_WIDTH,
            NORMAL_MIN_HEIGHT,
        ))) {
            eprintln!("[FM27 Studio] Failed to restore min window size: {e}");
            errors.push(format!("Failed to restore min window size: {e}"));
        }

        let _ = window.set_always_on_top(restore_always_on_top.unwrap_or(false));

        if was_maximized {
            let _ = window.maximize();
        }
    }

    win32::apply_windows_borderless_dwm(&window, None);

    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors.join("; "))
    }
}

#[tauri::command]
async fn get_storage_health(app: AppHandle) -> Result<String, String> {
    run_blocking("Storage health", move || {
        storage::get_storage_health_json(&app)
    })
    .await
}

#[tauri::command]
async fn export_json_file(
    app: AppHandle,
    filename: String,
    content: String,
) -> Result<String, String> {
    run_blocking("Export JSON", move || {
        storage::export_json_file_sync(&app, &filename, &content)
    })
    .await
}

#[tauri::command]
async fn load_presets(app: AppHandle) -> Result<Vec<PresetItem>, String> {
    run_blocking("Load presets", move || storage::load_presets_sync(&app)).await
}

#[tauri::command]
async fn save_preset(app: AppHandle, preset: PresetItem) -> Result<Vec<PresetItem>, String> {
    run_blocking("Save preset", move || {
        storage::save_preset_sync(&app, preset)
    })
    .await
}

#[tauri::command]
async fn delete_preset(app: AppHandle, id: String) -> Result<Vec<PresetItem>, String> {
    run_blocking("Delete preset", move || {
        storage::delete_preset_sync(&app, &id)
    })
    .await
}

#[tauri::command]
async fn load_vault(app: AppHandle) -> Result<String, String> {
    run_blocking("Load vault", move || {
        storage::load_json_store(&app, "vault.json", "[]")
    })
    .await
}

#[tauri::command]
async fn save_vault(app: AppHandle, json: String) -> Result<(), String> {
    run_blocking("Save vault", move || {
        storage::save_json_store(&app, "vault.json", &json, "[]")
    })
    .await
}

#[tauri::command]
async fn load_action_log(app: AppHandle) -> Result<String, String> {
    run_blocking("Load action log", move || {
        storage::load_json_store(&app, "action_log.json", "[]")
    })
    .await
}

#[tauri::command]
async fn save_action_log(app: AppHandle, json: String) -> Result<(), String> {
    run_blocking("Save action log", move || {
        storage::save_json_store(&app, "action_log.json", &json, "[]")
    })
    .await
}

#[tauri::command]
async fn load_freezes(app: AppHandle) -> Result<String, String> {
    run_blocking("Load freezes", move || {
        storage::load_json_store(&app, "freezes.json", "[]")
    })
    .await
}

#[tauri::command]
async fn save_freezes(app: AppHandle, json: String) -> Result<(), String> {
    run_blocking("Save freezes", move || {
        storage::save_json_store(&app, "freezes.json", &json, "[]")
    })
    .await
}

#[tauri::command]
async fn load_settings(app: AppHandle) -> Result<String, String> {
    run_blocking("Load settings", move || {
        storage::load_json_store(&app, "settings.json", "{}")
    })
    .await
}

#[tauri::command]
async fn save_settings(app: AppHandle, json: String) -> Result<(), String> {
    run_blocking("Save settings", move || {
        storage::save_json_store(&app, "settings.json", &json, "{}")
    })
    .await
}

#[tauri::command]
async fn load_dev_snapshots(app: AppHandle) -> Result<String, String> {
    run_blocking("Load dev snapshots", move || {
        storage::load_json_store(
            &app,
            storage::DEV_SNAPSHOTS_FILE,
            storage::DEV_SNAPSHOTS_DEFAULT,
        )
    })
    .await
}

#[tauri::command]
async fn save_dev_snapshots(app: AppHandle, json: String) -> Result<(), String> {
    run_blocking("Save dev snapshots", move || {
        storage::save_json_store(
            &app,
            storage::DEV_SNAPSHOTS_FILE,
            &json,
            storage::DEV_SNAPSHOTS_DEFAULT,
        )
    })
    .await
}

fn resolve_allowed_studio_store(store_name: &str) -> Result<(&'static str, &'static str), String> {
    match store_name.trim() {
        "chronicle.json" => Ok(("chronicle.json", "{}")),
        "scout_filters.json" => Ok(("scout_filters.json", "[]")),
        "role_weights.json" => Ok(("role_weights.json", "[]")),
        "alerts.json" => Ok(("alerts.json", "{}")),
        "scenario.json" => Ok(("scenario.json", "{}")),
        "autosim.json" => Ok(("autosim.json", "{}")),
        other => Err(format!("Unsupported studio store: {other}")),
    }
}

#[tauri::command]
async fn load_studio_store(app: AppHandle, store_name: String) -> Result<String, String> {
    let (file_name, default_json) = resolve_allowed_studio_store(&store_name)?;
    run_blocking("Load studio store", move || {
        storage::load_json_store(&app, file_name, default_json)
    })
    .await
}

#[tauri::command]
async fn save_studio_store(
    app: AppHandle,
    store_name: String,
    json: String,
) -> Result<(), String> {
    let (file_name, default_json) = resolve_allowed_studio_store(&store_name)?;
    run_blocking("Save studio store", move || {
        storage::save_json_store(&app, file_name, &json, default_json)
    })
    .await
}

#[tauri::command]
async fn get_asset_status() -> Result<game_assets::AssetStatus, String> {
    run_blocking("get_asset_status", || Ok(game_assets::get_asset_status())).await
}

#[tauri::command]
async fn set_asset_paths(
    app: AppHandle,
    addr_data_root: String,
    graphics_root: String,
) -> Result<game_assets::AssetStatus, String> {
    run_blocking("Set asset paths", move || {
        let config =
            game_assets::validate_and_normalize_asset_paths(&addr_data_root, &graphics_root)?;
        storage::save_asset_path_config(&app, &config)?;
        game_assets::set_path_config(config);
        Ok(game_assets::rescan_assets())
    })
    .await
}

#[tauri::command]
async fn rescan_game_assets(app: AppHandle) -> Result<game_assets::AssetStatus, String> {
    run_blocking("Rescan game assets", move || {
        if let Some(cfg) = storage::load_existing_asset_path_config(&app) {
            game_assets::set_path_config(cfg);
        }
        Ok(game_assets::rescan_assets())
    })
    .await
}

#[tauri::command]
async fn pick_folder_dialog(
    title: Option<String>,
    initial_dir: Option<String>,
) -> Result<Option<String>, String> {
    run_blocking("Pick folder dialog", move || {
        win32::pick_folder_dialog_sync(title, initial_dir)
    })
    .await
}

#[tauri::command]
async fn get_game_launch_status() -> Result<game_launcher::GameLaunchStatus, String> {
    run_blocking("Get game launch status", || {
        Ok(game_launcher::get_game_launch_status())
    })
    .await
}

#[tauri::command]
async fn set_game_launch_config(
    app: AppHandle,
    exe_path: String,
    launch_args: String,
) -> Result<game_launcher::GameLaunchStatus, String> {
    run_blocking("Set game launch config", move || {
        let cfg = game_launcher::validate_and_normalize_launch_config(&exe_path, &launch_args)?;
        storage::save_game_launch_config(&app, &cfg)?;
        game_launcher::set_launch_config(cfg);
        Ok(game_launcher::get_game_launch_status())
    })
    .await
}

#[tauri::command]
async fn launch_fm27_game() -> Result<game_launcher::LaunchGameResult, String> {
    run_blocking("Launch FM27 game", game_launcher::launch_fm27_game_sync).await
}

#[tauri::command]
async fn close_fm27_game(force: Option<bool>) -> Result<game_launcher::CloseGameResult, String> {
    run_blocking("Close FM27 game", move || {
        game_launcher::close_fm27_game_sync(force.unwrap_or(false))
    })
    .await
}

#[tauri::command]
async fn get_bridge_sync_status(app: AppHandle) -> Result<bridge_sync::BridgeSyncStatus, String> {
    run_blocking("Get bridge sync status", move || {
        Ok(bridge_sync::get_bridge_sync_status(&app))
    })
    .await
}

#[tauri::command]
async fn sync_bridge_dll(
    app: AppHandle,
    close_game_first: Option<bool>,
    force_close: Option<bool>,
    force_downgrade: Option<bool>,
) -> Result<bridge_sync::BridgeSyncResult, String> {
    run_blocking("Sync bridge DLL", move || {
        bridge_sync::sync_bridge_dll_sync(
            &app,
            close_game_first.unwrap_or(false),
            force_close.unwrap_or(false),
            force_downgrade.unwrap_or(false),
        )
    })
    .await
}

#[tauri::command]
async fn install_bepinex_and_bridge(
    app: AppHandle,
    hide_console: Option<bool>,
) -> Result<bridge_sync::InstallBepInExResult, String> {
    bridge_sync::install_bepinex_and_bridge_async(app, hide_console).await
}

#[tauri::command]
async fn set_bepinex_console_hidden(hide: bool) -> Result<bool, String> {
    run_blocking("Set BepInEx console hidden", move || {
        bridge_sync::set_bepinex_console_hidden_sync(hide)
    })
    .await
}

fn reveal_main_and_close_splash(app: &AppHandle) {
    if SPLASH_CLOSED.swap(true, AtomicOrdering::SeqCst) {
        return;
    }
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.show();
        let _ = main_win.unminimize();
        let _ = main_win.set_focus();
    }
    if let Some(splash_win) = app.get_webview_window("splash") {
        let _ = splash_win.close();
    }
}

#[tauri::command]
fn update_splash_state(
    app: AppHandle,
    message: Option<String>,
    percent: Option<u8>,
    checks: Option<Vec<String>>,
    check_labels: Option<Vec<String>>,
    dark: Option<bool>,
) {
    let Some(splash_win) = app.get_webview_window("splash") else {
        return;
    };
    if let Some(is_dark) = dark {
        let (r, g, b) = if is_dark {
            win32::DARK_BG_RGB
        } else {
            win32::LIGHT_BG_RGB
        };
        let _ = splash_win.set_background_color(Some(tauri::window::Color(r, g, b, 255)));
        let _ = splash_win.set_theme(Some(if is_dark {
            tauri::Theme::Dark
        } else {
            tauri::Theme::Light
        }));
        win32::apply_windows_borderless_dwm(&splash_win, Some(is_dark));
    }
    let payload = serde_json::json!({
        "version": env!("CARGO_PKG_VERSION"),
        "message": message,
        "percent": percent,
        "checks": checks,
        "checkLabels": check_labels,
        "dark": dark,
    });
    let js = format!(
        "window.__fm27SplashUpdate && window.__fm27SplashUpdate({});",
        payload
    );
    let _ = splash_win.eval(&js);
}

#[tauri::command]
fn finish_splash(app: AppHandle) {
    reveal_main_and_close_splash(&app);
}

pub fn run_headless_asset_server() {
    game_assets::serve_local_image_server_blocking();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let Some(single_instance_guard) = win32::SingleInstanceGuard::try_acquire() else {
        return;
    };

    let builder = tauri::Builder::default();
    #[cfg(windows)]
    let builder = builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_opener::init());

    builder
        .register_asynchronous_uri_scheme_protocol("fmimg", |_ctx, request, responder| {
            let uri_path = request.uri().path().to_string();
            let uri_query = request.uri().query().unwrap_or("").to_string();
            thread::spawn(move || {
                if uri_path == "/status" || uri_path == "/api/image/status" {
                    let body = serde_json::to_vec(&game_assets::get_asset_status())
                        .unwrap_or_else(|_| b"{}".to_vec());
                    if let Ok(resp) = tauri::http::Response::builder()
                        .status(200)
                        .header("Content-Type", "application/json; charset=utf-8")
                        .header("Access-Control-Allow-Origin", "*")
                        .body(body)
                    {
                        responder.respond(resp);
                        return;
                    }
                }

                let qs = game_assets::parse_query_params(&uri_query);
                let kind = qs.get("kind").map(|s| s.as_str()).unwrap_or("person");
                let uid = qs
                    .get("uid")
                    .and_then(|s| s.parse::<u64>().ok())
                    .unwrap_or(0);
                let name = qs.get("name").map(|s| s.as_str()).unwrap_or("");

                if let Some((bytes, mime)) = game_assets::resolve_image(kind, uid, name) {
                    if let Ok(resp) = tauri::http::Response::builder()
                        .status(200)
                        .header("Content-Type", mime)
                        .header("Cache-Control", "public, max-age=86400")
                        .header("Access-Control-Allow-Origin", "*")
                        .body(bytes)
                    {
                        responder.respond(resp);
                        return;
                    }
                }

                let not_found = tauri::http::Response::builder()
                    .status(404)
                    .header("Content-Type", "application/json")
                    .header("Cache-Control", "public, max-age=60")
                    .header("Access-Control-Allow-Origin", "*")
                    .body(b"{\"ok\":false,\"error\":\"Not found\"}".to_vec())
                    .expect("build 404 response");
                responder.respond(not_found);
            });
        })
        .setup(|app| {
            let initial_asset_config = storage::load_asset_path_config_or_default(app.handle());
            game_assets::set_path_config(initial_asset_config);
            let initial_launch_config = storage::load_game_launch_config_or_default(app.handle());
            game_launcher::set_launch_config(initial_launch_config);
            game_assets::warm_index_background();
            game_assets::start_local_image_server();
            let saved_dark = storage::load_json_store(app.handle(), "settings.json", "{}")
                .ok()
                .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
                .and_then(|v| v.get("dark").and_then(|d| d.as_bool()))
                .unwrap_or(true);
            let (bg_r, bg_g, bg_b) = if saved_dark {
                win32::DARK_BG_RGB
            } else {
                win32::LIGHT_BG_RGB
            };
            let initial_bg = tauri::window::Color(bg_r, bg_g, bg_b, 255);
            let initial_theme = if saved_dark {
                tauri::Theme::Dark
            } else {
                tauri::Theme::Light
            };

            if let Some(splash_win) = app.get_webview_window("splash") {
                let _ = splash_win.set_theme(Some(initial_theme));
                let _ = splash_win.set_background_color(Some(initial_bg));
                win32::apply_windows_borderless_dwm(&splash_win, Some(saved_dark));
                let init_payload = serde_json::json!({
                    "version": env!("CARGO_PKG_VERSION"),
                    "dark": saved_dark,
                });
                let _ = splash_win.eval(&format!(
                    "window.__fm27SplashUpdate && window.__fm27SplashUpdate({});",
                    init_payload
                ));
            }
            #[cfg(target_os = "macos")]
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_decorations(true);
                let _ = win.set_title_bar_style(tauri::TitleBarStyle::Overlay);
                let _ = win.set_title("");
            }
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_theme(Some(initial_theme));
                let _ = win.set_background_color(Some(initial_bg));
                win32::apply_windows_borderless_dwm(&win, Some(saved_dark));
            }

            // Failsafe watchdog: guarantee main window becomes visible even if frontend fails early
            let watchdog_handle = app.handle().clone();
            thread::spawn(move || {
                thread::sleep(Duration::from_secs(10));
                reveal_main_and_close_splash(&watchdog_handle);
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            bridge_request,
            get_bridge_telemetry,
            get_storage_health,
            get_asset_status,
            set_asset_paths,
            rescan_game_assets,
            pick_folder_dialog,
            get_game_launch_status,
            set_game_launch_config,
            launch_fm27_game,
            close_fm27_game,
            get_bridge_sync_status,
            sync_bridge_dll,
            install_bepinex_and_bridge,
            set_bepinex_console_hidden,
            update_splash_state,
            finish_splash,
            get_platform,
            set_window_theme,
            set_hud_window_mode,
            export_json_file,
            load_presets,
            save_preset,
            delete_preset,
            load_vault,
            save_vault,
            load_action_log,
            save_action_log,
            load_freezes,
            save_freezes,
            load_settings,
            save_settings,
            load_dev_snapshots,
            save_dev_snapshots,
            load_studio_store,
            save_studio_store
        ])
        .run(tauri::generate_context!())
        .expect("error while running FM27 Studio");

    drop(single_instance_guard);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::PathBuf;
    use std::sync::atomic::{AtomicU64, Ordering};

    static LIB_TEST_COUNTER: AtomicU64 = AtomicU64::new(0);

    fn temp_test_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "fm27_studio_lib_test_{tag}_{}_{}",
            std::process::id(),
            LIB_TEST_COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).expect("create test dir");
        dir
    }

    #[test]
    fn hud_monitor_clamping_and_saved_rect_restore() {
        // 1. Standard 1080p monitor with bottom taskbar (work area 1920x1040 @ 1.0x).
        let (x, y) = compute_hud_position(
            WorkAreaRect {
                x: 0,
                y: 0,
                width: 1920,
                height: 1040,
                scale_factor: 1.0,
            },
            HUD_WIDTH,
            HUD_HEIGHT,
            HUD_MARGIN,
        );
        assert_eq!((x, y), (1512, 20));
        assert!(x >= 0 && x + HUD_WIDTH as i32 <= 1920);
        assert!(y >= 0 && y + HUD_HEIGHT as i32 <= 1040);

        // 2. HiDPI 4K monitor @ 1.5x scale (work area 3840x2080).
        let (x_4k, y_4k) = compute_hud_position(
            WorkAreaRect {
                x: 0,
                y: 0,
                width: 3840,
                height: 2080,
                scale_factor: 1.5,
            },
            HUD_WIDTH,
            HUD_HEIGHT,
            HUD_MARGIN,
        );
        // 388 * 1.5 = 582, 20 * 1.5 = 30 -> x = 3840 - 582 - 30 = 3228, y = 30
        assert_eq!((x_4k, y_4k), (3228, 30));

        // 3. Secondary monitor to the left of primary with negative X and top taskbar (Y = 40).
        let (x_left, y_left) = compute_hud_position(
            WorkAreaRect {
                x: -1920,
                y: 40,
                width: 1920,
                height: 1040,
                scale_factor: 1.0,
            },
            HUD_WIDTH,
            HUD_HEIGHT,
            HUD_MARGIN,
        );
        assert_eq!((x_left, y_left), (-408, 60));

        // 4. Tight vertical work area where HUD + margin would exceed bottom edge (480px tall).
        let (x_tight, y_tight) = compute_hud_position(
            WorkAreaRect {
                x: 100,
                y: 50,
                width: 800,
                height: 480,
                scale_factor: 1.0,
            },
            HUD_WIDTH,
            HUD_HEIGHT,
            HUD_MARGIN,
        );
        // Right edge: 100 + 800 - 388 - 20 = 492; vertical clamped to 50 + (480 - 470) = 60.
        assert_eq!((x_tight, y_tight), (492, 60));

        // 5. Tiny screen smaller than HUD must pin cleanly to work area origin without overflow.
        let (x_tiny, y_tiny) = compute_hud_position(
            WorkAreaRect {
                x: 2560,
                y: 120,
                width: 300,
                height: 300,
                scale_factor: 1.0,
            },
            HUD_WIDTH,
            HUD_HEIGHT,
            HUD_MARGIN,
        );
        assert_eq!((x_tiny, y_tiny), (2560, 120));

        // 6. Invalid scale factor (0.0 / NaN) safely falls back to 1.0.
        assert_eq!(sanitize_scale_factor(0.0), 1.0);
        assert_eq!(sanitize_scale_factor(-2.0), 1.0);
        assert_eq!(sanitize_scale_factor(f64::NAN), 1.0);
        assert_eq!(sanitize_scale_factor(1.25), 1.25);

        // 7. Repeated capture must NOT overwrite previously saved full-window geometry.
        let mut slot: Option<SavedWindowRect> = None;
        let full_rect = SavedWindowRect {
            width: 1440.0,
            height: 900.0,
            position: Some((120, 80)),
            was_maximized: false,
        };
        let hud_rect = SavedWindowRect {
            width: HUD_WIDTH,
            height: HUD_HEIGHT,
            position: Some((1512, 20)),
            was_maximized: false,
        };
        assert!(capture_saved_hud_rect(&mut slot, full_rect));
        assert!(!capture_saved_hud_rect(&mut slot, hud_rect));
        assert_eq!(slot, Some(full_rect));

        // 8. Restoring from saved rect preserves exact PhysicalPosition, clamps min size (1060x700),
        //    and handles None fallback cleanly.
        assert_eq!(NORMAL_MIN_WIDTH, 1060.0);
        assert_eq!(NORMAL_MIN_HEIGHT, 700.0);

        let (rw, rh, rpos, rmax) = restore_dimensions_from_saved(slot.take());
        assert_eq!((rw, rh, rpos, rmax), (1440.0, 900.0, Some((120, 80)), false));
        assert!(slot.is_none());

        let (small_w, small_h, small_pos, small_max) =
            restore_dimensions_from_saved(Some(SavedWindowRect {
                width: 500.0,
                height: 680.0,
                position: Some((50, 60)),
                was_maximized: false,
            }));
        assert_eq!(
            (small_w, small_h, small_pos, small_max),
            (1060.0, 700.0, Some((50, 60)), false)
        );

        let (fb_w, fb_h, fb_pos, fb_max) = restore_dimensions_from_saved(None);
        assert_eq!(
            (fb_w, fb_h, fb_pos, fb_max),
            (NORMAL_FALLBACK_WIDTH, NORMAL_FALLBACK_HEIGHT, None, false)
        );
    }

    #[test]
    fn hud_saved_rect_validation_rejects_minimized_and_preserves_multimonitor() {
        // 1. Reject Win32 minimized (-32000, -32000) and boundary <= -10000 coordinates.
        let win32_minimized = SavedWindowRect {
            width: 160.0,
            height: 28.0,
            position: Some((-32000, -32000)),
            was_maximized: false,
        };
        assert!(!is_valid_saved_rect(win32_minimized));

        let offscreen_minimized_pos = SavedWindowRect {
            width: 1380.0,
            height: 880.0,
            position: Some((-32000, -32000)),
            was_maximized: false,
        };
        assert!(!is_valid_saved_rect(offscreen_minimized_pos));

        let boundary_x = SavedWindowRect {
            width: 1380.0,
            height: 880.0,
            position: Some((-10000, 100)),
            was_maximized: false,
        };
        assert!(!is_valid_saved_rect(boundary_x));

        let boundary_y = SavedWindowRect {
            width: 1380.0,
            height: 880.0,
            position: Some((100, -10000)),
            was_maximized: false,
        };
        assert!(!is_valid_saved_rect(boundary_y));

        // 2. Reject tiny (< 100x100) and non-finite window sizes even at normal coordinates.
        let tiny_minimized_bar = SavedWindowRect {
            width: 160.0,
            height: 28.0,
            position: Some((120, 80)),
            was_maximized: false,
        };
        assert!(!is_valid_saved_rect(tiny_minimized_bar));

        assert!(!is_valid_saved_rect(SavedWindowRect {
            width: 99.5,
            height: 700.0,
            position: Some((100, 100)),
            was_maximized: false,
        }));
        assert!(!is_valid_saved_rect(SavedWindowRect {
            width: f64::NAN,
            height: 800.0,
            position: Some((100, 100)),
            was_maximized: false,
        }));
        assert!(!is_valid_saved_rect(SavedWindowRect {
            width: 1200.0,
            height: f64::INFINITY,
            position: Some((100, 100)),
            was_maximized: false,
        }));

        // 3. capture_saved_hud_rect & build_saved_window_rect must NEVER capture minimized/corrupt bounds.
        let mut slot: Option<SavedWindowRect> = None;
        assert!(!capture_saved_hud_rect(&mut slot, win32_minimized));
        assert!(!capture_saved_hud_rect(&mut slot, tiny_minimized_bar));
        assert!(slot.is_none());
        assert_eq!(
            build_saved_window_rect(false, Some((160.0, 28.0)), Some((-32000, -32000))),
            None
        );

        // 4. Negative multi-monitor PhysicalPosition (e.g., left secondary monitor at -1920, 40)
        //    is valid and restored to the exact pixel without DPI conversion drift.
        let left_monitor_rect =
            build_saved_window_rect(false, Some((1380.0, 880.0)), Some((-1920, 40)))
                .expect("left secondary monitor rect must be valid");
        assert!(is_valid_saved_rect(left_monitor_rect));
        assert!(capture_saved_hud_rect(&mut slot, left_monitor_rect));
        assert_eq!(
            restore_dimensions_from_saved(slot.take()),
            (1380.0, 880.0, Some((-1920, 40)), false)
        );

        // 5. Maximized window must NOT store bogus (-8, -8) or full-monitor outer bounds;
        //    it saves 1360x860 fallback with position: None and was_maximized: true.
        let max_rect = build_saved_window_rect(true, Some((1920.0, 1080.0)), Some((-8, -8)))
            .expect("maximized rect must build cleanly");
        assert_eq!(
            max_rect,
            SavedWindowRect {
                width: NORMAL_FALLBACK_WIDTH,
                height: NORMAL_FALLBACK_HEIGHT,
                position: None,
                was_maximized: true,
            }
        );
        assert!(is_valid_saved_rect(max_rect));
        assert_eq!(
            restore_dimensions_from_saved(Some(max_rect)),
            (NORMAL_FALLBACK_WIDTH, NORMAL_FALLBACK_HEIGHT, None, true)
        );

        // 6. Clamping enforces minHeight = 700.0 (matching tauri.conf.json).
        let (cw, ch, cpos, cmax) = restore_dimensions_from_saved(Some(SavedWindowRect {
            width: 900.0,
            height: 680.0,
            position: Some((-1920, 40)),
            was_maximized: false,
        }));
        assert_eq!(
            (cw, ch, cpos, cmax),
            (1060.0, 700.0, Some((-1920, 40)), false)
        );

        // 7. Corrupt rect passed directly to restore falls back safely to 1360x860 centered.
        assert_eq!(
            restore_dimensions_from_saved(Some(win32_minimized)),
            (NORMAL_FALLBACK_WIDTH, NORMAL_FALLBACK_HEIGHT, None, false)
        );
    }

    #[test]
    fn hud_restore_position_multimonitor_and_fallback_centering() {
        let primary_4k_150 = WorkAreaRect {
            x: 0,
            y: 0,
            width: 3840,
            height: 2080,
            scale_factor: 1.5,
        };
        let left_1080p_100 = WorkAreaRect {
            x: -1920,
            y: 40,
            width: 1920,
            height: 1040,
            scale_factor: 1.0,
        };
        let monitors = [primary_4k_150, left_1080p_100];

        // 1. Valid mixed-DPI multi-monitor positions restore verbatim to the exact physical pixel.
        assert_eq!(
            resolve_restore_position(
                Some((-1920, 40)),
                1380.0,
                880.0,
                &monitors,
                Some(primary_4k_150),
            ),
            Some((-1920, 40))
        );
        assert_eq!(
            resolve_restore_position(
                Some((300, 150)),
                1380.0,
                880.0,
                &monitors,
                Some(primary_4k_150),
            ),
            Some((300, 150))
        );

        // 2. Disconnected monitor: previously saved left-monitor coord is no longer visible,
        //    so restore cleanly centers on the remaining primary work area.
        assert_eq!(
            resolve_restore_position(
                Some((-1920, 40)),
                NORMAL_FALLBACK_WIDTH,
                NORMAL_FALLBACK_HEIGHT,
                &[primary_4k_150],
                Some(primary_4k_150),
            ),
            Some((900, 395))
        );

        // 3. When position is None (e.g., was_maximized or skipped minimized capture),
        //    center cleanly inside the active monitor work area instead of expanding off-screen.
        assert_eq!(
            resolve_restore_position(
                None,
                NORMAL_FALLBACK_WIDTH,
                NORMAL_FALLBACK_HEIGHT,
                &monitors,
                Some(left_1080p_100),
            ),
            Some((-1640, 130))
        );

        // 4. Compact monitor smaller than fallback size pins cleanly to work-area origin.
        let compact = WorkAreaRect {
            x: 0,
            y: 0,
            width: 1280,
            height: 720,
            scale_factor: 1.0,
        };
        assert_eq!(
            compute_centered_position(compact, NORMAL_FALLBACK_WIDTH, NORMAL_FALLBACK_HEIGHT),
            (0, 0)
        );
    }

    #[test]
    fn validate_and_normalize_asset_paths_checks_directories_and_normalizes() {
        let dir = temp_test_dir("validate_asset_paths");
        let game_root = dir.join("Football Manager 27");
        let addr_data = game_root
            .join("fm_Data")
            .join("StreamingAssets")
            .join("AddrData");
        fs::create_dir_all(&addr_data).expect("create AddrData");
        fs::write(addr_data.join("club-0.bundle"), b"UnityFS").expect("write bundle");

        let fm_docs = dir.join("FM27_User");
        let graphics_dir = fm_docs.join("graphics");
        fs::create_dir_all(&graphics_dir).expect("create graphics");

        let empty_dir = dir.join("empty_folder");
        fs::create_dir_all(&empty_dir).expect("create empty dir");

        // Empty inputs are valid (auto-detect mode).
        let auto_cfg = game_assets::validate_and_normalize_asset_paths("  ", "")
            .expect("empty paths should reset to auto-detect");
        assert_eq!(auto_cfg, game_assets::AssetPathConfig::default());

        // Valid game root + parent FM user folder normalize cleanly to concrete AddrData & graphics dirs.
        let normalized = game_assets::validate_and_normalize_asset_paths(
            &game_root.to_string_lossy(),
            &fm_docs.to_string_lossy(),
        )
        .expect("valid paths should normalize");
        assert_eq!(
            normalized.custom_addr_data_root,
            addr_data.to_string_lossy()
        );
        assert_eq!(
            normalized.custom_graphics_root,
            graphics_dir.to_string_lossy()
        );

        // Non-existent AddrData path returns clear Vietnamese error.
        let err_missing_addr = game_assets::validate_and_normalize_asset_paths(
            &dir.join("missing_game").to_string_lossy(),
            "",
        )
        .expect_err("missing addr_data_root must fail");
        assert!(err_missing_addr.contains("không tồn tại"));

        // Existing directory without AddrData / *.bundle returns clear Vietnamese error.
        let err_invalid_addr = game_assets::validate_and_normalize_asset_paths(
            &empty_dir.to_string_lossy(),
            "",
        )
        .expect_err("empty folder without bundles must fail");
        assert!(err_invalid_addr.contains("AddrData"));

        // Non-existent graphics path returns clear Vietnamese error.
        let err_missing_gfx = game_assets::validate_and_normalize_asset_paths(
            "",
            &dir.join("missing_graphics").to_string_lossy(),
        )
        .expect_err("missing graphics_root must fail");
        assert!(err_missing_gfx.contains("không tồn tại"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolve_allowed_studio_store_accepts_known_stores_and_rejects_unknown() {
        assert_eq!(
            resolve_allowed_studio_store("chronicle.json"),
            Ok(("chronicle.json", "{}"))
        );
        assert_eq!(
            resolve_allowed_studio_store("scout_filters.json"),
            Ok(("scout_filters.json", "[]"))
        );
        assert_eq!(
            resolve_allowed_studio_store("role_weights.json"),
            Ok(("role_weights.json", "[]"))
        );
        assert_eq!(
            resolve_allowed_studio_store("alerts.json"),
            Ok(("alerts.json", "{}"))
        );
        assert_eq!(
            resolve_allowed_studio_store("scenario.json"),
            Ok(("scenario.json", "{}"))
        );
        assert_eq!(
            resolve_allowed_studio_store("autosim.json"),
            Ok(("autosim.json", "{}"))
        );
        assert_eq!(
            resolve_allowed_studio_store("  alerts.json  "),
            Ok(("alerts.json", "{}"))
        );

        assert!(resolve_allowed_studio_store("unknown.json").is_err());
        assert!(resolve_allowed_studio_store("../settings.json").is_err());
        assert!(resolve_allowed_studio_store("").is_err());
    }
}
