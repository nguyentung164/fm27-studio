import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  BookOpen,
  Briefcase,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Flame,
  GitCompareArrows,
  GraduationCap,
  HeartPulse,
  Languages,
  Loader2,
  Minus,
  Radar,
  RefreshCw,
  Search,
  SearchX,
  Shield,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Star,
  TrendingUp,
  Users,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { GameAvatar } from "./GameAvatar";
import {
  MultiSortChainBar,
  MultiSortToggleButton,
  SortHeaderIndicator,
} from "./MultiSortBar";
import { bridgeApi } from "../api";
import {
  compareBySortRules,
  compareNullableNumber,
  compareNullableString,
  usePersistedMultiSort,
  type SortDirection,
  type SortRule,
} from "../utils/tableSort";
import type {
  CustomWeightProfile,
  DevSnapshot,
  HeightUnit,
  PresetItem,
  RamInjuryEntry,
  RamLanguageEntry,
  SpokenLanguageItem,
  SquadPlayer,
  StaffCoachingAttrs,
  StaffMember,
  TeamSummary,
  WagePeriod,
} from "../types";
import {
  formatCoachingStars,
  isEligibleCoachingStaff,
  optimizeCoachingStaff,
  type CoachingCategoryId,
  type CoachingSlotResult,
} from "../utils/coachingCalc";
import {
  effectivePotential,
  formatIsoDateDisplay,
  formatPotentialBadge,
  isValidIsoDate,
  normalizeFitnessPct,
} from "../utils/fieldMeta";
import {
  formatHeightByUnit,
  formatWageByPeriod,
  getWagePeriodLabel,
  getWagePeriodSuffix,
} from "../utils/displayUnits";
import {
  classifyInjurySeverity,
  formatInjuryDaysRange,
  matchInjuryEntry,
} from "../utils/injuryCatalog";
import { normalizeSaveGuid } from "../utils/squadGrowth";
import { SquadGrowthBoard } from "./SquadGrowthBoard";
import { LoanArmyPanel } from "./LoanArmyPanel";
import {
  computePlayerMetaScore,
  getMetaVerdictBadgeClass,
  type MetaScoreResult,
} from "../utils/metaScore";
import { BUILT_IN_PRESETS } from "../utils/presets";
import {
  extractUniqueSquadLanguageNames,
  formatProficiencyLabel,
  matchesSpokenLanguage,
  sortSpokenLanguages,
} from "../utils/languageHelpers";
import { matchesQuery, normalizeSearch } from "../utils/text";
import { BulkLanguageModal } from "./BulkLanguageModal";
import {
  TableColumnPicker,
  usePersistedColumns,
  parseContractExpirySortValue,
  parseMoneyRangeSortValue,
  parseWageSortValue,
  type TableColumnDef,
} from "./TableColumnPicker";
import { SquadAgeCurveChart } from "./charts/SquadAgeCurveChart";
import { useVirtualRows } from "../hooks/useVirtualRows";

export type TeamScopeState = {
  scope: "first" | "loaned" | "youth" | "staff";
  teamIndex?: number;
};

export type SquadMassEditMode =
  | { type: "boost_ca_pa"; delta: number }
  | { type: "pa_190" }
  | { type: "peak_fitness" }
  | { type: "preset"; preset: PresetItem }
  | { type: "extend_contract"; years: number }
  | { type: "heal_injuries" }
  | { type: "remove_bans" };

export type StaffMassEditMode =
  | { type: "boost_ca_pa"; delta: number }
  | { type: "pa_190" }
  | { type: "extend_contract"; years: number }
  | { type: "preset"; preset: PresetItem };

export interface SquadViewProps {
  squad: SquadPlayer[];
  loading: boolean;
  connected: boolean;
  saveGuid?: string | number;
  presets?: PresetItem[];
  customWeightProfile?: CustomWeightProfile | null;
  onOpenRoleWeightEditor?: () => void;
  onOpenClub?: (refKey: string, name: string, uid?: number) => void;
  search: string;
  onSearchChange: (v: string) => void;
  tier: "all" | "elite" | "upside" | "wonderkid";
  onTierChange: (v: "all" | "elite" | "upside" | "wonderkid") => void;
  massProgress: { active: boolean; current: number; total: number; label: string } | null;
  onRefresh: () => void;
  onOpenPlayer: (p: SquadPlayer) => void;
  onRunQuickAction: (action: string, target: string, label: string) => Promise<void>;
  onComparePlayers: (players: SquadPlayer[]) => void;
  onMassEdit(players: SquadPlayer[], mode: SquadMassEditMode): Promise<void>;
  onMassEditStaff?(members: StaffMember[], mode: StaffMassEditMode): Promise<void>;
  dark: boolean;
  currencySymbol?: string;
  wagePeriod?: WagePeriod;
  heightUnit?: HeightUnit;
  injuryCatalog?: RamInjuryEntry[];
  onOpenInjuryDictionary?: (initialQuery?: string) => void;
  devSnapshots?: DevSnapshot[];
  gameDate?: string;
  autoSnapshotEnabled?: boolean;
  onToggleAutoSnapshot?: (next: boolean) => void;
  onCaptureSquadSnapshotNow?: () => void;
  capturingSquadSnapshot?: boolean;
  teams?: TeamSummary[];
  activeTeamScope?: TeamScopeState;
  onChangeTeamScope?: (next: TeamScopeState) => void;
  loanedOutCount?: number;
  youthCandidatesCount?: number;
  staff?: StaffMember[];
  staffLoading?: boolean;
  onOpenStaff?: (member: StaffMember) => void;
  onOptimizeCoach?: (
    coach: StaffMember,
    categoryId: CoachingCategoryId
  ) => Promise<void>;
  onOptimizeAllWeakCoaches?: (
    assignments: Array<{ coach: StaffMember; categoryId: CoachingCategoryId }>
  ) => Promise<void>;
  initialStaffMode?: "list" | "optimizer";
  onStaffViewModeChange?: (mode: "list" | "optimizer") => void;
  onAddPlayersToBasket?: (players: SquadPlayer[]) => void;
  onOpenBulkEditPlayers?: (players: SquadPlayer[]) => void;
  onOpenTemplateEditor?: () => void;
}

type PlayerColId =
  | "squadNumber"
  | "name"
  | "age"
  | "ca"
  | "pa"
  | "metaScore"
  | "gap"
  | "fitness"
  | "wageContract"
  | "position"
  | "nationality"
  | "languages"
  | "height"
  | "value"
  | "reputation"
  | "sharpness"
  | "fatigue"
  | "morale"
  | "status"
  | "wage"
  | "contractExpiry"
  | "uid";

type StaffColId =
  | "name"
  | "job"
  | "age"
  | "ca"
  | "pa"
  | "reputation"
  | "wage"
  | "nationality"
  | "gap"
  | "ddm"
  | "attacking"
  | "defending"
  | "tactical"
  | "technical"
  | "fitness"
  | "goalkeeping"
  | "youngsters"
  | "peopleMgmt"
  | "uid";

type SortKey = PlayerColId;
type TierOption = SquadViewProps["tier"];
type QuickRoleFilter = "none" | "gk" | "outfield" | "injured";
type StaffRoleFilter = "all" | "coaching" | "board";
type StaffSortKey = StaffColId;
type PositionLine = "gk" | "def" | "mid" | "att" | "unknown";

const PLAYER_COLUMNS: readonly TableColumnDef<PlayerColId>[] = [
  // Core columns (default visible, all hideable except name)
  { id: "squadNumber", label: "Số áo (#)", shortLabel: "#", group: "core", defaultVisible: true, minimal: true },
  { id: "name", label: "Cầu thủ", group: "core", defaultVisible: true, minimal: true, locked: true },
  { id: "age", label: "Tuổi", group: "core", defaultVisible: true, minimal: true },
  { id: "ca", label: "CA", group: "core", defaultVisible: true, minimal: true },
  { id: "pa", label: "PA", group: "core", defaultVisible: true, minimal: true },
  { id: "metaScore", label: "Điểm Meta", shortLabel: "Meta", group: "core", defaultVisible: true, minimal: false },
  { id: "gap", label: "Phát triển", group: "core", defaultVisible: true, minimal: true },
  { id: "fitness", label: "Thể lực", group: "core", defaultVisible: true, minimal: false },
  { id: "morale", label: "Tinh thần", group: "core", defaultVisible: true, minimal: false },
  { id: "wageContract", label: "Lương / HĐ", group: "core", defaultVisible: true, minimal: false },
  // Extra data columns
  { id: "position", label: "Vị trí", group: "extra", defaultVisible: false },
  { id: "nationality", label: "Quốc tịch", group: "extra", defaultVisible: false },
  { id: "languages", label: "Ngôn ngữ", group: "extra", defaultVisible: false },
  { id: "height", label: "Chiều cao", group: "extra", defaultVisible: false },
  { id: "value", label: "Giá trị", group: "extra", defaultVisible: false },
  { id: "reputation", label: "Danh tiếng", group: "extra", defaultVisible: false },
  { id: "sharpness", label: "Độ bén", group: "extra", defaultVisible: false },
  { id: "fatigue", label: "Mệt mỏi", group: "extra", defaultVisible: false },
  { id: "status", label: "Tình trạng", group: "extra", defaultVisible: false },
  { id: "wage", label: "Lương tuần", group: "extra", defaultVisible: false },
  { id: "contractExpiry", label: "Hạn HĐ", group: "extra", defaultVisible: false },
  { id: "uid", label: "UID", group: "extra", defaultVisible: false },
];

const STAFF_COLUMNS: readonly TableColumnDef<StaffColId>[] = [
  // Core columns (default visible)
  { id: "name", label: "Nhân sự", group: "core", defaultVisible: true, minimal: true, locked: true },
  { id: "job", label: "Chức danh", group: "core", defaultVisible: true, minimal: true },
  { id: "age", label: "Tuổi", group: "core", defaultVisible: true, minimal: false },
  { id: "ca", label: "CA", group: "core", defaultVisible: true, minimal: true },
  { id: "pa", label: "PA", group: "core", defaultVisible: true, minimal: true },
  { id: "reputation", label: "Danh tiếng", group: "core", defaultVisible: true, minimal: false },
  { id: "wage", label: "Lương tuần", group: "core", defaultVisible: true, minimal: false },
  // Extra data columns
  { id: "nationality", label: "Quốc tịch", group: "extra", defaultVisible: false },
  { id: "gap", label: "Gap (PA-CA)", shortLabel: "Gap", group: "extra", defaultVisible: false },
  { id: "ddm", label: "DDM (QT·KL·ĐV)", shortLabel: "DDM", group: "extra", defaultVisible: false },
  { id: "attacking", label: "Tấn công", group: "extra", defaultVisible: false },
  { id: "defending", label: "Phòng ngự", group: "extra", defaultVisible: false },
  { id: "tactical", label: "Chiến thuật", group: "extra", defaultVisible: false },
  { id: "technical", label: "Kỹ thuật", group: "extra", defaultVisible: false },
  { id: "fitness", label: "Thể lực", group: "extra", defaultVisible: false },
  { id: "goalkeeping", label: "Thủ môn", group: "extra", defaultVisible: false },
  { id: "youngsters", label: "Đào tạo trẻ", group: "extra", defaultVisible: false },
  { id: "peopleMgmt", label: "Quản lý NS", group: "extra", defaultVisible: false },
  { id: "uid", label: "UID", group: "extra", defaultVisible: false },
];

const PLAYER_SORT_KEYS: readonly SortKey[] = PLAYER_COLUMNS.map((c) => c.id);
const PLAYER_DEFAULT_SORT_RULES: readonly SortRule<SortKey>[] = [{ key: "ca", dir: "desc" }];
const PLAYER_DEFAULT_ASC_KEYS: readonly SortKey[] = [
  "name",
  "squadNumber",
  "age",
  "position",
  "nationality",
  "contractExpiry",
  "uid",
];
const PLAYER_SORT_LABELS: Record<SortKey, string> = Object.fromEntries(
  PLAYER_COLUMNS.map((c) => [c.id, c.shortLabel ?? c.label])
) as Record<SortKey, string>;

const STAFF_SORT_KEYS: readonly StaffSortKey[] = STAFF_COLUMNS.map((c) => c.id);
const STAFF_DEFAULT_SORT_RULES: readonly SortRule<StaffSortKey>[] = [{ key: "ca", dir: "desc" }];
const STAFF_DEFAULT_ASC_KEYS: readonly StaffSortKey[] = [
  "name",
  "job",
  "nationality",
  "age",
  "uid",
];
const STAFF_SORT_LABELS: Record<StaffSortKey, string> = Object.fromEntries(
  STAFF_COLUMNS.map((c) => [c.id, c.shortLabel ?? c.label])
) as Record<StaffSortKey, string>;

const POSITION_LINE_ORDER: Readonly<Record<PositionLine, number>> = {
  gk: 0,
  def: 1,
  mid: 2,
  att: 3,
  unknown: 4,
};

type DockPopoverAlign = "left" | "right";
type PlayerDockMenu = "boost" | "recovery" | "preset" | null;
type StaffDockMenu = "boost" | "preset" | null;

interface DockPopoverPos {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
  maxHeight: number;
}

function computeDockPopoverPosition(
  triggerEl: HTMLElement,
  menuWidth: number,
  align: DockPopoverAlign
): { pos: DockPopoverPos; accent: string | undefined } {
  const accentHost = triggerEl.closest("[data-accent]");
  const accent = accentHost?.getAttribute("data-accent") || undefined;
  const rect = triggerEl.getBoundingClientRect();
  const viewportW = window.innerWidth;
  const viewportH = window.innerHeight;
  const topSafeMargin = 60; // room below 48px titlebar
  const bottomSafeMargin = 16;
  const spaceAbove = rect.top - topSafeMargin;
  const spaceBelow = viewportH - rect.bottom - bottomSafeMargin;

  const horizontalPos: Pick<DockPopoverPos, "left" | "right"> =
    align === "left"
      ? {
          left:
            viewportW > menuWidth + 32
              ? Math.max(16, Math.min(viewportW - menuWidth - 16, rect.left))
              : 16,
        }
      : {
          right:
            viewportW > menuWidth + 32
              ? Math.min(viewportW - menuWidth - 16, Math.max(16, viewportW - rect.right))
              : 16,
        };

  if (spaceAbove >= 180 || spaceAbove >= spaceBelow) {
    return {
      accent,
      pos: {
        bottom: Math.max(bottomSafeMargin, viewportH - rect.top + 8),
        ...horizontalPos,
        maxHeight: Math.max(120, Math.min(260, Math.floor(spaceAbove))),
      },
    };
  }

  return {
    accent,
    pos: {
      top: Math.min(viewportH - 136, rect.bottom + 8),
      ...horizontalPos,
      maxHeight: Math.max(120, Math.min(260, Math.floor(spaceBelow))),
    },
  };
}

const TIER_FILTERS: Array<{ id: TierOption; label: string }> = [
  { id: "all", label: "Tất cả" },
  { id: "elite", label: "CA 150+" },
  { id: "upside", label: "Còn tiềm năng" },
  { id: "wonderkid", label: "PA 170+" },
];

const STAFF_SORT_OPTIONS: Array<{ id: StaffSortKey; label: string }> = [
  { id: "ca", label: "CA" },
  { id: "pa", label: "PA" },
  { id: "reputation", label: "Danh tiếng" },
  { id: "name", label: "Tên" },
];

function isPlayerGoalkeeper(p: SquadPlayer): boolean {
  if (typeof p.isGoalkeeper === "boolean") return p.isGoalkeeper;
  const norm = normalizeSearch(p.position || "");
  if (!norm) return false;
  return /\b(gk|tm|goalkeeper|thu mon)\b/i.test(norm);
}

function isPlayerInjured(p: SquadPlayer): boolean {
  return Boolean(p.isInjured || (p.injuryText && p.injuryText.trim().length > 0));
}

function getPositionLine(position?: string, isGk?: boolean): PositionLine {
  if (isGk) return "gk";
  const norm = normalizeSearch(position || "");
  if (!norm) return "unknown";
  const primary = norm.split(/[,/]/)[0]?.trim() || norm;

  if (/^(gk|tm|goalkeeper|thu mon)\b/.test(primary)) return "gk";
  if (/^(d|dc|dl|dr|wb|wbl|wbr|sw|def|defender|hau ve|trung ve)\b/.test(primary)) {
    return "def";
  }
  if (/^(dm|m|mc|ml|mr|am|amc|aml|amr|mid|midfielder|tien ve)\b/.test(primary)) {
    return "mid";
  }
  if (/^(st|sc|cf|fc|fw|s|f|striker|forward|tien dao)\b/.test(primary)) {
    return "att";
  }
  if (/\b(gk|tm|goalkeeper|thu mon)\b/.test(norm)) return "gk";
  if (/\b(st|striker|forward|tien dao)\b/.test(norm)) return "att";
  if (/\b(dm|am|mid|tien ve)\b/.test(norm)) return "mid";
  if (/\b(wb|def|hau ve|trung ve)\b/.test(norm)) return "def";
  return "unknown";
}

function getPositionBadgeClass(line: PositionLine, dark: boolean): string {
  switch (line) {
    case "gk":
      return dark
        ? "bg-amber-400/16 text-amber-300"
        : "bg-amber-500/15 text-amber-700";
    case "def":
      return dark
        ? "bg-sky-400/16 text-sky-300"
        : "bg-sky-500/15 text-sky-700";
    case "mid":
      return dark
        ? "bg-emerald-400/16 text-emerald-300"
        : "bg-emerald-500/15 text-emerald-700";
    case "att":
      return dark
        ? "bg-rose-400/16 text-rose-300"
        : "bg-rose-500/15 text-rose-700";
    default:
      return "surface-elevated ink-secondary";
  }
}

function getFitnessBarColor(pct: number, dark: boolean): string {
  if (pct >= 85) return dark ? "bg-emerald-400" : "bg-emerald-500";
  if (pct >= 65) return dark ? "bg-amber-400" : "bg-amber-500";
  return dark ? "bg-rose-400" : "bg-rose-500";
}

function getSharpnessStrokeColor(pct: number, dark: boolean): string {
  if (pct >= 80) return dark ? "#22d36b" : "#16a34a";
  if (pct >= 55) return dark ? "#38bdf8" : "#0284c7";
  if (pct >= 35) return dark ? "#f4b731" : "#d97706";
  return dark ? "#fb7185" : "#e11d48";
}

function getSharpnessBarClass(pct: number, dark: boolean): string {
  if (pct >= 80) return dark ? "bg-emerald-400" : "bg-emerald-500";
  if (pct >= 55) return dark ? "bg-sky-400" : "bg-sky-500";
  if (pct >= 35) return dark ? "bg-amber-400" : "bg-amber-500";
  return dark ? "bg-rose-400" : "bg-rose-500";
}

function getFatigueLabel(fatigue: number): { label: string; cls: (dark: boolean) => string } {
  if (fatigue <= 150) {
    return {
      label: "Tươi mới",
      cls: (d) => (d ? "text-emerald-400" : "text-emerald-600"),
    };
  }
  if (fatigue >= 500) {
    return {
      label: "Quá tải",
      cls: (d) => (d ? "text-rose-400" : "text-rose-600"),
    };
  }
  if (fatigue >= 300) {
    return {
      label: "Hơi mệt",
      cls: (d) => (d ? "text-amber-400" : "text-amber-600"),
    };
  }
  return {
    label: "Bình thường",
    cls: () => "ink-secondary",
  };
}

function buildSquadInjuryTooltip(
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

interface FitnessCompactCellProps {
  playerName: string;
  condPct: number | null;
  sharpPct: number | null;
  fatigue?: number;
  injured?: boolean;
  injuryText?: string;
  matchedInjury?: RamInjuryEntry | null;
  dark: boolean;
}

const FitnessCompactCell: React.FC<FitnessCompactCellProps> = ({
  playerName,
  condPct,
  sharpPct,
  fatigue,
  injured,
  injuryText,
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
    const tipW = 224;
    const centeredLeft = rect.left + rect.width / 2 - tipW / 2;
    const left = Math.max(12, Math.min(vw - tipW - 12, centeredLeft));
    const accent = el.closest("[data-accent]")?.getAttribute("data-accent") || undefined;
    if (rect.top > 160) {
      setTipPos({ left, bottom: vh - rect.top + 8, accent });
    } else {
      setTipPos({ left, top: rect.bottom + 8, accent });
    }
  }, []);

  const hideTip = useCallback(() => setTipPos(null), []);

  useEffect(() => {
    if (!tipPos) return;
    const onScrollOrResize = () => setTipPos(null);
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [tipPos]);

  const radius = 8;
  const circumference = 2 * Math.PI * radius;
  const sharpRatio = sharpPct !== null ? Math.max(0, Math.min(100, sharpPct)) / 100 : 0;
  const dashOffset = circumference * (1 - sharpRatio);
  const trackStroke = dark ? "rgba(255,255,255,0.11)" : "rgba(15,23,42,0.12)";
  const sharpStroke =
    sharpPct !== null ? getSharpnessStrokeColor(sharpPct, dark) : trackStroke;
  const hasFatigue = typeof fatigue === "number" && Number.isFinite(fatigue);
  const fatigueMeta = hasFatigue ? getFatigueLabel(fatigue) : null;
  const matchedSeverity = matchedInjury ? classifyInjurySeverity(matchedInjury) : null;
  const matchedDaysRange = matchedInjury ? formatInjuryDaysRange(matchedInjury) : null;
  const injuryBadgeCls = matchedSeverity
    ? dark
      ? matchedSeverity.darkClass
      : matchedSeverity.lightClass
    : dark
    ? "bg-rose-500/18 text-rose-300"
    : "bg-rose-500/14 text-rose-700";

  return (
    <>
      <div
        ref={triggerRef}
        onMouseEnter={showTip}
        onMouseLeave={hideTip}
        className="inline-flex items-center gap-2 py-0.5 cursor-default select-none"
        aria-label={`Thể lực ${condPct !== null ? `${condPct}%` : "không có"}, Độ bén ${
          sharpPct !== null ? `${sharpPct}%` : "không có"
        }`}
      >
        {/* Condition Progress Bar */}
        <div
          className={`w-14 h-[6px] rounded-full surface-well overflow-hidden shrink-0 ${
            condPct === null ? "opacity-45" : ""
          }`}
        >
          {condPct !== null && condPct > 0 && (
            <div
              className={`h-full rounded-full transition-all ${getFitnessBarColor(
                condPct,
                dark
              )}`}
              style={{ width: `${Math.max(4, Math.min(100, condPct))}%` }}
            />
          )}
        </div>

        {/* Match Sharpness Circular Progress Ring */}
        <svg
          width="22"
          height="22"
          viewBox="0 0 22 22"
          className="shrink-0"
          aria-hidden="true"
        >
          <circle
            cx="11"
            cy="11"
            r={radius}
            fill="none"
            stroke={trackStroke}
            strokeWidth="2.6"
          />
          {sharpPct !== null && sharpPct > 0 && (
            <circle
              cx="11"
              cy="11"
              r={radius}
              fill="none"
              stroke={sharpStroke}
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              transform="rotate(-90 11 11)"
            />
          )}
        </svg>
      </div>

      {tipPos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            data-accent={tipPos.accent}
            className={`${
              dark ? "dark" : ""
            } fixed z-[140] w-[224px] surface-elevated rounded-xl px-3 py-2.5 shadow-[var(--shadow-float)] pointer-events-none space-y-2 animate-enter`}
            style={{
              left: tipPos.left,
              top: tipPos.top,
              bottom: tipPos.bottom,
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-bold ink-primary truncate">
                {playerName}
              </span>
              {injured && (
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[9.5px] font-bold shrink-0 ${injuryBadgeCls}`}
                >
                  {matchedSeverity ? `CT · ${matchedSeverity.label}` : "Chấn thương"}
                </span>
              )}
            </div>

            {/* Condition Detail */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] tabular-nums">
                <span className="ink-secondary font-medium">Thể lực (Condition)</span>
                <span className="font-mono-code font-bold ink-primary">
                  {condPct !== null ? `${condPct}%` : "Không khả dụng"}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full surface-well overflow-hidden">
                {condPct !== null && condPct > 0 && (
                  <div
                    className={`h-full rounded-full ${getFitnessBarColor(condPct, dark)}`}
                    style={{ width: `${Math.max(4, Math.min(100, condPct))}%` }}
                  />
                )}
              </div>
            </div>

            {/* Sharpness Detail */}
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] tabular-nums">
                <span className="ink-secondary font-medium">Độ bén (Sharpness)</span>
                <span className="font-mono-code font-bold ink-primary">
                  {sharpPct !== null ? `${sharpPct}%` : "Không khả dụng"}
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full surface-well overflow-hidden">
                {sharpPct !== null && sharpPct > 0 && (
                  <div
                    className={`h-full rounded-full ${getSharpnessBarClass(sharpPct, dark)}`}
                    style={{ width: `${Math.max(4, Math.min(100, sharpPct))}%` }}
                  />
                )}
              </div>
            </div>

            {/* Fatigue Detail (when present) */}
            {hasFatigue && fatigueMeta && (
              <div className="flex items-center justify-between text-[11px] pt-0.5 tabular-nums">
                <span className="ink-secondary font-medium">Mệt mỏi (Fatigue)</span>
                <span className={`font-mono-code font-bold ${fatigueMeta.cls(dark)}`}>
                  {fatigue} · {fatigueMeta.label}
                </span>
              </div>
            )}

            {injured && (injuryText?.trim() || matchedInjury) && (
              <div
                className={`rounded-lg px-2 py-1.5 text-[10.5px] font-medium leading-snug space-y-1 ${injuryBadgeCls}`}
              >
                <div>{matchedInjury?.name || injuryText?.trim()}</div>
                {(matchedDaysRange && matchedDaysRange !== "—") ||
                matchedInjury?.isRecurring ||
                matchedInjury?.contagious ? (
                  <div className="flex flex-wrap items-center gap-1 text-[9.5px] font-bold opacity-90">
                    {matchedDaysRange && matchedDaysRange !== "—" && (
                      <span>Nghỉ: {matchedDaysRange}</span>
                    )}
                    {matchedInjury?.isRecurring && <span>· Dễ tái phát</span>}
                    {matchedInjury?.contagious && <span>· Lây nhiễm</span>}
                  </div>
                ) : null}
              </div>
            )}
          </div>,
          document.body
        )}
    </>
  );
};

function getMoraleToneClass(moraleText?: string, morale?: number, dark?: boolean): string {
  const norm = normalizeSearch(moraleText || "");
  if (
    (typeof morale === "number" && morale >= 16) ||
    /\b(superb|very good|tuyet voi|rat tot|thuc su tot|phan chan|thang hoa)\b/.test(norm)
  ) {
    return dark
      ? "bg-emerald-400/14 text-emerald-300"
      : "bg-emerald-500/14 text-emerald-700";
  }
  if (
    (typeof morale === "number" && morale >= 11) ||
    /\b(good|fairly good|tot|kha tot|tuong doi tot|on dinh)\b/.test(norm)
  ) {
    return dark
      ? "bg-sky-400/14 text-sky-300"
      : "bg-sky-500/14 text-sky-700";
  }
  if (
    (typeof morale === "number" && morale > 0 && morale <= 6) ||
    /\b(abysmal|very poor|poor|kem|hoi kem|kha kem|te|rat te|suy sup|that vong)\b/.test(norm)
  ) {
    return dark
      ? "bg-rose-400/14 text-rose-300"
      : "bg-rose-500/14 text-rose-700";
  }
  return "surface-well ink-secondary";
}

function formatContractDate(raw?: string): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  return isValidIsoDate(trimmed) ? formatIsoDateDisplay(trimmed) : trimmed;
}

function getMoraleSortScore(p: SquadPlayer): number | null {
  if (typeof p.morale === "number" && Number.isFinite(p.morale) && p.morale > 0) {
    return p.morale;
  }
  const norm = normalizeSearch(p.moraleText || "");
  if (!norm) return null;
  if (/\b(superb|tuyet voi|thang hoa)\b/.test(norm)) return 20;
  if (/\b(very good|rat tot|thuc su tot|phan chan)\b/.test(norm)) return 17;
  if (/\b(tuong doi tot)\b/.test(norm)) return 14;
  if (/\b(fairly good|kha tot)\b/.test(norm)) return 13;
  if (/\b(good|tot)\b/.test(norm)) return 15;
  if (/\b(kha on)\b/.test(norm)) return 11;
  if (/\b(okay|ok|binh thuong|on dinh|on)\b/.test(norm)) return 10;
  if (/\b(tam duoc)\b/.test(norm)) return 9;
  if (/\b(fairly poor|hoi kem)\b/.test(norm)) return 7;
  if (/\b(kha kem)\b/.test(norm)) return 5;
  if (/\b(very poor|rat te)\b/.test(norm)) return 4;
  if (/\b(poor|kem|te)\b/.test(norm)) return 6;
  if (/\b(abysmal|suy sup|that vong)\b/.test(norm)) return 2;
  return 9;
}

function getPlayerStatusRank(p: SquadPlayer): number {
  let rank = 0;
  if (isPlayerInjured(p)) rank += 100;
  if (typeof p.suspensions === "number" && p.suspensions > 0) rank += 40;
  if (p.isLoanIn) rank += 10;
  return rank;
}

function getStaffDdmStats(
  m: StaffMember
): { det: number; disc: number; mot: number; avg: number } | null {
  const c = m.coaching;
  if (!c) return null;
  const det = clampCoachStat(c.determination);
  const disc = clampCoachStat(c.discipline);
  const mot = clampCoachStat(c.motivating);
  if (det === 0 && disc === 0 && mot === 0) return null;
  return { det, disc, mot, avg: (det + disc + mot) / 3 };
}

function getStaffCoachingAttrValue(m: StaffMember, col: StaffColId): number | null {
  const c = m.coaching;
  if (!c) return null;
  let raw: number | undefined;
  switch (col) {
    case "attacking":
      raw = c.attacking;
      break;
    case "defending":
      raw = c.defending;
      break;
    case "tactical":
      raw = c.tactical;
      break;
    case "technical":
      raw = c.technical;
      break;
    case "fitness":
      raw = c.fitness;
      break;
    case "goalkeeping":
      raw = c.goalkeeping;
      break;
    case "youngsters":
      raw = c.workingWithYoungsters;
      break;
    case "peopleMgmt":
      raw = c.peopleManagement;
      break;
    default:
      return null;
  }
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
  return clampCoachStat(raw);
}

function renderStaffCoachingStatCell(
  val: number | null,
  label: string,
  dark: boolean
): React.ReactNode {
  if (val === null) {
    return <span className="text-[11.5px] ink-muted tabular-nums">—</span>;
  }
  if (val >= 18) {
    return (
      <span
        title={`${label}: ${val}/20`}
        className={`inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded-[5px] text-[11px] font-bold tabular-nums leading-none ${
          dark
            ? "bg-emerald-400/18 text-emerald-300"
            : "bg-emerald-500/15 text-emerald-700"
        }`}
      >
        {val}
      </span>
    );
  }
  if (val >= 15) {
    return (
      <span
        title={`${label}: ${val}/20`}
        className={`inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded-[5px] text-[11px] font-bold tabular-nums leading-none ${
          dark
            ? "bg-sky-400/16 text-sky-300"
            : "bg-sky-500/14 text-sky-700"
        }`}
      >
        {val}
      </span>
    );
  }
  return (
    <span
      title={`${label}: ${val}/20`}
      className={`text-[12px] font-semibold tabular-nums ${
        val >= 11 ? "ink-primary" : "ink-muted"
      }`}
    >
      {val}
    </span>
  );
}

const COACHING_GROUP_LABELS: Readonly<Record<string, string>> = {
  goalkeeping: "Thủ môn",
  fitness: "Thể lực",
  defending: "Phòng ngự",
  possession: "Kiểm soát",
  attacking: "Tấn công",
  set_pieces: "Cố định",
};

const COACHING_ATTR_META: Readonly<
  Record<keyof StaffCoachingAttrs, { code: string; label: string }>
> = {
  attacking: { code: "TC", label: "Tấn công" },
  defending: { code: "PN", label: "Phòng ngự" },
  fitness: { code: "TL", label: "Thể lực" },
  goalkeeping: { code: "TM", label: "Thủ môn" },
  gkShotStopping: { code: "TM", label: "Thủ môn — Chặn sút" },
  gkHandling: { code: "TM", label: "Thủ môn — Xử lý bóng" },
  tactical: { code: "ChTh", label: "Chiến thuật" },
  technical: { code: "KTh", label: "Kỹ thuật" },
  possession: { code: "KS", label: "Kiểm soát" },
  setPieces: { code: "CĐ", label: "Tình huống cố định" },
  determination: { code: "QT", label: "Quyết tâm (DDM)" },
  discipline: { code: "KL", label: "Kỷ luật (DDM)" },
  motivating: { code: "ĐV", label: "Động viên (DDM)" },
  peopleManagement: { code: "QL", label: "Quản lý nhân sự" },
  workingWithYoungsters: { code: "ĐT", label: "Đào tạo trẻ" },
};

function getCoachingGroupPillClass(accent: string, dark: boolean): string {
  switch (accent) {
    case "amber":
      return dark
        ? "bg-amber-400/16 text-amber-300"
        : "bg-amber-500/15 text-amber-700";
    case "emerald":
      return dark
        ? "bg-emerald-400/16 text-emerald-300"
        : "bg-emerald-500/15 text-emerald-700";
    case "sky":
      return dark
        ? "bg-sky-400/16 text-sky-300"
        : "bg-sky-500/15 text-sky-700";
    case "violet":
      return dark
        ? "bg-violet-400/16 text-violet-300"
        : "bg-violet-500/15 text-violet-700";
    case "rose":
      return dark
        ? "bg-rose-400/16 text-rose-300"
        : "bg-rose-500/15 text-rose-700";
    case "cyan":
      return dark
        ? "bg-cyan-400/16 text-cyan-300"
        : "bg-cyan-500/15 text-cyan-700";
    default:
      return "surface-elevated ink-secondary";
  }
}

function clampCoachStat(val?: number): number {
  if (typeof val !== "number" || !Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(20, Math.round(val)));
}

function getSlotAttrPills(
  slot: CoachingSlotResult
): Array<{ code: string; label: string; value: number; isCore: boolean }> {
  const c = slot.bestCoach?.coaching;
  if (!c) return [];

  const pills: Array<{ code: string; label: string; value: number; isCore: boolean }> =
    [];
  const { category } = slot;

  if (category.formulaKind === "goalkeeping") {
    const spec =
      category.id === "gk_shot"
        ? clampCoachStat(c.gkShotStopping)
        : clampCoachStat(c.gkHandling);
    const val = spec > 0 ? spec : clampCoachStat(c.goalkeeping);
    const meta = COACHING_ATTR_META[category.primaryKey];
    pills.push({ code: meta.code, label: meta.label, value: val, isCore: true });
  } else {
    const pMeta = COACHING_ATTR_META[category.primaryKey];
    pills.push({
      code: pMeta.code,
      label: pMeta.label,
      value: clampCoachStat(c[category.primaryKey]),
      isCore: true,
    });
    if (category.secondaryKey) {
      const sMeta = COACHING_ATTR_META[category.secondaryKey];
      pills.push({
        code: sMeta.code,
        label: sMeta.label,
        value: clampCoachStat(c[category.secondaryKey]),
        isCore: true,
      });
    }
  }

  pills.push(
    {
      code: COACHING_ATTR_META.determination.code,
      label: COACHING_ATTR_META.determination.label,
      value: clampCoachStat(c.determination),
      isCore: false,
    },
    {
      code: COACHING_ATTR_META.discipline.code,
      label: COACHING_ATTR_META.discipline.label,
      value: clampCoachStat(c.discipline),
      isCore: false,
    },
    {
      code: COACHING_ATTR_META.motivating.code,
      label: COACHING_ATTR_META.motivating.label,
      value: clampCoachStat(c.motivating),
      isCore: false,
    }
  );

  return pills;
}

function getCoachingAttrPillClass(
  value: number,
  isCore: boolean,
  dark: boolean
): string {
  if (value >= 18) {
    return dark
      ? "bg-emerald-400/18 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (value >= 15) {
    return dark
      ? "bg-sky-400/16 text-sky-300"
      : "bg-sky-500/14 text-sky-700";
  }
  if (value >= 11) {
    return isCore
      ? dark
        ? "bg-amber-400/14 text-amber-300"
        : "bg-amber-500/14 text-amber-700"
      : "surface-well ink-secondary";
  }
  return dark
    ? "bg-rose-400/16 text-rose-300"
    : "bg-rose-500/14 text-rose-700";
}

function getSlotCardTintStyle(slot: CoachingSlotResult, dark: boolean): React.CSSProperties {
  if (slot.bestStars >= 5) {
    return {
      backgroundImage: dark
        ? "radial-gradient(340px 140px at 100% 0%, rgba(16, 185, 129, 0.14), transparent 72%)"
        : "radial-gradient(340px 140px at 100% 0%, rgba(16, 185, 129, 0.09), transparent 72%)",
    };
  }
  if (slot.needsUpgrade) {
    return {
      backgroundImage: dark
        ? "radial-gradient(340px 140px at 100% 0%, rgba(244, 63, 94, 0.13), transparent 72%)"
        : "radial-gradient(340px 140px at 100% 0%, rgba(244, 63, 94, 0.08), transparent 72%)",
    };
  }
  return {
    backgroundImage: dark
      ? "radial-gradient(340px 140px at 100% 0%, rgba(245, 158, 11, 0.12), transparent 72%)"
      : "radial-gradient(340px 140px at 100% 0%, rgba(245, 158, 11, 0.08), transparent 72%)",
  };
}

function getSlotBarColorClass(slot: CoachingSlotResult, dark: boolean): string {
  if (slot.bestStars >= 5) return dark ? "bg-emerald-400" : "bg-emerald-500";
  if (slot.needsUpgrade) return dark ? "bg-rose-400" : "bg-rose-500";
  return dark ? "bg-amber-400" : "bg-amber-500";
}

function getSlotStarBadgeClass(slot: CoachingSlotResult, dark: boolean): string {
  if (slot.bestStars >= 5) {
    return dark
      ? "bg-emerald-400/18 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (slot.needsUpgrade) {
    return dark
      ? "bg-rose-400/18 text-rose-300"
      : "bg-rose-500/15 text-rose-700";
  }
  return dark
    ? "bg-amber-400/18 text-amber-300"
    : "bg-amber-500/16 text-amber-700";
}

export const SquadView: React.FC<SquadViewProps> = ({
  squad,
  loading,
  connected,
  saveGuid,
  presets = [],
  customWeightProfile,
  onOpenRoleWeightEditor,
  onOpenClub,
  search,
  onSearchChange,
  tier,
  onTierChange,
  massProgress,
  onRefresh,
  onOpenPlayer,
  onRunQuickAction,
  onComparePlayers,
  onMassEdit,
  onMassEditStaff,
  dark,
  currencySymbol = "£",
  wagePeriod,
  heightUnit,
  injuryCatalog,
  onOpenInjuryDictionary,
  devSnapshots,
  gameDate,
  autoSnapshotEnabled,
  onToggleAutoSnapshot,
  onCaptureSquadSnapshotNow,
  capturingSquadSnapshot,
  teams,
  activeTeamScope,
  onChangeTeamScope,
  loanedOutCount,
  youthCandidatesCount,
  staff,
  staffLoading = false,
  onOpenStaff,
  onOptimizeCoach,
  onOptimizeAllWeakCoaches,
  initialStaffMode,
  onStaffViewModeChange,
  onAddPlayersToBasket,
  onOpenBulkEditPlayers,
}) => {
  const playerSort = usePersistedMultiSort<SortKey>({
    storageKey: "fm27.sort.squad.players.v1",
    validKeys: PLAYER_SORT_KEYS,
    defaultRules: PLAYER_DEFAULT_SORT_RULES,
    defaultAscKeys: PLAYER_DEFAULT_ASC_KEYS,
  });
  const [quickRoleFilter, setQuickRoleFilter] = useState<QuickRoleFilter>("none");
  const [languageFilter, setLanguageFilter] = useState<string>("");
  const [personLanguagesMap, setPersonLanguagesMap] = useState<
    Record<string, SpokenLanguageItem[]>
  >({});
  const [languagesCatalog, setLanguagesCatalog] = useState<RamLanguageEntry[]>([]);
  const [bulkLanguageModal, setBulkLanguageModal] = useState<{
    open: boolean;
    defaultScope: "selected" | "all";
  }>({ open: false, defaultScope: "selected" });
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(() => new Set());
  const [runningActions, setRunningActions] = useState<Record<string, boolean>>({});
  const [runningMass, setRunningMass] = useState(false);
  const [teamMenuOpen, setTeamMenuOpen] = useState(false);
  const [activePlayerDockMenu, setActivePlayerDockMenu] = useState<PlayerDockMenu>(null);
  const [playerDockPopoverPos, setPlayerDockPopoverPos] = useState<DockPopoverPos | null>(null);
  const [portalAccent, setPortalAccent] = useState<string | undefined>(undefined);

  // Persisted column customization for Players & Staff tables
  const playerCols = usePersistedColumns<PlayerColId>(
    "fm27.cols.squad.players.v3",
    PLAYER_COLUMNS
  );
  const staffCols = usePersistedColumns<StaffColId>(
    "fm27.cols.squad.staff",
    STAFF_COLUMNS
  );
  const showPlayerCol = (id: PlayerColId) => playerCols.visibleSet.has(id);
  const showStaffCol = (id: StaffColId) => staffCols.visibleSet.has(id);

  // Staff directory & Coaching 5★ Optimizer state
  const [staffViewMode, setStaffViewMode] = useState<"list" | "optimizer">(
    initialStaffMode ?? "list"
  );
  const [optimizingSlotId, setOptimizingSlotId] = useState<string | null>(null);
  const [optimizingAll, setOptimizingAll] = useState(false);
  const [staffSearch, setStaffSearch] = useState("");
  const [staffRoleFilter, setStaffRoleFilter] = useState<StaffRoleFilter>("all");
  const staffSort = usePersistedMultiSort<StaffSortKey>({
    storageKey: "fm27.sort.squad.staff.v1",
    validKeys: STAFF_SORT_KEYS,
    defaultRules: STAFF_DEFAULT_SORT_RULES,
    defaultAscKeys: STAFF_DEFAULT_ASC_KEYS,
  });
  const [selectedStaffKeys, setSelectedStaffKeys] = useState<Set<string>>(() => new Set());
  const [activeStaffDockMenu, setActiveStaffDockMenu] = useState<StaffDockMenu>(null);
  const [staffDockPopoverPos, setStaffDockPopoverPos] = useState<DockPopoverPos | null>(null);
  const [staffPortalAccent, setStaffPortalAccent] = useState<string | undefined>(undefined);

  const teamMenuRef = useRef<HTMLDivElement | null>(null);
  const playerBoostTriggerRef = useRef<HTMLButtonElement | null>(null);
  const playerRecoveryTriggerRef = useRef<HTMLButtonElement | null>(null);
  const presetTriggerRef = useRef<HTMLButtonElement | null>(null);
  const playerDockDropdownRef = useRef<HTMLDivElement | null>(null);
  const staffBoostTriggerRef = useRef<HTMLButtonElement | null>(null);
  const staffPresetTriggerRef = useRef<HTMLButtonElement | null>(null);
  const staffDockDropdownRef = useRef<HTMLDivElement | null>(null);
  const runningMassRef = useRef(false);
  const runningActionsRef = useRef<Record<string, boolean>>({});
  const squadRef = useRef(squad);
  squadRef.current = squad;
  const personLangFetchSeqRef = useRef(0);

  const activeWagePeriod: WagePeriod = wagePeriod ?? "weekly";
  const activeHeightUnit: HeightUnit = heightUnit ?? "cm";
  const wagePeriodSuffix = getWagePeriodSuffix(activeWagePeriod);
  const wagePeriodLabel = getWagePeriodLabel(activeWagePeriod);
  const injuryCatalogList = useMemo(() => injuryCatalog ?? [], [injuryCatalog]);

  const playerColumnDefs = useMemo<readonly TableColumnDef<PlayerColId>[]>(
    () =>
      PLAYER_COLUMNS.map((c) => {
        if (c.id === "wageContract") {
          return { ...c, label: `Lương (${wagePeriodLabel}) / HĐ` };
        }
        if (c.id === "wage") {
          return { ...c, label: `Lương (${wagePeriodLabel})` };
        }
        return c;
      }),
    [wagePeriodLabel]
  );

  const staffColumnDefs = useMemo<readonly TableColumnDef<StaffColId>[]>(
    () =>
      STAFF_COLUMNS.map((c) =>
        c.id === "wage" ? { ...c, label: `Lương (${wagePeriodLabel})` } : c
      ),
    [wagePeriodLabel]
  );

  const playerSortLabels = useMemo<Record<SortKey, string>>(
    () => ({
      ...PLAYER_SORT_LABELS,
      wageContract: `Lương ${wagePeriodSuffix} · HĐ`,
      wage: `Lương (${wagePeriodLabel})`,
    }),
    [wagePeriodLabel, wagePeriodSuffix]
  );

  const staffSortLabels = useMemo<Record<StaffSortKey, string>>(
    () => ({
      ...STAFF_SORT_LABELS,
      wage: `Lương (${wagePeriodLabel})`,
    }),
    [wagePeriodLabel]
  );

  const [viewMode, setViewMode] = useState<"scope" | "growth" | "loan_army">("scope");
  const isGrowthMode = viewMode === "growth";
  const isLoanArmyMode = viewMode === "loan_army";
  const isSpecialMode = isGrowthMode || isLoanArmyMode;
  const skipNextScopeGrowthResetRef = useRef(false);

  // Loan Army Hub state (reuses `squad` when scope === "loaned", otherwise fetches once per save)
  const [fetchedLoanees, setFetchedLoanees] = useState<SquadPlayer[]>([]);
  const [loadingLoanees, setLoadingLoanees] = useState(false);
  const [loaneeFetchError, setLoaneeFetchError] = useState<string | null>(null);
  const loaneeLoadedSaveKeyRef = useRef<string | null>(null);
  const loaneeFetchSeqRef = useRef(0);

  // FM-Arena Meta Score cache per player for fast sorting & rendering
  const playerMetaScoreMap = useMemo(() => {
    const map = new Map<string, MetaScoreResult>();
    for (const p of squad) {
      map.set(
        p.refKey,
        computePlayerMetaScore(
          {
            ca: p.ca,
            pa: p.pa,
            age: p.age,
            position: p.position,
            isGoalkeeper: p.isGoalkeeper,
          },
          customWeightProfile
        )
      );
    }
    return map;
  }, [squad, customWeightProfile]);

  const growthTrackedCount = useMemo(() => {
    if (!devSnapshots || devSnapshots.length === 0 || squad.length === 0) return 0;
    const targetGuid = normalizeSaveGuid(saveGuid);
    const squadUidSet = new Set(squad.filter((p) => p.uid > 0).map((p) => p.uid));
    const squadRefSet = new Set(squad.filter((p) => Boolean(p.refKey)).map((p) => p.refKey));
    const matchedPlayers = new Set<string>();
    for (const snap of devSnapshots) {
      if (targetGuid > 0 && snap.saveGuid !== targetGuid) continue;
      if (snap.uid > 0 && squadUidSet.has(snap.uid)) {
        matchedPlayers.add(`u:${snap.uid}`);
      } else if (snap.refKey && squadRefSet.has(snap.refKey)) {
        matchedPlayers.add(`r:${snap.refKey}`);
      }
    }
    return matchedPlayers.size;
  }, [devSnapshots, squad, saveGuid]);

  const currentScope: TeamScopeState = activeTeamScope ?? { scope: "first", teamIndex: 0 };
  const isStaffScope = currentScope.scope === "staff";
  const staffSelectable = Boolean(onMassEditStaff);
  const scopeSignature = `${currentScope.scope}:${currentScope.teamIndex ?? 0}`;
  const massBusy = Boolean(massProgress?.active || runningMass);
  const massDisabled = !connected || massBusy;
  const massPct =
    massProgress && massProgress.total > 0
      ? Math.min(100, Math.round((massProgress.current / massProgress.total) * 100))
      : 0;

  const extraTeams = useMemo(
    () => (teams ?? []).filter((t) => t.index >= 1),
    [teams]
  );

  const firstTeamCount = useMemo(() => {
    const t0 = teams?.find((t) => t.index === 0);
    if (t0 && typeof t0.playerCount === "number") return t0.playerCount;
    if (currentScope.scope === "first" && (currentScope.teamIndex ?? 0) === 0) {
      return squad.length;
    }
    return undefined;
  }, [teams, currentScope.scope, currentScope.teamIndex, squad.length]);

  const activeScopeSubtitle = useMemo(() => {
    if (currentScope.scope === "loaned") return "Cầu thủ đang cho mượn";
    if (currentScope.scope === "youth") return "Ứng viên học viện trẻ";
    if (currentScope.scope === "first" && (currentScope.teamIndex ?? 0) >= 1) {
      const matched = teams?.find((t) => t.index === currentScope.teamIndex);
      return matched?.name || `Đội #${currentScope.teamIndex}`;
    }
    return "Đội một hiện tại";
  }, [currentScope.scope, currentScope.teamIndex, teams]);

  // Clear selections and transient filters when active save changes
  useEffect(() => {
    setSelectedKeys(new Set());
    setSelectedStaffKeys(new Set());
    setActivePlayerDockMenu(null);
    setActiveStaffDockMenu(null);
    setTeamMenuOpen(false);
    setQuickRoleFilter("none");
    setLanguageFilter("");
    setPersonLanguagesMap({});
    setLanguagesCatalog([]);
    setBulkLanguageModal({ open: false, defaultScope: "selected" });
    setStaffSearch("");
    setStaffRoleFilter("all");
    setFetchedLoanees([]);
    setLoaneeFetchError(null);
    loaneeLoadedSaveKeyRef.current = null;
  }, [saveGuid]);

  // Keep Loan Army cache warm when user visits the "Cho mượn" scope directly
  useEffect(() => {
    if (currentScope.scope === "loaned" && !loading) {
      setFetchedLoanees(squad);
      setLoaneeFetchError(null);
      loaneeLoadedSaveKeyRef.current = String(saveGuid ?? "");
    }
  }, [currentScope.scope, loading, squad, saveGuid]);

  const fetchLoanArmyList = useCallback(
    async (force = false) => {
      if (!connected) return;
      const saveKey = String(saveGuid ?? "");
      if (!force && loaneeLoadedSaveKeyRef.current === saveKey) return;
      const seq = ++loaneeFetchSeqRef.current;
      setLoadingLoanees(true);
      setLoaneeFetchError(null);
      try {
        const players = await bridgeApi.getSquad({ scope: "loaned" });
        if (loaneeFetchSeqRef.current !== seq) return;
        setFetchedLoanees(players);
        loaneeLoadedSaveKeyRef.current = saveKey;
      } catch (err) {
        if (loaneeFetchSeqRef.current !== seq) return;
        setLoaneeFetchError(
          err instanceof Error
            ? err.message
            : "Không thể tải danh sách cầu thủ đang cho mượn."
        );
      } finally {
        if (loaneeFetchSeqRef.current === seq) {
          setLoadingLoanees(false);
        }
      }
    },
    [connected, saveGuid]
  );

  useEffect(() => {
    if (!isLoanArmyMode || !connected) return;
    if (currentScope.scope === "loaned") return;
    void fetchLoanArmyList(false);
  }, [isLoanArmyMode, connected, currentScope.scope, fetchLoanArmyList]);

  const loaneeList = currentScope.scope === "loaned" ? squad : fetchedLoanees;
  const loanArmyBadgeCount =
    loaneeList.length > 0
      ? loaneeList.length
      : typeof loanedOutCount === "number"
      ? loanedOutCount
      : 0;

  const handleRefreshLoanArmy = useCallback(() => {
    if (currentScope.scope === "loaned") {
      onRefresh();
    } else {
      void fetchLoanArmyList(true);
    }
  }, [currentScope.scope, onRefresh, fetchLoanArmyList]);

  // Reset selection and menus when switching team/staff scope
  useEffect(() => {
    setSelectedKeys(new Set());
    setSelectedStaffKeys(new Set());
    setActivePlayerDockMenu(null);
    setActiveStaffDockMenu(null);
    setTeamMenuOpen(false);
    setQuickRoleFilter("none");
    setLanguageFilter("");
    setBulkLanguageModal({ open: false, defaultScope: "selected" });
    if (skipNextScopeGrowthResetRef.current) {
      skipNextScopeGrowthResetRef.current = false;
    } else {
      setViewMode("scope");
    }
  }, [scopeSignature]);

  // Fetch RAM languages catalog safely when connected or save changes
  useEffect(() => {
    if (!connected) return;
    let cancelled = false;
    bridgeApi
      .getRamLanguages()
      .then((res) => {
        if (cancelled) return;
        if (res.ok && Array.isArray(res.languages) && res.languages.length > 0) {
          setLanguagesCatalog(res.languages);
        }
      })
      .catch(() => {
        // Silently degrade if Bridge doesn't support RAM languages yet
      });
    return () => {
      cancelled = true;
    };
  }, [connected, saveGuid]);

  const squadRefKeysSignature = useMemo(
    () => squad.map((p) => p.refKey).filter(Boolean).join(","),
    [squad]
  );

  const refreshSquadLanguages = useCallback(
    async (isCancelled?: () => boolean) => {
      const seq = ++personLangFetchSeqRef.current;
      const currentSquad = squadRef.current;
      if (!connected || isStaffScope || currentSquad.length === 0) {
        if (currentSquad.length === 0) {
          setPersonLanguagesMap({});
        }
        return;
      }

      const refKeys = Array.from(
        new Set(currentSquad.map((p) => p.refKey).filter(Boolean))
      );
      if (refKeys.length === 0) {
        setPersonLanguagesMap({});
        return;
      }

      const refKeySet = new Set(refKeys);
      const uidToRefKey = new Map<number, string>();
      for (const p of currentSquad) {
        if (p.uid > 0 && p.refKey) {
          uidToRefKey.set(p.uid, p.refKey);
        }
      }

      try {
        const res = await bridgeApi.getRamPersonLanguages({ refKeys });
        if (isCancelled?.() || personLangFetchSeqRef.current !== seq) return;
        if (res.ok && Array.isArray(res.items)) {
          const nextMap: Record<string, SpokenLanguageItem[]> = {};
          for (const item of res.items) {
            if (!item) continue;
            const key =
              item.refKey && refKeySet.has(item.refKey)
                ? item.refKey
                : uidToRefKey.get(item.uid) ?? item.refKey;
            if (key) {
              nextMap[key] = Array.isArray(item.languages) ? item.languages : [];
            }
          }
          setPersonLanguagesMap(nextMap);
        }
      } catch {
        // Silently degrade with empty map if Bridge doesn't support RAM person languages yet
      }
    },
    [connected, isStaffScope, squadRefKeysSignature, saveGuid]
  );

  useEffect(() => {
    let cancelled = false;
    void refreshSquadLanguages(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [refreshSquadLanguages]);

  const effectivePersonLanguagesMap = useMemo(() => {
    const merged: Record<string, SpokenLanguageItem[]> = { ...personLanguagesMap };
    for (const p of squad) {
      if (
        !(p.refKey in merged) &&
        Array.isArray(p.languages) &&
        p.languages.length > 0
      ) {
        merged[p.refKey] = p.languages;
      }
    }
    return merged;
  }, [personLanguagesMap, squad]);

  const squadLanguageNames = useMemo(
    () => extractUniqueSquadLanguageNames(effectivePersonLanguagesMap),
    [effectivePersonLanguagesMap]
  );

  const languageFilterOptions = useMemo(() => {
    const base =
      squadLanguageNames.length > 0
        ? squadLanguageNames
        : (() => {
            const seen = new Set<string>();
            const names: string[] = [];
            for (const entry of languagesCatalog) {
              const name = (entry.name ?? "").trim();
              if (!name) continue;
              const norm = normalizeSearch(name);
              if (!norm || seen.has(norm)) continue;
              seen.add(norm);
              names.push(name);
            }
            return names.sort((a, b) =>
              a.localeCompare(b, "vi", { sensitivity: "base" })
            );
          })();
    if (languageFilter && !base.includes(languageFilter)) {
      return [languageFilter, ...base];
    }
    return base;
  }, [squadLanguageNames, languagesCatalog, languageFilter]);

  // Close player dock popovers when selection clears, disconnected, staff/special mode, or mass edit busy
  useEffect(() => {
    if (selectedKeys.size === 0 || !connected || isStaffScope || isSpecialMode || massBusy) {
      setActivePlayerDockMenu(null);
    }
  }, [selectedKeys.size, connected, isStaffScope, isSpecialMode, massBusy]);

  // Close team quick-actions menu when disconnected, staff/special mode, or mass edit busy
  useEffect(() => {
    if (!connected || isStaffScope || isSpecialMode || massBusy) {
      setTeamMenuOpen(false);
    }
  }, [connected, isStaffScope, isSpecialMode, massBusy]);

  // Close team quick-actions dropdown on outside click / Escape
  useEffect(() => {
    if (!teamMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (teamMenuRef.current && !teamMenuRef.current.contains(e.target as Node)) {
        setTeamMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTeamMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [teamMenuOpen]);

  // Sync staff view mode when initialStaffMode changes (e.g. shortcut from Dashboard)
  useEffect(() => {
    if (initialStaffMode) {
      setStaffViewMode(initialStaffMode);
    }
  }, [initialStaffMode]);

  const handleStaffViewModeChange = useCallback(
    (nextMode: "list" | "optimizer") => {
      setStaffViewMode(nextMode);
      onStaffViewModeChange?.(nextMode);
    },
    [onStaffViewModeChange]
  );

  // Close staff dock popovers when staff selection clears, disconnected, non-staff/special mode, optimizer mode, or busy
  useEffect(() => {
    if (
      selectedStaffKeys.size === 0 ||
      !connected ||
      !isStaffScope ||
      isSpecialMode ||
      staffViewMode !== "list" ||
      !staffSelectable ||
      massBusy
    ) {
      setActiveStaffDockMenu(null);
    }
  }, [
    selectedStaffKeys.size,
    connected,
    isStaffScope,
    isSpecialMode,
    staffViewMode,
    staffSelectable,
    massBusy,
  ]);

  // Keep quickRoleFilter consistent if parent tier prop changes externally
  useEffect(() => {
    if (tier !== "all") {
      setQuickRoleFilter("none");
    }
  }, [tier]);

  // Prune selections that no longer exist in current squad
  useEffect(() => {
    setSelectedKeys((prev) => {
      if (prev.size === 0) return prev;
      const valid = new Set(squad.map((p) => p.refKey));
      let changed = false;
      const next = new Set<string>();
      prev.forEach((k) => {
        if (valid.has(k)) next.add(k);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [squad]);

  // Toggle player mass-edit dock popover (automatically closes siblings and computes safe upward portal coords)
  const togglePlayerDockMenu = useCallback(
    (menu: Exclude<PlayerDockMenu, null>) => {
      if (activePlayerDockMenu === menu) {
        setActivePlayerDockMenu(null);
        return;
      }
      const triggerEl =
        menu === "boost"
          ? playerBoostTriggerRef.current
          : menu === "recovery"
          ? playerRecoveryTriggerRef.current
          : presetTriggerRef.current;
      if (!triggerEl) return;
      const menuWidth = menu === "preset" ? 288 : 260;
      const align: DockPopoverAlign = menu === "preset" ? "right" : "left";
      const { pos, accent } = computeDockPopoverPosition(triggerEl, menuWidth, align);
      setPortalAccent(accent);
      setPlayerDockPopoverPos(pos);
      setActivePlayerDockMenu(menu);
    },
    [activePlayerDockMenu]
  );

  // Dismiss active player dock popover on outside click, Escape, resize, or outer scroll
  useEffect(() => {
    if (!activePlayerDockMenu) return;

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inDropdown =
        playerDockDropdownRef.current && playerDockDropdownRef.current.contains(target);
      const inTrigger =
        (playerBoostTriggerRef.current && playerBoostTriggerRef.current.contains(target)) ||
        (playerRecoveryTriggerRef.current && playerRecoveryTriggerRef.current.contains(target)) ||
        (presetTriggerRef.current && presetTriggerRef.current.contains(target));
      if (!inTrigger && !inDropdown) {
        setActivePlayerDockMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActivePlayerDockMenu(null);
    };
    const onResize = () => setActivePlayerDockMenu(null);
    const onScroll = (e: Event) => {
      if (
        playerDockDropdownRef.current &&
        e.target instanceof Node &&
        playerDockDropdownRef.current.contains(e.target)
      ) {
        return;
      }
      setActivePlayerDockMenu(null);
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [activePlayerDockMenu]);

  // Toggle staff mass-edit dock popover (automatically closes siblings and computes safe upward portal coords)
  const toggleStaffDockMenu = useCallback(
    (menu: Exclude<StaffDockMenu, null>) => {
      if (activeStaffDockMenu === menu) {
        setActiveStaffDockMenu(null);
        return;
      }
      const triggerEl =
        menu === "boost"
          ? staffBoostTriggerRef.current
          : staffPresetTriggerRef.current;
      if (!triggerEl) return;
      const menuWidth = menu === "preset" ? 288 : 260;
      const align: DockPopoverAlign = menu === "preset" ? "right" : "left";
      const { pos, accent } = computeDockPopoverPosition(triggerEl, menuWidth, align);
      setStaffPortalAccent(accent);
      setStaffDockPopoverPos(pos);
      setActiveStaffDockMenu(menu);
    },
    [activeStaffDockMenu]
  );

  // Dismiss active staff dock popover on outside click, Escape, resize, or outer scroll
  useEffect(() => {
    if (!activeStaffDockMenu) return;

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inDropdown =
        staffDockDropdownRef.current && staffDockDropdownRef.current.contains(target);
      const inTrigger =
        (staffBoostTriggerRef.current && staffBoostTriggerRef.current.contains(target)) ||
        (staffPresetTriggerRef.current && staffPresetTriggerRef.current.contains(target));
      if (!inTrigger && !inDropdown) {
        setActiveStaffDockMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setActiveStaffDockMenu(null);
    };
    const onResize = () => setActiveStaffDockMenu(null);
    const onScroll = (e: Event) => {
      if (
        staffDockDropdownRef.current &&
        e.target instanceof Node &&
        staffDockDropdownRef.current.contains(e.target)
      ) {
        return;
      }
      setActiveStaffDockMenu(null);
    };

    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [activeStaffDockMenu]);

  const [editingNumberRefKey, setEditingNumberRefKey] = useState<string | null>(null);
  const [editingNumberDraft, setEditingNumberDraft] = useState<string>("");
  const [savingNumberRefKey, setSavingNumberRefKey] = useState<string | null>(null);

  const commitSquadNumberEdit = async (p: SquadPlayer) => {
    const parsed = parseInt(editingNumberDraft.trim(), 10);
    setEditingNumberRefKey(null);
    if (!connected || !Number.isFinite(parsed) || parsed < 1 || parsed > 99 || parsed === p.squadNumber) {
      return;
    }
    setSavingNumberRefKey(p.refKey);
    try {
      const res = await bridgeApi.setSquadNumber(p.refKey, parsed);
      if (res.ok) {
        onRefresh();
      }
    } finally {
      setSavingNumberRefKey(null);
    }
  };

  const injuredCount = useMemo(
    () => squad.filter((p) => isPlayerInjured(p)).length,
    [squad]
  );

  // Auto-clear injured filter if all injuries were healed
  useEffect(() => {
    if (quickRoleFilter === "injured" && injuredCount === 0) {
      setQuickRoleFilter("none");
    }
  }, [quickRoleFilter, injuredCount]);

  const toggleSort = (k: SortKey, e?: React.MouseEvent) => {
    playerSort.onHeaderClick(k, e);
  };

  const toggleStaffSort = (k: StaffSortKey, e?: React.MouseEvent) => {
    staffSort.onHeaderClick(k, e);
  };

  const avgCa = useMemo(
    () =>
      squad.length
        ? Math.round(squad.reduce((sum, p) => sum + p.ca, 0) / squad.length)
        : 0,
    [squad]
  );

  const avgPa = useMemo(
    () =>
      squad.length
        ? Math.round(
            squad.reduce((sum, p) => sum + effectivePotential(p.pa), 0) /
              squad.length
          )
        : 0,
    [squad]
  );

  const highPotCount = useMemo(
    () => squad.filter((p) => effectivePotential(p.pa) >= 165).length,
    [squad]
  );

  const rows = useMemo(() => {
    const filtered = squad.filter((p) => {
      const effPa = effectivePotential(p.pa);

      if (quickRoleFilter === "gk" && !isPlayerGoalkeeper(p)) return false;
      if (quickRoleFilter === "outfield" && isPlayerGoalkeeper(p)) return false;
      if (quickRoleFilter === "injured" && !isPlayerInjured(p)) return false;

      if (quickRoleFilter === "none") {
        if (tier === "elite" && p.ca < 150) return false;
        if (tier === "upside" && Math.max(0, effPa - p.ca) < 15) return false;
        if (tier === "wonderkid" && effPa < 170) return false;
      }

      if (
        languageFilter &&
        !matchesSpokenLanguage(effectivePersonLanguagesMap[p.refKey], languageFilter)
      ) {
        return false;
      }

      if (!search.trim()) return true;
      const formattedWage = formatWageByPeriod(
        p.wage,
        currencySymbol,
        activeWagePeriod
      );
      const spokenLangText = sortSpokenLanguages(
        effectivePersonLanguagesMap[p.refKey]
      )
        .filter((l) => !l.cannotSpeak)
        .map((l) => l.name)
        .join(" ");
      const haystack = [
        p.name,
        p.sortName,
        p.position || "",
        p.nationality || "",
        spokenLangText,
        p.injuryText || "",
        p.moraleText || "",
        formattedWage || (p.wage != null ? String(p.wage) : ""),
        String(p.uid),
        p.squadNumber > 0 ? `#${p.squadNumber} ${p.squadNumber}` : "",
      ].join(" ");
      return matchesQuery(haystack, search);
    });

    const comparePlayerField = (
      a: SquadPlayer,
      b: SquadPlayer,
      key: SortKey,
      dir: SortDirection
    ): number => {
      const aEffPa = effectivePotential(a.pa);
      const bEffPa = effectivePotential(b.pa);
      const sign = dir === "desc" ? -1 : 1;

      switch (key) {
        case "squadNumber":
          return compareNullableNumber(
            a.squadNumber > 0 ? a.squadNumber : null,
            b.squadNumber > 0 ? b.squadNumber : null,
            dir
          );
        case "name":
          return a.name.localeCompare(b.name, "vi") * sign;
        case "age":
          return compareNullableNumber(
            typeof a.age === "number" && a.age > 0 ? a.age : null,
            typeof b.age === "number" && b.age > 0 ? b.age : null,
            dir
          );
        case "ca":
          return (a.ca - b.ca) * sign;
        case "pa":
          return (aEffPa - bEffPa) * sign;
        case "metaScore": {
          const aMeta = playerMetaScoreMap.get(a.refKey);
          const bMeta = playerMetaScoreMap.get(b.refKey);
          const aVal = aMeta
            ? customWeightProfile && aMeta.customScore !== undefined
              ? aMeta.customScore
              : aMeta.metaScore
            : null;
          const bVal = bMeta
            ? customWeightProfile && bMeta.customScore !== undefined
              ? bMeta.customScore
              : bMeta.metaScore
            : null;
          return compareNullableNumber(aVal, bVal, dir);
        }
        case "gap":
          return (Math.max(0, aEffPa - a.ca) - Math.max(0, bEffPa - b.ca)) * sign;
        case "fitness": {
          const aZero =
            (a.condition ?? 0) <= 0 &&
            (a.sharpness ?? 0) <= 0 &&
            !a.moraleText?.trim();
          const bZero =
            (b.condition ?? 0) <= 0 &&
            (b.sharpness ?? 0) <= 0 &&
            !b.moraleText?.trim();
          return compareNullableNumber(
            aZero ? null : normalizeFitnessPct(a.condition),
            bZero ? null : normalizeFitnessPct(b.condition),
            dir
          );
        }
        case "sharpness": {
          const aZero =
            (a.condition ?? 0) <= 0 &&
            (a.sharpness ?? 0) <= 0 &&
            !a.moraleText?.trim();
          const bZero =
            (b.condition ?? 0) <= 0 &&
            (b.sharpness ?? 0) <= 0 &&
            !b.moraleText?.trim();
          return compareNullableNumber(
            aZero ? null : normalizeFitnessPct(a.sharpness),
            bZero ? null : normalizeFitnessPct(b.sharpness),
            dir
          );
        }
        case "fatigue":
          return compareNullableNumber(
            typeof a.fatigue === "number" && Number.isFinite(a.fatigue)
              ? a.fatigue
              : null,
            typeof b.fatigue === "number" && Number.isFinite(b.fatigue)
              ? b.fatigue
              : null,
            dir
          );
        case "morale": {
          const aScore = getMoraleSortScore(a);
          const bScore = getMoraleSortScore(b);
          if (aScore === null && bScore === null) return 0;
          if (aScore === null) return 1;
          if (bScore === null) return -1;
          const d =
            aScore - bScore ||
            (a.moraleText || "").localeCompare(b.moraleText || "", "vi");
          return d * sign;
        }
        case "status":
          return (getPlayerStatusRank(a) - getPlayerStatusRank(b)) * sign;
        case "position": {
          const aPos = (a.position ?? "").trim();
          const bPos = (b.position ?? "").trim();
          if (!aPos && !bPos) return 0;
          if (!aPos) return 1;
          if (!bPos) return -1;
          const aLine = POSITION_LINE_ORDER[getPositionLine(aPos, a.isGoalkeeper)];
          const bLine = POSITION_LINE_ORDER[getPositionLine(bPos, b.isGoalkeeper)];
          const d = aLine - bLine || aPos.localeCompare(bPos, "en");
          return d * sign;
        }
        case "nationality":
          return compareNullableString(a.nationality, b.nationality, dir);
        case "languages": {
          const aSpoken = sortSpokenLanguages(
            effectivePersonLanguagesMap[a.refKey]
          ).filter((l) => !l.cannotSpeak);
          const bSpoken = sortSpokenLanguages(
            effectivePersonLanguagesMap[b.refKey]
          ).filter((l) => !l.cannotSpeak);
          if (aSpoken.length === 0 && bSpoken.length === 0) return 0;
          if (aSpoken.length === 0) return 1;
          if (bSpoken.length === 0) return -1;
          const countDiff = aSpoken.length - bSpoken.length;
          if (countDiff !== 0) return countDiff * sign;
          const aPrimary = aSpoken[0]?.name ?? "";
          const bPrimary = bSpoken[0]?.name ?? "";
          return (
            aPrimary.localeCompare(bPrimary, "vi", { sensitivity: "base" }) * sign
          );
        }
        case "height":
          return compareNullableNumber(
            typeof a.height === "number" && a.height > 0 ? a.height : null,
            typeof b.height === "number" && b.height > 0 ? b.height : null,
            dir
          );
        case "value": {
          const aVal = parseMoneyRangeSortValue(a.value);
          const bVal = parseMoneyRangeSortValue(b.value);
          return compareNullableNumber(
            aVal > 0 ? aVal : null,
            bVal > 0 ? bVal : null,
            dir
          );
        }
        case "reputation":
          return compareNullableNumber(
            typeof a.reputation === "number" && a.reputation > 0
              ? a.reputation
              : null,
            typeof b.reputation === "number" && b.reputation > 0
              ? b.reputation
              : null,
            dir
          );
        case "wageContract":
        case "wage": {
          const aW = parseWageSortValue(a.wage);
          const bW = parseWageSortValue(b.wage);
          return compareNullableNumber(aW > 0 ? aW : null, bW > 0 ? bW : null, dir);
        }
        case "contractExpiry": {
          const aExp = parseContractExpirySortValue(a.contractExpiry);
          const bExp = parseContractExpirySortValue(b.contractExpiry);
          return compareNullableNumber(
            aExp > 0 ? aExp : null,
            bExp > 0 ? bExp : null,
            dir
          );
        }
        case "uid":
          return (a.uid - b.uid) * sign;
        default:
          return 0;
      }
    };

    return filtered.sort((a, b) =>
      compareBySortRules(a, b, playerSort.rules, comparePlayerField, (x, y) => {
        const xEffPa = effectivePotential(x.pa);
        const yEffPa = effectivePotential(y.pa);
        return yEffPa - xEffPa || y.ca - x.ca || x.name.localeCompare(y.name, "vi");
      })
    );
  }, [
    squad,
    search,
    tier,
    quickRoleFilter,
    languageFilter,
    effectivePersonLanguagesMap,
    playerSort.rules,
    playerMetaScoreMap,
    customWeightProfile,
    currencySymbol,
    activeWagePeriod,
  ]);

  // Staff directory calculations
  const staffList = useMemo(() => staff ?? [], [staff]);

  const coachingOpt = useMemo(() => optimizeCoachingStaff(staffList), [staffList]);

  const eligibleCoachCount = useMemo(
    () => staffList.filter(isEligibleCoachingStaff).length,
    [staffList]
  );

  const weakCoachAssignments = useMemo(() => {
    if (!coachingOpt.hasCoachingData) return [];
    const items: Array<{ coach: StaffMember; categoryId: CoachingCategoryId }> = [];
    for (const slot of coachingOpt.slots) {
      if (slot.bestCoach && slot.bestStars < 4.5) {
        items.push({ coach: slot.bestCoach, categoryId: slot.category.id });
      }
    }
    return items;
  }, [coachingOpt]);

  const handleOptimizeSlot = async (slot: CoachingSlotResult) => {
    if (
      !onOptimizeCoach ||
      !slot.bestCoach ||
      !connected ||
      optimizingSlotId !== null ||
      optimizingAll ||
      massBusy
    ) {
      return;
    }
    setOptimizingSlotId(slot.category.id);
    try {
      await onOptimizeCoach(slot.bestCoach, slot.category.id);
    } finally {
      setOptimizingSlotId(null);
    }
  };

  const handleOptimizeAllWeak = async () => {
    if (
      !onOptimizeAllWeakCoaches ||
      !connected ||
      weakCoachAssignments.length === 0 ||
      optimizingAll ||
      optimizingSlotId !== null ||
      massBusy
    ) {
      return;
    }
    setOptimizingAll(true);
    try {
      await onOptimizeAllWeakCoaches(weakCoachAssignments);
    } finally {
      setOptimizingAll(false);
    }
  };

  // Prune staff selections that no longer exist or when onMassEditStaff is absent
  useEffect(() => {
    if (!staffSelectable) {
      setSelectedStaffKeys((prev) => (prev.size > 0 ? new Set() : prev));
      return;
    }
    setSelectedStaffKeys((prev) => {
      if (prev.size === 0) return prev;
      const valid = new Set(staffList.map((m) => m.refKey));
      let changed = false;
      const next = new Set<string>();
      prev.forEach((k) => {
        if (valid.has(k)) next.add(k);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [staffList, staffSelectable]);

  const { coachingCount, boardCount, avgStaffCa } = useMemo(() => {
    let coaching = 0;
    let board = 0;
    let caSum = 0;
    let caCount = 0;
    for (const m of staffList) {
      if (m.isBoard) board += 1;
      else coaching += 1;
      if (typeof m.ca === "number" && m.ca > 0) {
        caSum += m.ca;
        caCount += 1;
      }
    }
    return {
      coachingCount: coaching,
      boardCount: board,
      avgStaffCa: caCount > 0 ? Math.round(caSum / caCount) : 0,
    };
  }, [staffList]);

  const staffRows = useMemo(() => {
    const filtered = staffList.filter((m) => {
      if (staffRoleFilter === "coaching" && m.isBoard) return false;
      if (staffRoleFilter === "board" && !m.isBoard) return false;
      if (!staffSearch.trim()) return true;
      const formattedWage = formatWageByPeriod(
        m.wage,
        currencySymbol,
        activeWagePeriod
      );
      const haystack = [
        m.name,
        m.job || "",
        m.nationality || "",
        formattedWage || (m.wage != null ? String(m.wage) : ""),
        m.isBoard ? "bld ban lanh dao board" : "bhl ban huan luyen staff",
        String(m.uid),
      ].join(" ");
      return matchesQuery(haystack, staffSearch);
    });

    const compareStaffField = (
      a: StaffMember,
      b: StaffMember,
      key: StaffSortKey,
      dir: SortDirection
    ): number => {
      const aPa = effectivePotential(a.pa);
      const bPa = effectivePotential(b.pa);
      const sign = dir === "desc" ? -1 : 1;

      switch (key) {
        case "name":
          return a.name.localeCompare(b.name, "vi") * sign;
        case "job":
          return compareNullableString(a.job, b.job, dir);
        case "nationality":
          return compareNullableString(a.nationality, b.nationality, dir);
        case "age":
          return compareNullableNumber(
            a.age > 0 ? a.age : null,
            b.age > 0 ? b.age : null,
            dir
          );
        case "ca":
          return compareNullableNumber(
            a.ca > 0 ? a.ca : null,
            b.ca > 0 ? b.ca : null,
            dir
          );
        case "pa":
          return compareNullableNumber(aPa > 0 ? aPa : null, bPa > 0 ? bPa : null, dir);
        case "gap":
          return compareNullableNumber(
            a.ca > 0 && aPa > 0 ? Math.max(0, aPa - a.ca) : null,
            b.ca > 0 && bPa > 0 ? Math.max(0, bPa - b.ca) : null,
            dir
          );
        case "reputation":
          return compareNullableNumber(
            a.reputation > 0 ? a.reputation : null,
            b.reputation > 0 ? b.reputation : null,
            dir
          );
        case "wage": {
          const aW = parseWageSortValue(a.wage);
          const bW = parseWageSortValue(b.wage);
          return compareNullableNumber(aW > 0 ? aW : null, bW > 0 ? bW : null, dir);
        }
        case "ddm": {
          const aDdm = getStaffDdmStats(a);
          const bDdm = getStaffDdmStats(b);
          return compareNullableNumber(aDdm ? aDdm.avg : null, bDdm ? bDdm.avg : null, dir);
        }
        case "attacking":
        case "defending":
        case "tactical":
        case "technical":
        case "fitness":
        case "goalkeeping":
        case "youngsters":
        case "peopleMgmt":
          return compareNullableNumber(
            getStaffCoachingAttrValue(a, key),
            getStaffCoachingAttrValue(b, key),
            dir
          );
        case "uid":
          return (a.uid - b.uid) * sign;
        default:
          return 0;
      }
    };

    return filtered.sort((a, b) =>
      compareBySortRules(
        a,
        b,
        staffSort.rules,
        compareStaffField,
        (x, y) =>
          (y.ca ?? 0) - (x.ca ?? 0) ||
          (y.reputation ?? 0) - (x.reputation ?? 0) ||
          x.name.localeCompare(y.name, "vi")
      )
    );
  }, [
    staffList,
    staffRoleFilter,
    staffSearch,
    staffSort.rules,
    currencySymbol,
    activeWagePeriod,
  ]);

  const { customPlayerPresets, builtInPlayerPresets } = useMemo(() => {
    const builtInIds = new Set(
      BUILT_IN_PRESETS.filter((p) => p.category.toLowerCase() === "player").map(
        (p) => p.id
      )
    );
    const customList = presets.filter(
      (p) => p.category.toLowerCase() === "player" && !p.builtIn && !builtInIds.has(p.id)
    );
    const builtInList = BUILT_IN_PRESETS.filter(
      (p) => p.category.toLowerCase() === "player"
    );
    return {
      customPlayerPresets: customList,
      builtInPlayerPresets: builtInList,
    };
  }, [presets]);

  const { customStaffPresets, builtInStaffPresets } = useMemo(() => {
    const builtInIds = new Set(
      BUILT_IN_PRESETS.filter((p) => p.category.toLowerCase() === "staff").map(
        (p) => p.id
      )
    );
    const customList = presets.filter(
      (p) => p.category.toLowerCase() === "staff" && !p.builtIn && !builtInIds.has(p.id)
    );
    const builtInList = BUILT_IN_PRESETS.filter(
      (p) => p.category.toLowerCase() === "staff"
    );
    return {
      customStaffPresets: customList,
      builtInStaffPresets: builtInList,
    };
  }, [presets]);

  const selectedStaff = useMemo(
    () => staffList.filter((m) => selectedStaffKeys.has(m.refKey)),
    [staffList, selectedStaffKeys]
  );

  const visibleSelectedStaffCount = useMemo(
    () => staffRows.filter((m) => selectedStaffKeys.has(m.refKey)).length,
    [staffRows, selectedStaffKeys]
  );

  const hiddenSelectedStaffCount = Math.max(
    0,
    selectedStaff.length - visibleSelectedStaffCount
  );

  const allFilteredStaffSelected =
    staffRows.length > 0 && staffRows.every((m) => selectedStaffKeys.has(m.refKey));
  const someFilteredStaffSelected =
    staffRows.some((m) => selectedStaffKeys.has(m.refKey)) && !allFilteredStaffSelected;

  const selectedPlayers = useMemo(
    () => squad.filter((p) => selectedKeys.has(p.refKey)),
    [squad, selectedKeys]
  );

  const selectedLanguageTargets = useMemo(
    () => selectedPlayers.map((p) => ({ refKey: p.refKey, name: p.name })),
    [selectedPlayers]
  );

  const allLanguageTargets = useMemo(
    () => squad.map((p) => ({ refKey: p.refKey, name: p.name })),
    [squad]
  );

  const visibleSelectedCount = useMemo(
    () => rows.filter((p) => selectedKeys.has(p.refKey)).length,
    [rows, selectedKeys]
  );

  const hiddenSelectedCount = Math.max(
    0,
    selectedPlayers.length - visibleSelectedCount
  );

  const allFilteredSelected =
    rows.length > 0 && rows.every((p) => selectedKeys.has(p.refKey));
  const someFilteredSelected =
    rows.some((p) => selectedKeys.has(p.refKey)) && !allFilteredSelected;

  const canCompare = selectedPlayers.length === 2;

  const toggleSelectOne = (refKey: string) => {
    if (massBusy) return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(refKey)) next.delete(refKey);
      else next.add(refKey);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    if (massBusy) return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        rows.forEach((p) => next.delete(p.refKey));
      } else {
        rows.forEach((p) => next.add(p.refKey));
      }
      return next;
    });
  };

  const keepOnlyVisibleSelected = () => {
    if (massBusy) return;
    setSelectedKeys((prev) => {
      const visible = new Set(rows.map((p) => p.refKey));
      const next = new Set<string>();
      prev.forEach((k) => {
        if (visible.has(k)) next.add(k);
      });
      return next;
    });
  };

  const toggleSelectOneStaff = (refKey: string) => {
    if (massBusy || !connected || !staffSelectable) return;
    setSelectedStaffKeys((prev) => {
      const next = new Set(prev);
      if (next.has(refKey)) next.delete(refKey);
      else next.add(refKey);
      return next;
    });
  };

  const toggleSelectAllFilteredStaff = () => {
    if (massBusy || !connected || !staffSelectable) return;
    setSelectedStaffKeys((prev) => {
      const next = new Set(prev);
      if (allFilteredStaffSelected) {
        staffRows.forEach((m) => next.delete(m.refKey));
      } else {
        staffRows.forEach((m) => next.add(m.refKey));
      }
      return next;
    });
  };

  const keepOnlyVisibleSelectedStaff = () => {
    if (massBusy) return;
    setSelectedStaffKeys((prev) => {
      const visible = new Set(staffRows.map((m) => m.refKey));
      const next = new Set<string>();
      prev.forEach((k) => {
        if (visible.has(k)) next.add(k);
      });
      return next;
    });
  };

  const handleQuickAction = async (action: string, target: string, label: string) => {
    if (!connected || massBusy || runningActionsRef.current[action]) return;
    runningActionsRef.current[action] = true;
    setRunningActions((prev) => ({ ...prev, [action]: true }));
    try {
      await onRunQuickAction(action, target, label);
    } finally {
      runningActionsRef.current[action] = false;
      setRunningActions((prev) => ({ ...prev, [action]: false }));
    }
  };

  const [quickBulkBusy, setQuickBulkBusy] = useState<string | null>(null);
  const [quickBulkMsg, setQuickBulkMsg] = useState<string | null>(null);

  const runSquadSelectedNative = async (
    kind: "praise_perf" | "praise_train" | "instant_scout" | "planner" | "rejuvenate_2y"
  ) => {
    if (!connected || quickBulkBusy || selectedPlayers.length === 0) return;
    setQuickBulkBusy(kind);
    setQuickBulkMsg(null);
    try {
      const refKeys = selectedPlayers.map((p) => p.refKey).filter(Boolean);
      const uids = selectedPlayers.map((p) => p.uid).filter((u) => u > 0);
      if (kind === "praise_perf") {
        const res = await bridgeApi.runInteractionAction({
          op: "praise_performance",
          refKeys,
        });
        setQuickBulkMsg(
          res.ok
            ? `Đã khen phong độ ${res.dispatched ?? refKeys.length} cầu thủ`
            : res.error || "Không thể khen phong độ"
        );
      } else if (kind === "praise_train") {
        const res = await bridgeApi.runInteractionAction({
          op: "praise_training",
          refKeys,
        });
        setQuickBulkMsg(
          res.ok
            ? `Đã khen tập luyện ${res.dispatched ?? refKeys.length} cầu thủ`
            : res.error || "Không thể khen tập luyện"
        );
      } else if (kind === "instant_scout") {
        const res = await bridgeApi.runScoutingAction({
          op: "debug_scout_player",
          refKeys,
        });
        setQuickBulkMsg(
          res.ok
            ? `Đã Instant Scout ${res.scouted ?? refKeys.length} cầu thủ`
            : res.error || "Không thể Instant Scout"
        );
      } else if (kind === "planner") {
        const res = await bridgeApi.runScoutingAction({
          op: "squad_planner_add_club",
          refKeys,
        });
        setQuickBulkMsg(
          res.ok
            ? `Đã thêm ${res.dispatched ?? refKeys.length} cầu thủ vào Squad Planner`
            : res.error || "Không thể thêm Squad Planner"
        );
      } else if (kind === "rejuvenate_2y" && uids.length > 0) {
        const res = await bridgeApi.ramPersonExtended({
          uids,
          field: "dob_year",
          mode: "add",
          value: 2,
        });
        setQuickBulkMsg(
          res.ok
            ? `⚡ Đã trẻ hóa -2 tuổi cho ${res.applied}/${uids.length} cầu thủ (${res.elapsedMs}ms RAM)`
            : res.error || "RAM Turbo chưa sẵn sàng"
        );
        if (res.ok && res.applied > 0) onRefresh();
      }
    } catch (e) {
      setQuickBulkMsg(e instanceof Error ? e.message : String(e));
    } finally {
      setQuickBulkBusy(null);
    }
  };

  const handleMassEdit = async (mode: SquadMassEditMode) => {
    if (
      !connected ||
      selectedPlayers.length === 0 ||
      runningMassRef.current ||
      massProgress?.active
    ) {
      return;
    }
    runningMassRef.current = true;
    setActivePlayerDockMenu(null);
    setRunningMass(true);
    try {
      await onMassEdit(selectedPlayers, mode);
    } finally {
      runningMassRef.current = false;
      setRunningMass(false);
    }
  };

  const handleMassEditStaff = async (mode: StaffMassEditMode) => {
    if (
      !onMassEditStaff ||
      !connected ||
      selectedStaff.length === 0 ||
      runningMassRef.current ||
      massProgress?.active
    ) {
      return;
    }
    runningMassRef.current = true;
    setActiveStaffDockMenu(null);
    setRunningMass(true);
    try {
      await onMassEditStaff(selectedStaff, mode);
    } finally {
      runningMassRef.current = false;
      setRunningMass(false);
    }
  };

  const renderSortIcon = (key: SortKey) => {
    const idx = playerSort.getRuleIndex(key);
    const rule = playerSort.getRule(key);
    return <SortHeaderIndicator ruleIndex={idx} dir={rule?.dir} />;
  };

  const renderStaffSortIcon = (key: StaffSortKey) => {
    const idx = staffSort.getRuleIndex(key);
    const rule = staffSort.getRule(key);
    return <SortHeaderIndicator ruleIndex={idx} dir={rule?.dir} />;
  };

  const isPlayerColSorted = (key: SortKey) => playerSort.getRuleIndex(key) >= 0;
  const isStaffColSorted = (key: StaffSortKey) => staffSort.getRuleIndex(key) >= 0;
  const sortHeaderTooltip =
    "Click để sắp xếp · Giữ Shift+Click (hoặc bật Đa cột) để sắp xếp nhiều cột theo thứ tự 1, 2, 3...";

  const teamMenuActions = [
    {
      action: "TeamChangeAllMorale",
      label: "Max tinh thần",
      subtitle: "Kéo Morale toàn đội lên đỉnh",
      toastLabel: "Max tinh thần toàn đội",
      icon: Sparkles,
      iconCls: dark ? "text-sky-400" : "text-sky-600",
    },
    {
      action: "TeamRemoveAllBans",
      label: "Gỡ thẻ cả đội",
      subtitle: "Xóa án treo giò & kỷ luật toàn đội",
      toastLabel: "Gỡ thẻ phạt toàn đội",
      icon: Ban,
      iconCls: dark ? "text-amber-400" : "text-amber-600",
    },
    {
      action: "TeamRemoveAllUnhappiness",
      label: "Xóa bất mãn",
      subtitle: "Hóa giải mọi cầu thủ bất mãn",
      toastLabel: "Xóa bất mãn toàn đội",
      icon: Smile,
      iconCls: dark ? "text-violet-400" : "text-violet-600",
    },
  ];
  const isHealingTeam = Boolean(runningActions["TeamRemoveAllInjuries"]);
  const isAnyTeamMenuActionRunning = teamMenuActions.some((item) =>
    Boolean(runningActions[item.action])
  );

  const isFiltered =
    Boolean(search.trim()) ||
    tier !== "all" ||
    quickRoleFilter !== "none" ||
    Boolean(languageFilter);
  const isStaffFiltered = Boolean(staffSearch.trim()) || staffRoleFilter !== "all";

  const squadColSpan =
    2 + PLAYER_COLUMNS.filter((c) => playerCols.visibleSet.has(c.id)).length;
  const staffColSpan =
    (staffSelectable ? 1 : 0) +
    STAFF_COLUMNS.filter((c) => staffCols.visibleSet.has(c.id)).length +
    1;

  const playerVirtual = useVirtualRows({
    totalCount: rows.length,
    rowHeight: 46,
    overscan: 10,
    threshold: 60,
    enabled: !isSpecialMode && !isStaffScope,
  });

  const staffVirtual = useVirtualRows({
    totalCount: staffRows.length,
    rowHeight: 46,
    overscan: 10,
    threshold: 60,
    enabled: !isSpecialMode && isStaffScope && staffViewMode === "list",
  });

  return (
    <div className="space-y-2.5 animate-enter pb-5">
      {/* Multi-Squad, Club Staff & Growth Board Switcher Bar (Compact Single-Row Pill Strip) */}
      <section
        aria-label="Chuyển đổi đội hình, nhân sự CLB và bảng tăng trưởng"
        className="surface-card rounded-xl p-1.5 flex items-center gap-1 overflow-x-auto no-scrollbar"
      >
        {onChangeTeamScope ? (
          <>
            {/* Đội 1 */}
            {(() => {
              const active =
                !isSpecialMode &&
                currentScope.scope === "first" &&
                (currentScope.teamIndex ?? 0) === 0;
              return (
                <button
                  type="button"
                  disabled={massBusy}
                  onClick={() => {
                    setViewMode("scope");
                    onChangeTeamScope({ scope: "first", teamIndex: 0 });
                  }}
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed ${
                    active
                      ? "bg-accent-soft text-accent"
                      : "btn-ghost ink-secondary hover:ink-primary"
                  }`}
                >
                  <Shield className="w-3.5 h-3.5 shrink-0" />
                  <span>Đội 1</span>
                  {typeof firstTeamCount === "number" && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
                        active ? "bg-accent text-[var(--accent-fg)]" : "surface-well ink-muted"
                      }`}
                    >
                      {firstTeamCount}
                    </span>
                  )}
                </button>
              );
            })()}

            {/* Additional Club Teams (U21, U18, Dự bị...) */}
            {extraTeams.map((t) => {
              const active =
                !isSpecialMode &&
                currentScope.scope === "first" &&
                currentScope.teamIndex === t.index;
              return (
                <button
                  key={`team-${t.uid || t.index}`}
                  type="button"
                  disabled={massBusy}
                  onClick={() => {
                    setViewMode("scope");
                    onChangeTeamScope({ scope: "first", teamIndex: t.index });
                  }}
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed ${
                    active
                      ? "bg-accent-soft text-accent"
                      : "btn-ghost ink-secondary hover:ink-primary"
                  }`}
                >
                  <Users className="w-3.5 h-3.5 shrink-0 opacity-80" />
                  <span>{t.name}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
                      active ? "bg-accent text-[var(--accent-fg)]" : "surface-well ink-muted"
                    }`}
                  >
                    {t.playerCount}
                  </span>
                </button>
              );
            })}

            {/* Cho mượn */}
            {(() => {
              const active = !isSpecialMode && currentScope.scope === "loaned";
              return (
                <button
                  type="button"
                  disabled={massBusy}
                  onClick={() => {
                    setViewMode("scope");
                    onChangeTeamScope({ scope: "loaned" });
                  }}
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed ${
                    active
                      ? "bg-accent-soft text-accent"
                      : "btn-ghost ink-secondary hover:ink-primary"
                  }`}
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 shrink-0 opacity-80" />
                  <span>Cho mượn</span>
                  {typeof loanedOutCount === "number" && loanedOutCount > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
                        active ? "bg-accent text-[var(--accent-fg)]" : "surface-well ink-muted"
                      }`}
                    >
                      {loanedOutCount}
                    </span>
                  )}
                </button>
              );
            })()}

            {/* Học viện */}
            {(() => {
              const active = !isSpecialMode && currentScope.scope === "youth";
              return (
                <button
                  type="button"
                  disabled={massBusy}
                  onClick={() => {
                    setViewMode("scope");
                    onChangeTeamScope({ scope: "youth" });
                  }}
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed ${
                    active
                      ? "bg-accent-soft text-accent"
                      : "btn-ghost ink-secondary hover:ink-primary"
                  }`}
                >
                  <GraduationCap className="w-3.5 h-3.5 shrink-0 opacity-80" />
                  <span>Học viện</span>
                  {typeof youthCandidatesCount === "number" &&
                    youthCandidatesCount > 0 && (
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
                          active
                            ? "bg-accent text-[var(--accent-fg)]"
                            : "surface-well ink-muted"
                        }`}
                      >
                        {youthCandidatesCount}
                      </span>
                    )}
                </button>
              );
            })()}

            {/* Ban huấn luyện & BLD */}
            {(() => {
              const active = !isSpecialMode && currentScope.scope === "staff";
              return (
                <button
                  type="button"
                  disabled={massBusy}
                  onClick={() => {
                    setViewMode("scope");
                    onChangeTeamScope({ scope: "staff" });
                  }}
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed ${
                    active
                      ? "bg-accent-soft text-accent"
                      : "btn-ghost ink-secondary hover:ink-primary"
                  }`}
                >
                  <Briefcase className="w-3.5 h-3.5 shrink-0 opacity-80" />
                  <span>Ban huấn luyện &amp; BLD</span>
                  {staff !== undefined && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
                        active ? "bg-accent text-[var(--accent-fg)]" : "surface-well ink-muted"
                      }`}
                    >
                      {staff.length}
                    </span>
                  )}
                </button>
              );
            })()}
          </>
        ) : (
          <button
            type="button"
            disabled={massBusy}
            onClick={() => setViewMode("scope")}
            className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed ${
              !isSpecialMode
                ? "bg-accent-soft text-accent"
                : "btn-ghost ink-secondary hover:ink-primary"
            }`}
          >
            <Shield className="w-3.5 h-3.5 shrink-0" />
            <span>Đội hình</span>
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
                !isSpecialMode
                  ? "bg-accent text-[var(--accent-fg)]"
                  : "surface-well ink-muted"
              }`}
            >
              {squad.length}
            </span>
          </button>
        )}

        {/* Tăng trưởng (Squad Growth Board) */}
        <button
          type="button"
          disabled={massBusy}
          onClick={() => {
            setViewMode("growth");
            if (isStaffScope && squad.length === 0 && onChangeTeamScope) {
              skipNextScopeGrowthResetRef.current = true;
              onChangeTeamScope({ scope: "first", teamIndex: 0 });
            }
          }}
          className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed ${
            isGrowthMode
              ? "bg-accent-soft text-accent"
              : "btn-ghost ink-secondary hover:ink-primary"
          }`}
        >
          <TrendingUp className="w-3.5 h-3.5 shrink-0 opacity-85" />
          <span>Tăng trưởng</span>
          {growthTrackedCount > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
                isGrowthMode
                  ? "bg-accent text-[var(--accent-fg)]"
                  : "surface-well ink-muted"
              }`}
            >
              {growthTrackedCount}
            </span>
          )}
        </button>

        {/* Loan Army Hub */}
        <button
          type="button"
          disabled={massBusy}
          onClick={() => {
            setViewMode("loan_army");
          }}
          className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[12px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed ${
            isLoanArmyMode
              ? "bg-accent-soft text-accent"
              : "btn-ghost ink-secondary hover:ink-primary"
          }`}
        >
          <Radar className="w-3.5 h-3.5 shrink-0 opacity-85" />
          <span>Loan Army</span>
          {loanArmyBadgeCount > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
                isLoanArmyMode
                  ? "bg-accent text-[var(--accent-fg)]"
                  : "surface-well ink-muted"
              }`}
            >
              {loanArmyBadgeCount}
            </span>
          )}
        </button>
      </section>

      {/* =================================================================== */}
      {/* SQUAD GROWTH BOARD & LOAN ARMY HUB MODES                            */}
      {/* =================================================================== */}
      {isGrowthMode ? (
        <SquadGrowthBoard
          squad={squad}
          devSnapshots={devSnapshots ?? []}
          saveGuid={saveGuid ?? ""}
          gameDate={gameDate}
          dark={dark}
          connected={connected}
          autoSnapshotEnabled={Boolean(autoSnapshotEnabled)}
          onToggleAutoSnapshot={onToggleAutoSnapshot ?? (() => {})}
          onCaptureSquadNow={onCaptureSquadSnapshotNow ?? (() => {})}
          capturing={capturingSquadSnapshot}
          onOpenPlayer={onOpenPlayer}
        />
      ) : isLoanArmyMode ? (
        <div className="space-y-2.5">
          {loadingLoanees && loaneeList.length === 0 && (
            <div className="surface-card rounded-2xl px-4 py-3 flex items-center gap-2 text-[12px] ink-secondary">
              <Loader2 className="w-4 h-4 animate-spin text-accent shrink-0" />
              <span>Đang tải danh sách cầu thủ đang cho mượn từ Bridge...</span>
            </div>
          )}
          {loaneeFetchError && (
            <div
              className={`rounded-xl px-3.5 py-2.5 text-[12px] flex items-center justify-between gap-2 ${
                dark
                  ? "bg-rose-500/15 text-rose-300"
                  : "bg-rose-500/12 text-rose-700"
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span className="truncate">{loaneeFetchError}</span>
              </div>
              <button
                type="button"
                onClick={handleRefreshLoanArmy}
                className="btn-tonal h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer shrink-0"
              >
                Thử lại
              </button>
            </div>
          )}
          <LoanArmyPanel
            loanees={loaneeList}
            devSnapshots={devSnapshots ?? []}
            saveGuid={saveGuid ?? ""}
            dark={dark}
            connected={connected}
            currencySymbol={currencySymbol}
            wagePeriod={activeWagePeriod}
            onOpenPlayer={onOpenPlayer}
            onOpenClub={onOpenClub}
            onRefreshLoanees={handleRefreshLoanArmy}
          />
        </div>
      ) : isStaffScope ? (
        <>
          {/* Staff Sub-mode Segmented Switcher (Directory vs Coaching 5★ Optimizer) */}
          <section className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Chế độ xem Ban huấn luyện"
              className="surface-well p-0.5 rounded-xl inline-flex flex-wrap items-center gap-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={staffViewMode === "list"}
                onClick={() => handleStaffViewModeChange("list")}
                className={`h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  staffViewMode === "list"
                    ? dark
                      ? "surface-elevated ink-primary shadow-sm"
                      : "surface-card ink-primary shadow-sm"
                    : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                }`}
              >
                <Briefcase className="w-3.5 h-3.5 opacity-80 shrink-0" />
                <span>Danh sách nhân sự</span>
                <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none surface-well ink-muted">
                  {staffList.length}
                </span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={staffViewMode === "optimizer"}
                onClick={() => handleStaffViewModeChange("optimizer")}
                className={`h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                  staffViewMode === "optimizer"
                    ? dark
                      ? "surface-elevated text-accent shadow-sm"
                      : "surface-card text-accent shadow-sm"
                    : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                }`}
              >
                <Star
                  className={`w-3.5 h-3.5 shrink-0 ${
                    dark ? "text-amber-400 fill-amber-400" : "text-amber-500 fill-amber-500"
                  }`}
                />
                <span>Tối ưu HLV 5★</span>
                {coachingOpt.hasCoachingData && (
                  <span
                    title={
                      coachingOpt.weakSlotCount > 0
                        ? `${coachingOpt.fiveStarCount}/${coachingOpt.slots.length} mục đạt 5★ · ${coachingOpt.weakSlotCount} mục dưới 4★`
                        : `${coachingOpt.fiveStarCount}/${coachingOpt.slots.length} mục đạt 5★`
                    }
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums leading-none ${
                      coachingOpt.fiveStarCount === coachingOpt.slots.length
                        ? dark
                          ? "bg-emerald-400/20 text-emerald-300"
                          : "bg-emerald-500/18 text-emerald-700"
                        : coachingOpt.weakSlotCount > 0
                        ? dark
                          ? "bg-amber-400/20 text-amber-300"
                          : "bg-amber-500/18 text-amber-700"
                        : "bg-accent-soft text-accent"
                    }`}
                  >
                    {coachingOpt.fiveStarCount}/{coachingOpt.slots.length}
                  </span>
                )}
              </button>
            </div>

            {staffViewMode === "optimizer" && (
              <div className="text-[11px] ink-muted hidden sm:block">
                Công thức chuẩn FM27 · 11 hạng mục huấn luyện
              </div>
            )}
          </section>

          {staffViewMode === "optimizer" ? (
            <>
              {/* Unified Ultra-Sleek Coaching 5★ Top Bar (4 Inline Metrics + Actions) */}
              <section className="surface-card rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                  {[
                    {
                      label: "TB Sao",
                      value: coachingOpt.hasCoachingData
                        ? `${coachingOpt.avgStars.toFixed(2)}★`
                        : "—",
                      cls: dark ? "text-amber-400" : "text-amber-600",
                      title: "Điểm sao trung bình toàn 11 hạng mục huấn luyện",
                    },
                    {
                      label: "Đạt chuẩn 5★",
                      value: `${coachingOpt.fiveStarCount}/${coachingOpt.slots.length}`,
                      cls: dark ? "text-emerald-400" : "text-emerald-600",
                      title: "Số hạng mục đạt chất lượng tối đa 5★",
                    },
                    {
                      label: "Cần nâng",
                      value: coachingOpt.hasCoachingData ? coachingOpt.weakSlotCount : "—",
                      cls: !coachingOpt.hasCoachingData
                        ? "ink-muted"
                        : coachingOpt.weakSlotCount > 0
                        ? dark
                          ? "text-rose-400"
                          : "text-rose-600"
                        : dark
                        ? "text-emerald-400"
                        : "text-emerald-600",
                      title: "Số hạng mục dưới 4★ cần nâng chỉ số hoặc bổ sung HLV",
                    },
                    {
                      label: "HLV đủ ĐK",
                      value: coachingOpt.hasCoachingData ? eligibleCoachCount : 0,
                      cls: dark ? "text-sky-400" : "text-sky-600",
                      title: `HLV đủ điều kiện trong tổng số ${staffList.length} nhân sự CLB`,
                    },
                  ].map((m) => (
                    <div
                      key={m.label}
                      title={m.title}
                      className="surface-well h-8 rounded-lg px-2.5 inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <span className="text-[11px] font-medium ink-muted">
                        {m.label}
                      </span>
                      <span
                        className={`text-[13px] font-extrabold tabular-nums leading-none ${m.cls}`}
                      >
                        {m.value}
                      </span>
                    </div>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={
                      !connected ||
                      !onOptimizeAllWeakCoaches ||
                      weakCoachAssignments.length === 0 ||
                      optimizingAll ||
                      optimizingSlotId !== null ||
                      massBusy
                    }
                    title={
                      !connected
                        ? "Chưa kết nối FM27"
                        : !onOptimizeAllWeakCoaches
                        ? "Tính năng tối ưu hàng loạt chưa sẵn sàng"
                        : weakCoachAssignments.length === 0
                        ? "Không có hạng mục nào dưới 4.5★"
                        : `Nâng các HLV phụ trách ${weakCoachAssignments.length} mục dưới 4.5★ lên chuẩn 5★`
                    }
                    onClick={handleOptimizeAllWeak}
                    className="btn-primary inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[11.5px] cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {optimizingAll ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span>
                      {optimizingAll
                        ? "Đang tối ưu..."
                        : `Tối ưu tất cả (< 4.5★)${
                            weakCoachAssignments.length > 0
                              ? ` · ${weakCoachAssignments.length}`
                              : ""
                          }`}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onRefresh}
                    disabled={staffLoading || optimizingAll || massBusy}
                    className="btn-tonal inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[11.5px] cursor-pointer whitespace-nowrap disabled:opacity-60"
                    title="Làm mới dữ liệu Ban huấn luyện"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 shrink-0 ${staffLoading ? "animate-spin" : ""}`}
                    />
                    <span>Làm mới</span>
                  </button>
                </div>
              </section>

              {/* Inline Progress Bar when Mass Coaching Optimization runs */}
              {massProgress?.active && (
                <section className="surface-card rounded-xl px-3.5 py-2.5 animate-enter">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />
                      <span className="text-[12px] font-semibold ink-primary truncate">
                        {massProgress.label}
                      </span>
                    </div>
                    <span className="text-[11.5px] font-bold tabular-nums text-accent shrink-0">
                      {massProgress.current} / {massProgress.total} ({massPct}%)
                    </span>
                  </div>
                  <div className="h-1 rounded-full surface-well overflow-hidden mt-2">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${massPct}%`,
                        backgroundColor: "var(--accent)",
                      }}
                    />
                  </div>
                </section>
              )}

              {/* Empty State vs 11 FM27 Training Category Compact Grid */}
              {!coachingOpt.hasCoachingData ? (
                <section className="surface-card rounded-2xl py-12 px-6 text-center">
                  {staffLoading ? (
                    <div className="flex flex-col items-center justify-center gap-2">
                      <div className="w-10 h-10 rounded-xl surface-elevated flex items-center justify-center">
                        <Loader2 className="w-4.5 h-4.5 text-accent animate-spin" />
                      </div>
                      <div className="text-[13.5px] font-semibold ink-primary">
                        Đang phân tích chỉ số huấn luyện từ FM27...
                      </div>
                      <p className="text-[11.5px] ink-muted max-w-md">
                        Đọc các chỉ số chuyên môn và DDM (Quyết tâm · Kỷ luật · Động viên) của toàn bộ Ban huấn luyện.
                      </p>
                    </div>
                  ) : !connected ? (
                    <div className="flex flex-col items-center justify-center gap-2">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                          dark
                            ? "bg-rose-400/14 text-rose-300"
                            : "bg-rose-500/12 text-rose-600"
                        }`}
                      >
                        <WifiOff className="w-4.5 h-4.5" />
                      </div>
                      <div className="text-[13.5px] font-semibold ink-primary">
                        Chưa kết nối FM27
                      </div>
                      <p className="text-[11.5px] ink-muted max-w-md">
                        Mở Football Manager 27 và nạp Save để tự động đọc chỉ số Ban huấn luyện và tính sao 5★.
                      </p>
                      <button
                        type="button"
                        onClick={onRefresh}
                        className="btn-tonal mt-1 inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[11.5px] cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Thử kết nối lại
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-2">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                          dark
                            ? "bg-amber-400/14 text-amber-300"
                            : "bg-amber-500/15 text-amber-700"
                        }`}
                      >
                        <Star className="w-4.5 h-4.5" />
                      </div>
                      <div className="text-[13.5px] font-semibold ink-primary">
                        Chưa có dữ liệu chỉ số huấn luyện cho Ban huấn luyện
                      </div>
                      <p className="text-[11.5px] ink-muted max-w-md leading-relaxed">
                        Danh sách nhân sự hiện tại chưa có thông số huấn luyện (Tấn công, Phòng ngự, Thể lực, DDM...) hoặc FM27 Bridge cần nâng cấp lên phiên bản v5.0+ để trích xuất chỉ số HLV.
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
                        <button
                          type="button"
                          onClick={onRefresh}
                          className="btn-primary inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[11.5px] cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Làm mới
                        </button>
                        <button
                          type="button"
                          onClick={() => handleStaffViewModeChange("list")}
                          className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[11.5px] cursor-pointer"
                        >
                          <Briefcase className="w-3.5 h-3.5 opacity-80" />
                          Xem danh sách nhân sự
                        </button>
                      </div>
                    </div>
                  )}
                </section>
              ) : (
                <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
                  {coachingOpt.slots.map((slot) => {
                    const pct =
                      slot.category.maxScore > 0
                        ? Math.min(
                            100,
                            Math.max(
                              0,
                              Math.round((slot.score / slot.category.maxScore) * 100)
                            )
                          )
                        : 0;
                    const attrPills = getSlotAttrPills(slot);
                    const isOptimizingThis = optimizingSlotId === slot.category.id;
                    const groupLabel =
                      COACHING_GROUP_LABELS[slot.category.group] ?? slot.category.group;

                    return (
                      <article
                        key={slot.category.id}
                        style={getSlotCardTintStyle(slot, dark)}
                        className="surface-card h-full rounded-xl p-3 flex flex-col justify-between gap-2 min-w-0"
                      >
                        {/* Row 1: Category Title + Compact Stars & Score */}
                        <div className="flex items-start justify-between gap-2 min-w-0">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold tracking-wide leading-none shrink-0 ${getCoachingGroupPillClass(
                                  slot.category.accent,
                                  dark
                                )}`}
                              >
                                {groupLabel}
                              </span>
                              <h3
                                className="text-[12.5px] font-bold ink-primary truncate"
                                title={`${slot.category.label} · ${slot.category.enLabel}`}
                              >
                                {slot.category.label.includes(" — ")
                                  ? slot.category.label.split(" — ").slice(1).join(" — ")
                                  : slot.category.label}
                              </h3>
                            </div>
                          </div>

                          <div className="shrink-0 flex items-center gap-1.5">
                            {/* 5 Compact Visual Stars */}
                            <div
                              className="flex items-center gap-0.5"
                              aria-label={`Đánh giá ${formatCoachingStars(slot.bestStars)}`}
                            >
                              {[1, 2, 3, 4, 5].map((idx) => {
                                const isFull = slot.bestStars >= idx;
                                const isHalf = !isFull && slot.bestStars >= idx - 0.5;
                                if (isFull) {
                                  return (
                                    <Star
                                      key={idx}
                                      className={`w-3 h-3 shrink-0 ${
                                        dark
                                          ? "text-amber-400 fill-amber-400"
                                          : "text-amber-500 fill-amber-500"
                                      }`}
                                    />
                                  );
                                }
                                if (isHalf) {
                                  return (
                                    <span
                                      key={idx}
                                      className="relative inline-flex w-3 h-3 shrink-0"
                                    >
                                      <Star
                                        className={`w-3 h-3 ${
                                          dark ? "text-white/15" : "text-slate-900/15"
                                        }`}
                                      />
                                      <span className="absolute inset-y-0 left-0 w-1/2 overflow-hidden">
                                        <Star
                                          className={`w-3 h-3 shrink-0 ${
                                            dark
                                              ? "text-amber-400 fill-amber-400"
                                              : "text-amber-500 fill-amber-500"
                                          }`}
                                        />
                                      </span>
                                    </span>
                                  );
                                }
                                return (
                                  <Star
                                    key={idx}
                                    className={`w-3 h-3 shrink-0 ${
                                      dark ? "text-white/15" : "text-slate-900/15"
                                    }`}
                                  />
                                );
                              })}
                            </div>

                            <span
                              className={`px-1.5 py-0.5 rounded-[5px] text-[10px] font-extrabold leading-none tabular-nums ${getSlotStarBadgeClass(
                                slot,
                                dark
                              )}`}
                              title={`Điểm công thức: ${slot.score}/${slot.category.maxScore}`}
                            >
                              {formatCoachingStars(slot.bestStars)}
                            </span>
                            <span className="text-[10px] font-medium ink-muted tabular-nums">
                              {slot.score}/{slot.category.maxScore}
                            </span>
                          </div>
                        </div>

                        {/* Slim Progress Bar */}
                        <div className="h-1 rounded-full surface-well overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${getSlotBarColorClass(
                              slot,
                              dark
                            )}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>

                        {/* Row 2 & 3a: Assigned Coach + Nâng 5★ + 4 Crisp Attribute Chips */}
                        {slot.bestCoach ? (
                          <div className="surface-elevated rounded-lg px-2.5 py-2 space-y-1.5 min-w-0">
                            <div className="flex items-center justify-between gap-2 min-w-0">
                              <div className="min-w-0 flex-1">
                                <button
                                  type="button"
                                  onClick={() => onOpenStaff?.(slot.bestCoach!)}
                                  disabled={!onOpenStaff}
                                  className="text-[12px] font-bold ink-primary hover:text-accent transition truncate block max-w-full text-left cursor-pointer disabled:cursor-default leading-tight"
                                  title="Mở hồ sơ HLV trong Trình chỉnh sửa"
                                >
                                  {slot.bestCoach.name}
                                </button>
                                <div className="flex items-center gap-1 text-[10.5px] ink-muted mt-0.5 min-w-0 leading-tight">
                                  <span className="truncate ink-secondary">
                                    {slot.bestCoach.job || "Huấn luyện viên"}
                                  </span>
                                  <span className="shrink-0">·</span>
                                  <span className="shrink-0 font-semibold tabular-nums ink-primary">
                                    CA {slot.bestCoach.ca > 0 ? slot.bestCoach.ca : "—"}
                                  </span>
                                </div>
                              </div>

                              <div className="shrink-0">
                                {slot.bestStars >= 5 ? (
                                  <span
                                    className={`inline-flex items-center gap-1 px-2 h-6.5 rounded-md text-[10.5px] font-bold whitespace-nowrap ${
                                      dark
                                        ? "bg-emerald-400/18 text-emerald-300"
                                        : "bg-emerald-500/16 text-emerald-700"
                                    }`}
                                  >
                                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                                    <span>Đạt 5★</span>
                                  </span>
                                ) : onOptimizeCoach ? (
                                  <button
                                    type="button"
                                    disabled={
                                      !connected ||
                                      optimizingSlotId !== null ||
                                      optimizingAll ||
                                      massBusy
                                    }
                                    title={
                                      !connected
                                        ? "Chưa kết nối FM27"
                                        : `Nâng chỉ số ${slot.bestCoach.name} để đạt 5★ cho mục ${slot.category.label}`
                                    }
                                    onClick={() => handleOptimizeSlot(slot)}
                                    className={`inline-flex items-center gap-1 h-6.5 px-2 rounded-md text-[10.5px] font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                                      slot.needsUpgrade
                                        ? "btn-primary"
                                        : dark
                                        ? "bg-amber-400/18 text-amber-200 hover:bg-amber-400/26"
                                        : "bg-amber-500/18 text-amber-800 hover:bg-amber-500/26"
                                    }`}
                                  >
                                    {isOptimizingThis ? (
                                      <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                                    ) : (
                                      <Sparkles className="w-3 h-3 shrink-0" />
                                    )}
                                    <span>{isOptimizingThis ? "Đang nâng..." : "Nâng 5★"}</span>
                                  </button>
                                ) : null}
                              </div>
                            </div>

                            {/* Crisp Coaching Attribute Chips */}
                            {attrPills.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1">
                                {attrPills.map((pill) => (
                                  <span
                                    key={`${slot.category.id}-${pill.code}`}
                                    title={`${pill.label}: ${pill.value}/20`}
                                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold leading-none tabular-nums ${getCoachingAttrPillClass(
                                      pill.value,
                                      pill.isCore,
                                      dark
                                    )}`}
                                  >
                                    <span className="opacity-80">{pill.code}</span>
                                    <span className="font-bold">{pill.value}</span>
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="surface-well rounded-lg px-2.5 py-2 text-[11px] ink-muted">
                            Chưa có HLV phù hợp cho hạng mục này.
                          </div>
                        )}

                        {/* Row 3b: Compact Backup Coach Footer */}
                        {slot.runnerUp && (
                          <button
                            type="button"
                            onClick={() => onOpenStaff?.(slot.runnerUp!.coach)}
                            disabled={!onOpenStaff}
                            className="group/runner flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg row-interactive text-left min-w-0 cursor-pointer disabled:cursor-default mt-auto"
                            title="Mở hồ sơ HLV dự bị trong Trình chỉnh sửa"
                          >
                            <div className="flex items-center gap-1 text-[10.5px] min-w-0">
                              <span className="ink-muted shrink-0">Dự bị:</span>
                              <span className="font-semibold ink-secondary group-hover/runner:text-accent transition truncate">
                                {slot.runnerUp.coach.name}
                              </span>
                              <span className="font-bold tabular-nums ink-muted shrink-0">
                                ({formatCoachingStars(slot.runnerUp.stars)})
                              </span>
                            </div>
                            {onOpenStaff && (
                              <ChevronRight className="w-3 h-3 text-[var(--ink-muted)] group-hover/runner:text-[var(--accent)] group-hover/runner:translate-x-0.5 transition shrink-0" />
                            )}
                          </button>
                        )}
                      </article>
                    );
                  })}
                </section>
              )}
            </>
          ) : (
            <>
              {/* Compact Horizontal Metric Strip for Staff */}
              <section className="grid grid-cols-2 md:grid-cols-4 gap-2">
            {[
              {
                label: "Tổng nhân sự",
                value: staffList.length,
                sub: isStaffFiltered
                  ? `Đang lọc ${staffRows.length}`
                  : "BHL & Ban lãnh đạo",
                cls: "ink-primary",
              },
              {
                label: "Ban huấn luyện",
                value: coachingCount,
                sub: "HLV, tuyển trạch & y tế",
                cls: "text-accent",
              },
              {
                label: "Ban lãnh đạo",
                value: boardCount,
                sub: "Chủ tịch & giám đốc",
                cls: dark ? "text-amber-400" : "text-amber-600",
              },
              {
                label: "TB CA nhân sự",
                value: avgStaffCa > 0 ? avgStaffCa : "—",
                sub: "Năng lực trung bình",
                cls: dark ? "text-sky-400" : "text-sky-600",
              },
            ].map((card) => (
              <div
                key={card.label}
                className="surface-card h-full rounded-xl px-3 py-2 flex items-center justify-between gap-2 min-w-0"
              >
                <div className="min-w-0">
                  <div className="text-[11.5px] font-semibold ink-secondary truncate leading-tight">
                    {card.label}
                  </div>
                  <div className="text-[10px] ink-muted truncate mt-0.5 leading-tight">
                    {card.sub}
                  </div>
                </div>
                <div
                  className={`text-lg leading-none font-extrabold tracking-[-0.02em] tabular-nums shrink-0 ${card.cls}`}
                >
                  {card.value}
                </div>
              </div>
            ))}
          </section>

          {/* Unified Compact Staff Search + Role Filter + Sort + Column Picker Toolbar */}
          <section className="surface-card rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {/* Search Input */}
              <div className="surface-well h-8 px-2.5 rounded-lg w-44 lg:w-56 flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                <input
                  value={staffSearch}
                  onChange={(e) => setStaffSearch(e.target.value)}
                  placeholder="Tìm tên, chức vụ, quốc tịch..."
                  className="flex-1 min-w-0 bg-transparent outline-none text-[12px] ink-primary placeholder:opacity-55"
                />
                {staffSearch.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStaffSearch("")}
                    aria-label="Xóa tìm kiếm nhân sự"
                    className="w-4.5 h-4.5 rounded-full flex items-center justify-center btn-ghost cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* Segmented Role Filter */}
              <div className="surface-well p-0.5 rounded-lg inline-flex items-center gap-0.5">
                {(
                  [
                    { id: "all", label: "Tất cả", count: staffList.length },
                    { id: "coaching", label: "BHL", count: coachingCount },
                    { id: "board", label: "BLĐ", count: boardCount },
                  ] as const
                ).map((item) => {
                  const active = staffRoleFilter === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setStaffRoleFilter(item.id)}
                      className={`h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
                        active
                          ? dark
                            ? "surface-elevated ink-primary"
                            : "surface-card ink-primary"
                          : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      <span>{item.label}</span>
                      <span className="text-[10px] opacity-65 tabular-nums">
                        {item.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Staff Quick Sort + Multi-Sort Toggle + Column Picker + Refresh */}
            <div className="flex flex-wrap items-center gap-1.5">
              <div className="surface-well p-0.5 rounded-lg inline-flex items-center gap-0.5">
                {STAFF_SORT_OPTIONS.map((opt) => {
                  const idx = staffSort.getRuleIndex(opt.id);
                  const rule = staffSort.getRule(opt.id);
                  const active = idx >= 0;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      title={sortHeaderTooltip}
                      onClick={(e) => toggleStaffSort(opt.id, e)}
                      className={`h-7 px-2 rounded-[7px] text-[11px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
                        active
                          ? dark
                            ? "surface-elevated text-accent"
                            : "surface-card text-accent"
                          : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      <span>{opt.label}</span>
                      {active && <SortHeaderIndicator ruleIndex={idx} dir={rule?.dir} />}
                    </button>
                  );
                })}
              </div>

              <MultiSortToggleButton sort={staffSort} compact />

              <TableColumnPicker
                columns={staffColumnDefs}
                visibleSet={staffCols.visibleSet}
                onToggle={staffCols.toggleColumn}
                onResetDefaults={staffCols.setDefaults}
                onShowAll={staffCols.showAll}
                onSetMinimal={staffCols.setMinimal}
                visibleCount={staffCols.visibleCount}
                totalCount={staffCols.totalCount}
                dark={dark}
              />

              <button
                type="button"
                onClick={onRefresh}
                disabled={staffLoading || massBusy}
                className="btn-tonal w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer disabled:opacity-60"
                title="Làm mới danh sách nhân sự"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${staffLoading ? "animate-spin" : ""}`}
                />
              </button>
            </div>
          </section>

          {/* Inline Mass Edit Progress Bar (Staff Scope) */}
          {massProgress?.active && (
            <section className="surface-card rounded-xl px-3.5 py-2.5 animate-enter">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />
                  <span className="text-[12px] font-semibold ink-primary truncate">
                    {massProgress.label}
                  </span>
                </div>
                <span className="text-[11.5px] font-bold tabular-nums text-accent shrink-0">
                  {massProgress.current} / {massProgress.total} ({massPct}%)
                </span>
              </div>
              <div className="h-1 rounded-full surface-well overflow-hidden mt-2">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${massPct}%`,
                    backgroundColor: "var(--accent)",
                  }}
                />
              </div>
            </section>
          )}

          {/* Denser Clean Tonal Staff & Board Directory Table */}
          <section className="surface-card rounded-2xl overflow-hidden">
            <MultiSortChainBar sort={staffSort} labels={staffSortLabels} />
            <div
              ref={staffVirtual.containerRef}
              onScroll={staffVirtual.onScroll}
              className={
                staffRows.length > 60
                  ? "overflow-auto max-h-[70vh]"
                  : "overflow-x-auto"
              }
            >
              <table className="w-full text-left">
                <thead className="sticky top-0 z-10">
                  <tr className="surface-elevated text-[10.5px] font-semibold uppercase tracking-[0.04em] ink-muted">
                    {staffSelectable && (
                      <th className="py-2 pl-3 pr-1.5 w-9">
                        <button
                          type="button"
                          onClick={toggleSelectAllFilteredStaff}
                          disabled={staffRows.length === 0 || massBusy || !connected}
                          title={!connected ? "Chưa kết nối FM27" : undefined}
                          aria-label={
                            allFilteredStaffSelected
                              ? "Bỏ chọn tất cả nhân sự đang hiển thị"
                              : "Chọn tất cả nhân sự đang hiển thị"
                          }
                          className={`w-4 h-4 rounded-[5px] flex items-center justify-center transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                            allFilteredStaffSelected
                              ? "bg-accent"
                              : someFilteredStaffSelected
                              ? "bg-accent-soft text-accent"
                              : "bg-[var(--bg-well)] hover:bg-[var(--bg-elevated-hover)]"
                          }`}
                        >
                          {allFilteredStaffSelected ? (
                            <Check className="w-2.5 h-2.5 stroke-[3]" />
                          ) : someFilteredStaffSelected ? (
                            <Minus className="w-2.5 h-2.5 stroke-[3]" />
                          ) : null}
                        </button>
                      </th>
                    )}
                    <th className={`py-2 min-w-[180px] whitespace-nowrap ${staffSelectable ? "px-2.5" : "pl-3.5 pr-2.5"}`}>
                      <button
                        type="button"
                        title={sortHeaderTooltip}
                        onClick={(e) => toggleStaffSort("name", e)}
                        className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                          isStaffColSorted("name")
                            ? "text-accent"
                            : "hover:text-[var(--ink-primary)]"
                        }`}
                      >
                        <span>Nhân sự</span>
                        {renderStaffSortIcon("name")}
                      </button>
                    </th>

                    {showStaffCol("job") && (
                      <th className="py-2 px-2 min-w-[135px] whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("job", e)}
                          className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                            isStaffColSorted("job")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Chức danh</span>
                          {renderStaffSortIcon("job")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("nationality") && (
                      <th className="py-2 px-2 w-28 whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("nationality", e)}
                          className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                            isStaffColSorted("nationality")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Quốc tịch</span>
                          {renderStaffSortIcon("nationality")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("age") && (
                      <th className="py-2 px-2 w-14 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("age", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isStaffColSorted("age")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Tuổi</span>
                          {renderStaffSortIcon("age")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("ca") && (
                      <th className="py-2 px-2 w-14 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("ca", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isStaffColSorted("ca")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>CA</span>
                          {renderStaffSortIcon("ca")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("pa") && (
                      <th className="py-2 px-2 w-14 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("pa", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isStaffColSorted("pa")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>PA</span>
                          {renderStaffSortIcon("pa")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("gap") && (
                      <th className="py-2 px-2 w-16 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("gap", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isStaffColSorted("gap")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Gap</span>
                          {renderStaffSortIcon("gap")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("reputation") && (
                      <th className="py-2 px-2 w-24 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("reputation", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isStaffColSorted("reputation")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Danh tiếng</span>
                          {renderStaffSortIcon("reputation")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("wage") && (
                      <th className="py-2 px-2 w-28 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("wage", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isStaffColSorted("wage")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Lương {wagePeriodSuffix}</span>
                          {renderStaffSortIcon("wage")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("ddm") && (
                      <th
                        className="py-2 px-2 text-right whitespace-nowrap"
                        title="DDM: Quyết tâm · Kỷ luật · Động viên"
                      >
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("ddm", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isStaffColSorted("ddm")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>DDM</span>
                          {renderStaffSortIcon("ddm")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("attacking") && (
                      <th className="py-2 px-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("attacking", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isStaffColSorted("attacking")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Tấn công</span>
                          {renderStaffSortIcon("attacking")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("defending") && (
                      <th className="py-2 px-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("defending", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isStaffColSorted("defending")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Phòng ngự</span>
                          {renderStaffSortIcon("defending")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("tactical") && (
                      <th className="py-2 px-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("tactical", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isStaffColSorted("tactical")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Chiến thuật</span>
                          {renderStaffSortIcon("tactical")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("technical") && (
                      <th className="py-2 px-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("technical", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isStaffColSorted("technical")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Kỹ thuật</span>
                          {renderStaffSortIcon("technical")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("fitness") && (
                      <th className="py-2 px-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("fitness", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isStaffColSorted("fitness")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Thể lực</span>
                          {renderStaffSortIcon("fitness")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("goalkeeping") && (
                      <th className="py-2 px-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("goalkeeping", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isStaffColSorted("goalkeeping")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Thủ môn</span>
                          {renderStaffSortIcon("goalkeeping")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("youngsters") && (
                      <th className="py-2 px-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("youngsters", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isStaffColSorted("youngsters")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Đào tạo trẻ</span>
                          {renderStaffSortIcon("youngsters")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("peopleMgmt") && (
                      <th className="py-2 px-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("peopleMgmt", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isStaffColSorted("peopleMgmt")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Quản lý NS</span>
                          {renderStaffSortIcon("peopleMgmt")}
                        </button>
                      </th>
                    )}

                    {showStaffCol("uid") && (
                      <th className="py-2 px-2 w-24 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleStaffSort("uid", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isStaffColSorted("uid")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>UID</span>
                          {renderStaffSortIcon("uid")}
                        </button>
                      </th>
                    )}

                    <th className="py-2 pr-3 pl-1 w-6" />
                  </tr>
                </thead>

                <tbody>
                  {staffVirtual.topSpacerHeight > 0 && (
                    <tr
                      aria-hidden="true"
                      style={{ height: staffVirtual.topSpacerHeight }}
                    >
                      <td
                        colSpan={staffColSpan}
                        style={{ padding: 0, border: 0 }}
                      />
                    </tr>
                  )}
                  {staffRows
                    .slice(staffVirtual.startIndex, staffVirtual.endIndex)
                    .map((m) => {
                    const effPa = effectivePotential(m.pa);
                    const paBadge = formatPotentialBadge(m.pa);
                    const staffGap =
                      m.ca > 0 && effPa > 0 ? Math.max(0, effPa - m.ca) : null;
                    const ddmStats = getStaffDdmStats(m);
                    const isStaffSelected =
                      staffSelectable && selectedStaffKeys.has(m.refKey);
                    const showJobInSub = !showStaffCol("job");
                    const showNatInSub =
                      !showStaffCol("nationality") && Boolean(m.nationality);
                    const showUidInSub = !showStaffCol("uid");
                    const hasNameSub = showJobInSub || showNatInSub || showUidInSub;
                    return (
                      <tr
                        key={m.refKey}
                        onClick={() => {
                          if (!massBusy) onOpenStaff?.(m);
                        }}
                        className={`group ${
                          massBusy
                            ? "pointer-events-none opacity-60 cursor-wait"
                            : onOpenStaff
                            ? "cursor-pointer"
                            : ""
                        } ${
                          isStaffSelected
                            ? "bg-accent-soft transition-colors"
                            : "row-zebra row-interactive"
                        }`}
                      >
                        {staffSelectable && (
                          <td
                            className="py-1.5 pl-3 pr-1.5"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!massBusy && connected) {
                                toggleSelectOneStaff(m.refKey);
                              }
                            }}
                          >
                            <button
                              type="button"
                              disabled={massBusy || !connected}
                              title={!connected ? "Chưa kết nối FM27" : undefined}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (!massBusy && connected) {
                                  toggleSelectOneStaff(m.refKey);
                                }
                              }}
                              aria-label={`Chọn ${m.name}`}
                              className={`w-4 h-4 rounded-[5px] flex items-center justify-center transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                                isStaffSelected
                                  ? "bg-accent"
                                  : "bg-[var(--bg-well)] group-hover:bg-[var(--bg-elevated)]"
                              }`}
                            >
                              {isStaffSelected && (
                                <Check className="w-2.5 h-2.5 stroke-[3]" />
                              )}
                            </button>
                          </td>
                        )}

                        {/* Name + Board Badge + Compact Contextual Subtitle */}
                        <td className={`py-1.5 ${staffSelectable ? "px-2.5" : "pl-3.5 pr-2.5"}`}>
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="text-[12.5px] font-semibold ink-primary truncate leading-tight max-w-[200px]"
                              title={m.name}
                            >
                              {m.name}
                            </span>
                            {m.isBoard && (
                              <span
                                className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold tracking-wide leading-none shrink-0 ${
                                  dark
                                    ? "bg-amber-400/16 text-amber-300"
                                    : "bg-amber-500/16 text-amber-700"
                                }`}
                              >
                                BLĐ
                              </span>
                            )}
                          </div>
                          {hasNameSub && (
                            <div className="flex items-center gap-1 text-[10.5px] ink-muted mt-0.5 leading-tight">
                              {showJobInSub && (
                                <span className="truncate ink-secondary max-w-[160px]">
                                  {m.job || (m.isBoard ? "Ban lãnh đạo" : "Ban huấn luyện")}
                                </span>
                              )}
                              {showNatInSub && (
                                <span className="truncate max-w-[115px]">
                                  {showJobInSub ? "· " : ""}
                                  {m.nationality}
                                </span>
                              )}
                              {showUidInSub && (
                                <span className="font-mono-code tabular-nums shrink-0">
                                  {showJobInSub || showNatInSub ? "· " : ""}#{m.uid}
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Job */}
                        {showStaffCol("job") && (
                          <td
                            className="py-1.5 px-2 text-[11.5px] ink-secondary truncate max-w-[170px] whitespace-nowrap"
                            title={m.job || (m.isBoard ? "Ban lãnh đạo" : "Ban huấn luyện")}
                          >
                            {m.job || (m.isBoard ? "Ban lãnh đạo" : "Ban huấn luyện")}
                          </td>
                        )}

                        {/* Nationality */}
                        {showStaffCol("nationality") && (
                          <td
                            className="py-1.5 px-2 text-[11.5px] ink-secondary truncate max-w-[125px] whitespace-nowrap"
                            title={m.nationality || undefined}
                          >
                            {m.nationality || "—"}
                          </td>
                        )}

                        {/* Age */}
                        {showStaffCol("age") && (
                          <td className="py-1.5 px-2 text-right text-[12px] tabular-nums ink-secondary whitespace-nowrap">
                            {m.age > 0 ? m.age : "—"}
                          </td>
                        )}

                        {/* CA */}
                        {showStaffCol("ca") && (
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            <span
                              className={`text-[13px] font-bold tabular-nums ${
                                m.ca >= 165
                                  ? "text-accent"
                                  : m.ca >= 140
                                  ? dark
                                    ? "text-sky-400"
                                    : "text-sky-600"
                                  : "ink-primary"
                              }`}
                            >
                              {m.ca > 0 ? m.ca : "—"}
                            </span>
                          </td>
                        )}

                        {/* PA */}
                        {showStaffCol("pa") && (
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            {m.pa === 0 ? (
                              <span className="text-[12px] ink-muted tabular-nums">—</span>
                            ) : paBadge.isDynamic ? (
                              <span
                                title={
                                  paBadge.rangeText
                                    ? `Tiềm năng động: ${paBadge.rangeText} (ước tính ${effPa})`
                                    : `Tiềm năng động ${m.pa}`
                                }
                                className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[11px] font-bold tabular-nums leading-none ${
                                  dark
                                    ? "bg-violet-400/16 text-violet-300"
                                    : "bg-violet-500/14 text-violet-700"
                                }`}
                              >
                                {m.pa}
                              </span>
                            ) : (
                              <span
                                className={`text-[13px] font-semibold tabular-nums ${
                                  dark ? "text-sky-400" : "text-sky-600"
                                }`}
                              >
                                {paBadge.label}
                              </span>
                            )}
                          </td>
                        )}

                        {/* Gap (PA - CA) */}
                        {showStaffCol("gap") && (
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            {staffGap === null ? (
                              <span className="text-[11.5px] ink-muted tabular-nums">—</span>
                            ) : (
                              <span
                                className={`text-[11.5px] font-semibold tabular-nums ${
                                  staffGap > 0 ? "ink-secondary" : "text-accent"
                                }`}
                              >
                                {staffGap > 0 ? `+${staffGap}` : "Max"}
                              </span>
                            )}
                          </td>
                        )}

                        {/* Reputation */}
                        {showStaffCol("reputation") && (
                          <td className="py-1.5 px-2 text-right text-[12px] font-medium tabular-nums ink-secondary whitespace-nowrap">
                            {m.reputation > 0
                              ? m.reputation.toLocaleString("en-US")
                              : "—"}
                          </td>
                        )}

                        {/* Wage */}
                        {showStaffCol("wage") && (
                          <td className="py-1.5 px-2 text-right text-[11.5px] tabular-nums ink-muted whitespace-nowrap">
                            {formatWageByPeriod(
                              m.wage,
                              currencySymbol,
                              activeWagePeriod
                            ) || "—"}
                          </td>
                        )}

                        {/* DDM (Determination · Discipline · Motivating) */}
                        {showStaffCol("ddm") && (
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            {ddmStats ? (
                              <div
                                className="inline-flex items-center justify-end gap-1 font-mono-code tabular-nums"
                                title={`Quyết tâm ${ddmStats.det} · Kỷ luật ${ddmStats.disc} · Động viên ${ddmStats.mot} (TB ${ddmStats.avg.toFixed(1)})`}
                              >
                                <span
                                  className={`px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-bold leading-none ${getCoachingAttrPillClass(
                                    Math.round(ddmStats.avg),
                                    true,
                                    dark
                                  )}`}
                                >
                                  {ddmStats.avg.toFixed(1)}
                                </span>
                                <span className="text-[10.5px] ink-muted">
                                  {ddmStats.det}·{ddmStats.disc}·{ddmStats.mot}
                                </span>
                              </div>
                            ) : (
                              <span className="text-[11.5px] ink-muted">—</span>
                            )}
                          </td>
                        )}

                        {/* Coaching Attribute Columns */}
                        {showStaffCol("attacking") && (
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            {renderStaffCoachingStatCell(
                              getStaffCoachingAttrValue(m, "attacking"),
                              "Tấn công",
                              dark
                            )}
                          </td>
                        )}

                        {showStaffCol("defending") && (
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            {renderStaffCoachingStatCell(
                              getStaffCoachingAttrValue(m, "defending"),
                              "Phòng ngự",
                              dark
                            )}
                          </td>
                        )}

                        {showStaffCol("tactical") && (
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            {renderStaffCoachingStatCell(
                              getStaffCoachingAttrValue(m, "tactical"),
                              "Chiến thuật",
                              dark
                            )}
                          </td>
                        )}

                        {showStaffCol("technical") && (
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            {renderStaffCoachingStatCell(
                              getStaffCoachingAttrValue(m, "technical"),
                              "Kỹ thuật",
                              dark
                            )}
                          </td>
                        )}

                        {showStaffCol("fitness") && (
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            {renderStaffCoachingStatCell(
                              getStaffCoachingAttrValue(m, "fitness"),
                              "Thể lực",
                              dark
                            )}
                          </td>
                        )}

                        {showStaffCol("goalkeeping") && (
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            {renderStaffCoachingStatCell(
                              getStaffCoachingAttrValue(m, "goalkeeping"),
                              "Thủ môn",
                              dark
                            )}
                          </td>
                        )}

                        {showStaffCol("youngsters") && (
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            {renderStaffCoachingStatCell(
                              getStaffCoachingAttrValue(m, "youngsters"),
                              "Đào tạo trẻ",
                              dark
                            )}
                          </td>
                        )}

                        {showStaffCol("peopleMgmt") && (
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            {renderStaffCoachingStatCell(
                              getStaffCoachingAttrValue(m, "peopleMgmt"),
                              "Quản lý NS",
                              dark
                            )}
                          </td>
                        )}

                        {/* UID */}
                        {showStaffCol("uid") && (
                          <td className="py-1.5 px-2 text-right font-mono-code text-[11px] tabular-nums ink-muted whitespace-nowrap">
                            #{m.uid}
                          </td>
                        )}

                        {/* Action Arrow */}
                        <td className="py-1.5 pr-3 pl-1 text-right">
                          {onOpenStaff && (
                            <ChevronRight className="w-3.5 h-3.5 text-[var(--ink-muted)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition inline" />
                          )}
                        </td>
                      </tr>
                    );
                  })}

                  {staffVirtual.bottomSpacerHeight > 0 && (
                    <tr
                      aria-hidden="true"
                      style={{ height: staffVirtual.bottomSpacerHeight }}
                    >
                      <td
                        colSpan={staffColSpan}
                        style={{ padding: 0, border: 0 }}
                      />
                    </tr>
                  )}

                  {/* Empty / Loading / Disconnected States */}
                  {staffRows.length === 0 && (
                    <tr>
                      <td
                        colSpan={staffColSpan}
                        className="py-16 px-6 text-center"
                      >
                        {staffLoading ? (
                          <div className="flex flex-col items-center justify-center gap-2.5">
                            <div className="w-11 h-11 rounded-[14px] surface-elevated flex items-center justify-center">
                              <Loader2 className="w-5 h-5 text-accent animate-spin" />
                            </div>
                            <div className="text-[14px] font-semibold ink-primary">
                              Đang đọc Ban huấn luyện &amp; BLĐ từ FM27...
                            </div>
                            <p className="text-[12px] ink-muted">
                              Đồng bộ danh sách HLV, tuyển trạch viên và ban lãnh đạo CLB.
                            </p>
                          </div>
                        ) : !connected ? (
                          <div className="flex flex-col items-center justify-center gap-2.5">
                            <div
                              className={`w-11 h-11 rounded-[14px] flex items-center justify-center ${
                                dark
                                  ? "bg-rose-400/14 text-rose-300"
                                  : "bg-rose-500/12 text-rose-600"
                              }`}
                            >
                              <WifiOff className="w-5 h-5" />
                            </div>
                            <div className="text-[14px] font-semibold ink-primary">
                              Chưa kết nối FM27
                            </div>
                            <p className="text-[12px] ink-muted max-w-sm">
                              Hãy mở Football Manager 27 và Load Save để tự động kết nối tới{" "}
                              <span className="font-mono-code">127.0.0.1:27027</span>.
                            </p>
                            <button
                              type="button"
                              onClick={onRefresh}
                              className="btn-tonal mt-1 inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[9px] text-[12px] cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              Thử kết nối lại
                            </button>
                          </div>
                        ) : staffList.length === 0 ? (
                          <div className="flex flex-col items-center justify-center gap-2.5">
                            <div
                              className={`w-11 h-11 rounded-[14px] flex items-center justify-center ${
                                dark
                                  ? "bg-amber-400/14 text-amber-300"
                                  : "bg-amber-500/14 text-amber-700"
                              }`}
                            >
                              <Briefcase className="w-5 h-5" />
                            </div>
                            <div className="text-[14px] font-semibold ink-primary">
                              Chưa có dữ liệu Ban huấn luyện &amp; BLĐ
                            </div>
                            <p className="text-[12px] ink-muted max-w-sm">
                              Đảm bảo Save FM27 đã nạp với Bridge v3.0+, sau đó bấm làm mới để đồng bộ nhân sự CLB.
                            </p>
                            <button
                              type="button"
                              onClick={onRefresh}
                              className="btn-tonal mt-1 inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[9px] text-[12px] cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              Làm mới nhân sự
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center justify-center gap-2.5">
                            <div className="w-11 h-11 rounded-[14px] surface-elevated flex items-center justify-center ink-muted">
                              <SearchX className="w-5 h-5" />
                            </div>
                            <div className="text-[14px] font-semibold ink-primary">
                              Không tìm thấy nhân sự phù hợp
                            </div>
                            <p className="text-[12px] ink-muted max-w-sm">
                              {staffSearch.trim()
                                ? `Không có nhân sự nào khớp với "${staffSearch.trim()}" trong bộ lọc hiện tại.`
                                : "Không có nhân sự nào thuộc nhóm đã chọn."}
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                setStaffSearch("");
                                setStaffRoleFilter("all");
                              }}
                              className="btn-tonal mt-1 inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[9px] text-[12px] cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                              Xóa bộ lọc
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Sticky Tonal Floating Action Bar (Staff Mass Edit - Compact 1-Row) */}
          {staffSelectable && selectedStaff.length > 0 && (
            <div className="sticky bottom-4 z-30 flex justify-center pointer-events-none">
              <div className="pointer-events-auto surface-dock rounded-[14px] px-3 py-2 flex flex-wrap items-center justify-center gap-1.5 animate-enter max-w-full">
                {/* Selection Count & Hidden-Selection Safety Indicator */}
                {hiddenSelectedStaffCount > 0 ? (
                  <div className="inline-flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded-[9px] text-[11.5px] font-bold tabular-nums ${
                        dark
                          ? "bg-amber-400/18 text-amber-300"
                          : "bg-amber-500/16 text-amber-800"
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {selectedStaff.length} đã chọn ({hiddenSelectedStaffCount} đang ẩn bởi bộ lọc)
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={massBusy}
                      onClick={keepOnlyVisibleSelectedStaff}
                      className={`inline-flex items-center h-8 px-2.5 rounded-[9px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
                        dark
                          ? "bg-amber-400/12 text-amber-200 hover:bg-amber-400/22"
                          : "bg-amber-500/12 text-amber-800 hover:bg-amber-500/20"
                      }`}
                    >
                      Chỉ chọn đang hiển thị
                    </button>
                  </div>
                ) : (
                  <div className="inline-flex items-center px-2.5 h-8 rounded-[9px] bg-accent-soft text-accent text-[12px] font-bold tabular-nums whitespace-nowrap">
                    <span>Đã chọn {selectedStaff.length} nhân sự</span>
                  </div>
                )}

                {/* Progress Display During Mass Busy */}
                {massBusy && (
                  <div className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-[9px] surface-well text-[11.5px] font-semibold ink-primary tabular-nums max-w-[260px]">
                    <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />
                    <span className="truncate">
                      {massProgress?.active
                        ? `${massProgress.label || "Đang xử lý"} (${massProgress.current}/${massProgress.total} · ${massPct}%)`
                        : "Đang áp dụng thay đổi..."}
                    </span>
                  </div>
                )}

                {/* Grouped Staff Boost Menu (Viewport-Safe Upward Portal) */}
                <div className="relative">
                  <button
                    ref={staffBoostTriggerRef}
                    type="button"
                    disabled={massDisabled}
                    aria-haspopup="menu"
                    aria-expanded={activeStaffDockMenu === "boost"}
                    title={!connected ? "Chưa kết nối FM27" : "Tăng chỉ số và gia hạn hợp đồng hàng loạt"}
                    onClick={() => toggleStaffDockMenu("boost")}
                    className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                      massBusy ? "disabled:cursor-wait" : "disabled:cursor-not-allowed"
                    } ${
                      activeStaffDockMenu === "boost"
                        ? "bg-accent-soft text-accent"
                        : "btn-tonal"
                    }`}
                  >
                    <TrendingUp className="w-3.5 h-3.5 text-accent shrink-0" />
                    <span>Tăng lực</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 ink-muted transition-transform ${
                        activeStaffDockMenu === "boost" ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {activeStaffDockMenu === "boost" &&
                    staffDockPopoverPos &&
                    typeof document !== "undefined" &&
                    createPortal(
                      <div
                        ref={staffDockDropdownRef}
                        role="menu"
                        data-accent={staffPortalAccent}
                        style={{
                          position: "fixed",
                          top: staffDockPopoverPos.top,
                          bottom: staffDockPopoverPos.bottom,
                          left: staffDockPopoverPos.left,
                          right: staffDockPopoverPos.right,
                        }}
                        className="surface-modal w-[260px] max-w-[calc(100vw-2rem)] rounded-2xl p-1.5 z-50 animate-enter"
                      >
                        <div
                          className="overflow-y-auto space-y-0.5"
                          style={{ maxHeight: `${staffDockPopoverPos.maxHeight}px` }}
                        >
                          <div className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                            Tăng lực hàng loạt
                          </div>
                          <button
                            type="button"
                            role="menuitem"
                            disabled={massDisabled}
                            onClick={() =>
                              handleMassEditStaff({ type: "boost_ca_pa", delta: 5 })
                            }
                            className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] ink-primary transition cursor-pointer disabled:opacity-50"
                          >
                            <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                              <TrendingUp className="w-3.5 h-3.5 text-accent shrink-0" />
                              <span>+5 CA/PA</span>
                            </div>
                            <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                              Nâng +5 CA và PA cho nhân sự đã chọn
                            </div>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            disabled={massDisabled}
                            onClick={() => handleMassEditStaff({ type: "pa_190" })}
                            className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] ink-primary transition cursor-pointer disabled:opacity-50"
                          >
                            <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                              <Flame
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  dark ? "text-amber-400" : "text-amber-600"
                                }`}
                              />
                              <span>PA 190+</span>
                            </div>
                            <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                              Đặt tiềm năng tối thiểu 190
                            </div>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            disabled={massDisabled}
                            onClick={() =>
                              handleMassEditStaff({ type: "extend_contract", years: 2 })
                            }
                            className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] ink-primary transition cursor-pointer disabled:opacity-50"
                          >
                            <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                              <CalendarPlus
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  dark ? "text-violet-400" : "text-violet-600"
                                }`}
                              />
                              <span>Gia hạn HĐ +2 năm</span>
                            </div>
                            <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                              Kéo dài hạn hợp đồng thêm 2 năm
                            </div>
                          </button>
                        </div>
                      </div>,
                      document.body
                    )}
                </div>

                {/* Staff Preset Selector Dropdown (Viewport-Safe Upward Portal) */}
                <div className="relative">
                  <button
                    ref={staffPresetTriggerRef}
                    type="button"
                    disabled={massDisabled}
                    aria-haspopup="menu"
                    aria-expanded={activeStaffDockMenu === "preset"}
                    title={!connected ? "Chưa kết nối FM27" : "Áp dụng Preset HLV hàng loạt"}
                    onClick={() => toggleStaffDockMenu("preset")}
                    className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                      massBusy ? "disabled:cursor-wait" : "disabled:cursor-not-allowed"
                    } ${
                      activeStaffDockMenu === "preset"
                        ? "bg-accent-soft text-accent"
                        : "btn-tonal"
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-accent shrink-0" />
                    <span>Áp Preset HLV</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 ink-muted transition-transform ${
                        activeStaffDockMenu === "preset" ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {activeStaffDockMenu === "preset" &&
                    staffDockPopoverPos &&
                    typeof document !== "undefined" &&
                    createPortal(
                      <div
                        ref={staffDockDropdownRef}
                        role="menu"
                        data-accent={staffPortalAccent}
                        style={{
                          position: "fixed",
                          top: staffDockPopoverPos.top,
                          bottom: staffDockPopoverPos.bottom,
                          left: staffDockPopoverPos.left,
                          right: staffDockPopoverPos.right,
                        }}
                        className="surface-modal w-72 max-w-[calc(100vw-2rem)] rounded-2xl p-2 z-50 animate-enter"
                      >
                        <div
                          className="max-h-60 overflow-y-auto space-y-2"
                          style={{
                            maxHeight: `${staffDockPopoverPos.maxHeight}px`,
                          }}
                        >
                          {customStaffPresets.length > 0 && (
                            <div>
                              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ink-muted">
                                Preset HLV cá nhân
                              </div>
                              <div className="space-y-0.5">
                                {customStaffPresets.map((preset) => (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    role="menuitem"
                                    onClick={() =>
                                      handleMassEditStaff({
                                        type: "preset",
                                        preset,
                                      })
                                    }
                                    className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] cursor-pointer"
                                  >
                                    <div className="text-[12.5px] font-semibold ink-primary truncate">
                                      {preset.name}
                                    </div>
                                    {preset.description && (
                                      <div className="text-[11px] ink-muted line-clamp-1 mt-0.5">
                                        {preset.description}
                                      </div>
                                    )}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          {builtInStaffPresets.length > 0 ? (
                            <div>
                              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ink-muted">
                                Preset HLV có sẵn
                              </div>
                              <div className="space-y-0.5">
                                {builtInStaffPresets.map((preset) => (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    role="menuitem"
                                    onClick={() =>
                                      handleMassEditStaff({
                                        type: "preset",
                                        preset,
                                      })
                                    }
                                    className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] cursor-pointer"
                                  >
                                    <div className="text-[12.5px] font-semibold ink-primary truncate">
                                      {preset.name}
                                    </div>
                                    {preset.description && (
                                      <div className="text-[11px] ink-muted line-clamp-1 mt-0.5">
                                        {preset.description}
                                      </div>
                                    )}
                                  </button>
                                ))}
                              </div>
                            </div>
                          ) : customStaffPresets.length === 0 ? (
                            <div className="px-3 py-4 text-center text-[12px] ink-muted">
                              Chưa có Preset HLV nào.
                            </div>
                          ) : null}
                        </div>
                      </div>,
                      document.body
                    )}
                </div>

                {/* Compact Deselect All Staff Button */}
                <button
                  type="button"
                  disabled={massBusy}
                  title="Bỏ chọn tất cả"
                  aria-label="Bỏ chọn tất cả"
                  onClick={() => {
                    setSelectedStaffKeys(new Set());
                    setActiveStaffDockMenu(null);
                  }}
                  className="btn-ghost w-8 h-8 rounded-[9px] inline-flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
            </>
          )}
        </>
      ) : (
        <>
          {/* =================================================================== */}
          {/* PLAYER SQUAD SCOPE (Đội 1 / U21 / U18 / Cho mượn / Học viện)        */}
          {/* =================================================================== */}

          {/* Compact Single-Row Horizontal Metric Strip */}
          <section className="grid grid-cols-2 md:grid-cols-4 gap-2">
            {[
              {
                label: "Tổng quân số",
                value: squad.length,
                sub: isFiltered
                  ? `Đang lọc ${rows.length} cầu thủ`
                  : activeScopeSubtitle,
                cls: "ink-primary",
              },
              {
                label: "TB CA",
                value: avgCa,
                sub: "Năng lực hiện tại",
                cls: "text-accent",
              },
              {
                label: "TB PA",
                value: avgPa,
                sub: "Tiềm năng ước tính",
                cls: dark ? "text-sky-400" : "text-sky-600",
              },
              {
                label: "Tiềm năng 165+",
                value: highPotCount,
                sub: "Gồm PA động (-9..-10)",
                cls: dark ? "text-amber-400" : "text-amber-600",
              },
            ].map((card) => (
              <div
                key={card.label}
                className="surface-card h-full rounded-xl px-3 py-2 flex items-center justify-between gap-2 min-w-0"
              >
                <div className="min-w-0">
                  <div className="text-[11.5px] font-semibold ink-secondary truncate leading-tight">
                    {card.label}
                  </div>
                  <div className="text-[10px] ink-muted truncate mt-0.5 leading-tight">
                    {card.sub}
                  </div>
                </div>
                <div
                  className={`text-lg leading-none font-extrabold tracking-[-0.02em] tabular-nums shrink-0 ${card.cls}`}
                >
                  {card.value}
                </div>
              </div>
            ))}
          </section>

          {/* Collapsible Squad Age & Peak Curve Analytics Card */}
          {squad.length > 0 && (
            <SquadAgeCurveChart
              players={squad}
              dark={dark}
              currencySymbol={currencySymbol}
              onSelectPlayer={onOpenPlayer}
              collapsible
              defaultCollapsed={false}
            />
          )}

          {/* Unified Search + Filter Chips + Team 1-Click Actions Toolbar */}
          <section className="surface-card rounded-xl p-2.5 space-y-2">
            {/* Row 1: Search Input + Team 1-Click Quick Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              {/* Diacritic-insensitive Search Input */}
              <div className="surface-well h-8 px-2.5 rounded-lg flex-1 min-w-[180px] max-w-[270px] flex items-center gap-1.5">
                <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                <input
                  value={search}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Tìm tên, vị trí, quốc tịch, ngôn ngữ..."
                  className="flex-1 min-w-0 bg-transparent outline-none text-[12px] ink-primary placeholder:opacity-55"
                />
                {search.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSearchChange("")}
                    aria-label="Xóa tìm kiếm"
                    className="w-4.5 h-4.5 rounded-full flex items-center justify-center btn-ghost cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {/* Compact Team Quick Actions (1-Click Heal + Grouped Team Menu + Refresh) */}
              <div className="flex flex-wrap items-center gap-1.5">
                {/* 1-Click Daily Action: Heal All Team Injuries */}
                <button
                  type="button"
                  disabled={!connected || isHealingTeam || massBusy}
                  title={!connected ? "Chưa kết nối FM27" : "Chữa chấn thương toàn đội"}
                  onClick={() => {
                    setTeamMenuOpen(false);
                    void handleQuickAction(
                      "TeamRemoveAllInjuries",
                      "team",
                      "Chữa chấn thương toàn đội"
                    );
                  }}
                  className={`btn-tonal inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[11.5px] cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                    isHealingTeam || massBusy
                      ? "disabled:cursor-wait"
                      : "disabled:cursor-not-allowed"
                  }`}
                >
                  {isHealingTeam ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                  ) : (
                    <HeartPulse
                      className={`w-3.5 h-3.5 shrink-0 ${
                        dark ? "text-emerald-400" : "text-emerald-600"
                      }`}
                    />
                  )}
                  <span>Chữa chấn thương</span>
                </button>

                {/* Grouped Team Actions Dropdown */}
                <div ref={teamMenuRef} className="relative">
                  <button
                    type="button"
                    disabled={!connected || massBusy}
                    aria-haspopup="menu"
                    aria-expanded={teamMenuOpen}
                    title={!connected ? "Chưa kết nối FM27" : "Các lệnh nhanh toàn đội"}
                    onClick={() => {
                      if (!connected || massBusy) return;
                      setTeamMenuOpen((o) => !o);
                    }}
                    className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[11.5px] transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                      massBusy ? "disabled:cursor-wait" : "disabled:cursor-not-allowed"
                    } ${
                      teamMenuOpen
                        ? "bg-accent-soft text-accent font-semibold"
                        : "btn-tonal"
                    }`}
                  >
                    {isAnyTeamMenuActionRunning ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
                    )}
                    <span>Lệnh đội</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 ink-muted transition-transform ${
                        teamMenuOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {teamMenuOpen && connected && (
                    <div
                      role="menu"
                      className="surface-modal absolute right-0 top-9.5 z-40 w-[248px] max-w-[calc(100vw-2rem)] rounded-2xl p-1.5 animate-enter"
                    >
                      <div className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                        Lệnh toàn đội
                      </div>
                      <div className="space-y-0.5">
                        {teamMenuActions.map((item) => {
                          const Icon = item.icon;
                          const isRunning = Boolean(runningActions[item.action]);
                          return (
                            <button
                              key={item.action}
                              type="button"
                              role="menuitem"
                              disabled={!connected || isRunning || massBusy}
                              onClick={() => {
                                setTeamMenuOpen(false);
                                void handleQuickAction(item.action, "team", item.toastLabel);
                              }}
                              className={`w-full text-left px-2.5 py-2 rounded-[10px] row-interactive ink-primary transition cursor-pointer disabled:opacity-50 ${
                                isRunning || massBusy
                                  ? "disabled:cursor-wait"
                                  : "disabled:cursor-not-allowed"
                              }`}
                            >
                              <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                                {isRunning ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                                ) : (
                                  <Icon className={`w-3.5 h-3.5 shrink-0 ${item.iconCls}`} />
                                )}
                                <span className="truncate">{item.label}</span>
                              </div>
                              <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                                {item.subtitle}
                              </div>
                            </button>
                          );
                        })}

                        {onOpenBulkEditPlayers && (
                          <button
                            type="button"
                            role="menuitem"
                            disabled={!connected || massBusy || squad.length === 0}
                            onClick={() => {
                              setTeamMenuOpen(false);
                              onOpenBulkEditPlayers(rows.length > 0 ? rows : squad);
                            }}
                            className={`w-full text-left px-2.5 py-2 rounded-[10px] row-interactive ink-primary transition cursor-pointer disabled:opacity-50 ${
                              massBusy
                                ? "disabled:cursor-wait"
                                : "disabled:cursor-not-allowed"
                            }`}
                          >
                            <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                              <Sparkles className="w-3.5 h-3.5 shrink-0 text-accent" />
                              <span className="truncate">Sửa nâng cao cả đội...</span>
                            </div>
                            <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                              Mass Edit 2.0: Áp Preset hàng loạt, lọc điều kiện &amp; Dry-Run
                            </div>
                          </button>
                        )}

                        <button
                          type="button"
                          role="menuitem"
                          disabled={!connected || massBusy || squad.length === 0}
                          onClick={() => {
                            setTeamMenuOpen(false);
                            setBulkLanguageModal({
                              open: true,
                              defaultScope: "all",
                            });
                          }}
                          className={`w-full text-left px-2.5 py-2 rounded-[10px] row-interactive ink-primary transition cursor-pointer disabled:opacity-50 ${
                            massBusy
                              ? "disabled:cursor-wait"
                              : "disabled:cursor-not-allowed"
                          }`}
                        >
                          <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                            <Languages className="w-3.5 h-3.5 shrink-0 text-accent" />
                            <span className="truncate">Học ngôn ngữ cả đội...</span>
                          </div>
                          <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                            Thêm ngôn ngữ hàng loạt cho đội hình hiện tại
                          </div>
                        </button>

                        <div className="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider ink-muted">
                          Đăng ký, Số áo &amp; Tập luyện
                        </div>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={!connected || massBusy}
                          onClick={() => {
                            setTeamMenuOpen(false);
                            void handleQuickAction(
                              "TeamContainerAllowSquadRegistrationAnytime",
                              "club",
                              "Mở khóa Đăng ký đội hình mọi lúc"
                            );
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-[10px] row-interactive ink-primary text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Đăng ký đội hình mọi lúc
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={!connected || massBusy}
                          onClick={() => {
                            setTeamMenuOpen(false);
                            void handleQuickAction(
                              "TeamContainerAllowSquadNumbersAnytime",
                              "club",
                              "Mở khóa Đổi số áo mọi lúc"
                            );
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-[10px] row-interactive ink-primary text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Đổi số áo mọi lúc
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={!connected || massBusy}
                          onClick={() => {
                            setTeamMenuOpen(false);
                            void bridgeApi.runTrainingAction("recommended_intensity");
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-[10px] row-interactive ink-primary text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Tối ưu cường độ tập luyện
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={!connected || massBusy}
                          onClick={() => {
                            setTeamMenuOpen(false);
                            void bridgeApi.runTrainingAction("auto_training_focus");
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-[10px] row-interactive ink-primary text-[11.5px] font-semibold cursor-pointer disabled:opacity-50"
                        >
                          Tự động chọn Focus tập cá nhân
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Role Weight Editor Button (FM-Arena Meta) */}
                {onOpenRoleWeightEditor && (
                  <button
                    type="button"
                    onClick={onOpenRoleWeightEditor}
                    title={
                      customWeightProfile
                        ? `Hồ sơ trọng số đang dùng: ${customWeightProfile.name} — Nhấn để chỉnh sửa`
                        : "Tùy chỉnh trọng số FM-Arena Meta theo vai trò"
                    }
                    className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                      customWeightProfile
                        ? "bg-accent-soft text-accent"
                        : "btn-tonal"
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                    <span>Trọng số Meta</span>
                    {customWeightProfile && (
                      <span className="max-w-[84px] truncate text-[10px] opacity-85 font-medium">
                        · {customWeightProfile.name}
                      </span>
                    )}
                  </button>
                )}

                {/* Multi-Sort Toggle */}
                <MultiSortToggleButton sort={playerSort} />

                {/* Column Picker */}
                <TableColumnPicker
                  columns={playerColumnDefs}
                  visibleSet={playerCols.visibleSet}
                  onToggle={playerCols.toggleColumn}
                  onResetDefaults={playerCols.setDefaults}
                  onShowAll={playerCols.showAll}
                  onSetMinimal={playerCols.setMinimal}
                  visibleCount={playerCols.visibleCount}
                  totalCount={playerCols.totalCount}
                  dark={dark}
                />

                {/* Compact Refresh */}
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={loading || massBusy}
                  className="btn-tonal w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-60"
                  title="Làm mới đội hình"
                  aria-label="Làm mới đội hình"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
                </button>
              </div>
            </div>

            {/* Row 2: Segmented Tier + Position + Injury Filter Chips + Language Filter */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="surface-well p-0.5 rounded-lg inline-flex flex-wrap items-center gap-0.5">
                  {TIER_FILTERS.map((t) => {
                    const active = quickRoleFilter === "none" && tier === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setQuickRoleFilter("none");
                          onTierChange(t.id);
                        }}
                        className={`h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center ${
                          active
                            ? dark
                              ? "surface-elevated ink-primary"
                              : "surface-card ink-primary"
                            : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                        }`}
                      >
                        {t.label}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => {
                      const next = quickRoleFilter === "gk" ? "none" : "gk";
                      setQuickRoleFilter(next);
                      if (next !== "none" && tier !== "all") onTierChange("all");
                    }}
                    className={`h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center ${
                      quickRoleFilter === "gk"
                        ? dark
                          ? "surface-elevated text-amber-300"
                          : "surface-card text-amber-700"
                        : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    Thủ môn
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const next = quickRoleFilter === "outfield" ? "none" : "outfield";
                      setQuickRoleFilter(next);
                      if (next !== "none" && tier !== "all") onTierChange("all");
                    }}
                    className={`h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center ${
                      quickRoleFilter === "outfield"
                        ? dark
                          ? "surface-elevated ink-primary"
                          : "surface-card ink-primary"
                        : "text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]"
                    }`}
                  >
                    Cầu thủ sân
                  </button>

                  {injuredCount > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        const next = quickRoleFilter === "injured" ? "none" : "injured";
                        setQuickRoleFilter(next);
                        if (next !== "none" && tier !== "all") onTierChange("all");
                      }}
                      className={`h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
                        quickRoleFilter === "injured"
                          ? dark
                            ? "bg-rose-400/20 text-rose-300"
                            : "bg-rose-500/18 text-rose-700"
                          : dark
                          ? "text-rose-300/85 hover:text-rose-300"
                          : "text-rose-600/90 hover:text-rose-700"
                      }`}
                    >
                      <HeartPulse className="w-3 h-3 shrink-0" />
                      <span>Chấn thương</span>
                      <span className="text-[10px] font-bold tabular-nums opacity-85">
                        {injuredCount}
                      </span>
                    </button>
                  )}
                </div>

                {/* Compact Spoken Language Filter Dropdown */}
                <div
                  className={`h-8 px-2 rounded-lg inline-flex items-center gap-1.5 transition ${
                    languageFilter
                      ? "bg-accent-soft text-accent"
                      : "surface-well ink-secondary"
                  }`}
                  title="Lọc cầu thủ theo ngôn ngữ đang nói"
                >
                  <Languages className="w-3.5 h-3.5 shrink-0 opacity-85" />
                  <select
                    aria-label="Lọc theo ngôn ngữ"
                    value={languageFilter}
                    onChange={(e) => setLanguageFilter(e.target.value)}
                    disabled={languageFilterOptions.length === 0 && !languageFilter}
                    className={`bg-transparent outline-none text-[11.5px] font-semibold cursor-pointer max-w-[165px] truncate disabled:opacity-55 disabled:cursor-not-allowed ${
                      languageFilter ? "text-accent" : "ink-primary"
                    }`}
                  >
                    <option value="">Ngôn ngữ: Tất cả</option>
                    {languageFilterOptions.map((langName) => (
                      <option key={langName} value={langName}>
                        {langName}
                      </option>
                    ))}
                  </select>
                  {languageFilter && (
                    <button
                      type="button"
                      onClick={() => setLanguageFilter("")}
                      aria-label="Xóa lọc ngôn ngữ"
                      className="w-4 h-4 rounded-full flex items-center justify-center btn-ghost cursor-pointer shrink-0"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  )}
                </div>

                {onOpenInjuryDictionary && (
                  <button
                    type="button"
                    onClick={() => onOpenInjuryDictionary()}
                    title="Tra cứu danh mục chấn thương, khung ngày nghỉ và mức độ tái phát từ FM27"
                    className="btn-tonal inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-[11.5px] font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <BookOpen
                      className={`w-3.5 h-3.5 shrink-0 ${
                        dark ? "text-rose-300" : "text-rose-600"
                      }`}
                    />
                    <span>Từ điển chấn thương</span>
                  </button>
                )}
              </div>

              {isFiltered && (
                <div className="flex items-center gap-1.5 text-[11px] ink-muted tabular-nums">
                  <span>
                    Hiển thị <strong className="ink-primary">{rows.length}</strong>/{squad.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onSearchChange("");
                      onTierChange("all");
                      setQuickRoleFilter("none");
                      setLanguageFilter("");
                    }}
                    className="btn-ghost h-8 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                    Xóa lọc
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Inline Mass Edit Progress Bar */}
          {massProgress?.active && (
            <section className="surface-card rounded-xl px-3.5 py-2.5 animate-enter">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />
                  <span className="text-[12px] font-semibold ink-primary truncate">
                    {massProgress.label}
                  </span>
                </div>
                <span className="text-[11.5px] font-bold tabular-nums text-accent shrink-0">
                  {massProgress.current} / {massProgress.total} ({massPct}%)
                </span>
              </div>
              <div className="h-1 rounded-full surface-well overflow-hidden mt-2">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${massPct}%`,
                    backgroundColor: "var(--accent)",
                  }}
                />
              </div>
            </section>
          )}

          {/* Denser Crisp Player Table */}
          <section className="surface-card rounded-2xl overflow-hidden">
            <MultiSortChainBar sort={playerSort} labels={playerSortLabels} />
            <div
              ref={playerVirtual.containerRef}
              onScroll={playerVirtual.onScroll}
              className={
                rows.length > 60
                  ? "overflow-auto max-h-[70vh]"
                  : "overflow-x-auto"
              }
            >
              <table className="w-full text-left">
                <thead className="sticky top-0 z-10">
                  <tr className="surface-elevated text-[10.5px] font-semibold uppercase tracking-[0.04em] ink-muted">
                    <th className="py-2 pl-3 pr-1.5 w-9">
                      <button
                        type="button"
                        onClick={toggleSelectAllFiltered}
                        disabled={rows.length === 0 || massBusy}
                        aria-label={
                          allFilteredSelected
                            ? "Bỏ chọn tất cả cầu thủ đang hiển thị"
                            : "Chọn tất cả cầu thủ đang hiển thị"
                        }
                        className={`w-4 h-4 rounded-[5px] flex items-center justify-center transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                          allFilteredSelected
                            ? "bg-accent"
                            : someFilteredSelected
                            ? "bg-accent-soft text-accent"
                            : "bg-[var(--bg-well)] hover:bg-[var(--bg-elevated-hover)]"
                        }`}
                      >
                        {allFilteredSelected ? (
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        ) : someFilteredSelected ? (
                          <Minus className="w-2.5 h-2.5 stroke-[3]" />
                        ) : null}
                      </button>
                    </th>

                    {showPlayerCol("squadNumber") && (
                      <th className="py-2 px-1.5 w-10 whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("squadNumber", e)}
                          className={`group/sort inline-flex items-center gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("squadNumber")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>#</span>
                          {renderSortIcon("squadNumber")}
                        </button>
                      </th>
                    )}

                    <th className="py-2 px-2.5 min-w-[205px] whitespace-nowrap">
                      <button
                        type="button"
                        title={sortHeaderTooltip}
                        onClick={(e) => toggleSort("name", e)}
                        className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                          isPlayerColSorted("name")
                            ? "text-accent"
                            : "hover:text-[var(--ink-primary)]"
                        }`}
                      >
                        <span>Cầu thủ</span>
                        {renderSortIcon("name")}
                      </button>
                    </th>

                    {showPlayerCol("position") && (
                      <th className="py-2 px-2 whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("position", e)}
                          className={`group/sort inline-flex items-center gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("position")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Vị trí</span>
                          {renderSortIcon("position")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("nationality") && (
                      <th className="py-2 px-2 whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("nationality", e)}
                          className={`group/sort inline-flex items-center gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("nationality")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Quốc tịch</span>
                          {renderSortIcon("nationality")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("languages") && (
                      <th className="py-2 px-2 whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("languages", e)}
                          className={`group/sort inline-flex items-center gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("languages")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Ngôn ngữ</span>
                          {renderSortIcon("languages")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("age") && (
                      <th className="py-2 px-1.5 w-12 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("age", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("age")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Tuổi</span>
                          {renderSortIcon("age")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("height") && (
                      <th className="py-2 px-2 w-20 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("height", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("height")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Chiều cao</span>
                          {renderSortIcon("height")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("ca") && (
                      <th className="py-2 px-1.5 w-13 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("ca", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("ca")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>CA</span>
                          {renderSortIcon("ca")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("pa") && (
                      <th className="py-2 px-1.5 w-14 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("pa", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("pa")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>PA</span>
                          {renderSortIcon("pa")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("metaScore") && (
                      <th className="py-2 px-1.5 w-16 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={
                            customWeightProfile
                              ? `FM-Arena Meta (${customWeightProfile.name}) · ${sortHeaderTooltip}`
                              : `FM-Arena Meta Score · ${sortHeaderTooltip}`
                          }
                          onClick={(e) => toggleSort("metaScore", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("metaScore")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Meta</span>
                          {renderSortIcon("metaScore")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("gap") && (
                      <th className="py-2 px-2 w-24 whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("gap", e)}
                          className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                            isPlayerColSorted("gap")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Phát triển</span>
                          {renderSortIcon("gap")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("reputation") && (
                      <th className="py-2 px-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("reputation", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("reputation")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Danh tiếng</span>
                          {renderSortIcon("reputation")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("value") && (
                      <th className="py-2 px-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("value", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("value")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Giá trị</span>
                          {renderSortIcon("value")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("fitness") && (
                      <th className="py-2 px-2 w-28 whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("fitness", e)}
                          className={`group/sort inline-flex items-center gap-1 cursor-pointer transition ${
                            isPlayerColSorted("fitness")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Thể lực</span>
                          {renderSortIcon("fitness")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("morale") && (
                      <th className="py-2 px-2 whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("morale", e)}
                          className={`group/sort inline-flex items-center gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("morale")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Tinh thần</span>
                          {renderSortIcon("morale")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("sharpness") && (
                      <th className="py-2 px-2 whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("sharpness", e)}
                          className={`group/sort inline-flex items-center gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("sharpness")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Độ bén</span>
                          {renderSortIcon("sharpness")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("fatigue") && (
                      <th className="py-2 px-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("fatigue", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("fatigue")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Mệt mỏi</span>
                          {renderSortIcon("fatigue")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("status") && (
                      <th className="py-2 px-2 whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("status", e)}
                          className={`group/sort inline-flex items-center gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("status")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Tình trạng</span>
                          {renderSortIcon("status")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("wageContract") && (
                      <th className="py-2 px-2 min-w-[110px] text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("wageContract", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("wageContract")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Lương {wagePeriodSuffix} · HĐ</span>
                          {renderSortIcon("wageContract")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("wage") && (
                      <th className="py-2 px-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("wage", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("wage")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Lương {wagePeriodSuffix}</span>
                          {renderSortIcon("wage")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("contractExpiry") && (
                      <th className="py-2 px-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("contractExpiry", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("contractExpiry")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>Hạn HĐ</span>
                          {renderSortIcon("contractExpiry")}
                        </button>
                      </th>
                    )}

                    {showPlayerCol("uid") && (
                      <th className="py-2 px-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          title={sortHeaderTooltip}
                          onClick={(e) => toggleSort("uid", e)}
                          className={`group/sort inline-flex items-center justify-end gap-0.5 cursor-pointer transition ${
                            isPlayerColSorted("uid")
                              ? "text-accent"
                              : "hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <span>UID</span>
                          {renderSortIcon("uid")}
                        </button>
                      </th>
                    )}

                    <th className="py-2 pr-3 pl-1 w-6" />
                  </tr>
                </thead>

                <tbody>
                  {playerVirtual.topSpacerHeight > 0 && (
                    <tr
                      aria-hidden="true"
                      style={{ height: playerVirtual.topSpacerHeight }}
                    >
                      <td
                        colSpan={squadColSpan}
                        style={{ padding: 0, border: 0 }}
                      />
                    </tr>
                  )}
                  {rows
                    .slice(playerVirtual.startIndex, playerVirtual.endIndex)
                    .map((p) => {
                    const effPa = effectivePotential(p.pa);
                    const paBadge = formatPotentialBadge(p.pa);
                    const gap = Math.max(0, effPa - p.ca);
                    const caWidth = Math.min(100, Math.max(0, (p.ca / 200) * 100));
                    const paWidth = Math.min(100, Math.max(0, (effPa / 200) * 100));
                    const isSelected = selectedKeys.has(p.refKey);
                    const posLine = getPositionLine(p.position, p.isGoalkeeper);
                    const injured = isPlayerInjured(p);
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
                      ? buildSquadInjuryTooltip(
                          p.injuryText,
                          matchedInjury,
                          Boolean(onOpenInjuryDictionary)
                        )
                      : "";
                    const suspended =
                      typeof p.suspensions === "number" && p.suspensions > 0;
                    const isZeroFitnessSentinel =
                      (p.condition ?? 0) <= 0 &&
                      (p.sharpness ?? 0) <= 0 &&
                      !p.moraleText?.trim();
                    const condPct = isZeroFitnessSentinel
                      ? null
                      : normalizeFitnessPct(p.condition);
                    const sharpPct = isZeroFitnessSentinel
                      ? null
                      : normalizeFitnessPct(p.sharpness);
                    const formattedWage = formatWageByPeriod(
                      p.wage,
                      currencySymbol,
                      activeWagePeriod
                    );
                    const contractExp = formatContractDate(p.contractExpiry);
                    const safeValueStr =
                      typeof p.value === "string"
                        ? p.value.trim()
                        : p.value != null
                        ? String(p.value)
                        : "";

                    return (
                      <tr
                        key={p.refKey}
                        onClick={() => {
                          if (!massBusy) onOpenPlayer(p);
                        }}
                        className={`group ${
                          massBusy
                            ? "pointer-events-none opacity-60 cursor-wait"
                            : "cursor-pointer"
                        } ${
                          isSelected
                            ? "bg-accent-soft transition-colors"
                            : "row-zebra row-interactive"
                        }`}
                      >
                        {/* Multi-select Checkbox */}
                        <td
                          className="py-1.5 pl-3 pr-1.5"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!massBusy) toggleSelectOne(p.refKey);
                          }}
                        >
                          <button
                            type="button"
                            disabled={massBusy}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!massBusy) toggleSelectOne(p.refKey);
                            }}
                            aria-label={`Chọn ${p.name}`}
                            className={`w-4 h-4 rounded-[5px] flex items-center justify-center transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                              isSelected
                                ? "bg-accent"
                                : "bg-[var(--bg-well)] group-hover:bg-[var(--bg-elevated)]"
                            }`}
                          >
                            {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                          </button>
                        </td>

                        {/* Squad Number (Inline Editable) */}
                        {showPlayerCol("squadNumber") && (
                          <td
                            className="py-1.5 px-1.5 text-[11.5px] font-semibold tabular-nums ink-secondary whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {editingNumberRefKey === p.refKey ? (
                              <input
                                type="number"
                                min={1}
                                max={99}
                                autoFocus
                                value={editingNumberDraft}
                                onChange={(e) => setEditingNumberDraft(e.target.value)}
                                onBlur={() => void commitSquadNumberEdit(p)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    void commitSquadNumberEdit(p);
                                  } else if (e.key === "Escape") {
                                    setEditingNumberRefKey(null);
                                  }
                                }}
                                className="w-10 h-6 surface-well rounded-md px-1 text-center text-[11px] font-bold ink-primary outline-none tabular-nums"
                              />
                            ) : (
                              <button
                                type="button"
                                disabled={!connected || savingNumberRefKey === p.refKey}
                                title={connected ? "Bấm để đổi số áo (1-99)" : undefined}
                                onClick={() => {
                                  setEditingNumberRefKey(p.refKey);
                                  setEditingNumberDraft(
                                    p.squadNumber > 0 ? String(p.squadNumber) : ""
                                  );
                                }}
                                className="min-w-[24px] h-6 px-1 rounded-md hover:surface-elevated hover:text-accent transition inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                              >
                                {savingNumberRefKey === p.refKey ? (
                                  <Loader2 className="w-3 h-3 animate-spin text-accent" />
                                ) : p.squadNumber > 0 ? (
                                  p.squadNumber
                                ) : (
                                  "—"
                                )}
                              </button>
                            )}
                          </td>
                        )}

                        {/* Player Identity + Position + Status Micro-Pills */}
                        <td className="py-1.5 px-2.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <GameAvatar
                              uid={p.uid}
                              refKey={p.refKey}
                              name={p.name}
                              kind="person"
                              size="xs"
                              dark={dark}
                              enabled={connected}
                            />
                            <span
                              className="text-[12.5px] font-semibold ink-primary truncate leading-tight max-w-[155px]"
                              title={p.name}
                            >
                              {p.name}
                            </span>

                            {p.position && (
                              <span
                                className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold tracking-tight leading-none shrink-0 ${getPositionBadgeClass(
                                  posLine,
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
                                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 cursor-pointer transition hover:brightness-115 ${injuryToneCls}`}
                                  >
                                    <HeartPulse className="w-2.5 h-2.5 shrink-0" />
                                    <span>CT</span>
                                    {injurySeverity && (
                                      <span className="opacity-85">
                                        · {injurySeverity.label}
                                      </span>
                                    )}
                                  </button>
                                ) : (
                                  <span
                                    title={injuryTooltip}
                                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 ${injuryToneCls}`}
                                  >
                                    <HeartPulse className="w-2.5 h-2.5 shrink-0" />
                                    <span>CT</span>
                                    {injurySeverity && (
                                      <span className="opacity-85">
                                        · {injurySeverity.label}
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

                            {suspended && (
                              <span
                                title={`Đang bị treo giò (${p.suspensions} trận)`}
                                className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 ${
                                  dark
                                    ? "bg-amber-400/16 text-amber-300"
                                    : "bg-amber-500/15 text-amber-700"
                                }`}
                              >
                                <Ban className="w-2.5 h-2.5 shrink-0" />
                                TG
                              </span>
                            )}

                            {p.isLoanIn && (
                              <span
                                title="Cầu thủ đang mượn về CLB"
                                className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 ${
                                  dark
                                    ? "bg-sky-400/16 text-sky-300"
                                    : "bg-sky-500/15 text-sky-700"
                                }`}
                              >
                                Mượn
                              </span>
                            )}

                            {effPa >= 170 && (
                              <span
                                title={
                                  paBadge.isDynamic && paBadge.rangeText
                                    ? `PA động ${paBadge.label}`
                                    : undefined
                                }
                                className="px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold bg-accent-soft text-accent tabular-nums leading-none shrink-0"
                              >
                                PA {paBadge.isDynamic ? p.pa : effPa}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1 text-[10px] ink-muted tabular-nums mt-0.5 leading-tight">
                            <span className="font-mono-code">#{p.uid}</span>
                            {p.nationality && (
                              <span className="truncate">· {p.nationality}</span>
                            )}
                            {!showPlayerCol("height") && p.height > 0 && (
                              <span className="shrink-0">
                                · {formatHeightByUnit(p.height, activeHeightUnit)}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Standalone Position */}
                        {showPlayerCol("position") && (
                          <td className="py-1.5 px-2 whitespace-nowrap">
                            {p.position ? (
                              <span
                                className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] font-bold tracking-tight leading-none ${getPositionBadgeClass(
                                  posLine,
                                  dark
                                )}`}
                              >
                                {p.position}
                              </span>
                            ) : (
                              <span className="text-[11.5px] ink-muted">—</span>
                            )}
                          </td>
                        )}

                        {/* Standalone Nationality */}
                        {showPlayerCol("nationality") && (
                          <td
                            className="py-1.5 px-2 text-[11.5px] ink-secondary truncate max-w-[125px] whitespace-nowrap"
                            title={p.nationality || undefined}
                          >
                            {p.nationality || "—"}
                          </td>
                        )}

                        {/* Standalone Spoken Languages */}
                        {showPlayerCol("languages") && (() => {
                          const sortedLangs = sortSpokenLanguages(
                            effectivePersonLanguagesMap[p.refKey]
                          );
                          const spokenLangs = sortedLangs.filter(
                            (l) => !l.cannotSpeak
                          );
                          const visibleLangs = spokenLangs.slice(0, 2);
                          const extraCount = spokenLangs.length - visibleLangs.length;
                          const allTooltip = sortedLangs
                            .map((l) =>
                              l.cannotSpeak
                                ? `${l.name} (${formatProficiencyLabel(l.proficiency, true)})`
                                : `${l.name} (${formatProficiencyLabel(l.proficiency, false)} · ${l.proficiency}/10)`
                            )
                            .join(" · ");

                          return (
                            <td
                              className="py-1.5 px-2 whitespace-nowrap"
                              title={allTooltip || undefined}
                            >
                              {spokenLangs.length === 0 ? (
                                <span className="text-[11.5px] ink-muted">—</span>
                              ) : (
                                <div className="inline-flex items-center gap-1 max-w-[220px]">
                                  {visibleLangs.map((lang) => {
                                    const isFilterMatch =
                                      Boolean(languageFilter) &&
                                      matchesSpokenLanguage([lang], languageFilter);
                                    const pillCls = isFilterMatch
                                      ? "bg-accent-soft text-accent"
                                      : lang.proficiency >= 10
                                      ? dark
                                        ? "bg-emerald-400/16 text-emerald-300"
                                        : "bg-emerald-500/15 text-emerald-700"
                                      : lang.proficiency >= 7
                                      ? dark
                                        ? "bg-sky-400/16 text-sky-300"
                                        : "bg-sky-500/14 text-sky-700"
                                      : "surface-well ink-secondary";
                                    return (
                                      <span
                                        key={`${lang.refKey || lang.dbIndex}-${lang.name}`}
                                        title={`${lang.name} — ${formatProficiencyLabel(
                                          lang.proficiency,
                                          lang.cannotSpeak
                                        )} (${lang.proficiency}/10)`}
                                        className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold leading-none max-w-[92px] truncate ${pillCls}`}
                                      >
                                        {lang.name}
                                      </span>
                                    );
                                  })}
                                  {extraCount > 0 && (
                                    <span
                                      title={allTooltip}
                                      className="inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] font-bold leading-none tabular-nums surface-elevated ink-secondary shrink-0"
                                    >
                                      +{extraCount}
                                    </span>
                                  )}
                                </div>
                              )}
                            </td>
                          );
                        })()}

                        {/* Age */}
                        {showPlayerCol("age") && (
                          <td className="py-1.5 px-1.5 text-right text-[12px] font-medium tabular-nums ink-secondary whitespace-nowrap">
                            {typeof p.age === "number" && p.age > 0 ? p.age : "—"}
                          </td>
                        )}

                        {/* Standalone Height */}
                        {showPlayerCol("height") && (
                          <td className="py-1.5 px-2 text-right text-[11.5px] tabular-nums ink-secondary whitespace-nowrap">
                            {formatHeightByUnit(p.height, activeHeightUnit)}
                          </td>
                        )}

                        {/* CA */}
                        {showPlayerCol("ca") && (
                          <td className="py-1.5 px-1.5 text-right whitespace-nowrap">
                            <span
                              className={`text-[13px] font-bold tabular-nums ${
                                p.ca >= 165
                                  ? "text-accent"
                                  : p.ca >= 145
                                  ? dark
                                    ? "text-sky-400"
                                    : "text-sky-600"
                                  : "ink-primary"
                              }`}
                            >
                              {p.ca}
                            </span>
                          </td>
                        )}

                        {/* PA (Negative Dynamic PA Aware) */}
                        {showPlayerCol("pa") && (
                          <td className="py-1.5 px-1.5 text-right whitespace-nowrap">
                            {paBadge.isDynamic ? (
                              <span
                                title={
                                  paBadge.rangeText
                                    ? `Tiềm năng động: ${paBadge.rangeText} (ước tính ${effPa})`
                                    : `Tiềm năng động ${p.pa}`
                                }
                                className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[11px] font-bold tabular-nums leading-none ${
                                  dark
                                    ? "bg-violet-400/16 text-violet-300"
                                    : "bg-violet-500/14 text-violet-700"
                                }`}
                              >
                                {p.pa}
                              </span>
                            ) : (
                              <span
                                className={`text-[13px] font-semibold tabular-nums ${
                                  dark ? "text-sky-400" : "text-sky-600"
                                }`}
                              >
                                {paBadge.label}
                              </span>
                            )}
                          </td>
                        )}

                        {/* FM-Arena Meta Score */}
                        {showPlayerCol("metaScore") && (() => {
                          const metaRes = playerMetaScoreMap.get(p.refKey);
                          const displayScore = metaRes
                            ? customWeightProfile && metaRes.customScore !== undefined
                              ? metaRes.customScore
                              : metaRes.metaScore
                            : null;
                          const verdictCls = metaRes
                            ? getMetaVerdictBadgeClass(metaRes.verdict, dark)
                            : dark
                            ? "bg-white/[0.06] text-slate-400"
                            : "bg-slate-900/[0.06] text-slate-500";
                          const metaTooltip = metaRes
                            ? [
                                `FM-Arena Meta: ${metaRes.metaScore.toFixed(1)}/100 (${metaRes.verdictLabel})`,
                                customWeightProfile && metaRes.customScore !== undefined
                                  ? `Hồ sơ "${customWeightProfile.name}": ${metaRes.customScore.toFixed(1)}/100`
                                  : null,
                                `Thể chất: ${metaRes.physicalIndex.toFixed(1)} · So với CA: ${
                                  metaRes.efficiencyGap >= 0 ? "+" : ""
                                }${metaRes.efficiencyGap.toFixed(1)}`,
                                metaRes.isEstimated
                                  ? "Ước tính từ CA/PA/Tuổi (mở hồ sơ cầu thủ để tính theo đủ chỉ số)"
                                  : null,
                              ]
                                .filter(Boolean)
                                .join("\n")
                            : "Chưa đủ dữ liệu tính Meta";
                          return (
                            <td className="py-1.5 px-1.5 text-right whitespace-nowrap">
                              {displayScore !== null ? (
                                <span
                                  title={metaTooltip}
                                  className={`inline-flex items-center justify-center px-1.5 py-0.5 rounded-[5px] text-[11px] font-bold tabular-nums leading-none ${verdictCls}`}
                                >
                                  {displayScore.toFixed(1)}
                                </span>
                              ) : (
                                <span className="text-[11.5px] ink-muted">—</span>
                              )}
                            </td>
                          );
                        })()}

                        {/* Development Dual Bar */}
                        {showPlayerCol("gap") && (
                          <td className="py-1.5 px-2 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <div className="flex-1 h-[4px] rounded-full surface-well overflow-hidden relative min-w-[44px]">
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
                                      ? `PA động ${paBadge.label}`
                                      : `PA động ${p.pa}`
                                  }
                                  className={`px-1 py-0.5 rounded-[4px] text-[9.5px] font-semibold whitespace-nowrap leading-none shrink-0 ${
                                    dark
                                      ? "bg-violet-400/14 text-violet-300"
                                      : "bg-violet-500/12 text-violet-700"
                                  }`}
                                >
                                  Động
                                </span>
                              ) : (
                                <span
                                  className={`text-[11px] font-semibold tabular-nums w-8 text-right shrink-0 ${
                                    gap > 0 ? "ink-secondary" : "text-accent"
                                  }`}
                                >
                                  {gap > 0 ? `+${gap}` : "Max"}
                                </span>
                              )}
                            </div>
                          </td>
                        )}

                        {/* Standalone Reputation */}
                        {showPlayerCol("reputation") && (
                          <td className="py-1.5 px-2 text-right text-[11.5px] font-medium tabular-nums ink-secondary whitespace-nowrap">
                            {p.reputation && p.reputation > 0
                              ? p.reputation.toLocaleString("en-US")
                              : "—"}
                          </td>
                        )}

                        {/* Standalone Market Value */}
                        {showPlayerCol("value") && (
                          <td className="py-1.5 px-2 text-right text-[11.5px] font-medium tabular-nums ink-secondary whitespace-nowrap">
                            {safeValueStr || "—"}
                          </td>
                        )}

                        {/* Single-Row Fitness Cell: [Condition Progress Bar] + [Sharpness Circle Ring] + Rich Hover Tooltip */}
                        {showPlayerCol("fitness") && (
                          <td className="py-1.5 px-2 whitespace-nowrap">
                            {isZeroFitnessSentinel ||
                            (condPct === null && sharpPct === null) ? (
                              <span
                                className="text-[11.5px] ink-muted"
                                title="Thể lực không khả dụng"
                              >
                                —
                              </span>
                            ) : (
                              <FitnessCompactCell
                                playerName={p.name}
                                condPct={condPct}
                                sharpPct={sharpPct}
                                fatigue={p.fatigue}
                                injured={injured}
                                injuryText={p.injuryText}
                                matchedInjury={matchedInjury}
                                dark={dark}
                              />
                            )}
                          </td>
                        )}

                        {/* Dedicated Morale Column */}
                        {showPlayerCol("morale") && (
                          <td className="py-1.5 px-2 whitespace-nowrap">
                            {p.moraleText?.trim() ? (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-[6px] text-[10.5px] font-semibold leading-none ${getMoraleToneClass(
                                  p.moraleText,
                                  p.morale,
                                  dark
                                )}`}
                                title={
                                  typeof p.morale === "number" && p.morale > 0
                                    ? `Tinh thần: ${p.moraleText} (${p.morale}/20)`
                                    : `Tinh thần: ${p.moraleText}`
                                }
                              >
                                {p.moraleText}
                              </span>
                            ) : typeof p.morale === "number" && p.morale > 0 ? (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-[6px] text-[10.5px] font-semibold tabular-nums leading-none ${getMoraleToneClass(
                                  undefined,
                                  p.morale,
                                  dark
                                )}`}
                              >
                                {p.morale}/20
                              </span>
                            ) : (
                              <span className="text-[11.5px] ink-muted">—</span>
                            )}
                          </td>
                        )}

                        {/* Standalone Sharpness */}
                        {showPlayerCol("sharpness") && (
                          <td className="py-1.5 px-2 whitespace-nowrap">
                            {sharpPct !== null ? (
                              <div
                                className="inline-flex items-center gap-1.5"
                                title={`Độ bén trận đấu: ${sharpPct}%`}
                              >
                                <div className="w-9 h-[3.5px] rounded-full surface-well overflow-hidden shrink-0">
                                  <div
                                    className={`h-full rounded-full ${getSharpnessBarClass(
                                      sharpPct,
                                      dark
                                    )}`}
                                    style={{ width: `${sharpPct}%` }}
                                  />
                                </div>
                                <span className="text-[11px] font-semibold tabular-nums ink-primary leading-none">
                                  {sharpPct}%
                                </span>
                              </div>
                            ) : (
                              <span className="text-[11.5px] ink-muted">—</span>
                            )}
                          </td>
                        )}

                        {/* Standalone Fatigue (Smart Inverse Color) */}
                        {showPlayerCol("fatigue") && (
                          <td className="py-1.5 px-2 text-right whitespace-nowrap">
                            {typeof p.fatigue === "number" &&
                            Number.isFinite(p.fatigue) ? (
                              <span
                                title={`Mệt mỏi: ${p.fatigue}`}
                                className={`text-[11.5px] font-semibold tabular-nums ${
                                  p.fatigue <= 150
                                    ? dark
                                      ? "text-emerald-400"
                                      : "text-emerald-600"
                                    : p.fatigue >= 500
                                    ? dark
                                      ? "text-rose-400"
                                      : "text-rose-600"
                                    : p.fatigue >= 300
                                    ? dark
                                      ? "text-amber-400"
                                      : "text-amber-600"
                                    : "ink-secondary"
                                }`}
                              >
                                {p.fatigue}
                              </span>
                            ) : (
                              <span className="text-[11.5px] ink-muted">—</span>
                            )}
                          </td>
                        )}

                        {/* Standalone Status */}
                        {showPlayerCol("status") && (
                          <td className="py-1.5 px-2 whitespace-nowrap">
                            {injured || suspended || p.isLoanIn ? (
                              <div className="inline-flex items-center gap-1">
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
                                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold leading-none max-w-[160px] cursor-pointer transition hover:brightness-115 ${injuryToneCls}`}
                                      >
                                        <HeartPulse className="w-2.5 h-2.5 shrink-0" />
                                        <span className="truncate">
                                          {p.injuryText?.trim() || "CT"}
                                        </span>
                                        {injuryDaysRange && injuryDaysRange !== "—" && (
                                          <span className="opacity-85 tabular-nums shrink-0">
                                            · {injuryDaysRange}
                                          </span>
                                        )}
                                      </button>
                                    ) : (
                                      <span
                                        title={injuryTooltip}
                                        className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold leading-none max-w-[160px] ${injuryToneCls}`}
                                      >
                                        <HeartPulse className="w-2.5 h-2.5 shrink-0" />
                                        <span className="truncate">
                                          {p.injuryText?.trim() || "CT"}
                                        </span>
                                        {injuryDaysRange && injuryDaysRange !== "—" && (
                                          <span className="opacity-85 tabular-nums shrink-0">
                                            · {injuryDaysRange}
                                          </span>
                                        )}
                                      </span>
                                    )}
                                    {matchedInjury?.isRecurring && (
                                      <span
                                        title={`Chấn thương dễ tái phát (${matchedInjury.name})`}
                                        className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold leading-none shrink-0 ${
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
                                {suspended && (
                                  <span
                                    title={`Đang bị treo giò (${p.suspensions} trận)`}
                                    className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold leading-none ${
                                      dark
                                        ? "bg-amber-400/16 text-amber-300"
                                        : "bg-amber-500/15 text-amber-700"
                                    }`}
                                  >
                                    <Ban className="w-2.5 h-2.5 shrink-0" />
                                    <span>Treo {p.suspensions}t</span>
                                  </span>
                                )}
                                {p.isLoanIn && (
                                  <span
                                    title="Cầu thủ đang mượn về CLB"
                                    className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold leading-none ${
                                      dark
                                        ? "bg-sky-400/16 text-sky-300"
                                        : "bg-sky-500/15 text-sky-700"
                                    }`}
                                  >
                                    Mượn
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11px] ink-muted">Sẵn sàng</span>
                            )}
                          </td>
                        )}

                        {/* Combined Wage / Contract Expiry */}
                        {showPlayerCol("wageContract") && (
                          <td className="py-1.5 px-2 text-right">
                            {formattedWage || contractExp ? (
                              <div
                                className="tabular-nums leading-tight"
                                title={
                                  safeValueStr
                                    ? `Giá trị ước tính: ${safeValueStr}`
                                    : undefined
                                }
                              >
                                <div className="text-[11px] font-medium ink-secondary whitespace-nowrap">
                                  {formattedWage || "—"}
                                </div>
                                {contractExp && (
                                  <div className="text-[10px] ink-muted whitespace-nowrap mt-0.5">
                                    {contractExp}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-[11.5px] ink-muted">—</span>
                            )}
                          </td>
                        )}

                        {/* Standalone Weekly Wage */}
                        {showPlayerCol("wage") && (
                          <td className="py-1.5 px-2 text-right text-[11.5px] font-medium tabular-nums ink-secondary whitespace-nowrap">
                            {formattedWage || "—"}
                          </td>
                        )}

                        {/* Standalone Contract Expiry */}
                        {showPlayerCol("contractExpiry") && (
                          <td className="py-1.5 px-2 text-right text-[11.5px] tabular-nums ink-muted whitespace-nowrap">
                            {contractExp || "—"}
                          </td>
                        )}

                        {/* Standalone UID */}
                        {showPlayerCol("uid") && (
                          <td className="py-1.5 px-2 text-right font-mono-code text-[11px] tabular-nums ink-muted whitespace-nowrap">
                            #{p.uid}
                          </td>
                        )}

                        {/* Action Arrow */}
                        <td className="py-1.5 pr-3 pl-1 text-right">
                          <ChevronRight className="w-3.5 h-3.5 text-[var(--ink-muted)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition inline" />
                        </td>
                      </tr>
                    );
                  })}

                  {playerVirtual.bottomSpacerHeight > 0 && (
                    <tr
                      aria-hidden="true"
                      style={{ height: playerVirtual.bottomSpacerHeight }}
                    >
                      <td
                        colSpan={squadColSpan}
                        style={{ padding: 0, border: 0 }}
                      />
                    </tr>
                  )}

                  {/* Empty States: Loading vs Disconnected vs Empty Squad vs 0 Search Matches */}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={squadColSpan} className="py-16 px-6 text-center">
                        {loading ? (
                          <div className="flex flex-col items-center justify-center gap-2.5">
                            <div className="w-11 h-11 rounded-[14px] surface-elevated flex items-center justify-center">
                              <Loader2 className="w-5 h-5 text-accent animate-spin" />
                            </div>
                            <div className="text-[14px] font-semibold ink-primary">
                              Đang đọc đội hình từ FM27...
                            </div>
                            <p className="text-[12px] ink-muted">
                              Đồng bộ danh sách cầu thủ trực tiếp từ bộ nhớ game.
                            </p>
                          </div>
                        ) : !connected ? (
                          <div className="flex flex-col items-center justify-center gap-2.5">
                            <div
                              className={`w-11 h-11 rounded-[14px] flex items-center justify-center ${
                                dark
                                  ? "bg-rose-400/14 text-rose-300"
                                  : "bg-rose-500/12 text-rose-600"
                              }`}
                            >
                              <WifiOff className="w-5 h-5" />
                            </div>
                            <div className="text-[14px] font-semibold ink-primary">
                              Chưa kết nối FM27
                            </div>
                            <p className="text-[12px] ink-muted max-w-sm">
                              Hãy mở Football Manager 27 và Load Save để tự động kết nối tới{" "}
                              <span className="font-mono-code">127.0.0.1:27027</span>.
                            </p>
                            <button
                              type="button"
                              onClick={onRefresh}
                              className="btn-tonal mt-1 inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[9px] text-[12px] cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              Thử kết nối lại
                            </button>
                          </div>
                        ) : squad.length === 0 ? (
                          <div className="flex flex-col items-center justify-center gap-2.5">
                            <div
                              className={`w-11 h-11 rounded-[14px] flex items-center justify-center ${
                                dark
                                  ? "bg-amber-400/14 text-amber-300"
                                  : "bg-amber-500/14 text-amber-700"
                              }`}
                            >
                              <Users className="w-5 h-5" />
                            </div>
                            <div className="text-[14px] font-semibold ink-primary">
                              {currentScope.scope === "loaned"
                                ? "Không có cầu thủ nào đang cho mượn"
                                : currentScope.scope === "youth"
                                ? "Không có cầu thủ trẻ nào trong Học viện"
                                : (currentScope.teamIndex ?? 0) >= 1
                                ? "Đội này hiện chưa có cầu thủ"
                                : "Chưa có dữ liệu đội hình"}
                            </div>
                            <p className="text-[12px] ink-muted max-w-sm">
                              {currentScope.scope === "loaned"
                                ? "CLB hiện không có cầu thủ nào đang thi đấu theo dạng cho mượn ở đội bóng khác."
                                : currentScope.scope === "youth"
                                ? "Hiện chưa có ứng viên học viện trẻ nào trong danh sách tuyển sinh của CLB."
                                : (currentScope.teamIndex ?? 0) >= 1
                                ? `${activeScopeSubtitle} hiện chưa có cầu thủ nào trong danh sách đăng ký.`
                                : "Chưa có dữ liệu đội hình — Đảm bảo bạn đã nạp Save trong FM27, sau đó bấm làm mới để tải danh sách cầu thủ."}
                            </p>
                            <button
                              type="button"
                              onClick={onRefresh}
                              className="btn-tonal mt-1 inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[9px] text-[12px] cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              Làm mới đội hình
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-col items-center justify-center gap-2.5">
                            <div className="w-11 h-11 rounded-[14px] surface-elevated flex items-center justify-center ink-muted">
                              <SearchX className="w-5 h-5" />
                            </div>
                            <div className="text-[14px] font-semibold ink-primary">
                              Không tìm thấy cầu thủ phù hợp
                            </div>
                            <p className="text-[12px] ink-muted max-w-sm">
                              {search.trim()
                                ? `Không có cầu thủ nào khớp với "${search.trim()}" trong bộ lọc hiện tại.`
                                : "Không có cầu thủ nào đạt điều kiện của bộ lọc hiện tại."}
                            </p>
                            <button
                              type="button"
                              onClick={() => {
                                onSearchChange("");
                                onTierChange("all");
                                setQuickRoleFilter("none");
                                setLanguageFilter("");
                              }}
                              className="btn-tonal mt-1 inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[9px] text-[12px] cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                              Xóa bộ lọc
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Sticky Tonal Floating Action Bar (Mass Edit & Compare - Compact 1-Row) */}
          {selectedPlayers.length > 0 && (
            <div className="sticky bottom-4 z-30 flex justify-center pointer-events-none">
              <div className="pointer-events-auto surface-dock rounded-[14px] px-3 py-2 flex flex-wrap items-center justify-center gap-1.5 animate-enter max-w-full">
                {/* Selection Count & Hidden-Selection Safety Indicator */}
                {hiddenSelectedCount > 0 ? (
                  <div className="inline-flex flex-wrap items-center gap-1.5">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded-[9px] text-[11.5px] font-bold tabular-nums ${
                        dark
                          ? "bg-amber-400/18 text-amber-300"
                          : "bg-amber-500/16 text-amber-800"
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        {selectedPlayers.length} đã chọn ({hiddenSelectedCount} đang ẩn bởi bộ lọc)
                      </span>
                    </span>
                    <button
                      type="button"
                      disabled={massBusy}
                      onClick={keepOnlyVisibleSelected}
                      className={`inline-flex items-center h-8 px-2.5 rounded-[9px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed ${
                        dark
                          ? "bg-amber-400/12 text-amber-200 hover:bg-amber-400/22"
                          : "bg-amber-500/12 text-amber-800 hover:bg-amber-500/20"
                      }`}
                    >
                      Chỉ chọn đang hiển thị
                    </button>
                  </div>
                ) : (
                  <div className="inline-flex items-center px-2.5 h-8 rounded-[9px] bg-accent-soft text-accent text-[12px] font-bold tabular-nums whitespace-nowrap">
                    <span>Đã chọn {selectedPlayers.length} cầu thủ</span>
                  </div>
                )}

                {/* Compare Button (exact 2 selected; tooltip on 3+) */}
                {onOpenBulkEditPlayers && (
                  <button
                    type="button"
                    disabled={massDisabled}
                    onClick={() => {
                      setActivePlayerDockMenu(null);
                      onOpenBulkEditPlayers(selectedPlayers);
                    }}
                    title="Mở Bulk Edit Studio (Mass Edit 2.0: Áp Preset hàng loạt, Dry-Run, Sửa chỉ số chọn lọc, Clone, Mẫu)"
                    className="bg-accent-soft text-accent inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[9px] text-[12px] font-bold whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>Sửa nâng cao</span>
                  </button>
                )}

                {onAddPlayersToBasket && (
                  <button
                    type="button"
                    disabled={massDisabled}
                    onClick={() => {
                      setActivePlayerDockMenu(null);
                      onAddPlayersToBasket(selectedPlayers);
                    }}
                    title="Thêm các cầu thủ đang chọn vào Giỏ xuyên tìm kiếm (Selected Basket)"
                    className="btn-tonal inline-flex items-center gap-1 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <span>+ Giỏ</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={massDisabled}
                  onClick={() => {
                    setActivePlayerDockMenu(null);
                    setBulkLanguageModal({ open: true, defaultScope: "selected" });
                  }}
                  title={
                    !connected
                      ? "Chưa kết nối FM27"
                      : `Thêm ngôn ngữ cho ${selectedPlayers.length} cầu thủ đang chọn`
                  }
                  className="btn-tonal inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  <Languages className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>Học ngôn ngữ</span>
                </button>

                {selectedPlayers.length >= 2 && (
                  <button
                    type="button"
                    disabled={massBusy || !canCompare}
                    onClick={() => {
                      if (canCompare && !massBusy) {
                        setActivePlayerDockMenu(null);
                        onComparePlayers(selectedPlayers);
                      }
                    }}
                    title={
                      canCompare
                        ? "So sánh trực diện 2 cầu thủ đã chọn"
                        : "Chọn đúng 2 cầu thủ để so sánh"
                    }
                    className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[9px] text-[12px] whitespace-nowrap ${
                      canCompare
                        ? "btn-primary cursor-pointer disabled:opacity-60"
                        : "btn-tonal opacity-50 cursor-not-allowed"
                    }`}
                  >
                    <GitCompareArrows className="w-3.5 h-3.5 shrink-0" />
                    <span>So sánh</span>
                  </button>
                )}

                {/* Grouped Boost Menu (Viewport-Safe Upward Portal) */}
                <div className="relative">
                  <button
                    ref={playerBoostTriggerRef}
                    type="button"
                    disabled={massDisabled}
                    aria-haspopup="menu"
                    aria-expanded={activePlayerDockMenu === "boost"}
                    title={!connected ? "Chưa kết nối FM27" : "Tăng chỉ số và gia hạn hợp đồng hàng loạt"}
                    onClick={() => togglePlayerDockMenu("boost")}
                    className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                      massBusy ? "disabled:cursor-wait" : "disabled:cursor-not-allowed"
                    } ${
                      activePlayerDockMenu === "boost"
                        ? "bg-accent-soft text-accent"
                        : "btn-tonal"
                    }`}
                  >
                    <TrendingUp className="w-3.5 h-3.5 text-accent shrink-0" />
                    <span>Tăng lực</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 ink-muted transition-transform ${
                        activePlayerDockMenu === "boost" ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {activePlayerDockMenu === "boost" &&
                    playerDockPopoverPos &&
                    typeof document !== "undefined" &&
                    createPortal(
                      <div
                        ref={playerDockDropdownRef}
                        role="menu"
                        data-accent={portalAccent}
                        style={{
                          position: "fixed",
                          top: playerDockPopoverPos.top,
                          bottom: playerDockPopoverPos.bottom,
                          left: playerDockPopoverPos.left,
                          right: playerDockPopoverPos.right,
                        }}
                        className="surface-modal w-[260px] max-w-[calc(100vw-2rem)] rounded-2xl p-1.5 z-50 animate-enter"
                      >
                        <div
                          className="overflow-y-auto space-y-0.5"
                          style={{ maxHeight: `${playerDockPopoverPos.maxHeight}px` }}
                        >
                          <div className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                            Tăng lực hàng loạt
                          </div>
                          <button
                            type="button"
                            role="menuitem"
                            disabled={massDisabled}
                            onClick={() =>
                              handleMassEdit({ type: "boost_ca_pa", delta: 5 })
                            }
                            className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] ink-primary transition cursor-pointer disabled:opacity-50"
                          >
                            <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                              <TrendingUp className="w-3.5 h-3.5 text-accent shrink-0" />
                              <span>+5 CA/PA</span>
                            </div>
                            <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                              Nâng +5 CA và PA cho cầu thủ đã chọn
                            </div>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            disabled={massDisabled}
                            onClick={() => handleMassEdit({ type: "pa_190" })}
                            className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] ink-primary transition cursor-pointer disabled:opacity-50"
                          >
                            <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                              <Flame
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  dark ? "text-amber-400" : "text-amber-600"
                                }`}
                              />
                              <span>PA 190+</span>
                            </div>
                            <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                              Đặt tiềm năng tối thiểu 190
                            </div>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            disabled={massDisabled}
                            onClick={() =>
                              handleMassEdit({ type: "extend_contract", years: 2 })
                            }
                            className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] ink-primary transition cursor-pointer disabled:opacity-50"
                          >
                            <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                              <CalendarPlus
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  dark ? "text-violet-400" : "text-violet-600"
                                }`}
                              />
                              <span>Gia hạn HĐ +2 năm</span>
                            </div>
                            <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                              Kéo dài hạn hợp đồng thêm 2 năm
                            </div>
                          </button>
                        </div>
                      </div>,
                      document.body
                    )}
                </div>

                {/* Grouped Recovery & Discipline Menu (Viewport-Safe Upward Portal) */}
                <div className="relative">
                  <button
                    ref={playerRecoveryTriggerRef}
                    type="button"
                    disabled={massDisabled}
                    aria-haspopup="menu"
                    aria-expanded={activePlayerDockMenu === "recovery"}
                    title={!connected ? "Chưa kết nối FM27" : "Hồi phục thể lực, chữa chấn thương và gỡ thẻ"}
                    onClick={() => togglePlayerDockMenu("recovery")}
                    className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                      massBusy ? "disabled:cursor-wait" : "disabled:cursor-not-allowed"
                    } ${
                      activePlayerDockMenu === "recovery"
                        ? "bg-accent-soft text-accent"
                        : "btn-tonal"
                    }`}
                  >
                    <HeartPulse
                      className={`w-3.5 h-3.5 shrink-0 ${
                        dark ? "text-emerald-400" : "text-emerald-600"
                      }`}
                    />
                    <span>Hồi phục</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 ink-muted transition-transform ${
                        activePlayerDockMenu === "recovery" ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {activePlayerDockMenu === "recovery" &&
                    playerDockPopoverPos &&
                    typeof document !== "undefined" &&
                    createPortal(
                      <div
                        ref={playerDockDropdownRef}
                        role="menu"
                        data-accent={portalAccent}
                        style={{
                          position: "fixed",
                          top: playerDockPopoverPos.top,
                          bottom: playerDockPopoverPos.bottom,
                          left: playerDockPopoverPos.left,
                          right: playerDockPopoverPos.right,
                        }}
                        className="surface-modal w-[260px] max-w-[calc(100vw-2rem)] rounded-2xl p-1.5 z-50 animate-enter"
                      >
                        <div
                          className="overflow-y-auto space-y-0.5"
                          style={{ maxHeight: `${playerDockPopoverPos.maxHeight}px` }}
                        >
                          <div className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                            Hồi phục &amp; Kỷ luật
                          </div>
                          <button
                            type="button"
                            role="menuitem"
                            disabled={massDisabled}
                            onClick={() => handleMassEdit({ type: "peak_fitness" })}
                            className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] ink-primary transition cursor-pointer disabled:opacity-50"
                          >
                            <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                              <Zap
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  dark ? "text-sky-400" : "text-sky-600"
                                }`}
                              />
                              <span>Max Thể lực</span>
                            </div>
                            <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                              Đẩy Condition &amp; Sharpness lên 100%
                            </div>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            disabled={massDisabled}
                            onClick={() => handleMassEdit({ type: "heal_injuries" })}
                            className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] ink-primary transition cursor-pointer disabled:opacity-50"
                          >
                            <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                              <HeartPulse
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  dark ? "text-emerald-400" : "text-emerald-600"
                                }`}
                              />
                              <span>Chữa chấn thương</span>
                            </div>
                            <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                              Xóa sạch mọi chấn thương hiện tại
                            </div>
                          </button>

                          <button
                            type="button"
                            role="menuitem"
                            disabled={massDisabled}
                            onClick={() => handleMassEdit({ type: "remove_bans" })}
                            className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] ink-primary transition cursor-pointer disabled:opacity-50"
                          >
                            <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                              <Ban
                                className={`w-3.5 h-3.5 shrink-0 ${
                                  dark ? "text-amber-400" : "text-amber-600"
                                }`}
                              />
                              <span>Gỡ thẻ</span>
                            </div>
                            <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                              Xóa án treo giò và thẻ phạt
                            </div>
                          </button>

                          <div className="px-2.5 pt-2 pb-1 text-[10px] font-semibold uppercase tracking-wider ink-muted">
                            Native &amp; RAM Turbo
                          </div>
                          <button
                            type="button"
                            role="menuitem"
                            disabled={massDisabled || quickBulkBusy !== null}
                            onClick={() => {
                              setActivePlayerDockMenu(null);
                              void runSquadSelectedNative("praise_perf");
                            }}
                            className="row-interactive w-full text-left px-2.5 py-1.5 rounded-[10px] ink-primary transition cursor-pointer disabled:opacity-50"
                          >
                            <div className="flex items-center gap-1.5 text-[11.5px] font-semibold">
                              <Smile className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                              <span>Khen Phong độ đã chọn</span>
                            </div>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            disabled={massDisabled || quickBulkBusy !== null}
                            onClick={() => {
                              setActivePlayerDockMenu(null);
                              void runSquadSelectedNative("praise_train");
                            }}
                            className="row-interactive w-full text-left px-2.5 py-1.5 rounded-[10px] ink-primary transition cursor-pointer disabled:opacity-50"
                          >
                            <div className="flex items-center gap-1.5 text-[11.5px] font-semibold">
                              <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                              <span>Khen Tập luyện đã chọn</span>
                            </div>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            disabled={massDisabled || quickBulkBusy !== null}
                            onClick={() => {
                              setActivePlayerDockMenu(null);
                              void runSquadSelectedNative("instant_scout");
                            }}
                            className="row-interactive w-full text-left px-2.5 py-1.5 rounded-[10px] ink-primary transition cursor-pointer disabled:opacity-50"
                          >
                            <div className="flex items-center gap-1.5 text-[11.5px] font-semibold">
                              <Search className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                              <span>Instant Scout 100%</span>
                            </div>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            disabled={massDisabled || quickBulkBusy !== null}
                            onClick={() => {
                              setActivePlayerDockMenu(null);
                              void runSquadSelectedNative("planner");
                            }}
                            className="row-interactive w-full text-left px-2.5 py-1.5 rounded-[10px] ink-primary transition cursor-pointer disabled:opacity-50"
                          >
                            <div className="flex items-center gap-1.5 text-[11.5px] font-semibold">
                              <Users className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                              <span>Thêm vào Squad Planner CLB</span>
                            </div>
                          </button>
                          <button
                            type="button"
                            role="menuitem"
                            disabled={massDisabled || quickBulkBusy !== null}
                            onClick={() => {
                              setActivePlayerDockMenu(null);
                              void runSquadSelectedNative("rejuvenate_2y");
                            }}
                            className="row-interactive w-full text-left px-2.5 py-1.5 rounded-[10px] ink-primary transition cursor-pointer disabled:opacity-50"
                          >
                            <div className="flex items-center gap-1.5 text-[11.5px] font-semibold">
                              <CalendarPlus className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                              <span>Trẻ hóa -2 tuổi (RAM 1ms)</span>
                            </div>
                          </button>
                        </div>
                      </div>,
                      document.body
                    )}
                </div>

                {quickBulkMsg && (
                  <span className="text-[11px] font-semibold text-accent px-2 py-1 rounded-lg bg-accent-soft truncate max-w-[260px]">
                    {quickBulkMsg}
                  </span>
                )}

                {/* Player Preset Selector Dropdown (Viewport-Safe Upward Portal) */}
                <div className="relative">
                  <button
                    ref={presetTriggerRef}
                    type="button"
                    disabled={massDisabled}
                    aria-haspopup="menu"
                    aria-expanded={activePlayerDockMenu === "preset"}
                    title={!connected ? "Chưa kết nối FM27" : "Áp dụng Preset cầu thủ hàng loạt"}
                    onClick={() => togglePlayerDockMenu("preset")}
                    className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                      massBusy ? "disabled:cursor-wait" : "disabled:cursor-not-allowed"
                    } ${
                      activePlayerDockMenu === "preset"
                        ? "bg-accent-soft text-accent"
                        : "btn-tonal"
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-accent shrink-0" />
                    <span>Áp Preset</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 ink-muted transition-transform ${
                        activePlayerDockMenu === "preset" ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {activePlayerDockMenu === "preset" &&
                    playerDockPopoverPos &&
                    typeof document !== "undefined" &&
                    createPortal(
                      <div
                        ref={playerDockDropdownRef}
                        role="menu"
                        data-accent={portalAccent}
                        style={{
                          position: "fixed",
                          top: playerDockPopoverPos.top,
                          bottom: playerDockPopoverPos.bottom,
                          left: playerDockPopoverPos.left,
                          right: playerDockPopoverPos.right,
                        }}
                        className="surface-modal w-72 max-w-[calc(100vw-2rem)] rounded-2xl p-2 z-50 animate-enter"
                      >
                        <div
                          className="max-h-60 overflow-y-auto space-y-2"
                          style={{ maxHeight: `${playerDockPopoverPos.maxHeight}px` }}
                        >
                          {customPlayerPresets.length > 0 && (
                            <div>
                              <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ink-muted">
                                Preset cá nhân
                              </div>
                              <div className="space-y-0.5">
                                {customPlayerPresets.map((preset) => (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    role="menuitem"
                                    onClick={() =>
                                      handleMassEdit({ type: "preset", preset })
                                    }
                                    className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] cursor-pointer"
                                  >
                                    <div className="text-[12.5px] font-semibold ink-primary truncate">
                                      {preset.name}
                                    </div>
                                    {preset.description && (
                                      <div className="text-[11px] ink-muted line-clamp-1 mt-0.5">
                                        {preset.description}
                                      </div>
                                    )}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          <div>
                            <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ink-muted">
                              Preset cầu thủ có sẵn
                            </div>
                            <div className="space-y-0.5">
                              {builtInPlayerPresets.map((preset) => (
                                <button
                                  key={preset.id}
                                  type="button"
                                  role="menuitem"
                                  onClick={() =>
                                    handleMassEdit({ type: "preset", preset })
                                  }
                                  className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] cursor-pointer"
                                >
                                  <div className="text-[12.5px] font-semibold ink-primary truncate">
                                    {preset.name}
                                  </div>
                                  {preset.description && (
                                    <div className="text-[11px] ink-muted line-clamp-1 mt-0.5">
                                      {preset.description}
                                    </div>
                                  )}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>,
                      document.body
                    )}
                </div>

                {/* Compact Deselect All Button */}
                <button
                  type="button"
                  disabled={massBusy}
                  title="Bỏ chọn tất cả"
                  aria-label="Bỏ chọn tất cả"
                  onClick={() => {
                    setSelectedKeys(new Set());
                    setActivePlayerDockMenu(null);
                  }}
                  className="btn-ghost w-8 h-8 rounded-[9px] inline-flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
          {/* Bulk Add Language Modal */}
          <BulkLanguageModal
            open={bulkLanguageModal.open}
            dark={dark}
            connected={connected}
            selectedTargets={selectedLanguageTargets}
            allTargets={allLanguageTargets}
            defaultScope={bulkLanguageModal.defaultScope}
            languagesCatalog={languagesCatalog}
            onClose={() =>
              setBulkLanguageModal((prev) => ({ ...prev, open: false }))
            }
            onCompleted={(res) => {
              if (res.added > 0) {
                void refreshSquadLanguages();
              }
            }}
          />
        </>
      )}
    </div>
  );
};
