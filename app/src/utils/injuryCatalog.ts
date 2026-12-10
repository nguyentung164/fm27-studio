import type { RamInjuryEntry } from "../types";
import { normalizeSearch } from "./text";

export interface InjurySeverityMeta {
  level: "mild" | "moderate" | "severe" | "critical";
  label: string;
  darkClass: string;
  lightClass: string;
}

const SEVERITY_META: Readonly<Record<InjurySeverityMeta["level"], InjurySeverityMeta>> = {
  mild: {
    level: "mild",
    label: "Nhẹ",
    darkClass: "bg-emerald-500/18 text-emerald-300",
    lightClass: "bg-emerald-500/14 text-emerald-700",
  },
  moderate: {
    level: "moderate",
    label: "Trung bình",
    darkClass: "bg-amber-500/18 text-amber-300",
    lightClass: "bg-amber-500/16 text-amber-800",
  },
  severe: {
    level: "severe",
    label: "Nặng",
    darkClass: "bg-orange-500/20 text-orange-300",
    lightClass: "bg-orange-500/15 text-orange-700",
  },
  critical: {
    level: "critical",
    label: "Nghiêm trọng",
    darkClass: "bg-rose-500/20 text-rose-300",
    lightClass: "bg-rose-500/15 text-rose-700",
  },
};

const INJURY_CATEGORY_LABELS: Readonly<Record<number, string>> = {
  0: "Thân trên / Chung",
  1: "Bệnh lý / Nhiễm trùng",
  2: "Cơ / Chi dưới",
  3: "Khớp / Dây chằng",
  4: "Xương / Va chạm",
  5: "Đầu / Chấn động",
  6: "Lưng / Cột sống",
  7: "Bàn chân / Mắt cá",
  8: "Tay / Vai",
};

/**
 * Compute effective min & max recovery days from a RamInjuryEntry.
 */
function resolveInjuryDays(entry: RamInjuryEntry): { minDays: number; maxDays: number } {
  const minRaw =
    typeof entry.minDays === "number" && Number.isFinite(entry.minDays) && entry.minDays > 0
      ? Math.round(entry.minDays)
      : 0;
  const extraRaw =
    typeof entry.extraDays === "number" &&
    Number.isFinite(entry.extraDays) &&
    entry.extraDays > 0
      ? Math.round(entry.extraDays)
      : 0;
  const maxRaw =
    typeof entry.maxDays === "number" && Number.isFinite(entry.maxDays) && entry.maxDays > 0
      ? Math.round(entry.maxDays)
      : minRaw > 0
      ? minRaw + extraRaw
      : 0;

  if (minRaw <= 0 && maxRaw <= 0) {
    return { minDays: 0, maxDays: 0 };
  }
  const lo = minRaw > 0 ? minRaw : maxRaw;
  const hi = Math.max(lo, maxRaw);
  return { minDays: lo, maxDays: hi };
}

/**
 * Classify injury severity based on maxDays (>=90d critical, >=30d severe,
 * >=10d moderate, else mild), with clean fallback to severity/seriousness when
 * day range data is unavailable.
 */
export function classifyInjurySeverity(entry: RamInjuryEntry): InjurySeverityMeta {
  const { maxDays } = resolveInjuryDays(entry);

  if (maxDays > 0) {
    if (maxDays >= 90) return SEVERITY_META.critical;
    if (maxDays >= 30) return SEVERITY_META.severe;
    if (maxDays >= 10) return SEVERITY_META.moderate;
    return SEVERITY_META.mild;
  }

  const seriousness =
    typeof entry.seriousness === "number" && Number.isFinite(entry.seriousness)
      ? entry.seriousness
      : -1;
  const severity =
    typeof entry.severity === "number" && Number.isFinite(entry.severity)
      ? entry.severity
      : -1;

  if (seriousness >= 4 || severity >= 5) return SEVERITY_META.critical;
  if (seriousness >= 3 || severity >= 4) return SEVERITY_META.severe;
  if (seriousness >= 2 || severity >= 2) return SEVERITY_META.moderate;
  return SEVERITY_META.mild;
}

/**
 * Format an injury's recovery window in Vietnamese, e.g. "7–14 ngày",
 * "3–5 tháng", or "1 ngày".
 */
export function formatInjuryDaysRange(entry: RamInjuryEntry): string {
  const { minDays, maxDays } = resolveInjuryDays(entry);
  if (minDays <= 0 && maxDays <= 0) return "—";

  // Switch to month phrasing for long-term injuries (>= 60 days or spanning 1–2+ months)
  if (minDays >= 60 || (minDays >= 28 && maxDays >= 60)) {
    const loMonths = Math.max(1, Math.round(minDays / 30));
    const hiMonths = Math.max(loMonths, Math.round(maxDays / 30));
    if (loMonths === hiMonths) {
      return `${loMonths} tháng`;
    }
    return `${loMonths}–${hiMonths} tháng`;
  }

  if (minDays === maxDays) {
    return `${minDays} ngày`;
  }
  return `${minDays}–${maxDays} ngày`;
}

/**
 * Map FM27 injury category index to a readable Vietnamese label.
 */
export function getInjuryCategoryLabel(category?: number): string {
  if (
    category === undefined ||
    category === null ||
    typeof category !== "number" ||
    !Number.isFinite(category) ||
    category < 0
  ) {
    return "Chưa phân loại";
  }
  const key = Math.trunc(category);
  return INJURY_CATEGORY_LABELS[key] ?? `Nhóm #${key}`;
}

/**
 * Match a player's injury status string (e.g. "Gân kheo bị kéo căng (2 tuần)")
 * against the live FM27 injury catalog:
 *   1. Exact normalized match on `name` or `shortName` (full query, then parenthetical-stripped query)
 *   2. Longest substring match where `injuryText` contains the catalog entry's name/shortName
 *   3. Closest substring match where the catalog entry's name/shortName contains `injuryText`
 */
export function matchInjuryEntry(
  injuryText: string | undefined | null,
  catalog: RamInjuryEntry[]
): RamInjuryEntry | null {
  if (!injuryText || !Array.isArray(catalog) || catalog.length === 0) {
    return null;
  }

  const normQuery = normalizeSearch(injuryText);
  if (!normQuery) return null;

  const strippedText = injuryText.replace(/\([^)]*\)/g, " ");
  const baseQuery = normalizeSearch(strippedText);

  const normalizedEntries = catalog.map((entry) => {
    const labels: string[] = [];
    const normName = normalizeSearch(entry.name || "");
    const normShort = normalizeSearch(entry.shortName || "");
    if (normName) labels.push(normName);
    if (normShort && normShort !== normName) labels.push(normShort);
    return { entry, labels };
  });

  // Pass 1a: Exact match against full normalized query
  for (const item of normalizedEntries) {
    if (item.labels.some((label) => label === normQuery)) {
      return item.entry;
    }
  }

  // Pass 1b: Exact match against parenthetical-stripped query (e.g. "Gân kheo bị kéo căng (2 tuần)")
  if (baseQuery && baseQuery !== normQuery) {
    for (const item of normalizedEntries) {
      if (item.labels.some((label) => label === baseQuery)) {
        return item.entry;
      }
    }
  }

  // Pass 2: Longest substring match where injuryText contains entry name/shortName
  let bestContained: { entry: RamInjuryEntry; length: number } | null = null;
  for (const item of normalizedEntries) {
    for (const label of item.labels) {
      if (label.length < 3) continue;
      if (normQuery.includes(label) || (baseQuery && baseQuery.includes(label))) {
        if (!bestContained || label.length > bestContained.length) {
          bestContained = { entry: item.entry, length: label.length };
        }
      }
    }
  }
  if (bestContained) {
    return bestContained.entry;
  }

  // Pass 3: Vice versa — catalog entry name/shortName contains injuryText
  // Prefer the longest matching query phrase; break ties by shortest (closest) label.
  let bestReverse: {
    entry: RamInjuryEntry;
    matchLen: number;
    labelLen: number;
  } | null = null;

  const reverseQueries: string[] = [];
  if (normQuery.length >= 3) reverseQueries.push(normQuery);
  if (baseQuery && baseQuery !== normQuery && baseQuery.length >= 3) {
    reverseQueries.push(baseQuery);
  }

  for (const q of reverseQueries) {
    for (const item of normalizedEntries) {
      for (const label of item.labels) {
        if (label.includes(q)) {
          if (
            !bestReverse ||
            q.length > bestReverse.matchLen ||
            (q.length === bestReverse.matchLen && label.length < bestReverse.labelLen)
          ) {
            bestReverse = {
              entry: item.entry,
              matchLen: q.length,
              labelLen: label.length,
            };
          }
        }
      }
    }
  }

  return bestReverse ? bestReverse.entry : null;
}
