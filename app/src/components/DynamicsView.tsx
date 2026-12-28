import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CheckCircle2,
  Crown,
  Flame,
  GraduationCap,
  HeartHandshake,
  Loader2,
  Radar,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Smile,
  Sparkles,
  UserCheck,
  Users,
  WifiOff,
  Wand2,
} from "lucide-react";
import { ClubCrest } from "./GameAvatar";
import { usePersonContextMenu } from "./context/PersonContextMenu";
import { ClubGovernancePanel } from "./ClubGovernancePanel";
import { bridgeApi } from "../api";
import { PersonalityScatterChart } from "./charts/PersonalityScatterChart";
import { DynamicsEditBar } from "./DynamicsEditBar";
import type { ClubAuditPlayer, SquadPlayer } from "../types";
import {
  buildFallbackDynamicsFromSquad,
  classifyPersonality,
  detectToxicInfluences,
  formatJobSecurityStatus,
  normalizeMoralePct,
  type DynamicsResponse,
  type PersonalityTier,
  type SocialGroupInfo,
  type ToxicInfluenceWarning,
} from "../utils/dynamicsOptimizer";

export interface DynamicsViewProps {
  dark: boolean;
  connected: boolean;
  clubName?: string;
  gameDate?: string;
  squad: SquadPlayer[];
  auditPlayers?: ClubAuditPlayer[];
  bridgeVersion?: string;
  onFetchDynamics: (force?: boolean) => Promise<DynamicsResponse | null>;
  onOpenEntity: (refKey: string, name: string, kind?: "person" | "club") => void;
  onRunQuickAction?: (action: string, target: string, label: string) => Promise<void>;
  onNavigateTab?: (tab: string) => void;
  readOnlyMode?: boolean;
  onToast?: (
    title: string,
    detail?: string,
    tone?: "success" | "error" | "info" | "warning"
  ) => void;
  renderAvatar?: (uid: number, name: string, kind: "person" | "club") => React.ReactNode;
}

type SubTabId = "overview" | "matrix" | "governance" | "actions";

const DYNAMICS_TAB_STORAGE_KEY = "fm27studio.dynamics.activeTab";
const DYNAMICS_TAB_IDS: readonly SubTabId[] = ["overview", "matrix", "governance", "actions"];

function readStoredDynamicsTab(): SubTabId {
  try {
    const raw = localStorage.getItem(DYNAMICS_TAB_STORAGE_KEY);
    if (raw === "mentoring") return "overview";
    if (raw === "promises") return "governance";
    if (raw && (DYNAMICS_TAB_IDS as readonly string[]).includes(raw)) return raw as SubTabId;
  } catch {
    // storage unavailable — fall back to the overview tab
  }
  return "overview";
}
type MatrixSortKey =
  | "name"
  | "personality"
  | "socialGroup"
  | "professionalism"
  | "ambition"
  | "determination"
  | "pressure"
  | "controversy"
  | "loyalty"
  | "leadership"
  | "trainingRating";

// ---------------------------------------------------------------------------
// Visual Helpers (Pure Tonal Surfaces & Translucent Tints)
// ---------------------------------------------------------------------------

function getMetricTone(pct: number, dark: boolean, available = true) {
  if (!available) {
    return {
      bar: dark ? "bg-slate-600/60" : "bg-slate-300",
      text: "ink-muted",
      pill: dark ? "bg-slate-500/18 text-slate-300" : "bg-slate-500/14 text-slate-600",
      label: "Chưa có dữ liệu",
    };
  }
  if (pct >= 75) {
    return {
      bar: "bg-emerald-500",
      text: dark ? "text-emerald-300" : "text-emerald-700",
      pill: dark ? "bg-emerald-500/18 text-emerald-300" : "bg-emerald-500/14 text-emerald-700",
      label: pct >= 88 ? "Tuyệt vời" : "Tốt",
    };
  }
  if (pct >= 55) {
    return {
      bar: "bg-sky-500",
      text: dark ? "text-sky-300" : "text-sky-700",
      pill: dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/14 text-sky-700",
      label: "Ổn định",
    };
  }
  if (pct >= 38) {
    return {
      bar: "bg-amber-500",
      text: dark ? "text-amber-300" : "text-amber-700",
      pill: dark ? "bg-amber-500/18 text-amber-300" : "bg-amber-500/14 text-amber-700",
      label: "Lung lay",
    };
  }
  return {
    bar: "bg-rose-500",
    text: dark ? "text-rose-300" : "text-rose-700",
    pill: dark ? "bg-rose-500/18 text-rose-300" : "bg-rose-500/14 text-rose-700",
    label: "Báo động",
  };
}

function getTierBadgeClass(tier: PersonalityTier, dark: boolean): string {
  switch (tier) {
    case "elite":
      return dark ? "bg-emerald-500/20 text-emerald-300" : "bg-emerald-500/15 text-emerald-700";
    case "good":
      return dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/14 text-sky-700";
    case "neutral":
      return "surface-elevated ink-secondary";
    case "risk":
      return dark ? "bg-rose-500/20 text-rose-300" : "bg-rose-500/14 text-rose-700";
  }
}

function getJobSecurityPillClass(
  tone: "emerald" | "sky" | "amber" | "rose" | "slate",
  dark: boolean
): string {
  switch (tone) {
    case "emerald":
      return dark ? "bg-emerald-500/18 text-emerald-300" : "bg-emerald-500/14 text-emerald-700";
    case "sky":
      return dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/14 text-sky-700";
    case "amber":
      return dark ? "bg-amber-500/20 text-amber-300" : "bg-amber-500/15 text-amber-800";
    case "rose":
      return dark ? "bg-rose-500/20 text-rose-300" : "bg-rose-500/14 text-rose-700";
    default:
      return "surface-elevated ink-secondary";
  }
}

function getHiddenAttrPillClass(val: number, dark: boolean, invert = false): string {
  if (val <= 0) return "surface-well ink-muted";
  if (invert) {
    if (val >= 15) return dark ? "bg-rose-500/22 text-rose-300" : "bg-rose-500/15 text-rose-700";
    if (val >= 12) return dark ? "bg-amber-500/20 text-amber-300" : "bg-amber-500/15 text-amber-700";
    if (val <= 7) return dark ? "bg-emerald-500/18 text-emerald-300" : "bg-emerald-500/14 text-emerald-700";
    return "surface-elevated ink-secondary";
  }
  if (val >= 16) return dark ? "bg-emerald-500/22 text-emerald-300" : "bg-emerald-500/15 text-emerald-700";
  if (val >= 13) return dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/14 text-sky-700";
  if (val <= 8) return dark ? "bg-rose-500/22 text-rose-300" : "bg-rose-500/15 text-rose-700";
  return "surface-elevated ink-secondary";
}

function getTrainingRatingClass(rating: number, dark: boolean): string {
  if (rating <= 0) return "surface-well ink-muted";
  if (rating >= 8.2) return dark ? "bg-emerald-500/20 text-emerald-300" : "bg-emerald-500/15 text-emerald-700";
  if (rating >= 7.2) return dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/14 text-sky-700";
  if (rating < 6.4) return dark ? "bg-rose-500/20 text-rose-300" : "bg-rose-500/15 text-rose-700";
  return "surface-elevated ink-secondary";
}

function getSeverityMeta(severity: ToxicInfluenceWarning["severity"], dark: boolean) {
  switch (severity) {
    case "critical":
      return {
        label: "Nguy hiểm",
        badge: dark ? "bg-rose-500/22 text-rose-300" : "bg-rose-500/15 text-rose-700",
        bar: "bg-rose-500",
      };
    case "high":
      return {
        label: "Cảnh báo cao",
        badge: dark ? "bg-amber-500/22 text-amber-300" : "bg-amber-500/15 text-amber-700",
        bar: "bg-amber-500",
      };
    case "medium":
      return {
        label: "Theo dõi",
        badge: dark ? "bg-sky-500/20 text-sky-300" : "bg-sky-500/14 text-sky-700",
        bar: "bg-sky-500",
      };
  }
}

function getSocialTypeLabel(type: SocialGroupInfo["type"]): string {
  switch (type) {
    case "core":
      return "Nhóm Trụ cột";
    case "secondary":
      return "Nhóm Kế cận";
    case "other":
      return "Nhóm Khác";
  }
}

function PlayerAvatarSlot({
  uid,
  name,
  renderAvatar,
}: {
  uid: number;
  name: string;
  renderAvatar?: (uid: number, name: string, kind: "person" | "club") => React.ReactNode;
}) {
  if (renderAvatar) {
    return <div className="shrink-0">{renderAvatar(uid, name, "person")}</div>;
  }
  const initials = (name || "?")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <div className="h-8 w-8 shrink-0 rounded-full surface-elevated flex items-center justify-center text-[11px] font-bold ink-secondary">
      {initials || "?"}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main Component
// ---------------------------------------------------------------------------

export function DynamicsView({
  dark,
  connected,
  clubName,
  gameDate,
  squad,
  auditPlayers,
  bridgeVersion,
  onFetchDynamics,
  onOpenEntity,
  onRunQuickAction,
  onNavigateTab,
  readOnlyMode = false,
  onToast,
  renderAvatar,
}: DynamicsViewProps) {
  const personMenu = usePersonContextMenu();
  const [activeTab, setActiveTab] = useState<SubTabId>(readStoredDynamicsTab);
  const selectTab = useCallback((tab: SubTabId) => {
    setActiveTab(tab);
    try {
      localStorage.setItem(DYNAMICS_TAB_STORAGE_KEY, tab);
    } catch {
      // ignore storage failures
    }
  }, []);
  const [loading, setLoading] = useState(false);
  const [fixingUnhappy, setFixingUnhappy] = useState(false);
  const [liveData, setLiveData] = useState<DynamicsResponse | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);

  // Matrix tab state
  const [matrixSearch, setMatrixSearch] = useState("");
  const [tierFilter, setTierFilter] = useState<"all" | PersonalityTier>("all");
  const [socialFilter, setSocialFilter] = useState<string>("all");
  const [onlyUnhappy, setOnlyUnhappy] = useState(false);
  const [sortKey, setSortKey] = useState<MatrixSortKey>("professionalism");
  const [sortAsc, setSortAsc] = useState(false);

  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadDynamics = useCallback(
    async (force = false) => {
      if (!connected) return;
      setLoading(true);
      setFetchError(null);
      try {
        const res = await onFetchDynamics(force);
        if (!mountedRef.current) return;
        if (res && res.ok && res.players && res.players.length > 0) {
          setLiveData(res);
        } else {
          setLiveData(null);
          if (res?.error) setFetchError(res.error);
        }
      } catch (err) {
        if (!mountedRef.current) return;
        setLiveData(null);
        setFetchError(err instanceof Error ? err.message : "Không thể tải dữ liệu Dynamics từ Bridge");
      } finally {
        if (mountedRef.current) setLoading(false);
      }
    },
    [connected, onFetchDynamics]
  );

  useEffect(() => {
    if (connected) {
      void loadDynamics(false);
    }
  }, [connected, loadDynamics]);

  const fallbackData = useMemo(
    () => buildFallbackDynamicsFromSquad(squad, auditPlayers ?? [], clubName ?? "", gameDate ?? ""),
    [squad, auditPlayers, clubName, gameDate]
  );

  const data: DynamicsResponse = useMemo(() => {
    if (liveData && liveData.ok && liveData.players.length > 0) return liveData;
    return fallbackData;
  }, [liveData, fallbackData]);

  const isFallbackMode = Boolean(data.isFallback);
  const hasHiddenAttrData = useMemo(
    () => data.players.some((p) => p.professionalism > 0 || p.ambition > 0 || p.controversy > 0),
    [data.players]
  );

  // Analytics
  const toxicWarnings = useMemo(() => detectToxicInfluences(data.players), [data.players]);

  const unhappyCount = useMemo(
    () => data.players.filter((p) => p.isUnhappy).length,
    [data.players]
  );

  // Matrix rows with archetype classification
  const enrichedPlayers = useMemo(() => {
    return data.players.map((player) => ({
      player,
      archetype: classifyPersonality(player),
    }));
  }, [data.players]);

  const sortedMatrixRows = useMemo(() => {
    const q = matrixSearch.trim().toLowerCase();
    const filtered = enrichedPlayers.filter(({ player, archetype }) => {
      if (onlyUnhappy && !player.isUnhappy) return false;
      if (tierFilter !== "all" && archetype.tier !== tierFilter) return false;
      if (socialFilter !== "all" && (player.socialGroup || "") !== socialFilter) return false;
      if (q) {
        const hay = `${player.name} ${player.position} ${archetype.viLabel} ${archetype.enLabel} ${player.personality} ${player.socialGroup}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const dir = sortAsc ? 1 : -1;
    return filtered.sort((a, b) => {
      switch (sortKey) {
        case "name":
          return a.player.name.localeCompare(b.player.name) * dir;
        case "personality":
          return (a.archetype.mentorFit - b.archetype.mentorFit) * dir;
        case "socialGroup":
          return (a.player.socialGroup || "").localeCompare(b.player.socialGroup || "") * dir;
        case "professionalism":
          return (a.player.professionalism - b.player.professionalism) * dir || (b.player.ca - a.player.ca);
        case "ambition":
          return (a.player.ambition - b.player.ambition) * dir;
        case "determination":
          return (a.player.determination - b.player.determination) * dir;
        case "pressure":
          return (a.player.pressure - b.player.pressure) * dir;
        case "controversy":
          return (a.player.controversy - b.player.controversy) * dir;
        case "loyalty":
          return (a.player.loyalty - b.player.loyalty) * dir;
        case "leadership":
          return (a.player.leadership - b.player.leadership) * dir;
        case "trainingRating":
          return (a.player.trainingRating - b.player.trainingRating) * dir;
      }
    });
  }, [enrichedPlayers, matrixSearch, tierFilter, socialFilter, onlyUnhappy, sortKey, sortAsc]);

  const criticalPromiseCount = useMemo(
    () => data.promises.filter((pr) => pr.risk === "critical").length,
    [data.promises]
  );

  const handleSort = (key: MatrixSortKey) => {
    if (sortKey === key) {
      setSortAsc((prev) => !prev);
    } else {
      setSortKey(key);
      setSortAsc(key === "name" || key === "socialGroup");
    }
  };

  const handleClearUnhappiness = async () => {
    if (!onRunQuickAction || fixingUnhappy) return;
    setFixingUnhappy(true);
    try {
      await onRunQuickAction("TeamRemoveAllUnhappiness", "team", "Xóa bất mãn phòng thay đồ");
      await loadDynamics(true);
    } finally {
      if (mountedRef.current) setFixingUnhappy(false);
    }
  };

  const handleLoadGovernance = useCallback(
    () => bridgeApi.getClubGovernance(),
    []
  );
  const handleRunGovernanceAction = useCallback(
    (op: string, _label: string, refKey?: string) =>
      bridgeApi.runClubGovernanceAction(op, refKey),
    []
  );
  const handleRunGovernanceSetPieceSync = useCallback(
    (op: string) => bridgeApi.runSetPiecesSync(op),
    []
  );
  const handleOpenGovernanceEntity = useCallback(
    (refKey: string, name: string, kind?: "person" | "club") =>
      onOpenEntity(refKey, name, kind),
    [onOpenEntity]
  );
  const handleGovernanceToast = useCallback(
    (
      title: string,
      detail?: string,
      tone?: "success" | "error" | "info" | "warning"
    ) => {
      onToast?.(title, detail, tone);
    },
    [onToast]
  );

  const hasAtmo =
    typeof data.metrics.atmosphere === "number" &&
    Number.isFinite(data.metrics.atmosphere) &&
    data.metrics.atmosphere >= 0;
  const hasCohesion =
    typeof data.metrics.cohesion === "number" &&
    Number.isFinite(data.metrics.cohesion) &&
    data.metrics.cohesion >= 0;
  const hasSupport =
    typeof data.metrics.managerSupport === "number" &&
    Number.isFinite(data.metrics.managerSupport) &&
    data.metrics.managerSupport >= 0;
  const atmoTone = getMetricTone(data.metrics.atmosphere, dark, hasAtmo);
  const cohTone = getMetricTone(data.metrics.cohesion, dark, hasCohesion);
  const supTone = getMetricTone(data.metrics.managerSupport, dark, hasSupport);
  const atmoBadgeLabel = (data.metrics.atmosphereLabel || "").trim() || atmoTone.label;
  const cohBadgeLabel = (data.metrics.cohesionLabel || "").trim() || cohTone.label;
  const supBadgeLabel = (data.metrics.managerSupportLabel || "").trim() || supTone.label;
  const hasSupportBreakdown =
    (typeof data.metrics.supportiveCount === "number" &&
      Number.isFinite(data.metrics.supportiveCount) &&
      data.metrics.supportiveCount >= 0) ||
    (typeof data.metrics.neutralCount === "number" &&
      Number.isFinite(data.metrics.neutralCount) &&
      data.metrics.neutralCount >= 0) ||
    (typeof data.metrics.opposingCount === "number" &&
      Number.isFinite(data.metrics.opposingCount) &&
      data.metrics.opposingCount >= 0);
  const jobSecurity = formatJobSecurityStatus(data.metrics.jobSecurityStatus);
  const toxicCount = toxicWarnings.length;
  const toxicHasIssue = toxicCount > 0 || unhappyCount > 0;

  const dynamicsTabs: Array<{
    id: SubTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: React.ReactNode;
    alert?: boolean;
  }> = [
    {
      id: "overview",
      label: "Tổng quan",
      icon: Radar,
      badge: toxicHasIssue ? toxicCount + unhappyCount : undefined,
      alert: toxicHasIssue,
    },
    { id: "matrix", label: "Tính cách & Bản đồ", icon: Crown, badge: data.players.length },
    {
      id: "governance",
      label: "Quản trị & Ban Cán sự",
      icon: ShieldCheck,
      badge: criticalPromiseCount > 0 ? `${criticalPromiseCount} gấp` : undefined,
      alert: criticalPromiseCount > 0,
    },
    { id: "actions", label: "Hành động", icon: Wand2 },
  ];

  return (
    <div className="flex flex-col gap-5 pb-10">
      {/* ==================== TOP DRESSING ROOM PULSE BAR ==================== */}
      <section className="surface-hero rounded-2xl p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            {data.clubName || clubName ? (
              <div className="h-11 w-11 shrink-0 rounded-2xl surface-elevated flex items-center justify-center">
                <ClubCrest
                  name={data.clubName || clubName || "FM27"}
                  size="md"
                  dark={dark}
                  enabled={connected}
                />
              </div>
            ) : (
              <div className="h-11 w-11 shrink-0 rounded-2xl bg-accent-soft flex items-center justify-center text-accent">
                <Radar className="h-5 w-5" />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight ink-primary">
                  Radar Phòng thay đồ &amp; Quản trị CLB
                </h1>
                {isFallbackMode ? (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      dark ? "bg-amber-500/18 text-amber-300" : "bg-amber-500/14 text-amber-700"
                    }`}
                  >
                    <Sparkles className="h-3 w-3" />
                    Chế độ Đội hình Live {bridgeVersion ? `(Bridge v${bridgeVersion})` : ""}
                  </span>
                ) : (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                      dark ? "bg-emerald-500/18 text-emerald-300" : "bg-emerald-500/14 text-emerald-700"
                    }`}
                  >
                    <CheckCircle2 className="h-3 w-3" />
                    Chỉ số ẩn Live đầy đủ
                  </span>
                )}
                {jobSecurity && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${getJobSecurityPillClass(
                      jobSecurity.tone,
                      dark
                    )}`}
                  >
                    <ShieldCheck className="h-3 w-3" />
                    Ghế HLV: {jobSecurity.label}
                  </span>
                )}
              </div>
              <p className="text-xs ink-secondary mt-0.5 flex flex-wrap items-center gap-2">
                <span>{data.clubName || clubName || "Chưa chọn CLB"}</span>
                {(data.gameDate || gameDate) && (
                  <>
                    <span className="ink-muted">•</span>
                    <span className="tabular-nums">{data.gameDate || gameDate}</span>
                  </>
                )}
                <span className="ink-muted">•</span>
                <span className="tabular-nums">{data.players.length} cầu thủ đội một</span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab("training")}
                className="btn-tonal inline-flex items-center gap-1.5 rounded-xl h-9 px-3 text-xs whitespace-nowrap cursor-pointer"
                title="Mentoring Pro đã được chuyển sang mục Tập luyện"
              >
                <GraduationCap className="h-3.5 w-3.5 text-accent" />
                <span>Mở Mentoring Pro</span>
              </button>
            )}
            {onRunQuickAction && (
              <button
                type="button"
                disabled={!connected || fixingUnhappy}
                onClick={handleClearUnhappiness}
                className="btn-primary inline-flex items-center gap-2 rounded-xl h-9 px-3.5 text-xs whitespace-nowrap cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {fixingUnhappy ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Smile className="h-3.5 w-3.5" />
                )}
                <span>Xóa bất mãn phòng thay đồ</span>
              </button>
            )}
            <button
              type="button"
              disabled={!connected || loading}
              onClick={() => void loadDynamics(true)}
              className="btn-tonal inline-flex items-center gap-1.5 rounded-xl h-9 px-3 text-xs whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              <span>Làm mới</span>
            </button>
          </div>
        </div>

        {!connected && (
          <div
            className={`rounded-xl px-3.5 py-2.5 text-xs flex items-center gap-2 ${
              dark ? "bg-amber-500/15 text-amber-300" : "bg-amber-500/12 text-amber-800"
            }`}
          >
            <WifiOff className="h-4 w-4 shrink-0" />
            <span>Chưa kết nối Bridge trong game — đang hiển thị dữ liệu gần nhất từ đội hình.</span>
          </div>
        )}

        {fetchError && isFallbackMode && connected && (
          <div className="surface-well rounded-xl px-3.5 py-2 text-[11px] ink-secondary flex items-center justify-between gap-2">
            <span>
              Đang phân tích trực tiếp từ dữ liệu Đội hình &amp; Kiểm toán CLB (endpoint Dynamics chuyên sâu sẽ tự kích hoạt khi Bridge v6.0 sẵn sàng).
            </span>
          </div>
        )}
      </section>

      {/* ==================== SUB-TABS SWITCHER ==================== */}
      <div className="surface-well rounded-2xl p-1.5 flex flex-wrap gap-1" role="tablist">
        {dynamicsTabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectTab(tab.id)}
              className={`flex-1 min-w-[150px] h-9 inline-flex items-center justify-center gap-2 rounded-xl px-3 text-xs font-semibold transition-all cursor-pointer ${
                active ? "surface-card ink-primary" : "btn-ghost"
              }`}
            >
              <Icon className={`h-4 w-4 ${active ? "text-accent" : ""}`} />
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                    tab.alert
                      ? dark
                        ? "bg-rose-500/22 text-rose-300"
                        : "bg-rose-500/15 text-rose-700"
                      : "surface-elevated ink-secondary"
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ==================== TAB 0: OVERVIEW (KPI + TOXIC WARNINGS) ==================== */}
      {activeTab === "overview" && (
        <div className="flex flex-col gap-5">
        {/* 4 Metric Gauges */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {/* Gauge 1: Atmosphere */}
          <div
            title={data.metrics.atmosphereDesc || undefined}
            className="surface-well h-full rounded-xl p-3.5 flex flex-col justify-between gap-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold ink-secondary flex items-center gap-1.5">
                <HeartHandshake className="h-3.5 w-3.5 text-accent" />
                Bầu không khí
              </span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${atmoTone.pill}`}>
                {atmoBadgeLabel}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className={`text-2xl font-extrabold tabular-nums ${atmoTone.text}`}>
                {hasAtmo ? `${data.metrics.atmosphere}%` : "—"}
              </span>
              <span className="text-[11px] ink-muted">Dressing Room</span>
            </div>
            {data.metrics.atmosphereDesc && (
              <p className="text-[11px] ink-muted line-clamp-2 leading-snug">
                {data.metrics.atmosphereDesc}
              </p>
            )}
            <div className="h-2 w-full rounded-full surface-elevated overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${atmoTone.bar}`}
                style={{
                  width: `${
                    hasAtmo
                      ? Math.max(data.metrics.atmosphere > 0 ? 4 : 0, Math.min(100, data.metrics.atmosphere))
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>

          {/* Gauge 2: Cohesion */}
          <div
            title={data.metrics.cohesionDesc || undefined}
            className="surface-well h-full rounded-xl p-3.5 flex flex-col justify-between gap-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold ink-secondary flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-accent" />
                Độ gắn kết
              </span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${cohTone.pill}`}>
                {cohBadgeLabel}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className={`text-2xl font-extrabold tabular-nums ${cohTone.text}`}>
                {hasCohesion ? `${data.metrics.cohesion}%` : "—"}
              </span>
              <span className="text-[11px] ink-muted">Team Cohesion</span>
            </div>
            {data.metrics.cohesionDesc && (
              <p className="text-[11px] ink-muted line-clamp-2 leading-snug">
                {data.metrics.cohesionDesc}
              </p>
            )}
            <div className="h-2 w-full rounded-full surface-elevated overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${cohTone.bar}`}
                style={{
                  width: `${
                    hasCohesion
                      ? Math.max(data.metrics.cohesion > 0 ? 4 : 0, Math.min(100, data.metrics.cohesion))
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>

          {/* Gauge 3: Manager Support */}
          <div
            title={data.metrics.managerSupportDesc || undefined}
            className="surface-well h-full rounded-xl p-3.5 flex flex-col justify-between gap-2"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold ink-secondary flex items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5 text-accent" />
                Ủng hộ HLV
              </span>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${supTone.pill}`}>
                {supBadgeLabel}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className={`text-2xl font-extrabold tabular-nums ${supTone.text}`}>
                {hasSupport ? `${data.metrics.managerSupport}%` : "—"}
              </span>
              <span className="text-[11px] ink-muted">Manager Support</span>
            </div>
            {hasSupportBreakdown && (
              <div className="text-[11px] ink-secondary tabular-nums flex flex-wrap items-center gap-1">
                <span className={dark ? "text-emerald-300 font-medium" : "text-emerald-700 font-medium"}>
                  {Math.max(0, data.metrics.supportiveCount ?? 0)} ủng hộ
                </span>
                <span className="ink-muted">·</span>
                <span>{Math.max(0, data.metrics.neutralCount ?? 0)} trung lập</span>
                <span className="ink-muted">·</span>
                <span
                  className={
                    (data.metrics.opposingCount ?? 0) > 0
                      ? dark
                        ? "text-rose-300 font-medium"
                        : "text-rose-700 font-medium"
                      : "ink-muted"
                  }
                >
                  {Math.max(0, data.metrics.opposingCount ?? 0)} phản đối
                </span>
              </div>
            )}
            {data.metrics.managerSupportDesc && (
              <p className="text-[11px] ink-muted line-clamp-2 leading-snug">
                {data.metrics.managerSupportDesc}
              </p>
            )}
            <div className="h-2 w-full rounded-full surface-elevated overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${supTone.bar}`}
                style={{
                  width: `${
                    hasSupport
                      ? Math.max(
                          data.metrics.managerSupport > 0 ? 4 : 0,
                          Math.min(100, data.metrics.managerSupport)
                        )
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>

          {/* Gauge 4: Toxic / Warnings */}
          <div className="surface-well h-full rounded-xl p-3.5 flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold ink-secondary flex items-center gap-1.5">
                <ShieldAlert className={`h-3.5 w-3.5 ${toxicHasIssue ? "text-rose-400" : "text-emerald-400"}`} />
                Táo thối / Cảnh báo
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  toxicHasIssue
                    ? dark
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-rose-500/14 text-rose-700"
                    : dark
                    ? "bg-emerald-500/18 text-emerald-300"
                    : "bg-emerald-500/14 text-emerald-700"
                }`}
              >
                {toxicHasIssue ? "Cần lưu ý" : "Sạch sẽ"}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span
                className={`text-2xl font-extrabold tabular-nums ${
                  toxicHasIssue
                    ? dark
                      ? "text-rose-300"
                      : "text-rose-600"
                    : dark
                    ? "text-emerald-300"
                    : "text-emerald-700"
                }`}
              >
                {toxicCount}
              </span>
              <span className="text-[11px] ink-muted tabular-nums">
                {unhappyCount} bất mãn • {criticalPromiseCount} lời hứa gấp
              </span>
            </div>
            <div className="h-2 w-full rounded-full surface-elevated overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  toxicHasIssue ? "bg-rose-500" : "bg-emerald-500"
                }`}
                style={{
                  width: toxicHasIssue
                    ? `${Math.min(100, Math.max(15, toxicCount * 22))}%`
                    : "100%",
                }}
              />
            </div>
          </div>
        </div>

        {/* Toxic Influence Alert Panel */}
        <section className="surface-card rounded-2xl p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div
                className={`h-9 w-9 rounded-xl flex items-center justify-center ${
                  toxicWarnings.length > 0
                    ? dark
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-rose-500/14 text-rose-700"
                    : dark
                    ? "bg-emerald-500/18 text-emerald-300"
                    : "bg-emerald-500/14 text-emerald-700"
                }`}
              >
                {toxicWarnings.length > 0 ? (
                  <Flame className="h-4 w-4" />
                ) : (
                  <ShieldCheck className="h-4 w-4" />
                )}
              </div>
              <div>
                <h2 className="text-sm font-bold ink-primary">
                  Cảnh báo Táo thối (Không nên cho kèm trẻ)
                </h2>
                <p className="text-xs ink-secondary">
                  Phát hiện tự động các cầu thủ có Chuyên nghiệp ≤ 8, Tranh cãi ≥ 15, Tính khí ≤ 7 hoặc đang bất mãn.
                </p>
              </div>
            </div>
            <span
              className={`rounded-full px-3 py-1 text-xs font-bold tabular-nums ${
                toxicWarnings.length > 0
                  ? dark
                    ? "bg-rose-500/20 text-rose-300"
                    : "bg-rose-500/14 text-rose-700"
                  : dark
                  ? "bg-emerald-500/18 text-emerald-300"
                  : "bg-emerald-500/14 text-emerald-700"
              }`}
            >
              {toxicWarnings.length > 0
                ? `${toxicWarnings.length} cầu thủ rủi ro`
                : "Phòng thay đồ trong sạch"}
            </span>
          </div>

          {toxicWarnings.length === 0 ? (
            <div className="surface-well rounded-xl p-4 text-xs ink-secondary flex items-center gap-2.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
              <span>
                Không phát hiện cầu thủ độc hại hay bất mãn nào có nguy cơ làm hỏng quá trình Mentoring cầu thủ trẻ.
              </span>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
              {toxicWarnings.map((w) => {
                const sev = getSeverityMeta(w.severity, dark);
                return (
                  <div
                    key={w.player.refKey}
                    onContextMenu={(e) =>
                      personMenu.open(e, { refKey: w.player.refKey, name: w.player.name, uid: w.player.uid, isMine: true })
                    }
                    className="surface-well rounded-xl p-4 flex flex-col gap-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenEntity(w.player.refKey, w.player.name)}
                        className="flex items-center gap-2.5 text-left group cursor-pointer min-w-0"
                      >
                        <PlayerAvatarSlot
                          uid={w.player.uid}
                          name={w.player.name}
                          renderAvatar={renderAvatar}
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-bold ink-primary group-hover:text-accent transition-colors truncate">
                            {w.player.name}
                          </div>
                          <div className="text-[11px] ink-muted flex items-center gap-1.5">
                            <span>{w.player.position || "—"}</span>
                            <span>•</span>
                            <span className="tabular-nums">{w.player.age} tuổi</span>
                            {w.player.hierarchyTier && (
                              <>
                                <span>•</span>
                                <span className="truncate">{w.player.hierarchyTier}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${sev.badge}`}>
                          {sev.label} ({w.riskScore})
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${getTierBadgeClass(w.archetype.tier, dark)}`}>
                          {w.archetype.viLabel}
                        </span>
                      </div>
                    </div>

                    <ul className="flex flex-col gap-1">
                      {w.reasons.map((r, idx) => (
                        <li key={idx} className="text-[11px] ink-secondary flex items-start gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
                          <span>{r}</span>
                        </li>
                      ))}
                    </ul>

                    <div className="surface-elevated rounded-lg px-3 py-2 text-[11px] ink-primary font-medium">
                      Khuyến nghị: <span className="ink-secondary font-normal">{w.recommendation}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
        </div>
      )}

      {/* ==================== ACTIONS TAB: DRESSING ROOM, MENTORING & PERSONALITY RAM EDITOR ==================== */}
      {activeTab === "actions" && (
        <DynamicsEditBar
          dark={dark}
          connected={connected}
          players={data.players}
          mentoringGroupCount={data.mentoringGroups.length}
          onAfterEdit={() => void loadDynamics(true)}
        />
      )}

      {/* ==================== PERSONALITY & DRESSING ROOM SCATTER MAP ==================== */}
      {activeTab === "matrix" && (
        <PersonalityScatterChart
          players={data.players}
          dark={dark}
          onOpenPlayer={onOpenEntity}
        />
      )}

      {/* ==================== TAB 2: HIDDEN PERSONALITY MATRIX & SOCIAL GROUPS ==================== */}
      {activeTab === "matrix" && (
        <div className="flex flex-col gap-5">
          {/* Social Groups Overview */}
          {data.socialGroups.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {data.socialGroups.map((sg) => {
                const isSelected = socialFilter === sg.name;
                return (
                  <button
                    key={sg.name}
                    type="button"
                    onClick={() => setSocialFilter((prev) => (prev === sg.name ? "all" : sg.name))}
                    className={`rounded-2xl p-4 text-left flex flex-col gap-2.5 cursor-pointer transition-all ${
                      isSelected ? "surface-hero" : "surface-card-interactive"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold ink-primary truncate">{sg.name}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                          isSelected
                            ? "bg-accent"
                            : sg.type === "core"
                            ? dark
                              ? "bg-emerald-500/18 text-emerald-300"
                              : "bg-emerald-500/14 text-emerald-700"
                            : sg.type === "secondary"
                            ? dark
                              ? "bg-sky-500/18 text-sky-300"
                              : "bg-sky-500/14 text-sky-700"
                            : "surface-elevated ink-secondary"
                        }`}
                      >
                        {sg.memberCount} cầu thủ
                      </span>
                    </div>
                    <div className="text-[11px] ink-muted">{getSocialTypeLabel(sg.type)}</div>
                    {sg.members.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {sg.members.slice(0, 6).map((mName, idx) => (
                          <span
                            key={`${mName}_${idx}`}
                            className="surface-well rounded-md px-2 py-0.5 text-[10px] ink-secondary truncate max-w-[130px]"
                          >
                            {mName}
                          </span>
                        ))}
                        {sg.members.length > 6 && (
                          <span className="surface-well rounded-md px-2 py-0.5 text-[10px] ink-muted">
                            +{sg.members.length - 6}
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Filter & Search Bar */}
          <div className="surface-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="surface-well rounded-xl h-9 px-3 flex items-center gap-2 flex-1 min-w-[220px] max-w-md">
              <Search className="h-4 w-4 ink-muted shrink-0" />
              <input
                type="text"
                value={matrixSearch}
                onChange={(e) => setMatrixSearch(e.target.value)}
                placeholder="Tìm cầu thủ, vị trí, tính cách, nhóm xã hội..."
                className="w-full bg-transparent text-xs ink-primary placeholder:ink-muted outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="surface-well rounded-xl p-0.5 inline-flex flex-wrap gap-0.5">
                {(
                  [
                    { id: "all", label: "Tất cả" },
                    { id: "elite", label: "Tinh hoa" },
                    { id: "good", label: "Tốt" },
                    { id: "neutral", label: "Trung tính" },
                    { id: "risk", label: "Rủi ro" },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTierFilter(item.id)}
                    className={`rounded-[10px] h-8 px-2.5 text-[11px] font-semibold inline-flex items-center transition-all cursor-pointer whitespace-nowrap ${
                      tierFilter === item.id ? "bg-accent" : "btn-ghost"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setOnlyUnhappy((prev) => !prev)}
                className={`rounded-xl h-9 px-3 text-[11px] font-semibold inline-flex items-center transition-all cursor-pointer whitespace-nowrap ${
                  onlyUnhappy
                    ? dark
                      ? "bg-rose-500/22 text-rose-300"
                      : "bg-rose-500/15 text-rose-700"
                    : "btn-tonal"
                }`}
              >
                Chỉ hiện bất mãn ({unhappyCount})
              </button>

              {socialFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => setSocialFilter("all")}
                  className="btn-tonal rounded-xl h-9 px-3 text-[11px] font-semibold inline-flex items-center cursor-pointer whitespace-nowrap"
                >
                  Bỏ lọc nhóm: {socialFilter}
                </button>
              )}
            </div>
          </div>

          {!hasHiddenAttrData && (
            <div
              className={`rounded-2xl px-4 py-3 text-xs flex items-center gap-2.5 ${
                dark ? "bg-sky-500/14 text-sky-300" : "bg-sky-500/12 text-sky-800"
              }`}
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              <span>
                Các cột chỉ số ẩn (Chuyên nghiệp, Tham vọng, Chịu áp lực, Tranh cãi, Trung thành) sẽ hiển thị giá trị trực tiếp 1–20 ngay khi Bridge v6.0 được nạp.
              </span>
            </div>
          )}

          {/* Sortable Matrix Table */}
          <div className="surface-card rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left min-w-[960px]">
                <thead>
                  <tr className="surface-elevated text-[11px] font-bold uppercase tracking-wider ink-secondary">
                    <SortableTh label="Cầu thủ" sortKey="name" activeKey={sortKey} asc={sortAsc} onSort={handleSort} align="left" />
                    <SortableTh label="Tính cách" sortKey="personality" activeKey={sortKey} asc={sortAsc} onSort={handleSort} align="left" />
                    <SortableTh label="Nhóm XH" sortKey="socialGroup" activeKey={sortKey} asc={sortAsc} onSort={handleSort} align="left" />
                    <SortableTh label="Chuyên nghiệp" sortKey="professionalism" activeKey={sortKey} asc={sortAsc} onSort={handleSort} />
                    <SortableTh label="Tham vọng" sortKey="ambition" activeKey={sortKey} asc={sortAsc} onSort={handleSort} />
                    <SortableTh label="Quyết tâm" sortKey="determination" activeKey={sortKey} asc={sortAsc} onSort={handleSort} />
                    <SortableTh label="Chịu áp lực" sortKey="pressure" activeKey={sortKey} asc={sortAsc} onSort={handleSort} />
                    <SortableTh label="Tranh cãi" sortKey="controversy" activeKey={sortKey} asc={sortAsc} onSort={handleSort} />
                    <SortableTh label="Trung thành" sortKey="loyalty" activeKey={sortKey} asc={sortAsc} onSort={handleSort} />
                    <SortableTh label="Lãnh đạo" sortKey="leadership" activeKey={sortKey} asc={sortAsc} onSort={handleSort} />
                    <SortableTh label="Điểm tập tuần" sortKey="trainingRating" activeKey={sortKey} asc={sortAsc} onSort={handleSort} />
                  </tr>
                </thead>
                <tbody>
                  {sortedMatrixRows.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="px-4 py-10 text-center text-xs ink-muted">
                        Không tìm thấy cầu thủ nào khớp bộ lọc hiện tại.
                      </td>
                    </tr>
                  ) : (
                    sortedMatrixRows.map(({ player, archetype }) => {
                      const moralePct = normalizeMoralePct(player.morale);
                      return (
                        <tr
                          key={player.refKey}
                          onClick={() => onOpenEntity(player.refKey, player.name)}
                          onContextMenu={(e) =>
                            personMenu.open(e, { refKey: player.refKey, name: player.name, uid: player.uid, isMine: true })
                          }
                          className="row-zebra row-interactive cursor-pointer"
                        >
                          <td className="px-3.5 py-2.5">
                            <div className="flex items-center gap-2.5 min-w-[180px]">
                              <PlayerAvatarSlot
                                uid={player.uid}
                                name={player.name}
                                renderAvatar={renderAvatar}
                              />
                              <div className="min-w-0">
                                <div className="text-xs font-bold ink-primary truncate flex items-center gap-1.5">
                                  <span>{player.name}</span>
                                  {player.isUnhappy && (
                                    <span
                                      className={`rounded-full px-1.5 py-0.5 text-[9px] font-bold ${
                                        dark ? "bg-rose-500/22 text-rose-300" : "bg-rose-500/15 text-rose-700"
                                      }`}
                                    >
                                      Bất mãn
                                    </span>
                                  )}
                                </div>
                                <div className="text-[10px] ink-muted tabular-nums">
                                  {player.position || "—"} • {player.age}t • CA {player.ca}
                                  {player.pa > 0 ? ` / PA ${player.pa}` : ""}
                                  {moralePct > 0 ? ` • Tinh thần ${moralePct}%` : ""}
                                </div>
                              </div>
                            </div>
                          </td>

                          <td className="px-3 py-2.5">
                            <div className="flex flex-col items-start gap-0.5">
                              <span
                                title={archetype.summary}
                                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${getTierBadgeClass(
                                  archetype.tier,
                                  dark
                                )}`}
                              >
                                {archetype.viLabel}
                              </span>
                              {player.personality && (
                                <span className="text-[10px] ink-muted pl-1">
                                  {player.personality}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-3 py-2.5">
                            <div className="text-xs font-medium ink-primary truncate max-w-[140px]">
                              {player.socialGroup || "—"}
                            </div>
                            {player.hierarchyTier && (
                              <div className="text-[10px] ink-muted truncate max-w-[140px]">
                                {player.hierarchyTier}
                              </div>
                            )}
                          </td>

                          <AttrCell val={player.professionalism} dark={dark} />
                          <AttrCell val={player.ambition} dark={dark} />
                          <AttrCell val={player.determination} dark={dark} />
                          <AttrCell val={player.pressure} dark={dark} />
                          <AttrCell val={player.controversy} dark={dark} invert />
                          <AttrCell val={player.loyalty} dark={dark} />
                          <AttrCell val={player.leadership} dark={dark} />

                          <td className="px-3 py-2.5 text-center">
                            <span
                              className={`inline-flex min-w-[42px] items-center justify-center rounded-lg px-2 py-1 text-xs font-bold tabular-nums ${getTrainingRatingClass(
                                player.trainingRating,
                                dark
                              )}`}
                            >
                              {player.trainingRating > 0 ? player.trainingRating.toFixed(1) : "—"}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: QUẢN TRỊ CLB, LỜI HỨA & BAN CÁN SỰ ==================== */}
      {activeTab === "governance" && (
        <ClubGovernancePanel
          dark={dark}
          connected={connected}
          readOnlyMode={readOnlyMode}
          onLoadData={handleLoadGovernance}
          onRunGovernanceAction={handleRunGovernanceAction}
          onRunSetPieceSync={handleRunGovernanceSetPieceSync}
          onOpenEntity={handleOpenGovernanceEntity}
          onNavigateTab={onNavigateTab}
          onToast={handleGovernanceToast}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Sub-Components
// ---------------------------------------------------------------------------

function SortableTh({
  label,
  sortKey,
  activeKey,
  asc,
  onSort,
  align = "center",
}: {
  label: string;
  sortKey: MatrixSortKey;
  activeKey: MatrixSortKey;
  asc: boolean;
  onSort: (key: MatrixSortKey) => void;
  align?: "left" | "center";
}) {
  const active = activeKey === sortKey;
  return (
    <th className={`px-3 py-3 whitespace-nowrap ${align === "center" ? "text-center" : "text-left"}`}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={`inline-flex items-center gap-1 cursor-pointer hover:ink-primary transition-colors ${
          active ? "text-accent" : "ink-secondary"
        }`}
      >
        <span>{label}</span>
        {active ? (
          asc ? (
            <ArrowUp className="h-3 w-3" />
          ) : (
            <ArrowDown className="h-3 w-3" />
          )
        ) : (
          <ArrowUpDown className="h-3 w-3 opacity-50" />
        )}
      </button>
    </th>
  );
}

function AttrCell({
  val,
  dark,
  invert = false,
}: {
  val: number;
  dark: boolean;
  invert?: boolean;
}) {
  return (
    <td className="px-2.5 py-2.5 text-center">
      <span
        className={`inline-flex min-w-[32px] items-center justify-center rounded-lg px-2 py-1 text-xs font-bold tabular-nums ${getHiddenAttrPillClass(
          val,
          dark,
          invert
        )}`}
      >
        {val > 0 ? val : "—"}
      </span>
    </td>
  );
}
