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
  PieChart,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
  ScanSearch,
  ShieldAlert,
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
  showTransferMenu: boolean;
  setShowTransferMenu: React.Dispatch<React.SetStateAction<boolean>>;
  setShowMoreActions: React.Dispatch<React.SetStateAction<boolean>>;
  setConfirmDangerAction: (v: string | null) => void;
  boostMenuRef: React.RefObject<HTMLDivElement | null>;
  transferMenuRef: React.RefObject<HTMLDivElement | null>;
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
  showTransferMenu,
  setShowTransferMenu,
  setShowMoreActions,
  setConfirmDangerAction,
  boostMenuRef,
  transferMenuRef,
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
  shareCardMeta,
}) => {
  const [exportingPng, setExportingPng] = React.useState(false);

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
        clubName: shareCardMeta?.clubName,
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
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-medium ink-secondary min-w-0">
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

              {/* Universal Utility Controls: Intel RAM Toggle, Pizza Toggle, Edit History Split, Preset & Reload */}
              <div className="flex items-center gap-1 shrink-0">
                {isPerson && !isProfileOrAllTab && connected && (
                  <button
                    type="button"
                    onClick={() => {
                      closeHeroPopovers();
                      setShowPersonIntelDrawer((o) => !o);
                    }}
                    title={
                      showPersonIntelDrawer
                        ? "Ẩn thẻ Intel RAM (Hợp đồng, Chỉ số ẩn & Mối quan hệ)"
                        : "Xem nhanh Intel RAM (Hợp đồng, Chỉ số ẩn & Mối quan hệ)"
                    }
                    aria-label="Intel RAM nhân sự"
                    aria-pressed={showPersonIntelDrawer}
                    className={`inline-flex items-center gap-1 h-6 px-2 rounded-md text-[10.5px] font-medium whitespace-nowrap transition cursor-pointer shrink-0 ${
                      showPersonIntelDrawer
                        ? "bg-accent-soft text-accent font-semibold"
                        : "btn-tonal ink-secondary hover:ink-primary"
                    }`}
                  >
                    <Zap className="w-3 h-3 text-accent" />
                    <span>Intel</span>
                  </button>
                )}

                {isPlayer && radarAxes.length >= 3 && (
                  <button
                    type="button"
                    onClick={() => {
                      closeHeroPopovers();
                      setShowPizzaPanel((o) => !o);
                    }}
                    title={
                      showPizzaPanel
                        ? "Ẩn biểu đồ Pizza 12 chỉ số phân vị"
                        : "Hiện biểu đồ Pizza 12 chỉ số phân vị"
                    }
                    aria-label="Biểu đồ Pizza 12 chỉ số"
                    aria-pressed={showPizzaPanel}
                    className={`w-6 h-6 rounded-md flex items-center justify-center transition cursor-pointer shrink-0 ${
                      showPizzaPanel
                        ? "bg-accent-soft text-accent"
                        : "btn-tonal ink-secondary hover:ink-primary"
                    }`}
                  >
                    <PieChart className="w-3.5 h-3.5" />
                  </button>
                )}

                {isPerson && (
                  <button
                    type="button"
                    disabled={exportingPng}
                    onClick={() => void handleExportShareCardPng()}
                    title="Xuất thẻ hồ sơ cầu thủ dạng ảnh PNG độ phân giải cao (2x Retina)"
                    className="btn-tonal inline-flex items-center gap-1 h-6 px-2 rounded-md text-[10.5px] font-medium whitespace-nowrap transition cursor-pointer ink-secondary hover:ink-primary disabled:opacity-50"
                  >
                    {exportingPng ? (
                      <Loader2 className="w-3 h-3 animate-spin text-accent" />
                    ) : (
                      <ImageDown className="w-3 h-3 text-accent" />
                    )}
                    <span>Thẻ PNG</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    closeHeroPopovers();
                    setShowEditHistoryModal(true);
                  }}
                  title="Lịch sử sửa 2 cột: Đã áp dụng (Hoàn tác ↩) vs Chờ ghi (Bỏ ×)"
                  className={`inline-flex items-center gap-1 h-6 px-2 rounded-md text-[10.5px] font-medium whitespace-nowrap transition cursor-pointer ${
                    pendingCount > 0 || activeVaultCount > 0
                      ? "bg-accent-soft text-accent font-semibold"
                      : "btn-tonal ink-secondary hover:ink-primary"
                  }`}
                >
                  <History className="w-3 h-3" />
                  <span>Lịch sử</span>
                  {(pendingCount > 0 || activeVaultCount > 0) && (
                    <span className="tabular-nums font-bold">
                      ({activeVaultCount}/{pendingCount})
                    </span>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    closeHeroPopovers();
                    setShowPresetModal((o) => !o);
                  }}
                  title="Mở kho mẫu Preset dựng sẵn & Preset đã lưu"
                  aria-expanded={showPresetModal}
                  className={`inline-flex items-center gap-1 h-6 px-2 rounded-md text-[10.5px] font-medium whitespace-nowrap transition cursor-pointer ${
                    showPresetModal
                      ? "bg-accent-soft text-accent font-semibold"
                      : "btn-tonal ink-secondary hover:ink-primary"
                  }`}
                >
                  <BookmarkPlus className="w-3 h-3" />
                  <span>Preset</span>
                </button>

                <button
                  type="button"
                  onClick={handleReloadClick}
                  className="btn-tonal w-6 h-6 rounded-md flex items-center justify-center cursor-pointer shrink-0 ink-secondary hover:ink-primary"
                  title="Tải lại dữ liệu từ FM27"
                  aria-label="Tải lại dữ liệu từ FM27"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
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

            {/* Single-Row Grouped Entity Action Bar */}
            <div className="flex flex-wrap items-center gap-1">
              {/* PLAYER ACTIONS: Split Boost + Heal + Transfer Menu + Clone + Template + Similar + More */}
              {isPlayer && (
                <>
                  {/* Split Primary CTA: 1-Click Superstar | Caret -> Max 20 */}
                  <div ref={boostMenuRef} className="relative shrink-0">
                    <div className="inline-flex items-stretch h-7 rounded-lg overflow-hidden">
                      <button
                        type="button"
                        onClick={() => {
                          closeHeroPopovers();
                          applyPlayerSuperstar();
                        }}
                        title="Đặt CA 195 · PA 200 và tối ưu bộ chỉ số cầu thủ"
                        className="btn-primary rounded-none inline-flex items-center gap-1 h-full px-2 text-[11.5px] whitespace-nowrap cursor-pointer"
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>Siêu sao 195/200</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowTransferMenu(false);
                          setShowMoreActions(false);
                          setShowPresetModal(false);
                          setConfirmDangerAction(null);
                          setShowBoostMenu((o) => !o);
                        }}
                        title="Tùy chọn tăng lực nhanh (Max 20 chỉ số đang xem)"
                        aria-label="Mở tùy chọn tăng lực cầu thủ"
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
                      <div className="surface-modal absolute left-0 top-8.5 z-40 w-[264px] max-w-[calc(100vw-2rem)] rounded-2xl p-1.5 animate-enter">
                        <div className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                          Tăng lực nhanh
                        </div>
                        <div className="space-y-0.5">
                          <button
                            type="button"
                            disabled={visibleCorePlayerAttrs.length === 0}
                            onClick={() => {
                              setShowBoostMenu(false);
                              applyPlayerMax20Visible();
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
                              {visibleCorePlayerAttrs.length > 0 && (
                                <span className="text-[10.5px] font-semibold tabular-nums ink-muted">
                                  {visibleCorePlayerAttrs.length}
                                </span>
                              )}
                            </div>
                            <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                              {visibleCorePlayerAttrs.length > 0
                                ? "Nâng toàn bộ chỉ số cốt lõi đang mở lên 20 (giữ an toàn chỉ số ẩn tiêu cực)"
                                : "Mở tab Chỉ số để áp dụng Max 20 nhanh"}
                            </div>
                          </button>

                          {visibleCorePlayerAttrs.length > 0 && (
                            <div className="grid grid-cols-2 gap-1 px-1 py-1">
                              <button
                                type="button"
                                onClick={() => applyPlayerDeltaVisible(-1)}
                                title="Giảm -1 toàn bộ chỉ số cốt lõi đang xem"
                                className="btn-tonal h-7 rounded-lg text-[11.5px] font-bold tabular-nums inline-flex items-center justify-center gap-1 cursor-pointer"
                              >
                                <Minus className="w-3 h-3" />1 tất cả
                              </button>
                              <button
                                type="button"
                                onClick={() => applyPlayerDeltaVisible(1)}
                                title="Tăng +1 toàn bộ chỉ số cốt lõi đang xem"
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
                              applyPlayerSuperstar();
                            }}
                            className="w-full text-left px-2.5 py-2 rounded-[10px] row-interactive ink-primary transition cursor-pointer"
                          >
                            <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                              <Wand2 className="w-3.5 h-3.5 text-accent shrink-0" />
                              Siêu sao 195/200
                            </div>
                            <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                              Nâng CA 195 · PA 200 và chuẩn hóa thể lực đỉnh cao
                            </div>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 1-Click Heal Injury (Unified neutral tonal pill with emerald icon) */}
                  <button
                    type="button"
                    disabled={!connected || runningAction !== null}
                    title={
                      !connected ? "Chưa kết nối FM27" : "Chữa sạch mọi chấn thương hiện tại"
                    }
                    onClick={() => {
                      closeHeroPopovers();
                      void executeEntityAction(
                        "PlayerRemoveAllInjuries",
                        "Chữa chấn thương cầu thủ"
                      );
                    }}
                    className="btn-tonal inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {runningAction === "PlayerRemoveAllInjuries" ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                    ) : (
                      <HeartPulse
                        className={`w-3.5 h-3.5 ${
                          dark ? "text-emerald-400" : "text-emerald-600"
                        }`}
                      />
                    )}
                    <span>Chữa chấn thương</span>
                  </button>

                  {/* Grouped Transfer Menu (Transfer/Loan + Swap Player) */}
                  {Boolean(onGlobalSearch) &&
                    (Boolean(onMovePerson) || Boolean(onSwapPlayers)) &&
                    (onMovePerson && onSwapPlayers ? (
                      <div ref={transferMenuRef} className="relative shrink-0">
                        <button
                          type="button"
                          disabled={!connected}
                          title={
                            !connected
                              ? "Chưa kết nối FM27"
                              : "Chuyển CLB, cho mượn hoặc hoán đổi cầu thủ"
                          }
                          aria-haspopup="menu"
                          aria-expanded={showTransferMenu}
                          onClick={() => {
                            if (!connected) return;
                            setShowBoostMenu(false);
                            setShowMoreActions(false);
                            setShowPresetModal(false);
                            setConfirmDangerAction(null);
                            setShowTransferMenu((o) => !o);
                          }}
                          className={`inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11.5px] font-medium whitespace-nowrap transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            showTransferMenu
                              ? "bg-accent-soft text-accent font-semibold"
                              : "btn-tonal"
                          }`}
                        >
                          <ArrowLeftRight className="w-3.5 h-3.5 text-accent" />
                          <span>Chuyển nhượng</span>
                          <ChevronDown
                            className={`w-3 h-3 opacity-70 transition-transform ${
                              showTransferMenu ? "rotate-180" : ""
                            }`}
                          />
                        </button>

                        {showTransferMenu && connected && (
                          <div className="surface-modal absolute left-0 top-8.5 z-40 w-[256px] max-w-[calc(100vw-2rem)] rounded-2xl p-1.5 animate-enter">
                            <div className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                              Chuyển nhượng & Hoán đổi
                            </div>
                            <div className="space-y-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setShowTransferMenu(false);
                                  openTransferModal();
                                }}
                                className="w-full text-left px-2.5 py-2 rounded-[10px] row-interactive ink-primary transition cursor-pointer"
                              >
                                <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                                  <ArrowLeftRight className="w-3.5 h-3.5 text-accent shrink-0" />
                                  Chuyển CLB / Cho mượn
                                </div>
                                <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                                  Chuyển nhượng ngay, hẹn ngày hoặc cho mượn kèm điều khoản
                                </div>
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setShowTransferMenu(false);
                                  openSwapModal();
                                }}
                                className="w-full text-left px-2.5 py-2 rounded-[10px] row-interactive ink-primary transition cursor-pointer"
                              >
                                <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                                  <Repeat className="w-3.5 h-3.5 text-accent shrink-0" />
                                  Đổi cầu thủ
                                </div>
                                <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                                  Hoán đổi trực tiếp CLB với một cầu thủ khác
                                </div>
                              </button>

                              {myClubRefKey && (
                                <button
                                  type="button"
                                  disabled={readOnlyMode || quickContractBusy !== null}
                                  onClick={async () => {
                                    setShowTransferMenu(false);
                                    setQuickContractBusy("move_my_club");
                                    try {
                                      const ok = await onMovePerson({
                                        personRefKey: entity.refKey,
                                        clubRefKey: myClubRefKey,
                                        mode: "permanent",
                                        fee: 0,
                                      });
                                      if (ok) onReload();
                                    } finally {
                                      setQuickContractBusy(null);
                                    }
                                  }}
                                  className="w-full text-left px-2.5 py-2 rounded-[10px] row-interactive ink-primary transition cursor-pointer disabled:opacity-45"
                                >
                                  <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                                    <UserPlus className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                    Kéo về {myClubName || "CLB của tôi"} (Miễn phí)
                                  </div>
                                  <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                                    Chuyển nhượng tức thì 1-click về đội bóng bạn đang dẫn dắt
                                  </div>
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={readOnlyMode || quickContractBusy !== null}
                                onClick={async () => {
                                  setShowTransferMenu(false);
                                  setQuickContractBusy("release_free");
                                  try {
                                    const res = await bridgeApi.releaseOnFree(entity.refKey);
                                    if (res.ok) {
                                      onToast?.(
                                        "Đã giải phóng hợp đồng tự do",
                                        `${entity.name} đã thành cầu thủ tự do (PersonTerminateContract)`,
                                        "success"
                                      );
                                      onReload();
                                    } else {
                                      onToast?.(
                                        "Không thể giải phóng hợp đồng",
                                        res.error ||
                                          "FM27 từ chối thao tác này cho cầu thủ hiện tại.",
                                        "error"
                                      );
                                    }
                                  } catch (err) {
                                    onToast?.(
                                      "Lỗi giải phóng hợp đồng",
                                      err instanceof Error ? err.message : String(err),
                                      "error"
                                    );
                                  } finally {
                                    setQuickContractBusy(null);
                                  }
                                }}
                                className="w-full text-left px-2.5 py-2 rounded-[10px] row-interactive text-rose-400 transition cursor-pointer disabled:opacity-45"
                              >
                                <div className="flex items-center gap-1.5 text-[12px] font-semibold">
                                  <UserMinus className="w-3.5 h-3.5 shrink-0" />
                                  Giải phóng tự do (Release on a Free)
                                </div>
                                <div className="text-[10.5px] ink-muted mt-0.5 leading-snug">
                                  Chấm dứt hợp đồng ngay lập tức qua Native Action FM27
                                </div>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : onMovePerson ? (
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
                        <span>Chuyển CLB</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={!connected}
                        title={
                          !connected
                            ? "Chưa kết nối FM27"
                            : "Hoán đổi cầu thủ này với cầu thủ khác"
                        }
                        onClick={() => {
                          if (!connected) return;
                          closeHeroPopovers();
                          openSwapModal();
                        }}
                        className="btn-tonal inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <Repeat className="w-3.5 h-3.5 text-accent" />
                        <span>Đổi cầu thủ</span>
                      </button>
                    ))}

                  {/* Direct Player Cloner (RAM) */}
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

                  {/* 1-Click Save as Player Template */}
                  {onOpenTemplateFromEntity && (
                    <button
                      type="button"
                      onClick={() => {
                        closeHeroPopovers();
                        onOpenTemplateFromEntity(entity);
                      }}
                      title="Mở Trình tạo Mẫu (Template) khởi tạo từ chỉ số của cầu thủ này"
                      className="btn-tonal inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer"
                    >
                      <FileCode2 className="w-3.5 h-3.5 text-accent" />
                      <span>Mẫu (Template)</span>
                    </button>
                  )}

                  {/* 1-Click Find Similar / Wonderkid Heir */}
                  {Boolean(onFindSimilarPlayers) && (
                    <button
                      type="button"
                      disabled={!connected}
                      title={
                        !connected
                          ? "Chưa kết nối FM27"
                          : "Tìm truyền nhân / bản sao có chỉ số tương đồng nhất"
                      }
                      onClick={() => {
                        if (!connected) return;
                        closeHeroPopovers();
                        onOpenSimilarModal();
                      }}
                      className="btn-tonal inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      <ScanSearch className="w-3.5 h-3.5 text-accent" />
                      <span>Truyền nhân</span>
                    </button>
                  )}

                  {/* Compact Icon-Only Extended FM27 Actions Trigger */}
                  {extendedActionsMenu}
                </>
              )}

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
                          setShowTransferMenu(false);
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
