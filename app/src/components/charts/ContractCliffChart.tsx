import React, { useId, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Info,
} from "lucide-react";
import {
  formatCurrencyCompact,
  type WageRosterItem,
} from "../../utils/financeRadar";

export type ContractCliffPlayer = WageRosterItem & {
  contractExpires?: string;
};

export interface ContractCliffChartProps {
  roster: ContractCliffPlayer[];
  gameDate?: string;
  currency?: string;
  totalWeeklyWageBill?: number;
  dark: boolean;
  loading?: boolean;
  onOpenPlayer: (refKey: string, name: string) => void;
}

type CliffTier = "key" | "firstTeam" | "backup";

interface ClassifiedContractPlayer {
  player: ContractCliffPlayer;
  expiryYear: number;
  tier: CliffTier;
  expiryDisplay: string;
}

interface YearBucket {
  key: string;
  year: number;
  isOverflow: boolean;
  label: string;
  players: ClassifiedContractPlayer[];
  totalWeeklyWage: number;
  annualWageFreed: number;
  tierWages: Record<CliffTier, number>;
  tierCounts: Record<CliffTier, number>;
}

const SVG_W = 600;
const SVG_H = 252;
const PAD_L = 54;
const PAD_R = 16;
const PAD_T = 46;
const PAD_B = 34;
const PLOT_W = SVG_W - PAD_L - PAD_R;
const PLOT_H = SVG_H - PAD_T - PAD_B;

const TIER_COLORS: Record<CliffTier, string> = {
  key: "#fb7185",
  firstTeam: "#38bdf8",
  backup: "#22d36b",
};

const TIER_ORDER_BOTTOM_UP: CliffTier[] = ["key", "firstTeam", "backup"];

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export function parseDateParts(
  raw?: string
): { y: number; m: number; d: number } | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;

  // ISO YYYY-MM-DD
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    if (y >= 1990 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return { y, m, d };
    }
  }

  // DD/MM/YYYY, DD.MM.YYYY, DD-MM-YYYY
  const dmy = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})/);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (y >= 1990 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return { y, m, d };
    }
  }

  // "30 Jun 2027"
  const dMonY = s.match(/(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})/);
  if (dMonY) {
    const d = Number(dMonY[1]);
    const m = MONTH_NAME_MAP[dMonY[2].toLowerCase()];
    const y = Number(dMonY[3]);
    if (m && y >= 1990 && y <= 2200) return { y, m, d };
  }

  // "Jun 30, 2027"
  const monDY = s.match(/([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
  if (monDY) {
    const m = MONTH_NAME_MAP[monDY[1].toLowerCase()];
    const d = Number(monDY[2]);
    const y = Number(monDY[3]);
    if (m && y >= 1990 && y <= 2200) return { y, m, d };
  }

  // Year only e.g. "2027"
  const yearOnly = s.match(/\b(19\d{2}|20\d{2}|21\d{2})\b/);
  if (yearOnly) {
    return { y: Number(yearOnly[1]), m: 6, d: 30 };
  }

  return null;
}

function formatDateDisplay(
  raw: string | undefined,
  parsed: { y: number; m: number; d: number } | null
): string {
  if (parsed) {
    const dd = String(parsed.d).padStart(2, "0");
    const mm = String(parsed.m).padStart(2, "0");
    return `${dd}/${mm}/${parsed.y}`;
  }
  return raw?.trim() || "—";
}

export function resolveExpiryYear(
  player: ContractCliffPlayer,
  gameDateParts: { y: number; m: number; d: number }
): { year: number; display: string } | null {
  const rawExpiry = player.contractExpiry || player.contractExpires || "";
  const parsed = parseDateParts(rawExpiry);
  if (parsed) {
    return { year: parsed.y, display: formatDateDisplay(rawExpiry, parsed) };
  }

  if (Number.isFinite(player.monthsLeft) && player.monthsLeft >= 0) {
    const totalMonths =
      gameDateParts.y * 12 + (gameDateParts.m - 1) + Math.round(player.monthsLeft);
    const estYear = Math.floor(totalMonths / 12);
    const estMonth = (totalMonths % 12) + 1;
    return {
      year: estYear,
      display: `~${String(estMonth).padStart(2, "0")}/${estYear}`,
    };
  }

  return null;
}

function computeNiceStep(rawRange: number, targetTicks: number): number {
  if (rawRange <= 0) return 10_000;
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

function formatAxisWage(value: number, currency: string): string {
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

export const ContractCliffChart: React.FC<ContractCliffChartProps> = React.memo(({
  roster,
  gameDate,
  currency = "£",
  totalWeeklyWageBill,
  dark,
  loading = false,
  onOpenPlayer,
}) => {
  const uid = useId().replace(/:/g, "");
  const [hoveredYearKey, setHoveredYearKey] = useState<string | null>(null);
  const [pinnedYearKey, setPinnedYearKey] = useState<string | null>(null);
  const [showAllPlayers, setShowAllPlayers] = useState(false);

  const model = useMemo(() => {
    if (roster.length === 0) return null;

    const now = new Date();
    const gameParts = parseDateParts(gameDate) ?? {
      y: now.getFullYear(),
      m: now.getMonth() + 1,
      d: now.getDate(),
    };

    // Determine CA tier thresholds (use exact 145 / 125 for standard squads; adapt cleanly for lower-league saves)
    const validCas = roster.map((p) => p.ca).filter((c) => Number.isFinite(c) && c > 0);
    const maxCa = validCas.length > 0 ? Math.max(...validCas) : 150;
    const isStandardScale = maxCa >= 140;
    const keyCaFloor = isStandardScale ? 145 : Math.max(85, Math.round(maxCa * 0.86));
    const firstTeamCaFloor = isStandardScale ? 125 : Math.max(65, Math.round(maxCa * 0.72));

    const classifyTier = (p: ContractCliffPlayer): CliffTier => {
      if (p.ca > 0) {
        if (p.ca >= keyCaFloor) return "key";
        if (p.ca >= firstTeamCaFloor) return "firstTeam";
        return "backup";
      }
      if (p.tier === "superstar") return "key";
      if (p.tier === "core") return "firstTeam";
      return "backup";
    };

    const classified: ClassifiedContractPlayer[] = [];
    let unknownExpiryCount = 0;

    for (const p of roster) {
      const resolved = resolveExpiryYear(p, gameParts);
      if (!resolved) {
        unknownExpiryCount += 1;
        continue;
      }
      classified.push({
        player: p,
        expiryYear: resolved.year,
        tier: classifyTier(p),
        expiryDisplay: resolved.display,
      });
    }

    if (classified.length === 0) {
      return { empty: true as const, unknownExpiryCount };
    }

    const years = classified.map((c) => c.expiryYear);
    const minPlayerYear = Math.min(...years);
    const maxPlayerYear = Math.max(...years);

    // Choose clean consecutive year window anchored near gameDate / earliest expiring contract
    const startYear =
      minPlayerYear >= gameParts.y && minPlayerYear <= gameParts.y + 1
        ? minPlayerYear
        : minPlayerYear < gameParts.y
        ? gameParts.y
        : minPlayerYear;

    const bucketCount = maxPlayerYear >= startYear + 5 ? 6 : 5;
    const lastBucketYear = startYear + bucketCount - 1;
    const hasOverflow = maxPlayerYear > lastBucketYear;

    const buckets: YearBucket[] = [];
    for (let i = 0; i < bucketCount; i++) {
      const yr = startYear + i;
      const isLast = i === bucketCount - 1;
      const showPlus = isLast && (hasOverflow || bucketCount === 6);
      buckets.push({
        key: String(yr),
        year: yr,
        isOverflow: isLast,
        label: showPlus ? `${yr}+` : String(yr),
        players: [],
        totalWeeklyWage: 0,
        annualWageFreed: 0,
        tierWages: { key: 0, firstTeam: 0, backup: 0 },
        tierCounts: { key: 0, firstTeam: 0, backup: 0 },
      });
    }

    let pastDueFoldedCount = 0;
    for (const item of classified) {
      let idx = item.expiryYear - startYear;
      if (idx < 0) {
        idx = 0;
        pastDueFoldedCount += 1;
      } else if (idx >= bucketCount) {
        idx = bucketCount - 1;
      }
      const b = buckets[idx];
      const wage = Math.max(0, item.player.weeklyWage || 0);
      b.players.push(item);
      b.totalWeeklyWage += wage;
      b.tierWages[item.tier] += wage;
      b.tierCounts[item.tier] += 1;
    }

    for (const b of buckets) {
      b.annualWageFreed = b.totalWeeklyWage * 52;
      b.players.sort((a, c) => {
        if (c.player.weeklyWage !== a.player.weeklyWage) {
          return c.player.weeklyWage - a.player.weeklyWage;
        }
        return c.player.ca - a.player.ca;
      });
    }

    // Identify peak cliff year (highest weekly wage freed, tie-break by key-tier wage)
    let peakBucket = buckets[0];
    for (const b of buckets) {
      if (
        b.totalWeeklyWage > peakBucket.totalWeeklyWage ||
        (b.totalWeeklyWage === peakBucket.totalWeeklyWage &&
          b.tierWages.key > peakBucket.tierWages.key) ||
        (b.totalWeeklyWage === peakBucket.totalWeeklyWage &&
          b.tierWages.key === peakBucket.tierWages.key &&
          b.players.length > peakBucket.players.length)
      ) {
        peakBucket = b;
      }
    }

    const maxBarWage = Math.max(...buckets.map((b) => b.totalWeeklyWage), 0);
    const paddedYMax = maxBarWage > 0 ? maxBarWage * 1.15 : 10_000;
    const yStep = computeNiceStep(paddedYMax, 4);
    const yMax = Math.ceil(paddedYMax / yStep) * yStep;

    const yTicks: number[] = [];
    for (let v = 0; v <= yMax + yStep * 0.01; v += yStep) {
      yTicks.push(Math.round(v));
    }

    const clubWeeklyTotal =
      totalWeeklyWageBill && totalWeeklyWageBill > 0
        ? totalWeeklyWageBill
        : roster.reduce((s, p) => s + Math.max(0, p.weeklyWage || 0), 0);

    const rangeLabel = `${buckets[0].label}–${buckets[buckets.length - 1].label}`;

    return {
      empty: false as const,
      buckets,
      peakBucket,
      yMax,
      yTicks,
      clubWeeklyTotal,
      rangeLabel,
      keyCaFloor,
      firstTeamCaFloor,
      unknownExpiryCount,
      pastDueFoldedCount,
      hasWageData: maxBarWage > 0,
    };
  }, [roster, gameDate, totalWeeklyWageBill]);

  if (loading && roster.length === 0) {
    return (
      <div className="surface-card rounded-2xl p-5 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-2">
            <div className="skeleton h-4 w-60 rounded-lg" />
            <div className="skeleton h-3 w-44 rounded-lg" />
          </div>
          <div className="skeleton h-6 w-32 rounded-xl" />
        </div>
        <div className="skeleton h-[210px] w-full rounded-2xl" />
        <div className="skeleton h-[112px] w-full rounded-2xl" />
      </div>
    );
  }

  if (!model || model.empty) {
    return (
      <div className="surface-card rounded-2xl p-5 flex flex-col justify-between gap-4">
        <div>
          <h3 className="text-sm font-bold ink-primary flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-accent shrink-0" />
            <span>Tháp Đáo hạn Hợp đồng &amp; Quỹ lương</span>
          </h3>
          <p className="text-xs ink-secondary mt-0.5">
            Theo dõi quỹ lương giải phóng và rủi ro mất trụ cột theo từng năm đáo hạn
          </p>
        </div>
        <div className="surface-well rounded-2xl p-8 text-center flex flex-col items-center justify-center gap-2 min-h-[250px]">
          <Info className="w-5 h-5 ink-muted" />
          <div className="text-xs font-bold ink-primary">
            Chưa có dữ liệu ngày đáo hạn hợp đồng
          </div>
          <p className="text-[11.5px] ink-muted max-w-xs leading-relaxed">
            Đội hình hiện tại chưa ghi nhận ngày kết thúc hợp đồng để phân bổ tháp đáo hạn theo năm.
          </p>
        </div>
      </div>
    );
  }

  const validPinned =
    pinnedYearKey && model.buckets.some((b) => b.key === pinnedYearKey)
      ? pinnedYearKey
      : model.peakBucket.key;

  const activeYearKey = hoveredYearKey ?? validPinned;
  const activeBucket =
    model.buckets.find((b) => b.key === activeYearKey) ?? model.peakBucket;
  const isActivePeak = activeBucket.key === model.peakBucket.key;
  const isHoverPreview =
    hoveredYearKey !== null && hoveredYearKey !== validPinned;

  const activeSharePct =
    model.clubWeeklyTotal > 0
      ? (activeBucket.totalWeeklyWage / model.clubWeeklyTotal) * 100
      : 0;

  const visiblePlayers = showAllPlayers
    ? activeBucket.players
    : activeBucket.players.slice(0, 4);
  const remainingPlayersCount = Math.max(0, activeBucket.players.length - 4);

  const colSlotW = PLOT_W / model.buckets.length;
  const barW = Math.min(54, Math.max(28, colSlotW * 0.56));
  const baselineY = PAD_T + PLOT_H;
  const yToPx = (wage: number) =>
    baselineY - (wage / Math.max(1, model.yMax)) * PLOT_H;

  const topRoundedBarPath = (x: number, yTop: number, w: number, yBot: number) => {
    const h = Math.max(0, yBot - yTop);
    const r = Math.min(6, w / 2, h / 2);
    return `M ${x} ${yBot} L ${x} ${yTop + r} Q ${x} ${yTop} ${x + r} ${yTop} L ${x + w - r} ${yTop} Q ${x + w} ${yTop} ${x + w} ${yTop + r} L ${x + w} ${yBot} Z`;
  };

  const tierMeta: Record<CliffTier, { label: string; range: string; color: string }> = {
    key: {
      label: "Trụ cột",
      range: `CA ≥ ${model.keyCaFloor}`,
      color: TIER_COLORS.key,
    },
    firstTeam: {
      label: "Đội một",
      range: `CA ${model.firstTeamCaFloor}–${model.keyCaFloor - 1}`,
      color: TIER_COLORS.firstTeam,
    },
    backup: {
      label: "Dự bị & Trẻ",
      range: `CA < ${model.firstTeamCaFloor}`,
      color: TIER_COLORS.backup,
    },
  };

  return (
    <div className="surface-card rounded-2xl p-5 flex flex-col gap-3.5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold ink-primary flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-accent shrink-0" />
            <span className="truncate">
              Tháp Đáo hạn Hợp đồng &amp; Quỹ lương {model.rangeLabel}
            </span>
          </h3>
          <p className="text-[11.5px] ink-secondary mt-0.5">
            Tổng quỹ lương tuần giải phóng theo năm · Di chuột để xem nhanh, nhấn cột để ghim
          </p>
        </div>

        {model.peakBucket.totalWeeklyWage > 0 && (
          <button
            type="button"
            onClick={() => {
              setPinnedYearKey(model.peakBucket.key);
              setShowAllPlayers(false);
            }}
            className={`px-2.5 py-1 rounded-xl text-[10.5px] font-bold inline-flex items-center gap-1.5 shrink-0 self-start transition-all cursor-pointer tabular-nums ${
              dark
                ? "bg-rose-500/20 text-rose-300 hover:bg-rose-500/28"
                : "bg-rose-500/14 text-rose-700 hover:bg-rose-500/22"
            }`}
            title="Nhấn để xem năm rủi ro đáo hạn lớn nhất"
          >
            <AlertTriangle className="w-3 h-3 shrink-0" />
            <span>Năm rủi ro cao nhất: {model.peakBucket.label}</span>
          </button>
        )}
      </div>

      {/* Tier Legend */}
      <div className="flex items-center justify-between gap-2 flex-wrap text-[11px] ink-secondary">
        <div className="flex items-center gap-3 flex-wrap">
          {TIER_ORDER_BOTTOM_UP.map((tierKey) => (
            <span key={tierKey} className="inline-flex items-center gap-1.5">
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: tierMeta[tierKey].color }}
              />
              <span className="font-semibold ink-primary">{tierMeta[tierKey].label}</span>
              <span className="text-[10px] ink-muted tabular-nums">
                ({tierMeta[tierKey].range})
              </span>
            </span>
          ))}
        </div>

        {model.unknownExpiryCount > 0 && (
          <span className="text-[10.5px] ink-muted tabular-nums">
            {model.unknownExpiryCount} HĐ chưa rõ hạn
          </span>
        )}
      </div>

      {/* Stacked Column SVG */}
      <div className="rounded-2xl surface-well p-1.5">
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="w-full h-auto block select-none overflow-visible"
          role="img"
          aria-label={`Biểu đồ cột chồng quỹ lương đáo hạn hợp đồng giai đoạn ${model.rangeLabel}`}
          onMouseLeave={() => setHoveredYearKey(null)}
        >
          <defs>
            {model.buckets.map((b, idx) => {
              const centerX = PAD_L + colSlotW * idx + colSlotW / 2;
              const barX = centerX - barW / 2;
              const barTopY =
                b.totalWeeklyWage > 0
                  ? Math.min(baselineY - 4, yToPx(b.totalWeeklyWage))
                  : baselineY;

              return (
                <clipPath key={`clip-${b.key}`} id={`cliff-bar-${uid}-${b.key}`}>
                  <path d={topRoundedBarPath(barX, barTopY, barW, baselineY)} />
                </clipPath>
              );
            })}
          </defs>

          {/* Horizontal Gridlines & Y-Axis Labels */}
          {model.yTicks.map((tick) => {
            const py = yToPx(tick);
            return (
              <g key={`cy-${tick}`}>
                <line
                  x1={PAD_L}
                  y1={py}
                  x2={PAD_L + PLOT_W}
                  y2={py}
                  stroke="var(--ink-muted)"
                  strokeOpacity={tick === 0 ? 0.3 : 0.14}
                  strokeWidth={1}
                />
                <text
                  x={PAD_L - 8}
                  y={py + 3.5}
                  textAnchor="end"
                  fill="var(--ink-muted)"
                  fontSize={9.5}
                  fontWeight={600}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {formatAxisWage(tick, currency)}
                </text>
              </g>
            );
          })}

          {/* Columns */}
          {model.buckets.map((b, idx) => {
            const centerX = PAD_L + colSlotW * idx + colSlotW / 2;
            const barX = centerX - barW / 2;
            const slotX = PAD_L + colSlotW * idx + 4;
            const slotW = Math.max(12, colSlotW - 8);

            const isPeak =
              b.key === model.peakBucket.key && model.peakBucket.totalWeeklyWage > 0;
            const isActive = b.key === activeBucket.key;

            const barTopY =
              b.totalWeeklyWage > 0
                ? Math.min(baselineY - 4, yToPx(b.totalWeeklyWage))
                : baselineY;

            // Compute bottom-up stacked rectangles strictly clamped inside [barTopY, baselineY]
            const activeTiers = TIER_ORDER_BOTTOM_UP.filter(
              (tierKey) => b.tierWages[tierKey] > 0
            );
            let runningWage = 0;
            const segments: Array<{
              tier: CliffTier;
              y: number;
              h: number;
              wage: number;
            }> = [];

            for (let tIdx = 0; tIdx < activeTiers.length; tIdx++) {
              const tierKey = activeTiers[tIdx];
              const tierWage = b.tierWages[tierKey];
              const yBottom = tIdx === 0 ? baselineY : yToPx(runningWage) - 1.2;
              const rawYTop =
                tIdx === activeTiers.length - 1
                  ? barTopY
                  : yToPx(runningWage + tierWage);
              const yTop = Math.min(yBottom - 1.5, rawYTop);
              const segH = Math.max(1.5, yBottom - yTop);
              segments.push({
                tier: tierKey,
                y: yTop,
                h: segH,
                wage: tierWage,
              });
              runningWage += tierWage;
            }

            const countLabel =
              b.players.length > 0 ? `${b.players.length} cầu thủ` : "0 HĐ";
            const wageLabel =
              b.totalWeeklyWage > 0
                ? formatCurrencyCompact(b.totalWeeklyWage, currency, "/w")
                : "—";

            return (
              <g
                key={b.key}
                className="cursor-pointer outline-none"
                role="button"
                tabIndex={0}
                aria-label={`Năm ${b.label}: ${b.players.length} cầu thủ, tổng ${wageLabel}`}
                onMouseEnter={() => setHoveredYearKey(b.key)}
                onFocus={() => setHoveredYearKey(b.key)}
                onClick={() => {
                  setPinnedYearKey(b.key);
                  setShowAllPlayers(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setPinnedYearKey(b.key);
                    setShowAllPlayers(false);
                  }
                }}
              >
                {/* Peak / Active Column Tonal Highlight Backdrop */}
                {(isPeak || isActive) && (
                  <rect
                    x={slotX}
                    y={6}
                    width={slotW}
                    height={PAD_T + PLOT_H + 22 - 6}
                    rx={10}
                    ry={10}
                    fill={
                      isPeak
                        ? dark
                          ? "rgba(251, 113, 133, 0.11)"
                          : "rgba(251, 113, 133, 0.085)"
                        : "var(--bg-elevated)"
                    }
                    fillOpacity={isActive ? 1 : 0.72}
                    style={{ transition: "fill-opacity 0.16s ease" }}
                  />
                )}

                {/* Subtle empty-year baseline stub when players exist on £0/w */}
                {b.totalWeeklyWage === 0 && b.players.length > 0 && (
                  <rect
                    x={barX}
                    y={PAD_T + PLOT_H - 3}
                    width={barW}
                    height={3}
                    rx={1.5}
                    fill="var(--ink-muted)"
                    fillOpacity={0.35}
                  />
                )}

                {/* Stacked Bar Segments clipped to crisp rounded top */}
                {segments.length > 0 && (
                  <g clipPath={`url(#cliff-bar-${uid}-${b.key})`}>
                    {segments.map((seg) => (
                      <rect
                        key={seg.tier}
                        x={barX}
                        y={seg.y}
                        width={barW}
                        height={seg.h}
                        fill={TIER_COLORS[seg.tier]}
                        fillOpacity={isActive ? 1 : 0.84}
                        style={{ transition: "fill-opacity 0.15s ease" }}
                      />
                    ))}
                  </g>
                )}

                {/* Total Weekly Wage & Player Count Labels Above Bar */}
                <text
                  x={centerX}
                  y={Math.max(20, barTopY - 17)}
                  textAnchor="middle"
                  fill={
                    isPeak
                      ? dark
                        ? "#fda4af"
                        : "#be123c"
                      : "var(--ink-primary)"
                  }
                  fontSize={10}
                  fontWeight={800}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {wageLabel}
                </text>
                <text
                  x={centerX}
                  y={Math.max(31, barTopY - 6)}
                  textAnchor="middle"
                  fill="var(--ink-muted)"
                  fontSize={8.8}
                  fontWeight={600}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {countLabel}
                </text>

                {/* X-Axis Year Label */}
                <text
                  x={centerX}
                  y={PAD_T + PLOT_H + 17}
                  textAnchor="middle"
                  fill={
                    isPeak
                      ? dark
                        ? "#fda4af"
                        : "#be123c"
                      : isActive
                      ? "var(--ink-primary)"
                      : "var(--ink-secondary)"
                  }
                  fontSize={10.5}
                  fontWeight={isActive || isPeak ? 800 : 600}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {b.label}
                </text>

                {/* Subtle Active Underline Pill */}
                {isActive && (
                  <rect
                    x={centerX - 14}
                    y={PAD_T + PLOT_H + 22}
                    width={28}
                    height={2.5}
                    rx={1.25}
                    fill={isPeak ? TIER_COLORS.key : "var(--accent)"}
                  />
                )}

                {/* Full-column Hit Target */}
                <rect
                  x={slotX}
                  y={6}
                  width={slotW}
                  height={SVG_H - 10}
                  fill="transparent"
                />
              </g>
            );
          })}
        </svg>
      </div>

      {/* Interactive Year Breakdown Panel (Click any player to open in Editor) */}
      <div className="surface-well rounded-2xl p-3.5 space-y-2.5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap min-w-0">
            <span className="text-xs font-extrabold ink-primary tabular-nums">
              Đáo hạn năm {activeBucket.label}
            </span>
            {isActivePeak && model.peakBucket.totalWeeklyWage > 0 && (
              <span
                className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                  dark
                    ? "bg-rose-500/20 text-rose-300"
                    : "bg-rose-500/14 text-rose-700"
                }`}
              >
                Năm rủi ro cao nhất
              </span>
            )}
            <span className="px-2 py-0.5 rounded-lg text-[10px] font-semibold surface-elevated ink-muted">
              {isHoverPreview ? "Xem nhanh" : "Đã ghim"}
            </span>
          </div>

          <div className="flex items-center gap-2 text-[11px] tabular-nums flex-wrap">
            <span className="font-extrabold ink-primary">
              {formatCurrencyCompact(activeBucket.totalWeeklyWage, currency, "/w")}
            </span>
            <span className="ink-muted">·</span>
            <span className="font-bold text-accent">
              {formatCurrencyCompact(activeBucket.annualWageFreed, currency)}/năm (×52 tuần)
            </span>
            {activeSharePct > 0 && (
              <>
                <span className="ink-muted">·</span>
                <span className="ink-secondary font-semibold">
                  {activeSharePct.toFixed(1)}% quỹ lương
                </span>
              </>
            )}
          </div>
        </div>

        {/* 3 Tier Mini Chips for Active Year */}
        <div className="grid grid-cols-3 gap-2">
          {TIER_ORDER_BOTTOM_UP.map((tierKey) => (
            <div
              key={tierKey}
              className="surface-card rounded-xl px-2.5 py-1.5 flex items-center justify-between gap-1.5"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{ backgroundColor: tierMeta[tierKey].color }}
                />
                <span className="text-[10.5px] font-semibold ink-secondary truncate">
                  {tierMeta[tierKey].label}
                </span>
              </div>
              <div className="text-right shrink-0 tabular-nums">
                <span className="text-[10.5px] font-bold ink-primary">
                  {activeBucket.tierWages[tierKey] > 0
                    ? formatCurrencyCompact(
                        activeBucket.tierWages[tierKey],
                        currency,
                        "/w"
                      )
                    : "—"}
                </span>
                <span className="text-[9.5px] ink-muted ml-1">
                  ({activeBucket.tierCounts[tierKey]})
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* Top Expiring Players in Selected Year */}
        {activeBucket.players.length === 0 ? (
          <div className="py-3 text-center text-[11.5px] ink-muted">
            Không có cầu thủ nào đáo hạn hợp đồng trong năm {activeBucket.label}.
          </div>
        ) : (
          <div className="space-y-1">
            {visiblePlayers.map((item) => {
              const p = item.player;
              return (
                <button
                  key={p.refKey || `${p.uid}-${p.name}`}
                  type="button"
                  onClick={() => onOpenPlayer(p.refKey, p.name)}
                  className="w-full px-2.5 py-1.5 rounded-xl row-interactive flex items-center justify-between gap-2 text-left cursor-pointer group"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: TIER_COLORS[item.tier] }}
                    />
                    <span className="text-xs font-bold ink-primary group-hover:text-accent transition-colors truncate">
                      {p.name}
                    </span>
                    {p.position && (
                      <span className="px-1.5 py-0.5 rounded-md surface-elevated text-[9.5px] font-bold ink-secondary shrink-0">
                        {p.position}
                      </span>
                    )}
                    <span className="text-[10.5px] ink-muted tabular-nums shrink-0">
                      CA <strong className="ink-secondary">{p.ca > 0 ? p.ca : "—"}</strong>
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span className="text-[10px] ink-muted hidden sm:inline">
                      {item.expiryDisplay}
                    </span>
                    <span className="text-xs font-extrabold ink-primary">
                      {p.weeklyWage > 0
                        ? formatCurrencyCompact(p.weeklyWage, currency, "/w")
                        : "—"}
                    </span>
                    <ArrowUpRight className="w-3.5 h-3.5 ink-muted group-hover:text-accent transition-colors" />
                  </div>
                </button>
              );
            })}

            {remainingPlayersCount > 0 && (
              <button
                type="button"
                onClick={() => setShowAllPlayers((prev) => !prev)}
                className="w-full py-1.5 rounded-xl btn-ghost text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer tabular-nums"
              >
                {showAllPlayers ? (
                  <>
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>Thu gọn danh sách</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3.5 h-3.5" />
                    <span>Xem thêm {remainingPlayersCount} cầu thủ đáo hạn năm {activeBucket.label}</span>
                  </>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
});

ContractCliffChart.displayName = "ContractCliffChart";

export default ContractCliffChart;
