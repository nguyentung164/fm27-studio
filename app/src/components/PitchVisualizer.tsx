import React, { useEffect, useMemo, useRef, useState } from "react";
import { Lock, Minus, Plus, RotateCcw, Snowflake, Sparkles } from "lucide-react";
import type { FieldItem, FreezeRule, VaultRecord } from "../types";
import { normalizeSearch } from "../utils/text";

export interface PitchVisualizerProps {
  fields: FieldItem[];
  drafts: Record<string, string>;
  isGk: boolean;
  onChange: (field: FieldItem, nextValue: string) => void;
  onBatchChange: (changes: Array<{ field: FieldItem; value: string }>) => void;
  dark: boolean;
  getValue?: (field: FieldItem) => string;
  entityVaultMap?: Record<string, VaultRecord>;
  entityFreezeMap?: Record<string, FreezeRule>;
  onToggleFreezeField?: (field: FieldItem, currentValue: string) => void;
  onRestoreField?: (record: VaultRecord) => Promise<void> | void;
  onUpdateFreezeTarget?: (
    ruleId: string,
    newValue: string,
    displayValue?: string
  ) => void;
}

interface PosCoord {
  code: string;
  labelVi: string;
  match: RegExp;
  x: number;
  y: number;
}

type TacticalLineKey = "attack" | "midfield" | "defense";

interface MatrixPositionItem {
  code: string;
  labelVi: string;
  field: FieldItem;
  isStandardPos: boolean;
}

/**
 * Normalize position/foot labels by stripping accents & turning punctuation
 * like parentheses/hyphens/slashes into clean spaces.
 * Examples:
 * - "Defender (Left)" -> "defender left"
 * - "Hậu vệ (Trái)" -> "hau ve trai"
 * - "Wing-Back (Right)" -> "wing back right"
 */
function normalizePosName(raw: string): string {
  return normalizeSearch(raw)
    .replace(/\(\s*(gk|wbl|wbr|dl|dc|dr|dm|dmc|ml|mc|mr|aml|amc|amr|st|stc|cf)\s*\)\s*$/i, "")
    .replace(/[()[\]{}\-_/.,:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Comprehensive bilingual FM27 position matchers (Vietnamese + English, parenthesized & compact)
// Order matters slightly: Wing Back & Attacking Midfielder are matched via strict anchors.
const POSITIONS: PosCoord[] = [
  {
    code: "GK",
    labelVi: "Thủ môn",
    match: /^(gk|goalkeeper|goal keeper|thu mon)$/i,
    x: 50,
    y: 89,
  },
  {
    code: "WBL",
    labelVi: "Hậu vệ biên trái",
    match:
      /^(wbl|wb l|wing back left|wing back l|wingback left|hau ve canh trai|hau ve bien trai|hau ve bien tan cong trai|hau ve canh tan cong trai|hau ve bien cong trai)$/i,
    x: 16,
    y: 60,
  },
  {
    code: "WBR",
    labelVi: "Hậu vệ biên phải",
    match:
      /^(wbr|wb r|wing back right|wing back r|wingback right|hau ve canh phai|hau ve bien phai|hau ve bien tan cong phai|hau ve canh tan cong phai|hau ve bien cong phai)$/i,
    x: 84,
    y: 60,
  },
  {
    code: "DL",
    labelVi: "Hậu vệ trái",
    match: /^(dl|d l|defender left|defender l|left back|full back left|hau ve trai)$/i,
    x: 18,
    y: 74,
  },
  {
    code: "DC",
    labelVi: "Trung vệ",
    match:
      /^(dc|d c|cb|defender centre|defender center|defender central|defender c|centre back|center back|central defender|hau ve trung tam|trung ve)$/i,
    x: 50,
    y: 75,
  },
  {
    code: "DR",
    labelVi: "Hậu vệ phải",
    match: /^(dr|d r|defender right|defender r|right back|full back right|hau ve phai)$/i,
    x: 82,
    y: 74,
  },
  {
    code: "DM",
    labelVi: "Tiền vệ phòng ngự",
    match:
      /^(dm|dmc|dm c|defensive midfielder|defensive midfielder centre|defensive midfielder center|defensive midfielder central|defensive mid|tien ve phong ngu|tien ve phong ngu trung tam|tien ve phong ngu giua|tien ve tru)$/i,
    x: 50,
    y: 61,
  },
  {
    code: "AML",
    labelVi: "Tiền vệ công trái",
    match:
      /^(aml|am l|lw|attacking midfielder left|attacking midfielder l|attacking mid left|left winger|tien ve tan cong trai|tien ve cong trai|tien dao canh trai)$/i,
    x: 18,
    y: 29,
  },
  {
    code: "AMC",
    labelVi: "Tiền vệ công giữa",
    match:
      /^(amc|am c|cam|attacking midfielder centre|attacking midfielder center|attacking midfielder central|attacking midfielder c|attacking midfielder|attacking mid centre|attacking mid center|tien ve tan cong trung tam|tien ve tan cong giua|tien ve cong trung tam|tien ve cong giua|tien ve tan cong)$/i,
    x: 50,
    y: 29,
  },
  {
    code: "AMR",
    labelVi: "Tiền vệ công phải",
    match:
      /^(amr|am r|rw|attacking midfielder right|attacking midfielder r|attacking mid right|right winger|tien ve tan cong phai|tien ve cong phai|tien dao canh phai)$/i,
    x: 82,
    y: 29,
  },
  {
    code: "ML",
    labelVi: "Tiền vệ trái",
    match:
      /^(ml|m l|lm|midfielder left|midfielder l|left midfielder|tien ve trai|tien ve canh trai)$/i,
    x: 18,
    y: 45,
  },
  {
    code: "MC",
    labelVi: "Tiền vệ trung tâm",
    match:
      /^(mc|m c|cm|midfielder centre|midfielder center|midfielder central|midfielder c|central midfielder|tien ve trung tam|tien ve giua)$/i,
    x: 50,
    y: 46,
  },
  {
    code: "MR",
    labelVi: "Tiền vệ phải",
    match:
      /^(mr|m r|rm|midfielder right|midfielder r|right midfielder|tien ve phai|tien ve canh phai)$/i,
    x: 82,
    y: 45,
  },
  {
    code: "ST",
    labelVi: "Tiền đạo cắm",
    match:
      /^(st|stc|st c|cf|striker|striker centre|striker center|striker central|striker c|centre forward|center forward|tien dao|tien dao cam|tien dao trung tam|tien dao giua)$/i,
    x: 50,
    y: 13,
  },
];

const TACTICAL_LINES: Array<{
  key: TacticalLineKey;
  title: string;
  codes: string[];
}> = [
  { key: "attack", title: "HÀNG CÔNG", codes: ["ST", "AML", "AMC", "AMR"] },
  { key: "midfield", title: "TUYẾN GIỮA", codes: ["ML", "MC", "MR", "DM"] },
  {
    key: "defense",
    title: "HÀNG THỦ & TM",
    codes: ["WBL", "WBR", "DL", "DC", "DR", "GK"],
  },
];

const EXTRA_ATTACK_RX =
  /\b(striker|forward|attack|wing|winger|poacher|shadow|inside|tien dao|tan cong)\b/i;
const EXTRA_DEFENSE_RX =
  /\b(defend|defender|back|sweeper|libero|stopper|goal|keeper|gk|hau ve|trung ve|thu mon)\b/i;

const LEFT_FOOT_RX = /^(left foot|foot left|chan trai|chan thuan trai|do thuan chan trai)$/i;
const RIGHT_FOOT_RX = /^(right foot|foot right|chan phai|chan thuan phai|do thuan chan phai)$/i;

const QUICK_PRESETS: Array<{ value: number; tip: string }> = [
  { value: 1, tip: "1 · Yếu" },
  { value: 10, tip: "10 · Ổn" },
  { value: 15, tip: "15 · Tốt" },
  { value: 18, tip: "18 · Thuần thục" },
  { value: 20, tip: "20 · Thuần thục tối đa" },
];

interface DotPalette {
  bg: string;
  fg: string;
  bar: string;
  tier: string;
}

function posDotPalette(val: number): DotPalette {
  if (val >= 18) {
    return { bg: "#22d36b", fg: "#04150a", bar: "#22d36b", tier: "Thuần thục" };
  }
  if (val >= 15) {
    return { bg: "#84cc16", fg: "#091402", bar: "#84cc16", tier: "Tốt" };
  }
  if (val >= 10) {
    return { bg: "#f4b731", fg: "#1a1102", bar: "#f4b731", tier: "Ổn" };
  }
  if (val >= 6) {
    return { bg: "#f97316", fg: "#ffffff", bar: "#f97316", tier: "Yếu" };
  }
  return {
    bg: "rgba(18, 25, 22, 0.88)",
    fg: "#9aa7b8",
    bar: "#6e778c",
    tier: "Yếu",
  };
}

function posNumTone(val: number, dark: boolean): string {
  if (val >= 18) return dark ? "text-[#30d158]" : "text-[#15803d]";
  if (val >= 15) return dark ? "text-[#a3e635]" : "text-[#4d7c0f]";
  if (val >= 10) return dark ? "text-[#f4b731]" : "text-[#b45309]";
  if (val >= 6) return dark ? "text-[#fb923c]" : "text-[#c2410c]";
  return "ink-muted";
}

function posBadgeClass(val: number, dark: boolean): string {
  if (val >= 18) {
    return dark
      ? "bg-emerald-500/18 text-[#30d158]"
      : "bg-emerald-500/15 text-[#15803d]";
  }
  if (val >= 15) {
    return dark ? "bg-lime-500/18 text-[#a3e635]" : "bg-lime-500/16 text-[#4d7c0f]";
  }
  if (val >= 10) {
    return dark
      ? "bg-amber-500/18 text-[#f4b731]"
      : "bg-amber-500/16 text-[#b45309]";
  }
  if (val >= 6) {
    return dark
      ? "bg-orange-500/18 text-[#fb923c]"
      : "bg-orange-500/15 text-[#c2410c]";
  }
  return "surface-elevated ink-muted";
}

function footRatingLabel(val: number): string {
  if (val >= 18) return "Rất thuận";
  if (val >= 15) return "Thuận tốt";
  if (val >= 10) return "Khá ổn";
  if (val >= 6) return "Hơi yếu";
  return "Rất yếu";
}

function clampAttr(val: number, min = 1, max = 20): number {
  if (!Number.isFinite(val) || Number.isNaN(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function sliderFillPct(val: number, min = 1, max = 20): number {
  const safeVal = Number.isFinite(val) && !Number.isNaN(val) ? val : min;
  const span = Math.max(1, max - min);
  return Math.max(0, Math.min(100, ((safeVal - min) / span) * 100));
}

function classifyExtraBucket(fieldName: string): TacticalLineKey {
  const norm = normalizePosName(fieldName);
  if (EXTRA_DEFENSE_RX.test(norm)) return "defense";
  if (EXTRA_ATTACK_RX.test(norm)) return "attack";
  return "midfield";
}

function extraShortCode(fieldName: string): string {
  const tokens = normalizePosName(fieldName)
    .split(" ")
    .filter(Boolean);
  if (tokens.length === 0) return "POS";
  if (tokens.length === 1) return tokens[0].slice(0, 3).toUpperCase();
  return tokens
    .slice(0, 3)
    .map((t) => t[0])
    .join("")
    .toUpperCase();
}

export const PitchVisualizer: React.FC<PitchVisualizerProps> = ({
  fields,
  drafts,
  isGk,
  onChange,
  onBatchChange,
  dark,
  getValue,
  entityVaultMap,
  entityFreezeMap,
  onToggleFreezeField,
  onRestoreField,
  onUpdateFreezeTarget,
}) => {
  const fieldsFingerprint = useMemo(
    () => fields.map((f) => f.stableKey).join("|"),
    [fields]
  );

  // Separate numeric fields and match positions + preferred feet without double-claiming
  const { mapped, leftFoot, rightFoot, extraNumericFields } = useMemo(() => {
    const numericFields = fields.filter((f) => f.kind === "number");
    const claimed = new Set<string>();

    const nextMapped = POSITIONS.map((pos) => {
      const found = numericFields.find(
        (item) => !claimed.has(item.id) && pos.match.test(normalizePosName(item.name))
      );
      if (found) claimed.add(found.id);
      return { ...pos, field: found };
    });

    const nextLeftFoot = numericFields.find(
      (item) => !claimed.has(item.id) && LEFT_FOOT_RX.test(normalizePosName(item.name))
    );
    if (nextLeftFoot) claimed.add(nextLeftFoot.id);

    const nextRightFoot = numericFields.find(
      (item) => !claimed.has(item.id) && RIGHT_FOOT_RX.test(normalizePosName(item.name))
    );
    if (nextRightFoot) claimed.add(nextRightFoot.id);

    const nextExtra = numericFields.filter((item) => !claimed.has(item.id));

    return {
      mapped: nextMapped,
      leftFoot: nextLeftFoot,
      rightFoot: nextRightFoot,
      extraNumericFields: nextExtra,
    };
  }, [fields]);

  // Smooth local drag/scrub state so dragging pushes ONE clean undo step on release
  const [sliderDrag, setSliderDrag] = useState<{
    stableKey: string;
    value: string;
  } | null>(null);
  const sliderDragRef = useRef<{
    field: FieldItem;
    stableKey: string;
    value: string;
  } | null>(null);
  const barScrubFieldIdRef = useRef<string | null>(null);

  const getCommittedRaw = (f?: FieldItem): string => {
    if (!f) return "1";
    if (getValue) return getValue(f);
    return drafts[f.id] !== undefined ? drafts[f.id] : f.value;
  };

  const getDisplayRaw = (f?: FieldItem): string => {
    if (!f) return "1";
    if (sliderDrag && sliderDrag.stableKey === f.stableKey) {
      return sliderDrag.value;
    }
    return getCommittedRaw(f);
  };

  const getVal = (f?: FieldItem): number => {
    if (!f) return 1;
    const raw = getDisplayRaw(f);
    const parsed = parseInt(raw, 10);
    return Number.isNaN(parsed) ? f.min ?? 1 : parsed;
  };

  const isFieldDirty = (f?: FieldItem): boolean =>
    Boolean(f && drafts[f.id] !== undefined && drafts[f.id] !== f.value);

  const getVaultRecord = (f?: FieldItem): VaultRecord | undefined => {
    if (!f || !entityVaultMap) return undefined;
    const rec =
      entityVaultMap[f.stableKey] ??
      entityVaultMap[`${f.path}::${f.name}`] ??
      entityVaultMap[f.id] ??
      entityVaultMap[f.stableKey.toLowerCase()];
    return rec && !rec.restored ? rec : undefined;
  };

  const getFreezeRule = (f?: FieldItem): FreezeRule | undefined => {
    if (!f || !entityFreezeMap) return undefined;
    return (
      entityFreezeMap[f.stableKey] ??
      entityFreezeMap[`${f.path}::${f.name}`] ??
      entityFreezeMap[f.id] ??
      entityFreezeMap[f.stableKey.toLowerCase()]
    );
  };

  const hasFreezeConflict = (currentRaw: string, rule?: FreezeRule): boolean => {
    if (!rule || !rule.enabled) return false;
    const trimmed = currentRaw.trim();
    if (trimmed === "" || trimmed === "-" || trimmed === "+") return false;
    const target = String(rule.targetValue ?? "").trim();
    if (target === "") return false;
    const curNum = Number(trimmed);
    const tgtNum = Number(target);
    if (Number.isFinite(curNum) && Number.isFinite(tgtNum)) {
      if (rule.allowIncreaseOnly) return curNum < tgtNum;
      return curNum !== tgtNum;
    }
    return trimmed !== target;
  };

  // Default to the player's highest-rated position based on base values
  const bestPosField = useMemo(() => {
    const candidates = mapped.filter((m) => m.field);
    if (candidates.length === 0) return extraNumericFields[0];
    return [...candidates].sort((a, b) => {
      const va = parseInt(a.field!.value || "0", 10) || 0;
      const vb = parseInt(b.field!.value || "0", 10) || 0;
      return vb - va;
    })[0]?.field;
  }, [mapped, extraNumericFields]);

  const initialSelectedStableKey =
    bestPosField?.stableKey ??
    mapped.find((m) => m.field)?.field?.stableKey ??
    extraNumericFields[0]?.stableKey ??
    null;

  const [selectedStableKey, setSelectedStableKey] = useState<string | null>(
    initialSelectedStableKey
  );

  const initialSelectedKeyRef = useRef<string | null>(initialSelectedStableKey);
  initialSelectedKeyRef.current = initialSelectedStableKey;

  // Direct numeric input undo/fallback tracking across all position rows
  const editedInputRef = useRef<Map<string, string>>(new Map());
  const focusedInputKeyRef = useRef<string | null>(null);
  const prevFieldValuesRef = useRef<Map<string, string>>(new Map());

  const commitSliderDragRef = useRef<() => void>(() => {});
  commitSliderDragRef.current = () => {
    const pending = sliderDragRef.current;
    if (!pending) return;
    sliderDragRef.current = null;
    barScrubFieldIdRef.current = null;
    setSliderDrag(null);
    const committed = getCommittedRaw(pending.field);
    if (pending.value !== committed) {
      onChange(pending.field, pending.value);
    }
  };

  const isSliderDragging = sliderDrag !== null;
  useEffect(() => {
    if (!isSliderDragging) return;
    const handlePointerEnd = () => commitSliderDragRef.current();
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("mouseup", handlePointerEnd);
    window.addEventListener("touchend", handlePointerEnd);
    return () => {
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("mouseup", handlePointerEnd);
      window.removeEventListener("touchend", handlePointerEnd);
    };
  }, [isSliderDragging]);

  // Lock selection to the best position only when the field schema changes (keyed by stableKey!)
  // so adoptFreshOpenEntity never resets the user's selected pitch position.
  useEffect(() => {
    setSelectedStableKey(initialSelectedKeyRef.current);
    editedInputRef.current.clear();
    sliderDragRef.current = null;
    barScrubFieldIdRef.current = null;
    setSliderDrag(null);
  }, [fieldsFingerprint]);

  // Clear stale pre-edit entries whenever external field values update while unfocused
  const allPositionNumericFields = useMemo(() => {
    const list: FieldItem[] = [];
    for (const m of mapped) {
      if (m.field) list.push(m.field);
    }
    for (const f of extraNumericFields) {
      list.push(f);
    }
    return list;
  }, [mapped, extraNumericFields]);

  useEffect(() => {
    const nextVals = new Map<string, string>();
    for (const f of allPositionNumericFields) {
      nextVals.set(f.stableKey, f.value);
      const prev = prevFieldValuesRef.current.get(f.stableKey);
      if (
        prev !== undefined &&
        prev !== f.value &&
        focusedInputKeyRef.current !== f.stableKey
      ) {
        editedInputRef.current.delete(f.stableKey);
      }
    }
    prevFieldValuesRef.current = nextVals;
  }, [allPositionNumericFields]);

  const activeField = useMemo(() => {
    if (selectedStableKey) {
      const explicitMapped = mapped.find(
        (m) => m.field?.stableKey === selectedStableKey
      )?.field;
      if (explicitMapped) return explicitMapped;
      const explicitExtra = extraNumericFields.find(
        (f) => f.stableKey === selectedStableKey
      );
      if (explicitExtra) return explicitExtra;
    }
    return (
      bestPosField ??
      mapped.find((m) => m.field)?.field ??
      extraNumericFields[0]
    );
  }, [selectedStableKey, mapped, extraNumericFields, bestPosField]);

  const activePosMeta = useMemo(
    () => mapped.find((m) => m.field?.stableKey === activeField?.stableKey),
    [mapped, activeField]
  );

  // Partition all positions + any unrecognized extra fields cleanly into 3 tactical lines
  const tacticalColumns = useMemo(() => {
    const byCode = new Map(mapped.map((m) => [m.code, m]));
    const buckets: Record<TacticalLineKey, MatrixPositionItem[]> = {
      attack: [],
      midfield: [],
      defense: [],
    };

    for (const line of TACTICAL_LINES) {
      for (const code of line.codes) {
        const entry = byCode.get(code);
        if (entry?.field) {
          buckets[line.key].push({
            code: entry.code,
            labelVi: entry.labelVi,
            field: entry.field,
            isStandardPos: true,
          });
        }
      }
    }

    for (const extra of extraNumericFields) {
      const bucketKey = classifyExtraBucket(extra.name);
      buckets[bucketKey].push({
        code: extraShortCode(extra.name),
        labelVi: extra.name,
        field: extra,
        isStandardPos: false,
      });
    }

    return TACTICAL_LINES.map((line) => ({
      ...line,
      items: buckets[line.key],
    }));
  }, [mapped, extraNumericFields]);

  // Smart batch targets for "Thuần thục mọi vị trí ngoài GK" vs "Thuần thục Thủ môn (GK = 20)"
  const smartBatchTargets = useMemo((): FieldItem[] => {
    if (isGk) {
      const gk = mapped.find((m) => m.code === "GK")?.field;
      return gk && !gk.isReadOnly ? [gk] : [];
    }
    return mapped
      .filter((m) => m.code !== "GK" && m.field && !m.field.isReadOnly)
      .map((m) => m.field!);
  }, [isGk, mapped]);

  const editableFeet = useMemo(
    () =>
      [leftFoot, rightFoot].filter((f): f is FieldItem =>
        Boolean(f && !f.isReadOnly)
      ),
    [leftFoot, rightFoot]
  );

  const mappedWithFields = useMemo(
    () => mapped.filter((m): m is PosCoord & { field: FieldItem } => Boolean(m.field)),
    [mapped]
  );

  const naturalCount = mappedWithFields.filter((m) => getVal(m.field) >= 18).length;
  const pendingBatchTargets = smartBatchTargets.filter((f) => getVal(f) !== 20);
  const pendingFeetTargets = editableFeet.filter((f) => getVal(f) !== 20);

  const activeVal = getVal(activeField);
  const activeMin = activeField?.min ?? 1;
  const activeMax = activeField?.max ?? 20;
  const activeFillPct = sliderFillPct(activeVal, activeMin, activeMax);
  const activeScaled20 =
    activeMax === 20 ? activeVal : Math.round(1 + (activeFillPct / 100) * 19);
  const activePalette = posDotPalette(activeScaled20);
  const activeVaultRec = getVaultRecord(activeField);
  const trackEmptyColor = dark ? "rgba(148,156,176,0.24)" : "rgba(15,23,42,0.14)";

  const renderMicroVaultFreeze = (
    f: FieldItem,
    rawVal: string,
    alwaysShowFreeze: boolean
  ) => {
    const vaultRec = getVaultRecord(f);
    const freezeRule = getFreezeRule(f);
    const isFreezeActive = Boolean(freezeRule && freezeRule.enabled);
    const isFreezePaused = Boolean(freezeRule && !freezeRule.enabled);
    const freezeConflict = hasFreezeConflict(rawVal, freezeRule);

    return (
      <>
        {vaultRec && onRestoreField && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void onRestoreField(vaultRec);
            }}
            title={`Khôi phục giá trị gốc (${vaultRec.originalDisplay || vaultRec.originalValue})`}
            className="shrink-0 inline-flex items-center gap-0.5 px-1 py-0.5 rounded-full bg-accent-soft text-accent text-[9px] font-semibold leading-none cursor-pointer hover:brightness-110 transition"
          >
            <RotateCcw className="w-2 h-2 shrink-0" />
            {vaultRec.originalValue}
          </button>
        )}
        {freezeRule && freezeConflict && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (onUpdateFreezeTarget) {
                onUpdateFreezeTarget(freezeRule.id, rawVal, rawVal);
              }
            }}
            title={
              onUpdateFreezeTarget
                ? `Đang khóa ở ${freezeRule.displayValue || freezeRule.targetValue}, khác giá trị hiện tại (${rawVal}) — bấm để đồng bộ`
                : `Đang khóa ở ${freezeRule.displayValue || freezeRule.targetValue}`
            }
            className={`shrink-0 px-1 py-0.5 rounded-full text-[9px] font-bold leading-none tabular-nums transition max-w-[56px] truncate ${
              dark
                ? "bg-amber-500/18 text-amber-300 hover:bg-amber-500/28"
                : "bg-amber-500/18 text-amber-800 hover:bg-amber-500/28"
            } ${onUpdateFreezeTarget ? "cursor-pointer" : "cursor-default"}`}
          >
            Khóa {freezeRule.displayValue || freezeRule.targetValue}
          </button>
        )}
        {!f.isReadOnly && onToggleFreezeField && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleFreezeField(f, rawVal);
            }}
            title={
              isFreezeActive
                ? `Đang đóng băng ở ${freezeRule!.displayValue || freezeRule!.targetValue} (bấm để bỏ)`
                : isFreezePaused
                ? "Đóng băng đang tạm dừng — bấm để bật lại"
                : "Đóng băng chỉ số này (Auto-Freeze)"
            }
            className={`shrink-0 w-4 h-4 rounded-full items-center justify-center transition cursor-pointer ${
              isFreezeActive
                ? dark
                  ? "flex text-sky-400 bg-sky-400/15"
                  : "flex text-sky-600 bg-sky-500/15"
                : isFreezePaused
                ? `flex ${
                    dark
                      ? "bg-white/[0.06] hover:text-sky-400"
                      : "bg-slate-900/[0.07] hover:text-sky-600"
                  } ink-muted opacity-70 hover:opacity-100`
                : alwaysShowFreeze
                ? `flex btn-ghost ink-muted ${
                    dark ? "hover:text-sky-400" : "hover:text-sky-600"
                  }`
                : `hidden group-hover:flex ink-muted ${
                    dark ? "hover:text-sky-400" : "hover:text-sky-600"
                  }`
            }`}
          >
            <Snowflake className="w-2.5 h-2.5" />
          </button>
        )}
      </>
    );
  };

  const footRows = [
    leftFoot ? { field: leftFoot, tag: "L", labelVi: "Chân trái" } : null,
    rightFoot ? { field: rightFoot, tag: "R", labelVi: "Chân phải" } : null,
  ].filter(
    (entry): entry is { field: FieldItem; tag: string; labelVi: string } =>
      Boolean(entry)
  );

  return (
    <div className="space-y-2.5">
      {/* Top Row: Compact Equal-Height 2D Pitch (7 cols) + Quick Inspector & Preferred Feet (5 cols) */}
      <div className="grid items-stretch grid-cols-1 lg:grid-cols-12 gap-2.5">
        {/* Left: Compact Interactive 2D Tactical Pitch Card */}
        <div className="lg:col-span-7 surface-card rounded-xl p-3 h-full flex flex-col justify-between gap-2 min-w-0">
          {/* Pitch Header */}
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary truncate">
                Sơ đồ vị trí 2D
              </span>
              {naturalCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-accent-soft text-accent text-[10px] font-bold tabular-nums leading-none shrink-0">
                  {naturalCount} thuần thục
                </span>
              )}
            </div>
            {activeField && (
              <div className="flex items-center gap-1.5 text-[11px] ink-muted shrink-0">
                <span className="hidden sm:inline">Đang chọn:</span>
                <span className="px-1.5 py-0.5 rounded-[5px] surface-elevated text-[10px] font-bold ink-primary tabular-nums leading-none">
                  {activePosMeta?.code ?? extraShortCode(activeField.name)} · {activeVal}
                </span>
              </div>
            )}
          </div>

          {/* Stadium Turf Tactical Canvas (Pure Tonal Elevation) */}
          <div
            className="relative w-full flex-1 min-h-[296px] rounded-[12px] overflow-hidden select-none"
            style={{
              background:
                "radial-gradient(125% 80% at 50% 0%, #1d4936 0%, #133426 48%, #0c231a 100%)",
              boxShadow: dark
                ? "0 16px 36px -16px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.07)"
                : "0 14px 32px -14px rgba(10, 38, 25, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.14)",
            }}
          >
            {/* Subtle Mowed Stadium Turf Stripes */}
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  "repeating-linear-gradient(180deg, rgba(255,255,255,0.036) 0px, rgba(255,255,255,0.036) 28px, rgba(0,0,0,0.03) 28px, rgba(0,0,0,0.03) 56px)",
              }}
            />

            {/* Soft Floodlight Vignette */}
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background:
                  "radial-gradient(circle at 50% 50%, transparent 46%, rgba(4, 14, 10, 0.44) 100%)",
              }}
            />

            {/* Crisp Architectural SVG Pitch Lines (Non-Scaling 1px Strokes) */}
            <svg
              viewBox="0 0 160 100"
              preserveAspectRatio="none"
              className="absolute inset-0 w-full h-full opacity-30 pointer-events-none"
            >
              {/* Outer Touchlines */}
              <rect
                x="4"
                y="4"
                width="152"
                height="92"
                fill="none"
                stroke="white"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              {/* Halfway Line & Center Circle */}
              <line
                x1="4"
                y1="52"
                x2="156"
                y2="52"
                stroke="white"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              <circle
                cx="80"
                cy="52"
                r="11"
                fill="none"
                stroke="white"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              <circle cx="80" cy="52" r="1.1" fill="white" />
              {/* Top Penalty Area & Goal Box */}
              <rect
                x="44"
                y="4"
                width="72"
                height="16"
                fill="none"
                stroke="white"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              <rect
                x="62"
                y="4"
                width="36"
                height="6.2"
                fill="none"
                stroke="white"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              <circle cx="80" cy="14" r="0.85" fill="white" />
              <path
                d="M 67 20 A 14 9 0 0 0 93 20"
                fill="none"
                stroke="white"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              {/* Bottom Penalty Area & Goal Box */}
              <rect
                x="44"
                y="80"
                width="72"
                height="16"
                fill="none"
                stroke="white"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              <rect
                x="62"
                y="89.8"
                width="36"
                height="6.2"
                fill="none"
                stroke="white"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              <circle cx="80" cy="86" r="0.85" fill="white" />
              <path
                d="M 67 80 A 14 9 0 0 1 93 80"
                fill="none"
                stroke="white"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              {/* Corner Arcs */}
              <path
                d="M 4 7.5 A 3.5 3.5 0 0 0 7.5 4"
                fill="none"
                stroke="white"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M 152.5 4 A 3.5 3.5 0 0 0 156 7.5"
                fill="none"
                stroke="white"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M 4 92.5 A 3.5 3.5 0 0 1 7.5 96"
                fill="none"
                stroke="white"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d="M 152.5 96 A 3.5 3.5 0 0 1 156 92.5"
                fill="none"
                stroke="white"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            {/* Empty Pitch Fallback */}
            {mappedWithFields.length === 0 && (
              <div className="absolute inset-0 flex items-center justify-center text-[12px] text-white/60 font-medium px-4 text-center">
                Không có tọa độ vị trí chuẩn cho cầu thủ này
              </div>
            )}

            {/* Crisp Clickable Position Nodes (Pure Elevated Glow) */}
            {mappedWithFields.map((m) => {
              const val = getVal(m.field);
              const palette = posDotPalette(val);
              const isSelected = activeField?.stableKey === m.field.stableKey;
              const dirty = isFieldDirty(m.field);
              const frozen = Boolean(getFreezeRule(m.field)?.enabled);

              return (
                <button
                  key={m.code}
                  type="button"
                  onClick={() => setSelectedStableKey(m.field.stableKey)}
                  title={`${m.labelVi} (${m.code}): ${val}/20 · ${palette.tier}${
                    m.field.isReadOnly ? " · Chỉ đọc" : ""
                  }`}
                  style={{
                    left: `${m.x}%`,
                    top: `${m.y}%`,
                    backgroundColor: palette.bg,
                    color: palette.fg,
                    transform: isSelected
                      ? "translate(-50%, -50%) scale(1.15)"
                      : "translate(-50%, -50%) scale(1)",
                    boxShadow: isSelected
                      ? "0 0 0 3px rgba(255,255,255,0.44), 0 10px 22px rgba(0,0,0,0.48)"
                      : "0 4px 12px rgba(0,0,0,0.38)",
                  }}
                  className={`absolute w-9 h-9 rounded-full flex flex-col items-center justify-center transition-all duration-150 cursor-pointer hover:brightness-105 ${
                    isSelected ? "z-20" : "z-10"
                  }`}
                >
                  {dirty && (
                    <span
                      className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-white"
                      style={{ boxShadow: "0 0 6px rgba(255,255,255,0.9)" }}
                    />
                  )}
                  {frozen && (
                    <span
                      className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-sky-400"
                      style={{ boxShadow: "0 0 6px rgba(56,189,248,0.9)" }}
                    />
                  )}
                  <span className="text-[8.5px] font-bold leading-none tracking-tight opacity-90">
                    {m.code}
                  </span>
                  <span className="text-[12px] font-extrabold leading-tight tabular-nums">
                    {val}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Compact Legend */}
          <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1 px-0.5 text-[10.5px] ink-secondary">
            {[
              { color: "#22d36b", label: "Thuần thục 18–20" },
              { color: "#84cc16", label: "Tốt 15–17" },
              { color: "#f4b731", label: "Ổn 10–14" },
              { color: "#f97316", label: "Yếu < 10" },
            ].map((item) => (
              <span
                key={item.label}
                className="inline-flex items-center gap-1.5 font-medium whitespace-nowrap"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: item.color }}
                />
                {item.label}
              </span>
            ))}
          </div>
        </div>

        {/* Right: Equal-Height Inspector + 2 Chân thuận + Global Preset Card */}
        <div className="lg:col-span-5 surface-card rounded-xl p-3 h-full flex flex-col justify-between gap-2.5 min-w-0">
          {/* 1. Selected Position Quick Inspector */}
          {activeField ? (
            <div
              className={`rounded-[10px] px-3 py-2.5 transition ${
                isFieldDirty(activeField)
                  ? "field-dirty"
                  : activeVaultRec
                  ? "field-vault-modified surface-well"
                  : "surface-well"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className="px-1.5 py-0.5 rounded-[5px] text-[10px] font-extrabold leading-none shrink-0"
                      style={{
                        backgroundColor: activePalette.bg,
                        color: activePalette.fg,
                      }}
                    >
                      {activePosMeta?.code ?? extraShortCode(activeField.name)}
                    </span>
                    <span className="text-[10.5px] font-semibold ink-secondary">
                      {activePalette.tier}
                    </span>
                    {activeField.isReadOnly && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-elevated ink-muted text-[9.5px] leading-none">
                        <Lock className="w-2.5 h-2.5" /> Chỉ đọc
                      </span>
                    )}
                    {isFieldDirty(activeField) && (
                      <span className="px-1.5 py-0.5 rounded-full bg-accent-soft text-accent text-[9.5px] font-semibold leading-none">
                        Đã sửa
                      </span>
                    )}
                    {renderMicroVaultFreeze(
                      activeField,
                      getDisplayRaw(activeField),
                      true
                    )}
                  </div>
                  <div
                    className="text-[13.5px] font-bold ink-primary truncate mt-1"
                    title={activeField.name}
                  >
                    {activePosMeta ? activePosMeta.labelVi : activeField.name}
                  </div>
                </div>

                <div className="surface-card rounded-lg px-2.5 py-1 flex items-baseline gap-0.5 shrink-0">
                  <span
                    className={`text-[20px] leading-none font-extrabold tabular-nums ${posNumTone(
                      activeScaled20,
                      dark
                    )}`}
                  >
                    {activeVal}
                  </span>
                  <span className="text-[10.5px] font-semibold ink-muted">
                    /{activeMax}
                  </span>
                </div>
              </div>

              <input
                type="range"
                min={activeMin}
                max={activeMax}
                disabled={activeField.isReadOnly}
                value={clampAttr(activeVal, activeMin, activeMax)}
                onChange={(e) => {
                  if (activeField.isReadOnly) return;
                  setSelectedStableKey(activeField.stableKey);
                  const next = {
                    field: activeField,
                    stableKey: activeField.stableKey,
                    value: e.target.value,
                  };
                  sliderDragRef.current = next;
                  setSliderDrag({
                    stableKey: activeField.stableKey,
                    value: e.target.value,
                  });
                }}
                onPointerUp={() => commitSliderDragRef.current()}
                onMouseUp={() => commitSliderDragRef.current()}
                onTouchEnd={() => commitSliderDragRef.current()}
                onKeyUp={() => commitSliderDragRef.current()}
                onBlur={() => commitSliderDragRef.current()}
                className="studio-slider w-full mt-2.5 disabled:opacity-45 disabled:cursor-not-allowed"
                style={{
                  background: `linear-gradient(to right, var(--accent) 0%, var(--accent) ${activeFillPct}%, ${trackEmptyColor} ${activeFillPct}%, ${trackEmptyColor} 100%)`,
                }}
              />

              {/* 5 Compact Quick Preset Buttons (1 / 10 / 15 / 18 / 20) */}
              <div className="grid grid-cols-5 gap-1.5 mt-2">
                {QUICK_PRESETS.map((preset) => {
                  const clampedPreset = clampAttr(
                    preset.value,
                    activeMin,
                    activeMax
                  );
                  const isCurrent = activeVal === clampedPreset;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      disabled={activeField.isReadOnly}
                      title={preset.tip}
                      onClick={() => {
                        if (activeField.isReadOnly) return;
                        setSelectedStableKey(activeField.stableKey);
                        if (
                          sliderDragRef.current?.stableKey ===
                          activeField.stableKey
                        ) {
                          sliderDragRef.current = null;
                          setSliderDrag(null);
                        }
                        onChange(activeField, String(clampedPreset));
                      }}
                      className={`h-7 rounded-lg text-[11.5px] font-bold tabular-nums transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        isCurrent ? "btn-primary" : "btn-tonal"
                      }`}
                    >
                      {preset.value}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="surface-well rounded-[10px] p-4 text-center text-[12px] ink-muted">
              Không tìm thấy dữ liệu vị trí tiêu chuẩn cho cầu thủ này.
            </div>
          )}

          {/* 2. Preferred Feet (2 Chân thuận) Compact Dual-Row Control */}
          {footRows.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary truncate">
                  2 Chân thuận
                </span>
                {editableFeet.length > 1 && (
                  <button
                    type="button"
                    disabled={pendingFeetTargets.length === 0}
                    onClick={() => {
                      if (pendingFeetTargets.length === 0) return;
                      onBatchChange(
                        pendingFeetTargets.map((f) => ({ field: f, value: "20" }))
                      );
                    }}
                    className="btn-tonal h-6 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
                  >
                    {pendingFeetTargets.length === 0
                      ? "Đã 20/20"
                      : "Hai chân 20/20"}
                  </button>
                )}
              </div>

              <div className="space-y-1.5">
                {footRows.map(({ field: f, tag, labelVi }) => {
                  const v = getVal(f);
                  const footMin = f.min ?? 1;
                  const footMax = f.max ?? 20;
                  const footFillPct = sliderFillPct(v, footMin, footMax);
                  const dirty = isFieldDirty(f);
                  const vaultRec = getVaultRecord(f);

                  return (
                    <div
                      key={f.id}
                      className={`group rounded-[10px] px-2.5 py-2 transition ${
                        dirty
                          ? "field-dirty"
                          : vaultRec
                          ? "field-vault-modified surface-well"
                          : "surface-well"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5 mb-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="w-4 h-4 rounded-[4px] surface-elevated text-[9.5px] font-extrabold ink-secondary flex items-center justify-center shrink-0">
                            {tag}
                          </span>
                          <span
                            className="text-[12px] font-semibold ink-primary truncate"
                            title={f.name}
                          >
                            {labelVi}
                          </span>
                          <span className="text-[10.5px] ink-muted shrink-0">
                            · {footRatingLabel(v)}
                          </span>
                          {f.isReadOnly && (
                            <Lock className="w-2.5 h-2.5 ink-muted shrink-0" />
                          )}
                          {renderMicroVaultFreeze(f, getDisplayRaw(f), false)}
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span
                            className={`text-[12px] font-extrabold tabular-nums ${posNumTone(
                              v,
                              dark
                            )}`}
                          >
                            {v}
                            <span className="text-[10px] font-medium ink-muted">
                              /{footMax}
                            </span>
                          </span>
                          <button
                            type="button"
                            disabled={f.isReadOnly || v === 20}
                            onClick={() => {
                              if (f.isReadOnly || v === 20) return;
                              if (
                                sliderDragRef.current?.stableKey === f.stableKey
                              ) {
                                sliderDragRef.current = null;
                                setSliderDrag(null);
                              }
                              onChange(f, "20");
                            }}
                            title={`Đặt ${labelVi} lên 20/20`}
                            className="btn-tonal h-5 px-1.5 rounded-[5px] text-[10px] font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            {v === 20 ? "20" : "Max"}
                          </button>
                        </div>
                      </div>
                      <input
                        type="range"
                        min={footMin}
                        max={footMax}
                        disabled={f.isReadOnly}
                        value={clampAttr(v, footMin, footMax)}
                        onChange={(e) => {
                          if (f.isReadOnly) return;
                          const next = {
                            field: f,
                            stableKey: f.stableKey,
                            value: e.target.value,
                          };
                          sliderDragRef.current = next;
                          setSliderDrag({
                            stableKey: f.stableKey,
                            value: e.target.value,
                          });
                        }}
                        onPointerUp={() => commitSliderDragRef.current()}
                        onMouseUp={() => commitSliderDragRef.current()}
                        onTouchEnd={() => commitSliderDragRef.current()}
                        onKeyUp={() => commitSliderDragRef.current()}
                        onBlur={() => commitSliderDragRef.current()}
                        className="studio-slider w-full disabled:opacity-45 disabled:cursor-not-allowed"
                        style={{
                          background: `linear-gradient(to right, var(--accent) 0%, var(--accent) ${footFillPct}%, ${trackEmptyColor} ${footFillPct}%, ${trackEmptyColor} 100%)`,
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 3. Compact Global Preset Pills (Smart Batch — Never gives Outfielders GK=20!) */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <button
              type="button"
              disabled={pendingBatchTargets.length === 0}
              onClick={() => {
                if (pendingBatchTargets.length === 0) return;
                onBatchChange(
                  pendingBatchTargets.map((field) => ({ field, value: "20" }))
                );
              }}
              title={
                isGk
                  ? "Đặt vị trí Thủ môn (GK) lên mức Thuần thục 20/20"
                  : `Ghi 1 lượt ${pendingBatchTargets.length}/${smartBatchTargets.length} vị trí sân cỏ lên 20/20, giữ nguyên GK`
              }
              className={`flex-1 min-w-0 h-8 px-3 rounded-lg text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                pendingBatchTargets.length > 0 ? "btn-primary" : "btn-tonal"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {smartBatchTargets.length > 0 && pendingBatchTargets.length === 0
                  ? isGk
                    ? "Thủ môn đã 20/20"
                    : "Mọi vị trí ngoài GK · 20/20"
                  : isGk
                  ? "Thuần thục Thủ môn (GK = 20)"
                  : "Thuần thục mọi vị trí ngoài GK"}
              </span>
              {!isGk && pendingBatchTargets.length > 0 && (
                <span className="text-[10px] font-bold opacity-80 tabular-nums shrink-0">
                  {pendingBatchTargets.length}/{smartBatchTargets.length}
                </span>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Bottom Row: 3-Column Equal-Height Tactical Line Matrix */}
      <div className="grid items-stretch grid-cols-1 md:grid-cols-3 gap-2.5">
        {tacticalColumns.map((col) => {
          const maxTargets = col.items
            .filter((item) => {
              if (item.field.isReadOnly) return false;
              if ((item.field.max ?? 20) !== 20) return false;
              if (col.key === "defense" && item.code === "GK" && !isGk) {
                return false;
              }
              return true;
            })
            .map((item) => item.field);

          const pendingColMax = maxTargets.filter((f) => getVal(f) !== 20);

          // Line summary metrics (exclude GK from outfield avg unless player is a GK)
          const metricItems = col.items.filter(
            (item) =>
              (item.field.max ?? 20) === 20 &&
              (col.key !== "defense" || isGk || item.code !== "GK")
          );
          const lineNaturalCount = metricItems.filter(
            (item) => getVal(item.field) >= 18
          ).length;
          const lineAvg =
            metricItems.length > 0
              ? metricItems.reduce((sum, item) => sum + getVal(item.field), 0) /
                metricItems.length
              : 0;

          return (
            <div
              key={col.key}
              className="surface-card rounded-xl overflow-hidden flex flex-col h-full min-w-0"
            >
              {/* Tactical Line Column Header */}
              <div className="surface-elevated px-3 py-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary truncate">
                    {col.title}
                  </span>
                  <span className="text-[10.5px] font-semibold tabular-nums ink-muted shrink-0">
                    {col.items.length}
                  </span>
                </div>

                {maxTargets.length > 0 && (
                  <button
                    type="button"
                    disabled={pendingColMax.length === 0}
                    onClick={() => {
                      if (pendingColMax.length === 0) return;
                      onBatchChange(
                        pendingColMax.map((field) => ({ field, value: "20" }))
                      );
                    }}
                    title={
                      col.key === "defense" && !isGk
                        ? "Đặt tất cả vị trí hậu vệ lên 20 (giữ nguyên Thủ môn)"
                        : `Đặt tất cả vị trí trong nhóm ${col.title} lên 20`
                    }
                    className={`text-[10.5px] font-semibold transition shrink-0 ${
                      pendingColMax.length > 0
                        ? "ink-secondary hover:text-[var(--accent)] cursor-pointer"
                        : "ink-muted opacity-60 cursor-default"
                    }`}
                  >
                    {pendingColMax.length > 0 ? "Max 20" : "✓ 20"}
                  </button>
                )}
              </div>

              {/* Position Rows */}
              {col.items.length === 0 ? (
                <div className="flex-1 py-6 text-center text-[11.5px] ink-muted">
                  Không có vị trí trong tuyến này
                </div>
              ) : (
                <div className="p-1 flex-1 flex flex-col gap-0.5">
                  {col.items.map((item) => {
                    const f = item.field;
                    const rawVal = getDisplayRaw(f);
                    const minVal = f.min ?? (item.isStandardPos ? 1 : 0);
                    const maxVal = f.max ?? 20;
                    const step = Math.max(1, f.step ?? 1);
                    const parsed = parseInt(rawVal || "", 10);
                    const safeNum = Number.isNaN(parsed) ? minVal : parsed;
                    const clampedNum = clampAttr(safeNum, minVal, maxVal);
                    const pct = sliderFillPct(clampedNum, minVal, maxVal);
                    const scaled20 =
                      maxVal === 20
                        ? clampedNum
                        : Math.round(1 + (pct / 100) * 19);
                    const palette = posDotPalette(scaled20);
                    const isSelected = activeField?.stableKey === f.stableKey;
                    const dirty = isFieldDirty(f);
                    const vaultRec = getVaultRecord(f);
                    const isScrubbingThis =
                      sliderDrag?.stableKey === f.stableKey;

                    const computeBarValue = (
                      e: React.PointerEvent<HTMLDivElement>
                    ): number => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      if (rect.width <= 0) return clampedNum;
                      const ratio = Math.max(
                        0,
                        Math.min(1, (e.clientX - rect.left) / rect.width)
                      );
                      const raw = minVal + ratio * (maxVal - minVal);
                      const snapped =
                        minVal + Math.round((raw - minVal) / step) * step;
                      return clampAttr(snapped, minVal, maxVal);
                    };

                    return (
                      <div
                        key={f.id}
                        onClick={() => setSelectedStableKey(f.stableKey)}
                        style={
                          isSelected && !dirty
                            ? { boxShadow: "inset 2.5px 0 0 var(--accent)" }
                            : undefined
                        }
                        className={`group row-zebra row-interactive px-2 py-1 rounded-lg flex items-center gap-2 min-h-[28px] transition-colors cursor-pointer ${
                          dirty
                            ? "field-dirty"
                            : isSelected
                            ? "bg-accent-soft"
                            : vaultRec
                            ? "field-vault-modified"
                            : ""
                        }`}
                      >
                        {/* Short Position Code + Vietnamese Label + Vault/Freeze Micro Icons */}
                        <div className="flex items-center gap-1.5 min-w-0 flex-1">
                          <span
                            style={
                              isSelected
                                ? {
                                    backgroundColor: palette.bg,
                                    color: palette.fg,
                                  }
                                : undefined
                            }
                            className={`w-[30px] h-[18px] rounded-[5px] text-[9.5px] font-extrabold tracking-tight flex items-center justify-center shrink-0 tabular-nums transition-colors ${
                              isSelected ? "" : posBadgeClass(scaled20, dark)
                            }`}
                          >
                            {item.code}
                          </span>
                          <span
                            className="text-[11.5px] font-medium ink-primary truncate"
                            title={`${item.labelVi}${
                              f.name !== item.labelVi ? ` (${f.name})` : ""
                            }`}
                          >
                            {item.labelVi}
                          </span>
                          {f.isReadOnly && (
                            <Lock className="w-2.5 h-2.5 ink-muted shrink-0" />
                          )}
                          {renderMicroVaultFreeze(f, rawVal, false)}
                        </div>

                        {/* Slim Interactive Click/Drag Color Proficiency Bar */}
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setSelectedStableKey(f.stableKey);
                            if (f.isReadOnly) return;
                            try {
                              e.currentTarget.setPointerCapture(e.pointerId);
                            } catch {
                              // Ignore synthetic pointer events
                            }
                            const nextVal = computeBarValue(e);
                            barScrubFieldIdRef.current = f.id;
                            sliderDragRef.current = {
                              field: f,
                              stableKey: f.stableKey,
                              value: String(nextVal),
                            };
                            setSliderDrag({
                              stableKey: f.stableKey,
                              value: String(nextVal),
                            });
                          }}
                          onPointerMove={(e) => {
                            if (
                              f.isReadOnly ||
                              barScrubFieldIdRef.current !== f.id
                            ) {
                              return;
                            }
                            if ((e.buttons & 1) === 0) return;
                            const nextVal = computeBarValue(e);
                            const nextStr = String(nextVal);
                            if (sliderDragRef.current?.value !== nextStr) {
                              sliderDragRef.current = {
                                field: f,
                                stableKey: f.stableKey,
                                value: nextStr,
                              };
                              setSliderDrag({
                                stableKey: f.stableKey,
                                value: nextStr,
                              });
                            }
                          }}
                          onPointerUp={(e) => {
                            if (
                              f.isReadOnly ||
                              barScrubFieldIdRef.current !== f.id
                            ) {
                              return;
                            }
                            e.stopPropagation();
                            const finalVal = computeBarValue(e);
                            const finalStr = String(finalVal);
                            barScrubFieldIdRef.current = null;
                            sliderDragRef.current = null;
                            setSliderDrag(null);
                            if (finalStr !== getCommittedRaw(f)) {
                              editedInputRef.current.delete(f.stableKey);
                              onChange(f, finalStr);
                            }
                          }}
                          onPointerCancel={() => {
                            if (barScrubFieldIdRef.current === f.id) {
                              barScrubFieldIdRef.current = null;
                              sliderDragRef.current = null;
                              setSliderDrag(null);
                            }
                          }}
                          title={
                            f.isReadOnly
                              ? `${clampedNum}/${maxVal}`
                              : `Bấm hoặc kéo trực tiếp (${minVal}–${maxVal})`
                          }
                          className={`w-[38px] xl:w-[64px] shrink-0 py-1.5 touch-none ${
                            f.isReadOnly ? "" : "cursor-ew-resize"
                          }`}
                        >
                          <div className="h-1.5 rounded-full overflow-hidden surface-well">
                            <div
                              className={`h-full rounded-full ${
                                isScrubbingThis
                                  ? ""
                                  : "transition-all duration-100"
                              }`}
                              style={{
                                width: `${pct}%`,
                                backgroundColor: palette.bar,
                              }}
                            />
                          </div>
                        </div>

                        {/* Quick −/+ Steppers & Direct Editable Numeric Input */}
                        <div className="flex items-center gap-0.5 shrink-0">
                          {!f.isReadOnly && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedStableKey(f.stableKey);
                                editedInputRef.current.delete(f.stableKey);
                                const next = Math.max(minVal, clampedNum - step);
                                if (String(next) !== getCommittedRaw(f)) {
                                  onChange(f, String(next));
                                }
                              }}
                              aria-label={`Giảm ${item.labelVi}`}
                              className="btn-ghost w-4 h-4 rounded-[5px] flex items-center justify-center opacity-55 group-hover:opacity-100 focus:opacity-100 transition cursor-pointer"
                            >
                              <Minus className="w-2.5 h-2.5" />
                            </button>
                          )}
                          <input
                            type="text"
                            inputMode="numeric"
                            disabled={f.isReadOnly}
                            value={rawVal}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedStableKey(f.stableKey);
                            }}
                            onFocus={() => {
                              focusedInputKeyRef.current = f.stableKey;
                              setSelectedStableKey(f.stableKey);
                            }}
                            onChange={(e) => {
                              if (f.isReadOnly) return;
                              const nextRaw = e.target.value;
                              if (!/^-?\d*$/.test(nextRaw)) return;
                              if (!editedInputRef.current.has(f.stableKey)) {
                                editedInputRef.current.set(
                                  f.stableKey,
                                  getCommittedRaw(f)
                                );
                              }
                              onChange(f, nextRaw);
                            }}
                            onKeyDown={(e) => {
                              if (
                                e.nativeEvent.isComposing ||
                                e.keyCode === 229
                              ) {
                                return;
                              }
                              if (e.key === "Enter") {
                                e.preventDefault();
                                e.currentTarget.blur();
                              }
                            }}
                            onBlur={() => {
                              if (focusedInputKeyRef.current === f.stableKey) {
                                focusedInputKeyRef.current = null;
                              }
                              if (
                                f.isReadOnly ||
                                (drafts[f.id] === undefined &&
                                  !editedInputRef.current.has(f.stableKey))
                              ) {
                                return;
                              }
                              const fallback =
                                editedInputRef.current.get(f.stableKey) ??
                                f.value;
                              editedInputRef.current.delete(f.stableKey);
                              const trimmed = rawVal.trim();
                              const n = parseInt(trimmed, 10);
                              if (
                                trimmed === "" ||
                                trimmed === "-" ||
                                Number.isNaN(n)
                              ) {
                                if (fallback !== rawVal) onChange(f, fallback);
                              } else {
                                const clamped = Math.max(
                                  minVal,
                                  Math.min(maxVal, n)
                                );
                                if (String(clamped) !== rawVal) {
                                  onChange(f, String(clamped));
                                }
                              }
                            }}
                            className={`w-7 h-5 text-center text-[12px] font-bold tabular-nums rounded-[5px] bg-transparent outline-none focus:bg-[var(--bg-well)] transition ${posNumTone(
                              scaled20,
                              dark
                            )} disabled:opacity-60`}
                          />
                          {!f.isReadOnly && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedStableKey(f.stableKey);
                                editedInputRef.current.delete(f.stableKey);
                                const next = Math.min(maxVal, clampedNum + step);
                                if (String(next) !== getCommittedRaw(f)) {
                                  onChange(f, String(next));
                                }
                              }}
                              aria-label={`Tăng ${item.labelVi}`}
                              className="btn-ghost w-4 h-4 rounded-[5px] flex items-center justify-center opacity-55 group-hover:opacity-100 focus:opacity-100 transition cursor-pointer"
                            >
                              <Plus className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Anchored Tactical Line Summary Footer */}
              {metricItems.length > 0 && (
                <div
                  className="mt-auto px-3 py-1.5 flex items-center justify-between gap-2 text-[10px] ink-muted tabular-nums"
                  style={{ backgroundColor: "var(--bg-row-alt)" }}
                >
                  <span>
                    Thuần thục: {lineNaturalCount}/{metricItems.length}
                  </span>
                  <span className="font-semibold ink-secondary">
                    TB {lineAvg.toFixed(1)}
                  </span>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
