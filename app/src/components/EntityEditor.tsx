import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BarChart3,
  ChevronDown,
  Flag,
  Loader2,
  Lock,
  Search,
  Shirt,
  Snowflake,
  Sparkles,
  Table2,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import { bridgeApi } from "../api";
import type {
  CustomWeightProfile,
  DbSearchResult,
  DevSnapshot,
  EditorTableDetail,
  EntityKind,
  EntityResponse,
  FieldItem,
  FieldMetaResponse,
  FreezeRule,
  GlobalSearchResult,
  HeightUnit,
  MovePersonRequest,
  PersonSeasonStats,
  PresetItem,
  RamInjuryEntry,
  SimilarPlayerMatch,
  SimilarPlayersResponse,
  SpokenLanguageItem,
  SquadPlayer,
  SwapPlayersRequest,
  TableRowMutationRequest,
  TableRowMutationResult,
  ToastMsg,
  VaultRecord,
  WagePeriod,
  WeightUnit,
  YouthIntakeInfo,
} from "../types";
import {
  classifyEditorTab,
  computeRadarAxes,
  detectAttributeColumn,
  estimateAttributeLoad,
  formatFieldDisplay,
  formatPotentialBadge,
  getDynamicPaCeiling,
  isClubFacility20,
  isCorePlayerAttr20,
  isGoalkeeperEntity,
  isRecommendedCaField,
  isValidIsoDate,
  isWritableGameDate,
  NEGATIVE_HIDDEN_ATTR_RX,
  normalizeComparableValue,
  SKIP_SUPERSTAR_ATTR_RX,
} from "../utils/fieldMeta";
import {
  computePlayerPercentileProfile,
  parseWageNumeric,
  resolvePercentilePeers,
  type PercentilePlayerInput,
} from "../utils/customAnalytics";
import {
  computePlayerMetaScore,
  extractNumericAttrsFromFields,
  META_ATTR_CATEGORIES,
  type MetaScoreResult,
} from "../utils/metaScore";
import { predictPeakCa } from "../utils/peakCaPredictor";
import { BUILT_IN_PRESETS } from "../utils/presets";
import {
  buildNationDualDataFromRam,
  buildRamItemsFromNationDualChanges,
  NATION_DEVELOPMENT_OPTIONS,
  NATION_GAIN_TYPE_OPTIONS,
  NATION_IMPORTANCE_OPTIONS,
  NATION_RAM_READ_FIELDS,
} from "../utils/ramEntityMappers";
import {
  buildAttrDeltaChanges,
  computeRoleHighlightFit,
  detectPlayerNaturalPositions,
  EDITOR_POSITIONS,
  getRoleProfileById,
  pickBestRoleForPosition,
  rankRolesForPosition,
  type EditorPositionCode,
  type RolePhase,
} from "../utils/roleAttributes";
import { ATTR_LABELS_VI, type AttrKey } from "../utils/tacticalFit";
import { cleanPathLabel, formatMoney, matchesQuery, normalizeSearch } from "../utils/text";
import {
  ClubTeamsInspectorPanel,
  type ClubInspectorTeam,
  type ClubTeamQuickAction,
} from "./ClubTeamsInspectorPanel";
import { DevelopmentTrackerPanel } from "./DevelopmentTrackerPanel";
import { DynamicTablesPanel } from "./DynamicTablesPanel";
import {
  EditHistorySplitPanel,
  draftsToPendingEntries,
  vaultRecordsToAppliedEntries,
} from "./EditHistorySplitPanel";
import { canAllowIncreaseOnlyRule } from "../utils/freezeRules";
import {
  NationDualFootballPanel,
  type NationDualData,
} from "./NationDualFootballPanel";
import { PitchVisualizer } from "./PitchVisualizer";
import { SeasonStatsPanel } from "./SeasonStatsPanel";
import { SimilarPlayersModal } from "./SimilarPlayersModal";
import { PercentileProfileCard } from "./charts/PercentileProfileCard";
import { ClonePlayerModal } from "./entity/ClonePlayerModal";
import { ClubKitsPanel, LicensedKitsBanner } from "./entity/ClubKitsPanel";
import {
  EntityHiddenAttrMatrixStage,
  EntityThreeColumnAttrStage,
} from "./entity/EntityAttributeMatrices";
import {
  parseLicensedKitsInspectResponse,
  type LicensedKitsInspectState,
} from "../utils/clubKits";
import type { EntityFieldRenderContext } from "./entity/EntityAttrControls";
import { EntityExtendedActionsMenu } from "./entity/EntityExtendedActionsMenu";
import { renderCompactFieldPanels } from "./entity/EntityGeneralFieldRows";
import { EntityHeroCard } from "./entity/EntityHeroCard";
import { EntityModals } from "./entity/EntityModals";
import {
  ClubYouthIntakeCard,
  EntityBatchDock,
  PersonSpokenLanguagesStrip,
} from "./entity/EntityStageStrips";
import { PeakCaProjectionCard } from "./entity/PeakCaProjectionCard";
import { PersonIntelCard } from "./entity/PersonIntelCard";
import { TraitSuggestionsPanel } from "./entity/TraitSuggestionsPanel";
import { isTraitField } from "../utils/traitSuggestions";
import { WorldClubFinancePanel } from "./entity/WorldClubFinancePanel";
import {
  MANAGER_EXTENDED_ACTIONS,
  PLAYER_EXTENDED_ACTIONS,
  STAFF_EXTENDED_ACTIONS,
  type EditorTabDef,
  type ExtendedActionDef,
  type ExtendedActionGroupKey,
} from "./entity/entityActionDefs";
import {
  clampSafeNumeric,
  CLUB_BALANCE_EXCLUDE_RX,
  CLUB_BALANCE_RX,
  CLUB_TRANSFER_BUDGET_RX,
  CLUB_TRANSFER_EXCLUDE_RX,
  DOB_FIELD_RX,
  EditorSkeleton,
  HIDDEN_PERSONALITY_ATTR_RX,
  isCompactNumericAttr,
  isFloatNumericField,
  isHiddenNumericAttr20,
  STAFF_EXCLUDE_PATH_RX,
} from "./entity/entityHelpers";

export interface EntityEditorProps {
  entity: EntityResponse | null;
  loading: boolean;
  syncingDetails?: boolean;
  applying: boolean;
  instantMode: boolean;
  drafts: Record<string, string>;
  initialSubTab?: string;
  presets: PresetItem[];
  entityVaultMap: Record<string, VaultRecord>;
  entityFreezeMap: Record<string, FreezeRule>;
  onChangeField: (field: FieldItem, value: string) => void;
  onBatchChangeFields: (changes: Array<{ field: FieldItem; value: string }>) => void;
  onDiscardSingleDraft: (fieldId: string) => void;
  onApplyBatch: () => Promise<void>;
  onDiscardDrafts: () => void;
  onReload: () => void;
  onRunEntityAction: (action: string, label: string) => Promise<void>;
  onSavePreset: (name: string) => Promise<void>;
  onApplyPreset: (preset: PresetItem) => void;
  onRestoreField: (record: VaultRecord) => Promise<void>;
  onRestoreEntityAll: () => Promise<void>;
  onToggleFreezeField: (field: FieldItem, currentValue: string) => void;
  onSetFreezeFields?: (
    items: { field: FieldItem; value: string }[],
    freeze: boolean
  ) => void | Promise<void>;
  freezeAutoEnabled?: boolean;
  enforcingFreezes?: boolean;
  onEnableFreezeAuto?: () => void;
  onEnforceEntityFreezes?: () => Promise<void>;
  onOpenVault: () => void;
  dark: boolean;
  connected?: boolean;
  gameDate?: string;
  currencySymbol?: string;
  wagePeriod?: WagePeriod;
  heightUnit?: HeightUnit;
  weightUnit?: WeightUnit;
  injuryCatalog?: RamInjuryEntry[];
  onOpenInjuryDictionary?: (initialQuery?: string) => void;
  squad?: SquadPlayer[];
  onLoadFieldMeta?: (fieldId: string) => Promise<FieldMetaResponse>;
  onToggleOptionalField?: (field: FieldItem, ticked: boolean) => Promise<void>;
  onGlobalSearch?: (query: string) => Promise<GlobalSearchResult[]>;
  onMovePerson?: (req: MovePersonRequest) => Promise<boolean>;
  onRunEvent?: (
    event: string,
    label: string,
    target: string,
    refKey?: string,
    payload?: string,
    payloadType?: "string" | "int" | "bool"
  ) => Promise<void>;
  onUpdateFreezeTarget?: (
    ruleId: string,
    newValue: string,
    displayValue?: string
  ) => void;
  isManager?: boolean;
  managerUid?: number;
  onRunAction?: (
    action: string,
    label: string,
    target: string,
    refKey?: string,
    payload?: string,
    options?: { canonical?: boolean; choiceIndex?: number }
  ) => Promise<void>;
  onLoadTable?: (tableId: string) => Promise<EditorTableDetail>;
  onMutateTableRow?: (
    req: TableRowMutationRequest
  ) => Promise<TableRowMutationResult>;
  onSearchDbRecords?: (
    tableType: number,
    query: string,
    contextMode?: string
  ) => Promise<DbSearchResult[]>;
  onSetDbRecordField?: (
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
  ) => Promise<void>;
  onSetTableCellField?: (
    tableId: string,
    cell: FieldItem,
    value: string,
    meta?: { rowIndex?: number; cellIndex?: number }
  ) => Promise<{
    ok: boolean;
    value?: string;
    displayValue?: string;
    error?: string;
    reloadedTable?: EditorTableDetail;
  }>;
  onSwapPlayers?: (req: SwapPlayersRequest) => Promise<boolean>;
  onLoadPersonStats?: (refKey: string) => Promise<PersonSeasonStats>;
  onLoadYouthIntake?: (refKey?: string) => Promise<YouthIntakeInfo>;
  onOpenRelatedEntity?: (
    refKey: string,
    kind: EntityKind,
    name: string,
    uid?: number
  ) => void;
  devSnapshots?: DevSnapshot[];
  onCaptureDevSnapshot?: (entity: EntityResponse) => Promise<void>;
  onDeleteDevSnapshot?: (snapshotId: string) => Promise<void>;
  onExportDevSnapshots?: (
    entity: EntityResponse,
    snapshots: DevSnapshot[]
  ) => Promise<void>;
  onFindSimilarPlayers?: (
    refKey: string,
    opts?: {
      maxAge?: number;
      minPa?: number;
      freeAgent?: boolean;
      contractMonths?: number;
      limit?: number;
      gender?: "same" | "all" | "male" | "female";
    }
  ) => Promise<SimilarPlayersResponse>;
  onCompareSimilarPlayer?: (
    source: EntityResponse,
    match: SimilarPlayerMatch
  ) => void;
  myClubRefKey?: string;
  myClubName?: string;
  readOnlyMode?: boolean;
  onToast?: (
    title: string,
    detail?: string,
    tone?: ToastMsg["tone"]
  ) => void;
  onOpenTemplateFromEntity?: (entity: EntityResponse) => void;
  selectedBasketRefKeys?: ReadonlySet<string>;
  onToggleBasketPlayer?: (player: {
    refKey: string;
    uid: number;
    name: string;
    position?: string;
    clubName?: string;
    ca?: number;
    pa?: number;
    age?: number;
    isFemale?: boolean;
  }) => void;
  onSelectAllBasketPlayers?: (
    players: Array<{
      refKey: string;
      uid: number;
      name: string;
      position?: string;
      clubName?: string;
      ca?: number;
      pa?: number;
      age?: number;
      isFemale?: boolean;
    }>,
    selected: boolean
  ) => void;
  customWeightProfile?: CustomWeightProfile | null;
  onOpenRoleWeightEditor?: () => void;
}

export const EntityEditor: React.FC<EntityEditorProps> = ({
  entity,
  loading,
  syncingDetails = false,
  applying,
  instantMode,
  drafts,
  initialSubTab,
  presets,
  entityVaultMap,
  entityFreezeMap,
  onChangeField,
  onBatchChangeFields,
  onDiscardSingleDraft,
  onApplyBatch,
  onDiscardDrafts,
  onReload,
  onRunEntityAction,
  onSavePreset,
  onApplyPreset,
  onRestoreField,
  onRestoreEntityAll,
  onToggleFreezeField,
  onSetFreezeFields,
  freezeAutoEnabled = true,
  enforcingFreezes = false,
  onEnableFreezeAuto,
  onEnforceEntityFreezes,
  onOpenVault,
  dark,
  connected = true,
  gameDate,
  currencySymbol = "£",
  wagePeriod = "weekly",
  heightUnit = "cm",
  weightUnit = "kg",
  injuryCatalog,
  onOpenInjuryDictionary,
  squad,
  onLoadFieldMeta,
  onToggleOptionalField,
  onGlobalSearch,
  onMovePerson,
  onRunEvent,
  onUpdateFreezeTarget,
  isManager: isManagerProp,
  managerUid,
  onRunAction,
  onLoadTable,
  onMutateTableRow,
  onSearchDbRecords,
  onSetDbRecordField,
  onSetTableCellField,
  onSwapPlayers,
  onLoadPersonStats,
  onLoadYouthIntake,
  onOpenRelatedEntity,
  devSnapshots,
  onCaptureDevSnapshot,
  onDeleteDevSnapshot,
  onExportDevSnapshots,
  onFindSimilarPlayers,
  onCompareSimilarPlayer,
  myClubRefKey,
  myClubName,
  readOnlyMode = false,
  onToast,
  onOpenTemplateFromEntity,
  selectedBasketRefKeys,
  onToggleBasketPlayer,
  onSelectAllBasketPlayers,
  customWeightProfile = null,
  onOpenRoleWeightEditor,
}) => {
  const isClub = entity?.kind === "club";
  const isCompetition = entity?.kind === "competition";
  const isNation = entity?.kind === "nation";
  const isNationalTeam = entity?.kind === "national_team";
  const isNationLike = isNation || isNationalTeam;
  const isPerson = entity?.kind === "person";
  const isPlayer = isPerson && Boolean(entity?.isPlayer);
  const isStaff = isPerson && !isPlayer;
  const isManager = Boolean(
    isStaff &&
      (isManagerProp ||
        (managerUid !== undefined &&
          managerUid > 0 &&
          entity?.uid === managerUid) ||
        entity?.refKey === "manager")
  );

  const tableCount = entity?.tables?.length ?? 0;
  const hasTables = tableCount > 0;
  const hasKitColors = Boolean(
    isClub && entity?.fields.some((f) => f.isKitColor || f.isKitField)
  );
  const hasStatsTab = Boolean(isPlayer && onLoadPersonStats);
  const hasPlayerStaffTab = Boolean(
    isPlayer &&
      (entity?.isStaff ||
        entity?.fields.some((f) => f.group === "StaffDetailsSections"))
  );

  const isGk = useMemo(() => (entity ? isGoalkeeperEntity(entity) : false), [entity]);

  const matchedSquadPlayer = useMemo(() => {
    if (!entity || entity.kind !== "person" || !Array.isArray(squad) || squad.length === 0) {
      return undefined;
    }
    return squad.find(
      (p) =>
        (entity.refKey && p.refKey === entity.refKey) ||
        (entity.uid > 0 && p.uid === entity.uid)
    );
  }, [entity, squad]);

  const tabs: EditorTabDef[] = useMemo(() => {
    const tablesTab: EditorTabDef[] = hasTables
      ? [{ id: "tables", key: "tables", label: "Bảng", title: "Bảng dữ liệu động" }]
      : [];

    if (isClub) {
      return [
        { id: "primary", key: "finances", label: "Tài chính" },
        {
          id: "club_teams",
          key: "club_teams",
          label: "Đội bóng",
          title: "Các đội hình CLB (Đội 1, U21, U19, Nữ) & Thao tác nhanh",
        },
        ...(hasKitColors
          ? [
              {
                id: "club_kits",
                key: "club_kits",
                label: "Áo đấu",
                title: "Màu áo thi đấu",
              },
            ]
          : []),
        {
          id: "facilities",
          key: "facilities",
          label: "Cơ sở vật chất",
          title: "Cơ sở vật chất & Sân",
        },
        {
          id: "details",
          key: "details",
          label: "Chi tiết",
          title: "Chi tiết & Danh tiếng",
        },
        ...tablesTab,
      ];
    }
    if (isCompetition) {
      return [
        {
          id: "primary",
          key: "details",
          label: "Chi tiết",
          title: "Chi tiết & Danh tiếng",
        },
        {
          id: "finances",
          key: "finances",
          label: "Tài chính",
          title: "Tài chính & Tiền thưởng",
        },
        { id: "rules", key: "rules", label: "Luật lệ", title: "Luật & Quy định" },
        ...tablesTab,
      ];
    }
    if (isNationalTeam) {
      return [
        {
          id: "primary",
          key: "details",
          label: "Chi tiết",
          title: "Chi tiết & Danh tiếng",
        },
        { id: "youth", key: "youth", label: "Đội trẻ", title: "Đội trẻ & Xếp hạng" },
        {
          id: "finances",
          key: "finances",
          label: "Tài chính",
          title: "Tài chính & Liên đoàn",
        },
        ...tablesTab,
      ];
    }
    if (isNation) {
      return [
        {
          id: "primary",
          key: "details",
          label: "Chi tiết",
          title: "Chi tiết & Danh tiếng",
        },
        {
          id: "nation_dual",
          key: "nation_dual",
          label: "Nam & Nữ",
          title: "Bóng đá Nam & Nữ + Luật nhập tịch",
        },
        {
          id: "youth",
          key: "youth",
          label: "Đào tạo trẻ",
          title: "Đào tạo trẻ & Xếp hạng",
        },
        {
          id: "finances",
          key: "finances",
          label: "Kinh tế",
          title: "Kinh tế & Tài chính",
        },
        ...tablesTab,
      ];
    }
    if (isPlayer) {
      return [
        {
          id: "primary",
          key: "attributes",
          label: isGk ? "Thủ môn" : "Chỉ số",
          title: isGk ? "Thủ môn & CA/PA" : "Chỉ số & CA/PA",
        },
        { id: "hidden", key: "hidden", label: "Chỉ số ẩn" },
        {
          id: "positions",
          key: "positions",
          label: "Vị trí",
          title: "Vị trí & 2 Chân",
        },
        {
          id: "traits",
          key: "traits",
          label: "Thể lực",
          title: "Thể lực & Traits",
        },
        {
          id: "details",
          key: "details",
          label: "Hồ sơ",
          title: "Hồ sơ & Hợp đồng",
        },
        ...(hasPlayerStaffTab
          ? [
              {
                id: "staff",
                key: "staff",
                label: "Nhân sự (HLV)",
                title: "Chỉ số HLV (Cầu thủ kiêm HLV)",
              },
            ]
          : []),
        ...(hasStatsTab
          ? [
              {
                id: "stats",
                key: "stats",
                label: "Mùa giải",
                title: "Thống kê mùa giải",
              },
            ]
          : []),
        {
          id: "growth",
          key: "growth",
          label: "Tăng trưởng",
          title: "Nhật ký tăng trưởng",
        },
        ...tablesTab,
      ];
    }
    return [
      {
        id: "primary",
        key: "coaching",
        label: "Huấn luyện",
        title: "Năng lực & Huấn luyện",
      },
      {
        id: "hidden",
        key: "hidden",
        label: "Chỉ số ẩn",
        title: "Chỉ số ẩn & Xu hướng",
      },
      { id: "roles", key: "roles", label: "Vai trò", title: "Vai trò nhân viên" },
      { id: "details", key: "details", label: "Hồ sơ" },
      ...tablesTab,
    ];
  }, [
    isClub,
    isCompetition,
    isNation,
    isNationalTeam,
    isPlayer,
    isGk,
    hasTables,
    hasKitColors,
    hasStatsTab,
    hasPlayerStaffTab,
  ]);

  const [subTab, setSubTab] = useState<string>(() => {
    const matched = initialSubTab
      ? tabs.find((t) => t.id === initialSubTab || t.key === initialSubTab)
      : undefined;
    return matched ? matched.id : "primary";
  });
  const [filter, setFilter] = useState("");
  const [presetName, setPresetName] = useState("");
  const [savingPreset, setSavingPreset] = useState(false);
  const [showPresetModal, setShowPresetModal] = useState(false);
  const [showBoostMenu, setShowBoostMenu] = useState(false);
  const [showMoreActions, setShowMoreActions] = useState(false);
  const [moreActionsQuery, setMoreActionsQuery] = useState("");
  const [moreActionsGroupFilter, setMoreActionsGroupFilter] = useState<
    ExtendedActionGroupKey | "all"
  >("all");
  const [confirmDangerAction, setConfirmDangerAction] = useState<string | null>(null);
  const [showDiffPreview, setShowDiffPreview] = useState(false);
  const [showEditHistoryModal, setShowEditHistoryModal] = useState(false);
  const [undoingHistoryId, setUndoingHistoryId] = useState<string | null>(null);
  const [clubTeams, setClubTeams] = useState<ClubInspectorTeam[]>([]);
  const [loadingClubTeams, setLoadingClubTeams] = useState(false);
  const [clubTeamsError, setClubTeamsError] = useState<string | null>(null);
  const [clubTeamBusyAction, setClubTeamBusyAction] =
    useState<ClubTeamQuickAction | null>(null);
  const clubTeamsLoadedRefKeyRef = useRef<string | null>(null);
  const [nationRamValues, setNationRamValues] = useState<Record<string, string> | null>(
    null
  );
  const [loadingNationRam, setLoadingNationRam] = useState(false);
  const [nationRamError, setNationRamError] = useState<string | null>(null);
  const [savingNationRam, setSavingNationRam] = useState(false);
  const nationRamLoadedRefKeyRef = useRef<string | null>(null);
  const [licensedKitsState, setLicensedKitsState] =
    useState<LicensedKitsInspectState>({ status: "idle" });
  const [togglingLicensedKits, setTogglingLicensedKits] = useState(false);
  const [licensedKitsToggleError, setLicensedKitsToggleError] = useState<
    string | null
  >(null);
  const licensedKitsLoadedRefKeyRef = useRef<string | null>(null);
  const licensedKitsReqSeqRef = useRef(0);
  const [quickContractBusy, setQuickContractBusy] = useState<
    "move_my_club" | "release_free" | null
  >(null);

  // Direct Player Cloner & Person Intel compact drawer toggles
  const [cloneModalOpen, setCloneModalOpen] = useState(false);
  const [showPersonIntelDrawer, setShowPersonIntelDrawer] = useState(false);
  const [showPercentileCard, setShowPercentileCard] = useState(false);

  const loadClubTeamsData = useCallback(async () => {
    if (!entity || entity.kind !== "club" || !connected) return;
    clubTeamsLoadedRefKeyRef.current = entity.refKey;
    setLoadingClubTeams(true);
    setClubTeamsError(null);
    try {
      const res = await bridgeApi.ramClubTeams({
        uid: entity.uid,
        clubRefKey: entity.refKey,
      });
      if (res.ok && Array.isArray(res.teams)) {
        setClubTeams(
          res.teams.map((t) => ({
            id: t.id,
            index: t.index,
            uid: t.teamDbIndex,
            name: t.name,
            category: t.category,
            isFemale: t.isFemale,
            familiarity: t.familiarity ?? undefined,
            cohesion: t.cohesion ?? undefined,
            players: t.players.map((p) => ({
              refKey: p.refKey,
              uid: p.uid,
              name: p.name,
              sortName: p.name,
              ca: p.ca,
              pa: p.pa,
              height: 0,
              squadNumber: 0,
              position: p.position,
              age: p.age,
              morale: p.morale,
              sharpness: p.sharpness,
              condition: p.condition,
              fatigue: p.fatigue,
              value: p.value,
              wage: p.wage,
              isGoalkeeper: p.isGoalkeeper,
              isFemale: p.isFemale,
              isNewgen: p.isNewgen,
              isCaptain: p.isCaptain,
              isViceCaptain: p.isViceCaptain,
            })),
          }))
        );
      } else {
        setClubTeams([]);
        const errText = (res.error || "").trim();
        setClubTeamsError(
          /404|not found|unknown/i.test(errText)
            ? "Tính năng Đội bóng CLB cần bản FM27StudioBridge.dll mới nhất (tắt FM27, chạy deploy rồi mở lại game)."
            : errText ||
                "Bridge hiện tại chưa hỗ trợ đọc danh sách đội hình CLB (cần nạp FM27StudioBridge.dll mới nhất)."
        );
      }
    } catch (err) {
      setClubTeams([]);
      const rawMsg = err instanceof Error ? err.message : String(err);
      setClubTeamsError(
        /404|not found|unknown/i.test(rawMsg)
          ? "Tính năng Đội bóng CLB cần bản FM27StudioBridge.dll mới nhất (tắt FM27, chạy deploy rồi mở lại game)."
          : rawMsg || "Không thể đọc danh sách đội hình CLB từ game."
      );
    } finally {
      setLoadingClubTeams(false);
    }
  }, [entity, connected]);

  const loadNationRamData = useCallback(async () => {
    if (!entity || entity.kind !== "nation" || !connected || entity.uid <= 0) return;
    nationRamLoadedRefKeyRef.current = entity.refKey;
    setLoadingNationRam(true);
    setNationRamError(null);
    try {
      const res = await bridgeApi.ramEntityBatch({
        entityKind: "nation",
        items: NATION_RAM_READ_FIELDS.map((field) => ({
          uid: entity.uid,
          field,
          mode: "read" as const,
        })),
      });
      if (res.ok) {
        const next: Record<string, string> = {};
        for (const r of res.results) {
          if (r.ok) next[r.field] = r.value;
        }
        setNationRamValues(next);
      } else {
        setNationRamValues({});
        setNationRamError(res.error || "Không thể đọc dữ liệu Quốc gia từ game.");
      }
    } catch (err) {
      setNationRamValues({});
      setNationRamError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingNationRam(false);
    }
  }, [entity, connected]);

  const memoNationDualData = useMemo(
    () =>
      entity && entity.kind === "nation"
        ? buildNationDualDataFromRam(entity.uid, entity.name, nationRamValues ?? {})
        : null,
    [entity?.kind, entity?.uid, entity?.name, nationRamValues]
  );

  useEffect(() => {
    setClubTeams([]);
    setClubTeamsError(null);
    clubTeamsLoadedRefKeyRef.current = null;
    setNationRamValues(null);
    setNationRamError(null);
    nationRamLoadedRefKeyRef.current = null;
    licensedKitsReqSeqRef.current += 1;
    licensedKitsLoadedRefKeyRef.current = null;
    setLicensedKitsState({ status: "idle" });
    setLicensedKitsToggleError(null);
    setTogglingLicensedKits(false);
  }, [entity?.refKey]);

  const inspectLicensedKitsWithRetry = useCallback(
    async (
      targetRefKey: string,
      reqSeq: number
    ): Promise<LicensedKitsInspectState | null> => {
      // FM27's native binding queue needs ~2.5-3s to settle right after loading a full club entity.
      // Attempt 1 succeeds immediately when already settled; retries cover immediate post-load calls.
      const delays = [0, 600, 900, 1100, 1200];
      let lastRes: Awaited<ReturnType<typeof bridgeApi.inspectAction>> | null =
        null;
      for (let i = 0; i < delays.length; i += 1) {
        if (delays[i] > 0) {
          await new Promise((resolve) => setTimeout(resolve, delays[i]));
        }
        if (licensedKitsReqSeqRef.current !== reqSeq) return null;
        const res = await bridgeApi.inspectAction(
          "TeamContainerAllowLicensedKits",
          "ref",
          targetRefKey
        );
        if (licensedKitsReqSeqRef.current !== reqSeq) return null;
        lastRes = res;
        const parsed = parseLicensedKitsInspectResponse(res);
        if (parsed.status === "licensed" || parsed.status === "custom") {
          return parsed;
        }
        if (res.code !== "action_unavailable") {
          return parsed;
        }
      }
      return parseLicensedKitsInspectResponse(lastRes);
    },
    []
  );

  const loadClubLicensedKitsStatus = useCallback(
    async (force = false) => {
      if (!entity || entity.kind !== "club" || !connected || readOnlyMode) return;
      const targetRefKey = entity.refKey;
      if (!force && licensedKitsLoadedRefKeyRef.current === targetRefKey) return;
      licensedKitsLoadedRefKeyRef.current = targetRefKey;
      const reqSeq = ++licensedKitsReqSeqRef.current;
      setLicensedKitsState({ status: "loading" });
      setLicensedKitsToggleError(null);
      try {
        const inspected = await inspectLicensedKitsWithRetry(
          targetRefKey,
          reqSeq
        );
        if (!inspected || licensedKitsReqSeqRef.current !== reqSeq) return;
        setLicensedKitsState(inspected);
      } catch (err) {
        if (licensedKitsReqSeqRef.current !== reqSeq) return;
        setLicensedKitsState({
          status: "unavailable",
          message:
            err instanceof Error
              ? err.message
              : "Không đọc được trạng thái áo đấu bản quyền từ FM27.",
        });
      }
    },
    [entity, connected, readOnlyMode, inspectLicensedKitsWithRetry]
  );

  const handleToggleLicensedKits = useCallback(
    async (enableLicensed: boolean) => {
      if (!entity || entity.kind !== "club" || !connected || readOnlyMode) return;
      const targetRefKey = entity.refKey;
      const expectedStatus = enableLicensed ? "licensed" : "custom";
      const label = enableLicensed
        ? "Bật lại áo đấu bản quyền"
        : "Dùng màu áo tùy chỉnh";

      setTogglingLicensedKits(true);
      setLicensedKitsToggleError(null);
      const reqSeq = ++licensedKitsReqSeqRef.current;

      try {
        // Re-check live FM27 state first so we never accidentally flip an already-matching toggle
        const preCheck = await inspectLicensedKitsWithRetry(
          targetRefKey,
          reqSeq
        );
        if (!preCheck || licensedKitsReqSeqRef.current !== reqSeq) return;
        if (preCheck.status === expectedStatus) {
          licensedKitsLoadedRefKeyRef.current = targetRefKey;
          setLicensedKitsState(preCheck);
          onReload();
          return;
        }
        if (preCheck.status !== "licensed" && preCheck.status !== "custom") {
          licensedKitsLoadedRefKeyRef.current = targetRefKey;
          setLicensedKitsState(preCheck);
          setLicensedKitsToggleError(
            preCheck.status === "unavailable"
              ? preCheck.message
              : "Không đọc được trạng thái áo đấu bản quyền từ FM27."
          );
          return;
        }
        if (!preCheck.canToggle) {
          licensedKitsLoadedRefKeyRef.current = targetRefKey;
          setLicensedKitsState(preCheck);
          setLicensedKitsToggleError(
            preCheck.hint || "FM27 đang khóa thao tác đổi trạng thái áo đấu bản quyền."
          );
          return;
        }

        if (onRunAction) {
          await onRunAction(
            "TeamContainerAllowLicensedKits",
            label,
            "ref",
            targetRefKey,
            undefined,
            { canonical: true }
          );
        } else {
          const res = await bridgeApi.runAction(
            "TeamContainerAllowLicensedKits",
            "ref",
            targetRefKey,
            undefined,
            { canonical: true }
          );
          if (!res.ok) {
            throw new Error(res.error || "Không thể chuyển trạng thái áo đấu bản quyền.");
          }
          onReload();
        }

        let inspected = await inspectLicensedKitsWithRetry(
          targetRefKey,
          reqSeq
        );
        if (!inspected || licensedKitsReqSeqRef.current !== reqSeq) return;

        if (inspected.status !== expectedStatus) {
          await new Promise((resolve) => setTimeout(resolve, 260));
          if (licensedKitsReqSeqRef.current !== reqSeq) return;
          inspected = await inspectLicensedKitsWithRetry(targetRefKey, reqSeq);
          if (!inspected || licensedKitsReqSeqRef.current !== reqSeq) return;
        }

        licensedKitsLoadedRefKeyRef.current = targetRefKey;
        setLicensedKitsState(inspected);
        if (inspected.status !== expectedStatus) {
          setLicensedKitsToggleError(
            "FM27 chưa xác nhận đổi trạng thái áo bản quyền. Hãy thử kiểm tra lại."
          );
        }
      } catch (err) {
        if (licensedKitsReqSeqRef.current !== reqSeq) return;
        setLicensedKitsToggleError(
          err instanceof Error ? err.message : String(err)
        );
        // Re-sync live status so UI always reflects FM27 reality
        try {
          const synced = await inspectLicensedKitsWithRetry(
            targetRefKey,
            reqSeq
          );
          if (synced && licensedKitsReqSeqRef.current === reqSeq) {
            setLicensedKitsState(synced);
          }
        } catch {
          // keep current state on sync failure
        }
      } finally {
        if (licensedKitsReqSeqRef.current === reqSeq) {
          setTogglingLicensedKits(false);
        }
      }
    },
    [
      entity,
      connected,
      readOnlyMode,
      onRunAction,
      onReload,
      inspectLicensedKitsWithRetry,
    ]
  );

  useEffect(() => {
    const wantsKitStatus =
      subTab === "club_kits" ||
      subTab === "all" ||
      filter.trim().length > 0;
    if (
      wantsKitStatus &&
      entity?.kind === "club" &&
      hasKitColors &&
      connected &&
      !readOnlyMode &&
      licensedKitsLoadedRefKeyRef.current !== entity.refKey
    ) {
      void loadClubLicensedKitsStatus();
    }
  }, [
    subTab,
    filter,
    entity?.kind,
    entity?.refKey,
    hasKitColors,
    connected,
    readOnlyMode,
    loadClubLicensedKitsStatus,
  ]);

  useEffect(() => {
    if (
      subTab === "club_teams" &&
      entity?.kind === "club" &&
      connected &&
      clubTeamsLoadedRefKeyRef.current !== entity.refKey &&
      !loadingClubTeams
    ) {
      void loadClubTeamsData();
    }
  }, [subTab, entity?.kind, entity?.refKey, connected, loadingClubTeams, loadClubTeamsData]);

  useEffect(() => {
    if (
      subTab === "nation_dual" &&
      entity?.kind === "nation" &&
      connected &&
      nationRamLoadedRefKeyRef.current !== entity.refKey &&
      !loadingNationRam
    ) {
      void loadNationRamData();
    }
  }, [
    subTab,
    entity?.kind,
    entity?.refKey,
    connected,
    loadingNationRam,
    loadNationRamData,
  ]);

  const [copiedUid, setCopiedUid] = useState(false);
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [restoringAll, setRestoringAll] = useState(false);
  const [boostingYouth, setBoostingYouth] = useState(false);
  const [youthBoostMsg, setYouthBoostMsg] = useState<string | null>(null);
  const [scrubPreview, setScrubPreview] = useState<{
    fieldId: string;
    value: number;
  } | null>(null);

  // Smooth range slider drag state (commits ONE undo step on release!)
  const [sliderDrag, setSliderDrag] = useState<{
    fieldId: string;
    value: string;
  } | null>(null);
  const sliderDragRef = useRef<{ field: FieldItem; value: string } | null>(null);

  // Native Color Picker text draft & debounced wheel preview (keyed by stableKey)
  const [colorTextDrafts, setColorTextDrafts] = useState<Record<string, string>>({});
  const [colorPickerPreview, setColorPickerPreview] = useState<{
    fieldKey: string;
    value: string;
  } | null>(null);
  const colorCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingColorCommitRef = useRef<{ field: FieldItem; value: string } | null>(
    null
  );

  // Native Date Picker intermediate typing buffer (keyed by stableKey)
  const [dateTextDrafts, setDateTextDrafts] = useState<Record<string, string>>({});

  // Lazy-loaded Enum options cache + error + Optional field toggle state (ALL keyed by stableKey!)
  const [openEnumKey, setOpenEnumKey] = useState<string | null>(null);
  const [enumSearch, setEnumSearch] = useState("");
  const [fieldMetaCache, setFieldMetaCache] = useState<
    Map<string, FieldMetaResponse>
  >(() => new Map());
  const [fieldMetaError, setFieldMetaError] = useState<Record<string, string>>({});
  const [loadingMetaKey, setLoadingMetaKey] = useState<string | null>(null);
  const [optionalTickedOverride, setOptionalTickedOverride] = useState<
    Record<string, boolean>
  >({});
  const [togglingOptionalKey, setTogglingOptionalKey] = useState<string | null>(
    null
  );
  const activeEntityRefKeyRef = useRef<string | undefined>(entity?.refKey);
  activeEntityRefKeyRef.current = entity?.refKey;

  // Transfer / Future Transfer / Advanced Loan / Manager Modal state
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferMode, setTransferMode] = useState<"permanent" | "loan">("permanent");
  const [transferTargetKind, setTransferTargetKind] = useState<
    "club" | "national_team"
  >("club");
  const [transferClubQuery, setTransferClubQuery] = useState("");
  const [transferClubResults, setTransferClubResults] = useState<
    GlobalSearchResult[]
  >([]);
  const [transferSearching, setTransferSearching] = useState(false);
  const [transferSearchError, setTransferSearchError] = useState<string | null>(
    null
  );
  const [transferFormError, setTransferFormError] = useState<string | null>(null);
  const [selectedTransferClub, setSelectedTransferClub] =
    useState<GlobalSearchResult | null>(null);
  const [transferFee, setTransferFee] = useState("");
  const [transferSquadNumber, setTransferSquadNumber] = useState("");
  const [transferDate, setTransferDate] = useState("");
  const [showAdvancedClauses, setShowAdvancedClauses] = useState(false);
  const [transferBuyBackPrice, setTransferBuyBackPrice] = useState("");
  const [transferSellOnPercent, setTransferSellOnPercent] = useState("");
  const [loanEndDate, setLoanEndDate] = useState("");
  const [loanMonthlyFee, setLoanMonthlyFee] = useState("");
  const [loanWagePercent, setLoanWagePercent] = useState("");
  const [loanFeeToBuy, setLoanFeeToBuy] = useState("");
  const [loanCanBeRecalled, setLoanCanBeRecalled] = useState(true);
  const [loanCanPlayCupMatches, setLoanCanPlayCupMatches] = useState(true);
  const [loanCanPlayAgainstParentClub, setLoanCanPlayAgainstParentClub] =
    useState(false);
  const [submittingTransfer, setSubmittingTransfer] = useState(false);
  const submittingTransferRef = useRef(false);
  const transferSearchSeqRef = useRef(0);

  // Swap Players Modal state
  const [showSwapModal, setShowSwapModal] = useState(false);
  const [swapQuery, setSwapQuery] = useState("");
  const [swapResults, setSwapResults] = useState<GlobalSearchResult[]>([]);
  const [swapSearching, setSwapSearching] = useState(false);
  const [swapSearchError, setSwapSearchError] = useState<string | null>(null);
  const [selectedSwapPlayer, setSelectedSwapPlayer] =
    useState<GlobalSearchResult | null>(null);
  const [swapFormError, setSwapFormError] = useState<string | null>(null);
  const [submittingSwap, setSubmittingSwap] = useState(false);
  const submittingSwapRef = useRef(false);
  const swapSearchSeqRef = useRef(0);

  // Database Record Picker Modal state (for dbrecord fields)
  const [dbPickerField, setDbPickerField] = useState<FieldItem | null>(null);
  const [dbPickerQuery, setDbPickerQuery] = useState("");
  const [dbPickerResults, setDbPickerResults] = useState<DbSearchResult[]>([]);
  const [dbPickerSearching, setDbPickerSearching] = useState(false);
  const [dbPickerError, setDbPickerError] = useState<string | null>(null);
  const [dbPickerSubmitError, setDbPickerSubmitError] = useState<string | null>(
    null
  );
  const [dbPickerSubmitting, setDbPickerSubmitting] = useState(false);
  const [clearingDbFieldKey, setClearingDbFieldKey] = useState<string | null>(null);
  const dbPickerSeqRef = useRef(0);
  const dbPickerSubmittingRef = useRef(false);

  // Club Youth Intake Preview state
  const [youthIntake, setYouthIntake] = useState<YouthIntakeInfo | null>(null);
  const [youthIntakeLoading, setYouthIntakeLoading] = useState(false);
  const [youthIntakeError, setYouthIntakeError] = useState<string | null>(null);
  const youthIntakeSeqRef = useRef(0);
  const youthIntakeLoadedRefKeyRef = useRef<string | null>(null);
  const youthIntakeInFlightKeyRef = useRef<string | null>(null);

  // Person Spoken Languages Strip state (RAM direct read, degrades silently if unavailable)
  const [personLanguages, setPersonLanguages] = useState<SpokenLanguageItem[]>([]);
  const [personPrimaryLangIndex, setPersonPrimaryLangIndex] = useState<
    number | null
  >(null);
  const [loadingPersonLanguages, setLoadingPersonLanguages] = useState(false);
  const personLangSeqRef = useRef(0);
  const visitedTablesOnEntityRef = useRef(false);
  const prevLangTabEntityRef = useRef<string | undefined>(undefined);

  // Nickname Modal state (EventFmxChangeNickname)
  const [showNicknameModal, setShowNicknameModal] = useState(false);
  const [nicknameInput, setNicknameInput] = useState("");
  const [nicknameError, setNicknameError] = useState<string | null>(null);
  const [submittingNickname, setSubmittingNickname] = useState(false);
  const submittingNicknameRef = useRef(false);

  // Similar Players ("Tìm truyền nhân / Bản sao") Modal state
  const [similarModalOpen, setSimilarModalOpen] = useState(false);

  // Player 12-Slice Flat Pizza Drawer toggle (6-axis Radar always remains visible in Hero)
  const [showPizzaPanel, setShowPizzaPanel] = useState(false);

  // Position & Role Attribute Highlighting (FM27 In-Possession & Out-of-Possession Key/Preferable)
  const [highlightPos, setHighlightPos] = useState<EditorPositionCode | null>(null);
  const [highlightPhase, setHighlightPhase] = useState<RolePhase>("ip");
  const [highlightRoleId, setHighlightRoleId] = useState<string | null>(null);
  const [highlightMuted, setHighlightMuted] = useState(false);
  const [hideNonRoleAttrs, setHideNonRoleAttrs] = useState(false);
  const [showRolePicker, setShowRolePicker] = useState(false);
  const anchoredAutoPosRef = useRef<{
    refKey: string;
    pos: EditorPositionCode;
  } | null>(null);
  const anchoredAutoRoleRef = useRef<Map<string, string>>(new Map());

  const refYear = useMemo(() => {
    const trimmed = (gameDate ?? "").trim();
    if (isValidIsoDate(trimmed)) {
      return parseInt(trimmed.slice(0, 4), 10);
    }
    const yearMatch = /\b(19\d{2}|20\d{2}|21\d{2})\b/.exec(trimmed);
    if (yearMatch) {
      return parseInt(yearMatch[1], 10);
    }
    return new Date().getFullYear();
  }, [gameDate]);

  const boostMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const rolePickerRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabsRef = useRef<EditorTabDef[]>(tabs);
  tabsRef.current = tabs;
  const scrubPreviewRef = useRef<{ fieldId: string; value: number } | null>(null);
  const editedInSessionRef = useRef<Map<string, string>>(new Map());
  const focusedFieldIdRef = useRef<string | null>(null);
  const prevEntityFieldValsRef = useRef<Map<string, string>>(new Map());
  const enumBaselineRef = useRef<
    Map<string, { value: string; displayValue: string }>
  >(new Map());
  const enumBaselineEntityKeyRef = useRef<string | undefined>(undefined);

  const commitSliderDragRef = useRef<() => void>(() => {});
  commitSliderDragRef.current = () => {
    const pending = sliderDragRef.current;
    if (!pending) return;
    sliderDragRef.current = null;
    setSliderDrag(null);
    const currentCommitted =
      drafts[pending.field.id] !== undefined
        ? drafts[pending.field.id]
        : pending.field.value;
    if (pending.value !== currentCommitted) {
      editedInSessionRef.current.delete(pending.field.id);
      onChangeField(pending.field, pending.value);
    }
  };

  const flushPendingColorCommitRef = useRef<() => void>(() => {});
  flushPendingColorCommitRef.current = () => {
    if (colorCommitTimerRef.current) {
      clearTimeout(colorCommitTimerRef.current);
      colorCommitTimerRef.current = null;
    }
    const pending = pendingColorCommitRef.current;
    if (!pending) return;
    pendingColorCommitRef.current = null;
    setColorPickerPreview(null);
    if (
      pending.field.isKitColor &&
      (!connected || readOnlyMode || (isClub && licensedKitsState.status === "licensed"))
    ) {
      return;
    }
    const liveField =
      entity?.fields.find((item) => item.stableKey === pending.field.stableKey) ??
      pending.field;
    const currentCommitted =
      drafts[liveField.id] !== undefined ? drafts[liveField.id] : liveField.value;
    if (pending.value !== currentCommitted) {
      editedInSessionRef.current.delete(liveField.id);
      onChangeField(liveField, pending.value);
    }
  };

  // Window release listeners so range slider drags always commit cleanly even if released outside
  const isSliderDragging = sliderDrag !== null;
  useEffect(() => {
    if (!isSliderDragging) return;
    const handlePointerEnd = () => commitSliderDragRef.current();
    window.addEventListener("pointerup", handlePointerEnd);
    window.addEventListener("mouseup", handlePointerEnd);
    window.addEventListener("touchend", handlePointerEnd);
    return () => {
      window.removeEventListener("pointerup", handlePointerEnd);
      window.removeEventListener("mouseup", handlePointerEnd);
      window.removeEventListener("touchend", handlePointerEnd);
    };
  }, [isSliderDragging]);

  // Reset stale UI state cleanly whenever entity or requested initialSubTab changes
  useEffect(() => {
    setFilter("");
    setShowPresetModal(false);
    setShowBoostMenu(false);
    setShowMoreActions(false);
    setMoreActionsQuery("");
    setMoreActionsGroupFilter("all");
    setConfirmDangerAction(null);
    setShowDiffPreview(false);
    setScrubPreview(null);
    scrubPreviewRef.current = null;
    sliderDragRef.current = null;
    setSliderDrag(null);
    editedInSessionRef.current.clear();
    focusedFieldIdRef.current = null;
    setColorTextDrafts({});
    setColorPickerPreview(null);
    setDateTextDrafts({});
    pendingColorCommitRef.current = null;
    if (colorCommitTimerRef.current) {
      clearTimeout(colorCommitTimerRef.current);
      colorCommitTimerRef.current = null;
    }
    setOpenEnumKey(null);
    setEnumSearch("");
    setFieldMetaCache(new Map());
    setFieldMetaError({});
    setLoadingMetaKey(null);
    setOptionalTickedOverride({});
    setTogglingOptionalKey(null);
    setShowTransferModal(false);
    setTransferMode("permanent");
    setTransferTargetKind("club");
    setTransferClubQuery("");
    setTransferClubResults([]);
    setSelectedTransferClub(null);
    setTransferFee("");
    setTransferSquadNumber("");
    setTransferDate("");
    setShowAdvancedClauses(false);
    setTransferBuyBackPrice("");
    setTransferSellOnPercent("");
    setLoanEndDate("");
    setLoanMonthlyFee("");
    setLoanWagePercent("");
    setLoanFeeToBuy("");
    setLoanCanBeRecalled(true);
    setLoanCanPlayCupMatches(true);
    setLoanCanPlayAgainstParentClub(false);
    setTransferSearchError(null);
    setTransferFormError(null);
    setShowSwapModal(false);
    setSwapQuery("");
    setSwapResults([]);
    setSelectedSwapPlayer(null);
    setSwapSearchError(null);
    setSwapFormError(null);
    setDbPickerField(null);
    setDbPickerQuery("");
    setDbPickerResults([]);
    setDbPickerError(null);
    setDbPickerSubmitError(null);
    setClearingDbFieldKey(null);
    setYouthIntake(null);
    setYouthIntakeError(null);
    setYouthIntakeLoading(false);
    setYouthBoostMsg(null);
    setBoostingYouth(false);
    youthIntakeLoadedRefKeyRef.current = null;
    youthIntakeInFlightKeyRef.current = null;
    youthIntakeSeqRef.current += 1;
    setShowNicknameModal(false);
    setNicknameInput("");
    setNicknameError(null);
    setSimilarModalOpen(false);
    setCloneModalOpen(false);
    setShowPersonIntelDrawer(false);
    setShowPercentileCard(false);
    setHighlightPos(null);
    setHighlightPhase("ip");
    setHighlightRoleId(null);
    setShowRolePicker(false);
    anchoredAutoPosRef.current = null;
    anchoredAutoRoleRef.current.clear();

    const matched = initialSubTab
      ? tabsRef.current.find((t) => t.id === initialSubTab || t.key === initialSubTab)
      : undefined;
    setSubTab(matched ? matched.id : "primary");
  }, [entity?.refKey, entity?.kind, isPlayer, initialSubTab]);

  useEffect(() => {
    if (!isPlayer && subTab === "growth") {
      setSubTab("primary");
    }
  }, [isPlayer, subTab]);

  useEffect(() => {
    if (!connected && showMoreActions) {
      setShowMoreActions(false);
      setConfirmDangerAction(null);
    }
  }, [connected, showMoreActions]);

  useEffect(() => {
    editedInSessionRef.current.clear();
  }, [instantMode]);

  // Sync editedInSessionRef against entity.fields value changes when unfocused
  // and track initial enum (value, displayValue) baselines per entity.
  useEffect(() => {
    if (!entity) {
      enumBaselineRef.current.clear();
      enumBaselineEntityKeyRef.current = undefined;
      prevEntityFieldValsRef.current.clear();
      editedInSessionRef.current.clear();
      return;
    }

    const nextFieldVals = new Map<string, string>();
    const validIds = new Set<string>();
    for (const f of entity.fields) {
      validIds.add(f.id);
      nextFieldVals.set(f.id, f.value);
      const prevVal = prevEntityFieldValsRef.current.get(f.id);
      if (
        prevVal !== undefined &&
        prevVal !== f.value &&
        focusedFieldIdRef.current !== f.id
      ) {
        editedInSessionRef.current.delete(f.id);
      }
    }
    for (const key of Array.from(editedInSessionRef.current.keys())) {
      if (!validIds.has(key)) {
        editedInSessionRef.current.delete(key);
      }
    }
    prevEntityFieldValsRef.current = nextFieldVals;

    if (enumBaselineEntityKeyRef.current !== entity.refKey) {
      enumBaselineRef.current.clear();
      enumBaselineEntityKeyRef.current = entity.refKey;
    }
    for (const f of entity.fields) {
      if (f.semanticType !== "enum" && f.kind !== "enum") continue;
      const key = `${entity.refKey}::${f.stableKey}`;
      const existing = enumBaselineRef.current.get(key);
      if (!existing || f.displayValue !== existing.displayValue) {
        enumBaselineRef.current.set(key, {
          value: f.value,
          displayValue: f.displayValue,
        });
      }
    }

    // Clear optimistic optional overrides once entity reflects live isOptionalFieldTicked
    setOptionalTickedOverride((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next = { ...prev };
      for (const f of entity.fields) {
        if (
          f.stableKey in next &&
          f.isOptionalFieldTicked !== undefined &&
          f.isOptionalFieldTicked === next[f.stableKey]
        ) {
          delete next[f.stableKey];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [entity]);

  // Dismiss Hero action popovers & Role Picker on outside click or Escape
  const hasHeroPopoverOpen =
    showBoostMenu || showMoreActions || showRolePicker;
  useEffect(() => {
    if (!hasHeroPopoverOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        showBoostMenu &&
        boostMenuRef.current &&
        !boostMenuRef.current.contains(target)
      ) {
        setShowBoostMenu(false);
      }
      if (
        showMoreActions &&
        moreMenuRef.current &&
        !moreMenuRef.current.contains(target)
      ) {
        setShowMoreActions(false);
        setConfirmDangerAction(null);
      }
      if (
        showRolePicker &&
        rolePickerRef.current &&
        !rolePickerRef.current.contains(target)
      ) {
        setShowRolePicker(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        setShowBoostMenu(false);
        setShowMoreActions(false);
        setShowRolePicker(false);
        setConfirmDangerAction(null);
      }
    };
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [
    hasHeroPopoverOpen,
    showBoostMenu,
    showMoreActions,
    showRolePicker,
  ]);

  // Dismiss Preset tray, Diff preview, Enum dropdown, Transfer, Swap, DB Picker & Nickname modals on Escape
  const hasClosableOverlay =
    showTransferModal ||
    showSwapModal ||
    Boolean(dbPickerField) ||
    showNicknameModal ||
    Boolean(openEnumKey) ||
    showPresetModal ||
    showDiffPreview;

  useEffect(() => {
    if (!hasClosableOverlay) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key !== "Escape") return;
      if (dbPickerField) {
        if (!dbPickerSubmittingRef.current && !dbPickerSubmitting) {
          setDbPickerField(null);
        }
        return;
      }
      if (showSwapModal) {
        if (!submittingSwapRef.current && !submittingSwap) {
          setShowSwapModal(false);
        }
        return;
      }
      if (showTransferModal) {
        if (!submittingTransferRef.current && !submittingTransfer) {
          setShowTransferModal(false);
        }
        return;
      }
      if (showNicknameModal) {
        if (!submittingNicknameRef.current && !submittingNickname) {
          setShowNicknameModal(false);
        }
        return;
      }
      if (openEnumKey) {
        setOpenEnumKey(null);
        return;
      }
      if (showPresetModal) {
        setShowPresetModal(false);
        return;
      }
      if (showDiffPreview) {
        setShowDiffPreview(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [
    hasClosableOverlay,
    dbPickerField,
    dbPickerSubmitting,
    showSwapModal,
    submittingSwap,
    showTransferModal,
    showNicknameModal,
    openEnumKey,
    showPresetModal,
    showDiffPreview,
    submittingTransfer,
    submittingNickname,
  ]);

  // Live debounced Club / National Team search for Transfer / Loan / Manager modal
  useEffect(() => {
    if (!showTransferModal) return;
    const targetFilterKind: "club" | "national_team" = isManager
      ? transferTargetKind
      : "club";
    if (!onGlobalSearch && !(targetFilterKind === "club" && onSearchDbRecords)) {
      return;
    }
    if (!connected) {
      transferSearchSeqRef.current += 1;
      setTransferSearching(false);
      setTransferSearchError(
        targetFilterKind === "national_team"
          ? "Chưa kết nối FM27 — không thể tìm Đội tuyển QG."
          : "Chưa kết nối FM27 — không thể tìm CLB."
      );
      return;
    }
    const q = transferClubQuery.trim();
    if (q.length < 2) {
      transferSearchSeqRef.current += 1;
      setTransferClubResults([]);
      setTransferSearching(false);
      setTransferSearchError(null);
      return;
    }

    const seq = ++transferSearchSeqRef.current;
    setTransferSearching(true);
    setTransferSearchError(null);

    const timer = setTimeout(async () => {
      try {
        if (targetFilterKind === "club" && onSearchDbRecords) {
          let vtaMatched: GlobalSearchResult[] = [];
          try {
            const dbRes = await onSearchDbRecords(3, q, "move_club");
            if (transferSearchSeqRef.current !== seq) return;
            if (Array.isArray(dbRes) && dbRes.length > 0) {
              const seen = new Set<string>();
              for (const item of dbRes) {
                if (!item || !item.refKey) continue;
                const dedupKey = item.refKey.trim().toLowerCase();
                if (!dedupKey || seen.has(dedupKey)) continue;
                seen.add(dedupKey);
                vtaMatched.push({
                  refKey: item.refKey,
                  name: item.name,
                  uid: item.uid,
                  kind: "club",
                  ...(item.isFemale !== undefined ? { isFemale: item.isFemale } : {}),
                });
              }
            }
          } catch {
            if (transferSearchSeqRef.current !== seq) return;
            vtaMatched = [];
          }

          if (vtaMatched.length > 0) {
            setTransferClubResults(vtaMatched);
            return;
          }
        }

        if (!onGlobalSearch) {
          setTransferClubResults([]);
          return;
        }
        const res = await onGlobalSearch(q);
        if (transferSearchSeqRef.current !== seq) return;
        const matched = Array.isArray(res)
          ? res.filter((r) => r.kind === targetFilterKind)
          : [];
        setTransferClubResults(matched);
      } catch (err) {
        if (transferSearchSeqRef.current !== seq) return;
        setTransferClubResults([]);
        const msg =
          err instanceof Error && err.message.trim() ? err.message.trim() : "";
        setTransferSearchError(
          msg ||
            (targetFilterKind === "national_team"
              ? "Không thể tìm Đội tuyển QG lúc này — kiểm tra kết nối FM27 Bridge."
              : "Không thể tìm CLB lúc này — kiểm tra kết nối FM27 Bridge.")
        );
      } finally {
        if (transferSearchSeqRef.current === seq) {
          setTransferSearching(false);
        }
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [
    showTransferModal,
    transferClubQuery,
    transferTargetKind,
    isManager,
    onGlobalSearch,
    onSearchDbRecords,
    connected,
  ]);

  // Live debounced Player B search for Swap Players modal
  useEffect(() => {
    if (!showSwapModal || !onGlobalSearch) return;
    if (!connected) {
      swapSearchSeqRef.current += 1;
      setSwapSearching(false);
      setSwapSearchError("Chưa kết nối FM27 — không thể tìm cầu thủ.");
      return;
    }
    const q = swapQuery.trim();
    if (q.length < 2) {
      swapSearchSeqRef.current += 1;
      setSwapResults([]);
      setSwapSearching(false);
      setSwapSearchError(null);
      return;
    }

    const seq = ++swapSearchSeqRef.current;
    const currentUid = entity?.uid;
    const currentRefKey = entity?.refKey;
    setSwapSearching(true);
    setSwapSearchError(null);

    const timer = setTimeout(async () => {
      try {
        const res = await onGlobalSearch(q);
        if (swapSearchSeqRef.current !== seq) return;
        const people = Array.isArray(res)
          ? res.filter(
              (r) =>
                r.kind === "person" &&
                r.uid !== currentUid &&
                r.refKey !== currentRefKey
            )
          : [];
        setSwapResults(people);
      } catch (err) {
        if (swapSearchSeqRef.current !== seq) return;
        setSwapResults([]);
        const msg =
          err instanceof Error && err.message.trim() ? err.message.trim() : "";
        setSwapSearchError(
          msg || "Không thể tìm cầu thủ lúc này — kiểm tra kết nối FM27 Bridge."
        );
      } finally {
        if (swapSearchSeqRef.current === seq) {
          setSwapSearching(false);
        }
      }
    }, 220);

    return () => clearTimeout(timer);
  }, [
    showSwapModal,
    swapQuery,
    onGlobalSearch,
    connected,
    entity?.uid,
    entity?.refKey,
  ]);

  // Live debounced DB record search for dbrecord Field Picker modal
  const onSearchDbRecordsRef = useRef(onSearchDbRecords);
  onSearchDbRecordsRef.current = onSearchDbRecords;
  const onLoadYouthIntakeRef = useRef(onLoadYouthIntake);
  onLoadYouthIntakeRef.current = onLoadYouthIntake;

  const runDbFieldSearch = useCallback(
    async (tableType: number, query: string) => {
      const searcher = onSearchDbRecordsRef.current;
      if (!searcher) {
        setDbPickerResults([]);
        setDbPickerError("Chưa hỗ trợ tìm kiếm bản ghi DB.");
        return;
      }
      if (!connected) {
        setDbPickerResults([]);
        setDbPickerError("Chưa kết nối FM27 — không thể tìm bản ghi DB.");
        return;
      }
      const seq = ++dbPickerSeqRef.current;
      setDbPickerSearching(true);
      setDbPickerError(null);
      try {
        const contextMode =
          tableType === 25 && (isClub || isNationalTeam) ? "comp_team" : undefined;
        const res = await searcher(tableType, query.trim(), contextMode);
        if (dbPickerSeqRef.current !== seq) return;
        setDbPickerResults(Array.isArray(res) ? res : []);
      } catch (err) {
        if (dbPickerSeqRef.current !== seq) return;
        setDbPickerResults([]);
        setDbPickerError(
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : "Không thể tìm bản ghi cơ sở dữ liệu từ FM27 Bridge."
        );
      } finally {
        if (dbPickerSeqRef.current === seq) {
          setDbPickerSearching(false);
        }
      }
    },
    [connected, isClub, isNationalTeam]
  );

  useEffect(() => {
    if (!dbPickerField) return;
    const tableType =
      dbPickerField.dbTableType !== undefined && dbPickerField.dbTableType >= 0
        ? dbPickerField.dbTableType
        : 3;
    const delay = dbPickerQuery.trim() === "" ? 40 : 220;
    const timer = setTimeout(() => {
      void runDbFieldSearch(tableType, dbPickerQuery);
    }, delay);
    return () => clearTimeout(timer);
  }, [dbPickerField, dbPickerQuery, runDbFieldSearch]);

  // Club Youth Intake loader & auto-load when opening Facilities / All tab
  const loadYouthIntake = useCallback(
    async (targetRefKey?: string) => {
      const loader = onLoadYouthIntakeRef.current;
      if (!loader) return;
      if (!connected) {
        setYouthIntakeError("Chưa kết nối FM27 — không thể đọc dự báo lứa trẻ.");
        return;
      }
      const key = targetRefKey || "__club__";
      const seq = ++youthIntakeSeqRef.current;
      youthIntakeInFlightKeyRef.current = key;
      setYouthIntakeLoading(true);
      setYouthIntakeError(null);
      try {
        const data = await loader(targetRefKey);
        if (youthIntakeSeqRef.current !== seq) return;
        if (!data || !data.ok) {
          setYouthIntakeError(
            data?.error?.trim() ||
              "Không thể đọc thông tin lứa cầu thủ trẻ từ FM27 Bridge."
          );
          return;
        }
        setYouthIntake(data);
        youthIntakeLoadedRefKeyRef.current = key;
      } catch (err) {
        if (youthIntakeSeqRef.current !== seq) return;
        setYouthIntakeError(
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : "Lỗi khi đọc dự báo lứa cầu thủ trẻ từ FM27 Bridge."
        );
      } finally {
        if (youthIntakeSeqRef.current === seq) {
          youthIntakeInFlightKeyRef.current = null;
          setYouthIntakeLoading(false);
        }
      }
    },
    [connected]
  );

  const activeTabObj =
    tabs.find((t) => t.id === subTab || t.key === subTab) ?? tabs[0];

  const hasYouthIntakeHandler = Boolean(onLoadYouthIntake);
  const hasEntity = Boolean(entity);
  const entityRefKey = entity?.refKey;
  const entityUid = entity?.uid;
  const hasLanguageTable = useMemo(
    () => Boolean(entity?.tables?.some((t) => t.dbTableType === 8)),
    [entity?.tables]
  );

  const fetchPersonLanguages = useCallback(
    async (targetRefKey: string, targetUid?: number) => {
      if (!connected || !targetRefKey) return;
      const seq = ++personLangSeqRef.current;
      setLoadingPersonLanguages(true);
      try {
        const hasCanonicalPersonRef = /^(?:p_|db_)/i.test(targetRefKey);
        const validUid =
          typeof targetUid === "number" &&
          Number.isFinite(targetUid) &&
          targetUid > 0
            ? Math.trunc(targetUid)
            : undefined;
        const res = await bridgeApi.getRamPersonLanguages(
          hasCanonicalPersonRef
            ? { refKeys: [targetRefKey], uids: validUid ? [validUid] : undefined }
            : validUid
            ? { uids: [validUid] }
            : { refKeys: [targetRefKey] }
        );
        if (personLangSeqRef.current !== seq) return;
        if (!res?.ok || !Array.isArray(res.items) || res.items.length === 0) {
          setPersonLanguages([]);
          setPersonPrimaryLangIndex(null);
          return;
        }
        const item = res.items[0];
        setPersonLanguages(Array.isArray(item?.languages) ? item.languages : []);
        setPersonPrimaryLangIndex(
          typeof item?.primaryLanguageIndex === "number" &&
            item.primaryLanguageIndex >= 0
            ? item.primaryLanguageIndex
            : null
        );
      } catch {
        if (personLangSeqRef.current !== seq) return;
        setPersonLanguages([]);
        setPersonPrimaryLangIndex(null);
      } finally {
        if (personLangSeqRef.current === seq) {
          setLoadingPersonLanguages(false);
        }
      }
    },
    [connected]
  );

  // Fetch spoken languages via direct RAM read whenever viewing a Person
  useEffect(() => {
    if (!hasEntity || !isPerson || !entityRefKey || !connected) {
      personLangSeqRef.current += 1;
      setPersonLanguages([]);
      setPersonPrimaryLangIndex(null);
      setLoadingPersonLanguages(false);
      visitedTablesOnEntityRef.current = false;
      return;
    }
    visitedTablesOnEntityRef.current = false;
    setPersonLanguages([]);
    setPersonPrimaryLangIndex(null);
    void fetchPersonLanguages(entityRefKey, entityUid);
    return () => {
      personLangSeqRef.current += 1;
    };
  }, [hasEntity, isPerson, entityRefKey, entityUid, connected, fetchPersonLanguages]);

  // Re-fetch spoken languages when returning to Details / All tab after visiting Tables tab
  useEffect(() => {
    const prevEntityKey = prevLangTabEntityRef.current;
    prevLangTabEntityRef.current = entityRefKey;
    if (prevEntityKey !== entityRefKey) {
      visitedTablesOnEntityRef.current = initialSubTab === "tables";
      return;
    }
    if (activeTabObj.key === "tables") {
      visitedTablesOnEntityRef.current = true;
      return;
    }
    if (
      visitedTablesOnEntityRef.current &&
      (activeTabObj.key === "details" || activeTabObj.key === "all") &&
      hasEntity &&
      isPerson &&
      entityRefKey &&
      connected
    ) {
      visitedTablesOnEntityRef.current = false;
      void fetchPersonLanguages(entityRefKey, entityUid);
    }
  }, [
    activeTabObj.key,
    initialSubTab,
    hasEntity,
    isPerson,
    entityRefKey,
    entityUid,
    connected,
    fetchPersonLanguages,
  ]);

  useEffect(() => {
    if (!hasEntity || !isClub || !hasYouthIntakeHandler || !connected) return;
    if (activeTabObj.key !== "facilities" && activeTabObj.key !== "all") return;
    const key = entityRefKey || "__club__";
    if (
      youthIntakeLoadedRefKeyRef.current === key ||
      youthIntakeInFlightKeyRef.current === key
    ) {
      return;
    }
    void loadYouthIntake(entityRefKey);
  }, [
    hasEntity,
    entityRefKey,
    isClub,
    hasYouthIntakeHandler,
    connected,
    activeTabObj.key,
    loadYouthIntake,
  ]);

  // Cleanup timers and invalidate in-flight async requests on unmount
  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      if (colorCommitTimerRef.current) clearTimeout(colorCommitTimerRef.current);
      youthIntakeSeqRef.current += 1;
      youthIntakeInFlightKeyRef.current = null;
      personLangSeqRef.current += 1;
      dbPickerSeqRef.current += 1;
      transferSearchSeqRef.current += 1;
      swapSearchSeqRef.current += 1;
    };
  }, []);

  const fieldById = useMemo(() => {
    const map = new Map<string, FieldItem>();
    if (entity) {
      for (const f of entity.fields) {
        map.set(f.id, f);
      }
    }
    return map;
  }, [entity]);

  // Pending changed drafts (filtered to genuine changes)
  const pendingDraftEntries = useMemo(() => {
    const list: Array<{ fieldId: string; field: FieldItem; nextValue: string }> = [];
    for (const [fieldId, nextValue] of Object.entries(drafts)) {
      const f = fieldById.get(fieldId);
      if (!f) continue;
      if (nextValue === f.value) continue;
      list.push({ fieldId, field: f, nextValue });
    }
    return list;
  }, [drafts, fieldById]);

  const pendingCount = pendingDraftEntries.length;

  useEffect(() => {
    if (pendingCount === 0 && showDiffPreview) {
      setShowDiffPreview(false);
    }
  }, [pendingCount, showDiffPreview]);

  const activeVaultCount = useMemo(
    () => Object.values(entityVaultMap).filter((r) => !r.restored).length,
    [entityVaultMap]
  );

  // Preset category matching
  const presetCategory = useMemo(() => {
    if (isClub) return "Club";
    if (isCompetition) return "Competition";
    if (isNationLike) return "Nation";
    if (isPlayer) return "Player";
    return "Staff";
  }, [isClub, isCompetition, isNationLike, isPlayer]);

  const builtInCategoryPresets = useMemo(
    () =>
      BUILT_IN_PRESETS.filter(
        (p) => p.category.toLowerCase() === presetCategory.toLowerCase()
      ),
    [presetCategory]
  );

  const customCategoryPresets = useMemo(
    () =>
      presets.filter(
        (p) =>
          !p.builtIn && p.category.toLowerCase() === presetCategory.toLowerCase()
      ),
    [presets, presetCategory]
  );

  // FM-Arena Meta Score, Peak CA Projection, Share Card & FBref Percentile Profile
  const effectiveFields = useMemo(() => {
    if (!entity) return [];
    if (Object.keys(drafts).length === 0) return entity.fields;
    return entity.fields.map((f) =>
      drafts[f.id] !== undefined ? { ...f, value: drafts[f.id] } : f
    );
  }, [entity, drafts]);

  const numericAttrs = useMemo(() => {
    if (!entity || !isPerson) return {} as Partial<Record<string, number>>;
    return extractNumericAttrsFromFields(effectiveFields);
  }, [entity, isPerson, effectiveFields]);

  const personProfileMeta = useMemo(() => {
    if (!entity || !isPerson) {
      return {
        ca: 0,
        pa: 0,
        age: undefined as number | undefined,
        position: "",
        clubName: undefined as string | undefined,
        nationality: undefined as string | undefined,
        nationalTeam: undefined as string | undefined,
        valueText: undefined as string | undefined,
        weeklyWageNumeric: undefined as number | undefined,
        naturalFitness: undefined as number | undefined,
        determination: undefined as number | undefined,
        topAttrs: [] as Array<{ label: string; value: number }>,
      };
    }

    let caVal = entity.ca ?? 0;
    let paVal = entity.pa ?? 0;
    let caFound = false;
    let paFound = false;
    let ageFromField: number | undefined;
    let dobIso: string | undefined;
    let positionFromField: string | undefined;
    let clubFromField: string | undefined;
    let nationalityFromField: string | undefined;
    let nationalTeamFromField: string | undefined;
    let youthNationalTeam: string | undefined;
    let declaredForNation: boolean | undefined;
    let valueFromField: string | undefined;
    let wageFromField: number | undefined;

    for (const f of effectiveFields) {
      const n = normalizeSearch(f.name);
      if (
        !caFound &&
        f.semanticType === "ability200" &&
        !(isPlayer && f.group === "StaffDetailsSections") &&
        !/\b(danh gia|judg\w*)\b/i.test(n) &&
        (/^(current ability|nang luc hien tai|kha nang hien tai|diem ca|ca)$/i.test(n) ||
          (/\b(current ability|nang luc hien tai)\b/i.test(n) &&
            !/\b(recommended|de xuat)\b/i.test(n)))
      ) {
        const parsed = parseInt((f.value || "").trim(), 10);
        if (Number.isFinite(parsed)) {
          caVal = parsed;
          caFound = true;
        }
      } else if (
        !paFound &&
        f.semanticType === "ability200" &&
        !(isPlayer && f.group === "StaffDetailsSections") &&
        !/\b(danh gia|judg\w*)\b/i.test(n) &&
        (/^(potential ability|tiem nang|nang luc tiem nang|kha nang tiem nang|diem pa|pa)$/i.test(n) ||
          /\b(potential ability|tiem nang)\b/i.test(n))
      ) {
        const parsed = parseInt((f.value || "").trim(), 10);
        if (Number.isFinite(parsed)) {
          paVal = parsed;
          paFound = true;
        }
      }

      if (ageFromField === undefined && /^(tuoi|age)$/i.test(n)) {
        const parsed = parseInt((f.value || "").trim(), 10);
        if (Number.isFinite(parsed) && parsed >= 14 && parsed <= 85) {
          ageFromField = parsed;
        }
      }
      if (!dobIso && DOB_FIELD_RX.test(n)) {
        const candidate = (f.value || "").trim();
        if (isValidIsoDate(candidate)) {
          dobIso = candidate;
        }
      }
      if (
        !positionFromField &&
        f.kind === "string" &&
        /^(vi tri|position|positions)$/i.test(n)
      ) {
        const txt = (f.displayValue || f.value || "").trim();
        if (txt && txt !== "—") positionFromField = txt;
      }
      if (
        !clubFromField &&
        /^(cau lac bo|clb|club|current club|clb hien tai|cau lac bo hien tai)$/i.test(n)
      ) {
        const txt = (f.displayValue || "").trim();
        if (txt && txt !== "—" && !/^(?:db_\d+_\d+|c_\d+|ref_)/i.test(txt)) {
          clubFromField = txt;
        }
      }
      if (
        !nationalityFromField &&
        /^(quoc tich|nationality|nation|quoc gia)$/i.test(n)
      ) {
        const txt = (f.displayValue || "").trim();
        if (txt && txt !== "—" && !/^(?:db_\d+_\d+|n_\d+|ref_)/i.test(txt)) {
          nationalityFromField = txt;
        }
      }
      if (/^(da chon doi tuyen quoc gia|declared for nation)$/i.test(n)) {
        const value = f.value.trim().toLowerCase();
        if (value === "true" || value === "false") declaredForNation = value === "true";
      }
      const isSeniorTeam = /^(doi tuyen quoc gia|doi tuyen quoc gia da chon|national team|declared nation)$/i.test(n);
      const isYouthTeam = /^(doi tuyen quoc gia da chon o cap do tre|declared nation at youth level|youth declared nation)$/i.test(n);
      if (isSeniorTeam || isYouthTeam) {
        const name = (f.displayValue || f.value).trim();
        if (name && !/^(?:tim kiem|search|—|-|none|null|0|true|false|(?:db|dbr|n|nat|ntc|ref)_.*)$/i.test(normalizeSearch(name))) {
          if (isSeniorTeam) nationalTeamFromField = name;
          else youthNationalTeam = name;
        }
      }
      if (
        !valueFromField &&
        (f.semanticType === "currency" ||
          /\b(gia tri|market value|transfer value)\b/i.test(n)) &&
        /\b(gia tri|value)\b/i.test(n) &&
        !/\b(luong|wage|release|giai phong|asking|yeu cau|bonus|thuong|fee|phi)\b/i.test(n)
      ) {
        const disp = (f.displayValue || "").trim();
        const rawNum = parseFloat((f.value || "").trim());
        if (Number.isFinite(rawNum) && rawNum > 0) {
          valueFromField = formatMoney(rawNum, currencySymbol);
        } else if (disp && disp !== "—") {
          valueFromField = disp;
        }
      }
      if (wageFromField === undefined && f.semanticType === "wage") {
        const parsed =
          parseWageNumeric(f.value) ?? parseWageNumeric(f.displayValue);
        if (parsed !== null && parsed > 0) {
          wageFromField = parsed;
        }
      }
    }

    let resolvedAge: number | undefined =
      typeof matchedSquadPlayer?.age === "number" && matchedSquadPlayer.age > 0
        ? matchedSquadPlayer.age
        : ageFromField;
    if (resolvedAge === undefined && dobIso) {
      const birthYear = parseInt(dobIso.slice(0, 4), 10);
      const birthMonth = parseInt(dobIso.slice(5, 7), 10);
      const birthDay = parseInt(dobIso.slice(8, 10), 10);
      let curYear = refYear;
      let curMonth = 7;
      let curDay = 1;
      const trimmedDate = (gameDate ?? "").trim();
      if (isValidIsoDate(trimmedDate)) {
        curYear = parseInt(trimmedDate.slice(0, 4), 10);
        curMonth = parseInt(trimmedDate.slice(5, 7), 10);
        curDay = parseInt(trimmedDate.slice(8, 10), 10);
      } else {
        const now = new Date();
        curYear = now.getFullYear();
        curMonth = now.getMonth() + 1;
        curDay = now.getDate();
      }
      let calc = curYear - birthYear;
      if (curMonth < birthMonth || (curMonth === birthMonth && curDay < birthDay)) {
        calc -= 1;
      }
      if (calc >= 14 && calc <= 85) {
        resolvedAge = calc;
      }
    }

    let resolvedPosition = (matchedSquadPlayer?.position ?? "").trim();
    if (!resolvedPosition && isPlayer) {
      const naturals = detectPlayerNaturalPositions(
        effectiveFields,
        (f) => f.value,
        isGk
      );
      if (naturals.length > 0) {
        resolvedPosition = naturals
          .slice(0, 2)
          .map((p) => p.code)
          .join("/");
      }
    }
    if (!resolvedPosition && positionFromField) {
      resolvedPosition = positionFromField;
    }
    if (!resolvedPosition) {
      resolvedPosition = isGk ? "GK" : isPlayer ? "PLAYER" : "STAFF";
    }

    const resolvedWage =
      wageFromField ??
      (() => {
        const w = parseWageNumeric(matchedSquadPlayer?.wage);
        return w !== null && w > 0 ? w : undefined;
      })();

    const naturalFitness =
      typeof numericAttrs.naturalFitness === "number" &&
      Number.isFinite(numericAttrs.naturalFitness)
        ? numericAttrs.naturalFitness
        : undefined;
    const determination =
      typeof numericAttrs.determination === "number" &&
      Number.isFinite(numericAttrs.determination)
        ? numericAttrs.determination
        : undefined;

    const gkKeySet = new Set<string>(META_ATTR_CATEGORIES[3].keys);
    const topAttrs = Object.entries(numericAttrs)
      .filter(([k, v]) => {
        if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return false;
        const isGkAttr = gkKeySet.has(k);
        return isGk
          ? isGkAttr ||
              k === "agility" ||
              k === "concentration" ||
              k === "positioning" ||
              k === "anticipation"
          : !isGkAttr;
      })
      .map(([k, v]) => ({
        label: ATTR_LABELS_VI[k as AttrKey] ?? k,
        value: v as number,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);

    const nationality = nationalityFromField || matchedSquadPlayer?.nationality;
    return {
      ca: caVal,
      pa: paVal,
      age: resolvedAge,
      position: resolvedPosition,
      clubName: clubFromField || (matchedSquadPlayer ? myClubName : undefined),
      nationality,
      nationalTeam: nationalTeamFromField ??
        (declaredForNation ? nationality : undefined) ??
        (youthNationalTeam ? `${youthNationalTeam} (tuyển trẻ)` : undefined) ??
        (declaredForNation === false ? "Chưa chọn" : undefined),
      valueText: matchedSquadPlayer?.value || valueFromField,
      weeklyWageNumeric: resolvedWage,
      naturalFitness,
      determination,
      topAttrs,
    };
  }, [
    entity,
    isPerson,
    isPlayer,
    isGk,
    effectiveFields,
    matchedSquadPlayer,
    refYear,
    gameDate,
    currencySymbol,
    myClubName,
    numericAttrs,
  ]);

  const metaResult = useMemo<MetaScoreResult | null>(() => {
    if (!entity || !isPerson) return null;
    return computePlayerMetaScore(
      {
        ca: personProfileMeta.ca,
        pa: personProfileMeta.pa,
        age: personProfileMeta.age,
        position: personProfileMeta.position,
        isGoalkeeper: isGk,
        attrs: numericAttrs,
      },
      customWeightProfile
    );
  }, [
    entity,
    isPerson,
    personProfileMeta.ca,
    personProfileMeta.pa,
    personProfileMeta.age,
    personProfileMeta.position,
    isGk,
    numericAttrs,
    customWeightProfile,
  ]);

  const projectedPeakCa = useMemo<number | undefined>(() => {
    if (!entity || !isPerson) return undefined;
    if (personProfileMeta.ca <= 0 && personProfileMeta.pa === 0) return undefined;
    const proj = predictPeakCa({
      age: personProfileMeta.age ?? 22,
      ca: personProfileMeta.ca,
      pa: personProfileMeta.pa,
      isGoalkeeper: isGk,
      naturalFitness: personProfileMeta.naturalFitness,
      determination: personProfileMeta.determination,
      weeklyWage: personProfileMeta.weeklyWageNumeric,
    });
    return proj.realisticPeakCa;
  }, [
    entity,
    isPerson,
    personProfileMeta.age,
    personProfileMeta.ca,
    personProfileMeta.pa,
    personProfileMeta.naturalFitness,
    personProfileMeta.determination,
    personProfileMeta.weeklyWageNumeric,
    isGk,
  ]);

  const percentileProfile = useMemo(() => {
    if (!entity || !isPerson || !Array.isArray(squad) || squad.length < 4) {
      return null;
    }
    const cleanAttrs: Record<string, number> = {};
    for (const [k, v] of Object.entries(numericAttrs)) {
      if (typeof v === "number" && Number.isFinite(v)) {
        cleanAttrs[k] = v;
      }
    }
    const target: PercentilePlayerInput = {
      uid: entity.uid,
      refKey: entity.refKey,
      ca: personProfileMeta.ca,
      pa: personProfileMeta.pa,
      age: personProfileMeta.age,
      position: personProfileMeta.position,
      isGoalkeeper: isGk,
      wage: personProfileMeta.weeklyWageNumeric ?? matchedSquadPlayer?.wage,
      attrs: cleanAttrs,
    };
    const pool: PercentilePlayerInput[] = squad.map((p) => ({
      uid: p.uid,
      refKey: p.refKey,
      ca: p.ca,
      pa: p.pa,
      age: p.age,
      position: p.position,
      isGoalkeeper: p.isGoalkeeper,
      wage: p.wage,
    }));
    const { peers, poolLabel } = resolvePercentilePeers(target, pool);
    const metrics = computePlayerPercentileProfile(target, pool);
    if (metrics.length === 0) return null;
    const avgPct = Math.round(
      metrics.reduce((acc, m) => acc + m.percentile, 0) / metrics.length
    );
    return {
      metrics,
      poolLabel,
      poolSize: peers.length,
      avgPct,
    };
  }, [
    entity,
    isPerson,
    squad,
    numericAttrs,
    personProfileMeta.ca,
    personProfileMeta.pa,
    personProfileMeta.age,
    personProfileMeta.position,
    personProfileMeta.weeklyWageNumeric,
    isGk,
    matchedSquadPlayer?.wage,
  ]);

  // Clean Skeleton Loading Overlay whenever loading is true (NEVER leave previous entity editable!)
  if (loading) {
    return <EditorSkeleton />;
  }

  if (!entity) {
    return (
      <div className="surface-card rounded-xl px-6 py-10 text-center animate-enter">
        <div className="w-10 h-10 rounded-xl surface-elevated mx-auto mb-3 flex items-center justify-center">
          <Sparkles className="w-5 h-5 text-accent" />
        </div>
        <div className="text-[14.5px] font-bold ink-primary mb-1">
          Chưa chọn đối tượng chỉnh sửa
        </div>
        <div className="text-[12px] ink-secondary max-w-md mx-auto leading-relaxed">
          Chọn một cầu thủ từ Đội hình, tìm kiếm trong Database, hoặc bấm{" "}
          <span className="font-semibold ink-primary">
            &ldquo;Đọc màn hình FM27&rdquo;
          </span>{" "}
          trên thanh công cụ để tải trực tiếp từ game.
        </div>
      </div>
    );
  }

  const getValue = (f: FieldItem): string =>
    drafts[f.id] !== undefined ? drafts[f.id] : f.value;

  const commitFieldChange = (f: FieldItem, nextValue: string) => {
    editedInSessionRef.current.delete(f.id);
    onChangeField(f, nextValue);
  };

  const commitBatchChanges = (
    changes: Array<{ field: FieldItem; value: string }>
  ) => {
    for (const item of changes) {
      editedInSessionRef.current.delete(item.field.id);
    }
    onBatchChangeFields(changes);
  };

  const getVaultRecord = (f: FieldItem): VaultRecord | undefined => {
    const rec =
      entityVaultMap[f.stableKey] ??
      entityVaultMap[`${f.path}::${f.name}`] ??
      entityVaultMap[f.id] ??
      entityVaultMap[f.stableKey.toLowerCase()];
    return rec && !rec.restored ? rec : undefined;
  };

  const getFreezeRule = (f: FieldItem): FreezeRule | undefined => {
    return (
      entityFreezeMap[f.stableKey] ??
      entityFreezeMap[`${f.path}::${f.name}`] ??
      entityFreezeMap[f.id] ??
      entityFreezeMap[f.stableKey.toLowerCase()]
    );
  };

  const hasFreezeValueConflict = (
    f: FieldItem,
    currentVal: string,
    rule?: FreezeRule
  ): boolean => {
    if (!rule || !rule.enabled) return false;
    const trimmed = currentVal.trim();
    if (trimmed === "" || trimmed === "-" || trimmed === "+") return false;
    if (rule.allowIncreaseOnly && canAllowIncreaseOnlyRule(rule)) {
      const rawTarget = String(rule.targetValue ?? "").trim();
      const liveNum = Number(trimmed);
      const targetNum = rawTarget !== "" ? Number(rawTarget) : Number.NaN;
      if (
        Number.isFinite(liveNum) &&
        Number.isFinite(targetNum) &&
        liveNum >= targetNum
      ) {
        return false;
      }
    }
    return (
      normalizeComparableValue(f, trimmed) !==
      normalizeComparableValue(f, rule.targetValue)
    );
  };

  const isSearching = filter.trim().length > 0;
  const isProfileOrAllTab =
    !isSearching &&
    (activeTabObj.key === "details" || activeTabObj.key === "all");

  // Active & genuinely drifted freeze rules on the currently open entity.
  // Subtract fields already repaired in local batch drafts so the strip never contradicts the rows.
  const enabledEntityFreezeCount = Object.values(entityFreezeMap).filter(
    (r) => r.enabled
  ).length;
  const driftedFrozenItems =
    enabledEntityFreezeCount > 0
      ? entity.fields
          .map((f) => {
            const rule = getFreezeRule(f);
            if (!rule?.enabled || f.isReadOnly) return null;
            if (!hasFreezeValueConflict(f, f.value, rule)) return null;
            const draftVal = drafts[f.id];
            if (
              draftVal !== undefined &&
              !hasFreezeValueConflict(f, draftVal, rule)
            ) {
              return null;
            }
            return {
              field: f,
              rule,
              tabKey: classifyEditorTab(f, entity.kind, isPlayer),
            };
          })
          .filter(
            (x): x is { field: FieldItem; rule: FreezeRule; tabKey: string } =>
              x !== null
          )
      : [];
  const driftedFrozenCount = driftedFrozenItems.length;
  const rcaField = isPlayer
    ? entity.fields.find((f) => isRecommendedCaField(f))
    : undefined;
  const liveRca = rcaField
    ? parseInt(getValue(rcaField) || "0", 10) || 0
    : 0;

  // Non-empty displayable fields
  const allDisplayableFields = entity.fields.filter(
    (f) => !(f.kind === "null" && !f.value && !f.displayValue)
  );

  // Global search across ALL tabs when filter is non-empty!
  const visibleFields = allDisplayableFields.filter((f) => {
    if (isSearching) {
      const kitLabel = f.isKitColor || f.isKitField ? " Áo đấu" : "";
      return matchesQuery(
        `${f.name} ${f.path} ${cleanPathLabel(f.path)} ${f.displayValue}${kitLabel}`,
        filter
      );
    }
    if (activeTabObj.key === "all") return true;
    return classifyEditorTab(f, entity.kind, isPlayer) === activeTabObj.key;
  });

  // Tab counts for quiet navigation awareness
  const tabCounts: Record<string, number> = {};
  for (const t of tabs) {
    if (t.key === "all") {
      tabCounts[t.id] = allDisplayableFields.length;
    } else if (t.key === "tables") {
      tabCounts[t.id] = tableCount;
    } else if (t.key === "stats") {
      tabCounts[t.id] = 0;
    } else if (t.key === "growth") {
      tabCounts[t.id] = devSnapshots?.length ?? 0;
    } else {
      tabCounts[t.id] = allDisplayableFields.filter(
        (f) => classifyEditorTab(f, entity.kind, isPlayer) === t.key
      ).length;
    }
  }

  // Key header metrics (live reflecting drafts — strictly ability200, never Staff Judging!)
  const caField = entity.fields.find((f) => {
    if (f.semanticType !== "ability200") return false;
    if (isPlayer && f.group === "StaffDetailsSections") return false;
    const n = normalizeSearch(f.name);
    if (/\b(danh gia|judg\w*)\b/i.test(n)) return false;
    return (
      /^(current ability|nang luc hien tai|kha nang hien tai|diem ca|ca)$/i.test(
        n
      ) ||
      (/\b(current ability|nang luc hien tai)\b/i.test(n) &&
        !/\b(recommended|de xuat)\b/i.test(n))
    );
  });

  const paField = entity.fields.find((f) => {
    if (f.semanticType !== "ability200") return false;
    if (isPlayer && f.group === "StaffDetailsSections") return false;
    const n = normalizeSearch(f.name);
    if (/\b(danh gia|judg\w*)\b/i.test(n)) return false;
    return (
      /^(potential ability|tiem nang|nang luc tiem nang|kha nang tiem nang|diem pa|pa)$/i.test(
        n
      ) || /\b(potential ability|tiem nang)\b/i.test(n)
    );
  });

  const repField =
    entity.fields.find((f) => {
      if (f.semanticType !== "reputation10k") return false;
      const n = normalizeSearch(f.name);
      return /^(reputation|danh tieng|uy tin|current reputation|danh tieng hien tai)$/i.test(
        n
      );
    }) ?? entity.fields.find((f) => f.semanticType === "reputation10k");

  const liveCa = caField
    ? parseInt(getValue(caField) || "0", 10) || 0
    : entity.ca ?? 0;
  const livePa = paField
    ? parseInt(getValue(paField) || "0", 10) || 0
    : entity.pa ?? 0;
  const liveRep = repField
    ? parseInt(getValue(repField) || "0", 10) || 0
    : entity.reputation ?? 0;

  const radarAxes = computeRadarAxes(entity, getValue);
  const attrLoad = isPlayer ? estimateAttributeLoad(entity.fields, getValue) : null;
  const paBadge = formatPotentialBadge(livePa);

  // Position & Role Highlight computation for Player Attributes 3-column matrix
  const baseValueGetter = (f: FieldItem) => f.value;
  const playerNaturalPositions = isPlayer
    ? detectPlayerNaturalPositions(entity.fields, getValue, isGk)
    : [];
  const naturalPosMap = new Map(playerNaturalPositions.map((p) => [p.code, p]));
  let defaultHighlightPos: EditorPositionCode = isGk ? "GK" : "ST";
  if (isPlayer) {
    if (
      anchoredAutoPosRef.current &&
      anchoredAutoPosRef.current.refKey === entity.refKey
    ) {
      defaultHighlightPos = anchoredAutoPosRef.current.pos;
    } else {
      const baseNatural = detectPlayerNaturalPositions(
        entity.fields,
        baseValueGetter,
        isGk
      );
      defaultHighlightPos = baseNatural[0]?.code ?? (isGk ? "GK" : "ST");
      if (entity.fields.length > 0) {
        anchoredAutoPosRef.current = {
          refKey: entity.refKey,
          pos: defaultHighlightPos,
        };
      }
    }
  }
  const effectiveHighlightPos: EditorPositionCode | null =
    isPlayer && !highlightMuted ? highlightPos ?? defaultHighlightPos : null;
  const rankedRolesForPos = effectiveHighlightPos
    ? rankRolesForPosition(
        effectiveHighlightPos,
        entity.fields,
        getValue,
        highlightPhase
      )
    : [];
  const requestedRoleProfile = getRoleProfileById(highlightRoleId);
  const autoRoleKey = effectiveHighlightPos
    ? `${entity.refKey}::${effectiveHighlightPos}::${highlightPhase}`
    : null;
  let anchoredAutoRole = autoRoleKey
    ? getRoleProfileById(anchoredAutoRoleRef.current.get(autoRoleKey) ?? null)
    : null;
  if (
    effectiveHighlightPos &&
    autoRoleKey &&
    (!anchoredAutoRole ||
      anchoredAutoRole.position !== effectiveHighlightPos ||
      anchoredAutoRole.phase !== highlightPhase)
  ) {
    anchoredAutoRole = pickBestRoleForPosition(
      effectiveHighlightPos,
      entity.fields,
      baseValueGetter,
      highlightPhase
    );
    if (anchoredAutoRole && entity.fields.length > 0) {
      anchoredAutoRoleRef.current.set(autoRoleKey, anchoredAutoRole.id);
    }
  }
  const activeRoleProfile = effectiveHighlightPos
    ? requestedRoleProfile &&
      requestedRoleProfile.position === effectiveHighlightPos &&
      requestedRoleProfile.phase === highlightPhase
      ? requestedRoleProfile
      : anchoredAutoRole
    : null;
  const activeRoleFit = activeRoleProfile
    ? computeRoleHighlightFit(entity.fields, getValue, activeRoleProfile)
    : null;
  const activePosMeta = effectiveHighlightPos
    ? EDITOR_POSITIONS.find((p) => p.code === effectiveHighlightPos) ?? null
    : null;

  const entityKindLabel = isClub
    ? "Câu lạc bộ"
    : isCompetition
    ? "Giải đấu"
    : isNationalTeam
    ? "Đội tuyển QG"
    : isNation
    ? "Quốc gia"
    : isPlayer
    ? isGk
      ? "Thủ môn"
      : "Cầu thủ"
    : isManager
    ? "HLV của bạn"
    : "HLV / Nhân viên";

  // Helper: copy UID to clipboard
  const handleCopyUid = async () => {
    const text = String(entity.uid);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch {
        // Ignore
      }
      document.body.removeChild(ta);
    }
    setCopiedUid(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopiedUid(false), 1600);
  };

  // Safe async entity action wrapper (supports v4 canonical actions & manager target override)
  const executeEntityAction = async (
    action: string,
    label: string,
    options?: {
      canonical?: boolean;
      choiceIndex?: number;
      targetOverride?: "ref" | "manager";
    }
  ) => {
    if (runningAction) return;
    setRunningAction(action);
    try {
      if (onRunAction) {
        const target = options?.targetOverride ?? "ref";
        const refKeyArg = target === "ref" ? entity.refKey : undefined;
        await onRunAction(
          action,
          label,
          target,
          refKeyArg,
          undefined,
          options?.canonical !== undefined || options?.choiceIndex !== undefined
            ? {
                canonical: options?.canonical,
                choiceIndex: options?.choiceIndex,
              }
            : undefined
        );
      } else {
        await onRunEntityAction(action, label);
      }
    } finally {
      setRunningAction(null);
    }
  };

  const handleSavePresetSubmit = async () => {
    const trimmed = presetName.trim();
    if (!trimmed || savingPreset) return;
    setSavingPreset(true);
    try {
      await onSavePreset(trimmed);
      setPresetName("");
      setShowPresetModal(false);
    } finally {
      setSavingPreset(false);
    }
  };

  const handleRestoreEntityAllClick = async () => {
    if (restoringAll) return;
    setRestoringAll(true);
    try {
      await onRestoreEntityAll();
    } finally {
      setRestoringAll(false);
    }
  };

  // =========================================================================
  // Contextual 1-Click Batch Presets (ALL call onBatchChangeFields in 1 batch!)
  // =========================================================================
  const applyPlayerSuperstar = () => {
    const changes: Array<{ field: FieldItem; value: string }> = [];
    if (paField && !paField.isReadOnly) {
      changes.push({ field: paField, value: "200" });
    }
    if (caField && !caField.isReadOnly) {
      changes.push({ field: caField, value: "195" });
    }
    for (const f of entity.fields) {
      if (f.isReadOnly || !isCorePlayerAttr20(f)) continue;
      const normName = normalizeSearch(f.name);
      if (SKIP_SUPERSTAR_ATTR_RX.test(normName)) continue;
      const isNegative = NEGATIVE_HIDDEN_ATTR_RX.test(normName);
      changes.push({ field: f, value: isNegative ? "1" : "18" });
    }
    if (changes.length > 0) commitBatchChanges(changes);
  };

  const visibleCorePlayerAttrs = isPlayer
    ? visibleFields.filter((f) => {
        if (f.isReadOnly || !isCorePlayerAttr20(f)) return false;
        const normName = normalizeSearch(f.name);
        if (
          NEGATIVE_HIDDEN_ATTR_RX.test(normName) ||
          SKIP_SUPERSTAR_ATTR_RX.test(normName)
        ) {
          return false;
        }
        return true;
      })
    : [];

  const applyPlayerMax20Visible = () => {
    if (visibleCorePlayerAttrs.length === 0) return;
    commitBatchChanges(
      visibleCorePlayerAttrs.map((field) => ({ field, value: "20" }))
    );
  };

  const applyPlayerDeltaVisible = (delta: number) => {
    const changes = buildAttrDeltaChanges(visibleCorePlayerAttrs, getValue, delta);
    if (changes.length > 0) commitBatchChanges(changes);
  };

  const clubBudgetTargetFields = isClub
    ? entity.fields.filter((f) => {
        if (f.isReadOnly || f.semanticType !== "currency") return false;
        const n = normalizeSearch(f.name);
        const isBalance =
          CLUB_BALANCE_RX.test(n) && !CLUB_BALANCE_EXCLUDE_RX.test(n);
        const isTransfer =
          CLUB_TRANSFER_BUDGET_RX.test(n) && !CLUB_TRANSFER_EXCLUDE_RX.test(n);
        return isBalance || isTransfer;
      })
    : [];

  const applyClubMoneyBoost = () => {
    if (clubBudgetTargetFields.length === 0) return;
    const changes = clubBudgetTargetFields.map((field) => {
      const cur = parseInt(getValue(field) || "0", 10) || 0;
      const next = Math.min(2_000_000_000, cur + 100_000_000);
      return { field, value: String(next) };
    });
    commitBatchChanges(changes);
  };

  const clubFacilityFields = isClub
    ? entity.fields.filter((f) => !f.isReadOnly && isClubFacility20(f))
    : [];

  const applyClubFacilitiesMax20 = () => {
    if (clubFacilityFields.length === 0) return;
    commitBatchChanges(
      clubFacilityFields.map((field) => ({ field, value: "20" }))
    );
  };

  const applyStaffWorldClass = () => {
    const changes: Array<{ field: FieldItem; value: string }> = [];
    if (paField && !paField.isReadOnly) {
      changes.push({ field: paField, value: "200" });
    }
    if (caField && !caField.isReadOnly) {
      changes.push({ field: caField, value: "195" });
    }
    if (repField && !repField.isReadOnly) {
      changes.push({ field: repField, value: String(repField.max ?? 10000) });
    }
    for (const f of entity.fields) {
      if (f.isReadOnly || f.semanticType !== "attr20") continue;
      if (STAFF_EXCLUDE_PATH_RX.test(normalizeSearch(f.path))) continue;
      changes.push({ field: f, value: "20" });
    }
    if (changes.length > 0) commitBatchChanges(changes);
  };

  const visibleStaffAttrs = isStaff
    ? visibleFields.filter((f) => !f.isReadOnly && f.semanticType === "attr20")
    : [];

  const applyStaffMax20Visible = () => {
    if (visibleStaffAttrs.length === 0) return;
    commitBatchChanges(visibleStaffAttrs.map((field) => ({ field, value: "20" })));
  };

  const applyStaffDeltaVisible = (delta: number) => {
    const changes = buildAttrDeltaChanges(visibleStaffAttrs, getValue, delta);
    if (changes.length > 0) commitBatchChanges(changes);
  };

  const editableRepFields =
    isCompetition || isNationLike
      ? entity.fields.filter(
          (f) => !f.isReadOnly && f.semanticType === "reputation10k"
        )
      : [];

  const nationYouthRatingField = isNationLike
    ? entity.fields.find(
        (f) =>
          !f.isReadOnly &&
          f.kind === "number" &&
          /\b(youth rating|chi so tre|dao tao tre)\b/i.test(normalizeSearch(f.name))
      )
    : undefined;

  const applyMaxReputation = () => {
    const changes: Array<{ field: FieldItem; value: string }> = [];
    for (const f of editableRepFields) {
      changes.push({ field: f, value: String(f.max ?? 10000) });
    }
    if (changes.length > 0) commitBatchChanges(changes);
  };

  // Safe numeric input handlers
  const handleNumericInputFocus = (f: FieldItem) => {
    focusedFieldIdRef.current = f.id;
  };

  const handleNumericInputChange = (f: FieldItem, nextValue: string) => {
    if (f.isReadOnly) return;
    const isFloat = isFloatNumericField(f);
    const validPattern = isFloat ? /^-?\d*\.?\d*$/ : /^-?\d*$/;
    if (!validPattern.test(nextValue)) return;
    if (!editedInSessionRef.current.has(f.id)) {
      editedInSessionRef.current.set(
        f.id,
        drafts[f.id] !== undefined ? drafts[f.id] : f.value
      );
    }
    onChangeField(f, nextValue);
  };

  const handleNumericInputKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === "Enter") {
      e.preventDefault();
      e.currentTarget.blur();
    }
  };

  const handleNumericInputBlur = (
    f: FieldItem,
    currentVal: string,
    minVal?: number,
    maxVal?: number,
    skipZero = false
  ) => {
    if (focusedFieldIdRef.current === f.id) {
      focusedFieldIdRef.current = null;
    }
    if (f.isReadOnly) return;
    const wasEdited = instantMode
      ? editedInSessionRef.current.has(f.id)
      : drafts[f.id] !== undefined || editedInSessionRef.current.has(f.id);
    if (!wasEdited) return;
    const fallback = editedInSessionRef.current.get(f.id) ?? f.value;
    editedInSessionRef.current.delete(f.id);
    const isFloat = isFloatNumericField(f);
    const clamped = clampSafeNumeric(
      currentVal,
      fallback,
      minVal,
      maxVal,
      skipZero,
      isFloat
    );
    if (clamped !== currentVal) {
      onChangeField(f, clamped);
    }
  };

  const loadFieldMetaForField = async (f: FieldItem) => {
    if (f.isReadOnly || !onLoadFieldMeta || !connected) return;
    const sk = f.stableKey;
    const targetEntityKey = entity.refKey;
    setLoadingMetaKey(sk);
    setFieldMetaError((prev) => {
      if (!(sk in prev)) return prev;
      const next = { ...prev };
      delete next[sk];
      return next;
    });
    try {
      const meta = await onLoadFieldMeta(f.id);
      if (activeEntityRefKeyRef.current !== targetEntityKey) return;
      if (!meta || !meta.ok) {
        const errMsg =
          meta?.error?.trim() ||
          "Không thể tải danh sách lựa chọn từ FM27 Bridge.";
        setFieldMetaError((prev) => ({ ...prev, [sk]: errMsg }));
        return;
      }
      setFieldMetaCache((prev) => {
        const next = new Map(prev);
        next.set(sk, meta);
        return next;
      });
    } catch (err) {
      if (activeEntityRefKeyRef.current !== targetEntityKey) return;
      const errMsg =
        err instanceof Error && err.message.trim()
          ? err.message
          : "Không thể tải danh sách lựa chọn từ FM27 Bridge.";
      setFieldMetaError((prev) => ({ ...prev, [sk]: errMsg }));
    } finally {
      setLoadingMetaKey((cur) => (cur === sk ? null : cur));
    }
  };

  const handleToggleEnumDropdown = async (f: FieldItem) => {
    if (f.isReadOnly || !onLoadFieldMeta || !connected) return;
    const sk = f.stableKey;
    if (openEnumKey === sk) {
      setOpenEnumKey(null);
      setEnumSearch("");
      return;
    }
    setOpenEnumKey(sk);
    setEnumSearch("");
    const existingMeta = fieldMetaCache.get(sk);
    if (existingMeta && existingMeta.options.length > 0) return;
    await loadFieldMetaForField(f);
  };

  const handleToggleOptionalClick = async (
    f: FieldItem,
    currentTicked: boolean
  ) => {
    if (
      f.isReadOnly ||
      !onToggleOptionalField ||
      !connected ||
      togglingOptionalKey
    ) {
      return;
    }
    const sk = f.stableKey;
    const nextTicked = !currentTicked;
    setTogglingOptionalKey(sk);
    setOptionalTickedOverride((prev) => ({ ...prev, [sk]: nextTicked }));
    try {
      await onToggleOptionalField(f, nextTicked);
      setFieldMetaCache((prev) => {
        const cached = prev.get(sk);
        if (!cached) return prev;
        const next = new Map(prev);
        next.set(sk, { ...cached, isOptionalFieldTicked: nextTicked });
        return next;
      });
    } catch {
      // Revert override on error (also cleared in finally to reflect live entity state)
    } finally {
      setOptionalTickedOverride((prev) => {
        if (!(sk in prev)) return prev;
        const next = { ...prev };
        delete next[sk];
        return next;
      });
      setTogglingOptionalKey((cur) => (cur === sk ? null : cur));
    }
  };

  const openTransferModal = () => {
    if (!connected) return;
    setTransferMode("permanent");
    setTransferTargetKind("club");
    setSelectedTransferClub(null);
    setTransferClubQuery("");
    setTransferClubResults([]);
    setTransferFee("");
    setTransferSquadNumber("");
    setTransferDate("");
    setShowAdvancedClauses(false);
    setTransferBuyBackPrice("");
    setTransferSellOnPercent("");
    setLoanEndDate("");
    setLoanMonthlyFee("");
    setLoanWagePercent("");
    setLoanFeeToBuy("");
    setLoanCanBeRecalled(true);
    setLoanCanPlayCupMatches(true);
    setLoanCanPlayAgainstParentClub(false);
    setTransferSearchError(null);
    setTransferFormError(null);
    setShowTransferModal(true);
  };

  const openSwapModal = () => {
    setSwapQuery("");
    setSwapResults([]);
    setSelectedSwapPlayer(null);
    setSwapSearchError(null);
    setSwapFormError(null);
    setShowSwapModal(true);
  };

  const handleTransferSubmit = async () => {
    if (
      !onMovePerson ||
      !connected ||
      !selectedTransferClub ||
      submittingTransferRef.current
    ) {
      return;
    }
    setTransferFormError(null);

    let parsedSquadNum: number | undefined;
    if (isPlayer && transferSquadNumber.trim() !== "") {
      const num = parseInt(transferSquadNumber.trim(), 10);
      if (Number.isNaN(num) || num < 1 || num > 99) {
        setTransferFormError("Số áo phải từ 1 đến 99");
        return;
      }
      parsedSquadNum = num;
    }

    const effectiveMode: "permanent" | "loan" = isPlayer
      ? transferMode
      : "permanent";

    let validTransferDate: string | undefined;
    let parsedBuyBack: number | undefined;
    let parsedSellOn: number | undefined;
    if (isPlayer && effectiveMode === "permanent") {
      if (transferDate.trim() !== "") {
        if (!isWritableGameDate(transferDate.trim())) {
          setTransferFormError(
            "Ngày chuyển nhượng tương lai không hợp lệ (1900–2150)."
          );
          return;
        }
        validTransferDate = transferDate.trim();
      }
      if (transferBuyBackPrice.trim() !== "") {
        const bb = parseInt(transferBuyBackPrice.trim(), 10);
        if (Number.isNaN(bb) || bb < 0) {
          setTransferFormError("Giá mua lại phải là số không âm.");
          return;
        }
        parsedBuyBack = bb;
      }
      if (transferSellOnPercent.trim() !== "") {
        const so = parseInt(transferSellOnPercent.trim(), 10);
        if (Number.isNaN(so) || so < 0 || so > 100) {
          setTransferFormError("% Bán tiếp phải từ 0 đến 100.");
          return;
        }
        if (so > 0) {
          parsedSellOn = so;
        }
      }
    }

    let validLoanEndDate: string | undefined;
    let parsedLoanMonthlyFee: number | undefined;
    let parsedWagePercent: number | undefined;
    let parsedFeeToBuy: number | undefined;
    if (isPlayer && effectiveMode === "loan") {
      if (loanEndDate.trim() !== "") {
        if (!isWritableGameDate(loanEndDate.trim())) {
          setTransferFormError("Hạn cho mượn không hợp lệ (1900–2150).");
          return;
        }
        validLoanEndDate = loanEndDate.trim();
      }
      if (loanMonthlyFee.trim() !== "") {
        const mf = parseInt(loanMonthlyFee.trim(), 10);
        if (Number.isNaN(mf) || mf < 0) {
          setTransferFormError("Phí mượn hàng tháng phải là số không âm.");
          return;
        }
        parsedLoanMonthlyFee = mf;
      }
      if (loanWagePercent.trim() !== "") {
        const wp = parseInt(loanWagePercent.trim(), 10);
        if (Number.isNaN(wp) || wp < 0 || wp > 100) {
          setTransferFormError("% Lương CLB mượn trả phải từ 0 đến 100.");
          return;
        }
        parsedWagePercent = wp;
      }
      if (loanFeeToBuy.trim() !== "") {
        const ftb = parseInt(loanFeeToBuy.trim(), 10);
        if (Number.isNaN(ftb) || ftb < 0) {
          setTransferFormError("Điều khoản mua đứt phải là số không âm.");
          return;
        }
        parsedFeeToBuy = ftb;
      }
    }

    submittingTransferRef.current = true;
    setSubmittingTransfer(true);
    try {
      const feeNum =
        !isManager &&
        effectiveMode === "permanent" &&
        transferFee.trim() !== ""
          ? parseInt(transferFee.trim(), 10)
          : undefined;

      const req: MovePersonRequest = {
        personRefKey: entity.refKey,
        clubRefKey: selectedTransferClub.refKey,
        mode: effectiveMode,
        ...(isManager ? { targetKind: transferTargetKind } : {}),
        ...(feeNum !== undefined && !Number.isNaN(feeNum) ? { fee: feeNum } : {}),
        ...(parsedSquadNum !== undefined ? { squadNumber: parsedSquadNum } : {}),
        ...(validTransferDate ? { transferDate: validTransferDate } : {}),
        ...(parsedBuyBack !== undefined ? { buyBackPrice: parsedBuyBack } : {}),
        ...(parsedSellOn !== undefined && parsedSellOn > 0
          ? { sellOnPercent: parsedSellOn }
          : {}),
        ...(isPlayer && effectiveMode === "loan"
          ? {
              ...(validLoanEndDate ? { loanEndDate: validLoanEndDate } : {}),
              ...(parsedLoanMonthlyFee !== undefined
                ? { loanMonthlyFee: parsedLoanMonthlyFee }
                : {}),
              ...(parsedWagePercent !== undefined
                ? { wagePercent: parsedWagePercent }
                : {}),
              ...(parsedFeeToBuy !== undefined ? { feeToBuy: parsedFeeToBuy } : {}),
              canBeRecalled: loanCanBeRecalled,
              canPlayCupMatches: loanCanPlayCupMatches,
              canPlayAgainstParentClub: loanCanPlayAgainstParentClub,
            }
          : {}),
      };

      const ok = await onMovePerson(req);
      if (ok) {
        setShowTransferModal(false);
        setSelectedTransferClub(null);
        setTransferClubQuery("");
        setTransferClubResults([]);
        setTransferFee("");
        setTransferSquadNumber("");
        setTransferDate("");
        setTransferBuyBackPrice("");
        setTransferSellOnPercent("");
        setLoanEndDate("");
        setLoanMonthlyFee("");
        setLoanWagePercent("");
        setLoanFeeToBuy("");
        setTransferFormError(null);
      } else {
        setTransferFormError(
          "Không thể thực hiện chuyển nhượng — kiểm tra điều kiện trong FM27."
        );
      }
    } catch (err) {
      setTransferFormError(
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : "Không thể chuyển nhượng lúc này — kiểm tra kết nối FM27 Bridge."
      );
    } finally {
      submittingTransferRef.current = false;
      setSubmittingTransfer(false);
    }
  };

  const handleSwapSubmit = async () => {
    if (
      !onSwapPlayers ||
      !connected ||
      !selectedSwapPlayer ||
      submittingSwapRef.current
    ) {
      return;
    }
    submittingSwapRef.current = true;
    setSubmittingSwap(true);
    setSwapFormError(null);
    try {
      const ok = await onSwapPlayers({
        personARefKey: entity.refKey,
        personBRefKey: selectedSwapPlayer.refKey,
      });
      if (ok) {
        setShowSwapModal(false);
        setSelectedSwapPlayer(null);
        setSwapQuery("");
        setSwapResults([]);
        setSwapFormError(null);
      } else {
        setSwapFormError(
          "Không thể hoán đổi hai cầu thủ này — kiểm tra hợp đồng/CLB trong FM27."
        );
      }
    } catch (err) {
      setSwapFormError(
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : "Không thể đổi cầu thủ lúc này — kiểm tra kết nối FM27 Bridge."
      );
    } finally {
      submittingSwapRef.current = false;
      setSubmittingSwap(false);
    }
  };

  const handleSelectDbRecord = async (item: DbSearchResult) => {
    if (
      !dbPickerField ||
      !onSetDbRecordField ||
      !connected ||
      dbPickerSubmittingRef.current
    ) {
      return;
    }
    dbPickerSubmittingRef.current = true;
    setDbPickerSubmitting(true);
    setDbPickerSubmitError(null);
    try {
      await onSetDbRecordField(dbPickerField, {
        recordRefKey: item.refKey,
        dbTableType: item.tableType ?? dbPickerField.dbTableType ?? 3,
        dbIndex: item.dbIndex,
      });
      setDbPickerField(null);
      setDbPickerQuery("");
      setDbPickerResults([]);
      setDbPickerSubmitError(null);
    } catch (err) {
      setDbPickerSubmitError(
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : "Không thể cập nhật bản ghi cơ sở dữ liệu."
      );
    } finally {
      dbPickerSubmittingRef.current = false;
      setDbPickerSubmitting(false);
    }
  };

  const handleClearDbRecordField = async (f: FieldItem) => {
    if (!onSetDbRecordField || !connected || clearingDbFieldKey) return;
    setClearingDbFieldKey(f.stableKey);
    try {
      await onSetDbRecordField(f, { clear: true });
    } finally {
      setClearingDbFieldKey((cur) => (cur === f.stableKey ? null : cur));
    }
  };

  const handleNicknameSubmit = async () => {
    if (!onRunEvent || !connected || submittingNicknameRef.current) return;
    submittingNicknameRef.current = true;
    setSubmittingNickname(true);
    setNicknameError(null);
    try {
      const trimmed = nicknameInput.trim();
      await onRunEvent(
        "EventFmxChangeNickname",
        trimmed ? `Đổi biệt danh: ${trimmed}` : "Xóa biệt danh",
        "ref",
        entity.refKey,
        trimmed,
        "string"
      );
      setShowNicknameModal(false);
      setNicknameInput("");
      setNicknameError(null);
    } catch (err) {
      setNicknameError(
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : "Không thể đổi biệt danh — vui lòng kiểm tra kết nối FM27 Bridge."
      );
    } finally {
      submittingNicknameRef.current = false;
      setSubmittingNickname(false);
    }
  };

  const handleReloadClick = () => {
    enumBaselineRef.current.clear();
    editedInSessionRef.current.clear();
    setDateTextDrafts({});
    setFieldMetaCache(new Map());
    setFieldMetaError({});
    setOpenEnumKey(null);
    setOptionalTickedOverride({});
    youthIntakeLoadedRefKeyRef.current = null;
    youthIntakeInFlightKeyRef.current = null;
    licensedKitsLoadedRefKeyRef.current = null;
    setLicensedKitsState({ status: "idle" });
    setLicensedKitsToggleError(null);
    onReload();
  };

  const kitColorsLockedByLicense = Boolean(
    isClub && licensedKitsState.status === "licensed"
  );

  // Shared context object passed cleanly to field row & attribute matrix renderers
  const fieldCtx: EntityFieldRenderContext = {
    entity,
    dark,
    connected,
    readOnlyMode,
    kitColorsLockedByLicense,
    currencySymbol,
    wagePeriod,
    heightUnit,
    weightUnit,
    injuryCatalog,
    onOpenInjuryDictionary,
    isPlayer,
    isSearching,
    gameDate,
    refYear,
    drafts,
    caField,
    paField,
    liveCa,
    livePa,
    activeRoleProfile,
    scrubPreview,
    setScrubPreview,
    scrubPreviewRef,
    sliderDrag,
    setSliderDrag,
    sliderDragRef,
    commitSliderDragRef,
    colorTextDrafts,
    setColorTextDrafts,
    colorPickerPreview,
    setColorPickerPreview,
    colorCommitTimerRef,
    pendingColorCommitRef,
    flushPendingColorCommitRef,
    dateTextDrafts,
    setDateTextDrafts,
    openEnumKey,
    setOpenEnumKey,
    enumSearch,
    setEnumSearch,
    fieldMetaCache,
    fieldMetaError,
    loadingMetaKey,
    optionalTickedOverride,
    togglingOptionalKey,
    enumBaselineRef,
    clearingDbFieldKey,
    getValue,
    getVaultRecord,
    getFreezeRule,
    hasFreezeValueConflict,
    commitFieldChange,
    commitBatchChanges,
    handleNumericInputFocus,
    handleNumericInputChange,
    handleNumericInputKeyDown,
    handleNumericInputBlur,
    handleToggleEnumDropdown,
    loadFieldMetaForField,
    handleToggleOptionalClick,
    handleClearDbRecordField,
    onOpenDbPicker: (f: FieldItem) => {
      setDbPickerQuery("");
      setDbPickerResults([]);
      setDbPickerError(null);
      setDbPickerSubmitError(null);
      setDbPickerField(f);
    },
    onRestoreField,
    onToggleFreezeField,
    onSetFreezeFields,
    onUpdateFreezeTarget,
    hasLoadFieldMeta: Boolean(onLoadFieldMeta),
    hasToggleOptionalField: Boolean(onToggleOptionalField),
    hasSetDbRecordField: Boolean(onSetDbRecordField),
    hasSearchDbRecords: Boolean(onSearchDbRecords),
  };

  // =========================================================================
  // 3-Column Attribute Inspector Data Partitioning
  // =========================================================================
  const showThreeColumnGrid =
    (activeTabObj.key === "attributes" || activeTabObj.key === "coaching") &&
    !isSearching;

  const colAbility: FieldItem[] = [];
  const colGk: FieldItem[] = [];
  const colTech: FieldItem[] = [];
  const colMental: FieldItem[] = [];
  const colPhysical: FieldItem[] = [];
  const colOtherNumeric: FieldItem[] = [];
  const colExtraNonNumeric: FieldItem[] = [];

  if (showThreeColumnGrid) {
    for (const f of visibleFields) {
      const col = detectAttributeColumn(f, isGk);
      if (col === "ability") {
        colAbility.push(f);
        continue;
      }
      if (!isCompactNumericAttr(f)) {
        colExtraNonNumeric.push(f);
        continue;
      }
      if (col === "gk") colGk.push(f);
      else if (col === "tech") colTech.push(f);
      else if (col === "mental") colMental.push(f);
      else if (col === "physical") colPhysical.push(f);
      else colOtherNumeric.push(f);
    }
  }

  const inspectorColumns = isPlayer
    ? isGk
      ? [
          {
            title: "Thủ môn",
            primary: colGk,
            secondaryTitle: colTech.length > 0 ? "Kỹ thuật bổ trợ" : undefined,
            secondary: colTech,
          },
          { title: "Tinh thần", primary: colMental, secondary: [] as FieldItem[] },
          {
            title: "Thể chất",
            primary: [...colPhysical, ...colOtherNumeric],
            secondary: [] as FieldItem[],
          },
        ]
      : [
          {
            title: "Kỹ thuật",
            primary: [...colTech, ...colGk],
            secondary: [] as FieldItem[],
          },
          { title: "Tinh thần", primary: colMental, secondary: [] as FieldItem[] },
          {
            title: "Thể chất",
            primary: [...colPhysical, ...colOtherNumeric],
            secondary: [] as FieldItem[],
          },
        ]
    : [
        {
          title: "Huấn luyện",
          primary: [...colTech, ...colGk],
          secondary: [] as FieldItem[],
        },
        {
          title: "Tinh thần & Kiến thức",
          primary: colMental,
          secondary: [] as FieldItem[],
        },
        {
          title: "Y tế & Khác",
          primary: [...colPhysical, ...colOtherNumeric],
          secondary: [] as FieldItem[],
        },
      ];

  // =========================================================================
  // Smart 3-Column Hidden Attributes Matrix Partitioning (Chỉ số ẩn)
  // =========================================================================
  const isHiddenTab = activeTabObj.key === "hidden" && !isSearching;
  const hiddenAttr20Count = isHiddenTab
    ? visibleFields.reduce((acc, f) => acc + (isHiddenNumericAttr20(f) ? 1 : 0), 0)
    : 0;
  const showHiddenMatrix = isHiddenTab && hiddenAttr20Count >= 2;

  const hiddenReputationFields: FieldItem[] = [];
  const hiddenPersonalityFields: FieldItem[] = [];
  const hiddenConsistencyFields: FieldItem[] = [];
  const hiddenRiskFields: FieldItem[] = [];
  const hiddenOtherFields: FieldItem[] = [];

  if (showHiddenMatrix) {
    for (const f of visibleFields) {
      if (f.semanticType === "reputation10k") {
        hiddenReputationFields.push(f);
        continue;
      }
      if (!isHiddenNumericAttr20(f)) {
        hiddenOtherFields.push(f);
        continue;
      }
      const normName = normalizeSearch(f.name);
      if (NEGATIVE_HIDDEN_ATTR_RX.test(normName)) {
        hiddenRiskFields.push(f);
      } else if (HIDDEN_PERSONALITY_ATTR_RX.test(normName)) {
        hiddenPersonalityFields.push(f);
      } else {
        hiddenConsistencyFields.push(f);
      }
    }
  }

  const hiddenMatrixBuckets = showHiddenMatrix
    ? [
        {
          key: "personality" as const,
          title: "Tính cách",
          hint: undefined as string | undefined,
          fields: hiddenPersonalityFields,
          inverted: false,
          actionLabel: "Model Citizen",
          actionTitle:
            "Đặt toàn bộ chỉ số tính cách trong cột này lên tối đa (Model Citizen)",
        },
        {
          key: "consistency" as const,
          title: "Phong độ & Đẳng cấp",
          hint: undefined as string | undefined,
          fields: hiddenConsistencyFields,
          inverted: false,
          actionLabel: "Max 20",
          actionTitle: "Đặt toàn bộ chỉ số trong cột này lên tối đa (20)",
        },
        {
          key: "risk" as const,
          title: "Rủi ro ↓",
          hint: "Càng thấp càng tốt",
          fields: hiddenRiskFields,
          inverted: true,
          actionLabel: "Về 1",
          actionTitle:
            "Hạ toàn bộ chỉ số rủi ro trong cột này về 1 (an toàn tối đa)",
        },
      ].filter((b) => b.fields.length > 0)
    : [];

  const posNonNumericFields =
    activeTabObj.key === "positions" && isPlayer && !isSearching
      ? visibleFields.filter((f) => f.kind !== "number")
      : [];

  const activeExtendedActions = (
    isPlayer
      ? PLAYER_EXTENDED_ACTIONS
      : isManager
      ? MANAGER_EXTENDED_ACTIONS
      : STAFF_EXTENDED_ACTIONS
  ).filter((item) => !item.isNicknameModal || Boolean(onRunEvent));

  const closeHeroPopovers = () => {
    setShowBoostMenu(false);
    setShowMoreActions(false);
    setMoreActionsQuery("");
    setMoreActionsGroupFilter("all");
    setConfirmDangerAction(null);
  };

  const handleSelectExtendedAction = async (item: ExtendedActionDef) => {
    if (!connected) return;
    if (item.isNicknameModal) {
      setShowMoreActions(false);
      setConfirmDangerAction(null);
      setNicknameInput("");
      setNicknameError(null);
      setShowNicknameModal(true);
      return;
    }
    setShowMoreActions(false);
    setConfirmDangerAction(null);
    if (item.isInstantScout) {
      setRunningAction(item.action);
      try {
        if (onRunEvent) {
          await onRunEvent(
            "EventFmxDebugScoutPlayer",
            item.label,
            "ref",
            entity.refKey
          );
        } else {
          await bridgeApi.runScoutingAction({
            op: "debug_scout_player",
            refKey: entity.refKey,
          });
        }
      } finally {
        setRunningAction(null);
      }
      return;
    }
    await executeEntityAction(item.action, item.label, {
      canonical: item.canonical,
      targetOverride: item.targetOverride,
    });
  };

  const extendedActionsMenu = (
    <EntityExtendedActionsMenu
      embedded={isPlayer}
      moreMenuRef={moreMenuRef}
      connected={connected}
      dark={dark}
      showMoreActions={showMoreActions}
      onToggleOpen={() => {
        if (!connected) return;
        setShowBoostMenu(false);
        setShowPresetModal(false);
        setShowMoreActions((o) => {
          if (o) {
            setMoreActionsGroupFilter("all");
          }
          return !o;
        });
        setConfirmDangerAction(null);
      }}
      activeExtendedActions={activeExtendedActions}
      moreActionsQuery={moreActionsQuery}
      setMoreActionsQuery={setMoreActionsQuery}
      moreActionsGroupFilter={moreActionsGroupFilter}
      setMoreActionsGroupFilter={setMoreActionsGroupFilter}
      confirmDangerAction={confirmDangerAction}
      setConfirmDangerAction={setConfirmDangerAction}
      runningAction={runningAction}
      onSelectAction={handleSelectExtendedAction}
    />
  );

  const showInlineSearch =
    isSearching ||
    (activeTabObj.key !== "stats" && activeTabObj.key !== "growth");

  return (
    <div className="space-y-2.5 pb-6 animate-enter min-w-0">
      {/* =================================================================
          COMPACT HERO CARD + DISPLAY UNITS + INJURY BADGE + CLONER CTA + PRESETS
         ================================================================= */}
      <EntityHeroCard
        entity={entity}
        dark={dark}
        connected={connected}
        readOnlyMode={readOnlyMode}
        syncingDetails={syncingDetails}
        currencySymbol={currencySymbol}
        wagePeriod={wagePeriod}
        heightUnit={heightUnit}
        weightUnit={weightUnit}
        injuryCatalog={injuryCatalog}
        onOpenInjuryDictionary={onOpenInjuryDictionary}
        matchedSquadPlayer={matchedSquadPlayer}
        isClub={isClub}
        isCompetition={isCompetition}
        isNationLike={isNationLike}
        isPerson={isPerson}
        isPlayer={isPlayer}
        isStaff={isStaff}
        isManager={isManager}
        isGk={isGk}
        entityKindLabel={entityKindLabel}
        liveCa={liveCa}
        livePa={livePa}
        liveRep={liveRep}
        paBadge={paBadge}
        caField={caField}
        paField={paField}
        getValue={getValue}
        radarAxes={radarAxes}
        attrLoad={attrLoad}
        activeRoleProfile={activeRoleProfile}
        activeVaultCount={activeVaultCount}
        pendingCount={pendingCount}
        copiedUid={copiedUid}
        restoringAll={restoringAll}
        runningAction={runningAction}
        quickContractBusy={quickContractBusy}
        setQuickContractBusy={setQuickContractBusy}
        showPizzaPanel={showPizzaPanel}
        setShowPizzaPanel={setShowPizzaPanel}
        showPersonIntelDrawer={showPersonIntelDrawer}
        setShowPersonIntelDrawer={setShowPersonIntelDrawer}
        isProfileOrAllTab={isProfileOrAllTab}
        showPresetModal={showPresetModal}
        setShowPresetModal={setShowPresetModal}
        showBoostMenu={showBoostMenu}
        setShowBoostMenu={setShowBoostMenu}
        setShowMoreActions={setShowMoreActions}
        setConfirmDangerAction={setConfirmDangerAction}
        boostMenuRef={boostMenuRef}
        closeHeroPopovers={closeHeroPopovers}
        presetName={presetName}
        setPresetName={setPresetName}
        savingPreset={savingPreset}
        presetCategory={presetCategory}
        builtInCategoryPresets={builtInCategoryPresets}
        customCategoryPresets={customCategoryPresets}
        handleSavePresetSubmit={handleSavePresetSubmit}
        onApplyPreset={onApplyPreset}
        visibleCorePlayerAttrs={visibleCorePlayerAttrs}
        visibleStaffAttrs={visibleStaffAttrs}
        clubBudgetTargetFields={clubBudgetTargetFields}
        clubFacilityFields={clubFacilityFields}
        editableRepFields={editableRepFields}
        nationYouthRatingField={nationYouthRatingField}
        onOpenVault={onOpenVault}
        handleRestoreEntityAllClick={handleRestoreEntityAllClick}
        handleCopyUid={handleCopyUid}
        handleReloadClick={handleReloadClick}
        setShowEditHistoryModal={setShowEditHistoryModal}
        setSubTab={setSubTab}
        setHighlightMuted={setHighlightMuted}
        setHighlightPos={setHighlightPos}
        setHighlightPhase={setHighlightPhase}
        setHighlightRoleId={setHighlightRoleId}
        preferredHighlightPos={playerNaturalPositions[0]?.code ?? null}
        isSearching={isSearching}
        setFilter={setFilter}
        commitBatchChanges={commitBatchChanges}
        applyPlayerSuperstar={applyPlayerSuperstar}
        applyPlayerMax20Visible={applyPlayerMax20Visible}
        applyPlayerDeltaVisible={applyPlayerDeltaVisible}
        applyClubMoneyBoost={applyClubMoneyBoost}
        applyClubFacilitiesMax20={applyClubFacilitiesMax20}
        applyStaffWorldClass={applyStaffWorldClass}
        applyStaffMax20Visible={applyStaffMax20Visible}
        applyStaffDeltaVisible={applyStaffDeltaVisible}
        applyMaxReputation={applyMaxReputation}
        executeEntityAction={executeEntityAction}
        openTransferModal={openTransferModal}
        openSwapModal={openSwapModal}
        onOpenCloneModal={() => setCloneModalOpen(true)}
        onOpenSimilarModal={() => setSimilarModalOpen(true)}
        onOpenTemplateFromEntity={onOpenTemplateFromEntity}
        onOpenRelatedEntity={onOpenRelatedEntity}
        onGlobalSearch={onGlobalSearch}
        onMovePerson={onMovePerson}
        onSwapPlayers={onSwapPlayers}
        onFindSimilarPlayers={onFindSimilarPlayers}
        myClubRefKey={myClubRefKey}
        myClubName={myClubName}
        onReload={onReload}
        onToast={onToast}
        extendedActionsMenu={extendedActionsMenu}
        metaResult={metaResult}
        customWeightProfile={customWeightProfile}
        onOpenRoleWeightEditor={onOpenRoleWeightEditor}
        nationalTeam={personProfileMeta.nationalTeam}
        shareCardMeta={
          isPerson
            ? {
                position: personProfileMeta.position,
                age: personProfileMeta.age,
                clubName: personProfileMeta.clubName,
                nationality: personProfileMeta.nationality,
                valueText: personProfileMeta.valueText,
                peakCa: projectedPeakCa,
                topAttrs: personProfileMeta.topAttrs,
              }
            : undefined
        }
      />

      {/* =================================================================
          SINGLE-ROW SUB-TABS BAR + INTEGRATED INLINE SEARCH
         ================================================================= */}
      <div className="surface-card rounded-xl p-1.5 flex items-center gap-1.5 min-w-0">
        <div
          className={`flex items-center gap-0.5 overflow-x-auto no-scrollbar flex-1 min-w-0 transition-opacity ${
            isSearching ? "opacity-55" : "opacity-100"
          }`}
        >
          {tabs.map((t) => {
            const active = !isSearching && activeTabObj.id === t.id;
            return (
              <button
                key={t.id}
                type="button"
                title={t.title ?? t.label}
                onClick={() => {
                  setSubTab(t.id);
                  if (isSearching) setFilter("");
                }}
                className={`shrink-0 whitespace-nowrap h-8 px-2.5 rounded-lg text-[11px] xl:text-[11.5px] inline-flex items-center gap-1 transition cursor-pointer ${
                  active
                    ? "bg-accent-soft text-accent font-semibold"
                    : "font-medium ink-secondary hover:bg-[var(--bg-row-hover)] hover:text-[var(--ink-primary)]"
                }`}
              >
                {t.key === "club_teams" && (
                  <Users
                    className={`w-3 h-3 ${active ? "text-accent" : "opacity-70"}`}
                  />
                )}
                {t.key === "club_kits" && (
                  <Shirt
                    className={`w-3 h-3 ${active ? "text-accent" : "opacity-70"}`}
                    aria-hidden="true"
                  />
                )}
                {t.key === "nation_dual" && (
                  <Flag
                    className={`w-3 h-3 ${active ? "text-accent" : "opacity-70"}`}
                  />
                )}
                {t.key === "stats" && (
                  <BarChart3
                    className={`w-3 h-3 ${active ? "text-accent" : "opacity-70"}`}
                  />
                )}
                {t.key === "growth" && (
                  <TrendingUp
                    className={`w-3 h-3 ${active ? "text-accent" : "opacity-70"}`}
                  />
                )}
                {t.key === "tables" && (
                  <Table2
                    className={`w-3 h-3 ${active ? "text-accent" : "opacity-70"}`}
                  />
                )}
                <span>{t.label}</span>
                {t.key === "growth" ? (
                  (devSnapshots?.length ?? 0) > 0 && (
                    <span
                      className={`text-[10px] tabular-nums ${
                        active ? "text-accent font-bold" : "ink-muted"
                      }`}
                    >
                      {devSnapshots?.length ?? 0}
                    </span>
                  )
                ) : (
                  t.key !== "stats" &&
                  t.key !== "club_teams" &&
                  t.key !== "nation_dual" && (
                    <span
                      className={`text-[10px] tabular-nums ${
                        active ? "text-accent font-bold" : "ink-muted"
                      }`}
                    >
                      {tabCounts[t.id] ?? 0}
                    </span>
                  )
                )}
              </button>
            );
          })}
        </div>

        {showInlineSearch && (
          <div className="flex items-center gap-1.5 shrink-0">
            {isSearching && (
              <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-bold tabular-nums whitespace-nowrap">
                {visibleFields.length}
              </span>
            )}
            <div className="relative w-40 xl:w-48 shrink-0">
              <Search className="w-3.5 h-3.5 ink-muted pointer-events-none absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Tìm xuyên suốt..."
                aria-label="Tìm thuộc tính xuyên suốt tất cả tab"
                className="surface-well w-full h-8 rounded-lg pl-7 pr-6 text-[11.5px] ink-primary placeholder:text-[var(--ink-muted)] outline-none"
              />
              {isSearching && (
                <button
                  type="button"
                  onClick={() => setFilter("")}
                  aria-label="Xóa tìm kiếm"
                  className="btn-ghost w-5 h-5 rounded-full flex items-center justify-center cursor-pointer absolute right-1 top-1/2 -translate-y-1/2"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* =================================================================
          FREEZE DRIFT / AUTO-KEEP / CA-RCA PROTECTION STRIP
         ================================================================= */}
      {(() => {
        const isEditableTab =
          activeTabObj.key !== "stats" &&
          activeTabObj.key !== "growth" &&
          activeTabObj.key !== "tables";
        const rcaPressure = Boolean(
          isPlayer &&
            enabledEntityFreezeCount >= 3 &&
            caField &&
            !caField.isReadOnly &&
            liveRca > liveCa + 3 &&
            liveCa > 0
        );
        const showStrip =
          !readOnlyMode &&
          isEditableTab &&
          (driftedFrozenCount > 0 ||
            (enabledEntityFreezeCount > 0 && !freezeAutoEnabled) ||
            rcaPressure);
        if (!showStrip) return null;

        const targetRcaCa = Math.max(1, Math.min(200, liveRca));
        const dynCeiling = getDynamicPaCeiling(livePa);
        const rcaNeedsPaBump = Boolean(
          paField &&
            !paField.isReadOnly &&
            ((livePa > 0 && livePa < targetRcaCa) ||
              (dynCeiling !== null && targetRcaCa > dynCeiling))
        );
        const isAlertTone = driftedFrozenCount > 0 || rcaPressure;

        return (
          <div
            className={`surface-card rounded-xl px-3.5 py-2.5 space-y-2 ${
              isAlertTone
                ? dark
                  ? "bg-amber-500/[0.08]"
                  : "bg-amber-500/[0.08]"
                : dark
                ? "bg-sky-500/[0.08]"
                : "bg-sky-500/[0.08]"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-start gap-2 min-w-0">
                <Snowflake
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    isAlertTone
                      ? dark
                        ? "text-amber-300"
                        : "text-amber-600"
                      : dark
                      ? "text-sky-300"
                      : "text-sky-600"
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-[12px] font-bold ink-primary">
                    {driftedFrozenCount > 0
                      ? `${driftedFrozenCount} chỉ số đã tụt xuống dưới mức đóng băng`
                      : !freezeAutoEnabled
                      ? `Auto-Keep đang tắt (${enabledEntityFreezeCount} chỉ số đã khóa chưa tự bảo vệ)`
                      : `Áp lực CA < RCA (${liveCa} < ${liveRca}) trên ${enabledEntityFreezeCount} chỉ số đang đóng băng`}
                  </div>
                  <p className="text-[11px] ink-secondary leading-snug">
                    {!freezeAutoEnabled
                      ? "Auto-Keep đang tắt nên FM27 tự gọt chỉ số khi RCA vượt CA. Bấm 'Khóa lại ngay' hoặc bật Auto-Keep để tự bơm đệm và giữ ổn định mỗi khi qua ngày."
                      : rcaPressure
                      ? `RCA (${liveRca}) đang vượt CA (${liveCa}) +${liveRca - liveCa} điểm — FM27 sẽ liên tục ép giảm chỉ số. Nên bấm 'Đồng bộ CA = RCA' để hết xung đột với Auto-Keep.`
                      : "FM27 vừa điều chỉnh chỉ số theo giới hạn CA/tập luyện. Bấm 'Khóa lại ngay' để phục hồi về mốc khóa, hoặc 'Hạ mốc theo FM27' nếu muốn giữ mức mới."}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {driftedFrozenCount > 0 && onEnforceEntityFreezes && (
                  <button
                    type="button"
                    disabled={!connected || enforcingFreezes}
                    onClick={() => void onEnforceEntityFreezes()}
                    className="btn-primary h-7.5 px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                  >
                    {enforcingFreezes ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Snowflake className="w-3.5 h-3.5" />
                    )}
                    <span>Khóa lại ngay ({driftedFrozenCount})</span>
                  </button>
                )}
                {driftedFrozenCount > 0 && onUpdateFreezeTarget && (
                  <button
                    type="button"
                    onClick={() => {
                      for (const item of driftedFrozenItems) {
                        onUpdateFreezeTarget(
                          item.rule.id,
                          item.field.value,
                          formatFieldDisplay(
                            item.field,
                            item.field.value,
                            currencySymbol
                          )
                        );
                      }
                    }}
                    title="Chấp nhận các giá trị hiện tại trong FM27 làm mốc đóng băng mới"
                    className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Hạ mốc theo FM27</span>
                  </button>
                )}
                {rcaPressure && caField && (
                  <button
                    type="button"
                    onClick={() => {
                      const updates: Array<{ field: FieldItem; value: string }> = [
                        { field: caField, value: String(targetRcaCa) },
                      ];
                      if (rcaNeedsPaBump && paField) {
                        updates.push({ field: paField, value: String(targetRcaCa) });
                      }
                      commitBatchChanges(updates);
                    }}
                    title={
                      rcaNeedsPaBump
                        ? `Đồng bộ CA = RCA (${targetRcaCa}) và nâng PA lên ${targetRcaCa}`
                        : `Đồng bộ 1-click CA = RCA (${targetRcaCa})`
                    }
                    className="btn-tonal h-7.5 px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>
                      CA = RCA ({targetRcaCa})
                      {rcaNeedsPaBump ? " + PA" : ""}
                    </span>
                  </button>
                )}
                {!freezeAutoEnabled && onEnableFreezeAuto && (
                  <button
                    type="button"
                    onClick={() => {
                      onEnableFreezeAuto();
                      if (
                        driftedFrozenCount > 0 &&
                        connected &&
                        onEnforceEntityFreezes
                      ) {
                        void onEnforceEntityFreezes();
                      }
                    }}
                    className="btn-tonal h-7.5 px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <span>Bật Auto-Keep</span>
                  </button>
                )}
              </div>
            </div>

            {driftedFrozenItems.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 pl-6">
                {driftedFrozenItems.slice(0, 8).map(({ field, rule, tabKey }) => (
                  <button
                    key={field.id}
                    type="button"
                    onClick={() => {
                      const targetTab = tabs.find((t) => t.key === tabKey);
                      if (targetTab) setSubTab(targetTab.id);
                      setFilter(field.name);
                    }}
                    title={`Nhảy tới ${field.name} (FM27: ${field.value} · Mốc khóa: ${rule.targetValue})`}
                    className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold tabular-nums transition cursor-pointer ${
                      dark
                        ? "bg-amber-500/18 text-amber-200 hover:bg-amber-500/30"
                        : "bg-amber-500/18 text-amber-900 hover:bg-amber-500/30"
                    }`}
                  >
                    {field.name}: {field.value}
                    <span className="opacity-70"> / ❄{rule.targetValue}</span>
                  </button>
                ))}
                {driftedFrozenItems.length > 8 && (
                  <span className="text-[10.5px] font-semibold ink-muted px-1">
                    +{driftedFrozenItems.length - 8} chỉ số khác
                  </span>
                )}
              </div>
            )}
          </div>
        );
      })()}

      {/* =================================================================
          MAIN EDITOR STAGE
         ================================================================= */}
      {isPerson && entity.interestedClubs && entity.interestedClubs.length > 0 && (
        <div className="surface-card rounded-xl px-3.5 py-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] font-bold uppercase tracking-wider ink-muted mr-1">
            CLB đang theo dõi ({entity.interestedClubs.length}):
          </span>
          {entity.interestedClubs.map((club) => (
            <button
              key={`${club.refKey}_${club.uid}`}
              type="button"
              onClick={() =>
                onOpenRelatedEntity?.(club.refKey, "club", club.name, club.uid)
              }
              title={`Mở CLB ${club.name} (#${club.uid})`}
              className="surface-elevated row-interactive h-6.5 px-2.5 rounded-full text-[11px] font-semibold ink-primary inline-flex items-center gap-1 cursor-pointer"
            >
              <span>{club.name}</span>
            </button>
          ))}
          <span
            className="ml-auto text-[10px] ink-muted inline-flex items-center gap-1"
            title="FM27 lưu danh sách CLB quan tâm bằng 2 vector C++ đối xứng (Player + Club Shortlist) và không có Native Action xóa an toàn, nên chỉ hiển thị để tránh hỏng save."
          >
            <Lock className="w-2.5 h-2.5" />
            Chỉ đọc (an toàn save)
          </span>
        </div>
      )}

      {activeTabObj.key === "club_teams" && isClub && !isSearching ? (
        <ClubTeamsInspectorPanel
          dark={dark}
          clubName={entity.name}
          clubUid={entity.uid}
          teams={clubTeams}
          loading={loadingClubTeams}
          error={clubTeamsError}
          busyAction={clubTeamBusyAction}
          readOnly={readOnlyMode || !connected}
          currencySymbol={currencySymbol}
          selectedRefKeys={selectedBasketRefKeys}
          onToggleSelectPlayer={
            onToggleBasketPlayer
              ? (p) =>
                  onToggleBasketPlayer({
                    refKey: p.refKey,
                    uid: p.uid,
                    name: p.name,
                    position: p.position,
                    clubName: entity.name,
                    ca: p.ca,
                    pa: p.pa,
                    age: p.age,
                    isFemale: p.isFemale,
                  })
              : undefined
          }
          onSelectAllPlayers={
            onSelectAllBasketPlayers
              ? (players, selected) =>
                  onSelectAllBasketPlayers(
                    players.map((p) => ({
                      refKey: p.refKey,
                      uid: p.uid,
                      name: p.name,
                      position: p.position,
                      clubName: entity.name,
                      ca: p.ca,
                      pa: p.pa,
                      age: p.age,
                      isFemale: p.isFemale,
                    })),
                    selected
                  )
              : undefined
          }
          onOpenPlayer={(p) =>
            onOpenRelatedEntity?.(p.refKey, "person", p.name, p.uid)
          }
          onRefresh={loadClubTeamsData}
          onRunTeamAction={async (action, team) => {
            if (readOnlyMode || !connected) return;
            setClubTeamBusyAction(action);
            try {
              const res = await bridgeApi.ramClubTeamAction({
                clubUid: entity.uid,
                teamIndex: team.index ?? 0,
                teamDbIndex: team.uid,
                isWomenClub: Boolean(team.isFemale),
                action,
              });
              if (res.ok) {
                onToast?.(
                  `Đã chạy lệnh đội bóng (${action})`,
                  `${team.name}${
                    res.affected !== undefined ? ` · ${res.affected} cầu thủ` : ""
                  }`,
                  "success"
                );
                await loadClubTeamsData();
              } else {
                onToast?.(
                  "Không thể chạy thao tác đội bóng",
                  res.error || "FM27 không hỗ trợ lệnh này cho đội đã chọn.",
                  "error"
                );
              }
            } catch (err) {
              onToast?.(
                "Lỗi thao tác đội bóng",
                err instanceof Error ? err.message : String(err),
                "error"
              );
            } finally {
              setClubTeamBusyAction(null);
            }
          }}
        />
      ) : activeTabObj.key === "nation_dual" && isNation && !isSearching ? (
        loadingNationRam && !nationRamValues ? (
          <div className="surface-card rounded-xl py-10 flex items-center justify-center gap-2 text-[12px] ink-muted">
            <Loader2 className="w-4 h-4 animate-spin text-accent" />
            <span>Đang đọc dữ liệu Bóng đá Nam &amp; Nữ từ game...</span>
          </div>
        ) : (
          <div className="space-y-2.5">
            {nationRamError && (
              <div className="surface-card rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12px] text-amber-400">
                <span>{nationRamError}</span>
                <button
                  type="button"
                  onClick={() => void loadNationRamData()}
                  className="btn-tonal h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer shrink-0"
                >
                  Thử lại
                </button>
              </div>
            )}
            <NationDualFootballPanel
              dark={dark}
              nation={
                memoNationDualData ??
                buildNationDualDataFromRam(entity.uid, entity.name, {})
              }
              readOnly={readOnlyMode || !connected}
              readOnlyMeta
              busy={savingNationRam}
              developmentOptions={NATION_DEVELOPMENT_OPTIONS}
              importanceOptions={NATION_IMPORTANCE_OPTIONS}
              nationalityGainTypeOptions={NATION_GAIN_TYPE_OPTIONS}
              onSave={async (updated: NationDualData, changedPaths: string[]) => {
                const items = buildRamItemsFromNationDualChanges(
                  entity.uid,
                  updated,
                  changedPaths
                );
                if (items.length === 0) return;
                setSavingNationRam(true);
                try {
                  const res = await bridgeApi.ramEntityBatch({
                    entityKind: "nation",
                    items,
                  });
                  if (res.ok) {
                    onToast?.(
                      `⚡ Đã lưu Quốc gia Nam & Nữ (${res.elapsedMs}ms)`,
                      `Đã ghi ${res.applied} trường thành công`,
                      "success"
                    );
                    await loadNationRamData();
                  } else {
                    onToast?.(
                      "Không thể lưu Quốc gia vào game",
                      res.error || "Bridge từ chối ghi",
                      "error"
                    );
                  }
                } catch (err) {
                  onToast?.(
                    "Lỗi lưu Quốc gia",
                    err instanceof Error ? err.message : String(err),
                    "error"
                  );
                } finally {
                  setSavingNationRam(false);
                }
              }}
            />
          </div>
        )
      ) : activeTabObj.key === "stats" &&
        isPlayer &&
        onLoadPersonStats &&
        !isSearching ? (
        <SeasonStatsPanel
          entityRefKey={entity.refKey}
          entityName={entity.name}
          isGoalkeeper={isGk}
          dark={dark}
          connected={connected}
          onLoadPersonStats={onLoadPersonStats}
        />
      ) : activeTabObj.key === "growth" && isPlayer && !isSearching ? (
        <DevelopmentTrackerPanel
          entity={entity}
          snapshots={devSnapshots ?? []}
          gameDate={gameDate}
          dark={dark}
          onCaptureSnapshot={
            onCaptureDevSnapshot ? () => onCaptureDevSnapshot(entity) : undefined
          }
          onDeleteSnapshot={onDeleteDevSnapshot}
          onExportSnapshots={
            onExportDevSnapshots
              ? () => onExportDevSnapshots(entity, devSnapshots ?? [])
              : undefined
          }
        />
      ) : activeTabObj.key === "tables" && hasTables && !isSearching ? (
        <DynamicTablesPanel
          tables={entity.tables ?? []}
          dark={dark}
          connected={connected}
          currencySymbol={currencySymbol}
          entityKey={entity.refKey}
          entityKind={entity.kind}
          onLoadTable={onLoadTable}
          onMutateTableRow={onMutateTableRow}
          onSearchDbRecords={onSearchDbRecords}
          onSetDbRecordField={onSetDbRecordField}
          onSetTableCellField={onSetTableCellField}
          onChangeCellField={commitFieldChange}
          onOpenRelatedEntity={onOpenRelatedEntity}
        />
      ) : activeTabObj.key === "club_kits" && isClub && hasKitColors && !isSearching ? (
        <ClubKitsPanel
          ctx={fieldCtx}
          kitFields={visibleFields}
          licensedKitsState={licensedKitsState}
          togglingLicensedKits={togglingLicensedKits}
          licensedKitsToggleError={licensedKitsToggleError}
          onRefreshLicensedKits={() => void loadClubLicensedKitsStatus(true)}
          onToggleLicensedKits={(enableLicensed) =>
            void handleToggleLicensedKits(enableLicensed)
          }
        />
      ) : activeTabObj.key === "positions" && isPlayer && !isSearching ? (
        <div className="space-y-2.5">
          <PitchVisualizer
            fields={visibleFields}
            drafts={drafts}
            isGk={isGk}
            onChange={onChangeField}
            onBatchChange={onBatchChangeFields}
            dark={dark}
          />
          {posNonNumericFields.length > 0 &&
            renderCompactFieldPanels(
              fieldCtx,
              posNonNumericFields,
              "Thông tin vị trí khác"
            )}
        </div>
      ) : showThreeColumnGrid ? (
        <EntityThreeColumnAttrStage
          ctx={fieldCtx}
          colAbility={colAbility}
          colExtraNonNumeric={colExtraNonNumeric}
          inspectorColumns={inspectorColumns}
          highlightMuted={highlightMuted}
          setHighlightMuted={setHighlightMuted}
          effectiveHighlightPos={effectiveHighlightPos}
          setHighlightPos={setHighlightPos}
          highlightPhase={highlightPhase}
          setHighlightPhase={setHighlightPhase}
          setHighlightRoleId={setHighlightRoleId}
          hideNonRoleAttrs={hideNonRoleAttrs}
          setHideNonRoleAttrs={setHideNonRoleAttrs}
          showRolePicker={showRolePicker}
          setShowRolePicker={setShowRolePicker}
          rolePickerRef={rolePickerRef}
          naturalPosMap={naturalPosMap}
          activeRoleProfile={activeRoleProfile}
          activeRoleFit={activeRoleFit}
          activePosMeta={activePosMeta}
          rankedRolesForPos={rankedRolesForPos}
        />
      ) : showHiddenMatrix ? (
        <EntityHiddenAttrMatrixStage
          ctx={fieldCtx}
          hiddenReputationFields={hiddenReputationFields}
          hiddenMatrixBuckets={hiddenMatrixBuckets}
          hiddenOtherFields={hiddenOtherFields}
        />
      ) : (
        <div className="space-y-2.5">
          {/* Person RAM Intel Card (Hồ sơ / Tất cả) */}
          {isPerson && isProfileOrAllTab && (
            <PersonIntelCard
              refKey={entity.refKey}
              uid={entity.uid}
              dark={dark}
              connected={connected}
              currencySymbol={currencySymbol}
              wagePeriod={wagePeriod}
              onOpenRelatedEntity={onOpenRelatedEntity}
            />
          )}

          {/* Peak CA Projection & Development Probability Card (Hồ sơ / Tất cả) */}
          {isPerson && isProfileOrAllTab && (isPlayer || liveCa > 0 || livePa !== 0) && (
            <PeakCaProjectionCard
              age={personProfileMeta.age}
              ca={liveCa}
              pa={livePa}
              isGoalkeeper={isGk}
              naturalFitness={personProfileMeta.naturalFitness}
              determination={personProfileMeta.determination}
              weeklyWage={personProfileMeta.weeklyWageNumeric}
              currencySymbol={currencySymbol}
              dark={dark}
            />
          )}

          {/* Collapsible FBref Peer Percentile Profile Card (Hồ sơ / Tất cả, squad >= 4) */}
          {isPerson &&
            isProfileOrAllTab &&
            percentileProfile &&
            percentileProfile.metrics.length > 0 && (
              <div className="surface-card rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowPercentileCard((o) => !o)}
                  aria-expanded={showPercentileCard}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 row-interactive transition cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-accent-soft text-accent shrink-0">
                      <BarChart3 className="w-3.5 h-3.5" />
                    </span>
                    <div className="text-left min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-bold ink-primary">
                          Hồ sơ Phân vị FBref (0–99th)
                        </span>
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold surface-elevated ink-secondary tabular-nums">
                          {percentileProfile.poolLabel} · n={percentileProfile.poolSize}
                        </span>
                      </div>
                      <p className="text-[10.5px] ink-muted truncate">
                        So sánh {percentileProfile.metrics.length} chỉ số cùng tuyến trong đội hình
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-2 py-0.5 rounded-md text-[10.5px] font-bold tabular-nums bg-accent-soft text-accent">
                      TB {percentileProfile.avgPct}th
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 ink-muted transition-transform ${
                        showPercentileCard ? "rotate-180" : ""
                      }`}
                    />
                  </div>
                </button>
                {showPercentileCard && (
                  <div className="px-3 pb-3 pt-1 animate-enter">
                    <PercentileProfileCard
                      playerName={entity.name}
                      position={personProfileMeta.position}
                      metrics={percentileProfile.metrics}
                      poolLabel={percentileProfile.poolLabel}
                      poolSize={percentileProfile.poolSize}
                      dark={dark}
                    />
                  </div>
                )}
              </div>
            )}

          {/* Person Spoken Languages Strip (Hồ sơ / Tất cả) */}
          {isPerson && isProfileOrAllTab && (
            <PersonSpokenLanguagesStrip
              dark={dark}
              personLanguages={personLanguages}
              personPrimaryLangIndex={personPrimaryLangIndex}
              loadingPersonLanguages={loadingPersonLanguages}
              hasLanguageTable={hasLanguageTable}
              onOpenTablesTab={() => setSubTab("tables")}
            />
          )}

          {/* Club RAM World Finance & Facilities Card (Tài chính / Tất cả) */}
          {isClub &&
            !isSearching &&
            (activeTabObj.key === "finances" || activeTabObj.key === "all") && (
              <WorldClubFinancePanel
                fixedClubUid={entity.uid}
                fixedClubRefKey={entity.refKey}
                fixedClubName={entity.name}
                dark={dark}
                connected={connected}
                currencySymbol={currencySymbol}
                wagePeriod={wagePeriod}
                onOpenClub={(rk, nm, uid) =>
                  onOpenRelatedEntity?.(rk, "club", nm, uid)
                }
              />
            )}

          {/* Club Youth Intake Preview Card (Cơ sở vật chất & Sân / Tất cả) */}
          {isClub &&
            onLoadYouthIntake &&
            !isSearching &&
            (activeTabObj.key === "facilities" || activeTabObj.key === "all") && (
              <ClubYouthIntakeCard
                entity={entity}
                dark={dark}
                connected={connected}
                youthIntake={youthIntake}
                youthIntakeLoading={youthIntakeLoading}
                youthIntakeError={youthIntakeError}
                boostingYouth={boostingYouth}
                setBoostingYouth={setBoostingYouth}
                youthBoostMsg={youthBoostMsg}
                setYouthBoostMsg={setYouthBoostMsg}
                onReloadYouthIntake={() => loadYouthIntake(entity.refKey)}
              />
            )}

          {isPlayer && !isSearching && visibleFields.some(isTraitField) && (
            <TraitSuggestionsPanel
              fields={entity.fields}
              getValue={getValue}
              isGk={isGk}
              readOnly={readOnlyMode}
              playerKey={entity.uid ?? entity.refKey}
              onApply={commitBatchChanges}
            />
          )}

          {isClub &&
            hasKitColors &&
            (isSearching || activeTabObj.key === "all") &&
            visibleFields.some((f) => f.isKitColor || f.isKitField) &&
            (licensedKitsState.status === "licensed" ||
              licensedKitsState.status === "custom") && (
              <LicensedKitsBanner
                clubName={entity.name}
                dark={dark}
                connected={connected}
                readOnlyMode={readOnlyMode}
                state={licensedKitsState}
                toggling={togglingLicensedKits}
                toggleError={licensedKitsToggleError}
                onRefresh={() => void loadClubLicensedKitsStatus(true)}
                onToggleLicensedKits={(enableLicensed) =>
                  void handleToggleLicensedKits(enableLicensed)
                }
                compact
              />
            )}

          {visibleFields.length > 0 ? (
            renderCompactFieldPanels(
              fieldCtx,
              visibleFields,
              activeTabObj.title || activeTabObj.label
            )
          ) : (
            <div className="surface-card rounded-xl py-8 text-center">
              <div className="text-[13px] font-semibold ink-primary">
                {isSearching ? (
                  `Không tìm thấy trường nào khớp "${filter}"`
                ) : syncingDetails ? (
                  <span className="inline-flex items-center gap-2 ink-secondary">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                    <span>Đang đồng bộ Hồ sơ &amp; Bảng từ FM27...</span>
                  </span>
                ) : (
                  "Không có trường dữ liệu nào trong mục này."
                )}
              </div>
              {isSearching && (
                <button
                  type="button"
                  onClick={() => setFilter("")}
                  className="btn-tonal h-7 px-3 rounded-lg text-[11.5px] mt-2.5 cursor-pointer"
                >
                  Xóa bộ lọc tìm kiếm
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* =================================================================
          STICKY CENTERED FLOATING BATCH DOCK + INSTANT MODE PILL
         ================================================================= */}
      <EntityBatchDock
        instantMode={instantMode}
        applying={applying}
        currencySymbol={currencySymbol}
        pendingCount={pendingCount}
        pendingDraftEntries={pendingDraftEntries}
        showDiffPreview={showDiffPreview}
        setShowDiffPreview={setShowDiffPreview}
        onOpenEditHistory={() => setShowEditHistoryModal(true)}
        onDiscardSingleDraft={onDiscardSingleDraft}
        onDiscardDrafts={onDiscardDrafts}
        onApplyBatch={onApplyBatch}
      />

      {/* =================================================================
          TRANSFER / SWAP / DB RECORD PICKER / NICKNAME MODALS
         ================================================================= */}
      <EntityModals
        entity={entity}
        dark={dark}
        connected={connected}
        currencySymbol={currencySymbol}
        isPlayer={isPlayer}
        isManager={isManager}
        liveCa={liveCa}
        showTransferModal={showTransferModal}
        setShowTransferModal={setShowTransferModal}
        transferMode={transferMode}
        setTransferMode={setTransferMode}
        transferTargetKind={transferTargetKind}
        setTransferTargetKind={setTransferTargetKind}
        transferClubQuery={transferClubQuery}
        setTransferClubQuery={setTransferClubQuery}
        transferClubResults={transferClubResults}
        setTransferClubResults={setTransferClubResults}
        transferSearching={transferSearching}
        transferSearchError={transferSearchError}
        setTransferSearchError={setTransferSearchError}
        transferFormError={transferFormError}
        setTransferFormError={setTransferFormError}
        selectedTransferClub={selectedTransferClub}
        setSelectedTransferClub={setSelectedTransferClub}
        transferFee={transferFee}
        setTransferFee={setTransferFee}
        transferSquadNumber={transferSquadNumber}
        setTransferSquadNumber={setTransferSquadNumber}
        transferDate={transferDate}
        setTransferDate={setTransferDate}
        showAdvancedClauses={showAdvancedClauses}
        setShowAdvancedClauses={setShowAdvancedClauses}
        transferBuyBackPrice={transferBuyBackPrice}
        setTransferBuyBackPrice={setTransferBuyBackPrice}
        transferSellOnPercent={transferSellOnPercent}
        setTransferSellOnPercent={setTransferSellOnPercent}
        loanEndDate={loanEndDate}
        setLoanEndDate={setLoanEndDate}
        loanMonthlyFee={loanMonthlyFee}
        setLoanMonthlyFee={setLoanMonthlyFee}
        loanWagePercent={loanWagePercent}
        setLoanWagePercent={setLoanWagePercent}
        loanFeeToBuy={loanFeeToBuy}
        setLoanFeeToBuy={setLoanFeeToBuy}
        loanCanBeRecalled={loanCanBeRecalled}
        setLoanCanBeRecalled={setLoanCanBeRecalled}
        loanCanPlayCupMatches={loanCanPlayCupMatches}
        setLoanCanPlayCupMatches={setLoanCanPlayCupMatches}
        loanCanPlayAgainstParentClub={loanCanPlayAgainstParentClub}
        setLoanCanPlayAgainstParentClub={setLoanCanPlayAgainstParentClub}
        submittingTransfer={submittingTransfer}
        handleTransferSubmit={handleTransferSubmit}
        showSwapModal={showSwapModal}
        setShowSwapModal={setShowSwapModal}
        swapQuery={swapQuery}
        setSwapQuery={setSwapQuery}
        swapResults={swapResults}
        setSwapResults={setSwapResults}
        swapSearching={swapSearching}
        swapSearchError={swapSearchError}
        selectedSwapPlayer={selectedSwapPlayer}
        setSelectedSwapPlayer={setSelectedSwapPlayer}
        swapFormError={swapFormError}
        setSwapFormError={setSwapFormError}
        submittingSwap={submittingSwap}
        handleSwapSubmit={handleSwapSubmit}
        dbPickerField={dbPickerField}
        setDbPickerField={setDbPickerField}
        dbPickerQuery={dbPickerQuery}
        setDbPickerQuery={setDbPickerQuery}
        dbPickerResults={dbPickerResults}
        dbPickerSearching={dbPickerSearching}
        dbPickerError={dbPickerError}
        dbPickerSubmitError={dbPickerSubmitError}
        dbPickerSubmitting={dbPickerSubmitting}
        runDbFieldSearch={runDbFieldSearch}
        handleSelectDbRecord={handleSelectDbRecord}
        showNicknameModal={showNicknameModal}
        setShowNicknameModal={setShowNicknameModal}
        nicknameInput={nicknameInput}
        setNicknameInput={setNicknameInput}
        nicknameError={nicknameError}
        setNicknameError={setNicknameError}
        submittingNickname={submittingNickname}
        handleNicknameSubmit={handleNicknameSubmit}
      />

      {/* =================================================================
          EDIT HISTORY 2-COLUMN SPLIT MODAL (Applied Undo vs Pending Discard)
         ================================================================= */}
      <EditHistorySplitPanel
        mode="modal"
        open={showEditHistoryModal}
        onClose={() => setShowEditHistoryModal(false)}
        dark={dark}
        entityName={entity.name}
        appliedEntries={vaultRecordsToAppliedEntries(
          Object.values(entityVaultMap)
        )}
        pendingEntries={draftsToPendingEntries(entity.fields, drafts, currencySymbol)}
        undoingId={undoingHistoryId}
        applying={applying}
        onUndoApplied={async (entry) => {
          const rec = Object.values(entityVaultMap).find((r) => r.id === entry.id);
          if (!rec) return;
          setUndoingHistoryId(entry.id);
          try {
            await onRestoreField(rec);
          } finally {
            setUndoingHistoryId(null);
          }
        }}
        onDiscardPending={onDiscardSingleDraft}
        onApplyAllPending={async () => {
          await onApplyBatch();
        }}
        onDiscardAllPending={onDiscardDrafts}
      />

      {/* =================================================================
          DIRECT PLAYER CLONER MODAL (RAM Direct Batch + Languages)
         ================================================================= */}
      {isPerson && (
        <ClonePlayerModal
          open={cloneModalOpen}
          onClose={() => setCloneModalOpen(false)}
          sourceEntity={entity}
          sourceLanguages={personLanguages}
          squad={squad ?? []}
          dark={dark}
          connected={connected}
          readOnlyMode={readOnlyMode}
          onComplete={(summary) => {
            onToast?.(
              summary.failed > 0
                ? "Sao chép chỉ số hoàn tất (có lỗi một phần)"
                : "Đã sao chép chỉ số",
              `${summary.applied} lượt ghi cho ${summary.targets} cầu thủ${
                summary.failed > 0 ? ` · ${summary.failed} lỗi` : ""
              }`,
              summary.failed > 0 ? "warning" : "success"
            );
          }}
        />
      )}

      {/* =================================================================
          SIMILAR PLAYERS MODAL ("Tìm truyền nhân / Bản sao" — Portal)
         ================================================================= */}
      {isPlayer && onFindSimilarPlayers && (
        <SimilarPlayersModal
          open={similarModalOpen}
          entity={entity}
          dark={dark}
          currencySymbol={currencySymbol}
          onClose={() => setSimilarModalOpen(false)}
          onFindSimilar={onFindSimilarPlayers}
          onOpenMatch={(m) =>
            onOpenRelatedEntity?.(m.refKey, "person", m.name, m.uid)
          }
          onCompareMatch={(m) => onCompareSimilarPlayer?.(entity, m)}
        />
      )}
    </div>
  );
};
