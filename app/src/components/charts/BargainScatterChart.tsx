import React, { useId, useMemo, useState } from "react";
import {
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Sparkles,
} from "lucide-react";
import {
  formatGbpCompact,
  resolveEffectivePa,
  type BargainItem,
} from "../../utils/bargains";

// ---------------------------------------------------------------------------
// Types & Constants
// ---------------------------------------------------------------------------

export interface BargainScatterChartProps {
  items: BargainItem[];
  dark: boolean;
  onOpenPlayer: (refKey: string, name: string) => void;
  defaultExpanded?: boolean;
  maxPoints?: number;
}

type YAxisMetric = "pa" | "ca";
type ScatterCategory =
  | "wonderkid"
  | "release_clause"
  | "expiring"
  | "value_target";

interface CategoryMeta {
  id: ScatterCategory;
  label: string;
  color: string;
  badgeDark: string;
  badgeLight: string;
}

interface PlottedPoint {
  item: BargainItem;
  effPa: number;
  headroom: number;
  feeGbp: number;
  feeM: number;
  feeSourceLabel: string;
  category: ScatterCategory;
  color: string;
  yVal: number;
  radius: number;
  cx: number;
  cy: number;
  inSweetSpot: boolean;
}

const CATEGORIES: Record<ScatterCategory, CategoryMeta> = {
  wonderkid: {
    id: "wonderkid",
    label: "Wonderkid",
    color: "#22d36b",
    badgeDark: "bg-emerald-500/20 text-emerald-300",
    badgeLight: "bg-emerald-500/15 text-emerald-700",
  },
  release_clause: {
    id: "release_clause",
    label: "Phí phá vỡ",
    color: "#f4b731",
    badgeDark: "bg-amber-500/20 text-amber-300",
    badgeLight: "bg-amber-500/16 text-amber-700",
  },
  expiring: {
    id: "expiring",
    label: "Hết HĐ / Tự do",
    color: "#38bdf8",
    badgeDark: "bg-sky-500/20 text-sky-300",
    badgeLight: "bg-sky-500/15 text-sky-700",
  },
  value_target: {
    id: "value_target",
    label: "Mục tiêu giá trị",
    color: "#a875ff",
    badgeDark: "bg-violet-500/20 text-violet-300",
    badgeLight: "bg-violet-500/15 text-violet-700",
  },
};

const CATEGORY_ORDER: ScatterCategory[] = [
  "wonderkid",
  "release_clause",
  "expiring",
  "value_target",
];

// ---------------------------------------------------------------------------
// Pure Helpers
// ---------------------------------------------------------------------------

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function deterministicUnit(seed: number, salt: number): number {
  const x = Math.sin(seed * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function getEffectiveFee(item: BargainItem): {
  feeGbp: number;
  sourceLabel: string;
} {
  if (item.isFreeAgent) {
    return { feeGbp: 0, sourceLabel: "Tự do" };
  }
  if (item.releaseClause > 0) {
    return { feeGbp: item.releaseClause, sourceLabel: "Phí phá vỡ" };
  }
  return {
    feeGbp: Math.max(0, item.estimatedValueMax || 0),
    sourceLabel: "Định giá thị trường",
  };
}

function classifyBargainCategory(
  item: BargainItem,
  effPa: number
): ScatterCategory {
  const isWonderkid =
    item.bargainTags.includes("wonderkid") ||
    (item.age > 0 && item.age <= 21 && effPa >= 150);
  const hasClause =
    item.releaseClause > 0 || item.bargainTags.includes("release_clause");
  const isExpiringOrFree =
    item.isFreeAgent ||
    item.bargainTags.includes("expiring") ||
    item.bargainTags.includes("free_agent") ||
    (!item.isFreeAgent && item.monthsLeft >= 0 && item.monthsLeft <= 12);

  if (isWonderkid) return "wonderkid";
  if (hasClause) return "release_clause";
  if (isExpiringOrFree) return "expiring";
  return "value_target";
}

function computeNiceMaxFeeM(rawMaxM: number): number {
  if (!Number.isFinite(rawMaxM) || rawMaxM <= 0) return 10;
  const padded = rawMaxM * 1.08;
  const steps = [1, 2, 5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 100, 125, 150, 200, 250, 300];
  for (const s of steps) {
    if (padded <= s) return s;
  }
  return Math.ceil(padded / 50) * 50;
}

function formatFeeAxisTick(feeM: number): string {
  if (feeM <= 0) return "£0";
  if (feeM < 1) return `£${Math.round(feeM * 1000)}K`;
  if (Number.isInteger(feeM)) return `£${feeM}M`;
  return `£${feeM.toFixed(1)}M`;
}

function computeXTicks(xMaxM: number, useSqrt: boolean): number[] {
  if (!useSqrt) {
    const step =
      xMaxM <= 2
        ? 0.5
        : xMaxM <= 5
        ? 1
        : xMaxM <= 12
        ? 2
        : xMaxM <= 25
        ? 5
        : xMaxM <= 60
        ? 10
        : xMaxM <= 120
        ? 20
        : 50;
    const ticks: number[] = [];
    for (let v = 0; v <= xMaxM + 1e-6; v += step) {
      ticks.push(Number(v.toFixed(2)));
    }
    if (ticks[ticks.length - 1] < xMaxM * 0.96) {
      ticks.push(xMaxM);
    }
    return ticks;
  }

  // Curated ticks spaced nicely on sqrt(fee) scale so labels never crowd
  const candidates = [0, 1, 2, 5, 10, 20, 35, 50, 75, 100, 150, 200, 250, 300];
  const sqrtMax = Math.sqrt(xMaxM);
  const ticks: number[] = [0];
  let lastNorm = 0;

  for (const c of candidates) {
    if (c <= 0 || c > xMaxM) continue;
    const norm = Math.sqrt(c) / sqrtMax;
    if (norm - lastNorm >= 0.13 && 1 - norm >= 0.08) {
      ticks.push(c);
      lastNorm = norm;
    }
  }
  ticks.push(xMaxM);
  return ticks;
}

export function computeBargainSweetSpot(params: {
  sortedFeesM: number[];
  sortedYVals: number[];
  xMaxM: number;
  yMin: number;
  yMax: number;
  yMetric: YAxisMetric;
}): { sweetFeeM: number; sweetAbilityMin: number } {
  const { sortedFeesM, sortedYVals, xMaxM, yMin, yMax, yMetric } = params;
  const n = sortedFeesM.length;
  const p35FeeM = n > 0 ? sortedFeesM[Math.floor((n - 1) * 0.35)] : xMaxM * 0.3;
  const p45FeeM = n > 0 ? sortedFeesM[Math.floor((n - 1) * 0.45)] : xMaxM * 0.35;

  const positiveFees = sortedFeesM.filter((f) => f > 0);
  const posAnchor =
    positiveFees.length > 0
      ? positiveFees[Math.floor((positiveFees.length - 1) * 0.35)]
      : xMaxM * 0.32;

  const distributionAnchor = p45FeeM > 0 ? p45FeeM : posAnchor;
  // Cap bargain ceiling at £30M unless even the cheapest 35% of targets exceed £30M
  const bargainCap = p35FeeM > 30 ? Math.min(p35FeeM, xMaxM * 0.42) : 30;
  const rawSweetFeeM = clamp(
    Math.min(distributionAnchor, xMaxM * 0.42, bargainCap),
    Math.min(1, xMaxM * 0.2),
    Math.max(1, xMaxM * 0.48)
  );

  let roundedFeeM: number;
  if (rawSweetFeeM <= 5) {
    roundedFeeM = Math.max(0.5, Math.round(rawSweetFeeM * 2) / 2);
  } else if (rawSweetFeeM <= 15) {
    roundedFeeM = Math.max(2, Math.round(rawSweetFeeM));
  } else {
    roundedFeeM = Math.max(5, Math.round(rawSweetFeeM / 5) * 5);
  }
  const sweetFeeM = Math.min(roundedFeeM, Math.max(1, xMaxM * 0.5));

  const ySpan = Math.max(10, yMax - yMin);
  const p60Y =
    sortedYVals.length > 0
      ? sortedYVals[Math.floor((sortedYVals.length - 1) * 0.6)]
      : yMin + ySpan * 0.55;
  const baseFloor = yMetric === "pa" ? 155 : 140;
  const rawSweetY = Math.round(Math.max(baseFloor, p60Y) / 5) * 5;
  const sweetAbilityMin = clamp(rawSweetY, yMin + 10, yMax - 10);

  return { sweetFeeM, sweetAbilityMin };
}

// ---------------------------------------------------------------------------
// Main Component: BargainScatterChart
// ---------------------------------------------------------------------------

export const BargainScatterChart: React.FC<BargainScatterChartProps> = React.memo(({
  items,
  dark,
  onOpenPlayer,
  defaultExpanded = true,
  maxPoints = 100,
}) => {
  const uid = useId().replace(/:/g, "");
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [yMetric, setYMetric] = useState<YAxisMetric>("pa");
  const [activeCategory, setActiveCategory] = useState<ScatterCategory | "all">(
    "all"
  );
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  // SVG Layout Geometry
  const width = 820;
  const height = 340;
  const padLeft = 52;
  const padRight = 26;
  const padTop = 24;
  const padBottom = 42;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  // Cap plotted points to top N highest-scored targets so SVG stays buttery smooth at 60fps
  const { cappedItems, isCapped } = useMemo(() => {
    const safeList = Array.isArray(items) ? items : [];
    if (safeList.length <= maxPoints) {
      return { cappedItems: safeList, isCapped: false };
    }
    const ranked = [...safeList].sort((a, b) => {
      if (b.bargainScore !== a.bargainScore) {
        return b.bargainScore - a.bargainScore;
      }
      return resolveEffectivePa(b.pa) - resolveEffectivePa(a.pa);
    });
    return {
      cappedItems: ranked.slice(0, maxPoints),
      isCapped: true,
    };
  }, [items, maxPoints]);

  // Compute scales, sweet spot boundaries, and plotted coordinates
  const chartData = useMemo(() => {
    if (cappedItems.length === 0) {
      return {
        points: [] as PlottedPoint[],
        categoryCounts: {
          wonderkid: 0,
          release_clause: 0,
          expiring: 0,
          value_target: 0,
        } as Record<ScatterCategory, number>,
        xMaxM: 30,
        useSqrtX: false,
        xTicks: [0, 5, 10, 15, 20, 25, 30],
        yMin: 120,
        yMax: 190,
        yTicks: [120, 130, 140, 150, 160, 170, 180, 190],
        sweetFeeM: 10,
        sweetAbilityMin: 155,
        sweetSpotX: padLeft + plotW * 0.35,
        sweetSpotY: padTop + plotH * 0.45,
        sweetSpotCount: 0,
        featuredLabels: [] as PlottedPoint[],
        toX: (feeM: number) => padLeft + (clamp(feeM, 0, 30) / 30) * plotW,
        toY: (val: number) =>
          padTop + plotH - ((clamp(val, 120, 190) - 120) / 70) * plotH,
      };
    }

    const enriched = cappedItems.map((item) => {
      const effPa = resolveEffectivePa(item.pa);
      const headroom = Math.max(0, effPa - item.ca);
      const { feeGbp, sourceLabel } = getEffectiveFee(item);
      const feeM = feeGbp / 1_000_000;
      const category = classifyBargainCategory(item, effPa);
      const yVal = yMetric === "pa" ? effPa : item.ca;
      return {
        item,
        effPa,
        headroom,
        feeGbp,
        feeM,
        feeSourceLabel: sourceLabel,
        category,
        yVal,
      };
    });

    const sortedFees = enriched.map((e) => e.feeM).sort((a, b) => a - b);
    const sortedYVals = enriched.map((e) => e.yVal).sort((a, b) => a - b);
    const maxFeeM = sortedFees[sortedFees.length - 1] ?? 0;
    const p50FeeM =
      sortedFees[Math.min(sortedFees.length - 1, Math.floor(sortedFees.length * 0.5))] ??
      maxFeeM;
    const p85FeeM =
      sortedFees[Math.min(sortedFees.length - 1, Math.floor(sortedFees.length * 0.85))] ??
      maxFeeM;

    const xMaxM = computeNiceMaxFeeM(maxFeeM);
    // Use gentle sqrt scale when distribution is right-skewed so low-cost bargains breathe
    const useSqrtX = xMaxM >= 35 && (p85FeeM < xMaxM * 0.48 || p50FeeM < xMaxM * 0.28);
    const xTicks = computeXTicks(xMaxM, useSqrtX);

    const toX = (feeM: number): number => {
      const clamped = clamp(feeM, 0, xMaxM);
      const ratio = useSqrtX
        ? Math.sqrt(clamped) / Math.sqrt(xMaxM)
        : clamped / xMaxM;
      return padLeft + ratio * plotW;
    };

    let minYRaw = 200;
    let maxYRaw = 0;
    for (const e of enriched) {
      if (e.yVal < minYRaw) minYRaw = e.yVal;
      if (e.yVal > maxYRaw) maxYRaw = e.yVal;
    }

    let yMin = Math.max(50, Math.floor((minYRaw - 6) / 10) * 10);
    let yMax = Math.min(200, Math.ceil((maxYRaw + 6) / 10) * 10);
    if (yMax - yMin < 30) {
      const mid = Math.round((yMin + yMax) / 20) * 10;
      yMin = Math.max(50, mid - 15);
      yMax = Math.min(200, yMin + 30);
    }

    const ySpan = Math.max(10, yMax - yMin);
    const yStep = ySpan > 80 ? 20 : 10;
    const yTicks: number[] = [];
    for (let v = yMin; v <= yMax; v += yStep) {
      yTicks.push(v);
    }
    if (yTicks[yTicks.length - 1] < yMax) {
      yTicks.push(yMax);
    }

    const toY = (val: number): number => {
      const clamped = clamp(val, yMin, yMax);
      return padTop + plotH - ((clamped - yMin) / ySpan) * plotH;
    };

    // Sweet Spot (Top-Left: Low Fee + High PA/CA — anchored to distribution percentiles, outlier-immune)
    const { sweetFeeM, sweetAbilityMin } = computeBargainSweetSpot({
      sortedFeesM: sortedFees,
      sortedYVals,
      xMaxM,
      yMin,
      yMax,
      yMetric,
    });

    const sweetSpotX = toX(sweetFeeM);
    const sweetSpotY = toY(sweetAbilityMin);

    const categoryCounts: Record<ScatterCategory, number> = {
      wonderkid: 0,
      release_clause: 0,
      expiring: 0,
      value_target: 0,
    };

    // Track coordinate occupancy buckets so identical (fee, ability) points get subtle micro-jitter
    const cellCounts = new Map<string, number>();
    let sweetSpotCount = 0;

    const points: PlottedPoint[] = enriched.map((e) => {
      categoryCounts[e.category] += 1;
      const baseX = toX(e.feeM);
      const baseY = toY(e.yVal);

      const bucketKey = `${Math.round(baseX / 6)}:${Math.round(baseY / 6)}`;
      const dupIdx = cellCounts.get(bucketKey) ?? 0;
      cellCounts.set(bucketKey, dupIdx + 1);

      let jitterX = 0;
      let jitterY = 0;
      if (dupIdx > 0) {
        const angle = deterministicUnit(e.item.uid || dupIdx, 3) * Math.PI * 2;
        const dist = Math.min(11, 3.2 + dupIdx * 1.9);
        jitterX = Math.cos(angle) * dist;
        jitterY = Math.sin(angle) * dist;
      }

      const radius = 5.2 + clamp(e.headroom / 45, 0, 1) * 7.8;
      const cx = clamp(baseX + jitterX, padLeft + radius, padLeft + plotW - radius);
      const cy = clamp(baseY + jitterY, padTop + radius, padTop + plotH - radius);

      const inSweetSpot = e.feeM <= sweetFeeM && e.yVal >= sweetAbilityMin;
      if (inSweetSpot) sweetSpotCount += 1;

      return {
        ...e,
        color: CATEGORIES[e.category].color,
        radius,
        cx,
        cy,
        inSweetSpot,
      };
    });

    // Render larger bubbles first so smaller bubbles stay clickable on top
    points.sort((a, b) => b.radius - a.radius);

    // Pick up to 4 non-overlapping spotlight labels for top Sweet Spot steals
    const labelCandidates = [...points]
      .filter((p) => p.inSweetSpot)
      .sort((a, b) => b.item.bargainScore - a.item.bargainScore || b.yVal - a.yVal);

    const featuredLabels: PlottedPoint[] = [];
    for (const cand of labelCandidates) {
      if (featuredLabels.length >= 4) break;
      const overlaps = featuredLabels.some(
        (chosen) =>
          Math.abs(chosen.cx - cand.cx) < 88 && Math.abs(chosen.cy - cand.cy) < 22
      );
      if (!overlaps) {
        featuredLabels.push(cand);
      }
    }

    return {
      points,
      categoryCounts,
      xMaxM,
      useSqrtX,
      xTicks,
      yMin,
      yMax,
      yTicks,
      sweetFeeM,
      sweetAbilityMin,
      sweetSpotX,
      sweetSpotY,
      sweetSpotCount,
      featuredLabels,
      toX,
      toY,
    };
  }, [cappedItems, yMetric, padLeft, padTop, plotW, plotH]);

  const visiblePoints = useMemo(() => {
    if (activeCategory === "all") return chartData.points;
    return chartData.points.filter((p) => p.category === activeCategory);
  }, [chartData.points, activeCategory]);

  const hoveredPoint = useMemo(() => {
    if (!hoveredId) return null;
    return (
      visiblePoints.find(
        (p) => (p.item.refKey || `u_${p.item.uid}`) === hoveredId
      ) ?? null
    );
  }, [visiblePoints, hoveredId]);

  const sweetGradId = `bargain-sweet-${uid}`;

  // Tooltip smart positioning inside container
  const hoveredLeftPct = hoveredPoint ? (hoveredPoint.cx / width) * 100 : 0;
  const hoveredTopPct = hoveredPoint ? (hoveredPoint.cy / height) * 100 : 0;
  const flipX = hoveredLeftPct > 58;
  const flipY = hoveredTopPct > 56;

  return (
    <section className="surface-card rounded-2xl p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-7 h-7 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Crosshair className="w-4 h-4" />
            </span>
            <h2 className="text-sm font-bold ink-primary tracking-tight">
              Ma trận Săn hàng hời — Giá vs Tiềm năng
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold surface-elevated ink-secondary tabular-nums">
              {isCapped
                ? `Top ${cappedItems.length} / ${items.length} mục tiêu`
                : `${cappedItems.length} mục tiêu`}
            </span>
            {chartData.sweetSpotCount > 0 && (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums ${
                  dark
                    ? "bg-emerald-500/18 text-emerald-300"
                    : "bg-emerald-500/14 text-emerald-700"
                }`}
              >
                <Sparkles className="w-3 h-3 shrink-0" />
                {chartData.sweetSpotCount} kèo Vùng Vàng
              </span>
            )}
          </div>
          <p className="text-[11.5px] ink-secondary">
            Trục ngang: Giá chuyển nhượng / Phí phá vỡ (£M) • Trục dọc:{" "}
            {yMetric === "pa" ? "Tiềm năng (PA)" : "Năng lực hiện tại (CA)"} • Độ lớn bong bóng = Dư địa phát triển (PA - CA)
          </p>
        </div>

        {/* Controls: [PA | CA] Segmented Toggle + Collapse Button */}
        <div className="flex items-center gap-2 shrink-0">
          {expanded && (
            <div
              className="surface-well p-0.5 rounded-xl inline-flex items-center gap-0.5"
              role="group"
              aria-label="Chọn trục tung PA hoặc CA"
            >
              <button
                type="button"
                onClick={() => setYMetric("pa")}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  yMetric === "pa"
                    ? "bg-accent"
                    : "ink-secondary hover:ink-primary"
                }`}
              >
                PA
              </button>
              <button
                type="button"
                onClick={() => setYMetric("ca")}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                  yMetric === "ca"
                    ? "bg-accent"
                    : "ink-secondary hover:ink-primary"
                }`}
              >
                CA
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="btn-tonal px-3 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {expanded ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Thu gọn</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Mở biểu đồ</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Chart Body */}
      {expanded && (
        <div className="space-y-3">
          {/* Interactive Category Legend + Bubble Size Key */}
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActiveCategory("all")}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                  activeCategory === "all"
                    ? "bg-accent"
                    : "surface-elevated ink-secondary hover:ink-primary"
                }`}
              >
                Tất cả ({chartData.points.length})
              </button>

              {CATEGORY_ORDER.map((catId) => {
                const meta = CATEGORIES[catId];
                const count = chartData.categoryCounts[catId];
                const isSelected = activeCategory === catId;
                return (
                  <button
                    key={catId}
                    type="button"
                    onClick={() =>
                      setActiveCategory((prev) =>
                        prev === catId ? "all" : catId
                      )
                    }
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                      isSelected
                        ? "surface-well ink-primary"
                        : "surface-elevated ink-secondary hover:ink-primary"
                    } ${count === 0 ? "opacity-45" : ""}`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: meta.color }}
                    />
                    <span>{meta.label}</span>
                    <span className="text-[10px] ink-muted tabular-nums">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Bubble Size Key */}
            <div className="inline-flex items-center gap-2 text-[10.5px] ink-muted">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-current opacity-40" />
                <span className="w-3 h-3 rounded-full bg-current opacity-55" />
                <span className="w-4 h-4 rounded-full bg-current opacity-75" />
              </span>
              <span>Kích thước = Dư địa (PA - CA)</span>
            </div>
          </div>

          {visiblePoints.length === 0 ? (
            <div className="surface-well rounded-2xl py-10 px-4 text-center text-xs ink-muted">
              Không có mục tiêu nào phù hợp để vẽ trên ma trận. Hãy thử chọn lại nhóm danh mục hoặc nới lỏng bộ lọc.
            </div>
          ) : (
            <div
              className="relative w-full rounded-2xl surface-well p-2"
              onMouseLeave={() => setHoveredId(null)}
            >
              <svg
                viewBox={`0 0 ${width} ${height}`}
                className="w-full h-auto block select-none overflow-visible"
                role="img"
                aria-label="Ma trận Săn hàng hời theo Giá chuyển nhượng và Tiềm năng"
              >
                <defs>
                  <linearGradient id={sweetGradId} x1="0" y1="0" x2="1" y2="1">
                    <stop
                      offset="0%"
                      stopColor="#22d36b"
                      stopOpacity={dark ? 0.19 : 0.16}
                    />
                    <stop
                      offset="100%"
                      stopColor="#22d36b"
                      stopOpacity={dark ? 0.04 : 0.03}
                    />
                  </linearGradient>
                </defs>

                {/* Sweet Spot (Top-Left Quadrant: High PA/CA + Low Fee) */}
                <g>
                  <rect
                    x={padLeft}
                    y={padTop}
                    width={Math.max(0, chartData.sweetSpotX - padLeft)}
                    height={Math.max(0, chartData.sweetSpotY - padTop)}
                    rx={8}
                    fill={`url(#${sweetGradId})`}
                  />
                  {/* Subtle dashed quadrant dividers */}
                  <line
                    x1={chartData.sweetSpotX}
                    y1={padTop}
                    x2={chartData.sweetSpotX}
                    y2={padTop + plotH}
                    stroke="#22d36b"
                    strokeOpacity={dark ? 0.34 : 0.38}
                    strokeDasharray="4 4"
                    strokeWidth={1.1}
                  />
                  <line
                    x1={padLeft}
                    y1={chartData.sweetSpotY}
                    x2={padLeft + plotW}
                    y2={chartData.sweetSpotY}
                    stroke="#22d36b"
                    strokeOpacity={dark ? 0.34 : 0.38}
                    strokeDasharray="4 4"
                    strokeWidth={1.1}
                  />

                  {/* Sweet Spot Top-Left Badge */}
                  <g transform={`translate(${padLeft + 10}, ${padTop + 10})`}>
                    <rect
                      x={0}
                      y={0}
                      width={158}
                      height={31}
                      rx={8}
                      fill="var(--bg-elevated)"
                      fillOpacity={0.86}
                    />
                    <circle cx={11} cy={11} r={3.5} fill="#22d36b" />
                    <text
                      x={20}
                      y={14}
                      fill="var(--ink-primary)"
                      fontSize="9.5"
                      fontWeight="800"
                    >
                      Sweet Spot (Hàng hời)
                    </text>
                    <text
                      x={10}
                      y={25.5}
                      fill="var(--ink-secondary)"
                      fontSize="8.5"
                      fontWeight="600"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      ≤ {formatFeeAxisTick(chartData.sweetFeeM)} •{" "}
                      {yMetric.toUpperCase()} ≥ {chartData.sweetAbilityMin}
                    </text>
                  </g>
                </g>

                {/* Horizontal Y-Axis Gridlines & Labels */}
                {chartData.yTicks.map((tick) => {
                  const y = chartData.toY(tick);
                  const isBase = tick === chartData.yMin;
                  return (
                    <g key={`yt-${tick}`}>
                      <line
                        x1={padLeft}
                        y1={y}
                        x2={padLeft + plotW}
                        y2={y}
                        stroke="var(--ink-muted)"
                        strokeOpacity={isBase ? 0.28 : 0.14}
                        strokeDasharray={isBase ? undefined : "2.5 3.5"}
                        strokeWidth={isBase ? 1 : 0.85}
                      />
                      <text
                        x={padLeft - 9}
                        y={y + 3.5}
                        textAnchor="end"
                        fill="var(--ink-muted)"
                        fontSize="10"
                        fontWeight="600"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {tick}
                      </text>
                    </g>
                  );
                })}

                {/* Vertical X-Axis Gridlines & Labels */}
                {chartData.xTicks.map((tick) => {
                  const x = chartData.toX(tick);
                  const isZero = tick === 0;
                  return (
                    <g key={`xt-${tick}`}>
                      <line
                        x1={x}
                        y1={padTop}
                        x2={x}
                        y2={padTop + plotH}
                        stroke="var(--ink-muted)"
                        strokeOpacity={isZero ? 0.28 : 0.12}
                        strokeDasharray={isZero ? undefined : "2.5 3.5"}
                        strokeWidth={isZero ? 1 : 0.85}
                      />
                      <text
                        x={x}
                        y={padTop + plotH + 16}
                        textAnchor={
                          isZero
                            ? "start"
                            : tick >= chartData.xMaxM
                            ? "end"
                            : "middle"
                        }
                        fill="var(--ink-muted)"
                        fontSize="10"
                        fontWeight="600"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {formatFeeAxisTick(tick)}
                      </text>
                    </g>
                  );
                })}

                {/* Axis Titles */}
                <text
                  x={15}
                  y={padTop + plotH / 2}
                  textAnchor="middle"
                  fill="var(--ink-secondary)"
                  fontSize="10.5"
                  fontWeight="700"
                  transform={`rotate(-90, 15, ${padTop + plotH / 2})`}
                >
                  {yMetric === "pa" ? "Tiềm năng (PA)" : "Năng lực (CA)"}
                </text>

                <text
                  x={padLeft + plotW / 2}
                  y={height - 7}
                  textAnchor="middle"
                  fill="var(--ink-secondary)"
                  fontSize="10.5"
                  fontWeight="700"
                >
                  Giá chuyển nhượng / Phí phá vỡ (£M)
                  {chartData.useSqrtX ? " • Thang phi tuyến ưu tiên giá hời" : ""}
                </text>

                {/* Active Hover Crosshair Projections */}
                {hoveredPoint && (
                  <g pointerEvents="none">
                    <line
                      x1={hoveredPoint.cx}
                      y1={hoveredPoint.cy}
                      x2={hoveredPoint.cx}
                      y2={padTop + plotH}
                      stroke={hoveredPoint.color}
                      strokeOpacity={0.55}
                      strokeWidth={1.1}
                      strokeDasharray="3 2.5"
                    />
                    <line
                      x1={padLeft}
                      y1={hoveredPoint.cy}
                      x2={hoveredPoint.cx}
                      y2={hoveredPoint.cy}
                      stroke={hoveredPoint.color}
                      strokeOpacity={0.55}
                      strokeWidth={1.1}
                      strokeDasharray="3 2.5"
                    />

                    {/* Axis Value Pills on Hover */}
                    <rect
                      x={padLeft - 36}
                      y={hoveredPoint.cy - 8.5}
                      width={31}
                      height={17}
                      rx={5}
                      fill={hoveredPoint.color}
                    />
                    <text
                      x={padLeft - 20.5}
                      y={hoveredPoint.cy + 3.5}
                      textAnchor="middle"
                      fill="#04150a"
                      fontSize="9.5"
                      fontWeight="800"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {hoveredPoint.yVal}
                    </text>

                    <rect
                      x={clamp(
                        hoveredPoint.cx - 24,
                        padLeft,
                        padLeft + plotW - 48
                      )}
                      y={padTop + plotH + 4}
                      width={48}
                      height={16}
                      rx={5}
                      fill={hoveredPoint.color}
                    />
                    <text
                      x={clamp(
                        hoveredPoint.cx,
                        padLeft + 24,
                        padLeft + plotW - 24
                      )}
                      y={padTop + plotH + 15}
                      textAnchor="middle"
                      fill="#04150a"
                      fontSize="9"
                      fontWeight="800"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {hoveredPoint.feeGbp > 0
                        ? formatGbpCompact(hoveredPoint.feeGbp)
                        : "£0"}
                    </text>
                  </g>
                )}

                {/* Plotted Player Bubbles (non-hovered first) */}
                {visiblePoints.map((pt) => {
                  const id = pt.item.refKey || `u_${pt.item.uid}`;
                  if (hoveredId === id) return null;
                  const dimmed = Boolean(hoveredId);

                  return (
                    <g
                      key={id}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredId(id)}
                      onClick={() => onOpenPlayer(pt.item.refKey, pt.item.name)}
                    >
                      {/* Subtle glow for Sweet Spot wonderkids / clauses */}
                      {pt.inSweetSpot && !dimmed && (
                        <circle
                          cx={pt.cx}
                          cy={pt.cy}
                          r={pt.radius + 3.2}
                          fill={pt.color}
                          fillOpacity={0.14}
                        />
                      )}
                      <circle
                        cx={pt.cx}
                        cy={pt.cy}
                        r={pt.radius}
                        fill={pt.color}
                        fillOpacity={dimmed ? 0.34 : dark ? 0.8 : 0.84}
                        stroke="var(--bg-well)"
                        strokeWidth={1.35}
                      />
                    </g>
                  );
                })}

                {/* Spotlight Name Tags for top Sweet Spot steals (hidden while hovering) */}
                {!hoveredPoint &&
                  chartData.featuredLabels
                    .filter(
                      (p) =>
                        activeCategory === "all" ||
                        p.category === activeCategory
                    )
                    .map((pt) => {
                      const shortName =
                        pt.item.name.length > 15
                          ? `${pt.item.name.slice(0, 14)}…`
                          : pt.item.name;
                      const labelY =
                        pt.cy - pt.radius - 6 < padTop + 44
                          ? pt.cy + pt.radius + 11
                          : pt.cy - pt.radius - 5;
                      return (
                        <text
                          key={`lbl-${pt.item.refKey || pt.item.uid}`}
                          x={pt.cx}
                          y={labelY}
                          textAnchor="middle"
                          fill="var(--ink-primary)"
                          fontSize="9"
                          fontWeight="700"
                          pointerEvents="none"
                          opacity={0.86}
                        >
                          {shortName}
                        </text>
                      );
                    })}

                {/* Active Hovered Bubble Rendered Topmost */}
                {hoveredPoint && (
                  <g
                    className="cursor-pointer"
                    onClick={() =>
                      onOpenPlayer(
                        hoveredPoint.item.refKey,
                        hoveredPoint.item.name
                      )
                    }
                  >
                    <circle
                      cx={hoveredPoint.cx}
                      cy={hoveredPoint.cy}
                      r={hoveredPoint.radius + 6.5}
                      fill={hoveredPoint.color}
                      fillOpacity={0.26}
                    />
                    <circle
                      cx={hoveredPoint.cx}
                      cy={hoveredPoint.cy}
                      r={hoveredPoint.radius + 1.8}
                      fill={hoveredPoint.color}
                      stroke="var(--ink-primary)"
                      strokeWidth={2}
                    />
                  </g>
                )}
              </svg>

              {/* Floating Interactive Tooltip */}
              {hoveredPoint && (
                <div
                  className="pointer-events-none absolute z-20 w-[256px] surface-modal rounded-2xl p-3 space-y-2"
                  style={{
                    left: flipX
                      ? `max(8px, calc(${hoveredLeftPct.toFixed(1)}% - 270px))`
                      : `min(calc(100% - 264px), calc(${hoveredLeftPct.toFixed(1)}% + 14px))`,
                    top: flipY
                      ? `max(8px, calc(${hoveredTopPct.toFixed(1)}% - 172px))`
                      : `min(calc(100% - 178px), calc(${hoveredTopPct.toFixed(1)}% + 10px))`,
                  }}
                >
                  {/* Name + Category Pill */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold ink-primary truncate">
                        {hoveredPoint.item.name}
                      </div>
                      <div className="text-[10.5px] ink-secondary truncate">
                        {hoveredPoint.item.isFreeAgent
                          ? "Cầu thủ tự do"
                          : hoveredPoint.item.club || "Không rõ CLB"}
                        {hoveredPoint.item.age > 0
                          ? ` • ${hoveredPoint.item.age} tuổi`
                          : ""}
                      </div>
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                        dark
                          ? CATEGORIES[hoveredPoint.category].badgeDark
                          : CATEGORIES[hoveredPoint.category].badgeLight
                      }`}
                    >
                      {CATEGORIES[hoveredPoint.category].label}
                    </span>
                  </div>

                  {/* Position + CA / PA (+headroom) */}
                  <div className="surface-well rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 text-[11px]">
                    <span className="px-1.5 py-0.5 rounded-md surface-elevated font-bold ink-primary text-[10px]">
                      {hoveredPoint.item.position || "—"}
                    </span>
                    <div className="flex items-center gap-1 tabular-nums">
                      <span className="ink-muted text-[10px]">CA/PA</span>
                      <span className="font-bold ink-secondary">
                        {hoveredPoint.item.ca}
                      </span>
                      <span className="ink-muted">/</span>
                      <span className="font-extrabold ink-primary">
                        {hoveredPoint.effPa}
                      </span>
                      {hoveredPoint.headroom > 0 && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-extrabold ${
                            dark
                              ? "bg-emerald-500/18 text-emerald-300"
                              : "bg-emerald-500/14 text-emerald-700"
                          }`}
                        >
                          +{hoveredPoint.headroom}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Fee / Release Clause + Bargain Score / Discount */}
                  <div className="grid grid-cols-2 gap-1.5 text-[10.5px] tabular-nums">
                    <div className="surface-well rounded-xl px-2.5 py-1.5">
                      <div className="text-[9.5px] ink-muted">
                        {hoveredPoint.feeSourceLabel}
                      </div>
                      <div className="font-extrabold ink-primary flex items-center gap-1">
                        <span>
                          {hoveredPoint.feeGbp > 0
                            ? formatGbpCompact(hoveredPoint.feeGbp)
                            : "£0"}
                        </span>
                        {hoveredPoint.item.valueDiscountPct > 0 && (
                          <span
                            className={`text-[9.5px] font-extrabold ${
                              dark ? "text-emerald-300" : "text-emerald-700"
                            }`}
                          >
                            -{hoveredPoint.item.valueDiscountPct}%
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="surface-well rounded-xl px-2.5 py-1.5">
                      <div className="text-[9.5px] ink-muted">Điểm Hời</div>
                      <div className="font-extrabold text-accent flex items-center gap-1">
                        <span>{hoveredPoint.item.bargainScore}/100</span>
                        {hoveredPoint.inSweetSpot && (
                          <span className="text-[9px] ink-secondary font-semibold">
                            • Vàng
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Click Action Cue */}
                  <div className="flex items-center justify-between text-[10px] ink-muted pt-0.5">
                    <span>
                      {hoveredPoint.item.isFreeAgent
                        ? "Có thể ký tự do ngay"
                        : hoveredPoint.item.monthsLeft >= 0 &&
                          hoveredPoint.item.monthsLeft <= 12
                        ? `HĐ còn ${hoveredPoint.item.monthsLeft} tháng`
                        : "Nhấn bong bóng để chỉnh sửa"}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-accent font-semibold">
                      Mở Trình sửa
                      <ArrowUpRight className="w-3 h-3" />
                    </span>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Subtle Footer Guidance */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] ink-muted">
            <span>
              Di chuột vào bong bóng để xem chi tiết • Nhấn trực tiếp bong bóng để mở cầu thủ trong Trình sửa
            </span>
            {isCapped && (
              <span className="tabular-nums">
                Đang hiển thị top {cappedItems.length} mục tiêu có Điểm Hời cao nhất để đảm bảo 60fps
              </span>
            )}
          </div>
        </div>
      )}
    </section>
  );
});

BargainScatterChart.displayName = "BargainScatterChart";
