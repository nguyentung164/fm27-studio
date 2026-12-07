import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Camera,
  Download,
  History,
  Info,
  Loader2,
  Minus,
  Trash2,
  TrendingUp,
} from "lucide-react";
import type { DevSnapshot, EntityResponse } from "../types";
import {
  buildDevTimeline,
  compareChronological,
  computeDevDiff,
  type DevTimelinePoint,
} from "../utils/devTracker";
import {
  formatIsoDateDisplay,
  formatPotentialBadge,
} from "../utils/fieldMeta";

export interface DevelopmentTrackerPanelProps {
  entity: EntityResponse;
  snapshots: DevSnapshot[];
  gameDate?: string;
  dark: boolean;
  onCaptureSnapshot?: () => Promise<void>;
  onDeleteSnapshot?: (snapshotId: string) => Promise<void>;
  onExportSnapshots?: () => Promise<void>;
}

type ChartMode = "capa" | "attrs";

const SVG_W = 640;
const SVG_H = 175;
const PAD_LEFT = 40;
const PAD_RIGHT = 20;
const PAD_TOP = 14;
const PAD_BOTTOM = 26;
const PLOT_W = SVG_W - PAD_LEFT - PAD_RIGHT;
const PLOT_H = SVG_H - PAD_TOP - PAD_BOTTOM;

function formatSignedDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  if (delta < 0) return `−${Math.abs(delta)}`;
  return "0";
}

function deltaToneClass(delta: number, dark: boolean): string {
  if (delta > 0) return dark ? "text-emerald-300" : "text-emerald-700";
  if (delta < 0) return dark ? "text-rose-400" : "text-rose-600";
  return "ink-muted";
}

function deltaRowBg(delta: number, dark: boolean): string {
  if (delta > 0) return dark ? "bg-emerald-500/[0.11]" : "bg-emerald-50/90";
  if (delta < 0) return dark ? "bg-rose-500/[0.11]" : "bg-rose-50/90";
  return dark ? "bg-white/[0.04]" : "bg-black/[0.04]";
}

function selectXLabelIndices(count: number, maxLabels = 7): Set<number> {
  const indices = new Set<number>();
  if (count <= 0) return indices;
  if (count <= maxLabels) {
    for (let i = 0; i < count; i++) indices.add(i);
    return indices;
  }
  indices.add(0);
  indices.add(count - 1);
  const innerSlots = maxLabels - 2;
  const step = (count - 1) / (innerSlots + 1);
  for (let s = 1; s <= innerSlots; s++) {
    indices.add(Math.round(step * s));
  }
  return indices;
}

export function DevelopmentTrackerPanel({
  entity,
  snapshots,
  gameDate,
  dark,
  onCaptureSnapshot,
  onDeleteSnapshot,
  onExportSnapshots,
}: DevelopmentTrackerPanelProps) {
  const areaGradId = useId().replace(/:/g, "");
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const sorted = useMemo<DevSnapshot[]>(() => {
    if (!Array.isArray(snapshots) || snapshots.length === 0) return [];
    return [...snapshots].sort(compareChronological);
  }, [snapshots]);

  const reversed = useMemo<DevSnapshot[]>(
    () => [...sorted].reverse(),
    [sorted]
  );

  const timeline = useMemo<DevTimelinePoint[]>(
    () => buildDevTimeline(sorted),
    [sorted]
  );

  const [chartMode, setChartMode] = useState<ChartMode>("capa");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [pinnedIdx, setPinnedIdx] = useState<number | null>(null);

  const [fromIdx, setFromIdx] = useState<number>(0);
  const [toIdx, setToIdx] = useState<number>(Math.max(0, sorted.length - 1));

  const [capturing, setCapturing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Reset comparison selectors and chart focus when switching player or snapshot count changes
  useEffect(() => {
    setFromIdx(0);
    setToIdx(Math.max(0, sorted.length - 1));
    setHoveredIdx(null);
    setPinnedIdx(null);
  }, [entity.uid, sorted.length]);

  const handleCapture = async () => {
    if (!onCaptureSnapshot || capturing) return;
    setCapturing(true);
    try {
      await onCaptureSnapshot();
    } catch {
      // Error feedback is handled by parent toast/handler
    } finally {
      if (mountedRef.current) setCapturing(false);
    }
  };

  const handleExport = async () => {
    if (!onExportSnapshots || exporting || sorted.length === 0) return;
    setExporting(true);
    try {
      await onExportSnapshots();
    } catch {
      // Error feedback is handled by parent toast/handler
    } finally {
      if (mountedRef.current) setExporting(false);
    }
  };

  const handleDelete = async (snapshotId: string) => {
    if (!onDeleteSnapshot || deletingId !== null) return;
    setDeletingId(snapshotId);
    try {
      await onDeleteSnapshot(snapshotId);
    } catch {
      // Error feedback is handled by parent toast/handler
    } finally {
      if (mountedRef.current) setDeletingId(null);
    }
  };

  // Active inspected point for the inline chart strip
  const inspectedIdx = useMemo(() => {
    if (timeline.length === 0) return null;
    if (hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < timeline.length) {
      return hoveredIdx;
    }
    if (pinnedIdx !== null && pinnedIdx >= 0 && pinnedIdx < timeline.length) {
      return pinnedIdx;
    }
    return timeline.length - 1;
  }, [timeline.length, hoveredIdx, pinnedIdx]);

  const inspectedPoint =
    inspectedIdx !== null ? timeline[inspectedIdx] ?? null : null;

  // Chart Y domain & series geometry
  const chartGeometry = useMemo(() => {
    if (timeline.length === 0) return null;

    let yMin = 0;
    let yMax = 200;

    if (chartMode === "capa") {
      const vals: number[] = [];
      for (const p of timeline) {
        if (Number.isFinite(p.ca) && p.ca > 0) vals.push(p.ca);
        if (Number.isFinite(p.pa) && p.pa > 0) vals.push(p.pa);
      }
      if (vals.length === 0) {
        yMin = 0;
        yMax = 200;
      } else {
        const minRaw = Math.min(...vals);
        const maxRaw = Math.max(...vals);
        yMin = Math.max(0, Math.floor(minRaw - 5));
        yMax = Math.min(200, Math.ceil(maxRaw + 5));
        if (yMax - yMin < 12) {
          const mid = (yMin + yMax) / 2;
          yMin = Math.max(0, Math.floor(mid - 6));
          yMax = Math.min(200, Math.ceil(mid + 6));
        }
      }
    } else {
      const vals: number[] = [];
      for (const p of timeline) {
        if (p.techAvg > 0) vals.push(p.techAvg);
        if (p.mentalAvg > 0) vals.push(p.mentalAvg);
        if (p.physAvg > 0) vals.push(p.physAvg);
        if (p.overallAvg > 0) vals.push(p.overallAvg);
      }
      if (vals.length === 0) {
        yMin = 1;
        yMax = 20;
      } else {
        const minRaw = Math.min(...vals);
        const maxRaw = Math.max(...vals);
        yMin = Math.max(1, Math.floor(minRaw - 1.5));
        yMax = Math.min(20, Math.ceil(maxRaw + 1.5));
        if (yMax - yMin < 4) {
          const mid = (yMin + yMax) / 2;
          yMin = Math.max(1, Math.floor(mid - 2));
          yMax = Math.min(20, Math.ceil(mid + 2));
        }
      }
    }

    const span = Math.max(1, yMax - yMin);
    const xAt = (idx: number): number => {
      if (timeline.length <= 1) return PAD_LEFT + PLOT_W / 2;
      return PAD_LEFT + (idx / (timeline.length - 1)) * PLOT_W;
    };
    const yAt = (val: number): number => {
      const clamped = Math.max(yMin, Math.min(yMax, val));
      const ratio = (clamped - yMin) / span;
      return PAD_TOP + PLOT_H * (1 - ratio);
    };

    const tickCount = 4;
    const yTicks = Array.from({ length: tickCount + 1 }, (_, i) => {
      const ratio = i / tickCount;
      const value = yMin + span * (1 - ratio);
      const y = PAD_TOP + PLOT_H * ratio;
      return {
        y,
        label:
          chartMode === "capa"
            ? String(Math.round(value))
            : value.toFixed(value % 1 === 0 ? 0 : 1),
      };
    });

    const caCoords = timeline.map((p, i) => ({
      x: xAt(i),
      y: yAt(p.ca),
      val: p.ca,
      idx: i,
    }));

    const paCoords = timeline
      .map((p, i) => ({
        x: xAt(i),
        y: yAt(p.pa),
        val: p.pa,
        idx: i,
      }))
      .filter((pt) => pt.val > 0);

    const attrSeries = [
      {
        key: "tech",
        label: "Kỹ thuật",
        color: dark ? "#38bdf8" : "#0284c7",
        width: 2,
        coords: timeline.map((p, i) => ({
          x: xAt(i),
          y: yAt(p.techAvg),
          val: p.techAvg,
          idx: i,
        })),
      },
      {
        key: "mental",
        label: "Tinh thần",
        color: dark ? "#a78bfa" : "#7c3aed",
        width: 2,
        coords: timeline.map((p, i) => ({
          x: xAt(i),
          y: yAt(p.mentalAvg),
          val: p.mentalAvg,
          idx: i,
        })),
      },
      {
        key: "phys",
        label: "Thể chất",
        color: dark ? "#f4b731" : "#d97706",
        width: 2,
        coords: timeline.map((p, i) => ({
          x: xAt(i),
          y: yAt(p.physAvg),
          val: p.physAvg,
          idx: i,
        })),
      },
      {
        key: "overall",
        label: "Tổng thể",
        color: dark ? "#22d36b" : "#15803d",
        width: 2.5,
        coords: timeline.map((p, i) => ({
          x: xAt(i),
          y: yAt(p.overallAvg),
          val: p.overallAvg,
          idx: i,
        })),
      },
    ];

    const caLinePoints = caCoords
      .map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
      .join(" ");

    const caAreaPath =
      caCoords.length >= 2
        ? `M ${caCoords[0].x.toFixed(1)} ${(PAD_TOP + PLOT_H).toFixed(1)} ` +
          caCoords
            .map((pt) => `L ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
            .join(" ") +
          ` L ${caCoords[caCoords.length - 1].x.toFixed(1)} ${(
            PAD_TOP + PLOT_H
          ).toFixed(1)} Z`
        : "";

    const paLinePoints = paCoords
      .map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
      .join(" ");

    const xLabelSet = selectXLabelIndices(timeline.length, 7);

    return {
      yTicks,
      xAt,
      caCoords,
      paCoords,
      caLinePoints,
      caAreaPath,
      paLinePoints,
      attrSeries,
      xLabelSet,
    };
  }, [timeline, chartMode, dark]);

  const handleSelectFromIdx = (nextFrom: number) => {
    if (!Number.isFinite(nextFrom)) return;
    const maxIdx = Math.max(0, sorted.length - 1);
    const clamped = Math.max(0, Math.min(nextFrom, maxIdx));
    const curTo = Math.max(0, Math.min(toIdx, maxIdx));
    if (clamped > curTo) {
      setFromIdx(curTo);
      setToIdx(clamped);
    } else {
      setFromIdx(clamped);
    }
  };

  const handleSelectToIdx = (nextTo: number) => {
    if (!Number.isFinite(nextTo)) return;
    const maxIdx = Math.max(0, sorted.length - 1);
    const clamped = Math.max(0, Math.min(nextTo, maxIdx));
    const curFrom = Math.max(0, Math.min(fromIdx, maxIdx));
    if (clamped < curFrom) {
      setFromIdx(clamped);
      setToIdx(curFrom);
    } else {
      setToIdx(clamped);
    }
  };

  // Diff comparison state (chronologically normalized earlier vs later)
  const diffBundle = useMemo(() => {
    if (sorted.length < 2) return null;
    const clampedFrom = Math.max(0, Math.min(fromIdx, sorted.length - 1));
    const clampedTo = Math.max(0, Math.min(toIdx, sorted.length - 1));
    const earlierIdx = Math.min(clampedFrom, clampedTo);
    const laterIdx = Math.max(clampedFrom, clampedTo);
    const earlierSnap = sorted[earlierIdx];
    const laterSnap = sorted[laterIdx];
    const sameSnapshot = earlierIdx === laterIdx;
    const diff = computeDevDiff(earlierSnap, laterSnap);
    const improvedTotal = diff.improved.reduce((sum, a) => sum + a.delta, 0);
    const declinedTotal = diff.declined.reduce((sum, a) => sum + a.delta, 0);
    return {
      clampedFrom,
      clampedTo,
      earlierSnap,
      laterSnap,
      sameSnapshot,
      diff,
      improvedTotal,
      declinedTotal,
    };
  }, [sorted, fromIdx, toIdx]);

  const caStrokeColor = dark ? "#22d36b" : "#15803d";
  const paStrokeColor = dark ? "#38bdf8" : "#0284c7";
  const gridStroke = dark ? "rgba(255,255,255,0.075)" : "rgba(15,23,42,0.085)";
  const axisTextFill = dark ? "#8892a8" : "#647088";
  const vertexBg = dark ? "#1a1e28" : "#ffffff";

  return (
    <div className="space-y-2 animate-enter min-w-0">
      {/* =================================================================
          SLIM SINGLE-ROW TOP CONTROL HEADER
         ================================================================= */}
      <div
        className="surface-card rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2"
        title={`Theo dõi biến động CA, PA và toàn bộ chỉ số 1–20 của ${entity.name} theo tiến trình ngày game.`}
      >
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
            <TrendingUp className="w-3.5 h-3.5" />
          </div>
          <h3 className="text-[14.5px] font-bold ink-primary tracking-tight whitespace-nowrap">
            Nhật ký tăng trưởng
          </h3>
          <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[11px] font-bold tabular-nums whitespace-nowrap">
            {sorted.length} mốc
          </span>
          {gameDate && (
            <span className="surface-elevated inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ink-secondary tabular-nums whitespace-nowrap">
              <Calendar className="w-3 h-3 text-accent shrink-0" />
              {formatIsoDateDisplay(gameDate)}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={!onCaptureSnapshot || capturing}
            onClick={handleCapture}
            className="btn-primary inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {capturing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Camera className="w-3.5 h-3.5" />
            )}
            Chụp mốc ngay
          </button>

          <button
            type="button"
            disabled={!onExportSnapshots || sorted.length === 0 || exporting}
            onClick={handleExport}
            className="btn-tonal inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {exporting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            Xuất JSON
          </button>
        </div>
      </div>

      {/* =================================================================
          EMPTY STATE
         ================================================================= */}
      {sorted.length === 0 ? (
        <div className="surface-card rounded-xl px-5 py-6 flex flex-col items-center text-center gap-2.5">
          <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div className="max-w-md space-y-1">
            <h4 className="text-[14px] font-bold ink-primary">
              Chưa có mốc nhật ký nào cho {entity.name}
            </h4>
            <p className="text-[12px] ink-secondary leading-relaxed">
              FM27 Studio sẽ tự động chụp lại một mốc phát triển mỗi khi bạn mở
              hồ sơ cầu thủ vào một ngày game mới
              {gameDate ? ` (${formatIsoDateDisplay(gameDate)})` : ""}. Bạn cũng
              có thể chụp thủ công ngay bây giờ để bắt đầu theo dõi đường tăng
              trưởng.
            </p>
          </div>
          {onCaptureSnapshot && (
            <button
              type="button"
              disabled={capturing}
              onClick={handleCapture}
              className="btn-primary inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] cursor-pointer disabled:opacity-45"
            >
              {capturing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Camera className="w-3.5 h-3.5" />
              )}
              Chụp mốc đầu tiên
            </button>
          )}
        </div>
      ) : (
        <>
          {/* ===============================================================
              PURE SVG GROWTH TIMELINE CHART
             =============================================================== */}
          <div className="surface-card rounded-xl p-3 space-y-2">
            {/* Mode Switcher + Legend */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2.5 min-w-0">
                <span className="text-[12.5px] font-bold ink-primary">
                  Biểu đồ tăng trưởng
                </span>

                {chartMode === "capa" ? (
                  <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-semibold ink-secondary">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2 h-2 rounded-full inline-block"
                        style={{ backgroundColor: caStrokeColor }}
                      />
                      CA
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-3 h-[2px] inline-block rounded-full"
                        style={{
                          backgroundImage: `repeating-linear-gradient(to right, ${paStrokeColor} 0 4px, transparent 4px 7px)`,
                        }}
                      />
                      PA tham chiếu
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-semibold ink-secondary">
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="w-2 h-2 rounded-full inline-block"
                        style={{
                          backgroundColor: dark ? "#38bdf8" : "#0284c7",
                        }}
                      />
                      Kỹ thuật
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="w-2 h-2 rounded-full inline-block"
                        style={{
                          backgroundColor: dark ? "#a78bfa" : "#7c3aed",
                        }}
                      />
                      Tinh thần
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="w-2 h-2 rounded-full inline-block"
                        style={{
                          backgroundColor: dark ? "#f4b731" : "#d97706",
                        }}
                      />
                      Thể chất
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span
                        className="w-2 h-2 rounded-full inline-block"
                        style={{
                          backgroundColor: dark ? "#22d36b" : "#15803d",
                        }}
                      />
                      Tổng thể
                    </span>
                  </div>
                )}
              </div>

              <div className="surface-well inline-flex items-center p-0.5 rounded-lg gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setChartMode("capa")}
                  className={`h-7 px-2.5 rounded-md text-[11px] font-semibold inline-flex items-center transition cursor-pointer ${
                    chartMode === "capa"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  CA / PA
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode("attrs")}
                  className={`h-7 px-2.5 rounded-md text-[11px] font-semibold inline-flex items-center transition cursor-pointer ${
                    chartMode === "attrs"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  Chỉ số (1–20)
                </button>
              </div>
            </div>

            {/* Inline Crisp Point Inspector Strip */}
            {inspectedPoint && inspectedIdx !== null && (
              <div className="surface-well rounded-lg px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <span className="inline-flex items-center gap-1 font-bold ink-primary tabular-nums">
                    <Calendar className="w-3 h-3 text-accent shrink-0" />
                    {formatIsoDateDisplay(inspectedPoint.gameDate)}
                  </span>
                  <span className="px-1.5 py-0.5 rounded-full surface-elevated text-[10px] font-semibold ink-muted tabular-nums">
                    Mốc {inspectedIdx + 1}/{timeline.length}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 tabular-nums">
                  <span className="ink-secondary">
                    CA{" "}
                    <strong
                      className={dark ? "text-emerald-300" : "text-emerald-700"}
                    >
                      {inspectedPoint.ca || "—"}
                    </strong>
                  </span>
                  <span className="ink-secondary">
                    PA{" "}
                    <strong className={dark ? "text-sky-300" : "text-sky-700"}>
                      {inspectedPoint.pa !== 0
                        ? formatPotentialBadge(inspectedPoint.pa).label
                        : "—"}
                    </strong>
                  </span>
                  <span className="ink-secondary">
                    Kỹ thuật{" "}
                    <strong className={dark ? "text-sky-300" : "text-sky-700"}>
                      {inspectedPoint.techAvg.toFixed(1)}
                    </strong>
                  </span>
                  <span className="ink-secondary">
                    Tinh thần{" "}
                    <strong
                      className={dark ? "text-violet-300" : "text-violet-700"}
                    >
                      {inspectedPoint.mentalAvg.toFixed(1)}
                    </strong>
                  </span>
                  <span className="ink-secondary">
                    Thể chất{" "}
                    <strong
                      className={dark ? "text-amber-300" : "text-amber-700"}
                    >
                      {inspectedPoint.physAvg.toFixed(1)}
                    </strong>
                  </span>
                  <span className="ink-secondary">
                    Tổng thể{" "}
                    <strong
                      className={dark ? "text-emerald-300" : "text-emerald-700"}
                    >
                      {inspectedPoint.overallAvg.toFixed(1)}
                    </strong>
                  </span>
                </div>
              </div>
            )}

            {/* Responsive SVG Canvas */}
            {chartGeometry && (
              <div
                className={`w-full overflow-hidden rounded-xl ${
                  dark ? "bg-white/[0.025]" : "bg-black/[0.025]"
                }`}
              >
                <svg
                  viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                  className="w-full h-[175px] block select-none"
                  role="img"
                  aria-label="Biểu đồ tăng trưởng cầu thủ theo thời gian"
                  onMouseLeave={() => setHoveredIdx(null)}
                >
                  <defs>
                    <linearGradient
                      id={`caGrad-${areaGradId}`}
                      x1="0"
                      y1="0"
                      x2="0"
                      y2="1"
                    >
                      <stop
                        offset="0%"
                        stopColor={caStrokeColor}
                        stopOpacity={dark ? 0.24 : 0.18}
                      />
                      <stop
                        offset="100%"
                        stopColor={caStrokeColor}
                        stopOpacity={0.01}
                      />
                    </linearGradient>
                  </defs>

                  {/* Horizontal Grid Lines + Y-Axis Labels */}
                  {chartGeometry.yTicks.map((tick, idx) => (
                    <g key={idx}>
                      <line
                        x1={PAD_LEFT}
                        y1={tick.y}
                        x2={SVG_W - PAD_RIGHT}
                        y2={tick.y}
                        stroke={gridStroke}
                        strokeWidth={1}
                      />
                      <text
                        x={PAD_LEFT - 8}
                        y={tick.y + 3.5}
                        textAnchor="end"
                        fontSize="10"
                        fontWeight="600"
                        fill={axisTextFill}
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {tick.label}
                      </text>
                    </g>
                  ))}

                  {/* Vertical Crosshair on Active/Inspected Point */}
                  {inspectedIdx !== null && (
                    <line
                      x1={chartGeometry.xAt(inspectedIdx)}
                      y1={PAD_TOP}
                      x2={chartGeometry.xAt(inspectedIdx)}
                      y2={PAD_TOP + PLOT_H}
                      stroke={
                        dark
                          ? "rgba(255,255,255,0.16)"
                          : "rgba(15,23,42,0.16)"
                      }
                      strokeWidth={1}
                      strokeDasharray="3 3"
                    />
                  )}

                  {/* Mode 1: CA / PA Lines */}
                  {chartMode === "capa" && (
                    <>
                      {chartGeometry.caAreaPath && (
                        <path
                          d={chartGeometry.caAreaPath}
                          fill={`url(#caGrad-${areaGradId})`}
                        />
                      )}

                      {chartGeometry.paCoords.length >= 2 && (
                        <polyline
                          points={chartGeometry.paLinePoints}
                          fill="none"
                          stroke={paStrokeColor}
                          strokeWidth={1.8}
                          strokeDasharray="5 4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          opacity={0.85}
                        />
                      )}

                      {chartGeometry.caCoords.length >= 2 && (
                        <polyline
                          points={chartGeometry.caLinePoints}
                          fill="none"
                          stroke={caStrokeColor}
                          strokeWidth={2.5}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}

                      {chartGeometry.paCoords.map((pt) => {
                        const isActive = inspectedIdx === pt.idx;
                        return (
                          <circle
                            key={`pa-${pt.idx}`}
                            cx={pt.x}
                            cy={pt.y}
                            r={isActive ? 4.2 : 2.8}
                            fill={vertexBg}
                            stroke={paStrokeColor}
                            strokeWidth={isActive ? 2.2 : 1.6}
                          />
                        );
                      })}

                      {chartGeometry.caCoords.map((pt) => {
                        const isActive = inspectedIdx === pt.idx;
                        return (
                          <circle
                            key={`ca-${pt.idx}`}
                            cx={pt.x}
                            cy={pt.y}
                            r={isActive ? 5.2 : 3.6}
                            fill={isActive ? caStrokeColor : vertexBg}
                            stroke={caStrokeColor}
                            strokeWidth={2.2}
                          />
                        );
                      })}
                    </>
                  )}

                  {/* Mode 2: Tech / Mental / Physical / Overall (1–20) */}
                  {chartMode === "attrs" &&
                    chartGeometry.attrSeries.map((series) => {
                      const pts = series.coords
                        .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
                        .join(" ");
                      return (
                        <g key={series.key}>
                          {series.coords.length >= 2 && (
                            <polyline
                              points={pts}
                              fill="none"
                              stroke={series.color}
                              strokeWidth={series.width}
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          )}
                          {series.coords.map((pt) => {
                            const isActive = inspectedIdx === pt.idx;
                            return (
                              <circle
                                key={`${series.key}-${pt.idx}`}
                                cx={pt.x}
                                cy={pt.y}
                                r={isActive ? 4.4 : 2.9}
                                fill={isActive ? series.color : vertexBg}
                                stroke={series.color}
                                strokeWidth={1.9}
                              />
                            );
                          })}
                        </g>
                      );
                    })}

                  {/* X-Axis Date Labels */}
                  {timeline.map((pt, i) => {
                    if (!chartGeometry.xLabelSet.has(i)) return null;
                    const x = chartGeometry.xAt(i);
                    const isFirst = i === 0 && timeline.length > 1;
                    const isLast =
                      i === timeline.length - 1 && timeline.length > 1;
                    const anchor = isFirst
                      ? "start"
                      : isLast
                      ? "end"
                      : "middle";
                    const isActive = inspectedIdx === i;
                    return (
                      <text
                        key={`x-${i}`}
                        x={x}
                        y={SVG_H - 9}
                        textAnchor={anchor}
                        fontSize="10"
                        fontWeight={isActive ? "700" : "600"}
                        fill={
                          isActive
                            ? dark
                              ? "#f2f4f8"
                              : "#141720"
                            : axisTextFill
                        }
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {pt.label}
                      </text>
                    );
                  })}

                  {/* Interactive Hover/Click Columns */}
                  {timeline.map((pt, i) => {
                    const cx = chartGeometry.xAt(i);
                    const colWidth =
                      timeline.length <= 1
                        ? PLOT_W
                        : PLOT_W / (timeline.length - 1);
                    const x = Math.max(PAD_LEFT - 10, cx - colWidth / 2);
                    const width = Math.min(
                      SVG_W - PAD_RIGHT + 10 - x,
                      colWidth
                    );
                    return (
                      <rect
                        key={`hit-${pt.gameDate}-${i}`}
                        x={x}
                        y={PAD_TOP - 6}
                        width={Math.max(12, width)}
                        height={PLOT_H + 22}
                        fill="transparent"
                        className="cursor-pointer"
                        onMouseEnter={() => setHoveredIdx(i)}
                        onClick={() => setPinnedIdx(i)}
                      />
                    );
                  })}
                </svg>
              </div>
            )}

            {/* Friendly info note when only 1 snapshot exists */}
            {timeline.length === 1 && (
              <div className="surface-well rounded-lg px-3 py-1.5 flex items-center gap-2 text-[11.5px] ink-secondary">
                <Info className="w-3.5 h-3.5 text-accent shrink-0" />
                <span>
                  Cần ít nhất 2 mốc ngày game khác nhau để vẽ đường tăng trưởng
                  và so sánh chênh lệch.
                </span>
              </div>
            )}
          </div>

          {/* ===============================================================
              SNAPSHOT DIFF COMPARISON (when >= 2 snapshots)
             =============================================================== */}
          {diffBundle && (
            <div className="surface-card rounded-xl p-3 space-y-2">
              {/* Diff Header & Selectors */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-baseline gap-2 min-w-0">
                  <h4 className="text-[13px] font-bold ink-primary">
                    So sánh biến động giữa 2 mốc
                  </h4>
                  <span className="text-[11px] font-mono-code ink-muted tabular-nums">
                    {formatIsoDateDisplay(diffBundle.earlierSnap.gameDate)} →{" "}
                    {formatIsoDateDisplay(diffBundle.laterSnap.gameDate)}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  <label className="surface-well h-8 rounded-lg px-2.5 inline-flex items-center gap-1.5 text-[11.5px] min-w-0 max-w-full">
                    <span className="text-[10.5px] font-semibold ink-muted shrink-0">
                      Mốc đầu
                    </span>
                    <select
                      value={diffBundle.clampedFrom}
                      onChange={(e) => handleSelectFromIdx(Number(e.target.value))}
                      style={{ colorScheme: dark ? "dark" : "light" }}
                      aria-label="Chọn mốc đầu"
                      className="h-full py-0 bg-transparent outline-none text-[11.5px] font-semibold ink-primary cursor-pointer tabular-nums min-w-0"
                    >
                      {sorted.map((s, idx) => (
                        <option
                          key={s.id}
                          value={idx}
                          className={
                            dark
                              ? "bg-[#1a1e28] text-[#f2f4f8]"
                              : "bg-white text-[#141720]"
                          }
                        >
                          {formatIsoDateDisplay(s.gameDate)} · CA {s.ca}
                        </option>
                      ))}
                    </select>
                  </label>

                  <span className="text-[11.5px] font-bold ink-muted shrink-0">→</span>

                  <label className="surface-well h-8 rounded-lg px-2.5 inline-flex items-center gap-1.5 text-[11.5px] min-w-0 max-w-full">
                    <span className="text-[10.5px] font-semibold ink-muted shrink-0">
                      Mốc cuối
                    </span>
                    <select
                      value={diffBundle.clampedTo}
                      onChange={(e) => handleSelectToIdx(Number(e.target.value))}
                      style={{ colorScheme: dark ? "dark" : "light" }}
                      aria-label="Chọn mốc cuối"
                      className="h-full py-0 bg-transparent outline-none text-[11.5px] font-semibold ink-primary cursor-pointer tabular-nums min-w-0"
                    >
                      {sorted.map((s, idx) => (
                        <option
                          key={s.id}
                          value={idx}
                          className={
                            dark
                              ? "bg-[#1a1e28] text-[#f2f4f8]"
                              : "bg-white text-[#141720]"
                          }
                        >
                          {formatIsoDateDisplay(s.gameDate)} · CA {s.ca}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              </div>

              {diffBundle.sameSnapshot && (
                <div className="surface-well rounded-lg px-3 py-1.5 flex items-center gap-2 text-[11.5px] ink-muted">
                  <Info className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>
                    Đang chọn cùng một mốc — hãy chọn 2 mốc khác nhau để xem chi
                    tiết tăng giảm.
                  </span>
                </div>
              )}

              {/* Sleek Single-Row 4-Item Inline Metric Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                <div className="surface-well h-full rounded-lg px-3 py-2 flex items-center justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <div className="text-[10.5px] font-semibold ink-secondary truncate leading-tight">
                      Thay đổi CA
                    </div>
                    <div className="text-[10px] font-mono-code ink-muted tabular-nums truncate leading-tight mt-0.5">
                      {diffBundle.earlierSnap.ca} → {diffBundle.laterSnap.ca}
                    </div>
                  </div>
                  <div
                    className={`text-[16px] font-extrabold font-mono-code leading-none tabular-nums shrink-0 ${deltaToneClass(
                      diffBundle.diff.caDelta,
                      dark
                    )}`}
                  >
                    {formatSignedDelta(diffBundle.diff.caDelta)}
                  </div>
                </div>

                <div className="surface-well h-full rounded-lg px-3 py-2 flex items-center justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <div className="text-[10.5px] font-semibold ink-secondary truncate leading-tight">
                      Thay đổi PA
                    </div>
                    <div
                      className="text-[10px] font-mono-code ink-muted tabular-nums truncate leading-tight mt-0.5"
                      title={`${formatPotentialBadge(diffBundle.earlierSnap.pa).label} → ${formatPotentialBadge(diffBundle.laterSnap.pa).label}`}
                    >
                      {formatPotentialBadge(diffBundle.earlierSnap.pa).label} →{" "}
                      {formatPotentialBadge(diffBundle.laterSnap.pa).label}
                    </div>
                  </div>
                  <div
                    className={`text-[16px] font-extrabold font-mono-code leading-none tabular-nums shrink-0 ${deltaToneClass(
                      diffBundle.diff.paDelta,
                      dark
                    )}`}
                  >
                    {formatSignedDelta(diffBundle.diff.paDelta)}
                  </div>
                </div>

                <div className="surface-well h-full rounded-lg px-3 py-2 flex items-center justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <div
                      className="text-[10.5px] font-semibold ink-secondary truncate leading-tight"
                      title="Tổng biến động chỉ số"
                    >
                      Tổng biến động chỉ số
                    </div>
                    <div className="text-[10px] ink-muted truncate leading-tight mt-0.5">
                      Điểm ròng
                    </div>
                  </div>
                  <div
                    className={`text-[16px] font-extrabold font-mono-code leading-none tabular-nums shrink-0 ${deltaToneClass(
                      diffBundle.diff.netAttrGain,
                      dark
                    )}`}
                  >
                    {formatSignedDelta(diffBundle.diff.netAttrGain)}
                  </div>
                </div>

                <div className="surface-well h-full rounded-lg px-3 py-2 flex items-center justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <div
                      className="text-[10.5px] font-semibold ink-secondary truncate leading-tight"
                      title="Số chỉ số thay đổi"
                    >
                      Số chỉ số thay đổi
                    </div>
                    <div className="text-[10px] font-mono-code ink-muted tabular-nums truncate leading-tight mt-0.5">
                      = {diffBundle.diff.unchangedCount} giữ nguyên
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 font-mono-code text-[12.5px] font-extrabold leading-none tabular-nums shrink-0">
                    <span
                      className={dark ? "text-emerald-300" : "text-emerald-700"}
                      title={`${diffBundle.diff.improved.length} chỉ số tăng`}
                    >
                      ↑{diffBundle.diff.improved.length}
                    </span>
                    <span
                      className={dark ? "text-rose-400" : "text-rose-600"}
                      title={`${diffBundle.diff.declined.length} chỉ số giảm`}
                    >
                      ↓{diffBundle.diff.declined.length}
                    </span>
                  </div>
                </div>
              </div>

              {/* Equal-Height 2-Column Smart Mini-Bar Attribute Diff Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 items-stretch">
                {/* Improved Column */}
                <div className="surface-well rounded-xl p-2.5 h-full flex flex-col gap-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <div className="inline-flex items-center gap-1.5 text-[12px] font-bold min-w-0">
                      <ArrowUpRight
                        className={`w-3.5 h-3.5 shrink-0 ${
                          dark ? "text-emerald-400" : "text-emerald-600"
                        }`}
                      />
                      <span
                        className={`truncate ${
                          dark ? "text-emerald-300" : "text-emerald-700"
                        }`}
                      >
                        Tăng trưởng ({diffBundle.diff.improved.length})
                      </span>
                    </div>
                    {diffBundle.improvedTotal > 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded-md font-mono-code text-[10.5px] font-bold tabular-nums shrink-0 ${
                          dark
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-emerald-500/14 text-emerald-700"
                        }`}
                      >
                        +{diffBundle.improvedTotal}
                      </span>
                    )}
                  </div>

                  {diffBundle.diff.improved.length > 0 ? (
                    <div className="space-y-1 flex-1">
                      {diffBundle.diff.improved.map((attr) => {
                        const absDelta = Math.abs(attr.delta);
                        const barPct = Math.min(100, Math.max(22, absDelta * 20));
                        return (
                          <div
                            key={attr.name}
                            className={`px-2.5 py-1.5 rounded-lg flex items-center gap-2 min-w-0 ${deltaRowBg(
                              attr.delta,
                              dark
                            )}`}
                          >
                            <span className="flex-1 min-w-0 truncate text-[12px] font-semibold ink-primary">
                              {attr.name}
                            </span>
                            <span className="text-[11px] font-mono-code ink-muted tabular-nums shrink-0">
                              {attr.from} → {attr.to}
                            </span>
                            <div
                              className="w-12 h-[5px] rounded-full surface-well overflow-hidden shrink-0"
                              aria-hidden="true"
                            >
                              <div
                                className={`h-full rounded-full ${
                                  dark ? "bg-emerald-400" : "bg-emerald-500"
                                }`}
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                            <span
                              className={`w-8 text-right font-mono-code text-[11.5px] font-extrabold tabular-nums shrink-0 ${
                                dark ? "text-emerald-300" : "text-emerald-700"
                              }`}
                            >
                              +{absDelta}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex-1 rounded-lg px-2.5 py-4 text-center text-[11.5px] ink-muted flex flex-col items-center justify-center gap-1">
                      <Minus className="w-3.5 h-3.5 opacity-60" />
                      <span>Không có chỉ số nào tăng giữa 2 mốc này.</span>
                    </div>
                  )}
                </div>

                {/* Declined Column */}
                <div className="surface-well rounded-xl p-2.5 h-full flex flex-col gap-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <div className="inline-flex items-center gap-1.5 text-[12px] font-bold min-w-0">
                      <ArrowDownRight
                        className={`w-3.5 h-3.5 shrink-0 ${
                          dark ? "text-rose-400" : "text-rose-600"
                        }`}
                      />
                      <span
                        className={`truncate ${
                          dark ? "text-rose-300" : "text-rose-700"
                        }`}
                      >
                        Sụt giảm ({diffBundle.diff.declined.length})
                      </span>
                    </div>
                    {diffBundle.declinedTotal < 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded-md font-mono-code text-[10.5px] font-bold tabular-nums shrink-0 ${
                          dark
                            ? "bg-rose-500/15 text-rose-300"
                            : "bg-rose-500/14 text-rose-700"
                        }`}
                      >
                        −{Math.abs(diffBundle.declinedTotal)}
                      </span>
                    )}
                  </div>

                  {diffBundle.diff.declined.length > 0 ? (
                    <div className="space-y-1 flex-1">
                      {diffBundle.diff.declined.map((attr) => {
                        const absDelta = Math.abs(attr.delta);
                        const barPct = Math.min(100, Math.max(22, absDelta * 20));
                        return (
                          <div
                            key={attr.name}
                            className={`px-2.5 py-1.5 rounded-lg flex items-center gap-2 min-w-0 ${deltaRowBg(
                              attr.delta,
                              dark
                            )}`}
                          >
                            <span className="flex-1 min-w-0 truncate text-[12px] font-semibold ink-primary">
                              {attr.name}
                            </span>
                            <span className="text-[11px] font-mono-code ink-muted tabular-nums shrink-0">
                              {attr.from} → {attr.to}
                            </span>
                            <div
                              className="w-12 h-[5px] rounded-full surface-well overflow-hidden shrink-0"
                              aria-hidden="true"
                            >
                              <div
                                className={`h-full rounded-full ${
                                  dark ? "bg-rose-400" : "bg-rose-500"
                                }`}
                                style={{ width: `${barPct}%` }}
                              />
                            </div>
                            <span
                              className={`w-8 text-right font-mono-code text-[11.5px] font-extrabold tabular-nums shrink-0 ${
                                dark ? "text-rose-300" : "text-rose-700"
                              }`}
                            >
                              −{absDelta}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="flex-1 rounded-lg px-2.5 py-4 text-center text-[11.5px] ink-muted flex flex-col items-center justify-center gap-1">
                      <Minus className="w-3.5 h-3.5 opacity-60" />
                      <span>Không có chỉ số nào sụt giảm giữa 2 mốc này.</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* ===============================================================
              CHRONOLOGICAL SNAPSHOT HISTORY LIST (NEWEST FIRST)
             =============================================================== */}
          <div className="surface-card rounded-xl overflow-hidden">
            <div className="surface-elevated px-3.5 py-1.5 flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 min-w-0">
                <History className="w-3.5 h-3.5 text-accent shrink-0" />
                <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary truncate">
                  Lịch sử mốc đã lưu
                </span>
              </div>
              <span className="text-[10.5px] font-semibold ink-muted tabular-nums shrink-0">
                {reversed.length} bản ghi
              </span>
            </div>

            <div className="p-1.5 space-y-0.5">
              {reversed.map((snap, idx) => {
                const attrCount = Object.keys(snap.attrs ?? {}).length;
                const isDeleting = deletingId === snap.id;
                const paBadge =
                  snap.pa !== 0 ? formatPotentialBadge(snap.pa).label : "—";
                return (
                  <div
                    key={snap.id}
                    className="row-zebra row-interactive px-3 py-1.5 rounded-lg flex flex-wrap items-center justify-between gap-2 min-w-0"
                  >
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-bold font-mono-code ink-primary tabular-nums whitespace-nowrap">
                        <Calendar className="w-3 h-3 ink-muted shrink-0" />
                        {formatIsoDateDisplay(snap.gameDate)}
                      </span>
                      {idx === 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-accent-soft text-accent text-[9.5px] font-bold leading-none whitespace-nowrap">
                          Mới nhất
                        </span>
                      )}
                      {snap.age !== undefined && (
                        <span className="surface-elevated px-1.5 py-0.5 rounded-full text-[10px] font-semibold ink-secondary tabular-nums leading-none whitespace-nowrap">
                          {snap.age} tuổi
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span className="surface-elevated px-2 py-0.5 rounded-md text-[11px] font-mono-code font-semibold ink-primary tabular-nums whitespace-nowrap">
                        CA {snap.ca || "—"} / PA {paBadge}
                      </span>
                      <span className="text-[10.5px] ink-muted tabular-nums whitespace-nowrap">
                        {attrCount} chỉ số
                      </span>

                      {onDeleteSnapshot && (
                        <button
                          type="button"
                          disabled={deletingId !== null}
                          onClick={() => handleDelete(snap.id)}
                          title="Xóa mốc này"
                          className={`inline-flex items-center gap-1 h-6 px-2 rounded-md text-[11px] font-semibold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            dark
                              ? "ink-muted hover:bg-rose-500/16 hover:text-rose-300"
                              : "ink-muted hover:bg-rose-500/14 hover:text-rose-700"
                          }`}
                        >
                          {isDeleting ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Trash2 className="w-3 h-3" />
                          )}
                          Xóa
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
