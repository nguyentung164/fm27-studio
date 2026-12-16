import React, { useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Award,
  CheckCircle2,
  Clock,
  Info,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import type { RamPersonIntelResponse } from "../../types";
import {
  getVerdictBadgeStyle,
  predictPeakCa,
  type MoneyballVerdict,
  type PeakAgeCurvePoint,
} from "../../utils/peakCaPredictor";
import { extractPersonIntelExtended } from "../../utils/personIntel";
import { formatMoney } from "../../utils/text";

export interface PeakCaProjectionCardProps {
  age?: number;
  ca: number;
  pa: number;
  isGoalkeeper?: boolean;
  intel?: RamPersonIntelResponse | null;
  trainingFacilities?: number;
  naturalFitness?: number;
  determination?: number;
  weeklyWage?: number;
  currencySymbol?: string;
  dark: boolean;
  compact?: boolean;
}

function resolveAge(ageProp?: number, dobIso?: string): number {
  if (typeof ageProp === "number" && Number.isFinite(ageProp) && ageProp > 0) {
    return Math.max(14, Math.min(48, Math.round(ageProp)));
  }
  if (dobIso) {
    const parsed = new Date(dobIso);
    if (!Number.isNaN(parsed.getTime())) {
      const now = new Date();
      let years = now.getFullYear() - parsed.getFullYear();
      const monthDiff = now.getMonth() - parsed.getMonth();
      if (
        monthDiff < 0 ||
        (monthDiff === 0 && now.getDate() < parsed.getDate())
      ) {
        years -= 1;
      }
      if (years >= 14 && years <= 48) {
        return years;
      }
    }
  }
  return 22;
}

function getVerdictIcon(verdict: MoneyballVerdict): React.ReactNode {
  switch (verdict) {
    case "buy_now":
      return <Sparkles className="w-3 h-3 shrink-0" />;
    case "watch":
      return <Activity className="w-3 h-3 shrink-0" />;
    case "hold":
      return <Clock className="w-3 h-3 shrink-0" />;
    case "pa_trap":
      return <AlertTriangle className="w-3 h-3 shrink-0" />;
    case "declining":
      return <TrendingDown className="w-3 h-3 shrink-0" />;
  }
}

function getProbabilityBarColor(prob: number): string {
  if (prob >= 75) return "bg-emerald-500";
  if (prob >= 55) return "bg-sky-500";
  if (prob >= 38) return "bg-amber-500";
  return "bg-rose-500";
}

function getProbabilityTextTone(prob: number, dark: boolean): string {
  if (prob >= 75) return dark ? "text-emerald-300" : "text-emerald-700";
  if (prob >= 55) return dark ? "text-sky-300" : "text-sky-700";
  if (prob >= 38) return dark ? "text-amber-300" : "text-amber-700";
  return dark ? "text-rose-300" : "text-rose-700";
}

function getFactorPillTone(
  impact: "positive" | "neutral" | "negative",
  dark: boolean
): string {
  if (impact === "positive") {
    return dark
      ? "bg-emerald-500/16 text-emerald-300"
      : "bg-emerald-500/13 text-emerald-700";
  }
  if (impact === "negative") {
    return dark
      ? "bg-rose-500/16 text-rose-300"
      : "bg-rose-500/13 text-rose-700";
  }
  return "surface-well ink-secondary";
}

export const PeakCaProjectionCard: React.FC<PeakCaProjectionCardProps> = ({
  age,
  ca,
  pa,
  isGoalkeeper = false,
  intel = null,
  trainingFacilities,
  naturalFitness,
  determination,
  weeklyWage,
  currencySymbol = "£",
  dark,
  compact = false,
}) => {
  const [hoveredAge, setHoveredAge] = useState<number | null>(null);

  const extended = useMemo(
    () => extractPersonIntelExtended(intel?.extended),
    [intel?.extended]
  );

  const resolvedAge = useMemo(
    () => resolveAge(age, extended.dobIso),
    [age, extended.dobIso]
  );

  const resolvedWage = useMemo(() => {
    if (typeof weeklyWage === "number" && Number.isFinite(weeklyWage)) {
      return weeklyWage;
    }
    const contractWage = intel?.contract?.weeklyWage;
    if (typeof contractWage === "number" && Number.isFinite(contractWage)) {
      return contractWage;
    }
    return undefined;
  }, [weeklyWage, intel?.contract?.weeklyWage]);

  const projection = useMemo(() => {
    const prof =
      extended.personality && extended.personality.professionalism > 0
        ? extended.personality.professionalism
        : undefined;
    const amb =
      extended.personality && extended.personality.ambition > 0
        ? extended.personality.ambition
        : undefined;
    const inj =
      extended.player && extended.player.injuryProneness > 0
        ? extended.player.injuryProneness
        : undefined;

    return predictPeakCa({
      age: resolvedAge,
      ca,
      pa,
      isGoalkeeper,
      professionalism: prof,
      ambition: amb,
      determination,
      injuryProneness: inj,
      naturalFitness,
      trainingFacilities,
      weeklyWage: resolvedWage,
    });
  }, [
    resolvedAge,
    ca,
    pa,
    isGoalkeeper,
    extended.personality,
    extended.player,
    determination,
    naturalFitness,
    trainingFacilities,
    resolvedWage,
  ]);

  // Slice growth chart cleanly to ages `age..35` (or fallback window for 35+ veterans)
  const chartPoints = useMemo<PeakAgeCurvePoint[]>(() => {
    const minAge = resolvedAge >= 35 ? Math.max(18, resolvedAge - 6) : resolvedAge;
    const maxAge = Math.max(35, resolvedAge);
    const filtered = projection.curve.filter(
      (pt) => pt.age >= minAge && pt.age <= maxAge
    );
    return filtered.length >= 2 ? filtered : projection.curve;
  }, [projection.curve, resolvedAge]);

  const safeCa = Number.isFinite(ca) ? Math.round(ca) : 100;
  const peakDelta = Math.max(0, projection.realisticPeakCa - safeCa);

  // SVG Geometry
  const svgW = 420;
  const svgH = compact ? 132 : 154;
  const padL = 30;
  const padR = 16;
  const padT = 16;
  const padB = 22;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const chartMeta = useMemo(() => {
    const ages = chartPoints.map((p) => p.age);
    const minX = ages[0] ?? resolvedAge;
    const maxX = ages[ages.length - 1] ?? 35;
    const xSpan = Math.max(1, maxX - minX);

    const allVals = chartPoints.flatMap((p) => [
      p.pessimisticCa,
      p.projectedCa,
      p.optimisticCa,
    ]);
    allVals.push(projection.effectivePa, safeCa);

    const rawMinY = Math.min(...allVals);
    const rawMaxY = Math.max(...allVals);
    const yMin = Math.max(0, Math.floor((rawMinY - 10) / 10) * 10);
    const yMax = Math.min(200, Math.ceil((rawMaxY + 8) / 10) * 10);
    const ySpan = Math.max(20, yMax - yMin);

    const toX = (a: number) => padL + ((a - minX) / xSpan) * plotW;
    const toY = (v: number) => padT + (1 - (v - yMin) / ySpan) * plotH;

    // Realistic CA line path
    const realisticPath = chartPoints
      .map(
        (pt, idx) =>
          `${idx === 0 ? "M" : "L"}${toX(pt.age).toFixed(1)},${toY(
            pt.projectedCa
          ).toFixed(1)}`
      )
      .join(" ");

    // Shaded pessimistic-optimistic band polygon path
    const upperPts = chartPoints.map(
      (pt) => `${toX(pt.age).toFixed(1)},${toY(pt.optimisticCa).toFixed(1)}`
    );
    const lowerPts = [...chartPoints]
      .reverse()
      .map(
        (pt) => `${toX(pt.age).toFixed(1)},${toY(pt.pessimisticCa).toFixed(1)}`
      );
    const bandPath =
      upperPts.length > 0
        ? `M${upperPts.join(" L")} L${lowerPts.join(" L")} Z`
        : "";

    // Y grid ticks (4 evenly spaced steps)
    const yTicks = [0, 1, 2, 3].map((step) =>
      Math.round(yMin + (ySpan * step) / 3)
    );

    // X ticks (clean 2-3 year cadence, always including first & last)
    const stepX = xSpan > 14 ? 3 : xSpan > 7 ? 2 : 1;
    const xTicks: number[] = [];
    for (let a = minX; a <= maxX; a += stepX) {
      xTicks.push(a);
    }
    if (xTicks[xTicks.length - 1] !== maxX) {
      if (maxX - (xTicks[xTicks.length - 1] ?? 0) <= 1 && xTicks.length > 1) {
        xTicks[xTicks.length - 1] = maxX;
      } else {
        xTicks.push(maxX);
      }
    }

    const currentPoint =
      chartPoints.find((p) => p.age === resolvedAge) ?? chartPoints[0];

    return {
      minX,
      maxX,
      yMin,
      yMax,
      toX,
      toY,
      realisticPath,
      bandPath,
      yTicks,
      xTicks,
      currentPoint,
      paY: toY(projection.effectivePa),
    };
  }, [
    chartPoints,
    resolvedAge,
    projection.effectivePa,
    safeCa,
    plotW,
    plotH,
  ]);

  const activeHoverPoint = useMemo(() => {
    if (hoveredAge === null) return null;
    return chartPoints.find((p) => p.age === hoveredAge) ?? null;
  }, [chartPoints, hoveredAge]);

  const verdictBadgeClass = getVerdictBadgeStyle(projection.verdict, dark);
  const emeraldStroke = dark ? "#34d399" : "#059669";
  const bandFill = dark ? "rgba(52, 211, 153, 0.16)" : "rgba(16, 185, 129, 0.14)";
  const paStroke = dark ? "rgba(251, 191, 36, 0.72)" : "rgba(217, 119, 6, 0.72)";
  const gridStroke = dark ? "rgba(255, 255, 255, 0.08)" : "rgba(15, 23, 42, 0.08)";
  const axisTextFill = dark ? "rgba(226, 232, 240, 0.56)" : "rgba(51, 65, 85, 0.62)";

  return (
    <div
      className={`surface-card rounded-xl ${
        compact ? "p-2.5 space-y-2" : "p-3 space-y-2.5"
      } animate-enter`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-accent-soft text-accent shrink-0">
            <TrendingUp className="w-3.5 h-3.5" />
          </span>
          <span className="text-xs font-bold ink-primary tracking-tight">
            Dự báo Đỉnh CA &amp; Xác suất Phát triển
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold ${verdictBadgeClass}`}
          >
            {getVerdictIcon(projection.verdict)}
            {projection.verdictLabel}
          </span>
          <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold surface-elevated ink-secondary">
            {projection.developmentRateLabel}
          </span>
        </div>
      </div>

      {/* Verdict Reason */}
      <p className="text-[11px] leading-relaxed ink-secondary">
        {projection.verdictReason}
      </p>

      {/* 4 Compact KPI Tiles */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {/* KPI 1: Realistic Peak CA */}
        <div className="surface-elevated rounded-lg p-2 space-y-0.5">
          <span className="block text-[10px] font-medium ink-muted">
            Đỉnh CA thực tế
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="text-base font-bold tabular-nums ink-primary">
              {projection.realisticPeakCa}
            </span>
            {peakDelta > 0 && (
              <span
                className={`text-[10px] font-semibold tabular-nums ${
                  dark ? "text-emerald-300" : "text-emerald-700"
                }`}
              >
                +{peakDelta}
              </span>
            )}
          </div>
          <span className="block text-[10px] tabular-nums ink-muted">
            vs trần PA {projection.effectivePa}
            {pa < 0 ? ` (${pa})` : ""}
          </span>
        </div>

        {/* KPI 2: PA Reach Probability */}
        <div className="surface-elevated rounded-lg p-2 space-y-1">
          <span className="block text-[10px] font-medium ink-muted">
            Xác suất chạm PA
          </span>
          <div className="flex items-baseline justify-between gap-1">
            <span
              className={`text-base font-bold tabular-nums ${getProbabilityTextTone(
                projection.paReachProbability,
                dark
              )}`}
            >
              {projection.paReachProbability}%
            </span>
            <span className="text-[10px] tabular-nums ink-muted">
              CA {safeCa}
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full surface-well overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${getProbabilityBarColor(
                projection.paReachProbability
              )}`}
              style={{ width: `${projection.paReachProbability}%` }}
            />
          </div>
        </div>

        {/* KPI 3: Peak Age / Decline Age */}
        <div className="surface-elevated rounded-lg p-2 space-y-0.5">
          <span className="block text-[10px] font-medium ink-muted">
            Tuổi đỉnh / Tụt dốc
          </span>
          <div className="flex items-baseline gap-1 tabular-nums">
            <span className="text-base font-bold ink-primary">
              {projection.peakAge}
            </span>
            <span className="text-xs ink-muted">/</span>
            <span className="text-sm font-semibold ink-secondary">
              {projection.declineStartAge}
            </span>
          </div>
          <span className="block text-[10px] ink-muted">
            {isGoalkeeper ? "Chu kỳ Thủ môn" : "Chu kỳ Cầu thủ"} · HT {resolvedAge}t
          </span>
        </div>

        {/* KPI 4: Estimated Fair Value */}
        <div className="surface-elevated rounded-lg p-2 space-y-0.5">
          <span className="block text-[10px] font-medium ink-muted">
            Giá trị hợp lý ước tính
          </span>
          <div className="text-base font-bold tabular-nums ink-primary truncate">
            {formatMoney(projection.estimatedFairValue, currencySymbol)}
          </div>
          <span className="block text-[10px] tabular-nums ink-muted truncate">
            {resolvedWage && resolvedWage > 0
              ? `Lương ${formatMoney(resolvedWage, currencySymbol)}/tuần`
              : "Định giá Moneyball"}
          </span>
        </div>
      </div>

      {/* Responsive Inline SVG Growth Curve Chart */}
      <div className="surface-well rounded-lg p-2 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
          <div className="flex flex-wrap items-center gap-2.5 ink-secondary">
            <span className="inline-flex items-center gap-1">
              <span
                className="inline-block w-2.5 h-0.5 rounded-full"
                style={{ backgroundColor: emeraldStroke }}
              />
              Dự báo CA
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="inline-block w-2.5 h-2 rounded-sm"
                style={{ backgroundColor: bandFill }}
              />
              Biên lạc quan–bi quan
            </span>
            <span className="inline-flex items-center gap-1">
              <span
                className="inline-block w-2.5 h-0 border-t border-dashed"
                style={{ borderColor: paStroke }}
              />
              Trần PA ({projection.effectivePa})
            </span>
          </div>

          {activeHoverPoint ? (
            <span className="font-semibold tabular-nums text-accent">
              Tuổi {activeHoverPoint.age}: {activeHoverPoint.projectedCa} CA (
              {activeHoverPoint.pessimisticCa}–{activeHoverPoint.optimisticCa})
            </span>
          ) : (
            <span className="tabular-nums ink-muted">
              Biểu đồ tuổi {chartMeta.minX}–{chartMeta.maxX}
            </span>
          )}
        </div>

        <svg
          viewBox={`0 0 ${svgW} ${svgH}`}
          className="w-full h-auto block select-none"
          role="img"
          aria-label={`Biểu đồ dự báo phát triển CA từ tuổi ${chartMeta.minX} đến ${chartMeta.maxX}`}
          onMouseLeave={() => setHoveredAge(null)}
        >
          <defs>
            <filter id="peakCaDotGlow" x="-60%" y="-60%" width="220%" height="220%">
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Horizontal Y gridlines & labels */}
          {chartMeta.yTicks.map((tick) => {
            const y = chartMeta.toY(tick);
            return (
              <g key={`y-${tick}`}>
                <line
                  x1={padL}
                  y1={y}
                  x2={svgW - padR}
                  y2={y}
                  stroke={gridStroke}
                  strokeWidth={1}
                />
                <text
                  x={padL - 5}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9"
                  fill={axisTextFill}
                  className="tabular-nums"
                >
                  {tick}
                </text>
              </g>
            );
          })}

          {/* Subtle vertical markers for peakAge & declineStartAge */}
          {projection.peakAge > chartMeta.minX &&
            projection.peakAge < chartMeta.maxX && (
              <line
                x1={chartMeta.toX(projection.peakAge)}
                y1={padT}
                x2={chartMeta.toX(projection.peakAge)}
                y2={svgH - padB}
                stroke={
                  dark
                    ? "rgba(52, 211, 153, 0.22)"
                    : "rgba(5, 150, 105, 0.22)"
                }
                strokeWidth={1}
                strokeDasharray="2 3"
              />
            )}
          {projection.declineStartAge > chartMeta.minX &&
            projection.declineStartAge < chartMeta.maxX && (
              <line
                x1={chartMeta.toX(projection.declineStartAge)}
                y1={padT}
                x2={chartMeta.toX(projection.declineStartAge)}
                y2={svgH - padB}
                stroke={
                  dark
                    ? "rgba(251, 113, 133, 0.24)"
                    : "rgba(225, 29, 72, 0.2)"
                }
                strokeWidth={1}
                strokeDasharray="2 3"
              />
            )}

          {/* Shaded Pessimistic - Optimistic Band */}
          {chartMeta.bandPath && (
            <path d={chartMeta.bandPath} fill={bandFill} stroke="none" />
          )}

          {/* Horizontal Dashed PA Ceiling Line */}
          <line
            x1={padL}
            y1={chartMeta.paY}
            x2={svgW - padR}
            y2={chartMeta.paY}
            stroke={paStroke}
            strokeWidth={1.25}
            strokeDasharray="4 3"
          />
          <text
            x={svgW - padR - 2}
            y={Math.max(padT + 8, chartMeta.paY - 4)}
            textAnchor="end"
            fontSize="9"
            fontWeight="600"
            fill={dark ? "#fcd34d" : "#b45309"}
            className="tabular-nums"
          >
            PA {projection.effectivePa}
          </text>

          {/* Realistic Projected CA Curve */}
          {chartMeta.realisticPath && (
            <path
              d={chartMeta.realisticPath}
              fill="none"
              stroke={emeraldStroke}
              strokeWidth={2.25}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}

          {/* Hover guide line & active dot */}
          {activeHoverPoint && (
            <g>
              <line
                x1={chartMeta.toX(activeHoverPoint.age)}
                y1={padT}
                x2={chartMeta.toX(activeHoverPoint.age)}
                y2={svgH - padB}
                stroke={
                  dark
                    ? "rgba(255, 255, 255, 0.22)"
                    : "rgba(15, 23, 42, 0.2)"
                }
                strokeWidth={1}
              />
              <circle
                cx={chartMeta.toX(activeHoverPoint.age)}
                cy={chartMeta.toY(activeHoverPoint.projectedCa)}
                r={3.5}
                fill={emeraldStroke}
                stroke={dark ? "#0f172a" : "#ffffff"}
                strokeWidth={1.5}
              />
            </g>
          )}

          {/* Glowing Current-Age Dot */}
          {chartMeta.currentPoint && (
            <g>
              <circle
                cx={chartMeta.toX(chartMeta.currentPoint.age)}
                cy={chartMeta.toY(chartMeta.currentPoint.projectedCa)}
                r={7.5}
                fill={
                  dark
                    ? "rgba(52, 211, 153, 0.28)"
                    : "rgba(16, 185, 129, 0.25)"
                }
              />
              <circle
                cx={chartMeta.toX(chartMeta.currentPoint.age)}
                cy={chartMeta.toY(chartMeta.currentPoint.projectedCa)}
                r={4}
                fill={emeraldStroke}
                stroke={dark ? "#0f172a" : "#ffffff"}
                strokeWidth={1.5}
                filter="url(#peakCaDotGlow)"
              />
            </g>
          )}

          {/* Invisible interactive hit targets per age */}
          {chartPoints.map((pt) => {
            const cx = chartMeta.toX(pt.age);
            const sliceW = plotW / Math.max(1, chartPoints.length);
            return (
              <rect
                key={`hit-${pt.age}`}
                x={cx - sliceW / 2}
                y={padT}
                width={Math.max(8, sliceW)}
                height={plotH}
                fill="transparent"
                className="cursor-crosshair"
                onMouseEnter={() => setHoveredAge(pt.age)}
              />
            );
          })}

          {/* X-axis Age Labels */}
          {chartMeta.xTicks.map((a) => (
            <text
              key={`x-${a}`}
              x={chartMeta.toX(a)}
              y={svgH - 6}
              textAnchor="middle"
              fontSize="9"
              fill={
                a === resolvedAge
                  ? emeraldStroke
                  : axisTextFill
              }
              fontWeight={a === resolvedAge ? "700" : "500"}
              className="tabular-nums"
            >
              {a}t
            </text>
          ))}
        </svg>
      </div>

      {/* Compact Key Factors Pills */}
      {projection.keyFactors.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {projection.keyFactors.map((factor) => (
            <span
              key={factor.label}
              title={factor.detail}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-semibold ${getFactorPillTone(
                factor.impact,
                dark
              )}`}
            >
              {factor.impact === "positive" ? (
                <CheckCircle2 className="w-2.5 h-2.5 shrink-0 opacity-90" />
              ) : factor.impact === "negative" ? (
                <AlertTriangle className="w-2.5 h-2.5 shrink-0 opacity-90" />
              ) : (
                <Info className="w-2.5 h-2.5 shrink-0 opacity-80" />
              )}
              <span>{factor.label}</span>
            </span>
          ))}
          {!extended.personality && !extended.player && (
            <span
              title="Sử dụng giá trị mặc định cho chỉ số ẩn vì chưa có dữ liệu Thông tin chi tiết."
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-medium surface-well ink-muted"
            >
              <Award className="w-2.5 h-2.5 shrink-0" />
              Ước lượng cơ bản
            </span>
          )}
        </div>
      )}
    </div>
  );
};
