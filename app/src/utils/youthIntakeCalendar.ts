import type { ScanItem } from "../types";
import { effectivePotential } from "./fieldMeta";
import { normalizeSearch } from "./text";

// ---------------------------------------------------------------------------
// Global FM27 Youth Intake Calendar & Newgen Prospect Ranking Engine
// ---------------------------------------------------------------------------

export type YouthIntakeRegion =
  | "Châu Âu"
  | "Nam Mỹ"
  | "Châu Á"
  | "Châu Phi"
  | "Bắc Mỹ";

export type YouthRatingTier = "S" | "A" | "B";

export type YouthIntakeWindowStatus = "active" | "upcoming" | "later";

export type NewgenProspectTier = "generational" | "elite" | "promising";

export interface YouthIntakeNationWindow {
  nation: string;
  englishName: string;
  region: YouthIntakeRegion;
  startMonth: number;
  startDay: number;
  endMonth: number;
  endDay: number;
  youthRatingTier: YouthRatingTier;
}

export type EvaluatedYouthIntakeWindow = YouthIntakeNationWindow & {
  status: YouthIntakeWindowStatus;
  daysAway: number;
};

export interface RankNewgenProspectsOptions {
  maxAge?: number;
  minPa?: number;
  nationQuery?: string;
  /** When no player in `items` has `isNewgen === true`, fall back to young prospects. Default: `true`. */
  fallbackWhenNoneFlagged?: boolean;
}

export type RankedNewgenProspect = ScanItem & {
  headroom: number;
  tier: NewgenProspectTier;
};

export const UPCOMING_INTAKE_THRESHOLD_DAYS = 45;

export const YOUTH_INTAKE_REGIONS: readonly YouthIntakeRegion[] = [
  "Châu Âu",
  "Nam Mỹ",
  "Châu Á",
  "Châu Phi",
  "Bắc Mỹ",
];

/**
 * Curated global Football Manager youth intake windows across 32 major football
 * nations (covering all 5 confederation regions).
 */
export const GLOBAL_YOUTH_INTAKE_CALENDAR: readonly YouthIntakeNationWindow[] = [
  // ---- Châu Âu (Europe) ----
  {
    nation: "Anh",
    englishName: "England",
    region: "Châu Âu",
    startMonth: 3,
    startDay: 12,
    endMonth: 4,
    endDay: 15,
    youthRatingTier: "S",
  },
  {
    nation: "Tây Ban Nha",
    englishName: "Spain",
    region: "Châu Âu",
    startMonth: 3,
    startDay: 15,
    endMonth: 4,
    endDay: 18,
    youthRatingTier: "S",
  },
  {
    nation: "Đức",
    englishName: "Germany",
    region: "Châu Âu",
    startMonth: 3,
    startDay: 10,
    endMonth: 4,
    endDay: 12,
    youthRatingTier: "S",
  },
  {
    nation: "Ý",
    englishName: "Italy",
    region: "Châu Âu",
    startMonth: 3,
    startDay: 15,
    endMonth: 4,
    endDay: 18,
    youthRatingTier: "S",
  },
  {
    nation: "Pháp",
    englishName: "France",
    region: "Châu Âu",
    startMonth: 3,
    startDay: 14,
    endMonth: 4,
    endDay: 16,
    youthRatingTier: "S",
  },
  {
    nation: "Bồ Đào Nha",
    englishName: "Portugal",
    region: "Châu Âu",
    startMonth: 3,
    startDay: 15,
    endMonth: 4,
    endDay: 15,
    youthRatingTier: "S",
  },
  {
    nation: "Hà Lan",
    englishName: "Netherlands",
    region: "Châu Âu",
    startMonth: 3,
    startDay: 12,
    endMonth: 4,
    endDay: 12,
    youthRatingTier: "S",
  },
  {
    nation: "Bỉ",
    englishName: "Belgium",
    region: "Châu Âu",
    startMonth: 3,
    startDay: 12,
    endMonth: 4,
    endDay: 12,
    youthRatingTier: "A",
  },
  {
    nation: "Croatia",
    englishName: "Croatia",
    region: "Châu Âu",
    startMonth: 3,
    startDay: 12,
    endMonth: 4,
    endDay: 12,
    youthRatingTier: "A",
  },
  {
    nation: "Đan Mạch",
    englishName: "Denmark",
    region: "Châu Âu",
    startMonth: 3,
    startDay: 12,
    endMonth: 4,
    endDay: 12,
    youthRatingTier: "A",
  },
  {
    nation: "Na Uy",
    englishName: "Norway",
    region: "Châu Âu",
    startMonth: 9,
    startDay: 10,
    endMonth: 10,
    endDay: 10,
    youthRatingTier: "A",
  },
  {
    nation: "Thụy Điển",
    englishName: "Sweden",
    region: "Châu Âu",
    startMonth: 9,
    startDay: 10,
    endMonth: 10,
    endDay: 10,
    youthRatingTier: "A",
  },
  {
    nation: "Thổ Nhĩ Kỳ",
    englishName: "Turkey",
    region: "Châu Âu",
    startMonth: 3,
    startDay: 15,
    endMonth: 4,
    endDay: 15,
    youthRatingTier: "A",
  },
  {
    nation: "Serbia",
    englishName: "Serbia",
    region: "Châu Âu",
    startMonth: 3,
    startDay: 10,
    endMonth: 4,
    endDay: 10,
    youthRatingTier: "A",
  },
  {
    nation: "Ba Lan",
    englishName: "Poland",
    region: "Châu Âu",
    startMonth: 3,
    startDay: 15,
    endMonth: 4,
    endDay: 15,
    youthRatingTier: "B",
  },
  {
    nation: "Ukraine",
    englishName: "Ukraine",
    region: "Châu Âu",
    startMonth: 3,
    startDay: 15,
    endMonth: 4,
    endDay: 15,
    youthRatingTier: "B",
  },
  {
    nation: "Scotland",
    englishName: "Scotland",
    region: "Châu Âu",
    startMonth: 3,
    startDay: 15,
    endMonth: 4,
    endDay: 15,
    youthRatingTier: "B",
  },

  // ---- Nam Mỹ (South America) ----
  {
    nation: "Brazil",
    englishName: "Brazil",
    region: "Nam Mỹ",
    startMonth: 9,
    startDay: 15,
    endMonth: 10,
    endDay: 20,
    youthRatingTier: "S",
  },
  {
    nation: "Argentina",
    englishName: "Argentina",
    region: "Nam Mỹ",
    startMonth: 3,
    startDay: 20,
    endMonth: 4,
    endDay: 20,
    youthRatingTier: "S",
  },
  {
    nation: "Colombia",
    englishName: "Colombia",
    region: "Nam Mỹ",
    startMonth: 9,
    startDay: 20,
    endMonth: 10,
    endDay: 20,
    youthRatingTier: "A",
  },
  {
    nation: "Uruguay",
    englishName: "Uruguay",
    region: "Nam Mỹ",
    startMonth: 10,
    startDay: 1,
    endMonth: 11,
    endDay: 5,
    youthRatingTier: "A",
  },
  {
    nation: "Chile",
    englishName: "Chile",
    region: "Nam Mỹ",
    startMonth: 9,
    startDay: 20,
    endMonth: 10,
    endDay: 20,
    youthRatingTier: "B",
  },

  // ---- Bắc Mỹ (North America) ----
  {
    nation: "Mexico",
    englishName: "Mexico",
    region: "Bắc Mỹ",
    startMonth: 3,
    startDay: 15,
    endMonth: 4,
    endDay: 15,
    youthRatingTier: "A",
  },
  {
    nation: "Mỹ",
    englishName: "United States",
    region: "Bắc Mỹ",
    startMonth: 8,
    startDay: 25,
    endMonth: 9,
    endDay: 25,
    youthRatingTier: "A",
  },
  {
    nation: "Canada",
    englishName: "Canada",
    region: "Bắc Mỹ",
    startMonth: 8,
    startDay: 25,
    endMonth: 9,
    endDay: 25,
    youthRatingTier: "B",
  },

  // ---- Châu Á (Asia & AFC) ----
  {
    nation: "Nhật Bản",
    englishName: "Japan",
    region: "Châu Á",
    startMonth: 9,
    startDay: 15,
    endMonth: 10,
    endDay: 15,
    youthRatingTier: "A",
  },
  {
    nation: "Hàn Quốc",
    englishName: "South Korea",
    region: "Châu Á",
    startMonth: 9,
    startDay: 10,
    endMonth: 10,
    endDay: 10,
    youthRatingTier: "A",
  },
  {
    nation: "Việt Nam",
    englishName: "Vietnam",
    region: "Châu Á",
    startMonth: 9,
    startDay: 1,
    endMonth: 10,
    endDay: 5,
    youthRatingTier: "B",
  },
  {
    nation: "Úc",
    englishName: "Australia",
    region: "Châu Á",
    startMonth: 2,
    startDay: 15,
    endMonth: 3,
    endDay: 20,
    youthRatingTier: "B",
  },

  // ---- Châu Phi (Africa) ----
  {
    nation: "Nigeria",
    englishName: "Nigeria",
    region: "Châu Phi",
    startMonth: 9,
    startDay: 1,
    endMonth: 10,
    endDay: 10,
    youthRatingTier: "A",
  },
  {
    nation: "Ma-rốc",
    englishName: "Morocco",
    region: "Châu Phi",
    startMonth: 9,
    startDay: 15,
    endMonth: 10,
    endDay: 15,
    youthRatingTier: "A",
  },
  {
    nation: "Bờ Biển Ngà",
    englishName: "Ivory Coast",
    region: "Châu Phi",
    startMonth: 9,
    startDay: 10,
    endMonth: 10,
    endDay: 10,
    youthRatingTier: "B",
  },
];

const MS_PER_DAY = 86_400_000;

const MONTH_ABBR: Readonly<Record<string, number>> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

interface ParsedYmd {
  y: number;
  m: number;
  d: number;
}

/**
 * Parses an FM27 gameDate string (`YYYY-MM-DD`, `DD/MM/YYYY`, `DD.MM.YYYY`,
 * `"15 Mar 2027"`, etc.) into calendar components.
 */
export function parseGameDateParts(raw?: string): ParsedYmd | null {
  const s = (raw ?? "").trim();
  if (!s) return null;

  // ISO: YYYY-MM-DD (optionally followed by T...)
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(s);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    if (isValidCalendarYmd(y, m, d)) return { y, m, d };
    return null;
  }

  // DMY: DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (isValidCalendarYmd(y, m, d)) return { y, m, d };
    return null;
  }

  // English text: "15 Mar 2027" or "Mar 15, 2027"
  const dayFirst = /^(\d{1,2})\s+([A-Za-z]{3,9}),?\s+(\d{4})$/.exec(s);
  if (dayFirst) {
    const d = Number(dayFirst[1]);
    const m = MONTH_ABBR[dayFirst[2].slice(0, 3).toLowerCase()];
    const y = Number(dayFirst[3]);
    if (m && isValidCalendarYmd(y, m, d)) return { y, m, d };
    return null;
  }

  const monthFirst = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(s);
  if (monthFirst) {
    const m = MONTH_ABBR[monthFirst[1].slice(0, 3).toLowerCase()];
    const d = Number(monthFirst[2]);
    const y = Number(monthFirst[3]);
    if (m && isValidCalendarYmd(y, m, d)) return { y, m, d };
    return null;
  }

  return null;
}

function isValidCalendarYmd(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) {
    return false;
  }
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) {
    return false;
  }
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function resolveReferenceYmd(gameDate?: string): ParsedYmd {
  const parsed = parseGameDateParts(gameDate);
  if (parsed) return parsed;
  const now = new Date();
  return {
    y: now.getFullYear(),
    m: now.getMonth() + 1,
    d: now.getDate(),
  };
}

function computeWindowBoundsUtc(
  win: YouthIntakeNationWindow,
  startYear: number
): { startMs: number; endMs: number } {
  const wrapsYear =
    win.endMonth < win.startMonth ||
    (win.endMonth === win.startMonth && win.endDay < win.startDay);
  const endYear = wrapsYear ? startYear + 1 : startYear;
  return {
    startMs: Date.UTC(startYear, win.startMonth - 1, win.startDay),
    endMs: Date.UTC(endYear, win.endMonth - 1, win.endDay),
  };
}

/**
 * Evaluates a single nation's intake window relative to `gameDate`, accurately
 * handling year rollovers and leap years.
 */
export function evaluateIntakeWindow(
  win: YouthIntakeNationWindow,
  gameDate?: string
): EvaluatedYouthIntakeWindow {
  const ref = resolveReferenceYmd(gameDate);
  const refMs = Date.UTC(ref.y, ref.m - 1, ref.d);

  // Check if refMs falls inside the previous-year (year-wrapping) or current-year window
  for (const candidateYear of [ref.y - 1, ref.y]) {
    const { startMs, endMs } = computeWindowBoundsUtc(win, candidateYear);
    if (refMs >= startMs && refMs <= endMs) {
      return {
        ...win,
        status: "active",
        daysAway: 0,
      };
    }
  }

  // Otherwise find the earliest upcoming window start strictly after refMs
  const currentStartMs = Date.UTC(ref.y, win.startMonth - 1, win.startDay);
  const nextStartMs =
    currentStartMs > refMs
      ? currentStartMs
      : Date.UTC(ref.y + 1, win.startMonth - 1, win.startDay);

  const daysAway = Math.max(1, Math.round((nextStartMs - refMs) / MS_PER_DAY));
  const status: YouthIntakeWindowStatus =
    daysAway <= UPCOMING_INTAKE_THRESHOLD_DAYS ? "upcoming" : "later";

  return {
    ...win,
    status,
    daysAway,
  };
}

const STATUS_ORDER: Readonly<Record<YouthIntakeWindowStatus, number>> = {
  active: 0,
  upcoming: 1,
  later: 2,
};

const TIER_ORDER: Readonly<Record<YouthRatingTier, number>> = {
  S: 0,
  A: 1,
  B: 2,
};

/**
 * Evaluates all nations in the youth intake calendar relative to `gameDate`.
 * Active nations are sorted first, followed by nearest upcoming and later windows.
 */
export function evaluateIntakeCalendar(
  gameDate?: string,
  calendar: readonly YouthIntakeNationWindow[] = GLOBAL_YOUTH_INTAKE_CALENDAR
): Array<
  YouthIntakeNationWindow & {
    status: "active" | "upcoming" | "later";
    daysAway: number;
  }
> {
  return calendar
    .map((win) => evaluateIntakeWindow(win, gameDate))
    .sort((a, b) => {
      const statusDiff = STATUS_ORDER[a.status] - STATUS_ORDER[b.status];
      if (statusDiff !== 0) return statusDiff;
      if (a.daysAway !== b.daysAway) return a.daysAway - b.daysAway;
      const tierDiff =
        TIER_ORDER[a.youthRatingTier] - TIER_ORDER[b.youthRatingTier];
      if (tierDiff !== 0) return tierDiff;
      return a.nation.localeCompare(b.nation, "vi");
    });
}

export type IntakeCalendarSortKey =
  | "nation"
  | "region"
  | "tier"
  | "window"
  | "daysAway";

/**
 * Compares two evaluated intake windows by a single column. Returns `0` on ties
 * so callers can chain multiple sort rules.
 * - `tier`: S > A > B (desc = best first).
 * - `window`: by start month/day within the calendar year.
 * - `daysAway`: active windows count as 0 days (currently producing newgens).
 */
export function compareIntakeWindows(
  a: EvaluatedYouthIntakeWindow,
  b: EvaluatedYouthIntakeWindow,
  key: IntakeCalendarSortKey,
  dir: "asc" | "desc"
): number {
  let d = 0;
  switch (key) {
    case "nation":
      d = a.nation.localeCompare(b.nation, "vi");
      break;
    case "region":
      d = a.region.localeCompare(b.region, "vi");
      break;
    case "tier":
      // Lower TIER_ORDER = better tier, so invert for "desc = best first".
      d = TIER_ORDER[b.youthRatingTier] - TIER_ORDER[a.youthRatingTier];
      break;
    case "window":
      d =
        a.startMonth * 100 + a.startDay - (b.startMonth * 100 + b.startDay);
      break;
    case "daysAway": {
      const av = a.status === "active" ? 0 : a.daysAway;
      const bv = b.status === "active" ? 0 : b.daysAway;
      d = av - bv;
      break;
    }
  }
  if (d === 0) return 0;
  return dir === "desc" ? -d : d;
}

/**
 * Formats an intake window date range in `DD/MM – DD/MM` style.
 */
export function formatIntakeWindowRange(win: YouthIntakeNationWindow): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(win.startDay)}/${pad(win.startMonth)} – ${pad(win.endDay)}/${pad(win.endMonth)}`;
}

/**
 * Classifies a newgen/wonderkid prospect tier based on effective PA.
 */
export function classifyNewgenTier(effectivePa: number): NewgenProspectTier {
  if (effectivePa >= 175) return "generational";
  if (effectivePa >= 155) return "elite";
  return "promising";
}

function buildNationQueryMatchers(rawQuery: string): string[] {
  const norm = normalizeSearch(rawQuery);
  if (!norm) return [];
  const terms = new Set<string>([norm]);

  // Expand Vietnamese <-> English nation aliases from the global calendar
  for (const entry of GLOBAL_YOUTH_INTAKE_CALENDAR) {
    const vi = normalizeSearch(entry.nation);
    const en = normalizeSearch(entry.englishName);
    if (vi === norm || en === norm || vi.includes(norm) || en.includes(norm)) {
      terms.add(vi);
      terms.add(en);
    }
  }
  return Array.from(terms);
}

/**
 * Filters and ranks scanned newgen / wonderkid prospects.
 *
 * - Restricts to player items (`kind === "player"` or `isPlayer === true`).
 * - Filters `isNewgen === true`; when zero players in `items` are flagged as
 *   newgen and `fallbackWhenNoneFlagged !== false`, falls back to young players.
 * - Filters `age <= maxAge` (default `21`), `effectivePotential(pa) >= minPa`
 *   (default `130`), and optional accent/language-insensitive `nationQuery`.
 * - Sorts by effective PA descending, then headroom (`effPa - ca`) descending,
 *   then younger age ascending, then name ascending.
 */
export function rankNewgenProspects(
  items: ScanItem[],
  opts?: RankNewgenProspectsOptions
): Array<
  ScanItem & { headroom: number; tier: "generational" | "elite" | "promising" }
> {
  if (!Array.isArray(items) || items.length === 0) return [];

  const maxAge = opts?.maxAge ?? 21;
  const minPa = opts?.minPa ?? 130;
  const fallbackWhenNoneFlagged = opts?.fallbackWhenNoneFlagged ?? true;
  const nationMatchers = opts?.nationQuery
    ? buildNationQueryMatchers(opts.nationQuery)
    : [];

  const players = items.filter(
    (item) => item && (item.kind === "player" || item.isPlayer === true)
  );
  if (players.length === 0) return [];

  const hasFlaggedNewgens = players.some((p) => p.isNewgen === true);
  if (!hasFlaggedNewgens && !fallbackWhenNoneFlagged) {
    return [];
  }

  const candidates = hasFlaggedNewgens
    ? players.filter((p) => p.isNewgen === true)
    : players;

  const ranked: Array<{ prospect: RankedNewgenProspect; effPa: number }> = [];

  for (const item of candidates) {
    const age = item.age;
    if (
      typeof age !== "number" ||
      !Number.isFinite(age) ||
      age <= 0 ||
      age > maxAge
    ) {
      continue;
    }

    const effPa = effectivePotential(item.pa ?? 0);
    if (!Number.isFinite(effPa) || effPa < minPa) {
      continue;
    }

    if (nationMatchers.length > 0) {
      const natNorm = normalizeSearch(item.nationality ?? "");
      if (!natNorm || !nationMatchers.some((term) => natNorm.includes(term))) {
        continue;
      }
    }

    const ca =
      typeof item.ca === "number" && Number.isFinite(item.ca) ? item.ca : 0;
    const headroom = Math.max(0, effPa - ca);
    const tier = classifyNewgenTier(effPa);

    ranked.push({
      prospect: {
        ...item,
        headroom,
        tier,
      },
      effPa,
    });
  }

  ranked.sort((a, b) => {
    if (b.effPa !== a.effPa) return b.effPa - a.effPa;
    if (b.prospect.headroom !== a.prospect.headroom) {
      return b.prospect.headroom - a.prospect.headroom;
    }
    const ageA = a.prospect.age ?? 99;
    const ageB = b.prospect.age ?? 99;
    if (ageA !== ageB) return ageA - ageB;
    return (a.prospect.name || "").localeCompare(b.prospect.name || "");
  });

  return ranked.map((entry) => entry.prospect);
}
