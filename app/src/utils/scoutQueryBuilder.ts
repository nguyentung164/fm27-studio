import type {
  SavedScoutFilter,
  ScanItem,
  ScoutQueryGroup,
  ScoutQueryRule,
  ScoutRuleField,
  ScoutRuleOp,
} from "../types";
import { parseWageNumeric, resolveEffectivePaValue } from "./customAnalytics";
import { normalizeSearch } from "./text";

// ============================================================================
// FM27 Studio v7.2 — Saved Scout Filters & Visual AND/OR Query Builder Engine
// ============================================================================

export type EvaluableScoutItem = ScanItem & {
  metaScore?: number;
  attrs?: Record<string, number>;
  contractMonths?: number;
  club?: string;
};

export interface ScoutRuleFieldMeta {
  field: ScoutRuleField;
  label: string;
  valueType: "number" | "string" | "boolean" | "attr";
  placeholder: string;
}

export interface ScoutRuleOpMeta {
  op: ScoutRuleOp;
  label: string;
  shortLabel: string;
}

export const SCOUT_RULE_FIELD_OPTIONS: readonly ScoutRuleFieldMeta[] = [
  { field: "age", label: "Tuổi", valueType: "number", placeholder: "VD: 21" },
  { field: "ca", label: "Chỉ số (CA)", valueType: "number", placeholder: "VD: 135" },
  { field: "pa", label: "Tiềm năng (PA)", valueType: "number", placeholder: "VD: 160" },
  {
    field: "headroom",
    label: "Dư địa (PA − CA)",
    valueType: "number",
    placeholder: "VD: 25",
  },
  {
    field: "wage",
    label: "Lương tuần",
    valueType: "number",
    placeholder: "VD: 50000",
  },
  {
    field: "metaScore",
    label: "Điểm Meta",
    valueType: "number",
    placeholder: "VD: 75",
  },
  {
    field: "contractMonths",
    label: "Hợp đồng còn (tháng)",
    valueType: "number",
    placeholder: "VD: 12",
  },
  {
    field: "position",
    label: "Vị trí",
    valueType: "string",
    placeholder: "VD: ST, DC, MC...",
  },
  {
    field: "nationality",
    label: "Quốc tịch",
    valueType: "string",
    placeholder: "VD: Brazil, Việt Nam...",
  },
  {
    field: "club",
    label: "Câu lạc bộ",
    valueType: "string",
    placeholder: "VD: Benfica, Ajax...",
  },
  {
    field: "isNewgen",
    label: "Cầu thủ Newgen",
    valueType: "boolean",
    placeholder: "",
  },
  {
    field: "attr",
    label: "Chỉ số cụ thể",
    valueType: "attr",
    placeholder: "1–20",
  },
];

export const SCOUT_RULE_OP_OPTIONS: readonly ScoutRuleOpMeta[] = [
  { op: "gte", label: "Lớn hơn hoặc bằng (≥)", shortLabel: "≥" },
  { op: "lte", label: "Nhỏ hơn hoặc bằng (≤)", shortLabel: "≤" },
  { op: "eq", label: "Bằng (=)", shortLabel: "=" },
  { op: "neq", label: "Khác (≠)", shortLabel: "≠" },
  { op: "contains", label: "Chứa", shortLabel: "chứa" },
  { op: "is_true", label: "Là Đúng (Có)", shortLabel: "= Có" },
  { op: "is_false", label: "Là Sai (Không)", shortLabel: "= Không" },
];

export function getFieldMeta(field: ScoutRuleField): ScoutRuleFieldMeta {
  return (
    SCOUT_RULE_FIELD_OPTIONS.find((f) => f.field === field) ??
    SCOUT_RULE_FIELD_OPTIONS[0]
  );
}

export function getValidOpsForField(field: ScoutRuleField): ScoutRuleOp[] {
  const meta = getFieldMeta(field);
  if (meta.valueType === "boolean") {
    return ["is_true", "is_false"];
  }
  if (meta.valueType === "string") {
    return ["contains", "eq", "neq"];
  }
  return ["gte", "lte", "eq", "neq"];
}

export function getDefaultOpForField(field: ScoutRuleField): ScoutRuleOp {
  const valid = getValidOpsForField(field);
  return valid[0];
}

// ---------------------------------------------------------------------------
// Built-In Saved Scout Filters (5 Curated Presets)
// ---------------------------------------------------------------------------

const BUILT_IN_TS = "2026-01-01T00:00:00.000Z";

export const BUILT_IN_SAVED_FILTERS: SavedScoutFilter[] = [
  {
    id: "builtin_wonderkid_u19_pa160",
    name: "Wonderkid U19 PA≥160",
    description: "Thần đồng dưới 20 tuổi có tiềm năng ngôi sao thế giới (PA ≥ 160)",
    createdAt: BUILT_IN_TS,
    updatedAt: BUILT_IN_TS,
    queryGroup: {
      logic: "AND",
      rules: [
        { id: "wk_age", field: "age", op: "lte", value: "19" },
        { id: "wk_pa", field: "pa", op: "gte", value: "160" },
      ],
    },
  },
  {
    id: "builtin_fast_striker_pace15",
    name: "Tiền đạo tốc độ cao (Pace≥15)",
    description: "Trung phong bứt tốc phản công với chỉ số Tốc độ ≥ 15",
    createdAt: BUILT_IN_TS,
    updatedAt: BUILT_IN_TS,
    queryGroup: {
      logic: "AND",
      rules: [
        { id: "fs_pos", field: "position", op: "contains", value: "ST" },
        {
          id: "fs_pace",
          field: "attr",
          attrKey: "AttributePace",
          op: "gte",
          value: "15",
        },
      ],
    },
  },
  {
    id: "builtin_aerial_cb_jr15",
    name: "Trung vệ không chiến (JR≥15)",
    description: "Trung vệ thống trị bóng bổng với chỉ số Bật nhảy ≥ 15",
    createdAt: BUILT_IN_TS,
    updatedAt: BUILT_IN_TS,
    queryGroup: {
      logic: "AND",
      rules: [
        { id: "cb_pos", field: "position", op: "contains", value: "DC" },
        {
          id: "cb_jr",
          field: "attr",
          attrKey: "AttributeJumpingReach",
          op: "gte",
          value: "15",
        },
      ],
    },
  },
  {
    id: "builtin_expiring_bargain_12m",
    name: "Hàng hời sắp hết HĐ (≤12 thg)",
    description: "Cầu thủ chất lượng còn tối đa 12 tháng hợp đồng, dễ ép giá hoặc ký tự do",
    createdAt: BUILT_IN_TS,
    updatedAt: BUILT_IN_TS,
    queryGroup: {
      logic: "AND",
      rules: [
        { id: "exp_mo", field: "contractMonths", op: "lte", value: "12" },
        { id: "exp_ca", field: "ca", op: "gte", value: "120" },
      ],
    },
  },
  {
    id: "builtin_newgen_headroom25",
    name: "Newgen tiềm năng (+25 PA)",
    description: "Cầu thủ Newgen còn dư địa phát triển lớn (PA − CA ≥ 25)",
    createdAt: BUILT_IN_TS,
    updatedAt: BUILT_IN_TS,
    queryGroup: {
      logic: "AND",
      rules: [
        { id: "ng_flag", field: "isNewgen", op: "is_true", value: "" },
        { id: "ng_gap", field: "headroom", op: "gte", value: "25" },
      ],
    },
  },
];

const BUILT_IN_IDS = new Set(BUILT_IN_SAVED_FILTERS.map((f) => f.id));

export function isBuiltInSavedFilter(id: string): boolean {
  return BUILT_IN_IDS.has(id);
}

// ---------------------------------------------------------------------------
// Empty Rule Factory
// ---------------------------------------------------------------------------

let ruleSeq = 0;

export function createEmptyScoutRule(): ScoutQueryRule {
  ruleSeq += 1;
  return {
    id: `rule_${Date.now()}_${ruleSeq}`,
    field: "pa",
    op: "gte",
    value: "",
  };
}

// ---------------------------------------------------------------------------
// Field Extraction & Rule Evaluation
// ---------------------------------------------------------------------------

function normalizeAttrKey(key: string): string {
  return key
    .toLowerCase()
    .replace(/^attribute/i, "")
    .replace(/[^a-z0-9]/g, "");
}

function readItemAttribute(
  item: EvaluableScoutItem,
  attrKey?: string
): number | null {
  if (!attrKey || !attrKey.trim()) return null;
  const rawKey = attrKey.trim();
  const targetNorm = normalizeAttrKey(rawKey);

  // Check explicit attrs and ScanItem.attrValues
  const maps = [item.attrs, item.attrValues];
  for (const map of maps) {
    if (!map) continue;
    if (typeof map[rawKey] === "number" && Number.isFinite(map[rawKey])) {
      return map[rawKey];
    }
    for (const [k, v] of Object.entries(map)) {
      if (typeof v !== "number" || !Number.isFinite(v)) continue;
      if (normalizeAttrKey(k) === targetNorm) {
        return v;
      }
    }
  }

  // Fallback to hidden attributes directly on ScanItem
  const hiddenMap: Record<string, number | undefined> = {
    consistency: item.consistency,
    importantmatches: item.importantMatches,
    injuryproneness: item.injuryProneness,
    professionalism: item.professionalism,
  };
  const hiddenVal = hiddenMap[targetNorm];
  if (typeof hiddenVal === "number" && Number.isFinite(hiddenVal)) {
    return hiddenVal;
  }

  return null;
}

function estimateContractMonths(item: EvaluableScoutItem): number | null {
  if (
    typeof item.contractMonths === "number" &&
    Number.isFinite(item.contractMonths)
  ) {
    return item.contractMonths;
  }
  if (!item.contractExpiry) return null;
  const parsedMs = Date.parse(item.contractExpiry);
  if (Number.isNaN(parsedMs)) return null;
  const diffMonths = (parsedMs - Date.now()) / (1000 * 60 * 60 * 24 * 30.4375);
  return Math.max(0, Math.round(diffMonths));
}

/**
 * Smart FM position matcher supporting both compact ("DC", "ST", "AMC", "DL")
 * and FM bracket notation ("D (C)", "D (RLC)", "ST (C)", "AM (RL), ST (C)").
 */
function matchesPositionToken(rawPosition: string, rawNeedle: string): boolean {
  const normPos = normalizeSearch(rawPosition);
  const normNeedle = normalizeSearch(rawNeedle);
  if (!normNeedle) return true;
  if (!normPos) return false;
  if (normPos.includes(normNeedle)) return true;

  const upperPos = rawPosition.toUpperCase();
  const upperNeedle = rawNeedle.trim().toUpperCase();

  const POSITION_PATTERNS: Record<string, RegExp> = {
    GK: /\bGK\b|GOALKEEPER|THU MON/,
    DC: /\b(DC|CB)\b|\bD\s*\([^)]*C[^)]*\)/,
    CB: /\b(DC|CB)\b|\bD\s*\([^)]*C[^)]*\)/,
    DL: /\b(DL|LB)\b|\bD\s*\([^)]*L[^)]*\)/,
    LB: /\b(DL|LB)\b|\bD\s*\([^)]*L[^)]*\)/,
    DR: /\b(DR|RB)\b|\bD\s*\([^)]*R[^)]*\)/,
    RB: /\b(DR|RB)\b|\bD\s*\([^)]*R[^)]*\)/,
    WBL: /\bWBL\b|\bWB\s*\([^)]*L[^)]*\)/,
    WBR: /\bWBR\b|\bWB\s*\([^)]*R[^)]*\)/,
    DM: /\b(DM|CDM)\b/,
    CDM: /\b(DM|CDM)\b/,
    MC: /\b(MC|CM)\b|\bM\s*\([^)]*C[^)]*\)/,
    CM: /\b(MC|CM)\b|\bM\s*\([^)]*C[^)]*\)/,
    ML: /\bML\b|\bM\s*\([^)]*L[^)]*\)/,
    MR: /\bMR\b|\bM\s*\([^)]*R[^)]*\)/,
    AMC: /\b(AMC|CAM)\b|\bAM\s*\([^)]*C[^)]*\)/,
    CAM: /\b(AMC|CAM)\b|\bAM\s*\([^)]*C[^)]*\)/,
    AML: /\b(AML|LW)\b|\bAM\s*\([^)]*L[^)]*\)/,
    LW: /\b(AML|LW)\b|\bAM\s*\([^)]*L[^)]*\)/,
    AMR: /\b(AMR|RW)\b|\bAM\s*\([^)]*R[^)]*\)/,
    RW: /\b(AMR|RW)\b|\bAM\s*\([^)]*R[^)]*\)/,
    ST: /\b(ST|CF)\b/,
    CF: /\b(ST|CF)\b/,
  };

  const rx = POSITION_PATTERNS[upperNeedle];
  return rx ? rx.test(upperPos) : false;
}

function parseRuleNumericValue(field: ScoutRuleField, rawVal: string): number | null {
  if (field === "wage") {
    return parseWageNumeric(rawVal);
  }
  const n = Number(rawVal.trim());
  return Number.isFinite(n) ? n : null;
}

function extractNumericField(
  item: EvaluableScoutItem,
  rule: ScoutQueryRule
): number | null {
  switch (rule.field) {
    case "age":
      return typeof item.age === "number" && Number.isFinite(item.age)
        ? item.age
        : null;
    case "ca":
      return typeof item.ca === "number" && Number.isFinite(item.ca)
        ? item.ca
        : null;
    case "pa": {
      if (typeof item.pa !== "number" || !Number.isFinite(item.pa)) return null;
      const targetNum = Number(rule.value.trim());
      if (rule.op === "eq" && Number.isFinite(targetNum) && targetNum < 0) {
        return item.pa;
      }
      return resolveEffectivePaValue(item.pa, item.ca);
    }
    case "headroom": {
      if (
        typeof item.ca !== "number" ||
        !Number.isFinite(item.ca) ||
        typeof item.pa !== "number" ||
        !Number.isFinite(item.pa)
      ) {
        return null;
      }
      const effPa = resolveEffectivePaValue(item.pa, item.ca);
      return effPa !== null ? effPa - item.ca : null;
    }
    case "wage":
      return parseWageNumeric(item.wage);
    case "metaScore":
      return typeof item.metaScore === "number" && Number.isFinite(item.metaScore)
        ? item.metaScore
        : null;
    case "contractMonths":
      return estimateContractMonths(item);
    case "attr":
      return readItemAttribute(item, rule.attrKey);
    default:
      return null;
  }
}

function extractStringField(
  item: EvaluableScoutItem,
  field: ScoutRuleField
): string {
  switch (field) {
    case "position":
      return item.position ?? "";
    case "nationality":
      return item.nationality ?? "";
    case "club":
      return item.clubName ?? item.club ?? "";
    default:
      return "";
  }
}

export function isScoutRuleActive(rule: ScoutQueryRule): boolean {
  if (!rule || !rule.field || !rule.op) return false;
  if (rule.op === "is_true" || rule.op === "is_false") {
    if (rule.field === "attr") return Boolean(rule.attrKey?.trim());
    return true;
  }
  if (rule.field === "attr" && !rule.attrKey?.trim()) return false;
  return typeof rule.value === "string" && rule.value.trim().length > 0;
}

export function evaluateScoutQueryRule(
  item: EvaluableScoutItem,
  rule: ScoutQueryRule
): boolean {
  const { field, op, value } = rule;

  // Boolean operators work across all fields (especially isNewgen)
  if (op === "is_true" || op === "is_false") {
    let boolVal: boolean;
    if (field === "isNewgen") {
      boolVal = Boolean(item.isNewgen);
    } else if (
      field === "position" ||
      field === "nationality" ||
      field === "club"
    ) {
      boolVal = extractStringField(item, field).trim().length > 0;
    } else {
      const numVal = extractNumericField(item, rule);
      boolVal = numVal !== null && numVal > 0;
    }
    return op === "is_true" ? boolVal : !boolVal;
  }

  // Boolean field with eq / neq fallback
  if (field === "isNewgen") {
    const actual = Boolean(item.isNewgen);
    const norm = value.trim().toLowerCase();
    const expected =
      norm === "true" || norm === "1" || norm === "yes" || norm === "co" || norm === "có";
    if (op === "eq") return actual === expected;
    if (op === "neq") return actual !== expected;
    return actual === expected;
  }

  // String fields
  if (field === "position" || field === "nationality" || field === "club") {
    const rawActual = extractStringField(item, field);
    const actualNorm = normalizeSearch(rawActual);
    const expectedNorm = normalizeSearch(value);

    switch (op) {
      case "contains":
        if (field === "position") {
          return matchesPositionToken(rawActual, value);
        }
        return actualNorm.includes(expectedNorm);
      case "eq":
        return actualNorm === expectedNorm;
      case "neq":
        return actualNorm !== expectedNorm;
      default:
        return actualNorm.includes(expectedNorm);
    }
  }

  // Numeric & attribute fields
  const actual = extractNumericField(item, rule);
  const target = parseRuleNumericValue(field, value);
  if (actual === null || target === null) return false;

  switch (op) {
    case "gte":
      return actual >= target;
    case "lte":
      return actual <= target;
    case "eq":
      return actual === target;
    case "neq":
      return actual !== target;
    case "contains":
      return String(actual).includes(value.trim());
    default:
      return false;
  }
}

export function evaluateScoutQueryGroup(
  item: EvaluableScoutItem,
  group?: ScoutQueryGroup
): boolean {
  if (!group || !Array.isArray(group.rules) || group.rules.length === 0) {
    return true;
  }

  const activeRules = group.rules.filter(isScoutRuleActive);
  if (activeRules.length === 0) {
    return true;
  }

  if (group.logic === "OR") {
    return activeRules.some((rule) => evaluateScoutQueryRule(item, rule));
  }
  return activeRules.every((rule) => evaluateScoutQueryRule(item, rule));
}
