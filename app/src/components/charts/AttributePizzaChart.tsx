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
  colorLight: string;
  rimDark: string;
  rimLight: string;
  inkLight: string;
  textDark: string;
  textLight: string;
  pillDark: string;
  pillLight: string;
}

export interface PizzaSectorSummary {
  sector: PizzaSectorMeta;
  items: Array<{ slice: PizzaSliceDatum; idx: number }>;
  avgPct: number;
  avgRaw: number;
  compareAvgPct?: number;
  compareAvgRaw?: number;
}

export interface PizzaLabelPlacement {
  idx: number;
  midDeg: number;
  x: number;
  yName: number;
  yMetric: number;
  tickStartX: number;
  tickStartY: number;
  tickEndX: number;
  tickEndY: number;
  textAnchor: "start" | "end";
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
  showDomainSummary?: boolean;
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
    colorLight: "#f43f5e",
    rimDark: "#fda4af",
    rimLight: "#e11d48",
    inkLight: "#be123c",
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
    colorLight: "#0ea5e9",
    rimDark: "#7dd3fc",
    rimLight: "#0284c7",
    inkLight: "#0369a1",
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
    colorLight: "#16a34a",
    rimDark: "#6ee7b7",
    rimLight: "#15803d",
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
    colorLight: "#f43f5e",
    rimDark: "#fda4af",
    rimLight: "#e11d48",
    inkLight: "#be123c",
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
    colorLight: "#0ea5e9",
    rimDark: "#7dd3fc",
    rimLight: "#0284c7",
    inkLight: "#0369a1",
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
    colorLight: "#16a34a",
    rimDark: "#6ee7b7",
    rimLight: "#15803d",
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

export const PIZZA_SVG_GEOMETRY = {
  vbW: 540,
  vbH: 408,
  cx: 270,
  cy: 204,
  innerR: 34,
  maxR: 140,
  haloR: 150,
  labelR: 168,
  padDeg: 1.15,
} as const;

export function computeSectorSummaries(
  sectors: PizzaSectorMeta[],
  slices: PizzaSliceDatum[]
): PizzaSectorSummary[] {
  return sectors.map((sector) => {
    const items = slices
      .map((slice, idx) => ({ slice, idx }))
      .filter((item) => item.slice.sectorId === sector.id);
    const valid = items.filter((item) => item.slice.rawValue > 0);
    const avgPct =
      valid.length > 0
        ? Math.round(
            valid.reduce((sum, item) => sum + item.slice.percentile, 0) / valid.length
          )
        : 0;
    const avgRaw =
      valid.length > 0
        ? valid.reduce((sum, item) => sum + item.slice.rawValue, 0) / valid.length
        : 0;

    const cmpValid = items.filter(
      (item) =>
        item.slice.compareRawValue !== undefined &&
        item.slice.comparePercentile !== undefined &&
        item.slice.compareRawValue > 0
    );
    const compareAvgPct =
      cmpValid.length > 0
        ? Math.round(
            cmpValid.reduce((sum, item) => sum + (item.slice.comparePercentile ?? 0), 0) /
              cmpValid.length
          )
        : undefined;
    const compareAvgRaw =
      cmpValid.length > 0
        ? cmpValid.reduce((sum, item) => sum + (item.slice.compareRawValue ?? 0), 0) /
          cmpValid.length
        : undefined;

    return { sector, items, avgPct, avgRaw, compareAvgPct, compareAvgRaw };
  });
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    x: cx + Math.cos(rad) * r,
    y: cy + Math.sin(rad) * r,
  };
}

export function computePizzaLabelPlacements(sliceCount = 12): PizzaLabelPlacement[] {
  const { cx, cy, haloR, labelR } = PIZZA_SVG_GEOMETRY;
  const stepDeg = 360 / Math.max(1, sliceCount);
  const placements: PizzaLabelPlacement[] = [];

  for (let i = 0; i < sliceCount; i++) {
    const midDeg = -90 + i * stepDeg + stepDeg / 2;
    const rad = (midDeg * Math.PI) / 180;
    const cosMid = Math.cos(rad);
    const sinMid = Math.sin(rad);
    const textAnchor: "start" | "end" = cosMid >= 0 ? "start" : "end";

    const pt = polarToCartesian(cx, cy, labelR, midDeg);
    const tickStart = polarToCartesian(cx, cy, haloR + 3.5, midDeg);
    const tickEnd = polarToCartesian(cx, cy, haloR + 9.5, midDeg);

    let yName = pt.y - 3;
    if (sinMid < -0.85) {
      yName = pt.y - 9;
    } else if (sinMid > 0.85) {
      yName = pt.y + 5;
    } else if (sinMid < -0.5) {
      yName = pt.y - 4;
    } else if (sinMid > 0.5) {
      yName = pt.y - 2;
    }

    placements.push({
      idx: i,
      midDeg,
      x: pt.x,
      yName,
      yMetric: yName + 14.5,
      tickStartX: tickStart.x,
      tickStartY: tickStart.y,
      tickEndX: tickEnd.x,
      tickEndY: tickEnd.y,
      textAnchor,
    });
  }

  return placements;
}

function buildWedgePath(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number
): string {
  const safeInner = Number.isFinite(innerR) ? innerR : 30;
  const safeOuter = Number.isFinite(outerR)
    ? Math.max(safeInner + 2, outerR)
    : safeInner + 2;
  const pOuterStart = polarToCartesian(cx, cy, safeOuter, startDeg);
  const pOuterEnd = polarToCartesian(cx, cy, safeOuter, endDeg);
  const pInnerEnd = polarToCartesian(cx, cy, safeInner, endDeg);
  const pInnerStart = polarToCartesian(cx, cy, safeInner, startDeg);
  const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;

  return [
    `M ${pOuterStart.x.toFixed(2)} ${pOuterStart.y.toFixed(2)}`,
    `A ${safeOuter.toFixed(2)} ${safeOuter.toFixed(2)} 0 ${largeArc} 1 ${pOuterEnd.x.toFixed(2)} ${pOuterEnd.y.toFixed(2)}`,
    `L ${pInnerEnd.x.toFixed(2)} ${pInnerEnd.y.toFixed(2)}`,
    `A ${safeInner.toFixed(2)} ${safeInner.toFixed(2)} 0 ${largeArc} 0 ${pInnerStart.x.toFixed(2)} ${pInnerStart.y.toFixed(2)}`,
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
  const safeR = Number.isFinite(r) ? Math.max(1, r) : 1;
  const p0 = polarToCartesian(cx, cy, safeR, startDeg);
  const p1 = polarToCartesian(cx, cy, safeR, endDeg);
  const largeArc = Math.abs(endDeg - startDeg) > 180 ? 1 : 0;
  return `M ${p0.x.toFixed(2)} ${p0.y.toFixed(2)} A ${safeR.toFixed(2)} ${safeR.toFixed(2)} 0 ${largeArc} 1 ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`;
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
  size = 336,
  dark,
  showLegend = true,
  showBreakdown = false,
  showDomainSummary,
  showCompareOverlay = false,
  highlightedSliceIndex,
  onHoverSlice,
}) => {
  const uid = useId().replace(/:/g, "");
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const [localHoverIdx, setLocalHoverIdx] = useState<number>(-1);
  const [hoveredSectorId, setHoveredSectorId] = useState<PizzaSectorId | null>(null);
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

  const sectorById = useMemo(() => {
    const map = new Map<PizzaSectorId, PizzaSectorMeta>();
    for (const sec of data.sectors) map.set(sec.id, sec);
    return map;
  }, [data.sectors]);

  const sectorBreakdown = useMemo(
    () => computeSectorSummaries(data.sectors, data.slices),
    [data.sectors, data.slices]
  );

  const labelPlacements = useMemo(
    () => computePizzaLabelPlacements(data.slices.length || 12),
    [data.slices.length]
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
      const tipW = 232;
      const preferredLeft = rect.left + rect.width / 2 - tipW / 2;
      const left = Math.max(12, Math.min(vw - tipW - 12, preferredLeft));
      const accent =
        wrapperRef.current?.closest("[data-accent]")?.getAttribute("data-accent") ||
        undefined;
      if (rect.top > 170) {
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

  const { vbW, vbH, cx, cy, innerR, maxR, haloR, padDeg } = PIZZA_SVG_GEOMETRY;

  const rForPct = useCallback(
    (pct: number): number => {
      const safePct = Number.isFinite(pct) ? Math.max(1, Math.min(99, pct)) : 1;
      return innerR + (safePct / 100) * (maxR - innerR);
    },
    [innerR, maxR]
  );

  const ringLevels = [25, 50, 75, 100] as const;
  const groupBoundaryAngles = [-90, 30, 150] as const;
  const haloArcRanges = [
    { start: -87.5, end: 27.5 },
    { start: 32.5, end: 147.5 },
    { start: 152.5, end: 267.5 },
  ] as const;

  const svgMaxWidth = Math.round(
    Math.max(size, showBreakdown ? 306 : size) * (vbW / vbH)
  );
  const refBadgeText = data.usingCohort
    ? `${cohortLabel} (${data.cohortSize})`
    : "Chuẩn FM27 1–20";

  const activeSlice =
    activeIdx >= 0 && activeIdx < data.slices.length ? data.slices[activeIdx] : null;
  const activeSectorMeta = activeSlice
    ? sectorById.get(activeSlice.sectorId) ?? null
    : hoveredSectorId
    ? sectorById.get(hoveredSectorId) ?? null
    : null;

  const renderDomainStrip =
    showDomainSummary !== undefined ? showDomainSummary : !showBreakdown;

  const activeHubRawDiff =
    activeSlice && activeSlice.compareRawValue !== undefined
      ? activeSlice.rawValue - activeSlice.compareRawValue
      : null;

  return (
    <div
      ref={wrapperRef}
      className={
        showBreakdown
          ? "grid grid-cols-1 lg:grid-cols-[minmax(0,425px)_minmax(0,1fr)] gap-3.5 items-center min-w-0 w-full"
          : "flex flex-col items-center gap-2.5 min-w-0 w-full"
      }
    >
      {/* Left / Main Radial Pizza SVG + Optional Domain Strip / Legend */}
      <div className="flex flex-col items-center gap-2.5 min-w-0 w-full">
        <div
          className="relative flex items-center justify-center w-full select-none"
          style={{ maxWidth: svgMaxWidth }}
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
              {data.sectors.map((sec) => {
                const baseHex = dark ? sec.color : sec.colorLight;
                return (
                  <radialGradient
                    key={sec.id}
                    id={`pizza-grad-${uid}-${sec.id}`}
                    gradientUnits="userSpaceOnUse"
                    cx={cx}
                    cy={cy}
                    r={maxR}
                  >
                    <stop
                      offset="22%"
                      stopColor={baseHex}
                      stopOpacity={dark ? 0.3 : 0.28}
                    />
                    <stop
                      offset="68%"
                      stopColor={baseHex}
                      stopOpacity={dark ? 0.76 : 0.72}
                    />
                    <stop
                      offset="100%"
                      stopColor={baseHex}
                      stopOpacity={dark ? 0.94 : 0.9}
                    />
                  </radialGradient>
                );
              })}
            </defs>

            {/* Studio Circular Dish Backdrop */}
            <circle
              cx={cx}
              cy={cy}
              r={maxR + 3}
              fill={dark ? "#ffffff" : "#ffffff"}
              fillOpacity={dark ? 0.022 : 0.62}
              style={{ pointerEvents: "none" }}
            />

            {/* Full-Radius Translucent Sector Backdrop Wedges */}
            {data.slices.map((slice, i) => {
              const sec = sectorById.get(slice.sectorId);
              const baseHex = sec ? (dark ? sec.color : sec.colorLight) : slice.color;
              const startDeg = -90 + i * 30 + padDeg;
              const endDeg = -90 + (i + 1) * 30 - padDeg;
              const isActive =
                activeIdx === i ||
                (activeIdx < 0 && hoveredSectorId === slice.sectorId);
              return (
                <path
                  key={`bg-${slice.key}`}
                  d={buildWedgePath(cx, cy, innerR, maxR, startDeg, endDeg)}
                  fill={baseHex}
                  fillOpacity={
                    isActive
                      ? dark
                        ? 0.14
                        : 0.13
                      : dark
                      ? 0.068
                      : 0.06
                  }
                  style={{ transition: "fill-opacity 0.16s ease" }}
                />
              );
            })}

            {/* Concentric Benchmark Rings (25%, dashed 50% median, 75%, 100%) */}
            {ringLevels.map((pct) => {
              const r = pct === 100 ? maxR : rForPct(pct);
              const isOuter = pct === 100;
              const isMedian = pct === 50;
              return (
                <circle
                  key={`ring-${pct}`}
                  cx={cx}
                  cy={cy}
                  r={r}
                  fill="none"
                  stroke="var(--ink-muted)"
                  strokeOpacity={
                    isOuter
                      ? dark
                        ? 0.22
                        : 0.22
                      : isMedian
                      ? dark
                        ? 0.26
                        : 0.26
                      : dark
                      ? 0.12
                      : 0.14
                  }
                  strokeWidth={isOuter ? 0.9 : isMedian ? 0.95 : 0.7}
                  strokeDasharray={isMedian ? "3.5 3.5" : undefined}
                  style={{ pointerEvents: "none" }}
                />
              );
            })}

            {/* 3 Major Sector Divider Spokes */}
            {groupBoundaryAngles.map((deg) => {
              const p0 = polarToCartesian(cx, cy, innerR, deg);
              const p1 = polarToCartesian(cx, cy, haloR + 2, deg);
              return (
                <line
                  key={`grp-${deg}`}
                  x1={p0.x}
                  y1={p0.y}
                  x2={p1.x}
                  y2={p1.y}
                  stroke="var(--ink-muted)"
                  strokeOpacity={dark ? 0.26 : 0.24}
                  strokeWidth={1}
                  style={{ pointerEvents: "none" }}
                />
              );
            })}

            {/* Outer 3-Domain Curved Halo Arcs */}
            {data.sectors.map((sec, sIdx) => {
              const range = haloArcRanges[sIdx];
              if (!range) return null;
              const isSecFocused =
                (activeSlice && activeSlice.sectorId === sec.id) ||
                hoveredSectorId === sec.id;
              const isSecDimmed =
                Boolean(activeSlice || hoveredSectorId) && !isSecFocused;
              const haloStroke = dark ? sec.color : sec.colorLight;
              return (
                <path
                  key={`halo-${sec.id}`}
                  d={buildArcPath(cx, cy, haloR, range.start, range.end)}
                  fill="none"
                  stroke={haloStroke}
                  strokeWidth={isSecFocused ? 4.2 : 3.2}
                  strokeLinecap="round"
                  strokeOpacity={
                    isSecFocused ? 0.96 : isSecDimmed ? 0.24 : dark ? 0.62 : 0.58
                  }
                  style={{
                    pointerEvents: "none",
                    transition: "stroke-opacity 0.16s ease, stroke-width 0.16s ease",
                  }}
                />
              );
            })}

            {/* 12 Interactive Data Pizza Slices */}
            {data.slices.map((slice, i) => {
              const sec = sectorById.get(slice.sectorId);
              const placement = labelPlacements[i];
              if (!placement) return null;

              const startDeg = -90 + i * 30 + padDeg;
              const endDeg = -90 + (i + 1) * 30 - padDeg;
              const midDeg = placement.midDeg;

              const isSliceFocused = activeIdx === i;
              const isSectorHovered =
                activeIdx < 0 && hoveredSectorId === slice.sectorId;
              const isActive = isSliceFocused || isSectorHovered;
              const isDimmed =
                (activeIdx >= 0 && !isSliceFocused) ||
                (activeIdx < 0 &&
                  hoveredSectorId !== null &&
                  hoveredSectorId !== slice.sectorId);

              const baseOuterR = rForPct(slice.percentile);
              const activeOuterR = isSliceFocused
                ? Math.min(maxR + 2, baseOuterR + 2)
                : baseOuterR;

              const rimColor = sec
                ? dark
                  ? sec.rimDark
                  : sec.rimLight
                : slice.color;
              const metricColor = sec
                ? dark
                  ? sec.color
                  : sec.inkLight
                : dark
                ? slice.color
                : slice.inkLight;

              const showInnerNum = slice.rawValue > 0 && slice.percentile >= 48;
              const innerNumR = innerR + (activeOuterR - innerR) * 0.69;
              const innerNumPt = polarToCartesian(cx, cy, innerNumR, midDeg);

              const showCmpArc =
                slice.comparePercentile !== undefined &&
                (showCompareOverlay || isSliceFocused);
              const cmpR =
                slice.comparePercentile !== undefined
                  ? rForPct(slice.comparePercentile)
                  : innerR;

              return (
                <g
                  key={slice.key}
                  className="cursor-pointer outline-none"
                  style={{
                    opacity: isDimmed ? 0.36 : 1,
                    transition: "opacity 0.16s ease",
                  }}
                  onMouseEnter={(e) => handleEnterSlice(i, slice, e.currentTarget)}
                  onMouseLeave={handleLeaveSlice}
                >
                  {/* Full-wedge invisible hit target so short slices are equally easy to hover */}
                  <path
                    d={buildWedgePath(cx, cy, innerR, haloR + 6, startDeg, endDeg)}
                    fill="transparent"
                  />

                  {/* Luminous Gradient Percentile Wedge */}
                  {slice.rawValue > 0 && (
                    <>
                      <path
                        d={buildWedgePath(
                          cx,
                          cy,
                          innerR,
                          activeOuterR,
                          startDeg,
                          endDeg
                        )}
                        fill={`url(#pizza-grad-${uid}-${slice.sectorId})`}
                        style={{
                          transition: "d 0.22s cubic-bezier(0.22, 1, 0.36, 1)",
                        }}
                      />

                      {/* Crisp Luminous Outer Arc Cap at rValue */}
                      <path
                        d={buildArcPath(
                          cx,
                          cy,
                          Math.max(innerR + 2, activeOuterR - 0.8),
                          startDeg + 0.35,
                          endDeg - 0.35
                        )}
                        fill="none"
                        stroke={rimColor}
                        strokeWidth={isSliceFocused ? 3.2 : 2.3}
                        strokeOpacity={isSliceFocused ? 1 : dark ? 0.95 : 0.9}
                        strokeLinecap="butt"
                        style={{ pointerEvents: "none" }}
                      />
                    </>
                  )}

                  {/* Clean Boxless Percentile Numeral Inside Tall Wedges (>= 48) */}
                  {showInnerNum && (
                    <text
                      x={innerNumPt.x}
                      y={innerNumPt.y + 3.6}
                      textAnchor="middle"
                      fontSize={isSliceFocused ? 11.2 : 10.2}
                      fontWeight={800}
                      fill={dark ? "#090d14" : "#ffffff"}
                      fillOpacity={dark ? 0.86 : 0.96}
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontVariantNumeric: "tabular-nums",
                        pointerEvents: "none",
                      }}
                    >
                      {slice.percentile}
                    </text>
                  )}

                  {/* Optional Opponent Comparison Ghost Arc Marker */}
                  {showCmpArc && slice.comparePercentile !== undefined && (
                    <g style={{ pointerEvents: "none" }}>
                      <path
                        d={buildArcPath(cx, cy, cmpR, startDeg + 1, endDeg - 1)}
                        fill="none"
                        stroke="var(--bg-well)"
                        strokeOpacity={0.78}
                        strokeWidth={isSliceFocused ? 4.2 : 3.4}
                        strokeLinecap="round"
                      />
                      <path
                        d={buildArcPath(cx, cy, cmpR, startDeg + 1, endDeg - 1)}
                        fill="none"
                        stroke="var(--ink-primary)"
                        strokeOpacity={isSliceFocused ? 0.96 : 0.72}
                        strokeWidth={isSliceFocused ? 2.1 : 1.5}
                        strokeLinecap="round"
                        strokeDasharray={isSliceFocused ? undefined : "3.5 2.5"}
                      />
                    </g>
                  )}

                  {/* Subtle Radial Tick Connecting Halo to Outer Label */}
                  <line
                    x1={placement.tickStartX}
                    y1={placement.tickStartY}
                    x2={placement.tickEndX}
                    y2={placement.tickEndY}
                    stroke={metricColor}
                    strokeOpacity={isActive ? 0.95 : 0.42}
                    strokeWidth={isActive ? 1.8 : 1.1}
                    strokeLinecap="round"
                    style={{ pointerEvents: "none", transition: "stroke-opacity 0.15s ease" }}
                  />

                  {/* Dual-Readout Outer Label: Line 1 = Attribute Name, Line 2 = Raw · Pxx */}
                  <text
                    x={placement.x}
                    y={placement.yName}
                    textAnchor={placement.textAnchor}
                    fontSize={isSliceFocused ? 12.2 : 11.6}
                    fontWeight={isSliceFocused ? 800 : 650}
                    fill={isSliceFocused ? metricColor : "var(--ink-primary)"}
                    style={{ transition: "fill 0.15s ease" }}
                  >
                    {slice.shortLabel}
                  </text>
                  <text
                    x={placement.x}
                    y={placement.yMetric}
                    textAnchor={placement.textAnchor}
                    fontSize={10.4}
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    <tspan
                      fontWeight={800}
                      fill={slice.rawValue > 0 ? "var(--ink-primary)" : "var(--ink-muted)"}
                    >
                      {slice.rawValue > 0 ? slice.rawValue : "—"}
                    </tspan>
                    <tspan fill="var(--ink-muted)" fontWeight={600}>
                      {" · "}
                    </tspan>
                    <tspan
                      fontWeight={750}
                      fill={slice.rawValue > 0 ? metricColor : "var(--ink-muted)"}
                    >
                      {slice.rawValue > 0 ? `P${slice.percentile}` : "—"}
                    </tspan>
                  </text>
                </g>
              );
            })}

            {/* Layered Center Hub Medallion (Overall Avg -> Live Slice Preview on Hover) */}
            <g style={{ pointerEvents: "none" }}>
              {/* Subtle Depth Halo Ring */}
              <circle
                cx={cx}
                cy={cy}
                r={innerR + 3}
                fill={dark ? "#000000" : "#0f172a"}
                fillOpacity={dark ? 0.28 : 0.06}
              />
              {/* Medallion Base */}
              <circle cx={cx} cy={cy} r={innerR} fill="var(--bg-card)" />
              {/* Crisp Concentric Accent Ring */}
              <circle
                cx={cx}
                cy={cy}
                r={innerR - 1.5}
                fill="none"
                stroke={
                  activeSectorMeta
                    ? dark
                      ? activeSectorMeta.color
                      : activeSectorMeta.colorLight
                    : "var(--ink-muted)"
                }
                strokeOpacity={activeSectorMeta ? 0.72 : dark ? 0.22 : 0.2}
                strokeWidth={activeSectorMeta ? 1.8 : 1}
                style={{ transition: "stroke 0.16s ease, stroke-opacity 0.16s ease" }}
              />

              {activeSlice ? (
                <>
                  <text
                    x={cx}
                    y={activeHubRawDiff !== null ? cy - 5.5 : cy - 2}
                    textAnchor="middle"
                    fontSize={14.5}
                    fontWeight={800}
                    fill={
                      activeSectorMeta
                        ? dark
                          ? activeSectorMeta.color
                          : activeSectorMeta.inkLight
                        : "var(--ink-primary)"
                    }
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {activeSlice.rawValue > 0 ? `${activeSlice.rawValue}/20` : "—"}
                  </text>
                  <text
                    x={cx}
                    y={activeHubRawDiff !== null ? cy + 7 : cy + 10.5}
                    textAnchor="middle"
                    fontSize={9.4}
                    fontWeight={800}
                    fill="var(--ink-secondary)"
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {activeSlice.rawValue > 0 ? `P${activeSlice.percentile}` : "—"}
                  </text>
                  {activeHubRawDiff !== null && (
                    <text
                      x={cx}
                      y={cy + 18}
                      textAnchor="middle"
                      fontSize={8.5}
                      fontWeight={800}
                      fill={
                        activeHubRawDiff > 0
                          ? dark
                            ? "#34d399"
                            : "#15803d"
                          : activeHubRawDiff < 0
                          ? dark
                            ? "#fb7185"
                            : "#be123c"
                          : "var(--ink-muted)"
                      }
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {activeHubRawDiff > 0
                        ? `+${activeHubRawDiff}`
                        : activeHubRawDiff === 0
                        ? "Hòa"
                        : `${activeHubRawDiff}`}
                    </text>
                  )}
                </>
              ) : (
                <>
                  <text
                    x={cx}
                    y={cy - 1.5}
                    textAnchor="middle"
                    fontSize={16}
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
                    y={cy + 12}
                    textAnchor="middle"
                    fontSize={8.8}
                    fontWeight={700}
                    fill="var(--ink-muted)"
                    style={{
                      fontFamily: "var(--font-mono)",
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {data.avgRaw > 0 ? `TB ${data.avgRaw.toFixed(1)}` : "TB"}
                  </text>
                </>
              )}
            </g>
          </svg>
        </div>

        {/* Sleek 3-Domain Tactical Summary Strip (Compact cards eliminating dead space) */}
        {renderDomainStrip && (
          <div className="grid grid-cols-3 gap-2 w-full min-w-0">
            {sectorBreakdown.map(
              ({ sector, avgPct, avgRaw, compareAvgPct }) => {
                const isSecActive =
                  hoveredSectorId === sector.id ||
                  activeSlice?.sectorId === sector.id;
                const pctDiff =
                  compareAvgPct !== undefined ? avgPct - compareAvgPct : null;
                const fillHex = dark ? sector.color : sector.colorLight;

                return (
                  <div
                    key={sector.id}
                    onMouseEnter={() => setHoveredSectorId(sector.id)}
                    onMouseLeave={() => setHoveredSectorId(null)}
                    className={`rounded-xl px-2.5 py-2 transition-colors cursor-default min-w-0 space-y-1.5 ${
                      isSecActive ? "surface-elevated" : "surface-card"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2 h-2 rounded-full shrink-0"
                          style={{ backgroundColor: fillHex }}
                        />
                        <span className="text-[10.5px] font-bold ink-secondary truncate">
                          {sector.shortLabel}
                        </span>
                      </div>

                      {pctDiff !== null && (
                        <span
                          className={`font-mono-code text-[9.5px] font-extrabold tabular-nums shrink-0 ${
                            pctDiff > 0
                              ? dark
                                ? "text-emerald-400"
                                : "text-emerald-700"
                              : pctDiff < 0
                              ? dark
                                ? "text-rose-400"
                                : "text-rose-700"
                              : "ink-muted"
                          }`}
                        >
                          {pctDiff > 0
                            ? `+${pctDiff}P`
                            : pctDiff === 0
                            ? "="
                            : `${pctDiff}P`}
                        </span>
                      )}
                    </div>

                    <div className="flex items-baseline justify-between gap-1 font-mono-code tabular-nums">
                      <span
                        className="text-[13.5px] font-extrabold leading-none"
                        style={{ color: dark ? sector.color : sector.inkLight }}
                      >
                        {avgPct > 0 ? `P${avgPct}` : "—"}
                      </span>
                      <span className="text-[10px] font-semibold ink-muted leading-none">
                        {avgRaw > 0 ? `${avgRaw.toFixed(1)}/20` : "—"}
                      </span>
                    </div>

                    <div className="relative h-1.5 rounded-full surface-well overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-200"
                        style={{
                          width: `${avgPct}%`,
                          backgroundColor: fillHex,
                          opacity: isSecActive ? 1 : 0.85,
                        }}
                      />
                      {compareAvgPct !== undefined && compareAvgPct > 0 && (
                        <span
                          className="absolute top-0 bottom-0 w-[2px] rounded-full"
                          style={{
                            left: `calc(${Math.max(2, Math.min(98, compareAvgPct))}% - 1px)`,
                            backgroundColor: "var(--ink-primary)",
                            opacity: 0.72,
                          }}
                          title={`Đối thủ: P${compareAvgPct}`}
                        />
                      )}
                    </div>
                  </div>
                );
              }
            )}
          </div>
        )}

        {/* Sector Legend + Reference Calibration Badge */}
        {showLegend && (
          <div className="flex flex-wrap items-center justify-center gap-1.5 text-[10.5px]">
            {data.sectors.map((sec) => (
              <span
                key={sec.id}
                onMouseEnter={() => setHoveredSectorId(sec.id)}
                onMouseLeave={() => setHoveredSectorId(null)}
                className="surface-card px-2 py-0.5 rounded-md inline-flex items-center gap-1.5 font-semibold ink-secondary cursor-default"
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: dark ? sec.color : sec.colorLight }}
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
          {sectorBreakdown.map(({ sector, items, avgPct, avgRaw }) => {
            const fillHex = dark ? sector.color : sector.colorLight;
            return (
              <div
                key={sector.id}
                onMouseEnter={() => setHoveredSectorId(sector.id)}
                onMouseLeave={() => setHoveredSectorId(null)}
                className="surface-card rounded-xl p-2.5 space-y-1.5 min-w-0"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: fillHex }}
                    />
                    <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary truncate">
                      {sector.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 font-mono-code tabular-nums">
                    {avgRaw > 0 && (
                      <span className="text-[10px] font-semibold ink-muted">
                        {avgRaw.toFixed(1)}/20
                      </span>
                    )}
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold leading-none ${
                        dark ? sector.pillDark : sector.pillLight
                      }`}
                    >
                      P{avgPct}
                    </span>
                  </div>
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
                          isActive
                            ? "surface-elevated"
                            : "hover:bg-[var(--bg-row-hover)]"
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
                            <span
                              className="font-semibold ml-1"
                              style={{ color: dark ? sector.color : sector.inkLight }}
                            >
                              P{slice.percentile}
                            </span>
                          </span>
                        </div>
                        <div className="h-1 rounded-full surface-well overflow-hidden mt-1">
                          <div
                            className="h-full rounded-full transition-all duration-200"
                            style={{
                              width: `${slice.rawValue > 0 ? slice.percentile : 0}%`,
                              backgroundColor: fillHex,
                              opacity: isActive ? 1 : 0.82,
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Floating Tonal Slice Tooltip (Viewport-Safe Portal) */}
      {tooltip &&
        typeof document !== "undefined" &&
        createPortal(
          (() => {
            const { slice } = tooltip;
            const sec = sectorById.get(slice.sectorId);
            const fillHex = sec ? (dark ? sec.color : sec.colorLight) : slice.color;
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
                } fixed z-[150] w-[232px] max-w-[calc(100vw-24px)] surface-modal rounded-xl p-2.5 pointer-events-none space-y-2 animate-enter`}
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
                      style={{ backgroundColor: fillHex }}
                    />
                    <span className="text-[10px] font-bold uppercase tracking-wider ink-muted truncate">
                      {slice.sectorLabel}
                    </span>
                  </div>
                  <span
                    className="px-1.5 py-0.5 rounded-[5px] text-[10px] font-extrabold font-mono-code tabular-nums shrink-0"
                    style={{
                      backgroundColor: `${fillHex}24`,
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
                        backgroundColor: fillHex,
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
