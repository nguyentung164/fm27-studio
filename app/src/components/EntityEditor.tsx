import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  BookmarkPlus,
  Briefcase,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Eye,
  EyeOff,
  FileCode2,
  Flag,
  Globe2,
  GraduationCap,
  HeartPulse,
  History,
  ListFilter,
  Loader2,
  Lock,
  MessageSquare,
  Minus,
  MoreHorizontal,
  Palette,
  PieChart,
  Plus,
  RefreshCw,
  Repeat,
  RotateCcw,
  Save,
  ScanSearch,
  Search,
  ShieldAlert,
  Snowflake,
  Sparkles,
  Sprout,
  Table2,
  Tag,
  Trash2,
  TrendingUp,
  UserMinus,
  UserPlus,
  Users,
  Wand2,
  X,
  Zap,
} from "lucide-react";
import { GameAvatar } from "./GameAvatar";
import { bridgeApi } from "../api";
import type {
  DbSearchResult,
  DevSnapshot,
  EditorTableDetail,
  EntityKind,
  EntityResponse,
  FieldItem,
  FieldMetaResponse,
  FieldOption,
  FreezeRule,
  GlobalSearchResult,
  MovePersonRequest,
  PersonSeasonStats,
  PresetItem,
  SimilarPlayerMatch,
  SimilarPlayersResponse,
  SwapPlayersRequest,
  TableRowMutationRequest,
  VaultRecord,
  YouthIntakeInfo,
} from "../types";
import {
  calcAgeFromIsoDate,
  classifyEditorTab,
  computeRadarAxes,
  detectAttributeColumn,
  estimateAttributeLoad,
  formatFieldDisplay,
  formatIsoDateDisplay,
  formatPotentialBadge,
  getDbTableTypeLabel,
  getDynamicPaCeiling,
  isClubFacility20,
  isCorePlayerAttr20,
  isGoalkeeperEntity,
  isRecommendedCaField,
  isValidIsoDate,
  isWritableGameDate,
  NEGATIVE_HIDDEN_ATTR_RX,
  normalizeComparableValue,
  normalizeHexColor,
  resolveNationName,
  shiftIsoDateYears,
  SKIP_SUPERSTAR_ATTR_RX,
} from "../utils/fieldMeta";
import { BUILT_IN_PRESETS } from "../utils/presets";
import {
  buildAttrDeltaChanges,
  classifyFieldForRole,
  computeRoleHighlightFit,
  countIrrelevantRoleFields,
  detectPlayerNaturalPositions,
  EDITOR_POSITIONS,
  filterColumnFieldsByRole,
  findRoleProfileForHeroLabel,
  getRoleProfileById,
  pickBestRoleForPosition,
  rankRolesForPosition,
  type AttrHighlightTier,
  type EditorPositionCode,
} from "../utils/roleAttributes";
import {
  dbTableTypeToKind,
  getWomenBadgeClass,
  getWomenBadgeLabel,
  inferIsWomenEntity,
} from "../utils/gender";
import {
  cleanPathLabel,
  formatMoney,
  matchesQuery,
  normalizeBoolString,
  normalizeSearch,
} from "../utils/text";
import { AttributeRadar } from "./AttributeRadar";
import { AttributePizzaChart } from "./charts/AttributePizzaChart";
import { DevelopmentTrackerPanel } from "./DevelopmentTrackerPanel";
import { DynamicTablesPanel } from "./DynamicTablesPanel";
import { MoneyInput } from "./MoneyInput";
import { canAllowIncreaseOnlyRule } from "./FreezeView";
import { PitchVisualizer } from "./PitchVisualizer";
import { SeasonStatsPanel } from "./SeasonStatsPanel";
import { SimilarPlayersModal } from "./SimilarPlayersModal";
import {
  ClubTeamsInspectorPanel,
  type ClubInspectorTeam,
  type ClubTeamQuickAction,
} from "./ClubTeamsInspectorPanel";
import {
  EditHistorySplitPanel,
  draftsToPendingEntries,
  vaultRecordsToAppliedEntries,
} from "./EditHistorySplitPanel";
import {
  NationDualFootballPanel,
  type NationDualData,
} from "./NationDualFootballPanel";
import {
  buildNationDualDataFromRam,
  buildRamItemsFromNationDualChanges,
  NATION_DEVELOPMENT_OPTIONS,
  NATION_GAIN_TYPE_OPTIONS,
  NATION_IMPORTANCE_OPTIONS,
  NATION_RAM_READ_FIELDS,
} from "../utils/ramEntityMappers";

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
  onOpenVault: () => void;
  dark: boolean;
  connected?: boolean;
  gameDate?: string;
  currencySymbol?: string;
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
  onMutateTableRow?: (req: TableRowMutationRequest) => Promise<boolean>;
  onSearchDbRecords?: (
    tableType: number,
    query: string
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
    tone?: "success" | "error" | "info"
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
}

interface EditorTabDef {
  id: string;
  key: string;
  label: string;
  title?: string;
}

type ExtendedActionGroupKey =
  | "Tăng lực & Trạng thái"
  | "Chuyển nhượng & HĐ"
  | "Tập luyện & Đào tạo"
  | "Tuyển trạch & ĐTQG"
  | "Người đại diện (Agent)"
  | "Tương tác (Khen / Cảnh cáo)"
  | "Tiện ích Save"
  | "Nguy hiểm & Kỷ luật";

interface ExtendedActionGroupMeta {
  key: ExtendedActionGroupKey;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  toneDark: string;
  toneLight: string;
  badgeDark: string;
  badgeLight: string;
  isDanger?: boolean;
}

const EXTENDED_ACTION_GROUPS: readonly ExtendedActionGroupMeta[] = [
  {
    key: "Tăng lực & Trạng thái",
    shortLabel: "Trạng thái",
    icon: Zap,
    toneDark: "text-emerald-400",
    toneLight: "text-emerald-600",
    badgeDark: "bg-emerald-500/14 text-emerald-300",
    badgeLight: "bg-emerald-500/12 text-emerald-700",
  },
  {
    key: "Chuyển nhượng & HĐ",
    shortLabel: "Chuyển nhượng",
    icon: ArrowLeftRight,
    toneDark: "text-sky-400",
    toneLight: "text-sky-600",
    badgeDark: "bg-sky-500/14 text-sky-300",
    badgeLight: "bg-sky-500/12 text-sky-700",
  },
  {
    key: "Tập luyện & Đào tạo",
    shortLabel: "Tập luyện",
    icon: GraduationCap,
    toneDark: "text-violet-400",
    toneLight: "text-violet-600",
    badgeDark: "bg-violet-500/14 text-violet-300",
    badgeLight: "bg-violet-500/12 text-violet-700",
  },
  {
    key: "Tuyển trạch & ĐTQG",
    shortLabel: "Scout & ĐTQG",
    icon: Globe2,
    toneDark: "text-cyan-400",
    toneLight: "text-cyan-700",
    badgeDark: "bg-cyan-500/14 text-cyan-300",
    badgeLight: "bg-cyan-500/12 text-cyan-700",
  },
  {
    key: "Người đại diện (Agent)",
    shortLabel: "Agent",
    icon: Briefcase,
    toneDark: "text-amber-400",
    toneLight: "text-amber-600",
    badgeDark: "bg-amber-500/14 text-amber-300",
    badgeLight: "bg-amber-500/12 text-amber-700",
  },
  {
    key: "Tương tác (Khen / Cảnh cáo)",
    shortLabel: "Tương tác",
    icon: MessageSquare,
    toneDark: "text-indigo-400",
    toneLight: "text-indigo-600",
    badgeDark: "bg-indigo-500/14 text-indigo-300",
    badgeLight: "bg-indigo-500/12 text-indigo-700",
  },
  {
    key: "Tiện ích Save",
    shortLabel: "Tiện ích",
    icon: Tag,
    toneDark: "text-slate-300",
    toneLight: "text-slate-600",
    badgeDark: "bg-white/8 text-slate-300",
    badgeLight: "bg-black/6 text-slate-700",
  },
  {
    key: "Nguy hiểm & Kỷ luật",
    shortLabel: "Nguy hiểm",
    icon: AlertTriangle,
    toneDark: "text-rose-400",
    toneLight: "text-rose-600",
    badgeDark: "bg-rose-500/16 text-rose-300",
    badgeLight: "bg-rose-500/14 text-rose-700",
    isDanger: true,
  },
];

interface ExtendedActionDef {
  action: string;
  label: string;
  hint: string;
  group: ExtendedActionGroupKey;
  danger?: boolean;
  canonical?: boolean;
  targetOverride?: "ref" | "manager";
  isNicknameModal?: boolean;
  isInstantScout?: boolean;
}

const PLAYER_EXTENDED_ACTIONS: ExtendedActionDef[] = [
  {
    action: "PersonFreezeAttributes",
    label: "Đóng băng chỉ số Native FM27",
    hint: "Đóng băng chỉ số trực tiếp bằng cơ chế C++ trong file save",
    group: "Tăng lực & Trạng thái",
  },
  {
    action: "PlayerMakeCaptain",
    label: "Bổ nhiệm Đội trưởng",
    hint: "Trao băng Đội trưởng CLB cho cầu thủ này",
    group: "Tăng lực & Trạng thái",
  },
  {
    action: "PlayerMakeViceCaptain",
    label: "Bổ nhiệm Đội phó",
    hint: "Trao băng Đội phó CLB cho cầu thủ này",
    group: "Tăng lực & Trạng thái",
  },
  {
    action: "PersonMoveToMyTeam",
    label: "Chuyển ngay về CLB của tôi",
    hint: "Chuyển nhượng tức thì sang đội bóng bạn đang dẫn dắt",
    group: "Chuyển nhượng & HĐ",
  },
  {
    action: "PersonMoveToMyTeamOnLoan",
    label: "Mượn ngay về CLB của tôi",
    hint: "Đưa cầu thủ về CLB dưới dạng cho mượn",
    group: "Chuyển nhượng & HĐ",
  },
  {
    action: "PersonMoveToMyNationalTeam",
    label: "Gọi vào ĐTQG của tôi",
    hint: "Triệu tập cầu thủ vào đội tuyển quốc gia bạn đang dẫn dắt",
    group: "Tuyển trạch & ĐTQG",
  },
  {
    action: "PersonAddPlayersToShortlist",
    label: "Thêm vào Shortlist",
    hint: "Đưa cầu thủ vào danh sách theo dõi (Shortlist)",
    group: "Tuyển trạch & ĐTQG",
  },
  {
    action: "PlayerRemoveAllBans",
    label: "Gỡ án treo giò",
    hint: "Xóa toàn bộ án phạt thẻ & cấm thi đấu",
    group: "Tăng lực & Trạng thái",
  },
  {
    action: "PlayerRemoveAllUnhappiness",
    label: "Xóa bất mãn",
    hint: "Làm dịu mọi lo lắng, bất mãn & yêu cầu chuyển nhượng",
    group: "Tăng lực & Trạng thái",
  },
  {
    action: "PlayerMaximiseTacticalUnderstanding",
    label: "Max thông thạo chiến thuật",
    hint: "Đạt độ thuần thục chiến thuật tối đa ngay lập tức",
    group: "Tăng lực & Trạng thái",
  },
  {
    action: "PlayerReduceWageDemands",
    label: "Giảm đòi hỏi lương",
    hint: "Hạ kỳ vọng tiền lương khi gia hạn hợp đồng",
    group: "Tăng lực & Trạng thái",
  },
  {
    action: "PlayerCancelFutureTransfer",
    label: "Hủy chuyển nhượng tương lai",
    hint: "Hủy thỏa thuận chuyển nhượng tương lai đã ký trước đó",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "PersonRecallPlayerFromLoan",
    label: "Gọi về từ cho mượn",
    hint: "Kích hoạt gọi cầu thủ trở lại CLB chủ quản từ hợp đồng cho mượn",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "PersonAskNotToRetire",
    label: "Khuyên không giải nghệ",
    hint: "Thuyết phục cầu thủ tiếp tục thi đấu, hoãn kế hoạch giải nghệ",
    group: "Tăng lực & Trạng thái",
    canonical: true,
  },
  {
    action: "PersonAskReconsiderInternationalRetirement",
    label: "Khuyên trở lại ĐTQG",
    hint: "Thuyết phục cầu thủ cân nhắc quay lại khoác áo đội tuyển QG",
    group: "Tăng lực & Trạng thái",
    canonical: true,
  },
  {
    action: "PersonHasWorkPermit",
    label: "Cấp giấy phép lao động",
    hint: "Cấp ngay giấy phép lao động (Work Permit) hợp lệ để thi đấu",
    group: "Tăng lực & Trạng thái",
  },
  {
    action: "PersonApplyForWorkPermit",
    label: "Xin giấy phép lao động",
    hint: "Nộp đơn xin cấp giấy phép lao động chính thức trong FM27",
    group: "Tăng lực & Trạng thái",
    canonical: true,
  },
  {
    action: "PersonCoachingCourse",
    label: "Gửi học bằng HLV",
    hint: "Cử cầu thủ tham gia khóa đào tạo lấy chứng chỉ huấn luyện",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "PersonLeadershipCourse",
    label: "Gửi học kỹ năng Lãnh đạo",
    hint: "Cử cầu thủ tham gia khóa đào tạo kỹ năng lãnh đạo",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "PersonSendOnIntensiveLanguageCourse",
    label: "Gửi học ngôn ngữ",
    hint: "Cử cầu thủ học khóa ngôn ngữ cấp tốc để hòa nhập nhanh hơn",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "PersonTrainingFocus",
    label: "Đổi Focus tập luyện cá nhân",
    hint: "Mở thiết lập bài tập bổ sung (Additional Focus) trong FM27",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "PersonTrainingOOPRole",
    label: "Đổi Focus Không bóng (OOP)",
    hint: "Thiết lập vai trò tập luyện khi không có bóng (Out of Possession)",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "PersonTrainingNewPosition",
    label: "Ép học vị trí mới",
    hint: "Kích hoạt đào tạo vị trí thi đấu mới cho cầu thủ",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "PersonTrainingNewPreferredMove",
    label: "Ép học Trait / PPM mới",
    hint: "Kích hoạt huấn luyện kỹ năng đặc biệt (Player Trait / Preferred Move)",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "PlayerFootednessTraitTraining",
    label: "Tập luyện chân không thuận",
    hint: "Rèn luyện cải thiện chân không thuận cho cầu thủ",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "PlayerAskStaffToSuggestPlayerTraitTraining",
    label: "Hỏi BHL gợi ý Trait / PPM",
    hint: "Yêu cầu ban huấn luyện đề xuất kỹ năng đặc biệt phù hợp",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "PersonTrainingIntensityRest",
    label: "Giảm cường độ tập / Nghỉ ngơi",
    hint: "Điều chỉnh cường độ tập cá nhân để tránh quá tải",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "PersonRestTrainingSchedule",
    label: "Cho nghỉ tập 1 tuần",
    hint: "Tạm cho cầu thủ nghỉ tập phục hồi thể lực nhanh",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "PersonCancelRestTrainingSchedule",
    label: "Hủy nghỉ tập",
    hint: "Đưa cầu thủ quay lại lịch tập luyện bình thường",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "EventFmxDebugScoutPlayer",
    label: "Instant Scout 100% (Debug)",
    hint: "Mở khóa toàn bộ báo cáo tuyển trạch (Scout Report) ngay lập tức cho cầu thủ này",
    group: "Tuyển trạch & ĐTQG",
    isInstantScout: true,
  },
  {
    action: "PersonImmediateTransfer",
    label: "Chuyển nhượng ngay (Immediate Transfer)",
    hint: "Kích hoạt lệnh chuyển nhượng ngay lập tức trong FM27",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "PersonTriggerAutoExtendContractClause",
    label: "Kích hoạt tự gia hạn HĐ (+1 năm)",
    hint: "Kích hoạt điều khoản tự động gia hạn hợp đồng nếu có",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "PersonSetPlayersPlayingTime",
    label: "Đặt thời lượng ra sân (Playing Time)",
    hint: "Thay đổi cam kết thời lượng thi đấu của cầu thủ",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "PersonSetPlayersTransferStatus",
    label: "Chỉnh trạng thái Chuyển nhượng",
    hint: "Mở thiết lập Transfer/Loan Status cho cầu thủ",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "PersonRemovePlayersFromTransferList",
    label: "Gỡ khỏi danh sách rao bán",
    hint: "Xóa cầu thủ khỏi Transfer List",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "PersonRemovePlayersFromLoanList",
    label: "Gỡ khỏi danh sách cho mượn",
    hint: "Xóa cầu thủ khỏi Loan List",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "SetForReleasePlayer",
    label: "Đưa vào diện Thanh lý hết HĐ",
    hint: "Đánh dấu Set For Release — cầu thủ sẽ rời CLB miễn phí khi hết hợp đồng",
    group: "Nguy hiểm & Kỷ luật",
    danger: true,
    canonical: true,
  },
  {
    action: "SetForDofContractRenewalPlayer",
    label: "Giao DoF gia hạn hợp đồng",
    hint: "Giao Giám đốc thể thao tự động đàm phán gia hạn hợp đồng",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "PersonChangePlayersClubSquad",
    label: "Chuyển đội trong CLB (Đội 1 / U21 / U18)",
    hint: "Điều chuyển cầu thủ giữa các đội trong cùng CLB",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "PersonMovePlayersToAffiliates",
    label: "Đẩy sang CLB liên kết (Affiliate)",
    hint: "Gửi cầu thủ sang CLB sân sau / liên kết",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "PersonMoveToChildTeamAffiliate",
    label: "Đẩy sang đội con liên kết",
    hint: "Chuyển cầu thủ sang đội B / đội con liên kết",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "PersonMakePlayersAvailableForReserves",
    label: "Cho phép đá cho đội Dự bị",
    hint: "Cho cầu thủ thi đấu trận của đội Dự bị / U21 để giữ cảm giác bóng",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "PersonOfferTrialToPlayer",
    label: "Mời thử việc (Trial)",
    hint: "Gửi lời mời thử việc cho cầu thủ tự do",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "PersonLoanForOneMatch",
    label: "Mượn khẩn cấp 1 trận",
    hint: "Kích hoạt mượn cầu thủ trong 1 trận đấu",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "MakeBuyBackOffer",
    label: "Kích hoạt điều khoản Mua lại (Buy-Back)",
    hint: "Gửi đề nghị kích hoạt điều khoản mua lại cầu thủ",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "PersonAllowAbsenceOfLeave",
    label: "Cho nghỉ phép đặc biệt",
    hint: "Cho cầu thủ nghỉ phép (Leave of Absence) để hồi phục tinh thần",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "PersonRecallPlayerFromHoliday",
    label: "Gọi về từ kỳ nghỉ",
    hint: "Triệu tập cầu thủ quay lại tập trung sớm từ kỳ nghỉ",
    group: "Chuyển nhượng & HĐ",
    canonical: true,
  },
  {
    action: "PersonDisciplinePlayer",
    label: "Kỷ luật / Phạt lương cầu thủ",
    hint: "Cảnh cáo hoặc phạt lương — dễ gây bất mãn và tụt Morale trong phòng thay đồ",
    group: "Nguy hiểm & Kỷ luật",
    danger: true,
    canonical: true,
  },
  {
    action: "PersuadePlayerAgentToDisregardFailedContractNegotiations",
    label: "Thuyết phục Agent bỏ qua đàm phán hỏng",
    hint: "Mở lại bàn đàm phán hợp đồng sau khi người đại diện từ chối",
    group: "Người đại diện (Agent)",
    canonical: true,
  },
  {
    action: "PersonAskAgentAboutClientContractRenewal",
    label: "Hỏi Agent về gia hạn HĐ",
    hint: "Thăm dò yêu cầu gia hạn hợp đồng từ người đại diện",
    group: "Người đại diện (Agent)",
    canonical: true,
  },
  {
    action: "PersonAskAgentToOfferClientToClubs",
    label: "Nhờ Agent chào bán sang CLB khác",
    hint: "Yêu cầu người đại diện tìm CLB mua cầu thủ này",
    group: "Người đại diện (Agent)",
    canonical: true,
  },
  {
    action: "PersonAskIntermediariesToOfferPlayerToClubs",
    label: "Thuê Môi giới chào bán cầu thủ",
    hint: "Dùng bên trung gian (Intermediary) để bán nhanh cầu thủ",
    group: "Người đại diện (Agent)",
    canonical: true,
  },
  {
    action: "AskPlayerAgentAboutGenerateMarketInterest",
    label: "Nhờ Agent tạo sóng thị trường",
    hint: "Yêu cầu người đại diện kích thích các CLB quan tâm cầu thủ",
    group: "Người đại diện (Agent)",
    canonical: true,
  },
  {
    action: "PraisePlayerPerformance",
    label: "Khen Phong độ thi đấu",
    hint: "Khen ngợi màn trình diễn gần đây để tăng Morale & mối quan hệ",
    group: "Tương tác (Khen / Cảnh cáo)",
    canonical: true,
  },
  {
    action: "PraisePlayerTrainingDevelopment",
    label: "Khen Tập luyện & Tiến bộ",
    hint: "Khen ngợi tinh thần tập luyện để thúc đẩy phát triển chỉ số",
    group: "Tương tác (Khen / Cảnh cáo)",
    canonical: true,
  },
  {
    action: "PraisePlayerConduct",
    label: "Khen Thái độ & Hành xử",
    hint: "Khen ngợi sự chuyên nghiệp trong phòng thay đồ",
    group: "Tương tác (Khen / Cảnh cáo)",
    canonical: true,
  },
  {
    action: "PraisePlayerLoanSpell",
    label: "Khen Phong độ cho mượn",
    hint: "Khen ngợi màn thể hiện khi đang thi đấu theo dạng cho mượn",
    group: "Tương tác (Khen / Cảnh cáo)",
    canonical: true,
  },
  {
    action: "PraisePlayerInternational",
    label: "Khen Phong độ ĐTQG",
    hint: "Chúc mừng màn trình diễn tốt trên tuyển quốc gia",
    group: "Tương tác (Khen / Cảnh cáo)",
    canonical: true,
  },
  {
    action: "WarnPlayerPerformance",
    label: "Cảnh cáo Phong độ kém",
    hint: "Nhắc nhở cầu thủ về phong độ thi đấu dưới sức",
    group: "Tương tác (Khen / Cảnh cáo)",
    canonical: true,
  },
  {
    action: "WarnPlayerTrainingDevelopment",
    label: "Cảnh cáo Tập luyện lười",
    hint: "Nhắc nhở thái độ tập luyện thiếu nỗ lực",
    group: "Tương tác (Khen / Cảnh cáo)",
    canonical: true,
  },
  {
    action: "WarnPlayerConduct",
    label: "Cảnh cáo Kỷ luật / Hành xử",
    hint: "Cảnh cáo hành vi thiếu chuyên nghiệp của cầu thủ",
    group: "Tương tác (Khen / Cảnh cáo)",
    canonical: true,
  },
  {
    action: "WarnPlayerRemoveCaptaincy",
    label: "Cảnh cáo Tước băng đội trưởng",
    hint: "Cảnh báo tước băng thủ quân — nguy cơ cao gây chia rẽ phòng thay đồ",
    group: "Nguy hiểm & Kỷ luật",
    danger: true,
    canonical: true,
  },
  {
    action: "RestPlayerConversation",
    label: "Nói chuyện cho nghỉ ngơi",
    hint: "Trao đổi về việc cho cầu thủ nghỉ xoay tua để hồi phục",
    group: "Tương tác (Khen / Cảnh cáo)",
    canonical: true,
  },
  {
    action: "TalkToPlayerAboutInjury",
    label: "Hỏi thăm chấn thương",
    hint: "Động viên cầu thủ đang trong quá trình hồi phục chấn thương",
    group: "Tương tác (Khen / Cảnh cáo)",
    canonical: true,
  },
  {
    action: "TalkToUnhappyTeammate",
    label: "Nhờ đồng đội khuyên giải bất mãn",
    hint: "Nhờ thủ lĩnh / đồng đội đứng ra xoa dịu bất mãn",
    group: "Tương tác (Khen / Cảnh cáo)",
    canonical: true,
  },
  {
    action: "PersonAddPlayersToClubSquadPlanner",
    label: "Thêm vào Squad Planner CLB",
    hint: "Đưa cầu thủ vào bảng quy hoạch đội hình CLB",
    group: "Tuyển trạch & ĐTQG",
    canonical: true,
  },
  {
    action: "PersonAddPlayersToNationSquadPlanner",
    label: "Thêm vào Squad Planner ĐTQG",
    hint: "Đưa cầu thủ vào quy hoạch đội tuyển quốc gia",
    group: "Tuyển trạch & ĐTQG",
    canonical: true,
  },
  {
    action: "PlayerQuickScoutClub",
    label: "Scout nhanh cho CLB",
    hint: "Giao trinh sát lập báo cáo nhanh cầu thủ này",
    group: "Tuyển trạch & ĐTQG",
    canonical: true,
  },
  {
    action: "PlayerQuickScoutNation",
    label: "Scout nhanh cho ĐTQG",
    hint: "Theo dõi nhanh cầu thủ cho đội tuyển quốc gia",
    group: "Tuyển trạch & ĐTQG",
    canonical: true,
  },
  {
    action: "PersonCallUpToNationalSquad",
    label: "Triệu tập ĐTQG",
    hint: "Gọi cầu thủ vào danh sách triệu tập đội tuyển quốc gia",
    group: "Tuyển trạch & ĐTQG",
    canonical: true,
  },
  {
    action: "PersonAddPlayersToNationShortlist",
    label: "Thêm vào Shortlist ĐTQG",
    hint: "Đưa cầu thủ vào danh sách theo dõi của ĐTQG",
    group: "Tuyển trạch & ĐTQG",
    canonical: true,
  },
  {
    action: "PersonRemovePlayersToNationShortlist",
    label: "Gỡ khỏi Shortlist ĐTQG",
    hint: "Xóa cầu thủ khỏi danh sách theo dõi của ĐTQG",
    group: "Tuyển trạch & ĐTQG",
    canonical: true,
  },
  {
    action: "CommitToNation",
    label: "Thuyết phục chọn ĐTQG",
    hint: "Thuyết phục cầu thủ song tịch cam kết khoác áo ĐTQG",
    group: "Tuyển trạch & ĐTQG",
    canonical: true,
  },
  {
    action: "PlayerSetInternationalInstructions",
    label: "Đặt chỉ dẫn ĐTQG (Giới hạn phút đá)",
    hint: "Đặt yêu cầu thi đấu 45 phút / hạn chế ra sân khi về tuyển",
    group: "Tuyển trạch & ĐTQG",
    canonical: true,
  },
  {
    action: "PersonKeepRetiredPersonData",
    label: "Giữ hồ sơ sau giải nghệ",
    hint: "Lưu vĩnh viễn lịch sử & chỉ số huyền thoại sau khi giải nghệ",
    group: "Tiện ích Save",
    canonical: true,
  },
  {
    action: "EventFmxChangeNickname",
    label: "Đổi biệt danh",
    hint: "Đặt hoặc thay đổi biệt danh hiển thị trong FM27",
    group: "Tiện ích Save",
    isNicknameModal: true,
  },
  {
    action: "PersonMutualTerminationContract",
    label: "Chấm dứt HĐ đôi bên",
    hint: "Đề nghị thanh lý hợp đồng theo thỏa thuận giữa hai bên",
    group: "Nguy hiểm & Kỷ luật",
    danger: true,
    canonical: true,
  },
  {
    action: "PersonReleaseClubFreeTransfer",
    label: "Giải phóng tự do khỏi CLB",
    hint: "Chấm dứt hợp đồng CLB hiện tại thành cầu thủ tự do ngay lập tức",
    group: "Nguy hiểm & Kỷ luật",
    danger: true,
  },
  {
    action: "PersonTerminateNationContract",
    label: "Kết thúc HĐ ĐTQG",
    hint: "Kết thúc hợp đồng / đợt triệu tập với đội tuyển quốc gia",
    group: "Nguy hiểm & Kỷ luật",
    danger: true,
  },
];

const STAFF_EXTENDED_ACTIONS: ExtendedActionDef[] = [
  {
    action: "PersonFreezeAttributes",
    label: "Đóng băng chỉ số Native FM27",
    hint: "Đóng băng chỉ số trực tiếp bằng cơ chế C++ trong file save",
    group: "Tăng lực & Trạng thái",
  },
  {
    action: "PersonMoveToMyTeam",
    label: "Chuyển ngay về CLB của tôi",
    hint: "Đưa nhân viên này sang CLB bạn đang dẫn dắt",
    group: "Chuyển nhượng & HĐ",
  },
  {
    action: "PersonMoveToMyNationalTeam",
    label: "Gọi vào ĐTQG của tôi",
    hint: "Bổ nhiệm vào ban huấn luyện ĐTQG của bạn",
    group: "Tuyển trạch & ĐTQG",
  },
  {
    action: "PersonAddNonPlayersToShortlist",
    label: "Thêm vào Shortlist",
    hint: "Đưa nhân viên vào danh sách theo dõi (Shortlist)",
    group: "Tuyển trạch & ĐTQG",
  },
  {
    action: "PersonCoachingCourse",
    label: "Gửi học bằng HLV",
    hint: "Cử nhân viên tham gia khóa đào tạo lấy chứng chỉ HLV cao hơn",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "PersonLeadershipCourse",
    label: "Gửi học kỹ năng Lãnh đạo",
    hint: "Cử nhân viên tham gia khóa học phát triển kỹ năng lãnh đạo",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "PersonSendOnIntensiveLanguageCourse",
    label: "Gửi học ngôn ngữ",
    hint: "Cử nhân viên học khóa ngôn ngữ cấp tốc",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "PersonAskNotToRetire",
    label: "Khuyên không giải nghệ",
    hint: "Thuyết phục nhân viên tiếp tục làm việc, hoãn giải nghệ",
    group: "Tăng lực & Trạng thái",
    canonical: true,
  },
  {
    action: "PersonOfferStaffNationalJob",
    label: "Mời làm BHL ĐTQG",
    hint: "Gửi lời mời gia nhập ban huấn luyện đội tuyển quốc gia",
    group: "Tuyển trạch & ĐTQG",
    canonical: true,
  },
  {
    action: "PersonKeepRetiredPersonData",
    label: "Giữ hồ sơ sau giải nghệ",
    hint: "Lưu vĩnh viễn hồ sơ HLV / nhân viên sau khi nghỉ hưu",
    group: "Tiện ích Save",
    canonical: true,
  },
  {
    action: "EventFmxChangeNickname",
    label: "Đổi biệt danh",
    hint: "Đặt hoặc thay đổi biệt danh hiển thị trong FM27",
    group: "Tiện ích Save",
    isNicknameModal: true,
  },
  {
    action: "PersonMutualTerminationContract",
    label: "Chấm dứt HĐ đôi bên",
    hint: "Đề nghị chấm dứt hợp đồng theo thỏa thuận đôi bên",
    group: "Nguy hiểm & Kỷ luật",
    danger: true,
    canonical: true,
  },
  {
    action: "PersonReleaseClubFreeTransfer",
    label: "Giải phóng tự do khỏi CLB",
    hint: "Chấm dứt hợp đồng CLB hiện tại thành nhân viên tự do",
    group: "Nguy hiểm & Kỷ luật",
    danger: true,
  },
  {
    action: "PersonTerminateNationContract",
    label: "Kết thúc HĐ ĐTQG",
    hint: "Kết thúc hợp đồng với đội tuyển quốc gia",
    group: "Nguy hiểm & Kỷ luật",
    danger: true,
  },
];

const MANAGER_EXTENDED_ACTIONS: ExtendedActionDef[] = [
  {
    action: "PersonFreezeAttributes",
    label: "Đóng băng chỉ số Native FM27",
    hint: "Đóng băng chỉ số HLV của bạn trực tiếp trong file save",
    group: "Tăng lực & Trạng thái",
  },
  {
    action: "PersonCoachingCourse",
    label: "Gửi học bằng HLV",
    hint: "Đăng ký khóa học nâng hạng bằng cấp HLV",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "PersonLeadershipCourse",
    label: "Gửi học kỹ năng Lãnh đạo",
    hint: "Nâng cao kỹ năng lãnh đạo của HLV",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "PersonSendOnIntensiveLanguageCourse",
    label: "Gửi học ngôn ngữ",
    hint: "Tham gia khóa học ngôn ngữ cấp tốc",
    group: "Tập luyện & Đào tạo",
    canonical: true,
  },
  {
    action: "EventFmxChangeNickname",
    label: "Đổi biệt danh",
    hint: "Đặt hoặc thay đổi biệt danh hiển thị trong FM27",
    group: "Tiện ích Save",
    isNicknameModal: true,
  },
  {
    action: "HumanClubResign",
    label: "Từ chức CLB",
    hint: "Nộp đơn từ chức vị trí HLV trưởng CLB hiện tại",
    group: "Nguy hiểm & Kỷ luật",
    danger: true,
    canonical: true,
    targetOverride: "manager",
  },
  {
    action: "HumanNationResign",
    label: "Từ chức ĐTQG",
    hint: "Nộp đơn từ chức vị trí HLV trưởng Đội tuyển Quốc gia",
    group: "Nguy hiểm & Kỷ luật",
    danger: true,
    canonical: true,
    targetOverride: "manager",
  },
];

const CLUB_COLOR_SWATCHES = [
  { name: "Man Utd Red", hex: "#DA291C" },
  { name: "Chelsea Blue", hex: "#034694" },
  { name: "Real White", hex: "#F8FAFC" },
  { name: "Dortmund Yellow", hex: "#FDE100" },
  { name: "Celtic Green", hex: "#018749" },
  { name: "Obsidian", hex: "#111827" },
  { name: "Gold", hex: "#D4AF37" },
  { name: "Sky Blue", hex: "#6CABDD" },
] as const;

const CLUB_BALANCE_RX =
  /\b(so du|so du tong|overall balance|balance)\b/i;
const CLUB_BALANCE_EXCLUDE_RX =
  /\b(remaining|con lai|luong|wage|no|debt|ve|ticket)\b/i;
const CLUB_TRANSFER_BUDGET_RX =
  /\b(ngan sach chuyen nhuong|transfer budget)\b/i;
const CLUB_TRANSFER_EXCLUDE_RX =
  /\b(remaining|con lai|phan tram|percentage|ty le)\b/i;

const STAFF_EXCLUDE_PATH_RX =
  /(chi so an|hidden|vai tro nhan vien|staff role|xu huong|tendenc|vi tri|position)/i;

const DOB_FIELD_RX = /\b(ngay sinh|date of birth|dob|birthday|birth date)\b/i;
const CONTRACT_EXPIRY_FIELD_RX =
  /\b(het han|han hop dong|expir|contract end|ket thuc)\b/i;
const HIDDEN_PERSONALITY_ATTR_RX =
  /\b(tham vong|ambition|chuyen nghiep|professionalism|trung thanh|loyalty|ap luc|pressure|khi chat|tinh khi|diem tinh|binh tinh cam xuc|temperament|the thao|sportsmanship|thich nghi|adaptability)\b/i;

function numTone(val: number, min: number, max: number, dark: boolean): string {
  const ratio = (val - min) / Math.max(1, max - min);
  if (ratio >= 0.8) return dark ? "text-[#30d158]" : "text-[#15803d]";
  if (ratio >= 0.65) return dark ? "text-[#38bdf8]" : "text-[#0369a1]";
  if (ratio >= 0.45) return dark ? "text-[#f4b731]" : "text-[#b45309]";
  return "ink-muted";
}

function barTone(val: number, min: number, max: number): string {
  const ratio = (val - min) / Math.max(1, max - min);
  if (ratio >= 0.8) return "#22d36b";
  if (ratio >= 0.65) return "#38bdf8";
  if (ratio >= 0.45) return "#f4b731";
  return "#6e778c";
}

function invertedNumTone(val: number, dark: boolean): string {
  if (val <= 5) return dark ? "text-[#30d158]" : "text-[#15803d]";
  if (val <= 9) return dark ? "text-[#38bdf8]" : "text-[#0369a1]";
  if (val <= 13) return dark ? "text-[#f4b731]" : "text-[#b45309]";
  return dark ? "text-[#fb7185]" : "text-[#e11d48]";
}

function invertedBarTone(val: number): string {
  if (val <= 5) return "#22d36b";
  if (val <= 9) return "#38bdf8";
  if (val <= 13) return "#f4b731";
  return "#f43f5e";
}

function fatigueTone(val: number, dark: boolean): { text: string; bar: string; label: string } {
  if (val <= 0) {
    return {
      text: dark ? "text-[#30d158]" : "text-[#15803d]",
      bar: "#22d36b",
      label: "Sung mãn",
    };
  }
  if (val <= 250) {
    return {
      text: dark ? "text-[#38bdf8]" : "text-[#0369a1]",
      bar: "#38bdf8",
      label: "Ổn định",
    };
  }
  if (val <= 600) {
    return {
      text: dark ? "text-[#f4b731]" : "text-[#b45309]",
      bar: "#f4b731",
      label: "Hơi mệt",
    };
  }
  return {
    text: dark ? "text-[#ff6b72]" : "text-[#dc2626]",
    bar: "#ff4d57",
    label: "Quá tải",
  };
}

function isFloatNumericField(f: FieldItem): boolean {
  if (f.step !== undefined && !Number.isInteger(f.step)) return true;
  return /^-?\d+\.\d+$/.test((f.value ?? "").trim());
}

function clampSafeNumeric(
  raw: string,
  fallback: string,
  min?: number,
  max?: number,
  skipZero = false,
  isFloat = false
): string {
  const trimmed = raw.trim();
  if (
    trimmed === "" ||
    trimmed === "-" ||
    trimmed === "+" ||
    trimmed === "." ||
    trimmed === "-."
  ) {
    return fallback;
  }
  const parsed = isFloat ? parseFloat(trimmed) : parseInt(trimmed, 10);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) return fallback;
  let next = parsed;
  if (min !== undefined) next = Math.max(min, next);
  if (max !== undefined) next = Math.min(max, next);
  if (skipZero && next === 0) next = 1;
  return String(next);
}

function calcRemainingContractLabel(
  isoDate: string,
  refYear?: number
): string | null {
  if (!isValidIsoDate(isoDate)) return null;
  const targetYear = parseInt(isoDate.slice(0, 4), 10);
  const currentYear =
    refYear !== undefined && Number.isFinite(refYear)
      ? Math.floor(refYear)
      : new Date().getFullYear();
  const diff = targetYear - currentYear;
  if (diff > 0) return `Còn ~${diff} năm`;
  if (diff === 0) return "Hết hạn năm nay";
  return `Đã qua ${Math.abs(diff)} năm`;
}

function parseRgba(src: string): { r: number; g: number; b: number; hex: string } | null {
  const m = src.match(/RGBA\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!m) return null;
  const r = Math.max(0, Math.min(255, Number(m[1])));
  const g = Math.max(0, Math.min(255, Number(m[2])));
  const b = Math.max(0, Math.min(255, Number(m[3])));
  const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  return { r, g, b, hex };
}

function isCompactNumericAttr(f: FieldItem): boolean {
  return (
    f.semanticType === "attr20" ||
    (f.semanticType === "number" && f.max !== undefined && f.max <= 200)
  );
}

function isHiddenNumericAttr20(f: FieldItem): boolean {
  return (
    f.semanticType === "attr20" ||
    (f.semanticType === "number" &&
      f.kind === "number" &&
      f.max !== undefined &&
      f.max <= 20 &&
      (f.min === undefined || f.min >= 0))
  );
}

function EditorSkeleton() {
  return (
    <div className="space-y-2.5 pb-6 animate-enter min-w-0" aria-busy="true" aria-label="Đang tải dữ liệu FM27">
      {/* Compact Hero Skeleton */}
      <section className="surface-hero rounded-xl px-4 py-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3.5">
          <div className="flex items-center gap-3.5 flex-1 min-w-0">
            <div className="w-24 h-24 rounded-2xl skeleton shrink-0" />
            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex items-center gap-1.5">
                <div className="h-4 w-16 rounded-full skeleton" />
                <div className="h-4 w-20 rounded-full skeleton" />
                <div className="h-4 w-20 rounded-full skeleton" />
              </div>
              <div className="h-5 w-56 max-w-full rounded-lg skeleton" />
              <div className="flex flex-wrap gap-1.5">
                <div className="h-7 w-28 rounded-lg skeleton" />
                <div className="h-7 w-20 rounded-lg skeleton" />
                <div className="h-7 w-28 rounded-lg skeleton" />
                <div className="h-7 w-20 rounded-lg skeleton" />
              </div>
            </div>
          </div>
          <div className="w-[116px] h-[116px] rounded-full skeleton shrink-0 self-center" />
        </div>
      </section>

      {/* Single-Row Tabs + Inline Search Skeleton */}
      <div className="surface-card rounded-xl p-1.5 flex items-center justify-between gap-2">
        <div className="h-7 w-[460px] max-w-full rounded-lg skeleton" />
        <div className="h-7 w-40 rounded-lg skeleton shrink-0" />
      </div>

      {/* Compact CA/PA Strip Skeleton */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-14 rounded-xl skeleton" />
        ))}
      </div>

      {/* 3-Column Inspector Skeleton */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {[0, 1, 2].map((col) => (
          <div key={col} className="surface-card rounded-xl overflow-hidden">
            <div className="surface-elevated px-3 py-2 flex items-center justify-between">
              <div className="h-3 w-20 rounded skeleton" />
              <div className="h-3 w-10 rounded skeleton" />
            </div>
            <div className="p-1.5 space-y-1">
              {Array.from({ length: 10 }).map((_, idx) => (
                <div key={idx} className="flex items-center gap-2 px-1.5 py-1">
                  <div className="h-3 w-24 rounded skeleton shrink-0" />
                  <div className="h-1.5 flex-1 rounded-full skeleton" />
                  <div className="h-4 w-7 rounded skeleton shrink-0" />
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-center gap-2 text-[11.5px] ink-muted pt-0.5">
        <Loader2 className="w-3.5 h-3.5 text-accent animate-spin" />
        <span>Đang đọc dữ liệu trực tiếp từ nhân C++ của FM27...</span>
      </div>
    </div>
  );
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
  onOpenVault,
  dark,
  connected = true,
  gameDate,
  currencySymbol = "£",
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
  const hasStatsTab = Boolean(isPlayer && onLoadPersonStats);
  const hasPlayerStaffTab = Boolean(
    isPlayer &&
      (entity?.isStaff ||
        entity?.fields.some((f) => f.group === "StaffDetailsSections"))
  );

  const isGk = useMemo(() => (entity ? isGoalkeeperEntity(entity) : false), [entity]);

  const tabs: EditorTabDef[] = useMemo(() => {
    const tablesTab: EditorTabDef[] = hasTables
      ? [{ id: "tables", key: "tables", label: "Bảng", title: "Bảng dữ liệu động" }]
      : [];

    if (isClub) {
      return [
        { id: "primary", key: "finances", label: "Tài chính" },
        { id: "club_teams", key: "club_teams", label: "Đội bóng", title: "Các đội hình CLB (Đội 1, U21, U19, Nữ) & Thao tác nhanh" },
        { id: "facilities", key: "facilities", label: "Cơ sở vật chất", title: "Cơ sở vật chất & Sân" },
        { id: "details", key: "details", label: "Chi tiết", title: "Chi tiết & Danh tiếng" },
        ...tablesTab,
        { id: "all", key: "all", label: "Tất cả" },
      ];
    }
    if (isCompetition) {
      return [
        { id: "primary", key: "details", label: "Chi tiết", title: "Chi tiết & Danh tiếng" },
        { id: "finances", key: "finances", label: "Tài chính", title: "Tài chính & Tiền thưởng" },
        { id: "rules", key: "rules", label: "Luật lệ", title: "Luật & Quy định" },
        ...tablesTab,
        { id: "all", key: "all", label: "Tất cả" },
      ];
    }
    if (isNationalTeam) {
      return [
        { id: "primary", key: "details", label: "Chi tiết", title: "Chi tiết & Danh tiếng" },
        { id: "youth", key: "youth", label: "Đội trẻ", title: "Đội trẻ & Xếp hạng" },
        { id: "finances", key: "finances", label: "Tài chính", title: "Tài chính & Liên đoàn" },
        ...tablesTab,
        { id: "all", key: "all", label: "Tất cả" },
      ];
    }
    if (isNation) {
      return [
        { id: "primary", key: "details", label: "Chi tiết", title: "Chi tiết & Danh tiếng" },
        { id: "nation_dual", key: "nation_dual", label: "Nam & Nữ (RAM)", title: "Bóng đá Nam & Nữ + Luật nhập tịch (C++ RAM ~1ms)" },
        { id: "youth", key: "youth", label: "Đào tạo trẻ", title: "Đào tạo trẻ & Xếp hạng" },
        { id: "finances", key: "finances", label: "Kinh tế", title: "Kinh tế & Tài chính" },
        ...tablesTab,
        { id: "all", key: "all", label: "Tất cả" },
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
        { id: "positions", key: "positions", label: "Vị trí", title: "Vị trí & 2 Chân" },
        { id: "traits", key: "traits", label: "Thể lực", title: "Thể lực & Traits" },
        { id: "details", key: "details", label: "Hồ sơ", title: "Hồ sơ & Hợp đồng" },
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
          ? [{ id: "stats", key: "stats", label: "Mùa giải", title: "Thống kê mùa giải" }]
          : []),
        { id: "growth", key: "growth", label: "Tăng trưởng", title: "Nhật ký tăng trưởng" },
        ...tablesTab,
        { id: "all", key: "all", label: "Tất cả" },
      ];
    }
    return [
      { id: "primary", key: "coaching", label: "Huấn luyện", title: "Năng lực & Huấn luyện" },
      { id: "hidden", key: "hidden", label: "Chỉ số ẩn", title: "Chỉ số ẩn & Xu hướng" },
      { id: "roles", key: "roles", label: "Vai trò", title: "Vai trò nhân viên" },
      { id: "details", key: "details", label: "Hồ sơ" },
      ...tablesTab,
      { id: "all", key: "all", label: "Tất cả" },
    ];
  }, [
    isClub,
    isCompetition,
    isNation,
    isNationalTeam,
    isPlayer,
    isGk,
    hasTables,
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
  const [showTransferMenu, setShowTransferMenu] = useState(false);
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
  const [clubTeamBusyAction, setClubTeamBusyAction] = useState<ClubTeamQuickAction | null>(null);
  const clubTeamsLoadedRefKeyRef = useRef<string | null>(null);
  const [nationRamValues, setNationRamValues] = useState<Record<string, string> | null>(null);
  const [loadingNationRam, setLoadingNationRam] = useState(false);
  const [nationRamError, setNationRamError] = useState<string | null>(null);
  const [savingNationRam, setSavingNationRam] = useState(false);
  const nationRamLoadedRefKeyRef = useRef<string | null>(null);
  const [quickContractBusy, setQuickContractBusy] = useState<"move_my_club" | "release_free" | null>(null);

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
          : rawMsg || "Không thể đọc danh sách đội hình CLB từ RAM."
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
        setNationRamError(res.error || "Không thể đọc dữ liệu Quốc gia từ RAM.");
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
  }, [entity?.refKey]);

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
  }, [subTab, entity?.kind, entity?.refKey, connected, loadingNationRam, loadNationRamData]);
  const [copiedUid, setCopiedUid] = useState(false);
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [restoringAll, setRestoringAll] = useState(false);
  const [boostingYouth, setBoostingYouth] = useState(false);
  const [youthBoostMsg, setYouthBoostMsg] = useState<string | null>(null);
  const [scrubPreview, setScrubPreview] = useState<{ fieldId: string; value: number } | null>(null);

  // Smooth range slider drag state (commits ONE undo step on release!)
  const [sliderDrag, setSliderDrag] = useState<{ fieldId: string; value: string } | null>(null);
  const sliderDragRef = useRef<{ field: FieldItem; value: string } | null>(null);

  // Native Color Picker text draft & debounced wheel preview (keyed by stableKey)
  const [colorTextDrafts, setColorTextDrafts] = useState<Record<string, string>>({});
  const [colorPickerPreview, setColorPickerPreview] = useState<{
    fieldKey: string;
    value: string;
  } | null>(null);
  const colorCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingColorCommitRef = useRef<{ field: FieldItem; value: string } | null>(null);

  // Native Date Picker intermediate typing buffer (keyed by stableKey so typing "2" -> "0002-.." never wipes typing or commits)
  const [dateTextDrafts, setDateTextDrafts] = useState<Record<string, string>>({});

  // Lazy-loaded Enum options cache + error + Optional field toggle state (ALL keyed by stableKey!)
  const [openEnumKey, setOpenEnumKey] = useState<string | null>(null);
  const [enumSearch, setEnumSearch] = useState("");
  const [fieldMetaCache, setFieldMetaCache] = useState<Map<string, FieldMetaResponse>>(
    () => new Map()
  );
  const [fieldMetaError, setFieldMetaError] = useState<Record<string, string>>({});
  const [loadingMetaKey, setLoadingMetaKey] = useState<string | null>(null);
  const [optionalTickedOverride, setOptionalTickedOverride] = useState<Record<string, boolean>>(
    {}
  );
  const [togglingOptionalKey, setTogglingOptionalKey] = useState<string | null>(null);
  const activeEntityRefKeyRef = useRef<string | undefined>(entity?.refKey);
  activeEntityRefKeyRef.current = entity?.refKey;

  // Transfer / Future Transfer / Advanced Loan / Manager Modal state
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferMode, setTransferMode] = useState<"permanent" | "loan">("permanent");
  const [transferTargetKind, setTransferTargetKind] = useState<"club" | "national_team">("club");
  const [transferClubQuery, setTransferClubQuery] = useState("");
  const [transferClubResults, setTransferClubResults] = useState<GlobalSearchResult[]>([]);
  const [transferSearching, setTransferSearching] = useState(false);
  const [transferSearchError, setTransferSearchError] = useState<string | null>(null);
  const [transferFormError, setTransferFormError] = useState<string | null>(null);
  const [selectedTransferClub, setSelectedTransferClub] = useState<GlobalSearchResult | null>(null);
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
  const [loanCanPlayAgainstParentClub, setLoanCanPlayAgainstParentClub] = useState(false);
  const [submittingTransfer, setSubmittingTransfer] = useState(false);
  const submittingTransferRef = useRef(false);
  const transferSearchSeqRef = useRef(0);

  // Swap Players Modal state
  const [showSwapModal, setShowSwapModal] = useState(false);
  const [swapQuery, setSwapQuery] = useState("");
  const [swapResults, setSwapResults] = useState<GlobalSearchResult[]>([]);
  const [swapSearching, setSwapSearching] = useState(false);
  const [swapSearchError, setSwapSearchError] = useState<string | null>(null);
  const [selectedSwapPlayer, setSelectedSwapPlayer] = useState<GlobalSearchResult | null>(null);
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
  const [dbPickerSubmitError, setDbPickerSubmitError] = useState<string | null>(null);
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

  // Position & Role Attribute Highlighting (FM / FMRTE Key & Preferable color coding)
  const [highlightPos, setHighlightPos] = useState<EditorPositionCode | null>(null);
  const [highlightRoleId, setHighlightRoleId] = useState<string | null>(null);
  const [highlightMuted, setHighlightMuted] = useState(false);
  const [hideNonRoleAttrs, setHideNonRoleAttrs] = useState(false);
  const [showRolePicker, setShowRolePicker] = useState(false);
  // Anchor auto-picked position & role per (entity.refKey, pos) so +1 / -1 / attribute edits
  // never unexpectedly switch the active role & swap visible rows mid-edit (even in instantMode).
  const anchoredAutoPosRef = useRef<{ refKey: string; pos: EditorPositionCode } | null>(null);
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
  const transferMenuRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const rolePickerRef = useRef<HTMLDivElement | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tabsRef = useRef<EditorTabDef[]>(tabs);
  tabsRef.current = tabs;
  const scrubPreviewRef = useRef<{ fieldId: string; value: number } | null>(null);
  const editedInSessionRef = useRef<Map<string, string>>(new Map());
  const focusedFieldIdRef = useRef<string | null>(null);
  const prevEntityFieldValsRef = useRef<Map<string, string>>(new Map());
  const enumBaselineRef = useRef<Map<string, { value: string; displayValue: string }>>(
    new Map()
  );
  const enumBaselineEntityKeyRef = useRef<string | undefined>(undefined);

  const commitSliderDragRef = useRef<() => void>(() => {});
  commitSliderDragRef.current = () => {
    const pending = sliderDragRef.current;
    if (!pending) return;
    sliderDragRef.current = null;
    setSliderDrag(null);
    const currentCommitted =
      drafts[pending.field.id] !== undefined ? drafts[pending.field.id] : pending.field.value;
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
    setShowTransferMenu(false);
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
    setHighlightPos(null);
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
    if (!connected && (showMoreActions || showTransferMenu)) {
      setShowMoreActions(false);
      setShowTransferMenu(false);
      setConfirmDangerAction(null);
    }
  }, [connected, showMoreActions, showTransferMenu]);

  useEffect(() => {
    editedInSessionRef.current.clear();
  }, [instantMode]);

  // Sync editedInSessionRef against entity.fields value changes when unfocused ([H5])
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
      if (prevVal !== undefined && prevVal !== f.value && focusedFieldIdRef.current !== f.id) {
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
    showBoostMenu || showTransferMenu || showMoreActions || showRolePicker;
  useEffect(() => {
    if (!hasHeroPopoverOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (showBoostMenu && boostMenuRef.current && !boostMenuRef.current.contains(target)) {
        setShowBoostMenu(false);
      }
      if (
        showTransferMenu &&
        transferMenuRef.current &&
        !transferMenuRef.current.contains(target)
      ) {
        setShowTransferMenu(false);
      }
      if (showMoreActions && moreMenuRef.current && !moreMenuRef.current.contains(target)) {
        setShowMoreActions(false);
        setConfirmDangerAction(null);
      }
      if (showRolePicker && rolePickerRef.current && !rolePickerRef.current.contains(target)) {
        setShowRolePicker(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        setShowBoostMenu(false);
        setShowTransferMenu(false);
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
    showTransferMenu,
    showMoreActions,
    showRolePicker,
  ]);

  // Dismiss Preset tray, Diff preview, Enum dropdown, Transfer, Swap, DB Picker & Nickname modals on Escape ([L2])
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
    if (!showTransferModal || !onGlobalSearch) return;
    const targetFilterKind: "club" | "national_team" = isManager
      ? transferTargetKind
      : "club";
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
        const res = await onGlobalSearch(q);
        if (transferSearchSeqRef.current !== seq) return;
        const matched = Array.isArray(res)
          ? res.filter((r) => r.kind === targetFilterKind)
          : [];
        setTransferClubResults(matched);
      } catch (err) {
        if (transferSearchSeqRef.current !== seq) return;
        setTransferClubResults([]);
        const msg = err instanceof Error && err.message.trim() ? err.message.trim() : "";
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
  }, [showTransferModal, transferClubQuery, transferTargetKind, isManager, onGlobalSearch, connected]);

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
        const msg = err instanceof Error && err.message.trim() ? err.message.trim() : "";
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
  }, [showSwapModal, swapQuery, onGlobalSearch, connected, entity?.uid, entity?.refKey]);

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
        const res = await searcher(tableType, query.trim());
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
    [connected]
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
        (p) => !p.builtIn && p.category.toLowerCase() === presetCategory.toLowerCase()
      ),
    [presets, presetCategory]
  );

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
          <span className="font-semibold ink-primary">&ldquo;Đọc màn hình FM27&rdquo;</span>{" "}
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

  const commitBatchChanges = (changes: Array<{ field: FieldItem; value: string }>) => {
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

  // Detect BOTH enabled and paused FreezeRules for a field ([C4] & [M4])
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

  // Non-empty displayable fields
  const allDisplayableFields = entity.fields.filter(
    (f) => !(f.kind === "null" && !f.value && !f.displayValue)
  );

  // Global search across ALL tabs when filter is non-empty!
  const visibleFields = allDisplayableFields.filter((f) => {
    if (isSearching) {
      return matchesQuery(
        `${f.name} ${f.path} ${cleanPathLabel(f.path)} ${f.displayValue}`,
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
      /^(current ability|nang luc hien tai|kha nang hien tai|diem ca|ca)$/i.test(n) ||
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
      return /^(reputation|danh tieng|uy tin|current reputation|danh tieng hien tai)$/i.test(n);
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
  // Use live `getValue` for badge percentages & position ratings, while anchoring
  // the default auto-picked position/role to base saved values per (refKey, position)
  // so clicking +1 / -1 / Max 20 never flips the active role & swaps rows underneath the user.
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
    ? rankRolesForPosition(effectiveHighlightPos, entity.fields, getValue)
    : [];
  const requestedRoleProfile = getRoleProfileById(highlightRoleId);
  const autoRoleKey = effectiveHighlightPos
    ? `${entity.refKey}::${effectiveHighlightPos}`
    : null;
  let anchoredAutoRole = autoRoleKey
    ? getRoleProfileById(anchoredAutoRoleRef.current.get(autoRoleKey) ?? null)
    : null;
  if (
    effectiveHighlightPos &&
    autoRoleKey &&
    (!anchoredAutoRole || anchoredAutoRole.position !== effectiveHighlightPos)
  ) {
    anchoredAutoRole = pickBestRoleForPosition(
      effectiveHighlightPos,
      entity.fields,
      baseValueGetter
    );
    if (anchoredAutoRole && entity.fields.length > 0) {
      anchoredAutoRoleRef.current.set(autoRoleKey, anchoredAutoRole.id);
    }
  }
  const activeRoleProfile = effectiveHighlightPos
    ? requestedRoleProfile && requestedRoleProfile.position === effectiveHighlightPos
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
      // Fallback for restricted WebView clipboard contexts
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

  // Player: Siêu sao 195/200 (CA=195, PA=200, ONLY isCorePlayerAttr20 -> 18, skip GK Eccentricity, negatives -> 1)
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

  // Player: Max 20 (STRICTLY ONLY visible isCorePlayerAttr20 fields, keeping negative hidden & Eccentricity safe!)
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

  // Club: +100M Ngân sách (ONLY Balance & Transfer Budget, capped at 2B!)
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

  // Club: Max 20 Cơ sở vật chất (ALL isClubFacility20 across ENTIRE club regardless of tab!)
  const clubFacilityFields = isClub
    ? entity.fields.filter((f) => !f.isReadOnly && isClubFacility20(f))
    : [];

  const applyClubFacilitiesMax20 = () => {
    if (clubFacilityFields.length === 0) return;
    commitBatchChanges(
      clubFacilityFields.map((field) => ({ field, value: "20" }))
    );
  };

  // Staff: HLV Thế giới (195/200)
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

  // Staff: Max 20 visible attr20
  const visibleStaffAttrs = isStaff
    ? visibleFields.filter((f) => !f.isReadOnly && f.semanticType === "attr20")
    : [];

  const applyStaffMax20Visible = () => {
    if (visibleStaffAttrs.length === 0) return;
    commitBatchChanges(
      visibleStaffAttrs.map((field) => ({ field, value: "20" }))
    );
  };

  const applyStaffDeltaVisible = (delta: number) => {
    const changes = buildAttrDeltaChanges(visibleStaffAttrs, getValue, delta);
    if (changes.length > 0) commitBatchChanges(changes);
  };

  // Competition / Nation / National Team: Max Reputation (10,000 or field max) + Nation Youth Rating (200)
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

  // Safe numeric input handlers: accept negative sign smoothly in WebView2 ([H4]) & never revert stale session ([H5])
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

  const handleNumericInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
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

  const handleToggleOptionalClick = async (f: FieldItem, currentTicked: boolean) => {
    if (f.isReadOnly || !onToggleOptionalField || !connected || togglingOptionalKey) {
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

    // Validate Permanent future date & clauses (Players)
    let validTransferDate: string | undefined;
    let parsedBuyBack: number | undefined;
    let parsedSellOn: number | undefined;
    if (isPlayer && effectiveMode === "permanent") {
      if (transferDate.trim() !== "") {
        if (!isWritableGameDate(transferDate.trim())) {
          setTransferFormError("Ngày chuyển nhượng tương lai không hợp lệ (1900–2150).");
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

    // Validate Advanced Loan fields (Players)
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
          ? err.message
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
    onReload();
  };

  // =========================================================================
  // Compact CA / Recommended CA / PA Card (Slim ~56px strip with inline stepper + scrub bar)
  // =========================================================================
  const renderCompactAbilityCard = (f: FieldItem) => {
    const val = getValue(f);
    const isDirty = drafts[f.id] !== undefined && drafts[f.id] !== f.value;
    const vaultRec = getVaultRecord(f);
    const freezeRule = getFreezeRule(f);
    const isFreezeActive = Boolean(freezeRule && freezeRule.enabled);
    const isFreezePaused = Boolean(freezeRule && !freezeRule.enabled);
    const freezeConflict = hasFreezeValueConflict(f, val, freezeRule);
    const parsed = parseInt(val || "0", 10);
    const safeNum = Number.isNaN(parsed) ? 0 : parsed;
    const minVal = f.min ?? 0;
    const maxVal = f.max ?? 200;
    const step = Math.max(1, f.step ?? 1);
    const isDynamicPa = f.semanticType === "ability200" && minVal === -10;
    const dynamicPaInfo =
      isDynamicPa && safeNum < 0 ? formatPotentialBadge(safeNum) : null;
    const isScrubbing = scrubPreview?.fieldId === f.id;
    const displayNum = isScrubbing ? scrubPreview.value : safeNum;
    const displayVal = isScrubbing ? String(scrubPreview.value) : val;
    const barMin = isDynamicPa ? 1 : Math.max(0, minVal);
    const barMax = Math.max(barMin + 1, maxVal);
    const pct = Math.max(
      0,
      Math.min(
        100,
        displayNum < barMin
          ? 0
          : ((displayNum - barMin) / (barMax - barMin)) * 100
      )
    );

    const computeAbilityScrub = (e: React.PointerEvent<HTMLDivElement>): number => {
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return Math.max(barMin, safeNum);
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const raw = barMin + ratio * (barMax - barMin);
      const snapped = barMin + Math.round((raw - barMin) / step) * step;
      return Math.max(barMin, Math.min(barMax, snapped));
    };

    const handleStepDown = () => {
      let next = safeNum - step;
      if (isDynamicPa && next === 0) next = -1;
      next = Math.max(minVal, next);
      commitFieldChange(f, String(next));
    };

    const handleStepUp = () => {
      let next = safeNum + step;
      if (isDynamicPa && next === 0) next = 1;
      next = Math.min(maxVal, next);
      commitFieldChange(f, String(next));
    };

    return (
      <div
        key={f.id}
        className={`surface-card rounded-xl h-full p-2.5 flex flex-col justify-between gap-1.5 transition min-w-0 ${
          isDirty ? "field-dirty" : vaultRec ? "field-vault-modified" : ""
        } ${f.isReadOnly ? "opacity-75" : ""}`}
      >
        {/* Top Row: Title + Freeze/Vault + Inline Stepper/Input */}
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <div className="flex items-center gap-1 min-w-0 flex-1">
            <span
              className="text-[12px] font-semibold ink-primary truncate"
              title={f.isReadOnly ? `${f.name} — Trường này bị FM27 khóa (chỉ đọc)` : f.name}
            >
              {f.name}
            </span>
            {f.isReadOnly && (
              <span
                title="Trường này bị FM27 khóa (chỉ đọc)"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
              >
                <Lock className="w-2.5 h-2.5 shrink-0" />
                <span>Chỉ đọc</span>
              </span>
            )}
            {isPlayer &&
              isRecommendedCaField(f) &&
              caField &&
              !caField.isReadOnly &&
              safeNum > 0 && (() => {
                const targetCa = Math.max(1, Math.min(200, safeNum));
                const dynCeiling = getDynamicPaCeiling(livePa);
                const needsPaBump = Boolean(
                  paField &&
                    !paField.isReadOnly &&
                    ((livePa > 0 && livePa < targetCa) ||
                      (dynCeiling !== null && targetCa > dynCeiling))
                );
                const alreadySynced = liveCa === targetCa;
                return (
                  <button
                    type="button"
                    disabled={alreadySynced}
                    onClick={() => {
                      const updates: Array<{ field: FieldItem; value: string }> = [
                        { field: caField, value: String(targetCa) },
                      ];
                      if (needsPaBump && paField) {
                        updates.push({ field: paField, value: String(targetCa) });
                      }
                      commitBatchChanges(updates);
                    }}
                    title={
                      alreadySynced
                        ? "CA đã khớp với RCA hiện tại"
                        : needsPaBump
                        ? `Đồng bộ CA = RCA (${targetCa}) và tự động nâng PA lên ${targetCa}`
                        : `Đồng bộ 1-click CA = RCA (${targetCa})`
                    }
                    className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold tabular-nums transition cursor-pointer disabled:opacity-45 disabled:cursor-default ${
                      alreadySynced
                        ? "surface-well ink-muted"
                        : "bg-accent-soft text-accent hover:brightness-110"
                    }`}
                  >
                    <span>{alreadySynced ? "CA = RCA ✓" : `CA = RCA (${targetCa})`}</span>
                  </button>
                );
              })()}
            {vaultRec && (
              <button
                type="button"
                onClick={() => onRestoreField(vaultRec)}
                title={`Khôi phục giá trị gốc (${
                  vaultRec.originalDisplay ||
                  formatFieldDisplay(f, vaultRec.originalValue, currencySymbol)
                })`}
                className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-accent-soft text-accent text-[9.5px] font-semibold cursor-pointer hover:brightness-110 transition"
              >
                {vaultRec.originalValue}
              </button>
            )}
            {freezeRule && freezeConflict && (
              <button
                type="button"
                onClick={() => {
                  if (onUpdateFreezeTarget) {
                    onUpdateFreezeTarget(
                      freezeRule.id,
                      val,
                      formatFieldDisplay(f, val, currencySymbol)
                    );
                  }
                }}
                title={
                  onUpdateFreezeTarget
                    ? `Đang khóa ở ${freezeRule.displayValue || freezeRule.targetValue}, khác giá trị hiện tại (${val}) — bấm để đồng bộ`
                    : `Đang khóa ở ${freezeRule.displayValue || freezeRule.targetValue}`
                }
                className={`shrink-0 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold tabular-nums max-w-[72px] truncate ${
                  dark
                    ? "bg-amber-500/18 text-amber-300 hover:bg-amber-500/28"
                    : "bg-amber-500/18 text-amber-800 hover:bg-amber-500/28"
                } ${onUpdateFreezeTarget ? "cursor-pointer" : "cursor-default"}`}
              >
                Khóa {freezeRule.displayValue || freezeRule.targetValue}
              </button>
            )}
            {!f.isReadOnly && (
              <button
                type="button"
                onClick={() => onToggleFreezeField(f, val)}
                title={
                  isFreezeActive
                    ? `Đang đóng băng (${freezeRule!.displayValue || freezeRule!.targetValue}) — bấm để bỏ`
                    : isFreezePaused
                    ? "Đóng băng đang tạm dừng — bấm để bật lại"
                    : "Đóng băng trường này (Auto-Freeze)"
                }
                className={`shrink-0 w-5 h-5 rounded-full flex items-center justify-center transition cursor-pointer ${
                  isFreezeActive
                    ? dark
                      ? "text-sky-400 bg-sky-400/15"
                      : "text-sky-600 bg-sky-500/15"
                    : isFreezePaused
                    ? `${
                        dark
                          ? "bg-white/[0.06] hover:text-sky-400"
                          : "bg-slate-900/[0.07] hover:text-sky-600"
                      } ink-muted opacity-70 hover:opacity-100`
                    : `btn-ghost ink-muted ${
                        dark ? "hover:text-sky-400" : "hover:text-sky-600"
                      }`
                }`}
              >
                <Snowflake className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {!f.isReadOnly && (
              <button
                type="button"
                onClick={handleStepDown}
                aria-label={`Giảm ${f.name}`}
                className="btn-tonal w-6 h-6 rounded-md flex items-center justify-center cursor-pointer"
              >
                <Minus className="w-2.5 h-2.5" />
              </button>
            )}
            <input
              type="text"
              inputMode="numeric"
              disabled={f.isReadOnly}
              value={displayVal}
              title={f.isReadOnly ? "Trường này bị FM27 khóa (chỉ đọc)" : undefined}
              onFocus={() => handleNumericInputFocus(f)}
              onChange={(e) => handleNumericInputChange(f, e.target.value)}
              onKeyDown={handleNumericInputKeyDown}
              onBlur={() =>
                handleNumericInputBlur(f, val, minVal, maxVal, isDynamicPa)
              }
              className={`surface-well w-11 h-6 px-1 text-center text-[12.5px] font-bold tabular-nums rounded-md outline-none disabled:opacity-55 disabled:cursor-not-allowed ${
                f.isReadOnly
                  ? "ink-muted"
                  : isDynamicPa && displayNum < 0
                  ? dark
                    ? "text-[#38bdf8]"
                    : "text-[#0369a1]"
                  : numTone(Math.max(barMin, displayNum), barMin, barMax, dark)
              }`}
            />
            {!f.isReadOnly && (
              <button
                type="button"
                onClick={handleStepUp}
                aria-label={`Tăng ${f.name}`}
                className="btn-tonal w-6 h-6 rounded-md flex items-center justify-center cursor-pointer"
              >
                <Plus className="w-2.5 h-2.5" />
              </button>
            )}
          </div>
        </div>

        {/* Bottom Row: Interactive Slim Slider Bar + Compact Range Caption */}
        <div className="flex items-center gap-2">
          <div
            onPointerDown={(e) => {
              if (f.isReadOnly) return;
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore synthetic pointer events
              }
              const next = computeAbilityScrub(e);
              scrubPreviewRef.current = { fieldId: f.id, value: next };
              setScrubPreview({ fieldId: f.id, value: next });
            }}
            onPointerMove={(e) => {
              if (f.isReadOnly || scrubPreviewRef.current?.fieldId !== f.id) return;
              if ((e.buttons & 1) === 0) return;
              const next = computeAbilityScrub(e);
              if (next !== scrubPreviewRef.current.value) {
                scrubPreviewRef.current = { fieldId: f.id, value: next };
                setScrubPreview({ fieldId: f.id, value: next });
              }
            }}
            onPointerUp={(e) => {
              if (f.isReadOnly || scrubPreviewRef.current?.fieldId !== f.id) return;
              const finalVal = computeAbilityScrub(e);
              scrubPreviewRef.current = null;
              setScrubPreview(null);
              if (String(finalVal) !== val) commitFieldChange(f, String(finalVal));
            }}
            onPointerCancel={() => {
              if (scrubPreviewRef.current?.fieldId === f.id) {
                scrubPreviewRef.current = null;
                setScrubPreview(null);
              }
            }}
            title={
              f.isReadOnly
                ? "Trường này bị FM27 khóa (chỉ đọc)"
                : `Kéo trực tiếp (${barMin}–${barMax})`
            }
            className={`flex-1 py-1 touch-none ${
              f.isReadOnly ? "cursor-not-allowed opacity-45" : "cursor-ew-resize"
            }`}
          >
            <div className="h-1.5 rounded-full overflow-hidden surface-well">
              <div
                className={`h-full rounded-full ${
                  isScrubbing ? "" : "transition-all duration-100"
                }`}
                style={{
                  width: `${pct}%`,
                  backgroundColor: f.isReadOnly
                    ? "var(--ink-muted)"
                    : barTone(Math.max(barMin, displayNum), barMin, barMax),
                }}
              />
            </div>
          </div>

          <span className="text-[10px] ink-muted tabular-nums shrink-0">
            {dynamicPaInfo?.rangeText
              ? `PA ${dynamicPaInfo.label}`
              : isDynamicPa
              ? "−10..200"
              : `${minVal}–${maxVal}`}
          </span>
        </div>
      </div>
    );
  };

  // =========================================================================
  // Compact Reputation Card (Slim equal-height 0–10,000 strip with Max + scrub)
  // =========================================================================
  const renderCompactReputationCard = (f: FieldItem) => {
    const val = getValue(f);
    const isDirty = drafts[f.id] !== undefined && drafts[f.id] !== f.value;
    const vaultRec = getVaultRecord(f);
    const freezeRule = getFreezeRule(f);
    const isFreezeActive = Boolean(freezeRule && freezeRule.enabled);
    const isFreezePaused = Boolean(freezeRule && !freezeRule.enabled);
    const freezeConflict = hasFreezeValueConflict(f, val, freezeRule);
    const parsed = parseInt(val || "0", 10);
    const safeNum = Number.isNaN(parsed) ? 0 : parsed;
    const minVal = f.min ?? 0;
    const maxVal = f.max ?? 10000;
    const step = Math.max(1, f.step ?? 100);
    const isScrubbing = scrubPreview?.fieldId === f.id;
    const displayNum = isScrubbing ? scrubPreview.value : safeNum;
    const displayVal = isScrubbing ? String(scrubPreview.value) : val;
    const span = Math.max(1, maxVal - minVal);
    const pct = Math.max(
      0,
      Math.min(100, ((Math.max(minVal, displayNum) - minVal) / span) * 100)
    );

    const computeRepScrub = (e: React.PointerEvent<HTMLDivElement>): number => {
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return Math.max(minVal, safeNum);
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const raw = minVal + ratio * (maxVal - minVal);
      const snapped = minVal + Math.round((raw - minVal) / step) * step;
      return Math.max(minVal, Math.min(maxVal, snapped));
    };

    const handleStepDown = () => {
      commitFieldChange(f, String(Math.max(minVal, safeNum - step)));
    };

    const handleStepUp = () => {
      commitFieldChange(f, String(Math.min(maxVal, safeNum + step)));
    };

    return (
      <div
        key={f.id}
        className={`surface-card rounded-xl h-full p-2.5 flex flex-col justify-between gap-1.5 transition min-w-0 ${
          isDirty ? "field-dirty" : vaultRec ? "field-vault-modified" : ""
        } ${f.isReadOnly ? "opacity-75" : ""}`}
      >
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <div className="flex items-center gap-1 min-w-0 flex-1">
            <span
              className="text-[12px] font-semibold ink-primary truncate"
              title={f.isReadOnly ? `${f.name} — Trường này bị FM27 khóa (chỉ đọc)` : f.name}
            >
              {f.name}
            </span>
            {f.isReadOnly && (
              <span
                title="Trường này bị FM27 khóa (chỉ đọc)"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
              >
                <Lock className="w-2.5 h-2.5 shrink-0" />
                <span>Chỉ đọc</span>
              </span>
            )}
            {isPlayer &&
              isRecommendedCaField(f) &&
              caField &&
              !caField.isReadOnly &&
              safeNum > 0 && (() => {
                const targetCa = Math.max(1, Math.min(200, safeNum));
                const dynCeiling = getDynamicPaCeiling(livePa);
                const needsPaBump = Boolean(
                  paField &&
                    !paField.isReadOnly &&
                    ((livePa > 0 && livePa < targetCa) ||
                      (dynCeiling !== null && targetCa > dynCeiling))
                );
                const alreadySynced = liveCa === targetCa;
                return (
                  <button
                    type="button"
                    disabled={alreadySynced}
                    onClick={() => {
                      const updates: Array<{ field: FieldItem; value: string }> = [
                        { field: caField, value: String(targetCa) },
                      ];
                      if (needsPaBump && paField) {
                        updates.push({ field: paField, value: String(targetCa) });
                      }
                      commitBatchChanges(updates);
                    }}
                    title={
                      alreadySynced
                        ? "CA đã khớp với RCA hiện tại"
                        : needsPaBump
                        ? `Đồng bộ CA = RCA (${targetCa}) và tự động nâng PA lên ${targetCa}`
                        : `Đồng bộ 1-click CA = RCA (${targetCa})`
                    }
                    className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold tabular-nums transition cursor-pointer disabled:opacity-45 disabled:cursor-default ${
                      alreadySynced
                        ? "surface-well ink-muted"
                        : "bg-accent-soft text-accent hover:brightness-110"
                    }`}
                  >
                    <span>{alreadySynced ? "CA = RCA ✓" : `CA = RCA (${targetCa})`}</span>
                  </button>
                );
              })()}
            {vaultRec && (
              <button
                type="button"
                onClick={() => onRestoreField(vaultRec)}
                title={`Khôi phục giá trị gốc (${
                  vaultRec.originalDisplay ||
                  formatFieldDisplay(f, vaultRec.originalValue, currencySymbol)
                })`}
                className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-accent-soft text-accent text-[9.5px] font-semibold cursor-pointer hover:brightness-110 transition"
              >
                {vaultRec.originalValue}
              </button>
            )}
            {freezeRule && freezeConflict && (
              <button
                type="button"
                onClick={() => {
                  if (onUpdateFreezeTarget) {
                    onUpdateFreezeTarget(
                      freezeRule.id,
                      val,
                      formatFieldDisplay(f, val, currencySymbol)
                    );
                  }
                }}
                title={
                  onUpdateFreezeTarget
                    ? `Đang khóa ở ${freezeRule.displayValue || freezeRule.targetValue}, khác giá trị hiện tại (${val}) — bấm để đồng bộ`
                    : `Đang khóa ở ${freezeRule.displayValue || freezeRule.targetValue}`
                }
                className={`shrink-0 px-1.5 py-0.5 rounded-full text-[9.5px] font-bold tabular-nums max-w-[72px] truncate ${
                  dark
                    ? "bg-amber-500/18 text-amber-300 hover:bg-amber-500/28"
                    : "bg-amber-500/18 text-amber-800 hover:bg-amber-500/28"
                } ${onUpdateFreezeTarget ? "cursor-pointer" : "cursor-default"}`}
              >
                Khóa {freezeRule.displayValue || freezeRule.targetValue}
              </button>
            )}
            {!f.isReadOnly && (
              <button
                type="button"
                onClick={() => onToggleFreezeField(f, val)}
                title={
                  isFreezeActive
                    ? `Đang đóng băng (${freezeRule!.displayValue || freezeRule!.targetValue}) — bấm để bỏ`
                    : isFreezePaused
                    ? "Đóng băng đang tạm dừng — bấm để bật lại"
                    : "Đóng băng trường này (Auto-Freeze)"
                }
                className={`shrink-0 w-5 h-5 rounded-full flex items-center justify-center transition cursor-pointer ${
                  isFreezeActive
                    ? dark
                      ? "text-sky-400 bg-sky-400/15"
                      : "text-sky-600 bg-sky-500/15"
                    : isFreezePaused
                    ? `${
                        dark
                          ? "bg-white/[0.06] hover:text-sky-400"
                          : "bg-slate-900/[0.07] hover:text-sky-600"
                      } ink-muted opacity-70 hover:opacity-100`
                    : `btn-ghost ink-muted ${
                        dark ? "hover:text-sky-400" : "hover:text-sky-600"
                      }`
                }`}
              >
                <Snowflake className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            {!f.isReadOnly && (
              <button
                type="button"
                onClick={handleStepDown}
                aria-label={`Giảm ${f.name}`}
                className="btn-tonal w-6 h-6 rounded-md flex items-center justify-center cursor-pointer"
              >
                <Minus className="w-2.5 h-2.5" />
              </button>
            )}
            <input
              type="text"
              inputMode="numeric"
              disabled={f.isReadOnly}
              value={displayVal}
              title={f.isReadOnly ? "Trường này bị FM27 khóa (chỉ đọc)" : undefined}
              onFocus={() => handleNumericInputFocus(f)}
              onChange={(e) => handleNumericInputChange(f, e.target.value)}
              onKeyDown={handleNumericInputKeyDown}
              onBlur={() => handleNumericInputBlur(f, val, minVal, maxVal)}
              className={`surface-well w-[58px] h-6 px-1 text-center text-[12px] font-bold tabular-nums rounded-md outline-none disabled:opacity-55 disabled:cursor-not-allowed ${
                f.isReadOnly
                  ? "ink-muted"
                  : numTone(Math.max(minVal, displayNum), minVal, maxVal, dark)
              }`}
            />
            {!f.isReadOnly && (
              <button
                type="button"
                onClick={handleStepUp}
                aria-label={`Tăng ${f.name}`}
                className="btn-tonal w-6 h-6 rounded-md flex items-center justify-center cursor-pointer"
              >
                <Plus className="w-2.5 h-2.5" />
              </button>
            )}
            {!f.isReadOnly && (
              <button
                type="button"
                onClick={() => commitFieldChange(f, String(maxVal))}
                title={`Đặt tối đa ${maxVal.toLocaleString("en-US")}`}
                className="btn-tonal h-6 px-1.5 rounded-md text-[10px] font-semibold cursor-pointer ml-0.5"
              >
                Max
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            onPointerDown={(e) => {
              if (f.isReadOnly) return;
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore synthetic pointer events
              }
              const next = computeRepScrub(e);
              scrubPreviewRef.current = { fieldId: f.id, value: next };
              setScrubPreview({ fieldId: f.id, value: next });
            }}
            onPointerMove={(e) => {
              if (f.isReadOnly || scrubPreviewRef.current?.fieldId !== f.id) return;
              if ((e.buttons & 1) === 0) return;
              const next = computeRepScrub(e);
              if (next !== scrubPreviewRef.current.value) {
                scrubPreviewRef.current = { fieldId: f.id, value: next };
                setScrubPreview({ fieldId: f.id, value: next });
              }
            }}
            onPointerUp={(e) => {
              if (f.isReadOnly || scrubPreviewRef.current?.fieldId !== f.id) return;
              const finalVal = computeRepScrub(e);
              scrubPreviewRef.current = null;
              setScrubPreview(null);
              if (String(finalVal) !== val) commitFieldChange(f, String(finalVal));
            }}
            onPointerCancel={() => {
              if (scrubPreviewRef.current?.fieldId === f.id) {
                scrubPreviewRef.current = null;
                setScrubPreview(null);
              }
            }}
            title={
              f.isReadOnly
                ? "Trường này bị FM27 khóa (chỉ đọc)"
                : `Kéo trực tiếp (${minVal.toLocaleString("en-US")}–${maxVal.toLocaleString("en-US")})`
            }
            className={`flex-1 py-1 touch-none ${
              f.isReadOnly ? "cursor-not-allowed opacity-45" : "cursor-ew-resize"
            }`}
          >
            <div className="h-1.5 rounded-full overflow-hidden surface-well">
              <div
                className={`h-full rounded-full ${
                  isScrubbing ? "" : "transition-all duration-100"
                }`}
                style={{
                  width: `${pct}%`,
                  backgroundColor: f.isReadOnly
                    ? "var(--ink-muted)"
                    : barTone(Math.max(minVal, displayNum), minVal, maxVal),
                }}
              />
            </div>
          </div>

          <span className="text-[10px] ink-muted tabular-nums shrink-0">
            {minVal.toLocaleString("en-US")}–{maxVal.toLocaleString("en-US")}
          </span>
        </div>
      </div>
    );
  };

  // =========================================================================
  // Compact Attribute Scrub Row (3-Column Inspector — Pure Tonal Depth)
  // =========================================================================
  const renderCompactAttrRow = (
    f: FieldItem,
    invertedTone = false,
    roleTier: AttrHighlightTier | null = null
  ) => {
    const val = getValue(f);
    const isDirty = drafts[f.id] !== undefined && drafts[f.id] !== f.value;
    const vaultRec = getVaultRecord(f);
    const freezeRule = getFreezeRule(f);
    const isFreezeActive = Boolean(freezeRule && freezeRule.enabled);
    const isFreezePaused = Boolean(freezeRule && !freezeRule.enabled);
    const freezeConflict = hasFreezeValueConflict(f, val, freezeRule);
    const minVal = f.min ?? (f.semanticType === "attr20" ? 1 : 0);
    const maxVal = f.max ?? 20;
    const step = Math.max(1, f.step ?? 1);
    const parsed = parseInt(val || "0", 10);
    const safeNum = Number.isNaN(parsed) ? minVal : parsed;
    const isScrubbing = scrubPreview?.fieldId === f.id;
    const displayNum = isScrubbing ? scrubPreview.value : safeNum;
    const displayVal = isScrubbing ? String(scrubPreview.value) : val;
    const span = Math.max(1, maxVal - minVal);
    const pct = Math.max(0, Math.min(100, ((displayNum - minVal) / span) * 100));

    const computeScrubValue = (e: React.PointerEvent<HTMLDivElement>): number => {
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return safeNum;
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const raw = minVal + ratio * (maxVal - minVal);
      const snapped = minVal + Math.round((raw - minVal) / step) * step;
      return Math.max(minVal, Math.min(maxVal, snapped));
    };

    const roleToneClass =
      roleTier === "key"
        ? "attr-role-key"
        : roleTier === "preferable"
        ? "attr-role-pref"
        : "";
    const roleHintText =
      roleTier && activeRoleProfile
        ? roleTier === "key"
          ? `Chỉ số CHÍNH cho vai trò ${activeRoleProfile.code} · ${activeRoleProfile.nameVi}`
          : `Chỉ số PHỤ (khuyên dùng) cho vai trò ${activeRoleProfile.code} · ${activeRoleProfile.nameVi}`
        : "";

    return (
      <div
        key={f.id}
        title={
          f.isReadOnly
            ? "Trường này bị FM27 khóa (chỉ đọc)"
            : roleHintText || undefined
        }
        className={`group row-zebra row-interactive rounded-lg flex items-center gap-2 px-1.5 py-1 min-h-[26px] transition-colors ${roleToneClass} ${
          isDirty ? "field-dirty" : vaultRec ? "field-vault-modified" : ""
        } ${f.isReadOnly ? "opacity-70" : ""}`}
      >
        {/* Name + Role Tier Dot + Vault Original + Freeze Conflict / Subtle Hover Freeze */}
        <div className="flex items-center gap-1 w-[108px] xl:w-[134px] shrink-0 min-w-0">
          {roleTier && (
            <span
              title={roleHintText}
              className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                roleTier === "key"
                  ? dark
                    ? "bg-emerald-400"
                    : "bg-emerald-500"
                  : dark
                  ? "bg-sky-400"
                  : "bg-sky-500"
              }`}
            />
          )}
          <span
            className={`text-[12px] truncate ${
              roleTier === "key" ? "font-semibold" : "font-medium"
            } ${
              f.isReadOnly
                ? "ink-secondary"
                : roleTier === "key"
                ? dark
                  ? "text-emerald-200"
                  : "text-emerald-900"
                : roleTier === "preferable"
                ? dark
                  ? "text-sky-200"
                  : "text-sky-900"
                : "ink-primary"
            }`}
            title={
              f.isReadOnly
                ? `${f.name} — Trường này bị FM27 khóa (chỉ đọc)`
                : `${f.name}${roleHintText ? ` — ${roleHintText}` : ""}${
                    f.path ? ` (${cleanPathLabel(f.path)})` : ""
                  }`
            }
          >
            {f.name}
          </span>
          {f.isReadOnly && (
            <span
              title="Trường này bị FM27 khóa (chỉ đọc)"
              className="inline-flex items-center shrink-0 ink-muted"
            >
              <Lock className="w-2.5 h-2.5" />
            </span>
          )}
          {vaultRec && (
            <button
              type="button"
              onClick={() => onRestoreField(vaultRec)}
              title={`Khôi phục giá trị gốc (${
                vaultRec.originalDisplay ||
                formatFieldDisplay(f, vaultRec.originalValue, currencySymbol)
              })`}
              className="shrink-0 inline-flex items-center px-1 py-0.5 rounded-full bg-accent-soft text-accent text-[9px] font-semibold leading-none cursor-pointer hover:brightness-110 transition"
            >
              {vaultRec.originalValue}
            </button>
          )}
          {freezeRule && freezeConflict && (
            <button
              type="button"
              onClick={() => {
                if (onUpdateFreezeTarget) {
                  onUpdateFreezeTarget(
                    freezeRule.id,
                    val,
                    formatFieldDisplay(f, val, currencySymbol)
                  );
                }
              }}
              title={
                onUpdateFreezeTarget
                  ? `Đang khóa ở ${freezeRule.displayValue || freezeRule.targetValue}, khác giá trị hiện tại (${val}) — bấm để đồng bộ mục tiêu khóa`
                  : `Đang khóa ở ${freezeRule.displayValue || freezeRule.targetValue} — lưu thay đổi sẽ đồng bộ mục tiêu khóa`
              }
              className={`shrink-0 px-1 py-0.5 rounded-full text-[9px] font-bold leading-none tabular-nums transition max-w-[64px] truncate ${
                dark
                  ? "bg-amber-500/18 text-amber-300 hover:bg-amber-500/28"
                  : "bg-amber-500/18 text-amber-800 hover:bg-amber-500/28"
              } ${onUpdateFreezeTarget ? "cursor-pointer" : "cursor-default"}`}
            >
              Khóa {freezeRule.displayValue || freezeRule.targetValue}
            </button>
          )}
          {!f.isReadOnly && (
            <button
              type="button"
              onClick={() => onToggleFreezeField(f, val)}
              title={
                isFreezeActive
                  ? `Đang đóng băng ở ${freezeRule!.displayValue || freezeRule!.targetValue} (bấm để bỏ)`
                  : isFreezePaused
                  ? "Đóng băng đang tạm dừng — bấm để bật lại"
                  : "Đóng băng chỉ số này (Auto-Freeze)"
              }
              className={`shrink-0 w-4 h-4 rounded-full items-center justify-center transition cursor-pointer ${
                isFreezeActive
                  ? dark
                    ? "flex text-sky-400 bg-sky-400/15"
                    : "flex text-sky-600 bg-sky-500/15"
                  : isFreezePaused
                  ? `flex ${
                      dark
                        ? "bg-white/[0.06] hover:text-sky-400"
                        : "bg-slate-900/[0.07] hover:text-sky-600"
                    } ink-muted opacity-70 hover:opacity-100`
                  : `hidden group-hover:flex ink-muted ${
                      dark ? "hover:text-sky-400" : "hover:text-sky-600"
                    }`
              }`}
            >
              <Snowflake className="w-2.5 h-2.5" />
            </button>
          )}
        </div>

        {/* Interactive Click-or-Drag Slim Scrub Bar */}
        <div
          onPointerDown={(e) => {
            if (f.isReadOnly) return;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // Ignore synthetic pointer events
            }
            const next = computeScrubValue(e);
            scrubPreviewRef.current = { fieldId: f.id, value: next };
            setScrubPreview({ fieldId: f.id, value: next });
          }}
          onPointerMove={(e) => {
            if (f.isReadOnly || scrubPreviewRef.current?.fieldId !== f.id) return;
            if ((e.buttons & 1) === 0) return;
            const next = computeScrubValue(e);
            if (next !== scrubPreviewRef.current.value) {
              scrubPreviewRef.current = { fieldId: f.id, value: next };
              setScrubPreview({ fieldId: f.id, value: next });
            }
          }}
          onPointerUp={(e) => {
            if (f.isReadOnly || scrubPreviewRef.current?.fieldId !== f.id) return;
            const finalVal = computeScrubValue(e);
            scrubPreviewRef.current = null;
            setScrubPreview(null);
            if (String(finalVal) !== val) commitFieldChange(f, String(finalVal));
          }}
          onPointerCancel={() => {
            if (scrubPreviewRef.current?.fieldId === f.id) {
              scrubPreviewRef.current = null;
              setScrubPreview(null);
            }
          }}
          title={
            f.isReadOnly
              ? "Trường này bị FM27 khóa (chỉ đọc)"
              : invertedTone
              ? `Bấm hoặc kéo trực tiếp (${minVal}–${maxVal} · càng thấp càng tốt)`
              : `Bấm hoặc kéo trực tiếp (${minVal}–${maxVal})`
          }
          className={`flex-1 min-w-[36px] py-1.5 touch-none ${
            f.isReadOnly ? "cursor-not-allowed opacity-40" : "cursor-ew-resize"
          }`}
        >
          <div className="h-1.5 rounded-full overflow-hidden surface-well">
            <div
              className={`h-full rounded-full ${
                isScrubbing ? "" : "transition-all duration-100"
              }`}
              style={{
                width: `${pct}%`,
                backgroundColor: f.isReadOnly
                  ? "var(--ink-muted)"
                  : invertedTone
                  ? invertedBarTone(displayNum)
                  : barTone(displayNum, minVal, maxVal),
              }}
            />
          </div>
        </div>

        {/* Tactile Hover Steppers + Crisp Right-Aligned Value Input */}
        <div className="flex items-center gap-0.5 shrink-0">
          {!f.isReadOnly && (
            <button
              type="button"
              onClick={() =>
                commitFieldChange(f, String(Math.max(minVal, safeNum - step)))
              }
              aria-label={`Giảm ${f.name}`}
              className="btn-ghost w-4 h-4 rounded-[5px] flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition cursor-pointer"
            >
              <Minus className="w-2.5 h-2.5" />
            </button>
          )}
          <input
            type="text"
            inputMode="numeric"
            disabled={f.isReadOnly}
            value={displayVal}
            title={f.isReadOnly ? "Trường này bị FM27 khóa (chỉ đọc)" : undefined}
            onFocus={() => handleNumericInputFocus(f)}
            onChange={(e) => handleNumericInputChange(f, e.target.value)}
            onKeyDown={handleNumericInputKeyDown}
            onBlur={() => handleNumericInputBlur(f, val, minVal, maxVal)}
            className={`w-7 h-5 text-right pr-0.5 focus:text-center focus:pr-0 text-[12px] font-bold tabular-nums rounded-[5px] bg-transparent outline-none focus:bg-[var(--bg-well)] transition ${
              f.isReadOnly
                ? "ink-muted"
                : invertedTone
                ? invertedNumTone(displayNum, dark)
                : numTone(displayNum, minVal, maxVal, dark)
            } disabled:opacity-65 disabled:cursor-not-allowed`}
          />
          {!f.isReadOnly && (
            <button
              type="button"
              onClick={() =>
                commitFieldChange(f, String(Math.min(maxVal, safeNum + step)))
              }
              aria-label={`Tăng ${f.name}`}
              className="btn-ghost w-4 h-4 rounded-[5px] flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition cursor-pointer"
            >
              <Plus className="w-2.5 h-2.5" />
            </button>
          )}
        </div>
      </div>
    );
  };

  // =========================================================================
  // Shared Card Header Metadata (Optional Toggle + Vault + Freeze Conflict/Toggle)
  // =========================================================================
  const renderCardBadges = (
    f: FieldItem,
    val: string,
    vaultRec?: VaultRecord,
    freezeRule?: FreezeRule
  ) => {
    const sk = f.stableKey;
    const cachedMeta = fieldMetaCache.get(sk);
    const isOptionalField = Boolean(f.isOptional || cachedMeta?.isOptional);
    const isOptionalTicked =
      optionalTickedOverride[sk] ??
      f.isOptionalFieldTicked ??
      cachedMeta?.isOptionalFieldTicked ??
      true;
    const isFreezeActive = Boolean(freezeRule && freezeRule.enabled);
    const isFreezePaused = Boolean(freezeRule && !freezeRule.enabled);
    const freezeConflict = hasFreezeValueConflict(f, val, freezeRule);

    return (
      <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
        {isOptionalField && onToggleOptionalField && !f.isReadOnly && (
          <button
            type="button"
            disabled={!connected || togglingOptionalKey === sk}
            onClick={() => handleToggleOptionalClick(f, isOptionalTicked)}
            title={
              !connected
                ? "Chưa kết nối FM27"
                : isOptionalTicked
                ? "Trường tùy chọn đang bật — bấm để tắt"
                : "Trường tùy chọn đang tắt — bấm để bật"
            }
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
              isOptionalTicked
                ? "bg-accent-soft text-accent"
                : "surface-elevated ink-muted hover:text-[var(--ink-primary)]"
            }`}
          >
            {togglingOptionalKey === sk ? (
              <Loader2 className="w-2.5 h-2.5 animate-spin" />
            ) : (
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isOptionalTicked ? "bg-accent" : "bg-current opacity-50"
                }`}
              />
            )}
            <span>{isOptionalTicked ? "Bật mục" : "Đang tắt"}</span>
          </button>
        )}
        {vaultRec && (
          <button
            type="button"
            onClick={() => onRestoreField(vaultRec)}
            title="Khôi phục giá trị gốc trong Vault"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-semibold cursor-pointer hover:brightness-110 transition max-w-[140px]"
          >
            <RotateCcw className="w-2.5 h-2.5 shrink-0" />
            <span className="truncate">
              Gốc:{" "}
              {vaultRec.originalDisplay ||
                formatFieldDisplay(f, vaultRec.originalValue, currencySymbol)}
            </span>
          </button>
        )}
        {freezeRule && freezeConflict && (
          <button
            type="button"
            onClick={() => {
              if (onUpdateFreezeTarget) {
                onUpdateFreezeTarget(
                  freezeRule.id,
                  val,
                  formatFieldDisplay(f, val, currencySymbol)
                );
              }
            }}
            title={
              onUpdateFreezeTarget
                ? `Đang khóa ở ${freezeRule.displayValue || freezeRule.targetValue}, khác giá trị hiện tại (${formatFieldDisplay(
                    f,
                    val,
                    currencySymbol
                  )}) — bấm để đồng bộ mục tiêu khóa`
                : `Đang khóa ở ${freezeRule.displayValue || freezeRule.targetValue} — lưu thay đổi sẽ tự đồng bộ mục tiêu khóa`
            }
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold tabular-nums max-w-[130px] transition ${
              dark
                ? "bg-amber-500/18 text-amber-300 hover:bg-amber-500/28"
                : "bg-amber-500/18 text-amber-800 hover:bg-amber-500/28"
            } ${onUpdateFreezeTarget ? "cursor-pointer" : "cursor-default"}`}
          >
            <AlertTriangle className="w-2.5 h-2.5 shrink-0" />
            <span className="truncate">
              Khóa {freezeRule.displayValue || freezeRule.targetValue}
            </span>
          </button>
        )}
        {!f.isReadOnly && (
          <button
            type="button"
            onClick={() => onToggleFreezeField(f, val)}
            title={
              isFreezeActive
                ? `Đang đóng băng (${freezeRule!.displayValue || freezeRule!.targetValue}) — bấm để bỏ`
                : isFreezePaused
                ? "Đóng băng đang tạm dừng — bấm để bật lại"
                : "Đóng băng trường này (Auto-Freeze)"
            }
            className={`w-6 h-6 rounded-full flex items-center justify-center transition cursor-pointer ${
              isFreezeActive
                ? dark
                  ? "text-sky-400 bg-sky-400/15"
                  : "text-sky-600 bg-sky-500/15"
                : isFreezePaused
                ? `${
                    dark
                      ? "bg-white/[0.06] hover:text-sky-400"
                      : "bg-slate-900/[0.07] hover:text-sky-600"
                  } ink-muted opacity-70 hover:opacity-100`
                : `btn-ghost ink-muted ${
                    dark ? "hover:text-sky-400" : "hover:text-sky-600"
                  }`
            }`}
          >
            <Snowflake className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  };

  // =========================================================================
  // Ultra-Compact Tonal Field Rows (Pure No-Border Inspector Density)
  // =========================================================================
  const renderGeneralFieldCard = (f: FieldItem) => {
    const val = getValue(f);
    const isDirty = drafts[f.id] !== undefined && drafts[f.id] !== f.value;
    const vaultRec = getVaultRecord(f);
    const freezeRule = getFreezeRule(f);
    const sem = f.semanticType;
    const showPathHint = isSearching;
    const pathLabel = showPathHint ? cleanPathLabel(f.path) : "";

    const rowTone = `rounded-lg transition-colors min-w-0 ${
      isDirty
        ? "field-dirty"
        : vaultRec
        ? "field-vault-modified bg-[var(--bg-row-alt)] hover:bg-[var(--bg-row-hover)]"
        : "bg-[var(--bg-row-alt)] hover:bg-[var(--bg-row-hover)]"
    }`;

    // 1. CURRENCY Compact Row
    if (sem === "currency") {
      const parsed = parseInt(val || "0", 10);
      const safeNum = Number.isNaN(parsed) ? 0 : parsed;
      const isBalanceField = /\b(so du|balance)\b/i.test(normalizeSearch(f.name));
      const minVal = f.min ?? (isBalanceField ? -2_000_000_000 : 0);
      const maxVal = f.max ?? 2_000_000_000;
      const isTicketCurrency = maxVal <= 100_000;
      const isBonusCurrency = !isTicketCurrency && maxVal <= 5_000_000;
      const isScoutingCurrency =
        !isTicketCurrency && !isBonusCurrency && maxVal <= 50_000_000;

      const quickChips = isTicketCurrency
        ? [
            { label: `+${currencySymbol}10`, v: Math.min(maxVal, safeNum + 10) },
            { label: `+${currencySymbol}50`, v: Math.min(maxVal, safeNum + 50) },
            { label: `+${currencySymbol}100`, v: Math.min(maxVal, safeNum + 100) },
            { label: `${currencySymbol}0`, v: Math.max(minVal, 0) },
          ]
        : isBonusCurrency
        ? [
            { label: `−5K`, v: Math.max(minVal, safeNum - 5_000) },
            { label: `+5K`, v: Math.min(maxVal, safeNum + 5_000) },
            { label: `+25K`, v: Math.min(maxVal, safeNum + 25_000) },
            { label: `+50K`, v: Math.min(maxVal, safeNum + 50_000) },
          ]
        : isScoutingCurrency
        ? [
            { label: `−100K`, v: Math.max(minVal, safeNum - 100_000) },
            { label: `+500K`, v: Math.min(maxVal, safeNum + 500_000) },
            { label: `+1M`, v: Math.min(maxVal, safeNum + 1_000_000) },
            { label: `+5M`, v: Math.min(maxVal, safeNum + 5_000_000) },
          ]
        : [
            { label: `+10M`, v: Math.min(maxVal, safeNum + 10_000_000) },
            { label: `+50M`, v: Math.min(maxVal, safeNum + 50_000_000) },
            { label: `+100M`, v: Math.min(maxVal, safeNum + 100_000_000) },
            { label: `${currencySymbol}1B`, v: Math.min(maxVal, 1_000_000_000) },
          ];

      return (
        <div key={f.id} className={`${rowTone} px-2.5 py-1.5 space-y-1.5`}>
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <span
                className="text-[12px] font-medium ink-primary truncate"
                title={pathLabel ? `${f.name} · ${pathLabel}` : f.name}
              >
                {f.name}
              </span>
              {f.isReadOnly && (
                <span
                  title="Trường này bị FM27 khóa (chỉ đọc)"
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
                >
                  <Lock className="w-2.5 h-2.5 shrink-0" />
                  <span>Chỉ đọc</span>
                </span>
              )}
              <span className="text-[11.5px] font-bold tabular-nums text-accent shrink-0">
                {formatMoney(safeNum, currencySymbol)}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <MoneyInput
                disabled={f.isReadOnly}
                value={val}
                allowNegative={minVal < 0 || val.startsWith("-")}
                onFocus={() => handleNumericInputFocus(f)}
                onValueChange={(raw) => handleNumericInputChange(f, raw)}
                onKeyDown={handleNumericInputKeyDown}
                onBlur={() => handleNumericInputBlur(f, val, minVal, maxVal)}
                className="surface-well w-36 h-6.5 px-2 rounded-md text-[12px] font-mono-code font-semibold ink-primary outline-none disabled:opacity-55"
              />
              {renderCardBadges(f, val, vaultRec, freezeRule)}
            </div>
          </div>

          {!f.isReadOnly && (
            <div className="flex items-center justify-end gap-1 flex-wrap">
              {quickChips.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => commitFieldChange(f, String(chip.v))}
                  className="btn-tonal h-5.5 px-2 rounded-md text-[10.5px] font-semibold whitespace-nowrap cursor-pointer"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    // 2. WAGE Compact Row
    if (sem === "wage") {
      const parsed = parseInt(val || "0", 10);
      const safeNum = Number.isNaN(parsed) ? 0 : parsed;
      const minVal = f.min ?? 0;
      const maxVal = f.max ?? 50_000_000;
      const isClubWageBudget = (f.step ?? 0) >= 50_000;

      const wageChips = isClubWageBudget
        ? [
            { label: `−500K`, v: Math.max(minVal, safeNum - 500_000) },
            { label: `+500K`, v: Math.min(maxVal, safeNum + 500_000) },
            { label: `+1M`, v: Math.min(maxVal, safeNum + 1_000_000) },
            { label: `+5M`, v: Math.min(maxVal, safeNum + 5_000_000) },
          ]
        : [
            { label: `−10K`, v: Math.max(minVal, safeNum - 10_000) },
            { label: `+10K`, v: Math.min(maxVal, safeNum + 10_000) },
            { label: `+50K`, v: Math.min(maxVal, safeNum + 50_000) },
            { label: `+100K`, v: Math.min(maxVal, safeNum + 100_000) },
          ];

      return (
        <div key={f.id} className={`${rowTone} px-2.5 py-1.5 space-y-1.5`}>
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <span
                className="text-[12px] font-medium ink-primary truncate"
                title={pathLabel ? `${f.name} · ${pathLabel}` : f.name}
              >
                {f.name}
              </span>
              {f.isReadOnly && (
                <span
                  title="Trường này bị FM27 khóa (chỉ đọc)"
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
                >
                  <Lock className="w-2.5 h-2.5 shrink-0" />
                  <span>Chỉ đọc</span>
                </span>
              )}
              <span className="text-[11.5px] font-bold tabular-nums text-accent shrink-0">
                {formatMoney(safeNum, currencySymbol)}
                <span className="text-[10px] font-normal ink-muted">/w</span>
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <MoneyInput
                disabled={f.isReadOnly}
                value={val}
                allowNegative={minVal < 0 || val.startsWith("-")}
                onFocus={() => handleNumericInputFocus(f)}
                onValueChange={(raw) => handleNumericInputChange(f, raw)}
                onKeyDown={handleNumericInputKeyDown}
                onBlur={() => handleNumericInputBlur(f, val, minVal, maxVal)}
                className="surface-well w-36 h-6.5 px-2 rounded-md text-[12px] font-mono-code font-semibold ink-primary outline-none disabled:opacity-55"
              />
              {renderCardBadges(f, val, vaultRec, freezeRule)}
            </div>
          </div>

          {!f.isReadOnly && (
            <div className="flex items-center justify-end gap-1 flex-wrap">
              {wageChips.map((chip) => (
                <button
                  key={chip.label}
                  type="button"
                  onClick={() => commitFieldChange(f, String(chip.v))}
                  className="btn-tonal h-5.5 px-2 rounded-md text-[10.5px] font-semibold whitespace-nowrap cursor-pointer"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}
        </div>
      );
    }

    // 3. FITNESS 10K Compact Row
    if (sem === "fitness10k") {
      const isDragging = sliderDrag?.fieldId === f.id;
      const displayRaw = isDragging ? sliderDrag.value : val;
      const parsed = parseInt(displayRaw || "0", 10);
      const safeNum = Number.isNaN(parsed) ? 0 : parsed;
      const minVal = f.min ?? 0;
      const maxVal = f.max ?? 10000;
      const pct = Math.max(0, Math.min(100, Math.round((safeNum / maxVal) * 100)));

      return (
        <div
          key={f.id}
          title={f.isReadOnly ? "Trường này bị FM27 khóa (chỉ đọc)" : undefined}
          className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex items-center justify-between gap-2 ${
            f.isReadOnly ? "opacity-75" : ""
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className="text-[12px] font-medium ink-primary truncate" title={f.name}>
              {f.name}
            </span>
            {f.isReadOnly && (
              <span
                title="Trường này bị FM27 khóa (chỉ đọc)"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
              >
                <Lock className="w-2.5 h-2.5 shrink-0" />
                <span>Chỉ đọc</span>
              </span>
            )}
            <span
              className={`text-[11.5px] font-bold tabular-nums shrink-0 ${
                f.isReadOnly ? "ink-muted" : numTone(safeNum, minVal, maxVal, dark)
              }`}
            >
              {pct}%
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!f.isReadOnly && (
              <input
                type="range"
                min={minVal}
                max={maxVal}
                step={100}
                value={Math.max(minVal, Math.min(maxVal, safeNum))}
                onChange={(e) => {
                  sliderDragRef.current = { field: f, value: e.target.value };
                  setSliderDrag({ fieldId: f.id, value: e.target.value });
                }}
                onPointerUp={() => commitSliderDragRef.current()}
                onMouseUp={() => commitSliderDragRef.current()}
                onTouchEnd={() => commitSliderDragRef.current()}
                onKeyUp={() => commitSliderDragRef.current()}
                onBlur={() => commitSliderDragRef.current()}
                className="studio-slider w-20 hidden sm:block"
              />
            )}
            <input
              type="text"
              inputMode="numeric"
              disabled={f.isReadOnly}
              value={displayRaw}
              title={
                f.isReadOnly
                  ? "Trường này bị FM27 khóa (chỉ đọc)"
                  : "Thang 0–10,000"
              }
              onFocus={() => handleNumericInputFocus(f)}
              onChange={(e) => handleNumericInputChange(f, e.target.value)}
              onKeyDown={handleNumericInputKeyDown}
              onBlur={() => handleNumericInputBlur(f, val, minVal, maxVal)}
              className="surface-well w-16 h-6.5 px-1.5 text-center rounded-md text-[12px] font-bold tabular-nums ink-primary outline-none disabled:opacity-55 disabled:cursor-not-allowed"
            />
            {!f.isReadOnly && (
              <button
                type="button"
                onClick={() => commitFieldChange(f, String(maxVal))}
                className="btn-primary h-6.5 px-2 rounded-md text-[10.5px] cursor-pointer"
              >
                100%
              </button>
            )}
            {renderCardBadges(f, val, vaultRec, freezeRule)}
          </div>
        </div>
      );
    }

    // 4. FATIGUE Compact Row
    if (sem === "fatigue") {
      const isDragging = sliderDrag?.fieldId === f.id;
      const displayRaw = isDragging ? sliderDrag.value : val;
      const parsed = parseInt(displayRaw || "0", 10);
      const safeNum = Number.isNaN(parsed) ? 0 : parsed;
      const minVal = f.min ?? -1000;
      const maxVal = f.max ?? 10000;
      const sliderMax = Math.max(1500, Math.min(maxVal, safeNum > 1500 ? maxVal : 1500));
      const fTone = fatigueTone(safeNum, dark);

      return (
        <div
          key={f.id}
          title={f.isReadOnly ? "Trường này bị FM27 khóa (chỉ đọc)" : undefined}
          className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex items-center justify-between gap-2 ${
            f.isReadOnly ? "opacity-75" : ""
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className="text-[12px] font-medium ink-primary truncate" title={f.name}>
              {f.name}
            </span>
            {f.isReadOnly && (
              <span
                title="Trường này bị FM27 khóa (chỉ đọc)"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
              >
                <Lock className="w-2.5 h-2.5 shrink-0" />
                <span>Chỉ đọc</span>
              </span>
            )}
            <span
              className={`px-1.5 py-0.5 rounded-md surface-elevated text-[10px] font-semibold shrink-0 ${fTone.text}`}
            >
              {fTone.label}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!f.isReadOnly && (
              <input
                type="range"
                min={minVal}
                max={sliderMax}
                step={50}
                value={Math.max(minVal, Math.min(sliderMax, safeNum))}
                onChange={(e) => {
                  sliderDragRef.current = { field: f, value: e.target.value };
                  setSliderDrag({ fieldId: f.id, value: e.target.value });
                }}
                onPointerUp={() => commitSliderDragRef.current()}
                onMouseUp={() => commitSliderDragRef.current()}
                onTouchEnd={() => commitSliderDragRef.current()}
                onKeyUp={() => commitSliderDragRef.current()}
                onBlur={() => commitSliderDragRef.current()}
                className="studio-slider w-20 hidden sm:block"
              />
            )}
            <input
              type="text"
              inputMode="numeric"
              disabled={f.isReadOnly}
              value={displayRaw}
              title={
                f.isReadOnly
                  ? "Trường này bị FM27 khóa (chỉ đọc)"
                  : "Càng thấp càng khỏe (-1000..10000)"
              }
              onFocus={() => handleNumericInputFocus(f)}
              onChange={(e) => handleNumericInputChange(f, e.target.value)}
              onKeyDown={handleNumericInputKeyDown}
              onBlur={() => handleNumericInputBlur(f, val, minVal, maxVal)}
              className={`surface-well w-14 h-6.5 px-1.5 text-center rounded-md text-[12px] font-bold tabular-nums outline-none disabled:opacity-55 disabled:cursor-not-allowed ${
                f.isReadOnly ? "ink-muted" : fTone.text
              }`}
            />
            {!f.isReadOnly && (
              <button
                type="button"
                onClick={() => commitFieldChange(f, "0")}
                title="Đặt về 0 (Khỏe hẳn)"
                className="btn-primary h-6.5 px-2 rounded-md text-[10.5px] cursor-pointer"
              >
                0
              </button>
            )}
            {renderCardBadges(f, val, vaultRec, freezeRule)}
          </div>
        </div>
      );
    }

    // 5. ENUM Compact Row (Single-Line Trigger + Expandable Searchable Dropdown)
    if (sem === "enum" || f.kind === "enum") {
      const sk = f.stableKey;
      const trimmedVal = val.trim();
      const parsed = parseInt(trimmedVal, 10);
      const hasParsedNum = trimmedVal !== "" && !Number.isNaN(parsed);
      const safeNum = hasParsedNum ? parsed : 0;
      const minVal = f.min ?? 0;
      const isEnumDirty = val !== f.value;
      const enumBaseline = enumBaselineRef.current.get(`${entity.refKey}::${sk}`);
      const isStaleDisplay = Boolean(
        enumBaseline &&
          f.value !== enumBaseline.value &&
          f.displayValue === enumBaseline.displayValue
      );
      const cachedMeta = fieldMetaCache.get(sk);
      const metaError = fieldMetaError[sk];
      const cachedOptions: FieldOption[] = cachedMeta?.options ?? [];
      const matchedCachedOption = cachedOptions.find(
        (opt) => opt.value.trim() === trimmedVal
      );
      const hasFreshDisplay =
        !isEnumDirty &&
        !isStaleDisplay &&
        Boolean(f.displayValue) &&
        f.displayValue !== val;
      const enumLabel = matchedCachedOption
        ? matchedCachedOption.label
        : hasFreshDisplay
        ? f.displayValue
        : isEnumDirty || isStaleDisplay
        ? hasParsedNum
          ? `Đã đổi → #${safeNum}`
          : "Đang nhập..."
        : `ID #${safeNum}`;

      const isDropdownOpen = openEnumKey === sk;
      const isLoadingOptions = loadingMetaKey === sk;
      const filteredOptions = isDropdownOpen
        ? cachedOptions.filter((opt) =>
            matchesQuery(`${opt.label} ${opt.value}`, enumSearch)
          )
        : [];

      return (
        <div
          key={f.id}
          className={`${rowTone} px-2.5 py-1.5 space-y-1.5 ${
            isDropdownOpen ? "lg:col-span-2" : ""
          }`}
        >
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <span
                className="text-[12px] font-medium ink-primary truncate"
                title={pathLabel ? `${f.name} · ${pathLabel}` : f.name}
              >
                {f.name}
              </span>
              {f.isReadOnly && (
                <span
                  title="Trường này bị FM27 khóa (chỉ đọc)"
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
                >
                  <Lock className="w-2.5 h-2.5 shrink-0" />
                  <span>Chỉ đọc</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {!f.isReadOnly && onLoadFieldMeta ? (
                <button
                  type="button"
                  disabled={!connected}
                  title={!connected ? "Chưa kết nối FM27" : `${enumLabel} — bấm để chọn từ danh sách`}
                  onClick={() => handleToggleEnumDropdown(f)}
                  className={`inline-flex items-center gap-1 h-6.5 px-2 rounded-md text-[11px] font-semibold transition cursor-pointer max-w-[168px] disabled:opacity-45 disabled:cursor-not-allowed ${
                    isDropdownOpen
                      ? "bg-accent-soft text-accent"
                      : "bg-accent-soft text-accent hover:brightness-110"
                  }`}
                >
                  {isLoadingOptions ? (
                    <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                  ) : (
                    <ListFilter className="w-3 h-3 shrink-0 opacity-80" />
                  )}
                  <span className="truncate">{enumLabel}</span>
                  <ChevronDown
                    className={`w-3 h-3 shrink-0 transition-transform ${
                      isDropdownOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>
              ) : (
                <span
                  className="px-2 py-0.5 rounded-md text-[11px] font-semibold bg-accent-soft text-accent truncate max-w-[150px]"
                  title={enumLabel}
                >
                  {enumLabel}
                </span>
              )}

              <div className="flex items-center gap-0.5">
                {!f.isReadOnly && (
                  <button
                    type="button"
                    onClick={() =>
                      commitFieldChange(f, String(Math.max(minVal, safeNum - 1)))
                    }
                    className="btn-tonal w-6 h-6.5 rounded-md flex items-center justify-center cursor-pointer"
                  >
                    <Minus className="w-2.5 h-2.5" />
                  </button>
                )}
                <input
                  type="text"
                  inputMode="numeric"
                  disabled={f.isReadOnly}
                  value={val}
                  onFocus={() => handleNumericInputFocus(f)}
                  onChange={(e) => handleNumericInputChange(f, e.target.value)}
                  onKeyDown={handleNumericInputKeyDown}
                  onBlur={() => handleNumericInputBlur(f, val, minVal, f.max)}
                  className="surface-well w-10 h-6.5 text-center text-[11.5px] font-bold tabular-nums rounded-md ink-primary outline-none disabled:opacity-55"
                />
                {!f.isReadOnly && (
                  <button
                    type="button"
                    onClick={() =>
                      commitFieldChange(
                        f,
                        String(f.max !== undefined ? Math.min(f.max, safeNum + 1) : safeNum + 1)
                      )
                    }
                    className="btn-tonal w-6 h-6.5 rounded-md flex items-center justify-center cursor-pointer"
                  >
                    <Plus className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>

              {renderCardBadges(f, val, vaultRec, freezeRule)}
            </div>
          </div>

          {isDropdownOpen && (
            <div className="surface-well rounded-xl p-2 space-y-1.5 animate-enter">
              {isLoadingOptions ? (
                <div className="flex items-center justify-center gap-2 py-3 text-[11.5px] ink-muted">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                  <span>Đang tải danh sách lựa chọn từ FM27...</span>
                </div>
              ) : metaError ? (
                <div className="py-2 px-2 text-center space-y-1.5">
                  <div
                    className={`text-[11.5px] font-medium ${
                      dark ? "text-rose-400" : "text-rose-600"
                    }`}
                  >
                    {metaError}
                  </div>
                  <button
                    type="button"
                    disabled={!connected}
                    onClick={() => void loadFieldMetaForField(f)}
                    className="btn-tonal inline-flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11.5px] font-semibold cursor-pointer disabled:opacity-45"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Thử lại</span>
                  </button>
                </div>
              ) : cachedOptions.length === 0 ? (
                <div className="py-2 px-2 text-center text-[11.5px] ink-muted">
                  Không có danh sách chọn — dùng nút − / + hoặc nhập số
                </div>
              ) : (
                <>
                  <div className="surface-card flex items-center gap-1.5 h-7.5 px-2.5 rounded-lg">
                    <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                    <input
                      type="text"
                      value={enumSearch}
                      onChange={(e) => setEnumSearch(e.target.value)}
                      placeholder={`Tìm trong ${cachedOptions.length} lựa chọn...`}
                      className="flex-1 bg-transparent outline-none text-[11.5px] ink-primary placeholder:text-[var(--ink-muted)] min-w-0"
                    />
                    {enumSearch && (
                      <button
                        type="button"
                        onClick={() => setEnumSearch("")}
                        className="btn-ghost w-5 h-5 rounded-full flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>

                  <div className="max-h-[180px] overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-0.5 pr-0.5">
                    {filteredOptions.length === 0 ? (
                      <div className="col-span-full py-2.5 text-center text-[11.5px] ink-muted">
                        Không có mục nào khớp &ldquo;{enumSearch}&rdquo;
                      </div>
                    ) : (
                      filteredOptions.map((opt) => {
                        const isSelected = opt.value.trim() === trimmedVal;
                        return (
                          <button
                            key={`${opt.value}-${opt.label}`}
                            type="button"
                            onClick={() => {
                              commitFieldChange(f, opt.value);
                              setOpenEnumKey(null);
                              setEnumSearch("");
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-md text-left text-[11.5px] transition cursor-pointer ${
                              isSelected
                                ? "bg-accent-soft text-accent font-semibold"
                                : "row-interactive ink-primary"
                            }`}
                          >
                            <span className="truncate">{opt.label}</span>
                            <span className="inline-flex items-center gap-1 shrink-0 text-[10px] font-mono-code tabular-nums ink-muted">
                              <span>#{opt.value}</span>
                              {isSelected && <Check className="w-3 h-3 text-accent" />}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      );
    }

    // 6. MEASUREMENT Compact Row (Height cm / Weight kg / Pitch m)
    if (sem === "measurement") {
      const isDragging = sliderDrag?.fieldId === f.id;
      const displayRaw = isDragging ? sliderDrag.value : val;
      const parsed = parseInt(displayRaw || "0", 10);
      const safeNum = Number.isNaN(parsed) ? 0 : parsed;
      const minVal = f.min ?? 40;
      const maxVal = f.max ?? 230;
      const unit = f.unit || "cm";

      return (
        <div
          key={f.id}
          className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex items-center justify-between gap-2`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span
              className="text-[12px] font-medium ink-primary truncate"
              title={`${f.name} (${minVal}–${maxVal} ${unit})`}
            >
              {f.name}
            </span>
            {f.isReadOnly && (
                <span
                  title="Trường này bị FM27 khóa (chỉ đọc)"
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
                >
                  <Lock className="w-2.5 h-2.5 shrink-0" />
                  <span>Chỉ đọc</span>
                </span>
              )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <input
              type="range"
              min={minVal}
              max={maxVal}
              step={f.step ?? 1}
              disabled={f.isReadOnly}
              value={Math.max(minVal, Math.min(maxVal, safeNum))}
              onChange={(e) => {
                if (f.isReadOnly) return;
                sliderDragRef.current = { field: f, value: e.target.value };
                setSliderDrag({ fieldId: f.id, value: e.target.value });
              }}
              onPointerUp={() => commitSliderDragRef.current()}
              onMouseUp={() => commitSliderDragRef.current()}
              onTouchEnd={() => commitSliderDragRef.current()}
              onKeyUp={() => commitSliderDragRef.current()}
              onBlur={() => commitSliderDragRef.current()}
              className="studio-slider w-20 hidden sm:block disabled:opacity-45"
            />
            <div className="flex items-center gap-0.5">
              {!f.isReadOnly && (
                <button
                  type="button"
                  onClick={() =>
                    commitFieldChange(f, String(Math.max(minVal, safeNum - 1)))
                  }
                  className="btn-tonal w-6 h-6.5 rounded-md flex items-center justify-center cursor-pointer"
                >
                  <Minus className="w-2.5 h-2.5" />
                </button>
              )}
              <input
                type="text"
                inputMode="numeric"
                disabled={f.isReadOnly}
                value={displayRaw}
                onFocus={() => handleNumericInputFocus(f)}
                onChange={(e) => handleNumericInputChange(f, e.target.value)}
                onKeyDown={handleNumericInputKeyDown}
                onBlur={() => handleNumericInputBlur(f, val, minVal, maxVal)}
                className="surface-well w-14 h-6.5 text-center text-[12px] font-bold tabular-nums rounded-md ink-primary outline-none disabled:opacity-55"
              />
              {!f.isReadOnly && (
                <button
                  type="button"
                  onClick={() =>
                    commitFieldChange(f, String(Math.min(maxVal, safeNum + 1)))
                  }
                  className="btn-tonal w-6 h-6.5 rounded-md flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
            <span className="text-[10.5px] font-semibold text-accent w-6">{unit}</span>
            {renderCardBadges(f, val, vaultRec, freezeRule)}
          </div>
        </div>
      );
    }

    // 7. BOOLEAN Compact Row (Single-Line Toggle)
    if (sem === "boolean" || f.kind === "boolean" || f.kind === "bool") {
      const checked = normalizeBoolString(val) === "true";
      return (
        <div
          key={f.id}
          className={`${rowTone} px-2.5 py-1.5 min-h-[36px] flex items-center justify-between gap-2`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span
              className="text-[12px] font-medium ink-primary truncate"
              title={pathLabel ? `${f.name} · ${pathLabel}` : f.name}
            >
              {f.name}
            </span>
            {f.isReadOnly && (
                <span
                  title="Trường này bị FM27 khóa (chỉ đọc)"
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
                >
                  <Lock className="w-2.5 h-2.5 shrink-0" />
                  <span>Chỉ đọc</span>
                </span>
              )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              role="switch"
              aria-checked={checked}
              disabled={f.isReadOnly}
              onClick={() => {
                if (f.isReadOnly) return;
                commitFieldChange(f, checked ? "false" : "true");
              }}
              className={`w-9 h-5 rounded-full p-0.5 transition-colors duration-150 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0 ${
                checked
                  ? "bg-accent"
                  : dark
                  ? "bg-white/[0.14]"
                  : "bg-slate-900/[0.16]"
              }`}
            >
              <div
                className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                  checked ? "translate-x-4" : "translate-x-0"
                }`}
              />
            </button>
            {renderCardBadges(f, val, vaultRec, freezeRule)}
          </div>
        </div>
      );
    }

    // 8. NATIVE COLOR PICKER Compact Row
    if (f.kind === "color" || sem === "color") {
      const sk = f.stableKey;
      const rgba = parseRgba(val || f.displayValue || "");
      const resolvedHex =
        (colorPickerPreview?.fieldKey === sk ? colorPickerPreview.value : null) ??
        normalizeHexColor(val) ??
        rgba?.hex ??
        normalizeHexColor(f.displayValue) ??
        parseRgba(f.displayValue || "")?.hex ??
        null;
      const canEditColor = !f.isReadOnly && (f.kind === "color" || Boolean(resolvedHex));
      const hexInputVal =
        colorTextDrafts[sk] !== undefined
          ? colorTextDrafts[sk]
          : resolvedHex ?? val;
      const swatchInsetShadow = dark
        ? "inset 0 0 0 1px rgba(255,255,255,0.22)"
        : "inset 0 0 0 1px rgba(15,23,42,0.22)";

      const commitHexText = (rawText: string) => {
        const trimmed = rawText.trim();
        const candidate = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
        const normalized = normalizeHexColor(candidate);
        setColorTextDrafts((prev) => {
          if (!(sk in prev)) return prev;
          const next = { ...prev };
          delete next[sk];
          return next;
        });
        if (
          pendingColorCommitRef.current &&
          pendingColorCommitRef.current.field.stableKey !== sk
        ) {
          flushPendingColorCommitRef.current();
        } else if (
          pendingColorCommitRef.current &&
          pendingColorCommitRef.current.field.stableKey === sk
        ) {
          if (colorCommitTimerRef.current) {
            clearTimeout(colorCommitTimerRef.current);
            colorCommitTimerRef.current = null;
          }
          pendingColorCommitRef.current = null;
          setColorPickerPreview(null);
        }
        if (normalized && normalized !== resolvedHex) {
          commitFieldChange(f, normalized);
        }
      };

      if (!canEditColor) {
        return (
          <div
            key={f.id}
            className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex items-center justify-between gap-2`}
          >
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <Palette className="w-3.5 h-3.5 ink-muted shrink-0" />
              <span className="text-[12px] font-medium ink-primary truncate" title={f.name}>
                {f.name}
              </span>
              <Lock className="w-3 h-3 ink-muted shrink-0" />
            </div>
            {resolvedHex ? (
              <div className="inline-flex items-center gap-1.5 surface-elevated px-2 py-0.5 rounded-md shrink-0">
                <span
                  className="w-4 h-4 rounded-[4px] shrink-0"
                  style={{
                    backgroundColor: resolvedHex,
                    boxShadow: swatchInsetShadow,
                  }}
                />
                <span className="text-[11px] font-mono-code font-bold ink-primary">
                  {resolvedHex}
                </span>
              </div>
            ) : (
              <span className="text-[11.5px] ink-muted truncate max-w-[160px]">
                {f.displayValue || val || "—"}
              </span>
            )}
          </div>
        );
      }

      return (
        <div
          key={f.id}
          className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex items-center justify-between gap-2`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <Palette className="w-3.5 h-3.5 text-accent shrink-0" />
            <span className="text-[12px] font-medium ink-primary truncate" title={f.name}>
              {f.name}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className="hidden sm:flex items-center gap-1">
              {CLUB_COLOR_SWATCHES.slice(0, 6).map((sw) => {
                const isCurrent = resolvedHex === sw.hex;
                return (
                  <button
                    key={sw.hex}
                    type="button"
                    title={`${sw.name} (${sw.hex})`}
                    onClick={() => {
                      if (
                        pendingColorCommitRef.current &&
                        pendingColorCommitRef.current.field.stableKey !== sk
                      ) {
                        flushPendingColorCommitRef.current();
                      } else {
                        if (colorCommitTimerRef.current) {
                          clearTimeout(colorCommitTimerRef.current);
                          colorCommitTimerRef.current = null;
                        }
                        pendingColorCommitRef.current = null;
                        setColorPickerPreview(null);
                      }
                      setColorTextDrafts((prev) => {
                        if (!(sk in prev)) return prev;
                        const next = { ...prev };
                        delete next[sk];
                        return next;
                      });
                      commitFieldChange(f, sw.hex);
                    }}
                    style={{
                      backgroundColor: sw.hex,
                      boxShadow: isCurrent
                        ? "0 0 0 1.5px var(--accent)"
                        : swatchInsetShadow,
                    }}
                    className="w-4 h-4 rounded-[4px] shrink-0 transition-transform hover:scale-115 cursor-pointer"
                  />
                );
              })}
            </div>

            <label
              className="relative w-6 h-6 rounded-md overflow-hidden shrink-0 cursor-pointer transition-transform hover:scale-105"
              title="Mở bảng chọn màu hệ thống"
              style={{
                backgroundColor: resolvedHex ?? "#111827",
                boxShadow: swatchInsetShadow,
              }}
            >
              <input
                type="color"
                value={resolvedHex ?? "#111827"}
                onChange={(e) => {
                  const norm = normalizeHexColor(e.target.value);
                  if (!norm) return;
                  if (
                    pendingColorCommitRef.current &&
                    pendingColorCommitRef.current.field.stableKey !== sk
                  ) {
                    flushPendingColorCommitRef.current();
                  }
                  setColorPickerPreview({ fieldKey: sk, value: norm });
                  setColorTextDrafts((prev) => {
                    if (prev[sk] === undefined) return prev;
                    const next = { ...prev };
                    delete next[sk];
                    return next;
                  });
                  pendingColorCommitRef.current = { field: f, value: norm };
                  if (colorCommitTimerRef.current) {
                    clearTimeout(colorCommitTimerRef.current);
                  }
                  colorCommitTimerRef.current = setTimeout(() => {
                    flushPendingColorCommitRef.current();
                  }, 160);
                }}
                onBlur={() => flushPendingColorCommitRef.current()}
                className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
              />
            </label>

            <input
              type="text"
              value={hexInputVal}
              maxLength={7}
              placeholder="#RRGGBB"
              onChange={(e) => {
                const raw = e.target.value.toUpperCase();
                if (!/^#?[0-9A-F]{0,6}$/.test(raw)) return;
                setColorTextDrafts((prev) => ({ ...prev, [sk]: raw }));
                if (/^#[0-9A-F]{6}$/.test(raw)) {
                  if (
                    pendingColorCommitRef.current &&
                    pendingColorCommitRef.current.field.stableKey !== sk
                  ) {
                    flushPendingColorCommitRef.current();
                  } else if (
                    pendingColorCommitRef.current &&
                    pendingColorCommitRef.current.field.stableKey === sk
                  ) {
                    if (colorCommitTimerRef.current) {
                      clearTimeout(colorCommitTimerRef.current);
                      colorCommitTimerRef.current = null;
                    }
                    pendingColorCommitRef.current = null;
                    setColorPickerPreview(null);
                  }
                  commitFieldChange(f, raw);
                }
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitHexText(hexInputVal);
                  e.currentTarget.blur();
                }
              }}
              onBlur={() => commitHexText(hexInputVal)}
              className="surface-well w-[78px] h-6.5 px-2 rounded-md text-[11.5px] font-mono-code font-bold uppercase text-center ink-primary outline-none"
            />
            {renderCardBadges(f, resolvedHex ?? val, vaultRec, freezeRule)}
          </div>
        </div>
      );
    }

    // 9. NATIVE DATE PICKER Compact Row
    if (f.kind === "date" || sem === "date") {
      const sk = f.stableKey;
      const trimmedVal = val.trim();
      const isoVal = isValidIsoDate(trimmedVal)
        ? trimmedVal
        : isValidIsoDate(f.value.trim())
        ? f.value.trim()
        : "";
      const dateInputVal =
        dateTextDrafts[sk] !== undefined ? dateTextDrafts[sk] : isoVal;
      const canEditDate = !f.isReadOnly && (f.kind === "date" || Boolean(isoVal));
      const normName = normalizeSearch(f.name);
      const isDobField = DOB_FIELD_RX.test(normName);
      const isContractEndField = !isDobField && CONTRACT_EXPIRY_FIELD_RX.test(normName);
      const age =
        isDobField && isoVal
          ? calcAgeFromIsoDate(
              isoVal,
              gameDate && isValidIsoDate(gameDate) ? gameDate : refYear
            )
          : null;
      const remainingLabel =
        isContractEndField && isoVal
          ? calcRemainingContractLabel(isoVal, refYear)
          : null;

      if (!canEditDate) {
        const rawCandidate = isoVal
          ? formatIsoDateDisplay(isoVal)
          : val && !/gamedate/i.test(val)
          ? val
          : f.displayValue && !/gamedate/i.test(f.displayValue)
          ? f.displayValue
          : "";

        return (
          <div
            key={f.id}
            className={`${rowTone} px-2.5 py-1.5 min-h-[36px] flex items-center justify-between gap-2`}
          >
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <Calendar className="w-3.5 h-3.5 ink-muted shrink-0" />
              <span className="text-[12px] font-medium ink-primary truncate" title={f.name}>
                {f.name}
              </span>
              <Lock className="w-3 h-3 ink-muted shrink-0" />
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {age !== null && (
                <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10px] font-bold tabular-nums">
                  {age}t
                </span>
              )}
              {remainingLabel && (
                <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10px] font-semibold">
                  {remainingLabel}
                </span>
              )}
              <span className="px-2 py-0.5 rounded-md surface-elevated text-[11px] font-medium ink-secondary">
                {rawCandidate || "Chỉ đọc"}
              </span>
            </div>
          </div>
        );
      }

      const yearChips = [
        { label: "−1n", delta: -1 },
        { label: "+1n", delta: 1 },
        { label: "+3n", delta: 3 },
        { label: "+5n", delta: 5 },
      ];

      return (
        <div key={f.id} className={`${rowTone} px-2.5 py-1.5 space-y-1.5`}>
          <div className="flex items-center justify-between gap-2 min-w-0">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <Calendar className="w-3.5 h-3.5 text-accent shrink-0" />
              <span className="text-[12px] font-medium ink-primary truncate" title={f.name}>
                {f.name}
              </span>
              {age !== null && (
                <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10px] font-bold tabular-nums shrink-0">
                  {age}t
                </span>
              )}
              {remainingLabel && (
                <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10px] font-semibold shrink-0">
                  {remainingLabel}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <input
                type="date"
                min="1900-01-01"
                max="2150-12-31"
                disabled={f.isReadOnly}
                value={dateInputVal}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  if (nextDate && isWritableGameDate(nextDate)) {
                    setDateTextDrafts((prev) => {
                      if (!(sk in prev)) return prev;
                      const next = { ...prev };
                      delete next[sk];
                      return next;
                    });
                    if (nextDate !== isoVal) {
                      commitFieldChange(f, nextDate);
                    }
                  } else {
                    setDateTextDrafts((prev) => ({ ...prev, [sk]: nextDate }));
                  }
                }}
                onBlur={() => {
                  setDateTextDrafts((prev) => {
                    if (!(sk in prev)) return prev;
                    const next = { ...prev };
                    delete next[sk];
                    return next;
                  });
                }}
                style={{ colorScheme: dark ? "dark" : "light" }}
                className="surface-well h-6.5 px-2 rounded-md text-[11.5px] font-mono-code font-semibold tabular-nums ink-primary outline-none disabled:opacity-55"
              />
              {renderCardBadges(f, val, vaultRec, freezeRule)}
            </div>
          </div>

          <div className="flex items-center justify-end gap-1">
            {yearChips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={!isoVal}
                onClick={() => {
                  if (!isoVal) return;
                  setDateTextDrafts((prev) => {
                    if (!(sk in prev)) return prev;
                    const next = { ...prev };
                    delete next[sk];
                    return next;
                  });
                  const shifted = shiftIsoDateYears(isoVal, chip.delta);
                  if (shifted && isWritableGameDate(shifted) && shifted !== isoVal) {
                    commitFieldChange(f, shifted);
                  }
                }}
                className="btn-tonal h-5.5 px-2 rounded-md text-[10.5px] font-semibold cursor-pointer disabled:opacity-40"
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      );
    }

    // 9.5 DBRECORD Compact Row
    if (f.kind === "dbrecord" || sem === "dbrecord") {
      const hasVal = Boolean(
        (f.displayValue && f.displayValue.trim()) || (val && val.trim())
      );
      const isClearing = clearingDbFieldKey === f.stableKey;
      const dbTypeLabel = getDbTableTypeLabel(f.dbTableType);

      return (
        <div
          key={f.id}
          className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex items-center justify-between gap-2`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <Database className="w-3.5 h-3.5 text-accent shrink-0" />
            <span
              className="text-[12px] font-medium ink-primary truncate"
              title={`${f.name} (${dbTypeLabel})`}
            >
              {f.name}
            </span>
            {f.isReadOnly && (
                <span
                  title="Trường này bị FM27 khóa (chỉ đọc)"
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
                >
                  <Lock className="w-2.5 h-2.5 shrink-0" />
                  <span>Chỉ đọc</span>
                </span>
              )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0 min-w-0">
            <span
              className={`surface-well h-6.5 px-2 rounded-md inline-flex items-center text-[11.5px] font-semibold truncate max-w-[160px] ${
                hasVal ? "ink-primary" : "ink-muted italic font-normal"
              }`}
              title={f.displayValue || val || "Chưa chọn"}
            >
              {f.displayValue || val || "Chưa chọn"}
            </span>

            {!f.isReadOnly && onSetDbRecordField && (
              <>
                {onSearchDbRecords && (
                  <button
                    type="button"
                    disabled={!connected || isClearing}
                    title={!connected ? "Chưa kết nối FM27" : `Chọn ${dbTypeLabel}`}
                    onClick={() => {
                      setDbPickerQuery("");
                      setDbPickerResults([]);
                      setDbPickerError(null);
                      setDbPickerSubmitError(null);
                      setDbPickerField(f);
                    }}
                    className="btn-tonal inline-flex items-center gap-1 h-6.5 px-2 rounded-md text-[11px] font-semibold cursor-pointer disabled:opacity-45"
                  >
                    <Search className="w-3 h-3 text-accent" />
                    <span>Đổi</span>
                  </button>
                )}
                {hasVal && (
                  <button
                    type="button"
                    disabled={!connected || isClearing}
                    title={!connected ? "Chưa kết nối FM27" : "Xóa bản ghi hiện tại"}
                    onClick={() => void handleClearDbRecordField(f)}
                    className={`inline-flex items-center justify-center h-6.5 w-6.5 rounded-md transition cursor-pointer disabled:opacity-45 ${
                      dark
                        ? "bg-rose-500/15 text-rose-300 hover:bg-rose-500/24"
                        : "bg-rose-500/14 text-rose-700 hover:bg-rose-500/22"
                    }`}
                  >
                    {isClearing ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Trash2 className="w-3 h-3" />
                    )}
                  </button>
                )}
              </>
            )}
            {renderCardBadges(f, val, vaultRec, freezeRule)}
          </div>
        </div>
      );
    }

    // 10. NATION ID Compact Row
    if (sem === "nationId") {
      const parsed = parseInt(val || "0", 10);
      const safeNum = Number.isNaN(parsed) ? 0 : parsed;
      const minVal = f.min ?? -1;
      const nationName = resolveNationName(safeNum);

      return (
        <div
          key={f.id}
          className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex items-center justify-between gap-2`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span className="text-[12px] font-medium ink-primary truncate" title={f.name}>
              {f.name}
            </span>
            {f.isReadOnly && (
                <span
                  title="Trường này bị FM27 khóa (chỉ đọc)"
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
                >
                  <Lock className="w-2.5 h-2.5 shrink-0" />
                  <span>Chỉ đọc</span>
                </span>
              )}
            <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10.5px] font-semibold truncate max-w-[120px]">
              {nationName ?? (safeNum < 0 ? "Chưa chọn" : `#${safeNum}`)}
            </span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <div className="flex items-center gap-0.5">
              {!f.isReadOnly && (
                <button
                  type="button"
                  onClick={() =>
                    commitFieldChange(f, String(Math.max(minVal, safeNum - 1)))
                  }
                  className="btn-tonal w-6 h-6.5 rounded-md flex items-center justify-center cursor-pointer"
                >
                  <Minus className="w-2.5 h-2.5" />
                </button>
              )}
              <input
                type="text"
                inputMode="numeric"
                disabled={f.isReadOnly}
                value={val}
                onFocus={() => handleNumericInputFocus(f)}
                onChange={(e) => handleNumericInputChange(f, e.target.value)}
                onKeyDown={handleNumericInputKeyDown}
                onBlur={() => handleNumericInputBlur(f, val, minVal, f.max)}
                className="surface-well w-14 h-6.5 text-center text-[12px] font-bold tabular-nums rounded-md ink-primary outline-none disabled:opacity-55"
              />
              {!f.isReadOnly && (
                <button
                  type="button"
                  onClick={() =>
                    commitFieldChange(
                      f,
                      String(f.max !== undefined ? Math.min(f.max, safeNum + 1) : safeNum + 1)
                    )
                  }
                  className="btn-tonal w-6 h-6.5 rounded-md flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
            {renderCardBadges(f, val, vaultRec, freezeRule)}
          </div>
        </div>
      );
    }

    // 11. GENERAL NUMERIC Compact Row (ability200, reputation10k, capacity, percentage, attr20, number)
    if (f.kind === "number") {
      const isFloat = isFloatNumericField(f);
      const parsed = isFloat ? parseFloat(val || "0") : parseInt(val || "0", 10);
      const safeNum = Number.isNaN(parsed) ? 0 : parsed;
      const minVal = f.min ?? 0;
      const maxVal = f.max;
      const step = f.step ?? (maxVal && maxVal >= 1000 ? 100 : 1);
      const isDynamicPa = sem === "ability200" && minVal === -10;
      const dynamicPaInfo =
        isDynamicPa && safeNum < 0 ? formatPotentialBadge(safeNum) : null;
      const showBar =
        sem === "ability200" ||
        sem === "reputation10k" ||
        sem === "attr20" ||
        sem === "percentage";
      const displayMin = sem === "ability200" ? 0 : minVal;
      const displayMax =
        maxVal ?? (sem === "reputation10k" ? 10000 : sem === "ability200" ? 200 : 100);
      const pct = Math.max(
        0,
        Math.min(
          100,
          displayMax > displayMin
            ? ((Math.max(displayMin, safeNum) - displayMin) / (displayMax - displayMin)) * 100
            : 0
        )
      );
      const rangeHint = dynamicPaInfo?.rangeText
        ? `PA động ${dynamicPaInfo.label}`
        : maxVal !== undefined
        ? `${minVal.toLocaleString("en-US")}–${maxVal.toLocaleString("en-US")}${f.unit ? f.unit : ""}`
        : "";

      const handleStepDown = () => {
        let next = safeNum - step;
        if (isDynamicPa && next === 0) next = -1;
        next = Math.max(minVal, next);
        commitFieldChange(f, String(next));
      };

      const handleStepUp = () => {
        let next = safeNum + step;
        if (isDynamicPa && next === 0) next = 1;
        if (maxVal !== undefined) next = Math.min(maxVal, next);
        commitFieldChange(f, String(next));
      };

      return (
        <div
          key={f.id}
          title={f.isReadOnly ? "Trường này bị FM27 khóa (chỉ đọc)" : undefined}
          className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex items-center justify-between gap-2 ${
            f.isReadOnly ? "opacity-75" : ""
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <span
              className="text-[12px] font-medium ink-primary truncate"
              title={[f.name, rangeHint, pathLabel].filter(Boolean).join(" · ")}
            >
              {f.name}
            </span>
            {f.isReadOnly && (
              <span
                title="Trường này bị FM27 khóa (chỉ đọc)"
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full surface-well text-[9.5px] font-semibold ink-muted shrink-0 leading-none"
              >
                <Lock className="w-2.5 h-2.5 shrink-0" />
                <span>Chỉ đọc</span>
              </span>
            )}
            {isPlayer &&
              isRecommendedCaField(f) &&
              caField &&
              !caField.isReadOnly &&
              safeNum > 0 && (() => {
                const targetCa = Math.max(1, Math.min(200, safeNum));
                const dynCeiling = getDynamicPaCeiling(livePa);
                const needsPaBump = Boolean(
                  paField &&
                    !paField.isReadOnly &&
                    ((livePa > 0 && livePa < targetCa) ||
                      (dynCeiling !== null && targetCa > dynCeiling))
                );
                const alreadySynced = liveCa === targetCa;
                return (
                  <button
                    type="button"
                    disabled={alreadySynced}
                    onClick={() => {
                      const updates: Array<{ field: FieldItem; value: string }> = [
                        { field: caField, value: String(targetCa) },
                      ];
                      if (needsPaBump && paField) {
                        updates.push({ field: paField, value: String(targetCa) });
                      }
                      commitBatchChanges(updates);
                    }}
                    title={
                      alreadySynced
                        ? "CA đã khớp với RCA hiện tại"
                        : needsPaBump
                        ? `Đồng bộ CA = RCA (${targetCa}) và tự động nâng PA lên ${targetCa}`
                        : `Đồng bộ 1-click CA = RCA (${targetCa})`
                    }
                    className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold tabular-nums transition cursor-pointer disabled:opacity-45 disabled:cursor-default ${
                      alreadySynced
                        ? "surface-well ink-muted"
                        : "bg-accent-soft text-accent hover:brightness-110"
                    }`}
                  >
                    <span>{alreadySynced ? "CA = RCA ✓" : `CA = RCA (${targetCa})`}</span>
                  </button>
                );
              })()}
            {dynamicPaInfo?.rangeText && (
              <span className="px-1.5 py-0.5 rounded-md bg-sky-500/14 text-sky-400 text-[10px] font-semibold shrink-0">
                {dynamicPaInfo.label}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {showBar && !f.isReadOnly && (
              <div className="w-14 h-1 rounded-full overflow-hidden surface-well hidden sm:block">
                <div
                  className="h-full rounded-full transition-all duration-150"
                  style={{
                    width: `${pct}%`,
                    backgroundColor: barTone(
                      Math.max(displayMin, safeNum),
                      displayMin,
                      displayMax
                    ),
                  }}
                />
              </div>
            )}

            <div className="flex items-center gap-0.5">
              {!f.isReadOnly && (
                <button
                  type="button"
                  onClick={handleStepDown}
                  className="btn-tonal w-6 h-6.5 rounded-md flex items-center justify-center cursor-pointer"
                >
                  <Minus className="w-2.5 h-2.5" />
                </button>
              )}
              <input
                type="text"
                inputMode={isFloat ? "decimal" : "numeric"}
                disabled={f.isReadOnly}
                value={val}
                title={
                  f.isReadOnly
                    ? "Trường này bị FM27 khóa (chỉ đọc)"
                    : rangeHint || undefined
                }
                onFocus={() => handleNumericInputFocus(f)}
                onChange={(e) => handleNumericInputChange(f, e.target.value)}
                onKeyDown={handleNumericInputKeyDown}
                onBlur={() =>
                  handleNumericInputBlur(f, val, minVal, maxVal, isDynamicPa)
                }
                className={`surface-well ${
                  (maxVal ?? 0) > 200 || Math.abs(safeNum) >= 1000 ? "w-20" : "w-12"
                } h-6.5 px-1.5 text-center text-[12px] font-bold tabular-nums rounded-md outline-none disabled:opacity-55 disabled:cursor-not-allowed ${
                  f.isReadOnly
                    ? "ink-muted"
                    : isDynamicPa && safeNum < 0
                    ? dark
                      ? "text-[#38bdf8]"
                      : "text-[#0369a1]"
                    : maxVal !== undefined
                    ? numTone(safeNum, displayMin, displayMax, dark)
                    : "ink-primary"
                }`}
              />
              {!f.isReadOnly && (
                <button
                  type="button"
                  onClick={handleStepUp}
                  className="btn-tonal w-6 h-6.5 rounded-md flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-2.5 h-2.5" />
                </button>
              )}
              {!f.isReadOnly &&
                (sem === "reputation10k" || sem === "attr20" || sem === "percentage") &&
                maxVal !== undefined && (
                  <button
                    type="button"
                    onClick={() => commitFieldChange(f, String(maxVal))}
                    className="btn-tonal h-6.5 px-1.5 rounded-md text-[10px] font-semibold cursor-pointer ml-0.5"
                    title={`Đặt tối đa ${maxVal.toLocaleString("en-US")}`}
                  >
                    Max
                  </button>
                )}
            </div>

            {renderCardBadges(f, val, vaultRec, freezeRule)}
          </div>
        </div>
      );
    }

    // 12. STRING / REF / FALLBACK Compact Row
    return (
      <div
        key={f.id}
        className={`${rowTone} px-2.5 py-1.5 min-h-[38px] flex items-center justify-between gap-2`}
      >
        <div className="flex items-center gap-1.5 min-w-0 flex-1">
          <span
            className="text-[12px] font-medium ink-primary truncate"
            title={pathLabel ? `${f.name} · ${pathLabel}` : f.name}
          >
            {f.name}
          </span>
          {f.isReadOnly && (
            <span
              title="Trường này bị FM27 khóa (chỉ đọc)"
              className="inline-flex items-center shrink-0 ink-muted"
            >
              <Lock className="w-3 h-3" />
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {f.kind === "string" && !f.isReadOnly ? (
            <input
              type="text"
              value={val}
              onChange={(e) => commitFieldChange(f, e.target.value)}
              className="surface-well w-44 h-6.5 px-2 rounded-md text-[12px] ink-primary outline-none"
            />
          ) : (
            <span
              className="text-[11.5px] ink-secondary truncate max-w-[190px]"
              title={formatFieldDisplay(f, val, currencySymbol)}
            >
              {formatFieldDisplay(f, val, currencySymbol)}
            </span>
          )}
          {renderCardBadges(f, val, vaultRec, freezeRule)}
        </div>
      </div>
    );
  };

  const renderCompactFieldPanels = (fieldsList: FieldItem[], fallbackGroupTitle?: string) => {
    if (fieldsList.length === 0) return null;
    const groups: Array<{ title: string; items: FieldItem[] }> = [];
    const byTitle = new Map<string, FieldItem[]>();

    for (const f of fieldsList) {
      const cleaned = cleanPathLabel(f.path);
      const title = cleaned || fallbackGroupTitle || "Thông tin chi tiết";
      let arr = byTitle.get(title);
      if (!arr) {
        arr = [];
        byTitle.set(title, arr);
        groups.push({ title, items: arr });
      }
      arr.push(f);
    }

    return (
      <div className="space-y-2.5">
        {groups.map((grp) => {
          const editableAttr20 = grp.items.filter(
            (f) => !f.isReadOnly && f.semanticType === "attr20" && (f.max ?? 20) === 20
          );
          return (
            <section
              key={grp.title}
              className="surface-card rounded-xl overflow-hidden min-w-0"
            >
              <div className="surface-elevated px-3 py-1.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary truncate">
                    {grp.title}
                  </span>
                  <span className="text-[10.5px] font-semibold tabular-nums ink-muted">
                    {grp.items.length}
                  </span>
                </div>
                {editableAttr20.length >= 2 && (
                  <button
                    type="button"
                    onClick={() =>
                      commitBatchChanges(
                        editableAttr20.map((field) => ({ field, value: "20" }))
                      )
                    }
                    title={`Đặt toàn bộ ${editableAttr20.length} chỉ số 1–20 trong nhóm này lên tối đa 20`}
                    className="text-[10.5px] font-semibold text-accent hover:brightness-110 transition cursor-pointer shrink-0"
                  >
                    Max 20 ({editableAttr20.length})
                  </button>
                )}
              </div>

              <div className="p-1.5 grid grid-cols-1 lg:grid-cols-2 gap-1">
                {grp.items.map(renderGeneralFieldCard)}
              </div>
            </section>
          );
        })}
      </div>
    );
  };

  // =========================================================================
  // 3-Column Attribute Inspector Data Partitioning
  // =========================================================================
  const showThreeColumnGrid =
    (activeTabObj.key === "attributes" || activeTabObj.key === "coaching") && !isSearching;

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
    setShowTransferMenu(false);
    setShowMoreActions(false);
    setMoreActionsQuery("");
    setMoreActionsGroupFilter("all");
    setConfirmDangerAction(null);
  };

  const renderExtendedActionsMenu = () => {
    const q = moreActionsQuery.trim().toLowerCase();
    const availableGroups = EXTENDED_ACTION_GROUPS.filter((g) =>
      activeExtendedActions.some((a) => a.group === g.key)
    );
    const filteredActions = activeExtendedActions.filter((item) => {
      if (moreActionsGroupFilter !== "all" && item.group !== moreActionsGroupFilter) {
        return false;
      }
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q) ||
        item.action.toLowerCase().includes(q)
      );
    });
    const groupedBuckets = availableGroups
      .map((meta) => ({
        meta,
        items: filteredActions.filter((a) => a.group === meta.key),
      }))
      .filter((b) => b.items.length > 0);

    return (
    <div ref={moreMenuRef} className="relative">
      <button
        type="button"
        disabled={!connected}
        title={!connected ? "Chưa kết nối FM27" : "Lệnh mở rộng Native FM27"}
        aria-label="Lệnh mở rộng Native FM27"
        aria-haspopup="menu"
        aria-expanded={showMoreActions}
        onClick={() => {
          if (!connected) return;
          setShowBoostMenu(false);
          setShowTransferMenu(false);
          setShowPresetModal(false);
          setShowMoreActions((o) => {
            if (o) {
              setMoreActionsGroupFilter("all");
            }
            return !o;
          });
          setConfirmDangerAction(null);
        }}
        className={`w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
          showMoreActions
            ? "bg-accent-soft text-accent font-semibold"
            : "btn-tonal"
        }`}
      >
        <MoreHorizontal className="w-3.5 h-3.5" />
      </button>

      {showMoreActions && connected && (
        <div className="surface-modal absolute right-0 top-8.5 z-40 w-[372px] max-w-[calc(100vw-2rem)] max-h-[510px] flex flex-col rounded-2xl p-2 animate-enter">
          {/* Header + Search + Group Filter Chips */}
          <div className="px-1.5 pt-0.5 pb-2 space-y-2 shrink-0">
            <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
              <span>Hành động Native FM27</span>
              <span className="tabular-nums opacity-75">
                {filteredActions.length}
                {filteredActions.length !== activeExtendedActions.length
                  ? `/${activeExtendedActions.length}`
                  : ""}
              </span>
            </div>

            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 ink-muted absolute left-2.5 pointer-events-none" />
              <input
                type="text"
                value={moreActionsQuery}
                onChange={(e) => setMoreActionsQuery(e.target.value)}
                placeholder="Lọc nhanh (vd: khen, agent, scout, ĐTQG)..."
                className="w-full h-7.5 surface-well rounded-lg pl-8 pr-7 text-[11.5px] ink-primary placeholder:opacity-55 outline-none"
              />
              {moreActionsQuery && (
                <button
                  type="button"
                  onClick={() => setMoreActionsQuery("")}
                  aria-label="Xóa từ khóa lọc"
                  className="absolute right-1.5 w-5 h-5 rounded-md btn-ghost flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {availableGroups.length > 1 && (
              <div className="flex flex-wrap items-center gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => setMoreActionsGroupFilter("all")}
                  className={`h-5.5 px-2 rounded-md text-[10px] font-semibold whitespace-nowrap shrink-0 transition cursor-pointer ${
                    moreActionsGroupFilter === "all"
                      ? "bg-accent-soft text-accent"
                      : "surface-well ink-secondary hover:ink-primary"
                  }`}
                >
                  Tất cả
                </button>
                {availableGroups.map((g) => {
                  const GIcon = g.icon;
                  const active = moreActionsGroupFilter === g.key;
                  const countInGroup = activeExtendedActions.filter(
                    (a) => a.group === g.key
                  ).length;
                  return (
                    <button
                      key={g.key}
                      type="button"
                      onClick={() =>
                        setMoreActionsGroupFilter(active ? "all" : g.key)
                      }
                      className={`h-5.5 px-1.5 rounded-md text-[10px] font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1 transition cursor-pointer ${
                        active
                          ? g.isDanger
                            ? "bg-rose-500 text-white"
                            : dark
                            ? g.badgeDark
                            : g.badgeLight
                          : g.isDanger
                          ? dark
                            ? "bg-rose-500/12 text-rose-300 hover:bg-rose-500/20"
                            : "bg-rose-500/10 text-rose-700 hover:bg-rose-500/16"
                          : "surface-well ink-secondary hover:ink-primary"
                      }`}
                    >
                      <GIcon className="w-2.5 h-2.5 shrink-0" />
                      <span>{g.shortLabel}</span>
                      <span className="text-[9px] opacity-75 tabular-nums">
                        {countInGroup}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Grouped Action List */}
          <div className="space-y-2.5 overflow-y-auto flex-1 pr-0.5">
            {groupedBuckets.length === 0 ? (
              <div className="py-8 text-center text-[11.5px] ink-muted">
                Không tìm thấy hành động nào khớp từ khóa.
              </div>
            ) : (
              groupedBuckets.map(({ meta, items }) => {
                const GroupIcon = meta.icon;
                const isDangerGroup = Boolean(meta.isDanger);
                return (
                  <div
                    key={meta.key}
                    className={`rounded-xl p-1 space-y-0.5 ${
                      isDangerGroup
                        ? dark
                          ? "bg-rose-500/[0.06]"
                          : "bg-rose-500/[0.05]"
                        : ""
                    }`}
                  >
                    {/* Group Section Header with Icon */}
                    <div
                      className={`px-2 py-1 rounded-lg flex items-center justify-between gap-2 ${
                        isDangerGroup
                          ? dark
                            ? "bg-rose-500/14 text-rose-300"
                            : "bg-rose-500/12 text-rose-700"
                          : "surface-well"
                      }`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 ${
                            isDangerGroup
                              ? dark
                                ? "bg-rose-500/20 text-rose-300"
                                : "bg-rose-500/18 text-rose-700"
                              : dark
                              ? meta.badgeDark
                              : meta.badgeLight
                          }`}
                        >
                          <GroupIcon className="w-3 h-3" />
                        </span>
                        <span
                          className={`text-[10.5px] font-bold uppercase tracking-wider truncate ${
                            isDangerGroup
                              ? dark
                                ? "text-rose-300"
                                : "text-rose-700"
                              : "ink-secondary"
                          }`}
                        >
                          {meta.key}
                        </span>
                      </div>
                      <span
                        className={`text-[10px] font-bold tabular-nums px-1.5 py-0.5 rounded-full ${
                          isDangerGroup
                            ? dark
                              ? "bg-rose-500/22 text-rose-200"
                              : "bg-rose-500/18 text-rose-800"
                            : "ink-muted"
                        }`}
                      >
                        {items.length}
                      </span>
                    </div>

                    {/* Items inside Group */}
                    {items.map((item) => {
                      const isDangerConfirm =
                        Boolean(item.danger) &&
                        confirmDangerAction === item.action;
                      const isBusy = runningAction === item.action;

                      return (
                        <button
                          key={item.action}
                          type="button"
                          disabled={!connected || runningAction !== null}
                          onClick={async () => {
                            if (!connected) return;
                            if (item.isNicknameModal) {
                              setShowMoreActions(false);
                              setConfirmDangerAction(null);
                              setNicknameInput("");
                              setNicknameError(null);
                              setShowNicknameModal(true);
                              return;
                            }
                            if (
                              item.danger &&
                              confirmDangerAction !== item.action
                            ) {
                              setConfirmDangerAction(item.action);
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
                          }}
                          className={`w-full text-left px-2.5 py-2 rounded-[10px] transition cursor-pointer disabled:opacity-50 ${
                            isDangerConfirm
                              ? "bg-rose-500 text-white"
                              : item.danger
                              ? dark
                                ? "bg-rose-500/[0.08] text-rose-300 hover:bg-rose-500/18"
                                : "bg-rose-500/[0.07] text-rose-700 hover:bg-rose-500/15"
                              : "row-interactive ink-primary"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[12px] font-semibold">
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              {item.danger ? (
                                <ShieldAlert
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    isDangerConfirm
                                      ? "text-white"
                                      : dark
                                      ? "text-rose-400"
                                      : "text-rose-600"
                                  }`}
                                />
                              ) : item.isNicknameModal ? (
                                <Tag className="w-3.5 h-3.5 text-accent shrink-0" />
                              ) : item.action === "PersonFreezeAttributes" ? (
                                <Snowflake
                                  className={`w-3.5 h-3.5 shrink-0 ${
                                    dark ? "text-sky-400" : "text-sky-600"
                                  }`}
                                />
                              ) : (
                                <GroupIcon
                                  className={`w-3.5 h-3.5 shrink-0 opacity-80 ${
                                    dark ? meta.toneDark : meta.toneLight
                                  }`}
                                />
                              )}
                              <span className="truncate">
                                {isDangerConfirm
                                  ? "Bấm lần nữa để xác nhận!"
                                  : item.label}
                              </span>
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {item.danger && !isDangerConfirm && (
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold uppercase tracking-wide leading-none ${
                                    dark
                                      ? "bg-rose-500/22 text-rose-300"
                                      : "bg-rose-500/16 text-rose-700"
                                  }`}
                                >
                                  Nguy hiểm
                                </span>
                              )}
                              {isBusy && (
                                <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                              )}
                            </div>
                          </div>
                          <div
                            className={`text-[10.5px] mt-0.5 pl-5 leading-snug ${
                              isDangerConfirm
                                ? "text-white/90"
                                : item.danger
                                ? dark
                                  ? "text-rose-300/75"
                                  : "text-rose-700/80"
                                : "ink-muted"
                            }`}
                          >
                            {item.hint}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
    );
  };

  const showInlineSearch =
    isSearching ||
    (activeTabObj.key !== "stats" && activeTabObj.key !== "growth");

  return (
    <div className="space-y-2.5 pb-6 animate-enter min-w-0">
      {/* =================================================================
          COMPACT HERO CARD (surface-hero rounded-xl px-4 py-3, Pure Tonal Depth)
         ================================================================= */}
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
              {/* Top Meta Row: Identity Left + System Utilities (Preset & Reload) Right */}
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
                    onClick={handleCopyUid}
                    title="Bấm để sao chép UID"
                    className="btn-tonal inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-mono-code tabular-nums cursor-pointer"
                  >
                    {copiedUid ? (
                      <>
                        <Check className="w-2.5 h-2.5 text-accent" />
                        <span className="text-accent font-semibold">Đã chép #{entity.uid}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-2.5 h-2.5 opacity-65" />
                        <span>UID #{entity.uid}</span>
                      </>
                    )}
                  </button>

                  <span className="ink-muted tabular-nums">· {entity.fields.length} thuộc tính</span>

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
                        onClick={handleRestoreEntityAllClick}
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

                {/* Universal Utility Controls: Pizza Toggle Icon, Edit History Split, Preset & Reload */}
                <div className="flex items-center gap-1 shrink-0">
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
                          {caField && !caField.isReadOnly && (() => {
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
                                  const updates: Array<{ field: FieldItem; value: string }> = [
                                    { field: caField, value: String(targetCa) },
                                  ];
                                  if (needsPaBump && paField) {
                                    updates.push({ field: paField, value: String(targetCa) });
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
                {/* PLAYER ACTIONS: Split Boost + Heal + Transfer Menu + Similar + More */}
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
                              showBoostMenu ? "bg-black/26" : "bg-black/14 hover:bg-black/20"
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
                      title={!connected ? "Chưa kết nối FM27" : "Chữa sạch mọi chấn thương hiện tại"}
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
                    {onGlobalSearch && (onMovePerson || onSwapPlayers) && (
                      onMovePerson && onSwapPlayers ? (
                        <div ref={transferMenuRef} className="relative shrink-0">
                          <button
                            type="button"
                            disabled={!connected}
                            title={!connected ? "Chưa kết nối FM27" : "Chuyển CLB, cho mượn hoặc hoán đổi cầu thủ"}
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
                                    setSwapQuery("");
                                    setSwapResults([]);
                                    setSelectedSwapPlayer(null);
                                    setSwapSearchError(null);
                                    setSwapFormError(null);
                                    setShowSwapModal(true);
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
                                          res.error || "FM27 từ chối thao tác này cho cầu thủ hiện tại.",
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
                          title={!connected ? "Chưa kết nối FM27" : "Hoán đổi cầu thủ này với cầu thủ khác"}
                          onClick={() => {
                            if (!connected) return;
                            closeHeroPopovers();
                            setSwapQuery("");
                            setSwapResults([]);
                            setSelectedSwapPlayer(null);
                            setSwapSearchError(null);
                            setSwapFormError(null);
                            setShowSwapModal(true);
                          }}
                          className="btn-tonal inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                        >
                          <Repeat className="w-3.5 h-3.5 text-accent" />
                          <span>Đổi cầu thủ</span>
                        </button>
                      )
                    )}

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
                    {onFindSimilarPlayers && (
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
                          setSimilarModalOpen(true);
                        }}
                        className="btn-tonal inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11.5px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <ScanSearch className="w-3.5 h-3.5 text-accent" />
                        <span>Truyền nhân</span>
                      </button>
                    )}

                    {/* Compact Icon-Only Extended FM27 Actions Trigger */}
                    {renderExtendedActionsMenu()}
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
                        executeEntityAction(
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

                {/* STAFF / MANAGER ACTIONS: Unified Split Primary + Transfer + Compact More */}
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
                              showBoostMenu ? "bg-black/26" : "bg-black/14 hover:bg-black/20"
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

                    {onMovePerson && onGlobalSearch && (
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

                    {renderExtendedActionsMenu()}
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
                        Youth Rating Max (
                        {nationYouthRatingField.max ?? 200})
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
                    handleSavePresetSubmit();
                  }
                }}
                placeholder={`Lưu cấu hình hiện tại làm Preset (${entityKindLabel})...`}
                className="surface-card flex-1 min-w-[200px] h-8 px-3 rounded-lg text-[12px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
              />
              <button
                type="button"
                disabled={!presetName.trim() || savingPreset}
                onClick={handleSavePresetSubmit}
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
                  Chưa có preset tùy chỉnh nào cho nhóm {entityKindLabel}. Nhập tên ở trên rồi bấm Enter để lưu.
                </div>
              )}
            </div>
          </div>
        )}
      </section>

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
                  <Users className={`w-3 h-3 ${active ? "text-accent" : "opacity-70"}`} />
                )}
                {t.key === "nation_dual" && (
                  <Flag className={`w-3 h-3 ${active ? "text-accent" : "opacity-70"}`} />
                )}
                {t.key === "stats" && (
                  <BarChart3 className={`w-3 h-3 ${active ? "text-accent" : "opacity-70"}`} />
                )}
                {t.key === "growth" && (
                  <TrendingUp className={`w-3 h-3 ${active ? "text-accent" : "opacity-70"}`} />
                )}
                {t.key === "tables" && (
                  <Table2 className={`w-3 h-3 ${active ? "text-accent" : "opacity-70"}`} />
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
                  t.key !== "stats" && t.key !== "club_teams" && t.key !== "nation_dual" && (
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
              onClick={() => onOpenRelatedEntity?.(club.refKey, "club", club.name, club.uid)}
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
                  `${team.name}${res.affected !== undefined ? ` · ${res.affected} cầu thủ` : ""}`,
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
            <span>Đang đọc dữ liệu Bóng đá Nam &amp; Nữ từ C++ RAM...</span>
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
                      `⚡ Đã lưu Quốc gia Nam & Nữ (${res.elapsedMs}ms RAM)`,
                      `Đã ghi ${res.applied} trường thành công`,
                      "success"
                    );
                    await loadNationRamData();
                  } else {
                    onToast?.(
                      "Không thể lưu Quốc gia qua RAM",
                      res.error || "Bridge từ chối ghi",
                      "error"
                    );
                  }
                } catch (err) {
                  onToast?.(
                    "Lỗi lưu Quốc gia RAM",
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
      ) : activeTabObj.key === "stats" && isPlayer && onLoadPersonStats && !isSearching ? (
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
          onLoadTable={onLoadTable}
          onMutateTableRow={onMutateTableRow}
          onSearchDbRecords={onSearchDbRecords}
          onSetDbRecordField={onSetDbRecordField}
          onSetTableCellField={onSetTableCellField}
          onChangeCellField={commitFieldChange}
          onOpenRelatedEntity={onOpenRelatedEntity}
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
            renderCompactFieldPanels(posNonNumericFields, "Thông tin vị trí khác")}
        </div>
      ) : showThreeColumnGrid ? (
        <div className="space-y-2.5">
          {/* Compact CA / Recommended CA / PA Highlight Strip */}
          {colAbility.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {colAbility.map(renderCompactAbilityCard)}
            </div>
          )}

          {/* FM / FMRTE Position & Role Attribute Highlight Toolbar (Player Attributes Tab) */}
          {isPlayer && (
            <div className="surface-card rounded-xl px-3 py-2 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1 min-w-0">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ink-secondary mr-1 shrink-0">
                    <Palette className="w-3.5 h-3.5 text-accent" />
                    Tô màu vị trí
                  </span>

                  <button
                    type="button"
                    onClick={() => {
                      setHighlightMuted(true);
                      setShowRolePicker(false);
                    }}
                    className={`h-6 px-2 rounded-md text-[10.5px] font-semibold transition cursor-pointer shrink-0 ${
                      highlightMuted
                        ? "bg-accent-soft text-accent font-bold"
                        : "surface-well ink-muted hover:text-[var(--ink-primary)]"
                    }`}
                    title="Tắt tô màu chỉ số theo vị trí"
                  >
                    Tắt
                  </button>

                  {EDITOR_POSITIONS.map((pos) => {
                    const isSelected = !highlightMuted && effectiveHighlightPos === pos.code;
                    const nat = naturalPosMap.get(pos.code);
                    const natLabel =
                      nat?.tier === "natural"
                        ? `Sở trường ${nat.rating}/20`
                        : nat?.tier === "accomplished"
                        ? `Đá tốt ${nat.rating}/20`
                        : nat
                        ? `Đá được ${nat.rating}/20`
                        : null;
                    return (
                      <button
                        key={pos.code}
                        type="button"
                        onClick={() => {
                          setShowRolePicker(false);
                          if (isSelected) {
                            setHighlightMuted(true);
                          } else {
                            setHighlightMuted(false);
                            setHighlightPos(pos.code);
                            setHighlightRoleId(null);
                          }
                        }}
                        title={`${pos.shortLabel} · ${pos.nameVi} (${pos.fmLabel})${
                          natLabel ? ` — ${natLabel}` : ""
                        }`}
                        className={`h-6 px-2 rounded-md text-[10.5px] font-semibold inline-flex items-center gap-1 transition cursor-pointer shrink-0 ${
                          isSelected
                            ? "bg-accent-soft text-accent font-bold"
                            : nat
                            ? "surface-elevated ink-primary hover:bg-[var(--bg-elevated-hover)]"
                            : "surface-well ink-secondary hover:text-[var(--ink-primary)]"
                        }`}
                      >
                        {nat && (
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              nat.tier === "natural"
                                ? dark
                                  ? "bg-emerald-400"
                                  : "bg-emerald-500"
                                : dark
                                ? "bg-sky-400"
                                : "bg-sky-500"
                            }`}
                          />
                        )}
                        <span>{pos.shortLabel}</span>
                        {nat && (
                          <span
                            className={`text-[9.5px] tabular-nums ${
                              isSelected ? "opacity-85" : "ink-muted"
                            }`}
                          >
                            {nat.rating}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                {!highlightMuted && activeRoleProfile && activeRoleFit && (() => {
                  const allMatrixAttrs = inspectorColumns.flatMap((c) => [
                    ...c.primary,
                    ...c.secondary,
                  ]);
                  const irrelevantCount = countIrrelevantRoleFields(
                    allMatrixAttrs,
                    activeRoleProfile
                  );
                  const relevantCount = allMatrixAttrs.length - irrelevantCount;
                  return (
                    <div className="flex flex-wrap items-center gap-2 text-[10.5px] shrink-0">
                      <span className="inline-flex items-center gap-1 font-semibold ink-secondary">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            dark ? "bg-emerald-400" : "bg-emerald-500"
                          }`}
                        />
                        <span>Chính</span>
                        <span className="tabular-nums ink-muted">
                          ({activeRoleFit.matchedKey})
                        </span>
                      </span>
                      <span className="inline-flex items-center gap-1 font-semibold ink-secondary">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            dark ? "bg-sky-400" : "bg-sky-500"
                          }`}
                        />
                        <span>Phụ</span>
                        <span className="tabular-nums ink-muted">
                          ({activeRoleFit.matchedPref})
                        </span>
                      </span>
                      <button
                        type="button"
                        aria-pressed={hideNonRoleAttrs}
                        onClick={() => setHideNonRoleAttrs((v) => !v)}
                        title={
                          hideNonRoleAttrs
                            ? `Đang chỉ hiển thị ${relevantCount} chỉ số Chính/Phụ của ${activeRoleProfile.code} (${activeRoleProfile.nameVi}) — bấm để hiện lại đầy đủ ${allMatrixAttrs.length} chỉ số`
                            : `Ẩn ${irrelevantCount} chỉ số không liên quan đến vai trò ${activeRoleProfile.code} (${activeRoleProfile.nameVi}) — tự cập nhật linh động khi đổi vị trí`
                        }
                        className={`h-6 px-2 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1.5 transition cursor-pointer shrink-0 ${
                          hideNonRoleAttrs
                            ? "bg-accent-soft text-accent font-bold"
                            : "surface-well ink-secondary hover:text-[var(--ink-primary)] hover:bg-[var(--bg-elevated)]"
                        }`}
                      >
                        {hideNonRoleAttrs ? (
                          <Eye className="w-3 h-3 shrink-0" />
                        ) : (
                          <EyeOff className="w-3 h-3 shrink-0" />
                        )}
                        <span>Chỉ Chính/Phụ</span>
                        {irrelevantCount > 0 && (
                          <span
                            className={`tabular-nums text-[9.5px] ${
                              hideNonRoleAttrs ? "opacity-85" : "ink-muted"
                            }`}
                          >
                            {hideNonRoleAttrs
                              ? `· ẩn ${irrelevantCount}`
                              : `(${relevantCount}/${allMatrixAttrs.length})`}
                          </span>
                        )}
                      </button>
                    </div>
                  );
                })()}
              </div>

              {!highlightMuted && activeRoleProfile && activeRoleFit && (() => {
                const displayedMatrixFields = inspectorColumns.flatMap((c) => [
                  ...c.primary,
                  ...c.secondary,
                ]);
                const displayedEditableAttrs = displayedMatrixFields.filter((f) => {
                  if (f.isReadOnly || f.semanticType !== "attr20") return false;
                  const normName = normalizeSearch(f.name);
                  if (
                    NEGATIVE_HIDDEN_ATTR_RX.test(normName) ||
                    SKIP_SUPERSTAR_ATTR_RX.test(normName)
                  ) {
                    return false;
                  }
                  return true;
                });
                const roleAllEditable = displayedEditableAttrs.filter(
                  (f) => classifyFieldForRole(f, activeRoleProfile) !== null
                );
                const roleKeyEditable = displayedEditableAttrs.filter(
                  (f) => classifyFieldForRole(f, activeRoleProfile) === "key"
                );
                const fitScoreTone = (score: number) => {
                  if (score >= 80) {
                    return {
                      text: dark ? "text-emerald-400" : "text-emerald-600",
                      pill: dark
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-emerald-500/14 text-emerald-700",
                      bar: dark ? "#34d399" : "#10b981",
                    };
                  }
                  if (score >= 68) {
                    return {
                      text: dark ? "text-sky-400" : "text-sky-600",
                      pill: dark
                        ? "bg-sky-500/15 text-sky-300"
                        : "bg-sky-500/14 text-sky-700",
                      bar: dark ? "#38bdf8" : "#0284c7",
                    };
                  }
                  if (score >= 55) {
                    return {
                      text: dark ? "text-amber-400" : "text-amber-600",
                      pill: dark
                        ? "bg-amber-500/15 text-amber-300"
                        : "bg-amber-500/14 text-amber-700",
                      bar: dark ? "#fbbf24" : "#d97706",
                    };
                  }
                  return {
                    text: "ink-muted",
                    pill: "surface-elevated ink-muted",
                    bar: dark ? "rgba(148,163,184,0.45)" : "rgba(100,116,139,0.45)",
                  };
                };

                const activeTone = fitScoreTone(activeRoleFit.score);

                return (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span className="text-[10.5px] font-semibold uppercase tracking-wider ink-muted shrink-0">
                        Vai trò
                      </span>

                      {/* Custom Zero-Border Frosted-Glass Role Selector */}
                      <div ref={rolePickerRef} className="relative">
                        <button
                          type="button"
                          onClick={() => setShowRolePicker((o) => !o)}
                          aria-label="Chọn vai trò để tô màu chỉ số"
                          aria-haspopup="listbox"
                          aria-expanded={showRolePicker}
                          className={`h-8 pl-1.5 pr-2.5 rounded-xl inline-flex items-center gap-2 transition cursor-pointer ${
                            showRolePicker
                              ? "surface-elevated"
                              : "surface-well hover:bg-[var(--bg-elevated)]"
                          }`}
                        >
                          <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[10.5px] font-bold tracking-wide shrink-0">
                            {activeRoleProfile.code}
                          </span>
                          <span className="text-[12px] font-semibold ink-primary truncate max-w-[185px]">
                            {activeRoleProfile.nameVi}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums shrink-0 ${activeTone.pill}`}
                          >
                            {activeRoleFit.score}%
                          </span>
                          <ChevronDown
                            className={`w-3.5 h-3.5 ink-muted transition-transform shrink-0 ${
                              showRolePicker ? "rotate-180" : ""
                            }`}
                          />
                        </button>

                        {showRolePicker && (
                          <div
                            role="listbox"
                            aria-label="Danh sách vai trò theo vị trí"
                            className="surface-modal absolute left-0 top-9.5 z-40 w-[392px] max-w-[calc(100vw-2rem)] rounded-2xl p-2 animate-enter"
                          >
                            <div className="px-2 pb-1.5 flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-[11px] font-bold uppercase tracking-wider ink-primary truncate">
                                  {activePosMeta
                                    ? `${activePosMeta.shortLabel} · ${activePosMeta.nameVi}`
                                    : effectiveHighlightPos}
                                </span>
                                {activePosMeta && (
                                  <span className="text-[10px] font-semibold ink-muted">
                                    ({activePosMeta.fmLabel})
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] font-medium ink-muted shrink-0">
                                Xếp theo % phù hợp
                              </span>
                            </div>

                            <div className="max-h-[340px] overflow-y-auto space-y-0.5 pr-0.5">
                              {rankedRolesForPos.map((item) => {
                                const isCurrent = item.profile.id === activeRoleProfile.id;
                                const tone = fitScoreTone(item.fit.score);
                                return (
                                  <React.Fragment key={item.profile.id}>
                                    {item.isOverview && (
                                      <div className="px-2.5 pt-2 pb-0.5 text-[9.5px] font-bold uppercase tracking-wider ink-muted">
                                        Tổng quan vị trí
                                      </div>
                                    )}
                                    <button
                                      type="button"
                                      role="option"
                                      aria-selected={isCurrent}
                                      onClick={() => {
                                        setHighlightRoleId(item.profile.id);
                                        setShowRolePicker(false);
                                      }}
                                      className={`w-full text-left px-2 py-2 rounded-xl transition cursor-pointer flex items-center gap-2.5 ${
                                        isCurrent
                                          ? "bg-accent-soft"
                                          : "row-interactive"
                                      }`}
                                    >
                                      {/* Role Code Anchor Badge */}
                                      <span
                                        className={`w-11 h-7 rounded-lg flex items-center justify-center text-[10.5px] font-bold tracking-wide shrink-0 ${
                                          isCurrent
                                            ? "bg-accent"
                                            : "surface-elevated ink-secondary"
                                        }`}
                                      >
                                        {item.profile.code}
                                      </span>

                                      {/* Vietnamese + English + Counts */}
                                      <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-1.5 min-w-0">
                                          <span
                                            className={`text-[12px] font-semibold truncate ${
                                              isCurrent ? "text-accent" : "ink-primary"
                                            }`}
                                          >
                                            {item.profile.nameVi}
                                          </span>
                                          {item.isBestMatch && (
                                            <span
                                              className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold leading-none shrink-0 ${
                                                dark
                                                  ? "bg-emerald-500/18 text-emerald-300"
                                                  : "bg-emerald-500/16 text-emerald-800"
                                              }`}
                                            >
                                              Gợi ý nhất
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-[10.5px] ink-muted flex items-center gap-1.5 truncate mt-0.5">
                                          <span className="truncate">
                                            {item.profile.nameEn}
                                          </span>
                                          <span>·</span>
                                          <span className="tabular-nums shrink-0">
                                            {item.fit.matchedKey} chính · {item.fit.matchedPref} phụ
                                          </span>
                                        </div>
                                      </div>

                                      {/* Live Suitability % + Mini Tonal Bar + Check */}
                                      <div className="shrink-0 flex items-center gap-2">
                                        <div className="w-[68px] flex flex-col items-end">
                                          <div className="flex items-baseline gap-1">
                                            <span
                                              className={`text-[12.5px] font-bold tabular-nums leading-none ${tone.text}`}
                                            >
                                              {item.fit.score}%
                                            </span>
                                            {item.fit.keyAvg > 0 && (
                                              <span className="text-[9.5px] font-medium tabular-nums ink-muted leading-none">
                                                {item.fit.keyAvg}
                                              </span>
                                            )}
                                          </div>
                                          <div className="w-full h-1.5 rounded-full surface-well overflow-hidden mt-1">
                                            <div
                                              className="h-full rounded-full transition-all"
                                              style={{
                                                width: `${Math.max(4, Math.min(100, item.fit.score))}%`,
                                                backgroundColor: tone.bar,
                                              }}
                                            />
                                          </div>
                                        </div>
                                        <Check
                                          className={`w-3.5 h-3.5 shrink-0 ${
                                            isCurrent ? "text-accent opacity-100" : "opacity-0"
                                          }`}
                                        />
                                      </div>
                                    </button>
                                  </React.Fragment>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Compact Key / Preferable Average Capsule */}
                      <span
                        className="surface-elevated h-7 px-2.5 rounded-xl inline-flex items-center gap-2 text-[10.5px] font-semibold ink-secondary tabular-nums"
                        title={`Trung bình chỉ số Chính: ${activeRoleFit.keyAvg}/20 · Trung bình chỉ số Phụ: ${activeRoleFit.prefAvg}/20`}
                      >
                        <span className="inline-flex items-center gap-1">
                          <span className="ink-muted">TB Chính</span>
                          <span className={dark ? "text-emerald-300 font-bold" : "text-emerald-700 font-bold"}>
                            {activeRoleFit.keyAvg}
                          </span>
                        </span>
                        {activeRoleFit.prefAvg > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <span className="ink-muted">· Phụ</span>
                            <span className={dark ? "text-sky-300 font-bold" : "text-sky-700 font-bold"}>
                              {activeRoleFit.prefAvg}
                            </span>
                          </span>
                        )}
                      </span>
                    </div>

                    {roleAllEditable.length > 0 && (
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-[10px] font-semibold uppercase tracking-wider ink-muted mr-0.5">
                          Bộ chỉ số vai trò:
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            const changes = buildAttrDeltaChanges(
                              roleAllEditable,
                              getValue,
                              -1
                            );
                            if (changes.length > 0) commitBatchChanges(changes);
                          }}
                          title={`Giảm -1 cho ${roleAllEditable.length} chỉ số Chính & Phụ của ${activeRoleProfile.code} (${activeRoleProfile.nameVi})`}
                          className="surface-well h-[22px] px-1.5 rounded-md text-[10.5px] font-bold tabular-nums ink-secondary hover:text-[var(--ink-primary)] hover:bg-[var(--bg-elevated-hover)] transition cursor-pointer"
                        >
                          -1
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const changes = buildAttrDeltaChanges(
                              roleAllEditable,
                              getValue,
                              1
                            );
                            if (changes.length > 0) commitBatchChanges(changes);
                          }}
                          title={`Tăng +1 cho ${roleAllEditable.length} chỉ số Chính & Phụ của ${activeRoleProfile.code} (${activeRoleProfile.nameVi})`}
                          className="surface-well h-[22px] px-1.5 rounded-md text-[10.5px] font-bold tabular-nums ink-secondary hover:text-[var(--accent)] hover:bg-[var(--bg-elevated-hover)] transition cursor-pointer"
                        >
                          +1
                        </button>
                        {roleKeyEditable.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              commitBatchChanges(
                                roleKeyEditable.map((field) => ({
                                  field,
                                  value: "20",
                                }))
                              )
                            }
                            title={`Đặt ${roleKeyEditable.length} chỉ số CHÍNH của vai trò ${activeRoleProfile.code} lên 20`}
                            className={`h-[22px] px-2 rounded-md text-[10.5px] font-semibold transition cursor-pointer ${
                              dark
                                ? "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                                : "bg-emerald-500/14 text-emerald-800 hover:bg-emerald-500/24"
                            }`}
                          >
                            Max 20 Chính
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {/* Denser 3-Column FM Attribute Matrix (All 3 Columns Side-by-Side at 1060px!) */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {inspectorColumns.map((col) => {
              const filterByRoleActive = Boolean(
                isPlayer && !highlightMuted && activeRoleProfile && hideNonRoleAttrs
              );
              const totalColCount = col.primary.length + col.secondary.length;
              const visiblePrimary = filterColumnFieldsByRole(
                col.primary,
                activeRoleProfile,
                filterByRoleActive
              );
              const visibleSecondary = filterColumnFieldsByRole(
                col.secondary,
                activeRoleProfile,
                filterByRoleActive
              );
              const allColFields = [...visiblePrimary, ...visibleSecondary];
              const editableAttr20 = allColFields.filter((f) => {
                if (f.isReadOnly || f.semanticType !== "attr20") return false;
                if (isPlayer) {
                  const normName = normalizeSearch(f.name);
                  if (
                    NEGATIVE_HIDDEN_ATTR_RX.test(normName) ||
                    SKIP_SUPERSTAR_ATTR_RX.test(normName)
                  ) {
                    return false;
                  }
                }
                return true;
              });

              return (
                <div
                  key={col.title}
                  className="surface-card rounded-xl overflow-hidden flex flex-col min-w-0"
                >
                  <div className="surface-elevated px-3 py-2 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[11px] font-bold uppercase tracking-wider ink-secondary truncate">
                        {col.title}
                      </span>
                      <span className="text-[10.5px] font-semibold tabular-nums ink-muted">
                        {filterByRoleActive
                          ? `${allColFields.length}/${totalColCount}`
                          : allColFields.length}
                      </span>
                    </div>
                    {editableAttr20.length > 0 && (
                      <div className="inline-flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const changes = buildAttrDeltaChanges(
                              editableAttr20,
                              getValue,
                              -1
                            );
                            if (changes.length > 0) commitBatchChanges(changes);
                          }}
                          title={`Giảm -1 cho các chỉ số trong cột ${col.title}`}
                          aria-label={`Giảm -1 cột ${col.title}`}
                          className="surface-well h-[21px] px-1.5 rounded-md text-[10.5px] font-bold tabular-nums ink-secondary hover:text-[var(--ink-primary)] hover:bg-[var(--bg-elevated-hover)] transition cursor-pointer"
                        >
                          -1
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const changes = buildAttrDeltaChanges(
                              editableAttr20,
                              getValue,
                              1
                            );
                            if (changes.length > 0) commitBatchChanges(changes);
                          }}
                          title={`Tăng +1 cho các chỉ số trong cột ${col.title}`}
                          aria-label={`Tăng +1 cột ${col.title}`}
                          className="surface-well h-[21px] px-1.5 rounded-md text-[10.5px] font-bold tabular-nums ink-secondary hover:text-[var(--accent)] hover:bg-[var(--bg-elevated-hover)] transition cursor-pointer"
                        >
                          +1
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            commitBatchChanges(
                              editableAttr20.map((field) => ({ field, value: "20" }))
                            )
                          }
                          title={
                            isPlayer
                              ? "Đặt các chỉ số tích cực trong cột này lên 20 (bỏ qua Độ lập dị & chỉ số ẩn tiêu cực)"
                              : "Đặt tất cả chỉ số trong cột này lên 20"
                          }
                          className="px-1.5 h-[21px] rounded-md text-[10.5px] font-semibold ink-secondary hover:text-[var(--accent)] hover:bg-[var(--bg-row-hover)] transition cursor-pointer"
                        >
                          Max 20
                        </button>
                      </div>
                    )}
                  </div>

                  {allColFields.length === 0 ? (
                    <div className="py-7 px-3 text-center space-y-2">
                      <div className="text-[11.5px] ink-muted">
                        {filterByRoleActive && totalColCount > 0
                          ? "Không có chỉ số Chính/Phụ ở cột này"
                          : "Không có chỉ số trong nhóm này"}
                      </div>
                      {filterByRoleActive && totalColCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setHideNonRoleAttrs(false)}
                          className="btn-tonal h-6 px-2.5 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3 h-3 text-accent" />
                          <span>Hiện đủ {totalColCount}</span>
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="p-1 flex flex-col gap-0.5">
                      {visiblePrimary.map((f) =>
                        renderCompactAttrRow(
                          f,
                          false,
                          isPlayer ? classifyFieldForRole(f, activeRoleProfile) : null
                        )
                      )}
                      {visibleSecondary.length > 0 && (
                        <>
                          {col.secondaryTitle && (
                            <div className="px-2 pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider ink-muted">
                              {col.secondaryTitle}
                            </div>
                          )}
                          {visibleSecondary.map((f) =>
                            renderCompactAttrRow(
                              f,
                              false,
                              isPlayer ? classifyFieldForRole(f, activeRoleProfile) : null
                            )
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Non-numeric fields that landed on attributes/coaching tab render cleanly as compact rows */}
          {colExtraNonNumeric.length > 0 &&
            renderCompactFieldPanels(colExtraNonNumeric, "Thông tin bổ sung")}
        </div>
      ) : showHiddenMatrix ? (
        <div className="space-y-2.5">
          {/* Compact Equal-Height Reputation Strip (0–10,000) */}
          {hiddenReputationFields.length > 0 && (
            <div
              className={`grid items-stretch gap-2.5 ${
                hiddenReputationFields.length === 1
                  ? "grid-cols-1"
                  : hiddenReputationFields.length === 2
                  ? "grid-cols-1 md:grid-cols-2"
                  : "grid-cols-1 md:grid-cols-2 lg:grid-cols-3"
              }`}
            >
              {hiddenReputationFields.map(renderCompactReputationCard)}
            </div>
          )}

          {/* Smart Equal-Height 3-Column Hidden Attributes Matrix */}
          <div
            className={`grid items-stretch gap-2.5 ${
              hiddenMatrixBuckets.length === 1
                ? "grid-cols-1"
                : hiddenMatrixBuckets.length === 2
                ? "grid-cols-1 md:grid-cols-2"
                : "grid-cols-1 md:grid-cols-2 lg:grid-cols-3"
            }`}
          >
            {hiddenMatrixBuckets.map((bucket) => {
              const editableFields = bucket.fields.filter((f) => !f.isReadOnly);

              return (
                <div
                  key={bucket.key}
                  className="surface-card rounded-xl overflow-hidden flex flex-col min-w-0 h-full"
                >
                  <div className="surface-elevated px-3 py-2 flex items-center justify-between gap-2 min-h-[36px]">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`text-[11px] font-bold uppercase tracking-wider ${
                          bucket.hint ? "shrink-0" : "truncate"
                        } ${
                          bucket.inverted
                            ? dark
                              ? "text-[#fb7185]"
                              : "text-[#e11d48]"
                            : "ink-secondary"
                        }`}
                        title={bucket.title}
                      >
                        {bucket.title}
                      </span>
                      <span className="text-[10.5px] font-semibold tabular-nums ink-muted shrink-0">
                        {bucket.fields.length}
                      </span>
                      {bucket.hint && (
                        <span
                          className="text-[10px] font-medium ink-muted truncate"
                          title={bucket.hint}
                        >
                          · {bucket.hint}
                        </span>
                      )}
                    </div>

                    {editableFields.length > 0 && (
                      <div className="inline-flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const changes = buildAttrDeltaChanges(
                              editableFields,
                              getValue,
                              -1
                            );
                            if (changes.length > 0) commitBatchChanges(changes);
                          }}
                          title={`Giảm -1 cho nhóm ${bucket.title}`}
                          aria-label={`Giảm -1 nhóm ${bucket.title}`}
                          className="surface-well h-[21px] px-1.5 rounded-md text-[10.5px] font-bold tabular-nums ink-secondary hover:text-[var(--ink-primary)] hover:bg-[var(--bg-elevated-hover)] transition cursor-pointer"
                        >
                          -1
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const changes = buildAttrDeltaChanges(
                              editableFields,
                              getValue,
                              1
                            );
                            if (changes.length > 0) commitBatchChanges(changes);
                          }}
                          title={`Tăng +1 cho nhóm ${bucket.title}`}
                          aria-label={`Tăng +1 nhóm ${bucket.title}`}
                          className="surface-well h-[21px] px-1.5 rounded-md text-[10.5px] font-bold tabular-nums ink-secondary hover:text-[var(--accent)] hover:bg-[var(--bg-elevated-hover)] transition cursor-pointer"
                        >
                          +1
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            commitBatchChanges(
                              editableFields.map((field) => ({
                                field,
                                value: bucket.inverted
                                  ? String(Math.max(field.min ?? 1, 1))
                                  : String(field.max ?? 20),
                              }))
                            )
                          }
                          title={bucket.actionTitle}
                          className={
                            bucket.inverted
                              ? `px-2 py-0.5 rounded-full text-[10.5px] font-semibold transition cursor-pointer shrink-0 ${
                                  dark
                                    ? "bg-emerald-500/15 text-[#30d158] hover:bg-emerald-500/25"
                                    : "bg-emerald-500/14 text-[#15803d] hover:bg-emerald-500/22"
                                }`
                              : bucket.key === "personality"
                              ? "px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-semibold hover:brightness-110 transition cursor-pointer shrink-0"
                              : "px-2 py-0.5 rounded-full surface-well ink-secondary hover:text-[var(--accent)] text-[10.5px] font-semibold transition cursor-pointer shrink-0"
                          }
                        >
                          {bucket.actionLabel}
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="p-1 flex-1 flex flex-col gap-0.5">
                    {bucket.fields.map((f) =>
                      renderCompactAttrRow(f, bucket.inverted)
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Non-1..20 / non-reputation hidden fields rendered below so zero fields vanish */}
          {hiddenOtherFields.length > 0 &&
            renderCompactFieldPanels(hiddenOtherFields, "Chỉ số ẩn bổ sung")}
        </div>
      ) : (
        <div className="space-y-2.5">
          {/* Club Youth Intake Preview Card (Cơ sở vật chất & Sân / Tất cả) */}
          {isClub &&
            onLoadYouthIntake &&
            !isSearching &&
            (activeTabObj.key === "facilities" || activeTabObj.key === "all") && (
              <section className="surface-card rounded-xl p-3 space-y-2 animate-enter">
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
                      <Sprout className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="text-[13.5px] font-bold ink-primary">
                          Lứa cầu thủ trẻ (Youth Intake)
                        </h3>
                        {youthIntake?.grade && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10.5px] font-extrabold ${
                              /^a/i.test(youthIntake.grade.trim())
                                ? dark
                                  ? "bg-emerald-500/18 text-emerald-300"
                                  : "bg-emerald-500/15 text-emerald-700"
                                : /^b/i.test(youthIntake.grade.trim())
                                ? dark
                                  ? "bg-sky-500/18 text-sky-300"
                                  : "bg-sky-500/15 text-sky-700"
                                : /^c/i.test(youthIntake.grade.trim())
                                ? dark
                                  ? "bg-amber-500/18 text-amber-300"
                                  : "bg-amber-500/16 text-amber-800"
                                : "surface-elevated ink-secondary"
                            }`}
                          >
                            Hạng {youthIntake.grade}
                          </span>
                        )}
                        {youthIntake?.setupCategory && (
                          <span className="px-2 py-0.5 rounded-full surface-elevated text-[10px] font-semibold ink-secondary">
                            {youthIntake.setupCategory}
                          </span>
                        )}
                        {youthIntake?.status && (
                          <span className="px-2 py-0.5 rounded-full surface-well text-[10px] font-semibold ink-muted">
                            {youthIntake.status}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] ink-muted mt-0.5 truncate">
                        Dự báo chất lượng và lịch trình khóa đào tạo trẻ sắp tới của{" "}
                        {youthIntake?.clubName || entity.name}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={!connected || boostingYouth}
                      onClick={async () => {
                        if (!connected || boostingYouth) return;
                        setBoostingYouth(true);
                        setYouthBoostMsg(null);
                        try {
                          const res = await bridgeApi.boostYouthIntake({
                            clubRefKey: entity.refKey,
                            targetPa: 185,
                            maxAge: 19,
                          });
                          setYouthBoostMsg(
                            res.ok
                              ? `Thế hệ vàng: đã buff ${res.boostedPlayers}/${res.candidates} cầu thủ ≤19t lên PA ≥185 & Tính cách đỉnh cao!`
                              : res.error || "Không thể buff lứa cầu thủ trẻ."
                          );
                        } catch (e) {
                          setYouthBoostMsg(e instanceof Error ? e.message : String(e));
                        } finally {
                          setBoostingYouth(false);
                        }
                      }}
                      title="Nâng cấp đồng loạt toàn bộ cầu thủ ≤19 tuổi của CLB lên PA ≥185, Determination ≥17, Professionalism ≥17 qua RAM"
                      className="btn-primary inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {boostingYouth ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      <span>Buff lứa trẻ (Golden Gen)</span>
                    </button>

                    <button
                      type="button"
                      disabled={!connected || youthIntakeLoading}
                      onClick={() => void loadYouthIntake(entity.refKey)}
                      className="btn-tonal inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${
                          youthIntakeLoading ? "animate-spin text-accent" : ""
                        }`}
                      />
                      <span>{youthIntake ? "Tải lại" : "Xem dự báo lứa trẻ"}</span>
                    </button>
                  </div>
                </div>

                {youthBoostMsg && (
                  <div className="surface-well rounded-lg px-3 py-1.5 text-[11.5px] font-medium text-accent">
                    {youthBoostMsg}
                  </div>
                )}

                {youthIntakeLoading && !youthIntake ? (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div className="h-12 rounded-xl skeleton" />
                    <div className="h-12 rounded-xl skeleton" />
                    <div className="h-12 rounded-xl skeleton" />
                  </div>
                ) : youthIntakeError && !youthIntake ? (
                  <div className="surface-well rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`text-[11.5px] font-medium ${
                        dark ? "text-rose-400" : "text-rose-600"
                      }`}
                    >
                      {youthIntakeError}
                    </span>
                    <button
                      type="button"
                      disabled={!connected}
                      onClick={() => void loadYouthIntake(entity.refKey)}
                      className="btn-tonal h-6.5 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-45"
                    >
                      Thử lại
                    </button>
                  </div>
                ) : youthIntake ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="surface-well rounded-xl px-2.5 py-1.5">
                        <div className="text-[9.5px] font-semibold uppercase tracking-wider ink-muted">
                          Đếm ngược
                        </div>
                        <div className="text-[14px] font-bold tabular-nums text-accent mt-0.5">
                          {youthIntake.daysUntilIntake >= 0
                            ? `${youthIntake.daysUntilIntake} ngày`
                            : "Chưa rõ"}
                        </div>
                      </div>

                      <div className="surface-well rounded-xl px-2.5 py-1.5">
                        <div className="text-[9.5px] font-semibold uppercase tracking-wider ink-muted">
                          Ngày đón lứa trẻ
                        </div>
                        <div className="text-[13.5px] font-bold tabular-nums ink-primary mt-0.5 truncate">
                          {youthIntake.intakeDate
                            ? isValidIsoDate(youthIntake.intakeDate)
                              ? formatIsoDateDisplay(youthIntake.intakeDate)
                              : youthIntake.intakeDate
                            : "—"}
                        </div>
                      </div>

                      <div className="surface-well rounded-xl px-2.5 py-1.5">
                        <div className="text-[9.5px] font-semibold uppercase tracking-wider ink-muted">
                          Ứng viên thử việc
                        </div>
                        <div className="text-[14px] font-bold tabular-nums ink-primary mt-0.5">
                          {youthIntake.candidatesCount} cầu thủ
                        </div>
                      </div>

                      <div className="surface-well rounded-xl px-2.5 py-1.5">
                        <div className="text-[9.5px] font-semibold uppercase tracking-wider ink-muted">
                          Đánh giá / Cấp độ
                        </div>
                        <div className="text-[13.5px] font-bold tabular-nums ink-primary mt-0.5 truncate">
                          {youthIntake.grade || "—"}
                          {youthIntake.rating > 0
                            ? ` · ${youthIntake.rating}`
                            : ""}
                        </div>
                      </div>
                    </div>

                    {(youthIntake.previewTitle ||
                      youthIntake.previewDescription ||
                      youthIntake.feedback) && (
                      <div className="surface-well rounded-xl p-2.5 space-y-1">
                        {youthIntake.previewTitle && (
                          <div className="text-[12px] font-bold ink-primary">
                            {youthIntake.previewTitle}
                          </div>
                        )}
                        {youthIntake.previewDescription && (
                          <div className="text-[11.5px] ink-secondary leading-snug">
                            {youthIntake.previewDescription}
                          </div>
                        )}
                        {youthIntake.feedback && (
                          <div className="text-[11px] text-accent font-medium">
                            &ldquo;{youthIntake.feedback}&rdquo;
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="surface-well rounded-xl px-3 py-2 text-[11.5px] ink-muted">
                    Bấm &ldquo;Xem dự báo lứa trẻ&rdquo; để đọc đánh giá học viện trực tiếp từ FM27.
                  </div>
                )}
              </section>
            )}

          {visibleFields.length > 0 ? (
            renderCompactFieldPanels(visibleFields, activeTabObj.title || activeTabObj.label)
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
          STICKY CENTERED FLOATING BATCH DOCK (Dead-Center in Workspace!)
         ================================================================= */}
      {!instantMode && pendingCount > 0 && (
        <div className="sticky bottom-4 z-30 flex justify-center pointer-events-none pt-2">
          <div className="pointer-events-auto surface-dock rounded-[20px] p-2.5 animate-enter max-w-[660px] w-fit">
            {/* Expandable Inline Diff Preview */}
            {showDiffPreview && (
              <div className="mb-2.5 px-1.5 max-h-[240px] overflow-y-auto space-y-1">
                <div className="flex items-center justify-between px-2 py-1 text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                  <span>Xem trước thay đổi ({pendingCount})</span>
                  <span>Bấm × để bỏ từng mục</span>
                </div>
                {pendingDraftEntries.map(({ fieldId, field, nextValue }) => (
                  <div
                    key={fieldId}
                    className="row-zebra flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-[10px] text-[12px]"
                  >
                    <span className="font-medium ink-primary truncate max-w-[200px]" title={field.name}>
                      {field.name}
                    </span>
                    <div className="flex items-center gap-2 shrink-0 tabular-nums">
                      <span className="ink-muted line-through text-[11.5px]">
                        {formatFieldDisplay(field, field.value, currencySymbol)}
                      </span>
                      <span className="ink-muted">→</span>
                      <span className="text-accent font-bold">
                        {formatFieldDisplay(field, nextValue, currencySymbol)}
                      </span>
                      <button
                        type="button"
                        disabled={applying}
                        onClick={() => onDiscardSingleDraft(fieldId)}
                        title={`Hủy thay đổi ${field.name}`}
                        className="btn-ghost w-5 h-5 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-40"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Compact Dock Action Bar */}
            <div className="flex flex-wrap items-center gap-3 px-2">
              <button
                type="button"
                onClick={() => setShowDiffPreview((v) => !v)}
                className="inline-flex items-center gap-2 text-[12.5px] font-semibold ink-primary cursor-pointer hover:opacity-85 transition"
                title="Xem chi tiết các thay đổi chờ ghi"
              >
                <span className="min-w-6 h-6 px-1.5 rounded-full bg-accent text-[11.5px] font-bold tabular-nums inline-flex items-center justify-center">
                  {pendingCount}
                </span>
                <span>thay đổi chờ ghi</span>
                {showDiffPreview ? (
                  <ChevronDown className="w-3.5 h-3.5 ink-muted" />
                ) : (
                  <ChevronUp className="w-3.5 h-3.5 ink-muted" />
                )}
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowEditHistoryModal(true)}
                  title="Mở bảng đối chiếu 2 cột: Đã áp dụng (Hoàn tác) vs Chờ ghi (Hủy)"
                  className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] cursor-pointer"
                >
                  <History className="w-3 h-3" /> Lịch sử 2 cột
                </button>
                <button
                  type="button"
                  disabled={applying}
                  onClick={onDiscardDrafts}
                  className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] cursor-pointer disabled:opacity-45"
                >
                  <RotateCcw className="w-3 h-3" /> Hủy tất cả
                </button>
                <button
                  type="button"
                  disabled={applying}
                  onClick={() => onApplyBatch()}
                  className="btn-primary inline-flex items-center gap-1.5 h-8 px-4 rounded-full text-[12px] cursor-pointer disabled:opacity-60"
                >
                  {applying ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Save className="w-3.5 h-3.5" />
                  )}
                  {applying ? "Đang ghi..." : "Áp dụng (Ctrl+S)"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Subtle Instant Mode Pill */}
      {instantMode && (
        <div className="sticky bottom-4 z-30 flex justify-center pointer-events-none pt-1">
          <div className="pointer-events-auto surface-dock rounded-full px-3.5 py-1.5 inline-flex items-center gap-2 text-[11.5px] font-semibold text-accent">
            <span className="w-2 h-2 rounded-full bg-accent animate-pulse" />
            <span>Đang bật Ghi tức thì</span>
          </div>
        </div>
      )}

      {/* =================================================================
          TRANSFER / FUTURE TRANSFER / ADVANCED LOAN / MANAGER MODAL
         ================================================================= */}
      {showTransferModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !submittingTransfer) {
              setShowTransferModal(false);
            }
          }}
        >
          <div className="surface-modal rounded-[20px] w-full max-w-[520px] max-h-[90vh] overflow-y-auto p-5 space-y-4 animate-enter">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                  Chuyển nhượng trực tiếp FM27
                </div>
                <h2 className="text-[17px] font-bold ink-primary truncate mt-0.5">
                  {isPlayer
                    ? "Chuyển CLB / Cho mượn"
                    : isManager
                    ? "Chuyển CLB / ĐTQG"
                    : "Chuyển CLB"}
                </h2>
                <div className="text-[12px] ink-muted truncate mt-0.5">
                  {entity.name} · UID #{entity.uid}
                </div>
              </div>
              <button
                type="button"
                disabled={submittingTransfer}
                onClick={() => setShowTransferModal(false)}
                className="btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Human Manager Target Kind Toggle: Club vs National Team */}
            {isManager && (
              <div className="surface-well p-1 rounded-[12px] grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (transferTargetKind !== "club") {
                      setTransferTargetKind("club");
                      setSelectedTransferClub(null);
                      setTransferClubQuery("");
                      setTransferClubResults([]);
                      setTransferSearchError(null);
                      setTransferFormError(null);
                    }
                  }}
                  className={`h-8 rounded-[9px] text-[12px] font-semibold transition cursor-pointer ${
                    transferTargetKind === "club"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  Câu lạc bộ
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (transferTargetKind !== "national_team") {
                      setTransferTargetKind("national_team");
                      setSelectedTransferClub(null);
                      setTransferClubQuery("");
                      setTransferClubResults([]);
                      setTransferSearchError(null);
                      setTransferFormError(null);
                    }
                  }}
                  className={`h-8 rounded-[9px] text-[12px] font-semibold transition cursor-pointer ${
                    transferTargetKind === "national_team"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  Đội tuyển QG
                </button>
              </div>
            )}

            {/* Mode Segmented Toggle (Players only — Staff/Manager transfers are permanent only) */}
            {isPlayer && (
              <div className="surface-well p-1 rounded-[12px] grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => {
                    if (transferMode !== "permanent") {
                      setTransferMode("permanent");
                      setTransferFormError(null);
                    }
                  }}
                  className={`h-8 rounded-[9px] text-[12px] font-semibold transition cursor-pointer ${
                    transferMode === "permanent"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  Chuyển nhượng ngay / Tương lai
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (transferMode !== "loan") {
                      setTransferMode("loan");
                      setTransferFormError(null);
                    }
                  }}
                  className={`h-8 rounded-[9px] text-[12px] font-semibold transition cursor-pointer ${
                    transferMode === "loan"
                      ? "surface-card ink-primary"
                      : "ink-secondary hover:text-[var(--ink-primary)]"
                  }`}
                >
                  Cho mượn (Loan)
                </button>
              </div>
            )}

            {/* Target Club / National Team Live Search */}
            <div className="space-y-2">
              <label className="block text-[11px] font-semibold uppercase tracking-wider ink-muted">
                {isManager && transferTargetKind === "national_team"
                  ? "Tìm đội tuyển quốc gia đích"
                  : "Tìm câu lạc bộ đích"}
              </label>
              <div className="surface-well flex items-center gap-2 h-9 px-3 rounded-[10px]">
                {transferSearching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                ) : (
                  <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                )}
                <input
                  type="text"
                  autoFocus
                  value={transferClubQuery}
                  onChange={(e) => setTransferClubQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    // Never auto-submit transfer when pressing Enter inside the club search input
                    if (e.key === "Enter") {
                      e.preventDefault();
                    }
                  }}
                  placeholder={
                    isManager && transferTargetKind === "national_team"
                      ? "Nhập tối thiểu 2 ký tự tên ĐTQG (VD: England, Vietnam, Brazil)..."
                      : "Nhập tối thiểu 2 ký tự tên CLB (VD: Arsenal, Real Madrid)..."
                  }
                  className="flex-1 bg-transparent outline-none text-[12.5px] ink-primary placeholder:text-[var(--ink-muted)] min-w-0"
                />
                {transferClubQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setTransferClubQuery("");
                      setTransferClubResults([]);
                    }}
                    className="btn-ghost w-5 h-5 rounded-full flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {selectedTransferClub && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-[10px] bg-accent-soft text-accent text-[12px] font-semibold">
                  <span className="truncate">
                    {isManager && transferTargetKind === "national_team"
                      ? "ĐTQG đã chọn:"
                      : "CLB đã chọn:"}{" "}
                    {selectedTransferClub.name}
                    {inferIsWomenEntity(selectedTransferClub)
                      ? ` (${getWomenBadgeLabel(selectedTransferClub.kind)})`
                      : ""}{" "}
                    (#{selectedTransferClub.uid})
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedTransferClub(null)}
                    className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-black/10 cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {transferSearchError && (
                <div
                  className={`text-[11.5px] px-1 ${
                    dark ? "text-rose-400" : "text-rose-600"
                  }`}
                >
                  {transferSearchError}
                </div>
              )}

              {transferClubQuery.trim().length >= 2 &&
                !transferSearching &&
                !transferSearchError && (
                  <div className="surface-well rounded-[12px] p-1.5 max-h-[168px] overflow-y-auto space-y-0.5">
                    {transferClubResults.length === 0 ? (
                      <div className="py-4 text-center text-[11.5px] ink-muted">
                        {isManager && transferTargetKind === "national_team"
                          ? `Không tìm thấy đội tuyển QG khớp "${transferClubQuery}"`
                          : `Không tìm thấy câu lạc bộ khớp "${transferClubQuery}"`}
                      </div>
                    ) : (
                      transferClubResults.map((club) => {
                        const isSelected = selectedTransferClub?.refKey === club.refKey;
                        return (
                          <button
                            key={club.refKey}
                            type="button"
                            onClick={() => setSelectedTransferClub(club)}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[9px] text-left text-[12px] transition cursor-pointer ${
                              isSelected
                                ? "bg-accent-soft text-accent font-semibold"
                                : "row-interactive ink-primary"
                            }`}
                          >
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{club.name}</span>
                              {inferIsWomenEntity(club) && (
                                <span
                                  className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold leading-none shrink-0 ${getWomenBadgeClass(
                                    dark
                                  )}`}
                                >
                                  {getWomenBadgeLabel(club.kind)}
                                </span>
                              )}
                            </span>
                            <span className="inline-flex items-center gap-1.5 shrink-0 text-[10.5px] font-mono-code tabular-nums ink-muted">
                              <span>#{club.uid}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-accent" />}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
            </div>

            {/* PERMANENT OPTIONS (Player & Non-Manager Staff) */}
            {!isManager && (!isPlayer || transferMode === "permanent") && (
              <div className="space-y-3">
                <div className={`grid gap-3 ${isPlayer ? "grid-cols-2" : "grid-cols-1"}`}>
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold uppercase tracking-wider ink-muted">
                      Phí chuyển nhượng ({currencySymbol}) · tùy chọn
                    </label>
                    <MoneyInput
                      value={transferFee}
                      onValueChange={(raw) => setTransferFee(raw)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === "Enter" && selectedTransferClub) {
                          e.preventDefault();
                          void handleTransferSubmit();
                        }
                      }}
                      placeholder="0 = Tự do"
                      className="surface-well w-full h-9 px-3 rounded-[10px] text-[12.5px] font-mono-code font-semibold ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                    />
                  </div>

                  {isPlayer && (
                    <div className="space-y-1.5">
                      <label className="block text-[11px] font-semibold uppercase tracking-wider ink-muted">
                        Số áo (1–99) · tùy chọn
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={transferSquadNumber}
                        onChange={(e) => {
                          if (/^\d{0,2}$/.test(e.target.value)) {
                            setTransferSquadNumber(e.target.value);
                            setTransferFormError(null);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                          if (e.key === "Enter" && selectedTransferClub) {
                            e.preventDefault();
                            void handleTransferSubmit();
                          }
                        }}
                        placeholder="Mặc định"
                        className="surface-well w-full h-9 px-3 rounded-[10px] text-[12.5px] font-mono-code font-semibold tabular-nums ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                      />
                    </div>
                  )}
                </div>

                {/* Future Transfer Date + Collapsible Advanced Clauses (Players only) */}
                {isPlayer && (
                  <>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="block text-[11px] font-semibold uppercase tracking-wider ink-muted">
                          Ngày chuyển nhượng tương lai · để trống = chuyển ngay
                        </label>
                        {transferDate && (
                          <button
                            type="button"
                            onClick={() => {
                              setTransferDate("");
                              setTransferFormError(null);
                            }}
                            className="text-[11px] font-semibold text-accent cursor-pointer hover:underline"
                          >
                            Xóa ngày
                          </button>
                        )}
                      </div>
                      <input
                        type="date"
                        min="1900-01-01"
                        max="2150-12-31"
                        value={transferDate}
                        onChange={(e) => {
                          setTransferDate(e.target.value);
                          setTransferFormError(null);
                        }}
                        style={{ colorScheme: dark ? "dark" : "light" }}
                        className="surface-well w-full h-9 px-3 rounded-[10px] text-[12.5px] font-mono-code font-semibold tabular-nums ink-primary outline-none"
                      />
                    </div>

                    <div className="surface-well rounded-[12px] p-3 space-y-2.5">
                      <button
                        type="button"
                        onClick={() => setShowAdvancedClauses((v) => !v)}
                        className="w-full flex items-center justify-between gap-2 text-[12px] font-semibold ink-primary cursor-pointer"
                      >
                        <span>Điều khoản nâng cao (Mua lại · % Bán tiếp)</span>
                        <ChevronDown
                          className={`w-4 h-4 ink-muted transition-transform ${
                            showAdvancedClauses ? "rotate-180" : ""
                          }`}
                        />
                      </button>

                      {showAdvancedClauses && (
                        <div className="grid grid-cols-2 gap-3 pt-1 animate-enter">
                          <div className="space-y-1">
                            <label className="block text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                              Giá mua lại ({currencySymbol})
                            </label>
                            <MoneyInput
                              value={transferBuyBackPrice}
                              onValueChange={(raw) => {
                                setTransferBuyBackPrice(raw);
                                setTransferFormError(null);
                              }}
                              placeholder="Không đặt"
                              className="surface-card w-full h-8 px-2.5 rounded-[8px] text-[12px] font-mono-code font-semibold ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="block text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                              % Bán tiếp (0–100)
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={transferSellOnPercent}
                              onChange={(e) => {
                                if (/^\d{0,3}$/.test(e.target.value)) {
                                  setTransferSellOnPercent(e.target.value);
                                  setTransferFormError(null);
                                }
                              }}
                              placeholder="0–100%"
                              className="surface-card w-full h-8 px-2.5 rounded-[8px] text-[12px] font-mono-code font-semibold tabular-nums ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ADVANCED LOAN OPTIONS (Players only) */}
            {isPlayer && transferMode === "loan" && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold uppercase tracking-wider ink-muted">
                      Hạn cho mượn · tùy chọn
                    </label>
                    <input
                      type="date"
                      min="1900-01-01"
                      max="2150-12-31"
                      value={loanEndDate}
                      onChange={(e) => {
                        setLoanEndDate(e.target.value);
                        setTransferFormError(null);
                      }}
                      style={{ colorScheme: dark ? "dark" : "light" }}
                      className="surface-well w-full h-9 px-3 rounded-[10px] text-[12.5px] font-mono-code font-semibold tabular-nums ink-primary outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold uppercase tracking-wider ink-muted">
                      Phí mượn tháng ({currencySymbol})
                    </label>
                    <MoneyInput
                      value={loanMonthlyFee}
                      onValueChange={(raw) => {
                        setLoanMonthlyFee(raw);
                        setTransferFormError(null);
                      }}
                      placeholder="0"
                      className="surface-well w-full h-9 px-3 rounded-[10px] text-[12.5px] font-mono-code font-semibold ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="space-y-1.5">
                    <label className="block text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                      % Lương (0–100)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={loanWagePercent}
                      onChange={(e) => {
                        if (/^\d{0,3}$/.test(e.target.value)) {
                          setLoanWagePercent(e.target.value);
                          setTransferFormError(null);
                        }
                      }}
                      placeholder="100"
                      className="surface-well w-full h-9 px-2.5 rounded-[10px] text-[12.5px] font-mono-code font-semibold tabular-nums ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                      Mua đứt ({currencySymbol})
                    </label>
                    <MoneyInput
                      value={loanFeeToBuy}
                      onValueChange={(raw) => {
                        setLoanFeeToBuy(raw);
                        setTransferFormError(null);
                      }}
                      placeholder="Không đặt"
                      className="surface-well w-full h-9 px-2.5 rounded-[10px] text-[12.5px] font-mono-code font-semibold ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                      Số áo (1–99)
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={transferSquadNumber}
                      onChange={(e) => {
                        if (/^\d{0,2}$/.test(e.target.value)) {
                          setTransferSquadNumber(e.target.value);
                          setTransferFormError(null);
                        }
                      }}
                      placeholder="Mặc định"
                      className="surface-well w-full h-9 px-2.5 rounded-[10px] text-[12.5px] font-mono-code font-semibold tabular-nums ink-primary outline-none placeholder:text-[var(--ink-muted)]"
                    />
                  </div>
                </div>

                {/* 3 Loan Condition Toggles */}
                <div className="surface-well rounded-[12px] p-3 space-y-2">
                  {(
                    [
                      {
                        label: "Có thể gọi về (Can be recalled)",
                        checked: loanCanBeRecalled,
                        toggle: () => setLoanCanBeRecalled((v) => !v),
                      },
                      {
                        label: "Được đá Cúp (Can play cup matches)",
                        checked: loanCanPlayCupMatches,
                        toggle: () => setLoanCanPlayCupMatches((v) => !v),
                      },
                      {
                        label: "Được đá gặp CLB chủ quản",
                        checked: loanCanPlayAgainstParentClub,
                        toggle: () => setLoanCanPlayAgainstParentClub((v) => !v),
                      },
                    ] as const
                  ).map((item) => (
                    <div
                      key={item.label}
                      className="flex items-center justify-between gap-3"
                    >
                      <span className="text-[12px] font-medium ink-primary">
                        {item.label}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.checked}
                        onClick={item.toggle}
                        className={`w-10 h-5 rounded-full p-0.5 transition-colors duration-150 cursor-pointer shrink-0 ${
                          item.checked
                            ? "bg-accent"
                            : dark
                            ? "bg-white/[0.14]"
                            : "bg-slate-900/[0.16]"
                        }`}
                      >
                        <div
                          className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                            item.checked ? "translate-x-5" : "translate-x-0"
                          }`}
                        />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {transferFormError && (
              <div
                className={`text-[11.5px] font-medium px-1 ${
                  dark ? "text-rose-400" : "text-rose-600"
                }`}
              >
                {transferFormError}
              </div>
            )}

            {/* Actions */}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submittingTransfer}
                onClick={() => setShowTransferModal(false)}
                className="btn-tonal h-9 px-4 rounded-[10px] text-[12px] cursor-pointer disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!connected || !selectedTransferClub || submittingTransfer}
                onClick={() => void handleTransferSubmit()}
                className="btn-primary inline-flex items-center gap-1.5 h-9 px-4 rounded-[10px] text-[12px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {submittingTransfer ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                )}
                {isPlayer && transferMode === "loan"
                  ? "Xác nhận cho mượn"
                  : isPlayer && transferDate.trim()
                  ? "Xác nhận chuyển nhượng tương lai"
                  : isManager && transferTargetKind === "national_team"
                  ? "Xác nhận dẫn dắt ĐTQG"
                  : "Xác nhận chuyển nhượng"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================
          SWAP PLAYERS MODAL ("Đổi cầu thủ ⇄" — Pure Tonal Elevation)
         ================================================================= */}
      {showSwapModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !submittingSwap) {
              setShowSwapModal(false);
            }
          }}
        >
          <div className="surface-modal rounded-[20px] w-full max-w-[500px] p-5 space-y-4 animate-enter">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                  Hoán đổi trực tiếp FM27
                </div>
                <h2 className="text-[17px] font-bold ink-primary truncate mt-0.5">
                  Đổi cầu thủ ⇄
                </h2>
                <div className="text-[12px] ink-muted truncate mt-0.5">
                  Hoán đổi CLB & hợp đồng giữa hai cầu thủ trong save
                </div>
              </div>
              <button
                type="button"
                disabled={submittingSwap}
                onClick={() => setShowSwapModal(false)}
                className="btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Player A ⇄ Player B Pairing Preview */}
            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2.5">
              <div className="surface-well rounded-[12px] p-3 min-w-0">
                <div className="text-[10px] font-bold uppercase tracking-wider text-accent">
                  Cầu thủ A
                </div>
                <div className="text-[13px] font-bold ink-primary truncate mt-0.5">
                  {entity.name}
                </div>
                <div className="text-[11px] font-mono-code ink-muted tabular-nums mt-0.5">
                  #{entity.uid} · CA {liveCa}
                </div>
              </div>

              <div className="w-8 h-8 rounded-full bg-accent-soft text-accent flex items-center justify-center shrink-0">
                <Repeat className="w-4 h-4" />
              </div>

              <div className="surface-well rounded-[12px] p-3 min-w-0">
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-bold uppercase tracking-wider ink-muted">
                    Cầu thủ B
                  </span>
                  {selectedSwapPlayer && (
                    <button
                      type="button"
                      onClick={() => setSelectedSwapPlayer(null)}
                      className="w-4 h-4 rounded-full flex items-center justify-center ink-muted hover:text-[var(--ink-primary)] cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
                {selectedSwapPlayer ? (
                  <>
                    <div className="text-[13px] font-bold text-accent truncate mt-0.5">
                      {selectedSwapPlayer.name}
                    </div>
                    <div className="text-[11px] font-mono-code ink-muted tabular-nums mt-0.5">
                      UID #{selectedSwapPlayer.uid}
                    </div>
                  </>
                ) : (
                  <div className="text-[12px] ink-muted italic mt-1">
                    Chưa chọn cầu thủ
                  </div>
                )}
              </div>
            </div>

            {/* Search Player B */}
            <div className="space-y-2">
              <label className="block text-[11px] font-semibold uppercase tracking-wider ink-muted">
                Tìm cầu thủ cần đổi
              </label>
              <div className="surface-well flex items-center gap-2 h-9 px-3 rounded-[10px]">
                {swapSearching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                ) : (
                  <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                )}
                <input
                  type="text"
                  autoFocus
                  value={swapQuery}
                  onChange={(e) => setSwapQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                    }
                  }}
                  placeholder="Nhập tối thiểu 2 ký tự tên cầu thủ (VD: Haaland, Mbappe)..."
                  className="flex-1 bg-transparent outline-none text-[12.5px] ink-primary placeholder:text-[var(--ink-muted)] min-w-0"
                />
                {swapQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSwapQuery("");
                      setSwapResults([]);
                    }}
                    className="btn-ghost w-5 h-5 rounded-full flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>

              {swapSearchError && (
                <div
                  className={`text-[11.5px] px-1 ${
                    dark ? "text-rose-400" : "text-rose-600"
                  }`}
                >
                  {swapSearchError}
                </div>
              )}

              {swapQuery.trim().length >= 2 &&
                !swapSearching &&
                !swapSearchError && (
                  <div className="surface-well rounded-[12px] p-1.5 max-h-[190px] overflow-y-auto space-y-0.5">
                    {swapResults.length === 0 ? (
                      <div className="py-4 text-center text-[11.5px] ink-muted">
                        Không tìm thấy cầu thủ khớp &ldquo;{swapQuery}&rdquo;
                      </div>
                    ) : (
                      swapResults.map((p) => {
                        const isSelected = selectedSwapPlayer?.refKey === p.refKey;
                        return (
                          <button
                            key={p.refKey}
                            type="button"
                            onClick={() => {
                              setSelectedSwapPlayer(p);
                              setSwapFormError(null);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[9px] text-left text-[12px] transition cursor-pointer ${
                              isSelected
                                ? "bg-accent-soft text-accent font-semibold"
                                : "row-interactive ink-primary"
                            }`}
                          >
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              <span className="truncate">{p.name}</span>
                              {inferIsWomenEntity(p) && (
                                <span
                                  className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold leading-none shrink-0 ${getWomenBadgeClass(
                                    dark
                                  )}`}
                                >
                                  {getWomenBadgeLabel(p.kind)}
                                </span>
                              )}
                            </span>
                            <span className="inline-flex items-center gap-1.5 shrink-0 text-[10.5px] font-mono-code tabular-nums ink-muted">
                              <span>#{p.uid}</span>
                              {isSelected && <Check className="w-3.5 h-3.5 text-accent" />}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
            </div>

            {swapFormError && (
              <div
                className={`text-[11.5px] font-medium px-1 ${
                  dark ? "text-rose-400" : "text-rose-600"
                }`}
              >
                {swapFormError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submittingSwap}
                onClick={() => setShowSwapModal(false)}
                className="btn-tonal h-9 px-4 rounded-[10px] text-[12px] cursor-pointer disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!connected || !selectedSwapPlayer || submittingSwap}
                onClick={() => void handleSwapSubmit()}
                className="btn-primary inline-flex items-center gap-1.5 h-9 px-4 rounded-[10px] text-[12px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {submittingSwap ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Repeat className="w-3.5 h-3.5" />
                )}
                Xác nhận đổi cầu thủ
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================
          DATABASE RECORD PICKER MODAL (dbrecord Fields — Pure Tonal Elevation)
         ================================================================= */}
      {dbPickerField && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !dbPickerSubmitting) {
              setDbPickerField(null);
            }
          }}
        >
          <div className="surface-modal rounded-[20px] w-full max-w-[490px] max-h-[85vh] flex flex-col p-5 space-y-4 animate-enter">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                    Database Record Picker
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10px] font-bold">
                    {getDbTableTypeLabel(dbPickerField.dbTableType ?? 3)}
                  </span>
                </div>
                <h2 className="text-[16px] font-bold ink-primary truncate mt-1">
                  Đổi &ldquo;{dbPickerField.name}&rdquo;
                </h2>
                <div className="text-[11.5px] ink-muted truncate mt-0.5">
                  Hiện tại: {dbPickerField.displayValue || "Chưa chọn"}
                </div>
              </div>
              <button
                type="button"
                disabled={dbPickerSubmitting}
                onClick={() => setDbPickerField(null)}
                className="btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="surface-well flex items-center gap-2 h-9 px-3 rounded-[10px]">
              {dbPickerSearching ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
              ) : (
                <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
              )}
              <input
                type="text"
                autoFocus
                value={dbPickerQuery}
                onChange={(e) => setDbPickerQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void runDbFieldSearch(
                      dbPickerField.dbTableType ?? 3,
                      dbPickerQuery
                    );
                  }
                }}
                placeholder={`Tìm ${getDbTableTypeLabel(
                  dbPickerField.dbTableType ?? 3
                ).toLowerCase()} trong FM27...`}
                className="flex-1 bg-transparent outline-none text-[12.5px] ink-primary placeholder:text-[var(--ink-muted)] min-w-0"
              />
              {dbPickerQuery && (
                <button
                  type="button"
                  onClick={() => setDbPickerQuery("")}
                  className="btn-ghost w-5 h-5 rounded-full flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {dbPickerSubmitError && (
              <div
                className={`rounded-[10px] px-3 py-2 text-[12px] font-medium ${
                  dark
                    ? "bg-rose-500/15 text-rose-300"
                    : "bg-rose-500/12 text-rose-700"
                }`}
              >
                {dbPickerSubmitError}
              </div>
            )}

            <div className="surface-well rounded-[12px] p-1.5 flex-1 min-h-[200px] max-h-[320px] overflow-y-auto space-y-0.5">
              {dbPickerSearching ? (
                <div className="py-10 flex items-center justify-center gap-2 text-[12px] ink-muted">
                  <Loader2 className="w-4 h-4 animate-spin text-accent" />
                  <span>Đang tìm trong cơ sở dữ liệu FM27...</span>
                </div>
              ) : dbPickerError ? (
                <div className="py-8 px-4 text-center space-y-2.5">
                  <div
                    className={`text-[12px] font-medium ${
                      dark ? "text-rose-400" : "text-rose-600"
                    }`}
                  >
                    {dbPickerError}
                  </div>
                  <button
                    type="button"
                    disabled={!connected}
                    onClick={() =>
                      void runDbFieldSearch(
                        dbPickerField.dbTableType ?? 3,
                        dbPickerQuery
                      )
                    }
                    className="btn-tonal inline-flex items-center gap-1.5 h-7 px-3 rounded-[8px] text-[11.5px] font-semibold cursor-pointer disabled:opacity-45"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Thử lại</span>
                  </button>
                </div>
              ) : dbPickerResults.length === 0 ? (
                <div className="py-10 px-4 text-center text-[12px] ink-muted">
                  {dbPickerQuery.trim()
                    ? `Không có bản ghi nào khớp "${dbPickerQuery}"`
                    : "Nhập từ khóa để tìm kiếm bản ghi trong cơ sở dữ liệu FM27."}
                </div>
              ) : (
                dbPickerResults.map((item) => {
                  const itemKind = dbTableTypeToKind(
                    item.tableType ?? dbPickerField?.dbTableType
                  );
                  return (
                    <button
                      key={`${item.refKey}_${item.dbIndex ?? item.uid}`}
                      type="button"
                      disabled={dbPickerSubmitting}
                      onClick={() => void handleSelectDbRecord(item)}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-[9px] text-left text-[12.5px] row-interactive ink-primary transition cursor-pointer disabled:opacity-50"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate font-medium">{item.name}</span>
                        {inferIsWomenEntity({
                          name: item.name,
                          kind: itemKind,
                          isFemale: item.isFemale,
                        }) && (
                          <span
                            title="Bóng đá nữ (Women's Football)"
                            className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold leading-none shrink-0 whitespace-nowrap ${getWomenBadgeClass(
                              dark
                            )}`}
                          >
                            {getWomenBadgeLabel(itemKind)}
                          </span>
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1.5 shrink-0 text-[10.5px] font-mono-code tabular-nums ink-muted">
                        {item.uid > 0 ? (
                          <span>#{item.uid}</span>
                        ) : item.dbIndex !== undefined ? (
                          <span>idx {item.dbIndex}</span>
                        ) : null}
                        {dbPickerSubmitting ? (
                          <Loader2 className="w-3 h-3 animate-spin text-accent" />
                        ) : (
                          <Check className="w-3.5 h-3.5 text-accent opacity-75" />
                        )}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={dbPickerSubmitting}
                onClick={() => setDbPickerField(null)}
                className="btn-tonal h-8 px-4 rounded-[9px] text-[12px] cursor-pointer disabled:opacity-50"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* =================================================================
          NICKNAME MODAL (EventFmxChangeNickname — Pure Tonal Elevation)
         ================================================================= */}
      {showNicknameModal && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !submittingNickname) {
              setShowNicknameModal(false);
            }
          }}
        >
          <div className="surface-modal rounded-[20px] w-full max-w-[410px] p-5 space-y-4 animate-enter">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-accent">
                  Native Event FM27
                </div>
                <h2 className="text-[17px] font-bold ink-primary truncate mt-0.5">
                  Đổi biệt danh
                </h2>
                <div className="text-[12px] ink-muted truncate mt-0.5">
                  {entity.name} · UID #{entity.uid}
                </div>
              </div>
              <button
                type="button"
                disabled={submittingNickname}
                onClick={() => setShowNicknameModal(false)}
                className="btn-ghost w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase tracking-wider ink-muted">
                Biệt danh mới
              </label>
              <input
                type="text"
                autoFocus
                value={nicknameInput}
                onChange={(e) => {
                  setNicknameInput(e.target.value);
                  if (nicknameError) setNicknameError(null);
                }}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleNicknameSubmit();
                  }
                }}
                placeholder="Nhập biệt danh mới (để trống để gỡ biệt danh)..."
                className="surface-well w-full h-9 px-3.5 rounded-[10px] text-[12.5px] ink-primary outline-none placeholder:text-[var(--ink-muted)]"
              />
              {nicknameError && (
                <div
                  className={`text-[11.5px] font-medium px-1 pt-0.5 ${
                    dark ? "text-rose-400" : "text-rose-600"
                  }`}
                >
                  {nicknameError}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={submittingNickname}
                onClick={() => setShowNicknameModal(false)}
                className="btn-tonal h-9 px-4 rounded-[10px] text-[12px] cursor-pointer disabled:opacity-50"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!connected || submittingNickname}
                onClick={handleNicknameSubmit}
                className="btn-primary inline-flex items-center gap-1.5 h-9 px-4 rounded-[10px] text-[12px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submittingNickname ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Tag className="w-3.5 h-3.5" />
                )}
                Áp dụng biệt danh
              </button>
            </div>
          </div>
        </div>
      )}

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
