import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Award,
  Flame,
  Globe,
  Loader2,
  RefreshCw,
  Shield,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import type { PersonSeasonStats } from "../types";
import {
  computeSeasonReportCard,
  type SeasonReportGrade,
  type SeasonReportRadarAxis,
} from "../utils/scoutQuery";

export interface SeasonStatsPanelProps {
  entityRefKey: string;
  entityName: string;
  isGoalkeeper: boolean;
  dark: boolean;
  connected: boolean;
  onLoadPersonStats?: (refKey: string) => Promise<PersonSeasonStats>;
}

function gradeBadgeClass(grade: SeasonReportGrade, dark: boolean): string {
  if (grade === "A+" || grade === "A" || grade === "A-") {
    return dark
      ? "bg-emerald-500/18 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (grade === "B+" || grade === "B") {
    return dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/15 text-sky-700";
  }
  if (grade === "C+" || grade === "C") {
    return dark
      ? "bg-amber-500/18 text-amber-300"
      : "bg-amber-500/16 text-amber-800";
  }
  if (grade === "D" || grade === "F") {
    return dark
      ? "bg-rose-500/18 text-rose-300"
      : "bg-rose-500/15 text-rose-700";
  }
  return "surface-elevated ink-muted";
}

function gradeAccentColor(grade: SeasonReportGrade): string {
  if (grade === "A+" || grade === "A" || grade === "A-") return "#22d36b";
  if (grade === "B+" || grade === "B") return "#38bdf8";
  if (grade === "C+" || grade === "C") return "#f4b731";
  if (grade === "D" || grade === "F") return "#ff4d57";
  return "#6e778c";
}

function ratingToneClass(rating: number, dark: boolean): string {
  if (rating <= 0) return "ink-muted";
  if (rating >= 7.3) return dark ? "text-emerald-300" : "text-emerald-700";
  if (rating >= 6.9) return dark ? "text-sky-300" : "text-sky-700";
  if (rating >= 6.6) return dark ? "text-amber-300" : "text-amber-700";
  return dark ? "text-rose-400" : "text-rose-600";
}

function pctBarColor(pct: number): string {
  if (pct >= 80) return "#22d36b";
  if (pct >= 62) return "#38bdf8";
  if (pct >= 42) return "#f4b731";
  return "#6e778c";
}

function getPercentileTier(value: number, dark: boolean): { fill: string; text: string } {
  if (value >= 80) {
    return {
      fill: dark ? "#22d36b" : "#16a34a",
      text: dark ? "#3ce682" : "#15803d",
    };
  }
  if (value >= 65) {
    return {
      fill: dark ? "#38bdf8" : "#0284c7",
      text: dark ? "#5cd0ff" : "#0369a1",
    };
  }
  if (value >= 45) {
    return {
      fill: dark ? "#f4b731" : "#d97706",
      text: dark ? "#f8c64e" : "#b45309",
    };
  }
  return {
    fill: dark ? "#8692a6" : "#64748b",
    text: dark ? "#9ca7bb" : "#475569",
  };
}

const PercentileRadarSvg: React.FC<{
  axes: SeasonReportRadarAxis[];
  size?: number;
  dark: boolean;
}> = ({ axes, size = 196, dark }) => {
  const uid = useId().replace(/:/g, "");
  const count = axes.length;
  if (count < 3) return null;

  const cx = size / 2;
  const cy = size / 2;
  const maxR = size * 0.305;
  const levels = [1, 0.75, 0.5, 0.25];

  const pointAt = (idx: number, ratio: number) => {
    const angle = (Math.PI * 2 * idx) / count - Math.PI / 2;
    return {
      x: cx + Math.cos(angle) * maxR * ratio,
      y: cy + Math.sin(angle) * maxR * ratio,
    };
  };

  const dataPoints = axes.map((a, i) =>
    pointAt(i, Math.max(0.06, Math.min(1, a.value / 100)))
  );
  const polygonStr = dataPoints
    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");
  const axisTiers = axes.map((a) => getPercentileTier(a.value, dark));
  const avgVal = axes.reduce((sum, a) => sum + a.value, 0) / count;
  const baseTier = getPercentileTier(avgVal, dark);
  const clipId = `season-radar-clip-${uid}`;

  return (
    <div
      className="relative flex items-center justify-center mx-auto shrink-0"
      style={{ width: size, height: size }}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="overflow-visible"
      >
        <defs>
          <clipPath id={clipId}>
            <polygon points={polygonStr} />
          </clipPath>
          {dataPoints.map((p, i) => (
            <radialGradient
              key={i}
              id={`season-radar-ax-${uid}-${i}`}
              gradientUnits="userSpaceOnUse"
              cx={p.x}
              cy={p.y}
              r={maxR * 1.18}
            >
              <stop offset="0%" stopColor={axisTiers[i].fill} stopOpacity={dark ? 0.78 : 0.68} />
              <stop offset="48%" stopColor={axisTiers[i].fill} stopOpacity={dark ? 0.34 : 0.28} />
              <stop offset="100%" stopColor={axisTiers[i].fill} stopOpacity={0} />
            </radialGradient>
          ))}
        </defs>

        {levels.map((lvl) => {
          const pts = axes
            .map((_, i) => {
              const p = pointAt(i, lvl);
              return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
            })
            .join(" ");
          return (
            <polygon
              key={lvl}
              points={pts}
              fill={dark ? "rgba(255,255,255,0.026)" : "rgba(15,23,42,0.03)"}
              stroke="none"
            />
          );
        })}

        {axes.map((_, i) => {
          const outer = pointAt(i, 1);
          return (
            <line
              key={i}
              x1={cx}
              y1={cy}
              x2={outer.x}
              y2={outer.y}
              stroke={dark ? "rgba(255,255,255,0.045)" : "rgba(15,23,42,0.05)"}
              strokeWidth={0.75}
            />
          );
        })}

        <g clipPath={`url(#${clipId})`}>
          <polygon
            points={polygonStr}
            fill={baseTier.fill}
            fillOpacity={dark ? 0.14 : 0.1}
            stroke="none"
          />
          {dataPoints.map((_, i) => (
            <rect
              key={i}
              x={0}
              y={0}
              width={size}
              height={size}
              fill={`url(#season-radar-ax-${uid}-${i})`}
            />
          ))}
        </g>

        {axes.map((a, i) => {
          const lp = pointAt(i, 1.35);
          return (
            <g key={a.label} transform={`translate(${lp.x}, ${lp.y})`}>
              <text
                textAnchor="middle"
                dy="-2.5"
                fontSize="9.5"
                fontWeight="700"
                fill={dark ? "#959eb3" : "#5a6378"}
              >
                {a.label}
              </text>
              <text
                textAnchor="middle"
                dy="10.5"
                fontSize="11"
                fontWeight="800"
                fill={axisTiers[i].text}
                style={{ fontVariantNumeric: "tabular-nums" }}
              >
                {a.value}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

interface StatRowItem {
  label: string;
  value: string;
  sub?: string;
  pctBar?: number;
  toneClass?: string;
}

const BreakdownCard: React.FC<{
  title: string;
  icon: React.ReactNode;
  rows: StatRowItem[];
  twoColumnRows?: boolean;
  className?: string;
}> = ({ title, icon, rows, twoColumnRows = false, className = "" }) => (
  <div
    className={`surface-card rounded-xl p-3 h-full flex flex-col gap-2 min-w-0 ${className}`}
  >
    <div className="flex items-center gap-1.5 px-1 shrink-0">
      {icon}
      <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary truncate">
        {title}
      </span>
    </div>
    <div
      className={
        twoColumnRows
          ? "grid grid-cols-1 md:grid-cols-2 gap-x-2.5 gap-y-0.5 flex-1 content-start"
          : "space-y-0.5 flex-1"
      }
    >
      {rows.map((r, idx) => (
        <div
          key={r.label}
          className={`${
            twoColumnRows ? "" : "row-zebra"
          } rounded-lg px-2.5 py-1.5 flex flex-col gap-1 min-w-0`}
          style={
            twoColumnRows && Math.floor(idx / 2) % 2 === 1
              ? { backgroundColor: "var(--bg-row-alt)" }
              : undefined
          }
        >
          <div className="flex items-center justify-between gap-2.5 min-w-0">
            <span className="text-[12px] font-medium ink-secondary truncate">
              {r.label}
            </span>
            <div className="flex items-center gap-1.5 shrink-0 text-right">
              {r.sub && (
                <span className="text-[10.5px] ink-muted tabular-nums">
                  {r.sub}
                </span>
              )}
              <span
                className={`text-[12.5px] font-bold tabular-nums ${
                  r.toneClass ?? "ink-primary"
                }`}
              >
                {r.value}
              </span>
            </div>
          </div>
          {r.pctBar !== undefined && (
            <div className="h-[3.5px] rounded-full overflow-hidden surface-well">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${Math.max(0, Math.min(100, r.pctBar))}%`,
                  backgroundColor: pctBarColor(r.pctBar),
                }}
              />
            </div>
          )}
        </div>
      ))}
    </div>
  </div>
);

export const SeasonStatsPanel: React.FC<SeasonStatsPanelProps> = ({
  entityRefKey,
  entityName,
  isGoalkeeper,
  dark,
  connected,
  onLoadPersonStats,
}) => {
  const [stats, setStats] = useState<PersonSeasonStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const loadSeqRef = useRef(0);
  const statsRef = useRef<PersonSeasonStats | null>(null);
  statsRef.current = stats;
  const loadingRef = useRef(false);
  loadingRef.current = loading;
  const onLoadPersonStatsRef = useRef(onLoadPersonStats);
  onLoadPersonStatsRef.current = onLoadPersonStats;

  const loadStats = useCallback(async () => {
    const loader = onLoadPersonStatsRef.current;
    if (!loader) {
      setError("Chức năng tải thống kê mùa chưa được kết nối.");
      return;
    }
    if (!connected) {
      if (!statsRef.current) {
        setError("Chưa kết nối FM27 — không thể đọc thống kê mùa giải.");
      }
      return;
    }
    const seq = ++loadSeqRef.current;
    loadingRef.current = true;
    setLoading(true);
    setError(null);
    try {
      const data = await loader(entityRefKey);
      if (loadSeqRef.current !== seq) return;
      if (!data || !data.ok) {
        setError(
          data?.error?.trim() ||
            "Không thể đọc thống kê mùa giải từ FM27 Bridge."
        );
        return;
      }
      statsRef.current = data;
      setStats(data);
    } catch (err) {
      if (loadSeqRef.current !== seq) return;
      setError(
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : "Lỗi khi tải thống kê mùa giải từ FM27 Bridge."
      );
    } finally {
      if (loadSeqRef.current === seq) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  }, [entityRefKey, connected]);

  // Reset stats strictly when switching entities (never wipe on connected flicker)
  useEffect(() => {
    loadSeqRef.current += 1;
    statsRef.current = null;
    loadingRef.current = false;
    setStats(null);
    setLoading(false);
    setError(null);
  }, [entityRefKey]);

  // Auto-fetch when connected and stats have not been loaded yet
  useEffect(() => {
    if (connected) {
      if (!statsRef.current && !loadingRef.current) {
        void loadStats();
      }
    } else if (!statsRef.current && !loadingRef.current) {
      setError("Chưa kết nối FM27 — không thể đọc thống kê mùa giải.");
    }
  }, [entityRefKey, connected, loadStats]);

  // Invalidate any in-flight request on unmount
  useEffect(() => {
    return () => {
      loadSeqRef.current += 1;
    };
  }, []);

  const effectiveStats = useMemo<PersonSeasonStats | null>(() => {
    if (!stats) return null;
    return {
      ...stats,
      isGoalkeeper: Boolean(stats.isGoalkeeper || isGoalkeeper),
    };
  }, [stats, isGoalkeeper]);

  const report = useMemo(
    () => (effectiveStats ? computeSeasonReportCard(effectiveStats) : null),
    [effectiveStats]
  );

  if (loading && !effectiveStats) {
    return (
      <div className="space-y-2.5 animate-enter min-w-0" aria-busy="true">
        <div className="surface-hero rounded-xl px-4 py-3 space-y-2.5">
          <div className="flex items-center gap-3">
            <div className="w-14 h-14 rounded-xl skeleton shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="h-3.5 w-36 rounded skeleton" />
              <div className="h-5 w-52 rounded skeleton" />
              <div className="h-1.5 w-44 rounded-full skeleton" />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-14 rounded-xl skeleton" />
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
          <div className="h-56 rounded-xl skeleton" />
          <div className="h-56 rounded-xl skeleton" />
        </div>
        <div className="flex items-center justify-center gap-2 text-[11.5px] ink-muted">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
          <span>Đang phân tích thống kê mùa giải từ FM27...</span>
        </div>
      </div>
    );
  }

  if (error && !effectiveStats) {
    return (
      <div className="surface-card rounded-xl py-6 px-4 text-center space-y-2.5 animate-enter">
        <AlertTriangle
          className={`w-7 h-7 mx-auto ${
            dark ? "text-rose-400" : "text-rose-600"
          }`}
        />
        <div
          className={`text-[13px] font-semibold ${
            dark ? "text-rose-400" : "text-rose-600"
          }`}
        >
          {error}
        </div>
        <button
          type="button"
          disabled={!connected || loading}
          onClick={() => void loadStats()}
          className="btn-tonal inline-flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11.5px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
          <span>Thử lại</span>
        </button>
      </div>
    );
  }

  if (!effectiveStats || !report) {
    return null;
  }

  const s = effectiveStats.season;
  const lastFive = effectiveStats.lastFive;
  const career = effectiveStats.career;
  const isGk = effectiveStats.isGoalkeeper;
  const hasSeasonApps = s.apps > 0 || s.minutes > 0;
  const effective90s = Math.max(
    0.5,
    (s.minutes > 0 ? s.minutes : Math.max(1, s.apps) * 65) / 90
  );
  const g90 = s.goalsPer90 > 0 ? s.goalsPer90 : hasSeasonApps ? s.goals / effective90s : 0;
  const a90 = s.assistsPer90 > 0 ? s.assistsPer90 : hasSeasonApps ? s.assists / effective90s : 0;
  const drib90 = hasSeasonApps ? s.dribbles / effective90s : 0;
  const xgDelta = s.goals - s.xg;
  const xaDelta = s.assists - s.xa;

  const attackingRows: StatRowItem[] = [
    {
      label: "Bàn thắng kỳ vọng (xG)",
      value: s.xg.toFixed(2),
      sub:
        s.xg > 0
          ? `${xgDelta >= 0 ? "+" : ""}${xgDelta.toFixed(2)} vs thực tế`
          : undefined,
      toneClass:
        s.xg > 0
          ? xgDelta >= 1
            ? dark
              ? "text-emerald-300"
              : "text-emerald-700"
            : xgDelta <= -1.5
            ? dark
              ? "text-rose-400"
              : "text-rose-600"
            : undefined
          : undefined,
    },
    {
      label: "Kiến tạo kỳ vọng (xA)",
      value: s.xa.toFixed(2),
      sub:
        s.xa > 0
          ? `${xaDelta >= 0 ? "+" : ""}${xaDelta.toFixed(2)} vs thực tế`
          : undefined,
    },
    {
      label: "Bàn thắng / 90 phút",
      value: g90.toFixed(2),
      sub: `${s.goals} bàn`,
    },
    {
      label: "Kiến tạo / 90 phút",
      value: a90.toFixed(2),
      sub: `${s.assists} KT`,
    },
    {
      label: "Sút trúng đích",
      value: s.shotOnTargetPct > 0 ? `${Math.round(s.shotOnTargetPct)}%` : "—",
      pctBar: s.shotOnTargetPct > 0 ? s.shotOnTargetPct : undefined,
    },
    {
      label: "Tạo cơ hội rõ rệt",
      value: String(s.chancesCreated),
    },
    {
      label: "Phạt đền thành công",
      value: String(s.penaltiesScored),
    },
  ];

  const passingRows: StatRowItem[] = [
    {
      label: "Chuyền chính xác",
      value: s.passPct > 0 ? `${Math.round(s.passPct)}%` : "—",
      pctBar: s.passPct > 0 ? s.passPct : undefined,
    },
    {
      label: "Đường chuyền mở cơ hội",
      value: String(s.keyPasses),
      sub: hasSeasonApps
        ? `${(s.keyPasses / effective90s).toFixed(2)}/90'`
        : undefined,
    },
    {
      label: "Rê bóng thành công",
      value: String(s.dribbles),
      sub: hasSeasonApps ? `${drib90.toFixed(2)}/90'` : undefined,
    },
    {
      label: "Cầu thủ xuất sắc nhất trận (POTM)",
      value: String(s.potm),
      toneClass: s.potm >= 3 ? "text-accent" : undefined,
    },
  ];

  const defenseGkRows: StatRowItem[] = isGk
    ? [
        {
          label: "Tổng pha cứu thua",
          value: String(s.totalSaves),
        },
        {
          label: "Tỷ lệ cứu thua",
          value: s.savePct > 0 ? `${Math.round(s.savePct)}%` : "—",
          pctBar: s.savePct > 0 ? s.savePct : undefined,
        },
        {
          label: "xG cản phá (xG Prevented)",
          value: `${s.xgPrevented >= 0 ? "+" : ""}${s.xgPrevented.toFixed(2)}`,
          toneClass:
            s.xgPrevented >= 1.5
              ? dark
                ? "text-emerald-300"
                : "text-emerald-700"
              : s.xgPrevented <= -1.5
              ? dark
                ? "text-rose-400"
                : "text-rose-600"
              : undefined,
        },
        {
          label: "Giữ sạch lưới / Thủng lưới",
          value: `${s.cleanSheets} / ${s.conceded}`,
          sub:
            s.apps > 0
              ? `${Math.round((s.cleanSheets / s.apps) * 100)}% sạch lưới`
              : undefined,
        },
        {
          label: "Cản phá phạt đền",
          value: String(s.penaltiesSaved),
        },
        {
          label: "Thẻ vàng / Thẻ đỏ",
          value: `${s.yellowCards} vàng · ${s.redCards} đỏ`,
          toneClass:
            s.redCards > 0
              ? dark
                ? "text-rose-400"
                : "text-rose-600"
              : undefined,
        },
        {
          label: "Cầu thủ xuất sắc (POTM)",
          value: String(s.potm),
        },
      ]
    : [
        {
          label: "Tắc bóng thành công",
          value: s.tacklePct > 0 ? `${Math.round(s.tacklePct)}%` : "—",
          pctBar: s.tacklePct > 0 ? s.tacklePct : undefined,
        },
        {
          label: "Không chiến thành công",
          value: s.headerPct > 0 ? `${Math.round(s.headerPct)}%` : "—",
          pctBar: s.headerPct > 0 ? s.headerPct : undefined,
        },
        {
          label: "Cắt bóng (Interceptions)",
          value: String(s.interceptions),
        },
        {
          label: "Phá bóng (Clearances)",
          value: String(s.clearances),
        },
        {
          label: "Giữ sạch lưới (khi thi đấu)",
          value: String(s.cleanSheets),
        },
        {
          label: "Thẻ vàng / Thẻ đỏ",
          value: `${s.yellowCards} vàng · ${s.redCards} đỏ`,
          toneClass:
            s.redCards > 0
              ? dark
                ? "text-rose-400"
                : "text-rose-600"
              : undefined,
        },
        {
          label: "Cầu thủ xuất sắc (POTM)",
          value: String(s.potm),
        },
      ];

  const careerRows: StatRowItem[] = [
    {
      label: "Tổng số trận sự nghiệp",
      value: career.apps.toLocaleString("en-US"),
    },
    {
      label: "Tổng bàn thắng sự nghiệp",
      value: career.goals.toLocaleString("en-US"),
      sub:
        career.apps > 0
          ? `${(career.goals / career.apps).toFixed(2)} bàn/trận`
          : undefined,
    },
    {
      label: "Số lần khoác áo ĐTQG",
      value: String(career.intlCaps),
    },
    {
      label: "Bàn thắng cho ĐTQG",
      value: String(career.intlGoals),
      sub:
        career.intlCaps > 0
          ? `${(career.intlGoals / career.intlCaps).toFixed(2)} bàn/trận`
          : undefined,
    },
    {
      label: "ĐTQG mùa giải này",
      value: `${career.seasonIntlApps} trận · ${career.seasonIntlGoals} bàn`,
    },
  ];

  const sortedRadarAxes = [...report.radarAxes].sort(
    (a, b) => b.value - a.value
  );
  const bestAxis = sortedRadarAxes[0];
  const lowestAxis = sortedRadarAxes[sortedRadarAxes.length - 1];

  const breakdownCards: Array<{
    key: string;
    title: string;
    icon: React.ReactNode;
    rows: StatRowItem[];
  }> = hasSeasonApps
    ? [
        {
          key: "attacking",
          title: "Tấn công & Dứt điểm",
          icon: <Target className="w-3.5 h-3.5 text-accent shrink-0" />,
          rows: attackingRows,
        },
        {
          key: "passing",
          title: "Chuyền bóng & Đột phá",
          icon: <Award className="w-3.5 h-3.5 text-accent shrink-0" />,
          rows: passingRows,
        },
        {
          key: "defense",
          title: isGk ? "Thủ môn & Kỷ luật" : "Phòng ngự & Kỷ luật",
          icon: <Shield className="w-3.5 h-3.5 text-accent shrink-0" />,
          rows: defenseGkRows,
        },
        {
          key: "career",
          title: "Sự nghiệp & Đội tuyển QG",
          icon: <Globe className="w-3.5 h-3.5 text-accent shrink-0" />,
          rows: careerRows,
        },
      ]
    : [
        {
          key: "career",
          title: "Sự nghiệp & Đội tuyển QG",
          icon: <Globe className="w-3.5 h-3.5 text-accent shrink-0" />,
          rows: careerRows,
        },
      ];

  return (
    <div className="space-y-2.5 animate-enter min-w-0">
      {/* =================================================================
          COMPACT SEASON REPORT CARD HERO
         ================================================================= */}
      <section className="surface-hero rounded-xl px-4 py-3 space-y-2.5 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {/* Crisp Grade Badge */}
            <div
              className={`w-14 h-14 rounded-xl shrink-0 flex flex-col items-center justify-center ${gradeBadgeClass(
                report.grade,
                dark
              )}`}
            >
              <span className="text-[22px] leading-none font-extrabold tracking-tight tabular-nums">
                {report.grade}
              </span>
              <span className="text-[10px] font-bold tabular-nums mt-0.5 opacity-85">
                {hasSeasonApps ? `${report.score}/100` : "Chưa đá"}
              </span>
            </div>

            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-accent">
                  Báo cáo mùa giải FM27
                </span>
                <span className="px-2 py-0.5 rounded-full surface-elevated text-[10px] font-semibold ink-secondary">
                  {isGk ? "Thủ môn" : "Cầu thủ"}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
                <h2 className="text-[16px] font-bold ink-primary truncate leading-tight">
                  {effectiveStats.name || entityName}
                </h2>
                <div className="flex items-center gap-2 w-44 sm:w-52 shrink-0">
                  <div className="h-1.5 flex-1 rounded-full overflow-hidden surface-well">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${hasSeasonApps ? report.score : 0}%`,
                        backgroundColor: gradeAccentColor(report.grade),
                      }}
                    />
                  </div>
                  <span className="text-[11px] font-bold tabular-nums ink-secondary shrink-0">
                    {hasSeasonApps ? `${report.score} điểm` : "0/100"}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={!connected || loading}
            onClick={() => void loadStats()}
            className="btn-tonal inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? "animate-spin text-accent" : ""}`}
            />
            <span>Tải lại</span>
          </button>
        </div>

        {error && (
          <div
            className={`rounded-lg px-3 py-1.5 text-[11.5px] font-medium ${
              dark
                ? "bg-rose-500/15 text-rose-300"
                : "bg-rose-500/12 text-rose-700"
            }`}
          >
            {error}
          </div>
        )}

        {!hasSeasonApps ? (
          <div className="surface-well rounded-xl py-4 px-4 text-center space-y-0.5">
            <div className="text-[13px] font-semibold ink-primary">
              Chưa ra sân trận nào trong mùa giải hiện tại (0 trận · 0 phút)
            </div>
            <div className="text-[11.5px] ink-muted">
              Khi cầu thủ có dữ liệu thi đấu chính thức, hệ thống sẽ tự chấm
              điểm Report Card (A+..F) và biểu đồ Radar 6 trục.
            </div>
          </div>
        ) : (
          <>
            {/* Compact Season Headline Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 items-stretch">
              <div className="surface-elevated rounded-xl px-3 py-2 min-w-0 flex flex-col justify-between">
                <div className="text-[10px] font-semibold uppercase tracking-wide ink-muted truncate">
                  Số trận
                </div>
                <div className="text-[17px] font-bold tabular-nums ink-primary leading-tight mt-0.5">
                  {s.apps}
                </div>
                <div className="text-[10px] ink-muted tabular-nums truncate">
                  {s.starts} chính · {s.subs} dự bị
                </div>
              </div>

              <div className="surface-elevated rounded-xl px-3 py-2 min-w-0 flex flex-col justify-between">
                <div className="text-[10px] font-semibold uppercase tracking-wide ink-muted truncate">
                  Phút thi đấu
                </div>
                <div className="text-[17px] font-bold tabular-nums ink-primary leading-tight mt-0.5">
                  {s.minutes.toLocaleString("en-US")}&apos;
                </div>
                <div className="text-[10px] ink-muted tabular-nums truncate">
                  {(s.minutes / 90).toFixed(1)} trận 90&apos;
                </div>
              </div>

              <div className="surface-elevated rounded-xl px-3 py-2 min-w-0 flex flex-col justify-between">
                <div className="text-[10px] font-semibold uppercase tracking-wide ink-muted truncate">
                  Điểm TB (ĐTB)
                </div>
                <div
                  className={`text-[17px] font-bold tabular-nums leading-tight mt-0.5 ${ratingToneClass(
                    s.avgRating,
                    dark
                  )}`}
                >
                  {s.avgRating > 0 ? s.avgRating.toFixed(2) : "—"}
                </div>
                <div className="text-[10px] ink-muted tabular-nums truncate">
                  {s.potm} lần POTM
                </div>
              </div>

              {isGk ? (
                <>
                  <div className="surface-elevated rounded-xl px-3 py-2 min-w-0 flex flex-col justify-between">
                    <div className="text-[10px] font-semibold uppercase tracking-wide ink-muted truncate">
                      Giữ sạch lưới
                    </div>
                    <div className="text-[17px] font-bold tabular-nums text-accent leading-tight mt-0.5">
                      {s.cleanSheets}
                    </div>
                    <div className="text-[10px] ink-muted tabular-nums truncate">
                      {s.apps > 0
                        ? `${Math.round((s.cleanSheets / s.apps) * 100)}% trận`
                        : "—"}
                    </div>
                  </div>
                  <div className="surface-elevated rounded-xl px-3 py-2 min-w-0 flex flex-col justify-between">
                    <div className="text-[10px] font-semibold uppercase tracking-wide ink-muted truncate">
                      Cứu thua
                    </div>
                    <div className="text-[17px] font-bold tabular-nums ink-primary leading-tight mt-0.5">
                      {s.totalSaves}
                    </div>
                    <div className="text-[10px] ink-muted tabular-nums truncate">
                      {Math.round(s.savePct)}% cản phá
                    </div>
                  </div>
                  <div className="surface-elevated rounded-xl px-3 py-2 min-w-0 flex flex-col justify-between">
                    <div className="text-[10px] font-semibold uppercase tracking-wide ink-muted truncate">
                      xG cản phá
                    </div>
                    <div className="text-[17px] font-bold tabular-nums ink-primary leading-tight mt-0.5">
                      {s.xgPrevented >= 0 ? "+" : ""}
                      {s.xgPrevented.toFixed(2)}
                    </div>
                    <div className="text-[10px] ink-muted tabular-nums truncate">
                      {s.conceded} bàn thua
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="surface-elevated rounded-xl px-3 py-2 min-w-0 flex flex-col justify-between">
                    <div className="text-[10px] font-semibold uppercase tracking-wide ink-muted truncate">
                      Bàn thắng
                    </div>
                    <div className="text-[17px] font-bold tabular-nums text-accent leading-tight mt-0.5">
                      {s.goals}
                    </div>
                    <div className="text-[10px] ink-muted tabular-nums truncate">
                      {g90.toFixed(2)} / 90&apos; · {s.xg.toFixed(1)} xG
                    </div>
                  </div>
                  <div className="surface-elevated rounded-xl px-3 py-2 min-w-0 flex flex-col justify-between">
                    <div className="text-[10px] font-semibold uppercase tracking-wide ink-muted truncate">
                      Kiến tạo
                    </div>
                    <div className="text-[17px] font-bold tabular-nums ink-primary leading-tight mt-0.5">
                      {s.assists}
                    </div>
                    <div className="text-[10px] ink-muted tabular-nums truncate">
                      {a90.toFixed(2)} / 90&apos; · {s.xa.toFixed(1)} xA
                    </div>
                  </div>
                  <div className="surface-elevated rounded-xl px-3 py-2 min-w-0 flex flex-col justify-between">
                    <div className="text-[10px] font-semibold uppercase tracking-wide ink-muted truncate">
                      Đóng góp G+A
                    </div>
                    <div className="text-[17px] font-bold tabular-nums ink-primary leading-tight mt-0.5">
                      {s.goals + s.assists}
                    </div>
                    <div className="text-[10px] ink-muted tabular-nums truncate">
                      {(g90 + a90).toFixed(2)} G+A / 90&apos;
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Compact Last 5 Matches Form Pill Strip */}
            <div className="surface-well rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold ink-primary">
                <Flame className="w-3.5 h-3.5 text-accent shrink-0" />
                <span>Phong độ 5 trận gần nhất</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] tabular-nums">
                <span className="px-2 py-0.5 rounded-full surface-card font-bold inline-flex items-center gap-1">
                  <span className="ink-muted font-medium">ĐTB:</span>
                  <span className={ratingToneClass(lastFive.rating, dark)}>
                    {lastFive.rating > 0 ? lastFive.rating.toFixed(2) : "—"}
                  </span>
                </span>
                {!isGk && (
                  <>
                    <span className="px-2 py-0.5 rounded-full surface-card font-semibold ink-primary">
                      {lastFive.goals} bàn
                    </span>
                    <span className="px-2 py-0.5 rounded-full surface-card font-semibold ink-primary">
                      {lastFive.assists} kiến tạo
                    </span>
                  </>
                )}
                {(isGk || lastFive.cleanSheets > 0) && (
                  <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent font-semibold">
                    {lastFive.cleanSheets} giữ sạch lưới
                  </span>
                )}
              </div>
            </div>
          </>
        )}
      </section>

      {/* =================================================================
          6-AXIS PERCENTILE RADAR + HIGHLIGHTS & CONCERNS
         ================================================================= */}
      {hasSeasonApps && (
        <div className="grid grid-cols-1 lg:grid-cols-[296px_minmax(0,1fr)] gap-2.5 items-stretch">
          {/* 6-Axis Radar Card */}
          <div className="surface-card rounded-xl p-3 h-full flex flex-col justify-between gap-2 min-w-0">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ink-secondary min-w-0">
                <Activity className="w-3.5 h-3.5 text-accent shrink-0" />
                <span className="truncate">Biểu đồ hiệu suất (0–100)</span>
              </div>
              <span className="text-[10.5px] font-semibold ink-muted shrink-0">
                6 trục
              </span>
            </div>

            <div className="py-1 flex-1 flex items-center justify-center">
              <PercentileRadarSvg axes={report.radarAxes} size={196} dark={dark} />
            </div>

            <div className="space-y-1 pt-0.5 shrink-0">
              {report.radarAxes.map((axis) => (
                <div key={axis.label} className="space-y-0.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold ink-primary shrink-0">
                      {axis.label}
                    </span>
                    <span className="ink-muted tabular-nums truncate">
                      {axis.rawText}{" "}
                      <strong className="ink-primary font-bold ml-1">
                        {axis.value}
                      </strong>
                    </span>
                  </div>
                  <div className="h-[3.5px] rounded-full overflow-hidden surface-well">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${axis.value}%`,
                        backgroundColor: pctBarColor(axis.value),
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Highlights & Concerns */}
          <div className="h-full flex flex-col gap-2.5 min-w-0">
            {/* Highlights */}
            <div className="surface-card rounded-xl p-3 flex-1 flex flex-col justify-between gap-2.5 min-w-0">
              <div className="space-y-2 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2 min-w-0">
                    <div
                      className={`w-6 h-6 rounded-lg shrink-0 flex items-center justify-center ${
                        dark
                          ? "bg-emerald-500/18 text-emerald-300"
                          : "bg-emerald-500/15 text-emerald-700"
                      }`}
                    >
                      <TrendingUp className="w-3.5 h-3.5" />
                    </div>
                    <h3 className="text-[13px] font-bold ink-primary truncate">
                      Điểm nổi bật
                    </h3>
                  </div>
                  <span className="px-2 py-0.5 rounded-full surface-elevated text-[10px] font-bold tabular-nums ink-secondary shrink-0">
                    {report.highlights.length}
                  </span>
                </div>

                {report.highlights.length === 0 ? (
                  <div className="surface-well rounded-lg px-3 py-2 text-[11.5px] ink-muted">
                    Chưa ghi nhận chỉ số vượt trội nổi bật trong mùa giải này.
                  </div>
                ) : (
                  <ul className="space-y-1.5">
                    {report.highlights.map((h, i) => (
                      <li
                        key={i}
                        className="surface-well rounded-lg px-3 py-1.5 flex items-start gap-2 text-[12px] ink-primary"
                      >
                        <Sparkles
                          className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                            dark ? "text-emerald-300" : "text-emerald-600"
                          }`}
                        />
                        <span className="leading-snug min-w-0">{h}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {bestAxis && (
                <div className="surface-well rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10.5px] tabular-nums">
                  <span className="ink-muted">
                    Trục nổi bật nhất:{" "}
                    <strong className="ink-primary font-semibold">
                      {bestAxis.label}
                    </strong>
                  </span>
                  <span className="ink-secondary truncate">
                    {bestAxis.rawText}{" "}
                    <strong
                      className={`font-bold ml-1 ${
                        dark ? "text-emerald-300" : "text-emerald-700"
                      }`}
                    >
                      {bestAxis.value}/100
                    </strong>
                  </span>
                </div>
              )}
            </div>

            {/* Concerns */}
            <div className="surface-card rounded-xl p-3 flex-1 flex flex-col justify-between gap-2.5 min-w-0">
              <div className="space-y-2 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2 min-w-0">
                    <div
                      className={`w-6 h-6 rounded-lg shrink-0 flex items-center justify-center ${
                        dark
                          ? "bg-amber-500/18 text-amber-300"
                          : "bg-amber-500/16 text-amber-800"
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                    </div>
                    <h3 className="text-[13px] font-bold ink-primary truncate">
                      Cần cải thiện
                    </h3>
                  </div>
                  <span className="px-2 py-0.5 rounded-full surface-elevated text-[10px] font-bold tabular-nums ink-secondary shrink-0">
                    {report.concerns.length}
                  </span>
                </div>

                {report.concerns.length === 0 ? (
                  <div
                    className={`rounded-lg px-3 py-2 text-[11.5px] font-medium ${
                      dark
                        ? "bg-emerald-500/12 text-emerald-300"
                        : "bg-emerald-500/12 text-emerald-700"
                    }`}
                  >
                    Phong độ ổn định — không phát hiện điểm đáng lo ngại nào
                    trong mùa giải hiện tại.
                  </div>
                ) : (
                  <ul className="space-y-1.5">
                    {report.concerns.map((c, i) => (
                      <li
                        key={i}
                        className="surface-well rounded-lg px-3 py-1.5 flex items-start gap-2 text-[12px] ink-primary"
                      >
                        <AlertTriangle
                          className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                            dark ? "text-amber-300" : "text-amber-700"
                          }`}
                        />
                        <span className="leading-snug min-w-0">{c}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {lowestAxis && (
                <div className="surface-well rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10.5px] tabular-nums">
                  <span className="ink-muted">
                    Cần nâng thêm:{" "}
                    <strong className="ink-primary font-semibold">
                      {lowestAxis.label}
                    </strong>
                  </span>
                  <span className="ink-secondary truncate">
                    {lowestAxis.rawText}{" "}
                    <strong className="ink-primary font-bold ml-1">
                      {lowestAxis.value}/100
                    </strong>
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================
          DETAILED SEASON & CAREER BREAKDOWN CARDS
         ================================================================= */}
      {breakdownCards.length === 1 ? (
        <section className="surface-card rounded-xl p-3.5 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
            <div className="inline-flex items-center gap-1.5 min-w-0">
              <Globe className="w-3.5 h-3.5 text-accent shrink-0" />
              <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary truncate">
                Sự nghiệp & Đội tuyển QG
              </span>
            </div>
            <span className="px-2.5 py-0.5 rounded-full surface-elevated text-[10.5px] font-medium ink-secondary tabular-nums shrink-0">
              ĐTQG mùa này:{" "}
              <strong className="ink-primary font-bold">
                {career.seasonIntlApps}
              </strong>{" "}
              trận ·{" "}
              <strong className="ink-primary font-bold">
                {career.seasonIntlGoals}
              </strong>{" "}
              bàn
            </span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 items-stretch">
            <div className="surface-elevated rounded-xl px-3 py-2.5 h-full flex flex-col justify-between gap-1 min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide ink-muted truncate">
                Trận sự nghiệp
              </div>
              <div className="text-[18px] font-bold tabular-nums ink-primary leading-tight">
                {career.apps.toLocaleString("en-US")}
              </div>
              <div className="text-[10.5px] ink-muted tabular-nums truncate">
                {career.apps > 0 ? "Tổng trận chính thức" : "Chưa có dữ liệu"}
              </div>
            </div>

            <div className="surface-elevated rounded-xl px-3 py-2.5 h-full flex flex-col justify-between gap-1 min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide ink-muted truncate">
                Bàn thắng sự nghiệp
              </div>
              <div
                className={`text-[18px] font-bold tabular-nums leading-tight ${
                  career.goals > 0 ? "text-accent" : "ink-primary"
                }`}
              >
                {career.goals.toLocaleString("en-US")}
              </div>
              <div className="text-[10.5px] ink-muted tabular-nums truncate">
                {career.apps > 0
                  ? `${(career.goals / career.apps).toFixed(2)} bàn/trận`
                  : "0.00 bàn/trận"}
              </div>
            </div>

            <div className="surface-elevated rounded-xl px-3 py-2.5 h-full flex flex-col justify-between gap-1 min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide ink-muted truncate">
                Khoác áo ĐTQG
              </div>
              <div className="text-[18px] font-bold tabular-nums ink-primary leading-tight">
                {career.intlCaps.toLocaleString("en-US")}
              </div>
              <div className="text-[10.5px] ink-muted tabular-nums truncate">
                Mùa này: {career.seasonIntlApps} trận
              </div>
            </div>

            <div className="surface-elevated rounded-xl px-3 py-2.5 h-full flex flex-col justify-between gap-1 min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wide ink-muted truncate">
                Bàn thắng ĐTQG
              </div>
              <div
                className={`text-[18px] font-bold tabular-nums leading-tight ${
                  career.intlGoals > 0 ? "text-accent" : "ink-primary"
                }`}
              >
                {career.intlGoals.toLocaleString("en-US")}
              </div>
              <div className="text-[10.5px] ink-muted tabular-nums truncate">
                {career.intlCaps > 0
                  ? `${(career.intlGoals / career.intlCaps).toFixed(2)} bàn/trận`
                  : `Mùa này: ${career.seasonIntlGoals} bàn`}
              </div>
            </div>
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 items-stretch gap-2.5">
          {breakdownCards.map((card, idx) => {
            const isTrailingOdd =
              breakdownCards.length >= 3 &&
              breakdownCards.length % 2 === 1 &&
              idx === breakdownCards.length - 1;
            return (
              <BreakdownCard
                key={card.key}
                title={card.title}
                icon={card.icon}
                rows={card.rows}
                twoColumnRows={isTrailingOdd}
                className={isTrailingOdd ? "md:col-span-2" : ""}
              />
            );
          })}
        </div>
      )}
    </div>
  );
};
