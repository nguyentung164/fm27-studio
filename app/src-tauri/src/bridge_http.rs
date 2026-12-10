//! Native HTTP/1.1 client for the FM27 Bridge (`127.0.0.1:27027`) with a
//! thread-safe, bounded Keep-Alive Connection Pool (`BridgeHttpPool`), strict
//! request validation, incremental chunked/Content-Length response framing,
//! total-deadline read timeout enforcement, and a 40-entry telemetry ring buffer.

use serde::Serialize;
use std::collections::{HashMap, VecDeque};
use std::io::{ErrorKind, Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub(crate) const BRIDGE_ADDR: &str = "127.0.0.1:27027";
pub(crate) const BRIDGE_CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
pub(crate) const BRIDGE_READ_TIMEOUT: Duration = Duration::from_secs(35);
pub(crate) const BRIDGE_WRITE_TIMEOUT: Duration = Duration::from_secs(10);
pub(crate) const BRIDGE_POOL_MAX_IDLE: usize = 6;
pub(crate) const BRIDGE_POOL_IDLE_TTL: Duration = Duration::from_secs(25);
pub(crate) const BRIDGE_TELEMETRY_CAPACITY: usize = 40;
pub(crate) const BRIDGE_TELEMETRY_MAX_PATH_CHARS: usize = 160;
pub(crate) const BRIDGE_TELEMETRY_MAX_ERROR_CHARS: usize = 300;
pub(crate) const MAX_HEADER_BYTES: usize = 64 * 1024;
pub(crate) const MAX_RESPONSE_BYTES: usize = 32 * 1024 * 1024;
pub(crate) const MAX_INFORMATIONAL_RESPONSES: usize = 16;

pub(crate) fn build_bridge_http_request(
    method: &str,
    path: &str,
    body: Option<&str>,
) -> Result<String, String> {
    build_bridge_http_request_with_keepalive(method, path, body, true)
}

pub(crate) fn build_bridge_http_request_with_keepalive(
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

struct PooledConn {
    stream: TcpStream,
    last_used: Instant,
}

/// Performs a fast non-blocking `peek(1)` liveness probe on an idle pooled socket.
///
/// - `Err(WouldBlock)`: healthy idle socket with no peer close or stray bytes.
/// - `Ok(0)`: peer already closed the socket (`FIN`) -> stale, discard before write.
/// - `Ok(_)`: unexpected buffered bytes on an idle socket (protocol desync) -> discard.
/// - `Err(_)`: socket error (`ConnectionReset`, `BrokenPipe`, etc.) -> discard.
fn is_pooled_stream_alive(stream: &TcpStream) -> bool {
    if stream.set_nonblocking(true).is_err() {
        return false;
    }
    let mut byte = [0u8; 1];
    let alive = matches!(stream.peek(&mut byte), Err(e) if e.kind() == ErrorKind::WouldBlock);
    if stream.set_nonblocking(false).is_err() {
        return false;
    }
    alive
}

/// Thread-safe bounded HTTP/1.1 Keep-Alive connection pool keyed by `SocketAddr`.
///
/// Maintains up to `max_idle_per_host` idle `TcpStream`s per `host:port` (default: 6)
/// with an idle TTL (`idle_ttl`, default: 25s). Uses `VecDeque<PooledConn>` for LIFO
/// checkout of the freshest warm socket and O(1) FIFO eviction of the oldest idle socket.
pub(crate) struct BridgeHttpPool {
    pools: Mutex<HashMap<SocketAddr, VecDeque<PooledConn>>>,
    max_idle_per_host: usize,
    idle_ttl: Duration,
}

impl BridgeHttpPool {
    pub(crate) fn new(max_idle_per_host: usize, idle_ttl: Duration) -> Self {
        Self {
            pools: Mutex::new(HashMap::new()),
            max_idle_per_host,
            idle_ttl,
        }
    }

    /// Checks out the freshest healthy idle `TcpStream` for `addr`, discarding expired
    /// or peer-closed sockets automatically before returning.
    pub(crate) fn checkout_idle(&self, addr: SocketAddr) -> Option<TcpStream> {
        loop {
            let candidate = {
                let now = Instant::now();
                let mut guard = self.pools.lock().unwrap_or_else(|e| e.into_inner());
                let deque = guard.get_mut(&addr)?;
                deque.retain(|entry| now.saturating_duration_since(entry.last_used) < self.idle_ttl);
                let popped = deque.pop_back().map(|entry| entry.stream);
                if deque.is_empty() {
                    guard.remove(&addr);
                }
                popped
            }?;

            if is_pooled_stream_alive(&candidate) {
                return Some(candidate);
            }
            // Discard dead/closed/desynced idle socket and inspect any remaining pooled sockets.
            drop(candidate);
        }
    }

    /// Returns a cleanly framed, reusable `TcpStream` to the pool for `addr`.
    /// Evicts expired entries and oldest idle connections beyond `max_idle_per_host`.
    pub(crate) fn checkin(&self, addr: SocketAddr, stream: TcpStream) {
        if self.max_idle_per_host == 0 {
            return;
        }
        let _ = stream.set_nodelay(true);
        let now = Instant::now();
        let mut guard = self.pools.lock().unwrap_or_else(|e| e.into_inner());
        let deque = guard
            .entry(addr)
            .or_insert_with(|| VecDeque::with_capacity(self.max_idle_per_host));
        deque.retain(|entry| now.saturating_duration_since(entry.last_used) < self.idle_ttl);
        while deque.len() >= self.max_idle_per_host {
            deque.pop_front();
        }
        deque.push_back(PooledConn {
            stream,
            last_used: now,
        });
    }

    #[cfg(test)]
    fn idle_len(&self, addr: SocketAddr) -> usize {
        self.pools
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(&addr)
            .map_or(0, VecDeque::len)
    }
}

static BRIDGE_POOL: OnceLock<BridgeHttpPool> = OnceLock::new();

fn global_bridge_pool() -> &'static BridgeHttpPool {
    BRIDGE_POOL.get_or_init(|| BridgeHttpPool::new(BRIDGE_POOL_MAX_IDLE, BRIDGE_POOL_IDLE_TTL))
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BridgeTelemetryEntry {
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
pub(crate) struct BridgeTelemetrySnapshot {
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

pub(crate) fn get_bridge_telemetry_json() -> Result<String, String> {
    let guard = global_bridge_telemetry()
        .lock()
        .unwrap_or_else(|e| e.into_inner());
    let snapshot = build_telemetry_snapshot(&guard);
    serde_json::to_string(&snapshot)
        .map_err(|e| format!("Failed to serialize bridge telemetry: {e}"))
}

fn configure_bridge_stream(stream: &TcpStream, read_timeout: Duration) {
    let _ = stream.set_nodelay(true);
    let _ = stream.set_read_timeout(Some(read_timeout));
    let _ = stream.set_write_timeout(Some(BRIDGE_WRITE_TIMEOUT));
}

fn connect_fresh_bridge_stream(
    addr: SocketAddr,
    addr_label: &str,
    read_timeout: Duration,
) -> Result<TcpStream, String> {
    let stream = TcpStream::connect_timeout(&addr, BRIDGE_CONNECT_TIMEOUT).map_err(|e| {
        format!(
            "Không kết nối được FM27 ({addr_label}): {e}. Hãy mở FM27 và đảm bảo FM27StudioBridge.dll đã được nạp."
        )
    })?;
    configure_bridge_stream(&stream, read_timeout);
    Ok(stream)
}

fn is_idempotent_http_method(method: &str) -> bool {
    let trimmed = method.trim();
    trimmed.is_empty()
        || trimmed.eq_ignore_ascii_case("GET")
        || trimmed.eq_ignore_ascii_case("HEAD")
        || trimmed.eq_ignore_ascii_case("OPTIONS")
}

fn is_stale_write_error(err: &std::io::Error) -> bool {
    matches!(
        err.kind(),
        ErrorKind::BrokenPipe
            | ErrorKind::ConnectionReset
            | ErrorKind::ConnectionAborted
            | ErrorKind::WriteZero
            | ErrorKind::UnexpectedEof
    )
}

/// Writes `req_bytes` to `stream`, returning `(error, bytes_written)` if an I/O failure
/// interrupts writing before completion so callers can determine whether a safe retry is allowed.
fn write_request_tracking_progress(
    stream: &mut TcpStream,
    req_bytes: &[u8],
) -> Result<(), (std::io::Error, usize)> {
    let mut written = 0usize;
    while written < req_bytes.len() {
        match stream.write(&req_bytes[written..]) {
            Ok(0) => {
                return Err((
                    std::io::Error::new(ErrorKind::WriteZero, "failed to write whole request"),
                    written,
                ));
            }
            Ok(n) => written += n,
            Err(e) if e.kind() == ErrorKind::Interrupted => continue,
            Err(e) => return Err((e, written)),
        }
    }
    stream.flush().map_err(|e| (e, written))
}

#[derive(Debug)]
pub(crate) struct BridgeExecSuccess {
    pub(crate) status_code: u16,
    pub(crate) body: String,
    pub(crate) reused_conn: bool,
}

#[derive(Debug)]
pub(crate) struct BridgeExecError {
    pub(crate) status_code: u16,
    pub(crate) reused_conn: bool,
    pub(crate) message: String,
}

pub(crate) fn execute_bridge_request_with_pool(
    pool: &BridgeHttpPool,
    addr: SocketAddr,
    addr_label: &str,
    method: &str,
    req_bytes: &[u8],
) -> Result<BridgeExecSuccess, BridgeExecError> {
    execute_bridge_request_with_pool_timeout(
        pool,
        addr,
        addr_label,
        method,
        req_bytes,
        BRIDGE_READ_TIMEOUT,
    )
}

pub(crate) fn execute_bridge_request_with_pool_timeout(
    pool: &BridgeHttpPool,
    addr: SocketAddr,
    addr_label: &str,
    method: &str,
    req_bytes: &[u8],
    read_timeout: Duration,
) -> Result<BridgeExecSuccess, BridgeExecError> {
    let is_idempotent = is_idempotent_http_method(method);

    if let Some(mut stream) = pool.checkout_idle(addr) {
        configure_bridge_stream(&stream, read_timeout);
        match write_request_tracking_progress(&mut stream, req_bytes) {
            Ok(()) => match read_http_response_detailed(&mut stream, read_timeout) {
                Ok(meta) => {
                    if meta.reusable {
                        pool.checkin(addr, stream);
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
                Err(HttpReadError::StaleBeforeHeaders(msg)) => {
                    drop(stream);
                    if !is_idempotent {
                        // Never double-submit a mutating request (POST/PUT/PATCH/DELETE)
                        // once its bytes have already been handed to the OS TCP stack.
                        return Err(BridgeExecError {
                            status_code: 0,
                            reused_conn: true,
                            message: msg,
                        });
                    }
                    // Stale idle socket closed before sending any response bytes on an
                    // idempotent request: discard and transparently retry ONCE on a fresh socket.
                }
                Err(HttpReadError::Fatal(msg)) => {
                    drop(stream);
                    return Err(BridgeExecError {
                        status_code: 0,
                        reused_conn: true,
                        message: msg,
                    });
                }
            },
            Err((err, bytes_written)) => {
                drop(stream);
                let safe_to_retry =
                    is_stale_write_error(&err) && (bytes_written < req_bytes.len() || is_idempotent);
                if !safe_to_retry {
                    return Err(BridgeExecError {
                        status_code: 0,
                        reused_conn: true,
                        message: format!("Gửi yêu cầu tới FM27 thất bại: {err}"),
                    });
                }
                // Reused socket died before request write completed (or idempotent method):
                // fall through and retry ONCE on a fresh socket.
            }
        }
    }

    let mut stream = connect_fresh_bridge_stream(addr, addr_label, read_timeout).map_err(|msg| {
        BridgeExecError {
            status_code: 0,
            reused_conn: false,
            message: msg,
        }
    })?;

    write_request_tracking_progress(&mut stream, req_bytes).map_err(|(e, _)| BridgeExecError {
        status_code: 0,
        reused_conn: false,
        message: format!("Gửi yêu cầu tới FM27 thất bại: {e}"),
    })?;

    let meta = read_http_response_detailed(&mut stream, read_timeout).map_err(|err| {
        BridgeExecError {
            status_code: 0,
            reused_conn: false,
            message: err.into_message(),
        }
    })?;

    if meta.reusable {
        pool.checkin(addr, stream);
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

pub(crate) fn bridge_request_sync(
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

    match execute_bridge_request_with_pool(
        global_bridge_pool(),
        addr,
        BRIDGE_ADDR,
        &telemetry_method,
        req.as_bytes(),
    ) {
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
                error: Some(truncate_chars(
                    &err.message,
                    BRIDGE_TELEMETRY_MAX_ERROR_CHARS,
                )),
                timestamp_ms: now_unix_ms(),
            });
            Err(err.message)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Cursor;
    use std::net::TcpListener;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::{mpsc, Arc};
    use std::thread;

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

    fn read_one_http_request(stream: &mut TcpStream) -> Option<String> {
        let mut buf = Vec::new();
        let mut chunk = [0u8; 2048];
        let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
        let mut content_length: Option<usize> = None;
        let mut header_end: Option<usize> = None;

        loop {
            if let Some(body_start) = header_end {
                let expected = body_start + content_length.unwrap_or(0);
                if buf.len() >= expected {
                    return Some(String::from_utf8_lossy(&buf[..expected]).into_owned());
                }
            }
            match stream.read(&mut chunk) {
                Ok(0) => return None,
                Ok(n) => {
                    buf.extend_from_slice(&chunk[..n]);
                    if header_end.is_none() {
                        if let Some(pos) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
                            let hdr_str = String::from_utf8_lossy(&buf[..pos]);
                            for line in hdr_str.lines().skip(1) {
                                if let Some((k, v)) = line.split_once(':') {
                                    if k.trim().eq_ignore_ascii_case("content-length") {
                                        content_length = v.trim().parse::<usize>().ok();
                                    }
                                }
                            }
                            header_end = Some(pos + 4);
                        }
                    }
                }
                Err(_) => return None,
            }
        }
    }

    fn send_json_response(stream: &mut TcpStream, body: &str, close: bool) {
        let conn = if close { "close" } else { "keep-alive" };
        let resp = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: {conn}\r\n\r\n{body}",
            body.len()
        );
        stream.write_all(resp.as_bytes()).expect("write response");
        stream.flush().expect("flush response");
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
        let wire =
            b"HTTP/1.1 100 Continue\r\n\r\nHTTP/1.1 200 OK\r\nContent-Length: 11\r\n\r\n{\"ok\":true}";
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
        assert!(parse_http_headers(b"HTTP/1.1 200 OK\r\nContent-Length: abc\r\n").is_err());
        assert!(parse_http_headers(b"HTTP/1.1 200 OK\r\nContent-Length: -5\r\n").is_err());
        assert!(parse_http_headers(b"HTTP/1.1 200 OK\r\nContent-Length: +10\r\n").is_err());
        assert!(parse_http_headers(b"HTTP/1.1 200 OK\r\nContent-Length: \r\n").is_err());
        assert!(parse_http_headers(
            b"HTTP/1.1 200 OK\r\nContent-Length: 5\r\nContent-Length: 10\r\n"
        )
        .is_err());
        assert!(parse_http_headers(
            b"HTTP/1.1 200 OK\r\nContent-Length: 999999999999999999999999999999\r\n"
        )
        .is_err());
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
            assert!(read_one_http_request(&mut s1).is_some());
            send_json_response(&mut s1, r#"{"conn":1,"req":1}"#, false);
            assert!(read_one_http_request(&mut s1).is_some());
            send_json_response(&mut s1, r#"{"conn":1,"req":2}"#, false);
            let _ = s1.shutdown(std::net::Shutdown::Both);
            drop(s1);
            let _ = closed_tx.send(());

            // Connection 2: serves request 3 (keep-alive), then request 4 with Connection: close.
            let (mut s2, _) = listener.accept().expect("accept conn 2");
            accepted_srv.fetch_add(1, Ordering::SeqCst);
            assert!(read_one_http_request(&mut s2).is_some());
            send_json_response(&mut s2, r#"{"conn":2,"req":3}"#, false);
            assert!(read_one_http_request(&mut s2).is_some());
            send_json_response(&mut s2, r#"{"conn":2,"req":4}"#, true);
            drop(s2);

            // Connection 3: serves request 5 cleanly, then sends partial bytes + EOF on request 6.
            let (mut s3, _) = listener.accept().expect("accept conn 3");
            accepted_srv.fetch_add(1, Ordering::SeqCst);
            assert!(read_one_http_request(&mut s3).is_some());
            send_json_response(&mut s3, r#"{"conn":3,"req":5}"#, false);
            assert!(read_one_http_request(&mut s3).is_some());
            s3.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 50\r\n\r\npartial")
                .expect("write partial");
            let _ = s3.flush();
            let _ = s3.shutdown(std::net::Shutdown::Both);
            drop(s3);
        });

        let pool = BridgeHttpPool::new(BRIDGE_POOL_MAX_IDLE, BRIDGE_POOL_IDLE_TTL);
        let req = build_bridge_http_request("GET", "/api/status", None).unwrap();

        // Request 1: opens fresh TCP connection #1 and returns it to pool.
        let r1 = execute_bridge_request_with_pool(&pool, addr, &addr_label, "GET", req.as_bytes())
            .expect("req 1 should succeed");
        assert_eq!(r1.status_code, 200);
        assert_eq!(r1.body, r#"{"conn":1,"req":1}"#);
        assert!(!r1.reused_conn);
        assert_eq!(pool.idle_len(addr), 1);
        assert_eq!(accepted.load(Ordering::SeqCst), 1);

        // Request 2: reuses the SAME TCP socket #1 (still only 1 accepted connection!).
        let r2 = execute_bridge_request_with_pool(&pool, addr, &addr_label, "GET", req.as_bytes())
            .expect("req 2 should reuse socket");
        assert_eq!(r2.status_code, 200);
        assert_eq!(r2.body, r#"{"conn":1,"req":2}"#);
        assert!(r2.reused_conn);
        assert_eq!(pool.idle_len(addr), 1);
        assert_eq!(accepted.load(Ordering::SeqCst), 1);

        // Wait until server has closed idle socket #1 so the pooled connection is stale.
        closed_rx
            .recv_timeout(Duration::from_secs(5))
            .expect("server should close conn 1");
        thread::sleep(Duration::from_millis(20));

        // Request 3: hits stale socket EOF before headers and transparently retries on conn #2.
        let r3 = execute_bridge_request_with_pool(&pool, addr, &addr_label, "GET", req.as_bytes())
            .expect("req 3 should transparently retry stale socket");
        assert_eq!(r3.status_code, 200);
        assert_eq!(r3.body, r#"{"conn":2,"req":3}"#);
        assert!(!r3.reused_conn);
        assert_eq!(pool.idle_len(addr), 1);
        assert_eq!(accepted.load(Ordering::SeqCst), 2);

        // Request 4: reuses conn #2, receives Connection: close, so socket is NOT returned to pool.
        let r4 = execute_bridge_request_with_pool(&pool, addr, &addr_label, "GET", req.as_bytes())
            .expect("req 4 should succeed on reused conn 2");
        assert_eq!(r4.body, r#"{"conn":2,"req":4}"#);
        assert!(r4.reused_conn);
        assert_eq!(pool.idle_len(addr), 0);
        assert_eq!(accepted.load(Ordering::SeqCst), 2);

        // Request 5: opens conn #3 and pools it.
        let r5 = execute_bridge_request_with_pool(&pool, addr, &addr_label, "GET", req.as_bytes())
            .expect("req 5 should succeed on conn 3");
        assert_eq!(r5.body, r#"{"conn":3,"req":5}"#);
        assert!(!r5.reused_conn);
        assert_eq!(pool.idle_len(addr), 1);
        assert_eq!(accepted.load(Ordering::SeqCst), 3);

        // Request 6: reused conn #3 fails AFTER partial bytes -> MUST NOT retry.
        let err6 =
            execute_bridge_request_with_pool(&pool, addr, &addr_label, "GET", req.as_bytes())
                .expect_err("partial response EOF must fail without retry");
        assert!(err6.reused_conn);
        assert!(err6.message.contains("ngắt giữa chừng"));
        assert_eq!(pool.idle_len(addr), 0);
        assert_eq!(accepted.load(Ordering::SeqCst), 3);

        server.join().expect("server thread should finish cleanly");
    }

    #[test]
    fn tcp_keepalive_reuses_single_accepted_connection_for_sequential_requests() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind keepalive listener");
        let addr = listener.local_addr().unwrap();
        let addr_label = addr.to_string();
        let accepted = Arc::new(AtomicUsize::new(0));
        let accepted_srv = Arc::clone(&accepted);
        let (done_tx, done_rx) = mpsc::channel::<()>();

        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept single keep-alive conn");
            accepted_srv.fetch_add(1, Ordering::SeqCst);

            let raw1 = read_one_http_request(&mut stream).expect("read req 1");
            assert!(raw1.starts_with("GET /api/status HTTP/1.1\r\n"));
            assert!(raw1.contains("Connection: keep-alive\r\n"));
            send_json_response(&mut stream, r#"{"step":1,"ok":true}"#, false);

            let raw2 = read_one_http_request(&mut stream).expect("read req 2");
            assert!(raw2.starts_with("POST /api/write HTTP/1.1\r\n"));
            assert!(raw2.contains("Connection: keep-alive\r\n"));
            assert!(raw2.ends_with(r#"{"id":42}"#));
            send_json_response(&mut stream, r#"{"step":2,"ok":true}"#, false);

            // Keep server socket open until client verifies pooled socket state.
            let _ = done_rx.recv_timeout(Duration::from_secs(5));
        });

        let pool = BridgeHttpPool::new(BRIDGE_POOL_MAX_IDLE, BRIDGE_POOL_IDLE_TTL);

        let req1 = build_bridge_http_request("GET", "/api/status", None).unwrap();
        let res1 = execute_bridge_request_with_pool(&pool, addr, &addr_label, "GET", req1.as_bytes())
            .expect("first keep-alive request succeeds");
        assert_eq!(res1.status_code, 200);
        assert_eq!(res1.body, r#"{"step":1,"ok":true}"#);
        assert!(!res1.reused_conn);
        assert_eq!(accepted.load(Ordering::SeqCst), 1);
        assert_eq!(pool.idle_len(addr), 1);

        let req2 = build_bridge_http_request("POST", "/api/write", Some(r#"{"id":42}"#)).unwrap();
        let res2 =
            execute_bridge_request_with_pool(&pool, addr, &addr_label, "POST", req2.as_bytes())
                .expect("second sequential request reuses same TCP connection");
        assert_eq!(res2.status_code, 200);
        assert_eq!(res2.body, r#"{"step":2,"ok":true}"#);
        assert!(res2.reused_conn);
        assert_eq!(accepted.load(Ordering::SeqCst), 1);
        assert_eq!(pool.idle_len(addr), 1);

        // Verify TCP_NODELAY is enabled on the pooled connection.
        let checked_out = pool
            .checkout_idle(addr)
            .expect("pooled socket should still be alive");
        assert!(checked_out.nodelay().unwrap_or(false));
        drop(checked_out);

        let _ = done_tx.send(());
        server.join().expect("server thread finishes cleanly");
    }

    #[test]
    fn tcp_stale_idle_socket_and_post_no_double_retry() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind stale/post listener");
        let addr = listener.local_addr().unwrap();
        let addr_label = addr.to_string();
        let accepted = Arc::new(AtomicUsize::new(0));
        let accepted_srv = Arc::clone(&accepted);
        let post_hits = Arc::new(AtomicUsize::new(0));
        let post_hits_srv = Arc::clone(&post_hits);
        let (closed_tx, closed_rx) = mpsc::channel::<()>();

        let server = thread::spawn(move || {
            // Conn 1: serves GET #1, then immediately closes idle socket before GET #2.
            let (mut s1, _) = listener.accept().expect("accept conn 1");
            accepted_srv.fetch_add(1, Ordering::SeqCst);
            assert!(read_one_http_request(&mut s1).is_some());
            send_json_response(&mut s1, r#"{"get":1}"#, false);
            let _ = s1.shutdown(std::net::Shutdown::Both);
            drop(s1);
            let _ = closed_tx.send(());

            // Conn 2: serves GET #2 cleanly, then on GET #3 reads full request and closes
            // with 0 response bytes (simulating server idle-timeout race AFTER write completed).
            let (mut s2, _) = listener.accept().expect("accept conn 2");
            accepted_srv.fetch_add(1, Ordering::SeqCst);
            assert!(read_one_http_request(&mut s2).is_some());
            send_json_response(&mut s2, r#"{"get":2}"#, false);
            assert!(read_one_http_request(&mut s2).is_some());
            let _ = s2.shutdown(std::net::Shutdown::Both);
            drop(s2);

            // Conn 3: serves retried GET #3 cleanly, then reads mutating POST #1 and closes
            // with 0 response bytes -> client MUST NOT double-POST!
            let (mut s3, _) = listener.accept().expect("accept conn 3");
            accepted_srv.fetch_add(1, Ordering::SeqCst);
            assert!(read_one_http_request(&mut s3).is_some());
            send_json_response(&mut s3, r#"{"get":3,"retried":true}"#, false);
            let raw_post = read_one_http_request(&mut s3).expect("receive mutating POST once");
            assert!(raw_post.starts_with("POST /api/mutate HTTP/1.1\r\n"));
            post_hits_srv.fetch_add(1, Ordering::SeqCst);
            let _ = s3.shutdown(std::net::Shutdown::Both);
            drop(s3);
        });

        let pool = BridgeHttpPool::new(BRIDGE_POOL_MAX_IDLE, BRIDGE_POOL_IDLE_TTL);
        let get_req = build_bridge_http_request("GET", "/api/status", None).unwrap();
        let post_req =
            build_bridge_http_request("POST", "/api/mutate", Some(r#"{"delta":10}"#)).unwrap();

        // GET #1 populates pool with conn #1.
        let r1 =
            execute_bridge_request_with_pool(&pool, addr, &addr_label, "GET", get_req.as_bytes())
                .expect("GET #1 succeeds");
        assert_eq!(r1.body, r#"{"get":1}"#);
        assert_eq!(accepted.load(Ordering::SeqCst), 1);

        // Wait for server to close idle conn #1.
        closed_rx
            .recv_timeout(Duration::from_secs(5))
            .expect("conn #1 closed");
        thread::sleep(Duration::from_millis(20));

        // GET #2 detects stale idle conn #1 and transparently opens conn #2.
        let r2 =
            execute_bridge_request_with_pool(&pool, addr, &addr_label, "GET", get_req.as_bytes())
                .expect("GET #2 recovers from stale idle socket");
        assert_eq!(r2.body, r#"{"get":2}"#);
        assert!(!r2.reused_conn);
        assert_eq!(accepted.load(Ordering::SeqCst), 2);
        assert_eq!(pool.idle_len(addr), 1);

        // GET #3 writes onto live conn #2, hits server race-close with 0 bytes -> idempotent GET
        // transparently retries ONCE on conn #3 and succeeds!
        let r3 =
            execute_bridge_request_with_pool(&pool, addr, &addr_label, "GET", get_req.as_bytes())
                .expect("idempotent GET #3 retries once after 0-byte close");
        assert_eq!(r3.body, r#"{"get":3,"retried":true}"#);
        assert!(!r3.reused_conn);
        assert_eq!(accepted.load(Ordering::SeqCst), 3);
        assert_eq!(pool.idle_len(addr), 1);

        // Mutating POST writes onto live conn #3, server receives it and closes with 0 bytes ->
        // client MUST return Err and NEVER double-POST onto a 4th connection!
        let post_err = execute_bridge_request_with_pool(
            &pool,
            addr,
            &addr_label,
            "POST",
            post_req.as_bytes(),
        )
        .expect_err("mutating POST must not retry after request bytes were already written");
        assert!(post_err.reused_conn);
        assert_eq!(post_hits.load(Ordering::SeqCst), 1);
        assert_eq!(accepted.load(Ordering::SeqCst), 3);
        assert_eq!(pool.idle_len(addr), 0);

        server.join().expect("server thread finishes cleanly");
    }

    #[test]
    fn tcp_chunked_transfer_encoding_and_content_length_over_keepalive() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind framing listener");
        let addr = listener.local_addr().unwrap();
        let addr_label = addr.to_string();
        let accepted = Arc::new(AtomicUsize::new(0));
        let accepted_srv = Arc::clone(&accepted);

        let server = thread::spawn(move || {
            let (mut stream, _) = listener.accept().expect("accept framing conn");
            accepted_srv.fetch_add(1, Ordering::SeqCst);

            // Request 1: respond with multi-chunk Transfer-Encoding: chunked + extension + trailer.
            assert!(read_one_http_request(&mut stream).is_some());
            let c1 = r#"{"mode":"#;
            let c2 = r#""chunked", "#;
            let c3 = r#""ok":true}"#;
            let chunked_resp = format!(
                "HTTP/1.1 200 OK\r\n\
                 Content-Type: application/json\r\n\
                 Transfer-Encoding: chunked\r\n\
                 Connection: keep-alive\r\n\
                 \r\n\
                 {:X};part=1\r\n{c1}\r\n\
                 {:X}\r\n{c2}\r\n\
                 {:X}\r\n{c3}\r\n\
                 0;done=1\r\n\
                 X-Frame-Check: ok\r\n\
                 \r\n",
                c1.len(),
                c2.len(),
                c3.len()
            );
            stream
                .write_all(chunked_resp.as_bytes())
                .expect("write chunked response");
            stream.flush().expect("flush chunked response");

            // Request 2 on the SAME connection: respond with Content-Length framing.
            assert!(read_one_http_request(&mut stream).is_some());
            send_json_response(&mut stream, r#"{"mode":"content-length","ok":true}"#, false);
        });

        let pool = BridgeHttpPool::new(BRIDGE_POOL_MAX_IDLE, BRIDGE_POOL_IDLE_TTL);
        let req = build_bridge_http_request("GET", "/api/status", None).unwrap();

        let r1 = execute_bridge_request_with_pool(&pool, addr, &addr_label, "GET", req.as_bytes())
            .expect("chunked response decodes cleanly");
        assert_eq!(r1.status_code, 200);
        assert_eq!(r1.body, r#"{"mode":"chunked", "ok":true}"#);
        assert!(!r1.reused_conn);
        assert_eq!(pool.idle_len(addr), 1);

        let r2 = execute_bridge_request_with_pool(&pool, addr, &addr_label, "GET", req.as_bytes())
            .expect("content-length response reuses same TCP connection");
        assert_eq!(r2.status_code, 200);
        assert_eq!(r2.body, r#"{"mode":"content-length","ok":true}"#);
        assert!(r2.reused_conn);
        assert_eq!(accepted.load(Ordering::SeqCst), 1);
        assert_eq!(pool.idle_len(addr), 1);

        drop(pool);
        server.join().expect("server thread finishes cleanly");
    }

    #[test]
    fn tcp_strict_read_timeout_enforced_and_drops_timed_out_socket() {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind timeout listener");
        let addr = listener.local_addr().unwrap();
        let addr_label = addr.to_string();
        let (done_tx, done_rx) = mpsc::channel::<()>();

        let server = thread::spawn(move || {
            // Conn 1: reads request and stalls completely without sending headers.
            let (mut s1, _) = listener.accept().expect("accept stalled-header conn");
            assert!(read_one_http_request(&mut s1).is_some());

            // Conn 2: sends headers + partial body, then stalls before Content-Length completes.
            let (mut s2, _) = listener.accept().expect("accept stalled-body conn");
            assert!(read_one_http_request(&mut s2).is_some());
            s2.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\npartial")
                .expect("write partial body");
            let _ = s2.flush();

            // Keep both sockets open until client assertions finish.
            let _ = done_rx.recv_timeout(Duration::from_secs(5));
            drop(s1);
            drop(s2);
        });

        let pool = BridgeHttpPool::new(BRIDGE_POOL_MAX_IDLE, BRIDGE_POOL_IDLE_TTL);
        let req = build_bridge_http_request("GET", "/api/status", None).unwrap();
        let read_timeout = Duration::from_millis(120);

        let t1 = Instant::now();
        let err1 = execute_bridge_request_with_pool_timeout(
            &pool,
            addr,
            &addr_label,
            "GET",
            req.as_bytes(),
            read_timeout,
        )
        .expect_err("stalled headers must time out");
        assert!(err1.message.contains("Hết thời gian chờ phản hồi"));
        assert!(t1.elapsed() < Duration::from_secs(2));
        assert_eq!(pool.idle_len(addr), 0);

        let t2 = Instant::now();
        let err2 = execute_bridge_request_with_pool_timeout(
            &pool,
            addr,
            &addr_label,
            "GET",
            req.as_bytes(),
            read_timeout,
        )
        .expect_err("stalled partial body must time out");
        assert!(err2.message.contains("Hết thời gian chờ phản hồi"));
        assert!(t2.elapsed() < Duration::from_secs(2));
        assert_eq!(pool.idle_len(addr), 0);

        let _ = done_tx.send(());
        server.join().expect("server thread finishes cleanly");
    }

    #[test]
    fn pool_isolates_endpoints_by_host_port_and_caps_at_six_idle() {
        assert_eq!(BRIDGE_POOL_MAX_IDLE, 6);

        let listener_a = TcpListener::bind("127.0.0.1:0").expect("bind listener A");
        let addr_a = listener_a.local_addr().unwrap();
        let listener_b = TcpListener::bind("127.0.0.1:0").expect("bind listener B");
        let addr_b = listener_b.local_addr().unwrap();

        let (release_tx, release_rx) = mpsc::channel::<()>();
        let server_a = thread::spawn(move || {
            let mut held = Vec::new();
            for _ in 0..9 {
                if let Ok((s, _)) = listener_a.accept() {
                    held.push(s);
                }
            }
            let _ = release_rx.recv_timeout(Duration::from_secs(5));
            held
        });
        let (release_b_tx, release_b_rx) = mpsc::channel::<()>();
        let server_b = thread::spawn(move || {
            let mut held = Vec::new();
            for _ in 0..2 {
                if let Ok((s, _)) = listener_b.accept() {
                    held.push(s);
                }
            }
            let _ = release_b_rx.recv_timeout(Duration::from_secs(5));
            held
        });

        let pool = BridgeHttpPool::new(BRIDGE_POOL_MAX_IDLE, BRIDGE_POOL_IDLE_TTL);
        for _ in 0..8 {
            pool.checkin(addr_a, TcpStream::connect(addr_a).expect("connect A"));
        }
        for _ in 0..2 {
            pool.checkin(addr_b, TcpStream::connect(addr_b).expect("connect B"));
        }

        // Pool caps addr_a at max 6 idle connections while keeping addr_b isolated at 2.
        assert_eq!(pool.idle_len(addr_a), BRIDGE_POOL_MAX_IDLE);
        assert_eq!(pool.idle_len(addr_b), 2);

        // Short TTL expiration prunes expired idle sockets cleanly.
        let short_ttl_pool = BridgeHttpPool::new(BRIDGE_POOL_MAX_IDLE, Duration::from_millis(15));
        short_ttl_pool.checkin(addr_a, TcpStream::connect(addr_a).expect("connect TTL"));
        assert_eq!(short_ttl_pool.idle_len(addr_a), 1);
        thread::sleep(Duration::from_millis(30));
        assert!(short_ttl_pool.checkout_idle(addr_a).is_none());
        assert_eq!(short_ttl_pool.idle_len(addr_a), 0);

        drop(pool);
        drop(short_ttl_pool);
        let _ = release_tx.send(());
        let _ = release_b_tx.send(());
        let _ = server_a.join();
        let _ = server_b.join();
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
