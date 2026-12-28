import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Minus,
  Radar,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import type {
  DevSnapshot,
  RamClubFinancesResponse,
  RamPersonIntelResponse,
  SquadPlayer,
  WagePeriod,
} from "../types";
import { bridgeApi } from "../api";
import {
  evaluateLoanArmy,
  extractActiveLoanContract,
  type LoaneeEvaluation,
  type LoaneeStatus,
} from "../utils/loanArmy";
import { formatWageByPeriod } from "../utils/displayUnits";
import { formatIsoDateDisplay, formatPotentialBadge } from "../utils/fieldMeta";
import { matchesQuery } from "../utils/text";
import { GameAvatar } from "./GameAvatar";
import { usePersonContextMenu } from "./context/PersonContextMenu";

export interface LoanArmyPanelProps {
  loanees: SquadPlayer[];
  devSnapshots: DevSnapshot[];
  saveGuid: string | number;
  dark: boolean;
  connected: boolean;
  currencySymbol: string;
  wagePeriod?: WagePeriod;
  onOpenPlayer: (p: SquadPlayer) => void;
  onOpenClub?: (refKey: string, name: string, uid?: number) => void;
  onRefreshLoanees?: () => void;
}

type LoanFilter = "all" | LoaneeStatus;

function formatSignedNumber(n: number, decimals = 0): string {
  const formatted =
    decimals > 0 ? Math.abs(n).toFixed(decimals) : String(Math.abs(n));
  if (n > 0) return `+${formatted}`;
  if (n < 0) return `−${formatted}`;
  return decimals > 0 ? (0).toFixed(decimals) : "0";
}

function getFacilityTone(rating: number, dark: boolean): {
  barClass: string;
  textClass: string;
  label: string;
} {
  if (rating >= 16) {
    return {
      barClass: "bg-emerald-500",
      textClass: dark ? "text-emerald-300" : "text-emerald-700",
      label: "Xuất sắc",
    };
  }
  if (rating >= 14) {
    return {
      barClass: "bg-sky-500",
      textClass: dark ? "text-sky-300" : "text-sky-700",
      label: "Tốt",
    };
  }
  if (rating >= 12) {
    return {
      barClass: "bg-amber-500",
      textClass: dark ? "text-amber-300" : "text-amber-700",
      label: "Trung bình",
    };
  }
  return {
    barClass: "bg-rose-500",
    textClass: dark ? "text-rose-300" : "text-rose-600",
    label: "Kém",
  };
}

function getStatusBadge(
  status: LoaneeStatus,
  dark: boolean
): { label: string; className: string } {
  switch (status) {
    case "recall_recommended":
      return {
        label: "Nên gọi về",
        className: dark
          ? "bg-rose-500/20 text-rose-300"
          : "bg-rose-500/15 text-rose-700",
      };
    case "warning":
      return {
        label: "Cảnh báo",
        className: dark
          ? "bg-amber-500/20 text-amber-300"
          : "bg-amber-500/15 text-amber-700",
      };
    case "thriving":
      return {
        label: "Tiến bộ tốt",
        className: dark
          ? "bg-emerald-500/20 text-emerald-300"
          : "bg-emerald-500/15 text-emerald-700",
      };
    case "steady":
    default:
      return {
        label: "Ổn định",
        className: dark
          ? "bg-white/[0.08] text-slate-300"
          : "bg-slate-900/[0.07] text-slate-600",
      };
  }
}

function getDeltaPillClass(delta: number | null, dark: boolean): string {
  if (delta === null) {
    return dark
      ? "bg-white/[0.06] text-slate-400"
      : "bg-slate-900/[0.06] text-slate-500";
  }
  if (delta > 0) {
    return dark
      ? "bg-emerald-500/20 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (delta < 0) {
    return dark
      ? "bg-rose-500/20 text-rose-300"
      : "bg-rose-500/15 text-rose-700";
  }
  return dark
    ? "bg-white/[0.07] text-slate-300"
    : "bg-slate-900/[0.07] text-slate-600";
}

export const LoanArmyPanel: React.FC<LoanArmyPanelProps> = ({
  loanees,
  devSnapshots,
  saveGuid,
  dark,
  connected,
  currencySymbol,
  wagePeriod = "weekly",
  onOpenPlayer,
  onOpenClub,
  onRefreshLoanees,
}) => {
  const personMenu = usePersonContextMenu();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<LoanFilter>("all");
  const [intelByRefKey, setIntelByRefKey] = useState<
    Record<string, RamPersonIntelResponse>
  >({});
  const [clubFinancesByUid, setClubFinancesByUid] = useState<
    Record<number, RamClubFinancesResponse>
  >({});
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<{
    done: number;
    total: number;
    phase: "intel" | "clubs";
  } | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [lastScannedStats, setLastScannedStats] = useState<{
    players: number;
    clubs: number;
  } | null>(null);

  const scanTokenRef = useRef(0);
  const autoScannedKeyRef = useRef<string>("");

  const runRamEnrichment = useCallback(
    async (targetLoanees: SquadPlayer[], force = false) => {
      if (!connected || targetLoanees.length === 0) return;

      const token = ++scanTokenRef.current;
      setScanning(true);
      setScanError(null);
      setScanProgress({ done: 0, total: targetLoanees.length, phase: "intel" });

      try {
        const nextIntel: Record<string, RamPersonIntelResponse> = force
          ? {}
          : { ...intelByRefKey };

        const toFetchIntel = force
          ? targetLoanees
          : targetLoanees.filter((p) => !nextIntel[p.refKey]);

        // Fetch person intel in bounded batches to keep Bridge responsive
        const BATCH_SIZE = 6;
        let completed = targetLoanees.length - toFetchIntel.length;

        for (let i = 0; i < toFetchIntel.length; i += BATCH_SIZE) {
          if (scanTokenRef.current !== token) return;
          const batch = toFetchIntel.slice(i, i + BATCH_SIZE);
          const results = await Promise.allSettled(
            batch.map((p) =>
              bridgeApi.getRamPersonIntel({
                refKey: p.refKey,
                uid: p.uid > 0 ? p.uid : undefined,
              })
            )
          );
          if (scanTokenRef.current !== token) return;

          results.forEach((res, idx) => {
            const p = batch[idx];
            if (res.status === "fulfilled" && res.value && res.value.ok !== false) {
              nextIntel[p.refKey] = res.value;
            }
          });

          completed += batch.length;
          setScanProgress({
            done: Math.min(completed, targetLoanees.length),
            total: targetLoanees.length,
            phase: "intel",
          });
        }

        if (scanTokenRef.current !== token) return;
        setIntelByRefKey(nextIntel);

        // Deduplicate borrowing club UIDs across all loanees
        const uniqueClubUids = new Set<number>();
        for (const p of targetLoanees) {
          const intel = nextIntel[p.refKey];
          const contract = extractActiveLoanContract(intel);
          if (
            typeof contract?.clubUid === "number" &&
            Number.isFinite(contract.clubUid) &&
            contract.clubUid > 0
          ) {
            uniqueClubUids.add(Math.trunc(contract.clubUid));
          }
        }

        const nextClubFinances: Record<number, RamClubFinancesResponse> = force
          ? {}
          : { ...clubFinancesByUid };

        const clubUidsToFetch = Array.from(uniqueClubUids).filter(
          (uid) => force || !nextClubFinances[uid]
        );

        if (clubUidsToFetch.length > 0) {
          setScanProgress({
            done: 0,
            total: clubUidsToFetch.length,
            phase: "clubs",
          });

          let clubDone = 0;
          for (let i = 0; i < clubUidsToFetch.length; i += BATCH_SIZE) {
            if (scanTokenRef.current !== token) return;
            const batch = clubUidsToFetch.slice(i, i + BATCH_SIZE);
            const results = await Promise.allSettled(
              batch.map((uid) => bridgeApi.getRamClubFinances({ uid }))
            );
            if (scanTokenRef.current !== token) return;

            results.forEach((res, idx) => {
              const uid = batch[idx];
              if (res.status === "fulfilled" && res.value && res.value.ok !== false) {
                nextClubFinances[uid] = res.value;
              }
            });

            clubDone += batch.length;
            setScanProgress({
              done: Math.min(clubDone, clubUidsToFetch.length),
              total: clubUidsToFetch.length,
              phase: "clubs",
            });
          }
        }

        if (scanTokenRef.current !== token) return;
        setClubFinancesByUid(nextClubFinances);
        setLastScannedStats({
          players: Object.keys(nextIntel).length,
          clubs: uniqueClubUids.size,
        });
      } catch (err) {
        if (scanTokenRef.current !== token) return;
        setScanError(
          err instanceof Error
            ? err.message
            : "Không thể quét CLB đang mượn."
        );
      } finally {
        if (scanTokenRef.current === token) {
          setScanning(false);
          setScanProgress(null);
        }
      }
    },
    [connected, intelByRefKey, clubFinancesByUid]
  );

  // Auto-enrich once per distinct save + loanee set when connected
  useEffect(() => {
    if (!connected || loanees.length === 0) return;
    const key = `${saveGuid}::${loanees.map((l) => l.uid).sort((a, b) => a - b).join(",")}`;
    if (autoScannedKeyRef.current === key) return;
    autoScannedKeyRef.current = key;
    void runRamEnrichment(loanees, false);
  }, [connected, loanees, saveGuid, runRamEnrichment]);

  // Cancel any in-flight scan on unmount
  useEffect(() => {
    return () => {
      scanTokenRef.current += 1;
    };
  }, []);

  const evaluation = useMemo(
    () =>
      evaluateLoanArmy({
        loanees,
        devSnapshots,
        saveGuid,
        intelByRefKey,
        clubFinancesByUid,
      }),
    [loanees, devSnapshots, saveGuid, intelByRefKey, clubFinancesByUid]
  );

  const steadyCount = useMemo(
    () => evaluation.rows.filter((r) => r.status === "steady").length,
    [evaluation.rows]
  );

  const filteredRows = useMemo<LoaneeEvaluation[]>(() => {
    const q = search.trim();
    return evaluation.rows.filter((row) => {
      if (statusFilter !== "all" && row.status !== statusFilter) return false;
      if (q) {
        const hay = `${row.player.name} ${row.player.position} ${row.recommendation} ${row.alerts.join(" ")} ${row.loanClubUid ?? ""}`;
        if (!matchesQuery(hay, q)) return false;
      }
      return true;
    });
  }, [evaluation.rows, search, statusFilter]);

  const filterPills: Array<{
    id: LoanFilter;
    label: string;
    count: number;
  }> = [
    { id: "all", label: "Tất cả", count: evaluation.rows.length },
    {
      id: "recall_recommended",
      label: "Nên gọi về",
      count: evaluation.recallCount,
    },
    { id: "warning", label: "Cảnh báo", count: evaluation.warningCount },
    { id: "thriving", label: "Tiến bộ", count: evaluation.thrivingCount },
    { id: "steady", label: "Ổn định", count: steadyCount },
  ];

  return (
    <div className="space-y-3 animate-enter min-w-0">
      {/* =================================================================
          HEADER & RAM ENRICHMENT CONTROLS
         ================================================================= */}
      <div className="surface-card rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
            <Radar className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] font-bold ink-primary tracking-tight">
                Trung tâm Quản lý Cho mượn (Loan Army Hub)
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[11px] font-bold tabular-nums">
                {loanees.length} cầu thủ
              </span>
              {lastScannedStats && !scanning && (
                <span className="surface-elevated inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ink-secondary tabular-nums">
                  <Building2 className="w-3 h-3 text-accent shrink-0" />
                  Đã quét {lastScannedStats.players} hồ sơ · {lastScannedStats.clubs} CLB mượn
                </span>
              )}
            </div>
            <p className="text-[11.5px] ink-muted mt-0.5">
              Theo dõi biến động ΔCA, cơ sở tập luyện (/20) của CLB mượn và cảnh báo gọi về kịp thời.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onRefreshLoanees && (
            <button
              type="button"
              disabled={!connected || scanning}
              onClick={onRefreshLoanees}
              className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-[12px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Làm mới danh sách
            </button>
          )}
          <button
            type="button"
            disabled={!connected || loanees.length === 0 || scanning}
            onClick={() => void runRamEnrichment(loanees, true)}
            className="btn-primary inline-flex items-center gap-1.5 h-8 px-3.5 rounded-xl text-[12px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {scanning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Radar className="w-3.5 h-3.5" />
            )}
            {scanning && scanProgress
              ? scanProgress.phase === "intel"
                ? `Đang quét cầu thủ (${scanProgress.done}/${scanProgress.total})...`
                : `Đang đọc cơ sở CLB (${scanProgress.done}/${scanProgress.total})...`
              : "Quét CLB đang mượn"}
          </button>
        </div>
      </div>

      {scanError && (
        <div
          className={`rounded-xl px-3.5 py-2.5 text-[12px] flex items-center gap-2 ${
            dark
              ? "bg-rose-500/15 text-rose-300"
              : "bg-rose-500/12 text-rose-700"
          }`}
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{scanError}</span>
        </div>
      )}

      {/* =================================================================
          4 KPI SUMMARY CARDS
         ================================================================= */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {/* KPI 1: Total Loanees */}
        <button
          type="button"
          onClick={() => setStatusFilter("all")}
          className="surface-card surface-card-interactive rounded-2xl px-3.5 py-3 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
              Tổng cầu thủ cho mượn
            </span>
            <span className="w-6 h-6 rounded-lg bg-accent-soft text-accent inline-flex items-center justify-center">
              <Users className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-[20px] font-extrabold ink-primary tabular-nums leading-none">
              {evaluation.rows.length}
            </span>
            <span className="text-[11px] font-semibold ink-muted">cầu thủ</span>
          </div>
          <div className="mt-1.5 text-[11px] ink-muted tabular-nums">
            TB ΔCA:{" "}
            <span
              className={`font-bold ${
                evaluation.avgDeltaCa > 0
                  ? dark
                    ? "text-emerald-300"
                    : "text-emerald-700"
                  : evaluation.avgDeltaCa < 0
                  ? dark
                    ? "text-rose-300"
                    : "text-rose-600"
                  : "ink-secondary"
              }`}
            >
              {formatSignedNumber(evaluation.avgDeltaCa, 1)} CA
            </span>
          </div>
        </button>

        {/* KPI 2: Thriving */}
        <button
          type="button"
          onClick={() => setStatusFilter("thriving")}
          className="surface-card surface-card-interactive rounded-2xl px-3.5 py-3 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
              Đang tiến bộ tốt
            </span>
            <span
              className={`w-6 h-6 rounded-lg inline-flex items-center justify-center ${
                dark
                  ? "bg-emerald-500/16 text-emerald-300"
                  : "bg-emerald-500/14 text-emerald-700"
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-[20px] font-extrabold tabular-nums leading-none ${
                dark ? "text-emerald-300" : "text-emerald-700"
              }`}
            >
              {evaluation.thrivingCount}
            </span>
            <span className="text-[11px] font-semibold ink-muted">
              đạt kỳ vọng
            </span>
          </div>
          <div className="mt-1.5 text-[11px] ink-muted">
            Giữ tiếp để tối ưu tăng trưởng CA
          </div>
        </button>

        {/* KPI 3: Warning */}
        <button
          type="button"
          onClick={() => setStatusFilter("warning")}
          className="surface-card surface-card-interactive rounded-2xl px-3.5 py-3 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
              Cảnh báo cơ sở / phong độ
            </span>
            <span
              className={`w-6 h-6 rounded-lg inline-flex items-center justify-center ${
                dark
                  ? "bg-amber-500/16 text-amber-300"
                  : "bg-amber-500/15 text-amber-700"
              }`}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-[20px] font-extrabold tabular-nums leading-none ${
                dark ? "text-amber-300" : "text-amber-700"
              }`}
            >
              {evaluation.warningCount}
            </span>
            <span className="text-[11px] font-semibold ink-muted">
              cần theo dõi
            </span>
          </div>
          <div className="mt-1.5 text-[11px] ink-muted">
            Chậm tăng CA, chấn thương nhẹ / tinh thần thấp
          </div>
        </button>

        {/* KPI 4: Recall Recommended */}
        <button
          type="button"
          onClick={() => setStatusFilter("recall_recommended")}
          className="surface-card surface-card-interactive rounded-2xl px-3.5 py-3 text-left cursor-pointer"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
              Đề xuất gọi về
            </span>
            <span
              className={`w-6 h-6 rounded-lg inline-flex items-center justify-center ${
                dark
                  ? "bg-rose-500/16 text-rose-300"
                  : "bg-rose-500/14 text-rose-700"
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-[20px] font-extrabold tabular-nums leading-none ${
                evaluation.recallCount > 0
                  ? dark
                    ? "text-rose-300"
                    : "text-rose-600"
                  : "ink-primary"
              }`}
            >
              {evaluation.recallCount}
            </span>
            <span className="text-[11px] font-semibold ink-muted">
              ưu tiên xử lý
            </span>
          </div>
          <div className="mt-1.5 text-[11px] ink-muted">
            Tập luyện kém (&lt;12/20) hoặc chấn thương dài hạn
          </div>
        </button>
      </div>

      {/* =================================================================
          SEARCH & FILTER PILLS BAR
         ================================================================= */}
      <div className="surface-card rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          <div className="surface-well relative flex items-center rounded-xl h-8 px-2.5 w-full sm:w-60 shrink-0">
            <Search className="w-3.5 h-3.5 ink-muted shrink-0 mr-2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm cầu thủ, vị trí, cảnh báo..."
              className="w-full bg-transparent text-[12px] ink-primary placeholder:text-[var(--ink-muted)] focus:outline-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch("")}
                aria-label="Xóa tìm kiếm"
                className="p-0.5 rounded-md ink-muted hover:ink-primary cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1">
            {filterPills.map((pill) => {
              const active = statusFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStatusFilter(pill.id)}
                  className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer ${
                    active
                      ? "bg-accent-soft text-accent"
                      : "surface-elevated ink-secondary hover:ink-primary"
                  }`}
                >
                  <span>{pill.label}</span>
                  <span className="text-[10.5px] opacity-80 tabular-nums">
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* =================================================================
          LOAN ARMY DATA TABLE
         ================================================================= */}
      {loanees.length === 0 ? (
        <div className="surface-card rounded-2xl px-6 py-10 flex flex-col items-center text-center gap-2.5">
          <div className="w-11 h-11 rounded-2xl bg-accent-soft text-accent flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
          <h4 className="text-[14px] font-bold ink-primary">
            Chưa có cầu thủ đang cho mượn
          </h4>
          <p className="text-[12px] ink-secondary max-w-md">
            {connected
              ? "CLB hiện không có cầu thủ nào thuộc danh sách cho mượn. Khi bạn cho mượn tài năng trẻ, hệ thống sẽ tự động phân tích CA và cơ sở CLB mượn tại đây."
              : "Kết nối FM27 Bridge để tải danh sách cầu thủ cho mượn và quét cơ sở vật chất CLB đang mượn."}
          </p>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="surface-card rounded-2xl px-6 py-8 flex flex-col items-center text-center gap-2.5">
          <p className="text-[13px] font-semibold ink-primary">
            Không có cầu thủ cho mượn nào khớp bộ lọc hiện tại.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setStatusFilter("all");
            }}
            className="btn-tonal h-8 px-3 rounded-xl text-[12px] cursor-pointer"
          >
            Đặt lại bộ lọc
          </button>
        </div>
      ) : (
        <div className="surface-card rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="surface-well text-[11px] font-bold uppercase tracking-wider ink-muted">
                  <th className="py-2.5 pl-4 pr-3">Cầu thủ</th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap">
                    ΔCA / PA
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap">
                    Cơ sở tập luyện CLB mượn
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap">Hạn mượn</th>
                  <th className="py-2.5 pl-3 pr-4">Cảnh báo &amp; Gợi ý</th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => {
                  const p = row.player;
                  const paBadge = formatPotentialBadge(p.pa);
                  const statusBadge = getStatusBadge(row.status, dark);
                  const formattedWage = formatWageByPeriod(
                    p.wage,
                    currencySymbol,
                    wagePeriod
                  );
                  const facilityTone =
                    row.loanClubTrainingFacilities !== undefined
                      ? getFacilityTone(row.loanClubTrainingFacilities, dark)
                      : null;

                  const clubRefKey =
                    row.loanClubRefKey ??
                    (row.loanClubUid ? `c_${row.loanClubUid}` : undefined);

                  return (
                    <tr
                      key={p.refKey || p.uid}
                      onClick={() => onOpenPlayer(p)}
                      onContextMenu={
                        p.refKey
                          ? (e) =>
                              personMenu.open(e, {
                                refKey: p.refKey,
                                name: p.name,
                                uid: p.uid,
                                isMine: true,
                              })
                          : undefined
                      }
                      className="row-zebra row-interactive cursor-pointer"
                    >
                      {/* Column 1: Player Identity (Age, Position, CA/PA) */}
                      <td className="py-2.5 pl-4 pr-3">
                        <div className="flex items-center gap-2.5 min-w-[215px]">
                          <GameAvatar
                            uid={p.uid}
                            refKey={p.refKey}
                            name={p.name}
                            kind="person"
                            size="sm"
                            dark={dark}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[13px] font-bold ink-primary truncate">
                                {p.name}
                              </span>
                              {p.isNewgen && (
                                <span
                                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                                    dark
                                      ? "bg-violet-500/20 text-violet-300"
                                      : "bg-violet-500/14 text-violet-700"
                                  }`}
                                >
                                  <Sparkles className="w-2.5 h-2.5" />
                                  Newgen
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px] ink-muted mt-0.5 tabular-nums">
                              <span className="surface-elevated px-1.5 py-0.2 rounded text-[10.5px] font-semibold ink-secondary">
                                {p.position || "—"}
                              </span>
                              {typeof p.age === "number" && p.age > 0 && (
                                <span>{p.age}t</span>
                              )}
                              <span>
                                CA <strong className="ink-primary">{p.ca || "—"}</strong> / PA{" "}
                                <strong className="ink-secondary">{paBadge.label}</strong>
                              </span>
                              {formattedWage && (
                                <span className="opacity-80">· {formattedWage}</span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Column 2: ΔCA & PA Headroom */}
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        <div className="inline-flex flex-col items-center gap-0.5">
                          <span
                            className={`inline-flex items-center gap-0.5 px-2.5 py-0.5 rounded-full text-[12px] font-extrabold tabular-nums ${getDeltaPillClass(
                              row.deltaCa,
                              dark
                            )}`}
                          >
                            {row.deltaCa === null ? (
                              "Chưa mốc"
                            ) : row.deltaCa > 0 ? (
                              <>
                                <ArrowUpRight className="w-3.5 h-3.5" />
                                {formatSignedNumber(row.deltaCa)}
                              </>
                            ) : row.deltaCa < 0 ? (
                              <>
                                <ArrowDownRight className="w-3.5 h-3.5" />
                                {formatSignedNumber(row.deltaCa)}
                              </>
                            ) : (
                              <>
                                <Minus className="w-3 h-3" />0
                              </>
                            )}
                          </span>
                          <span className="text-[10.5px] font-semibold ink-muted tabular-nums">
                            {row.paHeadroom > 0
                              ? `Còn +${row.paHeadroom} PA`
                              : "Chạm trần PA"}
                          </span>
                        </div>
                      </td>

                      {/* Column 3: Borrowing Club Training Facilities (/20 + Color Bar) */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="min-w-[175px] space-y-1">
                          {row.loanClubTrainingFacilities !== undefined &&
                          facilityTone ? (
                            <>
                              <div className="flex items-center justify-between gap-2 text-[11.5px] tabular-nums">
                                <span
                                  className={`font-extrabold ${facilityTone.textClass}`}
                                >
                                  {row.loanClubTrainingFacilities}/20
                                  <span className="font-semibold opacity-85 ml-1">
                                    ({facilityTone.label})
                                  </span>
                                </span>
                                {row.loanClubYouthFacilities !== undefined && (
                                  <span className="text-[10.5px] ink-muted">
                                    Trẻ {row.loanClubYouthFacilities}/20
                                  </span>
                                )}
                              </div>
                              <div className="surface-well h-1.5 rounded-full overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${facilityTone.barClass}`}
                                  style={{
                                    width: `${Math.min(
                                      100,
                                      Math.max(
                                        5,
                                        (row.loanClubTrainingFacilities / 20) * 100
                                      )
                                    )}%`,
                                  }}
                                />
                              </div>
                            </>
                          ) : (
                            <span className="text-[11.5px] ink-muted">
                              {scanning
                                ? "Đang đọc..."
                                : "Chưa có dữ liệu CLB"}
                            </span>
                          )}

                          {clubRefKey && (
                            <div>
                              {onOpenClub ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenClub(
                                      clubRefKey,
                                      row.loanClubUid
                                        ? `CLB #${row.loanClubUid}`
                                        : clubRefKey,
                                      row.loanClubUid
                                    );
                                  }}
                                  className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-accent hover:underline cursor-pointer"
                                  title="Mở hồ sơ CLB đang mượn"
                                >
                                  <Building2 className="w-3 h-3 shrink-0" />
                                  <span>
                                    {row.loanClubUid
                                      ? `CLB #${row.loanClubUid}`
                                      : clubRefKey}
                                  </span>
                                  <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-80" />
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10.5px] font-medium ink-muted">
                                  <Building2 className="w-3 h-3 shrink-0" />
                                  {row.loanClubUid
                                    ? `CLB #${row.loanClubUid}`
                                    : clubRefKey}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Column 4: Loan Expiry */}
                      <td className="py-2.5 px-3 whitespace-nowrap tabular-nums">
                        {row.loanExpiryIso ? (
                          <div className="inline-flex items-center gap-1.5 text-[12px] font-semibold ink-primary">
                            <CalendarClock className="w-3.5 h-3.5 ink-muted shrink-0" />
                            <span>{formatIsoDateDisplay(row.loanExpiryIso)}</span>
                          </div>
                        ) : (
                          <span className="text-[11.5px] ink-muted">—</span>
                        )}
                      </td>

                      {/* Column 5: Alerts & Recommendation */}
                      <td className="py-2.5 pl-3 pr-4">
                        <div className="min-w-[230px] space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold shrink-0 ${statusBadge.className}`}
                            >
                              {row.status === "thriving" && (
                                <CheckCircle2 className="w-3 h-3" />
                              )}
                              {row.status === "recall_recommended" && (
                                <ShieldAlert className="w-3 h-3" />
                              )}
                              {row.status === "warning" && (
                                <AlertTriangle className="w-3 h-3" />
                              )}
                              {statusBadge.label}
                            </span>
                            <span className="text-[12px] font-semibold ink-primary">
                              {row.recommendation}
                            </span>
                          </div>
                          {row.alerts.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {row.alerts.map((alert, idx) => (
                                <span
                                  key={`${p.uid}-alert-${idx}`}
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10.5px] font-medium ${
                                    row.status === "recall_recommended"
                                      ? dark
                                        ? "bg-rose-500/14 text-rose-300"
                                        : "bg-rose-500/12 text-rose-700"
                                      : dark
                                      ? "bg-amber-500/14 text-amber-300"
                                      : "bg-amber-500/12 text-amber-700"
                                  }`}
                                >
                                  {alert}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};

export default LoanArmyPanel;
