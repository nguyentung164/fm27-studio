import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Compass,
  Crosshair,
  HeartPulse,
  Info,
  Layers,
  Loader2,
  Radar,
  RefreshCw,
  RotateCcw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Users,
  WifiOff,
  Zap,
} from "lucide-react";
import { bridgeApi } from "../api";
import type { CustomWeightProfile, SquadPlayer, WagePeriod } from "../types";
import {
  computePlayerMetaScore,
  getMetaVerdictBadgeClass,
  type MetaScoreResult,
} from "../utils/metaScore";
import {
  buildFallbackTacticsFromSquad,
  computeOptimalBestXI,
  detectFormationId,
  FORMATION_LIST,
  getRolesForSlot,
  TACTICAL_ROLES,
  type DepthStatus,
  type FitGrade,
  type FormationId,
  type PositionFamiliarity,
  type RoleId,
  type SlotAssignment,
  type TacticalPlayer,
  type TacticsResponse,
} from "../utils/tacticalFit";
import { TacticsEditBar } from "./TacticsEditBar";
import { SquadPlannerPanel } from "./SquadPlannerPanel";
import { SetPieceLabPanel } from "./SetPieceLabPanel";
import { TacticalSynergyPanel } from "./TacticalSynergyPanel";

export interface TacticalFitViewProps {
  dark: boolean;
  connected: boolean;
  clubName?: string;
  squad: SquadPlayer[];
  bridgeVersion?: string;
  onFetchTactics: (force?: boolean) => Promise<TacticsResponse | null>;
  onOpenEntity: (refKey: string, name: string) => void;
  renderAvatar?: (
    uid: number,
    name: string,
    kind: "person" | "club"
  ) => React.ReactNode;
  currentGameDate?: string;
  clubNation?: string;
  currencySymbol?: string;
  wagePeriod?: WagePeriod;
  onOpenRef?: (refKey: string, name: string, uid?: number) => void;
  customWeightProfile?: CustomWeightProfile | null;
  onOpenRoleWeightEditor?: () => void;
  readOnlyMode?: boolean;
}

type TacticalViewMode = "tactics" | "synergy" | "set_pieces" | "planner";
type DepthSortKey = "slot" | "score_asc" | "severity";
type DepthFilterKey = "all" | "gaps";

const DEPTH_SEVERITY_ORDER: Record<DepthStatus, number> = {
  critical: 0,
  thin: 1,
  adequate: 2,
  abundant: 3,
};

function getShortPlayerName(fullName: string): string {
  const trimmed = (fullName || "").trim();
  if (!trimmed) return "Chưa rõ";
  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) return parts[0];
  const last = parts[parts.length - 1];
  if (last.length >= 3) return last;
  return `${parts[parts.length - 2]} ${last}`;
}

function getInitials(name: string): string {
  const parts = (name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getFitToneClass(score: number, dark: boolean): string {
  if (score >= 85) {
    return dark
      ? "bg-emerald-500/20 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (score >= 75) {
    return dark ? "bg-sky-500/20 text-sky-300" : "bg-sky-500/15 text-sky-700";
  }
  if (score >= 62) {
    return dark
      ? "bg-amber-500/20 text-amber-300"
      : "bg-amber-500/15 text-amber-700";
  }
  return dark
    ? "bg-rose-500/20 text-rose-300"
    : "bg-rose-500/15 text-rose-700";
}

function getPitchPillTone(score: number): { bg: string; text: string } {
  if (score >= 85) return { bg: "rgba(16, 185, 129, 0.92)", text: "#041a10" };
  if (score >= 75) return { bg: "rgba(56, 189, 248, 0.92)", text: "#041a26" };
  if (score >= 62) return { bg: "rgba(251, 191, 36, 0.92)", text: "#1f1402" };
  return { bg: "rgba(244, 63, 94, 0.92)", text: "#ffffff" };
}

function getGradeBadgeClass(grade: FitGrade, dark: boolean): string {
  switch (grade) {
    case "S":
      return dark
        ? "bg-emerald-500/22 text-emerald-300"
        : "bg-emerald-500/16 text-emerald-700";
    case "A":
      return dark
        ? "bg-sky-500/22 text-sky-300"
        : "bg-sky-500/16 text-sky-700";
    case "B":
      return dark
        ? "bg-indigo-500/22 text-indigo-300"
        : "bg-indigo-500/14 text-indigo-700";
    case "C":
      return dark
        ? "bg-amber-500/22 text-amber-300"
        : "bg-amber-500/16 text-amber-700";
    default:
      return dark
        ? "bg-rose-500/22 text-rose-300"
        : "bg-rose-500/16 text-rose-700";
  }
}

function getDepthBadgeClass(status: DepthStatus, dark: boolean): string {
  switch (status) {
    case "abundant":
      return dark
        ? "bg-emerald-500/20 text-emerald-300"
        : "bg-emerald-500/15 text-emerald-700";
    case "adequate":
      return dark
        ? "bg-sky-500/20 text-sky-300"
        : "bg-sky-500/15 text-sky-700";
    case "thin":
      return dark
        ? "bg-amber-500/20 text-amber-300"
        : "bg-amber-500/15 text-amber-700";
    case "critical":
      return dark
        ? "bg-rose-500/20 text-rose-300"
        : "bg-rose-500/15 text-rose-700";
  }
}

function getFamiliarityBadgeClass(
  fam: PositionFamiliarity,
  dark: boolean
): string {
  switch (fam) {
    case "natural":
      return dark
        ? "bg-emerald-500/18 text-emerald-300"
        : "bg-emerald-500/14 text-emerald-700";
    case "accomplished":
      return dark
        ? "bg-sky-500/18 text-sky-300"
        : "bg-sky-500/14 text-sky-700";
    case "unfamiliar":
      return dark
        ? "bg-amber-500/18 text-amber-300"
        : "bg-amber-500/14 text-amber-700";
    case "out_of_position":
      return dark
        ? "bg-rose-500/18 text-rose-300"
        : "bg-rose-500/14 text-rose-700";
  }
}

function getAttrPillClass(val: number, dark: boolean): string {
  if (val >= 16) {
    return dark
      ? "bg-emerald-500/20 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (val >= 13) {
    return dark ? "bg-sky-500/20 text-sky-300" : "bg-sky-500/15 text-sky-700";
  }
  if (val >= 10) {
    return dark
      ? "bg-amber-500/18 text-amber-300"
      : "bg-amber-500/15 text-amber-700";
  }
  return dark
    ? "bg-rose-500/18 text-rose-300"
    : "bg-rose-500/15 text-rose-700";
}

function getPitchMetaToneClass(verdict: MetaScoreResult["verdict"]): string {
  switch (verdict) {
    case "meta_monster":
      return "bg-emerald-500/25 text-emerald-300";
    case "overperformer":
      return "bg-sky-500/25 text-sky-300";
    case "ca_bloat":
      return "bg-rose-500/25 text-rose-300";
    case "balanced":
    default:
      return "bg-white/12 text-white/80";
  }
}

function formatMetaTooltip(
  meta: MetaScoreResult,
  customProfile?: CustomWeightProfile | null
): string {
  const gapStr =
    meta.efficiencyGap >= 0
      ? `+${meta.efficiencyGap.toFixed(1)}`
      : meta.efficiencyGap.toFixed(1);
  const parts = [
    `FM-Arena Meta: ${meta.metaScore.toFixed(1)}đ (${meta.verdictLabel})`,
    `Thể chất: ${meta.physicalIndex.toFixed(1)} · Hiệu suất vs CA: ${gapStr}`,
  ];
  if (customProfile && meta.customScore !== undefined) {
    parts.push(
      `Trọng số "${customProfile.name}": ${meta.customScore.toFixed(1)}đ`
    );
  }
  if (meta.thresholdWarnings.length > 0) {
    const warns = meta.thresholdWarnings
      .slice(0, 3)
      .map((w) => `${w.labelVi} ${w.value}`)
      .join(", ");
    parts.push(`Dưới ngưỡng 11: ${warns}`);
  }
  if (meta.isEstimated) {
    parts.push("Ước tính từ CA — bấm Quét FM27 để lấy 47 chỉ số thật");
  }
  return parts.join(" · ");
}

export const TacticalFitView: React.FC<TacticalFitViewProps> = ({
  dark,
  connected,
  clubName,
  squad,
  bridgeVersion,
  onFetchTactics,
  onOpenEntity,
  renderAvatar,
  currentGameDate,
  clubNation,
  currencySymbol,
  wagePeriod,
  onOpenRef,
  customWeightProfile,
  onOpenRoleWeightEditor,
  readOnlyMode,
}) => {
  const [viewMode, setViewMode] = useState<TacticalViewMode>("tactics");
  const [liveData, setLiveData] = useState<TacticsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [formationId, setFormationId] = useState<FormationId>(
    "4-2-3-1-gegenpress"
  );
  const [excludeUnavailable, setExcludeUnavailable] = useState(true);
  const [roleOverrides, setRoleOverrides] = useState<
    Partial<Record<string, RoleId>>
  >({});
  const [selectedSlotId, setSelectedSlotId] = useState<string>("ST");
  const [depthSort, setDepthSort] = useState<DepthSortKey>("slot");
  const [depthFilter, setDepthFilter] = useState<DepthFilterKey>("all");

  const mountedRef = useRef(true);
  const autoScanKeyRef = useRef<string>("");

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Reset live cache if club switches dramatically
  useEffect(() => {
    if (
      liveData &&
      clubName &&
      liveData.clubName &&
      liveData.clubName.toLowerCase() !== clubName.toLowerCase()
    ) {
      setLiveData(null);
      setScanNote(null);
      autoScanKeyRef.current = "";
    }
  }, [clubName, liveData]);

  const fallbackData = useMemo(
    () => buildFallbackTacticsFromSquad(squad, clubName ?? ""),
    [squad, clubName]
  );

  const activeData: TacticsResponse =
    liveData && liveData.ok && liveData.players.length > 0
      ? liveData
      : fallbackData;

  const isLiveMode =
    Boolean(liveData && liveData.ok && liveData.players.length > 0) &&
    activeData.source !== "fallback";

  const bestXI = useMemo(
    () =>
      computeOptimalBestXI(
        activeData.players,
        formationId,
        excludeUnavailable,
        roleOverrides
      ),
    [activeData.players, formationId, excludeUnavailable, roleOverrides]
  );

  const metaScoreByRefKey = useMemo(() => {
    const map = new Map<string, MetaScoreResult>();
    for (const p of activeData.players) {
      map.set(
        p.refKey,
        computePlayerMetaScore(
          {
            ca: p.ca,
            pa: p.pa,
            age: p.age,
            position: p.position,
            isGoalkeeper: p.isGoalkeeper,
            attrs: p.attrs as Partial<Record<string, number>>,
          },
          customWeightProfile
        )
      );
    }
    return map;
  }, [activeData.players, customWeightProfile]);

  // Keep selectedSlotId valid whenever formation changes
  useEffect(() => {
    if (!bestXI.slots.some((s) => s.slot.id === selectedSlotId)) {
      const preferred =
        bestXI.slots.find((s) => s.slot.code === "ST" || s.slot.code === "STL") ??
        bestXI.slots[0];
      if (preferred) setSelectedSlotId(preferred.slot.id);
    }
  }, [bestXI.slots, selectedSlotId]);

  const selectedAssignment: SlotAssignment | undefined = useMemo(
    () =>
      bestXI.slots.find((s) => s.slot.id === selectedSlotId) ?? bestXI.slots[0],
    [bestXI.slots, selectedSlotId]
  );

  const customRoleCount = useMemo(
    () => Object.keys(roleOverrides).length,
    [roleOverrides]
  );

  const sortedDepthSlots = useMemo(() => {
    const base =
      depthFilter === "gaps"
        ? bestXI.slots.filter(
            (s) => s.depthStatus === "critical" || s.depthStatus === "thin"
          )
        : [...bestXI.slots];

    if (depthSort === "score_asc") {
      base.sort((a, b) => (a.starter?.score ?? 0) - (b.starter?.score ?? 0));
    } else if (depthSort === "severity") {
      base.sort((a, b) => {
        const diff =
          DEPTH_SEVERITY_ORDER[a.depthStatus] -
          DEPTH_SEVERITY_ORDER[b.depthStatus];
        if (diff !== 0) return diff;
        return (a.starter?.score ?? 0) - (b.starter?.score ?? 0);
      });
    }
    return base;
  }, [bestXI.slots, depthFilter, depthSort]);

  const runScanTactics = useCallback(
    async (force: boolean) => {
      if (!connected) return;
      setLoading(true);
      if (force) setScanNote(null);
      try {
        const res = await onFetchTactics(force);
        if (!mountedRef.current) return;
        if (res && res.ok && Array.isArray(res.players) && res.players.length > 0) {
          setLiveData({ ...res, source: "live" });
          if (res.formation) {
            const detected = detectFormationId(res.formation);
            setFormationId(detected);
            setRoleOverrides({});
          }
          if (force) {
            setScanNote(
              `Đã quét ${res.players.length} cầu thủ cùng toàn bộ 47 chỉ số từ FM27.`
            );
          }
        } else if (force) {
          setScanNote(
            res?.error
              ? `Không thể đọc chiến thuật trực tiếp (${res.error}). Đang dùng chế độ ước tính từ dữ liệu đội hình.`
              : `Bridge ${bridgeVersion ? `v${bridgeVersion}` : "hiện tại"} chưa trả về 47 chỉ số chiến thuật — đang hiển thị chế độ ước tính từ CA & vị trí.`
          );
        }
      } catch (err) {
        if (!mountedRef.current) return;
        if (force) {
          const msg = err instanceof Error ? err.message : "Lỗi kết nối";
          setScanNote(
            `Quét chiến thuật thất bại (${msg}). Đang dùng chế độ ước tính từ đội hình.`
          );
        }
      } finally {
        if (mountedRef.current) setLoading(false);
      }
    },
    [connected, onFetchTactics, bridgeVersion]
  );

  // Auto-load 47 real FM27 attributes as soon as Tactical Fit opens (uses instant App-level cache on revisits)
  useEffect(() => {
    if (!connected) return;
    const key = `${clubName ?? ""}:${squad.length}`;
    if (autoScanKeyRef.current === key) return;
    autoScanKeyRef.current = key;
    void runScanTactics(false);
  }, [connected, clubName, squad.length, runScanTactics]);

  const handleScanTactics = () => {
    if (!connected || loading) return;
    void runScanTactics(true);
  };

  const handleSelectFormation = (nextId: FormationId) => {
    setFormationId(nextId);
    setRoleOverrides({});
  };

  const handleChangeSlotRole = (slotId: string, nextRole: RoleId) => {
    setRoleOverrides((prev) => {
      const slotDef = bestXI.formation.slots.find((s) => s.id === slotId);
      const next = { ...prev };
      if (slotDef && slotDef.defaultRole === nextRole) {
        delete next[slotId];
      } else {
        next[slotId] = nextRole;
      }
      return next;
    });
  };

  const renderPlayerAvatar = (
    player: TacticalPlayer,
    sizeClass = "w-8 h-8 text-[11px]"
  ) => {
    if (renderAvatar && player.uid > 0) {
      return (
        <div
          className={`${sizeClass} rounded-full overflow-hidden shrink-0 flex items-center justify-center surface-elevated`}
        >
          {renderAvatar(player.uid, player.name, "person")}
        </div>
      );
    }
    return (
      <div
        className={`${sizeClass} rounded-full shrink-0 flex items-center justify-center font-bold tracking-tight bg-accent-soft text-accent`}
      >
        {getInitials(player.name)}
      </div>
    );
  };

  const stableSlotCount = bestXI.abundantCount + bestXI.adequateCount;
  const gapSlotCount = bestXI.thinCount + bestXI.criticalCount;

  const handleOpenPlannerPlayer = useCallback(
    (p: SquadPlayer) => {
      if (onOpenRef) {
        onOpenRef(p.refKey, p.name, p.uid);
      } else {
        onOpenEntity(p.refKey, p.name);
      }
    },
    [onOpenRef, onOpenEntity]
  );

  const handleOpenPlannerRef = useCallback(
    (refKey: string, name: string, uid?: number) => {
      if (onOpenRef) {
        onOpenRef(refKey, name, uid);
      } else {
        onOpenEntity(refKey, name);
      }
    },
    [onOpenRef, onOpenEntity]
  );

  const handleAutoAssignSetPiecesInGame = useCallback(async () => {
    const res = await bridgeApi.editTactics({
      op: "set_piece_auto_takers",
    });
    if (!res.ok) {
      throw new Error(
        res.error || "Không thể áp dụng Auto-Pick cố định vào FM27."
      );
    }
  }, []);

  const selectedStarterMeta = selectedAssignment?.starter
    ? metaScoreByRefKey.get(selectedAssignment.starter.player.refKey)
    : undefined;

  return (
    <div className="space-y-4 pb-8">
      {/* ==================== 4-Mode Pill Switcher ==================== */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <nav
          aria-label="Chế độ Chiến thuật, Cân bằng & Ăn ý, Cố định & Quy hoạch 3 mùa"
          className="surface-well inline-flex flex-wrap items-center p-1 rounded-xl gap-1"
        >
          <button
            type="button"
            onClick={() => setViewMode("tactics")}
            className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-bold transition cursor-pointer whitespace-nowrap ${
              viewMode === "tactics"
                ? dark
                  ? "surface-elevated text-accent shadow-sm"
                  : "surface-card text-accent shadow-sm"
                : "ink-secondary hover:ink-primary"
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>Best XI &amp; Chiến thuật</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode("synergy")}
            className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-bold transition cursor-pointer whitespace-nowrap ${
              viewMode === "synergy"
                ? dark
                  ? "surface-elevated text-accent shadow-sm"
                  : "surface-card text-accent shadow-sm"
                : "ink-secondary hover:ink-primary"
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Cân bằng &amp; Ăn ý</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode("set_pieces")}
            className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-bold transition cursor-pointer whitespace-nowrap ${
              viewMode === "set_pieces"
                ? dark
                  ? "surface-elevated text-accent shadow-sm"
                  : "surface-card text-accent shadow-sm"
                : "ink-secondary hover:ink-primary"
            }`}
          >
            <Target className="w-3.5 h-3.5" />
            <span>Phân công Cố định</span>
          </button>

          <button
            type="button"
            onClick={() => setViewMode("planner")}
            className={`inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] font-bold transition cursor-pointer whitespace-nowrap ${
              viewMode === "planner"
                ? dark
                  ? "surface-elevated text-accent shadow-sm"
                  : "surface-card text-accent shadow-sm"
                : "ink-secondary hover:ink-primary"
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Quy hoạch 3 mùa &amp; Shortlist</span>
          </button>
        </nav>

        <div className="flex flex-wrap items-center gap-2">
          {viewMode === "tactics" && onOpenRoleWeightEditor && (
            <button
              type="button"
              onClick={onOpenRoleWeightEditor}
              title={
                customWeightProfile
                  ? `Đang bật bộ trọng số "${customWeightProfile.name}" — bấm để tùy chỉnh FM-Arena Meta & Role Weightings`
                  : "Tùy chỉnh bộ trọng số chỉ số FM-Arena Meta & Role Weightings"
              }
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-[11.5px] font-bold transition cursor-pointer whitespace-nowrap ${
                customWeightProfile
                  ? "bg-accent-soft text-accent"
                  : "btn-tonal"
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span className="max-w-[190px] truncate">
                {customWeightProfile
                  ? `Meta: ${customWeightProfile.name}`
                  : "Bộ trọng số Role"}
              </span>
            </button>
          )}

          {activeData.clubName && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full surface-elevated text-[11px] font-semibold ink-secondary">
              <Shield className="w-3 h-3 text-accent" />
              <span>{activeData.clubName}</span>
              {squad.length > 0 && (
                <span className="ink-muted tabular-nums">
                  · {squad.length} cầu thủ
                </span>
              )}
            </span>
          )}
        </div>
      </div>

      {viewMode === "planner" ? (
        <SquadPlannerPanel
          squad={squad}
          currentGameDate={currentGameDate}
          clubNation={clubNation}
          currencySymbol={currencySymbol ?? "£"}
          wagePeriod={wagePeriod}
          dark={dark}
          connected={connected}
          onOpenPlayer={handleOpenPlannerPlayer}
          onOpenRef={handleOpenPlannerRef}
        />
      ) : viewMode === "set_pieces" ? (
        <SetPieceLabPanel
          players={activeData.players}
          dark={dark}
          connected={connected}
          readOnlyMode={readOnlyMode}
          onOpenPlayer={handleOpenPlannerRef}
          onAutoAssignInGame={
            connected && !readOnlyMode
              ? handleAutoAssignSetPiecesInGame
              : undefined
          }
        />
      ) : viewMode === "synergy" ? (
        <TacticalSynergyPanel
          dark={dark}
          connected={connected}
          formationId={formationId}
          assignments={bestXI.slots}
          allPlayers={activeData.players}
          onOpenEntity={onOpenEntity}
        />
      ) : (
        <>
          {/* ==================== Hero Command Header ==================== */}
          <section className="surface-hero rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-accent-soft text-accent text-[11px] font-bold">
                <Compass className="w-3.5 h-3.5" />
                Tactical Fit & Best XI
              </span>
              {activeData.clubName && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full surface-elevated text-[11px] font-semibold ink-primary">
                  <Shield className="w-3 h-3 text-accent" />
                  {activeData.clubName}
                </span>
              )}
              {isLiveMode ? (
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                    dark
                      ? "bg-emerald-500/18 text-emerald-300"
                      : "bg-emerald-500/14 text-emerald-700"
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  47 chỉ số trực tiếp FM27
                </span>
              ) : (
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
                    dark
                      ? "bg-amber-500/18 text-amber-300"
                      : "bg-amber-500/14 text-amber-700"
                  }`}
                >
                  <Info className="w-3 h-3" />
                  Ước tính từ đội hình (CA/Vị trí)
                </span>
              )}
            </div>

            <h1 className="text-lg sm:text-xl font-extrabold tracking-tight ink-primary">
              Chấm Điểm Chiến Thuật, Vai Trò & Đội Hình Tối Ưu
            </h1>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] ink-secondary">
              <span>
                Thuật toán gán tối ưu Hungarian đảm bảo không trùng cầu thủ giữa
                11 vị trí.
              </span>
              {isLiveMode && activeData.tacticName && (
                <span className="inline-flex items-center gap-1 ink-primary font-semibold">
                  · Chiến thuật FM27: {activeData.tacticName}
                  {activeData.tacticalStyle
                    ? ` (${activeData.tacticalStyle})`
                    : ""}
                  {activeData.mentality ? ` · ${activeData.mentality}` : ""}
                  {activeData.familiarity > 0
                    ? ` · Quen thuộc ${activeData.familiarity}%`
                    : ""}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setExcludeUnavailable((v) => !v)}
              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-[12px] font-semibold whitespace-nowrap cursor-pointer transition ${
                excludeUnavailable ? "bg-accent-soft text-accent" : "btn-tonal"
              }`}
            >
              <HeartPulse className="w-3.5 h-3.5" />
              <span>Bỏ qua chấn thương/treo giò</span>
              {bestXI.unavailablePlayers.length > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
                    dark
                      ? "bg-rose-500/22 text-rose-300"
                      : "bg-rose-500/15 text-rose-700"
                  }`}
                >
                  {bestXI.unavailablePlayers.length}
                </span>
              )}
            </button>

            {customRoleCount > 0 && (
              <button
                type="button"
                onClick={() => setRoleOverrides({})}
                className="btn-tonal inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-[12px] font-semibold whitespace-nowrap cursor-pointer"
                title="Khôi phục vai trò mặc định của sơ đồ"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Đặt lại vai trò ({customRoleCount})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleScanTactics()}
              disabled={!connected || loading}
              className="btn-primary inline-flex items-center gap-2 h-9 px-4 rounded-xl text-[12px] whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              <span>
                {loading ? "Đang quét FM27..." : "Quét chiến thuật FM27"}
              </span>
            </button>
          </div>
        </div>

        {/* Formation Selector Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {FORMATION_LIST.map((f) => {
            const active = f.id === formationId;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => handleSelectFormation(f.id)}
                className={`h-8 px-3 rounded-xl text-[12px] font-semibold transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                  active ? "bg-accent shadow-sm" : "btn-tonal"
                }`}
              >
                <span>{f.name}</span>
                {active && (
                  <span className="text-[10px] opacity-80 hidden sm:inline">
                    · {f.styleTagVi}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Status / Scan Note */}
        {(!connected || scanNote) && (
          <div className="surface-well rounded-xl px-3.5 py-2.5 flex items-center gap-2 text-[12px] ink-secondary">
            {!connected ? (
              <>
                <WifiOff className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  Chưa kết nối FM27 Bridge — đang hiển thị phân tích từ danh sách
                  đội hình đã tải ({activeData.players.length} cầu thủ).
                </span>
              </>
            ) : (
              <>
                <Info className="w-4 h-4 text-accent shrink-0" />
                <span>{scanNote}</span>
              </>
            )}
          </div>
        )}

        {/* KPI Summary Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="surface-well h-full rounded-xl p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
                Độ tương thích Best XI
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-extrabold tabular-nums ink-primary">
                  {bestXI.overallFit}%
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold ${getGradeBadgeClass(
                    bestXI.overallGrade,
                    dark
                  )}`}
                >
                  Hạng {bestXI.overallGrade}
                </span>
              </div>
            </div>
            <div className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Target className="w-4.5 h-4.5" />
            </div>
          </div>

          <div className="surface-well h-full rounded-xl p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
                CA trung bình XI
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-extrabold tabular-nums ink-primary">
                  {bestXI.avgCa || "—"}
                </span>
                {bestXI.avgAge > 0 && (
                  <span className="text-[11px] font-semibold ink-secondary tabular-nums">
                    Tuổi TB {bestXI.avgAge}
                  </span>
                )}
              </div>
            </div>
            <div className="w-9 h-9 rounded-xl surface-elevated ink-primary flex items-center justify-center shrink-0">
              <Users className="w-4.5 h-4.5" />
            </div>
          </div>

          <div className="surface-well h-full rounded-xl p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
                Vị trí đủ chiều sâu
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-extrabold tabular-nums ink-primary">
                  {stableSlotCount}/11
                </span>
                <span className="text-[11px] font-semibold ink-secondary">
                  {bestXI.abundantCount} dư dả
                </span>
              </div>
            </div>
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                dark
                  ? "bg-emerald-500/18 text-emerald-300"
                  : "bg-emerald-500/14 text-emerald-700"
              }`}
            >
              <CheckCircle2 className="w-4.5 h-4.5" />
            </div>
          </div>

          <div className="surface-well h-full rounded-xl p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold ink-muted uppercase tracking-wider">
                Lỗ hổng cần bổ sung
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="text-2xl font-extrabold tabular-nums ink-primary">
                  {gapSlotCount}
                </span>
                <span className="text-[11px] font-semibold ink-secondary">
                  {bestXI.criticalCount > 0
                    ? `${bestXI.criticalCount} cấp bách`
                    : "Không có cấp bách"}
                </span>
              </div>
            </div>
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                bestXI.criticalCount > 0
                  ? dark
                    ? "bg-rose-500/18 text-rose-300"
                    : "bg-rose-500/14 text-rose-700"
                  : dark
                  ? "bg-amber-500/18 text-amber-300"
                  : "bg-amber-500/14 text-amber-700"
              }`}
            >
              <Radar className="w-4.5 h-4.5" />
            </div>
          </div>
        </div>
      </section>

      {/* ==================== Interactive FM27 Tactics & Set Pieces Control Bar ==================== */}
      <TacticsEditBar
        dark={dark}
        connected={connected}
        onAfterEdit={() => void handleScanTactics()}
      />

      {/* ==================== Empty State ==================== */}
      {activeData.players.length === 0 ? (
        <section className="surface-card rounded-2xl p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl surface-elevated mx-auto flex items-center justify-center ink-muted">
            <Users className="w-6 h-6" />
          </div>
          <h2 className="text-base font-bold ink-primary">
            Chưa có dữ liệu cầu thủ để chấm điểm chiến thuật
          </h2>
          <p className="text-[13px] ink-secondary max-w-md mx-auto">
            Kết nối FM27 Bridge rồi bấm{" "}
            <strong className="ink-primary">Quét chiến thuật FM27</strong> hoặc
            tải danh sách đội hình CLB để hệ thống tính toán Best XI tự động.
          </p>
        </section>
      ) : (
        <>
          {/* ==================== Main Split: 2D Tactical Pitch + Slot Inspector ==================== */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-stretch">
            {/* Left 7 Cols: Interactive 2D SVG Tactical Pitch */}
            <section className="xl:col-span-7 surface-card rounded-2xl p-4 flex flex-col gap-3 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-bold ink-primary">
                      Sơ đồ Best XI · {bestXI.formation.name}
                    </h2>
                    <span className="px-2 py-0.5 rounded-full surface-elevated text-[10px] font-bold ink-secondary">
                      {bestXI.formation.styleTagVi}
                    </span>
                  </div>
                  <p className="text-[11px] ink-muted mt-0.5">
                    Bấm vào từng vị trí trên sân để đổi vai trò FM và xem độ sâu
                    ứng viên.
                  </p>
                </div>

                {/* Fit % Color Legend */}
                <div className="flex items-center gap-2 text-[10px] font-semibold ink-muted">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                    85+
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-sky-400" />
                    75+
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-amber-400" />
                    62+
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-rose-400" />
                    &lt;62
                  </span>
                </div>
              </div>

              {/* 2D Stadium Turf Canvas (Zero Borders, Pure Tonal Elevation) */}
              <div
                className="relative w-full flex-1 min-h-[540px] sm:min-h-[580px] rounded-2xl overflow-hidden select-none"
                style={{
                  background:
                    "radial-gradient(125% 85% at 50% 0%, #1d4936 0%, #133426 48%, #0c231a 100%)",
                  boxShadow: dark
                    ? "0 16px 36px -16px rgba(0, 0, 0, 0.72), inset 0 1px 0 rgba(255, 255, 255, 0.07)"
                    : "0 14px 32px -14px rgba(10, 38, 25, 0.28), inset 0 1px 0 rgba(255, 255, 255, 0.14)",
                }}
              >
                {/* Mowed Stadium Turf Stripes */}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      "repeating-linear-gradient(180deg, rgba(255,255,255,0.036) 0px, rgba(255,255,255,0.036) 36px, rgba(0,0,0,0.03) 36px, rgba(0,0,0,0.03) 72px)",
                  }}
                />

                {/* Soft Floodlight Vignette */}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      "radial-gradient(circle at 50% 48%, transparent 45%, rgba(4, 14, 10, 0.48) 100%)",
                  }}
                />

                {/* Crisp Architectural SVG Pitch Lines */}
                <svg
                  viewBox="0 0 160 110"
                  preserveAspectRatio="none"
                  className="absolute inset-0 w-full h-full opacity-30 pointer-events-none"
                >
                  <rect
                    x="4"
                    y="4"
                    width="152"
                    height="102"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <line
                    x1="4"
                    y1="55"
                    x2="156"
                    y2="55"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <circle
                    cx="80"
                    cy="55"
                    r="12"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <circle cx="80" cy="55" r="1.2" fill="white" />
                  {/* Top Penalty Area */}
                  <rect
                    x="42"
                    y="4"
                    width="76"
                    height="18"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <rect
                    x="60"
                    y="4"
                    width="40"
                    height="7"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <circle cx="80" cy="15.5" r="0.9" fill="white" />
                  <path
                    d="M 66 22 A 15 9.5 0 0 0 94 22"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  {/* Bottom Penalty Area */}
                  <rect
                    x="42"
                    y="88"
                    width="76"
                    height="18"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <rect
                    x="60"
                    y="99"
                    width="40"
                    height="7"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <circle cx="80" cy="94.5" r="0.9" fill="white" />
                  <path
                    d="M 66 88 A 15 9.5 0 0 1 94 88"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  {/* Corner Arcs */}
                  <path
                    d="M 4 7.5 A 3.5 3.5 0 0 0 7.5 4"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <path
                    d="M 152.5 4 A 3.5 3.5 0 0 0 156 7.5"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <path
                    d="M 4 102.5 A 3.5 3.5 0 0 1 7.5 106"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <path
                    d="M 152.5 106 A 3.5 3.5 0 0 1 156 102.5"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>

                {/* 11 Interactive Best XI Player Nodes */}
                {bestXI.slots.map((item) => {
                  const isSelected = selectedAssignment?.slot.id === item.slot.id;
                  const starter = item.starter;
                  const score = starter?.score ?? 0;
                  const pillTone = getPitchPillTone(score);
                  const isCustomRole = Boolean(roleOverrides[item.slot.id]);
                  const starterMeta = starter
                    ? metaScoreByRefKey.get(starter.player.refKey)
                    : undefined;
                  const displayMeta =
                    starterMeta &&
                    customWeightProfile &&
                    starterMeta.customScore !== undefined
                      ? starterMeta.customScore
                      : starterMeta?.metaScore;

                  return (
                    <button
                      key={item.slot.id}
                      type="button"
                      onClick={() => setSelectedSlotId(item.slot.id)}
                      onDoubleClick={() => {
                        if (starter) {
                          onOpenEntity(
                            starter.player.refKey,
                            starter.player.name
                          );
                        }
                      }}
                      title={
                        starterMeta
                          ? formatMetaTooltip(starterMeta, customWeightProfile)
                          : undefined
                      }
                      style={{
                        left: `${item.slot.x}%`,
                        top: `${item.slot.y}%`,
                        backgroundColor: isSelected
                          ? "rgba(18, 25, 36, 0.96)"
                          : "rgba(12, 18, 26, 0.84)",
                        boxShadow: isSelected
                          ? "0 0 0 2px var(--accent), 0 14px 30px -6px rgba(0, 0, 0, 0.72)"
                          : "0 8px 20px -6px rgba(0, 0, 0, 0.58)",
                      }}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 w-[108px] sm:w-[122px] rounded-xl px-2 py-1.5 text-left transition-transform duration-150 cursor-pointer backdrop-blur-md ${
                        isSelected ? "scale-[1.06] z-20" : "hover:scale-[1.04] z-10"
                      }`}
                    >
                      {/* Top Row: Avatar + Fit % Pill */}
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="relative shrink-0">
                          {starter ? (
                            renderPlayerAvatar(
                              starter.player,
                              "w-7 h-7 text-[10px]"
                            )
                          ) : (
                            <div className="w-7 h-7 rounded-full bg-white/10 text-white/60 flex items-center justify-center text-[10px] font-bold">
                              ?
                            </div>
                          )}
                          {starter &&
                            (starter.player.injured ||
                              starter.player.suspended) && (
                              <span
                                title={
                                  starter.player.injured
                                    ? starter.player.injuryDescription ||
                                      "Đang chấn thương"
                                    : "Đang bị treo giò"
                                }
                                className={`absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ${
                                  starter.player.injured
                                    ? "bg-rose-500"
                                    : "bg-amber-400"
                                }`}
                              />
                            )}
                        </div>

                        <div className="flex flex-col items-end min-w-0">
                          <span
                            style={{
                              backgroundColor: pillTone.bg,
                              color: pillTone.text,
                            }}
                            className="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums leading-none"
                          >
                            {starter ? `${score}%` : "—"}
                          </span>
                          <div className="mt-0.5 flex items-center gap-1">
                            <span className="text-[9px] font-bold text-white/70 tabular-nums leading-none">
                              CA {starter?.player.ca || "—"}
                            </span>
                            {starterMeta && displayMeta !== undefined && (
                              <span
                                className={`px-1 py-0.5 rounded text-[8.5px] font-extrabold tabular-nums leading-none ${getPitchMetaToneClass(
                                  starterMeta.verdict
                                )}`}
                              >
                                M{Math.round(displayMeta)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Player Name */}
                      <div className="mt-1.5 truncate text-[11px] font-bold text-white leading-tight">
                        {starter
                          ? getShortPlayerName(starter.player.name)
                          : "Thiếu người"}
                      </div>

                      {/* Slot + Role Badge Row */}
                      <div className="mt-1 flex items-center justify-between gap-1">
                        <span className="text-[9px] font-bold uppercase tracking-wide text-white/65">
                          {item.slot.code}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold tracking-wide leading-none ${
                            isCustomRole
                              ? "bg-accent text-[var(--accent-fg)]"
                              : "bg-white/12 text-white/90"
                          }`}
                        >
                          {item.role.code}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Bench / Unavailable Quick Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] ink-secondary px-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold ink-primary">
                    Dự bị khả dụng: {bestXI.benchPlayers.length}
                  </span>
                  {bestXI.unavailablePlayers.length > 0 && (
                    <span className="inline-flex items-center gap-1 text-rose-400 font-semibold">
                      <Ban className="w-3 h-3" />
                      Vắng mặt (chấn thương/treo giò):{" "}
                      {bestXI.unavailablePlayers.length}
                    </span>
                  )}
                </div>
                <span className="ink-muted">
                  Nhấp đúp vào cầu thủ trên sân để mở hồ sơ chỉnh sửa
                </span>
              </div>
            </section>

            {/* Right 5 Cols: Slot Inspector & Role Switcher Drawer */}
            <section className="xl:col-span-5 surface-card rounded-2xl p-4 flex flex-col gap-3.5 min-w-0">
              {selectedAssignment ? (
                <>
                  {/* Inspector Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-lg bg-accent-soft text-accent text-[11px] font-extrabold">
                          {selectedAssignment.slot.code}
                        </span>
                        <h2 className="text-sm font-bold ink-primary truncate">
                          {selectedAssignment.slot.labelVi}
                        </h2>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${getDepthBadgeClass(
                            selectedAssignment.depthStatus,
                            dark
                          )}`}
                        >
                          {selectedAssignment.depthLabelVi}
                        </span>
                      </div>
                      <p className="text-[11px] ink-secondary mt-1">
                        Vai trò hiện tại:{" "}
                        <strong className="ink-primary">
                          {selectedAssignment.role.code} ·{" "}
                          {selectedAssignment.role.nameVi}
                        </strong>{" "}
                        — {selectedAssignment.role.descriptionVi}
                      </p>
                    </div>
                  </div>

                  {/* Interactive FM Role Switcher */}
                  <div className="surface-well rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider ink-muted">
                        Đổi vai trò FM (Tự động tính lại Best XI)
                      </span>
                      {roleOverrides[selectedAssignment.slot.id] && (
                        <button
                          type="button"
                          onClick={() =>
                            handleChangeSlotRole(
                              selectedAssignment.slot.id,
                              selectedAssignment.slot.defaultRole
                            )
                          }
                          className="text-[10px] font-semibold text-accent hover:underline cursor-pointer"
                        >
                          Mặc định ({selectedAssignment.slot.defaultRole})
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {getRolesForSlot(selectedAssignment.slot).map((r) => {
                        const isCurrent = r.id === selectedAssignment.roleId;
                        return (
                          <button
                            key={r.id}
                            type="button"
                            onClick={() =>
                              handleChangeSlotRole(
                                selectedAssignment.slot.id,
                                r.id
                              )
                            }
                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition cursor-pointer flex items-center gap-1 ${
                              isCurrent ? "bg-accent" : "btn-tonal"
                            }`}
                          >
                            <span className="font-extrabold">{r.code}</span>
                            <span className="opacity-85">{r.nameVi}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Active Starter Card + Attribute Breakdown */}
                  {selectedAssignment.starter ? (
                    <div className="surface-well rounded-xl p-3 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          {renderPlayerAvatar(
                            selectedAssignment.starter.player,
                            "w-10 h-10 text-xs"
                          )}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[13px] font-bold ink-primary truncate">
                                {selectedAssignment.starter.player.name}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${getFamiliarityBadgeClass(
                                  selectedAssignment.starter.familiarity,
                                  dark
                                )}`}
                              >
                                {selectedAssignment.starter.familiarityLabelVi}
                              </span>
                            </div>
                            <div className="text-[11px] ink-secondary flex flex-wrap items-center gap-2 mt-0.5 tabular-nums">
                              <span>
                                {selectedAssignment.starter.player.position ||
                                  "Chưa rõ vị trí"}
                              </span>
                              <span>·</span>
                              <span>
                                CA{" "}
                                <strong className="ink-primary">
                                  {selectedAssignment.starter.player.ca || "—"}
                                </strong>
                              </span>
                              {selectedAssignment.starter.player.pa > 0 && (
                                <span>
                                  PA {selectedAssignment.starter.player.pa}
                                </span>
                              )}
                              {selectedAssignment.starter.player.age > 0 && (
                                <span>
                                  {selectedAssignment.starter.player.age} tuổi
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="text-right">
                            <div
                              className={`px-2 py-0.5 rounded-lg text-[12px] font-extrabold tabular-nums ${getFitToneClass(
                                selectedAssignment.starter.score,
                                dark
                              )}`}
                            >
                              {selectedAssignment.starter.score}%
                            </div>
                            <div className="text-[10px] ink-muted mt-0.5 font-semibold">
                              Hạng {selectedAssignment.starter.grade}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              onOpenEntity(
                                selectedAssignment.starter!.player.refKey,
                                selectedAssignment.starter!.player.name
                              )
                            }
                            title="Mở hồ sơ cầu thủ"
                            className="btn-tonal w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer"
                          >
                            <ArrowUpRight className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* FM-Arena Meta Score & Custom Role Weighting Strip */}
                      {selectedStarterMeta && (
                        <div
                          title={formatMetaTooltip(
                            selectedStarterMeta,
                            customWeightProfile
                          )}
                          className="surface-card rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-1.5"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-extrabold tabular-nums ${getMetaVerdictBadgeClass(
                                selectedStarterMeta.verdict,
                                dark
                              )}`}
                            >
                              <Zap className="w-3 h-3 shrink-0" />
                              <span>
                                Meta {selectedStarterMeta.metaScore.toFixed(1)}
                              </span>
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${getMetaVerdictBadgeClass(
                                selectedStarterMeta.verdict,
                                dark
                              )}`}
                            >
                              {selectedStarterMeta.verdictLabel}
                            </span>
                            {customWeightProfile &&
                              selectedStarterMeta.customScore !== undefined && (
                                <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10px] font-bold tabular-nums">
                                  {customWeightProfile.name}:{" "}
                                  {selectedStarterMeta.customScore.toFixed(1)}
                                </span>
                              )}
                          </div>

                          <div className="flex items-center gap-2 text-[10px] font-semibold ink-muted tabular-nums">
                            <span>
                              Thể chất{" "}
                              <strong className="ink-primary">
                                {selectedStarterMeta.physicalIndex.toFixed(0)}
                              </strong>
                            </span>
                            <span>
                              {selectedStarterMeta.efficiencyGap >= 0
                                ? `+${selectedStarterMeta.efficiencyGap.toFixed(1)}`
                                : selectedStarterMeta.efficiencyGap.toFixed(1)}{" "}
                              vs CA
                            </span>
                          </div>
                        </div>
                      )}

                      {/* Strengths & Gaps */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div className="surface-card rounded-lg p-2 space-y-1">
                          <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-500">
                            <TrendingUp className="w-3 h-3" />
                            <span>Điểm mạnh nổi bật</span>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {selectedAssignment.starter.strengths.map((st) => (
                              <span
                                key={st.attr}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold tabular-nums ${
                                  dark
                                    ? "bg-emerald-500/16 text-emerald-300"
                                    : "bg-emerald-500/12 text-emerald-700"
                                }`}
                              >
                                {st.labelVi} {st.value}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className="surface-card rounded-lg p-2 space-y-1">
                          <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-rose-500">
                            <TrendingDown className="w-3 h-3" />
                            <span>Điểm yếu cần cải thiện</span>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {selectedAssignment.starter.gaps.map((g) => (
                              <span
                                key={g.attr}
                                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold tabular-nums ${
                                  dark
                                    ? "bg-rose-500/16 text-rose-300"
                                    : "bg-rose-500/12 text-rose-700"
                                }`}
                              >
                                {g.labelVi} {g.value}
                              </span>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Key Attributes Grid */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider ink-muted">
                          <span>
                            Chỉ số trọng tâm ({selectedAssignment.role.code})
                          </span>
                          {selectedAssignment.starter.isEstimated && (
                            <span className="text-amber-500 normal-case font-semibold">
                              Ước tính từ CA (bấm Quét để lấy 47 chỉ số thật)
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          {selectedAssignment.starter.breakdown
                            .slice(0, 10)
                            .map((item) => (
                              <div
                                key={item.attr}
                                className="surface-card rounded-lg px-2 py-1 flex items-center justify-between gap-1.5"
                              >
                                <span className="text-[11px] ink-secondary truncate flex items-center gap-1">
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                      item.isKey
                                        ? "bg-emerald-400"
                                        : "bg-sky-400/70"
                                    }`}
                                  />
                                  <span className="truncate">
                                    {item.labelVi}
                                  </span>
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold tabular-nums shrink-0 ${getAttrPillClass(
                                    item.value,
                                    dark
                                  )}`}
                                >
                                  {item.value}
                                </span>
                              </div>
                            ))}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="surface-well rounded-xl p-4 text-center text-[12px] ink-muted">
                      Không có cầu thủ khả dụng cho vị trí này.
                    </div>
                  )}

                  {/* Top 5 Candidates List */}
                  <div className="space-y-2 flex-1 flex flex-col min-h-0">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold uppercase tracking-wider ink-muted flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-accent" />
                        Top 5 ứng viên cho {selectedAssignment.slot.code} (
                        {selectedAssignment.role.code})
                      </span>
                      <span className="text-[10px] ink-muted">
                        Bấm để mở hồ sơ
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      {selectedAssignment.topCandidates.map((cand, idx) => {
                        const candMeta = metaScoreByRefKey.get(
                          cand.fit.player.refKey
                        );
                        const candMetaVal =
                          candMeta &&
                          customWeightProfile &&
                          candMeta.customScore !== undefined
                            ? candMeta.customScore
                            : candMeta?.metaScore;
                        return (
                          <button
                            key={cand.fit.player.refKey}
                            type="button"
                            onClick={() =>
                              onOpenEntity(
                                cand.fit.player.refKey,
                                cand.fit.player.name
                              )
                            }
                            className={`w-full rounded-xl px-2.5 py-2 flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                              cand.isStarterHere
                                ? "bg-accent-soft"
                                : "surface-well row-interactive"
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="w-4 text-[11px] font-extrabold tabular-nums ink-muted text-center shrink-0">
                                #{idx + 1}
                              </span>
                              {renderPlayerAvatar(
                                cand.fit.player,
                                "w-7 h-7 text-[10px]"
                              )}
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  <span className="text-[12px] font-bold ink-primary truncate">
                                    {cand.fit.player.name}
                                  </span>
                                  {cand.isStarterHere ? (
                                    <span className="px-1.5 py-0.5 rounded bg-accent text-[9px] font-extrabold leading-none">
                                      ĐÁ CHÍNH
                                    </span>
                                  ) : cand.startingSlotLabel ? (
                                    <span className="px-1.5 py-0.5 rounded surface-elevated text-[9px] font-semibold ink-secondary leading-none">
                                      Đá chính: {cand.startingSlotLabel}
                                    </span>
                                  ) : null}
                                </div>
                                <div className="text-[10px] ink-muted flex items-center gap-1.5 mt-0.5">
                                  <span className="truncate">
                                    {cand.fit.player.position || "—"}
                                  </span>
                                  <span>·</span>
                                  <span className="ink-secondary font-semibold">
                                    {cand.fit.familiarityLabelVi}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[10px] font-semibold ink-muted tabular-nums">
                                CA {cand.fit.player.ca || "—"}
                              </span>
                              {candMeta && candMetaVal !== undefined && (
                                <span
                                  title={formatMetaTooltip(
                                    candMeta,
                                    customWeightProfile
                                  )}
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${getMetaVerdictBadgeClass(
                                    candMeta.verdict,
                                    dark
                                  )}`}
                                >
                                  <span>M {Math.round(candMetaVal)}</span>
                                  {candMeta.verdict !== "balanced" && (
                                    <span className="hidden sm:inline font-semibold">
                                      · {candMeta.verdictLabel}
                                    </span>
                                  )}
                                </span>
                              )}
                              <span
                                className={`px-2 py-0.5 rounded-lg text-[11px] font-extrabold tabular-nums ${getFitToneClass(
                                  cand.fit.score,
                                  dark
                                )}`}
                              >
                                {cand.fit.score}%
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              ) : null}
            </section>
          </div>

          {/* ==================== Bottom Panel: Squad Depth Matrix & Transfer Gap Radar ==================== */}
          <section className="surface-card rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
              <div>
                <h2 className="text-sm sm:text-base font-bold ink-primary flex items-center gap-2">
                  <Crosshair className="w-4 h-4 text-accent" />
                  Ma trận Độ dày Đội hình & Lỗ hổng Tuyển mộ
                </h2>
                <p className="text-[11px] ink-secondary mt-0.5">
                  Đánh giá lớp kế cận ở từng vị trí của sơ đồ{" "}
                  <strong className="ink-primary">
                    {bestXI.formation.name}
                  </strong>{" "}
                  và chỉ ra các chỉ số cần tìm khi săn cầu thủ.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Filter Pills */}
                <div className="surface-well p-0.5 rounded-xl inline-flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => setDepthFilter("all")}
                    className={`h-7 px-2.5 rounded-[10px] text-[11px] font-semibold inline-flex items-center cursor-pointer transition whitespace-nowrap ${
                      depthFilter === "all" ? "bg-accent" : "btn-ghost"
                    }`}
                  >
                    Tất cả (11)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDepthFilter("gaps")}
                    className={`h-7 px-2.5 rounded-[10px] text-[11px] font-semibold inline-flex items-center cursor-pointer transition whitespace-nowrap ${
                      depthFilter === "gaps" ? "bg-accent" : "btn-ghost"
                    }`}
                  >
                    Cần bổ sung ({gapSlotCount})
                  </button>
                </div>

                {/* Sort Selector */}
                <button
                  type="button"
                  onClick={() =>
                    setDepthSort((prev) =>
                      prev === "slot"
                        ? "severity"
                        : prev === "severity"
                        ? "score_asc"
                        : "slot"
                    )
                  }
                  className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-xl text-[11px] font-semibold whitespace-nowrap cursor-pointer"
                >
                  <ArrowUpDown className="w-3.5 h-3.5 text-accent" />
                  <span>
                    {depthSort === "slot"
                      ? "Sắp xếp: Vị trí sơ đồ"
                      : depthSort === "severity"
                      ? "Sắp xếp: Mức thiếu hụt"
                      : "Sắp xếp: Điểm thấp → cao"}
                  </span>
                </button>
              </div>
            </div>

            {/* Borderless Depth Matrix Table */}
            <div className="overflow-x-auto rounded-xl surface-well">
              <table className="w-full text-left min-w-[780px]" cellSpacing={0}>
                <thead>
                  <tr className="surface-elevated text-[10px] font-bold uppercase tracking-wider ink-muted">
                    <th className="py-2.5 px-3">Vị trí & Vai trò</th>
                    <th className="py-2.5 px-3">Đá chính (Starter)</th>
                    <th className="py-2.5 px-3">Dự bị 1 (Backup)</th>
                    <th className="py-2.5 px-3">Lựa chọn 3 (3rd)</th>
                    <th className="py-2.5 px-3">Độ dày</th>
                    <th className="py-2.5 px-3">Chỉ số cần bổ sung</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedDepthSlots.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-8 text-center text-[12px] ink-secondary"
                      >
                        Tuyệt vời! Không có vị trí nào bị mỏng hoặc thiếu cấp
                        bách trong sơ đồ này.
                      </td>
                    </tr>
                  ) : (
                    sortedDepthSlots.map((row) => {
                      const isRowSelected =
                        selectedAssignment?.slot.id === row.slot.id;
                      return (
                        <tr
                          key={row.slot.id}
                          onClick={() => setSelectedSlotId(row.slot.id)}
                          className={`row-zebra row-interactive cursor-pointer text-[12px] ${
                            isRowSelected ? "bg-accent-soft" : ""
                          }`}
                        >
                          {/* Slot & Role */}
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded-md surface-elevated text-[10px] font-extrabold ink-primary tabular-nums">
                                {row.slot.code}
                              </span>
                              <div>
                                <div className="font-bold ink-primary text-[12px]">
                                  {row.role.code} · {row.role.nameVi}
                                </div>
                                <div className="text-[10px] ink-muted">
                                  {row.slot.labelVi}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Starter */}
                          <td className="py-2.5 px-3">
                            {row.starter ? (
                              (() => {
                                const rowStarterMeta = metaScoreByRefKey.get(
                                  row.starter.player.refKey
                                );
                                const rowMetaVal =
                                  rowStarterMeta &&
                                  customWeightProfile &&
                                  rowStarterMeta.customScore !== undefined
                                    ? rowStarterMeta.customScore
                                    : rowStarterMeta?.metaScore;
                                return (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenEntity(
                                        row.starter!.player.refKey,
                                        row.starter!.player.name
                                      );
                                    }}
                                    className="inline-flex flex-wrap items-center gap-1.5 hover:opacity-85 cursor-pointer text-left"
                                  >
                                    <span className="font-bold ink-primary">
                                      {row.starter.player.name}
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold tabular-nums ${getFitToneClass(
                                        row.starter.score,
                                        dark
                                      )}`}
                                    >
                                      {row.starter.score}%
                                    </span>
                                    <span className="text-[10px] ink-muted tabular-nums">
                                      CA {row.starter.player.ca || "—"}
                                    </span>
                                    {rowStarterMeta &&
                                      rowMetaVal !== undefined && (
                                        <span
                                          title={formatMetaTooltip(
                                            rowStarterMeta,
                                            customWeightProfile
                                          )}
                                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold tabular-nums ${getMetaVerdictBadgeClass(
                                            rowStarterMeta.verdict,
                                            dark
                                          )}`}
                                        >
                                          <span>
                                            M {Math.round(rowMetaVal)}
                                          </span>
                                          {rowStarterMeta.verdict !==
                                            "balanced" && (
                                            <span>
                                              · {rowStarterMeta.verdictLabel}
                                            </span>
                                          )}
                                        </span>
                                      )}
                                  </button>
                                );
                              })()
                            ) : (
                              <span className="text-[11px] text-rose-400 font-semibold">
                                Trống
                              </span>
                            )}
                          </td>

                          {/* Backup */}
                          <td className="py-2.5 px-3">
                            {row.backup ? (
                              (() => {
                                const rowBackupMeta = metaScoreByRefKey.get(
                                  row.backup.fit.player.refKey
                                );
                                const backupMetaVal =
                                  rowBackupMeta &&
                                  customWeightProfile &&
                                  rowBackupMeta.customScore !== undefined
                                    ? rowBackupMeta.customScore
                                    : rowBackupMeta?.metaScore;
                                return (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onOpenEntity(
                                        row.backup!.fit.player.refKey,
                                        row.backup!.fit.player.name
                                      );
                                    }}
                                    className="inline-flex flex-wrap items-center gap-1.5 hover:opacity-85 cursor-pointer text-left"
                                  >
                                    <span className="font-semibold ink-primary">
                                      {row.backup.fit.player.name}
                                    </span>
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums ${getFitToneClass(
                                        row.backup.fit.score,
                                        dark
                                      )}`}
                                    >
                                      {row.backup.fit.score}%
                                    </span>
                                    {rowBackupMeta &&
                                      backupMetaVal !== undefined && (
                                        <span
                                          title={formatMetaTooltip(
                                            rowBackupMeta,
                                            customWeightProfile
                                          )}
                                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold tabular-nums ${getMetaVerdictBadgeClass(
                                            rowBackupMeta.verdict,
                                            dark
                                          )}`}
                                        >
                                          M {Math.round(backupMetaVal)}
                                        </span>
                                      )}
                                    {row.backup.startingSlotLabel && (
                                      <span
                                        title={`Đang đá chính ở ${row.backup.startingSlotLabel}`}
                                        className="px-1 py-0.5 rounded surface-elevated text-[9px] font-semibold ink-muted"
                                      >
                                        Kiêm ({row.backup.startingSlotLabel})
                                      </span>
                                    )}
                                  </button>
                                );
                              })()
                            ) : (
                              <span className="text-[11px] ink-muted">
                                Không có
                              </span>
                            )}
                          </td>

                          {/* 3rd Choice */}
                          <td className="py-2.5 px-3">
                            {row.thirdChoice ? (
                              <div className="inline-flex items-center gap-1.5 text-[11px]">
                                <span className="ink-secondary font-medium">
                                  {getShortPlayerName(
                                    row.thirdChoice.fit.player.name
                                  )}
                                </span>
                                <span className="ink-muted tabular-nums">
                                  {row.thirdChoice.fit.score}%
                                </span>
                              </div>
                            ) : (
                              <span className="text-[11px] ink-muted">—</span>
                            )}
                          </td>

                          {/* Depth Status */}
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${getDepthBadgeClass(
                                row.depthStatus,
                                dark
                              )}`}
                            >
                              {row.depthLabelVi}
                            </span>
                          </td>

                          {/* Missing Attrs to Scout */}
                          <td className="py-2.5 px-3">
                            <div className="flex flex-wrap gap-1">
                              {row.missingAttrs.slice(0, 3).map((attr) => (
                                <span
                                  key={attr.attr}
                                  className="px-1.5 py-0.5 rounded surface-card text-[10px] font-semibold ink-secondary"
                                >
                                  {attr.labelVi}
                                  {attr.value > 0 ? ` (${attr.value})` : ""}
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Transfer Gap Radar Cards */}
            {bestXI.recruitmentGaps.length > 0 && (
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider ink-muted">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  <span>
                    Gợi ý Tuyển mộ ưu tiên ({bestXI.recruitmentGaps.length} vị
                    trí)
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                  {bestXI.recruitmentGaps.map((gap) => {
                    const roleMeta = TACTICAL_ROLES[gap.roleId];
                    return (
                      <button
                        key={gap.slotId}
                        type="button"
                        onClick={() => setSelectedSlotId(gap.slotId)}
                        className="surface-card-interactive rounded-xl p-3 text-left space-y-2 cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="px-2 py-0.5 rounded-md surface-elevated text-[10px] font-extrabold ink-primary">
                              {gap.slotCode}
                            </span>
                            <span className="text-[12px] font-bold ink-primary">
                              {roleMeta.code} · {gap.roleNameVi}
                            </span>
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${getDepthBadgeClass(
                              gap.severity,
                              dark
                            )}`}
                          >
                            {gap.severity === "critical" ? "Cấp bách" : "Mỏng"}
                          </span>
                        </div>

                        <p className="text-[11px] ink-secondary leading-relaxed">
                          {gap.reasonVi}
                        </p>

                        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                          <div className="flex flex-wrap gap-1">
                            {gap.targetAttrs.map((attrName) => (
                              <span
                                key={attrName}
                                className="px-1.5 py-0.5 rounded bg-accent-soft text-accent text-[10px] font-semibold"
                              >
                                {attrName}
                              </span>
                            ))}
                          </div>
                          <span className="text-[10px] font-bold ink-muted tabular-nums">
                            Mục tiêu CA ≥ {gap.suggestedMinCa}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>
        </>
      )}
        </>
      )}
    </div>
  );
};

export default TacticalFitView;
