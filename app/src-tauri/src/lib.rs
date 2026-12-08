mod game_assets;

use serde::de::{self, MapAccess, Visitor};
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::fmt;
use std::fs;
use std::io::{ErrorKind, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Manager};

const BRIDGE_ADDR: &str = "127.0.0.1:27027";
const BRIDGE_CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
const BRIDGE_READ_TIMEOUT: Duration = Duration::from_secs(35);
const BRIDGE_WRITE_TIMEOUT: Duration = Duration::from_secs(10);
const BRIDGE_POOL_MAX_IDLE: usize = 4;
const BRIDGE_POOL_IDLE_TTL: Duration = Duration::from_secs(25);
const BRIDGE_TELEMETRY_CAPACITY: usize = 40;
const BRIDGE_TELEMETRY_MAX_PATH_CHARS: usize = 160;
const BRIDGE_TELEMETRY_MAX_ERROR_CHARS: usize = 300;
const ROLLING_BACKUP_GENERATIONS: usize = 3;
const MAX_HEADER_BYTES: usize = 64 * 1024;
const MAX_RESPONSE_BYTES: usize = 32 * 1024 * 1024;
const MAX_INFORMATIONAL_RESPONSES: usize = 16;
const MAX_EXPORT_STEM_CHARS: usize = 120;
const MAX_EXPORT_STEM_BYTES: usize = 200;
const DEV_SNAPSHOTS_FILE: &str = "dev_snapshots.json";
const DEV_SNAPSHOTS_DEFAULT: &str = "[]";
const ASSET_PATHS_FILE: &str = "asset_paths.json";
const MONITORED_STORAGE_FILES: [&str; 6] = [
    "vault.json",
    "freezes.json",
    "presets.json",
    "action_log.json",
    DEV_SNAPSHOTS_FILE,
    "settings.json",
];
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
const DARK_BG_RGB: (u8, u8, u8) = (19, 22, 29);
const LIGHT_BG_RGB: (u8, u8, u8) = (243, 245, 249);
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
fn to_wide_null(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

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

struct SingleInstanceGuard {
    #[cfg(target_os = "windows")]
    handle: *mut std::ffi::c_void,
}

impl SingleInstanceGuard {
    fn try_acquire() -> Option<Self> {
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
const fn rgb_to_colorref(r: u8, g: u8, b: u8) -> u32 {
    (r as u32) | ((g as u32) << 8) | ((b as u32) << 16)
}

/// Suppresses the Windows 11 1px DWM outer window border (`DWMWA_BORDER_COLOR = DWMWA_COLOR_NONE`)
/// and optionally syncs `DWMWA_CAPTION_COLOR` with our canvas tone so even the 1-2px DPI top
/// non-client inset in `tao` blends seamlessly while preserving native rounded corners, drop
/// shadow, resizing, and Snap Layouts. Safely no-ops on Windows 10.
#[cfg(target_os = "windows")]
fn apply_windows_borderless_dwm(window: &tauri::WebviewWindow, dark: Option<bool>) {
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

static TMP_COUNTER: AtomicU64 = AtomicU64::new(0);
static STORAGE_LOCK: Mutex<()> = Mutex::new(());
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
    run_blocking("Bridge", move || bridge_request_sync(method, path, body)).await
}

fn build_bridge_http_request(
    method: &str,
    path: &str,
    body: Option<&str>,
) -> Result<String, String> {
    build_bridge_http_request_with_keepalive(method, path, body, true)
}

fn build_bridge_http_request_with_keepalive(
    method: &str,
    path: &str,
    body: Option<&str>,
    keep_alive: bool,
) -> Result<String, String> {
    if method.bytes().any(|b| !(0x20..0x7F).contains(&b)) {
        return Err("Phương thức HTTP không hợp lệ (chứa ký tự điều khiển).".to_string());
    }
    if path.bytes().any(|b| !(0x21..0x7F).contains(&b)) {
        return Err(
            "Đường dẫn yêu cầu HTTP không hợp lệ (chứa khoảng trắng, ký tự điều khiển hoặc non-ASCII)."
                .to_string(),
        );
    }

    let trimmed_method = method.trim().to_ascii_uppercase();
    let m = if trimmed_method.is_empty() {
        "GET".to_string()
    } else {
        if !trimmed_method
            .bytes()
            .all(|b| b.is_ascii_uppercase() || b == b'-')
        {
            return Err(format!("Phương thức HTTP không hợp lệ: '{method}'."));
        }
        trimmed_method
    };

    let normalized_path = if path.starts_with('/') {
        path.to_string()
    } else {
        format!("/{path}")
    };

    let path_component = normalized_path.split(['?', '#']).next().unwrap_or("");
    if path_component.split(['/', '\\']).any(|seg| {
        seg == ".."
            || seg.eq_ignore_ascii_case("%2e%2e")
            || seg.eq_ignore_ascii_case(".%2e")
            || seg.eq_ignore_ascii_case("%2e.")
    }) {
        return Err(
            "Đường dẫn yêu cầu HTTP không hợp lệ (chứa phân đoạn duyệt thư mục '..').".to_string(),
        );
    }

    let allowed_path = path_component == "/"
        || path_component == "/status"
        || path_component.starts_with("/api/");
    if !allowed_path {
        return Err(format!(
            "Đường dẫn yêu cầu HTTP không hợp lệ (chỉ cho phép '/', '/status' hoặc '/api/...'): '{normalized_path}'."
        ));
    }

    let conn_header = if keep_alive { "keep-alive" } else { "close" };
    let payload = body.unwrap_or("");
    let req = if matches!(m.as_str(), "POST" | "PUT" | "PATCH") || !payload.is_empty() {
        format!(
            "{m} {normalized_path} HTTP/1.1\r\nHost: {BRIDGE_ADDR}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: {conn_header}\r\n\r\n{payload}",
            payload.len()
        )
    } else {
        format!(
            "{m} {normalized_path} HTTP/1.1\r\nHost: {BRIDGE_ADDR}\r\nConnection: {conn_header}\r\n\r\n"
        )
    };

    Ok(req)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct ParsedHttpHeaders {
    status_code: u16,
    content_length: Option<usize>,
    is_chunked: bool,
    connection_close: bool,
}

fn parse_http_headers_detailed(header_bytes: &[u8]) -> Result<ParsedHttpHeaders, String> {
    if header_bytes.len() > MAX_HEADER_BYTES {
        return Err(format!(
            "Header phản hồi HTTP từ FM27 Bridge vượt quá giới hạn {MAX_HEADER_BYTES} bytes."
        ));
    }

    let header_str = String::from_utf8_lossy(header_bytes);
    let mut lines = header_str.lines();
    let status_line = lines.next().unwrap_or("");
    let mut status_parts = status_line.split_whitespace();
    let version = status_parts.next().unwrap_or("");
    let status_str = status_parts.next().unwrap_or("");

    let status_code: u16 = if version.starts_with("HTTP/")
        && status_str.len() == 3
        && status_str.bytes().all(|b| b.is_ascii_digit())
    {
        status_str.parse().unwrap_or(0)
    } else {
        0
    };

    if !(100..=599).contains(&status_code) {
        return Err("Phản hồi HTTP không hợp lệ từ FM27 Bridge.".to_string());
    }

    let mut content_length: Option<usize> = None;
    let mut is_chunked = false;
    // Only HTTP/1.1 defaults to persistent keep-alive connections; HTTP/1.0 and others close.
    let mut connection_close = !version.eq_ignore_ascii_case("HTTP/1.1");

    for line in lines {
        if let Some((name, value)) = line.split_once(':') {
            let name_lower = name.trim().to_ascii_lowercase();
            let value_trimmed = value.trim();
            if name_lower == "content-length" {
                if value_trimmed.is_empty() || !value_trimmed.bytes().all(|b| b.is_ascii_digit()) {
                    return Err(format!(
                        "Header Content-Length không hợp lệ từ FM27 Bridge: '{value_trimmed}'."
                    ));
                }
                let len = value_trimmed.parse::<usize>().map_err(|_| {
                    format!("Header Content-Length không hợp lệ từ FM27 Bridge: '{value_trimmed}'.")
                })?;
                if let Some(prev) = content_length {
                    if prev != len {
                        return Err(
                            "Phản hồi HTTP chứa nhiều header Content-Length xung đột.".to_string(),
                        );
                    }
                }
                content_length = Some(len);
            } else if name_lower == "transfer-encoding"
                && value_trimmed
                    .split(',')
                    .any(|token| token.trim().eq_ignore_ascii_case("chunked"))
            {
                is_chunked = true;
            } else if name_lower == "connection"
                && value_trimmed
                    .split(',')
                    .any(|token| token.trim().eq_ignore_ascii_case("close"))
            {
                connection_close = true;
            }
        }
    }

    // Per RFC 9112, Transfer-Encoding overrides Content-Length.
    if is_chunked {
        content_length = None;
    }

    Ok(ParsedHttpHeaders {
        status_code,
        content_length,
        is_chunked,
        connection_close,
    })
}

#[cfg(test)]
fn parse_http_headers(header_bytes: &[u8]) -> Result<(u16, Option<usize>, bool), String> {
    parse_http_headers_detailed(header_bytes)
        .map(|h| (h.status_code, h.content_length, h.is_chunked))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ChunkedState {
    SizeLine {
        line_start: usize,
    },
    Data {
        remaining: usize,
    },
    DataCr,
    DataLf,
    TrailerLine {
        line_start: usize,
        trailer_bytes: usize,
    },
    Done,
}

#[derive(Debug)]
struct ChunkedDecoder {
    pos: usize,
    out: Vec<u8>,
    state: ChunkedState,
    max_output_bytes: usize,
}

impl ChunkedDecoder {
    fn new() -> Self {
        Self::with_max_bytes(MAX_RESPONSE_BYTES)
    }

    fn with_max_bytes(max_output_bytes: usize) -> Self {
        Self {
            pos: 0,
            out: Vec::new(),
            state: ChunkedState::SizeLine { line_start: 0 },
            max_output_bytes,
        }
    }

    fn is_done(&self) -> bool {
        matches!(self.state, ChunkedState::Done)
    }

    fn consumed_bytes(&self) -> usize {
        self.pos
    }

    fn into_output(self) -> Vec<u8> {
        self.out
    }

    fn decode(&mut self, bytes: &[u8]) -> Result<bool, String> {
        loop {
            match self.state {
                ChunkedState::Done => return Ok(true),
                ChunkedState::SizeLine { line_start } => {
                    if self.pos >= bytes.len() {
                        return Ok(false);
                    }
                    let Some(rel_lf) = bytes[self.pos..].iter().position(|&b| b == b'\n') else {
                        self.pos = bytes.len();
                        let line_len = self.pos.saturating_sub(line_start);
                        if line_len > MAX_HEADER_BYTES + 1 {
                            return Err(
                                "Dòng kích thước chunk HTTP vượt quá giới hạn cho phép.".to_string(),
                            );
                        }
                        return Ok(false);
                    };

                    let lf_idx = self.pos.checked_add(rel_lf).ok_or_else(|| {
                        "Tràn chỉ số dòng chunk HTTP từ FM27 Bridge.".to_string()
                    })?;
                    if lf_idx == line_start || bytes[lf_idx - 1] != b'\r' {
                        return Err(
                            "Phản hồi HTTP chunked không hợp lệ từ FM27 Bridge.".to_string()
                        );
                    }

                    let line_end = lf_idx - 1;
                    if line_end.saturating_sub(line_start) > MAX_HEADER_BYTES {
                        return Err(
                            "Dòng kích thước chunk HTTP vượt quá giới hạn cho phép.".to_string(),
                        );
                    }
                    let line_slice = &bytes[line_start..line_end];
                    if line_slice.contains(&b'\r') {
                        return Err(
                            "Phản hồi HTTP chunked không hợp lệ từ FM27 Bridge.".to_string()
                        );
                    }

                    let size_line = std::str::from_utf8(line_slice).map_err(|_| {
                        "Dòng kích thước chunk HTTP không hợp lệ từ FM27 Bridge.".to_string()
                    })?;
                    let size_hex = size_line.split(';').next().unwrap_or("").trim();
                    if size_hex.is_empty() || !size_hex.bytes().all(|b| b.is_ascii_hexdigit()) {
                        return Err(
                            "Kích thước chunk HTTP không hợp lệ từ FM27 Bridge.".to_string()
                        );
                    }
                    let chunk_size = usize::from_str_radix(size_hex, 16).map_err(|_| {
                        "Kích thước chunk HTTP không hợp lệ từ FM27 Bridge.".to_string()
                    })?;

                    self.pos = lf_idx.checked_add(1).ok_or_else(|| {
                        "Tràn chỉ số sau dòng chunk HTTP từ FM27 Bridge.".to_string()
                    })?;

                    if chunk_size == 0 {
                        self.state = ChunkedState::TrailerLine {
                            line_start: self.pos,
                            trailer_bytes: 0,
                        };
                    } else {
                        let new_out_len = self
                            .out
                            .len()
                            .checked_add(chunk_size)
                            .ok_or_else(|| "Tràn kích thước dữ liệu chunk HTTP.".to_string())?;
                        if new_out_len > self.max_output_bytes {
                            return Err(format!(
                                "Phản hồi HTTP chunked từ FM27 Bridge vượt quá giới hạn {} bytes.",
                                self.max_output_bytes
                            ));
                        }
                        self.state = ChunkedState::Data {
                            remaining: chunk_size,
                        };
                    }
                }
                ChunkedState::Data { remaining } => {
                    if self.pos >= bytes.len() {
                        return Ok(false);
                    }
                    let available = bytes.len() - self.pos;
                    let take = remaining.min(available);
                    let end = self.pos + take;
                    self.out.extend_from_slice(&bytes[self.pos..end]);
                    self.pos = end;
                    let next_remaining = remaining - take;
                    if next_remaining == 0 {
                        self.state = ChunkedState::DataCr;
                    } else {
                        self.state = ChunkedState::Data {
                            remaining: next_remaining,
                        };
                    }
                }
                ChunkedState::DataCr => {
                    if self.pos >= bytes.len() {
                        return Ok(false);
                    }
                    if bytes[self.pos] != b'\r' {
                        return Err("Thiếu ký tự CRLF sau dữ liệu chunk HTTP.".to_string());
                    }
                    self.pos += 1;
                    self.state = ChunkedState::DataLf;
                }
                ChunkedState::DataLf => {
                    if self.pos >= bytes.len() {
                        return Ok(false);
                    }
                    if bytes[self.pos] != b'\n' {
                        return Err("Thiếu ký tự CRLF sau dữ liệu chunk HTTP.".to_string());
                    }
                    self.pos += 1;
                    self.state = ChunkedState::SizeLine {
                        line_start: self.pos,
                    };
                }
                ChunkedState::TrailerLine {
                    line_start,
                    trailer_bytes,
                } => {
                    if self.pos >= bytes.len() {
                        return Ok(false);
                    }
                    let Some(rel_lf) = bytes[self.pos..].iter().position(|&b| b == b'\n') else {
                        self.pos = bytes.len();
                        let pending = self.pos.saturating_sub(line_start);
                        if trailer_bytes.saturating_add(pending) > MAX_HEADER_BYTES {
                            return Err(
                                "Trailer HTTP chunked vượt quá giới hạn cho phép.".to_string(),
                            );
                        }
                        return Ok(false);
                    };

                    let lf_idx = self
                        .pos
                        .checked_add(rel_lf)
                        .ok_or_else(|| "Tràn chỉ số trailer HTTP chunked.".to_string())?;
                    if lf_idx == line_start || bytes[lf_idx - 1] != b'\r' {
                        return Err(
                            "Trailer HTTP chunked không hợp lệ từ FM27 Bridge.".to_string()
                        );
                    }

                    let line_end = lf_idx - 1;
                    if bytes[line_start..line_end].contains(&b'\r') {
                        return Err(
                            "Trailer HTTP chunked không hợp lệ từ FM27 Bridge.".to_string()
                        );
                    }

                    self.pos = lf_idx
                        .checked_add(1)
                        .ok_or_else(|| "Tràn chỉ số trailer HTTP chunked.".to_string())?;

                    if line_end == line_start {
                        self.state = ChunkedState::Done;
                        return Ok(true);
                    }

                    let line_with_crlf = self.pos.saturating_sub(line_start);
                    let next_trailer_bytes = trailer_bytes
                        .checked_add(line_with_crlf)
                        .ok_or_else(|| "Tràn kích thước trailer HTTP chunked.".to_string())?;
                    if next_trailer_bytes > MAX_HEADER_BYTES {
                        return Err("Trailer HTTP chunked vượt quá giới hạn cho phép.".to_string());
                    }
                    self.state = ChunkedState::TrailerLine {
                        line_start: self.pos,
                        trailer_bytes: next_trailer_bytes,
                    };
                }
            }
        }
    }
}

#[cfg(test)]
fn try_decode_chunked(bytes: &[u8]) -> Result<Option<Vec<u8>>, String> {
    let mut decoder = ChunkedDecoder::new();
    if decoder.decode(bytes)? {
        Ok(Some(decoder.into_output()))
    } else {
        Ok(None)
    }
}

trait TimeoutRead: Read {
    fn set_remaining_read_timeout(&mut self, timeout: Duration) -> std::io::Result<()> {
        let _ = timeout;
        Ok(())
    }
}

impl TimeoutRead for TcpStream {
    fn set_remaining_read_timeout(&mut self, timeout: Duration) -> std::io::Result<()> {
        self.set_read_timeout(Some(timeout))
    }
}

#[cfg(test)]
impl<T: AsRef<[u8]>> TimeoutRead for std::io::Cursor<T> {}

#[derive(Debug)]
struct HttpResponseMeta {
    status_code: u16,
    body: String,
    reusable: bool,
}

#[derive(Debug)]
enum HttpReadError {
    /// Connection closed with 0 bytes or reset/broken/aborted before any response bytes arrived.
    StaleBeforeHeaders(String),
    /// Timeout, protocol/framing error, or IO failure after response bytes were already received.
    Fatal(String),
}

impl HttpReadError {
    fn into_message(self) -> String {
        match self {
            Self::StaleBeforeHeaders(msg) | Self::Fatal(msg) => msg,
        }
    }
}

#[cfg(test)]
fn read_http_response<R: TimeoutRead>(stream: &mut R) -> Result<(u16, String), String> {
    read_http_response_with_timeout(stream, BRIDGE_READ_TIMEOUT)
}

#[cfg(test)]
fn read_http_response_with_timeout<R: TimeoutRead>(
    stream: &mut R,
    total_timeout: Duration,
) -> Result<(u16, String), String> {
    read_http_response_detailed(stream, total_timeout)
        .map(|meta| (meta.status_code, meta.body))
        .map_err(HttpReadError::into_message)
}

fn read_http_response_detailed<R: TimeoutRead>(
    stream: &mut R,
    total_timeout: Duration,
) -> Result<HttpResponseMeta, HttpReadError> {
    let mut raw = Vec::new();
    let mut buf = [0u8; 16384];
    let mut response_offset: usize = 0;
    let mut informational_count: usize = 0;
    let mut parsed_headers: Option<(usize, ParsedHttpHeaders)> = None;
    let mut chunked_decoder: Option<ChunkedDecoder> = None;
    let mut saw_eof = false;

    let deadline = Instant::now() + total_timeout;
    let timeout_secs = total_timeout.as_secs();

    loop {
        let remaining = deadline.saturating_duration_since(Instant::now());
        if remaining.is_zero() {
            return Err(HttpReadError::Fatal(format!(
                "Hết thời gian chờ phản hồi từ FM27 Bridge ({timeout_secs}s)."
            )));
        }
        let _ = stream.set_remaining_read_timeout(remaining.max(Duration::from_millis(1)));

        match stream.read(&mut buf) {
            Ok(0) => {
                if raw.is_empty() {
                    return Err(HttpReadError::StaleBeforeHeaders(
                        "FM27 Bridge đóng kết nối mà không gửi phản hồi.".to_string(),
                    ));
                }
                saw_eof = true;
                break;
            }
            Ok(n) => {
                let next_len = raw.len().checked_add(n).ok_or_else(|| {
                    HttpReadError::Fatal("Tràn bộ đệm phản hồi HTTP từ FM27 Bridge.".to_string())
                })?;
                if next_len > MAX_RESPONSE_BYTES {
                    return Err(HttpReadError::Fatal(format!(
                        "Phản hồi HTTP từ FM27 Bridge vượt quá giới hạn {MAX_RESPONSE_BYTES} bytes."
                    )));
                }
                raw.extend_from_slice(&buf[..n]);

                while parsed_headers.is_none() {
                    let slice = &raw[response_offset..];
                    if let Some(rel_split) = slice.windows(4).position(|w| w == b"\r\n\r\n") {
                        if rel_split > MAX_HEADER_BYTES {
                            return Err(HttpReadError::Fatal(format!(
                                "Header phản hồi HTTP từ FM27 Bridge vượt quá giới hạn {MAX_HEADER_BYTES} bytes."
                            )));
                        }
                        let split = response_offset.checked_add(rel_split).ok_or_else(|| {
                            HttpReadError::Fatal(
                                "Tràn chỉ số header HTTP từ FM27 Bridge.".to_string(),
                            )
                        })?;
                        let body_start = split.checked_add(4).ok_or_else(|| {
                            HttpReadError::Fatal(
                                "Tràn chỉ số body HTTP từ FM27 Bridge.".to_string(),
                            )
                        })?;
                        let headers = parse_http_headers_detailed(&raw[response_offset..split])
                            .map_err(HttpReadError::Fatal)?;

                        if (100..200).contains(&headers.status_code) {
                            informational_count += 1;
                            if informational_count > MAX_INFORMATIONAL_RESPONSES {
                                return Err(HttpReadError::Fatal(
                                    "Quá nhiều phản hồi HTTP 1xx liên tiếp từ FM27 Bridge."
                                        .to_string(),
                                ));
                            }
                            response_offset = body_start;
                            continue;
                        }

                        if let Some(cl) = headers.content_length {
                            if cl > MAX_RESPONSE_BYTES {
                                return Err(HttpReadError::Fatal(format!(
                                    "Kích thước Content-Length ({cl} bytes) vượt quá giới hạn {MAX_RESPONSE_BYTES} bytes."
                                )));
                            }
                            let expected_end = body_start.checked_add(cl).ok_or_else(|| {
                                HttpReadError::Fatal(
                                    "Tràn kích thước Content-Length HTTP từ FM27 Bridge."
                                        .to_string(),
                                )
                            })?;
                            if expected_end > MAX_RESPONSE_BYTES {
                                return Err(HttpReadError::Fatal(format!(
                                    "Tổng kích thước phản hồi HTTP vượt quá giới hạn {MAX_RESPONSE_BYTES} bytes."
                                )));
                            }
                        }

                        parsed_headers = Some((body_start, headers));
                    } else {
                        if slice.len() > MAX_HEADER_BYTES {
                            return Err(HttpReadError::Fatal(format!(
                                "Header phản hồi HTTP từ FM27 Bridge vượt quá giới hạn {MAX_HEADER_BYTES} bytes."
                            )));
                        }
                        break;
                    }
                }

                if let Some((body_start, headers)) = parsed_headers {
                    if matches!(headers.status_code, 204 | 304) {
                        break;
                    }
                    if headers.is_chunked {
                        let decoder = chunked_decoder.get_or_insert_with(ChunkedDecoder::new);
                        let body_slice = raw.get(body_start..).ok_or_else(|| {
                            HttpReadError::Fatal(
                                "Phản hồi HTTP không hợp lệ từ FM27 Bridge.".to_string(),
                            )
                        })?;
                        if decoder.decode(body_slice).map_err(HttpReadError::Fatal)? {
                            break;
                        }
                    } else if let Some(cl) = headers.content_length {
                        let expected_end = body_start.checked_add(cl).ok_or_else(|| {
                            HttpReadError::Fatal(
                                "Tràn kích thước Content-Length HTTP từ FM27 Bridge.".to_string(),
                            )
                        })?;
                        if raw.len() >= expected_end {
                            break;
                        }
                    }
                }
            }
            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(e) if matches!(e.kind(), ErrorKind::TimedOut | ErrorKind::WouldBlock) => {
                return Err(HttpReadError::Fatal(format!(
                    "Hết thời gian chờ phản hồi từ FM27 Bridge ({timeout_secs}s)."
                )));
            }
            Err(e)
                if raw.is_empty()
                    && matches!(
                        e.kind(),
                        ErrorKind::ConnectionReset
                            | ErrorKind::BrokenPipe
                            | ErrorKind::ConnectionAborted
                    ) =>
            {
                return Err(HttpReadError::StaleBeforeHeaders(format!(
                    "Đọc phản hồi từ FM27 thất bại: {e}"
                )));
            }
            Err(e) => {
                return Err(HttpReadError::Fatal(format!(
                    "Đọc phản hồi từ FM27 thất bại: {e}"
                )));
            }
        }
    }

    if raw.is_empty() {
        return Err(HttpReadError::StaleBeforeHeaders(
            "FM27 Bridge đóng kết nối mà không gửi phản hồi.".to_string(),
        ));
    }

    let (body_start, headers) = parsed_headers.ok_or_else(|| {
        HttpReadError::Fatal("Phản hồi HTTP không hợp lệ từ FM27 Bridge.".to_string())
    })?;

    let raw_body = raw.get(body_start..).ok_or_else(|| {
        HttpReadError::Fatal("Phản hồi HTTP không hợp lệ từ FM27 Bridge.".to_string())
    })?;

    let (body_text, clean_framing) = if matches!(headers.status_code, 204 | 304) {
        let clean = matches!(headers.content_length, Some(0)) && raw_body.is_empty();
        (String::new(), clean)
    } else if headers.is_chunked {
        let decoder = chunked_decoder.take().ok_or_else(|| {
            HttpReadError::Fatal(
                "Phản hồi HTTP chunked từ FM27 Bridge bị ngắt giữa chừng.".to_string(),
            )
        })?;
        if !decoder.is_done() {
            return Err(HttpReadError::Fatal(
                "Phản hồi HTTP chunked từ FM27 Bridge bị ngắt giữa chừng.".to_string(),
            ));
        }
        let exact_end = decoder.consumed_bytes() == raw_body.len();
        (
            String::from_utf8_lossy(&decoder.into_output()).into_owned(),
            exact_end,
        )
    } else if let Some(cl) = headers.content_length {
        if raw_body.len() < cl {
            return Err(HttpReadError::Fatal(format!(
                "Phản hồi từ FM27 Bridge bị ngắt giữa chừng (nhận {}/{} bytes).",
                raw_body.len(),
                cl
            )));
        }
        let exact_end = raw_body.len() == cl;
        (
            String::from_utf8_lossy(&raw_body[..cl]).into_owned(),
            exact_end,
        )
    } else {
        (String::from_utf8_lossy(raw_body).into_owned(), false)
    };

    let reusable = !saw_eof
        && !headers.connection_close
        && (headers.content_length.is_some() || headers.is_chunked)
        && clean_framing;

    Ok(HttpResponseMeta {
        status_code: headers.status_code,
        body: body_text,
        reusable,
    })
}

struct PooledBridgeConn {
    stream: TcpStream,
    last_used: Instant,
}

struct BridgeConnectionPool {
    idle: Mutex<Vec<PooledBridgeConn>>,
    max_idle: usize,
    idle_ttl: Duration,
}

impl BridgeConnectionPool {
    fn new(max_idle: usize, idle_ttl: Duration) -> Self {
        Self {
            idle: Mutex::new(Vec::with_capacity(max_idle)),
            max_idle,
            idle_ttl,
        }
    }

    fn checkout_idle(&self) -> Option<TcpStream> {
        let now = Instant::now();
        let mut guard = self.idle.lock().unwrap_or_else(|e| e.into_inner());
        guard.retain(|entry| now.saturating_duration_since(entry.last_used) < self.idle_ttl);
        guard.pop().map(|entry| entry.stream)
    }

    fn checkin(&self, stream: TcpStream) {
        if self.max_idle == 0 {
            return;
        }
        let now = Instant::now();
        let mut guard = self.idle.lock().unwrap_or_else(|e| e.into_inner());
        guard.retain(|entry| now.saturating_duration_since(entry.last_used) < self.idle_ttl);
        while guard.len() >= self.max_idle {
            guard.remove(0);
        }
        guard.push(PooledBridgeConn {
            stream,
            last_used: now,
        });
    }

    #[cfg(test)]
    fn idle_len(&self) -> usize {
        self.idle.lock().unwrap_or_else(|e| e.into_inner()).len()
    }
}

static BRIDGE_POOL: OnceLock<BridgeConnectionPool> = OnceLock::new();

fn global_bridge_pool() -> &'static BridgeConnectionPool {
    BRIDGE_POOL.get_or_init(|| BridgeConnectionPool::new(BRIDGE_POOL_MAX_IDLE, BRIDGE_POOL_IDLE_TTL))
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
struct BridgeTelemetryEntry {
    method: String,
    path: String,
    status_code: u16,
    elapsed_ms: u64,
    reused_conn: bool,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
    timestamp_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct BridgeTelemetrySnapshot {
    ok: bool,
    total_requests: usize,
    reused_connections: usize,
    reuse_rate_pct: f64,
    avg_elapsed_ms: f64,
    recent: Vec<BridgeTelemetryEntry>,
}

static BRIDGE_TELEMETRY: OnceLock<Mutex<VecDeque<BridgeTelemetryEntry>>> = OnceLock::new();

fn global_bridge_telemetry() -> &'static Mutex<VecDeque<BridgeTelemetryEntry>> {
    BRIDGE_TELEMETRY.get_or_init(|| Mutex::new(VecDeque::with_capacity(BRIDGE_TELEMETRY_CAPACITY)))
}

fn now_unix_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis().min(u128::from(u64::MAX)) as u64)
        .unwrap_or(0)
}

fn truncate_chars(input: &str, max_chars: usize) -> String {
    let mut out = String::new();
    for (idx, ch) in input.chars().enumerate() {
        if idx >= max_chars {
            break;
        }
        out.push(ch);
    }
    out
}

fn normalize_telemetry_method(method: &str) -> String {
    let trimmed = method.trim().to_ascii_uppercase();
    if trimmed.is_empty() {
        "GET".to_string()
    } else {
        truncate_chars(
            &trimmed
                .chars()
                .map(|c| if c.is_control() { ' ' } else { c })
                .collect::<String>(),
            16,
        )
    }
}

fn normalize_telemetry_path(raw_path: &str) -> String {
    let sanitized: String = raw_path
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    let normalized = if sanitized.starts_with('/') {
        sanitized
    } else {
        format!("/{sanitized}")
    };
    truncate_chars(&normalized, BRIDGE_TELEMETRY_MAX_PATH_CHARS)
}

fn record_telemetry_into(
    deque: &mut VecDeque<BridgeTelemetryEntry>,
    entry: BridgeTelemetryEntry,
) {
    while deque.len() >= BRIDGE_TELEMETRY_CAPACITY {
        deque.pop_front();
    }
    deque.push_back(entry);
}

fn record_bridge_telemetry(entry: BridgeTelemetryEntry) {
    let mut guard = global_bridge_telemetry()
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    record_telemetry_into(&mut guard, entry);
}

fn build_telemetry_snapshot(
    deque: &VecDeque<BridgeTelemetryEntry>,
) -> BridgeTelemetrySnapshot {
    let total_requests = deque.len();
    let reused_connections = deque.iter().filter(|e| e.reused_conn).count();
    let reuse_rate_pct = if total_requests == 0 {
        0.0
    } else {
        ((reused_connections as f64 * 100.0 / total_requests as f64) * 10.0).round() / 10.0
    };
    let avg_elapsed_ms = if total_requests == 0 {
        0.0
    } else {
        let total_elapsed: u128 = deque.iter().map(|e| u128::from(e.elapsed_ms)).sum();
        (((total_elapsed as f64) / (total_requests as f64)) * 10.0).round() / 10.0
    };
    let recent: Vec<BridgeTelemetryEntry> = deque.iter().rev().cloned().collect();
    BridgeTelemetrySnapshot {
        ok: true,
        total_requests,
        reused_connections,
        reuse_rate_pct,
        avg_elapsed_ms,
        recent,
    }
}

#[tauri::command]
fn get_bridge_telemetry() -> Result<String, String> {
    let guard = global_bridge_telemetry()
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let snapshot = build_telemetry_snapshot(&guard);
    serde_json::to_string(&snapshot)
        .map_err(|e| format!("Failed to serialize bridge telemetry: {e}"))
}

fn configure_bridge_stream(stream: &TcpStream) {
    let _ = stream.set_nodelay(true);
    let _ = stream.set_read_timeout(Some(BRIDGE_READ_TIMEOUT));
    let _ = stream.set_write_timeout(Some(BRIDGE_WRITE_TIMEOUT));
}

fn connect_fresh_bridge_stream(addr: SocketAddr, addr_label: &str) -> Result<TcpStream, String> {
    let stream = TcpStream::connect_timeout(&addr, BRIDGE_CONNECT_TIMEOUT).map_err(|e| {
        format!(
            "Không kết nối được FM27 ({addr_label}): {e}. Hãy mở FM27 và đảm bảo FM27StudioBridge.dll đã được nạp."
        )
    })?;
    configure_bridge_stream(&stream);
    Ok(stream)
}

#[derive(Debug)]
struct BridgeExecSuccess {
    status_code: u16,
    body: String,
    reused_conn: bool,
}

#[derive(Debug)]
struct BridgeExecError {
    status_code: u16,
    reused_conn: bool,
    message: String,
}

fn execute_bridge_request_with_pool(
    pool: &BridgeConnectionPool,
    addr: SocketAddr,
    addr_label: &str,
    req_bytes: &[u8],
) -> Result<BridgeExecSuccess, BridgeExecError> {
    if let Some(mut stream) = pool.checkout_idle() {
        configure_bridge_stream(&stream);
        let write_res = stream.write_all(req_bytes).and_then(|_| stream.flush());
        if write_res.is_ok() {
            match read_http_response_detailed(&mut stream, BRIDGE_READ_TIMEOUT) {
                Ok(meta) => {
                    if meta.reusable {
                        pool.checkin(stream);
                    }
                    if meta.status_code >= 400 {
                        return Err(BridgeExecError {
                            status_code: meta.status_code,
                            reused_conn: true,
                            message: format!(
                                "FM27 Bridge trả về HTTP {}: {}",
                                meta.status_code, meta.body
                            ),
                        });
                    }
                    return Ok(BridgeExecSuccess {
                        status_code: meta.status_code,
                        body: meta.body,
                        reused_conn: true,
                    });
                }
                Err(HttpReadError::StaleBeforeHeaders(_)) => {
                    // Stale idle socket closed before sending any bytes: discard and retry once on a fresh socket.
                    drop(stream);
                }
                Err(HttpReadError::Fatal(msg)) => {
                    drop(stream);
                    return Err(BridgeExecError {
                        status_code: 0,
                        reused_conn: true,
                        message: msg,
                    });
                }
            }
        } else {
            // Reused socket failed during write/flush: discard stale socket and retry once on a fresh socket.
            drop(stream);
        }
    }

    let mut stream = connect_fresh_bridge_stream(addr, addr_label).map_err(|msg| {
        BridgeExecError {
            status_code: 0,
            reused_conn: false,
            message: msg,
        }
    })?;

    stream
        .write_all(req_bytes)
        .and_then(|_| stream.flush())
        .map_err(|e| BridgeExecError {
            status_code: 0,
            reused_conn: false,
            message: format!("Gửi yêu cầu tới FM27 thất bại: {e}"),
        })?;

    let meta = read_http_response_detailed(&mut stream, BRIDGE_READ_TIMEOUT).map_err(|err| {
        BridgeExecError {
            status_code: 0,
            reused_conn: false,
            message: err.into_message(),
        }
    })?;

    if meta.reusable {
        pool.checkin(stream);
    }

    if meta.status_code >= 400 {
        return Err(BridgeExecError {
            status_code: meta.status_code,
            reused_conn: false,
            message: format!("FM27 Bridge trả về HTTP {}: {}", meta.status_code, meta.body),
        });
    }

    Ok(BridgeExecSuccess {
        status_code: meta.status_code,
        body: meta.body,
        reused_conn: false,
    })
}

fn bridge_request_sync(
    method: String,
    path: String,
    body: Option<String>,
) -> Result<String, String> {
    let started = Instant::now();
    let telemetry_method = normalize_telemetry_method(&method);
    let telemetry_path = normalize_telemetry_path(&path);

    let req = match build_bridge_http_request(&method, &path, body.as_deref()) {
        Ok(r) => r,
        Err(err) => {
            record_bridge_telemetry(BridgeTelemetryEntry {
                method: telemetry_method,
                path: telemetry_path,
                status_code: 0,
                elapsed_ms: started.elapsed().as_millis().min(u128::from(u64::MAX)) as u64,
                reused_conn: false,
                ok: false,
                error: Some(truncate_chars(&err, BRIDGE_TELEMETRY_MAX_ERROR_CHARS)),
                timestamp_ms: now_unix_ms(),
            });
            return Err(err);
        }
    };

    let addr: SocketAddr = match BRIDGE_ADDR.parse() {
        Ok(a) => a,
        Err(e) => {
            let err = format!("Invalid bridge address: {e}");
            record_bridge_telemetry(BridgeTelemetryEntry {
                method: telemetry_method,
                path: telemetry_path,
                status_code: 0,
                elapsed_ms: started.elapsed().as_millis().min(u128::from(u64::MAX)) as u64,
                reused_conn: false,
                ok: false,
                error: Some(truncate_chars(&err, BRIDGE_TELEMETRY_MAX_ERROR_CHARS)),
                timestamp_ms: now_unix_ms(),
            });
            return Err(err);
        }
    };

    match execute_bridge_request_with_pool(global_bridge_pool(), addr, BRIDGE_ADDR, req.as_bytes())
    {
        Ok(res) => {
            record_bridge_telemetry(BridgeTelemetryEntry {
                method: telemetry_method,
                path: telemetry_path,
                status_code: res.status_code,
                elapsed_ms: started.elapsed().as_millis().min(u128::from(u64::MAX)) as u64,
                reused_conn: res.reused_conn,
                ok: true,
                error: None,
                timestamp_ms: now_unix_ms(),
            });
            Ok(res.body)
        }
        Err(err) => {
            record_bridge_telemetry(BridgeTelemetryEntry {
                method: telemetry_method,
                path: telemetry_path,
                status_code: err.status_code,
                elapsed_ms: started.elapsed().as_millis().min(u128::from(u64::MAX)) as u64,
                reused_conn: err.reused_conn,
                ok: false,
                error: Some(truncate_chars(&err.message, BRIDGE_TELEMETRY_MAX_ERROR_CHARS)),
                timestamp_ms: now_unix_ms(),
            });
            Err(err.message)
        }
    }
}

#[tauri::command]
fn get_platform() -> String {
    std::env::consts::OS.to_string()
}

#[tauri::command]
fn set_window_theme(window: tauri::WebviewWindow, dark: bool) -> Result<(), String> {
    let (r, g, b) = if dark { DARK_BG_RGB } else { LIGHT_BG_RGB };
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
    #[cfg(target_os = "windows")]
    apply_windows_borderless_dwm(&window, Some(dark));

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
) -> Result<(), String> {
    let mut errors = Vec::new();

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
            HUD_MIN_WIDTH,
            HUD_MIN_HEIGHT,
        ))) {
            eprintln!("[FM27 Studio] Failed to update HUD min window size: {e}");
            errors.push(format!("Failed to update HUD min window size: {e}"));
        }

        if let Err(e) = window.set_size(tauri::LogicalSize::new(HUD_WIDTH, HUD_HEIGHT)) {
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
                compute_hud_position(work_area, HUD_WIDTH, HUD_HEIGHT, HUD_MARGIN);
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

    #[cfg(target_os = "windows")]
    apply_windows_borderless_dwm(&window, None);

    if errors.is_empty() {
        Ok(())
    } else {
        Err(errors.join("; "))
    }
}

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

fn atomic_write_string(path: &Path, content: &str) -> Result<(), String> {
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
struct StorageFileHealth {
    name: String,
    exists: bool,
    size_bytes: u64,
    backup_count: usize,
    modified_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct StorageHealthReport {
    ok: bool,
    data_dir: String,
    stores: Vec<StorageFileHealth>,
}

fn collect_storage_health(dir: &Path) -> StorageHealthReport {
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

#[tauri::command]
async fn get_storage_health(app: AppHandle) -> Result<String, String> {
    run_blocking("Storage health", move || {
        let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let dir = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("Failed to resolve app data dir: {e}"))?;
        let report = collect_storage_health(&dir);
        serde_json::to_string(&report)
            .map_err(|e| format!("Failed to serialize storage health: {e}"))
    })
    .await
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

fn sanitize_export_filename(filename: &str) -> String {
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

    let stem_raw =
        if cleaned.len() >= 5 && cleaned.as_bytes()[cleaned.len() - 5..].eq_ignore_ascii_case(b".json") {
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

#[tauri::command]
async fn export_json_file(
    app: AppHandle,
    filename: String,
    content: String,
) -> Result<String, String> {
    run_blocking("Export JSON", move || {
        serde_json::from_str::<serde_json::Value>(&content)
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

        let saved_path =
            export_json_to_candidates(&dir_candidates, &filename, &content, resolve_errors)?;
        Ok(saved_path.to_string_lossy().into_owned())
    })
    .await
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

#[tauri::command]
async fn load_presets(app: AppHandle) -> Result<Vec<PresetItem>, String> {
    run_blocking("Load presets", move || {
        let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let path = app_data_file(&app, "presets.json")?;
        load_presets_unlocked(&path)
    })
    .await
}

#[tauri::command]
async fn save_preset(app: AppHandle, preset: PresetItem) -> Result<Vec<PresetItem>, String> {
    run_blocking("Save preset", move || {
        let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let path = app_data_file(&app, "presets.json")?;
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
    })
    .await
}

#[tauri::command]
async fn delete_preset(app: AppHandle, id: String) -> Result<Vec<PresetItem>, String> {
    run_blocking("Delete preset", move || {
        let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let path = app_data_file(&app, "presets.json")?;
        let mut items = load_presets_unlocked(&path)?;
        items.retain(|p| p.id != id);
        let json =
            serde_json::to_string_pretty(&items).map_err(|e| format!("Serialize error: {e}"))?;
        atomic_write_with_rolling_backup(&path, &json)?;
        Ok(items)
    })
    .await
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

fn load_json_store(app: &AppHandle, file_name: &str, default_json: &str) -> Result<String, String> {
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

fn save_json_store(
    app: &AppHandle,
    file_name: &str,
    json: &str,
    expected_default: &str,
) -> Result<(), String> {
    save_json_store_with(file_name, json, expected_default, || {
        app_data_file(app, file_name)
    })
}

#[tauri::command]
async fn load_vault(app: AppHandle) -> Result<String, String> {
    run_blocking("Load vault", move || {
        load_json_store(&app, "vault.json", "[]")
    })
    .await
}

#[tauri::command]
async fn save_vault(app: AppHandle, json: String) -> Result<(), String> {
    run_blocking("Save vault", move || {
        save_json_store(&app, "vault.json", &json, "[]")
    })
    .await
}

#[tauri::command]
async fn load_action_log(app: AppHandle) -> Result<String, String> {
    run_blocking("Load action log", move || {
        load_json_store(&app, "action_log.json", "[]")
    })
    .await
}

#[tauri::command]
async fn save_action_log(app: AppHandle, json: String) -> Result<(), String> {
    run_blocking("Save action log", move || {
        save_json_store(&app, "action_log.json", &json, "[]")
    })
    .await
}

#[tauri::command]
async fn load_freezes(app: AppHandle) -> Result<String, String> {
    run_blocking("Load freezes", move || {
        load_json_store(&app, "freezes.json", "[]")
    })
    .await
}

#[tauri::command]
async fn save_freezes(app: AppHandle, json: String) -> Result<(), String> {
    run_blocking("Save freezes", move || {
        save_json_store(&app, "freezes.json", &json, "[]")
    })
    .await
}

#[tauri::command]
async fn load_settings(app: AppHandle) -> Result<String, String> {
    run_blocking("Load settings", move || {
        load_json_store(&app, "settings.json", "{}")
    })
    .await
}

#[tauri::command]
async fn save_settings(app: AppHandle, json: String) -> Result<(), String> {
    run_blocking("Save settings", move || {
        save_json_store(&app, "settings.json", &json, "{}")
    })
    .await
}

#[tauri::command]
async fn load_dev_snapshots(app: AppHandle) -> Result<String, String> {
    run_blocking("Load dev snapshots", move || {
        load_json_store(&app, DEV_SNAPSHOTS_FILE, DEV_SNAPSHOTS_DEFAULT)
    })
    .await
}

#[tauri::command]
async fn save_dev_snapshots(app: AppHandle, json: String) -> Result<(), String> {
    run_blocking("Save dev snapshots", move || {
        save_json_store(&app, DEV_SNAPSHOTS_FILE, &json, DEV_SNAPSHOTS_DEFAULT)
    })
    .await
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
        {
            let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
            let path = app_data_file(&app, ASSET_PATHS_FILE)?;
            save_asset_path_config_to_path(&path, &config)?;
        }
        game_assets::set_path_config(config);
        Ok(game_assets::rescan_assets())
    })
    .await
}

#[tauri::command]
async fn rescan_game_assets(app: AppHandle) -> Result<game_assets::AssetStatus, String> {
    run_blocking("Rescan game assets", move || {
        let loaded_opt = {
            let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
            app_data_file(&app, ASSET_PATHS_FILE)
                .ok()
                .filter(|p| p.exists())
                .and_then(|p| load_asset_path_config_from_path(&p).ok())
        };
        if let Some(cfg) = loaded_opt {
            game_assets::set_path_config(cfg);
        }
        Ok(game_assets::rescan_assets())
    })
    .await
}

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

#[cfg(target_os = "windows")]
fn pick_folder_dialog_sync(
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
fn pick_folder_dialog_sync(
    _title: Option<String>,
    _initial_dir: Option<String>,
) -> Result<Option<String>, String> {
    Ok(None)
}

#[tauri::command]
async fn pick_folder_dialog(
    title: Option<String>,
    initial_dir: Option<String>,
) -> Result<Option<String>, String> {
    run_blocking("Pick folder dialog", move || {
        pick_folder_dialog_sync(title, initial_dir)
    })
    .await
}

pub fn run_headless_asset_server() {
    game_assets::serve_local_image_server_blocking();
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let Some(single_instance_guard) = SingleInstanceGuard::try_acquire() else {
        return;
    };

    tauri::Builder::default()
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
            let initial_asset_config = {
                let _guard = STORAGE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
                match app_data_file(app.handle(), ASSET_PATHS_FILE)
                    .and_then(|path| load_asset_path_config_from_path(&path))
                {
                    Ok(cfg) => cfg,
                    Err(e) => {
                        eprintln!("[FM27 Studio] Failed to load {ASSET_PATHS_FILE}: {e}");
                        game_assets::AssetPathConfig::default()
                    }
                }
            };
            game_assets::set_path_config(initial_asset_config);
            game_assets::warm_index_background();
            game_assets::start_local_image_server();
            #[cfg(target_os = "macos")]
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.set_decorations(true);
                let _ = win.set_title_bar_style(tauri::TitleBarStyle::Overlay);
                let _ = win.set_title("");
            }
            #[cfg(target_os = "windows")]
            if let Some(win) = app.get_webview_window("main") {
                apply_windows_borderless_dwm(&win, Some(true));
            }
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
            save_dev_snapshots
        ])
        .run(tauri::generate_context!())
        .expect("error while running FM27 Studio");

    drop(single_instance_guard);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;

    fn temp_test_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "fm27_studio_test_{tag}_{}_{}",
            std::process::id(),
            TMP_COUNTER.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&dir).expect("create test dir");
        dir
    }

    struct ChunkedMockReader<'a> {
        chunks: Vec<&'a [u8]>,
        idx: usize,
        fail_after_exhausted: bool,
    }

    impl<'a> Read for ChunkedMockReader<'a> {
        fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
            if self.idx >= self.chunks.len() {
                if self.fail_after_exhausted {
                    return Err(std::io::Error::new(
                        ErrorKind::TimedOut,
                        "stream should not have waited for EOF",
                    ));
                }
                return Ok(0);
            }
            let src = self.chunks[self.idx];
            self.idx += 1;
            let len = src.len().min(buf.len());
            buf[..len].copy_from_slice(&src[..len]);
            Ok(len)
        }
    }

    impl TimeoutRead for ChunkedMockReader<'_> {}

    struct SlowTrickleReader {
        data: Vec<u8>,
        offset: usize,
        delay_per_read: Duration,
        recorded_timeouts: Vec<Duration>,
    }

    impl Read for SlowTrickleReader {
        fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
            thread::sleep(self.delay_per_read);
            if self.offset >= self.data.len() {
                return Ok(0);
            }
            buf[0] = self.data[self.offset];
            self.offset += 1;
            Ok(1)
        }
    }

    impl TimeoutRead for SlowTrickleReader {
        fn set_remaining_read_timeout(&mut self, timeout: Duration) -> std::io::Result<()> {
            self.recorded_timeouts.push(timeout);
            Ok(())
        }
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
        assert_eq!(
            recovered[1].entries.as_ref().unwrap()[0].value,
            "20"
        );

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
        assert!(is_retryable_rename_error(&std::io::Error::from_raw_os_error(5)));
        assert!(is_retryable_rename_error(&std::io::Error::from_raw_os_error(32)));
        assert!(is_retryable_rename_error(&std::io::Error::from_raw_os_error(33)));
        assert!(is_retryable_rename_error(&std::io::Error::from_raw_os_error(183)));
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
    fn http_header_and_chunked_parsing() {
        let (code, cl, chunked) = parse_http_headers(
            b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 12\r\n",
        )
        .unwrap();
        assert_eq!((code, cl, chunked), (200, Some(12), false));

        let (code2, cl2, chunked2) =
            parse_http_headers(b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n").unwrap();
        assert_eq!((code2, cl2, chunked2), (200, None, true));

        let decoded = try_decode_chunked(b"5\r\nhello\r\n6\r\n world\r\n0\r\n\r\n")
            .unwrap()
            .expect("chunked body should be complete");
        assert_eq!(decoded, b"hello world");
    }

    #[test]
    fn http_100_continue_followed_by_200_ok() {
        let wire = b"HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200 OK\r\nContent-Length: 11\r\n\r\n{\"ok\":true}";
        let mut cursor = Cursor::new(&wire[..]);
        let (status, body) = read_http_response(&mut cursor).expect("should parse final 200");
        assert_eq!(status, 200);
        assert_eq!(body, "{\"ok\":true}");

        // Also test split across multiple reads (100 Continue + 103 Early Hints + 200 OK).
        let mut split_reader = ChunkedMockReader {
            chunks: vec![
                b"HTTP/1.1 100 Con",
                b"tinue\r\n\r\nHTTP/1.1 103 Early Hints\r\nLink: </a.js>\r\n\r\n",
                b"HTTP/1.1 200 OK\r\nContent-Length: 7\r\n\r\n{\"a\":1}",
            ],
            idx: 0,
            fail_after_exhausted: true,
        };
        let (status2, body2) = read_http_response(&mut split_reader).expect("split 1xx -> 200");
        assert_eq!(status2, 200);
        assert_eq!(body2, "{\"a\":1}");
    }

    #[test]
    fn chunked_complete_vs_incomplete_and_no_eof_hang() {
        // Incomplete cases must return Ok(None)
        assert_eq!(try_decode_chunked(b"").unwrap(), None);
        assert_eq!(try_decode_chunked(b"5\r\nhel").unwrap(), None);
        assert_eq!(try_decode_chunked(b"5\r\nhello").unwrap(), None);
        assert_eq!(try_decode_chunked(b"5\r\nhello\r").unwrap(), None);
        assert_eq!(try_decode_chunked(b"5\r\nhello\r\n").unwrap(), None);
        assert_eq!(try_decode_chunked(b"5\r\nhello\r\n0\r\n").unwrap(), None);
        assert_eq!(
            try_decode_chunked(b"5\r\nhello\r\n0\r\nX-Trailer: 1\r\n").unwrap(),
            None
        );

        // Complete cases (with extension and trailer) must return Ok(Some(...)),
        // and EVERY proper prefix must cleanly report Ok(None).
        let framed = b"5;ext=foo\r\nhello\r\n6\r\n world\r\n0;done=1\r\nX-Trailer: 1\r\n\r\n";
        for cut in 0..framed.len() {
            assert_eq!(
                try_decode_chunked(&framed[..cut]).unwrap(),
                None,
                "prefix len {cut} should be incomplete"
            );
        }
        assert_eq!(
            try_decode_chunked(framed).unwrap(),
            Some(b"hello world".to_vec())
        );

        // Malformed cases must return Err
        assert!(try_decode_chunked(b"xyz\r\nhello\r\n0\r\n\r\n").is_err());
        assert!(try_decode_chunked(b"+5\r\nhello\r\n0\r\n\r\n").is_err());
        assert!(try_decode_chunked(b"5\r\nhelloXX0\r\n\r\n").is_err());
        assert!(try_decode_chunked(b"ffffffffffffffff\r\nabc\r\n").is_err());

        // Verify read_http_response breaks immediately upon receiving terminal 0\r\n\r\n
        // without performing another read() (which would time out after 35s on keep-alive).
        let mut reader = ChunkedMockReader {
            chunks: vec![
                b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n4\r\n{\"a\"",
                b"\r\n3\r\n:1}\r\n0\r\n\r\n",
            ],
            idx: 0,
            fail_after_exhausted: true,
        };
        let (status, body) =
            read_http_response(&mut reader).expect("chunked response must finish immediately");
        assert_eq!(status, 200);
        assert_eq!(body, "{\"a\":1}");
    }

    #[test]
    fn chunked_decoder_incremental_1byte_uppercase_extensions_trailers_and_cap() {
        // Uppercase hex ("A" = 10, "10" = 16), extensions, multiple trailers, fed 1 byte at a time.
        let wire = concat!(
            "A;foo=bar;baz=1\r\n",
            "0123456789\r\n",
            "10;UPPER=HEX\r\n",
            "ABCDEFGHIJKLMNOP\r\n",
            "0;final=yes\r\n",
            "X-Checksum: deadbeef\r\n",
            "X-Second-Trailer: ok\r\n",
            "\r\n"
        )
        .as_bytes();

        let mut decoder = ChunkedDecoder::new();
        let mut prev_pos = 0usize;
        for end in 1..wire.len() {
            let done = decoder
                .decode(&wire[..end])
                .expect("prefix should decode cleanly");
            assert!(!done, "prefix of len {end} must not be done yet");
            assert!(
                decoder.pos >= prev_pos,
                "decoder pos must be strictly monotonic"
            );
            prev_pos = decoder.pos;
        }
        assert!(decoder.decode(wire).expect("final byte completes decoding"));
        assert_eq!(decoder.pos, wire.len());
        assert_eq!(decoder.into_output(), b"0123456789ABCDEFGHIJKLMNOP");

        // Arbitrary chunk splits across read_http_response (splitting inside \r\n and hex digits).
        let full_http = concat!(
            "HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n",
            "B;ext=1\r\n{\"ok\":true}\r\n0\r\nX-End: 1\r\n\r\n"
        )
        .as_bytes();
        let mut pieces: Vec<&[u8]> = Vec::new();
        let mut i = 0;
        let step_pattern = [7, 1, 2, 1, 3, 1, 1, 5, 1, 2, 1, 1];
        let mut step_idx = 0;
        while i < full_http.len() {
            let step = step_pattern[step_idx % step_pattern.len()];
            let next = (i + step).min(full_http.len());
            pieces.push(&full_http[i..next]);
            i = next;
            step_idx += 1;
        }
        let mut split_reader = ChunkedMockReader {
            chunks: pieces,
            idx: 0,
            fail_after_exhausted: true,
        };
        let (status, body) =
            read_http_response(&mut split_reader).expect("arbitrary chunk split must succeed");
        assert_eq!(status, 200);
        assert_eq!(body, r#"{"ok":true}"#);

        // Size cap enforcement: single oversized chunk header exceeding MAX_RESPONSE_BYTES.
        let oversized_header = format!("{:X}\r\n", MAX_RESPONSE_BYTES + 1);
        let mut cap_decoder = ChunkedDecoder::new();
        assert!(cap_decoder.decode(oversized_header.as_bytes()).is_err());

        // Size cap enforcement: multi-chunk cumulative cap via with_max_bytes.
        let mut small_cap = ChunkedDecoder::with_max_bytes(10);
        assert!(!small_cap.decode(b"6\r\n123456\r\n").unwrap());
        assert!(small_cap.decode(b"6\r\n123456\r\n5\r\nabcde\r\n").is_err());

        // Bare LF in size line or trailer must be rejected.
        let mut bad_lf = ChunkedDecoder::new();
        assert!(bad_lf.decode(b"5\nhello\r\n0\r\n\r\n").is_err());
        let mut bad_trailer_lf = ChunkedDecoder::new();
        assert!(bad_trailer_lf.decode(b"0\r\nX-A: 1\n\r\n").is_err());
    }

    #[test]
    fn read_http_response_enforces_total_deadline_on_slow_trickle() {
        let wire = b"HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\n01234567890123456789012345678901234567890123456789"
            .to_vec();
        let mut trickle = SlowTrickleReader {
            data: wire,
            offset: 0,
            delay_per_read: Duration::from_millis(10),
            recorded_timeouts: Vec::new(),
        };
        let err = read_http_response_with_timeout(&mut trickle, Duration::from_millis(45))
            .expect_err("slow trickle must time out once total deadline elapses");
        assert!(err.contains("Hết thời gian chờ phản hồi"));
        assert!(trickle.recorded_timeouts.len() >= 2);
        assert!(
            trickle.recorded_timeouts.last().unwrap()
                < trickle.recorded_timeouts.first().unwrap(),
            "remaining read timeout must decrease across iterations"
        );
    }

    #[test]
    fn malformed_content_length_is_rejected() {
        assert!(
            parse_http_headers(b"HTTP/1.1 200 OK\r\nContent-Length: abc\r\n").is_err()
        );
        assert!(
            parse_http_headers(b"HTTP/1.1 200 OK\r\nContent-Length: -5\r\n").is_err()
        );
        assert!(
            parse_http_headers(b"HTTP/1.1 200 OK\r\nContent-Length: +10\r\n").is_err()
        );
        assert!(
            parse_http_headers(b"HTTP/1.1 200 OK\r\nContent-Length: \r\n").is_err()
        );
        assert!(
            parse_http_headers(
                b"HTTP/1.1 200 OK\r\nContent-Length: 5\r\nContent-Length: 10\r\n"
            )
            .is_err()
        );
        assert!(
            parse_http_headers(
                b"HTTP/1.1 200 OK\r\nContent-Length: 999999999999999999999999999999\r\n"
            )
            .is_err()
        );
    }

    #[test]
    fn path_crlf_injection_and_strict_validation() {
        // CRLF, NUL, DEL, control chars, spaces, tabs, raw non-ASCII UTF-8 must all be rejected.
        assert!(build_bridge_http_request("GET", "/api/status\r\nX-Injected: 1", None).is_err());
        assert!(build_bridge_http_request("GET", "/api/status\nEvil: 1", None).is_err());
        assert!(build_bridge_http_request("GET", "/api/status\rEvil: 1", None).is_err());
        assert!(build_bridge_http_request("GET", "/api/status\0", None).is_err());
        assert!(build_bridge_http_request("GET", "/api/status HTTP/1.1", None).is_err());
        assert!(build_bridge_http_request("GET", "/api/status\t1", None).is_err());
        assert!(build_bridge_http_request("GET", "/api/status\x7f", None).is_err());
        assert!(build_bridge_http_request("GET", "/api/scan?query=Nguyễn", None).is_err());
        assert!(build_bridge_http_request("GET\r\n", "/api/status", None).is_err());

        // Path traversal and non-whitelisted routes must be rejected.
        assert!(build_bridge_http_request("GET", "/api/../secret", None).is_err());
        assert!(build_bridge_http_request("GET", "/api/entity/..", None).is_err());
        assert!(build_bridge_http_request("GET", "/api/%2e%2e/secret", None).is_err());
        assert!(build_bridge_http_request("GET", "/api/..\\secret", None).is_err());
        assert!(build_bridge_http_request("GET", "/spy-log", None).is_err());
        assert!(build_bridge_http_request("GET", "/api", None).is_err());
        assert!(build_bridge_http_request("GET", "/status2", None).is_err());
        assert!(build_bridge_http_request("GET", "//api/status", None).is_err());

        // Also ensure bridge_request_sync fails immediately on CRLF injection before connecting.
        let err = bridge_request_sync(
            "GET".to_string(),
            "/api/status\r\nHost: evil.local".to_string(),
            None,
        )
        .unwrap_err();
        assert!(err.contains("Đường dẫn yêu cầu HTTP không hợp lệ"));

        // Valid routes including percent-encoded Vietnamese query strings must be accepted.
        let root_req = build_bridge_http_request("GET", "/", None).expect("root path valid");
        assert!(root_req.starts_with("GET / HTTP/1.1\r\n"));

        let status_req =
            build_bridge_http_request("GET", "/status", None).expect("/status path valid");
        assert!(status_req.starts_with("GET /status HTTP/1.1\r\n"));

        let valid = build_bridge_http_request("GET", "api/status", None).expect("valid request");
        assert!(valid.starts_with("GET /api/status HTTP/1.1\r\n"));

        let vn_path =
            "/api/scan?type=person&start=0&count=50&query=Nguy%E1%BB%85n%20Quang%20H%E1%BA%A3i";
        let vn_req = build_bridge_http_request("GET", vn_path, None)
            .expect("percent-encoded Vietnamese query must be valid");
        assert!(vn_req.starts_with(&format!("GET {vn_path} HTTP/1.1\r\n")));

        // ".." in query parameter value (after '?') is not path traversal and must remain allowed.
        assert!(build_bridge_http_request("GET", "/api/scan?query=a..b", None).is_ok());
    }

    #[test]
    fn header_size_cap_is_enforced() {
        let oversized = vec![b'A'; MAX_HEADER_BYTES + 128];
        let mut cursor = Cursor::new(oversized);
        assert!(read_http_response(&mut cursor).is_err());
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
        assert_eq!((cw, ch, cpos, cmax), (1060.0, 700.0, Some((-1920, 40)), false));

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
            TMP_COUNTER.fetch_add(1, Ordering::Relaxed)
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
    fn keepalive_http_request_builder_and_connection_close_header_detection() {
        // Default builder uses HTTP/1.1 keep-alive for both GET and POST requests.
        let get_req = build_bridge_http_request("GET", "/api/status", None).unwrap();
        assert!(get_req.contains("Connection: keep-alive\r\n"));
        assert!(!get_req.contains("Connection: close\r\n"));

        let post_req =
            build_bridge_http_request("POST", "/api/write", Some(r#"{"id":1}"#)).unwrap();
        assert!(post_req.contains("Connection: keep-alive\r\n"));
        assert!(post_req.contains("Content-Length: 8\r\n"));
        assert!(post_req.ends_with("\r\n\r\n{\"id\":1}"));

        // Explicit keep_alive = false emits Connection: close.
        let close_req =
            build_bridge_http_request_with_keepalive("GET", "/api/status", None, false).unwrap();
        assert!(close_req.contains("Connection: close\r\n"));

        // Detailed header parsing: HTTP/1.1 defaults to keep-alive unless Connection: close is present.
        let h1 = parse_http_headers_detailed(
            b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 11\r\n",
        )
        .unwrap();
        assert_eq!(h1.status_code, 200);
        assert_eq!(h1.content_length, Some(11));
        assert!(!h1.is_chunked);
        assert!(!h1.connection_close);

        let h2 = parse_http_headers_detailed(
            b"HTTP/1.1 200 OK\r\nConnection: keep-alive\r\nTransfer-Encoding: chunked\r\n",
        )
        .unwrap();
        assert!(h2.is_chunked);
        assert_eq!(h2.content_length, None);
        assert!(!h2.connection_close);

        let h3 = parse_http_headers_detailed(
            b"HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: 2\r\n",
        )
        .unwrap();
        assert!(h3.connection_close);

        let h4 = parse_http_headers_detailed(
            b"HTTP/1.1 200 OK\r\nConnection: keep-alive, CLOSE\r\nContent-Length: 2\r\n",
        )
        .unwrap();
        assert!(h4.connection_close);

        let h5 = parse_http_headers_detailed(b"HTTP/1.0 200 OK\r\nContent-Length: 2\r\n").unwrap();
        assert!(h5.connection_close);

        // Response reusability checks: clean Content-Length & chunked are reusable;
        // Connection: close, HTTP/1.0, EOF-delimited, and trailing leftover bytes are NOT reusable.
        let mut clean_cl = ChunkedMockReader {
            chunks: vec![b"HTTP/1.1 200 OK\r\nContent-Length: 11\r\n\r\n{\"ok\":true}"],
            idx: 0,
            fail_after_exhausted: true,
        };
        let meta_cl = read_http_response_detailed(&mut clean_cl, Duration::from_secs(5)).unwrap();
        assert_eq!(meta_cl.status_code, 200);
        assert_eq!(meta_cl.body, "{\"ok\":true}");
        assert!(meta_cl.reusable);

        let mut clean_chunked = ChunkedMockReader {
            chunks: vec![
                b"HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n7\r\n{\"a\":1}\r\n0\r\n\r\n",
            ],
            idx: 0,
            fail_after_exhausted: true,
        };
        let meta_chunked =
            read_http_response_detailed(&mut clean_chunked, Duration::from_secs(5)).unwrap();
        assert!(meta_chunked.reusable);

        let mut trailing_cl = ChunkedMockReader {
            chunks: vec![b"HTTP/1.1 200 OK\r\nContent-Length: 7\r\n\r\n{\"a\":1}EXTRA"],
            idx: 0,
            fail_after_exhausted: true,
        };
        let meta_trailing =
            read_http_response_detailed(&mut trailing_cl, Duration::from_secs(5)).unwrap();
        assert_eq!(meta_trailing.body, "{\"a\":1}");
        assert!(!meta_trailing.reusable);

        let mut server_close = ChunkedMockReader {
            chunks: vec![b"HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: 7\r\n\r\n{\"a\":1}"],
            idx: 0,
            fail_after_exhausted: true,
        };
        let meta_close =
            read_http_response_detailed(&mut server_close, Duration::from_secs(5)).unwrap();
        assert!(!meta_close.reusable);

        let mut eof_delimited = Cursor::new(b"HTTP/1.1 200 OK\r\n\r\n{\"eof\":true}".to_vec());
        let meta_eof =
            read_http_response_detailed(&mut eof_delimited, Duration::from_secs(5)).unwrap();
        assert_eq!(meta_eof.body, "{\"eof\":true}");
        assert!(!meta_eof.reusable);

        // Immediate 0-byte EOF classifies as StaleBeforeHeaders for transparent retry.
        let mut empty_stream = Cursor::new(Vec::<u8>::new());
        assert!(matches!(
            read_http_response_detailed(&mut empty_stream, Duration::from_secs(5)),
            Err(HttpReadError::StaleBeforeHeaders(_))
        ));
    }

    #[test]
    fn bridge_connection_pool_reuses_tcp_socket_and_retries_stale_eof() {
        use std::net::TcpListener;
        use std::sync::atomic::AtomicUsize;
        use std::sync::mpsc;
        use std::sync::Arc;

        fn read_one_http_request(stream: &mut TcpStream) -> bool {
            let mut buf = Vec::new();
            let mut chunk = [0u8; 1024];
            let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
            loop {
                match stream.read(&mut chunk) {
                    Ok(0) => return false,
                    Ok(n) => {
                        buf.extend_from_slice(&chunk[..n]);
                        if buf.windows(4).any(|w| w == b"\r\n\r\n") {
                            return true;
                        }
                    }
                    Err(_) => return false,
                }
            }
        }

        fn send_json(stream: &mut TcpStream, body: &str, close: bool) {
            let conn = if close { "close" } else { "keep-alive" };
            let resp = format!(
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: {conn}\r\n\r\n{body}",
                body.len()
            );
            stream.write_all(resp.as_bytes()).expect("write response");
            stream.flush().expect("flush response");
        }

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind ephemeral loopback port");
        let addr = listener.local_addr().unwrap();
        let addr_label = addr.to_string();
        let accepted = Arc::new(AtomicUsize::new(0));
        let accepted_srv = Arc::clone(&accepted);
        let (closed_tx, closed_rx) = mpsc::channel::<()>();

        let server = thread::spawn(move || {
            // Connection 1: serves 2 keep-alive requests on the SAME TCP socket, then drops idle socket.
            let (mut s1, _) = listener.accept().expect("accept conn 1");
            accepted_srv.fetch_add(1, Ordering::SeqCst);
            assert!(read_one_http_request(&mut s1));
            send_json(&mut s1, r#"{"conn":1,"req":1}"#, false);
            assert!(read_one_http_request(&mut s1));
            send_json(&mut s1, r#"{"conn":1,"req":2}"#, false);
            let _ = s1.shutdown(std::net::Shutdown::Both);
            drop(s1);
            let _ = closed_tx.send(());

            // Connection 2: serves request 3 (keep-alive), then request 4 with Connection: close.
            let (mut s2, _) = listener.accept().expect("accept conn 2");
            accepted_srv.fetch_add(1, Ordering::SeqCst);
            assert!(read_one_http_request(&mut s2));
            send_json(&mut s2, r#"{"conn":2,"req":3}"#, false);
            assert!(read_one_http_request(&mut s2));
            send_json(&mut s2, r#"{"conn":2,"req":4}"#, true);
            drop(s2);

            // Connection 3: serves request 5 cleanly, then sends partial bytes + EOF on request 6.
            let (mut s3, _) = listener.accept().expect("accept conn 3");
            accepted_srv.fetch_add(1, Ordering::SeqCst);
            assert!(read_one_http_request(&mut s3));
            send_json(&mut s3, r#"{"conn":3,"req":5}"#, false);
            assert!(read_one_http_request(&mut s3));
            s3.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\npartial")
                .expect("write partial");
            let _ = s3.flush();
            let _ = s3.shutdown(std::net::Shutdown::Both);
            drop(s3);
        });

        let pool = BridgeConnectionPool::new(BRIDGE_POOL_MAX_IDLE, BRIDGE_POOL_IDLE_TTL);
        let req = build_bridge_http_request("GET", "/api/status", None).unwrap();

        // Request 1: opens fresh TCP connection #1 and returns it to pool.
        let r1 = execute_bridge_request_with_pool(&pool, addr, &addr_label, req.as_bytes())
            .expect("req 1 should succeed");
        assert_eq!(r1.status_code, 200);
        assert_eq!(r1.body, r#"{"conn":1,"req":1}"#);
        assert!(!r1.reused_conn);
        assert_eq!(pool.idle_len(), 1);
        assert_eq!(accepted.load(Ordering::SeqCst), 1);

        // Request 2: reuses the SAME TCP socket #1 (still only 1 accepted connection!).
        let r2 = execute_bridge_request_with_pool(&pool, addr, &addr_label, req.as_bytes())
            .expect("req 2 should reuse socket");
        assert_eq!(r2.status_code, 200);
        assert_eq!(r2.body, r#"{"conn":1,"req":2}"#);
        assert!(r2.reused_conn);
        assert_eq!(pool.idle_len(), 1);
        assert_eq!(accepted.load(Ordering::SeqCst), 1);

        // Wait until server has closed idle socket #1 so the pooled connection is stale.
        closed_rx
            .recv_timeout(Duration::from_secs(5))
            .expect("server should close conn 1");
        thread::sleep(Duration::from_millis(20));

        // Request 3: hits stale socket EOF before headers and transparently retries on conn #2.
        let r3 = execute_bridge_request_with_pool(&pool, addr, &addr_label, req.as_bytes())
            .expect("req 3 should transparently retry stale socket");
        assert_eq!(r3.status_code, 200);
        assert_eq!(r3.body, r#"{"conn":2,"req":3}"#);
        assert!(!r3.reused_conn);
        assert_eq!(pool.idle_len(), 1);
        assert_eq!(accepted.load(Ordering::SeqCst), 2);

        // Request 4: reuses conn #2, receives Connection: close, so socket is NOT returned to pool.
        let r4 = execute_bridge_request_with_pool(&pool, addr, &addr_label, req.as_bytes())
            .expect("req 4 should succeed on reused conn 2");
        assert_eq!(r4.body, r#"{"conn":2,"req":4}"#);
        assert!(r4.reused_conn);
        assert_eq!(pool.idle_len(), 0);
        assert_eq!(accepted.load(Ordering::SeqCst), 2);

        // Request 5: opens conn #3 and pools it.
        let r5 = execute_bridge_request_with_pool(&pool, addr, &addr_label, req.as_bytes())
            .expect("req 5 should succeed on conn 3");
        assert_eq!(r5.body, r#"{"conn":3,"req":5}"#);
        assert!(!r5.reused_conn);
        assert_eq!(pool.idle_len(), 1);
        assert_eq!(accepted.load(Ordering::SeqCst), 3);

        // Request 6: reused conn #3 fails AFTER partial bytes -> MUST NOT retry.
        let err6 = execute_bridge_request_with_pool(&pool, addr, &addr_label, req.as_bytes())
            .expect_err("partial response EOF must fail without retry");
        assert!(err6.reused_conn);
        assert!(err6.message.contains("ngắt giữa chừng"));
        assert_eq!(pool.idle_len(), 0);
        assert_eq!(accepted.load(Ordering::SeqCst), 3);

        server.join().expect("server thread should finish cleanly");

        // Verify pool idle cap (max 4) and TTL expiration pruning.
        let cap_listener = TcpListener::bind("127.0.0.1:0").expect("bind cap listener");
        let cap_addr = cap_listener.local_addr().unwrap();
        let cap_server = thread::spawn(move || {
            let mut held = Vec::new();
            for _ in 0..6 {
                if let Ok((s, _)) = cap_listener.accept() {
                    held.push(s);
                }
            }
            held
        });

        let capped_pool = BridgeConnectionPool::new(BRIDGE_POOL_MAX_IDLE, BRIDGE_POOL_IDLE_TTL);
        for _ in 0..5 {
            let s = TcpStream::connect(cap_addr).expect("connect cap");
            capped_pool.checkin(s);
        }
        assert_eq!(capped_pool.idle_len(), BRIDGE_POOL_MAX_IDLE);

        let short_ttl_pool = BridgeConnectionPool::new(4, Duration::from_millis(15));
        short_ttl_pool.checkin(TcpStream::connect(cap_addr).expect("connect ttl"));
        assert_eq!(short_ttl_pool.idle_len(), 1);
        thread::sleep(Duration::from_millis(30));
        assert!(short_ttl_pool.checkout_idle().is_none());

        drop(capped_pool);
        drop(short_ttl_pool);
        let _ = cap_server.join();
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

    #[test]
    fn bridge_telemetry_ring_buffer_caps_at_40_and_computes_reuse_rate() {
        let mut deque: VecDeque<BridgeTelemetryEntry> = VecDeque::new();

        // Empty snapshot returns clean zeroed metrics.
        let empty_snap = build_telemetry_snapshot(&deque);
        assert!(empty_snap.ok);
        assert_eq!(empty_snap.total_requests, 0);
        assert_eq!(empty_snap.reused_connections, 0);
        assert_eq!(empty_snap.reuse_rate_pct, 0.0);
        assert_eq!(empty_snap.avg_elapsed_ms, 0.0);
        assert!(empty_snap.recent.is_empty());

        // Push 55 entries: first 15 are non-reused (will be evicted),
        // last 40 have 30 reused + 10 non-reused (75.0% reuse rate) and avg elapsed 20.0ms.
        for i in 0..55usize {
            let is_reused = i >= 15 && (i - 15) < 30;
            let elapsed_ms = if i < 15 {
                999
            } else if i % 2 == 0 {
                10
            } else {
                30
            };
            record_telemetry_into(
                &mut deque,
                BridgeTelemetryEntry {
                    method: "GET".to_string(),
                    path: normalize_telemetry_path(&format!("/api/item/{i}")),
                    status_code: 200,
                    elapsed_ms,
                    reused_conn: is_reused,
                    ok: true,
                    error: None,
                    timestamp_ms: 1_700_000_000_000 + i as u64,
                },
            );
        }

        assert_eq!(deque.len(), BRIDGE_TELEMETRY_CAPACITY);
        assert_eq!(deque.front().unwrap().path, "/api/item/15");
        assert_eq!(deque.back().unwrap().path, "/api/item/54");

        let snap = build_telemetry_snapshot(&deque);
        let json_val = serde_json::to_value(&snap).expect("serialize telemetry snapshot");
        assert_eq!(json_val["ok"], serde_json::json!(true));
        assert_eq!(json_val["totalRequests"], serde_json::json!(40));
        assert_eq!(json_val["reusedConnections"], serde_json::json!(30));
        assert_eq!(json_val["reuseRatePct"], serde_json::json!(75.0));
        assert_eq!(json_val["avgElapsedMs"], serde_json::json!(20.0));

        let recent = json_val["recent"].as_array().expect("recent array");
        assert_eq!(recent.len(), 40);
        // Newest entry first in recent array.
        assert_eq!(recent[0]["path"], serde_json::json!("/api/item/54"));
        assert_eq!(recent[39]["path"], serde_json::json!("/api/item/15"));

        // Long path normalization caps cleanly at 160 characters and sanitizes control chars.
        let long_path = format!("/api/scan?q={}\r\nX", "a".repeat(250));
        let norm_path = normalize_telemetry_path(&long_path);
        assert_eq!(norm_path.chars().count(), BRIDGE_TELEMETRY_MAX_PATH_CHARS);
        assert!(!norm_path.contains('\r'));
        assert!(!norm_path.contains('\n'));
    }
}
