//! AI Sporting Director Co-Pilot runner for FM27 Studio.
//!
//! Supports:
//! - Subscription CLI discovery & execution (Anthropic Claude Code CLI, OpenAI Codex CLI,
//!   Google Gemini CLI) with hidden Windows process execution (`CREATE_NO_WINDOW`),
//!   UTF-8 stdin prompt piping, isolated temp working directory, and enforced timeouts.
//! - Direct API Key HTTPS execution via hidden Windows PowerShell `[System.Net.Http.HttpClient]`
//!   using RAII-cleaned temp JSON files so API keys never appear in command-line arguments.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashSet;
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::thread;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

const DEFAULT_TIMEOUT_SEC: u64 = 75;
const MIN_TIMEOUT_SEC: u64 = 15;
const MAX_TIMEOUT_SEC: u64 = 180;
const VERSION_PROBE_TIMEOUT_SEC: u64 = 4;
const MAX_HISTORY_TURNS: usize = 6;
const POLL_INTERVAL_MS: u64 = 80;
const MAX_VERSION_LEN: usize = 120;
const MAX_ERROR_SNIPPET_LEN: usize = 360;

const DEFAULT_ANTHROPIC_API_MODEL: &str = "claude-sonnet-4-5";
const DEFAULT_OPENAI_API_MODEL: &str = "gpt-4o-mini";
const DEFAULT_GOOGLE_API_MODEL: &str = "gemini-2.5-flash";

static TEMP_FILE_SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiCliToolStatus {
    pub provider: String,
    pub cli_name: String,
    pub installed: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub subscription_label: String,
    pub install_command: String,
    pub login_command: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiSubscriptionCheckResponse {
    pub ok: bool,
    pub providers: Vec<AiCliToolStatus>,
    pub recommended_provider: String,
    pub checked_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiHistoryTurn {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiCoPilotRequest {
    pub provider: String,
    pub auth_mode: String,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub api_key: Option<String>,
    #[serde(default)]
    pub system_prompt: String,
    pub user_prompt: String,
    #[serde(default)]
    pub context_summary: String,
    #[serde(default)]
    pub history: Option<Vec<AiHistoryTurn>>,
    #[serde(default)]
    pub timeout_sec: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AiCoPilotResponse {
    pub ok: bool,
    pub provider: String,
    pub auth_mode: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model_used: Option<String>,
    pub reply: String,
    pub elapsed_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
}

#[derive(Debug, Clone, Copy)]
struct ProviderSpec {
    provider: &'static str,
    cli_name: &'static str,
    subscription_label: &'static str,
    install_command: &'static str,
    login_command: &'static str,
    default_api_model: &'static str,
}

const PROVIDER_SPECS: [ProviderSpec; 3] = [
    ProviderSpec {
        provider: "anthropic",
        cli_name: "claude",
        subscription_label: "Claude Pro / Max (Claude Code CLI)",
        install_command: "npm i -g @anthropic-ai/claude-code",
        login_command: "claude login",
        default_api_model: DEFAULT_ANTHROPIC_API_MODEL,
    },
    ProviderSpec {
        provider: "openai",
        cli_name: "codex",
        subscription_label: "ChatGPT Plus / Pro (Codex CLI)",
        install_command: "npm i -g @openai/codex",
        login_command: "codex login",
        default_api_model: DEFAULT_OPENAI_API_MODEL,
    },
    ProviderSpec {
        provider: "google",
        cli_name: "gemini",
        subscription_label: "Google AI Pro / Gemini CLI",
        install_command: "npm i -g @google/gemini-cli",
        login_command: "gemini",
        default_api_model: DEFAULT_GOOGLE_API_MODEL,
    },
];

fn find_provider_spec(provider: &str) -> Option<&'static ProviderSpec> {
    let norm = provider.trim().to_ascii_lowercase();
    PROVIDER_SPECS.iter().find(|spec| spec.provider == norm)
}

/// RAII temp-file guard that always deletes the underlying file on scope exit.
struct TempFileGuard {
    path: PathBuf,
}

impl TempFileGuard {
    fn allocate(prefix: &str, ext: &str) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let seq = TEMP_FILE_SEQ.fetch_add(1, Ordering::Relaxed);
        let pid = std::process::id();
        let file_name = format!("fm27_ai_{prefix}_{pid}_{nanos}_{seq}.{ext}");
        Self {
            path: std::env::temp_dir().join(file_name),
        }
    }

    fn path(&self) -> &Path {
        &self.path
    }
}

impl Drop for TempFileGuard {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

/// Formats a UTC timestamp (`YYYY-MM-DDTHH:MM:SSZ`) without external datetime crates.
fn format_utc_iso_now() -> String {
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    format_unix_secs_iso(secs)
}

fn format_unix_secs_iso(unix_secs: u64) -> String {
    let days = (unix_secs / 86_400) as i64;
    let rem = unix_secs % 86_400;
    let hour = rem / 3_600;
    let minute = (rem % 3_600) / 60;
    let second = rem % 60;

    // Howard Hinnant's civil_from_days algorithm (days since 1970-01-01).
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let mut y = (yoe as i64) + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    if m <= 2 {
        y += 1;
    }

    format!("{y:04}-{m:02}-{d:02}T{hour:02}:{minute:02}:{second:02}Z")
}

pub(crate) fn clamp_timeout_sec(timeout_sec: Option<u64>) -> u64 {
    timeout_sec
        .unwrap_or(DEFAULT_TIMEOUT_SEC)
        .clamp(MIN_TIMEOUT_SEC, MAX_TIMEOUT_SEC)
}

fn normalize_optional_model(model: Option<&str>) -> Option<String> {
    let raw = model?.trim();
    if raw.is_empty()
        || raw.eq_ignore_ascii_case("auto")
        || raw.eq_ignore_ascii_case("default")
    {
        return None;
    }
    let cleaned: String = raw
        .chars()
        .filter(|c| !c.is_control() && !c.is_whitespace())
        .collect();
    if cleaned.is_empty() {
        None
    } else {
        Some(cleaned)
    }
}

pub(crate) fn validate_api_key(api_key: Option<&str>) -> Result<String, String> {
    let trimmed = api_key.unwrap_or("").trim();
    if trimmed.is_empty() {
        return Err("Chưa nhập API Key cho nhà cung cấp đã chọn.".to_string());
    }
    if trimmed.chars().any(|c| c.is_control() || c.is_whitespace()) {
        return Err("API Key chứa khoảng trắng hoặc ký tự không hợp lệ.".to_string());
    }
    Ok(trimmed.to_string())
}

pub(crate) fn truncate_history(history: Option<&[AiHistoryTurn]>) -> Vec<AiHistoryTurn> {
    let Some(turns) = history else {
        return Vec::new();
    };
    let filtered: Vec<AiHistoryTurn> = turns
        .iter()
        .filter_map(|turn| {
            let content = turn.content.trim();
            if content.is_empty() {
                return None;
            }
            let role = if turn.role.trim().eq_ignore_ascii_case("assistant")
                || turn.role.trim().eq_ignore_ascii_case("model")
            {
                "assistant".to_string()
            } else {
                "user".to_string()
            };
            Some(AiHistoryTurn {
                role,
                content: content.to_string(),
            })
        })
        .collect();

    if filtered.len() > MAX_HISTORY_TURNS {
        filtered[filtered.len() - MAX_HISTORY_TURNS..].to_vec()
    } else {
        filtered
    }
}

pub(crate) fn compose_copilot_prompt(req: &AiCoPilotRequest) -> String {
    let mut sections: Vec<String> = Vec::new();

    let system_base = req.system_prompt.trim();
    let system_header = if system_base.is_empty() {
        "Bạn là Giám đốc Thể thao (AI Sporting Director) chuyên sâu cho Football Manager 27."
    } else {
        system_base
    };
    sections.push(format!(
        "{system_header}\n\nLƯU Ý BẮT BUỘC: Không chạy lệnh shell, không đọc/sửa/tạo bất kỳ tệp tin nào trên máy, không gọi công cụ hệ thống. Hãy trả lời trực tiếp bằng tiếng Việt với vai trò Giám đốc Thể thao FM27 dựa trên dữ liệu dưới đây."
    ));

    let ctx = req.context_summary.trim();
    if !ctx.is_empty() {
        sections.push(format!("[BỐI CẢNH SAVE HIỆN TẠI]\n{ctx}"));
    }

    let recent_history = truncate_history(req.history.as_deref());
    if !recent_history.is_empty() {
        let mut lines = Vec::with_capacity(recent_history.len() + 1);
        lines.push("[LỊCH SỬ HỘI THOẠI GẦN ĐÂY]".to_string());
        for turn in recent_history {
            let label = if turn.role == "assistant" {
                "Trợ lý AI"
            } else {
                "HLV"
            };
            lines.push(format!("{label}: {}", turn.content));
        }
        sections.push(lines.join("\n"));
    }

    sections.push(format!("[CÂU HỎI HIỆN TẠI]\n{}", req.user_prompt.trim()));
    sections.join("\n\n")
}

/// Returns extension priority rank for CLI executable selection (lower is better).
/// On Windows, avoids extensionless POSIX shims that `CreateProcess` cannot run directly.
pub(crate) fn rank_cli_extension(path: &Path, is_windows: bool) -> Option<u8> {
    let ext = path
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| e.to_ascii_lowercase());

    if is_windows {
        match ext.as_deref() {
            Some("exe") => Some(0),
            Some("cmd") => Some(1),
            Some("ps1") => Some(2),
            Some("bat") => Some(3),
            _ => None,
        }
    } else {
        match ext.as_deref() {
            None => Some(0),
            Some("sh") => Some(1),
            _ => None,
        }
    }
}

pub(crate) fn select_best_cli_path(candidates: &[PathBuf], is_windows: bool) -> Option<PathBuf> {
    let mut best: Option<(u8, usize, PathBuf)> = None;
    for (idx, path) in candidates.iter().enumerate() {
        let Some(rank) = rank_cli_extension(path, is_windows) else {
            continue;
        };
        let replace = match &best {
            None => true,
            Some((best_rank, best_idx, _)) => (rank, idx) < (*best_rank, *best_idx),
        };
        if replace {
            best = Some((rank, idx, path.clone()));
        }
    }
    best.map(|(_, _, path)| path)
}

fn collect_cli_search_dirs() -> Vec<PathBuf> {
    let mut raw_dirs: Vec<PathBuf> = Vec::new();

    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            if !dir.as_os_str().is_empty() {
                raw_dirs.push(dir);
            }
        }
    }

    #[cfg(windows)]
    {
        if let Some(appdata) = std::env::var_os("APPDATA") {
            raw_dirs.push(PathBuf::from(appdata).join("npm"));
        }
        if let Some(local_appdata) = std::env::var_os("LOCALAPPDATA") {
            let local = PathBuf::from(local_appdata);
            raw_dirs.push(local.join("Programs"));
            raw_dirs.push(local.join("Microsoft").join("WinGet").join("Links"));
        }
        if let Some(user_profile) = std::env::var_os("USERPROFILE") {
            let home = PathBuf::from(user_profile);
            raw_dirs.push(home.join(".local").join("bin"));
            raw_dirs.push(home.join(".claude").join("local"));
        }
        raw_dirs.push(PathBuf::from(r"C:\Program Files\nodejs"));
        raw_dirs.push(PathBuf::from(r"E:\Program Files\nodejs"));
    }

    let mut deduped = Vec::with_capacity(raw_dirs.len());
    let mut seen = HashSet::new();
    for dir in raw_dirs {
        let key = if cfg!(windows) {
            dir.to_string_lossy().to_ascii_lowercase()
        } else {
            dir.to_string_lossy().into_owned()
        };
        if seen.insert(key) {
            deduped.push(dir);
        }
    }
    deduped
}

pub(crate) fn discover_cli_in_dirs(
    cli_name: &str,
    dirs: &[PathBuf],
    is_windows: bool,
) -> Option<PathBuf> {
    let mut candidates = Vec::new();
    let extensions: &[&str] = if is_windows {
        &["exe", "cmd", "ps1", "bat"]
    } else {
        &["", "sh"]
    };

    for dir in dirs {
        if !dir.is_dir() {
            continue;
        }
        for ext in extensions {
            let candidate = if ext.is_empty() {
                dir.join(cli_name)
            } else {
                dir.join(format!("{cli_name}.{ext}"))
            };
            if candidate.is_file() {
                candidates.push(candidate);
            }
        }
    }

    select_best_cli_path(&candidates, is_windows)
}

pub fn discover_cli(cli_name: &str) -> Option<PathBuf> {
    let dirs = collect_cli_search_dirs();
    discover_cli_in_dirs(cli_name, &dirs, cfg!(windows))
}

#[cfg(windows)]
fn resolve_powershell_executable() -> PathBuf {
    let dirs = collect_cli_search_dirs();
    if let Some(pwsh) = discover_cli_in_dirs("pwsh", &dirs, true) {
        if pwsh
            .extension()
            .and_then(|e| e.to_str())
            .is_some_and(|e| e.eq_ignore_ascii_case("exe"))
        {
            return pwsh;
        }
    }
    PathBuf::from("powershell.exe")
}

fn spawn_cli_command(cli_path: &Path, args: &[String]) -> Command {
    #[cfg(windows)]
    {
        let ext = cli_path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase());

        let mut cmd = match ext.as_deref() {
            Some("cmd") | Some("bat") => {
                let mut c = Command::new("cmd.exe");
                c.arg("/D").arg("/C").arg("call").arg(cli_path).args(args);
                c
            }
            Some("ps1") => {
                let mut c = Command::new(resolve_powershell_executable());
                c.arg("-NoProfile")
                    .arg("-NonInteractive")
                    .arg("-ExecutionPolicy")
                    .arg("Bypass")
                    .arg("-File")
                    .arg(cli_path)
                    .args(args);
                c
            }
            _ => {
                let mut c = Command::new(cli_path);
                c.args(args);
                c
            }
        };

        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd
    }

    #[cfg(not(windows))]
    {
        let mut cmd = Command::new(cli_path);
        cmd.args(args);
        cmd
    }
}

struct ProcessRunOutput {
    exit_code: Option<i32>,
    stdout: String,
    stderr: String,
    timed_out: bool,
}

fn run_child_with_timeout(
    mut child: Child,
    stdin_payload: Option<&[u8]>,
    timeout: Duration,
) -> Result<ProcessRunOutput, String> {
    let stdin_handle = if let Some(payload) = stdin_payload {
        let bytes = payload.to_vec();
        child.stdin.take().map(|mut stdin| {
            thread::spawn(move || {
                let _ = stdin.write_all(&bytes);
                let _ = stdin.flush();
            })
        })
    } else {
        drop(child.stdin.take());
        None
    };

    let stdout_handle = child.stdout.take().map(|mut stdout| {
        thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = stdout.read_to_end(&mut buf);
            buf
        })
    });

    let stderr_handle = child.stderr.take().map(|mut stderr| {
        thread::spawn(move || {
            let mut buf = Vec::new();
            let _ = stderr.read_to_end(&mut buf);
            buf
        })
    });

    let started = Instant::now();
    let mut exit_code: Option<i32> = None;
    let mut timed_out = false;

    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                exit_code = status.code();
                break;
            }
            Ok(None) => {
                if started.elapsed() >= timeout {
                    timed_out = true;
                    let _ = child.kill();
                    let _ = child.wait();
                    break;
                }
                thread::sleep(Duration::from_millis(POLL_INTERVAL_MS));
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("Lỗi theo dõi tiến trình AI: {e}"));
            }
        }
    }

    if let Some(handle) = stdin_handle {
        let _ = handle.join();
    }
    let stdout_bytes = stdout_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();
    let stderr_bytes = stderr_handle
        .and_then(|h| h.join().ok())
        .unwrap_or_default();

    Ok(ProcessRunOutput {
        exit_code,
        stdout: String::from_utf8_lossy(&stdout_bytes).into_owned(),
        stderr: String::from_utf8_lossy(&stderr_bytes).into_owned(),
        timed_out,
    })
}

fn first_clean_line(text: &str, max_chars: usize) -> Option<String> {
    let line = text.lines().map(str::trim).find(|l| !l.is_empty())?;
    let mut out = String::new();
    for (idx, ch) in line.chars().enumerate() {
        if idx >= max_chars {
            break;
        }
        out.push(ch);
    }
    if out.is_empty() {
        None
    } else {
        Some(out)
    }
}

fn probe_cli_version(cli_path: &Path) -> Option<String> {
    let args = vec!["--version".to_string()];
    let mut cmd = spawn_cli_command(cli_path, &args);
    cmd.current_dir(std::env::temp_dir())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let child = cmd.spawn().ok()?;
    let output = run_child_with_timeout(
        child,
        None,
        Duration::from_secs(VERSION_PROBE_TIMEOUT_SEC),
    )
    .ok()?;
    if output.timed_out {
        return None;
    }

    first_clean_line(&output.stdout, MAX_VERSION_LEN)
        .or_else(|| first_clean_line(&output.stderr, MAX_VERSION_LEN))
}

pub(crate) fn compute_recommended_provider(providers: &[AiCliToolStatus]) -> String {
    for preferred in ["anthropic", "openai", "google"] {
        if providers
            .iter()
            .any(|p| p.provider == preferred && p.installed)
        {
            return preferred.to_string();
        }
    }
    "offline".to_string()
}

pub fn check_ai_subscription_clis_sync() -> AiSubscriptionCheckResponse {
    let dirs = collect_cli_search_dirs();

    let handles: Vec<_> = PROVIDER_SPECS
        .iter()
        .map(|spec| {
            let dirs_clone = dirs.clone();
            thread::spawn(move || {
                let discovered = discover_cli_in_dirs(spec.cli_name, &dirs_clone, cfg!(windows));
                let (installed, path, version) = match discovered {
                    Some(cli_path) => {
                        let ver = probe_cli_version(&cli_path);
                        (true, Some(cli_path.to_string_lossy().into_owned()), ver)
                    }
                    None => (false, None, None),
                };
                AiCliToolStatus {
                    provider: spec.provider.to_string(),
                    cli_name: spec.cli_name.to_string(),
                    installed,
                    path,
                    version,
                    subscription_label: spec.subscription_label.to_string(),
                    install_command: spec.install_command.to_string(),
                    login_command: spec.login_command.to_string(),
                }
            })
        })
        .collect();

    let mut providers = Vec::with_capacity(PROVIDER_SPECS.len());
    for (spec, handle) in PROVIDER_SPECS.iter().zip(handles) {
        let status = handle.join().unwrap_or_else(|_| AiCliToolStatus {
            provider: spec.provider.to_string(),
            cli_name: spec.cli_name.to_string(),
            installed: false,
            path: None,
            version: None,
            subscription_label: spec.subscription_label.to_string(),
            install_command: spec.install_command.to_string(),
            login_command: spec.login_command.to_string(),
        });
        providers.push(status);
    }

    let recommended_provider = compute_recommended_provider(&providers);
    AiSubscriptionCheckResponse {
        ok: true,
        providers,
        recommended_provider,
        checked_at: format_utc_iso_now(),
    }
}

pub(crate) fn build_cli_args(
    provider: &str,
    model: Option<&str>,
    codex_output_file: Option<&Path>,
) -> Result<Vec<String>, String> {
    match provider {
        "anthropic" => {
            let mut args = vec![
                "-p".to_string(),
                "--output-format".to_string(),
                "text".to_string(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            Ok(args)
        }
        "openai" => {
            let out_file = codex_output_file
                .ok_or_else(|| "Thiếu tệp tạm nhận phản hồi cho Codex CLI.".to_string())?;
            let mut args = vec![
                "exec".to_string(),
                "--skip-git-repo-check".to_string(),
                "--sandbox".to_string(),
                "read-only".to_string(),
                "-o".to_string(),
                out_file.to_string_lossy().into_owned(),
            ];
            if let Some(m) = model {
                args.push("--model".to_string());
                args.push(m.to_string());
            }
            args.push("-".to_string());
            Ok(args)
        }
        "google" => {
            let mut args = Vec::new();
            if let Some(m) = model {
                args.push("-m".to_string());
                args.push(m.to_string());
            }
            args.push("-p".to_string());
            args.push(String::new());
            Ok(args)
        }
        other => Err(format!("Nhà cung cấp CLI không được hỗ trợ: {other}")),
    }
}

fn looks_like_auth_failure(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    [
        "not logged in",
        "login",
        "unauthorized",
        "unauthenticated",
        "authentication",
        "invalid api key",
        "api key",
        "credential",
        "sign in",
        "expired token",
        "access denied",
        "401",
        "403",
    ]
    .iter()
    .any(|kw| lower.contains(kw))
}

fn summarize_error_text(primary: &str, fallback: &str) -> String {
    let src = if !primary.trim().is_empty() {
        primary.trim()
    } else {
        fallback.trim()
    };
    let mut out = String::new();
    for (idx, ch) in src.chars().enumerate() {
        if idx >= MAX_ERROR_SNIPPET_LEN {
            out.push_str("...");
            break;
        }
        out.push(ch);
    }
    out
}

fn make_error_response(
    provider: &str,
    auth_mode: &str,
    model_used: Option<String>,
    elapsed_ms: u64,
    error: impl Into<String>,
    hint: Option<String>,
) -> AiCoPilotResponse {
    AiCoPilotResponse {
        ok: false,
        provider: provider.to_string(),
        auth_mode: auth_mode.to_string(),
        model_used,
        reply: String::new(),
        elapsed_ms,
        error: Some(error.into()),
        hint,
    }
}

fn run_subscription_cli(
    spec: &ProviderSpec,
    req: &AiCoPilotRequest,
    timeout_sec: u64,
    started: Instant,
) -> AiCoPilotResponse {
    let model = normalize_optional_model(req.model.as_deref());
    let Some(cli_path) = discover_cli(spec.cli_name) else {
        return make_error_response(
            spec.provider,
            "subscription_cli",
            model,
            started.elapsed().as_millis() as u64,
            format!(
                "Chưa tìm thấy công cụ `{}` ({}) trên máy.",
                spec.cli_name, spec.subscription_label
            ),
            Some(format!(
                "Cài đặt bằng `{}` rồi chạy `{}` trong terminal để đăng nhập gói subscription.",
                spec.install_command, spec.login_command
            )),
        );
    };

    let codex_reply_guard = if spec.provider == "openai" {
        Some(TempFileGuard::allocate("codex_reply", "txt"))
    } else {
        None
    };

    let args = match build_cli_args(
        spec.provider,
        model.as_deref(),
        codex_reply_guard.as_ref().map(|g| g.path()),
    ) {
        Ok(args) => args,
        Err(err) => {
            return make_error_response(
                spec.provider,
                "subscription_cli",
                model,
                started.elapsed().as_millis() as u64,
                err,
                None,
            );
        }
    };

    let prompt = compose_copilot_prompt(req);
    let mut cmd = spawn_cli_command(&cli_path, &args);
    cmd.current_dir(std::env::temp_dir())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            return make_error_response(
                spec.provider,
                "subscription_cli",
                model,
                started.elapsed().as_millis() as u64,
                format!("Không thể khởi chạy CLI `{}`: {e}", spec.cli_name),
                Some(format!(
                    "Kiểm tra lại cài đặt `{}` hoặc chạy `{}` trong terminal.",
                    spec.install_command, spec.login_command
                )),
            );
        }
    };

    let run_out = match run_child_with_timeout(
        child,
        Some(prompt.as_bytes()),
        Duration::from_secs(timeout_sec),
    ) {
        Ok(out) => out,
        Err(err) => {
            return make_error_response(
                spec.provider,
                "subscription_cli",
                model,
                started.elapsed().as_millis() as u64,
                err,
                Some(format!(
                    "Thử chạy lại hoặc kiểm tra đăng nhập `{}` trong terminal.",
                    spec.login_command
                )),
            );
        }
    };

    let elapsed_ms = started.elapsed().as_millis() as u64;
    if run_out.timed_out {
        return make_error_response(
            spec.provider,
            "subscription_cli",
            model,
            elapsed_ms,
            format!(
                "CLI `{}` quá thời gian chờ ({timeout_sec} giây) và đã được dừng an toàn.",
                spec.cli_name
            ),
            Some(format!(
                "Hãy chạy `{}` trong terminal để kiểm tra đăng nhập gói subscription, hoặc rút gọn câu hỏi / chọn model nhanh hơn.",
                spec.login_command
            )),
        );
    }

    let primary_reply = if let Some(guard) = &codex_reply_guard {
        fs::read_to_string(guard.path())
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| run_out.stdout.trim().to_string())
    } else {
        run_out.stdout.trim().to_string()
    };

    let succeeded = run_out.exit_code == Some(0);
    if succeeded && !primary_reply.is_empty() {
        return AiCoPilotResponse {
            ok: true,
            provider: spec.provider.to_string(),
            auth_mode: "subscription_cli".to_string(),
            model_used: model.or_else(|| Some(format!("{} (subscription)", spec.cli_name))),
            reply: primary_reply,
            elapsed_ms,
            error: None,
            hint: None,
        };
    }

    let combined_diag = format!("{}\n{}", run_out.stderr, run_out.stdout);
    let snippet = summarize_error_text(&run_out.stderr, &run_out.stdout);
    let auth_issue = looks_like_auth_failure(&combined_diag);
    let err_msg = if auth_issue {
        format!(
            "CLI `{}` chưa được đăng nhập hoặc phiên gói subscription đã hết hạn.{}",
            spec.cli_name,
            if snippet.is_empty() {
                String::new()
            } else {
                format!(" Chi tiết: {snippet}")
            }
        )
    } else if !succeeded {
        let code_str = run_out
            .exit_code
            .map(|c| c.to_string())
            .unwrap_or_else(|| "unknown".to_string());
        if snippet.is_empty() {
            format!("CLI `{}` kết thúc với mã lỗi {code_str}.", spec.cli_name)
        } else {
            format!(
                "CLI `{}` trả về lỗi (mã {code_str}): {snippet}",
                spec.cli_name
            )
        }
    } else {
        format!("CLI `{}` không trả về nội dung phản hồi.", spec.cli_name)
    };

    let hint = Some(format!(
        "Hãy chạy `{}` trong terminal để đăng nhập gói subscription ({}).",
        spec.login_command, spec.subscription_label
    ));

    make_error_response(
        spec.provider,
        "subscription_cli",
        model,
        elapsed_ms,
        err_msg,
        hint,
    )
}

fn compose_api_system_instruction(req: &AiCoPilotRequest) -> String {
    let base = req.system_prompt.trim();
    let header = if base.is_empty() {
        "Bạn là Giám đốc Thể thao (AI Sporting Director) chuyên sâu cho Football Manager 27. Trả lời trực tiếp bằng tiếng Việt."
    } else {
        base
    };
    let ctx = req.context_summary.trim();
    if ctx.is_empty() {
        header.to_string()
    } else {
        format!("{header}\n\n[BỐI CẢNH SAVE HIỆN TẠI]\n{ctx}")
    }
}

pub(crate) fn extract_anthropic_reply(json_str: &str) -> Result<String, String> {
    let val: Value = serde_json::from_str(json_str)
        .map_err(|e| format!("Phản hồi Anthropic không phải JSON hợp lệ: {e}"))?;
    let Some(blocks) = val.get("content").and_then(Value::as_array) else {
        if let Some(msg) = extract_api_error_message(&val) {
            return Err(msg);
        }
        return Err("Phản hồi Anthropic thiếu trường `content`.".to_string());
    };
    let texts: Vec<&str> = blocks
        .iter()
        .filter_map(|item| {
            let block_type = item.get("type").and_then(Value::as_str);
            if matches!(block_type, None | Some("text")) {
                item.get("text")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
            } else {
                None
            }
        })
        .collect();

    if texts.is_empty() {
        return Err("Anthropic không trả về đoạn văn bản nào.".to_string());
    }
    Ok(texts.join("\n\n"))
}

pub(crate) fn extract_openai_reply(json_str: &str) -> Result<String, String> {
    let val: Value = serde_json::from_str(json_str)
        .map_err(|e| format!("Phản hồi OpenAI không phải JSON hợp lệ: {e}"))?;
    let Some(message) = val
        .get("choices")
        .and_then(Value::as_array)
        .and_then(|arr| arr.first())
        .and_then(|choice| choice.get("message"))
    else {
        if let Some(msg) = extract_api_error_message(&val) {
            return Err(msg);
        }
        return Err("Phản hồi OpenAI thiếu trường `choices[0].message`.".to_string());
    };

    if let Some(text) = message.get("content").and_then(Value::as_str) {
        let trimmed = text.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }

    if let Some(parts) = message.get("content").and_then(Value::as_array) {
        let texts: Vec<&str> = parts
            .iter()
            .filter_map(|part| {
                part.get("text")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
            })
            .collect();
        if !texts.is_empty() {
            return Ok(texts.join("\n"));
        }
    }

    Err("OpenAI không trả về nội dung văn bản trong phản hồi.".to_string())
}

pub(crate) fn extract_google_reply(json_str: &str) -> Result<String, String> {
    let val: Value = serde_json::from_str(json_str)
        .map_err(|e| format!("Phản hồi Google Gemini không phải JSON hợp lệ: {e}"))?;

    let Some(candidates) = val.get("candidates").and_then(Value::as_array) else {
        if let Some(msg) = extract_api_error_message(&val) {
            return Err(msg);
        }
        if let Some(reason) = val
            .get("promptFeedback")
            .and_then(|f| f.get("blockReason"))
            .and_then(Value::as_str)
        {
            return Err(format!("Google Gemini từ chối yêu cầu ({reason})."));
        }
        return Err("Phản hồi Google Gemini thiếu trường `candidates`.".to_string());
    };

    let Some(parts) = candidates
        .first()
        .and_then(|c| c.get("content"))
        .and_then(|c| c.get("parts"))
        .and_then(Value::as_array)
    else {
        return Err("Google Gemini không trả về nội dung `parts`.".to_string());
    };

    let non_thought_texts: Vec<&str> = parts
        .iter()
        .filter(|part| !part.get("thought").and_then(Value::as_bool).unwrap_or(false))
        .filter_map(|part| {
            part.get("text")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
        })
        .collect();

    if !non_thought_texts.is_empty() {
        return Ok(non_thought_texts.join("\n"));
    }

    let any_texts: Vec<&str> = parts
        .iter()
        .filter_map(|part| {
            part.get("text")
                .and_then(Value::as_str)
                .map(str::trim)
                .filter(|s| !s.is_empty())
        })
        .collect();

    if any_texts.is_empty() {
        return Err("Google Gemini không trả về đoạn văn bản nào.".to_string());
    }
    Ok(any_texts.join("\n"))
}

fn extract_api_error_message(val: &Value) -> Option<String> {
    val.get("error")
        .and_then(|e| {
            e.get("message")
                .and_then(Value::as_str)
                .or_else(|| e.as_str())
        })
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

#[derive(Debug, Deserialize)]
struct PowerShellHttpResult {
    status: u16,
    body: String,
    error: Option<String>,
}

fn build_api_http_envelope(
    spec: &ProviderSpec,
    req: &AiCoPilotRequest,
    api_key: &str,
    model: &str,
    timeout_sec: u64,
) -> Result<Value, String> {
    let system_text = compose_api_system_instruction(req);
    let history = truncate_history(req.history.as_deref());
    let user_prompt = req.user_prompt.trim();

    let (url, headers, body_val) = match spec.provider {
        "anthropic" => {
            let mut messages: Vec<Value> = history
                .into_iter()
                .map(|turn| json!({ "role": turn.role, "content": turn.content }))
                .collect();
            messages.push(json!({ "role": "user", "content": user_prompt }));
            let body = json!({
                "model": model,
                "max_tokens": 2048,
                "system": system_text,
                "messages": messages,
            });
            (
                "https://api.anthropic.com/v1/messages".to_string(),
                json!({
                    "x-api-key": api_key,
                    "anthropic-version": "2023-06-01",
                }),
                body,
            )
        }
        "openai" => {
            let mut messages: Vec<Value> = Vec::with_capacity(history.len() + 2);
            messages.push(json!({ "role": "system", "content": system_text }));
            for turn in history {
                messages.push(json!({ "role": turn.role, "content": turn.content }));
            }
            messages.push(json!({ "role": "user", "content": user_prompt }));
            let body = json!({
                "model": model,
                "messages": messages,
            });
            (
                "https://api.openai.com/v1/chat/completions".to_string(),
                json!({
                    "Authorization": format!("Bearer {api_key}"),
                }),
                body,
            )
        }
        "google" => {
            let safe_model: String = model
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
                .collect();
            if safe_model.is_empty() {
                return Err("Tên model Google Gemini không hợp lệ.".to_string());
            }
            let mut contents: Vec<Value> = history
                .into_iter()
                .map(|turn| {
                    let role = if turn.role == "assistant" {
                        "model"
                    } else {
                        "user"
                    };
                    json!({
                        "role": role,
                        "parts": [{ "text": turn.content }]
                    })
                })
                .collect();
            contents.push(json!({
                "role": "user",
                "parts": [{ "text": user_prompt }]
            }));
            let body = json!({
                "systemInstruction": {
                    "parts": [{ "text": system_text }]
                },
                "contents": contents,
            });
            (
                format!(
                    "https://generativelanguage.googleapis.com/v1beta/models/{safe_model}:generateContent?key={api_key}"
                ),
                json!({}),
                body,
            )
        }
        other => return Err(format!("Nhà cung cấp API không được hỗ trợ: {other}")),
    };

    let body_str = serde_json::to_string(&body_val)
        .map_err(|e| format!("Không thể mã hóa JSON gửi API: {e}"))?;

    Ok(json!({
        "url": url,
        "headers": headers,
        "body": body_str,
        "timeoutSec": timeout_sec,
    }))
}

#[cfg(windows)]
fn execute_https_post_windows(
    envelope: &Value,
    timeout_sec: u64,
) -> Result<PowerShellHttpResult, String> {
    let req_guard = TempFileGuard::allocate("api_req", "json");
    let resp_guard = TempFileGuard::allocate("api_resp", "json");

    let serialized = serde_json::to_string(envelope)
        .map_err(|e| format!("Không thể tuần tự hóa cấu hình HTTP: {e}"))?;
    fs::write(req_guard.path(), serialized.as_bytes())
        .map_err(|e| format!("Không thể ghi tệp tạm HTTP: {e}"))?;

    // Static script: zero secrets ever appear in command-line process arguments.
    const PS_HTTP_SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
[System.Net.ServicePointManager]::SecurityProtocol = [System.Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.Net.Http
$utf8 = [System.Text.UTF8Encoding]::new($false)
$cfg = [System.IO.File]::ReadAllText($env:FM27_AI_REQ_PATH, $utf8) | ConvertFrom-Json
$client = [System.Net.Http.HttpClient]::new()
try {
    $client.Timeout = [TimeSpan]::FromSeconds([int]$cfg.timeoutSec)
    $req = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::Post, [string]$cfg.url)
    if ($null -ne $cfg.headers) {
        foreach ($prop in $cfg.headers.PSObject.Properties) {
            [void]$req.Headers.TryAddWithoutValidation($prop.Name, [string]$prop.Value)
        }
    }
    $req.Content = [System.Net.Http.StringContent]::new([string]$cfg.body, $utf8, 'application/json')
    $resp = $client.SendAsync($req).GetAwaiter().GetResult()
    $status = [int]$resp.StatusCode
    $respBytes = $resp.Content.ReadAsByteArrayAsync().GetAwaiter().GetResult()
    $respBody = $utf8.GetString($respBytes)
    $out = @{ status = $status; body = $respBody; error = $null } | ConvertTo-Json -Compress
    [System.IO.File]::WriteAllText($env:FM27_AI_RESP_PATH, $out, $utf8)
} catch {
    $msg = $_.Exception.Message
    if ($null -ne $_.Exception.InnerException -and -not [string]::IsNullOrWhiteSpace($_.Exception.InnerException.Message)) {
        $msg = "$msg — $($_.Exception.InnerException.Message)"
    }
    $out = @{ status = 0; body = ''; error = $msg } | ConvertTo-Json -Compress
    [System.IO.File]::WriteAllText($env:FM27_AI_RESP_PATH, $out, $utf8)
} finally {
    $client.Dispose()
}
"#;

    let mut cmd = Command::new("powershell.exe");
    cmd.arg("-NoProfile")
        .arg("-NonInteractive")
        .arg("-Command")
        .arg(PS_HTTP_SCRIPT)
        .env("FM27_AI_REQ_PATH", req_guard.path())
        .env("FM27_AI_RESP_PATH", resp_guard.path())
        .current_dir(std::env::temp_dir())
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW);

    let child = cmd
        .spawn()
        .map_err(|e| format!("Không thể khởi chạy PowerShell HTTP client: {e}"))?;

    let proc_out =
        run_child_with_timeout(child, None, Duration::from_secs(timeout_sec.saturating_add(5)))?;

    if proc_out.timed_out {
        return Err(format!(
            "Yêu cầu API quá thời gian chờ ({timeout_sec} giây)."
        ));
    }

    let raw_resp = fs::read_to_string(resp_guard.path()).map_err(|_| {
        let diag = summarize_error_text(&proc_out.stderr, &proc_out.stdout);
        if diag.is_empty() {
            "Không nhận được phản hồi từ PowerShell HTTP client.".to_string()
        } else {
            format!("Lỗi gọi PowerShell HTTP client: {diag}")
        }
    })?;

    serde_json::from_str::<PowerShellHttpResult>(&raw_resp)
        .map_err(|e| format!("Không thể đọc kết quả HTTP JSON: {e}"))
}

#[cfg(not(windows))]
fn execute_https_post_windows(
    _envelope: &Value,
    _timeout_sec: u64,
) -> Result<PowerShellHttpResult, String> {
    Err("Chế độ gọi Direct API Key bằng PowerShell HttpClient hiện chỉ hỗ trợ Windows.".to_string())
}

fn run_direct_api_key(
    spec: &ProviderSpec,
    req: &AiCoPilotRequest,
    timeout_sec: u64,
    started: Instant,
) -> AiCoPilotResponse {
    let model = normalize_optional_model(req.model.as_deref())
        .unwrap_or_else(|| spec.default_api_model.to_string());

    let api_key = match validate_api_key(req.api_key.as_deref()) {
        Ok(k) => k,
        Err(err) => {
            return make_error_response(
                spec.provider,
                "api_key",
                Some(model),
                started.elapsed().as_millis() as u64,
                err,
                Some(
                    "Nhập API Key hợp lệ trong cài đặt AI Co-Pilot hoặc chuyển sang chế độ gói Subscription CLI."
                        .to_string(),
                ),
            );
        }
    };

    let envelope = match build_api_http_envelope(spec, req, &api_key, &model, timeout_sec) {
        Ok(env) => env,
        Err(err) => {
            return make_error_response(
                spec.provider,
                "api_key",
                Some(model),
                started.elapsed().as_millis() as u64,
                err,
                None,
            );
        }
    };

    let http_res = match execute_https_post_windows(&envelope, timeout_sec) {
        Ok(res) => res,
        Err(err) => {
            return make_error_response(
                spec.provider,
                "api_key",
                Some(model),
                started.elapsed().as_millis() as u64,
                err,
                Some("Kiểm tra kết nối mạng, tường lửa hoặc thử lại với model nhanh hơn.".to_string()),
            );
        }
    };

    let elapsed_ms = started.elapsed().as_millis() as u64;
    if let Some(transport_err) = http_res.error.filter(|s| !s.trim().is_empty()) {
        return make_error_response(
            spec.provider,
            "api_key",
            Some(model),
            elapsed_ms,
            format!("Lỗi kết nối API {}: {transport_err}", spec.provider),
            Some("Kiểm tra kết nối Internet hoặc chứng chỉ TLS trên Windows.".to_string()),
        );
    }

    if !(200..300).contains(&http_res.status) {
        let parsed_err = serde_json::from_str::<Value>(&http_res.body)
            .ok()
            .and_then(|v| extract_api_error_message(&v))
            .unwrap_or_else(|| summarize_error_text(&http_res.body, ""));
        let hint = if matches!(http_res.status, 401 | 403) {
            Some("API Key không hợp lệ hoặc không có quyền truy cập model này. Hãy kiểm tra lại key và hạn mức tài khoản.".to_string())
        } else if http_res.status == 429 {
            Some("Tài khoản API đã vượt hạn mức/rate-limit. Thử lại sau hoặc đổi sang chế độ Subscription CLI.".to_string())
        } else {
            Some("Kiểm tra tên model và trạng thái dịch vụ của nhà cung cấp.".to_string())
        };
        return make_error_response(
            spec.provider,
            "api_key",
            Some(model),
            elapsed_ms,
            if parsed_err.is_empty() {
                format!("API {} trả về HTTP {}.", spec.provider, http_res.status)
            } else {
                format!(
                    "API {} trả về HTTP {}: {parsed_err}",
                    spec.provider, http_res.status
                )
            },
            hint,
        );
    }

    let extracted = match spec.provider {
        "anthropic" => extract_anthropic_reply(&http_res.body),
        "openai" => extract_openai_reply(&http_res.body),
        "google" => extract_google_reply(&http_res.body),
        other => Err(format!("Nhà cung cấp không được hỗ trợ: {other}")),
    };

    match extracted {
        Ok(reply) => AiCoPilotResponse {
            ok: true,
            provider: spec.provider.to_string(),
            auth_mode: "api_key".to_string(),
            model_used: Some(model),
            reply,
            elapsed_ms,
            error: None,
            hint: None,
        },
        Err(err) => make_error_response(
            spec.provider,
            "api_key",
            Some(model),
            elapsed_ms,
            err,
            Some("Thử kiểm tra lại model đã chọn hoặc gửi lại yêu cầu.".to_string()),
        ),
    }
}

pub fn ask_ai_copilot_sync(request: AiCoPilotRequest) -> AiCoPilotResponse {
    let started = Instant::now();
    let provider_norm = request.provider.trim().to_ascii_lowercase();
    let auth_mode_norm = request.auth_mode.trim().to_ascii_lowercase();

    if request.user_prompt.trim().is_empty() {
        return make_error_response(
            &provider_norm,
            &auth_mode_norm,
            None,
            started.elapsed().as_millis() as u64,
            "Nội dung câu hỏi không được để trống.",
            None,
        );
    }

    if provider_norm == "offline" || auth_mode_norm == "offline" {
        return make_error_response(
            "offline",
            "offline",
            None,
            started.elapsed().as_millis() as u64,
            "Chế độ Offline được xử lý trực tiếp tại giao diện FM27 Studio.",
            Some(
                "Chọn nhà cung cấp Anthropic / OpenAI / Google để gọi Subscription CLI hoặc API Key."
                    .to_string(),
            ),
        );
    }

    let Some(spec) = find_provider_spec(&provider_norm) else {
        return make_error_response(
            &provider_norm,
            &auth_mode_norm,
            None,
            started.elapsed().as_millis() as u64,
            format!("Nhà cung cấp AI không hợp lệ: {}", request.provider),
            Some("Các nhà cung cấp hợp lệ: anthropic, openai, google.".to_string()),
        );
    };

    let timeout_sec = clamp_timeout_sec(request.timeout_sec);
    match auth_mode_norm.as_str() {
        "subscription_cli" => run_subscription_cli(spec, &request, timeout_sec, started),
        "api_key" => run_direct_api_key(spec, &request, timeout_sec, started),
        other => make_error_response(
            spec.provider,
            other,
            None,
            started.elapsed().as_millis() as u64,
            format!("Phương thức xác thực AI không hợp lệ: {}", request.auth_mode),
            Some("Hỗ trợ `subscription_cli` hoặc `api_key`.".to_string()),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_request() -> AiCoPilotRequest {
        AiCoPilotRequest {
            provider: "openai".to_string(),
            auth_mode: "subscription_cli".to_string(),
            model: Some("gpt-5".to_string()),
            api_key: None,
            system_prompt: "Bạn là Giám đốc Thể thao FM27.".to_string(),
            user_prompt: "Nên mua trung vệ nào dưới 20M?".to_string(),
            context_summary: "CLB: Arsenal | Quỹ chuyển nhượng: 45M".to_string(),
            history: None,
            timeout_sec: None,
        }
    }

    #[test]
    fn prompt_composition_includes_guardrail_context_history_and_question() {
        let mut req = sample_request();
        req.history = Some(vec![
            AiHistoryTurn {
                role: "user".to_string(),
                content: "Đội hình hiện tại thiếu vị trí nào?".to_string(),
            },
            AiHistoryTurn {
                role: "assistant".to_string(),
                content: "Thiếu trung vệ dự bị thuận chân trái.".to_string(),
            },
        ]);

        let prompt = compose_copilot_prompt(&req);
        assert!(prompt.contains("Bạn là Giám đốc Thể thao FM27."));
        assert!(prompt.contains("Không chạy lệnh shell"));
        assert!(prompt.contains("[BỐI CẢNH SAVE HIỆN TẠI]"));
        assert!(prompt.contains("CLB: Arsenal | Quỹ chuyển nhượng: 45M"));
        assert!(prompt.contains("[LỊCH SỬ HỘI THOẠI GẦN ĐÂY]"));
        assert!(prompt.contains("HLV: Đội hình hiện tại thiếu vị trí nào?"));
        assert!(prompt.contains("Trợ lý AI: Thiếu trung vệ dự bị thuận chân trái."));
        assert!(prompt.contains("[CÂU HỎI HIỆN TẠI]\nNên mua trung vệ nào dưới 20M?"));
    }

    #[test]
    fn history_truncation_keeps_last_six_non_empty_turns() {
        let turns: Vec<AiHistoryTurn> = (1..=10)
            .map(|i| AiHistoryTurn {
                role: if i % 2 == 1 {
                    "user".to_string()
                } else {
                    "assistant".to_string()
                },
                content: if i == 9 {
                    "   ".to_string()
                } else {
                    format!("Turn {i}")
                },
            })
            .collect();

        let kept = truncate_history(Some(&turns));
        assert_eq!(kept.len(), 6);
        let contents: Vec<&str> = kept.iter().map(|t| t.content.as_str()).collect();
        // Turn 9 was whitespace-only and filtered out before keeping the last 6.
        assert_eq!(
            contents,
            vec!["Turn 4", "Turn 5", "Turn 6", "Turn 7", "Turn 8", "Turn 10"]
        );
    }

    #[test]
    fn cli_path_ranking_prefers_exe_cmd_ps1_bat_and_skips_extensionless_on_windows() {
        let candidates = vec![
            PathBuf::from(r"E:\Program Files\nodejs\codex"),
            PathBuf::from(r"E:\Program Files\nodejs\codex.bat"),
            PathBuf::from(r"E:\Program Files\nodejs\codex.ps1"),
            PathBuf::from(r"E:\Program Files\nodejs\codex.cmd"),
        ];
        assert_eq!(
            select_best_cli_path(&candidates, true),
            Some(PathBuf::from(r"E:\Program Files\nodejs\codex.cmd"))
        );

        let with_exe = vec![
            PathBuf::from(r"C:\Users\NQT\AppData\Roaming\npm\claude.cmd"),
            PathBuf::from(r"C:\Users\NQT\.local\bin\claude.exe"),
            PathBuf::from(r"C:\Users\NQT\AppData\Roaming\npm\claude.ps1"),
        ];
        assert_eq!(
            select_best_cli_path(&with_exe, true),
            Some(PathBuf::from(r"C:\Users\NQT\.local\bin\claude.exe"))
        );

        // Extensionless POSIX shims alone must never be selected on Windows.
        let only_posix = vec![PathBuf::from(r"E:\Program Files\nodejs\codex")];
        assert_eq!(select_best_cli_path(&only_posix, true), None);

        // On Unix, extensionless binary is preferred over .sh.
        let unix_candidates = vec![
            PathBuf::from("/usr/local/bin/claude.sh"),
            PathBuf::from("/usr/local/bin/claude"),
        ];
        assert_eq!(
            select_best_cli_path(&unix_candidates, false),
            Some(PathBuf::from("/usr/local/bin/claude"))
        );
    }

    #[test]
    fn discover_cli_in_temp_dirs_selects_windows_executable_cleanly() {
        let dir = std::env::temp_dir().join(format!(
            "fm27_ai_discover_test_{}_{}",
            std::process::id(),
            TEMP_FILE_SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        let dir_a = dir.join("dir_a");
        let dir_b = dir.join("dir_b");
        fs::create_dir_all(&dir_a).expect("create dir_a");
        fs::create_dir_all(&dir_b).expect("create dir_b");

        fs::write(dir_a.join("codex"), "#!/bin/sh\n").expect("write posix shim");
        fs::write(dir_a.join("codex.ps1"), "Write-Output 'ps1'").expect("write ps1");
        fs::write(dir_b.join("codex.cmd"), "@echo off\n").expect("write cmd");

        let found = discover_cli_in_dirs("codex", &[dir_a.clone(), dir_b.clone()], true);
        assert_eq!(found, Some(dir_b.join("codex.cmd")));

        fs::write(dir_b.join("codex.exe"), b"MZ").expect("write exe");
        let found_exe = discover_cli_in_dirs("codex", &[dir_a.clone(), dir_b.clone()], true);
        assert_eq!(found_exe, Some(dir_b.join("codex.exe")));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn timeout_clamping_and_recommended_provider_priority() {
        assert_eq!(clamp_timeout_sec(None), 75);
        assert_eq!(clamp_timeout_sec(Some(0)), 15);
        assert_eq!(clamp_timeout_sec(Some(14)), 15);
        assert_eq!(clamp_timeout_sec(Some(45)), 45);
        assert_eq!(clamp_timeout_sec(Some(999)), 180);

        let make_status = |provider: &str, installed: bool| AiCliToolStatus {
            provider: provider.to_string(),
            cli_name: provider.to_string(),
            installed,
            path: None,
            version: None,
            subscription_label: String::new(),
            install_command: String::new(),
            login_command: String::new(),
        };

        assert_eq!(
            compute_recommended_provider(&[
                make_status("anthropic", false),
                make_status("openai", false),
                make_status("google", false),
            ]),
            "offline"
        );
        assert_eq!(
            compute_recommended_provider(&[
                make_status("anthropic", false),
                make_status("openai", false),
                make_status("google", true),
            ]),
            "google"
        );
        assert_eq!(
            compute_recommended_provider(&[
                make_status("anthropic", false),
                make_status("openai", true),
                make_status("google", true),
            ]),
            "openai"
        );
        assert_eq!(
            compute_recommended_provider(&[
                make_status("anthropic", true),
                make_status("openai", true),
                make_status("google", true),
            ]),
            "anthropic"
        );
    }

    #[test]
    fn cli_args_match_exact_provider_invocations() {
        assert_eq!(
            build_cli_args("anthropic", Some("claude-sonnet-4-5"), None).unwrap(),
            vec!["-p", "--output-format", "text", "--model", "claude-sonnet-4-5"]
        );
        assert_eq!(
            build_cli_args("anthropic", None, None).unwrap(),
            vec!["-p", "--output-format", "text"]
        );

        let out_path = PathBuf::from(r"C:\Temp\codex_reply.txt");
        assert_eq!(
            build_cli_args("openai", Some("gpt-5"), Some(&out_path)).unwrap(),
            vec![
                "exec",
                "--skip-git-repo-check",
                "--sandbox",
                "read-only",
                "-o",
                r"C:\Temp\codex_reply.txt",
                "--model",
                "gpt-5",
                "-"
            ]
        );
        assert_eq!(
            build_cli_args("openai", None, Some(&out_path)).unwrap(),
            vec![
                "exec",
                "--skip-git-repo-check",
                "--sandbox",
                "read-only",
                "-o",
                r"C:\Temp\codex_reply.txt",
                "-"
            ]
        );

        assert_eq!(
            build_cli_args("google", Some("gemini-2.5-pro"), None).unwrap(),
            vec!["-m", "gemini-2.5-pro", "-p", ""]
        );
        assert_eq!(
            build_cli_args("google", None, None).unwrap(),
            vec!["-p", ""]
        );
    }

    #[test]
    fn api_key_validation_rejects_missing_empty_or_whitespace_keys() {
        assert!(validate_api_key(None).is_err());
        assert!(validate_api_key(Some("")).is_err());
        assert!(validate_api_key(Some("   \t  ")).is_err());
        assert!(validate_api_key(Some("sk-abc def")).is_err());
        assert!(validate_api_key(Some("sk-abc\ndef")).is_err());
        assert_eq!(
            validate_api_key(Some("  sk-ant-valid-123  ")).unwrap(),
            "sk-ant-valid-123"
        );

        // End-to-end ask_ai_copilot_sync rejects missing API key immediately without spawning.
        let mut req = sample_request();
        req.provider = "anthropic".to_string();
        req.auth_mode = "api_key".to_string();
        req.api_key = Some("   ".to_string());
        let resp = ask_ai_copilot_sync(req);
        assert!(!resp.ok);
        assert_eq!(resp.provider, "anthropic");
        assert_eq!(resp.auth_mode, "api_key");
        assert!(resp
            .error
            .as_deref()
            .unwrap_or("")
            .contains("API Key"));
    }

    #[test]
    fn provider_json_response_extraction_helpers() {
        let anthropic_json = r#"{
            "id": "msg_1",
            "content": [
                { "type": "thinking", "text": "internal" },
                { "type": "text", "text": "Ưu tiên ký Marc Guehi." },
                { "type": "text", "text": "Ngân sách phù hợp 18M." }
            ]
        }"#;
        assert_eq!(
            extract_anthropic_reply(anthropic_json).unwrap(),
            "Ưu tiên ký Marc Guehi.\n\nNgân sách phù hợp 18M."
        );

        let openai_json = r#"{
            "choices": [
                { "message": { "role": "assistant", "content": "Đề xuất sơ đồ 4-2-3-1 Gegenpress." } }
            ]
        }"#;
        assert_eq!(
            extract_openai_reply(openai_json).unwrap(),
            "Đề xuất sơ đồ 4-2-3-1 Gegenpress."
        );

        let openai_parts_json = r#"{
            "choices": [
                {
                    "message": {
                        "role": "assistant",
                        "content": [
                            { "type": "text", "text": "Phần 1." },
                            { "type": "text", "text": "Phần 2." }
                        ]
                    }
                }
            ]
        }"#;
        assert_eq!(
            extract_openai_reply(openai_parts_json).unwrap(),
            "Phần 1.\nPhần 2."
        );

        let google_json = r#"{
            "candidates": [
                {
                    "content": {
                        "role": "model",
                        "parts": [
                            { "thought": true, "text": "suy nghĩ ẩn" },
                            { "text": "Khuyến nghị đẩy wonderkid lên đội một." }
                        ]
                    }
                }
            ]
        }"#;
        assert_eq!(
            extract_google_reply(google_json).unwrap(),
            "Khuyến nghị đẩy wonderkid lên đội một."
        );

        let google_error_json = r#"{
            "error": { "code": 400, "message": "API key not valid." }
        }"#;
        assert_eq!(
            extract_google_reply(google_error_json).unwrap_err(),
            "API key not valid."
        );
    }

    #[test]
    fn iso_timestamp_formatting_and_serde_camel_case_contract() {
        assert_eq!(format_unix_secs_iso(0), "1970-01-01T00:00:00Z");
        assert_eq!(format_unix_secs_iso(1_767_225_600), "2026-01-01T00:00:00Z");

        let resp = AiSubscriptionCheckResponse {
            ok: true,
            providers: vec![AiCliToolStatus {
                provider: "openai".to_string(),
                cli_name: "codex".to_string(),
                installed: true,
                path: Some(r"E:\Program Files\nodejs\codex.cmd".to_string()),
                version: Some("codex-cli 0.172.0".to_string()),
                subscription_label: "ChatGPT Plus / Pro (Codex CLI)".to_string(),
                install_command: "npm i -g @openai/codex".to_string(),
                login_command: "codex login".to_string(),
            }],
            recommended_provider: "openai".to_string(),
            checked_at: "2026-01-01T00:00:00Z".to_string(),
        };
        let v = serde_json::to_value(&resp).expect("serialize check response");
        assert_eq!(v["recommendedProvider"], "openai");
        assert_eq!(v["checkedAt"], "2026-01-01T00:00:00Z");
        assert_eq!(v["providers"][0]["cliName"], "codex");
        assert_eq!(
            v["providers"][0]["subscriptionLabel"],
            "ChatGPT Plus / Pro (Codex CLI)"
        );
        assert_eq!(v["providers"][0]["installCommand"], "npm i -g @openai/codex");
        assert_eq!(v["providers"][0]["loginCommand"], "codex login");

        let copilot_resp = AiCoPilotResponse {
            ok: true,
            provider: "anthropic".to_string(),
            auth_mode: "subscription_cli".to_string(),
            model_used: Some("claude-sonnet-4-5".to_string()),
            reply: "Phân tích đội hình".to_string(),
            elapsed_ms: 420,
            error: None,
            hint: None,
        };
        let cv = serde_json::to_value(&copilot_resp).expect("serialize copilot response");
        assert_eq!(cv["authMode"], "subscription_cli");
        assert_eq!(cv["modelUsed"], "claude-sonnet-4-5");
        assert_eq!(cv["elapsedMs"], 420);
        assert!(cv.get("error").is_none());
        assert!(cv.get("hint").is_none());
    }
}
