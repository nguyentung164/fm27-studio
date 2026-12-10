import React, { useMemo, useState } from "react";
import { Award, BarChart3, TrendingDown, TrendingUp } from "lucide-react";
import type {
  computePlayerPercentileProfile,
  PercentileMetricBar,
  PercentileTier,
} from "../../utils/customAnalytics";

export interface PercentileProfileCardProps {
  playerName: string;
  position?: string;
  metrics: ReturnType<typeof computePlayerPercentileProfile>;
  poolLabel: string;
  poolSize: number;
  dark: boolean;
}

interface TierStyle {
  label: string;
  barClass: string;
  pillDark: string;
  pillLight: string;
  dotColor: string;
}

const TIER_STYLES: Readonly<Record<PercentileTier, TierStyle>> = {
  elite: {
    label: "Tinh hoa (≥80)",
    barClass: "bg-emerald-500",
    pillDark: "bg-emerald-500/20 text-emerald-300",
    pillLight: "bg-emerald-500/15 text-emerald-700",
    dotColor: "#10b981",
  },
  good: {
    label: "Tốt (60–79)",
    barClass: "bg-sky-500",
    pillDark: "bg-sky-500/20 text-sky-300",
    pillLight: "bg-sky-500/15 text-sky-700",
    dotColor: "#0ea5e9",
  },
  avg: {
    label: "Trung bình (40–59)",
    barClass: "bg-amber-500",
    pillDark: "bg-amber-500/20 text-amber-300",
    pillLight: "bg-amber-500/15 text-amber-700",
    dotColor: "#f59e0b",
  },
  low: {
    label: "Thấp (<40)",
    barClass: "bg-rose-500",
    pillDark: "bg-rose-500/20 text-rose-300",
    pillLight: "bg-rose-500/15 text-rose-700",
    dotColor: "#f43f5e",
  },
};

const TIER_ORDER: readonly PercentileTier[] = ["elite", "good", "avg", "low"];

function resolveTierFromPercentile(percentile: number): PercentileTier {
  if (percentile >= 80) return "elite";
  if (percentile >= 60) return "good";
  if (percentile >= 40) return "avg";
  return "low";
}

export const PercentileProfileCard: React.FC<PercentileProfileCardProps> = React.memo(
  ({ playerName, position, metrics, poolLabel, poolSize, dark }) => {
    const [hoveredKey, setHoveredKey] = useState<string | null>(null);

    const grouped = useMemo(() => {
      const map = new Map<string, PercentileMetricBar[]>();
      for (const m of metrics) {
        const list = map.get(m.group) ?? [];
        list.push(m);
        map.set(m.group, list);
      }
      return Array.from(map.entries());
    }, [metrics]);

    const summary = useMemo(() => {
      if (metrics.length === 0) {
        return { avgPct: 0, topMetric: null as PercentileMetricBar | null, weakMetric: null as PercentileMetricBar | null };
      }
      let sum = 0;
      let top = metrics[0];
      let weak = metrics[0];
      for (const m of metrics) {
        sum += m.percentile;
        if (m.percentile > top.percentile) top = m;
        if (m.percentile < weak.percentile) weak = m;
      }
      return {
        avgPct: Math.round(sum / metrics.length),
        topMetric: top,
        weakMetric: weak,
      };
    }, [metrics]);

    const avgTier = resolveTierFromPercentile(summary.avgPct);
    const avgTierStyle = TIER_STYLES[avgTier];

    return (
      <div className="surface-card rounded-2xl p-4 space-y-4">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-accent-soft flex items-center justify-center shrink-0">
              <BarChart3 className="w-4.5 h-4.5 text-accent" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold ink-primary truncate">
                  {playerName}
                </h3>
                {position && (
                  <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold surface-elevated ink-secondary">
                    {position}
                  </span>
                )}
              </div>
              <p className="text-[11px] ink-muted mt-0.5">
                Phân vị FBref (0–99th) so với{" "}
                <span className="font-semibold ink-secondary">{poolLabel}</span>{" "}
                <span className="tabular-nums">(n = {poolSize})</span>
              </p>
            </div>
          </div>

          {metrics.length > 0 && (
            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold tabular-nums ${
                dark ? avgTierStyle.pillDark : avgTierStyle.pillLight
              }`}
            >
              <Award className="w-3.5 h-3.5" />
              TB: {summary.avgPct}th
            </div>
          )}
        </div>

        {/* Tier Legend */}
        <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold ink-muted">
          {TIER_ORDER.map((tier) => {
            const st = TIER_STYLES[tier];
            return (
              <span
                key={tier}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg surface-well"
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: st.dotColor }}
                />
                {st.label}
              </span>
            );
          })}
        </div>

        {/* Empty State */}
        {metrics.length === 0 ? (
          <div className="surface-well rounded-2xl p-6 text-center text-xs ink-muted">
            Chưa có đủ dữ liệu phân vị để so sánh cho cầu thủ này.
          </div>
        ) : (
          <>
            {/* Grouped FBref Horizontal Percentile Bars */}
            <div className="space-y-4">
              {grouped.map(([groupName, groupBars]) => (
                <div key={groupName} className="space-y-1.5">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider ink-muted">
                      {groupName}
                    </span>
                    <span className="text-[10px] font-medium ink-muted">
                      Giá trị · Phân vị
                    </span>
                  </div>

                  <div className="space-y-1">
                    {groupBars.map((bar) => {
                      const tierStyle = TIER_STYLES[bar.tier] ?? TIER_STYLES[resolveTierFromPercentile(bar.percentile)];
                      const pctClamped = Math.max(0, Math.min(99, Math.round(bar.percentile)));
                      const fillWidth = Math.max(3, pctClamped);
                      const isHovered = hoveredKey === bar.key;

                      return (
                        <div
                          key={bar.key}
                          onMouseEnter={() => setHoveredKey(bar.key)}
                          onMouseLeave={() => setHoveredKey((prev) => (prev === bar.key ? null : prev))}
                          className={`grid grid-cols-[minmax(118px,152px)_1fr_auto_auto] items-center gap-2.5 px-2.5 py-1.5 rounded-xl transition-colors ${
                            isHovered ? "surface-elevated" : "row-interactive"
                          }`}
                        >
                          {/* Metric Label */}
                          <span
                            className="text-xs font-medium ink-primary truncate"
                            title={bar.label}
                          >
                            {bar.label}
                          </span>

                          {/* Horizontal Percentile Bar Track */}
                          <div className="relative h-3.5 rounded-full surface-well overflow-hidden">
                            {/* Subtle quartile markers at 25 / 50 / 75 */}
                            <div
                              className="absolute inset-y-0 left-1/4 w-px pointer-events-none"
                              style={{
                                backgroundColor: dark
                                  ? "rgba(255,255,255,0.08)"
                                  : "rgba(15,23,42,0.08)",
                              }}
                            />
                            <div
                              className="absolute inset-y-0 left-1/2 w-px pointer-events-none"
                              style={{
                                backgroundColor: dark
                                  ? "rgba(255,255,255,0.14)"
                                  : "rgba(15,23,42,0.14)",
                              }}
                            />
                            <div
                              className="absolute inset-y-0 left-3/4 w-px pointer-events-none"
                              style={{
                                backgroundColor: dark
                                  ? "rgba(255,255,255,0.08)"
                                  : "rgba(15,23,42,0.08)",
                              }}
                            />

                            {/* Colored Fill */}
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${tierStyle.barClass}`}
                              style={{
                                width: `${fillWidth}%`,
                                opacity: isHovered ? 1 : 0.9,
                              }}
                            />
                          </div>

                          {/* Raw Numeric Value */}
                          <span className="text-xs font-semibold ink-secondary tabular-nums text-right min-w-[54px]">
                            {bar.formattedValue}
                          </span>

                          {/* Percentile Pill Badge */}
                          <span
                            className={`inline-flex items-center justify-center min-w-[44px] px-2 py-0.5 rounded-lg text-[11px] font-bold tabular-nums ${
                              dark ? tierStyle.pillDark : tierStyle.pillLight
                            }`}
                          >
                            {pctClamped}th
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Strengths & Weaknesses Footer */}
            {summary.topMetric && summary.weakMetric && metrics.length >= 2 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <div className="surface-well rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span className="text-[11px] ink-muted shrink-0">Nổi bật nhất:</span>
                    <span className="text-xs font-semibold ink-primary truncate">
                      {summary.topMetric.label}
                    </span>
                  </div>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums shrink-0 ${
                      dark ? TIER_STYLES.elite.pillDark : TIER_STYLES.elite.pillLight
                    }`}
                  >
                    {summary.topMetric.percentile}th
                  </span>
                </div>

                <div className="surface-well rounded-xl px-3 py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <TrendingDown className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    <span className="text-[11px] ink-muted shrink-0">Cần cải thiện:</span>
                    <span className="text-xs font-semibold ink-primary truncate">
                      {summary.weakMetric.label}
                    </span>
                  </div>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums shrink-0 ${
                      dark ? TIER_STYLES.low.pillDark : TIER_STYLES.low.pillLight
                    }`}
                  >
                    {summary.weakMetric.percentile}th
                  </span>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    );
  }
);

PercentileProfileCard.displayName = "PercentileProfileCard";
