import React, { useId, useMemo, useRef, useState } from "react";
import { TrendingUp } from "lucide-react";
import type { LiveMatchEvent, MomentumPoint } from "../../utils/liveMatch";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface XgRaceEvent extends Omit<LiveMatchEvent, "type"> {
  type: LiveMatchEvent["type"] | "shot" | "penalty" | string;
  xg?: number;
}

export interface XgRaceChartProps {
  homeTeamName: string;
  awayTeamName: string;
  homeXg: number;
  awayXg: number;
  currentMinute: number;
  isHomeManaged?: boolean;
  homeScore?: number;
  awayScore?: number;
  homeShots?: number;
  awayShots?: number;
  period?: string;
  events?: XgRaceEvent[];
  momentum?: MomentumPoint[];
  dark: boolean;
  compact?: boolean;
}

interface MinuteStepPoint {
  minute: number;
  homeXg: number;
  awayXg: number;
  homeDelta: number;
  awayDelta: number;
}

interface GoalMarker {
  id: string;
  minute: number;
  side: "home" | "away";
  cumXg: number;
  deltaXg: number;
  text: string;
  isPenalty: boolean;
}

// ---------------------------------------------------------------------------
// Constants & Deterministic Helpers
// ---------------------------------------------------------------------------

const HOME_COLOR = "#22d36b";
const AWAY_COLOR = "#38bdf8";

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function deterministicJitter(seed: number): number {
  // Deterministic 0.85 .. 1.15 multiplier with zero flicker across re-renders
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  const frac = x - Math.floor(x);
  return 0.86 + frac * 0.28;
}

function isPenaltyEvent(ev: XgRaceEvent): boolean {
  const t = String(ev.type).toLowerCase();
  if (t === "penalty") return true;
  const txt = (ev.text ?? "").toLowerCase();
  return (
    txt.includes("pen") ||
    txt.includes("phạt đền") ||
    txt.includes("11m") ||
    txt.includes("chấm phạt")
  );
}

function isGoalEvent(ev: XgRaceEvent): boolean {
  const t = String(ev.type).toLowerCase();
  return t === "goal" || (t === "penalty" && !ev.text.toLowerCase().includes("hỏng"));
}

function isShotLikeEvent(ev: XgRaceEvent): boolean {
  const t = String(ev.type).toLowerCase();
  return t === "shot" || t === "chance" || t === "penalty";
}

/**
 * Reconstructs minute-by-minute xG increments for one side from match events +
 * momentum waves, mathematically reconciled so sum(deltas) === targetTotalXg.
 */
export function buildSideXgDeltas(params: {
  side: "home" | "away";
  totalXg: number;
  endMinute: number;
  events: XgRaceEvent[];
  momentum: MomentumPoint[];
  isHomeManaged: boolean;
  shotsCount: number;
}): number[] {
  const {
    side,
    totalXg,
    endMinute,
    events,
    momentum,
    isHomeManaged,
    shotsCount,
  } = params;

  const safeEnd = Math.max(0, Math.round(endMinute));
  const deltas = new Array<number>(safeEnd + 1).fill(0);
  const safeTotal = Number.isFinite(totalXg) && totalXg > 0 ? totalXg : 0;

  if (safeTotal <= 0) return deltas;
  if (safeEnd === 0) {
    deltas[0] = safeTotal;
    return deltas;
  }

  const sideEvents = events
    .filter((ev) => ev.side === side && Number.isFinite(ev.minute))
    .map((ev) => ({
      ...ev,
      clampedMinute: clamp(Math.round(ev.minute), 1, safeEnd),
    }));

  // 1. Collect any explicit per-event xG values if provided by live payload
  const explicitByMinute = new Map<number, number>();
  let explicitSum = 0;

  for (const ev of sideEvents) {
    if (typeof ev.xg === "number" && Number.isFinite(ev.xg) && ev.xg > 0) {
      explicitByMinute.set(
        ev.clampedMinute,
        (explicitByMinute.get(ev.clampedMinute) ?? 0) + ev.xg
      );
      explicitSum += ev.xg;
    }
  }

  // If explicit events already explain >= 98% of totalXg, reconcile purely on them
  if (explicitSum > 0 && explicitSum >= safeTotal * 0.98) {
    const scale = safeTotal / explicitSum;
    for (const [m, val] of explicitByMinute.entries()) {
      deltas[m] += val * scale;
    }
    return deltas;
  }

  for (const [m, val] of explicitByMinute.entries()) {
    deltas[m] += val;
  }

  const remainingXg = Math.max(0, safeTotal - explicitSum);
  if (remainingXg <= 1e-6) return deltas;

  // 2. Build weighted candidate minutes from goals, shot/chance events, and momentum peaks
  const goalWeights = new Map<number, number>();
  const otherWeights = new Map<number, number>();

  for (const ev of sideEvents) {
    if (typeof ev.xg === "number" && ev.xg > 0) continue;
    const m = ev.clampedMinute;
    if (isGoalEvent(ev)) {
      const base = isPenaltyEvent(ev)
        ? 0.76
        : 0.36 * deterministicJitter(m * 13 + (side === "home" ? 7 : 29));
      goalWeights.set(m, (goalWeights.get(m) ?? 0) + base);
    } else if (isShotLikeEvent(ev)) {
      const base =
        0.16 * deterministicJitter(m * 19 + (side === "home" ? 3 : 41));
      otherWeights.set(m, (otherWeights.get(m) ?? 0) + base);
    }
  }

  // 3. Extract attacking pressure spikes from momentum snapshots
  // Note: MomentumPoint.value > 0 belongs to the managed team
  const sideIsManaged =
    (side === "home" && isHomeManaged) || (side === "away" && !isHomeManaged);

  const positiveMomentumPts: Array<{ minute: number; strength: number }> = [];
  for (let i = 0; i < momentum.length; i++) {
    const pt = momentum[i];
    if (!Number.isFinite(pt.minute)) continue;
    const m = clamp(Math.round(pt.minute), 1, safeEnd);
    const rawVal = sideIsManaged ? pt.value : -pt.value;
    if (rawVal > 6) {
      const prevRaw =
        i > 0
          ? sideIsManaged
            ? momentum[i - 1].value
            : -momentum[i - 1].value
          : 0;
      const nextRaw =
        i < momentum.length - 1
          ? sideIsManaged
            ? momentum[i + 1].value
            : -momentum[i + 1].value
          : 0;
      const isPeak = rawVal >= prevRaw && rawVal >= nextRaw;
      const strength = Math.pow(rawVal / 100, 1.25) * (isPeak ? 1.32 : 0.85);
      positiveMomentumPts.push({ minute: m, strength });
    }
  }

  // Add momentum-driven shot moments (skip exact goal minutes so goals stay distinct)
  for (const pt of positiveMomentumPts) {
    if (goalWeights.has(pt.minute)) continue;
    const w =
      pt.strength *
      0.15 *
      deterministicJitter(pt.minute * 11 + (side === "home" ? 5 : 53));
    otherWeights.set(pt.minute, (otherWeights.get(pt.minute) ?? 0) + w);
  }

  // 4. Fallback deterministic shot distribution when momentum & non-goal events are sparse
  const targetNonGoalSteps = Math.max(
    0,
    Math.min(
      Math.max(shotsCount - goalWeights.size, Math.round(remainingXg * 5)),
      Math.min(11, safeEnd)
    )
  );

  if (otherWeights.size < Math.min(2, targetNonGoalSteps)) {
    const needed = Math.max(2, targetNonGoalSteps) - otherWeights.size;
    const seedOffset = side === "home" ? 17 : 37;
    for (let i = 0; i < needed; i++) {
      const frac = (i + 0.65) / (needed + 0.55);
      const m = clamp(
        Math.round(
          frac * safeEnd +
            (deterministicJitter(seedOffset + i * 23) - 1) * 5
        ),
        1,
        safeEnd
      );
      if (goalWeights.has(m)) continue;
      const w = 0.1 * deterministicJitter(m * 7 + seedOffset);
      otherWeights.set(m, (otherWeights.get(m) ?? 0) + w);
    }
  }

  // 5. Balance goal share vs open-play shot share realistically, then reconcile exactly
  let goalWeightSum = 0;
  for (const w of goalWeights.values()) goalWeightSum += w;

  let otherWeightSum = 0;
  for (const w of otherWeights.values()) otherWeightSum += w;

  if (goalWeightSum > 0 && otherWeightSum > 0) {
    // Keep goals authentically prominent (typically 38%..68% of remaining xG depending on goal count)
    const rawGoalRatio = goalWeightSum / (goalWeightSum + otherWeightSum);
    const minGoalShare = clamp(goalWeights.size * 0.18, 0.24, 0.62);
    const maxGoalShare = clamp(0.45 + goalWeights.size * 0.14, 0.55, 0.78);
    const goalShare = clamp(rawGoalRatio, minGoalShare, maxGoalShare);

    const goalBudget = remainingXg * goalShare;
    const otherBudget = remainingXg - goalBudget;

    for (const [m, w] of goalWeights.entries()) {
      deltas[m] += (w / goalWeightSum) * goalBudget;
    }
    for (const [m, w] of otherWeights.entries()) {
      deltas[m] += (w / otherWeightSum) * otherBudget;
    }
  } else if (goalWeightSum > 0) {
    for (const [m, w] of goalWeights.entries()) {
      deltas[m] += (w / goalWeightSum) * remainingXg;
    }
  } else if (otherWeightSum > 0) {
    for (const [m, w] of otherWeights.entries()) {
      deltas[m] += (w / otherWeightSum) * remainingXg;
    }
  } else {
    deltas[safeEnd] += remainingXg;
  }

  return deltas;
}

function computeNiceYScale(maxXg: number): { yMax: number; ticks: number[] } {
  const ceilingTarget = Math.max(0.85, maxXg * 1.18);
  const step = ceilingTarget > 3.2 ? 1.0 : ceilingTarget > 1.6 ? 0.5 : 0.25;
  const yMax = Math.max(step * 2, Math.ceil(ceilingTarget / step) * step);
  const ticks: number[] = [];
  for (let v = 0; v <= yMax + 1e-6; v += step) {
    ticks.push(Number(v.toFixed(2)));
  }
  return { yMax, ticks };
}

function buildStepPath(
  points: MinuteStepPoint[],
  side: "home" | "away",
  toX: (m: number) => number,
  toY: (xg: number) => number
): { linePath: string; areaPath: string } {
  if (points.length === 0) return { linePath: "", areaPath: "" };

  const getVal = (pt: MinuteStepPoint) =>
    side === "home" ? pt.homeXg : pt.awayXg;

  const startX = toX(points[0].minute);
  const startY = toY(getVal(points[0]));
  const baselineY = toY(0);

  let line = `M ${startX.toFixed(2)} ${startY.toFixed(2)}`;
  let prevVal = getVal(points[0]);

  for (let i = 1; i < points.length; i++) {
    const pt = points[i];
    const val = getVal(pt);
    const x = toX(pt.minute);
    const y = toY(val);

    if (Math.abs(val - prevVal) > 1e-5) {
      // Orthogonal step: hold previous level until minute x, then jump vertically
      line += ` H ${x.toFixed(2)} V ${y.toFixed(2)}`;
      prevVal = val;
    } else if (i === points.length - 1) {
      // Extend final flat plateau to current minute
      line += ` H ${x.toFixed(2)}`;
    }
  }

  const endX = toX(points[points.length - 1].minute);
  const area = `${line} L ${endX.toFixed(2)} ${baselineY.toFixed(2)} L ${startX.toFixed(2)} ${baselineY.toFixed(2)} Z`;

  return { linePath: line, areaPath: area };
}

// ---------------------------------------------------------------------------
// Main Component: XgRaceChart
// ---------------------------------------------------------------------------

export const XgRaceChart: React.FC<XgRaceChartProps> = React.memo(({
  homeTeamName,
  awayTeamName,
  homeXg,
  awayXg,
  currentMinute,
  isHomeManaged = true,
  homeScore,
  awayScore,
  homeShots = 0,
  awayShots = 0,
  period,
  events = [],
  momentum = [],
  dark,
  compact = false,
}) => {
  const uid = useId().replace(/:/g, "");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoveredMinute, setHoveredMinute] = useState<number | null>(null);

  const safeHomeXg = Number.isFinite(homeXg) && homeXg > 0 ? homeXg : 0;
  const safeAwayXg = Number.isFinite(awayXg) && awayXg > 0 ? awayXg : 0;
  const xgDelta = safeHomeXg - safeAwayXg;

  const { axisMaxMinute, activeMinute, series, goalMarkers, eventsByMinute } =
    useMemo(() => {
      let maxEventMin = 0;
      for (const ev of events) {
        if (Number.isFinite(ev.minute) && ev.minute > maxEventMin) {
          maxEventMin = Math.round(ev.minute);
        }
      }
      let maxMomMin = 0;
      for (const pt of momentum) {
        if (Number.isFinite(pt.minute) && pt.minute > maxMomMin) {
          maxMomMin = Math.round(pt.minute);
        }
      }

      const activeMin = Math.max(
        0,
        Math.round(currentMinute || 0),
        maxEventMin,
        maxMomMin
      );
      const axisMax =
        activeMin > 95 || (period ?? "").toUpperCase() === "ET"
          ? Math.max(120, activeMin)
          : Math.max(90, activeMin);

      const homeDeltas = buildSideXgDeltas({
        side: "home",
        totalXg: safeHomeXg,
        endMinute: activeMin,
        events,
        momentum,
        isHomeManaged,
        shotsCount: homeShots,
      });

      const awayDeltas = buildSideXgDeltas({
        side: "away",
        totalXg: safeAwayXg,
        endMinute: activeMin,
        events,
        momentum,
        isHomeManaged,
        shotsCount: awayShots,
      });

      const pts: MinuteStepPoint[] = [];
      let cumH = 0;
      let cumA = 0;

      for (let m = 0; m <= activeMin; m++) {
        const dH = homeDeltas[m] ?? 0;
        const dA = awayDeltas[m] ?? 0;
        cumH += dH;
        cumA += dA;

        // Exact final-point reconciliation against live homeXg / awayXg
        const finalH = m === activeMin ? safeHomeXg : cumH;
        const finalA = m === activeMin ? safeAwayXg : cumA;

        pts.push({
          minute: m,
          homeXg: finalH,
          awayXg: finalA,
          homeDelta: dH,
          awayDelta: dA,
        });
      }

      const evMap = new Map<number, XgRaceEvent[]>();
      const goals: GoalMarker[] = [];

      events.forEach((ev, idx) => {
        if (!Number.isFinite(ev.minute)) return;
        const m = clamp(Math.round(ev.minute), 0, activeMin);
        const list = evMap.get(m) ?? [];
        list.push(ev);
        evMap.set(m, list);

        if (isGoalEvent(ev)) {
          const stepPt = pts[m];
          const cumAtGoal =
            ev.side === "home"
              ? stepPt?.homeXg ?? safeHomeXg
              : stepPt?.awayXg ?? safeAwayXg;
          const deltaAtGoal =
            ev.side === "home"
              ? stepPt?.homeDelta ?? 0
              : stepPt?.awayDelta ?? 0;
          goals.push({
            id: `goal-${ev.side}-${m}-${idx}`,
            minute: m,
            side: ev.side,
            cumXg: cumAtGoal,
            deltaXg: deltaAtGoal,
            text: ev.text,
            isPenalty: isPenaltyEvent(ev),
          });
        }
      });

      return {
        axisMaxMinute: axisMax,
        activeMinute: activeMin,
        series: pts,
        goalMarkers: goals,
        eventsByMinute: evMap,
      };
    }, [
      events,
      momentum,
      currentMinute,
      period,
      safeHomeXg,
      safeAwayXg,
      isHomeManaged,
      homeShots,
      awayShots,
    ]);

  // SVG Layout Dimensions
  const width = compact ? 380 : 520;
  const height = compact ? 168 : 194;
  const padLeft = 34;
  const padRight = 16;
  const padTop = 20;
  const padBottom = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const { yMax, ticks: yTicks } = useMemo(
    () => computeNiceYScale(Math.max(safeHomeXg, safeAwayXg)),
    [safeHomeXg, safeAwayXg]
  );

  const toX = (minute: number) =>
    padLeft + (clamp(minute, 0, axisMaxMinute) / axisMaxMinute) * plotW;

  const toY = (val: number) =>
    padTop + plotH - (clamp(val, 0, yMax) / yMax) * plotH;

  const homePaths = useMemo(
    () => buildStepPath(series, "home", toX, toY),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [series, axisMaxMinute, yMax, plotW, plotH]
  );

  const awayPaths = useMemo(
    () => buildStepPath(series, "away", toX, toY),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [series, axisMaxMinute, yMax, plotW, plotH]
  );

  const xTicks = useMemo(() => {
    if (axisMaxMinute > 95) return [0, 30, 45, 75, 90, 105, axisMaxMinute];
    if (axisMaxMinute > 90) return [0, 15, 30, 45, 60, 75, 90];
    return [0, 15, 30, 45, 60, 75, 90];
  }, [axisMaxMinute]);

  const handlePointerMove = (e: React.MouseEvent<SVGRectElement>) => {
    const svg = svgRef.current;
    if (!svg || series.length === 0) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;

    const svgX = ((e.clientX - rect.left) / rect.width) * width;
    const ratio = clamp((svgX - padLeft) / plotW, 0, 1);
    const rawMin = Math.round(ratio * axisMaxMinute);
    const clampedMin = clamp(rawMin, 0, activeMinute);
    setHoveredMinute(clampedMin);
  };

  const hoveredStep =
    hoveredMinute !== null ? series[hoveredMinute] ?? null : null;

  // Gather key events at the hovered minute (or adjacent goal within ±1' for easy inspection)
  const hoveredEvents = useMemo(() => {
    if (hoveredMinute === null) return [];
    const exact = eventsByMinute.get(hoveredMinute) ?? [];
    if (exact.length > 0) return exact;
    const nearGoals: XgRaceEvent[] = [];
    for (const delta of [-1, 1]) {
      const adj = eventsByMinute.get(hoveredMinute + delta);
      if (adj) {
        for (const ev of adj) {
          if (isGoalEvent(ev)) nearGoals.push(ev);
        }
      }
    }
    return nearGoals;
  }, [hoveredMinute, eventsByMinute]);

  const tooltipLeftPct =
    hoveredMinute !== null ? (toX(hoveredMinute) / width) * 100 : 0;
  const flipTooltipLeft = tooltipLeftPct > 56;

  const homeGradId = `xgrace-home-${uid}`;
  const awayGradId = `xgrace-away-${uid}`;
  const latestPoint = series[series.length - 1];

  const deltaToneClass =
    Math.abs(xgDelta) < 0.01
      ? "surface-elevated ink-secondary"
      : xgDelta > 0
      ? dark
        ? "bg-emerald-500/18 text-emerald-300"
        : "bg-emerald-500/14 text-emerald-700"
      : dark
      ? "bg-sky-500/18 text-sky-300"
      : "bg-sky-500/14 text-sky-700";

  const deltaLeaderText =
    Math.abs(xgDelta) < 0.01
      ? "Cân bằng thế trận cơ hội"
      : xgDelta > 0
      ? `${homeTeamName} vượt trội +${xgDelta.toFixed(2)} xG`
      : `${awayTeamName} vượt trội +${Math.abs(xgDelta).toFixed(2)} xG`;

  return (
    <div className="surface-card rounded-2xl p-3 space-y-2 flex flex-col justify-between">
      {/* Header: Title + Delta Badge */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 min-w-0">
            <TrendingUp className="w-3.5 h-3.5 text-accent shrink-0" />
            <span className="text-[11px] font-bold ink-primary tracking-tight truncate">
              Đường đua xG Tích lũy 0&apos;–{axisMaxMinute}&apos;
            </span>
          </div>

          <span
            title={deltaLeaderText}
            className={`text-[10px] font-bold px-2 py-0.5 rounded-full tabular-nums shrink-0 ${deltaToneClass}`}
          >
            Chênh lệch xG: {xgDelta > 0 ? "+" : ""}
            {xgDelta.toFixed(2)}
          </span>
        </div>

        {/* Home vs Away Color Legend + Exact xG Readout */}
        <div className="flex items-center justify-between gap-2 flex-wrap text-[10px] font-semibold">
          <div className="flex items-center gap-3 min-w-0 flex-wrap">
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: HOME_COLOR }}
              />
              <span className="ink-secondary truncate max-w-[116px]">
                {homeTeamName}
              </span>
              <span className="font-extrabold ink-primary tabular-nums">
                {safeHomeXg.toFixed(2)}
              </span>
              {typeof homeScore === "number" && (
                <span className="text-[9.5px] ink-muted tabular-nums">
                  ({homeScore} bàn)
                </span>
              )}
            </span>

            <span className="inline-flex items-center gap-1.5 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: AWAY_COLOR }}
              />
              <span className="ink-secondary truncate max-w-[116px]">
                {awayTeamName}
              </span>
              <span className="font-extrabold ink-primary tabular-nums">
                {safeAwayXg.toFixed(2)}
              </span>
              {typeof awayScore === "number" && (
                <span className="text-[9.5px] ink-muted tabular-nums">
                  ({awayScore} bàn)
                </span>
              )}
            </span>
          </div>

          {goalMarkers.length > 0 && (
            <span className="text-[9.5px] ink-muted tabular-nums shrink-0">
              {goalMarkers.length} mốc bàn thắng
            </span>
          )}
        </div>
      </div>

      {/* Interactive SVG Step-Line Chart */}
      <div
        className="relative w-full rounded-xl surface-well px-1 py-1"
        onMouseLeave={() => setHoveredMinute(null)}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto block select-none overflow-visible"
          role="img"
          aria-label={`Đường đua xG tích lũy giữa ${homeTeamName} và ${awayTeamName}`}
        >
          <defs>
            <linearGradient id={homeGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={HOME_COLOR} stopOpacity={dark ? 0.22 : 0.2} />
              <stop offset="100%" stopColor={HOME_COLOR} stopOpacity={0.01} />
            </linearGradient>
            <linearGradient id={awayGradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={AWAY_COLOR} stopOpacity={dark ? 0.2 : 0.18} />
              <stop offset="100%" stopColor={AWAY_COLOR} stopOpacity={0.01} />
            </linearGradient>
          </defs>

          {/* Horizontal Y-Axis Gridlines & Labels */}
          {yTicks.map((tick) => {
            const y = toY(tick);
            const isZero = tick === 0;
            return (
              <g key={`y-${tick}`}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={width - padRight}
                  y2={y}
                  stroke="var(--ink-muted)"
                  strokeOpacity={isZero ? 0.28 : 0.13}
                  strokeDasharray={isZero ? undefined : "2.5 3.5"}
                  strokeWidth={isZero ? 1 : 0.85}
                />
                <text
                  x={padLeft - 6}
                  y={y + 3}
                  textAnchor="end"
                  fill="var(--ink-muted)"
                  fontSize="8.5"
                  fontWeight="600"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {tick.toFixed(tick % 1 === 0 ? 1 : 2).replace(/\.00$/, ".0")}
                </text>
              </g>
            );
          })}

          {/* Half-Time (45') Vertical Dashed Marker */}
          <g>
            <line
              x1={toX(45)}
              y1={padTop - 2}
              x2={toX(45)}
              y2={padTop + plotH}
              stroke="var(--ink-muted)"
              strokeOpacity={0.34}
              strokeDasharray="3.5 3.5"
              strokeWidth={1}
            />
            <text
              x={toX(45)}
              y={padTop - 6}
              textAnchor="middle"
              fill="var(--ink-muted)"
              fontSize="8"
              fontWeight="700"
            >
              HT
            </text>
          </g>

          {/* 90' Marker when in Extra Time */}
          {axisMaxMinute > 95 && (
            <g>
              <line
                x1={toX(90)}
                y1={padTop - 2}
                x2={toX(90)}
                y2={padTop + plotH}
                stroke="var(--ink-muted)"
                strokeOpacity={0.28}
                strokeDasharray="3.5 3.5"
                strokeWidth={1}
              />
              <text
                x={toX(90)}
                y={padTop - 6}
                textAnchor="middle"
                fill="var(--ink-muted)"
                fontSize="8"
                fontWeight="700"
              >
                90&apos;
              </text>
            </g>
          )}

          {/* Unplayed Future Match Region Subtle Shading */}
          {activeMinute > 0 && activeMinute < axisMaxMinute && (
            <rect
              x={toX(activeMinute)}
              y={padTop}
              width={Math.max(0, toX(axisMaxMinute) - toX(activeMinute))}
              height={plotH}
              fill="var(--bg-elevated)"
              fillOpacity={0.26}
            />
          )}

          {/* Cumulative Area Fills */}
          {awayPaths.areaPath && (
            <path d={awayPaths.areaPath} fill={`url(#${awayGradId})`} />
          )}
          {homePaths.areaPath && (
            <path d={homePaths.areaPath} fill={`url(#${homeGradId})`} />
          )}

          {/* Away Team Step Line (Sky #38bdf8) */}
          {awayPaths.linePath && (
            <path
              d={awayPaths.linePath}
              fill="none"
              stroke={AWAY_COLOR}
              strokeWidth={2.15}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Home Team Step Line (Emerald #22d36b) */}
          {homePaths.linePath && (
            <path
              d={homePaths.linePath}
              fill="none"
              stroke={HOME_COLOR}
              strokeWidth={2.35}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Current Match Minute Live Vertical Indicator */}
          {activeMinute > 0 && activeMinute <= axisMaxMinute && (
            <g>
              <line
                x1={toX(activeMinute)}
                y1={padTop - 2}
                x2={toX(activeMinute)}
                y2={padTop + plotH}
                stroke={HOME_COLOR}
                strokeOpacity={0.45}
                strokeWidth={1.2}
                strokeDasharray="2 2"
              />
              {/* Live Minute Chip at Top */}
              <rect
                x={clamp(toX(activeMinute) - 13, padLeft, width - padRight - 26)}
                y={2}
                width={26}
                height={13}
                rx={6.5}
                fill="var(--bg-elevated)"
              />
              <text
                x={clamp(toX(activeMinute), padLeft + 13, width - padRight - 13)}
                y={11}
                textAnchor="middle"
                fill="var(--ink-primary)"
                fontSize="8"
                fontWeight="800"
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {activeMinute}&apos;
              </text>

              {/* Live Tip Dots on both step lines */}
              {latestPoint && (
                <>
                  <circle
                    cx={toX(activeMinute)}
                    cy={toY(latestPoint.awayXg)}
                    r={3.2}
                    fill={AWAY_COLOR}
                    stroke="var(--bg-well)"
                    strokeWidth={1.5}
                  />
                  <circle
                    cx={toX(activeMinute)}
                    cy={toY(latestPoint.homeXg)}
                    r={3.4}
                    fill={HOME_COLOR}
                    stroke="var(--bg-well)"
                    strokeWidth={1.5}
                  />
                </>
              )}
            </g>
          )}

          {/* Full Plot Interactive Hit Layer (underneath goal markers for instant goal snap) */}
          <rect
            x={padLeft}
            y={padTop}
            width={plotW}
            height={plotH}
            fill="transparent"
            className="cursor-crosshair"
            onMouseMove={handlePointerMove}
          />

          {/* Goal Markers along the Step Lines (Glowing Ring + Goal Core) */}
          {goalMarkers.map((g) => {
            const cx = toX(g.minute);
            const cy = toY(g.cumXg);
            const color = g.side === "home" ? HOME_COLOR : AWAY_COLOR;
            const isHoveredGoal =
              hoveredMinute !== null && Math.abs(hoveredMinute - g.minute) <= 1;

            return (
              <g
                key={g.id}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredMinute(g.minute)}
              >
                {/* Generous invisible hit circle for effortless hover */}
                <circle cx={cx} cy={cy} r={11} fill="transparent" />
                {/* Soft glowing outer ring */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHoveredGoal ? 9.5 : 7.5}
                  fill={color}
                  fillOpacity={isHoveredGoal ? 0.32 : 0.2}
                />
                {/* Crisp main ring */}
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHoveredGoal ? 5.2 : 4.5}
                  fill={color}
                  stroke="var(--bg-well)"
                  strokeWidth={1.6}
                />
                {/* Tiny inner goal indicator dot */}
                <circle cx={cx} cy={cy} r={1.7} fill="#ffffff" />
                {g.isPenalty && (
                  <text
                    x={cx}
                    y={cy - 9}
                    textAnchor="middle"
                    fill={color}
                    fontSize="7"
                    fontWeight="800"
                  >
                    P
                  </text>
                )}
              </g>
            );
          })}

          {/* Interactive Hover Crosshair & Active Dots */}
          {hoveredStep && (
            <g pointerEvents="none">
              <line
                x1={toX(hoveredStep.minute)}
                y1={padTop}
                x2={toX(hoveredStep.minute)}
                y2={padTop + plotH}
                stroke="var(--ink-secondary)"
                strokeOpacity={0.55}
                strokeWidth={1.1}
                strokeDasharray="3 2.5"
              />
              <circle
                cx={toX(hoveredStep.minute)}
                cy={toY(hoveredStep.awayXg)}
                r={4.2}
                fill={AWAY_COLOR}
                stroke="var(--bg-well)"
                strokeWidth={1.8}
              />
              <circle
                cx={toX(hoveredStep.minute)}
                cy={toY(hoveredStep.homeXg)}
                r={4.4}
                fill={HOME_COLOR}
                stroke="var(--bg-well)"
                strokeWidth={1.8}
              />
            </g>
          )}

          {/* X-Axis Minute Ticks */}
          {xTicks.map((m) => (
            <text
              key={`x-${m}`}
              x={toX(m)}
              y={height - 6}
              textAnchor={m === 0 ? "start" : m === axisMaxMinute ? "end" : "middle"}
              fill="var(--ink-muted)"
              fontSize="8.5"
              fontWeight="600"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {m === 45 ? "45'" : `${m}'`}
            </text>
          ))}
        </svg>

        {/* Floating Interactive Tooltip (auto-clamped inside container bounds) */}
        {hoveredStep && (
          <div
            className={`pointer-events-none absolute top-2 z-20 surface-modal rounded-xl p-2.5 space-y-1.5 ${
              compact ? "w-[184px]" : "w-[212px]"
            }`}
            style={{
              left: flipTooltipLeft
                ? `max(6px, calc(${tooltipLeftPct.toFixed(1)}% - ${compact ? 194 : 222}px))`
                : `min(calc(100% - ${compact ? 190 : 218}px), calc(${tooltipLeftPct.toFixed(1)}% + 10px))`,
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold ink-primary tabular-nums">
                Phút {hoveredStep.minute}&apos;
              </span>
              <span
                className={`text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-nums ${
                  hoveredStep.homeXg - hoveredStep.awayXg >= 0
                    ? dark
                      ? "bg-emerald-500/18 text-emerald-300"
                      : "bg-emerald-500/14 text-emerald-700"
                    : dark
                    ? "bg-sky-500/18 text-sky-300"
                    : "bg-sky-500/14 text-sky-700"
                }`}
              >
                Δ {hoveredStep.homeXg - hoveredStep.awayXg >= 0 ? "+" : ""}
                {(hoveredStep.homeXg - hoveredStep.awayXg).toFixed(2)}
              </span>
            </div>

            <div className="space-y-1 text-[10.5px]">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: HOME_COLOR }}
                  />
                  <span className="ink-secondary truncate">{homeTeamName}</span>
                </span>
                <span className="font-bold ink-primary tabular-nums shrink-0">
                  {hoveredStep.homeXg.toFixed(2)}
                  {hoveredStep.homeDelta >= 0.03 && (
                    <span
                      className={`ml-1 text-[9.5px] font-semibold ${
                        dark ? "text-emerald-300" : "text-emerald-700"
                      }`}
                    >
                      (+{hoveredStep.homeDelta.toFixed(2)})
                    </span>
                  )}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 min-w-0">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ backgroundColor: AWAY_COLOR }}
                  />
                  <span className="ink-secondary truncate">{awayTeamName}</span>
                </span>
                <span className="font-bold ink-primary tabular-nums shrink-0">
                  {hoveredStep.awayXg.toFixed(2)}
                  {hoveredStep.awayDelta >= 0.03 && (
                    <span
                      className={`ml-1 text-[9.5px] font-semibold ${
                        dark ? "text-sky-300" : "text-sky-700"
                      }`}
                    >
                      (+{hoveredStep.awayDelta.toFixed(2)})
                    </span>
                  )}
                </span>
              </div>
            </div>

            {hoveredEvents.length > 0 && (
              <div className="surface-well rounded-lg px-2 py-1 space-y-1">
                {hoveredEvents.slice(0, 2).map((ev, i) => (
                  <div
                    key={`tt-ev-${i}`}
                    className="text-[10px] leading-snug flex items-start gap-1.5"
                  >
                    <span
                      className="w-1.5 h-1.5 rounded-full mt-1 shrink-0"
                      style={{
                        backgroundColor:
                          ev.side === "home" ? HOME_COLOR : AWAY_COLOR,
                      }}
                    />
                    <span className="ink-primary font-medium line-clamp-2">
                      {isGoalEvent(ev) ? "Bàn thắng: " : ""}
                      {ev.text}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Subtle Footer Hint / Efficiency Readout */}
      <div className="flex items-center justify-between gap-2 text-[10px] ink-muted flex-wrap">
        <span>
          Di chuột trên đồ thị để soi bước nhảy xG từng phút
        </span>
        {typeof homeScore === "number" && typeof awayScore === "number" && (
          <span className="tabular-nums font-semibold ink-secondary">
            Hiệu suất dứt điểm:{" "}
            <strong className="ink-primary">
              {homeScore - safeHomeXg >= 0 ? "+" : ""}
              {(homeScore - safeHomeXg).toFixed(2)}
            </strong>{" "}
            /{" "}
            <strong className="ink-primary">
              {awayScore - safeAwayXg >= 0 ? "+" : ""}
              {(awayScore - safeAwayXg).toFixed(2)}
            </strong>
          </span>
        )}
      </div>
    </div>
  );
});

XgRaceChart.displayName = "XgRaceChart";
