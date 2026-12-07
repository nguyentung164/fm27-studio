import React, { useId, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CalendarClock,
  Flame,
  Home,
  Plane,
  Sparkles,
} from "lucide-react";
import {
  formatFixtureDateFull,
  formatFixtureDateShort,
  parseIsoUtcMs,
  type RotationPlanMatch,
  type RotationSquadTier,
} from "../../utils/fixturePlanner";

export interface FixtureCongestionChartProps {
  matches: RotationPlanMatch[];
  dark: boolean;
  selectedMatchId?: string | null;
  onSelectMatch?: (fixtureId: string) => void;
  onLoadSimulatedPack?: () => void;
}

type HorizonCount = 8 | 12 | 16;
type ThreatTier = "hard" | "medium" | "favorable";

interface ChartPoint {
  index: number;
  match: RotationPlanMatch;
  abbr: string;
  dateShort: string; // dd/MM
  difficultyPct: number; // 0..100
  threat: ThreatTier;
  barColor: string;
  daysRest: number;
  isCongestedRest: boolean;
  fatigueRisk: number; // 0..100
  readinessPct: number; // 0..100
  tierShort: string;
  cx: number;
  barY: number;
  barH: number;
  curveY: number;
}

const KNOWN_CLUB_ABBRS: Array<[RegExp, string]> = [
  [/real\s+madrid/i, "RMA"],
  [/atletico|atlético/i, "ATM"],
  [/barcelona/i, "BAR"],
  [/manchester\s+city|man\s+city/i, "MCI"],
  [/manchester\s+utd|manchester\s+united|man\s+utd|man\s+united/i, "MUN"],
  [/liverpool/i, "LIV"],
  [/arsenal/i, "ARS"],
  [/chelsea/i, "CHE"],
  [/tottenham|spurs/i, "TOT"],
  [/newcastle/i, "NEW"],
  [/aston\s+villa/i, "AVL"],
  [/crystal\s+palace/i, "CRY"],
  [/west\s+ham/i, "WHU"],
  [/brighton/i, "BHA"],
  [/nottingham/i, "NFO"],
  [/wolverhampton|wolves/i, "WOL"],
  [/brentford/i, "BRE"],
  [/fulham/i, "FUL"],
  [/everton/i, "EVE"],
  [/bournemouth/i, "BOU"],
  [/leicester/i, "LEI"],
  [/southampton/i, "SOU"],
  [/ipswich/i, "IPS"],
  [/plymouth/i, "PLY"],
  [/bayern/i, "BAY"],
  [/dortmund/i, "BVB"],
  [/leverkusen/i, "B04"],
  [/leipzig/i, "RBL"],
  [/paris|psg/i, "PSG"],
  [/marseille/i, "OM"],
  [/lyon/i, "OL"],
  [/monaco/i, "ASM"],
  [/juventus/i, "JUV"],
  [/inter(\s+milan|\s+milano)?$/i, "INT"],
  [/ac\s+milan|\bmilan\b/i, "ACM"],
  [/napoli/i, "NAP"],
  [/roma/i, "ROM"],
  [/lazio/i, "LAZ"],
  [/atalanta/i, "ATA"],
  [/ajax/i, "AJA"],
  [/benfica/i, "SLB"],
  [/porto/i, "FCP"],
  [/sporting/i, "SCP"],
];

function abbreviateOpponent(name: string): string {
  const cleaned = (name || "").trim();
  if (!cleaned) return "TBD";
  for (const [rx, code] of KNOWN_CLUB_ABBRS) {
    if (rx.test(cleaned)) return code;
  }

  // Strip common prefixes/suffixes like FC, AFC, SC, CF
  const tokens = cleaned
    .replace(/[^A-Za-z0-9À-ỹ\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w && !/^(fc|afc|cf|sc|ac|as|fk|sk|sv|vfb|cd|ud|rc)$/i.test(w));

  const words = tokens.length > 0 ? tokens : cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 1) {
    return words[0].slice(0, 3).toUpperCase();
  }
  if (words.length === 2) {
    if (words[0].length <= 3) {
      return `${words[0][0]}${words[1].slice(0, 2)}`.toUpperCase();
    }
    return words[0].slice(0, 3).toUpperCase();
  }
  return words
    .slice(0, 3)
    .map((w) => w[0])
    .join("")
    .toUpperCase();
}

function formatDayMonth(iso: string | undefined | null): string {
  const ms = parseIsoUtcMs(iso);
  if (ms === null) return "—";
  const dt = new Date(ms);
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}`;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function getTierShortLabel(tier: RotationSquadTier): string {
  switch (tier) {
    case "A-Team":
      return "Đội A";
    case "Hybrid":
      return "Mix";
    case "B-Team":
      return "Đội B";
  }
}

function getThreatColor(threat: ThreatTier): string {
  switch (threat) {
    case "hard":
      return "#fb7185";
    case "medium":
      return "#f4b731";
    case "favorable":
      return "#22d36b";
  }
}

function getThreatLabel(threat: ThreatTier): string {
  switch (threat) {
    case "hard":
      return "Độ khó cao";
    case "medium":
      return "Trung bình";
    case "favorable":
      return "Thuận lợi";
  }
}

function getTierColors(tier: RotationSquadTier, dark: boolean) {
  switch (tier) {
    case "A-Team":
      return {
        bg: dark ? "rgba(34, 211, 107, 0.18)" : "rgba(16, 185, 129, 0.14)",
        text: dark ? "#6ee7b7" : "#047857",
        pillCls: dark ? "bg-emerald-500/20 text-emerald-300" : "bg-emerald-500/15 text-emerald-700",
      };
    case "Hybrid":
      return {
        bg: dark ? "rgba(244, 183, 49, 0.20)" : "rgba(217, 119, 6, 0.14)",
        text: dark ? "#fcd34d" : "#b45309",
        pillCls: dark ? "bg-amber-500/20 text-amber-300" : "bg-amber-500/15 text-amber-700",
      };
    case "B-Team":
      return {
        bg: dark ? "rgba(56, 189, 248, 0.18)" : "rgba(2, 132, 199, 0.14)",
        text: dark ? "#7dd3fc" : "#0369a1",
        pillCls: dark ? "bg-sky-500/20 text-sky-300" : "bg-sky-500/15 text-sky-700",
      };
  }
}

/** Monotone cubic Hermite spline path so curve stays silky smooth without overshooting [0..100] */
export function buildMonotonePath(pts: Array<{ x: number; y: number }>): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  if (pts.length === 2) {
    return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} L ${pts[1].x.toFixed(1)} ${pts[1].y.toFixed(1)}`;
  }

  const n = pts.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = [];

  for (let i = 0; i < n - 1; i++) {
    const dxi = Math.max(1e-3, pts[i + 1].x - pts[i].x);
    const dyi = pts[i + 1].y - pts[i].y;
    dx.push(dxi);
    dy.push(dyi);
    m.push(dyi / dxi);
  }

  const tangents = new Array<number>(n).fill(0);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      tangents[i] = (m[i - 1] + m[i]) * 0.5;
    }
  }

  // Fritsch-Carlson overshoot clamping
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(m[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m[i];
      const b = tangents[i + 1] / m[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const s = 3 / h;
        tangents[i] = s * a * m[i];
        tangents[i + 1] = s * b * m[i];
      }
    }
  }

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const step = dx[i] / 3;
    const c1x = pts[i].x + step;
    const c1y = pts[i].y + tangents[i] * step;
    const c2x = pts[i + 1].x - step;
    const c2y = pts[i + 1].y - tangents[i + 1] * step;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${pts[i + 1].x.toFixed(1)} ${pts[i + 1].y.toFixed(1)}`;
  }
  return d;
}

const VB_H = 330;
const PAD = { left: 44, right: 20, top: 44, bottom: 88 };
const PLOT_H = VB_H - PAD.top - PAD.bottom; // 198
const Y_TICKS = [0, 25, 50, 75, 100] as const;

function pctToY(pct: number): number {
  return PAD.top + ((100 - clamp(pct, 0, 100)) / 100) * PLOT_H;
}

export const FixtureCongestionChart: React.FC<FixtureCongestionChartProps> = React.memo(({
  matches,
  dark,
  selectedMatchId,
  onSelectMatch,
  onLoadSimulatedPack,
}) => {
  const uid = useId().replace(/:/g, "");
  const [horizon, setHorizon] = useState<HorizonCount>(12);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const visibleMatches = useMemo(() => {
    const cap = Math.min(horizon, 16);
    return matches.slice(0, cap);
  }, [matches, horizon]);

  const vbW = useMemo(() => {
    return Math.max(760, PAD.left + PAD.right + visibleMatches.length * 60);
  }, [visibleMatches.length]);

  const plotW = vbW - PAD.left - PAD.right;

  const { points, peakFatigue, congestedCount, hardCount, barWidth } = useMemo(() => {
    const n = visibleMatches.length;
    if (n === 0) {
      return {
        points: [] as ChartPoint[],
        peakFatigue: 0,
        congestedCount: 0,
        hardCount: 0,
        barWidth: 28,
      };
    }

    const slotW = plotW / n;
    const computedBarW = clamp(Math.round(slotW * 0.44), 16, 34);

    // Cumulative fatigue risk model across tight turnarounds vs longer recovery gaps
    const firstPreCond = visibleMatches[0].avgPreCondition || 92;
    let carriedLoad = clamp(100 - firstPreCond + 14, 14, 52);

    const list: ChartPoint[] = [];
    let maxFatigue = 0;
    let shortRestCnt = 0;
    let hardCnt = 0;

    for (let i = 0; i < n; i++) {
      const m = visibleMatches[i];
      const fx = m.fixture;
      const diffPct = clamp(Math.round(fx.difficultyScore * 20), 12, 100);
      const threat: ThreatTier =
        diffPct >= 75 || fx.computedDifficulty >= 4 || fx.isHighStakesKnockout
          ? "hard"
          : diffPct >= 48
          ? "medium"
          : "favorable";

      if (threat === "hard") hardCnt++;

      const daysRest = fx.daysRestFromPrev;
      const isCongestedRest = daysRest >= 0 && daysRest <= 3 && i > 0;
      const badgeCongested = daysRest >= 0 && daysRest <= 3;
      if (isCongestedRest) shortRestCnt++;

      if (i > 0) {
        const restGap = daysRest >= 0 ? daysRest : 5;
        const recovery = restGap * 5.6;
        const turnaroundStress = restGap <= 2 ? 9 : restGap === 3 ? 4 : 0;
        carriedLoad = clamp(carriedLoad - recovery + turnaroundStress, 10, 92);
      } else if (daysRest >= 0 && daysRest <= 3) {
        carriedLoad = clamp(carriedLoad + 6, 14, 70);
      }

      const tierFactor =
        m.activeTier === "A-Team" ? 1.0 : m.activeTier === "Hybrid" ? 0.65 : 0.34;
      const matchDemand =
        (13 + fx.difficultyScore * 3.4 + (fx.isHome ? 0 : 3.2)) * tierFactor;

      const preCond = m.avgPreCondition > 0 ? m.avgPreCondition : clamp(100 - Math.round(carriedLoad), 45, 98);
      const simDeficit = 100 - preCond;
      const rawFatigue = carriedLoad + matchDemand * 0.78;
      const fatigueRisk = clamp(Math.round(rawFatigue * 0.76 + (simDeficit + 18) * 0.24), 12, 97);

      carriedLoad = clamp(carriedLoad + matchDemand * 0.96, 12, 96);
      if (fatigueRisk > maxFatigue) maxFatigue = fatigueRisk;

      const cx = PAD.left + slotW * (i + 0.5);
      const barY = pctToY(diffPct);
      const barH = Math.max(4, PAD.top + PLOT_H - barY);
      const curveY = pctToY(fatigueRisk);

      list.push({
        index: i,
        match: m,
        abbr: abbreviateOpponent(fx.opponentName),
        dateShort: formatDayMonth(fx.date),
        difficultyPct: diffPct,
        threat,
        barColor: getThreatColor(threat),
        daysRest,
        isCongestedRest: badgeCongested,
        fatigueRisk,
        readinessPct: preCond,
        tierShort: getTierShortLabel(m.activeTier),
        cx,
        barY,
        barH,
        curveY,
      });
    }

    return {
      points: list,
      peakFatigue: maxFatigue,
      congestedCount: shortRestCnt,
      hardCount: hardCnt,
      barWidth: computedBarW,
    };
  }, [visibleMatches, plotW]);

  const curvePath = useMemo(
    () => buildMonotonePath(points.map((p) => ({ x: p.cx, y: p.curveY }))),
    [points]
  );

  const areaPath = useMemo(() => {
    if (points.length < 2 || !curvePath) return "";
    const baseY = PAD.top + PLOT_H;
    const first = points[0];
    const last = points[points.length - 1];
    return `${curvePath} L ${last.cx.toFixed(1)} ${baseY.toFixed(1)} L ${first.cx.toFixed(1)} ${baseY.toFixed(1)} Z`;
  }, [points, curvePath]);

  const hoveredPoint = hoveredIdx !== null ? points[hoveredIdx] ?? null : null;

  const tooltipAnchor = useMemo(() => {
    if (!hoveredPoint) return null;
    const xPct = (hoveredPoint.cx / vbW) * 100;
    const yPct = (Math.min(hoveredPoint.barY, hoveredPoint.curveY) / VB_H) * 100;
    return {
      xPct,
      yPct: clamp(yPct, 14, 62),
      flipLeft: xPct > 56,
    };
  }, [hoveredPoint, vbW]);

  const slotW = points.length > 0 ? plotW / points.length : 60;
  const clipPlotId = `fcc-plot-${uid}`;
  const curveAreaId = `fcc-area-${uid}`;
  const hardGradId = `fcc-bar-hard-${uid}`;
  const medGradId = `fcc-bar-med-${uid}`;
  const favGradId = `fcc-bar-fav-${uid}`;

  const getBarGradId = (t: ThreatTier) =>
    t === "hard" ? hardGradId : t === "medium" ? medGradId : favGradId;

  const curveStroke = dark ? "#38bdf8" : "#0284c7";
  const dangerLineY = pctToY(70);

  return (
    <section className="surface-card rounded-2xl p-5 flex flex-col gap-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="h-9 w-9 shrink-0 rounded-xl bg-accent-soft flex items-center justify-center text-accent">
            <Activity className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold ink-primary tracking-tight">
                Sóng Mật độ &amp; Độ khó Lịch thi đấu
              </h2>
              {points.length > 0 && (
                <span className="rounded-full surface-well px-2 py-0.5 text-[10px] font-bold tabular-nums ink-secondary">
                  {points.length} trận kế tiếp
                </span>
              )}
            </div>
            <p className="text-xs ink-secondary mt-0.5">
              Kết hợp độ khó đối thủ (cột), khoảng nghỉ giữa trận (nhãn trên) và đường cong rủi ro mệt mỏi tích lũy theo xoay tua.
            </p>
          </div>
        </div>

        {/* Right Controls: Quick Pulse Badges + Horizon Selector */}
        <div className="flex flex-wrap items-center gap-2">
          {points.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold ${
                  peakFatigue >= 70
                    ? dark
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-rose-500/14 text-rose-700"
                    : peakFatigue >= 50
                    ? dark
                      ? "bg-amber-500/18 text-amber-300"
                      : "bg-amber-500/14 text-amber-700"
                    : dark
                    ? "bg-emerald-500/18 text-emerald-300"
                    : "bg-emerald-500/14 text-emerald-700"
                }`}
              >
                <Flame className="h-3 w-3" />
                Đỉnh mệt mỏi: {peakFatigue}%
              </span>
              {congestedCount > 0 && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-semibold ${
                    dark ? "bg-rose-500/18 text-rose-300" : "bg-rose-500/14 text-rose-700"
                  }`}
                >
                  <AlertTriangle className="h-3 w-3" />
                  {congestedCount} trận nghỉ ≤3n
                </span>
              )}
              {hardCount > 0 && (
                <span className="surface-well rounded-full px-2.5 py-1 font-semibold ink-secondary">
                  {hardCount} đại chiến
                </span>
              )}
            </div>
          )}

          {matches.length > 8 && (
            <div className="surface-well rounded-xl p-1 inline-flex items-center gap-1">
              {([8, 12, 16] as HorizonCount[]).map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => {
                    setHorizon(cnt);
                    setHoveredIdx(null);
                  }}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold tabular-nums transition-all cursor-pointer ${
                    horizon === cnt ? "bg-accent" : "btn-ghost"
                  }`}
                >
                  {cnt} trận
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Chart Canvas or Clean Empty State */}
      {points.length === 0 ? (
        <div className="surface-well rounded-2xl p-7 flex flex-col items-center justify-center text-center gap-2.5">
          <div className="h-10 w-10 rounded-2xl surface-elevated flex items-center justify-center text-accent">
            <CalendarClock className="h-5 w-5" />
          </div>
          <div className="text-sm font-bold ink-primary">
            Chưa có dữ liệu lịch thi đấu để dựng sóng mật độ
          </div>
          <p className="text-xs ink-secondary max-w-md leading-relaxed">
            Đồng bộ lịch trực tiếp từ FM27 Bridge v6.0 hoặc nạp nhanh chuỗi trận mô phỏng để trực quan hoá mật độ nghỉ ≤3 ngày, độ khó đối thủ và rủi ro quá tải.
          </p>
          {onLoadSimulatedPack && (
            <button
              type="button"
              onClick={onLoadSimulatedPack}
              className="btn-tonal inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold cursor-pointer mt-1"
            >
              <Sparkles className="h-3.5 w-3.5 text-accent" />
              Nạp chuỗi 5 trận dày đặc mẫu
            </button>
          )}
        </div>
      ) : (
        <div
          className="relative w-full select-none"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          <div className="w-full overflow-x-auto no-scrollbar">
            <svg
              viewBox={`0 0 ${vbW} ${VB_H}`}
              className="w-full h-auto block overflow-visible"
              style={{ minWidth: points.length > 12 ? 780 : undefined }}
              role="img"
              aria-label="Biểu đồ sóng mật độ và độ khó lịch thi đấu"
            >
              <defs>
                <clipPath id={clipPlotId}>
                  <rect x={PAD.left} y={PAD.top} width={plotW} height={PLOT_H} rx={14} />
                </clipPath>

                <linearGradient id={hardGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#fb7185" stopOpacity={dark ? 0.92 : 0.88} />
                  <stop offset="100%" stopColor="#fb7185" stopOpacity={dark ? 0.28 : 0.24} />
                </linearGradient>

                <linearGradient id={medGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f4b731" stopOpacity={dark ? 0.92 : 0.88} />
                  <stop offset="100%" stopColor="#f4b731" stopOpacity={dark ? 0.28 : 0.24} />
                </linearGradient>

                <linearGradient id={favGradId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#22d36b" stopOpacity={dark ? 0.92 : 0.86} />
                  <stop offset="100%" stopColor="#22d36b" stopOpacity={dark ? 0.26 : 0.22} />
                </linearGradient>

                <linearGradient id={curveAreaId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={curveStroke} stopOpacity={dark ? 0.22 : 0.16} />
                  <stop offset="100%" stopColor={curveStroke} stopOpacity={0} />
                </linearGradient>
              </defs>

              {/* Main Plot Well Backdrop */}
              <rect
                x={PAD.left}
                y={PAD.top}
                width={plotW}
                height={PLOT_H}
                rx={14}
                fill="var(--bg-well)"
              />

              {/* Clipped Plot Internals */}
              <g clipPath={`url(#${clipPlotId})`}>
                {/* Subtle Congestion Column Washes */}
                {points.map((pt) => {
                  const isSelected = selectedMatchId === pt.match.fixture.id;
                  const isHovered = hoveredIdx === pt.index;
                  const colX = pt.cx - slotW / 2;

                  return (
                    <g key={`col-bg-${pt.match.fixture.id}`}>
                      {pt.match.fixture.inCongestionWindow && (
                        <rect
                          x={colX}
                          y={PAD.top}
                          width={slotW}
                          height={PLOT_H}
                          fill="#fb7185"
                          fillOpacity={dark ? 0.055 : 0.048}
                        />
                      )}
                      {(isHovered || isSelected) && (
                        <rect
                          x={colX + 2}
                          y={PAD.top}
                          width={Math.max(4, slotW - 4)}
                          height={PLOT_H}
                          rx={8}
                          fill="var(--bg-elevated)"
                          fillOpacity={isHovered ? (dark ? 0.72 : 0.8) : dark ? 0.44 : 0.55}
                        />
                      )}
                    </g>
                  );
                })}

                {/* Horizontal Scale Gridlines */}
                {Y_TICKS.map((t) => {
                  const gy = pctToY(t);
                  return (
                    <line
                      key={`ygrid-${t}`}
                      x1={PAD.left}
                      y1={gy}
                      x2={PAD.left + plotW}
                      y2={gy}
                      stroke="var(--ink-muted)"
                      strokeOpacity={t === 0 ? 0 : dark ? 0.14 : 0.16}
                      strokeWidth={1}
                    />
                  );
                })}

                {/* 70% Fatigue Overload Threshold Reference Line */}
                <line
                  x1={PAD.left}
                  y1={dangerLineY}
                  x2={PAD.left + plotW}
                  y2={dangerLineY}
                  stroke="#fb7185"
                  strokeOpacity={dark ? 0.36 : 0.38}
                  strokeWidth={1.1}
                  strokeDasharray="4 4"
                />

                {/* Difficulty Bars */}
                {points.map((pt) => {
                  const isHovered = hoveredIdx === pt.index;
                  const isDimmed = hoveredIdx !== null && !isHovered;
                  const bw = isHovered ? barWidth + 2 : barWidth;
                  const defaultScoreY = Math.min(PAD.top + PLOT_H - 8, pt.barY + 14);
                  let scoreY = defaultScoreY;
                  let scoreOutsideBar = false;
                  if (Math.abs(pt.curveY - defaultScoreY) < 15) {
                    const belowNodeY = pt.curveY + 18;
                    if (belowNodeY <= PAD.top + PLOT_H - 8) {
                      scoreY = belowNodeY;
                    } else if (pt.barY - 6 >= PAD.top + 10 && Math.abs(pt.curveY - (pt.barY - 6)) >= 12) {
                      scoreY = pt.barY - 6;
                      scoreOutsideBar = true;
                    }
                  }
                  return (
                    <g key={`bar-${pt.match.fixture.id}`}>
                      <rect
                        x={pt.cx - bw / 2}
                        y={pt.barY}
                        width={bw}
                        height={pt.barH + 6}
                        rx={7}
                        fill={`url(#${getBarGradId(pt.threat)})`}
                        fillOpacity={isDimmed ? 0.45 : 1}
                        style={{ transition: "all 0.16s cubic-bezier(0.22, 1, 0.36, 1)" }}
                      />
                      {/* Subtle Bar Score Number (auto-dodging fatigue curve nodes) */}
                      {pt.barH >= 24 && (
                        <text
                          x={pt.cx}
                          y={scoreY}
                          textAnchor="middle"
                          fontSize={9}
                          fontWeight={800}
                          fill={
                            scoreOutsideBar
                              ? "var(--ink-primary)"
                              : dark
                              ? "#ffffff"
                              : "#141720"
                          }
                          fillOpacity={isDimmed ? 0.35 : 0.92}
                          style={{ fontVariantNumeric: "tabular-nums" }}
                          pointerEvents="none"
                        >
                          {pt.difficultyPct}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Smooth Fatigue Risk Area Fill */}
                {areaPath && (
                  <path
                    d={areaPath}
                    fill={`url(#${curveAreaId})`}
                    pointerEvents="none"
                  />
                )}

                {/* Smooth Overlaid Fatigue Risk Polyline/Curve */}
                {curvePath && (
                  <path
                    d={curvePath}
                    fill="none"
                    stroke={curveStroke}
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    pointerEvents="none"
                  />
                )}

                {/* Fatigue Risk Data Nodes */}
                {points.map((pt) => {
                  const isHovered = hoveredIdx === pt.index;
                  const nodeColor =
                    pt.fatigueRisk >= 70
                      ? "#fb7185"
                      : pt.fatigueRisk >= 52
                      ? "#f4b731"
                      : curveStroke;

                  return (
                    <g key={`node-${pt.match.fixture.id}`} pointerEvents="none">
                      {(isHovered || pt.fatigueRisk >= 70) && (
                        <circle
                          cx={pt.cx}
                          cy={pt.curveY}
                          r={isHovered ? 9.5 : 7.5}
                          fill={nodeColor}
                          fillOpacity={isHovered ? 0.24 : 0.16}
                        />
                      )}
                      <circle
                        cx={pt.cx}
                        cy={pt.curveY}
                        r={isHovered ? 5.2 : 4}
                        fill={nodeColor}
                        stroke="var(--bg-card)"
                        strokeWidth={1.8}
                      />
                    </g>
                  );
                })}

                {/* Crisp Tonal Pill Badge for 70% Overload Threshold (always legible over tall bars) */}
                <g pointerEvents="none">
                  <rect
                    x={PAD.left + plotW - 108}
                    y={dangerLineY - 17}
                    width={102}
                    height={14}
                    rx={5}
                    fill="var(--bg-card)"
                    fillOpacity={dark ? 0.9 : 0.94}
                  />
                  <text
                    x={PAD.left + plotW - 57}
                    y={dangerLineY - 7}
                    textAnchor="middle"
                    fontSize={8.2}
                    fontWeight={700}
                    fill={dark ? "#fda4af" : "#be123c"}
                  >
                    Ngưỡng quá tải 70%
                  </text>
                </g>
              </g>

              {/* Left Y-Axis Scale Ticks */}
              {Y_TICKS.map((t) => (
                <text
                  key={`ytick-${t}`}
                  x={PAD.left - 8}
                  y={pctToY(t) + 3.5}
                  textAnchor="end"
                  fontSize={9.5}
                  fontWeight={600}
                  fill="var(--ink-muted)"
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {t}
                </text>
              ))}

              {/* Top Rest-Day Pill Badges + Bottom Chronological Slot Labels + Rotation Pills */}
              {points.map((pt) => {
                const isHovered = hoveredIdx === pt.index;
                const isSelected = selectedMatchId === pt.match.fixture.id;
                const fx = pt.match.fixture;
                const restText = pt.daysRest >= 0 ? `${pt.daysRest}n` : "Kế";
                const restBg =
                  pt.daysRest < 0
                    ? "var(--bg-elevated)"
                    : pt.daysRest <= 3
                    ? dark
                      ? "rgba(251, 113, 133, 0.22)"
                      : "rgba(244, 63, 94, 0.15)"
                    : pt.daysRest === 4
                    ? dark
                      ? "rgba(244, 183, 49, 0.2)"
                      : "rgba(217, 119, 6, 0.14)"
                    : dark
                    ? "rgba(34, 211, 107, 0.16)"
                    : "rgba(16, 185, 129, 0.14)";
                const restFg =
                  pt.daysRest < 0
                    ? "var(--ink-secondary)"
                    : pt.daysRest <= 3
                    ? dark
                      ? "#fda4af"
                      : "#be123c"
                    : pt.daysRest === 4
                    ? dark
                      ? "#fcd34d"
                      : "#b45309"
                    : dark
                    ? "#6ee7b7"
                    : "#047857";

                const tierCol = getTierColors(pt.match.activeTier, dark);
                const venueBg = fx.isHome
                  ? dark
                    ? "rgba(34, 211, 107, 0.18)"
                    : "rgba(16, 185, 129, 0.14)"
                  : dark
                  ? "rgba(56, 189, 248, 0.18)"
                  : "rgba(2, 132, 199, 0.14)";
                const venueFg = fx.isHome
                  ? dark
                    ? "#6ee7b7"
                    : "#047857"
                  : dark
                  ? "#7dd3fc"
                  : "#0369a1";

                const restPillW = pt.daysRest >= 10 ? 34 : 30;
                const rotPillW = 42;

                return (
                  <g key={`meta-${fx.id}`}>
                    {/* Top Rest-Day Pill */}
                    <g transform={`translate(${pt.cx}, 21)`} pointerEvents="none">
                      <rect
                        x={-restPillW / 2}
                        y={-10}
                        width={restPillW}
                        height={19}
                        rx={9.5}
                        fill={restBg}
                      />
                      <text
                        textAnchor="middle"
                        y={3.2}
                        fontSize={9.5}
                        fontWeight={800}
                        fill={restFg}
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {restText}
                      </text>
                    </g>

                    {/* Tiny connector tick from rest pill to plot ceiling */}
                    <line
                      x1={pt.cx}
                      y1={32}
                      x2={pt.cx}
                      y2={41}
                      stroke={pt.isCongestedRest ? "#fb7185" : "var(--ink-muted)"}
                      strokeOpacity={pt.isCongestedRest ? 0.5 : 0.25}
                      strokeWidth={1.1}
                      pointerEvents="none"
                    />

                    {/* X-Axis Line 1: Opponent Short Abbr */}
                    <text
                      x={pt.cx}
                      y={PAD.top + PLOT_H + 20}
                      textAnchor="middle"
                      fontSize={10.5}
                      fontWeight={isHovered || isSelected ? 800 : 700}
                      fill={isHovered || isSelected ? "var(--accent-ink)" : "var(--ink-primary)"}
                      pointerEvents="none"
                    >
                      {pt.abbr}
                    </text>

                    {/* X-Axis Line 2: Date dd/MM + H/A Tag */}
                    <g transform={`translate(${pt.cx}, ${PAD.top + PLOT_H + 37})`} pointerEvents="none">
                      <text
                        x={-7}
                        y={3}
                        textAnchor="end"
                        fontSize={9}
                        fontWeight={600}
                        fill="var(--ink-muted)"
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {pt.dateShort}
                      </text>
                      <rect
                        x={-3}
                        y={-7}
                        width={16}
                        height={13}
                        rx={4.5}
                        fill={venueBg}
                      />
                      <text
                        x={5}
                        y={2.8}
                        textAnchor="middle"
                        fontSize={8.2}
                        fontWeight={800}
                        fill={venueFg}
                      >
                        {fx.isHome ? "H" : "A"}
                      </text>
                    </g>

                    {/* X-Axis Line 3: Rotation Recommendation Pill (Đội A / Mix / Đội B) */}
                    <g transform={`translate(${pt.cx}, ${PAD.top + PLOT_H + 62})`} pointerEvents="none">
                      <rect
                        x={-rotPillW / 2}
                        y={-10}
                        width={rotPillW}
                        height={19}
                        rx={7}
                        fill={tierCol.bg}
                      />
                      <text
                        textAnchor="middle"
                        y={3.2}
                        fontSize={9}
                        fontWeight={700}
                        fill={tierCol.text}
                      >
                        {pt.tierShort}
                      </text>
                      {pt.match.isOverridden && (
                        <circle cx={rotPillW / 2 - 4} cy={-6} r={2.3} fill="var(--accent)" />
                      )}
                    </g>

                    {/* Full-Column Interactive Hit Area */}
                    <rect
                      x={pt.cx - slotW / 2}
                      y={8}
                      width={slotW}
                      height={VB_H - 16}
                      fill="transparent"
                      className={onSelectMatch ? "cursor-pointer" : "cursor-default"}
                      tabIndex={0}
                      role="button"
                      aria-label={`${fx.opponentName}, ${pt.dateShort}, Độ khó ${pt.difficultyPct}/100, Mệt mỏi ${pt.fatigueRisk}%, ${pt.tierShort}`}
                      onMouseEnter={() => setHoveredIdx(pt.index)}
                      onFocus={() => setHoveredIdx(pt.index)}
                      onBlur={() => setHoveredIdx((prev) => (prev === pt.index ? null : prev))}
                      onClick={() => onSelectMatch?.(fx.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onSelectMatch?.(fx.id);
                        }
                      }}
                      style={{ outline: "none" }}
                    />
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Floating Match Details Tooltip */}
          {hoveredPoint && tooltipAnchor && (
            <div
              className="pointer-events-none absolute z-30 w-[280px] surface-modal rounded-2xl p-3.5 flex flex-col gap-2.5"
              style={{
                left: `${tooltipAnchor.xPct}%`,
                top: `${tooltipAnchor.yPct}%`,
                transform: `translate(${tooltipAnchor.flipLeft ? "calc(-100% - 14px)" : "14px"}, -10%)`,
              }}
            >
              {/* Opponent + Venue */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold ink-primary truncate">
                    {hoveredPoint.match.fixture.opponentName}
                  </div>
                  <div className="text-[10px] ink-secondary truncate mt-0.5">
                    {hoveredPoint.match.fixture.competition}
                    {hoveredPoint.match.fixture.stage
                      ? ` • ${hoveredPoint.match.fixture.stage}`
                      : ""}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[9.5px] font-bold shrink-0 ${
                    hoveredPoint.match.fixture.isHome
                      ? dark
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-emerald-500/15 text-emerald-700"
                      : dark
                      ? "bg-sky-500/20 text-sky-300"
                      : "bg-sky-500/15 text-sky-700"
                  }`}
                >
                  {hoveredPoint.match.fixture.isHome ? (
                    <Home className="h-2.5 w-2.5" />
                  ) : (
                    <Plane className="h-2.5 w-2.5" />
                  )}
                  {hoveredPoint.match.fixture.isHome ? "Sân nhà" : "Sân khách"}
                </span>
              </div>

              {/* Date + Rest Days */}
              <div className="flex items-center justify-between gap-2 text-[10.5px] tabular-nums">
                <span className="ink-muted">
                  {formatFixtureDateShort(hoveredPoint.match.fixture.date)} ({formatFixtureDateFull(hoveredPoint.match.fixture.date)})
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    hoveredPoint.daysRest >= 0 && hoveredPoint.daysRest <= 3
                      ? dark
                        ? "bg-rose-500/22 text-rose-300"
                        : "bg-rose-500/15 text-rose-700"
                      : "surface-elevated ink-secondary"
                  }`}
                >
                  {hoveredPoint.daysRest >= 0
                    ? `Nghỉ ${hoveredPoint.daysRest} ngày${hoveredPoint.daysRest <= 3 ? "!" : ""}`
                    : "Trận mở đầu"}
                </span>
              </div>

              {/* Core Metrics Grid */}
              <div className="grid grid-cols-3 gap-1.5 surface-well rounded-xl p-2 text-center tabular-nums">
                <div className="flex flex-col gap-0.5">
                  <span className="text-[9px] ink-muted">Độ khó</span>
                  <span
                    className="text-xs font-extrabold"
                    style={{ color: hoveredPoint.barColor }}
                  >
                    {hoveredPoint.difficultyPct}/100
                  </span>
                  <span className="text-[9px] ink-muted">
                    {getThreatLabel(hoveredPoint.threat)}
                  </span>
                </div>

                <div className="flex flex-col gap-0.5">
                  <span className="text-[9px] ink-muted">Mệt mỏi</span>
                  <span
                    className="text-xs font-extrabold"
                    style={{
                      color:
                        hoveredPoint.fatigueRisk >= 70
                          ? "#fb7185"
                          : hoveredPoint.fatigueRisk >= 52
                          ? "#f4b731"
                          : curveStroke,
                    }}
                  >
                    {hoveredPoint.fatigueRisk}%
                  </span>
                  <span className="text-[9px] ink-muted">
                    {hoveredPoint.fatigueRisk >= 70 ? "Quá tải" : hoveredPoint.fatigueRisk >= 52 ? "Tích lũy" : "Ổn định"}
                  </span>
                </div>

                <div className="flex flex-col gap-0.5">
                  <span className="text-[9px] ink-muted">Thể lực ĐH</span>
                  <span className="text-xs font-extrabold ink-primary">
                    {hoveredPoint.readinessPct}%
                  </span>
                  <span className="text-[9px] ink-muted">
                    CA TB {hoveredPoint.match.avgStarterCa || "—"}
                  </span>
                </div>
              </div>

              {/* Rotation Recommendation */}
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-semibold ink-muted">Khuyến nghị xoay tua</span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      getTierColors(hoveredPoint.match.activeTier, dark).pillCls
                    }`}
                  >
                    {hoveredPoint.match.tierLabel}
                  </span>
                </div>
                <p className="text-[10.5px] ink-secondary leading-snug">
                  {hoveredPoint.match.reason}
                </p>
              </div>

              {onSelectMatch && (
                <div className="text-[9.5px] ink-muted text-center">
                  Nhấn vào cột trận đấu để xem đội hình dự kiến bên dưới
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Detailed Legend Footer */}
      {points.length > 0 && (
        <div className="surface-well rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3 text-[11px]">
          <div className="flex flex-wrap items-center gap-3.5">
            <span className="inline-flex items-center gap-1.5 ink-secondary">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#fb7185]" />
              <span>Khó (≥75)</span>
            </span>
            <span className="inline-flex items-center gap-1.5 ink-secondary">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#f4b731]" />
              <span>Trung bình</span>
            </span>
            <span className="inline-flex items-center gap-1.5 ink-secondary">
              <span className="h-2.5 w-2.5 rounded-sm bg-[#22d36b]" />
              <span>Thuận lợi</span>
            </span>
            <span className="inline-flex items-center gap-1.5 ink-secondary">
              <span
                className="inline-block h-0.5 w-4 rounded-full"
                style={{ backgroundColor: curveStroke }}
              />
              <span>
                <strong className="ink-primary">Đường rủi ro mệt mỏi</strong> (tăng khi lịch dày ≤3n, hồi phục khi nghỉ dài)
              </span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[10.5px] ink-muted">
            <span
              className={`rounded-full px-2 py-0.5 font-bold ${
                dark ? "bg-rose-500/20 text-rose-300" : "bg-rose-500/14 text-rose-700"
              }`}
            >
              ≤3n = Cảnh báo dồn lịch
            </span>
          </div>
        </div>
      )}
    </section>
  );
});

FixtureCongestionChart.displayName = "FixtureCongestionChart";

export default FixtureCongestionChart;
