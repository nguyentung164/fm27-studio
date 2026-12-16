import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Check,
  Crosshair,
  Focus,
  GitCompareArrows,
  Layers,
  Link2,
  Loader2,
  Sparkles,
  Users,
  Wand2,
  X,
} from "lucide-react";
import { bridgeApi } from "../api";
import type { PartnershipItem, TacticsGridCell, TacticsGridResponse } from "../types";
import type { RoleId, SlotAssignment } from "../utils/tacticalFit";
import {
  comparePhaseZones,
  computePlayerZoneWorkload,
  computeZoneHealth,
  diffZoneSnapshots,
  getZoneRatingLabel,
  getZoneSeverity,
  isValidZoneCell,
  suggestZoneFixes,
  tacticsZoneKey,
  tacticsZoneName,
  ZONE_DEPTHS,
  type DualPhaseComparison,
  type DualPhaseStatus,
  type TacticsPhase,
  type ZoneBandStat,
  type ZoneSnapshotDiff,
} from "../utils/tacticsZoneInsights";

export { tacticsZoneKey, tacticsZoneName };

// Seamless borderless monotonic FM27 6-band heatmap fills (strictly preserves rating 1..6 severity order — no checkerboard inversion)
function getZoneRatingTone(rating: number): string {
  switch (rating) {
    case 1:
      return "bg-rose-600/50 hover:bg-rose-500/60";
    case 2:
      return "bg-rose-500/32 hover:bg-rose-500/44";
    case 3:
      return "bg-amber-400/26 hover:bg-amber-400/38";
    case 4:
      return "bg-emerald-400/[0.08] hover:bg-emerald-400/20";
    case 5:
      return "bg-emerald-400/[0.15] hover:bg-emerald-400/26";
    case 6:
      return "bg-emerald-400/[0.23] hover:bg-emerald-400/34";
    default:
      return "bg-slate-950/16 hover:bg-white/12";
  }
}

const dualTone: Record<DualPhaseStatus, string> = {
  chronic: "bg-rose-600/46 hover:bg-rose-500/58",
  transition_risk: "bg-fuchsia-500/34 hover:bg-fuchsia-500/46",
  attack_gap: "bg-sky-500/28 hover:bg-sky-500/40",
  balanced: "bg-emerald-400/[0.11] hover:bg-emerald-400/22",
  unknown: "bg-slate-950/16 hover:bg-white/12",
};

const zoneDot = {
  major: "bg-rose-400",
  minor: "bg-amber-300",
  clear: "bg-emerald-300",
  unknown: "bg-slate-300",
} as const;

const dualBadgeLabel: Record<DualPhaseStatus, string> = {
  chronic: "Yếu 2 pha",
  transition_risk: "Hở phản công",
  attack_gap: "Thiếu tấn công",
  balanced: "Ổn 2 pha",
  unknown: "Chưa rõ",
};

export function useTacticsZones({
  enabled,
  phase,
  connected,
  refreshKey,
}: {
  enabled: boolean;
  phase: TacticsPhase;
  connected: boolean;
  refreshKey?: number | string;
}) {
  const queryKey = JSON.stringify([phase, refreshKey]);
  const [settled, setSettled] = useState<{
    key: string;
    data?: TacticsGridResponse;
    error?: string;
  }>();

  useEffect(() => {
    if (!enabled || !connected) return;

    let active = true;
    async function read() {
      try {
        const result = await bridgeApi.getTacticsGrid(phase);
        if (!active) return;
        if (!result.ok) {
          setSettled({
            key: queryKey,
            error:
              result.code === "tactic_unavailable"
                ? "Chưa đọc được chiến thuật. Mở màn Chiến thuật trong FM27 rồi bấm Tải lại."
                : result.error || "Không đọc được phân tích vùng từ FM27.",
          });
          return;
        }
        const cells = Array.from(
          new Map(
            result.cells
              .filter(isValidZoneCell)
              .map((cell) => [tacticsZoneKey(cell), cell])
          ).values()
        );
        if (cells.length === 0 || (result.phase && result.phase !== phase)) {
          setSettled({
            key: queryKey,
            error: "FM27 chưa trả dữ liệu vùng cho pha này.",
          });
          return;
        }
        setSettled({ key: queryKey, data: { ...result, cells } });
      } catch (error) {
        if (active) {
          setSettled({
            key: queryKey,
            error:
              error instanceof Error
                ? error.message
                : "Không kết nối được với FM27.",
          });
        }
      }
    }
    void read();
    return () => {
      active = false;
    };
  }, [connected, enabled, phase, queryKey]);

  const current =
    enabled && connected && settled?.key === queryKey ? settled : undefined;
  return {
    data: current?.data,
    error: current?.error,
    loading: enabled && connected && !current,
  };
}

function shortName(full: string): string {
  const parts = full.trim().split(/\s+/);
  return parts.length <= 1 || (parts.length === 2 && parts[0].length <= 3)
    ? full
    : `${parts[0][0]}. ${parts[parts.length - 1]}`;
}

export interface TacticsZoneLayerProps {
  cells: readonly TacticsGridCell[];
  selected: string | null;
  onSelect: (key: string | null) => void;
  problemsOnly?: boolean;
  showNames?: boolean;
  /** When compact player tokens float above the grid, show crisp top-right coverage counts instead of bottom name tags to prevent text overlap. */
  compactOverlay?: boolean;
  compareMode?: boolean;
  dualComparison?: DualPhaseComparison | null;
  snapshotDiff?: ZoneSnapshotDiff | null;
  highlightedPlayerUid?: number | null;
}

export function TacticsZoneLayer({
  cells,
  selected,
  onSelect,
  problemsOnly = false,
  showNames = true,
  compactOverlay = false,
  compareMode = false,
  dualComparison,
  snapshotDiff,
  highlightedPlayerUid = null,
}: TacticsZoneLayerProps) {
  return (
    <div
      className="pointer-events-none absolute inset-x-[2.5%] inset-y-[2.778%] grid grid-cols-5 grid-rows-6 gap-0"
      style={{ zIndex: 8 }}
      role="group"
      aria-label="Lưới phân tích chiến thuật FM27"
    >
      {cells.map((cell) => {
        const key = tacticsZoneKey(cell);
        const kind = getZoneSeverity(cell.rating);
        const dualItem = compareMode ? dualComparison?.byKey.get(key) : undefined;
        const dualStatus = dualItem?.status ?? "unknown";
        const isSelected = selected === key;
        const cellDiff = snapshotDiff?.byKey.get(key);

        if (problemsOnly && !isSelected) {
          if (compareMode) {
            if (
              dualStatus !== "chronic" &&
              dualStatus !== "transition_risk" &&
              dualStatus !== "attack_gap"
            ) {
              return null;
            }
          } else if (kind !== "major" && kind !== "minor") {
            return null;
          }
        }

        const coversHighlightedPlayer =
          highlightedPlayerUid != null &&
          highlightedPlayerUid > 0 &&
          cell.players.some((p) => p.uid === highlightedPlayerUid);
        const dimmedByPlayer =
          highlightedPlayerUid != null &&
          highlightedPlayerUid > 0 &&
          !coversHighlightedPlayer &&
          !isSelected;

        const uniquePlayerNames = [
          ...new Set(
            cell.players.map((player) => player.name.trim()).filter(Boolean)
          ),
        ];
        const names = showNames && !compactOverlay ? uniquePlayerNames : [];

        const toneClass = compareMode
          ? dualTone[dualStatus]
          : getZoneRatingTone(cell.rating);

        return (
          <button
            key={key}
            type="button"
            aria-pressed={isSelected}
            aria-label={`${tacticsZoneName(cell)}. ${cell.summary || getZoneRatingLabel(cell.rating)}. ${cell.players.length} cầu thủ.`}
            title={
              compareMode && dualItem
                ? `${tacticsZoneName(cell)} · ${dualBadgeLabel[dualStatus]} (IP: ${dualItem.ip ? getZoneRatingLabel(dualItem.ip.rating) : "—"} / OOP: ${dualItem.oop ? getZoneRatingLabel(dualItem.oop.rating) : "—"})`
                : `${tacticsZoneName(cell)} · ${cell.summary || getZoneRatingLabel(cell.rating)}`
            }
            onClick={() => onSelect(isSelected ? null : key)}
            className={`pointer-events-auto relative flex min-h-0 min-w-0 flex-col justify-between overflow-hidden rounded-none border-0 p-1.5 text-left transition-colors duration-150 cursor-pointer shadow-[inset_0_0_0_1px_rgba(255,255,255,0.065)] hover:ring-1 hover:ring-inset hover:ring-white/55 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white ${toneClass} ${
              isSelected
                ? "ring-2 ring-inset ring-white/95 z-[11]"
                : coversHighlightedPlayer
                ? "ring-2 ring-inset ring-[var(--accent)] z-[10]"
                : ""
            } ${dimmedByPlayer ? "opacity-30" : "opacity-100"}`}
            style={{
              gridColumn: cell.row + 1,
              gridRow: ZONE_DEPTHS.length - cell.col,
            }}
          >
            {/* Top micro badges: severity dot or compare badge + snapshot delta / compact count */}
            <div className="flex items-start justify-between gap-1 w-full">
              {compareMode &&
              (dualStatus === "chronic" ||
                dualStatus === "transition_risk" ||
                dualStatus === "attack_gap") ? (
                <span
                  className={`px-1 py-0.5 rounded text-[8px] font-extrabold leading-none uppercase tracking-tight ${
                    dualStatus === "chronic"
                      ? "bg-rose-500/90 text-white"
                      : dualStatus === "transition_risk"
                      ? "bg-fuchsia-500/90 text-white"
                      : "bg-sky-500/90 text-white"
                  }`}
                >
                  {dualStatus === "chronic"
                    ? "2 Pha"
                    : dualStatus === "transition_risk"
                    ? "Phản công"
                    : "Thiếu IP"}
                </span>
              ) : kind === "major" || kind === "minor" ? (
                <span
                  aria-hidden="true"
                  className={`mt-0.5 ml-0.5 size-2 rounded-full shadow-sm ${zoneDot[kind]}`}
                />
              ) : (
                <span />
              )}

              <div className="flex items-center gap-1">
                {compactOverlay && (
                  uniquePlayerNames.length > 0 ? (
                    <span className="px-1 py-0.5 rounded bg-slate-950/65 text-[8.5px] font-bold tabular-nums leading-none text-white/85">
                      {uniquePlayerNames.length} ng
                    </span>
                  ) : kind === "major" ? (
                    <span className="px-1 py-0.5 rounded bg-rose-950/80 text-[8px] font-bold leading-none text-rose-200">
                      Trống
                    </span>
                  ) : null
                )}
                {cellDiff && cellDiff.ratingDelta !== 0 && (
                  <span
                    className={`px-1 py-0.5 rounded text-[8.5px] font-extrabold tabular-nums leading-none ${
                      cellDiff.ratingDelta > 0
                        ? "bg-emerald-500 text-[#03190c]"
                        : "bg-rose-500 text-white"
                    }`}
                  >
                    {cellDiff.ratingDelta > 0
                      ? `+${cellDiff.ratingDelta}`
                      : cellDiff.ratingDelta}
                  </span>
                )}
              </div>
            </div>

            {/* Bottom player tag (shown cleanly only when player cards/tokens aren't overlapping) */}
            {!compactOverlay && (
              names.length > 0 ? (
                <span className="max-w-full truncate rounded-md bg-slate-950/70 backdrop-blur-[2px] px-1.5 py-0.5 text-[8.5px] leading-tight font-semibold text-white/95 sm:text-[9.5px]">
                  {shortName(names[0])}
                  {names.length > 1 ? ` +${names.length - 1}` : ""}
                </span>
              ) : kind === "major" ? (
                <span className="max-w-full truncate rounded-md bg-rose-950/80 px-1.5 py-0.5 text-[8px] leading-tight font-bold text-rose-200">
                  Trống
                </span>
              ) : null
            )}
          </button>
        );
      })}
    </div>
  );
}

type ZoneInspectorTab = "overview" | "compare" | "workload";

export interface TacticsZoneInspectorProps {
  cells: readonly TacticsGridCell[];
  oppositeCells?: readonly TacticsGridCell[];
  selected: string | null;
  onSelect: (key: string | null) => void;
  dark: boolean;
  phase: TacticsPhase;
  compareMode: boolean;
  onToggleCompare: (next: boolean) => void;
  loading?: boolean;
  error?: string;
  connected: boolean;
  readOnlyMode?: boolean;
  slots: readonly SlotAssignment[];
  partnerships?: readonly PartnershipItem[];
  highlightedPlayerUid: number | null;
  onHighlightPlayer: (uid: number | null) => void;
  snapshotCells: readonly TacticsGridCell[] | null;
  onPinSnapshot: () => void;
  onClearSnapshot: () => void;
  onAutoPickRolesInGame?: (phase: TacticsPhase) => Promise<void>;
  onApplyRoleExperiment?: (slotId: string, roleId: RoleId) => void;
  onFocusSlot?: (slotId: string) => void;
  onPlayerSelect?: (uid: number) => void;
  onJumpToPartnership?: (pairKey: string) => void;
}

function BandMeter({ stat, dark }: { stat: ZoneBandStat; dark: boolean }) {
  const barTone =
    stat.pct >= 80
      ? "bg-emerald-400"
      : stat.pct >= 62
      ? "bg-amber-400"
      : "bg-rose-400";
  const textTone =
    stat.pct >= 80
      ? dark
        ? "text-emerald-300"
        : "text-emerald-700"
      : stat.pct >= 62
      ? dark
        ? "text-amber-300"
        : "text-amber-700"
      : dark
      ? "text-rose-300"
      : "text-rose-700";

  return (
    <div className="space-y-1 min-w-0">
      <div className="flex items-center justify-between gap-1 text-[10.5px]">
        <span className="font-semibold ink-secondary truncate">{stat.label}</span>
        <span className={`font-extrabold tabular-nums ${textTone}`}>
          {stat.pct}%
        </span>
      </div>
      <div className="h-1.5 rounded-full surface-elevated overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barTone}`}
          style={{ width: `${Math.max(6, Math.min(100, stat.pct))}%` }}
        />
      </div>
    </div>
  );
}

export function TacticsZoneInspector({
  cells,
  oppositeCells = [],
  selected,
  onSelect,
  dark,
  phase,
  compareMode,
  onToggleCompare,
  loading,
  error,
  connected,
  readOnlyMode,
  slots,
  partnerships = [],
  highlightedPlayerUid,
  onHighlightPlayer,
  snapshotCells,
  onPinSnapshot,
  onClearSnapshot,
  onAutoPickRolesInGame,
  onApplyRoleExperiment,
  onFocusSlot,
  onPlayerSelect,
  onJumpToPartnership,
}: TacticsZoneInspectorProps) {
  const [subTab, setSubTab] = useState<ZoneInspectorTab>(
    compareMode ? "compare" : "overview"
  );
  const [showAllIssues, setShowAllIssues] = useState(false);
  const [confirmAutoRoles, setConfirmAutoRoles] = useState(false);
  const [runningAutoRoles, setRunningAutoRoles] = useState(false);

  useEffect(() => {
    if (compareMode) {
      setSubTab("compare");
    } else {
      setSubTab((prev) => (prev === "compare" ? "overview" : prev));
    }
  }, [compareMode]);

  const health = useMemo(() => computeZoneHealth(cells), [cells]);
  const oppositeHealth = useMemo(
    () => (oppositeCells.length > 0 ? computeZoneHealth(oppositeCells) : null),
    [oppositeCells]
  );

  const ipCells = phase === "ip" ? cells : oppositeCells;
  const oopCells = phase === "oop" ? cells : oppositeCells;
  const dualComparison = useMemo(
    () =>
      ipCells.length > 0 && oopCells.length > 0
        ? comparePhaseZones(ipCells, oopCells)
        : null,
    [ipCells, oopCells]
  );

  const workload = useMemo(() => computePlayerZoneWorkload(cells), [cells]);
  const snapshotDiff = useMemo(
    () => (snapshotCells ? diffZoneSnapshots(snapshotCells, cells) : null),
    [snapshotCells, cells]
  );

  const problems = useMemo(
    () =>
      cells
        .filter((cell) => {
          const s = getZoneSeverity(cell.rating);
          return s === "major" || s === "minor";
        })
        .sort(
          (a, b) =>
            a.rating - b.rating ||
            a.players.length - b.players.length ||
            b.col - a.col ||
            a.row - b.row
        ),
    [cells]
  );

  const selectedCell = useMemo(
    () => cells.find((cell) => tacticsZoneKey(cell) === selected),
    [cells, selected]
  );
  const selectedOppositeCell = useMemo(
    () => oppositeCells.find((cell) => tacticsZoneKey(cell) === selected),
    [oppositeCells, selected]
  );
  const selectedDiff = selected ? snapshotDiff?.byKey.get(selected) : undefined;

  const patchSuggestions = useMemo(
    () => (selectedCell ? suggestZoneFixes(selectedCell, phase, slots) : []),
    [selectedCell, phase, slots]
  );

  // Find remembered partnerships among players covering the selected zone (deduped by pair, strongest variant first)
  const zonePartnerships = useMemo(() => {
    if (!selectedCell || selectedCell.players.length < 2 || partnerships.length === 0) {
      return [];
    }
    const uids = new Set(
      selectedCell.players.map((p) => p.uid).filter((uid) => uid > 0)
    );
    if (uids.size < 2) return [];
    const bestByPair = new Map<
      string,
      {
        key: string;
        n1: string;
        n2: string;
        games: number;
        avg: number;
        rank: number;
        strong: boolean;
      }
    >();
    for (const p of partnerships) {
      if (!uids.has(p.uid1) || !uids.has(p.uid2) || p.uid1 === p.uid2) continue;
      const games = p.fields[3] ?? 0;
      const score = p.fields[2] ?? 0;
      const avg = games > 0 && score <= 32767 ? score / games : 0;
      const strong = games >= 10 && avg >= 200;
      const building = !strong && games >= 6 && avg >= 180;
      const rank = strong ? 2 : building ? 1 : 0;
      const key = p.uid1 < p.uid2 ? `${p.uid1}-${p.uid2}` : `${p.uid2}-${p.uid1}`;
      const prev = bestByPair.get(key);
      if (
        !prev ||
        rank > prev.rank ||
        (rank === prev.rank &&
          (games > prev.games || (games === prev.games && avg > prev.avg)))
      ) {
        const n1 =
          selectedCell.players.find((pl) => pl.uid === p.uid1)?.name ?? `#${p.uid1}`;
        const n2 =
          selectedCell.players.find((pl) => pl.uid === p.uid2)?.name ?? `#${p.uid2}`;
        bestByPair.set(key, { key, n1, n2, games, avg, rank, strong });
      }
    }
    return [...bestByPair.values()];
  }, [selectedCell, partnerships]);

  const majorText = dark ? "text-rose-300" : "text-rose-700";
  const minorText = dark ? "text-amber-300" : "text-amber-700";
  const goodText = dark ? "text-emerald-300" : "text-emerald-700";

  const handleRunAutoRoles = async () => {
    if (!onAutoPickRolesInGame || runningAutoRoles) return;
    setRunningAutoRoles(true);
    try {
      if (!snapshotCells && cells.length > 0) {
        onPinSnapshot();
      }
      await onAutoPickRolesInGame(phase);
    } finally {
      setRunningAutoRoles(false);
      setConfirmAutoRoles(false);
    }
  };

  if (!connected) {
    return (
      <div className="surface-well rounded-xl p-4 text-center text-[12px] ink-secondary">
        Kết nối FM27 Bridge để đọc phân tích vùng 30 ô trực tiếp từ chiến thuật trong game.
      </div>
    );
  }

  if (loading && cells.length === 0) {
    return (
      <div className="surface-well rounded-xl p-6 flex flex-col items-center justify-center gap-2 text-[12px] ink-secondary">
        <Loader2 className="w-5 h-5 animate-spin text-accent" />
        <span>Đang đọc lưới phân tích vùng từ FM27...</span>
      </div>
    );
  }

  if (error && cells.length === 0) {
    return (
      <div className="surface-well rounded-xl p-4 space-y-2 text-[12px]">
        <div className="flex items-start gap-2 text-rose-400 font-semibold">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
        <p className="text-[11px] ink-muted">
          Đảm bảo save FM27 đã tải xong. Nếu vẫn trống, mở màn Tactics trong game rồi bấm Tải lại.
        </p>
      </div>
    );
  }

  if (cells.length === 0) return null;

  const visibleProblems = showAllIssues ? problems : problems.slice(0, 4);
  const pickedSeverity = selectedCell
    ? getZoneSeverity(selectedCell.rating)
    : "unknown";

  return (
    <div className="space-y-3 min-w-0">
      {/* ==================== Health Score & Tactical Lab Action Strip ==================== */}
      <div className="surface-well rounded-xl p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wider ink-muted">
              Sức khỏe phủ sân · {phase === "ip" ? "Khi có bóng (IP)" : "Khi không bóng (OOP)"}
            </div>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span
                className={`text-xl font-extrabold tabular-nums ${
                  health.healthPct >= 80
                    ? goodText
                    : health.healthPct >= 62
                    ? minorText
                    : majorText
                }`}
              >
                {health.healthPct}%
              </span>
              <span className="text-[11px] font-semibold tabular-nums flex items-center gap-1.5">
                <span className={majorText}>{health.majorCount} lớn</span>
                <span className="ink-muted">·</span>
                <span className={minorText}>{health.minorCount} nhỏ</span>
                <span className="ink-muted">·</span>
                <span className={goodText}>{health.clearCount} ổn</span>
              </span>
            </div>
          </div>

          {/* Snapshot Pin / Clear */}
          <div className="flex items-center gap-1 shrink-0">
            {snapshotCells ? (
              <button
                type="button"
                onClick={onClearSnapshot}
                title="Xóa mốc so sánh Trước / Sau"
                className="inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[10.5px] font-bold bg-accent-soft text-accent cursor-pointer"
              >
                <Bookmark className="w-3 h-3 fill-current" />
                <span>Đang so mốc</span>
                <X className="w-3 h-3 opacity-75" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onPinSnapshot}
                title="Ghim lưới hiện tại làm mốc để so sánh Trước / Sau khi chỉnh chiến thuật trong FM27"
                className="btn-tonal inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[10.5px] font-semibold cursor-pointer"
              >
                <Bookmark className="w-3 h-3 text-accent" />
                <span>Ghim mốc</span>
              </button>
            )}
          </div>
        </div>

        {/* Snapshot Before/After Delta Banner */}
        {snapshotDiff && (
          <div className="surface-card rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold ink-secondary">So với mốc đã ghim:</span>
            {snapshotDiff.improvedCount === 0 && snapshotDiff.regressedCount === 0 ? (
              <span className="ink-muted font-medium">Chưa có thay đổi · Chỉnh ở FM27 rồi bấm Tải lại</span>
            ) : (
              <span className="flex items-center gap-2 font-extrabold tabular-nums">
                {snapshotDiff.improvedCount > 0 && (
                  <span className={goodText}>+{snapshotDiff.improvedCount} vùng tốt hơn</span>
                )}
                {snapshotDiff.regressedCount > 0 && (
                  <span className={majorText}>-{snapshotDiff.regressedCount} vùng tụt</span>
                )}
              </span>
            )}
          </div>
        )}

        {/* Quick FM27 Native Action: Auto-Pick Roles IP/OOP */}
        {onAutoPickRolesInGame && !readOnlyMode && (
          confirmAutoRoles ? (
            <div
              className={`rounded-lg p-2 space-y-1.5 text-[11px] ${
                dark ? "bg-amber-500/15 text-amber-200" : "bg-amber-500/12 text-amber-900"
              }`}
            >
              <p className="leading-snug">
                Chạy lệnh <b>Auto Vai trò {phase === "ip" ? "Có bóng (IP)" : "Không bóng (OOP)"}</b> trong FM27? Studio sẽ tự ghim mốc trước để bạn thấy ngay vùng nào cải thiện.
              </p>
              <div className="flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirmAutoRoles(false)}
                  className="btn-ghost h-6.5 px-2 rounded-md text-[10.5px] font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={runningAutoRoles}
                  onClick={() => void handleRunAutoRoles()}
                  className="btn-primary h-6.5 px-2.5 rounded-md text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  {runningAutoRoles ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Check className="w-3 h-3" />
                  )}
                  <span>Chạy &amp; so sánh</span>
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmAutoRoles(true)}
              className="btn-tonal w-full h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center justify-between gap-1.5 cursor-pointer"
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <Wand2 className="w-3.5 h-3.5 text-accent shrink-0" />
                <span className="truncate">
                  Auto tối ưu Vai trò {phase === "ip" ? "IP" : "OOP"} trong FM27
                </span>
              </span>
              <span className="text-[10px] ink-muted shrink-0">+ So Trước/Sau</span>
            </button>
          )
        )}
      </div>

      {/* ==================== Inner Sub-Tabs: Vùng | IP↔OOP | Tải cầu thủ ==================== */}
      <div className="surface-well p-0.5 rounded-xl grid grid-cols-3 gap-0.5">
        {(
          [
            ["overview", "Vùng & Sửa", Focus],
            ["compare", "IP ↔ OOP", GitCompareArrows],
            ["workload", "Tải cầu thủ", Users],
          ] as const
        ).map(([id, label, Icon]) => {
          const active = subTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSubTab(id);
                if (id === "compare") {
                  onToggleCompare(true);
                  onHighlightPlayer(null);
                } else {
                  if (compareMode) onToggleCompare(false);
                  if (id !== "workload") onHighlightPlayer(null);
                }
              }}
              className={`h-7 px-2 rounded-[10px] text-[11px] font-bold inline-flex items-center justify-center gap-1 transition cursor-pointer ${
                active ? "surface-card text-accent shadow-sm" : "ink-secondary hover:ink-primary"
              }`}
            >
              <Icon className="w-3 h-3 shrink-0" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </div>

      {/* ==================== PINNED TOP INSPECTOR WHEN A ZONE IS SELECTED ==================== */}
      {selectedCell && (
        <section
          className={`surface-well rounded-xl p-3 space-y-2.5 ring-1 ring-inset ${
            pickedSeverity === "major"
              ? "ring-rose-500/35"
              : pickedSeverity === "minor"
              ? "ring-amber-400/35"
              : "ring-emerald-400/30"
          }`}
          aria-label="Chi tiết vùng"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-xs font-bold ink-primary">
                {tacticsZoneName(selectedCell)}
              </h3>
              <p
                className={`text-[11px] font-semibold mt-0.5 ${
                  pickedSeverity === "major"
                    ? majorText
                    : pickedSeverity === "minor"
                    ? minorText
                    : goodText
                }`}
              >
                {selectedCell.summary || getZoneRatingLabel(selectedCell.rating)}
                {typeof selectedCell.score === "number" &&
                  Number.isFinite(selectedCell.score) && (
                    <span className="ml-2 font-medium tabular-nums ink-muted">
                      {selectedCell.score.toFixed(1)} điểm
                    </span>
                  )}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {selectedDiff && selectedDiff.ratingDelta !== 0 && (
                <span
                  className={`px-2 py-0.5 rounded-md text-[10.5px] font-extrabold tabular-nums ${
                    selectedDiff.ratingDelta > 0
                      ? dark
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-emerald-500/15 text-emerald-700"
                      : dark
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-rose-500/15 text-rose-700"
                  }`}
                >
                  Mức {selectedDiff.prevRating} → {selectedDiff.nextRating}
                </span>
              )}
              <button
                type="button"
                onClick={() => onSelect(null)}
                className="btn-ghost h-6 px-2 rounded-md text-[10.5px] font-semibold ink-muted hover:ink-primary cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>

          {selectedOppositeCell && (
            <div className="surface-card rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-[10.5px]">
              <span className="ink-muted">
                Pha {phase === "ip" ? "Không bóng (OOP)" : "Có bóng (IP)"}:
              </span>
              <span className="font-bold ink-primary">
                {selectedOppositeCell.summary ||
                  getZoneRatingLabel(selectedOppositeCell.rating)}{" "}
                ({selectedOppositeCell.players.length} người)
              </span>
            </div>
          )}

          {selectedCell.players.length > 0 ? (
            <ul className="space-y-1.5">
              {selectedCell.players.map((player, index) => (
                <li
                  key={`${player.uid}-${index}`}
                  className="surface-card rounded-lg px-2.5 py-1.5 text-[11px] leading-relaxed"
                >
                  <div className="flex items-center justify-between gap-2">
                    {onPlayerSelect && player.uid > 0 ? (
                      <button
                        type="button"
                        onClick={() => onPlayerSelect(player.uid)}
                        className="inline-flex items-center gap-1 font-bold text-accent hover:underline cursor-pointer"
                      >
                        {player.name || `Cầu thủ #${player.uid}`}
                        <ArrowUpRight className="size-3" aria-hidden="true" />
                      </button>
                    ) : (
                      <strong className="ink-primary">
                        {player.name || "Cầu thủ chưa rõ tên"}
                      </strong>
                    )}
                    {typeof player.score === "number" &&
                      Number.isFinite(player.score) && (
                        <span className="tabular-nums text-[10.5px] font-bold ink-muted">
                          {player.score.toFixed(1)}đ
                        </span>
                      )}
                  </div>
                  {player.text && (
                    <p className="ink-secondary mt-0.5">{player.text}</p>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[11px] ink-secondary">
              FM27 chưa ghi nhận cầu thủ nào phụ trách vùng này.
            </p>
          )}

          {zonePartnerships.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-bold uppercase tracking-wider ink-muted flex items-center gap-1">
                <Link2 className="w-3 h-3 text-accent" />
                Độ ăn ý trong vùng này
              </div>
              <div className="flex flex-wrap gap-1.5">
                {zonePartnerships.map((zp) => (
                  <button
                    key={zp.key}
                    type="button"
                    onClick={() => onJumpToPartnership?.(zp.key)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10.5px] font-semibold cursor-pointer transition ${
                      zp.strong
                        ? dark
                          ? "bg-emerald-500/18 text-emerald-300"
                          : "bg-emerald-500/14 text-emerald-700"
                        : "surface-card ink-secondary hover:ink-primary"
                    }`}
                  >
                    <span>
                      {shortName(zp.n1)} ↔ {shortName(zp.n2)}
                    </span>
                    <span className="tabular-nums opacity-80">
                      ({zp.games}t)
                    </span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {(pickedSeverity === "major" || pickedSeverity === "minor") &&
            patchSuggestions.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[10px] font-bold uppercase tracking-wider text-accent flex items-center gap-1">
                  <Sparkles className="w-3 h-3" />
                  Gợi ý vá vùng theo sơ đồ hiện tại
                </div>
                <div className="space-y-1.5">
                  {patchSuggestions.map((sug) => (
                    <div
                      key={sug.slotId}
                      className="surface-card rounded-lg p-2 space-y-1.5 text-[11px]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="px-1.5 py-0.5 rounded bg-accent-soft text-accent text-[10px] font-extrabold shrink-0">
                            {sug.slotCode}
                          </span>
                          <span className="font-bold ink-primary truncate">
                            {sug.starterName || sug.slotLabelVi}
                          </span>
                        </div>
                        {onFocusSlot && (
                          <button
                            type="button"
                            onClick={() => onFocusSlot(sug.slotId)}
                            className="text-[10px] font-semibold text-accent hover:underline shrink-0 cursor-pointer"
                          >
                            Xem vị trí
                          </button>
                        )}
                      </div>
                      <p className="text-[10.5px] ink-secondary leading-snug">
                        {sug.reasonVi}
                      </p>
                      {sug.suggestedRoleId &&
                        sug.suggestedRoleCode &&
                        onApplyRoleExperiment && (
                          <button
                            type="button"
                            onClick={() =>
                              onApplyRoleExperiment(
                                sug.slotId,
                                sug.suggestedRoleId!
                              )
                            }
                            className="btn-tonal min-h-[26px] py-1 px-2 rounded-md text-[10.5px] font-bold inline-flex items-center gap-1 text-left cursor-pointer"
                          >
                            <Sparkles className="w-3 h-3 text-accent shrink-0" />
                            <span>
                              Thử đổi {sug.currentRoleId} → {sug.suggestedRoleCode} (
                              {sug.suggestedRoleNameVi})
                            </span>
                          </button>
                        )}
                    </div>
                  ))}
                </div>
              </div>
            )}
        </section>
      )}

      {/* ==================== SUB-TAB 1: OVERVIEW & SELECTED ZONE ADVISOR ==================== */}
      {subTab === "overview" && (
        <div className="space-y-3">
          {/* Flank & Line Balance Bars */}
          <div className="surface-well rounded-xl p-3 space-y-2.5">
            <div className="flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider ink-muted">
              <span className="inline-flex items-center gap-1">
                <Activity className="w-3 h-3 text-accent" />
                Cân bằng 3 hành lang &amp; 3 tuyến
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <BandMeter stat={health.flanks.left} dark={dark} />
              <BandMeter stat={health.flanks.center} dark={dark} />
              <BandMeter stat={health.flanks.right} dark={dark} />
            </div>
            <div className="grid grid-cols-3 gap-2.5 pt-2">
              <BandMeter stat={health.lines.defense} dark={dark} />
              <BandMeter stat={health.lines.midfield} dark={dark} />
              <BandMeter stat={health.lines.attack} dark={dark} />
            </div>
            {health.lopsidedNote && (
              <div
                className={`rounded-lg px-2.5 py-1.5 text-[11px] font-medium flex items-center gap-1.5 ${
                  dark
                    ? "bg-amber-500/14 text-amber-200"
                    : "bg-amber-500/12 text-amber-800"
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{health.lopsidedNote}</span>
              </div>
            )}
          </div>

          {/* Priority Problem Zones */}
          <section className="surface-well rounded-xl p-3" aria-label="Vùng cần chú ý">
            <div className="mb-2 flex items-center justify-between gap-1.5">
              <h3 className="flex items-center gap-1.5 text-xs font-bold ink-primary">
                <Focus className="size-3.5 text-accent" aria-hidden="true" />
                Vùng cần xử lý ({problems.length})
              </h3>
              {selected && (
                <button
                  type="button"
                  onClick={() => onSelect(null)}
                  className="text-[10.5px] font-semibold text-accent hover:underline cursor-pointer"
                >
                  Bỏ chọn
                </button>
              )}
            </div>
            {visibleProblems.length > 0 ? (
              <ul className="space-y-1">
                {visibleProblems.map((cell) => {
                  const key = tacticsZoneKey(cell);
                  const isSelected = key === selected;
                  return (
                    <li key={key}>
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => onSelect(isSelected ? null : key)}
                        className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[11px] transition cursor-pointer ${
                          isSelected
                            ? "bg-accent-soft text-accent font-bold"
                            : "row-interactive ink-primary"
                        }`}
                      >
                        <span
                          className={`size-2 shrink-0 rounded-full ${zoneDot[getZoneSeverity(cell.rating)]}`}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1 font-medium truncate">
                          {tacticsZoneName(cell)}
                        </span>
                        <span className="shrink-0 tabular-nums text-[10px] ink-muted">
                          {cell.players.length} người
                        </span>
                        <Crosshair className="size-3 shrink-0 opacity-70" aria-hidden="true" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-[11px] ink-secondary">
                FM27 không báo lỗ hổng nào trong pha này — độ phủ sân đang rất cân bằng!
              </p>
            )}
            {problems.length > 4 && (
              <button
                type="button"
                aria-expanded={showAllIssues}
                onClick={() => setShowAllIssues((show) => !show)}
                className="btn-tonal mt-2 rounded-md px-2 py-1 text-[11px] ink-secondary cursor-pointer"
              >
                {showAllIssues ? "Thu gọn" : `Xem thêm ${problems.length - 4} vùng`}
              </button>
            )}
          </section>
        </div>
      )}

      {/* ==================== SUB-TAB 2: DUAL-PHASE COMPARISON (IP <-> OOP) ==================== */}
      {subTab === "compare" && (
        <div className="space-y-2.5">
          {!dualComparison ? (
            <div className="surface-well rounded-xl p-4 flex items-center gap-2 text-[11.5px] ink-secondary">
              <Loader2 className="w-4 h-4 animate-spin text-accent shrink-0" />
              <span>Đang tải đồng thời pha Có bóng &amp; Không bóng để đối chiếu...</span>
            </div>
          ) : (
            <>
              {/* IP vs OOP side-by-side summary */}
              <div className="grid grid-cols-2 gap-2">
                <div className="surface-well rounded-xl p-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider ink-muted">
                    Khi có bóng (IP)
                  </div>
                  <div className="mt-0.5 text-lg font-extrabold tabular-nums ink-primary">
                    {(phase === "ip" ? health : oppositeHealth)?.healthPct ?? 0}%
                  </div>
                  <div className="text-[10.5px] ink-secondary tabular-nums">
                    {(phase === "ip" ? health : oppositeHealth)?.majorCount ?? 0} lớn ·{" "}
                    {(phase === "ip" ? health : oppositeHealth)?.minorCount ?? 0} nhỏ
                  </div>
                </div>
                <div className="surface-well rounded-xl p-2.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider ink-muted">
                    Khi không bóng (OOP)
                  </div>
                  <div className="mt-0.5 text-lg font-extrabold tabular-nums ink-primary">
                    {(phase === "oop" ? health : oppositeHealth)?.healthPct ?? 0}%
                  </div>
                  <div className="text-[10.5px] ink-secondary tabular-nums">
                    {(phase === "oop" ? health : oppositeHealth)?.majorCount ?? 0} lớn ·{" "}
                    {(phase === "oop" ? health : oppositeHealth)?.minorCount ?? 0} nhỏ
                  </div>
                </div>
              </div>

              {/* Categorized Vulnerability Lists */}
              {(
                [
                  {
                    title: "Điểm chết cả 2 pha (Ưu tiên số 1)",
                    items: dualComparison.chronic,
                    dot: "bg-rose-500",
                    empty: "Không có vùng nào yếu đồng thời cả 2 pha.",
                  },
                  {
                    title: "Lỗ hổng phản công (IP ổn → OOP hở)",
                    items: dualComparison.transitionRisks,
                    dot: "bg-fuchsia-400",
                    empty: "Không phát hiện hành lang dễ bị phản công.",
                  },
                  {
                    title: "Thiếu kết nối tấn công (OOP ổn → IP thiếu)",
                    items: dualComparison.attackGaps,
                    dot: "bg-sky-400",
                    empty: "Các vùng phòng ngự đều lên bóng ổn.",
                  },
                ] as const
              ).map((group) => (
                <div key={group.title} className="surface-well rounded-xl p-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold ink-primary">
                    <span className="flex items-center gap-1.5">
                      <span className={`size-2 rounded-full ${group.dot}`} />
                      {group.title}
                    </span>
                    <span className="tabular-nums ink-muted">{group.items.length}</span>
                  </div>
                  {group.items.length === 0 ? (
                    <p className="text-[10.5px] ink-muted">{group.empty}</p>
                  ) : (
                    <ul className="space-y-1 max-h-32 overflow-auto">
                      {group.items.map((item) => {
                        const isSelected = selected === item.key;
                        return (
                          <li key={item.key}>
                            <button
                              type="button"
                              onClick={() => onSelect(isSelected ? null : item.key)}
                              className={`w-full flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-left text-[11px] cursor-pointer ${
                                isSelected
                                  ? "bg-accent-soft text-accent font-bold"
                                  : "row-interactive ink-primary"
                              }`}
                            >
                              <span className="truncate">
                                {tacticsZoneName({ col: item.col, row: item.row })}
                              </span>
                              <span className="shrink-0 text-[10px] tabular-nums ink-muted">
                                IP {item.ip?.rating ?? "—"} → OOP {item.oop?.rating ?? "—"}
                              </span>
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {/* ==================== SUB-TAB 3: PLAYER WORKLOAD & COVERAGE ==================== */}
      {subTab === "workload" && (
        <div className="surface-well rounded-xl p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold ink-primary flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-accent" />
              Phạm vi hoạt động của từng cầu thủ
            </h3>
            {highlightedPlayerUid != null && (
              <button
                type="button"
                onClick={() => onHighlightPlayer(null)}
                className="text-[10.5px] font-semibold text-accent hover:underline cursor-pointer"
              >
                Hiện tất cả
              </button>
            )}
          </div>
          <p className="text-[11px] ink-muted">
            Bấm vào một cầu thủ để chiếu sáng toàn bộ các vùng người đó đang gánh trên sân.
          </p>
          <ul className="space-y-1 max-h-64 overflow-auto">
            {workload.map((p) => {
              const active = highlightedPlayerUid === p.uid && p.uid > 0;
              return (
                <li key={`${p.uid}-${p.name}`} className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onHighlightPlayer(active || p.uid <= 0 ? null : p.uid)
                    }
                    className={`flex-1 min-w-0 flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] transition cursor-pointer ${
                      active
                        ? "bg-accent-soft text-accent font-bold"
                        : "surface-card row-interactive ink-primary"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="truncate font-semibold">{p.name}</span>
                        {p.overloaded && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold leading-none ${
                              dark
                                ? "bg-rose-500/20 text-rose-300"
                                : "bg-rose-500/14 text-rose-700"
                            }`}
                          >
                            Gánh nặng
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] ink-muted tabular-nums">
                        Phủ {p.zoneCount} vùng
                        {p.weakZoneCount > 0 ? ` · ${p.weakZoneCount} vùng yếu` : ""}
                        {p.avgScore !== null ? ` · TB ${p.avgScore.toFixed(1)}đ` : ""}
                      </div>
                    </div>
                  </button>
                  {onPlayerSelect && p.uid > 0 && (
                    <button
                      type="button"
                      onClick={() => onPlayerSelect(p.uid)}
                      title={`Mở hồ sơ ${p.name}`}
                      className="btn-tonal w-7 h-7 rounded-lg flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {!selectedCell && (
        <section className="surface-well rounded-xl px-3 py-2.5" aria-label="Chi tiết vùng">
          <p className="text-[11px] ink-secondary">
            Bấm vào bất kỳ ô nào trên sân để xem đánh giá FM27, danh sách cầu thủ phụ trách và gợi ý vá lỗ hổng ngay phía trên.
          </p>
        </section>
      )}
    </div>
  );
}
