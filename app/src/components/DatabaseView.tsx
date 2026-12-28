import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  Briefcase,
  Building2,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  Filter,
  Flag,
  Flame,
  Globe,
  GraduationCap,
  HeartPulse,
  Info,
  Languages,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Square,
  TrendingUp,
  Trash2,
  Trophy,
  User,
  Users,
  Wallet,
  Wand2,
  WifiOff,
  X,
  Zap,
  Gauge,
} from "lucide-react";
import { bridgeApi, desktopApi, formatMoney } from "../api";
import { GameAvatar } from "./GameAvatar";
import { SavedScoutFiltersBar } from "./SavedScoutFiltersBar";
import type {
  AttrFilterRule,
  CustomWeightProfile,
  EntityKind,
  GlobalSearchResult,
  MassEditTarget,
  NationEntry,
  PositionScoutIntent,
  PositionScoutProfileMode,
  PresetItem,
  RamLanguageEntry,
  SavedScoutFilter,
  ScanEntityType,
  ScanItem,
  ScoutQueryGroup,
  ShortlistResponse,
  ShortlistSummary,
  SpokenLanguageItem,
  ToastMsg,
  WagePeriod,
} from "../types";
import {
  effectivePotential,
  formatIsoDateDisplay,
  formatPotentialBadge,
  isValidIsoDate,
} from "../utils/fieldMeta";
import { formatWageByPeriod } from "../utils/displayUnits";
import { YouthIntakeHubPanel } from "./YouthIntakeHubPanel";
import { GlobalSearchResultsTable } from "./GlobalSearchResultsTable";
import { BUILT_IN_PRESETS, normalizePresetCategory } from "../utils/presets";
import {
  getScoutAttrOption,
  parseNaturalScoutQuery,
} from "../utils/scoutQuery";
import {
  evaluateScoutQueryGroup,
  isBuiltInSavedFilter,
  isScoutRuleActive,
} from "../utils/scoutQueryBuilder";
import {
  applyNaturalQueryToUnifiedFilters,
  applyPostScanFilters,
  buildActiveDetailChips,
  buildPositionScoutFilters,
  buildUnifiedSearchSignature,
  cloneQueryGroup,
  cloneUnifiedFilters,
  compileBridgeScoutParams,
  countDetailUnifiedFilters,
  DEFAULT_SCOUT_LIMIT,
  EMPTY_QUERY_GROUP,
  EMPTY_UNIFIED_FILTERS,
  estimateInGameContractMonths,
  getShortlistUnsupportedFilterLabels,
  hasActiveUnifiedFilters,
  matchesUnifiedBaseFiltersInMemory,
  normalizeUnifiedFilters,
  overlayNaturalQueryOntoUnifiedFilters,
  parseOptionalBound,
  parsePositionTokens,
  parseSavedBaseFiltersToUnified,
  UNIFIED_SCOUT_PRESETS,
  unifiedFiltersEqual,
  type ActiveFilterChip,
  type UnifiedChipFilter,
  type UnifiedNewgenMode,
  type UnifiedScoutFilters,
  type UnifiedScoutGender,
  type UnifiedScoutPreset,
  type UnifiedScoutRole,
} from "../utils/databaseFilterEngine";
import {
  computePlayerMetaScore,
  getMetaVerdictBadgeClass,
  type MetaScoreResult,
} from "../utils/metaScore";
import { matchesQuery, normalizeSearch } from "../utils/text";
import {
  getWomenBadgeClass,
  getWomenBadgeLabel,
  inferIsWomenEntity,
  matchesGenderFilter,
  type GenderFilter,
} from "../utils/gender";
import {
  parseContractExpirySortValue,
  parseMoneyRangeSortValue,
  parseWageSortValue,
  TableColumnPicker,
  usePersistedColumns,
  type TableColumnDef,
} from "./TableColumnPicker";
import { AdvancedSearchModal } from "./AdvancedSearchModal";
import { PositionSelectBox } from "./ui/PositionSelectBox";
import {
  findMatchingSpokenLanguage,
  isLikelyNewgen,
} from "../utils/advancedSearch";
import { useVirtualRows } from "../hooks/useVirtualRows";
import {
  pickMenuTargets,
  usePersonContextMenu,
  type PersonMenuTarget,
} from "./context/PersonContextMenu";
export type DatabaseMassEditMode =
  | { type: "boost_ca_pa"; delta: number }
  | { type: "pa_190" }
  | { type: "ca_to_rca" }
  | { type: "peak_fitness" }
  | { type: "extend_contract"; years: number }
  | { type: "heal_injuries" }
  | { type: "club_boost_budget"; amount: number }
  | { type: "preset"; preset: PresetItem };

export interface DatabaseViewProps {
  connected: boolean;
  saveGuid?: number;
  bridgeVersion: string;
  currencySymbol?: string;
  wagePeriod?: WagePeriod;
  gameDate?: string;
  readOnlyMode?: boolean;
  scanKind: ScanEntityType;
  onScanKindChange: (k: ScanEntityType) => void;
  startIdx: number;
  onStartIdxChange: (n: number) => void;
  query: string;
  onQueryChange: (q: string) => void;
  items: ScanItem[];
  onItemsChange: (items: ScanItem[]) => void;
  onOpenRef: (
    refKey: string,
    kind: EntityKind,
    name: string,
    uid?: number
  ) => void;
  onLoadViewed: () => void;
  onToast?: (title: string, detail?: string, tone?: ToastMsg["tone"]) => void;
  dark: boolean;
  lastSearchedQuery?: string;
  onLastSearchedQueryChange?: (q: string) => void;
  lastScannedEnd?: number | null;
  onLastScannedEndChange?: (v: number | null) => void;
  onGlobalSearch?: (query: string) => Promise<GlobalSearchResult[]>;
  presets?: PresetItem[];
  customWeightProfile?: CustomWeightProfile | null;
  onOpenRoleWeightEditor?: () => void;
  onLoadShortlists?: (
    kind: "player" | "staff",
    index?: number
  ) => Promise<ShortlistResponse>;
  onMassEditTargets?: (
    targets: MassEditTarget[],
    mode: DatabaseMassEditMode
  ) => Promise<void>;
  massBusy?: boolean;
  massProgress?:
    | { done: number; total: number; currentName: string }
    | { active: boolean; current: number; total: number; label: string }
    | null;
  selectedBasketCount?: number;
  onOpenBasketModal?: () => void;
  onOpenTemplateEditor?: () => void;
  onAddTargetsToBasket?: (
    targets: Array<{
      refKey: string;
      uid: number;
      name: string;
      position?: string;
      clubName?: string;
      ca?: number;
      pa?: number;
      age?: number;
      isFemale?: boolean;
      isNewgen?: boolean;
      attrValues?: Record<string, number>;
    }>
  ) => void;
  onOpenBulkEditTargets?: (
    targets: Array<{
      refKey: string;
      uid: number;
      name: string;
      position?: string;
      clubName?: string;
      ca?: number;
      pa?: number;
      age?: number;
      isFemale?: boolean;
      isNewgen?: boolean;
      attrValues?: Record<string, number>;
    }>
  ) => void;
  positionScoutIntent?: PositionScoutIntent | null;
  onClearPositionScoutIntent?: () => void;
  onReturnToTactics?: () => void;
}

type ViewMode = "global" | "scan" | "shortlist" | "youth_intake";
const NOOP_TOAST = () => {};
type ShortlistKind = "player" | "staff";
type ChipFilter = UnifiedChipFilter;
type GlobalCategoryFilter = "all" | EntityKind;

interface SearchProgress {
  scannedFrom: number;
  scannedTo: number;
  matched: number;
  page: number;
  totalPages: number;
  isFallbackBand?: boolean;
}

interface SmartScoutMeta {
  scanned: number;
  eliteClubsScanned: number;
  bandsScanned: number;
  fallback?: boolean;
  ramTurbo?: boolean;
  ramScanMs?: number;
  elapsedMs?: number;
}

function formatScanDurationMs(ms?: number): string | null {
  if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return null;
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function buildRamTurboTooltip(
  scanned: number,
  ramScanMs?: number,
  elapsedMs?: number
): string {
  const parts = [
    `Quét nhanh toàn thế giới · Quét toàn bộ ${scanned.toLocaleString("en-US")} nhân sự trực tiếp trong game FM27`,
  ];
  const ramStr = formatScanDurationMs(ramScanMs);
  const elapsedStr = formatScanDurationMs(elapsedMs);
  if (ramStr && elapsedStr && ramStr !== elapsedStr) {
    parts.push(`Quét ${ramStr} · Tổng ${elapsedStr}`);
  } else if (elapsedStr) {
    parts.push(`Hoàn tất trong ${elapsedStr}`);
  } else if (ramStr) {
    parts.push(`Quét trong ${ramStr}`);
  }
  return parts.join(" — ");
}

type DockMenuId = "boost" | "recovery" | "preset";

interface DockPopoverPos {
  top?: number;
  bottom?: number;
  left?: number;
  right?: number;
  maxHeight: number;
}

interface PersistedDatabaseUiState {
  saveGuid: number | undefined;
  viewMode: ViewMode;
  globalQuery: string;
  globalResults: GlobalSearchResult[];
  globalLastQuery: string;
  globalCat: GlobalCategoryFilter;
  globalGender: GenderFilter;
  scoutFilters: UnifiedScoutFilters;
  queryGroup: ScoutQueryGroup;
  activeSavedFilterId: string | null;
  nlQuery: string;
  lastAppliedNl: string;
  queryDrawerOpen: boolean;
  smartMeta: SmartScoutMeta | null;
  lastSearchedSignature: string;
  shortlistKind: ShortlistKind;
  shortlistList: ShortlistSummary[];
  shortlistSelectedIndex: number;
  shortlistItems: ScanItem[];
  shortlistLoaded: boolean;
  shortlistQuery: string;
  shortlistQueryGroup: ScoutQueryGroup;
  shortlistBaseFilters: UnifiedScoutFilters | null;
  shortlistActiveFilterId: string | null;
}

let persistedDbUiCache: PersistedDatabaseUiState | null = null;

const BROWSE_PAGE_SIZE = 48;
const SEARCH_PAGE_SIZE = 60;
const MAX_SEARCH_PAGES = 15;
const SAFE_SCAN_MAX_INDEX: Record<ScanEntityType, number> = {
  person: 240_000,
  club: 60_000,
  competition: 15_000,
  nation: 2_500,
  national_team: 2_500,
};
const SMART_SCOUT_LIMIT = 80;
const SMART_FALLBACK_STAFF_BANDS = [
  0, 600, 1_500, 3_000, 5_000, 8_000, 12_000, 18_000, 26_000,
];
const SMART_FALLBACK_PLAYER_BANDS = [
  12_000, 20_000, 28_000, 36_000, 44_000, 52_000, 60_000, 68_000, 76_000,
];
const SMART_FALLBACK_PAGES_PER_BAND = 2;
const SMART_FALLBACK_MAX_MATCHES = 60;

function isUnsupportedScoutRouteError(msg: string): boolean {
  const lower = msg.toLowerCase();
  return (
    lower.includes("unknown endpoint") ||
    lower.includes("unknown route") ||
    lower.includes("not found") ||
    lower.includes("unsupported") ||
    lower.includes("404") ||
    lower.includes("501") ||
    lower.includes("no route")
  );
}

function dedupeScanItems(list: ScanItem[]): ScanItem[] {
  const seen = new Set<string>();
  const out: ScanItem[] = [];
  for (const it of list) {
    const key = it.refKey || `${it.kind}::${it.uid}::${it.index}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(it);
  }
  return out;
}

function sortSmartFallbackItems(
  list: ScanItem[],
  sortByPa: boolean
): ScanItem[] {
  return [...list].sort((a, b) => {
    const aPa = effectivePotential(a.pa ?? 0);
    const bPa = effectivePotential(b.pa ?? 0);
    const aCa = a.ca ?? 0;
    const bCa = b.ca ?? 0;
    if (sortByPa) {
      if (bPa !== aPa) return bPa - aPa;
      if (bCa !== aCa) return bCa - aCa;
    } else {
      if (bCa !== aCa) return bCa - aCa;
      if (bPa !== aPa) return bPa - aPa;
    }
    return (a.index ?? 0) - (b.index ?? 0);
  });
}

function getScanItemKey(it: ScanItem): string {
  return it.refKey || `${it.kind}::${it.uid}::${it.index}`;
}

const ENTITY_SEGMENTS: Array<{
  id: ScanEntityType;
  label: string;
  icon: React.ElementType;
}> = [
  { id: "club", label: "Câu lạc bộ", icon: Building2 },
  { id: "person", label: "Cầu thủ / HLV", icon: User },
  { id: "competition", label: "Giải đấu", icon: Trophy },
  { id: "nation", label: "Quốc gia", icon: Globe },
  { id: "national_team", label: "Đội tuyển QG", icon: Flag },
];

const GLOBAL_CATEGORIES: Array<{ id: GlobalCategoryFilter; label: string }> = [
  { id: "all", label: "Tất cả" },
  { id: "person", label: "Cầu thủ/HLV" },
  { id: "club", label: "CLB" },
  { id: "competition", label: "Giải đấu" },
  { id: "nation", label: "Quốc gia" },
  { id: "national_team", label: "Đội tuyển QG" },
];

function mapScanKindToEntityKind(kind: ScanItem["kind"] | string): EntityKind {
  if (kind === "club") return "club";
  if (kind === "competition") return "competition";
  if (kind === "nation") return "nation";
  if (kind === "national_team") return "national_team";
  return "person";
}

function isSelectableScanItem(it: ScanItem): boolean {
  return (
    Boolean(it.refKey) &&
    (it.kind === "player" || it.kind === "staff" || it.kind === "club")
  );
}

function scanItemToMenuTarget(it: ScanItem): PersonMenuTarget {
  const isStaff =
    it.kind === "staff" || (Boolean(it.isNonPlayer) && !Boolean(it.isPlayer));
  return {
    refKey: it.refKey,
    name: it.name,
    uid: it.uid,
    clubName: it.clubName,
    kind: isStaff ? "staff" : "player",
  };
}

function scanItemToMassTarget(it: ScanItem): MassEditTarget | null {
  if (!it.refKey) return null;
  if (it.kind === "club") {
    return {
      refKey: it.refKey,
      uid: it.uid,
      name: it.name,
      kind: "club",
    };
  }
  if (it.kind === "player" || it.kind === "staff") {
    return {
      refKey: it.refKey,
      uid: it.uid,
      name: it.name,
      kind: "person",
      isStaff:
        it.kind === "staff" || (Boolean(it.isNonPlayer) && !Boolean(it.isPlayer)),
      ca: it.ca,
      pa: it.pa,
    };
  }
  return null;
}

function formatContractExpiry(raw?: string): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  return isValidIsoDate(trimmed) ? formatIsoDateDisplay(trimmed) : trimmed;
}

function getKindBadge(
  kind: ScanItem["kind"] | EntityKind | string,
  dark: boolean
): {
  label: string;
  cls: string;
} {
  switch (kind) {
    case "club":
      return {
        label: "CLB",
        cls: "bg-accent-soft text-accent",
      };
    case "player":
      return {
        label: "Cầu thủ",
        cls: dark
          ? "bg-sky-500/15 text-sky-300"
          : "bg-sky-500/12 text-sky-700",
      };
    case "staff":
      return {
        label: "HLV/NS",
        cls: dark
          ? "bg-violet-500/15 text-violet-300"
          : "bg-violet-500/12 text-violet-700",
      };
    case "person":
      return {
        label: "Cầu thủ/HLV",
        cls: dark
          ? "bg-sky-500/15 text-sky-300"
          : "bg-sky-500/12 text-sky-700",
      };
    case "competition":
      return {
        label: "Giải đấu",
        cls: dark
          ? "bg-amber-500/15 text-amber-300"
          : "bg-amber-500/12 text-amber-700",
      };
    case "nation":
      return {
        label: "Quốc gia",
        cls: dark
          ? "bg-teal-500/15 text-teal-300"
          : "bg-teal-500/12 text-teal-700",
      };
    case "national_team":
      return {
        label: "Đội tuyển QG",
        cls: dark
          ? "bg-indigo-500/15 text-indigo-300"
          : "bg-indigo-500/12 text-indigo-700",
      };
    default:
      return {
        label: "Khác",
        cls: "surface-well ink-secondary",
      };
  }
}

// ---------------------------------------------------------------------------
// FM-Style Data Table Column Schemas, Badges & Multi-Column Sorting Engine
// ---------------------------------------------------------------------------

type PersonColId =
  | "name"
  | "position"
  | "clubName"
  | "age"
  | "ca"
  | "pa"
  | "gap"
  | "metaScore"
  | "value"
  | "wageContract"
  | "nationality"
  | "reputation"
  | "personality"
  | "consistency"
  | "importantMatches"
  | "professionalism"
  | "injuryProneness"
  | "wage"
  | "contractExpiry"
  | "uid"
  | "index";

type ClubColId =
  | "name"
  | "reputation"
  | "balance"
  | "transferBudget"
  | "uid"
  | "index";

type OtherColId = "name" | "reputation" | "uid" | "index";

const PERSON_TABLE_COLUMNS: readonly TableColumnDef<PersonColId>[] = [
  {
    id: "name",
    label: "Cầu thủ / HLV",
    group: "core",
    locked: true,
    defaultVisible: true,
    minimal: true,
  },
  {
    id: "position",
    label: "Vị trí",
    group: "core",
    defaultVisible: true,
    minimal: false,
  },
  {
    id: "clubName",
    label: "CLB",
    group: "core",
    defaultVisible: true,
    minimal: false,
  },
  {
    id: "age",
    label: "Tuổi",
    group: "core",
    defaultVisible: true,
    minimal: true,
  },
  {
    id: "ca",
    label: "CA",
    group: "core",
    defaultVisible: true,
    minimal: true,
  },
  {
    id: "pa",
    label: "PA",
    group: "core",
    defaultVisible: true,
    minimal: true,
  },
  {
    id: "gap",
    label: "Gap",
    group: "core",
    defaultVisible: true,
    minimal: true,
  },
  {
    id: "metaScore",
    label: "Meta",
    group: "core",
    defaultVisible: true,
    minimal: true,
  },
  {
    id: "value",
    label: "Giá trị",
    group: "core",
    defaultVisible: true,
    minimal: false,
  },
  {
    id: "wageContract",
    label: "Lương / HĐ",
    group: "core",
    defaultVisible: true,
    minimal: false,
  },
  {
    id: "nationality",
    label: "Quốc tịch",
    group: "extra",
    defaultVisible: false,
  },
  {
    id: "reputation",
    label: "Danh tiếng",
    group: "extra",
    defaultVisible: false,
  },
  {
    id: "personality",
    label: "Tính cách",
    group: "extra",
    defaultVisible: false,
  },
  {
    id: "consistency",
    label: "Ổn định",
    group: "extra",
    defaultVisible: false,
  },
  {
    id: "importantMatches",
    label: "Trận lớn",
    group: "extra",
    defaultVisible: false,
  },
  {
    id: "professionalism",
    label: "Chuyên nghiệp",
    group: "extra",
    defaultVisible: false,
  },
  {
    id: "injuryProneness",
    label: "Dễ chấn thương",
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
    label: "Hạn HĐ",
    group: "extra",
    defaultVisible: false,
  },
  {
    id: "uid",
    label: "UID",
    group: "extra",
    defaultVisible: false,
  },
  {
    id: "index",
    label: "#Index",
    group: "extra",
    defaultVisible: false,
  },
];

const CLUB_TABLE_COLUMNS: readonly TableColumnDef<ClubColId>[] = [
  {
    id: "name",
    label: "Câu lạc bộ",
    group: "core",
    locked: true,
    defaultVisible: true,
    minimal: true,
  },
  {
    id: "reputation",
    label: "Danh tiếng",
    group: "core",
    defaultVisible: true,
    minimal: true,
  },
  {
    id: "balance",
    label: "Số dư CLB",
    group: "core",
    defaultVisible: true,
    minimal: true,
  },
  {
    id: "transferBudget",
    label: "Ngân sách CN",
    group: "core",
    defaultVisible: true,
    minimal: false,
  },
  {
    id: "uid",
    label: "UID",
    group: "extra",
    defaultVisible: false,
  },
  {
    id: "index",
    label: "#Index",
    group: "extra",
    defaultVisible: false,
  },
];

const OTHER_TABLE_COLUMNS: readonly TableColumnDef<OtherColId>[] = [
  {
    id: "name",
    label: "Tên",
    group: "core",
    locked: true,
    defaultVisible: true,
    minimal: true,
  },
  {
    id: "reputation",
    label: "Danh tiếng",
    group: "core",
    defaultVisible: true,
    minimal: true,
  },
  {
    id: "uid",
    label: "UID",
    group: "extra",
    defaultVisible: true,
    minimal: false,
  },
  {
    id: "index",
    label: "#Index",
    group: "extra",
    defaultVisible: true,
    minimal: false,
  },
];

const OTHER_NATION_TABLE_COLUMNS: readonly TableColumnDef<OtherColId>[] =
  OTHER_TABLE_COLUMNS.filter((c) => c.id !== "reputation");

type TableSortState = {
  key: string | null;
  dir: "asc" | "desc";
};

const TEXT_SORT_KEYS = new Set<string>([
  "name",
  "clubName",
  "position",
  "nationality",
  "personality",
]);

type PositionLine = "gk" | "def" | "mid" | "att" | "unknown";

function getPositionLine(position?: string): PositionLine {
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

function getAttr20BadgeClass(val: number, dark: boolean): string {
  if (val >= 16) {
    return dark
      ? "bg-emerald-400/16 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (val >= 13) {
    return dark
      ? "bg-sky-400/16 text-sky-300"
      : "bg-sky-500/14 text-sky-700";
  }
  if (val >= 10) {
    return "surface-well ink-secondary";
  }
  return dark
    ? "bg-rose-400/14 text-rose-300"
    : "bg-rose-500/12 text-rose-700";
}

function getInverseAttr20BadgeClass(val: number, dark: boolean): string {
  if (val <= 6) {
    return dark
      ? "bg-emerald-400/16 text-emerald-300"
      : "bg-emerald-500/15 text-emerald-700";
  }
  if (val <= 10) {
    return dark
      ? "bg-sky-400/14 text-sky-300"
      : "bg-sky-500/12 text-sky-700";
  }
  if (val <= 13) {
    return dark
      ? "bg-amber-400/16 text-amber-300"
      : "bg-amber-500/15 text-amber-700";
  }
  return dark
    ? "bg-rose-400/16 text-rose-300"
    : "bg-rose-500/15 text-rose-700";
}

function collectDynamicAttrKeys(
  rows: ScanItem[],
  preferredRules: AttrFilterRule[] = []
): string[] {
  const present = new Set<string>();
  for (const it of rows) {
    if (!it.attrValues) continue;
    for (const [k, v] of Object.entries(it.attrValues)) {
      if (typeof v === "number" && Number.isFinite(v) && v > 0) {
        present.add(k);
      }
    }
  }
  if (present.size === 0) return [];
  const ordered: string[] = [];
  for (const rule of preferredRules) {
    if (present.has(rule.attrKey)) {
      ordered.push(rule.attrKey);
      present.delete(rule.attrKey);
    }
  }
  for (const k of present) {
    ordered.push(k);
  }
  return ordered;
}

function computeScanItemMetaScore(
  item: ScanItem,
  customWeightProfile?: CustomWeightProfile | null
): MetaScoreResult | null {
  const isStaffOnly =
    item.kind === "staff" ||
    (Boolean(item.isNonPlayer) && !Boolean(item.isPlayer));
  if (isStaffOnly || item.kind !== "player") return null;
  const hasCa =
    typeof item.ca === "number" && Number.isFinite(item.ca) && item.ca > 0;
  const hasAttrs = Boolean(
    item.attrValues && Object.keys(item.attrValues).length > 0
  );
  if (!hasCa && !hasAttrs) return null;
  const posLine = getPositionLine(item.position);
  return computePlayerMetaScore(
    {
      ca: hasCa ? item.ca! : 0,
      pa:
        typeof item.pa === "number" &&
        Number.isFinite(item.pa) &&
        item.pa !== 0
          ? effectivePotential(item.pa)
          : undefined,
      age: item.age,
      position: item.position,
      isGoalkeeper: posLine === "gk" ? true : undefined,
      attrs: item.attrValues,
    },
    customWeightProfile
  );
}

function sortScanItems(
  list: ScanItem[],
  sort: TableSortState,
  getMetaScore?: (item: ScanItem) => number | null
): ScanItem[] {
  const { key, dir } = sort;
  if (!key || list.length <= 1) return list;
  const mult = dir === "desc" ? -1 : 1;

  const compareNullableNum = (
    aVal: number | null,
    bVal: number | null
  ): number => {
    if (aVal === null && bVal === null) return 0;
    if (aVal === null) return 1;
    if (bVal === null) return -1;
    return (aVal - bVal) * mult;
  };

  const compareNullableText = (aStr: string, bStr: string): number => {
    const aTrim = aStr.trim();
    const bTrim = bStr.trim();
    if (!aTrim && !bTrim) return 0;
    if (!aTrim) return 1;
    if (!bTrim) return -1;
    return aTrim.localeCompare(bTrim, "vi", { sensitivity: "base" }) * mult;
  };

  const getPositiveNum = (v?: number): number | null =>
    typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;

  const getFiniteNum = (v?: number): number | null =>
    typeof v === "number" && Number.isFinite(v) ? v : null;

  return [...list].sort((a, b) => {
    let diff = 0;

    if (key.startsWith("attr:")) {
      const attrKey = key.slice(5);
      const av = a.attrValues?.[attrKey];
      const bv = b.attrValues?.[attrKey];
      const aNum =
        typeof av === "number" && Number.isFinite(av) && av > 0 ? av : null;
      const bNum =
        typeof bv === "number" && Number.isFinite(bv) && bv > 0 ? bv : null;
      diff = compareNullableNum(aNum, bNum);
    } else {
      switch (key) {
        case "name":
          diff = compareNullableText(a.name || "", b.name || "");
          break;
        case "position":
          diff = compareNullableText(a.position || "", b.position || "");
          break;
        case "clubName": {
          const aClub = a.clubName?.trim() || (a.isUnemployed ? "Tự do" : "");
          const bClub = b.clubName?.trim() || (b.isUnemployed ? "Tự do" : "");
          diff = compareNullableText(aClub, bClub);
          break;
        }
        case "nationality":
          diff = compareNullableText(a.nationality || "", b.nationality || "");
          break;
        case "personality":
          diff = compareNullableText(a.personality || "", b.personality || "");
          break;
        case "age":
          diff = compareNullableNum(
            getPositiveNum(a.age),
            getPositiveNum(b.age)
          );
          break;
        case "ca":
          diff = compareNullableNum(getPositiveNum(a.ca), getPositiveNum(b.ca));
          break;
        case "pa": {
          const aPa =
            typeof a.pa === "number" && Number.isFinite(a.pa) && a.pa !== 0
              ? effectivePotential(a.pa)
              : null;
          const bPa =
            typeof b.pa === "number" && Number.isFinite(b.pa) && b.pa !== 0
              ? effectivePotential(b.pa)
              : null;
          diff = compareNullableNum(aPa, bPa);
          break;
        }
        case "gap": {
          const aHas =
            (typeof a.pa === "number" && a.pa !== 0) ||
            (typeof a.ca === "number" && a.ca > 0);
          const bHas =
            (typeof b.pa === "number" && b.pa !== 0) ||
            (typeof b.ca === "number" && b.ca > 0);
          const aGap = aHas
            ? Math.max(0, effectivePotential(a.pa ?? 0) - (a.ca ?? 0))
            : null;
          const bGap = bHas
            ? Math.max(0, effectivePotential(b.pa ?? 0) - (b.ca ?? 0))
            : null;
          diff = compareNullableNum(aGap, bGap);
          break;
        }
        case "metaScore": {
          const aMeta = getMetaScore ? getMetaScore(a) : null;
          const bMeta = getMetaScore ? getMetaScore(b) : null;
          diff = compareNullableNum(aMeta, bMeta);
          break;
        }
        case "value": {
          const av = parseMoneyRangeSortValue(a.value);
          const bv = parseMoneyRangeSortValue(b.value);
          diff = compareNullableNum(av >= 0 ? av : null, bv >= 0 ? bv : null);
          break;
        }
        case "wage": {
          const av = parseWageSortValue(a.wage);
          const bv = parseWageSortValue(b.wage);
          diff = compareNullableNum(av > 0 ? av : null, bv > 0 ? bv : null);
          break;
        }
        case "wageContract": {
          const av = parseWageSortValue(a.wage);
          const bv = parseWageSortValue(b.wage);
          diff = compareNullableNum(av > 0 ? av : null, bv > 0 ? bv : null);
          if (diff === 0) {
            const ae = parseContractExpirySortValue(a.contractExpiry);
            const be = parseContractExpirySortValue(b.contractExpiry);
            diff = compareNullableNum(ae > 0 ? ae : null, be > 0 ? be : null);
          }
          break;
        }
        case "contractExpiry": {
          const ae = parseContractExpirySortValue(a.contractExpiry);
          const be = parseContractExpirySortValue(b.contractExpiry);
          diff = compareNullableNum(ae > 0 ? ae : null, be > 0 ? be : null);
          break;
        }
        case "reputation":
          diff = compareNullableNum(
            getPositiveNum(a.reputation),
            getPositiveNum(b.reputation)
          );
          break;
        case "consistency":
          diff = compareNullableNum(
            getPositiveNum(a.consistency),
            getPositiveNum(b.consistency)
          );
          break;
        case "importantMatches":
          diff = compareNullableNum(
            getPositiveNum(a.importantMatches),
            getPositiveNum(b.importantMatches)
          );
          break;
        case "professionalism":
          diff = compareNullableNum(
            getPositiveNum(a.professionalism),
            getPositiveNum(b.professionalism)
          );
          break;
        case "injuryProneness":
          diff = compareNullableNum(
            getPositiveNum(a.injuryProneness),
            getPositiveNum(b.injuryProneness)
          );
          break;
        case "balance":
          diff = compareNullableNum(
            getFiniteNum(a.balance),
            getFiniteNum(b.balance)
          );
          break;
        case "transferBudget":
          diff = compareNullableNum(
            getFiniteNum(a.transferBudget),
            getFiniteNum(b.transferBudget)
          );
          break;
        case "uid":
          diff = compareNullableNum(getFiniteNum(a.uid), getFiniteNum(b.uid));
          break;
        case "index": {
          const ai =
            typeof a.index === "number" &&
            Number.isFinite(a.index) &&
            a.index >= 0
              ? a.index
              : null;
          const bi =
            typeof b.index === "number" &&
            Number.isFinite(b.index) &&
            b.index >= 0
              ? b.index
              : null;
          diff = compareNullableNum(ai, bi);
          break;
        }
        default:
          diff = 0;
      }
    }

    if (diff !== 0) return diff;
    return (a.name || "").localeCompare(b.name || "", "vi", {
      sensitivity: "base",
    });
  });
}

export const DatabaseView: React.FC<DatabaseViewProps> = ({
  connected,
  saveGuid,
  bridgeVersion,
  currencySymbol = "£",
  wagePeriod = "weekly",
  gameDate,
  readOnlyMode = false,
  scanKind,
  onScanKindChange,
  startIdx,
  onStartIdxChange,
  query,
  onQueryChange,
  items,
  onItemsChange,
  onOpenRef,
  onLoadViewed,
  onToast = NOOP_TOAST,
  dark,
  lastSearchedQuery,
  onLastSearchedQueryChange,
  lastScannedEnd,
  onLastScannedEndChange,
  onGlobalSearch,
  presets = [],
  customWeightProfile = null,
  onOpenRoleWeightEditor,
  onLoadShortlists,
  onMassEditTargets,
  massBusy = false,
  massProgress = null,
  selectedBasketCount = 0,
  onOpenBasketModal,
  onOpenTemplateEditor,
  onAddTargetsToBasket,
  onOpenBulkEditTargets,
  positionScoutIntent,
  onClearPositionScoutIntent,
  onReturnToTactics,
}) => {
  const personMenu = usePersonContextMenu();
  const initialCached =
    persistedDbUiCache && persistedDbUiCache.saveGuid === saveGuid
      ? persistedDbUiCache
      : null;

  const [viewMode, setViewMode] = useState<ViewMode>(() => {
    if (initialCached) return initialCached.viewMode;
    return onGlobalSearch && items.length === 0 && !query.trim() && startIdx === 0
      ? "global"
      : "scan";
  });
  const effectiveMode: ViewMode =
    viewMode === "global" && !onGlobalSearch
      ? "scan"
      : viewMode === "shortlist" && !onLoadShortlists
      ? "scan"
      : viewMode;
  const showModeSwitcher = true;

  // Unified Detail Filter Modal & Controlled Query Builder Drawer state
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [queryDrawerOpen, setQueryDrawerOpen] = useState(
    () => initialCached?.queryDrawerOpen ?? false
  );
  const [queryBuilderExpanded, setQueryBuilderExpanded] = useState(
    () => initialCached?.queryDrawerOpen ?? false
  );
  const [savePopoverExpanded, setSavePopoverExpanded] = useState(false);

  // Global search state (restored from module cache per saveGuid)
  const [globalQuery, setGlobalQuery] = useState(
    () => initialCached?.globalQuery ?? ""
  );
  const [globalLastQuery, setGlobalLastQuery] = useState(
    () => initialCached?.globalLastQuery ?? ""
  );
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalResults, setGlobalResults] = useState<GlobalSearchResult[]>(
    () => initialCached?.globalResults ?? []
  );
  const [globalCat, setGlobalCat] = useState<GlobalCategoryFilter>(
    () => initialCached?.globalCat ?? "all"
  );
  const [globalGender, setGlobalGender] = useState<GenderFilter>(
    () => initialCached?.globalGender ?? "all"
  );
  const globalSeqRef = useRef(0);

  // Scan & Unified Genie Scout state (Single Source of Truth)
  const [loading, setLoading] = useState(false);
  const [smartScanning, setSmartScanning] = useState(false);
  const [smartMeta, setSmartMeta] = useState<SmartScoutMeta | null>(
    () => initialCached?.smartMeta ?? null
  );
  const [progress, setProgress] = useState<SearchProgress | null>(null);
  const [chipFilter, setChipFilter] = useState<ChipFilter>("all");
  const [indexDraft, setIndexDraft] = useState(String(startIdx));
  const [indexDraftDirty, setIndexDraftDirty] = useState(false);
  const [scoutFilters, setScoutFilters] = useState<UnifiedScoutFilters>(() =>
    initialCached
      ? cloneUnifiedFilters(initialCached.scoutFilters)
      : cloneUnifiedFilters(EMPTY_UNIFIED_FILTERS)
  );
  const [languagesCatalog, setLanguagesCatalog] = useState<RamLanguageEntry[]>(
    []
  );
  const languagesCatalogKeyRef = useRef<string | null>(null);
  const [nationsCatalog, setNationsCatalog] = useState<NationEntry[]>([]);
  const nationsCatalogKeyRef = useRef<string | null>(null);
  const [personLanguagesMap, setPersonLanguagesMap] = useState<
    Record<string, SpokenLanguageItem[]>
  >({});
  const personLanguagesMapRef = useRef<Record<string, SpokenLanguageItem[]>>({});
  personLanguagesMapRef.current = personLanguagesMap;
  const [personLanguagesLoading, setPersonLanguagesLoading] = useState(false);
  const [personLanguagesFailed, setPersonLanguagesFailed] = useState(false);
  const personLangSeqRef = useRef(0);
  const [nlQuery, setNlQuery] = useState(
    () => initialCached?.nlQuery ?? (scanKind === "person" ? query : "")
  );
  const lastAppliedNlRef = useRef<string>(
    initialCached?.lastAppliedNl ?? (scanKind === "person" ? query : "")
  );

  // Saved Scout Filters & Visual AND/OR Query Builder state (Genie Scout)
  const [savedScoutFilters, setSavedScoutFilters] = useState<
    SavedScoutFilter[]
  >([]);
  const [activeSavedFilterId, setActiveSavedFilterId] = useState<string | null>(
    () => initialCached?.activeSavedFilterId ?? null
  );
  const [activePositionContext, setActivePositionContext] = useState<{
    intent: PositionScoutIntent;
    mode: PositionScoutProfileMode;
  } | null>(null);
  const lastPositionIntentIdRef = useRef<number>(0);
  const [queryGroup, setQueryGroup] = useState<ScoutQueryGroup>(() =>
    cloneQueryGroup(initialCached?.queryGroup)
  );

  // Isolated Shortlist filter state (never leaks into or gets wiped by Genie Scout)
  const [shortlistQueryGroup, setShortlistQueryGroup] =
    useState<ScoutQueryGroup>(() =>
      cloneQueryGroup(initialCached?.shortlistQueryGroup)
    );
  const [shortlistBaseFilters, setShortlistBaseFilters] =
    useState<UnifiedScoutFilters | null>(() =>
      initialCached?.shortlistBaseFilters
        ? cloneUnifiedFilters(initialCached.shortlistBaseFilters)
        : null
    );
  const [shortlistActiveFilterId, setShortlistActiveFilterId] = useState<
    string | null
  >(() => initialCached?.shortlistActiveFilterId ?? null);

  const _initialLastSearchedSig =
    initialCached?.lastSearchedSignature ??
    (lastSearchedQuery && lastSearchedQuery.trim()
      ? buildUnifiedSearchSignature(
          scanKind,
          lastSearchedQuery,
          EMPTY_UNIFIED_FILTERS,
          EMPTY_QUERY_GROUP
        )
      : "");
  const [lastSearchedSignature, setLastSearchedSignature] = useState<string>(
    () => _initialLastSearchedSig
  );

  // Local fallback when lifted lastScannedEnd prop is omitted
  const [localLastScannedEnd, setLocalLastScannedEnd] = useState<number | null>(
    null
  );

  // In-Game Shortlists state
  const [shortlistKind, setShortlistKind] = useState<ShortlistKind>(
    () => initialCached?.shortlistKind ?? "player"
  );
  const [shortlistList, setShortlistList] = useState<ShortlistSummary[]>(
    () => initialCached?.shortlistList ?? []
  );
  const [shortlistSelectedIndex, setShortlistSelectedIndex] = useState<number>(
    () => initialCached?.shortlistSelectedIndex ?? 0
  );
  const [shortlistItems, setShortlistItems] = useState<ScanItem[]>(
    () => initialCached?.shortlistItems ?? []
  );
  const [shortlistLoaded, setShortlistLoaded] = useState<boolean>(
    () => initialCached?.shortlistLoaded ?? false
  );
  const [shortlistLoading, setShortlistLoading] = useState<boolean>(false);
  const [shortlistError, setShortlistError] = useState<string | null>(null);
  const [shortlistQuery, setShortlistQuery] = useState<string>(
    () => initialCached?.shortlistQuery ?? ""
  );
  const [newShortlistName, setNewShortlistName] = useState<string>("");
  const [shortlistActionBusy, setShortlistActionBusy] = useState<string | null>(null);
  const shortlistSeqRef = useRef(0);
  const effectiveModeRef = useRef<ViewMode>(effectiveMode);
  effectiveModeRef.current = effectiveMode;
  const shortlistKindRef = useRef<ShortlistKind>(shortlistKind);
  shortlistKindRef.current = shortlistKind;
  const shortlistSelectedIndexRef = useRef<number>(shortlistSelectedIndex);
  shortlistSelectedIndexRef.current = shortlistSelectedIndex;

  // Persisted Data Table Column Customizers & Multi-Column Sort State
  const personCols = usePersistedColumns(
    "fm27.cols.db.person",
    PERSON_TABLE_COLUMNS
  );
  const clubCols = usePersistedColumns("fm27.cols.db.club", CLUB_TABLE_COLUMNS);
  const otherCols = usePersistedColumns(
    "fm27.cols.db.other",
    OTHER_TABLE_COLUMNS
  );
  const [tableSort, setTableSort] = useState<TableSortState>({
    key: null,
    dir: "desc",
  });
  const toggleTableSort = useCallback((colKey: string) => {
    setTableSort((prev) => {
      if (prev.key === colKey) {
        return { key: colKey, dir: prev.dir === "desc" ? "asc" : "desc" };
      }
      return {
        key: colKey,
        dir: TEXT_SORT_KEYS.has(colKey) ? "asc" : "desc",
      };
    });
  }, []);
  const prevScanKindRef = useRef<ScanEntityType>(scanKind);
  useEffect(() => {
    if (prevScanKindRef.current !== scanKind) {
      prevScanKindRef.current = scanKind;
      setTableSort({ key: null, dir: "desc" });
    }
  }, [scanKind]);

  // Universal Mass Edit selection & Portal dropdown state
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(
    () => new Set()
  );
  const [localMassBusy, setLocalMassBusy] = useState(false);
  const [activeDockMenu, setActiveDockMenu] = useState<DockMenuId | null>(null);
  const [dockPopoverPos, setDockPopoverPos] = useState<DockPopoverPos | null>(
    null
  );
  const [portalAccent, setPortalAccent] = useState<string | undefined>(
    undefined
  );

  const localMassBusyRef = useRef(false);
  const boostMenuRef = useRef<HTMLDivElement | null>(null);
  const boostTriggerRef = useRef<HTMLButtonElement | null>(null);
  const recoveryMenuRef = useRef<HTMLDivElement | null>(null);
  const recoveryTriggerRef = useRef<HTMLButtonElement | null>(null);
  const presetMenuRef = useRef<HTMLDivElement | null>(null);
  const presetTriggerRef = useRef<HTMLButtonElement | null>(null);
  const activeDropdownRef = useRef<HTMLDivElement | null>(null);

  const normalizedMassProgress = useMemo(() => {
    if (!massProgress) return null;
    if ("done" in massProgress) {
      return {
        active: true,
        done: massProgress.done,
        total: massProgress.total,
        currentName: massProgress.currentName,
      };
    }
    if (!massProgress.active) return null;
    return {
      active: massProgress.active,
      done: massProgress.current,
      total: massProgress.total,
      currentName: massProgress.label,
    };
  }, [massProgress]);

  const effectiveMassBusy = Boolean(
    massBusy || localMassBusy || normalizedMassProgress?.active
  );
  const massDisabled = !connected || effectiveMassBusy;

  const activeLastScannedEnd =
    lastScannedEnd !== undefined ? lastScannedEnd : localLastScannedEnd;

  const lastSearchedSigRef = useRef<string>(lastSearchedSignature);
  lastSearchedSigRef.current = lastSearchedSignature;

  const updateLastSearchedQuery = (q: string) => {
    if (onLastSearchedQueryChange) {
      onLastSearchedQueryChange(q);
    }
  };

  const updateLastSearchedSignature = (sig: string) => {
    lastSearchedSigRef.current = sig;
    setLastSearchedSignature(sig);
  };

  const updateLastScannedEnd = (v: number | null) => {
    if (onLastScannedEndChange) {
      onLastScannedEndChange(v);
    } else {
      setLocalLastScannedEnd(v);
    }
  };

  const scanSeqRef = useRef(0);
  const abortRef = useRef(false);
  const mountedRef = useRef(true);
  const prevSaveGuidRef = useRef(saveGuid);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current = true;
      scanSeqRef.current += 1;
      globalSeqRef.current += 1;
      shortlistSeqRef.current += 1;
      personLangSeqRef.current += 1;
    };
  }, []);

  // Hydrate user-saved scout filters from studio store on mount
  useEffect(() => {
    let cancelled = false;
    desktopApi
      .loadStudioStore<SavedScoutFilter[]>("scout_filters.json", [])
      .then((loaded) => {
        if (cancelled || !mountedRef.current) return;
        if (Array.isArray(loaded)) {
          setSavedScoutFilters(
            loaded.filter(
              (f): f is SavedScoutFilter =>
                Boolean(
                  f &&
                    typeof f === "object" &&
                    typeof f.id === "string" &&
                    typeof f.name === "string"
                )
            )
          );
        }
      })
      .catch(() => {
        // Ignore store read error
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Persist UI state (mode, global search results, Scout filters, shortlists) per saveGuid across tab switches
  useEffect(() => {
    persistedDbUiCache = {
      saveGuid,
      viewMode,
      globalQuery,
      globalResults,
      globalLastQuery,
      globalCat,
      globalGender,
      scoutFilters: cloneUnifiedFilters(scoutFilters),
      queryGroup: cloneQueryGroup(queryGroup),
      activeSavedFilterId,
      nlQuery,
      lastAppliedNl: lastAppliedNlRef.current,
      queryDrawerOpen,
      smartMeta,
      lastSearchedSignature,
      shortlistKind,
      shortlistList,
      shortlistSelectedIndex,
      shortlistItems,
      shortlistLoaded,
      shortlistQuery,
      shortlistQueryGroup: cloneQueryGroup(shortlistQueryGroup),
      shortlistBaseFilters: shortlistBaseFilters
        ? cloneUnifiedFilters(shortlistBaseFilters)
        : null,
      shortlistActiveFilterId,
    };
  }, [
    saveGuid,
    viewMode,
    globalQuery,
    globalResults,
    globalLastQuery,
    globalCat,
    globalGender,
    scoutFilters,
    queryGroup,
    activeSavedFilterId,
    nlQuery,
    query,
    queryDrawerOpen,
    smartMeta,
    lastSearchedSignature,
    shortlistKind,
    shortlistList,
    shortlistSelectedIndex,
    shortlistItems,
    shortlistLoaded,
    shortlistQuery,
    shortlistQueryGroup,
    shortlistBaseFilters,
    shortlistActiveFilterId,
  ]);

  // Abort in-flight scan/search/shortlist and reset cache/selection when active save changes
  useEffect(() => {
    if (prevSaveGuidRef.current !== saveGuid) {
      prevSaveGuidRef.current = saveGuid;
      persistedDbUiCache = null;
      abortRef.current = true;
      scanSeqRef.current += 1;
      globalSeqRef.current += 1;
      shortlistSeqRef.current += 1;
      personLangSeqRef.current += 1;
      languagesCatalogKeyRef.current = null;
      nationsCatalogKeyRef.current = null;
      setLanguagesCatalog([]);
      setNationsCatalog([]);
      setPersonLanguagesMap({});
      setPersonLanguagesLoading(false);
      setPersonLanguagesFailed(false);
      setLoading(false);
      setSmartScanning(false);
      setSmartMeta(null);
      setProgress(null);
      setChipFilter("all");
      setIndexDraftDirty(false);
      setScoutFilters(cloneUnifiedFilters(EMPTY_UNIFIED_FILTERS));
      setQueryGroup(EMPTY_QUERY_GROUP);
      setActiveSavedFilterId(null);
      setNlQuery("");
      lastAppliedNlRef.current = "";
      setQueryDrawerOpen(false);
      setQueryBuilderExpanded(false);
      setSavePopoverExpanded(false);
      setDetailModalOpen(false);
      setGlobalLoading(false);
      setGlobalQuery("");
      setGlobalResults([]);
      setGlobalLastQuery("");
      setGlobalCat("all");
      setGlobalGender("all");
      setShortlistKind("player");
      setShortlistList([]);
      setShortlistSelectedIndex(0);
      setShortlistItems([]);
      setShortlistLoaded(false);
      setShortlistLoading(false);
      setShortlistError(null);
      setShortlistQuery("");
      setShortlistQueryGroup(EMPTY_QUERY_GROUP);
      setShortlistBaseFilters(null);
      setShortlistActiveFilterId(null);
      setTableSort({ key: null, dir: "desc" });
      setSelectedKeys(new Set());
      setActiveDockMenu(null);
      setDockPopoverPos(null);
      updateLastScannedEnd(null);
      updateLastSearchedQuery("");
      updateLastSearchedSignature("");
    }
  }, [saveGuid]);

  useEffect(() => {
    setIndexDraft(String(startIdx));
  }, [startIdx]);

  const closeDockMenus = useCallback(() => {
    setActiveDockMenu(null);
    setDockPopoverPos(null);
  }, []);

  // Close dock popovers whenever selection clears, disconnected, or busy
  useEffect(() => {
    if (selectedKeys.size === 0 || !connected || effectiveMassBusy) {
      closeDockMenus();
    }
  }, [selectedKeys.size, connected, effectiveMassBusy, closeDockMenus]);

  // Compute viewport-safe fixed position for active Mass Edit dock portal dropdown
  const computeDockPopoverPosition = useCallback(
    (menu: DockMenuId): DockPopoverPos | null => {
      const btn =
        menu === "boost"
          ? boostTriggerRef.current
          : menu === "recovery"
          ? recoveryTriggerRef.current
          : presetTriggerRef.current;
      if (!btn) return null;
      const accentHost = btn.closest("[data-accent]");
      setPortalAccent(accentHost?.getAttribute("data-accent") || undefined);
      const rect = btn.getBoundingClientRect();
      const viewportW = window.innerWidth;
      const viewportH = window.innerHeight;
      const menuWidth = menu === "preset" ? 288 : 264;
      const topSafeMargin = 60;
      const bottomSafeMargin = 16;
      const spaceAbove = rect.top - topSafeMargin;
      const spaceBelow = viewportH - rect.bottom - bottomSafeMargin;

      let horizontal: { left?: number; right?: number };
      if (menu === "preset") {
        const rawRight = Math.max(16, viewportW - rect.right);
        const clampedRight =
          viewportW > menuWidth + 32
            ? Math.min(viewportW - menuWidth - 16, rawRight)
            : 16;
        horizontal = { right: clampedRight };
      } else {
        const clampedLeft =
          viewportW > menuWidth + 32
            ? Math.max(16, Math.min(viewportW - menuWidth - 16, rect.left))
            : 16;
        horizontal = { left: clampedLeft };
      }

      if (spaceAbove >= 200 || spaceAbove >= spaceBelow) {
        return {
          bottom: Math.max(bottomSafeMargin, viewportH - rect.top + 8),
          ...horizontal,
          maxHeight: Math.max(120, Math.min(260, Math.floor(spaceAbove))),
        };
      }
      return {
        top: Math.min(viewportH - 136, rect.bottom + 8),
        ...horizontal,
        maxHeight: Math.max(120, Math.min(260, Math.floor(spaceBelow))),
      };
    },
    []
  );

  const toggleDockMenu = useCallback(
    (menu: DockMenuId) => {
      if (activeDockMenu === menu) {
        closeDockMenus();
        return;
      }
      const pos = computeDockPopoverPosition(menu);
      if (!pos) {
        closeDockMenus();
        return;
      }
      setDockPopoverPos(pos);
      setActiveDockMenu(menu);
    },
    [activeDockMenu, closeDockMenus, computeDockPopoverPosition]
  );

  // Dismiss active dock dropdown on outside click, Escape, resize, or outside scroll
  useEffect(() => {
    if (!activeDockMenu) return;

    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const inAnyTrigger =
        (boostMenuRef.current && boostMenuRef.current.contains(target)) ||
        (recoveryMenuRef.current && recoveryMenuRef.current.contains(target)) ||
        (presetMenuRef.current && presetMenuRef.current.contains(target));
      const inDropdown =
        activeDropdownRef.current && activeDropdownRef.current.contains(target);
      if (!inAnyTrigger && !inDropdown) {
        closeDockMenus();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeDockMenus();
    };
    const onResize = () => closeDockMenus();
    const onScroll = (e: Event) => {
      if (
        activeDropdownRef.current &&
        e.target instanceof Node &&
        activeDropdownRef.current.contains(e.target)
      ) {
        return;
      }
      closeDockMenus();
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
  }, [activeDockMenu, closeDockMenus]);

  const trimmedBridgeVer = bridgeVersion.trim();
  const isV1Notice =
    connected &&
    Boolean(trimmedBridgeVer) &&
    trimmedBridgeVer.startsWith("1.") &&
    (scanKind === "competition" ||
      scanKind === "nation" ||
      scanKind === "national_team");

  const isV2NationalTeamNotice =
    connected &&
    Boolean(trimmedBridgeVer) &&
    trimmedBridgeVer.startsWith("2.") &&
    scanKind === "national_team";

  const versionNotice = isV1Notice || isV2NationalTeamNotice;
  const scanBlocked = !connected || versionNotice;

  const maxIndexForKind = SAFE_SCAN_MAX_INDEX[scanKind];
  const hasQuery = query.trim().length > 0;
  const hasUnifiedInput =
    scanKind === "person" ? nlQuery.trim().length > 0 || hasQuery : hasQuery;
  const hasEntityGenderFilter =
    scanKind !== "nation" && scoutFilters.gender !== "all";
  const activeQueryRuleCount = useMemo(
    () => queryGroup.rules.filter(isScoutRuleActive).length,
    [queryGroup.rules]
  );
  const hasActiveQueryGroupRules = activeQueryRuleCount > 0;
  const scoutFiltersActive =
    (scanKind === "person" &&
      (hasActiveUnifiedFilters(scoutFilters) || hasActiveQueryGroupRules)) ||
    (scanKind !== "person" && hasEntityGenderFilter);
  const detailFilterCount = useMemo(
    () => (scanKind === "person" ? countDetailUnifiedFilters(scoutFilters) : 0),
    [scanKind, scoutFilters]
  );
  const activeDetailChips = useMemo(
    () =>
      scanKind === "person"
        ? buildActiveDetailChips(scoutFilters, queryGroup, currencySymbol)
        : [],
    [scanKind, scoutFilters, queryGroup, currencySymbol]
  );

  // Active spoken language filter (single source of truth in UnifiedScoutFilters)
  const activeLanguageFilter = useMemo(
    () => (scanKind === "person" ? (scoutFilters.language ?? "").trim() : ""),
    [scanKind, scoutFilters.language]
  );
  const hasActiveLanguageFilter = activeLanguageFilter.length > 0;

  // Load full FM27 RAM language catalog once per connected session/save (silent fallback)
  useEffect(() => {
    if (!connected) return;
    const catalogKey = String(saveGuid ?? "connected");
    if (languagesCatalogKeyRef.current === catalogKey) return;
    let cancelled = false;
    bridgeApi
      .getRamLanguages()
      .then((res) => {
        if (cancelled || !mountedRef.current) return;
        if (res.ok && Array.isArray(res.languages) && res.languages.length > 0) {
          const seen = new Set<string>();
          const clean: RamLanguageEntry[] = [];
          for (const lang of res.languages) {
            const name = (lang?.name ?? "").trim();
            if (!name) continue;
            const key = name.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            clean.push({ ...lang, name });
          }
          clean.sort((a, b) => a.name.localeCompare(b.name));
          languagesCatalogKeyRef.current = catalogKey;
          setLanguagesCatalog(clean);
        }
      })
      .catch(() => {
        // Graceful silent fallback if Bridge lacks /api/ram/languages
      });
    return () => {
      cancelled = true;
    };
  }, [connected, saveGuid]);

  // Load the game's nation list (for the "Quốc tịch" scan filter) once per connected save
  const ensureNationsCatalog = useCallback(() => {
    if (!connected) return;
    const catalogKey = String(saveGuid ?? "connected");
    if (nationsCatalogKeyRef.current === catalogKey) return;
    nationsCatalogKeyRef.current = catalogKey;
    bridgeApi
      .getNations()
      .then((res) => {
        if (!mountedRef.current || nationsCatalogKeyRef.current !== catalogKey) return;
        if (res.ok && res.nations.length > 0) {
          const seen = new Set<string>();
          const clean: NationEntry[] = [];
          for (const nation of res.nations) {
            const name = (nation?.name ?? "").trim();
            if (!name) continue;
            const key = name.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            clean.push({ ...nation, name });
          }
          clean.sort((a, b) => a.name.localeCompare(b.name));
          setNationsCatalog(clean);
        } else {
          nationsCatalogKeyRef.current = null;
        }
      })
      .catch(() => {
        // Silent fallback: allow a retry on next open
        if (nationsCatalogKeyRef.current === catalogKey) nationsCatalogKeyRef.current = null;
      });
  }, [connected, saveGuid]);

  useEffect(() => {
    ensureNationsCatalog();
  }, [ensureNationsCatalog]);

  const unhydratedLanguageRefKeys = useMemo(() => {
    if (!connected || scanKind !== "person" || !hasActiveLanguageFilter) {
      return [] as string[];
    }
    const out: string[] = [];
    const seen = new Set<string>();
    for (const it of items) {
      if (!it.refKey || seen.has(it.refKey)) continue;
      if (it.kind !== "player" && it.kind !== "staff") continue;
      if (Array.isArray(it.languages)) continue;
      if (Object.prototype.hasOwnProperty.call(personLanguagesMap, it.refKey)) {
        continue;
      }
      seen.add(it.refKey);
      out.push(it.refKey);
    }
    return out;
  }, [connected, scanKind, hasActiveLanguageFilter, items, personLanguagesMap]);

  const hasPendingLanguageLookup =
    hasActiveLanguageFilter &&
    connected &&
    scanKind === "person" &&
    (personLanguagesLoading ||
      (!personLanguagesFailed && unhydratedLanguageRefKeys.length > 0));

  // Batch-hydrate spoken languages from RAM (<5ms) when language filter is active on person results
  useEffect(() => {
    if (!connected || scanKind !== "person" || !hasActiveLanguageFilter) {
      personLangSeqRef.current += 1;
      setPersonLanguagesLoading(false);
      setPersonLanguagesFailed(false);
      return;
    }

    const currentMap = personLanguagesMapRef.current;
    const missingRefKeys: string[] = [];
    const seen = new Set<string>();
    const uidToRefKey = new Map<number, string>();

    for (const it of items) {
      if (!it.refKey || seen.has(it.refKey)) continue;
      if (it.kind !== "player" && it.kind !== "staff") continue;
      if (Array.isArray(it.languages)) continue;
      if (Object.prototype.hasOwnProperty.call(currentMap, it.refKey)) {
        continue;
      }
      seen.add(it.refKey);
      missingRefKeys.push(it.refKey);
      if (typeof it.uid === "number" && it.uid > 0) {
        uidToRefKey.set(it.uid, it.refKey);
      }
    }

    if (missingRefKeys.length === 0) {
      setPersonLanguagesLoading(false);
      setPersonLanguagesFailed(false);
      return;
    }

    let cancelled = false;
    const seq = ++personLangSeqRef.current;
    setPersonLanguagesFailed(false);
    setPersonLanguagesLoading(true);

    bridgeApi
      .getRamPersonLanguages({ refKeys: missingRefKeys })
      .then((res) => {
        if (
          cancelled ||
          !mountedRef.current ||
          personLangSeqRef.current !== seq
        ) {
          return;
        }
        if (!res.ok && (!Array.isArray(res.items) || res.items.length === 0)) {
          setPersonLanguagesFailed(true);
          return;
        }
        const patch: Record<string, SpokenLanguageItem[]> = {};
        for (const rk of missingRefKeys) {
          patch[rk] = [];
        }
        if (Array.isArray(res.items)) {
          for (const entry of res.items) {
            if (!entry) continue;
            const targetKey =
              entry.refKey && seen.has(entry.refKey)
                ? entry.refKey
                : uidToRefKey.get(entry.uid) ?? entry.refKey;
            if (!targetKey) continue;
            patch[targetKey] = Array.isArray(entry.languages)
              ? entry.languages
              : [];
          }
        }
        setPersonLanguagesMap((prev) => {
          const merged = { ...prev, ...patch };
          const keys = Object.keys(merged);
          if (keys.length <= 2400) return merged;
          const keepSet = new Set(items.map((it) => it.refKey).filter(Boolean));
          const trimmed: Record<string, SpokenLanguageItem[]> = {};
          for (const k of keys.slice(-1600)) {
            trimmed[k] = merged[k];
          }
          for (const k of keepSet) {
            if (merged[k]) trimmed[k] = merged[k];
          }
          return trimmed;
        });
      })
      .catch(() => {
        if (
          cancelled ||
          !mountedRef.current ||
          personLangSeqRef.current !== seq
        ) {
          return;
        }
        setPersonLanguagesFailed(true);
      })
      .finally(() => {
        if (!cancelled && mountedRef.current && personLangSeqRef.current === seq) {
          setPersonLanguagesLoading(false);
        }
      });

    return () => {
      cancelled = true;
      personLangSeqRef.current += 1;
    };
  }, [connected, scanKind, hasActiveLanguageFilter, items]);

  const clearLanguageFilter = useCallback(() => {
    setScoutFilters((prev) =>
      prev.language ? { ...prev, language: "" } : prev
    );
  }, []);
  const nlParsed = useMemo(() => parseNaturalScoutQuery(nlQuery), [nlQuery]);
  const isMultiPageMode = hasUnifiedInput || scoutFiltersActive;
  const pageStep = isMultiPageMode
    ? SEARCH_PAGE_SIZE * MAX_SEARCH_PAGES
    : BROWSE_PAGE_SIZE;

  const parseDraftIndex = (kind: ScanEntityType = scanKind): number => {
    const maxIdx = SAFE_SCAN_MAX_INDEX[kind];
    const trimmedDraft = indexDraft.trim();
    if (!trimmedDraft) return 0;
    const parsed = parseInt(trimmedDraft, 10);
    if (!Number.isFinite(parsed) || Number.isNaN(parsed)) {
      return Math.max(0, Math.min(maxIdx, startIdx));
    }
    return Math.max(0, Math.min(maxIdx, parsed));
  };

  // ---------------- Global Search ----------------

  const runGlobalSearch = async (rawQ = globalQuery) => {
    if (!onGlobalSearch || !connected) return;
    const trimmed = rawQ.trim();
    if (!trimmed) {
      setGlobalResults([]);
      setGlobalLastQuery("");
      return;
    }

    const seq = ++globalSeqRef.current;
    setGlobalLoading(true);
    setGlobalCat("all");
    try {
      const results = await onGlobalSearch(trimmed);
      if (!mountedRef.current || globalSeqRef.current !== seq) return;
      const safe = Array.isArray(results) ? results : [];
      setGlobalResults(safe);
      setGlobalLastQuery(trimmed);
      if (safe.length === 0) {
        onToast(
          "Không có kết quả toàn cầu",
          `FM27 không tìm thấy đối tượng nào khớp "${trimmed}".`,
          "info"
        );
      }
    } catch (e) {
      if (!mountedRef.current || globalSeqRef.current !== seq) return;
      onToast(
        "Lỗi tìm kiếm toàn cầu",
        e instanceof Error ? e.message : String(e),
        "error"
      );
    } finally {
      if (mountedRef.current && globalSeqRef.current === seq) {
        setGlobalLoading(false);
      }
    }
  };

  const globalGenderFiltered = useMemo(() => {
    if (globalGender === "all") return globalResults;
    return globalResults.filter((r) => matchesGenderFilter(r, globalGender));
  }, [globalResults, globalGender]);

  const globalCategoryCounts = useMemo(() => {
    const counts: Record<GlobalCategoryFilter, number> = {
      all: globalGenderFiltered.length,
      person: 0,
      club: 0,
      competition: 0,
      nation: 0,
      national_team: 0,
    };
    for (const r of globalGenderFiltered) {
      if (r.kind in counts) {
        counts[r.kind] += 1;
      }
    }
    return counts;
  }, [globalGenderFiltered]);

  const filteredGlobalResults = useMemo(() => {
    if (globalCat === "all") return globalGenderFiltered;
    return globalGenderFiltered.filter((r) => r.kind === globalCat);
  }, [globalGenderFiltered, globalCat]);

  // ---------------- In-Game Shortlists ----------------

  const loadShortlist = useCallback(
    async (kind: ShortlistKind, index?: number, silentToast = false) => {
      if (!onLoadShortlists || !connected) return;
      const seq = ++shortlistSeqRef.current;
      setShortlistLoading(true);
      setShortlistError(null);
      try {
        const res = await onLoadShortlists(kind, index);
        if (!mountedRef.current || shortlistSeqRef.current !== seq) return;
        if (!res.ok) {
          const msg = res.error || "Không thể đọc Shortlist từ FM27 Bridge.";
          setShortlistError(msg);
          if (!silentToast) {
            onToast("Lỗi đọc Shortlist FM27", msg, "error");
          }
          return;
        }
        setShortlistKind(res.kind ?? kind);
        setShortlistList(Array.isArray(res.shortlists) ? res.shortlists : []);
        setShortlistSelectedIndex(
          typeof res.selectedIndex === "number"
            ? res.selectedIndex
            : index ?? 0
        );
        setShortlistItems(Array.isArray(res.items) ? res.items : []);
        setShortlistLoaded(true);
      } catch (e) {
        if (!mountedRef.current || shortlistSeqRef.current !== seq) return;
        const msg = e instanceof Error ? e.message : String(e);
        setShortlistError(msg);
        if (!silentToast) {
          onToast("Lỗi đọc Shortlist FM27", msg, "error");
        }
      } finally {
        if (mountedRef.current && shortlistSeqRef.current === seq) {
          setShortlistLoading(false);
        }
      }
    },
    [onLoadShortlists, connected, onToast]
  );

  // Auto-load shortlist on first entry when connected
  useEffect(() => {
    if (
      effectiveMode === "shortlist" &&
      connected &&
      onLoadShortlists &&
      !shortlistLoaded &&
      !shortlistLoading &&
      !shortlistError
    ) {
      loadShortlist(shortlistKind, undefined, true);
    }
  }, [
    effectiveMode,
    connected,
    onLoadShortlists,
    shortlistLoaded,
    shortlistLoading,
    shortlistError,
    shortlistKind,
    loadShortlist,
  ]);

  const handleSwitchShortlistKind = (nextKind: ShortlistKind) => {
    if (nextKind === shortlistKind) return;
    shortlistSeqRef.current += 1;
    setSelectedKeys(new Set());
    setTableSort({ key: null, dir: "desc" });
    closeDockMenus();
    setShortlistQuery("");
    setShortlistKind(nextKind);
    setShortlistList([]);
    setShortlistSelectedIndex(0);
    setShortlistItems([]);
    setShortlistError(null);
    setShortlistLoaded(false);
    if (connected && onLoadShortlists) {
      loadShortlist(nextKind);
    }
  };

  const handleSelectShortlistTab = (idx: number) => {
    if (shortlistLoading) return;
    if (idx === shortlistSelectedIndex && shortlistLoaded && !shortlistError) {
      return;
    }
    setSelectedKeys(new Set());
    closeDockMenus();
    setShortlistSelectedIndex(idx);
    if (connected && onLoadShortlists) {
      loadShortlist(shortlistKind, idx);
    }
  };

  // FM-Arena Meta Score cache for player rows (Scan + Shortlist)
  const metaScoreMap = useMemo(() => {
    const map = new Map<string, MetaScoreResult>();
    const addList = (list: ScanItem[]) => {
      for (const it of list) {
        const key = getScanItemKey(it);
        if (map.has(key)) continue;
        const res = computeScanItemMetaScore(it, customWeightProfile);
        if (res) {
          map.set(key, res);
        }
      }
    };
    if (scanKind === "person") addList(items);
    if (shortlistItems.length > 0) addList(shortlistItems);
    return map;
  }, [items, shortlistItems, scanKind, customWeightProfile]);

  const getEffectiveMetaScore = useCallback(
    (item: ScanItem): number | null => {
      const res = metaScoreMap.get(getScanItemKey(item));
      if (!res) return null;
      return customWeightProfile && typeof res.customScore === "number"
        ? res.customScore
        : res.metaScore;
    },
    [metaScoreMap, customWeightProfile]
  );

  const hasActiveShortlistRules = useMemo(
    () =>
      shortlistQueryGroup.rules.some(isScoutRuleActive) ||
      Boolean(
        shortlistBaseFilters && hasActiveUnifiedFilters(shortlistBaseFilters)
      ),
    [shortlistQueryGroup.rules, shortlistBaseFilters]
  );

  const filteredShortlistItems = useMemo(() => {
    let base = shortlistItems;
    const trimmed = shortlistQuery.trim();
    if (trimmed) {
      base = base.filter((it) => {
        const haystack = `${it.name} ${it.uid} ${it.nationality ?? ""} ${
          it.position ?? ""
        } ${it.clubName ?? ""}`;
        return matchesQuery(haystack, trimmed);
      });
    }
    if (shortlistBaseFilters && hasActiveUnifiedFilters(shortlistBaseFilters)) {
      base = base.filter((it) =>
        matchesUnifiedBaseFiltersInMemory(it, shortlistBaseFilters, gameDate)
      );
    }
    if (shortlistQueryGroup.rules.some(isScoutRuleActive)) {
      base = base.filter((it) => {
        const effectiveMeta = getEffectiveMetaScore(it);
        const inGameMonths = estimateInGameContractMonths(
          it.contractExpiry,
          gameDate
        );
        return evaluateScoutQueryGroup(
          {
            ...it,
            isNewgen: isLikelyNewgen(it.uid, it.isNewgen),
            metaScore: effectiveMeta ?? undefined,
            contractMonths: inGameMonths ?? undefined,
          },
          shortlistQueryGroup
        );
      });
    }
    return base;
  }, [
    shortlistItems,
    shortlistQuery,
    shortlistBaseFilters,
    shortlistQueryGroup,
    getEffectiveMetaScore,
    gameDate,
  ]);

  // ---------------- Database Scan & Advanced Genie Scout ----------------

  const stopScan = () => {
    abortRef.current = true;
    scanSeqRef.current += 1;
    setLoading(false);
    setSmartScanning(false);
    setProgress(null);
    onToast(
      "Đã dừng quét Database",
      items.length > 0
        ? `Giữ nguyên ${items.length} kết quả đã tìm thấy.`
        : undefined,
      "info"
    );
  };

  const handleSwitchViewMode = (nextMode: ViewMode) => {
    if (nextMode === viewMode) return;
    // Immediately abort any active multi-page scan, global search, or shortlist fetch on mode switch
    abortRef.current = true;
    scanSeqRef.current += 1;
    globalSeqRef.current += 1;
    shortlistSeqRef.current += 1;
    setLoading(false);
    setSmartScanning(false);
    setProgress(null);
    setGlobalLoading(false);
    setShortlistLoading(false);
    setSelectedKeys(new Set());
    setTableSort({ key: null, dir: "desc" });
    closeDockMenus();
    setViewMode(nextMode);
  };

  const handleKindSwitch = (nextKind: ScanEntityType) => {
    if (nextKind === scanKind) return;
    abortRef.current = true;
    scanSeqRef.current += 1;
    setLoading(false);
    setSmartScanning(false);
    setSmartMeta(null);
    setProgress(null);
    setChipFilter("all");
    setIndexDraftDirty(false);
    setSelectedKeys(new Set());
    setTableSort({ key: null, dir: "desc" });
    closeDockMenus();
    if (nextKind !== "person") {
      setScoutFilters(cloneUnifiedFilters(EMPTY_UNIFIED_FILTERS));
      setQueryGroup(EMPTY_QUERY_GROUP);
      setActiveSavedFilterId(null);
      setQueryDrawerOpen(false);
      setQueryBuilderExpanded(false);
      setSavePopoverExpanded(false);
      setDetailModalOpen(false);
    }
    setNlQuery("");
    lastAppliedNlRef.current = "";
    onQueryChange("");
    updateLastScannedEnd(null);
    updateLastSearchedQuery("");
    updateLastSearchedSignature("");
    onScanKindChange(nextKind);
    onStartIdxChange(0);
    setIndexDraft("0");
    onItemsChange([]);
  };

  const runScan = async (
    nextStart = startIdx,
    nextKind = scanKind,
    nextQuery = query,
    nextFilters = scoutFilters,
    nextQueryGroup = queryGroup
  ) => {
    const blockedForKind =
      !connected ||
      (Boolean(trimmedBridgeVer) &&
        trimmedBridgeVer.startsWith("1.") &&
        (nextKind === "competition" ||
          nextKind === "nation" ||
          nextKind === "national_team")) ||
      (Boolean(trimmedBridgeVer) &&
        trimmedBridgeVer.startsWith("2.") &&
        nextKind === "national_team");
    if (blockedForKind) return;

    const seq = ++scanSeqRef.current;
    abortRef.current = false;
    setLoading(true);
    setChipFilter("all");
    setIndexDraftDirty(false);

    const maxIndexForNextKind = SAFE_SCAN_MAX_INDEX[nextKind];
    const safeStart = Math.max(
      0,
      Math.min(
        maxIndexForNextKind,
        Number.isFinite(nextStart) ? Math.floor(nextStart) : 0
      )
    );
    const trimmed = nextQuery.trim();
    const normalizedFilters =
      nextKind === "person"
        ? normalizeUnifiedFilters(nextFilters)
        : nextKind === "nation"
        ? cloneUnifiedFilters(EMPTY_UNIFIED_FILTERS)
        : { ...EMPTY_UNIFIED_FILTERS, gender: nextFilters.gender };
    if (
      nextKind === "person" &&
      !unifiedFiltersEqual(nextFilters, normalizedFilters)
    ) {
      setScoutFilters(normalizedFilters);
    }

    const compiledPerson =
      nextKind === "person"
        ? compileBridgeScoutParams(
            normalizedFilters,
            nextQueryGroup,
            trimmed,
            DEFAULT_SCOUT_LIMIT
          )
        : null;
    const usePersonFilters = Boolean(
      compiledPerson && compiledPerson.hasAnyScanCriteria
    );
    const useEntityGenderFilter =
      nextKind !== "person" &&
      nextKind !== "nation" &&
      normalizedFilters.gender !== "all";
    const filterParams =
      nextKind === "person" && compiledPerson
        ? (() => {
            const { query: _q, ...rest } = compiledPerson.params;
            return rest;
          })()
        : useEntityGenderFilter
        ? { gender: normalizedFilters.gender }
        : {};

    updateLastSearchedQuery(trimmed);
    updateLastSearchedSignature(
      buildUnifiedSearchSignature(
        nextKind,
        trimmed,
        normalizedFilters,
        nextQueryGroup
      )
    );
    onStartIdxChange(safeStart);
    setIndexDraft(String(safeStart));

    try {
      // Branch 1: Smart Discovery for Person queries / Genie Scout filters starting at Index 0
      if (
        nextKind === "person" &&
        safeStart === 0 &&
        (usePersonFilters || Boolean(trimmed))
      ) {
        setProgress(null);
        setSmartScanning(true);
        setSmartMeta(null);
        updateLastScannedEnd(null);
        onItemsChange([]);

        let needFallback = false;
        try {
          const effectiveScoutLimit =
            compiledPerson?.recommendedLimit ?? SMART_SCOUT_LIMIT;
          const res = await bridgeApi.scoutSmart({
            ...filterParams,
            query: trimmed || undefined,
            limit: effectiveScoutLimit,
          });
          if (
            !mountedRef.current ||
            abortRef.current ||
            scanSeqRef.current !== seq
          ) {
            return;
          }

          if (res.ok !== false && !res.error) {
            const deduped = dedupeScanItems(res.items ?? []);
            const turboRes = res as {
              ramTurbo?: boolean;
              ramScanMs?: number;
              elapsedMs?: number;
            };
            const scannedCount = res.scanned ?? 0;
            const meta: SmartScoutMeta = {
              scanned: scannedCount,
              eliteClubsScanned: res.eliteClubsScanned ?? 0,
              bandsScanned: res.bandsScanned ?? 0,
              ramTurbo: Boolean(turboRes.ramTurbo) || scannedCount >= 50_000,
              ramScanMs:
                typeof turboRes.ramScanMs === "number" &&
                Number.isFinite(turboRes.ramScanMs)
                  ? turboRes.ramScanMs
                  : undefined,
              elapsedMs:
                typeof turboRes.elapsedMs === "number" &&
                Number.isFinite(turboRes.elapsedMs)
                  ? turboRes.elapsedMs
                  : undefined,
            };
            onItemsChange(deduped);
            setSmartMeta(meta);
            updateLastScannedEnd(null);
            if (deduped.length === 0) {
              const durationStr = formatScanDurationMs(
                meta.elapsedMs ?? meta.ramScanMs
              );
              onToast(
                "Không tìm thấy hồ sơ khớp",
                meta.ramTurbo
                  ? `Đã quét nhanh toàn bộ ${meta.scanned.toLocaleString("en-US")} nhân sự trong save${
                      durationStr ? ` (${durationStr})` : ""
                    }. Thử nới nhẹ điều kiện lọc.`
                  : `Smart Scout đã quét ${meta.scanned.toLocaleString("en-US")} hồ sơ (${meta.eliteClubsScanned} CLB lớn, ${meta.bandsScanned} dải). Thử nới nhẹ điều kiện lọc.`,
                "info"
              );
            }
            return;
          }

          const errMsg = res.error ?? "Smart Scout không được hỗ trợ";
          if (isUnsupportedScoutRouteError(errMsg)) {
            needFallback = true;
          } else {
            throw new Error(errMsg);
          }
        } catch (smartErr) {
          if (
            !mountedRef.current ||
            abortRef.current ||
            scanSeqRef.current !== seq
          ) {
            return;
          }
          const errMsg =
            smartErr instanceof Error ? smartErr.message : String(smartErr);
          if (isUnsupportedScoutRouteError(errMsg)) {
            needFallback = true;
          } else {
            throw smartErr;
          }
        }

        if (needFallback) {
          // Automatic Client-Side Multi-Band Fallback for older Bridges (pre-v5.3)
          setSmartScanning(false);
          const bands =
            normalizedFilters.role === "staff"
              ? SMART_FALLBACK_STAFF_BANDS
              : SMART_FALLBACK_PLAYER_BANDS;
          const sortByPa = Boolean(
            normalizedFilters.maxAge ||
              normalizedFilters.minPa ||
              normalizedFilters.minGap
          );
          const accumulated: ScanItem[] = [];
          const seen = new Set<string>();
          let totalScanned = 0;
          let bandsScanned = 0;
          const totalProbeSteps = bands.length * SMART_FALLBACK_PAGES_PER_BAND;
          let stepCounter = 0;

          for (let bIdx = 0; bIdx < bands.length; bIdx++) {
            if (
              !mountedRef.current ||
              abortRef.current ||
              scanSeqRef.current !== seq ||
              accumulated.length >= SMART_FALLBACK_MAX_MATCHES
            ) {
              break;
            }
            const bandStart = bands[bIdx];
            if (bandStart > maxIndexForNextKind) break;

            // When person filters are active, probe band for raw records before scanning 2 pages
            if (usePersonFilters) {
              const probe = await bridgeApi.scanDatabase({
                type: "person",
                start: bandStart,
                count: 4,
                query: "",
              });
              if (
                !mountedRef.current ||
                abortRef.current ||
                scanSeqRef.current !== seq
              ) {
                break;
              }
              if (probe.start < bandStart || (probe.items ?? []).length === 0) {
                stepCounter += SMART_FALLBACK_PAGES_PER_BAND;
                continue;
              }
            }

            let bandActive = false;
            for (let p = 0; p < SMART_FALLBACK_PAGES_PER_BAND; p++) {
              if (
                !mountedRef.current ||
                abortRef.current ||
                scanSeqRef.current !== seq ||
                accumulated.length >= SMART_FALLBACK_MAX_MATCHES
              ) {
                break;
              }
              const pageStart = bandStart + p * SEARCH_PAGE_SIZE;
              if (pageStart > maxIndexForNextKind) break;
              const remaining = maxIndexForNextKind - pageStart + 1;
              const reqCount = Math.max(
                1,
                Math.min(SEARCH_PAGE_SIZE, remaining)
              );
              const expectedEnd = Math.min(
                maxIndexForNextKind,
                pageStart + reqCount - 1
              );

              stepCounter += 1;
              setProgress({
                scannedFrom: bandStart,
                scannedTo: expectedEnd,
                matched: accumulated.length,
                page: Math.min(stepCounter, totalProbeSteps),
                totalPages: totalProbeSteps,
                isFallbackBand: true,
              });

              const res = await bridgeApi.scanDatabase({
                type: "person",
                start: pageStart,
                count: reqCount,
                query: "",
                ...filterParams,
              });

              if (
                !mountedRef.current ||
                abortRef.current ||
                scanSeqRef.current !== seq
              ) {
                break;
              }
              if (res.start < pageStart) {
                break;
              }

              const batch = res.items ?? [];
              if (!usePersonFilters && p === 0 && batch.length === 0) {
                stepCounter += SMART_FALLBACK_PAGES_PER_BAND - 1 - p;
                break;
              }

              bandActive = true;
              totalScanned += Math.max(0, res.count || reqCount);

              let addedThisPage = false;
              for (const it of batch) {
                if (accumulated.length >= SMART_FALLBACK_MAX_MATCHES) break;
                if (trimmed) {
                  const haystack = `${it.name} ${it.uid} ${it.index} #${it.index} ${
                    it.nationality ?? ""
                  } ${it.position ?? ""} ${it.clubName ?? ""}`;
                  if (!matchesQuery(haystack, trimmed)) continue;
                }
                const dedupeKey =
                  it.refKey || `${it.kind}::${it.uid}::${it.index}`;
                if (seen.has(dedupeKey)) continue;
                seen.add(dedupeKey);
                accumulated.push(it);
                addedThisPage = true;
              }

              setProgress({
                scannedFrom: bandStart,
                scannedTo: expectedEnd,
                matched: accumulated.length,
                page: Math.min(stepCounter, totalProbeSteps),
                totalPages: totalProbeSteps,
                isFallbackBand: true,
              });

              if (addedThisPage) {
                onItemsChange(sortSmartFallbackItems(accumulated, sortByPa));
              }

              if (!usePersonFilters && batch.length === 0) {
                break;
              }
            }

            if (bandActive) {
              bandsScanned += 1;
            }
          }

          if (!mountedRef.current || scanSeqRef.current !== seq) return;
          const sorted = sortSmartFallbackItems(accumulated, sortByPa);
          onItemsChange(sorted);
          setSmartMeta({
            scanned: totalScanned,
            eliteClubsScanned: 0,
            bandsScanned,
            fallback: true,
          });
          updateLastScannedEnd(null);
          if (!abortRef.current && sorted.length === 0) {
            onToast(
              "Không tìm thấy hồ sơ khớp",
              `Quét đa dải đã duyệt ${totalScanned.toLocaleString("en-US")} hồ sơ (${bandsScanned} dải). Thử nới nhẹ điều kiện lọc hoặc nhập Index thủ công.`,
              "info"
            );
          }
          return;
        }
      }

      // Branch 2: Plain browse (no query & no active filters)
      setSmartScanning(false);
      setSmartMeta(null);

      if (!trimmed && !usePersonFilters && !useEntityGenderFilter) {
        setProgress(null);
        updateLastScannedEnd(null);
        const remaining = maxIndexForNextKind - safeStart + 1;
        const reqCount = Math.max(1, Math.min(BROWSE_PAGE_SIZE, remaining));
        const res = await bridgeApi.scanDatabase({
          type: nextKind,
          start: safeStart,
          count: reqCount,
          query: "",
        });
        if (!mountedRef.current || scanSeqRef.current !== seq) return;
        onItemsChange(res.items ?? []);
        return;
      }

      // Branch 3: Contiguous Multi-Page Scan (manual offset > 0 or non-person kinds)
      const accumulated: ScanItem[] = [];
      const seen = new Set<string>();
      let consecutiveEmpty = 0;
      let scannedEnd = safeStart;
      updateLastScannedEnd(null);

      onItemsChange([]);

      for (let page = 0; page < MAX_SEARCH_PAGES; page++) {
        if (
          !mountedRef.current ||
          abortRef.current ||
          scanSeqRef.current !== seq
        ) {
          break;
        }

        const pageStart = safeStart + page * SEARCH_PAGE_SIZE;
        if (pageStart > maxIndexForNextKind) break;

        const remaining = maxIndexForNextKind - pageStart + 1;
        const reqCount = Math.max(1, Math.min(SEARCH_PAGE_SIZE, remaining));
        const expectedEnd = Math.min(
          maxIndexForNextKind,
          pageStart + reqCount - 1
        );

        setProgress({
          scannedFrom: safeStart,
          scannedTo: expectedEnd,
          matched: accumulated.length,
          page: page + 1,
          totalPages: MAX_SEARCH_PAGES,
        });

        const res = await bridgeApi.scanDatabase({
          type: nextKind,
          start: pageStart,
          count: reqCount,
          query: "",
          ...filterParams,
        });

        if (
          !mountedRef.current ||
          abortRef.current ||
          scanSeqRef.current !== seq
        ) {
          break;
        }

        // Guard against Bridge clamping start below pageStart at table end
        if (res.start < pageStart) {
          break;
        }

        const actualEnd = Math.min(
          maxIndexForNextKind,
          res.start + Math.max(1, res.count) - 1
        );
        scannedEnd = actualEnd;
        updateLastScannedEnd(scannedEnd);

        const batch = res.items ?? [];
        if (batch.length === 0) {
          if (!usePersonFilters && !useEntityGenderFilter) {
            consecutiveEmpty += 1;
            if (consecutiveEmpty >= 2) break;
          }
        } else {
          consecutiveEmpty = 0;
          let addedThisPage = false;
          for (const it of batch) {
            if (
              useEntityGenderFilter &&
              !matchesGenderFilter(it, normalizedFilters.gender)
            ) {
              continue;
            }
            if (trimmed) {
              const haystack = `${it.name} ${it.uid} ${it.index} #${it.index} ${
                it.nationality ?? ""
              } ${it.position ?? ""} ${it.clubName ?? ""}`;
              if (!matchesQuery(haystack, trimmed)) continue;
            }
            const dedupeKey = it.refKey || `${it.kind}::${it.uid}::${it.index}`;
            if (seen.has(dedupeKey)) continue;
            seen.add(dedupeKey);
            accumulated.push(it);
            addedThisPage = true;
          }

          setProgress({
            scannedFrom: safeStart,
            scannedTo: actualEnd,
            matched: accumulated.length,
            page: page + 1,
            totalPages: MAX_SEARCH_PAGES,
          });

          if (addedThisPage) {
            onItemsChange([...accumulated]);
          }
        }

        if (res.start + res.count > maxIndexForNextKind) {
          break;
        }
      }

      if (!mountedRef.current || scanSeqRef.current !== seq) return;

      updateLastScannedEnd(scannedEnd);
      onItemsChange([...accumulated]);
      if (!abortRef.current && accumulated.length === 0) {
        const nextHint =
          scannedEnd < maxIndexForNextKind
            ? `Hãy bấm Trang sau (từ #${scannedEnd + 1}) hoặc dùng "Đọc màn hình đang xem".`
            : `Đã chạm cuối giới hạn quét (#${maxIndexForNextKind.toLocaleString("en-US")}).`;
        onToast(
          "Không tìm thấy bản ghi khớp",
          `Đã quét #${safeStart}..#${scannedEnd}. ${nextHint}`,
          "info"
        );
      }
    } catch (e) {
      if (!mountedRef.current || scanSeqRef.current !== seq) return;
      onToast(
        "Lỗi quét Database",
        e instanceof Error ? e.message : String(e),
        "error"
      );
    } finally {
      if (mountedRef.current && scanSeqRef.current === seq) {
        setLoading(false);
        setSmartScanning(false);
        setProgress(null);
      }
    }
  };

  const resolvePersonSearchInputs = (): {
    nextQuery: string;
    nextFilters: UnifiedScoutFilters;
    appliedNl: boolean;
  } => {
    const trimmedNl = nlQuery.trim();
    if (trimmedNl && trimmedNl !== lastAppliedNlRef.current) {
      const parsed = parseNaturalScoutQuery(trimmedNl);
      if (parsed.summaryChips.length > 0) {
        const { filters: nextFilters, residualQuery } =
          applyNaturalQueryToUnifiedFilters(parsed);
        setScoutFilters(nextFilters);
        setActiveSavedFilterId(null);
        // Replace FMRTE command text with only the residual name/UID so parsed chips
        // never go stale and Detail Filter Modal never receives a raw FMRTE command.
        setNlQuery(residualQuery);
        lastAppliedNlRef.current = residualQuery;
        onQueryChange(residualQuery);
        return {
          nextQuery: residualQuery,
          nextFilters,
          appliedNl: true,
        };
      }

      // Plain name or UID search: keep manual scoutFilters intact
      lastAppliedNlRef.current = trimmedNl;
      const normalizedFilters = normalizeUnifiedFilters(scoutFilters);
      if (!unifiedFiltersEqual(scoutFilters, normalizedFilters)) {
        setScoutFilters(normalizedFilters);
      }
      onQueryChange(trimmedNl);
      return {
        nextQuery: trimmedNl,
        nextFilters: normalizedFilters,
        appliedNl: false,
      };
    }

    const normalizedFilters = normalizeUnifiedFilters(scoutFilters);
    if (!unifiedFiltersEqual(scoutFilters, normalizedFilters)) {
      setScoutFilters(normalizedFilters);
    }
    const nextQuery = trimmedNl ? query : "";
    if (!trimmedNl && query !== "") {
      onQueryChange("");
    }
    return {
      nextQuery,
      nextFilters: normalizedFilters,
      appliedNl: false,
    };
  };

  const commitIndexAndScan = () => {
    if (scanBlocked || loading) return;
    let nextQuery = query;
    let normalizedFilters = cloneUnifiedFilters(EMPTY_UNIFIED_FILTERS);
    let appliedNl = false;

    if (scanKind === "person") {
      const resolved = resolvePersonSearchInputs();
      nextQuery = resolved.nextQuery;
      normalizedFilters = resolved.nextFilters;
      appliedNl = resolved.appliedNl;
    } else if (scanKind !== "nation") {
      normalizedFilters = {
        ...EMPTY_UNIFIED_FILTERS,
        gender: scoutFilters.gender,
      };
    }

    const nextSig = buildUnifiedSearchSignature(
      scanKind,
      nextQuery,
      normalizedFilters,
      queryGroup
    );
    const isNewSearchCriteria =
      appliedNl ||
      (nextSig !== lastSearchedSigRef.current &&
        (nextQuery.trim().length > 0 ||
          (scanKind === "person" &&
            (hasActiveUnifiedFilters(normalizedFilters) ||
              hasActiveQueryGroupRules)) ||
          (scanKind !== "person" &&
            scanKind !== "nation" &&
            normalizedFilters.gender !== "all") ||
          lastSearchedSigRef.current !== ""));
    // Reset index to 0 when query or any Scout filter changed (unless user manually edited indexDraft)
    const parsed =
      isNewSearchCriteria && !indexDraftDirty ? 0 : parseDraftIndex();
    runScan(parsed, scanKind, nextQuery, normalizedFilters, queryGroup);
  };

  const applyScoutPreset = (preset: UnifiedScoutPreset) => {
    if (loading) return;
    const alreadyActive =
      unifiedFiltersEqual(scoutFilters, preset.filters) &&
      !hasActiveQueryGroupRules &&
      !activeSavedFilterId;
    const nextFilters = alreadyActive
      ? cloneUnifiedFilters(EMPTY_UNIFIED_FILTERS)
      : cloneUnifiedFilters(preset.filters);
    setScoutFilters(nextFilters);
    setQueryGroup(EMPTY_QUERY_GROUP);
    setActiveSavedFilterId(null);
    setNlQuery("");
    lastAppliedNlRef.current = "";
    onQueryChange("");
    if (alreadyActive) {
      setSmartMeta(null);
      setChipFilter("all");
      setIndexDraftDirty(false);
      updateLastScannedEnd(null);
      updateLastSearchedQuery("");
      updateLastSearchedSignature("");
      onStartIdxChange(0);
      setIndexDraft("0");
      onItemsChange([]);
      return;
    }
    if (!scanBlocked) {
      const targetStart = indexDraftDirty ? parseDraftIndex("person") : 0;
      runScan(targetStart, "person", "", nextFilters, EMPTY_QUERY_GROUP);
    }
  };

  const resetScoutFilters = () => {
    setScoutFilters(cloneUnifiedFilters(EMPTY_UNIFIED_FILTERS));
    setQueryGroup(EMPTY_QUERY_GROUP);
    setActiveSavedFilterId(null);
    setActivePositionContext(null);
    onClearPositionScoutIntent?.();
    setNlQuery("");
    lastAppliedNlRef.current = "";
    onQueryChange("");
    setSmartMeta(null);
    setChipFilter("all");
    setIndexDraftDirty(false);
    updateLastScannedEnd(null);
    updateLastSearchedQuery("");
    updateLastSearchedSignature("");
    onStartIdxChange(0);
    setIndexDraft("0");
    onItemsChange([]);
  };

  const clearPostScanFilters = () => {
    setScoutFilters((prev) => ({
      ...prev,
      club: "",
      language: "",
      injuredOnly: false,
      ...(scanKind !== "person" && scanKind !== "nation"
        ? { gender: "all" as UnifiedScoutGender }
        : {}),
    }));
    setQueryGroup(EMPTY_QUERY_GROUP);
    setActiveSavedFilterId(null);
    setChipFilter("all");
  };

  const handleDismissDetailChip = (chip: ActiveFilterChip) => {
    if (loading) return;
    if (chip.removePatch) {
      setScoutFilters((prev) => ({ ...prev, ...chip.removePatch }));
      setActiveSavedFilterId(null);
      return;
    }
    if (chip.removeAttrKey) {
      setScoutFilters((prev) => ({
        ...prev,
        attrRules: prev.attrRules.filter(
          (r) => r.attrKey !== chip.removeAttrKey
        ),
      }));
      setActiveSavedFilterId(null);
      return;
    }
    if (chip.removeQueryRuleId) {
      setQueryGroup((prev) => ({
        ...prev,
        rules: prev.rules.filter((r) => r.id !== chip.removeQueryRuleId),
      }));
      setActiveSavedFilterId(null);
    }
  };

  const cycleNewgenMode = () => {
    if (loading) return;
    setScoutFilters((prev) => {
      const next: UnifiedNewgenMode =
        prev.newgen === "all"
          ? "only"
          : prev.newgen === "only"
          ? "exclude"
          : "all";
      return { ...prev, newgen: next };
    });
    setActiveSavedFilterId(null);
  };

  const ensurePersonKindClean = () => {
    if (scanKind !== "person") {
      onScanKindChange("person");
      onItemsChange([]);
      setSmartMeta(null);
      setChipFilter("all");
      updateLastScannedEnd(null);
      updateLastSearchedQuery("");
      updateLastSearchedSignature("");
      onStartIdxChange(0);
      setIndexDraft("0");
      setIndexDraftDirty(false);
    }
  };

  const transferGlobalSearchToScout = () => {
    const q = globalQuery.trim();
    handleSwitchViewMode("scan");
    const wasNonPerson = scanKind !== "person";
    ensurePersonKindClean();

    if (!q) {
      if (wasNonPerson) {
        setScoutFilters(cloneUnifiedFilters(EMPTY_UNIFIED_FILTERS));
        setQueryGroup(EMPTY_QUERY_GROUP);
        setActiveSavedFilterId(null);
        setNlQuery("");
        lastAppliedNlRef.current = "";
        onQueryChange("");
      }
      return;
    }

    const parsed = parseNaturalScoutQuery(q);
    if (parsed.summaryChips.length > 0) {
      const { filters: nextFilters, residualQuery } =
        applyNaturalQueryToUnifiedFilters(parsed);
      setScoutFilters(nextFilters);
      setQueryGroup(EMPTY_QUERY_GROUP);
      setActiveSavedFilterId(null);
      setNlQuery(residualQuery);
      lastAppliedNlRef.current = residualQuery;
      onQueryChange(residualQuery);
      if (connected) {
        void runScan(0, "person", residualQuery, nextFilters, EMPTY_QUERY_GROUP);
      }
    } else {
      const cleanFilters = cloneUnifiedFilters(EMPTY_UNIFIED_FILTERS);
      setScoutFilters(cleanFilters);
      setQueryGroup(EMPTY_QUERY_GROUP);
      setActiveSavedFilterId(null);
      setNlQuery(q);
      lastAppliedNlRef.current = q;
      onQueryChange(q);
      if (connected) {
        void runScan(0, "person", q, cleanFilters, EMPTY_QUERY_GROUP);
      }
    }
  };

  const applyPositionScoutProfile = (
    intent: PositionScoutIntent,
    mode: PositionScoutProfileMode
  ) => {
    const nextFilters = buildPositionScoutFilters(intent, mode);
    setViewMode("scan");
    onScanKindChange("person");
    setScoutFilters(nextFilters);
    setQueryGroup(EMPTY_QUERY_GROUP);
    setActiveSavedFilterId(null);
    setNlQuery("");
    lastAppliedNlRef.current = "";
    onQueryChange("");
    setActivePositionContext({ intent, mode });
    if (connected) {
      void runScan(0, "person", "", nextFilters, EMPTY_QUERY_GROUP);
    }
  };

  useEffect(() => {
    if (!positionScoutIntent || positionScoutIntent.id === lastPositionIntentIdRef.current) {
      return;
    }
    lastPositionIntentIdRef.current = positionScoutIntent.id;
    applyPositionScoutProfile(
      positionScoutIntent,
      positionScoutIntent.profileMode ?? "all"
    );
    onClearPositionScoutIntent?.();
  }, [positionScoutIntent, connected]);

  const handleApplySavedFilter = (filter: SavedScoutFilter) => {
    if (loading) return;
    if (activeSavedFilterId === filter.id) {
      resetScoutFilters();
      return;
    }

    const nextGroup = cloneQueryGroup(filter.queryGroup);
    const nextFilters =
      parseSavedBaseFiltersToUnified(filter.baseFilters) ??
      cloneUnifiedFilters(EMPTY_UNIFIED_FILTERS);
    ensurePersonKindClean();
    setActiveSavedFilterId(filter.id);
    setScoutFilters(nextFilters);
    setQueryGroup(nextGroup);
    setNlQuery("");
    lastAppliedNlRef.current = "";
    onQueryChange("");
    setIndexDraftDirty(false);

    if (connected) {
      void runScan(0, "person", "", nextFilters, nextGroup);
    }

    onToast("Đã áp dụng bộ lọc Scout", filter.name, "info");
  };

  const handleApplyShortlistSavedFilter = (filter: SavedScoutFilter) => {
    if (shortlistActiveFilterId === filter.id) {
      setShortlistActiveFilterId(null);
      setShortlistQueryGroup(EMPTY_QUERY_GROUP);
      setShortlistBaseFilters(null);
      return;
    }
    const nextGroup = cloneQueryGroup(filter.queryGroup);
    const parsedBase = parseSavedBaseFiltersToUnified(filter.baseFilters);
    setShortlistActiveFilterId(filter.id);
    setShortlistQueryGroup(nextGroup);
    setShortlistBaseFilters(
      parsedBase && hasActiveUnifiedFilters(parsedBase) ? parsedBase : null
    );
    const unsupported = getShortlistUnsupportedFilterLabels(parsedBase);
    onToast(
      "Đã áp dụng bộ lọc Shortlist",
      unsupported.length > 0
        ? `${filter.name} · Bỏ qua tiêu chí chỉ có ở Genie Scout: ${unsupported.join(", ")}`
        : filter.name,
      "info"
    );
  };

  const handleSaveCurrentFilter = (name: string, description?: string) => {
    const trimmedName = name.trim();
    if (!trimmedName) return;
    const now = new Date().toISOString();
    const normalized = normalizeUnifiedFilters(scoutFilters);
    const newFilter: SavedScoutFilter = {
      id: `user_filter_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: trimmedName,
      ...(description?.trim() ? { description: description.trim() } : {}),
      createdAt: now,
      updatedAt: now,
      baseFilters: {
        ...cloneUnifiedFilters(normalized),
        newgenOnly: normalized.newgen === "only",
      },
      queryGroup: cloneQueryGroup(queryGroup),
    };
    setSavedScoutFilters((prev) => {
      const next = [newFilter, ...prev];
      void desktopApi.saveStudioStore("scout_filters.json", next);
      return next;
    });
    setActiveSavedFilterId(newFilter.id);
    setSavePopoverExpanded(false);
    if (!queryBuilderExpanded) {
      setQueryDrawerOpen(false);
    }
    onToast(
      "Đã lưu bộ lọc Scout",
      `Đã lưu "${trimmedName}" vào danh sách bộ lọc cá nhân.`,
      "success"
    );
  };

  const handleSaveShortlistFilter = (name: string, description?: string) => {
    const trimmedName = name.trim();
    if (!trimmedName) return;
    const now = new Date().toISOString();
    const newFilter: SavedScoutFilter = {
      id: `user_filter_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      name: trimmedName,
      ...(description?.trim() ? { description: description.trim() } : {}),
      createdAt: now,
      updatedAt: now,
      ...(shortlistBaseFilters
        ? {
            baseFilters: {
              ...cloneUnifiedFilters(shortlistBaseFilters),
              newgenOnly: shortlistBaseFilters.newgen === "only",
            },
          }
        : {}),
      queryGroup: cloneQueryGroup(shortlistQueryGroup),
    };
    setSavedScoutFilters((prev) => {
      const next = [newFilter, ...prev];
      void desktopApi.saveStudioStore("scout_filters.json", next);
      return next;
    });
    setShortlistActiveFilterId(newFilter.id);
    onToast(
      "Đã lưu bộ lọc Shortlist",
      `Đã lưu "${trimmedName}" vào danh sách bộ lọc cá nhân.`,
      "success"
    );
  };

  const handleDeleteSavedFilter = (id: string) => {
    if (isBuiltInSavedFilter(id)) return;
    let deletedName: string | undefined;
    setSavedScoutFilters((prev) => {
      const found = prev.find((f) => f.id === id);
      deletedName = found?.name;
      const next = prev.filter((f) => f.id !== id);
      void desktopApi.saveStudioStore("scout_filters.json", next);
      return next;
    });
    if (activeSavedFilterId === id) {
      setActiveSavedFilterId(null);
    }
    if (shortlistActiveFilterId === id) {
      setShortlistActiveFilterId(null);
    }
    onToast(
      "Đã xóa bộ lọc Scout",
      deletedName ? `Đã xóa "${deletedName}".` : undefined,
      "info"
    );
  };

  const handleChangeQueryGroup = (next: ScoutQueryGroup) => {
    if (effectiveMode === "scan" && scanKind !== "person") {
      handleKindSwitch("person");
    }
    setQueryGroup(next);
    setActiveSavedFilterId(null);
  };

  const handleClearQueryGroup = () => {
    setQueryGroup(EMPTY_QUERY_GROUP);
    setActiveSavedFilterId(null);
  };

  const handleChangeShortlistQueryGroup = (next: ScoutQueryGroup) => {
    setShortlistQueryGroup(next);
    setShortlistActiveFilterId(null);
  };

  const handleClearShortlistFilters = () => {
    setShortlistQueryGroup(EMPTY_QUERY_GROUP);
    setShortlistBaseFilters(null);
    setShortlistActiveFilterId(null);
  };

  const handleQuickScanNewgens = (nation?: string) => {
    const trimmedNation = (nation ?? "").trim();
    const nextFilters = normalizeUnifiedFilters({
      ...EMPTY_UNIFIED_FILTERS,
      maxAge: "21",
      role: "player",
      nationality: trimmedNation,
      newgen: "only",
    });
    if (viewMode !== "scan") {
      handleSwitchViewMode("scan");
    }
    ensurePersonKindClean();
    setScoutFilters(nextFilters);
    setQueryGroup(EMPTY_QUERY_GROUP);
    setActiveSavedFilterId(null);
    setNlQuery("");
    lastAppliedNlRef.current = "";
    onQueryChange("");
    setIndexDraftDirty(false);
    if (connected) {
      void runScan(0, "person", "", nextFilters, EMPTY_QUERY_GROUP);
    }
  };

  const handlePrevPage = () => {
    if (scanBlocked || loading) return;
    const currentBase = parseDraftIndex();
    const prevStart = Math.max(0, currentBase - pageStep);
    let nextQuery = query;
    let normalizedFilters = cloneUnifiedFilters(EMPTY_UNIFIED_FILTERS);
    if (scanKind === "person") {
      const resolved = resolvePersonSearchInputs();
      nextQuery = resolved.nextQuery;
      normalizedFilters = resolved.nextFilters;
    } else if (scanKind !== "nation") {
      normalizedFilters = {
        ...EMPTY_UNIFIED_FILTERS,
        gender: scoutFilters.gender,
      };
    }
    runScan(prevStart, scanKind, nextQuery, normalizedFilters, queryGroup);
  };

  const handleNextPage = () => {
    if (scanBlocked || loading) return;
    const currentBase = parseDraftIndex();
    let nextQuery = query;
    let normalizedFilters = cloneUnifiedFilters(EMPTY_UNIFIED_FILTERS);
    let appliedNl = false;
    if (scanKind === "person") {
      const resolved = resolvePersonSearchInputs();
      nextQuery = resolved.nextQuery;
      normalizedFilters = resolved.nextFilters;
      appliedNl = resolved.appliedNl;
    } else if (scanKind !== "nation") {
      normalizedFilters = {
        ...EMPTY_UNIFIED_FILTERS,
        gender: scoutFilters.gender,
      };
    }
    const nextSig = buildUnifiedSearchSignature(
      scanKind,
      nextQuery,
      normalizedFilters,
      queryGroup
    );
    const isNewCriteria =
      appliedNl ||
      (nextSig !== lastSearchedSigRef.current &&
        (nextQuery.trim().length > 0 ||
          (scanKind === "person" &&
            (hasActiveUnifiedFilters(normalizedFilters) ||
              hasActiveQueryGroupRules)) ||
          (scanKind !== "person" &&
            scanKind !== "nation" &&
            normalizedFilters.gender !== "all") ||
          lastSearchedSigRef.current !== ""));

    // When query or Scout filters changed, scan from 0 (or explicit indexDraft) instead of advancing from old page
    if (isNewCriteria) {
      const targetStart = indexDraftDirty ? currentBase : 0;
      runScan(targetStart, scanKind, nextQuery, normalizedFilters, queryGroup);
      return;
    }

    const useTrackedEnd =
      isMultiPageMode &&
      activeLastScannedEnd !== null &&
      nextSig === lastSearchedSigRef.current &&
      currentBase === startIdx;

    const rawNext = useTrackedEnd
      ? activeLastScannedEnd + 1
      : currentBase + pageStep;
    if (rawNext > maxIndexForKind) return;

    runScan(
      Math.min(maxIndexForKind, rawNext),
      scanKind,
      nextQuery,
      normalizedFilters,
      queryGroup
    );
  };

  const effectiveDraftIndex = parseDraftIndex();
  const trimmedQuery =
    scanKind === "person" ? (nlQuery.trim() || query.trim()) : query.trim();
  const currentSearchSignature = useMemo(
    () =>
      buildUnifiedSearchSignature(
        scanKind,
        query.trim(),
        scoutFilters,
        queryGroup
      ),
    [scanKind, query, scoutFilters, queryGroup]
  );
  const hasUnappliedNl =
    scanKind === "person" &&
    nlQuery.trim() !== "" &&
    nlQuery.trim() !== lastAppliedNlRef.current;
  const isPendingNewCriteria =
    hasUnappliedNl ||
    (currentSearchSignature !== lastSearchedSignature &&
      (trimmedQuery.length > 0 ||
        scoutFiltersActive ||
        lastSearchedSignature !== ""));
  const canUseTrackedEnd =
    !isPendingNewCriteria &&
    isMultiPageMode &&
    activeLastScannedEnd !== null &&
    currentSearchSignature === lastSearchedSignature &&
    effectiveDraftIndex === startIdx;

  const nextPageDisabled =
    loading ||
    scanBlocked ||
    (!isPendingNewCriteria &&
      (canUseTrackedEnd
        ? activeLastScannedEnd >= maxIndexForKind
        : effectiveDraftIndex >= maxIndexForKind));

  const nextPageTitle = isPendingNewCriteria
    ? trimmedQuery
      ? `Quét "${trimmedQuery}" từ #${indexDraftDirty ? effectiveDraftIndex : 0}`
      : `Quét bộ lọc Scout mới từ #${indexDraftDirty ? effectiveDraftIndex : 0}`
    : canUseTrackedEnd
    ? `Quét tiếp từ #${Math.min(maxIndexForKind, activeLastScannedEnd + 1)}`
    : isMultiPageMode
    ? `Quét tiếp thủ công từ #${Math.min(
        maxIndexForKind,
        effectiveDraftIndex + pageStep
      )}`
    : `Trang sau (+${BROWSE_PAGE_SIZE})`;

  const chips = useMemo(() => {
    if (scanKind === "person") {
      const playerCount = items.filter((i) => i.kind === "player").length;
      const staffCount = items.filter((i) => i.kind === "staff").length;
      const paCount = items.filter(
        (i) => effectivePotential(i.pa ?? 0) >= 160
      ).length;
      return [
        { id: "all" as const, label: "Tất cả", count: items.length },
        { id: "player" as const, label: "Chỉ Cầu thủ", count: playerCount },
        { id: "staff" as const, label: "Chỉ HLV/Nhân sự", count: staffCount },
        { id: "pa160" as const, label: "PA 160+", count: paCount },
      ];
    }
    const repCount = items.filter((i) => (i.reputation ?? 0) >= 7000).length;
    return [
      { id: "all" as const, label: "Tất cả", count: items.length },
      { id: "rep7000" as const, label: "Rep 7000+", count: repCount },
    ];
  }, [items, scanKind]);

  const postScanResult = useMemo(
    () =>
      applyPostScanFilters(items, {
        scanKind,
        filters: scoutFilters,
        queryGroup,
        chipFilter,
        personLanguagesMap,
        hasPendingLanguageLookup,
        personLanguagesFailed,
        gameDate,
        getEffectiveMetaScore,
      }),
    [
      items,
      scanKind,
      scoutFilters,
      queryGroup,
      chipFilter,
      personLanguagesMap,
      hasPendingLanguageLookup,
      personLanguagesFailed,
      gameDate,
      getEffectiveMetaScore,
    ]
  );
  const filteredItems = postScanResult.items;
  const compiledEffectiveAttrRules = useMemo(
    () =>
      scanKind === "person"
        ? compileBridgeScoutParams(scoutFilters, queryGroup, query)
            .effectiveAttrRules
        : [],
    [scanKind, scoutFilters, queryGroup, query]
  );

  // Resolve initial Detail Modal filters & residual query safely (never leak unparsed FMRTE commands)
  const detailModalInitial = useMemo(() => {
    const trimmedNl = nlQuery.trim();
    if (
      trimmedNl &&
      trimmedNl !== lastAppliedNlRef.current &&
      nlParsed.summaryChips.length > 0
    ) {
      const { filters: mergedFilters, residualQuery } =
        overlayNaturalQueryOntoUnifiedFilters(scoutFilters, nlParsed);
      return {
        filters: mergedFilters,
        query: residualQuery,
      };
    }
    const plainQuery =
      trimmedNl && trimmedNl !== lastAppliedNlRef.current
        ? trimmedNl
        : query.trim();
    return {
      filters: scoutFilters,
      query: plainQuery,
    };
  }, [nlQuery, nlParsed, scoutFilters, query]);

  // ---------------- Universal Mass Edit Selection & Presets ----------------

  const canMassEdit =
    Boolean(onMassEditTargets) &&
    ((effectiveMode === "scan" &&
      (scanKind === "person" || scanKind === "club")) ||
      effectiveMode === "shortlist");

  const activeSourceItems = useMemo(
    () => (effectiveMode === "shortlist" ? shortlistItems : items),
    [effectiveMode, shortlistItems, items]
  );

  const activeVisibleItems = useMemo(
    () =>
      effectiveMode === "shortlist" ? filteredShortlistItems : filteredItems,
    [effectiveMode, filteredShortlistItems, filteredItems]
  );

  const visibleSelectableItems = useMemo(
    () => activeVisibleItems.filter(isSelectableScanItem),
    [activeVisibleItems]
  );

  // Prune selections that no longer exist in current source items
  useEffect(() => {
    if (!canMassEdit) {
      setSelectedKeys((prev) => (prev.size > 0 ? new Set() : prev));
      return;
    }
    setSelectedKeys((prev) => {
      if (prev.size === 0) return prev;
      const valid = new Set(
        activeSourceItems.filter(isSelectableScanItem).map((i) => i.refKey)
      );
      let changed = false;
      const next = new Set<string>();
      prev.forEach((k) => {
        if (valid.has(k)) next.add(k);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [canMassEdit, activeSourceItems]);

  const selectedTargets = useMemo<MassEditTarget[]>(() => {
    if (!canMassEdit || selectedKeys.size === 0) return [];
    const seen = new Set<string>();
    const out: MassEditTarget[] = [];
    for (const it of activeSourceItems) {
      if (!selectedKeys.has(it.refKey) || seen.has(it.refKey)) continue;
      const target = scanItemToMassTarget(it);
      if (target) {
        seen.add(it.refKey);
        out.push(target);
      }
    }
    return out;
  }, [canMassEdit, selectedKeys, activeSourceItems]);

  const selectedExtendedTargets = useMemo(() => {
    if (!canMassEdit || selectedKeys.size === 0) return [];
    const seen = new Set<string>();
    const out: Array<{
      refKey: string;
      uid: number;
      name: string;
      position?: string;
      clubName?: string;
      ca?: number;
      pa?: number;
      age?: number;
      isFemale?: boolean;
      isNewgen?: boolean;
      attrValues?: Record<string, number>;
    }> = [];
    for (const it of activeSourceItems) {
      if (!selectedKeys.has(it.refKey) || seen.has(it.refKey)) continue;
      if (!isSelectableScanItem(it) || it.kind === "club") continue;
      seen.add(it.refKey);
      out.push({
        refKey: it.refKey,
        uid: it.uid ?? 0,
        name: it.name,
        position: it.position,
        clubName: it.clubName,
        ca: it.ca,
        pa: it.pa,
        age: it.age,
        isFemale: inferIsWomenEntity(it),
        isNewgen: isLikelyNewgen(it.uid, it.isNewgen),
        attrValues: it.attrValues,
      });
    }
    return out;
  }, [canMassEdit, selectedKeys, activeSourceItems]);

  const selectedMenuTargets = useMemo<PersonMenuTarget[]>(() => {
    if (!canMassEdit || selectedKeys.size === 0) return [];
    const seen = new Set<string>();
    const out: PersonMenuTarget[] = [];
    for (const it of activeSourceItems) {
      if (!selectedKeys.has(it.refKey) || seen.has(it.refKey)) continue;
      if (!it.refKey || (it.kind !== "player" && it.kind !== "staff")) continue;
      seen.add(it.refKey);
      out.push(scanItemToMenuTarget(it));
    }
    return out;
  }, [canMassEdit, selectedKeys, activeSourceItems]);

  const visibleSelectedCount = useMemo(
    () =>
      visibleSelectableItems.filter((it) => selectedKeys.has(it.refKey)).length,
    [visibleSelectableItems, selectedKeys]
  );

  const hiddenSelectedCount = Math.max(
    0,
    selectedTargets.length - visibleSelectedCount
  );

  const allVisibleSelected =
    visibleSelectableItems.length > 0 &&
    visibleSelectableItems.every((it) => selectedKeys.has(it.refKey));
  const someVisibleSelected =
    visibleSelectedCount > 0 && !allVisibleSelected;

  const scanDynamicAttrKeys = useMemo(
    () =>
      scanKind === "person"
        ? collectDynamicAttrKeys(filteredItems, compiledEffectiveAttrRules)
        : [],
    [scanKind, filteredItems, compiledEffectiveAttrRules]
  );

  const shortlistDynamicAttrKeys = useMemo(
    () => collectDynamicAttrKeys(filteredShortlistItems),
    [filteredShortlistItems]
  );

  const sortedScanItems = useMemo(() => {
    if (!tableSort.key) return filteredItems;
    if (
      tableSort.key.startsWith("attr:") &&
      !scanDynamicAttrKeys.includes(tableSort.key.slice(5))
    ) {
      return filteredItems;
    }
    return sortScanItems(filteredItems, tableSort, getEffectiveMetaScore);
  }, [filteredItems, tableSort, scanDynamicAttrKeys, getEffectiveMetaScore]);

  const sortedShortlistItems = useMemo(() => {
    if (!tableSort.key) return filteredShortlistItems;
    if (
      tableSort.key.startsWith("attr:") &&
      !shortlistDynamicAttrKeys.includes(tableSort.key.slice(5))
    ) {
      return filteredShortlistItems;
    }
    return sortScanItems(
      filteredShortlistItems,
      tableSort,
      getEffectiveMetaScore
    );
  }, [
    filteredShortlistItems,
    tableSort,
    shortlistDynamicAttrKeys,
    getEffectiveMetaScore,
  ]);

  const activeTableRowCount =
    effectiveMode === "shortlist"
      ? sortedShortlistItems.length
      : effectiveMode === "scan"
      ? sortedScanItems.length
      : 0;
  const activeTableRowHeight =
    effectiveMode === "shortlist" || scanKind === "person"
      ? 52
      : scanKind === "club"
      ? 48
      : 44;
  const dbVirtual = useVirtualRows({
    totalCount: activeTableRowCount,
    rowHeight: activeTableRowHeight,
    overscan: 10,
    threshold: 60,
    enabled: effectiveMode === "scan" || effectiveMode === "shortlist",
  });

  useEffect(() => {
    if (dbVirtual.containerRef.current) {
      dbVirtual.containerRef.current.scrollTop = 0;
    }
  }, [
    effectiveMode,
    scanKind,
    shortlistKind,
    shortlistSelectedIndex,
    dbVirtual.containerRef,
  ]);

  const isClubMassSelection =
    selectedTargets.length > 0 &&
    selectedTargets.every((t) => t.kind === "club");
  const playerMassTargets = useMemo(
    () => selectedTargets.filter((t) => t.kind === "person" && !t.isStaff),
    [selectedTargets]
  );
  const staffMassTargets = useMemo(
    () => selectedTargets.filter((t) => t.kind === "person" && t.isStaff),
    [selectedTargets]
  );
  const hasSelectedPlayers = playerMassTargets.length > 0;
  const hasSelectedStaff = staffMassTargets.length > 0;

  const selectionSummaryText = useMemo(() => {
    const n = selectedTargets.length;
    if (isClubMassSelection) return `Đã chọn ${n} CLB`;
    if (hasSelectedPlayers && !hasSelectedStaff) return `Đã chọn ${n} cầu thủ`;
    if (hasSelectedStaff && !hasSelectedPlayers) return `Đã chọn ${n} HLV/NS`;
    return `Đã chọn ${n} cầu thủ/HLV`;
  }, [
    selectedTargets.length,
    isClubMassSelection,
    hasSelectedPlayers,
    hasSelectedStaff,
  ]);

  const presetSections = useMemo(() => {
    const builtInIds = new Set(BUILT_IN_PRESETS.map((p) => p.id));
    const customList = presets.filter((p) => !p.builtIn && !builtInIds.has(p.id));

    const getByCat = (cat: "Player" | "Staff" | "Club") => ({
      custom: customList.filter(
        (p) => normalizePresetCategory(p.category) === cat
      ),
      builtIn: BUILT_IN_PRESETS.filter(
        (p) => normalizePresetCategory(p.category) === cat
      ),
    });

    const sections: Array<{ id: string; title: string; items: PresetItem[] }> =
      [];

    if (isClubMassSelection) {
      const club = getByCat("Club");
      if (club.custom.length > 0) {
        sections.push({
          id: "club_custom",
          title: "Preset CLB cá nhân",
          items: club.custom,
        });
      }
      if (club.builtIn.length > 0) {
        sections.push({
          id: "club_builtin",
          title: "Preset CLB có sẵn",
          items: club.builtIn,
        });
      }
      return sections;
    }

    if (hasSelectedPlayers) {
      const player = getByCat("Player");
      if (player.custom.length > 0) {
        sections.push({
          id: "player_custom",
          title: "Preset Cầu thủ cá nhân",
          items: player.custom,
        });
      }
      if (player.builtIn.length > 0) {
        sections.push({
          id: "player_builtin",
          title: "Preset Cầu thủ có sẵn",
          items: player.builtIn,
        });
      }
    }

    if (hasSelectedStaff) {
      const staff = getByCat("Staff");
      if (staff.custom.length > 0) {
        sections.push({
          id: "staff_custom",
          title: "Preset HLV / Nhân sự cá nhân",
          items: staff.custom,
        });
      }
      if (staff.builtIn.length > 0) {
        sections.push({
          id: "staff_builtin",
          title: "Preset HLV / Nhân sự có sẵn",
          items: staff.builtIn,
        });
      }
    }

    return sections;
  }, [presets, isClubMassSelection, hasSelectedPlayers, hasSelectedStaff]);

  // Dismiss any open dock popover if selection context no longer supports it
  useEffect(() => {
    if (!activeDockMenu) return;
    if (
      (activeDockMenu === "boost" && isClubMassSelection) ||
      (activeDockMenu === "recovery" &&
        (!hasSelectedPlayers || isClubMassSelection)) ||
      (activeDockMenu === "preset" && presetSections.length === 0)
    ) {
      closeDockMenus();
    }
  }, [
    activeDockMenu,
    isClubMassSelection,
    hasSelectedPlayers,
    presetSections.length,
    closeDockMenus,
  ]);

  const toggleSelectItem = (it: ScanItem) => {
    if (!connected || effectiveMassBusy || !isSelectableScanItem(it)) return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(it.refKey)) next.delete(it.refKey);
      else next.add(it.refKey);
      return next;
    });
  };

  const handleSelectAllVisible = () => {
    if (!connected || effectiveMassBusy) return;
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        visibleSelectableItems.forEach((it) => next.delete(it.refKey));
      } else {
        visibleSelectableItems.forEach((it) => next.add(it.refKey));
      }
      return next;
    });
  };

  const keepOnlyVisibleSelected = () => {
    if (effectiveMassBusy) return;
    setSelectedKeys((prev) => {
      const visible = new Set(visibleSelectableItems.map((it) => it.refKey));
      const next = new Set<string>();
      prev.forEach((k) => {
        if (visible.has(k)) next.add(k);
      });
      return next;
    });
  };

  const clearSelection = () => {
    if (effectiveMassBusy) return;
    setSelectedKeys(new Set());
    closeDockMenus();
  };

  const runMassEdit = async (
    mode: DatabaseMassEditMode,
    targetsOverride?: MassEditTarget[]
  ) => {
    const targets = targetsOverride ?? selectedTargets;
    if (
      !onMassEditTargets ||
      !connected ||
      targets.length === 0 ||
      localMassBusyRef.current ||
      massBusy
    ) {
      return;
    }
    const wasShortlistMode = effectiveMode === "shortlist";
    localMassBusyRef.current = true;
    closeDockMenus();
    setLocalMassBusy(true);
    try {
      await onMassEditTargets(targets, mode);
      if (
        mountedRef.current &&
        wasShortlistMode &&
        effectiveModeRef.current === "shortlist" &&
        onLoadShortlists
      ) {
        void loadShortlist(
          shortlistKindRef.current,
          shortlistSelectedIndexRef.current,
          true
        );
      }
    } finally {
      localMassBusyRef.current = false;
      setLocalMassBusy(false);
    }
  };

  const massPct =
    normalizedMassProgress && normalizedMassProgress.total > 0
      ? Math.min(
          100,
          Math.round(
            (normalizedMassProgress.done / normalizedMassProgress.total) * 100
          )
        )
      : 0;

  // ---------------- Reusable FM-Style Data Table Renderers ----------------

  const renderColumnPicker = (
    schema: "person" | "club" | "other",
    isNation = false
  ) => {
    if (schema === "person") {
      return (
        <TableColumnPicker
          columns={PERSON_TABLE_COLUMNS}
          visibleSet={personCols.visibleSet}
          onToggle={personCols.toggleColumn}
          onResetDefaults={personCols.setDefaults}
          onShowAll={personCols.showAll}
          onSetMinimal={personCols.setMinimal}
          visibleCount={personCols.visibleCount}
          totalCount={personCols.totalCount}
          dark={dark}
        />
      );
    }
    if (schema === "club") {
      return (
        <TableColumnPicker
          columns={CLUB_TABLE_COLUMNS}
          visibleSet={clubCols.visibleSet}
          onToggle={clubCols.toggleColumn}
          onResetDefaults={clubCols.setDefaults}
          onShowAll={clubCols.showAll}
          onSetMinimal={clubCols.setMinimal}
          visibleCount={clubCols.visibleCount}
          totalCount={clubCols.totalCount}
          dark={dark}
        />
      );
    }
    const cols = isNation ? OTHER_NATION_TABLE_COLUMNS : OTHER_TABLE_COLUMNS;
    const toggleable = cols.filter((c) => !c.locked);
    const visCount = toggleable.filter((c) =>
      otherCols.visibleSet.has(c.id)
    ).length;
    return (
      <TableColumnPicker
        columns={cols}
        visibleSet={otherCols.visibleSet}
        onToggle={otherCols.toggleColumn}
        onResetDefaults={otherCols.setDefaults}
        onShowAll={otherCols.showAll}
        onSetMinimal={otherCols.setMinimal}
        visibleCount={visCount}
        totalCount={toggleable.length}
        dark={dark}
      />
    );
  };

  const renderSelectAllTh = () => (
    <th className="py-2 pl-3 pr-1.5 w-9">
      <button
        type="button"
        onClick={handleSelectAllVisible}
        disabled={
          visibleSelectableItems.length === 0 || effectiveMassBusy || !connected
        }
        title={
          !connected
            ? "Chưa kết nối FM27"
            : allVisibleSelected
            ? `Bỏ chọn tất cả đang hiển thị (${visibleSelectableItems.length})`
            : `Chọn tất cả đang hiển thị (${visibleSelectableItems.length})`
        }
        aria-label={
          allVisibleSelected
            ? "Bỏ chọn tất cả đang hiển thị"
            : "Chọn tất cả đang hiển thị"
        }
        className={`w-4 h-4 rounded-[5px] flex items-center justify-center transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
          allVisibleSelected
            ? "bg-accent"
            : someVisibleSelected
            ? "bg-accent-soft text-accent"
            : "surface-card hover:bg-[var(--bg-elevated-hover)]"
        }`}
      >
        {allVisibleSelected ? (
          <Check className="w-2.5 h-2.5 stroke-[3]" />
        ) : someVisibleSelected ? (
          <Minus className="w-2.5 h-2.5 stroke-[3]" />
        ) : null}
      </button>
    </th>
  );

  const renderRowCheckboxTd = (
    it: ScanItem,
    selectable: boolean,
    isSelected: boolean
  ) => (
    <td
      className="py-2 pl-3 pr-1.5 w-9"
      onClick={(e) => {
        e.stopPropagation();
        if (selectable && connected && !effectiveMassBusy) {
          toggleSelectItem(it);
        }
      }}
    >
      {selectable && (
        <button
          type="button"
          disabled={!connected || effectiveMassBusy}
          aria-label={isSelected ? `Bỏ chọn ${it.name}` : `Chọn ${it.name}`}
          aria-pressed={isSelected}
          title={!connected ? "Chưa kết nối FM27" : undefined}
          onClick={(e) => {
            e.stopPropagation();
            if (connected && !effectiveMassBusy) {
              toggleSelectItem(it);
            }
          }}
          onKeyDown={(e) => e.stopPropagation()}
          className={`w-4 h-4 rounded-[5px] flex items-center justify-center transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
            isSelected
              ? "bg-accent"
              : "bg-[var(--bg-well)] group-hover:bg-[var(--bg-elevated)]"
          }`}
        >
          {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" />}
        </button>
      )}
    </td>
  );

  const renderSortableTh = (
    colKey: string,
    label: string,
    opts?: {
      align?: "left" | "right";
      className?: string;
      title?: string;
      accentLabel?: boolean;
    }
  ) => {
    const align = opts?.align ?? "left";
    const active = tableSort.key === colKey;
    return (
      <th
        key={colKey}
        className={`py-2 px-2.5 whitespace-nowrap ${
          align === "right" ? "text-right" : "text-left"
        } ${opts?.className ?? ""}`}
      >
        <button
          type="button"
          title={opts?.title ?? `Sắp xếp theo ${label}`}
          onClick={() => toggleTableSort(colKey)}
          className={`group/sort inline-flex items-center gap-1 cursor-pointer transition select-none whitespace-nowrap ${
            align === "right" ? "justify-end" : "justify-start"
          } ${
            active
              ? "text-accent"
              : opts?.accentLabel
              ? "text-accent opacity-85 hover:opacity-100"
              : "hover:text-[var(--ink-primary)]"
          }`}
        >
          <span>{label}</span>
          {active ? (
            tableSort.dir === "desc" ? (
              <ArrowDown className="w-3.5 h-3.5 text-accent shrink-0" />
            ) : (
              <ArrowUp className="w-3.5 h-3.5 text-accent shrink-0" />
            )
          ) : (
            <ArrowUpDown className="w-3 h-3 opacity-35 group-hover/sort:opacity-75 transition-opacity shrink-0" />
          )}
        </button>
      </th>
    );
  };

  const renderPersonTable = (
    rows: ScanItem[],
    dynamicAttrKeys: string[],
    keyPrefix: string
  ) => {
    const vis = personCols.visibleSet;
    const showCheckboxCol = canMassEdit && visibleSelectableItems.length > 0;
    const personColSpan =
      (showCheckboxCol ? 1 : 0) +
      PERSON_TABLE_COLUMNS.filter((c) => c.id === "name" || vis.has(c.id))
        .length +
      dynamicAttrKeys.length +
      1;

    return (
      <div className="surface-card rounded-xl overflow-hidden min-w-0">
        <div
          ref={dbVirtual.containerRef}
          onScroll={dbVirtual.onScroll}
          className={
            rows.length > 60 ? "overflow-auto max-h-[70vh]" : "overflow-x-auto"
          }
        >
          <table className="w-full text-left">
            <thead className="sticky top-0 z-10">
              <tr className="surface-well text-[10.5px] font-bold uppercase tracking-wider ink-muted whitespace-nowrap">
                {showCheckboxCol && renderSelectAllTh()}
                {renderSortableTh("name", "Cầu thủ / HLV", {
                  className: showCheckboxCol
                    ? "min-w-[215px]"
                    : "pl-3.5 min-w-[215px]",
                })}
                {vis.has("position") &&
                  renderSortableTh("position", "Vị trí", {
                    className: "w-20",
                  })}
                {vis.has("clubName") &&
                  renderSortableTh("clubName", "CLB", {
                    className: "min-w-[130px]",
                  })}
                {vis.has("age") &&
                  renderSortableTh("age", "Tuổi", {
                    align: "right",
                    className: "w-14",
                  })}
                {vis.has("ca") &&
                  renderSortableTh("ca", "CA", {
                    align: "right",
                    className: "w-14",
                  })}
                {vis.has("pa") &&
                  renderSortableTh("pa", "PA", {
                    align: "right",
                    className: "w-16",
                  })}
                {vis.has("gap") &&
                  renderSortableTh("gap", "Gap", {
                    align: "right",
                    className: "w-16",
                    title: "Dư địa phát triển (PA ước tính − CA)",
                  })}
                {vis.has("metaScore") &&
                  renderSortableTh("metaScore", "Meta", {
                    align: "right",
                    className: "w-16",
                    title: customWeightProfile
                      ? `Điểm Meta theo bộ trọng số "${customWeightProfile.name}" (0–100)`
                      : "Điểm FM-Arena Meta Score (0–100)",
                  })}
                {dynamicAttrKeys.map((attrKey) => {
                  const opt = getScoutAttrOption(attrKey);
                  const label =
                    opt?.label ?? attrKey.replace(/^Attribute/, "");
                  return renderSortableTh(`attr:${attrKey}`, label, {
                    align: "right",
                    accentLabel: true,
                    title: opt
                      ? `Chỉ số lọc: ${opt.label} (${opt.enLabel})`
                      : `Chỉ số lọc: ${label}`,
                  });
                })}
                {vis.has("value") &&
                  renderSortableTh("value", "Giá trị", {
                    align: "right",
                  })}
                {vis.has("wageContract") &&
                  renderSortableTh("wageContract", "Lương / HĐ", {
                    align: "right",
                  })}
                {vis.has("nationality") &&
                  renderSortableTh("nationality", "Quốc tịch")}
                {vis.has("reputation") &&
                  renderSortableTh("reputation", "Danh tiếng", {
                    align: "right",
                  })}
                {vis.has("personality") &&
                  renderSortableTh("personality", "Tính cách")}
                {vis.has("consistency") &&
                  renderSortableTh("consistency", "Ổn định", {
                    align: "right",
                  })}
                {vis.has("importantMatches") &&
                  renderSortableTh("importantMatches", "Trận lớn", {
                    align: "right",
                  })}
                {vis.has("professionalism") &&
                  renderSortableTh("professionalism", "Chuyên nghiệp", {
                    align: "right",
                  })}
                {vis.has("injuryProneness") &&
                  renderSortableTh("injuryProneness", "Dễ chấn thương", {
                    align: "right",
                  })}
                {vis.has("wage") &&
                  renderSortableTh(
                    "wage",
                    wagePeriod === "monthly"
                      ? "Lương tháng"
                      : wagePeriod === "yearly"
                      ? "Lương năm"
                      : "Lương tuần",
                    {
                      align: "right",
                    }
                  )}
                {vis.has("contractExpiry") &&
                  renderSortableTh("contractExpiry", "Hạn HĐ", {
                    align: "right",
                  })}
                {vis.has("uid") &&
                  renderSortableTh("uid", "UID", {
                    align: "right",
                  })}
                {vis.has("index") &&
                  renderSortableTh("index", "#Index", {
                    align: "right",
                  })}
                <th className="py-2 pr-3 pl-1 w-7" />
              </tr>
            </thead>

            <tbody>
              {dbVirtual.topSpacerHeight > 0 && (
                <tr
                  aria-hidden="true"
                  style={{ height: dbVirtual.topSpacerHeight }}
                >
                  <td
                    colSpan={personColSpan}
                    style={{ padding: 0, border: 0 }}
                  />
                </tr>
              )}
              {rows.slice(dbVirtual.startIndex, dbVirtual.endIndex).map((it) => {
                const selectable = canMassEdit && isSelectableScanItem(it);
                const isSelected = selectable && selectedKeys.has(it.refKey);
                const isStaff =
                  it.kind === "staff" ||
                  (Boolean(it.isNonPlayer) && !Boolean(it.isPlayer));
                const caVal = it.ca ?? 0;
                const paRaw = it.pa ?? 0;
                const hasPa = it.pa !== undefined && paRaw !== 0;
                const effPa = effectivePotential(paRaw);
                const paBadge = hasPa ? formatPotentialBadge(paRaw) : null;
                const hasGapData = hasPa || caVal > 0;
                const gap = hasGapData ? Math.max(0, effPa - caVal) : null;
                const metaRes = metaScoreMap.get(getScanItemKey(it)) ?? null;
                const usingCustomMeta = Boolean(
                  metaRes &&
                    customWeightProfile &&
                    typeof metaRes.customScore === "number"
                );
                const effectiveMeta = metaRes
                  ? usingCustomMeta
                    ? metaRes.customScore!
                    : metaRes.metaScore
                  : null;
                const effectiveMetaVerdict = metaRes
                  ? usingCustomMeta && metaRes.customVerdict
                    ? metaRes.customVerdict
                    : metaRes.verdict
                  : null;
                const metaTooltip =
                  metaRes && effectiveMeta !== null
                    ? `FM-Arena Meta: ${metaRes.metaScore.toFixed(1)} (${metaRes.verdictLabel}) · Thể chất: ${metaRes.physicalIndex.toFixed(1)}${
                        usingCustomMeta && customWeightProfile
                          ? ` · ${customWeightProfile.name}: ${metaRes.customScore!.toFixed(1)} (${metaRes.customVerdictLabel ?? metaRes.verdictLabel})`
                          : ""
                      }${metaRes.isEstimated ? " · Ước tính từ CA" : ""}`
                    : undefined;
                const formattedWage = formatWageByPeriod(
                  it.wage,
                  currencySymbol,
                  wagePeriod ?? "weekly"
                );
                const formattedExpiry = formatContractExpiry(it.contractExpiry);
                const posLine = getPositionLine(it.position);
                const showSubIndex =
                  typeof it.index === "number" &&
                  it.index >= 0 &&
                  !vis.has("index");
                const showSubUid = !vis.has("uid");
                const rowLanguages =
                  keyPrefix === "scan-person"
                    ? personLanguagesMap[it.refKey] ?? it.languages
                    : undefined;
                const matchedLanguage =
                  keyPrefix === "scan-person" &&
                  activeLanguageFilter &&
                  rowLanguages &&
                  rowLanguages.length > 0
                    ? findMatchingSpokenLanguage(
                        rowLanguages,
                        activeLanguageFilter
                      )
                    : null;
                const spokenSummaryTitle =
                  matchedLanguage && rowLanguages
                    ? `Ngôn ngữ: ${rowLanguages
                        .filter((l) => l && !l.cannotSpeak && l.name)
                        .map((l) =>
                          l.proficiency >= 10
                            ? `${l.name} (Thông thạo)`
                            : l.proficiency > 0
                            ? `${l.name} (${l.proficiency}/10)`
                            : l.name
                        )
                        .join(", ")}`
                    : undefined;

                const openEntity = () => {
                  if (!connected || effectiveMassBusy) return;
                  onOpenRef(
                    it.refKey,
                    mapScanKindToEntityKind(it.kind),
                    it.name,
                    it.uid
                  );
                };

                const isPersonRow =
                  Boolean(it.refKey) &&
                  (it.kind === "player" || it.kind === "staff");

                return (
                  <tr
                    key={`${keyPrefix}-${it.kind}-${it.index}-${it.uid}-${it.refKey}`}
                    tabIndex={connected && !effectiveMassBusy ? 0 : -1}
                    aria-disabled={!connected || effectiveMassBusy}
                    title={!connected ? "Chưa kết nối FM27" : undefined}
                    onClick={openEntity}
                    onContextMenu={
                      isPersonRow
                        ? (e) =>
                            personMenu.open(
                              e,
                              pickMenuTargets(
                                scanItemToMenuTarget(it),
                                selectedMenuTargets
                              ),
                              effectiveMode === "shortlist"
                                ? {
                                    viewedShortlist: (() => {
                                      const sl = shortlistList.find(
                                        (x) => x.index === shortlistSelectedIndex
                                      );
                                      return sl
                                        ? { index: sl.index, name: sl.name, kind: shortlistKind }
                                        : undefined;
                                    })(),
                                    onShortlistChanged: () =>
                                      void loadShortlist(
                                        shortlistKind,
                                        shortlistSelectedIndex,
                                        true
                                      ),
                                  }
                                : undefined
                            )
                        : undefined
                    }
                    onKeyDown={(e) => {
                      if (!connected || effectiveMassBusy) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openEntity();
                      }
                    }}
                    className={`group h-11 outline-none transition-colors ${
                      effectiveMassBusy
                        ? "opacity-60 cursor-wait"
                        : connected
                        ? "cursor-pointer"
                        : "opacity-50 cursor-not-allowed"
                    } ${
                      isSelected
                        ? "bg-accent-soft"
                        : "even:bg-[var(--bg-row-alt)] hover:bg-[var(--bg-row-hover)]"
                    }`}
                  >
                    {showCheckboxCol &&
                      renderRowCheckboxTd(it, selectable, isSelected)}

                    {/* Name + Subtle Inline Badges + Non-redundant Subtext */}
                    <td
                      className={`py-2 ${
                        showCheckboxCol ? "px-2.5" : "pl-3.5 pr-2.5"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <GameAvatar
                          uid={it.uid}
                          refKey={it.refKey}
                          name={it.name}
                          kind="person"
                          size="xs"
                          dark={dark}
                          enabled={connected}
                        />
                        <span
                          className={`text-[11px] font-bold shrink-0 leading-none ${
                            inferIsWomenEntity(it)
                              ? dark
                                ? "text-pink-400"
                                : "text-pink-600"
                              : dark
                              ? "text-sky-400/80"
                              : "text-sky-600/80"
                          }`}
                          title={inferIsWomenEntity(it) ? "Nữ (♀)" : "Nam (♂)"}
                        >
                          {inferIsWomenEntity(it) ? "♀" : "♂"}
                        </span>
                        <span
                          className="text-[12.5px] font-semibold ink-primary truncate leading-tight group-hover:text-accent transition-colors max-w-[205px]"
                          title={it.name}
                        >
                          {it.name}
                        </span>
                        {isLikelyNewgen(it.uid, it.isNewgen) && (
                          <span
                            title="Cầu thủ/Nhân sự Newgen (Regenerated)"
                            className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold leading-none shrink-0 whitespace-nowrap ${
                              dark
                                ? "bg-indigo-500/18 text-indigo-300"
                                : "bg-indigo-500/14 text-indigo-700"
                            }`}
                          >
                            NG
                          </span>
                        )}
                        {isStaff && (
                          <span
                            className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold leading-none shrink-0 whitespace-nowrap ${
                              dark
                                ? "bg-violet-500/16 text-violet-300"
                                : "bg-violet-500/14 text-violet-700"
                            }`}
                          >
                            HLV/NS
                          </span>
                        )}
                        {it.isInjured && (
                          <span
                            title="Đang chấn thương"
                            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 whitespace-nowrap ${
                              dark
                                ? "bg-rose-500/16 text-rose-300"
                                : "bg-rose-500/14 text-rose-700"
                            }`}
                          >
                            <HeartPulse className="w-2.5 h-2.5 shrink-0" />
                            Chấn thương
                          </span>
                        )}
                        {inferIsWomenEntity(it) && (
                          <span
                            title="Bóng đá nữ (Women's Football)"
                            className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 whitespace-nowrap ${getWomenBadgeClass(
                              dark
                            )}`}
                          >
                            Nữ
                          </span>
                        )}
                        {!vis.has("metaScore") &&
                          metaRes &&
                          effectiveMeta !== null && (
                            <span
                              title={metaTooltip}
                              className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-bold tabular-nums leading-none shrink-0 whitespace-nowrap ${getMetaVerdictBadgeClass(
                                effectiveMetaVerdict ?? metaRes.verdict,
                                dark
                              )}`}
                            >
                              Meta {Math.round(effectiveMeta)}
                            </span>
                          )}
                        {!it.clubName && it.isUnemployed && !vis.has("clubName") && (
                          <span
                            className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 whitespace-nowrap ${
                              dark
                                ? "bg-emerald-500/16 text-emerald-300"
                                : "bg-emerald-600/12 text-emerald-700"
                            }`}
                          >
                            Tự do
                          </span>
                        )}
                        {matchedLanguage && !vis.has("nationality") && (
                          <span
                            title={spokenSummaryTitle}
                            className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 whitespace-nowrap ${
                              dark
                                ? "bg-teal-500/16 text-teal-300"
                                : "bg-teal-600/12 text-teal-700"
                            }`}
                          >
                            <Languages className="w-2.5 h-2.5 shrink-0" />
                            <span>{matchedLanguage.name}</span>
                          </span>
                        )}
                      </div>
                      {(showSubIndex || showSubUid) && (
                        <div className="flex items-center gap-1 text-[10px] font-mono-code ink-muted tabular-nums mt-0.5 leading-tight whitespace-nowrap">
                          {showSubIndex && <span>#{it.index}</span>}
                          {showSubIndex && showSubUid && <span>·</span>}
                          {showSubUid && <span>UID {it.uid}</span>}
                        </div>
                      )}
                    </td>

                    {/* Position */}
                    {vis.has("position") && (
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        {it.position ? (
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] font-bold tracking-tight leading-none ${getPositionBadgeClass(
                              posLine,
                              dark
                            )}`}
                          >
                            {it.position}
                          </span>
                        ) : (
                          <span className="text-[11.5px] ink-muted">—</span>
                        )}
                      </td>
                    )}

                    {/* Club */}
                    {vis.has("clubName") && (
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        {it.clubName ? (
                          <span
                            className="text-[12px] ink-secondary truncate block max-w-[160px]"
                            title={it.clubName}
                          >
                            {it.clubName}
                          </span>
                        ) : it.isUnemployed ? (
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] font-semibold leading-none ${
                              dark
                                ? "bg-emerald-500/16 text-emerald-300"
                                : "bg-emerald-600/12 text-emerald-700"
                            }`}
                          >
                            Tự do
                          </span>
                        ) : (
                          <span className="text-[11.5px] ink-muted">—</span>
                        )}
                      </td>
                    )}

                    {/* Age */}
                    {vis.has("age") && (
                      <td className="py-2 px-2.5 text-right text-[12px] font-medium tabular-nums ink-secondary whitespace-nowrap">
                        {(it.age ?? 0) > 0 ? it.age : "—"}
                      </td>
                    )}

                    {/* CA */}
                    {vis.has("ca") && (
                      <td className="py-2 px-2.5 text-right whitespace-nowrap">
                        {caVal > 0 ? (
                          <span
                            className={`text-[13px] font-bold tabular-nums ${
                              caVal >= 165
                                ? "text-accent"
                                : caVal >= 145
                                ? dark
                                  ? "text-emerald-400"
                                  : "text-emerald-600"
                                : caVal >= 125
                                ? dark
                                  ? "text-sky-400"
                                  : "text-sky-600"
                                : "ink-primary"
                            }`}
                          >
                            {caVal}
                          </span>
                        ) : (
                          <span className="text-[12px] ink-muted tabular-nums">
                            —
                          </span>
                        )}
                      </td>
                    )}

                    {/* PA (Fixed & Negative Dynamic PA Aware) */}
                    {vis.has("pa") && (
                      <td className="py-2 px-2.5 text-right whitespace-nowrap">
                        {!paBadge ? (
                          <span className="text-[12px] ink-muted tabular-nums">
                            —
                          </span>
                        ) : paBadge.isDynamic ? (
                          <span
                            title={
                              paBadge.rangeText
                                ? `Tiềm năng động ${paBadge.label} (ước tính ${effPa})`
                                : `Tiềm năng động ${paRaw}`
                            }
                            className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-bold tabular-nums leading-none whitespace-nowrap ${
                              dark
                                ? "bg-violet-400/16 text-violet-300"
                                : "bg-violet-500/14 text-violet-700"
                            }`}
                          >
                            {paBadge.label}
                          </span>
                        ) : (
                          <span
                            className={`text-[13px] font-bold tabular-nums ${
                              effPa >= 170
                                ? dark
                                  ? "text-amber-400"
                                  : "text-amber-600"
                                : effPa >= 150
                                ? dark
                                  ? "text-sky-400"
                                  : "text-sky-600"
                                : "ink-secondary"
                            }`}
                          >
                            {paBadge.label}
                          </span>
                        )}
                      </td>
                    )}

                    {/* Gap (Development Headroom) */}
                    {vis.has("gap") && (
                      <td className="py-2 px-2.5 text-right whitespace-nowrap">
                        {gap === null ? (
                          <span className="text-[11.5px] ink-muted">—</span>
                        ) : gap === 0 ? (
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10px] font-bold leading-none ${
                              dark
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-emerald-600/12 text-emerald-700"
                            }`}
                          >
                            Max
                          </span>
                        ) : (
                          <span
                            title={
                              paBadge?.isDynamic
                                ? `Ước tính từ PA động (${paBadge.label}): ${effPa} − ${caVal}`
                                : undefined
                            }
                            className={`inline-flex items-center px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-bold tabular-nums leading-none ${
                              gap >= 25
                                ? "bg-accent-soft text-accent"
                                : "surface-well ink-secondary"
                            }`}
                          >
                            +{gap}
                          </span>
                        )}
                      </td>
                    )}

                    {/* FM-Arena Meta Score */}
                    {vis.has("metaScore") && (
                      <td className="py-2 px-2.5 text-right whitespace-nowrap">
                        {metaRes && effectiveMeta !== null ? (
                          <span
                            title={metaTooltip}
                            className={`inline-flex items-center justify-center min-w-[34px] px-1.5 py-0.5 rounded-[5px] text-[10.5px] font-bold tabular-nums leading-none ${getMetaVerdictBadgeClass(
                              effectiveMetaVerdict ?? metaRes.verdict,
                              dark
                            )}`}
                          >
                            {Math.round(effectiveMeta)}
                          </span>
                        ) : (
                          <span className="text-[11.5px] ink-muted">—</span>
                        )}
                      </td>
                    )}

                    {/* Dynamic Filtered Attribute Columns (right after Gap) */}
                    {dynamicAttrKeys.map((attrKey) => {
                      const val = it.attrValues?.[attrKey];
                      const hasVal =
                        typeof val === "number" &&
                        Number.isFinite(val) &&
                        val > 0;
                      return (
                        <td
                          key={attrKey}
                          className="py-2 px-2.5 text-right whitespace-nowrap"
                        >
                          {hasVal ? (
                            <span
                              className={`inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded-[5px] text-[11px] font-bold tabular-nums leading-none ${getAttr20BadgeClass(
                                val,
                                dark
                              )}`}
                            >
                              {val}
                            </span>
                          ) : (
                            <span className="text-[11.5px] ink-muted">—</span>
                          )}
                        </td>
                      );
                    })}

                    {/* Market Value */}
                    {vis.has("value") && (
                      <td className="py-2 px-2.5 text-right text-[11.5px] font-medium tabular-nums ink-secondary whitespace-nowrap">
                        {it.value?.trim() || "—"}
                      </td>
                    )}

                    {/* Stacked Wage / Contract Expiry */}
                    {vis.has("wageContract") && (
                      <td className="py-2 px-2.5 text-right whitespace-nowrap">
                        {formattedWage || formattedExpiry ? (
                          <div className="tabular-nums leading-tight">
                            <div className="text-[11.5px] font-medium ink-secondary">
                              {formattedWage || "—"}
                            </div>
                            {formattedExpiry && (
                              <div className="text-[10px] ink-muted mt-0.5">
                                {formattedExpiry}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11.5px] ink-muted">—</span>
                        )}
                      </td>
                    )}

                    {/* Extra: Nationality (+ Matched Language Pill when active) */}
                    {vis.has("nationality") && (
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="text-[11.5px] ink-secondary truncate block max-w-[130px]"
                            title={it.nationality || undefined}
                          >
                            {it.nationality || "—"}
                          </span>
                          {matchedLanguage && (
                            <span
                              title={spokenSummaryTitle}
                              className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 whitespace-nowrap ${
                                dark
                                  ? "bg-teal-500/16 text-teal-300"
                                  : "bg-teal-600/12 text-teal-700"
                              }`}
                            >
                              <Languages className="w-2.5 h-2.5 shrink-0" />
                              <span>{matchedLanguage.name}</span>
                            </span>
                          )}
                        </div>
                      </td>
                    )}

                    {/* Extra: Reputation */}
                    {vis.has("reputation") && (
                      <td className="py-2 px-2.5 text-right text-[12px] font-medium tabular-nums ink-secondary whitespace-nowrap">
                        {(it.reputation ?? 0) > 0
                          ? it.reputation!.toLocaleString("en-US")
                          : "—"}
                      </td>
                    )}

                    {/* Extra: Personality */}
                    {vis.has("personality") && (
                      <td className="py-2 px-2.5 whitespace-nowrap">
                        <span
                          className="text-[11.5px] ink-secondary truncate block max-w-[150px]"
                          title={it.personality || undefined}
                        >
                          {it.personality || "—"}
                        </span>
                      </td>
                    )}

                    {/* Extra: Consistency (1-20) */}
                    {vis.has("consistency") && (
                      <td className="py-2 px-2.5 text-right whitespace-nowrap">
                        {(it.consistency ?? 0) > 0 ? (
                          <span
                            className={`inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded-[5px] text-[11px] font-bold tabular-nums leading-none ${getAttr20BadgeClass(
                              it.consistency!,
                              dark
                            )}`}
                          >
                            {it.consistency}
                          </span>
                        ) : (
                          <span className="text-[11.5px] ink-muted">—</span>
                        )}
                      </td>
                    )}

                    {/* Extra: Important Matches (1-20) */}
                    {vis.has("importantMatches") && (
                      <td className="py-2 px-2.5 text-right whitespace-nowrap">
                        {(it.importantMatches ?? 0) > 0 ? (
                          <span
                            className={`inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded-[5px] text-[11px] font-bold tabular-nums leading-none ${getAttr20BadgeClass(
                              it.importantMatches!,
                              dark
                            )}`}
                          >
                            {it.importantMatches}
                          </span>
                        ) : (
                          <span className="text-[11.5px] ink-muted">—</span>
                        )}
                      </td>
                    )}

                    {/* Extra: Professionalism (1-20) */}
                    {vis.has("professionalism") && (
                      <td className="py-2 px-2.5 text-right whitespace-nowrap">
                        {(it.professionalism ?? 0) > 0 ? (
                          <span
                            className={`inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded-[5px] text-[11px] font-bold tabular-nums leading-none ${getAttr20BadgeClass(
                              it.professionalism!,
                              dark
                            )}`}
                          >
                            {it.professionalism}
                          </span>
                        ) : (
                          <span className="text-[11.5px] ink-muted">—</span>
                        )}
                      </td>
                    )}

                    {/* Extra: Injury Proneness (1-20 Inverse) */}
                    {vis.has("injuryProneness") && (
                      <td className="py-2 px-2.5 text-right whitespace-nowrap">
                        {(it.injuryProneness ?? 0) > 0 ? (
                          <span
                            className={`inline-flex items-center justify-center min-w-[26px] px-1.5 py-0.5 rounded-[5px] text-[11px] font-bold tabular-nums leading-none ${getInverseAttr20BadgeClass(
                              it.injuryProneness!,
                              dark
                            )}`}
                          >
                            {it.injuryProneness}
                          </span>
                        ) : (
                          <span className="text-[11.5px] ink-muted">—</span>
                        )}
                      </td>
                    )}

                    {/* Extra: Standalone Weekly Wage */}
                    {vis.has("wage") && (
                      <td className="py-2 px-2.5 text-right text-[11.5px] font-medium tabular-nums ink-secondary whitespace-nowrap">
                        {formattedWage || "—"}
                      </td>
                    )}

                    {/* Extra: Standalone Contract Expiry */}
                    {vis.has("contractExpiry") && (
                      <td className="py-2 px-2.5 text-right text-[11.5px] tabular-nums ink-secondary whitespace-nowrap">
                        {formattedExpiry || "—"}
                      </td>
                    )}

                    {/* Extra: UID */}
                    {vis.has("uid") && (
                      <td className="py-2 px-2.5 text-right font-mono-code text-[11px] tabular-nums ink-muted whitespace-nowrap">
                        {it.uid}
                      </td>
                    )}

                    {/* Extra: #Index */}
                    {vis.has("index") && (
                      <td className="py-2 px-2.5 text-right font-mono-code text-[11px] tabular-nums ink-muted whitespace-nowrap">
                        {typeof it.index === "number" && it.index >= 0
                          ? `#${it.index}`
                          : "—"}
                      </td>
                    )}

                    {/* Action Indicator */}
                    <td className="py-2 pr-3 pl-1 text-right w-7">
                      <ChevronRight className="w-3.5 h-3.5 text-[var(--ink-muted)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition inline" />
                    </td>
                  </tr>
                );
              })}
              {dbVirtual.bottomSpacerHeight > 0 && (
                <tr
                  aria-hidden="true"
                  style={{ height: dbVirtual.bottomSpacerHeight }}
                >
                  <td
                    colSpan={personColSpan}
                    style={{ padding: 0, border: 0 }}
                  />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const renderClubTable = (rows: ScanItem[], keyPrefix: string) => {
    const vis = clubCols.visibleSet;
    const showCheckboxCol = canMassEdit && visibleSelectableItems.length > 0;
    const clubColSpan =
      (showCheckboxCol ? 1 : 0) +
      CLUB_TABLE_COLUMNS.filter((c) => c.id === "name" || vis.has(c.id))
        .length +
      1;

    return (
      <div className="surface-card rounded-xl overflow-hidden min-w-0">
        <div
          ref={dbVirtual.containerRef}
          onScroll={dbVirtual.onScroll}
          className={
            rows.length > 60 ? "overflow-auto max-h-[70vh]" : "overflow-x-auto"
          }
        >
          <table className="w-full text-left">
            <thead className="sticky top-0 z-10">
              <tr className="surface-well text-[10.5px] font-bold uppercase tracking-wider ink-muted whitespace-nowrap">
                {showCheckboxCol && renderSelectAllTh()}
                {renderSortableTh("name", "Câu lạc bộ", {
                  className: showCheckboxCol
                    ? "min-w-[220px]"
                    : "pl-3.5 min-w-[220px]",
                })}
                {vis.has("reputation") &&
                  renderSortableTh("reputation", "Danh tiếng", {
                    align: "right",
                  })}
                {vis.has("balance") &&
                  renderSortableTh("balance", "Số dư CLB", {
                    align: "right",
                  })}
                {vis.has("transferBudget") &&
                  renderSortableTh("transferBudget", "Ngân sách CN", {
                    align: "right",
                  })}
                {vis.has("uid") &&
                  renderSortableTh("uid", "UID", {
                    align: "right",
                  })}
                {vis.has("index") &&
                  renderSortableTh("index", "#Index", {
                    align: "right",
                  })}
                <th className="py-2 pr-3 pl-1 w-7" />
              </tr>
            </thead>

            <tbody>
              {dbVirtual.topSpacerHeight > 0 && (
                <tr
                  aria-hidden="true"
                  style={{ height: dbVirtual.topSpacerHeight }}
                >
                  <td colSpan={clubColSpan} style={{ padding: 0, border: 0 }} />
                </tr>
              )}
              {rows.slice(dbVirtual.startIndex, dbVirtual.endIndex).map((it) => {
                const selectable = canMassEdit && isSelectableScanItem(it);
                const isSelected = selectable && selectedKeys.has(it.refKey);
                const showSubIndex =
                  typeof it.index === "number" &&
                  it.index >= 0 &&
                  !vis.has("index");
                const showSubUid = !vis.has("uid");

                const openEntity = () => {
                  if (!connected || effectiveMassBusy) return;
                  onOpenRef(
                    it.refKey,
                    mapScanKindToEntityKind(it.kind),
                    it.name,
                    it.uid
                  );
                };

                return (
                  <tr
                    key={`${keyPrefix}-${it.kind}-${it.index}-${it.uid}-${it.refKey}`}
                    tabIndex={connected && !effectiveMassBusy ? 0 : -1}
                    aria-disabled={!connected || effectiveMassBusy}
                    title={!connected ? "Chưa kết nối FM27" : undefined}
                    onClick={openEntity}
                    onKeyDown={(e) => {
                      if (!connected || effectiveMassBusy) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openEntity();
                      }
                    }}
                    className={`group h-11 outline-none transition-colors ${
                      effectiveMassBusy
                        ? "opacity-60 cursor-wait"
                        : connected
                        ? "cursor-pointer"
                        : "opacity-50 cursor-not-allowed"
                    } ${
                      isSelected
                        ? "bg-accent-soft"
                        : "even:bg-[var(--bg-row-alt)] hover:bg-[var(--bg-row-hover)]"
                    }`}
                  >
                    {showCheckboxCol &&
                      renderRowCheckboxTd(it, selectable, isSelected)}

                    <td
                      className={`py-2 ${
                        showCheckboxCol ? "px-2.5" : "pl-3.5 pr-2.5"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <GameAvatar
                          uid={it.uid}
                          refKey={it.refKey}
                          name={it.name}
                          kind="club"
                          size="xs"
                          dark={dark}
                          enabled={connected}
                        />
                        <span
                          className="text-[12.5px] font-semibold ink-primary truncate leading-tight group-hover:text-accent transition-colors max-w-[280px]"
                          title={it.name}
                        >
                          {it.name}
                        </span>
                        {inferIsWomenEntity(it) && (
                          <span
                            title="Đội bóng đá nữ (Women's Football)"
                            className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 whitespace-nowrap ${getWomenBadgeClass(
                              dark
                            )}`}
                          >
                            Đội nữ
                          </span>
                        )}
                      </div>
                      {(showSubIndex || showSubUid) && (
                        <div className="flex items-center gap-1 text-[10px] font-mono-code ink-muted tabular-nums mt-0.5 leading-tight whitespace-nowrap">
                          {showSubIndex && <span>#{it.index}</span>}
                          {showSubIndex && showSubUid && <span>·</span>}
                          {showSubUid && <span>UID {it.uid}</span>}
                        </div>
                      )}
                    </td>

                    {vis.has("reputation") && (
                      <td className="py-2 px-2.5 text-right text-[12px] font-semibold tabular-nums ink-primary whitespace-nowrap">
                        {(it.reputation ?? 0) > 0
                          ? it.reputation!.toLocaleString("en-US")
                          : "—"}
                      </td>
                    )}

                    {vis.has("balance") && (
                      <td className="py-2 px-2.5 text-right whitespace-nowrap">
                        {typeof it.balance === "number" &&
                        Number.isFinite(it.balance) ? (
                          <span
                            className={`text-[12px] font-bold tabular-nums ${
                              it.balance < 0
                                ? dark
                                  ? "text-rose-400"
                                  : "text-rose-600"
                                : it.balance > 0
                                ? "text-accent"
                                : "ink-secondary"
                            }`}
                          >
                            {formatMoney(it.balance, currencySymbol)}
                          </span>
                        ) : (
                          <span className="text-[11.5px] ink-muted">—</span>
                        )}
                      </td>
                    )}

                    {vis.has("transferBudget") && (
                      <td className="py-2 px-2.5 text-right text-[12px] font-medium tabular-nums ink-secondary whitespace-nowrap">
                        {typeof it.transferBudget === "number" &&
                        Number.isFinite(it.transferBudget)
                          ? formatMoney(it.transferBudget, currencySymbol)
                          : "—"}
                      </td>
                    )}

                    {vis.has("uid") && (
                      <td className="py-2 px-2.5 text-right font-mono-code text-[11px] tabular-nums ink-muted whitespace-nowrap">
                        {it.uid}
                      </td>
                    )}

                    {vis.has("index") && (
                      <td className="py-2 px-2.5 text-right font-mono-code text-[11px] tabular-nums ink-muted whitespace-nowrap">
                        {typeof it.index === "number" && it.index >= 0
                          ? `#${it.index}`
                          : "—"}
                      </td>
                    )}

                    <td className="py-2 pr-3 pl-1 text-right w-7">
                      <ChevronRight className="w-3.5 h-3.5 text-[var(--ink-muted)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition inline" />
                    </td>
                  </tr>
                );
              })}
              {dbVirtual.bottomSpacerHeight > 0 && (
                <tr
                  aria-hidden="true"
                  style={{ height: dbVirtual.bottomSpacerHeight }}
                >
                  <td colSpan={clubColSpan} style={{ padding: 0, border: 0 }} />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const renderOtherTable = (rows: ScanItem[], keyPrefix: string) => {
    const vis = otherCols.visibleSet;
    const showReputation = scanKind !== "nation" && vis.has("reputation");
    const otherColSpan =
      1 +
      (showReputation ? 1 : 0) +
      (vis.has("uid") ? 1 : 0) +
      (vis.has("index") ? 1 : 0) +
      1;

    return (
      <div className="surface-card rounded-xl overflow-hidden min-w-0">
        <div
          ref={dbVirtual.containerRef}
          onScroll={dbVirtual.onScroll}
          className={
            rows.length > 60 ? "overflow-auto max-h-[70vh]" : "overflow-x-auto"
          }
        >
          <table className="w-full text-left">
            <thead className="sticky top-0 z-10">
              <tr className="surface-well text-[10.5px] font-bold uppercase tracking-wider ink-muted whitespace-nowrap">
                {renderSortableTh("name", "Tên", {
                  className: "pl-3.5 min-w-[220px]",
                })}
                {showReputation &&
                  renderSortableTh("reputation", "Danh tiếng", {
                    align: "right",
                  })}
                {vis.has("uid") &&
                  renderSortableTh("uid", "UID", {
                    align: "right",
                  })}
                {vis.has("index") &&
                  renderSortableTh("index", "#Index", {
                    align: "right",
                  })}
                <th className="py-2 pr-3 pl-1 w-7" />
              </tr>
            </thead>

            <tbody>
              {dbVirtual.topSpacerHeight > 0 && (
                <tr
                  aria-hidden="true"
                  style={{ height: dbVirtual.topSpacerHeight }}
                >
                  <td
                    colSpan={otherColSpan}
                    style={{ padding: 0, border: 0 }}
                  />
                </tr>
              )}
              {rows.slice(dbVirtual.startIndex, dbVirtual.endIndex).map((it) => {
                const badge = getKindBadge(it.kind, dark);
                const showSubIndex =
                  typeof it.index === "number" &&
                  it.index >= 0 &&
                  !vis.has("index");
                const showSubUid = !vis.has("uid");

                const openEntity = () => {
                  if (!connected) return;
                  onOpenRef(
                    it.refKey,
                    mapScanKindToEntityKind(it.kind),
                    it.name,
                    it.uid
                  );
                };

                return (
                  <tr
                    key={`${keyPrefix}-${it.kind}-${it.index}-${it.uid}-${it.refKey}`}
                    tabIndex={connected ? 0 : -1}
                    aria-disabled={!connected}
                    title={!connected ? "Chưa kết nối FM27" : undefined}
                    onClick={openEntity}
                    onKeyDown={(e) => {
                      if (!connected) return;
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openEntity();
                      }
                    }}
                    className={`group h-11 outline-none transition-colors even:bg-[var(--bg-row-alt)] hover:bg-[var(--bg-row-hover)] ${
                      connected
                        ? "cursor-pointer"
                        : "opacity-50 cursor-not-allowed"
                    }`}
                  >
                    <td className="py-2 pl-3.5 pr-2.5">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <GameAvatar
                          uid={it.uid}
                          refKey={it.refKey}
                          name={it.name}
                          kind={
                            it.kind === "competition"
                              ? "competition"
                              : it.kind === "nation" || it.kind === "national_team"
                              ? "nation"
                              : "club"
                          }
                          size="xs"
                          dark={dark}
                          enabled={connected}
                        />
                        <span
                          className="text-[12.5px] font-semibold ink-primary truncate leading-tight group-hover:text-accent transition-colors max-w-[320px]"
                          title={it.name}
                        >
                          {it.name}
                        </span>
                        {inferIsWomenEntity(it) && (
                          <span
                            title="Bóng đá nữ (Women's Football)"
                            className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 whitespace-nowrap ${getWomenBadgeClass(
                              dark
                            )}`}
                          >
                            {getWomenBadgeLabel(it.kind)}
                          </span>
                        )}
                        <span
                          className={`px-1.5 py-0.5 rounded-[5px] text-[9.5px] font-semibold leading-none shrink-0 whitespace-nowrap ${badge.cls}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      {(showSubIndex || showSubUid) && (
                        <div className="flex items-center gap-1 text-[10px] font-mono-code ink-muted tabular-nums mt-0.5 leading-tight whitespace-nowrap">
                          {showSubIndex && <span>#{it.index}</span>}
                          {showSubIndex && showSubUid && <span>·</span>}
                          {showSubUid && <span>UID {it.uid}</span>}
                        </div>
                      )}
                    </td>

                    {showReputation && (
                      <td className="py-2 px-2.5 text-right text-[12px] font-semibold tabular-nums text-accent whitespace-nowrap">
                        {(it.reputation ?? 0) > 0
                          ? it.reputation!.toLocaleString("en-US")
                          : "—"}
                      </td>
                    )}

                    {vis.has("uid") && (
                      <td className="py-2 px-2.5 text-right font-mono-code text-[11px] tabular-nums ink-muted whitespace-nowrap">
                        {it.uid}
                      </td>
                    )}

                    {vis.has("index") && (
                      <td className="py-2 px-2.5 text-right font-mono-code text-[11px] tabular-nums ink-muted whitespace-nowrap">
                        {typeof it.index === "number" && it.index >= 0
                          ? `#${it.index}`
                          : "—"}
                      </td>
                    )}

                    <td className="py-2 pr-3 pl-1 text-right w-7">
                      <ChevronRight className="w-3.5 h-3.5 text-[var(--ink-muted)] group-hover:text-[var(--accent)] group-hover:translate-x-0.5 transition inline" />
                    </td>
                  </tr>
                );
              })}
              {dbVirtual.bottomSpacerHeight > 0 && (
                <tr
                  aria-hidden="true"
                  style={{ height: dbVirtual.bottomSpacerHeight }}
                >
                  <td
                    colSpan={otherColSpan}
                    style={{ padding: 0, border: 0 }}
                  />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-2.5 min-w-0 animate-enter">
      {/* Unified Slim Header Bar */}
      <header className="surface-hero rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 min-w-0">
        <div className="flex flex-wrap items-center gap-2.5 min-w-0">
          <h2 className="text-[15px] font-bold tracking-tight ink-primary whitespace-nowrap">
            Database FM27
          </h2>

          {showModeSwitcher && (
            <nav
              aria-label="Chế độ khám phá Database"
              className="surface-well inline-flex flex-wrap p-0.5 rounded-lg items-center gap-0.5 min-w-0"
            >
              {onGlobalSearch && (
                <button
                  type="button"
                  title="Tìm kiếm tức thì toàn bộ Cầu thủ, HLV, CLB, Giải đấu, Quốc gia qua nhân C++ FM27"
                  onClick={() => handleSwitchViewMode("global")}
                  className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                    effectiveMode === "global"
                      ? dark
                        ? "surface-elevated text-accent"
                        : "surface-card text-accent"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <Zap className="w-3.5 h-3.5" />
                  Tìm nhanh
                </button>
              )}

              <button
                type="button"
                title="Quét Database kèm Advanced Genie Scout Pro (lọc tự nhiên, HĐ, lương, chỉ số lẻ & ẩn)"
                onClick={() => handleSwitchViewMode("scan")}
                className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                  effectiveMode === "scan"
                    ? dark
                      ? "surface-elevated text-accent"
                      : "surface-card text-accent"
                    : "ink-secondary hover:ink-primary"
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                Genie Scout
              </button>

              {onLoadShortlists && (
                <button
                  type="button"
                  title="Đọc trực tiếp Shortlist Cầu thủ & Nhân sự từ FM27 để theo dõi và sửa hàng loạt"
                  onClick={() => handleSwitchViewMode("shortlist")}
                  className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                    effectiveMode === "shortlist"
                      ? dark
                        ? "surface-elevated text-accent"
                        : "surface-card text-accent"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <Bookmark className="w-3.5 h-3.5" />
                  Shortlist
                </button>
              )}

              <button
                type="button"
                title="Trung tâm Youth Intake CLB, Lịch ra lò Newgen toàn cầu & Radar Wonderkid đã quét"
                onClick={() => handleSwitchViewMode("youth_intake")}
                className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                  effectiveMode === "youth_intake"
                    ? dark
                      ? "surface-elevated text-accent"
                      : "surface-card text-accent"
                    : "ink-secondary hover:ink-primary"
                }`}
              >
                <GraduationCap className="w-3.5 h-3.5" />
                Youth Intake &amp; Newgen
              </button>
            </nav>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {onOpenBasketModal && (
            <button
              type="button"
              onClick={onOpenBasketModal}
              title="Mở Giỏ cầu thủ đã gom xuyên tìm kiếm để Sửa hàng loạt / Nhân bản / Áp dụng Mẫu"
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                selectedBasketCount > 0
                  ? "bg-accent-soft text-accent"
                  : "btn-tonal ink-secondary hover:ink-primary"
              }`}
            >
              <Check className="w-3.5 h-3.5 shrink-0" />
              <span>Đã chọn ({selectedBasketCount})</span>
            </button>
          )}

          {onOpenRoleWeightEditor && (
            <button
              type="button"
              onClick={onOpenRoleWeightEditor}
              title={
                customWeightProfile
                  ? `Đang dùng bộ trọng số: ${customWeightProfile.name} — Nhấn để tùy chỉnh Trọng số Meta`
                  : "Tùy chỉnh Trọng số FM-Arena Meta & Vai trò"
              }
              className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                customWeightProfile
                  ? "bg-accent-soft text-accent"
                  : "btn-tonal ink-secondary hover:ink-primary"
              }`}
            >
              <Flame className="w-3.5 h-3.5 shrink-0 text-accent" />
              <span>Trọng số Meta</span>
              {customWeightProfile && (
                <span className="max-w-[96px] truncate opacity-85 text-[10.5px] font-medium">
                  · {customWeightProfile.name}
                </span>
              )}
            </button>
          )}

          {onOpenTemplateEditor && (
            <button
              type="button"
              onClick={onOpenTemplateEditor}
              title="Mở Trình biên tập Mẫu cầu thủ (Template Editor)"
              className="btn-tonal inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold ink-secondary hover:ink-primary cursor-pointer whitespace-nowrap"
            >
              <Wand2 className="w-3.5 h-3.5 shrink-0 text-accent" />
              <span>Mẫu cầu thủ</span>
            </button>
          )}
        </div>
      </header>

      {/* Compact Search & Category Strip */}
      {effectiveMode !== "youth_intake" && (
      <div className="surface-card rounded-xl px-3 py-2 space-y-2 min-w-0">
        {effectiveMode === "global" ? (
          /* ================= GLOBAL ENGINE SEARCH MODE ================= */
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="surface-well flex items-center gap-2 flex-1 min-w-[200px] h-9 px-3 rounded-lg">
                <Search className="w-3.5 h-3.5 text-accent shrink-0" />
                <input
                  disabled={!connected || globalLoading}
                  value={globalQuery}
                  onChange={(e) => setGlobalQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      runGlobalSearch();
                    }
                  }}
                  placeholder="Gõ tên bất kỳ: Yamal, Haaland, Real Madrid, Premier League, Vietnam..."
                  className="flex-1 bg-transparent outline-none text-[12.5px] ink-primary placeholder:text-[var(--ink-muted)] disabled:opacity-50 min-w-0"
                />
                {globalQuery && (
                  <button
                    type="button"
                    disabled={globalLoading}
                    onClick={() => {
                      setGlobalQuery("");
                      setGlobalResults([]);
                      setGlobalLastQuery("");
                      setGlobalCat("all");
                      setGlobalGender("all");
                    }}
                    className="p-0.5 rounded-md btn-ghost cursor-pointer disabled:opacity-40"
                    title="Xóa từ khóa"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={!connected || globalLoading || !globalQuery.trim()}
                title={!connected ? "Chưa kết nối FM27" : undefined}
                onClick={() => runGlobalSearch()}
                className="btn-primary inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-[12px] cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {globalLoading ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Zap className="w-3.5 h-3.5" />
                )}
                {globalLoading ? "Đang tìm..." : "Tìm tức thì"}
              </button>

              <button
                type="button"
                onClick={transferGlobalSearchToScout}
                title="Chuyển sang Genie Scout để lọc sâu theo CA, PA, vị trí, chỉ số RAM, hợp đồng & Newgen"
                className="btn-tonal inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-[11.5px] font-semibold ink-secondary hover:ink-primary cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-accent shrink-0" />
                <span>Lọc sâu ở Genie Scout</span>
              </button>
            </div>

            {globalResults.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="flex flex-wrap items-center gap-1">
                    {GLOBAL_CATEGORIES.map((cat) => {
                      const count = globalCategoryCounts[cat.id];
                      if (cat.id !== "all" && count === 0) return null;
                      const active = globalCat === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setGlobalCat(cat.id)}
                          className={`inline-flex items-center gap-1 h-6 px-2.5 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                            active
                              ? "bg-accent-soft text-accent"
                              : "btn-tonal ink-secondary"
                          }`}
                        >
                          <span>{cat.label}</span>
                          <span className="tabular-nums opacity-75">{count}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div
                    role="group"
                    aria-label="Lọc bóng đá Nam / Nữ"
                    className="surface-well inline-flex p-0.5 rounded-lg items-center gap-0.5"
                  >
                    {(
                      [
                        { id: "all", label: "Nam & Nữ" },
                        { id: "male", label: "Nam" },
                        { id: "female", label: "Nữ (Women)" },
                      ] as Array<{ id: GenderFilter; label: string }>
                    ).map((g) => {
                      const active = globalGender === g.id;
                      return (
                        <button
                          key={g.id}
                          type="button"
                          onClick={() => setGlobalGender(g.id)}
                          className={`h-6 px-2 rounded-[6px] text-[10.5px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center ${
                            active
                              ? g.id === "female"
                                ? getWomenBadgeClass(dark)
                                : dark
                                ? "surface-elevated ink-primary"
                                : "surface-card ink-primary"
                              : "ink-secondary hover:ink-primary"
                          }`}
                        >
                          {g.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div className="text-[11px] ink-muted tabular-nums">
                  {filteredGlobalResults.length} / {globalResults.length} kết quả cho &ldquo;{globalLastQuery}&rdquo;
                </div>
              </div>
            )}
          </div>
        ) : effectiveMode === "shortlist" ? (
          /* ================= IN-GAME SHORTLISTS MODE ================= */
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="surface-well inline-flex p-0.5 rounded-lg items-center gap-0.5">
                <button
                  type="button"
                  disabled={shortlistLoading}
                  onClick={() => handleSwitchShortlistKind("player")}
                  className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                    shortlistKind === "player"
                      ? dark
                        ? "surface-elevated text-accent"
                        : "surface-card text-accent"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  Shortlist Cầu thủ
                </button>
                <button
                  type="button"
                  disabled={shortlistLoading}
                  onClick={() => handleSwitchShortlistKind("staff")}
                  className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[7px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                    shortlistKind === "staff"
                      ? dark
                        ? "surface-elevated text-accent"
                        : "surface-card text-accent"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <Briefcase className="w-3.5 h-3.5" />
                  Shortlist Nhân sự / HLV
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[200px] justify-end">
                <div className="surface-well flex items-center gap-2 flex-1 max-w-sm h-8 px-2.5 rounded-lg">
                  <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                  <input
                    value={shortlistQuery}
                    onChange={(e) => setShortlistQuery(e.target.value)}
                    placeholder="Lọc nhanh tên, vị trí, CLB, quốc tịch..."
                    className="flex-1 bg-transparent outline-none text-[12px] ink-primary placeholder:text-[var(--ink-muted)] min-w-0"
                  />
                  {shortlistQuery && (
                    <button
                      type="button"
                      onClick={() => setShortlistQuery("")}
                      className="p-0.5 rounded-md btn-ghost cursor-pointer"
                      title="Xóa từ khóa lọc"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={!connected || shortlistLoading}
                  title={!connected ? "Chưa kết nối FM27" : "Tải lại Shortlist từ FM27"}
                  onClick={() =>
                    loadShortlist(
                      shortlistKind,
                      shortlistLoaded ? shortlistSelectedIndex : undefined
                    )
                  }
                  className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[11.5px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      shortlistLoading ? "animate-spin text-accent" : ""
                    }`}
                  />
                  Tải lại
                </button>
              </div>
            </div>

            {(shortlistList.length > 0 || shortlistItems.length > 0) && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {shortlistList.map((sl) => {
                    const active = sl.index === shortlistSelectedIndex;
                    return (
                      <button
                        key={`${shortlistKind}-${sl.index}`}
                        type="button"
                        disabled={shortlistLoading || !connected}
                        onClick={() => handleSelectShortlistTab(sl.index)}
                        className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-full text-[11px] font-semibold transition cursor-pointer disabled:opacity-50 ${
                          active
                            ? "bg-accent"
                            : "surface-elevated ink-secondary hover:ink-primary"
                        }`}
                      >
                        <Bookmark className="w-3 h-3 shrink-0" />
                        <span className="truncate max-w-[160px]">{sl.name}</span>
                        {sl.countText && (
                          <span className="tabular-nums opacity-80 text-[10.5px]">
                            ({sl.countText})
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-2 ml-auto">
                  <div className="text-[11px] ink-muted tabular-nums">
                    {filteredShortlistItems.length} / {shortlistItems.length} bản ghi
                  </div>
                  {renderColumnPicker("person")}
                </div>
              </div>
            )}

            {/* Interactive Shortlist Management Bar (Create / Clear / Delete — Player Shortlists) */}
            {shortlistKind === "player" && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <div className="surface-well flex items-center gap-1.5 h-7 px-2.5 rounded-lg">
                  <input
                    value={newShortlistName}
                    onChange={(e) => setNewShortlistName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      if (e.key === "Enter" && newShortlistName.trim() && connected && !shortlistActionBusy) {
                        e.preventDefault();
                        const name = newShortlistName.trim();
                        setShortlistActionBusy("create");
                        void bridgeApi
                          .manageShortlist({ op: "create", name })
                          .then((res) => {
                            if (res.ok) {
                              setNewShortlistName("");
                              onToast("Đã tạo Shortlist mới", name, "success");
                              void loadShortlist(shortlistKind, undefined, true);
                            } else {
                              onToast("Không thể tạo Shortlist", res.error, "error");
                            }
                          })
                          .catch((err) =>
                            onToast("Lỗi tạo Shortlist", err instanceof Error ? err.message : String(err), "error")
                          )
                          .finally(() => setShortlistActionBusy(null));
                      }
                    }}
                    placeholder="Tên Shortlist mới..."
                    disabled={!connected || shortlistActionBusy !== null}
                    className="w-40 sm:w-48 bg-transparent outline-none text-[11.5px] ink-primary placeholder:text-[var(--ink-muted)]"
                  />
                </div>
                <button
                  type="button"
                  disabled={!connected || shortlistActionBusy !== null || !newShortlistName.trim()}
                  onClick={async () => {
                    const name = newShortlistName.trim();
                    if (!name || !connected || shortlistActionBusy) return;
                    setShortlistActionBusy("create");
                    try {
                      const res = await bridgeApi.manageShortlist({
                        op: "create",
                        name,
                      });
                      if (res.ok) {
                        setNewShortlistName("");
                        onToast("Đã tạo Shortlist mới", name, "success");
                        await loadShortlist(shortlistKind, undefined, true);
                      } else {
                        onToast("Không thể tạo Shortlist", res.error, "error");
                      }
                    } catch (err) {
                      onToast(
                        "Lỗi tạo Shortlist",
                        err instanceof Error ? err.message : String(err),
                        "error"
                      );
                    } finally {
                      setShortlistActionBusy(null);
                    }
                  }}
                  className="btn-tonal inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  {shortlistActionBusy === "create" ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Plus className="w-3 h-3 text-accent" />
                  )}
                  Tạo Shortlist
                </button>
                <button
                  type="button"
                  disabled={!connected || shortlistActionBusy !== null}
                  onClick={async () => {
                    if (!connected || shortlistActionBusy) return;
                    setShortlistActionBusy("import");
                    try {
                      const res = await bridgeApi.runWorldAction({
                        op: "import_shortlist",
                      });
                      if (res.ok) {
                        onToast("Đã mở nhập Shortlist trong FM27", undefined, "success");
                      } else {
                        onToast("Không thể nhập Shortlist", res.error, "error");
                      }
                    } catch (err) {
                      onToast(
                        "Lỗi nhập Shortlist",
                        err instanceof Error ? err.message : String(err),
                        "error"
                      );
                    } finally {
                      setShortlistActionBusy(null);
                    }
                  }}
                  className="btn-tonal inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  Nhập Shortlist
                </button>
              </div>

              {shortlistList.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={!connected || shortlistActionBusy !== null}
                    onClick={async () => {
                      if (!connected || shortlistActionBusy) return;
                      setShortlistActionBusy("clear");
                      try {
                        const res = await bridgeApi.manageShortlist({
                          op: "clear",
                          index: shortlistSelectedIndex,
                        });
                        if (res.ok) {
                          onToast("Đã làm trống Shortlist hiện tại", undefined, "success");
                          await loadShortlist(shortlistKind, shortlistSelectedIndex, true);
                        } else {
                          onToast("Không thể làm trống Shortlist", res.error, "error");
                        }
                      } catch (err) {
                        onToast(
                          "Lỗi làm trống Shortlist",
                          err instanceof Error ? err.message : String(err),
                          "error"
                        );
                      } finally {
                        setShortlistActionBusy(null);
                      }
                    }}
                    className="btn-tonal inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {shortlistActionBusy === "clear" ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <RotateCcw className="w-3 h-3" />
                    )}
                    Làm trống
                  </button>
                  <button
                    type="button"
                    disabled={!connected || shortlistActionBusy !== null}
                    onClick={async () => {
                      if (!connected || shortlistActionBusy) return;
                      setShortlistActionBusy("delete");
                      try {
                        const res = await bridgeApi.manageShortlist({
                          op: "delete",
                          index: shortlistSelectedIndex,
                        });
                        if (res.ok) {
                          onToast("Đã xóa Shortlist hiện tại", undefined, "success");
                          await loadShortlist(shortlistKind, 0, true);
                        } else {
                          onToast("Không thể xóa Shortlist", res.error, "error");
                        }
                      } catch (err) {
                        onToast(
                          "Lỗi xóa Shortlist",
                          err instanceof Error ? err.message : String(err),
                          "error"
                        );
                      } finally {
                        setShortlistActionBusy(null);
                      }
                    }}
                    className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition disabled:opacity-45 disabled:cursor-not-allowed ${
                      dark
                        ? "bg-rose-500/16 text-rose-300 hover:bg-rose-500/24"
                        : "bg-rose-500/12 text-rose-700 hover:bg-rose-500/20"
                    }`}
                  >
                    {shortlistActionBusy === "delete" ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Trash2 className="w-3 h-3" />
                    )}
                    Xóa Shortlist
                  </button>
                </div>
              )}
            </div>
            )}
          </div>
        ) : (
          /* ================= SCAN & ADVANCED GENIE SCOUT PRO MODE ================= */
          <>
            {/* Row 1: Top Entity Segment Bar + Non-Person Search + Index + Pagination + Single Primary CTA */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="surface-well inline-flex flex-wrap p-0.5 rounded-lg items-center gap-0.5">
                {ENTITY_SEGMENTS.map((seg) => {
                  const Icon = seg.icon;
                  const active = scanKind === seg.id;
                  return (
                    <button
                      key={seg.id}
                      type="button"
                      onClick={() => handleKindSwitch(seg.id)}
                      className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-[6px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                        active
                          ? dark
                            ? "surface-elevated text-accent"
                            : "surface-card text-accent"
                          : "ink-secondary hover:ink-primary"
                      }`}
                    >
                      <Icon className="w-3 h-3" />
                      {seg.label}
                    </button>
                  );
                })}
              </div>

              {scanKind !== "person" && (
                <div className="surface-well flex items-center gap-2 flex-1 min-w-[170px] h-8 px-2.5 rounded-lg">
                  <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                  <input
                    disabled={loading}
                    value={query}
                    onChange={(e) => onQueryChange(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitIndexAndScan();
                      }
                    }}
                    placeholder="Lọc theo tên hoặc UID..."
                    className="flex-1 bg-transparent outline-none text-[12px] ink-primary placeholder:text-[var(--ink-muted)] disabled:opacity-50 min-w-0"
                  />
                  {query && (
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => onQueryChange("")}
                      className="p-0.5 rounded-md btn-ghost cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      title="Xóa từ khóa"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              )}

              {scanKind !== "person" && scanKind !== "nation" && (
                <div
                  role="group"
                  aria-label="Lọc bóng đá Nam / Nữ"
                  className="surface-well inline-flex p-0.5 rounded-lg items-center gap-0.5 shrink-0"
                >
                  {(
                    [
                      { id: "all", label: "Nam & Nữ" },
                      { id: "male", label: "Nam" },
                      { id: "female", label: "Nữ" },
                    ] as Array<{ id: UnifiedScoutGender; label: string }>
                  ).map((g) => {
                    const active = scoutFilters.gender === g.id;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        disabled={loading}
                        onClick={() =>
                          setScoutFilters((prev) => ({
                            ...prev,
                            gender: g.id,
                          }))
                        }
                        className={`h-7 px-2 rounded-[6px] text-[10.5px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center ${
                          active
                            ? g.id === "female"
                              ? getWomenBadgeClass(dark)
                              : dark
                              ? "surface-elevated ink-primary"
                              : "surface-card ink-primary"
                            : "ink-secondary hover:ink-primary"
                        }`}
                      >
                        {g.label}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                <div
                  className="surface-well flex items-center gap-1.5 h-8 px-2.5 rounded-lg"
                  title={
                    scanKind === "person"
                      ? `Để trống hoặc 0 = Smart Discovery tự động; nhập 1..${maxIndexForKind.toLocaleString("en-US")} để quét thủ công từ chỉ số đó`
                      : `Chỉ số bắt đầu (0..${maxIndexForKind.toLocaleString("en-US")})`
                  }
                >
                  <span className="text-[11px] font-medium ink-muted">Index</span>
                  <input
                    type="number"
                    min={0}
                    max={maxIndexForKind}
                    disabled={loading}
                    value={
                      scanKind === "person" &&
                      !indexDraftDirty &&
                      indexDraft === "0"
                        ? ""
                        : indexDraft
                    }
                    placeholder={scanKind === "person" ? "Smart" : "0"}
                    onChange={(e) => {
                      setIndexDraft(e.target.value);
                      setIndexDraftDirty(true);
                    }}
                    onBlur={() => {
                      const parsed = parseDraftIndex();
                      onStartIdxChange(parsed);
                      setIndexDraft(String(parsed));
                      if (parsed === 0) setIndexDraftDirty(false);
                    }}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                      if (e.key === "Enter") {
                        e.preventDefault();
                        commitIndexAndScan();
                      }
                    }}
                    className={`w-14 bg-transparent outline-none text-[12px] font-semibold tabular-nums ink-primary disabled:opacity-50 ${
                      scanKind === "person"
                        ? "placeholder:text-accent placeholder:font-semibold placeholder:opacity-80"
                        : "placeholder:text-[var(--ink-muted)]"
                    }`}
                    aria-label="Chỉ số bắt đầu"
                  />
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handlePrevPage}
                    disabled={loading || scanBlocked || effectiveDraftIndex === 0}
                    className="btn-tonal w-8 h-8 rounded-lg flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    title={
                      isMultiPageMode
                        ? `Quét lùi ${pageStep} bản ghi`
                        : `Trang trước (-${BROWSE_PAGE_SIZE})`
                    }
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={handleNextPage}
                    disabled={nextPageDisabled}
                    className="btn-tonal w-8 h-8 rounded-lg flex items-center justify-center disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                    title={nextPageTitle}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>

                {loading ? (
                  <button
                    type="button"
                    onClick={stopScan}
                    className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-semibold transition cursor-pointer whitespace-nowrap ${
                      dark
                        ? "bg-rose-500/20 text-rose-300 hover:bg-rose-500/30"
                        : "bg-rose-500/15 text-rose-700 hover:bg-rose-500/25"
                    }`}
                  >
                    <Square className="w-3 h-3 fill-current" />
                    Dừng
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={scanBlocked}
                    title={
                      !connected
                        ? "Chưa kết nối FM27"
                        : versionNotice
                        ? "Phiên bản FM27 Bridge hiện tại chưa hỗ trợ quét bảng này"
                        : scanKind === "person" &&
                          isMultiPageMode &&
                          effectiveDraftIndex === 0
                        ? "Chạy Smart Discovery (quét CLB lớn + các dải cầu thủ)"
                        : undefined
                    }
                    onClick={commitIndexAndScan}
                    className="btn-primary inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] cursor-pointer whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {scanKind === "person" &&
                    isMultiPageMode &&
                    effectiveDraftIndex === 0 ? (
                      <Sparkles className="w-3.5 h-3.5" />
                    ) : (
                      <Search className="w-3.5 h-3.5" />
                    )}
                    {items.length > 0 && isPendingNewCriteria
                      ? "Quét lại"
                      : isMultiPageMode
                      ? scanKind === "person"
                        ? "Quét Scout"
                        : "Quét tìm kiếm"
                      : `Quét ${BROWSE_PAGE_SIZE} bản ghi`}
                  </button>
                )}
              </div>
            </div>

            {/* Unified Genie Scout Control Panel (Person Mode Only — Single Source of Truth) */}
            {scanKind === "person" && (
              <div className="surface-elevated rounded-xl p-2.5 space-y-2">
                {activePositionContext && (
                  <div className="rounded-xl px-3 py-2 bg-accent-soft flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <Compass className="w-4 h-4 text-accent shrink-0" />
                      <div className="text-[12px] ink-primary flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-accent">
                          Tìm cầu thủ vị trí{" "}
                          {activePositionContext.intent.slotCode ||
                            activePositionContext.intent.positions.join("/")}
                        </span>
                        {activePositionContext.intent.roleCode && (
                          <span className="px-1.5 py-0.5 rounded-md surface-card text-[10.5px] font-bold ink-primary">
                            {activePositionContext.intent.roleCode}
                            {activePositionContext.intent.roleNameVi
                              ? ` · ${activePositionContext.intent.roleNameVi}`
                              : ""}
                          </span>
                        )}
                        {!activePositionContext.intent.roleCode &&
                          activePositionContext.intent.slotLabel && (
                            <span className="text-[11px] ink-secondary">
                              · {activePositionContext.intent.slotLabel}
                            </span>
                          )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {(
                        [
                          { id: "all", label: "Phù hợp vị trí" },
                          { id: "starter", label: "Đá chính ngay" },
                          { id: "wonderkid", label: "Wonderkid ≤22t" },
                          { id: "bargain", label: "Sắp hết HĐ" },
                        ] as Array<{ id: PositionScoutProfileMode; label: string }>
                      ).map((opt) => {
                        const active = activePositionContext.mode === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={loading}
                            onClick={() =>
                              applyPositionScoutProfile(
                                activePositionContext.intent,
                                opt.id
                              )
                            }
                            className={`h-7 px-2.5 rounded-lg text-[11px] font-bold transition cursor-pointer disabled:opacity-45 ${
                              active
                                ? "bg-accent text-[var(--accent-fg)] shadow-sm"
                                : "surface-card ink-secondary hover:ink-primary"
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                      {onReturnToTactics && (
                        <button
                          type="button"
                          onClick={onReturnToTactics}
                          className="h-7 px-2.5 rounded-lg surface-card text-[11px] font-semibold ink-secondary hover:ink-primary inline-flex items-center gap-1 cursor-pointer"
                          title="Quay lại Chiến thuật & Best XI"
                        >
                          <ChevronLeft className="w-3.5 h-3.5" />
                          <span>Chiến thuật</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setActivePositionContext(null);
                          onClearPositionScoutIntent?.();
                        }}
                        className="w-7 h-7 rounded-lg surface-card inline-flex items-center justify-center ink-muted hover:ink-primary cursor-pointer"
                        title="Đóng thanh gợi ý vị trí"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Row 1: Unified Smart Input + ONE Detail Filter Modal + Query Builder Drawer + Reset All */}
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <div className="flex-1 min-w-[240px] h-9 surface-well rounded-lg px-2.5 flex items-center gap-2">
                      <Wand2 className="w-3.5 h-3.5 text-accent shrink-0" />
                      <input
                        disabled={loading}
                        value={nlQuery}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setNlQuery(nextVal);
                          if (!nextVal.trim()) {
                            lastAppliedNlRef.current = "";
                            if (query !== "") onQueryChange("");
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || e.keyCode === 229) {
                            return;
                          }
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commitIndexAndScan();
                          }
                        }}
                        placeholder='Tên, UID hoặc lệnh nhanh FMRTE: "wonderkid ST pace>15 pa>165 exp<=12m"...'
                        className="flex-1 bg-transparent outline-none text-[12px] ink-primary placeholder:text-[var(--ink-muted)] disabled:opacity-50 min-w-0"
                      />
                      {nlQuery && (
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => {
                            setNlQuery("");
                            lastAppliedNlRef.current = "";
                            if (query !== "") onQueryChange("");
                          }}
                          className="p-0.5 rounded-md btn-ghost cursor-pointer disabled:opacity-40"
                          title="Xóa ô tìm kiếm"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        ensureNationsCatalog();
                        setDetailModalOpen(true);
                      }}
                      title="Mở bộ lọc chi tiết duy nhất: Sân 14 vị trí, 27 chỉ số RAM, 4 chỉ số ẩn, Hạn HĐ, Lương, Quốc tịch, Ngôn ngữ & CLB"
                      className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 ${
                        detailFilterCount > 0
                          ? "bg-accent-soft text-accent"
                          : "surface-card ink-primary hover:bg-[var(--bg-card-hover)]"
                      }`}
                    >
                      <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                      <span>Bộ lọc chi tiết</span>
                      {detailFilterCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-accent text-[var(--accent-fg)] text-[10px] font-bold tabular-nums leading-none">
                          {detailFilterCount}
                        </span>
                      )}
                    </button>

                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => {
                        if (!queryDrawerOpen) {
                          setQueryDrawerOpen(true);
                          setQueryBuilderExpanded(true);
                          setSavePopoverExpanded(false);
                        } else if (!queryBuilderExpanded) {
                          setQueryBuilderExpanded(true);
                        } else {
                          setQueryDrawerOpen(false);
                          setQueryBuilderExpanded(false);
                          setSavePopoverExpanded(false);
                        }
                      }}
                      title="Mở trình tạo điều kiện AND / OR và quản lý bộ lọc cá nhân đã lưu"
                      className={`inline-flex items-center gap-1.5 h-9 px-2.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 ${
                        (queryDrawerOpen && queryBuilderExpanded) ||
                        hasActiveQueryGroupRules
                          ? "bg-accent-soft text-accent"
                          : "surface-card ink-secondary hover:ink-primary"
                      }`}
                    >
                      <Filter className="w-3.5 h-3.5 shrink-0" />
                      <span>Query Builder</span>
                      {activeQueryRuleCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-accent text-[var(--accent-fg)] text-[10px] font-bold tabular-nums leading-none">
                          {activeQueryRuleCount}
                        </span>
                      )}
                      <ChevronDown
                        className={`w-3.5 h-3.5 opacity-75 transition-transform ${
                          queryDrawerOpen && queryBuilderExpanded
                            ? "rotate-180"
                            : ""
                        }`}
                      />
                    </button>

                    {(scoutFiltersActive ||
                      hasActiveQueryGroupRules ||
                      nlQuery.trim().length > 0 ||
                      query.trim().length > 0) && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={resetScoutFilters}
                        title="Xóa toàn bộ điều kiện lọc, từ khóa & Query Builder"
                        className="btn-ghost inline-flex items-center gap-1 h-9 px-2.5 rounded-lg text-[11.5px] font-medium cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Xóa tất cả
                      </button>
                    )}
                  </div>

                  {/* Live Parsed FMRTE Command Preview Chips */}
                  {nlParsed.summaryChips.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1 px-0.5">
                      <span className="text-[10.5px] font-semibold ink-muted mr-0.5">
                        Lệnh FMRTE:
                      </span>
                      {nlParsed.summaryChips.map((chip, idx) => (
                        <span
                          key={`${chip}-${idx}`}
                          className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-semibold"
                        >
                          {chip}
                        </span>
                      ))}
                      {nlParsed.residualQuery && (
                        <span className="px-2 py-0.5 rounded-full surface-card ink-secondary text-[10.5px] font-semibold">
                          Từ khóa: &ldquo;{nlParsed.residualQuery}&rdquo;
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Row 2: Single Core Quick-Filter Bar (Role · Gender · Age · CA · PA · Pos · Free · Newgen 3-State) */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="surface-well inline-flex p-0.5 rounded-lg items-center gap-0.5 h-8">
                    {(
                      [
                        { id: "", label: "Tất cả" },
                        { id: "player", label: "Cầu thủ" },
                        { id: "staff", label: "HLV" },
                        { id: "gk", label: "GK" },
                      ] as Array<{ id: UnifiedScoutRole; label: string }>
                    ).map((opt) => {
                      const active = scoutFilters.role === opt.id;
                      return (
                        <button
                          key={opt.id || "any"}
                          type="button"
                          aria-pressed={active}
                          disabled={loading}
                          onClick={() => {
                            setScoutFilters((prev) => ({
                              ...prev,
                              role: opt.id,
                            }));
                            setActiveSavedFilterId(null);
                          }}
                          className={`h-7 px-2 rounded-[6px] text-[11px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center ${
                            active
                              ? "surface-card ink-primary"
                              : "ink-secondary hover:ink-primary"
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <div
                    role="group"
                    aria-label="Lọc giới tính cầu thủ"
                    className="surface-well inline-flex p-0.5 rounded-lg items-center gap-0.5 h-8"
                  >
                    {(
                      [
                        { id: "all", label: "Nam & Nữ" },
                        { id: "male", label: "Nam" },
                        { id: "female", label: "Nữ" },
                      ] as Array<{ id: UnifiedScoutGender; label: string }>
                    ).map((g) => {
                      const active = scoutFilters.gender === g.id;
                      return (
                        <button
                          key={g.id}
                          type="button"
                          aria-pressed={active}
                          disabled={loading}
                          onClick={() => {
                            setScoutFilters((prev) => ({
                              ...prev,
                              gender: g.id,
                            }));
                            setActiveSavedFilterId(null);
                          }}
                          className={`h-7 px-2 rounded-[6px] text-[10.5px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center ${
                            active
                              ? g.id === "female"
                                ? getWomenBadgeClass(dark)
                                : "surface-card ink-primary"
                              : "ink-secondary hover:ink-primary"
                          }`}
                        >
                          {g.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="surface-well flex items-center gap-1 h-8 px-2 rounded-lg">
                    <span className="text-[10.5px] font-medium ink-muted whitespace-nowrap">
                      Tuổi ≤
                    </span>
                    <input
                      type="number"
                      min={14}
                      max={65}
                      aria-label="Tuổi tối đa"
                      disabled={loading}
                      value={scoutFilters.maxAge}
                      onChange={(e) => {
                        setScoutFilters((prev) => ({
                          ...prev,
                          maxAge: e.target.value,
                        }));
                        setActiveSavedFilterId(null);
                      }}
                      onBlur={() =>
                        setScoutFilters((prev) => {
                          const clamped = parseOptionalBound(
                            prev.maxAge,
                            14,
                            65
                          );
                          return {
                            ...prev,
                            maxAge: clamped !== undefined ? String(clamped) : "",
                          };
                        })
                      }
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) {
                          return;
                        }
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitIndexAndScan();
                        }
                      }}
                      placeholder="21"
                      className="w-8 bg-transparent outline-none text-[11.5px] font-semibold tabular-nums ink-primary placeholder:text-[var(--ink-muted)] placeholder:opacity-55"
                    />
                  </div>

                  <div className="surface-well flex items-center gap-1 h-8 px-2 rounded-lg">
                    <span className="text-[10.5px] font-medium ink-muted whitespace-nowrap">
                      CA ≥
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={200}
                      aria-label="CA tối thiểu"
                      disabled={loading}
                      value={scoutFilters.minCa}
                      onChange={(e) => {
                        setScoutFilters((prev) => ({
                          ...prev,
                          minCa: e.target.value,
                        }));
                        setActiveSavedFilterId(null);
                      }}
                      onBlur={() =>
                        setScoutFilters((prev) => {
                          const clamped = parseOptionalBound(prev.minCa, 1, 200);
                          return {
                            ...prev,
                            minCa: clamped !== undefined ? String(clamped) : "",
                          };
                        })
                      }
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) {
                          return;
                        }
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitIndexAndScan();
                        }
                      }}
                      placeholder="140"
                      className="w-9 bg-transparent outline-none text-[11.5px] font-semibold tabular-nums ink-primary placeholder:text-[var(--ink-muted)] placeholder:opacity-55"
                    />
                  </div>

                  <div className="surface-well flex items-center gap-1 h-8 px-2 rounded-lg">
                    <span className="text-[10.5px] font-medium ink-muted whitespace-nowrap">
                      PA ≥
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={200}
                      aria-label="PA tối thiểu"
                      disabled={loading}
                      value={scoutFilters.minPa}
                      onChange={(e) => {
                        setScoutFilters((prev) => ({
                          ...prev,
                          minPa: e.target.value,
                        }));
                        setActiveSavedFilterId(null);
                      }}
                      onBlur={() =>
                        setScoutFilters((prev) => {
                          const clamped = parseOptionalBound(prev.minPa, 1, 200);
                          return {
                            ...prev,
                            minPa: clamped !== undefined ? String(clamped) : "",
                          };
                        })
                      }
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) {
                          return;
                        }
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitIndexAndScan();
                        }
                      }}
                      placeholder="160"
                      className="w-9 bg-transparent outline-none text-[11.5px] font-semibold tabular-nums ink-primary placeholder:text-[var(--ink-muted)] placeholder:opacity-55"
                    />
                  </div>

                  <PositionSelectBox
                    value={scoutFilters.position}
                    disabled={loading}
                    onChange={(nextPosition) => {
                      setScoutFilters((prev) => {
                        const { pitchCodes } = parsePositionTokens(nextPosition);
                        let nextRole = prev.role;
                        if (pitchCodes.length > 0) {
                          const gkOnly =
                            pitchCodes.length === 1 && pitchCodes[0] === "GK";
                          if (gkOnly && prev.role === "staff") {
                            nextRole = "gk";
                          } else if (
                            !gkOnly &&
                            (prev.role === "staff" || prev.role === "gk")
                          ) {
                            nextRole = "player";
                          }
                        }
                        return {
                          ...prev,
                          position: nextPosition,
                          role: nextRole,
                        };
                      });
                      setActiveSavedFilterId(null);
                    }}
                    onApplyAndScan={
                      !scanBlocked ? () => commitIndexAndScan() : undefined
                    }
                  />

                  <button
                    type="button"
                    aria-pressed={scoutFilters.freeAgent}
                    disabled={loading}
                    onClick={() => {
                      setScoutFilters((prev) => ({
                        ...prev,
                        freeAgent: !prev.freeAgent,
                      }));
                      setActiveSavedFilterId(null);
                    }}
                    className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center ${
                      scoutFilters.freeAgent
                        ? "bg-accent-soft text-accent"
                        : "surface-well ink-secondary hover:ink-primary"
                    }`}
                  >
                    Tự do
                  </button>

                  <button
                    type="button"
                    aria-pressed={scoutFilters.newgen !== "all"}
                    disabled={loading}
                    onClick={cycleNewgenMode}
                    title="Bấm để chuyển chế độ Newgen: Tất cả → Chỉ Newgen → Trừ Newgen"
                    className={`h-8 px-2.5 rounded-lg text-[11px] font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1 ${
                      scoutFilters.newgen === "only"
                        ? "bg-accent-soft text-accent"
                        : scoutFilters.newgen === "exclude"
                        ? dark
                          ? "bg-rose-500/18 text-rose-300"
                          : "bg-rose-500/14 text-rose-700"
                        : "surface-well ink-secondary hover:ink-primary"
                    }`}
                  >
                    {scoutFilters.newgen === "only" ? (
                      <>
                        <Check className="w-3 h-3 shrink-0" />
                        <span>Chỉ Newgen</span>
                      </>
                    ) : scoutFilters.newgen === "exclude" ? (
                      <>
                        <Minus className="w-3 h-3 shrink-0" />
                        <span>Trừ Newgen</span>
                      </>
                    ) : (
                      <span>Newgen</span>
                    )}
                  </button>
                </div>

                {/* Row 3: Single Unified Preset & User-Saved Filter Strip */}
                <div className="flex flex-wrap items-center gap-1">
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-wider ink-muted mr-1 whitespace-nowrap">
                    <Sparkles className="w-3 h-3 text-accent" />
                    Mẫu nhanh
                  </span>

                  {UNIFIED_SCOUT_PRESETS.map((preset) => {
                    const active =
                      !activeSavedFilterId &&
                      !hasActiveQueryGroupRules &&
                      unifiedFiltersEqual(scoutFilters, preset.filters);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={loading}
                        title={preset.description}
                        onClick={() => applyScoutPreset(preset)}
                        className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                          active
                            ? "bg-accent text-[var(--accent-fg)]"
                            : "surface-card ink-secondary hover:ink-primary"
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}

                  {savedScoutFilters.map((uf) => {
                    const active = activeSavedFilterId === uf.id;
                    return (
                      <div
                        key={uf.id}
                        className={`inline-flex items-center rounded-full transition ${
                          active
                            ? "bg-accent text-[var(--accent-fg)]"
                            : "surface-card ink-primary"
                        }`}
                      >
                        <button
                          type="button"
                          disabled={loading}
                          title={uf.description || uf.name}
                          onClick={() => handleApplySavedFilter(uf)}
                          className="inline-flex items-center gap-1 h-7 pl-2.5 pr-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                        >
                          <Bookmark
                            className={`w-3 h-3 shrink-0 ${
                              active ? "opacity-90" : "text-accent"
                            }`}
                          />
                          <span className="max-w-[140px] truncate">{uf.name}</span>
                        </button>
                        <button
                          type="button"
                          disabled={loading}
                          onClick={() => handleDeleteSavedFilter(uf.id)}
                          title={`Xóa bộ lọc "${uf.name}"`}
                          aria-label={`Xóa bộ lọc ${uf.name}`}
                          className="pr-2 pl-0.5 h-7 inline-flex items-center opacity-70 hover:opacity-100 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setQueryDrawerOpen(true);
                      setSavePopoverExpanded(true);
                    }}
                    title="Lưu tổ hợp bộ lọc hiện tại thành bộ lọc cá nhân"
                    className="inline-flex items-center gap-1 h-7 px-2.5 rounded-full btn-ghost text-[11px] font-semibold text-accent cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Lưu mẫu</span>
                  </button>
                </div>

                {/* Conditional Active Detail & Query Chips (100% Transparent, 1-Click Dismiss) */}
                {activeDetailChips.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    <span className="text-[10.5px] font-semibold ink-muted mr-0.5">
                      Đang lọc thêm:
                    </span>
                    {activeDetailChips.map((chip) => (
                      <button
                        key={chip.id}
                        type="button"
                        disabled={loading}
                        onClick={() => handleDismissDetailChip(chip)}
                        title={`Bấm để gỡ tiêu chí "${chip.label}"`}
                        className={`inline-flex items-center gap-1 h-6 px-2 rounded-full text-[10.5px] font-semibold transition cursor-pointer disabled:opacity-45 ${
                          chip.category === "post"
                            ? dark
                              ? "bg-sky-500/18 text-sky-300 hover:bg-sky-500/26"
                              : "bg-sky-500/14 text-sky-700 hover:bg-sky-500/22"
                            : chip.category === "query"
                            ? dark
                              ? "bg-violet-500/18 text-violet-300 hover:bg-violet-500/26"
                              : "bg-violet-500/14 text-violet-700 hover:bg-violet-500/22"
                            : "bg-accent-soft text-accent hover:opacity-85"
                        }`}
                      >
                        <span>{chip.label}</span>
                        <X className="w-3 h-3 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Pending Criteria Notice (Never silently wipes existing results while user edits filters) */}
            {!loading && items.length > 0 && isPendingNewCriteria && (
              <div className="surface-elevated rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 animate-enter">
                <div className="flex items-center gap-2 min-w-0 text-[11.5px] ink-secondary">
                  <Sparkles className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span>
                    Điều kiện tìm kiếm đã thay đổi so với{" "}
                    <strong className="ink-primary tabular-nums">
                      {items.length}
                    </strong>{" "}
                    hồ sơ đang hiển thị — bấm Enter hoặc Quét lại để tải kết quả mới từ FM27.
                  </span>
                </div>
                <button
                  type="button"
                  disabled={scanBlocked}
                  onClick={commitIndexAndScan}
                  className="btn-primary inline-flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11px] cursor-pointer whitespace-nowrap disabled:opacity-45"
                >
                  <RefreshCw className="w-3 h-3" />
                  Quét lại ngay
                </button>
              </div>
            )}

            {/* Live Smart Discovery Status Pill */}
            {smartScanning && !progress && (
              <div className="surface-elevated rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 animate-enter">
                <div className="flex items-center gap-2 min-w-0">
                  <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />
                  <span className="text-[12px] font-semibold ink-primary">
                    Đang quét Smart Discovery (CLB lớn + các dải cầu thủ)...
                  </span>
                </div>
                <button
                  type="button"
                  onClick={stopScan}
                  className={`text-[11px] font-semibold cursor-pointer ${
                    dark
                      ? "text-rose-400 hover:text-rose-300"
                      : "text-rose-600 hover:text-rose-700"
                  }`}
                >
                  Dừng
                </button>
              </div>
            )}

            {/* Live Multi-Page / Fallback Multi-Band Progress Bar */}
            {progress && (
              <div className="surface-elevated rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />
                  <span className="text-[12px] font-semibold ink-primary tabular-nums">
                    {progress.isFallbackBand
                      ? `Đang quét đa dải #${progress.scannedFrom.toLocaleString("en-US")}..#${progress.scannedTo.toLocaleString("en-US")} · Tìm thấy `
                      : `Đang quét #${progress.scannedFrom.toLocaleString("en-US")}..#${progress.scannedTo.toLocaleString("en-US")} · Tìm thấy `}
                    <span className="text-accent">{progress.matched}</span>
                  </span>
                  <span className="text-[11px] ink-muted tabular-nums">
                    ({progress.isFallbackBand ? "Bước" : "Trang"} {progress.page}/
                    {progress.totalPages})
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <div className="w-24 h-1.5 rounded-full surface-well overflow-hidden">
                    <div
                      className="h-full bg-accent transition-all duration-200"
                      style={{
                        width: `${Math.round(
                          (progress.page / progress.totalPages) * 100
                        )}%`,
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={stopScan}
                    className={`text-[11px] font-semibold cursor-pointer ${
                      dark
                        ? "text-rose-400 hover:text-rose-300"
                        : "text-rose-600 hover:text-rose-700"
                    }`}
                  >
                    Dừng
                  </button>
                </div>
              </div>
            )}

            {/* Quick Filter Chips & Smart Telemetry Pill */}
            {items.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  {chips.map((c) => {
                    const active = chipFilter === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setChipFilter(c.id)}
                        className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                          active
                            ? "bg-accent-soft text-accent"
                            : "btn-tonal ink-secondary"
                        }`}
                      >
                        <span>{c.label}</span>
                        <span className="tabular-nums opacity-75">
                          {c.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px] ink-muted tabular-nums">
                  {smartMeta &&
                    (!smartMeta.fallback &&
                    (smartMeta.ramTurbo || smartMeta.scanned >= 50_000) ? (
                      (() => {
                        const durationStr = formatScanDurationMs(
                          smartMeta.elapsedMs ?? smartMeta.ramScanMs
                        );
                        return (
                          <span
                            title={buildRamTurboTooltip(
                              smartMeta.scanned,
                              smartMeta.ramScanMs,
                              smartMeta.elapsedMs
                            )}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-semibold leading-none tabular-nums"
                          >
                            <Zap className="w-3 h-3 shrink-0" />
                            <span>
                              Quét nhanh{" "}
                              {smartMeta.scanned.toLocaleString("en-US")} nhân sự
                              {durationStr ? ` · ${durationStr}` : ""}
                            </span>
                          </span>
                        );
                      })()
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full surface-well text-[10.5px] font-semibold ink-secondary">
                        <Sparkles className="w-3 h-3 text-accent shrink-0" />
                        {smartMeta.fallback
                          ? `Quét đa dải · ${smartMeta.bandsScanned} dải · ${smartMeta.scanned.toLocaleString("en-US")} hồ sơ`
                          : `Smart Scout · ${smartMeta.eliteClubsScanned.toLocaleString("en-US")} CLB lớn · ${smartMeta.bandsScanned} dải · ${smartMeta.scanned.toLocaleString("en-US")} hồ sơ`}
                      </span>
                    ))}
                  {hasPendingLanguageLookup && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-semibold leading-none">
                      <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                      <span>Đang đọc ngôn ngữ từ game...</span>
                    </span>
                  )}
                  {!hasPendingLanguageLookup &&
                    activeLanguageFilter &&
                    personLanguagesFailed && (
                      <span
                        title="FM27 Bridge không trả về dữ liệu ngôn ngữ — hãy cập nhật Bridge hoặc gỡ lọc ngôn ngữ"
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold leading-none ${
                          dark
                            ? "bg-amber-500/18 text-amber-300"
                            : "bg-amber-500/15 text-amber-800"
                        }`}
                      >
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>Lỗi đọc ngôn ngữ RAM</span>
                      </span>
                    )}
                  {!hasPendingLanguageLookup &&
                    activeLanguageFilter &&
                    !personLanguagesFailed && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full surface-well ink-secondary text-[10.5px] font-semibold leading-none">
                        <Languages className="w-3 h-3 text-accent shrink-0" />
                        <span>Ngôn ngữ: {activeLanguageFilter}</span>
                      </span>
                    )}
                  <span>
                    {filteredItems.length} / {items.length} kết quả
                    {!smartMeta ? ` · Từ #${startIdx}` : ""}
                  </span>
                  {renderColumnPicker(
                    scanKind === "person"
                      ? "person"
                      : scanKind === "club"
                      ? "club"
                      : "other",
                    scanKind === "nation"
                  )}
                </div>
              </div>
            )}
          </>
        )}
      </div>
      )}

      {/* Collapsible Query Builder Drawer (Genie Scout) & Isolated Bar (Shortlist) */}
      {effectiveMode === "shortlist" ? (
        <SavedScoutFiltersBar
          dark={dark}
          savedFilters={savedScoutFilters}
          activeFilterId={shortlistActiveFilterId}
          queryGroup={shortlistQueryGroup}
          onApplySavedFilter={handleApplyShortlistSavedFilter}
          onSaveCurrentFilter={handleSaveShortlistFilter}
          onDeleteSavedFilter={handleDeleteSavedFilter}
          onChangeQueryGroup={handleChangeShortlistQueryGroup}
          onClearQueryGroup={handleClearShortlistFilters}
          excludeAttrBuiltIns
          matchedCount={
            shortlistItems.length > 0 ? filteredShortlistItems.length : undefined
          }
          totalCount={
            shortlistItems.length > 0 ? shortlistItems.length : undefined
          }
        />
      ) : effectiveMode === "scan" && scanKind === "person" && queryDrawerOpen ? (
        <SavedScoutFiltersBar
          dark={dark}
          savedFilters={savedScoutFilters}
          activeFilterId={activeSavedFilterId}
          queryGroup={queryGroup}
          onApplySavedFilter={handleApplySavedFilter}
          onSaveCurrentFilter={handleSaveCurrentFilter}
          onDeleteSavedFilter={handleDeleteSavedFilter}
          onChangeQueryGroup={handleChangeQueryGroup}
          onClearQueryGroup={handleClearQueryGroup}
          hideBuiltIns
          builderOpen={queryBuilderExpanded}
          onBuilderOpenChange={(nextOpen) => {
            setQueryBuilderExpanded(nextOpen);
            if (!nextOpen && !savePopoverExpanded) {
              setQueryDrawerOpen(false);
            }
          }}
          savePopoverOpen={savePopoverExpanded}
          onSavePopoverOpenChange={(nextOpen) => {
            setSavePopoverExpanded(nextOpen);
            if (!nextOpen && !queryBuilderExpanded) {
              setQueryDrawerOpen(false);
            }
          }}
          onScanWithRules={commitIndexAndScan}
          scanBusy={loading || scanBlocked}
          matchedCount={items.length > 0 ? filteredItems.length : undefined}
          totalCount={items.length > 0 ? items.length : undefined}
        />
      ) : null}

      {/* Bridge Version Notice for Competition / Nation / National Team */}
      {effectiveMode === "scan" && versionNotice && (
        <div className="surface-elevated rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <div
              className={`w-8 h-8 rounded-lg shrink-0 flex items-center justify-center ${
                dark
                  ? "bg-amber-500/15 text-amber-300"
                  : "bg-amber-500/15 text-amber-700"
              }`}
            >
              <Info className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold ink-primary">
                {isV2NationalTeamNotice
                  ? `FM27 Bridge v${bridgeVersion} đang chạy chưa hỗ trợ quét bảng Đội tuyển QG`
                  : `FM27 Bridge v${bridgeVersion} đang chạy chưa hỗ trợ quét bảng này`}
              </div>
              <p className="text-[11.5px] ink-secondary mt-0.5 leading-snug">
                FM27 Bridge v3.0+ đã bổ sung quét đầy đủ Giải đấu, Quốc gia &amp;
                Đội tuyển QG — hãy khởi động lại FM27 sau khi cập nhật DLL. Bạn
                vẫn có thể bấm{" "}
                <span className="font-semibold ink-primary">
                  &ldquo;Đọc màn hình&rdquo;
                </span>{" "}
                để chỉnh sửa tức thì.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={!connected}
            onClick={onLoadViewed}
            className="btn-primary inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[11.5px] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
          >
            <Eye className="w-3.5 h-3.5" />
            Đọc màn hình
          </button>
        </div>
      )}

      {/* Dense Results Area */}
      {effectiveMode === "youth_intake" ? (
        <YouthIntakeHubPanel
          dark={dark}
          connected={connected}
          readOnlyMode={readOnlyMode}
          gameDate={gameDate}
          scannedItems={items}
          onOpenRef={(refKey, name, uid) => {
            if (!connected) return;
            onOpenRef(refKey, "person", name, uid);
          }}
          onQuickScanNewgens={handleQuickScanNewgens}
          onToast={onToast}
        />
      ) : effectiveMode === "global" ? (
        <div className="surface-card rounded-xl p-2.5 min-w-0">
          {filteredGlobalResults.length > 0 ? (
            <GlobalSearchResultsTable
              results={filteredGlobalResults}
              dark={dark}
              connected={connected}
              getKindBadge={getKindBadge}
              onOpen={(item) => {
                if (!connected) return;
                onOpenRef(item.refKey, item.kind, item.name, item.uid);
              }}
            />
          ) : (
            <div className="py-8 text-center space-y-2">
              <div className="w-10 h-10 rounded-xl surface-elevated mx-auto flex items-center justify-center">
                {globalLoading ? (
                  <Loader2 className="w-4 h-4 text-accent animate-spin" />
                ) : (
                  <Zap className="w-4 h-4 text-accent" />
                )}
              </div>
              <div className="text-[12.5px] font-medium ink-secondary max-w-lg mx-auto">
                {globalLoading
                  ? `Đang tìm kiếm toàn cầu "${globalQuery.trim()}" trong nhân C++ FM27...`
                  : !connected
                  ? "Chưa kết nối FM27 — hãy mở game và Load Save để dùng Tìm nhanh toàn cầu."
                  : globalLastQuery
                  ? `Không tìm thấy kết quả khớp "${globalLastQuery}". Thử từ khóa ngắn hơn hoặc chuyển sang Genie Scout.`
                  : "Nhập tên cầu thủ, HLV, CLB, giải đấu, quốc gia hoặc đội tuyển QG rồi nhấn Enter — trả kết quả toàn save trong tích tắc."}
              </div>
            </div>
          )}
        </div>
      ) : effectiveMode === "shortlist" ? (
        sortedShortlistItems.length > 0 ? (
          renderPersonTable(
            sortedShortlistItems,
            shortlistDynamicAttrKeys,
            `sl-${shortlistKind}-${shortlistSelectedIndex}`
          )
        ) : (
          <div className="surface-card rounded-xl p-2.5 min-w-0">
            <div className="py-8 text-center space-y-2">
              <div
                className={`w-10 h-10 rounded-xl mx-auto flex items-center justify-center ${
                  !connected
                    ? dark
                      ? "bg-rose-400/14 text-rose-300"
                      : "bg-rose-500/12 text-rose-600"
                    : shortlistError
                    ? dark
                      ? "bg-amber-400/14 text-amber-300"
                      : "bg-amber-500/14 text-amber-700"
                    : "surface-elevated"
                }`}
              >
                {shortlistLoading ? (
                  <Loader2 className="w-4 h-4 text-accent animate-spin" />
                ) : !connected ? (
                  <WifiOff className="w-4 h-4" />
                ) : shortlistError ? (
                  <AlertTriangle className="w-4 h-4" />
                ) : (
                  <Bookmark className="w-4 h-4 text-accent" />
                )}
              </div>

              <div className="text-[12.5px] font-medium ink-secondary max-w-lg mx-auto">
                {shortlistLoading
                  ? "Đang đọc danh sách Shortlist trực tiếp từ FM27..."
                  : !connected
                  ? "Chưa kết nối FM27 — hãy mở game và Load Save để đọc Shortlist trong game."
                  : shortlistError
                  ? shortlistError
                  : shortlistItems.length > 0
                  ? shortlistQuery.trim()
                    ? `Không có bản ghi nào khớp "${shortlistQuery.trim()}"${
                        hasActiveShortlistRules ? " và bộ lọc Shortlist" : ""
                      } trong Shortlist hiện tại.`
                    : "Không có bản ghi nào khớp bộ lọc hiện tại trong Shortlist."
                  : shortlistList.length === 0
                  ? `Chưa tìm thấy Shortlist ${
                      shortlistKind === "staff" ? "Nhân sự / HLV" : "Cầu thủ"
                    } nào trong save hiện tại.`
                  : "Shortlist đang chọn hiện chưa có bản ghi nào."}
              </div>

              {!shortlistLoading &&
                shortlistItems.length > 0 &&
                (shortlistQuery.trim() || hasActiveShortlistRules) && (
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {hasActiveShortlistRules && (
                      <button
                        type="button"
                        onClick={handleClearShortlistFilters}
                        className="btn-tonal h-7.5 px-3 rounded-lg text-[11.5px] cursor-pointer"
                      >
                        Xóa bộ lọc Shortlist
                      </button>
                    )}
                    {shortlistQuery.trim() && (
                      <button
                        type="button"
                        onClick={() => setShortlistQuery("")}
                        className="btn-tonal h-7.5 px-3 rounded-lg text-[11.5px] cursor-pointer"
                      >
                        Hiện tất cả ({shortlistItems.length})
                      </button>
                    )}
                  </div>
                )}

              {!shortlistLoading &&
                connected &&
                (shortlistError || shortlistList.length === 0) && (
                  <button
                    type="button"
                    onClick={() => loadShortlist(shortlistKind)}
                    className="btn-tonal inline-flex items-center gap-1.5 h-7.5 px-3 rounded-lg text-[11.5px] cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Tải lại Shortlist
                  </button>
                )}
            </div>
          </div>
        )
      ) : sortedScanItems.length > 0 ? (
        scanKind === "person" ? (
          renderPersonTable(sortedScanItems, scanDynamicAttrKeys, "scan-person")
        ) : scanKind === "club" ? (
          renderClubTable(sortedScanItems, "scan-club")
        ) : (
          renderOtherTable(sortedScanItems, "scan-other")
        )
      ) : (
        <div className="surface-card rounded-xl p-2.5 min-w-0">
          <div className="py-8 text-center space-y-3">
            <div className="text-[12.5px] font-medium ink-secondary max-w-xl mx-auto">
              {loading
                ? smartScanning
                  ? "Đang quét Smart Discovery (CLB lớn + các dải cầu thủ)..."
                  : progress
                  ? progress.isFallbackBand
                    ? `Đang quét đa dải #${progress.scannedFrom.toLocaleString("en-US")}..#${progress.scannedTo.toLocaleString("en-US")}...`
                    : `Đang quét tự động #${progress.scannedFrom.toLocaleString("en-US")}..#${progress.scannedTo.toLocaleString("en-US")}...`
                  : "Đang đọc trực tiếp từ nhân C++ FM27..."
                : hasPendingLanguageLookup ? (
                  <span className="inline-flex items-center gap-2">
                    <Loader2 className="w-3.5 h-3.5 text-accent animate-spin shrink-0" />
                    <span>Đang kiểm tra ngôn ngữ cầu thủ trong game FM27...</span>
                  </span>
                ) : !connected ? (
                  "Chưa kết nối FM27 — hãy mở game và Load Save để quét Database."
                ) : items.length > 0 ? (
                  `Đã tải ${items.length} hồ sơ từ FM27 nhưng bộ lọc sau quét đang ẩn toàn bộ kết quả:`
                ) : scanKind === "person" &&
                  (isMultiPageMode || effectiveDraftIndex === 0) ? (
                  'Bấm "Quét Scout" hoặc chọn nhanh 1 mẫu (Wonderkid U21, Tiền đạo tốc độ…) để Smart Discovery quét trực tiếp toàn bộ save FM27.'
                ) : isMultiPageMode ? (
                  `Bấm "Quét Scout" hoặc nhấn Enter để quét tự động ${pageStep} bản ghi khớp điều kiện hiện tại.`
                ) : (
                  `Bấm "Quét ${BROWSE_PAGE_SIZE} bản ghi" hoặc dùng "Đọc màn hình" để mở bất kỳ đối tượng nào trong save.`
                )}
            </div>

            {!loading && !hasPendingLanguageLookup && items.length > 0 && (
              <div className="space-y-2.5 max-w-xl mx-auto">
                {postScanResult.blockingReasons.length > 0 && (
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    {postScanResult.blockingReasons.map((reason) => (
                      <button
                        key={reason.id}
                        type="button"
                        title={reason.detail}
                        onClick={() => {
                          if (reason.kind === "club") {
                            setScoutFilters((prev) => ({ ...prev, club: "" }));
                            setActiveSavedFilterId(null);
                          } else if (reason.kind === "language") {
                            clearLanguageFilter();
                            setActiveSavedFilterId(null);
                          } else if (reason.kind === "injured") {
                            setScoutFilters((prev) => ({
                              ...prev,
                              injuredOnly: false,
                            }));
                            setActiveSavedFilterId(null);
                          } else if (reason.kind === "queryGroup") {
                            handleClearQueryGroup();
                          } else if (reason.kind === "chip") {
                            setChipFilter("all");
                          } else if (reason.kind === "gender") {
                            setScoutFilters((prev) => ({
                              ...prev,
                              gender: "all",
                            }));
                            setActiveSavedFilterId(null);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 h-7.5 px-3 rounded-full bg-accent-soft text-accent text-[11.5px] font-semibold cursor-pointer hover:opacity-85 transition"
                      >
                        <span>{reason.label}</span>
                        <X className="w-3 h-3 shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-center gap-2">
                  {(isPendingNewCriteria ||
                    postScanResult.blockingReasons.some((r) => r.needsRescan)) &&
                    !scanBlocked && (
                      <button
                        type="button"
                        onClick={commitIndexAndScan}
                        className="btn-primary inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[11.5px] cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {scanKind === "person"
                          ? "Quét lại toàn save FM27 với bộ lọc này"
                          : "Quét lại với bộ lọc này"}
                      </button>
                    )}

                  <button
                    type="button"
                    onClick={clearPostScanFilters}
                    className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[11.5px] font-semibold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Hiện lại toàn bộ {items.length} hồ sơ đã tải
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Universal Mass Edit Floating Tonal Dock */}
      {canMassEdit &&
        (selectedTargets.length > 0 ||
          (effectiveMassBusy && normalizedMassProgress)) && (
          <div className="sticky bottom-4 z-30 flex justify-center pointer-events-none">
            <div className="pointer-events-auto surface-dock rounded-[16px] px-3 py-2 flex flex-wrap items-center justify-center gap-1.5 animate-enter max-w-full">
              {effectiveMassBusy && normalizedMassProgress ? (
                <div className="flex flex-wrap items-center gap-3 px-1">
                  <Loader2 className="w-4 h-4 text-accent animate-spin shrink-0" />
                  <div className="text-[12px] font-semibold ink-primary tabular-nums">
                    Đang chỉnh hàng loạt{" "}
                    <span className="text-accent">
                      {normalizedMassProgress.done}/
                      {normalizedMassProgress.total}
                    </span>
                    {normalizedMassProgress.currentName && (
                      <span className="ink-muted font-medium ml-1.5">
                        · {normalizedMassProgress.currentName}
                      </span>
                    )}
                  </div>
                  <div className="w-28 h-1.5 rounded-full surface-well overflow-hidden">
                    <div
                      className="h-full bg-accent transition-all duration-200"
                      style={{ width: `${massPct}%` }}
                    />
                  </div>
                </div>
              ) : (
                <>
                  {/* Selection Count & Hidden-Selection Safety Indicator */}
                  {hiddenSelectedCount > 0 ? (
                    <div className="inline-flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 h-8 rounded-[10px] text-[11.5px] font-bold tabular-nums whitespace-nowrap ${
                          dark
                            ? "bg-amber-400/18 text-amber-300"
                            : "bg-amber-500/16 text-amber-800"
                        }`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {selectedTargets.length} đã chọn ({hiddenSelectedCount}{" "}
                          đang ẩn)
                        </span>
                      </span>
                      <button
                        type="button"
                        disabled={effectiveMassBusy}
                        onClick={keepOnlyVisibleSelected}
                        className={`inline-flex items-center h-8 px-2.5 rounded-[9px] text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                          dark
                            ? "bg-amber-400/12 text-amber-200 hover:bg-amber-400/22"
                            : "bg-amber-500/12 text-amber-800 hover:bg-amber-500/20"
                        }`}
                      >
                        Chỉ giữ đang hiển thị
                      </button>
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-1.5 px-2.5 h-8 rounded-[10px] bg-accent-soft text-accent text-[12px] font-bold tabular-nums whitespace-nowrap shrink-0">
                      {effectiveMassBusy && (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      )}
                      <span>{selectionSummaryText}</span>
                    </div>
                  )}

                  {isClubMassSelection ? (
                    /* -------- Club Mass Edit Actions (IGE + ~1ms RAM Turbo!) -------- */
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={massDisabled}
                        title={!connected ? "Chưa kết nối FM27" : undefined}
                        onClick={() =>
                          runMassEdit({
                            type: "club_boost_budget",
                            amount: 100_000_000,
                          })
                        }
                        className={`btn-tonal inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                          effectiveMassBusy
                            ? "disabled:cursor-wait"
                            : "disabled:cursor-not-allowed"
                        }`}
                      >
                        <Wallet className="w-3.5 h-3.5 text-accent shrink-0" />
                        +100M Ngân sách
                      </button>

                      <button
                        type="button"
                        disabled={massDisabled}
                        title="Cộng +200M Số dư & Quỹ CN trực tiếp vào game"
                        onClick={async () => {
                          const uids = selectedTargets
                            .map((t) => t.uid)
                            .filter((u): u is number => typeof u === "number" && u > 0);
                          if (uids.length === 0) return;
                          try {
                            const items = uids.flatMap((uid) => [
                              { uid, field: "balance", mode: "add" as const, value: 200_000_000 },
                              { uid, field: "transfer_budget", mode: "add" as const, value: 200_000_000 },
                            ]);
                            const res = await bridgeApi.ramEntityBatch({
                              entityKind: "club",
                              items,
                            });
                            if (res.ok) {
                              onToast(
                                `⚡ +200M (${res.elapsedMs}ms)`,
                                `Đã ghi ${res.applied} chỉ số tài chính cho ${uids.length} CLB`,
                                "success"
                              );
                            } else {
                              onToast("Cộng tiền CLB thất bại", res.error, "error");
                            }
                          } catch (e) {
                            onToast("Lỗi ghi dữ liệu CLB", e instanceof Error ? e.message : String(e), "error");
                          }
                        }}
                        className="bg-accent-soft text-accent inline-flex items-center gap-1 h-8 px-2.5 rounded-[9px] text-[12px] font-bold cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Zap className="w-3.5 h-3.5 shrink-0" />
                        +200M
                      </button>

                      <button
                        type="button"
                        disabled={massDisabled}
                        title="Đẩy toàn bộ Cơ sở tập luyện, Đào tạo trẻ, Tuyển mộ trẻ, Thương mại lên 20/20 trực tiếp trong game"
                        onClick={async () => {
                          const uids = selectedTargets
                            .map((t) => t.uid)
                            .filter((u): u is number => typeof u === "number" && u > 0);
                          if (uids.length === 0) return;
                          try {
                            const facFields = [
                              "training_facilities",
                              "youth_facilities",
                              "junior_coaching",
                              "youth_recruitment",
                              "corporate_facilities",
                              "club_morale",
                            ];
                            const items = uids.flatMap((uid) =>
                              facFields.map((field) => ({
                                uid,
                                field,
                                mode: "set" as const,
                                value: 20,
                              }))
                            );
                            const res = await bridgeApi.ramEntityBatch({
                              entityKind: "club",
                              items,
                            });
                            if (res.ok) {
                              onToast(
                                `⚡ Max Cơ sở vật chất 20/20 (${res.elapsedMs}ms)`,
                                `Đã nâng cấp ${uids.length} CLB (${res.applied} trường ghi trực tiếp vào game)`,
                                "success"
                              );
                            } else {
                              onToast("Nâng cấp Cơ sở vật chất thất bại", res.error, "error");
                            }
                          } catch (e) {
                            onToast("Lỗi ghi dữ liệu CLB", e instanceof Error ? e.message : String(e), "error");
                          }
                        }}
                        className="btn-tonal inline-flex items-center gap-1 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        Max Cơ sở 20/20
                      </button>
                    </div>
                  ) : (
                    /* -------- Person (Player / Staff) Grouped Mass Edit Dropdowns -------- */
                    <>
                      {onAddTargetsToBasket && (
                        <button
                          type="button"
                          disabled={massDisabled}
                          title="Gom các cầu thủ đang chọn vào Giỏ xuyên tìm kiếm (Selected Basket)"
                          onClick={() => {
                            if (selectedExtendedTargets.length === 0) return;
                            onAddTargetsToBasket(selectedExtendedTargets);
                            onToast(
                              "Đã thêm vào Giỏ đã chọn",
                              `Đã gom ${selectedExtendedTargets.length} cầu thủ vào Giỏ xuyên tìm kiếm`,
                              "success"
                            );
                          }}
                          className="btn-tonal inline-flex items-center gap-1 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                        >
                          <Plus className="w-3.5 h-3.5 text-accent shrink-0" />
                          <span>+ Giỏ</span>
                        </button>
                      )}

                      {onOpenBulkEditTargets && (
                        <button
                          type="button"
                          disabled={massDisabled}
                          title="Mở Bulk Edit Studio (Sửa chỉ số chọn lọc, Clone từ cầu thủ khác, Áp dụng Mẫu)"
                          onClick={() => {
                            if (selectedExtendedTargets.length === 0) return;
                            onOpenBulkEditTargets(selectedExtendedTargets);
                          }}
                          className="bg-accent-soft text-accent inline-flex items-center gap-1 h-8 px-2.5 rounded-[9px] text-[12px] font-bold cursor-pointer whitespace-nowrap disabled:opacity-50"
                        >
                          <Wand2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Sửa nâng cao</span>
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={massDisabled}
                        title="Mở khóa 100% báo cáo Scout tức thì cho các cầu thủ đang chọn"
                        onClick={async () => {
                          const refKeys = selectedTargets
                            .map((t) => t.refKey)
                            .filter(Boolean);
                          if (refKeys.length === 0) return;
                          try {
                            const res = await bridgeApi.runScoutingAction({
                              op: "debug_scout_player",
                              refKeys,
                            });
                            if (res.ok) {
                              onToast(
                                "Instant Scout hoàn tất",
                                `Đã mở báo cáo Scout cho ${res.scouted ?? refKeys.length} cầu thủ`,
                                "success"
                              );
                            } else {
                              onToast("Instant Scout thất bại", res.error, "error");
                            }
                          } catch (e) {
                            onToast("Lỗi Instant Scout", e instanceof Error ? e.message : String(e), "error");
                          }
                        }}
                        className="btn-tonal inline-flex items-center gap-1 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Eye className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                        <span>Instant Scout</span>
                      </button>

                      <button
                        type="button"
                        disabled={massDisabled}
                        title="Thêm các cầu thủ đang chọn vào Squad Planner CLB"
                        onClick={async () => {
                          const refKeys = selectedTargets
                            .map((t) => t.refKey)
                            .filter(Boolean);
                          if (refKeys.length === 0) return;
                          try {
                            const res = await bridgeApi.runScoutingAction({
                              op: "squad_planner_add_club",
                              refKeys,
                            });
                            if (res.ok) {
                              onToast(
                                "Đã thêm vào Squad Planner CLB",
                                `${res.dispatched ?? refKeys.length} cầu thủ`,
                                "success"
                              );
                            } else {
                              onToast("Lỗi Squad Planner", res.error, "error");
                            }
                          } catch (e) {
                            onToast("Lỗi Squad Planner", e instanceof Error ? e.message : String(e), "error");
                          }
                        }}
                        className="btn-tonal inline-flex items-center gap-1 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Users className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span>Planner CLB</span>
                      </button>

                      <button
                        type="button"
                        disabled={massDisabled}
                        onClick={() => void runMassEdit({ type: "ca_to_rca" })}
                        title={`Đồng bộ CA = RCA (Khả năng hiện tại được đề xuất) cho ${selectedTargets.length} cầu thủ — PA tự nâng nếu thấp hơn CA mới. Đọc từng cầu thủ nên mất vài giây mỗi người.`}
                        className="btn-tonal inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        <Gauge className="w-3.5 h-3.5 text-accent shrink-0" />
                        <span>CA = RCA</span>
                      </button>

                      <button
                        type="button"
                        disabled={massDisabled}
                        title="Trẻ hóa -2 tuổi tức thì trực tiếp trong game"
                        onClick={async () => {
                          const uids = selectedTargets
                            .map((t) => t.uid)
                            .filter((u): u is number => typeof u === "number" && u > 0);
                          if (uids.length === 0) return;
                          try {
                            const res = await bridgeApi.ramPersonExtended({
                              uids,
                              field: "dob_year",
                              mode: "add",
                              value: 2,
                            });
                            if (res.ok) {
                              onToast(
                                `⚡ Trẻ hóa -2 tuổi (${res.elapsedMs}ms)`,
                                `Đã trẻ hóa ${res.applied}/${uids.length} người`,
                                "success"
                              );
                            } else {
                              onToast("Trẻ hóa thất bại", res.error, "error");
                            }
                          } catch (e) {
                            onToast("Lỗi Trẻ hóa", e instanceof Error ? e.message : String(e), "error");
                          }
                        }}
                        className="btn-tonal inline-flex items-center gap-1 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <CalendarPlus className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        <span>-2 tuổi</span>
                      </button>

                      {/* Grouped Tăng lực Portal Dropdown */}
                      <div ref={boostMenuRef} className="relative">
                        <button
                          ref={boostTriggerRef}
                          type="button"
                          disabled={massDisabled}
                          aria-haspopup="menu"
                          aria-expanded={activeDockMenu === "boost"}
                          title={
                            !connected
                              ? "Chưa kết nối FM27"
                              : "Tăng chỉ số CA/PA hoặc gia hạn hợp đồng hàng loạt"
                          }
                          onClick={() => toggleDockMenu("boost")}
                          className={`btn-tonal inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                            effectiveMassBusy
                              ? "disabled:cursor-wait"
                              : "disabled:cursor-not-allowed"
                          }`}
                        >
                          <TrendingUp className="w-3.5 h-3.5 text-accent shrink-0" />
                          <span>Tăng lực</span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 ink-muted transition-transform ${
                              activeDockMenu === "boost" ? "rotate-180" : ""
                            }`}
                          />
                        </button>

                        {activeDockMenu === "boost" &&
                          dockPopoverPos &&
                          typeof document !== "undefined" &&
                          createPortal(
                            <div
                              ref={activeDropdownRef}
                              role="menu"
                              aria-label="Tăng lực hàng loạt"
                              data-accent={portalAccent}
                              style={{
                                position: "fixed",
                                top: dockPopoverPos.top,
                                bottom: dockPopoverPos.bottom,
                                left: dockPopoverPos.left,
                                right: dockPopoverPos.right,
                              }}
                              className="surface-modal w-[264px] max-w-[calc(100vw-2rem)] rounded-[14px] p-1.5 z-50 animate-enter"
                            >
                              <div
                                className="overflow-y-auto space-y-0.5"
                                style={{
                                  maxHeight: `${dockPopoverPos.maxHeight}px`,
                                }}
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  disabled={massDisabled}
                                  onClick={() =>
                                    runMassEdit({
                                      type: "boost_ca_pa",
                                      delta: 5,
                                    })
                                  }
                                  className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  <div className="flex items-center gap-1.5 text-[12px] font-semibold ink-primary">
                                    <TrendingUp className="w-3.5 h-3.5 text-accent shrink-0" />
                                    <span>+5 CA/PA</span>
                                  </div>
                                  <div className="text-[11px] ink-muted mt-0.5 leading-snug">
                                    Nâng +5 CA và PA cho đối tượng đã chọn
                                  </div>
                                </button>

                                <button
                                  type="button"
                                  role="menuitem"
                                  disabled={massDisabled}
                                  onClick={() =>
                                    runMassEdit({ type: "pa_190" })
                                  }
                                  className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  <div className="flex items-center gap-1.5 text-[12px] font-semibold ink-primary">
                                    <Flame
                                      className={`w-3.5 h-3.5 shrink-0 ${
                                        dark
                                          ? "text-amber-400"
                                          : "text-amber-600"
                                      }`}
                                    />
                                    <span>PA 190+</span>
                                  </div>
                                  <div className="text-[11px] ink-muted mt-0.5 leading-snug">
                                    Đặt tiềm năng tối thiểu 190
                                  </div>
                                </button>

                                <button
                                  type="button"
                                  role="menuitem"
                                  disabled={massDisabled}
                                  onClick={() =>
                                    runMassEdit({
                                      type: "extend_contract",
                                      years: 2,
                                    })
                                  }
                                  className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                >
                                  <div className="flex items-center gap-1.5 text-[12px] font-semibold ink-primary">
                                    <CalendarPlus
                                      className={`w-3.5 h-3.5 shrink-0 ${
                                        dark
                                          ? "text-violet-400"
                                          : "text-violet-600"
                                      }`}
                                    />
                                    <span>Gia hạn HĐ +2 năm</span>
                                  </div>
                                  <div className="text-[11px] ink-muted mt-0.5 leading-snug">
                                    Kéo dài hạn hợp đồng thêm 2 năm
                                  </div>
                                </button>
                              </div>
                            </div>,
                            document.body
                          )}
                      </div>

                      {/* Grouped Hồi phục Portal Dropdown (Players Only) */}
                      {hasSelectedPlayers && (
                        <div ref={recoveryMenuRef} className="relative">
                          <button
                            ref={recoveryTriggerRef}
                            type="button"
                            disabled={massDisabled}
                            aria-haspopup="menu"
                            aria-expanded={activeDockMenu === "recovery"}
                            title={
                              !connected
                                ? "Chưa kết nối FM27"
                                : hasSelectedStaff
                                ? `Áp dụng cho ${playerMassTargets.length} cầu thủ đã chọn`
                                : "Hồi phục thể lực & chữa chấn thương hàng loạt"
                            }
                            onClick={() => toggleDockMenu("recovery")}
                            className={`btn-tonal inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                              effectiveMassBusy
                                ? "disabled:cursor-wait"
                                : "disabled:cursor-not-allowed"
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
                                activeDockMenu === "recovery"
                                  ? "rotate-180"
                                  : ""
                              }`}
                            />
                          </button>

                          {activeDockMenu === "recovery" &&
                            dockPopoverPos &&
                            typeof document !== "undefined" &&
                            createPortal(
                              <div
                                ref={activeDropdownRef}
                                role="menu"
                                aria-label="Hồi phục hàng loạt"
                                data-accent={portalAccent}
                                style={{
                                  position: "fixed",
                                  top: dockPopoverPos.top,
                                  bottom: dockPopoverPos.bottom,
                                  left: dockPopoverPos.left,
                                  right: dockPopoverPos.right,
                                }}
                                className="surface-modal w-[264px] max-w-[calc(100vw-2rem)] rounded-[14px] p-1.5 z-50 animate-enter"
                              >
                                <div
                                  className="overflow-y-auto space-y-0.5"
                                  style={{
                                    maxHeight: `${dockPopoverPos.maxHeight}px`,
                                  }}
                                >
                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled={massDisabled}
                                    onClick={() =>
                                      runMassEdit(
                                        { type: "peak_fitness" },
                                        playerMassTargets
                                      )
                                    }
                                    className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                  >
                                    <div className="flex items-center gap-1.5 text-[12px] font-semibold ink-primary">
                                      <Zap
                                        className={`w-3.5 h-3.5 shrink-0 ${
                                          dark ? "text-sky-400" : "text-sky-600"
                                        }`}
                                      />
                                      <span>Max Thể lực</span>
                                    </div>
                                    <div className="text-[11px] ink-muted mt-0.5 leading-snug">
                                      {hasSelectedStaff
                                        ? `Áp dụng cho ${playerMassTargets.length} cầu thủ đã chọn`
                                        : "Đẩy Condition & Sharpness lên 100%"}
                                    </div>
                                  </button>

                                  <button
                                    type="button"
                                    role="menuitem"
                                    disabled={massDisabled}
                                    onClick={() =>
                                      runMassEdit(
                                        { type: "heal_injuries" },
                                        playerMassTargets
                                      )
                                    }
                                    className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                  >
                                    <div className="flex items-center gap-1.5 text-[12px] font-semibold ink-primary">
                                      <HeartPulse
                                        className={`w-3.5 h-3.5 shrink-0 ${
                                          dark
                                            ? "text-emerald-400"
                                            : "text-emerald-600"
                                        }`}
                                      />
                                      <span>Chữa chấn thương</span>
                                    </div>
                                    <div className="text-[11px] ink-muted mt-0.5 leading-snug">
                                      {hasSelectedStaff
                                        ? `Áp dụng cho ${playerMassTargets.length} cầu thủ đã chọn`
                                        : "Xóa sạch mọi chấn thương hiện tại"}
                                    </div>
                                  </button>
                                </div>
                              </div>,
                              document.body
                            )}
                        </div>
                      )}
                    </>
                  )}

                  {/* Preset Portal Dropdown (never clips) */}
                  {presetSections.length > 0 && (
                    <div ref={presetMenuRef} className="relative">
                      <button
                        ref={presetTriggerRef}
                        type="button"
                        disabled={massDisabled}
                        aria-haspopup="menu"
                        aria-expanded={activeDockMenu === "preset"}
                        title={!connected ? "Chưa kết nối FM27" : undefined}
                        onClick={() => toggleDockMenu("preset")}
                        className={`btn-tonal inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[9px] text-[12px] font-semibold cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                          effectiveMassBusy
                            ? "disabled:cursor-wait"
                            : "disabled:cursor-not-allowed"
                        }`}
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5 text-accent shrink-0" />
                        <span>
                          {isClubMassSelection ? "Áp Preset CLB" : "Áp Preset"}
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 ink-muted transition-transform ${
                            activeDockMenu === "preset" ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      {activeDockMenu === "preset" &&
                        dockPopoverPos &&
                        typeof document !== "undefined" &&
                        createPortal(
                          <div
                            ref={activeDropdownRef}
                            role="menu"
                            aria-label="Áp dụng Preset hàng loạt"
                            data-accent={portalAccent}
                            style={{
                              position: "fixed",
                              top: dockPopoverPos.top,
                              bottom: dockPopoverPos.bottom,
                              left: dockPopoverPos.left,
                              right: dockPopoverPos.right,
                            }}
                            className="surface-modal w-72 max-w-[calc(100vw-2rem)] rounded-[14px] p-2 z-50 animate-enter"
                          >
                            <div
                              className="overflow-y-auto space-y-2"
                              style={{
                                maxHeight: `${dockPopoverPos.maxHeight}px`,
                              }}
                            >
                              {presetSections.map((section) => (
                                <div key={section.id}>
                                  <div className="px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ink-muted">
                                    {section.title}
                                  </div>
                                  <div className="space-y-0.5">
                                    {section.items.map((preset) => (
                                      <button
                                        key={preset.id}
                                        type="button"
                                        role="menuitem"
                                        disabled={massDisabled}
                                        onClick={() =>
                                          runMassEdit({
                                            type: "preset",
                                            preset,
                                          })
                                        }
                                        className="row-interactive w-full text-left px-2.5 py-2 rounded-[10px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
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
                              ))}
                            </div>
                          </div>,
                          document.body
                        )}
                    </div>
                  )}

                  {/* Deselect All (Compact Icon-Only) */}
                  <button
                    type="button"
                    disabled={effectiveMassBusy}
                    title="Bỏ chọn tất cả"
                    aria-label="Bỏ chọn tất cả"
                    onClick={clearSelection}
                    className="btn-ghost inline-flex items-center justify-center w-8 h-8 rounded-[9px] cursor-pointer shrink-0 disabled:opacity-50"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      {/* Unified Detail Filter Modal (14-Position Mini-Pitch + 27 RAM Attrs + Hidden & Contract) */}
      <AdvancedSearchModal
        open={detailModalOpen}
        dark={dark}
        saveGuid={saveGuid}
        filters={detailModalInitial.filters}
        query={detailModalInitial.query}
        currencySymbol={currencySymbol}
        nationsCatalog={nationsCatalog}
        languagesCatalog={languagesCatalog}
        onClose={() => setDetailModalOpen(false)}
        onApply={(nextFilters, nextQuery) => {
          const normalized = normalizeUnifiedFilters(nextFilters);
          setDetailModalOpen(false);
          if (viewMode !== "scan") {
            handleSwitchViewMode("scan");
          }
          ensurePersonKindClean();
          setScoutFilters(normalized);
          setActiveSavedFilterId(null);
          setNlQuery(nextQuery);
          lastAppliedNlRef.current = nextQuery;
          onQueryChange(nextQuery);
          setIndexDraftDirty(false);

          if (connected) {
            void runScan(0, "person", nextQuery, normalized, queryGroup);
          }
        }}
      />
    </div>
  );
};
