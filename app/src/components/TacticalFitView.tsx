import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  ArrowUpRight,
  Ban,
  BatteryLow,
  CheckCircle2,
  Compass,
  Crosshair,
  Eye,
  GitCompareArrows,
  Grid3x3,
  GripVertical,
  HeartPulse,
  Info,
  Layers,
  Link2,
  Loader2,
  Radar,
  RefreshCw,
  RotateCcw,
  Search,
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
import type {
  CustomWeightProfile,
  PositionScoutIntent,
  SquadPlayer,
  TacticsGridCell,
  WagePeriod,
} from "../types";
import {
  computePlayerMetaScore,
  getMetaVerdictBadgeClass,
  type MetaScoreResult,
} from "../utils/metaScore";
import {
  BEST_XI_STRATEGIES,
  buildFallbackTacticsFromSquad,
  computeLiveLineupFit,
  computeOptimalBestXI,
  detectFormationId,
  FORMATION_LIST,
  getRolesForSlot,
  TACTICAL_ROLES,
  type BestXIStrategy,
  type DepthStatus,
  type FitGrade,
  type FormationId,
  type PositionFamiliarity,
  type RoleId,
  type SlotAssignment,
  type TacticalPlayer,
  type TacticsResponse,
  type TacticsTeamOption,
} from "../utils/tacticalFit";
import {
  getPartnershipStats,
  partnershipKey,
  PartnershipsPanel,
  PitchPartnershipLines,
  usePitchPartnerships,
} from "./PartnershipsPanel";
import {
  TacticsZoneInspector,
  TacticsZoneLayer,
  useTacticsZones,
} from "./TacticsAnalysisPanel";
import {
  comparePhaseZones,
  computeZoneHealth,
  diffZoneSnapshots,
  type TacticsPhase,
} from "../utils/tacticsZoneInsights";
import { TacticsEditBar } from "./TacticsEditBar";
import { SquadPlannerPanel } from "./SquadPlannerPanel";
import { SetPieceLabPanel } from "./SetPieceLabPanel";
import { TacticalSynergyPanel } from "./TacticalSynergyPanel";
import { usePersonContextMenu } from "./context/PersonContextMenu";

export interface TacticalFitViewProps {
  dark: boolean;
  connected: boolean;
  onToast?: (title: string, detail?: string, tone?: "success" | "error" | "info") => void;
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
  saveGuid?: number;
  clubNation?: string;
  currencySymbol?: string;
  wagePeriod?: WagePeriod;
  onOpenRef?: (refKey: string, name: string, uid?: number) => void;
  customWeightProfile?: CustomWeightProfile | null;
  onOpenRoleWeightEditor?: () => void;
  readOnlyMode?: boolean;
  onScoutForPosition?: (intent: Omit<PositionScoutIntent, "id">) => void;
}

type TacticalViewMode = "tactics" | "synergy" | "set_pieces" | "planner";
type LineupSource = "live" | "best_xi";
type InspectorTab = "slot" | "zones" | "partnerships";
type ZoneNodeMode = "compact" | "hidden" | "full";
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
  squad: squadProp,
  bridgeVersion,
  onFetchTactics,
  onOpenEntity,
  renderAvatar,
  currentGameDate,
  saveGuid,
  clubNation,
  currencySymbol,
  wagePeriod,
  onOpenRef,
  customWeightProfile,
  onOpenRoleWeightEditor,
  readOnlyMode,
  onToast,
  onScoutForPosition,
}) => {
  const personMenu = usePersonContextMenu();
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
  const [playerOverrides, setPlayerOverrides] = useState<
    Partial<Record<string, string>>
  >({});
  const [showAllCandidates, setShowAllCandidates] = useState(false);
  const [candidateSearch, setCandidateSearch] = useState("");
  const [draggingPlayer, setDraggingPlayer] = useState<{
    refKey: string;
    player: TacticalPlayer;
    score: number;
    slotCode: string;
    roleCode: string;
    isCustomRole?: boolean;
    sourceSlotId: string | null;
    width: number;
    offsetX: number;
    offsetY: number;
    x: number;
    y: number;
  } | null>(null);
  const [dragOverSlotId, setDragOverSlotId] = useState<string | null>(null);
  const pendingDragRef = useRef<{
    refKey: string;
    player: TacticalPlayer;
    score: number;
    slotCode: string;
    roleCode: string;
    isCustomRole?: boolean;
    sourceSlotId: string | null;
    width: number;
    offsetX: number;
    offsetY: number;
    startX: number;
    startY: number;
    active: boolean;
  } | null>(null);
  const justDraggedRef = useRef(false);
  const dropHandlerRef = useRef<
    (
      targetSlotId: string,
      dragged: { refKey: string; sourceSlotId: string | null }
    ) => void
  >(() => {});
  const [selectedSlotId, setSelectedSlotId] = useState<string>("ST");
  const [depthSort, setDepthSort] = useState<DepthSortKey>("slot");
  const [depthFilter, setDepthFilter] = useState<DepthFilterKey>("all");
  const [lineupSource, setLineupSource] = useState<LineupSource>("live");
  const [bestXiStrategy, setBestXiStrategy] = useState<BestXIStrategy>("balanced");
  const [usePresetFormation, setUsePresetFormation] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("slot");
  const [showZones, setShowZones] = useState(false);
  const [showPartnerships, setShowPartnerships] = useState(true);
  const [showWeakLinks, setShowWeakLinks] = useState(false);
  const [zoneNodeMode, setZoneNodeMode] = useState<ZoneNodeMode>("compact");
  const [phase, setPhase] = useState<TacticsPhase>("ip");
  const [selectedZone, setSelectedZone] = useState<string | null>(null);
  const [selectedPairKey, setSelectedPairKey] = useState<string | null>(null);
  const [highlightedPlayerUid, setHighlightedPlayerUid] = useState<number | null>(null);
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [comparePhases, setComparePhases] = useState(false);
  const [pitchRevision, setPitchRevision] = useState(0);
  const [zoneSnapshots, setZoneSnapshots] = useState<
    Partial<Record<TacticsPhase, TacticsGridCell[]>>
  >({});

  const mountedRef = useRef(true);
  const autoScanKeyRef = useRef<string>("");

  // ---- Team selection: Đội 1 / U21 / U18 (+ managed national teams) ----
  const [teamOptions, setTeamOptions] = useState<TacticsTeamOption[]>([]);
  const [teamSel, setTeamSel] = useState<{ scope: "club" | "nation"; index: number }>({
    scope: "club",
    index: 0,
  });
  const [teamSquad, setTeamSquad] = useState<SquadPlayer[]>([]);
  const isDefaultTeam = teamSel.scope === "club" && teamSel.index === 0;
  const teamKey = `${teamSel.scope}:${teamSel.index}`;
  const selectedTeamOption = teamOptions.find(
    (t) => t.scope === teamSel.scope && t.index === teamSel.index
  );
  const squad = isDefaultTeam ? squadProp : teamSquad;
  // Club teams (Đội 1 / U21 / U18) are ours; managed national teams mix clubs.
  const openPlayerMenu = (
    e: React.MouseEvent,
    p: { refKey: string; name: string; uid?: number }
  ) =>
    personMenu.open(e, {
      refKey: p.refKey,
      name: p.name,
      uid: p.uid,
      isMine: teamSel.scope === "club" ? true : undefined,
    });

  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    void bridgeApi.getTacticsTeams().then((teams) => {
      if (!cancelled) setTeamOptions(teams);
    });
    return () => {
      cancelled = true;
    };
  }, [connected, clubName]);

  useEffect(() => {
    if (!connected || isDefaultTeam || teamSel.scope !== "club") {
      setTeamSquad([]);
      return;
    }
    let cancelled = false;
    bridgeApi
      .getSquad({ teamIndex: teamSel.index })
      .then((players) => {
        if (!cancelled) setTeamSquad(players);
      })
      .catch(() => {
        if (!cancelled) setTeamSquad([]);
      });
    return () => {
      cancelled = true;
    };
  }, [connected, isDefaultTeam, teamSel.scope, teamSel.index]);

  const selectTeam = (scope: "club" | "nation", index: number) => {
    if (scope === teamSel.scope && index === teamSel.index) return;
    setLiveData(null);
    setScanNote(null);
    autoScanKeyRef.current = "";
    setInspectorTab("slot");
    setShowZones(false);
    setSelectedZone(null);
    setSelectedPairKey(null);
    setHighlightedPlayerUid(null);
    setZoneSnapshots({});
    setPlayerOverrides({});
    setTeamSel({ scope, index });
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Reset live cache if club switches dramatically
  useEffect(() => {
    if (
      isDefaultTeam &&
      liveData &&
      clubName &&
      liveData.clubName &&
      liveData.clubName.toLowerCase() !== clubName.toLowerCase()
    ) {
      setLiveData(null);
      setScanNote(null);
      autoScanKeyRef.current = "";
    }
  }, [clubName, liveData, isDefaultTeam]);

  const fallbackData = useMemo(
    () => buildFallbackTacticsFromSquad(squad, clubName ?? ""),
    [squad, clubName]
  );

  const activeData: TacticsResponse =
    liveData && liveData.ok && liveData.players.length > 0
      ? liveData
      : fallbackData;

  const partnershipNames = useMemo(() => {
    const map = new Map<number, string>();
    for (const p of squadProp ?? []) if (p.uid) map.set(p.uid, p.name);
    for (const p of teamSquad) if (p.uid) map.set(p.uid, p.name);
    for (const p of activeData.players) if (p.uid && !map.has(p.uid)) map.set(p.uid, p.name);
    return map;
  }, [squadProp, teamSquad, activeData.players]);

  const pitchBaseScopeKey = `${saveGuid ?? ""}:${clubName ?? ""}:${teamKey}`;
  const pitchScopeKey = `${pitchBaseScopeKey}:${currentGameDate ?? ""}`;
  const zonesOpen =
    viewMode === "tactics" &&
    isDefaultTeam &&
    (showZones || inspectorTab === "zones");
  const partnershipsOpen =
    viewMode === "tactics" &&
    isDefaultTeam &&
    (showPartnerships || inspectorTab === "partnerships" || inspectorTab === "zones");
  const zoneRequestKey = `${pitchScopeKey}:${pitchRevision}`;
  // Always read IP grid when connected on Đội 1 so we immediately display FM27's ACTUAL active Starting XI
  const ipZones = useTacticsZones({
    enabled: viewMode === "tactics" && isDefaultTeam,
    phase: "ip",
    connected,
    refreshKey: zoneRequestKey,
  });
  const oopZones = useTacticsZones({
    enabled: zonesOpen && (phase === "oop" || comparePhases),
    phase: "oop",
    connected,
    refreshKey: zoneRequestKey,
  });
  const zones = phase === "ip" ? ipZones : oopZones;
  const oppositeZones = phase === "ip" ? oopZones : ipZones;
  const partnerships = usePitchPartnerships({
    enabled: partnershipsOpen,
    connected,
    readOnlyMode,
    nameByUid: partnershipNames,
    onToast,
    scopeKey: pitchBaseScopeKey,
    refreshKey: `${currentGameDate ?? ""}:${pitchRevision}`,
  });
  const zoneCells = zones.data?.cells ?? [];
  const oppositeZoneCells = oppositeZones.data?.cells ?? [];
  const zoneHealth = useMemo(() => computeZoneHealth(zoneCells), [zoneCells]);
  const dualZoneComparison = useMemo(() => {
    if (!comparePhases || zoneCells.length === 0 || oppositeZoneCells.length === 0) {
      return null;
    }
    const ipCells = phase === "ip" ? zoneCells : oppositeZoneCells;
    const oopCells = phase === "oop" ? zoneCells : oppositeZoneCells;
    return comparePhaseZones(ipCells, oopCells);
  }, [comparePhases, phase, zoneCells, oppositeZoneCells]);
  const activeSnapshotCells = zoneSnapshots[phase] ?? null;
  const activeSnapshotDiff = useMemo(
    () =>
      activeSnapshotCells && zoneCells.length > 0
        ? diffZoneSnapshots(activeSnapshotCells, zoneCells)
        : null,
    [activeSnapshotCells, zoneCells]
  );
  const selectedZoneData = useMemo(
    () => zoneCells.find((cell) => `${cell.col}:${cell.row}` === selectedZone),
    [zoneCells, selectedZone]
  );
  const selectedZonePlayerUids = useMemo(
    () =>
      new Set(
        (selectedZoneData?.players ?? [])
          .map((p) => p.uid)
          .filter((uid) => uid > 0)
      ),
    [selectedZoneData]
  );

  const isLiveMode =
    Boolean(liveData && liveData.ok && liveData.players.length > 0) &&
    activeData.source !== "fallback";

  const liveLineup = useMemo(() => {
    if (!isDefaultTeam || !ipZones.data?.cells?.length) return null;
    return computeLiveLineupFit(
      ipZones.data.cells,
      ipZones.data.tacticName || activeData.tacticName,
      activeData.players,
      excludeUnavailable,
      roleOverrides,
      playerOverrides
    );
  }, [
    isDefaultTeam,
    ipZones.data?.cells,
    ipZones.data?.tacticName,
    activeData.tacticName,
    activeData.players,
    excludeUnavailable,
    roleOverrides,
    playerOverrides,
  ]);

  const rawLiveLineup = useMemo(() => {
    if (!isDefaultTeam || !ipZones.data?.cells?.length) return null;
    return computeLiveLineupFit(
      ipZones.data.cells,
      ipZones.data.tacticName || activeData.tacticName,
      activeData.players,
      excludeUnavailable,
      roleOverrides
    );
  }, [
    isDefaultTeam,
    ipZones.data?.cells,
    ipZones.data?.tacticName,
    activeData.tacticName,
    activeData.players,
    excludeUnavailable,
    roleOverrides,
  ]);

  const liveSlotByUid = useMemo(() => {
    const map = new Map<number, string>();
    if (rawLiveLineup) {
      for (const s of rawLiveLineup.slots) {
        if (s.starter?.player.uid) map.set(s.starter.player.uid, s.slot.id);
      }
    }
    return map;
  }, [rawLiveLineup]);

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

  const numericMetaByRefKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const [refKey, res] of metaScoreByRefKey) {
      const val =
        customWeightProfile && res.customScore !== undefined
          ? res.customScore
          : res.metaScore;
      map.set(refKey, val);
    }
    return map;
  }, [metaScoreByRefKey, customWeightProfile]);

  const optimalBestXI = useMemo(
    () =>
      computeOptimalBestXI(
        activeData.players,
        formationId,
        excludeUnavailable,
        roleOverrides,
        {
          strategy: bestXiStrategy,
          metaScoreByRefKey: numericMetaByRefKey,
          partnerships: partnerships.items,
          liveSlotByUid,
          customFormation:
            !usePresetFormation && rawLiveLineup ? rawLiveLineup.formation : null,
          playerOverrides,
        }
      ),
    [
      activeData.players,
      formationId,
      excludeUnavailable,
      roleOverrides,
      bestXiStrategy,
      numericMetaByRefKey,
      partnerships.items,
      liveSlotByUid,
      usePresetFormation,
      rawLiveLineup,
      playerOverrides,
    ]
  );

  const usingLiveLineup = Boolean(lineupSource === "live" && liveLineup);
  const bestXI = usingLiveLineup && liveLineup ? liveLineup : optimalBestXI;

  const bestXiDiff = useMemo(() => {
    if (usingLiveLineup || !rawLiveLineup || usePresetFormation) return null;
    const liveBySlot = new Map(rawLiveLineup.slots.map((s) => [s.slot.id, s]));
    const swaps: Array<{
      slotId: string;
      slotCode: string;
      fromName: string;
      toName: string;
      caDelta: number;
      fitDelta: number;
      unavailableReason: "injured" | "suspended" | null;
      reasonLabel: string;
      toPosRating?: number;
      toFootNoteVi?: string;
    }> = [];
    const changedSlotIds = new Set<string>();
    for (const s of optimalBestXI.slots) {
      const liveSlot = liveBySlot.get(s.slot.id);
      const liveStarter = liveSlot?.starter?.player;
      const optStarter = s.starter?.player;
      if (liveStarter && optStarter && liveStarter.uid !== optStarter.uid) {
        changedSlotIds.add(s.slot.id);
        const caDelta = (optStarter.ca || 0) - (liveStarter.ca || 0);
        const fitDelta = (s.starter?.score ?? 0) - (liveSlot?.starter?.score ?? 0);
        const unavailableReason: "injured" | "suspended" | null = liveStarter.injured
          ? "injured"
          : liveStarter.suspended
          ? "suspended"
          : null;
        let reasonLabel = "Tối ưu đội hình";
        if (unavailableReason === "injured") {
          reasonLabel = "Chấn thương";
        } else if (unavailableReason === "suspended") {
          reasonLabel = "Treo giò";
        } else if (
          (s.starter?.footBonus ?? 0) > (liveSlot?.starter?.footBonus ?? 0) + 2
        ) {
          reasonLabel = "Đúng kèo chân";
        } else if (fitDelta > 0) {
          reasonLabel = `Fit +${fitDelta}%`;
        } else if (caDelta > 0) {
          reasonLabel = `CA +${caDelta}`;
        }
        swaps.push({
          slotId: s.slot.id,
          slotCode: s.slot.code,
          fromName: getShortPlayerName(liveStarter.name),
          toName: getShortPlayerName(optStarter.name),
          caDelta,
          fitDelta,
          unavailableReason,
          reasonLabel,
          toPosRating: s.starter?.positionRating,
          toFootNoteVi: s.starter?.footNoteVi,
        });
      }
    }
    return {
      swaps,
      changedSlotIds,
      avgCaDelta: optimalBestXI.avgCa - rawLiveLineup.avgCa,
      overallFitDelta: optimalBestXI.overallFit - rawLiveLineup.overallFit,
    };
  }, [usingLiveLineup, rawLiveLineup, usePresetFormation, optimalBestXI]);
  const pitchPositions = useMemo(
    () =>
      bestXI.slots.flatMap(({ slot, starter }) =>
        starter ? [{ uid: starter.player.uid, x: slot.x, y: slot.y }] : []
      ),
    [bestXI.slots]
  );

  const pitchActiveLinkCount = useMemo(() => {
    const uids = new Set(pitchPositions.map((p) => p.uid));
    const strongPairs = new Set<string>();
    for (const item of partnerships.items) {
      if (item.uid1 !== item.uid2 && uids.has(item.uid1) && uids.has(item.uid2)) {
        if (getPartnershipStats(item).strength === "strong") {
          strongPairs.add(partnershipKey(item.uid1, item.uid2));
        }
      }
    }
    return strongPairs.size;
  }, [partnerships.items, pitchPositions]);

  const selectedPairUids = useMemo(() => {
    if (!selectedPairKey) return null;
    const item = partnerships.items.find(
      (p) => partnershipKey(p.uid1, p.uid2) === selectedPairKey
    );
    return item ? new Set([item.uid1, item.uid2]) : null;
  }, [partnerships.items, selectedPairKey]);

  const selectedPairHasOnPitchMember = useMemo(() => {
    if (!selectedPairUids) return false;
    return pitchPositions.some((p) => selectedPairUids.has(p.uid));
  }, [selectedPairUids, pitchPositions]);

  const playerLookupByUid = useMemo(() => {
    const map = new Map<number, { refKey: string; name: string }>();
    for (const p of activeData.players) {
      if (p.uid > 0) map.set(p.uid, { refKey: p.refKey, name: p.name });
    }
    for (const p of squadProp ?? []) {
      if (p.uid > 0 && !map.has(p.uid)) map.set(p.uid, { refKey: p.refKey, name: p.name });
    }
    for (const p of teamSquad) {
      if (p.uid > 0 && !map.has(p.uid)) map.set(p.uid, { refKey: p.refKey, name: p.name });
    }
    return map;
  }, [activeData.players, squadProp, teamSquad]);

  const handleOpenPlayerByUid = useCallback(
    (uid: number) => {
      const found = playerLookupByUid.get(uid);
      if (found) {
        if (onOpenRef) {
          onOpenRef(found.refKey, found.name, uid);
        } else {
          onOpenEntity(found.refKey, found.name);
        }
      }
    },
    [playerLookupByUid, onOpenRef, onOpenEntity]
  );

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
  const customPlayerCount = useMemo(
    () => Object.keys(playerOverrides).length,
    [playerOverrides]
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
        const res = isDefaultTeam
          ? await onFetchTactics(force)
          : await bridgeApi.getTactics(undefined, teamSel);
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
    [connected, onFetchTactics, bridgeVersion, isDefaultTeam, teamSel]
  );

  // Auto-load 47 real FM27 attributes as soon as Tactical Fit opens (uses instant App-level cache on revisits)
  useEffect(() => {
    if (!connected) return;
    const key = `${clubName ?? ""}:${teamKey}:${squad.length}`;
    if (autoScanKeyRef.current === key) return;
    autoScanKeyRef.current = key;
    void runScanTactics(false);
  }, [connected, clubName, teamKey, squad.length, runScanTactics]);

  const handleScanTactics = () => {
    if (!connected || loading) return;
    void runScanTactics(true);
    setPitchRevision((r) => r + 1);
  };

  const handleAutoPickRolesInGame = useCallback(
    async (targetPhase: TacticsPhase) => {
      const res = await bridgeApi.editTactics({
        op: targetPhase === "ip" ? "quick_pick_roles_ip" : "quick_pick_roles_oop",
      });
      if (!res.ok) {
        onToast?.(
          "Không thể tối ưu vai trò trong FM27",
          res.error || "Lệnh bị từ chối.",
          "error"
        );
        return;
      }
      onToast?.(
        `Đã tối ưu vai trò ${targetPhase === "ip" ? "Có bóng (IP)" : "Không bóng (OOP)"}`,
        "Đang cập nhật lại phân tích vùng để so sánh Trước/Sau.",
        "success"
      );
      setPitchRevision((r) => r + 1);
      void runScanTactics(true);
    },
    [onToast, runScanTactics]
  );

  const selectedStarterPartnerships = useMemo(() => {
    const uid = selectedAssignment?.starter?.player.uid;
    if (!uid || !isDefaultTeam) return [];
    const bestByPair = new Map<
      string,
      { key: string; otherName: string } & ReturnType<typeof getPartnershipStats>
    >();
    const rank = { strong: 0, building: 1, low: 2 } as const;
    for (const p of partnerships.items) {
      if (p.uid1 !== uid && p.uid2 !== uid) continue;
      const otherUid = p.uid1 === uid ? p.uid2 : p.uid1;
      const stats = getPartnershipStats(p);
      const key = partnershipKey(p.uid1, p.uid2);
      const prev = bestByPair.get(key);
      if (
        !prev ||
        rank[stats.strength] < rank[prev.strength] ||
        (rank[stats.strength] === rank[prev.strength] && stats.games > prev.games)
      ) {
        bestByPair.set(key, {
          key,
          otherName: partnerships.nameOf(otherUid),
          ...stats,
        });
      }
    }
    return [...bestByPair.values()].sort(
      (a, b) => rank[a.strength] - rank[b.strength] || b.games - a.games
    );
  }, [selectedAssignment?.starter?.player.uid, isDefaultTeam, partnerships]);

  const effectiveNodeMode: ZoneNodeMode =
    showZones && isDefaultTeam ? zoneNodeMode : "full";
  const zoneProblemCount = zoneHealth.majorCount + zoneHealth.minorCount;

  const handleSelectFormation = (nextId: FormationId) => {
    setLineupSource("best_xi");
    setUsePresetFormation(true);
    setFormationId(nextId);
    setRoleOverrides({});
    setPlayerOverrides({});
  };

  const handleAssignSlotPlayer = (slotId: string, playerRefKey: string) => {
    setPlayerOverrides((prev) => {
      const next = { ...prev };
      // If this player was previously manually locked into another slot, swap cleanly
      const currentStarterInTarget = bestXI.slots.find((s) => s.slot.id === slotId)
        ?.starter?.player.refKey;
      for (const [otherSlotId, lockedRef] of Object.entries(next)) {
        if (otherSlotId !== slotId && lockedRef === playerRefKey) {
          if (currentStarterInTarget && currentStarterInTarget !== playerRefKey) {
            next[otherSlotId] = currentStarterInTarget;
          } else {
            delete next[otherSlotId];
          }
        }
      }
      next[slotId] = playerRefKey;
      return next;
    });
  };

  const handleClearSlotPlayer = (slotId: string) => {
    setPlayerOverrides((prev) => {
      if (!prev[slotId]) return prev;
      const next = { ...prev };
      delete next[slotId];
      return next;
    });
  };

  const handleSwapTwoSlots = (sourceSlotId: string, targetSlotId: string) => {
    if (sourceSlotId === targetSlotId) return;
    const sourceStarter = bestXI.slots.find((s) => s.slot.id === sourceSlotId)
      ?.starter?.player;
    const targetStarter = bestXI.slots.find((s) => s.slot.id === targetSlotId)
      ?.starter?.player;
    if (!sourceStarter) return;
    setPlayerOverrides((prev) => {
      const next = { ...prev };
      next[targetSlotId] = sourceStarter.refKey;
      if (targetStarter) {
        next[sourceSlotId] = targetStarter.refKey;
      } else {
        delete next[sourceSlotId];
      }
      return next;
    });
    setSelectedSlotId(targetSlotId);
    setSelectedPairKey(null);
    setInspectorTab("slot");
  };

  const handleDropOnPitchSlot = (
    targetSlotId: string,
    dragged: { refKey: string; sourceSlotId: string | null }
  ) => {
    if (dragged.sourceSlotId) {
      handleSwapTwoSlots(dragged.sourceSlotId, targetSlotId);
    } else {
      handleAssignSlotPlayer(targetSlotId, dragged.refKey);
      setSelectedSlotId(targetSlotId);
      setSelectedPairKey(null);
      setInspectorTab("slot");
    }
  };
  dropHandlerRef.current = handleDropOnPitchSlot;

  const findPitchSlotAtPoint = useCallback((clientX: number, clientY: number): string | null => {
    const nodes = document.querySelectorAll<HTMLElement>("[data-pitch-slot-id]");
    let bestId: string | null = null;
    let bestDist = Infinity;
    const pad = 12;
    nodes.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (
        clientX >= rect.left - pad &&
        clientX <= rect.right + pad &&
        clientY >= rect.top - pad &&
        clientY <= rect.bottom + pad
      ) {
        const cx = (rect.left + rect.right) / 2;
        const cy = (rect.top + rect.bottom) / 2;
        const dist = Math.hypot(clientX - cx, clientY - cy);
        if (dist < bestDist) {
          bestDist = dist;
          bestId = el.dataset.pitchSlotId ?? null;
        }
      }
    });
    return bestId;
  }, []);

  const beginPointerDrag = (
    e: React.PointerEvent,
    payload: {
      refKey: string;
      player: TacticalPlayer;
      score: number;
      slotCode: string;
      roleCode: string;
      isCustomRole?: boolean;
      sourceSlotId: string | null;
      fromPitchCard?: boolean;
    }
  ) => {
    if (e.button !== 0) return;
    let width = 120;
    let offsetX = 60;
    let offsetY = 40;
    if (payload.fromPitchCard) {
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        width = Math.round(rect.width);
        offsetX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
        offsetY = Math.max(0, Math.min(rect.height, e.clientY - rect.top));
      }
    }
    pendingDragRef.current = {
      refKey: payload.refKey,
      player: payload.player,
      score: payload.score,
      slotCode: payload.slotCode,
      roleCode: payload.roleCode,
      isCustomRole: payload.isCustomRole,
      sourceSlotId: payload.sourceSlotId,
      width,
      offsetX,
      offsetY,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
    };
  };

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const p = pendingDragRef.current;
      if (!p) return;
      if (!p.active) {
        if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < 6) return;
        p.active = true;
        justDraggedRef.current = true;
        document.body.style.userSelect = "none";
        document.body.style.cursor = "grabbing";
      }
      setDraggingPlayer({
        refKey: p.refKey,
        player: p.player,
        score: p.score,
        slotCode: p.slotCode,
        roleCode: p.roleCode,
        isCustomRole: p.isCustomRole,
        sourceSlotId: p.sourceSlotId,
        width: p.width,
        offsetX: p.offsetX,
        offsetY: p.offsetY,
        x: e.clientX,
        y: e.clientY,
      });
      const hitSlot = findPitchSlotAtPoint(e.clientX, e.clientY);
      setDragOverSlotId(hitSlot && hitSlot !== p.sourceSlotId ? hitSlot : null);
    };

    const finishDrag = (e: PointerEvent, cancelled: boolean) => {
      const p = pendingDragRef.current;
      if (!p) return;
      pendingDragRef.current = null;
      if (!p.active) return;
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      if (!cancelled) {
        const hitSlot = findPitchSlotAtPoint(e.clientX, e.clientY);
        if (hitSlot && hitSlot !== p.sourceSlotId) {
          dropHandlerRef.current(hitSlot, {
            refKey: p.refKey,
            sourceSlotId: p.sourceSlotId,
          });
        }
      }
      setDraggingPlayer(null);
      setDragOverSlotId(null);
      window.setTimeout(() => {
        justDraggedRef.current = false;
      }, 40);
    };

    const onPointerUp = (e: PointerEvent) => finishDrag(e, false);
    const onPointerCancel = (e: PointerEvent) => finishDrag(e, true);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && pendingDragRef.current?.active) {
        pendingDragRef.current = null;
        justDraggedRef.current = false;
        document.body.style.userSelect = "";
        document.body.style.cursor = "";
        setDraggingPlayer(null);
        setDragOverSlotId(null);
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
    };
  }, [findPitchSlotAtPoint]);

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

  const normalizeConditionPct = (raw?: number): number | null => {
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
    return raw > 100 ? Math.round(raw / 100) : Math.round(raw);
  };

  const renderPitchStatusBadges = (player: TacticalPlayer) => {
    const condPct = normalizeConditionPct(player.condition);
    const isTired = condPct !== null && condPct < 80;
    if (!player.injured && !player.suspended && !isTired) return null;

    return (
      <>
        {player.injured ? (
          <span
            title={
              player.injuryDescription
                ? `Đang chấn thương: ${player.injuryDescription}`
                : "Đang chấn thương"
            }
            className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-rose-500 text-white shadow-sm flex items-center justify-center"
          >
            <svg
              viewBox="0 0 10 10"
              className="w-2.5 h-2.5"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M5 1.8V8.2M1.8 5H8.2"
                stroke="currentColor"
                strokeWidth="2.1"
                strokeLinecap="round"
              />
            </svg>
          </span>
        ) : player.suspended ? (
          <span
            title={
              player.suspensions && player.suspensions > 0
                ? `Đang bị treo giò (${player.suspensions} trận)`
                : "Đang bị treo giò"
            }
            className="absolute -top-1 -right-1 w-[13px] h-[16px] rounded-[3px] bg-amber-400 text-slate-950 shadow-sm flex items-center justify-center text-[9px] font-black leading-none tabular-nums"
          >
            {player.suspensions && player.suspensions > 0
              ? player.suspensions
              : "!"}
          </span>
        ) : isTired ? (
          <span
            title={`Mệt / Thể lực thấp (${condPct}%)`}
            className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-orange-500 text-white shadow-sm flex items-center justify-center"
          >
            <BatteryLow className="w-2.5 h-2.5" />
          </span>
        ) : null}

        {!player.injured && player.suspended && isTired && (
          <span
            title={`Mệt / Thể lực thấp (${condPct}%)`}
            className="absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full bg-orange-500 text-white shadow-sm flex items-center justify-center"
          >
            <BatteryLow className="w-2.5 h-2.5" />
          </span>
        )}
      </>
    );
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
      ...(isDefaultTeam ? {} : { scope: teamSel.scope, teamIndex: teamSel.index }),
    });
    if (!res.ok) {
      throw new Error(
        res.error || "Không thể áp dụng Auto-Pick cố định vào FM27."
      );
    }
  }, [isDefaultTeam, teamSel]);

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

          {teamOptions.length > 1 && (
            <div
              role="tablist"
              aria-label="Chọn đội để xem và chỉnh chiến thuật"
              className="surface-well inline-flex flex-wrap items-center p-1 rounded-xl gap-1"
            >
              {teamOptions.map((t) => {
                const active = t.scope === teamSel.scope && t.index === teamSel.index;
                return (
                  <button
                    key={`${t.scope}:${t.index}`}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    disabled={loading && !active}
                    onClick={() => selectTeam(t.scope, t.index)}
                    title={`${t.name}${t.playerCount ? ` · ${t.playerCount} cầu thủ` : ""}`}
                    className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-bold transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                      active
                        ? "surface-elevated text-accent shadow-sm"
                        : "ink-secondary hover:ink-primary"
                    }`}
                  >
                    {t.scope === "nation" && (
                      <span className="text-[9.5px] font-bold px-1 rounded bg-sky-500/15 text-sky-400">ĐTQG</span>
                    )}
                    <span>{t.label || t.name}</span>
                    {t.playerCount > 0 && (
                      <span className="tabular-nums opacity-60 font-semibold">{t.playerCount}</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {activeData.clubName && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full surface-elevated text-[11px] font-semibold ink-secondary">
              <Shield className="w-3 h-3 text-accent" />
              <span>
                {!isDefaultTeam && activeData.teamName ? activeData.teamName : activeData.clubName}
              </span>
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
          onScoutForPosition={onScoutForPosition}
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
                  {typeof activeData.cohesion === "number"
                    ? ` · Gắn kết ${activeData.cohesion}%`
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

            {customPlayerCount > 0 && (
              <button
                type="button"
                onClick={() => setPlayerOverrides({})}
                className="btn-tonal inline-flex items-center gap-1.5 h-9 px-3 rounded-xl text-[12px] font-semibold whitespace-nowrap cursor-pointer"
                title="Khôi phục nhân sự gốc cho các vị trí đã thay thủ công"
              >
                <RotateCcw className="w-3.5 h-3.5 text-sky-400" />
                <span>Đặt lại người ({customPlayerCount})</span>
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
          {isDefaultTeam && liveLineup && (
            <button
              type="button"
              onClick={() => {
                setLineupSource("live");
                setUsePresetFormation(false);
                setRoleOverrides({});
              }}
              className={`h-8 px-3 rounded-xl text-[12px] font-bold transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap ${
                usingLiveLineup ? "bg-accent shadow-sm" : "btn-tonal"
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  usingLiveLineup ? "bg-current" : "bg-emerald-400"
                }`}
              />
              <span>Đội hình FM27 ({liveLineup.formation.shortName})</span>
            </button>
          )}
          {FORMATION_LIST.map((f) => {
            const active =
              !usingLiveLineup &&
              (usePresetFormation || !liveLineup) &&
              f.id === formationId;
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
          <div className="relative overflow-hidden surface-well h-full rounded-xl p-3.5 flex items-center justify-between gap-2 transition hover:brightness-[1.03]">
            <div className="absolute inset-y-2.5 left-0 w-1 rounded-r-full bg-accent opacity-80" />
            <div className="pl-1.5">
              <div className="text-[10.5px] font-bold ink-muted uppercase tracking-wider">
                {usingLiveLineup ? "Độ tương thích Đội hình FM27" : "Độ tương thích Best XI"}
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
            <div className="w-10 h-10 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <Target className="w-4.5 h-4.5" />
            </div>
          </div>

          <div className="relative overflow-hidden surface-well h-full rounded-xl p-3.5 flex items-center justify-between gap-2 transition hover:brightness-[1.03]">
            <div className="absolute inset-y-2.5 left-0 w-1 rounded-r-full bg-sky-400 opacity-75" />
            <div className="pl-1.5">
              <div className="text-[10.5px] font-bold ink-muted uppercase tracking-wider">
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
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                dark ? "bg-sky-500/16 text-sky-300" : "bg-sky-500/12 text-sky-700"
              }`}
            >
              <Users className="w-4.5 h-4.5" />
            </div>
          </div>

          <div className="relative overflow-hidden surface-well h-full rounded-xl p-3.5 flex items-center justify-between gap-2 transition hover:brightness-[1.03]">
            <div className="absolute inset-y-2.5 left-0 w-1 rounded-r-full bg-emerald-400 opacity-75" />
            <div className="pl-1.5">
              <div className="text-[10.5px] font-bold ink-muted uppercase tracking-wider">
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
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                dark
                  ? "bg-emerald-500/18 text-emerald-300"
                  : "bg-emerald-500/14 text-emerald-700"
              }`}
            >
              <CheckCircle2 className="w-4.5 h-4.5" />
            </div>
          </div>

          <div className="relative overflow-hidden surface-well h-full rounded-xl p-3.5 flex items-center justify-between gap-2 transition hover:brightness-[1.03]">
            <div
              className={`absolute inset-y-2.5 left-0 w-1 rounded-r-full opacity-80 ${
                bestXI.criticalCount > 0 ? "bg-rose-400" : "bg-amber-400"
              }`}
            />
            <div className="pl-1.5">
              <div className="text-[10.5px] font-bold ink-muted uppercase tracking-wider">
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
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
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
        onAfterEdit={() => {
          void handleScanTactics();
          setPitchRevision((r) => r + 1);
        }}
        team={teamSel}
        teamLabel={selectedTeamOption ? selectedTeamOption.label : undefined}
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
          {/* ==================== Main Split: Unified Tactical Pitch + Synchronized 3-Tab Inspector ==================== */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-start">
            {/* Left 7 Cols: Unified Interactive 2D Stadium Pitch (Lineup + Partnerships + Zone Grid) */}
            <section className="lg:col-span-7 surface-card rounded-2xl p-3.5 flex flex-col gap-2 min-w-0">
              {/* Row 1: Pitch Source Switcher + Visual Layer Toggles */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  {isDefaultTeam && liveLineup ? (
                    <div
                      role="tablist"
                      aria-label="Nguồn đội hình hiển thị trên sân"
                      className="surface-well p-0.5 rounded-xl inline-flex items-center gap-0.5"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={usingLiveLineup}
                        onClick={() => {
                          setLineupSource("live");
                          setUsePresetFormation(false);
                          setRoleOverrides({});
                          setPlayerOverrides({});
                        }}
                        className={`h-7 px-2.5 rounded-[10px] text-[11px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                          usingLiveLineup
                            ? "surface-card text-accent shadow-sm"
                            : "ink-secondary hover:ink-primary"
                        }`}
                      >
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                        <span>FM27 · {liveLineup.formation.shortName}</span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={!usingLiveLineup}
                        onClick={() => {
                          setLineupSource("best_xi");
                          setUsePresetFormation(false);
                          setRoleOverrides({});
                          setPlayerOverrides({});
                        }}
                        className={`h-7 px-2.5 rounded-[10px] text-[11px] font-bold inline-flex items-center gap-1 transition cursor-pointer ${
                          !usingLiveLineup
                            ? "surface-card text-accent shadow-sm"
                            : "ink-secondary hover:ink-primary"
                        }`}
                      >
                        <Sparkles className="w-3 h-3 shrink-0" />
                        <span>Gợi ý Best XI</span>
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-sm font-bold ink-primary">
                        Sơ đồ · {bestXI.formation.name}
                      </h2>
                      <span className="px-2 py-0.5 rounded-full surface-elevated text-[10px] font-bold ink-secondary">
                        {bestXI.formation.styleTagVi}
                      </span>
                    </div>
                  )}
                </div>

                {/* Independent Visual Layer Toggles on the SAME Pitch */}
                {isDefaultTeam ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      aria-pressed={showPartnerships}
                      onClick={() => {
                        const next = !showPartnerships;
                        setShowPartnerships(next);
                        if (!next && inspectorTab === "partnerships") {
                          setInspectorTab("slot");
                        }
                      }}
                      title="Bật/tắt đường ăn ý trực tiếp giữa các cầu thủ trên sơ đồ"
                      className={`inline-flex items-center gap-1.5 h-7.5 px-2.5 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                        showPartnerships
                          ? "bg-accent-soft text-accent"
                          : "btn-tonal ink-secondary"
                      }`}
                    >
                      <Link2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Đường ăn ý</span>
                      {connected && pitchActiveLinkCount > 0 && (
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-extrabold tabular-nums leading-none ${
                            dark
                              ? "bg-emerald-500/25 text-emerald-300"
                              : "bg-emerald-500/18 text-emerald-700"
                          }`}
                        >
                          {pitchActiveLinkCount}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      aria-pressed={showZones}
                      onClick={() => {
                        const next = !showZones;
                        setShowZones(next);
                        if (next) {
                          setInspectorTab("zones");
                        } else if (inspectorTab === "zones") {
                          setInspectorTab("slot");
                        }
                      }}
                      title="Bật/tắt lưới phân tích 30 vùng FM27 ngay trên sân"
                      className={`inline-flex items-center gap-1.5 h-7.5 px-2.5 rounded-xl text-[11px] font-bold transition cursor-pointer ${
                        showZones
                          ? "bg-accent-soft text-accent"
                          : "btn-tonal ink-secondary"
                      }`}
                    >
                      <Grid3x3 className="w-3.5 h-3.5 shrink-0" />
                      <span>Phân tích vùng</span>
                      {zones.loading ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : zoneCells.length > 0 && zoneProblemCount > 0 ? (
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-extrabold tabular-nums leading-none ${
                            zoneHealth.majorCount > 0
                              ? dark
                                ? "bg-rose-500/25 text-rose-300"
                                : "bg-rose-500/18 text-rose-700"
                              : dark
                              ? "bg-amber-500/25 text-amber-300"
                              : "bg-amber-500/18 text-amber-700"
                          }`}
                        >
                          {zoneProblemCount}
                        </span>
                      ) : null}
                    </button>
                  </div>
                ) : (
                  <span className="text-[10.5px] ink-muted">
                    Phân tích vùng &amp; Đường ăn ý chỉ áp dụng cho Đội 1
                  </span>
                )}
              </div>

              {/* Row 1.5: Best XI Strategy Picker & Transparent Diff vs Live FM27 XI */}
              {!usingLiveLineup && (
                <div className="surface-well rounded-xl px-3 py-2.5 space-y-2 border border-white/[0.05]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[10px] font-bold uppercase tracking-wider ink-muted mr-1">
                        Tiêu chí:
                      </span>
                      {BEST_XI_STRATEGIES.map((st) => {
                        const active = bestXiStrategy === st.id;
                        return (
                          <button
                            key={st.id}
                            type="button"
                            aria-pressed={active}
                            title={st.descVi}
                            onClick={() => setBestXiStrategy(st.id)}
                            className={`h-7 px-2.5 rounded-lg text-[10.5px] font-bold transition cursor-pointer ${
                              active
                                ? "bg-accent text-[var(--accent-fg)] shadow-sm"
                                : "surface-card/60 ink-secondary hover:ink-primary"
                            }`}
                          >
                            {st.labelVi}
                          </button>
                        );
                      })}
                    </div>
                    {bestXiDiff && (
                      <div className="flex items-center gap-1.5 text-[10.5px] font-bold tabular-nums">
                        {bestXiDiff.avgCaDelta !== 0 && (
                          <span
                            className={`px-2 py-0.5 rounded-md ${
                              bestXiDiff.avgCaDelta > 0
                                ? dark
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-emerald-500/15 text-emerald-700"
                                : "surface-card ink-muted"
                            }`}
                          >
                            CA TB{" "}
                            {bestXiDiff.avgCaDelta > 0
                              ? `+${bestXiDiff.avgCaDelta}`
                              : bestXiDiff.avgCaDelta}
                          </span>
                        )}
                        {bestXiDiff.overallFitDelta !== 0 && (
                          <span
                            className={`px-2 py-0.5 rounded-md ${
                              bestXiDiff.overallFitDelta > 0
                                ? dark
                                  ? "bg-sky-500/20 text-sky-300"
                                  : "bg-sky-500/15 text-sky-700"
                                : "surface-card ink-muted"
                            }`}
                          >
                            Fit{" "}
                            {bestXiDiff.overallFitDelta > 0
                              ? `+${bestXiDiff.overallFitDelta}%`
                              : `${bestXiDiff.overallFitDelta}%`}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {bestXiDiff && (
                    <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] pt-0.5">
                      {bestXiDiff.swaps.length === 0 ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-400 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            Đội hình FM27 của bạn đã tối ưu 100% theo vị trí, chân thuận &amp; tiêu chí này!
                          </span>
                        </span>
                      ) : (
                        <>
                          <span className="ink-muted font-semibold">
                            Đề xuất đổi {bestXiDiff.swaps.length} vị trí:
                          </span>
                          {bestXiDiff.swaps.map((sw) => (
                            <button
                              key={sw.slotId}
                              type="button"
                              title={[
                                `${sw.slotCode}: ${sw.fromName} → ${sw.toName}`,
                                sw.unavailableReason === "injured"
                                  ? `${sw.fromName} đang chấn thương`
                                  : sw.unavailableReason === "suspended"
                                  ? `${sw.fromName} đang bị treo giò`
                                  : null,
                                sw.toPosRating ? `Độ quen vị trí: ${sw.toPosRating}/20` : null,
                                sw.toFootNoteVi ?? null,
                                sw.fitDelta !== 0
                                  ? `Fit ${sw.fitDelta > 0 ? `+${sw.fitDelta}%` : `${sw.fitDelta}%`}`
                                  : null,
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                              onClick={() => {
                                setSelectedSlotId(sw.slotId);
                                setInspectorTab("slot");
                              }}
                              className="surface-card hover:bg-accent-soft px-2 py-1 rounded-lg font-semibold ink-primary inline-flex items-center gap-1.5 transition cursor-pointer shadow-xs"
                            >
                              <span className="px-1.5 py-0.5 rounded bg-accent-soft text-accent text-[9.5px] font-extrabold leading-none">
                                {sw.slotCode}
                              </span>
                              <span className="ink-muted">{sw.fromName}</span>
                              {sw.unavailableReason && (
                                <span
                                  className={`px-1 py-0.5 rounded text-[9px] font-bold leading-none ${
                                    sw.unavailableReason === "injured"
                                      ? dark
                                        ? "bg-rose-500/20 text-rose-300"
                                        : "bg-rose-500/15 text-rose-700"
                                      : dark
                                      ? "bg-amber-500/20 text-amber-300"
                                      : "bg-amber-500/15 text-amber-700"
                                  }`}
                                >
                                  {sw.unavailableReason === "injured"
                                    ? "Chấn thương"
                                    : "Treo giò"}
                                </span>
                              )}
                              <span className="ink-muted">→</span>
                              <span className="font-bold">{sw.toName}</span>
                              {!sw.unavailableReason && (
                                <span className="text-emerald-400 tabular-nums text-[9.5px] font-bold">
                                  {sw.reasonLabel}
                                </span>
                              )}
                              {sw.unavailableReason && sw.fitDelta !== 0 && (
                                <span
                                  className={`tabular-nums text-[9.5px] font-bold ${
                                    sw.fitDelta > 0 ? "text-emerald-400" : "ink-muted"
                                  }`}
                                >
                                  {sw.fitDelta > 0 ? `+${sw.fitDelta}%` : `${sw.fitDelta}%`}
                                </span>
                              )}
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Row 2: Contextual Pitch Sub-bar (Consistent min-h to minimize vertical jump across modes) */}
              <div className="min-h-[38px] flex flex-col justify-center">
              {showZones && isDefaultTeam ? (
                <div className="space-y-1.5">
                  <div className="surface-well rounded-xl px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
                    {/* Phase Selector: IP | OOP | Compare */}
                    <div className="inline-flex items-center gap-0.5">
                      {(
                        [
                          ["ip", "Có bóng (IP)", false],
                          ["oop", "Không bóng (OOP)", false],
                          ["compare", "IP ↔ OOP", true],
                        ] as const
                      ).map(([id, label, isCompare]) => {
                        const active = isCompare
                          ? comparePhases
                          : !comparePhases && phase === id;
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => {
                              if (isCompare) {
                                setComparePhases(true);
                                setInspectorTab("zones");
                              } else {
                                setComparePhases(false);
                                setPhase(id);
                              }
                            }}
                            className={`h-6.5 px-2.5 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 transition cursor-pointer ${
                              active
                                ? "surface-card text-accent shadow-sm"
                                : "ink-secondary hover:ink-primary"
                            }`}
                          >
                            {isCompare && <GitCompareArrows className="w-3 h-3" />}
                            <span>{label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Overlay Display Controls */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        aria-pressed={problemsOnly}
                        onClick={() => setProblemsOnly((v) => !v)}
                        className={`h-6.5 px-2 rounded-lg text-[10.5px] font-semibold transition cursor-pointer ${
                          problemsOnly
                            ? dark
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-rose-500/14 text-rose-700"
                            : "btn-ghost ink-secondary"
                        }`}
                      >
                        Chỉ vùng lỗi
                      </button>

                      <div
                        role="group"
                        aria-label="Kiểu hiển thị 11 cầu thủ trên lưới vùng"
                        className="inline-flex items-center rounded-lg p-0.5 surface-card gap-0.5"
                      >
                        {(
                          [
                            ["compact", "Gọn"],
                            ["full", "Đủ"],
                            ["hidden", "Ẩn"],
                          ] as const
                        ).map(([modeId, modeLabel]) => (
                          <button
                            key={modeId}
                            type="button"
                            aria-pressed={zoneNodeMode === modeId}
                            onClick={() => setZoneNodeMode(modeId)}
                            className={`h-5.5 px-2 rounded-md text-[10px] font-bold transition cursor-pointer ${
                              zoneNodeMode === modeId
                                ? "bg-accent-soft text-accent"
                                : "ink-muted hover:ink-primary"
                            }`}
                          >
                            {modeLabel}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        disabled={!connected || zones.loading}
                        onClick={() => setPitchRevision((r) => r + 1)}
                        title="Đọc lại lưới phân tích vùng mới nhất từ FM27"
                        className="btn-tonal w-6.5 h-6.5 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-45"
                      >
                        {zones.loading ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <RefreshCw className="w-3 h-3" />
                        )}
                      </button>
                    </div>
                  </div>

                  {comparePhases && (
                    <div className="flex flex-wrap items-center gap-2.5 px-1 text-[10px] font-semibold ink-secondary">
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-sm bg-rose-500/80" />
                        Yếu 2 pha
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-sm bg-fuchsia-500/80" />
                        Hở phản công
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-sm bg-sky-500/80" />
                        Thiếu tấn công
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-sm bg-emerald-400/50" />
                        Ổn 2 pha
                      </span>
                    </div>
                  )}

                  {!usingLiveLineup && (
                    <div
                      className={`rounded-xl px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[10.5px] ${
                        dark
                          ? "bg-amber-500/12 text-amber-200"
                          : "bg-amber-500/12 text-amber-800"
                      }`}
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Info className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Lưới 30 vùng phản ánh chiến thuật đang lưu trong FM27 (trước khi áp dụng gợi ý Best XI).
                        </span>
                      </span>
                      {liveLineup && (
                        <button
                          type="button"
                          onClick={() => {
                            setLineupSource("live");
                            setUsePresetFormation(false);
                          }}
                          className="font-bold underline underline-offset-2 cursor-pointer whitespace-nowrap"
                        >
                          Xem trên đội hình FM27
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] ink-muted px-0.5">
                  <span>
                    Bấm vị trí để đổi vai trò FM · Bấm đường nối để chỉnh độ ăn ý
                  </span>
                  <div className="flex flex-wrap items-center gap-2.5 font-semibold">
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
                    <span className="opacity-40">|</span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-3.5 h-3.5 rounded-full bg-rose-500 text-white inline-flex items-center justify-center">
                        <svg viewBox="0 0 10 10" className="w-2 h-2" fill="none" aria-hidden="true">
                          <path d="M5 1.8V8.2M1.8 5H8.2" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
                        </svg>
                      </span>
                      Chấn thương
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-[10px] h-[13px] rounded-[2px] bg-amber-400 text-slate-950 inline-flex items-center justify-center text-[8px] font-black leading-none">
                        1
                      </span>
                      Treo giò
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="w-3.5 h-3.5 rounded-full bg-orange-500 text-white inline-flex items-center justify-center">
                        <BatteryLow className="w-2.5 h-2.5" />
                      </span>
                      Mệt (&lt;80%)
                    </span>
                    {showPartnerships && isDefaultTeam && (
                      <>
                        <span className="opacity-40">|</span>
                        <span className="inline-flex items-center gap-1 text-emerald-400">
                          <span className="w-3 h-0.5 bg-emerald-400 rounded-full" />
                          Ăn ý tốt
                        </span>
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <span className="w-3 h-0.5 border-t border-dashed border-amber-300" />
                          Gần đủ
                        </span>
                      </>
                    )}
                  </div>
                </div>
              )}
              </div>

              {/* 2D Stadium Turf Canvas (Viewport-Fitted 100:126 Portrait Geometry — ST to GK Always Visible!) */}
              <div
                className="relative w-full max-w-[min(100%,640px,calc((100vh-225px)*100/126))] min-w-[320px] mx-auto aspect-[100/126] rounded-2xl overflow-hidden select-none ring-1 ring-inset ring-white/[0.08]"
                style={{
                  background:
                    "radial-gradient(120% 80% at 50% 0%, #1f533d 0%, #133828 48%, #0a2018 100%)",
                  boxShadow: dark
                    ? "0 20px 44px -18px rgba(0, 0, 0, 0.78), inset 0 1px 0 rgba(255, 255, 255, 0.1)"
                    : "0 16px 36px -16px rgba(10, 38, 25, 0.32), inset 0 1px 0 rgba(255, 255, 255, 0.16)",
                }}
              >
                {/* Mowed Stadium Turf Stripes (hidden when Zone Heatmap is active so stripes never fight cell colors) */}
                {!(showZones && isDefaultTeam && zoneCells.length > 0) && (
                  <div
                    className="absolute inset-0 pointer-events-none"
                    style={{
                      background:
                        "repeating-linear-gradient(180deg, rgba(255,255,255,0.038) 0%, rgba(255,255,255,0.038) 8.333%, rgba(0,0,0,0.03) 8.333%, rgba(0,0,0,0.03) 16.666%)",
                    }}
                  />
                )}

                {/* Dual Floodlight Sheen & Vignette */}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      "radial-gradient(60% 40% at 20% 8%, rgba(52, 211, 153, 0.08), transparent 70%), radial-gradient(60% 40% at 80% 8%, rgba(52, 211, 153, 0.08), transparent 70%), radial-gradient(circle at 50% 48%, transparent 46%, rgba(4, 14, 10, 0.5) 100%)",
                  }}
                />

                {/* Crisp Architectural SVG Pitch Lines (1:1 aspect match with container -> geometrically true circles) */}
                <svg
                  viewBox="0 0 100 126"
                  preserveAspectRatio="xMidYMid meet"
                  className="absolute inset-0 w-full h-full opacity-30 pointer-events-none"
                >
                  <rect
                    x="2.5"
                    y="3.5"
                    width="95"
                    height="119"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <line
                    x1="2.5"
                    y1="63"
                    x2="97.5"
                    y2="63"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <circle
                    cx="50"
                    cy="63"
                    r="11.5"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <circle cx="50" cy="63" r="0.85" fill="white" />
                  {/* Top Penalty Area */}
                  <rect
                    x="22"
                    y="3.5"
                    width="56"
                    height="19"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <rect
                    x="37"
                    y="3.5"
                    width="26"
                    height="7"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <circle cx="50" cy="16.5" r="0.7" fill="white" />
                  <path
                    d="M 40.19 22.5 A 11.5 11.5 0 0 0 59.81 22.5"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  {/* Bottom Penalty Area */}
                  <rect
                    x="22"
                    y="103.5"
                    width="56"
                    height="19"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <rect
                    x="37"
                    y="115.5"
                    width="26"
                    height="7"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <circle cx="50" cy="109.5" r="0.7" fill="white" />
                  <path
                    d="M 40.19 103.5 A 11.5 11.5 0 0 1 59.81 103.5"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  {/* Corner Arcs */}
                  <path
                    d="M 2.5 5.7 A 2.2 2.2 0 0 0 4.7 3.5"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <path
                    d="M 95.3 3.5 A 2.2 2.2 0 0 0 97.5 5.7"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <path
                    d="M 2.5 120.3 A 2.2 2.2 0 0 1 4.7 122.5"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                  <path
                    d="M 95.3 122.5 A 2.2 2.2 0 0 1 97.5 120.3"
                    fill="none"
                    stroke="white"
                    strokeWidth="1"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>

                {/* Layer 2: Integrated FM27 30-Zone Tactical Analysis Grid */}
                {showZones && isDefaultTeam && zoneCells.length > 0 && (
                  <TacticsZoneLayer
                    cells={zoneCells}
                    selected={selectedZone}
                    onSelect={(key) => {
                      setSelectedZone(key);
                      setInspectorTab("zones");
                    }}
                    problemsOnly={problemsOnly}
                    showNames={effectiveNodeMode === "hidden" && usingLiveLineup}
                    compactOverlay={effectiveNodeMode !== "hidden" || !usingLiveLineup}
                    compareMode={comparePhases}
                    dualComparison={dualZoneComparison}
                    snapshotDiff={activeSnapshotDiff}
                    highlightedPlayerUid={highlightedPlayerUid}
                  />
                )}

                {/* Layer 3: Integrated Clickable FM27 Partnership Lines */}
                {showPartnerships && isDefaultTeam && effectiveNodeMode !== "hidden" && (
                  <PitchPartnershipLines
                    partnerships={partnerships}
                    positions={pitchPositions}
                    selectedPairKey={selectedPairKey}
                    showWeakLinks={showWeakLinks || inspectorTab === "partnerships"}
                    interactive={!showZones || inspectorTab === "partnerships"}
                    muted={showZones && inspectorTab !== "partnerships"}
                    onSelectPair={(pairKey) => {
                      setSelectedPairKey(pairKey);
                      if (pairKey) setInspectorTab("partnerships");
                    }}
                  />
                )}

                {/* Layer 4: 11 Best XI Player Nodes (Full cards OR Compact tactical tokens in Zone mode) */}
                {effectiveNodeMode !== "hidden" &&
                  bestXI.slots.map((item) => {
                    const isSelected =
                      inspectorTab === "slot" &&
                      selectedAssignment?.slot.id === item.slot.id;
                    const starter = item.starter;
                    const starterUid = starter?.player.uid ?? 0;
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

                    const isPairMember = Boolean(
                      selectedPairUids &&
                        starterUid > 0 &&
                        selectedPairUids.has(starterUid)
                    );
                    const dimmedForPair = Boolean(
                      selectedPairUids &&
                        selectedPairHasOnPitchMember &&
                        showPartnerships &&
                        !isPairMember &&
                        inspectorTab === "partnerships"
                    );
                    const isZoneHighlighted =
                      showZones &&
                      starterUid > 0 &&
                      (selectedZonePlayerUids.has(starterUid) ||
                        highlightedPlayerUid === starterUid);
                    const isBestXiUpgrade = Boolean(
                      bestXiDiff?.changedSlotIds.has(item.slot.id)
                    );
                    const isManualOverride = Boolean(playerOverrides[item.slot.id]);
                    const isBeingDragged = Boolean(
                      draggingPlayer &&
                        ((draggingPlayer.sourceSlotId &&
                          draggingPlayer.sourceSlotId === item.slot.id) ||
                          (!draggingPlayer.sourceSlotId &&
                            starter?.player.refKey === draggingPlayer.refKey))
                    );
                    const isDropTarget =
                      dragOverSlotId === item.slot.id && !isBeingDragged;
                    const isAnyDragging = Boolean(draggingPlayer) && !isBeingDragged;

                    // Compact tactical token mode when Zone Analysis overlay is ON
                    // (pointer-events-none so all 30 zone cells stay 100% clickable underneath!)
                    if (effectiveNodeMode === "compact") {
                      return (
                        <div
                          key={item.slot.id}
                          data-pitch-slot-id={item.slot.id}
                          style={{
                            left: `${item.slot.x}%`,
                            top: `${item.slot.y}%`,
                            zIndex: isDropTarget ? 28 : isZoneHighlighted ? 22 : 18,
                          }}
                          className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5 transition-all duration-150 ${
                            isDropTarget
                              ? "scale-125 opacity-100"
                              : isZoneHighlighted
                              ? "scale-110 opacity-100"
                              : "opacity-85"
                          }`}
                        >
                          <div
                            className={`rounded-full p-0.5 backdrop-blur-sm ${
                              isZoneHighlighted
                                ? "bg-[var(--accent)] shadow-[0_0_16px_rgba(34,211,107,0.7)]"
                                : "bg-slate-950/75 shadow-md"
                            }`}
                          >
                            {starter ? (
                              renderPlayerAvatar(
                                starter.player,
                                "w-7 h-7 text-[9.5px]"
                              )
                            ) : (
                              <div className="w-7 h-7 rounded-full bg-white/10 text-white/60 flex items-center justify-center text-[9.5px] font-bold">
                                ?
                              </div>
                            )}
                          </div>
                          <span
                            className={`px-1.5 py-0.5 rounded-md text-[9px] font-bold leading-none whitespace-nowrap shadow ${
                              isZoneHighlighted
                                ? "bg-[var(--accent)] text-[var(--accent-fg)]"
                                : "bg-slate-950/80 text-white/95"
                            }`}
                          >
                            {item.slot.code} ·{" "}
                            {starter
                              ? getShortPlayerName(starter.player.name)
                              : "Trống"}
                          </span>
                        </div>
                      );
                    }

                    // Full rich interactive player card (Tauri-safe pointer Drag & Drop swap/replace)
                    return (
                      <button
                        key={item.slot.id}
                        type="button"
                        data-pitch-slot-id={item.slot.id}
                        onPointerDown={(e) => {
                          if (!starter) return;
                          beginPointerDrag(e, {
                            refKey: starter.player.refKey,
                            player: starter.player,
                            score,
                            slotCode: item.slot.code,
                            roleCode: item.role.code,
                            isCustomRole,
                            sourceSlotId: item.slot.id,
                            fromPitchCard: true,
                          });
                        }}
                        onClick={() => {
                          if (justDraggedRef.current) return;
                          setSelectedSlotId(item.slot.id);
                          setSelectedPairKey(null);
                          setInspectorTab("slot");
                        }}
                        onContextMenu={
                          starter
                            ? (e) => openPlayerMenu(e, starter.player)
                            : undefined
                        }
                        onDoubleClick={() => {
                          if (justDraggedRef.current) return;
                          if (starter) {
                            onOpenEntity(
                              starter.player.refKey,
                              starter.player.name
                            );
                          }
                        }}
                        title={
                          starterMeta
                            ? `${formatMetaTooltip(starterMeta, customWeightProfile)} · Kéo thả lên vị trí khác để đổi chỗ`
                            : "Kéo thả cầu thủ vào đây để thay người"
                        }
                        style={{
                          left: `${item.slot.x}%`,
                          top: `${item.slot.y}%`,
                          zIndex: isDropTarget
                            ? 28
                            : isSelected || isPairMember
                            ? 24
                            : 20,
                          backgroundColor: isDropTarget
                            ? "rgba(16, 42, 34, 0.98)"
                            : isSelected || isPairMember
                            ? "rgba(16, 24, 36, 0.96)"
                            : "rgba(10, 16, 24, 0.88)",
                          boxShadow: isDropTarget
                            ? "0 0 0 2.5px #38bdf8, 0 0 28px rgba(56, 189, 248, 0.55)"
                            : isPairMember
                            ? "0 0 0 2px #34d399, 0 14px 30px -6px rgba(16, 185, 129, 0.55)"
                            : isSelected
                            ? "0 0 0 2px var(--accent), 0 16px 32px -6px rgba(0, 0, 0, 0.75)"
                            : isBestXiUpgrade
                            ? "0 0 0 1.5px rgba(52, 211, 153, 0.6), 0 10px 24px -6px rgba(16, 185, 129, 0.35)"
                            : isAnyDragging
                            ? "0 0 0 1.5px rgba(255, 255, 255, 0.35), 0 8px 20px -6px rgba(0, 0, 0, 0.58)"
                            : "inset 0 1px 0 rgba(255, 255, 255, 0.1), 0 10px 24px -8px rgba(0, 0, 0, 0.65)",
                        }}
                        className={`absolute -translate-x-1/2 -translate-y-1/2 w-[96px] xl:w-[112px] rounded-xl px-2 py-1.5 text-left transition-all duration-150 backdrop-blur-md ${
                          starter
                            ? "cursor-grab active:cursor-grabbing"
                            : "cursor-pointer"
                        } ${
                          isDropTarget
                            ? "scale-[1.10]"
                            : isBeingDragged
                            ? "scale-95 opacity-45"
                            : isSelected || isPairMember
                            ? "scale-[1.06]"
                            : "hover:scale-[1.04]"
                        } ${
                          !isBeingDragged && dimmedForPair
                            ? "opacity-55 hover:opacity-90"
                            : !isBeingDragged
                            ? "opacity-100"
                            : ""
                        }`}
                      >
                        {isDropTarget ? (
                          <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-sky-400 text-[#041826] text-[8.5px] font-extrabold uppercase tracking-wider leading-none whitespace-nowrap shadow-md">
                            {draggingPlayer?.sourceSlotId
                              ? "Thả để đổi chỗ"
                              : "Thả để thay"}
                          </span>
                        ) : isManualOverride ? (
                          <span className="absolute -top-2 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full bg-sky-400 text-[#041826] text-[8px] font-extrabold uppercase tracking-wider leading-none shadow">
                            Tùy chỉnh
                          </span>
                        ) : isBestXiUpgrade ? (
                          <span className="absolute -top-2 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded-full bg-accent text-[var(--accent-fg)] text-[8px] font-extrabold uppercase tracking-wider leading-none shadow">
                            Đề xuất
                          </span>
                        ) : null}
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
                            {starter && renderPitchStatusBadges(starter.player)}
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
                                    customWeightProfile &&
                                      starterMeta.customScore !== undefined &&
                                      starterMeta.customVerdict
                                      ? starterMeta.customVerdict
                                      : starterMeta.verdict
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
                          <div className="flex items-center gap-1 min-w-0">
                            <span className="text-[9px] font-bold uppercase tracking-wide text-white/65">
                              {item.slot.code}
                            </span>
                            {starter &&
                              (starter.isWrongFoot ||
                                starter.familiarity === "out_of_position") && (
                                <span
                                  title={
                                    starter.familiarity === "out_of_position"
                                      ? `Trái sở trường (${starter.player.position || "—"})`
                                      : starter.footNoteVi || "Trái chân thuận"
                                  }
                                  className="px-1 py-0.5 rounded bg-amber-500/25 text-amber-300 text-[8px] font-extrabold leading-none"
                                >
                                  {starter.familiarity === "out_of_position"
                                    ? "Trái VT"
                                    : "Trái chân"}
                                </span>
                              )}
                          </div>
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
                      Vắng mặt: {bestXI.unavailablePlayers.length}
                    </span>
                  )}
                </div>
                <span className="ink-muted">
                  {showZones
                    ? "Bấm vào ô trên sân để phân tích & gợi ý sửa"
                    : "Kéo thả cầu thủ để đổi vị trí · Nhấp đúp mở hồ sơ · Bấm đường nối chỉnh ăn ý"}
                </span>
              </div>
            </section>

            {/* Right 5 Cols: Synchronized 3-Tab Contextual Inspector (Sticky beside pitch from 1060px+) */}
            <section className="lg:col-span-5 lg:sticky lg:top-3 lg:max-h-[calc(100vh-76px)] lg:overflow-y-auto surface-card rounded-2xl p-3.5 flex flex-col gap-3 min-w-0">
              {/* Inspector Mode Tabs */}
              <div
                role="tablist"
                aria-label="Ngăn chi tiết sân chiến thuật"
                className="surface-well p-1 rounded-xl grid grid-cols-3 gap-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === "slot"}
                  onClick={() => setInspectorTab("slot")}
                  className={`h-8 px-2 rounded-lg text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                    inspectorTab === "slot"
                      ? dark
                        ? "surface-elevated text-accent shadow-sm"
                        : "surface-card text-accent shadow-sm"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <Compass className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Vị trí</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === "zones"}
                  disabled={!isDefaultTeam}
                  onClick={() => {
                    setInspectorTab("zones");
                    setShowZones(true);
                  }}
                  className={`h-8 px-2 rounded-lg text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    inspectorTab === "zones"
                      ? dark
                        ? "surface-elevated text-accent shadow-sm"
                        : "surface-card text-accent shadow-sm"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <Grid3x3 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Vùng sân</span>
                  {zoneCells.length > 0 && zoneProblemCount > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-extrabold tabular-nums leading-none ${
                        zoneHealth.majorCount > 0
                          ? dark
                            ? "bg-rose-500/25 text-rose-300"
                            : "bg-rose-500/15 text-rose-700"
                          : dark
                          ? "bg-amber-500/25 text-amber-300"
                          : "bg-amber-500/15 text-amber-700"
                      }`}
                    >
                      {zoneProblemCount}
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  role="tab"
                  aria-selected={inspectorTab === "partnerships"}
                  disabled={!isDefaultTeam}
                  onClick={() => {
                    setInspectorTab("partnerships");
                    setShowPartnerships(true);
                  }}
                  className={`h-8 px-2 rounded-lg text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    inspectorTab === "partnerships"
                      ? dark
                        ? "surface-elevated text-accent shadow-sm"
                        : "surface-card text-accent shadow-sm"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <Link2 className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Độ ăn ý</span>
                  {connected && pitchActiveLinkCount > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-extrabold tabular-nums leading-none ${
                        dark
                          ? "bg-emerald-500/25 text-emerald-300"
                          : "bg-emerald-500/15 text-emerald-700"
                      }`}
                    >
                      {pitchActiveLinkCount}
                    </span>
                  )}
                </button>
              </div>

              {inspectorTab === "zones" && isDefaultTeam ? (
                <TacticsZoneInspector
                  cells={zoneCells}
                  oppositeCells={oppositeZoneCells}
                  selected={selectedZone}
                  onSelect={setSelectedZone}
                  dark={dark}
                  phase={phase}
                  compareMode={comparePhases}
                  onToggleCompare={(next) => setComparePhases(next)}
                  loading={zones.loading}
                  error={zones.error}
                  connected={connected}
                  readOnlyMode={readOnlyMode}
                  slots={bestXI.slots}
                  partnerships={partnerships.items}
                  highlightedPlayerUid={highlightedPlayerUid}
                  onHighlightPlayer={setHighlightedPlayerUid}
                  snapshotCells={activeSnapshotCells}
                  onPinSnapshot={() => {
                    if (zoneCells.length === 0) return;
                    setZoneSnapshots((prev) => ({
                      ...prev,
                      [phase]: zoneCells.map((c) => ({ ...c })),
                    }));
                    onToast?.(
                      "Đã ghim mốc so sánh",
                      "Chỉnh chiến thuật trong FM27 rồi bấm Tải lại để xem vùng nào cải thiện.",
                      "info"
                    );
                  }}
                  onClearSnapshot={() => {
                    setZoneSnapshots((prev) => {
                      const next = { ...prev };
                      delete next[phase];
                      return next;
                    });
                  }}
                  onAutoPickRolesInGame={
                    connected && !readOnlyMode
                      ? handleAutoPickRolesInGame
                      : undefined
                  }
                  onApplyRoleExperiment={(slotId, roleId) => {
                    handleChangeSlotRole(slotId, roleId);
                    setSelectedSlotId(slotId);
                    onToast?.(
                      `Đã thử đổi vai trò ${slotId} → ${roleId}`,
                      "Best XI đã tự tính lại. Chuyển sang tab Vị trí để xem chi tiết.",
                      "info"
                    );
                  }}
                  onFocusSlot={(slotId) => {
                    setSelectedSlotId(slotId);
                    setInspectorTab("slot");
                  }}
                  onPlayerSelect={handleOpenPlayerByUid}
                  onJumpToPartnership={(pairKey) => {
                    setSelectedPairKey(pairKey);
                    setShowPartnerships(true);
                    setInspectorTab("partnerships");
                  }}
                />
              ) : inspectorTab === "partnerships" && isDefaultTeam ? (
                <PartnershipsPanel
                  dark={dark}
                  partnerships={partnerships}
                  positions={pitchPositions}
                  squadPlayers={activeData.players}
                  selectedPairKey={selectedPairKey}
                  onSelectPair={setSelectedPairKey}
                  showWeakLinks={showWeakLinks}
                  onToggleShowWeakLinks={() => setShowWeakLinks((v) => !v)}
                  usingLiveLineup={usingLiveLineup}
                  onSwitchToLive={
                    liveLineup
                      ? () => {
                          setLineupSource("live");
                          setUsePresetFormation(false);
                        }
                      : undefined
                  }
                />
              ) : selectedAssignment ? (
                <>
                  {/* Inspector Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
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
                        {selectedAssignment.liveRoleLabel &&
                        !roleOverrides[selectedAssignment.slot.id] ? (
                          <>
                            Vai trò FM27:{" "}
                            <strong className="text-accent">
                              {selectedAssignment.liveRoleLabel}
                            </strong>{" "}
                            <span className="ink-muted">
                              (chấm điểm theo {selectedAssignment.role.code} ·{" "}
                              {selectedAssignment.role.nameVi})
                            </span>
                          </>
                        ) : (
                          <>
                            Vai trò hiện tại:{" "}
                            <strong className="ink-primary">
                              {selectedAssignment.role.code} ·{" "}
                              {selectedAssignment.role.nameVi}
                            </strong>{" "}
                            — {selectedAssignment.role.descriptionVi}
                          </>
                        )}
                      </p>
                    </div>
                    {onScoutForPosition && (
                      <button
                        type="button"
                        onClick={() =>
                          onScoutForPosition({
                            positions: [selectedAssignment.slot.canonicalPos],
                            slotCode: selectedAssignment.slot.code,
                            slotLabel: selectedAssignment.slot.labelVi,
                            roleCode: selectedAssignment.role.code,
                            roleNameVi: selectedAssignment.role.nameVi,
                            keyAttrKeys: selectedAssignment.role.keyAttrs,
                            referenceCa: selectedAssignment.starter?.player.ca,
                            profileMode:
                              selectedAssignment.depthStatus === "critical" ||
                              selectedAssignment.depthStatus === "thin"
                                ? "starter"
                                : "all",
                            sourceTab: "tactics",
                          })
                        }
                        title={`Mở Genie Scout tự động điền vị trí ${selectedAssignment.slot.canonicalPos} và chỉ số vai trò ${selectedAssignment.role.code}`}
                        className="shrink-0 h-8 px-2.5 rounded-xl bg-accent text-[var(--accent-fg)] text-[11px] font-bold inline-flex items-center gap-1.5 hover:opacity-90 transition cursor-pointer whitespace-nowrap shadow-sm"
                      >
                        <Search className="w-3.5 h-3.5" />
                        <span>Tìm cầu thủ</span>
                      </button>
                    )}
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
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums ${getFamiliarityBadgeClass(
                                  selectedAssignment.starter.familiarity,
                                  dark
                                )}`}
                              >
                                {selectedAssignment.starter.familiarityLabelVi}
                                {selectedAssignment.starter.positionRating !==
                                undefined
                                  ? ` · ${selectedAssignment.starter.positionRating}/20`
                                  : ""}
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
                              {(selectedAssignment.starter.player.leftFoot ||
                                selectedAssignment.starter.player.rightFoot ||
                                selectedAssignment.starter.footNoteVi) && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold ${
                                    selectedAssignment.starter.isWrongFoot
                                      ? dark
                                        ? "bg-amber-500/20 text-amber-300"
                                        : "bg-amber-500/15 text-amber-700"
                                      : dark
                                      ? "bg-emerald-500/16 text-emerald-300"
                                      : "bg-emerald-500/12 text-emerald-700"
                                  }`}
                                >
                                  {selectedAssignment.starter.footNoteVi
                                    ? selectedAssignment.starter.footNoteVi
                                    : `Trái ${selectedAssignment.starter.player.leftFoot ?? "?"} / Phải ${selectedAssignment.starter.player.rightFoot ?? "?"}`}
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

                      {/* Quick Partnership Chips for Selected Starter */}
                      {selectedStarterPartnerships.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-bold uppercase tracking-wider ink-muted inline-flex items-center gap-1">
                            <Link2 className="w-3 h-3 text-accent" />
                            Ăn ý:
                          </span>
                          {selectedStarterPartnerships.slice(0, 4).map((sp) => (
                            <button
                              key={sp.key}
                              type="button"
                              onClick={() => {
                                setSelectedPairKey(sp.key);
                                setShowPartnerships(true);
                                setInspectorTab("partnerships");
                              }}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold cursor-pointer transition ${
                                sp.strength === "strong"
                                  ? dark
                                    ? "bg-emerald-500/20 text-emerald-300"
                                    : "bg-emerald-500/15 text-emerald-700"
                                  : sp.strength === "building"
                                  ? dark
                                    ? "bg-amber-500/20 text-amber-300"
                                    : "bg-amber-500/15 text-amber-700"
                                  : "surface-card ink-secondary hover:ink-primary"
                              }`}
                            >
                              <span>{getShortPlayerName(sp.otherName)}</span>
                              <span className="tabular-nums opacity-80">
                                {sp.games}t
                              </span>
                            </button>
                          ))}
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

                  {/* Interactive Candidates & Manual Player Swap Picker */}
                  <div className="space-y-2 flex-1 flex flex-col min-h-0">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[11px] font-bold uppercase tracking-wider ink-muted flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-accent" />
                        {showAllCandidates
                          ? `Tất cả cầu thủ cho ${selectedAssignment.slot.code}`
                          : `Top 5 ứng viên cho ${selectedAssignment.slot.code} (${selectedAssignment.role.code})`}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {playerOverrides[selectedAssignment.slot.id] && (
                          <button
                            type="button"
                            onClick={() =>
                              handleClearSlotPlayer(selectedAssignment.slot.id)
                            }
                            className="text-[10px] font-bold text-sky-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            <span>Hoàn tác</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setShowAllCandidates((v) => !v);
                            setCandidateSearch("");
                          }}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition cursor-pointer ${
                            showAllCandidates
                              ? "bg-accent-soft text-accent"
                              : "btn-tonal ink-secondary"
                          }`}
                        >
                          {showAllCandidates
                            ? "Thu gọn Top 5"
                            : `Chọn cầu thủ khác (${
                                selectedAssignment.allCandidates?.length ??
                                selectedAssignment.topCandidates.length
                              })`}
                        </button>
                      </div>
                    </div>

                    {showAllCandidates && (
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 ink-muted absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          type="text"
                          value={candidateSearch}
                          onChange={(e) => setCandidateSearch(e.target.value)}
                          placeholder="Tìm nhanh cầu thủ theo tên hoặc vị trí..."
                          className="surface-well w-full h-8 rounded-lg pl-8 pr-3 text-[11.5px] ink-primary placeholder:ink-muted outline-none focus:ring-1 focus:ring-[var(--accent)]"
                        />
                      </div>
                    )}

                    <div
                      className={`space-y-1.5 ${
                        showAllCandidates ? "max-h-72 overflow-y-auto pr-0.5" : ""
                      }`}
                    >
                      {(() => {
                        const baseList = showAllCandidates
                          ? selectedAssignment.allCandidates ??
                            selectedAssignment.topCandidates
                          : selectedAssignment.topCandidates;
                        const q = candidateSearch.trim().toLowerCase();
                        const filtered = q
                          ? baseList.filter(
                              (c) =>
                                c.fit.player.name.toLowerCase().includes(q) ||
                                (c.fit.player.position || "")
                                  .toLowerCase()
                                  .includes(q)
                            )
                          : baseList;
                        if (filtered.length === 0) {
                          return (
                            <p className="text-[11px] ink-muted py-3 text-center">
                              Không tìm thấy cầu thủ phù hợp.
                            </p>
                          );
                        }
                        return filtered.map((cand, idx) => {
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
                            <div
                              key={cand.fit.player.refKey}
                              onContextMenu={(e) =>
                                openPlayerMenu(e, cand.fit.player)
                              }
                              onPointerDown={(e) => {
                                // Don't start drag when clicking explicit action buttons
                                const target = e.target as HTMLElement | null;
                                if (target?.closest("[data-no-drag]")) return;
                                const startingSlot = cand.startingSlotId
                                  ? bestXI.slots.find(
                                      (s) => s.slot.id === cand.startingSlotId
                                    )
                                  : undefined;
                                beginPointerDrag(e, {
                                  refKey: cand.fit.player.refKey,
                                  player: cand.fit.player,
                                  score: cand.fit.score,
                                  slotCode:
                                    startingSlot?.slot.code ??
                                    selectedAssignment.slot.code,
                                  roleCode:
                                    startingSlot?.role.code ??
                                    selectedAssignment.role.code,
                                  isCustomRole: startingSlot
                                    ? Boolean(roleOverrides[startingSlot.slot.id])
                                    : false,
                                  sourceSlotId: cand.startingSlotId,
                                  fromPitchCard: false,
                                });
                              }}
                              className={`w-full rounded-xl px-2 py-2 flex items-center justify-between gap-2 text-left transition select-none cursor-grab active:cursor-grabbing ${
                                cand.isStarterHere
                                  ? "bg-accent-soft"
                                  : "surface-well row-interactive"
                              } ${
                                draggingPlayer?.refKey === cand.fit.player.refKey
                                  ? "opacity-45"
                                  : ""
                              }`}
                            >
                              <GripVertical
                                className="w-3.5 h-3.5 ink-muted opacity-55 shrink-0"
                                aria-hidden="true"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  if (justDraggedRef.current) return;
                                  if (!cand.isStarterHere) {
                                    handleAssignSlotPlayer(
                                      selectedAssignment.slot.id,
                                      cand.fit.player.refKey
                                    );
                                  }
                                }}
                                title={
                                  cand.isStarterHere
                                    ? "Đang đá chính ở vị trí này"
                                    : cand.startingSlotLabel
                                    ? `Đổi chỗ với ${cand.startingSlotLabel}`
                                    : `Đưa ${cand.fit.player.name} vào vị trí ${selectedAssignment.slot.code}`
                                }
                                className={`flex items-center gap-2 min-w-0 flex-1 text-left ${
                                  cand.isStarterHere
                                    ? "cursor-default"
                                    : "cursor-pointer"
                                }`}
                              >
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
                                      <span className="px-1.5 py-0.5 rounded bg-accent text-[var(--accent-fg)] text-[9px] font-extrabold leading-none shrink-0">
                                        ĐÁ CHÍNH
                                      </span>
                                    ) : cand.startingSlotLabel ? (
                                      <span className="px-1.5 py-0.5 rounded surface-elevated text-[9px] font-semibold ink-secondary leading-none shrink-0">
                                        Đá: {cand.startingSlotLabel}
                                      </span>
                                    ) : null}
                                  </div>
                                  <div className="text-[10px] ink-muted flex flex-wrap items-center gap-1.5 mt-0.5 tabular-nums">
                                    <span className="truncate">
                                      {cand.fit.player.position || "—"}
                                    </span>
                                    <span>·</span>
                                    <span className="ink-secondary font-semibold">
                                      {cand.fit.familiarityLabelVi}
                                      {cand.fit.positionRating !== undefined
                                        ? ` ${cand.fit.positionRating}/20`
                                        : ""}
                                    </span>
                                    {cand.fit.isWrongFoot && (
                                      <span
                                        className={`px-1 py-0.5 rounded text-[9px] font-bold leading-none ${
                                          dark
                                            ? "bg-amber-500/20 text-amber-300"
                                            : "bg-amber-500/15 text-amber-700"
                                        }`}
                                      >
                                        Trái chân
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </button>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <span className="text-[10px] font-semibold ink-muted tabular-nums hidden sm:inline">
                                  CA {cand.fit.player.ca || "—"}
                                </span>
                                {candMeta && candMetaVal !== undefined && (
                                  <span
                                    title={formatMetaTooltip(
                                      candMeta,
                                      customWeightProfile
                                    )}
                                    className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${getMetaVerdictBadgeClass(
                                      candMeta.verdict,
                                      dark
                                    )}`}
                                  >
                                    M{Math.round(candMetaVal)}
                                  </span>
                                )}
                                <span
                                  className={`px-1.5 py-0.5 rounded-lg text-[11px] font-extrabold tabular-nums ${getFitToneClass(
                                    cand.fit.score,
                                    dark
                                  )}`}
                                >
                                  {cand.fit.score}%
                                </span>
                                {!cand.isStarterHere && (
                                  <button
                                    type="button"
                                    data-no-drag="true"
                                    onClick={() =>
                                      handleAssignSlotPlayer(
                                        selectedAssignment.slot.id,
                                        cand.fit.player.refKey
                                      )
                                    }
                                    title={
                                      cand.startingSlotLabel
                                        ? `Hoán đổi với ${cand.startingSlotLabel}`
                                        : `Thay vào vị trí ${selectedAssignment.slot.code}`
                                    }
                                    className="btn-tonal hover:bg-accent hover:text-[var(--accent-fg)] h-6.5 px-2 rounded-lg text-[10px] font-bold inline-flex items-center gap-1 transition cursor-pointer"
                                  >
                                    <ArrowLeftRight className="w-3 h-3 shrink-0" />
                                    <span>
                                      {cand.startingSlotLabel ? "Đổi" : "Thay"}
                                    </span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  data-no-drag="true"
                                  onClick={() =>
                                    onOpenEntity(
                                      cand.fit.player.refKey,
                                      cand.fit.player.name
                                    )
                                  }
                                  title={`Mở hồ sơ ${cand.fit.player.name}`}
                                  className="btn-ghost w-6.5 h-6.5 rounded-lg flex items-center justify-center ink-muted hover:ink-primary cursor-pointer"
                                >
                                  <ArrowUpRight className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        });
                      })()}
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
                    {onScoutForPosition && (
                      <th className="py-2.5 px-3 text-right">Tuyển mộ</th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {sortedDepthSlots.length === 0 ? (
                    <tr>
                      <td
                        colSpan={onScoutForPosition ? 7 : 6}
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

                          {/* 1-click Position Scout Trigger */}
                          {onScoutForPosition && (
                            <td className="py-2.5 px-3 text-right">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onScoutForPosition({
                                    positions: [row.slot.canonicalPos],
                                    slotCode: row.slot.code,
                                    slotLabel: row.slot.labelVi,
                                    roleCode: row.role.code,
                                    roleNameVi: row.role.nameVi,
                                    keyAttrKeys: row.role.keyAttrs,
                                    referenceCa: row.starter?.player.ca,
                                    profileMode:
                                      row.depthStatus === "critical" ||
                                      row.depthStatus === "thin"
                                        ? "starter"
                                        : "all",
                                    sourceTab: "tactics",
                                  });
                                }}
                                title={`Mở Genie Scout tìm cầu thủ ${row.slot.code} (${row.role.code})`}
                                className={`h-7 px-2.5 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                                  row.depthStatus === "critical" ||
                                  row.depthStatus === "thin"
                                    ? "bg-accent text-[var(--accent-fg)] hover:opacity-90"
                                    : "btn-tonal ink-secondary hover:ink-primary"
                                }`}
                              >
                                <Search className="w-3 h-3" />
                                <span>Tìm</span>
                              </button>
                            </td>
                          )}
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
                    const matchedSlot = bestXI.slots.find(
                      (s) => s.slot.id === gap.slotId
                    );
                    const scoutPositions = matchedSlot
                      ? [matchedSlot.slot.canonicalPos]
                      : roleMeta.compatiblePositions.length > 0
                      ? roleMeta.compatiblePositions
                      : [gap.slotCode];
                    return (
                      <div
                        key={gap.slotId}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedSlotId(gap.slotId)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedSlotId(gap.slotId);
                          }
                        }}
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
                          <div className="flex items-center gap-2 ml-auto">
                            <span className="text-[10px] font-bold ink-muted tabular-nums">
                              Mục tiêu CA ≥ {gap.suggestedMinCa}
                            </span>
                            {onScoutForPosition && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onScoutForPosition({
                                    positions: scoutPositions,
                                    slotCode: gap.slotCode,
                                    slotLabel: gap.slotLabelVi,
                                    roleCode: roleMeta.code,
                                    roleNameVi: gap.roleNameVi,
                                    keyAttrKeys: roleMeta.keyAttrs,
                                    referenceCa: gap.suggestedMinCa + 10,
                                    profileMode: "starter",
                                    sourceTab: "tactics",
                                  });
                                }}
                                title={`Quét Genie Scout tìm ứng viên ${gap.slotCode} (${roleMeta.code}) với CA ≥ ${gap.suggestedMinCa}`}
                                className="h-6 px-2 rounded-lg bg-accent text-[var(--accent-fg)] text-[10.5px] font-bold inline-flex items-center gap-1 hover:opacity-90 transition cursor-pointer whitespace-nowrap"
                              >
                                <Search className="w-3 h-3" />
                                <span>Tìm ứng viên</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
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
      {/* Floating Drag Ghost Card via Portal to document.body (avoids animate-enter transform fixed-offset bug & matches 1:1 pitch card UI) */}
      {draggingPlayer &&
        typeof document !== "undefined" &&
        createPortal(
          (() => {
            const ghostPillTone = getPitchPillTone(draggingPlayer.score);
            const ghostMeta = metaScoreByRefKey.get(draggingPlayer.refKey);
            const ghostDisplayMeta =
              ghostMeta &&
              customWeightProfile &&
              ghostMeta.customScore !== undefined
                ? ghostMeta.customScore
                : ghostMeta?.metaScore;
            const hoverSlot = dragOverSlotId
              ? bestXI.slots.find((s) => s.slot.id === dragOverSlotId)
              : undefined;
            const accentTheme =
              document
                .querySelector("[data-accent]")
                ?.getAttribute("data-accent") ?? undefined;
            return (
              <div
                data-accent={accentTheme}
                style={{
                  position: "fixed",
                  left: 0,
                  top: 0,
                  width: draggingPlayer.width,
                  transform: `translate3d(${
                    draggingPlayer.x - draggingPlayer.offsetX
                  }px, ${draggingPlayer.y - draggingPlayer.offsetY}px, 0)`,
                  zIndex: 9999,
                  pointerEvents: "none",
                  willChange: "transform",
                  backgroundColor: "rgba(18, 25, 36, 0.96)",
                  boxShadow: hoverSlot
                    ? "0 0 0 2px #38bdf8, 0 18px 36px -6px rgba(0, 0, 0, 0.82)"
                    : "0 0 0 2px var(--accent), 0 18px 36px -6px rgba(0, 0, 0, 0.78)",
                }}
                className="rounded-xl px-2 py-1.5 text-left backdrop-blur-md select-none"
              >
                {hoverSlot && (
                  <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-sky-400 text-[#041826] text-[8.5px] font-extrabold uppercase tracking-wider leading-none whitespace-nowrap shadow-md">
                    {draggingPlayer.sourceSlotId
                      ? `Đổi chỗ → ${hoverSlot.slot.code}`
                      : `Thay → ${hoverSlot.slot.code}`}
                  </span>
                )}
                {/* Top Row: Avatar + Fit % Pill + CA + Meta */}
                <div className="flex items-center justify-between gap-1.5">
                  <div className="relative shrink-0">
                    {renderPlayerAvatar(
                      draggingPlayer.player,
                      "w-7 h-7 text-[10px]"
                    )}
                    {renderPitchStatusBadges(draggingPlayer.player)}
                  </div>

                  <div className="flex flex-col items-end min-w-0">
                    <span
                      style={{
                        backgroundColor: ghostPillTone.bg,
                        color: ghostPillTone.text,
                      }}
                      className="px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums leading-none"
                    >
                      {draggingPlayer.score}%
                    </span>
                    <div className="mt-0.5 flex items-center gap-1">
                      <span className="text-[9px] font-bold text-white/70 tabular-nums leading-none">
                        CA {draggingPlayer.player.ca || "—"}
                      </span>
                      {ghostMeta && ghostDisplayMeta !== undefined && (
                        <span
                          className={`px-1 py-0.5 rounded text-[8.5px] font-extrabold tabular-nums leading-none ${getPitchMetaToneClass(
                            ghostMeta.verdict
                          )}`}
                        >
                          M{Math.round(ghostDisplayMeta)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Player Name */}
                <div className="mt-1.5 truncate text-[11px] font-bold text-white leading-tight">
                  {getShortPlayerName(draggingPlayer.player.name)}
                </div>

                {/* Slot + Role Badge Row */}
                <div className="mt-1 flex items-center justify-between gap-1">
                  <span className="text-[9px] font-bold uppercase tracking-wide text-white/65">
                    {draggingPlayer.slotCode}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold tracking-wide leading-none ${
                      draggingPlayer.isCustomRole
                        ? "bg-accent text-[var(--accent-fg)]"
                        : "bg-white/12 text-white/90"
                    }`}
                  >
                    {draggingPlayer.roleCode}
                  </span>
                </div>
              </div>
            );
          })(),
          document.body
        )}
    </div>
  );
};

export default TacticalFitView;
