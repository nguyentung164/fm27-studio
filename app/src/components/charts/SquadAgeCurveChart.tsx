import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, Sparkles, TrendingUp, Users } from "lucide-react";
import type { SquadPlayer } from "../../types";
import {
  effectivePotential,
  formatPotentialBadge,
  formatWeeklyWage,
} from "../../utils/fieldMeta";
import { normalizeSearch } from "../../utils/text";

export interface SquadAgeCurveChartProps {
  players: SquadPlayer[];
  dark: boolean;
  onSelectPlayer?: (player: SquadPlayer) => void;
  currencySymbol?: string;
  compact?: boolean;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  title?: string;
  subtitle?: string;
}

type PositionFilter = "all" | "gk" | "def" | "mid" | "fwd";
type PositionGroup = "gk" | "def" | "mid" | "fwd";

interface PlottedPlayer {
  player: SquadPlayer;
  age: number;
  plotAge: number;
  ca: number;
  effPa: number;
  headroom: number;
  group: PositionGroup;
  color: string;
}

const POSITION_COLORS: Readonly<Record<PositionGroup, string>> = {
  gk: "#f59e0b",
  def: "#38bdf8",
  mid: "#22d36b",
  fwd: "#fb7185",
};

const POSITION_PILLS: ReadonlyArray<{
  id: PositionFilter;
  label: string;
  dotColor?: string;
}> = [
  { id: "all", label: "Tất cả" },
  { id: "gk", label: "TM", dotColor: POSITION_COLORS.gk },
  { id: "def", label: "Hậu vệ", dotColor: POSITION_COLORS.def },
  { id: "mid", label: "Tiền vệ", dotColor: POSITION_COLORS.mid },
  { id: "fwd", label: "Tiền đạo", dotColor: POSITION_COLORS.fwd },
];

const PEAK_AGE_MIN = 24;
const PEAK_AGE_MAX = 29;

export function classifyPositionGroup(
  p: Pick<SquadPlayer, "isGoalkeeper" | "position">
): PositionGroup {
  if (p.isGoalkeeper) return "gk";
  const norm = normalizeSearch(p.position || "");
  if (!norm) return "mid";
  const primary = norm.split(/[,/]/)[0]?.trim() || norm;

  if (
    /^(gk|tm|goalkeeper|thu mon)\b/.test(primary) ||
    /\b(gk|tm|goalkeeper|thu mon)\b/.test(norm)
  ) {
    return "gk";
  }
  const startsAsDefender =
    /^(d|dc|dl|dr|sw|def|defender|hau ve|trung ve)\b/.test(primary);
  if (startsAsDefender) {
    return "def";
  }
  // FM orders multi-positions back-to-front (e.g. "AM (RL), ST (C)" -> forward)
  if (
    /^(st|sc|cf|fc|fw|s|f|striker|forward|tien dao)\b/.test(primary) ||
    /\b(st|sc|cf|fc|fw|striker|forward|tien dao)\b/.test(norm)
  ) {
    return "fwd";
  }
  // Attacking wing-backs who also play AM (e.g. "WB/M (R), AM (RC)") belong with midfielders
  if (/^(wb|wbl|wbr)\b/.test(primary)) {
    return /\b(am|amc|aml|amr)\b/.test(norm) ? "mid" : "def";
  }
  if (/^(dm|m|mc|ml|mr|am|amc|aml|amr|mid|midfielder|tien ve)\b/.test(primary)) {
    return "mid";
  }
  if (/\b(wb|def|hau ve|trung ve)\b/.test(norm)) return "def";
  return "mid";
}

function getGroupBadgeCls(group: PositionGroup, dark: boolean): string {
  switch (group) {
    case "gk":
      return dark
        ? "bg-amber-400/18 text-amber-300"
        : "bg-amber-500/15 text-amber-700";
    case "def":
      return dark
        ? "bg-sky-400/18 text-sky-300"
        : "bg-sky-500/15 text-sky-700";
    case "mid":
      return dark
        ? "bg-emerald-400/18 text-emerald-300"
        : "bg-emerald-500/15 text-emerald-700";
    case "fwd":
      return dark
        ? "bg-rose-400/18 text-rose-300"
        : "bg-rose-500/15 text-rose-700";
  }
}

function getAgeStageBadge(age: number, dark: boolean): { label: string; cls: string } {
  if (age <= 23) {
    return {
      label: "Tiềm năng trẻ",
      cls: dark ? "bg-sky-400/16 text-sky-300" : "bg-sky-500/14 text-sky-700",
    };
  }
  if (age >= PEAK_AGE_MIN && age <= PEAK_AGE_MAX) {
    return {
      label: "Vùng đỉnh cao",
      cls: dark
        ? "bg-emerald-400/16 text-emerald-300"
        : "bg-emerald-500/14 text-emerald-700",
    };
  }
  return {
    label: "Kinh nghiệm",
    cls: dark ? "bg-amber-400/16 text-amber-300" : "bg-amber-500/14 text-amber-700",
  };
}

interface TooltipState {
  item: PlottedPlayer;
  left: number;
  top?: number;
  bottom?: number;
  accent?: string;
}

export const SquadAgeCurveChart: React.FC<SquadAgeCurveChartProps> = React.memo(({
  players,
  dark,
  onSelectPlayer,
  currencySymbol = "£",
  compact = false,
  collapsible = false,
  defaultCollapsed = false,
  title = "Đường cong Độ tuổi & Đỉnh cao Đội hình",
  subtitle,
}) => {
  const uid = useId().replace(/:/g, "");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [posFilter, setPosFilter] = useState<PositionFilter>("all");
  const [showPaHeadroom, setShowPaHeadroom] = useState(false);
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<TooltipState | null>(null);

  // Extract valid squad entries with Age & CA
  const validPlayers = useMemo<PlottedPlayer[]>(() => {
    const raw: Array<{
      player: SquadPlayer;
      age: number;
      ca: number;
      effPa: number;
      headroom: number;
      group: PositionGroup;
    }> = [];

    for (const p of players) {
      if (
        typeof p.age !== "number" ||
        !Number.isFinite(p.age) ||
        p.age <= 0 ||
        typeof p.ca !== "number" ||
        !Number.isFinite(p.ca) ||
        p.ca <= 0
      ) {
        continue;
      }
      const effPa = Math.max(p.ca, effectivePotential(p.pa));
      const headroom = Math.max(0, effPa - p.ca);
      raw.push({
        player: p,
        age: Math.round(p.age),
        ca: Math.max(1, Math.min(200, Math.round(p.ca))),
        effPa: Math.max(1, Math.min(200, Math.round(effPa))),
        headroom,
        group: classifyPositionGroup(p),
      });
    }

    // Deterministic gentle horizontal jitter ONLY when multiple dots overlap on same age & near-identical CA
    const clusters = new Map<string, number[]>();
    raw.forEach((item, idx) => {
      const caBucket = Math.round(item.ca / 3);
      const key = `${item.age}:${caBucket}`;
      const arr = clusters.get(key);
      if (arr) arr.push(idx);
      else clusters.set(key, [idx]);
    });

    const jitterOffset = new Float64Array(raw.length);
    clusters.forEach((indices) => {
      if (indices.length <= 1) return;
      indices.sort((a, b) => raw[a].player.uid - raw[b].player.uid);
      const span = Math.min(0.46, (indices.length - 1) * 0.17);
      const step = indices.length > 1 ? span / (indices.length - 1) : 0;
      indices.forEach((idx, pos) => {
        jitterOffset[idx] = -span / 2 + pos * step;
      });
    });

    return raw.map((item, idx) => ({
      ...item,
      plotAge: item.age + jitterOffset[idx],
      color: POSITION_COLORS[item.group],
    }));
  }, [players]);

  const groupCounts = useMemo(() => {
    const counts: Record<PositionFilter, number> = {
      all: validPlayers.length,
      gk: 0,
      def: 0,
      mid: 0,
      fwd: 0,
    };
    for (const item of validPlayers) {
      counts[item.group] += 1;
    }
    return counts;
  }, [validPlayers]);

  const filteredPlayers = useMemo(
    () =>
      posFilter === "all"
        ? validPlayers
        : validPlayers.filter((item) => item.group === posFilter),
    [validPlayers, posFilter]
  );

  // Squad KPI summary chips (computed on currently filtered scope so pills feel alive)
  const kpis = useMemo(() => {
    const src = filteredPlayers.length > 0 ? filteredPlayers : validPlayers;
    if (src.length === 0) {
      return {
        avgAge: 0,
        peakCount: 0,
        peakPct: 0,
        youngCount: 0,
        youngHighUpside: 0,
        avgCa: 0,
      };
    }
    let ageSum = 0;
    let caSum = 0;
    let peakCount = 0;
    let youngCount = 0;
    let youngHighUpside = 0;

    for (const item of src) {
      ageSum += item.age;
      caSum += item.ca;
      if (item.age >= PEAK_AGE_MIN && item.age <= PEAK_AGE_MAX) peakCount += 1;
      if (item.age <= 23) {
        youngCount += 1;
        if (item.headroom >= 10 || item.effPa >= 150) youngHighUpside += 1;
      }
    }

    return {
      avgAge: ageSum / src.length,
      peakCount,
      peakPct: Math.round((peakCount / src.length) * 100),
      youngCount,
      youngHighUpside,
      avgCa: Math.round(caSum / src.length),
    };
  }, [filteredPlayers, validPlayers]);

  // Adaptive chart axes
  const axes = useMemo(() => {
    let minAge = 16;
    let maxAge = 36;
    let minCa = 100;
    let maxAbility = 180;

    const src = validPlayers;
    if (src.length > 0) {
      const ages = src.map((d) => d.age);
      const actualMinAge = Math.min(...ages);
      const actualMaxAge = Math.max(...ages);
      minAge = Math.max(14, Math.min(16, actualMinAge - 1));
      maxAge = Math.min(44, Math.max(34, actualMaxAge + 1));
      if (maxAge < 38 && actualMaxAge >= 35) maxAge = Math.max(38, actualMaxAge + 1);

      const cas = src.map((d) => d.ca);
      const tops = src.map((d) => (showPaHeadroom ? Math.max(d.ca, d.effPa) : d.ca));
      const actualMinCa = Math.min(...cas);
      const actualMaxTop = Math.max(...tops);

      minCa = Math.max(0, Math.min(120, Math.floor((actualMinCa - 10) / 20) * 20));
      maxAbility = Math.min(
        200,
        Math.max(minCa + 60, Math.ceil((actualMaxTop + 6) / 20) * 20)
      );
      if (actualMaxTop >= 186) maxAbility = 200;
    }

    const xTicks: number[] = [];
    const xStep = maxAge - minAge > 24 ? 4 : 2;
    const firstTick = Math.ceil(minAge / 2) * 2;
    for (let a = firstTick; a <= maxAge; a += xStep) {
      xTicks.push(a);
    }

    const yTicks: number[] = [];
    const ySpan = maxAbility - minCa;
    const yStep = ySpan > 120 ? 40 : 20;
    for (let v = minCa; v <= maxAbility; v += yStep) {
      yTicks.push(v);
    }
    if (yTicks[yTicks.length - 1] !== maxAbility) {
      yTicks.push(maxAbility);
    }

    return { minAge, maxAge, minCa, maxAbility, xTicks, yTicks };
  }, [validPlayers, showPaHeadroom]);

  // Dismiss tooltip cleanly on scroll/resize
  useEffect(() => {
    if (!tooltip) return;
    const clear = () => {
      setTooltip(null);
      setHoveredKey(null);
    };
    window.addEventListener("scroll", clear, true);
    window.addEventListener("resize", clear);
    return () => {
      window.removeEventListener("scroll", clear, true);
      window.removeEventListener("resize", clear);
    };
  }, [tooltip]);

  const handleDotEnter = useCallback(
    (item: PlottedPlayer, el: SVGGElement | null) => {
      setHoveredKey(item.player.refKey);
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const tipW = 248;
      const preferredLeft = rect.left + rect.width / 2 - tipW / 2;
      const left = Math.max(12, Math.min(vw - tipW - 12, preferredLeft));
      const accent =
        containerRef.current?.closest("[data-accent]")?.getAttribute("data-accent") ||
        undefined;

      if (rect.top > 185) {
        setTooltip({ item, left, bottom: vh - rect.top + 10, accent });
      } else {
        setTooltip({ item, left, top: rect.bottom + 10, accent });
      }
    },
    []
  );

  const handleDotLeave = useCallback(() => {
    setHoveredKey(null);
    setTooltip(null);
  }, []);

  // SVG layout dimensions
  const svgW = 760;
  const svgH = compact ? 208 : 262;
  const padL = 40;
  const padR = 26;
  const padT = compact ? 22 : 26;
  const padB = compact ? 38 : 40;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const toX = (age: number): number => {
    const span = Math.max(1, axes.maxAge - axes.minAge);
    return padL + ((age - axes.minAge) / span) * plotW;
  };

  const toY = (val: number): number => {
    const span = Math.max(1, axes.maxAbility - axes.minCa);
    const clamped = Math.max(axes.minCa, Math.min(axes.maxAbility, val));
    return padT + plotH - ((clamped - axes.minCa) / span) * plotH;
  };

  const peakLeftX = Math.max(padL, toX(PEAK_AGE_MIN));
  const peakRightX = Math.min(padL + plotW, toX(PEAK_AGE_MAX));
  const peakWidth = Math.max(0, peakRightX - peakLeftX);
  const peakMidX = peakLeftX + peakWidth / 2;

  const avgCaY = kpis.avgCa > 0 ? toY(kpis.avgCa) : null;
  const hoveredItem = hoveredKey
    ? filteredPlayers.find((d) => d.player.refKey === hoveredKey) ?? null
    : null;

  // Render hovered dot last so it always sits cleanly on top
  const orderedDots = useMemo(() => {
    if (!hoveredKey) return filteredPlayers;
    return [
      ...filteredPlayers.filter((d) => d.player.refKey !== hoveredKey),
      ...filteredPlayers.filter((d) => d.player.refKey === hoveredKey),
    ];
  }, [filteredPlayers, hoveredKey]);

  const peakGradId = `peak-zone-${uid}`;
  const dotRadius = compact ? 4.8 : 5.5;

  return (
    <section
      ref={containerRef}
      className={`surface-card rounded-2xl ${
        compact ? "px-3.5 py-2.5" : "px-4 py-3"
      } space-y-2.5 min-w-0`}
    >
      {/* Header Row: Title + 3 Compact KPI Chips + Collapse Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className={`${
              compact ? "w-7.5 h-7.5 rounded-lg" : "w-8 h-8 rounded-xl"
            } bg-accent-soft text-accent flex items-center justify-center shrink-0`}
          >
            <TrendingUp className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <h2
                className={`${
                  compact ? "text-[13px]" : "text-[13.5px]"
                } font-bold tracking-[-0.015em] ink-primary truncate`}
              >
                {title}
              </h2>
              {validPlayers.length > 0 && (
                <span className="surface-well px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ink-muted shrink-0">
                  {filteredPlayers.length}/{validPlayers.length}
                </span>
              )}
            </div>
            {!compact && (
              <p className="text-[11px] ink-muted truncate mt-0.5">
                {subtitle ??
                  "Phân bố độ tuổi so với CA & trần tiềm năng PA · Bấm vào chấm cầu thủ để mở Trình chỉnh sửa"}
              </p>
            )}
          </div>
        </div>

        {/* 3 Compact KPI Summary Chips + Optional Collapse Switch */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <div
            title="Độ tuổi trung bình nhóm đang xem"
            className="surface-well rounded-lg px-2.5 py-1 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <span className="text-[10.5px] font-medium ink-muted">Tuổi TB</span>
            <span className="text-[12px] font-extrabold tabular-nums ink-primary leading-none">
              {validPlayers.length > 0 ? kpis.avgAge.toFixed(1) : "—"}
            </span>
          </div>

          <div
            title="Số cầu thủ đang ở độ tuổi đỉnh cao sự nghiệp (24–29)"
            className="surface-well rounded-lg px-2.5 py-1 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <span className="text-[10.5px] font-medium ink-muted">
              Vùng đỉnh cao (24–29)
            </span>
            <span className="text-[12px] font-extrabold tabular-nums text-accent leading-none">
              {validPlayers.length > 0 ? `${kpis.peakCount} (${kpis.peakPct}%)` : "—"}
            </span>
          </div>

          <div
            title={
              kpis.youngHighUpside > 0
                ? `${kpis.youngCount} cầu thủ ≤23 tuổi (${kpis.youngHighUpside} giàu tiềm năng)`
                : "Số cầu thủ từ 23 tuổi trở xuống"
            }
            className="surface-well rounded-lg px-2.5 py-1 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <span className="text-[10.5px] font-medium ink-muted">
              Tiềm năng trẻ (≤23)
            </span>
            <span
              className={`text-[12px] font-extrabold tabular-nums leading-none ${
                dark ? "text-sky-400" : "text-sky-600"
              }`}
            >
              {validPlayers.length > 0 ? kpis.youngCount : "—"}
            </span>
          </div>

          {collapsible && (
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-expanded={!collapsed}
              title={collapsed ? "Mở rộng biểu đồ độ tuổi" : "Thu gọn biểu đồ độ tuổi"}
              className="btn-tonal h-7 px-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <span className="hidden sm:inline">{collapsed ? "Mở rộng" : "Thu gọn"}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 ink-muted transition-transform duration-200 ${
                  collapsed ? "-rotate-90" : "rotate-0"
                }`}
              />
            </button>
          )}
        </div>
      </div>

      {/* Collapsible Body */}
      {!collapsed && (
        <div className="space-y-2 animate-enter">
          {/* Controls Strip: Position Filter Pills + Show PA Ceiling Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Lọc theo tuyến vị trí"
              className="surface-well p-0.5 rounded-lg inline-flex flex-wrap items-center gap-0.5"
            >
              {POSITION_PILLS.map((pill) => {
                const active = posFilter === pill.id;
                const count = groupCounts[pill.id];
                const disabled = pill.id !== "all" && count === 0;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => setPosFilter(pill.id)}
                    className={`h-6.5 px-2 rounded-[7px] text-[11px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-35 disabled:cursor-not-allowed ${
                      active
                        ? dark
                          ? "surface-elevated ink-primary"
                          : "surface-card ink-primary"
                        : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    {pill.dotColor && (
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: pill.dotColor }}
                      />
                    )}
                    <span>{pill.label}</span>
                    <span className="text-[10px] opacity-65 tabular-nums">{count}</span>
                  </button>
                );
              })}
            </div>

            {/* Toggleable "Hiện trần PA" Switch */}
            <button
              type="button"
              role="switch"
              aria-checked={showPaHeadroom}
              onClick={() => setShowPaHeadroom((v) => !v)}
              className={`h-7 px-2.5 rounded-lg inline-flex items-center gap-2 text-[11px] font-semibold transition cursor-pointer shrink-0 ${
                showPaHeadroom ? "bg-accent-soft text-accent" : "surface-well ink-secondary"
              }`}
              title="Bật/tắt đường nét đứt nối từ CA lên trần tiềm năng PA"
            >
              <Sparkles className="w-3 h-3 shrink-0" />
              <span>Hiện trần PA</span>
              <span
                className={`w-7 h-4 rounded-full p-0.5 inline-flex items-center transition-colors ${
                  showPaHeadroom
                    ? "bg-accent"
                    : dark
                    ? "bg-white/[0.14]"
                    : "bg-slate-900/[0.16]"
                }`}
              >
                <span
                  className={`w-3 h-3 rounded-full bg-white transition-transform duration-150 ${
                    showPaHeadroom ? "translate-x-3" : "translate-x-0"
                  }`}
                />
              </span>
            </button>
          </div>

          {/* Chart Canvas or Empty State */}
          {validPlayers.length === 0 ? (
            <div className="surface-well rounded-xl py-8 px-4 flex flex-col items-center justify-center text-center gap-1.5">
              <Users className="w-5 h-5 ink-muted opacity-70" />
              <div className="text-[12.5px] font-semibold ink-secondary">
                Chưa có dữ liệu độ tuổi &amp; CA cầu thủ
              </div>
              <p className="text-[11px] ink-muted max-w-sm">
                Khi đội hình có đầy đủ thông số tuổi và CA từ FM27, đường cong đỉnh cao độ tuổi sẽ tự động hiển thị tại đây.
              </p>
            </div>
          ) : (
            <div className="surface-well rounded-xl px-2 pt-2 pb-1.5 overflow-hidden">
              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="w-full h-auto block select-none overflow-visible"
                role="img"
                aria-label="Biểu đồ phân bố độ tuổi và năng lực CA/PA đội hình"
                onMouseLeave={handleDotLeave}
              >
                <defs>
                  <linearGradient id={peakGradId} x1="0" y1="0" x2="0" y2="1">
                    <stop
                      offset="0%"
                      stopColor="var(--accent)"
                      stopOpacity={dark ? 0.16 : 0.13}
                    />
                    <stop
                      offset="100%"
                      stopColor="var(--accent)"
                      stopOpacity={dark ? 0.03 : 0.03}
                    />
                  </linearGradient>
                </defs>

                {/* Peak Age Zone Shaded Band (24–29) */}
                {peakWidth > 0 && (
                  <g>
                    <rect
                      x={peakLeftX}
                      y={padT}
                      width={peakWidth}
                      height={plotH}
                      rx={6}
                      fill={`url(#${peakGradId})`}
                    />
                    <line
                      x1={peakLeftX}
                      y1={padT}
                      x2={peakLeftX}
                      y2={padT + plotH}
                      stroke="var(--accent)"
                      strokeOpacity={dark ? 0.3 : 0.28}
                      strokeWidth={1}
                      strokeDasharray="3 3"
                    />
                    <line
                      x1={peakRightX}
                      y1={padT}
                      x2={peakRightX}
                      y2={padT + plotH}
                      stroke="var(--accent)"
                      strokeOpacity={dark ? 0.3 : 0.28}
                      strokeWidth={1}
                      strokeDasharray="3 3"
                    />
                    {/* Peak Zone Top Pill Label */}
                    <rect
                      x={peakMidX - 48}
                      y={padT - 17}
                      width={96}
                      height={15}
                      rx={7.5}
                      fill="var(--accent)"
                      fillOpacity={dark ? 0.18 : 0.15}
                    />
                    <text
                      x={peakMidX}
                      y={padT - 6.5}
                      textAnchor="middle"
                      fontSize={9}
                      fontWeight={700}
                      fill="var(--accent-ink)"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      Đỉnh cao 24–29
                    </text>
                  </g>
                )}

                {/* Horizontal Y-Axis Gridlines + Labels */}
                {axes.yTicks.map((val) => {
                  const y = toY(val);
                  return (
                    <g key={`y-${val}`}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={padL + plotW}
                        y2={y}
                        stroke="var(--ink-muted)"
                        strokeOpacity={dark ? 0.14 : 0.16}
                        strokeWidth={0.8}
                      />
                      <text
                        x={padL - 8}
                        y={y + 3.2}
                        textAnchor="end"
                        fontSize={9.5}
                        fontWeight={600}
                        fill="var(--ink-muted)"
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {val}
                      </text>
                    </g>
                  );
                })}

                {/* Vertical X-Axis Gridlines + Labels */}
                {axes.xTicks.map((age) => {
                  const x = toX(age);
                  const inPeak = age >= PEAK_AGE_MIN && age <= PEAK_AGE_MAX;
                  return (
                    <g key={`x-${age}`}>
                      <line
                        x1={x}
                        y1={padT}
                        x2={x}
                        y2={padT + plotH}
                        stroke="var(--ink-muted)"
                        strokeOpacity={dark ? 0.08 : 0.1}
                        strokeWidth={0.75}
                      />
                      <text
                        x={x}
                        y={padT + plotH + 15}
                        textAnchor="middle"
                        fontSize={9.5}
                        fontWeight={inPeak ? 700 : 600}
                        fill={inPeak ? "var(--accent-ink)" : "var(--ink-muted)"}
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        {age}
                      </text>
                    </g>
                  );
                })}

                {/* Axis Captions */}
                <text
                  x={padL}
                  y={padT - 7}
                  textAnchor="start"
                  fontSize={9}
                  fontWeight={700}
                  fill="var(--ink-muted)"
                  letterSpacing="0.03em"
                >
                  CA / PA
                </text>
                <text
                  x={padL + plotW / 2}
                  y={svgH - 5}
                  textAnchor="middle"
                  fontSize={9}
                  fontWeight={600}
                  fill="var(--ink-muted)"
                >
                  Tuổi cầu thủ
                </text>

                {/* Squad Average CA Reference Line */}
                {avgCaY !== null && filteredPlayers.length >= 2 && (
                  <g style={{ pointerEvents: "none" }}>
                    <line
                      x1={padL}
                      y1={avgCaY}
                      x2={padL + plotW}
                      y2={avgCaY}
                      stroke="var(--ink-secondary)"
                      strokeOpacity={dark ? 0.28 : 0.25}
                      strokeWidth={1}
                      strokeDasharray="4 4"
                    />
                    <text
                      x={padL + plotW + 4}
                      y={avgCaY + 3}
                      textAnchor="start"
                      fontSize={8.5}
                      fontWeight={700}
                      fill="var(--ink-muted)"
                      style={{
                        fontFamily: "var(--font-mono)",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      TB
                    </text>
                  </g>
                )}

                {/* Active Hover Crosshair Guides */}
                {hoveredItem && (
                  <g style={{ pointerEvents: "none" }}>
                    <line
                      x1={toX(hoveredItem.plotAge)}
                      y1={padT}
                      x2={toX(hoveredItem.plotAge)}
                      y2={padT + plotH}
                      stroke={hoveredItem.color}
                      strokeOpacity={0.28}
                      strokeWidth={1}
                      strokeDasharray="2.5 2.5"
                    />
                    <line
                      x1={padL}
                      y1={toY(hoveredItem.ca)}
                      x2={padL + plotW}
                      y2={toY(hoveredItem.ca)}
                      stroke={hoveredItem.color}
                      strokeOpacity={0.28}
                      strokeWidth={1}
                      strokeDasharray="2.5 2.5"
                    />
                  </g>
                )}

                {/* PA Headroom Stems + Ceiling Rings (Rendered beneath player dots) */}
                {showPaHeadroom &&
                  orderedDots.map((item) => {
                    if (item.effPa <= item.ca + 3) return null;
                    const cx = toX(item.plotAge);
                    const yCa = toY(item.ca);
                    const yPa = toY(item.effPa);
                    const isHovered = hoveredKey === item.player.refKey;
                    const isDimmed = hoveredKey !== null && !isHovered;

                    return (
                      <g
                        key={`pa-${item.player.refKey}`}
                        style={{
                          pointerEvents: "none",
                          opacity: isDimmed ? 0.2 : 1,
                          transition: "opacity 0.16s ease",
                        }}
                      >
                        <line
                          x1={cx}
                          y1={yCa - dotRadius}
                          x2={cx}
                          y2={yPa + 3}
                          stroke={item.color}
                          strokeOpacity={isHovered ? 0.92 : dark ? 0.48 : 0.52}
                          strokeWidth={isHovered ? 1.7 : 1.15}
                          strokeDasharray="2.5 2.5"
                        />
                        <circle
                          cx={cx}
                          cy={yPa}
                          r={isHovered ? 4 : 2.9}
                          fill="var(--bg-well)"
                          stroke={item.color}
                          strokeWidth={isHovered ? 1.8 : 1.3}
                          strokeOpacity={isHovered ? 1 : dark ? 0.72 : 0.78}
                        />
                      </g>
                    );
                  })}

                {/* Interactive Player Dots */}
                {orderedDots.map((item) => {
                  const cx = toX(item.plotAge);
                  const cy = toY(item.ca);
                  const isHovered = hoveredKey === item.player.refKey;
                  const isDimmed = hoveredKey !== null && !isHovered;
                  const r = isHovered ? dotRadius + 2.4 : dotRadius;

                  return (
                    <g
                      key={item.player.refKey}
                      role={onSelectPlayer ? "button" : undefined}
                      tabIndex={onSelectPlayer ? 0 : undefined}
                      aria-label={`${item.player.name}, ${item.age} tuổi, CA ${item.ca}, PA ${item.effPa}`}
                      className={onSelectPlayer ? "cursor-pointer outline-none" : "outline-none"}
                      style={{
                        opacity: isDimmed ? 0.36 : 1,
                        transition: "opacity 0.16s ease",
                      }}
                      onMouseEnter={(e) => handleDotEnter(item, e.currentTarget)}
                      onMouseLeave={handleDotLeave}
                      onFocus={(e) => handleDotEnter(item, e.currentTarget)}
                      onBlur={handleDotLeave}
                      onClick={() => onSelectPlayer?.(item.player)}
                      onKeyDown={(e) => {
                        if (onSelectPlayer && (e.key === "Enter" || e.key === " ")) {
                          e.preventDefault();
                          onSelectPlayer(item.player);
                        }
                      }}
                    >
                      {/* Generous invisible hit area for effortless hover/click */}
                      <circle cx={cx} cy={cy} r={11} fill="transparent" />

                      {/* Soft glow halo on hover */}
                      {isHovered && (
                        <circle
                          cx={cx}
                          cy={cy}
                          r={r + 5}
                          fill={item.color}
                          fillOpacity={dark ? 0.24 : 0.2}
                        />
                      )}

                      {/* Crisp contrasting backing halo so overlapping dots stay separated */}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={r + 1.3}
                        fill="var(--bg-well)"
                      />

                      {/* Core position-colored dot */}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={r}
                        fill={item.color}
                        style={{
                          transition: "r 0.15s cubic-bezier(0.22, 1, 0.36, 1)",
                        }}
                      />

                      {/* Subtle inner highlight dot for depth */}
                      <circle
                        cx={cx - r * 0.25}
                        cy={cy - r * 0.25}
                        r={Math.max(1, r * 0.26)}
                        fill="#ffffff"
                        fillOpacity={isHovered ? 0.55 : 0.32}
                      />
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>
      )}

      {/* Floating Tonal Tooltip (Viewport-Safe Portal) */}
      {tooltip &&
        typeof document !== "undefined" &&
        createPortal(
          (() => {
            const { item } = tooltip;
            const p = item.player;
            const paBadge = formatPotentialBadge(p.pa);
            const wageText = formatWeeklyWage(p.wage, currencySymbol);
            const stage = getAgeStageBadge(item.age, dark);
            return (
              <div
                role="tooltip"
                data-accent={tooltip.accent}
                className={`${
                  dark ? "dark" : ""
                } fixed z-[150] w-[248px] max-w-[calc(100vw-24px)] surface-modal rounded-xl p-3 pointer-events-none space-y-2 animate-enter`}
                style={{
                  left: tooltip.left,
                  top: tooltip.top,
                  bottom: tooltip.bottom,
                }}
              >
                {/* Name + Position Badge */}
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[12.5px] font-bold ink-primary leading-snug truncate">
                      {p.name}
                    </div>
                    <div className="flex items-center gap-1.5 mt-0.5 text-[10.5px] tabular-nums">
                      <span className="font-semibold ink-secondary">{item.age} tuổi</span>
                      <span
                        className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold leading-none ${stage.cls}`}
                      >
                        {stage.label}
                      </span>
                    </div>
                  </div>
                  {p.position && (
                    <span
                      className={`px-1.5 py-0.5 rounded-[5px] text-[10px] font-bold leading-none shrink-0 ${getGroupBadgeCls(
                        item.group,
                        dark
                      )}`}
                    >
                      {p.position}
                    </span>
                  )}
                </div>

                {/* CA / PA / Headroom Row */}
                <div className="surface-well rounded-lg px-2.5 py-1.5 grid grid-cols-3 gap-1.5 text-center tabular-nums">
                  <div>
                    <div className="text-[9px] font-semibold uppercase tracking-wider ink-muted">
                      CA
                    </div>
                    <div className="text-[13px] font-extrabold text-accent font-mono-code leading-tight mt-0.5">
                      {item.ca}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] font-semibold uppercase tracking-wider ink-muted">
                      PA
                    </div>
                    <div
                      className={`text-[13px] font-extrabold font-mono-code leading-tight mt-0.5 ${
                        paBadge.isDynamic
                          ? dark
                            ? "text-violet-300"
                            : "text-violet-700"
                          : dark
                          ? "text-sky-400"
                          : "text-sky-600"
                      }`}
                    >
                      {paBadge.isDynamic ? p.pa : item.effPa}
                    </div>
                  </div>
                  <div>
                    <div className="text-[9px] font-semibold uppercase tracking-wider ink-muted">
                      Dư địa
                    </div>
                    <div
                      className={`text-[13px] font-extrabold font-mono-code leading-tight mt-0.5 ${
                        item.headroom > 3
                          ? dark
                            ? "text-emerald-400"
                            : "text-emerald-600"
                          : "ink-muted"
                      }`}
                    >
                      {item.headroom > 0 ? `+${item.headroom}` : "Max"}
                    </div>
                  </div>
                </div>

                {paBadge.isDynamic && paBadge.rangeText && (
                  <div className="text-[10.5px] ink-secondary tabular-nums">
                    PA động: <span className="font-semibold ink-primary">{paBadge.rangeText}</span>{" "}
                    (ước tính {item.effPa})
                  </div>
                )}

                {/* Wage + Click Hint */}
                <div className="flex items-center justify-between gap-2 text-[10.5px] tabular-nums">
                  {wageText ? (
                    <span className="ink-secondary">
                      Lương: <strong className="ink-primary font-mono-code">{wageText}</strong>
                    </span>
                  ) : (
                    <span className="ink-muted">UID #{p.uid}</span>
                  )}
                  {onSelectPlayer && (
                    <span className="text-accent font-semibold">Bấm để sửa →</span>
                  )}
                </div>
              </div>
            );
          })(),
          document.body
        )}
    </section>
  );
});

SquadAgeCurveChart.displayName = "SquadAgeCurveChart";
