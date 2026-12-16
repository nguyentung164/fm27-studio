import type {
  AttrFilterRule,
  PositionScoutIntent,
  PositionScoutProfileMode,
  ScanEntityType,
  ScanItem,
  ScoutQueryGroup,
  ScoutQueryRule,
  SpokenLanguageItem,
} from "../types";
import {
  findMatchingSpokenLanguage,
  isLikelyNewgen,
  PITCH_POSITION_CODES,
  type PitchPositionCode,
} from "./advancedSearch";
import { effectivePotential } from "./fieldMeta";
import { parseWageNumeric } from "./customAnalytics";
import { matchesGenderFilter } from "./gender";
import {
  getScoutAttrOption,
  SCOUT_ATTR_OPTIONS,
  serializeAttrRules,
  type ParsedScoutQuery,
} from "./scoutQuery";
import {
  estimateFmContractMonths,
  evaluateScoutQueryGroup,
  extractCanonicalPositionTokens,
  getFieldMeta,
  isScoutRuleActive,
  matchesPositionToken,
  SCOUT_RULE_OP_OPTIONS,
} from "./scoutQueryBuilder";
import { normalizeSearch } from "./text";

// ============================================================================
// FM27 Studio — Unified Single-Source-of-Truth Database & Genie Scout Engine
// ============================================================================
// Eliminates all conflicting dual-filter states (`advFilter` + `tri*` vs
// `scoutFilters` vs `queryGroup`). Every control in Genie Scout, FMRTE NL
// commands, Presets, the Detail Filter Modal (14-pos Mini-Pitch), and the
// Visual AND/OR Query Builder compiles cleanly through this single module.

export type UnifiedScoutRole = "" | "player" | "staff" | "gk";
export type UnifiedScoutGender = "all" | "male" | "female";
export type UnifiedNewgenMode = "all" | "only" | "exclude";
export type UnifiedChipFilter = "all" | "player" | "staff" | "pa160" | "rep7000";

export interface UnifiedScoutFilters {
  // ---- Server-side Bridge /api/scout (scans full FM27 RAM in <1s) ----
  role: UnifiedScoutRole;
  gender: UnifiedScoutGender;
  newgen: UnifiedNewgenMode;
  freeAgent: boolean;
  minAge: string;
  maxAge: string;
  minCa: string;
  maxCa: string;
  minPa: string;
  maxPa: string;
  minGap: string;
  position: string;
  nationality: string;
  contractExpiringMonths: string;
  maxWage: string;
  minConsistency: string;
  minImportantMatches: string;
  minProfessionalism: string;
  maxInjuryProneness: string;
  attrRules: AttrFilterRule[];

  // ---- Post-scan instant filters (100% backed by ScanItem / RAM batch) ----
  language: string;
  club: string;
  injuredOnly: boolean;
}

export interface UnifiedScoutPreset {
  id: string;
  label: string;
  description: string;
  filters: UnifiedScoutFilters;
}

export interface BridgeScoutRequestParams {
  query?: string;
  minCa?: number;
  maxCa?: number;
  minPa?: number;
  maxPa?: number;
  minAge?: number;
  maxAge?: number;
  minGap?: number;
  maxWage?: number;
  contractExpiringMonths?: number;
  nationality?: string;
  gender?: "male" | "female";
  newgen?: "only" | "exclude";
  freeAgent?: boolean;
  role?: "player" | "staff" | "gk";
  position?: string;
  minConsistency?: number;
  minImportantMatches?: number;
  minProfessionalism?: number;
  maxInjuryProneness?: number;
  attrs?: string;
}

export interface CompiledBridgeScoutResult {
  params: BridgeScoutRequestParams;
  recommendedLimit: number;
  hasServerCriteria: boolean;
  hasPostScanCriteria: boolean;
  hasAnyScanCriteria: boolean;
  effectiveAttrRules: AttrFilterRule[];
  unfoldedQueryRules: ScoutQueryRule[];
}

export interface ActiveFilterChip {
  id: string;
  label: string;
  category: "detail" | "post" | "query";
  removePatch?: Partial<UnifiedScoutFilters>;
  removeAttrKey?: string;
  removeQueryRuleId?: string;
}

export interface BlockingFilterReason {
  id: string;
  kind: "club" | "language" | "injured" | "queryGroup" | "chip" | "gender";
  label: string;
  detail: string;
  needsRescan?: boolean;
}

export interface PostScanFilterOptions {
  scanKind: ScanEntityType;
  filters: UnifiedScoutFilters;
  queryGroup?: ScoutQueryGroup;
  chipFilter: UnifiedChipFilter;
  personLanguagesMap: Record<string, SpokenLanguageItem[]>;
  hasPendingLanguageLookup: boolean;
  personLanguagesFailed?: boolean;
  gameDate?: string;
  getEffectiveMetaScore?: (item: ScanItem) => number | null;
}

export interface PostScanFilterResult {
  items: ScanItem[];
  hiddenCount: number;
  blockingReasons: BlockingFilterReason[];
}

// ---------------------------------------------------------------------------
// Constants & Factory Helpers
// ---------------------------------------------------------------------------

export const DEFAULT_SCOUT_LIMIT = 80;
export const WIDE_POST_FILTER_SCOUT_LIMIT = 150;

export const EMPTY_UNIFIED_FILTERS: UnifiedScoutFilters = {
  role: "",
  gender: "all",
  newgen: "all",
  freeAgent: false,
  minAge: "",
  maxAge: "",
  minCa: "",
  maxCa: "",
  minPa: "",
  maxPa: "",
  minGap: "",
  position: "",
  nationality: "",
  contractExpiringMonths: "",
  maxWage: "",
  minConsistency: "",
  minImportantMatches: "",
  minProfessionalism: "",
  maxInjuryProneness: "",
  attrRules: [],
  language: "",
  club: "",
  injuredOnly: false,
};

export const EMPTY_QUERY_GROUP: ScoutQueryGroup = {
  logic: "AND",
  rules: [],
};

const VALID_SCOUT_ATTR_KEYS = new Set(SCOUT_ATTR_OPTIONS.map((o) => o.key));
const PITCH_CODE_SET = new Set<string>(PITCH_POSITION_CODES);

const POSITION_ALIAS_TO_PITCH: Readonly<Record<string, PitchPositionCode>> = {
  GK: "GK",
  DL: "DL",
  LB: "DL",
  DC: "DC",
  CB: "DC",
  DR: "DR",
  RB: "DR",
  WBL: "WBL",
  LWB: "WBL",
  DM: "DM",
  CDM: "DM",
  DMC: "DM",
  WBR: "WBR",
  RWB: "WBR",
  ML: "ML",
  LM: "ML",
  MC: "MC",
  CM: "MC",
  MR: "MR",
  RM: "MR",
  AML: "AML",
  LW: "AML",
  AMC: "AMC",
  CAM: "AMC",
  AMR: "AMR",
  RW: "AMR",
  ST: "ST",
  STC: "ST",
  CF: "ST",
  SC: "ST",
  FC: "ST",
  FW: "ST",
};

const HIDDEN_ATTR_LABELS_VI: Readonly<Record<string, string>> = {
  consistency: "Ổn định",
  importantmatches: "Trận đấu lớn",
  professionalism: "Chuyên nghiệp",
  injuryproneness: "Dễ chấn thương",
};

const OP_SHORT_LABEL = new Map(
  SCOUT_RULE_OP_OPTIONS.map((o) => [o.op, o.shortLabel])
);

export function cloneUnifiedFilters(
  f: UnifiedScoutFilters
): UnifiedScoutFilters {
  return {
    ...f,
    language: f.language ?? "",
    club: f.club ?? "",
    injuredOnly: Boolean(f.injuredOnly),
    freeAgent: Boolean(f.freeAgent),
    attrRules: Array.isArray(f.attrRules)
      ? f.attrRules.map((r) => ({ ...r }))
      : [],
  };
}

export function cloneQueryGroup(
  group?: ScoutQueryGroup | null
): ScoutQueryGroup {
  if (!group || !Array.isArray(group.rules)) {
    return { logic: "AND", rules: [] };
  }
  return {
    logic: group.logic === "OR" ? "OR" : "AND",
    rules: group.rules.map((r) => ({ ...r })),
  };
}

// ---------------------------------------------------------------------------
// Parsing, Normalization & Comparison
// ---------------------------------------------------------------------------

export function parseStrictPositiveInt(raw: string): number | undefined {
  const trimmed = (raw ?? "").trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const parsed = parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || Number.isNaN(parsed) || parsed <= 0) {
    return undefined;
  }
  return parsed;
}

export function parseOptionalBound(
  raw: string,
  min: number,
  max: number
): number | undefined {
  const parsed = parseStrictPositiveInt(raw);
  if (parsed === undefined) return undefined;
  return Math.max(min, Math.min(max, parsed));
}

export function normalizeAttrRules(
  rules: AttrFilterRule[] | undefined | null
): AttrFilterRule[] {
  if (!Array.isArray(rules) || rules.length === 0) return [];
  const map = new Map<string, number>();
  for (const r of rules) {
    if (!r || !r.attrKey || !Number.isFinite(r.min)) continue;
    const resolved = getScoutAttrOption(r.attrKey);
    const key = resolved?.key ?? r.attrKey;
    if (!VALID_SCOUT_ATTR_KEYS.has(key)) continue;
    const clamped = Math.max(1, Math.min(20, Math.round(r.min)));
    const prev = map.get(key);
    if (prev === undefined || clamped > prev) {
      map.set(key, clamped);
    }
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([attrKey, min]) => ({ attrKey, min }));
}

function normalizePair(
  lo: number | undefined,
  hi: number | undefined
): [number | undefined, number | undefined] {
  if (lo !== undefined && hi !== undefined && lo > hi) {
    return [hi, lo];
  }
  return [lo, hi];
}

export const MAX_BRIDGE_ATTR_FILTERS = 20;

/**
 * Parses both compact tokens ("ST, DC, CDM, LW"), FM bracket notation
 * ("D (RLC)", "D/WB (L)", "AM (RL) / ST (C)", "D (C) / DM"), and Vietnamese
 * FM27 localization ("HV (G)", "HVC (T)", "TVTC (TP)", "TĐ (G)", "TM") into
 * canonical 14-position Mini-Pitch codes + valid non-pitch zone tokens.
 */
export function parsePositionTokens(raw: string): {
  pitchCodes: PitchPositionCode[];
  extraTokens: string[];
} {
  const extracted = extractCanonicalPositionTokens(raw);
  const pitchSet = new Set<PitchPositionCode>();
  const extraSet = new Set<string>();

  for (const tok of extracted) {
    if (PITCH_CODE_SET.has(tok)) {
      pitchSet.add(tok as PitchPositionCode);
    } else {
      extraSet.add(tok);
    }
  }

  const orderedPitch = PITCH_POSITION_CODES.filter((c) => pitchSet.has(c));
  return {
    pitchCodes: orderedPitch,
    extraTokens: Array.from(extraSet),
  };
}

export function formatPositionString(
  pitchCodes: readonly PitchPositionCode[],
  extraTokens: readonly string[] = []
): string {
  const pitchSet = new Set<PitchPositionCode>(pitchCodes);
  const ordered = PITCH_POSITION_CODES.filter((c) => pitchSet.has(c));
  const extras = extraTokens
    .map((t) => t.trim().toUpperCase())
    .filter(
      (t) =>
        t.length > 0 &&
        !POSITION_ALIAS_TO_PITCH[t] &&
        !/^\([RLC]+\)$/.test(t)
    );
  return [...ordered, ...Array.from(new Set(extras))].join(", ");
}

export function canonicalizePositionForBridge(raw: string): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  const { pitchCodes, extraTokens } = parsePositionTokens(trimmed);
  const formatted = formatPositionString(pitchCodes, extraTokens);
  return formatted || trimmed;
}

export function togglePitchPositionInString(
  raw: string,
  code: PitchPositionCode
): string {
  const { pitchCodes, extraTokens } = parsePositionTokens(raw);
  const next = pitchCodes.includes(code)
    ? pitchCodes.filter((c) => c !== code)
    : [...pitchCodes, code];
  return formatPositionString(next, extraTokens);
}

export function setPitchPositionsInString(
  raw: string,
  codes: readonly PitchPositionCode[]
): string {
  const { extraTokens } = parsePositionTokens(raw);
  return formatPositionString(codes, extraTokens);
}

export function normalizeUnifiedFilters(
  f: UnifiedScoutFilters
): UnifiedScoutFilters {
  const [minAge, maxAge] = normalizePair(
    parseOptionalBound(f.minAge, 14, 65),
    parseOptionalBound(f.maxAge, 14, 65)
  );
  const [minCa, maxCa] = normalizePair(
    parseOptionalBound(f.minCa, 1, 200),
    parseOptionalBound(f.maxCa, 1, 200)
  );
  const [minPa, maxPa] = normalizePair(
    parseOptionalBound(f.minPa, 1, 200),
    parseOptionalBound(f.maxPa, 1, 200)
  );
  const minGap = parseOptionalBound(f.minGap, 1, 200);
  const maxWage = parseOptionalBound(f.maxWage, 1, 50_000_000);
  const contractExpiringMonths = parseOptionalBound(
    f.contractExpiringMonths,
    1,
    60
  );
  const minConsistency = parseOptionalBound(f.minConsistency, 1, 20);
  const minImportantMatches = parseOptionalBound(f.minImportantMatches, 1, 20);
  const minProfessionalism = parseOptionalBound(f.minProfessionalism, 1, 20);
  const maxInjuryProneness = parseOptionalBound(f.maxInjuryProneness, 1, 20);

  const role: UnifiedScoutRole =
    f.role === "player" || f.role === "staff" || f.role === "gk" ? f.role : "";
  const gender: UnifiedScoutGender =
    f.gender === "male" || f.gender === "female" ? f.gender : "all";
  const newgen: UnifiedNewgenMode =
    f.newgen === "only" || f.newgen === "exclude" ? f.newgen : "all";

  return {
    role,
    gender,
    newgen,
    freeAgent: Boolean(f.freeAgent),
    minAge: minAge !== undefined ? String(minAge) : "",
    maxAge: maxAge !== undefined ? String(maxAge) : "",
    minCa: minCa !== undefined ? String(minCa) : "",
    maxCa: maxCa !== undefined ? String(maxCa) : "",
    minPa: minPa !== undefined ? String(minPa) : "",
    maxPa: maxPa !== undefined ? String(maxPa) : "",
    minGap: minGap !== undefined ? String(minGap) : "",
    position: (f.position ?? "").trim(),
    nationality: (f.nationality ?? "").trim(),
    contractExpiringMonths:
      contractExpiringMonths !== undefined
        ? String(contractExpiringMonths)
        : "",
    maxWage: maxWage !== undefined ? String(maxWage) : "",
    minConsistency: minConsistency !== undefined ? String(minConsistency) : "",
    minImportantMatches:
      minImportantMatches !== undefined ? String(minImportantMatches) : "",
    minProfessionalism:
      minProfessionalism !== undefined ? String(minProfessionalism) : "",
    maxInjuryProneness:
      maxInjuryProneness !== undefined ? String(maxInjuryProneness) : "",
    attrRules: normalizeAttrRules(f.attrRules),
    language: (f.language ?? "").trim(),
    club: (f.club ?? "").trim(),
    injuredOnly: Boolean(f.injuredOnly),
  };
}

export function unifiedFiltersEqual(
  a: UnifiedScoutFilters,
  b: UnifiedScoutFilters
): boolean {
  const na = normalizeUnifiedFilters(a);
  const nb = normalizeUnifiedFilters(b);
  return (
    na.role === nb.role &&
    na.gender === nb.gender &&
    na.newgen === nb.newgen &&
    na.freeAgent === nb.freeAgent &&
    na.minAge === nb.minAge &&
    na.maxAge === nb.maxAge &&
    na.minCa === nb.minCa &&
    na.maxCa === nb.maxCa &&
    na.minPa === nb.minPa &&
    na.maxPa === nb.maxPa &&
    na.minGap === nb.minGap &&
    na.position.toLowerCase() === nb.position.toLowerCase() &&
    na.nationality.toLowerCase() === nb.nationality.toLowerCase() &&
    na.contractExpiringMonths === nb.contractExpiringMonths &&
    na.maxWage === nb.maxWage &&
    na.minConsistency === nb.minConsistency &&
    na.minImportantMatches === nb.minImportantMatches &&
    na.minProfessionalism === nb.minProfessionalism &&
    na.maxInjuryProneness === nb.maxInjuryProneness &&
    serializeAttrRules(na.attrRules) === serializeAttrRules(nb.attrRules) &&
    na.language.toLowerCase() === nb.language.toLowerCase() &&
    na.club.toLowerCase() === nb.club.toLowerCase() &&
    na.injuredOnly === nb.injuredOnly
  );
}

export function hasActiveServerUnifiedFilters(f: UnifiedScoutFilters): boolean {
  const n = normalizeUnifiedFilters(f);
  return Boolean(
    n.role !== "" ||
      n.gender !== "all" ||
      n.newgen !== "all" ||
      n.freeAgent ||
      n.minAge !== "" ||
      n.maxAge !== "" ||
      n.minCa !== "" ||
      n.maxCa !== "" ||
      n.minPa !== "" ||
      n.maxPa !== "" ||
      n.minGap !== "" ||
      n.position !== "" ||
      n.nationality !== "" ||
      n.contractExpiringMonths !== "" ||
      n.maxWage !== "" ||
      n.minConsistency !== "" ||
      n.minImportantMatches !== "" ||
      n.minProfessionalism !== "" ||
      n.maxInjuryProneness !== "" ||
      n.attrRules.length > 0
  );
}

export function hasActivePostScanUnifiedFilters(
  f: UnifiedScoutFilters
): boolean {
  return Boolean(
    (f.language ?? "").trim() !== "" ||
      (f.club ?? "").trim() !== "" ||
      Boolean(f.injuredOnly)
  );
}

export function hasActiveUnifiedFilters(f: UnifiedScoutFilters): boolean {
  return hasActiveServerUnifiedFilters(f) || hasActivePostScanUnifiedFilters(f);
}

/**
 * Counts extra detail filters that live inside the unified Detail Filter Modal
 * (everything beyond the always-visible inline quick bar: role, gender, newgen,
 * freeAgent, maxAge, minCa, minPa, position).
 */
export function countDetailUnifiedFilters(f: UnifiedScoutFilters): number {
  const n = normalizeUnifiedFilters(f);
  let count = 0;
  if (n.minAge) count += 1;
  if (n.maxCa) count += 1;
  if (n.maxPa) count += 1;
  if (n.minGap) count += 1;
  if (n.nationality) count += 1;
  if (n.language) count += 1;
  if (n.club) count += 1;
  if (n.injuredOnly) count += 1;
  if (n.contractExpiringMonths) count += 1;
  if (n.maxWage) count += 1;
  if (n.minConsistency) count += 1;
  if (n.minImportantMatches) count += 1;
  if (n.minProfessionalism) count += 1;
  if (n.maxInjuryProneness) count += 1;
  count += n.attrRules.length;
  return count;
}

export function countAllActiveUnifiedFilters(f: UnifiedScoutFilters): number {
  const n = normalizeUnifiedFilters(f);
  let count = countDetailUnifiedFilters(n);
  if (n.role) count += 1;
  if (n.gender !== "all") count += 1;
  if (n.newgen !== "all") count += 1;
  if (n.freeAgent) count += 1;
  if (n.maxAge) count += 1;
  if (n.minCa) count += 1;
  if (n.minPa) count += 1;
  if (n.position) count += 1;
  return count;
}

/**
 * Hydrates a SavedScoutFilter.baseFilters record (supports both legacy
 * `newgenOnly: boolean` and new `newgen: "only" | "exclude" | "all"`).
 */
export function parseSavedBaseFiltersToUnified(
  raw?: Record<string, unknown>
): UnifiedScoutFilters | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const readStr = (key: string): string => {
    const v = raw[key];
    if (typeof v === "string") return v;
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
    return "";
  };
  const rawGender = raw.gender;
  const gender: UnifiedScoutGender =
    rawGender === "male" || rawGender === "female" ? rawGender : "all";
  const rawRole = raw.role;
  const role: UnifiedScoutRole =
    rawRole === "player" || rawRole === "staff" || rawRole === "gk"
      ? rawRole
      : "";
  const rawNewgen = raw.newgen;
  const newgen: UnifiedNewgenMode =
    rawNewgen === "only" || rawNewgen === "exclude"
      ? rawNewgen
      : raw.newgenOnly === true
      ? "only"
      : "all";

  const rawRules = Array.isArray(raw.attrRules) ? raw.attrRules : [];
  const attrRules: AttrFilterRule[] = [];
  for (const r of rawRules) {
    if (
      r &&
      typeof r === "object" &&
      typeof (r as { attrKey?: unknown }).attrKey === "string" &&
      typeof (r as { min?: unknown }).min === "number" &&
      Number.isFinite((r as { min: number }).min)
    ) {
      attrRules.push({
        attrKey: (r as { attrKey: string }).attrKey,
        min: (r as { min: number }).min,
      });
    }
  }

  return normalizeUnifiedFilters({
    ...EMPTY_UNIFIED_FILTERS,
    role,
    gender,
    newgen,
    freeAgent: Boolean(raw.freeAgent),
    minAge: readStr("minAge"),
    maxAge: readStr("maxAge"),
    minCa: readStr("minCa"),
    maxCa: readStr("maxCa"),
    minPa: readStr("minPa"),
    maxPa: readStr("maxPa"),
    minGap: readStr("minGap"),
    position: readStr("position"),
    nationality: readStr("nationality"),
    contractExpiringMonths: readStr("contractExpiringMonths"),
    maxWage: readStr("maxWage"),
    minConsistency: readStr("minConsistency"),
    minImportantMatches: readStr("minImportantMatches"),
    minProfessionalism: readStr("minProfessionalism"),
    maxInjuryProneness: readStr("maxInjuryProneness"),
    attrRules,
    language: readStr("language"),
    club: readStr("club"),
    injuredOnly: Boolean(raw.injuredOnly),
  });
}

export function applyNaturalQueryToUnifiedFilters(
  parsed: ParsedScoutQuery
): { filters: UnifiedScoutFilters; residualQuery: string } {
  const filters = normalizeUnifiedFilters({
    ...EMPTY_UNIFIED_FILTERS,
    minAge: parsed.minAge !== undefined ? String(parsed.minAge) : "",
    maxAge: parsed.maxAge !== undefined ? String(parsed.maxAge) : "",
    minCa: parsed.minCa !== undefined ? String(parsed.minCa) : "",
    maxCa: parsed.maxCa !== undefined ? String(parsed.maxCa) : "",
    minPa: parsed.minPa !== undefined ? String(parsed.minPa) : "",
    maxPa: parsed.maxPa !== undefined ? String(parsed.maxPa) : "",
    minGap: parsed.minGap !== undefined ? String(parsed.minGap) : "",
    maxWage: parsed.maxWage !== undefined ? String(parsed.maxWage) : "",
    contractExpiringMonths:
      parsed.contractExpiringMonths !== undefined
        ? String(parsed.contractExpiringMonths)
        : "",
    nationality: parsed.nationality ?? "",
    gender: parsed.gender ?? "all",
    position: parsed.position ?? "",
    role: parsed.role ?? "",
    freeAgent: Boolean(parsed.freeAgent),
    minConsistency:
      parsed.minConsistency !== undefined ? String(parsed.minConsistency) : "",
    minImportantMatches:
      parsed.minImportantMatches !== undefined
        ? String(parsed.minImportantMatches)
        : "",
    minProfessionalism:
      parsed.minProfessionalism !== undefined
        ? String(parsed.minProfessionalism)
        : "",
    maxInjuryProneness:
      parsed.maxInjuryProneness !== undefined
        ? String(parsed.maxInjuryProneness)
        : "",
    attrRules: normalizeAttrRules(parsed.attrRules),
  });
  return {
    filters,
    residualQuery: parsed.residualQuery,
  };
}

/**
 * Overlays only the fields explicitly present in `parsed` onto `base`,
 * preserving existing manual filters (`gender`, `nationality`, `minPa`,
 * `attrRules`, post-scan filters, etc.) when opening the Detail Filter Modal.
 */
export function overlayNaturalQueryOntoUnifiedFilters(
  base: UnifiedScoutFilters,
  parsed: ParsedScoutQuery
): { filters: UnifiedScoutFilters; residualQuery: string } {
  const { filters: p, residualQuery } =
    applyNaturalQueryToUnifiedFilters(parsed);
  const filters = normalizeUnifiedFilters({
    ...base,
    ...(p.minAge ? { minAge: p.minAge } : {}),
    ...(p.maxAge ? { maxAge: p.maxAge } : {}),
    ...(p.minCa ? { minCa: p.minCa } : {}),
    ...(p.maxCa ? { maxCa: p.maxCa } : {}),
    ...(p.minPa ? { minPa: p.minPa } : {}),
    ...(p.maxPa ? { maxPa: p.maxPa } : {}),
    ...(p.minGap ? { minGap: p.minGap } : {}),
    ...(p.maxWage ? { maxWage: p.maxWage } : {}),
    ...(p.contractExpiringMonths
      ? { contractExpiringMonths: p.contractExpiringMonths }
      : {}),
    ...(p.nationality ? { nationality: p.nationality } : {}),
    ...(p.gender !== "all" ? { gender: p.gender } : {}),
    ...(p.position ? { position: p.position } : {}),
    ...(p.role ? { role: p.role } : {}),
    ...(p.freeAgent ? { freeAgent: true } : {}),
    ...(p.minConsistency ? { minConsistency: p.minConsistency } : {}),
    ...(p.minImportantMatches
      ? { minImportantMatches: p.minImportantMatches }
      : {}),
    ...(p.minProfessionalism
      ? { minProfessionalism: p.minProfessionalism }
      : {}),
    ...(p.maxInjuryProneness
      ? { maxInjuryProneness: p.maxInjuryProneness }
      : {}),
    attrRules: normalizeAttrRules([...base.attrRules, ...p.attrRules]),
  });
  return {
    filters,
    residualQuery,
  };
}

// ---------------------------------------------------------------------------
// Unified Curated Scout Presets (Single List — Zero Overlap)
// ---------------------------------------------------------------------------

export const UNIFIED_SCOUT_PRESETS: readonly UnifiedScoutPreset[] = [
  {
    id: "wonderkid",
    label: "Wonderkid U21",
    description: "Thần đồng ≤ 21 tuổi có tiềm năng ngôi sao (PA ≥ 160)",
    filters: {
      ...EMPTY_UNIFIED_FILTERS,
      role: "player",
      maxAge: "21",
      minPa: "160",
    },
  },
  {
    id: "superstar",
    label: "Siêu sao",
    description: "Cầu thủ đẳng cấp thế giới (CA ≥ 165)",
    filters: {
      ...EMPTY_UNIFIED_FILTERS,
      role: "player",
      minCa: "165",
    },
  },
  {
    id: "fast_striker",
    label: "Tiền đạo tốc độ",
    description: "Trung phong (ST) bứt tốc phản công với Tốc độ ≥ 15",
    filters: {
      ...EMPTY_UNIFIED_FILTERS,
      role: "player",
      position: "ST",
      attrRules: [{ attrKey: "AttributePace", min: 15 }],
    },
  },
  {
    id: "aerial_cb",
    label: "Trung vệ không chiến",
    description: "Trung vệ (DC) thống trị bóng bổng với Bật nhảy ≥ 15",
    filters: {
      ...EMPTY_UNIFIED_FILTERS,
      role: "player",
      position: "DC",
      attrRules: [{ attrKey: "AttributeJumpingReach", min: 15 }],
    },
  },
  {
    id: "free_agent",
    label: "Tự do",
    description: "Cầu thủ tự do chưa có CLB — ký ngay không tốn phí",
    filters: {
      ...EMPTY_UNIFIED_FILTERS,
      role: "player",
      freeAgent: true,
    },
  },
  {
    id: "expiring_12m",
    label: "Hết HĐ ≤12t",
    description: "Cầu thủ chất lượng (CA ≥ 120) còn tối đa 12 tháng hợp đồng",
    filters: {
      ...EMPTY_UNIFIED_FILTERS,
      role: "player",
      minCa: "120",
      contractExpiringMonths: "12",
    },
  },
  {
    id: "newgen_gem",
    label: "Newgen +25 PA",
    description: "Cầu thủ Newgen còn dư địa phát triển lớn (PA − CA ≥ 25)",
    filters: {
      ...EMPTY_UNIFIED_FILTERS,
      role: "player",
      newgen: "only",
      minGap: "25",
    },
  },
  {
    id: "top_staff",
    label: "HLV giỏi",
    description: "HLV / Nhân sự chuyên môn cao (CA ≥ 150)",
    filters: {
      ...EMPTY_UNIFIED_FILTERS,
      role: "staff",
      minCa: "150",
    },
  },
  {
    id: "goalkeeper",
    label: "Thủ môn",
    description: "Quét danh sách Thủ môn (GK) trên toàn save",
    filters: {
      ...EMPTY_UNIFIED_FILTERS,
      role: "gk",
    },
  },
];

// ---------------------------------------------------------------------------
// Bridge /api/scout Compiler (Folds UnifiedScoutFilters + Compatible AND Rules)
// ---------------------------------------------------------------------------

function tightenMin(
  current: number | undefined,
  candidate: number | undefined
): number | undefined {
  if (candidate === undefined) return current;
  return current === undefined ? candidate : Math.max(current, candidate);
}

function tightenMax(
  current: number | undefined,
  candidate: number | undefined
): number | undefined {
  if (candidate === undefined) return current;
  return current === undefined ? candidate : Math.min(current, candidate);
}

function normalizeHiddenAttrKey(raw?: string): string {
  return (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/^attribute/i, "")
    .replace(/[^a-z0-9]/g, "");
}

function parseRuleNumber(raw: string): number | undefined {
  const cleaned = (raw ?? "").trim().replace(/[^0-9.-]/g, "");
  if (!cleaned) return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

export function compileBridgeScoutParams(
  filters: UnifiedScoutFilters,
  queryGroup?: ScoutQueryGroup,
  rawQuery = "",
  baseLimit = DEFAULT_SCOUT_LIMIT
): CompiledBridgeScoutResult {
  const n = normalizeUnifiedFilters(filters);
  const trimmedQuery = (rawQuery ?? "").trim();

  let minAge = parseOptionalBound(n.minAge, 14, 65);
  let maxAge = parseOptionalBound(n.maxAge, 14, 65);
  let minCa = parseOptionalBound(n.minCa, 1, 200);
  let maxCa = parseOptionalBound(n.maxCa, 1, 200);
  let minPa = parseOptionalBound(n.minPa, 1, 200);
  let maxPa = parseOptionalBound(n.maxPa, 1, 200);
  let minGap = parseOptionalBound(n.minGap, 1, 200);
  let maxWage = parseOptionalBound(n.maxWage, 1, 50_000_000);
  let contractExpiringMonths = parseOptionalBound(
    n.contractExpiringMonths,
    1,
    60
  );
  let minConsistency = parseOptionalBound(n.minConsistency, 1, 20);
  let minImportantMatches = parseOptionalBound(n.minImportantMatches, 1, 20);
  let minProfessionalism = parseOptionalBound(n.minProfessionalism, 1, 20);
  let maxInjuryProneness = parseOptionalBound(n.maxInjuryProneness, 1, 20);

  let nationality = n.nationality;
  let position = canonicalizePositionForBridge(n.position);
  let newgen: "only" | "exclude" | undefined =
    n.newgen === "only" || n.newgen === "exclude" ? n.newgen : undefined;
  const gender: "male" | "female" | undefined =
    n.gender === "male" || n.gender === "female" ? n.gender : undefined;
  const role: "player" | "staff" | "gk" | undefined = n.role || undefined;
  const freeAgent = n.freeAgent || undefined;

  const attrMap = new Map<string, number>();
  for (const r of n.attrRules) {
    if (attrMap.size >= MAX_BRIDGE_ATTR_FILTERS && !attrMap.has(r.attrKey)) {
      break;
    }
    attrMap.set(r.attrKey, r.min);
  }

  const activeQueryRules = (queryGroup?.rules ?? []).filter(isScoutRuleActive);
  const canFoldQueryGroup =
    activeQueryRules.length > 0 &&
    (queryGroup?.logic !== "OR" || activeQueryRules.length === 1);
  const unfoldedQueryRules: ScoutQueryRule[] = [];

  if (canFoldQueryGroup) {
    for (const rule of activeQueryRules) {
      let folded = false;
      const numVal =
        rule.field === "wage"
          ? parseWageNumeric(rule.value) ?? undefined
          : parseRuleNumber(rule.value);

      switch (rule.field) {
        case "age":
          if (numVal !== undefined && numVal > 0) {
            const clamped = Math.max(14, Math.min(65, Math.round(numVal)));
            if (rule.op === "gte") {
              minAge = tightenMin(minAge, clamped);
              folded = true;
            } else if (rule.op === "lte") {
              maxAge = tightenMax(maxAge, clamped);
              folded = true;
            } else if (rule.op === "eq") {
              minAge = tightenMin(minAge, clamped);
              maxAge = tightenMax(maxAge, clamped);
              folded = true;
            }
          }
          break;
        case "ca":
          if (numVal !== undefined && numVal > 0) {
            const clamped = Math.max(1, Math.min(200, Math.round(numVal)));
            if (rule.op === "gte") {
              minCa = tightenMin(minCa, clamped);
              folded = true;
            } else if (rule.op === "lte") {
              maxCa = tightenMax(maxCa, clamped);
              folded = true;
            } else if (rule.op === "eq") {
              minCa = tightenMin(minCa, clamped);
              maxCa = tightenMax(maxCa, clamped);
              folded = true;
            }
          }
          break;
        case "pa":
          if (numVal !== undefined && numVal > 0) {
            const clamped = Math.max(1, Math.min(200, Math.round(numVal)));
            if (rule.op === "gte") {
              minPa = tightenMin(minPa, clamped);
              folded = true;
            } else if (rule.op === "lte") {
              maxPa = tightenMax(maxPa, clamped);
              folded = true;
            } else if (rule.op === "eq") {
              minPa = tightenMin(minPa, clamped);
              maxPa = tightenMax(maxPa, clamped);
              folded = true;
            }
          }
          break;
        case "headroom":
          if (numVal !== undefined && numVal > 0 && (rule.op === "gte" || rule.op === "eq")) {
            const clamped = Math.max(1, Math.min(200, Math.round(numVal)));
            minGap = tightenMin(minGap, clamped);
            folded = rule.op === "gte";
          }
          break;
        case "wage":
          if (numVal !== undefined && numVal > 0 && (rule.op === "lte" || rule.op === "eq")) {
            const clamped = Math.max(1, Math.min(50_000_000, Math.round(numVal)));
            maxWage = tightenMax(maxWage, clamped);
            folded = rule.op === "lte";
          }
          break;
        case "contractMonths":
          if (numVal !== undefined && numVal > 0 && (rule.op === "lte" || rule.op === "eq")) {
            const clamped = Math.max(1, Math.min(60, Math.round(numVal)));
            contractExpiringMonths = tightenMax(contractExpiringMonths, clamped);
            folded = rule.op === "lte";
          }
          break;
        case "position":
          if (
            !position &&
            (rule.op === "contains" || rule.op === "eq") &&
            rule.value.trim()
          ) {
            position = canonicalizePositionForBridge(rule.value);
            folded = rule.op === "contains";
          }
          break;
        case "nationality":
          if (
            !nationality &&
            (rule.op === "contains" || rule.op === "eq") &&
            rule.value.trim()
          ) {
            nationality = rule.value.trim();
            folded = rule.op === "contains";
          }
          break;
        case "isNewgen":
          if (!newgen) {
            if (rule.op === "is_true") {
              newgen = "only";
              folded = true;
            } else if (rule.op === "is_false") {
              newgen = "exclude";
              folded = true;
            }
          }
          break;
        case "attr": {
          const opt = rule.attrKey ? getScoutAttrOption(rule.attrKey) : undefined;
          if (opt && numVal !== undefined) {
            const clamped = Math.max(1, Math.min(20, Math.round(numVal)));
            const canAddAttr =
              attrMap.has(opt.key) || attrMap.size < MAX_BRIDGE_ATTR_FILTERS;
            if (rule.op === "gte" && canAddAttr) {
              const prev = attrMap.get(opt.key);
              attrMap.set(opt.key, prev === undefined ? clamped : Math.max(prev, clamped));
              folded = true;
            } else if (rule.op === "eq" && canAddAttr) {
              const prev = attrMap.get(opt.key);
              attrMap.set(opt.key, prev === undefined ? clamped : Math.max(prev, clamped));
              // Post-scan still enforces exact equality
            } else if ((rule.op === "lte" || rule.op === "neq") && canAddAttr) {
              // Request attr >= 1 so Bridge populates item.attrValues[key] for post-scan evaluation
              if (!attrMap.has(opt.key)) {
                attrMap.set(opt.key, 1);
              }
            }
          } else {
            const hiddenNorm = normalizeHiddenAttrKey(rule.attrKey);
            if (numVal !== undefined) {
              const clamped = Math.max(1, Math.min(20, Math.round(numVal)));
              if (hiddenNorm === "consistency" && (rule.op === "gte" || rule.op === "eq")) {
                minConsistency = tightenMin(minConsistency, clamped);
                folded = rule.op === "gte";
              } else if (hiddenNorm === "importantmatches" && (rule.op === "gte" || rule.op === "eq")) {
                minImportantMatches = tightenMin(minImportantMatches, clamped);
                folded = rule.op === "gte";
              } else if (hiddenNorm === "professionalism" && (rule.op === "gte" || rule.op === "eq")) {
                minProfessionalism = tightenMin(minProfessionalism, clamped);
                folded = rule.op === "gte";
              } else if (hiddenNorm === "injuryproneness" && (rule.op === "lte" || rule.op === "eq")) {
                maxInjuryProneness = tightenMax(maxInjuryProneness, clamped);
                folded = rule.op === "lte";
              }
            }
          }
          break;
        }
        default:
          break;
      }

      if (!folded) {
        unfoldedQueryRules.push(rule);
      }
    }
  } else if (activeQueryRules.length > 0) {
    unfoldedQueryRules.push(...activeQueryRules);
    // Hydrate visible attrValues from Bridge (min=1) for multi-rule OR queries
    // only when safe (never when role === "staff", and when role === "" only if
    // all OR rules target player-only fields so staff branches aren't filtered out).
    const allOrRulesPlayerOnly = activeQueryRules.every(
      (r) =>
        r.field === "position" ||
        r.field === "metaScore" ||
        (r.field === "attr" && Boolean(r.attrKey && getScoutAttrOption(r.attrKey)))
    );
    const canHydrateOrAttrs =
      role !== "staff" &&
      (role === "player" || role === "gk" || allOrRulesPlayerOnly);
    if (canHydrateOrAttrs) {
      for (const rule of activeQueryRules) {
        if (attrMap.size >= MAX_BRIDGE_ATTR_FILTERS) break;
        if (rule.field !== "attr" || !rule.attrKey) continue;
        const opt = getScoutAttrOption(rule.attrKey);
        if (opt && !attrMap.has(opt.key)) {
          attrMap.set(opt.key, 1);
        }
      }
    }
  }

  const effectiveAttrRules = Array.from(attrMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([attrKey, min]) => ({ attrKey, min }));
  const serializedAttrs = serializeAttrRules(effectiveAttrRules);

  const params: BridgeScoutRequestParams = {
    ...(trimmedQuery ? { query: trimmedQuery } : {}),
    ...(minCa !== undefined ? { minCa } : {}),
    ...(maxCa !== undefined ? { maxCa } : {}),
    ...(minPa !== undefined ? { minPa } : {}),
    ...(maxPa !== undefined ? { maxPa } : {}),
    ...(minAge !== undefined ? { minAge } : {}),
    ...(maxAge !== undefined ? { maxAge } : {}),
    ...(minGap !== undefined ? { minGap } : {}),
    ...(maxWage !== undefined ? { maxWage } : {}),
    ...(contractExpiringMonths !== undefined ? { contractExpiringMonths } : {}),
    ...(nationality ? { nationality } : {}),
    ...(gender ? { gender } : {}),
    ...(newgen ? { newgen } : {}),
    ...(freeAgent ? { freeAgent: true } : {}),
    ...(role ? { role } : {}),
    ...(position ? { position } : {}),
    ...(minConsistency !== undefined ? { minConsistency } : {}),
    ...(minImportantMatches !== undefined ? { minImportantMatches } : {}),
    ...(minProfessionalism !== undefined ? { minProfessionalism } : {}),
    ...(maxInjuryProneness !== undefined ? { maxInjuryProneness } : {}),
    ...(serializedAttrs ? { attrs: serializedAttrs } : {}),
  };

  const hasServerCriteria = Object.keys(params).length > 0;
  const hasPostScanCriteria =
    hasActivePostScanUnifiedFilters(n) || unfoldedQueryRules.length > 0;
  const hasAnyScanCriteria = hasServerCriteria || hasPostScanCriteria;
  const recommendedLimit = hasPostScanCriteria
    ? Math.max(baseLimit, WIDE_POST_FILTER_SCOUT_LIMIT)
    : baseLimit;

  return {
    params,
    recommendedLimit,
    hasServerCriteria,
    hasPostScanCriteria,
    hasAnyScanCriteria,
    effectiveAttrRules,
    unfoldedQueryRules,
  };
}

/**
 * Deterministic signature representing the exact Bridge scan criteria
 * (used to detect when user changed scan inputs and needs a fresh scan,
 * without falsely triggering on pure post-scan filters like `club` or `injuredOnly`).
 */
export function buildUnifiedSearchSignature(
  kind: ScanEntityType,
  rawQuery: string,
  filters: UnifiedScoutFilters,
  queryGroup?: ScoutQueryGroup
): string {
  if (kind === "nation") {
    return JSON.stringify({ kind, q: (rawQuery ?? "").trim() });
  }
  if (kind !== "person") {
    const g =
      filters.gender === "male" || filters.gender === "female"
        ? filters.gender
        : "all";
    return JSON.stringify({ kind, q: (rawQuery ?? "").trim(), gen: g });
  }
  const compiled = compileBridgeScoutParams(filters, queryGroup, rawQuery);
  return JSON.stringify({
    kind,
    params: compiled.params,
  });
}

// ---------------------------------------------------------------------------
// Post-Scan Instant Filtering (Zero Silent Wipes + Full Blocking Reasons)
// ---------------------------------------------------------------------------

export function estimateInGameContractMonths(
  contractExpiry?: string,
  gameDate?: string
): number | null {
  return estimateFmContractMonths(contractExpiry, gameDate);
}

function formatRuleBrief(rule: ScoutQueryRule): string {
  if (rule.field === "attr") {
    const opt = rule.attrKey ? getScoutAttrOption(rule.attrKey) : undefined;
    const hiddenLabel =
      HIDDEN_ATTR_LABELS_VI[normalizeHiddenAttrKey(rule.attrKey)];
    const attrLabel = opt?.label ?? hiddenLabel ?? rule.attrKey ?? "Chỉ số";
    const opStr = OP_SHORT_LABEL.get(rule.op) ?? rule.op;
    return `${attrLabel} ${opStr} ${rule.value}`;
  }
  const meta = getFieldMeta(rule.field);
  const opStr = OP_SHORT_LABEL.get(rule.op) ?? rule.op;
  if (rule.op === "is_true" || rule.op === "is_false") {
    return `${meta.label} ${opStr}`;
  }
  return `${meta.label} ${opStr} ${rule.value}`;
}

/**
 * Reports Genie-Scout-only criteria inside a saved UnifiedScoutFilters snapshot
 * that in-game Shortlist records do not carry (so UI can inform the user instead
 * of silently ignoring or wiping results).
 */
export function getShortlistUnsupportedFilterLabels(
  rawFilters?: UnifiedScoutFilters | null
): string[] {
  if (!rawFilters) return [];
  const f = normalizeUnifiedFilters(rawFilters);
  const labels: string[] = [];
  if (f.attrRules.length > 0) {
    labels.push(`Chỉ số RAM (${f.attrRules.length})`);
  }
  if (f.language) {
    labels.push(`Ngôn ngữ (${f.language})`);
  }
  const hasHidden =
    parseOptionalBound(f.minConsistency, 1, 20) !== undefined ||
    parseOptionalBound(f.minImportantMatches, 1, 20) !== undefined ||
    parseOptionalBound(f.minProfessionalism, 1, 20) !== undefined ||
    parseOptionalBound(f.maxInjuryProneness, 1, 20) !== undefined;
  if (hasHidden) {
    labels.push("Chỉ số ẩn");
  }
  return labels;
}

/**
 * Evaluates a UnifiedScoutFilters snapshot in-memory (e.g. when a user applies
 * a saved Genie Scout filter inside the in-game Shortlist tab).
 */
export function matchesUnifiedBaseFiltersInMemory(
  item: ScanItem,
  rawFilters?: UnifiedScoutFilters | null,
  gameDate?: string
): boolean {
  if (!rawFilters) return true;
  const f = normalizeUnifiedFilters(rawFilters);

  if (f.role === "player" && item.kind !== "player" && !item.isPlayer) {
    return false;
  }
  if (
    f.role === "staff" &&
    item.kind !== "staff" &&
    !(item.isNonPlayer && !item.isPlayer)
  ) {
    return false;
  }
  if (f.role === "gk") {
    const posTokens = parsePositionTokens(item.position ?? "").pitchCodes;
    if (!posTokens.includes("GK")) return false;
  }
  if (f.gender !== "all" && !matchesGenderFilter(item, f.gender)) return false;

  const isNg = isLikelyNewgen(item.uid, item.isNewgen);
  if (f.newgen === "only" && !isNg) return false;
  if (f.newgen === "exclude" && isNg) return false;
  if (f.freeAgent && !item.isUnemployed && (item.clubName ?? "").trim() !== "") {
    return false;
  }

  const age = item.age ?? 0;
  const ca = item.ca ?? 0;
  const effPa = effectivePotential(item.pa ?? 0);
  const minAge = parseOptionalBound(f.minAge, 14, 65);
  const maxAge = parseOptionalBound(f.maxAge, 14, 65);
  if (minAge !== undefined && age < minAge) return false;
  if (maxAge !== undefined && (age <= 0 || age > maxAge)) return false;

  const minCa = parseOptionalBound(f.minCa, 1, 200);
  const maxCa = parseOptionalBound(f.maxCa, 1, 200);
  if (minCa !== undefined && ca < minCa) return false;
  if (maxCa !== undefined && (ca <= 0 || ca > maxCa)) return false;

  const minPa = parseOptionalBound(f.minPa, 1, 200);
  const maxPa = parseOptionalBound(f.maxPa, 1, 200);
  if (minPa !== undefined && effPa < minPa) return false;
  if (maxPa !== undefined && (effPa <= 0 || effPa > maxPa)) return false;

  const minGap = parseOptionalBound(f.minGap, 1, 200);
  if (minGap !== undefined && effPa - ca < minGap) return false;

  if (f.position && !matchesPositionToken(item.position ?? "", f.position)) {
    return false;
  }

  if (f.nationality) {
    const natNorm = normalizeSearch(item.nationality ?? "");
    const natCompact = natNorm.replace(/\s+/g, "");
    const parts = f.nationality
      .split(/[,|]+/)
      .map((s) => normalizeSearch(s))
      .filter(Boolean);
    if (
      parts.length > 0 &&
      !parts.some((p) => {
        const pCompact = p.replace(/\s+/g, "");
        return natNorm.includes(p) || (pCompact.length > 0 && natCompact.includes(pCompact));
      })
    ) {
      return false;
    }
  }

  if (f.club) {
    const clubNorm = normalizeSearch(item.clubName ?? "");
    if (!clubNorm.includes(normalizeSearch(f.club))) return false;
  }

  if (f.injuredOnly && !item.isInjured) return false;

  const maxWage = parseOptionalBound(f.maxWage, 1, 50_000_000);
  if (maxWage !== undefined) {
    const wageVal = parseWageNumeric(item.wage);
    if (wageVal === null || wageVal > maxWage) return false;
  }

  const expMonths = parseOptionalBound(f.contractExpiringMonths, 1, 60);
  if (expMonths !== undefined) {
    const months = estimateInGameContractMonths(item.contractExpiry, gameDate);
    if (months === null || months > expMonths) return false;
  }

  // Enforce hidden/RAM attributes only when the item actually carries those values
  // (in-game Shortlist payloads do not populate RAM hidden/visible attribute maps).
  const minCons = parseOptionalBound(f.minConsistency, 1, 20);
  if (
    minCons !== undefined &&
    typeof item.consistency === "number" &&
    item.consistency < minCons
  ) {
    return false;
  }
  const minImp = parseOptionalBound(f.minImportantMatches, 1, 20);
  if (
    minImp !== undefined &&
    typeof item.importantMatches === "number" &&
    item.importantMatches < minImp
  ) {
    return false;
  }
  const minProf = parseOptionalBound(f.minProfessionalism, 1, 20);
  if (
    minProf !== undefined &&
    typeof item.professionalism === "number" &&
    item.professionalism < minProf
  ) {
    return false;
  }
  const maxInj = parseOptionalBound(f.maxInjuryProneness, 1, 20);
  if (
    maxInj !== undefined &&
    typeof item.injuryProneness === "number" &&
    item.injuryProneness > maxInj
  ) {
    return false;
  }

  if (f.attrRules.length > 0 && item.attrValues) {
    for (const rule of f.attrRules) {
      const val = item.attrValues[rule.attrKey];
      if (typeof val === "number" && Number.isFinite(val) && val < rule.min) {
        return false;
      }
    }
  }

  return true;
}

export function applyPostScanFilters(
  sourceItems: ScanItem[],
  opts: PostScanFilterOptions
): PostScanFilterResult {
  const {
    scanKind,
    filters,
    queryGroup,
    chipFilter,
    personLanguagesMap,
    hasPendingLanguageLookup,
    personLanguagesFailed = false,
    gameDate,
    getEffectiveMetaScore,
  } = opts;

  let current = sourceItems;
  const blockingReasons: BlockingFilterReason[] = [];

  // For non-person (club / competition / national_team), gender toggle also filters loaded rows
  if (
    scanKind !== "person" &&
    scanKind !== "nation" &&
    filters.gender !== "all"
  ) {
    const before = current.length;
    const next = current.filter((it) => matchesGenderFilter(it, filters.gender));
    if (before > 0 && next.length < before) {
      blockingReasons.push({
        id: "post_gender",
        kind: "gender",
        label: filters.gender === "female" ? "Chỉ bóng đá Nữ" : "Chỉ bóng đá Nam",
        detail: `Đang ẩn ${before - next.length} bản ghi khác giới tính`,
        needsRescan: true,
      });
    }
    current = next;
  }

  if (scanKind === "person") {
    const clubNeedle = normalizeSearch((filters.club ?? "").trim());
    if (clubNeedle) {
      const before = current.length;
      const next = current.filter((it) =>
        normalizeSearch(it.clubName ?? "").includes(clubNeedle)
      );
      if (before > 0 && next.length < before) {
        blockingReasons.push({
          id: "post_club",
          kind: "club",
          label: `CLB: "${filters.club.trim()}"`,
          detail: `Ẩn ${before - next.length} hồ sơ không thuộc CLB khớp "${filters.club.trim()}"`,
        });
      }
      current = next;
    }

    if (filters.injuredOnly) {
      const before = current.length;
      const next = current.filter((it) => Boolean(it.isInjured));
      if (before > 0 && next.length < before) {
        blockingReasons.push({
          id: "post_injured",
          kind: "injured",
          label: "Chỉ cầu thủ đang chấn thương",
          detail: `Ẩn ${before - next.length} hồ sơ đang khỏe mạnh`,
        });
      }
      current = next;
    }

    const langNeedle = (filters.language ?? "").trim();
    if (langNeedle) {
      const before = current.length;
      const next = current.filter((it) => {
        const langs = personLanguagesMap[it.refKey] ?? it.languages;
        if (langs === undefined) {
          return hasPendingLanguageLookup;
        }
        return Boolean(findMatchingSpokenLanguage(langs, langNeedle));
      });
      if (before > 0 && next.length < before) {
        blockingReasons.push({
          id: "post_language",
          kind: "language",
          label: `Ngôn ngữ: ${langNeedle}`,
          detail: personLanguagesFailed
            ? "Không thể đọc dữ liệu ngôn ngữ từ FM27 Bridge — hãy kiểm tra phiên bản Bridge hoặc gỡ lọc ngôn ngữ"
            : `Ẩn ${before - next.length} hồ sơ không nói "${langNeedle}" (gợi ý: kết hợp thêm Quốc tịch / CA để thu hẹp nhóm ${sourceItems.length} hồ sơ đã tải)`,
        });
      }
      current = next;
    }

    const activeRules = (queryGroup?.rules ?? []).filter(isScoutRuleActive);
    if (activeRules.length > 0) {
      const before = current.length;
      const hasAttrRule = activeRules.some((r) => r.field === "attr");
      const next = current.filter((it) => {
        const effectiveMeta = getEffectiveMetaScore
          ? getEffectiveMetaScore(it)
          : null;
        const inGameMonths = estimateInGameContractMonths(
          it.contractExpiry,
          gameDate
        );
        return evaluateScoutQueryGroup(
          {
            ...it,
            isNewgen: isLikelyNewgen(it.uid, it.isNewgen),
            metaScore: effectiveMeta ?? undefined,
            contractMonths: inGameMonths ?? undefined,
          },
          queryGroup
        );
      });
      if (before > 0 && next.length < before) {
        const summary = activeRules
          .slice(0, 2)
          .map(formatRuleBrief)
          .join(queryGroup?.logic === "OR" ? " HOẶC " : " & ");
        const suffix =
          activeRules.length > 2 ? ` (+${activeRules.length - 2})` : "";
        blockingReasons.push({
          id: "post_query_group",
          kind: "queryGroup",
          label: `Query Builder: ${summary}${suffix}`,
          detail: hasAttrRule
            ? `Ẩn ${before - next.length} hồ sơ (nếu vừa thêm chỉ số mới, hãy bấm Quét lại toàn save FM27)`
            : `Ẩn ${before - next.length} hồ sơ không khớp điều kiện Query Builder`,
          needsRescan: true,
        });
      }
      current = next;
    }
  }

  if (chipFilter !== "all") {
    const before = current.length;
    let next = current;
    let chipLabel = "";
    if (chipFilter === "player") {
      next = current.filter((i) => i.kind === "player");
      chipLabel = "Chỉ Cầu thủ";
    } else if (chipFilter === "staff") {
      next = current.filter((i) => i.kind === "staff");
      chipLabel = "Chỉ HLV/Nhân sự";
    } else if (chipFilter === "pa160") {
      next = current.filter((i) => effectivePotential(i.pa ?? 0) >= 160);
      chipLabel = "PA 160+";
    } else if (chipFilter === "rep7000") {
      next = current.filter((i) => (i.reputation ?? 0) >= 7000);
      chipLabel = "Rep 7000+";
    }
    if (before > 0 && next.length < before) {
      blockingReasons.push({
        id: "post_chip",
        kind: "chip",
        label: `Tab nhanh: ${chipLabel}`,
        detail: `Ẩn ${before - next.length} bản ghi khác nhóm "${chipLabel}"`,
      });
    }
    current = next;
  }

  return {
    items: current,
    hiddenCount: Math.max(0, sourceItems.length - current.length),
    blockingReasons,
  };
}

// ---------------------------------------------------------------------------
// Active Filter Chips (Transparent 1-Click Dismiss for Every Detail/Post Filter)
// ---------------------------------------------------------------------------

export function buildActiveDetailChips(
  filters: UnifiedScoutFilters,
  queryGroup?: ScoutQueryGroup,
  currencySymbol = "£"
): ActiveFilterChip[] {
  const n = normalizeUnifiedFilters(filters);
  const chips: ActiveFilterChip[] = [];

  if (n.minAge) {
    chips.push({
      id: "minAge",
      label: `Tuổi ≥ ${n.minAge}`,
      category: "detail",
      removePatch: { minAge: "" },
    });
  }
  if (n.maxCa) {
    chips.push({
      id: "maxCa",
      label: `CA ≤ ${n.maxCa}`,
      category: "detail",
      removePatch: { maxCa: "" },
    });
  }
  if (n.maxPa) {
    chips.push({
      id: "maxPa",
      label: `PA ≤ ${n.maxPa}`,
      category: "detail",
      removePatch: { maxPa: "" },
    });
  }
  if (n.minGap) {
    chips.push({
      id: "minGap",
      label: `Gap PA−CA ≥ ${n.minGap}`,
      category: "detail",
      removePatch: { minGap: "" },
    });
  }
  if (n.nationality) {
    chips.push({
      id: "nationality",
      label: `Quốc tịch: ${n.nationality}`,
      category: "detail",
      removePatch: { nationality: "" },
    });
  }
  if (n.contractExpiringMonths) {
    chips.push({
      id: "contractExpiringMonths",
      label: `Hết HĐ ≤ ${n.contractExpiringMonths}t`,
      category: "detail",
      removePatch: { contractExpiringMonths: "" },
    });
  }
  if (n.maxWage) {
    const wageNum = Number(n.maxWage);
    const wageDisplay = Number.isFinite(wageNum)
      ? `${currencySymbol}${wageNum.toLocaleString("en-US")}/t`
      : n.maxWage;
    chips.push({
      id: "maxWage",
      label: `Lương ≤ ${wageDisplay}`,
      category: "detail",
      removePatch: { maxWage: "" },
    });
  }
  if (n.minConsistency) {
    chips.push({
      id: "minConsistency",
      label: `Ổn định ≥ ${n.minConsistency}`,
      category: "detail",
      removePatch: { minConsistency: "" },
    });
  }
  if (n.minImportantMatches) {
    chips.push({
      id: "minImportantMatches",
      label: `Trận lớn ≥ ${n.minImportantMatches}`,
      category: "detail",
      removePatch: { minImportantMatches: "" },
    });
  }
  if (n.minProfessionalism) {
    chips.push({
      id: "minProfessionalism",
      label: `Chuyên nghiệp ≥ ${n.minProfessionalism}`,
      category: "detail",
      removePatch: { minProfessionalism: "" },
    });
  }
  if (n.maxInjuryProneness) {
    chips.push({
      id: "maxInjuryProneness",
      label: `Dễ chấn thương ≤ ${n.maxInjuryProneness}`,
      category: "detail",
      removePatch: { maxInjuryProneness: "" },
    });
  }
  for (const rule of n.attrRules) {
    const opt = getScoutAttrOption(rule.attrKey);
    chips.push({
      id: `attr_${rule.attrKey}`,
      label: `${opt?.label ?? rule.attrKey} ≥ ${rule.min}`,
      category: "detail",
      removeAttrKey: rule.attrKey,
    });
  }
  if (n.language) {
    chips.push({
      id: "language",
      label: `Ngôn ngữ: ${n.language}`,
      category: "post",
      removePatch: { language: "" },
    });
  }
  if (n.club) {
    chips.push({
      id: "club",
      label: `CLB: ${n.club}`,
      category: "post",
      removePatch: { club: "" },
    });
  }
  if (n.injuredOnly) {
    chips.push({
      id: "injuredOnly",
      label: "Đang chấn thương",
      category: "post",
      removePatch: { injuredOnly: false },
    });
  }

  const activeQueryRules = (queryGroup?.rules ?? []).filter(isScoutRuleActive);
  for (const rule of activeQueryRules) {
    chips.push({
      id: `qrule_${rule.id}`,
      label: formatRuleBrief(rule),
      category: "query",
      removeQueryRuleId: rule.id,
    });
  }

  return chips;
}

const PLAYER_ATTR_TO_SCOUT_KEY: Record<string, string> = {
  pace: "AttributePace",
  acceleration: "AttributeAcceleration",
  stamina: "AttributeStamina",
  strength: "AttributeStrength",
  agility: "AttributeAgility",
  jumpingReach: "AttributeJumpingReach",
  finishing: "AttributeFinishing",
  dribbling: "AttributeDribbling",
  passing: "AttributePassing",
  technique: "AttributeTechnique",
  firstTouch: "AttributeFirstTouch",
  tackling: "AttributeTackling",
  marking: "AttributeMarking",
  crossing: "AttributeCrossing",
  longShots: "AttributeLongShots",
  vision: "AttributeVision",
  decisions: "AttributeDecisions",
  determination: "AttributeDetermination",
  workRate: "AttributeWorkRate",
  positioning: "AttributePositioning",
  anticipation: "AttributeAnticipation",
  composure: "AttributeComposure",
  offTheBall: "AttributeMovement",
  reflexes: "AttributeReflexes",
  handling: "AttributeHandling",
  oneOnOnes: "AttributeOneOnOnes",
  aerialReach: "AttributeAerialReach",
};

/**
 * Compiles a 1-click Position/Role Scouting intent from TacticalFitView or SquadPlannerPanel
 * into a clean, server-ready UnifiedScoutFilters object for DatabaseView (Genie Scout).
 */
export function buildPositionScoutFilters(
  intent: Omit<PositionScoutIntent, "id"> | PositionScoutIntent,
  modeOverride?: PositionScoutProfileMode
): UnifiedScoutFilters {
  const mode: PositionScoutProfileMode = modeOverride ?? intent.profileMode ?? "all";
  const validPosSet = new Set<string>(PITCH_POSITION_CODES);
  const cleanPositions: string[] = [];
  for (const raw of intent.positions ?? []) {
    const up = (raw ?? "").trim().toUpperCase();
    if (validPosSet.has(up) && !cleanPositions.includes(up)) {
      cleanPositions.push(up);
    }
  }

  const isGkOnly = cleanPositions.length === 1 && cleanPositions[0] === "GK";
  const filters = cloneUnifiedFilters(EMPTY_UNIFIED_FILTERS);
  filters.role = isGkOnly ? "gk" : "player";
  filters.position = cleanPositions.join(",");

  const refCa =
    typeof intent.referenceCa === "number" &&
    Number.isFinite(intent.referenceCa) &&
    intent.referenceCa > 0
      ? Math.round(intent.referenceCa)
      : 145;

  // Map top FM Role key attributes into RAM-scannable Scout attribute rules
  const mappedAttrKeys: string[] = [];
  for (const rawKey of intent.keyAttrKeys ?? []) {
    const scoutKey =
      PLAYER_ATTR_TO_SCOUT_KEY[rawKey] ?? getScoutAttrOption(rawKey)?.key;
    if (scoutKey && !mappedAttrKeys.includes(scoutKey)) {
      mappedAttrKeys.push(scoutKey);
    }
  }

  if (mode === "starter") {
    const targetCa = Math.max(125, Math.min(160, refCa - 10));
    filters.minCa = String(targetCa);
    const attrMin = targetCa >= 145 ? 13 : 12;
    filters.attrRules = mappedAttrKeys.slice(0, 3).map((attrKey) => ({
      attrKey,
      min: attrMin,
    }));
  } else if (mode === "wonderkid") {
    filters.maxAge = "22";
    filters.minPa = String(Math.max(145, Math.min(165, refCa + 5)));
    filters.attrRules = mappedAttrKeys.slice(0, 2).map((attrKey) => ({
      attrKey,
      min: 11,
    }));
  } else if (mode === "bargain") {
    filters.contractExpiringMonths = "12";
    filters.minCa = String(Math.max(115, Math.min(142, refCa - 22)));
    filters.attrRules = mappedAttrKeys.slice(0, 2).map((attrKey) => ({
      attrKey,
      min: 12,
    }));
  } else {
    // "all": Balanced ready-to-play candidates matching position + top 2 role key attributes
    const baseCa = Math.max(115, Math.min(145, refCa - 25));
    filters.minCa = String(baseCa);
    const attrMin = refCa >= 155 ? 13 : 12;
    filters.attrRules = mappedAttrKeys.slice(0, 2).map((attrKey) => ({
      attrKey,
      min: attrMin,
    }));
  }

  return normalizeUnifiedFilters(filters);
}
