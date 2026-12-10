import type { ScanItem, SquadPlayer, WagePeriod } from "../types";
import { effectivePotential } from "./fieldMeta";
import { parsePlayerPositions } from "./tacticalFit";
import { formatMoney, normalizeSearch } from "./text";

// ---------------------------------------------------------------------------
// FM27 3-Season Squad Planner & Shortlist Best XI Simulator Engine
// ---------------------------------------------------------------------------

export type PlannerLine = "GK" | "DEF" | "MID" | "ATT";

export type PlannerContractStatus =
  | "active"
  | "expiring_soon"
  | "expired"
  | "loan_ending";

export type PlannerAgeBand = "youth" | "peak" | "veteran" | "unknown";

export type PlannerDepthStatus = "ok" | "thin" | "critical";

export type HomeGrownStatus = "hg_likely" | "foreign" | "unknown";

export const PLANNER_LINES: readonly PlannerLine[] = ["GK", "DEF", "MID", "ATT"];

export const PLANNER_LINE_TARGETS: Readonly<Record<PlannerLine, number>> = {
  GK: 2,
  DEF: 7,
  MID: 6,
  ATT: 5,
};

export const PLANNER_LINE_LABELS_VI: Readonly<Record<PlannerLine, string>> = {
  GK: "Thủ môn",
  DEF: "Hậu vệ",
  MID: "Tiền vệ",
  ATT: "Tiền đạo",
};

const BEST_XI_LINE_QUOTA: Readonly<Record<PlannerLine, number>> = {
  GK: 1,
  DEF: 4,
  MID: 3,
  ATT: 3,
};

const HG_QUOTA_TARGET = 8;
const NON_HG_LIMIT = 17;

export interface PlannerPlayerEntry {
  refKey: string;
  uid: number;
  name: string;
  position: string;
  line: PlannerLine;
  ca: number;
  pa: number;
  effectivePa: number;
  baseAge: number | null;
  projectedAge: number | null;
  ageBand: PlannerAgeBand;
  nationality?: string;
  contractExpiry?: string;
  expiryYear: number | null;
  contractStatus: PlannerContractStatus;
  homeGrownStatus: HomeGrownStatus;
  weeklyWage: number;
  isLoanIn: boolean;
  isNewgen: boolean;
  isSimulated: boolean;
  isExcluded: boolean;
  clubName?: string;
  sourceSquadPlayer?: SquadPlayer;
  sourceScanItem?: ScanItem;
}

export interface PlannerLineProjection {
  line: PlannerLine;
  labelVi: string;
  targetMin: number;
  /** Active (under-contract, non-excluded) players in this line for the season */
  players: PlannerPlayerEntry[];
  /** Expired or excluded players in this line (for UI inspection & undo toggles) */
  inactivePlayers: PlannerPlayerEntry[];
  /** Combined list (active first, then inactive) */
  allPlayers: PlannerPlayerEntry[];
  activeCount: number;
  expiringCount: number;
  loanEndingCount: number;
  expiredCount: number;
  veteranCount: number;
  youthCount: number;
  avgCa: number;
  avgAge: number;
  depthStatus: PlannerDepthStatus;
}

export interface HomeGrownSummary {
  hgCount: number;
  foreignCount: number;
  unknownCount: number;
  totalRegistered: number;
  hgTarget: number;
  nonHgLimit: number;
  meetsQuota: boolean;
  nonHgOverLimit: boolean;
  isEstimated: true;
}

export interface PlannerLineCoverageDelta {
  baselineCount: number;
  simulatedCount: number;
  deltaCount: number;
  baselineDepth: PlannerDepthStatus;
  simulatedDepth: PlannerDepthStatus;
}

export interface PlannerSimulationImpact {
  hasChanges: boolean;
  addedCount: number;
  removedCount: number;
  baselineBestXiCa: number;
  simulatedBestXiCa: number;
  bestXiCaDelta: number;
  baselineBestXiCount: number;
  simulatedBestXiCount: number;
  baselineBestXiPlayers: PlannerPlayerEntry[];
  simulatedBestXiPlayers: PlannerPlayerEntry[];
  baselineActiveCount: number;
  simulatedActiveCount: number;
  activeCountDelta: number;
  baselineAvgAge: number;
  simulatedAvgAge: number;
  avgAgeDelta: number;
  baselineWeeklyWage: number;
  simulatedWeeklyWage: number;
  weeklyWageDelta: number;
  lineChanges: Record<PlannerLine, PlannerLineCoverageDelta>;
}

export interface SeasonProjection {
  offset: 0 | 1 | 2;
  startYear: number;
  endYear: number;
  label: string;
  lines: Record<PlannerLine, PlannerLineProjection>;
  activePlayers: PlannerPlayerEntry[];
  expiringSoonCount: number;
  loanEndingCount: number;
  expiredCount: number;
  veteranCount: number;
  avgCa: number;
  avgAge: number;
  totalWeeklyWage: number;
  homeGrown: HomeGrownSummary;
  impact: PlannerSimulationImpact;
}

export interface ThreeSeasonPlan {
  baseStartYear: number;
  baseEndYear: number;
  clubNation?: string;
  seasons: [SeasonProjection, SeasonProjection, SeasonProjection];
  currentImpact: PlannerSimulationImpact;
}

export interface BuildThreeSeasonPlanParams {
  squad: SquadPlayer[];
  currentGameDate?: string;
  clubNation?: string;
  simulatedAdditions?: ScanItem[];
  excludedRefKeys?: Set<string>;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

// ---------------------------------------------------------------------------
// 1. Position Line Classifier
// ---------------------------------------------------------------------------

export function classifyPlannerLine(
  position?: string,
  isGoalkeeper?: boolean
): PlannerLine {
  if (isGoalkeeper) return "GK";
  const norm = normalizeSearch(position || "");
  if (!norm) return "MID";

  const primary = norm.split(/[,;/]/)[0]?.trim() || norm;

  if (/^(gk|tm|goalkeeper|thu mon)\b/.test(primary)) return "GK";
  if (
    /^(d|dc|dcl|dcr|dl|dr|wb|wbl|wbr|sw|cb|lb|rb|hv|hvc|def|defender|hau ve|trung ve)\b/.test(
      primary
    )
  ) {
    return "DEF";
  }
  if (
    /^(st|stc|stl|str|sc|cf|fc|fw|lw|rw|s|f|td|striker|forward|tien dao)\b/.test(
      primary
    )
  ) {
    return "ATT";
  }
  if (
    /^(dm|dmc|cdm|m|mc|ml|mr|am|amc|aml|amr|cm|cam|lm|rm|tv|tvpn|tvtc|mid|midfielder|tien ve)\b/.test(
      primary
    )
  ) {
    return "MID";
  }

  // Fallback to tacticalFit canonical position parser
  const parsed = parsePlayerPositions(position || "", undefined, isGoalkeeper);
  if (parsed.has("GK")) return "GK";
  if (
    parsed.has("DC") ||
    parsed.has("DL") ||
    parsed.has("DR") ||
    parsed.has("WBL") ||
    parsed.has("WBR")
  ) {
    return "DEF";
  }
  if (parsed.has("ST")) return "ATT";
  if (
    parsed.has("DM") ||
    parsed.has("MC") ||
    parsed.has("ML") ||
    parsed.has("MR") ||
    parsed.has("AMC") ||
    parsed.has("AML") ||
    parsed.has("AMR")
  ) {
    return "MID";
  }

  if (/\b(gk|tm|goalkeeper|thu mon)\b/.test(norm)) return "GK";
  if (/\b(st|striker|forward|tien dao)\b/.test(norm)) return "ATT";
  if (/\b(wb|def|hau ve|trung ve)\b/.test(norm)) return "DEF";
  return "MID";
}

// ---------------------------------------------------------------------------
// 2. Contract Expiry Year & Game Season Date Parsers
// ---------------------------------------------------------------------------

function isPlausibleContractYear(year: number): boolean {
  return Number.isInteger(year) && year >= 1950 && year <= 2200;
}

/**
 * Parses a contract expiry string into its 4-digit year.
 * Supports `YYYY-MM-DD`, `DD/MM/YYYY`, `30/6/2027`, `Jun 2028`, `June 2028`,
 * `30 Jun 2028`, `Th6 2028`, `06/2028`, `2028`, etc.
 * Returns `null` when empty, rolling/non-fixed, or unparseable.
 */
export function parseContractExpiryYear(expiry?: string): number | null {
  if (typeof expiry !== "string") return null;
  const trimmed = expiry.trim();
  if (!trimmed) return null;

  const norm = normalizeSearch(trimmed);
  if (
    !norm ||
    norm === "-" ||
    norm === "—" ||
    norm === "n/a" ||
    /\b(rolling|month to month|hang thang|none|khong|expired|het han)\b/.test(norm)
  ) {
    return null;
  }

  // ISO YYYY-MM-DD or YYYY/MM/DD or YYYY-MM
  const iso = /^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?(?:[T\s].*)?$/.exec(
    trimmed
  );
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    if (isPlausibleContractYear(year) && month >= 1 && month <= 12) {
      return year;
    }
    return null;
  }

  // DD/MM/YYYY, D/M/YYYY, DD.MM.YYYY, DD-MM-YYYY
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(trimmed);
  if (dmy) {
    const day = Number(dmy[1]);
    const month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (
      isPlausibleContractYear(year) &&
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= 31
    ) {
      return year;
    }
    return null;
  }

  // MM/YYYY or MM-YYYY
  const my = /^(\d{1,2})[./-](\d{4})$/.exec(trimmed);
  if (my) {
    const month = Number(my[1]);
    const year = Number(my[2]);
    if (isPlausibleContractYear(year) && month >= 1 && month <= 12) {
      return year;
    }
    return null;
  }

  // Month name + year ("Jun 2028", "30 June 2028", "Th6 2028", "Tháng 6 2028", "30/06/2028 (2 năm)")
  const yearMatch = /\b(19[5-9]\d|20\d{2}|21\d{2}|2200)\b/.exec(trimmed);
  if (yearMatch) {
    const year = Number(yearMatch[1]);
    if (isPlausibleContractYear(year)) {
      return year;
    }
  }

  return null;
}

function parseGameSeasonBase(currentGameDate?: string): {
  startYear: number;
  endYear: number;
} {
  const trimmed = (currentGameDate ?? "").trim();
  let year: number | null = null;
  let month: number | null = null;

  if (trimmed) {
    const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(trimmed);
    if (iso) {
      year = Number(iso[1]);
      month = Number(iso[2]);
    } else {
      const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(trimmed);
      if (dmy) {
        month = Number(dmy[2]);
        year = Number(dmy[3]);
      } else {
        const parsedYear = parseContractExpiryYear(trimmed);
        if (parsedYear !== null) {
          year = parsedYear;
          month = 8;
        }
      }
    }
  }

  if (
    year === null ||
    month === null ||
    !Number.isInteger(year) ||
    year < 1950 ||
    year > 2200 ||
    month < 1 ||
    month > 12
  ) {
    const now = new Date();
    year = now.getFullYear();
    month = now.getMonth() + 1;
  }

  // European football season rolls over on July 1
  if (month >= 7) {
    return { startYear: year, endYear: year + 1 };
  }
  return { startYear: year - 1, endYear: year };
}

function formatSeasonLabel(startYear: number, endYear: number): string {
  return `${startYear}/${String(endYear).slice(-2)}`;
}

// ---------------------------------------------------------------------------
// 3. Home-Grown Heuristic Estimator (Ước tính)
// ---------------------------------------------------------------------------

const NATION_CANONICAL_ALIASES: Readonly<Record<string, string>> = {
  // English / Vietnamese bilingual pairs common in FM27 saves
  england: "england",
  anh: "england",
  eng: "england",
  france: "france",
  phap: "france",
  fra: "france",
  germany: "germany",
  duc: "germany",
  ger: "germany",
  spain: "spain",
  "tay ban nha": "spain",
  esp: "spain",
  italy: "italy",
  y: "italy",
  italia: "italy",
  ita: "italy",
  portugal: "portugal",
  "bo dao nha": "portugal",
  por: "portugal",
  netherlands: "netherlands",
  holland: "netherlands",
  "ha lan": "netherlands",
  ned: "netherlands",
  belgium: "belgium",
  bi: "belgium",
  bel: "belgium",
  scotland: "scotland",
  sco: "scotland",
  wales: "wales",
  "xu wales": "wales",
  wal: "wales",
  ireland: "ireland",
  "republic of ireland": "ireland",
  ailen: "ireland",
  "cong hoa ailen": "ireland",
  irl: "ireland",
  "northern ireland": "northern ireland",
  "bac ailen": "northern ireland",
  nir: "northern ireland",
  brazil: "brazil",
  braxin: "brazil",
  bra: "brazil",
  argentina: "argentina",
  "ac hen ti na": "argentina",
  arg: "argentina",
  denmark: "denmark",
  "dan mach": "denmark",
  den: "denmark",
  sweden: "sweden",
  "thuy dien": "sweden",
  swe: "sweden",
  norway: "norway",
  "na uy": "norway",
  nor: "norway",
  switzerland: "switzerland",
  "thuy si": "switzerland",
  sui: "switzerland",
  austria: "austria",
  ao: "austria",
  aut: "austria",
  poland: "poland",
  "ba lan": "poland",
  pol: "poland",
  croatia: "croatia",
  cro: "croatia",
  turkey: "turkey",
  turkiye: "turkey",
  "tho nhi ky": "turkey",
  tur: "turkey",
  usa: "usa",
  "united states": "usa",
  "hoa ky": "usa",
  my: "usa",
  japan: "japan",
  "nhat ban": "japan",
  jpn: "japan",
  "south korea": "south korea",
  "korea republic": "south korea",
  "han quoc": "south korea",
  kor: "south korea",
  vietnam: "vietnam",
  "viet nam": "vietnam",
  vie: "vietnam",
  "south africa": "south africa",
  "nam phi": "south africa",
  rsa: "south africa",
};

function canonicalizeNationToken(raw?: string): string {
  const norm = normalizeSearch(raw || "");
  if (!norm) return "";
  return NATION_CANONICAL_ALIASES[norm] ?? norm;
}

/**
 * Heuristically estimates Home-Grown registration status (ước tính):
 * - Domestic-nationality players matching `clubNation` -> `"hg_likely"`
 * - Young academy newgens (`isNewgen === true && age <= 21`) -> `"hg_likely"`
 * - Non-domestic players when both `nationality` and `clubNation` are known -> `"foreign"`
 * - Otherwise -> `"unknown"`
 */
export function estimateHomeGrownStatus(
  player: { nationality?: string; age?: number; isNewgen?: boolean },
  clubNation?: string
): HomeGrownStatus {
  const isYoungNewgen =
    Boolean(player?.isNewgen) &&
    typeof player?.age === "number" &&
    Number.isFinite(player.age) &&
    player.age > 0 &&
    player.age <= 21;

  if (isYoungNewgen) {
    return "hg_likely";
  }

  const clubCanon = canonicalizeNationToken(clubNation);
  const rawNat = (player?.nationality ?? "").trim();
  if (!clubCanon || !rawNat) {
    return "unknown";
  }

  const natTokens = rawNat
    .split(/[/,|;]+/)
    .map((part) => canonicalizeNationToken(part))
    .filter(Boolean);

  if (natTokens.length === 0) {
    return "unknown";
  }

  if (natTokens.some((token) => token === clubCanon)) {
    return "hg_likely";
  }

  return "foreign";
}

// ---------------------------------------------------------------------------
// 4. Weekly Wage Parsing & Period Formatting
// ---------------------------------------------------------------------------

/**
 * Parses numeric or formatted wage strings (`145000`, `"£145K/w"`, `"€2.5K"`, `"£120,000"`, etc.)
 * into an approximate weekly numeric wage. Returns `0` when unknown/unparseable.
 */
export function parseWeeklyWageAmount(raw?: string | number | null): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  }
  if (typeof raw !== "string") return 0;

  const trimmed = raw.trim();
  if (!trimmed) return 0;

  // Match numeric token with optional standalone K/M/B suffix (negative lookahead
  // prevents matching the leading "m" of words like "mỗi tuần" or "monthly" as Millions).
  const m = trimmed.match(/(\d[\d.,]*)\s*([kmb])?(?![\p{L}])/iu);
  if (!m) return 0;

  const suffix = (m[2] ?? "").toLowerCase();
  const numPart = m[1].replace(/[.,]+$/, "");
  if (!numPart) return 0;

  let normalizedNum = numPart;
  const hasComma = numPart.includes(",");
  const hasDot = numPart.includes(".");
  if (hasComma && hasDot) {
    normalizedNum =
      numPart.lastIndexOf(",") > numPart.lastIndexOf(".")
        ? numPart.replace(/\./g, "").replace(",", ".")
        : numPart.replace(/,/g, "");
  } else if (hasComma) {
    normalizedNum =
      !suffix && /^\d{1,3}(,\d{3})+$/.test(numPart)
        ? numPart.replace(/,/g, "")
        : numPart.replace(",", ".");
  } else if (hasDot) {
    if (!suffix && /^\d{1,3}(\.\d{3})+$/.test(numPart)) {
      normalizedNum = numPart.replace(/\./g, "");
    } else if ((numPart.match(/\./g) ?? []).length > 1) {
      normalizedNum = numPart.replace(/\./g, "");
    }
  }

  const base = parseFloat(normalizedNum);
  if (!Number.isFinite(base) || base <= 0) return 0;

  const mult =
    suffix === "b"
      ? 1_000_000_000
      : suffix === "m"
      ? 1_000_000
      : suffix === "k"
      ? 1_000
      : 1;

  let amount = base * mult;
  const normText = normalizeSearch(trimmed);
  if (/(per year|yearly|\/yr|\/y\b|p\/a|moi nam)/.test(normText)) {
    amount = amount / 52;
  } else if (/(per month|monthly|\/mo|\/m\b|moi thang)/.test(normText)) {
    amount = amount / (52 / 12);
  }

  return Math.round(amount);
}

export function formatPlannerWage(
  weeklyAmount: number,
  currencySymbol = "£",
  wagePeriod: WagePeriod = "weekly",
  opts?: { signed?: boolean }
): string {
  if (!Number.isFinite(weeklyAmount)) return "—";
  const mult =
    wagePeriod === "yearly" ? 52 : wagePeriod === "monthly" ? 52 / 12 : 1;
  const suffix =
    wagePeriod === "yearly"
      ? "/năm"
      : wagePeriod === "monthly"
      ? "/tháng"
      : "/tuần";
  const scaled = Math.round(weeklyAmount * mult);
  const absFormatted = formatMoney(Math.abs(scaled), currencySymbol);
  if (opts?.signed) {
    if (scaled > 0) return `+${absFormatted}${suffix}`;
    if (scaled < 0) return `−${absFormatted}${suffix}`;
    return `${currencySymbol}0${suffix}`;
  }
  return scaled < 0
    ? `−${absFormatted}${suffix}`
    : `${absFormatted}${suffix}`;
}

// ---------------------------------------------------------------------------
// 5. Internal Projection Helpers
// ---------------------------------------------------------------------------

function classifyAgeBand(projectedAge: number | null): PlannerAgeBand {
  if (projectedAge === null || !Number.isFinite(projectedAge) || projectedAge <= 0) {
    return "unknown";
  }
  if (projectedAge >= 31) return "veteran";
  if (projectedAge >= 24) return "peak";
  return "youth";
}

function resolveContractStatusForSeason(params: {
  expiryYear: number | null;
  isLoanIn: boolean;
  isSimulated: boolean;
  offset: 0 | 1 | 2;
  seasonEndYear: number;
}): PlannerContractStatus {
  const { expiryYear, isLoanIn, isSimulated, offset, seasonEndYear } = params;

  // Newly simulated shortlist signings are assumed to join on a fresh multi-year deal
  if (isSimulated) {
    return "active";
  }

  if (isLoanIn) {
    if (expiryYear !== null) {
      if (expiryYear < seasonEndYear) return "expired";
      if (expiryYear === seasonEndYear) return "loan_ending";
      return "active";
    }
    return offset === 0 ? "loan_ending" : "expired";
  }

  if (expiryYear === null) {
    return "active";
  }

  if (expiryYear < seasonEndYear) return "expired";
  if (expiryYear === seasonEndYear) return "expiring_soon";
  return "active";
}

function computeDepthStatus(
  activeCount: number,
  targetMin: number
): PlannerDepthStatus {
  if (activeCount >= targetMin) return "ok";
  if (activeCount <= 0) return "critical";
  if (targetMin <= 2) return "thin";
  if (activeCount >= targetMin - 2) return "thin";
  return "critical";
}

interface NormalizedCandidate {
  refKey: string;
  uid: number;
  name: string;
  position: string;
  line: PlannerLine;
  ca: number;
  pa: number;
  effectivePa: number;
  baseAge: number | null;
  nationality?: string;
  contractExpiry?: string;
  expiryYear: number | null;
  weeklyWage: number;
  isLoanIn: boolean;
  isNewgen: boolean;
  isSimulated: boolean;
  isExcluded: boolean;
  clubName?: string;
  sourceSquadPlayer?: SquadPlayer;
  sourceScanItem?: ScanItem;
}

function normalizeSquadCandidates(
  squad: SquadPlayer[],
  excludedRefKeys?: Set<string>
): NormalizedCandidate[] {
  if (!Array.isArray(squad)) return [];
  const seen = new Set<string>();
  const out: NormalizedCandidate[] = [];

  for (const p of squad) {
    if (!p) continue;
    const key = p.refKey || `uid_${p.uid}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const ca =
      typeof p.ca === "number" && Number.isFinite(p.ca) ? Math.round(p.ca) : 0;
    const pa =
      typeof p.pa === "number" && Number.isFinite(p.pa) ? Math.round(p.pa) : 0;
    const baseAge =
      typeof p.age === "number" && Number.isFinite(p.age) && p.age > 0
        ? Math.round(p.age)
        : null;

    out.push({
      refKey: p.refKey,
      uid: p.uid,
      name: p.name,
      position: p.position ?? "",
      line: classifyPlannerLine(p.position, p.isGoalkeeper),
      ca,
      pa,
      effectivePa: effectivePotential(pa),
      baseAge,
      nationality: p.nationality,
      contractExpiry: p.contractExpiry,
      expiryYear: parseContractExpiryYear(p.contractExpiry),
      weeklyWage: parseWeeklyWageAmount(p.wage),
      isLoanIn: Boolean(p.isLoanIn),
      isNewgen: Boolean(p.isNewgen),
      isSimulated: false,
      isExcluded: Boolean(excludedRefKeys && excludedRefKeys.has(p.refKey)),
      sourceSquadPlayer: p,
    });
  }

  return out;
}

function normalizeSimulatedAdditions(
  additions: ScanItem[] | undefined,
  existingSquad: NormalizedCandidate[]
): NormalizedCandidate[] {
  if (!Array.isArray(additions) || additions.length === 0) return [];

  const existingRefKeys = new Set(existingSquad.map((p) => p.refKey));
  const existingUids = new Set(
    existingSquad.filter((p) => p.uid > 0).map((p) => p.uid)
  );
  const seenAdd = new Set<string>();
  const out: NormalizedCandidate[] = [];

  for (const item of additions) {
    if (!item) continue;
    const key = item.refKey || `uid_${item.uid}`;
    if (seenAdd.has(key)) continue;
    if (existingRefKeys.has(item.refKey)) continue;
    if (item.uid > 0 && existingUids.has(item.uid)) continue;
    seenAdd.add(key);

    const ca =
      typeof item.ca === "number" && Number.isFinite(item.ca)
        ? Math.round(item.ca)
        : 0;
    const pa =
      typeof item.pa === "number" && Number.isFinite(item.pa)
        ? Math.round(item.pa)
        : 0;
    const baseAge =
      typeof item.age === "number" && Number.isFinite(item.age) && item.age > 0
        ? Math.round(item.age)
        : null;

    out.push({
      refKey: item.refKey,
      uid: item.uid,
      name: item.name,
      position: item.position ?? "",
      line: classifyPlannerLine(item.position, false),
      ca,
      pa,
      effectivePa: effectivePotential(pa),
      baseAge,
      nationality: item.nationality,
      contractExpiry: item.contractExpiry,
      expiryYear: parseContractExpiryYear(item.contractExpiry),
      weeklyWage: parseWeeklyWageAmount(item.wage),
      isLoanIn: false,
      isNewgen: Boolean(item.isNewgen),
      isSimulated: true,
      isExcluded: false,
      clubName: item.clubName,
      sourceScanItem: item,
    });
  }

  return out;
}

function projectCandidateForSeason(
  cand: NormalizedCandidate,
  offset: 0 | 1 | 2,
  seasonEndYear: number,
  clubNation?: string
): PlannerPlayerEntry {
  const projectedAge =
    cand.baseAge !== null ? cand.baseAge + offset : null;
  const ageBand = classifyAgeBand(projectedAge);
  const contractStatus = resolveContractStatusForSeason({
    expiryYear: cand.expiryYear,
    isLoanIn: cand.isLoanIn,
    isSimulated: cand.isSimulated,
    offset,
    seasonEndYear,
  });
  const homeGrownStatus = estimateHomeGrownStatus(
    {
      nationality: cand.nationality,
      age: cand.baseAge ?? undefined,
      isNewgen: cand.isNewgen,
    },
    clubNation
  );

  return {
    refKey: cand.refKey,
    uid: cand.uid,
    name: cand.name,
    position: cand.position,
    line: cand.line,
    ca: cand.ca,
    pa: cand.pa,
    effectivePa: cand.effectivePa,
    baseAge: cand.baseAge,
    projectedAge,
    ageBand,
    nationality: cand.nationality,
    contractExpiry: cand.contractExpiry,
    expiryYear: cand.expiryYear,
    contractStatus,
    homeGrownStatus,
    weeklyWage: cand.weeklyWage,
    isLoanIn: cand.isLoanIn,
    isNewgen: cand.isNewgen,
    isSimulated: cand.isSimulated,
    isExcluded: cand.isExcluded,
    clubName: cand.clubName,
    sourceSquadPlayer: cand.sourceSquadPlayer,
    sourceScanItem: cand.sourceScanItem,
  };
}

function sortByAbilityDesc(
  a: PlannerPlayerEntry,
  b: PlannerPlayerEntry
): number {
  if (b.ca !== a.ca) return b.ca - a.ca;
  if (b.effectivePa !== a.effectivePa) return b.effectivePa - a.effectivePa;
  return a.name.localeCompare(b.name, "vi", { sensitivity: "base" });
}

function computeLineBalancedBestXI(activePlayers: PlannerPlayerEntry[]): {
  players: PlannerPlayerEntry[];
  avgCa: number;
} {
  if (activePlayers.length === 0) {
    return { players: [], avgCa: 0 };
  }

  const chosen: PlannerPlayerEntry[] = [];
  const chosenKeys = new Set<string>();

  for (const line of PLANNER_LINES) {
    const quota = BEST_XI_LINE_QUOTA[line];
    const linePool = activePlayers
      .filter((p) => p.line === line && !chosenKeys.has(p.refKey))
      .sort(sortByAbilityDesc);
    for (const p of linePool.slice(0, quota)) {
      chosen.push(p);
      chosenKeys.add(p.refKey);
    }
  }

  // If any line fell short of its formation quota, backfill remaining XI slots with highest-CA players
  if (chosen.length < 11) {
    const remaining = activePlayers
      .filter((p) => !chosenKeys.has(p.refKey))
      .sort((a, b) => {
        // Prefer outfielders when backfilling non-GK slots
        const aGk = a.line === "GK" ? 1 : 0;
        const bGk = b.line === "GK" ? 1 : 0;
        if (aGk !== bGk) return aGk - bGk;
        return sortByAbilityDesc(a, b);
      });
    for (const p of remaining) {
      if (chosen.length >= 11) break;
      chosen.push(p);
      chosenKeys.add(p.refKey);
    }
  }

  const avgCa =
    chosen.length > 0
      ? round1(chosen.reduce((sum, p) => sum + p.ca, 0) / chosen.length)
      : 0;

  return { players: chosen, avgCa };
}

function computeAvgAge(players: PlannerPlayerEntry[]): number {
  const withAge = players.filter(
    (p): p is PlannerPlayerEntry & { projectedAge: number } =>
      typeof p.projectedAge === "number" && p.projectedAge > 0
  );
  if (withAge.length === 0) return 0;
  return round1(
    withAge.reduce((sum, p) => sum + p.projectedAge, 0) / withAge.length
  );
}

function buildLineCountsAndDepth(
  activePlayers: PlannerPlayerEntry[]
): Record<PlannerLine, { count: number; depth: PlannerDepthStatus }> {
  const out = {} as Record<
    PlannerLine,
    { count: number; depth: PlannerDepthStatus }
  >;
  for (const line of PLANNER_LINES) {
    const count = activePlayers.filter((p) => p.line === line).length;
    out[line] = {
      count,
      depth: computeDepthStatus(count, PLANNER_LINE_TARGETS[line]),
    };
  }
  return out;
}

// ---------------------------------------------------------------------------
// 6. Main 3-Season Squad Planner Engine
// ---------------------------------------------------------------------------

export function buildThreeSeasonPlan(
  params: BuildThreeSeasonPlanParams
): ThreeSeasonPlan {
  const { squad, currentGameDate, clubNation, simulatedAdditions, excludedRefKeys } =
    params;

  const { startYear: baseStartYear, endYear: baseEndYear } =
    parseGameSeasonBase(currentGameDate);

  const squadCandidates = normalizeSquadCandidates(squad, excludedRefKeys);
  const addedCandidates = normalizeSimulatedAdditions(
    simulatedAdditions,
    squadCandidates
  );

  const offsets: [0, 1, 2] = [0, 1, 2];

  const seasons = offsets.map((offset): SeasonProjection => {
    const startYear = baseStartYear + offset;
    const endYear = baseEndYear + offset;
    const label = formatSeasonLabel(startYear, endYear);

    // Baseline entries: original squad ignoring excludedRefKeys and simulatedAdditions
    const baselineEntries = squadCandidates.map((c) =>
      projectCandidateForSeason(
        { ...c, isExcluded: false },
        offset,
        endYear,
        clubNation
      )
    );
    const baselineActive = baselineEntries.filter(
      (p) => p.contractStatus !== "expired"
    );

    // Simulated entries: original squad (with isExcluded flag) + simulatedAdditions
    const simulatedAllEntries = [
      ...squadCandidates.map((c) =>
        projectCandidateForSeason(c, offset, endYear, clubNation)
      ),
      ...addedCandidates.map((c) =>
        projectCandidateForSeason(c, offset, endYear, clubNation)
      ),
    ];

    const simulatedActive = simulatedAllEntries.filter(
      (p) => !p.isExcluded && p.contractStatus !== "expired"
    );

    // Build positional line projections
    const lines = {} as Record<PlannerLine, PlannerLineProjection>;
    for (const line of PLANNER_LINES) {
      const targetMin = PLANNER_LINE_TARGETS[line];
      const lineAll = simulatedAllEntries.filter((p) => p.line === line);
      const lineActive = lineAll
        .filter((p) => !p.isExcluded && p.contractStatus !== "expired")
        .sort(sortByAbilityDesc);
      const lineInactive = lineAll
        .filter((p) => p.isExcluded || p.contractStatus === "expired")
        .sort(sortByAbilityDesc);

      const activeCount = lineActive.length;
      const expiringCount = lineActive.filter(
        (p) => p.contractStatus === "expiring_soon"
      ).length;
      const loanEndingCount = lineActive.filter(
        (p) => p.contractStatus === "loan_ending"
      ).length;
      const expiredCount = lineAll.filter(
        (p) => !p.isExcluded && p.contractStatus === "expired"
      ).length;
      const veteranCount = lineActive.filter(
        (p) => p.ageBand === "veteran"
      ).length;
      const youthCount = lineActive.filter(
        (p) => p.ageBand === "youth"
      ).length;

      const avgCa =
        activeCount > 0
          ? round1(
              lineActive.reduce((sum, p) => sum + p.ca, 0) / activeCount
            )
          : 0;
      const avgAge = computeAvgAge(lineActive);
      const depthStatus = computeDepthStatus(activeCount, targetMin);

      lines[line] = {
        line,
        labelVi: PLANNER_LINE_LABELS_VI[line],
        targetMin,
        players: lineActive,
        inactivePlayers: lineInactive,
        allPlayers: [...lineActive, ...lineInactive],
        activeCount,
        expiringCount,
        loanEndingCount,
        expiredCount,
        veteranCount,
        youthCount,
        avgCa,
        avgAge,
        depthStatus,
      };
    }

    // Home-Grown Registration Estimate on active simulated squad
    const hgCount = simulatedActive.filter(
      (p) => p.homeGrownStatus === "hg_likely"
    ).length;
    const foreignCount = simulatedActive.filter(
      (p) => p.homeGrownStatus === "foreign"
    ).length;
    const unknownCount = simulatedActive.filter(
      (p) => p.homeGrownStatus === "unknown"
    ).length;

    const homeGrown: HomeGrownSummary = {
      hgCount,
      foreignCount,
      unknownCount,
      totalRegistered: simulatedActive.length,
      hgTarget: HG_QUOTA_TARGET,
      nonHgLimit: NON_HG_LIMIT,
      meetsQuota: hgCount >= HG_QUOTA_TARGET,
      nonHgOverLimit: foreignCount > NON_HG_LIMIT,
      isEstimated: true,
    };

    // Best XI & Wage Impact Simulation (Baseline vs Simulated)
    const baselineBestXi = computeLineBalancedBestXI(baselineActive);
    const simulatedBestXi = computeLineBalancedBestXI(simulatedActive);

    const baselineAvgAge = computeAvgAge(baselineActive);
    const simulatedAvgAge = computeAvgAge(simulatedActive);

    const baselineWeeklyWage = baselineActive.reduce(
      (sum, p) => sum + p.weeklyWage,
      0
    );
    const simulatedWeeklyWage = simulatedActive.reduce(
      (sum, p) => sum + p.weeklyWage,
      0
    );

    const baselineLineMap = buildLineCountsAndDepth(baselineActive);
    const simulatedLineMap = buildLineCountsAndDepth(simulatedActive);

    const lineChanges = {} as Record<PlannerLine, PlannerLineCoverageDelta>;
    for (const line of PLANNER_LINES) {
      lineChanges[line] = {
        baselineCount: baselineLineMap[line].count,
        simulatedCount: simulatedLineMap[line].count,
        deltaCount:
          simulatedLineMap[line].count - baselineLineMap[line].count,
        baselineDepth: baselineLineMap[line].depth,
        simulatedDepth: simulatedLineMap[line].depth,
      };
    }

    const removedCount = squadCandidates.filter((c) => c.isExcluded).length;
    const addedCount = addedCandidates.length;

    const impact: PlannerSimulationImpact = {
      hasChanges: addedCount > 0 || removedCount > 0,
      addedCount,
      removedCount,
      baselineBestXiCa: baselineBestXi.avgCa,
      simulatedBestXiCa: simulatedBestXi.avgCa,
      bestXiCaDelta: round1(simulatedBestXi.avgCa - baselineBestXi.avgCa),
      baselineBestXiCount: baselineBestXi.players.length,
      simulatedBestXiCount: simulatedBestXi.players.length,
      baselineBestXiPlayers: baselineBestXi.players,
      simulatedBestXiPlayers: simulatedBestXi.players,
      baselineActiveCount: baselineActive.length,
      simulatedActiveCount: simulatedActive.length,
      activeCountDelta: simulatedActive.length - baselineActive.length,
      baselineAvgAge,
      simulatedAvgAge,
      avgAgeDelta: round1(simulatedAvgAge - baselineAvgAge),
      baselineWeeklyWage,
      simulatedWeeklyWage,
      weeklyWageDelta: simulatedWeeklyWage - baselineWeeklyWage,
      lineChanges,
    };

    const expiringSoonCount = simulatedActive.filter(
      (p) => p.contractStatus === "expiring_soon"
    ).length;
    const loanEndingCount = simulatedActive.filter(
      (p) => p.contractStatus === "loan_ending"
    ).length;
    const expiredCount = simulatedAllEntries.filter(
      (p) => !p.isExcluded && p.contractStatus === "expired"
    ).length;
    const veteranCount = simulatedActive.filter(
      (p) => p.ageBand === "veteran"
    ).length;
    const avgCa =
      simulatedActive.length > 0
        ? round1(
            simulatedActive.reduce((sum, p) => sum + p.ca, 0) /
              simulatedActive.length
          )
        : 0;

    return {
      offset,
      startYear,
      endYear,
      label,
      lines,
      activePlayers: simulatedActive,
      expiringSoonCount,
      loanEndingCount,
      expiredCount,
      veteranCount,
      avgCa,
      avgAge: simulatedAvgAge,
      totalWeeklyWage: simulatedWeeklyWage,
      homeGrown,
      impact,
    };
  }) as [SeasonProjection, SeasonProjection, SeasonProjection];

  return {
    baseStartYear,
    baseEndYear,
    clubNation,
    seasons,
    currentImpact: seasons[0].impact,
  };
}
