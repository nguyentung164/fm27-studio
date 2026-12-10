import type {
  PresetEntry,
  PresetItem,
  RamDirectBatchEdit,
  RamDirectBatchItemResult,
} from "../types";
import {
  RAM_GROUP_PLAYER,
  RAM_PATH_ABILITY,
  RAM_PATH_GK,
  RAM_PATH_HIDDEN,
  RAM_PATH_MENTAL,
  RAM_PATH_PHYSICAL,
  RAM_PATH_POSITION,
  RAM_PATH_SET_PIECE,
  RAM_PATH_TECH,
  TEMPLATE_ATTR_GROUPS,
  TEMPLATE_POSITIONS,
} from "./playerTemplates";
import { normalizeSearch } from "./text";

// ============================================================================
// FM27 Studio — Mass Edit 2.0 Engine
// Relative (+/-/%), Min/Max Clamps, Target Rule Filtering, Preset Parsing &
// Per-Player Dry-Run Preview (inspired by FMRTE 26).
// ============================================================================

export type MassEditOpMode = "set" | "add" | "percent";

export interface MassEditNumericRule {
  fieldKey: string;
  label: string;
  sectionGroup: string;
  path: string;
  name: string;
  op: MassEditOpMode;
  amount: number;
  minClamp: number;
  maxClamp: number;
  /** Original preset/raw string expression if parsed from text (e.g. "+15%", "-3", "18") */
  rawValue?: string;
  /** Optional display group (e.g. "Năng lực", "Kỹ thuật", "Thể lực") */
  group?: string;
  /** Optional English alias for tooltip/display */
  englishAlias?: string;
}

export interface MassEditTargetFilter {
  maxAge?: number;
  minAge?: number;
  minCa?: number;
  maxCa?: number;
  minPa?: number;
  maxPa?: number;
  positionContains?: string;
  newgenOnly?: boolean;
}

export interface MassEditTargetLike {
  refKey: string;
  uid: number;
  name: string;
  age?: number;
  ca?: number;
  pa?: number;
  position?: string;
  isNewgen?: boolean;
  condition?: number;
  sharpness?: number;
  fatigue?: number;
  morale?: number;
  isGoalkeeper?: boolean;
  attrValues?: Record<string, number>;
}

export interface DryRunFieldChange {
  fieldKey: string;
  label: string;
  op: MassEditOpMode;
  amount: number;
  minClamp: number;
  maxClamp: number;
  before: number | null;
  after: number | null;
  delta: number | null;
  clamped: boolean;
  needsRamRead: boolean;
  changed: boolean;
}

export interface DryRunPreviewRow {
  refKey: string;
  uid: number;
  name: string;
  position?: string;
  age?: number;
  caBefore?: number;
  caAfter?: number;
  paBefore?: number;
  paAfter?: number;
  changes: DryRunFieldChange[];
  changedCount: number;
  pendingReadCount: number;
}

export interface MassEditFieldSpec {
  fieldKey: string;
  label: string;
  englishAlias?: string;
  group: string;
  sectionGroup: string;
  path: string;
  name: string;
  minClamp: number;
  maxClamp: number;
  aliases: readonly string[];
  pathHint?: string;
}

export const RAM_PATH_FITNESS = "Chỉ số > Thể lực";
export const RAM_PATH_REPUTATION = "Chỉ số > Chỉ số ẩn > Danh tiếng";

// ----------------------------------------------------------------------------
// 1. Canonical Numeric Field Catalog (Ability, Fitness, Reputation, Attrs, Pos)
// ----------------------------------------------------------------------------

const ABILITY_SPECS: readonly MassEditFieldSpec[] = [
  {
    fieldKey: "ca",
    label: "Năng lực hiện tại (CA)",
    englishAlias: "Current Ability",
    group: "Năng lực",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_ABILITY,
    name: "Năng lực hiện tại",
    minClamp: 1,
    maxClamp: 200,
    aliases: ["ca", "current ability", "current_ability", "nang luc hien tai"],
  },
  {
    fieldKey: "pa",
    label: "Tiềm năng (PA)",
    englishAlias: "Potential Ability",
    group: "Năng lực",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_ABILITY,
    name: "Tiềm năng",
    minClamp: 1,
    maxClamp: 200,
    aliases: ["pa", "potential ability", "potential_ability", "tiem nang"],
  },
];

export const MASS_EDIT_FITNESS_SPECS: readonly MassEditFieldSpec[] = [
  {
    fieldKey: "condition",
    label: "Thể trạng chung",
    englishAlias: "Condition",
    group: "Thể lực",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_FITNESS,
    name: "Thể trạng chung",
    minClamp: 0,
    maxClamp: 10000,
    aliases: [
      "condition",
      "the trang chung",
      "the trang",
      "tinh trang",
      "tinh trang the luc",
    ],
  },
  {
    fieldKey: "sharpness",
    label: "Độ sắc bén",
    englishAlias: "Match Sharpness",
    group: "Thể lực",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_FITNESS,
    name: "Độ sắc bén",
    minClamp: 0,
    maxClamp: 10000,
    aliases: [
      "sharpness",
      "match sharpness",
      "match_sharpness",
      "do sac ben",
      "do ben tran dau",
    ],
  },
  {
    fieldKey: "fatigue",
    label: "Mệt mỏi",
    englishAlias: "Fatigue",
    group: "Thể lực",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_FITNESS,
    name: "Mệt mỏi",
    minClamp: -1000,
    maxClamp: 2000,
    aliases: ["fatigue", "met moi", "do met moi"],
  },
  {
    fieldKey: "morale",
    label: "Tinh thần",
    englishAlias: "Morale",
    group: "Thể lực",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_FITNESS,
    name: "Tinh thần",
    minClamp: 1,
    maxClamp: 20,
    aliases: ["morale", "tinh than"],
    pathHint: "the luc",
  },
];

const REPUTATION_SPECS: readonly MassEditFieldSpec[] = [
  {
    fieldKey: "current_rep",
    label: "Danh tiếng hiện tại",
    englishAlias: "Current Reputation",
    group: "Danh tiếng",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_REPUTATION,
    name: "Danh tiếng hiện tại",
    minClamp: 0,
    maxClamp: 10000,
    aliases: [
      "current reputation",
      "current_rep",
      "reputation",
      "danh tieng hien tai",
      "danh tieng",
    ],
  },
  {
    fieldKey: "home_rep",
    label: "Danh tiếng trong nước",
    englishAlias: "Home Reputation",
    group: "Danh tiếng",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_REPUTATION,
    name: "Danh tiếng trong nước",
    minClamp: 0,
    maxClamp: 10000,
    aliases: ["home reputation", "home_rep", "danh tieng trong nuoc"],
  },
  {
    fieldKey: "world_rep",
    label: "Danh tiếng thế giới",
    englishAlias: "World Reputation",
    group: "Danh tiếng",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_REPUTATION,
    name: "Danh tiếng thế giới",
    minClamp: 0,
    maxClamp: 10000,
    aliases: ["world reputation", "world_rep", "danh tieng the gioi"],
  },
];

const EXTRA_HIDDEN_SPECS: readonly MassEditFieldSpec[] = [
  {
    fieldKey: "adaptability",
    label: "Khả năng thích nghi",
    englishAlias: "Adaptability",
    group: "Chỉ số ẩn",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_HIDDEN,
    name: "Khả năng thích nghi",
    minClamp: 1,
    maxClamp: 20,
    aliases: ["kha nang thich nghi", "thich nghi", "adaptability"],
  },
  {
    fieldKey: "pressure",
    label: "Áp lực",
    englishAlias: "Pressure",
    group: "Chỉ số ẩn",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_HIDDEN,
    name: "Áp lực",
    minClamp: 1,
    maxClamp: 20,
    aliases: ["ap luc", "pressure"],
  },
  {
    fieldKey: "sportsmanship",
    label: "Tinh thần thể thao",
    englishAlias: "Sportsmanship",
    group: "Chỉ số ẩn",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_HIDDEN,
    name: "Tinh thần thể thao",
    minClamp: 1,
    maxClamp: 20,
    aliases: ["tinh than the thao", "sportsmanship"],
  },
  {
    fieldKey: "temperament",
    label: "Khí chất",
    englishAlias: "Temperament",
    group: "Chỉ số ẩn",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_HIDDEN,
    name: "Khí chất",
    minClamp: 1,
    maxClamp: 20,
    aliases: [
      "khi chat",
      "binh tinh cam xuc",
      "tinh khi",
      "diem tinh",
      "temperament",
    ],
  },
  {
    fieldKey: "controversy",
    label: "Gây tranh cãi",
    englishAlias: "Controversy",
    group: "Chỉ số ẩn",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_HIDDEN,
    name: "Gây tranh cãi",
    minClamp: 1,
    maxClamp: 20,
    aliases: ["gay tranh cai", "tranh cai", "controversy"],
  },
  {
    fieldKey: "dirtiness",
    label: "Độ chơi bẩn",
    englishAlias: "Dirtiness",
    group: "Chỉ số ẩn",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_HIDDEN,
    name: "Độ chơi bẩn",
    minClamp: 1,
    maxClamp: 20,
    aliases: ["do choi ban", "choi ban", "dirtiness"],
  },
  {
    fieldKey: "versatility",
    label: "Đa năng",
    englishAlias: "Versatility",
    group: "Chỉ số ẩn",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_HIDDEN,
    name: "Đa năng",
    minClamp: 1,
    maxClamp: 20,
    aliases: ["da nang", "versatility"],
  },
];

const FOOT_SPECS: readonly MassEditFieldSpec[] = [
  {
    fieldKey: "left_foot",
    label: "Chân trái",
    englishAlias: "Left Foot",
    group: "Vị trí",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_POSITION,
    name: "Chân trái",
    minClamp: 1,
    maxClamp: 20,
    aliases: ["chan trai", "left foot", "left_foot"],
  },
  {
    fieldKey: "right_foot",
    label: "Chân phải",
    englishAlias: "Right Foot",
    group: "Vị trí",
    sectionGroup: RAM_GROUP_PLAYER,
    path: RAM_PATH_POSITION,
    name: "Chân phải",
    minClamp: 1,
    maxClamp: 20,
    aliases: ["chan phai", "right foot", "right_foot"],
  },
];

const GROUP_DISPLAY_LABEL: Record<string, string> = {
  technical: "Kỹ thuật",
  goalkeeping: "Thủ môn",
  mental: "Tinh thần",
  physical: "Thể chất",
  hidden: "Chỉ số ẩn",
};

const TEMPLATE_ATTR_FIELD_SPECS: readonly MassEditFieldSpec[] = [
  ...TEMPLATE_ATTR_GROUPS.technical,
  ...TEMPLATE_ATTR_GROUPS.mental,
  ...TEMPLATE_ATTR_GROUPS.physical,
  ...TEMPLATE_ATTR_GROUPS.hidden,
  ...TEMPLATE_ATTR_GROUPS.goalkeeping,
].map((spec) => ({
  fieldKey:
    spec.group === "goalkeeping" &&
    (spec.key === "first_touch" || spec.key === "passing")
      ? `gk_${spec.key}`
      : spec.key,
  label: spec.labelVi,
  englishAlias: spec.labelEn,
  group: GROUP_DISPLAY_LABEL[spec.group] ?? "Chỉ số",
  sectionGroup: spec.sectionGroup,
  path: spec.ramPath,
  name: spec.ramName,
  minClamp: 1,
  maxClamp: 20,
  aliases: [
    spec.key,
    normalizeSearch(spec.labelVi),
    normalizeSearch(spec.labelEn),
    normalizeSearch(spec.ramName),
    ...spec.aliases.map((a) => normalizeSearch(a)),
  ],
  pathHint: spec.group === "goalkeeping" ? "thu mon" : undefined,
}));

const POSITION_FIELD_SPECS: readonly MassEditFieldSpec[] =
  TEMPLATE_POSITIONS.map((pos) => ({
    fieldKey: pos.ramKey,
    label: pos.labelVi,
    englishAlias: pos.labelEn,
    group: "Vị trí",
    sectionGroup: pos.sectionGroup,
    path: pos.ramPath,
    name: pos.ramName,
    minClamp: 1,
    maxClamp: 20,
    aliases: [
      pos.ramKey,
      normalizeSearch(pos.code),
      normalizeSearch(pos.labelVi),
      normalizeSearch(pos.labelEn),
      ...pos.aliases.map((a) => normalizeSearch(a)),
    ],
    pathHint: "vi tri",
  }));

export const MASS_EDIT_FIELD_CATALOG: readonly MassEditFieldSpec[] = [
  ...ABILITY_SPECS,
  ...MASS_EDIT_FITNESS_SPECS,
  ...REPUTATION_SPECS,
  ...TEMPLATE_ATTR_FIELD_SPECS,
  ...EXTRA_HIDDEN_SPECS,
  ...FOOT_SPECS,
  ...POSITION_FIELD_SPECS,
];

const FIELD_SPEC_BY_KEY = new Map<string, MassEditFieldSpec>();
const FIELD_SPECS_BY_ALIAS = new Map<string, MassEditFieldSpec[]>();

for (const spec of MASS_EDIT_FIELD_CATALOG) {
  if (!FIELD_SPEC_BY_KEY.has(spec.fieldKey)) {
    FIELD_SPEC_BY_KEY.set(spec.fieldKey, spec);
  }
  const seenAliases = new Set<string>();
  for (const rawAlias of spec.aliases) {
    const alias = normalizeSearch(rawAlias);
    if (!alias || seenAliases.has(alias)) continue;
    seenAliases.add(alias);
    const list = FIELD_SPECS_BY_ALIAS.get(alias);
    if (list) {
      list.push(spec);
    } else {
      FIELD_SPECS_BY_ALIAS.set(alias, [spec]);
    }
  }
}

export function getMassEditFieldSpec(
  fieldKey: string,
  preferGoalkeeper = false
): MassEditFieldSpec | null {
  const key = (fieldKey ?? "").trim();
  if (!key) return null;
  if (preferGoalkeeper && (key === "first_touch" || key === "passing")) {
    return FIELD_SPEC_BY_KEY.get(`gk_${key}`) ?? FIELD_SPEC_BY_KEY.get(key) ?? null;
  }
  return FIELD_SPEC_BY_KEY.get(key) ?? null;
}

// ----------------------------------------------------------------------------
// 2. Core Math: Clamp & Value Computation (Set / Add / Percent)
// ----------------------------------------------------------------------------

export function clampMassEditValue(
  value: number,
  minClamp: number,
  maxClamp: number
): number {
  const low = Number.isFinite(minClamp) ? minClamp : -Infinity;
  const high = Number.isFinite(maxClamp) ? maxClamp : Infinity;
  const lo = low <= high ? low : high;
  const hi = low <= high ? high : low;
  if (!Number.isFinite(value)) return Number.isFinite(lo) ? lo : 0;
  return Math.min(hi, Math.max(lo, value));
}

export function computeMassEditNextValue(
  currentVal: number,
  op: MassEditOpMode,
  amount: number,
  minClamp: number,
  maxClamp: number
): number {
  const safeCurrent = Number.isFinite(currentVal) ? currentVal : 0;
  const safeAmount = Number.isFinite(amount) ? amount : 0;

  let nextVal: number;
  if (op === "set") {
    nextVal = Math.round(safeAmount);
  } else if (op === "add") {
    nextVal = Math.round(safeCurrent + safeAmount);
  } else {
    nextVal = Math.round(safeCurrent * (1 + safeAmount / 100));
  }

  return clampMassEditValue(nextVal, minClamp, maxClamp);
}

export function formatMassRuleOperation(
  rule: Pick<MassEditNumericRule, "op" | "amount">
): string {
  const amt = Number.isFinite(rule.amount) ? rule.amount : 0;
  if (rule.op === "set") {
    return `= ${amt}`;
  }
  const sign = amt >= 0 ? "+" : "";
  if (rule.op === "percent") {
    return `${sign}${amt}%`;
  }
  return `${sign}${amt}`;
}

// ----------------------------------------------------------------------------
// 3. Target Rule Filtering (Age, CA, PA, Position, Newgen)
// ----------------------------------------------------------------------------

export function hasActiveMassEditFilter(filter: MassEditTargetFilter): boolean {
  if (!filter) return false;
  return (
    (typeof filter.minAge === "number" && Number.isFinite(filter.minAge)) ||
    (typeof filter.maxAge === "number" && Number.isFinite(filter.maxAge)) ||
    (typeof filter.minCa === "number" && Number.isFinite(filter.minCa)) ||
    (typeof filter.maxCa === "number" && Number.isFinite(filter.maxCa)) ||
    (typeof filter.minPa === "number" && Number.isFinite(filter.minPa)) ||
    (typeof filter.maxPa === "number" && Number.isFinite(filter.maxPa)) ||
    (typeof filter.positionContains === "string" &&
      filter.positionContains.trim().length > 0) ||
    filter.newgenOnly === true
  );
}

export function filterMassEditTargets<
  T extends {
    age?: number;
    ca?: number;
    pa?: number;
    position?: string;
    isNewgen?: boolean;
  }
>(targets: T[], filter: MassEditTargetFilter): T[] {
  if (!Array.isArray(targets) || targets.length === 0) return [];
  if (!filter || !hasActiveMassEditFilter(filter)) return [...targets];

  const posTerms =
    typeof filter.positionContains === "string" &&
    filter.positionContains.trim().length > 0
      ? filter.positionContains
          .split(/[,|/;]+/)
          .map((s) => normalizeSearch(s))
          .filter(Boolean)
      : [];

  return targets.filter((t) => {
    if (!t) return false;

    if (typeof filter.minAge === "number" && Number.isFinite(filter.minAge)) {
      if (
        typeof t.age !== "number" ||
        !Number.isFinite(t.age) ||
        t.age < filter.minAge
      ) {
        return false;
      }
    }

    if (typeof filter.maxAge === "number" && Number.isFinite(filter.maxAge)) {
      if (
        typeof t.age !== "number" ||
        !Number.isFinite(t.age) ||
        t.age > filter.maxAge
      ) {
        return false;
      }
    }

    if (typeof filter.minCa === "number" && Number.isFinite(filter.minCa)) {
      if (
        typeof t.ca !== "number" ||
        !Number.isFinite(t.ca) ||
        t.ca < filter.minCa
      ) {
        return false;
      }
    }

    if (typeof filter.maxCa === "number" && Number.isFinite(filter.maxCa)) {
      if (
        typeof t.ca !== "number" ||
        !Number.isFinite(t.ca) ||
        t.ca > filter.maxCa
      ) {
        return false;
      }
    }

    if (typeof filter.minPa === "number" && Number.isFinite(filter.minPa)) {
      if (
        typeof t.pa !== "number" ||
        !Number.isFinite(t.pa) ||
        t.pa < filter.minPa
      ) {
        return false;
      }
    }

    if (typeof filter.maxPa === "number" && Number.isFinite(filter.maxPa)) {
      if (
        typeof t.pa !== "number" ||
        !Number.isFinite(t.pa) ||
        t.pa > filter.maxPa
      ) {
        return false;
      }
    }

    if (posTerms.length > 0) {
      const normPos = normalizeSearch(t.position ?? "");
      if (!normPos) return false;
      const matchesAny = posTerms.some((term) => normPos.includes(term));
      if (!matchesAny) return false;
    }

    if (filter.newgenOnly === true && t.isNewgen !== true) {
      return false;
    }

    return true;
  });
}

// ----------------------------------------------------------------------------
// 4. Preset Entry → MassEditNumericRule Parser (Absolute / Relative / Percent)
// ----------------------------------------------------------------------------

function parseRawRuleValue(
  raw: string,
  treatSignedNegativeAsAbsolute = false
): { op: MassEditOpMode; amount: number } | null {
  const trimmed = String(raw ?? "").trim().replace(/\s+/g, "");
  if (!trimmed) return null;

  // Explicit "=" prefix forces absolute set (e.g. "=-500", "=18")
  if (trimmed.startsWith("=")) {
    const num = Number(trimmed.slice(1).replace(/,/g, ""));
    if (!Number.isFinite(num)) return null;
    return { op: "set", amount: num };
  }

  // Percentage suffix: "+10%", "-15%", "10%"
  if (trimmed.endsWith("%")) {
    const numPart = trimmed.slice(0, -1).replace(/,/g, "");
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(numPart)) return null;
    const num = Number(numPart);
    if (!Number.isFinite(num)) return null;
    return { op: "percent", amount: num };
  }

  // Relative addition/subtraction: "+15", "-5"
  if (/^[+-]\d+(?:\.\d+)?$/.test(trimmed)) {
    const num = Number(trimmed);
    if (!Number.isFinite(num)) return null;
    if (trimmed.startsWith("-") && treatSignedNegativeAsAbsolute) {
      return { op: "set", amount: num };
    }
    return { op: "add", amount: num };
  }

  // Absolute numeric literal: "18", "195", "10000"
  const cleanNum = trimmed.replace(/,/g, "");
  if (!/^\d+(?:\.\d+)?$/.test(cleanNum)) return null;
  const num = Number(cleanNum);
  if (!Number.isFinite(num)) return null;
  return { op: "set", amount: num };
}

function resolveCatalogSpecForPresetEntry(
  entry: PresetEntry
): MassEditFieldSpec | null {
  const normName = normalizeSearch(entry.name ?? "");
  const normPath = normalizeSearch(entry.path ?? "");
  if (!normName) return null;

  const candidates = FIELD_SPECS_BY_ALIAS.get(normName);
  if (!candidates || candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];

  // Path-guided disambiguation (e.g. GK vs Outfield Passing/First Touch, Fitness vs Coaching)
  if (normPath) {
    if (/(thu mon|goalkeep|\bgk\b)/i.test(normPath)) {
      const gkHit = candidates.find((c) => c.path === RAM_PATH_GK);
      if (gkHit) return gkHit;
    }
    if (/(vi tri|position)/i.test(normPath)) {
      const posHit = candidates.find((c) => c.path === RAM_PATH_POSITION);
      if (posHit) return posHit;
    }
    if (/(the chat|physical)/i.test(normPath)) {
      const physHit = candidates.find((c) => c.path === RAM_PATH_PHYSICAL);
      if (physHit) return physHit;
    }
    if (/(the luc|fitness|condition)/i.test(normPath)) {
      const fitHit = candidates.find((c) => c.path === RAM_PATH_FITNESS);
      if (fitHit) return fitHit;
    }
    if (/(ky thuat|technical)/i.test(normPath)) {
      const techHit = candidates.find(
        (c) => c.path === RAM_PATH_TECH || c.path === RAM_PATH_SET_PIECE
      );
      if (techHit) return techHit;
    }
    if (/(tinh than|mental)/i.test(normPath)) {
      const mentalHit = candidates.find((c) => c.path === RAM_PATH_MENTAL);
      if (mentalHit) return mentalHit;
    }
  }

  // Prefer non-GK / non-position primary attribute spec by default
  const preferred =
    candidates.find(
      (c) => c.path !== RAM_PATH_GK && c.path !== RAM_PATH_POSITION
    ) ?? candidates[0];
  return preferred ?? null;
}

function inferFallbackBounds(
  normName: string,
  normPath: string
): { minClamp: number; maxClamp: number } {
  if (
    /(current ability|potential ability|nang luc hien tai|tiem nang|\bca\b|\bpa\b)/i.test(
      normName
    )
  ) {
    return { minClamp: 1, maxClamp: 200 };
  }
  if (/(fatigue|met moi)/i.test(normName)) {
    return { minClamp: -1000, maxClamp: 2000 };
  }
  if (
    /(condition|sharpness|reputation|the trang|sac ben|do ben|danh tieng)/i.test(
      `${normName} ${normPath}`
    )
  ) {
    return { minClamp: 0, maxClamp: 10000 };
  }
  return { minClamp: 1, maxClamp: 20 };
}

export interface ParsePresetEntryOptions {
  /** When true (e.g. built-in FM27 presets like Iron Man), negative fatigue values like "-500" parse as absolute set */
  builtInAbsoluteMode?: boolean;
}

/**
 * Parse a `PresetEntry` (`{ path?, name, value }`) into a strongly typed `MassEditNumericRule`.
 * Supports absolute (`"18"`, `"195"`), relative (`"+15"`, `"-5"`), and percentage (`"+10%"`, `"-15%"`) strings,
 * automatically resolving FM27 RAM path/name metadata and safe bounds (`1..20`, `1..200`, `0..10000`, `-1000..2000`).
 */
export function parsePresetEntryToMassRule(
  entry: PresetEntry,
  options?: ParsePresetEntryOptions
): MassEditNumericRule | null {
  if (!entry || typeof entry.name !== "string") return null;
  const trimmedName = entry.name.trim();
  const rawValue = String(entry.value ?? "").trim();
  if (!trimmedName || !rawValue) return null;

  const normPath = normalizeSearch(entry.path ?? "");
  // Exclude staff-only coaching paths when parsing player mass rules
  if (normPath && /(huan luyen|coaching)/i.test(normPath)) {
    return null;
  }

  const spec = resolveCatalogSpecForPresetEntry(entry);
  const isFatigueBuiltIn =
    Boolean(options?.builtInAbsoluteMode) && spec?.fieldKey === "fatigue";

  const parsed = parseRawRuleValue(rawValue, isFatigueBuiltIn);
  if (!parsed) return null;

  if (spec) {
    return {
      fieldKey: spec.fieldKey,
      label: spec.label,
      sectionGroup: spec.sectionGroup,
      path: spec.path,
      name: spec.name,
      op: parsed.op,
      amount: parsed.amount,
      minClamp: spec.minClamp,
      maxClamp: spec.maxClamp,
      rawValue,
      group: spec.group,
      englishAlias: spec.englishAlias,
    };
  }

  const normName = normalizeSearch(trimmedName);
  const slug = normName.replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  if (!slug) return null;
  const bounds = inferFallbackBounds(normName, normPath);

  return {
    fieldKey: slug,
    label: trimmedName,
    sectionGroup: RAM_GROUP_PLAYER,
    path: entry.path?.trim() || "",
    name: trimmedName,
    op: parsed.op,
    amount: parsed.amount,
    minClamp: bounds.minClamp,
    maxClamp: bounds.maxClamp,
    rawValue,
    group: entry.path?.trim()
      ? entry.path.split(">").pop()?.trim() || "Tùy chỉnh"
      : "Tùy chỉnh",
  };
}

/**
 * Extract deduplicated numeric `MassEditNumericRule[]` from a `PresetItem`
 * (merges bilingual aliases while preserving custom user entries).
 */
export function extractPresetMassRules(
  preset: PresetItem | null | undefined
): MassEditNumericRule[] {
  if (!preset) return [];

  const rawEntries: PresetEntry[] =
    Array.isArray(preset.entries) && preset.entries.length > 0
      ? preset.entries
      : preset.values && typeof preset.values === "object"
      ? Object.entries(preset.values).map(([name, value]) => ({
          name,
          value: String(value ?? ""),
        }))
      : [];

  const rules: MassEditNumericRule[] = [];
  const seenFieldKeys = new Set<string>();

  for (const entry of rawEntries) {
    const rule = parsePresetEntryToMassRule(entry, {
      builtInAbsoluteMode: Boolean(preset.builtIn),
    });
    if (!rule) continue;
    if (seenFieldKeys.has(rule.fieldKey)) continue;
    seenFieldKeys.add(rule.fieldKey);
    rules.push(rule);
  }

  return rules;
}

// ----------------------------------------------------------------------------
// 5. Dry-Run Preview Builder & RAM Batch Read/Write Helpers
// ----------------------------------------------------------------------------

export function getTargetCacheKey(
  target: Pick<MassEditTargetLike, "refKey" | "uid">
): string {
  const ref = (target.refKey ?? "").trim();
  if (ref) return ref;
  return `uid_${Number.isFinite(target.uid) ? Math.trunc(target.uid) : 0}`;
}

export function resolveTargetCurrentValue(
  target: MassEditTargetLike,
  fieldKey: string,
  currentValuesByTarget?: Record<string, Record<string, number>>
): number | null {
  const ref = (target.refKey ?? "").trim();
  const uidStr = String(
    Number.isFinite(target.uid) ? Math.trunc(target.uid) : 0
  );
  const cacheKey = getTargetCacheKey(target);

  const fromMap =
    currentValuesByTarget?.[ref]?.[fieldKey] ??
    currentValuesByTarget?.[cacheKey]?.[fieldKey] ??
    currentValuesByTarget?.[uidStr]?.[fieldKey];
  if (typeof fromMap === "number" && Number.isFinite(fromMap)) {
    return fromMap;
  }

  const fromAttrMap = target.attrValues?.[fieldKey];
  if (typeof fromAttrMap === "number" && Number.isFinite(fromAttrMap)) {
    return fromAttrMap;
  }

  switch (fieldKey) {
    case "ca":
      return typeof target.ca === "number" &&
        Number.isFinite(target.ca) &&
        target.ca > 0
        ? target.ca
        : null;
    case "pa":
      return typeof target.pa === "number" &&
        Number.isFinite(target.pa) &&
        target.pa > 0
        ? target.pa
        : null;
    case "condition":
      return typeof target.condition === "number" &&
        Number.isFinite(target.condition)
        ? target.condition
        : null;
    case "sharpness":
      return typeof target.sharpness === "number" &&
        Number.isFinite(target.sharpness)
        ? target.sharpness
        : null;
    case "fatigue":
      return typeof target.fatigue === "number" &&
        Number.isFinite(target.fatigue)
        ? target.fatigue
        : null;
    case "morale":
      return typeof target.morale === "number" &&
        Number.isFinite(target.morale)
        ? target.morale
        : null;
    default:
      return null;
  }
}

/**
 * Compute per-player Before → After delta preview rows for any combination of
 * numeric rules (CA, PA, Fitness, Attributes) before committing writes.
 */
export function buildDryRunPreviewRows(
  targets: readonly MassEditTargetLike[],
  rules: readonly MassEditNumericRule[],
  currentValuesByTarget?: Record<string, Record<string, number>>
): DryRunPreviewRow[] {
  if (!Array.isArray(targets) || targets.length === 0) return [];
  const activeRules = Array.isArray(rules) ? rules : [];

  return targets.map((target) => {
    const changes: DryRunFieldChange[] = [];
    let changedCount = 0;
    let pendingReadCount = 0;

    const knownCa = resolveTargetCurrentValue(
      target,
      "ca",
      currentValuesByTarget
    );
    const knownPa = resolveTargetCurrentValue(
      target,
      "pa",
      currentValuesByTarget
    );
    let caBefore: number | undefined = knownCa ?? undefined;
    let caAfter: number | undefined = knownCa ?? undefined;
    let paBefore: number | undefined = knownPa ?? undefined;
    let paAfter: number | undefined = knownPa ?? undefined;

    for (const rule of activeRules) {
      const before = resolveTargetCurrentValue(
        target,
        rule.fieldKey,
        currentValuesByTarget
      );

      let after: number | null = null;
      let delta: number | null = null;
      let clamped = false;
      let needsRamRead = false;
      let changed = false;

      if (rule.op === "set") {
        after = computeMassEditNextValue(
          before ?? 0,
          "set",
          rule.amount,
          rule.minClamp,
          rule.maxClamp
        );
        clamped = Math.round(rule.amount) !== after;
        delta = before !== null ? after - before : null;
        changed = before === null ? true : after !== before;
      } else if (before !== null) {
        const unclamped =
          rule.op === "add"
            ? Math.round(before + rule.amount)
            : Math.round(before * (1 + rule.amount / 100));
        after = computeMassEditNextValue(
          before,
          rule.op,
          rule.amount,
          rule.minClamp,
          rule.maxClamp
        );
        clamped = unclamped !== after;
        delta = after - before;
        changed = after !== before;
      } else {
        needsRamRead = true;
        changed = rule.amount !== 0;
        pendingReadCount += 1;
      }

      if (changed) {
        changedCount += 1;
      }

      if (rule.fieldKey === "ca") {
        if (before !== null) caBefore = before;
        if (after !== null) caAfter = after;
      } else if (rule.fieldKey === "pa") {
        if (before !== null) paBefore = before;
        if (after !== null) paAfter = after;
      }

      changes.push({
        fieldKey: rule.fieldKey,
        label: rule.label,
        op: rule.op,
        amount: rule.amount,
        minClamp: rule.minClamp,
        maxClamp: rule.maxClamp,
        before,
        after,
        delta,
        clamped,
        needsRamRead,
        changed,
      });
    }

    return {
      refKey: target.refKey,
      uid: target.uid,
      name: target.name,
      position: target.position,
      age: target.age,
      caBefore,
      caAfter,
      paBefore,
      paAfter,
      changes,
      changedCount,
      pendingReadCount,
    };
  });
}

const READ_KEY_SEP = "::mass_read::";

/**
 * Build `RamDirectBatchEdit[]` (`mode: "read"`) requests to fetch current RAM values
 * for targets & rules before executing relative (`add`/`percent`) writes or dry-run preview.
 */
export function buildMassEditRamReadRequests(
  targets: readonly MassEditTargetLike[],
  rules: readonly MassEditNumericRule[],
  existingValuesByTarget?: Record<string, Record<string, number>>,
  options?: { onlyRelative?: boolean; forceAll?: boolean }
): RamDirectBatchEdit[] {
  if (!Array.isArray(targets) || targets.length === 0) return [];
  if (!Array.isArray(rules) || rules.length === 0) return [];

  const onlyRelative = options?.onlyRelative ?? false;
  const forceAll = options?.forceAll ?? false;
  const requests: RamDirectBatchEdit[] = [];

  for (const target of targets) {
    if (!target) continue;
    const uid = Number.isFinite(target.uid) ? Math.trunc(target.uid) : 0;
    const refKey = (target.refKey ?? "").trim();
    if (uid <= 0 && !refKey) continue;
    const cacheKey = getTargetCacheKey(target);

    for (const rule of rules) {
      if (onlyRelative && rule.op === "set") continue;
      if (!forceAll) {
        const known = resolveTargetCurrentValue(
          target,
          rule.fieldKey,
          existingValuesByTarget
        );
        if (known !== null) continue;
      }

      requests.push({
        key: `${cacheKey}${READ_KEY_SEP}${rule.fieldKey}`,
        refKey,
        uid,
        sectionGroup: rule.sectionGroup,
        path: rule.path,
        name: rule.name,
        value: "",
        mode: "read",
      });
    }
  }

  return requests;
}

/**
 * Parse `RamDirectBatchItemResult[]` returned by `bridgeApi.ramDirectBatch` (`mode: "read"`)
 * into a nested `Record<targetCacheKey, Record<fieldKey, number>>` lookup map.
 */
export function parseMassEditRamReadResults(
  results: readonly RamDirectBatchItemResult[],
  baseValues?: Record<string, Record<string, number>>
): Record<string, Record<string, number>> {
  const merged: Record<string, Record<string, number>> = {};
  if (baseValues) {
    for (const [tKey, fieldMap] of Object.entries(baseValues)) {
      merged[tKey] = { ...fieldMap };
    }
  }

  if (!Array.isArray(results)) return merged;

  for (const item of results) {
    if (!item || !item.ok || typeof item.key !== "string") continue;
    const sepIdx = item.key.indexOf(READ_KEY_SEP);
    if (sepIdx <= 0) continue;
    const targetKey = item.key.slice(0, sepIdx);
    const fieldKey = item.key.slice(sepIdx + READ_KEY_SEP.length);
    if (!targetKey || !fieldKey) continue;

    const rawVal = String(item.value ?? "").trim();
    if (!rawVal) continue;
    const parsed = Number(rawVal);
    if (!Number.isFinite(parsed)) continue;

    if (!merged[targetKey]) {
      merged[targetKey] = {};
    }
    merged[targetKey][fieldKey] = parsed;
  }

  return merged;
}

/**
 * Build final per-player clamped `RamDirectBatchEdit[]` (`mode: "set"`) from `MassEditNumericRule[]`.
 * For relative (`"add"` / `"percent"`) rules, computes exact values per target using
 * `currentValuesByTarget` or known target fields and clamps to `[rule.minClamp, rule.maxClamp]`.
 */
export function buildRamEditsFromMassRules(
  targets: readonly MassEditTargetLike[],
  rules: readonly MassEditNumericRule[],
  currentValuesByTarget?: Record<string, Record<string, number>>
): { edits: RamDirectBatchEdit[]; skippedMissingCurrent: number } {
  const edits: RamDirectBatchEdit[] = [];
  let skippedMissingCurrent = 0;

  if (!Array.isArray(targets) || targets.length === 0) {
    return { edits, skippedMissingCurrent };
  }
  if (!Array.isArray(rules) || rules.length === 0) {
    return { edits, skippedMissingCurrent };
  }

  for (const target of targets) {
    if (!target) continue;
    const uid = Number.isFinite(target.uid) ? Math.trunc(target.uid) : 0;
    const refKey = (target.refKey ?? "").trim();
    if (uid <= 0 && !refKey) continue;
    const prefix = getTargetCacheKey(target);

    for (const rule of rules) {
      let targetVal: number;
      if (rule.op === "set") {
        targetVal = computeMassEditNextValue(
          0,
          "set",
          rule.amount,
          rule.minClamp,
          rule.maxClamp
        );
      } else {
        const currentVal = resolveTargetCurrentValue(
          target,
          rule.fieldKey,
          currentValuesByTarget
        );
        if (currentVal === null) {
          skippedMissingCurrent += 1;
          continue;
        }
        targetVal = computeMassEditNextValue(
          currentVal,
          rule.op,
          rule.amount,
          rule.minClamp,
          rule.maxClamp
        );
      }

      edits.push({
        key: `${prefix}::mass_${rule.fieldKey}`,
        refKey,
        uid,
        sectionGroup: rule.sectionGroup,
        path: rule.path,
        name: rule.name,
        value: String(targetVal),
        mode: "set",
      });
    }
  }

  return { edits, skippedMissingCurrent };
}
