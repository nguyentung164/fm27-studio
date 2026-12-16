import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Crosshair,
  Flame,
  Info,
  Loader2,
  RefreshCw,
  Search,
  Share2,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
  WifiOff,
  X,
} from "lucide-react";
import type { RamDirectBatchEdit, SquadPlayer } from "../types";
import { bridgeApi } from "../api";
import { MatchAnalyticsMapsPanel } from "./MatchAnalyticsMapsPanel";
import { ClubCrest, GameAvatar } from "./GameAvatar";
import { CustomScatterLab } from "./charts/CustomScatterLab";
import {
  MultiSortChainBar,
  MultiSortToggleButton,
  SortHeaderIndicator,
} from "./MultiSortBar";
import { usePersistedMultiSort, type SortRule } from "../utils/tableSort";
import { extractCurrencySymbol } from "../utils/text";
import {
  buildFallbackDataHubFromSquad,
  classifyPositionLine,
  computeChannelThreat,
  computeOverUnderPerformers,
  computePlayerFinishingDelta,
  sortPlayerAnalyticsMulti,
  sortXgTableMulti,
  type DataHubResponse,
  type DataHubSubTab,
  type PassMapNode,
  type PlayerMetricSortKey,
  type PlayerXgMetric,
  type ShotMapOutcome,
  type ShotMapPoint,
  type TacticalLine,
  type XgLeagueRow,
  type XgTableSortKey,
} from "../utils/dataHub";

export interface DataHubViewProps {
  dark: boolean;
  connected: boolean;
  clubName?: string;
  gameDate?: string;
  squad: SquadPlayer[];
  bridgeVersion?: string;
  currencySymbol?: string;
  onFetchDataHub: (force?: boolean) => Promise<DataHubResponse | null>;
  onOpenEntity: (refKey: string, name: string, kind?: "person" | "club") => void;
  onToast?: (
    title: string,
    detail?: string,
    tone?: "success" | "error" | "info" | "warning"
  ) => void;
  renderAvatar?: (
    uid: number,
    name: string,
    kind: "person" | "club"
  ) => React.ReactNode;
}

type ShotFilterMode = "all" | "for" | "against" | "goals";
type LineFilterMode = "ALL" | TacticalLine;
type LocalDataHubSubTab = DataHubSubTab | "custom_scatter" | "match_maps";

const SUB_TABS: Array<{
  id: LocalDataHubSubTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "xg_table", label: "Bảng xG Giải đấu", shortLabel: "Bảng xG", icon: Trophy },
  {
    id: "match_maps",
    label: "Bản đồ Trận đấu Pro",
    shortLabel: "Bản đồ Pro",
    icon: Flame,
  },
  {
    id: "player_metrics",
    label: "Hiệu suất Cầu thủ (xG / xA)",
    shortLabel: "xG / xA Cầu thủ",
    icon: Crosshair,
  },
  {
    id: "custom_scatter",
    label: "Xưởng Scatter X vs Y",
    shortLabel: "Scatter X vs Y",
    icon: SlidersHorizontal,
  },
  {
    id: "shot_heat",
    label: "Bản đồ Cú sút & Vùng nhiệt",
    shortLabel: "Sút & Vùng nhiệt",
    icon: Target,
  },
  {
    id: "pass_map",
    label: "Mạng lưới Chuyền bóng",
    shortLabel: "Pass Map",
    icon: Share2,
  },
];

const OUTCOME_META: Record<
  ShotMapOutcome,
  { label: string; fill: string; textClassDark: string; textClassLight: string }
> = {
  goal: {
    label: "Bàn thắng",
    fill: "#22d36b",
    textClassDark: "text-emerald-300",
    textClassLight: "text-emerald-700",
  },
  saved: {
    label: "Thủ môn cản phá",
    fill: "#38bdf8",
    textClassDark: "text-sky-300",
    textClassLight: "text-sky-700",
  },
  blocked: {
    label: "Bị hậu vệ chặn",
    fill: "#f59e0b",
    textClassDark: "text-amber-300",
    textClassLight: "text-amber-700",
  },
  missed: {
    label: "Sút ra ngoài",
    fill: "#fb7185",
    textClassDark: "text-rose-300",
    textClassLight: "text-rose-700",
  },
};

function shortSurname(fullName: string): string {
  const cleaned = (fullName || "").trim();
  if (!cleaned) return "?";
  const parts = cleaned.split(/\s+/);
  const last = parts[parts.length - 1];
  return last.length > 11 ? last.slice(0, 10) + "…" : last;
}

function fmtSigned(val: number, decimals = 2): string {
  const fixed = Math.abs(val).toFixed(decimals);
  if (val > 0.004) return `+${fixed}`;
  if (val < -0.004) return `-${fixed}`;
  return (0).toFixed(decimals);
}

function heatCellColor(intensity: number, dark: boolean): string {
  const t = Math.max(0, Math.min(100, intensity)) / 100;
  if (t < 0.35) {
    const alpha = (dark ? 0.14 : 0.16) + t * 0.45;
    return `rgba(56, 189, 248, ${alpha.toFixed(2)})`;
  }
  if (t < 0.62) {
    const alpha = (dark ? 0.24 : 0.26) + (t - 0.35) * 0.85;
    return `rgba(34, 211, 107, ${alpha.toFixed(2)})`;
  }
  if (t < 0.8) {
    const alpha = (dark ? 0.34 : 0.36) + (t - 0.62) * 1.1;
    return `rgba(245, 158, 11, ${alpha.toFixed(2)})`;
  }
  const alpha = (dark ? 0.46 : 0.48) + (t - 0.8) * 1.3;
  return `rgba(244, 63, 94, ${Math.min(0.78, alpha).toFixed(2)})`;
}

function passPctColor(passPct: number): string {
  if (passPct >= 88) return "#22d36b";
  if (passPct >= 80) return "#38bdf8";
  if (passPct >= 72) return "#f59e0b";
  return "#fb7185";
}

function linePillClass(line: TacticalLine, dark: boolean): string {
  switch (line) {
    case "GK":
      return dark
        ? "bg-amber-500/18 text-amber-300"
        : "bg-amber-500/15 text-amber-700";
    case "DEF":
      return dark
        ? "bg-sky-500/18 text-sky-300"
        : "bg-sky-500/15 text-sky-700";
    case "MID":
      return dark
        ? "bg-emerald-500/18 text-emerald-300"
        : "bg-emerald-500/15 text-emerald-700";
    case "ATT":
      return dark
        ? "bg-rose-500/18 text-rose-300"
        : "bg-rose-500/15 text-rose-700";
  }
}

export const DataHubView: React.FC<DataHubViewProps> = ({
  dark,
  connected,
  clubName,
  gameDate,
  squad,
  bridgeVersion,
  currencySymbol,
  onFetchDataHub,
  onOpenEntity,
  onToast,
  renderAvatar,
}) => {
  const [subTab, setSubTab] = useState<LocalDataHubSubTab>("xg_table");
  const [liveData, setLiveData] = useState<DataHubResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [useProjectionWhenPreSeason, setUseProjectionWhenPreSeason] = useState(true);

  // Sub-tab 1 persistent multi-sorting
  const xgSortKeys = useMemo<readonly XgTableSortKey[]>(
    () => [
      "position",
      "expectedPosition",
      "name",
      "played",
      "goalsFor",
      "xgFor",
      "xgAgainst",
      "xgDiff",
      "points",
      "expectedPoints",
      "pointsDelta",
    ],
    []
  );
  const xgDefaultRules = useMemo<readonly SortRule<XgTableSortKey>[]>(
    () => [{ key: "position", dir: "asc" }],
    []
  );
  const xgAscKeys = useMemo<readonly XgTableSortKey[]>(
    () => ["position", "expectedPosition", "name"],
    []
  );
  const xgSortLabels = useMemo<Record<XgTableSortKey, string>>(
    () => ({
      position: "Hạng thật",
      expectedPosition: "Hạng xG",
      name: "CLB",
      played: "Trận",
      goalsFor: "Bàn thắng",
      xgFor: "xG",
      xgAgainst: "xGA",
      xgDiff: "xGD",
      points: "Điểm",
      expectedPoints: "xPts",
      pointsDelta: "Chênh lệch",
    }),
    []
  );
  const xgSort = usePersistedMultiSort<XgTableSortKey>({
    storageKey: "fm27.sort.datahub.xg.v1",
    validKeys: xgSortKeys,
    defaultRules: xgDefaultRules,
    defaultAscKeys: xgAscKeys,
  });

  // Sub-tab 2 filtering & persistent multi-sorting
  const [playerSearch, setPlayerSearch] = useState("");
  const [lineFilter, setLineFilter] = useState<LineFilterMode>("ALL");
  const playerSortKeys = useMemo<readonly PlayerMetricSortKey[]>(
    () => [
      "name",
      "ca",
      "appearances",
      "goals",
      "xg",
      "finishingDelta",
      "assists",
      "xa",
      "shots",
      "keyPasses",
      "passCompletionPct",
      "avgRating",
    ],
    []
  );
  const playerDefaultRules = useMemo<readonly SortRule<PlayerMetricSortKey>[]>(
    () => [{ key: "xg", dir: "desc" }],
    []
  );
  const playerAscKeys = useMemo<readonly PlayerMetricSortKey[]>(() => ["name"], []);
  const playerSortLabels = useMemo<Record<PlayerMetricSortKey, string>>(
    () => ({
      name: "Cầu thủ",
      ca: "CA",
      appearances: "Trận",
      goals: "Bàn",
      xg: "xG",
      finishingDelta: "G - xG",
      assists: "Kiến tạo",
      xa: "xA",
      shots: "Sút",
      keyPasses: "KP",
      passCompletionPct: "Chuyền %",
      avgRating: "Đánh giá TB",
    }),
    []
  );
  const playerMetricSort = usePersistedMultiSort<PlayerMetricSortKey>({
    storageKey: "fm27.sort.datahub.players.v1",
    validKeys: playerSortKeys,
    defaultRules: playerDefaultRules,
    defaultAscKeys: playerAscKeys,
  });
  const [hoveredScatterPlayer, setHoveredScatterPlayer] =
    useState<PlayerXgMetric | null>(null);

  // Sub-tab 3 interactive state
  const [shotFilter, setShotFilter] = useState<ShotFilterMode>("all");
  const [hoveredShot, setHoveredShot] = useState<{
    shot: ShotMapPoint;
    idx: number;
  } | null>(null);
  const [hoveredHeatCell, setHoveredHeatCell] = useState<{
    col: number;
    row: number;
    val: number;
  } | null>(null);

  // Sub-tab 4 interactive state
  const [selectedPassNodeId, setSelectedPassNodeId] = useState<string | null>(null);

  const handleLoadMatchMaps = useCallback(
    (side?: "auto" | "home" | "away") => bridgeApi.getMatchAnalyticsMaps(side),
    []
  );
  const handleOpenMatchMapPerson = useCallback(
    (refKey: string, name: string) => onOpenEntity(refKey, name, "person"),
    [onOpenEntity]
  );

  const loadDataHub = useCallback(async (force = false) => {
    if (!connected) {
      setLiveData(null);
      setFetchError(null);
      return;
    }
    setLoading(true);
    setFetchError(null);
    try {
      const res = await onFetchDataHub(force);
      if (res && res.ok) {
        setLiveData(res);
      } else {
        setLiveData(null);
        if (res?.error) setFetchError(res.error);
      }
    } catch (err) {
      setLiveData(null);
      setFetchError(
        err instanceof Error ? err.message : "Không thể tải dữ liệu Data Hub"
      );
    } finally {
      setLoading(false);
    }
  }, [connected, onFetchDataHub]);

  useEffect(() => {
    void loadDataHub();
  }, [loadDataHub]);

  // Build deterministic projected diagnostic from real live SquadPlayer list
  const projectedData = useMemo(
    () =>
      buildFallbackDataHubFromSquad(
        squad,
        liveData?.clubName || clubName || "CLB Đang Quản Lý",
        liveData?.gameDate || gameDate || ""
      ),
    [squad, liveData?.clubName, liveData?.gameDate, clubName, gameDate]
  );

  // Merge live v6 data with honest pre-season / missing-subtable fallback
  const resolved = useMemo<{
    data: DataHubResponse;
    mode: "live_active" | "live_preseason_projected" | "live_preseason_raw" | "v5_fallback";
  }>(() => {
    if (!liveData || !liveData.ok) {
      return { data: projectedData, mode: "v5_fallback" };
    }

    const hasTable = liveData.xgTable.length > 0;
    const hasPlayedMatches =
      !liveData.preSeason &&
      (liveData.xgTable.some((r) => r.played > 0) ||
        liveData.playerAnalytics.some((p) => p.appearances > 0));

    if (hasPlayedMatches) {
      return {
        mode: "live_active",
        data: {
          ...liveData,
          xgTable: hasTable ? liveData.xgTable : projectedData.xgTable,
          playerAnalytics:
            liveData.playerAnalytics.length > 0
              ? liveData.playerAnalytics
              : projectedData.playerAnalytics,
          shotMap:
            liveData.shotMap.length > 0 ? liveData.shotMap : projectedData.shotMap,
          heatZones:
            liveData.heatZones.length === 6
              ? liveData.heatZones
              : projectedData.heatZones,
          passNodes:
            liveData.passNodes.length > 0
              ? liveData.passNodes
              : projectedData.passNodes,
          passLinks:
            liveData.passLinks.length > 0
              ? liveData.passLinks
              : projectedData.passLinks,
        },
      };
    }

    if (useProjectionWhenPreSeason) {
      return {
        mode: "live_preseason_projected",
        data: {
          ...projectedData,
          clubName: liveData.clubName || projectedData.clubName,
          competitionName: liveData.competitionName || projectedData.competitionName,
          gameDate: liveData.gameDate || projectedData.gameDate,
          preSeason: true,
          dataSource: "live_v6",
        },
      };
    }

    return {
      mode: "live_preseason_raw",
      data: liveData,
    };
  }, [liveData, projectedData, useProjectionWhenPreSeason]);

  const data = resolved.data;
  const isProjectedVisuals =
    resolved.mode === "v5_fallback" ||
    resolved.mode === "live_preseason_projected" ||
    (resolved.mode === "live_active" && (liveData?.shotMap.length ?? 0) === 0);

  // Derived analytics
  const overUnder = useMemo(
    () => computeOverUnderPerformers(data.xgTable),
    [data.xgTable]
  );

  const sortedXgRows = useMemo(
    () => sortXgTableMulti(data.xgTable, xgSort.rules),
    [data.xgTable, xgSort.rules]
  );

  const playerFinishing = useMemo(
    () => computePlayerFinishingDelta(data.playerAnalytics),
    [data.playerAnalytics]
  );

  const [boostBusy, setBoostBusy] = useState<string | null>(null);
  const [boostMsg, setBoostMsg] = useState<string | null>(null);

  const handleDataHubRamBoost = async (mode: "underperformers" | "all_sharp_morale") => {
    if (!connected || boostBusy) return;
    const edits: RamDirectBatchEdit[] = [];
    if (mode === "underperformers") {
      const targets = data.playerAnalytics.filter(
        (p) => p.uid > 0 && (p.goals - p.xg < -0.15 || p.avgRating < 6.85)
      );
      const list = targets.length > 0 ? targets : data.playerAnalytics.slice(0, 12);
      for (const p of list) {
        if (!p.uid || p.uid <= 0) continue;
        edits.push(
          { key: `dh_${p.uid}_fin`, uid: p.uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "attributes", name: "finishing", mode: "enforce_min", value: "16" },
          { key: `dh_${p.uid}_comp`, uid: p.uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "attributes", name: "composure", mode: "enforce_min", value: "16" },
          { key: `dh_${p.uid}_mor`, uid: p.uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "fitness", name: "morale", mode: "set", value: "20" }
        );
      }
    } else {
      for (const p of squad) {
        if (!p.uid || p.uid <= 0) continue;
        edits.push(
          { key: `dh_${p.uid}_sh`, uid: p.uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "fitness", name: "sharpness", mode: "set", value: "10000" },
          { key: `dh_${p.uid}_mor`, uid: p.uid, refKey: p.refKey, sectionGroup: "PlayerAttributeSections", path: "fitness", name: "morale", mode: "set", value: "20" }
        );
      }
    }
    if (edits.length === 0) return;
    setBoostBusy(mode);
    setBoostMsg(null);
    try {
      const res = await bridgeApi.ramDirectBatch(edits);
      const writtenCount = new Set(
        (res.results ?? [])
          .filter((r) => r.written)
          .map((r) => r.key.split("_")[1] || r.key)
      ).size;
      setBoostMsg(
        res.ok && res.applied > 0
          ? mode === "underperformers"
            ? `Đã nâng Dứt điểm ≥16, Bình tĩnh ≥16 & Tinh thần Max cho ${writtenCount} cầu thủ!`
            : `Đã kéo Sharpness 100% & Morale Max cho ${writtenCount} cầu thủ!`
          : res.error || "Chế độ ghi nhanh chưa sẵn sàng hoặc đang ở chế độ Chỉ đọc."
      );
    } catch (e) {
      setBoostMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setBoostBusy(null);
    }
  };

  const filteredSortedPlayers = useMemo(() => {
    const q = playerSearch.trim().toLowerCase();
    const filtered = data.playerAnalytics.filter((p) => {
      if (lineFilter !== "ALL" && classifyPositionLine(p.position) !== lineFilter) {
        return false;
      }
      if (q) {
        return (
          p.name.toLowerCase().includes(q) ||
          p.position.toLowerCase().includes(q)
        );
      }
      return true;
    });
    return sortPlayerAnalyticsMulti(filtered, playerMetricSort.rules);
  }, [data.playerAnalytics, lineFilter, playerSearch, playerMetricSort.rules]);

  const filteredShots = useMemo(() => {
    return data.shotMap.filter((s) => {
      if (shotFilter === "for") return s.isFor;
      if (shotFilter === "against") return !s.isFor;
      if (shotFilter === "goals") return s.outcome === "goal";
      return true;
    });
  }, [data.shotMap, shotFilter]);

  const shotSummary = useMemo(() => {
    const total = filteredShots.length;
    const totalXg = filteredShots.reduce((s, p) => s + p.xg, 0);
    const goals = filteredShots.filter((p) => p.outcome === "goal").length;
    const onTarget = filteredShots.filter(
      (p) => p.outcome === "goal" || p.outcome === "saved"
    ).length;
    return {
      total,
      totalXg,
      goals,
      onTarget,
      xgPerShot: total > 0 ? totalXg / total : 0,
      convPct: total > 0 ? (goals / total) * 100 : 0,
    };
  }, [filteredShots]);

  const channelThreat = useMemo(
    () => computeChannelThreat(data.heatZones),
    [data.heatZones]
  );

  const passNodeMap = useMemo(() => {
    const map = new Map<string, PassMapNode>();
    for (const n of data.passNodes) map.set(n.id, n);
    return map;
  }, [data.passNodes]);

  const topPassPairs = useMemo(() => {
    return [...data.passLinks]
      .filter((l) => passNodeMap.has(l.from) && passNodeMap.has(l.to))
      .sort((a, b) => b.count - a.count)
      .slice(0, 7);
  }, [data.passLinks, passNodeMap]);

  const selectedPassNode = useMemo(
    () =>
      selectedPassNodeId ? passNodeMap.get(selectedPassNodeId) ?? null : null,
    [selectedPassNodeId, passNodeMap]
  );

  // Sort toggle helpers (multi-sort + Shift+Click)
  const toggleXgSort = (key: XgTableSortKey, e?: React.MouseEvent) => {
    xgSort.onHeaderClick(key, e);
  };

  const togglePlayerSort = (key: PlayerMetricSortKey, e?: React.MouseEvent) => {
    playerMetricSort.onHeaderClick(key, e);
  };

  const renderXgSortIcon = (key: XgTableSortKey) => {
    const idx = xgSort.getRuleIndex(key);
    const rule = xgSort.getRule(key);
    return <SortHeaderIndicator ruleIndex={idx} dir={rule?.dir} />;
  };

  const renderPlayerSortIcon = (key: PlayerMetricSortKey) => {
    const idx = playerMetricSort.getRuleIndex(key);
    const rule = playerMetricSort.getRule(key);
    return <SortHeaderIndicator ruleIndex={idx} dir={rule?.dir} />;
  };

  const hubSortTip =
    "Click để sắp xếp · Giữ Shift+Click (hoặc bật Đa cột) để sắp xếp nhiều cột theo thứ tự 1, 2, 3...";

  // Pitch palette (dark & light aware, tonal surfaces only)
  const pitchBg = dark ? "#10241b" : "#dff2e6";
  const pitchStripe = dark ? "rgba(34, 211, 107, 0.045)" : "rgba(15, 157, 76, 0.065)";
  const pitchLine = dark ? "rgba(255, 255, 255, 0.22)" : "rgba(15, 76, 42, 0.28)";

  // Status badge computation
  const statusBadge = useMemo(() => {
    if (!connected) {
      return {
        label: "Chưa kết nối Bridge — Xem thử Dự phóng",
        cls: dark
          ? "bg-rose-500/18 text-rose-300"
          : "bg-rose-500/14 text-rose-700",
      };
    }
    if (resolved.mode === "live_active") {
      return {
        label: `Dữ liệu Trực tiếp FM27${bridgeVersion ? ` v${bridgeVersion}` : " v6.0"}`,
        cls: dark
          ? "bg-emerald-500/18 text-emerald-300"
          : "bg-emerald-500/14 text-emerald-700",
      };
    }
    if (
      resolved.mode === "live_preseason_projected" ||
      resolved.mode === "live_preseason_raw"
    ) {
      return {
        label: "Tiền mùa giải (0 trận) — Chẩn đoán từ Đội hình thật",
        cls: dark
          ? "bg-amber-500/18 text-amber-300"
          : "bg-amber-500/15 text-amber-700",
      };
    }
    return {
      label: `Chế độ Dự phóng${bridgeVersion ? ` (Bridge v${bridgeVersion})` : " v5.3"} — Từ Đội hình thật`,
      cls: dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/14 text-sky-700",
    };
  }, [connected, resolved.mode, bridgeVersion, dark]);

  // ==================== Scatter Plot Calculations ====================
  const scatterPlot = useMemo(() => {
    const outfield = data.playerAnalytics.filter(
      (p) => classifyPositionLine(p.position) !== "GK" && (p.xg > 0 || p.goals > 0 || p.shots > 0)
    );
    const maxVal = Math.max(
      4,
      ...outfield.map((p) => Math.max(p.xg, p.goals))
    );
    const axisMax = Math.ceil(maxVal * 1.15);
    return { points: outfield, axisMax };
  }, [data.playerAnalytics]);

  const effectiveCurrencySymbol = useMemo(() => {
    if (currencySymbol && currencySymbol.trim()) return currencySymbol;
    for (const p of squad) {
      if (typeof p.wage === "string" && p.wage.trim()) {
        return extractCurrencySymbol(p.wage);
      }
    }
    return "£";
  }, [currencySymbol, squad]);

  const customScatterPlayers = useMemo<Array<Record<string, unknown>>>(() => {
    const squadByRef = new Map<string, SquadPlayer>();
    const squadByUid = new Map<number, SquadPlayer>();
    for (const sq of squad) {
      if (sq.refKey) squadByRef.set(sq.refKey, sq);
      if (sq.uid > 0) squadByUid.set(sq.uid, sq);
    }

    const seenRefs = new Set<string>();
    const seenUids = new Set<number>();
    const merged: Array<Record<string, unknown>> = [];

    for (const p of data.playerAnalytics) {
      const sq =
        (p.refKey ? squadByRef.get(p.refKey) : undefined) ??
        (p.uid > 0 ? squadByUid.get(p.uid) : undefined);
      const refKey = p.refKey || sq?.refKey || (p.uid > 0 ? `person:${p.uid}` : "");
      if (refKey) seenRefs.add(refKey);
      if (p.uid > 0) seenUids.add(p.uid);

      const pos = p.position || sq?.position || "";
      const isGoalkeeper =
        sq?.isGoalkeeper ?? classifyPositionLine(pos) === "GK";
      const mins =
        p.minutes > 0 ? p.minutes : p.appearances > 0 ? p.appearances * 75 : 0;
      const tackles =
        mins > 0 ? Math.round((p.tacklesPer90 * mins) / 90) : 0;
      const interceptions =
        mins > 0 ? Math.round((p.interceptionsPer90 * mins) / 90) : 0;

      merged.push({
        refKey,
        uid: p.uid > 0 ? p.uid : sq?.uid,
        name: p.name || sq?.name || "",
        position: pos,
        isGoalkeeper,
        ca: p.ca > 0 ? p.ca : (sq?.ca ?? 0),
        pa: sq?.pa ?? 0,
        age: sq?.age,
        wage: sq?.wage,
        appearances: p.appearances,
        minutes: mins,
        goals: p.goals,
        xg: p.xg,
        assists: p.assists,
        xa: p.xa,
        shots: p.shots,
        keyPasses: p.keyPasses,
        tackles,
        interceptions,
        tacklesPer90: p.tacklesPer90,
        interceptionsPer90: p.interceptionsPer90,
        passPct: p.passCompletionPct,
        passCompletionPct: p.passCompletionPct,
        avgRating: p.avgRating,
      });
    }

    // Include remaining squad players (e.g., pre-season raw mode) so CA/PA/Age/Wage presets always work
    for (const sq of squad) {
      if (sq.refKey && seenRefs.has(sq.refKey)) continue;
      if (sq.uid > 0 && seenUids.has(sq.uid)) continue;
      merged.push({
        refKey: sq.refKey,
        uid: sq.uid,
        name: sq.name,
        position: sq.position || "",
        isGoalkeeper: sq.isGoalkeeper ?? classifyPositionLine(sq.position || "") === "GK",
        ca: sq.ca,
        pa: sq.pa,
        age: sq.age,
        wage: sq.wage,
      });
    }

    return merged;
  }, [data.playerAnalytics, squad]);

  return (
    <div className="space-y-4 pb-6 animate-enter">
      {/* ==================== Hero Header ==================== */}
      <div className="surface-hero rounded-2xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-semibold bg-accent-soft text-accent">
                <BarChart3 className="w-3.5 h-3.5" />
                Data Hub 2.0
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] font-semibold ${statusBadge.cls}`}
              >
                {!connected ? (
                  <WifiOff className="w-3.5 h-3.5" />
                ) : resolved.mode === "live_active" ? (
                  <Activity className="w-3.5 h-3.5" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                {statusBadge.label}
              </span>
              {data.gameDate && (
                <span className="px-2.5 py-1 rounded-full text-[11.5px] font-medium surface-elevated ink-secondary tabular-nums">
                  {data.gameDate}
                </span>
              )}
            </div>

            <h1 className="text-[15.5px] font-bold ink-primary tracking-tight flex flex-wrap items-center gap-2.5">
              <ClubCrest
                name={data.clubName || clubName || "FM27"}
                size="md"
                dark={dark}
                enabled={connected}
              />
              <span>{data.clubName || clubName || "Trung tâm Phân tích Dữ liệu"}</span>
              {data.competitionName ? (
                <span className="inline-flex items-center gap-1.5 text-[12px] font-medium ink-secondary">
                  <GameAvatar
                    name={data.competitionName}
                    kind="competition"
                    size="sm"
                    dark={dark}
                    enabled={connected}
                  />
                  <span>{data.competitionName}</span>
                </span>
              ) : null}
            </h1>
            <p className="text-[11.5px] sm:text-[12.5px] ink-secondary max-w-2xl">
              Phân tích chuyên sâu bảng xG Giải đấu, hiệu suất dứt điểm xG/xA từng cầu thủ, bản đồ cú sút nửa sân, vùng nhiệt 6×4 và mạng lưới chuyền bóng chiến thuật.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(resolved.mode === "live_preseason_projected" ||
              resolved.mode === "live_preseason_raw") && (
              <button
                type="button"
                onClick={() => setUseProjectionWhenPreSeason((v) => !v)}
                className="btn-tonal h-9 px-3 rounded-xl text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5 text-accent" />
                {useProjectionWhenPreSeason
                  ? "Xem dữ liệu gốc (0 trận)"
                  : "Bật mô phỏng Tiền mùa giải"}
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadDataHub(true)}
              disabled={loading || !connected}
              className="btn-primary h-9 px-3.5 rounded-xl text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <RefreshCw className="w-3.5 h-3.5" />
              )}
              Làm mới dữ liệu
            </button>
          </div>
        </div>

        {/* Honest advisory banner when in Pre-Season or v5.3 projection */}
        {resolved.mode !== "live_active" && (
          <div className="mt-4 surface-well rounded-xl px-3.5 py-2.5 flex items-start gap-2.5 text-[11.5px] ink-secondary">
            <Info className="w-4 h-4 text-accent shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              {resolved.mode === "v5_fallback" ? (
                <>
                  <span className="font-semibold ink-primary">
                    Chẩn đoán Dự phóng từ {squad.length} cầu thủ thật:
                  </span>{" "}
                  Endpoint Data Hub v6.0 chưa khả dụng hoặc chưa có dữ liệu trận đấu. Hệ thống tự động tính toán sức mạnh tấn công/phòng ngự, phân bổ vùng nhiệt và đội hình chuyền bóng từ chỉ số CA & vị trí thực tế của đội bóng bạn.
                  {fetchError ? ` (${fetchError})` : ""}
                </>
              ) : resolved.mode === "live_preseason_projected" ? (
                <>
                  <span className="font-semibold ink-primary">
                    Save đang ở Tiền mùa giải (0 trận đã đấu):
                  </span>{" "}
                  FM27 chưa phát sinh thống kê trận chính thức. Bạn đang xem bản mô phỏng chẩn đoán dựa trên đội hình thực tế của{" "}
                  <span className="font-semibold ink-primary">{data.clubName}</span> để chuẩn bị chiến thuật trước vòng 1.
                </>
              ) : (
                <>
                  <span className="font-semibold ink-primary">
                    Đang hiển thị dữ liệu trực tiếp thô (Tiền mùa giải — 0 trận):
                  </span>{" "}
                  Sau khi bạn thi đấu các trận chính thức đầu tiên, bấm{" "}
                  <span className="font-semibold ink-primary">Làm mới dữ liệu</span> để nạp số liệu xG trực tiếp từ FM27.
                </>
              )}
            </div>
          </div>
        )}

        {/* 5 Sub-Tab Pills */}
        <div className="mt-4 surface-well p-1.5 rounded-2xl flex flex-wrap gap-1.5">
          {SUB_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`flex-1 min-w-[140px] h-9 px-3.5 rounded-xl text-[11.5px] sm:text-[12.5px] font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? "bg-accent shadow-sm"
                    : "btn-ghost ink-secondary"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="hidden md:inline">{tab.label}</span>
                <span className="md:hidden">{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ==================== SUB-TAB 1: BẢNG xG GIẢI ĐẤU ==================== */}
      {subTab === "xg_table" && (
        <div className="space-y-4">
          {/* Top 3 KPI Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Luckiest Team */}
            <div className="surface-card h-full rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-semibold uppercase tracking-wider ink-muted">
                  Đội ăn may nhất
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                    dark
                      ? "bg-rose-500/18 text-rose-300"
                      : "bg-rose-500/14 text-rose-700"
                  }`}
                >
                  Vượt kỳ vọng xPts
                </span>
              </div>
              {overUnder.luckiest ? (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="text-[13.5px] font-bold ink-primary truncate">
                      {overUnder.luckiest.row.name}
                    </div>
                    <div
                      className={`text-[15px] font-extrabold tabular-nums ${
                        dark ? "text-rose-400" : "text-rose-600"
                      }`}
                    >
                      {fmtSigned(overUnder.luckiest.pointsDelta, 1)} đ
                    </div>
                  </div>
                  <div className="text-[11.5px] ink-secondary flex items-center justify-between tabular-nums">
                    <span>
                      Thực tế: <b className="ink-primary">{overUnder.luckiest.row.points}</b> đ (Hạng #{overUnder.luckiest.row.position})
                    </span>
                    <span>
                      xPts: <b className="ink-primary">{overUnder.luckiest.row.expectedPoints.toFixed(1)}</b> (#{overUnder.luckiest.row.expectedPosition})
                    </span>
                  </div>
                </>
              ) : (
                <div className="text-[11.5px] ink-muted py-2">Chưa có dữ liệu bảng xếp hạng</div>
              )}
            </div>

            {/* Unluckiest Team */}
            <div className="surface-card h-full rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-semibold uppercase tracking-wider ink-muted">
                  Đội đen đủi nhất
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                    dark
                      ? "bg-emerald-500/18 text-emerald-300"
                      : "bg-emerald-500/14 text-emerald-700"
                  }`}
                >
                  Đá hay hơn vị trí thật
                </span>
              </div>
              {overUnder.unluckiest ? (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="text-[13.5px] font-bold ink-primary truncate">
                      {overUnder.unluckiest.row.name}
                    </div>
                    <div
                      className={`text-[15px] font-extrabold tabular-nums ${
                        dark ? "text-emerald-400" : "text-emerald-600"
                      }`}
                    >
                      {fmtSigned(overUnder.unluckiest.pointsDelta, 1)} đ
                    </div>
                  </div>
                  <div className="text-[11.5px] ink-secondary flex items-center justify-between tabular-nums">
                    <span>
                      Thực tế: <b className="ink-primary">{overUnder.unluckiest.row.points}</b> đ (Hạng #{overUnder.unluckiest.row.position})
                    </span>
                    <span>
                      xPts: <b className="ink-primary">{overUnder.unluckiest.row.expectedPoints.toFixed(1)}</b> (#{overUnder.unluckiest.row.expectedPosition})
                    </span>
                  </div>
                </>
              ) : (
                <div className="text-[11.5px] ink-muted py-2">Chưa có dữ liệu bảng xếp hạng</div>
              )}
            </div>

            {/* Managed Club xG Performance */}
            <div className="surface-card h-full rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11.5px] font-semibold uppercase tracking-wider ink-muted">
                  Hiệu suất xG CLB
                </span>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-accent-soft text-accent">
                  {overUnder.managedClub
                    ? `Hạng #${overUnder.managedClub.row.position} · xG #${overUnder.managedClub.row.expectedPosition}`
                    : "CLB của bạn"}
                </span>
              </div>
              {overUnder.managedClub ? (
                <>
                  <div className="flex items-baseline justify-between gap-2">
                    <div className="text-[13.5px] font-bold ink-primary truncate">
                      {overUnder.managedClub.row.name}
                    </div>
                    <div className="text-[15px] font-extrabold text-accent tabular-nums">
                      xGD {fmtSigned(overUnder.managedClub.xgDiff, 2)}
                    </div>
                  </div>
                  <div className="text-[11.5px] ink-secondary flex items-center justify-between tabular-nums">
                    <span>
                      xG: <b className="ink-primary">{overUnder.managedClub.row.xgFor.toFixed(2)}</b> · xGA:{" "}
                      <b className="ink-primary">{overUnder.managedClub.row.xgAgainst.toFixed(2)}</b>
                    </span>
                    <span>
                      Điểm - xPts:{" "}
                      <b
                        className={
                          overUnder.managedClub.pointsDelta > 0.5
                            ? dark
                              ? "text-rose-400"
                              : "text-rose-600"
                            : overUnder.managedClub.pointsDelta < -0.5
                              ? dark
                                ? "text-emerald-400"
                                : "text-emerald-600"
                              : "ink-primary"
                        }
                      >
                        {fmtSigned(overUnder.managedClub.pointsDelta, 1)}
                      </b>
                    </span>
                  </div>
                </>
              ) : (
                <div className="text-[11.5px] ink-muted py-2">
                  CLB chưa có mặt trong bảng xG hiện tại
                </div>
              )}
            </div>
          </div>

          {/* Sortable xG League Table */}
          <div className="surface-card rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[12.5px] font-bold ink-primary">
                  Bảng Xếp Hạng Kỳ Vọng (xG League Table)
                </h2>
                <p className="text-[11.5px] ink-muted">
                  Chênh lệch dương màu đỏ = ghi điểm nhiều hơn xPts (ăn may); âm màu xanh = đá hay hơn vị trí thực tế (đen đủi).
                </p>
              </div>
              <span className="text-[11.5px] font-medium ink-muted tabular-nums">
                {sortedXgRows.length} đội bóng
              </span>
            </div>

            {sortedXgRows.length === 0 ? (
              <div className="px-5 py-12 text-center text-[12.5px] ink-muted">
                Chưa có bảng xếp hạng xG cho mùa giải hiện tại.
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 px-3 py-1.5 surface-well">
                  <div className="flex-1 min-w-0">
                    <MultiSortChainBar sort={xgSort} labels={xgSortLabels} />
                  </div>
                  <MultiSortToggleButton sort={xgSort} compact />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11.5px]">
                    <thead>
                      <tr className="surface-elevated ink-secondary text-[11px] uppercase tracking-wider">
                        <th className="py-2.5 px-3 font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => toggleXgSort("position", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              xgSort.getRuleIndex("position") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>Hạng thật</span>
                            {renderXgSortIcon("position")}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => toggleXgSort("expectedPosition", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              xgSort.getRuleIndex("expectedPosition") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>Hạng xG</span>
                            {renderXgSortIcon("expectedPosition")}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => toggleXgSort("name", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              xgSort.getRuleIndex("name") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>Câu lạc bộ</span>
                            {renderXgSortIcon("name")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5 text-center font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => toggleXgSort("played", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              xgSort.getRuleIndex("played") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>Trận</span>
                            {renderXgSortIcon("played")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5 text-center font-semibold">T-H-B</th>
                        <th className="py-2.5 px-2.5 text-center font-semibold">BT / BB</th>
                        <th className="py-2.5 px-2.5 text-right font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => toggleXgSort("xgFor", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              xgSort.getRuleIndex("xgFor") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>xG</span>
                            {renderXgSortIcon("xgFor")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5 text-right font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => toggleXgSort("xgAgainst", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              xgSort.getRuleIndex("xgAgainst") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>xGA</span>
                            {renderXgSortIcon("xgAgainst")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5 text-right font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => toggleXgSort("xgDiff", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              xgSort.getRuleIndex("xgDiff") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>xGD</span>
                            {renderXgSortIcon("xgDiff")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5 text-right font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => toggleXgSort("points", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              xgSort.getRuleIndex("points") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>Điểm</span>
                            {renderXgSortIcon("points")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5 text-right font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => toggleXgSort("expectedPoints", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              xgSort.getRuleIndex("expectedPoints") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>xPts</span>
                            {renderXgSortIcon("expectedPoints")}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => toggleXgSort("pointsDelta", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              xgSort.getRuleIndex("pointsDelta") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>Chênh lệch (+/-)</span>
                            {renderXgSortIcon("pointsDelta")}
                          </button>
                        </th>
                      </tr>
                    </thead>
                  <tbody>
                    {sortedXgRows.map((row: XgLeagueRow) => {
                      const xgd = row.xgFor - row.xgAgainst;
                      const ptsDelta = row.points - row.expectedPoints;
                      const posShift = row.position - row.expectedPosition; // >0 means deserves higher (unlucky/better play)
                      const isUnderperforming = ptsDelta <= -0.8;
                      const isOverperforming = ptsDelta >= 0.8;
                      const clickable = Boolean(row.refKey);

                      return (
                        <tr
                          key={`${row.name}_${row.uid}_${row.position}`}
                          onClick={() => {
                            if (clickable) onOpenEntity(row.refKey, row.name, "club");
                          }}
                          className={`row-zebra row-interactive tabular-nums ${
                            row.isManagedClub ? "bg-accent-soft" : ""
                          } ${clickable ? "cursor-pointer" : ""}`}
                        >
                          <td className="py-2.5 px-3 font-bold ink-primary">
                            #{row.position}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="inline-flex items-center gap-1 font-semibold ink-secondary">
                              #{row.expectedPosition}
                              {posShift >= 2 && (
                                <TrendingUp className="w-3.5 h-3.5 text-emerald-500" />
                              )}
                              {posShift <= -2 && (
                                <TrendingDown className="w-3.5 h-3.5 text-rose-500" />
                              )}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2.5">
                              {renderAvatar && (row.uid > 0 || row.isManagedClub) ? (
                                <div className="w-6 h-6 rounded-full overflow-hidden shrink-0">
                                  {renderAvatar(row.uid, row.name, "club")}
                                </div>
                              ) : null}
                              <span
                                className={`font-semibold truncate max-w-[180px] ${
                                  row.isManagedClub ? "text-accent font-bold" : "ink-primary"
                                }`}
                              >
                                {row.name}
                              </span>
                              {row.isManagedClub && (
                                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-accent">
                                  CLB bạn
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 text-center ink-secondary">
                            {row.played}
                          </td>
                          <td className="py-2.5 px-2.5 text-center ink-muted">
                            {row.won}-{row.drawn}-{row.lost}
                          </td>
                          <td className="py-2.5 px-2.5 text-center ink-secondary">
                            {row.goalsFor} / {row.goalsAgainst}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-semibold ink-primary">
                            {row.xgFor.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-2.5 text-right ink-secondary">
                            {row.xgAgainst.toFixed(2)}
                          </td>
                          <td
                            className={`py-2.5 px-2.5 text-right font-bold ${
                              xgd > 0.5
                                ? dark
                                  ? "text-emerald-400"
                                  : "text-emerald-600"
                                : xgd < -0.5
                                  ? dark
                                    ? "text-rose-400"
                                    : "text-rose-600"
                                  : "ink-secondary"
                            }`}
                          >
                            {fmtSigned(xgd, 2)}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-extrabold ink-primary">
                            {row.points}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-semibold ink-secondary">
                            {row.expectedPoints.toFixed(1)}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                isUnderperforming
                                  ? dark
                                    ? "bg-emerald-500/18 text-emerald-300"
                                    : "bg-emerald-500/14 text-emerald-700"
                                  : isOverperforming
                                    ? dark
                                      ? "bg-rose-500/18 text-rose-300"
                                      : "bg-rose-500/14 text-rose-700"
                                    : "surface-elevated ink-secondary"
                              }`}
                            >
                              {fmtSigned(ptsDelta, 1)}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ==================== SUB-TAB 2: HIỆU SUẤT CẦU THỦ (xG / xA) ==================== */}
      {subTab === "player_metrics" && (
        <div className="space-y-4">
          {/* Summary Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="surface-card h-full rounded-2xl p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                Tổng Bàn thắng / xG
              </div>
              <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
                <span className="text-[17px] font-extrabold ink-primary">
                  {playerFinishing.totalGoals}
                </span>
                <span className="text-[11.5px] ink-secondary">
                  vs {playerFinishing.totalXg.toFixed(2)} xG
                </span>
              </div>
              <div
                className={`mt-1 text-[11.5px] font-semibold tabular-nums ${
                  playerFinishing.totalGoals - playerFinishing.totalXg >= 0
                    ? dark
                      ? "text-emerald-400"
                      : "text-emerald-600"
                    : dark
                      ? "text-rose-400"
                      : "text-rose-600"
                }`}
              >
                Hiệu quả: {fmtSigned(playerFinishing.totalGoals - playerFinishing.totalXg, 2)}
              </div>
            </div>

            <div className="surface-card h-full rounded-2xl p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                Dứt điểm sắc bén nhất
              </div>
              {playerFinishing.mostClinical ? (
                <>
                  <div className="mt-1.5 text-[12.5px] font-bold ink-primary truncate">
                    {playerFinishing.mostClinical.player.name}
                  </div>
                  <div
                    className={`mt-1 text-[11.5px] font-bold tabular-nums ${
                      dark ? "text-emerald-400" : "text-emerald-600"
                    }`}
                  >
                    {fmtSigned(playerFinishing.mostClinical.finishingDelta, 2)} (G:{" "}
                    {playerFinishing.mostClinical.player.goals} / xG:{" "}
                    {playerFinishing.mostClinical.player.xg.toFixed(2)})
                  </div>
                </>
              ) : (
                <div className="mt-2 text-[11.5px] ink-muted">—</div>
              )}
            </div>

            <div className="surface-card h-full rounded-2xl p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                Bỏ lỡ nhiều nhất
              </div>
              {playerFinishing.mostWasteful ? (
                <>
                  <div className="mt-1.5 text-[12.5px] font-bold ink-primary truncate">
                    {playerFinishing.mostWasteful.player.name}
                  </div>
                  <div
                    className={`mt-1 text-[11.5px] font-bold tabular-nums ${
                      dark ? "text-rose-400" : "text-rose-600"
                    }`}
                  >
                    {fmtSigned(playerFinishing.mostWasteful.finishingDelta, 2)} (G:{" "}
                    {playerFinishing.mostWasteful.player.goals} / xG:{" "}
                    {playerFinishing.mostWasteful.player.xg.toFixed(2)})
                  </div>
                </>
              ) : (
                <div className="mt-2 text-[11.5px] ink-muted">—</div>
              )}
            </div>

            <div className="surface-card h-full rounded-2xl p-4">
              <div className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                Nhạc trưởng kiến tạo (xA)
              </div>
              {playerFinishing.topCreator ? (
                <>
                  <div className="mt-1.5 text-[12.5px] font-bold ink-primary truncate">
                    {playerFinishing.topCreator.player.name}
                  </div>
                  <div
                    className={`mt-1 text-[11.5px] font-bold tabular-nums ${
                      dark ? "text-sky-400" : "text-sky-600"
                    }`}
                  >
                    {playerFinishing.topCreator.player.xa.toFixed(2)} xA ·{" "}
                    {playerFinishing.topCreator.player.assists} KT ·{" "}
                    {playerFinishing.topCreator.player.keyPasses} KP
                  </div>
                </>
              ) : (
                <div className="mt-2 text-[11.5px] ink-muted">—</div>
              )}
            </div>
          </div>

          {/* Interactive RAM Performance Intervention Bar */}
          {connected && (
            <div className="surface-card rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold uppercase tracking-wider ink-muted mr-1">
                  Can thiệp hiệu suất:
                </span>
                <button
                  type="button"
                  disabled={Boolean(boostBusy)}
                  onClick={() => void handleDataHubRamBoost("underperformers")}
                  className="btn-primary h-7.5 px-3 rounded-lg text-[11px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  {boostBusy === "underperformers" ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Sparkles className="w-3 h-3" />
                  )}
                  <span>Buff nhóm dứt điểm kém xG (Fin/Comp ≥16 + Morale)</span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(boostBusy) || squad.length === 0}
                  onClick={() => void handleDataHubRamBoost("all_sharp_morale")}
                  className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                >
                  {boostBusy === "all_sharp_morale" ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Flame className="w-3 h-3 text-emerald-400" />
                  )}
                  <span>Max Độ sắc bén &amp; Tinh thần cả đội</span>
                </button>
              </div>
              {boostMsg && (
                <span className="text-[11px] font-semibold text-accent">
                  {boostMsg}
                </span>
              )}
            </div>
          )}

          {/* Interactive SVG Scatter Plot (xG vs Goals) */}
          <div className="surface-card rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div>
                <h2 className="text-[12.5px] font-bold ink-primary">
                  Biểu đồ Phân tán: Bàn thắng Kỳ vọng (xG) vs Bàn thắng Thực tế
                </h2>
                <p className="text-[11.5px] ink-muted">
                  Di chuột vào từng chấm để xem chi tiết, nhấp để mở hồ sơ cầu thủ. Phía trên đường chéo = dứt điểm vượt kỳ vọng.
                </p>
              </div>
              <div className="flex items-center gap-3 text-[11px] ink-secondary">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" />
                  Sắc bén (G &gt; xG)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                  Đúng kỳ vọng
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-400 inline-block" />
                  Bỏ lỡ (G &lt; xG)
                </span>
              </div>
            </div>

            {scatterPlot.points.length === 0 ? (
              <div className="py-12 text-center text-[11.5px] ink-muted">
                Chưa có cầu thủ nào ghi nhận xG hoặc bàn thắng.
              </div>
            ) : (
              <div className="relative surface-well rounded-2xl p-3">
                {hoveredScatterPlayer && (
                  <div className="surface-modal rounded-xl px-3 py-2 text-[11.5px] absolute top-4 right-4 z-10 pointer-events-none space-y-0.5 min-w-[180px]">
                    <div className="font-bold ink-primary flex items-center justify-between gap-2">
                      <span>{hoveredScatterPlayer.name}</span>
                      <span className="text-[10px] ink-muted">
                        {hoveredScatterPlayer.position}
                      </span>
                    </div>
                    <div className="ink-secondary tabular-nums flex justify-between">
                      <span>Bàn thắng / xG:</span>
                      <b className="ink-primary">
                        {hoveredScatterPlayer.goals} / {hoveredScatterPlayer.xg.toFixed(2)}
                      </b>
                    </div>
                    <div className="ink-secondary tabular-nums flex justify-between">
                      <span>Độ hiệu quả:</span>
                      <b
                        className={
                          hoveredScatterPlayer.goals - hoveredScatterPlayer.xg >= 0
                            ? dark
                              ? "text-emerald-400"
                              : "text-emerald-600"
                            : dark
                              ? "text-rose-400"
                              : "text-rose-600"
                        }
                      >
                        {fmtSigned(
                          hoveredScatterPlayer.goals - hoveredScatterPlayer.xg,
                          2
                        )}
                      </b>
                    </div>
                    <div className="ink-secondary tabular-nums flex justify-between">
                      <span>Kiến tạo / xA:</span>
                      <b className="ink-primary">
                        {hoveredScatterPlayer.assists} / {hoveredScatterPlayer.xa.toFixed(2)}
                      </b>
                    </div>
                  </div>
                )}

                <svg
                  viewBox="0 0 680 280"
                  className="w-full h-[250px] sm:h-[280px] select-none"
                  role="img"
                  aria-label="Biểu đồ phân tán xG và bàn thắng"
                >
                  {(() => {
                    const padL = 52;
                    const padR = 24;
                    const padT = 18;
                    const padB = 38;
                    const plotW = 680 - padL - padR;
                    const plotH = 280 - padT - padB;
                    const maxV = scatterPlot.axisMax;
                    const toX = (v: number) => padL + (v / maxV) * plotW;
                    const toY = (v: number) => padT + plotH - (v / maxV) * plotH;
                    const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) =>
                      Math.round(t * maxV * 10) / 10
                    );
                    const gridStroke = dark
                      ? "rgba(255,255,255,0.08)"
                      : "rgba(15,23,42,0.08)";
                    const labelFill = dark ? "#959eb3" : "#5a6378";

                    return (
                      <>
                        {/* Upper-left clinical tint triangle */}
                        <polygon
                          points={`${padL},${padT} ${padL + plotW},${padT} ${padL},${padT + plotH}`}
                          fill="rgba(34, 211, 107, 0.05)"
                        />
                        {/* Lower-right wasteful tint triangle */}
                        <polygon
                          points={`${padL + plotW},${padT} ${padL + plotW},${padT + plotH} ${padL},${padT + plotH}`}
                          fill="rgba(244, 63, 94, 0.045)"
                        />

                        {/* Grid lines */}
                        {ticks.map((tk, i) => (
                          <g key={`tick_${i}`}>
                            <line
                              x1={padL}
                              y1={toY(tk)}
                              x2={padL + plotW}
                              y2={toY(tk)}
                              stroke={gridStroke}
                              strokeWidth={1}
                            />
                            <line
                              x1={toX(tk)}
                              y1={padT}
                              x2={toX(tk)}
                              y2={padT + plotH}
                              stroke={gridStroke}
                              strokeWidth={1}
                            />
                            <text
                              x={padL - 8}
                              y={toY(tk) + 3.5}
                              textAnchor="end"
                              fill={labelFill}
                              fontSize={10}
                            >
                              {tk}
                            </text>
                            <text
                              x={toX(tk)}
                              y={padT + plotH + 16}
                              textAnchor="middle"
                              fill={labelFill}
                              fontSize={10}
                            >
                              {tk}
                            </text>
                          </g>
                        ))}

                        {/* Reference diagonal y = x */}
                        <line
                          x1={toX(0)}
                          y1={toY(0)}
                          x2={toX(maxV)}
                          y2={toY(maxV)}
                          stroke={dark ? "rgba(255,255,255,0.3)" : "rgba(15,23,42,0.28)"}
                          strokeDasharray="5 5"
                          strokeWidth={1.5}
                        />
                        <text
                          x={padL + 10}
                          y={padT + 14}
                          fill={dark ? "#6ee7b7" : "#059669"}
                          fontSize={10}
                          fontWeight={600}
                        >
                          Sắc bén vượt xG
                        </text>
                        <text
                          x={padL + plotW - 10}
                          y={padT + plotH - 8}
                          textAnchor="end"
                          fill={dark ? "#fda4af" : "#e11d48"}
                          fontSize={10}
                          fontWeight={600}
                        >
                          Bỏ lỡ dưới xG
                        </text>

                        {/* Axis titles */}
                        <text
                          x={padL + plotW / 2}
                          y={274}
                          textAnchor="middle"
                          fill={labelFill}
                          fontSize={11}
                          fontWeight={600}
                        >
                          Bàn thắng kỳ vọng (xG)
                        </text>
                        <text
                          x={14}
                          y={padT + plotH / 2}
                          textAnchor="middle"
                          fill={labelFill}
                          fontSize={11}
                          fontWeight={600}
                          transform={`rotate(-90 14 ${padT + plotH / 2})`}
                        >
                          Bàn thắng
                        </text>

                        {/* Clickable player dots */}
                        {scatterPlot.points.map((p) => {
                          const cx = toX(p.xg);
                          const cy = toY(p.goals);
                          const delta = p.goals - p.xg;
                          const fill =
                            delta >= 0.4
                              ? "#22d36b"
                              : delta <= -0.4
                                ? "#fb7185"
                                : "#f59e0b";
                          const radius = Math.max(
                            5.5,
                            Math.min(12, 4.5 + Math.sqrt(Math.max(1, p.shots)) * 1.15)
                          );
                          const isHovered = hoveredScatterPlayer?.refKey === p.refKey && hoveredScatterPlayer?.name === p.name;

                          return (
                            <g
                              key={`${p.refKey}_${p.uid}_${p.name}`}
                              className="cursor-pointer"
                              onMouseEnter={() => setHoveredScatterPlayer(p)}
                              onMouseLeave={() => setHoveredScatterPlayer(null)}
                              onClick={() => {
                                if (p.refKey) onOpenEntity(p.refKey, p.name, "person");
                              }}
                            >
                              {isHovered && (
                                <circle
                                  cx={cx}
                                  cy={cy}
                                  r={radius + 5}
                                  fill={fill}
                                  fillOpacity={0.25}
                                />
                              )}
                              <circle
                                cx={cx}
                                cy={cy}
                                r={radius}
                                fill={fill}
                                fillOpacity={isHovered ? 0.98 : 0.82}
                              />
                              {(isHovered || p.goals >= maxV * 0.35 || p.xg >= maxV * 0.38) && (
                                <text
                                  x={cx}
                                  y={cy - radius - 5}
                                  textAnchor="middle"
                                  fill={dark ? "#f2f4f8" : "#141720"}
                                  fontSize={10}
                                  fontWeight={600}
                                >
                                  {shortSurname(p.name)}
                                </text>
                              )}
                            </g>
                          );
                        })}
                      </>
                    );
                  })()}
                </svg>
              </div>
            )}
          </div>

          {/* Filter Bar + Sortable Player Table */}
          <div className="surface-card rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ["ALL", "Tất cả"],
                    ["ATT", "Tấn công"],
                    ["MID", "Tiền vệ"],
                    ["DEF", "Hậu vệ"],
                    ["GK", "Thủ môn"],
                  ] as Array<[LineFilterMode, string]>
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setLineFilter(val)}
                    className={`h-8 px-3 rounded-xl text-[11.5px] font-semibold inline-flex items-center cursor-pointer transition-colors whitespace-nowrap ${
                      lineFilter === val ? "bg-accent" : "btn-tonal"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="surface-well rounded-xl h-8 px-3 flex items-center gap-2 sm:w-64">
                <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                <input
                  type="text"
                  value={playerSearch}
                  onChange={(e) => setPlayerSearch(e.target.value)}
                  placeholder="Tìm cầu thủ hoặc vị trí..."
                  className="bg-transparent w-full text-[11.5px] ink-primary placeholder:text-[var(--ink-muted)] placeholder:opacity-65"
                />
                {playerSearch && (
                  <button
                    type="button"
                    onClick={() => setPlayerSearch("")}
                    className="ink-muted hover:ink-primary cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {filteredSortedPlayers.length === 0 ? (
              <div className="px-5 py-10 text-center text-[11.5px] ink-muted">
                Không tìm thấy cầu thủ phù hợp bộ lọc.
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-2 px-3 py-1.5 surface-well">
                  <div className="flex-1 min-w-0">
                    <MultiSortChainBar sort={playerMetricSort} labels={playerSortLabels} />
                  </div>
                  <MultiSortToggleButton sort={playerMetricSort} compact />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11.5px]">
                    <thead>
                      <tr className="surface-elevated ink-secondary text-[11px] uppercase tracking-wider">
                        <th className="py-2.5 px-3 font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => togglePlayerSort("name", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              playerMetricSort.getRuleIndex("name") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>Cầu thủ</span>
                            {renderPlayerSortIcon("name")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5 text-center font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => togglePlayerSort("appearances", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              playerMetricSort.getRuleIndex("appearances") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>Trận (Phút)</span>
                            {renderPlayerSortIcon("appearances")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5 text-right font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => togglePlayerSort("goals", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              playerMetricSort.getRuleIndex("goals") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>Bàn</span>
                            {renderPlayerSortIcon("goals")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5 text-right font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => togglePlayerSort("xg", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              playerMetricSort.getRuleIndex("xg") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>xG</span>
                            {renderPlayerSortIcon("xg")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5 text-right font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => togglePlayerSort("finishingDelta", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              playerMetricSort.getRuleIndex("finishingDelta") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>G - xG</span>
                            {renderPlayerSortIcon("finishingDelta")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5 text-right font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => togglePlayerSort("assists", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              playerMetricSort.getRuleIndex("assists") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>KT / xA</span>
                            {renderPlayerSortIcon("assists")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5 text-right font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => togglePlayerSort("shots", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              playerMetricSort.getRuleIndex("shots") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>Sút (Trúng)</span>
                            {renderPlayerSortIcon("shots")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5 text-right font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => togglePlayerSort("keyPasses", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              playerMetricSort.getRuleIndex("keyPasses") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>KP</span>
                            {renderPlayerSortIcon("keyPasses")}
                          </button>
                        </th>
                        <th className="py-2.5 px-2.5 text-right font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => togglePlayerSort("passCompletionPct", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              playerMetricSort.getRuleIndex("passCompletionPct") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>Chuyền %</span>
                            {renderPlayerSortIcon("passCompletionPct")}
                          </button>
                        </th>
                        <th className="py-2.5 px-3 text-right font-semibold">
                          <button
                            type="button"
                            title={hubSortTip}
                            onClick={(e) => togglePlayerSort("avgRating", e)}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              playerMetricSort.getRuleIndex("avgRating") >= 0
                                ? "text-accent"
                                : "hover:ink-primary"
                            }`}
                          >
                            <span>Đánh giá TB</span>
                            {renderPlayerSortIcon("avgRating")}
                          </button>
                        </th>
                      </tr>
                    </thead>
                  <tbody>
                    {filteredSortedPlayers.map((p) => {
                      const delta = p.goals - p.xg;
                      const line = classifyPositionLine(p.position);
                      return (
                        <tr
                          key={`${p.refKey}_${p.uid}_${p.name}`}
                          onClick={() => {
                            if (p.refKey) onOpenEntity(p.refKey, p.name, "person");
                          }}
                          className="row-zebra row-interactive cursor-pointer tabular-nums"
                        >
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2.5">
                              {renderAvatar ? (
                                <div className="w-7 h-7 rounded-full overflow-hidden shrink-0">
                                  {renderAvatar(p.uid, p.name, "person")}
                                </div>
                              ) : null}
                              <div className="min-w-0">
                                <div className="font-semibold ink-primary truncate max-w-[170px]">
                                  {p.name}
                                </div>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${linePillClass(line, dark)}`}
                                  >
                                    {p.position || line}
                                  </span>
                                  {p.ca > 0 && (
                                    <span className="text-[10px] ink-muted">
                                      CA {p.ca}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-2.5 text-center ink-secondary">
                            {p.appearances}{" "}
                            <span className="ink-muted">({p.minutes}&apos;)</span>
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-bold ink-primary">
                            {p.goals}
                          </td>
                          <td className="py-2.5 px-2.5 text-right ink-secondary">
                            {p.xg.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-2.5 text-right">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold ${
                                delta >= 0.35
                                  ? dark
                                    ? "bg-emerald-500/18 text-emerald-300"
                                    : "bg-emerald-500/14 text-emerald-700"
                                  : delta <= -0.35
                                    ? dark
                                      ? "bg-rose-500/18 text-rose-300"
                                      : "bg-rose-500/14 text-rose-700"
                                    : "surface-elevated ink-secondary"
                              }`}
                            >
                              {fmtSigned(delta, 2)}
                            </span>
                          </td>
                          <td className="py-2.5 px-2.5 text-right ink-secondary">
                            <b className="ink-primary">{p.assists}</b> / {p.xa.toFixed(2)}
                          </td>
                          <td className="py-2.5 px-2.5 text-right ink-secondary">
                            {p.shots}{" "}
                            <span className="ink-muted">({p.shotsOnTarget})</span>
                          </td>
                          <td className="py-2.5 px-2.5 text-right ink-secondary">
                            {p.keyPasses}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-semibold ink-primary">
                            {p.passCompletionPct > 0
                              ? `${p.passCompletionPct.toFixed(1)}%`
                              : "—"}
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-lg text-[11.5px] font-extrabold ${
                                p.avgRating >= 7.2
                                  ? dark
                                    ? "bg-emerald-500/18 text-emerald-300"
                                    : "bg-emerald-500/14 text-emerald-700"
                                  : p.avgRating >= 6.8
                                    ? dark
                                      ? "bg-sky-500/18 text-sky-300"
                                      : "bg-sky-500/14 text-sky-700"
                                    : p.avgRating > 0
                                      ? "surface-elevated ink-secondary"
                                      : "ink-muted"
                              }`}
                            >
                              {p.avgRating > 0 ? p.avgRating.toFixed(2) : "—"}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ==================== SUB-TAB 3: SHOT MAP & HEAT MAP ==================== */}
      {subTab === "shot_heat" && (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          {/* LEFT: Half-Pitch Shot Map */}
          <div className="surface-card rounded-2xl p-5 flex flex-col justify-between space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-[12.5px] font-bold ink-primary flex items-center gap-2">
                  <Target className="w-4 h-4 text-accent" />
                  Bản đồ Cú sút (Shot Map)
                </h2>
                <p className="text-[11.5px] ink-muted mt-0.5">
                  Kích thước chấm tỷ lệ theo xG · Di chuột để xem cầu thủ & phút dứt điểm.
                </p>
              </div>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ["all", "Tất cả"],
                    ["for", "Đội nhà"],
                    ["against", "Đối thủ"],
                    ["goals", "Bàn thắng"],
                  ] as Array<[ShotFilterMode, string]>
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setShotFilter(val)}
                    className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center cursor-pointer whitespace-nowrap ${
                      shotFilter === val ? "bg-accent" : "btn-tonal"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative rounded-2xl overflow-hidden surface-well p-2">
              {hoveredShot && (
                <div className="surface-modal rounded-xl px-3 py-2 text-[11.5px] absolute bottom-4 left-4 z-10 pointer-events-none space-y-0.5 min-w-[185px]">
                  <div className="font-bold ink-primary flex items-center justify-between gap-3">
                    <span>{hoveredShot.shot.playerName || "Cầu thủ"}</span>
                    <span className="text-[11px] ink-muted tabular-nums">
                      {hoveredShot.shot.minute}&apos;
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3 tabular-nums">
                    <span className="ink-secondary">Chỉ số xG:</span>
                    <span className="font-extrabold text-accent">
                      {hoveredShot.shot.xg.toFixed(2)} xG
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <span className="ink-secondary">Kết quả:</span>
                    <span
                      className={`font-semibold ${
                        dark
                          ? OUTCOME_META[hoveredShot.shot.outcome].textClassDark
                          : OUTCOME_META[hoveredShot.shot.outcome].textClassLight
                      }`}
                    >
                      {OUTCOME_META[hoveredShot.shot.outcome].label}
                    </span>
                  </div>
                </div>
              )}

              <svg
                viewBox="0 0 420 310"
                className="w-full h-[290px] sm:h-[315px] select-none rounded-xl"
                role="img"
                aria-label="Bản đồ cú sút nửa sân"
              >
                {/* Grass background */}
                <rect x="0" y="0" width="420" height="310" rx="12" fill={pitchBg} />
                {/* Mowing stripes */}
                {[0, 1, 2, 3, 4].map((i) => (
                  <rect
                    key={`stripe_${i}`}
                    x={i * 84}
                    y={0}
                    width={42}
                    height={310}
                    fill={pitchStripe}
                  />
                ))}

                {/* Outer pitch boundary (top = goal line y=20, bottom = midfield line y=296) */}
                <rect
                  x="20"
                  y="20"
                  width="380"
                  height="276"
                  fill="none"
                  stroke={pitchLine}
                  strokeWidth="1.6"
                />
                {/* Goal frame at top center */}
                <rect
                  x="182"
                  y="11"
                  width="56"
                  height="9"
                  fill="none"
                  stroke={pitchLine}
                  strokeWidth="2"
                />
                {/* 6-yard box */}
                <rect
                  x="150"
                  y="20"
                  width="120"
                  height="38"
                  fill="none"
                  stroke={pitchLine}
                  strokeWidth="1.4"
                />
                {/* 18-yard penalty area */}
                <rect
                  x="96"
                  y="20"
                  width="228"
                  height="112"
                  fill="none"
                  stroke={pitchLine}
                  strokeWidth="1.6"
                />
                {/* Penalty spot */}
                <circle cx="210" cy="96" r="2.6" fill={pitchLine} />
                {/* Penalty D-arc */}
                <path
                  d="M 164 132 A 54 54 0 0 0 256 132"
                  fill="none"
                  stroke={pitchLine}
                  strokeWidth="1.4"
                />
                {/* Center circle half-arc at bottom */}
                <path
                  d="M 156 296 A 54 54 0 0 1 264 296"
                  fill="none"
                  stroke={pitchLine}
                  strokeWidth="1.4"
                />

                {/* Shot points: x in [0..100] -> [20..400], y in [50..100] -> [296..20] */}
                {filteredShots.map((shot, idx) => {
                  const clampedX = Math.max(4, Math.min(96, shot.x));
                  const clampedY = Math.max(52, Math.min(99, shot.y));
                  const cx = 20 + (clampedX / 100) * 380;
                  const cy = 20 + ((100 - clampedY) / 50) * 276;
                  const r = 4.2 + Math.sqrt(Math.max(0.02, shot.xg)) * 12.5;
                  const color = OUTCOME_META[shot.outcome].fill;
                  const isHovered = hoveredShot?.idx === idx;

                  return (
                    <g
                      key={`shot_${idx}_${shot.minute}`}
                      className="cursor-pointer"
                      onMouseEnter={() => setHoveredShot({ shot, idx })}
                      onMouseLeave={() => setHoveredShot(null)}
                    >
                      {(shot.outcome === "goal" || isHovered) && (
                        <circle
                          cx={cx}
                          cy={cy}
                          r={r + (isHovered ? 5 : 3.5)}
                          fill={color}
                          fillOpacity={isHovered ? 0.34 : 0.22}
                        />
                      )}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={r}
                        fill={color}
                        fillOpacity={shot.isFor ? 0.88 : 0.45}
                        stroke={shot.isFor ? "#ffffff" : color}
                        strokeWidth={shot.outcome === "goal" || isHovered ? 1.8 : 0.9}
                        strokeOpacity={shot.isFor ? 0.8 : 0.9}
                      />
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Shot Map Legend + Metrics Footer */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] ink-secondary">
                <div className="flex flex-wrap items-center gap-3">
                  {(["goal", "saved", "blocked", "missed"] as ShotMapOutcome[]).map(
                    (out) => (
                      <span key={out} className="inline-flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 rounded-full inline-block"
                          style={{ backgroundColor: OUTCOME_META[out].fill }}
                        />
                        {OUTCOME_META[out].label}
                      </span>
                    )
                  )}
                </div>
                {isProjectedVisuals && (
                  <span className="text-[10px] ink-muted">Mô phỏng vị trí</span>
                )}
              </div>

              <div className="grid grid-cols-4 gap-2 text-center tabular-nums">
                <div className="surface-elevated rounded-xl py-2 px-2">
                  <div className="text-[10px] ink-muted uppercase">Cú sút</div>
                  <div className="text-[12.5px] font-extrabold ink-primary">
                    {shotSummary.total}
                  </div>
                </div>
                <div className="surface-elevated rounded-xl py-2 px-2">
                  <div className="text-[10px] ink-muted uppercase">Tổng xG</div>
                  <div className="text-[12.5px] font-extrabold text-accent">
                    {shotSummary.totalXg.toFixed(2)}
                  </div>
                </div>
                <div className="surface-elevated rounded-xl py-2 px-2">
                  <div className="text-[10px] ink-muted uppercase">xG / Sút</div>
                  <div className="text-[12.5px] font-extrabold ink-primary">
                    {shotSummary.xgPerShot.toFixed(2)}
                  </div>
                </div>
                <div className="surface-elevated rounded-xl py-2 px-2">
                  <div className="text-[10px] ink-muted uppercase">Bàn thắng</div>
                  <div className="text-[12.5px] font-extrabold ink-primary">
                    {shotSummary.goals}{" "}
                    <span className="text-[10px] font-medium ink-muted">
                      ({shotSummary.convPct.toFixed(0)}%)
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT: Full-Pitch 6x4 Action Zone Heat Map */}
          <div className="surface-card rounded-2xl p-5 flex flex-col justify-between space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-[12.5px] font-bold ink-primary flex items-center gap-2">
                  <Flame className="w-4 h-4 text-accent" />
                  Bản đồ Vùng nhiệt 6×4 (Action Zones)
                </h2>
                <p className="text-[11.5px] ink-muted mt-0.5">
                  Mật độ kiểm soát bóng theo 3 khu vực sân & 4 hành lang (Hướng tấn công sang phải →).
                </p>
              </div>
              {hoveredHeatCell && (
                <span className="px-2.5 py-1 rounded-xl text-[11px] font-bold bg-accent-soft text-accent tabular-nums">
                  Cường độ: {hoveredHeatCell.val}%
                </span>
              )}
            </div>

            <div className="rounded-2xl overflow-hidden surface-well p-2">
              <svg
                viewBox="0 0 460 295"
                className="w-full h-[275px] sm:h-[315px] select-none rounded-xl"
                role="img"
                aria-label="Bản đồ vùng nhiệt 6x4 toàn sân"
              >
                <rect x="0" y="0" width="460" height="295" rx="12" fill={pitchBg} />

                {/* 6x4 heat cells inside [20..440] x [24..264] */}
                {data.heatZones.length === 6 &&
                  data.heatZones.map((col, cIdx) => {
                    const cellW = 420 / 6;
                    const cellH = 240 / 4;
                    return col.slice(0, 4).map((val, rIdx) => {
                      const x = 20 + cIdx * cellW;
                      const y = 24 + rIdx * cellH;
                      const isHover =
                        hoveredHeatCell?.col === cIdx &&
                        hoveredHeatCell?.row === rIdx;

                      return (
                        <g
                          key={`hz_${cIdx}_${rIdx}`}
                          className="cursor-pointer"
                          onMouseEnter={() =>
                            setHoveredHeatCell({ col: cIdx, row: rIdx, val })
                          }
                          onMouseLeave={() => setHoveredHeatCell(null)}
                        >
                          <rect
                            x={x + 1.5}
                            y={y + 1.5}
                            width={cellW - 3}
                            height={cellH - 3}
                            rx="6"
                            fill={heatCellColor(val, dark)}
                            opacity={isHover ? 1 : 0.9}
                          />
                          <text
                            x={x + cellW / 2}
                            y={y + cellH / 2 + 4}
                            textAnchor="middle"
                            fill={dark ? "#f8fafc" : "#0f172a"}
                            fontSize={12}
                            fontWeight={700}
                            opacity={isHover ? 1 : 0.85}
                          >
                            {Math.round(val)}
                          </text>
                        </g>
                      );
                    });
                  })}

                {/* Pitch markings overlay */}
                <rect
                  x="20"
                  y="24"
                  width="420"
                  height="240"
                  fill="none"
                  stroke={pitchLine}
                  strokeWidth="1.6"
                />
                <line
                  x1="230"
                  y1="24"
                  x2="230"
                  y2="264"
                  stroke={pitchLine}
                  strokeWidth="1.4"
                />
                <circle
                  cx="230"
                  cy="144"
                  r="34"
                  fill="none"
                  stroke={pitchLine}
                  strokeWidth="1.4"
                />
                {/* Left penalty box */}
                <rect
                  x="20"
                  y="76"
                  width="56"
                  height="136"
                  fill="none"
                  stroke={pitchLine}
                  strokeWidth="1.4"
                />
                {/* Right penalty box */}
                <rect
                  x="384"
                  y="76"
                  width="56"
                  height="136"
                  fill="none"
                  stroke={pitchLine}
                  strokeWidth="1.4"
                />

                {/* Third labels along bottom */}
                <text
                  x="90"
                  y="283"
                  textAnchor="middle"
                  fill={dark ? "#959eb3" : "#475569"}
                  fontSize="10"
                  fontWeight="600"
                >
                  1/3 Phòng ngự ({channelThreat.defThirdPct}%)
                </text>
                <text
                  x="230"
                  y="283"
                  textAnchor="middle"
                  fill={dark ? "#959eb3" : "#475569"}
                  fontSize="10"
                  fontWeight="600"
                >
                  1/3 Giữa sân ({channelThreat.midThirdPct}%)
                </text>
                <text
                  x="370"
                  y="283"
                  textAnchor="middle"
                  fill={dark ? "#6ee7b7" : "#059669"}
                  fontSize="10"
                  fontWeight="700"
                >
                  1/3 Tấn công ({channelThreat.attThirdPct}%) →
                </text>
              </svg>
            </div>

            {/* Channel Threat Breakdown Bars */}
            <div className="space-y-2.5">
              <div className="text-[11.5px] font-semibold ink-secondary">
                Phân bổ mối đe dọa theo hành lang tấn công
              </div>
              <div className="grid grid-cols-3 gap-2.5 tabular-nums">
                {[
                  {
                    label: "Cánh trái",
                    pct: channelThreat.leftPct,
                    bar: "bg-sky-500",
                  },
                  {
                    label: "Trung lộ",
                    pct: channelThreat.centerPct,
                    bar: "bg-emerald-500",
                  },
                  {
                    label: "Cánh phải",
                    pct: channelThreat.rightPct,
                    bar: "bg-amber-500",
                  },
                ].map((ch) => (
                  <div key={ch.label} className="surface-elevated rounded-xl p-2.5">
                    <div className="flex items-center justify-between text-[11.5px] mb-1.5">
                      <span className="ink-secondary font-medium">{ch.label}</span>
                      <span className="font-extrabold ink-primary">{ch.pct}%</span>
                    </div>
                    <div className="h-1.5 rounded-full surface-well overflow-hidden">
                      <div
                        className={`h-full rounded-full ${ch.bar}`}
                        style={{ width: `${ch.pct}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== SUB-TAB 4: MẠNG LƯỚI CHUYỀN BÓNG (PASS MAP) ==================== */}
      {subTab === "pass_map" && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          {/* Main Pass Network Pitch */}
          <div className="xl:col-span-8 surface-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-[12.5px] font-bold ink-primary flex items-center gap-2">
                  <Share2 className="w-4 h-4 text-accent" />
                  Mạng lưới Chuyền bóng & Vị trí Trung bình
                </h2>
                <p className="text-[11.5px] ink-muted mt-0.5">
                  Độ lớn vòng tròn = số lần chạm bóng · Màu sắc = % chuyền chính xác · Độ dày đường nối = số đường chuyền.
                </p>
              </div>
              {selectedPassNode && (
                <button
                  type="button"
                  onClick={() => setSelectedPassNodeId(null)}
                  className="btn-tonal px-2.5 py-1 rounded-lg text-[11.5px] inline-flex items-center gap-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Bỏ chọn {shortSurname(selectedPassNode.name)}
                </button>
              )}
            </div>

            {data.passNodes.length === 0 ? (
              <div className="py-16 text-center text-[11.5px] ink-muted surface-well rounded-2xl">
                Chưa có dữ liệu vị trí trung bình và liên kết chuyền bóng.
              </div>
            ) : (
              <div className="surface-well rounded-2xl p-2">
                <svg
                  viewBox="0 0 640 400"
                  className="w-full h-[320px] sm:h-[400px] select-none rounded-xl"
                  role="img"
                  aria-label="Mạng lưới chuyền bóng"
                >
                  <rect x="0" y="0" width="640" height="400" rx="14" fill={pitchBg} />
                  {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                    <rect
                      key={`pm_stripe_${i}`}
                      x={i * 92}
                      y={0}
                      width={46}
                      height={400}
                      fill={pitchStripe}
                    />
                  ))}

                  {/* Pitch boundaries */}
                  <rect
                    x="24"
                    y="22"
                    width="592"
                    height="356"
                    fill="none"
                    stroke={pitchLine}
                    strokeWidth="1.6"
                  />
                  <line
                    x1="320"
                    y1="22"
                    x2="320"
                    y2="378"
                    stroke={pitchLine}
                    strokeWidth="1.5"
                  />
                  <circle
                    cx="320"
                    cy="200"
                    r="46"
                    fill="none"
                    stroke={pitchLine}
                    strokeWidth="1.5"
                  />
                  <circle cx="320" cy="200" r="3" fill={pitchLine} />
                  <rect
                    x="24"
                    y="102"
                    width="78"
                    height="196"
                    fill="none"
                    stroke={pitchLine}
                    strokeWidth="1.5"
                  />
                  <rect
                    x="538"
                    y="102"
                    width="78"
                    height="196"
                    fill="none"
                    stroke={pitchLine}
                    strokeWidth="1.5"
                  />
                  <text
                    x="590"
                    y="393"
                    textAnchor="end"
                    fill={dark ? "#6ee7b7" : "#059669"}
                    fontSize="10"
                    fontWeight="700"
                  >
                    Hướng tấn công →
                  </text>

                  {/* Pass links */}
                  {(() => {
                    const maxCount = Math.max(
                      12,
                      ...data.passLinks.map((l) => l.count)
                    );
                    const toPxX = (x: number) => 24 + (x / 100) * 592;
                    const toPxY = (y: number) => 22 + (y / 100) * 356;

                    return data.passLinks.map((link, idx) => {
                      const a = passNodeMap.get(link.from);
                      const b = passNodeMap.get(link.to);
                      if (!a || !b) return null;

                      const touchesSelected =
                        !selectedPassNodeId ||
                        link.from === selectedPassNodeId ||
                        link.to === selectedPassNodeId;
                      const weight = link.count / maxCount;
                      const strokeW = 1.4 + weight * 6.5;
                      const opacity = touchesSelected
                        ? 0.28 + weight * 0.58
                        : 0.07;

                      return (
                        <line
                          key={`pl_${idx}_${link.from}_${link.to}`}
                          x1={toPxX(a.x)}
                          y1={toPxY(a.y)}
                          x2={toPxX(b.x)}
                          y2={toPxY(b.y)}
                          stroke={
                            touchesSelected && selectedPassNodeId
                              ? "#22d36b"
                              : dark
                                ? "#e2e8f0"
                                : "#0f172a"
                          }
                          strokeWidth={strokeW}
                          strokeOpacity={opacity}
                          strokeLinecap="round"
                        />
                      );
                    });
                  })()}

                  {/* Average position player nodes */}
                  {(() => {
                    const maxTouches = Math.max(
                      40,
                      ...data.passNodes.map((n) => n.touches)
                    );
                    const toPxX = (x: number) => 24 + (x / 100) * 592;
                    const toPxY = (y: number) => 22 + (y / 100) * 356;

                    return data.passNodes.map((node) => {
                      const cx = toPxX(node.x);
                      const cy = toPxY(node.y);
                      const r = 11 + (node.touches / maxTouches) * 11;
                      const fill = passPctColor(node.passPct);
                      const isSelected = selectedPassNodeId === node.id;
                      const isConnected =
                        !selectedPassNodeId ||
                        isSelected ||
                        data.passLinks.some(
                          (l) =>
                            (l.from === selectedPassNodeId && l.to === node.id) ||
                            (l.to === selectedPassNodeId && l.from === node.id)
                        );

                      return (
                        <g
                          key={`pn_${node.id}`}
                          className="cursor-pointer"
                          opacity={isConnected ? 1 : 0.3}
                          onClick={() =>
                            setSelectedPassNodeId((prev) =>
                              prev === node.id ? null : node.id
                            )
                          }
                        >
                          {isSelected && (
                            <circle
                              cx={cx}
                              cy={cy}
                              r={r + 7}
                              fill={fill}
                              fillOpacity={0.28}
                            />
                          )}
                          <circle
                            cx={cx}
                            cy={cy}
                            r={r}
                            fill={fill}
                            fillOpacity={0.9}
                            stroke={dark ? "#0d0f14" : "#ffffff"}
                            strokeWidth={2.2}
                          />
                          <text
                            x={cx}
                            y={cy + 3.5}
                            textAnchor="middle"
                            fill="#04150a"
                            fontSize={10}
                            fontWeight={800}
                          >
                            {Math.round(node.passPct)}%
                          </text>
                          <text
                            x={cx}
                            y={cy + r + 13}
                            textAnchor="middle"
                            fill={dark ? "#f2f4f8" : "#141720"}
                            fontSize={10.5}
                            fontWeight={700}
                          >
                            {shortSurname(node.name)}
                          </text>
                        </g>
                      );
                    });
                  })()}
                </svg>
              </div>
            )}

            {/* Legend */}
            <div className="flex flex-wrap items-center gap-4 text-[11px] ink-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 inline-block" />
                Chuyền ≥ 88%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-sky-400 inline-block" />
                80–87%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                72–79%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-400 inline-block" />
                &lt; 72%
              </span>
            </div>
          </div>

          {/* Side Pass Analytics Panel */}
          <div className="xl:col-span-4 space-y-4">
            {/* Selected Node Details */}
            <div className="surface-card rounded-2xl p-4 space-y-3">
              <div className="text-[11.5px] font-bold uppercase tracking-wider ink-muted">
                {selectedPassNode ? "Chi tiết Cầu thủ Đang chọn" : "Tổng quan Luân chuyển Bóng"}
              </div>
              {selectedPassNode ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-[13.5px] font-bold ink-primary">
                        {selectedPassNode.name}
                      </div>
                      <div className="text-[11.5px] ink-secondary">
                        Vị trí: {selectedPassNode.position}
                      </div>
                    </div>
                    {!selectedPassNode.id.startsWith("slot_") && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenEntity(
                            selectedPassNode.id,
                            selectedPassNode.name,
                            "person"
                          )
                        }
                        className="btn-primary px-2.5 py-1.5 rounded-xl text-[11.5px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        Mở hồ sơ
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2 tabular-nums">
                    <div className="surface-elevated rounded-xl p-2.5">
                      <div className="text-[10px] ink-muted uppercase">Chạm bóng</div>
                      <div className="text-[15px] font-extrabold ink-primary">
                        {selectedPassNode.touches}
                      </div>
                    </div>
                    <div className="surface-elevated rounded-xl p-2.5">
                      <div className="text-[10px] ink-muted uppercase">Chuyền chính xác</div>
                      <div className="text-[15px] font-extrabold text-accent">
                        {selectedPassNode.passPct.toFixed(1)}%
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 tabular-nums">
                  <div className="surface-elevated rounded-xl p-3">
                    <div className="text-[10px] ink-muted uppercase">Chuyền TB đội</div>
                    <div className="text-[15px] font-extrabold text-accent">
                      {data.passNodes.length > 0
                        ? (
                            data.passNodes.reduce((s, n) => s + n.passPct, 0) /
                            data.passNodes.length
                          ).toFixed(1)
                        : "0.0"}
                      %
                    </div>
                  </div>
                  <div className="surface-elevated rounded-xl p-3">
                    <div className="text-[10px] ink-muted uppercase">Nhạc trưởng chạm bóng</div>
                    <div className="text-[12.5px] font-bold ink-primary truncate mt-0.5">
                      {data.passNodes.length > 0
                        ? shortSurname(
                            [...data.passNodes].sort((a, b) => b.touches - a.touches)[0]
                              .name
                          )
                        : "—"}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Top Pass Combinations */}
            <div className="surface-card rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-[11.5px] font-bold uppercase tracking-wider ink-muted">
                  Cặp Chuyền Ăn Ý Nhất
                </div>
                <span className="text-[11px] ink-muted">Số đường chuyền</span>
              </div>

              {topPassPairs.length === 0 ? (
                <div className="text-[11.5px] ink-muted py-4 text-center">
                  Chưa có dữ liệu cặp chuyền bóng.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {topPassPairs.map((pair, idx) => {
                    const a = passNodeMap.get(pair.from);
                    const b = passNodeMap.get(pair.to);
                    if (!a || !b) return null;
                    const pct = Math.min(
                      100,
                      Math.round((pair.count / (topPassPairs[0]?.count || 1)) * 100)
                    );
                    return (
                      <button
                        key={`pair_${idx}_${pair.from}_${pair.to}`}
                        type="button"
                        onClick={() => setSelectedPassNodeId(pair.from)}
                        className="w-full text-left surface-elevated rounded-xl p-2.5 hover:brightness-105 transition cursor-pointer"
                      >
                        <div className="flex items-center justify-between text-[11.5px] mb-1.5 gap-2">
                          <span className="font-semibold ink-primary truncate">
                            {shortSurname(a.name)} ↔ {shortSurname(b.name)}
                          </span>
                          <span className="font-extrabold text-accent tabular-nums shrink-0">
                            {pair.count}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full surface-well overflow-hidden">
                          <div
                            className="h-full rounded-full bg-accent"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================== SUB-TAB 5: XƯỞNG SCATTER X VS Y ==================== */}
      {subTab === "custom_scatter" && (
        <div className="space-y-4">
          <CustomScatterLab
            players={customScatterPlayers}
            dark={dark}
            currencySymbol={effectiveCurrencySymbol}
            onOpenPlayer={(refKey, name) => onOpenEntity(refKey, name, "person")}
          />
        </div>
      )}

      {/* ==================== SUB-TAB 6: BẢN ĐỒ TRẬN ĐẤU PRO (LIVE FM27 MAPS) ==================== */}
      {subTab === "match_maps" && (
        <MatchAnalyticsMapsPanel
          dark={dark}
          connected={connected}
          onLoadMaps={handleLoadMatchMaps}
          onOpenEntity={handleOpenMatchMapPerson}
          onToast={onToast}
        />
      )}
    </div>
  );
};

export default DataHubView;
