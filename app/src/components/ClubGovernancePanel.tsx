import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Award,
  Briefcase,
  Building2,
  CheckCircle2,
  Clock,
  Compass,
  Cpu,
  Crown,
  Flame,
  Gavel,
  Handshake,
  HeartHandshake,
  Landmark,
  Loader2,
  Lock,
  RefreshCw,
  Scale,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Tag,
  Target,
  User,
  Users,
  Wand2,
  WifiOff,
  X,
} from "lucide-react";
import { bridgeApi } from "../api";
import { ClubCrest, GameAvatar } from "./GameAvatar";
import { usePersonContextMenu } from "./context/PersonContextMenu";
import { formatJobSecurityStatus } from "../utils/dynamicsOptimizer";
import {
  classifyPromiseActionKind,
  filterGovernancePromises,
  formatVisionObjectiveMeta,
  GOVERNANCE_BOARD_ACTIONS,
  normalizeTimePassedPct,
  rankCaptainCandidates,
  summarizePromiseRisks,
  type AffiliateClubItem,
  type BoardRequestItem,
  type CaptainCandidateItem,
  type ClubGovernanceResponse,
  type ClubVisionObjectiveItem,
  type GovernancePromiseItem,
  type PromiseFilterKey,
  type PromiseRiskLevel,
  type RankedCaptainCandidate,
  type SetPieceSyncOp,
} from "../utils/clubGovernance";

export interface ClubGovernancePanelProps {
  dark: boolean;
  connected: boolean;
  readOnlyMode?: boolean;
  onLoadData: () => Promise<ClubGovernanceResponse>;
  onRunGovernanceAction: (
    op: string,
    label: string,
    refKey?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onRunSetPieceSync: (
    op: SetPieceSyncOp,
    label: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onOpenEntity?: (
    refKey: string,
    name: string,
    kind?: "person" | "club",
    uid?: number
  ) => void;
  onNavigateTab?: (tab: string) => void;
  onToast: (
    title: string,
    detail?: string,
    tone?: "success" | "error" | "info" | "warning"
  ) => void;
}

type SectionTabId = "promises" | "board" | "conduct" | "captains";
type CaptainSortKey =
  | "rank"
  | "name"
  | "age"
  | "leadership"
  | "determination"
  | "teamwork"
  | "score";

function getJobSecurityVisuals(
  tone: "emerald" | "sky" | "amber" | "rose" | "slate",
  dark: boolean
) {
  switch (tone) {
    case "emerald":
      return {
        pill: dark ? "bg-emerald-500/20 text-emerald-300" : "bg-emerald-500/14 text-emerald-700",
        bar: "bg-emerald-500",
        text: dark ? "text-emerald-300" : "text-emerald-700",
      };
    case "sky":
      return {
        pill: dark ? "bg-sky-500/20 text-sky-300" : "bg-sky-500/14 text-sky-700",
        bar: "bg-sky-500",
        text: dark ? "text-sky-300" : "text-sky-700",
      };
    case "amber":
      return {
        pill: dark ? "bg-amber-500/20 text-amber-300" : "bg-amber-500/15 text-amber-800",
        bar: "bg-amber-500",
        text: dark ? "text-amber-300" : "text-amber-700",
      };
    case "rose":
      return {
        pill: dark ? "bg-rose-500/20 text-rose-300" : "bg-rose-500/14 text-rose-700",
        bar: "bg-rose-500",
        text: dark ? "text-rose-300" : "text-rose-700",
      };
    default:
      return {
        pill: "surface-well ink-secondary",
        bar: "bg-slate-400",
        text: "ink-secondary",
      };
  }
}

function getRiskVisuals(risk: PromiseRiskLevel, dark: boolean) {
  switch (risk) {
    case "critical":
      return {
        label: "Nguy cấp",
        pill: dark ? "bg-rose-500/20 text-rose-300" : "bg-rose-500/14 text-rose-700",
        bar: "bg-rose-500",
        tint: dark ? "bg-rose-500/10" : "bg-rose-500/6",
      };
    case "warning":
      return {
        label: "Sắp tới hạn",
        pill: dark ? "bg-amber-500/20 text-amber-300" : "bg-amber-500/15 text-amber-800",
        bar: "bg-amber-500",
        tint: dark ? "bg-amber-500/10" : "bg-amber-500/6",
      };
    case "completed":
      return {
        label: "Hoàn thành",
        pill: dark ? "bg-sky-500/20 text-sky-300" : "bg-sky-500/14 text-sky-700",
        bar: "bg-sky-500",
        tint: dark ? "bg-sky-500/8" : "bg-sky-500/5",
      };
    default:
      return {
        label: "Ổn định",
        pill: dark ? "bg-emerald-500/20 text-emerald-300" : "bg-emerald-500/14 text-emerald-700",
        bar: "bg-emerald-500",
        tint: "",
      };
  }
}

function getCategoryLabel(category: GovernancePromiseItem["category"]): string {
  switch (category) {
    case "player":
      return "Cầu thủ";
    case "board":
      return "BLĐ";
    case "manager":
      return "HLV khác";
    default:
      return "Khác";
  }
}

function getAttrPillClass(value: number, dark: boolean): string {
  if (value >= 16) {
    return dark ? "bg-emerald-500/20 text-emerald-300" : "bg-emerald-500/14 text-emerald-700";
  }
  if (value >= 13) {
    return dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/14 text-sky-700";
  }
  if (value >= 10) {
    return "surface-well ink-secondary";
  }
  return dark ? "bg-amber-500/18 text-amber-300" : "bg-amber-500/14 text-amber-800";
}

function getRankBadgeClass(rank: number, dark: boolean): string {
  if (rank === 1) {
    return dark ? "bg-amber-400/22 text-amber-200" : "bg-amber-500/20 text-amber-800";
  }
  if (rank === 2) {
    return dark ? "bg-slate-300/20 text-slate-200" : "bg-slate-500/16 text-slate-700";
  }
  if (rank === 3) {
    return dark ? "bg-orange-400/20 text-orange-300" : "bg-orange-500/16 text-orange-800";
  }
  return "surface-well ink-muted";
}

function formatCodeOfConductStatus(status?: string, statusCode?: number): string {
  const clean = (status ?? "").trim();
  if (clean && !/^\d+$/.test(clean) && !/^status\s*#?\d+$/i.test(clean)) {
    return clean;
  }
  const code =
    clean && /^\d+$/.test(clean)
      ? Number.parseInt(clean, 10)
      : typeof statusCode === "number" && Number.isFinite(statusCode)
      ? Math.trunc(statusCode)
      : 0;
  if (code === 1) return "Đang áp dụng";
  if (code === 2) return "Cần xem xét";
  return "Chưa áp dụng";
}

function formatDaysCountdown(item: GovernancePromiseItem): string {
  if (item.risk === "completed") return "Đã hoàn thành";
  if (item.ongoing && item.daysRemaining <= 0) return "Dài hạn (Ongoing)";
  if (item.daysRemaining === 0) return "Hết hạn hôm nay";
  if (item.daysRemaining > 0) return `Còn ${item.daysRemaining} ngày`;
  if (item.durationText) return item.durationText;
  return "Chưa rõ hạn";
}

export const ClubGovernancePanel: React.FC<ClubGovernancePanelProps> = ({
  dark,
  connected,
  readOnlyMode = false,
  onLoadData,
  onRunGovernanceAction,
  onRunSetPieceSync,
  onOpenEntity,
  onNavigateTab,
  onToast,
}) => {
  const personMenu = usePersonContextMenu();
  const [activeSection, setActiveSection] = useState<SectionTabId>("promises");
  const [promiseFilter, setPromiseFilter] = useState<PromiseFilterKey>("all");
  const [data, setData] = useState<ClubGovernanceResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);
  const [captainSortKey, setCaptainSortKey] = useState<CaptainSortKey>("rank");
  const [captainSortAsc, setCaptainSortAsc] = useState(true);
  const [pendingCaptainAssign, setPendingCaptainAssign] = useState<{
    candidate: RankedCaptainCandidate;
    role: "captain" | "vice";
  } | null>(null);
  const [assigningCaptain, setAssigningCaptain] = useState(false);

  const reqSeqRef = useRef(0);
  const mountedRef = useRef(true);

  const onLoadDataRef = useRef(onLoadData);
  onLoadDataRef.current = onLoadData;
  const onRunGovernanceActionRef = useRef(onRunGovernanceAction);
  onRunGovernanceActionRef.current = onRunGovernanceAction;
  const onRunSetPieceSyncRef = useRef(onRunSetPieceSync);
  onRunSetPieceSyncRef.current = onRunSetPieceSync;
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!pendingCaptainAssign || assigningCaptain) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPendingCaptainAssign(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pendingCaptainAssign, assigningCaptain]);

  const loadGovernance = useCallback(
    async (silent = false) => {
      if (!connected) return;
      const seq = ++reqSeqRef.current;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await onLoadDataRef.current();
        if (!mountedRef.current || seq !== reqSeqRef.current) return;
        if (!res || !res.ok) {
          const msg = res?.error || "Không thể đọc dữ liệu Quản trị CLB từ FM27.";
          setError(msg);
        } else {
          setData(res);
          setError(null);
        }
      } catch (e) {
        if (!mountedRef.current || seq !== reqSeqRef.current) return;
        const msg = e instanceof Error ? e.message : "Lỗi không xác định khi tải Quản trị CLB.";
        setError(msg);
      } finally {
        if (mountedRef.current && seq === reqSeqRef.current) setLoading(false);
      }
    },
    [connected]
  );

  useEffect(() => {
    if (connected) {
      void loadGovernance(false);
    }
  }, [connected, loadGovernance]);

  const handleGovernanceAction = useCallback(
    async (op: string, label: string) => {
      if (!connected || readOnlyMode || busyActionKey) return;
      setBusyActionKey(`gov:${op}`);
      try {
        const res = await onRunGovernanceActionRef.current(op, label);
        if (!mountedRef.current) return;
        if (res.ok) {
          onToastRef.current(label, "Đã gửi lệnh trực tiếp tới FM27.", "success");
          void loadGovernance(true);
        } else {
          onToastRef.current(label, res.error || "FM27 không thể thực thi lệnh này lúc này.", "warning");
        }
      } catch (e) {
        if (!mountedRef.current) return;
        onToastRef.current(
          label,
          e instanceof Error ? e.message : "Lỗi kết nối khi gửi lệnh BLĐ.",
          "error"
        );
      } finally {
        if (mountedRef.current) setBusyActionKey(null);
      }
    },
    [busyActionKey, connected, loadGovernance, readOnlyMode]
  );

  const handleSetPieceSync = useCallback(
    async (op: SetPieceSyncOp, label: string) => {
      if (!connected || readOnlyMode || busyActionKey) return;
      setBusyActionKey(`sp:${op}`);
      try {
        const res = await onRunSetPieceSyncRef.current(op, label);
        if (!mountedRef.current) return;
        if (res.ok) {
          onToastRef.current(label, "Đã đồng bộ trực tiếp vào hệ thống FM27.", "success");
          void loadGovernance(true);
        } else {
          onToastRef.current(label, res.error || "Không thể đồng bộ vào FM27 lúc này.", "warning");
        }
      } catch (e) {
        if (!mountedRef.current) return;
        onToastRef.current(
          label,
          e instanceof Error ? e.message : "Lỗi kết nối khi đồng bộ Cố định / Đội trưởng.",
          "error"
        );
      } finally {
        if (mountedRef.current) setBusyActionKey(null);
      }
    },
    [busyActionKey, connected, loadGovernance, readOnlyMode]
  );

  const handlePromiseClearUnhappiness = useCallback(
    async (item: GovernancePromiseItem) => {
      if (!connected || readOnlyMode || busyActionKey || !item.promiserRefKey) return;
      const label = "Xoa dịu bất mãn";
      const key = `prom:unhappy:${item.id}`;
      setBusyActionKey(key);
      try {
        const isClubRef =
          item.category === "board" || item.promiserRefKey.startsWith("c_");
        let res = isClubRef
          ? await bridgeApi.editDynamics({ op: "resolve_concerns" })
          : await bridgeApi.runAction(
              "PlayerRemoveAllUnhappiness",
              "person",
              item.promiserRefKey
            );
        if (
          !isClubRef &&
          !res.ok &&
          res.code !== "read_only_mode" &&
          res.code !== "action_disabled"
        ) {
          res = await bridgeApi.editDynamics({ op: "resolve_concerns" });
        }
        if (!mountedRef.current) return;
        if (res.ok) {
          onToastRef.current(
            label,
            `Đã xoa dịu bất mãn liên quan đến ${item.promiser || "lời hứa này"} trong FM27.`,
            "success"
          );
          void loadGovernance(true);
        } else if (
          res.code === "action_disabled" ||
          res.code === "action_unavailable"
        ) {
          onToastRef.current(
            `${item.promiser || "Cầu thủ"} chưa ở trạng thái bất mãn`,
            "Cầu thủ mới ở mức lo ngại tiến độ lời hứa (chưa bị cờ Bất mãn trong FM27), nên chưa cần gỡ bất mãn. Hãy đáp ứng trực tiếp điều kiện lời hứa trong game.",
            "info"
          );
        } else {
          onToastRef.current(
            label,
            res.error || "FM27 không thể xoa dịu bất mãn lúc này.",
            "warning"
          );
        }
      } catch (e) {
        if (!mountedRef.current) return;
        onToastRef.current(
          label,
          e instanceof Error ? e.message : "Lỗi kết nối khi xử lý bất mãn cầu thủ.",
          "error"
        );
      } finally {
        if (mountedRef.current) setBusyActionKey(null);
      }
    },
    [busyActionKey, connected, loadGovernance, readOnlyMode]
  );

  const handleConfirmCaptainAssign = useCallback(async () => {
    if (!pendingCaptainAssign || !connected || readOnlyMode || assigningCaptain) return;
    const { candidate, role } = pendingCaptainAssign;
    if (!candidate.refKey) {
      onToastRef.current(
        "Chỉ định Ban Cán sự",
        "Thiếu mã định danh cầu thủ (refKey) để gửi tới FM27.",
        "warning"
      );
      return;
    }
    const op = role === "captain" ? "make_captain" : "make_vice_captain";
    const roleLabel = role === "captain" ? "Đội trưởng" : "Đội phó";
    setAssigningCaptain(true);
    try {
      const res = await bridgeApi.runClubGovernanceAction(op, candidate.refKey);
      if (!mountedRef.current) return;
      if (res.ok) {
        setPendingCaptainAssign(null);
        onToastRef.current(
          `Đã chỉ định ${roleLabel}`,
          `Đã trao băng ${roleLabel.toLowerCase()} cho ${candidate.name} trực tiếp trong FM27.`,
          "success"
        );
        void loadGovernance(true);
      } else {
        onToastRef.current(
          `Không thể chỉ định ${roleLabel}`,
          res.error || "FM27 không thể thay đổi Ban Cán sự lúc này.",
          "warning"
        );
      }
    } catch (e) {
      if (!mountedRef.current) return;
      onToastRef.current(
        `Lỗi chỉ định ${roleLabel}`,
        e instanceof Error ? e.message : "Lỗi kết nối khi gửi lệnh chỉ định Ban Cán sự.",
        "error"
      );
    } finally {
      if (mountedRef.current) setAssigningCaptain(false);
    }
  }, [assigningCaptain, connected, loadGovernance, pendingCaptainAssign, readOnlyMode]);

  const handleCaptainSort = useCallback(
    (key: CaptainSortKey) => {
      if (captainSortKey === key) {
        setCaptainSortAsc((prev) => !prev);
      } else {
        setCaptainSortKey(key);
        setCaptainSortAsc(key === "rank" || key === "name");
      }
    },
    [captainSortKey]
  );

  const promisesSummary = useMemo(() => {
    if (!data) {
      return { activeCount: 0, completedCount: 0, criticalCount: 0, warningCount: 0, safeCount: 0 };
    }
    return summarizePromiseRisks(
      data.promises || [],
      data.promisesSummary?.activeCount,
      data.promisesSummary?.completedCount
    );
  }, [data]);

  const filteredPromises = useMemo(
    () => filterGovernancePromises(data?.promises || [], promiseFilter),
    [data, promiseFilter]
  );

  const rankedCandidates = useMemo(
    () => rankCaptainCandidates(data?.captains?.candidates || []),
    [data]
  );

  const sortedCaptainCandidates = useMemo(() => {
    const dir = captainSortAsc ? 1 : -1;
    return [...rankedCandidates].sort((a, b) => {
      switch (captainSortKey) {
        case "rank":
          return (a.rank - b.rank) * dir;
        case "score":
          return (a.score - b.score) * dir || a.rank - b.rank;
        case "name":
          return (a.name || "").localeCompare(b.name || "", "vi") * dir;
        case "age":
          return (a.age - b.age) * dir || a.rank - b.rank;
        case "leadership":
          return (a.leadership - b.leadership) * dir || a.rank - b.rank;
        case "determination":
          return (a.determination - b.determination) * dir || a.rank - b.rank;
        case "teamwork":
          return (a.teamwork - b.teamwork) * dir || a.rank - b.rank;
      }
    });
  }, [rankedCandidates, captainSortKey, captainSortAsc]);

  const jobSecurity = useMemo(
    () => formatJobSecurityStatus(data?.clubClimate?.jobSecurityStatus),
    [data?.clubClimate?.jobSecurityStatus]
  );

  const visionObjectives: readonly ClubVisionObjectiveItem[] = useMemo(
    () => (Array.isArray(data?.visionObjectives) ? data.visionObjectives : []),
    [data?.visionObjectives]
  );

  const sectionTabs: ReadonlyArray<{
    id: SectionTabId;
    label: string;
    icon: React.ReactNode;
    badge?: number | string;
    alert?: boolean;
  }> = useMemo(
    () => [
      {
        id: "promises",
        label: "Canh gác Lời hứa",
        icon: <ShieldAlert className="w-3.5 h-3.5 shrink-0" />,
        badge:
          promisesSummary.criticalCount > 0
            ? `${promisesSummary.criticalCount} nguy cấp`
            : promisesSummary.activeCount,
        alert: promisesSummary.criticalCount > 0,
      },
      {
        id: "board",
        label: "BLĐ & CLB Sân sau",
        icon: <Landmark className="w-3.5 h-3.5 shrink-0" />,
        badge: (data?.boardRequests?.length ?? 0) + (data?.affiliates?.length ?? 0),
      },
      {
        id: "conduct",
        label: "Quy tắc Ứng xử",
        icon: <Gavel className="w-3.5 h-3.5 shrink-0" />,
        badge: data?.codeOfConduct?.offencesCount ?? 0,
        alert: (data?.codeOfConduct?.offencesCount ?? 0) >= 4,
      },
      {
        id: "captains",
        label: "Ban Cán sự & Cố định",
        icon: <Crown className="w-3.5 h-3.5 shrink-0" />,
        badge: rankedCandidates.length,
      },
    ],
    [data, promisesSummary, rankedCandidates.length]
  );

  const renderCaptainSpotCard = (
    roleTitle: string,
    person: CaptainCandidateItem | null,
    isPrimary: boolean
  ) => (
    <div
      onContextMenu={
        person?.refKey
          ? (e) =>
              personMenu.open(e, {
                refKey: person.refKey,
                name: person.name,
                uid: person.uid || undefined,
                isMine: true,
              })
          : undefined
      }
      className="surface-elevated rounded-2xl p-4 flex items-center gap-3.5"
    >
      <div
        className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
          isPrimary
            ? dark
              ? "bg-amber-400/20 text-amber-300"
              : "bg-amber-500/18 text-amber-700"
            : dark
            ? "bg-sky-400/18 text-sky-300"
            : "bg-sky-500/15 text-sky-700"
        }`}
      >
        {person ? (
          <GameAvatar
            uid={person.uid}
            refKey={person.refKey}
            name={person.name}
            kind="person"
            size="md"
            dark={dark}
          />
        ) : (
          <Crown className="w-5 h-5" />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
            {roleTitle}
          </span>
          {person?.ramEnriched && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-accent-soft text-accent">
              <Cpu className="w-2.5 h-2.5" />
              RAM
            </span>
          )}
        </div>

        {person ? (
          <>
            <div className="mt-0.5 flex items-center gap-1.5">
              {onOpenEntity && person.refKey ? (
                <button
                  type="button"
                  onClick={() => onOpenEntity(person.refKey, person.name, "person", person.uid)}
                  className="text-sm font-bold ink-primary hover:text-accent transition-colors truncate inline-flex items-center gap-1 cursor-pointer"
                >
                  <span className="truncate">{person.name}</span>
                  <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
                </button>
              ) : (
                <span className="text-sm font-bold ink-primary truncate">{person.name}</span>
              )}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
              {person.position && (
                <span className="px-1.5 py-0.5 rounded-md surface-well ink-secondary font-medium">
                  {person.position}
                </span>
              )}
              {person.age > 0 && (
                <span className="px-1.5 py-0.5 rounded-md surface-well ink-muted">
                  {person.age} tuổi
                </span>
              )}
              <span
                className={`px-1.5 py-0.5 rounded-md font-semibold ${getAttrPillClass(
                  person.leadership,
                  dark
                )}`}
              >
                LĐ {person.leadership}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded-md font-semibold ${getAttrPillClass(
                  person.determination,
                  dark
                )}`}
              >
                QT {person.determination}
              </span>
              <span
                className={`px-1.5 py-0.5 rounded-md font-semibold ${getAttrPillClass(
                  person.teamwork,
                  dark
                )}`}
              >
                ĐĐ {person.teamwork}
              </span>
            </div>
          </>
        ) : (
          <p className="mt-1 text-xs ink-muted">Chưa chỉ định trong FM27</p>
        )}
      </div>
    </div>
  );

  if (!connected) {
    return (
      <div className="surface-card rounded-2xl p-8 flex flex-col items-center justify-center text-center gap-3 animate-enter">
        <div className="w-12 h-12 rounded-2xl surface-elevated flex items-center justify-center ink-muted">
          <WifiOff className="w-6 h-6" />
        </div>
        <div>
          <h3 className="text-base font-bold ink-primary">Chưa kết nối FM27 Bridge</h3>
          <p className="mt-1 text-xs ink-secondary max-w-md">
            Mở file save trong Football Manager 27 để theo dõi Lời hứa, Yêu cầu BLĐ, CLB Sân sau,
            Quy tắc ứng xử và đồng bộ Đội trưởng / Tình huống cố định theo thời gian thực.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 animate-enter">
      {/* Hero Header */}
      <div className="surface-hero rounded-2xl p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
              {data?.clubClimate?.clubUid ? (
                <ClubCrest
                  uid={data.clubClimate.clubUid}
                  name={data.clubClimate.clubName || "CLB"}
                  size="md"
                  dark={dark}
                />
              ) : (
                <Landmark className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-extrabold tracking-tight ink-primary truncate">
                  Trung tâm Quản trị CLB & Cố định
                </h2>
                {data?.ramTurbo && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-accent-soft text-accent">
                    <Cpu className="w-3 h-3" />
                    RAM Turbo
                  </span>
                )}
                {readOnlyMode && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                      dark
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-amber-500/15 text-amber-800"
                    }`}
                  >
                    <Lock className="w-3 h-3" />
                    Chỉ đọc
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs ink-secondary">
                {data?.clubClimate?.clubName
                  ? `${data.clubClimate.clubName} • Canh gác lời hứa, yêu cầu BLĐ, CLB sân sau, kỷ luật nội bộ và đồng bộ Ban Cán sự / Set Pieces.`
                  : "Canh gác lời hứa, yêu cầu Ban Lãnh Đạo, CLB sân sau, quy tắc ứng xử và đồng bộ Ban Cán sự / Set Pieces."}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {data?.gameDate && (
              <span className="px-2.5 py-1.5 rounded-xl surface-well text-xs font-medium ink-secondary tabular-nums">
                {data.gameDate}
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadGovernance(false)}
              disabled={loading}
              className="btn-tonal px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
              Làm mới
            </button>
          </div>
        </div>

        {/* Section Navigation Pills */}
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {sectionTabs.map((tab) => {
            const active = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-2 transition-all cursor-pointer ${
                  active
                    ? "bg-accent shadow-sm"
                    : "surface-elevated ink-secondary hover:ink-primary"
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.badge !== undefined && tab.badge !== 0 && (
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums ${
                      active
                        ? "bg-black/15"
                        : tab.alert
                        ? dark
                          ? "bg-rose-500/22 text-rose-300"
                          : "bg-rose-500/15 text-rose-700"
                        : "surface-well ink-muted"
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div
          className={`rounded-2xl p-4 flex items-center justify-between gap-3 ${
            dark ? "bg-rose-500/15 text-rose-200" : "bg-rose-500/10 text-rose-800"
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadGovernance(false)}
            className="btn-tonal px-3 py-1.5 rounded-xl text-xs font-semibold shrink-0 cursor-pointer"
          >
            Thử lại
          </button>
        </div>
      )}

      {/* Initial Loading State */}
      {loading && !data && (
        <div className="surface-card rounded-2xl p-10 flex flex-col items-center justify-center gap-2.5">
          <Loader2 className="w-6 h-6 animate-spin text-accent" />
          <span className="text-xs font-medium ink-secondary">
            Đang quét Lời hứa, Ban Lãnh Đạo, Kỷ luật & Ban Cán sự từ FM27...
          </span>
        </div>
      )}

      {/* ===================== SECTION 1: PROMISE GUARDIAN ===================== */}
      {data && activeSection === "promises" && (
        <div className="space-y-4">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                  Đang hiệu lực
                </span>
                <Clock className="w-4 h-4 text-accent" />
              </div>
              <div className="mt-2 text-2xl font-extrabold ink-primary tabular-nums">
                {promisesSummary.activeCount}
              </div>
              <p className="mt-0.5 text-[11px] ink-muted">Lời hứa cần theo dõi</p>
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                  Nguy cấp
                </span>
                <Flame
                  className={`w-4 h-4 ${
                    promisesSummary.criticalCount > 0 ? "text-rose-500" : "ink-muted"
                  }`}
                />
              </div>
              <div
                className={`mt-2 text-2xl font-extrabold tabular-nums ${
                  promisesSummary.criticalCount > 0
                    ? dark
                      ? "text-rose-400"
                      : "text-rose-600"
                    : "ink-primary"
                }`}
              >
                {promisesSummary.criticalCount}
              </div>
              <p className="mt-0.5 text-[11px] ink-muted">≤ 14 ngày hoặc bất mãn</p>
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                  Cần lưu ý
                </span>
                <AlertTriangle
                  className={`w-4 h-4 ${
                    promisesSummary.warningCount > 0 ? "text-amber-500" : "ink-muted"
                  }`}
                />
              </div>
              <div
                className={`mt-2 text-2xl font-extrabold tabular-nums ${
                  promisesSummary.warningCount > 0
                    ? dark
                      ? "text-amber-300"
                      : "text-amber-700"
                    : "ink-primary"
                }`}
              >
                {promisesSummary.warningCount}
              </div>
              <p className="mt-0.5 text-[11px] ink-muted">15–45 ngày hoặc đang lo ngại</p>
            </div>

            <div className="surface-card rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                  Đã giữ trọn
                </span>
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="mt-2 text-2xl font-extrabold ink-primary tabular-nums">
                {promisesSummary.completedCount}
              </div>
              <p className="mt-0.5 text-[11px] ink-muted">Lời hứa đã hoàn thành</p>
            </div>
          </div>

          {/* Filter Pills & Promises List */}
          <div className="surface-card rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold ink-primary">
                  Danh sách Lời hứa (Promise Guardian)
                </h3>
                <p className="text-[11px] ink-muted">
                  Tự động xếp ưu tiên lời hứa sắp hết hạn hoặc có nguy cơ vỡ lên đầu.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: "all", label: "Tất cả" },
                    { key: "player", label: "Cầu thủ" },
                    { key: "board", label: "BLĐ" },
                    { key: "critical", label: "Nguy cấp" },
                  ] as const
                ).map((pill) => {
                  const active = promiseFilter === pill.key;
                  return (
                    <button
                      key={pill.key}
                      type="button"
                      onClick={() => setPromiseFilter(pill.key)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? "bg-accent"
                          : "surface-elevated ink-secondary hover:ink-primary"
                      }`}
                    >
                      {pill.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {filteredPromises.length === 0 ? (
              <div className="surface-well rounded-2xl p-8 text-center">
                <ShieldCheck className="w-7 h-7 mx-auto text-emerald-500 mb-2" />
                <p className="text-sm font-semibold ink-primary">
                  Không có lời hứa nào thuộc bộ lọc này
                </p>
                <p className="mt-1 text-xs ink-muted">
                  Phòng thay đồ và Ban Lãnh Đạo hiện đang yên ổn — không có cam kết nào báo động.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredPromises.map((item) => {
                  const visuals = getRiskVisuals(item.risk, dark);
                  const riskBadgeLabel =
                    item.risk === "warning" && item.daysRemaining > 45
                      ? "Đang lo ngại"
                      : visuals.label;
                  const pct = normalizeTimePassedPct(item.timePassedPct);
                  return (
                    <div
                      key={item.id}
                      className={`surface-elevated rounded-2xl p-4 transition-colors ${visuals.tint}`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                          {item.promiser && (
                            <GameAvatar
                              uid={item.promiserUid}
                              refKey={item.promiserRefKey}
                              name={item.promiser}
                              kind={item.category === "board" ? "club" : "person"}
                              size="sm"
                              dark={dark}
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide ${visuals.pill}`}
                              >
                                {riskBadgeLabel}
                              </span>
                              <span className="px-2 py-0.5 rounded-md surface-well text-[10px] font-semibold ink-secondary">
                                {getCategoryLabel(item.category)}
                              </span>
                              {item.promiser &&
                                (onOpenEntity && item.promiserRefKey ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onOpenEntity(
                                        item.promiserRefKey,
                                        item.promiser,
                                        item.category === "board" ||
                                          item.promiserRefKey.startsWith("c_")
                                          ? "club"
                                          : "person",
                                        item.promiserUid || undefined
                                      )
                                    }
                                    className="text-xs font-bold text-accent hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                                  >
                                    <span>{item.promiser}</span>
                                    <ArrowUpRight className="w-3 h-3" />
                                  </button>
                                ) : (
                                  <span className="text-xs font-semibold ink-secondary">
                                    {item.promiser}
                                  </span>
                                ))}
                            </div>

                            <h4 className="mt-1.5 text-sm font-bold ink-primary">
                              {item.title || item.targetTitle || "Cam kết quản trị"}
                            </h4>
                            {item.description && item.description !== item.title && (
                              <p className="mt-0.5 text-xs ink-secondary leading-relaxed">
                                {item.description}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="text-right shrink-0 space-y-1">
                          <div className="text-xs font-bold ink-primary tabular-nums">
                            {formatDaysCountdown(item)}
                          </div>
                          {item.statusText && (
                            <div className="text-[11px] ink-secondary">{item.statusText}</div>
                          )}
                          {(item.startDate || item.endDate) && (
                            <div className="text-[10px] ink-muted tabular-nums">
                              {item.startDate || "—"} → {item.endDate || "—"}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Countdown Progress Bar */}
                      <div className="mt-3">
                        <div className="flex items-center justify-between text-[10px] ink-muted mb-1 tabular-nums">
                          <span>
                            {item.ongoing && item.daysRemaining <= 0
                              ? "Theo dõi liên tục"
                              : "Tiến độ thời gian đã trôi qua"}
                          </span>
                          <span className="font-semibold ink-secondary">{pct}%</span>
                        </div>
                        <div className="h-1.5 w-full rounded-full surface-well overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${visuals.bar}`}
                            style={{ width: `${Math.max(item.risk === "critical" ? 12 : 4, pct)}%` }}
                          />
                        </div>
                      </div>

                      {/* Contextual Quick Action Strip (Active Promises Only) */}
                      {item.risk !== "completed" &&
                        (() => {
                          const actionKind = classifyPromiseActionKind(item);
                          const isClubRef =
                            item.category === "board" ||
                            item.promiserRefKey.startsWith("c_");
                          const showClearUnhappy =
                            item.risk === "critical" &&
                            Boolean(item.promiserRefKey);
                          const showProfileBtn = Boolean(
                            item.promiserRefKey && onOpenEntity
                          );
                          if (
                            actionKind === "profile_only" &&
                            !showClearUnhappy &&
                            !showProfileBtn
                          ) {
                            return null;
                          }

                          const unhappyBusy =
                            busyActionKey === `prom:unhappy:${item.id}`;

                          return (
                            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
                              {actionKind === "tactics" && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (onNavigateTab) {
                                      onNavigateTab("tactics");
                                    } else {
                                      onToastRef.current(
                                        "Mở Chiến thuật",
                                        "Hãy mở tab Chiến thuật ở thanh điều hướng để điều chỉnh đội hình.",
                                        "info"
                                      );
                                    }
                                  }}
                                  className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-accent-soft text-accent hover:brightness-110 transition-all inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Compass className="w-3.5 h-3.5" />
                                  <span>Mở Chiến thuật</span>
                                </button>
                              )}

                              {actionKind === "loan_list" && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (showProfileBtn && onOpenEntity) {
                                      onOpenEntity(
                                        item.promiserRefKey,
                                        item.promiser || item.title,
                                        "person",
                                        item.promiserUid || undefined
                                      );
                                    } else if (onNavigateTab) {
                                      onNavigateTab("club");
                                    }
                                  }}
                                  title="Mở hồ sơ cầu thủ để xem tình trạng cho mượn, TransferRoom & đề nghị CLB"
                                  className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-accent-soft text-accent hover:brightness-110 transition-all inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                  <span>Hồ sơ &amp; Cho mượn</span>
                                </button>
                              )}

                              {actionKind === "transfer_list" && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (showProfileBtn && onOpenEntity) {
                                      onOpenEntity(
                                        item.promiserRefKey,
                                        item.promiser || item.title,
                                        "person",
                                        item.promiserUid || undefined
                                      );
                                    } else if (onNavigateTab) {
                                      onNavigateTab("club");
                                    }
                                  }}
                                  title="Mở hồ sơ cầu thủ để xem định giá, Agent Intel & TransferRoom"
                                  className="px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-accent-soft text-accent hover:brightness-110 transition-all inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <Tag className="w-3.5 h-3.5" />
                                  <span>Hồ sơ &amp; Chuyển nhượng</span>
                                </button>
                              )}

                              {(actionKind === "loan_list" || actionKind === "transfer_list") &&
                                onNavigateTab && (
                                  <button
                                    type="button"
                                    onClick={() => onNavigateTab("club")}
                                    title="Mở trang Câu lạc bộ & TransferRoom"
                                    className="surface-well hover:bg-accent-soft px-2.5 py-1.5 rounded-xl text-[11px] font-semibold ink-secondary hover:text-accent transition-colors inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Briefcase className="w-3 h-3" />
                                    <span>TransferRoom</span>
                                  </button>
                                )}

                              {showClearUnhappy && (
                                <button
                                  type="button"
                                  disabled={readOnlyMode || busyActionKey !== null}
                                  onClick={() => void handlePromiseClearUnhappiness(item)}
                                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                    dark
                                      ? "bg-amber-500/18 text-amber-200 hover:bg-amber-500/26"
                                      : "bg-amber-500/14 text-amber-800 hover:bg-amber-500/22"
                                  }`}
                                >
                                  {unhappyBusy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <HeartHandshake className="w-3.5 h-3.5" />
                                  )}
                                  <span>Xoa dịu bất mãn</span>
                                </button>
                              )}

                              {showProfileBtn &&
                                onOpenEntity &&
                                actionKind !== "loan_list" &&
                                actionKind !== "transfer_list" && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenEntity(
                                      item.promiserRefKey,
                                      item.promiser || item.title,
                                      isClubRef ? "club" : "person",
                                      item.promiserUid || undefined
                                    )
                                  }
                                  className="surface-well hover:bg-accent-soft px-2.5 py-1.5 rounded-xl text-[11px] font-semibold ink-secondary hover:text-accent transition-colors inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <User className="w-3 h-3" />
                                  <span>Hồ sơ</span>
                                </button>
                              )}
                            </div>
                          );
                        })()}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================== SECTION 2: BOARD & AFFILIATES ===================== */}
      {data && activeSection === "board" && (
        <div className="space-y-4">
          {/* Club Climate, Job Security & Takeover Alert */}
          {(data.clubClimate.isInTakeoverProcess ||
            data.clubClimate.chairmanLookingToSell ||
            data.clubClimate.boardCulture ||
            data.clubClimate.supporterBoardInfluence ||
            jobSecurity !== null) && (
            <div className="surface-card rounded-2xl p-4 space-y-3">
              {(data.clubClimate.isInTakeoverProcess ||
                data.clubClimate.chairmanLookingToSell) && (
                <div
                  className={`rounded-xl p-3 flex items-center gap-2.5 text-xs font-semibold ${
                    dark
                      ? "bg-amber-500/18 text-amber-200"
                      : "bg-amber-500/14 text-amber-900"
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    {data.clubClimate.isInTakeoverProcess
                      ? "CLB đang trong quá trình chuyển giao quyền sở hữu (Takeover) — một số yêu cầu BLĐ hoặc quỹ chuyển nhượng có thể tạm khóa."
                      : "Chủ tịch CLB đang tìm kiếm đối tác chuyển nhượng lại CLB."}
                  </span>
                </div>
              )}

              <div
                className={`grid grid-cols-1 gap-3 ${
                  jobSecurity ? "md:grid-cols-3" : "md:grid-cols-2"
                }`}
              >
                {jobSecurity &&
                  (() => {
                    const secVis = getJobSecurityVisuals(jobSecurity.tone, dark);
                    const secCode = Math.max(
                      0,
                      Math.min(6, Math.trunc(data.clubClimate.jobSecurityStatus ?? 0))
                    );
                    const secPct = Math.round(((secCode + 1) / 7) * 100);
                    return (
                      <div className="surface-elevated rounded-xl p-3.5 flex flex-col justify-between gap-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                            An toàn ghế HLV
                          </div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${secVis.pill}`}
                          >
                            {jobSecurity.label}
                          </span>
                        </div>
                        <div className={`text-sm font-extrabold ${secVis.text}`}>
                          {jobSecurity.label}
                        </div>
                        <div className="h-1.5 w-full rounded-full surface-well overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${secVis.bar}`}
                            style={{ width: `${secPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })()}
                <div className="surface-elevated rounded-xl p-3.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                    Văn hóa Ban Lãnh Đạo (Board Culture)
                  </div>
                  <p className="mt-1 text-xs font-medium ink-primary">
                    {data.clubClimate.boardCulture || "Chưa có dữ liệu văn hóa BLĐ"}
                  </p>
                </div>
                <div className="surface-elevated rounded-xl p-3.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                    Tầm ảnh hưởng CĐV lên BLĐ
                  </div>
                  <p className="mt-1 text-xs font-medium ink-primary">
                    {data.clubClimate.supporterBoardInfluence || "Chưa có dữ liệu ảnh hưởng CĐV"}
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Club Vision & Board Objectives */}
          {visionObjectives.length > 0 && (
            <div className="surface-card rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold ink-primary flex items-center gap-2">
                    <Target className="w-4 h-4 text-accent" />
                    Tầm nhìn &amp; Mục tiêu Ban Lãnh Đạo ({visionObjectives.length})
                  </h3>
                  <p className="mt-0.5 text-[11px] ink-muted">
                    Kế hoạch chiến lược và tiêu chuẩn đánh giá trực tiếp từ Club Vision FM27.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {visionObjectives.map((obj, idx) => {
                  const meta = formatVisionObjectiveMeta(obj);
                  const impToneClass =
                    meta.importanceTone === "rose"
                      ? dark
                        ? "bg-rose-500/20 text-rose-300"
                        : "bg-rose-500/14 text-rose-700"
                      : meta.importanceTone === "amber"
                      ? dark
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-amber-500/14 text-amber-800"
                      : meta.importanceTone === "sky"
                      ? dark
                        ? "bg-sky-500/18 text-sky-300"
                        : "bg-sky-500/14 text-sky-700"
                      : meta.importanceTone === "emerald"
                      ? dark
                        ? "bg-emerald-500/18 text-emerald-300"
                        : "bg-emerald-500/14 text-emerald-700"
                      : "surface-well ink-secondary";

                  return (
                    <div
                      key={`${obj.title}_${obj.year || ""}_${idx}`}
                      className="surface-elevated rounded-xl p-3.5 flex flex-col justify-between gap-2"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="min-w-0">
                          <div className="text-xs font-bold ink-primary leading-snug">
                            {obj.title}
                          </div>
                          {obj.description && obj.description !== obj.title && (
                            <p className="mt-1 text-[11px] ink-secondary leading-relaxed">
                              {obj.description}
                            </p>
                          )}
                        </div>
                        {meta.yearLabel && (
                          <span className="px-2 py-0.5 rounded-md surface-well text-[10px] font-semibold ink-muted shrink-0 tabular-nums">
                            {meta.yearLabel}
                          </span>
                        )}
                      </div>

                      {(meta.importanceLabel || meta.statusLabel || meta.progressLabel) && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {meta.importanceLabel && (
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-semibold ${impToneClass}`}
                            >
                              {meta.importanceLabel}
                            </span>
                          )}
                          {meta.statusLabel && (
                            <span className="px-2 py-0.5 rounded-md surface-well text-[10px] font-semibold ink-primary">
                              {meta.statusLabel}
                            </span>
                          )}
                          {meta.progressLabel && (
                            <span className="px-2 py-0.5 rounded-md surface-well text-[10px] font-medium ink-secondary">
                              {meta.progressLabel}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 1-Click Native Board Request Triggers */}
          <div className="surface-card rounded-2xl p-5 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold ink-primary flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-accent" />
                  Lệnh nhanh Ban Lãnh Đạo & Tuyển dụng (1-Click Native FM27)
                </h3>
                <p className="mt-0.5 text-[11px] ink-muted">
                  Kích hoạt trực tiếp các ActionID chuẩn của FM27 trên CLB hiện tại.
                </p>
              </div>
              {readOnlyMode && (
                <span className="text-[11px] font-semibold ink-muted inline-flex items-center gap-1">
                  <Lock className="w-3 h-3" /> Tắt chế độ Chỉ đọc để thực thi
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-2.5">
              {GOVERNANCE_BOARD_ACTIONS.map((act) => {
                const isBusy = busyActionKey === `gov:${act.op}`;
                return (
                  <button
                    key={act.op}
                    type="button"
                    disabled={readOnlyMode || busyActionKey !== null}
                    onClick={() => void handleGovernanceAction(act.op, act.label)}
                    title={act.description}
                    className={`rounded-xl p-3 text-left transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      act.danger
                        ? dark
                          ? "bg-rose-500/14 hover:bg-rose-500/22 text-rose-200"
                          : "bg-rose-500/10 hover:bg-rose-500/16 text-rose-800"
                        : "surface-elevated hover:bg-accent-soft"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold ink-primary leading-snug">
                        {act.label}
                      </span>
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                      ) : act.group === "advert" ? (
                        <Briefcase className="w-3.5 h-3.5 ink-muted shrink-0" />
                      ) : act.group === "affiliate" ? (
                        <Handshake className="w-3.5 h-3.5 text-accent shrink-0" />
                      ) : (
                        <Landmark className="w-3.5 h-3.5 text-accent shrink-0" />
                      )}
                    </div>
                    <p className="mt-1 text-[10.5px] ink-muted line-clamp-2 leading-relaxed">
                      {act.description}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Board Requests Table */}
          <div className="surface-card rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold ink-primary">
                  Lịch sử & Yêu cầu BLĐ ({data.boardRequests.length})
                </h3>
                <p className="text-[11px] ink-muted">
                  Đang mở: {data.clubClimate.activeBoardRequestsCount} yêu cầu
                </p>
              </div>
            </div>

            {data.boardRequests.length === 0 ? (
              <div className="surface-well rounded-xl p-6 text-center text-xs ink-muted">
                Chưa ghi nhận yêu cầu BLĐ nào trong mùa giải này.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl surface-well">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="ink-muted text-[11px] uppercase tracking-wider">
                      <th className="py-2.5 px-3 font-semibold">Yêu cầu</th>
                      <th className="py-2.5 px-3 font-semibold">Trạng thái</th>
                      <th className="py-2.5 px-3 font-semibold">Kết quả</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Bắt đầu</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Kết thúc</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.boardRequests.map((req: BoardRequestItem) => (
                      <tr key={req.id} className="row-zebra row-interactive">
                        <td className="py-2.5 px-3 font-semibold ink-primary">
                          {req.name || "Yêu cầu BLĐ"}
                        </td>
                        <td className="py-2.5 px-3">
                          {(() => {
                            const rawStatus = (req.status ?? "").trim();
                            const isBareNumeric = /^\d+$/.test(rawStatus);
                            if (isBareNumeric && req.outcome?.trim()) {
                              return <span className="ink-muted">—</span>;
                            }
                            const statusLabel =
                              rawStatus && !isBareNumeric
                                ? rawStatus
                                : req.isActive
                                ? "Đang xử lý"
                                : "Đã kết thúc";
                            return (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md text-[10.5px] font-semibold ${
                                  req.isActive
                                    ? dark
                                      ? "bg-sky-500/20 text-sky-300"
                                      : "bg-sky-500/14 text-sky-700"
                                    : "surface-elevated ink-secondary"
                                }`}
                              >
                                {statusLabel}
                              </span>
                            );
                          })()}
                        </td>
                        <td className="py-2.5 px-3 ink-secondary">{req.outcome || "—"}</td>
                        <td className="py-2.5 px-3 text-right ink-muted tabular-nums">
                          {req.startDate || "—"}
                        </td>
                        <td className="py-2.5 px-3 text-right ink-muted tabular-nums">
                          {req.endDate || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Affiliated Clubs Grid */}
          <div className="surface-card rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold ink-primary flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-accent" />
                  CLB Liên kết / Sân sau ({data.affiliates.length})
                </h3>
                <p className="text-[11px] ink-muted">
                  Danh sách đối tác cho mượn, quyền ưu tiên mua và mở rộng mạng lưới tuyển trạch.
                </p>
              </div>
            </div>

            {data.affiliates.length === 0 ? (
              <div className="surface-well rounded-xl p-6 text-center text-xs ink-muted">
                CLB hiện chưa có liên kết CLB sân sau / chủ quản nào. Bạn có thể bấm{" "}
                <strong className="ink-primary">Xin CLB sân sau</strong> ở phía trên.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {data.affiliates.map((aff: AffiliateClubItem) => (
                  <div
                    key={`${aff.index}_${aff.uid}_${aff.name}`}
                    className="surface-elevated rounded-2xl p-4 flex items-start gap-3"
                  >
                    <ClubCrest
                      uid={aff.uid}
                      refKey={aff.refKey}
                      name={aff.name || "CLB"}
                      size="md"
                      dark={dark}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        {onOpenEntity && aff.refKey ? (
                          <button
                            type="button"
                            onClick={() => onOpenEntity(aff.refKey, aff.name, "club", aff.uid || undefined)}
                            className="text-sm font-bold ink-primary hover:text-accent transition-colors truncate inline-flex items-center gap-1 cursor-pointer"
                          >
                            <span className="truncate">{aff.name}</span>
                            <ArrowUpRight className="w-3.5 h-3.5 shrink-0 opacity-70" />
                          </button>
                        ) : (
                          <span className="text-sm font-bold ink-primary truncate">
                            {aff.name || `CLB liên kết #${aff.index + 1}`}
                          </span>
                        )}
                        {aff.fee && (
                          <span className="px-2 py-0.5 rounded-md surface-well text-[10.5px] font-semibold ink-secondary shrink-0 tabular-nums">
                            {aff.fee}
                          </span>
                        )}
                      </div>

                      {aff.relationshipType && (
                        <div className="mt-1">
                          <span className="px-2 py-0.5 rounded-md bg-accent-soft text-accent text-[10.5px] font-semibold">
                            {aff.relationshipType}
                          </span>
                        </div>
                      )}

                      {(aff.benefits || aff.description) && (
                        <p className="mt-2 text-xs ink-secondary leading-relaxed">
                          {aff.benefits || aff.description}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================== SECTION 3: CODE OF CONDUCT ===================== */}
      {data && activeSection === "conduct" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="surface-card rounded-2xl p-5 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider ink-muted">
                Vi phạm mùa này
              </span>
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                  data.codeOfConduct.offencesCount >= 4
                    ? dark
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-rose-500/14 text-rose-700"
                    : data.codeOfConduct.offencesCount > 0
                    ? dark
                      ? "bg-amber-500/20 text-amber-300"
                      : "bg-amber-500/14 text-amber-800"
                    : dark
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-emerald-500/14 text-emerald-700"
                }`}
              >
                <Gavel className="w-4 h-4" />
              </div>
            </div>

            <div>
              <div className="text-4xl font-extrabold ink-primary tabular-nums">
                {data.codeOfConduct.offencesCount}
              </div>
              <p className="mt-1.5 text-xs ink-secondary">
                {data.codeOfConduct.offencesThisSeason ||
                  (data.codeOfConduct.available
                    ? "Chưa ghi nhận vi phạm kỷ luật nào mùa này."
                    : "CLB chưa kích hoạt bộ Quy tắc ứng xử (Code of Conduct).")}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold ${
                  data.codeOfConduct.available
                    ? dark
                      ? "bg-emerald-500/18 text-emerald-300"
                      : "bg-emerald-500/14 text-emerald-700"
                    : "surface-elevated ink-muted"
                }`}
              >
                {data.codeOfConduct.available ? "Đang áp dụng" : "Chưa kích hoạt"}
              </span>
              {data.codeOfConduct.canEdit && (
                <span className="px-2.5 py-1 rounded-lg bg-accent-soft text-accent text-[11px] font-semibold">
                  Có thể chỉnh sửa
                </span>
              )}
            </div>
          </div>

          <div className="surface-card rounded-2xl p-5 lg:col-span-2 space-y-4">
            <div className="flex items-center gap-2">
              <Scale className="w-4 h-4 text-accent" />
              <h3 className="text-sm font-bold ink-primary">
                Chi tiết Kỷ luật & Quy tắc ứng xử (Code of Conduct)
              </h3>
            </div>

            <div className="surface-elevated rounded-xl p-4 space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                Vi phạm gần nhất
              </div>
              <p className="text-sm font-semibold ink-primary">
                {data.codeOfConduct.mostRecentOffence || "Không có vi phạm gần đây."}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="surface-well rounded-xl p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                  Trạng thái Quy tắc ứng xử
                </div>
                <div className="mt-1 text-xs font-bold ink-primary">
                  {formatCodeOfConductStatus(
                    data.codeOfConduct.status,
                    data.codeOfConduct.statusCode
                  )}
                </div>
              </div>
              <div className="surface-well rounded-xl p-3.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                  Đánh giá Kỷ luật phòng thay đồ
                </div>
                <div className="mt-1 text-xs font-semibold ink-primary">
                  {data.codeOfConduct.offencesCount === 0
                    ? "Kỷ luật thép — chưa có án phạt nào mùa này."
                    : data.codeOfConduct.offencesCount <= 3
                    ? "Trong tầm kiểm soát — tiếp tục duy trì mức phạt chuẩn."
                    : "Tần suất vi phạm cao — nên rà soát thẻ đỏ & kỷ luật tập luyện."}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================== SECTION 4: CAPTAINS & SET PIECES SYNC ===================== */}
      {data && activeSection === "captains" && (
        <div className="space-y-4">
          {/* Current Captain & Vice-Captain Spotlight */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {renderCaptainSpotCard("Đội trưởng hiện tại (Captain)", data.captains.captain, true)}
            {renderCaptainSpotCard(
              "Đội phó hiện tại (Vice-Captain)",
              data.captains.viceCaptain,
              false
            )}
          </div>

          {/* 1-Click Direct Sync Bar */}
          <div className="surface-card rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold ink-primary flex items-center gap-2">
                  <Target className="w-4 h-4 text-accent" />
                  Đồng bộ Trực tiếp Ban Cán sự &amp; Cố định vào FM27
                </h3>
                <p className="mt-0.5 text-[11px] ink-muted">
                  Tự chọn nhanh Đội trưởng hoặc đồng bộ lại phân công Tình huống cố định trực tiếp trong FM27.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={readOnlyMode || busyActionKey !== null}
                  onClick={() =>
                    void handleSetPieceSync("captain_quick_pick", "Auto-Pick Đội trưởng FM27")
                  }
                  className="btn-primary px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  {busyActionKey === "sp:captain_quick_pick" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  Auto-Pick Đội trưởng FM27
                </button>

                <button
                  type="button"
                  disabled={readOnlyMode || busyActionKey !== null}
                  onClick={() =>
                    void handleSetPieceSync(
                      "refresh_responsibilities",
                      "Đồng bộ Phân công Cố định"
                    )
                  }
                  className="btn-tonal px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  {busyActionKey === "sp:refresh_responsibilities" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  Đồng bộ Phân công Cố định
                </button>
              </div>
            </div>
          </div>

          {/* RAM-Ranked Captain Candidates Table */}
          <div className="surface-card rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold ink-primary flex items-center gap-2">
                  <Award className="w-4 h-4 text-accent" />
                  Bảng Xếp hạng Ứng viên Thủ lĩnh (Top {rankedCandidates.length})
                </h3>
                <p className="text-[11px] ink-muted">
                  Công thức chấm điểm: Leadership × 45% + Determination × 25% + Teamwork × 20% +
                  Kinh nghiệm tuổi × 10%. Bấm tiêu đề cột để sắp xếp hoặc chỉ định trực tiếp.
                </p>
              </div>
              {data.ramTurbo && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-accent-soft text-accent text-[11px] font-semibold">
                  <Cpu className="w-3 h-3" />
                  Đọc chỉ số trực tiếp từ RAM
                </span>
              )}
            </div>

            {sortedCaptainCandidates.length === 0 ? (
              <div className="surface-well rounded-xl p-6 text-center text-xs ink-muted">
                <Users className="w-6 h-6 mx-auto mb-1.5 opacity-60" />
                Chưa có danh sách ứng viên Đội trưởng từ FM27.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl surface-well">
                <table className="w-full text-left text-xs min-w-[780px]">
                  <thead>
                    <tr className="ink-muted text-[11px] uppercase tracking-wider">
                      {(
                        [
                          { key: "rank", label: "#", align: "left", width: "w-12" },
                          { key: "name", label: "Cầu thủ", align: "left" },
                          { key: "age", label: "Tuổi", align: "center" },
                          { key: "leadership", label: "Leadership", align: "center" },
                          { key: "determination", label: "Determination", align: "center" },
                          { key: "teamwork", label: "Teamwork", align: "center" },
                          { key: "score", label: "Điểm Thủ lĩnh", align: "right" },
                        ] as ReadonlyArray<{
                          key: CaptainSortKey;
                          label: string;
                          align: "left" | "center" | "right";
                          width?: string;
                        }>
                      ).map((col) => {
                        const isSorted = captainSortKey === col.key;
                        return (
                          <th
                            key={col.key}
                            className={`py-2.5 px-3 font-semibold whitespace-nowrap ${
                              col.width ?? ""
                            } ${
                              col.align === "center"
                                ? "text-center"
                                : col.align === "right"
                                ? "text-right"
                                : "text-left"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => handleCaptainSort(col.key)}
                              className={`inline-flex items-center gap-1 cursor-pointer hover:ink-primary transition-colors ${
                                isSorted ? "text-accent" : "ink-muted"
                              }`}
                            >
                              <span>{col.label}</span>
                              {isSorted ? (
                                captainSortAsc ? (
                                  <ArrowUp className="w-3 h-3" />
                                ) : (
                                  <ArrowDown className="w-3 h-3" />
                                )
                              ) : (
                                <ArrowUpDown className="w-3 h-3 opacity-45" />
                              )}
                            </button>
                          </th>
                        );
                      })}
                      <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">
                        Chỉ định
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedCaptainCandidates.map((cand: RankedCaptainCandidate) => {
                      const curCap = data.captains.captain;
                      const curVice = data.captains.viceCaptain;
                      const isCurrentCaptain =
                        Boolean(cand.isCaptain) ||
                        Boolean(
                          curCap &&
                            ((cand.uid > 0 && cand.uid === curCap.uid) ||
                              (cand.refKey && cand.refKey === curCap.refKey))
                        );
                      const isCurrentVice =
                        Boolean(cand.isViceCaptain) ||
                        Boolean(
                          curVice &&
                            ((cand.uid > 0 && cand.uid === curVice.uid) ||
                              (cand.refKey && cand.refKey === curVice.refKey))
                        );

                      return (
                        <tr
                          key={`${cand.refKey}_${cand.uid}`}
                          onContextMenu={
                            cand.refKey
                              ? (e) =>
                                  personMenu.open(e, {
                                    refKey: cand.refKey,
                                    name: cand.name,
                                    uid: cand.uid || undefined,
                                    isMine: true,
                                  })
                              : undefined
                          }
                          className="row-zebra row-interactive"
                        >
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-flex items-center justify-center w-6 h-6 rounded-lg text-[11px] font-bold tabular-nums ${getRankBadgeClass(
                                cand.rank,
                                dark
                              )}`}
                            >
                              {cand.rank}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <GameAvatar
                                uid={cand.uid}
                                refKey={cand.refKey}
                                name={cand.name}
                                kind="person"
                                size="xs"
                                dark={dark}
                              />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5">
                                  {onOpenEntity && cand.refKey ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onOpenEntity(
                                          cand.refKey,
                                          cand.name,
                                          "person",
                                          cand.uid || undefined
                                        )
                                      }
                                      className="font-bold ink-primary hover:text-accent transition-colors truncate inline-flex items-center gap-1 cursor-pointer"
                                    >
                                      <span className="truncate">{cand.name}</span>
                                      <ArrowUpRight className="w-3 h-3 shrink-0 opacity-60" />
                                    </button>
                                  ) : (
                                    <span className="font-bold ink-primary truncate">
                                      {cand.name}
                                    </span>
                                  )}

                                  {isCurrentCaptain && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                                        dark
                                          ? "bg-amber-400/22 text-amber-200"
                                          : "bg-amber-500/20 text-amber-800"
                                      }`}
                                    >
                                      Đội trưởng
                                    </span>
                                  )}
                                  {isCurrentVice && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${
                                        dark
                                          ? "bg-sky-500/20 text-sky-300"
                                          : "bg-sky-500/15 text-sky-700"
                                      }`}
                                    >
                                      Đội phó
                                    </span>
                                  )}
                                </div>
                                {cand.position && (
                                  <div className="text-[10.5px] ink-muted">{cand.position}</div>
                                )}
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-center tabular-nums ink-secondary">
                            {cand.age > 0 ? cand.age : "—"}
                          </td>
                          <td className="py-2.5 px-3 text-center tabular-nums">
                            <span
                              className={`inline-block min-w-[28px] px-1.5 py-0.5 rounded-md font-bold ${getAttrPillClass(
                                cand.leadership,
                                dark
                              )}`}
                            >
                              {cand.leadership}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-center tabular-nums">
                            <span
                              className={`inline-block min-w-[28px] px-1.5 py-0.5 rounded-md font-semibold ${getAttrPillClass(
                                cand.determination,
                                dark
                              )}`}
                            >
                              {cand.determination}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-center tabular-nums">
                            <span
                              className={`inline-block min-w-[28px] px-1.5 py-0.5 rounded-md font-semibold ${getAttrPillClass(
                                cand.teamwork,
                                dark
                              )}`}
                            >
                              {cand.teamwork}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              <div className="w-16 h-1.5 rounded-full surface-elevated overflow-hidden hidden sm:block">
                                <div
                                  className="h-full rounded-full bg-accent"
                                  style={{ width: `${cand.scorePct}%` }}
                                />
                              </div>
                              <span className="font-extrabold ink-primary tabular-nums min-w-[42px]">
                                {cand.score.toFixed(1)}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              {isCurrentCaptain ? (
                                <span
                                  className={`px-2 py-1 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 ${
                                    dark
                                      ? "bg-amber-400/18 text-amber-200"
                                      : "bg-amber-500/16 text-amber-800"
                                  }`}
                                >
                                  <Crown className="w-3 h-3" />
                                  Đang giữ
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={
                                    readOnlyMode ||
                                    assigningCaptain ||
                                    !cand.refKey
                                  }
                                  onClick={() =>
                                    setPendingCaptainAssign({
                                      candidate: cand,
                                      role: "captain",
                                    })
                                  }
                                  className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                    dark
                                      ? "bg-amber-400/16 text-amber-200 hover:bg-amber-400/26"
                                      : "bg-amber-500/14 text-amber-800 hover:bg-amber-500/22"
                                  }`}
                                >
                                  Đặt Đội trưởng
                                </button>
                              )}

                              {isCurrentVice ? (
                                <span
                                  className={`px-2 py-1 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 ${
                                    dark
                                      ? "bg-sky-500/18 text-sky-300"
                                      : "bg-sky-500/15 text-sky-700"
                                  }`}
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  Đang giữ
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={
                                    readOnlyMode ||
                                    assigningCaptain ||
                                    !cand.refKey
                                  }
                                  onClick={() =>
                                    setPendingCaptainAssign({
                                      candidate: cand,
                                      role: "vice",
                                    })
                                  }
                                  className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold transition-all cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                    dark
                                      ? "bg-sky-500/16 text-sky-300 hover:bg-sky-500/26"
                                      : "bg-sky-500/14 text-sky-700 hover:bg-sky-500/22"
                                  }`}
                                >
                                  Đặt Đội phó
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================== CAPTAIN ASSIGNMENT CONFIRMATION MODAL ===================== */}
      {pendingCaptainAssign &&
        (() => {
          const { candidate, role } = pendingCaptainAssign;
          const isCap = role === "captain";
          const roleLabel = isCap ? "Đội trưởng" : "Đội phó";
          const currentHolder = isCap
            ? data?.captains?.captain ?? null
            : data?.captains?.viceCaptain ?? null;

          return (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm animate-enter"
              role="dialog"
              aria-modal="true"
              aria-labelledby="captain-assign-modal-title"
              onClick={() => {
                if (!assigningCaptain) setPendingCaptainAssign(null);
              }}
            >
              <div
                className="surface-modal rounded-2xl p-5 w-full max-w-md space-y-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        isCap
                          ? dark
                            ? "bg-amber-400/20 text-amber-300"
                            : "bg-amber-500/18 text-amber-700"
                          : dark
                          ? "bg-sky-400/20 text-sky-300"
                          : "bg-sky-500/16 text-sky-700"
                      }`}
                    >
                      <Crown className="w-4 h-4" />
                    </div>
                    <div>
                      <h3
                        id="captain-assign-modal-title"
                        className="text-sm font-bold ink-primary"
                      >
                        Xác nhận chỉ định {roleLabel}
                      </h3>
                      <p className="text-[11px] ink-muted">
                        Cập nhật trực tiếp Ban Cán sự trong FM27
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={assigningCaptain}
                    onClick={() => setPendingCaptainAssign(null)}
                    aria-label="Đóng"
                    className="btn-ghost w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer disabled:opacity-45"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Target Player Card */}
                <div className="surface-elevated rounded-xl p-3.5 flex items-center gap-3">
                  <GameAvatar
                    uid={candidate.uid}
                    refKey={candidate.refKey}
                    name={candidate.name}
                    kind="person"
                    size="sm"
                    dark={dark}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold ink-primary truncate">
                        {candidate.name}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                          isCap
                            ? dark
                              ? "bg-amber-400/22 text-amber-200"
                              : "bg-amber-500/20 text-amber-800"
                            : dark
                            ? "bg-sky-500/20 text-sky-300"
                            : "bg-sky-500/15 text-sky-700"
                        }`}
                      >
                        {roleLabel} mới
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                      {candidate.position && (
                        <span className="px-1.5 py-0.5 rounded-md surface-well ink-secondary">
                          {candidate.position}
                        </span>
                      )}
                      {candidate.age > 0 && (
                        <span className="px-1.5 py-0.5 rounded-md surface-well ink-muted">
                          {candidate.age} tuổi
                        </span>
                      )}
                      <span
                        className={`px-1.5 py-0.5 rounded-md font-bold ${getAttrPillClass(
                          candidate.leadership,
                          dark
                        )}`}
                      >
                        LĐ {candidate.leadership}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-md font-semibold ${getAttrPillClass(
                          candidate.determination,
                          dark
                        )}`}
                      >
                        QT {candidate.determination}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-md font-semibold ${getAttrPillClass(
                          candidate.teamwork,
                          dark
                        )}`}
                      >
                        ĐĐ {candidate.teamwork}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Replaced Holder Info */}
                <div className="surface-well rounded-xl px-3.5 py-2.5 text-xs flex items-center justify-between gap-2">
                  <span className="ink-muted">Thay thế {roleLabel.toLowerCase()} hiện tại:</span>
                  <span className="font-bold ink-primary truncate">
                    {currentHolder?.name || "Chưa chỉ định"}
                  </span>
                </div>

                {/* Morale Warning */}
                <div
                  className={`rounded-xl p-3 flex items-start gap-2.5 text-xs leading-relaxed ${
                    dark
                      ? "bg-amber-500/16 text-amber-200"
                      : "bg-amber-500/12 text-amber-900"
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Thay đổi ban cán sự giữa mùa có thể ảnh hưởng đến tinh thần của cầu thủ cũ và
                    phòng thay đồ.
                  </span>
                </div>

                {/* Modal Actions */}
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={assigningCaptain}
                    onClick={() => setPendingCaptainAssign(null)}
                    className="btn-tonal px-4 py-2 rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-45"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={readOnlyMode || assigningCaptain}
                    onClick={() => void handleConfirmCaptainAssign()}
                    className="btn-primary px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                  >
                    {assigningCaptain ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Crown className="w-3.5 h-3.5" />
                    )}
                    <span>Xác nhận chỉ định</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
    </div>
  );
};
