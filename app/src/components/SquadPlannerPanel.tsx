import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  Coins,
  ExternalLink,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Sparkles,
  UserMinus,
  UserPlus,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import { bridgeApi } from "../api";
import type {
  PositionScoutIntent,
  ScanItem,
  ShortlistSummary,
  SquadPlayer,
  WagePeriod,
} from "../types";
import {
  buildThreeSeasonPlan,
  classifyPlannerLine,
  formatPlannerWage,
  parseWeeklyWageAmount,
  PLANNER_LINE_LABELS_VI,
  PLANNER_LINES,
  type HomeGrownStatus,
  type PlannerAgeBand,
  type PlannerContractStatus,
  type PlannerDepthStatus,
  type PlannerLine,
  type PlannerPlayerEntry,
} from "../utils/squadPlanner";
import { formatPotentialBadge } from "../utils/fieldMeta";
import { matchesQuery } from "../utils/text";
import { GameAvatar } from "./GameAvatar";
import { usePersonContextMenu } from "./context/PersonContextMenu";

import { AppSelect } from "./ui/AppSelect";
export interface SquadPlannerPanelProps {
  squad: SquadPlayer[];
  currentGameDate?: string;
  clubNation?: string;
  currencySymbol: string;
  wagePeriod?: WagePeriod;
  dark: boolean;
  connected: boolean;
  onOpenPlayer?: (p: SquadPlayer) => void;
  onOpenRef?: (refKey: string, name: string, uid?: number) => void;
  onScoutForPosition?: (intent: Omit<PositionScoutIntent, "id">) => void;
}

const PLANNER_LINE_SCOUT_POSITIONS: Record<PlannerLine, string[]> = {
  GK: ["GK"],
  DEF: ["DL", "DC", "DR", "WBL", "WBR"],
  MID: ["DM", "ML", "MC", "MR", "AMC"],
  ATT: ["AML", "AMR", "ST"],
};

const SEASON_TAB_LABELS: readonly [string, string, string] = [
  "Mùa hiện tại",
  "Mùa +1",
  "Mùa +2",
];

function getLineAccentBadgeClass(line: PlannerLine, dark: boolean): string {
  switch (line) {
    case "GK":
      return dark
        ? "bg-amber-400/16 text-amber-300"
        : "bg-amber-500/15 text-amber-700";
    case "DEF":
      return dark
        ? "bg-sky-400/16 text-sky-300"
        : "bg-sky-500/15 text-sky-700";
    case "MID":
      return dark
        ? "bg-emerald-400/16 text-emerald-300"
        : "bg-emerald-500/15 text-emerald-700";
    case "ATT":
      return dark
        ? "bg-rose-400/16 text-rose-300"
        : "bg-rose-500/15 text-rose-700";
  }
}

function getDepthBadgeMeta(
  status: PlannerDepthStatus,
  dark: boolean
): { label: string; className: string } {
  switch (status) {
    case "ok":
      return {
        label: "Đủ chiều sâu",
        className: dark
          ? "bg-emerald-500/18 text-emerald-300"
          : "bg-emerald-500/14 text-emerald-700",
      };
    case "thin":
      return {
        label: "Mỏng",
        className: dark
          ? "bg-amber-500/20 text-amber-300"
          : "bg-amber-500/16 text-amber-700",
      };
    case "critical":
      return {
        label: "Thiếu hụt",
        className: dark
          ? "bg-rose-500/20 text-rose-300"
          : "bg-rose-500/15 text-rose-700",
      };
  }
}

function getContractBadgeMeta(
  status: PlannerContractStatus,
  isSimulated: boolean,
  expiryYear: number | null,
  dark: boolean
): { label: string; className: string } {
  if (isSimulated) {
    return {
      label: "Shortlist",
      className: "bg-accent-soft text-accent",
    };
  }
  switch (status) {
    case "active":
      return {
        label: expiryYear ? `HĐ ${expiryYear}` : "Còn HĐ",
        className: dark
          ? "bg-white/[0.06] text-slate-300"
          : "bg-slate-900/[0.06] text-slate-600",
      };
    case "expiring_soon":
      return {
        label: expiryYear ? `Hết hạn ${expiryYear}` : "Sắp hết hạn",
        className: dark
          ? "bg-amber-500/20 text-amber-300"
          : "bg-amber-500/16 text-amber-700",
      };
    case "loan_ending":
      return {
        label: "Hết mượn",
        className: dark
          ? "bg-violet-500/20 text-violet-300"
          : "bg-violet-500/15 text-violet-700",
      };
    case "expired":
      return {
        label: expiryYear ? `Hết HĐ (${expiryYear})` : "Đã hết HĐ",
        className: dark
          ? "bg-rose-500/18 text-rose-300"
          : "bg-rose-500/14 text-rose-700",
      };
  }
}

function getAgePillClass(band: PlannerAgeBand, dark: boolean): string {
  switch (band) {
    case "youth":
      return dark
        ? "bg-emerald-500/15 text-emerald-300"
        : "bg-emerald-500/12 text-emerald-700";
    case "veteran":
      return dark
        ? "bg-amber-500/18 text-amber-300"
        : "bg-amber-500/15 text-amber-700";
    case "peak":
      return dark
        ? "bg-white/[0.06] text-slate-300"
        : "bg-slate-900/[0.06] text-slate-600";
    default:
      return "surface-well ink-muted";
  }
}

function getHgBadgeMeta(
  status: HomeGrownStatus,
  dark: boolean
): { label: string; title: string; className: string } | null {
  if (status === "hg_likely") {
    return {
      label: "HG~",
      title: "Ước tính Home-Grown (cùng quốc tịch CLB hoặc Newgen trẻ <= 21t)",
      className: dark
        ? "bg-sky-500/18 text-sky-300"
        : "bg-sky-500/14 text-sky-700",
    };
  }
  if (status === "foreign") {
    return {
      label: "Ngoại",
      title: "Ước tính suất cầu thủ ngoại binh (khác quốc tịch CLB)",
      className: dark
        ? "bg-white/[0.06] text-slate-400"
        : "bg-slate-900/[0.06] text-slate-500",
    };
  }
  return null;
}

function formatSignedDelta(val: number, decimals = 1): string {
  const abs = Math.abs(val).toFixed(decimals);
  if (val > 0) return `+${abs}`;
  if (val < 0) return `−${abs}`;
  return (0).toFixed(decimals);
}

export const SquadPlannerPanel: React.FC<SquadPlannerPanelProps> = ({
  squad,
  currentGameDate,
  clubNation,
  currencySymbol,
  wagePeriod = "weekly",
  dark,
  connected,
  onOpenPlayer,
  onOpenRef,
  onScoutForPosition,
}) => {
  const personMenu = usePersonContextMenu();
  const [seasonOffset, setSeasonOffset] = useState<0 | 1 | 2>(0);
  const [excludedRefKeys, setExcludedRefKeys] = useState<Set<string>>(
    () => new Set()
  );
  const [selectedShortlistMap, setSelectedShortlistMap] = useState<
    Record<string, ScanItem>
  >({});

  // Shortlist loader state
  const [shortlists, setShortlists] = useState<ShortlistSummary[]>([]);
  const [selectedShortlistIdx, setSelectedShortlistIdx] = useState<
    number | undefined
  >(undefined);
  const [shortlistItems, setShortlistItems] = useState<ScanItem[]>([]);
  const [loadingShortlist, setLoadingShortlist] = useState(false);
  const [shortlistError, setShortlistError] = useState<string | null>(null);
  const [shortlistSearch, setShortlistSearch] = useState("");
  const [shortlistLineFilter, setShortlistLineFilter] = useState<
    "all" | PlannerLine
  >("all");
  const [showInactive, setShowInactive] = useState(true);
  const [shortlistOpen, setShortlistOpen] = useState(true);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadShortlist = useCallback(
    async (index?: number) => {
      if (!connected) {
        setShortlists([]);
        setShortlistItems([]);
        setShortlistError(null);
        return;
      }
      setLoadingShortlist(true);
      setShortlistError(null);
      try {
        const res = await bridgeApi.getShortlists("player", index);
        if (!mountedRef.current) return;
        if (!res.ok) {
          setShortlistError(
            res.error || "Không thể tải Shortlist từ FM27 Bridge."
          );
          setShortlists([]);
          setShortlistItems([]);
          return;
        }
        setShortlists(Array.isArray(res.shortlists) ? res.shortlists : []);
        setSelectedShortlistIdx(
          typeof res.selectedIndex === "number" ? res.selectedIndex : index
        );
        setShortlistItems(Array.isArray(res.items) ? res.items : []);
      } catch (err) {
        if (!mountedRef.current) return;
        setShortlistError(
          err instanceof Error
            ? err.message
            : "Lỗi kết nối khi tải Shortlist cầu thủ."
        );
      } finally {
        if (mountedRef.current) setLoadingShortlist(false);
      }
    },
    [connected]
  );

  useEffect(() => {
    if (connected) {
      void loadShortlist();
    } else {
      setShortlists([]);
      setShortlistItems([]);
      setShortlistError(null);
    }
  }, [connected, loadShortlist]);

  // Clean out stale excludedRefKeys if squad changes
  const squadRefKeySet = useMemo(
    () => new Set(squad.map((p) => p.refKey)),
    [squad]
  );
  const squadUidSet = useMemo(
    () => new Set(squad.filter((p) => p.uid > 0).map((p) => p.uid)),
    [squad]
  );

  const effectiveExcludedSet = useMemo(() => {
    const next = new Set<string>();
    for (const rk of excludedRefKeys) {
      if (squadRefKeySet.has(rk)) next.add(rk);
    }
    return next;
  }, [excludedRefKeys, squadRefKeySet]);

  const simulatedAdditions = useMemo(
    () => Object.values(selectedShortlistMap),
    [selectedShortlistMap]
  );

  const plan = useMemo(
    () =>
      buildThreeSeasonPlan({
        squad,
        currentGameDate,
        clubNation,
        simulatedAdditions,
        excludedRefKeys: effectiveExcludedSet,
      }),
    [
      squad,
      currentGameDate,
      clubNation,
      simulatedAdditions,
      effectiveExcludedSet,
    ]
  );

  const activeSeason = plan.seasons[seasonOffset];
  const impact = activeSeason.impact;

  const toggleExcludePlayer = useCallback((refKey: string) => {
    setExcludedRefKeys((prev) => {
      const next = new Set(prev);
      if (next.has(refKey)) {
        next.delete(refKey);
      } else {
        next.add(refKey);
      }
      return next;
    });
  }, []);

  const toggleShortlistTarget = useCallback((item: ScanItem) => {
    const key = item.refKey || `uid_${item.uid}`;
    setSelectedShortlistMap((prev) => {
      const next = { ...prev };
      if (next[key]) {
        delete next[key];
      } else {
        next[key] = item;
      }
      return next;
    });
  }, []);

  const resetSimulation = useCallback(() => {
    setExcludedRefKeys(new Set());
    setSelectedShortlistMap({});
  }, []);

  const handleOpenEntry = useCallback(
    (entry: PlannerPlayerEntry) => {
      if (entry.sourceSquadPlayer && onOpenPlayer) {
        onOpenPlayer(entry.sourceSquadPlayer);
        return;
      }
      if (onOpenRef && entry.refKey) {
        onOpenRef(entry.refKey, entry.name, entry.uid);
      }
    },
    [onOpenPlayer, onOpenRef]
  );

  const filteredShortlistItems = useMemo(() => {
    const q = shortlistSearch.trim();
    return shortlistItems
      .filter((item) => {
        if (!item) return false;
        // Skip players already in the current squad
        if (
          squadRefKeySet.has(item.refKey) ||
          (item.uid > 0 && squadUidSet.has(item.uid))
        ) {
          return false;
        }
        if (shortlistLineFilter !== "all") {
          const line = classifyPlannerLine(item.position, false);
          if (line !== shortlistLineFilter) return false;
        }
        if (q) {
          const hay = `${item.name} ${item.position ?? ""} ${
            item.clubName ?? ""
          } ${item.nationality ?? ""}`;
          if (!matchesQuery(hay, q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.ca ?? 0) - (a.ca ?? 0));
  }, [
    shortlistItems,
    shortlistSearch,
    shortlistLineFilter,
    squadRefKeySet,
    squadUidSet,
  ]);

  const warningTotal =
    activeSeason.expiringSoonCount + activeSeason.loanEndingCount;
  const hasSimulationChanges =
    simulatedAdditions.length > 0 || effectiveExcludedSet.size > 0;

  return (
    <div className="space-y-3 animate-enter min-w-0">
      {/* =================================================================
          HEADER & 3-SEASON SWITCHER TABS
         ================================================================= */}
      <div className="surface-card rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] font-bold ink-primary tracking-tight">
                Kế hoạch đội hình 3 mùa giải
              </h3>
              {clubNation && (
                <span className="surface-elevated px-2 py-0.5 rounded-full text-[11px] font-semibold ink-secondary">
                  Giải quốc nội: {clubNation}
                </span>
              )}
            </div>
            <p className="text-[11.5px] ink-muted mt-0.5">
              Dự phóng độ tuổi, hạn hợp đồng, suất Home-Grown ước tính và mô phỏng ghép cầu thủ Shortlist vào Best XI.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Season Switcher Tabs */}
          <div className="surface-well inline-flex items-center p-1 rounded-xl gap-1">
            {plan.seasons.map((season) => {
              const active = seasonOffset === season.offset;
              const hasCritical = PLANNER_LINES.some(
                (l) => season.lines[l].depthStatus === "critical"
              );
              return (
                <button
                  key={season.offset}
                  type="button"
                  onClick={() => setSeasonOffset(season.offset)}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-bold transition cursor-pointer ${
                    active
                      ? "surface-card text-accent"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <span>{SEASON_TAB_LABELS[season.offset]}</span>
                  <span className="text-[11px] opacity-80 tabular-nums">
                    {season.label}
                  </span>
                  {hasCritical && (
                    <span
                      title="Có tuyến thiếu hụt chiều sâu"
                      className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0"
                    />
                  )}
                </button>
              );
            })}
          </div>

          {hasSimulationChanges && (
            <button
              type="button"
              onClick={resetSimulation}
              className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-[12px] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Đặt lại mô phỏng
            </button>
          )}
        </div>
      </div>

      {/* =================================================================
          4-CARD SUMMARY KPI STRIP
         ================================================================= */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {/* KPI 1: Active Players Under Contract */}
        <div className="surface-card rounded-2xl px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
              Còn hợp đồng ({activeSeason.label})
            </span>
            <span className="w-6 h-6 rounded-lg bg-accent-soft text-accent inline-flex items-center justify-center">
              <Users className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span className="text-[20px] font-extrabold ink-primary leading-none">
              {activeSeason.activePlayers.length}
            </span>
            <span className="text-[11.5px] font-semibold ink-muted">cầu thủ</span>
            {impact.activeCountDelta !== 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-bold ${
                  impact.activeCountDelta > 0
                    ? dark
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-emerald-500/15 text-emerald-700"
                    : dark
                    ? "bg-rose-500/20 text-rose-300"
                    : "bg-rose-500/15 text-rose-700"
                }`}
              >
                {impact.activeCountDelta > 0
                  ? `+${impact.activeCountDelta}`
                  : `−${Math.abs(impact.activeCountDelta)}`}
              </span>
            )}
          </div>
          <div className="mt-1.5 text-[11px] ink-muted tabular-nums">
            Tuổi TB {activeSeason.avgAge ? `${activeSeason.avgAge}t` : "—"} ·{" "}
            {activeSeason.veteranCount} lão tướng (≥31t)
          </div>
        </div>

        {/* KPI 2: Contract Expiry & Loan Warnings */}
        <div className="surface-card rounded-2xl px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
              Hết hạn / Cho mượn
            </span>
            <span
              className={`w-6 h-6 rounded-lg inline-flex items-center justify-center ${
                warningTotal > 0 || activeSeason.expiredCount > 0
                  ? dark
                    ? "bg-amber-500/18 text-amber-300"
                    : "bg-amber-500/15 text-amber-700"
                  : dark
                  ? "bg-emerald-500/18 text-emerald-300"
                  : "bg-emerald-500/14 text-emerald-700"
              }`}
            >
              {warningTotal > 0 || activeSeason.expiredCount > 0 ? (
                <AlertTriangle className="w-3.5 h-3.5" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span
              className={`text-[20px] font-extrabold leading-none ${
                warningTotal > 0
                  ? dark
                    ? "text-amber-300"
                    : "text-amber-700"
                  : "ink-primary"
              }`}
            >
              {warningTotal}
            </span>
            <span className="text-[11.5px] font-semibold ink-muted">
              cần gia hạn mùa này
            </span>
          </div>
          <div className="mt-1.5 text-[11px] ink-muted tabular-nums">
            {activeSeason.expiringSoonCount} sắp hết HĐ ·{" "}
            {activeSeason.loanEndingCount} hết mượn
            {activeSeason.expiredCount > 0
              ? ` · ${activeSeason.expiredCount} đã rời đội`
              : ""}
          </div>
        </div>

        {/* KPI 3: Home-Grown Estimate /8 */}
        <div className="surface-card rounded-2xl px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
              Home-Grown (ước tính)
            </span>
            <span
              className={`w-6 h-6 rounded-lg inline-flex items-center justify-center ${
                activeSeason.homeGrown.meetsQuota
                  ? dark
                    ? "bg-emerald-500/18 text-emerald-300"
                    : "bg-emerald-500/14 text-emerald-700"
                  : dark
                  ? "bg-rose-500/18 text-rose-300"
                  : "bg-rose-500/14 text-rose-700"
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span
              className={`text-[20px] font-extrabold leading-none ${
                activeSeason.homeGrown.meetsQuota
                  ? dark
                    ? "text-emerald-300"
                    : "text-emerald-700"
                  : dark
                  ? "text-rose-300"
                  : "text-rose-600"
              }`}
            >
              {activeSeason.homeGrown.hgCount}/{activeSeason.homeGrown.hgTarget}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-bold ${
                activeSeason.homeGrown.meetsQuota
                  ? dark
                    ? "bg-emerald-500/18 text-emerald-300"
                    : "bg-emerald-500/14 text-emerald-700"
                  : dark
                  ? "bg-rose-500/18 text-rose-300"
                  : "bg-rose-500/14 text-rose-700"
              }`}
            >
              {activeSeason.homeGrown.meetsQuota
                ? "Đạt chuẩn"
                : `Thiếu ${
                    activeSeason.homeGrown.hgTarget -
                    activeSeason.homeGrown.hgCount
                  }`}
            </span>
          </div>
          <div className="mt-1.5 text-[11px] ink-muted tabular-nums">
            Ngoại binh:{" "}
            <strong
              className={
                activeSeason.homeGrown.nonHgOverLimit
                  ? dark
                    ? "text-rose-300"
                    : "text-rose-600"
                  : "ink-secondary"
              }
            >
              {activeSeason.homeGrown.foreignCount}/
              {activeSeason.homeGrown.nonHgLimit}
            </strong>
            {activeSeason.homeGrown.nonHgOverLimit
              ? " (Vượt trần!)"
              : " · Ước tính quốc tịch"}
          </div>
        </div>

        {/* KPI 4: Simulated Best XI CA & Wage Delta */}
        <div className="surface-card rounded-2xl px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
              Best XI & Quỹ lương
            </span>
            <span
              className={`w-6 h-6 rounded-lg inline-flex items-center justify-center ${
                dark
                  ? "bg-sky-500/18 text-sky-300"
                  : "bg-sky-500/14 text-sky-700"
              }`}
            >
              <Coins className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2 tabular-nums">
            <span className="text-[20px] font-extrabold ink-primary leading-none">
              {impact.simulatedBestXiCa.toFixed(1)}
            </span>
            <span className="text-[11px] font-semibold ink-muted">TB CA XI</span>
            {impact.hasChanges && impact.bestXiCaDelta !== 0 && (
              <span
                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10.5px] font-bold ${
                  impact.bestXiCaDelta > 0
                    ? dark
                      ? "bg-emerald-500/20 text-emerald-300"
                      : "bg-emerald-500/15 text-emerald-700"
                    : dark
                    ? "bg-rose-500/20 text-rose-300"
                    : "bg-rose-500/15 text-rose-700"
                }`}
              >
                {impact.bestXiCaDelta > 0 ? (
                  <ArrowUpRight className="w-3 h-3" />
                ) : (
                  <ArrowDownRight className="w-3 h-3" />
                )}
                {formatSignedDelta(impact.bestXiCaDelta, 1)}
              </span>
            )}
          </div>
          <div className="mt-1.5 text-[11px] ink-muted tabular-nums truncate">
            {impact.hasChanges ? (
              <>
                Biến động:{" "}
                <strong
                  className={
                    impact.weeklyWageDelta > 0
                      ? dark
                        ? "text-amber-300"
                        : "text-amber-700"
                      : impact.weeklyWageDelta < 0
                      ? dark
                        ? "text-emerald-300"
                        : "text-emerald-700"
                      : "ink-secondary"
                  }
                >
                  {formatPlannerWage(
                    impact.weeklyWageDelta,
                    currencySymbol,
                    wagePeriod,
                    { signed: true }
                  )}
                </strong>
              </>
            ) : (
              <>
                Tổng lương:{" "}
                <strong className="ink-secondary">
                  {formatPlannerWage(
                    activeSeason.totalWeeklyWage,
                    currencySymbol,
                    wagePeriod
                  )}
                </strong>
              </>
            )}
          </div>
        </div>
      </div>

      {/* =================================================================
          LIVE SIMULATION IMPACT SUMMARY BAR (Shown when simulating)
         ================================================================= */}
      {impact.hasChanges && (
        <div className="surface-card rounded-2xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5 bg-accent-soft">
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <span className="inline-flex items-center gap-1 font-bold text-accent">
              <Sparkles className="w-3.5 h-3.5" />
              Đang mô phỏng ({activeSeason.label}):
            </span>
            {impact.addedCount > 0 && (
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                  dark
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-emerald-500/15 text-emerald-700"
                }`}
              >
                +{impact.addedCount} Shortlist
              </span>
            )}
            {impact.removedCount > 0 && (
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                  dark
                    ? "bg-rose-500/20 text-rose-300"
                    : "bg-rose-500/15 text-rose-700"
                }`}
              >
                −{impact.removedCount} thử bán
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11.5px] tabular-nums">
            <span className="ink-secondary">
              Best XI CA:{" "}
              <strong className="ink-primary">
                {impact.baselineBestXiCa.toFixed(1)}
              </strong>{" "}
              <ArrowRight className="w-3 h-3 inline mx-0.5 opacity-60" />{" "}
              <strong
                className={
                  impact.bestXiCaDelta > 0
                    ? dark
                      ? "text-emerald-300"
                      : "text-emerald-700"
                    : impact.bestXiCaDelta < 0
                    ? dark
                      ? "text-rose-300"
                      : "text-rose-600"
                    : "ink-primary"
                }
              >
                {impact.simulatedBestXiCa.toFixed(1)} (
                {formatSignedDelta(impact.bestXiCaDelta, 1)})
              </strong>
            </span>

            <span className="ink-secondary">
              Tuổi TB:{" "}
              <strong className="ink-primary">
                {impact.baselineAvgAge.toFixed(1)}
              </strong>{" "}
              <ArrowRight className="w-3 h-3 inline mx-0.5 opacity-60" />{" "}
              <strong className="ink-primary">
                {impact.simulatedAvgAge.toFixed(1)} (
                {formatSignedDelta(impact.avgAgeDelta, 1)}t)
              </strong>
            </span>

            <span className="ink-secondary">
              Quỹ lương:{" "}
              <strong
                className={
                  impact.weeklyWageDelta > 0
                    ? dark
                      ? "text-amber-300"
                      : "text-amber-700"
                    : impact.weeklyWageDelta < 0
                    ? dark
                      ? "text-emerald-300"
                      : "text-emerald-700"
                    : "ink-primary"
                }
              >
                {formatPlannerWage(
                  impact.weeklyWageDelta,
                  currencySymbol,
                  wagePeriod,
                  { signed: true }
                )}
              </strong>
            </span>
          </div>
        </div>
      )}

      {/* =================================================================
          MAIN WORKSPACE: 4 POSITIONAL COLUMNS (GK · DEF · MID · ATT)
          followed by the full-width, collapsible Shortlist simulator.
         ================================================================= */}
      <div className="space-y-3 min-w-0">
        {/* 4 Positional Line Columns */}
        <div className="space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-2 text-[12px] font-semibold ink-secondary">
              <Calendar className="w-3.5 h-3.5 text-accent" />
              <span>
                Đội hình 4 tuyến mùa{" "}
                <strong className="ink-primary">{activeSeason.label}</strong>
              </span>
            </div>

            <button
              type="button"
              onClick={() => setShowInactive((v) => !v)}
              className="btn-ghost h-7 px-2.5 rounded-lg text-[11.5px] font-semibold cursor-pointer"
            >
              {showInactive
                ? "Ẩn cầu thủ hết HĐ / thử bán"
                : "Hiện cầu thủ hết HĐ / thử bán"}
            </button>
          </div>

          {squad.length === 0 && simulatedAdditions.length === 0 ? (
            <div className="surface-card rounded-2xl px-6 py-10 flex flex-col items-center text-center gap-2">
              <Users className="w-7 h-7 text-accent opacity-80" />
              <p className="text-[13.5px] font-bold ink-primary">
                Chưa có cầu thủ trong đội hình để lập kế hoạch
              </p>
              <p className="text-[12px] ink-muted max-w-md">
                {connected
                  ? "Hãy tải lại đội hình hoặc chọn cầu thủ từ Bộ mô phỏng Shortlist bên dưới."
                  : "Kết nối FM27 Bridge để tự động đồng bộ hợp đồng, độ tuổi và quốc tịch đội hình."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 items-start">
              {PLANNER_LINES.map((line) => {
                const lane = activeSeason.lines[line];
                const depthMeta = getDepthBadgeMeta(lane.depthStatus, dark);
                const lineDelta = impact.lineChanges[line];
                const visibleEntries = showInactive
                  ? lane.allPlayers
                  : lane.players;

                return (
                  <div
                    key={line}
                    className="surface-card rounded-2xl overflow-hidden flex flex-col min-w-0"
                  >
                    {/* Lane Header */}
                    <div className="surface-well px-3 py-2.5 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold tracking-wide shrink-0 ${getLineAccentBadgeClass(
                            line,
                            dark
                          )}`}
                        >
                          {line}
                        </span>
                        <span className="text-[13.5px] font-bold ink-primary truncate">
                          {lane.labelVi}
                        </span>
                        <span className="text-[11.5px] font-bold ink-secondary tabular-nums">
                          {lane.activeCount}/{lane.targetMin}
                        </span>
                        {lineDelta.deltaCount !== 0 && (
                          <span
                            className={`text-[10.5px] font-extrabold tabular-nums ${
                              lineDelta.deltaCount > 0
                                ? dark
                                  ? "text-emerald-300"
                                  : "text-emerald-700"
                                : dark
                                ? "text-rose-300"
                                : "text-rose-600"
                            }`}
                          >
                            (
                            {lineDelta.deltaCount > 0
                              ? `+${lineDelta.deltaCount}`
                              : `−${Math.abs(lineDelta.deltaCount)}`}
                            )
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {lane.avgCa > 0 && (
                          <span className="text-[11px] font-semibold ink-muted tabular-nums">
                            CA {lane.avgCa.toFixed(0)}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold whitespace-nowrap ${depthMeta.className}`}
                        >
                          {depthMeta.label}
                        </span>
                        {onScoutForPosition && (
                          <button
                            type="button"
                            onClick={() =>
                              onScoutForPosition({
                                positions: PLANNER_LINE_SCOUT_POSITIONS[lane.line],
                                slotCode: lane.line,
                                slotLabel: lane.labelVi,
                                referenceCa:
                                  lane.avgCa > 0
                                    ? Math.round(lane.avgCa)
                                    : undefined,
                                profileMode:
                                  lane.depthStatus === "critical" ||
                                  lane.depthStatus === "thin"
                                    ? "starter"
                                    : "all",
                                sourceTab: "planner",
                              })
                            }
                            title={`Mở Genie Scout tìm cầu thủ tuyến ${lane.labelVi}`}
                            className={`h-6 px-2 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                              lane.depthStatus === "critical" ||
                              lane.depthStatus === "thin"
                                ? "bg-accent text-[var(--accent-fg)] hover:opacity-90"
                                : "surface-card ink-secondary hover:ink-primary"
                            }`}
                          >
                            <Search className="w-3 h-3" />
                            <span>Tìm</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Lane Player Rows (scrolls inside the column when long) */}
                    <div className="max-h-[520px] overflow-y-auto overscroll-contain">
                      {visibleEntries.length === 0 ? (
                        <div className="px-4 py-6 text-center text-[12px] ink-muted">
                          Không còn cầu thủ nào ở tuyến {lane.labelVi.toLowerCase()} trong mùa{" "}
                          {activeSeason.label}.
                        </div>
                      ) : (
                        visibleEntries.map((entry) => {
                          const isInactive =
                            entry.isExcluded ||
                            entry.contractStatus === "expired";
                          const contractBadge = getContractBadgeMeta(
                            entry.contractStatus,
                            entry.isSimulated,
                            entry.expiryYear,
                            dark
                          );
                          const hgBadge = getHgBadgeMeta(
                            entry.homeGrownStatus,
                            dark
                          );
                          const paLabel = formatPotentialBadge(entry.pa).label;

                          return (
                            <div
                              key={`${entry.refKey}-${entry.isSimulated ? "sim" : "sq"}`}
                              onContextMenu={
                                entry.refKey
                                  ? (e) =>
                                      personMenu.open(e, {
                                        refKey: entry.refKey,
                                        name: entry.name,
                                        uid: entry.uid,
                                        kind: "player",
                                        ...(entry.isSimulated
                                          ? { clubName: entry.clubName }
                                          : { isMine: true }),
                                      })
                                  : undefined
                              }
                              className={`row-zebra row-interactive px-3 py-2 flex items-center justify-between gap-2 transition ${
                                isInactive ? "opacity-55" : ""
                              } ${
                                entry.isSimulated
                                  ? "bg-accent-soft"
                                  : ""
                              }`}
                            >
                              {/* Player Left Info */}
                              <button
                                type="button"
                                onClick={() => handleOpenEntry(entry)}
                                className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
                              >
                                <GameAvatar
                                  uid={entry.uid}
                                  refKey={entry.refKey}
                                  name={entry.name}
                                  kind="person"
                                  size="xs"
                                  dark={dark}
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span
                                      className={`text-[12.5px] font-bold truncate group-hover:text-accent transition ${
                                        entry.isExcluded
                                          ? "line-through ink-muted"
                                          : "ink-primary"
                                      }`}
                                    >
                                      {entry.name}
                                    </span>
                                    {entry.projectedAge !== null && (
                                      <span
                                        title={
                                          entry.ageBand === "veteran"
                                            ? `Lão tướng dự kiến (${entry.projectedAge} tuổi)`
                                            : entry.ageBand === "youth"
                                            ? `Cầu thủ trẻ (${entry.projectedAge} tuổi)`
                                            : `Độ tuổi đỉnh cao (${entry.projectedAge} tuổi)`
                                        }
                                        className={`px-1.5 py-0.2 rounded text-[10px] font-bold tabular-nums shrink-0 ${getAgePillClass(
                                          entry.ageBand,
                                          dark
                                        )}`}
                                      >
                                        {entry.projectedAge}t
                                      </span>
                                    )}
                                    {hgBadge && (
                                      <span
                                        title={hgBadge.title}
                                        className={`px-1 py-0.2 rounded text-[9.5px] font-bold shrink-0 ${hgBadge.className}`}
                                      >
                                        {hgBadge.label}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10.5px] ink-muted tabular-nums">
                                    <span className="font-semibold ink-secondary">
                                      {entry.position || line}
                                    </span>
                                    <span>·</span>
                                    <span>
                                      CA{" "}
                                      <strong className="ink-primary">
                                        {entry.ca || "—"}
                                      </strong>
                                      /{paLabel}
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${contractBadge.className}`}
                                    >
                                      {contractBadge.label}
                                    </span>
                                  </div>
                                </div>
                              </button>

                              {/* Row Simulation Action: Thử bán / Giữ or Gỡ Shortlist */}
                              <div className="shrink-0">
                                {entry.isSimulated ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      entry.sourceScanItem &&
                                      toggleShortlistTarget(entry.sourceScanItem)
                                    }
                                    title="Gỡ mục tiêu này khỏi mô phỏng"
                                    className={`inline-flex items-center gap-1 h-6 px-2 rounded-lg text-[10.5px] font-bold transition cursor-pointer ${
                                      dark
                                        ? "bg-rose-500/18 text-rose-300 hover:bg-rose-500/28"
                                        : "bg-rose-500/14 text-rose-700 hover:bg-rose-500/22"
                                    }`}
                                  >
                                    <X className="w-3 h-3" />
                                    <span className="xl:hidden 2xl:inline">Gỡ</span>
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      toggleExcludePlayer(entry.refKey)
                                    }
                                    title={
                                      entry.isExcluded
                                        ? "Hoàn tác — giữ lại cầu thủ trong mô phỏng"
                                        : "Mô phỏng bán / thanh lý cầu thủ này"
                                    }
                                    className={`inline-flex items-center gap-1 h-6 px-2 rounded-lg text-[10.5px] font-bold transition cursor-pointer ${
                                      entry.isExcluded
                                        ? "bg-accent-soft text-accent hover:brightness-110"
                                        : "surface-elevated ink-secondary hover:ink-primary"
                                    }`}
                                  >
                                    {entry.isExcluded ? (
                                      <>
                                        <UserPlus className="w-3 h-3" />
                                        <span className="xl:hidden 2xl:inline">Giữ</span>
                                      </>
                                    ) : (
                                      <>
                                        <UserMinus className="w-3 h-3" />
                                        <span className="xl:hidden 2xl:inline">Thử bán</span>
                                      </>
                                    )}
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* FULL-WIDTH (collapsible): Built-in Shortlist Simulator.
            Data source: the active human manager's in-game FM27 player
            shortlists, read via GET /api/shortlists?kind=player&index=N
            (bridgeApi.getShortlists). */}
        <div className="surface-card rounded-2xl overflow-hidden flex flex-col min-w-0">
          <div className="surface-well px-3.5 py-3 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShortlistOpen((v) => !v)}
                aria-expanded={shortlistOpen}
                className="flex items-center gap-2 min-w-0 text-left cursor-pointer group"
              >
                <ChevronDown
                  className={`w-4 h-4 ink-muted shrink-0 transition-transform ${
                    shortlistOpen ? "" : "-rotate-90"
                  }`}
                />
                <div className="w-7 h-7 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
                  <Bookmark className="w-3.5 h-3.5" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-[13.5px] font-bold ink-primary truncate group-hover:text-accent transition">
                    Bộ mô phỏng Shortlist
                    <span className="ml-2 text-[11px] font-semibold ink-muted tabular-nums">
                      {shortlistItems.length} mục tiêu
                      {simulatedAdditions.length > 0
                        ? ` · đã chọn ${simulatedAdditions.length}`
                        : ""}
                    </span>
                  </h4>
                  <p className="text-[11px] ink-muted truncate">
                    Lấy từ Shortlist cầu thủ trong FM27 — tích chọn mục tiêu để thả vào đội hình 3 mùa
                  </p>
                </div>
              </button>

              <button
                type="button"
                disabled={!connected || loadingShortlist}
                onClick={() => void loadShortlist(selectedShortlistIdx)}
                title="Tải lại danh sách Shortlist từ FM27"
                className="btn-tonal inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold shrink-0 cursor-pointer disabled:opacity-45"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${
                    loadingShortlist ? "animate-spin" : ""
                  }`}
                />
                Làm mới
              </button>
            </div>
            {shortlistOpen && (
              <div className="flex flex-wrap items-center gap-2">
                {/* Shortlist selector when multiple shortlists exist */}
                {shortlists.length > 1 && (
                  <AppSelect
                    value={String(selectedShortlistIdx ?? shortlists[0]?.index ?? 0)}
                    onChange={(v) => {
                      const nextIdx = Number(v);
                      setSelectedShortlistIdx(nextIdx);
                      void loadShortlist(nextIdx);
                    }}
                    aria-label="Chọn danh sách Shortlist"
                    options={shortlists.map((sl) => ({
                      value: String(sl.index),
                      label: `${sl.name} (${sl.countText || "—"})`,
                    }))}
                    className="surface-card h-8 px-2.5 rounded-lg text-[12px] font-semibold ink-primary focus:outline-none max-w-[260px]"
                  />
                )}

                {/* Quick Search */}
                <div className="surface-card flex items-center h-8 px-2.5 rounded-lg flex-1 min-w-[200px] max-w-[360px]">
                  <Search className="w-3.5 h-3.5 ink-muted shrink-0 mr-2" />
                  <input
                    type="text"
                    value={shortlistSearch}
                    onChange={(e) => setShortlistSearch(e.target.value)}
                    placeholder="Lọc tên, vị trí, CLB..."
                    className="w-full bg-transparent text-[12px] ink-primary placeholder:text-[var(--ink-muted)] focus:outline-none"
                  />
                  {shortlistSearch && (
                    <button
                      type="button"
                      onClick={() => setShortlistSearch("")}
                      aria-label="Xóa lọc Shortlist"
                      className="ink-muted hover:ink-primary cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Line Filter */}
                <div className="flex flex-wrap items-center gap-1">
                  {(["all", ...PLANNER_LINES] as const).map((lineOpt) => {
                    const active = shortlistLineFilter === lineOpt;
                    return (
                      <button
                        key={lineOpt}
                        type="button"
                        onClick={() => setShortlistLineFilter(lineOpt)}
                        className={`h-7 px-2.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
                          active
                            ? "bg-accent-soft text-accent"
                            : "surface-elevated ink-secondary hover:ink-primary"
                        }`}
                      >
                        {lineOpt === "all"
                          ? "Tất cả"
                          : PLANNER_LINE_LABELS_VI[lineOpt]}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Active Simulated Shortlist Chips (always visible, even when collapsed) */}
          {simulatedAdditions.length > 0 && (
            <div className="px-3.5 py-2 bg-accent-soft flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] font-bold text-accent uppercase tracking-wider mr-0.5">
                Đã chọn ({simulatedAdditions.length}):
              </span>
              {simulatedAdditions.map((item) => (
                <button
                  key={item.refKey || item.uid}
                  type="button"
                  onClick={() => toggleShortlistTarget(item)}
                  className="surface-card inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ink-primary hover:brightness-105 cursor-pointer"
                >
                  <span className="truncate max-w-[120px]">{item.name}</span>
                  <X className="w-3 h-3 ink-muted" />
                </button>
              ))}
            </div>
          )}

          {/* Shortlist Candidate List */}
          {shortlistOpen && (
          <div className="max-h-[420px] overflow-y-auto overscroll-contain">
            {!connected ? (
              <div className="px-4 py-8 flex flex-col items-center text-center gap-2">
                <WifiOff className="w-6 h-6 ink-muted opacity-75" />
                <p className="text-[12.5px] font-bold ink-primary">
                  Chưa kết nối FM27 Bridge
                </p>
                <p className="text-[11.5px] ink-muted">
                  Kết nối game để tải Shortlist thực tế và mô phỏng trực tiếp tác động lên Best XI & quỹ lương.
                </p>
              </div>
            ) : loadingShortlist ? (
              <div className="px-4 py-8 flex flex-col items-center gap-2">
                <Loader2 className="w-5 h-5 text-accent animate-spin" />
                <span className="text-[12px] ink-muted">
                  Đang tải danh sách Shortlist cầu thủ...
                </span>
              </div>
            ) : shortlistError ? (
              <div className="px-4 py-7 flex flex-col items-center text-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-400" />
                <p className="text-[12px] font-semibold ink-primary">
                  {shortlistError}
                </p>
                <button
                  type="button"
                  onClick={() => void loadShortlist(selectedShortlistIdx)}
                  className="btn-tonal h-7 px-3 rounded-lg text-[11.5px] cursor-pointer"
                >
                  Thử tải lại
                </button>
              </div>
            ) : filteredShortlistItems.length === 0 ? (
              <div className="px-4 py-7 flex flex-col items-center text-center gap-1.5">
                <Bookmark className="w-6 h-6 ink-muted opacity-65" />
                <p className="text-[12.5px] font-bold ink-primary">
                  {shortlistItems.length === 0
                    ? "Shortlist cầu thủ trong FM27 đang trống"
                    : "Không có mục tiêu khớp bộ lọc"}
                </p>
                {shortlistItems.length === 0 ? (
                  <p className="text-[11.5px] ink-muted max-w-xl">
                    Danh sách này đọc trực tiếp từ Shortlist cầu thủ của HLV
                    bạn đang điều khiển trong FM27
                    {shortlists.length > 0
                      ? ` (danh sách "${
                          shortlists.find(
                            (sl) => sl.index === selectedShortlistIdx
                          )?.name ?? shortlists[0].name
                        }")`
                      : ""}
                    . Thêm cầu thủ vào Shortlist trong FM27 (hồ sơ cầu thủ →
                    Theo dõi / Thêm vào Shortlist), sau đó nhấn &ldquo;Làm
                    mới&rdquo; để mô phỏng họ trong đội hình 3 mùa. Cầu thủ đã
                    có trong đội hình sẽ được tự động ẩn.
                  </p>
                ) : (
                  <p className="text-[11.5px] ink-muted">
                    Thử xóa từ khóa hoặc chuyển tuyến vị trí để xem thêm mục
                    tiêu.
                  </p>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3">
                {filteredShortlistItems.map((item) => {
                  const itemKey = item.refKey || `uid_${item.uid}`;
                  const isPicked = Boolean(selectedShortlistMap[itemKey]);
                  const itemLine = classifyPlannerLine(item.position, false);
                  const weeklyWage = parseWeeklyWageAmount(item.wage);
                  const paLabel =
                    typeof item.pa === "number" && item.pa !== 0
                      ? formatPotentialBadge(item.pa).label
                      : "—";

                  return (
                    <div
                      key={itemKey}
                      onContextMenu={
                        item.refKey
                          ? (e) =>
                              personMenu.open(e, {
                                refKey: item.refKey,
                                name: item.name,
                                uid: item.uid,
                                clubName: item.clubName,
                                kind: item.kind === "staff" ? "staff" : "player",
                              })
                          : undefined
                      }
                      className={`row-zebra row-interactive px-3 py-2.5 flex items-center gap-2.5 transition ${
                        isPicked ? "bg-accent-soft" : ""
                      }`}
                    >
                      {/* Tick Button */}
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isPicked}
                        aria-label={`Chọn ${item.name} vào mô phỏng`}
                        onClick={() => toggleShortlistTarget(item)}
                        className={`w-5 h-5 rounded-md inline-flex items-center justify-center shrink-0 transition cursor-pointer ${
                          isPicked
                            ? "bg-accent"
                            : "surface-elevated ink-muted hover:ink-primary"
                        }`}
                      >
                        {isPicked ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Plus className="w-3 h-3" />
                        )}
                      </button>

                      {/* Candidate Info */}
                      <button
                        type="button"
                        onClick={() => toggleShortlistTarget(item)}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <GameAvatar
                          uid={item.uid}
                          refKey={item.refKey}
                          name={item.name}
                          kind="person"
                          size="xs"
                          dark={dark}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[12.5px] font-bold ink-primary truncate">
                              {item.name}
                            </span>
                            <span
                              className={`px-1.5 py-0.2 rounded text-[9.5px] font-bold shrink-0 ${getLineAccentBadgeClass(
                                itemLine,
                                dark
                              )}`}
                            >
                              {item.position || itemLine}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] ink-muted tabular-nums mt-0.5">
                            <span>
                              CA{" "}
                              <strong className="ink-primary">
                                {item.ca ?? "—"}
                              </strong>
                              /{paLabel}
                            </span>
                            {typeof item.age === "number" && item.age > 0 && (
                              <>
                                <span>·</span>
                                <span>{item.age}t</span>
                              </>
                            )}
                            {weeklyWage > 0 && (
                              <>
                                <span>·</span>
                                <span>
                                  {formatPlannerWage(
                                    weeklyWage,
                                    currencySymbol,
                                    wagePeriod
                                  )}
                                </span>
                              </>
                            )}
                          </div>
                          {item.clubName && (
                            <div className="text-[10.5px] ink-muted truncate mt-0.2">
                              {item.clubName}
                            </div>
                          )}
                        </div>
                      </button>

                      {/* Optional Open Profile Action */}
                      {onOpenRef && item.refKey && (
                        <button
                          type="button"
                          onClick={() =>
                            onOpenRef(item.refKey, item.name, item.uid)
                          }
                          title={`Mở hồ sơ ${item.name}`}
                          className="btn-ghost w-6 h-6 rounded-md inline-flex items-center justify-center shrink-0 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default SquadPlannerPanel;
