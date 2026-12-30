import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArchiveRestore,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Ban,
  BookOpen,
  Brain,
  Briefcase,
  Building2,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Crown,
  Download,
  FolderOpen,
  Gamepad2,
  HeartPulse,
  Info,
  Layers,
  Loader2,
  Play,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  Smile,
  Snowflake,
  Sparkles,
  Star,
  User,
  Users,
  Wand2,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { ClubCrest, GameAvatar } from "./GameAvatar";
import {
  effectivePotential,
  formatIsoDateDisplay,
  formatPotentialBadge,
  isValidIsoDate,
} from "../utils/fieldMeta";
import {
  formatWageByPeriod,
  getWagePeriodLabel,
  getWagePeriodSuffix,
} from "../utils/displayUnits";
import {
  classifyInjurySeverity,
  formatInjuryDaysRange,
  matchInjuryEntry,
} from "../utils/injuryCatalog";
import {
  AUDIT_CATEGORY_LABELS,
  computeClubAuditReport,
  type AuditIssueCategory,
  type AuditIssueSeverity,
  type AuditQuickAction,
  type ClubAuditIssue,
} from "../utils/clubAudit";
import { formatMoney, normalizeSearch } from "../utils/text";
import type {
  ClubAuditPlayer,
  ClubAuditResponse,
  NavTab,
  RamInjuryEntry,
  SquadPlayer,
  StatusResponse,
  WagePeriod,
} from "../types";
import { AbilityRing } from "./AbilityRing";
import {
  parseContractExpirySortValue,
  parseWageSortValue,
  TableColumnPicker,
  usePersistedColumns,
  type TableColumnDef,
} from "./TableColumnPicker";
import { SquadAgeCurveChart } from "./charts/SquadAgeCurveChart";

export interface DashboardViewProps {
  status: StatusResponse | null;
  squad: SquadPlayer[];
  activeVaultCount: number;
  activeFreezeCount: number;
  onNavigate: (tab: NavTab, clubSubTab?: string) => void;
  onOpenPlayer: (p: SquadPlayer) => void;
  onLoadViewed: () => void;
  onRunQuickAction: (action: string, target: string, label: string) => Promise<void>;
  dark: boolean;
  staffCount?: number;
  teamsCount?: number;
  gameDate?: string;
  onOpenStaffScope?: () => void;
  clubAudit?: ClubAuditResponse | null;
  clubAuditLoading?: boolean;
  onRefreshClubAudit?: () => Promise<void>;
  onAuditQuickFix?: (issue: ClubAuditIssue) => Promise<void>;
  onAuditQuickFixAll?: (
    issues: ClubAuditIssue[],
    onProgress?: (done: number, total: number, currentLabel: string) => void
  ) => Promise<void>;
  onOpenCoachingOptimizer?: () => void;
  wagePeriod?: WagePeriod;
  injuryCatalog?: RamInjuryEntry[];
  onOpenInjuryDictionary?: (initialQuery?: string) => void;
  fmProcessRunning?: boolean;
  launchingGame?: boolean;
  onLaunchGame?: () => void;
  loadingLastSave?: boolean;
  onLoadLastSave?: () => void;
  bridgeSetup?: {
    state: string;
    busy: boolean;
    progressLabel?: string;
    message?: string;
    onInstallBepInEx?: () => void;
    onPickGameFolder: () => void;
    onSyncNow: () => void;
  };
}

function getPositionBadgeClass(position?: string, isGk?: boolean, dark?: boolean): string {
  if (isGk) {
    return dark ? "bg-amber-400/16 text-amber-300" : "bg-amber-500/15 text-amber-700";
  }
  const norm = normalizeSearch(position || "");
  if (!norm) return "surface-elevated ink-secondary";
  const primary = norm.split(/[,/]/)[0]?.trim() || norm;
  if (/^(gk|tm|goalkeeper|thu mon)\b/.test(primary)) {
    return dark ? "bg-amber-400/16 text-amber-300" : "bg-amber-500/15 text-amber-700";
  }
  if (/^(d|dc|dl|dr|wb|wbl|wbr|sw|def|defender|hau ve|trung ve)\b/.test(primary)) {
    return dark ? "bg-sky-400/16 text-sky-300" : "bg-sky-500/15 text-sky-700";
  }
  if (/^(dm|m|mc|ml|mr|am|amc|aml|amr|mid|midfielder|tien ve)\b/.test(primary)) {
    return dark
      ? "bg-emerald-400/16 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (/^(st|sc|cf|fc|fw|s|f|striker|forward|tien dao)\b/.test(primary)) {
    return dark ? "bg-rose-400/16 text-rose-300" : "bg-rose-500/15 text-rose-700";
  }
  return "surface-elevated ink-secondary";
}

const AUDIT_CATEGORY_ORDER: readonly AuditIssueCategory[] = [
  "contract",
  "medical",
  "injury_risk",
  "clause",
  "morale",
  "wage",
];

type AuditColumnId =
  | "severity"
  | "category"
  | "player"
  | "position"
  | "ca"
  | "pa"
  | "age"
  | "wage"
  | "contractExpiry"
  | "issue";

type AuditSortKey = AuditColumnId | "action";

const AUDIT_TABLE_COLUMNS: readonly TableColumnDef<AuditColumnId>[] = [
  {
    id: "severity",
    label: "Mức độ",
    group: "core",
    defaultVisible: true,
    minimal: true,
  },
  {
    id: "category",
    label: "Nhóm vấn đề",
    shortLabel: "Nhóm",
    group: "core",
    defaultVisible: true,
    minimal: true,
  },
  {
    id: "player",
    label: "Cầu thủ",
    group: "core",
    defaultVisible: true,
    minimal: true,
    locked: true,
  },
  {
    id: "position",
    label: "Vị trí",
    group: "core",
    defaultVisible: true,
  },
  {
    id: "issue",
    label: "Vấn đề & Chi tiết",
    shortLabel: "Vấn đề",
    group: "core",
    defaultVisible: true,
    minimal: true,
    locked: true,
  },
  {
    id: "ca",
    label: "CA (Năng lực)",
    shortLabel: "CA",
    group: "extra",
    defaultVisible: false,
  },
  {
    id: "pa",
    label: "PA (Tiềm năng)",
    shortLabel: "PA",
    group: "extra",
    defaultVisible: false,
  },
  {
    id: "age",
    label: "Tuổi",
    group: "extra",
    defaultVisible: false,
  },
  {
    id: "wage",
    label: "Lương tuần",
    group: "extra",
    defaultVisible: false,
  },
  {
    id: "contractExpiry",
    label: "Hạn hợp đồng",
    shortLabel: "Hạn HĐ",
    group: "extra",
    defaultVisible: false,
  },
];

const AUDIT_SEVERITY_WEIGHT: Readonly<Record<AuditIssueSeverity, number>> = {
  critical: 3,
  warning: 2,
  info: 1,
};

const AUDIT_CATEGORY_PRIORITY: Readonly<Record<AuditIssueCategory, number>> = {
  medical: 0,
  contract: 1,
  clause: 2,
  injury_risk: 3,
  morale: 4,
  wage: 5,
};

function getPositionSortRank(position?: string, isGk?: boolean): number {
  if (isGk) return 0;
  const norm = normalizeSearch(position || "");
  if (!norm) return 4;
  const primary = norm.split(/[,/]/)[0]?.trim() || norm;
  if (/^(gk|tm|goalkeeper|thu mon)\b/.test(primary)) return 0;
  if (/^(d|dc|dl|dr|wb|wbl|wbr|sw|def|defender|hau ve|trung ve)\b/.test(primary)) {
    return 1;
  }
  if (/^(dm|m|mc|ml|mr|am|amc|aml|amr|mid|midfielder|tien ve)\b/.test(primary)) {
    return 2;
  }
  if (/^(st|sc|cf|fc|fw|s|f|striker|forward|tien dao)\b/.test(primary)) return 3;
  return 4;
}

interface AuditPlayerMeta {
  ca: number;
  pa: number;
  age: number;
  wage: number;
  contractExpiry: string;
  isGoalkeeper?: boolean;
  isInjured?: boolean;
  injuryText?: string;
}

function buildDashboardInjuryTooltip(
  injuryText: string | undefined,
  entry: RamInjuryEntry | null,
  canOpenDict: boolean
): string {
  const raw = injuryText?.trim();
  if (!entry) {
    const base = raw || "Đang chấn thương";
    return canOpenDict ? `${base} • Bấm để tra từ điển chấn thương` : base;
  }
  const severity = classifyInjurySeverity(entry);
  const daysRange = formatInjuryDaysRange(entry);
  const parts: string[] = [entry.name || raw || "Đang chấn thương"];
  if (daysRange && daysRange !== "—") {
    parts.push(daysRange);
  }
  parts.push(`Mức độ: ${severity.label}`);
  const flags: string[] = [];
  if (entry.isRecurring) flags.push("Dễ tái phát");
  if (entry.contagious) flags.push("Lây nhiễm");
  if (flags.length > 0) {
    parts.push(flags.join(" / "));
  }
  if (raw && raw.toLowerCase() !== (entry.name || "").toLowerCase()) {
    parts.push(raw);
  }
  if (canOpenDict) {
    parts.push("Bấm để mở từ điển chấn thương");
  }
  return parts.join(" • ");
}

function getHealthScoreTone(score: number, dark: boolean): {
  stroke: string;
  badgeCls: string;
  textCls: string;
} {
  if (score >= 85) {
    return {
      stroke: dark ? "#34d399" : "#10b981",
      badgeCls: dark
        ? "bg-emerald-400/18 text-emerald-300"
        : "bg-emerald-500/15 text-emerald-700",
      textCls: dark ? "text-emerald-400" : "text-emerald-600",
    };
  }
  if (score >= 70) {
    return {
      stroke: dark ? "#38bdf8" : "#0ea5e9",
      badgeCls: dark ? "bg-sky-400/18 text-sky-300" : "bg-sky-500/15 text-sky-700",
      textCls: dark ? "text-sky-400" : "text-sky-600",
    };
  }
  if (score >= 50) {
    return {
      stroke: dark ? "#fbbf24" : "#f59e0b",
      badgeCls: dark
        ? "bg-amber-400/18 text-amber-300"
        : "bg-amber-500/16 text-amber-700",
      textCls: dark ? "text-amber-400" : "text-amber-600",
    };
  }
  return {
    stroke: dark ? "#fb7185" : "#f43f5e",
    badgeCls: dark
      ? "bg-rose-400/18 text-rose-300"
      : "bg-rose-500/15 text-rose-700",
    textCls: dark ? "text-rose-400" : "text-rose-600",
  };
}

function getAuditSeverityMeta(
  severity: AuditIssueSeverity,
  dark: boolean
): { label: string; cls: string } {
  switch (severity) {
    case "critical":
      return {
        label: "Nguy cấp",
        cls: dark
          ? "bg-rose-400/18 text-rose-300"
          : "bg-rose-500/15 text-rose-700",
      };
    case "warning":
      return {
        label: "Cảnh báo",
        cls: dark
          ? "bg-amber-400/18 text-amber-300"
          : "bg-amber-500/16 text-amber-700",
      };
    case "info":
    default:
      return {
        label: "Lưu ý",
        cls: dark ? "bg-sky-400/18 text-sky-300" : "bg-sky-500/15 text-sky-700",
      };
  }
}

function getAuditQuickActionMeta(
  action: AuditQuickAction | undefined,
  dark: boolean
): {
  label: string;
  previewChange: string;
  isDirectFix: boolean;
  icon: React.ComponentType<{ className?: string }>;
  iconCls: string;
} {
  switch (action) {
    case "extend_contract":
      return {
        label: "Gia hạn +2 năm",
        previewChange: "Gia hạn hạn hợp đồng thêm +2 năm (tự lưu Kho gốc)",
        isDirectFix: true,
        icon: CalendarPlus,
        iconCls: dark ? "text-violet-400" : "text-violet-600",
      };
    case "peak_fitness":
      return {
        label: "Hồi thể lực",
        previewChange: "Đặt Thể lực & Độ bén trận đấu lên 100% (tự lưu Kho gốc)",
        isDirectFix: true,
        icon: Zap,
        iconCls: dark ? "text-sky-400" : "text-sky-600",
      };
    case "heal_injury":
      return {
        label: "Chữa chấn thương",
        previewChange: "Xóa sạch toàn bộ chấn thương hiện tại (lệnh gốc FM27)",
        isDirectFix: true,
        icon: HeartPulse,
        iconCls: dark ? "text-emerald-400" : "text-emerald-600",
      };
    case "remove_ban":
      return {
        label: "Gỡ treo giò",
        previewChange: "Xóa toàn bộ án treo giò & thẻ phạt (lệnh gốc FM27)",
        isDirectFix: true,
        icon: Ban,
        iconCls: dark ? "text-amber-400" : "text-amber-600",
      };
    case "clear_unhappiness":
      return {
        label: "Xóa bất mãn",
        previewChange: "Hóa giải bất mãn & cải thiện tâm lý phòng thay đồ (lệnh gốc FM27)",
        isDirectFix: true,
        icon: Smile,
        iconCls: dark ? "text-cyan-400" : "text-cyan-600",
      };
    case "open_editor":
    default:
      return {
        label: "Mở Trình sửa",
        previewChange: "Mở hồ sơ cầu thủ trong Trình chỉnh sửa",
        isDirectFix: false,
        icon: ArrowUpRight,
        iconCls: "text-[var(--ink-muted)] group-hover:text-[var(--accent)] transition-colors",
      };
  }
}

interface AuditIssueTooltipCellProps {
  issue: ClubAuditIssue;
  sev: { label: string; cls: string };
  categoryLabel: string;
  actionMeta: ReturnType<typeof getAuditQuickActionMeta>;
  isGoalkeeper?: boolean;
  matchedInjury?: RamInjuryEntry | null;
  dark: boolean;
}

const AuditIssueTooltipCell: React.FC<AuditIssueTooltipCellProps> = ({
  issue,
  sev,
  categoryLabel,
  actionMeta,
  isGoalkeeper,
  matchedInjury,
  dark,
}) => {
  const triggerRef = useRef<HTMLDivElement | null>(null);
  const [tipPos, setTipPos] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    accent?: string;
  } | null>(null);

  const showTip = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const tipW = Math.min(344, vw - 24);
    const left = Math.max(12, Math.min(vw - tipW - 12, rect.left));
    const accent = el.closest("[data-accent]")?.getAttribute("data-accent") || undefined;
    if (rect.top > 190) {
      setTipPos({ left, bottom: vh - rect.top + 8, accent });
    } else {
      setTipPos({ left, top: rect.bottom + 8, accent });
    }
  }, []);

  const hideTip = useCallback(() => setTipPos(null), []);

  useEffect(() => {
    if (!tipPos) return;
    const dismiss = () => setTipPos(null);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    window.addEventListener("blur", dismiss);
    return () => {
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("blur", dismiss);
    };
  }, [tipPos]);

  const iconCls =
    issue.severity === "critical"
      ? dark
        ? "text-rose-400"
        : "text-rose-600"
      : issue.severity === "warning"
      ? dark
        ? "text-amber-400"
        : "text-amber-600"
      : dark
      ? "text-sky-400"
      : "text-sky-600";

  const iconBgCls =
    issue.severity === "critical"
      ? dark
        ? "bg-rose-400/14 text-rose-400"
        : "bg-rose-500/14 text-rose-600"
      : issue.severity === "warning"
      ? dark
        ? "bg-amber-400/14 text-amber-400"
        : "bg-amber-500/14 text-amber-600"
      : dark
      ? "bg-sky-400/14 text-sky-400"
      : "bg-sky-500/14 text-sky-600";

  const ActionIcon = actionMeta.icon;

  return (
    <>
      <div
        ref={triggerRef}
        onMouseEnter={showTip}
        onMouseLeave={hideTip}
        onFocus={showTip}
        onBlur={hideTip}
        tabIndex={0}
        className="group/issue flex items-center gap-1.5 min-w-0 py-0.5 outline-none"
      >
        <span
          aria-hidden="true"
          className={`inline-flex items-center justify-center w-[16px] h-[16px] rounded-full shrink-0 transition-transform group-hover/issue:scale-110 ${iconBgCls}`}
        >
          <svg
            viewBox="0 0 12 12"
            className="w-2.5 h-2.5 shrink-0"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M6 2.2v4.3"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
            />
            <circle cx="6" cy="9.25" r="1.05" fill="currentColor" />
          </svg>
        </span>
        <div className="text-[11.5px] ink-secondary truncate min-w-0">
          <span className="font-semibold ink-primary">{issue.title}</span>
          {issue.detail && (
            <>
              <span className="ink-muted mx-1">·</span>
              <span>{issue.detail}</span>
            </>
          )}
        </div>
      </div>

      {tipPos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="tooltip"
            data-accent={tipPos.accent}
            className={`${
              dark ? "dark" : ""
            } fixed z-[140] w-[344px] max-w-[calc(100vw-24px)] surface-modal rounded-xl p-3 pointer-events-none space-y-2 animate-enter`}
            style={{
              left: tipPos.left,
              top: tipPos.top,
              bottom: tipPos.bottom,
            }}
          >
            {/* Header pills + player identity */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] font-bold leading-none shrink-0 ${sev.cls}`}
                >
                  {sev.label}
                </span>
                <span className="surface-well ink-secondary inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold leading-none truncate">
                  {categoryLabel}
                </span>
              </div>
              <div className="flex items-center gap-1.5 min-w-0 shrink-0">
                <span className="text-[11px] font-bold ink-primary truncate max-w-[120px]">
                  {issue.playerName}
                </span>
                {issue.position && (
                  <span
                    className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold tracking-tight leading-none shrink-0 ${getPositionBadgeClass(
                      issue.position,
                      isGoalkeeper,
                      dark
                    )}`}
                  >
                    {issue.position}
                  </span>
                )}
              </div>
            </div>

            {/* Issue title + full untruncated description */}
            <div className="space-y-1">
              <div className="flex items-center gap-1.5">
                <AlertCircle
                  className={`w-3.5 h-3.5 shrink-0 ${iconCls}`}
                  strokeWidth={2.3}
                />
                <span className="text-[12.5px] font-bold ink-primary leading-snug">
                  {issue.title}
                </span>
              </div>
              {issue.detail && (
                <p className="text-[11.5px] ink-secondary leading-relaxed break-words">
                  {issue.detail}
                </p>
              )}
            </div>

            {matchedInjury &&
              (() => {
                const injSev = classifyInjurySeverity(matchedInjury);
                const injDays = formatInjuryDaysRange(matchedInjury);
                return (
                  <div
                    className={`rounded-lg px-2.5 py-1.5 text-[10.5px] leading-snug space-y-1 ${
                      dark ? injSev.darkClass : injSev.lightClass
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-bold">
                      <span className="truncate">{matchedInjury.name}</span>
                      <span className="shrink-0">{injSev.label}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 opacity-90 font-semibold">
                      {injDays !== "—" && <span>Khung nghỉ: {injDays}</span>}
                      {matchedInjury.isRecurring && <span>· Dễ tái phát</span>}
                      {matchedInjury.contagious && <span>· Lây nhiễm</span>}
                    </div>
                  </div>
                );
              })()}

            {/* Suggested quick action footer */}
            <div className="surface-well rounded-lg px-2.5 py-1.5 flex items-start gap-2 text-[11px]">
              <ActionIcon
                className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${actionMeta.iconCls}`}
              />
              <div className="min-w-0 flex-1 leading-snug">
                <span className="font-semibold ink-primary">{actionMeta.label}</span>
                <span className="ink-muted"> · {actionMeta.previewChange}</span>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

interface QuickActionDef {
  action: string;
  target: string;
  title: string;
  sub: string;
  icon: React.ComponentType<{ className?: string }>;
  toneDark: string;
  toneLight: string;
}

const QUICK_ACTIONS: QuickActionDef[] = [
  {
    action: "TeamRemoveAllInjuries",
    target: "team",
    title: "Chữa chấn thương toàn đội",
    sub: "Xóa sạch toàn bộ ca chấn thương ngay lập tức",
    icon: HeartPulse,
    toneDark: "text-emerald-400 bg-emerald-400/12",
    toneLight: "text-emerald-600 bg-emerald-500/12",
  },
  {
    action: "TeamChangeAllMorale",
    target: "team",
    title: "Kéo tinh thần cả đội lên Max",
    sub: "Đẩy Morale toàn bộ cầu thủ lên đỉnh cao",
    icon: Sparkles,
    toneDark: "text-sky-400 bg-sky-400/12",
    toneLight: "text-sky-600 bg-sky-500/12",
  },
  {
    action: "TeamRemoveAllUnhappiness",
    target: "team",
    title: "Xóa mọi bất mãn phòng thay đồ",
    sub: "Giải quyết triệt để phàn nàn về hợp đồng & thi đấu",
    icon: Smile,
    toneDark: "text-amber-400 bg-amber-400/12",
    toneLight: "text-amber-600 bg-amber-500/12",
  },
  {
    action: "TeamMaximiseTacticalUnderstanding",
    target: "team",
    title: "Max độ thông thạo chiến thuật",
    sub: "Đưa Tactical Familiarity lên 100% lập tức",
    icon: Brain,
    toneDark: "text-pink-400 bg-pink-400/12",
    toneLight: "text-pink-600 bg-pink-500/12",
  },
  {
    action: "TeamImproveTeamCohesion",
    target: "team",
    title: "Tăng độ gắn kết đội hình",
    sub: "Nâng Team Cohesion để các tuyến phối hợp ăn ý lập tức",
    icon: Users,
    toneDark: "text-teal-400 bg-teal-400/12",
    toneLight: "text-teal-600 bg-teal-500/12",
  },
  {
    action: "TeamRemoveAllBans",
    target: "team",
    title: "Gỡ toàn bộ án treo giò",
    sub: "Xóa sạch thẻ đỏ, cấm thi đấu và án kỷ luật toàn đội",
    icon: Ban,
    toneDark: "text-rose-400 bg-rose-400/12",
    toneLight: "text-rose-600 bg-rose-500/12",
  },
];

export const DashboardView: React.FC<DashboardViewProps> = ({
  status,
  squad,
  activeVaultCount,
  activeFreezeCount,
  onNavigate,
  onOpenPlayer,
  onLoadViewed: _onLoadViewed,
  onRunQuickAction,
  dark,
  staffCount,
  teamsCount,
  gameDate,
  onOpenStaffScope,
  clubAudit,
  clubAuditLoading = false,
  onRefreshClubAudit,
  onAuditQuickFix,
  onAuditQuickFixAll,
  onOpenCoachingOptimizer,
  wagePeriod,
  injuryCatalog,
  onOpenInjuryDictionary,
  fmProcessRunning = false,
  launchingGame = false,
  onLaunchGame,
  loadingLastSave = false,
  onLoadLastSave,
  bridgeSetup,
}) => {
  const activeWagePeriod: WagePeriod = wagePeriod ?? "weekly";
  const wagePeriodLabel = getWagePeriodLabel(activeWagePeriod);
  const wagePeriodSuffix = getWagePeriodSuffix(activeWagePeriod);
  const injuryCatalogList = useMemo(() => injuryCatalog ?? [], [injuryCatalog]);
  const auditTableColumns = useMemo<readonly TableColumnDef<AuditColumnId>[]>(
    () =>
      AUDIT_TABLE_COLUMNS.map((c) =>
        c.id === "wage" ? { ...c, label: `Lương (${wagePeriodLabel})` } : c
      ),
    [wagePeriodLabel]
  );
  const [runningActions, setRunningActions] = useState<Record<string, boolean>>({});
  const runningActionsRef = useRef<Record<string, boolean>>({});
  const [severityFilter, setSeverityFilter] = useState<"all" | AuditIssueSeverity>("all");
  const [categoryFilter, setCategoryFilter] = useState<"all" | AuditIssueCategory>("all");
  const [auditSortBy, setAuditSortBy] = useState<AuditSortKey>("severity");
  const [auditSortDesc, setAuditSortDesc] = useState(true);
  const [showCategoryMenu, setShowCategoryMenu] = useState(false);
  const auditCols = usePersistedColumns<AuditColumnId>(
    "fm27.cols.dashboard.audit.v1",
    AUDIT_TABLE_COLUMNS
  );
  const showAuditCol = (id: AuditColumnId) => auditCols.visibleSet.has(id);
  const categoryMenuRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [showAllAudit, setShowAllAudit] = useState(false);
  const [fixingIssueId, setFixingIssueId] = useState<string | null>(null);
  const [showFixAllModal, setShowFixAllModal] = useState(false);
  const [fixAllSelectedIds, setFixAllSelectedIds] = useState<Set<string>>(() => new Set());
  const [fixingAll, setFixingAll] = useState(false);
  const [fixAllProgress, setFixAllProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);
  const [portalAccent, setPortalAccent] = useState<string | undefined>(undefined);

  const isConnected = Boolean(status?.connected);
  const isReady = Boolean(status?.connected && status?.ready);
  const effectiveSquad = useMemo(() => (isReady ? squad : []), [isReady, squad]);
  const effectiveClub = isReady ? status?.club : undefined;
  const effectiveMgr = isReady ? status?.manager : undefined;
  const effectiveCaptain = isReady ? status?.captain : undefined;
  const effectiveLastSaveDate = isReady ? status?.lastSaveDate : undefined;
  const rawGameDate = isReady
    ? gameDate?.trim() || status?.gameDate?.trim() || undefined
    : undefined;
  const effectiveGameDate = rawGameDate
    ? isValidIsoDate(rawGameDate)
      ? formatIsoDateDisplay(rawGameDate)
      : rawGameDate
    : undefined;
  const currency = status?.currencySymbol || "£";
  const squadTotal = isReady
    ? effectiveSquad.length > 0
      ? effectiveSquad.length
      : status?.squadCount ?? 0
    : 0;

  const topPlayers = useMemo(
    () =>
      [...effectiveSquad]
        .sort(
          (a, b) =>
            b.ca - a.ca ||
            effectivePotential(b.pa) - effectivePotential(a.pa) ||
            a.name.localeCompare(b.name, "vi")
        )
        .slice(0, 6),
    [effectiveSquad]
  );

  const avgCa = useMemo(
    () =>
      effectiveSquad.length
        ? Math.round(
            effectiveSquad.reduce((sum, p) => sum + p.ca, 0) / effectiveSquad.length
          )
        : 0,
    [effectiveSquad]
  );

  const avgPa = useMemo(
    () =>
      effectiveSquad.length
        ? Math.round(
            effectiveSquad.reduce((sum, p) => sum + effectivePotential(p.pa), 0) /
              effectiveSquad.length
          )
        : 0,
    [effectiveSquad]
  );

  const mgrPaBadge = effectiveMgr ? formatPotentialBadge(effectiveMgr.pa) : null;

  // Club Audit ("Bác sĩ CLB") diagnostics
  const auditReport = useMemo(
    () =>
      computeClubAuditReport(
        isReady ? clubAudit?.players ?? [] : [],
        effectiveSquad,
        currency
      ),
    [isReady, clubAudit, effectiveSquad, currency]
  );

  const auditCategoryCounts = useMemo(() => {
    const counts: Record<AuditIssueCategory, number> = {
      contract: 0,
      medical: 0,
      injury_risk: 0,
      clause: 0,
      morale: 0,
      wage: 0,
    };
    for (const issue of auditReport.issues) {
      counts[issue.category] += 1;
    }
    return counts;
  }, [auditReport.issues]);

  const activeAuditCategories = useMemo(
    () => AUDIT_CATEGORY_ORDER.filter((cat) => auditCategoryCounts[cat] > 0),
    [auditCategoryCounts]
  );

  useEffect(() => {
    if (categoryFilter !== "all" && auditCategoryCounts[categoryFilter] === 0) {
      setCategoryFilter("all");
    }
  }, [categoryFilter, auditCategoryCounts]);

  useEffect(() => {
    if (!isReady || activeAuditCategories.length === 0) {
      setShowCategoryMenu(false);
    }
  }, [isReady, activeAuditCategories.length]);

  useEffect(() => {
    if (!showCategoryMenu) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (
        categoryMenuRef.current &&
        !categoryMenuRef.current.contains(event.target as Node)
      ) {
        setShowCategoryMenu(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setShowCategoryMenu(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [showCategoryMenu]);

  const auditPlayerLookup = useMemo(() => {
    const byRefKey = new Map<string, AuditPlayerMeta>();
    const byUid = new Map<number, AuditPlayerMeta>();

    const register = (
      refKey: string | undefined,
      uid: number | undefined,
      meta: AuditPlayerMeta
    ) => {
      if (refKey) byRefKey.set(refKey, meta);
      if (typeof uid === "number" && uid > 0) byUid.set(uid, meta);
    };

    for (const p of effectiveSquad) {
      register(p.refKey, p.uid, {
        ca: typeof p.ca === "number" ? p.ca : 0,
        pa: typeof p.pa === "number" ? p.pa : 0,
        age: typeof p.age === "number" ? p.age : 0,
        wage: parseWageSortValue(p.wage),
        contractExpiry: p.contractExpiry ?? "",
        isGoalkeeper: p.isGoalkeeper,
        isInjured: Boolean(p.isInjured || p.injuryText?.trim()),
        injuryText: p.injuryText?.trim() || "",
      });
    }

    const auditPlayers: ClubAuditPlayer[] = isReady ? clubAudit?.players ?? [] : [];
    for (const p of auditPlayers) {
      const existing = byRefKey.get(p.refKey) ?? byUid.get(p.uid);
      register(p.refKey, p.uid, {
        ca: p.ca > 0 ? p.ca : existing?.ca ?? 0,
        pa: p.pa !== 0 ? p.pa : existing?.pa ?? 0,
        age: p.age > 0 ? p.age : existing?.age ?? 0,
        wage: p.wage > 0 ? p.wage : existing?.wage ?? -1,
        contractExpiry: p.contractExpiry?.trim() || existing?.contractExpiry || "",
        isGoalkeeper: existing?.isGoalkeeper,
        isInjured: Boolean(
          p.isInjured || p.injuryText?.trim() || existing?.isInjured
        ),
        injuryText: p.injuryText?.trim() || existing?.injuryText || "",
      });
    }

    return { byRefKey, byUid };
  }, [effectiveSquad, isReady, clubAudit]);

  const toggleAuditSort = (key: AuditSortKey) => {
    if (auditSortBy === key) {
      setAuditSortDesc((prev) => !prev);
      return;
    }
    setAuditSortBy(key);
    const defaultDesc =
      key === "severity" ||
      key === "ca" ||
      key === "pa" ||
      key === "wage" ||
      key === "action";
    setAuditSortDesc(defaultDesc);
  };

  const renderAuditSortIcon = (key: AuditSortKey) => {
    if (auditSortBy === key) {
      return auditSortDesc ? (
        <ArrowDown className="w-3.5 h-3.5 text-accent shrink-0" />
      ) : (
        <ArrowUp className="w-3.5 h-3.5 text-accent shrink-0" />
      );
    }
    return (
      <ArrowUpDown className="w-3 h-3 opacity-35 group-hover/sort:opacity-75 transition-opacity shrink-0" />
    );
  };

  const filteredAuditIssues = useMemo(
    () =>
      auditReport.issues.filter((issue) => {
        if (severityFilter !== "all" && issue.severity !== severityFilter) return false;
        if (categoryFilter !== "all" && issue.category !== categoryFilter) return false;
        return true;
      }),
    [auditReport.issues, severityFilter, categoryFilter]
  );

  const sortedAuditIssues = useMemo(() => {
    const getMeta = (issue: ClubAuditIssue): AuditPlayerMeta | undefined =>
      auditPlayerLookup.byRefKey.get(issue.playerRefKey) ??
      auditPlayerLookup.byUid.get(issue.playerUid);

    return [...filteredAuditIssues].sort((a, b) => {
      const aMeta = getMeta(a);
      const bMeta = getMeta(b);
      const fallback = () =>
        AUDIT_SEVERITY_WEIGHT[b.severity] - AUDIT_SEVERITY_WEIGHT[a.severity] ||
        AUDIT_CATEGORY_PRIORITY[a.category] - AUDIT_CATEGORY_PRIORITY[b.category] ||
        (bMeta?.ca ?? 0) - (aMeta?.ca ?? 0) ||
        a.playerName.localeCompare(b.playerName, "vi") ||
        a.title.localeCompare(b.title, "vi");

      const comparePositiveNum = (aVal: number, bVal: number): number => {
        const aHas = Number.isFinite(aVal) && aVal > 0;
        const bHas = Number.isFinite(bVal) && bVal > 0;
        if (!aHas && !bHas) return fallback();
        if (!aHas) return 1;
        if (!bHas) return -1;
        const d = aVal - bVal;
        return d !== 0 ? (auditSortDesc ? -d : d) : fallback();
      };

      switch (auditSortBy) {
        case "severity": {
          const d = AUDIT_SEVERITY_WEIGHT[a.severity] - AUDIT_SEVERITY_WEIGHT[b.severity];
          return d !== 0 ? (auditSortDesc ? -d : d) : fallback();
        }
        case "category": {
          const d = AUDIT_CATEGORY_LABELS[a.category].localeCompare(
            AUDIT_CATEGORY_LABELS[b.category],
            "vi"
          );
          return d !== 0 ? (auditSortDesc ? -d : d) : fallback();
        }
        case "player": {
          const d = a.playerName.localeCompare(b.playerName, "vi");
          return d !== 0 ? (auditSortDesc ? -d : d) : fallback();
        }
        case "position": {
          const aRank = getPositionSortRank(a.position, aMeta?.isGoalkeeper);
          const bRank = getPositionSortRank(b.position, bMeta?.isGoalkeeper);
          const rankDiff = aRank - bRank;
          if (rankDiff !== 0) return auditSortDesc ? -rankDiff : rankDiff;
          const posDiff = (a.position || "").localeCompare(b.position || "", "vi");
          return posDiff !== 0 ? (auditSortDesc ? -posDiff : posDiff) : fallback();
        }
        case "ca":
          return comparePositiveNum(aMeta?.ca ?? 0, bMeta?.ca ?? 0);
        case "pa":
          return comparePositiveNum(
            aMeta ? effectivePotential(aMeta.pa) : 0,
            bMeta ? effectivePotential(bMeta.pa) : 0
          );
        case "age":
          return comparePositiveNum(aMeta?.age ?? 0, bMeta?.age ?? 0);
        case "wage":
          return comparePositiveNum(aMeta?.wage ?? -1, bMeta?.wage ?? -1);
        case "contractExpiry":
          return comparePositiveNum(
            parseContractExpirySortValue(aMeta?.contractExpiry),
            parseContractExpirySortValue(bMeta?.contractExpiry)
          );
        case "issue": {
          const titleDiff = a.title.localeCompare(b.title, "vi");
          if (titleDiff !== 0) return auditSortDesc ? -titleDiff : titleDiff;
          const detailDiff = a.detail.localeCompare(b.detail, "vi");
          return detailDiff !== 0 ? (auditSortDesc ? -detailDiff : detailDiff) : fallback();
        }
        case "action": {
          const aAct = getAuditQuickActionMeta(a.quickAction, dark);
          const bAct = getAuditQuickActionMeta(b.quickAction, dark);
          const fixDiff = (aAct.isDirectFix ? 1 : 0) - (bAct.isDirectFix ? 1 : 0);
          if (fixDiff !== 0) return auditSortDesc ? -fixDiff : fixDiff;
          const labelDiff = aAct.label.localeCompare(bAct.label, "vi");
          return labelDiff !== 0 ? (auditSortDesc ? -labelDiff : labelDiff) : fallback();
        }
        default:
          return fallback();
      }
    });
  }, [filteredAuditIssues, auditPlayerLookup, auditSortBy, auditSortDesc, dark]);

  const visibleAuditIssues = useMemo(
    () => (showAllAudit ? sortedAuditIssues : sortedAuditIssues.slice(0, 8)),
    [sortedAuditIssues, showAllAudit]
  );

  const fixableAuditIssues = useMemo(
    () =>
      sortedAuditIssues.filter(
        (issue) =>
          Boolean(issue.quickAction) &&
          issue.quickAction !== "open_editor" &&
          Boolean(issue.playerRefKey)
      ),
    [sortedAuditIssues]
  );

  const manualOnlyAuditIssues = useMemo(
    () =>
      sortedAuditIssues.filter(
        (issue) =>
          !issue.quickAction ||
          issue.quickAction === "open_editor" ||
          !issue.playerRefKey
      ),
    [sortedAuditIssues]
  );

  const selectedFixAllIssues = useMemo(
    () => fixableAuditIssues.filter((issue) => fixAllSelectedIds.has(issue.id)),
    [fixableAuditIssues, fixAllSelectedIds]
  );

  useEffect(() => {
    if (!showFixAllModal) return;
    if (!isReady || (!fixingAll && fixableAuditIssues.length === 0)) {
      setShowFixAllModal(false);
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape" && !fixingAll) {
        setShowFixAllModal(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [showFixAllModal, isReady, fixingAll, fixableAuditIssues.length]);

  const openFixAllPreview = () => {
    if (!isReady || fixableAuditIssues.length === 0 || fixingAll || fixingIssueId !== null) {
      return;
    }
    const accentHost = rootRef.current?.closest("[data-accent]");
    setPortalAccent(accentHost?.getAttribute("data-accent") || undefined);
    setShowCategoryMenu(false);
    setFixAllSelectedIds(new Set(fixableAuditIssues.map((i) => i.id)));
    setFixAllProgress(null);
    setShowFixAllModal(true);
  };

  const toggleFixAllItem = (id: string) => {
    if (fixingAll) return;
    setFixAllSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleConfirmFixAll = async () => {
    if (fixingAll || !isReady || selectedFixAllIssues.length === 0) return;
    const targets = [...selectedFixAllIssues];
    setFixingAll(true);
    setFixAllProgress({
      done: 0,
      total: targets.length,
      label: "Đang chuẩn bị xử lý...",
    });
    try {
      if (onAuditQuickFixAll) {
        await onAuditQuickFixAll(targets, (done, total, label) => {
          setFixAllProgress({ done, total, label });
        });
      } else if (onAuditQuickFix) {
        for (let idx = 0; idx < targets.length; idx += 1) {
          const item = targets[idx];
          setFixAllProgress({
            done: idx,
            total: targets.length,
            label: `${getAuditQuickActionMeta(item.quickAction, dark).label} · ${item.playerName}`,
          });
          await onAuditQuickFix(item);
        }
        setFixAllProgress({
          done: targets.length,
          total: targets.length,
          label: "Hoàn tất",
        });
      }
      setShowFixAllModal(false);
    } finally {
      setFixingAll(false);
      setFixAllProgress(null);
    }
  };

  const squadLookup = useMemo(() => {
    const byRefKey = new Map<string, SquadPlayer>();
    const byUid = new Map<number, SquadPlayer>();
    for (const p of effectiveSquad) {
      if (p.refKey) byRefKey.set(p.refKey, p);
      if (p.uid > 0) byUid.set(p.uid, p);
    }
    return { byRefKey, byUid };
  }, [effectiveSquad]);

  const handleAuditQuickFix = async (issue: ClubAuditIssue) => {
    if (fixingIssueId !== null || !isReady) return;
    if (!onAuditQuickFix) {
      const matched =
        squadLookup.byRefKey.get(issue.playerRefKey) ??
        squadLookup.byUid.get(issue.playerUid);
      if (matched) onOpenPlayer(matched);
      return;
    }
    setFixingIssueId(issue.id);
    try {
      await onAuditQuickFix(issue);
    } finally {
      setFixingIssueId(null);
    }
  };

  const handleOpenAuditPlayer = (issue: ClubAuditIssue) => {
    const matched =
      squadLookup.byRefKey.get(issue.playerRefKey) ??
      squadLookup.byUid.get(issue.playerUid);
    if (matched) {
      onOpenPlayer(matched);
      return;
    }
    if (onAuditQuickFix && isReady) {
      void handleAuditQuickFix({ ...issue, quickAction: "open_editor" });
    }
  };

  const hasAuditPlayers =
    auditReport.hasData && auditReport.summary.totalPlayers > 0;
  const hasAuditData =
    hasAuditPlayers ||
    (clubAudit !== null && !clubAuditLoading && squadTotal === 0);
  const isAuditPending =
    isReady && !hasAuditData && (clubAuditLoading || squadTotal > 0);
  const isAuditRefreshing = isReady && hasAuditPlayers && clubAuditLoading;
  const showHealthScore = isReady && hasAuditPlayers;

  const healthTone = getHealthScoreTone(auditReport.healthScore, dark);
  const healthRingSize = 44;
  const healthRingStroke = 4;
  const healthRingCenter = healthRingSize / 2;
  const healthRingR = (healthRingSize - healthRingStroke * 2) / 2;
  const healthRingCirc = 2 * Math.PI * healthRingR;
  const healthRingDash =
    healthRingCirc * Math.max(0, Math.min(1, auditReport.healthScore / 100));

  const clubInitials = useMemo(() => {
    const raw = (effectiveClub?.name || "FM").trim();
    const words = raw.split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
    }
    return raw.slice(0, 2).toUpperCase() || "FM";
  }, [effectiveClub?.name]);

  const handleQuickAction = async (action: string, target: string, label: string) => {
    if (!isReady || runningActionsRef.current[action]) return;
    runningActionsRef.current[action] = true;
    setRunningActions((prev) => ({ ...prev, [action]: true }));
    try {
      await onRunQuickAction(action, target, label);
    } finally {
      runningActionsRef.current[action] = false;
      setRunningActions((prev) => ({ ...prev, [action]: false }));
    }
  };

  const balanceVal = effectiveClub?.balance;
  const balanceNegative = typeof balanceVal === "number" && balanceVal < 0;
  const balancePct =
    typeof balanceVal === "number" && balanceVal > 0
      ? Math.min(100, Math.max(2, (balanceVal / 500_000_000) * 100))
      : 0;

  const transferVal = effectiveClub?.transferBudget;
  const transferNegative = typeof transferVal === "number" && transferVal < 0;
  const transferPct =
    typeof transferVal === "number" && transferVal > 0
      ? Math.min(100, Math.max(2, (transferVal / 250_000_000) * 100))
      : 0;

  const wageVal = effectiveClub?.wageBudget;
  const wageNegative = typeof wageVal === "number" && wageVal < 0;
  const wagePct =
    typeof wageVal === "number" && wageVal > 0
      ? Math.min(100, Math.max(2, (wageVal / 6_000_000) * 100))
      : 0;
  const remainingWageText = effectiveClub?.remainingWageText?.trim() || "";

  const hasRep =
    effectiveClub?.reputation !== undefined && effectiveClub?.reputation !== null;
  const repPct =
    hasRep && effectiveClub!.reputation > 0
      ? Math.min(100, (effectiveClub!.reputation / 10_000) * 100)
      : 0;

  const kpiCards = [
    {
      key: "balance",
      label: "Số dư CLB",
      sub: balanceNegative ? "Âm quỹ · Overall Balance" : "Overall Balance",
      value: formatMoney(balanceVal, currency),
      pct: balancePct,
      negative: balanceNegative,
      clubSubTab: "finances",
    },
    {
      key: "transfer",
      label: "Chuyển nhượng",
      sub: transferNegative ? "Âm ngân sách · Transfer Budget" : "Transfer Budget",
      value: formatMoney(transferVal, currency),
      pct: transferPct,
      negative: transferNegative,
      clubSubTab: "finances",
    },
    {
      key: "wage",
      label: "Quỹ lương tuần",
      sub: wageNegative
        ? remainingWageText
          ? `Âm quỹ lương · ${remainingWageText}`
          : "Âm quỹ lương · Weekly Wage"
        : remainingWageText || "Weekly Wage",
      value: formatMoney(wageVal, currency),
      pct: wagePct,
      negative: wageNegative,
      clubSubTab: "finances",
    },
    {
      key: "reputation",
      label: "Danh tiếng CLB",
      sub: "Thang điểm 10,000",
      value: hasRep ? effectiveClub!.reputation.toLocaleString("en-US") : "—",
      pct: repPct,
      negative: false,
      clubSubTab: "details",
    },
  ];

  const hasProtection = activeVaultCount > 0 || activeFreezeCount > 0;

  return (
    <div ref={rootRef} className="space-y-3 animate-enter">
      {/* Compact Editorial Club Hero */}
      <section className="surface-hero rounded-2xl px-4 py-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            {/* Live Club Crest (FM27 AddrData / Logopack) */}
            {effectiveClub?.name ? (
              <div className="shrink-0">
                <ClubCrest
                  uid={effectiveClub.uid}
                  name={effectiveClub.name}
                  size="xl"
                  dark={dark}
                  enabled={isReady}
                />
              </div>
            ) : (
              <div className="surface-elevated w-10 h-10 rounded-xl shrink-0 flex items-center justify-center relative overflow-hidden mt-0.5">
                <div
                  className="absolute inset-0 opacity-45 pointer-events-none"
                  style={{
                    background:
                      "radial-gradient(circle at 25% 20%, rgba(var(--accent-rgb), 0.28), transparent 70%)",
                  }}
                />
                <span className="relative text-[14px] font-extrabold tracking-tight text-accent">
                  {clubInitials}
                </span>
              </div>
            )}

            <div className="min-w-0 flex-1">
              {/* Row 1: Club Name + Inline Status & Date Telemetry */}
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <h1 className="text-xl leading-tight font-bold tracking-[-0.025em] ink-primary truncate">
                  {effectiveClub?.name
                    ? effectiveClub.name
                    : isConnected
                    ? "Chờ nạp Save FM27"
                    : "Chưa kết nối FM27"}
                </h1>

                {isReady ? (
                  <span
                    className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-semibold shrink-0 leading-none"
                    title={
                      status?.ramTurbo?.ready
                        ? `Chế độ đọc nhanh sẵn sàng (${status.ramTurbo.peopleCount.toLocaleString("en-US")} nhân sự · ${status.ramTurbo.writes} lượt ghi)`
                        : undefined
                    }
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                    Live C++
                    {status?.version ? (
                      <span className="opacity-75 font-medium">v{status.version}</span>
                    ) : null}
                    {status?.ramTurbo?.ready ? (
                      <span className="opacity-90 font-semibold">· Đọc nhanh</span>
                    ) : null}
                  </span>
                ) : isConnected ? (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold shrink-0 leading-none ${
                      dark
                        ? "bg-amber-400/14 text-amber-300"
                        : "bg-amber-500/14 text-amber-700"
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-current animate-pulse" />
                    Chờ nạp Save
                  </span>
                ) : (
                  <span
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10.5px] font-semibold shrink-0 leading-none ${
                      dark
                        ? "bg-rose-400/14 text-rose-300"
                        : "bg-rose-500/14 text-rose-700"
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-current" />
                    Ngoại tuyến
                  </span>
                )}

                {effectiveGameDate && (
                  <span
                    title="Ngày hiện tại trong Save FM27"
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full surface-elevated ink-secondary text-[10.5px] font-medium tabular-nums shrink-0 leading-none"
                  >
                    <Calendar className="w-2.5 h-2.5 opacity-75 shrink-0" />
                    <span>{effectiveGameDate}</span>
                  </span>
                )}

                {effectiveClub?.uid !== undefined && effectiveClub.uid > 0 && (
                  <span className="text-[10.5px] font-mono-code tabular-nums ink-muted shrink-0">
                    #{effectiveClub.uid}
                  </span>
                )}

                {effectiveLastSaveDate &&
                  effectiveLastSaveDate !== effectiveGameDate && (
                    <span className="text-[10.5px] ink-muted tabular-nums shrink-0">
                      · {effectiveLastSaveDate}
                    </span>
                  )}
              </div>

              {/* Row 2: Single Tight Meta Line (HLV · Đội trưởng · Squad · Teams · BHL) */}
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11.5px] ink-secondary mt-1">
                <span>
                  HLV{" "}
                  <span className="ink-primary font-semibold">
                    {effectiveMgr?.name || "—"}
                  </span>
                </span>
                {effectiveCaptain?.name && (
                  <span className="inline-flex items-center gap-1">
                    <span className="ink-muted">·</span>
                    <Crown
                      className={`w-3 h-3 shrink-0 ${
                        dark ? "text-amber-400" : "text-amber-600"
                      }`}
                    />
                    <span>
                      Đội trưởng{" "}
                      <span className="ink-primary font-medium">
                        {effectiveCaptain.name}
                      </span>
                    </span>
                  </span>
                )}
                {squadTotal > 0 && (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <span className="ink-muted">·</span>
                    <Users className="w-3 h-3 ink-muted shrink-0" />
                    <span>{squadTotal} cầu thủ</span>
                  </span>
                )}
                {isReady && typeof teamsCount === "number" && teamsCount > 0 && (
                  <>
                    <span className="ink-muted">·</span>
                    <button
                      type="button"
                      onClick={() => onNavigate("squad")}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md surface-elevated text-[10.5px] font-semibold ink-secondary hover:ink-primary transition cursor-pointer tabular-nums leading-none"
                      title="Xem các tuyến đội hình CLB"
                    >
                      <Layers className="w-2.5 h-2.5 opacity-75 shrink-0" />
                      <span>{teamsCount} đội hình</span>
                    </button>
                  </>
                )}
                {isReady && typeof staffCount === "number" && staffCount > 0 && (
                  <>
                    <span className="ink-muted">·</span>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenStaffScope ? onOpenStaffScope() : onNavigate("squad")
                      }
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md surface-elevated text-[10.5px] font-semibold ink-secondary hover:ink-primary transition cursor-pointer tabular-nums leading-none"
                      title="Xem Ban huấn luyện & Ban lãnh đạo CLB"
                    >
                      <Briefcase className="w-2.5 h-2.5 opacity-75 shrink-0" />
                      <span>{staffCount} BHL</span>
                    </button>
                  </>
                )}
              </div>

              {/* Row 3: Sleek Compact Action Pills */}
              <div className="flex flex-wrap items-center gap-2 mt-2.5">
                <button
                  type="button"
                  disabled={!isReady}
                  title={!isReady ? "Cần kết nối và nạp Save FM27" : undefined}
                  onClick={() => onNavigate("squad")}
                  className="btn-primary inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Users className="w-3.5 h-3.5" />
                  Đội hình
                </button>
                <button
                  type="button"
                  disabled={!isReady}
                  title={!isReady ? "Cần kết nối và nạp Save FM27" : undefined}
                  onClick={() => onNavigate("club")}
                  className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Building2 className="w-3.5 h-3.5 opacity-75" />
                  Sửa CLB
                </button>
                <button
                  type="button"
                  disabled={!isReady}
                  title={!isReady ? "Cần kết nối và nạp Save FM27" : undefined}
                  onClick={() => onNavigate("manager")}
                  className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <User className="w-3.5 h-3.5 opacity-75" />
                  Hồ sơ HLV
                </button>
              </div>
            </div>
          </div>

          {/* Right Compact 52px Telemetry Gauges (CA / PA / HLV) */}
          <div className="compact-rings flex items-center justify-start lg:justify-end gap-4 shrink-0">
            <AbilityRing
              value={avgCa}
              max={200}
              label="TB Đội CA"
              color="accent"
              size={52}
              dark={dark}
            />
            <AbilityRing
              value={avgPa}
              max={200}
              label="TB Đội PA"
              color="sky"
              size={52}
              dark={dark}
            />
            <AbilityRing
              value={effectiveMgr?.ca ?? 0}
              max={200}
              label={
                effectiveMgr && mgrPaBadge
                  ? `HLV · PA ${mgrPaBadge.isDynamic ? effectiveMgr.pa : mgrPaBadge.label}`
                  : "HLV CA"
              }
              color="amber"
              size={52}
              dark={dark}
            />
          </div>
        </div>
      </section>

      {/* Tonal Disconnected Onboarding Card */}
      {!isConnected && (
        <section className="surface-card rounded-2xl p-4 animate-enter">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 mb-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={`w-9 h-9 rounded-xl shrink-0 flex items-center justify-center ${
                  dark
                    ? "bg-rose-400/14 text-rose-300"
                    : "bg-rose-500/12 text-rose-600"
                }`}
              >
                <WifiOff className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[13.5px] font-bold ink-primary">
                  Hướng dẫn kết nối Football Manager 27
                </h2>
                <p className="text-[11.5px] ink-secondary mt-0.5">
                  {bridgeSetup?.state === "needs_bepinex" && !bridgeSetup.onInstallBepInEx
                    ? bridgeSetup.message || "Cài BepInEx 6 thủ công rồi kiểm tra lại."
                    : "FM27 Studio tự động dò kết nối với Bridge khi bạn mở game."}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0 self-start sm:self-center">
              {bridgeSetup?.state === "needs_bepinex" && (
                <button
                  type="button"
                  disabled={bridgeSetup.busy}
                  onClick={bridgeSetup.onInstallBepInEx ?? bridgeSetup.onSyncNow}
                  className="btn-primary inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-bold cursor-pointer disabled:opacity-55 whitespace-nowrap"
                >
                  {bridgeSetup.busy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : bridgeSetup.onInstallBepInEx ? (
                    <Download className="w-3.5 h-3.5" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {bridgeSetup.busy
                      ? bridgeSetup.progressLabel || "Đang kiểm tra…"
                      : bridgeSetup.onInstallBepInEx ? "Cài BepInEx 6 & Bridge" : "Kiểm tra lại"}
                  </span>
                </button>
              )}
              {bridgeSetup?.state === "needs_game_dir" && (
                <button
                  type="button"
                  disabled={bridgeSetup.busy}
                  onClick={bridgeSetup.onPickGameFolder}
                  className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-bold cursor-pointer disabled:opacity-55 whitespace-nowrap"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Chọn thư mục FM27</span>
                </button>
              )}
              {bridgeSetup?.state === "ready_to_sync" && (
                <button
                  type="button"
                  disabled={bridgeSetup.busy}
                  onClick={bridgeSetup.onSyncNow}
                  className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-bold cursor-pointer disabled:opacity-55 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${bridgeSetup.busy ? "animate-spin" : ""}`} />
                  <span>{bridgeSetup.busy ? "Đang cập nhật Bridge..." : "Cập nhật Bridge ngay"}</span>
                </button>
              )}
              {onLaunchGame && (
                <button
                  type="button"
                  disabled={launchingGame}
                  onClick={onLaunchGame}
                  className={`${
                    bridgeSetup?.state === "needs_bepinex" ? "btn-tonal" : "btn-primary"
                  } inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-bold cursor-pointer disabled:opacity-55 whitespace-nowrap`}
                >
                  {launchingGame ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Gamepad2 className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {launchingGame
                      ? "Đang mở FM27..."
                      : fmProcessRunning
                      ? "Chuyển sang FM27"
                      : "Mở game FM27"}
                  </span>
                </button>
              )}
              <span className="surface-well px-2.5 py-1 rounded-lg font-mono-code text-[11px] ink-secondary">
                127.0.0.1:27027
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            {[
              {
                step: "01",
                title: "Mở FM27",
                desc: "Khởi chạy Football Manager 27 với FM27StudioBridge.dll đã được nạp.",
              },
              {
                step: "02",
                title: "Load Save",
                desc: "Mở file save câu lạc bộ bạn đang dẫn dắt vào màn hình chính trong game.",
              },
              {
                step: "03",
                title: "Tự động kết nối 127.0.0.1:27027",
                desc: "Bảng điều khiển sẽ tự đồng bộ CLB, cầu thủ & thông số chỉ sau vài giây.",
              },
            ].map((item) => (
              <div
                key={item.step}
                className="surface-elevated rounded-xl px-3.5 py-2.5 flex items-start gap-2.5"
              >
                <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent font-mono-code text-[10.5px] font-bold shrink-0 mt-0.5">
                  {item.step}
                </span>
                <div className="min-w-0">
                  <div className="text-[12.5px] font-semibold ink-primary">
                    {item.title}
                  </div>
                  <p className="text-[11px] ink-secondary leading-snug mt-0.5">
                    {item.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Waiting-for-Save Sleek Notice (Connected to DLL, Save not loaded yet) */}
      {isConnected && !isReady && (
        <section className="surface-card rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5 animate-enter">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-xl shrink-0 flex items-center justify-center ${
                dark
                  ? "bg-amber-400/14 text-amber-300"
                  : "bg-amber-500/14 text-amber-700"
              }`}
            >
              <PlugZap className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold ink-primary">
                Đã kết nối FM27 Bridge — đang chờ nạp Save
              </div>
              <div className="text-[11px] ink-secondary mt-0.5">
                Mở file save trong FM27 để đồng bộ dữ liệu CLB, tài chính và đội hình tại{" "}
                <span className="font-mono-code">127.0.0.1:27027</span>.
              </div>
            </div>
          </div>
          {onLoadLastSave && (
            <button
              type="button"
              disabled={loadingLastSave}
              onClick={onLoadLastSave}
              className="btn-primary inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-bold cursor-pointer disabled:opacity-55 whitespace-nowrap shrink-0"
            >
              {loadingLastSave ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Play className="w-3.5 h-3.5" />
              )}
              <span>Nạp Save gần nhất</span>
            </button>
          )}
        </section>
      )}

      {/* 4 Compact Finance KPIs */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {kpiCards.map((stat) => (
          <button
            key={stat.key}
            type="button"
            disabled={!isReady}
            title={!isReady ? "Cần kết nối và nạp Save FM27" : undefined}
            onClick={() => onNavigate("club", stat.clubSubTab)}
            className={`group rounded-xl px-3.5 py-2.5 text-left flex flex-col justify-between min-w-0 ${
              isReady
                ? "surface-card-interactive cursor-pointer"
                : "surface-card opacity-70 cursor-not-allowed"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-medium ink-secondary truncate">
                {stat.label}
              </span>
              <ArrowUpRight className="w-3 h-3 text-[var(--ink-muted)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition shrink-0" />
            </div>

            <div
              className={`text-lg leading-tight font-bold tracking-[-0.02em] tabular-nums mt-1 truncate ${
                stat.negative
                  ? dark
                    ? "text-rose-400"
                    : "text-rose-600"
                  : "ink-primary"
              }`}
            >
              {stat.value}
            </div>

            <div
              className={`text-[10.5px] truncate mt-0.5 mb-2 ${
                stat.negative
                  ? dark
                    ? "text-rose-300/80"
                    : "text-rose-600/80"
                  : "ink-muted"
              }`}
            >
              {stat.sub}
            </div>

            <div className="h-1 rounded-full surface-well overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${stat.pct}%`,
                  backgroundColor: "var(--accent)",
                }}
              />
            </div>
          </button>
        ))}
      </section>

      {/* Bác sĩ CLB — Save Health & Squad Audit */}
      <section className="surface-card rounded-2xl px-4 py-3 space-y-2.5">
        {/* Compact Audit Header Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            {/* Circular SVG Health Ring (44px) */}
            <div
              className="relative flex items-center justify-center shrink-0"
              style={{ width: healthRingSize, height: healthRingSize }}
              title={
                showHealthScore
                  ? `Điểm sức khỏe CLB: ${auditReport.healthScore}/100 (Hạng ${auditReport.grade})`
                  : isAuditPending
                  ? "Đang chẩn đoán sức khỏe đội hình..."
                  : "Chưa có dữ liệu sức khỏe đội hình"
              }
            >
              <svg width={healthRingSize} height={healthRingSize}>
                <circle
                  cx={healthRingCenter}
                  cy={healthRingCenter}
                  r={healthRingR}
                  fill="none"
                  stroke={dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,42,0.08)"}
                  strokeWidth={healthRingStroke}
                />
                <circle
                  cx={healthRingCenter}
                  cy={healthRingCenter}
                  r={healthRingR}
                  fill="none"
                  stroke={
                    showHealthScore
                      ? healthTone.stroke
                      : dark
                      ? "rgba(255,255,255,0.18)"
                      : "rgba(15,23,42,0.18)"
                  }
                  strokeWidth={healthRingStroke}
                  strokeLinecap="round"
                  strokeDasharray={`${showHealthScore ? healthRingDash : 0} ${healthRingCirc}`}
                  transform={`rotate(-90 ${healthRingCenter} ${healthRingCenter})`}
                  style={{
                    transition: "stroke-dasharray 0.55s cubic-bezier(0.22, 1, 0.36, 1)",
                  }}
                />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                {isAuditPending ? (
                  <Loader2 className="w-3.5 h-3.5 text-accent animate-spin" />
                ) : (
                  <span
                    className={`text-[13px] leading-none font-extrabold tabular-nums ${
                      showHealthScore ? healthTone.textCls : "ink-muted"
                    }`}
                  >
                    {showHealthScore ? auditReport.healthScore : "—"}
                  </span>
                )}
              </div>
            </div>

            {/* Title + Grade Pill + Inline Summary */}
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="text-[14px] font-bold tracking-[-0.015em] ink-primary">
                  Bác sĩ CLB — Sức khỏe Đội hình
                </h2>
                {showHealthScore && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-extrabold tracking-tight leading-none shrink-0 ${healthTone.badgeCls}`}
                  >
                    Hạng {auditReport.grade}
                  </span>
                )}
              </div>

              <div className="text-[11.5px] ink-secondary mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums">
                {!isReady ? (
                  <span className="ink-muted">
                    Kết nối FM27 và nạp Save để chẩn đoán hợp đồng, y tế, thể lực &amp; phòng thay đồ
                  </span>
                ) : isAuditPending ? (
                  <span className="ink-muted">Đang chẩn đoán sức khỏe đội hình...</span>
                ) : !hasAuditPlayers ? (
                  <span className="ink-muted">Chưa có dữ liệu đội hình để chẩn đoán</span>
                ) : (
                  <>
                    <span>{auditReport.summary.totalPlayers} cầu thủ</span>
                    <span className="ink-muted">·</span>
                    <span
                      className={
                        auditReport.summary.critical > 0
                          ? dark
                            ? "text-rose-400 font-semibold"
                            : "text-rose-600 font-semibold"
                          : "ink-muted"
                      }
                    >
                      {auditReport.summary.critical} nguy cấp
                    </span>
                    <span className="ink-muted">·</span>
                    <span
                      className={
                        auditReport.summary.warning > 0
                          ? dark
                            ? "text-amber-400 font-semibold"
                            : "text-amber-600 font-semibold"
                          : "ink-muted"
                      }
                    >
                      {auditReport.summary.warning} cảnh báo
                    </span>
                    <span className="ink-muted">·</span>
                    <span
                      className={
                        auditReport.summary.info > 0
                          ? dark
                            ? "text-sky-400 font-semibold"
                            : "text-sky-600 font-semibold"
                          : "ink-muted"
                      }
                    >
                      {auditReport.summary.info} lưu ý
                    </span>
                    {isAuditRefreshing && (
                      <>
                        <span className="ink-muted">·</span>
                        <span className="text-accent font-medium">Đang cập nhật...</span>
                      </>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Right Compact Action Pills */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {isReady &&
              fixableAuditIssues.length > 0 &&
              (onAuditQuickFixAll || onAuditQuickFix) && (
                <button
                  type="button"
                  disabled={fixingAll || fixingIssueId !== null || clubAuditLoading}
                  onClick={openFixAllPreview}
                  title={`Xem trước và xác nhận sửa nhanh ${fixableAuditIssues.length} vấn đề có thể tự xử lý`}
                  className="bg-accent-soft text-accent hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap tabular-nums disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {fixingAll ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {fixingAll
                      ? "Đang sửa..."
                      : `Sửa tất cả (${fixableAuditIssues.length})`}
                  </span>
                </button>
              )}

            {onOpenInjuryDictionary && (
              <button
                type="button"
                onClick={() => onOpenInjuryDictionary()}
                className="btn-tonal inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[11.5px] font-semibold cursor-pointer whitespace-nowrap"
                title="Tra cứu danh mục chấn thương, khung ngày nghỉ và mức độ tái phát từ FM27"
              >
                <BookOpen
                  className={`w-3.5 h-3.5 shrink-0 ${
                    dark ? "text-rose-300" : "text-rose-600"
                  }`}
                />
                <span>Từ điển chấn thương</span>
              </button>
            )}

            {onOpenCoachingOptimizer && (
              <button
                type="button"
                onClick={onOpenCoachingOptimizer}
                className="btn-tonal inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[11.5px] font-semibold cursor-pointer whitespace-nowrap"
                title="Mở bộ tối ưu 5★ cho Ban huấn luyện"
              >
                <Star
                  className={`w-3.5 h-3.5 shrink-0 ${
                    dark ? "text-amber-400 fill-amber-400" : "text-amber-500 fill-amber-500"
                  }`}
                />
                <span>Tối ưu HLV 5★</span>
              </button>
            )}

            <button
              type="button"
              disabled={!isReady || clubAuditLoading || !onRefreshClubAudit}
              onClick={() => {
                void onRefreshClubAudit?.();
              }}
              title={
                !isReady
                  ? "Cần kết nối và nạp Save FM27"
                  : "Quét lại toàn bộ đội hình"
              }
              className="btn-tonal inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[11.5px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${clubAuditLoading ? "animate-spin" : ""}`}
              />
              <span>Quét lại</span>
            </button>
          </div>
        </div>

        {/* Single Clean Filter Row (Severity Tabs + Category Dropdown) */}
        {isReady && hasAuditPlayers && auditReport.issues.length > 0 && (
          <div className="flex items-center justify-between gap-2">
            {/* Left: 4 Compact Severity Tabs */}
            <div className="min-w-0 overflow-x-auto no-scrollbar">
              <div className="surface-well h-8 p-0.5 rounded-lg inline-flex items-center gap-0.5">
                {(
                  [
                    { id: "all", label: "Tất cả", count: auditReport.issues.length },
                    {
                      id: "critical",
                      label: "Nguy cấp",
                      count: auditReport.summary.critical,
                    },
                    {
                      id: "warning",
                      label: "Cảnh báo",
                      count: auditReport.summary.warning,
                    },
                    { id: "info", label: "Lưu ý", count: auditReport.summary.info },
                  ] as const
                ).map((item) => {
                  const active = severityFilter === item.id;
                  const activeTone =
                    item.id === "critical"
                      ? dark
                        ? "bg-rose-400/20 text-rose-300"
                        : "bg-rose-500/18 text-rose-700"
                      : item.id === "warning"
                      ? dark
                        ? "bg-amber-400/20 text-amber-300"
                        : "bg-amber-500/18 text-amber-700"
                      : item.id === "info"
                      ? dark
                        ? "bg-sky-400/20 text-sky-300"
                        : "bg-sky-500/18 text-sky-700"
                      : dark
                      ? "surface-elevated ink-primary"
                      : "surface-card ink-primary";
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSeverityFilter(item.id)}
                      className={`h-7 px-2.5 rounded-md text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1 tabular-nums leading-none ${
                        active
                          ? activeTone
                          : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      <span>{item.label}</span>
                      <span className="opacity-70">{item.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right: Category Filter + Column Picker */}
            <div className="shrink-0 inline-flex items-center gap-1.5">
              {activeAuditCategories.length > 0 && (
                <div
                  ref={categoryMenuRef}
                  className="relative shrink-0 inline-flex items-center gap-1"
                >
                  <button
                    type="button"
                    onClick={() => setShowCategoryMenu((open) => !open)}
                    aria-haspopup="menu"
                    aria-expanded={showCategoryMenu}
                    title="Lọc cảnh báo theo nhóm vấn đề"
                    className={`h-8 px-2.5 rounded-lg text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap tabular-nums transition ${
                      categoryFilter !== "all"
                        ? "bg-accent-soft text-accent font-semibold hover:brightness-110"
                        : showCategoryMenu
                        ? "bg-accent-soft text-accent font-semibold"
                        : "btn-tonal font-semibold"
                    }`}
                  >
                    <span className="truncate max-w-[190px]">
                      {categoryFilter === "all"
                        ? "Nhóm: Tất cả"
                        : `Nhóm: ${AUDIT_CATEGORY_LABELS[categoryFilter]} · ${auditCategoryCounts[categoryFilter]}`}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 shrink-0 opacity-75 transition-transform ${
                        showCategoryMenu ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {categoryFilter !== "all" && (
                    <button
                      type="button"
                      onClick={() => {
                        setCategoryFilter("all");
                        setShowCategoryMenu(false);
                      }}
                      title="Xóa lọc nhóm"
                      aria-label="Xóa lọc nhóm"
                      className="btn-ghost h-8 w-8 rounded-lg inline-flex items-center justify-center cursor-pointer transition shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {showCategoryMenu && (
                    <div
                      role="menu"
                      aria-label="Lọc theo nhóm cảnh báo"
                      className="surface-modal absolute right-0 top-9 z-40 w-[240px] max-w-[calc(100vw-2rem)] rounded-2xl p-1.5 animate-enter"
                    >
                      <div className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                        Nhóm chẩn đoán
                      </div>
                      <div className="space-y-0.5">
                        <button
                          type="button"
                          role="menuitemradio"
                          aria-checked={categoryFilter === "all"}
                          onClick={() => {
                            setCategoryFilter("all");
                            setShowCategoryMenu(false);
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-[10px] text-[12px] font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${
                            categoryFilter === "all"
                              ? "bg-accent-soft text-accent"
                              : "row-interactive ink-primary"
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                            <Check
                              className={`w-3.5 h-3.5 shrink-0 ${
                                categoryFilter === "all" ? "opacity-100" : "opacity-0"
                              }`}
                            />
                            <span className="truncate">Mọi nhóm</span>
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-bold tabular-nums leading-none shrink-0 ${
                              categoryFilter === "all"
                                ? "bg-accent-soft text-accent"
                                : "surface-well ink-secondary"
                            }`}
                          >
                            {auditReport.issues.length}
                          </span>
                        </button>

                        {activeAuditCategories.map((cat) => {
                          const active = categoryFilter === cat;
                          return (
                            <button
                              key={cat}
                              type="button"
                              role="menuitemradio"
                              aria-checked={active}
                              onClick={() => {
                                setCategoryFilter(cat);
                                setShowCategoryMenu(false);
                              }}
                              className={`w-full text-left px-2.5 py-1.5 rounded-[10px] text-[12px] font-semibold flex items-center justify-between gap-2 transition cursor-pointer ${
                                active
                                  ? "bg-accent-soft text-accent"
                                  : "row-interactive ink-primary"
                              }`}
                            >
                              <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                                <Check
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    active ? "opacity-100" : "opacity-0"
                                  }`}
                                />
                                <span className="truncate">{AUDIT_CATEGORY_LABELS[cat]}</span>
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-bold tabular-nums leading-none shrink-0 ${
                                  active
                                    ? "bg-accent-soft text-accent"
                                    : "surface-well ink-secondary"
                                }`}
                              >
                                {auditCategoryCounts[cat]}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <TableColumnPicker
                columns={auditTableColumns}
                visibleSet={auditCols.visibleSet}
                onToggle={auditCols.toggleColumn}
                onResetDefaults={auditCols.setDefaults}
                onShowAll={auditCols.showAll}
                onSetMinimal={auditCols.setMinimal}
                visibleCount={auditCols.visibleCount}
                totalCount={auditCols.totalCount}
                dark={dark}
              />
            </div>
          </div>
        )}

        {/* Audit Issue List / States */}
        {!isReady ? (
          <div className="surface-well rounded-xl px-3.5 py-3.5 flex items-center gap-2.5">
            <HeartPulse className="w-4 h-4 ink-muted shrink-0" />
            <p className="text-[11.5px] ink-muted">
              Khi Save FM27 sẵn sàng, Bác sĩ CLB sẽ tự động phát hiện hợp đồng sắp hết hạn, chấn thương, quá tải thể lực, điều khoản giải phóng thấp, bất mãn và lương vượt năng lực.
            </p>
          </div>
        ) : isAuditPending ? (
          <div className="surface-well rounded-xl px-4 py-4 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 text-accent animate-spin shrink-0" />
            <span className="text-[12px] font-semibold ink-secondary">
              Đang chẩn đoán sức khỏe đội hình...
            </span>
          </div>
        ) : !hasAuditPlayers ? (
          <div className="surface-well rounded-xl px-3.5 py-3.5 flex items-center gap-2.5">
            <Users className="w-4 h-4 ink-muted shrink-0" />
            <span className="text-[12px] ink-secondary">
              Chưa có dữ liệu đội hình để chẩn đoán.
            </span>
          </div>
        ) : filteredAuditIssues.length === 0 ? (
          auditReport.issues.length === 0 ? (
            <div
              className={`rounded-xl px-3.5 py-3 flex items-center gap-2.5 transition-opacity duration-200 ${
                isAuditRefreshing ? "opacity-65" : ""
              } ${
                dark
                  ? "bg-emerald-400/12 text-emerald-300"
                  : "bg-emerald-500/12 text-emerald-800"
              }`}
            >
              <CheckCircle2 className="w-4.5 h-4.5 shrink-0" />
              <span className="text-[12.5px] font-semibold">
                Đội hình đang rất khỏe mạnh — không phát hiện rủi ro hợp đồng, thể lực hay bất mãn!
              </span>
            </div>
          ) : (
            <div className="surface-well rounded-xl px-3.5 py-3.5 flex flex-wrap items-center justify-between gap-2.5">
              <span className="text-[12px] ink-muted">
                Không có mục nào khớp bộ lọc hiện tại.
              </span>
              <button
                type="button"
                onClick={() => {
                  setSeverityFilter("all");
                  setCategoryFilter("all");
                }}
                className="btn-tonal h-8 px-2.5 rounded-lg text-[11.5px] font-semibold cursor-pointer"
              >
                Xóa bộ lọc
              </button>
            </div>
          )
        ) : (
          <div
            className={`space-y-2 transition-opacity duration-200 ${
              isAuditRefreshing ? "opacity-65" : ""
            }`}
          >
            <div className="rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="surface-elevated text-[10.5px] font-semibold uppercase tracking-[0.04em] ink-muted">
                      {showAuditCol("severity") && (
                        <th className="py-2 pl-3 pr-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleAuditSort("severity")}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              auditSortBy === "severity"
                                ? "text-accent"
                                : "hover:text-[var(--ink-primary)]"
                            }`}
                          >
                            <span>Mức độ</span>
                            {renderAuditSortIcon("severity")}
                          </button>
                        </th>
                      )}

                      {showAuditCol("category") && (
                        <th className="py-2 px-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleAuditSort("category")}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              auditSortBy === "category"
                                ? "text-accent"
                                : "hover:text-[var(--ink-primary)]"
                            }`}
                          >
                            <span>Nhóm</span>
                            {renderAuditSortIcon("category")}
                          </button>
                        </th>
                      )}

                      <th
                        className={`py-2 whitespace-nowrap ${
                          !showAuditCol("severity") && !showAuditCol("category")
                            ? "pl-3 pr-2"
                            : "px-2"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleAuditSort("player")}
                          className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                            auditSortBy === "player"
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Cầu thủ</span>
                          {renderAuditSortIcon("player")}
                        </button>
                      </th>

                      {showAuditCol("position") && (
                        <th className="py-2 px-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleAuditSort("position")}
                            className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                              auditSortBy === "position"
                                ? "text-accent"
                                : "hover:text-[var(--ink-primary)]"
                            }`}
                          >
                            <span>Vị trí</span>
                            {renderAuditSortIcon("position")}
                          </button>
                        </th>
                      )}

                      <th className="py-2 px-2.5 w-full min-w-[180px] whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => toggleAuditSort("issue")}
                          className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                            auditSortBy === "issue"
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Vấn đề</span>
                          {renderAuditSortIcon("issue")}
                        </button>
                      </th>

                      {showAuditCol("ca") && (
                        <th className="py-2 px-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleAuditSort("ca")}
                            className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                              auditSortBy === "ca"
                                ? "text-accent"
                                : "hover:text-[var(--ink-primary)]"
                            }`}
                          >
                            <span>CA</span>
                            {renderAuditSortIcon("ca")}
                          </button>
                        </th>
                      )}

                      {showAuditCol("pa") && (
                        <th className="py-2 px-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleAuditSort("pa")}
                            className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                              auditSortBy === "pa"
                                ? "text-accent"
                                : "hover:text-[var(--ink-primary)]"
                            }`}
                          >
                            <span>PA</span>
                            {renderAuditSortIcon("pa")}
                          </button>
                        </th>
                      )}

                      {showAuditCol("age") && (
                        <th className="py-2 px-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleAuditSort("age")}
                            className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                              auditSortBy === "age"
                                ? "text-accent"
                                : "hover:text-[var(--ink-primary)]"
                            }`}
                          >
                            <span>Tuổi</span>
                            {renderAuditSortIcon("age")}
                          </button>
                        </th>
                      )}

                      {showAuditCol("wage") && (
                        <th className="py-2 px-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleAuditSort("wage")}
                            className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                              auditSortBy === "wage"
                                ? "text-accent"
                                : "hover:text-[var(--ink-primary)]"
                            }`}
                          >
                            <span>Lương {wagePeriodSuffix}</span>
                            {renderAuditSortIcon("wage")}
                          </button>
                        </th>
                      )}

                      {showAuditCol("contractExpiry") && (
                        <th className="py-2 px-2 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleAuditSort("contractExpiry")}
                            className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                              auditSortBy === "contractExpiry"
                                ? "text-accent"
                                : "hover:text-[var(--ink-primary)]"
                            }`}
                          >
                            <span>Hạn HĐ</span>
                            {renderAuditSortIcon("contractExpiry")}
                          </button>
                        </th>
                      )}

                      <th className="py-2 pl-[18px] pr-2.5 w-[166px] whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => toggleAuditSort("action")}
                          className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                            auditSortBy === "action"
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Thao tác</span>
                          {renderAuditSortIcon("action")}
                        </button>
                      </th>
                    </tr>
                  </thead>

                  <tbody>
                    {visibleAuditIssues.map((issue) => {
                      const sev = getAuditSeverityMeta(issue.severity, dark);
                      const actionMeta = getAuditQuickActionMeta(issue.quickAction, dark);
                      const ActionIcon = actionMeta.icon;
                      const isFixing = fixingIssueId === issue.id;
                      const meta =
                        auditPlayerLookup.byRefKey.get(issue.playerRefKey) ??
                        auditPlayerLookup.byUid.get(issue.playerUid);
                      const paBadge =
                        meta && meta.pa !== 0 ? formatPotentialBadge(meta.pa) : null;
                      const expiryRaw = meta?.contractExpiry?.trim() || "";
                      const expiryDisplay = expiryRaw
                        ? isValidIsoDate(expiryRaw)
                          ? formatIsoDateDisplay(expiryRaw)
                          : expiryRaw
                        : "";
                      const isInjuryIssue =
                        issue.category === "medical" &&
                        (issue.quickAction === "heal_injury" ||
                          Boolean(meta?.isInjured || meta?.injuryText?.trim()));
                      const matchedAuditInjury = isInjuryIssue
                        ? matchInjuryEntry(meta?.injuryText, injuryCatalogList)
                        : null;
                      const auditInjurySeverity = matchedAuditInjury
                        ? classifyInjurySeverity(matchedAuditInjury)
                        : null;
                      const auditInjuryDays = matchedAuditInjury
                        ? formatInjuryDaysRange(matchedAuditInjury)
                        : null;
                      const auditInjuryToneCls = auditInjurySeverity
                        ? dark
                          ? auditInjurySeverity.darkClass
                          : auditInjurySeverity.lightClass
                        : dark
                        ? "bg-rose-400/16 text-rose-300"
                        : "bg-rose-500/15 text-rose-700";
                      const auditInjuryTooltip = isInjuryIssue
                        ? buildDashboardInjuryTooltip(
                            meta?.injuryText,
                            matchedAuditInjury,
                            Boolean(onOpenInjuryDictionary)
                          )
                        : "";

                      return (
                        <tr
                          key={issue.id}
                          onClick={() => handleOpenAuditPlayer(issue)}
                          className="group row-zebra row-interactive cursor-pointer"
                        >
                          {showAuditCol("severity") && (
                            <td className="py-1.5 pl-3 pr-2 whitespace-nowrap align-middle">
                              <span
                                className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] font-bold leading-none ${sev.cls}`}
                              >
                                {sev.label}
                              </span>
                            </td>
                          )}

                          {showAuditCol("category") && (
                            <td className="py-1.5 px-2 whitespace-nowrap align-middle">
                              <span className="surface-well ink-secondary inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold leading-none">
                                {AUDIT_CATEGORY_LABELS[issue.category]}
                              </span>
                            </td>
                          )}

                          <td
                            className={`py-1.5 whitespace-nowrap align-middle ${
                              !showAuditCol("severity") && !showAuditCol("category")
                                ? "pl-3 pr-2"
                                : "px-2"
                            }`}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenAuditPlayer(issue);
                              }}
                              className="inline-flex items-center gap-1.5 text-[12.5px] font-bold ink-primary hover:text-accent transition truncate max-w-[195px] cursor-pointer text-left"
                              title={`Mở ${issue.playerName} trong Trình chỉnh sửa`}
                            >
                              <GameAvatar
                                uid={issue.playerUid}
                                name={issue.playerName}
                                kind="person"
                                size="xs"
                                dark={dark}
                                enabled={isReady}
                              />
                              <span className="truncate">{issue.playerName}</span>
                            </button>
                          </td>

                          {showAuditCol("position") && (
                            <td className="py-1.5 px-2 whitespace-nowrap align-middle">
                              {issue.position ? (
                                <span
                                  className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold tracking-tight leading-none ${getPositionBadgeClass(
                                    issue.position,
                                    meta?.isGoalkeeper,
                                    dark
                                  )}`}
                                >
                                  {issue.position}
                                </span>
                              ) : (
                                <span className="text-[11px] ink-muted">—</span>
                              )}
                            </td>
                          )}

                          <td className="py-1.5 px-2.5 max-w-0 align-middle">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <div className="min-w-0 flex-1">
                                <AuditIssueTooltipCell
                                  issue={issue}
                                  sev={sev}
                                  categoryLabel={AUDIT_CATEGORY_LABELS[issue.category]}
                                  actionMeta={actionMeta}
                                  isGoalkeeper={meta?.isGoalkeeper}
                                  matchedInjury={matchedAuditInjury}
                                  dark={dark}
                                />
                              </div>
                              {isInjuryIssue &&
                                (matchedAuditInjury || onOpenInjuryDictionary) && (
                                  <div className="inline-flex items-center gap-1 shrink-0">
                                    {onOpenInjuryDictionary ? (
                                      <button
                                        type="button"
                                        title={auditInjuryTooltip}
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          onOpenInjuryDictionary(meta?.injuryText);
                                        }}
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 cursor-pointer transition hover:brightness-115 ${auditInjuryToneCls}`}
                                      >
                                        <HeartPulse className="w-2.5 h-2.5 shrink-0" />
                                        <span>
                                          {auditInjurySeverity
                                            ? auditInjurySeverity.label
                                            : "Tra từ điển"}
                                        </span>
                                        {auditInjuryDays && auditInjuryDays !== "—" && (
                                          <span className="opacity-85 tabular-nums">
                                            · {auditInjuryDays}
                                          </span>
                                        )}
                                      </button>
                                    ) : (
                                      <span
                                        title={auditInjuryTooltip}
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 ${auditInjuryToneCls}`}
                                      >
                                        <HeartPulse className="w-2.5 h-2.5 shrink-0" />
                                        <span>
                                          {auditInjurySeverity?.label || "Chấn thương"}
                                        </span>
                                        {auditInjuryDays && auditInjuryDays !== "—" && (
                                          <span className="opacity-85 tabular-nums">
                                            · {auditInjuryDays}
                                          </span>
                                        )}
                                      </span>
                                    )}
                                    {matchedAuditInjury?.isRecurring && (
                                      <span
                                        title={`Chấn thương dễ tái phát (${matchedAuditInjury.name})`}
                                        className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[9px] font-bold leading-none shrink-0 ${
                                          dark
                                            ? "bg-amber-500/20 text-amber-300"
                                            : "bg-amber-500/16 text-amber-800"
                                        }`}
                                      >
                                        Tái phát
                                      </span>
                                    )}
                                  </div>
                                )}
                            </div>
                          </td>

                          {showAuditCol("ca") && (
                            <td className="py-1.5 px-2 text-right whitespace-nowrap align-middle tabular-nums">
                              {meta && meta.ca > 0 ? (
                                <span className="text-[12px] font-bold text-accent">
                                  {meta.ca}
                                </span>
                              ) : (
                                <span className="text-[11px] ink-muted">—</span>
                              )}
                            </td>
                          )}

                          {showAuditCol("pa") && (
                            <td className="py-1.5 px-2 text-right whitespace-nowrap align-middle tabular-nums">
                              {paBadge ? (
                                paBadge.isDynamic ? (
                                  <span
                                    title={
                                      paBadge.rangeText
                                        ? `Tiềm năng động: ${paBadge.rangeText}`
                                        : `PA động ${meta!.pa}`
                                    }
                                    className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-bold leading-none ${
                                      dark
                                        ? "bg-violet-400/16 text-violet-300"
                                        : "bg-violet-500/14 text-violet-700"
                                    }`}
                                  >
                                    {meta!.pa}
                                  </span>
                                ) : (
                                  <span
                                    className={`text-[12px] font-semibold ${
                                      dark ? "text-sky-400" : "text-sky-600"
                                    }`}
                                  >
                                    {paBadge.label}
                                  </span>
                                )
                              ) : (
                                <span className="text-[11px] ink-muted">—</span>
                              )}
                            </td>
                          )}

                          {showAuditCol("age") && (
                            <td className="py-1.5 px-2 text-right whitespace-nowrap align-middle tabular-nums">
                              <span className="text-[11.5px] font-medium ink-secondary">
                                {meta && meta.age > 0 ? meta.age : "—"}
                              </span>
                            </td>
                          )}

                          {showAuditCol("wage") && (
                            <td className="py-1.5 px-2 text-right whitespace-nowrap align-middle tabular-nums">
                              <span className="text-[11.5px] font-medium ink-secondary">
                                {meta && meta.wage > 0
                                  ? formatWageByPeriod(
                                      meta.wage,
                                      currency,
                                      activeWagePeriod
                                    ) || "—"
                                  : "—"}
                              </span>
                            </td>
                          )}

                          {showAuditCol("contractExpiry") && (
                            <td className="py-1.5 px-2 text-right whitespace-nowrap align-middle tabular-nums">
                              <span className="text-[11.5px] font-medium ink-secondary">
                                {expiryDisplay || "—"}
                              </span>
                            </td>
                          )}

                          <td
                            className="py-1.5 pl-2 pr-2.5 whitespace-nowrap align-middle"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="w-[148px] ml-auto flex items-center justify-end">
                              <button
                                type="button"
                                disabled={
                                  isFixing ||
                                  fixingIssueId !== null ||
                                  fixingAll ||
                                  !isReady
                                }
                                title={
                                  !isReady
                                    ? "Cần kết nối và nạp Save FM27"
                                    : `${actionMeta.label} cho ${issue.playerName}`
                                }
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void handleAuditQuickFix(issue);
                                }}
                                className={
                                  actionMeta.isDirectFix
                                    ? "w-full h-8 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center justify-start gap-2 whitespace-nowrap cursor-pointer transition ink-primary group-hover:bg-[var(--bg-elevated)] hover:bg-[var(--accent-soft)]! hover:text-[var(--accent-ink)]! disabled:opacity-45 disabled:cursor-not-allowed"
                                    : "w-full h-8 px-2.5 rounded-lg text-[11.5px] font-medium inline-flex items-center justify-start gap-2 whitespace-nowrap cursor-pointer transition ink-muted group-hover:ink-secondary hover:ink-primary! hover:bg-[var(--bg-elevated)] disabled:opacity-45 disabled:cursor-not-allowed"
                                }
                              >
                                {isFixing ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 text-accent" />
                                ) : (
                                  <ActionIcon
                                    className={`w-3.5 h-3.5 shrink-0 ${actionMeta.iconCls}`}
                                  />
                                )}
                                <span className="truncate">
                                  {isFixing ? "Đang xử lý..." : actionMeta.label}
                                </span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Expand / Collapse Toggle when > 8 Issues */}
            {sortedAuditIssues.length > 8 && (
              <div className="pt-0.5 flex justify-center">
                <button
                  type="button"
                  onClick={() => setShowAllAudit((prev) => !prev)}
                  className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[11.5px] font-semibold cursor-pointer"
                >
                  {showAllAudit ? (
                    <>
                      <span>Thu gọn</span>
                      <ChevronUp className="w-3.5 h-3.5" />
                    </>
                  ) : (
                    <>
                      <span>Xem thêm {sortedAuditIssues.length - 8} cảnh báo</span>
                      <ChevronDown className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Compact Squad Age & Peak Curve Overview */}
      {isReady && effectiveSquad.length > 0 && (
        <SquadAgeCurveChart
          players={effectiveSquad}
          dark={dark}
          currencySymbol={currency}
          onSelectPlayer={onOpenPlayer}
          compact
          collapsible
          defaultCollapsed
        />
      )}

      {/* Compact Safety & Protection Strip */}
      {hasProtection && (
        <section className="surface-card rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-[11.5px] font-semibold ink-secondary px-1">
            <ShieldCheck className="w-4 h-4 text-accent shrink-0" />
            <span>Bảo vệ dữ liệu Save đang hoạt động</span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate("vault")}
              className="btn-tonal group inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-[11.5px] cursor-pointer"
            >
              <span
                className={`w-5.5 h-5.5 rounded-md flex items-center justify-center shrink-0 ${
                  activeVaultCount > 0
                    ? "bg-accent-soft text-accent"
                    : "surface-well ink-muted"
                }`}
              >
                <ArchiveRestore className="w-3 h-3" />
              </span>
              <span className="text-left">
                <span className="font-semibold ink-primary">Kho Giá trị gốc</span>
                <span className="ink-secondary ml-1.5 tabular-nums">
                  <strong className={activeVaultCount > 0 ? "text-accent" : "ink-primary"}>
                    {activeVaultCount}
                  </strong>{" "}
                  trường có bản gốc
                </span>
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-[var(--ink-muted)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate("vault")}
              className="btn-tonal group inline-flex items-center gap-2 px-3 py-1.5 rounded-xl text-[11.5px] cursor-pointer"
            >
              <span
                className={`w-5.5 h-5.5 rounded-md flex items-center justify-center shrink-0 ${
                  activeFreezeCount > 0
                    ? dark
                      ? "bg-sky-400/14 text-sky-400"
                      : "bg-sky-500/14 text-sky-600"
                    : "surface-well ink-muted"
                }`}
              >
                <Snowflake className="w-3 h-3" />
              </span>
              <span className="text-left">
                <span className="font-semibold ink-primary">Freeze</span>
                <span className="ink-secondary ml-1.5 tabular-nums">
                  <strong
                    className={
                      activeFreezeCount > 0
                        ? dark
                          ? "text-sky-400"
                          : "text-sky-600"
                        : "ink-primary"
                    }
                  >
                    {activeFreezeCount}
                  </strong>{" "}
                  chỉ số đang khóa
                </span>
              </span>
              <ChevronRight className="w-3.5 h-3.5 text-[var(--ink-muted)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition shrink-0" />
            </button>
          </div>
        </section>
      )}

      {/* Bottom 12-Col Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Left 7 Cols: Top 6 Squad Stars */}
        <div className="lg:col-span-7 surface-card rounded-2xl p-3.5 flex flex-col">
          <div className="flex items-center justify-between gap-2.5 px-1 pb-2.5">
            <div>
              <h2 className="text-[14px] font-bold tracking-[-0.015em] ink-primary">
                Ngôi sao đội hình
              </h2>
              <p className="text-[11px] ink-muted mt-0.5">
                Top 6 cầu thủ theo CA · Bấm để mở trình chỉnh sửa chi tiết
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("squad")}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-accent-soft text-accent text-[11.5px] font-semibold hover:brightness-110 transition cursor-pointer shrink-0 tabular-nums"
            >
              Xem tất cả ({effectiveSquad.length})
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 flex flex-col gap-1">
            {topPlayers.map((p) => {
              const effPa = effectivePotential(p.pa);
              const paBadge = formatPotentialBadge(p.pa);
              const gap = Math.max(0, effPa - p.ca);
              const caWidth = Math.min(100, Math.max(0, (p.ca / 200) * 100));
              const paWidth = Math.min(100, Math.max(0, (effPa / 200) * 100));
              const injured = Boolean(p.isInjured || p.injuryText?.trim());
              const matchedInjury = injured
                ? matchInjuryEntry(p.injuryText, injuryCatalogList)
                : null;
              const injurySeverity = matchedInjury
                ? classifyInjurySeverity(matchedInjury)
                : null;
              const injuryDaysRange = matchedInjury
                ? formatInjuryDaysRange(matchedInjury)
                : null;
              const injuryToneCls = injurySeverity
                ? dark
                  ? injurySeverity.darkClass
                  : injurySeverity.lightClass
                : dark
                ? "bg-rose-400/16 text-rose-300"
                : "bg-rose-500/15 text-rose-700";
              const injuryTooltip = injured
                ? buildDashboardInjuryTooltip(
                    p.injuryText,
                    matchedInjury,
                    Boolean(onOpenInjuryDictionary)
                  )
                : "";
              const formattedWage = formatWageByPeriod(
                p.wage,
                currency,
                activeWagePeriod
              );

              return (
                <div
                  key={p.refKey}
                  role="button"
                  tabIndex={0}
                  onClick={() => onOpenPlayer(p)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onOpenPlayer(p);
                    }
                  }}
                  className="row-zebra row-interactive group w-full px-3 py-2 rounded-xl flex items-center justify-between gap-3 cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <GameAvatar
                      uid={p.uid}
                      refKey={p.refKey}
                      name={p.name}
                      kind="person"
                      size="sm"
                      dark={dark}
                      enabled={isReady}
                    />
                    <span className="surface-elevated w-6 h-6 rounded-md shrink-0 flex items-center justify-center text-[11px] font-bold tabular-nums ink-secondary">
                      {p.squadNumber > 0 ? p.squadNumber : "—"}
                    </span>

                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-[12.5px] font-semibold ink-primary truncate">
                          {p.name}
                        </span>
                        {p.position && (
                          <span
                            className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold tracking-tight leading-none shrink-0 ${getPositionBadgeClass(
                              p.position,
                              p.isGoalkeeper,
                              dark
                            )}`}
                          >
                            {p.position}
                          </span>
                        )}
                        {injured && (
                          <>
                            {onOpenInjuryDictionary ? (
                              <button
                                type="button"
                                title={injuryTooltip}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenInjuryDictionary(p.injuryText);
                                }}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 cursor-pointer transition hover:brightness-115 ${injuryToneCls}`}
                              >
                                <HeartPulse className="w-2.5 h-2.5 shrink-0" />
                                <span>
                                  {injurySeverity
                                    ? injurySeverity.label
                                    : "Chấn thương"}
                                </span>
                                {injuryDaysRange && injuryDaysRange !== "—" && (
                                  <span className="opacity-85 tabular-nums">
                                    · {injuryDaysRange}
                                  </span>
                                )}
                              </button>
                            ) : (
                              <span
                                title={injuryTooltip}
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 ${injuryToneCls}`}
                              >
                                <HeartPulse className="w-2.5 h-2.5 shrink-0" />
                                <span>
                                  {injurySeverity
                                    ? injurySeverity.label
                                    : "Chấn thương"}
                                </span>
                                {injuryDaysRange && injuryDaysRange !== "—" && (
                                  <span className="opacity-85 tabular-nums">
                                    · {injuryDaysRange}
                                  </span>
                                )}
                              </span>
                            )}
                            {matchedInjury?.isRecurring && (
                              <span
                                title={`Chấn thương dễ tái phát (${matchedInjury.name})`}
                                className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[9px] font-bold leading-none shrink-0 ${
                                  dark
                                    ? "bg-amber-500/20 text-amber-300"
                                    : "bg-amber-500/16 text-amber-800"
                                }`}
                              >
                                Tái phát
                              </span>
                            )}
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-2 mt-1">
                        <div className="w-28 h-[3.5px] rounded-full surface-well overflow-hidden relative shrink-0">
                          <div
                            className={`absolute inset-y-0 left-0 rounded-full ${
                              paBadge.isDynamic
                                ? dark
                                  ? "bg-violet-400/45"
                                  : "bg-violet-500/38"
                                : dark
                                ? "bg-sky-400/40"
                                : "bg-sky-500/35"
                            }`}
                            style={{ width: `${paWidth}%` }}
                          />
                          <div
                            className="absolute inset-y-0 left-0 rounded-full"
                            style={{
                              width: `${caWidth}%`,
                              backgroundColor: "var(--accent)",
                            }}
                          />
                        </div>
                        {paBadge.isDynamic ? (
                          <span
                            title={
                              paBadge.rangeText
                                ? `Tiềm năng động: ${paBadge.rangeText}`
                                : `PA động ${p.pa}`
                            }
                            className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 ${
                              dark
                                ? "bg-violet-400/14 text-violet-300"
                                : "bg-violet-500/12 text-violet-700"
                            }`}
                          >
                            PA động
                          </span>
                        ) : (
                          <span
                            className={`text-[10px] font-medium tabular-nums shrink-0 ${
                              gap > 0 ? "ink-muted" : "text-accent"
                            }`}
                          >
                            {gap > 0 ? `+${gap} PA` : "Max"}
                          </span>
                        )}
                        {formattedWage && (
                          <span className="text-[10px] font-medium ink-muted tabular-nums truncate">
                            · {formattedWage}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3.5 shrink-0 tabular-nums">
                    <div className="text-right">
                      <div className="text-[9px] font-semibold uppercase tracking-wider ink-muted leading-none">
                        CA
                      </div>
                      <div className="text-[13.5px] font-bold text-accent mt-0.5 leading-none">
                        {p.ca}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[9px] font-semibold uppercase tracking-wider ink-muted leading-none">
                        PA
                      </div>
                      {paBadge.isDynamic ? (
                        <div
                          title={
                            paBadge.rangeText
                              ? `Tiềm năng động: ${paBadge.rangeText} (ước tính ${effPa})`
                              : `Tiềm năng động ${p.pa}`
                          }
                          className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[11.5px] font-bold mt-0.5 leading-none ${
                            dark
                              ? "bg-violet-400/16 text-violet-300"
                              : "bg-violet-500/14 text-violet-700"
                          }`}
                        >
                          {p.pa}
                        </div>
                      ) : (
                        <div
                          className={`text-[13.5px] font-semibold mt-0.5 leading-none ${
                            dark ? "text-sky-400" : "text-sky-600"
                          }`}
                        >
                          {paBadge.label}
                        </div>
                      )}
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-[var(--ink-muted)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition" />
                  </div>
                </div>
              );
            })}

            {topPlayers.length === 0 && (
              <div className="flex-1 surface-well rounded-xl py-9 px-5 flex flex-col items-center justify-center text-center">
                <Users className="w-5 h-5 ink-muted mb-1.5 opacity-70" />
                <div className="text-[12.5px] font-semibold ink-secondary">
                  {!isConnected
                    ? "Chưa kết nối tới FM27"
                    : !isReady
                    ? "Đang chờ bạn nạp Save trong FM27"
                    : "Chưa có dữ liệu đội hình"}
                </div>
                <p className="text-[11px] ink-muted mt-1 max-w-xs">
                  {!isConnected
                    ? "Mở FM27 và Load Save để danh sách cầu thủ đội một tự động hiển thị tại đây."
                    : "Khi Save đã nạp xong, các ngôi sao có CA cao nhất sẽ xuất hiện ở đây."}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Right 5 Cols: 1-Click Quick Actions */}
        <div className="lg:col-span-5 surface-card rounded-2xl p-3.5 flex flex-col">
          <div className="flex items-center justify-between gap-2.5 px-1 pb-2.5">
            <div>
              <h2 className="text-[14px] font-bold tracking-[-0.015em] ink-primary">
                Thao tác nhanh 1-Click
              </h2>
              <p className="text-[11px] ink-muted mt-0.5">
                Gọi trực tiếp ActionID trong nhân FM27
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate("actions")}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-accent-soft text-accent text-[11.5px] font-semibold hover:brightness-110 transition cursor-pointer shrink-0"
            >
              Tất cả (22)
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex-1 flex flex-col justify-between gap-1">
            {QUICK_ACTIONS.map((item) => {
              const Icon = item.icon;
              const isRunning = Boolean(runningActions[item.action]);
              return (
                <button
                  key={item.action}
                  type="button"
                  disabled={!isReady || isRunning}
                  title={!isReady ? "Cần kết nối và nạp Save FM27" : undefined}
                  onClick={() => handleQuickAction(item.action, item.target, item.title)}
                  className={`row-zebra row-interactive group w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2.5 text-left cursor-pointer disabled:opacity-50 ${
                    isRunning ? "disabled:cursor-wait" : "disabled:cursor-not-allowed"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                        dark ? item.toneDark : item.toneLight
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold ink-primary truncate leading-tight">
                        {item.title}
                      </div>
                      <div className="text-[11px] ink-muted truncate mt-0.5 leading-tight">
                        {item.sub}
                      </div>
                    </div>
                  </div>

                  {isRunning ? (
                    <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />
                  ) : (
                    <ChevronRight className="w-3.5 h-3.5 text-[var(--ink-muted)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </section>
      {/* =================================================================
          FIX ALL CONFIRMATION PREVIEW MODAL (Portal, Pure Tonal Depth)
         ================================================================= */}
      {showFixAllModal &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            data-accent={portalAccent}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 animate-enter"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget && !fixingAll) {
                setShowFixAllModal(false);
              }
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Xác nhận sửa hàng loạt Bác sĩ CLB"
              className="surface-modal rounded-[20px] w-full max-w-[580px] max-h-[84vh] flex flex-col overflow-hidden"
            >
              {/* Modal Header */}
              <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-accent">
                    <Wand2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Bác sĩ CLB · Xác nhận sửa hàng loạt</span>
                  </div>
                  <h3 className="text-[16px] font-bold tracking-[-0.02em] ink-primary mt-0.5">
                    Xem trước các thay đổi sẽ áp dụng ({selectedFixAllIssues.length}/
                    {fixableAuditIssues.length})
                  </h3>
                  <p className="text-[11.5px] ink-muted mt-0.5">
                    Tích chọn những mục bạn muốn xử lý. Thay đổi hợp đồng &amp; thể lực đều tự động sao lưu vào Kho gốc.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={fixingAll}
                  onClick={() => setShowFixAllModal(false)}
                  aria-label="Đóng hộp xác nhận"
                  className="btn-ghost w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-40"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Quick Select All / Scope Strip */}
              <div className="px-5 pb-2 flex items-center justify-between gap-2 text-[11px]">
                <span className="ink-secondary font-medium">
                  {severityFilter !== "all" || categoryFilter !== "all"
                    ? "Đang áp dụng theo bộ lọc hiện tại"
                    : "Danh sách mục có hỗ trợ xử lý 1 chạm"}
                </span>
                {fixableAuditIssues.length > 1 && (
                  <button
                    type="button"
                    disabled={fixingAll}
                    onClick={() => {
                      if (selectedFixAllIssues.length === fixableAuditIssues.length) {
                        setFixAllSelectedIds(new Set());
                      } else {
                        setFixAllSelectedIds(new Set(fixableAuditIssues.map((i) => i.id)));
                      }
                    }}
                    className="btn-ghost px-2 py-0.5 rounded-md text-[11px] font-semibold text-accent cursor-pointer disabled:opacity-45"
                  >
                    {selectedFixAllIssues.length === fixableAuditIssues.length
                      ? "Bỏ chọn tất cả"
                      : "Chọn tất cả"}
                  </button>
                )}
              </div>

              {/* Checkable Preview List */}
              <div className="px-5 pb-3 overflow-y-auto space-y-1.5 flex-1 min-h-0">
                {fixableAuditIssues.map((issue) => {
                  const checked = fixAllSelectedIds.has(issue.id);
                  const meta = getAuditQuickActionMeta(issue.quickAction, dark);
                  const Icon = meta.icon;
                  const sev = getAuditSeverityMeta(issue.severity, dark);

                  return (
                    <button
                      key={issue.id}
                      type="button"
                      disabled={fixingAll}
                      onClick={() => toggleFixAllItem(issue.id)}
                      className={`w-full text-left rounded-xl px-3 py-2.5 flex items-start gap-2.5 transition cursor-pointer disabled:cursor-wait ${
                        checked
                          ? "surface-elevated"
                          : "surface-well opacity-60 hover:opacity-85"
                      }`}
                    >
                      <span
                        className={`mt-0.5 w-4 h-4 rounded-[5px] flex items-center justify-center shrink-0 transition ${
                          checked
                            ? "bg-accent"
                            : "bg-[var(--bg-card)]"
                        }`}
                      >
                        {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </span>

                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                          <span className="text-[12.5px] font-bold ink-primary truncate">
                            {issue.playerName}
                          </span>
                          {issue.position && (
                            <span
                              className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold leading-none shrink-0 ${getPositionBadgeClass(
                                issue.position,
                                undefined,
                                dark
                              )}`}
                            >
                              {issue.position}
                            </span>
                          )}
                          <span
                            className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold leading-none shrink-0 ${sev.cls}`}
                          >
                            {sev.label}
                          </span>
                          <span className="text-[11px] ink-muted truncate">
                            · {issue.title}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 text-[11.5px] font-semibold ink-secondary">
                          <Icon className={`w-3.5 h-3.5 shrink-0 ${meta.iconCls}`} />
                          <span className="ink-primary">{meta.label}:</span>
                          <span className="font-normal ink-secondary truncate">
                            {meta.previewChange}
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}

                {/* Transparent Notice of Manual-Only Issues That Will NOT Be Touched */}
                {manualOnlyAuditIssues.length > 0 && (
                  <div className="surface-well rounded-xl px-3 py-2 flex items-start gap-2 text-[11px] ink-muted mt-2">
                    <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 opacity-80" />
                    <div className="leading-relaxed min-w-0">
                      <span className="font-semibold ink-secondary">
                        {manualOnlyAuditIssues.length} mục giữ nguyên (cần sửa thủ công):{" "}
                      </span>
                      <span>
                        {manualOnlyAuditIssues
                          .map(
                            (m) =>
                              `${m.playerName} (${AUDIT_CATEGORY_LABELS[m.category]})`
                          )
                          .join(", ")}
                        .
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Live Progress Bar While Applying */}
              {fixingAll && fixAllProgress && (
                <div className="px-5 pb-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11.5px]">
                    <span className="inline-flex items-center gap-1.5 font-semibold ink-primary truncate">
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                      <span className="truncate">{fixAllProgress.label}</span>
                    </span>
                    <span className="font-mono-code font-bold text-accent tabular-nums shrink-0">
                      {fixAllProgress.done}/{fixAllProgress.total}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full surface-well overflow-hidden">
                    <div
                      className="h-full rounded-full bg-accent transition-all duration-300"
                      style={{
                        width: `${
                          fixAllProgress.total > 0
                            ? Math.round(
                                (fixAllProgress.done / fixAllProgress.total) * 100
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Modal Footer */}
              <div className="px-5 py-3 surface-well flex items-center justify-between gap-3">
                <span className="text-[11px] ink-muted tabular-nums">
                  {selectedFixAllIssues.length > 0
                    ? `Sẽ thực thi ${selectedFixAllIssues.length} thay đổi vào FM27`
                    : "Hãy chọn ít nhất 1 mục để thực thi"}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={fixingAll}
                    onClick={() => setShowFixAllModal(false)}
                    className="btn-tonal h-8 px-3.5 rounded-lg text-[12px] font-semibold cursor-pointer disabled:opacity-45"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    disabled={fixingAll || selectedFixAllIssues.length === 0 || !isReady}
                    onClick={() => void handleConfirmFixAll()}
                    className="btn-primary inline-flex items-center gap-1.5 h-8 px-4 rounded-lg text-[12px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {fixingAll ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <Wand2 className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      {fixingAll
                        ? "Đang áp dụng..."
                        : `Xác nhận sửa (${selectedFixAllIssues.length})`}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
