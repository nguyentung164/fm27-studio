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
const SVG_H = 210;
const PAD_LEFT = 42;
const PAD_RIGHT = 22;
const PAD_TOP = 18;
const PAD_BOTTOM = 32;
const PLOT_W = SVG_W - PAD_LEFT - PAD_RIGHT;
const PLOT_H = SVG_H - PAD_TOP - PAD_BOTTOM;

function formatSignedDelta(delta: number): string {
  if (delta > 0) return `+${delta}`;
  if (delta < 0) return String(delta);
  return "0";
}

function deltaToneClass(delta: number, dark: boolean): string {
  if (delta > 0) return dark ? "text-emerald-300" : "text-emerald-700";
  if (delta < 0) return dark ? "text-rose-400" : "text-rose-600";
  return "ink-muted";
}

function deltaPillBg(delta: number, dark: boolean): string {
  if (delta > 0) return dark ? "bg-emerald-500/16" : "bg-emerald-500/14";
  if (delta < 0) return dark ? "bg-rose-500/16" : "bg-rose-500/14";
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
    return {
      clampedFrom,
      clampedTo,
      earlierSnap,
      laterSnap,
      sameSnapshot,
      diff,
    };
  }, [sorted, fromIdx, toIdx]);

  const caStrokeColor = dark ? "#22d36b" : "#15803d";
  const paStrokeColor = dark ? "#38bdf8" : "#0284c7";
  const gridStroke = dark ? "rgba(255,255,255,0.075)" : "rgba(15,23,42,0.085)";
  const axisTextFill = dark ? "#8892a8" : "#647088";
  const vertexBg = dark ? "#1a1e28" : "#ffffff";

  return (
    <div className="space-y-4 animate-enter min-w-0">
      {/* =================================================================
          TOP CONTROL HEADER
         ================================================================= */}
      <div className="surface-card rounded-[18px] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-8 h-8 rounded-[11px] bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
            <h3 className="text-[16px] font-bold ink-primary tracking-tight">
              Nhật ký tăng trưởng
            </h3>
            <span className="px-2.5 py-0.5 rounded-full bg-accent-soft text-accent text-[11px] font-bold tabular-nums">
              {sorted.length} mốc
            </span>
            {gameDate && (
              <span className="surface-elevated inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ink-secondary tabular-nums">
                <Calendar className="w-3 h-3 text-accent shrink-0" />
                {formatIsoDateDisplay(gameDate)}
              </span>
            )}
          </div>
          <p className="text-[12px] ink-muted truncate">
            Theo dõi biến động CA, PA và toàn bộ chỉ số 1–20 của{" "}
            <span className="font-semibold ink-secondary">{entity.name}</span>{" "}
            theo tiến trình ngày game.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!onCaptureSnapshot || capturing}
            onClick={handleCapture}
            className="btn-primary inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[10px] text-[12px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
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
            className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] text-[12px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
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
        <div className="surface-card rounded-[18px] px-6 py-10 flex flex-col items-center text-center gap-3.5">
          <div className="w-12 h-12 rounded-[15px] bg-accent-soft text-accent flex items-center justify-center">
            <TrendingUp className="w-6 h-6" />
          </div>
          <div className="max-w-md space-y-1.5">
            <h4 className="text-[15px] font-bold ink-primary">
              Chưa có mốc nhật ký nào cho {entity.name}
            </h4>
            <p className="text-[12.5px] ink-secondary leading-relaxed">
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
              className="btn-primary inline-flex items-center gap-2 h-9 px-4 rounded-[11px] text-[12.5px] cursor-pointer disabled:opacity-45"
            >
              {capturing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Camera className="w-4 h-4" />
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
          <div className="surface-card rounded-[18px] p-4 sm:p-5 space-y-3.5">
            {/* Mode Switcher + Legend */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-3 min-w-0">
                <span className="text-[13px] font-bold ink-primary">
                  Biểu đồ tăng trưởng
                </span>

                {chartMode === "capa" ? (
                  <div className="flex flex-wrap items-center gap-3 text-[11.5px] font-semibold ink-secondary">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full inline-block"
                        style={{ backgroundColor: caStrokeColor }}
                      />
                      CA
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-3.5 h-[2px] inline-block rounded-full"
                        style={{
                          backgroundImage: `repeating-linear-gradient(to right, ${paStrokeColor} 0 4px, transparent 4px 7px)`,
                        }}
                      />
                      PA tham chiếu
                    </span>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3 text-[11.5px] font-semibold ink-secondary">
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full inline-block"
                        style={{
                          backgroundColor: dark ? "#38bdf8" : "#0284c7",
                        }}
                      />
                      Kỹ thuật
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full inline-block"
                        style={{
                          backgroundColor: dark ? "#a78bfa" : "#7c3aed",
                        }}
                      />
                      Tinh thần
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full inline-block"
                        style={{
                          backgroundColor: dark ? "#f4b731" : "#d97706",
                        }}
                      />
                      Thể chất
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full inline-block"
                        style={{
                          backgroundColor: dark ? "#22d36b" : "#15803d",
                        }}
                      />
                      Tổng thể
                    </span>
                  </div>
                )}
              </div>

              <div className="surface-well inline-flex items-center p-1 rounded-[11px] gap-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setChartMode("capa")}
                  className={`h-7 px-3 rounded-[8px] text-[11.5px] font-semibold transition cursor-pointer ${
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
                  className={`h-7 px-3 rounded-[8px] text-[11.5px] font-semibold transition cursor-pointer ${
                    chartMode === "attrs"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  Chỉ số (1–20)
                </button>
              </div>
            </div>

            {/* Inline Crisp Point Inspector Strip (never clips outside SVG!) */}
            {inspectedPoint && inspectedIdx !== null && (
              <div className="surface-well rounded-[12px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="inline-flex items-center gap-1.5 font-bold ink-primary tabular-nums">
                    <Calendar className="w-3.5 h-3.5 text-accent shrink-0" />
                    {formatIsoDateDisplay(inspectedPoint.gameDate)}
                  </span>
                  <span className="px-2 py-0.5 rounded-full surface-elevated text-[10.5px] font-semibold ink-muted tabular-nums">
                    Mốc {inspectedIdx + 1}/{timeline.length}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 tabular-nums">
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
                className={`w-full overflow-hidden rounded-[12px] ${
                  dark ? "bg-white/[0.025]" : "bg-black/[0.025]"
                }`}
              >
                <svg
                  viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                  className="w-full h-[210px] block select-none"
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
              <div className="surface-well rounded-[12px] px-3.5 py-2.5 flex items-center gap-2 text-[12px] ink-secondary">
                <Info className="w-4 h-4 text-accent shrink-0" />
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
            <div className="surface-card rounded-[18px] p-4 sm:p-5 space-y-4">
              {/* Diff Header & Selectors */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <h4 className="text-[14px] font-bold ink-primary">
                    So sánh biến động giữa 2 mốc
                  </h4>
                  <div className="text-[11.5px] ink-muted tabular-nums">
                    {formatIsoDateDisplay(diffBundle.earlierSnap.gameDate)} →{" "}
                    {formatIsoDateDisplay(diffBundle.laterSnap.gameDate)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="surface-well rounded-xl px-3 py-1.5 inline-flex items-center gap-2 text-[12px]">
                    <span className="text-[11px] font-semibold ink-muted shrink-0">
                      Mốc đầu
                    </span>
                    <select
                      value={diffBundle.clampedFrom}
                      onChange={(e) => handleSelectFromIdx(Number(e.target.value))}
                      style={{ colorScheme: dark ? "dark" : "light" }}
                      aria-label="Chọn mốc đầu"
                      className="bg-transparent outline-none text-[12px] font-semibold ink-primary cursor-pointer tabular-nums"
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

                  <span className="text-[12px] font-bold ink-muted">→</span>

                  <label className="surface-well rounded-xl px-3 py-1.5 inline-flex items-center gap-2 text-[12px]">
                    <span className="text-[11px] font-semibold ink-muted shrink-0">
                      Mốc cuối
                    </span>
                    <select
                      value={diffBundle.clampedTo}
                      onChange={(e) => handleSelectToIdx(Number(e.target.value))}
                      style={{ colorScheme: dark ? "dark" : "light" }}
                      aria-label="Chọn mốc cuối"
                      className="bg-transparent outline-none text-[12px] font-semibold ink-primary cursor-pointer tabular-nums"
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
                <div className="surface-well rounded-[11px] px-3.5 py-2 flex items-center gap-2 text-[12px] ink-muted">
                  <Info className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>
                    Đang chọn cùng một mốc — hãy chọn 2 mốc khác nhau để xem chi
                    tiết tăng giảm.
                  </span>
                </div>
              )}

              {/* 4 Summary KPI Tiles */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="surface-well rounded-[14px] p-3.5 space-y-1 min-w-0">
                  <div className="text-[11px] font-semibold ink-muted truncate">
                    Thay đổi CA
                  </div>
                  <div
                    className={`text-[21px] font-extrabold leading-tight tabular-nums ${deltaToneClass(
                      diffBundle.diff.caDelta,
                      dark
                    )}`}
                  >
                    {formatSignedDelta(diffBundle.diff.caDelta)}
                  </div>
                  <div className="text-[11px] ink-muted tabular-nums">
                    {diffBundle.earlierSnap.ca} → {diffBundle.laterSnap.ca}
                  </div>
                </div>

                <div className="surface-well rounded-[14px] p-3.5 space-y-1 min-w-0">
                  <div className="text-[11px] font-semibold ink-muted truncate">
                    Thay đổi PA
                  </div>
                  <div
                    className={`text-[21px] font-extrabold leading-tight tabular-nums ${deltaToneClass(
                      diffBundle.diff.paDelta,
                      dark
                    )}`}
                  >
                    {formatSignedDelta(diffBundle.diff.paDelta)}
                  </div>
                  <div className="text-[11px] ink-muted tabular-nums truncate">
                    {formatPotentialBadge(diffBundle.earlierSnap.pa).label} →{" "}
                    {formatPotentialBadge(diffBundle.laterSnap.pa).label}
                  </div>
                </div>

                <div className="surface-well rounded-[14px] p-3.5 space-y-1 min-w-0">
                  <div className="text-[11px] font-semibold ink-muted truncate">
                    Tổng biến động chỉ số
                  </div>
                  <div
                    className={`text-[21px] font-extrabold leading-tight tabular-nums ${deltaToneClass(
                      diffBundle.diff.netAttrGain,
                      dark
                    )}`}
                  >
                    {formatSignedDelta(diffBundle.diff.netAttrGain)}
                  </div>
                  <div className="text-[11px] ink-muted tabular-nums">
                    Tổng điểm tăng/giảm ròng
                  </div>
                </div>

                <div className="surface-well rounded-[14px] p-3.5 space-y-1 min-w-0">
                  <div className="text-[11px] font-semibold ink-muted truncate">
                    Số chỉ số thay đổi
                  </div>
                  <div className="text-[15px] font-extrabold leading-tight tabular-nums flex flex-wrap items-center gap-1.5 pt-1">
                    <span
                      className={dark ? "text-emerald-300" : "text-emerald-700"}
                    >
                      ↑ {diffBundle.diff.improved.length}
                    </span>
                    <span className="ink-muted">·</span>
                    <span className={dark ? "text-rose-400" : "text-rose-600"}>
                      ↓ {diffBundle.diff.declined.length}
                    </span>
                    <span className="ink-muted">·</span>
                    <span className="ink-muted">
                      = {diffBundle.diff.unchangedCount}
                    </span>
                  </div>
                  <div className="text-[11px] ink-muted tabular-nums">
                    Tăng · Giảm · Giữ nguyên
                  </div>
                </div>
              </div>

              {/* 2-Column Attribute Diff Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Improved Column */}
                <div className="surface-well rounded-[14px] p-3.5 space-y-2.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 text-[12.5px] font-bold">
                      <ArrowUpRight
                        className={`w-4 h-4 ${
                          dark ? "text-emerald-400" : "text-emerald-600"
                        }`}
                      />
                      <span
                        className={
                          dark ? "text-emerald-300" : "text-emerald-700"
                        }
                      >
                        Tăng trưởng ({diffBundle.diff.improved.length})
                      </span>
                    </div>
                  </div>

                  {diffBundle.diff.improved.length > 0 ? (
                    <div className="space-y-1.5">
                      {diffBundle.diff.improved.map((attr) => (
                        <div
                          key={attr.name}
                          className={`rounded-[10px] px-3 py-2 flex items-center justify-between gap-2.5 ${deltaPillBg(
                            attr.delta,
                            dark
                          )}`}
                        >
                          <span className="text-[12.5px] font-semibold ink-primary truncate min-w-0">
                            {attr.name}
                          </span>
                          <div className="flex items-center gap-2 shrink-0 tabular-nums">
                            <span className="text-[11.5px] ink-secondary">
                              {attr.from} → {attr.to}
                            </span>
                            <span
                              className={`text-[12px] font-extrabold min-w-[28px] text-right ${
                                dark ? "text-emerald-300" : "text-emerald-700"
                              }`}
                            >
                              +{attr.delta}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-[10px] px-3 py-5 text-center text-[12px] ink-muted flex flex-col items-center gap-1">
                      <Minus className="w-4 h-4 opacity-60" />
                      <span>Không có chỉ số nào tăng giữa 2 mốc này.</span>
                    </div>
                  )}
                </div>

                {/* Declined Column */}
                <div className="surface-well rounded-[14px] p-3.5 space-y-2.5 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="inline-flex items-center gap-1.5 text-[12.5px] font-bold">
                      <ArrowDownRight
                        className={`w-4 h-4 ${
                          dark ? "text-rose-400" : "text-rose-600"
                        }`}
                      />
                      <span
                        className={dark ? "text-rose-300" : "text-rose-700"}
                      >
                        Sụt giảm ({diffBundle.diff.declined.length})
                      </span>
                    </div>
                  </div>

                  {diffBundle.diff.declined.length > 0 ? (
                    <div className="space-y-1.5">
                      {diffBundle.diff.declined.map((attr) => (
                        <div
                          key={attr.name}
                          className={`rounded-[10px] px-3 py-2 flex items-center justify-between gap-2.5 ${deltaPillBg(
                            attr.delta,
                            dark
                          )}`}
                        >
                          <span className="text-[12.5px] font-semibold ink-primary truncate min-w-0">
                            {attr.name}
                          </span>
                          <div className="flex items-center gap-2 shrink-0 tabular-nums">
                            <span className="text-[11.5px] ink-secondary">
                              {attr.from} → {attr.to}
                            </span>
                            <span
                              className={`text-[12px] font-extrabold min-w-[28px] text-right ${
                                dark ? "text-rose-300" : "text-rose-700"
                              }`}
                            >
                              {attr.delta}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-[10px] px-3 py-5 text-center text-[12px] ink-muted flex flex-col items-center gap-1">
                      <Minus className="w-4 h-4 opacity-60" />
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
          <div className="surface-card rounded-[18px] overflow-hidden">
            <div className="surface-elevated px-4 py-2.5 flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 min-w-0">
                <History className="w-3.5 h-3.5 text-accent shrink-0" />
                <span className="text-[11.5px] font-bold uppercase tracking-wider ink-secondary truncate">
                  Lịch sử mốc đã lưu
                </span>
              </div>
              <span className="text-[11px] font-semibold ink-muted tabular-nums shrink-0">
                {reversed.length} bản ghi
              </span>
            </div>

            <div className="p-2 space-y-1">
              {reversed.map((snap, idx) => {
                const attrCount = Object.keys(snap.attrs ?? {}).length;
                const isDeleting = deletingId === snap.id;
                const paBadge =
                  snap.pa !== 0 ? formatPotentialBadge(snap.pa).label : "—";
                return (
                  <div
                    key={snap.id}
                    className="row-zebra row-interactive rounded-[11px] px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="inline-flex items-center gap-1.5 text-[12.5px] font-bold ink-primary tabular-nums">
                        <Calendar className="w-3.5 h-3.5 ink-muted shrink-0" />
                        {formatIsoDateDisplay(snap.gameDate)}
                      </span>
                      {idx === 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10px] font-bold">
                          Mới nhất
                        </span>
                      )}
                      {snap.age !== undefined && (
                        <span className="surface-elevated px-2 py-0.5 rounded-full text-[11px] font-semibold ink-secondary tabular-nums">
                          {snap.age} tuổi
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <span className="surface-elevated px-2.5 py-0.5 rounded-full text-[11.5px] font-semibold ink-primary tabular-nums">
                        CA {snap.ca || "—"} / PA {paBadge}
                      </span>
                      <span className="text-[11.5px] ink-muted tabular-nums">
                        {attrCount} chỉ số
                      </span>

                      {onDeleteSnapshot && (
                        <button
                          type="button"
                          disabled={deletingId !== null}
                          onClick={() => handleDelete(snap.id)}
                          title="Xóa mốc này"
                          className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-[8px] text-[11.5px] font-semibold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            dark
                              ? "ink-muted hover:bg-rose-500/16 hover:text-rose-300"
                              : "ink-muted hover:bg-rose-500/14 hover:text-rose-700"
                          }`}
                        >
                          {isDeleting ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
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
