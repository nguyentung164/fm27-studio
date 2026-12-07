import React, { useId, useMemo, useState } from "react";
import { ArrowUpRight, Crosshair, Info } from "lucide-react";
import {
  formatCurrencyCompact,
  type WageAnomaly,
  type WageRosterItem,
} from "../../utils/financeRadar";

export interface WageValueScatterChartProps {
  roster: WageRosterItem[];
  currency?: string;
  dark: boolean;
  loading?: boolean;
  anomalyByRefKey?: Record<string, WageAnomaly>;
  onOpenPlayer: (refKey: string, name: string) => void;
}

type ValueStatus = "underpaid" | "fair" | "overpaid";
type ScatterFilter = "all" | "overpaid" | "underpaid" | "core";

interface ScatterPoint {
  player: WageRosterItem;
  ca: number;
  effectivePa: number;
  weeklyWage: number;
  expectedWage: number;
  deltaWage: number;
  deltaPct: number;
  status: ValueStatus;
  isCoreMatch: boolean;
  quadrant: "bargain" | "core" | "overpaid" | "youth";
  radius: number;
  cx: number;
  cy: number;
  shortName: string;
}

const SVG_W = 600;
const SVG_H = 344;
const PAD_L = 56;
const PAD_R = 18;
const PAD_T = 18;
const PAD_B = 42;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

const STATUS_COLOR: Record<ValueStatus, string> = {
  underpaid: "#22d36b",
  fair: "#38bdf8",
  overpaid: "#fb7185",
};

const NEGATIVE_PA_APPROX: Record<number, number> = {
  [-10]: 185,
  [-9]: 165,
  [-8]: 145,
  [-7]: 125,
  [-6]: 105,
  [-5]: 85,
  [-4]: 70,
  [-3]: 55,
  [-2]: 40,
  [-1]: 25,
};

function resolveEffectivePa(pa: number, ca: number): number {
  if (pa > 0) return Math.min(200, pa);
  if (pa < 0 && pa >= -10) return NEGATIVE_PA_APPROX[pa] ?? Math.max(ca, 120);
  return Math.max(ca, 100);
}

function formatPaText(pa: number): string {
  if (pa > 0) return `${pa}`;
  if (pa < 0 && pa >= -10) return `${pa}`;
  return "—";
}

function getShortPlayerName(fullName: string): string {
  const parts = (fullName || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || "—";
  const last = parts[parts.length - 1];
  if (last.length >= 3) return last;
  return parts.slice(-2).join(" ");
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

function computeNiceStep(rawRange: number, targetTicks: number): number {
  if (rawRange <= 0) return 10;
  const rough = rawRange / Math.max(1, targetTicks);
  const exp = Math.floor(Math.log10(rough));
  const pow10 = Math.pow(10, exp);
  const frac = rough / pow10;
  let niceFrac = 1;
  if (frac <= 1.2) niceFrac = 1;
  else if (frac <= 2.2) niceFrac = 2;
  else if (frac <= 2.7) niceFrac = 2.5;
  else if (frac <= 5.5) niceFrac = 5;
  else niceFrac = 10;
  return niceFrac * pow10;
}

function formatWageTick(value: number, currency: string): string {
  if (value <= 0) return `${currency}0`;
  if (value >= 1_000_000) {
    const m = (value / 1_000_000).toFixed(1).replace(/\.0$/, "");
    return `${currency}${m}M`;
  }
  if (value >= 1_000) {
    const k =
      value < 10_000
        ? (value / 1_000).toFixed(1).replace(/\.0$/, "")
        : Math.round(value / 1_000).toString();
    return `${currency}${k}k`;
  }
  return `${currency}${Math.round(value)}`;
}

function formatSignedCurrency(
  delta: number,
  currency: string,
  suffix = "/w"
): string {
  const absFormatted = formatCurrencyCompact(Math.abs(delta), currency, suffix);
  if (delta > 0) return `+${absFormatted}`;
  if (delta < 0) return `−${absFormatted}`;
  return `${currency}0${suffix}`;
}

export function computeWageRegression(
  cas: number[],
  wages: number[]
): { slope: number; intercept: number; meanCa: number; meanWage: number } {
  const n = Math.min(cas.length, wages.length);
  if (n === 0) {
    return { slope: 0, intercept: 0, meanCa: 0, meanWage: 0 };
  }
  const meanCa = cas.slice(0, n).reduce((s, v) => s + v, 0) / n;
  const meanWage = wages.slice(0, n).reduce((s, v) => s + v, 0) / n;

  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = cas[i] - meanCa;
    const dy = wages[i] - meanWage;
    sxx += dx * dx;
    sxy += dx * dy;
  }

  let slope = sxx > 1e-6 ? sxy / sxx : 0;
  let intercept = meanWage - slope * meanCa;

  if (n < 3 || !Number.isFinite(slope) || slope <= 0) {
    slope = meanCa > 0 ? meanWage / meanCa : 0;
    intercept = 0;
  }

  return { slope, intercept, meanCa, meanWage };
}

export const WageValueScatterChart: React.FC<WageValueScatterChartProps> = React.memo(({
  roster,
  currency = "£",
  dark,
  loading = false,
  anomalyByRefKey,
  onOpenPlayer,
}) => {
  const uid = useId().replace(/:/g, "");
  const clipId = `wage-scatter-clip-${uid}`;

  const [filter, setFilter] = useState<ScatterFilter>("all");
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const model = useMemo(() => {
    const valid = roster.filter(
      (p) => Number.isFinite(p.ca) && p.ca > 0 && Number.isFinite(p.weeklyWage) && p.weeklyWage > 0
    );

    if (valid.length === 0) {
      return null;
    }

    const cas = valid.map((p) => p.ca);
    const wages = valid.map((p) => p.weeklyWage);

    const rawMinCa = Math.min(...cas);
    const rawMaxCa = Math.max(...cas);
    const rawMaxWage = Math.max(...wages);

    // Adaptive X (CA) domain with clean 5-point ticks
    const caSpan = Math.max(20, rawMaxCa - rawMinCa);
    const caPad = Math.max(5, Math.round(caSpan * 0.14));
    let xMin = Math.max(1, Math.floor((rawMinCa - caPad) / 5) * 5);
    let xMax = Math.min(200, Math.ceil((rawMaxCa + caPad) / 5) * 5);
    if (xMax - xMin < 20) {
      const center = Math.round((rawMinCa + rawMaxCa) / 2);
      xMin = Math.max(1, Math.floor((center - 12) / 5) * 5);
      xMax = Math.min(200, xMin + 25);
    }

    // Adaptive Y (Weekly Wage) domain starting from 0
    const paddedMaxWage = Math.max(1_000, rawMaxWage * 1.14);
    const yStep = computeNiceStep(paddedMaxWage, 4);
    const yMax = Math.ceil(paddedMaxWage / yStep) * yStep;

    const xTicks: number[] = [];
    const xStep = computeNiceStep(xMax - xMin, 5);
    const firstXTick = Math.ceil(xMin / xStep) * xStep;
    for (let v = firstXTick; v <= xMax; v += xStep) {
      xTicks.push(Math.round(v));
    }

    const yTicks: number[] = [];
    for (let v = 0; v <= yMax + yStep * 0.01; v += yStep) {
      yTicks.push(Math.round(v));
    }

    const xToPx = (ca: number) =>
      PAD_L + ((ca - xMin) / Math.max(1, xMax - xMin)) * PLOT_W;
    const yToPx = (wage: number) =>
      PAD_T + PLOT_H - (wage / Math.max(1, yMax)) * PLOT_H;

    // Medians & ordinary least-squares regression: wage = intercept + slope * ca
    const midCa = medianOf(cas);
    const midWage = medianOf(wages);
    const { slope, intercept, meanWage } = computeWageRegression(cas, wages);

    const minExpectedFloor = Math.max(500, Math.round(midWage * 0.14));

    const predictWage = (ca: number) =>
      Math.max(minExpectedFloor, intercept + slope * ca);

    // Trendline endpoints inside plot coordinates (exact intersections with plot bounds)
    const rawYAtXMin = intercept + slope * xMin;
    const rawYAtXMax = intercept + slope * xMax;

    let lineStartX = xMin;
    let lineStartY = rawYAtXMin;
    if (lineStartY < 0 && slope > 0) {
      lineStartX = Math.min(xMax, -intercept / slope);
      lineStartY = 0;
    } else if (lineStartY > yMax && slope < 0) {
      lineStartX = Math.min(xMax, (yMax - intercept) / slope);
      lineStartY = yMax;
    }

    let lineEndX = xMax;
    let lineEndY = rawYAtXMax;
    if (lineEndY > yMax && slope > 0) {
      lineEndX = Math.max(xMin, (yMax - intercept) / slope);
      lineEndY = yMax;
    } else if (lineEndY < 0 && slope < 0) {
      lineEndX = Math.max(xMin, -intercept / slope);
      lineEndY = 0;
    }

    const basePoints: ScatterPoint[] = valid.map((p) => {
      const effectivePa = resolveEffectivePa(p.pa, p.ca);
      const expectedWage = Math.round(predictWage(p.ca));
      const deltaWage = p.weeklyWage - expectedWage;
      const deltaPct =
        expectedWage > 0 ? (deltaWage / expectedWage) * 100 : 0;
      const anomaly = anomalyByRefKey?.[p.refKey];

      const significantDelta = Math.max(6_000, meanWage * 0.16);

      let status: ValueStatus = "fair";
      if (
        anomaly?.kind === "burden" ||
        (deltaPct >= 26 && deltaWage >= significantDelta) ||
        (p.ca < midCa - 2 && p.weeklyWage > midWage * 1.25 && deltaPct >= 14)
      ) {
        status = "overpaid";
      } else if (
        anomaly?.kind === "bargain" ||
        (deltaPct <= -22 && p.ca >= midCa - 4) ||
        (p.ca >= midCa && p.weeklyWage <= midWage * 0.85 && deltaPct <= -10)
      ) {
        status = "underpaid";
      }

      const quadrant: ScatterPoint["quadrant"] =
        p.ca >= midCa
          ? p.weeklyWage > midWage
            ? "core"
            : "bargain"
          : p.weeklyWage > midWage
          ? "overpaid"
          : "youth";

      const isCoreMatch =
        status === "fair" &&
        (quadrant === "core" ||
          p.ca >= Math.max(142, midCa) ||
          p.tier === "superstar" ||
          p.tier === "core");

      // Radius scaled smoothly by effective PA (4.8px .. 8.8px)
      const paNorm = Math.max(0, Math.min(1, (effectivePa - 105) / 85));
      const radius = 4.8 + paNorm * 4.0;

      return {
        player: p,
        ca: p.ca,
        effectivePa,
        weeklyWage: p.weeklyWage,
        expectedWage,
        deltaWage,
        deltaPct,
        status,
        isCoreMatch,
        quadrant,
        radius,
        cx: xToPx(p.ca),
        cy: yToPx(p.weeklyWage),
        shortName: getShortPlayerName(p.name),
      };
    });

    // Deterministic gentle nudge only for near-identical coordinates so every dot is clickable
    const placed: ScatterPoint[] = [];
    for (let i = 0; i < basePoints.length; i++) {
      const pt = { ...basePoints[i] };
      let collisions = 0;
      for (let j = 0; j < placed.length; j++) {
        const dx = pt.cx - placed[j].cx;
        const dy = pt.cy - placed[j].cy;
        if (dx * dx + dy * dy < 25) {
          collisions += 1;
        }
      }
      if (collisions > 0) {
        const angle = ((pt.player.uid || i * 37) % 12) * ((Math.PI * 2) / 12) + collisions * 1.1;
        const dist = Math.min(8, 3.2 + collisions * 2.1);
        pt.cx = Math.max(
          PAD_L + pt.radius + 2,
          Math.min(PAD_L + PLOT_W - pt.radius - 2, pt.cx + Math.cos(angle) * dist)
        );
        pt.cy = Math.max(
          PAD_T + pt.radius + 2,
          Math.min(PAD_T + PLOT_H - pt.radius - 2, pt.cy + Math.sin(angle) * dist)
        );
      }
      placed.push(pt);
    }

    // Select up to 5 standout points for subtle direct labels (collision-checked)
    const labelCandidates: ScatterPoint[] = [];
    const byOverpaid = [...placed]
      .filter((p) => p.status === "overpaid")
      .sort((a, b) => b.deltaWage - a.deltaWage);
    const byBargain = [...placed]
      .filter((p) => p.status === "underpaid")
      .sort((a, b) => a.deltaWage - b.deltaWage);
    const byStar = [...placed]
      .filter((p) => p.isCoreMatch)
      .sort((a, b) => b.ca - a.ca || b.weeklyWage - a.weeklyWage);

    for (const pick of [
      byOverpaid[0],
      byOverpaid[1],
      byBargain[0],
      byBargain[1],
      byStar[0],
    ]) {
      if (!pick) continue;
      if (labelCandidates.some((c) => c.player.refKey === pick.player.refKey)) continue;
      const tooClose = labelCandidates.some(
        (c) => Math.abs(c.cx - pick.cx) < 56 && Math.abs(c.cy - pick.cy) < 18
      );
      if (!tooClose) labelCandidates.push(pick);
    }

    const counts = {
      all: placed.length,
      overpaid: placed.filter((p) => p.status === "overpaid").length,
      underpaid: placed.filter((p) => p.status === "underpaid").length,
      core: placed.filter((p) => p.isCoreMatch).length,
    };

    const usesKUnit = yMax >= 5_000;

    return {
      points: placed,
      labeledRefKeys: new Set(labelCandidates.map((p) => p.player.refKey)),
      counts,
      xMin,
      xMax,
      yMax,
      xTicks,
      yTicks,
      midCa,
      midWage,
      midX: xToPx(midCa),
      midY: yToPx(midWage),
      trendX1: xToPx(lineStartX),
      trendY1: yToPx(lineStartY),
      trendX2: xToPx(lineEndX),
      trendY2: yToPx(lineEndY),
      usesKUnit,
      omittedCount: roster.length - valid.length,
    };
  }, [roster, anomalyByRefKey]);

  const matchesFilter = (pt: ScatterPoint): boolean => {
    if (filter === "all") return true;
    if (filter === "overpaid") return pt.status === "overpaid";
    if (filter === "underpaid") return pt.status === "underpaid";
    return pt.isCoreMatch;
  };

  const hoveredPoint = useMemo(() => {
    if (!model || !hoveredKey) return null;
    return model.points.find((p) => p.player.refKey === hoveredKey) ?? null;
  }, [model, hoveredKey]);

  if (loading && roster.length === 0) {
    return (
      <div className="surface-card rounded-2xl p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-2">
            <div className="skeleton h-4 w-56 rounded-lg" />
            <div className="skeleton h-3 w-40 rounded-lg" />
          </div>
          <div className="skeleton h-7 w-44 rounded-xl" />
        </div>
        <div className="skeleton h-[290px] w-full rounded-2xl" />
      </div>
    );
  }

  if (!model) {
    return (
      <div className="surface-card rounded-2xl p-5 flex flex-col justify-between gap-4">
        <div>
          <h3 className="text-sm font-bold ink-primary flex items-center gap-2">
            <Crosshair className="w-4 h-4 text-accent shrink-0" />
            <span>Ma trận Lương vs Năng lực — Value for Money</span>
          </h3>
          <p className="text-xs ink-secondary mt-0.5">
            Phân tích hiệu suất chi trả lương tuần theo điểm CA và tiềm năng PA
          </p>
        </div>
        <div className="surface-well rounded-2xl p-8 text-center flex flex-col items-center justify-center gap-2 min-h-[250px]">
          <Info className="w-5 h-5 ink-muted" />
          <div className="text-xs font-bold ink-primary">
            Chưa đủ dữ liệu CA &amp; Quỹ lương
          </div>
          <p className="text-[11.5px] ink-muted max-w-xs leading-relaxed">
            Cần danh sách cầu thủ có cả chỉ số CA và mức lương tuần hợp lệ để dựng ma trận định giá.
          </p>
        </div>
      </div>
    );
  }

  const filterPills: Array<{
    id: ScatterFilter;
    label: string;
    count: number;
    dotColor?: string;
    activeClass: string;
  }> = [
    {
      id: "all",
      label: "Tất cả",
      count: model.counts.all,
      activeClass: "btn-primary",
    },
    {
      id: "overpaid",
      label: "Trả lố",
      count: model.counts.overpaid,
      dotColor: STATUS_COLOR.overpaid,
      activeClass: dark
        ? "bg-rose-500/24 text-rose-200"
        : "bg-rose-500/18 text-rose-700",
    },
    {
      id: "underpaid",
      label: "Hàng hời",
      count: model.counts.underpaid,
      dotColor: STATUS_COLOR.underpaid,
      activeClass: dark
        ? "bg-emerald-500/24 text-emerald-200"
        : "bg-emerald-500/18 text-emerald-700",
    },
    {
      id: "core",
      label: "Trụ cột",
      count: model.counts.core,
      dotColor: STATUS_COLOR.fair,
      activeClass: dark
        ? "bg-sky-500/24 text-sky-200"
        : "bg-sky-500/18 text-sky-700",
    },
  ];

  // Quadrant dimensions inside plot box
  const leftW = Math.max(0, model.midX - PAD_L);
  const rightW = Math.max(0, PAD_L + PLOT_W - model.midX);
  const topH = Math.max(0, model.midY - PAD_T);
  const bottomH = Math.max(0, PAD_T + PLOT_H - model.midY);

  // Render hovered dot last so it always sits on top
  const orderedPoints = hoveredPoint
    ? [
        ...model.points.filter((p) => p.player.refKey !== hoveredPoint.player.refKey),
        hoveredPoint,
      ]
    : model.points;

  // Responsive floating tooltip anchoring
  const tooltipLeftPct = hoveredPoint ? (hoveredPoint.cx / SVG_W) * 100 : 0;
  const tooltipTopPct = hoveredPoint ? (hoveredPoint.cy / SVG_H) * 100 : 0;
  const flipX = hoveredPoint ? hoveredPoint.cx > SVG_W * 0.5 : false;
  const flipY = hoveredPoint ? hoveredPoint.cy < SVG_H * 0.36 : false;

  return (
    <div className="surface-card rounded-2xl p-5 flex flex-col gap-3.5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2.5">
        <div className="min-w-0">
          <h3 className="text-sm font-bold ink-primary flex items-center gap-2">
            <Crosshair className="w-4 h-4 text-accent shrink-0" />
            <span className="truncate">Ma trận Lương vs Năng lực — Value for Money</span>
          </h3>
          <p className="text-[11.5px] ink-secondary mt-0.5 tabular-nums">
            Trung vị đội hình: <strong className="ink-primary font-semibold">CA {Math.round(model.midCa)}</strong> ·{" "}
            <strong className="ink-primary font-semibold">
              {formatCurrencyCompact(Math.round(model.midWage), currency, "/w")}
            </strong>
            {" · "}Cỡ chấm theo PA · Nhấn chấm để mở Editor
          </p>
        </div>
      </div>

      {/* Filter Pills */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 flex-wrap">
          {filterPills.map((pill) => {
            const active = filter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() =>
                  setFilter((cur) => (cur === pill.id && pill.id !== "all" ? "all" : pill.id))
                }
                className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer tabular-nums ${
                  active
                    ? pill.activeClass
                    : "surface-well ink-secondary hover:ink-primary"
                }`}
              >
                {pill.dotColor && (
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: pill.dotColor }}
                  />
                )}
                <span>{pill.label}</span>
                <span className="opacity-75">({pill.count})</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2.5 text-[10.5px] ink-muted">
          <span className="inline-flex items-center gap-1">
            <span
              className="w-3 h-0.5 inline-block rounded-full"
              style={{
                background:
                  "repeating-linear-gradient(90deg, var(--ink-secondary) 0 4px, transparent 4px 7px)",
              }}
            />
            <span>Đường lương hợp lý</span>
          </span>
        </div>
      </div>

      {/* Interactive SVG Plot Container */}
      <div className="relative rounded-2xl surface-well p-1.5">
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="w-full h-auto block select-none overflow-visible"
          role="img"
          aria-label="Biểu đồ phân tán Lương tuần theo chỉ số CA của đội hình"
          onMouseLeave={() => setHoveredKey(null)}
        >
          <defs>
            <clipPath id={clipId}>
              <rect
                x={PAD_L}
                y={PAD_T}
                width={PLOT_W}
                height={PLOT_H}
                rx={10}
                ry={10}
              />
            </clipPath>
          </defs>

          {/* Clipped Plot Canvas */}
          <g clipPath={`url(#${clipId})`}>
            {/* 4 Tonal Quadrant Zones */}
            {/* Top-Left: Overpaid (Rose tint) */}
            <rect
              x={PAD_L}
              y={PAD_T}
              width={leftW}
              height={topH}
              fill={dark ? "rgba(251, 113, 133, 0.095)" : "rgba(251, 113, 133, 0.08)"}
            />
            {/* Top-Right: Worthy Core (Sky tint) */}
            <rect
              x={model.midX}
              y={PAD_T}
              width={rightW}
              height={topH}
              fill={dark ? "rgba(56, 189, 248, 0.085)" : "rgba(56, 189, 248, 0.075)"}
            />
            {/* Bottom-Right: Bargain (Emerald tint) */}
            <rect
              x={model.midX}
              y={model.midY}
              width={rightW}
              height={bottomH}
              fill={dark ? "rgba(34, 211, 107, 0.095)" : "rgba(34, 211, 107, 0.085)"}
            />
            {/* Bottom-Left: Youth / Backup (Muted slate) */}
            <rect
              x={PAD_L}
              y={model.midY}
              width={leftW}
              height={bottomH}
              fill={dark ? "rgba(148, 163, 184, 0.045)" : "rgba(100, 116, 139, 0.05)"}
            />

            {/* Subtle Gridlines */}
            {model.yTicks.map((tick) => {
              const py = PAD_T + PLOT_H - (tick / Math.max(1, model.yMax)) * PLOT_H;
              return (
                <line
                  key={`gy-${tick}`}
                  x1={PAD_L}
                  y1={py}
                  x2={PAD_L + PLOT_W}
                  y2={py}
                  stroke="var(--ink-muted)"
                  strokeOpacity={tick === 0 ? 0.28 : 0.14}
                  strokeWidth={1}
                />
              );
            })}

            {model.xTicks.map((tick) => {
              const px =
                PAD_L + ((tick - model.xMin) / Math.max(1, model.xMax - model.xMin)) * PLOT_W;
              return (
                <line
                  key={`gx-${tick}`}
                  x1={px}
                  y1={PAD_T}
                  x2={px}
                  y2={PAD_T + PLOT_H}
                  stroke="var(--ink-muted)"
                  strokeOpacity={0.13}
                  strokeWidth={1}
                />
              );
            })}

            {/* Median Quadrant Crosshairs */}
            <line
              x1={model.midX}
              y1={PAD_T}
              x2={model.midX}
              y2={PAD_T + PLOT_H}
              stroke="var(--ink-muted)"
              strokeOpacity={0.28}
              strokeWidth={1}
              strokeDasharray="3 4"
            />
            <line
              x1={PAD_L}
              y1={model.midY}
              x2={PAD_L + PLOT_W}
              y2={model.midY}
              stroke="var(--ink-muted)"
              strokeOpacity={0.28}
              strokeWidth={1}
              strokeDasharray="3 4"
            />

            {/* Linear-Regression Fair Wage Trendline */}
            <line
              x1={model.trendX1}
              y1={model.trendY1}
              x2={model.trendX2}
              y2={model.trendY2}
              stroke="var(--ink-secondary)"
              strokeOpacity={0.72}
              strokeWidth={1.75}
              strokeDasharray="6 4"
              strokeLinecap="round"
            />

            {/* Subtle Quadrant Corner Labels */}
            <text
              x={PAD_L + 10}
              y={PAD_T + 15}
              fill={dark ? "#fda4af" : "#be123c"}
              fillOpacity={0.82}
              fontSize={9.5}
              fontWeight={700}
            >
              Trả lương lố (Overpaid)
            </text>
            <text
              x={PAD_L + PLOT_W - 10}
              y={PAD_T + 15}
              textAnchor="end"
              fill={dark ? "#7dd3fc" : "#0369a1"}
              fillOpacity={0.85}
              fontSize={9.5}
              fontWeight={700}
            >
              Trụ cột xứng đáng
            </text>
            <text
              x={PAD_L + PLOT_W - 10}
              y={PAD_T + PLOT_H - 9}
              textAnchor="end"
              fill={dark ? "#6ee7b7" : "#15803d"}
              fillOpacity={0.88}
              fontSize={9.5}
              fontWeight={700}
            >
              Hàng hời (CA cao · Lương thấp)
            </text>
            <text
              x={PAD_L + 10}
              y={PAD_T + PLOT_H - 9}
              fill="var(--ink-muted)"
              fillOpacity={0.88}
              fontSize={9.5}
              fontWeight={600}
            >
              Cầu thủ trẻ / Dự bị
            </text>

            {/* Hover Guide Crosshair */}
            {hoveredPoint && (
              <g pointerEvents="none">
                <line
                  x1={hoveredPoint.cx}
                  y1={hoveredPoint.cy}
                  x2={hoveredPoint.cx}
                  y2={PAD_T + PLOT_H}
                  stroke={STATUS_COLOR[hoveredPoint.status]}
                  strokeOpacity={0.48}
                  strokeWidth={1.1}
                  strokeDasharray="3 3"
                />
                <line
                  x1={PAD_L}
                  y1={hoveredPoint.cy}
                  x2={hoveredPoint.cx}
                  y2={hoveredPoint.cy}
                  stroke={STATUS_COLOR[hoveredPoint.status]}
                  strokeOpacity={0.48}
                  strokeWidth={1.1}
                  strokeDasharray="3 3"
                />
              </g>
            )}

            {/* Player Dots */}
            {orderedPoints.map((pt) => {
              const isHovered = hoveredPoint?.player.refKey === pt.player.refKey;
              const isMatched = matchesFilter(pt);
              const color = STATUS_COLOR[pt.status];
              const showDirectLabel =
                !hoveredPoint &&
                isMatched &&
                model.labeledRefKeys.has(pt.player.refKey);
              const labelOnLeft = pt.cx > PAD_L + PLOT_W - 88;

              return (
                <g
                  key={pt.player.refKey || `${pt.player.uid}-${pt.player.name}`}
                  className="cursor-pointer outline-none"
                  role="button"
                  tabIndex={0}
                  aria-label={`${pt.player.name}, CA ${pt.ca}, lương ${formatCurrencyCompact(
                    pt.weeklyWage,
                    currency,
                    "/w"
                  )}`}
                  onMouseEnter={() => setHoveredKey(pt.player.refKey)}
                  onFocus={() => setHoveredKey(pt.player.refKey)}
                  onBlur={() => setHoveredKey(null)}
                  onClick={() => onOpenPlayer(pt.player.refKey, pt.player.name)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onOpenPlayer(pt.player.refKey, pt.player.name);
                    }
                  }}
                >
                  {/* Soft Outer Halo on Hover or Active Filter */}
                  {(isHovered || (filter !== "all" && isMatched)) && (
                    <circle
                      cx={pt.cx}
                      cy={pt.cy}
                      r={isHovered ? pt.radius + 6 : pt.radius + 3.5}
                      fill={color}
                      fillOpacity={isHovered ? 0.24 : 0.14}
                      pointerEvents="none"
                    />
                  )}

                  {/* Main Dot */}
                  <circle
                    cx={pt.cx}
                    cy={pt.cy}
                    r={isHovered ? pt.radius + 1.8 : pt.radius}
                    fill={color}
                    fillOpacity={
                      isHovered
                        ? 1
                        : isMatched
                        ? pt.quadrant === "youth" && pt.status === "fair"
                          ? 0.72
                          : 0.92
                        : 0.14
                    }
                    stroke="var(--bg-card)"
                    strokeWidth={isHovered ? 2.2 : 1.4}
                    strokeOpacity={isMatched || isHovered ? 0.92 : 0.2}
                    style={{ transition: "r 0.14s ease, fill-opacity 0.16s ease" }}
                  />

                  {/* Larger Invisible Hit Area for Easy Clicking */}
                  <circle
                    cx={pt.cx}
                    cy={pt.cy}
                    r={Math.max(11, pt.radius + 5)}
                    fill="transparent"
                  />

                  {/* Subtle Outlier Name Tag */}
                  {showDirectLabel && (
                    <text
                      x={labelOnLeft ? pt.cx - pt.radius - 5 : pt.cx + pt.radius + 5}
                      y={pt.cy + 3}
                      textAnchor={labelOnLeft ? "end" : "start"}
                      fill="var(--ink-primary)"
                      fillOpacity={0.78}
                      fontSize={9}
                      fontWeight={600}
                      pointerEvents="none"
                    >
                      {pt.shortName}
                    </text>
                  )}
                </g>
              );
            })}
          </g>

          {/* Y-Axis Tick Labels */}
          {model.yTicks.map((tick) => {
            const py = PAD_T + PLOT_H - (tick / Math.max(1, model.yMax)) * PLOT_H;
            return (
              <text
                key={`yl-${tick}`}
                x={PAD_L - 8}
                y={py + 3.5}
                textAnchor="end"
                fill="var(--ink-muted)"
                fontSize={9.5}
                fontWeight={600}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {formatWageTick(tick, currency)}
              </text>
            );
          })}

          {/* X-Axis Tick Labels */}
          {model.xTicks.map((tick) => {
            const px =
              PAD_L + ((tick - model.xMin) / Math.max(1, model.xMax - model.xMin)) * PLOT_W;
            return (
              <text
                key={`xl-${tick}`}
                x={px}
                y={PAD_T + PLOT_H + 16}
                textAnchor="middle"
                fill="var(--ink-muted)"
                fontSize={9.5}
                fontWeight={600}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {tick}
              </text>
            );
          })}

          {/* Axis Titles */}
          <text
            x={PAD_L + PLOT_W / 2}
            y={SVG_H - 6}
            textAnchor="middle"
            fill="var(--ink-secondary)"
            fontSize={10}
            fontWeight={700}
          >
            Năng lực hiện tại (CA)
          </text>
          <text
            x={13}
            y={PAD_T + PLOT_H / 2}
            textAnchor="middle"
            fill="var(--ink-secondary)"
            fontSize={10}
            fontWeight={700}
            transform={`rotate(-90 13 ${PAD_T + PLOT_H / 2})`}
          >
            {model.usesKUnit ? `Lương tuần (${currency}k/w)` : `Lương tuần (${currency}/w)`}
          </text>
        </svg>

        {/* Floating Interactive Tooltip */}
        {hoveredPoint && (
          <div
            className="surface-modal rounded-2xl p-3 pointer-events-none absolute z-30 w-56 space-y-2"
            style={{
              left: `${tooltipLeftPct}%`,
              top: `${tooltipTopPct}%`,
              transform: `translate(${flipX ? "calc(-100% - 14px)" : "14px"}, ${
                flipY ? "12px" : "calc(-100% - 12px)"
              })`,
            }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-extrabold ink-primary truncate">
                  {hoveredPoint.player.name}
                </div>
                <div className="text-[10.5px] ink-secondary tabular-nums mt-0.5 flex items-center gap-1.5 flex-wrap">
                  <span className="px-1.5 py-0.5 rounded-md surface-elevated font-bold ink-primary text-[9.5px]">
                    {hoveredPoint.player.position || "—"}
                  </span>
                  <span>Tuổi {hoveredPoint.player.age > 0 ? hoveredPoint.player.age : "—"}</span>
                  <span className="ink-muted">·</span>
                  <span>
                    CA <strong className="ink-primary">{hoveredPoint.ca}</strong> / PA{" "}
                    <strong className="ink-primary">{formatPaText(hoveredPoint.player.pa)}</strong>
                  </span>
                </div>
              </div>
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0 mt-1"
                style={{ backgroundColor: STATUS_COLOR[hoveredPoint.status] }}
              />
            </div>

            <div className="surface-well rounded-xl p-2 space-y-1 text-[11px] tabular-nums">
              <div className="flex items-center justify-between gap-2">
                <span className="ink-muted">Lương hiện tại</span>
                <span className="font-extrabold ink-primary">
                  {formatCurrencyCompact(hoveredPoint.weeklyWage, currency, "/w")}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="ink-muted">Lương hợp lý kỳ vọng</span>
                <span className="font-semibold ink-secondary">
                  {formatCurrencyCompact(hoveredPoint.expectedWage, currency, "/w")}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="ink-muted">Chênh lệch</span>
                <span
                  className="font-extrabold"
                  style={{
                    color:
                      hoveredPoint.status === "overpaid"
                        ? dark
                          ? "#fda4af"
                          : "#e11d48"
                        : hoveredPoint.status === "underpaid"
                        ? dark
                          ? "#6ee7b7"
                          : "#15803d"
                        : dark
                        ? "#7dd3fc"
                        : "#0284c7",
                  }}
                >
                  {formatSignedCurrency(hoveredPoint.deltaWage, currency, "/w")} (
                  {hoveredPoint.deltaPct >= 0 ? "+" : ""}
                  {Math.round(hoveredPoint.deltaPct)}%)
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between text-[10px] ink-muted">
              <span className="font-semibold">
                {hoveredPoint.status === "overpaid"
                  ? "Đang trả lương vượt mức"
                  : hoveredPoint.status === "underpaid"
                  ? "Hiệu suất lương siêu hời"
                  : "Mức lương tương xứng năng lực"}
              </span>
              <span className="inline-flex items-center gap-0.5 text-accent font-semibold">
                <span>Editor</span>
                <ArrowUpRight className="w-3 h-3" />
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Compact Legend Footer */}
      <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] ink-secondary">
        <div className="flex items-center gap-3 flex-wrap">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-full"
              style={{ backgroundColor: STATUS_COLOR.underpaid }}
            />
            <span>Hàng hời</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-full"
              style={{ backgroundColor: STATUS_COLOR.fair }}
            />
            <span>Xứng đáng / Cân bằng</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-2.5 h-2.5 rounded-full"
              style={{ backgroundColor: STATUS_COLOR.overpaid }}
            />
            <span>Trả lương lố</span>
          </span>
        </div>

        {model.omittedCount > 0 && (
          <span className="text-[10.5px] ink-muted tabular-nums">
            Ẩn {model.omittedCount} cầu thủ thiếu CA/lương
          </span>
        )}
      </div>
    </div>
  );
});

WageValueScatterChart.displayName = "WageValueScatterChart";

export default WageValueScatterChart;
