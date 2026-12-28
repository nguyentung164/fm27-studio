import React, { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowDownRight,
  ArrowUp,
  ArrowUpRight,
  Calendar,
  Camera,
  History,
  Loader2,
  Minus,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import type { DevSnapshot, SquadPlayer } from "../types";
import {
  computeSquadGrowthLeaderboard,
  type SaveGuidInput,
  type SquadGrowthRow,
  type SquadGrowthTrend,
} from "../utils/squadGrowth";
import {
  formatIsoDateDisplay,
  formatPotentialBadge,
} from "../utils/fieldMeta";
import { matchesQuery } from "../utils/text";
import { GameAvatar } from "./GameAvatar";
import { usePersonContextMenu } from "./context/PersonContextMenu";

export interface SquadGrowthBoardProps {
  squad: SquadPlayer[];
  devSnapshots: DevSnapshot[];
  saveGuid: SaveGuidInput;
  gameDate?: string;
  dark: boolean;
  connected: boolean;
  autoSnapshotEnabled: boolean;
  onToggleAutoSnapshot: (next: boolean) => void;
  onCaptureSquadNow: () => void;
  capturing?: boolean;
  onOpenPlayer: (p: SquadPlayer) => void;
}

type TrendFilter = "all" | SquadGrowthTrend;
type SortKey = "deltaCa" | "currentCa" | "paHeadroom" | "age";
type SortDir = "desc" | "asc";

function formatSignedNumber(n: number, decimals = 0): string {
  const formatted =
    decimals > 0 ? Math.abs(n).toFixed(decimals) : String(Math.abs(n));
  if (n > 0) return `+${formatted}`;
  if (n < 0) return `−${formatted}`;
  return decimals > 0 ? (0).toFixed(decimals) : "0";
}

function getDeltaPillClass(delta: number, isNew: boolean, dark: boolean): string {
  if (isNew) {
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

function getHeadroomClass(headroom: number, dark: boolean): string {
  if (headroom >= 20) {
    return dark
      ? "bg-emerald-500/16 text-emerald-300"
      : "bg-emerald-500/14 text-emerald-700";
  }
  if (headroom >= 8) {
    return dark
      ? "bg-sky-500/16 text-sky-300"
      : "bg-sky-500/14 text-sky-700";
  }
  return dark
    ? "bg-white/[0.05] text-slate-400"
    : "bg-slate-900/[0.05] text-slate-500";
}

export const SquadGrowthBoard: React.FC<SquadGrowthBoardProps> = ({
  squad,
  devSnapshots,
  saveGuid,
  gameDate,
  dark,
  connected,
  autoSnapshotEnabled,
  onToggleAutoSnapshot,
  onCaptureSquadNow,
  capturing = false,
  onOpenPlayer,
}) => {
  const personMenu = usePersonContextMenu();
  const [search, setSearch] = useState("");
  const [trendFilter, setTrendFilter] = useState<TrendFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("deltaCa");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const summary = useMemo(
    () => computeSquadGrowthLeaderboard(squad, devSnapshots, saveGuid),
    [squad, devSnapshots, saveGuid]
  );

  const handleSortClick = (nextKey: SortKey) => {
    if (sortKey === nextKey) {
      setSortDir((prev) => (prev === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(nextKey);
      setSortDir(nextKey === "age" ? "asc" : "desc");
    }
  };

  const filteredRows = useMemo<SquadGrowthRow[]>(() => {
    const q = search.trim();
    const filtered = summary.rows.filter((row) => {
      if (trendFilter !== "all" && row.trend !== trendFilter) return false;
      if (q) {
        const hay = `${row.name} ${row.position} ${row.isNewgen ? "newgen" : ""}`;
        if (!matchesQuery(hay, q)) return false;
      }
      return true;
    });

    const mult = sortDir === "desc" ? -1 : 1;
    return [...filtered].sort((a, b) => {
      let diff = 0;
      if (sortKey === "deltaCa") {
        // Keep tracked rows ahead of "new" rows when sorting by deltaCa
        const aTracked = a.trend !== "new";
        const bTracked = b.trend !== "new";
        if (aTracked !== bTracked) return aTracked ? -1 : 1;
        diff = a.deltaCa - b.deltaCa;
      } else if (sortKey === "currentCa") {
        diff = a.currentCa - b.currentCa;
      } else if (sortKey === "paHeadroom") {
        diff = a.paHeadroom - b.paHeadroom;
      } else if (sortKey === "age") {
        const aAge = typeof a.age === "number" && a.age > 0 ? a.age : 999;
        const bAge = typeof b.age === "number" && b.age > 0 ? b.age : 999;
        diff = aAge - bAge;
      }
      if (diff !== 0) return diff * mult;
      if (b.currentCa !== a.currentCa) return b.currentCa - a.currentCa;
      return a.name.localeCompare(b.name, "vi", { sensitivity: "base" });
    });
  }, [summary.rows, search, trendFilter, sortKey, sortDir]);

  const filterPills: Array<{
    id: TrendFilter;
    label: string;
    count: number;
  }> = [
    { id: "all", label: "Tất cả", count: summary.totalSquadCount },
    { id: "rising", label: "Đang tăng", count: summary.risingCount },
    { id: "steady", label: "Ổn định", count: summary.steadyCount },
    { id: "declining", label: "Đang giảm", count: summary.decliningCount },
    { id: "new", label: "Chưa có mốc", count: summary.untrackedCount },
  ];

  const sortOptions: Array<{ id: SortKey; label: string }> = [
    { id: "deltaCa", label: "ΔCA" },
    { id: "currentCa", label: "CA hiện tại" },
    { id: "paHeadroom", label: "Tiềm năng PA-CA" },
    { id: "age", label: "Tuổi" },
  ];

  const dateRangeLabel = useMemo(() => {
    const dates = summary.distinctDates;
    if (dates.length === 0) return "Chưa chụp mốc nào";
    if (dates.length === 1) return formatIsoDateDisplay(dates[0]);
    return `${formatIsoDateDisplay(dates[0])} → ${formatIsoDateDisplay(
      dates[dates.length - 1]
    )}`;
  }, [summary.distinctDates]);

  const canCapture = connected && squad.length > 0 && !capturing;

  return (
    <div className="space-y-3 animate-enter min-w-0">
      {/* =================================================================
          TOP CONTROL STRIP (Title + Monthly Auto-Snapshot Toggle + Capture)
         ================================================================= */}
      <div className="surface-card rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
            <TrendingUp className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] font-bold ink-primary tracking-tight">
                Bảng theo dõi tăng trưởng đội hình
              </h3>
              <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[11px] font-bold tabular-nums">
                {summary.trackedCount}/{summary.totalSquadCount} đã theo dõi
              </span>
              {gameDate && (
                <span className="surface-elevated inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ink-secondary tabular-nums">
                  <Calendar className="w-3 h-3 text-accent shrink-0" />
                  {formatIsoDateDisplay(gameDate)}
                </span>
              )}
            </div>
            <p className="text-[11.5px] ink-muted mt-0.5">
              So sánh mốc gốc sớm nhất với CA/PA trực tiếp và các chỉ số 1–20 đã chụp của toàn đội.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Monthly Auto-Snapshot Toggle Switch */}
          <button
            type="button"
            role="switch"
            aria-checked={autoSnapshotEnabled}
            onClick={() => onToggleAutoSnapshot(!autoSnapshotEnabled)}
            title="Tự động lưu 1 mốc toàn đội mỗi khi sang tháng mới trong game"
            className="surface-elevated inline-flex items-center gap-2.5 h-8 px-3 rounded-xl text-[12px] font-semibold ink-primary transition hover:brightness-105 cursor-pointer"
          >
            <span
              className={`relative inline-flex w-8 h-4.5 rounded-full transition-colors duration-200 shrink-0 ${
                autoSnapshotEnabled
                  ? "bg-accent"
                  : dark
                  ? "bg-white/15"
                  : "bg-slate-900/18"
              }`}
            >
              <span
                className={`inline-block w-3.5 h-3.5 rounded-full bg-white shadow-sm transform transition-transform duration-200 mt-[2px] ${
                  autoSnapshotEnabled ? "translate-x-[16px]" : "translate-x-[2px]"
                }`}
              />
            </span>
            <span className="whitespace-nowrap">Tự động chụp hàng tháng</span>
          </button>

          {/* Primary Capture Squad Now Button */}
          <button
            type="button"
            disabled={!canCapture}
            onClick={onCaptureSquadNow}
            className="btn-primary inline-flex items-center gap-1.5 h-8 px-3.5 rounded-xl text-[12px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {capturing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Camera className="w-3.5 h-3.5" />
            )}
            {capturing ? "Đang chụp cả đội..." : "Chụp cả đội ngay"}
          </button>
        </div>
      </div>

      {/* =================================================================
          4 COMPACT KPI CARDS
         ================================================================= */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {/* KPI 1: Biggest Riser */}
        <button
          type="button"
          disabled={!summary.biggestRiser}
          onClick={() =>
            summary.biggestRiser && onOpenPlayer(summary.biggestRiser.player)
          }
          className={`surface-card rounded-2xl px-3.5 py-3 text-left transition ${
            summary.biggestRiser
              ? "surface-card-interactive cursor-pointer"
              : "cursor-default"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
              Tăng mạnh nhất
            </span>
            <span
              className={`w-6 h-6 rounded-lg inline-flex items-center justify-center ${
                dark
                  ? "bg-emerald-500/16 text-emerald-300"
                  : "bg-emerald-500/14 text-emerald-700"
              }`}
            >
              <ArrowUpRight className="w-3.5 h-3.5" />
            </span>
          </div>
          {summary.biggestRiser ? (
            <div className="mt-2 flex items-baseline justify-between gap-2 min-w-0">
              <span className="text-[14px] font-bold ink-primary truncate">
                {summary.biggestRiser.name}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11.5px] font-extrabold tabular-nums shrink-0 ${
                  dark
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-emerald-500/15 text-emerald-700"
                }`}
              >
                {formatSignedNumber(summary.biggestRiser.deltaCa)} CA
              </span>
            </div>
          ) : (
            <div className="mt-2 text-[13px] font-semibold ink-secondary">
              Chưa có cầu thủ tăng
            </div>
          )}
          <div className="mt-1 text-[11px] ink-muted tabular-nums truncate">
            {summary.biggestRiser
              ? `CA ${summary.biggestRiser.baselineCa ?? "—"} → ${
                  summary.biggestRiser.currentCa
                } · ${summary.biggestRiser.position || "—"}`
              : "Cần ít nhất 1 mốc gốc để so sánh"}
          </div>
        </button>

        {/* KPI 2: Biggest Faller */}
        <button
          type="button"
          disabled={!summary.biggestFaller}
          onClick={() =>
            summary.biggestFaller && onOpenPlayer(summary.biggestFaller.player)
          }
          className={`surface-card rounded-2xl px-3.5 py-3 text-left transition ${
            summary.biggestFaller
              ? "surface-card-interactive cursor-pointer"
              : "cursor-default"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
              Giảm nhiều nhất
            </span>
            <span
              className={`w-6 h-6 rounded-lg inline-flex items-center justify-center ${
                dark
                  ? "bg-rose-500/16 text-rose-300"
                  : "bg-rose-500/14 text-rose-700"
              }`}
            >
              <ArrowDownRight className="w-3.5 h-3.5" />
            </span>
          </div>
          {summary.biggestFaller ? (
            <div className="mt-2 flex items-baseline justify-between gap-2 min-w-0">
              <span className="text-[14px] font-bold ink-primary truncate">
                {summary.biggestFaller.name}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11.5px] font-extrabold tabular-nums shrink-0 ${
                  dark
                    ? "bg-rose-500/20 text-rose-300"
                    : "bg-rose-500/15 text-rose-700"
                }`}
              >
                {formatSignedNumber(summary.biggestFaller.deltaCa)} CA
              </span>
            </div>
          ) : (
            <div className="mt-2 text-[13px] font-semibold ink-secondary">
              Không ai sa sút
            </div>
          )}
          <div className="mt-1 text-[11px] ink-muted tabular-nums truncate">
            {summary.biggestFaller
              ? `CA ${summary.biggestFaller.baselineCa ?? "—"} → ${
                  summary.biggestFaller.currentCa
                } · ${summary.biggestFaller.age ?? "—"}t`
              : "Toàn đội đang giữ phong độ tốt"}
          </div>
        </button>

        {/* KPI 3: Average CA Delta */}
        <div className="surface-card rounded-2xl px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
              TB biến động CA
            </span>
            <span className="w-6 h-6 rounded-lg bg-accent-soft text-accent inline-flex items-center justify-center">
              {summary.avgCaDelta < 0 ? (
                <TrendingDown className="w-3.5 h-3.5" />
              ) : (
                <TrendingUp className="w-3.5 h-3.5" />
              )}
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span
              className={`text-[19px] font-extrabold tabular-nums leading-none ${
                summary.avgCaDelta > 0
                  ? dark
                    ? "text-emerald-300"
                    : "text-emerald-700"
                  : summary.avgCaDelta < 0
                  ? dark
                    ? "text-rose-300"
                    : "text-rose-600"
                  : "ink-primary"
              }`}
            >
              {formatSignedNumber(summary.avgCaDelta, 1)}
            </span>
            <span className="text-[11px] font-semibold ink-muted">CA / cầu thủ</span>
          </div>
          <div className="mt-1.5 text-[11px] ink-muted tabular-nums">
            {summary.risingCount} tăng · {summary.steadyCount} ổn định ·{" "}
            {summary.decliningCount} giảm
          </div>
        </div>

        {/* KPI 4: Distinct Saved Snapshot Dates */}
        <div className="surface-card rounded-2xl px-3.5 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
              Số mốc ngày đã lưu
            </span>
            <span
              className={`w-6 h-6 rounded-lg inline-flex items-center justify-center ${
                dark
                  ? "bg-sky-500/16 text-sky-300"
                  : "bg-sky-500/14 text-sky-700"
              }`}
            >
              <History className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-[19px] font-extrabold ink-primary tabular-nums leading-none">
              {summary.distinctDates.length}
            </span>
            <span className="text-[11px] font-semibold ink-muted">mốc thời gian</span>
          </div>
          <div className="mt-1.5 text-[11px] ink-muted tabular-nums truncate">
            {dateRangeLabel}
          </div>
        </div>
      </div>

      {/* =================================================================
          FILTER & SORT BAR
         ================================================================= */}
      <div className="surface-card rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          {/* Search Input */}
          <div className="surface-well relative flex items-center rounded-xl h-8 px-2.5 w-full sm:w-56 shrink-0">
            <Search className="w-3.5 h-3.5 ink-muted shrink-0 mr-2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên, vị trí, newgen..."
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

          {/* Trend Filter Pills */}
          <div className="flex flex-wrap items-center gap-1">
            {filterPills.map((pill) => {
              const active = trendFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setTrendFilter(pill.id)}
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

        {/* Sort Buttons */}
        <div className="flex flex-wrap items-center gap-1 shrink-0">
          <span className="text-[11px] font-semibold ink-muted mr-1">
            Sắp xếp:
          </span>
          {sortOptions.map((opt) => {
            const active = sortKey === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSortClick(opt.id)}
                className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer ${
                  active
                    ? "bg-accent-soft text-accent"
                    : "surface-well ink-secondary hover:ink-primary"
                }`}
              >
                <span>{opt.label}</span>
                {active &&
                  (sortDir === "desc" ? (
                    <ArrowDown className="w-3 h-3" />
                  ) : (
                    <ArrowUp className="w-3 h-3" />
                  ))}
              </button>
            );
          })}
        </div>
      </div>

      {/* =================================================================
          GROWTH LEADERBOARD TABLE
         ================================================================= */}
      {squad.length === 0 ? (
        <div className="surface-card rounded-2xl px-6 py-10 flex flex-col items-center text-center gap-2.5">
          <div className="w-11 h-11 rounded-2xl bg-accent-soft text-accent flex items-center justify-center">
            <Users className="w-5 h-5" />
          </div>
          <h4 className="text-[14px] font-bold ink-primary">
            Chưa có dữ liệu đội hình
          </h4>
          <p className="text-[12px] ink-secondary max-w-md">
            {connected
              ? "Đội hình hiện tại trống. Hãy tải lại đội bóng để theo dõi tiến độ tăng trưởng CA/PA."
              : "Kết nối FM27 Bridge và tải save game để bắt đầu chụp mốc và theo dõi tăng trưởng toàn đội."}
          </p>
        </div>
      ) : filteredRows.length === 0 ? (
        <div className="surface-card rounded-2xl px-6 py-8 flex flex-col items-center text-center gap-2.5">
          <p className="text-[13px] font-semibold ink-primary">
            Không tìm thấy cầu thủ phù hợp bộ lọc hiện tại.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setTrendFilter("all");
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
                  <th className="py-2.5 px-3 whitespace-nowrap">Mốc gốc</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">
                    CA hiện tại
                  </th>
                  <th className="py-2.5 px-3 text-center whitespace-nowrap">
                    Biến động ΔCA
                  </th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">
                    PA còn lại
                  </th>
                  <th className="py-2.5 px-3 whitespace-nowrap">
                    Thay đổi chỉ số nổi bật
                  </th>
                  <th className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
                    Số mốc
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredRows.map((row) => {
                  const paBadge = formatPotentialBadge(row.currentPa);
                  const isNew = row.trend === "new";

                  return (
                    <tr
                      key={row.refKey || row.uid}
                      onClick={() => onOpenPlayer(row.player)}
                      onContextMenu={(e) =>
                        personMenu.open(e, { refKey: row.refKey, name: row.name, uid: row.uid, isMine: true })
                      }
                      className="row-zebra row-interactive cursor-pointer"
                    >
                      {/* Player Identity */}
                      <td className="py-2.5 pl-4 pr-3">
                        <div className="flex items-center gap-2.5 min-w-[200px]">
                          <GameAvatar
                            uid={row.uid}
                            refKey={row.refKey}
                            name={row.name}
                            kind="person"
                            size="sm"
                            dark={dark}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[13px] font-bold ink-primary truncate">
                                {row.name}
                              </span>
                              {row.isNewgen && (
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
                            <div className="flex items-center gap-1.5 text-[11px] ink-muted mt-0.5">
                              <span className="surface-elevated px-1.5 py-0.2 rounded text-[10.5px] font-semibold ink-secondary">
                                {row.position || "—"}
                              </span>
                              {typeof row.age === "number" && row.age > 0 && (
                                <span className="tabular-nums">
                                  {row.age} tuổi
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Baseline Date & CA */}
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {row.baselineDate ? (
                          <div className="tabular-nums">
                            <div className="text-[12.5px] font-semibold ink-primary">
                              CA {row.baselineCa ?? "—"}
                            </div>
                            <div className="text-[11px] ink-muted">
                              {formatIsoDateDisplay(row.baselineDate)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11.5px] ink-muted">
                            Chưa có mốc
                          </span>
                        )}
                      </td>

                      {/* Current CA & PA reference */}
                      <td className="py-2.5 px-3 text-right whitespace-nowrap tabular-nums">
                        <div className="text-[13.5px] font-extrabold ink-primary">
                          {row.currentCa || "—"}
                        </div>
                        <div className="text-[10.5px] ink-muted">
                          PA {paBadge.label}
                        </div>
                      </td>

                      {/* Delta CA Pill */}
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        <div className="inline-flex flex-col items-center gap-0.5">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[12px] font-extrabold tabular-nums ${getDeltaPillClass(
                              row.deltaCa,
                              isNew,
                              dark
                            )}`}
                          >
                            {isNew ? (
                              "Mới"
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
                          {!isNew && row.deltaPa !== 0 && (
                            <span
                              className={`text-[10px] font-bold tabular-nums ${
                                row.deltaPa > 0
                                  ? dark
                                    ? "text-sky-300"
                                    : "text-sky-700"
                                  : dark
                                  ? "text-amber-300"
                                  : "text-amber-700"
                              }`}
                            >
                              PA {formatSignedNumber(row.deltaPa)}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Remaining PA Headroom */}
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-lg text-[11.5px] font-bold tabular-nums ${getHeadroomClass(
                            row.paHeadroom,
                            dark
                          )}`}
                        >
                          {row.paHeadroom > 0 ? `+${row.paHeadroom}` : "Chạm trần"}
                        </span>
                      </td>

                      {/* Notable Attribute Changes (from detailed snapshots) */}
                      <td className="py-2.5 px-3">
                        {row.topGains.length > 0 || row.topDrops.length > 0 ? (
                          <div className="flex flex-wrap items-center gap-1 max-w-[300px]">
                            {row.topGains.map((g) => (
                              <span
                                key={`gain-${g.name}`}
                                title={`${g.name}: ${g.from} → ${g.to}`}
                                className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold tabular-nums ${
                                  dark
                                    ? "bg-emerald-500/18 text-emerald-300"
                                    : "bg-emerald-500/14 text-emerald-700"
                                }`}
                              >
                                +{g.delta} {g.name}
                              </span>
                            ))}
                            {row.topDrops.map((d) => (
                              <span
                                key={`drop-${d.name}`}
                                title={`${d.name}: ${d.from} → ${d.to}`}
                                className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10.5px] font-semibold tabular-nums ${
                                  dark
                                    ? "bg-rose-500/18 text-rose-300"
                                    : "bg-rose-500/14 text-rose-700"
                                }`}
                              >
                                {formatSignedNumber(d.delta)} {d.name}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] ink-muted">
                            {row.snapshotCount > 0
                              ? "Mốc gọn CA/PA (mở hồ sơ để chụp chỉ số)"
                              : "—"}
                          </span>
                        )}
                      </td>

                      {/* Snapshot Count */}
                      <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap tabular-nums">
                        <span
                          title={
                            row.latestSnapshotDate
                              ? `Mốc gần nhất: ${formatIsoDateDisplay(
                                  row.latestSnapshotDate
                                )}`
                              : "Chưa có mốc"
                          }
                          className="surface-elevated inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ink-secondary"
                        >
                          {row.snapshotCount} mốc
                        </span>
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

export default SquadGrowthBoard;
