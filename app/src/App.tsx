import React, {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArchiveRestore,
  BarChart3,
  Building2,
  CalendarRange,
  Check,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Copy,
  Crosshair,
  Database,
  Eye,
  Gem,
  GitCompareArrows,
  HeartHandshake,
  Image as ImageIcon,
  Info,
  LayoutDashboard,
  Lock,
  Minus,
  Moon,
  Palette,
  PictureInPicture2,
  Pin,
  Radio,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Snowflake,
  Square,
  Sun,
  User,
  Users,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import {
  bridgeApi,
  bridgeHasRamDirectBatch,
  DEFAULT_SETTINGS,
  desktopApi,
  isEntityLoadAbortedError,
  partitionRamBatchResults,
  resolveFreezeRamBatchMode,
  setClientReadOnlyMode,
} from "./api";
import {
  isRamFastFieldId,
  remapDraftsByStableKey,
} from "./utils/ramEntityHydrator";
import {
  isTransientSearchUnavailableError,
  rankAndFilterGlobalSearchResults,
  type QuickSearchOptions,
} from "./utils/quickSearch";
import { matchesQuery } from "./utils/text";
import type {
  ChangeConfirmItem,
  ChangeConfirmProgressReporter,
  ChangeConfirmRequest,
} from "./components/ChangeConfirmModal";
import { DashboardView } from "./components/DashboardView";
import { TitlebarQuickSearch } from "./components/TitlebarQuickSearch";
import { GameAvatar, ClubCrest } from "./components/GameAvatar";
import { EntityTabBar } from "./components/EntityTabBar";
import { ViewErrorBoundary } from "./components/ViewErrorBoundary";
import {
  useEntityTabs,
  useSelectedPlayersBasket,
} from "./utils/entityTabs";
import {
  extractTemplateFromEntity,
  upsertPlayerTemplate,
  type PlayerTemplate,
} from "./utils/playerTemplates";
import type { BulkEditTargetPlayer } from "./components/BulkEditStudioModal";
import { useAnalyticsCache } from "./hooks/useAnalyticsCache";
import { useToastQueue } from "./hooks/useToastQueue";
import type { BargainMode } from "./utils/bargains";
import type {
  ActionLogEntry,
  BatchSetFieldResultItem,
  BatchSetFieldsResponse,
  ClubAuditResponse,
  DbSearchResult,
  DevSnapshot,
  EditorTableDetail,
  EntityKind,
  EntityResponse,
  FieldItem,
  FieldMetaResponse,
  FreezeRule,
  GlobalSearchResult,
  MassEditTarget,
  MovePersonRequest,
  NavTab,
  OppositionPlayer,
  OppositionScoutResponse,
  PersonSeasonStats,
  PresetCategory,
  PresetItem,
  RamDirectBatchEdit,
  ScanEntityType,
  ScanItem,
  SetFieldResponse,
  ShortlistResponse,
  SimilarPlayerMatch,
  SimilarPlayersResponse,
  SquadPlayer,
  StaffMember,
  StatusResponse,
  SwapPlayersRequest,
  TableRowMutationRequest,
  TeamSummary,
  ThemeAccent,
  ToastMsg,
  VaultRecord,
  YouthIntakeInfo,
} from "./types";
import {
  ACCENT_THEMES,
  COACH_CATEGORY_BY_ID,
  adaptEntityToSquad,
  adaptOppositionPlayerToSquad,
  adaptSimilarMatchToSquad,
  applyWrittenFieldState,
  areDraftRecordsEqual,
  batchResponseHasSessionEvicted,
  buildCoachBoostEdits,
  buildFieldChangeConfirmItem,
  buildLoadActionKey,
  classifySquadLine,
  computePersistentCareerId,
  findMatchingLiveField,
  findRemappedTableCell,
  formatCareerSaveLabel,
  getConfirmEntityBadge,
  inferUidFromRefKey,
  isBooleanField,
  isBridgeV1,
  isClubBalanceField,
  isClubTransferBudgetField,
  isConnectionOrTimeoutError,
  isCurrentAbilityField,
  isInverseFreezeField,
  isNumericFieldKind,
  isPotentialAbilityField,
  isSessionEvictedError,
  migrateLegacyCareerRecords,
  parseAndClampNumericField,
  sanitizeOutgoingFieldValue,
  shouldPauseAutoFreeze,
  syncEntitySummary,
  validateSafeMoneyValue,
  type MassEditMode,
  type TeamScopeState,
} from "./utils/appHelpers";
import type { ClubAuditIssue } from "./utils/clubAudit";
import type { CoachingCategoryId } from "./utils/coachingCalc";
import {
  captureEntitySnapshot,
  getPlayerDevSnapshots,
  upsertDevSnapshot,
} from "./utils/devTracker";
import {
  enrichField,
  formatFieldDisplay,
  formatIsoDateDisplay,
  getDynamicPaCeiling,
  getEntityCategory,
  isContractExpiryField,
  isCorePlayerAttr20,
  isPresetEligibleField,
  isRecommendedCaField,
  isWritableGameDate,
  normalizeComparableValue,
  setLiveNationMap,
  shiftIsoDateYears,
} from "./utils/fieldMeta";
import {
  getPresetDisplayItems,
  matchPresetToFields,
  normalizePresetCategory,
} from "./utils/presets";
import {
  extractCurrencySymbol,
  formatMoney,
  normalizeBoolString,
  normalizeSearch,
} from "./utils/text";

// Code-split secondary views & modals (keeps DashboardView eager for zero startup waterfall)
const AssetSettingsModal = lazy(() =>
  import("./components/AssetSettingsModal").then((m) => ({
    default: m.AssetSettingsModal,
  }))
);
const DiagnosticsDrawer = lazy(() =>
  import("./components/DiagnosticsDrawer").then((m) => ({
    default: m.DiagnosticsDrawer,
  }))
);
const BargainHunterView = lazy(() =>
  import("./components/BargainHunterView").then((m) => ({
    default: m.BargainHunterView,
  }))
);
const ChangeConfirmModal = lazy(() =>
  import("./components/ChangeConfirmModal").then((m) => ({
    default: m.ChangeConfirmModal,
  }))
);
const CompareView = lazy(() =>
  import("./components/CompareView").then((m) => ({ default: m.CompareView }))
);
const DatabaseView = lazy(() =>
  import("./components/DatabaseView").then((m) => ({ default: m.DatabaseView }))
);
const DataHubView = lazy(() =>
  import("./components/DataHubView").then((m) => ({ default: m.DataHubView }))
);
const DynamicsView = lazy(() =>
  import("./components/DynamicsView").then((m) => ({ default: m.DynamicsView }))
);
const EntityEditor = lazy(() =>
  import("./components/EntityEditor").then((m) => ({ default: m.EntityEditor }))
);
const FinanceRadarView = lazy(() =>
  import("./components/FinanceRadarView").then((m) => ({
    default: m.FinanceRadarView,
  }))
);
const FixturePlannerView = lazy(() =>
  import("./components/FixturePlannerView").then((m) => ({
    default: m.FixturePlannerView,
  }))
);
import type { SmartFreezePresetId } from "./components/FreezeView";
const FreezeView = lazy(() =>
  import("./components/FreezeView").then((m) => ({ default: m.FreezeView }))
);
const LiveMatchPanel = lazy(() =>
  import("./components/LiveMatchPanel").then((m) => ({
    default: m.LiveMatchPanel,
  }))
);
const MatchdayHud = lazy(() =>
  import("./components/MatchdayHud").then((m) => ({ default: m.MatchdayHud }))
);
const OppositionScoutView = lazy(() =>
  import("./components/OppositionScoutView").then((m) => ({
    default: m.OppositionScoutView,
  }))
);
const QuickActionsView = lazy(() =>
  import("./components/QuickActionsView").then((m) => ({
    default: m.QuickActionsView,
  }))
);
const SpotlightModal = lazy(() =>
  import("./components/SpotlightModal").then((m) => ({
    default: m.SpotlightModal,
  }))
);
const SquadView = lazy(() =>
  import("./components/SquadView").then((m) => ({ default: m.SquadView }))
);
const TacticalFitView = lazy(() =>
  import("./components/TacticalFitView").then((m) => ({
    default: m.TacticalFitView,
  }))
);
const VaultView = lazy(() =>
  import("./components/VaultView").then((m) => ({ default: m.VaultView }))
);
const BulkEditStudioModal = lazy(() =>
  import("./components/BulkEditStudioModal").then((m) => ({
    default: m.BulkEditStudioModal,
  }))
);
const TemplateEditorModal = lazy(() =>
  import("./components/TemplateEditorModal").then((m) => ({
    default: m.TemplateEditorModal,
  }))
);

const APP_VERSION =
  typeof __APP_VERSION__ === "string" && __APP_VERSION__.trim()
    ? __APP_VERSION__.trim()
    : "6.3.3";

const RAM_FITNESS_NAME_RX =
  /^(the trang chung|condition|overall condition|do ben tran dau|match sharpness|sharpness|met moi|fatigue|tinh than|morale)$/i;

function parseStrictRamInteger(raw: string | undefined | null): number | null {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  if (/^[+-]?\d+$/.test(s)) {
    const n = Number(s);
    return Number.isSafeInteger(n) ? n : null;
  }
  if (/^[+-]?\d+\.\d+$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n) && Math.abs(n - Math.round(n)) < 1e-6) {
      return Math.round(n);
    }
  }
  return null;
}

interface RamFieldSpecDescriptor {
  attrKey: string;
  sectionGroup: string;
  path: string;
  name: string;
  value?: string;
}

function buildCoachRamSpecs(
  categoryIds: CoachingCategoryId[]
): RamFieldSpecDescriptor[] {
  const byKey = new Map<string, RamFieldSpecDescriptor>();
  const add = (
    attrKey: string,
    path: string,
    name: string
  ) => {
    if (!byKey.has(attrKey)) {
      byKey.set(attrKey, {
        attrKey,
        sectionGroup: "StaffDetailsSections",
        path,
        name,
      });
    }
  };

  // Always boost DDM (Determination, Level of Discipline, Motivating)
  add("determination", "Tinh thần", "Quyết tâm");
  add("discipline", "Tinh thần", "Quyền hạn");
  add("motivating", "Tinh thần", "Khả năng tạo động lực");

  for (const catId of categoryIds) {
    const cat = COACH_CATEGORY_BY_ID[catId];
    if (!cat) continue;
    if (cat.id === "gk_shot" || cat.id === "gk_handling") {
      add("goalkeepers", "Huấn luyện", "Thủ môn");
    } else if (cat.group === "fitness") {
      add("fitness", "Huấn luyện", "Thể lực");
    } else if (cat.group === "defending") {
      add("defending", "Huấn luyện", "Phòng ngự");
    } else if (cat.group === "attacking") {
      add("attacking", "Huấn luyện", "Tấn công");
    } else if (cat.group === "possession") {
      add("possession", "Huấn luyện", "Kiểm soát bóng");
    } else if (cat.group === "set_pieces") {
      add("set_pieces", "Huấn luyện", "Tình huống cố định");
    }
    if (cat.secondaryKey === "tactical") {
      add("tactical", "Huấn luyện", "Chiến thuật");
    } else if (cat.secondaryKey === "technical") {
      add("technical", "Huấn luyện", "Kỹ thuật");
    }
  }

  return Array.from(byKey.values());
}

function buildPresetRamFieldSpecs(
  preset: PresetItem,
  isStaffTarget: boolean
): { eligible: boolean; specs: Array<RamFieldSpecDescriptor & { value: string }> } {
  const displayItems = getPresetDisplayItems(preset);
  if (displayItems.length === 0) {
    return { eligible: false, specs: [] };
  }

  const sectionGroup = isStaffTarget
    ? "StaffDetailsSections"
    : "PlayerAttributeSections";
  const specs: Array<RamFieldSpecDescriptor & { value: string }> = [];
  const seen = new Set<string>();
  const hasBallControlInPreset = displayItems.some(
    (it) => normalizeSearch(it.label) === "kiem soat bong"
  );

  for (let i = 0; i < displayItems.length; i += 1) {
    const item = displayItems[i];
    const parsedInt = parseStrictRamInteger(item.rawValue);
    if (parsedInt === null) {
      return { eligible: false, specs: [] };
    }

    let fieldName = item.label.trim();
    let fieldPath = (item.scope ?? "").trim();

    if (
      isStaffTarget &&
      normalizeSearch(fieldName) === "tinh than" &&
      normalizeSearch(fieldPath).includes("huan luyen")
    ) {
      // Built-in staff preset maps both "Kiểm soát bóng" and "Tinh thần" (Mental) to the same RAM slot (0x35)
      if (hasBallControlInPreset) continue;
      if (item.englishAlias) fieldName = item.englishAlias;
    }

    if (
      !isStaffTarget &&
      !fieldPath &&
      RAM_FITNESS_NAME_RX.test(normalizeSearch(fieldName))
    ) {
      fieldPath = "Chỉ số > Thể lực";
    }

    const dedupeKey = `${normalizeSearch(fieldPath)}::${normalizeSearch(fieldName)}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    specs.push({
      attrKey: `p_${i}`,
      sectionGroup,
      path: fieldPath,
      name: fieldName,
      value: String(parsedInt),
    });
  }

  return { eligible: specs.length > 0, specs };
}

function buildSyntheticRamEntityAndEdit(params: {
  openEntity: EntityResponse | null;
  refKey: string;
  uid: number;
  name: string;
  isPlayer: boolean;
  fieldGroup: string;
  fieldPath: string;
  fieldName: string;
  prevValue: string;
  newValue: string;
  displayValue?: string;
}): {
  entity: EntityResponse;
  edit: {
    field: FieldItem;
    updatedField: FieldItem;
    prevValue: string;
    newValue: string;
  };
} {
  const {
    openEntity,
    refKey,
    uid,
    name,
    isPlayer,
    fieldGroup,
    fieldPath,
    fieldName,
    prevValue,
    newValue,
    displayValue,
  } = params;
  const matchesOpen = Boolean(
    openEntity &&
      openEntity.kind === "person" &&
      ((uid > 0 && openEntity.uid === uid) ||
        (Boolean(refKey) && openEntity.refKey === refKey))
  );
  const liveField = matchesOpen && openEntity
    ? findMatchingLiveField(openEntity.fields, fieldPath, fieldName)
    : undefined;

  const baseField = liveField
    ? { ...liveField, value: prevValue }
    : enrichField({
        id: `ram_${uid}_${fieldPath}_${fieldName}`,
        group: fieldGroup,
        path: fieldPath,
        name: fieldName,
        kind: "number",
        value: prevValue,
        displayValue: prevValue,
        isReadOnly: false,
      });

  const updatedField = applyWrittenFieldState(baseField, newValue, displayValue);
  const entity: EntityResponse = {
    kind: "person",
    refKey,
    uid,
    name,
    isPlayer,
    fields: [updatedField],
  };

  return {
    entity,
    edit: {
      field: baseField,
      updatedField,
      prevValue,
      newValue: updatedField.value,
    },
  };
}

function ViewLoadingFallback({ label }: { label?: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="animate-enter space-y-4 py-1"
    >
      <div className="surface-card rounded-2xl p-5 flex items-center justify-between gap-4">
        <div className="space-y-2.5 flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-accent animate-pulse shrink-0" />
            <span className="text-[11.5px] font-semibold ink-secondary truncate">
              {label ? `Đang mở ${label}...` : "Đang tải phân hệ..."}
            </span>
          </div>
          <div className="skeleton h-6 w-56 rounded-lg" />
          <div className="skeleton h-3.5 w-80 max-w-full rounded-md opacity-75" />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div className="skeleton h-8 w-24 rounded-xl" />
          <div className="skeleton h-8 w-24 rounded-xl" />
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="surface-card rounded-2xl p-4 space-y-2.5">
            <div className="skeleton h-3 w-20 rounded-md opacity-75" />
            <div className="skeleton h-6 w-28 rounded-lg" />
            <div className="skeleton h-2.5 w-24 rounded-md opacity-60" />
          </div>
        ))}
      </div>

      <div className="surface-card rounded-2xl p-5 space-y-3">
        <div className="skeleton h-4 w-44 rounded-md" />
        <div className="space-y-2 pt-1">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="skeleton h-10 w-full rounded-xl opacity-80" />
          ))}
        </div>
      </div>
    </div>
  );
}

function HudLoadingFallback() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="h-full w-full surface-canvas flex flex-col items-center justify-center gap-2.5 p-4"
    >
      <span className="w-2.5 h-2.5 rounded-full bg-accent animate-pulse" />
      <span className="text-[12px] font-semibold ink-secondary">
        Đang mở Matchday HUD...
      </span>
    </div>
  );
}

export default function App() {
  // Platform & Window Chrome State
  const [platform, setPlatform] = useState<string>("windows");
  const [isMaximized, setIsMaximized] = useState<boolean>(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState<boolean>(false);
  const [hudMode, setHudMode] = useState<boolean>(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState<boolean>(false);
  const [assetSettingsOpen, setAssetSettingsOpen] = useState<boolean>(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState<boolean>(false);
  const themeMenuRef = useRef<HTMLDivElement>(null);

  // Persisted Settings
  const [dark, setDark] = useState<boolean>(DEFAULT_SETTINGS.dark);
  const [accent, setAccent] = useState<ThemeAccent>(DEFAULT_SETTINGS.accent);
  const [instantMode, setInstantMode] = useState<boolean>(
    DEFAULT_SETTINGS.instantMode
  );
  const [freezeAutoEnabled, setFreezeAutoEnabled] = useState<boolean>(
    DEFAULT_SETTINGS.freezeAutoEnabled
  );
  const [freezeIntervalSec, setFreezeIntervalSec] = useState<number>(
    DEFAULT_SETTINGS.freezeIntervalSec
  );
  const [readOnlyMode, setReadOnlyMode] = useState<boolean>(
    Boolean(DEFAULT_SETTINGS.readOnlyMode)
  );
  const [ramWritesDisabled, setRamWritesDisabled] = useState<boolean>(
    Boolean(DEFAULT_SETTINGS.ramWritesDisabled)
  );
  const [inMatch, setInMatch] = useState<boolean>(false);
  const readOnlyModeRef = useRef<boolean>(Boolean(DEFAULT_SETTINGS.readOnlyMode));
  const ramWritesDisabledRef = useRef<boolean>(
    Boolean(DEFAULT_SETTINGS.ramWritesDisabled)
  );
  const inMatchRef = useRef<boolean>(false);
  const settingsLoadedRef = useRef(false);

  // Navigation & Modal State
  const [tab, setTab] = useState<NavTab>("dashboard");
  const [spotlightOpen, setSpotlightOpen] = useState(false);

  // Bridge, Multi-Squad & Staff State (v3.0)
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [lastSaveGuid, setLastSaveGuid] = useState<number>(0);
  const [squad, setSquad] = useState<SquadPlayer[]>([]);
  const [firstTeamSquad, setFirstTeamSquad] = useState<SquadPlayer[]>([]);
  const [loadingSquad, setLoadingSquad] = useState(false);
  const [teams, setTeams] = useState<TeamSummary[]>([]);
  const [loanedOutCount, setLoanedOutCount] = useState<number>(0);
  const [youthCandidatesCount, setYouthCandidatesCount] = useState<number>(0);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [staffLoading, setStaffLoading] = useState<boolean>(false);
  const [staffInitialMode, setStaffInitialMode] = useState<"list" | "optimizer">(
    "list"
  );
  const [activeTeamScope, setActiveTeamScope] = useState<TeamScopeState>({
    scope: "first",
    teamIndex: 0,
  });
  const [compareCacheVersion, setCompareCacheVersion] = useState<number>(0);
  const [, setNationsVersion] = useState<number>(0);

  // v5.0 Club Audit, Opposition Scout & Player Development Tracker State
  const [clubAudit, setClubAudit] = useState<ClubAuditResponse | null>(null);
  const [clubAuditLoading, setClubAuditLoading] = useState<boolean>(false);
  const [oppositionData, setOppositionData] =
    useState<OppositionScoutResponse | null>(null);
  const [oppositionLoading, setOppositionLoading] = useState<boolean>(false);
  const [oppositionError, setOppositionError] = useState<string | null>(null);
  const [recentOpponents, setRecentOpponents] = useState<
    Array<{ refKey: string; name: string; uid: number }>
  >([]);
  const [devSnapshots, setDevSnapshots] = useState<DevSnapshot[]>([]);

  // Lifted View States (preserve across tab switches)
  const [squadSearch, setSquadSearch] = useState("");
  const [squadTier, setSquadTier] = useState<
    "all" | "elite" | "upside" | "wonderkid"
  >("all");
  const [compareInitialPlayers, setCompareInitialPlayers] = useState<
    SquadPlayer[]
  >([]);
  const [scanKind, setScanKind] = useState<ScanEntityType>("club");
  const [scanStartIdx, setScanStartIdx] = useState<number>(0);
  const [scanQuery, setScanQuery] = useState<string>("");
  const [scanItems, setScanItems] = useState<ScanItem[]>([]);
  const [dbLastSearchedQuery, setDbLastSearchedQuery] = useState<string>("");
  const [dbLastScannedEnd, setDbLastScannedEnd] = useState<number | null>(null);

  // Active Entity Editor State
  const [entity, setEntity] = useState<EntityResponse | null>(null);
  const [entityParams, setEntityParams] = useState<{
    target?: string;
    refKey?: string;
    keepTeam?: boolean;
  }>({});
  const [editorInitialSubTab, setEditorInitialSubTab] = useState<
    string | undefined
  >(undefined);
  const [loadingEntity, setLoadingEntity] = useState(false);
  const [syncingEntityDetails, setSyncingEntityDetails] = useState(false);
  const [applying, setApplying] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [draftUndoStack, setDraftUndoStack] = useState<
    Array<Record<string, string>>
  >([]);
  const [changeConfirm, setChangeConfirm] =
    useState<ChangeConfirmRequest | null>(null);

  // Multi-Tab Entity Workspace + Cross-Search Selected Basket + Bulk/Template Studio Modals
  const entityTabs = useEntityTabs();
  const selectedBasket = useSelectedPlayersBasket();
  const [bulkStudioOpen, setBulkStudioOpen] = useState(false);
  const [bulkStudioOverrideTargets, setBulkStudioOverrideTargets] = useState<
    BulkEditTargetPlayer[] | null
  >(null);
  const [templateModalOpen, setTemplateModalOpen] = useState(false);
  const [templateInitial, setTemplateInitial] = useState<PlayerTemplate | null>(
    null
  );

  // Keep EntityTabBar synced whenever an entity finishes loading into the editor
  useEffect(() => {
    if (!entity || !entity.refKey) return;
    entityTabs.openTab({
      refKey: entity.refKey,
      uid: entity.uid,
      name: entity.name,
      kind: entity.kind,
      isFemale: entity.isFemale,
      ca: entity.ca,
      pa: entity.pa,
    });
  }, [
    entity?.refKey,
    entity?.uid,
    entity?.name,
    entity?.kind,
    entity?.isFemale,
    entity?.ca,
    entity?.pa,
    entityTabs.openTab,
  ]);

  const dirtyEntityTabRefKeys = useMemo(() => {
    const s = new Set<string>();
    if (entity?.refKey && Object.keys(drafts).length > 0) {
      s.add(entity.refKey);
    }
    return s;
  }, [entity?.refKey, drafts]);

  const effectiveBulkTargets = useMemo<BulkEditTargetPlayer[]>(() => {
    if (bulkStudioOverrideTargets && bulkStudioOverrideTargets.length > 0) {
      return bulkStudioOverrideTargets;
    }
    return selectedBasket.items.map((p) => ({
      refKey: p.refKey,
      uid: p.uid,
      name: p.name,
      position: p.position,
      ca: p.ca,
      pa: p.pa,
      isFemale: p.isFemale,
    }));
  }, [bulkStudioOverrideTargets, selectedBasket.items]);

  // Persistent Stores (Presets, Vault, Action Log, Freezes)
  const [presets, setPresets] = useState<PresetItem[]>([]);
  const [vault, setVault] = useState<VaultRecord[]>([]);
  const [actionLog, setActionLog] = useState<ActionLogEntry[]>([]);
  const [freezes, setFreezes] = useState<FreezeRule[]>([]);

  // Async Progress States
  const [restoringIds, setRestoringIds] = useState<Set<string>>(
    () => new Set()
  );
  const [restoreProgress, setRestoreProgress] = useState<{
    active: boolean;
    current: number;
    total: number;
    label: string;
  } | null>(null);
  const [enforcingFreezes, setEnforcingFreezes] = useState(false);
  const [enforceProgress, setEnforceProgress] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);
  const [massBusy, setMassBusy] = useState(false);
  const [massProgress, setMassProgress] = useState<{
    active: boolean;
    current: number;
    total: number;
    label: string;
  } | null>(null);

  // Interactive Dismissible Toasts (managed by useToastQueue hook)
  const { toasts, pushToast, dismissToast } = useToastQueue();

  // Hydration barrier (prevents early writes from clobbering persisted stores)
  const hydrationResolveRef = useRef<(() => void) | null>(null);
  const hydrationPromiseRef = useRef<Promise<void>>(Promise.resolve());
  if (!hydrationResolveRef.current) {
    hydrationPromiseRef.current = new Promise<void>((resolve) => {
      hydrationResolveRef.current = resolve;
    });
  }

  // Exclusive Bridge Job Queue & Session Consistency Refs
  const bridgeJobChainRef = useRef<Promise<void>>(Promise.resolve());
  const editorScopeDirtyRef = useRef(false);
  const activeBridgeEntityUidRef = useRef<number | null>(null);
  const activeBridgeEntityKeyRef = useRef<string | null>(null);
  const otherEntitiesLoadedSinceEditorRef = useRef(0);

  // Guards & Live Refs (zero stale closures, zero race conditions)
  const entityRequestSeq = useRef(0);
  // 8-slot LRU client entity cache (matches Bridge's MaxActiveSessions = 8 for 0ms revisits)
  const entityLruCacheRef = useRef<Map<string, EntityResponse>>(new Map());
  const entityLruScopeRef = useRef<string>("");
  const squadRequestSeqRef = useRef(0);
  const firstTeamRequestSeqRef = useRef(0);
  const teamsRequestSeqRef = useRef(0);
  const staffRequestSeqRef = useRef(0);
  const clubAuditReqSeqRef = useRef(0);
  const clubAuditCountRef = useRef(0);
  const refreshingClubAuditRef = useRef(false);
  const oppositionReqSeqRef = useRef(0);
  const lastPresetImportToastRef = useRef<{
    id: string;
    savedCount: number;
    failedCount: number;
    ts: number;
  } | null>(null);
  // Instant Mode refs keyed by stableKey so session_evicted ID remaps stay 100% anchored
  const instantTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>(
    {}
  );
  const instantWriteSeqRef = useRef<Record<string, number>>({});
  const instantBaseFieldRef = useRef<Record<string, FieldItem>>({});
  const instantInFlightRef = useRef<Record<string, boolean>>({});
  const lastUndoMetaRef = useRef<{ fieldId: string; ts: number } | null>(null);
  const applyingRef = useRef(false);
  const loadingEntityRef = useRef(false);
  const enforcingRef = useRef(false);
  const massEditingRef = useRef(false);
  const restoringRef = useRef(false);
  const squadLenRef = useRef(0);
  const refreshingSquadRef = useRef(false);
  const refreshingTeamsRef = useRef(false);
  const refreshingStaffRef = useRef(false);
  const syncInFlightRef = useRef<Promise<StatusResponse | null> | null>(null);
  const nationsLoadedSaveRef = useRef<number | null>(null);
  const lastSaveGuidRef = useRef<number | undefined>(undefined);
  const wasReadyRef = useRef(false);
  const pendingNavConfirmRef = useRef<{
    targetKey: string;
    expiresAt: number;
  } | null>(null);

  const entityRef = useRef<EntityResponse | null>(null);
  const entityParamsRef = useRef<{
    target?: string;
    refKey?: string;
    keepTeam?: boolean;
  }>({});
  const statusRef = useRef<StatusResponse | null>(null);
  const squadRef = useRef<SquadPlayer[]>([]);
  const firstTeamSquadRef = useRef<SquadPlayer[]>([]);
  const staffRef = useRef<StaffMember[]>([]);
  const activeTeamScopeRef = useRef<TeamScopeState>({
    scope: "first",
    teamIndex: 0,
  });
  const vaultRef = useRef<VaultRecord[]>([]);
  const actionLogRef = useRef<ActionLogEntry[]>([]);
  const freezesRef = useRef<FreezeRule[]>([]);
  const draftsRef = useRef<Record<string, string>>({});
  const draftUndoStackRef = useRef<Array<Record<string, string>>>([]);
  const tabRef = useRef<NavTab>("dashboard");
  const instantModeRef = useRef<boolean>(false);
  const spotlightOpenRef = useRef<boolean>(false);
  const changeConfirmRef = useRef<ChangeConfirmRequest | null>(null);
  const pendingInstantConfirmRef = useRef<
    Map<
      string,
      {
        baseField: FieldItem;
        outgoingValue: string;
        reqSeq: number;
        writeSeq: number;
      }
    >
  >(new Map());
  const instantConfirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const hudModeRef = useRef<boolean>(false);
  const alwaysOnTopRef = useRef<boolean>(false);
  const devSnapshotsRef = useRef<DevSnapshot[]>([]);
  const devSnapSaveChainRef = useRef<Promise<void>>(Promise.resolve());

  entityRef.current = entity;
  entityParamsRef.current = entityParams;
  statusRef.current = status;
  squadRef.current = squad;
  firstTeamSquadRef.current = firstTeamSquad;
  staffRef.current = staff;
  activeTeamScopeRef.current = activeTeamScope;
  vaultRef.current = vault;
  actionLogRef.current = actionLog;
  freezesRef.current = freezes;
  draftsRef.current = drafts;
  draftUndoStackRef.current = draftUndoStack;
  tabRef.current = tab;
  instantModeRef.current = instantMode;
  loadingEntityRef.current = loadingEntity;
  squadLenRef.current = squad.length;
  spotlightOpenRef.current = spotlightOpen;
  changeConfirmRef.current = changeConfirm;
  hudModeRef.current = hudMode;
  alwaysOnTopRef.current = alwaysOnTop;

  const isMac = platform.includes("mac") || platform.includes("darwin");

  const {
    fetchCached: fetchAnalyticsCached,
    invalidate: invalidateAnalyticsCache,
  } = useAnalyticsCache(statusRef);

  const bumpCompareCache = useCallback(() => {
    entityLruCacheRef.current.clear();
    setCompareCacheVersion((v) => v + 1);
  }, []);

  const getActiveSaveGuid = useCallback((): number => {
    return (
      computePersistentCareerId(statusRef.current) ||
      statusRef.current?.saveGuid ||
      lastSaveGuidRef.current ||
      0
    );
  }, []);

  const getActiveCurrencySymbol = useCallback((): string => {
    return (
      statusRef.current?.currencySymbol ||
      extractCurrencySymbol(statusRef.current?.club?.remainingWageText)
    );
  }, []);

  const runExclusiveBridgeJob = useCallback(
    <T,>(job: () => Promise<T>): Promise<T> => {
      const prev = bridgeJobChainRef.current;
      let release!: () => void;
      const next = new Promise<void>((resolve) => {
        release = resolve;
      });
      bridgeJobChainRef.current = prev.then(() => next);
      return prev.then(async () => {
        try {
          return await job();
        } finally {
          release();
        }
      });
    },
    []
  );

  const resolveEntityLoadParams = useCallback(
    (
      kind: EntityKind,
      uid: number,
      refKey?: string
    ): { target?: string; refKey?: string } | null => {
      const effectiveUid = uid > 0 ? uid : inferUidFromRefKey(refKey);
      if (
        kind === "club" &&
        statusRef.current?.club?.uid &&
        effectiveUid === statusRef.current.club.uid
      ) {
        return { target: "club" };
      }
      if (
        kind === "person" &&
        statusRef.current?.manager?.uid &&
        effectiveUid === statusRef.current.manager.uid
      ) {
        return { target: "manager" };
      }

      const trimmedRef = refKey?.trim() ?? "";

      // Fix [H6]: Cold-start Vault/Freeze fallback when legacy v1/_idx_ refKey lacks `_db_`
      if (kind === "person" && effectiveUid > 0 && (!trimmedRef || !/_db_\d+/i.test(trimmedRef))) {
        const fromSquad =
          squadRef.current.find((p) => p.uid === effectiveUid) ??
          firstTeamSquadRef.current.find((p) => p.uid === effectiveUid);
        if (fromSquad?.refKey) {
          return { refKey: fromSquad.refKey };
        }
        const fromStaff = staffRef.current.find((s) => s.uid === effectiveUid);
        if (fromStaff?.refKey) {
          return { refKey: fromStaff.refKey };
        }
      }

      if (trimmedRef) {
        return { refKey: trimmedRef };
      }
      return null;
    },
    []
  );

  const markBackgroundBridgeEntityLoad = useCallback(
    (loaded: Pick<EntityResponse, "kind" | "uid">) => {
      const loadedKey = `${loaded.kind}::${loaded.uid}`;
      activeBridgeEntityUidRef.current = loaded.uid;
      activeBridgeEntityKeyRef.current = loadedKey;

      const openEnt = entityRef.current;
      if (!openEnt) return;
      if (openEnt.uid !== loaded.uid || openEnt.kind !== loaded.kind) {
        otherEntitiesLoadedSinceEditorRef.current += 1;
      }
      // Fix [C3]: ALWAYS mark editor scope dirty on any background Bridge entity load,
      // even for the same uid/kind, because Bridge issues fresh monotonic field IDs.
      editorScopeDirtyRef.current = true;
    },
    []
  );

  // Fix [C2]: Centralized two-click 4.5s guard protecting unsaved drafts across ALL entry points
  const confirmDiscardPendingDrafts = useCallback(
    (actionKey: string): boolean => {
      const pendingDraftCount = Object.keys(draftsRef.current).length;
      if (pendingDraftCount === 0) {
        pendingNavConfirmRef.current = null;
        return true;
      }
      const now = Date.now();
      const pending = pendingNavConfirmRef.current;
      if (
        pending &&
        pending.targetKey === actionKey &&
        now <= pending.expiresAt
      ) {
        pendingNavConfirmRef.current = null;
        return true;
      }
      pendingNavConfirmRef.current = {
        targetKey: actionKey,
        expiresAt: now + 4500,
      };
      pushToast(
        `Còn ${pendingDraftCount} thay đổi nháp chưa áp dụng`,
        "Hãy bấm Áp dụng (Ctrl+S) / Hủy trước, hoặc bấm lại lần nữa trong 4.5 giây để bỏ nháp và tiếp tục.",
        "warning"
      );
      return false;
    },
    [pushToast]
  );

  // Fix [C5]: ONLY cancel pending debounce timers & roll back fields where !instantInFlightRef.current[sk]
  const clearAllInstantTimers = useCallback((rollback = false) => {
    if (instantConfirmTimerRef.current) {
      clearTimeout(instantConfirmTimerRef.current);
      instantConfirmTimerRef.current = null;
    }
    pendingInstantConfirmRef.current.clear();

    const cancelledKeys: string[] = [];
    for (const [sk, timer] of Object.entries(instantTimers.current)) {
      clearTimeout(timer);
      delete instantTimers.current[sk];
      if (!instantInFlightRef.current[sk]) {
        cancelledKeys.push(sk);
      }
    }

    const rollbackEntries: Array<[string, FieldItem]> = [];
    for (const [sk, orig] of Object.entries(instantBaseFieldRef.current)) {
      if (!instantInFlightRef.current[sk]) {
        rollbackEntries.push([sk, orig]);
        delete instantBaseFieldRef.current[sk];
        instantWriteSeqRef.current[sk] =
          (instantWriteSeqRef.current[sk] ?? 0) + 1;
      }
    }
    for (const sk of cancelledKeys) {
      if (!instantInFlightRef.current[sk]) {
        instantWriteSeqRef.current[sk] =
          (instantWriteSeqRef.current[sk] ?? 0) + 1;
      }
    }

    if (rollback) {
      setChangeConfirm((prev) =>
        prev?.modeBadge === "Ghi tức thì" ? null : prev
      );
    }

    if (rollback && rollbackEntries.length > 0 && entityRef.current) {
      const baseMap = new Map(rollbackEntries);
      setEntity((prev) => {
        if (!prev) return prev;
        let changed = false;
        const nextFields = prev.fields.map((f) => {
          const orig = baseMap.get(f.stableKey);
          if (!orig) return f;
          changed = true;
          return {
            ...f,
            value: orig.value,
            displayValue: orig.displayValue,
          };
        });
        if (!changed) return prev;
        const synced = syncEntitySummary(prev, nextFields);
        entityRef.current = synced;
        return synced;
      });
    }
  }, []);

  // Cleanup instant timers on unmount (toast timers cleaned up inside useToastQueue)
  useEffect(() => {
    return () => {
      clearAllInstantTimers(false);
    };
  }, [clearAllInstantTimers]);

  // Platform & Window Maximize Listeners (Debounced + Sequence-Guarded)
  useEffect(() => {
    let active = true;
    let unlistenResize: (() => void) | null = null;
    let resizeTimer: ReturnType<typeof setTimeout> | null = null;
    let maxCheckSeq = 0;

    const checkMaximized = () => {
      const seq = ++maxCheckSeq;
      desktopApi
        .isMaximized()
        .then((m) => {
          if (active && maxCheckSeq === seq) setIsMaximized(m);
        })
        .catch(() => {});
    };

    desktopApi
      .getPlatform()
      .then((p) => {
        if (active && p) setPlatform(p.toLowerCase());
      })
      .catch(() => {});

    checkMaximized();

    desktopApi
      .onResized(() => {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          resizeTimer = null;
          checkMaximized();
        }, 80);
      })
      .then((unlisten) => {
        if (active) unlistenResize = unlisten;
        else unlisten();
      })
      .catch(() => {});

    return () => {
      active = false;
      if (resizeTimer) clearTimeout(resizeTimer);
      if (unlistenResize) unlistenResize();
    };
  }, []);

  // Hydrate persisted Settings, Presets, Vault, ActionLog, Freezes & Dev Snapshots on mount
  useEffect(() => {
    let active = true;
    Promise.all([
      desktopApi.loadSettings().catch(() => ({ ...DEFAULT_SETTINGS })),
      desktopApi.loadPresets().catch(() => []),
      desktopApi.loadVault().catch(() => []),
      desktopApi.loadActionLog().catch(() => []),
      desktopApi.loadFreezes().catch(() => []),
      desktopApi.loadDevSnapshots().catch(() => []),
    ])
      .then(
        ([
          savedSettings,
          savedPresets,
          savedVault,
          savedLog,
          savedFreezes,
          savedDevSnapshots,
        ]) => {
          if (!active) return;
          setDark(savedSettings.dark);
          setAccent(savedSettings.accent);
          instantModeRef.current = savedSettings.instantMode;
          setInstantMode(savedSettings.instantMode);
          setFreezeAutoEnabled(savedSettings.freezeAutoEnabled);
          setFreezeIntervalSec(savedSettings.freezeIntervalSec);
          const savedReadOnly = Boolean(savedSettings.readOnlyMode);
          const savedRamWritesDisabled = Boolean(
            savedSettings.ramWritesDisabled
          );
          readOnlyModeRef.current = savedReadOnly;
          ramWritesDisabledRef.current = savedRamWritesDisabled;
          setReadOnlyMode(savedReadOnly);
          setRamWritesDisabled(savedRamWritesDisabled);
          setClientReadOnlyMode(savedReadOnly);
          settingsLoadedRef.current = true;

          const sortedVault = [...savedVault].sort((a, b) =>
            (b.lastEditedAt || "").localeCompare(a.lastEditedAt || "")
          );
          vaultRef.current = sortedVault;
          actionLogRef.current = savedLog;
          freezesRef.current = savedFreezes;
          devSnapshotsRef.current = savedDevSnapshots;

          setPresets(savedPresets);
          setVault(sortedVault);
          setActionLog(savedLog);
          setFreezes(savedFreezes);
          setDevSnapshots(savedDevSnapshots);

          hydrationResolveRef.current?.();
        }
      )
      .catch(() => {
        if (active) {
          settingsLoadedRef.current = true;
          hydrationResolveRef.current?.();
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // Sync Dark class + Native Window Theme
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    desktopApi.setWindowTheme(dark).catch(() => {});
  }, [dark]);

  // Persist Settings whenever user updates them (post-hydration)
  useEffect(() => {
    if (!settingsLoadedRef.current) return;
    desktopApi
      .saveSettings({
        dark,
        accent,
        instantMode,
        freezeAutoEnabled,
        freezeIntervalSec,
        readOnlyMode,
        ramWritesDisabled,
      })
      .catch(() => {});
  }, [
    dark,
    accent,
    instantMode,
    freezeAutoEnabled,
    freezeIntervalSec,
    readOnlyMode,
    ramWritesDisabled,
  ]);

  // Close Theme Popover on Outside Click or Escape
  useEffect(() => {
    if (!themeMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        themeMenuRef.current &&
        !themeMenuRef.current.contains(e.target as Node)
      ) {
        setThemeMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setThemeMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [themeMenuOpen]);

  // Bridge Status & Squad Refresh
  const refreshStatus = useCallback(async (): Promise<StatusResponse | null> => {
    try {
      const s = await bridgeApi.getStatus();
      statusRef.current = s;
      setStatus(s);
      if (s.saveGuid && s.saveGuid > 0) {
        if (
          lastSaveGuidRef.current === undefined ||
          lastSaveGuidRef.current === 0
        ) {
          lastSaveGuidRef.current = s.saveGuid;
          setLastSaveGuid(s.saveGuid);
        }
      }
      return s;
    } catch {
      const disconnected: StatusResponse = { connected: false, ready: false };
      statusRef.current = disconnected;
      setStatus(disconnected);
      return null;
    }
  }, []);

  const handleToggleReadOnly = useCallback(
    async (next: boolean) => {
      readOnlyModeRef.current = next;
      setReadOnlyMode(next);
      setClientReadOnlyMode(next);
      if (statusRef.current?.connected) {
        await bridgeApi.setSafetySettings({ readOnlyMode: next }).catch(() => null);
        void refreshStatus();
      }
      pushToast(
        next ? "Đã bật Chế độ Chỉ Đọc" : "Đã tắt Chế độ Chỉ Đọc",
        next
          ? "Toàn bộ lệnh ghi, sửa hàng loạt và 1-Click Cheats đều đã bị khóa an toàn."
          : "Các thao tác chỉnh sửa đã được mở lại.",
        next ? "warning" : "info"
      );
    },
    [pushToast, refreshStatus]
  );

  const handleToggleRamWritesDisabled = useCallback(
    async (next: boolean) => {
      ramWritesDisabledRef.current = next;
      setRamWritesDisabled(next);
      if (statusRef.current?.connected) {
        await bridgeApi
          .setSafetySettings({ ramWritesDisabled: next })
          .catch(() => null);
        void refreshStatus();
      }
      pushToast(
        next ? "Đã tắt ghi RAM trực tiếp" : "Đã bật lại ghi RAM trực tiếp",
        next
          ? "Mọi lệnh ghi sẽ đi qua Native Bridge an toàn; quét 119k chỉ đọc vẫn giữ tốc độ ~10 ms."
          : "Các thao tác ghi nhiều trường sẽ sử dụng lại Hybrid RAM Engine tốc độ cao.",
        next ? "info" : "success"
      );
    },
    [pushToast, refreshStatus]
  );

  const loadNationsInBackground = useCallback(async (saveGuid: number) => {
    if (nationsLoadedSaveRef.current === saveGuid && saveGuid > 0) return;
    try {
      const res = await bridgeApi.getNations();
      if (res.ok && Array.isArray(res.nations) && res.nations.length > 0) {
        setLiveNationMap(res.nations);
        nationsLoadedSaveRef.current = res.saveGuid || saveGuid;
        setNationsVersion((v) => v + 1);
      }
    } catch {
      // Silently ignored on Bridge v1/v2
    }
  }, []);

  const refreshTeams = useCallback(async (force = false) => {
    if (refreshingTeamsRef.current && !force) return;
    const reqSeq = ++teamsRequestSeqRef.current;
    refreshingTeamsRef.current = true;
    try {
      const res = await bridgeApi.getTeams();
      if (teamsRequestSeqRef.current !== reqSeq) return;
      if (res.ok) {
        setTeams(res.teams);
        setLoanedOutCount(res.loanedOutCount ?? 0);
        setYouthCandidatesCount(res.youthCandidatesCount ?? 0);
      }
    } catch {
      // Silently fallback on Bridge v1/v2
    } finally {
      if (teamsRequestSeqRef.current === reqSeq) {
        refreshingTeamsRef.current = false;
      }
    }
  }, []);

  const refreshStaff = useCallback(async (force = false) => {
    if (refreshingStaffRef.current && !force) return;
    const reqSeq = ++staffRequestSeqRef.current;
    refreshingStaffRef.current = true;
    setStaffLoading(true);
    try {
      const res = await bridgeApi.getStaff();
      if (staffRequestSeqRef.current !== reqSeq) return;
      if (res.ok) {
        staffRef.current = res.staff;
        setStaff(res.staff);
      }
    } catch {
      // Silently fallback on Bridge v1/v2
    } finally {
      if (staffRequestSeqRef.current === reqSeq) {
        refreshingStaffRef.current = false;
        setStaffLoading(false);
      }
    }
  }, []);

  const refreshFirstTeamSquadBackground = useCallback(async () => {
    if (!statusRef.current?.ready) return;
    const reqSeq = ++firstTeamRequestSeqRef.current;
    try {
      const list = await bridgeApi.getSquad();
      if (firstTeamRequestSeqRef.current !== reqSeq) return;
      if (
        list.length === 0 &&
        (statusRef.current?.squadCount ?? 0) > 0 &&
        firstTeamSquadRef.current.length > 0
      ) {
        return;
      }
      firstTeamSquadRef.current = list;
      setFirstTeamSquad(list);
    } catch {
      // Silently ignore background First Team refresh error
    }
  }, []);

  const refreshSquad = useCallback(
    async (
      overrideScope?: TeamScopeState,
      options?: { notifyError?: boolean }
    ) => {
      const scopeState = overrideScope ?? activeTeamScopeRef.current;
      if (scopeState.scope === "staff") {
        // Keep First Team squad warm in the background for Dashboard & Sidebar badge without touching `squad`
        if (firstTeamSquadRef.current.length === 0) {
          void refreshFirstTeamSquadBackground();
        }
        return;
      }

      if (refreshingSquadRef.current && !overrideScope) return;
      const reqSeq = ++squadRequestSeqRef.current;
      refreshingSquadRef.current = true;
      setLoadingSquad(true);
      try {
        const isDefaultFirstTeam =
          scopeState.scope === "first" &&
          (!scopeState.teamIndex || scopeState.teamIndex === 0);
        if (isDefaultFirstTeam) {
          firstTeamRequestSeqRef.current += 1;
        }
        const list = await bridgeApi.getSquad(
          isDefaultFirstTeam
            ? undefined
            : {
                scope: scopeState.scope,
                teamIndex: scopeState.teamIndex,
              }
        );
        if (squadRequestSeqRef.current !== reqSeq) return;
        const isTransientEmptyFirstTeam =
          isDefaultFirstTeam &&
          list.length === 0 &&
          (statusRef.current?.squadCount ?? 0) > 0 &&
          firstTeamSquadRef.current.length > 0;
        if (!isTransientEmptyFirstTeam) {
          squadRef.current = list;
          setSquad(list);
          if (isDefaultFirstTeam) {
            firstTeamSquadRef.current = list;
            setFirstTeamSquad(list);
          }
        }
      } catch (e) {
        if (squadRequestSeqRef.current !== reqSeq) return;
        if (options?.notifyError) {
          const rawMsg = e instanceof Error ? e.message : String(e);
          pushToast(
            "Không tải được danh sách đội hình",
            /404|not found|unknown/i.test(rawMsg)
              ? "Chế độ lọc đội hình này cần FM27StudioBridge.dll v3.0.0+."
              : rawMsg || "Kiểm tra kết nối FM27 Bridge và thử lại.",
            "error"
          );
        }
      } finally {
        if (squadRequestSeqRef.current === reqSeq) {
          refreshingSquadRef.current = false;
          setLoadingSquad(false);
        }
      }
    },
    [pushToast, refreshFirstTeamSquadBackground]
  );

  const refreshActiveSquadOrStaff = useCallback(async () => {
    void refreshTeams();
    if (activeTeamScopeRef.current.scope === "staff") {
      await refreshStaff();
    } else {
      await refreshSquad();
    }
  }, [refreshSquad, refreshStaff, refreshTeams]);

  const handleChangeTeamScope = useCallback(
    async (next: TeamScopeState) => {
      activeTeamScopeRef.current = next;
      setActiveTeamScope(next);
      if (next.scope === "staff") {
        // Fix [H5]: Cancel/ignore any in-flight squad fetch when switching to Staff
        squadRequestSeqRef.current += 1;
        refreshingSquadRef.current = false;
        setLoadingSquad(false);
        await refreshStaff(true);
      } else {
        // Fix [H5]: Clear stale squad immediately before fetching the new scope
        squadRef.current = [];
        setSquad([]);
        await refreshSquad(next, { notifyError: true });
      }
    },
    [refreshSquad, refreshStaff]
  );

  const refreshClubAudit = useCallback(
    async (force = false) => {
      if (!statusRef.current?.ready) return;
      if (refreshingClubAuditRef.current && !force) return;
      const reqSeq = ++clubAuditReqSeqRef.current;
      const startSaveGuid = getActiveSaveGuid();
      refreshingClubAuditRef.current = true;
      setClubAuditLoading(true);
      try {
        let res = await bridgeApi.getClubAudit();
        if (clubAuditReqSeqRef.current !== reqSeq) return;
        if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) return;

        const expectedSquadCount = Math.max(
          statusRef.current?.squadCount ?? 0,
          firstTeamSquadRef.current.length,
          squadRef.current.length
        );

        // Guard against transient FM27 teamRef.Players cold-miss returning ok:true, players:[]
        if (
          res.ok &&
          !res.error &&
          res.players.length === 0 &&
          expectedSquadCount > 0
        ) {
          await new Promise((resolve) => setTimeout(resolve, 450));
          if (clubAuditReqSeqRef.current !== reqSeq) return;
          if (!statusRef.current?.ready) return;
          if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) return;
          const retry = await bridgeApi.getClubAudit();
          if (clubAuditReqSeqRef.current !== reqSeq) return;
          if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) return;
          if (retry.ok && !retry.error && retry.players.length > 0) {
            res = retry;
          }
        }

        if (res.ok && !res.error) {
          const latestExpectedSquad = Math.max(
            statusRef.current?.squadCount ?? 0,
            firstTeamSquadRef.current.length,
            squadRef.current.length
          );
          if (res.players.length > 0) {
            clubAuditCountRef.current = res.players.length;
            setClubAudit(res);
          } else if (latestExpectedSquad === 0) {
            // Never overwrite a previously valid non-empty audit during a transient race
            setClubAudit((prev) => {
              if (prev && prev.players.length > 0) return prev;
              clubAuditCountRef.current = 0;
              return res;
            });
          }
        }
      } catch {
        // Gracefully fallback to squad data on older Bridge versions (< v5.0)
      } finally {
        if (clubAuditReqSeqRef.current === reqSeq) {
          refreshingClubAuditRef.current = false;
          setClubAuditLoading(false);
        }
      }
    },
    [getActiveSaveGuid]
  );

  // Polling + Save-Change Detection + Reconnect Detection (shared with manual Refresh button!)
  // Fix [M10]: In-flight mutex prevents 5s polling from stacking concurrent /api/status requests
  const syncConnectionState = useCallback(
    async (isInitial = false): Promise<StatusResponse | null> => {
      if (syncInFlightRef.current) {
        return syncInFlightRef.current;
      }

      const task = (async (): Promise<StatusResponse | null> => {
        const s = await refreshStatus();

        if (!s?.ready) {
          wasReadyRef.current = false;
          clubAuditReqSeqRef.current += 1;
          clubAuditCountRef.current = 0;
          refreshingClubAuditRef.current = false;
          setClubAudit(null);
          setClubAuditLoading(false);
          return s;
        }

        const transitionedToReady = !wasReadyRef.current;
        wasReadyRef.current = true;

        const nextGuid = s.saveGuid;
        const prevGuid = lastSaveGuidRef.current;

        if (
          nextGuid !== undefined &&
          nextGuid > 0 &&
          prevGuid !== undefined &&
          prevGuid > 0 &&
          nextGuid !== prevGuid
        ) {
          lastSaveGuidRef.current = nextGuid;
          setLastSaveGuid(nextGuid);

          // Clean slate when switching to a different FM27 save
          entityRequestSeq.current += 1;
          entityLruCacheRef.current.clear();
          entityLruScopeRef.current = "";
          setSyncingEntityDetails(false);
          squadRequestSeqRef.current += 1;
          firstTeamRequestSeqRef.current += 1;
          teamsRequestSeqRef.current += 1;
          staffRequestSeqRef.current += 1;
          clubAuditReqSeqRef.current += 1;
          clubAuditCountRef.current = 0;
          oppositionReqSeqRef.current += 1;
          refreshingSquadRef.current = false;
          refreshingTeamsRef.current = false;
          refreshingStaffRef.current = false;
          refreshingClubAuditRef.current = false;
          setLoadingSquad(false);
          setStaffLoading(false);
          setClubAudit(null);
          setClubAuditLoading(false);
          setOppositionData(null);
          setOppositionLoading(false);
          setOppositionError(null);
          setRecentOpponents([]);
          setStaffInitialMode("list");
          clearAllInstantTimers(false);
          lastUndoMetaRef.current = null;
          setLoadingEntity(false);
          entityRef.current = null;
          setEntity(null);
          entityParamsRef.current = {};
          setEntityParams({});
          setEditorInitialSubTab(undefined);
          draftsRef.current = {};
          setDrafts({});
          draftUndoStackRef.current = [];
          setDraftUndoStack([]);
          setScanItems([]);
          setDbLastSearchedQuery("");
          setDbLastScannedEnd(null);
          setCompareInitialPlayers([]);
          setTeams([]);
          setLoanedOutCount(0);
          setYouthCandidatesCount(0);
          staffRef.current = [];
          setStaff([]);
          squadRef.current = [];
          setSquad([]);
          firstTeamSquadRef.current = [];
          setFirstTeamSquad([]);
          const resetScope: TeamScopeState = { scope: "first", teamIndex: 0 };
          activeTeamScopeRef.current = resetScope;
          setActiveTeamScope(resetScope);
          nationsLoadedSaveRef.current = null;
          setLiveNationMap([]);
          pendingNavConfirmRef.current = null;
          editorScopeDirtyRef.current = false;
          otherEntitiesLoadedSinceEditorRef.current = 0;
          activeBridgeEntityUidRef.current = null;
          activeBridgeEntityKeyRef.current = null;
          invalidateAnalyticsCache();
          bumpCompareCache();

          pushToast(
            "Phát hiện Save FM27 mới",
            s.club?.name
              ? `Đang đồng bộ đội hình ${s.club.name}...`
              : "Đang làm mới dữ liệu đội hình...",
            "info"
          );
          void loadNationsInBackground(nextGuid);
          void refreshTeams(true);
          void refreshStaff(true);
          void refreshSquad(resetScope);
          void refreshClubAudit(true);
          return s;
        }

        if (nextGuid !== undefined && nextGuid > 0) {
          lastSaveGuidRef.current = nextGuid;
          setLastSaveGuid(nextGuid);
        }

        if (isInitial || transitionedToReady) {
          if (transitionedToReady && !isInitial && entityRef.current) {
            editorScopeDirtyRef.current = true;
          }
          void loadNationsInBackground(nextGuid || 0);
          void refreshTeams();
          void refreshStaff();
          void refreshSquad();
          void refreshClubAudit();
        } else {
          // Fix [M1]: Only auto-retry empty squad when on First Team (avoid spamming empty loaned/youth scopes)
          if (
            squadLenRef.current === 0 &&
            activeTeamScopeRef.current.scope === "first" &&
            (activeTeamScopeRef.current.teamIndex ?? 0) === 0
          ) {
            void refreshSquad();
          }
          if (
            clubAuditCountRef.current === 0 &&
            (s.squadCount ?? 0) > 0 &&
            !refreshingClubAuditRef.current
          ) {
            void refreshClubAudit();
          }
          if (nationsLoadedSaveRef.current === null) {
            void loadNationsInBackground(nextGuid || 0);
          }
        }
        return s;
      })();

      syncInFlightRef.current = task;
      try {
        return await task;
      } finally {
        if (syncInFlightRef.current === task) {
          syncInFlightRef.current = null;
        }
      }
    },
    [
      bumpCompareCache,
      clearAllInstantTimers,
      invalidateAnalyticsCache,
      loadNationsInBackground,
      pushToast,
      refreshClubAudit,
      refreshSquad,
      refreshStaff,
      refreshStatus,
      refreshTeams,
    ]
  );

  useEffect(() => {
    syncConnectionState(true);
    const timer = setInterval(() => {
      syncConnectionState(false);
    }, 5000);

    return () => {
      clearInterval(timer);
    };
  }, [syncConnectionState]);

  // =========================================================================
  // Open Editor Session Sync & Transparent Refresh
  // =========================================================================

  const pruneFieldIdsFromUndoStack = useCallback(
    (fieldIds: Iterable<string>) => {
      const removeSet = new Set(fieldIds);
      if (removeSet.size === 0 || draftUndoStackRef.current.length === 0) {
        return;
      }
      const pruned: Array<Record<string, string>> = [];
      for (const snap of draftUndoStackRef.current) {
        const nextSnap: Record<string, string> = {};
        for (const [k, v] of Object.entries(snap)) {
          if (!removeSet.has(k)) nextSnap[k] = v;
        }
        if (
          pruned.length === 0 ||
          !areDraftRecordsEqual(pruned[pruned.length - 1], nextSnap)
        ) {
          pruned.push(nextSnap);
        }
      }
      while (
        pruned.length > 0 &&
        areDraftRecordsEqual(pruned[pruned.length - 1], draftsRef.current)
      ) {
        pruned.pop();
      }
      draftUndoStackRef.current = pruned;
      setDraftUndoStack(pruned);
    },
    []
  );

  // Fix [H3]: Strip entries from undo stack that already match live entity values
  const sanitizeUndoStackAgainstEntity = useCallback(
    (fields: FieldItem[], activeDrafts: Record<string, string>) => {
      if (draftUndoStackRef.current.length === 0) return;
      const fieldById = new Map(fields.map((f) => [f.id, f]));
      const sanitized: Array<Record<string, string>> = [];
      for (const snap of draftUndoStackRef.current) {
        const nextSnap: Record<string, string> = {};
        for (const [k, v] of Object.entries(snap)) {
          const f = fieldById.get(k);
          if (!f || f.isReadOnly) continue;
          if (
            normalizeComparableValue(f, v) ===
            normalizeComparableValue(f, f.value)
          ) {
            continue;
          }
          nextSnap[k] = v;
        }
        if (
          sanitized.length === 0 ||
          !areDraftRecordsEqual(sanitized[sanitized.length - 1], nextSnap)
        ) {
          sanitized.push(nextSnap);
        }
      }
      while (
        sanitized.length > 0 &&
        areDraftRecordsEqual(sanitized[sanitized.length - 1], activeDrafts)
      ) {
        sanitized.pop();
      }
      draftUndoStackRef.current = sanitized;
      setDraftUndoStack(sanitized);
    },
    []
  );

  const adoptFreshOpenEntity = useCallback(
    (freshEntity: EntityResponse, clearStableKeys?: Set<string>) => {
      const prevOpen = entityRef.current;
      if (
        !prevOpen ||
        prevOpen.uid !== freshEntity.uid ||
        prevOpen.kind !== freshEntity.kind
      ) {
        return;
      }

      const newIdByStable = new Map<string, string>();
      const newFieldByStable = new Map<string, FieldItem>();
      for (const f of freshEntity.fields) {
        newIdByStable.set(f.stableKey, f.id);
        newFieldByStable.set(f.stableKey, f);
      }

      const oldToNewId = new Map<string, string>();
      const oldStableById = new Map<string, string>();
      const pendingInstantValByStable = new Map<string, string>();
      for (const oldF of prevOpen.fields) {
        oldStableById.set(oldF.id, oldF.stableKey);
        const mapped = newIdByStable.get(oldF.stableKey);
        if (mapped) {
          oldToNewId.set(oldF.id, mapped);
        }
        if (instantTimers.current[oldF.stableKey]) {
          pendingInstantValByStable.set(oldF.stableKey, oldF.value);
        }
      }

      const remapRecord = (
        rec: Record<string, string>
      ): Record<string, string> => {
        const next: Record<string, string> = {};
        for (const [oldId, val] of Object.entries(rec)) {
          const sk = oldStableById.get(oldId);
          if (sk && clearStableKeys?.has(sk)) continue;
          const newId = oldToNewId.get(oldId);
          if (!newId) continue;
          const newField = sk ? newFieldByStable.get(sk) : undefined;
          if (newField && newField.isReadOnly) continue;
          if (
            newField &&
            normalizeComparableValue(newField, val) ===
              normalizeComparableValue(newField, newField.value)
          ) {
            continue;
          }
          next[newId] = val;
        }
        return next;
      };

      const prevDrafts = draftsRef.current;
      if (Object.keys(prevDrafts).length > 0) {
        const remappedDrafts = remapRecord(prevDrafts);
        draftsRef.current = remappedDrafts;
        setDrafts(remappedDrafts);
      }
      if (draftUndoStackRef.current.length > 0) {
        const remappedStack = draftUndoStackRef.current.map(remapRecord);
        const deduped: Array<Record<string, string>> = [];
        for (const snap of remappedStack) {
          if (
            deduped.length === 0 ||
            !areDraftRecordsEqual(deduped[deduped.length - 1], snap)
          ) {
            deduped.push(snap);
          }
        }
        while (
          deduped.length > 0 &&
          areDraftRecordsEqual(deduped[deduped.length - 1], draftsRef.current)
        ) {
          deduped.pop();
        }
        draftUndoStackRef.current = deduped;
        setDraftUndoStack(deduped);
      }

      const mergedFields =
        pendingInstantValByStable.size > 0
          ? freshEntity.fields.map((f) => {
              const pendingVal = pendingInstantValByStable.get(f.stableKey);
              return pendingVal !== undefined ? { ...f, value: pendingVal } : f;
            })
          : freshEntity.fields;

      const synced = syncEntitySummary(freshEntity, mergedFields);
      entityRef.current = synced;
      setEntity(synced);
      activeBridgeEntityUidRef.current = synced.uid;
      activeBridgeEntityKeyRef.current = `${synced.kind}::${synced.uid}`;
      editorScopeDirtyRef.current = false;
      otherEntitiesLoadedSinceEditorRef.current = 0;
    },
    []
  );

  const refreshOpenEntityIfDirty = useCallback(
    async (options?: { force?: boolean; allowPendingInstant?: boolean }) => {
      if (!options?.force && !editorScopeDirtyRef.current) return;
      const openEnt = entityRef.current;
      if (!openEnt || !statusRef.current?.ready) return;
      if (
        !options?.allowPendingInstant &&
        Object.keys(instantTimers.current).length > 0
      ) {
        return;
      }

      const params =
        resolveEntityLoadParams(openEnt.kind, openEnt.uid, openEnt.refKey) ??
        (entityParamsRef.current.target || entityParamsRef.current.refKey
          ? entityParamsRef.current
          : null);
      if (!params) return;

      const startSeq = entityRequestSeq.current;
      try {
        const fresh = await bridgeApi.loadEntity({
          ...params,
          sections: "details",
        });
        if (entityRequestSeq.current !== startSeq) {
          markBackgroundBridgeEntityLoad(fresh);
          return;
        }
        if (
          !entityRef.current ||
          entityRef.current.uid !== openEnt.uid ||
          entityRef.current.kind !== openEnt.kind
        ) {
          return;
        }
        adoptFreshOpenEntity(fresh);
      } catch {
        // Keep dirty flag true so next editor interaction/navigation retries cleanly
        editorScopeDirtyRef.current = true;
      }
    },
    [
      adoptFreshOpenEntity,
      markBackgroundBridgeEntityLoad,
      resolveEntityLoadParams,
    ]
  );

  // =========================================================================
  // Original Values Vault Engine & Frozen-Field Edit Sync ([C4], [H2])
  // =========================================================================

  const recordVaultEdits = useCallback(
    async (
      targetEntity: EntityResponse,
      edits: Array<{
        field: FieldItem;
        updatedField?: FieldItem;
        prevValue: string;
        newValue: string;
      }>,
      batchMeta?: { batchId: string; batchLabel: string }
    ) => {
      if (edits.length === 0) return;

      await hydrationPromiseRef.current;

      const saveGuid = getActiveSaveGuid();
      const currencySym = getActiveCurrencySymbol();
      const category = getEntityCategory(targetEntity);
      const now = new Date().toISOString();

      const nextList = [...vaultRef.current];
      const idxById = new Map<string, number>();
      nextList.forEach((r, idx) => idxById.set(r.id, idx));

      let mutated = false;

      for (const { field, updatedField, prevValue, newValue } of edits) {
        const key = `${saveGuid}::${category}::${targetEntity.uid}::${field.path}::${field.name}`;
        const existingIdx = idxById.get(key);
        const existing =
          existingIdx !== undefined ? nextList[existingIdx] : undefined;

        const normPrev = normalizeComparableValue(field, prevValue);
        const normNew = normalizeComparableValue(field, newValue);

        // Fix [H2]: Do NOT skip prevValue === newValue when an existing active Vault record
        // has a stale currentValue !== newValue (e.g., rapid Instant Mode net-zero bounce!)
        const activeVaultOutOfSync = Boolean(
          existing &&
            !existing.restored &&
            normalizeComparableValue(field, existing.currentValue) !== normNew
        );

        if (normPrev === normNew && !activeVaultOutOfSync) {
          continue;
        }

        mutated = true;
        const displaySource = updatedField ?? field;
        const newDisplay = formatFieldDisplay(
          displaySource,
          newValue,
          currencySym
        );

        if (existing && !existing.restored) {
          // Preserve true original value untouched!
          const backToOriginal =
            normNew === normalizeComparableValue(field, existing.originalValue);
          nextList[existingIdx!] = {
            ...existing,
            entityRefKey: targetEntity.refKey || existing.entityRefKey,
            entityName: targetEntity.name || existing.entityName,
            currentValue: newValue,
            currentDisplay: backToOriginal
              ? existing.originalDisplay
              : newDisplay,
            editCount: existing.editCount + 1,
            lastEditedAt: now,
            restored: backToOriginal,
            ...(batchMeta && !backToOriginal
              ? { batchId: batchMeta.batchId, batchLabel: batchMeta.batchLabel }
              : {}),
          };
        } else {
          const freshRecord: VaultRecord = {
            id: key,
            saveGuid,
            entityCategory: category,
            entityKind: targetEntity.kind,
            entityUid: targetEntity.uid,
            entityRefKey: targetEntity.refKey,
            entityName: targetEntity.name,
            fieldGroup: field.group,
            fieldPath: field.path,
            fieldName: field.name,
            fieldKind: field.kind,
            originalValue: prevValue,
            originalDisplay: formatFieldDisplay(field, prevValue, currencySym),
            currentValue: newValue,
            currentDisplay: newDisplay,
            editCount: 1,
            firstEditedAt: now,
            lastEditedAt: now,
            restored: false,
            ...(batchMeta
              ? { batchId: batchMeta.batchId, batchLabel: batchMeta.batchLabel }
              : {}),
          };
          if (existingIdx !== undefined) {
            nextList[existingIdx] = freshRecord;
          } else {
            idxById.set(key, nextList.length);
            nextList.push(freshRecord);
          }
        }
      }

      if (!mutated) return;

      nextList.sort((a, b) =>
        (b.lastEditedAt || "").localeCompare(a.lastEditedAt || "")
      );
      vaultRef.current = nextList;
      setVault(nextList);
      await desktopApi.saveVault(nextList).catch(() => {});
    },
    [getActiveCurrencySymbol, getActiveSaveGuid]
  );

  // Fix [C4]: Keep enabled FreezeRules synced when user commits edits in EntityEditor
  const syncFreezeRulesForCommittedEdits = useCallback(
    async (
      targetEntity: EntityResponse,
      edits: Array<{
        field: FieldItem;
        updatedField?: FieldItem;
        newValue: string;
      }>
    ) => {
      if (edits.length === 0) return;
      await hydrationPromiseRef.current;

      const currentFreezes = freezesRef.current;
      if (currentFreezes.length === 0) return;

      const activeSaveGuid = getActiveSaveGuid();
      const currencySym = getActiveCurrencySymbol();
      const editByStable = new Map<
        string,
        { field: FieldItem; updatedField?: FieldItem; newValue: string }
      >();
      for (const e of edits) {
        editByStable.set(e.field.stableKey.toLowerCase(), e);
      }

      let changed = false;
      const syncedItems: Array<{ name: string; display: string }> = [];

      const nextFreezes = currentFreezes.map((rule) => {
        if (!rule.enabled) return rule;
        if (activeSaveGuid > 0 ? rule.saveGuid !== activeSaveGuid : rule.saveGuid !== 0) {
          return rule;
        }
        const sameEntity =
          rule.entityKind === targetEntity.kind &&
          ((targetEntity.uid > 0 && rule.entityUid === targetEntity.uid) ||
            (Boolean(targetEntity.refKey) &&
              Boolean(rule.entityRefKey) &&
              rule.entityRefKey === targetEntity.refKey));
        if (!sameEntity) return rule;

        const ruleStable = `${rule.fieldPath}::${rule.fieldName}`.toLowerCase();
        const matchedEdit = editByStable.get(ruleStable);
        if (!matchedEdit) return rule;

        const displayField = matchedEdit.updatedField ?? matchedEdit.field;
        if (
          normalizeComparableValue(displayField, rule.targetValue) ===
          normalizeComparableValue(displayField, matchedEdit.newValue)
        ) {
          return rule;
        }

        const nextDisplay = formatFieldDisplay(
          displayField,
          matchedEdit.newValue,
          currencySym
        );
        changed = true;
        syncedItems.push({ name: displayField.name, display: nextDisplay });
        return {
          ...rule,
          entityRefKey: targetEntity.refKey || rule.entityRefKey,
          entityName: targetEntity.name || rule.entityName,
          targetValue: matchedEdit.newValue,
          displayValue: nextDisplay,
        };
      });

      if (!changed) return;

      freezesRef.current = nextFreezes;
      setFreezes(nextFreezes);
      await desktopApi.saveFreezes(nextFreezes).catch(() => {});

      if (syncedItems.length === 1) {
        pushToast(
          `Đã cập nhật mốc đóng băng cho ${syncedItems[0].name} → ${syncedItems[0].display}`,
          targetEntity.name,
          "info"
        );
      } else if (syncedItems.length > 1) {
        pushToast(
          `Đã cập nhật mốc đóng băng cho ${syncedItems.length} chỉ số`,
          syncedItems
            .slice(0, 3)
            .map((s) => `${s.name} → ${s.display}`)
            .join(" · "),
          "info"
        );
      }
    },
    [getActiveCurrencySymbol, getActiveSaveGuid, pushToast]
  );

  // Fix [C4]: Manual sync pill callback for EntityEditor
  const handleUpdateFreezeTarget = useCallback(
    async (ruleId: string, newValue: string, displayValue?: string) => {
      await hydrationPromiseRef.current;
      const existing = freezesRef.current.find((r) => r.id === ruleId);
      if (!existing) return;

      const openEnt = entityRef.current;
      const liveField =
        openEnt &&
        openEnt.uid === existing.entityUid &&
        openEnt.kind === existing.entityKind
          ? findMatchingLiveField(
              openEnt.fields,
              existing.fieldPath,
              existing.fieldName
            )
          : undefined;

      let finalTarget = (newValue ?? "").trim();
      let finalDisplay = displayValue ?? finalTarget;
      if (liveField) {
        const sanitized = sanitizeOutgoingFieldValue(liveField, finalTarget);
        if (!sanitized.ok) {
          pushToast(
            `Không thể cập nhật mốc đóng băng "${existing.fieldName}"`,
            "Giá trị hiện tại trống hoặc không hợp lệ.",
            "warning"
          );
          return;
        }
        finalTarget = sanitized.value;
        finalDisplay =
          displayValue ??
          formatFieldDisplay(liveField, finalTarget, getActiveCurrencySymbol());
      } else if (!finalTarget) {
        return;
      }

      const nextFreezes = freezesRef.current.map((r) =>
        r.id === ruleId
          ? {
              ...r,
              targetValue: finalTarget,
              displayValue: finalDisplay,
              enabled: true,
            }
          : r
      );
      freezesRef.current = nextFreezes;
      setFreezes(nextFreezes);
      await desktopApi.saveFreezes(nextFreezes).catch(() => {});
      pushToast(
        `Đã cập nhật mốc đóng băng cho ${existing.fieldName} → ${finalDisplay}`,
        existing.entityName,
        "info"
      );
    },
    [getActiveCurrencySymbol, pushToast]
  );

  const syncOpenEntityFromRamMutations = useCallback(
    (
      mutations: Array<{
        uid: number;
        refKey?: string;
        fieldPath: string;
        fieldName: string;
        value: string;
        displayValue?: string;
      }>
    ) => {
      if (mutations.length === 0) return;
      const openEnt = entityRef.current;
      if (!openEnt || openEnt.kind !== "person") return;

      const matching = mutations.filter(
        (m) =>
          (m.uid > 0 && openEnt.uid === m.uid) ||
          (Boolean(m.refKey) && openEnt.refKey === m.refKey)
      );
      if (matching.length === 0) return;

      if (Object.keys(instantTimers.current).length > 0) {
        editorScopeDirtyRef.current = true;
        return;
      }

      const updatedFieldMap = new Map<string, FieldItem>();
      let unmatchedAny = false;
      for (const m of matching) {
        const liveField = findMatchingLiveField(
          openEnt.fields,
          m.fieldPath,
          m.fieldName
        );
        if (!liveField) {
          unmatchedAny = true;
          continue;
        }
        updatedFieldMap.set(
          liveField.id,
          applyWrittenFieldState(liveField, m.value, m.displayValue)
        );
      }

      if (updatedFieldMap.size > 0) {
        setEntity((prev) => {
          if (
            !prev ||
            prev.kind !== "person" ||
            prev.uid !== openEnt.uid
          ) {
            return prev;
          }
          const nextFields = prev.fields.map(
            (f) => updatedFieldMap.get(f.id) ?? f
          );
          const synced = syncEntitySummary(prev, nextFields);
          entityRef.current = synced;
          return synced;
        });

        const nextDrafts = { ...draftsRef.current };
        const removedIds: string[] = [];
        for (const fid of updatedFieldMap.keys()) {
          if (fid in nextDrafts) {
            delete nextDrafts[fid];
            removedIds.push(fid);
          }
        }
        if (removedIds.length > 0) {
          draftsRef.current = nextDrafts;
          setDrafts(nextDrafts);
        }
        pruneFieldIdsFromUndoStack(updatedFieldMap.keys());
      }

      if (unmatchedAny) {
        editorScopeDirtyRef.current = true;
      }
    },
    [pruneFieldIdsFromUndoStack]
  );

  const handleRestoreVaultRecords = useCallback(
    async (recordsToRestore: VaultRecord[]) => {
      if (!statusRef.current?.ready) {
        pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy mở game FM27 và nạp file save trước khi khôi phục Kho gốc.",
          "warning"
        );
        return;
      }

      await hydrationPromiseRef.current;

      const startSaveGuid = getActiveSaveGuid();
      const nonRestored = recordsToRestore.filter((r) => !r.restored);
      if (nonRestored.length === 0) return;

      const skippedCrossSave =
        startSaveGuid > 0
          ? nonRestored.filter((r) => r.saveGuid !== startSaveGuid)
          : [];
      const activeTargets =
        startSaveGuid > 0
          ? nonRestored.filter((r) => r.saveGuid === startSaveGuid)
          : nonRestored;

      if (activeTargets.length === 0) {
        pushToast(
          "Không thể khôi phục bản ghi của file Save khác",
          `Các mục đã chọn không thuộc Save hiện tại (#${startSaveGuid}).`,
          "warning"
        );
        return;
      }

      if (skippedCrossSave.length > 0) {
        pushToast(
          `Đã bỏ qua ${skippedCrossSave.length} mục thuộc Save khác`,
          "Chỉ khôi phục các chỉ số khớp với file Save FM27 đang mở.",
          "warning"
        );
      }

      // Cancel pending instant-mode writes before restoring
      clearAllInstantTimers(true);

      await runExclusiveBridgeJob(async () => {
        if (!statusRef.current?.ready) {
          pushToast(
            "Chưa kết nối FM27 / Chưa nạp Save",
            "Mất kết nối Bridge trước khi bắt đầu khôi phục.",
            "error"
          );
          return;
        }
        if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
          pushToast(
            "Đã chuyển file save",
            "Dừng tiến trình khôi phục hàng loạt để bảo vệ dữ liệu.",
            "warning"
          );
          return;
        }

        restoringRef.current = true;

        const idsBeingRestored = new Set(activeTargets.map((r) => r.id));
        setRestoringIds((prev) => new Set([...prev, ...idsBeingRestored]));

        let totalSucceeded = 0;
        const totalAttempted = activeTargets.length;
        let failedGroups = 0;
        let abortedSaveSwitch = false;
        const succeededRecordUpdates = new Map<
          string,
          {
            value: string;
            display?: string;
            restoredAt: string;
            record: VaultRecord;
          }
        >();

        // [v6.2.0] Direct RAM Multi-Person Batch fast path for numeric person fields
        const canUseRamBatch =
          !ramWritesDisabledRef.current && bridgeHasRamDirectBatch();
        const ramEligibleRecords: VaultRecord[] = [];
        const nativeFallbackRecords: VaultRecord[] = [];
        for (const r of activeTargets) {
          if (
            canUseRamBatch &&
            r.entityKind === "person" &&
            r.fieldKind === "number"
          ) {
            ramEligibleRecords.push(r);
          } else {
            nativeFallbackRecords.push(r);
          }
        }

        try {
          if (ramEligibleRecords.length > 0) {
            if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
              abortedSaveSwitch = true;
              pushToast(
                "Đã chuyển file save",
                "Dừng tiến trình khôi phục hàng loạt để bảo vệ dữ liệu.",
                "warning"
              );
            } else {
              setRestoreProgress({
                active: true,
                current: 1,
                total: Math.max(1, ramEligibleRecords.length),
                label: `Khôi phục RAM trực tiếp (${ramEligibleRecords.length} chỉ số)...`,
              });

              const ramEdits: RamDirectBatchEdit[] = ramEligibleRecords.map(
                (r) => {
                  const rawGrp = (r.fieldGroup || "").trim();
                  const normPath = normalizeSearch(r.fieldPath || "");
                  const isDetailsPath =
                    normPath === "chi tiet" ||
                    normPath === "details" ||
                    normPath === "general";
                  let sectionGroup = rawGrp;
                  if (
                    !rawGrp ||
                    rawGrp.toLowerCase() === "sections"
                  ) {
                    if (r.entityCategory === "staff") {
                      sectionGroup = "StaffDetailsSections";
                    } else if (r.entityCategory === "player" && !isDetailsPath) {
                      sectionGroup = "PlayerAttributeSections";
                    }
                  }
                  return {
                    key: r.id,
                    refKey: r.entityRefKey || "",
                    uid: r.entityUid || inferUidFromRefKey(r.entityRefKey),
                    sectionGroup,
                    path: r.fieldPath || "",
                    name: r.fieldName || "",
                    value: r.originalValue,
                    mode: "set",
                    expectedPrev: "",
                  };
                }
              );

              try {
                const ramRes = await bridgeApi.ramDirectBatch(ramEdits);
                if (
                  startSaveGuid > 0 &&
                  getActiveSaveGuid() !== startSaveGuid
                ) {
                  abortedSaveSwitch = true;
                  pushToast(
                    "Đã chuyển file save",
                    "Dừng tiến trình khôi phục hàng loạt để bảo vệ dữ liệu.",
                    "warning"
                  );
                } else {
                  const ramNow = new Date().toISOString();
                  const currencySym = getActiveCurrencySymbol();
                  const partition = partitionRamBatchResults(
                    ramEligibleRecords,
                    (r) => r.id,
                    ramRes
                  );
                  const openMutations: Array<{
                    uid: number;
                    refKey?: string;
                    fieldPath: string;
                    fieldName: string;
                    value: string;
                    displayValue?: string;
                  }> = [];

                  for (const { item: rec, result } of partition.succeeded) {
                    const finalVal =
                      result.value !== undefined && result.value !== ""
                        ? result.value
                        : rec.originalValue;
                    const syntheticField = enrichField({
                      id: rec.id,
                      group: rec.fieldGroup,
                      path: rec.fieldPath,
                      name: rec.fieldName,
                      kind: rec.fieldKind,
                      value: finalVal,
                      displayValue: result.displayValue ?? finalVal,
                      isReadOnly: false,
                    });
                    const finalDisplay =
                      formatFieldDisplay(syntheticField, finalVal, currencySym) ||
                      result.displayValue ||
                      rec.originalDisplay;
                    totalSucceeded += 1;
                    succeededRecordUpdates.set(rec.id, {
                      value: finalVal,
                      display: finalDisplay,
                      restoredAt: ramNow,
                      record: rec,
                    });
                    openMutations.push({
                      uid: rec.entityUid,
                      refKey: rec.entityRefKey,
                      fieldPath: rec.fieldPath,
                      fieldName: rec.fieldName,
                      value: finalVal,
                      displayValue: result.displayValue,
                    });
                  }

                  for (const { item: rec } of partition.fallback) {
                    nativeFallbackRecords.push(rec);
                  }

                  if (openMutations.length > 0) {
                    syncOpenEntityFromRamMutations(openMutations);
                  }
                }
              } catch (err) {
                if (isConnectionOrTimeoutError(err)) {
                  failedGroups += 1;
                } else {
                  nativeFallbackRecords.push(...ramEligibleRecords);
                }
              }
            }
          }

          // Group remaining records by entity for Native Bridge fallback
          const groups = new Map<
            string,
            {
              entityKind: EntityKind;
              entityUid: number;
              entityRefKey: string;
              entityName: string;
              records: VaultRecord[];
            }
          >();

          if (!abortedSaveSwitch) {
            for (const r of nativeFallbackRecords) {
              const gKey = `${r.entityKind}::${r.entityUid}`;
              const existing = groups.get(gKey);
              if (!existing) {
                groups.set(gKey, {
                  entityKind: r.entityKind,
                  entityUid: r.entityUid,
                  entityRefKey: r.entityRefKey,
                  entityName: r.entityName,
                  records: [r],
                });
              } else {
                existing.records.push(r);
                if (!existing.entityRefKey && r.entityRefKey) {
                  existing.entityRefKey = r.entityRefKey;
                }
              }
            }
          }

          let openEntityFresh = !editorScopeDirtyRef.current;
          const groupList = Array.from(groups.values());

          // Process currently open entity FIRST while its Bridge scope is still fresh
          const openAtStart = entityRef.current;
          if (openEntityFresh && openAtStart && groupList.length > 0) {
            const openIdx = groupList.findIndex(
              (g) =>
                g.entityUid === openAtStart.uid &&
                g.entityKind === openAtStart.kind
            );
            if (openIdx > 0) {
              const [openGroup] = groupList.splice(openIdx, 1);
              groupList.unshift(openGroup);
            }
          }

          if (groupList.length > 0) {
            setRestoreProgress({
              active: true,
              current: 0,
              total: groupList.length,
              label: groupList[0]?.entityName || "",
            });
          }

          for (let gi = 0; gi < groupList.length; gi++) {
            // Fix [C6]: Abort loop immediately if FM27 save switched
            if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
              abortedSaveSwitch = true;
              pushToast(
                "Đã chuyển file save",
                "Dừng tiến trình khôi phục hàng loạt để bảo vệ dữ liệu.",
                "warning"
              );
              break;
            }

            const group = groupList[gi];
            setRestoreProgress({
              active: true,
              current: gi + 1,
              total: groupList.length,
              label: group.entityName,
            });

            try {
              const currentOpen = entityRef.current;
              const matchesOpen = Boolean(
                currentOpen &&
                  currentOpen.uid === group.entityUid &&
                  currentOpen.kind === group.entityKind
              );
              const useOpenEntity = openEntityFresh && matchesOpen;

              let liveEntity: EntityResponse;
              if (useOpenEntity && currentOpen) {
                liveEntity = currentOpen;
              } else {
                const params = resolveEntityLoadParams(
                  group.entityKind,
                  group.entityUid,
                  group.entityRefKey
                );
                if (!params) {
                  throw new Error(`Không có refKey cho ${group.entityName}`);
                }
                liveEntity = await bridgeApi.loadEntity({
                  ...params,
                  sections: "details",
                });
                openEntityFresh = false;
                markBackgroundBridgeEntityLoad(liveEntity);
              }

              // Fix [C6]: Re-check saveGuid & verify UID after loadEntity
              if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
                abortedSaveSwitch = true;
                pushToast(
                  "Đã chuyển file save",
                  "Dừng tiến trình khôi phục hàng loạt để bảo vệ dữ liệu.",
                  "warning"
                );
                break;
              }
              if (
                group.entityUid > 0 &&
                liveEntity.uid > 0 &&
                liveEntity.uid !== group.entityUid
              ) {
                failedGroups += 1;
                continue;
              }

              const batchEdits: Array<{
                id: string;
                value: string;
                record: VaultRecord;
                field: FieldItem;
              }> = [];
              const dbRecordRestores: Array<{
                id: string;
                record: VaultRecord;
                field: FieldItem;
              }> = [];

              for (const rec of group.records) {
                const liveField = findMatchingLiveField(
                  liveEntity.fields,
                  rec.fieldPath,
                  rec.fieldName
                );
                if (!liveField || liveField.isReadOnly) continue;
                if (
                  rec.fieldKind === "dbrecord" ||
                  liveField.kind === "dbrecord"
                ) {
                  dbRecordRestores.push({
                    id: liveField.id,
                    record: rec,
                    field: liveField,
                  });
                } else {
                  batchEdits.push({
                    id: liveField.id,
                    value: rec.originalValue,
                    record: rec,
                    field: liveField,
                  });
                }
              }

              if (batchEdits.length === 0 && dbRecordRestores.length === 0) {
                if (!useOpenEntity && matchesOpen) {
                  adoptFreshOpenEntity(liveEntity);
                }
                continue;
              }

              const restoredFieldMap = new Map<string, FieldItem>();
              const restoredStableKeys = new Set<string>();
              const now = new Date().toISOString();

              if (batchEdits.length > 0) {
                // Fix [C6]: Re-check saveGuid right before batchSetFields
                if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
                  abortedSaveSwitch = true;
                  pushToast(
                    "Đã chuyển file save",
                    "Dừng tiến trình khôi phục hàng loạt để bảo vệ dữ liệu.",
                    "warning"
                  );
                  break;
                }

                const res = await bridgeApi.batchSetFields(
                  batchEdits.map((b) => ({ id: b.id, value: b.value }))
                );

                const resultById = new Map(res.results.map((r) => [r.id, r]));

                for (const item of batchEdits) {
                  const r = resultById.get(item.id);
                  if (r?.ok) {
                    const finalVal =
                      r.value !== undefined && r.value !== ""
                        ? r.value
                        : item.value;
                    const updatedField = applyWrittenFieldState(
                      item.field,
                      finalVal,
                      r.displayValue
                    );
                    totalSucceeded += 1;
                    succeededRecordUpdates.set(item.record.id, {
                      value: updatedField.value,
                      restoredAt: now,
                      record: item.record,
                    });
                    restoredFieldMap.set(item.id, updatedField);
                    restoredStableKeys.add(item.field.stableKey);
                  }
                }
              }

              // Fix [CRITICAL-4]: Restore entity-level dbrecord Vault records via setDbRecordField / searchDbRecords
              if (dbRecordRestores.length > 0) {
                const emptyDbValRx = /^(none|null|\(none\)|chưa chọn|—)$/i;
                const refKeyPattern = /^[a-z]+_\d+(?:_.*)?$/i;

                for (const item of dbRecordRestores) {
                  if (
                    startSaveGuid > 0 &&
                    getActiveSaveGuid() !== startSaveGuid
                  ) {
                    abortedSaveSwitch = true;
                    pushToast(
                      "Đã chuyển file save",
                      "Dừng tiến trình khôi phục hàng loạt để bảo vệ dữ liệu.",
                      "warning"
                    );
                    break;
                  }

                  const rawOrig = (item.record.originalValue ?? "").trim();
                  const origDisp = (item.record.originalDisplay ?? "").trim();
                  const isClear = rawOrig === "" || emptyDbValRx.test(rawOrig);

                  try {
                    let r: SetFieldResponse | null = null;

                    if (isClear) {
                      r = await bridgeApi.setDbRecordField(item.id, {
                        clear: true,
                      });
                    } else {
                      const tableType = item.field.dbTableType;
                      if (
                        typeof tableType === "number" &&
                        Number.isFinite(tableType) &&
                        tableType >= 0
                      ) {
                        const searchRes = await bridgeApi.searchDbRecords(
                          tableType,
                          rawOrig,
                          10
                        );
                        const rawLower = rawOrig.toLowerCase();
                        let match = searchRes.ok
                          ? searchRes.results.find(
                              (cand) =>
                                cand.name.trim().toLowerCase() === rawLower
                            )
                          : undefined;

                        if (
                          !match &&
                          origDisp &&
                          origDisp.toLowerCase() !== rawLower &&
                          !emptyDbValRx.test(origDisp)
                        ) {
                          const dispRes = await bridgeApi.searchDbRecords(
                            tableType,
                            origDisp,
                            10
                          );
                          const dispLower = origDisp.toLowerCase();
                          match = dispRes.ok
                            ? dispRes.results.find(
                                (cand) =>
                                  cand.name.trim().toLowerCase() === dispLower
                              )
                            : undefined;
                        }

                        if (match) {
                          r = await bridgeApi.setDbRecordField(item.id, {
                            recordRefKey: match.refKey,
                            dbTableType: match.tableType,
                            dbIndex: match.dbIndex,
                          });
                        } else if (refKeyPattern.test(rawOrig)) {
                          r = await bridgeApi.setDbRecordField(item.id, {
                            recordRefKey: rawOrig,
                            dbTableType: tableType,
                          });
                        }
                      } else if (refKeyPattern.test(rawOrig)) {
                        r = await bridgeApi.setDbRecordField(item.id, {
                          recordRefKey: rawOrig,
                        });
                      }
                    }

                    if (r?.ok) {
                      const finalVal =
                        r.value !== undefined && r.value !== ""
                          ? r.value
                          : isClear
                          ? ""
                          : r.displayValue || rawOrig;
                      const finalDisplay =
                        r.displayValue !== undefined
                          ? r.displayValue
                          : isClear
                          ? ""
                          : origDisp || finalVal;
                      const updatedField: FieldItem = {
                        ...item.field,
                        value: finalVal,
                        displayValue: finalDisplay,
                      };
                      totalSucceeded += 1;
                      succeededRecordUpdates.set(item.record.id, {
                        value: updatedField.value,
                        restoredAt: now,
                        record: item.record,
                      });
                      restoredFieldMap.set(item.id, updatedField);
                      restoredStableKeys.add(item.field.stableKey);
                    }
                  } catch (err) {
                    if (isConnectionOrTimeoutError(err)) {
                      throw err;
                    }
                  }
                }

                if (abortedSaveSwitch) {
                  break;
                }
              }

              // Update currently open entity immediately if it matches
              if (
                entityRef.current &&
                entityRef.current.uid === group.entityUid &&
                entityRef.current.kind === group.entityKind
              ) {
                if (useOpenEntity) {
                  if (restoredFieldMap.size > 0) {
                    setEntity((prev) => {
                      if (
                        !prev ||
                        prev.uid !== group.entityUid ||
                        prev.kind !== group.entityKind
                      ) {
                        return prev;
                      }
                      const nextFields = prev.fields.map(
                        (f) => restoredFieldMap.get(f.id) ?? f
                      );
                      const synced = syncEntitySummary(prev, nextFields);
                      entityRef.current = synced;
                      return synced;
                    });
                    const nextDrafts = { ...draftsRef.current };
                    const removedIds: string[] = [];
                    for (const fid of restoredFieldMap.keys()) {
                      if (fid in nextDrafts) {
                        delete nextDrafts[fid];
                        removedIds.push(fid);
                      }
                    }
                    if (removedIds.length > 0) {
                      draftsRef.current = nextDrafts;
                      setDrafts(nextDrafts);
                    }
                    pruneFieldIdsFromUndoStack(restoredFieldMap.keys());
                  }
                } else {
                  const updatedFields = liveEntity.fields.map(
                    (f) => restoredFieldMap.get(f.id) ?? f
                  );
                  adoptFreshOpenEntity(
                    { ...liveEntity, fields: updatedFields },
                    restoredStableKeys
                  );
                }
              }
            } catch {
              failedGroups += 1;
            }
          }

          if (succeededRecordUpdates.size > 0) {
            const nextVault = vaultRef.current.map((r) => {
              const upd = succeededRecordUpdates.get(r.id);
              if (!upd) return r;
              return {
                ...r,
                currentValue: upd.value,
                currentDisplay: upd.display || r.originalDisplay,
                lastEditedAt: upd.restoredAt,
                restored: true,
              };
            });
            vaultRef.current = nextVault;
            setVault(nextVault);
            await desktopApi.saveVault(nextVault).catch(() => {});

            // Fix [C4]: Pause any enabled FreezeRule matching restored fields so Auto-Freeze doesn't overwrite them!
            const restoredFreezeKeys = new Set<string>();
            for (const { record } of succeededRecordUpdates.values()) {
              restoredFreezeKeys.add(
                `${record.entityKind}::${record.entityUid}::${record.fieldPath.toLowerCase()}::${record.fieldName.toLowerCase()}`
              );
            }
            let pausedFreezeCount = 0;
            const nextFreezes = freezesRef.current.map((rule) => {
              if (!rule.enabled) return rule;
              if (
                startSaveGuid > 0
                  ? rule.saveGuid !== startSaveGuid
                  : rule.saveGuid !== 0
              ) {
                return rule;
              }
              const rKey = `${rule.entityKind}::${rule.entityUid}::${rule.fieldPath.toLowerCase()}::${rule.fieldName.toLowerCase()}`;
              if (!restoredFreezeKeys.has(rKey)) return rule;
              pausedFreezeCount += 1;
              return { ...rule, enabled: false };
            });
            if (pausedFreezeCount > 0) {
              freezesRef.current = nextFreezes;
              setFreezes(nextFreezes);
              await desktopApi.saveFreezes(nextFreezes).catch(() => {});
              pushToast(
                `Đã tạm dừng ${pausedFreezeCount} quy tắc Đóng băng trùng khớp`,
                "Tránh Auto-Freeze tự ghi đè lại giá trị gốc vừa khôi phục.",
                "warning"
              );
            }

            bumpCompareCache();
            refreshStatus();
            refreshActiveSquadOrStaff();
          }

          if (abortedSaveSwitch) {
            // Save switch warning toast already emitted
          } else if (totalSucceeded === totalAttempted && failedGroups === 0) {
            pushToast(
              `Đã khôi phục ${totalSucceeded} chỉ số về giá trị gốc`,
              "Đồng bộ trực tiếp xuống FM27 thành công.",
              "success"
            );
          } else if (totalSucceeded > 0) {
            pushToast(
              `Khôi phục ${totalSucceeded}/${totalAttempted} chỉ số`,
              failedGroups > 0
                ? `${failedGroups} đối tượng lỗi kết nối hoặc thiếu định danh.`
                : "Một số chỉ số không tìm thấy hoặc chỉ đọc trên đối tượng hiện tại.",
              "warning"
            );
          } else {
            pushToast(
              "Không thể khôi phục chỉ số đã chọn",
              "Kiểm tra kết nối FM27 Bridge và chắc chắn đúng file save.",
              "error"
            );
          }
        } finally {
          restoringRef.current = false;
          setRestoringIds((prev) => {
            const next = new Set(prev);
            for (const id of idsBeingRestored) next.delete(id);
            return next;
          });
          setRestoreProgress(null);
          if (editorScopeDirtyRef.current && entityRef.current) {
            await refreshOpenEntityIfDirty();
          }
        }
      });
    },
    [
      adoptFreshOpenEntity,
      bumpCompareCache,
      clearAllInstantTimers,
      getActiveCurrencySymbol,
      getActiveSaveGuid,
      markBackgroundBridgeEntityLoad,
      pruneFieldIdsFromUndoStack,
      pushToast,
      refreshActiveSquadOrStaff,
      refreshOpenEntityIfDirty,
      refreshStatus,
      resolveEntityLoadParams,
      runExclusiveBridgeJob,
      syncOpenEntityFromRamMutations,
    ]
  );

  const handleClearRestoredVault = useCallback(async () => {
    await hydrationPromiseRef.current;
    const activeSaveGuid = getActiveSaveGuid();
    const prev = vaultRef.current;
    const next = prev.filter((r) => {
      if (!r.restored) return true;
      if (activeSaveGuid > 0 && r.saveGuid !== activeSaveGuid) return true;
      return false;
    });
    const removed = prev.length - next.length;
    vaultRef.current = next;
    setVault(next);
    await desktopApi.saveVault(next).catch(() => {});
    if (removed > 0) {
      pushToast(
        `Đã dọn ${removed} mục đã khôi phục khỏi Kho gốc`,
        activeSaveGuid > 0
          ? "Dữ liệu các file Save khác vẫn được giữ nguyên."
          : undefined,
        "info"
      );
    }
  }, [getActiveSaveGuid, pushToast]);

  const handleClearActionLog = useCallback(async () => {
    await hydrationPromiseRef.current;
    const activeSaveGuid = getActiveSaveGuid();
    const prev = actionLogRef.current;
    const next =
      activeSaveGuid > 0
        ? prev.filter((entry) => entry.saveGuid !== activeSaveGuid)
        : [];
    const removed = prev.length - next.length;
    actionLogRef.current = next;
    setActionLog(next);
    await desktopApi.saveActionLog(next).catch(() => {});
    if (removed > 0) {
      pushToast(
        `Đã xóa ${removed} mục lịch sử lệnh 1-Click`,
        activeSaveGuid > 0
          ? "Lịch sử các file Save khác vẫn được giữ nguyên."
          : undefined,
        "info"
      );
    }
  }, [getActiveSaveGuid, pushToast]);

  // =========================================================================
  // v5.0 Player Development Tracker Persistence & Auto-Capture
  // =========================================================================

  const persistDevSnapshots = useCallback(async (next: DevSnapshot[]) => {
    devSnapshotsRef.current = next;
    setDevSnapshots(next);
    const chained = devSnapSaveChainRef.current
      .catch(() => {})
      .then(async () => {
        await desktopApi
          .saveDevSnapshots(devSnapshotsRef.current)
          .catch(() => {});
      });
    devSnapSaveChainRef.current = chained;
    await chained;
  }, []);

  const autoCapturePlayerSnapshotIfNeeded = useCallback(
    async (loaded: EntityResponse) => {
      if (loaded.kind !== "person" || !loaded.isPlayer) return;
      const saveGuid = getActiveSaveGuid();
      if (!saveGuid || saveGuid <= 0) return;

      const liveGameDate = statusRef.current?.gameDate?.trim() ?? "";
      if (!liveGameDate) return;

      const snap = captureEntitySnapshot(loaded, saveGuid, liveGameDate);
      if (!snap) return;

      await hydrationPromiseRef.current;
      if (getActiveSaveGuid() !== saveGuid) return;

      const targetDate = (snap.gameDate ?? "").trim();
      const alreadyExists = devSnapshotsRef.current.some(
        (s) =>
          s.saveGuid === saveGuid &&
          s.uid === loaded.uid &&
          (s.gameDate ?? "").trim() === targetDate
      );
      if (alreadyExists) return;

      const next = upsertDevSnapshot(devSnapshotsRef.current, snap);
      await persistDevSnapshots(next);
    },
    [getActiveSaveGuid, persistDevSnapshots]
  );

  const handleCaptureDevSnapshot = useCallback(
    async (ent: EntityResponse) => {
      await hydrationPromiseRef.current;
      const saveGuid = getActiveSaveGuid();
      if (!saveGuid || saveGuid <= 0) {
        pushToast(
          "Chưa nhận diện được file save để lưu mốc tăng trưởng.",
          "Hãy kết nối FM27 và nạp file save trước khi chụp mốc.",
          "warning"
        );
        return;
      }
      const snap = captureEntitySnapshot(
        ent,
        saveGuid,
        statusRef.current?.gameDate
      );
      if (!snap) {
        pushToast(
          "Không thể chụp mốc tăng trưởng",
          "Chỉ hỗ trợ chụp mốc phát triển cho cầu thủ.",
          "warning"
        );
        return;
      }
      const next = upsertDevSnapshot(devSnapshotsRef.current, snap);
      await persistDevSnapshots(next);
      pushToast(
        "Đã chụp mốc tăng trưởng",
        `${ent.name} · ${snap.gameDate} (CA ${snap.ca} / PA ${snap.pa})`,
        "success"
      );
    },
    [getActiveSaveGuid, persistDevSnapshots, pushToast]
  );

  const handleDeleteDevSnapshot = useCallback(
    async (snapshotId: string) => {
      await hydrationPromiseRef.current;
      const prev = devSnapshotsRef.current;
      const next = prev.filter((s) => s.id !== snapshotId);
      if (next.length === prev.length) return;
      await persistDevSnapshots(next);
      pushToast("Đã xóa mốc tăng trưởng", undefined, "info");
    },
    [persistDevSnapshots, pushToast]
  );

  const handleExportDevSnapshots = useCallback(
    async (ent: EntityResponse, snapshots: DevSnapshot[]) => {
      if (!snapshots || snapshots.length === 0) return;
      const saveGuid = getActiveSaveGuid();
      const slug =
        normalizeSearch(ent.name || "player")
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "player";
      const filename = `fm27-growth-${slug}-${ent.uid}.json`;
      const payload = JSON.stringify(
        {
          player: ent.name,
          uid: ent.uid,
          saveGuid,
          exportedAt: new Date().toISOString(),
          snapshots,
        },
        null,
        2
      );
      try {
        const res = await desktopApi.exportJsonFile(filename, payload);
        pushToast(
          "Đã xuất lịch sử tăng trưởng",
          res.path ? res.path : `${filename} (${snapshots.length} mốc)`,
          "success"
        );
      } catch (e) {
        pushToast(
          "Xuất lịch sử tăng trưởng thất bại",
          e instanceof Error ? e.message : String(e),
          "error"
        );
      }
    },
    [getActiveSaveGuid, pushToast]
  );

  // =========================================================================
  // Entity Loader (Monotonic Request Sequence Guard + Exclusive Bridge Job)
  // =========================================================================

  const getEntityCacheScope = useCallback((): string => {
    const st = statusRef.current;
    return `${st?.saveGuid ?? 0}::${st?.gameDate ?? ""}`;
  }, []);

  const getCachedFullEntity = useCallback(
    (refKey?: string): EntityResponse | null => {
      if (!refKey) return null;
      const scope = getEntityCacheScope();
      if (entityLruScopeRef.current !== scope) {
        entityLruCacheRef.current.clear();
        entityLruScopeRef.current = scope;
        return null;
      }
      const hit = entityLruCacheRef.current.get(refKey);
      if (!hit) return null;
      // Refresh LRU recency
      entityLruCacheRef.current.delete(refKey);
      entityLruCacheRef.current.set(refKey, hit);
      return hit;
    },
    [getEntityCacheScope]
  );

  const putCachedFullEntity = useCallback(
    (ent: EntityResponse | null | undefined): void => {
      if (!ent || !ent.refKey || !Array.isArray(ent.fields) || ent.fields.length === 0) {
        return;
      }
      // Never cache synthetic RAM-only previews as full IGE entities
      if (ent.fields.some((f) => isRamFastFieldId(f.id))) return;
      const scope = getEntityCacheScope();
      if (entityLruScopeRef.current !== scope) {
        entityLruCacheRef.current.clear();
        entityLruScopeRef.current = scope;
      }
      entityLruCacheRef.current.delete(ent.refKey);
      entityLruCacheRef.current.set(ent.refKey, ent);
      while (entityLruCacheRef.current.size > 8) {
        const oldestKey = entityLruCacheRef.current.keys().next().value;
        if (oldestKey === undefined) break;
        entityLruCacheRef.current.delete(oldestKey);
      }
    },
    [getEntityCacheScope]
  );

  // Keep the 8-slot LRU cache synced whenever local edits update the open full entity
  useEffect(() => {
    if (entity && !entity.fields.some((f) => isRamFastFieldId(f.id))) {
      putCachedFullEntity(entity);
    }
  }, [entity, putCachedFullEntity]);

  const loadEntityIntoEditor = useCallback(
    async (
      params: { target?: string; refKey?: string; keepTeam?: boolean },
      nextTab: NavTab,
      initialSubTab?: string,
      options?: {
        bypassDraftGuard?: boolean;
        forceReload?: boolean;
        hintUid?: number;
        hintName?: string;
        hintKind?: EntityKind;
      }
    ) => {
      // Fix [C2]: Centralized unsaved-drafts guard across ALL entry points
      if (!options?.bypassDraftGuard) {
        const actionKey = buildLoadActionKey(params, nextTab);
        if (!confirmDiscardPendingDrafts(actionKey)) {
          return;
        }
      }

      const seq = ++entityRequestSeq.current;
      clearAllInstantTimers(false);
      lastUndoMetaRef.current = null;
      pendingNavConfirmRef.current = null;
      setTab(nextTab);
      setEditorInitialSubTab(initialSubTab);
      entityParamsRef.current = params;
      setEntityParams(params);
      draftsRef.current = {};
      setDrafts({});
      draftUndoStackRef.current = [];
      setDraftUndoStack([]);

      const refKey = params.refKey?.trim();
      const forceReload = Boolean(options?.forceReload);

      if (forceReload && refKey) {
        entityLruCacheRef.current.delete(refKey);
      }

      // Layer 1 (0ms Instant Open): 8-slot LRU Cache hit + silent ~15ms live RAM sync
      if (!forceReload && !params.keepTeam && refKey) {
        const cached = getCachedFullEntity(refKey);
        if (cached) {
          entityRef.current = cached;
          setEntity(cached);
          setLoadingEntity(false);
          setSyncingEntityDetails(false);
          activeBridgeEntityUidRef.current = cached.uid;
          activeBridgeEntityKeyRef.current = `${cached.kind}::${cached.uid}`;
          editorScopeDirtyRef.current = false;
          otherEntitiesLoadedSinceEditorRef.current = 0;

          if (cached.kind === "person" && cached.uid > 0 && statusRef.current?.ramTurbo?.ready) {
            void bridgeApi.syncEntityRamFields(cached).then((ramFresh) => {
              if (entityRequestSeq.current !== seq) return;
              if (ramFresh !== cached) {
                const synced = syncEntitySummary(ramFresh, ramFresh.fields);
                entityRef.current = synced;
                setEntity(synced);
                putCachedFullEntity(synced);
              }
            });
          }
          return;
        }
      }

      // Layer 2 (~20ms Instant RAM-First Player Open): bypasses skeleton & FM27's 4.1s IGE cooldown!
      const inferredUid =
        typeof options?.hintUid === "number" && options.hintUid > 0
          ? Math.trunc(options.hintUid)
          : refKey
          ? inferUidFromRefKey(refKey) ?? 0
          : 0;
      const isPlayerFastCandidate =
        !forceReload &&
        nextTab === "editor" &&
        Boolean(refKey && /^p_/i.test(refKey)) &&
        inferredUid > 0 &&
        (options?.hintKind === undefined || options.hintKind === "person") &&
        Boolean(statusRef.current?.ramTurbo?.ready) &&
        bridgeHasRamDirectBatch();

      let ramFastShown = false;
      if (isPlayerFastCandidate && refKey) {
        setLoadingEntity(false);
        setSyncingEntityDetails(true);
        const hintName = options?.hintName?.trim() || "";
        const ramFast = await bridgeApi.loadRamFastPlayer({
          uid: inferredUid,
          refKey,
          name: hintName,
        });
        if (entityRequestSeq.current !== seq) return;
        if (ramFast) {
          const syncedFast = syncEntitySummary(ramFast, ramFast.fields);
          entityRef.current = syncedFast;
          setEntity(syncedFast);
          activeBridgeEntityUidRef.current = syncedFast.uid;
          activeBridgeEntityKeyRef.current = `${syncedFast.kind}::${syncedFast.uid}`;
          editorScopeDirtyRef.current = false;
          otherEntitiesLoadedSinceEditorRef.current = 0;
          ramFastShown = true;
        } else {
          setSyncingEntityDetails(false);
          setLoadingEntity(true);
        }
      } else {
        setSyncingEntityDetails(false);
        setLoadingEntity(true);
      }

      // Layer 3: Full IGE load (background seamless upgrade if ramFastShown, else primary load)
      // Uses cancellable cooldown sleep so switching players aborts queued waits in <80ms!
      await runExclusiveBridgeJob(async () => {
        if (entityRequestSeq.current !== seq) return;
        try {
          const res = await bridgeApi.loadEntity({
            ...params,
            sections: "details",
            shouldAbort: () => entityRequestSeq.current !== seq,
          });
          if (entityRequestSeq.current !== seq) {
            markBackgroundBridgeEntityLoad(res);
            return;
          }

          // If RAM-fast preview was shown and user may have written RAM edits while IGE was loading,
          // overlay fresh live RAM values onto the full IGE response so live edits are never reverted!
          let finalRes = res;
          if (ramFastShown && res.kind === "person" && res.uid > 0 && statusRef.current?.ramTurbo?.ready) {
            finalRes = await bridgeApi.syncEntityRamFields(res);
            if (entityRequestSeq.current !== seq) {
              markBackgroundBridgeEntityLoad(res);
              return;
            }
          }

          const synced = syncEntitySummary(finalRes, finalRes.fields);

          // Seamlessly preserve any unsaved drafts the user already started editing on RAM-fast!
          if (ramFastShown && Object.keys(draftsRef.current).length > 0) {
            const remapped = remapDraftsByStableKey(
              entityRef.current,
              synced,
              draftsRef.current
            );
            draftsRef.current = remapped;
            setDrafts(remapped);
          }

          entityRef.current = synced;
          setEntity(synced);
          putCachedFullEntity(synced);
          activeBridgeEntityUidRef.current = synced.uid;
          activeBridgeEntityKeyRef.current = `${synced.kind}::${synced.uid}`;
          editorScopeDirtyRef.current = false;
          otherEntitiesLoadedSinceEditorRef.current = 0;
          void autoCapturePlayerSnapshotIfNeeded(synced);
        } catch (e) {
          if (entityRequestSeq.current !== seq || isEntityLoadAbortedError(e)) {
            return;
          }
          if (!ramFastShown) {
            entityRef.current = null;
            setEntity(null);
            activeBridgeEntityUidRef.current = null;
            activeBridgeEntityKeyRef.current = null;
            editorScopeDirtyRef.current = false;
            otherEntitiesLoadedSinceEditorRef.current = 0;
            pushToast(
              "Không tải được dữ liệu Editor",
              e instanceof Error ? e.message : String(e),
              "error"
            );
          }
        } finally {
          if (entityRequestSeq.current === seq) {
            setLoadingEntity(false);
            setSyncingEntityDetails(false);
          }
        }
      });
    },
    [
      autoCapturePlayerSnapshotIfNeeded,
      clearAllInstantTimers,
      confirmDiscardPendingDrafts,
      getCachedFullEntity,
      markBackgroundBridgeEntityLoad,
      pushToast,
      putCachedFullEntity,
      runExclusiveBridgeJob,
    ]
  );

  const handleOpenPlayer = useCallback(
    (p: SquadPlayer): boolean => {
      const params = { refKey: p.refKey };
      if (!confirmDiscardPendingDrafts(buildLoadActionKey(params, "editor"))) {
        return false;
      }
      void loadEntityIntoEditor(params, "editor", undefined, {
        bypassDraftGuard: true,
        hintUid: p.uid,
        hintName: p.name,
        hintKind: "person",
      });
      return true;
    },
    [confirmDiscardPendingDrafts, loadEntityIntoEditor]
  );

  const handleOpenStaff = useCallback(
    (member: StaffMember) => {
      const isOwnManager = Boolean(
        statusRef.current?.manager?.uid &&
          member.uid > 0 &&
          member.uid === statusRef.current.manager.uid
      );
      if (isOwnManager) {
        void loadEntityIntoEditor({ target: "manager" }, "manager");
        return;
      }
      void loadEntityIntoEditor({ refKey: member.refKey }, "editor");
    },
    [loadEntityIntoEditor]
  );

  const handleOpenRef = useCallback(
    (
      refKey: string,
      kind: EntityKind,
      name?: string,
      uid?: number,
      keepTeam = false
    ): boolean => {
      const effectiveUid =
        typeof uid === "number" && uid > 0 ? uid : inferUidFromRefKey(refKey);
      const baseParams = keepTeam
        ? { refKey: refKey.trim(), keepTeam: true }
        : resolveEntityLoadParams(kind, effectiveUid, refKey);
      if (!baseParams || (keepTeam && !refKey.trim())) {
        pushToast(
          "Không thể mở đối tượng",
          name
            ? `Thiếu định danh (refKey) cho "${name}" — hãy tải lại từ Database hoặc màn hình FM27.`
            : "Thiếu định danh (refKey) để tải đối tượng từ FM27 Bridge.",
          "error"
        );
        return false;
      }
      const params = baseParams;

      const isOwnClub =
        !keepTeam &&
        kind === "club" &&
        Boolean(
          statusRef.current?.club?.uid &&
            effectiveUid === statusRef.current.club.uid
        );
      const isOwnManager =
        !keepTeam &&
        kind === "person" &&
        Boolean(
          statusRef.current?.manager?.uid &&
            effectiveUid === statusRef.current.manager.uid
        );

      const nextTab: NavTab = isOwnClub
        ? "club"
        : isOwnManager
        ? "manager"
        : "editor";

      if (!confirmDiscardPendingDrafts(buildLoadActionKey(params, nextTab))) {
        return false;
      }

      void loadEntityIntoEditor(params, nextTab, undefined, {
        bypassDraftGuard: true,
        forceReload: keepTeam,
        hintUid: effectiveUid,
        hintName: name,
        hintKind: kind,
      });
      return true;
    },
    [
      confirmDiscardPendingDrafts,
      loadEntityIntoEditor,
      pushToast,
      resolveEntityLoadParams,
    ]
  );

  const handleLoadViewed = useCallback(async () => {
    // Fix [C2]: Protect unsaved drafts before reading/loading FM27 viewed screen
    if (!confirmDiscardPendingDrafts("viewed")) {
      return;
    }

    try {
      const v = await bridgeApi.getViewed();
      if (!v.found || !v.refKey) {
        pushToast(
          "Không có đối tượng đang xem",
          "Hãy mở hồ sơ cầu thủ, HLV, CLB, Giải đấu hoặc Quốc gia trong FM27 trước.",
          "info"
        );
        return;
      }
      pushToast(
        `Đã đọc màn hình: ${v.name || "Đối tượng FM27"}`,
        v.uid ? `UID #${v.uid}` : undefined,
        "success"
      );

      const viewedKind: EntityKind =
        v.kind === "club"
          ? "club"
          : v.kind === "competition"
          ? "competition"
          : v.kind === "nation"
          ? "nation"
          : v.kind === "national_team"
          ? "national_team"
          : "person";
      const viewedUid = v.uid ?? inferUidFromRefKey(v.refKey);
      const isOwnClub =
        viewedKind === "club" &&
        Boolean(
          statusRef.current?.club?.uid &&
            viewedUid === statusRef.current.club.uid
        );
      const isOwnManager =
        viewedKind === "person" &&
        Boolean(
          statusRef.current?.manager?.uid &&
            viewedUid === statusRef.current.manager.uid
        );

      const params =
        resolveEntityLoadParams(viewedKind, viewedUid, v.refKey) ?? {
          refKey: v.refKey,
        };
      const nextTab: NavTab = isOwnClub
        ? "club"
        : isOwnManager
        ? "manager"
        : "editor";

      void loadEntityIntoEditor(params, nextTab, undefined, {
        bypassDraftGuard: true,
        hintUid: viewedUid,
        hintName: v.name,
        hintKind: viewedKind,
      });
    } catch (e) {
      pushToast(
        "Lỗi kết nối FM27",
        e instanceof Error ? e.message : String(e),
        "error"
      );
    }
  }, [
    confirmDiscardPendingDrafts,
    loadEntityIntoEditor,
    pushToast,
    resolveEntityLoadParams,
  ]);

  const handleNavigate = useCallback(
    (next: NavTab, clubSubTab?: string) => {
      if (next === "club" || next === "manager") {
        const currentTab = tabRef.current;
        const currentEnt = entityRef.current;

        // Avoid wiping unsaved drafts by needlessly reloading the exact same active tab
        if (next === currentTab && !clubSubTab && currentEnt) {
          if (editorScopeDirtyRef.current) {
            void runExclusiveBridgeJob(() => refreshOpenEntityIfDirty());
          }
          return;
        }

        const isAlreadyOwnTarget =
          currentEnt &&
          ((next === "club" &&
            currentEnt.kind === "club" &&
            statusRef.current?.club?.uid &&
            currentEnt.uid === statusRef.current.club.uid) ||
            (next === "manager" &&
              currentEnt.kind === "person" &&
              statusRef.current?.manager?.uid &&
              currentEnt.uid === statusRef.current.manager.uid));

        const pendingDraftCount = Object.keys(draftsRef.current).length;

        // If user already has unsaved drafts on this exact own club/manager, just switch back cleanly
        if (isAlreadyOwnTarget && pendingDraftCount > 0) {
          setTab(next);
          if (clubSubTab) setEditorInitialSubTab(clubSubTab);
          if (editorScopeDirtyRef.current) {
            void runExclusiveBridgeJob(() => refreshOpenEntityIfDirty());
          }
          return;
        }

        // Fix [C2]: Centralized unsaved-drafts guard when loading a DIFFERENT entity
        if (!isAlreadyOwnTarget) {
          const targetKey = `nav::${next}::${clubSubTab ?? ""}`;
          if (!confirmDiscardPendingDrafts(targetKey)) {
            return;
          }
        }

        void loadEntityIntoEditor(
          { target: next === "club" ? "club" : "manager" },
          next,
          next === "club" ? clubSubTab : undefined,
          { bypassDraftGuard: true }
        );
        return;
      }

      if (next === "editor") {
        pendingNavConfirmRef.current = null;
        const prevTab = tabRef.current;
        setEditorInitialSubTab(clubSubTab);
        setTab("editor");
        if (
          entityRef.current &&
          (editorScopeDirtyRef.current ||
            (prevTab === "compare" && isBridgeV1(statusRef.current?.version)))
        ) {
          editorScopeDirtyRef.current = true;
          void runExclusiveBridgeJob(() => refreshOpenEntityIfDirty());
        }
        return;
      }

      pendingNavConfirmRef.current = null;
      setTab(next);
    },
    [
      confirmDiscardPendingDrafts,
      loadEntityIntoEditor,
      refreshOpenEntityIfDirty,
      runExclusiveBridgeJob,
    ]
  );

  // =========================================================================
  // Drafts, Undo, Instant Mode & Batch Mode
  // =========================================================================

  // Fix [M5]: Coalesce consecutive single-field undo snapshots within 700ms
  const commitDraftUpdate = useCallback(
    (next: Record<string, string>, recordUndo = true) => {
      const prev = draftsRef.current;
      if (areDraftRecordsEqual(prev, next)) return;
      if (recordUndo) {
        const allKeys = new Set([...Object.keys(prev), ...Object.keys(next)]);
        const changedKeys: string[] = [];
        for (const k of allKeys) {
          if (prev[k] !== next[k]) changedKeys.push(k);
        }

        const now = Date.now();
        if (
          changedKeys.length === 1 &&
          lastUndoMetaRef.current &&
          lastUndoMetaRef.current.fieldId === changedKeys[0] &&
          now - lastUndoMetaRef.current.ts <= 700 &&
          draftUndoStackRef.current.length > 0
        ) {
          // Coalesce burst typing/sliding on the exact same single field
          lastUndoMetaRef.current = { fieldId: changedKeys[0], ts: now };
        } else {
          const nextStack = [...draftUndoStackRef.current.slice(-39), prev];
          draftUndoStackRef.current = nextStack;
          setDraftUndoStack(nextStack);
          lastUndoMetaRef.current =
            changedKeys.length === 1
              ? { fieldId: changedKeys[0], ts: now }
              : null;
        }
      } else {
        lastUndoMetaRef.current = null;
      }
      draftsRef.current = next;
      setDrafts(next);
    },
    []
  );

  const handleChangeField = useCallback(
    (field: FieldItem, value: string) => {
      if (field.isReadOnly) return;

      if (instantModeRef.current) {
        const currentEntity = entityRef.current;
        if (!currentEntity) return;
        const reqSeq = entityRequestSeq.current;
        const sk = field.stableKey;

        // Capture true original FieldItem BEFORE any optimistic mutation
        if (!instantBaseFieldRef.current[sk]) {
          const liveOriginal =
            currentEntity.fields.find((f) => f.stableKey === sk) ?? field;
          instantBaseFieldRef.current[sk] = liveOriginal;
        }

        // Bump monotonic per-field sequence immediately so older in-flight writes cannot clobber this edit
        const writeSeq = (instantWriteSeqRef.current[sk] ?? 0) + 1;
        instantWriteSeqRef.current[sk] = writeSeq;

        if (instantTimers.current[sk]) {
          clearTimeout(instantTimers.current[sk]);
          delete instantTimers.current[sk];
        }

        // Optimistic UI update (keeps raw typed text responsive while typing)
        setEntity((prev) => {
          if (!prev) return prev;
          const nextFields = prev.fields.map((f) =>
            f.stableKey === sk ? { ...f, value } : f
          );
          const synced = syncEntitySummary(prev, nextFields);
          entityRef.current = synced;
          return synced;
        });

        // Validate & clamp numeric/cash/enum/boolean/date/color BEFORE scheduling confirm dialog
        const sanitized = sanitizeOutgoingFieldValue(field, value);
        if (!sanitized.ok) {
          pendingInstantConfirmRef.current.delete(sk);
          return;
        }
        const outgoingValue = sanitized.value;
        const previewBase = instantBaseFieldRef.current[sk] ?? field;

        // Skip net-zero drag/edit (e.g. 14 -> 16 -> 14) when no prior write is still in flight
        if (
          !instantInFlightRef.current[sk] &&
          normalizeComparableValue(previewBase, outgoingValue) ===
            normalizeComparableValue(previewBase, previewBase.value)
        ) {
          pendingInstantConfirmRef.current.delete(sk);
          delete instantBaseFieldRef.current[sk];
          setEntity((prev) => {
            if (!prev) return prev;
            const nextFields = prev.fields.map((f) =>
              f.stableKey === sk
                ? {
                    ...f,
                    value: previewBase.value,
                    displayValue: previewBase.displayValue,
                  }
                : f
            );
            const synced = syncEntitySummary(prev, nextFields);
            entityRef.current = synced;
            return synced;
          });
          if (
            pendingInstantConfirmRef.current.size === 0 &&
            instantConfirmTimerRef.current
          ) {
            clearTimeout(instantConfirmTimerRef.current);
            instantConfirmTimerRef.current = null;
          }
          return;
        }

        // Queue this field edit for coalesced Instant-mode Confirmation Dialog
        pendingInstantConfirmRef.current.set(sk, {
          baseField: previewBase,
          outgoingValue,
          reqSeq,
          writeSeq,
        });

        if (instantConfirmTimerRef.current) {
          clearTimeout(instantConfirmTimerRef.current);
          instantConfirmTimerRef.current = null;
        }

        const activeEl = document.activeElement;
        const isTypingText =
          activeEl instanceof HTMLInputElement &&
          activeEl.type !== "range" &&
          activeEl.type !== "checkbox" &&
          activeEl.type !== "color";
        const delayMs = isTypingText ? 680 : 340;

        const revertInstantEntries = (
          entriesToRevert: Array<{
            sk: string;
            baseField: FieldItem;
            reqSeq: number;
            writeSeq: number;
          }>
        ) => {
          if (entriesToRevert.length === 0) return;
          const mapByStable = new Map<string, FieldItem>();
          for (const item of entriesToRevert) {
            if (entityRequestSeq.current !== item.reqSeq) continue;
            if (instantWriteSeqRef.current[item.sk] !== item.writeSeq) continue;
            delete instantBaseFieldRef.current[item.sk];
            mapByStable.set(item.sk, item.baseField);
          }
          if (mapByStable.size === 0) return;
          setEntity((prev) => {
            if (!prev) return prev;
            const nextFields = prev.fields.map((f) => {
              const orig = mapByStable.get(f.stableKey);
              return orig
                ? { ...f, value: orig.value, displayValue: orig.displayValue }
                : f;
            });
            const synced = syncEntitySummary(prev, nextFields);
            entityRef.current = synced;
            return synced;
          });
        };

        instantConfirmTimerRef.current = setTimeout(() => {
          instantConfirmTimerRef.current = null;
          const snapshot = Array.from(
            pendingInstantConfirmRef.current.entries()
          )
            .map(([entrySk, entry]) => ({ sk: entrySk, ...entry }))
            .filter(
              (entry) =>
                entityRequestSeq.current === entry.reqSeq &&
                instantWriteSeqRef.current[entry.sk] === entry.writeSeq
            );
          pendingInstantConfirmRef.current.clear();
          if (snapshot.length === 0) return;

          const activeEnt = entityRef.current ?? currentEntity;
          const currencySym = getActiveCurrencySymbol();
          const confirmItems = snapshot.map((entry) =>
            buildFieldChangeConfirmItem(
              entry.baseField,
              entry.outgoingValue,
              currencySym,
              entry.sk
            )
          );

          setChangeConfirm({
            eyebrow: "Xác nhận thay đổi",
            modeBadge: "Ghi tức thì",
            entityBadge: getConfirmEntityBadge(activeEnt),
            title:
              snapshot.length === 1
                ? `Xác nhận sửa "${snapshot[0].baseField.name}"`
                : `Xác nhận sửa ${activeEnt.name}`,
            subtitle:
              "Kiểm tra giá trị ban đầu và giá trị sửa trước khi ghi vào RAM FM27. Giá trị gốc tự động sao lưu vào Kho gốc.",
            items: confirmItems,
            onCancel: () => {
              revertInstantEntries(snapshot);
            },
            onConfirm: async (selectedKeys, reporter) => {
              const selectedSet = new Set(selectedKeys);
              const unchecked = snapshot.filter((e) => !selectedSet.has(e.sk));
              const chosen = snapshot.filter((e) => selectedSet.has(e.sk));
              if (unchecked.length > 0) {
                revertInstantEntries(unchecked);
              }
              if (chosen.length === 0) return;

              if (readOnlyModeRef.current) {
                revertInstantEntries(chosen);
                for (const item of chosen) {
                  reporter.setItemStatus(
                    item.sk,
                    "error",
                    "Chế độ Chỉ Đọc đang bật"
                  );
                }
                pushToast(
                  "Chế độ Chỉ Đọc đang bật",
                  "Hãy tắt Chế độ Chỉ Đọc trong Công tắc An toàn (Chẩn đoán) trước khi ghi thay đổi.",
                  "warning"
                );
                return;
              }

              if (!statusRef.current?.ready) {
                revertInstantEntries(chosen);
                for (const item of chosen) {
                  reporter.setItemStatus(
                    item.sk,
                    "error",
                    "Chưa kết nối FM27 / Chưa nạp Save"
                  );
                }
                pushToast(
                  "Chưa kết nối FM27 / Chưa nạp Save",
                  "Hãy mở game FM27 và nạp file save trước khi ghi thay đổi.",
                  "warning"
                );
                return;
              }

              for (const item of chosen) {
                instantInFlightRef.current[item.sk] = true;
              }

              const instantBatchMeta =
                chosen.length >= 2
                  ? {
                      batchId: `editor_${Date.now()}`,
                      batchLabel: `Sửa ${chosen.length} chỉ số · ${activeEnt.name}`,
                    }
                  : undefined;

              await runExclusiveBridgeJob(async () => {
                for (let idx = 0; idx < chosen.length; idx += 1) {
                  const item = chosen[idx];
                  const {
                    sk: itemSk,
                    baseField,
                    outgoingValue: itemVal,
                    reqSeq: itemReqSeq,
                    writeSeq: itemWriteSeq,
                  } = item;
                  const prevVal = baseField.value;
                  reporter.setItemStatus(itemSk, "writing");
                  reporter.setStatusMessage(
                    `Đang ghi ${idx + 1}/${chosen.length} · ${baseField.name}...`
                  );

                  try {
                    if (entityRequestSeq.current !== itemReqSeq) {
                      reporter.setItemStatus(itemSk, "skipped", "Đã chuyển đối tượng");
                      continue;
                    }

                    if (editorScopeDirtyRef.current && entityRef.current) {
                      await refreshOpenEntityIfDirty({
                        allowPendingInstant: true,
                      });
                      if (entityRequestSeq.current !== itemReqSeq) {
                        reporter.setItemStatus(itemSk, "skipped", "Đã chuyển đối tượng");
                        continue;
                      }
                    }

                    const capturedEntity = entityRef.current ?? activeEnt;
                    let liveField =
                      capturedEntity.fields.find(
                        (f) => f.stableKey === itemSk
                      ) ?? baseField;
                    if (liveField.isReadOnly) {
                      throw new Error("Chỉ số hiện ở trạng thái chỉ đọc");
                    }
                    const moneyCheck = validateSafeMoneyValue(
                      liveField.kind,
                      liveField.name,
                      itemVal
                    );
                    if (!moneyCheck.ok) {
                      throw new Error(
                        moneyCheck.error ||
                          "Giá trị tiền vượt ngưỡng an toàn Int32 (±1.9 tỷ)"
                      );
                    }

                    let r: SetFieldResponse | null = null;
                    let evictedOnFirstTry = false;

                    try {
                      r = await bridgeApi.setField(liveField.id, itemVal);
                      if (!r.ok && isSessionEvictedError(r.code, r.error)) {
                        evictedOnFirstTry = true;
                      }
                    } catch (err) {
                      if (isSessionEvictedError(undefined, err)) {
                        evictedOnFirstTry = true;
                      } else {
                        throw err;
                      }
                    }

                    // Auto-recover ONCE on session_evicted / stale field ID
                    if (
                      evictedOnFirstTry &&
                      entityRequestSeq.current === itemReqSeq
                    ) {
                      await refreshOpenEntityIfDirty({
                        force: true,
                        allowPendingInstant: true,
                      });
                      if (
                        entityRequestSeq.current === itemReqSeq &&
                        entityRef.current
                      ) {
                        const retryField = entityRef.current.fields.find(
                          (f) => f.stableKey === itemSk
                        );
                        if (retryField && !retryField.isReadOnly) {
                          liveField = retryField;
                          r = await bridgeApi.setField(retryField.id, itemVal);
                        }
                      }
                    }

                    if (!r || !r.ok) {
                      throw new Error(r?.error || "Ghi dữ liệu thất bại");
                    }

                    const finalVal =
                      r.value !== undefined && r.value !== ""
                        ? r.value
                        : itemVal;
                    const updatedField = applyWrittenFieldState(
                      liveField,
                      finalVal,
                      r.displayValue
                    );

                    // Fix [C5]: ALWAYS record Vault & sync Freeze rules BEFORE returning early on entityRequestSeq!
                    await recordVaultEdits(
                      capturedEntity,
                      [
                        {
                          field: baseField,
                          updatedField,
                          prevValue: prevVal,
                          newValue: updatedField.value,
                        },
                      ],
                      instantBatchMeta
                    );
                    await syncFreezeRulesForCommittedEdits(capturedEntity, [
                      {
                        field: baseField,
                        updatedField,
                        newValue: updatedField.value,
                      },
                    ]);
                    bumpCompareCache();
                    reporter.setItemStatus(
                      itemSk,
                      "saved",
                      formatFieldDisplay(
                        updatedField,
                        updatedField.value,
                        currencySym
                      )
                    );

                    if (entityRequestSeq.current !== itemReqSeq) continue;

                    const isLatestWrite =
                      instantWriteSeqRef.current[itemSk] === itemWriteSeq;

                    if (isLatestWrite) {
                      delete instantBaseFieldRef.current[itemSk];
                      setEntity((prev) => {
                        if (!prev) return prev;
                        const nextFields = prev.fields.map((f) =>
                          f.stableKey === itemSk
                            ? {
                                ...f,
                                value: updatedField.value,
                                displayValue: updatedField.displayValue,
                              }
                            : f
                        );
                        const synced = syncEntitySummary(prev, nextFields);
                        entityRef.current = synced;
                        return synced;
                      });

                      pushToast(
                        `Đã ghi: ${baseField.name}`,
                        `${formatFieldDisplay(
                          baseField,
                          baseField.value,
                          currencySym
                        )} → ${formatFieldDisplay(
                          updatedField,
                          updatedField.value,
                          currencySym
                        )}`,
                        "success"
                      );
                      refreshStatus();
                      if (capturedEntity.kind === "person") {
                        refreshActiveSquadOrStaff();
                      }
                    } else {
                      instantBaseFieldRef.current[itemSk] = updatedField;
                    }
                  } catch (e) {
                    const errMsg = e instanceof Error ? e.message : String(e);
                    reporter.setItemStatus(itemSk, "error", errMsg);
                    if (entityRequestSeq.current !== itemReqSeq) continue;
                    if (instantWriteSeqRef.current[itemSk] !== itemWriteSeq)
                      continue;
                    delete instantBaseFieldRef.current[itemSk];
                    setEntity((prev) => {
                      if (!prev) return prev;
                      const nextFields = prev.fields.map((f) =>
                        f.stableKey === itemSk
                          ? {
                              ...f,
                              value: baseField.value,
                              displayValue: baseField.displayValue,
                            }
                          : f
                      );
                      const synced = syncEntitySummary(prev, nextFields);
                      entityRef.current = synced;
                      return synced;
                    });
                    pushToast(
                      `Lỗi ghi ${baseField.name}`,
                      errMsg,
                      "error"
                    );
                  } finally {
                    if (instantWriteSeqRef.current[itemSk] === itemWriteSeq) {
                      delete instantInFlightRef.current[itemSk];
                    }
                  }
                }
              });
            },
          });
        }, delayMs);
      } else {
        // Pure state update computed outside setDrafts
        const prev = draftsRef.current;
        const next = { ...prev };
        if (
          normalizeComparableValue(field, value) ===
          normalizeComparableValue(field, field.value)
        ) {
          delete next[field.id];
        } else {
          next[field.id] = value;
        }
        commitDraftUpdate(next, true);
      }
    },
    [
      bumpCompareCache,
      commitDraftUpdate,
      getActiveCurrencySymbol,
      pushToast,
      recordVaultEdits,
      refreshActiveSquadOrStaff,
      refreshOpenEntityIfDirty,
      refreshStatus,
      runExclusiveBridgeJob,
      syncFreezeRulesForCommittedEdits,
    ]
  );

  const handleBatchChangeFields = useCallback(
    (changes: Array<{ field: FieldItem; value: string }>) => {
      const currentEntity = entityRef.current;
      if (!currentEntity || changes.length === 0) return;

      const editableChanges = changes.filter((c) => !c.field.isReadOnly);
      if (editableChanges.length === 0) return;

      if (!instantModeRef.current) {
        const prev = draftsRef.current;
        const next = { ...prev };
        for (const { field, value } of editableChanges) {
          if (
            normalizeComparableValue(field, value) ===
            normalizeComparableValue(field, field.value)
          ) {
            delete next[field.id];
          } else {
            next[field.id] = value;
          }
        }
        commitDraftUpdate(next, true);
        return;
      }

      if (!statusRef.current?.ready) {
        pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy kiểm tra kết nối FM27 Bridge trước khi ghi hàng loạt.",
          "warning"
        );
        return;
      }

      // Preserve true original FieldItem before cancelling/rolling back pending instant timers
      const resolvedChanges = editableChanges.map(({ field, value }) => ({
        field: instantBaseFieldRef.current[field.stableKey] ?? field,
        value,
      }));
      clearAllInstantTimers(true);

      // Sanitize & clamp inputs before sending to Bridge
      const sanitizedDiffs: Array<{ field: FieldItem; value: string }> = [];
      for (const { field, value } of resolvedChanges) {
        const sanitized = sanitizeOutgoingFieldValue(field, value);
        if (!sanitized.ok) continue;
        const nextVal = sanitized.value;
        if (
          normalizeComparableValue(field, nextVal) !==
          normalizeComparableValue(field, field.value)
        ) {
          sanitizedDiffs.push({ field, value: nextVal });
        }
      }

      if (sanitizedDiffs.length === 0) return;
      if (applyingRef.current) return;

      const reqSeq = entityRequestSeq.current;
      const currencySym = getActiveCurrencySymbol();
      const confirmItems = sanitizedDiffs.map((d) =>
        buildFieldChangeConfirmItem(
          d.field,
          d.value,
          currencySym,
          d.field.stableKey
        )
      );

      setChangeConfirm({
        eyebrow: "Xác nhận thay đổi",
        modeBadge: "Ghi tức thì",
        entityBadge: getConfirmEntityBadge(currentEntity),
        title: `Xác nhận sửa ${currentEntity.name}`,
        subtitle:
          "Xem trước giá trị ban đầu và giá trị mới trước khi ghi vào FM27. Mọi giá trị gốc đều tự lưu vào Kho gốc.",
        items: confirmItems,
        onConfirm: async (selectedKeys, reporter) => {
          const selectedSet = new Set(selectedKeys);
          const chosenDiffs = sanitizedDiffs.filter((d) =>
            selectedSet.has(d.field.stableKey)
          );
          if (chosenDiffs.length === 0) return;
          if (applyingRef.current) return;

          await runExclusiveBridgeJob(async () => {
            if (entityRequestSeq.current !== reqSeq) return;
            applyingRef.current = true;
            setApplying(true);

            try {
              if (editorScopeDirtyRef.current && entityRef.current) {
                reporter.setStatusMessage("Đang đồng bộ lại phiên dữ liệu FM27...");
                await refreshOpenEntityIfDirty({ allowPendingInstant: true });
              }
              if (entityRequestSeq.current !== reqSeq) return;
              let liveEntity = entityRef.current;
              if (!liveEntity || liveEntity.uid !== currentEntity.uid) return;

              // Re-resolve field IDs in case refreshOpenEntityIfDirty remapped Bridge IDs
              const liveFieldByStable = new Map(
                liveEntity.fields.map((f) => [f.stableKey, f])
              );
              let actualDiffs: Array<{ field: FieldItem; value: string }> = [];
              for (const d of chosenDiffs) {
                const liveF = liveFieldByStable.get(d.field.stableKey) ?? d.field;
                if (liveF.isReadOnly) {
                  reporter.setItemStatus(d.field.stableKey, "skipped", "Trường chỉ đọc");
                  continue;
                }
                if (
                  normalizeComparableValue(liveF, d.value) !==
                  normalizeComparableValue(liveF, liveF.value)
                ) {
                  actualDiffs.push({ field: liveF, value: d.value });
                } else {
                  reporter.setItemStatus(d.field.stableKey, "skipped", "Không thay đổi");
                }
              }
              if (actualDiffs.length === 0) return;

              const makeBatchProgress = (
                diffsList: Array<{ field: FieldItem; value: string }>
              ) => {
                const byId = new Map(diffsList.map((d) => [d.field.id, d]));
                return {
                  onItemStart: (id: string, idx: number, total: number) => {
                    const item = byId.get(id);
                    if (!item) return;
                    reporter.setItemStatus(item.field.stableKey, "writing");
                    reporter.setStatusMessage(
                      `Đang ghi ${idx + 1}/${total} · ${item.field.name}...`
                    );
                  },
                  onItemResult: (r: BatchSetFieldResultItem) => {
                    const item = byId.get(r.id);
                    if (!item) return;
                    if (r.ok) {
                      const finalVal =
                        r.value !== undefined && r.value !== ""
                          ? r.value
                          : item.value;
                      const updated = applyWrittenFieldState(
                        item.field,
                        finalVal,
                        r.displayValue
                      );
                      reporter.setItemStatus(
                        item.field.stableKey,
                        "saved",
                        formatFieldDisplay(updated, updated.value, currencySym)
                      );
                    } else if (isSessionEvictedError(r.code, r.error)) {
                      reporter.setStatusMessage(
                        "Phiên FM27 vừa làm mới · Đang tự kết nối lại..."
                      );
                    } else {
                      reporter.setItemStatus(
                        item.field.stableKey,
                        "error",
                        r.error || "FM27 từ chối ghi chỉ số"
                      );
                    }
                  },
                };
              };

              let res: BatchSetFieldsResponse | null = null;
              let threwSessionEvicted = false;
              try {
                res = await bridgeApi.batchSetFields(
                  actualDiffs.map(({ field, value }) => ({ id: field.id, value })),
                  makeBatchProgress(actualDiffs)
                );
              } catch (err) {
                if (isSessionEvictedError(undefined, err)) {
                  threwSessionEvicted = true;
                } else {
                  throw err;
                }
              }

          const resultByStable = new Map<string, BatchSetFieldResultItem>();
          const needsRetry =
            threwSessionEvicted ||
            (res !== null && batchResponseHasSessionEvicted(res));

          if (res && !needsRetry) {
            const resById = new Map(res.results.map((r) => [r.id, r]));
            for (const { field } of actualDiffs) {
              const r = resById.get(field.id);
              if (r) resultByStable.set(field.stableKey, r);
            }
          } else if (needsRetry) {
            const alreadyDone = new Set<string>();
            if (res) {
              const preById = new Map(res.results.map((r) => [r.id, r]));
              for (const { field } of actualDiffs) {
                const r = preById.get(field.id);
                if (r?.ok) {
                  alreadyDone.add(field.stableKey);
                  resultByStable.set(field.stableKey, r);
                }
              }
            }

            if (entityRequestSeq.current === reqSeq) {
              await refreshOpenEntityIfDirty({
                force: true,
                allowPendingInstant: true,
              });
              if (entityRequestSeq.current === reqSeq && entityRef.current) {
                liveEntity = entityRef.current;
                const freshByStable = new Map(
                  liveEntity.fields.map((f) => [f.stableKey, f])
                );
                const remappedDiffs: Array<{ field: FieldItem; value: string }> =
                  [];
                const retryPayload: Array<{ id: string; value: string }> = [];

                for (const d of actualDiffs) {
                  const freshField = freshByStable.get(d.field.stableKey);
                  if (alreadyDone.has(d.field.stableKey)) {
                    remappedDiffs.push({
                      field: freshField ?? d.field,
                      value: d.value,
                    });
                    continue;
                  }
                  if (freshField && !freshField.isReadOnly) {
                    remappedDiffs.push({ field: freshField, value: d.value });
                    retryPayload.push({ id: freshField.id, value: d.value });
                  } else {
                    remappedDiffs.push(d);
                  }
                }
                actualDiffs = remappedDiffs;

                if (retryPayload.length > 0) {
                  const retryDiffs = actualDiffs.filter(
                    (d) => !alreadyDone.has(d.field.stableKey)
                  );
                  const retryRes = await bridgeApi.batchSetFields(
                    retryPayload,
                    makeBatchProgress(retryDiffs)
                  );
                  const retryById = new Map(
                    retryRes.results.map((r) => [r.id, r])
                  );
                  for (const { field } of actualDiffs) {
                    if (alreadyDone.has(field.stableKey)) continue;
                    const r = retryById.get(field.id);
                    if (r) resultByStable.set(field.stableKey, r);
                  }
                }
              }
            }
          }

          const updatedByStable = new Map<string, FieldItem>();
          const vaultEdits: Array<{
            field: FieldItem;
            updatedField: FieldItem;
            prevValue: string;
            newValue: string;
          }> = [];

          for (const { field, value } of actualDiffs) {
            const r = resultByStable.get(field.stableKey);
            if (r?.ok) {
              const finalVal =
                r.value !== undefined && r.value !== "" ? r.value : value;
              const updatedField = applyWrittenFieldState(
                field,
                finalVal,
                r.displayValue
              );
              updatedByStable.set(field.stableKey, updatedField);
              vaultEdits.push({
                field,
                updatedField,
                prevValue: field.value,
                newValue: updatedField.value,
              });
              reporter.setItemStatus(
                field.stableKey,
                "saved",
                formatFieldDisplay(updatedField, updatedField.value, currencySym)
              );
            } else {
              reporter.setItemStatus(
                field.stableKey,
                "error",
                r?.error || "FM27 không chấp nhận hoặc phiên đã thay đổi"
              );
            }
          }

          // Fix [C5]: ALWAYS record Vault & sync Freeze rules BEFORE entityRequestSeq UI guard
          if (vaultEdits.length > 0) {
            await recordVaultEdits(liveEntity, vaultEdits);
            await syncFreezeRulesForCommittedEdits(liveEntity, vaultEdits);
            bumpCompareCache();
          }

          if (entityRequestSeq.current !== reqSeq) return;

          if (updatedByStable.size > 0) {
            setEntity((prev) => {
              if (!prev) return prev;
              const nextFields = prev.fields.map((f) => {
                const upd = updatedByStable.get(f.stableKey);
                return upd
                  ? { ...f, value: upd.value, displayValue: upd.displayValue }
                  : f;
              });
              const synced = syncEntitySummary(prev, nextFields);
              entityRef.current = synced;
              return synced;
            });
            refreshStatus();
            if (liveEntity.kind === "person") refreshActiveSquadOrStaff();
          }

          const failedCount = actualDiffs.length - updatedByStable.size;
          if (failedCount === 0) {
            pushToast(
              `Đã ghi tức thì ${updatedByStable.size} chỉ số vào FM27`,
              "Giá trị gốc đã tự động sao lưu vào Kho gốc.",
              "success"
            );
          } else {
            pushToast(
              `Ghi thành công ${updatedByStable.size}/${actualDiffs.length} chỉ số`,
              `${failedCount} chỉ số không thể ghi.`,
              "warning"
            );
          }
        } catch (e) {
          if (entityRequestSeq.current !== reqSeq) return;
          pushToast(
            "Lỗi ghi hàng loạt tức thì",
            e instanceof Error ? e.message : String(e),
            "error"
          );
          } finally {
            applyingRef.current = false;
            setApplying(false);
          }
          });
        },
      });
    },
    [
      bumpCompareCache,
      clearAllInstantTimers,
      commitDraftUpdate,
      getActiveCurrencySymbol,
      pushToast,
      recordVaultEdits,
      refreshActiveSquadOrStaff,
      refreshOpenEntityIfDirty,
      refreshStatus,
      runExclusiveBridgeJob,
      syncFreezeRulesForCommittedEdits,
    ]
  );

  const handleDiscardSingleDraft = useCallback(
    (fieldId: string) => {
      const prev = draftsRef.current;
      if (!(fieldId in prev)) return;
      const next = { ...prev };
      delete next[fieldId];
      commitDraftUpdate(next, true);
    },
    [commitDraftUpdate]
  );

  const handleDiscardDrafts = useCallback(() => {
    if (Object.keys(draftsRef.current).length === 0) return;
    commitDraftUpdate({}, true);
  }, [commitDraftUpdate]);

  // Fix [H3]: Guard against Batch Mode in-flight + strip phantom drafts matching live values
  const handleUndoDraft = useCallback(() => {
    if (applyingRef.current) return;
    const stack = [...draftUndoStackRef.current];
    if (stack.length === 0) return;

    const currentEnt = entityRef.current;
    const fieldById = currentEnt
      ? new Map(currentEnt.fields.map((f) => [f.id, f]))
      : null;

    const sanitizeSnapshot = (
      snap: Record<string, string>
    ): Record<string, string> => {
      if (!fieldById) return snap;
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(snap)) {
        const f = fieldById.get(k);
        if (!f || f.isReadOnly) continue;
        if (
          normalizeComparableValue(f, v) ===
          normalizeComparableValue(f, f.value)
        ) {
          continue;
        }
        clean[k] = v;
      }
      return clean;
    };

    let appliedSnapshot: Record<string, string> | null = null;
    while (stack.length > 0) {
      const candidate = sanitizeSnapshot(stack.pop()!);
      if (!areDraftRecordsEqual(candidate, draftsRef.current)) {
        appliedSnapshot = candidate;
        break;
      }
    }

    lastUndoMetaRef.current = null;
    draftUndoStackRef.current = stack;
    setDraftUndoStack(stack);

    if (appliedSnapshot !== null) {
      draftsRef.current = appliedSnapshot;
      setDrafts(appliedSnapshot);
      pushToast("Đã hoàn tác thay đổi nháp (Ctrl+Z)", undefined, "info");
    }
  }, [pushToast]);

  const executeBatchApply = useCallback(
    async (
      selectedIds?: Set<string>,
      progressReporter?: ChangeConfirmProgressReporter
    ) => {
      if (readOnlyModeRef.current) {
        if (progressReporter && selectedIds) {
          for (const key of selectedIds) {
            progressReporter.setItemStatus(
              key,
              "error",
              "Chế độ Chỉ Đọc đang bật"
            );
          }
        }
        pushToast(
          "Chế độ Chỉ Đọc đang bật",
          "Hãy tắt Chế độ Chỉ Đọc trong Công tắc An toàn (Chẩn đoán) trước khi lưu thay đổi.",
          "warning"
        );
        return;
      }
      if (!statusRef.current?.ready) {
        if (progressReporter && selectedIds) {
          for (const key of selectedIds) {
            progressReporter.setItemStatus(
              key,
              "error",
              "Chưa kết nối FM27 / Chưa nạp Save"
            );
          }
        }
        pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy mở game FM27 và nạp file save trước khi áp dụng thay đổi.",
          "warning"
        );
        return;
      }
      if (applyingRef.current) return;

      await runExclusiveBridgeJob(async () => {
        if (applyingRef.current) return;
        const startSeq = entityRequestSeq.current;
        const savedModalKeys = new Set<string>();
        applyingRef.current = true;
        setApplying(true);

        try {
          if (editorScopeDirtyRef.current && entityRef.current) {
            progressReporter?.setStatusMessage(
              "Đang đồng bộ lại phiên dữ liệu FM27..."
            );
            await refreshOpenEntityIfDirty();
          }
          if (entityRequestSeq.current !== startSeq) return;

          let activeEntity = entityRef.current;
          const currentDrafts = draftsRef.current;
          const allEntries = Object.entries(currentDrafts);
          if (!activeEntity || allEntries.length === 0) return;

          const fieldById = new Map(activeEntity.fields.map((f) => [f.id, f]));
          const entries = selectedIds
            ? allEntries.filter(([id]) => {
                if (selectedIds.has(id)) return true;
                const f = fieldById.get(id);
                return Boolean(f && selectedIds.has(f.stableKey));
              })
            : allEntries;
          if (entries.length === 0) return;

          const currencySym = getActiveCurrencySymbol();
          let validEdits: Array<{
            id: string;
            stableKey: string;
            submittedDraft: string;
            sanitizedValue: string;
            field: FieldItem;
          }> = [];
          const invalidNames: string[] = [];
          const noopEntries: Array<{
            id: string;
            stableKey?: string;
            submittedDraft: string;
          }> = [];

          for (const [id, draftedVal] of entries) {
            const f = fieldById.get(id);
            if (!f || f.isReadOnly) {
              if (f) {
                progressReporter?.setItemStatus(
                  f.stableKey,
                  "skipped",
                  "Trường chỉ đọc"
                );
              }
              noopEntries.push({
                id,
                stableKey: f?.stableKey,
                submittedDraft: draftedVal,
              });
              continue;
            }
            const sanitized = sanitizeOutgoingFieldValue(f, draftedVal);
            if (!sanitized.ok) {
              invalidNames.push(f.name);
              progressReporter?.setItemStatus(
                f.stableKey,
                "error",
                "Giá trị nhập không hợp lệ"
              );
              continue;
            }
          const sanitizedValue = sanitized.value;
          const moneyCheck = validateSafeMoneyValue(
            f.kind,
            f.name,
            sanitizedValue
          );
          if (!moneyCheck.ok) {
            invalidNames.push(f.name);
            progressReporter?.setItemStatus(
              f.stableKey,
              "error",
              moneyCheck.error ||
                "Vượt ngưỡng an toàn tài chính Int32 (±1.9 tỷ)"
            );
            continue;
          }

          if (
            normalizeComparableValue(f, sanitizedValue) ===
            normalizeComparableValue(f, f.value)
          ) {
            progressReporter?.setItemStatus(
              f.stableKey,
              "skipped",
              "Không thay đổi"
            );
            noopEntries.push({
              id,
              stableKey: f.stableKey,
              submittedDraft: draftedVal,
            });
            continue;
          }

          validEdits.push({
            id,
            stableKey: f.stableKey,
            submittedDraft: draftedVal,
            sanitizedValue,
            field: f,
          });
        }

        if (validEdits.length === 0) {
          if (noopEntries.length > 0) {
            const nextDrafts = { ...draftsRef.current };
            const clearedIds: string[] = [];
            for (const item of noopEntries) {
              if (nextDrafts[item.id] === item.submittedDraft) {
                delete nextDrafts[item.id];
                clearedIds.push(item.id);
              }
            }
            draftsRef.current = nextDrafts;
            setDrafts(nextDrafts);
            pruneFieldIdsFromUndoStack(clearedIds);
          }
          if (invalidNames.length > 0) {
            pushToast(
              `Bỏ qua ${invalidNames.length} giá trị không hợp lệ`,
              invalidNames.slice(0, 3).join(", "),
              "warning"
            );
          }
          return;
        }

        const makeDraftBatchProgress = (editsList: typeof validEdits) => {
          if (!progressReporter) return undefined;
          const byId = new Map(editsList.map((e) => [e.id, e]));
          return {
            onItemStart: (id: string, idx: number, total: number) => {
              const item = byId.get(id);
              if (!item) return;
              progressReporter.setItemStatus(item.stableKey, "writing");
              progressReporter.setStatusMessage(
                `Đang ghi ${idx + 1}/${total} · ${item.field.name}...`
              );
            },
            onItemResult: (r: BatchSetFieldResultItem) => {
              const item = byId.get(r.id);
              if (!item) return;
              if (r.ok) {
                const finalVal =
                  r.value !== undefined && r.value !== ""
                    ? r.value
                    : item.sanitizedValue;
                const updated = applyWrittenFieldState(
                  item.field,
                  finalVal,
                  r.displayValue
                );
                savedModalKeys.add(item.stableKey);
                progressReporter.setItemStatus(
                  item.stableKey,
                  "saved",
                  formatFieldDisplay(updated, updated.value, currencySym)
                );
              } else if (isSessionEvictedError(r.code, r.error)) {
                progressReporter.setStatusMessage(
                  "Phiên FM27 vừa làm mới · Đang tự kết nối lại và ghi tiếp..."
                );
              } else {
                progressReporter.setItemStatus(
                  item.stableKey,
                  "error",
                  r.error || "FM27 từ chối ghi chỉ số"
                );
              }
            },
          };
        };

        let res: BatchSetFieldsResponse | null = null;
        let threwSessionEvicted = false;
        try {
          res = await bridgeApi.batchSetFields(
            validEdits.map((e) => ({ id: e.id, value: e.sanitizedValue })),
            makeDraftBatchProgress(validEdits)
          );
        } catch (err) {
          if (isSessionEvictedError(undefined, err)) {
            threwSessionEvicted = true;
          } else {
            throw err;
          }
        }

        // Fix [C3]: Auto-recover ONCE on session_evicted by reloading & remapping field IDs by stableKey
        const resultByStable = new Map<string, BatchSetFieldResultItem>();
        const needsRetry =
          threwSessionEvicted ||
          (res !== null && batchResponseHasSessionEvicted(res));

        if (res && !needsRetry) {
          const resById = new Map(res.results.map((r) => [r.id, r]));
          for (const item of validEdits) {
            const r = resById.get(item.id);
            if (r) resultByStable.set(item.stableKey, r);
          }
        } else if (needsRetry) {
          const alreadyDone = new Set<string>();
          if (res) {
            const preById = new Map(res.results.map((r) => [r.id, r]));
            for (const item of validEdits) {
              const r = preById.get(item.id);
              if (r?.ok) {
                alreadyDone.add(item.stableKey);
                resultByStable.set(item.stableKey, r);
              }
            }
          }

          if (entityRequestSeq.current === startSeq) {
            await refreshOpenEntityIfDirty({ force: true });
            if (entityRequestSeq.current === startSeq && entityRef.current) {
              activeEntity = entityRef.current;
              const freshByStable = new Map(
                activeEntity.fields.map((f) => [f.stableKey, f])
              );
              const remappedEdits: typeof validEdits = [];
              const retryPayload: Array<{ id: string; value: string }> = [];

              for (const item of validEdits) {
                const freshField = freshByStable.get(item.stableKey);
                if (alreadyDone.has(item.stableKey)) {
                  remappedEdits.push({
                    ...item,
                    id: freshField?.id ?? item.id,
                    field: freshField ?? item.field,
                  });
                  continue;
                }
                if (freshField && !freshField.isReadOnly) {
                  remappedEdits.push({
                    ...item,
                    id: freshField.id,
                    field: freshField,
                  });
                  retryPayload.push({
                    id: freshField.id,
                    value: item.sanitizedValue,
                  });
                } else {
                  remappedEdits.push(item);
                }
              }
              validEdits = remappedEdits;

              if (retryPayload.length > 0) {
                const retryEdits = validEdits.filter(
                  (e) => !alreadyDone.has(e.stableKey)
                );
                const retryRes = await bridgeApi.batchSetFields(
                  retryPayload,
                  makeDraftBatchProgress(retryEdits)
                );
                const retryById = new Map(
                  retryRes.results.map((r) => [r.id, r])
                );
                for (const item of validEdits) {
                  if (alreadyDone.has(item.stableKey)) continue;
                  const r = retryById.get(item.id);
                  if (r) resultByStable.set(item.stableKey, r);
                }
              }
            }
          }
        }

        const succeededById = new Map<
          string,
          { updatedField: FieldItem; submittedDraft: string }
        >();
        const succeededByStable = new Map<string, FieldItem>();
        const failedNames: string[] = [];
        const vaultEdits: Array<{
          field: FieldItem;
          updatedField: FieldItem;
          prevValue: string;
          newValue: string;
        }> = [];

        for (const item of validEdits) {
          const r = resultByStable.get(item.stableKey);
          if (r?.ok) {
            const finalVal =
              r.value !== undefined && r.value !== ""
                ? r.value
                : item.sanitizedValue;
            const updatedField = applyWrittenFieldState(
              item.field,
              finalVal,
              r.displayValue
            );
            succeededById.set(item.id, {
              updatedField,
              submittedDraft: item.submittedDraft,
            });
            succeededByStable.set(item.stableKey, updatedField);
            vaultEdits.push({
              field: item.field,
              updatedField,
              prevValue: item.field.value,
              newValue: updatedField.value,
            });
          } else {
            failedNames.push(item.field.name);
            progressReporter?.setItemStatus(
              item.stableKey,
              "error",
              r?.error || "FM27 không chấp nhận hoặc phiên đã thay đổi"
            );
          }
        }

        // Fix [C5]: ALWAYS record Vault & sync Freeze rules BEFORE checking entityRequestSeq!
        if (vaultEdits.length > 0) {
          const editorBatchMeta =
            vaultEdits.length >= 2
              ? {
                  batchId: `editor_${Date.now()}`,
                  batchLabel: `Sửa ${vaultEdits.length} chỉ số · ${activeEntity.name}`,
                }
              : undefined;
          await recordVaultEdits(activeEntity, vaultEdits, editorBatchMeta);
          await syncFreezeRulesForCommittedEdits(activeEntity, vaultEdits);
          bumpCompareCache();
        }

        if (entityRequestSeq.current !== startSeq) return;

        // Update entity fields + displayValue + summary ONLY for succeeded items
        let updatedEntityFields = activeEntity.fields;
        if (succeededByStable.size > 0) {
          updatedEntityFields = activeEntity.fields.map((f) => {
            const upd = succeededByStable.get(f.stableKey);
            return upd
              ? { ...f, value: upd.value, displayValue: upd.displayValue }
              : f;
          });
          const syncedEntity = syncEntitySummary(
            activeEntity,
            updatedEntityFields
          );
          entityRef.current = syncedEntity;
          setEntity(syncedEntity);
        }

        // ONLY delete prev[id] if prev[id] === submittedValue (preserves edits made while in flight!)
        const nextDrafts = { ...draftsRef.current };
        const freshIdByStable = new Map(
          updatedEntityFields.map((f) => [f.stableKey, f.id])
        );
        for (const [id, info] of succeededById.entries()) {
          if (nextDrafts[id] === info.submittedDraft) {
            delete nextDrafts[id];
          }
        }
        for (const noop of noopEntries) {
          const curId =
            (noop.stableKey ? freshIdByStable.get(noop.stableKey) : undefined) ??
            noop.id;
          if (nextDrafts[curId] === noop.submittedDraft) {
            delete nextDrafts[curId];
          }
        }
        draftsRef.current = nextDrafts;
        setDrafts(nextDrafts);
        lastUndoMetaRef.current = null;

        // Fix [H3]: Sanitize remaining draftUndoStack snapshots against newly committed entity values
        if (Object.keys(nextDrafts).length === 0) {
          draftUndoStackRef.current = [];
          setDraftUndoStack([]);
        } else {
          sanitizeUndoStackAgainstEntity(updatedEntityFields, nextDrafts);
        }

        const totalProblems = failedNames.length + invalidNames.length;
        if (totalProblems === 0) {
          pushToast(
            `Đã ghi ${succeededByStable.size}/${validEdits.length} thay đổi vào FM27`,
            "Giá trị gốc đã tự động lưu vào Kho gốc.",
            "success"
          );
        } else if (succeededByStable.size > 0) {
          const detailParts: string[] = [];
          if (invalidNames.length > 0) {
            detailParts.push(
              `Bỏ qua ${invalidNames.length} giá trị trống/lỗi (${invalidNames
                .slice(0, 2)
                .join(", ")})`
            );
          }
          if (failedNames.length > 0) {
            detailParts.push(
              `${failedNames.length} mục lỗi giữ lại (${failedNames
                .slice(0, 2)
                .join(", ")})`
            );
          }
          pushToast(
            `Đã ghi ${succeededByStable.size}/${entries.length} thay đổi`,
            detailParts.join(" · "),
            "warning"
          );
        } else {
          pushToast(
            `Ghi thất bại ${failedNames.length} thay đổi`,
            failedNames.slice(0, 3).join(", "),
            "error"
          );
        }

        refreshStatus();
        refreshActiveSquadOrStaff();
      } catch (e) {
        if (progressReporter && selectedIds) {
          const errMsg = e instanceof Error ? e.message : String(e);
          progressReporter.setStatusMessage(errMsg);
          for (const key of selectedIds) {
            if (!savedModalKeys.has(key)) {
              progressReporter.setItemStatus(key, "error", errMsg);
            }
          }
        }
        if (entityRequestSeq.current !== startSeq) return;
        pushToast(
          "Lỗi ghi hàng loạt",
          e instanceof Error ? e.message : String(e),
          "error"
        );
      } finally {
        applyingRef.current = false;
        setApplying(false);
      }
      });
    },
    [
      bumpCompareCache,
      getActiveCurrencySymbol,
      pruneFieldIdsFromUndoStack,
      pushToast,
      recordVaultEdits,
      refreshActiveSquadOrStaff,
      refreshOpenEntityIfDirty,
      refreshStatus,
      runExclusiveBridgeJob,
      sanitizeUndoStackAgainstEntity,
      syncFreezeRulesForCommittedEdits,
    ]
  );

  const handleApplyBatch = useCallback(async () => {
    if (!statusRef.current?.ready) {
      pushToast(
        "Chưa kết nối FM27 / Chưa nạp Save",
        "Hãy mở game FM27 và nạp file save trước khi áp dụng thay đổi.",
        "warning"
      );
      return;
    }
    if (applyingRef.current) return;

    const activeEntity = entityRef.current;
    const currentDrafts = draftsRef.current;
    const entries = Object.entries(currentDrafts);
    if (!activeEntity || entries.length === 0) return;

    const fieldById = new Map(activeEntity.fields.map((f) => [f.id, f]));
    const currencySym = getActiveCurrencySymbol();
    const previewItems: ChangeConfirmItem[] = [];
    const invalidNames: string[] = [];

    for (const [id, draftedVal] of entries) {
      const f = fieldById.get(id);
      if (!f || f.isReadOnly) continue;
      const sanitized = sanitizeOutgoingFieldValue(f, draftedVal);
      if (!sanitized.ok) {
        invalidNames.push(f.name);
        continue;
      }
      if (
        normalizeComparableValue(f, sanitized.value) ===
        normalizeComparableValue(f, f.value)
      ) {
        continue;
      }
      previewItems.push(
        buildFieldChangeConfirmItem(f, sanitized.value, currencySym, f.stableKey)
      );
    }

    if (previewItems.length === 0) {
      await executeBatchApply();
      return;
    }

    const origValueById = new Map<string, string>();
    for (const f of activeEntity.fields) {
      origValueById.set(f.id, f.value);
    }

    setChangeConfirm({
      eyebrow: "Xác nhận thay đổi",
      modeBadge: "Ghi hàng loạt",
      entityBadge: getConfirmEntityBadge(activeEntity),
      title: `Áp dụng thay đổi cho ${activeEntity.name}`,
      subtitle:
        "Kiểm tra giá trị ban đầu và giá trị sửa trước khi ghi vào FM27. Mọi giá trị gốc sẽ tự lưu vào Kho gốc.",
      note:
        invalidNames.length > 0
          ? `Bỏ qua ${invalidNames.length} ô giá trị chưa hợp lệ: ${invalidNames
              .slice(0, 3)
              .join(", ")}.`
          : undefined,
      items: previewItems,
      onConfirm: async (selectedIds, reporter) => {
        await executeBatchApply(new Set(selectedIds), reporter);
      },
      onRollbackSaved: async (savedIds, reporter) => {
        const revertEdits = savedIds
          .map((id) => {
            const orig = origValueById.get(id);
            return orig !== undefined ? { id, value: orig } : null;
          })
          .filter((x): x is { id: string; value: string } => x !== null);
        if (revertEdits.length === 0) return;
        reporter.setStatusMessage(
          `Đang hoàn tác ${revertEdits.length} chỉ số vừa ghi...`
        );
        const res = await bridgeApi.batchSetFields(revertEdits);
        const revertedMap = new Map<string, { value: string; displayValue: string }>();
        for (const r of res.results) {
          if (r.ok) {
            const origF = fieldById.get(r.id);
            revertedMap.set(r.id, {
              value: r.value ?? origValueById.get(r.id) ?? "",
              displayValue: r.displayValue ?? origF?.displayValue ?? r.value ?? "",
            });
            reporter.setItemStatus(r.id, "skipped", "Đã hoàn tác về gốc");
          }
        }
        if (revertedMap.size > 0) {
          setEntity((prev) =>
            prev
              ? {
                  ...prev,
                  fields: prev.fields.map((f) => {
                    const rev = revertedMap.get(f.id);
                    return rev
                      ? { ...f, value: rev.value, displayValue: rev.displayValue }
                      : f;
                  }),
                }
              : prev
          );
          pushToast(
            `Đã hoàn tác ${revertedMap.size}/${revertEdits.length} chỉ số vừa ghi`,
            "Giá trị đã trả về nguyên bản trước khi sửa.",
            "info"
          );
        }
      },
    });
  }, [executeBatchApply, getActiveCurrencySymbol, pushToast]);

  const handleToggleInstantMode = useCallback(() => {
    const pendingCount = Object.keys(draftsRef.current).length;
    if (!instantModeRef.current && pendingCount > 0) {
      pushToast(
        `Hãy Áp dụng hoặc Hủy ${pendingCount} thay đổi trước khi đổi chế độ`,
        "Bấm Áp dụng (Ctrl+S) hoặc Hủy trên thanh lưu phía dưới trước khi bật Ghi tức thì.",
        "warning"
      );
      return;
    }

    const next = !instantModeRef.current;
    // When toggling Instant Mode OFF, rollback any unsubmitted optimistic entity edits
    clearAllInstantTimers(!next);
    instantModeRef.current = next;
    setInstantMode(next);
    pushToast(
      next ? "Đã bật chế độ Ghi tức thì" : "Đã chuyển sang chế độ Ghi hàng loạt",
      next
        ? "Mọi chỉnh sửa sẽ đồng bộ trực tiếp xuống FM27 sau 220ms."
        : "Các thay đổi sẽ được gom nháp cho đến khi bạn bấm Áp dụng (Ctrl+S).",
      "info"
    );
  }, [clearAllInstantTimers, pushToast]);

  // =========================================================================
  // Quick Actions, Interop Events, Transfer Move & Bridge v3.0 Handlers
  // =========================================================================

  // Fix [M8]: Guard statusRef.ready, capture entity metadata pre-await, refresh open entity on target==="ref"
  const handleRunQuickAction = useCallback(
    async (
      action: string,
      target: string,
      label: string,
      refKey?: string,
      rethrow = false,
      options?: { canonical?: boolean; choiceIndex?: number },
      payload?: string | number | boolean | Record<string, unknown>
    ): Promise<void> => {
      if (!statusRef.current?.ready) {
        const msg = "Hãy mở game FM27 và nạp file save trước khi thực thi lệnh.";
        pushToast("Chưa kết nối FM27 / Chưa nạp Save", msg, "warning");
        if (rethrow) throw new Error(msg);
        return;
      }

      const capturedOpenEnt = entityRef.current;
      const capturedEntityName =
        target === "ref"
          ? capturedOpenEnt?.name || "Đối tượng hiện tại"
          : target === "manager"
          ? statusRef.current?.manager?.name || "HLV của bạn"
          : statusRef.current?.club?.name || "CLB của bạn";
      const capturedEntityUid =
        target === "ref"
          ? capturedOpenEnt?.uid
          : target === "manager"
          ? statusRef.current?.manager?.uid
          : statusRef.current?.club?.uid;

      try {
        await runExclusiveBridgeJob(async () => {
          const res = await bridgeApi.runAction(
            action,
            target,
            refKey,
            payload,
            options
          );
          if (!res.ok) throw new Error(res.error || "Action failed");

          await hydrationPromiseRef.current;

          const entry: ActionLogEntry = {
            id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            saveGuid: getActiveSaveGuid(),
            action,
            label,
            target,
            entityName: capturedEntityName,
            entityUid: capturedEntityUid,
            timestamp: new Date().toISOString(),
          };
          const nextLog = [entry, ...actionLogRef.current].slice(0, 200);
          actionLogRef.current = nextLog;
          setActionLog(nextLog);
          desktopApi.saveActionLog(nextLog).catch(() => {});

          bumpCompareCache();
          pushToast(`Đã thực thi: ${label}`, `ActionID: ${action}`, "success");

          if (
            target === "ref" &&
            entityRef.current &&
            (!capturedEntityUid || entityRef.current.uid === capturedEntityUid)
          ) {
            if (
              Object.keys(draftsRef.current).length === 0 &&
              Object.keys(instantTimers.current).length === 0
            ) {
              editorScopeDirtyRef.current = true;
              await refreshOpenEntityIfDirty();
            } else {
              editorScopeDirtyRef.current = true;
            }
          }

          if (target === "team" || target === "ref" || target === "club") {
            await new Promise((resolve) => setTimeout(resolve, 320));
            refreshStatus();
            await refreshActiveSquadOrStaff();
            if (
              activeTeamScopeRef.current.scope !== "first" ||
              (activeTeamScopeRef.current.teamIndex ?? 0) !== 0
            ) {
              void refreshFirstTeamSquadBackground();
            }
            void refreshClubAudit(true);
          } else {
            refreshStatus();
          }
        });
      } catch (e) {
        pushToast(
          `Lỗi thực thi ${label}`,
          e instanceof Error ? e.message : String(e),
          "error"
        );
        if (rethrow) throw e;
      }
    },
    [
      bumpCompareCache,
      getActiveSaveGuid,
      pushToast,
      refreshActiveSquadOrStaff,
      refreshClubAudit,
      refreshFirstTeamSquadBackground,
      refreshOpenEntityIfDirty,
      refreshStatus,
      runExclusiveBridgeJob,
    ]
  );

  // Bridge v3.0: Generic Interop Events (/api/event)
  const handleRunEvent = useCallback(
    async (
      event: string,
      label: string,
      target: string,
      refKey?: string,
      payload?: string,
      payloadType?: "string" | "int" | "bool",
      rethrow = false
    ): Promise<void> => {
      if (!statusRef.current?.ready) {
        const msg =
          "Hãy mở game FM27 và nạp file save trước khi gửi sự kiện Interop.";
        pushToast("Chưa kết nối FM27 / Chưa nạp Save", msg, "warning");
        if (rethrow) throw new Error(msg);
        return;
      }

      const capturedOpenEnt = entityRef.current;
      const capturedEntityName =
        target === "ref"
          ? capturedOpenEnt?.name || "Đối tượng hiện tại"
          : target === "manager"
          ? statusRef.current?.manager?.name || "HLV của bạn"
          : target === "game"
          ? "Hệ thống FM27"
          : statusRef.current?.club?.name || "CLB của bạn";
      const capturedEntityUid =
        target === "ref"
          ? capturedOpenEnt?.uid
          : target === "manager"
          ? statusRef.current?.manager?.uid
          : target === "game"
          ? undefined
          : statusRef.current?.club?.uid;

      try {
        await runExclusiveBridgeJob(async () => {
          const res = await bridgeApi.runEvent(
            event,
            target,
            refKey,
            payload,
            payloadType
          );
          if (!res.ok) throw new Error(res.error || "Thực thi sự kiện thất bại");

          await hydrationPromiseRef.current;

          const entry: ActionLogEntry = {
            id: `evt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            saveGuid: getActiveSaveGuid(),
            action: event,
            label,
            target,
            entityName: capturedEntityName,
            entityUid: capturedEntityUid,
            timestamp: new Date().toISOString(),
          };
          const nextLog = [entry, ...actionLogRef.current].slice(0, 200);
          actionLogRef.current = nextLog;
          setActionLog(nextLog);
          desktopApi.saveActionLog(nextLog).catch(() => {});

          bumpCompareCache();
          pushToast(
            `Đã thực thi: ${label}`,
            res.message || `Event: ${event}`,
            "success"
          );

          if (
            target === "ref" &&
            entityRef.current &&
            (!capturedEntityUid || entityRef.current.uid === capturedEntityUid)
          ) {
            if (
              Object.keys(draftsRef.current).length === 0 &&
              Object.keys(instantTimers.current).length === 0
            ) {
              editorScopeDirtyRef.current = true;
              await refreshOpenEntityIfDirty();
            } else {
              editorScopeDirtyRef.current = true;
            }
          }

          if (target === "team" || target === "ref" || target === "club") {
            await new Promise((resolve) => setTimeout(resolve, 320));
            refreshStatus();
            await refreshActiveSquadOrStaff();
            if (
              activeTeamScopeRef.current.scope !== "first" ||
              (activeTeamScopeRef.current.teamIndex ?? 0) !== 0
            ) {
              void refreshFirstTeamSquadBackground();
            }
            void refreshClubAudit(true);
          } else {
            refreshStatus();
          }
        });
      } catch (e) {
        pushToast(
          `Lỗi thực thi ${label}`,
          e instanceof Error ? e.message : String(e),
          "error"
        );
        if (rethrow) throw e;
      }
    },
    [
      bumpCompareCache,
      getActiveSaveGuid,
      pushToast,
      refreshActiveSquadOrStaff,
      refreshClubAudit,
      refreshFirstTeamSquadBackground,
      refreshOpenEntityIfDirty,
      refreshStatus,
      runExclusiveBridgeJob,
    ]
  );

  // Bridge v3.0: Transfer / Move Person to ANY Club (/api/move)
  const handleMovePerson = useCallback(
    async (req: MovePersonRequest): Promise<boolean> => {
      if (!statusRef.current?.ready) {
        const msg = "Chưa kết nối FM27 / Chưa nạp Save.";
        pushToast("Không thể chuyển nhượng", msg, "warning");
        return false;
      }

      const capturedOpenEnt = entityRef.current;
      const label =
        req.mode === "loan"
          ? "Cho mượn sang CLB khác"
          : "Chuyển nhượng sang CLB khác";

      return runExclusiveBridgeJob(async () => {
        try {
          const res = await bridgeApi.movePerson(req);
          if (!res.ok) {
            const errMsg = res.error || "Bridge từ chối chuyển nhượng.";
            pushToast("Chuyển nhượng thất bại", errMsg, "error");
            return false;
          }

          await hydrationPromiseRef.current;

          const entry: ActionLogEntry = {
            id: `mov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            saveGuid: getActiveSaveGuid(),
            action:
              req.mode === "loan" ? "MovePersonLoan" : "MovePersonPermanent",
            label,
            target: "ref",
            entityName: capturedOpenEnt?.name || req.personRefKey,
            entityUid: capturedOpenEnt?.uid,
            timestamp: new Date().toISOString(),
          };
          const nextLog = [entry, ...actionLogRef.current].slice(0, 200);
          actionLogRef.current = nextLog;
          setActionLog(nextLog);
          desktopApi.saveActionLog(nextLog).catch(() => {});

          bumpCompareCache();
          pushToast(
            `${label} thành công`,
            res.message || capturedOpenEnt?.name,
            "success"
          );

          if (
            entityRef.current &&
            (entityRef.current.refKey === req.personRefKey ||
              (capturedOpenEnt && entityRef.current.uid === capturedOpenEnt.uid))
          ) {
            if (
              Object.keys(draftsRef.current).length === 0 &&
              Object.keys(instantTimers.current).length === 0
            ) {
              editorScopeDirtyRef.current = true;
              await refreshOpenEntityIfDirty();
            } else {
              editorScopeDirtyRef.current = true;
            }
          }

          refreshStatus();
          refreshActiveSquadOrStaff();
          if (
            activeTeamScopeRef.current.scope !== "first" ||
            (activeTeamScopeRef.current.teamIndex ?? 0) !== 0
          ) {
            void refreshFirstTeamSquadBackground();
          }
          return true;
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          pushToast("Lỗi chuyển nhượng", errMsg, "error");
          return false;
        }
      });
    },
    [
      bumpCompareCache,
      getActiveSaveGuid,
      pushToast,
      refreshActiveSquadOrStaff,
      refreshFirstTeamSquadBackground,
      refreshOpenEntityIfDirty,
      refreshStatus,
      runExclusiveBridgeJob,
    ]
  );

  // Bridge v3.0: Scope-aware Global Search (/api/search + direct /api/db-search)
  // Supports cancellable retries across FM27's post-IGE game.Search blackout & relevance ranking
  // so fuzzy clubs (Hamar/Damac) never crowd out exact player hits like "Lamine Yamal".
  const handleGlobalSearch = useCallback(
    async (
      q: string,
      options?: QuickSearchOptions
    ): Promise<GlobalSearchResult[]> => {
      const trimmed = q.trim();
      if (!trimmed) return [];
      if (!statusRef.current?.ready) {
        throw new Error("Chưa kết nối FM27 đang chạy.");
      }

      const scope = options?.scope ?? "all";
      const shouldAbort = options?.shouldAbort;

      const formatSearchError = (raw?: string): string => {
        const msg = (raw || "").trim();
        if (/404|not found|unknown/i.test(msg)) {
          return "Tìm kiếm toàn cầu cần Bridge v3.0.0+ (FM27StudioBridge.dll).";
        }
        if (isTransientSearchUnavailableError(msg)) {
          return "FM27 đang bận đồng bộ Trình sửa — hãy thử lại ngay.";
        }
        return msg || "Tìm kiếm toàn cầu thất bại.";
      };

      try {
        // Fast 1-call scoped DB search for Person / Club tabs (avoids club-flooding & halves latency!)
        if ((scope === "person" || scope === "club") && trimmed.length >= 2) {
          const tableType = scope === "person" ? 1 : 3;
          const kind: EntityKind = scope === "person" ? "person" : "club";
          try {
            const dbRes = await bridgeApi.searchDbRecords(
              tableType,
              trimmed,
              30,
              shouldAbort
            );
            if (dbRes.ok) {
              const mapped: GlobalSearchResult[] = dbRes.results
                .filter((r) => Boolean(r.refKey))
                .map((r) => ({
                  refKey: r.refKey,
                  uid: r.uid,
                  name: r.name,
                  kind,
                  category: kind,
                  dbType: r.tableType,
                  isFemale: r.isFemale,
                }));
              return rankAndFilterGlobalSearchResults(
                mapped,
                trimmed,
                scope,
                30
              );
            }
            if (!/404|not found|unknown/i.test(dbRes.error || "")) {
              throw new Error(formatSearchError(dbRes.error));
            }
          } catch (dbErr) {
            if (isEntityLoadAbortedError(dbErr)) throw dbErr;
            const dbMsg = dbErr instanceof Error ? dbErr.message : String(dbErr);
            if (!/404|not found|unknown/i.test(dbMsg)) {
              throw dbErr instanceof Error
                ? dbErr
                : new Error(formatSearchError(dbMsg));
            }
            // Fall through to /api/search only on older Bridge without /api/db-search
          }
        }

        const res = await bridgeApi.globalSearch(trimmed, 60, shouldAbort);
        if (!res.ok) {
          throw new Error(formatSearchError(res.error));
        }
        const base = res.results;
        const personCount = base.filter((r) => r.kind === "person").length;
        if (scope !== "club" && personCount < 5 && trimmed.length >= 2) {
          try {
            const pRes = await bridgeApi.searchDbRecords(
              1,
              trimmed,
              25,
              shouldAbort
            );
            if (pRes.ok && pRes.results.length > 0) {
              const seen = new Set<string>(
                base.map((r) => r.refKey || `uid:${r.uid}`)
              );
              const extraPeople: GlobalSearchResult[] = [];
              for (const p of pRes.results) {
                const k = p.refKey || `uid:${p.uid}`;
                if (!p.refKey || seen.has(k)) continue;
                seen.add(k);
                extraPeople.push({
                  refKey: p.refKey,
                  uid: p.uid,
                  name: p.name,
                  kind: "person",
                  category: "person",
                  dbType: p.tableType,
                  isFemale: p.isFemale,
                });
              }
              if (extraPeople.length > 0) {
                return rankAndFilterGlobalSearchResults(
                  [...extraPeople, ...base],
                  trimmed,
                  scope,
                  80
                );
              }
            } else if (
              !pRes.ok &&
              personCount === 0 &&
              isTransientSearchUnavailableError(pRes.error) &&
              !base.some((r) => matchesQuery(r.name, trimmed))
            ) {
              throw new Error(formatSearchError(pRes.error));
            }
          } catch (pErr) {
            if (isEntityLoadAbortedError(pErr)) throw pErr;
            const pMsg = pErr instanceof Error ? pErr.message : String(pErr);
            if (
              personCount === 0 &&
              (isTransientSearchUnavailableError(pMsg) ||
                /đang bận đồng bộ/i.test(pMsg)) &&
              !base.some((r) => matchesQuery(r.name, trimmed))
            ) {
              throw pErr instanceof Error
                ? pErr
                : new Error(formatSearchError(pMsg));
            }
            // Older bridge without /api/db-search — keep /api/search results cleanly
          }
        }
        return rankAndFilterGlobalSearchResults(base, trimmed, scope, 80);
      } catch (e) {
        if (isEntityLoadAbortedError(e)) throw e;
        const msg = e instanceof Error ? e.message : String(e);
        throw e instanceof Error ? e : new Error(formatSearchError(msg));
      }
    },
    []
  );

  // Direct PersonList search for CompareView (prevents clubs like C-Osaka/Hamar crowding out Saka/Yamal)
  const handleSearchComparePlayers = useCallback(
    async (q: string): Promise<GlobalSearchResult[]> =>
      handleGlobalSearch(q, { scope: "person" }),
    [handleGlobalSearch]
  );

  // Bridge v3.0: Field Meta Dropdown Options (/api/field/meta)
  const handleLoadFieldMeta = useCallback(
    async (fieldId: string): Promise<FieldMetaResponse> => {
      const emptyMeta = (error?: string): FieldMetaResponse => ({
        ok: false,
        id: fieldId,
        options: [],
        error,
      });
      if (!statusRef.current?.ready || !fieldId) {
        return emptyMeta("Chưa kết nối FM27 Bridge");
      }
      const targetStableKey = entityRef.current?.fields.find(
        (f) => f.id === fieldId
      )?.stableKey;
      const startSeq = entityRequestSeq.current;

      return runExclusiveBridgeJob(async () => {
        if (entityRequestSeq.current !== startSeq) {
          return emptyMeta("Phiên Editor đã đổi đối tượng");
        }
        try {
          if (editorScopeDirtyRef.current && entityRef.current) {
            await refreshOpenEntityIfDirty({ allowPendingInstant: true });
          }
          if (entityRequestSeq.current !== startSeq) {
            return emptyMeta("Phiên Editor đã đổi đối tượng");
          }
          const liveId =
            (targetStableKey
              ? entityRef.current?.fields.find(
                  (f) => f.stableKey === targetStableKey
                )?.id
              : undefined) ?? fieldId;

          let res = await bridgeApi.getFieldMeta(liveId);
          if (
            !res.ok &&
            isSessionEvictedError(res.code, res.error) &&
            targetStableKey &&
            entityRef.current
          ) {
            await refreshOpenEntityIfDirty({
              force: true,
              allowPendingInstant: true,
            });
            if (entityRequestSeq.current !== startSeq) {
              return emptyMeta("Phiên Editor đã đổi đối tượng");
            }
            const retryId = entityRef.current?.fields.find(
              (f) => f.stableKey === targetStableKey
            )?.id;
            if (retryId) {
              res = await bridgeApi.getFieldMeta(retryId);
            }
          }
          return res;
        } catch (e) {
          return emptyMeta(e instanceof Error ? e.message : String(e));
        }
      });
    },
    [refreshOpenEntityIfDirty, runExclusiveBridgeJob]
  );

  // Bridge v3.0: Toggle Optional Field Checkbox (/api/field/optional)
  // Fix [H4]: Rethrow on offline / Bridge failure so EntityEditor rolls back optionalTickedOverride
  const handleToggleOptionalField = useCallback(
    async (field: FieldItem, ticked: boolean): Promise<void> => {
      if (!statusRef.current?.ready) {
        pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy kiểm tra kết nối FM27 Bridge trước khi bật/tắt mục tùy chọn.",
          "warning"
        );
        throw new Error("Chưa kết nối FM27.");
      }
      const startSeq = entityRequestSeq.current;
      const targetStableKey = field.stableKey;

      await runExclusiveBridgeJob(async () => {
        if (entityRequestSeq.current !== startSeq) return;
        try {
          if (editorScopeDirtyRef.current && entityRef.current) {
            await refreshOpenEntityIfDirty({ allowPendingInstant: true });
          }
          if (entityRequestSeq.current !== startSeq) return;
          const liveField =
            entityRef.current?.fields.find(
              (f) => f.stableKey === targetStableKey
            ) ?? field;

          let res: { ok: boolean; error?: string; code?: string } | null = null;
          let evictedOnFirstTry = false;
          try {
            res = await bridgeApi.setFieldOptional(liveField.id, ticked);
            if (!res.ok && isSessionEvictedError(res.code, res.error)) {
              evictedOnFirstTry = true;
            }
          } catch (err) {
            if (isSessionEvictedError(undefined, err)) {
              evictedOnFirstTry = true;
            } else {
              throw err;
            }
          }

          if (evictedOnFirstTry && entityRef.current) {
            await refreshOpenEntityIfDirty({
              force: true,
              allowPendingInstant: true,
            });
            if (entityRequestSeq.current !== startSeq) return;
            const retryField = entityRef.current?.fields.find(
              (f) => f.stableKey === targetStableKey
            );
            if (retryField) {
              res = await bridgeApi.setFieldOptional(retryField.id, ticked);
            }
          }
          if (!res || !res.ok) {
            throw new Error(res?.error || "Không thể thay đổi mục tùy chọn");
          }

          bumpCompareCache();
          if (entityRequestSeq.current !== startSeq) return;

          setEntity((prev) => {
            if (!prev) return prev;
            const nextFields = prev.fields.map((f) =>
              f.stableKey === targetStableKey
                ? { ...f, isOptionalFieldTicked: ticked }
                : f
            );
            const synced = syncEntitySummary(prev, nextFields);
            entityRef.current = synced;
            return synced;
          });

          pushToast(
            `${ticked ? "Đã bật" : "Đã tắt"} mục tùy chọn: ${field.name}`,
            undefined,
            "success"
          );
        } catch (e) {
          if (entityRequestSeq.current === startSeq) {
            pushToast(
              `Lỗi cập nhật ${field.name}`,
              e instanceof Error ? e.message : String(e),
              "error"
            );
          }
          throw e;
        }
      });
    },
    [
      bumpCompareCache,
      pushToast,
      refreshOpenEntityIfDirty,
      runExclusiveBridgeJob,
    ]
  );

  // =========================================================================
  // Bridge v4.0 Handlers (Live Tables, DBRecordPicker, Swap, Stats, Intake, Shortlists)
  // =========================================================================

  const handleLoadTable = useCallback(
    async (tableId: string): Promise<EditorTableDetail> => {
      const summary = entityRef.current?.tables?.find((t) => t.id === tableId);
      const emptyTable = (error?: string): EditorTableDetail => ({
        ok: false,
        id: tableId,
        name: summary?.name ?? "",
        path: summary?.path ?? "",
        dbTableType: summary?.dbTableType ?? -1,
        allowSort: summary?.allowSort ?? false,
        isReadOnly: summary?.isReadOnly ?? true,
        columns: summary?.columns ?? [],
        rows: [],
        error,
      });

      if (!statusRef.current?.ready || !tableId) {
        return emptyTable("Chưa kết nối FM27 Bridge");
      }

      const startSeq = entityRequestSeq.current;
      const targetPath = summary?.path;
      const targetName = summary?.name;

      return runExclusiveBridgeJob(async () => {
        if (entityRequestSeq.current !== startSeq) {
          return emptyTable("Phiên Editor đã đổi đối tượng");
        }
        try {
          if (editorScopeDirtyRef.current && entityRef.current) {
            await refreshOpenEntityIfDirty({ allowPendingInstant: true });
          }
          if (entityRequestSeq.current !== startSeq) {
            return emptyTable("Phiên Editor đã đổi đối tượng");
          }

          const resolveLiveTableId = (): string => {
            const tables = entityRef.current?.tables;
            if (!tables || tables.length === 0) return tableId;
            if (targetPath !== undefined && targetName !== undefined) {
              const matched = tables.find(
                (t) => t.path === targetPath && t.name === targetName
              );
              if (matched) return matched.id;
            }
            return tables.find((t) => t.id === tableId)?.id ?? tableId;
          };

          const liveId = resolveLiveTableId();
          let res: EditorTableDetail | null = null;
          let evictedOnFirstTry = false;

          try {
            res = await bridgeApi.getTable(liveId);
            if (!res.ok && isSessionEvictedError(res.code, res.error)) {
              evictedOnFirstTry = true;
            }
          } catch (err) {
            if (isSessionEvictedError(undefined, err)) {
              evictedOnFirstTry = true;
            } else {
              throw err;
            }
          }

          if (evictedOnFirstTry && entityRef.current) {
            await refreshOpenEntityIfDirty({
              force: true,
              allowPendingInstant: true,
            });
            if (entityRequestSeq.current !== startSeq) {
              return emptyTable("Phiên Editor đã đổi đối tượng");
            }
            const retryId = resolveLiveTableId();
            res = await bridgeApi.getTable(retryId);
          }

          return res ?? emptyTable("Không thể tải bảng dữ liệu từ FM27 Bridge");
        } catch (e) {
          return emptyTable(e instanceof Error ? e.message : String(e));
        }
      });
    },
    [refreshOpenEntityIfDirty, runExclusiveBridgeJob]
  );

  const handleMutateTableRow = useCallback(
    async (req: TableRowMutationRequest): Promise<boolean> => {
      if (!statusRef.current?.ready) {
        pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy mở game FM27 và nạp file save trước khi chỉnh sửa bảng.",
          "warning"
        );
        return false;
      }

      const capturedOpenEnt = entityRef.current;
      const matchedSummary = capturedOpenEnt?.tables?.find(
        (t) => t.id === req.tableId
      );
      const tableName = matchedSummary?.name || "Bảng dữ liệu";
      const opLabelMap: Record<TableRowMutationRequest["op"], string> = {
        add: "Đã thêm dòng mới",
        add_record: "Đã thêm bản ghi vào bảng",
        delete: "Đã xóa dòng",
        duplicate: "Đã nhân bản dòng",
        move_up: "Đã di chuyển dòng lên",
        move_down: "Đã di chuyển dòng xuống",
        sort: "Đã sắp xếp bảng",
        clear: "Đã xóa toàn bộ bảng",
      };
      const label = opLabelMap[req.op] ?? "Đã cập nhật bảng";
      const startSeq = entityRequestSeq.current;
      const isRowTargetedDestructiveOp =
        req.op === "delete" || req.op === "duplicate";

      return runExclusiveBridgeJob(async () => {
        try {
          let effectiveReq = req;
          if (
            editorScopeDirtyRef.current &&
            entityRef.current &&
            entityRequestSeq.current === startSeq
          ) {
            await refreshOpenEntityIfDirty({ allowPendingInstant: true });
            // Fix [HIGH-4]: Never blindly resend stale rowId for delete/duplicate after session refresh
            if (isRowTargetedDestructiveOp) {
              pushToast(
                "Phiên bảng vừa làm mới — hãy tải lại bảng và xác nhận lại thao tác để tránh xóa nhầm dòng.",
                capturedOpenEnt
                  ? `${tableName} · ${capturedOpenEnt.name}`
                  : tableName,
                "warning"
              );
              return false;
            }
            if (matchedSummary) {
              const remapped = entityRef.current?.tables?.find(
                (t) =>
                  t.path === matchedSummary.path &&
                  t.name === matchedSummary.name
              );
              if (remapped) {
                effectiveReq = { ...req, tableId: remapped.id };
              }
            }
          }

          let res: { ok: boolean; code?: string; error?: string } | null = null;
          let evictedOnFirstTry = false;
          try {
            res = await bridgeApi.mutateTableRow(effectiveReq);
            if (!res.ok && isSessionEvictedError(res.code, res.error)) {
              evictedOnFirstTry = true;
            }
          } catch (err) {
            if (isSessionEvictedError(undefined, err)) {
              evictedOnFirstTry = true;
            } else {
              throw err;
            }
          }

          if (
            evictedOnFirstTry &&
            entityRef.current &&
            entityRequestSeq.current === startSeq
          ) {
            await refreshOpenEntityIfDirty({
              force: true,
              allowPendingInstant: true,
            });
            // Fix [HIGH-4]: Never blindly resend stale rowId for delete/duplicate after session_evicted refresh
            if (isRowTargetedDestructiveOp) {
              pushToast(
                "Phiên bảng vừa làm mới — hãy tải lại bảng và xác nhận lại thao tác để tránh xóa nhầm dòng.",
                capturedOpenEnt
                  ? `${tableName} · ${capturedOpenEnt.name}`
                  : tableName,
                "warning"
              );
              return false;
            }
            if (matchedSummary) {
              const remapped = entityRef.current?.tables?.find(
                (t) =>
                  t.path === matchedSummary.path &&
                  t.name === matchedSummary.name
              );
              if (remapped) {
                effectiveReq = { ...req, tableId: remapped.id };
                res = await bridgeApi.mutateTableRow(effectiveReq);
              }
            }
          }

          if (!res || !res.ok) {
            pushToast(
              `Lỗi thao tác bảng (${tableName})`,
              res?.error || "FM27 Bridge từ chối thay đổi dòng bảng.",
              "error"
            );
            return false;
          }

          await hydrationPromiseRef.current;

          const entry: ActionLogEntry = {
            id: `tbl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            saveGuid: getActiveSaveGuid(),
            action: `TableRow:${req.op}`,
            label: `${label} (${tableName})`,
            target: "table",
            entityName: capturedOpenEnt?.name || tableName,
            entityUid: capturedOpenEnt?.uid,
            timestamp: new Date().toISOString(),
          };
          const nextLog = [entry, ...actionLogRef.current].slice(0, 200);
          actionLogRef.current = nextLog;
          setActionLog(nextLog);
          desktopApi.saveActionLog(nextLog).catch(() => {});

          bumpCompareCache();
          pushToast(
            label,
            capturedOpenEnt ? `${tableName} · ${capturedOpenEnt.name}` : tableName,
            "success"
          );
          refreshStatus();
          if (capturedOpenEnt?.kind === "person") {
            refreshActiveSquadOrStaff();
          }
          return true;
        } catch (e) {
          pushToast(
            `Lỗi thao tác bảng (${tableName})`,
            e instanceof Error ? e.message : String(e),
            "error"
          );
          return false;
        }
      });
    },
    [
      bumpCompareCache,
      getActiveSaveGuid,
      pushToast,
      refreshActiveSquadOrStaff,
      refreshOpenEntityIfDirty,
      refreshStatus,
      runExclusiveBridgeJob,
    ]
  );

  // Fix [CRITICAL-1 & CRITICAL-3]: Dedicated table-cell writer (sanitized, exclusive queue, session_evicted remap, ActionLog-only)
  const handleSetTableCellField = useCallback(
    async (
      tableId: string,
      cell: FieldItem,
      value: string,
      meta?: { rowIndex?: number; cellIndex?: number }
    ): Promise<{
      ok: boolean;
      value?: string;
      displayValue?: string;
      error?: string;
      reloadedTable?: EditorTableDetail;
    }> => {
      if (!statusRef.current?.ready) {
        const msg = "Chưa kết nối FM27.";
        pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy mở game FM27 và nạp file save trước khi sửa ô bảng.",
          "warning"
        );
        return { ok: false, error: msg };
      }
      if (cell.isReadOnly) {
        const msg = "Ô dữ liệu hiện ở trạng thái chỉ đọc.";
        pushToast(`Không thể sửa ${cell.name}`, msg, "error");
        return { ok: false, error: msg };
      }

      const sanitized = sanitizeOutgoingFieldValue(cell, value);
      if (!sanitized.ok) {
        const msg = "Giá trị trống hoặc không hợp lệ.";
        pushToast(`Giá trị không hợp lệ: ${cell.name}`, msg, "error");
        return { ok: false, error: msg };
      }
      const sanitizedVal = sanitized.value;

      const startSeq = entityRequestSeq.current;
      const capturedOpenEnt = entityRef.current;
      const matchedSummary = capturedOpenEnt?.tables?.find(
        (t) => t.id === tableId
      );
      const tableName = matchedSummary?.name || "Bảng dữ liệu";

      return runExclusiveBridgeJob(async () => {
        if (!statusRef.current?.ready) {
          const msg = "Chưa kết nối FM27.";
          pushToast("Mất kết nối FM27 Bridge", msg, "error");
          return { ok: false, error: msg };
        }
        if (entityRequestSeq.current !== startSeq) {
          return { ok: false, error: "Phiên Editor đã đổi đối tượng." };
        }

        const refreshAndReloadTable = async (
          forceRefresh: boolean
        ): Promise<EditorTableDetail | null> => {
          if (!entityRef.current) return null;
          await refreshOpenEntityIfDirty({
            force: forceRefresh,
            allowPendingInstant: true,
          });
          if (entityRequestSeq.current !== startSeq || !entityRef.current) {
            return null;
          }
          const tables = entityRef.current.tables ?? [];
          const remappedSummary = matchedSummary
            ? tables.find(
                (t) =>
                  t.path === matchedSummary.path &&
                  t.name === matchedSummary.name
              ) ?? tables.find((t) => t.id === tableId)
            : tables.find((t) => t.id === tableId);
          const nextTableId = remappedSummary?.id ?? tableId;
          const tbl = await bridgeApi.getTable(nextTableId);
          return tbl.ok ? tbl : null;
        };

        try {
          let reloadedTable: EditorTableDetail | undefined;
          let liveCell: FieldItem = cell;
          let liveRowIdx: number | null = null;
          let liveCellIdx: number | null = null;

          if (editorScopeDirtyRef.current && entityRef.current) {
            const freshTable = await refreshAndReloadTable(false);
            if (entityRequestSeq.current !== startSeq) {
              return { ok: false, error: "Phiên Editor đã đổi đối tượng." };
            }
            if (freshTable) {
              reloadedTable = freshTable;
              const found = findRemappedTableCell(freshTable, cell, meta);
              if (!found) {
                throw new Error(
                  "Không tìm thấy ô dữ liệu sau khi làm mới phiên bảng."
                );
              }
              if (found.field.isReadOnly) {
                throw new Error("Ô dữ liệu hiện ở trạng thái chỉ đọc.");
              }
              liveCell = found.field;
              liveRowIdx = found.rowIdx;
              liveCellIdx = found.cellIdx;
            }
          }

          let res: SetFieldResponse | null = null;
          let evictedOnFirstTry = false;
          try {
            res = await bridgeApi.setField(liveCell.id, sanitizedVal);
            if (!res.ok && isSessionEvictedError(res.code, res.error)) {
              evictedOnFirstTry = true;
            }
          } catch (err) {
            if (isSessionEvictedError(undefined, err)) {
              evictedOnFirstTry = true;
            } else {
              throw err;
            }
          }

          if (
            evictedOnFirstTry &&
            entityRequestSeq.current === startSeq &&
            entityRef.current
          ) {
            const freshTable = await refreshAndReloadTable(true);
            if (entityRequestSeq.current !== startSeq) {
              return { ok: false, error: "Phiên Editor đã đổi đối tượng." };
            }
            if (freshTable) {
              reloadedTable = freshTable;
              const found = findRemappedTableCell(freshTable, cell, meta);
              if (!found) {
                throw new Error(
                  "Không tìm thấy ô dữ liệu sau khi làm mới phiên bảng."
                );
              }
              if (found.field.isReadOnly) {
                throw new Error("Ô dữ liệu hiện ở trạng thái chỉ đọc.");
              }
              liveCell = found.field;
              liveRowIdx = found.rowIdx;
              liveCellIdx = found.cellIdx;
              res = await bridgeApi.setField(liveCell.id, sanitizedVal);
            }
          }

          if (!res || !res.ok) {
            throw new Error(
              res?.error || "FM27 Bridge từ chối cập nhật ô bảng."
            );
          }

          const finalVal =
            res.value !== undefined && res.value !== ""
              ? res.value
              : sanitizedVal;
          const updatedCell = applyWrittenFieldState(
            liveCell,
            finalVal,
            res.displayValue
          );
          const currencySym = getActiveCurrencySymbol();
          const displayValue =
            res.displayValue !== undefined
              ? res.displayValue
              : formatFieldDisplay(updatedCell, updatedCell.value, currencySym);

          if (
            reloadedTable &&
            liveRowIdx !== null &&
            liveCellIdx !== null &&
            reloadedTable.rows[liveRowIdx]?.cells[liveCellIdx]
          ) {
            reloadedTable = {
              ...reloadedTable,
              rows: reloadedTable.rows.map((r, ri) =>
                ri !== liveRowIdx
                  ? r
                  : {
                      ...r,
                      cells: r.cells.map((c, ci) =>
                        ci !== liveCellIdx
                          ? c
                          : {
                              ...c,
                              value: updatedCell.value,
                              displayValue: updatedCell.displayValue,
                            }
                      ),
                    }
              ),
            };
          }

          await hydrationPromiseRef.current;

          const logDisplay = displayValue || updatedCell.value || "Trống";
          const entry: ActionLogEntry = {
            id: `tcell_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            saveGuid: getActiveSaveGuid(),
            action: "SetTableCellField",
            label: `Sửa ô bảng: ${cell.name} → ${logDisplay}`,
            target: "table",
            entityName: capturedOpenEnt?.name || tableName,
            entityUid: capturedOpenEnt?.uid,
            timestamp: new Date().toISOString(),
          };
          const nextLog = [entry, ...actionLogRef.current].slice(0, 200);
          actionLogRef.current = nextLog;
          setActionLog(nextLog);
          desktopApi.saveActionLog(nextLog).catch(() => {});

          bumpCompareCache();
          if (entityRequestSeq.current === startSeq) {
            pushToast(
              `Đã sửa ô bảng: ${cell.name}`,
              `${tableName} → ${logDisplay}`,
              "success"
            );
          }
          refreshStatus();
          if (capturedOpenEnt?.kind === "person") {
            refreshActiveSquadOrStaff();
          }

          return {
            ok: true,
            value: updatedCell.value,
            displayValue,
            ...(reloadedTable ? { reloadedTable } : {}),
          };
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          if (entityRequestSeq.current === startSeq) {
            pushToast(`Lỗi sửa ô bảng: ${cell.name}`, errMsg, "error");
          }
          return { ok: false, error: errMsg };
        }
      });
    },
    [
      bumpCompareCache,
      getActiveCurrencySymbol,
      getActiveSaveGuid,
      pushToast,
      refreshActiveSquadOrStaff,
      refreshOpenEntityIfDirty,
      refreshStatus,
      runExclusiveBridgeJob,
    ]
  );

  const handleSearchDbRecords = useCallback(
    async (tableType: number, query: string): Promise<DbSearchResult[]> => {
      if (!statusRef.current?.ready) {
        throw new Error("Chưa kết nối FM27 đang chạy.");
      }
      try {
        const res = await bridgeApi.searchDbRecords(tableType, query.trim(), 40);
        if (!res.ok) {
          const errMsg = res.error || "Tìm kiếm bản ghi DB thất bại.";
          if (/404|not found|unknown/i.test(errMsg)) {
            throw new Error(
              "Tìm kiếm bản ghi DB cần Bridge v4.0.0+ (FM27StudioBridge.dll)."
            );
          }
          throw new Error(errMsg);
        }
        return res.results;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/404|not found|unknown/i.test(msg)) {
          throw new Error(
            "Tìm kiếm bản ghi DB cần Bridge v4.0.0+ (FM27StudioBridge.dll)."
          );
        }
        throw e instanceof Error
          ? e
          : new Error(msg || "Tìm kiếm bản ghi DB thất bại.");
      }
    },
    []
  );

  const handleSetDbRecordField = useCallback(
    async (
      field: FieldItem,
      params: {
        recordRefKey?: string;
        clear?: boolean;
        dbTableType?: number;
        dbIndex?: number;
        tableContext?: {
          tableId: string;
          rowIndex?: number;
          cellIndex?: number;
          cellName?: string;
        };
      }
    ): Promise<void> => {
      if (!statusRef.current?.ready) {
        const msg =
          "Hãy kiểm tra kết nối FM27 Bridge trước khi gán bản ghi DB.";
        pushToast("Chưa kết nối FM27 / Chưa nạp Save", msg, "warning");
        throw new Error(msg);
      }

      const startSeq = entityRequestSeq.current;
      const targetStableKey = field.stableKey;
      const capturedOpenEnt = entityRef.current;
      const tableCtx = params.tableContext;
      const isTableCell = Boolean(tableCtx);
      const matchedTableSummary = tableCtx
        ? capturedOpenEnt?.tables?.find((t) => t.id === tableCtx.tableId)
        : undefined;
      const bridgeParams = {
        ...(params.recordRefKey !== undefined
          ? { recordRefKey: params.recordRefKey }
          : {}),
        ...(params.clear !== undefined ? { clear: params.clear } : {}),
        ...(params.dbTableType !== undefined
          ? { dbTableType: params.dbTableType }
          : {}),
        ...(params.dbIndex !== undefined ? { dbIndex: params.dbIndex } : {}),
      };

      await runExclusiveBridgeJob(async () => {
        if (entityRequestSeq.current !== startSeq) return;

        const remapTableCellAfterRefresh = async (
          forceRefresh: boolean
        ): Promise<FieldItem | null> => {
          if (!tableCtx || !entityRef.current) return null;
          await refreshOpenEntityIfDirty({
            force: forceRefresh,
            allowPendingInstant: true,
          });
          if (entityRequestSeq.current !== startSeq || !entityRef.current) {
            return null;
          }
          const tables = entityRef.current.tables ?? [];
          const remappedSummary = matchedTableSummary
            ? tables.find(
                (t) =>
                  t.path === matchedTableSummary.path &&
                  t.name === matchedTableSummary.name
              ) ?? tables.find((t) => t.id === tableCtx.tableId)
            : tables.find((t) => t.id === tableCtx.tableId);
          const nextTableId = remappedSummary?.id ?? tableCtx.tableId;
          const tbl = await bridgeApi.getTable(nextTableId);
          if (!tbl.ok) return null;
          const found = findRemappedTableCell(tbl, field, tableCtx);
          return found ? found.field : null;
        };

        try {
          let liveField: FieldItem = field;

          if (editorScopeDirtyRef.current && entityRef.current) {
            if (isTableCell) {
              const remappedCell = await remapTableCellAfterRefresh(false);
              if (entityRequestSeq.current !== startSeq) return;
              if (!remappedCell) {
                throw new Error(
                  "Không tìm thấy ô bản ghi DB sau khi làm mới phiên bảng."
                );
              }
              liveField = remappedCell;
            } else {
              await refreshOpenEntityIfDirty({ allowPendingInstant: true });
              if (entityRequestSeq.current !== startSeq) return;
              liveField =
                entityRef.current?.fields.find(
                  (f) => f.stableKey === targetStableKey
                ) ?? field;
            }
          } else if (!isTableCell) {
            const activeEntity = entityRef.current ?? capturedOpenEnt;
            liveField =
              activeEntity?.fields.find(
                (f) => f.stableKey === targetStableKey
              ) ?? field;
          }

          const origField = liveField;

          let res: SetFieldResponse | null = null;
          let evictedOnFirstTry = false;
          try {
            res = await bridgeApi.setDbRecordField(liveField.id, bridgeParams);
            if (!res.ok && isSessionEvictedError(res.code, res.error)) {
              evictedOnFirstTry = true;
            }
          } catch (err) {
            if (isSessionEvictedError(undefined, err)) {
              evictedOnFirstTry = true;
            } else {
              throw err;
            }
          }

          if (evictedOnFirstTry && entityRef.current) {
            if (isTableCell) {
              const retryCell = await remapTableCellAfterRefresh(true);
              if (entityRequestSeq.current !== startSeq) return;
              if (retryCell) {
                liveField = retryCell;
                res = await bridgeApi.setDbRecordField(
                  retryCell.id,
                  bridgeParams
                );
              }
            } else {
              await refreshOpenEntityIfDirty({
                force: true,
                allowPendingInstant: true,
              });
              if (entityRequestSeq.current !== startSeq) return;
              const retryField = entityRef.current?.fields.find(
                (f) => f.stableKey === targetStableKey
              );
              if (retryField) {
                liveField = retryField;
                res = await bridgeApi.setDbRecordField(
                  retryField.id,
                  bridgeParams
                );
              }
            }
          }

          if (!res || !res.ok) {
            throw new Error(
              res?.error || "FM27 Bridge từ chối cập nhật bản ghi DB"
            );
          }

          const activeEntity = entityRef.current ?? capturedOpenEnt;

          const finalVal =
            res.value !== undefined && res.value !== ""
              ? res.value
              : params.clear
              ? ""
              : res.displayValue !== undefined && res.displayValue !== ""
              ? res.displayValue
              : params.recordRefKey ?? "";
          const finalDisplay =
            res.displayValue !== undefined
              ? res.displayValue
              : params.clear
              ? ""
              : finalVal;

          const updatedField: FieldItem = {
            ...liveField,
            value: finalVal,
            displayValue: finalDisplay,
          };

          const prevRawValue = origField.value || origField.displayValue || "";
          const origVaultField: FieldItem = {
            ...origField,
            value: prevRawValue,
            displayValue: origField.displayValue || prevRawValue,
          };

          // Fix [CRITICAL-4]: Only record Vault for entity-level dbrecord fields (restorable via searchDbRecords/setDbRecordField);
          // skip Vault for table-cell dbrecords since table cells live outside entity.fields.
          const isEntityField =
            !isTableCell &&
            Boolean(
              activeEntity?.fields.some((f) => f.stableKey === targetStableKey)
            );
          if (isEntityField && activeEntity) {
            await recordVaultEdits(activeEntity, [
              {
                field: origVaultField,
                updatedField,
                prevValue: prevRawValue,
                newValue: updatedField.value,
              },
            ]);
          }

          await hydrationPromiseRef.current;

          const displayLabel =
            finalDisplay ||
            (params.clear ? "Chưa chọn" : finalVal || "Đã cập nhật");
          const entry: ActionLogEntry = {
            id: `dbr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            saveGuid: getActiveSaveGuid(),
            action: params.clear ? "ClearDbRecordField" : "SetDbRecordField",
            label: `${field.name} → ${displayLabel}`,
            target: isTableCell ? "table" : "ref",
            entityName: activeEntity?.name || "Đối tượng hiện tại",
            entityUid: activeEntity?.uid,
            timestamp: new Date().toISOString(),
          };
          const nextLog = [entry, ...actionLogRef.current].slice(0, 200);
          actionLogRef.current = nextLog;
          setActionLog(nextLog);
          desktopApi.saveActionLog(nextLog).catch(() => {});

          bumpCompareCache();

          if (entityRequestSeq.current !== startSeq) return;

          if (!isTableCell) {
            setEntity((prev) => {
              if (!prev) return prev;
              if (!prev.fields.some((f) => f.stableKey === targetStableKey)) {
                return prev;
              }
              const nextFields = prev.fields.map((f) =>
                f.stableKey === targetStableKey
                  ? {
                      ...f,
                      value: updatedField.value,
                      displayValue: updatedField.displayValue,
                    }
                  : f
              );
              const synced = syncEntitySummary(prev, nextFields);
              entityRef.current = synced;
              return synced;
            });
          }

          pushToast(
            params.clear
              ? `Đã xóa liên kết: ${field.name}`
              : `Đã gán ${field.name}`,
            params.clear ? activeEntity?.name : `→ ${displayLabel}`,
            "success"
          );
          refreshStatus();
          if (activeEntity?.kind === "person") {
            refreshActiveSquadOrStaff();
          }
        } catch (e) {
          if (entityRequestSeq.current === startSeq) {
            pushToast(
              `Lỗi cập nhật ${field.name}`,
              e instanceof Error ? e.message : String(e),
              "error"
            );
          }
          throw e;
        }
      });
    },
    [
      bumpCompareCache,
      getActiveSaveGuid,
      pushToast,
      recordVaultEdits,
      refreshActiveSquadOrStaff,
      refreshOpenEntityIfDirty,
      refreshStatus,
      runExclusiveBridgeJob,
    ]
  );

  const handleSwapPlayers = useCallback(
    async (req: SwapPlayersRequest): Promise<boolean> => {
      if (!statusRef.current?.ready) {
        pushToast(
          "Không thể đổi ngang cầu thủ",
          "Chưa kết nối FM27 / Chưa nạp Save.",
          "warning"
        );
        return false;
      }

      const capturedOpenEnt = entityRef.current;

      return runExclusiveBridgeJob(async () => {
        try {
          const res = await bridgeApi.swapPlayers(req);
          if (!res.ok) {
            pushToast(
              "Đổi ngang cầu thủ thất bại",
              res.error || "FM27 Bridge từ chối hoán đổi cầu thủ.",
              "error"
            );
            return false;
          }

          await hydrationPromiseRef.current;

          const nameA =
            res.personAName || capturedOpenEnt?.name || req.personARefKey;
          const nameB = res.personBName || req.personBRefKey;
          const clubsDetail =
            res.clubAName && res.clubBName
              ? `${res.clubAName} ⇄ ${res.clubBName}`
              : undefined;

          const entry: ActionLogEntry = {
            id: `swp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            saveGuid: getActiveSaveGuid(),
            action: "SwapPlayers",
            label: `Đổi ngang ${nameA} ⇄ ${nameB}`,
            target: "ref",
            entityName: nameA,
            entityUid: capturedOpenEnt?.uid,
            timestamp: new Date().toISOString(),
          };
          const nextLog = [entry, ...actionLogRef.current].slice(0, 200);
          actionLogRef.current = nextLog;
          setActionLog(nextLog);
          desktopApi.saveActionLog(nextLog).catch(() => {});

          bumpCompareCache();
          pushToast(`Đã đổi ngang ${nameA} ⇄ ${nameB}`, clubsDetail, "success");

          if (
            entityRef.current &&
            (entityRef.current.refKey === req.personARefKey ||
              entityRef.current.refKey === req.personBRefKey ||
              (capturedOpenEnt && entityRef.current.uid === capturedOpenEnt.uid))
          ) {
            if (
              Object.keys(draftsRef.current).length === 0 &&
              Object.keys(instantTimers.current).length === 0
            ) {
              editorScopeDirtyRef.current = true;
              await refreshOpenEntityIfDirty();
            } else {
              editorScopeDirtyRef.current = true;
            }
          }

          refreshStatus();
          await refreshActiveSquadOrStaff();
          if (
            activeTeamScopeRef.current.scope !== "first" ||
            (activeTeamScopeRef.current.teamIndex ?? 0) !== 0
          ) {
            void refreshFirstTeamSquadBackground();
          }
          return true;
        } catch (e) {
          pushToast(
            "Lỗi đổi ngang cầu thủ",
            e instanceof Error ? e.message : String(e),
            "error"
          );
          return false;
        }
      });
    },
    [
      bumpCompareCache,
      getActiveSaveGuid,
      pushToast,
      refreshActiveSquadOrStaff,
      refreshFirstTeamSquadBackground,
      refreshOpenEntityIfDirty,
      refreshStatus,
      runExclusiveBridgeJob,
    ]
  );

  const handleLoadPersonStats = useCallback(
    async (refKey: string): Promise<PersonSeasonStats> => {
      if (!statusRef.current?.ready) {
        throw new Error("Chưa kết nối FM27 đang chạy.");
      }
      if (!refKey || !refKey.trim()) {
        throw new Error("Thiếu định danh cầu thủ (refKey).");
      }
      return runExclusiveBridgeJob(async () => {
        if (!statusRef.current?.ready) {
          throw new Error("Chưa kết nối FM27 đang chạy.");
        }
        try {
          const res = await bridgeApi.getPersonStats(refKey.trim());
          if (!res.ok) {
            const errMsg = res.error || "Không thể tải thống kê mùa giải.";
            if (/404|not found|unknown/i.test(errMsg)) {
              throw new Error(
                "Thống kê mùa giải cần Bridge v4.0.0+ (FM27StudioBridge.dll)."
              );
            }
            throw new Error(errMsg);
          }
          return res;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (/404|not found|unknown/i.test(msg)) {
            throw new Error(
              "Thống kê mùa giải cần Bridge v4.0.0+ (FM27StudioBridge.dll)."
            );
          }
          throw e instanceof Error
            ? e
            : new Error(msg || "Không thể tải thống kê mùa giải.");
        }
      });
    },
    [runExclusiveBridgeJob]
  );

  const handleLoadYouthIntake = useCallback(
    async (refKey?: string): Promise<YouthIntakeInfo> => {
      if (!statusRef.current?.ready) {
        throw new Error("Chưa kết nối FM27 đang chạy.");
      }
      return runExclusiveBridgeJob(async () => {
        if (!statusRef.current?.ready) {
          throw new Error("Chưa kết nối FM27 đang chạy.");
        }
        try {
          const res = await bridgeApi.getYouthIntake(refKey);
          if (!res.ok) {
            const errMsg =
              res.error || "Không thể tải thông tin Lò đào tạo trẻ.";
            if (/404|not found|unknown/i.test(errMsg)) {
              throw new Error(
                "Xem trước Lò đào tạo trẻ cần Bridge v4.0.0+ (FM27StudioBridge.dll)."
              );
            }
            throw new Error(errMsg);
          }
          return res;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (/404|not found|unknown/i.test(msg)) {
            throw new Error(
              "Xem trước Lò đào tạo trẻ cần Bridge v4.0.0+ (FM27StudioBridge.dll)."
            );
          }
          throw e instanceof Error
            ? e
            : new Error(msg || "Không thể tải thông tin Lò đào tạo trẻ.");
        }
      });
    },
    [runExclusiveBridgeJob]
  );

  const handleLoadShortlists = useCallback(
    async (
      kind: "player" | "staff",
      index?: number
    ): Promise<ShortlistResponse> => {
      if (!statusRef.current?.ready) {
        throw new Error("Chưa kết nối FM27 đang chạy.");
      }
      return runExclusiveBridgeJob(async () => {
        if (!statusRef.current?.ready) {
          throw new Error("Chưa kết nối FM27 đang chạy.");
        }
        try {
          const res = await bridgeApi.getShortlists(kind, index);
          if (!res.ok) {
            const errMsg = res.error || "Không thể tải Shortlist trong game.";
            if (/404|not found|unknown/i.test(errMsg)) {
              throw new Error(
                "Shortlist trong game cần Bridge v4.0.0+ (FM27StudioBridge.dll)."
              );
            }
            throw new Error(errMsg);
          }
          return res;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (/404|not found|unknown/i.test(msg)) {
            throw new Error(
              "Shortlist trong game cần Bridge v4.0.0+ (FM27StudioBridge.dll)."
            );
          }
          throw e instanceof Error
            ? e
            : new Error(msg || "Không thể tải Shortlist trong game.");
        }
      });
    },
    [runExclusiveBridgeJob]
  );

  // Fix [C3]: Exclusive Bridge loader for CompareView
  const handleLoadCompareEntity = useCallback(
    async (refKey: string): Promise<EntityResponse> => {
      return runExclusiveBridgeJob(async () => {
        const loaded = await bridgeApi.loadEntity({
          refKey,
          sections: "details",
        });
        markBackgroundBridgeEntityLoad(loaded);
        return loaded;
      });
    },
    [markBackgroundBridgeEntityLoad, runExclusiveBridgeJob]
  );

  // =========================================================================
  // Presets (Fix [C1] & [M7])
  // =========================================================================

  const handleSavePreset = useCallback(
    async (name: string) => {
      const currentEntity = entityRef.current;
      if (!currentEntity) return;
      const trimmedName = name.trim();
      if (!trimmedName) return;

      const currentDrafts = draftsRef.current;
      const rawCategory =
        currentEntity.kind === "club"
          ? "Club"
          : currentEntity.kind === "competition"
          ? "Competition"
          : currentEntity.kind === "nation" ||
            currentEntity.kind === "national_team"
          ? "Nation"
          : currentEntity.isPlayer
          ? "Player"
          : "Staff";
      const category: PresetCategory = normalizePresetCategory(rawCategory);

      const entries: Array<{ path: string; name: string; value: string }> = [];

      // Fix [C1]: Strictly filter fields via isPresetEligibleField(f, category)
      currentEntity.fields.forEach((f) => {
        if (!isPresetEligibleField(f, category)) return;
        let val = currentDrafts[f.id] ?? f.value;
        if (isNumericFieldKind(f)) {
          const parsed = parseAndClampNumericField(f, val);
          if (parsed.ok) {
            val = parsed.value;
          } else {
            // In Instant Mode, if optimistic f.value is invalid ("", "-"), fall back to base field value
            const fallbackVal =
              instantBaseFieldRef.current[f.stableKey]?.value ?? f.value;
            const parsedFallback = parseAndClampNumericField(f, fallbackVal);
            if (!parsedFallback.ok) return;
            val = parsedFallback.value;
          }
        } else if (isBooleanField(f)) {
          val = normalizeBoolString(val);
        } else {
          val = (val ?? "").trim();
          if (!val) return;
        }
        entries.push({ path: f.path, name: f.name, value: String(val) });
      });

      if (entries.length === 0) {
        pushToast(
          "Không có chỉ số hợp lệ để lưu Preset",
          "Đối tượng hiện tại không có chỉ số cốt lõi nào phù hợp để xuất Preset.",
          "warning"
        );
        return;
      }

      const preset: PresetItem = {
        id: `pr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: trimmedName,
        category,
        description: `Lưu từ ${currentEntity.name}`,
        values: {},
        entries,
        builtIn: false,
        created_at: new Date().toISOString(),
      };

      try {
        const next = await desktopApi.savePreset(preset);
        setPresets(next);
        pushToast(
          `Đã lưu Preset "${preset.name}"`,
          `${entries.length} chỉ số · ${category}`,
          "success"
        );
      } catch (e) {
        pushToast(
          `Không thể lưu Preset "${preset.name}"`,
          e instanceof Error ? e.message : String(e),
          "error"
        );
      }
    },
    [pushToast]
  );

  const handleApplyPreset = useCallback(
    (preset: PresetItem) => {
      const currentEntity = entityRef.current;
      if (!currentEntity) return;
      const matched = matchPresetToFields(preset, currentEntity.fields);
      if (matched.length === 0) {
        pushToast(
          `Preset "${preset.name}" không khớp chỉ số nào`,
          "Hãy kiểm tra loại hồ sơ (Cầu thủ / CLB / HLV) tương ứng.",
          "info"
        );
        return;
      }

      // Fix [M7]: Count actual diffing fields before showing success toast
      const currentDrafts = draftsRef.current;
      let diffCount = 0;
      for (const { field, value } of matched) {
        const sanitized = sanitizeOutgoingFieldValue(field, value);
        if (!sanitized.ok) continue;
        const currentEffective = instantModeRef.current
          ? instantBaseFieldRef.current[field.stableKey]?.value ?? field.value
          : currentDrafts[field.id] ?? field.value;
        if (
          normalizeComparableValue(field, sanitized.value) !==
          normalizeComparableValue(field, currentEffective)
        ) {
          diffCount += 1;
        }
      }

      if (diffCount === 0) {
        pushToast(
          `Preset "${preset.name}" không có thay đổi mới`,
          "Tất cả chỉ số khớp đều đã đạt giá trị mục tiêu.",
          "info"
        );
        return;
      }

      handleBatchChangeFields(matched);
      if (!instantModeRef.current) {
        pushToast(
          `Đã nạp Preset "${preset.name}"`,
          `Thay đổi ${diffCount}/${matched.length} chỉ số — bấm Áp dụng (Ctrl+S) để ghi vào FM27.`,
          "info"
        );
      }
    },
    [handleBatchChangeFields, pushToast]
  );

  const handleDeletePreset = useCallback(
    async (id: string) => {
      try {
        const next = await desktopApi.deletePreset(id);
        setPresets(next);
        pushToast("Đã xóa Preset", undefined, "info");
      } catch (e) {
        pushToast(
          "Không thể xóa Preset",
          e instanceof Error ? e.message : String(e),
          "error"
        );
      }
    },
    [pushToast]
  );

  const handleImportPresets = useCallback(
    async (items: PresetItem[]) => {
      if (items.length === 0) return;
      let savedCount = 0;
      let skippedCount = 0;
      let failedCount = 0;
      let latestList: PresetItem[] | null = null;
      let lastErr = "";

      for (const rawItem of items) {
        const name = (rawItem.name ?? "").trim();
        if (!name) {
          skippedCount += 1;
          continue;
        }

        const category = normalizePresetCategory(rawItem.category);
        const cleanEntries = Array.isArray(rawItem.entries)
          ? rawItem.entries
              .filter(
                (e) =>
                  e &&
                  typeof e.name === "string" &&
                  e.name.trim() !== "" &&
                  e.value !== undefined &&
                  e.value !== null &&
                  String(e.value).trim() !== ""
              )
              .map((e) => ({
                ...(e.path ? { path: String(e.path).trim() } : {}),
                name: e.name.trim(),
                value: String(e.value).trim(),
              }))
          : [];

        const cleanValues: Record<string, string | number | boolean> = {};
        if (
          cleanEntries.length === 0 &&
          rawItem.values &&
          typeof rawItem.values === "object"
        ) {
          for (const [k, v] of Object.entries(rawItem.values)) {
            if (
              k.trim() !== "" &&
              v !== undefined &&
              v !== null &&
              String(v).trim() !== ""
            ) {
              cleanValues[k.trim()] = v;
            }
          }
        }

        if (cleanEntries.length === 0 && Object.keys(cleanValues).length === 0) {
          skippedCount += 1;
          continue;
        }

        const sanitizedPreset: PresetItem = {
          id:
            rawItem.id && rawItem.id.trim()
              ? rawItem.id.trim()
              : `pr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name,
          category,
          description: (rawItem.description ?? "").trim() || `Nhập từ tệp JSON`,
          values: cleanValues,
          ...(cleanEntries.length > 0 ? { entries: cleanEntries } : {}),
          builtIn: false,
          created_at: rawItem.created_at || new Date().toISOString(),
        };

        try {
          // Fix [M7]: Update UI state per saved item so partial failure never desyncs state
          latestList = await desktopApi.savePreset(sanitizedPreset);
          setPresets(latestList);
          savedCount += 1;
        } catch (e) {
          failedCount += 1;
          lastErr = e instanceof Error ? e.message : String(e);
        }
      }

      let toastId = "";
      if (savedCount > 0 && failedCount === 0 && skippedCount === 0) {
        toastId = pushToast(
          `Đã nhập ${savedCount} Preset thành công`,
          latestList ? `Hiện có ${latestList.length} Preset cá nhân.` : undefined,
          "success"
        );
      } else if (savedCount > 0) {
        const notes: string[] = [];
        if (skippedCount > 0) notes.push(`bỏ qua ${skippedCount} mục rỗng`);
        if (failedCount > 0) notes.push(`${failedCount} lỗi lưu (${lastErr})`);
        toastId = pushToast(
          `Đã nhập ${savedCount}/${items.length} Preset`,
          notes.join(" · "),
          "warning"
        );
      } else {
        toastId = pushToast(
          "Không thể nhập Preset",
          lastErr || "Không có Preset hợp lệ (thiếu tên hoặc giá trị rỗng).",
          "error"
        );
      }
      lastPresetImportToastRef.current = {
        id: toastId,
        savedCount,
        failedCount,
        ts: Date.now(),
      };
    },
    [pushToast]
  );

  // Fix [L3]: Merge QuickActionsView's post-import skipped summary into the single import toast
  const handleQuickActionsToast = useCallback(
    (title: string, detail?: string, tone?: ToastMsg["tone"]) => {
      const last = lastPresetImportToastRef.current;
      if (
        last &&
        Date.now() - last.ts < 800 &&
        tone === "warning" &&
        title.startsWith("Đã xử lý ") &&
        title.includes("Preset")
      ) {
        lastPresetImportToastRef.current = null;
        if (last.savedCount === 0) {
          return;
        }
        dismissToast(last.id);
        pushToast(
          `Đã nhập ${last.savedCount} Preset${
            last.failedCount > 0 ? ` (${last.failedCount} lỗi)` : ""
          }`,
          detail,
          "warning"
        );
        return;
      }
      pushToast(title, detail, tone);
    },
    [dismissToast, pushToast]
  );

  // =========================================================================
  // Freeze Engine (Live RAM Verification + Strict Save Isolation)
  // =========================================================================

  const handleToggleFreezeField = useCallback(
    async (field: FieldItem, currentValue: string) => {
      const currentEntity = entityRef.current;
      if (!currentEntity) return;

      await hydrationPromiseRef.current;

      const saveGuid = getActiveSaveGuid();
      const currencySym = getActiveCurrencySymbol();
      const category = getEntityCategory(currentEntity);

      // Fix [M4]: Strictly match saveGuid (only match 0 when saveGuid === 0)
      const isSameRule = (r: FreezeRule) =>
        r.saveGuid === saveGuid &&
        r.entityUid === currentEntity.uid &&
        r.entityKind === currentEntity.kind &&
        r.fieldPath === field.path &&
        r.fieldName === field.name;

      const existingRule = freezesRef.current.find(isSameRule);
      let next: FreezeRule[];

      if (existingRule && existingRule.enabled) {
        next = freezesRef.current.filter((r) => !isSameRule(r));
        pushToast(
          `Đã bỏ đóng băng: ${field.name}`,
          currentEntity.name,
          "info"
        );
      } else {
        const trimmedVal = (currentValue ?? "").trim();
        const sanitized = sanitizeOutgoingFieldValue(field, trimmedVal);
        if (!sanitized.ok) {
          pushToast(
            `Không thể đóng băng "${field.name}"`,
            "Giá trị hiện tại trống hoặc không hợp lệ.",
            "warning"
          );
          return;
        }
        const targetVal = sanitized.value;
        const displayVal = formatFieldDisplay(field, targetVal, currencySym);

        if (existingRule && !existingRule.enabled) {
          // Fix [M4]: Re-enable paused rule & update its targetValue instead of deleting it
          next = freezesRef.current.map((r) =>
            isSameRule(r)
              ? {
                  ...r,
                  entityRefKey: currentEntity.refKey || r.entityRefKey,
                  entityName: currentEntity.name || r.entityName,
                  targetValue: targetVal,
                  displayValue: displayVal,
                  enabled: true,
                }
              : r
          );
          pushToast(
            `Đã bật lại đóng băng: ${field.name}`,
            `Khóa ở mức ${displayVal} (${currentEntity.name})`,
            "success"
          );
        } else {
          const id = `${saveGuid}::${category}::${currentEntity.uid}::${field.path}::${field.name}`;
          const rule: FreezeRule = {
            id,
            saveGuid,
            entityCategory: category,
            entityKind: currentEntity.kind,
            entityUid: currentEntity.uid,
            entityRefKey: currentEntity.refKey,
            entityName: currentEntity.name,
            fieldPath: field.path,
            fieldName: field.name,
            fieldKind: field.kind,
            targetValue: targetVal,
            displayValue: displayVal,
            enabled: true,
            createdAt: new Date().toISOString(),
          };
          next = [rule, ...freezesRef.current.filter((r) => r.id !== id)];
          pushToast(
            `Đã đóng băng: ${field.name}`,
            `Khóa ở mức ${rule.displayValue} (${currentEntity.name})`,
            "success"
          );
        }
      }

      freezesRef.current = next;
      setFreezes(next);
      await desktopApi.saveFreezes(next).catch(() => {});
    },
    [getActiveCurrencySymbol, getActiveSaveGuid, pushToast]
  );

  const handleToggleFreezeRule = useCallback(async (id: string) => {
    await hydrationPromiseRef.current;
    const next = freezesRef.current.map((r) =>
      r.id === id ? { ...r, enabled: !r.enabled } : r
    );
    freezesRef.current = next;
    setFreezes(next);
    await desktopApi.saveFreezes(next).catch(() => {});
  }, []);

  const handleToggleFreezeAllowIncrease = useCallback(
    async (ruleId: string) => {
      await hydrationPromiseRef.current;
      const target = freezesRef.current.find((r) => r.id === ruleId);
      if (!target) return;
      const nextAllow = !target.allowIncreaseOnly;
      const next = freezesRef.current.map((r) =>
        r.id === ruleId ? { ...r, allowIncreaseOnly: nextAllow } : r
      );
      freezesRef.current = next;
      setFreezes(next);
      await desktopApi.saveFreezes(next).catch(() => {});
      pushToast(
        nextAllow
          ? `Bật "Chỉ chặn giảm": ${target.fieldName}`
          : `Khóa cố định tuyệt đối: ${target.fieldName}`,
        nextAllow
          ? `${target.entityName} — cho phép tăng tự nhiên và tự nâng sàn mới.`
          : `${target.entityName} — giữ cố định ở mức ${target.displayValue}.`,
        "info"
      );
    },
    [pushToast]
  );

  const handleDeleteFreezeRule = useCallback(
    async (id: string) => {
      await hydrationPromiseRef.current;
      const next = freezesRef.current.filter((r) => r.id !== id);
      freezesRef.current = next;
      setFreezes(next);
      await desktopApi.saveFreezes(next).catch(() => {});
      pushToast("Đã xóa quy tắc đóng băng", undefined, "info");
    },
    [pushToast]
  );

  const handleApplySmartFreezePreset = useCallback(
    async (presetId: SmartFreezePresetId) => {
      if (!statusRef.current?.ready) {
        pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy nạp file save trong FM27 trước khi tạo Preset đóng băng.",
          "warning"
        );
        return;
      }
      await hydrationPromiseRef.current;
      const saveGuid = getActiveSaveGuid();
      const currencySym = getActiveCurrencySymbol();
      const nowIso = new Date().toISOString();
      const createdRules: FreezeRule[] = [];

      const ensureSquadList = async (): Promise<SquadPlayer[]> => {
        const current =
          firstTeamSquadRef.current.length > 0
            ? firstTeamSquadRef.current
            : squadRef.current;
        if (current.length > 0) return current;
        try {
          const loaded = await bridgeApi.getSquad();
          return Array.isArray(loaded) ? loaded : [];
        } catch {
          return [];
        }
      };

      if (presetId === "squad_fitness_100") {
        const list = await ensureSquadList();
        const validPlayers = list.filter((p) => p.uid > 0 && p.refKey);
        if (validPlayers.length === 0) {
          pushToast("Không tìm thấy cầu thủ trong đội hình", undefined, "warning");
          return;
        }
        const specs: Array<{
          path: string;
          name: string;
          target: string;
          display: string;
        }> = [
          { path: "fitness", name: "condition", target: "10000", display: "10,000" },
          { path: "fitness", name: "sharpness", target: "10000", display: "10,000" },
          { path: "fitness", name: "fatigue", target: "-300", display: "-300" },
          { path: "fitness", name: "morale", target: "20", display: "20" },
        ];
        for (const p of validPlayers) {
          for (const sp of specs) {
            createdRules.push({
              id: `${saveGuid}::player::${p.uid}::${sp.path}::${sp.name}`,
              saveGuid,
              entityCategory: "player",
              entityKind: "person",
              entityUid: p.uid,
              entityRefKey: p.refKey,
              entityName: p.name,
              fieldPath: sp.path,
              fieldName: sp.name,
              fieldKind: "number",
              targetValue: sp.target,
              displayValue: sp.display,
              enabled: true,
              allowIncreaseOnly: false,
              createdAt: nowIso,
            });
          }
        }
      } else if (presetId === "veterans_no_decline") {
        const list = await ensureSquadList();
        const veterans = list.filter(
          (p) => p.uid > 0 && p.refKey && (p.age ?? 0) >= 30
        );
        if (veterans.length === 0) {
          pushToast(
            "Không có lão tướng ≥30 tuổi trong đội hình hiện tại",
            "Preset này áp dụng cho các cầu thủ từ 30 tuổi trở lên.",
            "info"
          );
          return;
        }
        const attrSpecs = [
          { name: "pace", label: "Pace" },
          { name: "acceleration", label: "Acceleration" },
          { name: "stamina", label: "Stamina" },
          { name: "natural fitness", label: "Natural Fitness" },
          { name: "agility", label: "Agility" },
          { name: "player_ca", label: "CA" },
        ];
        const readValues = new Map<string, string>();
        if (bridgeHasRamDirectBatch()) {
          try {
            const readEdits: RamDirectBatchEdit[] = [];
            for (const p of veterans) {
              for (const sp of attrSpecs) {
                readEdits.push({
                  key: `${p.uid}::${sp.name}`,
                  refKey: p.refKey,
                  uid: p.uid,
                  sectionGroup: "PlayerAttributeSections",
                  path: "attributes",
                  name: sp.name,
                  value: "",
                  mode: "read",
                });
              }
            }
            const readRes = await bridgeApi.ramDirectBatch(readEdits);
            for (const r of readRes.results ?? []) {
              if (r.ok && r.value && /^\d+$/.test(r.value.trim())) {
                readValues.set(r.key, r.value.trim());
              }
            }
          } catch {
            // Fall back cleanly if RAM Turbo read isn't available yet
          }
        }
        for (const p of veterans) {
          for (const sp of attrSpecs) {
            const liveVal =
              readValues.get(`${p.uid}::${sp.name}`) ??
              (sp.name === "player_ca" && p.ca > 0 ? String(p.ca) : "");
            if (!liveVal) continue;
            createdRules.push({
              id: `${saveGuid}::player::${p.uid}::attributes::${sp.name}`,
              saveGuid,
              entityCategory: "player",
              entityKind: "person",
              entityUid: p.uid,
              entityRefKey: p.refKey,
              entityName: p.name,
              fieldPath: "attributes",
              fieldName: sp.name,
              fieldKind: "number",
              targetValue: liveVal,
              displayValue: sp.name === "player_ca" ? `${liveVal}/200` : `${liveVal}/20`,
              enabled: true,
              allowIncreaseOnly: true,
              createdAt: nowIso,
            });
          }
        }
      } else if (presetId === "squad_model_citizen") {
        const list = await ensureSquadList();
        const validPlayers = list.filter((p) => p.uid > 0 && p.refKey);
        if (validPlayers.length === 0) {
          pushToast("Không tìm thấy cầu thủ trong đội hình", undefined, "warning");
          return;
        }
        for (const p of validPlayers) {
          createdRules.push(
            {
              id: `${saveGuid}::player::${p.uid}::details::professionalism`,
              saveGuid,
              entityCategory: "player",
              entityKind: "person",
              entityUid: p.uid,
              entityRefKey: p.refKey,
              entityName: p.name,
              fieldPath: "details",
              fieldName: "professionalism",
              fieldKind: "number",
              targetValue: "18",
              displayValue: "18/20",
              enabled: true,
              allowIncreaseOnly: true,
              createdAt: nowIso,
            },
            {
              id: `${saveGuid}::player::${p.uid}::attributes::determination`,
              saveGuid,
              entityCategory: "player",
              entityKind: "person",
              entityUid: p.uid,
              entityRefKey: p.refKey,
              entityName: p.name,
              fieldPath: "attributes",
              fieldName: "determination",
              fieldKind: "number",
              targetValue: "17",
              displayValue: "17/20",
              enabled: true,
              allowIncreaseOnly: true,
              createdAt: nowIso,
            }
          );
        }
      } else if (presetId === "club_finances_lock") {
        try {
          const clubEnt = await bridgeApi.loadEntity({
            target: "club",
            sections: "details",
          });
          const targets = clubEnt.fields.filter((f) => {
            if (f.isReadOnly) return false;
            const n = normalizeSearch(f.name);
            return (
              /\b(balance|so du|ngan quy|transfer budget|ngan sach chuyen nhuong|wage budget|quy luong|ngan sach luong)\b/i.test(
                n
              ) &&
              !/\b(remaining|con lai|spent|da chi|committed|percent|phan tram)\b/i.test(
                n
              )
            );
          });
          if (targets.length === 0) {
            pushToast(
              "Không tìm thấy trường Tài chính khả dụng trên CLB hiện tại",
              undefined,
              "warning"
            );
            return;
          }
          for (const f of targets.slice(0, 4)) {
            const val = (f.value ?? "").trim();
            if (!val) continue;
            createdRules.push({
              id: `${saveGuid}::club::${clubEnt.uid}::${f.path}::${f.name}`,
              saveGuid,
              entityCategory: "club",
              entityKind: "club",
              entityUid: clubEnt.uid,
              entityRefKey: clubEnt.refKey,
              entityName: clubEnt.name,
              fieldPath: f.path,
              fieldName: f.name,
              fieldKind: f.kind,
              targetValue: val,
              displayValue: formatFieldDisplay(f, val, currencySym),
              enabled: true,
              allowIncreaseOnly: true,
              createdAt: nowIso,
            });
          }
        } catch (err) {
          pushToast(
            "Không thể đọc ngân sách CLB hiện tại",
            err instanceof Error ? err.message : String(err),
            "error"
          );
          return;
        }
      }

      if (createdRules.length === 0) {
        pushToast("Không tạo được quy tắc đóng băng mới", undefined, "info");
        return;
      }

      const incomingIds = new Set(createdRules.map((r) => r.id));
      const next = [
        ...createdRules,
        ...freezesRef.current.filter((r) => !incomingIds.has(r.id)),
      ];
      freezesRef.current = next;
      setFreezes(next);
      await desktopApi.saveFreezes(next).catch(() => {});
      pushToast(
        `Đã thêm ${createdRules.length} quy tắc đóng băng thông minh`,
        "Bật Auto-Keep hoặc bấm 'Áp dụng ngay' để duy trì tự động.",
        "success"
      );
    },
    [getActiveCurrencySymbol, getActiveSaveGuid, pushToast]
  );

  const handleEnforceFreezes = useCallback(
    async (silent = false) => {
      if (!statusRef.current?.ready) {
        if (!silent) {
          pushToast(
            "Chưa kết nối FM27 / Chưa nạp Save",
            "Hãy mở game FM27 và nạp file save trước khi kiểm tra đóng băng.",
            "warning"
          );
        }
        return;
      }
      if (enforcingRef.current) return;

      await hydrationPromiseRef.current;
      const startSaveGuid = getActiveSaveGuid();

      await runExclusiveBridgeJob(async () => {
        if (enforcingRef.current) return;
        if (!statusRef.current?.ready) {
          if (!silent) {
            pushToast(
              "Chưa kết nối FM27 / Chưa nạp Save",
              "Mất kết nối FM27 Bridge trước khi kiểm tra đóng băng.",
              "warning"
            );
          }
          return;
        }
        if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
          if (!silent) {
            pushToast(
              "Đã chuyển file save",
              "Dừng tiến trình đóng băng hàng loạt để bảo vệ dữ liệu.",
              "warning"
            );
          }
          return;
        }

        const enabledRules = freezesRef.current.filter(
          (r) =>
            r.enabled &&
            (startSaveGuid === 0 || r.saveGuid === startSaveGuid)
        );

        if (enabledRules.length === 0) {
          if (!silent) {
            pushToast(
              "Không có quy tắc đóng băng nào đang bật",
              "Hãy bấm biểu tượng bông tuyết ❄ trên chỉ số trong Trình sửa để khóa.",
              "info"
            );
          }
          return;
        }

        enforcingRef.current = true;
        setEnforcingFreezes(true);

        const enforcedTimestamps = new Map<string, string>();
        const raisedFloors = new Map<
          string,
          { targetValue: string; displayValue: string; enforcedAt: string }
        >();
        let driftedFixedCount = 0;
        let raisedFloorCount = 0;
        let verifiedRules = 0;
        let failedGroups = 0;
        let failedWrites = 0;
        let abortedSaveSwitch = false;

        // [v6.2.0] Direct RAM Multi-Person Batch fast path for person freeze rules
        const canUseRamBatch = bridgeHasRamDirectBatch();
        const ramCandidateRules: FreezeRule[] = [];
        const nativeFallbackRules: FreezeRule[] = [];
        for (const r of enabledRules) {
          if (canUseRamBatch && r.entityKind === "person") {
            ramCandidateRules.push(r);
          } else {
            nativeFallbackRules.push(r);
          }
        }

        let totalGroupCount = 0;

        try {
          if (ramCandidateRules.length > 0) {
            if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
              abortedSaveSwitch = true;
              if (!silent) {
                pushToast(
                  "Đã chuyển file save",
                  "Dừng tiến trình đóng băng hàng loạt để bảo vệ dữ liệu.",
                  "warning"
                );
              }
            } else {
              setEnforceProgress({
                current: 1,
                total: Math.max(1, ramCandidateRules.length),
                label: `Xác minh RAM trực tiếp (${ramCandidateRules.length} quy tắc)...`,
              });

              const modeByRuleId = new Map<string, ReturnType<typeof resolveFreezeRamBatchMode>>();
              const ramEdits: RamDirectBatchEdit[] = ramCandidateRules.map(
                (r) => {
                  const isInverse = isInverseFreezeField(r);
                  const mode = resolveFreezeRamBatchMode(r, isInverse);
                  modeByRuleId.set(r.id, mode);
                  const sectionGroup =
                    r.entityCategory === "staff"
                      ? "StaffDetailsSections"
                      : r.entityCategory === "player"
                      ? "PlayerAttributeSections"
                      : "";
                  return {
                    key: r.id,
                    refKey: r.entityRefKey || "",
                    uid: r.entityUid || inferUidFromRefKey(r.entityRefKey),
                    sectionGroup,
                    path: r.fieldPath || "",
                    name: r.fieldName || "",
                    value: String(r.targetValue),
                    mode,
                    expectedPrev: "",
                  };
                }
              );

              try {
                const ramRes = await bridgeApi.ramDirectBatch(ramEdits);
                if (
                  startSaveGuid > 0 &&
                  getActiveSaveGuid() !== startSaveGuid
                ) {
                  abortedSaveSwitch = true;
                  if (!silent) {
                    pushToast(
                      "Đã chuyển file save",
                      "Dừng tiến trình đóng băng hàng loạt để bảo vệ dữ liệu.",
                      "warning"
                    );
                  }
                } else {
                  const ramNow = new Date().toISOString();
                  const currencySym = getActiveCurrencySymbol();
                  const postRamActiveIds = new Set(
                    freezesRef.current.filter((r) => r.enabled).map((r) => r.id)
                  );
                  const partition = partitionRamBatchResults(
                    ramCandidateRules,
                    (r) => r.id,
                    ramRes
                  );

                  const openMutations: Array<{
                    uid: number;
                    refKey?: string;
                    fieldPath: string;
                    fieldName: string;
                    value: string;
                    displayValue?: string;
                  }> = [];
                  const vaultBatchByEntity = new Map<
                    string,
                    {
                      entity: EntityResponse;
                      edits: Array<{
                        field: FieldItem;
                        updatedField: FieldItem;
                        prevValue: string;
                        newValue: string;
                      }>;
                    }
                  >();

                  for (const { item: rule, result } of partition.written) {
                    const finalVal =
                      result.value !== undefined && result.value !== ""
                        ? result.value
                        : String(rule.targetValue);
                    const prevVal =
                      result.previousValue !== undefined &&
                      result.previousValue !== ""
                        ? result.previousValue
                        : finalVal;
                    driftedFixedCount += 1;
                    verifiedRules += 1;
                    if (postRamActiveIds.has(rule.id)) {
                      enforcedTimestamps.set(rule.id, ramNow);
                    }
                    openMutations.push({
                      uid: rule.entityUid,
                      refKey: rule.entityRefKey,
                      fieldPath: rule.fieldPath,
                      fieldName: rule.fieldName,
                      value: finalVal,
                      displayValue: result.displayValue,
                    });

                    const sectionGroup =
                      rule.entityCategory === "staff"
                        ? "StaffDetailsSections"
                        : "PlayerAttributeSections";
                    const built = buildSyntheticRamEntityAndEdit({
                      openEntity: entityRef.current,
                      refKey: rule.entityRefKey,
                      uid: rule.entityUid,
                      name: rule.entityName,
                      isPlayer: rule.entityCategory !== "staff",
                      fieldGroup: sectionGroup,
                      fieldPath: rule.fieldPath,
                      fieldName: rule.fieldName,
                      prevValue: prevVal,
                      newValue: finalVal,
                      displayValue: result.displayValue,
                    });
                    const entKey = `${rule.entityCategory}::${rule.entityUid}`;
                    const bucket = vaultBatchByEntity.get(entKey);
                    if (!bucket) {
                      vaultBatchByEntity.set(entKey, {
                        entity: built.entity,
                        edits: [built.edit],
                      });
                    } else {
                      bucket.edits.push(built.edit);
                    }
                  }

                  for (const { item: rule, result } of partition.skipped) {
                    if (!postRamActiveIds.has(rule.id)) continue;
                    verifiedRules += 1;
                    enforcedTimestamps.set(rule.id, ramNow);

                    // Preserve allowIncreaseOnly growth-floor raising when live RAM > locked target
                    if (
                      modeByRuleId.get(rule.id) === "enforce_min" &&
                      !isInverseFreezeField(rule)
                    ) {
                      const liveValStr =
                        result.value !== undefined && result.value !== ""
                          ? result.value
                          : result.previousValue;
                      if (liveValStr !== undefined && liveValStr.trim() !== "") {
                        const liveNum = Number(liveValStr.trim());
                        const targetNum = Number(String(rule.targetValue ?? "").trim());
                        if (
                          Number.isFinite(liveNum) &&
                          Number.isFinite(targetNum) &&
                          liveNum > targetNum
                        ) {
                          const synthField = enrichField({
                            id: rule.id,
                            group:
                              rule.entityCategory === "staff"
                                ? "StaffDetailsSections"
                                : "PlayerAttributeSections",
                            path: rule.fieldPath,
                            name: rule.fieldName,
                            kind: rule.fieldKind,
                            value: liveValStr,
                            displayValue: result.displayValue ?? liveValStr,
                            isReadOnly: false,
                          });
                          const nextDisplayVal =
                            result.displayValue ||
                            formatFieldDisplay(synthField, liveValStr, currencySym) ||
                            liveValStr;
                          raisedFloors.set(rule.id, {
                            targetValue: liveValStr,
                            displayValue: nextDisplayVal,
                            enforcedAt: ramNow,
                          });
                          raisedFloorCount += 1;
                        }
                      }
                    }
                  }

                  for (const { item: rule } of partition.fallback) {
                    if (postRamActiveIds.has(rule.id)) {
                      nativeFallbackRules.push(rule);
                    }
                  }

                  for (const _rej of partition.rejected) {
                    failedWrites += 1;
                  }

                  for (const bucket of vaultBatchByEntity.values()) {
                    await recordVaultEdits(bucket.entity, bucket.edits);
                  }

                  if (openMutations.length > 0) {
                    syncOpenEntityFromRamMutations(openMutations);
                  }
                }
              } catch (err) {
                if (isConnectionOrTimeoutError(err)) {
                  failedGroups += 1;
                } else {
                  nativeFallbackRules.push(...ramCandidateRules);
                }
              }
            }
          }

          const groups = new Map<
            string,
            {
              entityKind: EntityKind;
              entityUid: number;
              entityRefKey: string;
              entityName: string;
              rules: FreezeRule[];
            }
          >();

          if (!abortedSaveSwitch) {
            for (const r of nativeFallbackRules) {
              const gKey = `${r.entityKind}::${r.entityUid}`;
              const existing = groups.get(gKey);
              if (!existing) {
                groups.set(gKey, {
                  entityKind: r.entityKind,
                  entityUid: r.entityUid,
                  entityRefKey: r.entityRefKey,
                  entityName: r.entityName,
                  rules: [r],
                });
              } else {
                existing.rules.push(r);
                if (!existing.entityRefKey && r.entityRefKey) {
                  existing.entityRefKey = r.entityRefKey;
                }
              }
            }
          }

          const groupList = Array.from(groups.values());
          totalGroupCount = groupList.length;

          for (let i = 0; i < groupList.length; i++) {
            // Fix [C6]: Abort loop immediately on save switch
            if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
              abortedSaveSwitch = true;
              if (!silent) {
                pushToast(
                  "Đã chuyển file save",
                  "Dừng tiến trình đóng băng hàng loạt để bảo vệ dữ liệu.",
                  "warning"
                );
              }
              break;
            }

            const group = groupList[i];

            // Re-check live freezesRef before loading (skip rules paused/deleted mid-run)
            const preCheckActiveIds = new Set(
              freezesRef.current.filter((r) => r.enabled).map((r) => r.id)
            );
            const pendingRules = group.rules.filter((r) =>
              preCheckActiveIds.has(r.id)
            );
            if (pendingRules.length === 0) continue;

            setEnforceProgress({
              current: i + 1,
              total: groupList.length,
              label: group.entityName,
            });

            try {
              const params = resolveEntityLoadParams(
                group.entityKind,
                group.entityUid,
                group.entityRefKey
              );
              if (!params) {
                failedGroups += 1;
                continue;
              }

              // ALWAYS read live FM27 RAM (never skip fetch using stale React state!)
              const liveEntity = await bridgeApi.loadEntity({
                ...params,
                sections: "details",
              });
              markBackgroundBridgeEntityLoad(liveEntity);

              // Fix [C6]: Re-check saveGuid & verify UID after loadEntity
              if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
                abortedSaveSwitch = true;
                if (!silent) {
                  pushToast(
                    "Đã chuyển file save",
                    "Dừng tiến trình đóng băng hàng loạt để bảo vệ dữ liệu.",
                    "warning"
                  );
                }
                break;
              }
              if (
                group.entityUid > 0 &&
                liveEntity.uid > 0 &&
                liveEntity.uid !== group.entityUid
              ) {
                failedGroups += 1;
                continue;
              }

              // Re-check freezesRef AGAIN after awaiting loadEntity
              const postLoadActiveMap = new Map(
                freezesRef.current
                  .filter((r) => r.enabled)
                  .map((r) => [r.id, r])
              );

              const toWrite: Array<{
                id: string;
                value: string;
                rule: FreezeRule;
                field: FieldItem;
              }> = [];

              const now = new Date().toISOString();
              for (const rule of pendingRules) {
                const liveRule = postLoadActiveMap.get(rule.id);
                if (!liveRule) continue;

                const liveField = findMatchingLiveField(
                  liveEntity.fields,
                  liveRule.fieldPath,
                  liveRule.fieldName
                );
                if (!liveField || liveField.isReadOnly) continue;

                const liveVal = normalizeComparableValue(
                  liveField,
                  liveField.value
                );
                const targetVal = normalizeComparableValue(
                  liveField,
                  liveRule.targetValue
                );

                if (liveRule.allowIncreaseOnly) {
                  const rawLiveStr = (liveField.value ?? "").trim();
                  const rawTargetStr = (liveRule.targetValue ?? "").trim();
                  const liveNum =
                    rawLiveStr !== "" ? Number(rawLiveStr) : Number.NaN;
                  const targetNum =
                    rawTargetStr !== "" ? Number(rawTargetStr) : Number.NaN;
                  const fieldSem =
                    liveField.semanticType ??
                    (liveRule as FreezeRule & { fieldSemanticType?: string })
                      .fieldSemanticType;
                  // Fix [HIGH-6]: Never raise growth floor on inverse (lower-is-better) stats or negative dynamic PA (-10/-9/...)
                  const canRaiseGrowthFloor =
                    !isInverseFreezeField(liveRule, liveField) &&
                    !(fieldSem === "ability200" && targetNum < 0);

                  if (
                    canRaiseGrowthFloor &&
                    Number.isFinite(liveNum) &&
                    Number.isFinite(targetNum)
                  ) {
                    if (liveNum > targetNum) {
                      const nextTargetVal = String(liveField.value);
                      const nextDisplayVal =
                        liveField.displayValue ||
                        formatFieldDisplay(
                          liveField,
                          nextTargetVal,
                          getActiveCurrencySymbol()
                        ) ||
                        nextTargetVal;
                      raisedFloors.set(liveRule.id, {
                        targetValue: nextTargetVal,
                        displayValue: nextDisplayVal,
                        enforcedAt: now,
                      });
                      enforcedTimestamps.set(liveRule.id, now);
                      raisedFloorCount += 1;
                      verifiedRules += 1;
                      continue;
                    }
                    if (liveNum < targetNum) {
                      toWrite.push({
                        id: liveField.id,
                        value: liveRule.targetValue,
                        rule: liveRule,
                        field: liveField,
                      });
                      continue;
                    }
                    verifiedRules += 1;
                    enforcedTimestamps.set(liveRule.id, now);
                    continue;
                  }
                }

                if (liveVal !== targetVal) {
                  toWrite.push({
                    id: liveField.id,
                    value: liveRule.targetValue,
                    rule: liveRule,
                    field: liveField,
                  });
                } else {
                  verifiedRules += 1;
                  enforcedTimestamps.set(liveRule.id, now);
                }
              }

              const updatedFieldMap = new Map<string, FieldItem>();
              const overwrittenStableKeys = new Set<string>();
              const enforcedVaultEdits: Array<{
                field: FieldItem;
                updatedField: FieldItem;
                prevValue: string;
                newValue: string;
              }> = [];

              if (toWrite.length > 0) {
                // Fix [C6]: Re-check saveGuid right before batchSetFields
                if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
                  abortedSaveSwitch = true;
                  if (!silent) {
                    pushToast(
                      "Đã chuyển file save",
                      "Dừng tiến trình đóng băng hàng loạt để bảo vệ dữ liệu.",
                      "warning"
                    );
                  }
                  break;
                }

                const res = await bridgeApi.batchSetFields(
                  toWrite.map((w) => ({ id: w.id, value: w.value }))
                );
                const resById = new Map(res.results.map((r) => [r.id, r]));
                const ts = new Date().toISOString();

                for (const w of toWrite) {
                  const r = resById.get(w.id);
                  if (r?.ok) {
                    const finalVal =
                      r.value !== undefined && r.value !== ""
                        ? r.value
                        : w.value;
                    const updatedField = applyWrittenFieldState(
                      w.field,
                      finalVal,
                      r.displayValue
                    );
                    driftedFixedCount += 1;
                    verifiedRules += 1;
                    enforcedTimestamps.set(w.rule.id, ts);
                    updatedFieldMap.set(w.id, updatedField);
                    overwrittenStableKeys.add(w.field.stableKey);
                    enforcedVaultEdits.push({
                      field: w.field,
                      updatedField,
                      prevValue: w.field.value,
                      newValue: updatedField.value,
                    });
                  } else {
                    failedWrites += 1;
                  }
                }
              }

              // Fix [C4]: Sync Vault when Enforce writes values into RAM so Vault never lies about RAM state
              if (enforcedVaultEdits.length > 0) {
                await recordVaultEdits(liveEntity, enforcedVaultEdits);
              }

              // Sync open Editor cleanly (Fix [M6]: defer via editorScopeDirtyRef if instantTimers active!)
              if (
                entityRef.current &&
                entityRef.current.uid === group.entityUid &&
                entityRef.current.kind === group.entityKind
              ) {
                if (Object.keys(instantTimers.current).length > 0) {
                  editorScopeDirtyRef.current = true;
                } else {
                  const nextFields = liveEntity.fields.map(
                    (f) => updatedFieldMap.get(f.id) ?? f
                  );
                  adoptFreshOpenEntity(
                    { ...liveEntity, fields: nextFields },
                    overwrittenStableKeys.size > 0
                      ? overwrittenStableKeys
                      : undefined
                  );
                }
              }
            } catch {
              failedGroups += 1;
            }
          }

          if (enforcedTimestamps.size > 0 || raisedFloors.size > 0) {
            const nextFreezes = freezesRef.current.map((r) => {
              const raised = raisedFloors.get(r.id);
              if (raised) {
                return {
                  ...r,
                  targetValue: raised.targetValue,
                  displayValue: raised.displayValue,
                  lastEnforcedAt: raised.enforcedAt,
                };
              }
              return enforcedTimestamps.has(r.id)
                ? { ...r, lastEnforcedAt: enforcedTimestamps.get(r.id)! }
                : r;
            });
            freezesRef.current = nextFreezes;
            setFreezes(nextFreezes);
            await desktopApi.saveFreezes(nextFreezes).catch(() => {});
          }

          if (driftedFixedCount > 0) {
            bumpCompareCache();
            refreshStatus();
            refreshActiveSquadOrStaff();
          }

          if (abortedSaveSwitch) {
            // Save switch warning toast already emitted
          } else if (driftedFixedCount > 0) {
            const raisedNote =
              raisedFloorCount > 0
                ? ` · Nâng sàn ${raisedFloorCount} chỉ số tăng tự nhiên`
                : "";
            if (failedGroups > 0 || failedWrites > 0) {
              pushToast(
                `Đã khóa lại ${driftedFixedCount} chỉ số bị trôi (có lỗi)`,
                `${
                  failedGroups > 0
                    ? `${failedGroups} đối tượng lỗi kết nối`
                    : `${failedWrites} chỉ số ghi thất bại`
                } · Đã xác minh ${verifiedRules} quy tắc${raisedNote}.`,
                "warning"
              );
            } else {
              pushToast(
                `Đã khóa lại ${driftedFixedCount} chỉ số bị trôi`,
                `Đã xác minh ${verifiedRules} quy tắc trực tiếp từ RAM FM27${raisedNote}.`,
                "success"
              );
            }
          } else if (raisedFloorCount > 0 && failedGroups === 0 && failedWrites === 0) {
            if (!silent) {
              pushToast(
                `Đã nâng sàn ${raisedFloorCount} chỉ số tăng tự nhiên`,
                `Giữ nguyên đà phát triển và xác minh ${verifiedRules} quy tắc từ RAM FM27.`,
                "success"
              );
            }
          } else if (failedGroups > 0 || failedWrites > 0) {
            if (!silent) {
              pushToast(
                "Kiểm tra đóng băng gặp lỗi",
                `Không thể xác minh ${
                  failedGroups > 0
                    ? `${failedGroups}/${Math.max(failedGroups, totalGroupCount)} đối tượng`
                    : `${failedWrites} chỉ số`
                }${
                  verifiedRules > 0
                    ? ` (đã xác minh ${verifiedRules} quy tắc khác)`
                    : ""
                }.`,
                verifiedRules > 0 ? "warning" : "error"
              );
            }
          } else if (!silent) {
            if (verifiedRules > 0) {
              pushToast(
                "Tất cả chỉ số đóng băng đều đang đúng giá trị",
                `Đã xác minh trực tiếp ${verifiedRules} quy tắc từ RAM FM27.`,
                "info"
              );
            } else {
              pushToast(
                "Không xác minh được quy tắc đóng băng nào",
                "Các chỉ số đã khóa hiện không tìm thấy hoặc ở trạng thái chỉ đọc.",
                "warning"
              );
            }
          }
        } finally {
          enforcingRef.current = false;
          setEnforcingFreezes(false);
          setEnforceProgress(null);
          if (editorScopeDirtyRef.current && entityRef.current) {
            await refreshOpenEntityIfDirty();
          }
        }
      });
    },
    [
      adoptFreshOpenEntity,
      bumpCompareCache,
      getActiveCurrencySymbol,
      getActiveSaveGuid,
      markBackgroundBridgeEntityLoad,
      pushToast,
      recordVaultEdits,
      refreshActiveSquadOrStaff,
      refreshOpenEntityIfDirty,
      refreshStatus,
      resolveEntityLoadParams,
      runExclusiveBridgeJob,
      syncOpenEntityFromRamMutations,
    ]
  );

  // =========================================================================
  // Derived Save-Scoped Maps & Counts
  // =========================================================================

  const sessionSaveGuid =
    status?.saveGuid || lastSaveGuid || lastSaveGuidRef.current || 0;
  const currentSaveGuid = computePersistentCareerId(status) || sessionSaveGuid;
  const careerSaveLabel = useMemo(
    () => formatCareerSaveLabel(status),
    [status?.manager?.name, status?.gameStartDate, status?.club?.name]
  );
  const currencySymbol =
    status?.currencySymbol ||
    extractCurrencySymbol(status?.club?.remainingWageText);
  const isConnected = Boolean(status?.connected);
  const isReady = Boolean(status?.connected && status?.ready);

  const dashboardSquad = useMemo(
    () => (firstTeamSquad.length > 0 ? firstTeamSquad : squad),
    [firstTeamSquad, squad]
  );

  const compareSquadPool = useMemo(() => {
    const map = new Map<number, SquadPlayer>();
    for (const p of firstTeamSquad) map.set(p.uid, p);
    for (const p of squad) map.set(p.uid, p);
    return Array.from(map.values());
  }, [firstTeamSquad, squad]);

  // One-time transparent migration: consolidate legacy ephemeral FM27 session
  // saveGuids (< 100M) belonging to this career into the stable careerSaveId.
  const legacyMigrationSigRef = useRef<string>("");
  useEffect(() => {
    if (!isReady || currentSaveGuid < 100_000_000) return;
    const mgrUid = status?.manager?.uid ?? 0;
    const clubUid = status?.club?.uid ?? 0;
    if (mgrUid <= 0 && clubUid <= 0) return;
    const squadUids = compareSquadPool.map((p) => p.uid);
    const sig = `${currentSaveGuid}:${mgrUid}:${clubUid}:${squadUids.length}`;
    if (legacyMigrationSigRef.current === sig) return;
    legacyMigrationSigRef.current = sig;

    let cancelled = false;
    void (async () => {
      await hydrationPromiseRef.current;
      if (cancelled) return;
      const res = migrateLegacyCareerRecords({
        careerId: currentSaveGuid,
        managerUid: mgrUid,
        clubUid,
        squadUids,
        vault: vaultRef.current,
        actionLog: actionLogRef.current,
        freezes: freezesRef.current,
        devSnapshots: devSnapshotsRef.current,
      });
      if (!res.changed || cancelled) return;
      if (res.vaultChanged) {
        vaultRef.current = res.vault;
        setVault(res.vault);
        await desktopApi.saveVault(res.vault).catch(() => {});
      }
      if (res.actionLogChanged) {
        actionLogRef.current = res.actionLog;
        setActionLog(res.actionLog);
        await desktopApi.saveActionLog(res.actionLog).catch(() => {});
      }
      if (res.freezesChanged) {
        freezesRef.current = res.freezes;
        setFreezes(res.freezes);
        await desktopApi.saveFreezes(res.freezes).catch(() => {});
      }
      if (res.devSnapshotsChanged) {
        await persistDevSnapshots(res.devSnapshots);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    isReady,
    currentSaveGuid,
    status?.manager?.uid,
    status?.club?.uid,
    compareSquadPool,
    persistDevSnapshots,
  ]);

  const activeFreezeCount = useMemo(
    () =>
      freezes.filter(
        (r) =>
          r.enabled && (currentSaveGuid === 0 || r.saveGuid === currentSaveGuid)
      ).length,
    [freezes, currentSaveGuid]
  );

  const activeVaultCount = useMemo(
    () =>
      vault.filter(
        (r) =>
          !r.restored &&
          (currentSaveGuid === 0 || r.saveGuid === currentSaveGuid)
      ).length,
    [vault, currentSaveGuid]
  );

  const entityVaultMap = useMemo(() => {
    const map: Record<string, VaultRecord> = {};
    if (!entity) return map;
    for (const r of vault) {
      if (r.restored) continue;
      if (currentSaveGuid !== 0 && r.saveGuid !== currentSaveGuid) continue;
      if (r.entityUid === entity.uid && r.entityKind === entity.kind) {
        const key = `${r.fieldPath}::${r.fieldName}`;
        // vault is sorted newest-first -> never let older records overwrite newer ones
        if (!(key in map)) {
          map[key] = r;
        }
      }
    }
    return map;
  }, [vault, entity, currentSaveGuid]);

  const entityFreezeMap = useMemo(() => {
    const map: Record<string, FreezeRule> = {};
    if (!entity) return map;
    for (const r of freezes) {
      if (currentSaveGuid !== 0 && r.saveGuid !== currentSaveGuid) continue;
      if (r.entityUid === entity.uid && r.entityKind === entity.kind) {
        const key = `${r.fieldPath}::${r.fieldName}`;
        if (!(key in map)) {
          map[key] = r;
        }
      }
    }
    return map;
  }, [freezes, entity, currentSaveGuid]);

  const currentEntityDevSnapshots = useMemo(() => {
    if (!entity || entity.kind !== "person" || !entity.isPlayer) return [];
    return getPlayerDevSnapshots(devSnapshots, currentSaveGuid, entity.uid);
  }, [devSnapshots, currentSaveGuid, entity]);

  // Sync persisted Fortress Safety switches to Bridge whenever connected
  useEffect(() => {
    if (!settingsLoadedRef.current || !isConnected) return;
    void bridgeApi
      .setSafetySettings({ readOnlyMode, ramWritesDisabled })
      .catch(() => null);
  }, [isConnected, readOnlyMode, ramWritesDisabled]);

  // Refresh live match status when opening Freeze view with Auto-Freeze active
  useEffect(() => {
    if (tab !== "freeze" || !freezeAutoEnabled || !isReady) return;
    let active = true;
    bridgeApi
      .getLiveMatch()
      .then((res) => {
        if (!active) return;
        const matchActive = Boolean(res?.ok && res?.inMatch);
        inMatchRef.current = matchActive;
        setInMatch(matchActive);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tab, freezeAutoEnabled, isReady]);

  const effectiveInMatch = Boolean(status?.inMatch || inMatch);
  const autoFreezePause = useMemo(
    () =>
      shouldPauseAutoFreeze({
        readOnlyMode,
        inMatch: effectiveInMatch,
        circuitOpen: Boolean(status?.ramTurbo?.circuitOpen),
        connected: isConnected,
        saveReady: isReady,
      }),
    [
      readOnlyMode,
      effectiveInMatch,
      status?.ramTurbo?.circuitOpen,
      isConnected,
      isReady,
    ]
  );

  // Auto-Enforce Interval Timer (strictly skips when user is editing, busy, or safety-paused)
  useEffect(() => {
    if (
      !freezeAutoEnabled ||
      activeFreezeCount === 0 ||
      !isReady ||
      autoFreezePause.paused
    ) {
      return;
    }
    const ms = Math.max(5, freezeIntervalSec) * 1000;
    const timer = setInterval(() => {
      if (
        !statusRef.current?.ready ||
        readOnlyModeRef.current ||
        statusRef.current?.ramTurbo?.circuitOpen ||
        statusRef.current?.inMatch ||
        inMatchRef.current ||
        enforcingRef.current ||
        applyingRef.current ||
        massEditingRef.current ||
        restoringRef.current ||
        loadingEntityRef.current ||
        Object.keys(draftsRef.current).length > 0 ||
        Object.keys(instantTimers.current).length > 0
      ) {
        return;
      }
      void (async () => {
        const liveMatch = await bridgeApi.getLiveMatch().catch(() => null);
        if (liveMatch?.ok && liveMatch.inMatch) {
          inMatchRef.current = true;
          setInMatch(true);
          return;
        }
        if (liveMatch?.ok && !liveMatch.inMatch && inMatchRef.current) {
          inMatchRef.current = false;
          setInMatch(false);
        }
        if (
          readOnlyModeRef.current ||
          !statusRef.current?.ready ||
          statusRef.current?.ramTurbo?.circuitOpen
        ) {
          return;
        }
        handleEnforceFreezes(true);
      })();
    }, ms);
    return () => clearInterval(timer);
  }, [
    freezeAutoEnabled,
    freezeIntervalSec,
    activeFreezeCount,
    isReady,
    autoFreezePause.paused,
    handleEnforceFreezes,
  ]);

  // =========================================================================
  // Universal Mass Edit Engine (Squad + Staff + Database Scout + Shortlists)
  // =========================================================================

  const runMassEditTargets = useCallback(
    async (
      targets: MassEditTarget[],
      mode: MassEditMode,
      options?: {
        skipClubAuditRefresh?: boolean;
        reporter?: ChangeConfirmProgressReporter;
        confirmIdByTarget?: Map<MassEditTarget, string>;
      }
    ) => {
      const reporter = options?.reporter;
      const getConfirmId = (t: MassEditTarget) =>
        options?.confirmIdByTarget?.get(t) ?? t.refKey;

      if (readOnlyModeRef.current) {
        if (reporter) {
          for (const t of targets) {
            reporter.setItemStatus(
              getConfirmId(t),
              "error",
              "Chế độ Chỉ Đọc đang bật"
            );
          }
        }
        pushToast(
          "Chế độ Chỉ Đọc đang bật",
          "Hãy tắt Chế độ Chỉ Đọc trong Công tắc An toàn (Chẩn đoán) trước khi sửa hàng loạt.",
          "warning"
        );
        return;
      }

      if (!statusRef.current?.ready) {
        if (reporter) {
          for (const t of targets) {
            reporter.setItemStatus(
              getConfirmId(t),
              "error",
              "Chưa kết nối FM27 / Chưa nạp Save"
            );
          }
        }
        pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy mở game FM27 và nạp file save trước khi sửa hàng loạt.",
          "warning"
        );
        return;
      }
      if (targets.length === 0 || massEditingRef.current) return;

      // Cancel & rollback pending instant timers before mass edit
      clearAllInstantTimers(true);
      const startSaveGuid = getActiveSaveGuid();

      await runExclusiveBridgeJob(async () => {
        if (massEditingRef.current) return;
        if (!statusRef.current?.ready) {
          pushToast(
            "Chưa kết nối FM27 / Chưa nạp Save",
            "Mất kết nối FM27 Bridge trước khi sửa hàng loạt.",
            "error"
          );
          return;
        }
        if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
          pushToast(
            "Đã chuyển file save",
            "Dừng tiến trình sửa hàng loạt để bảo vệ dữ liệu.",
            "warning"
          );
          return;
        }

        massEditingRef.current = true;
        setMassBusy(true);
        setMassProgress({
          active: true,
          current: 0,
          total: targets.length,
          label: targets[0]?.name || "",
        });

        const isActionMode =
          mode.type === "heal_injuries" || mode.type === "remove_bans";
        const allClubs = targets.every((t) => t.kind === "club");
        const allStaff = targets.every((t) => t.kind === "person" && t.isStaff);
        const allPlayers = targets.every(
          (t) => t.kind === "person" && !t.isStaff
        );
        const targetNoun = allClubs
          ? "CLB"
          : allStaff
          ? "HLV / nhân sự"
          : allPlayers
          ? "cầu thủ"
          : "đối tượng";

        let succeededTargets = 0;
        let failedTargets = 0;
        let totalFieldsWritten = 0;
        let failedFieldWrites = 0;
        let abortedConnection = false;
        let abortedSaveSwitch = false;
        let lastErrorMsg = "";

        const ramSupportedMode =
          mode.type === "pa_190" ||
          mode.type === "peak_fitness" ||
          mode.type === "boost_ca_pa" ||
          mode.type === "preset";
        const massModeLabel =
          mode.type === "pa_190"
            ? "Đặt PA 190"
            : mode.type === "peak_fitness"
            ? "Thể trạng 100%"
            : mode.type === "boost_ca_pa"
            ? `Tăng CA/PA +${mode.delta}`
            : mode.type === "extend_contract"
            ? `Gia hạn +${mode.years} năm`
            : mode.type === "club_boost_budget"
            ? "Bơm ngân sách CLB"
            : mode.type === "preset"
            ? `Preset: ${mode.preset.name}`
            : "Sửa hàng loạt";
        const massBatchMeta = {
          batchId: `mass_${Date.now()}`,
          batchLabel: `${massModeLabel} (${targets.length} ${targetNoun})`,
        };
        const canUseRamBatch =
          !ramWritesDisabledRef.current &&
          bridgeHasRamDirectBatch() &&
          ramSupportedMode;
        const ramEligibleTargets: MassEditTarget[] = [];
        const nativeFallbackTargets: MassEditTarget[] = [];
        const ramWrittenByTarget = new Map<MassEditTarget, number>();

        for (const target of targets) {
          if (
            canUseRamBatch &&
            target.kind === "person" &&
            (target.uid > 0 || Boolean(target.refKey))
          ) {
            ramEligibleTargets.push(target);
          } else {
            nativeFallbackTargets.push(target);
          }
        }

        try {
          if (ramEligibleTargets.length > 0) {
            if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
              abortedSaveSwitch = true;
              pushToast(
                "Đã chuyển file save",
                "Dừng tiến trình sửa hàng loạt để bảo vệ dữ liệu.",
                "warning"
              );
            } else {
              interface PlannedMassRamEdit {
                target: MassEditTarget;
                confirmId: string;
                edit: RamDirectBatchEdit;
                isPlayer: boolean;
              }

              const plannedEdits: PlannedMassRamEdit[] = [];
              const editsByTarget = new Map<MassEditTarget, PlannedMassRamEdit[]>();
              const addPlanned = (item: PlannedMassRamEdit) => {
                plannedEdits.push(item);
                const list = editsByTarget.get(item.target);
                if (!list) {
                  editsByTarget.set(item.target, [item]);
                } else {
                  list.push(item);
                }
              };

              reporter?.setStatusMessage(
                `Đang xử lý RAM trực tiếp ${ramEligibleTargets.length} ${targetNoun}...`
              );
              setMassProgress({
                active: true,
                current: 1,
                total: targets.length,
                label: `RAM trực tiếp · ${ramEligibleTargets.length} ${targetNoun}`,
              });

              try {
                if (mode.type === "boost_ca_pa") {
                  // Pass 1: Read live CA & PA for all person targets in ONE ~2ms RAM batch
                  const readEdits: RamDirectBatchEdit[] = [];
                  const targetKeyByTarget = new Map<MassEditTarget, string>();
                  ramEligibleTargets.forEach((t, idx) => {
                    const confirmId = getConfirmId(t);
                    reporter?.setItemStatus(confirmId, "writing");
                    const tKey = `m_${idx}_${t.uid || t.refKey}`;
                    targetKeyByTarget.set(t, tKey);
                    const sectionGroup = t.isStaff
                      ? "StaffDetailsSections"
                      : "PlayerAttributeSections";
                    const uid = t.uid || inferUidFromRefKey(t.refKey);
                    readEdits.push(
                      {
                        key: `${tKey}::ca`,
                        refKey: t.refKey || "",
                        uid,
                        sectionGroup,
                        path: "Năng lực",
                        name: "Năng lực hiện tại",
                        value: "",
                        mode: "read",
                        expectedPrev: "",
                      },
                      {
                        key: `${tKey}::pa`,
                        refKey: t.refKey || "",
                        uid,
                        sectionGroup,
                        path: "Năng lực",
                        name: "Tiềm năng",
                        value: "",
                        mode: "read",
                        expectedPrev: "",
                      }
                    );
                  });

                  const readRes = await bridgeApi.ramDirectBatch(readEdits);
                  if (
                    startSaveGuid > 0 &&
                    getActiveSaveGuid() !== startSaveGuid
                  ) {
                    abortedSaveSwitch = true;
                    pushToast(
                      "Đã chuyển file save",
                      "Dừng tiến trình sửa hàng loạt để bảo vệ dữ liệu.",
                      "warning"
                    );
                  } else {
                    const readByKey = new Map(
                      readRes.results.map((r) => [r.key, r])
                    );

                    for (const t of ramEligibleTargets) {
                      const tKey = targetKeyByTarget.get(t)!;
                      const confirmId = getConfirmId(t);
                      const caRes = readByKey.get(`${tKey}::ca`);
                      const paRes = readByKey.get(`${tKey}::pa`);
                      const caValStr = caRes?.value ?? caRes?.previousValue ?? "";
                      const paValStr = paRes?.value ?? paRes?.previousValue ?? "";
                      const curCa = parseStrictRamInteger(caValStr);
                      const curPa = parseStrictRamInteger(paValStr);

                      if (
                        !caRes?.ok ||
                        !paRes?.ok ||
                        caRes.fallbackNeeded ||
                        paRes.fallbackNeeded ||
                        curCa === null ||
                        curPa === null
                      ) {
                        nativeFallbackTargets.push(t);
                        continue;
                      }

                      const sectionGroup = t.isStaff
                        ? "StaffDetailsSections"
                        : "PlayerAttributeSections";
                      const uid = t.uid || inferUidFromRefKey(t.refKey);
                      const nextCa = Math.min(200, Math.max(1, curCa + mode.delta));
                      let targetQueued = 0;

                      if (nextCa !== curCa) {
                        addPlanned({
                          target: t,
                          confirmId,
                          isPlayer: !t.isStaff,
                          edit: {
                            key: `${tKey}::set_ca`,
                            refKey: t.refKey || "",
                            uid,
                            sectionGroup,
                            path: "Năng lực",
                            name: "Năng lực hiện tại",
                            value: String(nextCa),
                            mode: "set",
                            expectedPrev: "",
                          },
                        });
                        targetQueued += 1;
                      }

                      const dynCeiling = getDynamicPaCeiling(curPa);
                      if (dynCeiling !== null) {
                        if (nextCa > dynCeiling) {
                          const nextPa = Math.min(200, nextCa);
                          addPlanned({
                            target: t,
                            confirmId,
                            isPlayer: !t.isStaff,
                            edit: {
                              key: `${tKey}::set_pa`,
                              refKey: t.refKey || "",
                              uid,
                              sectionGroup,
                              path: "Năng lực",
                              name: "Tiềm năng",
                              value: String(nextPa),
                              mode: "set",
                              expectedPrev: "",
                            },
                          });
                          targetQueued += 1;
                        }
                      } else {
                        const nextPa = Math.min(
                          200,
                          Math.max(nextCa, curPa > 0 ? curPa + mode.delta : nextCa)
                        );
                        if (nextPa !== curPa) {
                          addPlanned({
                            target: t,
                            confirmId,
                            isPlayer: !t.isStaff,
                            edit: {
                              key: `${tKey}::set_pa`,
                              refKey: t.refKey || "",
                              uid,
                              sectionGroup,
                              path: "Năng lực",
                              name: "Tiềm năng",
                              value: String(nextPa),
                              mode: "set",
                              expectedPrev: "",
                            },
                          });
                          targetQueued += 1;
                        }
                      }

                      if (targetQueued === 0) {
                        reporter?.setItemStatus(
                          confirmId,
                          "skipped",
                          "Đã đạt mục tiêu"
                        );
                      }
                    }
                  }
                } else if (mode.type === "pa_190") {
                  ramEligibleTargets.forEach((t, idx) => {
                    const confirmId = getConfirmId(t);
                    reporter?.setItemStatus(confirmId, "writing");
                    const uid = t.uid || inferUidFromRefKey(t.refKey);
                    addPlanned({
                      target: t,
                      confirmId,
                      isPlayer: !t.isStaff,
                      edit: {
                        key: `pa190_${idx}_${uid || t.refKey}`,
                        refKey: t.refKey || "",
                        uid,
                        sectionGroup: t.isStaff
                          ? "StaffDetailsSections"
                          : "PlayerAttributeSections",
                        path: "Năng lực",
                        name: "Tiềm năng",
                        value: "190",
                        mode: "enforce_min",
                        expectedPrev: "",
                      },
                    });
                  });
                } else if (mode.type === "peak_fitness") {
                  ramEligibleTargets.forEach((t, idx) => {
                    const confirmId = getConfirmId(t);
                    reporter?.setItemStatus(confirmId, "writing");
                    const uid = t.uid || inferUidFromRefKey(t.refKey);
                    const prefix = `fit_${idx}_${uid || t.refKey}`;
                    const fitSpecs: Array<{
                      suffix: string;
                      name: string;
                      value: string;
                      mode: "enforce_min" | "enforce_max";
                    }> = [
                      {
                        suffix: "cond",
                        name: "Thể trạng chung",
                        value: "10000",
                        mode: "enforce_min",
                      },
                      {
                        suffix: "sharp",
                        name: "Độ bén trận đấu",
                        value: "10000",
                        mode: "enforce_min",
                      },
                      {
                        suffix: "fat",
                        name: "Mệt mỏi",
                        value: "0",
                        mode: "enforce_max",
                      },
                    ];
                    for (const fs of fitSpecs) {
                      addPlanned({
                        target: t,
                        confirmId,
                        isPlayer: !t.isStaff,
                        edit: {
                          key: `${prefix}::${fs.suffix}`,
                          refKey: t.refKey || "",
                          uid,
                          sectionGroup: "PlayerAttributeSections",
                          path: "Chỉ số > Thể lực",
                          name: fs.name,
                          value: fs.value,
                          mode: fs.mode,
                          expectedPrev: "",
                        },
                      });
                    }
                  });
                } else if (mode.type === "preset") {
                  const playerPresetRam = buildPresetRamFieldSpecs(
                    mode.preset,
                    false
                  );
                  const staffPresetRam = buildPresetRamFieldSpecs(
                    mode.preset,
                    true
                  );
                  ramEligibleTargets.forEach((t, idx) => {
                    const specPack = t.isStaff ? staffPresetRam : playerPresetRam;
                    if (!specPack.eligible || specPack.specs.length === 0) {
                      nativeFallbackTargets.push(t);
                      return;
                    }
                    const confirmId = getConfirmId(t);
                    reporter?.setItemStatus(confirmId, "writing");
                    const uid = t.uid || inferUidFromRefKey(t.refKey);
                    const prefix = `pr_${idx}_${uid || t.refKey}`;
                    for (const sp of specPack.specs) {
                      addPlanned({
                        target: t,
                        confirmId,
                        isPlayer: !t.isStaff,
                        edit: {
                          key: `${prefix}::${sp.attrKey}`,
                          refKey: t.refKey || "",
                          uid,
                          sectionGroup: sp.sectionGroup,
                          path: sp.path,
                          name: sp.name,
                          value: sp.value,
                          mode: "set",
                          expectedPrev: "",
                        },
                      });
                    }
                  });
                }

                // Pass 2 (or Single Pass for pa_190 / peak_fitness / preset): Execute ONE RAM batch write!
                if (!abortedSaveSwitch && plannedEdits.length > 0) {
                  if (
                    startSaveGuid > 0 &&
                    getActiveSaveGuid() !== startSaveGuid
                  ) {
                    abortedSaveSwitch = true;
                    pushToast(
                      "Đã chuyển file save",
                      "Dừng tiến trình sửa hàng loạt để bảo vệ dữ liệu.",
                      "warning"
                    );
                  } else {
                    const writeRes = await bridgeApi.ramDirectBatch(
                      plannedEdits.map((p) => p.edit)
                    );
                    if (
                      startSaveGuid > 0 &&
                      getActiveSaveGuid() !== startSaveGuid
                    ) {
                      abortedSaveSwitch = true;
                      pushToast(
                        "Đã chuyển file save",
                        "Dừng tiến trình sửa hàng loạt để bảo vệ dữ liệu.",
                        "warning"
                      );
                    } else {
                      const openMutations: Array<{
                        uid: number;
                        refKey?: string;
                        fieldPath: string;
                        fieldName: string;
                        value: string;
                        displayValue?: string;
                      }> = [];

                      for (const [target, targetItems] of editsByTarget.entries()) {
                        const confirmId = getConfirmId(target);
                        const partition = partitionRamBatchResults(
                          targetItems,
                          (p) => p.edit.key,
                          writeRes
                        );

                        const vaultEdits: Array<{
                          field: FieldItem;
                          updatedField: FieldItem;
                          prevValue: string;
                          newValue: string;
                        }> = [];
                        let synthEntity: EntityResponse | null = null;

                        for (const { item, result } of partition.written) {
                          const finalVal =
                            result.value !== undefined && result.value !== ""
                              ? result.value
                              : item.edit.value;
                          const prevVal =
                            result.previousValue !== undefined &&
                            result.previousValue !== ""
                              ? result.previousValue
                              : finalVal;

                          const built = buildSyntheticRamEntityAndEdit({
                            openEntity: entityRef.current,
                            refKey: target.refKey,
                            uid: target.uid || inferUidFromRefKey(target.refKey),
                            name: target.name,
                            isPlayer: item.isPlayer,
                            fieldGroup: item.edit.sectionGroup,
                            fieldPath: item.edit.path,
                            fieldName: item.edit.name,
                            prevValue: prevVal,
                            newValue: finalVal,
                            displayValue: result.displayValue,
                          });
                          synthEntity = built.entity;
                          vaultEdits.push(built.edit);
                          openMutations.push({
                            uid: built.entity.uid,
                            refKey: target.refKey,
                            fieldPath: item.edit.path,
                            fieldName: item.edit.name,
                            value: finalVal,
                            displayValue: result.displayValue,
                          });
                        }

                        if (synthEntity && vaultEdits.length > 0) {
                          await recordVaultEdits(
                            synthEntity,
                            vaultEdits,
                            massBatchMeta
                          );
                          await syncFreezeRulesForCommittedEdits(
                            synthEntity,
                            vaultEdits
                          );
                        }

                        if (partition.fallback.length > 0) {
                          if (vaultEdits.length > 0) {
                            totalFieldsWritten += vaultEdits.length;
                            ramWrittenByTarget.set(target, vaultEdits.length);
                          }
                          nativeFallbackTargets.push(target);
                          continue;
                        }

                        const rejectedCount = partition.rejected.length;
                        let targetLastErr = "";
                        for (const { result } of partition.rejected) {
                          failedFieldWrites += 1;
                          if (result.error) {
                            lastErrorMsg = result.error;
                            targetLastErr = result.error;
                          }
                        }

                        if (vaultEdits.length > 0) {
                          succeededTargets += 1;
                          totalFieldsWritten += vaultEdits.length;
                          if (rejectedCount > 0) {
                            reporter?.setItemStatus(
                              confirmId,
                              "error",
                              `Lưu ${vaultEdits.length}/${targetItems.length} chỉ số${
                                targetLastErr ? ` · ${targetLastErr}` : ""
                              }`
                            );
                          } else {
                            reporter?.setItemStatus(
                              confirmId,
                              "saved",
                              `${vaultEdits.length} chỉ số`
                            );
                          }
                        } else if (rejectedCount > 0) {
                          failedTargets += 1;
                          reporter?.setItemStatus(
                            confirmId,
                            "error",
                            targetLastErr ||
                              writeRes.error ||
                              "Ghi chỉ số thất bại"
                          );
                        } else {
                          reporter?.setItemStatus(
                            confirmId,
                            "skipped",
                            "Đã đạt mục tiêu"
                          );
                        }
                      }

                      if (openMutations.length > 0) {
                        syncOpenEntityFromRamMutations(openMutations);
                      }
                    }
                  }
                }
              } catch (err) {
                lastErrorMsg = err instanceof Error ? err.message : String(err);
                if (isConnectionOrTimeoutError(err)) {
                  abortedConnection = true;
                  for (const t of ramEligibleTargets) {
                    failedTargets += 1;
                    reporter?.setItemStatus(
                      getConfirmId(t),
                      "error",
                      lastErrorMsg
                    );
                  }
                } else {
                  nativeFallbackTargets.push(...ramEligibleTargets);
                }
              }
            }
          }

          const fallbackLoopTargets =
            abortedSaveSwitch || abortedConnection ? [] : nativeFallbackTargets;

          for (let i = 0; i < fallbackLoopTargets.length; i++) {
            // Fix [C6]: Abort loop immediately if FM27 save switched
            if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
              abortedSaveSwitch = true;
              pushToast(
                "Đã chuyển file save",
                "Dừng tiến trình sửa hàng loạt để bảo vệ dữ liệu.",
                "warning"
              );
              break;
            }

            const target = fallbackLoopTargets[i];
            const confirmId = getConfirmId(target);
            reporter?.setItemStatus(confirmId, "writing");
            reporter?.setStatusMessage(
              `Đang xử lý ${i + 1}/${fallbackLoopTargets.length} · ${target.name}...`
            );
            setMassProgress({
              active: true,
              current: i + 1,
              total: fallbackLoopTargets.length,
              label: target.name,
            });

            try {
              if (isActionMode) {
                if (target.kind !== "person" || !target.refKey) {
                  reporter?.setItemStatus(confirmId, "skipped", "Không áp dụng");
                  continue;
                }
                const actionName =
                  mode.type === "heal_injuries"
                    ? "PlayerRemoveAllInjuries"
                    : "PlayerRemoveAllBans";
                const actionRes = await bridgeApi.runAction(
                  actionName,
                  "ref",
                  target.refKey,
                  undefined,
                  { canonical: true }
                );
                if (actionRes.ok) {
                  succeededTargets += 1;
                  totalFieldsWritten += 1;
                  reporter?.setItemStatus(
                    confirmId,
                    "saved",
                    mode.type === "heal_injuries" ? "Đã hồi phục" : "Đã gỡ án"
                  );
                  if (
                    entityRef.current &&
                    entityRef.current.kind === "person" &&
                    ((target.uid > 0 && entityRef.current.uid === target.uid) ||
                      entityRef.current.refKey === target.refKey)
                  ) {
                    editorScopeDirtyRef.current = true;
                  }
                } else {
                  failedTargets += 1;
                  failedFieldWrites += 1;
                  if (actionRes.error) lastErrorMsg = actionRes.error;
                  reporter?.setItemStatus(
                    confirmId,
                    "error",
                    actionRes.error || "FM27 từ chối thao tác"
                  );
                }
                continue;
              }

              // Skip targets whose entity kind does not apply to the requested mode
              if (
                mode.type === "club_boost_budget" &&
                target.kind !== "club"
              ) {
                reporter?.setItemStatus(confirmId, "skipped", "Không áp dụng cho nhân sự");
                continue;
              }
              if (
                (mode.type === "boost_ca_pa" ||
                  mode.type === "pa_190" ||
                  mode.type === "peak_fitness" ||
                  mode.type === "extend_contract") &&
                target.kind !== "person"
              ) {
                reporter?.setItemStatus(confirmId, "skipped", "Không áp dụng cho CLB");
                continue;
              }

              const params =
                resolveEntityLoadParams(
                  target.kind,
                  target.uid,
                  target.refKey
                ) ?? (target.refKey ? { refKey: target.refKey } : null);
              if (!params) {
                failedTargets += 1;
                lastErrorMsg = `Thiếu refKey cho ${target.name}`;
                reporter?.setItemStatus(confirmId, "error", lastErrorMsg);
                continue;
              }

              let liveEntity = await bridgeApi.loadEntity({
                ...params,
                sections: "details",
              });
              markBackgroundBridgeEntityLoad(liveEntity);

              // Fix [C6]: Re-check saveGuid & verify UID after loadEntity
              if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
                abortedSaveSwitch = true;
                pushToast(
                  "Đã chuyển file save",
                  "Dừng tiến trình sửa hàng loạt để bảo vệ dữ liệu.",
                  "warning"
                );
                break;
              }
              if (
                target.uid > 0 &&
                liveEntity.uid > 0 &&
                liveEntity.uid !== target.uid
              ) {
                failedTargets += 1;
                lastErrorMsg = `UID không khớp cho ${target.name}`;
                reporter?.setItemStatus(confirmId, "error", lastErrorMsg);
                continue;
              }

              const isOpenEntity = Boolean(
                entityRef.current &&
                  entityRef.current.uid === liveEntity.uid &&
                  entityRef.current.kind === liveEntity.kind
              );

              const edits: Array<{ field: FieldItem; value: string }> = [];

              if (mode.type === "boost_ca_pa") {
                const caField = liveEntity.fields.find(
                  (f) => !f.isReadOnly && isCurrentAbilityField(f)
                );
                const paField = liveEntity.fields.find(
                  (f) => !f.isReadOnly && isPotentialAbilityField(f)
                );
                const curCa = caField
                  ? parseInt(caField.value || "0", 10) || 0
                  : 0;
                const curPa = paField
                  ? parseInt(paField.value || "0", 10) || 0
                  : 0;
                const nextCa = Math.min(200, Math.max(1, curCa + mode.delta));

                if (caField && String(nextCa) !== caField.value) {
                  edits.push({ field: caField, value: String(nextCa) });
                }

                if (paField) {
                  // Protect ALL dynamic negative PA values (-10..-1 and half-steps -95..-15)
                  const dynCeiling = getDynamicPaCeiling(curPa);
                  if (dynCeiling !== null) {
                    if (nextCa > dynCeiling) {
                      const nextPa = Math.min(200, nextCa);
                      edits.push({ field: paField, value: String(nextPa) });
                    }
                  } else {
                    const nextPa = Math.min(
                      200,
                      Math.max(nextCa, curPa > 0 ? curPa + mode.delta : nextCa)
                    );
                    if (String(nextPa) !== paField.value) {
                      edits.push({ field: paField, value: String(nextPa) });
                    }
                  }
                }
              } else if (mode.type === "pa_190") {
                // Never downgrade players/staff who already have PA >= 190
                const paField = liveEntity.fields.find(
                  (f) => !f.isReadOnly && isPotentialAbilityField(f)
                );
                if (paField) {
                  const curPa = parseInt(paField.value, 10);
                  if (Number.isNaN(curPa) || curPa < 190) {
                    edits.push({ field: paField, value: "190" });
                  }
                }
              } else if (mode.type === "peak_fitness") {
                for (const f of liveEntity.fields) {
                  if (f.isReadOnly) continue;
                  const normName = normalizeSearch(f.name);
                  const normPath = normalizeSearch(f.path);
                  const isFallbackFitnessSection =
                    f.kind === "number" &&
                    /(the luc|fitness|condition|the trang)/i.test(normPath) &&
                    !/(the chat|physical|chi so|huan luyen|coaching|nhan vien|staff)/i.test(
                      normPath
                    );
                  const isFitnessField =
                    f.semanticType === "fitness10k" ||
                    (isFallbackFitnessSection &&
                      /(the luc|the trang|tinh trang|sac ben|do ben|cam giac bong|san sang|condition|sharpness|fitness)/i.test(
                        normName
                      ));
                  const isFatigueField =
                    f.semanticType === "fatigue" ||
                    (isFallbackFitnessSection &&
                      /\b(fatigue|met moi|do met moi)\b/i.test(normName));

                  if (isFitnessField && f.value !== "10000") {
                    edits.push({ field: f, value: "10000" });
                  } else if (isFatigueField) {
                    const curFatigue = Number(f.value);
                    if (Number.isNaN(curFatigue) || curFatigue > 0) {
                      edits.push({ field: f, value: "0" });
                    }
                  }
                }
              } else if (mode.type === "extend_contract") {
                const deltaYears = Math.trunc(mode.years);
                if (deltaYears !== 0) {
                  const collectContractEdits = (fields: FieldItem[]) => {
                    for (const f of fields) {
                      if (!isContractExpiryField(f)) continue;
                      const curDate = (f.value ?? "").trim();
                      if (!isWritableGameDate(curDate)) continue;
                      const nextDate = shiftIsoDateYears(curDate, deltaYears);
                      if (
                        nextDate &&
                        nextDate !== curDate &&
                        isWritableGameDate(nextDate)
                      ) {
                        edits.push({ field: f, value: nextDate });
                      }
                    }
                  };

                  collectContractEdits(liveEntity.fields);

                  // Fallback: Bridge sections="details" walks Sections + NationContractSections,
                  // so load ClubContractSections ("contract") if no writable contract expiry field was found.
                  if (edits.length === 0) {
                    const contractEntity = await bridgeApi.loadEntity({
                      ...params,
                      sections: "contract",
                      skipCooldown: true,
                    });
                    markBackgroundBridgeEntityLoad(contractEntity);
                    if (
                      !(
                        target.uid > 0 &&
                        contractEntity.uid > 0 &&
                        contractEntity.uid !== target.uid
                      )
                    ) {
                      liveEntity = contractEntity;
                      collectContractEdits(contractEntity.fields);
                    }
                  }
                }
              } else if (mode.type === "club_boost_budget") {
                if (
                  liveEntity.kind === "club" &&
                  Number.isFinite(mode.amount) &&
                  mode.amount !== 0
                ) {
                  const balanceField = liveEntity.fields.find(
                    (f) => !f.isReadOnly && isClubBalanceField(f)
                  );
                  const transferField = liveEntity.fields.find(
                    (f) => !f.isReadOnly && isClubTransferBudgetField(f)
                  );
                  for (const moneyField of [balanceField, transferField]) {
                    if (!moneyField) continue;
                    const curNum = Number(moneyField.value);
                    if (!Number.isFinite(curNum)) continue;
                    const clamped = parseAndClampNumericField(
                      moneyField,
                      String(curNum + mode.amount)
                    );
                    if (
                      clamped.ok &&
                      normalizeComparableValue(moneyField, clamped.value) !==
                        normalizeComparableValue(moneyField, moneyField.value)
                    ) {
                      edits.push({ field: moneyField, value: clamped.value });
                    }
                  }
                }
              } else if (mode.type === "preset") {
                const matched = matchPresetToFields(
                  mode.preset,
                  liveEntity.fields
                );
                for (const m of matched) {
                  const sanitized = sanitizeOutgoingFieldValue(m.field, m.value);
                  if (!sanitized.ok) continue;
                  const val = sanitized.value;
                  if (
                    normalizeComparableValue(m.field, val) !==
                    normalizeComparableValue(m.field, m.field.value)
                  ) {
                    edits.push({ field: m.field, value: val });
                  }
                }
              }

              if (edits.length === 0) {
                const priorRamWritten = ramWrittenByTarget.get(target) ?? 0;
                if (priorRamWritten > 0) {
                  succeededTargets += 1;
                  reporter?.setItemStatus(
                    confirmId,
                    "saved",
                    `${priorRamWritten} chỉ số`
                  );
                } else {
                  reporter?.setItemStatus(confirmId, "skipped", "Đã đạt mục tiêu");
                }
                if (isOpenEntity) {
                  adoptFreshOpenEntity(liveEntity);
                }
                continue;
              }

              // Fix [C6]: Re-check saveGuid right before batchSetFields
              if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
                abortedSaveSwitch = true;
                pushToast(
                  "Đã chuyển file save",
                  "Dừng tiến trình sửa hàng loạt để bảo vệ dữ liệu.",
                  "warning"
                );
                break;
              }

              const res = await bridgeApi.batchSetFields(
                edits.map((e) => ({ id: e.field.id, value: e.value }))
              );

              const resById = new Map(res.results.map((r) => [r.id, r]));
              const vaultEdits: Array<{
                field: FieldItem;
                updatedField: FieldItem;
                prevValue: string;
                newValue: string;
              }> = [];
              const appliedMap = new Map<string, FieldItem>();
              const overwrittenStableKeys = new Set<string>();

              let targetFailedFields = 0;
              let targetLastErr = "";
              for (const e of edits) {
                const r = resById.get(e.field.id);
                if (r?.ok) {
                  const finalVal =
                    r.value !== undefined && r.value !== "" ? r.value : e.value;
                  const updatedField = applyWrittenFieldState(
                    e.field,
                    finalVal,
                    r.displayValue
                  );
                  appliedMap.set(e.field.id, updatedField);
                  overwrittenStableKeys.add(e.field.stableKey);
                  vaultEdits.push({
                    field: e.field,
                    updatedField,
                    prevValue: e.field.value,
                    newValue: updatedField.value,
                  });
                } else {
                  failedFieldWrites += 1;
                  targetFailedFields += 1;
                  if (r?.error) {
                    lastErrorMsg = r.error;
                    targetLastErr = r.error;
                  }
                }
              }

              const priorRamWritten = ramWrittenByTarget.get(target) ?? 0;
              if (edits.length > 0 && vaultEdits.length === 0) {
                if (priorRamWritten > 0) {
                  succeededTargets += 1;
                  reporter?.setItemStatus(
                    confirmId,
                    "error",
                    `Lưu ${priorRamWritten}/${priorRamWritten + edits.length} chỉ số${
                      targetLastErr ? ` · ${targetLastErr}` : ""
                    }`
                  );
                } else {
                  failedTargets += 1;
                  if (!lastErrorMsg && res.error) lastErrorMsg = res.error;
                  reporter?.setItemStatus(
                    confirmId,
                    "error",
                    targetLastErr || res.error || "Ghi chỉ số thất bại"
                  );
                }
              } else if (vaultEdits.length > 0) {
                succeededTargets += 1;
                totalFieldsWritten += vaultEdits.length;
                await recordVaultEdits(liveEntity, vaultEdits, massBatchMeta);
                await syncFreezeRulesForCommittedEdits(liveEntity, vaultEdits);
                const combinedSaved = priorRamWritten + vaultEdits.length;
                if (targetFailedFields > 0) {
                  reporter?.setItemStatus(
                    confirmId,
                    "error",
                    `Lưu ${combinedSaved}/${priorRamWritten + edits.length} chỉ số${
                      targetLastErr ? ` · ${targetLastErr}` : ""
                    }`
                  );
                } else {
                  reporter?.setItemStatus(
                    confirmId,
                    "saved",
                    `${combinedSaved} chỉ số`
                  );
                }
              }

              if (
                isOpenEntity &&
                entityRef.current &&
                entityRef.current.uid === liveEntity.uid &&
                entityRef.current.kind === liveEntity.kind
              ) {
                const nextFields = liveEntity.fields.map(
                  (f) => appliedMap.get(f.id) ?? f
                );
                adoptFreshOpenEntity(
                  { ...liveEntity, fields: nextFields },
                  overwrittenStableKeys.size > 0
                    ? overwrittenStableKeys
                    : undefined
                );
              }
            } catch (err) {
              failedTargets += 1;
              lastErrorMsg = err instanceof Error ? err.message : String(err);
              reporter?.setItemStatus(confirmId, "error", lastErrorMsg);
              if (isConnectionOrTimeoutError(err)) {
                abortedConnection = true;
                break;
              }
            }
          }

          if (isActionMode && succeededTargets > 0) {
            await hydrationPromiseRef.current;
            const actionName =
              mode.type === "heal_injuries"
                ? "PlayerRemoveAllInjuries"
                : "PlayerRemoveAllBans";
            const actionLabel =
              mode.type === "heal_injuries"
                ? `Chữa chấn thương hàng loạt (${succeededTargets} cầu thủ)`
                : `Gỡ án treo giò hàng loạt (${succeededTargets} cầu thủ)`;
            const entry: ActionLogEntry = {
              id: `mass_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
              saveGuid: getActiveSaveGuid(),
              action: actionName,
              label: actionLabel,
              target: "ref",
              entityName: `${succeededTargets} ${targetNoun}`,
              timestamp: new Date().toISOString(),
            };
            const nextLog = [entry, ...actionLogRef.current].slice(0, 200);
            actionLogRef.current = nextLog;
            setActionLog(nextLog);
            desktopApi.saveActionLog(nextLog).catch(() => {});
          }

          if (totalFieldsWritten > 0 || succeededTargets > 0) {
            bumpCompareCache();
            // Let FM27 C++ propagate mutated player/club state before re-reading squad & audit
            await new Promise((resolve) => setTimeout(resolve, 300));
          }

          const touchedStaff = targets.some(
            (t) => t.kind === "person" && t.isStaff
          );
          const touchedPlayers = targets.some(
            (t) => t.kind === "person" && !t.isStaff
          );
          await refreshActiveSquadOrStaff();
          if (touchedStaff && activeTeamScopeRef.current.scope !== "staff") {
            void refreshStaff(true);
          }
          if (
            touchedPlayers &&
            (activeTeamScopeRef.current.scope !== "first" ||
              (activeTeamScopeRef.current.teamIndex ?? 0) !== 0)
          ) {
            await refreshFirstTeamSquadBackground();
          }
          if (touchedPlayers && !options?.skipClubAuditRefresh) {
            void refreshClubAudit(true);
          }
          refreshStatus();

          if (abortedSaveSwitch) {
            // Save switch warning toast already emitted
          } else if (abortedConnection) {
            pushToast(
              "Mất kết nối FM27 Bridge giữa chừng",
              `Đã xử lý ${succeededTargets}/${targets.length} ${targetNoun} trước khi dừng (${lastErrorMsg}).`,
              "error"
            );
          } else if (
            totalFieldsWritten > 0 &&
            failedTargets === 0 &&
            failedFieldWrites === 0
          ) {
            if (mode.type === "heal_injuries") {
              pushToast(
                `Đã chữa chấn thương cho ${succeededTargets}/${targets.length} ${targetNoun}`,
                "Thực thi trực tiếp qua FM27 Bridge thành công.",
                "success"
              );
            } else if (mode.type === "remove_bans") {
              pushToast(
                `Đã gỡ án treo giò cho ${succeededTargets}/${targets.length} ${targetNoun}`,
                "Thực thi trực tiếp qua FM27 Bridge thành công.",
                "success"
              );
            } else {
              pushToast(
                `Đã sửa hàng loạt ${succeededTargets}/${targets.length} ${targetNoun}`,
                `Cập nhật ${totalFieldsWritten} chỉ số · Toàn bộ giá trị gốc đã lưu vào Kho gốc.`,
                "success"
              );
            }
          } else if (totalFieldsWritten > 0) {
            const detailParts = isActionMode
              ? [`Thành công ${succeededTargets}/${targets.length} ${targetNoun}`]
              : [`Cập nhật ${totalFieldsWritten} chỉ số`];
            if (failedTargets > 0) {
              detailParts.push(`${failedTargets} ${targetNoun} lỗi`);
            }
            if (!isActionMode && failedFieldWrites > 0) {
              detailParts.push(`${failedFieldWrites} chỉ số ghi thất bại`);
            }
            if (lastErrorMsg) detailParts.push(lastErrorMsg);
            pushToast(
              `Đã xử lý ${succeededTargets}/${targets.length} ${targetNoun} (có lỗi một phần)`,
              detailParts.join(" · "),
              "warning"
            );
          } else if (failedTargets > 0 || failedFieldWrites > 0) {
            pushToast(
              `Sửa hàng loạt thất bại (${failedTargets}/${targets.length} ${targetNoun})`,
              lastErrorMsg ||
                "Bridge từ chối ghi chỉ số hoặc kết nối không ổn định.",
              "error"
            );
          } else {
            pushToast(
              "Không có thay đổi nào cần áp dụng",
              `Các ${targetNoun} đã chọn đều đã đạt mục tiêu hoặc không có trường tương ứng.`,
              "info"
            );
          }
        } finally {
          massEditingRef.current = false;
          setMassBusy(false);
          setMassProgress(null);
          if (editorScopeDirtyRef.current && entityRef.current) {
            await refreshOpenEntityIfDirty();
          }
        }
      });
    },
    [
      adoptFreshOpenEntity,
      bumpCompareCache,
      clearAllInstantTimers,
      getActiveSaveGuid,
      markBackgroundBridgeEntityLoad,
      pushToast,
      recordVaultEdits,
      refreshActiveSquadOrStaff,
      refreshClubAudit,
      refreshFirstTeamSquadBackground,
      refreshOpenEntityIfDirty,
      refreshStaff,
      refreshStatus,
      resolveEntityLoadParams,
      runExclusiveBridgeJob,
      syncFreezeRulesForCommittedEdits,
      syncOpenEntityFromRamMutations,
    ]
  );

  const requestMassEditWithConfirm = useCallback(
    (targets: MassEditTarget[], mode: MassEditMode): Promise<void> => {
      if (!statusRef.current?.ready) {
        pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy mở game FM27 và nạp file save trước khi sửa hàng loạt.",
          "warning"
        );
        return Promise.resolve();
      }
      if (targets.length === 0 || massEditingRef.current) {
        return Promise.resolve();
      }

      const currencySym = getActiveCurrencySymbol();
      const squadByKey = new Map<string, SquadPlayer>();
      for (const p of [...firstTeamSquadRef.current, ...squadRef.current]) {
        if (p.refKey) squadByKey.set(p.refKey, p);
      }
      const staffByKey = new Map<string, StaffMember>();
      for (const s of staffRef.current) {
        if (s.refKey) staffByKey.set(s.refKey, s);
      }

      const modeTitle =
        mode.type === "boost_ca_pa"
          ? `Tăng +${mode.delta} CA/PA`
          : mode.type === "pa_190"
          ? "Nâng PA tối thiểu 190"
          : mode.type === "peak_fitness"
          ? "Max Thể lực 100%"
          : mode.type === "extend_contract"
          ? `Gia hạn hợp đồng +${mode.years} năm`
          : mode.type === "heal_injuries"
          ? "Chữa chấn thương hàng loạt"
          : mode.type === "remove_bans"
          ? "Gỡ án treo giò & thẻ phạt"
          : mode.type === "club_boost_budget"
          ? `+${formatMoney(mode.amount, currencySym)} Ngân sách CLB`
          : `Áp Preset "${mode.preset.name}"`;

      const items: ChangeConfirmItem[] = targets.map((t, idx) => {
        const sp = squadByKey.get(t.refKey);
        const st = staffByKey.get(t.refKey);
        const curCa = t.ca ?? sp?.ca ?? st?.ca;
        const curPa = t.pa ?? sp?.pa ?? st?.pa;
        const id = t.refKey || `${t.kind}_${t.uid}_${idx}`;
        const subLabel =
          t.kind === "club"
            ? `CLB${t.uid > 0 ? ` · UID #${t.uid}` : ""}`
            : `${sp?.position || st?.job || (t.isStaff ? "Nhân sự" : "Cầu thủ")}${
                t.uid > 0 ? ` · UID #${t.uid}` : ""
              }`;

        if (mode.type === "boost_ca_pa") {
          const beforeStr =
            curCa !== undefined && curPa !== undefined && curCa > 0
              ? `CA ${curCa} / PA ${curPa}`
              : "CA / PA hiện tại";
          const nextCa =
            curCa !== undefined && curCa > 0 ? Math.min(200, curCa + mode.delta) : undefined;
          const nextPa =
            curPa !== undefined && curPa > 0
              ? Math.min(200, Math.max(curPa + mode.delta, nextCa ?? 0))
              : undefined;
          const afterStr =
            nextCa !== undefined && nextPa !== undefined
              ? `CA ${nextCa} / PA ${nextPa}`
              : `+${mode.delta} CA/PA`;
          return {
            id,
            label: t.name,
            subLabel,
            beforeDisplay: beforeStr,
            afterDisplay: afterStr,
            deltaText: `+${mode.delta}`,
            deltaTone: "positive",
          };
        }

        if (mode.type === "pa_190") {
          const beforeStr =
            curPa !== undefined && curPa !== 0 ? `PA ${curPa}` : "PA hiện tại";
          const nextPa = curPa !== undefined && curPa > 190 ? curPa : 190;
          const diff =
            curPa !== undefined && curPa > 0 && curPa < 190 ? 190 - curPa : undefined;
          return {
            id,
            label: t.name,
            subLabel,
            beforeDisplay: beforeStr,
            afterDisplay: `PA ${nextPa}`,
            deltaText: diff !== undefined ? `+${diff}` : undefined,
            deltaTone: "positive",
          };
        }

        if (mode.type === "peak_fitness") {
          const condRaw = sp?.condition;
          const condPct =
            typeof condRaw === "number" && condRaw > 0
              ? condRaw > 100
                ? Math.round(condRaw / 100)
                : Math.round(condRaw)
              : undefined;
          return {
            id,
            label: t.name,
            subLabel,
            beforeDisplay: condPct !== undefined ? `Thể lực ${condPct}%` : "Thể lực hiện tại",
            afterDisplay: "100% / ĐB 100%",
            deltaText:
              condPct !== undefined && condPct < 100
                ? `+${100 - condPct}%`
                : undefined,
            deltaTone: "positive",
          };
        }

        if (mode.type === "extend_contract") {
          const rawExp = sp?.contractExpiry || "";
          const shifted = rawExp ? shiftIsoDateYears(rawExp, mode.years) : "";
          return {
            id,
            label: t.name,
            subLabel,
            beforeDisplay: rawExp ? formatIsoDateDisplay(rawExp) : "HĐ hiện tại",
            afterDisplay: shifted
              ? formatIsoDateDisplay(shifted)
              : `+${mode.years} năm`,
            deltaText: `+${mode.years} năm`,
            deltaTone: "positive",
          };
        }

        if (mode.type === "heal_injuries") {
          return {
            id,
            label: t.name,
            subLabel,
            beforeDisplay: sp?.injuryText?.trim() || "Trạng thái hiện tại",
            afterDisplay: "Khỏe mạnh (0 CT)",
            deltaTone: "positive",
          };
        }

        if (mode.type === "remove_bans") {
          return {
            id,
            label: t.name,
            subLabel,
            beforeDisplay: "Án treo giò / Thẻ phạt",
            afterDisplay: "Gỡ sạch án phạt",
            deltaTone: "positive",
          };
        }

        if (mode.type === "club_boost_budget") {
          const amtText = formatMoney(mode.amount, currencySym);
          return {
            id,
            label: t.name,
            subLabel,
            beforeDisplay: "Số dư & Quỹ CN hiện tại",
            afterDisplay: `+${amtText}`,
            deltaText: `+${amtText}`,
            deltaTone: "positive",
          };
        }

        const presetFieldCount =
          mode.preset.entries?.length ?? Object.keys(mode.preset.values || {}).length;
        return {
          id,
          label: t.name,
          subLabel,
          beforeDisplay: "Chỉ số hiện tại",
          afterDisplay: `Preset "${mode.preset.name}"`,
          deltaText: presetFieldCount > 0 ? `${presetFieldCount} chỉ số` : undefined,
          deltaTone: "neutral",
        };
      });

      const targetById = new Map<string, MassEditTarget>();
      const confirmIdByTarget = new Map<MassEditTarget, string>();
      targets.forEach((t, idx) => {
        const cid = t.refKey || `${t.kind}_${t.uid}_${idx}`;
        targetById.set(cid, t);
        confirmIdByTarget.set(t, cid);
      });

      return new Promise<void>((resolve) => {
        setChangeConfirm({
          eyebrow: "Xác nhận thay đổi",
          modeBadge: "Sửa hàng loạt",
          title: modeTitle,
          subtitle:
            "Kiểm tra danh sách đối tượng cùng giá trị ban đầu → giá trị mục tiêu trước khi ghi vào FM27. Mọi giá trị gốc tự lưu vào Kho gốc.",
          items,
          onCancel: () => resolve(),
          onConfirm: async (selectedIds, reporter) => {
            const chosenTargets = selectedIds
              .map((id) => targetById.get(id))
              .filter((x): x is MassEditTarget => Boolean(x));
            if (chosenTargets.length > 0) {
              await runMassEditTargets(chosenTargets, mode, {
                reporter,
                confirmIdByTarget,
              });
            }
            resolve();
          },
        });
      });
    },
    [getActiveCurrencySymbol, pushToast, runMassEditTargets]
  );

  const handleMassEditTargets = useCallback(
    async (targets: MassEditTarget[], mode: MassEditMode) => {
      await requestMassEditWithConfirm(targets, mode);
    },
    [requestMassEditWithConfirm]
  );

  const handleMassEditSquad = useCallback(
    async (players: SquadPlayer[], mode: MassEditMode) => {
      const targets: MassEditTarget[] = players.map((p) => ({
        refKey: p.refKey,
        uid: p.uid,
        name: p.name,
        kind: "person",
        isStaff: false,
        ca: p.ca,
        pa: p.pa,
      }));
      await requestMassEditWithConfirm(targets, mode);
    },
    [requestMassEditWithConfirm]
  );

  const handleMassEditStaff = useCallback(
    async (members: StaffMember[], mode: MassEditMode) => {
      const targets: MassEditTarget[] = members.map((s) => ({
        refKey: s.refKey,
        uid: s.uid,
        name: s.name,
        kind: "person",
        isStaff: true,
        ca: s.ca,
        pa: s.pa,
      }));
      await requestMassEditWithConfirm(targets, mode);
    },
    [requestMassEditWithConfirm]
  );

  // Fix [M3]: Reload source live too, clamp numeric values, report partial failures accurately
  const handleCloneAttributes = useCallback(
    async (source: EntityResponse, target: EntityResponse) => {
      if (!statusRef.current?.ready) {
        throw new Error("Chưa kết nối FM27 / Chưa nạp Save.");
      }
      if (source.uid === target.uid && source.kind === target.kind) {
        pushToast(
          "Cùng một đối tượng",
          "Hãy chọn hai cầu thủ khác nhau để sao chép chỉ số.",
          "info"
        );
        return;
      }

      const startSaveGuid = getActiveSaveGuid();

      await runExclusiveBridgeJob(async () => {
        try {
          // Reload source live (falling back to passed source if reload fails)
          let liveSource = source;
          const sourceParams = resolveEntityLoadParams(
            source.kind,
            source.uid,
            source.refKey
          );
          if (sourceParams) {
            try {
              const fetchedSource = await bridgeApi.loadEntity({
                ...sourceParams,
                sections: "details",
              });
              markBackgroundBridgeEntityLoad(fetchedSource);
              if (!source.uid || fetchedSource.uid === source.uid) {
                liveSource = fetchedSource;
              }
            } catch {
              // Fall back to passed source snapshot
            }
          }

          if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
            throw new Error("Đã chuyển file save FM27 — hủy sao chép chỉ số.");
          }

          const targetParams =
            resolveEntityLoadParams(target.kind, target.uid, target.refKey) ?? {
              refKey: target.refKey,
            };

          // Reload target live right before writing so bridge field IDs & originals are 100% fresh
          const liveTarget = await bridgeApi.loadEntity({
            ...targetParams,
            sections: "details",
          });
          markBackgroundBridgeEntityLoad(liveTarget);

          if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
            throw new Error("Đã chuyển file save FM27 — hủy sao chép chỉ số.");
          }
          if (
            target.uid > 0 &&
            liveTarget.uid > 0 &&
            liveTarget.uid !== target.uid
          ) {
            throw new Error(
              `UID không khớp cho ${target.name} (#${liveTarget.uid} ≠ #${target.uid}).`
            );
          }

          const isOpenTarget = Boolean(
            entityRef.current &&
              entityRef.current.uid === liveTarget.uid &&
              entityRef.current.kind === liveTarget.kind
          );

          const isCloneableField = (f: FieldItem) =>
            isCorePlayerAttr20(f) ||
            (f.semanticType === "ability200" && !isRecommendedCaField(f));

          const sourceByStable = new Map<string, FieldItem>();
          const sourceByNormName = new Map<string, FieldItem>();
          for (const sf of liveSource.fields) {
            if (!isCloneableField(sf)) continue;
            sourceByStable.set(sf.stableKey.toLowerCase(), sf);
            const nn = normalizeSearch(sf.name);
            if (!sourceByNormName.has(nn)) sourceByNormName.set(nn, sf);
          }

          const edits: Array<{ field: FieldItem; value: string }> = [];
          for (const tf of liveTarget.fields) {
            if (tf.isReadOnly || !isCloneableField(tf)) continue;
            const sf =
              sourceByStable.get(tf.stableKey.toLowerCase()) ??
              sourceByNormName.get(normalizeSearch(tf.name));
            if (!sf) continue;
            // Clamp value cleanly to target field bounds via parseAndClampNumericField
            let nextVal = sf.value;
            if (isNumericFieldKind(tf)) {
              const clamped = parseAndClampNumericField(tf, sf.value);
              if (!clamped.ok) continue;
              nextVal = clamped.value;
            }
            if (
              normalizeComparableValue(tf, nextVal) !==
              normalizeComparableValue(tf, tf.value)
            ) {
              edits.push({ field: tf, value: nextVal });
            }
          }

          if (edits.length === 0) {
            if (isOpenTarget) {
              adoptFreshOpenEntity(liveTarget);
            }
            pushToast(
              "Không có chỉ số khác biệt để sao chép",
              `${liveSource.name} và ${liveTarget.name} đã có bộ chỉ số giống nhau.`,
              "info"
            );
            return;
          }

          const res = await bridgeApi.batchSetFields(
            edits.map((e) => ({ id: e.field.id, value: e.value }))
          );

          const resById = new Map(res.results.map((r) => [r.id, r]));
          const vaultEdits: Array<{
            field: FieldItem;
            updatedField: FieldItem;
            prevValue: string;
            newValue: string;
          }> = [];
          const appliedMap = new Map<string, FieldItem>();
          const overwrittenStableKeys = new Set<string>();

          for (const e of edits) {
            const r = resById.get(e.field.id);
            if (r?.ok) {
              const finalVal =
                r.value !== undefined && r.value !== "" ? r.value : e.value;
              const updatedField = applyWrittenFieldState(
                e.field,
                finalVal,
                r.displayValue
              );
              vaultEdits.push({
                field: e.field,
                updatedField,
                prevValue: e.field.value,
                newValue: updatedField.value,
              });
              appliedMap.set(e.field.id, updatedField);
              overwrittenStableKeys.add(e.field.stableKey);
            }
          }

          const failedCount = edits.length - vaultEdits.length;

          if (vaultEdits.length > 0) {
            await recordVaultEdits(liveTarget, vaultEdits);
            await syncFreezeRulesForCommittedEdits(liveTarget, vaultEdits);
            bumpCompareCache();
            if (
              isOpenTarget &&
              entityRef.current &&
              entityRef.current.uid === liveTarget.uid &&
              entityRef.current.kind === liveTarget.kind
            ) {
              const nextFields = liveTarget.fields.map(
                (f) => appliedMap.get(f.id) ?? f
              );
              adoptFreshOpenEntity(
                { ...liveTarget, fields: nextFields },
                overwrittenStableKeys
              );
            }
            refreshActiveSquadOrStaff();
            refreshStatus();
            if (failedCount > 0) {
              pushToast(
                `Đã sao chép ${vaultEdits.length}/${edits.length} chỉ số sang ${liveTarget.name}`,
                `${failedCount} chỉ số không thể ghi · Giá trị gốc đã lưu vào Kho gốc.`,
                "warning"
              );
            } else {
              pushToast(
                `Đã sao chép ${vaultEdits.length} chỉ số sang ${liveTarget.name}`,
                `Giá trị gốc của ${liveTarget.name} đã lưu tự động vào Kho gốc.`,
                "success"
              );
            }
          } else {
            throw new Error("Bridge từ chối ghi bộ chỉ số sao chép.");
          }
        } finally {
          if (editorScopeDirtyRef.current && entityRef.current) {
            await refreshOpenEntityIfDirty();
          }
        }
      });
    },
    [
      adoptFreshOpenEntity,
      bumpCompareCache,
      getActiveSaveGuid,
      markBackgroundBridgeEntityLoad,
      pushToast,
      recordVaultEdits,
      refreshActiveSquadOrStaff,
      refreshOpenEntityIfDirty,
      refreshStatus,
      resolveEntityLoadParams,
      runExclusiveBridgeJob,
      syncFreezeRulesForCommittedEdits,
    ]
  );

  // =========================================================================
  // v5.0 Master Engine Handlers (Club Audit, Coach 5★, Opposition, Similar, HUD)
  // =========================================================================

  const runPlayerDirectAction = useCallback(
    async (
      action: string,
      label: string,
      player: { refKey: string; uid: number; name: string }
    ): Promise<void> => {
      if (!statusRef.current?.ready) {
        pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy mở game FM27 và nạp file save trước khi thực thi.",
          "warning"
        );
        return;
      }
      if (!player.refKey) {
        pushToast(
          `Không thể thực thi ${label}`,
          "Thiếu định danh (refKey) của cầu thủ.",
          "error"
        );
        return;
      }

      try {
        await runExclusiveBridgeJob(async () => {
          const res = await bridgeApi.runAction(
            action,
            "ref",
            player.refKey,
            undefined,
            { canonical: true }
          );
          if (!res.ok) throw new Error(res.error || "Action failed");

          await hydrationPromiseRef.current;

          const entry: ActionLogEntry = {
            id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            saveGuid: getActiveSaveGuid(),
            action,
            label,
            target: "ref",
            entityName: player.name || player.refKey,
            entityUid: player.uid > 0 ? player.uid : undefined,
            timestamp: new Date().toISOString(),
          };
          const nextLog = [entry, ...actionLogRef.current].slice(0, 200);
          actionLogRef.current = nextLog;
          setActionLog(nextLog);
          desktopApi.saveActionLog(nextLog).catch(() => {});

          bumpCompareCache();
          pushToast(label, player.name, "success");

          // Wait briefly for FM27 C++ to propagate injury/ban/morale state before reading back
          await new Promise((resolve) => setTimeout(resolve, 320));

          if (
            entityRef.current &&
            entityRef.current.kind === "person" &&
            ((player.uid > 0 && entityRef.current.uid === player.uid) ||
              entityRef.current.refKey === player.refKey)
          ) {
            if (
              Object.keys(draftsRef.current).length === 0 &&
              Object.keys(instantTimers.current).length === 0
            ) {
              editorScopeDirtyRef.current = true;
              await refreshOpenEntityIfDirty();
            } else {
              editorScopeDirtyRef.current = true;
            }
          }

          refreshStatus();
          await refreshActiveSquadOrStaff();
          if (
            activeTeamScopeRef.current.scope !== "first" ||
            (activeTeamScopeRef.current.teamIndex ?? 0) !== 0
          ) {
            await refreshFirstTeamSquadBackground();
          }
          await refreshClubAudit(true);
        });
      } catch (e) {
        pushToast(
          `Lỗi: ${label}`,
          e instanceof Error ? e.message : String(e),
          "error"
        );
      }
    },
    [
      bumpCompareCache,
      getActiveSaveGuid,
      pushToast,
      refreshActiveSquadOrStaff,
      refreshClubAudit,
      refreshFirstTeamSquadBackground,
      refreshOpenEntityIfDirty,
      refreshStatus,
      runExclusiveBridgeJob,
    ]
  );

  const handleAuditQuickFix = useCallback(
    async (issue: ClubAuditIssue): Promise<void> => {
      const action = issue.quickAction ?? "open_editor";
      if (action === "open_editor") {
        if (issue.playerRefKey) {
          void loadEntityIntoEditor({ refKey: issue.playerRefKey }, "editor");
        } else {
          void handleOpenRef(
            issue.playerRefKey,
            "person",
            issue.playerName,
            issue.playerUid
          );
        }
        return;
      }

      if (!statusRef.current?.ready) {
        pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy mở game FM27 và nạp file save trước khi xử lý nhanh.",
          "warning"
        );
        return;
      }

      const targetPlayer = {
        refKey: issue.playerRefKey,
        uid: issue.playerUid,
        name: issue.playerName,
      };

      if (action === "heal_injury") {
        await runPlayerDirectAction(
          "PlayerRemoveAllInjuries",
          "Đã chữa chấn thương",
          targetPlayer
        );
        return;
      }
      if (action === "remove_ban") {
        await runPlayerDirectAction(
          "PlayerRemoveAllBans",
          "Đã gỡ án treo giò",
          targetPlayer
        );
        return;
      }
      if (action === "clear_unhappiness") {
        await runPlayerDirectAction(
          "PlayerRemoveAllUnhappiness",
          "Đã xóa bất mãn",
          targetPlayer
        );
        return;
      }
      if (action === "peak_fitness") {
        await runMassEditTargets(
          [
            {
              refKey: issue.playerRefKey,
              uid: issue.playerUid,
              name: issue.playerName,
              kind: "person",
              isStaff: false,
            },
          ],
          { type: "peak_fitness" },
          { skipClubAuditRefresh: true }
        );
        await refreshClubAudit(true);
        return;
      }
      if (action === "extend_contract") {
        await runMassEditTargets(
          [
            {
              refKey: issue.playerRefKey,
              uid: issue.playerUid,
              name: issue.playerName,
              kind: "person",
              isStaff: false,
            },
          ],
          { type: "extend_contract", years: 2 },
          { skipClubAuditRefresh: true }
        );
        await refreshClubAudit(true);
      }
    },
    [
      handleOpenRef,
      loadEntityIntoEditor,
      pushToast,
      refreshClubAudit,
      runMassEditTargets,
      runPlayerDirectAction,
    ]
  );

  const handleAuditQuickFixAll = useCallback(
    async (
      issues: ClubAuditIssue[],
      onProgress?: (done: number, total: number, currentLabel: string) => void
    ): Promise<void> => {
      if (!statusRef.current?.ready) {
        pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy mở game FM27 và nạp file save trước khi xử lý hàng loạt.",
          "warning"
        );
        return;
      }

      // Deduplicate auto-fixable issues by (quickAction, playerRefKey)
      const seen = new Set<string>();
      const directItems: Array<{
        issue: ClubAuditIssue;
        actionName: string;
        label: string;
      }> = [];
      const fitnessTargets: MassEditTarget[] = [];
      const contractTargets: MassEditTarget[] = [];

      for (const issue of issues) {
        const action = issue.quickAction;
        if (!action || action === "open_editor" || !issue.playerRefKey) continue;
        const dedupeKey = `${action}::${issue.playerRefKey}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        if (action === "heal_injury") {
          directItems.push({
            issue,
            actionName: "PlayerRemoveAllInjuries",
            label: "Chữa chấn thương",
          });
        } else if (action === "remove_ban") {
          directItems.push({
            issue,
            actionName: "PlayerRemoveAllBans",
            label: "Gỡ án treo giò",
          });
        } else if (action === "clear_unhappiness") {
          directItems.push({
            issue,
            actionName: "PlayerRemoveAllUnhappiness",
            label: "Xóa bất mãn",
          });
        } else if (action === "peak_fitness") {
          fitnessTargets.push({
            refKey: issue.playerRefKey,
            uid: issue.playerUid,
            name: issue.playerName,
            kind: "person",
            isStaff: false,
          });
        } else if (action === "extend_contract") {
          contractTargets.push({
            refKey: issue.playerRefKey,
            uid: issue.playerUid,
            name: issue.playerName,
            kind: "person",
            isStaff: false,
          });
        }
      }

      const totalSteps =
        directItems.length + fitnessTargets.length + contractTargets.length;
      if (totalSteps === 0) return;

      let completed = 0;
      let directSucceeded = 0;
      let directFailed = 0;
      const startSaveGuid = getActiveSaveGuid();

      if (directItems.length > 0) {
        await runExclusiveBridgeJob(async () => {
          await hydrationPromiseRef.current;
          const newEntries: ActionLogEntry[] = [];
          let touchedOpenEntity = false;

          for (const item of directItems) {
            if (!statusRef.current?.ready) break;
            if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) break;

            onProgress?.(
              completed,
              totalSteps,
              `${item.label} · ${item.issue.playerName}`
            );

            try {
              const res = await bridgeApi.runAction(
                item.actionName,
                "ref",
                item.issue.playerRefKey,
                undefined,
                { canonical: true }
              );
              if (!res.ok) throw new Error(res.error || "Action failed");

              directSucceeded += 1;
              newEntries.push({
                id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
                saveGuid: getActiveSaveGuid(),
                action: item.actionName,
                label: item.label,
                target: "ref",
                entityName: item.issue.playerName || item.issue.playerRefKey,
                entityUid: item.issue.playerUid > 0 ? item.issue.playerUid : undefined,
                timestamp: new Date().toISOString(),
              });

              if (
                entityRef.current &&
                entityRef.current.kind === "person" &&
                ((item.issue.playerUid > 0 &&
                  entityRef.current.uid === item.issue.playerUid) ||
                  entityRef.current.refKey === item.issue.playerRefKey)
              ) {
                touchedOpenEntity = true;
              }
            } catch {
              directFailed += 1;
            }
            completed += 1;
            onProgress?.(
              completed,
              totalSteps,
              `${item.label} · ${item.issue.playerName}`
            );
          }

          if (newEntries.length > 0) {
            const nextLog = [...newEntries.reverse(), ...actionLogRef.current].slice(
              0,
              200
            );
            actionLogRef.current = nextLog;
            setActionLog(nextLog);
            desktopApi.saveActionLog(nextLog).catch(() => {});
            bumpCompareCache();
          }

          if (touchedOpenEntity) {
            editorScopeDirtyRef.current = true;
            if (
              Object.keys(draftsRef.current).length === 0 &&
              Object.keys(instantTimers.current).length === 0
            ) {
              await refreshOpenEntityIfDirty();
            }
          }
        });
      }

      if (fitnessTargets.length > 0) {
        onProgress?.(
          completed,
          totalSteps,
          `Hồi thể lực (${fitnessTargets.length} cầu thủ)`
        );
        await runMassEditTargets(
          fitnessTargets,
          { type: "peak_fitness" },
          { skipClubAuditRefresh: true }
        );
        completed += fitnessTargets.length;
        onProgress?.(completed, totalSteps, "Đã hồi thể lực");
      }

      if (contractTargets.length > 0) {
        onProgress?.(
          completed,
          totalSteps,
          `Gia hạn hợp đồng +2 năm (${contractTargets.length} cầu thủ)`
        );
        await runMassEditTargets(
          contractTargets,
          { type: "extend_contract", years: 2 },
          { skipClubAuditRefresh: true }
        );
        completed += contractTargets.length;
        onProgress?.(completed, totalSteps, "Đã gia hạn hợp đồng");
      }

      if (directItems.length > 0) {
        if (directSucceeded > 0) {
          pushToast(
            `Bác sĩ CLB: Đã xử lý ${directSucceeded}/${directItems.length} lệnh trực tiếp`,
            directFailed > 0
              ? `${directFailed} lệnh không thực thi được — hãy kiểm tra lại trạng thái cầu thủ.`
              : "Chấn thương, thẻ phạt & tinh thần đã được cập nhật vào FM27.",
            directFailed > 0 ? "warning" : "success"
          );
        } else if (directFailed > 0) {
          pushToast(
            "Không thể thực thi lệnh trực tiếp",
            `${directFailed} mục gặp lỗi khi gửi sang FM27 Bridge.`,
            "error"
          );
        }

        if (directSucceeded > 0) {
          await new Promise((resolve) => setTimeout(resolve, 320));
        }

        refreshStatus();
        await refreshActiveSquadOrStaff();
        if (
          activeTeamScopeRef.current.scope !== "first" ||
          (activeTeamScopeRef.current.teamIndex ?? 0) !== 0
        ) {
          await refreshFirstTeamSquadBackground();
        }
      }

      await refreshClubAudit(true);
    },
    [
      bumpCompareCache,
      getActiveSaveGuid,
      pushToast,
      refreshActiveSquadOrStaff,
      refreshClubAudit,
      refreshFirstTeamSquadBackground,
      refreshOpenEntityIfDirty,
      refreshStatus,
      runExclusiveBridgeJob,
      runMassEditTargets,
    ]
  );

  const runOptimizeCoachAssignments = useCallback(
    async (
      assignments: Array<{ coach: StaffMember; categoryId: CoachingCategoryId }>,
      singleCategoryLabel?: string,
      reporter?: ChangeConfirmProgressReporter
    ): Promise<void> => {
      if (readOnlyModeRef.current) {
        if (reporter) {
          for (const item of assignments) {
            const key = item.coach.refKey || `uid:${item.coach.uid}`;
            reporter.setItemStatus(key, "error", "Chế độ Chỉ Đọc đang bật");
          }
        }
        pushToast(
          "Chế độ Chỉ Đọc đang bật",
          "Hãy tắt Chế độ Chỉ Đọc trong Công tắc An toàn (Chẩn đoán) trước khi tối ưu HLV.",
          "warning"
        );
        return;
      }
      if (!statusRef.current?.ready) {
        if (reporter) {
          for (const item of assignments) {
            const key = item.coach.refKey || `uid:${item.coach.uid}`;
            reporter.setItemStatus(
              key,
              "error",
              "Chưa kết nối FM27 / Chưa nạp Save"
            );
          }
        }
        pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy mở game FM27 và nạp file save trước khi tối ưu HLV.",
          "warning"
        );
        return;
      }
      if (assignments.length === 0 || massEditingRef.current) return;

      // Group categoryIds by coach.refKey so each coach is loaded & batch-edited only once
      const grouped = new Map<
        string,
        { coach: StaffMember; categoryIds: CoachingCategoryId[] }
      >();
      for (const item of assignments) {
        const key = item.coach.refKey || `uid:${item.coach.uid}`;
        const existing = grouped.get(key);
        if (!existing) {
          grouped.set(key, {
            coach: item.coach,
            categoryIds: [item.categoryId],
          });
        } else if (!existing.categoryIds.includes(item.categoryId)) {
          existing.categoryIds.push(item.categoryId);
        }
      }

      const coachGroups = Array.from(grouped.values());
      if (coachGroups.length === 0) return;

      clearAllInstantTimers(true);
      const startSaveGuid = getActiveSaveGuid();

      await runExclusiveBridgeJob(async () => {
        if (massEditingRef.current) return;
        if (!statusRef.current?.ready) {
          pushToast(
            "Chưa kết nối FM27 / Chưa nạp Save",
            "Mất kết nối FM27 Bridge trước khi tối ưu HLV.",
            "error"
          );
          return;
        }
        if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
          pushToast(
            "Đã chuyển file save",
            "Dừng tối ưu HLV để bảo vệ dữ liệu.",
            "warning"
          );
          return;
        }

        massEditingRef.current = true;
        setMassBusy(true);
        setMassProgress({
          active: true,
          current: 0,
          total: coachGroups.length,
          label: coachGroups[0]?.coach.name || "",
        });

        let boostedCoaches = 0;
        let alreadyMaxedCoaches = 0;
        let failedCoaches = 0;
        let totalFieldsWritten = 0;
        let failedFieldWrites = 0;
        let abortedSaveSwitch = false;
        let abortedConnection = false;
        let lastErrorMsg = "";

        const coachBatchMeta = {
          batchId: `coach_${Date.now()}`,
          batchLabel: singleCategoryLabel
            ? `Tối ưu HLV 5★ · ${singleCategoryLabel} (${coachGroups.length} HLV)`
            : `Tối ưu HLV 5★ (${coachGroups.length} HLV)`,
        };
        const canUseRamBatch =
          !ramWritesDisabledRef.current && bridgeHasRamDirectBatch();
        const ramCoachGroups: Array<{
          coach: StaffMember;
          categoryIds: CoachingCategoryId[];
          coachKey: string;
          specs: RamFieldSpecDescriptor[];
        }> = [];
        const fallbackCoachGroups: Array<{
          coach: StaffMember;
          categoryIds: CoachingCategoryId[];
        }> = [];
        const ramWrittenByCoachKey = new Map<string, number>();

        for (const grp of coachGroups) {
          const coachKey = grp.coach.refKey || `uid:${grp.coach.uid}`;
          const specs = canUseRamBatch
            ? buildCoachRamSpecs(grp.categoryIds)
            : [];
          if (
            canUseRamBatch &&
            specs.length > 0 &&
            (grp.coach.uid > 0 || Boolean(grp.coach.refKey))
          ) {
            ramCoachGroups.push({
              coach: grp.coach,
              categoryIds: grp.categoryIds,
              coachKey,
              specs,
            });
          } else {
            fallbackCoachGroups.push(grp);
          }
        }

        try {
          if (ramCoachGroups.length > 0) {
            if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
              abortedSaveSwitch = true;
              pushToast(
                "Đã chuyển file save",
                "Dừng tối ưu HLV để bảo vệ dữ liệu.",
                "warning"
              );
            } else {
              reporter?.setStatusMessage(
                `Đang tối ưu 5★ qua RAM trực tiếp (${ramCoachGroups.length} HLV)...`
              );
              setMassProgress({
                active: true,
                current: 1,
                total: coachGroups.length,
                label: `RAM trực tiếp · ${ramCoachGroups.length} HLV`,
              });

              const ramEdits: RamDirectBatchEdit[] = [];
              const editSpecByCoachKey = new Map<
                string,
                Array<{ key: string; spec: RamFieldSpecDescriptor }>
              >();

              for (const grp of ramCoachGroups) {
                reporter?.setItemStatus(grp.coachKey, "writing");
                const uid =
                  grp.coach.uid || inferUidFromRefKey(grp.coach.refKey);
                const entries: Array<{
                  key: string;
                  spec: RamFieldSpecDescriptor;
                }> = [];
                for (const spec of grp.specs) {
                  const key = `${grp.coachKey}::${spec.attrKey}`;
                  entries.push({ key, spec });
                  ramEdits.push({
                    key,
                    refKey: grp.coach.refKey || "",
                    uid,
                    sectionGroup: "StaffDetailsSections",
                    path: spec.path,
                    name: spec.name,
                    value: "20",
                    mode: "enforce_min",
                    expectedPrev: "",
                  });
                }
                editSpecByCoachKey.set(grp.coachKey, entries);
              }

              try {
                const ramRes = await bridgeApi.ramDirectBatch(ramEdits);
                if (
                  startSaveGuid > 0 &&
                  getActiveSaveGuid() !== startSaveGuid
                ) {
                  abortedSaveSwitch = true;
                  pushToast(
                    "Đã chuyển file save",
                    "Dừng tối ưu HLV để bảo vệ dữ liệu.",
                    "warning"
                  );
                } else {
                  const openMutations: Array<{
                    uid: number;
                    refKey?: string;
                    fieldPath: string;
                    fieldName: string;
                    value: string;
                    displayValue?: string;
                  }> = [];

                  for (const grp of ramCoachGroups) {
                    const coachEntries =
                      editSpecByCoachKey.get(grp.coachKey) ?? [];
                    const partition = partitionRamBatchResults(
                      coachEntries,
                      (e) => e.key,
                      ramRes
                    );

                    const vaultEdits: Array<{
                      field: FieldItem;
                      updatedField: FieldItem;
                      prevValue: string;
                      newValue: string;
                    }> = [];
                    let synthEntity: EntityResponse | null = null;
                    const uid =
                      grp.coach.uid || inferUidFromRefKey(grp.coach.refKey);

                    for (const { item, result } of partition.written) {
                      const finalVal =
                        result.value !== undefined && result.value !== ""
                          ? result.value
                          : "20";
                      const prevVal =
                        result.previousValue !== undefined &&
                        result.previousValue !== ""
                          ? result.previousValue
                          : finalVal;
                      const built = buildSyntheticRamEntityAndEdit({
                        openEntity: entityRef.current,
                        refKey: grp.coach.refKey,
                        uid,
                        name: grp.coach.name,
                        isPlayer: false,
                        fieldGroup: "StaffDetailsSections",
                        fieldPath: item.spec.path,
                        fieldName: item.spec.name,
                        prevValue: prevVal,
                        newValue: finalVal,
                        displayValue: result.displayValue,
                      });
                      synthEntity = built.entity;
                      vaultEdits.push(built.edit);
                      openMutations.push({
                        uid: built.entity.uid,
                        refKey: grp.coach.refKey,
                        fieldPath: item.spec.path,
                        fieldName: item.spec.name,
                        value: finalVal,
                        displayValue: result.displayValue,
                      });
                    }

                    if (synthEntity && vaultEdits.length > 0) {
                      await recordVaultEdits(
                        synthEntity,
                        vaultEdits,
                        coachBatchMeta
                      );
                      await syncFreezeRulesForCommittedEdits(
                        synthEntity,
                        vaultEdits
                      );
                    }

                    if (partition.fallback.length > 0) {
                      if (vaultEdits.length > 0) {
                        totalFieldsWritten += vaultEdits.length;
                        ramWrittenByCoachKey.set(
                          grp.coachKey,
                          vaultEdits.length
                        );
                      }
                      fallbackCoachGroups.push({
                        coach: grp.coach,
                        categoryIds: grp.categoryIds,
                      });
                      continue;
                    }

                    const rejectedCount = partition.rejected.length;
                    let coachLastErr = "";
                    for (const { result } of partition.rejected) {
                      failedFieldWrites += 1;
                      if (result.error) {
                        lastErrorMsg = result.error;
                        coachLastErr = result.error;
                      }
                    }

                    if (vaultEdits.length > 0) {
                      boostedCoaches += 1;
                      totalFieldsWritten += vaultEdits.length;
                      if (rejectedCount > 0) {
                        reporter?.setItemStatus(
                          grp.coachKey,
                          "error",
                          `Lưu ${vaultEdits.length}/${coachEntries.length} chỉ số${
                            coachLastErr ? ` · ${coachLastErr}` : ""
                          }`
                        );
                      } else {
                        reporter?.setItemStatus(
                          grp.coachKey,
                          "saved",
                          `+${vaultEdits.length} chỉ số (5★)`
                        );
                      }
                    } else if (rejectedCount > 0) {
                      failedCoaches += 1;
                      reporter?.setItemStatus(
                        grp.coachKey,
                        "error",
                        coachLastErr ||
                          ramRes.error ||
                          "Không ghi được chỉ số HLV"
                      );
                    } else {
                      alreadyMaxedCoaches += 1;
                      reporter?.setItemStatus(
                        grp.coachKey,
                        "skipped",
                        "Đã đạt 20/20"
                      );
                    }
                  }

                  if (openMutations.length > 0) {
                    syncOpenEntityFromRamMutations(openMutations);
                  }
                }
              } catch (err) {
                lastErrorMsg = err instanceof Error ? err.message : String(err);
                if (isConnectionOrTimeoutError(err)) {
                  abortedConnection = true;
                  for (const grp of ramCoachGroups) {
                    failedCoaches += 1;
                    reporter?.setItemStatus(
                      grp.coachKey,
                      "error",
                      lastErrorMsg
                    );
                  }
                } else {
                  for (const grp of ramCoachGroups) {
                    fallbackCoachGroups.push({
                      coach: grp.coach,
                      categoryIds: grp.categoryIds,
                    });
                  }
                }
              }
            }
          }

          const nativeCoachGroups =
            abortedSaveSwitch || abortedConnection ? [] : fallbackCoachGroups;

          for (let i = 0; i < nativeCoachGroups.length; i++) {
            if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
              abortedSaveSwitch = true;
              pushToast(
                "Đã chuyển file save",
                "Dừng tối ưu HLV để bảo vệ dữ liệu.",
                "warning"
              );
              break;
            }

            const { coach, categoryIds } = nativeCoachGroups[i];
            const coachKey = coach.refKey || `uid:${coach.uid}`;
            reporter?.setItemStatus(coachKey, "writing");
            reporter?.setStatusMessage(
              `Đang tối ưu ${i + 1}/${nativeCoachGroups.length} · ${coach.name}...`
            );
            setMassProgress({
              active: true,
              current: i + 1,
              total: nativeCoachGroups.length,
              label: coach.name,
            });

            try {
              const params =
                resolveEntityLoadParams("person", coach.uid, coach.refKey) ??
                (coach.refKey ? { refKey: coach.refKey } : null);
              if (!params) {
                failedCoaches += 1;
                lastErrorMsg = `Thiếu refKey cho ${coach.name}`;
                reporter?.setItemStatus(coachKey, "error", lastErrorMsg);
                continue;
              }

              const liveEntity = await bridgeApi.loadEntity({
                ...params,
                sections: "details",
              });
              markBackgroundBridgeEntityLoad(liveEntity);

              if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
                abortedSaveSwitch = true;
                pushToast(
                  "Đã chuyển file save",
                  "Dừng tối ưu HLV để bảo vệ dữ liệu.",
                  "warning"
                );
                break;
              }
              if (
                coach.uid > 0 &&
                liveEntity.uid > 0 &&
                liveEntity.uid !== coach.uid
              ) {
                failedCoaches += 1;
                lastErrorMsg = `UID không khớp cho ${coach.name}`;
                reporter?.setItemStatus(coachKey, "error", lastErrorMsg);
                continue;
              }

              const isOpenEntity = Boolean(
                entityRef.current &&
                  entityRef.current.uid === liveEntity.uid &&
                  entityRef.current.kind === liveEntity.kind
              );

              const edits = buildCoachBoostEdits(liveEntity, categoryIds);
              if (edits.length === 0) {
                const priorRamWritten = ramWrittenByCoachKey.get(coachKey) ?? 0;
                if (priorRamWritten > 0) {
                  boostedCoaches += 1;
                  reporter?.setItemStatus(
                    coachKey,
                    "saved",
                    `+${priorRamWritten} chỉ số (5★)`
                  );
                } else {
                  alreadyMaxedCoaches += 1;
                  reporter?.setItemStatus(coachKey, "skipped", "Đã đạt 20/20");
                }
                if (isOpenEntity) {
                  adoptFreshOpenEntity(liveEntity);
                }
                continue;
              }

              if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) {
                abortedSaveSwitch = true;
                pushToast(
                  "Đã chuyển file save",
                  "Dừng tối ưu HLV để bảo vệ dữ liệu.",
                  "warning"
                );
                break;
              }

              const res = await bridgeApi.batchSetFields(
                edits.map((e) => ({ id: e.field.id, value: e.value }))
              );
              const resById = new Map(res.results.map((r) => [r.id, r]));
              const vaultEdits: Array<{
                field: FieldItem;
                updatedField: FieldItem;
                prevValue: string;
                newValue: string;
              }> = [];
              const appliedMap = new Map<string, FieldItem>();
              const overwrittenStableKeys = new Set<string>();

              let coachFailedFields = 0;
              let coachLastErr = "";
              for (const e of edits) {
                const r = resById.get(e.field.id);
                if (r?.ok) {
                  const finalVal =
                    r.value !== undefined && r.value !== "" ? r.value : e.value;
                  const updatedField = applyWrittenFieldState(
                    e.field,
                    finalVal,
                    r.displayValue
                  );
                  appliedMap.set(e.field.id, updatedField);
                  overwrittenStableKeys.add(e.field.stableKey);
                  vaultEdits.push({
                    field: e.field,
                    updatedField,
                    prevValue: e.field.value,
                    newValue: updatedField.value,
                  });
                } else {
                  failedFieldWrites += 1;
                  coachFailedFields += 1;
                  if (r?.error) {
                    lastErrorMsg = r.error;
                    coachLastErr = r.error;
                  }
                }
              }

              const priorRamWritten = ramWrittenByCoachKey.get(coachKey) ?? 0;
              if (vaultEdits.length > 0) {
                boostedCoaches += 1;
                totalFieldsWritten += vaultEdits.length;
                await recordVaultEdits(liveEntity, vaultEdits, coachBatchMeta);
                await syncFreezeRulesForCommittedEdits(liveEntity, vaultEdits);
                const combinedSaved = priorRamWritten + vaultEdits.length;
                if (coachFailedFields > 0) {
                  reporter?.setItemStatus(
                    coachKey,
                    "error",
                    `Lưu ${combinedSaved}/${priorRamWritten + edits.length} chỉ số${
                      coachLastErr ? ` · ${coachLastErr}` : ""
                    }`
                  );
                } else {
                  reporter?.setItemStatus(
                    coachKey,
                    "saved",
                    `+${combinedSaved} chỉ số (5★)`
                  );
                }
                if (
                  isOpenEntity &&
                  entityRef.current &&
                  entityRef.current.uid === liveEntity.uid &&
                  entityRef.current.kind === liveEntity.kind
                ) {
                  const nextFields = liveEntity.fields.map(
                    (f) => appliedMap.get(f.id) ?? f
                  );
                  adoptFreshOpenEntity(
                    { ...liveEntity, fields: nextFields },
                    overwrittenStableKeys
                  );
                }
              } else if (priorRamWritten > 0) {
                boostedCoaches += 1;
                reporter?.setItemStatus(
                  coachKey,
                  "error",
                  `Lưu ${priorRamWritten}/${priorRamWritten + edits.length} chỉ số${
                    coachLastErr ? ` · ${coachLastErr}` : ""
                  }`
                );
              } else {
                failedCoaches += 1;
                if (!lastErrorMsg && res.error) lastErrorMsg = res.error;
                reporter?.setItemStatus(
                  coachKey,
                  "error",
                  coachLastErr || res.error || "Không ghi được chỉ số HLV"
                );
              }
            } catch (err) {
              failedCoaches += 1;
              lastErrorMsg = err instanceof Error ? err.message : String(err);
              reporter?.setItemStatus(coachKey, "error", lastErrorMsg);
              if (isConnectionOrTimeoutError(err)) {
                abortedConnection = true;
                break;
              }
            }
          }

          if (totalFieldsWritten > 0) {
            bumpCompareCache();
          }
          await refreshStaff(true);
          refreshStatus();

          const isSingle = coachGroups.length === 1;
          const singleCoachName = coachGroups[0]?.coach.name || "HLV";

          if (abortedSaveSwitch) {
            // Save switch warning toast already emitted
          } else if (abortedConnection) {
            pushToast(
              "Mất kết nối FM27 Bridge giữa chừng",
              `Đã tối ưu ${boostedCoaches}/${coachGroups.length} HLV trước khi dừng (${lastErrorMsg}).`,
              "error"
            );
          } else if (
            totalFieldsWritten > 0 &&
            failedCoaches === 0 &&
            failedFieldWrites === 0
          ) {
            pushToast(
              isSingle
                ? `Đã nâng ${singleCoachName} lên chuẩn 5★`
                : `Đã tối ưu 5★ cho ${boostedCoaches}/${coachGroups.length} HLV`,
              isSingle && singleCategoryLabel
                ? `${singleCategoryLabel} · Cập nhật ${totalFieldsWritten} chỉ số (đã lưu Kho gốc).`
                : `Cập nhật ${totalFieldsWritten} chỉ số huấn luyện & DDM · Giá trị gốc đã lưu vào Kho gốc.`,
              "success"
            );
          } else if (totalFieldsWritten > 0) {
            pushToast(
              `Đã tối ưu ${boostedCoaches}/${coachGroups.length} HLV (có lỗi một phần)`,
              `Cập nhật ${totalFieldsWritten} chỉ số${
                failedCoaches > 0 ? ` · ${failedCoaches} HLV lỗi` : ""
              }${lastErrorMsg ? ` · ${lastErrorMsg}` : ""}`,
              "warning"
            );
          } else if (failedCoaches > 0 || failedFieldWrites > 0) {
            pushToast(
              "Tối ưu HLV 5★ thất bại",
              lastErrorMsg ||
                "FM27 Bridge từ chối ghi chỉ số hoặc không tìm thấy trường huấn luyện.",
              "error"
            );
          } else if (alreadyMaxedCoaches > 0) {
            pushToast(
              isSingle
                ? `${singleCoachName} đã đạt 20/20 các chỉ số cốt lõi`
                : "Các HLV đã chọn đều đã đạt mức 20/20",
              "Không có chỉ số huấn luyện hoặc DDM nào cần nâng thêm.",
              "info"
            );
          }
        } finally {
          massEditingRef.current = false;
          setMassBusy(false);
          setMassProgress(null);
          if (editorScopeDirtyRef.current && entityRef.current) {
            await refreshOpenEntityIfDirty();
          }
        }
      });
    },
    [
      adoptFreshOpenEntity,
      bumpCompareCache,
      clearAllInstantTimers,
      getActiveSaveGuid,
      markBackgroundBridgeEntityLoad,
      pushToast,
      recordVaultEdits,
      refreshOpenEntityIfDirty,
      refreshStaff,
      refreshStatus,
      resolveEntityLoadParams,
      runExclusiveBridgeJob,
      syncFreezeRulesForCommittedEdits,
      syncOpenEntityFromRamMutations,
    ]
  );

  const requestOptimizeCoachesWithConfirm = useCallback(
    (
      assignments: Array<{ coach: StaffMember; categoryId: CoachingCategoryId }>,
      singleCategoryLabel?: string
    ): Promise<void> => {
      if (!statusRef.current?.ready) {
        pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy mở game FM27 và nạp file save trước khi tối ưu HLV.",
          "warning"
        );
        return Promise.resolve();
      }
      if (assignments.length === 0 || massEditingRef.current) {
        return Promise.resolve();
      }

      const grouped = new Map<
        string,
        { coach: StaffMember; categoryIds: CoachingCategoryId[] }
      >();
      for (const item of assignments) {
        const key = item.coach.refKey || `uid:${item.coach.uid}`;
        const existing = grouped.get(key);
        if (!existing) {
          grouped.set(key, {
            coach: item.coach,
            categoryIds: [item.categoryId],
          });
        } else if (!existing.categoryIds.includes(item.categoryId)) {
          existing.categoryIds.push(item.categoryId);
        }
      }

      const coachGroups = Array.from(grouped.entries());
      const items: ChangeConfirmItem[] = coachGroups.map(
        ([key, { coach, categoryIds }]) => {
          const catLabels = categoryIds
            .map((cid) => COACH_CATEGORY_BY_ID[cid]?.label || cid)
            .join(", ");
          return {
            id: key,
            label: coach.name,
            subLabel: `${coach.job || "Huấn luyện viên"} · ${catLabels}`,
            beforeDisplay: coach.ca > 0 ? `CA ${coach.ca} (< 5★)` : "Chưa đạt 5★",
            afterDisplay: "Đạt chuẩn 5★",
            deltaText: "5★",
            deltaTone: "positive",
          };
        }
      );

      return new Promise<void>((resolve) => {
        setChangeConfirm({
          eyebrow: "Xác nhận thay đổi",
          modeBadge: "Tối ưu HLV 5★",
          title: singleCategoryLabel
            ? `Nâng chuẩn 5★ · ${singleCategoryLabel}`
            : `Tối ưu 5★ cho ${coachGroups.length} HLV`,
          subtitle:
            "Nâng tối thiểu các chỉ số huấn luyện & tinh thần cần thiết để đạt chuẩn 5★ FM27 (tự động lưu Kho gốc).",
          items,
          onCancel: () => resolve(),
          onConfirm: async (selectedIds, reporter) => {
            const chosenSet = new Set(selectedIds);
            const chosenAssignments = assignments.filter((a) =>
              chosenSet.has(a.coach.refKey || `uid:${a.coach.uid}`)
            );
            if (chosenAssignments.length > 0) {
              await runOptimizeCoachAssignments(
                chosenAssignments,
                singleCategoryLabel,
                reporter
              );
            }
            resolve();
          },
        });
      });
    },
    [pushToast, runOptimizeCoachAssignments]
  );

  const handleOptimizeCoach = useCallback(
    async (coach: StaffMember, categoryId: CoachingCategoryId) => {
      const catLabel = COACH_CATEGORY_BY_ID[categoryId]?.label;
      await requestOptimizeCoachesWithConfirm(
        [{ coach, categoryId }],
        catLabel
      );
    },
    [requestOptimizeCoachesWithConfirm]
  );

  const handleOptimizeAllWeakCoaches = useCallback(
    async (
      assignments: Array<{ coach: StaffMember; categoryId: CoachingCategoryId }>
    ) => {
      await requestOptimizeCoachesWithConfirm(assignments);
    },
    [requestOptimizeCoachesWithConfirm]
  );

  const handleLoadOppositionScout = useCallback(
    async (
      clubRefKey: string,
      clubName?: string,
      clubUid?: number
    ): Promise<void> => {
      if (!statusRef.current?.ready) {
        pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy mở game FM27 và nạp file save trước khi soi đối thủ.",
          "warning"
        );
        return;
      }
      const trimmedRef = (clubRefKey ?? "").trim();
      if (!trimmedRef) return;

      const seq = ++oppositionReqSeqRef.current;
      const startSaveGuid = getActiveSaveGuid();
      setOppositionLoading(true);
      setOppositionError(null);
      try {
        const res = await bridgeApi.getOppositionScout(trimmedRef);
        if (oppositionReqSeqRef.current !== seq) return;
        if (startSaveGuid > 0 && getActiveSaveGuid() !== startSaveGuid) return;
        if (!res.ok || res.error) {
          const errMsg = res.error || "Không thể phân tích đội hình đối thủ.";
          const displayErr = /404|not found|unknown/i.test(errMsg)
            ? "Tính năng Soi đối thủ cần Bridge v5.0.0+ (FM27StudioBridge.dll)."
            : errMsg;
          setOppositionError(displayErr);
          pushToast("Không thể soi đối thủ", displayErr, "error");
          return;
        }
        setOppositionError(null);
        setOppositionData(res);
        const resolvedRef = res.club.refKey || trimmedRef;
        const resolvedName = res.club.name || clubName || "CLB";
        const resolvedUid =
          res.club.uid || clubUid || inferUidFromRefKey(resolvedRef);
        setRecentOpponents((prev) =>
          [
            { refKey: resolvedRef, name: resolvedName, uid: resolvedUid },
            ...prev.filter((item) => item.refKey !== resolvedRef),
          ].slice(0, 8)
        );
      } catch (e) {
        if (oppositionReqSeqRef.current !== seq) return;
        const msg = e instanceof Error ? e.message : String(e);
        const displayErr = /404|not found|unknown/i.test(msg)
          ? "Tính năng Soi đối thủ cần Bridge v5.0.0+ (FM27StudioBridge.dll)."
          : msg;
        setOppositionError(displayErr);
        pushToast("Lỗi soi đối thủ", displayErr, "error");
      } finally {
        if (oppositionReqSeqRef.current === seq) {
          setOppositionLoading(false);
        }
      }
    },
    [getActiveSaveGuid, pushToast]
  );

  const handleSearchOppositionClubs = useCallback(
    async (query: string): Promise<GlobalSearchResult[]> => {
      const trimmed = query.trim();
      if (!trimmed || !statusRef.current?.ready) return [];
      try {
        const dbRes = await bridgeApi.searchDbRecords(3, trimmed, 25);
        if (dbRes.ok && dbRes.results.length > 0) {
          return dbRes.results
            .filter((c) => Boolean(c.refKey))
            .map((c) => ({
              refKey: c.refKey,
              uid: c.uid,
              name: c.name,
              kind: "club" as const,
              category: "club",
              dbType: c.tableType,
              isFemale: c.isFemale,
            }));
        }
      } catch {
        // Fallback to /api/search if /api/db-search unavailable
      }
      const res = await bridgeApi.globalSearch(trimmed, 25);
      if (!res.ok) {
        throw new Error(res.error || "Tìm kiếm CLB thất bại.");
      }
      return res.results.filter((r) => r.kind === "club");
    },
    []
  );

  const handleOpenOppositionPlayer = useCallback(
    (p: OppositionPlayer) => {
      if (!p.refKey) return;
      void loadEntityIntoEditor({ refKey: p.refKey }, "editor");
    },
    [loadEntityIntoEditor]
  );

  const handleOpenOppositionClub = useCallback(
    (clubRefKey: string, clubName: string, clubUid: number) => {
      void handleOpenRef(clubRefKey, "club", clubName, clubUid);
    },
    [handleOpenRef]
  );

  const handleFindSimilarPlayers = useCallback(
    async (
      refKey: string,
      opts?: {
        maxAge?: number;
        minPa?: number;
        freeAgent?: boolean;
        contractMonths?: number;
        limit?: number;
        gender?: "same" | "all" | "male" | "female";
      }
    ): Promise<SimilarPlayersResponse> => {
      if (!statusRef.current?.ready) {
        throw new Error("Chưa kết nối FM27 đang chạy.");
      }
      try {
        const res = await bridgeApi.findSimilarPlayers(refKey, opts);
        if (!res.ok) {
          const errMsg = res.error || "Không thể quét cầu thủ tương đồng.";
          if (/404|not found|unknown/i.test(errMsg)) {
            throw new Error(
              "Tính năng Tìm cầu thủ giống cần Bridge v5.0.0+ (FM27StudioBridge.dll)."
            );
          }
          return res;
        }
        return res;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/404|not found|unknown/i.test(msg)) {
          throw new Error(
            "Tính năng Tìm cầu thủ giống cần Bridge v5.0.0+ (FM27StudioBridge.dll)."
          );
        }
        throw e instanceof Error
          ? e
          : new Error(msg || "Không thể quét cầu thủ tương đồng.");
      }
    },
    []
  );

  const handleToggleHudMode = useCallback(
    (forceNext?: boolean) => {
      const next = forceNext !== undefined ? forceNext : !hudModeRef.current;
      if (next === hudModeRef.current) return;
      hudModeRef.current = next;
      setHudMode(next);
      setSpotlightOpen(false);
      setThemeMenuOpen(false);
      void desktopApi
        .setHudWindowMode(next, alwaysOnTopRef.current)
        .catch(() => {});
      if (next && statusRef.current?.ready) {
        if (
          firstTeamSquadRef.current.length === 0 &&
          squadRef.current.length === 0
        ) {
          void refreshSquad({ scope: "first", teamIndex: 0 });
        } else if (firstTeamSquadRef.current.length === 0) {
          void refreshFirstTeamSquadBackground();
        }
      }
    },
    [refreshFirstTeamSquadBackground, refreshSquad]
  );

  const handleHudRefresh = useCallback(() => {
    void (async () => {
      if (!statusRef.current?.ready) {
        await syncConnectionState(true);
      } else {
        await refreshStatus();
        if (
          activeTeamScopeRef.current.scope === "first" &&
          (activeTeamScopeRef.current.teamIndex ?? 0) === 0
        ) {
          await refreshSquad();
        } else {
          await refreshFirstTeamSquadBackground();
        }
        void refreshClubAudit(true);
      }
    })();
  }, [
    refreshClubAudit,
    refreshFirstTeamSquadBackground,
    refreshSquad,
    refreshStatus,
    syncConnectionState,
  ]);

  const handleHudHealPlayer = useCallback(
    async (p: SquadPlayer) => {
      await runPlayerDirectAction(
        "PlayerRemoveAllInjuries",
        "Đã chữa chấn thương",
        { refKey: p.refKey, uid: p.uid, name: p.name }
      );
    },
    [runPlayerDirectAction]
  );

  const handleHudMaxFitnessPlayer = useCallback(
    async (p: SquadPlayer) => {
      if (massEditingRef.current) {
        pushToast(
          "Đang xử lý tác vụ hàng loạt — vui lòng thử lại sau giây lát",
          undefined,
          "info"
        );
        return;
      }
      await runMassEditTargets(
        [
          {
            refKey: p.refKey,
            uid: p.uid,
            name: p.name,
            kind: "person",
            isStaff: false,
            ca: p.ca,
            pa: p.pa,
          },
        ],
        { type: "peak_fitness" }
      );
    },
    [pushToast, runMassEditTargets]
  );

  const handleHudOpenPlayerFull = useCallback(
    (p: SquadPlayer) => {
      handleToggleHudMode(false);
      handleOpenPlayer(p);
    },
    [handleOpenPlayer, handleToggleHudMode]
  );

  // =========================================================================
  // Global Keyboard Shortcuts (Ctrl+K, Ctrl+S, Ctrl+Z, Ctrl+Shift+V, Ctrl+Shift+H, Block F5 & Ctrl+R)
  // Fix [H8]: IME guard + Ctrl+Shift+V typing/modal guard
  // =========================================================================

  useEffect(() => {
    const isTypingInInput = (): boolean => {
      const activeEl = document.activeElement as HTMLElement | null;
      if (!activeEl) return false;
      if (
        activeEl.tagName === "TEXTAREA" ||
        activeEl.tagName === "SELECT" ||
        activeEl.isContentEditable
      ) {
        return true;
      }
      if (activeEl.tagName === "INPUT") {
        const inputType = (
          (activeEl as HTMLInputElement).type || "text"
        ).toLowerCase();
        // Allow shortcuts when focused on range slider, checkbox, radio, or button
        if (
          inputType !== "range" &&
          inputType !== "checkbox" &&
          inputType !== "radio" &&
          inputType !== "button" &&
          inputType !== "submit" &&
          inputType !== "reset"
        ) {
          return true;
        }
      }
      return false;
    };

    const onKey = (e: KeyboardEvent) => {
      // Fix [H8]: Never hijack IME composition events (Vietnamese Telex/VNI, CJK, etc.)
      if (e.isComposing || e.keyCode === 229) return;

      const mod = e.ctrlKey || e.metaKey;
      const lower = e.key.toLowerCase();

      // Block F5 & Ctrl/Cmd+R accidental reload in desktop shell
      if (e.key === "F5" || (mod && lower === "r")) {
        e.preventDefault();
        return;
      }

      // v5.0 Matchday HUD Mode toggle (Ctrl/Cmd+Shift+H) & Escape exit
      if (mod && e.shiftKey && lower === "h") {
        if (isTypingInInput() || spotlightOpenRef.current) return;
        e.preventDefault();
        handleToggleHudMode();
        return;
      }

      if (e.key === "Escape" && hudModeRef.current) {
        e.preventDefault();
        handleToggleHudMode(false);
        return;
      }

      if (mod && lower === "k") {
        if (hudModeRef.current) return;
        e.preventDefault();
        setSpotlightOpen((o) => !o);
        return;
      }

      // Fix [H8]: Do not hijack Ctrl+Shift+V (Paste as plain text) while typing or inside Spotlight
      if (mod && e.shiftKey && lower === "v") {
        if (isTypingInInput() || spotlightOpenRef.current) return;
        e.preventDefault();
        handleLoadViewed();
        return;
      }

      if (mod && lower === "s") {
        e.preventDefault();
        if (spotlightOpenRef.current || changeConfirmRef.current) return;
        const t = tabRef.current;
        if (
          (t === "editor" || t === "club" || t === "manager") &&
          !instantModeRef.current &&
          Object.keys(draftsRef.current).length > 0
        ) {
          handleApplyBatch();
        }
        return;
      }

      if (mod && !e.shiftKey && lower === "z") {
        if (spotlightOpenRef.current || changeConfirmRef.current) return;
        if (isTypingInInput()) return;

        const t = tabRef.current;
        if (
          (t === "editor" || t === "club" || t === "manager") &&
          !instantModeRef.current &&
          draftUndoStackRef.current.length > 0
        ) {
          e.preventDefault();
          handleUndoDraft();
        }
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleApplyBatch, handleLoadViewed, handleToggleHudMode, handleUndoDraft]);

  // =========================================================================
  // Memoized Callbacks & Window Controls
  // =========================================================================

  const togglePin = useCallback(async () => {
    const prev = alwaysOnTop;
    const next = !prev;
    setAlwaysOnTop(next);
    try {
      await desktopApi.setAlwaysOnTop(next);
      pushToast(
        next ? "Đã ghim cửa sổ trên cùng" : "Đã bỏ ghim cửa sổ",
        undefined,
        "info"
      );
    } catch (e) {
      setAlwaysOnTop(prev);
      pushToast(
        "Không thể thay đổi ghim cửa sổ",
        e instanceof Error ? e.message : String(e),
        "error"
      );
    }
  }, [alwaysOnTop, pushToast]);

  const handleCloseSpotlight = useCallback(() => {
    setSpotlightOpen(false);
  }, []);

  const handleQuickActionSimple = useCallback(
    (
      a: string,
      t: string,
      l: string,
      options?: { canonical?: boolean; choiceIndex?: number }
    ) => handleRunQuickAction(a, t, l, undefined, false, options),
    [handleRunQuickAction]
  );

  const handleComparePlayers = useCallback((selected: SquadPlayer[]) => {
    setCompareInitialPlayers(selected);
    setTab("compare");
  }, []);

  const handleCompareOppositionPlayer = useCallback(
    (p: OppositionPlayer) => {
      const opponentAsSquad = adaptOppositionPlayerToSquad(p);
      const targetLine = classifySquadLine(p.position, p.isGoalkeeper);
      const pool = (
        dashboardSquad.length > 0 ? dashboardSquad : compareSquadPool
      ).filter(
        (c) =>
          c.refKey &&
          c.refKey !== p.refKey &&
          (p.uid <= 0 || c.uid !== p.uid)
      );
      const isAvail = (c: SquadPlayer) =>
        !c.isInjured &&
        !(c.injuryText && c.injuryText.trim()) &&
        (c.suspensions ?? 0) <= 0;
      const byCaDesc = (a: SquadPlayer, b: SquadPlayer) =>
        (b.ca ?? 0) - (a.ca ?? 0);

      const sameLineAvail = pool
        .filter(
          (c) =>
            isAvail(c) &&
            classifySquadLine(c.position, c.isGoalkeeper) === targetLine
        )
        .sort(byCaDesc);
      const sameLineAll = pool
        .filter(
          (c) => classifySquadLine(c.position, c.isGoalkeeper) === targetLine
        )
        .sort(byCaDesc);
      const anyAvail = pool.filter(isAvail).sort(byCaDesc);
      const anyAll = [...pool].sort(byCaDesc);

      const playerA =
        sameLineAvail[0] ?? sameLineAll[0] ?? anyAvail[0] ?? anyAll[0];

      handleComparePlayers(
        playerA ? [playerA, opponentAsSquad] : [opponentAsSquad]
      );
    },
    [compareSquadPool, dashboardSquad, handleComparePlayers]
  );

  const handleCompareSimilarPlayer = useCallback(
    (source: EntityResponse, match: SimilarPlayerMatch) => {
      const sourceAsSquad = adaptEntityToSquad(source, compareSquadPool);
      const matchAsSquad = adaptSimilarMatchToSquad(match);
      handleComparePlayers([sourceAsSquad, matchAsSquad]);
    },
    [compareSquadPool, handleComparePlayers]
  );

  const handleOpenStaffScope = useCallback(() => {
    setStaffInitialMode("list");
    setTab("squad");
    void handleChangeTeamScope({ scope: "staff" });
  }, [handleChangeTeamScope]);

  const handleOpenCoachingOptimizer = useCallback(() => {
    setStaffInitialMode("optimizer");
    setTab("squad");
    void handleChangeTeamScope({ scope: "staff" });
  }, [handleChangeTeamScope]);

  const draftCount = Object.keys(drafts).length;

  const dbMassProgress = useMemo(
    () =>
      massProgress
        ? {
            done: massProgress.current,
            total: massProgress.total,
            currentName: massProgress.label,
          }
        : null,
    [massProgress]
  );

  const handleFetchBargains = useCallback(
    async (params: {
      mode: BargainMode;
      maxAge: number;
      minPa: number;
      maxFee: number;
      contractMonths: number;
      limit: number;
      gender?: "all" | "male" | "female";
    }) => {
      if (!statusRef.current?.ready) return null;
      const v6Res = await bridgeApi.getBargains(params);
      if (v6Res && v6Res.ok) {
        return v6Res;
      }
      // Graceful live Bridge v5.3 fallback: run Smart Scout on live FM27 and score bargains
      try {
        const scoutRes = await bridgeApi.scoutSmart({
          maxAge: params.maxAge > 0 ? params.maxAge : undefined,
          minPa: params.minPa > 0 ? params.minPa : undefined,
          gender: params.gender && params.gender !== "all" ? params.gender : undefined,
          freeAgent: params.mode === "free" ? true : undefined,
          contractExpiringMonths:
            params.mode === "expiring"
              ? Math.max(6, params.contractMonths || 12)
              : undefined,
          role: "player",
          limit: Math.min(120, Math.max(40, params.limit || 60)),
        });
        if (scoutRes.ok && scoutRes.items.length > 0) {
          const { buildFallbackBargainsFromScan } = await import(
            "./utils/bargains"
          );
          return buildFallbackBargainsFromScan(
            scoutRes.items,
            statusRef.current?.gameDate || ""
          );
        }
      } catch {
        // Ignore if Bridge is busy; view still uses existing scanItems
      }
      return null;
    },
    []
  );

  const handleSearchExtendedDb = useCallback(
    async (tableType: number, query: string) => {
      if (!statusRef.current?.ready) {
        return { ok: false, results: [] };
      }
      const res = await bridgeApi.searchDbRecords(tableType, query, 40);
      return {
        ok: res.ok,
        results: res.results.map((r) => ({
          refKey: r.refKey,
          uid: r.uid,
          name: r.name,
          tableType: r.tableType,
          isFemale: r.isFemale,
        })),
      };
    },
    []
  );

  const handleFetchTactics = useCallback(
    async (force = false) =>
      fetchAnalyticsCached("tactics", () => bridgeApi.getTactics(), force),
    [fetchAnalyticsCached]
  );

  const handleFetchDataHub = useCallback(
    async (force = false) =>
      fetchAnalyticsCached("datahub", () => bridgeApi.getDataHub(), force),
    [fetchAnalyticsCached]
  );

  const handleFetchLiveMatch = useCallback(async () => {
    if (!statusRef.current?.ready) return null;
    const res = await bridgeApi.getLiveMatch();
    const matchActive = Boolean(res?.ok && res?.inMatch);
    inMatchRef.current = matchActive;
    setInMatch(matchActive);
    return res;
  }, []);

  const handleFetchFinances = useCallback(
    async (force = false) =>
      fetchAnalyticsCached("finances", () => bridgeApi.getFinances(), force),
    [fetchAnalyticsCached]
  );

  const handleFetchDynamics = useCallback(
    async (force = false) =>
      fetchAnalyticsCached("dynamics", () => bridgeApi.getDynamics(), force),
    [fetchAnalyticsCached]
  );

  const handleFetchFixtures = useCallback(
    async (force = false) =>
      fetchAnalyticsCached("fixtures", () => bridgeApi.getFixtures(undefined, 15), force),
    [fetchAnalyticsCached]
  );

  const handleOpenAnalyticsEntity = useCallback(
    (
      refKey: string,
      name: string,
      kind: "person" | "club" = "person",
      keepTeam = false
    ) => {
      handleOpenRef(refKey, kind, name, undefined, keepTeam);
    },
    [handleOpenRef]
  );

  const handleCompareBargainPlayer = useCallback(
    (refKey: string) => {
      const scanMatch = scanItems.find((item) => item.refKey === refKey);
      const topOwn = [...dashboardSquad].sort((a, b) => (b.ca ?? 0) - (a.ca ?? 0))[0];
      const targetName = scanMatch?.name || "Cầu thủ mục tiêu";
      const targetPlayer: SquadPlayer = {
        refKey,
        uid: scanMatch?.uid ?? 0,
        name: targetName,
        sortName: targetName,
        height: 0,
        squadNumber: 0,
        position: scanMatch?.position || "",
        age: scanMatch?.age ?? 0,
        ca: scanMatch?.ca ?? 0,
        pa: scanMatch?.pa ?? 0,
        nationality: scanMatch?.nationality,
      };
      handleComparePlayers(topOwn ? [topOwn, targetPlayer] : [targetPlayer]);
    },
    [dashboardSquad, handleComparePlayers, scanItems]
  );

  const handleScoutOpponentFromFixtures = useCallback(
    (clubRefKey: string, clubName: string) => {
      setTab("opposition");
      if (clubRefKey) {
        void handleLoadOppositionScout(clubRefKey, clubName);
      }
    },
    [handleLoadOppositionScout]
  );

  const handleLiveMatchHeal = useCallback(
    async (refKey: string, name: string) => {
      const found = dashboardSquad.find((p) => p.refKey === refKey);
      if (found) {
        await handleHudHealPlayer(found);
      } else {
        await runPlayerDirectAction(
          "PlayerRemoveAllInjuries",
          "Đã chữa chấn thương",
          { refKey, uid: 0, name }
        );
      }
    },
    [dashboardSquad, handleHudHealPlayer, runPlayerDirectAction]
  );

  const handleLiveMatchMaxFitness = useCallback(
    async (refKey: string, name: string) => {
      const found = dashboardSquad.find((p) => p.refKey === refKey);
      if (found) {
        await handleHudMaxFitnessPlayer(found);
      } else if (!massEditingRef.current) {
        await runMassEditTargets(
          [
            {
              refKey,
              uid: 0,
              name,
              kind: "person",
              isStaff: false,
            },
          ],
          { type: "peak_fitness" }
        );
      }
    },
    [dashboardSquad, handleHudMaxFitnessPlayer, runMassEditTargets]
  );

  const renderGameAvatar = useCallback(
    (uid: number, name: string, kind: "person" | "club") => (
      <GameAvatar
        uid={uid}
        name={name}
        kind={kind}
        size="sm"
        dark={dark}
        enabled={isReady}
      />
    ),
    [dark, isReady]
  );

  const navPrimary: Array<{
    id: NavTab;
    label: string;
    icon: React.ElementType;
    badge?: string;
    pulse?: boolean;
  }> = [
    { id: "dashboard", label: "Tổng quan", icon: LayoutDashboard },
    {
      id: "squad",
      label: "Đội hình",
      icon: Users,
      badge: dashboardSquad.length ? String(dashboardSquad.length) : undefined,
    },
    {
      id: "editor",
      label: "Trình sửa",
      icon: SlidersHorizontal,
      badge: draftCount > 0 ? String(draftCount) : undefined,
    },
    { id: "club", label: "Câu lạc bộ", icon: Building2 },
    { id: "manager", label: "HLV của bạn", icon: User },
  ];

  const navAnalytics: Array<{
    id: NavTab;
    label: string;
    icon: React.ElementType;
    badge?: string;
    pulse?: boolean;
  }> = [
    { id: "tactics", label: "Chiến thuật & Best XI", icon: ClipboardList },
    { id: "datahub", label: "Data Hub xG", icon: BarChart3 },
    { id: "livematch", label: "Trực tiếp Trận đấu", icon: Radio },
    { id: "bargains", label: "Săn Hàng Hời", icon: Gem },
    { id: "finances", label: "Radar Tài chính", icon: Wallet },
    { id: "dynamics", label: "Phòng thay đồ", icon: HeartHandshake },
    { id: "fixtures", label: "Lịch & Xoay tua", icon: CalendarRange },
  ];

  const navTools: Array<{
    id: NavTab;
    label: string;
    icon: React.ElementType;
    badge?: string;
    pulse?: boolean;
  }> = [
    { id: "database", label: "Database", icon: Database },
    { id: "compare", label: "So sánh", icon: GitCompareArrows },
    { id: "opposition", label: "Soi đối thủ", icon: Crosshair },
    {
      id: "vault",
      label: "Kho gốc",
      icon: ArchiveRestore,
      badge: activeVaultCount > 0 ? String(activeVaultCount) : undefined,
    },
    {
      id: "freeze",
      label: "Đóng băng",
      icon: Snowflake,
      badge: activeFreezeCount > 0 ? String(activeFreezeCount) : undefined,
      pulse: freezeAutoEnabled && activeFreezeCount > 0 && !autoFreezePause.paused,
    },
    { id: "actions", label: "1-Click Cheats", icon: Zap },
  ];

  const allNav = [...navPrimary, ...navAnalytics, ...navTools];

  const renderNavBtn = (item: {
    id: NavTab;
    label: string;
    icon: React.ElementType;
    badge?: string;
    pulse?: boolean;
  }) => {
    const Icon = item.icon;
    const active = tab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleNavigate(item.id)}
        className={`w-full h-8 flex items-center justify-between px-2.5 rounded-lg text-[12.5px] font-medium transition-colors cursor-pointer ${
          active
            ? "surface-elevated ink-primary font-semibold"
            : "ink-secondary hover:bg-[var(--bg-row-hover)] hover:text-[var(--ink-primary)]"
        }`}
      >
        <span className="inline-flex items-center gap-2.5 min-w-0">
          <Icon
            className={`w-[14.5px] h-[14.5px] shrink-0 ${
              active ? "text-accent" : "opacity-75"
            } ${item.pulse ? "animate-pulse text-sky-400" : ""}`}
          />
          <span className="truncate">{item.label}</span>
        </span>
        {item.badge && (
          <span
            className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums leading-none ${
              active ? "bg-accent-soft text-accent" : "surface-well ink-muted"
            }`}
          >
            {item.badge}
          </span>
        )}
      </button>
    );
  };

  const toastStackEl = (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col-reverse gap-2 pointer-events-none">
      {toasts.map((t) => {
        const ToneIcon =
          t.tone === "success"
            ? CheckCircle2
            : t.tone === "error"
            ? AlertCircle
            : t.tone === "warning"
            ? AlertTriangle
            : Info;
        const toneBadge =
          t.tone === "success"
            ? "bg-accent-soft text-accent"
            : t.tone === "error"
            ? dark
              ? "bg-rose-500/20 text-rose-300"
              : "bg-rose-500/15 text-rose-700"
            : t.tone === "warning"
            ? dark
              ? "bg-amber-500/20 text-amber-300"
              : "bg-amber-500/15 text-amber-700"
            : dark
            ? "bg-sky-500/20 text-sky-300"
            : "bg-sky-500/15 text-sky-700";

        return (
          <div
            key={t.id}
            className="pointer-events-auto animate-enter surface-modal rounded-[13px] px-3.5 py-2.5 min-w-[270px] max-w-[380px] flex items-start gap-2.5"
          >
            <div
              className={`w-6 h-6 rounded-[7px] flex items-center justify-center shrink-0 mt-0.5 ${toneBadge}`}
            >
              <ToneIcon className="w-3.5 h-3.5" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-[12.5px] font-semibold ink-primary leading-snug">
                {t.title}
              </div>
              {t.detail && (
                <div className="text-[11.5px] ink-secondary mt-0.5 leading-snug break-words">
                  {t.detail}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="btn-ghost p-1 rounded-[6px] shrink-0 cursor-pointer"
              aria-label="Đóng thông báo"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );

  if (hudMode) {
    return (
      <div data-accent={accent} className="h-screen w-screen overflow-hidden">
        <Suspense fallback={<HudLoadingFallback />}>
          <MatchdayHud
            status={status}
            squad={dashboardSquad}
            connected={isReady}
            dark={dark}
            onExitHud={() => handleToggleHudMode(false)}
            onRefresh={handleHudRefresh}
            onRunQuickAction={handleQuickActionSimple}
            onRunEvent={(ev, label, target) => handleRunEvent(ev, label, target)}
            onHealPlayer={handleHudHealPlayer}
            onMaxFitnessPlayer={handleHudMaxFitnessPlayer}
            onOpenPlayerFull={handleHudOpenPlayerFull}
            onFetchLiveMatch={handleFetchLiveMatch}
            renderAvatar={renderGameAvatar}
          />
        </Suspense>
        {toastStackEl}
      </div>
    );
  }

  return (
    <div
      data-accent={accent}
      className="h-screen w-screen overflow-hidden flex surface-canvas select-none"
    >
      {/* Tonal Navigation Sidebar */}
      <aside className="w-[208px] shrink-0 flex flex-col surface-sidebar">
        {/* Sidebar Brand Header (NO fake traffic lights; macOS gets native 74px gutter) */}
        <div
          data-tauri-drag-region
          className={`h-10 flex items-center justify-between shrink-0 ${
            isMac ? "pl-[74px] pr-3" : "px-3"
          }`}
        >
          <div className="flex items-center gap-2 pointer-events-none">
            <span className="w-2.5 h-2.5 rounded-[4px] bg-accent shrink-0" />
            <span className="text-[13px] font-bold tracking-tight ink-primary">
              FM27 <span className="text-accent">Studio</span>
            </span>
          </div>
          <span
            title={
              status?.version
                ? `FM27 Studio v${APP_VERSION} · Bridge v${status.version}`
                : `FM27 Studio v${APP_VERSION}`
            }
            className="px-1.5 py-0.5 rounded-md surface-well text-[10px] font-mono-code font-semibold ink-secondary tabular-nums select-none"
          >
            v{APP_VERSION}
          </span>
        </div>

        {/* Spotlight Trigger */}
        <div className="px-2.5 pb-2">
          <button
            type="button"
            onClick={() => setSpotlightOpen(true)}
            className="surface-well w-full h-8 flex items-center justify-between px-2.5 rounded-lg text-[12px] ink-secondary hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Search className="w-3.5 h-3.5 opacity-75 shrink-0" />
              <span className="truncate">Tìm nhanh...</span>
            </span>
            <kbd className="text-[10px] font-mono-code ink-muted shrink-0">
              {isMac ? "⌘K" : "Ctrl+K"}
            </kbd>
          </button>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 px-2.5 overflow-y-auto no-scrollbar">
          <div className="space-y-0.5">
            <div className="px-2.5 mt-1 mb-1 text-[10px] font-semibold tracking-wider uppercase ink-muted">
              Quản lý Save
            </div>
            {navPrimary.map(renderNavBtn)}
          </div>

          <div className="space-y-0.5">
            <div className="px-2.5 mt-3 mb-1 text-[10px] font-semibold tracking-wider uppercase ink-muted">
              Phân tích & Chiến thuật
            </div>
            {navAnalytics.map(renderNavBtn)}
          </div>

          <div className="space-y-0.5">
            <div className="px-2.5 mt-3 mb-1 text-[10px] font-semibold tracking-wider uppercase ink-muted">
              Công cụ nâng cao
            </div>
            {navTools.map(renderNavBtn)}
          </div>
        </nav>

        {/* Live Bridge Connection Footer (Compact Tonal Card) */}
        <div className="p-2.5 pt-1.5">
          <div className="surface-elevated rounded-xl px-2.5 py-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {isReady && status?.club?.name ? (
                <div className="relative shrink-0">
                  <ClubCrest
                    uid={status.club.uid}
                    name={status.club.name}
                    size="sm"
                    dark={dark}
                    enabled={isReady}
                  />
                  <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400" />
                </div>
              ) : (
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    isReady
                      ? "bg-emerald-400"
                      : isConnected
                      ? "bg-amber-400"
                      : "bg-rose-500"
                  }`}
                />
              )}
              <button
                type="button"
                onClick={() => setDiagnosticsOpen(true)}
                className="min-w-0 text-left flex-1 rounded-lg px-1 py-0.5 -mx-1 hover:bg-[var(--bg-elevated)] transition cursor-pointer"
                title={
                  readOnlyMode
                    ? "Chế độ Chỉ Đọc đang bật — mọi thao tác ghi đã bị khóa an toàn. Bấm mở Chẩn đoán"
                    : status?.ramTurbo?.circuitOpen
                    ? `RAM Circuit Breaker đang mở (${status.ramTurbo.circuitReason || "An toàn Native"}) — Bấm mở Chẩn đoán`
                    : (status?.ramTurbo?.quarantineCount ?? 0) > 0
                    ? `${status?.ramTurbo?.quarantineCount} trường đang cách ly an toàn — Bấm mở Chẩn đoán`
                    : ramWritesDisabled
                    ? "RAM Write Kill-Switch đang bật (ghi qua Native Bridge) — Bấm mở Chẩn đoán"
                    : "Bấm để mở Trung tâm Chẩn đoán, Công tắc An toàn, Telemetry & Log Bridge"
                }
              >
                <div className="text-[11.5px] font-semibold ink-primary truncate leading-tight flex items-center gap-1">
                  <span className="truncate">
                    {isReady
                      ? status?.club?.name || "FM27 Live"
                      : isConnected
                      ? "Chờ Load Save"
                      : "Chưa kết nối"}
                  </span>
                  {(readOnlyMode ||
                    ramWritesDisabled ||
                    status?.ramTurbo?.circuitOpen ||
                    (status?.ramTurbo?.quarantineCount ?? 0) > 0) && (
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                  )}
                </div>
                <div className="text-[10px] ink-muted truncate font-mono-code leading-tight mt-0.5">
                  {isReady
                    ? `Live C++ · v${status?.version || "1.0"}${
                        readOnlyMode
                          ? " · Chỉ đọc"
                          : ramWritesDisabled
                          ? " · Native Ghi"
                          : status?.ramTurbo?.circuitOpen
                          ? " · Safe"
                          : status?.ramTurbo?.ready
                          ? " · Turbo"
                          : ""
                      }`
                    : "127.0.0.1:27027"}
                </div>
              </button>
            </div>
            <button
              type="button"
              onClick={async () => {
                if (!statusRef.current?.ready) {
                  await syncConnectionState(true);
                } else {
                  const prevGuid = lastSaveGuidRef.current;
                  const s = await syncConnectionState(false);
                  if (s?.ready && (!s.saveGuid || s.saveGuid === prevGuid)) {
                    void refreshActiveSquadOrStaff();
                    void refreshClubAudit(true);
                  }
                }
              }}
              className="btn-ghost p-1 rounded-lg cursor-pointer shrink-0"
              title="Làm mới kết nối FM27 Bridge"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  loadingSquad || staffLoading ? "animate-spin" : ""
                }`}
              />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Stage */}
      <div className="flex-1 flex flex-col min-w-0 surface-canvas">
        {/* Unified Slim 40px Titlebar (Tonal + Native Windows Controls on Win/Linux) */}
        <header
          data-tauri-drag-region
          className="h-10 pl-4 pr-0 flex items-center justify-between gap-2 shrink-0"
        >
          {/* Left Breadcrumb (pointer-events-none so dragging works seamlessly everywhere) */}
          <div
            data-tauri-drag-region
            className="flex items-center gap-1.5 min-w-0 shrink pointer-events-none"
          >
            <span className="text-[12.5px] font-semibold ink-primary pointer-events-none truncate">
              {allNav.find((n) => n.id === tab)?.label}
            </span>
            {entity &&
              (tab === "editor" || tab === "club" || tab === "manager") && (
                <>
                  <ChevronRight className="w-3.5 h-3.5 ink-muted shrink-0 pointer-events-none" />
                  <span className="text-[12.5px] font-medium ink-secondary truncate max-w-[180px] xl:max-w-[240px] pointer-events-none">
                    {entity.name}
                  </span>
                </>
              )}
          </div>

          {/* Center Inline Quick Search (Instant Squad Switch + Live FM27 Global Search) */}
          <div
            data-tauri-drag-region
            className="flex-1 flex items-center justify-center min-w-0 px-2"
          >
            <TitlebarQuickSearch
              connected={isReady}
              saveGuid={currentSaveGuid || undefined}
              squad={compareSquadPool}
              currentRefKey={entity?.refKey}
              currentUid={entity?.uid}
              dark={dark}
              onGlobalSearch={handleGlobalSearch}
              onOpenPlayer={handleOpenPlayer}
              onOpenEntity={handleOpenRef}
            />
          </div>

          {/* Right Toolbar + Native Window Controls */}
          <div className="flex items-center h-full shrink-0">
            <div
              className={`flex items-center gap-1 ${
                isMac ? "pr-4" : "pr-2.5"
              }`}
            >
              {/* Fortress Safety Read-Only Lock Pill (visible when active) */}
              {readOnlyMode && (
                <button
                  type="button"
                  onClick={() => setDiagnosticsOpen(true)}
                  className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold bg-amber-500/15 text-amber-400 hover:bg-amber-500/20 transition cursor-pointer whitespace-nowrap"
                  title="Chế độ Chỉ Đọc đang bật — mọi lệnh ghi đều bị khóa an toàn. Bấm để mở Công tắc An toàn."
                >
                  <Lock className="w-3 h-3" />
                  <span>Chỉ đọc</span>
                </button>
              )}

              {/* Global 1-Click Sync Viewed Screen */}
              <button
                type="button"
                onClick={handleLoadViewed}
                className="btn-tonal inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] cursor-pointer whitespace-nowrap"
                title={`Đọc đối tượng bạn đang xem trong FM27 (${
                  isMac ? "⌘⇧V" : "Ctrl+Shift+V"
                })`}
              >
                <Eye className="w-3.5 h-3.5 text-accent" />
                <span>Đọc màn hình FM27</span>
              </button>

              {/* Instant vs Batch Mode Toggle */}
              <button
                type="button"
                onClick={handleToggleInstantMode}
                className={`inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition cursor-pointer whitespace-nowrap ${
                  instantMode
                    ? "bg-accent-soft text-accent"
                    : "btn-ghost ink-secondary"
                }`}
                title="Chuyển giữa Ghi tức thì và Ghi hàng loạt"
              >
                <Radio
                  className={`w-3 h-3 ${instantMode ? "animate-pulse" : ""}`}
                />
                <span>{instantMode ? "Ghi tức thì" : "Ghi hàng loạt"}</span>
              </button>

              {/* Matchday HUD Toggle */}
              <button
                type="button"
                data-tauri-drag-region="false"
                onClick={() => handleToggleHudMode()}
                className={`w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer ${
                  hudMode ? "bg-accent-soft text-accent" : "btn-ghost"
                }`}
                title={`Matchday HUD (${isMac ? "⌘⇧H" : "Ctrl+Shift+H"})`}
                aria-label="Matchday HUD"
              >
                <PictureInPicture2 className="w-3.5 h-3.5" />
              </button>

              {/* Diagnostics & Bridge Telemetry Drawer */}
              <button
                type="button"
                onClick={() => setDiagnosticsOpen(true)}
                className={`relative w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer ${
                  diagnosticsOpen
                    ? "bg-accent-soft text-accent"
                    : "btn-ghost"
                }`}
                title="Chẩn đoán RAM Turbo, Telemetry & Nhật ký Bridge"
                aria-label="Chẩn đoán RAM Turbo & Bridge"
              >
                <Activity className="w-3.5 h-3.5" />
                {(readOnlyMode ||
                  ramWritesDisabled ||
                  status?.ramTurbo?.circuitOpen ||
                  (status?.ramTurbo?.quarantineCount ?? 0) > 0) && (
                  <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-400" />
                )}
              </button>

              {/* Asset / Facepack Settings */}
              <button
                type="button"
                onClick={() => setAssetSettingsOpen(true)}
                className={`w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer ${
                  assetSettingsOpen
                    ? "bg-accent-soft text-accent"
                    : "btn-ghost"
                }`}
                title="Kho ảnh FM27 & Facepack"
                aria-label="Kho ảnh FM27 & Facepack"
              >
                <ImageIcon className="w-3.5 h-3.5" />
              </button>

              {/* Pin Window */}
              <button
                type="button"
                onClick={togglePin}
                className={`w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer ${
                  alwaysOnTop
                    ? "bg-accent-soft text-accent"
                    : "btn-ghost"
                }`}
                title={
                  alwaysOnTop
                    ? "Đang ghim nổi trên FM27 (Bấm để bỏ)"
                    : "Ghim cửa sổ nổi trên FM27"
                }
              >
                <Pin className="w-3.5 h-3.5" />
              </button>

              {/* Theme & Accent Popover */}
              <div ref={themeMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setThemeMenuOpen((o) => !o)}
                  className={`w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer ${
                    themeMenuOpen
                      ? "bg-accent-soft text-accent"
                      : "btn-ghost"
                  }`}
                  title="Giao diện & Màu nhấn"
                >
                  <Palette className="w-3.5 h-3.5" />
                </button>

                {themeMenuOpen && (
                  <div
                    role="menu"
                    className="animate-enter surface-modal absolute right-0 top-8 z-50 w-[232px] rounded-2xl p-3 space-y-3"
                  >
                    {/* Appearance Switch */}
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wider ink-muted">
                        Chế độ hiển thị
                      </div>
                      <div className="surface-well grid grid-cols-2 p-1 rounded-xl gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setDark(true);
                            setThemeMenuOpen(false);
                          }}
                          className={`h-7 rounded-lg text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                            dark
                              ? "surface-card ink-primary"
                              : "ink-secondary hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <Moon className="w-3.5 h-3.5" />
                          <span>Tối</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDark(false);
                            setThemeMenuOpen(false);
                          }}
                          className={`h-7 rounded-lg text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                            !dark
                              ? "surface-card ink-primary"
                              : "ink-secondary hover:text-[var(--ink-primary)]"
                          }`}
                        >
                          <Sun className="w-3.5 h-3.5" />
                          <span>Sáng</span>
                        </button>
                      </div>
                    </div>

                    {/* Accent Swatches */}
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-wider ink-muted">
                        Màu nhấn Studio
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {ACCENT_THEMES.map((t) => {
                          const selected = accent === t.id;
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setAccent(t.id)}
                              className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left transition cursor-pointer ${
                                selected
                                  ? "surface-elevated ink-primary font-semibold"
                                  : "btn-ghost ink-secondary"
                              }`}
                            >
                              <span
                                className="w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0"
                                style={{ backgroundColor: t.swatch }}
                              >
                                {selected && (
                                  <Check className="w-2.5 h-2.5 text-black stroke-[3]" />
                                )}
                              </span>
                              <span className="text-[11.5px] truncate">
                                {t.label.split(" ")[1] || t.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Soft Rounded Pill Window Controls (Windows / Linux) */}
            {!isMac && (
              <div className="flex items-center gap-1 pl-1.5 pr-2 h-10 shrink-0">
                <button
                  type="button"
                  data-tauri-drag-region="false"
                  onClick={() => desktopApi.minimize().catch(() => {})}
                  className="w-7 h-7 rounded-lg flex items-center justify-center ink-secondary hover:bg-[var(--bg-elevated)] hover:text-[var(--ink-primary)] active:scale-95 transition cursor-pointer"
                  title="Thu nhỏ"
                  aria-label="Thu nhỏ"
                >
                  <Minus className="w-3.5 h-3.5 stroke-[1.75]" />
                </button>
                <button
                  type="button"
                  data-tauri-drag-region="false"
                  onClick={() => desktopApi.toggleMaximize().catch(() => {})}
                  className="w-7 h-7 rounded-lg flex items-center justify-center ink-secondary hover:bg-[var(--bg-elevated)] hover:text-[var(--ink-primary)] active:scale-95 transition cursor-pointer"
                  title={isMaximized ? "Khôi phục kích thước" : "Phóng to"}
                  aria-label={isMaximized ? "Khôi phục kích thước" : "Phóng to"}
                >
                  {isMaximized ? (
                    <Copy className="w-3 h-3 stroke-[1.75]" />
                  ) : (
                    <Square className="w-3 h-3 stroke-[1.75]" />
                  )}
                </button>
                <button
                  type="button"
                  data-tauri-drag-region="false"
                  onClick={() => desktopApi.close().catch(() => {})}
                  className="w-7 h-7 rounded-lg flex items-center justify-center ink-secondary hover:bg-rose-500/85 hover:text-white active:scale-95 transition cursor-pointer"
                  title="Đóng"
                  aria-label="Đóng"
                >
                  <X className="w-3.5 h-3.5 stroke-[1.75]" />
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 overflow-y-auto px-4 py-3.5 md:px-5 md:py-3.5 select-text">
          <ViewErrorBoundary
            tabName={allNav.find((n) => n.id === tab)?.label || tab}
            resetKey={tab}
          >
          <div key={tab} className="animate-enter max-w-[1280px] mx-auto">
            {(tab === "editor" ||
              tab === "club" ||
              tab === "manager" ||
              tab === "database" ||
              tab === "squad") &&
              (entityTabs.tabs.length > 0 || selectedBasket.count > 0) && (
                <EntityTabBar
                  tabs={entityTabs.tabs}
                  activeRefKey={
                    tab === "editor" || tab === "club" || tab === "manager"
                      ? entity?.refKey ?? entityTabs.activeRefKey
                      : null
                  }
                  showResultsTab
                  resultsLabel="Database"
                  resultsActive={tab === "database"}
                  onSelectResults={() => setTab("database")}
                  dirtyRefKeys={dirtyEntityTabRefKeys}
                  selectedCount={selectedBasket.count}
                  onOpenSelectedBasket={() => {
                    setBulkStudioOverrideTargets(null);
                    setBulkStudioOpen(true);
                  }}
                  onSelectTab={(refKey) => {
                    const targetTab = entityTabs.tabs.find((t) => t.refKey === refKey);
                    entityTabs.selectTab(refKey);
                    if (targetTab) {
                      void handleOpenRef(
                        targetTab.refKey,
                        targetTab.kind,
                        targetTab.name,
                        targetTab.uid
                      );
                    }
                  }}
                  onCloseTab={(refKey) => {
                    const nextKey = entityTabs.closeTab(refKey);
                    if (entity?.refKey === refKey) {
                      if (nextKey) {
                        const nextTab = entityTabs.tabs.find((t) => t.refKey === nextKey);
                        if (nextTab) {
                          void handleOpenRef(
                            nextTab.refKey,
                            nextTab.kind,
                            nextTab.name,
                            nextTab.uid
                          );
                        }
                      } else if (tab === "editor") {
                        setTab("database");
                      }
                    }
                  }}
                  onCloseOthers={(keepRefKey) => {
                    entityTabs.closeOthers(keepRefKey);
                  }}
                  onCloseAll={() => {
                    entityTabs.closeAll();
                    if (tab === "editor") setTab("database");
                  }}
                  dark={dark}
                  className="mb-2.5"
                />
              )}

            {tab === "dashboard" && (
              <DashboardView
                status={status}
                squad={dashboardSquad}
                activeVaultCount={activeVaultCount}
                activeFreezeCount={activeFreezeCount}
                staffCount={staff.length}
                teamsCount={teams.length}
                gameDate={status?.gameDate}
                clubAudit={clubAudit}
                clubAuditLoading={clubAuditLoading}
                onRefreshClubAudit={() => refreshClubAudit(true)}
                onAuditQuickFix={handleAuditQuickFix}
                onAuditQuickFixAll={handleAuditQuickFixAll}
                onOpenCoachingOptimizer={handleOpenCoachingOptimizer}
                onNavigate={handleNavigate}
                onOpenStaffScope={handleOpenStaffScope}
                onOpenPlayer={handleOpenPlayer}
                onLoadViewed={handleLoadViewed}
                onRunQuickAction={handleQuickActionSimple}
                dark={dark}
              />
            )}

            {tab !== "dashboard" && (
              <Suspense
                fallback={
                  <ViewLoadingFallback
                    label={allNav.find((n) => n.id === tab)?.label}
                  />
                }
              >
                {tab === "squad" && (
              <SquadView
                squad={squad}
                loading={loadingSquad}
                connected={isReady}
                saveGuid={sessionSaveGuid || undefined}
                currencySymbol={currencySymbol}
                presets={presets}
                search={squadSearch}
                onSearchChange={setSquadSearch}
                tier={squadTier}
                onTierChange={setSquadTier}
                massProgress={massProgress}
                teams={teams}
                activeTeamScope={activeTeamScope}
                onChangeTeamScope={handleChangeTeamScope}
                loanedOutCount={loanedOutCount}
                youthCandidatesCount={youthCandidatesCount}
                staff={staff}
                staffLoading={staffLoading}
                onOpenStaff={handleOpenStaff}
                onOptimizeCoach={handleOptimizeCoach}
                onOptimizeAllWeakCoaches={handleOptimizeAllWeakCoaches}
                initialStaffMode={staffInitialMode}
                onStaffViewModeChange={setStaffInitialMode}
                onRefresh={() => {
                  void (async () => {
                    if (!statusRef.current?.ready) {
                      await syncConnectionState(true);
                    } else {
                      await refreshActiveSquadOrStaff();
                    }
                  })();
                }}
                onOpenPlayer={handleOpenPlayer}
                onRunQuickAction={handleQuickActionSimple}
                onComparePlayers={handleComparePlayers}
                onMassEdit={handleMassEditSquad}
                onMassEditStaff={handleMassEditStaff}
                onAddPlayersToBasket={(players) => {
                  selectedBasket.addMany(
                    players.map((p) => ({
                      refKey: p.refKey,
                      uid: p.uid,
                      name: p.name,
                      position: p.position,
                      club: status?.club?.name,
                      age: p.age,
                      ca: p.ca,
                      pa: p.pa,
                      isFemale: p.isFemale,
                      isGoalkeeper: p.isGoalkeeper,
                    }))
                  );
                  pushToast(
                    "Đã thêm vào Giỏ đã chọn",
                    `Đã gom ${players.length} cầu thủ từ đội hình vào Giỏ`,
                    "success"
                  );
                }}
                onOpenBulkEditPlayers={(players) => {
                  setBulkStudioOverrideTargets(
                    players.map((p) => ({
                      refKey: p.refKey,
                      uid: p.uid,
                      name: p.name,
                      position: p.position,
                      ca: p.ca,
                      pa: p.pa,
                      isFemale: p.isFemale,
                    }))
                  );
                  setBulkStudioOpen(true);
                }}
                onOpenTemplateEditor={() => {
                  setTemplateInitial(null);
                  setTemplateModalOpen(true);
                }}
                dark={dark}
              />
            )}

            {(tab === "editor" || tab === "club" || tab === "manager") && (
              <EntityEditor
                entity={entity}
                connected={isReady}
                gameDate={status?.gameDate}
                loading={loadingEntity}
                syncingDetails={syncingEntityDetails}
                applying={applying}
                instantMode={instantMode}
                drafts={drafts}
                initialSubTab={editorInitialSubTab}
                presets={presets}
                entityVaultMap={entityVaultMap}
                entityFreezeMap={entityFreezeMap}
                currencySymbol={currencySymbol}
                onChangeField={handleChangeField}
                onBatchChangeFields={handleBatchChangeFields}
                onDiscardSingleDraft={handleDiscardSingleDraft}
                onApplyBatch={handleApplyBatch}
                onDiscardDrafts={handleDiscardDrafts}
                onReload={() =>
                  loadEntityIntoEditor(entityParams, tab, editorInitialSubTab, {
                    forceReload: true,
                  })
                }
                onRunEntityAction={(
                  action: string,
                  label: string,
                  options?: { canonical?: boolean; choiceIndex?: number }
                ) =>
                  handleRunQuickAction(
                    action,
                    "ref",
                    label,
                    entity?.refKey,
                    false,
                    options
                  )
                }
                isManager={
                  tab === "manager" ||
                  Boolean(
                    entity &&
                      entity.kind === "person" &&
                      status?.manager?.uid &&
                      entity.uid === status.manager.uid
                  )
                }
                managerUid={status?.manager?.uid}
                onRunAction={(
                  action,
                  label,
                  target,
                  refKey,
                  payload,
                  options
                ) =>
                  handleRunQuickAction(
                    action,
                    target,
                    label,
                    refKey,
                    true,
                    options,
                    payload
                  )
                }
                onRunEvent={(
                  event: string,
                  label: string,
                  target: string,
                  refKey?: string,
                  payload?: string,
                  payloadType?: "string" | "int" | "bool"
                ) =>
                  handleRunEvent(
                    event,
                    label,
                    target,
                    refKey,
                    payload,
                    payloadType,
                    true
                  )
                }
                onLoadFieldMeta={handleLoadFieldMeta}
                onToggleOptionalField={handleToggleOptionalField}
                onGlobalSearch={handleGlobalSearch}
                onMovePerson={handleMovePerson}
                onLoadTable={handleLoadTable}
                onMutateTableRow={handleMutateTableRow}
                onSetTableCellField={handleSetTableCellField}
                onSearchDbRecords={handleSearchDbRecords}
                onSetDbRecordField={handleSetDbRecordField}
                onSwapPlayers={handleSwapPlayers}
                onLoadPersonStats={handleLoadPersonStats}
                onLoadYouthIntake={handleLoadYouthIntake}
                onOpenRelatedEntity={(
                  refKey: string,
                  kind: EntityKind,
                  name?: string,
                  uid?: number
                ) => {
                  void handleOpenRef(refKey, kind, name, uid);
                }}
                onUpdateFreezeTarget={handleUpdateFreezeTarget}
                onSavePreset={handleSavePreset}
                onApplyPreset={handleApplyPreset}
                onRestoreField={(record) => handleRestoreVaultRecords([record])}
                onRestoreEntityAll={() =>
                  handleRestoreVaultRecords(Object.values(entityVaultMap))
                }
                onToggleFreezeField={handleToggleFreezeField}
                onOpenVault={() => setTab("vault")}
                devSnapshots={currentEntityDevSnapshots}
                onCaptureDevSnapshot={handleCaptureDevSnapshot}
                onDeleteDevSnapshot={handleDeleteDevSnapshot}
                onExportDevSnapshots={handleExportDevSnapshots}
                onFindSimilarPlayers={handleFindSimilarPlayers}
                onCompareSimilarPlayer={handleCompareSimilarPlayer}
                myClubRefKey={status?.club?.uid ? "club" : undefined}
                myClubName={status?.club?.name}
                readOnlyMode={readOnlyMode}
                onToast={pushToast}
                onOpenTemplateFromEntity={(ent) => {
                  setTemplateInitial(extractTemplateFromEntity(ent));
                  setTemplateModalOpen(true);
                }}
                selectedBasketRefKeys={selectedBasket.refKeySet}
                onToggleBasketPlayer={(p) => {
                  selectedBasket.togglePlayer({
                    refKey: p.refKey,
                    uid: p.uid,
                    name: p.name,
                    position: p.position,
                    club: p.clubName,
                    age: p.age,
                    ca: p.ca,
                    pa: p.pa,
                    isFemale: p.isFemale,
                  });
                }}
                onSelectAllBasketPlayers={(players, selected) => {
                  if (selected) {
                    selectedBasket.addMany(
                      players.map((p) => ({
                        refKey: p.refKey,
                        uid: p.uid,
                        name: p.name,
                        position: p.position,
                        club: p.clubName,
                        age: p.age,
                        ca: p.ca,
                        pa: p.pa,
                        isFemale: p.isFemale,
                      }))
                    );
                  } else {
                    for (const p of players) {
                      selectedBasket.removePlayer(p.refKey);
                    }
                  }
                }}
                dark={dark}
              />
            )}

            {tab === "database" && (
              <DatabaseView
                bridgeVersion={status?.connected ? status.version || "1.0" : ""}
                connected={isReady}
                saveGuid={sessionSaveGuid || undefined}
                currencySymbol={currencySymbol}
                presets={presets}
                scanKind={scanKind}
                onScanKindChange={setScanKind}
                startIdx={scanStartIdx}
                onStartIdxChange={setScanStartIdx}
                query={scanQuery}
                onQueryChange={setScanQuery}
                items={scanItems}
                onItemsChange={setScanItems}
                lastSearchedQuery={dbLastSearchedQuery}
                onLastSearchedQueryChange={setDbLastSearchedQuery}
                lastScannedEnd={dbLastScannedEnd}
                onLastScannedEndChange={setDbLastScannedEnd}
                onGlobalSearch={handleGlobalSearch}
                onLoadShortlists={handleLoadShortlists}
                onMassEditTargets={handleMassEditTargets}
                massBusy={massBusy}
                massProgress={dbMassProgress}
                onOpenRef={handleOpenRef}
                onLoadViewed={handleLoadViewed}
                onToast={pushToast}
                selectedBasketCount={selectedBasket.count}
                onOpenBasketModal={() => {
                  setBulkStudioOverrideTargets(null);
                  setBulkStudioOpen(true);
                }}
                onOpenTemplateEditor={() => {
                  setTemplateInitial(null);
                  setTemplateModalOpen(true);
                }}
                onAddTargetsToBasket={(targets) => {
                  selectedBasket.addMany(
                    targets.map((t) => ({
                      refKey: t.refKey,
                      uid: t.uid,
                      name: t.name,
                      position: t.position,
                      club: t.clubName,
                      age: t.age,
                      ca: t.ca,
                      pa: t.pa,
                      isFemale: t.isFemale,
                    }))
                  );
                }}
                onOpenBulkEditTargets={(targets) => {
                  setBulkStudioOverrideTargets(
                    targets.map((t) => ({
                      refKey: t.refKey,
                      uid: t.uid,
                      name: t.name,
                      position: t.position,
                      ca: t.ca,
                      pa: t.pa,
                      isFemale: t.isFemale,
                    }))
                  );
                  setBulkStudioOpen(true);
                }}
                dark={dark}
              />
            )}

            {tab === "compare" && (
              <CompareView
                squad={compareSquadPool}
                connected={isReady}
                saveGuid={sessionSaveGuid || undefined}
                initialPlayers={compareInitialPlayers}
                onLoadEntity={handleLoadCompareEntity}
                onGlobalSearch={handleSearchComparePlayers}
                scoutedPlayers={scanItems}
                cacheVersion={compareCacheVersion}
                onOpenPlayer={handleOpenPlayer}
                onCloneAttributes={handleCloneAttributes}
                onToast={pushToast}
                dark={dark}
              />
            )}

            {tab === "tactics" && (
              <TacticalFitView
                dark={dark}
                connected={isReady}
                clubName={status?.club?.name}
                squad={dashboardSquad}
                bridgeVersion={status?.version}
                onFetchTactics={handleFetchTactics}
                onOpenEntity={(rk, nm) => handleOpenAnalyticsEntity(rk, nm, "person")}
                renderAvatar={renderGameAvatar}
              />
            )}

            {tab === "datahub" && (
              <DataHubView
                dark={dark}
                connected={isReady}
                clubName={status?.club?.name}
                gameDate={status?.gameDate}
                squad={dashboardSquad}
                bridgeVersion={status?.version}
                onFetchDataHub={handleFetchDataHub}
                onOpenEntity={handleOpenAnalyticsEntity}
                renderAvatar={renderGameAvatar}
              />
            )}

            {tab === "livematch" && (
              <LiveMatchPanel
                dark={dark}
                connected={isReady}
                clubName={status?.club?.name}
                gameDate={status?.gameDate}
                squad={dashboardSquad}
                bridgeVersion={status?.version}
                onFetchLiveMatch={handleFetchLiveMatch}
                onHealPlayer={handleLiveMatchHeal}
                onMaxFitnessPlayer={handleLiveMatchMaxFitness}
                onOpenPlayer={(rk, nm) => handleOpenAnalyticsEntity(rk, nm, "person")}
                renderAvatar={renderGameAvatar}
              />
            )}

            {tab === "bargains" && (
              <BargainHunterView
                dark={dark}
                connected={isReady}
                gameDate={status?.gameDate}
                scanItems={scanItems}
                bridgeVersion={status?.version}
                onFetchBargains={handleFetchBargains}
                onSearchExtendedDb={handleSearchExtendedDb}
                onOpenEntity={handleOpenAnalyticsEntity}
                onComparePlayers={handleCompareBargainPlayer}
                renderAvatar={renderGameAvatar}
              />
            )}

            {tab === "finances" && (
              <FinanceRadarView
                dark={dark}
                connected={isReady}
                club={status?.club ?? null}
                gameDate={status?.gameDate}
                squad={dashboardSquad}
                bridgeVersion={status?.version}
                onFetchFinances={handleFetchFinances}
                onOpenEntity={handleOpenAnalyticsEntity}
                onOpenClubEditor={() => handleNavigate("club")}
                renderAvatar={renderGameAvatar}
              />
            )}

            {tab === "dynamics" && (
              <DynamicsView
                dark={dark}
                connected={isReady}
                clubName={status?.club?.name}
                gameDate={status?.gameDate}
                squad={dashboardSquad}
                auditPlayers={clubAudit?.players}
                bridgeVersion={status?.version}
                onFetchDynamics={handleFetchDynamics}
                onOpenEntity={(rk, nm) => handleOpenAnalyticsEntity(rk, nm, "person")}
                onRunQuickAction={handleQuickActionSimple}
                renderAvatar={renderGameAvatar}
              />
            )}

            {tab === "fixtures" && (
              <FixturePlannerView
                dark={dark}
                connected={isReady}
                clubName={status?.club?.name}
                gameDate={status?.gameDate}
                squad={dashboardSquad}
                auditPlayers={clubAudit?.players}
                bridgeVersion={status?.version}
                onFetchFixtures={handleFetchFixtures}
                onOpenEntity={handleOpenAnalyticsEntity}
                onScoutOpponent={handleScoutOpponentFromFixtures}
                renderAvatar={renderGameAvatar}
              />
            )}

            {tab === "opposition" && (
              <OppositionScoutView
                connected={isReady}
                dark={dark}
                data={oppositionData}
                loading={oppositionLoading}
                error={oppositionError}
                recentClubs={recentOpponents}
                onSearchClubs={handleSearchOppositionClubs}
                onSelectClub={handleLoadOppositionScout}
                onOpenPlayer={handleOpenOppositionPlayer}
                onOpenClub={handleOpenOppositionClub}
                onComparePlayer={handleCompareOppositionPlayer}
              />
            )}

            {tab === "vault" && (
              <VaultView
                records={vault}
                actionLog={actionLog}
                connected={isReady}
                saveGuid={currentSaveGuid || undefined}
                saveLabel={careerSaveLabel}
                restoringIds={restoringIds}
                restoreProgress={restoreProgress}
                onRestoreRecords={handleRestoreVaultRecords}
                onOpenEntity={handleOpenRef}
                onClearRestored={handleClearRestoredVault}
                onClearActionLog={handleClearActionLog}
                onToast={pushToast}
                dark={dark}
              />
            )}

            {tab === "freeze" && (
              <FreezeView
                rules={freezes}
                connected={isReady}
                saveGuid={currentSaveGuid || undefined}
                saveLabel={careerSaveLabel}
                autoEnabled={freezeAutoEnabled}
                autoPauseReason={
                  autoFreezePause.paused ? autoFreezePause.reason : null
                }
                intervalSec={freezeIntervalSec}
                enforcing={enforcingFreezes}
                enforceProgress={enforceProgress}
                onToggleAuto={setFreezeAutoEnabled}
                onChangeInterval={setFreezeIntervalSec}
                onToggleRule={handleToggleFreezeRule}
                onToggleAllowIncrease={handleToggleFreezeAllowIncrease}
                onDeleteRule={handleDeleteFreezeRule}
                onEnforceNow={() => handleEnforceFreezes(false)}
                onApplySmartPreset={handleApplySmartFreezePreset}
                squadCount={dashboardSquad.length}
                veteranCount={
                  dashboardSquad.filter((p) => (p.age ?? 0) >= 30).length
                }
                clubName={status?.club?.name}
                onOpenEntity={handleOpenRef}
                dark={dark}
              />
            )}

            {tab === "actions" && (
              <QuickActionsView
                connected={isReady}
                readOnlyMode={readOnlyMode}
                onRunQuickAction={(a, t, l) =>
                  handleRunQuickAction(a, t, l, undefined, true)
                }
                onRunAction={(
                  action,
                  label,
                  target,
                  refKey,
                  payload,
                  options
                ) =>
                  handleRunQuickAction(
                    action,
                    target,
                    label,
                    refKey,
                    true,
                    options,
                    payload
                  )
                }
                onRunEvent={(
                  ev,
                  label,
                  target,
                  refKey,
                  payload,
                  payloadType?: "string" | "int" | "bool"
                ) =>
                  handleRunEvent(
                    ev,
                    label,
                    target,
                    refKey,
                    payload,
                    payloadType,
                    true
                  )
                }
                presets={presets}
                onDeletePreset={handleDeletePreset}
                onImportPresets={handleImportPresets}
                onToast={handleQuickActionsToast}
                status={status}
                squad={dashboardSquad}
                clubAudit={clubAudit}
                currencySymbol={currencySymbol}
                dark={dark}
              />
            )}
              </Suspense>
            )}
          </div>
          </ViewErrorBoundary>
        </main>
      </div>

      {/* Diagnostics, RAM Health, Telemetry & Bridge Log Drawer */}
      {diagnosticsOpen && (
        <Suspense fallback={null}>
          <DiagnosticsDrawer
            open={diagnosticsOpen}
            dark={dark}
            accent={accent}
            status={status}
            connected={isReady}
            readOnlyMode={readOnlyMode}
            ramWritesDisabled={ramWritesDisabled}
            onToggleReadOnly={handleToggleReadOnly}
            onToggleRamWritesDisabled={handleToggleRamWritesDisabled}
            onClose={() => setDiagnosticsOpen(false)}
            onToast={pushToast}
            onRefreshStatus={async () => {
              await syncConnectionState(false);
            }}
          />
        </Suspense>
      )}

      {/* FM27 Game Images & Facepack Settings Modal */}
      {assetSettingsOpen && (
        <Suspense fallback={null}>
          <AssetSettingsModal
            open={assetSettingsOpen}
            dark={dark}
            onClose={() => setAssetSettingsOpen(false)}
            onStatusUpdated={(st) => {
              const total =
                (st.indexedFaces || 0) +
                (st.indexedLogos || 0) +
                (st.indexedKits || 0);
              pushToast(
                `Đã cập nhật kho ảnh FM27 (${total.toLocaleString("vi-VN")} ảnh sẵn sàng).`,
                "success"
              );
            }}
          />
        </Suspense>
      )}

      {/* Spotlight Command Palette */}
      {spotlightOpen && (
        <Suspense fallback={null}>
          <SpotlightModal
            open={spotlightOpen}
            onClose={handleCloseSpotlight}
            connected={isReady}
            saveGuid={currentSaveGuid || undefined}
            squad={compareSquadPool}
            vaultRecords={vault}
            onGlobalSearch={handleGlobalSearch}
            onOpenPlayer={handleOpenPlayer}
            onOpenVaultEntity={handleOpenRef}
            onNavigate={handleNavigate}
            onLoadViewed={handleLoadViewed}
            onRunQuickAction={handleQuickActionSimple}
            dark={dark}
          />
        </Suspense>
      )}

      {/* Universal Change Confirmation Dialog (Batch, Instant, Mass Edit & Coach 5★) */}
      {changeConfirm && (
        <Suspense fallback={null}>
          <ChangeConfirmModal
            request={changeConfirm}
            dark={dark}
            accent={accent}
            onClose={() => setChangeConfirm(null)}
          />
        </Suspense>
      )}

      {/* Bulk Edit Studio Modal (Selective Attributes / Clone from Player / Apply Template) */}
      {bulkStudioOpen && (
        <Suspense fallback={null}>
          <BulkEditStudioModal
            open={bulkStudioOpen}
            dark={dark}
            targets={effectiveBulkTargets}
            onClose={() => {
              setBulkStudioOpen(false);
              setBulkStudioOverrideTargets(null);
            }}
            onRemoveTarget={
              !bulkStudioOverrideTargets
                ? (refKey) => selectedBasket.removePlayer(refKey)
                : undefined
            }
            onClearTargets={
              !bulkStudioOverrideTargets
                ? () => {
                    selectedBasket.clearAll();
                    pushToast("Đã xóa sạch Giỏ đã chọn", undefined, "info");
                  }
                : undefined
            }
            onSearchPlayers={async (q) => {
              const all = await handleGlobalSearch(q, { scope: "person" });
              return all.filter((r) => r.kind === "person");
            }}
            onLoadPlayerEntity={async (refKey) => {
              try {
                return await bridgeApi.getEntity({ refKey, sections: "all" });
              } catch {
                return null;
              }
            }}
            onApplyRamEdits={async (edits, summaryLabel) => {
              if (readOnlyMode) {
                pushToast(
                  "Chế độ Chỉ Đọc đang bật",
                  "Tắt khóa Chỉ Đọc trước khi ghi hàng loạt.",
                  "error"
                );
                return { ok: false, error: "Chế độ Chỉ Đọc đang bật" };
              }
              const res = await bridgeApi.ramDirectBatch(edits);
              if (res.ok) {
                pushToast(
                  `⚡ ${summaryLabel} (${res.elapsedMs ?? 0}ms RAM)`,
                  `Đã ghi ${res.applied} chỉ số · Bỏ qua ${res.skipped} · Fallback ${res.fallbackNeeded}`,
                  "success"
                );
                if (
                  entity?.refKey &&
                  effectiveBulkTargets.some((t) => t.refKey === entity.refKey)
                ) {
                  void loadEntityIntoEditor(entityParams, tab, editorInitialSubTab, {
                    forceReload: true,
                  });
                }
              } else {
                pushToast(
                  `Không thể áp dụng: ${summaryLabel}`,
                  res.error || "Bridge từ chối ghi RAM",
                  "error"
                );
              }
              return res;
            }}
          />
        </Suspense>
      )}

      {/* Standalone Player Template Editor Modal */}
      {templateModalOpen && (
        <Suspense fallback={null}>
          <TemplateEditorModal
            open={templateModalOpen}
            dark={dark}
            initialTemplate={templateInitial}
            onClose={() => {
              setTemplateModalOpen(false);
              setTemplateInitial(null);
            }}
            onSave={(tpl) => {
              upsertPlayerTemplate(tpl);
              setTemplateModalOpen(false);
              setTemplateInitial(null);
              pushToast(
                "Đã lưu Mẫu cầu thủ",
                `"${tpl.name}" đã sẵn sàng trong Bulk Edit Studio`,
                "success"
              );
            }}
            onSearchPlayers={async (q) => {
              const all = await handleGlobalSearch(q, { scope: "person" });
              return all.filter((r) => r.kind === "person");
            }}
            onLoadPlayerEntity={async (refKey) => {
              try {
                return await bridgeApi.getEntity({ refKey, sections: "all" });
              } catch {
                return null;
              }
            }}
          />
        </Suspense>
      )}

      {/* Interactive Dismissible Toast Stack (Bottom-Right — Zero Overlap with Radar/Theme Menu!) */}
      {toastStackEl}
    </div>
  );
}
