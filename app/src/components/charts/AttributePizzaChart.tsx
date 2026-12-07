import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { EntityResponse, FieldItem } from "../../types";
import { isCorePlayerAttr20, isGoalkeeperEntity } from "../../utils/fieldMeta";
import { normalizeSearch } from "../../utils/text";

export type PizzaSectorId =
  | "attack"
  | "creation"
  | "defense"
  | "gk_stop"
  | "gk_dist"
  | "gk_read";

export interface PizzaSectorMeta {
  id: PizzaSectorId;
  label: string;
  shortLabel: string;
  color: string;
  inkLight: string;
  textDark: string;
  textLight: string;
  pillDark: string;
  pillLight: string;
}

export interface PizzaSliceDatum {
  key: string;
  label: string;
  shortLabel: string;
  sectorId: PizzaSectorId;
  sectorLabel: string;
  color: string;
  inkLight: string;
  rawValue: number;
  percentile: number; // 1..99
  compareRawValue?: number;
  comparePercentile?: number;
}

export type PizzaCohortEntry =
  | EntityResponse
  | {
      attrValues?: Record<string, number>;
      isGoalkeeper?: boolean;
      position?: string;
    };

export interface AttributePizzaChartProps {
  entity?: EntityResponse | null;
  getValue?: (f: FieldItem) => string;
  attrValues?: Record<string, number>;
  isGoalkeeper?: boolean;
  forceRole?: "gk" | "outfield";
  cohort?: PizzaCohortEntry[];
  cohortLabel?: string;
  compareEntity?: EntityResponse | null;
  compareGetValue?: (f: FieldItem) => string;
  compareName?: string;
  playerName?: string;
  size?: number;
  dark: boolean;
  showLegend?: boolean;
  showBreakdown?: boolean;
  showCompareOverlay?: boolean;
  highlightedSliceIndex?: number;
  onHoverSlice?: (idx: number) => void;
}

interface SliceSpec {
  key: string;
  label: string;
  shortLabel: string;
  sectorId: PizzaSectorId;
  matchRx: RegExp;
  attrKeys: readonly string[];
  fallback?: {
    key: string;
    label: string;
    shortLabel: string;
    matchRx: RegExp;
    attrKeys: readonly string[];
  };
}

const SECTORS: Readonly<Record<PizzaSectorId, PizzaSectorMeta>> = {
  attack: {
    id: "attack",
    label: "Tấn công",
    shortLabel: "Tấn công",
    color: "#fb7185",
    inkLight: "#e11d48",
    textDark: "text-rose-300",
    textLight: "text-rose-700",
    pillDark: "bg-rose-400/16 text-rose-300",
    pillLight: "bg-rose-500/14 text-rose-700",
  },
  creation: {
    id: "creation",
    label: "Kiến tạo & Kỹ thuật",
    shortLabel: "Kiến tạo & KT",
    color: "#38bdf8",
    inkLight: "#0284c7",
    textDark: "text-sky-300",
    textLight: "text-sky-700",
    pillDark: "bg-sky-400/16 text-sky-300",
    pillLight: "bg-sky-500/14 text-sky-700",
  },
  defense: {
    id: "defense",
    label: "Phòng ngự & Thể chất",
    shortLabel: "Phòng ngự & TC",
    color: "#22d36b",
    inkLight: "#15803d",
    textDark: "text-emerald-300",
    textLight: "text-emerald-700",
    pillDark: "bg-emerald-400/16 text-emerald-300",
    pillLight: "bg-emerald-500/14 text-emerald-700",
  },
  gk_stop: {
    id: "gk_stop",
    label: "Cản phá",
    shortLabel: "Cản phá",
    color: "#fb7185",
    inkLight: "#e11d48",
    textDark: "text-rose-300",
    textLight: "text-rose-700",
    pillDark: "bg-rose-400/16 text-rose-300",
    pillLight: "bg-rose-500/14 text-rose-700",
  },
  gk_dist: {
    id: "gk_dist",
    label: "Làm chủ & Phân phối",
    shortLabel: "Làm chủ & PP",
    color: "#38bdf8",
    inkLight: "#0284c7",
    textDark: "text-sky-300",
    textLight: "text-sky-700",
    pillDark: "bg-sky-400/16 text-sky-300",
    pillLight: "bg-sky-500/14 text-sky-700",
  },
  gk_read: {
    id: "gk_read",
    label: "Đọc tình huống",
    shortLabel: "Đọc tình huống",
    color: "#22d36b",
    inkLight: "#15803d",
    textDark: "text-emerald-300",
    textLight: "text-emerald-700",
    pillDark: "bg-emerald-400/16 text-emerald-300",
    pillLight: "bg-emerald-500/14 text-emerald-700",
  },
};

const OUTFIELD_SPECS: readonly SliceSpec[] = [
  // Tấn công (#fb7185)
  {
    key: "Finishing",
    label: "Dứt điểm",
    shortLabel: "Dứt điểm",
    sectorId: "attack",
    matchRx: /^(dut diem|finishing)$/i,
    attrKeys: ["finishing"],
  },
  {
    key: "Composure",
    label: "Bình tĩnh",
    shortLabel: "Bình tĩnh",
    sectorId: "attack",
    matchRx: /^(binh tinh|composure)$/i,
    attrKeys: ["composure"],
  },
  {
    key: "OffTheBall",
    label: "Di chuyển không bóng",
    shortLabel: "Chạy chỗ",
    sectorId: "attack",
    matchRx: /^(di chuyen khong bong|chay cho|off the ball|offtheball|movement)$/i,
    attrKeys: ["offtheball", "movement"],
  },
  {
    key: "Dribbling",
    label: "Rê bóng",
    shortLabel: "Rê bóng",
    sectorId: "attack",
    matchRx: /^(re bong|dribbling)$/i,
    attrKeys: ["dribbling"],
    fallback: {
      key: "LongShots",
      label: "Sút xa",
      shortLabel: "Sút xa",
      matchRx: /^(sut xa|long shots|longshots)$/i,
      attrKeys: ["longshots"],
    },
  },
  // Kiến tạo & Kỹ thuật (#38bdf8)
  {
    key: "Passing",
    label: "Chuyền bóng",
    shortLabel: "Chuyền bóng",
    sectorId: "creation",
    matchRx: /^(chuyen bong|passing)$/i,
    attrKeys: ["passing"],
  },
  {
    key: "Vision",
    label: "Tầm nhìn",
    shortLabel: "Tầm nhìn",
    sectorId: "creation",
    matchRx: /^(tam nhin|vision)$/i,
    attrKeys: ["vision"],
  },
  {
    key: "FirstTouch",
    label: "Bước một",
    shortLabel: "Bước một",
    sectorId: "creation",
    matchRx: /^(buoc mot|first touch|firsttouch)$/i,
    attrKeys: ["firsttouch"],
  },
  {
    key: "Technique",
    label: "Kỹ thuật",
    shortLabel: "Kỹ thuật",
    sectorId: "creation",
    matchRx: /^(ky thuat|technique)$/i,
    attrKeys: ["technique"],
  },
  // Phòng ngự & Thể chất (#22d36b)
  {
    key: "Tackling",
    label: "Tắc bóng",
    shortLabel: "Tắc bóng",
    sectorId: "defense",
    matchRx: /^(tac bong|xoac bong|tackling)$/i,
    attrKeys: ["tackling"],
  },
  {
    key: "Positioning",
    label: "Chọn vị trí",
    shortLabel: "Chọn vị trí",
    sectorId: "defense",
    matchRx: /^(chon vi tri|positioning)$/i,
    attrKeys: ["positioning"],
  },
  {
    key: "Pace",
    label: "Tốc độ",
    shortLabel: "Tốc độ",
    sectorId: "defense",
    matchRx: /^(toc do|pace)$/i,
    attrKeys: ["pace"],
  },
  {
    key: "Stamina",
    label: "Sức bền",
    shortLabel: "Sức bền",
    sectorId: "defense",
    matchRx: /^(suc ben|the luc|stamina)$/i,
    attrKeys: ["stamina"],
    fallback: {
      key: "WorkRate",
      label: "Năng nổ",
      shortLabel: "Năng nổ",
      matchRx: /^(nang no|can cu|cham chi|work rate|workrate)$/i,
      attrKeys: ["workrate"],
    },
  },
];

const GK_SPECS: readonly SliceSpec[] = [
  // Cản phá (#fb7185)
  {
    key: "Reflexes",
    label: "Phản xạ",
    shortLabel: "Phản xạ",
    sectorId: "gk_stop",
    matchRx: /^(phan xa|reflexes)$/i,
    attrKeys: ["reflexes"],
  },
  {
    key: "OneOnOnes",
    label: "1 đối 1",
    shortLabel: "1 đối 1",
    sectorId: "gk_stop",
    matchRx: /^(1 doi 1|mot doi mot|doi mat|one on ones|oneonones)$/i,
    attrKeys: ["oneonones"],
  },
  {
    key: "Handling",
    label: "Bắt bóng",
    shortLabel: "Bắt bóng",
    sectorId: "gk_stop",
    matchRx: /^(bat bong|handling)$/i,
    attrKeys: ["handling"],
  },
  {
    key: "Agility",
    label: "Linh hoạt",
    shortLabel: "Linh hoạt",
    sectorId: "gk_stop",
    matchRx: /^(linh hoat|kheo leo|agility)$/i,
    attrKeys: ["agility"],
  },
  // Làm chủ & Phân phối (#38bdf8)
  {
    key: "CommandOfArea",
    label: "Chỉ huy vòng cấm",
    shortLabel: "Chỉ huy VC",
    sectorId: "gk_dist",
    matchRx: /^(chi huy vong cam|command of area|commandofarea)$/i,
    attrKeys: ["commandofarea"],
  },
  {
    key: "AerialReach",
    label: "Tầm với trên không",
    shortLabel: "Bóng bổng",
    sectorId: "gk_dist",
    matchRx: /^(xu ly bong bong|tam voi tren khong|tam voi|aerial reach|aerialreach)$/i,
    attrKeys: ["aerialreach"],
  },
  {
    key: "Kicking",
    label: "Phát bóng",
    shortLabel: "Phát bóng",
    sectorId: "gk_dist",
    matchRx: /^(phat bong|kicking)$/i,
    attrKeys: ["kicking"],
  },
  {
    key: "Throwing",
    label: "Ném bóng",
    shortLabel: "Ném bóng",
    sectorId: "gk_dist",
    matchRx: /^(nem bong|throwing)$/i,
    attrKeys: ["throwing"],
  },
  // Đọc tình huống (#22d36b)
  {
    key: "Communication",
    label: "Giao tiếp",
    shortLabel: "Giao tiếp",
    sectorId: "gk_read",
    matchRx: /^(giao tiep|communication)$/i,
    attrKeys: ["communication"],
  },
  {
    key: "Anticipation",
    label: "Phán đoán",
    shortLabel: "Phán đoán",
    sectorId: "gk_read",
    matchRx: /^(phan doan|anticipation)$/i,
    attrKeys: ["anticipation"],
  },
  {
    key: "Positioning",
    label: "Chọn vị trí",
    shortLabel: "Chọn vị trí",
    sectorId: "gk_read",
    matchRx: /^(chon vi tri|positioning)$/i,
    attrKeys: ["positioning"],
  },
  {
    key: "Concentration",
    label: "Tập trung",
    shortLabel: "Tập trung",
    sectorId: "gk_read",
    matchRx: /^(tap trung|concentration)$/i,
    attrKeys: ["concentration"],
  },
];

// Calibrated FM27 1..20 -> 5..99th percentile curve
const FM27_BENCHMARK_CURVE: readonly number[] = [
  1,  // 0
  5,  // 1
  7,  // 2
  10, // 3
  14, // 4
  19, // 5
  25, // 6
  32, // 7
  40, // 8
  48, // 9
  56, // 10
  63, // 11
  70, // 12
  76, // 13
  82, // 14
  87, // 15
  91, // 16
  94, // 17
  96, // 18
  98, // 19
  99, // 20
];

export function benchmarkPercentile(attrVal: number): number {
  if (!Number.isFinite(attrVal) || attrVal <= 0) return 1;
  const clamped = Math.max(0, Math.min(20, attrVal));
  const lo = Math.floor(clamped);
  const hi = Math.min(20, lo + 1);
  const frac = clamped - lo;
  const interp =
    FM27_BENCHMARK_CURVE[lo] +
    (FM27_BENCHMARK_CURVE[hi] - FM27_BENCHMARK_CURVE[lo]) * frac;
  return Math.max(1, Math.min(99, Math.round(interp)));
}

export function cohortPercentile(val: number, distribution: number[]): number {
  const n = distribution.length;
  if (n === 0) return benchmarkPercentile(val);
  let below = 0;
  let equal = 0;
  for (const v of distribution) {
    if (v < val) below += 1;
    else if (v === val) equal += 1;
  }
  const rank = (below + 0.5 * equal) / n;
  return Math.max(1, Math.min(99, Math.round(rank * 98) + 1));
}

function isEntityResponse(entry: PizzaCohortEntry): entry is EntityResponse {
  return "fields" in entry && Array.isArray(entry.fields);
}

function isCohortEntryGk(entry: PizzaCohortEntry): boolean {
  if (isEntityResponse(entry)) return isGoalkeeperEntity(entry);
  if (typeof entry.isGoalkeeper === "boolean") return entry.isGoalkeeper;
  const norm = normalizeSearch(entry.position || "");
  return /\b(gk|tm|goalkeeper|thu mon)\b/i.test(norm);
}

function normalizeAttrKey(raw: string): string {
  return (raw ?? "")
    .replace(/^Attribute/i, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toLowerCase();
}

function readAttrFromEntity(
  entity: EntityResponse,
  spec: { matchRx: RegExp; attrKeys: readonly string[] },
  getValue?: (f: FieldItem) => string
): number | null {
  const fields = entity.fields ?? [];
  const reader = getValue ?? ((f: FieldItem) => f.value);

  for (const f of fields) {
    if (!isCorePlayerAttr20(f)) continue;
    if (/(chi so an|hidden)/i.test(normalizeSearch(f.path))) continue;
    const normName = normalizeSearch(f.name);
    if (spec.matchRx.test(normName)) {
      const parsed = parseFloat(reader(f) || "");
      if (Number.isFinite(parsed)) {
        return Math.max(1, Math.min(20, Math.round(parsed)));
      }
    }
  }

  // Fallback scan on un-enriched number fields (1..20) excluding positions/hidden/staff
  for (const f of fields) {
    if (f.kind !== "number") continue;
    if (f.max !== undefined && f.max > 20) continue;
    const normPath = normalizeSearch(f.path);
    if (/(chi so an|hidden|vi tri|position|huan luyen|coaching|nhan vien|staff)/i.test(normPath)) {
      continue;
    }
    const normName = normalizeSearch(f.name);
    if (spec.matchRx.test(normName)) {
      const parsed = parseFloat(reader(f) || "");
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 20) {
        return Math.max(1, Math.min(20, Math.round(parsed)));
      }
    }
  }

  return null;
}

function readAttrFromMap(
  map: Record<string, number>,
  spec: { attrKeys: readonly string[]; matchRx: RegExp }
): number | null {
  for (const [k, v] of Object.entries(map)) {
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    const normK = normalizeAttrKey(k);
    if (spec.attrKeys.includes(normK) || spec.matchRx.test(normalizeSearch(k))) {
      return Math.max(1, Math.min(20, Math.round(v)));
    }
  }
  return null;
}

function resolveSliceValue(
  source: { entity?: EntityResponse | null; getValue?: (f: FieldItem) => string; attrValues?: Record<string, number> },
  spec: SliceSpec
): { value: number | null; usedFallback: boolean } {
  let primary: number | null = null;
  if (source.entity) {
    primary = readAttrFromEntity(source.entity, spec, source.getValue);
  }
  if (primary === null && source.attrValues) {
    primary = readAttrFromMap(source.attrValues, spec);
  }
  if (primary !== null) return { value: primary, usedFallback: false };

  if (spec.fallback) {
    let fb: number | null = null;
    if (source.entity) {
      fb = readAttrFromEntity(source.entity, spec.fallback, source.getValue);
    }
    if (fb === null && source.attrValues) {
      fb = readAttrFromMap(source.attrValues, spec.fallback);
    }
    if (fb !== null) return { value: fb, usedFallback: true };
  }
  return { value: null, usedFallback: false };
}

export function computePizzaData(params: {
  entity?: EntityResponse | null;
  getValue?: (f: FieldItem) => string;
  attrValues?: Record<string, number>;
  isGoalkeeper?: boolean;
  forceRole?: "gk" | "outfield";
  cohort?: PizzaCohortEntry[];
  compareEntity?: EntityResponse | null;
  compareGetValue?: (f: FieldItem) => string;
}): {
  isGk: boolean;
  slices: PizzaSliceDatum[];
  sectors: PizzaSectorMeta[];
  usingCohort: boolean;
  cohortSize: number;
  avgPercentile: number;
  avgRaw: number;
} {
  const {
    entity,
    getValue,
    attrValues,
    isGoalkeeper,
    forceRole,
    cohort,
    compareEntity,
    compareGetValue,
  } = params;

  const isGk = forceRole
    ? forceRole === "gk"
    : typeof isGoalkeeper === "boolean"
    ? isGoalkeeper
    : entity
    ? isGoalkeeperEntity(entity)
    : false;

  const specs = isGk ? GK_SPECS : OUTFIELD_SPECS;
  const sectorIds: PizzaSectorId[] = isGk
    ? ["gk_stop", "gk_dist", "gk_read"]
    : ["attack", "creation", "defense"];
  const sectors = sectorIds.map((id) => SECTORS[id]);

  // Build cohort value pools per slice key when cohort has >= 5 same-role players with attribute data
  const sameRoleCohort = (cohort ?? []).filter((entry) => {
    const hasData = isEntityResponse(entry)
      ? entry.fields.length > 0
      : Boolean(entry.attrValues && Object.keys(entry.attrValues).length > 0);
    if (!hasData) return false;
    return isCohortEntryGk(entry) === isGk;
  });

  const cohortPools = new Map<string, number[]>();
  if (sameRoleCohort.length >= 5) {
    for (const spec of specs) {
      const vals: number[] = [];
      for (const entry of sameRoleCohort) {
        const res = resolveSliceValue(
          isEntityResponse(entry) ? { entity: entry } : { attrValues: entry.attrValues },
          spec
        );
        if (res.value !== null) vals.push(res.value);
      }
      if (vals.length >= 5) {
        cohortPools.set(spec.key, vals);
      }
    }
  }

  const usingCohort = cohortPools.size >= 8;

  const slices: PizzaSliceDatum[] = specs.map((spec) => {
    const sector = SECTORS[spec.sectorId];
    const resolved = resolveSliceValue({ entity, getValue, attrValues }, spec);
    const activeMeta =
      resolved.usedFallback && spec.fallback ? spec.fallback : spec;
    const rawValue = resolved.value ?? 0;

    const pool = usingCohort ? cohortPools.get(spec.key) : undefined;
    const percentile =
      rawValue <= 0
        ? 1
        : pool && pool.length >= 5
        ? cohortPercentile(rawValue, pool)
        : benchmarkPercentile(rawValue);

    let compareRawValue: number | undefined;
    let comparePercentile: number | undefined;
    if (compareEntity) {
      const cmpRes = resolveSliceValue(
        { entity: compareEntity, getValue: compareGetValue },
        spec
      );
      if (cmpRes.value !== null) {
        compareRawValue = cmpRes.value;
        comparePercentile =
          pool && pool.length >= 5
            ? cohortPercentile(cmpRes.value, pool)
            : benchmarkPercentile(cmpRes.value);
      }
    }

    return {
      key: activeMeta.key,
      label: activeMeta.label,
      shortLabel: activeMeta.shortLabel,
      sectorId: spec.sectorId,
      sectorLabel: sector.label,
      color: sector.color,
      inkLight: sector.inkLight,
      rawValue,
      percentile,
      compareRawValue,
      comparePercentile,
    };
  });

  const validSlices = slices.filter((s) => s.rawValue > 0);
  const avgPercentile =
    validSlices.length > 0
      ? Math.round(
          validSlices.reduce((sum, s) => sum + s.percentile, 0) / validSlices.length
        )
      : 0;
  const avgRaw =
    validSlices.length > 0
      ? validSlices.reduce((sum, s) => sum + s.rawValue, 0) / validSlices.length
      : 0;

  return {
    isGk,
    slices,
    sectors,
    usingCohort,
    cohortSize: sameRoleCohort.length,
    avgPercentile,
    avgRaw,
  };
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + Math.cos(rad) * r,
    y: cy + Math.sin(rad) * r,
  };
}

function buildWedgePath(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number
): string {
  const safeOuter = Math.max(innerR + 2, outerR);
  const pOuterStart = polarToCartesian(cx, cy, safeOuter, startDeg);
  const pOuterEnd = polarToCartesian(cx, cy, safeOuter, endDeg);
  const pInnerEnd = polarToCartesian(cx, cy, innerR, endDeg);
  const pInnerStart = polarToCartesian(cx, cy, innerR, startDeg);

  return [
    `M ${pOuterStart.x.toFixed(2)} ${pOuterStart.y.toFixed(2)}`,
    `A ${safeOuter.toFixed(2)} ${safeOuter.toFixed(2)} 0 0 1 ${pOuterEnd.x.toFixed(2)} ${pOuterEnd.y.toFixed(2)}`,
    `L ${pInnerEnd.x.toFixed(2)} ${pInnerEnd.y.toFixed(2)}`,
    `A ${innerR.toFixed(2)} ${innerR.toFixed(2)} 0 0 0 ${pInnerStart.x.toFixed(2)} ${pInnerStart.y.toFixed(2)}`,
    "Z",
  ].join(" ");
}

function buildArcPath(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number
): string {
  const p0 = polarToCartesian(cx, cy, r, startDeg);
  const p1 = polarToCartesian(cx, cy, r, endDeg);
  return `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} A ${r.toFixed(2)} ${r.toFixed(2)} 0 0 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
}

interface SliceTooltipPos {
  slice: PizzaSliceDatum;
  left: number;
  top?: number;
  bottom?: number;
  accent?: string;
}

export const AttributePizzaChart: React.FC<AttributePizzaChartProps> = React.memo(({
  entity,
  getValue,
  attrValues,
  isGoalkeeper,
  forceRole,
  cohort,
  cohortLabel = "So với đội hình",
  compareEntity,
  compareGetValue,
  compareName,
  playerName,
  size = 300,
  dark,
  showLegend = true,
  showBreakdown = false,
  showCompareOverlay = false,
  highlightedSliceIndex,
  onHoverSlice,
}) => {
  const uid = useId().replace(/:/g, "");
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [localHoverIdx, setLocalHoverIdx] = useState<number>(-1);
  const [tooltip, setTooltip] = useState<SliceTooltipPos | null>(null);

  const activeIdx =
    highlightedSliceIndex !== undefined && highlightedSliceIndex >= 0
      ? highlightedSliceIndex
      : localHoverIdx;

  const data = useMemo(
    () =>
      computePizzaData({
        entity,
        getValue,
        attrValues,
        isGoalkeeper,
        forceRole,
        cohort,
        compareEntity,
        compareGetValue,
      }),
    [
      entity,
      getValue,
      attrValues,
      isGoalkeeper,
      forceRole,
      cohort,
      compareEntity,
      compareGetValue,
    ]
  );

  // Dismiss tooltip cleanly on scroll/resize
  useEffect(() => {
    if (!tooltip) return;
    const dismiss = () => {
      setTooltip(null);
      setLocalHoverIdx(-1);
      onHoverSlice?.(-1);
    };
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [tooltip, onHoverSlice]);

  const handleEnterSlice = useCallback(
    (idx: number, slice: PizzaSliceDatum, el: Element | null) => {
      setLocalHoverIdx(idx);
      onHoverSlice?.(idx);
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const tipW = 224;
      const preferredLeft = rect.left + rect.width / 2 - tipW / 2;
      const left = Math.max(12, Math.min(vw - tipW - 12, preferredLeft));
      const accent =
        wrapperRef.current?.closest("[data-accent]")?.getAttribute("data-accent") ||
        undefined;
      if (rect.top > 165) {
        setTooltip({ slice, left, bottom: vh - rect.top + 8, accent });
      } else {
        setTooltip({ slice, left, top: rect.bottom + 8, accent });
      }
    },
    [onHoverSlice]
  );

  const handleLeaveSlice = useCallback(() => {
    setLocalHoverIdx(-1);
    setTooltip(null);
    onHoverSlice?.(-1);
  }, [onHoverSlice]);

  // SVG Coordinate System (wider viewBox so horizontal Vietnamese labels never clip!)
  const vbW = 468;
  const vbH = 350;
  const cx = vbW / 2;
  const cy = vbH / 2;
  const innerR = 23;
  const maxR = 114;
  const labelR = maxR + 17;
  const padDeg = 0.95;

  const rForPct = (pct: number): number =>
    innerR + (Math.max(1, Math.min(99, pct)) / 100) * (maxR - innerR);

  const ringLevels = [25, 50, 75, 99] as const;
  const groupBoundaryAngles = [-90, 30, 150] as const;

  const svgWidth = Math.round(size * (vbW / vbH));
  const refBadgeText = data.usingCohort
    ? `${cohortLabel} (${data.cohortSize})`
    : "Chuẩn FM27 1–20";

  const sectorBreakdown = useMemo(() => {
    return data.sectors.map((sec) => {
      const items = data.slices
        .map((slice, idx) => ({ slice, idx }))
        .filter((item) => item.slice.sectorId === sec.id);
      const valid = items.filter((item) => item.slice.rawValue > 0);
      const avgPct =
        valid.length > 0
          ? Math.round(
              valid.reduce((sum, item) => sum + item.slice.percentile, 0) / valid.length
            )
          : 0;
      return { sector: sec, items, avgPct };
    });
  }, [data.sectors, data.slices]);

  return (
    <div
      ref={wrapperRef}
      className={
        showBreakdown
          ? "grid grid-cols-1 lg:grid-cols-[minmax(0,390px)_minmax(0,1fr)] gap-3 items-center min-w-0 w-full"
          : "flex flex-col items-center min-w-0 w-full"
      }
    >
      {/* Left / Main Radial Pizza SVG + Compact Legend */}
      <div className="flex flex-col items-center gap-2 min-w-0 w-full">
        <div
          className="relative flex items-center justify-center w-full select-none"
          style={{ maxWidth: svgWidth }}
        >
          <svg
            viewBox={`0 0 ${vbW} ${vbH}`}
            className="w-full h-auto block overflow-visible"
            role="img"
            aria-label={`Biểu đồ Pizza 12 chỉ số phân vị của ${
              playerName || entity?.name || "cầu thủ"
            }`}
            onMouseLeave={handleLeaveSlice}
          >
            <defs>
              {data.sectors.map((sec) => (
                <radialGradient
                  key={sec.id}
                  id={`pizza-grad-${uid}-${sec.id}`}
                  gradientUnits="userSpaceOnUse"
                  cx={cx}
                  cy={cy}
                  r={maxR}
                >
                  <stop
                    offset="18%"
                    stopColor={sec.color}
                    stopOpacity={dark ? 0.36 : 0.32}
                  />
                  <stop
                    offset="72%"
                    stopColor={sec.color}
                    stopOpacity={dark ? 0.78 : 0.72}
                  />
                  <stop
                    offset="100%"
                    stopColor={sec.color}
                    stopOpacity={dark ? 0.96 : 0.9}
                  />
                </radialGradient>
              ))}
            </defs>

            {/* Full-Radius Translucent Sector Backdrop Wedges */}
            {data.slices.map((slice, i) => {
              const startDeg = -90 + i * 30 + padDeg;
              const endDeg = -90 + (i + 1) * 30 - padDeg;
              const isActive = activeIdx === i;
              return (
                <path
                  key={`bg-${slice.key}`}
                  d={buildWedgePath(cx, cy, innerR, maxR, startDeg, endDeg)}
                  fill={slice.color}
                  fillOpacity={
                    isActive
                      ? dark
                        ? 0.14
                        : 0.13
                      : dark
                      ? 0.055
                      : 0.055
                  }
                  style={{ transition: "fill-opacity 0.16s ease" }}
                />
              );
            })}

            {/* Concentric Hairline Percentile Rings (25, 50, 75, 99) */}
            {ringLevels.map((pct) => {
              const r = rForPct(pct);
              const isOuter = pct === 99;
              return (
                <circle
                  key={`ring-${pct}`}
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill="none"
                  stroke="var(--ink-muted)"
                  strokeOpacity={isOuter ? (dark ? 0.28 : 0.26) : dark ? 0.18 : 0.2}
                  strokeWidth={isOuter ? 0.9 : 0.7}
                  strokeDasharray={isOuter ? undefined : "2.5 3"}
                  style={{ pointerEvents: "none" }}
                />
              );
            })}

            {/* 3 Major Sector Divider Spokes */}
            {groupBoundaryAngles.map((deg) => {
              const p0 = polarToCartesian(cx, cy, innerR, deg);
              const p1 = polarToCartesian(cx, cy, maxR + 4, deg);
              return (
                <line
                  key={`grp-${deg}`}
                  x1={p0.x}
                  y1={p0.y}
                  x2={p1.x}
                  y2={p1.y}
                  stroke="var(--ink-muted)"
                  strokeOpacity={dark ? 0.34 : 0.3}
                  strokeWidth={1.1}
                  style={{ pointerEvents: "none" }}
                />
              );
            })}

            {/* 12 Interactive Data Pizza Slices */}
            {data.slices.map((slice, i) => {
              const startDeg = -90 + i * 30 + padDeg;
              const endDeg = -90 + (i + 1) * 30 - padDeg;
              const midDeg = -90 + i * 30 + 15;
              const isActive = activeIdx === i;
              const isDimmed = activeIdx >= 0 && !isActive;

              const baseOuterR = rForPct(slice.percentile);
              const activeOuterR = isActive ? Math.min(maxR + 2.5, baseOuterR + 2.5) : baseOuterR;

              // Place tip value badge cleanly near tip without colliding with center hub or neighbors
              const badgeR = Math.min(
                maxR - 8,
                Math.max(48, baseOuterR >= 64 ? baseOuterR - 13 : baseOuterR + 13)
              );
              const badgePt = polarToCartesian(cx, cy, badgeR, midDeg);

              // Outer Vietnamese label position with crisp left/right anchor alignment
              const labelPt = polarToCartesian(cx, cy, labelR, midDeg);
              const cosMid = Math.cos((midDeg * Math.PI) / 180);
              const sinMid = Math.sin((midDeg * Math.PI) / 180);
              const textAnchor: "start" | "end" | "middle" =
                cosMid > 0.14 ? "start" : cosMid < -0.14 ? "end" : "middle";
              const dyOffset = sinMid < -0.82 ? -2 : sinMid > 0.82 ? 8 : 3.5;

              const showCmpArc =
                slice.comparePercentile !== undefined &&
                (showCompareOverlay || isActive);

              return (
                <g
                  key={slice.key}
                  className="cursor-pointer outline-none"
                  style={{
                    opacity: isDimmed ? 0.45 : 1,
                    transition: "opacity 0.16s ease",
                  }}
                  onMouseEnter={(e) => handleEnterSlice(i, slice, e.currentTarget)}
                  onMouseLeave={handleLeaveSlice}
                >
                  {/* Full-wedge invisible hit target so short slices are equally easy to hover */}
                  <path
                    d={buildWedgePath(cx, cy, innerR, maxR + 6, startDeg, endDeg)}
                    fill="transparent"
                  />

                  {/* Colored Percentile Wedge */}
                  {slice.rawValue > 0 && (
                    <path
                      d={buildWedgePath(cx, cy, innerR, activeOuterR, startDeg, endDeg)}
                      fill={`url(#pizza-grad-${uid}-${slice.sectorId})`}
                      stroke={slice.color}
                      strokeOpacity={isActive ? 1 : 0.72}
                      strokeWidth={isActive ? 1.5 : 0.85}
                      style={{ transition: "all 0.22s cubic-bezier(0.22, 1, 0.36, 1)" }}
                    />
                  )}

                  {/* Optional Comparison Opponent Arc Marker */}
                  {showCmpArc && slice.comparePercentile !== undefined && (
                    <path
                      d={buildArcPath(
                        cx,
                        cy,
                        rForPct(slice.comparePercentile),
                        startDeg + 1,
                        endDeg - 1
                      )}
                      fill="none"
                      stroke="var(--ink-primary)"
                      strokeOpacity={isActive ? 0.92 : 0.55}
                      strokeWidth={isActive ? 2 : 1.35}
                      strokeLinecap="round"
                      strokeDasharray={isActive ? undefined : "3 2"}
                      style={{ pointerEvents: "none" }}
                    />
                  )}

                  {/* Percentile Value Badge near Slice Tip */}
                  <g style={{ pointerEvents: "none" }}>
                    <rect
                      x={badgePt.x - 10}
                      y={badgePt.y - 6.5}
                      width={20}
                      height={13}
                      rx={4.5}
                      fill="var(--bg-card)"
                      fillOpacity={isActive ? 0.98 : dark ? 0.88 : 0.92}
                    />
                    <text
                      x={badgePt.x}
                      y={badgePt.y + 3.2}
                      textAnchor="middle"
                      fontSize={8.8}
                      fontWeight={800}
                      fill={
                        isActive
                          ? dark
                            ? slice.color
                            : slice.inkLight
                          : "var(--ink-primary)"
                      }
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {slice.rawValue > 0 ? slice.percentile : "—"}
                    </text>
                  </g>

                  {/* Crisp Outer Attribute Label */}
                  <text
                    x={labelPt.x}
                    y={labelPt.y + dyOffset}
                    textAnchor={textAnchor}
                    fontSize={isActive ? 10.6 : 10}
                    fontWeight={isActive ? 800 : 600}
                    fill={
                      isActive
                        ? dark
                          ? slice.color
                          : slice.inkLight
                        : "var(--ink-secondary)"
                    }
                    style={{ transition: "fill 0.15s ease" }}
                  >
                    {slice.shortLabel}
                  </text>
                </g>
              );
            })}

            {/* Concentric Ring Numeric Scale Labels along Top Vertical Spoke */}
            {ringLevels.map((pct) => {
              const r = rForPct(pct);
              return (
                <text
                  key={`rlbl-${pct}`}
                  x={cx}
                  y={cy - r + 2.5}
                  textAnchor="middle"
                  fontSize={7.3}
                  fontWeight={700}
                  fill="var(--ink-muted)"
                  stroke="var(--bg-well)"
                  strokeWidth={2.6}
                  paintOrder="stroke"
                  style={{
                    fontFamily: "var(--font-mono)",
                    fontVariantNumeric: "tabular-nums",
                    pointerEvents: "none",
                  }}
                >
                  {pct}
                </text>
              );
            })}

            {/* Center Hub Medallion (Average Percentile) */}
            <g style={{ pointerEvents: "none" }}>
              <circle cx={cx} cy={cy} r={innerR} fill="var(--bg-card)" />
              <circle
                cx={cx}
                cy={cy}
                r={innerR - 0.5}
                fill="none"
                stroke="var(--ink-muted)"
                strokeOpacity={0.22}
                strokeWidth={0.9}
              />
              <text
                x={cx}
                y={cy - 2}
                textAnchor="middle"
                fontSize={11.5}
                fontWeight={800}
                fill="var(--ink-primary)"
                style={{
                  fontFamily: "var(--font-mono)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {data.avgPercentile > 0 ? `P${data.avgPercentile}` : "—"}
              </text>
              <text
                x={cx}
                y={cy + 9}
                textAnchor="middle"
                fontSize={7.5}
                fontWeight={700}
                fill="var(--ink-muted)"
                style={{
                  fontFamily: "var(--font-mono)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {data.avgRaw > 0 ? `${data.avgRaw.toFixed(1)}/20` : "TB"}
              </text>
            </g>
          </svg>
        </div>

        {/* Sector Legend + Reference Calibration Badge */}
        {showLegend && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 text-[10.5px]">
            {data.sectors.map((sec) => (
              <span
                key={sec.id}
                className="surface-card px-2 py-0.5 rounded-md inline-flex items-center gap-1.5 font-semibold ink-secondary"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: sec.color }}
                />
                <span>{sec.shortLabel}</span>
              </span>
            ))}
            <span
              title={
                data.usingCohort
                  ? `Phân vị thực tính theo thứ hạng trong nhóm ${data.cohortSize} cầu thủ cùng tuyến`
                  : "Phân vị chuẩn hóa theo đường cong chỉ số FM27 thang 1–20"
              }
              className="bg-accent-soft text-accent px-2 py-0.5 rounded-md font-semibold tabular-nums"
            >
              {refBadgeText}
            </span>
          </div>
        )}
      </div>

      {/* Optional 3-Sector Interactive Detail Panel (used inside EntityEditor Pizza view) */}
      {showBreakdown && (
        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-2 min-w-0">
          {sectorBreakdown.map(({ sector, items, avgPct }) => (
            <div
              key={sector.id}
              className="surface-card rounded-xl p-2.5 space-y-1.5 min-w-0"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: sector.color }}
                  />
                  <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary truncate">
                    {sector.label}
                  </span>
                </div>
                <span
                  className={`px-1.5 py-0.5 rounded-md font-mono-code text-[10px] font-bold tabular-nums leading-none shrink-0 ${
                    dark ? sector.pillDark : sector.pillLight
                  }`}
                >
                  TB P{avgPct}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-x-3 gap-y-1">
                {items.map(({ slice, idx }) => {
                  const isActive = activeIdx === idx;
                  return (
                    <div
                      key={slice.key}
                      onMouseEnter={() => {
                        setLocalHoverIdx(idx);
                        onHoverSlice?.(idx);
                      }}
                      onMouseLeave={() => {
                        setLocalHoverIdx(-1);
                        onHoverSlice?.(-1);
                      }}
                      className={`rounded-lg px-1.5 py-1 transition cursor-pointer ${
                        isActive ? "surface-elevated" : "hover:bg-[var(--bg-row-hover)]"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px]">
                        <span className="ink-primary font-medium truncate">
                          {slice.shortLabel}
                        </span>
                        <span className="font-mono-code font-bold tabular-nums shrink-0 text-[10.5px]">
                          <span className="ink-primary">
                            {slice.rawValue > 0 ? slice.rawValue : "—"}
                          </span>
                          <span className="ink-muted font-normal ml-1">
                            P{slice.percentile}
                          </span>
                        </span>
                      </div>
                      <div className="h-1 rounded-full surface-well overflow-hidden mt-1">
                        <div
                          className="h-full rounded-full transition-all duration-200"
                          style={{
                            width: `${slice.rawValue > 0 ? slice.percentile : 0}%`,
                            backgroundColor: sector.color,
                            opacity: isActive ? 1 : 0.8,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Floating Tonal Slice Tooltip (Viewport-Safe Portal) */}
      {tooltip &&
        typeof document !== "undefined" &&
        createPortal(
          (() => {
            const { slice } = tooltip;
            const topPct = Math.max(1, 100 - slice.percentile);
            const hasCmp =
              slice.compareRawValue !== undefined &&
              slice.comparePercentile !== undefined;
            const rawDiff = hasCmp ? slice.rawValue - slice.compareRawValue! : 0;
            const pctDiff = hasCmp ? slice.percentile - slice.comparePercentile! : 0;

            return (
              <div
                role="tooltip"
                data-accent={tooltip.accent}
                className={`${
                  dark ? "dark" : ""
                } fixed z-[150] w-[224px] max-w-[calc(100vw-24px)] surface-modal rounded-xl p-2.5 pointer-events-none space-y-2 animate-enter`}
                style={{
                  left: tooltip.left,
                  top: tooltip.top,
                  bottom: tooltip.bottom,
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: slice.color }}
                    />
                    <span className="text-[10px] font-bold uppercase tracking-wider ink-muted truncate">
                      {slice.sectorLabel}
                    </span>
                  </div>
                  <span
                    className="px-1.5 py-0.5 rounded-[5px] text-[10px] font-extrabold font-mono-code tabular-nums shrink-0"
                    style={{
                      backgroundColor: `${slice.color}24`,
                      color: dark ? slice.color : slice.inkLight,
                    }}
                  >
                    P{slice.percentile}
                  </span>
                </div>

                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[12.5px] font-bold ink-primary truncate">
                    {slice.label}
                  </span>
                  <span className="font-mono-code text-[13px] font-extrabold ink-primary tabular-nums shrink-0">
                    {slice.rawValue > 0 ? `${slice.rawValue}/20` : "—"}
                  </span>
                </div>

                <div className="space-y-1">
                  <div className="h-1.5 rounded-full surface-well overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${slice.rawValue > 0 ? slice.percentile : 0}%`,
                        backgroundColor: slice.color,
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[10px] ink-muted tabular-nums">
                    <span>{refBadgeText}</span>
                    <span>Top {topPct}%</span>
                  </div>
                </div>

                {hasCmp && (
                  <div className="surface-well rounded-lg px-2 py-1.5 flex items-center justify-between gap-2 text-[10.5px] tabular-nums">
                    <span className="ink-secondary truncate">
                      vs {compareName || compareEntity?.name || "Đối thủ"}
                    </span>
                    <span className="font-mono-code font-bold shrink-0">
                      <span className="ink-primary">{slice.compareRawValue}/20</span>
                      <span className="ink-muted mx-1">·</span>
                      <span
                        className={
                          rawDiff > 0
                            ? dark
                              ? "text-emerald-400"
                              : "text-emerald-600"
                            : rawDiff < 0
                            ? dark
                              ? "text-rose-400"
                              : "text-rose-600"
                            : "ink-muted"
                        }
                      >
                        {rawDiff > 0 ? `+${rawDiff}` : rawDiff === 0 ? "=" : rawDiff}
                        {pctDiff !== 0
                          ? ` (${pctDiff > 0 ? `+${pctDiff}` : pctDiff}P)`
                          : ""}
                      </span>
                    </span>
                  </div>
                )}
              </div>
            );
          })(),
          document.body
        )}
    </div>
  );
});

AttributePizzaChart.displayName = "AttributePizzaChart";
