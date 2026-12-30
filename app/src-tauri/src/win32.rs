//! Safe Rust wrappers around Windows-specific FFI (`kernel32`, `user32`, `dwmapi`)
//! and native Windows UI helpers (single-instance mutex guard, DWM borderless styling,
//! and native folder picker dialog).
//!
//! All `unsafe` Win32 FFI calls are strictly confined to this module and exposed behind
//! documented, cross-platform-safe Rust functions.

pub(crate) const DARK_BG_RGB: (u8, u8, u8) = (19, 22, 29);
pub(crate) const LIGHT_BG_RGB: (u8, u8, u8) = (243, 245, 249);

#[cfg(target_os = "windows")]
const DWMWA_BORDER_COLOR: u32 = 34;
#[cfg(target_os = "windows")]
const DWMWA_CAPTION_COLOR: u32 = 35;
#[cfg(target_os = "windows")]
const DWMWA_COLOR_NONE: u32 = 0xFFFF_FFFE;
#[cfg(target_os = "windows")]
const SINGLE_INSTANCE_MUTEX_NAME: &str = r"Local\FM27Studio_SingleInstance_v1";
#[cfg(target_os = "windows")]
const SINGLE_INSTANCE_WINDOW_TITLE: &str = "FM27 Studio";
#[cfg(target_os = "windows")]
const ERROR_ALREADY_EXISTS: u32 = 183;
#[cfg(target_os = "windows")]
const ERROR_ACCESS_DENIED: u32 = 5;
#[cfg(target_os = "windows")]
const SW_SHOW: i32 = 5;
#[cfg(target_os = "windows")]
const SW_RESTORE: i32 = 9;
#[cfg(target_os = "windows")]
const ASFW_ANY: u32 = u32::MAX;
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(target_os = "windows")]
#[link(name = "kernel32")]
extern "system" {
    fn CreateMutexW(
        lp_mutex_attributes: *mut std::ffi::c_void,
        b_initial_owner: i32,
        lp_name: *const u16,
    ) -> *mut std::ffi::c_void;
    fn GetLastError() -> u32;
    fn CloseHandle(h_object: *mut std::ffi::c_void) -> i32;
}

#[cfg(target_os = "windows")]
#[link(name = "user32")]
extern "system" {
    fn FindWindowW(
        lp_class_name: *const u16,
        lp_window_name: *const u16,
    ) -> *mut std::ffi::c_void;
    fn IsIconic(h_wnd: *mut std::ffi::c_void) -> i32;
    fn ShowWindow(h_wnd: *mut std::ffi::c_void, n_cmd_show: i32) -> i32;
    fn SetForegroundWindow(h_wnd: *mut std::ffi::c_void) -> i32;
    fn AllowSetForegroundWindow(dw_process_id: u32) -> i32;
}

#[cfg(target_os = "windows")]
#[link(name = "dwmapi")]
extern "system" {
    fn DwmSetWindowAttribute(
        hwnd: *mut std::ffi::c_void,
        dw_attribute: u32,
        pv_attribute: *const std::ffi::c_void,
        cb_attribute: u32,
    ) -> i32;
}

#[cfg(target_os = "windows")]
fn to_wide_null(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// Locates an existing top-level window by exact title, restores it if minimized,
/// and brings it to the foreground.
#[cfg(target_os = "windows")]
fn focus_existing_window(title: &str) {
    let wide_title = to_wide_null(title);
    // SAFETY: `wide_title` is a valid null-terminated UTF-16 string. Passing a null class name
    // tells `FindWindowW` to locate any top-level window matching the exact title.
    unsafe {
        let hwnd = FindWindowW(std::ptr::null(), wide_title.as_ptr());
        if !hwnd.is_null() {
            let _ = AllowSetForegroundWindow(ASFW_ANY);
            if IsIconic(hwnd) != 0 {
                let _ = ShowWindow(hwnd, SW_RESTORE);
            } else {
                let _ = ShowWindow(hwnd, SW_SHOW);
            }
            let _ = SetForegroundWindow(hwnd);
        }
    }
}

/// RAII guard holding the per-session named Win32 mutex that enforces a single
/// running instance of FM27 Studio. Releases the OS handle automatically on drop.
pub(crate) struct SingleInstanceGuard {
    #[cfg(target_os = "windows")]
    handle: *mut std::ffi::c_void,
}

impl SingleInstanceGuard {
    /// Attempts to acquire the application single-instance mutex.
    ///
    /// Returns `None` if another instance already owns the mutex (after focusing
    /// the existing FM27 Studio window on Windows). Fails open on unexpected OS
    /// errors so the application remains launchable.
    pub(crate) fn try_acquire() -> Option<Self> {
        #[cfg(target_os = "windows")]
        {
            Self::try_acquire_with_focus(
                SINGLE_INSTANCE_MUTEX_NAME,
                Some(SINGLE_INSTANCE_WINDOW_TITLE),
            )
        }
        #[cfg(not(target_os = "windows"))]
        {
            Some(Self {})
        }
    }

    #[cfg(test)]
    fn try_acquire_named(name: &str) -> Option<Self> {
        #[cfg(target_os = "windows")]
        {
            Self::try_acquire_with_focus(name, None)
        }
        #[cfg(not(target_os = "windows"))]
        {
            let _ = name;
            Some(Self {})
        }
    }

    #[cfg(target_os = "windows")]
    fn try_acquire_with_focus(name: &str, window_title: Option<&str>) -> Option<Self> {
        let wide_name = to_wide_null(name);
        // SAFETY: `wide_name` is a valid null-terminated UTF-16 string.
        let (handle, last_err) = unsafe {
            let h = CreateMutexW(std::ptr::null_mut(), 0, wide_name.as_ptr());
            let err = GetLastError();
            (h, err)
        };

        if handle.is_null() {
            if last_err == ERROR_ACCESS_DENIED {
                if let Some(title) = window_title {
                    focus_existing_window(title);
                }
                return None;
            }
            // Fail open on unexpected OS error so the app remains launchable.
            return Some(Self {
                handle: std::ptr::null_mut(),
            });
        }

        if last_err == ERROR_ALREADY_EXISTS {
            // SAFETY: `handle` is a valid handle returned by `CreateMutexW`.
            unsafe {
                let _ = CloseHandle(handle);
            }
            if let Some(title) = window_title {
                focus_existing_window(title);
            }
            return None;
        }

        Some(Self { handle })
    }
}

impl Drop for SingleInstanceGuard {
    fn drop(&mut self) {
        #[cfg(target_os = "windows")]
        if !self.handle.is_null() {
            // SAFETY: `self.handle` is a valid mutex handle owned exclusively by this guard.
            unsafe {
                let _ = CloseHandle(self.handle);
            }
            self.handle = std::ptr::null_mut();
        }
    }
}

#[cfg(target_os = "windows")]
const fn rgb_to_colorref(r: u8, g: u8, b: u8) -> u32 {
    (r as u32) | ((g as u32) << 8) | ((b as u32) << 16)
}

/// Suppresses the Windows 11 1px DWM outer window border (`DWMWA_BORDER_COLOR = DWMWA_COLOR_NONE`)
/// and optionally syncs `DWMWA_CAPTION_COLOR` with our canvas tone so even the 1-2px DPI top
/// non-client inset in `tao` blends seamlessly while preserving native rounded corners, drop
/// shadow, resizing, and Snap Layouts. Safely no-ops on Windows 10 and non-Windows platforms.
#[cfg(target_os = "windows")]
pub(crate) fn apply_windows_borderless_dwm(window: &tauri::WebviewWindow, dark: Option<bool>) {
    if let Ok(hwnd) = window.hwnd() {
        let color_none: u32 = DWMWA_COLOR_NONE;
        // SAFETY: `hwnd.0` is a valid top-level HWND owned by `window` for the duration of this
        // call, and each attribute points to a stack-allocated `u32` (`COLORREF`) with exact size.
        unsafe {
            let _ = DwmSetWindowAttribute(
                hwnd.0,
                DWMWA_BORDER_COLOR,
                (&color_none as *const u32).cast::<std::ffi::c_void>(),
                std::mem::size_of::<u32>() as u32,
            );
            if let Some(is_dark) = dark {
                let (r, g, b) = if is_dark { DARK_BG_RGB } else { LIGHT_BG_RGB };
                let caption_color = rgb_to_colorref(r, g, b);
                let _ = DwmSetWindowAttribute(
                    hwnd.0,
                    DWMWA_CAPTION_COLOR,
                    (&caption_color as *const u32).cast::<std::ffi::c_void>(),
                    std::mem::size_of::<u32>() as u32,
                );
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn apply_windows_borderless_dwm(_window: &tauri::WebviewWindow, _dark: Option<bool>) {}

#[cfg(target_os = "windows")]
const WINDOWS_FOLDER_PICKER_SCRIPT: &str = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.Application]::EnableVisualStyles()
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
if ($env:FM27_PICKER_TITLE) {
    $dlg.Description = $env:FM27_PICKER_TITLE
}
if ($dlg.PSObject.Properties['UseDescriptionForTitle']) {
    $dlg.UseDescriptionForTitle = $true
}
$dlg.ShowNewFolderButton = $false
if ($env:FM27_PICKER_INIT -and (Test-Path -LiteralPath $env:FM27_PICKER_INIT -PathType Container)) {
    $dlg.SelectedPath = $env:FM27_PICKER_INIT
    if ($dlg.PSObject.Properties['InitialDirectory']) {
        $dlg.InitialDirectory = $env:FM27_PICKER_INIT
    }
}
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.StartPosition = [System.Windows.Forms.FormStartPosition]::CenterScreen
$result = $dlg.ShowDialog($owner)
$owner.Dispose()
if ($result -eq [System.Windows.Forms.DialogResult]::OK -and $dlg.SelectedPath) {
    [Console]::Out.Write($dlg.SelectedPath)
}
$dlg.Dispose()
"#;

/// Opens a native folder picker dialog (Windows Forms `FolderBrowserDialog` via hidden STA
/// PowerShell host on Windows; returns `Ok(None)` on non-Windows platforms).
#[cfg(target_os = "windows")]
pub(crate) fn pick_folder_dialog_sync(
    title: Option<String>,
    initial_dir: Option<String>,
) -> Result<Option<String>, String> {
    use std::os::windows::process::CommandExt;

    let mut cmd = std::process::Command::new("powershell.exe");
    cmd.args([
        "-NoProfile",
        "-NonInteractive",
        "-STA",
        "-Command",
        WINDOWS_FOLDER_PICKER_SCRIPT,
    ])
    .creation_flags(CREATE_NO_WINDOW);

    match title.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(t) => {
            cmd.env("FM27_PICKER_TITLE", t);
        }
        None => {
            cmd.env_remove("FM27_PICKER_TITLE");
        }
    }

    match initial_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(d) => {
            cmd.env("FM27_PICKER_INIT", d);
        }
        None => {
            cmd.env_remove("FM27_PICKER_INIT");
        }
    }

    let output = cmd
        .output()
        .map_err(|e| format!("Không thể mở hộp thoại chọn thư mục: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!(
            "Hộp thoại chọn thư mục gặp lỗi: {}",
            stderr.trim()
        ));
    }

    let selected = String::from_utf8_lossy(&output.stdout)
        .trim_end_matches(&['\r', '\n'][..])
        .to_string();
    if selected.is_empty() {
        Ok(None)
    } else {
        Ok(Some(selected))
    }
}

#[cfg(not(target_os = "windows"))]
pub(crate) fn pick_folder_dialog_sync(
    title: Option<String>,
    initial_dir: Option<String>,
) -> Result<Option<String>, String> {
    let mut dialog = rfd::FileDialog::new();
    if let Some(title) = title {
        dialog = dialog.set_title(title);
    }
    if let Some(dir) = initial_dir.filter(|path| std::path::Path::new(path).is_dir()) {
        dialog = dialog.set_directory(dir);
    }
    Ok(dialog
        .pick_folder()
        .map(|path| path.to_string_lossy().into_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static WIN32_TEST_COUNTER: AtomicU64 = AtomicU64::new(0);

    #[cfg(target_os = "windows")]
    #[test]
    fn windows_dwm_border_constants_match_win32_spec() {
        assert_eq!(DWMWA_BORDER_COLOR, 34);
        assert_eq!(DWMWA_CAPTION_COLOR, 35);
        assert_eq!(DWMWA_COLOR_NONE, 0xFFFF_FFFE);
        assert_eq!(
            rgb_to_colorref(DARK_BG_RGB.0, DARK_BG_RGB.1, DARK_BG_RGB.2),
            0x001D_1613
        );
        assert_eq!(
            rgb_to_colorref(LIGHT_BG_RGB.0, LIGHT_BG_RGB.1, LIGHT_BG_RGB.2),
            0x00F9_F5F3
        );
    }

    #[cfg(target_os = "windows")]
    #[test]
    fn single_instance_guard_blocks_duplicate_and_releases_on_drop() {
        assert_eq!(
            SINGLE_INSTANCE_MUTEX_NAME,
            r"Local\FM27Studio_SingleInstance_v1"
        );
        assert_eq!(SINGLE_INSTANCE_WINDOW_TITLE, "FM27 Studio");
        assert_eq!(ERROR_ALREADY_EXISTS, 183);
        assert_eq!(SW_RESTORE, 9);

        let unique_name = format!(
            r"Local\FM27Studio_UnitTest_SingleInstance_{}_{}",
            std::process::id(),
            WIN32_TEST_COUNTER.fetch_add(1, Ordering::Relaxed)
        );

        let first = SingleInstanceGuard::try_acquire_named(&unique_name);
        assert!(first.is_some(), "first mutex acquisition must succeed");

        let duplicate = SingleInstanceGuard::try_acquire_named(&unique_name);
        assert!(
            duplicate.is_none(),
            "second mutex acquisition while first is alive must fail"
        );

        drop(first);

        let reacquired = SingleInstanceGuard::try_acquire_named(&unique_name);
        assert!(
            reacquired.is_some(),
            "mutex acquisition after dropping first guard must succeed"
        );
    }
}
