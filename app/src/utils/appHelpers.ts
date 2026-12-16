import type { ChangeConfirmItem } from "../components/ChangeConfirmModal";
import type {
  ActionLogEntry,
  BatchSetFieldsResponse,
  DevSnapshot,
  EditorTableDetail,
  EntityResponse,
  FieldItem,
  FreezeRule,
  NavTab,
  OppositionPlayer,
  PresetItem,
  SimilarPlayerMatch,
  SquadPlayer,
  StatusResponse,
  ThemeAccent,
  VaultRecord,
} from "../types";
import {
  COACHING_CATEGORIES,
  type CoachingCategoryId,
} from "./coachingCalc";
import {
  formatFieldDisplay,
  isRecommendedCaField,
  isWritableGameDate,
  normalizeHexColor,
} from "./fieldMeta";
import {
  cleanPathLabel,
  formatMoney,
  normalizeBoolString,
  normalizeSearch,
} from "./text";

export const ACCENT_THEMES: Array<{
  id: ThemeAccent;
  label: string;
  swatch: string;
}> = [
  { id: "emerald", label: "Pitch Emerald", swatch: "#22d36b" },
  { id: "sapphire", label: "Sapphire Blue", swatch: "#3b93ff" },
  { id: "gold", label: "Champions Gold", swatch: "#f4b731" },
  { id: "crimson", label: "Club Crimson", swatch: "#ff4d57" },
];

export type MassEditMode =
  | { type: "boost_ca_pa"; delta: number }
  | { type: "pa_190" }
  | { type: "ca_to_rca" }
  | { type: "peak_fitness" }
  | { type: "extend_contract"; years: number }
  | { type: "heal_injuries" }
  | { type: "remove_bans" }
  | { type: "club_boost_budget"; amount: number }
  | { type: "preset"; preset: PresetItem };

export type TeamScopeState = {
  scope: "first" | "loaned" | "youth" | "staff";
  teamIndex?: number;
};

export type SquadLineBucket = "GK" | "DEF" | "MID" | "ATT";

export const PRIMARY_REP_RX =
  /^(reputation|danh tieng|current reputation|danh tieng hien tai)$/i;
export const BUDGET_EXCLUDE_RX =
  /\b(remaining|con lai|phan tram|percentage|next season|mua sau)\b/i;
export const INVERSE_FREEZE_FIELD_RX =
  /(fatigue|met moi|injury proneness|kha nang chan thuong|dirtiness|choi ban|controversy|gay tranh cai)/i;

export function getConfirmEntityBadge(ent: EntityResponse): string {
  const kindLabel =
    ent.kind === "club"
      ? "Câu lạc bộ"
      : ent.kind === "competition"
      ? "Giải đấu"
      : ent.kind === "nation"
      ? "Quốc gia"
      : ent.kind === "national_team"
      ? "Đội tuyển QG"
      : ent.isPlayer
      ? "Cầu thủ"
      : "HLV / Nhân sự";
  return ent.uid > 0 ? `${kindLabel} · UID #${ent.uid}` : kindLabel;
}

export function buildFieldChangeConfirmItem(
  field: FieldItem,
  nextValue: string,
  currencySymbol: string,
  idOverride?: string
): ChangeConfirmItem {
  const beforeDisplay = formatFieldDisplay(field, field.value, currencySymbol);
  const afterDisplay = formatFieldDisplay(field, nextValue, currencySymbol);
  const cleanedPath = cleanPathLabel(field.path);
  const subLabel =
    cleanedPath && cleanedPath.toLowerCase() !== field.name.toLowerCase()
      ? cleanedPath
      : undefined;

  let deltaText: string | undefined;
  let deltaTone: ChangeConfirmItem["deltaTone"] = "neutral";

  const isNumericField =
    field.kind === "number" ||
    field.semanticType === "attr20" ||
    field.semanticType === "ability200" ||
    field.semanticType === "reputation10k" ||
    field.semanticType === "currency" ||
    field.semanticType === "wage" ||
    field.semanticType === "fitness10k" ||
    field.semanticType === "fatigue" ||
    field.semanticType === "percentage";

  if (isNumericField) {
    const oldNum = Number(String(field.value ?? "").trim());
    const newNum = Number(String(nextValue ?? "").trim());
    if (
      Number.isFinite(oldNum) &&
      Number.isFinite(newNum) &&
      oldNum !== newNum
    ) {
      const diff = newNum - oldNum;
      const sign = diff > 0 ? "+" : "−";
      deltaTone = diff > 0 ? "positive" : "negative";

      if (field.semanticType === "currency") {
        deltaText = `${sign}${formatMoney(Math.abs(diff), currencySymbol)}`;
      } else if (field.semanticType === "wage") {
        deltaText = `${sign}${formatMoney(Math.abs(diff), currencySymbol)}/w`;
      } else if (field.semanticType === "fitness10k") {
        const pctDiff =
          Math.abs(oldNum) > 100 || Math.abs(newNum) > 100
            ? Math.round(Math.abs(diff) / 100)
            : Math.round(Math.abs(diff));
        if (pctDiff > 0) {
          deltaText = `${sign}${pctDiff}%`;
        }
      } else if (field.semanticType === "percentage") {
        deltaText = `${sign}${Math.round(Math.abs(diff))}%`;
      } else {
        const abs = Math.abs(diff);
        deltaText = `${sign}${
          Number.isInteger(abs) ? abs.toLocaleString("en-US") : abs.toFixed(1)
        }`;
      }
    }
  }

  let beforeColorHex: string | undefined;
  let afterColorHex: string | undefined;
  if (field.semanticType === "color") {
    beforeColorHex = normalizeHexColor(field.value) ?? undefined;
    afterColorHex = normalizeHexColor(nextValue) ?? undefined;
  }

  return {
    id: idOverride ?? field.id,
    label: field.name,
    subLabel,
    beforeDisplay: beforeDisplay || "—",
    afterDisplay: afterDisplay || "—",
    deltaText,
    deltaTone,
    beforeColorHex,
    afterColorHex,
  };
}

export function buildLoadActionKey(
  params: { target?: string; refKey?: string },
  nextTab: NavTab
): string {
  return `load::${nextTab}::${params.target ?? ""}::${params.refKey ?? ""}`;
}

export function isBridgeV1(version?: string): boolean {
  if (!version) return true;
  const major = parseInt(version.trim().split(".")[0] || "", 10);
  return Number.isNaN(major) || major < 2;
}

export function inferUidFromRefKey(refKey?: string): number {
  if (!refKey) return 0;
  const m = refKey.trim().match(/^(?:c|p|comp|nat|ntc)_(\d+)(?:_.*)?$/i);
  return m ? Number(m[1]) : 0;
}

export function isPotentialAbilityField(f: FieldItem): boolean {
  if (f.semanticType !== "ability200") return false;
  const n = normalizeSearch(f.name);
  if (/\b(danh gia|judg\w*)\b/i.test(n)) return false;
  return /\b(potential|tiem nang|pa)\b/i.test(n) && !isRecommendedCaField(f);
}

export function isCurrentAbilityField(f: FieldItem): boolean {
  const n = normalizeSearch(f.name);
  return (
    f.semanticType === "ability200" &&
    !isPotentialAbilityField(f) &&
    !isRecommendedCaField(f) &&
    /\b(current|hien tai|ca)\b/i.test(n)
  );
}

export function isBooleanField(f: FieldItem): boolean {
  return (
    f.kind === "boolean" || f.kind === "bool" || f.semanticType === "boolean"
  );
}

export function isDateField(f: FieldItem): boolean {
  return f.kind === "date" || f.semanticType === "date";
}

export function isColorField(f: FieldItem): boolean {
  return f.kind === "color" || f.semanticType === "color";
}

export function isClubBalanceField(f: FieldItem): boolean {
  if (f.semanticType !== "currency" && f.kind !== "cash") return false;
  const normName = normalizeSearch(f.name);
  return (
    /\b(so du|overall balance|balance)\b/i.test(normName) &&
    !/transfer|chuyen nhuong|wage|luong/i.test(normName) &&
    !BUDGET_EXCLUDE_RX.test(normName)
  );
}

export function isClubTransferBudgetField(f: FieldItem): boolean {
  if (f.semanticType !== "currency" && f.kind !== "cash") return false;
  const normName = normalizeSearch(f.name);
  return (
    /\b(ngan sach chuyen nhuong|transfer budget)\b/i.test(normName) &&
    !BUDGET_EXCLUDE_RX.test(normName)
  );
}

export function isInverseFreezeField(
  rule: Pick<FreezeRule, "fieldName"> & { fieldSemanticType?: string },
  liveField?: Pick<FieldItem, "semanticType" | "name">
): boolean {
  const sem = liveField?.semanticType ?? rule.fieldSemanticType;
  if (sem === "fatigue") return true;
  return (
    INVERSE_FREEZE_FIELD_RX.test(normalizeSearch(rule.fieldName)) ||
    (liveField?.name
      ? INVERSE_FREEZE_FIELD_RX.test(normalizeSearch(liveField.name))
      : false)
  );
}

export function findRemappedTableCell(
  table: EditorTableDetail,
  cell: FieldItem,
  meta?: { rowIndex?: number; cellIndex?: number; cellName?: string }
): { rowIdx: number; cellIdx: number; field: FieldItem } | null {
  const desiredName = meta?.cellName || cell.name;
  const normDesired = desiredName ? normalizeSearch(desiredName) : "";

  if (typeof meta?.rowIndex === "number" && meta.rowIndex >= 0) {
    let rowIdx = -1;
    if (
      meta.rowIndex < table.rows.length &&
      table.rows[meta.rowIndex]?.index === meta.rowIndex
    ) {
      rowIdx = meta.rowIndex;
    } else {
      const byIndexProp = table.rows.findIndex(
        (r) => r.index === meta.rowIndex
      );
      if (byIndexProp >= 0) {
        rowIdx = byIndexProp;
      } else if (meta.rowIndex < table.rows.length) {
        rowIdx = meta.rowIndex;
      }
    }

    if (rowIdx >= 0) {
      const row = table.rows[rowIdx];
      if (
        typeof meta.cellIndex === "number" &&
        meta.cellIndex >= 0 &&
        meta.cellIndex < row.cells.length
      ) {
        const byIdx = row.cells[meta.cellIndex];
        if (
          byIdx &&
          (!normDesired || normalizeSearch(byIdx.name) === normDesired)
        ) {
          return { rowIdx, cellIdx: meta.cellIndex, field: byIdx };
        }
      }
      if (desiredName) {
        const byExactName = row.cells.findIndex(
          (c) =>
            c.name === desiredName ||
            (cell.stableKey && c.stableKey === cell.stableKey)
        );
        if (byExactName >= 0) {
          return {
            rowIdx,
            cellIdx: byExactName,
            field: row.cells[byExactName],
          };
        }
        const byNormName = row.cells.findIndex(
          (c) => normalizeSearch(c.name) === normDesired
        );
        if (byNormName >= 0) {
          return {
            rowIdx,
            cellIdx: byNormName,
            field: row.cells[byNormName],
          };
        }
      }
      if (
        typeof meta.cellIndex === "number" &&
        meta.cellIndex >= 0 &&
        meta.cellIndex < row.cells.length
      ) {
        return {
          rowIdx,
          cellIdx: meta.cellIndex,
          field: row.cells[meta.cellIndex],
        };
      }
    }
  }

  for (let ri = 0; ri < table.rows.length; ri++) {
    const row = table.rows[ri];
    const ci = row.cells.findIndex(
      (c) =>
        c.id === cell.id ||
        (cell.stableKey && c.stableKey === cell.stableKey)
    );
    if (ci >= 0) {
      return { rowIdx: ri, cellIdx: ci, field: row.cells[ci] };
    }
  }
  return null;
}

export function isSessionEvictedError(code?: string, err?: unknown): boolean {
  if (code === "session_evicted") return true;
  const msg = (
    typeof err === "string"
      ? err
      : err instanceof Error
      ? err.message
      : err
      ? String(err)
      : ""
  ).toLowerCase();
  return (
    msg.includes("session_evicted") ||
    msg.includes("session expired") ||
    msg.includes("unknown field id") ||
    msg.includes("stale field id") ||
    msg.includes("unknown table id") ||
    msg.includes("stale table id")
  );
}

export function batchResponseHasSessionEvicted(
  res: BatchSetFieldsResponse
): boolean {
  if (isSessionEvictedError(res.code, res.error)) return true;
  return res.results.some((r) => !r.ok && isSessionEvictedError(r.code, r.error));
}

export function syncEntitySummary(
  prev: EntityResponse,
  fields: FieldItem[]
): EntityResponse {
  let {
    ca,
    pa,
    reputation,
    balance,
    transferBudget,
    wageBudget,
    height,
    squadNumber,
  } = prev;
  let matchedPrimaryRep = false;

  for (const f of fields) {
    const num = Number(f.value);
    if (f.value === "" || Number.isNaN(num)) continue;
    const normName = normalizeSearch(f.name);

    if (isCurrentAbilityField(f)) {
      ca = Math.round(num);
    } else if (isPotentialAbilityField(f)) {
      pa = Math.round(num);
    } else if (f.semanticType === "reputation10k") {
      if (PRIMARY_REP_RX.test(normName)) {
        reputation = Math.round(num);
        matchedPrimaryRep = true;
      } else if (!matchedPrimaryRep) {
        reputation = Math.round(num);
      }
    } else if (
      (f.semanticType === "currency" || f.kind === "cash") &&
      /\b(so du|overall balance|balance)\b/i.test(normName) &&
      !/transfer|chuyen nhuong|wage|luong/i.test(normName) &&
      !BUDGET_EXCLUDE_RX.test(normName)
    ) {
      balance = Math.round(num);
    } else if (
      (f.semanticType === "currency" || f.kind === "cash") &&
      /\b(ngan sach chuyen nhuong|transfer budget)\b/i.test(normName) &&
      !BUDGET_EXCLUDE_RX.test(normName)
    ) {
      transferBudget = Math.round(num);
    } else if (
      (f.semanticType === "currency" ||
        f.semanticType === "wage" ||
        f.kind === "cash") &&
      /\b(ngan sach luong|quy luong|wage budget)\b/i.test(normName) &&
      !BUDGET_EXCLUDE_RX.test(normName)
    ) {
      wageBudget = Math.round(num);
    } else if (
      f.semanticType === "measurement" &&
      /\b(chieu cao|height)\b/i.test(normName)
    ) {
      height = Math.round(num);
    } else if (
      /\b(squad number|shirt number|so ao)\b/i.test(normName) &&
      !/\b(preferred|ua thich)\b/i.test(normName)
    ) {
      squadNumber = Math.round(num);
    }
  }

  return {
    ...prev,
    ca,
    pa,
    reputation,
    balance,
    transferBudget,
    wageBudget,
    height,
    squadNumber,
    fields,
  };
}

export function findMatchingLiveField(
  fields: FieldItem[],
  fieldPath: string,
  fieldName: string
): FieldItem | undefined {
  const targetStable = `${fieldPath}::${fieldName}`;
  const exact = fields.find((f) => f.stableKey === targetStable);
  if (exact) return exact;

  const lowerStable = targetStable.toLowerCase();
  const ci = fields.find((f) => f.stableKey.toLowerCase() === lowerStable);
  if (ci) return ci;

  const normTargetPath = normalizeSearch(fieldPath);
  const normTargetName = normalizeSearch(fieldName);
  const byNormPathAndName = fields.find(
    (f) =>
      normalizeSearch(f.name) === normTargetName &&
      normalizeSearch(f.path) === normTargetPath
  );
  if (byNormPathAndName) return byNormPathAndName;

  const sameNameEditable = fields.filter(
    (f) => !f.isReadOnly && normalizeSearch(f.name) === normTargetName
  );
  if (sameNameEditable.length === 1) return sameNameEditable[0];

  if (normTargetPath) {
    const byPathSub = sameNameEditable.find((f) =>
      normalizeSearch(f.path).includes(normTargetPath)
    );
    if (byPathSub) return byPathSub;
  }

  const sameNameAll = fields.filter(
    (f) => normalizeSearch(f.name) === normTargetName
  );
  if (sameNameAll.length === 1) return sameNameAll[0];

  return sameNameEditable[0] ?? sameNameAll[0];
}

export function isNumericFieldKind(field: FieldItem): boolean {
  return (
    field.kind === "number" || field.kind === "cash" || field.kind === "enum"
  );
}

export function parseAndClampNumericField(
  field: FieldItem,
  rawVal: string
): { ok: true; value: string } | { ok: false } {
  const trimmed = (rawVal ?? "").trim();
  if (
    trimmed === "" ||
    trimmed === "-" ||
    trimmed === "+" ||
    trimmed === "." ||
    trimmed === "-."
  ) {
    return { ok: false };
  }
  const parsed = Number(trimmed);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) {
    return { ok: false };
  }

  let clamped = parsed;
  if (typeof field.min === "number" && clamped < field.min) {
    clamped = field.min;
  }
  if (typeof field.max === "number" && clamped > field.max) {
    clamped = field.max;
  }

  // Skip 0 on negative-capable PA (-10..-1 and 1..200)
  if (
    clamped === 0 &&
    field.semanticType === "ability200" &&
    typeof field.min === "number" &&
    field.min < 0
  ) {
    clamped = 1;
  }

  const isWholeStep = field.step === undefined || Number.isInteger(field.step);
  const finalNum = isWholeStep ? Math.round(clamped) : clamped;
  return { ok: true, value: String(finalNum) };
}

export function sanitizeOutgoingFieldValue(
  field: FieldItem,
  rawVal: string
): { ok: true; value: string } | { ok: false } {
  if (isNumericFieldKind(field)) {
    return parseAndClampNumericField(field, rawVal);
  }
  if (isBooleanField(field)) {
    return { ok: true, value: normalizeBoolString(rawVal) };
  }
  if (isDateField(field)) {
    const trimmed = (rawVal ?? "").trim();
    return isWritableGameDate(trimmed)
      ? { ok: true, value: trimmed }
      : { ok: false };
  }
  if (isColorField(field)) {
    const hex = normalizeHexColor(rawVal);
    return hex ? { ok: true, value: hex } : { ok: false };
  }
  return { ok: true, value: rawVal };
}

export function applyWrittenFieldState(
  f: FieldItem,
  finalVal: string,
  returnedDisplay?: string
): FieldItem {
  const normVal = isBooleanField(f)
    ? normalizeBoolString(finalVal)
    : isColorField(f)
    ? normalizeHexColor(finalVal) ?? finalVal
    : finalVal;
  let nextDisplay: string;
  if (returnedDisplay !== undefined) {
    nextDisplay = returnedDisplay;
  } else if (f.kind === "enum" || f.semanticType === "enum") {
    // Clear stale enum displayValue when Bridge v1 does not return a fresh label
    nextDisplay = "";
  } else if (isDateField(f)) {
    nextDisplay = formatFieldDisplay(f, normVal);
  } else {
    nextDisplay = normVal;
  }
  return {
    ...f,
    value: normVal,
    displayValue: nextDisplay,
  };
}

export function areDraftRecordsEqual(
  a: Record<string, string>,
  b: Record<string, string>
): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (const k of keysA) {
    if (a[k] !== b[k]) return false;
  }
  return true;
}

export function isConnectionOrTimeoutError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes("failed to fetch") ||
    msg.includes("network") ||
    msg.includes("econnrefused") ||
    msg.includes("connection refused") ||
    msg.includes("hết thời gian chờ") ||
    msg.includes("timeout") ||
    msg.includes("timed out") ||
    msg.includes("bridge") ||
    msg.includes("chưa kết nối") ||
    msg.includes("not ready")
  );
}

// =========================================================================
// v5.0 Pure Helpers (Opposition Compare, Similar Adapter, Coaching 5★ Boost)
// =========================================================================

export function classifySquadLine(
  position?: string,
  isGoalkeeper?: boolean
): SquadLineBucket {
  if (isGoalkeeper) return "GK";
  const norm = normalizeSearch(position || "");
  if (!norm) return "MID";
  const primary = norm.split(/[,/]/)[0]?.trim() || norm;
  if (/^(gk|tm|goalkeeper|thu mon)\b/.test(primary)) return "GK";
  if (
    /^(d|dc|dl|dr|wb|wbl|wbr|sw|cb|lb|rb|hv|hvc|def|defender|hau ve|trung ve)\b/.test(
      primary
    )
  ) {
    return "DEF";
  }
  if (/^(st|sc|cf|fc|fw|s|f|td|striker|forward|tien dao)\b/.test(primary)) {
    return "ATT";
  }
  if (
    /^(dm|m|mc|ml|mr|am|amc|aml|amr|cm|cdm|cam|tv|mid|midfielder|tien ve)\b/.test(
      primary
    )
  ) {
    return "MID";
  }
  if (/\b(gk|tm|goalkeeper|thu mon)\b/.test(norm)) return "GK";
  if (/\b(st|striker|forward|tien dao)\b/.test(norm)) return "ATT";
  if (/\b(wb|def|hau ve|trung ve)\b/.test(norm)) return "DEF";
  return "MID";
}

export function adaptOppositionPlayerToSquad(p: OppositionPlayer): SquadPlayer {
  return {
    refKey: p.refKey,
    uid: p.uid,
    name: p.name,
    sortName: p.name,
    ca: p.ca ?? 0,
    pa: p.pa ?? 0,
    height: 0,
    squadNumber: 0,
    position: p.position || (p.isGoalkeeper ? "GK" : ""),
    age: p.age,
    condition: p.condition,
    sharpness: p.sharpness,
    fatigue: p.fatigue,
    morale: p.morale,
    moraleText: p.moraleText,
    isInjured: p.isInjured,
    injuryText: p.injuryText,
    suspensions: p.suspensions,
    isGoalkeeper: p.isGoalkeeper,
  };
}

export function adaptSimilarMatchToSquad(m: SimilarPlayerMatch): SquadPlayer {
  return {
    refKey: m.refKey,
    uid: m.uid,
    name: m.name,
    sortName: m.name,
    ca: m.ca ?? 0,
    pa: m.pa ?? 0,
    height: 0,
    squadNumber: 0,
    position: m.position ?? "",
    age: m.age,
    nationality: m.nationality,
    wage: m.wage,
    value: m.value,
    contractExpiry: m.contractExpiry,
    isGoalkeeper: classifySquadLine(m.position) === "GK",
  };
}

export function adaptEntityToSquad(
  ent: EntityResponse,
  pool: SquadPlayer[]
): SquadPlayer {
  const fromPool =
    pool.find((p) => p.refKey && p.refKey === ent.refKey) ??
    (ent.uid > 0 ? pool.find((p) => p.uid === ent.uid) : undefined);
  if (fromPool) {
    return {
      ...fromPool,
      refKey: ent.refKey || fromPool.refKey,
      name: ent.name || fromPool.name,
      ca: typeof ent.ca === "number" && ent.ca > 0 ? ent.ca : fromPool.ca,
      pa: typeof ent.pa === "number" && ent.pa !== 0 ? ent.pa : fromPool.pa,
      height:
        typeof ent.height === "number" && ent.height > 0
          ? ent.height
          : fromPool.height,
      squadNumber:
        typeof ent.squadNumber === "number" && ent.squadNumber > 0
          ? ent.squadNumber
          : fromPool.squadNumber,
    };
  }
  return {
    refKey: ent.refKey,
    uid: ent.uid,
    name: ent.name,
    sortName: ent.name,
    ca: ent.ca ?? 0,
    pa: ent.pa ?? 0,
    height: ent.height ?? 0,
    squadNumber: ent.squadNumber ?? 0,
    position: "",
    reputation: ent.reputation,
  };
}

export const COACH_CATEGORY_BY_ID: Readonly<
  Record<CoachingCategoryId, (typeof COACHING_CATEGORIES)[number]>
> = Object.fromEntries(
  COACHING_CATEGORIES.map((c) => [c.id, c])
) as Record<CoachingCategoryId, (typeof COACHING_CATEGORIES)[number]>;

export const COACH_BOOST_EXCLUDE_PATH_RX =
  /(xu huong|tendenc|vi tri|position|kien thuc|knowledge|y te|medical|chi so an|hidden|vai tro|staff role|chan thuan|preferred foot)/i;
export const COACH_SECTION_PATH_RX = /(huan luyen|coaching)/i;
export const COACH_STAFF_PATH_RX = /(huan luyen|coaching|nhan vien|staff)/i;
export const COACH_MENTAL_ONLY_PATH_RX = /(tinh than|mental)/i;
export const EXPLICIT_PLAYER_ATTR_PATH_RX = /(chi so cau thu|player attribute)/i;
export const PLAYER_ONLY_ATTR_PATH_RX =
  /(the chat|physical|ky thuat|technical|thu mon|goalkeep|chi so cau thu|player attribute)/i;
export const COACH_GK_KEYS = new Set(["gk_shot", "gk_handling"]);

export const COACH_ATTR_NAME_SETS: Readonly<Record<string, ReadonlySet<string>>> = {
  determination: new Set(["determination", "quyet tam"]),
  discipline: new Set([
    "level of discipline",
    "discipline",
    "authority",
    "muc do ky luat",
    "ky luat",
    "quyen han",
  ]),
  motivating: new Set([
    "motivating",
    "kha nang tao dong luc",
    "tao dong luc",
    "dong vien",
    "khich le",
  ]),
  gk_shot: new Set([
    "goalkeeping",
    "goalkeeping coaching",
    "gk shot stopping",
    "shot stopping",
    "thu mon",
    "huan luyen thu mon",
    "chan sut",
  ]),
  gk_handling: new Set([
    "goalkeeping",
    "goalkeeping coaching",
    "gk handling",
    "handling",
    "gk distribution",
    "distribution",
    "thu mon",
    "huan luyen thu mon",
    "xu ly bong",
    "phan phoi bong",
  ]),
  fitness: new Set([
    "fitness",
    "coaching fitness",
    "fitness coaching",
    "the luc",
    "the chat",
    "huan luyen the luc",
  ]),
  defending: new Set(["defending", "phong ngu"]),
  attacking: new Set(["attacking", "tan cong"]),
  possession: new Set(["possession", "kiem soat bong", "kiem soat"]),
  set_pieces: new Set(["set pieces", "tinh huong co dinh"]),
  tactical: new Set(["tactical", "chien thuat"]),
  technical: new Set(["technical", "ky thuat"]),
};

export const COACH_DDM_KEYS = new Set(["determination", "discipline", "motivating"]);

export function buildCoachBoostEdits(
  entity: EntityResponse,
  categoryIds: CoachingCategoryId[]
): Array<{ field: FieldItem; value: string }> {
  const neededKeys = new Set<string>([
    "determination",
    "discipline",
    "motivating",
  ]);

  for (const catId of categoryIds) {
    const cat = COACH_CATEGORY_BY_ID[catId];
    if (!cat) continue;
    if (cat.id === "gk_shot") {
      neededKeys.add("gk_shot");
    } else if (cat.id === "gk_handling") {
      neededKeys.add("gk_handling");
    } else if (cat.group === "fitness") {
      neededKeys.add("fitness");
    } else if (cat.group === "defending") {
      neededKeys.add("defending");
    } else if (cat.group === "attacking") {
      neededKeys.add("attacking");
    } else if (cat.group === "possession") {
      neededKeys.add("possession");
    } else if (cat.group === "set_pieces") {
      neededKeys.add("set_pieces");
    }
    if (cat.secondaryKey === "tactical") {
      neededKeys.add("tactical");
    } else if (cat.secondaryKey === "technical") {
      neededKeys.add("technical");
    }
  }

  const eligibleFields = entity.fields.filter((f) => {
    if (f.isReadOnly) return false;
    if (f.kind !== "number" && f.semanticType !== "attr20") return false;
    if (
      f.semanticType &&
      f.semanticType !== "attr20" &&
      f.semanticType !== "number"
    ) {
      return false;
    }
    if (typeof f.max === "number" && f.max > 20) return false;
    if (
      isCurrentAbilityField(f) ||
      isPotentialAbilityField(f) ||
      isRecommendedCaField(f)
    ) {
      return false;
    }
    const normPath = normalizeSearch(f.path);
    if (COACH_BOOST_EXCLUDE_PATH_RX.test(normPath)) return false;
    return true;
  });

  const editsById = new Map<string, { field: FieldItem; value: string }>();

  for (const attrKey of neededKeys) {
    const nameSet = COACH_ATTR_NAME_SETS[attrKey];
    if (!nameSet) continue;

    const isDdm = COACH_DDM_KEYS.has(attrKey);
    const byName = eligibleFields.filter((f) =>
      nameSet.has(normalizeSearch(f.name))
    );
    if (byName.length === 0) continue;

    let selected: FieldItem[] = [];
    if (isDdm) {
      // Prefer explicit coaching/staff paths first; only fall back to Mental paths
      // when no staff-scoped match exists AND entity is NOT a player (prevents Player-Coach cross-contamination).
      selected = byName.filter((f) =>
        COACH_STAFF_PATH_RX.test(normalizeSearch(f.path))
      );
      if (selected.length === 0 && !entity.isPlayer) {
        selected = byName.filter((f) =>
          COACH_MENTAL_ONLY_PATH_RX.test(normalizeSearch(f.path))
        );
        if (selected.length === 0) {
          selected = byName;
        }
      }
    } else if (COACH_GK_KEYS.has(attrKey)) {
      selected = byName.filter((f) =>
        COACH_SECTION_PATH_RX.test(normalizeSearch(f.path))
      );
      if (selected.length === 0) {
        selected = byName.filter((f) =>
          COACH_STAFF_PATH_RX.test(normalizeSearch(f.path))
        );
      }
      if (selected.length === 0) {
        // Do NOT reject `thu mon|goalkeep` paths when boosting a coach's GK coaching attribute;
        // only exclude explicit player-attribute paths when entity.isPlayer === true.
        selected = byName.filter(
          (f) =>
            !(
              entity.isPlayer === true &&
              EXPLICIT_PLAYER_ATTR_PATH_RX.test(normalizeSearch(f.path))
            )
        );
      }
    } else {
      selected = byName.filter((f) =>
        COACH_SECTION_PATH_RX.test(normalizeSearch(f.path))
      );
      if (selected.length === 0) {
        selected = byName.filter((f) =>
          COACH_STAFF_PATH_RX.test(normalizeSearch(f.path))
        );
      }
      if (selected.length === 0) {
        selected = byName.filter(
          (f) => !PLAYER_ONLY_ATTR_PATH_RX.test(normalizeSearch(f.path))
        );
      }
    }

    for (const field of selected) {
      if (editsById.has(field.id)) continue;
      const curNum = Number(field.value);
      if (!Number.isFinite(curNum) || curNum < 20) {
        editsById.set(field.id, { field, value: "20" });
      }
    }
  }

  return Array.from(editsById.values());
}

export type ConfirmItemProgressStatus =
  | "idle"
  | "pending"
  | "writing"
  | "saved"
  | "error"
  | "skipped";

export interface ConfirmItemProgressState {
  status: ConfirmItemProgressStatus;
  detail?: string;
}

export interface ConfirmProgressSummary {
  total: number;
  completed: number;
  saved: number;
  failed: number;
  skipped: number;
  pending: number;
  writingId: string | null;
  failedIds: string[];
  percent: number;
}

export function summarizeConfirmProgress(
  activeIds: string[],
  states: Record<string, ConfirmItemProgressState>
): ConfirmProgressSummary {
  const total = activeIds.length;
  let saved = 0;
  let failed = 0;
  let skipped = 0;
  let pending = 0;
  let writingId: string | null = null;
  const failedIds: string[] = [];

  for (const id of activeIds) {
    const st = states[id]?.status ?? "pending";
    if (st === "saved") {
      saved += 1;
    } else if (st === "error") {
      failed += 1;
      failedIds.push(id);
    } else if (st === "skipped") {
      skipped += 1;
    } else if (st === "writing") {
      if (writingId === null) writingId = id;
    } else {
      pending += 1;
    }
  }

  const completed = saved + failed + skipped;
  const percent =
    total <= 0 ? 0 : Math.min(100, Math.round((completed / total) * 100));

  return {
    total,
    completed,
    saved,
    failed,
    skipped,
    pending,
    writingId,
    failedIds,
    percent,
  };
}

/**
 * FM27's raw `1198877028` (`saveGuid`) property on Interop references is a
 * per-load ephemeral session ID (~6–7 digits) that changes EVERY time FM27
 * restarts or reloads a save/autosave — even for the exact same career!
 *
 * Derive a deterministic, language-independent persistent Career Save ID in
 * `[100_000_000 .. 999_999_999]` from the human manager's permanent `uid`
 * plus the numeric start date extracted from `gameStartDate` (ignoring
 * localized nation names such as "Anh" vs "England").
 */
export const PERSISTENT_CAREER_ID_MIN = 100_000_000;

export function extractStartDateSignature(raw?: string | null): string {
  const s = (raw ?? "").trim();
  if (!s) return "";
  const m = s.match(/(\d{1,4}[\/.\-]\d{1,2}[\/.\-]\d{1,4})/);
  return m ? m[1] : s.toLowerCase();
}

export function computePersistentCareerId(
  status?: Pick<StatusResponse, "manager" | "gameStartDate" | "saveGuid"> | null
): number {
  const mgrUid = status?.manager?.uid ?? 0;
  if (mgrUid > 0) {
    const startSig = extractStartDateSignature(status?.gameStartDate);
    const seed = `fm27_career::${mgrUid}::${startSig}`;
    let hash = 0x811c9dc5;
    for (let i = 0; i < seed.length; i += 1) {
      hash ^= seed.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return PERSISTENT_CAREER_ID_MIN + (hash % 899_999_999);
  }
  const fallback = status?.saveGuid ?? 0;
  return fallback > 0 ? fallback : 0;
}

export function formatCareerSaveLabel(
  status?: Pick<StatusResponse, "manager" | "gameStartDate" | "club"> | null
): string | undefined {
  const mgrName = (status?.manager?.name ?? "").trim();
  const startDate = extractStartDateSignature(status?.gameStartDate);
  if (mgrName && startDate) return `${mgrName} · ${startDate}`;
  if (mgrName) return mgrName;
  const clubName = (status?.club?.name ?? "").trim();
  if (clubName && startDate) return `${clubName} · ${startDate}`;
  return clubName || undefined;
}

export function isLegacyEphemeralSaveGuid(saveGuid?: number): boolean {
  return (
    typeof saveGuid === "number" &&
    Number.isFinite(saveGuid) &&
    saveGuid > 0 &&
    saveGuid < PERSISTENT_CAREER_ID_MIN
  );
}

export interface LegacyCareerMigrationInput {
  careerId: number;
  managerUid: number;
  clubUid: number;
  squadUids?: Iterable<number>;
  vault: VaultRecord[];
  actionLog: ActionLogEntry[];
  freezes: FreezeRule[];
  devSnapshots: DevSnapshot[];
}

export interface LegacyCareerMigrationResult {
  changed: boolean;
  vaultChanged: boolean;
  actionLogChanged: boolean;
  freezesChanged: boolean;
  devSnapshotsChanged: boolean;
  migratedGuids: number[];
  vault: VaultRecord[];
  actionLog: ActionLogEntry[];
  freezes: FreezeRule[];
  devSnapshots: DevSnapshot[];
}

export function migrateLegacyCareerRecords(
  input: LegacyCareerMigrationInput
): LegacyCareerMigrationResult {
  const { careerId, managerUid, clubUid, vault, actionLog, freezes, devSnapshots } =
    input;
  const noop: LegacyCareerMigrationResult = {
    changed: false,
    vaultChanged: false,
    actionLogChanged: false,
    freezesChanged: false,
    devSnapshotsChanged: false,
    migratedGuids: [],
    vault,
    actionLog,
    freezes,
    devSnapshots,
  };
  if (careerId < PERSISTENT_CAREER_ID_MIN) return noop;

  const knownUids = new Set<number>();
  if (managerUid > 0) knownUids.add(managerUid);
  if (clubUid > 0) knownUids.add(clubUid);
  if (input.squadUids) {
    for (const uid of input.squadUids) {
      if (uid > 0) knownUids.add(uid);
    }
  }
  if (knownUids.size === 0) return noop;

  // Step 1: Identify legacy ephemeral saveGuids (< 100M) belonging to this career
  const matchedLegacyGuids = new Set<number>();
  for (const r of vault) {
    if (isLegacyEphemeralSaveGuid(r.saveGuid) && knownUids.has(r.entityUid)) {
      matchedLegacyGuids.add(r.saveGuid);
    }
  }
  for (const a of actionLog) {
    if (
      isLegacyEphemeralSaveGuid(a.saveGuid) &&
      typeof a.entityUid === "number" &&
      knownUids.has(a.entityUid)
    ) {
      matchedLegacyGuids.add(a.saveGuid);
    }
  }
  for (const f of freezes) {
    if (isLegacyEphemeralSaveGuid(f.saveGuid) && knownUids.has(f.entityUid)) {
      matchedLegacyGuids.add(f.saveGuid);
    }
  }
  for (const s of devSnapshots) {
    if (isLegacyEphemeralSaveGuid(s.saveGuid) && knownUids.has(s.uid)) {
      matchedLegacyGuids.add(s.saveGuid);
    }
  }

  if (matchedLegacyGuids.size === 0) return noop;

  // Step 2: Re-key & merge Vault records cleanly (preserving earliest originalValue & latest currentValue)
  let vaultChanged = false;
  const vaultMap = new Map<string, VaultRecord>();
  const nextVaultOrder: string[] = [];
  for (const rec of vault) {
    const shouldMigrate = matchedLegacyGuids.has(rec.saveGuid);
    const nextGuid = shouldMigrate ? careerId : rec.saveGuid;
    const nextId = shouldMigrate
      ? `${nextGuid}::${rec.entityCategory}::${rec.entityUid}::${rec.fieldPath}::${rec.fieldName}`
      : rec.id;
    if (shouldMigrate) vaultChanged = true;
    const candidate: VaultRecord = shouldMigrate
      ? { ...rec, id: nextId, saveGuid: nextGuid }
      : rec;
    const existing = vaultMap.get(nextId);
    if (!existing) {
      vaultMap.set(nextId, candidate);
      nextVaultOrder.push(nextId);
    } else {
      vaultChanged = true;
      const existingFirst = existing.firstEditedAt || "";
      const candFirst = candidate.firstEditedAt || "";
      const earlier =
        candFirst && (!existingFirst || candFirst < existingFirst)
          ? candidate
          : existing;
      const existingLast = existing.lastEditedAt || "";
      const candLast = candidate.lastEditedAt || "";
      const later =
        candLast && (!existingLast || candLast >= existingLast)
          ? candidate
          : existing;
      vaultMap.set(nextId, {
        ...later,
        id: nextId,
        saveGuid: nextGuid,
        originalValue: earlier.originalValue,
        originalDisplay: earlier.originalDisplay,
        firstEditedAt: earlier.firstEditedAt,
        editCount: Math.max(1, (existing.editCount || 1) + (candidate.editCount || 1)),
        restored: later.restored,
      });
    }
  }
  const nextVault = vaultChanged
    ? nextVaultOrder
        .map((id) => vaultMap.get(id)!)
        .sort((a, b) => (b.lastEditedAt || "").localeCompare(a.lastEditedAt || ""))
    : vault;

  // Step 3: Re-key ActionLog entries
  let actionLogChanged = false;
  const nextActionLog = actionLog.map((a) => {
    if (!matchedLegacyGuids.has(a.saveGuid)) return a;
    actionLogChanged = true;
    return { ...a, saveGuid: careerId };
  });

  // Step 4: Re-key & deduplicate FreezeRules
  let freezesChanged = false;
  const freezeById = new Map<string, FreezeRule>();
  for (const f of freezes) {
    const shouldMigrate = matchedLegacyGuids.has(f.saveGuid);
    const nextGuid = shouldMigrate ? careerId : f.saveGuid;
    const nextId = shouldMigrate
      ? `${nextGuid}::${f.entityCategory}::${f.entityUid}::${f.fieldPath}::${f.fieldName}`
      : f.id;
    if (shouldMigrate) freezesChanged = true;
    const cand: FreezeRule = shouldMigrate
      ? { ...f, id: nextId, saveGuid: nextGuid }
      : f;
    const prev = freezeById.get(nextId);
    if (!prev || (cand.createdAt || "") >= (prev.createdAt || "")) {
      if (prev) freezesChanged = true;
      freezeById.set(nextId, cand);
    }
  }
  const nextFreezes = freezesChanged ? Array.from(freezeById.values()) : freezes;

  // Step 5: Re-key & deduplicate DevSnapshots by (saveGuid, uid, gameDate)
  let devSnapshotsChanged = false;
  const snapMap = new Map<string, DevSnapshot>();
  for (const s of devSnapshots) {
    const shouldMigrate = matchedLegacyGuids.has(s.saveGuid);
    const nextGuid = shouldMigrate ? careerId : s.saveGuid;
    if (shouldMigrate) devSnapshotsChanged = true;
    const cand: DevSnapshot = shouldMigrate ? { ...s, saveGuid: nextGuid } : s;
    const key = `${cand.saveGuid}::${cand.uid}::${(cand.gameDate || "").trim()}`;
    const prev = snapMap.get(key);
    if (!prev || (cand.capturedAt || 0) >= (prev.capturedAt || 0)) {
      if (prev) devSnapshotsChanged = true;
      snapMap.set(key, cand);
    }
  }
  const nextDevSnapshots = devSnapshotsChanged
    ? Array.from(snapMap.values())
    : devSnapshots;

  return {
    changed:
      vaultChanged || actionLogChanged || freezesChanged || devSnapshotsChanged,
    vaultChanged,
    actionLogChanged,
    freezesChanged,
    devSnapshotsChanged,
    migratedGuids: Array.from(matchedLegacyGuids),
    vault: nextVault,
    actionLog: nextActionLog,
    freezes: nextFreezes,
    devSnapshots: nextDevSnapshots,
  };
}

// =========================================================================
// v6.3.1 Fortress Safety Pure Helpers
// =========================================================================

export const SAFE_MAX_CLUB_MONEY = 1_900_000_000;
export const SAFE_MIN_CLUB_MONEY = -1_900_000_000;

const SAFE_MONEY_FIELD_NAME_RX =
  /\b(?:so du|ngan sach|quy luong|balance|budgets?|wages?|salar(?:y|ies)|luong|phi chuyen nhuong|transfer fees?)\b/i;

const SAFE_MONEY_OVERFLOW_ERROR =
  "Giá trị tiền vượt ngưỡng an toàn ±1.9 tỷ (chống tràn số int32 gây phá sản CLB trong FM27).";

export function validateSafeMoneyValue(
  fieldKind: string | undefined,
  fieldName: string | undefined,
  rawValue: string | number | boolean
): { ok: true } | { ok: false; error: string; clamped: number } {
  const isCashKind = (fieldKind ?? "").trim().toLowerCase() === "cash";
  const normName = normalizeSearch(fieldName ?? "");
  const isMoneyField = isCashKind || SAFE_MONEY_FIELD_NAME_RX.test(normName);
  if (!isMoneyField) {
    return { ok: true };
  }
  if (typeof rawValue === "boolean") {
    return { ok: true };
  }

  let parsed: number;
  if (typeof rawValue === "number") {
    parsed = rawValue;
  } else {
    const cleaned = String(rawValue ?? "").replace(/[£$€,\s]/g, "");
    if (!cleaned) {
      return { ok: true };
    }
    parsed = Number(cleaned);
  }

  if (!Number.isFinite(parsed)) {
    return { ok: true };
  }
  if (parsed > SAFE_MAX_CLUB_MONEY) {
    return {
      ok: false,
      clamped: SAFE_MAX_CLUB_MONEY,
      error: SAFE_MONEY_OVERFLOW_ERROR,
    };
  }
  if (parsed < SAFE_MIN_CLUB_MONEY) {
    return {
      ok: false,
      clamped: SAFE_MIN_CLUB_MONEY,
      error: SAFE_MONEY_OVERFLOW_ERROR,
    };
  }
  return { ok: true };
}

const BENEFICIAL_REMEDIAL_ACTION_RX =
  /\b(?:(?:remove|clear|resolve|fix|lift|heal|cure)\s+(?:all\s+|group\s+|team\s+|player\s+)?(?:injur\w*|bans?|suspens\w*|unhapp\w*|concerns?)|(?:chua|xoa|go|giai quyet|hoa giai|khac phuc|tri)\s+(?:sach\s+|toan bo\s+|het\s+)?(?:chan thuong|bat man|cam thi dau|an treo gio)|ban\s+(?:lanh dao|quyen|huan luyen)|unsackable|unban\w*|unsuspend\w*)\b/gi;

const DESTRUCTIVE_ACTION_RX =
  /\b(?:bankrupt\w*|destroy\w*|unhapp\w*|sack\w*|terminate\w*|injur(?:e|ed|ing)|ban(?:s|ned|ning)?|suspend\w*|remove\s+contract\w*|destroy\s+morale|pha\s+huy|pha\s+san|sa\s+thai|cham\s+dut|bat\s+man|chan\s+thuong|cam\s+thi\s+dau|swap\w*|move\s+player\w*)\b/i;

function normalizeActionTextForSafety(raw?: string): string {
  if (!raw) return "";
  const separated = raw
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ");
  return normalizeSearch(separated).replace(BENEFICIAL_REMEDIAL_ACTION_RX, " ");
}

export function isDestructiveAction(actionId: string, label?: string): boolean {
  const normId = normalizeActionTextForSafety(actionId);
  if (normId && DESTRUCTIVE_ACTION_RX.test(normId)) {
    return true;
  }
  const normLabel = normalizeActionTextForSafety(label);
  if (normLabel && DESTRUCTIVE_ACTION_RX.test(normLabel)) {
    return true;
  }
  return false;
}

export function shouldPauseAutoFreeze(ctx: {
  readOnlyMode?: boolean;
  inMatch?: boolean;
  circuitOpen?: boolean;
  connected?: boolean;
  saveReady?: boolean;
}): { paused: boolean; reason: string | null } {
  if (ctx.readOnlyMode) {
    return { paused: true, reason: "Đang bật Chế độ Chỉ Đọc" };
  }
  if (!ctx.connected || !ctx.saveReady) {
    return { paused: true, reason: "Chờ kết nối save FM27" };
  }
  if (ctx.inMatch) {
    return { paused: true, reason: "Đang trong trận đấu trực tiếp" };
  }
  if (ctx.circuitOpen) {
    return { paused: true, reason: "Ngắt an toàn đang bật" };
  }
  return { paused: false, reason: null };
}

export interface VaultBatchRestoreGroup {
  batchId: string;
  batchLabel: string;
  createdAt: string;
  activeCount: number;
  entityCount: number;
  records: VaultRecord[];
}

export function groupVaultBatchSnapshots(
  records: VaultRecord[],
  maxGroups = 5
): VaultBatchRestoreGroup[] {
  if (!Array.isArray(records) || records.length === 0 || maxGroups <= 0) {
    return [];
  }

  const buckets = new Map<string, VaultRecord[]>();
  for (const rec of records) {
    if (!rec || rec.restored) continue;
    const bid = typeof rec.batchId === "string" ? rec.batchId.trim() : "";
    if (!bid) continue;
    let list = buckets.get(bid);
    if (!list) {
      list = [];
      buckets.set(bid, list);
    }
    list.push(rec);
  }

  const groups: VaultBatchRestoreGroup[] = [];
  for (const [batchId, groupRecords] of buckets.entries()) {
    let batchLabel = "";
    let createdAt = "";
    const entityUids = new Set<number>();

    for (const r of groupRecords) {
      if (!batchLabel && typeof r.batchLabel === "string" && r.batchLabel.trim()) {
        batchLabel = r.batchLabel.trim();
      }
      const ts = (r.lastEditedAt || r.firstEditedAt || "").trim();
      if (ts && (!createdAt || ts > createdAt)) {
        createdAt = ts;
      }
      entityUids.add(r.entityUid);
    }

    groups.push({
      batchId,
      batchLabel: batchLabel || "Đợt chỉnh sửa",
      createdAt,
      activeCount: groupRecords.length,
      entityCount: entityUids.size,
      records: groupRecords,
    });
  }

  groups.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  return groups.slice(0, Math.max(0, Math.trunc(maxGroups)));
}
