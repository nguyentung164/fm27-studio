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
  AlertCircle,
  AlertTriangle,
  ArchiveRestore,
  BarChart3,
  Bot,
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
  FastForward,
  Gamepad2,
  Gem,
  GitCompareArrows,
  GraduationCap,
  HeartHandshake,
  Inbox,
  Info,
  LayoutDashboard,
  Loader2,
  Lock,
  Minus,
  Play,
  Power,
  Radar,
  Radio,
  RefreshCw,
  Save,
  Search,
  SkipForward,
  SlidersHorizontal,
  Snowflake,
  Square,
  Trophy,
  User,
  Users,
  Wallet,
  Wand2,
  X,
  Zap,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import {
  bridgeApi,
  bridgeHasRamDirectBatch,
  DEFAULT_SETTINGS,
  desktopApi,
  isEntityLoadAbortedError,
  partitionRamBatchResults,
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
import { LiveAlertCenter } from "./components/LiveAlertCenter";
import { TitlebarMenu } from "./components/TitlebarMenu";
import appLogo from "./assets/logo.png";
import { OnboardingWizard } from "./components/OnboardingWizard";
import { AppUpdateNotice, BridgeSyncNotice } from "./components/AppUpdateNotice";
import { AppUpdateDialog } from "./components/AppUpdateDialog";
import { useAppUpdater } from "./hooks/useAppUpdater";
import { useBridgeSync } from "./hooks/useBridgeSync";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { EntityBrowserPanel } from "./components/entity/EntityBrowserPanel";
import { GameAvatar, ClubCrest } from "./components/GameAvatar";
import { EntityTabBar } from "./components/EntityTabBar";
import { ViewErrorBoundary } from "./components/ViewErrorBoundary";
import {
  useEntityTabs,
  useSelectedPlayersBasket,
} from "./utils/entityTabs";
import type { BulkEditTargetPlayer } from "./components/BulkEditStudioModal";
import { useAnalyticsCache } from "./hooks/useAnalyticsCache";
import { useAutoSquadSnapshot } from "./hooks/useAutoSquadSnapshot";
import { useDynamicTableHandlers } from "./hooks/useDynamicTableHandlers";
import { useFreezeEngine } from "./hooks/useFreezeEngine";
import { useGlobalShortcuts } from "./hooks/useGlobalShortcuts";
import { useInjuryCatalog } from "./hooks/useInjuryCatalog";
import { useLiveAlerts } from "./hooks/useLiveAlerts";
import { usePresetsAndTemplates } from "./hooks/usePresetsAndTemplates";
import { useToastQueue } from "./hooks/useToastQueue";
import {
  useVaultAndHistory,
  type AppendActionLogInput,
} from "./hooks/useVaultAndHistory";
import type { BargainMode } from "./utils/bargains";
import type {
  BatchSetFieldResultItem,
  BatchSetFieldsResponse,
  ClubAuditResponse,
  CustomWeightProfile,
  EntityKind,
  EntityResponse,
  FieldItem,
  FieldMetaResponse,
  GlobalSearchResult,
  HeightUnit,
  MassEditTarget,
  MovePersonRequest,
  NavTab,
  OppositionPlayer,
  OppositionScoutResponse,
  PositionScoutIntent,
  PresetItem,
  RamDirectBatchEdit,
  RamReleaseClauseHit,
  ScanEntityType,
  ScanItem,
  SetFieldResponse,
  SimilarPlayerMatch,
  SimilarPlayersResponse,
  SquadPlayer,
  StaffCoachingAttrs,
  StaffMember,
  StatusResponse,
  TeamSummary,
  ThemeAccent,
  VaultRecord,
  WagePeriod,
  WeightUnit,
} from "./types";
import {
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
  formatCareerSaveLabel,
  getConfirmEntityBadge,
  inferUidFromRefKey,
  isBridgeV1,
  isClubBalanceField,
  isClubTransferBudgetField,
  isConnectionOrTimeoutError,
  isCurrentAbilityField,
  isNumericFieldKind,
  isPotentialAbilityField,
  isSessionEvictedError,
  migrateLegacyCareerRecords,
  parseAndClampNumericField,
  sanitizeOutgoingFieldValue,
  syncEntitySummary,
  validateSafeMoneyValue,
  type MassEditMode,
  type TeamScopeState,
} from "./utils/appHelpers";
import type { ClubAuditIssue } from "./utils/clubAudit";
import {
  calcCoachCategoryStars,
  COACH_TABLE_CATEGORY_IDS,
  COACH_TABLE_CATEGORY_LABELS,
  type CoachAssignmentChange,
  type CoachingCategoryId,
  type CoachTableCategoryId,
} from "./utils/coachingCalc";
import {
  enrichField,
  formatFieldDisplay,
  formatIsoDateDisplay,
  getDynamicPaCeiling,
  isContractExpiryField,
  isCorePlayerAttr20,
  isRecommendedCaField,
  isWritableGameDate,
  normalizeComparableValue,
  setLiveNationMap,
  shiftIsoDateYears,
} from "./utils/fieldMeta";
import {
  getPresetDisplayItems,
  matchPresetToFields,
} from "./utils/presets";
import {
  extractCurrencySymbol,
  formatMoney,
  normalizeSearch,
} from "./utils/text";
import {
  evaluateBridgeVersionDrift,
  EXPECTED_BRIDGE_VERSION,
} from "./utils/bridgeVersionCheck";
import { BUILT_IN_WEIGHT_PROFILES } from "./utils/metaScore";
import { PersonContextMenuProvider } from "./components/context/PersonContextMenu";
import {
  DEFAULT_AUTO_SIM_CONFIG,
  formatIsoDateVi,
  prepareAutoPilotStartPayload,
  sanitizeAutoSimConfig,
} from "./utils/autoSim";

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
const LiveMatchPanel = lazy(() =>
  import("./components/LiveMatchPanel").then((m) => ({
    default: m.LiveMatchPanel,
  }))
);
const AutoSimView = lazy(() =>
  import("./components/AutoSimView").then((m) => ({
    default: m.AutoSimView,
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
const PreservationView = lazy(() =>
  import("./components/PreservationView").then((m) => ({
    default: m.PreservationView,
  }))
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
const ShortcutsModal = lazy(() =>
  import("./components/ShortcutsModal").then((m) => ({
    default: m.ShortcutsModal,
  }))
);
const InjuryDictionaryModal = lazy(() =>
  import("./components/InjuryDictionaryModal").then((m) => ({
    default: m.InjuryDictionaryModal,
  }))
);
const CareerChronicleView = lazy(() =>
  import("./components/CareerChronicleView").then((m) => ({
    default: m.CareerChronicleView,
  }))
);
const LegendForgeSandboxView = lazy(() =>
  import("./components/LegendForgeSandboxView").then((m) => ({
    default: m.LegendForgeSandboxView,
  }))
);
const ScoutOverlayHud = lazy(() =>
  import("./components/ScoutOverlayHud").then((m) => ({
    default: m.ScoutOverlayHud,
  }))
);
const RoleWeightEditorModal = lazy(() =>
  import("./components/RoleWeightEditorModal").then((m) => ({
    default: m.RoleWeightEditorModal,
  }))
);
const TrainingProView = lazy(() =>
  import("./components/TrainingProView").then((m) => ({
    default: m.TrainingProView,
  }))
);
const SecretIntelRadarView = lazy(() =>
  import("./components/SecretIntelRadarView").then((m) => ({
    default: m.SecretIntelRadarView,
  }))
);
const PortalInboxView = lazy(() =>
  import("./components/PortalInboxView").then((m) => ({
    default: m.PortalInboxView,
  }))
);

const APP_VERSION =
  typeof __APP_VERSION__ === "string" && __APP_VERSION__.trim()
    ? __APP_VERSION__.trim()
    : EXPECTED_BRIDGE_VERSION;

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

/** FM27 disables clear-all actions (bans/injuries/unhappiness) when the target currently has none to clear. */
function getNothingToClearNotice(
  action: string,
  res: { code?: string; errorCode?: string },
  subjectName?: string
): { title: string; detail: string; shortReason: string } | null {
  const isDisabled =
    res.code === "action_disabled" || res.errorCode === "action_disabled";
  if (!isDisabled) return null;
  const who = subjectName?.trim();
  switch (action) {
    case "PlayerRemoveAllBans":
      return {
        title: "Không có án treo giò để gỡ",
        detail: who
          ? `${who}: FM27 xác nhận cầu thủ hiện không có án treo giò đang hiệu lực.`
          : "FM27 xác nhận cầu thủ hiện không có án treo giò đang hiệu lực.",
        shortReason: "Không bị treo giò",
      };
    case "TeamRemoveAllBans":
      return {
        title: "Không có án treo giò nào để gỡ",
        detail: "FM27 xác nhận cả đội hiện không có cầu thủ nào đang bị treo giò.",
        shortReason: "Không ai bị treo giò",
      };
    case "PlayerRemoveAllInjuries":
      return {
        title: "Không có chấn thương để chữa",
        detail: who
          ? `${who}: FM27 xác nhận cầu thủ hiện không bị chấn thương.`
          : "FM27 xác nhận cầu thủ hiện không bị chấn thương.",
        shortReason: "Không chấn thương",
      };
    case "TeamRemoveAllInjuries":
      return {
        title: "Không có chấn thương nào để chữa",
        detail: "FM27 xác nhận cả đội hiện không có cầu thủ nào bị chấn thương.",
        shortReason: "Không ai chấn thương",
      };
    case "PlayerRemoveAllUnhappiness":
      return {
        title: "Không có bất mãn để xóa",
        detail: who
          ? `${who}: FM27 xác nhận cầu thủ không bất mãn, nên không cần xử lý.`
          : "FM27 xác nhận cầu thủ không bất mãn, nên không cần xử lý.",
        shortReason: "Không bất mãn",
      };
    case "TeamRemoveAllUnhappiness":
      return {
        title: "Không có bất mãn nào để xóa",
        detail: "FM27 xác nhận phòng thay đồ hiện không có cầu thủ nào bất mãn.",
        shortReason: "Không ai bất mãn",
      };
    default:
      return null;
  }
}

function isNothingToClearResponse(
  action: string,
  res: { code?: string; errorCode?: string }
): boolean {
  return getNothingToClearNotice(action, res) !== null;
}

const NAV_COLLAPSED_STORAGE_KEY = "fm27studio.nav.collapsedGroups";
// Screens that still make sense before FM27 is open / a save is loaded
// (local history, vault records, landing dashboard). Everything else needs Live C++.
const OFFLINE_NAV_TABS = new Set<string>(["dashboard", "chronicle", "vault"]);
const SIDEBAR_COLLAPSED_STORAGE_KEY = "fm27studio.nav.sidebarCollapsed";

function getCoachUpgradePreview(
  coach: StaffMember,
  categoryIds: CoachingCategoryId[]
): string[] {
  const attrs = coach.coaching;
  return buildCoachRamSpecs(categoryIds).flatMap((spec) => {
    const attrKey = spec.attrKey === "goalkeepers"
      ? "goalkeeping"
      : spec.attrKey === "set_pieces"
      ? "setPieces"
      : (spec.attrKey as keyof StaffCoachingAttrs);
    const before = attrs?.[attrKey];
    return typeof before === "number" && before >= 20
      ? []
      : [`${spec.name} ${before ?? "?"} → 20`];
  });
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
  const [platform, setPlatform] = useState<string>("");
  const [isMaximized, setIsMaximized] = useState<boolean>(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState<boolean>(false);
  const [hudMode, setHudMode] = useState<boolean>(false);
  const [scoutOverlayOpen, setScoutOverlayOpen] = useState<boolean>(false);
  const [customWeightProfiles, setCustomWeightProfiles] = useState<
    CustomWeightProfile[]
  >([]);
  const [activeWeightProfileId, setActiveWeightProfileId] = useState<
    string | null
  >(() => {
    try {
      const saved = window.localStorage.getItem("fm27_active_role_weight_id");
      return saved && saved.trim() ? saved.trim() : null;
    } catch {
      return null;
    }
  });
  const [roleWeightModalOpen, setRoleWeightModalOpen] =
    useState<boolean>(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState<boolean>(false);
  const [assetSettingsOpen, setAssetSettingsOpen] = useState<boolean>(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState<boolean>(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState<boolean>(false);
  const [injuryDictState, setInjuryDictState] = useState<{
    open: boolean;
    initialQuery?: string;
  }>({ open: false });
  const [capturingSquadSnapshot, setCapturingSquadSnapshot] =
    useState<boolean>(false);
  const [bridgeDriftDismissed, setBridgeDriftDismissed] =
    useState<boolean>(false);
  const [copiedDeployCmd, setCopiedDeployCmd] = useState<boolean>(false);
  const copiedDeployTimerRef = useRef<number | null>(null);
  const themeMenuRef = useRef<HTMLDivElement>(null);

  // Persisted Settings (auto-freeze settings owned by useFreezeEngine)
  const [dark, setDark] = useState<boolean>(DEFAULT_SETTINGS.dark);
  const [accent, setAccent] = useState<ThemeAccent>(DEFAULT_SETTINGS.accent);
  const [instantMode, setInstantMode] = useState<boolean>(
    DEFAULT_SETTINGS.instantMode
  );
  const [readOnlyMode, setReadOnlyMode] = useState<boolean>(
    Boolean(DEFAULT_SETTINGS.readOnlyMode)
  );
  const [ramWritesDisabled, setRamWritesDisabled] = useState<boolean>(
    Boolean(DEFAULT_SETTINGS.ramWritesDisabled)
  );
  const [wagePeriod, setWagePeriod] = useState<WagePeriod>(
    DEFAULT_SETTINGS.wagePeriod ?? "weekly"
  );
  const [heightUnit, setHeightUnit] = useState<HeightUnit>(
    DEFAULT_SETTINGS.heightUnit ?? "cm"
  );
  const [weightUnit, setWeightUnit] = useState<WeightUnit>(
    DEFAULT_SETTINGS.weightUnit ?? "kg"
  );
  const [autoSnapshotEnabled, setAutoSnapshotEnabled] = useState<boolean>(
    DEFAULT_SETTINGS.autoSnapshotEnabled ?? true
  );
  const [onboardingCompleted, setOnboardingCompleted] = useState<boolean>(
    Boolean(DEFAULT_SETTINGS.onboardingCompleted)
  );
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(false);
  const readOnlyModeRef = useRef<boolean>(Boolean(DEFAULT_SETTINGS.readOnlyMode));
  const ramWritesDisabledRef = useRef<boolean>(
    Boolean(DEFAULT_SETTINGS.ramWritesDisabled)
  );
  const settingsLoadedRef = useRef(false);
  const lastSyncedSafetyRef = useRef<{
    connected: boolean;
    readOnlyMode: boolean;
    ramWritesDisabled: boolean;
  } | null>(null);

  // Navigation & Modal State
  const [tab, setTab] = useState<NavTab>("dashboard");
  const [positionScoutIntent, setPositionScoutIntent] =
    useState<PositionScoutIntent | null>(null);
  const [spotlightOpen, setSpotlightOpen] = useState(false);
  const [autoSimRunning, setAutoSimRunning] = useState(false);
  const autoSimRunningRef = useRef(false);
  const [autoSimStatus, setAutoSimStatus] = useState<string>("idle");
  const [autoSimCanInstant, setAutoSimCanInstant] = useState(false);
  const [autoSimSaving, setAutoSimSaving] = useState(false);
  const [quickSimBusy, setQuickSimBusy] = useState<
    "continue" | "instant" | "load_save" | "auto" | "launch" | "save" | "quit" | null
  >(null);
  const [armedTitlebarInstant, setArmedTitlebarInstant] = useState(false);
  const titlebarInstantTimerRef = useRef<number | null>(null);
  const prevAutoSimStatusRef = useRef<string>("idle");
  const [fmProcessRunning, setFmProcessRunning] = useState(false);
  const [gameConfirmModal, setGameConfirmModal] = useState<"save" | "quit" | null>(null);
  const [autoConfirmPayload, setAutoConfirmPayload] = useState<{
    payload: typeof DEFAULT_AUTO_SIM_CONFIG;
    summary: string;
  } | null>(null);
  const launchPollTimerRef = useRef<number | null>(null);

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
    const squadByRef = new Map<string, SquadPlayer>();
    for (const sp of firstTeamSquad) squadByRef.set(sp.refKey, sp);
    for (const sp of squad) squadByRef.set(sp.refKey, sp);
    return selectedBasket.items.map((p) => {
      const live = squadByRef.get(p.refKey);
      return {
        refKey: p.refKey,
        uid: p.uid,
        name: p.name,
        position: p.position ?? live?.position,
        ca: p.ca ?? live?.ca,
        pa: p.pa ?? live?.pa,
        isFemale: p.isFemale ?? live?.isFemale,
        age: p.age ?? live?.age,
        isNewgen: live?.isNewgen,
        condition: live?.condition,
        sharpness: live?.sharpness,
        fatigue: live?.fatigue,
        morale: live?.morale,
        isGoalkeeper: p.isGoalkeeper ?? live?.isGoalkeeper,
      };
    });
  }, [bulkStudioOverrideTargets, selectedBasket.items, firstTeamSquad, squad]);

  const activeWeightProfile = useMemo<CustomWeightProfile | null>(() => {
    if (!activeWeightProfileId) return null;
    return (
      [...BUILT_IN_WEIGHT_PROFILES, ...customWeightProfiles].find(
        (p) => p.id === activeWeightProfileId
      ) ?? null
    );
  }, [activeWeightProfileId, customWeightProfiles]);

  // Async Progress State (Vault restore & Freeze enforce owned by hooks)
  const [massBusy, setMassBusy] = useState(false);
  const [massProgress, setMassProgress] = useState<{
    active: boolean;
    current: number;
    total: number;
    label: string;
  } | null>(null);

  // Interactive Dismissible Toasts (managed by useToastQueue hook)
  const { toasts, pushToast, dismissToast } = useToastQueue();
  const appUpdater = useAppUpdater(pushToast);
  const refreshFmProcessStateRef = useRef<() => Promise<void>>(async () => {});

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
  const massEditingRef = useRef(false);
  const squadLenRef = useRef(0);
  const refreshingSquadRef = useRef(false);
  const squadRefreshQueuedRef = useRef(false);
  const refreshSquadRef = useRef<(() => Promise<void>) | null>(null);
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
  const draftsRef = useRef<Record<string, string>>({});
  const draftUndoStackRef = useRef<Array<Record<string, string>>>([]);
  const tabRef = useRef<NavTab>("dashboard");
  const instantModeRef = useRef<boolean>(false);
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
  const scoutOverlayOpenRef = useRef<boolean>(false);
  const alwaysOnTopRef = useRef<boolean>(false);

  entityRef.current = entity;
  entityParamsRef.current = entityParams;
  statusRef.current = status;
  squadRef.current = squad;
  firstTeamSquadRef.current = firstTeamSquad;
  staffRef.current = staff;
  activeTeamScopeRef.current = activeTeamScope;
  draftsRef.current = drafts;
  draftUndoStackRef.current = draftUndoStack;
  tabRef.current = tab;
  instantModeRef.current = instantMode;
  loadingEntityRef.current = loadingEntity;
  squadLenRef.current = squad.length;
  hudModeRef.current = hudMode;
  scoutOverlayOpenRef.current = scoutOverlayOpen;
  alwaysOnTopRef.current = alwaysOnTop;

  const isWindows = platform === "windows";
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

  // Sync Dark class + Native Window Theme
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    desktopApi.setWindowTheme(dark).catch(() => {});
  }, [dark]);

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
        lastSyncedSafetyRef.current = {
          connected: true,
          readOnlyMode: next,
          ramWritesDisabled: ramWritesDisabledRef.current,
        };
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
        lastSyncedSafetyRef.current = {
          connected: true,
          readOnlyMode: readOnlyModeRef.current,
          ramWritesDisabled: next,
        };
        await bridgeApi
          .setSafetySettings({ ramWritesDisabled: next })
          .catch(() => null);
        void refreshStatus();
      }
      pushToast(
        next ? "Đã tắt ghi trực tiếp vào game" : "Đã bật lại ghi trực tiếp vào game",
        next
          ? "Mọi lệnh ghi sẽ đi qua lệnh gốc của game (an toàn hơn); tốc độ đọc dữ liệu vẫn giữ nguyên."
          : "Các thao tác ghi nhiều trường sẽ dùng lại chế độ ghi nhanh trực tiếp vào game.",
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
        return res.staff;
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

      if (refreshingSquadRef.current && !overrideScope) {
        // A write may land while an older read is in flight; re-read once it finishes.
        squadRefreshQueuedRef.current = true;
        return;
      }
      squadRefreshQueuedRef.current = false;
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
          if (squadRefreshQueuedRef.current) {
            squadRefreshQueuedRef.current = false;
            void refreshSquadRef.current?.();
          }
        }
      }
    },
    [pushToast, refreshFirstTeamSquadBackground]
  );
  refreshSquadRef.current = () => refreshSquad();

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

        // Sync global Auto-Sim telemetry from /api/status (zero extra binds!)
        if (s?.autoSim) {
          const nextRunning = Boolean(s.autoSim.running);
          const nextSt = s.autoSim.status || "idle";
          const prevSt = prevAutoSimStatusRef.current;
          autoSimRunningRef.current = nextRunning;
          setAutoSimRunning(nextRunning);
          setAutoSimStatus(nextSt);
          setAutoSimCanInstant(Boolean(s.autoSim.canInstantResult));
          setAutoSimSaving(Boolean(s.autoSim.isSaving));
          prevAutoSimStatusRef.current = nextSt;

          if (prevSt === "running" && nextSt !== "running") {
            if (nextSt === "waiting_user") {
              pushToast(
                "Auto-Sim đang chờ bạn xử lý",
                s.autoSim.waitingTitle || s.autoSim.waitingKind || "Mở tab Auto-Sim để xem chi tiết.",
                "warning"
              );
            } else if (nextSt === "completed") {
              pushToast(
                "Auto-Sim đã hoàn tất mục tiêu!",
                s.autoSim.stopReason || `Đã qua +${s.autoSim.daysAdvanced ?? 0} ngày · ${s.autoSim.matchesSimulated ?? 0} trận.`,
                "success"
              );
            } else if (nextSt === "error") {
              pushToast(
                "Auto-Sim đã dừng do lỗi",
                s.autoSim.stopReason || "Kiểm tra nhật ký tại tab Auto-Sim.",
                "error"
              );
            } else if (nextSt === "stopped" && s.autoSim.stopReason) {
              pushToast("Auto-Sim đã dừng", s.autoSim.stopReason, "info");
            }
          }
        } else if (!s?.ready) {
          autoSimRunningRef.current = false;
          setAutoSimRunning(false);
          setAutoSimStatus("idle");
          setAutoSimCanInstant(false);
          setAutoSimSaving(false);
          prevAutoSimStatusRef.current = "idle";
        }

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

  // =========================================================================
  // Core Derived Save Scope & Extracted Wave 1/2 Domain Hooks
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
  // Lock game-dependent screens & header tools until FM27 is open with a save loaded
  const gameLocked = !isReady;
  const bridgeSync = useBridgeSync({
    pushToast,
    fmProcessRunning,
    isConnected,
    gameReady: isReady,
    onRefreshGameLaunch: () => refreshFmProcessStateRef.current(),
  });

  const installBepInEx = isWindows
    ? () => void bridgeSync.installBepInExAndBridge()
    : undefined;
  const closeForBridgeSync = isWindows || isReady ? bridgeSync.saveAndCloseThenSync : undefined;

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

  // Forward-link refs to keep Vault ↔ Freeze [C4] and Presets ↔ Editor zero-cycle
  const pauseFreezesRef = useRef<
    (restoredRecords: VaultRecord[], saveGuid: number) => Promise<number>
  >(async () => 0);
  const handleBatchChangeFieldsRef = useRef<
    (changes: Array<{ field: FieldItem; value: string }>) => void
  >(() => {});

  // 1. Original Values Vault & Action Log Engine
  const vaultHistory = useVaultAndHistory({
    entity,
    currentSaveGuid,
    statusRef,
    entityRef,
    draftsRef,
    hydrationPromiseRef,
    editorScopeDirtyRef,
    ramWritesDisabledRef,
    setEntity,
    setDrafts,
    getActiveSaveGuid,
    getActiveCurrencySymbol,
    runExclusiveBridgeJob,
    resolveEntityLoadParams,
    markBackgroundBridgeEntityLoad,
    adoptFreshOpenEntity,
    refreshOpenEntityIfDirty,
    syncOpenEntityFromRamMutations,
    pruneFieldIdsFromUndoStack,
    clearAllInstantTimers,
    bumpCompareCache,
    refreshStatus,
    refreshActiveSquadOrStaff,
    pushToast,
    onPauseFreezesForRestoredRecords: (restoredRecords, saveGuid) =>
      pauseFreezesRef.current(restoredRecords, saveGuid),
  });

  const {
    vault,
    actionLog,
    restoringIds,
    restoreProgress,
    activeVaultCount,
    entityVaultMap,
    recordVaultEdits,
    handleRestoreVaultRecords,
    handleClearRestoredVault,
    appendActionLog,
    appendActionLogEntries,
    handleClearActionLog,
  } = vaultHistory;

  // 2. Freeze Engine (Live RAM Verification + Strict Save Isolation + Auto-Keep)
  const freezeEngine = useFreezeEngine({
    status,
    entity,
    tab,
    currentSaveGuid,
    isConnected,
    isReady,
    readOnlyMode,
    statusRef,
    entityRef,
    squadRef,
    firstTeamSquadRef,
    draftsRef,
    instantTimersRef: instantTimers,
    isInstantEditBusy: () =>
      autoSimRunningRef.current ||
      Object.keys(instantTimers.current).length > 0 ||
      Object.keys(instantInFlightRef.current).length > 0 ||
      pendingInstantConfirmRef.current.size > 0 ||
      Object.keys(instantBaseFieldRef.current).length > 0,
    hydrationPromiseRef,
    editorScopeDirtyRef,
    readOnlyModeRef,
    ramWritesDisabledRef,
    applyingRef,
    massEditingRef,
    restoringRef: vaultHistory.restoringRef,
    loadingEntityRef,
    getActiveSaveGuid,
    getActiveCurrencySymbol,
    runExclusiveBridgeJob,
    resolveEntityLoadParams,
    markBackgroundBridgeEntityLoad,
    adoptFreshOpenEntity,
    refreshOpenEntityIfDirty,
    syncOpenEntityFromRamMutations,
    recordVaultEdits,
    bumpCompareCache,
    refreshStatus,
    refreshActiveSquadOrStaff,
    pushToast,
  });

  pauseFreezesRef.current = freezeEngine.pauseFreezeRulesForRestoredRecords;

  const {
    freezes,
    freezeAutoEnabled,
    setFreezeAutoEnabled,
    freezeIntervalSec,
    setFreezeIntervalSec,
    autoFreezePause,
    enforcingFreezes,
    enforceProgress,
    activeFreezeCount,
    entityFreezeMap,
    syncFreezeRulesForCommittedEdits,
    handleToggleFreezeField,
    handleSetFreezeFields,
    handleUpdateFreezeTarget,
    handleToggleFreezeRule,
    handleToggleFreezeAllowIncrease,
    handleDeleteFreezeRule,
    handleApplySmartFreezePreset,
    handleEnforceFreezes,
  } = freezeEngine;

  // 3. Bridge v4.0 Dynamic Tables, DBRecordPicker, Swap, Stats, Intake & Compare
  const {
    handleLoadTable,
    handleMutateTableRow,
    handleSetTableCellField,
    handleSearchDbRecords,
    handleSetDbRecordField,
    handleSwapPlayers,
    handleLoadPersonStats,
    handleLoadYouthIntake,
    handleLoadShortlists,
    handleLoadCompareEntity,
  } = useDynamicTableHandlers({
    statusRef,
    entityRef,
    entityRequestSeqRef: entityRequestSeq,
    editorScopeDirtyRef,
    draftsRef,
    instantTimersRef: instantTimers,
    activeTeamScopeRef,
    setEntity,
    getActiveSaveGuid,
    getActiveCurrencySymbol,
    runExclusiveBridgeJob,
    refreshOpenEntityIfDirty,
    markBackgroundBridgeEntityLoad,
    recordVaultEdits,
    appendActionLog,
    bumpCompareCache,
    refreshStatus,
    refreshActiveSquadOrStaff,
    refreshFirstTeamSquadBackground,
    pushToast,
  });

  // 4. Presets, Player Templates & Development Snapshots
  const presetsTemplates = usePresetsAndTemplates({
    entity,
    currentSaveGuid,
    statusRef,
    entityRef,
    squadRef,
    firstTeamSquadRef,
    draftsRef,
    instantModeRef,
    instantBaseFieldRef,
    readOnlyModeRef,
    hydrationPromiseRef,
    getActiveSaveGuid,
    handleBatchChangeFields: (changes) =>
      handleBatchChangeFieldsRef.current(changes),
    pushToast,
    dismissToast,
    runExclusiveBridgeJob,
  });

  const {
    presets,
    templateModalOpen,
    templateInitial,
    handleOpenTemplateEditor,
    handleOpenTemplateFromEntity,
    handleCloseTemplateModal,
    handleSaveTemplate,
    handleSavePreset,
    handleApplyPreset,
    handleDeletePreset,
    handleImportPresets,
    handleQuickActionsToast,
    currentEntityDevSnapshots,
    autoCapturePlayerSnapshotIfNeeded,
    handleCaptureDevSnapshot,
    handleDeleteDevSnapshot,
    handleExportDevSnapshots,
  } = presetsTemplates;

  // 5. RAM Injury Catalog (loads & caches all 136 FM27 injuries once per ready connection)
  const injuryCatalog = useInjuryCatalog(isReady);

  // 6. Monthly Auto Squad CA/PA Snapshot Hook (paused during active Auto-Sim to avoid RAM/CPU stutter)
  useAutoSquadSnapshot({
    enabled: autoSnapshotEnabled && !autoSimRunning,
    connected: isReady,
    saveGuid: currentSaveGuid,
    gameDate: status?.gameDate,
    squad: dashboardSquad,
    devSnapshots: presetsTemplates.devSnapshots,
    onAppendSnapshots: async (snapshots) => {
      await presetsTemplates.appendMergedDevSnapshots(snapshots);
    },
  });

  // 7. Cached RAM Release Clauses (used by BargainHunterView)
  const [cachedReleaseClauses, setCachedReleaseClauses] = useState<
    RamReleaseClauseHit[]
  >([]);

  useEffect(() => {
    setCachedReleaseClauses([]);
  }, [currentSaveGuid]);

  // 8. Live Alert Center Hook (pause full-RAM release clause scans while Auto-Sim runs)
  const liveAlerts = useLiveAlerts({
    connected: isReady,
    saveGuid: currentSaveGuid,
    currentGameDate: status?.gameDate,
    currencySymbol,
    squad: dashboardSquad,
    devSnapshots: presetsTemplates.devSnapshots,
    pauseAutoScan: autoSimRunning,
  });

  const handleOpenInjuryDictionary = useCallback((initialQuery?: string) => {
    setShortcutsModalOpen(false);
    setInjuryDictState({ open: true, initialQuery });
  }, []);

  const handleCloseInjuryDictionary = useCallback(() => {
    setInjuryDictState((prev) => ({ ...prev, open: false }));
  }, []);

  const handleCaptureSquadSnapshotNow = useCallback(async () => {
    if (capturingSquadSnapshot) return;
    setCapturingSquadSnapshot(true);
    try {
      await presetsTemplates.handleCaptureSquadSnapshotsNow();
    } finally {
      setCapturingSquadSnapshot(false);
    }
  }, [
    capturingSquadSnapshot,
    presetsTemplates.handleCaptureSquadSnapshotsNow,
  ]);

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
      desktopApi
        .loadStudioStore<CustomWeightProfile[]>("role_weights.json", [])
        .catch(() => []),
    ])
      .then(
        ([
          savedSettings,
          savedPresets,
          savedVault,
          savedLog,
          savedFreezes,
          savedDevSnapshots,
          savedWeightProfiles,
        ]) => {
          if (!active) return;
          setDark(savedSettings.dark);
          setAccent(savedSettings.accent);
          instantModeRef.current = savedSettings.instantMode;
          setInstantMode(savedSettings.instantMode);
          const hasSavedEnabledFreeze =
            Array.isArray(savedFreezes) && savedFreezes.some((r) => r?.enabled);
          const shouldMigrateAutoKeep =
            !savedSettings.freezeAutoMigratedV2 &&
            !savedSettings.freezeAutoEnabled &&
            hasSavedEnabledFreeze;
          const hydratedFreezeAuto = shouldMigrateAutoKeep
            ? true
            : savedSettings.freezeAutoEnabled;
          setFreezeAutoEnabled(hydratedFreezeAuto);
          setFreezeIntervalSec(savedSettings.freezeIntervalSec);
          setWagePeriod(
            savedSettings.wagePeriod ?? DEFAULT_SETTINGS.wagePeriod ?? "weekly"
          );
          setHeightUnit(
            savedSettings.heightUnit ?? DEFAULT_SETTINGS.heightUnit ?? "cm"
          );
          setWeightUnit(
            savedSettings.weightUnit ?? DEFAULT_SETTINGS.weightUnit ?? "kg"
          );
          setAutoSnapshotEnabled(
            typeof savedSettings.autoSnapshotEnabled === "boolean"
              ? savedSettings.autoSnapshotEnabled
              : DEFAULT_SETTINGS.autoSnapshotEnabled ?? true
          );
          const savedOnboardingDone = Boolean(savedSettings.onboardingCompleted);
          setOnboardingCompleted(savedOnboardingDone);
          if (!savedOnboardingDone) {
            setOnboardingOpen(true);
          }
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

          presetsTemplates.hydratePresets(savedPresets);
          vaultHistory.hydrateVaultAndActionLog(savedVault, savedLog);
          freezeEngine.hydrateFreezes(savedFreezes);
          presetsTemplates.hydrateDevSnapshots(savedDevSnapshots);
          setCustomWeightProfiles(
            Array.isArray(savedWeightProfiles) ? savedWeightProfiles : []
          );
          if (shouldMigrateAutoKeep) {
            desktopApi
              .saveSettings({
                ...savedSettings,
                freezeAutoEnabled: true,
                freezeAutoMigratedV2: true,
              })
              .catch(() => {});
          }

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

  // Native Tauri full-bleed Splash Screen lifecycle (sequential visible stages, never blocks startup)
  useEffect(() => {
    let cancelled = false;
    const wait = (ms: number) =>
      new Promise<void>((resolve) => window.setTimeout(resolve, ms));

    void (async () => {
      // Stage 1: Settings + Game folder detection (also start live status probe early in background!)
      await desktopApi.updateSplashState({
        message: "Đang tải cài đặt & dò thư mục Football Manager 27…",
        percent: 24,
        checks: ["active", "", ""],
        checkLabels: ["Tìm FM27", "Bridge DLL", "Live C++"],
      });

      const earlyLiveProbePromise = bridgeApi.getStatus().catch(() => null);

      const [, syncStatus] = await Promise.all([
        Promise.race([hydrationPromiseRef.current.catch(() => {}), wait(3000)]),
        Promise.race([
          desktopApi.getBridgeSyncStatus().catch(() => null),
          wait(3000).then(() => null),
        ]),
      ]);
      if (cancelled) return;

      const gameDetected = Boolean(syncStatus?.gameRoot);
      const fmRunning = Boolean(syncStatus?.gameRunning);
      const chk1: "done" | "warn" = gameDetected ? "done" : "warn";
      const lbl1 = gameDetected ? "Tìm FM27" : "Chưa thấy FM27";

      // Stage 2: Show FM27 result + start Bridge DLL check
      await desktopApi.updateSplashState({
        message: gameDetected
          ? "Đã thấy FM27 · Đang kiểm tra trạng thái FM27StudioBridge.dll…"
          : "Chưa tự thấy thư mục FM27 · Đang kiểm tra cấu hình Bridge…",
        percent: 52,
        checks: [chk1, "active", ""],
        checkLabels: [lbl1, "Bridge DLL", "Live C++"],
      });
      await wait(440);
      if (cancelled) return;

      const bridgeOk = Boolean(syncStatus?.isUpToDate || syncStatus?.isAhead);
      const bridgeNeedsSetup = Boolean(
        syncStatus &&
          (syncStatus.state === "needs_bepinex" ||
            syncStatus.state === "ready_to_sync" ||
            syncStatus.state === "waiting_for_game_close" ||
            syncStatus.state === "needs_game_dir")
      );
      const bridgeFailed = Boolean(
        !syncStatus || (!syncStatus.ok && !bridgeNeedsSetup)
      );

      const chk2: "done" | "warn" | "error" = bridgeOk
        ? "done"
        : bridgeFailed
          ? "error"
          : "warn";
      const lbl2 = bridgeOk
        ? "Bridge DLL"
        : syncStatus?.state === "needs_bepinex"
          ? "Cần cài Bridge"
          : syncStatus?.state === "waiting_for_game_close"
            ? "Chờ đóng FM27"
            : syncStatus?.state === "needs_game_dir"
              ? "Chưa có thư mục"
              : bridgeFailed
                ? "Lỗi Bridge"
                : "Cần đồng bộ";

      // Stage 3: Show Bridge DLL result + await Live C++ Bridge probe
      await desktopApi.updateSplashState({
        message: bridgeOk
          ? `Bridge DLL v${syncStatus?.installedVersion || APP_VERSION} đã khớp · Đang dò kết nối Live C++…`
          : `Trạng thái Bridge: ${lbl2} · Đang kiểm tra kết nối Live C++…`,
        percent: 78,
        checks: [chk1, chk2, "active"],
        checkLabels: [lbl1, lbl2, "Live C++"],
      });

      const probeBudgetMs = fmRunning ? 1800 : 450;
      let [liveProbe] = await Promise.all([
        Promise.race([
          earlyLiveProbePromise,
          wait(probeBudgetMs).then(() => null),
        ]),
        wait(460),
      ]);
      if (cancelled) return;

      // If FM27 is running and the first early probe failed (e.g. cold startup race), try one quick re-probe
      if (!liveProbe?.connected && fmRunning) {
        liveProbe = await Promise.race([
          bridgeApi.getStatus().catch(() => null),
          wait(900).then(() => null),
        ]);
        if (cancelled) return;
      }

      const effectiveLive =
        liveProbe?.connected
          ? liveProbe
          : statusRef.current?.connected
            ? statusRef.current
            : null;
      const liveReady = Boolean(effectiveLive?.connected && effectiveLive?.ready);
      const liveConnectedOnly = Boolean(
        effectiveLive?.connected && !effectiveLive?.ready
      );

      const chk3: "done" | "warn" = liveReady ? "done" : "warn";
      const lbl3 = liveReady
        ? "Live C++"
        : liveConnectedOnly
          ? "Chờ nạp Save"
          : fmRunning
            ? !bridgeOk
              ? "Cần mở lại FM27"
              : "Đang nạp Bridge"
            : "Chờ mở FM27";

      const finalMsg = liveReady
        ? `Đã kết nối ${effectiveLive?.club?.name || "Football Manager 27"} — Sẵn sàng!`
        : liveConnectedOnly
          ? "Đã thấy FM27 đang chạy — vào file save để tự kết nối Live!"
          : fmRunning
            ? !bridgeOk
              ? "FM27 đang chạy bản Bridge cũ — lưu & đóng game để cập nhật 1 chạm…"
              : "FM27 đang chạy — đang chờ Bridge khởi tạo hoặc nạp file save…"
            : !gameDetected
              ? "Chưa thấy FM27 — mở trình thiết lập để chọn thư mục game…"
              : !bridgeOk
                ? "Cần đồng bộ Bridge — đang mở FM27 Studio để xử lý 1 chạm…"
                : "Sẵn sàng! (Mở FM27 & nạp save để tự kết nối Live)";

      // Stage 4: Show all 3 final results clearly at 100% before handing off
      await desktopApi.updateSplashState({
        message: finalMsg,
        percent: 100,
        checks: [chk1, chk2, chk3],
        checkLabels: [lbl1, lbl2, lbl3],
      });
      await wait(580);

      if (!cancelled) {
        await desktopApi.finishSplash();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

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
        wagePeriod,
        heightUnit,
        weightUnit,
        autoSnapshotEnabled,
        freezeAutoMigratedV2: true,
        onboardingCompleted,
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
    wagePeriod,
    heightUnit,
    weightUnit,
    autoSnapshotEnabled,
    onboardingCompleted,
  ]);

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

  // Universal right-click Person menu: refresh squad + status after a mutation
  const personMenuAfterMutation = useCallback(() => {
    void refreshStatus();
    void refreshActiveSquadOrStaff();
  }, [refreshStatus, refreshActiveSquadOrStaff]);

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

  const handleNavigateStringTab = useCallback(
    (nextTab: string) => {
      handleNavigate(nextTab as NavTab);
    },
    [handleNavigate]
  );

  const handleScoutForPosition = useCallback(
    (intent: Omit<PositionScoutIntent, "id">) => {
      setPositionScoutIntent({ ...intent, id: Date.now() });
      handleNavigate("database");
    },
    [handleNavigate]
  );

  const handleClearPositionScoutIntent = useCallback(() => {
    setPositionScoutIntent(null);
  }, []);

  const handleReturnToTactics = useCallback(() => {
    handleNavigate("tactics");
  }, [handleNavigate]);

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
              "Kiểm tra giá trị ban đầu và giá trị sửa trước khi ghi vào game FM27. Giá trị gốc tự động sao lưu vào Kho gốc.",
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

  handleBatchChangeFieldsRef.current = handleBatchChangeFields;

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
          if (!res.ok) {
            const nothingNotice = getNothingToClearNotice(action, res, capturedEntityName);
            if (nothingNotice) {
              pushToast(nothingNotice.title, nothingNotice.detail, "info");
              void refreshClubAudit(true);
              return;
            }
            throw new Error(res.error || "Action failed");
          }

          await appendActionLog({
            idPrefix: "act",
            action,
            label,
            target,
            entityName: capturedEntityName,
            entityUid: capturedEntityUid,
          });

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
      appendActionLog,
      bumpCompareCache,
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

          await appendActionLog({
            idPrefix: "evt",
            action: event,
            label,
            target,
            entityName: capturedEntityName,
            entityUid: capturedEntityUid,
          });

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
      appendActionLog,
      bumpCompareCache,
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

          await appendActionLog({
            idPrefix: "mov",
            action:
              req.mode === "loan" ? "MovePersonLoan" : "MovePersonPermanent",
            label,
            target: "ref",
            entityName: capturedOpenEnt?.name || req.personRefKey,
            entityUid: capturedOpenEnt?.uid,
          });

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
  // Bridge Version Drift, Legacy Career Migration & Fortress Safety Sync
  // =========================================================================

  const bridgeVersionDrift = useMemo(
    () =>
      evaluateBridgeVersionDrift({
        bridgeVersion: status?.version,
        expectedVersion: APP_VERSION,
        capabilities: status?.capabilities,
        connected: isConnected,
      }),
    [status?.version, status?.capabilities, isConnected]
  );

  useEffect(() => {
    if (!bridgeVersionDrift.isOutdated) {
      setBridgeDriftDismissed(false);
    }
  }, [bridgeVersionDrift.isOutdated]);

  useEffect(() => {
    return () => {
      if (copiedDeployTimerRef.current !== null) {
        window.clearTimeout(copiedDeployTimerRef.current);
        copiedDeployTimerRef.current = null;
      }
    };
  }, []);

  const handleCopyBridgeDeployCommand = useCallback(async () => {
    const cmd = bridgeVersionDrift.deployCommand;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(cmd);
        copied = true;
      }
    } catch {
      // Fallback below
    }
    if (!copied && typeof document !== "undefined") {
      try {
        const ta = document.createElement("textarea");
        ta.value = cmd;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        copied = document.execCommand("copy");
        ta.remove();
      } catch {
        copied = false;
      }
    }
    if (copied) {
      if (copiedDeployTimerRef.current !== null) {
        window.clearTimeout(copiedDeployTimerRef.current);
      }
      setCopiedDeployCmd(true);
      copiedDeployTimerRef.current = window.setTimeout(() => {
        copiedDeployTimerRef.current = null;
        setCopiedDeployCmd(false);
      }, 2200);
      pushToast(
        "Đã sao chép lệnh Deploy Bridge",
        cmd,
        "success"
      );
    } else {
      pushToast(
        "Không thể sao chép lệnh Deploy",
        cmd,
        "warning"
      );
    }
  }, [bridgeVersionDrift.deployCommand, pushToast]);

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
        vault: vaultHistory.vaultRef.current,
        actionLog: vaultHistory.actionLogRef.current,
        freezes: freezeEngine.freezesRef.current,
        devSnapshots: presetsTemplates.devSnapshotsRef.current,
      });
      if (!res.changed || cancelled) return;
      if (res.vaultChanged) {
        await vaultHistory.replaceVault(res.vault, true);
      }
      if (res.actionLogChanged) {
        await vaultHistory.replaceActionLog(res.actionLog, true);
      }
      if (res.freezesChanged) {
        await freezeEngine.replaceFreezes(res.freezes, true);
      }
      if (res.devSnapshotsChanged) {
        await presetsTemplates.persistDevSnapshots(res.devSnapshots);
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
    vaultHistory.replaceVault,
    vaultHistory.replaceActionLog,
    freezeEngine.replaceFreezes,
    presetsTemplates.persistDevSnapshots,
  ]);

  // Sync persisted Fortress Safety switches to Bridge whenever connected (deduped against direct toggles)
  useEffect(() => {
    if (!isConnected) {
      lastSyncedSafetyRef.current = null;
      return;
    }
    if (!settingsLoadedRef.current) return;
    const prev = lastSyncedSafetyRef.current;
    if (
      prev &&
      prev.connected &&
      prev.readOnlyMode === readOnlyMode &&
      prev.ramWritesDisabled === ramWritesDisabled
    ) {
      return;
    }
    lastSyncedSafetyRef.current = {
      connected: true,
      readOnlyMode,
      ramWritesDisabled,
    };
    void bridgeApi
      .setSafetySettings({ readOnlyMode, ramWritesDisabled })
      .catch(() => null);
  }, [isConnected, readOnlyMode, ramWritesDisabled]);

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
            : mode.type === "ca_to_rca"
            ? "Đồng bộ CA = RCA"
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
                `Đang ghi trực tiếp ${ramEligibleTargets.length} ${targetNoun}...`
              );
              setMassProgress({
                active: true,
                current: 1,
                total: targets.length,
                label: `Ghi trực tiếp · ${ramEligibleTargets.length} ${targetNoun}`,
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
                  const nothingNotice = getNothingToClearNotice(actionName, actionRes, target.name);
                  if (nothingNotice) {
                    reporter?.setItemStatus(
                      confirmId,
                      "skipped",
                      nothingNotice.shortReason
                    );
                    continue;
                  }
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
                  mode.type === "ca_to_rca" ||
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
              } else if (mode.type === "ca_to_rca") {
                // Same rule as the editor's "CA = RCA" button: CA follows FM27's Recommended CA,
                // PA is raised to match when it would otherwise sit below the new CA.
                const rcaField = liveEntity.fields.find((f) => isRecommendedCaField(f));
                const caField = liveEntity.fields.find(
                  (f) => !f.isReadOnly && isCurrentAbilityField(f) && !isRecommendedCaField(f)
                );
                const paField = liveEntity.fields.find(
                  (f) => !f.isReadOnly && isPotentialAbilityField(f)
                );
                const rca = rcaField ? parseInt(rcaField.value || "0", 10) || 0 : 0;
                if (caField && rca > 0) {
                  const targetCa = Math.max(1, Math.min(200, rca));
                  if (String(targetCa) !== caField.value) {
                    edits.push({ field: caField, value: String(targetCa) });
                  }
                  if (paField) {
                    const curPa = parseInt(paField.value || "0", 10) || 0;
                    const dynCeiling = getDynamicPaCeiling(curPa);
                    if (
                      (curPa > 0 && curPa < targetCa) ||
                      (dynCeiling !== null && targetCa > dynCeiling)
                    ) {
                      edits.push({ field: paField, value: String(targetCa) });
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
            const actionName =
              mode.type === "heal_injuries"
                ? "PlayerRemoveAllInjuries"
                : "PlayerRemoveAllBans";
            const actionLabel =
              mode.type === "heal_injuries"
                ? `Chữa chấn thương hàng loạt (${succeededTargets} cầu thủ)`
                : `Gỡ án treo giò hàng loạt (${succeededTargets} cầu thủ)`;
            await appendActionLog({
              idPrefix: "mass",
              action: actionName,
              label: actionLabel,
              target: "ref",
              entityName: `${succeededTargets} ${targetNoun}`,
            });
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
          : mode.type === "ca_to_rca"
          ? "Đồng bộ CA = RCA"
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

        if (mode.type === "ca_to_rca") {
          const caNow = sp?.ca;
          return {
            id,
            label: t.name,
            subLabel,
            beforeDisplay: caNow ? `CA ${caNow}` : "CA hiện tại",
            afterDisplay: "CA = RCA",
            deltaTone: "neutral",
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
          if (!res.ok) {
            const nothingNotice = getNothingToClearNotice(action, res, player.name);
            if (nothingNotice) {
              pushToast(nothingNotice.title, nothingNotice.detail, "info");
              void refreshClubAudit(true);
              return;
            }
            throw new Error(res.error || "Action failed");
          }

          const cleanLabel = label.replace(/^Đã\s+/i, "").trim();
          const doneLabel = cleanLabel
            ? `Đã ${cleanLabel.charAt(0).toLowerCase()}${cleanLabel.slice(1)}`
            : label;

          await appendActionLog({
            idPrefix: "act",
            action,
            label: cleanLabel || label,
            target: "ref",
            entityName: player.name || player.refKey,
            entityUid: player.uid > 0 ? player.uid : undefined,
          });

          bumpCompareCache();
          pushToast(doneLabel, player.name, "success");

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
          "Chữa chấn thương",
          targetPlayer
        );
        return;
      }
      if (action === "remove_ban") {
        await runPlayerDirectAction(
          "PlayerRemoveAllBans",
          "Gỡ án treo giò",
          targetPlayer
        );
        return;
      }
      if (action === "clear_unhappiness") {
        await runPlayerDirectAction(
          "PlayerRemoveAllUnhappiness",
          "Xóa bất mãn",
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
      let directNotNeeded = 0;
      const startSaveGuid = getActiveSaveGuid();

      if (directItems.length > 0) {
        await runExclusiveBridgeJob(async () => {
          const newEntries: AppendActionLogInput[] = [];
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
              if (!res.ok && isNothingToClearResponse(item.actionName, res)) {
                directNotNeeded += 1;
                completed += 1;
                onProgress?.(completed, totalSteps, `${item.label} · ${item.issue.playerName}`);
                continue;
              }
              if (!res.ok) throw new Error(res.error || "Action failed");

              directSucceeded += 1;
              newEntries.push({
                idPrefix: "act",
                action: item.actionName,
                label: item.label,
                target: "ref",
                entityName: item.issue.playerName || item.issue.playerRefKey,
                entityUid: item.issue.playerUid > 0 ? item.issue.playerUid : undefined,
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
            await appendActionLogEntries(newEntries);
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
        if (directNotNeeded > 0) {
          pushToast(
            `${directNotNeeded} cầu thủ không có bất mãn để xóa`,
            "FM27 xác nhận các cầu thủ này không bất mãn, nên không cần xử lý.",
            "info"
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
                `Đang tối ưu 5★ trực tiếp trong game (${ramCoachGroups.length} HLV)...`
              );
              setMassProgress({
                active: true,
                current: 1,
                total: coachGroups.length,
                label: `Ghi trực tiếp · ${ramCoachGroups.length} HLV`,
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
                          `Đã ghi ${vaultEdits.length} chỉ số`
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
                    `Đã ghi ${priorRamWritten} chỉ số`
                  );
                } else {
                  alreadyMaxedCoaches += 1;
                  reporter?.setItemStatus(coachKey, "skipped", "Không tìm thấy chỉ số cần ghi");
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
                    `Đã ghi ${combinedSaved} chỉ số`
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
          const refreshedStaff = await refreshStaff(true);
          refreshStatus();

          const checked =
            refreshedStaff && !abortedSaveSwitch && !abortedConnection &&
            (!startSaveGuid || getActiveSaveGuid() === startSaveGuid)
              ? coachGroups.flatMap(({ coach, categoryIds }) => {
                  const updated = refreshedStaff.find((member) =>
                    coach.uid > 0 ? member.uid === coach.uid : member.refKey === coach.refKey
                  );
                  const attrs = updated?.coaching;
                  return attrs ? categoryIds.map((id) => calcCoachCategoryStars(attrs, id).stars) : [];
                })
              : [];
          const recheckText = checked.length > 0
            ? ` · Tính lại từ chỉ số đã đọc: ${checked.filter((stars) => stars >= 5).length}/${checked.length} mục 5★ dự kiến.`
            : " · Chưa đọc lại được chỉ số sau khi ghi.";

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
                ? `Đã nâng chỉ số ${singleCoachName}`
                : `Đã nâng chỉ số cho ${boostedCoaches}/${coachGroups.length} HLV`,
              (isSingle && singleCategoryLabel
                ? `${singleCategoryLabel} · Cập nhật ${totalFieldsWritten} chỉ số (đã lưu Kho gốc).`
                : `Cập nhật ${totalFieldsWritten} chỉ số huấn luyện và DDM · Đã lưu Kho gốc.`) + recheckText,
              "success"
            );
          } else if (totalFieldsWritten > 0) {
            pushToast(
              `Đã nâng chỉ số ${boostedCoaches}/${coachGroups.length} HLV (có lỗi một phần)`,
              `Cập nhật ${totalFieldsWritten} chỉ số${
                failedCoaches > 0 ? ` · ${failedCoaches} HLV lỗi` : ""
              }${lastErrorMsg ? ` · ${lastErrorMsg}` : ""}${recheckText}`,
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
                ? `${singleCoachName}: không có chỉ số nào được thay đổi`
                : "Không có chỉ số nào được thay đổi ở các HLV đã chọn",
              `Đã rà soát các trường huấn luyện và DDM có thể ghi.${recheckText}`,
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
      if (readOnlyModeRef.current) {
        pushToast("Chế độ Chỉ Đọc đang bật", "Tắt Chế độ Chỉ Đọc để nâng chỉ số HLV.", "warning");
        return Promise.resolve();
      }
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
      const initialSaveGuid = getActiveSaveGuid();
      const items: ChangeConfirmItem[] = coachGroups.map(
        ([key, { coach, categoryIds }]) => {
          const catLabels = categoryIds
            .map((cid) => COACH_CATEGORY_BY_ID[cid]?.label || cid)
            .join(", ");
          const changes = getCoachUpgradePreview(coach, categoryIds);
          const attrs = coach.coaching;
          const lowestStars = attrs
            ? Math.min(...categoryIds.map((id) => calcCoachCategoryStars(attrs, id).stars))
            : undefined;
          return {
            id: key,
            label: `${coach.name} · ${catLabels}`,
            subLabel: changes.join(" · ") || "Các chỉ số liên quan đang ở mức 20/20",
            beforeDisplay: lowestStars === undefined ? "Chưa có dữ liệu" : `${lowestStars}★ dự kiến`,
            afterDisplay: "5★ mục tiêu",
            deltaText: `${changes.length} chỉ số`,
            deltaTone: changes.length > 0 ? "positive" : "neutral",
          };
        }
      );

      return new Promise<void>((resolve) => {
        setChangeConfirm({
          eyebrow: "Xác nhận thay đổi",
          modeBadge: "Tối ưu HLV 5★",
          title: singleCategoryLabel
            ? `Nâng chỉ số · ${singleCategoryLabel}`
            : `Nâng chỉ số cho ${coachGroups.length} HLV`,
          subtitle:
            "Đưa các chỉ số huấn luyện và tinh thần liên quan lên 20. Studio lưu Kho gốc và tính lại điểm dự kiến sau khi ghi.",
          note: "Đối chiếu tải và số sao thực tế trong màn Phân công HLV của FM27 sau khi nâng.",
          items,
          onCancel: () => resolve(),
          onConfirm: async (selectedIds, reporter) => {
            try {
              if (initialSaveGuid > 0 && getActiveSaveGuid() !== initialSaveGuid) {
                for (const id of selectedIds) reporter.setItemStatus(id, "error", "Đã chuyển file save");
                return;
              }
              const chosenSet = new Set(selectedIds);
              const chosenAssignments = assignments.filter((a) =>
                chosenSet.has(a.coach.refKey || `uid:${a.coach.uid}`)
              );
              if (chosenAssignments.length > 0) {
                await runOptimizeCoachAssignments(chosenAssignments, singleCategoryLabel, reporter);
              }
            } finally {
              resolve();
            }
          },
        });
      });
    },
    [getActiveSaveGuid, pushToast, runOptimizeCoachAssignments]
  );

  const handleOptimizeCoach = useCallback(
    async (coach: StaffMember, categoryIds: readonly CoachingCategoryId[]) => {
      const catLabel = categoryIds.length === 1
        ? COACH_CATEGORY_BY_ID[categoryIds[0]]?.label
        : undefined;
      await requestOptimizeCoachesWithConfirm(
        categoryIds.map((categoryId) => ({ coach, categoryId })),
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

  const handleAutoAssignCoaches = useCallback((): Promise<boolean> => {
    const initial = statusRef.current;
    const club = initial?.club;
    const managerUid = initial?.manager?.uid;
    const saveGuid = initial?.saveGuid;
    if (readOnlyModeRef.current || initial?.safety?.readOnlyMode) {
      pushToast("Chế độ Chỉ Đọc đang bật", "Tắt Chế độ Chỉ Đọc để gửi yêu cầu phân công.", "warning");
      return Promise.resolve(false);
    }
    if (!initial?.ready || !club?.uid || !managerUid || !saveGuid) {
      pushToast("Chưa xác định được đội đang quản lý", "Kết nối FM27 và nạp save trước khi phân công.", "warning");
      return Promise.resolve(false);
    }
    if (massEditingRef.current) return Promise.resolve(false);

    return new Promise<boolean>((resolve) => {
      setChangeConfirm({
        eyebrow: "Phân công HLV",
        title: "Yêu cầu trợ lý FM27 phân công HLV",
        subtitle: "Trợ lý trong game có thể thay đổi bảng phân công hiện tại theo phương án của FM27.",
        confirmLabel: "Gửi yêu cầu",
        items: [{
          id: "assign-coaches",
          label: club.name,
          beforeDisplay: "Phân công hiện tại",
          afterDisplay: "Trợ lý FM27",
        }],
        onCancel: () => resolve(false),
        onConfirm: async (selectedIds) => {
          let dispatched = false;
          try {
            if (!selectedIds.includes("assign-coaches")) return;
            dispatched = await runExclusiveBridgeJob(async () => {
              const current = await bridgeApi.getStatus();
              if (readOnlyModeRef.current || current.safety?.readOnlyMode) {
                throw new Error("Chế độ Chỉ Đọc đang bật.");
              }
              if (!current.ready || current.saveGuid !== saveGuid ||
                  current.manager?.uid !== managerUid || current.club?.uid !== club.uid) {
                throw new Error("Save hoặc đội đang quản lý đã thay đổi. Mở lại bảng phân công rồi thử lại.");
              }
              const result = await bridgeApi.runInteractionAction({ op: "auto_assign_coaches" });
              if (!result.ok) throw new Error(result.error || "FM27 từ chối yêu cầu.");
              pushToast("Đã gửi yêu cầu phân công", "Mở bảng Phân công HLV trong FM27 để kiểm tra tải và điểm sau khi trợ lý xếp lại.", "info");
              return true;
            });
          } catch (err) {
            pushToast("Không gửi được yêu cầu phân công", err instanceof Error ? err.message : String(err), "error");
          } finally {
            resolve(dispatched);
          }
        },
      });
    });
  }, [pushToast, runExclusiveBridgeJob]);

  /** Applies a coach × category matrix in FM27 after confirmation. Resolves true when every change was sent. */
  const handleApplyCoachMatrix = useCallback((params: {
    title: string;
    changes: CoachAssignmentChange[];
    catgById: Partial<Record<CoachTableCategoryId, number>>;
    staff: StaffMember[];
  }): Promise<boolean> => {
    const initial = statusRef.current;
    const club = initial?.club;
    const saveGuid = initial?.saveGuid;
    if (readOnlyModeRef.current || initial?.safety?.readOnlyMode) {
      pushToast("Chế độ Chỉ Đọc đang bật", "Tắt Chế độ Chỉ Đọc để thay đổi phân công HLV.", "warning");
      return Promise.resolve(false);
    }
    if (!initial?.ready || !club?.uid || !saveGuid || massEditingRef.current) return Promise.resolve(false);
    if (params.changes.length === 0) {
      pushToast("Phân công đã đúng phương án", "Không có thay đổi nào cần gửi sang FM27.", "info");
      return Promise.resolve(false);
    }
    const nameOf = (uid: number) => params.staff.find((m) => m.uid === uid)?.name ?? `#${uid}`;
    const items: ChangeConfirmItem[] = COACH_TABLE_CATEGORY_IDS.flatMap((categoryId) => {
      const changes = params.changes.filter((c) => c.categoryId === categoryId);
      if (changes.length === 0) return [];
      const added = changes.filter((c) => c.assign).map((c) => nameOf(c.uid));
      const removed = changes.filter((c) => !c.assign).map((c) => nameOf(c.uid));
      return [{
        id: categoryId,
        label: COACH_TABLE_CATEGORY_LABELS[categoryId],
        beforeDisplay: removed.length ? `Bỏ: ${removed.join(", ")}` : "Giữ nguyên",
        afterDisplay: added.length ? `Thêm: ${added.join(", ")}` : "Không thêm",
      }];
    });

    return new Promise<boolean>((resolve) => {
      setChangeConfirm({
        eyebrow: "Phân công HLV",
        title: params.title,
        subtitle: "Studio sẽ gửi từng thay đổi sang bảng Phân công HLV của FM27, rồi đọc lại tải và điểm thực tế.",
        confirmLabel: "Áp dụng vào FM27",
        items,
        onCancel: () => resolve(false),
        onConfirm: async (selectedIds) => {
          let allSent = false;
          try {
            const chosen = params.changes.filter((c) => selectedIds.includes(c.categoryId));
            if (chosen.length === 0) return;
            allSent = await runExclusiveBridgeJob(async () => {
              const current = await bridgeApi.getStatus();
              if (!current.ready || current.saveGuid !== saveGuid || current.club?.uid !== club.uid) {
                throw new Error("Save hoặc đội đang quản lý đã thay đổi. Mở lại bảng phân công rồi thử lại.");
              }
              let failed = 0;
              for (const change of chosen) {
                const coach = params.staff.find((m) => m.uid === change.uid);
                const catg = params.catgById[change.categoryId];
                if (!coach?.refKey || catg === undefined) { failed += 1; continue; }
                const res = await bridgeApi.setCoachAssignment(coach.refKey, catg, change.assign);
                if (!res.ok) failed += 1;
              }
              await appendActionLog({
                idPrefix: "act",
                action: "coach_assignment",
                label: `${params.title} (${chosen.length - failed}/${chosen.length} thay đổi)`,
                target: "team",
                entityName: club.name,
              });
              if (failed > 0) {
                pushToast("Một số thay đổi chưa gửi được", `${failed}/${chosen.length} thay đổi bị FM27 từ chối.`, "warning");
              } else {
                pushToast("Đã cập nhật phân công HLV", `Đã gửi ${chosen.length} thay đổi. Studio đang đọc lại tải và điểm từ FM27.`, "success");
              }
              return failed === 0;
            });
          } catch (err) {
            pushToast("Không cập nhật được phân công", err instanceof Error ? err.message : String(err), "error");
          } finally {
            resolve(allSent);
          }
        },
      });
    });
  }, [appendActionLog, pushToast, runExclusiveBridgeJob]);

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

  const handleSelectWeightProfile = useCallback((id: string | null) => {
    const normalized = id && id.trim() ? id.trim() : null;
    setActiveWeightProfileId(normalized);
    try {
      if (normalized) {
        window.localStorage.setItem("fm27_active_role_weight_id", normalized);
      } else {
        window.localStorage.removeItem("fm27_active_role_weight_id");
      }
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const handleSaveWeightProfile = useCallback(
    (profile: CustomWeightProfile) => {
      setCustomWeightProfiles((prev) => {
        const idx = prev.findIndex((p) => p.id === profile.id);
        const next =
          idx >= 0
            ? prev.map((p, i) => (i === idx ? profile : p))
            : [profile, ...prev];
        void desktopApi
          .saveStudioStore("role_weights.json", next)
          .catch(() => {});
        return next;
      });
      pushToast(
        "Đã lưu bộ trọng số Role",
        `Hồ sơ "${profile.name}" đã được lưu.`,
        "success"
      );
    },
    [pushToast]
  );

  const handleDeleteWeightProfile = useCallback(
    (id: string) => {
      setCustomWeightProfiles((prev) => {
        const next = prev.filter((p) => p.id !== id);
        void desktopApi
          .saveStudioStore("role_weights.json", next)
          .catch(() => {});
        return next;
      });
      if (activeWeightProfileId === id) {
        handleSelectWeightProfile(null);
      }
      pushToast("Đã xóa bộ trọng số Role", undefined, "info");
    },
    [activeWeightProfileId, handleSelectWeightProfile, pushToast]
  );

  const enterScoutOverlay = useCallback(() => {
    if (hudModeRef.current) {
      hudModeRef.current = false;
      setHudMode(false);
    }
    if (scoutOverlayOpenRef.current) return;
    scoutOverlayOpenRef.current = true;
    setScoutOverlayOpen(true);
    setSpotlightOpen(false);
    setThemeMenuOpen(false);
    void desktopApi
      .setHudWindowMode(true, alwaysOnTopRef.current, {
        width: 430,
        height: 224,
      })
      .catch(() => {});
  }, []);

  const exitScoutOverlay = useCallback(() => {
    if (!scoutOverlayOpenRef.current) return;
    scoutOverlayOpenRef.current = false;
    setScoutOverlayOpen(false);
    void desktopApi
      .setHudWindowMode(false, alwaysOnTopRef.current)
      .catch(() => {});
  }, []);

  const toggleScoutOverlay = useCallback(() => {
    if (scoutOverlayOpenRef.current) {
      exitScoutOverlay();
    } else {
      enterScoutOverlay();
    }
  }, [enterScoutOverlay, exitScoutOverlay]);

  const handleToggleHudMode = useCallback(
    (forceNext?: boolean) => {
      const next = forceNext !== undefined ? forceNext : !hudModeRef.current;
      if (next === hudModeRef.current) return;
      if (next && scoutOverlayOpenRef.current) {
        scoutOverlayOpenRef.current = false;
        setScoutOverlayOpen(false);
      }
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

  const [reloadingAll, setReloadingAll] = useState(false);
  const [collapsedNavGroups, setCollapsedNavGroups] = useState<string[]>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY) ?? "[]");
      return Array.isArray(raw) ? raw.filter((t): t is string => typeof t === "string") : [];
    } catch {
      return [];
    }
  });
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  /** Hover tooltip for the icon-only (collapsed) sidebar. */
  const [navTip, setNavTip] = useState<{ label: string; x: number; y: number } | null>(null);
  const showNavTip = (e: React.MouseEvent<HTMLElement>, label: string) => {
    const r = e.currentTarget.getBoundingClientRect();
    setNavTip({ label, x: r.right + 8, y: r.top + r.height / 2 });
  };
  const navTipHandlers = (label: string) =>
    sidebarCollapsed
      ? {
          onMouseEnter: (e: React.MouseEvent<HTMLElement>) => showNavTip(e, label),
          onMouseLeave: () => setNavTip(null),
          onFocus: (e: React.FocusEvent<HTMLElement>) => {
            const r = e.currentTarget.getBoundingClientRect();
            setNavTip({ label, x: r.right + 8, y: r.top + r.height / 2 });
          },
          onBlur: () => setNavTip(null),
        }
      : {};
  const toggleSidebar = useCallback(() => {
    setNavTip(null);
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // Storage may be unavailable; the toggle still works for this session.
      }
      return next;
    });
  }, []);
  const [viewReloadNonce, setViewReloadNonce] = useState(0);
  const reloadingAllRef = useRef(false);

  /** Re-reads everything shown in Studio and remounts the active view so its own data reloads. */
  const handleReloadAll = useCallback(async () => {
    if (reloadingAllRef.current) return;
    reloadingAllRef.current = true;
    setReloadingAll(true);
    try {
      if (!statusRef.current?.ready) {
        await syncConnectionState(true);
        return;
      }
      const prevGuid = lastSaveGuidRef.current;
      const s = await syncConnectionState(false);
      // A different save is fully reset by syncConnectionState itself.
      if (!s?.ready || (s.saveGuid && s.saveGuid !== prevGuid)) return;
      const scope = activeTeamScopeRef.current;
      await Promise.allSettled([
        refreshTeams(true),
        scope.scope === "staff" ? refreshStaff(true) : refreshSquad(scope),
        refreshFirstTeamSquadBackground(),
        refreshClubAudit(true),
        refreshOpenEntityIfDirty({ force: true }),
      ]);
      setViewReloadNonce((n) => n + 1);
      pushToast("Đã tải lại dữ liệu", "Đã đọc lại đội hình, ban huấn luyện, CLB và hồ sơ đang mở từ FM27.", "success");
    } finally {
      reloadingAllRef.current = false;
      setReloadingAll(false);
    }
  }, [
    pushToast,
    refreshClubAudit,
    refreshFirstTeamSquadBackground,
    refreshOpenEntityIfDirty,
    refreshSquad,
    refreshStaff,
    refreshTeams,
    syncConnectionState,
  ]);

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
  // 7. Global Keyboard Shortcuts (Ctrl+K, Ctrl+/, ?, Ctrl+S, Ctrl+Z, Ctrl+Shift+V, Ctrl+Shift+H, Esc)
  // =========================================================================

  useGlobalShortcuts({
    enabled: onboardingOpen || !appUpdater.dialogOpen,
    spotlightOpen,
    shortcutsModalOpen,
    changeConfirmOpen:
      Boolean(changeConfirm) || injuryDictState.open || roleWeightModalOpen,
    hudMode,
    scoutOverlayOpen,
    activeTab: tab,
    instantMode,
    draftCount: Object.keys(drafts).length,
    undoCount: draftUndoStack.length,
    isBusy: applying,
    onToggleSpotlight: () => setSpotlightOpen((o) => !o),
    onCloseSpotlight: () => setSpotlightOpen(false),
    onToggleShortcutsModal: () => setShortcutsModalOpen((o) => !o),
    onCloseShortcutsModal: () => setShortcutsModalOpen(false),
    onToggleHudMode: handleToggleHudMode,
    onReloadData: () => void handleReloadAll(),
    onToggleSidebar: toggleSidebar,
    onToggleScoutOverlay: toggleScoutOverlay,
    onExitScoutOverlay: exitScoutOverlay,
    onLoadViewed: () => {
      void handleLoadViewed();
    },
    onApplyDrafts: () => {
      void handleApplyBatch();
    },
    onUndoDraft: handleUndoDraft,
  });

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
    freezeEngine.setInMatchSynced(matchActive);
    return res;
  }, [freezeEngine.setInMatchSynced]);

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

  type NavItem = {
    id: NavTab;
    label: string;
    icon: React.ElementType;
    badge?: string;
    pulse?: boolean;
  };

  const navGroups: Array<{ title: string; items: NavItem[] }> = [
    {
      title: "Tổng quan",
      items: [
        { id: "dashboard", label: "Tổng quan", icon: LayoutDashboard },
        { id: "chronicle", label: "Sự nghiệp & Kỷ niệm", icon: Trophy },
      ],
    },
    {
      title: "Đội bóng",
      items: [
        {
          id: "squad",
          label: "Đội hình",
          icon: Users,
          badge: dashboardSquad.length ? String(dashboardSquad.length) : undefined,
        },
        { id: "training", label: "Tập luyện & Mentoring", icon: GraduationCap },
        { id: "dynamics", label: "Phòng thay đồ", icon: HeartHandshake },
        { id: "club", label: "Câu lạc bộ", icon: Building2 },
        { id: "finances", label: "Radar Tài chính", icon: Wallet },
        { id: "manager", label: "HLV của bạn", icon: User },
      ],
    },
    {
      title: "Thi đấu",
      items: [
        { id: "tactics", label: "Chiến thuật & Best XI", icon: ClipboardList },
        { id: "fixtures", label: "Lịch & Xoay tua", icon: CalendarRange },
        {
          id: "autosim",
          label: "Auto-Sim / Tự động",
          icon: Bot,
          badge:
            autoSimStatus === "waiting_user"
              ? "CHỜ"
              : autoSimRunning
              ? "LIVE"
              : undefined,
          pulse: autoSimRunning || autoSimStatus === "waiting_user",
        },
        { id: "inbox", label: "Hộp thư & Hội thoại", icon: Inbox },
        { id: "opposition", label: "Soi đối thủ", icon: Crosshair },
        { id: "livematch", label: "Trực tiếp Trận đấu", icon: Radio },
        { id: "datahub", label: "Data Hub xG", icon: BarChart3 },
      ],
    },
    {
      title: "Chuyển nhượng & Dữ liệu",
      items: [
        { id: "bargains", label: "Săn Hàng Hời", icon: Gem },
        { id: "intel", label: "Radar Tình báo SI", icon: Radar },
        { id: "database", label: "Database", icon: Database },
        { id: "compare", label: "So sánh", icon: GitCompareArrows },
      ],
    },
    {
      title: "Chỉnh sửa",
      items: [
        {
          id: "editor",
          label: "Trình sửa",
          icon: SlidersHorizontal,
          badge: draftCount > 0 ? String(draftCount) : undefined,
        },
        { id: "actions", label: "1-Click Cheats", icon: Zap },
        { id: "sandbox", label: "Xưởng Huyền thoại", icon: Wand2 },
        {
          id: "vault",
          label: "Kho gốc & Đóng băng",
          icon: ArchiveRestore,
          badge:
            activeVaultCount + activeFreezeCount > 0
              ? String(activeVaultCount + activeFreezeCount)
              : undefined,
          pulse: freezeAutoEnabled && activeFreezeCount > 0 && !autoFreezePause.paused,
        },
      ],
    },
  ];

  const allNav = navGroups.flatMap((group) => group.items);

  const toggleNavGroup = (title: string) => {
    setCollapsedNavGroups((prev) => {
      const next = prev.includes(title) ? prev.filter((t) => t !== title) : [...prev, title];
      try {
        localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Storage may be unavailable; collapsing still works for this session.
      }
      return next;
    });
  };

  const renderNavBtn = (item: {
    id: NavTab;
    label: string;
    icon: React.ElementType;
    badge?: string;
    pulse?: boolean;
  }) => {
    const Icon = item.icon;
    const active = tab === item.id;
    const locked = gameLocked && !OFFLINE_NAV_TABS.has(item.id);
    const tipLabel = locked
      ? `${item.label} — cần mở FM27 & nạp Save`
      : item.badge
      ? `${item.label} (${item.badge})`
      : item.label;
    return (
      <button
        key={item.id}
        type="button"
        aria-disabled={locked || undefined}
        onClick={() => {
          if (locked) return;
          setNavTip(null);
          handleNavigate(item.id);
        }}
        aria-label={sidebarCollapsed ? item.label : undefined}
        title={locked && !sidebarCollapsed ? "Cần mở FM27 và nạp Save để dùng mục này" : undefined}
        {...navTipHandlers(tipLabel)}
        className={`relative w-full h-8 flex items-center justify-between px-2.5 rounded-lg text-[12.5px] font-medium whitespace-nowrap overflow-hidden transition-colors ${
          locked
            ? "ink-muted opacity-45 cursor-not-allowed"
            : active
            ? "surface-elevated ink-primary font-semibold cursor-pointer"
            : "ink-secondary hover:bg-[var(--bg-row-hover)] hover:text-[var(--ink-primary)] cursor-pointer"
        }`}
      >
        <span className="inline-flex items-center gap-2.5 min-w-0">
          <Icon
            className={`w-[14.5px] h-[14.5px] shrink-0 ${
              active ? "text-accent" : "opacity-75"
            } ${item.pulse ? "animate-pulse text-sky-400" : ""}`}
          />
          <span
            className={`truncate transition-opacity duration-200 ${sidebarCollapsed ? "opacity-0" : "opacity-100"}`}
          >
            {item.label}
          </span>
        </span>
        {item.badge && sidebarCollapsed && (
          <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-accent" />
        )}
        {item.badge && !sidebarCollapsed && (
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
      {!onboardingOpen && !appUpdater.dialogOpen && appUpdater.notice?.kind === "ready" && (
        <AppUpdateNotice
          version={appUpdater.notice.version}
          onOpenDetails={() => void appUpdater.checkForUpdate()}
          onDismiss={appUpdater.dismiss}
        />
      )}
      {!onboardingOpen && appUpdater.dialogOpen && appUpdater.notice && (
        <AppUpdateDialog
          notice={appUpdater.notice}
          fmProcessRunning={fmProcessRunning}
          onCheck={() => void appUpdater.checkForUpdate()}
          onInstall={() => void appUpdater.install()}
          onOpenReleases={() => void appUpdater.openReleases()}
          onDismiss={appUpdater.dismiss}
        />
      )}
      {!onboardingOpen && !appUpdater.notice && bridgeSync.notice && (
        <BridgeSyncNotice
          notice={bridgeSync.notice}
          canSaveAndQuit={isConnected && isReady}
          onSaveAndCloseThenSync={closeForBridgeSync}
          onInstallBepInEx={installBepInEx}
          onRetrySync={() =>
            void (bridgeSync.status?.state === "needs_bepinex" && installBepInEx
              ? installBepInEx()
              : bridgeSync.syncNow())
          }
          onPickGameFolder={() => void bridgeSync.pickGameFolderAndSync()}
          onLaunchGame={isWindows ? () => void handleLaunchGame() : undefined}
          onDismiss={bridgeSync.dismissNotice}
        />
      )}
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

  const refreshFmProcessState = useCallback(async () => {
    const info = await desktopApi.getGameLaunchStatus();
    if (info) {
      setFmProcessRunning(Boolean(info.isRunning));
    }
  }, []);
  refreshFmProcessStateRef.current = refreshFmProcessState;

  useEffect(() => {
    if (isConnected) {
      setFmProcessRunning(true);
      if (launchPollTimerRef.current !== null) {
        window.clearInterval(launchPollTimerRef.current);
        launchPollTimerRef.current = null;
      }
      return;
    }
    void refreshFmProcessState();
    const id = window.setInterval(() => {
      void refreshFmProcessState();
    }, 5000);
    return () => window.clearInterval(id);
  }, [isConnected, refreshFmProcessState]);

  useEffect(() => {
    return () => {
      if (titlebarInstantTimerRef.current !== null) {
        window.clearTimeout(titlebarInstantTimerRef.current);
      }
      if (launchPollTimerRef.current !== null) {
        window.clearInterval(launchPollTimerRef.current);
      }
    };
  }, []);

  const handleLoadLastSaveQuick = useCallback(async () => {
    if (quickSimBusy !== null) return;
    setQuickSimBusy("load_save");
    try {
      const res = await bridgeApi.simLoadLastSave();
      if (res.ok) {
        pushToast(
          "Đang nạp file Save gần nhất",
          res.summary || "FM27 đang mở save...",
          "info"
        );
        window.setTimeout(() => void syncConnectionState(true), 2500);
      } else {
        pushToast(
          "Không thể nạp Save",
          res.error || "Hãy mở save trực tiếp trong FM27.",
          "error"
        );
      }
    } catch (e) {
      pushToast(
        "Lỗi nạp Save",
        e instanceof Error ? e.message : String(e),
        "error"
      );
    } finally {
      setQuickSimBusy(null);
    }
  }, [bridgeSync, pushToast, quickSimBusy, syncConnectionState]);

  const handleLaunchGame = useCallback(async () => {
    if (quickSimBusy !== null) return;
    setQuickSimBusy("launch");
    try {
      await bridgeSync.ensureSyncedBeforeLaunch();
      const res = await desktopApi.launchFm27Game();
      if (res.alreadyRunning) {
        setFmProcessRunning(true);
        pushToast("FM27 đang chạy", res.message, "info");
      } else if (res.launched) {
        setFmProcessRunning(true);
        pushToast(
          "Đang khởi chạy FM27",
          res.args
            ? `${res.exePath} (${res.args})`
            : res.exePath || res.message,
          "success"
        );
        if (launchPollTimerRef.current !== null) {
          window.clearInterval(launchPollTimerRef.current);
        }
        let ticks = 0;
        launchPollTimerRef.current = window.setInterval(() => {
          ticks += 1;
          void syncConnectionState(true);
          if (ticks >= 16 && launchPollTimerRef.current !== null) {
            window.clearInterval(launchPollTimerRef.current);
            launchPollTimerRef.current = null;
          }
        }, 2500);
      } else {
        pushToast("Không thể mở FM27", res.message, "error");
      }
    } catch (e) {
      pushToast(
        "Không thể mở FM27",
        e instanceof Error ? e.message : String(e),
        "error"
      );
    } finally {
      setQuickSimBusy(null);
    }
  }, [bridgeSync, pushToast, quickSimBusy, syncConnectionState]);

  const handleConfirmSaveGame = useCallback(async () => {
    if (quickSimBusy !== null) return;
    setQuickSimBusy("save");
    try {
      const res = await bridgeApi.simSaveGame();
      setGameConfirmModal(null);
      if (res.ok) {
        setAutoSimSaving(true);
        pushToast(
          "Đang lưu game FM27",
          "FM27 đang ghi tiến trình vào file save hiện tại...",
          "success"
        );
        window.setTimeout(() => void syncConnectionState(false), 1800);
        window.setTimeout(() => void syncConnectionState(false), 5000);
      } else {
        pushToast(
          "Không thể lưu game",
          res.error || "FM27 từ chối thao tác lưu lúc này.",
          "error"
        );
      }
    } catch (e) {
      setGameConfirmModal(null);
      pushToast(
        "Lỗi lưu game",
        e instanceof Error ? e.message : String(e),
        "error"
      );
    } finally {
      setQuickSimBusy(null);
    }
  }, [bridgeSync, pushToast, quickSimBusy, syncConnectionState]);

  const handleConfirmQuitGame = useCallback(
    async (saveBeforeQuit: boolean) => {
      if (quickSimBusy !== null) return;
      setQuickSimBusy("quit");
      try {
        if (isConnected) {
          const res = await bridgeApi.simQuitGame({
            saveBeforeQuit,
            mode: "exit",
          });
          setGameConfirmModal(null);
          if (res.ok) {
            if (saveBeforeQuit) {
              setAutoSimSaving(true);
              pushToast(
                "Đang lưu & thoát FM27",
                "FM27 sẽ tự động thoát an toàn ngay sau khi lưu xong.",
                "info"
              );
              window.setTimeout(() => void syncConnectionState(false), 3000);
              window.setTimeout(() => {
                void syncConnectionState(false);
                void refreshFmProcessState();
              }, 8000);
            } else {
              pushToast(
                "Đang thoát FM27",
                "Đã gửi lệnh thoát game an toàn.",
                "info"
              );
              window.setTimeout(async () => {
                await syncConnectionState(false);
                await refreshFmProcessState();
              }, 1800);
            }
          } else if (saveBeforeQuit) {
            pushToast(
              "Không thể lưu trước khi thoát",
              res.error || "Đã giữ nguyên game để bảo vệ dữ liệu chưa lưu.",
              "error"
            );
          } else {
            // Native quit rejected without save requested -> try OS WM_CLOSE fallback
            const closed = await desktopApi.closeFm27Game(false).catch(() => null);
            if (closed?.ok) {
              setFmProcessRunning(false);
              pushToast("Đã đóng FM27", closed.message, "info");
              window.setTimeout(() => void syncConnectionState(false), 800);
            } else {
              pushToast(
                "Không thể thoát game",
                closed?.message || res.error || "Hãy kiểm tra cửa sổ FM27.",
                "error"
              );
            }
          }
        } else {
          const closed = await desktopApi.closeFm27Game(true);
          setGameConfirmModal(null);
          if (closed.ok) {
            setFmProcessRunning(false);
            pushToast("Đã đóng FM27", closed.message, "info");
          } else {
            pushToast("Không thể đóng FM27", closed.message, "error");
          }
          void refreshFmProcessState();
        }
      } catch (e) {
        setGameConfirmModal(null);
        pushToast(
          "Lỗi thoát game",
          e instanceof Error ? e.message : String(e),
          "error"
        );
      } finally {
        setQuickSimBusy(null);
      }
    },
    [isConnected, pushToast, quickSimBusy, refreshFmProcessState, syncConnectionState]
  );

  const handleTopbarAutoClick = useCallback(
    async (e?: React.MouseEvent) => {
      if (e?.shiftKey) {
        handleNavigate("autosim");
        return;
      }
      if (autoSimStatus === "waiting_user") {
        handleNavigate("autosim");
        return;
      }
      if (quickSimBusy !== null) return;

      if (autoSimRunning) {
        setQuickSimBusy("auto");
        try {
          const res = await bridgeApi.simAutoPilotStop(true);
          if (res.ok) {
            autoSimRunningRef.current = false;
            setAutoSimRunning(false);
            setAutoSimStatus("stopped");
            pushToast("Đã dừng Auto-Pilot", "Auto-Sim đã dừng theo yêu cầu.", "info");
            window.setTimeout(() => void syncConnectionState(false), 450);
          } else {
            pushToast(
              "Không thể dừng Auto-Pilot",
              res.error || "Hãy kiểm tra tab Auto-Sim.",
              "error"
            );
          }
        } catch (err) {
          pushToast(
            "Lỗi dừng Auto-Pilot",
            err instanceof Error ? err.message : String(err),
            "error"
          );
        } finally {
          setQuickSimBusy(null);
        }
        return;
      }

      try {
        const saved = await desktopApi
          .loadStudioStore<Partial<typeof DEFAULT_AUTO_SIM_CONFIG>>(
            "autosim.json",
            DEFAULT_AUTO_SIM_CONFIG
          )
          .catch(() => DEFAULT_AUTO_SIM_CONFIG);
        const prep = prepareAutoPilotStartPayload(saved, status?.gameDate);
        if (!prep.ok) {
          handleNavigate("autosim");
          pushToast("Cần chọn mục tiêu Auto-Sim", prep.error, "warning");
          return;
        }
        setAutoConfirmPayload({ payload: prep.payload, summary: prep.summary });
      } catch (err) {
        pushToast(
          "Lỗi đọc cấu hình Auto-Pilot",
          err instanceof Error ? err.message : String(err),
          "error"
        );
      }
    },
    [
      autoSimRunning,
      autoSimStatus,
      handleNavigate,
      pushToast,
      quickSimBusy,
      status?.gameDate,
      syncConnectionState,
    ]
  );

  const handleConfirmStartAutoPilot = useCallback(async () => {
    if (!autoConfirmPayload || quickSimBusy !== null) return;
    const { payload, summary } = autoConfirmPayload;
    setQuickSimBusy("auto");
    try {
      const res = await bridgeApi.simAutoPilotStart(payload);
      setAutoConfirmPayload(null);
      if (res.ok) {
        autoSimRunningRef.current = true;
        setAutoSimRunning(true);
        setAutoSimStatus("running");
        pushToast(
          payload.mode === "holiday"
            ? "Đã kích hoạt Go on Holiday"
            : "Auto-Pilot đã khởi chạy!",
          summary,
          "success"
        );
        window.setTimeout(() => void syncConnectionState(false), 600);
      } else {
        pushToast(
          "Không thể khởi chạy Auto-Pilot",
          res.error || "Hãy kiểm tra trạng thái trong FM27.",
          "error"
        );
      }
    } catch (err) {
      setAutoConfirmPayload(null);
      pushToast(
        "Lỗi khởi chạy Auto-Pilot",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setQuickSimBusy(null);
    }
  }, [autoConfirmPayload, pushToast, quickSimBusy, syncConnectionState]);

  const runConfiguredInstantResult = useCallback(async () => {
    const saved = await desktopApi
      .loadStudioStore<Partial<typeof DEFAULT_AUTO_SIM_CONFIG>>(
        "autosim.json",
        DEFAULT_AUTO_SIM_CONFIG
      )
      .catch(() => DEFAULT_AUTO_SIM_CONFIG);
    const cfg = sanitizeAutoSimConfig(saved);
    const res = await bridgeApi.simInstantResult({
      lineupStrategy: cfg.lineupStrategy,
      matchPlanIndex: cfg.matchPlanIndex,
      applyOppInstructions: cfg.applyOppInstructions,
      handOverTeamTalk: cfg.handOverTeamTalk,
      buffHealTeam: cfg.buffHealTeam,
      buffMaxFitness: cfg.buffMaxFitness,
      buffRemoveBans: cfg.buffRemoveBans,
      buffMaxMorale: cfg.buffMaxMorale,
    });
    if (res.ok) {
      pushToast(
        "Đang giả lập kết quả (Đấu nhanh)",
        res.method || "Đang mô phỏng trận đấu theo cấu hình Auto-Sim",
        "success"
      );
      window.setTimeout(() => void syncConnectionState(false), 650);
    } else {
      pushToast(
        "Không thể Đấu nhanh",
        res.error || "Hãy chắc chắn đang ở màn hình Nộp đội hình trước trận.",
        "error"
      );
    }
  }, [pushToast, syncConnectionState]);

  const handleAutoSimActivityChange = useCallback(
    (running: boolean, statusLabel?: string, canInstant?: boolean) => {
      autoSimRunningRef.current = running;
      setAutoSimRunning(running);
      if (statusLabel) setAutoSimStatus(statusLabel);
      if (canInstant !== undefined) setAutoSimCanInstant(canInstant);
    },
    []
  );

  const handleAutoSimRefreshStatus = useCallback(() => {
    void syncConnectionState(false);
  }, [syncConnectionState]);

  // Stable memoized callbacks for v7.3 Pro feature suites (prevents re-fetch storms on /api/status polls)
  const handleGlobalSearchPlayersForBargains = useCallback(
    async (q: string) => {
      const items = await handleGlobalSearch(q, { scope: "person" });
      return items
        .filter((r) => r.kind === "person")
        .map((r) => ({
          refKey: r.refKey,
          uid: r.uid,
          name: r.name,
          subtitle: r.category || (r.uid ? `UID #${r.uid}` : ""),
        }));
    },
    [handleGlobalSearch]
  );

  const handleOpenDynamicsEntity = useCallback(
    (rk: string, nm: string, kind?: "person" | "club") => {
      handleOpenAnalyticsEntity(
        rk,
        nm,
        kind ?? (rk.startsWith("c_") ? "club" : "person")
      );
    },
    [handleOpenAnalyticsEntity]
  );

  const handleOpenPersonAnalytics = useCallback(
    (refKey: string, name: string) => {
      handleOpenAnalyticsEntity(refKey, name, "person");
    },
    [handleOpenAnalyticsEntity]
  );

  const handleLoadTrainingPro = useCallback(
    () => bridgeApi.getTrainingPro(),
    []
  );

  const handleRunTrainingProAction = useCallback(
    (op: string, refKeys?: string[]) =>
      bridgeApi.runTrainingProAction({
        op,
        refKeys,
        refKey: refKeys && refKeys.length === 1 ? refKeys[0] : undefined,
      }),
    []
  );

  const secretIntelSquad = useMemo(
    () =>
      dashboardSquad.map((p) => ({
        refKey: p.refKey,
        uid: p.uid,
        name: p.name,
        position: p.position,
        age: p.age,
        ca: p.ca,
        pa: p.pa,
        nationality: p.nationality,
      })),
    [dashboardSquad]
  );

  const handleFetchSecretIntelRadar = useCallback(
    (limit?: number) => bridgeApi.getSecretIntelRadar(limit),
    []
  );

  const handleFetchWorkPermitIntel = useCallback(
    (refKey: string) => bridgeApi.getWorkPermitIntel(refKey),
    []
  );

  const handleFetchFixtureConditionsIntel = useCallback(
    () => bridgeApi.getFixtureConditions(),
    []
  );

  const handleRunSecretIntelAction = useCallback(
    (op: string, refKey?: string) =>
      bridgeApi.runSecretIntelAction({ op, refKey }),
    []
  );

  const handleSearchIntelPlayers = useCallback(
    async (q: string) => {
      const items = await handleGlobalSearch(q, { scope: "person" });
      return items
        .filter((r) => r.kind === "person")
        .map((r) => ({
          refKey: r.refKey,
          uid: r.uid,
          name: r.name,
        }));
    },
    [handleGlobalSearch]
  );

  const handleOpenIntelEntity = useCallback(
    (refKey: string, name: string, kind?: "person" | "club") => {
      handleOpenAnalyticsEntity(
        refKey,
        name,
        kind === "club" ? "club" : "person"
      );
    },
    [handleOpenAnalyticsEntity]
  );

  const handleLoadPortalInbox = useCallback(
    (limit?: number, scope?: string) =>
      bridgeApi.getPortalInboxMessages(limit, scope),
    []
  );

  const handleRespondPortalInbox = useCallback(
    (params: {
      messageId: number;
      buttonIndex: number;
      responseId?: number;
      responseValue?: number;
    }) => bridgeApi.respondPortalInboxMessage(params),
    []
  );

  const handleRunPortalInboxAction = useCallback(
    (op: string, value?: number) => bridgeApi.runPortalInboxAction({ op, value }),
    []
  );

  if (scoutOverlayOpen) {
    return (
      <div data-accent={accent} className="h-screen w-screen overflow-hidden">
        <Suspense fallback={null}>
          <ScoutOverlayHud
            dark={dark}
            connected={isReady}
            currencySymbol={currencySymbol}
            wagePeriod={wagePeriod}
            onExit={exitScoutOverlay}
            onOpenInFullApp={(refKey, kind, name, uid) => {
              exitScoutOverlay();
              void handleOpenRef(refKey, kind, name, uid);
            }}
          />
        </Suspense>
        {toastStackEl}
      </div>
    );
  }

  if (hudMode) {
    return (
      <div data-accent={accent} className="h-screen w-screen overflow-hidden">
        <Suspense fallback={<HudLoadingFallback />}>
          <MatchdayHud
            status={status}
            squad={dashboardSquad}
            connected={isReady}
            readOnlyMode={readOnlyMode}
            dark={dark}
            onExitHud={() => handleToggleHudMode(false)}
            onRefresh={handleHudRefresh}
            onRunQuickAction={handleQuickActionSimple}
            onRunEvent={(ev, label, target) => handleRunEvent(ev, label, target)}
            onSimContinue={async () => {
              const res = await bridgeApi.simContinue({ force: false });
              if (res.ok && res.blocked) {
                pushToast(
                  "FM27 đang chờ xử lý",
                  res.waitingTitle ||
                    res.message ||
                    "Có mục Cần phản hồi / Họp báo / Đội hình — mở tab Auto-Sim để xử lý.",
                  "warning"
                );
                window.setTimeout(() => void syncConnectionState(false), 450);
              } else if (res.ok) {
                pushToast("Đã gửi lệnh Qua ngày (Next Date)", res.method || "Continue", "success");
                window.setTimeout(() => void syncConnectionState(false), 450);
              } else {
                pushToast("Không thể Qua ngày", res.error || "FM27 từ chối lệnh.", "error");
              }
            }}
            onSimInstantResult={runConfiguredInstantResult}
            onHealPlayer={handleHudHealPlayer}
            onMaxFitnessPlayer={handleHudMaxFitnessPlayer}
            onOpenPlayerFull={handleHudOpenPlayerFull}
            onFetchLiveMatch={handleFetchLiveMatch}
            onToast={pushToast}
            renderAvatar={renderGameAvatar}
          />
        </Suspense>
        {toastStackEl}
      </div>
    );
  }

  return (
    <PersonContextMenuProvider
      connected={Boolean(status?.ready)}
      readOnlyMode={readOnlyMode}
      myClubName={status?.club?.name}
      pushToast={pushToast}
      runExclusive={runExclusiveBridgeJob}
      onOpenRef={(refKey, kind, name, uid) => {
        void handleOpenRef(refKey, kind, name, uid);
      }}
      onAfterMutation={personMenuAfterMutation}
    >
    <div
      data-accent={accent}
      className="h-screen w-screen overflow-hidden flex surface-canvas select-none"
    >
      {/* Tonal Navigation Sidebar */}
      <aside
        className={`${
          sidebarCollapsed ? (isMac ? "w-[80px]" : "w-[54px]") : "w-[208px]"
        } shrink-0 flex flex-col surface-sidebar overflow-hidden transition-[width] duration-200 ease-out`}
      >
        {/* Sidebar Brand Header (NO fake traffic lights; macOS gets native 74px gutter) */}
        <div
          data-tauri-drag-region
          className={`h-10 flex items-center shrink-0 ${
            sidebarCollapsed
              ? isMac
                ? "pl-[70px] pr-2 justify-end"
                : "px-0 justify-center"
              : isMac
              ? "pl-[74px] pr-3 justify-between"
              : "px-3 justify-between"
          }`}
        >
          <div
            data-tauri-drag-region
            {...(sidebarCollapsed
              ? navTipHandlers(
                  status?.version
                    ? `FM27 Studio v${APP_VERSION} · Bridge v${status.version}`
                    : `FM27 Studio v${APP_VERSION}`
                )
              : {})}
            className="flex items-center gap-2 whitespace-nowrap min-w-0"
          >
            <img
              src={appLogo}
              alt="FM27 Studio"
              draggable={false}
              className={`${
                sidebarCollapsed ? "w-7 h-7 rounded-[7px]" : "w-6 h-6 rounded-[6px]"
              } shrink-0 object-contain pointer-events-none select-none shadow-[0_2px_8px_rgba(34,211,107,0.22)] transition-all duration-200`}
            />
            {!sidebarCollapsed && (
              <span className="text-[13px] font-bold tracking-tight ink-primary pointer-events-none truncate">
                FM27 <span className="text-accent">Studio</span>
              </span>
            )}
          </div>
          {!sidebarCollapsed && (
            <span
              title={
                status?.version
                  ? `FM27 Studio v${APP_VERSION} · Bridge v${status.version}`
                  : `FM27 Studio v${APP_VERSION}`
              }
              className="px-1.5 py-0.5 rounded-md surface-well text-[10px] font-mono-code font-semibold ink-secondary tabular-nums select-none shrink-0"
            >
              v{APP_VERSION}
            </span>
          )}
        </div>

        {/* Spotlight Trigger */}
        <div className="px-2.5 pb-2">
          <button
            type="button"
            disabled={gameLocked}
            onClick={() => setSpotlightOpen(true)}
            aria-label={sidebarCollapsed ? "Tìm nhanh" : undefined}
            {...navTipHandlers(
              gameLocked
                ? "Tìm nhanh — cần mở FM27 & nạp Save"
                : `Tìm nhanh (${isMac ? "⌘K" : "Ctrl+K"})`
            )}
            className="surface-well w-full h-8 flex items-center justify-between px-2.5 rounded-lg text-[12px] ink-secondary hover:text-[var(--ink-primary)] whitespace-nowrap overflow-hidden transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed disabled:hover:text-[var(--ink-secondary)]"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <Search className="w-3.5 h-3.5 opacity-75 shrink-0" />
              <span className="truncate">Tìm nhanh...</span>
            </span>
            {!sidebarCollapsed && (
              <kbd className="text-[10px] font-mono-code ink-muted shrink-0">
                {isMac ? "⌘K" : "Ctrl+K"}
              </kbd>
            )}
          </button>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 px-2.5 overflow-y-auto no-scrollbar">
          {navGroups.map((group, index) => {
            const collapsed = collapsedNavGroups.includes(group.title);
            // A collapsed group still shows the screen you are on.
            const items =
              collapsed && !sidebarCollapsed
                ? group.items.filter((item) => item.id === tab)
                : group.items;
            if (sidebarCollapsed) {
              return (
                <div key={group.title} className="space-y-0.5">
                  <div
                    className={`mx-2 ${index === 0 ? "mt-1" : "mt-2.5"} mb-1.5 h-px bg-[var(--border-subtle,rgba(127,127,127,0.18))]`}
                    title={group.title}
                  />
                  {items.map(renderNavBtn)}
                </div>
              );
            }
            return (
              <div key={group.title} className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => toggleNavGroup(group.title)}
                  aria-expanded={!collapsed}
                  title={collapsed ? "Mở nhóm" : "Thu gọn nhóm"}
                  className={`group w-full flex items-center gap-1 px-2.5 ${index === 0 ? "mt-1" : "mt-3"} mb-1 text-[10px] font-semibold tracking-wider uppercase ink-muted hover:text-[var(--ink-secondary)] cursor-pointer`}
                >
                  <span className="flex-1 text-left">{group.title}</span>
                  {collapsed && (
                    <span className="normal-case tracking-normal font-medium tabular-nums opacity-70">{group.items.length}</span>
                  )}
                  <ChevronRight
                    className={`w-3 h-3 transition-transform opacity-60 group-hover:opacity-100 ${collapsed ? "" : "rotate-90"}`}
                  />
                </button>
                {items.map(renderNavBtn)}
              </div>
            );
          })}
        </nav>

        {/* Live Bridge Connection Footer (Compact Tonal Card) */}
        {sidebarCollapsed ? (
          <div className="p-2 pt-1.5 flex justify-center">
            <button
              type="button"
              onClick={() => setDiagnosticsOpen(true)}
              {...navTipHandlers(
                isReady
                  ? `${status?.club?.name || "FM27 Live"} · Bridge v${status?.version || "?"} — Bấm mở Chẩn đoán`
                  : isConnected
                  ? "Chờ Load Save — Bấm mở Chẩn đoán"
                  : "Chưa kết nối — Bấm mở Chẩn đoán"
              )}
              className="surface-elevated w-9 h-9 rounded-xl flex items-center justify-center cursor-pointer hover:brightness-110 transition"
            >
              {isReady && status?.club?.name ? (
                <span className="relative">
                  <ClubCrest
                    uid={status.club.uid}
                    name={status.club.name}
                    size="sm"
                    dark={dark}
                    enabled={isReady}
                  />
                  <span className="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full bg-emerald-400" />
                </span>
              ) : (
                <span
                  className={`w-2 h-2 rounded-full ${
                    isReady ? "bg-emerald-400" : isConnected ? "bg-amber-400" : "bg-rose-500"
                  }`}
                />
              )}
            </button>
          </div>
        ) : (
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
                    ? `Ngắt an toàn đang bật (${status.ramTurbo.circuitReason || "Bảo vệ dữ liệu"}) — Bấm mở Chẩn đoán`
                    : (status?.ramTurbo?.quarantineCount ?? 0) > 0
                    ? `${status?.ramTurbo?.quarantineCount} trường đang cách ly an toàn — Bấm mở Chẩn đoán`
                    : ramWritesDisabled
                    ? "Đang khóa ghi trực tiếp (ghi qua lệnh gốc của game) — Bấm mở Chẩn đoán"
                    : "Bấm để mở Trung tâm Chẩn đoán, Công tắc An toàn, Thống kê & Nhật ký Bridge"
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
                    bridgeVersionDrift.isOutdated ||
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
                          ? " · Ghi an toàn"
                          : status?.ramTurbo?.circuitOpen
                          ? " · Ngắt an toàn"
                          : status?.ramTurbo?.ready
                          ? " · Đọc nhanh"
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
        )}
      </aside>
      {sidebarCollapsed && navTip && (
        <div
          role="tooltip"
          style={{ left: navTip.x, top: navTip.y }}
          className="fixed z-[70] -translate-y-1/2 pointer-events-none px-2.5 py-1.5 rounded-lg surface-modal shadow-xl text-[12px] font-semibold ink-primary whitespace-nowrap animate-enter"
        >
          {navTip.label}
        </div>
      )}

      {/* Main Content Stage */}
      <div className="flex-1 flex flex-col min-w-0 surface-canvas">
        {/* Unified Slim 40px Titlebar (Tonal + Native Windows Controls on Win/Linux) */}
        <header
          data-tauri-drag-region
          className="h-10 pl-3 pr-0 flex items-center justify-between gap-2 shrink-0"
        >
          {/* Sidebar toggle + Header Brand Logo + Left Breadcrumb */}
          <div className="flex items-center gap-2 min-w-0 shrink">
            <button
              type="button"
              data-tauri-drag-region="false"
              onClick={toggleSidebar}
              title={sidebarCollapsed ? "Mở thanh bên (Ctrl+B)" : "Thu gọn thanh bên (Ctrl+B)"}
              aria-label={sidebarCollapsed ? "Mở thanh bên" : "Thu gọn thanh bên"}
              className="btn-ghost p-1 rounded-lg cursor-pointer shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]/60"
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
            <div
              data-tauri-drag-region
              className="flex items-center gap-2 min-w-0 shrink pointer-events-none"
            >
              <img
                src={appLogo}
                alt="FM27 Studio"
                draggable={false}
                className="w-5 h-5 rounded-[5px] shrink-0 object-contain select-none shadow-[0_1px_5px_rgba(34,211,107,0.2)]"
              />
              <span className="h-3.5 w-px bg-[var(--border-subtle,rgba(127,127,127,0.22))] shrink-0" />
              <div className="flex items-center gap-1.5 min-w-0 shrink">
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
            </div>
          </div>

          {/* Center Inline Quick Search (Instant Squad Switch + Live FM27 Global Search) */}
          <div
            data-tauri-drag-region
            className="flex-1 flex items-center justify-center min-w-0 px-2"
          >
            <fieldset
              disabled={gameLocked}
              className="game-lock contents"
              title={gameLocked ? "Cần mở FM27 và nạp Save để tìm kiếm" : undefined}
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
            </fieldset>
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

              {/* 1-Click Launch FM27 when offline */}
              {isWindows && !isConnected && (
                <div className="inline-flex items-center gap-1 mr-0.5">
                  <button
                    type="button"
                    disabled={quickSimBusy !== null}
                    onClick={() => void handleLaunchGame()}
                    className={`${
                      fmProcessRunning ? "btn-tonal" : "btn-primary"
                    } inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-45 whitespace-nowrap`}
                    title={
                      fmProcessRunning
                        ? "FM27 đang mở hoặc đang khởi động — bấm để chuyển sang cửa sổ game"
                        : "Mở Football Manager 27 trực tiếp từ FM27 Studio"
                    }
                  >
                    {quickSimBusy === "launch" ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Gamepad2 className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {quickSimBusy === "launch"
                        ? "Đang mở..."
                        : fmProcessRunning
                        ? "Mở cửa sổ FM27"
                        : "Mở game"}
                    </span>
                  </button>
                  {fmProcessRunning && (
                    <button
                      type="button"
                      disabled={quickSimBusy !== null}
                      onClick={() => setGameConfirmModal("quit")}
                      className={`h-7 px-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-45 whitespace-nowrap ${
                        dark
                          ? "surface-well text-rose-300 hover:bg-rose-500/20"
                          : "surface-well text-rose-700 hover:bg-rose-500/15"
                      }`}
                      title="Thoát tiến trình Football Manager 27 (có hộp thoại xác nhận)"
                    >
                      <Power className="w-3 h-3" />
                      <span className="hidden lg:inline">Thoát game</span>
                    </button>
                  )}
                </div>
              )}

              {/* 1-Click Load Last Save + Quit Game when FM27 is sitting at Main Menu */}
              {isConnected && !isReady && (
                <div className="inline-flex items-center gap-1 mr-0.5">
                  {!readOnlyMode && (
                    <button
                      type="button"
                      disabled={quickSimBusy !== null}
                      onClick={() => void handleLoadLastSaveQuick()}
                      className="btn-primary inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-45 whitespace-nowrap"
                      title="Tự động mở file Save gần nhất trên Main Menu của FM27"
                    >
                      {quickSimBusy === "load_save" ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Play className="w-3 h-3" />
                      )}
                      <span>Nạp Save gần nhất</span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={quickSimBusy !== null}
                    onClick={() => setGameConfirmModal("quit")}
                    className={`h-7 px-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-45 whitespace-nowrap ${
                      dark
                        ? "surface-well text-rose-300 hover:bg-rose-500/20"
                        : "surface-well text-rose-700 hover:bg-rose-500/15"
                    }`}
                    title="Thoát Football Manager 27 (có hộp thoại xác nhận)"
                  >
                    {quickSimBusy === "quit" ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Power className="w-3 h-3" />
                    )}
                    <span className="hidden lg:inline">Thoát game</span>
                  </button>
                </div>
              )}

              {/* Quick Flow Controls: Next Date + Auto + Instant Result (Titlebar) */}
              {isReady && !readOnlyMode && (
                <div className="inline-flex items-center surface-well p-0.5 rounded-lg gap-0.5 mr-0.5">
                  <button
                    type="button"
                    disabled={quickSimBusy !== null}
                    onClick={async () => {
                      setQuickSimBusy("continue");
                      try {
                        const res = await bridgeApi.simContinue({ force: false });
                        if (res.ok && res.blocked) {
                          pushToast(
                            "FM27 đang chờ xử lý",
                            res.waitingTitle ||
                              res.message ||
                              "Có mục Cần phản hồi / Họp báo / Đội hình — mở tab Auto-Sim để xử lý.",
                            "warning"
                          );
                          window.setTimeout(() => void syncConnectionState(false), 450);
                        } else if (res.ok) {
                          pushToast("Đã bấm Qua ngày (Next Date)", res.method || "Continue", "success");
                          window.setTimeout(() => void syncConnectionState(false), 450);
                        } else {
                          pushToast("Không thể Qua ngày", res.error || "FM27 đang bận hoặc có mục cần phản hồi.", "error");
                        }
                      } catch (e) {
                        pushToast("Lỗi Qua ngày", e instanceof Error ? e.message : String(e), "error");
                      } finally {
                        setQuickSimBusy(null);
                      }
                    }}
                    className="h-6 px-2 rounded-md text-[11px] font-semibold ink-primary hover:bg-[var(--bg-elevated)] inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-45 whitespace-nowrap"
                    title="Trigger Next Date (Continue) trong FM27 ngay lập tức"
                  >
                    {quickSimBusy === "continue" ? (
                      <Loader2 className="w-3 h-3 animate-spin text-accent" />
                    ) : (
                      <SkipForward className="w-3 h-3 text-accent" />
                    )}
                    <span className="hidden lg:inline">Qua ngày</span>
                  </button>

                  {/* Topbar 1-Click Auto-Pilot Button */}
                  <button
                    type="button"
                    disabled={quickSimBusy !== null}
                    onClick={(e) => void handleTopbarAutoClick(e)}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      handleNavigate("autosim");
                    }}
                    className={`h-6 px-2 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-45 whitespace-nowrap ${
                      autoSimStatus === "waiting_user"
                        ? dark
                          ? "bg-amber-500/22 text-amber-300 font-bold"
                          : "bg-amber-500/18 text-amber-800 font-bold"
                        : autoSimRunning
                        ? dark
                          ? "bg-rose-500/22 text-rose-300 hover:bg-rose-500/32 font-bold"
                          : "bg-rose-500/16 text-rose-700 hover:bg-rose-500/24 font-bold"
                        : dark
                        ? "text-sky-300 hover:bg-sky-500/18"
                        : "text-sky-700 hover:bg-sky-500/14"
                    }`}
                    title={
                      autoSimStatus === "waiting_user"
                        ? "Auto-Sim đang tạm dừng chờ bạn xử lý — bấm để mở tab Auto-Sim"
                        : autoSimRunning
                        ? "Auto-Sim đang chạy — bấm để Dừng ngay (Chuột phải để mở tab Auto-Sim)"
                        : "Khởi chạy Auto-Pilot (có xác nhận trước) — Chuột phải để mở cài đặt Auto-Sim"
                    }
                  >
                    {quickSimBusy === "auto" ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : autoSimStatus === "waiting_user" ? (
                      <AlertTriangle className="w-3 h-3" />
                    ) : autoSimRunning ? (
                      <Square className="w-2.5 h-2.5 fill-current animate-pulse" />
                    ) : (
                      <Bot className="w-3 h-3" />
                    )}
                    <span>
                      {autoSimStatus === "waiting_user"
                        ? "Chờ bạn"
                        : autoSimRunning
                        ? "Dừng Auto"
                        : "Auto"}
                    </span>
                  </button>

                  {autoSimCanInstant && (
                    <button
                      type="button"
                      disabled={quickSimBusy !== null}
                      onClick={async () => {
                        if (!armedTitlebarInstant) {
                          setArmedTitlebarInstant(true);
                          if (titlebarInstantTimerRef.current !== null) {
                            window.clearTimeout(titlebarInstantTimerRef.current);
                          }
                          titlebarInstantTimerRef.current = window.setTimeout(() => {
                            setArmedTitlebarInstant(false);
                            titlebarInstantTimerRef.current = null;
                          }, 4000);
                          return;
                        }
                        if (titlebarInstantTimerRef.current !== null) {
                          window.clearTimeout(titlebarInstantTimerRef.current);
                          titlebarInstantTimerRef.current = null;
                        }
                        setArmedTitlebarInstant(false);
                        setQuickSimBusy("instant");
                        try {
                          await runConfiguredInstantResult();
                        } catch (e) {
                          pushToast("Lỗi Đấu nhanh", e instanceof Error ? e.message : String(e), "error");
                        } finally {
                          setQuickSimBusy(null);
                        }
                      }}
                      className={`h-6 px-2 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-45 whitespace-nowrap ${
                        armedTitlebarInstant
                          ? "bg-amber-500 text-slate-950 font-bold"
                          : dark
                          ? "text-amber-300 hover:bg-amber-500/20"
                          : "text-amber-700 hover:bg-amber-500/15"
                      }`}
                      title={
                        armedTitlebarInstant
                          ? "Bấm thêm lần nữa để thực thi Đấu nhanh theo cấu hình Auto-Sim"
                          : "Đấu nhanh theo cấu hình Auto-Sim của bạn (bấm 2 lần để xác nhận)"
                      }
                    >
                      {quickSimBusy === "instant" ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : armedTitlebarInstant ? (
                        <AlertTriangle className="w-3 h-3" />
                      ) : (
                        <FastForward className="w-3 h-3" />
                      )}
                      <span className="hidden xl:inline">
                        {armedTitlebarInstant ? "Xác nhận?" : "Đấu nhanh"}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* Game Save & Exit Controls (Titlebar — always require Confirmation Dialog!) */}
              {isReady && (
                <div className="inline-flex items-center surface-well p-0.5 rounded-lg gap-0.5 mr-0.5">
                  <button
                    type="button"
                    disabled={quickSimBusy !== null || autoSimSaving}
                    onClick={() => setGameConfirmModal("save")}
                    className={`h-6 px-2 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-45 whitespace-nowrap ${
                      dark
                        ? "text-emerald-300 hover:bg-emerald-500/18"
                        : "text-emerald-700 hover:bg-emerald-500/14"
                    }`}
                    title={
                      autoSimSaving
                        ? "FM27 đang thực hiện lưu game..."
                        : "Lưu game FM27 (hiển thị hộp thoại xác nhận trước khi lưu)"
                    }
                  >
                    {quickSimBusy === "save" || autoSimSaving ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Save className="w-3 h-3" />
                    )}
                    <span className="hidden lg:inline">
                      {autoSimSaving ? "Đang lưu..." : "Lưu"}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={quickSimBusy !== null}
                    onClick={() => setGameConfirmModal("quit")}
                    className={`h-6 px-2 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer disabled:opacity-45 whitespace-nowrap ${
                      dark
                        ? "text-rose-300 hover:bg-rose-500/20"
                        : "text-rose-700 hover:bg-rose-500/15"
                    }`}
                    title="Thoát Football Manager 27 (có hộp thoại xác nhận & tùy chọn Lưu trước khi thoát)"
                  >
                    {quickSimBusy === "quit" ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Power className="w-3 h-3" />
                    )}
                    <span className="hidden xl:inline">Thoát</span>
                  </button>
                </div>
              )}

              {/* Game-dependent header tools are locked until a save is live */}
              <fieldset
                disabled={gameLocked}
                className="game-lock contents"
              >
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
                <span className="hidden xl:inline">Đọc màn hình</span>
              </button>

              {/* Reload all data from FM27 */}
              <button
                type="button"
                data-tauri-drag-region="false"
                onClick={() => void handleReloadAll()}
                disabled={reloadingAll}
                className="w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer btn-ghost disabled:cursor-wait"
                title={`Tải lại toàn bộ dữ liệu từ FM27 (${isMac ? "⌘⇧R" : "Ctrl+Shift+R"})`}
                aria-label="Tải lại toàn bộ dữ liệu từ FM27"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${reloadingAll ? "animate-spin" : ""}`} />
              </button>

              {/* Live Transfer & Development Alert Center */}
              <LiveAlertCenter
                alerts={liveAlerts.alerts}
                unreadCount={liveAlerts.unreadCount}
                prefs={liveAlerts.prefs}
                loadingClauses={liveAlerts.loadingClauses}
                connected={isReady}
                currencySymbol={currencySymbol}
                onMarkRead={liveAlerts.markRead}
                onMarkAllRead={liveAlerts.markAllRead}
                onDismiss={liveAlerts.dismissAlert}
                onResetDismissed={liveAlerts.resetDismissed}
                onUpdatePrefs={liveAlerts.updatePrefs}
                onToggleCategory={liveAlerts.toggleCategory}
                onRefreshClauses={liveAlerts.refreshReleaseClauseAlerts}
                onOpenEntity={(refKey, kind, name) => {
                  void handleOpenRef(refKey, kind, name);
                }}
                onNavigate={handleNavigate}
              />
              </fieldset>

              {/* Everything else: write mode, window, tools, units & theme */}
              <TitlebarMenu
                open={themeMenuOpen}
                onOpenChange={setThemeMenuOpen}
                containerRef={themeMenuRef}
                isMac={isMac}
                instantMode={instantMode}
                onToggleInstantMode={handleToggleInstantMode}
                hudMode={hudMode}
                onToggleHud={() => handleToggleHudMode()}
                scoutOverlayOpen={scoutOverlayOpen}
                onToggleScoutOverlay={() => toggleScoutOverlay()}
                alwaysOnTop={alwaysOnTop}
                onTogglePin={togglePin}
                diagnosticsWarning={Boolean(
                  readOnlyMode ||
                    ramWritesDisabled ||
                    bridgeVersionDrift.isOutdated ||
                    bridgeSync.status?.needsUpdate ||
                    status?.ramTurbo?.circuitOpen ||
                    (status?.ramTurbo?.quarantineCount ?? 0) > 0
                )}
                onOpenDiagnostics={() => setDiagnosticsOpen(true)}
                onOpenOnboarding={() => setOnboardingOpen(true)}
                appUpdate={appUpdater.supported ? {
                  version: APP_VERSION,
                  readyVersion: appUpdater.readyVersion,
                  busyLabel:
                    appUpdater.notice?.kind === "checking"
                      ? "Đang kiểm tra cập nhật…"
                      : appUpdater.notice?.kind === "downloading" ||
                          appUpdater.notice?.kind === "verifying" ||
                          appUpdater.notice?.kind === "installing"
                        ? "Đang cập nhật ứng dụng…"
                        : undefined,
                  onCheck: () => void appUpdater.checkForUpdate(),
                } : undefined}
                onOpenAssets={() => setAssetSettingsOpen(true)}
                onOpenShortcuts={() => setShortcutsModalOpen((o) => !o)}
                dark={dark}
                onSetDark={setDark}
                accent={accent}
                onSetAccent={setAccent}
                unitPrefs={{
                  wagePeriod,
                  onChangeWagePeriod: setWagePeriod,
                  heightUnit,
                  onChangeHeightUnit: setHeightUnit,
                  weightUnit,
                  onChangeWeightUnit: setWeightUnit,
                  autoSnapshotEnabled,
                  onToggleAutoSnapshot: setAutoSnapshotEnabled,
                }}
                gameConnected={isConnected}
                gameReady={isReady}
                fmProcessRunning={fmProcessRunning}
                onLaunchGame={isWindows ? handleLaunchGame : undefined}
                onRequestSaveGame={() => setGameConfirmModal("save")}
                onRequestQuitGame={() => setGameConfirmModal("quit")}
              />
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

        {/* Dismissible Live Bridge Version Drift Warning Bar */}
        {bridgeVersionDrift.isOutdated && !bridgeDriftDismissed && (
          <div
            role="alert"
            className={`mx-4 md:mx-5 mt-1.5 mb-0.5 rounded-xl px-3.5 py-2 flex flex-wrap items-center justify-between gap-2.5 text-[11.5px] leading-snug shrink-0 animate-enter ${
              dark
                ? "bg-amber-500/14 text-amber-200"
                : "bg-amber-500/14 text-amber-900"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <AlertTriangle
                className={`w-3.5 h-3.5 shrink-0 ${
                  dark ? "text-amber-300" : "text-amber-700"
                }`}
              />
              <span className="min-w-0 font-medium">
                {bridgeSync.supported && bridgeSync.status?.bundledAvailable
                  ? `FM27StudioBridge.dll đang chạy bản v${bridgeVersionDrift.bridgeVersion || "?"} (app đang ở v${bridgeVersionDrift.expectedVersion}). Đóng FM27 để app tự động cập nhật Bridge DLL.`
                  : bridgeVersionDrift.message}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {bridgeSync.supported && bridgeSync.status?.bundledAvailable ? (
                <button
                  type="button"
                  disabled={bridgeSync.busy}
                  onClick={() => {
                    const st = bridgeSync.status;
                    if (st?.state === "needs_bepinex") {
                      void (installBepInEx ?? bridgeSync.syncNow)();
                    } else if (st?.state === "needs_game_dir") {
                      void bridgeSync.pickGameFolderAndSync();
                    } else if (st?.gameRunning || isConnected) {
                      void (closeForBridgeSync ?? bridgeSync.refreshStatus)();
                    } else {
                      void bridgeSync.syncNow();
                    }
                  }}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-60 ${
                    dark
                      ? "bg-amber-400/20 text-amber-100 hover:bg-amber-400/30"
                      : "bg-amber-600/18 text-amber-950 hover:bg-amber-600/26"
                  }`}
                >
                  <RefreshCw className={`w-3 h-3 shrink-0 ${bridgeSync.busy ? "animate-spin" : ""}`} />
                  <span>
                    {bridgeSync.busy
                      ? bridgeSync.bepinexProgress?.message || "Đang cập nhật…"
                      : bridgeSync.status.state === "needs_bepinex"
                      ? installBepInEx ? "Cài BepInEx 6 & Bridge" : "Kiểm tra lại BepInEx"
                      : bridgeSync.status.state === "needs_game_dir"
                      ? "Chọn thư mục FM27"
                      : isConnected && isReady
                      ? "Lưu & thoát FM27 để cập nhật"
                      : bridgeSync.status.gameRunning || isConnected
                      ? closeForBridgeSync ? "Đóng FM27 & cập nhật" : "Kiểm tra lại"
                      : "Cập nhật Bridge ngay"}
                  </span>
                </button>
              ) : isWindows && (
                <button
                  type="button"
                  onClick={() => void handleCopyBridgeDeployCommand()}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                    dark
                      ? "bg-amber-400/20 text-amber-100 hover:bg-amber-400/30"
                      : "bg-amber-600/18 text-amber-950 hover:bg-amber-600/26"
                  }`}
                  title={bridgeVersionDrift.deployCommand}
                >
                  {copiedDeployCmd ? (
                    <>
                      <Check className="w-3 h-3 shrink-0" />
                      <span>Đã copy</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3 shrink-0" />
                      <span>Copy lệnh Deploy</span>
                    </>
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => setBridgeDriftDismissed(true)}
                aria-label="Ẩn cảnh báo phiên bản Bridge"
                className={`h-7 px-2 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap ${
                  dark
                    ? "hover:bg-amber-400/16 text-amber-200/80 hover:text-amber-100"
                    : "hover:bg-amber-600/14 text-amber-900/75 hover:text-amber-950"
                }`}
              >
                <X className="w-3 h-3 shrink-0" />
                <span>Ẩn</span>
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Workspace */}
        <div className="relative flex-1 flex min-h-0">
        {gameLocked && !OFFLINE_NAV_TABS.has(tab) && (
          <div className="absolute inset-0 z-20 surface-canvas flex items-center justify-center p-6 animate-enter">
            <div className="surface-card rounded-2xl px-7 py-6 max-w-[420px] w-full text-center">
              <div className="mx-auto mb-3 w-11 h-11 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
                {isConnected ? <Play className="w-5 h-5" /> : <Gamepad2 className="w-5 h-5" />}
              </div>
              <div className="text-[14px] font-bold ink-primary">
                {isConnected ? "Chờ nạp file Save trong FM27" : "Chưa kết nối FM27"}
              </div>
              <p className="mt-1.5 text-[12px] ink-secondary leading-relaxed">
                <span className="font-semibold ink-primary">
                  {allNav.find((n) => n.id === tab)?.label || "Mục này"}
                </span>{" "}
                đọc dữ liệu trực tiếp từ game. Hãy{" "}
                {isConnected ? "nạp một file Save" : "mở FM27 và nạp Save"} để tiếp tục — mục
                sẽ tự mở khi Live C++ sẵn sàng.
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {isWindows && !isConnected && (
                  <button
                    type="button"
                    disabled={quickSimBusy !== null}
                    onClick={() => void handleLaunchGame()}
                    className="btn-primary inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-bold cursor-pointer disabled:opacity-45"
                  >
                    {quickSimBusy === "launch" ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Gamepad2 className="w-3.5 h-3.5" />
                    )}
                    {fmProcessRunning ? "Mở cửa sổ FM27" : "Mở game"}
                  </button>
                )}
                {isConnected && !readOnlyMode && (
                  <button
                    type="button"
                    disabled={quickSimBusy !== null}
                    onClick={() => void handleLoadLastSaveQuick()}
                    className="btn-primary inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-bold cursor-pointer disabled:opacity-45"
                  >
                    {quickSimBusy === "load_save" ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Play className="w-3.5 h-3.5" />
                    )}
                    Nạp Save gần nhất
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleNavigate("dashboard")}
                  className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[12px] font-semibold cursor-pointer"
                >
                  <LayoutDashboard className="w-3.5 h-3.5" />
                  Về Tổng quan
                </button>
              </div>
            </div>
          </div>
        )}
        {(tab === "editor" || tab === "club" || tab === "manager") && (
          <EntityBrowserPanel
            connected={isReady}
            dark={dark}
            saveGuid={currentSaveGuid || undefined}
            managedClub={status?.club ? { name: status.club.name, uid: status.club.uid } : null}
            currentRefKey={entity?.refKey}
            currentUid={entity?.uid}
            onOpenRef={(refKey, kind, name, uid) => {
              void handleOpenRef(refKey, kind, name, uid);
            }}
          />
        )}
        <main className="flex-1 min-w-0 overflow-y-auto px-4 py-3.5 md:px-5 md:py-3.5 select-text">
          <ViewErrorBoundary
            tabName={allNav.find((n) => n.id === tab)?.label || tab}
            resetKey={tab}
          >
          <div key={`${tab}:${viewReloadNonce}`} className="animate-enter max-w-[1280px] mx-auto">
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
                wagePeriod={wagePeriod}
                injuryCatalog={injuryCatalog.injuries}
                onOpenInjuryDictionary={handleOpenInjuryDictionary}
                fmProcessRunning={fmProcessRunning}
                launchingGame={quickSimBusy === "launch"}
                onLaunchGame={isWindows ? handleLaunchGame : undefined}
                loadingLastSave={quickSimBusy === "load_save"}
                onLoadLastSave={!readOnlyMode ? () => void handleLoadLastSaveQuick() : undefined}
                bridgeSetup={
                  bridgeSync.supported && bridgeSync.status
                    ? {
                        state: bridgeSync.status.state,
                        message: bridgeSync.status.message,
                        busy: bridgeSync.busy,
                        progressLabel: bridgeSync.bepinexProgress?.message,
                        onInstallBepInEx: installBepInEx,
                        onPickGameFolder: () => void bridgeSync.pickGameFolderAndSync(),
                        onSyncNow: () => void bridgeSync.syncNow(),
                      }
                    : undefined
                }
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
                saveGuid={currentSaveGuid || undefined}
                currencySymbol={currencySymbol}
                wagePeriod={wagePeriod}
                heightUnit={heightUnit}
                injuryCatalog={injuryCatalog.injuries}
                onOpenInjuryDictionary={handleOpenInjuryDictionary}
                devSnapshots={presetsTemplates.devSnapshots}
                gameDate={status?.gameDate}
                autoSnapshotEnabled={autoSnapshotEnabled}
                onToggleAutoSnapshot={setAutoSnapshotEnabled}
                onCaptureSquadSnapshotNow={() => {
                  void handleCaptureSquadSnapshotNow();
                }}
                capturingSquadSnapshot={capturingSquadSnapshot}
                presets={presetsTemplates.presets}
                customWeightProfile={activeWeightProfile}
                onOpenRoleWeightEditor={() => setRoleWeightModalOpen(true)}
                onOpenClub={(refKey, name, uid) => {
                  void handleOpenRef(refKey, "club", name, uid);
                }}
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
                onAutoAssignCoaches={handleAutoAssignCoaches}
                onApplyCoachMatrix={handleApplyCoachMatrix}
                coachingClubUid={status?.club?.uid}
                coachingSaveGuid={status?.saveGuid}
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
                      age: p.age,
                      isNewgen: p.isNewgen,
                      condition: p.condition,
                      sharpness: p.sharpness,
                      fatigue: p.fatigue,
                      morale: p.morale,
                      isGoalkeeper: p.isGoalkeeper,
                    }))
                  );
                  setBulkStudioOpen(true);
                }}
                onOpenTemplateEditor={handleOpenTemplateEditor}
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
                wagePeriod={wagePeriod}
                heightUnit={heightUnit}
                weightUnit={weightUnit}
                injuryCatalog={injuryCatalog.injuries}
                onOpenInjuryDictionary={handleOpenInjuryDictionary}
                squad={dashboardSquad}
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
                onSetFreezeFields={handleSetFreezeFields}
                freezeAutoEnabled={freezeAutoEnabled}
                enforcingFreezes={enforcingFreezes}
                onEnableFreezeAuto={() => setFreezeAutoEnabled(true)}
                onEnforceEntityFreezes={
                  entity
                    ? () =>
                        handleEnforceFreezes(false, {
                          kind: entity.kind,
                          uid: entity.uid,
                        })
                    : undefined
                }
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
                onOpenTemplateFromEntity={handleOpenTemplateFromEntity}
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
                customWeightProfile={activeWeightProfile}
                onOpenRoleWeightEditor={() => setRoleWeightModalOpen(true)}
                dark={dark}
              />
            )}

            {tab === "database" && (
              <DatabaseView
                bridgeVersion={status?.connected ? status.version || "1.0" : ""}
                connected={isReady}
                saveGuid={sessionSaveGuid || undefined}
                currencySymbol={currencySymbol}
                wagePeriod={wagePeriod}
                gameDate={status?.gameDate}
                readOnlyMode={readOnlyMode}
                presets={presetsTemplates.presets}
                customWeightProfile={activeWeightProfile}
                onOpenRoleWeightEditor={() => setRoleWeightModalOpen(true)}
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
                onOpenTemplateEditor={handleOpenTemplateEditor}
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
                      age: t.age,
                      isNewgen: t.isNewgen,
                      attrValues: t.attrValues,
                    }))
                  );
                  setBulkStudioOpen(true);
                }}
                positionScoutIntent={positionScoutIntent}
                onClearPositionScoutIntent={handleClearPositionScoutIntent}
                onReturnToTactics={handleReturnToTactics}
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
                currencySymbol={currencySymbol}
                wagePeriod={wagePeriod}
                heightUnit={heightUnit}
                weightUnit={weightUnit}
                onOpenRelatedEntity={handleOpenRef}
                onOpenPlayer={handleOpenPlayer}
                onCloneAttributes={handleCloneAttributes}
                onToast={pushToast}
                customWeightProfile={activeWeightProfile}
                onOpenRoleWeightEditor={() => setRoleWeightModalOpen(true)}
                squadPool={dashboardSquad}
                dark={dark}
              />
            )}

            {tab === "tactics" && (
              <TacticalFitView
                dark={dark}
                connected={isReady}
                clubName={status?.club?.name}
                onToast={pushToast}
                squad={dashboardSquad}
                bridgeVersion={status?.version}
                currentGameDate={status?.gameDate}
                saveGuid={status?.saveGuid}
                currencySymbol={currencySymbol}
                wagePeriod={wagePeriod}
                customWeightProfile={activeWeightProfile}
                onOpenRoleWeightEditor={() => setRoleWeightModalOpen(true)}
                readOnlyMode={readOnlyMode}
                onFetchTactics={handleFetchTactics}
                onOpenEntity={(rk, nm) => handleOpenAnalyticsEntity(rk, nm, "person")}
                onOpenRef={(refKey, name, uid) => {
                  void handleOpenRef(refKey, "person", name, uid);
                }}
                onScoutForPosition={handleScoutForPosition}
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
                currencySymbol={currencySymbol}
                onFetchDataHub={handleFetchDataHub}
                onOpenEntity={handleOpenAnalyticsEntity}
                onToast={pushToast}
                renderAvatar={renderGameAvatar}
              />
            )}

            {tab === "livematch" && (
              <LiveMatchPanel
                dark={dark}
                connected={isReady}
                readOnlyMode={readOnlyMode}
                clubName={status?.club?.name}
                gameDate={status?.gameDate}
                squad={dashboardSquad}
                bridgeVersion={status?.version}
                onFetchLiveMatch={handleFetchLiveMatch}
                onHealPlayer={handleLiveMatchHeal}
                onMaxFitnessPlayer={handleLiveMatchMaxFitness}
                onOpenPlayer={handleOpenPersonAnalytics}
                onToast={pushToast}
                renderAvatar={renderGameAvatar}
              />
            )}

            {tab === "bargains" && (
              <BargainHunterView
                dark={dark}
                connected={isReady}
                readOnlyMode={readOnlyMode}
                gameDate={status?.gameDate}
                scanItems={scanItems}
                bridgeVersion={status?.version}
                currencySymbol={currencySymbol}
                wagePeriod={wagePeriod}
                customWeightProfile={activeWeightProfile}
                onOpenRoleWeightEditor={() => setRoleWeightModalOpen(true)}
                onFetchBargains={handleFetchBargains}
                onSearchExtendedDb={handleSearchExtendedDb}
                onGlobalSearchPlayers={handleGlobalSearchPlayersForBargains}
                onOpenEntity={handleOpenAnalyticsEntity}
                onComparePlayers={handleCompareBargainPlayer}
                onToast={pushToast}
                onClausesLoaded={setCachedReleaseClauses}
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
                currencySymbol={currencySymbol}
                wagePeriod={wagePeriod}
                myClubUid={status?.club?.uid}
                myClubRefKey={
                  status?.club?.uid ? `c_${status.club.uid}` : undefined
                }
                myClubName={status?.club?.name}
                onFetchFinances={handleFetchFinances}
                onOpenEntity={handleOpenAnalyticsEntity}
                onOpenClub={(refKey, name, uid) => {
                  void handleOpenRef(refKey, "club", name, uid);
                }}
                onOpenClubEditor={() => handleNavigate("club")}
                renderAvatar={renderGameAvatar}
              />
            )}

            {tab === "dynamics" && (
              <DynamicsView
                dark={dark}
                connected={isReady}
                readOnlyMode={readOnlyMode}
                clubName={status?.club?.name}
                gameDate={status?.gameDate}
                squad={dashboardSquad}
                auditPlayers={clubAudit?.players}
                bridgeVersion={status?.version}
                onFetchDynamics={handleFetchDynamics}
                onOpenEntity={handleOpenDynamicsEntity}
                onNavigateTab={handleNavigateStringTab}
                onRunQuickAction={handleQuickActionSimple}
                onToast={pushToast}
                renderAvatar={renderGameAvatar}
              />
            )}

            {tab === "training" && (
              <TrainingProView
                dark={dark}
                connected={isReady}
                readOnlyMode={readOnlyMode}
                clubName={status?.club?.name}
                gameDate={status?.gameDate}
                onLoadData={handleLoadTrainingPro}
                onRunAction={handleRunTrainingProAction}
                onOpenEntity={handleOpenPersonAnalytics}
                onToast={pushToast}
              />
            )}

            {tab === "intel" && (
              <SecretIntelRadarView
                dark={dark}
                connected={isReady}
                readOnlyMode={readOnlyMode}
                currencySymbol={currencySymbol}
                squad={secretIntelSquad}
                onFetchRadar={handleFetchSecretIntelRadar}
                onFetchWorkPermit={handleFetchWorkPermitIntel}
                onFetchFixtureConditions={handleFetchFixtureConditionsIntel}
                onRunAction={handleRunSecretIntelAction}
                onSearchPlayers={handleSearchIntelPlayers}
                onOpenEntity={handleOpenIntelEntity}
                onToast={pushToast}
              />
            )}

            {tab === "inbox" && (
              <PortalInboxView
                dark={dark}
                connected={isReady}
                readOnlyMode={readOnlyMode}
                gameDate={status?.gameDate}
                onLoadMessages={handleLoadPortalInbox}
                onRespondMessage={handleRespondPortalInbox}
                onRunInboxAction={handleRunPortalInboxAction}
                onToast={pushToast}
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

            {tab === "chronicle" && (
              <CareerChronicleView
                dark={dark}
                connected={isReady}
                saveGuid={currentSaveGuid}
                gameDate={status?.gameDate}
                clubName={status?.club?.name}
                clubUid={status?.club?.uid}
                managerName={status?.manager?.name}
                squad={dashboardSquad}
                clubBalance={status?.club?.balance}
                transferBudget={status?.club?.transferBudget}
                currencySymbol={currencySymbol}
                wagePeriod={wagePeriod}
                onToast={pushToast}
              />
            )}


            {tab === "sandbox" && (
              <LegendForgeSandboxView
                dark={dark}
                connected={isReady}
                readOnlyMode={readOnlyMode}
                squad={dashboardSquad}
                saveGuid={currentSaveGuid}
                currentGameDate={status?.gameDate}
                currencySymbol={currencySymbol}
                onOpenEntity={(refKey, name, kind) => {
                  void handleOpenRef(refKey, kind ?? "person", name);
                }}
                onToast={pushToast}
                onAfterApply={() => {
                  void refreshFirstTeamSquadBackground();
                }}
              />
            )}

            {tab === "vault" && (
              <PreservationView
                records={vault}
                actionLog={actionLog}
                rules={freezes}
                connected={isReady}
                saveGuid={currentSaveGuid || undefined}
                saveLabel={careerSaveLabel}
                restoringIds={restoringIds}
                restoreProgress={restoreProgress}
                onRestoreRecords={handleRestoreVaultRecords}
                onClearRestored={handleClearRestoredVault}
                onClearActionLog={handleClearActionLog}
                onToast={pushToast}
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

            {tab === "autosim" && (
              <AutoSimView
                dark={dark}
                connected={isReady}
                readOnlyMode={readOnlyMode}
                saveGuid={currentSaveGuid || undefined}
                gameDate={status?.gameDate}
                clubName={status?.club?.name}
                onToast={handleQuickActionsToast}
                onSimActivityChange={handleAutoSimActivityChange}
                onRequestRefreshStatus={handleAutoSimRefreshStatus}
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
            bridgeSync={
              bridgeSync.supported
                ? {
                    supported: bridgeSync.supported,
                    status: bridgeSync.status,
                    busy: bridgeSync.busy,
                    installingBepInEx: bridgeSync.installingBepInEx,
                    bepinexProgressLabel: bridgeSync.bepinexProgress?.message,
                    canSaveAndQuit: isConnected && isReady,
                    onRefresh: () => void bridgeSync.refreshStatus(),
                    onSyncNow: () => void bridgeSync.syncNow(),
                    onInstallBepInEx: installBepInEx,
                    onSaveAndCloseThenSync: closeForBridgeSync,
                    onPickGameFolder: () => void bridgeSync.pickGameFolderAndSync(),
                  }
                : undefined
            }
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
            presets={presetsTemplates.presets}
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
                  `⚡ ${summaryLabel} (${res.elapsedMs ?? 0}ms)`,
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
                  res.error || "Bridge từ chối ghi vào game",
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
            onClose={handleCloseTemplateModal}
            onSave={(tpl) => {
              handleSaveTemplate(tpl);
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

      {/* Keyboard Shortcuts Help Modal */}
      {shortcutsModalOpen && (
        <Suspense fallback={null}>
          <ShortcutsModal
            open={shortcutsModalOpen}
            onClose={() => setShortcutsModalOpen(false)}
            dark={dark}
          />
        </Suspense>
      )}

      {/* RAM Injury Dictionary Modal */}
      {injuryDictState.open && (
        <Suspense fallback={null}>
          <InjuryDictionaryModal
            open={injuryDictState.open}
            onClose={handleCloseInjuryDictionary}
            injuries={injuryCatalog.injuries}
            loading={injuryCatalog.loading}
            onRefresh={() => {
              void injuryCatalog.refresh();
            }}
            dark={dark}
            initialQuery={injuryDictState.initialQuery}
          />
        </Suspense>
      )}

      {/* Custom Role Weighting Profile Editor Modal */}
      {roleWeightModalOpen && (
        <Suspense fallback={null}>
          <RoleWeightEditorModal
            open={roleWeightModalOpen}
            onClose={() => setRoleWeightModalOpen(false)}
            dark={dark}
            profiles={customWeightProfiles}
            activeProfileId={activeWeightProfileId}
            onSelectProfile={handleSelectWeightProfile}
            onSaveProfile={handleSaveWeightProfile}
            onDeleteProfile={handleDeleteWeightProfile}
          />
        </Suspense>
      )}

      {/* Topbar Quick Auto-Pilot Launch Confirmation Dialog */}
      <ConfirmDialog
        open={Boolean(autoConfirmPayload)}
        title="Khởi chạy Auto-Pilot nhanh?"
        icon={<Bot className="w-4.5 h-4.5" />}
        confirmLabel="Chạy Auto-Pilot ngay"
        cancelLabel="Hủy"
        busy={quickSimBusy === "auto"}
        secondaryAction={{
          label: "Mở cài đặt Auto-Sim",
          tone: "tonal",
          onClick: () => {
            setAutoConfirmPayload(null);
            handleNavigate("autosim");
          },
        }}
        message={
          autoConfirmPayload ? (
            <div className="space-y-2.5">
              <p>
                Xác nhận chạy theo cấu hình Auto-Sim đã lưu gần nhất:
              </p>
              <div className="surface-well rounded-xl p-3 space-y-1.5 text-[12px]">
                <div className="flex items-center justify-between gap-2">
                  <span className="ink-muted">Chế độ:</span>
                  <span className="font-semibold ink-primary">
                    {autoConfirmPayload.payload.mode === "holiday"
                      ? "Go on Holiday Native"
                      : "Auto-Pilot Thông minh"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="ink-muted">Mục tiêu dừng:</span>
                  <span className="font-semibold ink-primary text-right">
                    {autoConfirmPayload.summary}
                  </span>
                </div>
                {autoConfirmPayload.payload.mode !== "holiday" && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="ink-muted">Đấu nhanh (Instant Result):</span>
                    <span
                      className={`font-semibold ${
                        autoConfirmPayload.payload.instantResultEnabled
                          ? "text-emerald-400"
                          : "ink-secondary"
                      }`}
                    >
                      {autoConfirmPayload.payload.instantResultEnabled ? "Bật" : "Tắt"}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span className="ink-muted">Auto-Save trước khi chạy:</span>
                  <span
                    className={`font-semibold ${
                      autoConfirmPayload.payload.autoSaveBeforeStart
                        ? "text-amber-400"
                        : "ink-secondary"
                    }`}
                  >
                    {autoConfirmPayload.payload.autoSaveBeforeStart
                      ? "Bật (sẽ lưu đè file .fm)"
                      : "Tắt (không ghi đè save)"}
                  </span>
                </div>
              </div>
              {autoConfirmPayload.payload.autoSaveBeforeStart && (
                <div
                  className={`rounded-xl px-3 py-2 text-[11.5px] flex items-start gap-2 ${
                    dark
                      ? "bg-amber-500/16 text-amber-300"
                      : "bg-amber-500/14 text-amber-800"
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    Lưu ý: <strong>Auto-Save Checkpoint đang BẬT</strong> — FM27 sẽ lưu đè trực tiếp file save hiện tại trước khi bắt đầu mô phỏng.
                  </span>
                </div>
              )}
            </div>
          ) : null
        }
        onConfirm={() => void handleConfirmStartAutoPilot()}
        onCancel={() => {
          if (quickSimBusy !== "auto") setAutoConfirmPayload(null);
        }}
      />

      {/* Save Game / Quit Game Confirmation Dialogs */}
      <ConfirmDialog
        open={gameConfirmModal === "save"}
        title="Lưu game Football Manager 27?"
        icon={<Save className="w-4.5 h-4.5" />}
        confirmLabel="Lưu game ngay"
        cancelLabel="Hủy"
        busy={quickSimBusy === "save"}
        message={
          <div className="space-y-1.5">
            <p>
              Lưu tiến trình hiện tại
              {status?.club?.name ? (
                <>
                  {" "}của <strong className="ink-primary">{status.club.name}</strong>
                </>
              ) : null}
              {status?.gameDate ? (
                <>
                  {" "}(ngày <strong className="ink-primary">{formatIsoDateVi(status.gameDate)}</strong>)
                </>
              ) : null}{" "}
              vào file save đang mở trong FM27?
            </p>
            {autoSimRunning && (
              <p className="text-[11.5px] text-amber-400">
                Auto-Sim đang chạy sẽ được tạm dừng an toàn trước khi lưu.
              </p>
            )}
          </div>
        }
        onConfirm={() => void handleConfirmSaveGame()}
        onCancel={() => {
          if (quickSimBusy !== "save") setGameConfirmModal(null);
        }}
      />

      <ConfirmDialog
        open={gameConfirmModal === "quit"}
        title="Thoát Football Manager 27?"
        icon={<Power className="w-4.5 h-4.5" />}
        danger
        confirmLabel={isReady ? "Thoát không lưu" : "Thoát game"}
        cancelLabel="Hủy"
        busy={quickSimBusy === "quit"}
        secondaryAction={
          isReady
            ? {
                label: "Lưu & Thoát",
                tone: "primary",
                disabled: autoSimSaving,
                onClick: () => void handleConfirmQuitGame(true),
              }
            : undefined
        }
        message={
          isReady ? (
            <div className="space-y-1.5">
              <p>
                Bạn có chắc muốn thoát <strong className="ink-primary">Football Manager 27</strong>{" "}
                không? Mọi tiến trình chưa lưu
                {status?.club?.name ? (
                  <>
                    {" "}của <strong className="ink-primary">{status.club.name}</strong>
                  </>
                ) : null}
                {status?.gameDate ? (
                  <>
                    {" "}(ngày <strong className="ink-primary">{formatIsoDateVi(status.gameDate)}</strong>)
                  </>
                ) : null}{" "}
                sẽ bị mất nếu thoát mà không lưu.
              </p>
              <p className="text-[11.5px] ink-muted">
                Chọn <strong className="ink-primary">Lưu &amp; Thoát</strong> để FM27 tự lưu xong rồi mới đóng game an toàn.
              </p>
            </div>
          ) : (
            <p>
              Bạn có chắc muốn đóng tiến trình <strong className="ink-primary">Football Manager 27</strong> đang chạy không?
            </p>
          )
        }
        onConfirm={() => void handleConfirmQuitGame(false)}
        onCancel={() => {
          if (quickSimBusy !== "quit") setGameConfirmModal(null);
        }}
      />

      {/* First-Run 3-Step Onboarding & Setup Wizard */}
      <OnboardingWizard
        open={onboardingOpen}
        appVersion={APP_VERSION}
        dark={dark}
        isWindows={isWindows}
        isMac={isMac}
        isMaximized={isMaximized}
        onMinimizeWindow={() => desktopApi.minimize().catch(() => {})}
        onToggleMaximizeWindow={() => desktopApi.toggleMaximize().catch(() => {})}
        onCloseWindow={() => desktopApi.close().catch(() => {})}
        bridgeStatus={bridgeSync.status}
        bridgeBusy={bridgeSync.busy}
        installingBepInEx={bridgeSync.installingBepInEx}
        bepinexProgress={bridgeSync.bepinexProgress}
        bridgeErrorMessage={
          bridgeSync.notice?.kind === "error" ? bridgeSync.notice.message : null
        }
        fmProcessRunning={fmProcessRunning}
        launchingGame={quickSimBusy === "launch"}
        isConnected={isConnected}
        isReady={isReady}
        status={status}
        onRefreshGameDetection={async () => {
          await bridgeSync.refreshStatus();
          await refreshFmProcessStateRef.current();
        }}
        onPickGameFolder={async () => {
          await bridgeSync.pickGameFolderAndSync();
        }}
        onInstallBepInEx={async (hideConsole) => {
          await bridgeSync.installBepInExAndBridge({ hideConsole });
        }}
        onSyncBridgeNow={async () => {
          await bridgeSync.syncNow();
        }}
        onSaveAndCloseGame={async () => {
          await bridgeSync.saveAndCloseThenSync();
        }}
        onToggleBepInExConsole={async (hide) => {
          try {
            await desktopApi.setBepInExConsoleHidden(hide);
            pushToast(
              hide ? "Đã ẩn cửa sổ Console đen" : "Đã bật lại cửa sổ Console",
              "Cấu hình BepInEx.cfg sẽ có hiệu lực từ lần mở FM27 tiếp theo.",
              "success"
            );
          } catch (err) {
            pushToast(
              "Không thể cập nhật BepInEx.cfg",
              err instanceof Error ? err.message : String(err),
              "warning"
            );
          }
        }}
        onLaunchGame={isWindows ? handleLaunchGame : undefined}
        onComplete={(dontShowAgain) => {
          setOnboardingOpen(false);
          if (dontShowAgain) {
            setOnboardingCompleted(true);
          }
        }}
      />

      {/* Interactive Dismissible Toast Stack (Bottom-Right — Zero Overlap with Radar/Theme Menu!) */}
      {toastStackEl}
    </div>
    </PersonContextMenuProvider>
  );
}
