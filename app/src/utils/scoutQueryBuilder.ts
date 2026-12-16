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
    placeholder: "VD: 50000 hoặc 50k",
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

/**
 * Parse FM27 contract/game date strings safely across ISO (`2027-06-30`),
 * FM `EndDateShortText` (`30/6/2027`, `30/06/2027`, `30.06.2027`, US `6/30/2027`),
 * and long English date strings (`30 Jun 2027`).
 */
export function parseFmDateMs(raw?: string | null): number | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;

  // ISO YYYY-MM-DD or YYYY/MM/DD
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const t = Date.UTC(year, month - 1, day);
      return Number.isFinite(t) ? t : null;
    }
  }

  // FM27 EndDateShortText: DD/MM/YYYY, D/M/YYYY, DD.MM.YYYY, DD-MM-YYYY
  // (also tolerates US MM/DD/YYYY when second component > 12)
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})/);
  if (dmy) {
    let day = Number(dmy[1]);
    let month = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (month > 12 && day >= 1 && day <= 12) {
      const tmp = day;
      day = month;
      month = tmp;
    }
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      const t = Date.UTC(year, month - 1, day);
      return Number.isFinite(t) ? t : null;
    }
  }

  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? parsed : null;
}

export function estimateFmContractMonths(
  contractExpiry?: string,
  gameDate?: string
): number | null {
  const expiryMs = parseFmDateMs(contractExpiry);
  if (expiryMs === null) return null;
  const gameMs = parseFmDateMs(gameDate);
  const baseMs = gameMs !== null ? gameMs : Date.now();
  const diffMonths = (expiryMs - baseMs) / (1000 * 60 * 60 * 24 * 30.4375);
  return Math.max(0, Math.round(diffMonths));
}

function estimateContractMonths(item: EvaluableScoutItem): number | null {
  if (
    typeof item.contractMonths === "number" &&
    Number.isFinite(item.contractMonths)
  ) {
    return item.contractMonths;
  }
  return estimateFmContractMonths(item.contractExpiry);
}

function normalizePositionRawText(raw: string): string {
  if (!raw || !raw.trim()) return "";
  let text = normalizeSearch(raw).toUpperCase();
  text = text
    .replace(/THU MON/g, "GK")
    .replace(/HAU VE CANH/g, "WB")
    .replace(/HAU VE/g, "D")
    .replace(/TIEN VE PHONG NGU/g, "DM")
    .replace(/TIEN VE TAN CONG/g, "AM")
    .replace(/TIEN VE/g, "M")
    .replace(/TIEN DAO/g, "ST");
  return text;
}

function splitPositionClauses(text: string): string[] {
  const clauses: string[] = [];
  if (!text) return clauses;

  let depth = 0;
  let start = 0;
  const trimClause = (s: string) => s.replace(/^[\s,;|/]+|[\s,;|/]+$/g, "");

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "(") {
      depth += 1;
    } else if (ch === ")" && depth > 0) {
      depth -= 1;
      if (depth === 0) {
        const seg = trimClause(text.slice(start, i + 1));
        if (seg) clauses.push(seg);
        start = i + 1;
      }
    } else if (depth === 0 && (ch === "," || ch === ";" || ch === "|")) {
      const seg = trimClause(text.slice(start, i));
      if (seg) clauses.push(seg);
      start = i + 1;
    }
  }

  if (start < text.length) {
    const tail = trimClause(text.slice(start));
    if (tail) clauses.push(tail);
  }
  return clauses;
}

function normalizePositionSides(rawSides: string): string {
  let hasL = false;
  let hasR = false;
  let hasC = false;
  for (const ch of rawSides) {
    if (ch === "L" || ch === "T") hasL = true;
    else if (ch === "R" || ch === "P") hasR = true;
    else if (ch === "C" || ch === "G") hasC = true;
  }
  return `${hasL ? "L" : ""}${hasR ? "R" : ""}${hasC ? "C" : ""}`;
}

/**
 * Canonical FM position token extractor aligned 1:1 with C# `SimilarityHelper.ExtractPositionTokens`.
 * Supports compact codes (`DC, CDM, LW, LIB`), FM composite bracket strings
 * (`D/WB (L)`, `D/WB (RLC)`, `M/AM (C)`, `AM (RL) / ST (C)`, `D (C) / DM`),
 * and Vietnamese FM27 localization (`TM`, `HV (G)`, `HVC (T)`, `TVPN`, `TVTC (TP)`, `TĐ (G)`).
 */
export function extractCanonicalPositionTokens(raw: string): Set<string> {
  const tokens = new Set<string>();
  const normalized = normalizePositionRawText(raw);
  if (!normalized) return tokens;

  const clauses = splitPositionClauses(normalized);
  for (const clause of clauses) {
    const openIdx = clause.indexOf("(");
    const closeIdx = openIdx >= 0 ? clause.indexOf(")", openIdx + 1) : -1;

    let basePart = clause;
    let sides = "";
    if (openIdx >= 0 && closeIdx > openIdx) {
      sides = normalizePositionSides(clause.slice(openIdx + 1, closeIdx));
      basePart = clause.slice(0, openIdx).trim();
    }

    const roles = basePart
      .split(/[/\s]+/)
      .map((t) => t.replace(/[()]/g, "").trim())
      .filter(Boolean);

    for (let role of roles) {
      if (role === "GK" || role === "TM" || role === "GOALKEEPER") {
        tokens.add("GK");
        continue;
      }
      if (
        role === "SW" ||
        role === "LIB" ||
        role === "LIBERO" ||
        role === "SWEEPER"
      ) {
        tokens.add("SW");
        continue;
      }
      if (
        role === "ST" ||
        role === "STC" ||
        role === "SC" ||
        role === "FC" ||
        role === "CF" ||
        role === "FW" ||
        role === "F" ||
        role === "TD" ||
        role === "STRIKER"
      ) {
        tokens.add("ST");
        continue;
      }
      if (
        role === "DM" ||
        role === "DMC" ||
        role === "CDM" ||
        role === "TVPN"
      ) {
        tokens.add("DM");
        continue;
      }
      if (role === "DC" || role === "CB") {
        tokens.add("DC");
        continue;
      }
      if (role === "DL" || role === "LB") {
        tokens.add("DL");
        continue;
      }
      if (role === "DR" || role === "RB") {
        tokens.add("DR");
        continue;
      }
      if (role === "WBL" || role === "LWB") {
        tokens.add("WBL");
        continue;
      }
      if (role === "WBR" || role === "RWB") {
        tokens.add("WBR");
        continue;
      }
      if (role === "MC" || role === "CM") {
        tokens.add("MC");
        continue;
      }
      if (role === "ML" || role === "LM") {
        tokens.add("ML");
        continue;
      }
      if (role === "MR" || role === "RM") {
        tokens.add("MR");
        continue;
      }
      if (role === "AMC" || role === "CAM") {
        tokens.add("AMC");
        continue;
      }
      if (role === "AML" || role === "LW") {
        tokens.add("AML");
        continue;
      }
      if (role === "AMR" || role === "RW") {
        tokens.add("AMR");
        continue;
      }

      if (role === "HV") role = "D";
      else if (role === "HVC") role = "WB";
      else if (role === "TV") role = "M";
      else if (role === "TVTC") role = "AM";

      if (role === "D" || role === "WB" || role === "M" || role === "AM") {
        if (sides.length > 0) {
          let addedAny = false;
          for (const side of sides) {
            if (role === "WB" && side === "C") continue;
            if (side === "L" || side === "R" || side === "C") {
              tokens.add(`${role}${side}`);
              addedAny = true;
            }
          }
          if (!addedAny) {
            tokens.add(role);
          }
        } else {
          tokens.add(role);
        }
        continue;
      }

      if (/^[RLCGTP]+$/.test(role) && openIdx === 0) continue;
      tokens.add(role);
    }
  }

  return tokens;
}

function tokenMatchesBidirectional(haveSet: Set<string>, wantTok: string): boolean {
  if (haveSet.has(wantTok)) return true;
  if (wantTok === "D") return haveSet.has("DL") || haveSet.has("DC") || haveSet.has("DR");
  if (wantTok === "WB") return haveSet.has("WBL") || haveSet.has("WBR");
  if (wantTok === "M") return haveSet.has("ML") || haveSet.has("MC") || haveSet.has("MR");
  if (wantTok === "AM") return haveSet.has("AML") || haveSet.has("AMC") || haveSet.has("AMR");
  if (wantTok === "DL" || wantTok === "DC" || wantTok === "DR") return haveSet.has("D");
  if (wantTok === "WBL" || wantTok === "WBR") return haveSet.has("WB");
  if (wantTok === "ML" || wantTok === "MC" || wantTok === "MR") return haveSet.has("M");
  if (wantTok === "AML" || wantTok === "AMC" || wantTok === "AMR") return haveSet.has("AM");
  return false;
}

/**
 * Bidirectional structured position matcher (no false positives like `MC` matching `AMC`).
 */
export function matchesPositionToken(rawPosition: string, rawNeedle: string): boolean {
  const want = extractCanonicalPositionTokens(rawNeedle);
  if (want.size === 0) return true;
  const have = extractCanonicalPositionTokens(rawPosition);
  if (have.size === 0) return false;
  for (const tok of want) {
    if (tokenMatchesBidirectional(have, tok)) return true;
  }
  return false;
}

function isTokenCoveredByTargetSet(tok: string, targetSet: Set<string>): boolean {
  if (targetSet.has(tok)) return true;
  if ((tok === "DL" || tok === "DC" || tok === "DR") && targetSet.has("D")) return true;
  if ((tok === "WBL" || tok === "WBR") && targetSet.has("WB")) return true;
  if ((tok === "ML" || tok === "MC" || tok === "MR") && targetSet.has("M")) return true;
  if ((tok === "AML" || tok === "AMC" || tok === "AMR") && targetSet.has("AM")) return true;
  return false;
}

function matchesPositionExact(rawPosition: string, rawNeedle: string): boolean {
  const want = extractCanonicalPositionTokens(rawNeedle);
  if (want.size === 0) return true;
  const have = extractCanonicalPositionTokens(rawPosition);
  if (have.size === 0) return false;
  // Every actual position must fit inside want AND every wanted position must match have
  for (const h of have) {
    if (!isTokenCoveredByTargetSet(h, want)) return false;
  }
  for (const w of want) {
    if (!tokenMatchesBidirectional(have, w)) return false;
  }
  return true;
}

function matchesNationalityToken(
  actualNorm: string,
  normTok: string,
  mode: "contains" | "eq"
): boolean {
  if (!normTok) return false;
  if (mode === "eq") {
    if (actualNorm === normTok) return true;
    const actualCompact = actualNorm.replace(/\s+/g, "");
    const tokCompact = normTok.replace(/\s+/g, "");
    return actualCompact.length > 0 && actualCompact === tokCompact;
  }
  if (actualNorm.includes(normTok)) return true;
  const actualCompact = actualNorm.replace(/\s+/g, "");
  const tokCompact = normTok.replace(/\s+/g, "");
  return tokCompact.length > 0 && actualCompact.includes(tokCompact);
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

  // String fields (supports comma/pipe-separated multi-values like "ST, DC" or "Brazil, Argentina")
  if (field === "position" || field === "nationality" || field === "club") {
    const rawActual = extractStringField(item, field);
    const actualNorm = normalizeSearch(rawActual);
    const rawParts = value
      .split(/[,|]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const parts = rawParts.length > 0 ? rawParts : [value.trim()];

    switch (op) {
      case "contains":
        if (field === "position") {
          return parts.some((tok) => matchesPositionToken(rawActual, tok));
        }
        if (field === "nationality") {
          return parts.some((tok) =>
            matchesNationalityToken(actualNorm, normalizeSearch(tok), "contains")
          );
        }
        return parts.some((tok) => {
          const normTok = normalizeSearch(tok);
          return normTok.length > 0 && actualNorm.includes(normTok);
        });
      case "eq":
        if (field === "position") {
          return (
            matchesPositionExact(rawActual, value) ||
            parts.some((tok) => matchesPositionExact(rawActual, tok))
          );
        }
        if (field === "nationality") {
          return parts.some((tok) =>
            matchesNationalityToken(actualNorm, normalizeSearch(tok), "eq")
          );
        }
        return parts.some((tok) => actualNorm === normalizeSearch(tok));
      case "neq":
        if (field === "position") {
          return parts.every((tok) => !matchesPositionToken(rawActual, tok));
        }
        if (field === "nationality") {
          return parts.every(
            (tok) =>
              !matchesNationalityToken(actualNorm, normalizeSearch(tok), "eq")
          );
        }
        return parts.every((tok) => actualNorm !== normalizeSearch(tok));
      default:
        if (field === "position") {
          return parts.some((tok) => matchesPositionToken(rawActual, tok));
        }
        return parts.some((tok) => actualNorm.includes(normalizeSearch(tok)));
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
