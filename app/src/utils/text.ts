import type { FieldItem } from "../types";

/**
 * Normalize text for accent-insensitive search across Vietnamese & European names.
 * Example: "chấn thương" -> "chan thuong", "Đội trưởng" -> "doi truong", "Mbappé" -> "mbappe".
 */
export function normalizeSearch(s: string): string {
  if (!s) return "";
  return s
    .toLowerCase()
    .replace(/[đð]/g, "d")
    .replace(/þ/g, "th")
    .replace(/ø/g, "o")
    .replace(/ł/g, "l")
    .replace(/ı/g, "i")
    .replace(/ß/g, "ss")
    .replace(/æ/g, "ae")
    .replace(/œ/g, "oe")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Accent-insensitive multi-token search matcher.
 * All whitespace-separated tokens in `query` must appear in `haystack`.
 */
export function matchesQuery(haystack: string, query: string): boolean {
  const q = normalizeSearch(query);
  if (!q) return true;
  const h = normalizeSearch(haystack);
  if (!h) return false;
  const tokens = q.split(" ").filter(Boolean);
  return tokens.every((tok) => h.includes(tok));
}

/**
 * Normalize boolean strings coming from FM27 / C# IL2CPP ("True", "False", "1", "0", etc.).
 */
export function normalizeBoolString(val: string): "true" | "false" {
  const norm = (val ?? "").trim().toLowerCase();
  if (
    norm === "true" ||
    norm === "1" ||
    norm === "yes" ||
    norm === "on" ||
    norm === "bật" ||
    norm === "bat"
  ) {
    return "true";
  }
  return "false";
}

/**
 * Format currency cleanly with sign before currency symbol ("-£50.00M")
 * and rounding boundary protection (999_999 -> "£1.00M", never "£1000K").
 */
export function formatMoney(
  n: number | undefined | null,
  currencySymbol = "£"
): string {
  if (n === undefined || n === null || Number.isNaN(n) || !Number.isFinite(n)) {
    return "—";
  }
  const abs = Math.abs(n);
  const sign = n < 0 && abs >= 0.5 ? "-" : "";

  if (abs >= 999_995_000) {
    return `${sign}${currencySymbol}${(abs / 1_000_000_000).toFixed(2)}B`;
  }
  if (abs >= 999_500) {
    return `${sign}${currencySymbol}${(abs / 1_000_000).toFixed(2)}M`;
  }
  if (abs >= 1_000) {
    if (abs < 100_000 && abs % 1_000 !== 0) {
      const k = (abs / 1_000).toFixed(1).replace(/\.0$/, "");
      return `${sign}${currencySymbol}${k}K`;
    }
    return `${sign}${currencySymbol}${Math.round(abs / 1_000)}K`;
  }
  return `${sign}${currencySymbol}${Math.round(abs).toLocaleString("en-US")}`;
}

/**
 * Extract currency symbol (£, €, $, ¥, ₫, ...) from Bridge text such as
 * `club.remainingWageText` ("£350K mỗi tuần") or a field's `displayValue`.
 * Defaults to "£" when no recognized symbol is present.
 */
export function extractCurrencySymbol(text?: string): string {
  if (!text) return "£";
  const match = text.match(/[£€$¥₫₩₹₽]/);
  return match ? match[0] : "£";
}

/**
 * Verified FM27 Nation DB Table Indices (NOT FM UniqueIDs!).
 * Only entries empirically confirmed from live FM27 save captures belong here;
 * unknown indices return null so the UI honestly renders `Quốc gia #<id>`
 * instead of displaying a wrong country.
 */
const VERIFIED_NATION_INDEX_MAP: Readonly<Record<number, string>> = {
  40: "Nam Phi",
  90: "Việt Nam",
  131: "Bỉ",
  138: "Đan Mạch",
  142: "Phần Lan",
  162: "Bồ Đào Nha",
};

export function resolveNationName(
  id: number,
  dynamicMap?: Record<number, string>
): string | null {
  if (!Number.isInteger(id)) return null;
  if (id < 0) return "Chưa chọn";
  if (dynamicMap && dynamicMap[id]) return dynamicMap[id];
  return VERIFIED_NATION_INDEX_MAP[id] ?? null;
}

/**
 * Clean & deduplicate noisy FM27 section breadcrumbs.
 * Example: "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật" -> "Chỉ số chính › Kỹ thuật"
 */
export function cleanPathLabel(path: string): string {
  if (!path || !path.trim()) return "";

  const rawSegments = path
    .split(/\s*[>›]\s*/)
    .map((seg) => seg.trim())
    .filter(Boolean);

  if (rawSegments.length === 0) return "";

  // 1. Deduplicate identical segments (normalized), preserving order
  const deduped: string[] = [];
  const seenNorm = new Set<string>();
  for (const seg of rawSegments) {
    const norm = normalizeSearch(seg);
    if (!norm || seenNorm.has(norm)) continue;
    seenNorm.add(norm);
    deduped.push(seg);
  }

  // 2. Collapse redundant parent prefix segments (e.g., "Chỉ số" right before "Chỉ số chính")
  const collapsed: string[] = [];
  for (let i = 0; i < deduped.length; i++) {
    const cur = deduped[i];
    const next = deduped[i + 1];
    if (next) {
      const curNorm = normalizeSearch(cur);
      const nextNorm = normalizeSearch(next);
      if (nextNorm.startsWith(`${curNorm} `)) {
        continue;
      }
    }
    collapsed.push(cur);
  }

  return collapsed.join(" › ");
}

/**
 * Format any FM27 field value cleanly for Editor displays, Vault diffs, and Freeze rules.
 */
export function formatFieldDisplay(
  field: FieldItem,
  rawVal: string,
  currencySymbol = "£",
  dynamicNationMap?: Record<number, string>
): string {
  const trimmed = (rawVal ?? "").trim();
  const sem = field.semanticType;

  if (sem === "null" || field.kind === "null") {
    return trimmed || field.displayValue || "—";
  }

  if (sem === "string" || field.kind === "string") {
    return trimmed || "—";
  }

  if (sem === "boolean" || field.kind === "boolean") {
    return normalizeBoolString(trimmed) === "true" ? "Bật" : "Tắt";
  }

  if (sem === "wage") {
    const num = Number(trimmed);
    if (trimmed !== "" && !Number.isNaN(num)) {
      return `${formatMoney(num, currencySymbol)}/tuần`;
    }
    return field.displayValue || trimmed || "—";
  }

  if (sem === "currency" || (field.kind === "cash" && sem !== "enum" && sem !== "measurement")) {
    const num = Number(trimmed);
    if (trimmed !== "" && !Number.isNaN(num)) {
      return formatMoney(num, currencySymbol);
    }
    return field.displayValue || trimmed || "—";
  }

  if (sem === "enum" || field.kind === "enum") {
    if (trimmed === field.value && field.displayValue && field.displayValue !== trimmed) {
      return field.displayValue;
    }
    return trimmed ? `ID #${trimmed}` : field.displayValue || "—";
  }

  if (sem === "measurement") {
    if (!trimmed) return field.displayValue || "—";
    return field.unit ? `${trimmed} ${field.unit}` : trimmed;
  }

  if (sem === "percentage") {
    return trimmed ? `${trimmed}%` : "—";
  }

  if (sem === "nationId") {
    if (!trimmed) return "—";
    const num = parseInt(trimmed, 10);
    if (!Number.isNaN(num)) {
      if (num < 0) return "Chưa chọn";
      const nation = resolveNationName(num, dynamicNationMap);
      return nation ? `${nation} (#${num})` : `Quốc gia #${num}`;
    }
    return trimmed || "—";
  }

  if (sem === "date") {
    const candidate =
      trimmed && !/gamedate/i.test(trimmed)
        ? trimmed
        : field.displayValue && !/gamedate/i.test(field.displayValue)
        ? field.displayValue
        : "";
    return candidate || "Ngày trong game (GameDate)";
  }

  if (sem === "color") {
    const src = trimmed || field.displayValue || "";
    const m = src.match(/RGBA\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (m) {
      const r = Number(m[1]);
      const g = Number(m[2]);
      const b = Number(m[3]);
      const hex = `#${[r, g, b]
        .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0"))
        .join("")}`;
      return `${hex.toUpperCase()} (rgb ${r},${g},${b})`;
    }
    return src || "—";
  }

  if (sem === "attr20") {
    return trimmed ? `${trimmed}/20` : "—";
  }

  if (sem === "ability200") {
    if (!trimmed) return "—";
    const num = Number(trimmed);
    if (!Number.isNaN(num) && num >= -10 && num <= -1) {
      return `PA động ${trimmed}`;
    }
    return `${trimmed}/200`;
  }

  if (
    sem === "reputation10k" ||
    sem === "fitness10k" ||
    sem === "fatigue" ||
    sem === "capacity" ||
    sem === "number" ||
    field.kind === "number"
  ) {
    const num = Number(trimmed);
    if (trimmed !== "" && !Number.isNaN(num)) {
      if (Math.abs(num) >= 1_000) {
        return num.toLocaleString("en-US");
      }
      return String(num);
    }
    return trimmed || "—";
  }

  return trimmed || field.displayValue || "—";
}

/**
 * Crisp Vietnamese relative/clock timestamps ("Vừa xong", "2 phút trước", "14:32", "05/12 14:32").
 */
export function formatRelativeTime(iso: string): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;

  const now = new Date();
  const diffSec = Math.floor((now.getTime() - date.getTime()) / 1000);

  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  const clock = `${hh}:${mm}`;

  if (diffSec < 45 && diffSec > -60) {
    return "Vừa xong";
  }
  if (diffSec >= 45 && diffSec < 3600) {
    const mins = Math.max(1, Math.floor(diffSec / 60));
    return `${mins} phút trước`;
  }

  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();

  if (sameDay) {
    return clock;
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();

  if (isYesterday) {
    return `Hôm qua ${clock}`;
  }

  if (diffSec > 0 && diffSec < 7 * 86400) {
    const days = Math.floor(diffSec / 86400);
    return `${days} ngày trước`;
  }

  const dd = String(date.getDate()).padStart(2, "0");
  const mo = String(date.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mo} ${clock}`;
}
