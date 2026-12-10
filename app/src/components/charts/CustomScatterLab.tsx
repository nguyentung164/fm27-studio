import React, { useId, useMemo, useState } from "react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  Crosshair,
  Filter,
  Sparkles,
} from "lucide-react";
import { classifyPositionLine, type TacticalLine } from "../../utils/dataHub";
import {
  buildCustomScatterPoints,
  formatScatterMetricValue,
  SCATTER_METRICS,
  SCATTER_PRESETS,
  type CustomScatterPoint,
  type ScatterQuadrant,
} from "../../utils/customAnalytics";

export interface CustomScatterLabProps {
  players: Array<Record<string, unknown>>;
  dark: boolean;
  currencySymbol?: string;
  onOpenPlayer?: (refKey: string, name: string, uid?: number) => void;
}

type PositionFilter = "ALL" | TacticalLine;

const POSITION_FILTERS: ReadonlyArray<{ id: PositionFilter; label: string }> = [
  { id: "ALL", label: "Tất cả" },
  { id: "GK", label: "GK" },
  { id: "DEF", label: "DEF" },
  { id: "MID", label: "MID" },
  { id: "ATT", label: "ATT" },
];

const QUADRANT_META: Readonly<
  Record<
    ScatterQuadrant,
    {
      label: string;
      shortLabel: string;
      color: string;
      fillDark: string;
      fillLight: string;
      pillDark: string;
      pillLight: string;
    }
  >
> = {
  elite: {
    label: "Tinh hoa",
    shortLabel: "Tinh hoa",
    color: "#22d36b",
    fillDark: "rgba(34, 211, 107, 0.08)",
    fillLight: "rgba(16, 185, 129, 0.09)",
    pillDark: "bg-emerald-500/18 text-emerald-300",
    pillLight: "bg-emerald-500/14 text-emerald-700",
  },
  value_gem: {
    label: "Hiệu quả cao",
    shortLabel: "Hiệu quả",
    color: "#38bdf8",
    fillDark: "rgba(56, 189, 248, 0.06)",
    fillLight: "rgba(14, 165, 233, 0.07)",
    pillDark: "bg-sky-500/18 text-sky-300",
    pillLight: "bg-sky-500/14 text-sky-700",
  },
  volume_only: {
    label: "Khối lượng cao",
    shortLabel: "Khối lượng",
    color: "#f59e0b",
    fillDark: "rgba(245, 158, 11, 0.06)",
    fillLight: "rgba(245, 158, 11, 0.07)",
    pillDark: "bg-amber-500/18 text-amber-300",
    pillLight: "bg-amber-500/14 text-amber-700",
  },
  below_avg: {
    label: "Dưới trung bình",
    shortLabel: "Dưới TB",
    color: "#fb7185",
    fillDark: "rgba(251, 113, 133, 0.05)",
    fillLight: "rgba(244, 63, 94, 0.05)",
    pillDark: "bg-rose-500/16 text-rose-300",
    pillLight: "bg-rose-500/12 text-rose-700",
  },
};

const QUADRANT_ORDER: readonly ScatterQuadrant[] = [
  "elite",
  "value_gem",
  "volume_only",
  "below_avg",
];

// SVG geometry
const SVG_W = 640;
const SVG_H = 372;
const PAD_L = 58;
const PAD_R = 20;
const PAD_T = 22;
const PAD_B = 46;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

function shortSurname(fullName: string): string {
  const parts = (fullName || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const last = parts[parts.length - 1];
  return last.length > 11 ? `${last.slice(0, 10)}…` : last;
}

function buildAxisTicks(min: number, max: number, count = 5): number[] {
  const span = max - min;
  if (!Number.isFinite(span) || span <= 0) {
    return [min];
  }
  const ticks: number[] = [];
  for (let i = 0; i < count; i++) {
    ticks.push(min + (span * i) / (count - 1));
  }
  return ticks;
}

function formatAxisTick(metricId: string, val: number, currencySymbol: string): string {
  if (!Number.isFinite(val)) return "0";
  if (metricId === "weeklyWage") {
    if (val >= 1_000_000) return `${currencySymbol}${(val / 1_000_000).toFixed(1)}M`;
    if (val >= 1_000) return `${currencySymbol}${Math.round(val / 1_000)}k`;
    return `${currencySymbol}${Math.round(val)}`;
  }
  if (metricId === "minutes" || metricId === "ca" || metricId === "pa" || metricId === "age") {
    return `${Math.round(val)}`;
  }
  if (metricId === "passCompletionPct") {
    return `${Math.round(val)}%`;
  }
  return val.toFixed(2).replace(/\.00$/, "");
}

function formatDelta(val: number, avg: number, metricId: string, currencySymbol: string): string {
  const diff = val - avg;
  if (!Number.isFinite(diff)) return "";
  const sign = diff > 0.004 ? "+" : diff < -0.004 ? "−" : "";
  const abs = Math.abs(diff);
  if (metricId === "weeklyWage") {
    if (abs >= 1_000_000) return `${sign}${currencySymbol}${(abs / 1_000_000).toFixed(1)}M`;
    if (abs >= 1_000) return `${sign}${currencySymbol}${Math.round(abs / 1_000)}K`;
    return `${sign}${currencySymbol}${Math.round(abs)}`;
  }
  if (metricId === "ca" || metricId === "pa" || metricId === "age" || metricId === "minutes") {
    return `${sign}${Math.round(abs)}`;
  }
  if (metricId === "passCompletionPct") {
    return `${sign}${abs.toFixed(1)}%`;
  }
  return `${sign}${abs.toFixed(2)}`;
}

export const CustomScatterLab: React.FC<CustomScatterLabProps> = React.memo(
  ({ players, dark, currencySymbol = "£", onOpenPlayer }) => {
    const uid = useId().replace(/:/g, "");
    const clipId = `custom-scatter-clip-${uid}`;

    const [xMetricId, setXMetricId] = useState<string>("xgPer90");
    const [yMetricId, setYMetricId] = useState<string>("goalsPer90");
    const [posFilter, setPosFilter] = useState<PositionFilter>("ALL");
    const [hoveredId, setHoveredId] = useState<string | null>(null);

    const filteredPlayers = useMemo(() => {
      if (posFilter === "ALL") return players;
      return players.filter((p) => {
        const pos = typeof p.position === "string" ? p.position : "";
        const isGk = Boolean(p.isGoalkeeper);
        return classifyPositionLine(pos, isGk) === posFilter;
      });
    }, [players, posFilter]);

    const scatter = useMemo(
      () => buildCustomScatterPoints(filteredPlayers, xMetricId, yMetricId),
      [filteredPlayers, xMetricId, yMetricId]
    );

    const plotModel = useMemo(() => {
      if (scatter.points.length === 0) return null;

      const rawXSpan = scatter.xMax - scatter.xMin;
      const rawYSpan = scatter.yMax - scatter.yMin;
      const xPad = rawXSpan > 0 ? rawXSpan * 0.12 : Math.max(1, Math.abs(scatter.xMax) * 0.2);
      const yPad = rawYSpan > 0 ? rawYSpan * 0.14 : Math.max(1, Math.abs(scatter.yMax) * 0.2);

      const allowNegativeX = scatter.xMetric.id === "xgOverperf" || scatter.xMin < 0;
      const allowNegativeY = scatter.yMetric.id === "xgOverperf" || scatter.yMin < 0;

      const xMin = allowNegativeX ? scatter.xMin - xPad : Math.max(0, scatter.xMin - xPad);
      const xMax = scatter.xMax + xPad;
      const yMin = allowNegativeY ? scatter.yMin - yPad : Math.max(0, scatter.yMin - yPad);
      const yMax = scatter.yMax + yPad;

      const xToPx = (v: number) =>
        PAD_L + ((v - xMin) / Math.max(1e-6, xMax - xMin)) * PLOT_W;
      const yToPx = (v: number) =>
        PAD_T + PLOT_H - ((v - yMin) / Math.max(1e-6, yMax - yMin)) * PLOT_H;

      const avgXpx = Math.max(PAD_L, Math.min(PAD_L + PLOT_W, xToPx(scatter.xAvg)));
      const avgYpx = Math.max(PAD_T, Math.min(PAD_T + PLOT_H, yToPx(scatter.yAvg)));

      const plotted = scatter.points.map((pt) => ({
        ...pt,
        cx: xToPx(pt.x),
        cy: yToPx(pt.y),
      }));

      // Pick up to 6 notable/extreme points to label subtly without crowding
      const labeledIds = new Set<string>();
      const sortedElite = [...plotted]
        .filter((p) => p.quadrant === "elite")
        .sort((a, b) => {
          const scoreA =
            (scatter.xMetric.higherIsBetter ? a.x : -a.x) +
            (scatter.yMetric.higherIsBetter ? a.y : -a.y);
          const scoreB =
            (scatter.xMetric.higherIsBetter ? b.x : -b.x) +
            (scatter.yMetric.higherIsBetter ? b.y : -b.y);
          return scoreB - scoreA;
        });

      const placedLabels: Array<{ x: number; y: number }> = [];
      for (const candidate of [...sortedElite, ...plotted]) {
        if (labeledIds.size >= 6) break;
        const tooClose = placedLabels.some(
          (l) => Math.abs(l.x - candidate.cx) < 58 && Math.abs(l.y - candidate.cy) < 18
        );
        if (!tooClose) {
          labeledIds.add(candidate.id);
          placedLabels.push({ x: candidate.cx, y: candidate.cy });
        }
      }

      // Compute quadrant visual rectangles mapped to top-left, top-right, bottom-left, bottom-right
      const leftW = Math.max(0, avgXpx - PAD_L);
      const rightW = Math.max(0, PAD_L + PLOT_W - avgXpx);
      const topH = Math.max(0, avgYpx - PAD_T);
      const bottomH = Math.max(0, PAD_T + PLOT_H - avgYpx);

      const quadForCorner = (isRight: boolean, isTop: boolean): ScatterQuadrant => {
        const xGood = scatter.xMetric.higherIsBetter ? isRight : !isRight;
        const yGood = scatter.yMetric.higherIsBetter ? isTop : !isTop;
        if (xGood && yGood) return "elite";
        if (!xGood && yGood) return "value_gem";
        if (xGood && !yGood) return "volume_only";
        return "below_avg";
      };

      const quadrantRegions = [
        {
          quad: quadForCorner(false, true),
          x: PAD_L,
          y: PAD_T,
          w: leftW,
          h: topH,
          labelX: PAD_L + 8,
          labelY: PAD_T + 14,
          anchor: "start" as const,
        },
        {
          quad: quadForCorner(true, true),
          x: avgXpx,
          y: PAD_T,
          w: rightW,
          h: topH,
          labelX: PAD_L + PLOT_W - 8,
          labelY: PAD_T + 14,
          anchor: "end" as const,
        },
        {
          quad: quadForCorner(false, false),
          x: PAD_L,
          y: avgYpx,
          w: leftW,
          h: bottomH,
          labelX: PAD_L + 8,
          labelY: PAD_T + PLOT_H - 8,
          anchor: "start" as const,
        },
        {
          quad: quadForCorner(true, false),
          x: avgXpx,
          y: avgYpx,
          w: rightW,
          h: bottomH,
          labelX: PAD_L + PLOT_W - 8,
          labelY: PAD_T + PLOT_H - 8,
          anchor: "end" as const,
        },
      ];

      return {
        xMin,
        xMax,
        yMin,
        yMax,
        xTicks: buildAxisTicks(xMin, xMax, 5),
        yTicks: buildAxisTicks(yMin, yMax, 5),
        xToPx,
        yToPx,
        avgXpx,
        avgYpx,
        plotted,
        labeledIds,
        quadrantRegions,
      };
    }, [scatter]);

    const hoveredPoint: (CustomScatterPoint & { cx: number; cy: number }) | null =
      useMemo(() => {
        if (!hoveredId || !plotModel) return null;
        return plotModel.plotted.find((p) => p.id === hoveredId) ?? null;
      }, [hoveredId, plotModel]);

    const activePresetId = useMemo(() => {
      const match = SCATTER_PRESETS.find(
        (pr) => pr.xMetricId === xMetricId && pr.yMetricId === yMetricId
      );
      return match?.id ?? null;
    }, [xMetricId, yMetricId]);

    const handleSwapAxes = () => {
      setXMetricId(yMetricId);
      setYMetricId(xMetricId);
    };

    const gridColor = dark ? "rgba(255,255,255,0.06)" : "rgba(15,23,42,0.07)";
    const axisLabelColor = dark ? "#8c96ac" : "#5a6378";
    const crosshairColor = dark ? "rgba(255,255,255,0.28)" : "rgba(15,23,42,0.28)";

    return (
      <div className="surface-card rounded-2xl p-4 space-y-3.5">
        {/* Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-accent-soft flex items-center justify-center shrink-0">
              <Crosshair className="w-4 h-4 text-accent" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold ink-primary truncate">
                Custom Scatter Lab (X vs Y)
              </h3>
              <p className="text-[11px] ink-muted truncate">
                So sánh tùy biến mọi chỉ số p90, xG/xA, CA/PA và lương — nhấn điểm để mở cầu thủ
              </p>
            </div>
          </div>

          {/* Position Filter Pills */}
          <div className="flex items-center gap-1 p-1 rounded-xl surface-well">
            <Filter className="w-3.5 h-3.5 ink-muted ml-1.5 mr-0.5 shrink-0" />
            {POSITION_FILTERS.map((pf) => {
              const active = posFilter === pf.id;
              return (
                <button
                  key={pf.id}
                  type="button"
                  onClick={() => setPosFilter(pf.id)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                    active
                      ? "bg-accent"
                      : "ink-secondary hover:ink-primary hover:bg-black/5 dark:hover:bg-white/5"
                  }`}
                >
                  {pf.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Preset Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold ink-muted mr-1">
            <Sparkles className="w-3 h-3 text-accent" />
            Gợi ý nhanh:
          </span>
          {SCATTER_PRESETS.map((preset) => {
            const isActive = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setXMetricId(preset.xMetricId);
                  setYMetricId(preset.yMetricId);
                }}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold transition-colors cursor-pointer ${
                  isActive
                    ? "bg-accent-soft text-accent"
                    : "surface-elevated ink-secondary hover:ink-primary"
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Axis Selectors */}
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-end gap-2">
          <label className="space-y-1">
            <span className="block text-[10px] font-semibold uppercase tracking-wider ink-muted">
              Trục ngang (X)
            </span>
            <select
              value={xMetricId}
              onChange={(e) => setXMetricId(e.target.value)}
              className="w-full h-9 px-3 rounded-xl surface-well text-xs font-medium ink-primary focus:outline-none"
            >
              {SCATTER_METRICS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={handleSwapAxes}
            title="Hoán đổi trục X và Y"
            className="h-9 px-2.5 rounded-xl btn-tonal flex items-center justify-center gap-1.5 text-xs cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span className="sm:hidden">Hoán đổi X / Y</span>
          </button>

          <label className="space-y-1">
            <span className="block text-[10px] font-semibold uppercase tracking-wider ink-muted">
              Trục dọc (Y)
            </span>
            <select
              value={yMetricId}
              onChange={(e) => setYMetricId(e.target.value)}
              className="w-full h-9 px-3 rounded-xl surface-well text-xs font-medium ink-primary focus:outline-none"
            >
              {SCATTER_METRICS.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Scatter Plot Area */}
        {!plotModel ? (
          <div className="surface-well rounded-2xl px-4 py-10 text-center space-y-2">
            <p className="text-sm font-semibold ink-primary">
              Chưa có đủ dữ liệu cho cặp chỉ số này
            </p>
            <p className="text-xs ink-muted max-w-md mx-auto">
              Nhóm cầu thủ đang chọn ({posFilter === "ALL" ? "Tất cả" : posFilter}) chưa có
              số liệu đầy đủ cho{" "}
              <span className="font-semibold ink-secondary">{scatter.xMetric.shortLabel}</span>{" "}
              và{" "}
              <span className="font-semibold ink-secondary">{scatter.yMetric.shortLabel}</span>.
              Hãy thử preset <span className="font-semibold text-accent">Tuổi vs CA</span>.
            </p>
          </div>
        ) : (
          <div className="relative surface-well rounded-2xl p-2 overflow-hidden">
            <svg
              viewBox={`0 0 ${SVG_W} ${SVG_H}`}
              className="w-full h-auto block select-none"
              role="img"
              aria-label={`Biểu đồ phân tán ${scatter.xMetric.label} so với ${scatter.yMetric.label}`}
            >
              <defs>
                <clipPath id={clipId}>
                  <rect x={PAD_L} y={PAD_T} width={PLOT_W} height={PLOT_H} rx={6} />
                </clipPath>
              </defs>

              {/* Shaded 4 Quadrants */}
              <g clipPath={`url(#${clipId})`}>
                {plotModel.quadrantRegions.map((reg, idx) => {
                  const meta = QUADRANT_META[reg.quad];
                  return (
                    <g key={idx}>
                      <rect
                        x={reg.x}
                        y={reg.y}
                        width={reg.w}
                        height={reg.h}
                        fill={dark ? meta.fillDark : meta.fillLight}
                      />
                      {reg.w > 64 && reg.h > 28 && (
                        <text
                          x={reg.labelX}
                          y={reg.labelY}
                          textAnchor={reg.anchor}
                          fontSize={9.5}
                          fontWeight={700}
                          fill={meta.color}
                          opacity={dark ? 0.85 : 0.9}
                        >
                          {meta.label}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>

              {/* Grid Lines & Axis Ticks */}
              {plotModel.xTicks.map((val, i) => {
                const px = plotModel.xToPx(val);
                return (
                  <g key={`xt-${i}`}>
                    <line
                      x1={px}
                      x2={px}
                      y1={PAD_T}
                      y2={PAD_T + PLOT_H}
                      stroke={gridColor}
                      strokeWidth={1}
                    />
                    <text
                      x={px}
                      y={PAD_T + PLOT_H + 15}
                      textAnchor="middle"
                      fontSize={10}
                      fill={axisLabelColor}
                      className="tabular-nums"
                    >
                      {formatAxisTick(scatter.xMetric.id, val, currencySymbol)}
                    </text>
                  </g>
                );
              })}

              {plotModel.yTicks.map((val, i) => {
                const py = plotModel.yToPx(val);
                return (
                  <g key={`yt-${i}`}>
                    <line
                      x1={PAD_L}
                      x2={PAD_L + PLOT_W}
                      y1={py}
                      y2={py}
                      stroke={gridColor}
                      strokeWidth={1}
                    />
                    <text
                      x={PAD_L - 8}
                      y={py + 3.5}
                      textAnchor="end"
                      fontSize={10}
                      fill={axisLabelColor}
                      className="tabular-nums"
                    >
                      {formatAxisTick(scatter.yMetric.id, val, currencySymbol)}
                    </text>
                  </g>
                );
              })}

              {/* Dashed Average Crosshairs */}
              <line
                x1={plotModel.avgXpx}
                x2={plotModel.avgXpx}
                y1={PAD_T}
                y2={PAD_T + PLOT_H}
                stroke={crosshairColor}
                strokeWidth={1.25}
                strokeDasharray="4 4"
              />
              <line
                x1={PAD_L}
                x2={PAD_L + PLOT_W}
                y1={plotModel.avgYpx}
                y2={plotModel.avgYpx}
                stroke={crosshairColor}
                strokeWidth={1.25}
                strokeDasharray="4 4"
              />

              {/* Average labels */}
              <text
                x={Math.min(PAD_L + PLOT_W - 26, Math.max(PAD_L + 26, plotModel.avgXpx))}
                y={PAD_T - 6}
                textAnchor="middle"
                fontSize={9}
                fontWeight={600}
                fill={axisLabelColor}
              >
                TB: {formatScatterMetricValue(scatter.xMetric, scatter.xAvg, currencySymbol)}
              </text>
              <text
                x={PAD_L + PLOT_W - 4}
                y={Math.max(PAD_T + 12, plotModel.avgYpx - 5)}
                textAnchor="end"
                fontSize={9}
                fontWeight={600}
                fill={axisLabelColor}
              >
                TB: {formatScatterMetricValue(scatter.yMetric, scatter.yAvg, currencySymbol)}
              </text>

              {/* Axis Titles */}
              <text
                x={PAD_L + PLOT_W / 2}
                y={SVG_H - 8}
                textAnchor="middle"
                fontSize={11}
                fontWeight={700}
                fill={dark ? "#c4ccde" : "#334155"}
              >
                {scatter.xMetric.label}
                {scatter.xMetric.higherIsBetter ? " →" : " (Thấp tốt hơn)"}
              </text>
              <text
                x={14}
                y={PAD_T + PLOT_H / 2}
                textAnchor="middle"
                fontSize={11}
                fontWeight={700}
                fill={dark ? "#c4ccde" : "#334155"}
                transform={`rotate(-90 14 ${PAD_T + PLOT_H / 2})`}
              >
                {scatter.yMetric.label}
              </text>

              {/* Plotted Points */}
              <g>
                {plotModel.plotted.map((pt) => {
                  const isHovered = hoveredId === pt.id;
                  const meta = QUADRANT_META[pt.quadrant];
                  const showLabel = isHovered || plotModel.labeledIds.has(pt.id);
                  const r = isHovered ? 7.5 : 5.2;

                  return (
                    <g
                      key={pt.id}
                      role={onOpenPlayer ? "button" : undefined}
                      tabIndex={onOpenPlayer ? 0 : undefined}
                      className={onOpenPlayer ? "cursor-pointer outline-none" : "outline-none"}
                      onMouseEnter={() => setHoveredId(pt.id)}
                      onMouseLeave={() => setHoveredId((prev) => (prev === pt.id ? null : prev))}
                      onFocus={() => setHoveredId(pt.id)}
                      onBlur={() => setHoveredId((prev) => (prev === pt.id ? null : prev))}
                      onClick={() => onOpenPlayer?.(pt.refKey, pt.name, pt.uid)}
                      onKeyDown={(e) => {
                        if (onOpenPlayer && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          onOpenPlayer(pt.refKey, pt.name, pt.uid);
                        }
                      }}
                    >
                      {isHovered && (
                        <circle
                          cx={pt.cx}
                          cy={pt.cy}
                          r={12}
                          fill={meta.color}
                          opacity={0.22}
                        />
                      )}
                      <circle
                        cx={pt.cx}
                        cy={pt.cy}
                        r={r}
                        fill={meta.color}
                        fillOpacity={isHovered ? 1 : 0.86}
                        stroke={dark ? "#0f1218" : "#ffffff"}
                        strokeWidth={isHovered ? 2 : 1.2}
                      />
                      {showLabel && (
                        <text
                          x={pt.cx}
                          y={pt.cy - (isHovered ? 11 : 8)}
                          textAnchor="middle"
                          fontSize={isHovered ? 10.5 : 9}
                          fontWeight={isHovered ? 700 : 600}
                          fill={dark ? "#f1f5f9" : "#0f172a"}
                          pointerEvents="none"
                        >
                          {shortSurname(pt.name)}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            </svg>

            {/* Floating Hover Tooltip Card */}
            {hoveredPoint && (
              <div
                className="pointer-events-none absolute z-10 w-60 rounded-xl p-3 surface-modal"
                style={{
                  left:
                    hoveredPoint.cx > SVG_W * 0.56
                      ? "14px"
                      : undefined,
                  right:
                    hoveredPoint.cx <= SVG_W * 0.56
                      ? "14px"
                      : undefined,
                  top: "14px",
                }}
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold ink-primary truncate">
                      {hoveredPoint.name}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md surface-elevated ink-secondary">
                        {hoveredPoint.position || hoveredPoint.positionGroup}
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${
                          dark
                            ? QUADRANT_META[hoveredPoint.quadrant].pillDark
                            : QUADRANT_META[hoveredPoint.quadrant].pillLight
                        }`}
                      >
                        {QUADRANT_META[hoveredPoint.quadrant].shortLabel}
                      </span>
                    </div>
                  </div>
                  {onOpenPlayer && (
                    <ArrowUpRight className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
                  )}
                </div>

                <div className="space-y-1.5 text-[11px] tabular-nums">
                  <div className="flex items-center justify-between gap-2">
                    <span className="ink-muted truncate">{scatter.xMetric.shortLabel}</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold ink-primary">
                        {formatScatterMetricValue(
                          scatter.xMetric,
                          hoveredPoint.x,
                          currencySymbol
                        )}
                      </span>
                      <span className="text-[10px] ink-muted">
                        ({formatDelta(hoveredPoint.x, scatter.xAvg, scatter.xMetric.id, currencySymbol)})
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="ink-muted truncate">{scatter.yMetric.shortLabel}</span>
                    <div className="flex items-center gap-1.5">
                      <span className="font-bold ink-primary">
                        {formatScatterMetricValue(
                          scatter.yMetric,
                          hoveredPoint.y,
                          currencySymbol
                        )}
                      </span>
                      <span className="text-[10px] ink-muted">
                        ({formatDelta(hoveredPoint.y, scatter.yAvg, scatter.yMetric.id, currencySymbol)})
                      </span>
                    </div>
                  </div>
                </div>

                {onOpenPlayer && (
                  <div className="mt-2 pt-1.5 text-[10px] text-accent font-medium">
                    Nhấn chấm tròn để mở hồ sơ cầu thủ
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Quadrant Summary Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {QUADRANT_ORDER.map((q) => {
              const meta = QUADRANT_META[q];
              return (
                <span
                  key={q}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-semibold tabular-nums ${
                    dark ? meta.pillDark : meta.pillLight
                  }`}
                >
                  <span
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: meta.color }}
                  />
                  {meta.label}: {scatter.quadrantCounts[q]}
                </span>
              );
            })}
          </div>

          <span className="text-[11px] font-medium ink-muted tabular-nums">
            Hiển thị {scatter.points.length} / {filteredPlayers.length} cầu thủ
          </span>
        </div>
      </div>
    );
  }
);

CustomScatterLab.displayName = "CustomScatterLab";
