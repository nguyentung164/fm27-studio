import React from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  BookmarkPlus,
  Check,
  ChevronDown,
  Copy,
  FileCode2,
  Gauge,
  HeartPulse,
  History,
  ImageDown,
  Loader2,
  Minus,
  MoreHorizontal,
  PieChart,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
  ScanSearch,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  UserMinus,
  UserPlus,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import { bridgeApi } from "../../api";
import type {
  CustomWeightProfile,
  EntityKind,
  EntityResponse,
  FieldItem,
  HeightUnit,
  MovePersonRequest,
  PresetItem,
  RamInjuryEntry,
  SquadPlayer,
  ToastMsg,
  WagePeriod,
  WeightUnit,
} from "../../types";
import {
  formatHeightByUnit,
  formatWageByPeriod,
  formatWeightByUnit,
} from "../../utils/displayUnits";
import {
  computeRadarAxes,
  estimateAttributeLoad,
  formatPotentialBadge,
  getDynamicPaCeiling,
} from "../../utils/fieldMeta";
import { extractActiveLoanContract } from "../../utils/loanArmy";
import {
  getWomenBadgeClass,
  getWomenBadgeLabel,
  inferIsWomenEntity,
} from "../../utils/gender";
import {
  getMetaVerdictBadgeClass,
  type MetaScoreResult,
} from "../../utils/metaScore";
import {
  findRoleProfileForHeroLabel,
  type EditorPositionCode,
  type EditorRoleProfile,
} from "../../utils/roleAttributes";
import {
  downloadPngBlob,
  renderPlayerShareCardPng,
} from "../../utils/shareCardPng";
import { AttributeRadar } from "../AttributeRadar";
import { AttributePizzaChart } from "../charts/AttributePizzaChart";
import { GameAvatar } from "../GameAvatar";
import { extractFootAbility } from "../../utils/footAbility";
import { EntityHeroAffiliations } from "./EntityHeroAffiliations";
import { EntityHeroMenu, EntityHeroMenuItem } from "./EntityHeroMenu";
import { EntityHeroDrawer, EntityHeroDrawerItem, EntityHeroDrawerSection } from "./EntityHeroDrawer";
import { PersonIntelCard } from "./PersonIntelCard";
import { extractEntityHeroMetrics, InjuryCatalogBadge } from "./entityHelpers";

export interface EntityHeroCardProps {
  entity: EntityResponse;
  dark: boolean;
  connected: boolean;
  readOnlyMode: boolean;
  syncingDetails: boolean;
  currencySymbol: string;
  wagePeriod: WagePeriod;
  heightUnit: HeightUnit;
  weightUnit: WeightUnit;
  injuryCatalog?: RamInjuryEntry[];
  onOpenInjuryDictionary?: (initialQuery?: string) => void;
  matchedSquadPlayer?: SquadPlayer;

  // Entity kind booleans & labels
  isClub: boolean;
  isCompetition: boolean;
  isNationLike: boolean;
  isPerson: boolean;
  isPlayer: boolean;
  isStaff: boolean;
  isManager: boolean;
  isGk: boolean;
  entityKindLabel: string;

  // Live header metrics & helpers
  liveCa: number;
  livePa: number;
  liveRep: number;
  paBadge: ReturnType<typeof formatPotentialBadge>;
  caField?: FieldItem;
  paField?: FieldItem;
  getValue: (f: FieldItem) => string;
  radarAxes: ReturnType<typeof computeRadarAxes>;
  attrLoad: ReturnType<typeof estimateAttributeLoad> | null;
  activeRoleProfile: EditorRoleProfile | null;

  // Status / counts
  activeVaultCount: number;
  pendingCount: number;
  copiedUid: boolean;
  restoringAll: boolean;
  runningAction: string | null;
  quickContractBusy: "move_my_club" | "release_free" | null;
  setQuickContractBusy: (v: "move_my_club" | "release_free" | null) => void;

  // Utility panels / popovers
  showPizzaPanel: boolean;
  setShowPizzaPanel: React.Dispatch<React.SetStateAction<boolean>>;
  showPersonIntelDrawer: boolean;
  setShowPersonIntelDrawer: React.Dispatch<React.SetStateAction<boolean>>;
  isProfileOrAllTab: boolean;
  showPresetModal: boolean;
  setShowPresetModal: React.Dispatch<React.SetStateAction<boolean>>;
  showBoostMenu: boolean;
  setShowBoostMenu: React.Dispatch<React.SetStateAction<boolean>>;
  setShowMoreActions: React.Dispatch<React.SetStateAction<boolean>>;
  setConfirmDangerAction: (v: string | null) => void;
  boostMenuRef: React.RefObject<HTMLDivElement | null>;
  closeHeroPopovers: () => void;

  // Presets
  presetName: string;
  setPresetName: (v: string) => void;
  savingPreset: boolean;
  presetCategory: string;
  builtInCategoryPresets: PresetItem[];
  customCategoryPresets: PresetItem[];
  handleSavePresetSubmit: () => Promise<void>;
  onApplyPreset: (preset: PresetItem) => void;

  // Contextual action lists
  visibleCorePlayerAttrs: FieldItem[];
  visibleStaffAttrs: FieldItem[];
  clubBudgetTargetFields: FieldItem[];
  clubFacilityFields: FieldItem[];
  editableRepFields: FieldItem[];
  nationYouthRatingField?: FieldItem;

  // Callbacks
  onOpenVault: () => void;
  handleRestoreEntityAllClick: () => Promise<void>;
  handleCopyUid: () => Promise<void>;
  handleReloadClick: () => void;
  setShowEditHistoryModal: (open: boolean) => void;
  setSubTab: (tabId: string) => void;
  setHighlightMuted: (v: boolean) => void;
  setHighlightPos: (p: EditorPositionCode | null) => void;
  setHighlightRoleId: (id: string | null) => void;
  isSearching: boolean;
  setFilter: (v: string) => void;
  commitBatchChanges: (changes: Array<{ field: FieldItem; value: string }>) => void;
  applyPlayerSuperstar: () => void;
  applyPlayerMax20Visible: () => void;
  applyPlayerDeltaVisible: (delta: number) => void;
  applyClubMoneyBoost: () => void;
  applyClubFacilitiesMax20: () => void;
  applyStaffWorldClass: () => void;
  applyStaffMax20Visible: () => void;
  applyStaffDeltaVisible: (delta: number) => void;
  applyMaxReputation: () => void;
  executeEntityAction: (
    action: string,
    label: string,
    options?: {
      canonical?: boolean;
      choiceIndex?: number;
      targetOverride?: "ref" | "manager";
    }
  ) => Promise<void>;
  openTransferModal: () => void;
  openSwapModal: () => void;
  onOpenCloneModal: () => void;
  onOpenSimilarModal: () => void;
  onOpenTemplateFromEntity?: (entity: EntityResponse) => void;
  onOpenRelatedEntity?: (
    refKey: string,
    kind: EntityKind,
    name: string,
    uid?: number
  ) => void;
  onGlobalSearch?: unknown;
  onMovePerson?: (req: MovePersonRequest) => Promise<boolean>;
  onSwapPlayers?: unknown;
  onFindSimilarPlayers?: unknown;
  myClubRefKey?: string;
  myClubName?: string;
  onReload: () => void;
  onToast?: (title: string, detail?: string, tone?: ToastMsg["tone"]) => void;
  extendedActionsMenu: React.ReactNode;

  // FM-Arena Meta Score, Custom Role Weighting & PNG Share Card context
  metaResult?: MetaScoreResult | null;
  customWeightProfile?: CustomWeightProfile | null;
  onOpenRoleWeightEditor?: () => void;
  nationalTeam?: string;
  shareCardMeta?: {
    position: string;
    age?: number;
    clubName?: string;
    nationality?: string;
    valueText?: string;
    peakCa?: number;
    topAttrs?: Array<{ label: string; value: number }>;
  };
}

export const EntityHeroCard: React.FC<EntityHeroCardProps> = ({
  entity,
  dark,
  connected,
  readOnlyMode,
  syncingDetails,
  currencySymbol,
  wagePeriod,
  heightUnit,
  weightUnit,
  injuryCatalog,
  onOpenInjuryDictionary,
  matchedSquadPlayer,
  isClub,
  isCompetition,
  isNationLike,
  isPerson,
  isPlayer,
  isStaff,
  isManager,
  isGk,
  entityKindLabel,
  liveCa,
  livePa,
  liveRep,
  paBadge,
  caField,
  paField,
  getValue,
  radarAxes,
  attrLoad,
  activeRoleProfile,
  activeVaultCount,
  pendingCount,
  copiedUid,
  restoringAll,
  runningAction,
  quickContractBusy,
  setQuickContractBusy,
  showPizzaPanel,
  setShowPizzaPanel,
  showPersonIntelDrawer,
  setShowPersonIntelDrawer,
  isProfileOrAllTab,
  showPresetModal,
  setShowPresetModal,
  showBoostMenu,
  setShowBoostMenu,
  setShowMoreActions,
  setConfirmDangerAction,
  boostMenuRef,
  closeHeroPopovers,
  presetName,
  setPresetName,
  savingPreset,
  presetCategory,
  builtInCategoryPresets,
  customCategoryPresets,
  handleSavePresetSubmit,
  onApplyPreset,
  visibleCorePlayerAttrs,
  visibleStaffAttrs,
  clubBudgetTargetFields,
  clubFacilityFields,
  editableRepFields,
  nationYouthRatingField,
  onOpenVault,
  handleRestoreEntityAllClick,
  handleCopyUid,
  handleReloadClick,
  setShowEditHistoryModal,
  setSubTab,
  setHighlightMuted,
  setHighlightPos,
  setHighlightRoleId,
  isSearching,
  setFilter,
  commitBatchChanges,
  applyPlayerSuperstar,
  applyPlayerMax20Visible,
  applyPlayerDeltaVisible,
  applyClubMoneyBoost,
  applyClubFacilitiesMax20,
  applyStaffWorldClass,
  applyStaffMax20Visible,
  applyStaffDeltaVisible,
  applyMaxReputation,
  executeEntityAction,
  openTransferModal,
  openSwapModal,
  onOpenCloneModal,
  onOpenSimilarModal,
  onOpenTemplateFromEntity,
  onOpenRelatedEntity,
  onGlobalSearch,
  onMovePerson,
  onSwapPlayers,
  onFindSimilarPlayers,
  myClubRefKey,
  myClubName,
  onReload,
  onToast,
  extendedActionsMenu,
  metaResult = null,
  customWeightProfile = null,
  onOpenRoleWeightEditor,
  nationalTeam,
  shareCardMeta,
}) => {
  const [activeHeroMenu, setActiveHeroMenu] = React.useState<"utilities" | "player" | null>(null);
  const [exportingPng, setExportingPng] = React.useState(false);
  const [loadedClub, setLoadedClub] = React.useState<{
    source: EntityResponse;
    name: string;
    refKey?: string;
    uid?: number;
  }>();
  const profileClubName = shareCardMeta?.clubName;
  const currentClub = connected && loadedClub?.source === entity ? loadedClub : undefined;
  const clubName = currentClub?.name ?? profileClubName;
  const clubRefKey = currentClub?.refKey;
  const nationality = shareCardMeta?.nationality;

  React.useEffect(() => setActiveHeroMenu(null), [entity.refKey]);

  const toggleHeroMenu = (menu: "utilities" | "player", open: boolean) => {
    closeHeroPopovers();
    setActiveHeroMenu((current) => open ? menu : current === menu ? null : current);
  };

  const runHeroMenuAction = (action: () => void) => {
    setActiveHeroMenu(null);
    closeHeroPopovers();
    action();
  };

  const movePlayerToMyClub = async (movePerson: NonNullable<EntityHeroCardProps["onMovePerson"]>, refKey: string) => {
    setQuickContractBusy("move_my_club");
    try {
      const moved = await movePerson({ personRefKey: entity.refKey, clubRefKey: refKey, mode: "permanent", fee: 0 });
      if (moved) onReload();
    } finally {
      setQuickContractBusy(null);
    }
  };

  const releasePlayer = async () => {
    setQuickContractBusy("release_free");
    try {
      const result = await bridgeApi.releaseOnFree(entity.refKey);
      if (result.ok) {
        onToast?.("Đã giải phóng hợp đồng tự do", `${entity.name} đã thành cầu thủ tự do`, "success");
        onReload();
      } else {
        onToast?.("Không thể giải phóng hợp đồng", result.error || "FM27 từ chối thao tác này cho cầu thủ hiện tại.", "error");
      }
    } catch (error) {
      onToast?.("Lỗi giải phóng hợp đồng", error instanceof Error ? error.message : String(error), "error");
    } finally {
      setQuickContractBusy(null);
    }
  };

  React.useEffect(() => {
    if (!isPerson || !connected || profileClubName) return;
    let cancelled = false;

    async function loadClub() {
      const intel = await bridgeApi.getRamPersonIntel({ refKey: entity.refKey, uid: entity.uid });
      const contract = extractActiveLoanContract(intel);
      if (cancelled || !contract) return;

      const name = contract.clubName?.trim();
      if (name) {
        setLoadedClub({ source: entity, name, refKey: contract.clubRefKey, uid: contract.clubUid });
        return;
      }

      const { clubDbIndex, clubUid, clubRefKey } = contract;
      if (clubDbIndex === undefined || clubDbIndex < 0 || !clubUid) return;
      const result = await bridgeApi.scanDatabase({ type: "club", start: clubDbIndex, count: 1 });
      const club = result.items.find((item) => item.uid === clubUid);
      if (!cancelled && club?.name) {
        setLoadedClub({ source: entity, name: club.name, refKey: club.refKey || clubRefKey, uid: clubUid });
      }
    }

    void loadClub().catch(() => {});
    return () => { cancelled = true; };
  }, [entity, isPerson, connected, profileClubName]);

  const heroMetrics = extractEntityHeroMetrics(entity, getValue, matchedSquadPlayer);
  const formattedHeight =
    heroMetrics.heightCm !== null
      ? formatHeightByUnit(heroMetrics.heightCm, heightUnit)
      : null;
  const formattedWeight =
    heroMetrics.weightKg !== null
      ? formatWeightByUnit(heroMetrics.weightKg, weightUnit)
      : null;
  const formattedWage =
    heroMetrics.weeklyWage !== null
      ? formatWageByPeriod(heroMetrics.weeklyWage, currencySymbol, wagePeriod)
      : null;
  const formattedClubWageBudget =
    heroMetrics.clubWageBudget !== null
      ? formatWageByPeriod(heroMetrics.clubWageBudget, currencySymbol, wagePeriod)
      : null;

  const cloneDisabled = !connected || readOnlyMode;
  const cloneTooltip = !connected
    ? "Chưa kết nối FM27"
    : readOnlyMode
    ? "Chế độ Chỉ Đọc đang bật — không thể sao chép chỉ số qua RAM"
    : "Sao chép chọn lọc chỉ số, vị trí, chỉ số ẩn & ngôn ngữ sang 1 hoặc nhiều cầu thủ qua RAM";

  const handleExportShareCardPng = async () => {
    if (exportingPng || !isPerson) return;
    closeHeroPopovers();
    setExportingPng(true);
    try {
      const resolvedTopAttrs =
        shareCardMeta?.topAttrs && shareCardMeta.topAttrs.length > 0
          ? shareCardMeta.topAttrs
          : metaResult?.topStrengths.map((s) => ({
              label: s.labelVi,
              value: s.value,
            }));
      const blob = await renderPlayerShareCardPng({
        name: entity.name,
        clubName,
        position:
          shareCardMeta?.position || (isGk ? "GK" : isPlayer ? "PLAYER" : "STAFF"),
        age: shareCardMeta?.age,
        nationality: shareCardMeta?.nationality,
        ca: liveCa,
        pa: livePa,
        metaScore: metaResult?.metaScore,
        peakCa: shareCardMeta?.peakCa,
        wageText: formattedWage ?? undefined,
        valueText: shareCardMeta?.valueText,
        isNewgen: Boolean(entity.isNewgen),
        topAttrs: resolvedTopAttrs,
      });
      const filename = `FM27_${entity.name}_${entity.uid}.png`;
      downloadPngBlob(blob, filename);
      onToast?.(
        "Đã xuất thẻ PNG cầu thủ",
        `${entity.name} · ${filename}`,
        "success"
      );
    } catch (err) {
      onToast?.(
        "Không thể xuất thẻ PNG",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setExportingPng(false);
    }
  };

  const metaTooltip = metaResult
    ? `FM-Arena Meta Score: ${metaResult.metaScore.toFixed(1)}/100 (Kỳ vọng CA: ${metaResult.caExpectedScore.toFixed(1)} · Hiệu suất: ${
        metaResult.efficiencyGap >= 0 ? "+" : ""
      }${metaResult.efficiencyGap.toFixed(1)}) · Thể chất: ${metaResult.physicalIndex.toFixed(1)}${
        metaResult.customScore !== undefined && customWeightProfile
          ? ` · Trọng số "${customWeightProfile.name}": ${metaResult.customScore.toFixed(1)}`
          : ""
      }${metaResult.isEstimated ? " · Ước lượng theo CA" : ""}${
        onOpenRoleWeightEditor ? " — Bấm để chỉnh Bộ Trọng Số Vai Trò" : ""
      }`
    : undefined;

  return (
    <section className="surface-hero rounded-xl px-4 py-3 relative">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 min-w-0">
        <div className="flex items-center gap-4 min-w-0 flex-1">
          {/* Large Hero Portrait / Club Logo / Competition Emblem Pedestal */}
          <div
            className="surface-elevated w-24 h-24 rounded-2xl shrink-0 flex items-center justify-center p-1.5"
            title={
              isPerson
                ? `${entity.name} · CA ${liveCa} · PA ${paBadge.label}`
                : `${entity.name} · Danh tiếng ${liveRep.toLocaleString("en-US")}`
            }
          >
            <GameAvatar
              uid={entity.uid}
              refKey={entity.refKey}
              name={entity.name}
              kind={
                entity.kind === "club"
                  ? "club"
                  : entity.kind === "competition"
                  ? "competition"
                  : entity.kind === "nation" || entity.kind === "national_team"
                  ? "nation"
                  : "person"
              }
              size="2xl"
              dark={dark}
              enabled={connected}
            />
          </div>

          {/* Entity Identity + Inline CA/PA or Reputation Pills + Action Bar */}
          <div className="min-w-0 flex-1 space-y-1.5">
            {/* Top Meta Row: Identity Left + System Utilities (Intel, Pizza, History, Preset & Reload) Right */}
            <div className="flex flex-col md:flex-row items-start justify-between gap-2 min-w-0">
              <div className="flex flex-wrap items-center min-h-6 gap-1.5 text-[10.5px] font-medium ink-secondary min-w-0">
                <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent font-semibold">
                  {entityKindLabel}
                </span>
                {inferIsWomenEntity({
                  isFemale: entity.isFemale,
                  name: entity.name,
                  kind: entity.kind,
                }) && (
                  <span
                    className={`px-2 py-0.5 rounded-full font-bold ${getWomenBadgeClass(
                      dark
                    )}`}
                    title="Bóng đá Nữ (Women's Football)"
                  >
                    {getWomenBadgeLabel(entity.kind)}
                  </span>
                )}

                {entity.isNewgen && (
                  <span
                    className={`px-2 py-0.5 rounded-full font-bold ${
                      dark
                        ? "bg-violet-500/18 text-violet-300"
                        : "bg-violet-500/14 text-violet-700"
                    }`}
                    title="Cầu thủ/Nhân sự tái sinh (Regenerated / Newgen trong RAM FM27)"
                  >
                    Newgen
                  </span>
                )}
                {entity.kind === "club" && typeof entity.maxEscSlots === "number" && (
                  <span
                    className="surface-elevated px-2 py-0.5 rounded-full font-semibold tabular-nums ink-secondary"
                    title="Số suất ESC tối đa (Elite Significant Contribution · Chỉ đọc)"
                  >
                    ESC: <strong className="ink-primary">{entity.maxEscSlots}</strong>
                  </span>
                )}

                {/* Compact CA/PA or Reputation Stat Pill */}
                <span
                  className="surface-elevated inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold tabular-nums"
                  title={
                    isPerson
                      ? `Current Ability ${liveCa} · Potential Ability ${paBadge.label}`
                      : `Danh tiếng: ${liveRep.toLocaleString("en-US")}`
                  }
                >
                  {isPerson ? (
                    <>
                      <span className="ink-muted">CA</span>
                      <span className="text-accent font-bold">{liveCa}</span>
                      <span className="ink-muted">·</span>
                      <span className="ink-muted">PA</span>
                      <span className="ink-primary font-bold">{livePa}</span>
                    </>
                  ) : (
                    <>
                      <span className="ink-muted">Danh tiếng</span>
                      <span className="text-accent font-bold">
                        {liveRep.toLocaleString("en-US")}
                      </span>
                    </>
                  )}
                </span>

                {/* FM-Arena Meta Score Pill (clickable to customize Role Weights when handler provided) */}
                {isPerson &&
                  metaResult &&
                  (onOpenRoleWeightEditor ? (
                    <button
                      type="button"
                      onClick={() => {
                        closeHeroPopovers();
                        onOpenRoleWeightEditor();
                      }}
                      title={metaTooltip}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums cursor-pointer transition hover:brightness-110 ${getMetaVerdictBadgeClass(
                        metaResult.verdict,
                        dark
                      )}`}
                    >
                      <Gauge className="w-3 h-3 shrink-0" />
                      <span>Meta {Math.round(metaResult.metaScore)}</span>
                      <span className="opacity-60">·</span>
                      <span>{metaResult.verdictLabel}</span>
                      {customWeightProfile && metaResult.customScore !== undefined && (
                        <span className="opacity-80 font-semibold">
                          ({Math.round(metaResult.customScore)})
                        </span>
                      )}
                    </button>
                  ) : (
                    <span
                      title={metaTooltip}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums ${getMetaVerdictBadgeClass(
                        metaResult.verdict,
                        dark
                      )}`}
                    >
                      <Gauge className="w-3 h-3 shrink-0" />
                      <span>Meta {Math.round(metaResult.metaScore)}</span>
                      <span className="opacity-60">·</span>
                      <span>{metaResult.verdictLabel}</span>
                      {customWeightProfile && metaResult.customScore !== undefined && (
                        <span className="opacity-80 font-semibold">
                          ({Math.round(metaResult.customScore)})
                        </span>
                      )}
                    </span>
                  ))}

                {/* Formatted Height / Weight / Wage Summary Badges (Display Units) */}
                {isPerson && (formattedHeight || formattedWeight) && (
                  <span
                    className="surface-elevated inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold tabular-nums ink-secondary"
                    title="Thể hình theo đơn vị hiển thị đang chọn trong Cài đặt"
                  >
                    {formattedHeight && formattedHeight !== "—" && (
                      <span className="ink-primary">{formattedHeight}</span>
                    )}
                    {formattedHeight &&
                      formattedHeight !== "—" &&
                      formattedWeight &&
                      formattedWeight !== "—" && <span className="ink-muted">·</span>}
                    {formattedWeight && formattedWeight !== "—" && (
                      <span className="ink-primary">{formattedWeight}</span>
                    )}
                  </span>
                )}

                {isPerson && formattedWage && (
                  <span
                    className="surface-elevated inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold tabular-nums text-accent"
                    title="Lương hiển thị theo chu kỳ đang chọn trong Cài đặt"
                  >
                    {formattedWage}
                  </span>
                )}

                {isClub && formattedClubWageBudget && (
                  <span
                    className="surface-elevated inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold tabular-nums text-accent"
                    title="Quỹ lương CLB theo chu kỳ hiển thị đang chọn trong Cài đặt"
                  >
                    <span className="ink-muted font-medium">Quỹ lương</span>
                    <span>{formattedClubWageBudget}</span>
                  </span>
                )}

                {/* Active Injury Catalog Badge (Severity + Days Range + Recurring + Dictionary Link) */}
                {isPerson && heroMetrics.activeInjuryText && (
                  <InjuryCatalogBadge
                    injuryText={heroMetrics.activeInjuryText}
                    injuryCatalog={injuryCatalog}
                    dark={dark}
                    showInjuryName
                    onOpenInjuryDictionary={onOpenInjuryDictionary}
                  />
                )}

                {/* Dual-role Player-Coach / Player-Manager Staff CA/PA pill */}
                {isPlayer &&
                  entity.isStaff &&
                  ((entity.staffCa ?? 0) > 0 || (entity.staffPa ?? 0) > 0) && (
                    <button
                      type="button"
                      onClick={() => setSubTab("staff")}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold tabular-nums cursor-pointer transition hover:brightness-110 ${
                        dark
                          ? "bg-violet-500/16 text-violet-300"
                          : "bg-violet-500/12 text-violet-700"
                      }`}
                      title="Cầu thủ kiêm HLV — bấm để mở tab Nhân sự (HLV)"
                    >
                      <span>Kiêm HLV</span>
                      <span className="opacity-70">CA</span>
                      <span className="font-bold">{entity.staffCa ?? 0}</span>
                      <span className="opacity-70">· PA</span>
                      <span className="font-bold">{entity.staffPa ?? 0}</span>
                    </button>
                  )}

                {/* Copyable UID Pill */}
                <button
                  type="button"
                  onClick={() => void handleCopyUid()}
                  title="Bấm để sao chép UID"
                  className="btn-tonal inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-mono-code tabular-nums cursor-pointer"
                >
                  {copiedUid ? (
                    <>
                      <Check className="w-2.5 h-2.5 text-accent" />
                      <span className="text-accent font-semibold">
                        Đã chép #{entity.uid}
                      </span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-2.5 h-2.5 opacity-65" />
                      <span>UID #{entity.uid}</span>
                    </>
                  )}
                </button>

                <span className="ink-muted tabular-nums">
                  · {entity.fields.length} thuộc tính
                </span>

                {syncingDetails && (
                  <span
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-semibold"
                    title="Chỉ số, Vị trí và Chỉ số ẩn đã sẵn sàng để sửa ngay qua RAM Turbo — Hồ sơ chi tiết & Bảng đang tự đồng bộ nền"
                  >
                    <Loader2 className="w-2.5 h-2.5 animate-spin shrink-0" />
                    <span>RAM tức thì · Đang nạp Hồ sơ &amp; Bảng...</span>
                  </span>
                )}

                {/* Vault Status Pill & Restore Entity Button */}
                {activeVaultCount > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={onOpenVault}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent-soft text-accent font-semibold cursor-pointer hover:brightness-110 transition"
                      title="Mở Change Vault để xem bản gốc đã lưu"
                    >
                      <History className="w-2.5 h-2.5" />
                      {activeVaultCount} bản gốc đã lưu
                    </button>
                    <button
                      type="button"
                      disabled={restoringAll}
                      onClick={() => void handleRestoreEntityAllClick()}
                      className="btn-ghost inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10.5px] font-semibold cursor-pointer disabled:opacity-50"
                      title="Khôi phục toàn bộ thuộc tính đã lưu về bản gốc"
                    >
                      {restoringAll ? (
                        <Loader2 className="w-2.5 h-2.5 animate-spin" />
                      ) : (
                        <RotateCcw className="w-2.5 h-2.5" />
                      )}
                      Khôi phục gốc
                    </button>
                  </>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                <EntityHeroMenu
                  label="Tiện ích hồ sơ"
                  icon={<SlidersHorizontal className="size-4" />}
                  open={activeHeroMenu === "utilities"}
                  onOpenChange={(open) => toggleHeroMenu("utilities", open)}
                  align="end"
                  highlighted={pendingCount > 0 || activeVaultCount > 0}
                >
                  {isPerson && !isProfileOrAllTab && connected && (
                    <EntityHeroMenuItem
                      icon={<Zap className="size-4" />}
                      active={showPersonIntelDrawer}
                      onClick={() => runHeroMenuAction(() => setShowPersonIntelDrawer((open) => !open))}
                    >
                      Intel RAM
                    </EntityHeroMenuItem>
                  )}
                  {isPlayer && radarAxes.length >= 3 && (
                    <EntityHeroMenuItem
                      icon={<PieChart className="size-4" />}
                      active={showPizzaPanel}
                      onClick={() => runHeroMenuAction(() => setShowPizzaPanel((open) => !open))}
                    >
                      Biểu đồ Pizza
                    </EntityHeroMenuItem>
                  )}
                  {isPerson && (
                    <EntityHeroMenuItem
                      icon={exportingPng
                        ? <Loader2 className="size-4 animate-spin" />
                        : <ImageDown className="size-4" />}
                      disabled={exportingPng}
                      onClick={() => runHeroMenuAction(() => void handleExportShareCardPng())}
                    >
                      Xuất thẻ PNG
                    </EntityHeroMenuItem>
                  )}
                  <EntityHeroMenuItem
                    icon={<History className="size-4" />}
                    onClick={() => runHeroMenuAction(() => setShowEditHistoryModal(true))}
                  >
                    Lịch sử
                    {(pendingCount > 0 || activeVaultCount > 0) && (
                      <span className="ml-auto text-accent tabular-nums">{activeVaultCount}/{pendingCount}</span>
                    )}
                  </EntityHeroMenuItem>
                  <EntityHeroMenuItem
                    icon={<BookmarkPlus className="size-4" />}
                    onClick={() => runHeroMenuAction(() => setShowPresetModal((open) => !open))}
                  >
                    Kho Preset
                  </EntityHeroMenuItem>
                  <EntityHeroMenuItem
                    icon={<RefreshCw className="size-4" />}
                    onClick={() => runHeroMenuAction(handleReloadClick)}
                  >
                    Tải lại dữ liệu từ FM27
                  </EntityHeroMenuItem>
                </EntityHeroMenu>
                {isPlayer && (
                  <EntityHeroDrawer
                    label="Thao tác cầu thủ"
                    subtitle={entity.name}
                    icon={<MoreHorizontal className="size-4" />}
                    open={activeHeroMenu === "player"}
                    onOpenChange={(open) => toggleHeroMenu("player", open)}
                  >
                    <EntityHeroDrawerSection
                      title="Chỉ số nhanh"
                      description="Đưa thay đổi vào bản nháp — kiểm tra rồi bấm Lưu để ghi vào FM27."
                    >
                      <EntityHeroDrawerItem
                        icon={<Wand2 className="size-4" />}
                        hint="CA 195 · PA 200, chỉ số kỹ năng 18, chỉ số tiêu cực về 1."
                        onClick={() => runHeroMenuAction(applyPlayerSuperstar)}
                      >
                        Siêu sao 195/200
                      </EntityHeroDrawerItem>
                      <EntityHeroDrawerItem
                        icon={<Sparkles className="size-4" />}
                        hint="Đặt 20 cho mọi chỉ số 1–20 đang hiển thị ở tab hiện tại."
                        disabled={visibleCorePlayerAttrs.length === 0}
                        onClick={() => runHeroMenuAction(applyPlayerMax20Visible)}
                      >
                        Max 20 chỉ số đang xem
                      </EntityHeroDrawerItem>
                      {visibleCorePlayerAttrs.length > 0 && (
                        <>
                          <EntityHeroDrawerItem
                            icon={<Minus className="size-4" />}
                            hint="Trừ 1 điểm cho các chỉ số đang xem (bấm nhiều lần được)."
                            onClick={() => applyPlayerDeltaVisible(-1)}
                          >
                            Giảm 1 chỉ số đang xem
                          </EntityHeroDrawerItem>
                          <EntityHeroDrawerItem
                            icon={<Plus className="size-4" />}
                            hint="Cộng 1 điểm cho các chỉ số đang xem (bấm nhiều lần được)."
                            onClick={() => applyPlayerDeltaVisible(1)}
                          >
                            Tăng 1 chỉ số đang xem
                          </EntityHeroDrawerItem>
                        </>
                      )}
                    </EntityHeroDrawerSection>

                    <EntityHeroDrawerSection
                      title="Thể trạng"
                      description="Lệnh chạy trực tiếp trong FM27."
                    >
                      <EntityHeroDrawerItem
                        icon={runningAction === "PlayerRemoveAllInjuries"
                          ? <Loader2 className="size-4 animate-spin" />
                          : <HeartPulse className="size-4" />}
                        hint="Xóa toàn bộ chấn thương hiện tại của cầu thủ."
                        disabled={!connected || runningAction !== null}
                        onClick={() => runHeroMenuAction(() => void executeEntityAction(
                          "PlayerRemoveAllInjuries", "Chữa chấn thương cầu thủ",
                        ))}
                      >
                        Chữa chấn thương
                      </EntityHeroDrawerItem>
                    </EntityHeroDrawerSection>

                    {Boolean(onGlobalSearch) && (onMovePerson || Boolean(onSwapPlayers)) && (
                      <EntityHeroDrawerSection
                        title="Chuyển nhượng & hợp đồng"
                        description={readOnlyMode
                          ? "Chế độ chỉ đọc: các lệnh ghi hợp đồng đang bị khóa."
                          : "Thay đổi CLB của cầu thủ ngay trong save đang chơi."}
                      >
                        {onMovePerson && (
                          <EntityHeroDrawerItem
                            icon={<ArrowLeftRight className="size-4" />}
                            hint="Chọn CLB đích, bán đứt hoặc cho mượn kèm phí."
                            disabled={!connected}
                            onClick={() => runHeroMenuAction(openTransferModal)}
                          >
                            Chuyển CLB / Cho mượn
                          </EntityHeroDrawerItem>
                        )}
                        {Boolean(onSwapPlayers) && (
                          <EntityHeroDrawerItem
                            icon={<Repeat className="size-4" />}
                            hint="Hoán đổi CLB giữa cầu thủ này và một cầu thủ khác."
                            disabled={!connected}
                            onClick={() => runHeroMenuAction(openSwapModal)}
                          >
                            Đổi cầu thủ
                          </EntityHeroDrawerItem>
                        )}
                        {onMovePerson && Boolean(onSwapPlayers) && myClubRefKey && (
                          <EntityHeroDrawerItem
                            icon={<UserPlus className="size-4" />}
                            hint="Chuyển ngay về CLB bạn dẫn dắt, phí 0."
                            disabled={!connected || readOnlyMode || quickContractBusy !== null}
                            onClick={() => runHeroMenuAction(() => void movePlayerToMyClub(onMovePerson, myClubRefKey))}
                          >
                            Kéo về {myClubName || "CLB của tôi"} (miễn phí)
                          </EntityHeroDrawerItem>
                        )}
                        {onMovePerson && Boolean(onSwapPlayers) && (
                          <EntityHeroDrawerItem
                            icon={<UserMinus className="size-4" />}
                            hint="Chấm dứt hợp đồng, cầu thủ thành tự do."
                            danger
                            disabled={!connected || readOnlyMode || quickContractBusy !== null}
                            onClick={() => runHeroMenuAction(() => void releasePlayer())}
                          >
                            Giải phóng tự do
                          </EntityHeroDrawerItem>
                        )}
                      </EntityHeroDrawerSection>
                    )}

                    <EntityHeroDrawerSection
                      title="Sao chép & tìm kiếm"
                      description="Dùng hồ sơ này làm nguồn cho cầu thủ khác."
                    >
                      <EntityHeroDrawerItem
                        icon={<Copy className="size-4" />}
                        hint="Chép chỉ số sang một cầu thủ khác."
                        disabled={cloneDisabled}
                        title={cloneTooltip}
                        onClick={() => runHeroMenuAction(onOpenCloneModal)}
                      >
                        Sao chép chỉ số…
                      </EntityHeroDrawerItem>
                      {onOpenTemplateFromEntity && (
                        <EntityHeroDrawerItem
                          icon={<FileCode2 className="size-4" />}
                          hint="Lưu chỉ số hiện tại thành mẫu để áp cho cầu thủ khác."
                          onClick={() => runHeroMenuAction(() => onOpenTemplateFromEntity(entity))}
                        >
                          Tạo mẫu từ cầu thủ
                        </EntityHeroDrawerItem>
                      )}
                      {Boolean(onFindSimilarPlayers) && (
                        <EntityHeroDrawerItem
                          icon={<ScanSearch className="size-4" />}
                          hint="Tìm cầu thủ có hồ sơ chỉ số tương đồng (truyền nhân / bản sao)."
                          disabled={!connected}
                          onClick={() => runHeroMenuAction(onOpenSimilarModal)}
                        >
                          Tìm truyền nhân
                        </EntityHeroDrawerItem>
                      )}
                    </EntityHeroDrawerSection>

                    <EntityHeroDrawerSection
                      title="Lệnh FM27 mở rộng"
                      description="Lệnh native của FM27 (khen/chê, agent, tuyển trạch, ĐTQG…). Lệnh nguy hiểm cần bấm 2 lần."
                    >
                      {extendedActionsMenu}
                    </EntityHeroDrawerSection>
                  </EntityHeroDrawer>
                )}
              </div>
            </div>

            {/* Entity Name + Compact ♂/♀ Icon + Official FM27 Club Kits + Inline Best-Role Pills */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 min-w-0">
              <h1 className="text-xl md:text-2xl font-bold leading-tight tracking-[-0.02em] ink-primary truncate max-w-full inline-flex items-center gap-1.5">
                {isPerson && (
                  <span
                    className={`text-[15px] font-extrabold leading-none shrink-0 ${
                      entity.isFemale
                        ? dark
                          ? "text-pink-400"
                          : "text-pink-600"
                        : dark
                        ? "text-sky-400/80"
                        : "text-sky-600/80"
                    }`}
                    title={entity.isFemale ? "Giới tính: Nữ (♀)" : "Giới tính: Nam (♂)"}
                  >
                    {entity.isFemale ? "♀" : "♂"}
                  </span>
                )}
                <span className="truncate">{entity.name}</span>
              </h1>
              {entity.kind === "club" && (
                <div className="flex items-center gap-1 shrink-0">
                  <GameAvatar
                    uid={entity.uid}
                    name={entity.name}
                    kind="kit"
                    size="md"
                    dark={dark}
                    enabled={connected}
                  />
                  <GameAvatar
                    uid={entity.uid}
                    name={entity.name}
                    kind="kit_away"
                    size="md"
                    dark={dark}
                    enabled={connected}
                  />
                </div>
              )}

              {isPlayer &&
                attrLoad &&
                (attrLoad.topRoles.length > 0 || attrLoad.overCaWarning) && (
                  <div className="flex flex-wrap items-center gap-1">
                    {attrLoad.topRoles.map((r) => {
                      const matchedRole = findRoleProfileForHeroLabel(r.role);
                      const isRoleActive = Boolean(
                        matchedRole && activeRoleProfile?.id === matchedRole.id
                      );
                      return (
                        <button
                          key={r.role}
                          type="button"
                          onClick={() => {
                            if (!matchedRole) return;
                            setHighlightMuted(false);
                            setHighlightPos(matchedRole.position);
                            setHighlightRoleId(matchedRole.id);
                            if (isSearching) setFilter("");
                            setSubTab("primary");
                          }}
                          className={`inline-flex items-center gap-1 py-0.5 px-2 rounded-full text-[10.5px] font-semibold transition cursor-pointer ${
                            isRoleActive
                              ? "bg-accent-soft text-accent"
                              : "surface-elevated ink-secondary hover:text-[var(--ink-primary)] hover:bg-[var(--bg-elevated-hover)]"
                          }`}
                          title={`Độ phù hợp vai trò ${r.role}: ${r.score}% (TB chỉ số cốt lõi ${attrLoad.avgCore}) — bấm để tô màu bộ chỉ số`}
                        >
                          <span className="truncate max-w-[125px]">{r.role}</span>
                          <span className="text-accent font-bold tabular-nums">
                            {r.score}%
                          </span>
                        </button>
                      );
                    })}

                    {attrLoad.overCaWarning && (
                      <div
                        className={`inline-flex flex-wrap items-center gap-1 py-0.5 px-2 rounded-full text-[10.5px] font-semibold ${
                          dark
                            ? "bg-amber-500/15 text-amber-300"
                            : "bg-amber-500/16 text-amber-800"
                        }`}
                      >
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>
                          Chỉ số vượt CA (~{attrLoad.estimatedCa} vs CA{" "}
                          {attrLoad.currentCa ?? liveCa})
                        </span>
                        {caField &&
                          !caField.isReadOnly &&
                          (() => {
                            const targetCa = Math.min(200, attrLoad.estimatedCa);
                            const dynCeiling = getDynamicPaCeiling(livePa);
                            const needsPaBump = Boolean(
                              paField &&
                                !paField.isReadOnly &&
                                ((livePa > 0 && livePa < targetCa) ||
                                  (dynCeiling !== null && targetCa > dynCeiling))
                            );
                            return (
                              <button
                                type="button"
                                onClick={() => {
                                  const updates: Array<{
                                    field: FieldItem;
                                    value: string;
                                  }> = [{ field: caField, value: String(targetCa) }];
                                  if (needsPaBump && paField) {
                                    updates.push({
                                      field: paField,
                                      value: String(targetCa),
                                    });
                                  }
                                  commitBatchChanges(updates);
                                }}
                                title={
                                  needsPaBump
                                    ? `Nâng CA và PA cùng lên ${targetCa} để tránh CA > PA`
                                    : `Nâng CA lên ${targetCa} khớp với bộ chỉ số`
                                }
                                className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold transition cursor-pointer ${
                                  dark
                                    ? "bg-amber-400/20 text-amber-200 hover:bg-amber-400/32"
                                    : "bg-amber-600/18 text-amber-900 hover:bg-amber-600/28"
                                }`}
                              >
                                {needsPaBump
                                  ? `Khớp CA & PA → ${targetCa}`
                                  : `Khớp CA → ${targetCa}`}
                              </button>
                            );
                          })()}
                      </div>
                    )}
                  </div>
                )}
            </div>

            {isPerson && (
              <EntityHeroAffiliations
                clubName={clubName}
                clubUid={currentClub?.uid}
                clubRefKey={clubRefKey ?? (clubName && clubName === myClubName ? myClubRefKey : undefined)}
                nationalTeam={nationalTeam}
                nationality={nationality}
                dark={dark}
                connected={connected}
                isFemale={entity.isFemale}
                feet={isPlayer ? extractFootAbility(entity.fields, getValue) : undefined}
                onOpenRelatedEntity={onOpenRelatedEntity}
              />
            )}

            {/* Single-Row Grouped Entity Action Bar */}
            {!isPlayer && (
              <div className="flex flex-wrap items-center gap-1">
                {/* CLUB ACTIONS: 3 crisp direct actions on 1 clean row */}
                {isClub && (
                  <>
                    <button
                      type="button"
                      disabled={clubBudgetTargetFields.length === 0}
                      onClick={applyClubMoneyBoost}
                      title={`Cộng +${currencySymbol}100M vào Số dư & Ngân sách chuyển nhượng (tối đa ${currencySymbol}2B)`}
                      className="btn-primary inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer disabled:opacity-40"
                    >
                      <Plus className="w-3.5 h-3.5" /> +{currencySymbol}100M Ngân sách
                    </button>
                    <button
                      type="button"
                      disabled={clubFacilityFields.length === 0}
                      onClick={applyClubFacilitiesMax20}
                      title={`Đặt toàn bộ ${clubFacilityFields.length} hạng mục cơ sở vật chất lên 20/20`}
                      className="btn-tonal inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer disabled:opacity-40"
                    >
                      <Sparkles
                        className={`w-3.5 h-3.5 ${
                          dark ? "text-sky-400" : "text-sky-600"
                        }`}
                      />{" "}
                      Max 20 Cơ sở vật chất
                    </button>
                    <button
                      type="button"
                      disabled={!connected || runningAction !== null}
                      title={!connected ? "Chưa kết nối FM27" : undefined}
                      onClick={() =>
                        void executeEntityAction(
                          "ClubRemoveBoardObjective",
                          "Xóa mục tiêu Ban lãnh đạo"
                        )
                      }
                      className="btn-tonal inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {runningAction === "ClubRemoveBoardObjective" ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                      ) : (
                        <ShieldAlert
                          className={`w-3.5 h-3.5 ${
                            dark ? "text-amber-400" : "text-amber-600"
                          }`}
                        />
                      )}
                      Xóa mục tiêu BLĐ
                    </button>
                  </>
                )}
                {/* STAFF / MANAGER ACTIONS: Unified Split Primary + Transfer + Clone + Compact More */}
                {isStaff && (
                  <>
                    <div ref={boostMenuRef} className="relative shrink-0">
                      <div className="inline-flex items-stretch h-7 rounded-lg overflow-hidden">
                        <button
                          type="button"
                          onClick={() => {
                            closeHeroPopovers();
                            applyStaffWorldClass();
                          }}
                          title="Đặt CA 195 · PA 200 và tối ưu bộ chỉ số huấn luyện"
                          className="btn-primary rounded-none inline-flex items-center gap-1.5 h-full px-2.5 text-[11.5px] whitespace-nowrap cursor-pointer"
                        >
                          <Wand2 className="w-3.5 h-3.5" />
                          <span>HLV Thế giới (195/200)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowMoreActions(false);
                            setShowPresetModal(false);
                            setConfirmDangerAction(null);
                            setShowBoostMenu((o) => !o);
                          }}
                          title="Tùy chọn tăng lực nhân sự (Max 20 chỉ số đang xem)"
                          aria-label="Mở tùy chọn tăng lực nhân sự"
                          aria-haspopup="menu"
                          aria-expanded={showBoostMenu}
                          className="bg-accent relative inline-flex items-center justify-center w-6 h-full cursor-pointer transition hover:opacity-95"
                        >
                          <span
                            className={`absolute inset-0 pointer-events-none transition ${
                              showBoostMenu
                                ? "bg-black/26"
                                : "bg-black/14 hover:bg-black/20"
                            }`}
                          />
                          <ChevronDown
                            className={`w-3 h-3 relative z-10 transition-transform ${
                              showBoostMenu ? "rotate-180" : ""
                            }`}
                          />
                        </button>
                      </div>
                      {showBoostMenu && (
                        <div className="surface-modal absolute left-0 top-8.5 z-40 w-[256px] max-w-[calc(100vw-2rem)] rounded-2xl p-1.5 animate-enter">
                          <div className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                            Tăng lực nhanh
                          </div>
                          <div className="space-y-0.5">
                            <button
                              type="button"
                              disabled={visibleStaffAttrs.length === 0}
                              onClick={() => {
                                setShowBoostMenu(false);
                                applyStaffMax20Visible();
                              }}
                              className="w-full text-left px-2.5 py-2 rounded-[10px] row-interactive ink-primary transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                            >
                              <div className="flex items-center justify-between gap-2 text-[12px] font-semibold">
                                <span className="inline-flex items-center gap-1.5">
                                  <Sparkles
                                    className={`w-3.5 h-3.5 shrink-0 ${
                                      dark ? "text-sky-400" : "text-sky-600"
                                    }`}
                                  />
                                  Max 20 chỉ số đang xem
                                </span>
                                {visibleStaffAttrs.length > 0 && (
                                  <span className="text-[10.5px] font-semibold tabular-nums ink-muted">
                                    {visibleStaffAttrs.length}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                                {visibleStaffAttrs.length > 0
                                  ? "Nâng toàn bộ chỉ số huấn luyện đang mở lên 20"
                                  : "Mở tab Huấn luyện để áp dụng Max 20 nhanh"}
                              </div>
                            </button>
                            {visibleStaffAttrs.length > 0 && (
                              <div className="grid grid-cols-2 gap-1 px-1 py-1">
                                <button
                                  type="button"
                                  onClick={() => applyStaffDeltaVisible(-1)}
                                  title="Giảm -1 toàn bộ chỉ số huấn luyện đang xem"
                                  className="btn-tonal h-7 rounded-lg text-[11.5px] font-bold tabular-nums inline-flex items-center justify-center gap-1 cursor-pointer"
                                >
                                  <Minus className="w-3 h-3" />1 tất cả
                                </button>
                                <button
                                  type="button"
                                  onClick={() => applyStaffDeltaVisible(1)}
                                  title="Tăng +1 toàn bộ chỉ số huấn luyện đang xem"
                                  className="btn-tonal h-7 rounded-lg text-[11.5px] font-bold tabular-nums text-accent inline-flex items-center justify-center gap-1 cursor-pointer"
                                >
                                  <Plus className="w-3 h-3" />1 tất cả
                                </button>
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setShowBoostMenu(false);
                                applyStaffWorldClass();
                              }}
                              className="w-full text-left px-2.5 py-2 rounded-[10px] row-interactive ink-primary transition cursor-pointer"
                            >
                              <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                                <Wand2 className="w-3.5 h-3.5 text-accent shrink-0" />
                                HLV Thế giới (195/200)
                              </div>
                              <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                                Nâng CA 195 · PA 200 & tối ưu năng lực huấn luyện
                              </div>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                    {Boolean(onMovePerson) && Boolean(onGlobalSearch) && (
                      <button
                        type="button"
                        disabled={!connected}
                        title={!connected ? "Chưa kết nối FM27" : undefined}
                        onClick={() => {
                          closeHeroPopovers();
                          openTransferModal();
                        }}
                        className="btn-tonal inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5 text-accent" />
                        {isManager ? "Chuyển CLB / ĐTQG" : "Chuyển CLB"}
                      </button>
                    )}
                    {/* Direct Cloner button for Staff / Manager person entities */}
                    <button
                      type="button"
                      disabled={cloneDisabled}
                      title={cloneTooltip}
                      onClick={() => {
                        if (cloneDisabled) return;
                        closeHeroPopovers();
                        onOpenCloneModal();
                      }}
                      className="btn-tonal inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <Copy className="w-3.5 h-3.5 text-accent" />
                      <span>Sao chép chỉ số...</span>
                    </button>
                    {extendedActionsMenu}
                  </>
                )}
                {/* COMPETITION / NATION / NATIONAL TEAM ACTIONS */}
                {(isCompetition || isNationLike) && (
                  <>
                    {editableRepFields.length > 0 && (
                      <button
                        type="button"
                        onClick={applyMaxReputation}
                        className="btn-primary inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" /> Danh tiếng Max (
                        {(editableRepFields[0]?.max ?? 10000).toLocaleString("en-US")})
                      </button>
                    )}
                    {nationYouthRatingField && (
                      <button
                        type="button"
                        onClick={() =>
                          commitBatchChanges([
                            {
                              field: nationYouthRatingField,
                              value: String(nationYouthRatingField.max ?? 200),
                            },
                          ])
                        }
                        className="btn-tonal inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer"
                      >
                        <Wand2
                          className={`w-3.5 h-3.5 ${
                            dark ? "text-sky-400" : "text-sky-600"
                          }`}
                        />{" "}
                        Youth Rating Max ({nationYouthRatingField.max ?? 200})
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Crisp Compact Floating Live SVG Radar (Always Visible) */}
        {radarAxes.length >= 3 && (
          <div className="shrink-0 self-center flex flex-col items-center pr-1">
            <AttributeRadar axes={radarAxes} size={116} dark={dark} />
          </div>
        )}
      </div>

      {/* Collapsible Compact Person RAM Intel Strip (when toggled on non-Profile tabs) */}
      {isPerson && !isProfileOrAllTab && showPersonIntelDrawer && (
        <div className="mt-3 animate-enter">
          <PersonIntelCard
            refKey={entity.refKey}
            uid={entity.uid}
            dark={dark}
            connected={connected}
            currencySymbol={currencySymbol}
            wagePeriod={wagePeriod}
            onOpenRelatedEntity={onOpenRelatedEntity}
            compact
          />
        </div>
      )}

      {/* Expanded Flat 12-Slice Percentile Pizza Chart (Toggled via Hero Toolbar Icon) */}
      {isPlayer && showPizzaPanel && (
        <div className="mt-3 surface-well rounded-xl p-3.5 animate-enter space-y-2">
          <div className="flex items-center justify-between gap-2 px-0.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ink-secondary">
              <PieChart className="w-3.5 h-3.5 text-accent shrink-0" />
              <span>Biểu đồ Pizza 12 chỉ số phân vị</span>
            </div>
            <button
              type="button"
              onClick={() => setShowPizzaPanel(false)}
              title="Đóng biểu đồ Pizza"
              aria-label="Đóng biểu đồ Pizza"
              className="btn-ghost w-6 h-6 rounded-md flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <AttributePizzaChart
            entity={entity}
            getValue={getValue}
            isGoalkeeper={isGk}
            playerName={entity.name}
            size={274}
            dark={dark}
            showLegend
            showBreakdown
          />
        </div>
      )}

      {/* ===============================================================
          PRESET TRAY (Built-in Pro Templates + Custom User Presets)
         =============================================================== */}
      {showPresetModal && (
        <div className="mt-3 surface-well rounded-xl p-3 space-y-2.5 animate-enter">
          {/* Save New Preset Input Row */}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleSavePresetSubmit();
                }
              }}
              placeholder={`Lưu cấu hình hiện tại làm Preset (${entityKindLabel})...`}
              className="surface-card flex-1 min-w-[200px] h-8 px-3 rounded-lg text-[12px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
            />
            <button
              type="button"
              disabled={!presetName.trim() || savingPreset}
              onClick={() => void handleSavePresetSubmit()}
              className="btn-primary inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[11.5px] cursor-pointer disabled:opacity-45"
            >
              {savingPreset ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <BookmarkPlus className="w-3.5 h-3.5" />
              )}
              Lưu Preset
            </button>
          </div>

          {/* Built-in Pro Templates */}
          {builtInCategoryPresets.length > 0 && (
            <div className="space-y-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider ink-muted">
                Mẫu Pro dựng sẵn · {presetCategory}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {builtInCategoryPresets.map((pr) => (
                  <button
                    key={pr.id}
                    type="button"
                    title={pr.description}
                    onClick={() => {
                      onApplyPreset(pr);
                      setShowPresetModal(false);
                    }}
                    className="surface-card-interactive inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold ink-primary cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3 text-accent shrink-0" />
                    <span>{pr.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* User Saved Presets */}
          <div className="space-y-1">
            <div className="text-[10px] font-semibold uppercase tracking-wider ink-muted">
              Preset của bạn · {presetCategory} ({customCategoryPresets.length})
            </div>
            {customCategoryPresets.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {customCategoryPresets.map((pr) => (
                  <button
                    key={pr.id}
                    type="button"
                    title={pr.description}
                    onClick={() => {
                      onApplyPreset(pr);
                      setShowPresetModal(false);
                    }}
                    className="btn-tonal h-7 px-2.5 rounded-lg text-[11.5px] font-medium cursor-pointer"
                  >
                    Nạp: {pr.name}
                  </button>
                ))}
              </div>
            ) : (
              <div className="text-[11px] ink-muted">
                Chưa có preset tùy chỉnh nào cho nhóm {entityKindLabel}. Nhập tên ở trên rồi bấm
                Enter để lưu.
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
};
