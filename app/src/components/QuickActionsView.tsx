import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Ban,
  Bookmark,
  Brain,
  Check,
  Cpu,
  ChevronRight,
  ClipboardCheck,
  Download,
  Eye,
  FastForward,
  GraduationCap,
  Handshake,
  Hash,
  HeartHandshake,
  HeartPulse,
  Home,
  Info,
  Loader2,
  Lock,
  Plane,
  Play,
  Save,
  Search,
  ShieldAlert,
  ShieldCheck,
  Shirt,
  Smile,
  Sparkles,
  Target,
  Trash2,
  Upload,
  UserSearch,
  Users,
  WifiOff,
  Wrench,
  X,
  Zap,
} from "lucide-react";
import { bridgeApi, desktopApi } from "../api";
import type {
  ClubAuditResponse,
  PresetEntry,
  PresetItem,
  SquadPlayer,
  StatusResponse,
  ToastMsg,
} from "../types";
import { formatIsoDateDisplay, isValidIsoDate } from "../utils/fieldMeta";
import {
  BUILT_IN_PRESETS,
  getPresetDisplayItems,
  normalizePresetCategory,
  type PresetDisplayItem,
} from "../utils/presets";
import { matchesQuery, normalizeSearch } from "../utils/text";
import { HiddenToolsSection } from "./HiddenToolsSection";
import { RamTurboStudioPanel } from "./RamTurboStudioPanel";

export interface QuickActionsViewProps {
  onRunQuickAction: (action: string, target: string, label: string) => Promise<void>;
  onRunAction?: (
    action: string,
    label: string,
    target: string,
    refKey?: string,
    payload?: string,
    options?: { canonical?: boolean; choiceIndex?: number }
  ) => Promise<void>;
  presets: PresetItem[];
  onDeletePreset: (id: string) => Promise<void>;
  onImportPresets: (items: PresetItem[]) => Promise<void>;
  onToast: (title: string, detail?: string, tone?: ToastMsg["tone"]) => void;
  dark: boolean;
  connected?: boolean;
  readOnlyMode?: boolean;
  status?: StatusResponse | null;
  squad?: SquadPlayer[];
  clubAudit?: ClubAuditResponse | null;
  currencySymbol?: string;
  onRunEvent?: (
    event: string,
    label: string,
    target: string,
    refKey?: string,
    payload?: string,
    payloadType?: "string" | "int" | "bool"
  ) => Promise<void>;
}

type FilterCategory = "all" | "squad" | "game" | "admin" | "presets";

interface ActionSpec {
  action: string;
  execType?: "action" | "event";
  target: "team" | "manager" | "club" | "game";
  canonical?: boolean;
  choiceIndex?: number;
  title: string;
  desc: string;
  icon: React.ElementType;
  tintDark: string;
  tintLight: string;
  confirm?: boolean;
  warningNote?: string;
}

const SQUAD_ACTIONS: ActionSpec[] = [
  {
    action: "TeamRemoveAllInjuries",
    target: "team",
    title: "Chữa chấn thương cả đội",
    desc: "Xóa sạch toàn bộ chấn thương của tất cả cầu thủ trong đội hình hiện tại.",
    icon: HeartPulse,
    tintDark: "text-emerald-300 bg-emerald-500/15",
    tintLight: "text-emerald-700 bg-emerald-500/12",
  },
  {
    action: "TeamRemoveAllBans",
    target: "team",
    title: "Gỡ án treo giò cả đội",
    desc: "Xóa toàn bộ thẻ đỏ, cấm thi đấu và án kỷ luật cho toàn đội.",
    icon: Ban,
    tintDark: "text-amber-300 bg-amber-500/15",
    tintLight: "text-amber-700 bg-amber-500/12",
  },
  {
    action: "TeamRemoveAllUnhappiness",
    target: "team",
    title: "Xóa bất mãn phòng thay đồ",
    desc: "Làm hài lòng toàn bộ cầu thủ đang bất mãn về hợp đồng hay thời gian ra sân.",
    icon: Smile,
    tintDark: "text-sky-300 bg-sky-500/15",
    tintLight: "text-sky-700 bg-sky-500/12",
  },
  {
    action: "TeamResolveGroupUnhappiness",
    target: "team",
    canonical: true,
    title: "Giải quyết bất mãn nhóm",
    desc: "Hóa giải xung đột tập thể và các nhóm cầu thủ đang gây sức ép trong phòng thay đồ.",
    icon: Handshake,
    tintDark: "text-cyan-300 bg-cyan-500/15",
    tintLight: "text-cyan-700 bg-cyan-500/12",
  },
  {
    action: "TeamResolvePlayerConcerns",
    target: "team",
    canonical: true,
    title: "Xử lý lo ngại cầu thủ",
    desc: "Dập tắt nhanh mọi lo ngại cá nhân về vai trò thi đấu, lời hứa hoặc tương lai tại CLB.",
    icon: HeartHandshake,
    tintDark: "text-indigo-300 bg-indigo-500/15",
    tintLight: "text-indigo-700 bg-indigo-500/12",
  },
  {
    action: "TeamChangeAllMorale",
    target: "team",
    title: "Kéo tinh thần cả đội lên Max",
    desc: "Đẩy Morale của toàn bộ cầu thủ lên mức hưng phấn cao nhất ngay lập tức.",
    icon: Sparkles,
    tintDark: "text-blue-300 bg-blue-500/15",
    tintLight: "text-blue-700 bg-blue-500/12",
  },
  {
    action: "TeamImproveTeamCohesion",
    target: "team",
    title: "Tăng độ gắn kết đội hình",
    desc: "Nâng Team Cohesion để các tuyến phối hợp ăn ý ngay từ đầu mùa giải.",
    icon: Users,
    tintDark: "text-teal-300 bg-teal-500/15",
    tintLight: "text-teal-700 bg-teal-500/12",
  },
  {
    action: "TeamMaximiseTacticalUnderstanding",
    target: "team",
    title: "Max thông thạo chiến thuật",
    desc: "Đưa Tactical Familiarity toàn bộ sơ đồ chiến thuật lên 100% lập tức.",
    icon: Brain,
    tintDark: "text-pink-300 bg-pink-500/15",
    tintLight: "text-pink-700 bg-pink-500/12",
  },
];

const GAME_FLOW_TEAM_ACTIONS: ActionSpec[] = [
  {
    action: "EventFmxSaveGame",
    execType: "event",
    target: "game",
    title: "Lưu game nhanh",
    desc: "Kích hoạt lệnh lưu file save FM27 ngay lập tức từ Studio.",
    icon: Save,
    tintDark: "text-emerald-300 bg-emerald-500/15",
    tintLight: "text-emerald-700 bg-emerald-500/12",
  },
  {
    action: "EventFmxRequestInstantResult",
    execType: "event",
    target: "game",
    title: "Đấu nhanh — Instant Result",
    desc: "Yêu cầu nhân FM27 mô phỏng nhanh kết quả trận đấu mà không cần vào sân 3D.",
    icon: FastForward,
    tintDark: "text-amber-300 bg-amber-500/15",
    tintLight: "text-amber-700 bg-amber-500/12",
    confirm: true,
    warningNote: "Mô phỏng nhanh trận đấu sắp tới",
  },
  {
    action: "EventFmxGoOnHoliday",
    execType: "event",
    target: "game",
    title: "Đi nghỉ phép",
    desc: "Đưa HLV vào chế độ Go on Holiday để trợ lý tạm điều hành lịch thi đấu.",
    icon: Plane,
    tintDark: "text-sky-300 bg-sky-500/15",
    tintLight: "text-sky-700 bg-sky-500/12",
  },
  {
    action: "EventFmxReturnFromHoliday",
    execType: "event",
    target: "game",
    title: "Kết thúc nghỉ phép",
    desc: "Quay trở lại nắm quyền điều hành CLB ngay lập tức từ chế độ nghỉ phép.",
    icon: Home,
    tintDark: "text-teal-300 bg-teal-500/15",
    tintLight: "text-teal-700 bg-teal-500/12",
  },
  {
    action: "TeamSetRecommendedMentoringGroups",
    execType: "action",
    target: "team",
    title: "Tối ưu nhóm Mentoring",
    desc: "Tự động sắp xếp lại các nhóm kèm cặp tài năng trẻ tối ưu nhất cho đội một.",
    icon: GraduationCap,
    tintDark: "text-violet-300 bg-violet-500/15",
    tintLight: "text-violet-700 bg-violet-500/12",
  },
  {
    action: "TeamSetRecommendedTrainingIntensity",
    execType: "action",
    target: "team",
    title: "Tối ưu cường độ tập luyện",
    desc: "Tự động cân bằng cường độ tập luyện theo thể trạng nhằm hạn chế chấn thương.",
    icon: Activity,
    tintDark: "text-indigo-300 bg-indigo-500/15",
    tintLight: "text-indigo-700 bg-indigo-500/12",
  },
];

const IGE_ADMIN_ACTIONS: ActionSpec[] = [
  {
    action: "BecomeUnsackable",
    target: "manager",
    title: "Bất tử ghế HLV (Unsackable)",
    desc: "Ban lãnh đạo sẽ không bao giờ sa thải bạn dù kết quả thi đấu ra sao.",
    icon: ShieldCheck,
    tintDark: "text-violet-300 bg-violet-500/15",
    tintLight: "text-violet-700 bg-violet-500/12",
    confirm: true,
    warningNote: "Cờ lưu vĩnh viễn vào save",
  },
  {
    action: "TeamContainerShowAllPlayersInSearch",
    target: "club",
    title: "Hiện mọi cầu thủ khi tìm kiếm",
    desc: "Bỏ giới hạn tầm tuyển trạch, hiển thị toàn bộ cầu thủ trong Player Search.",
    icon: Eye,
    tintDark: "text-cyan-300 bg-cyan-500/15",
    tintLight: "text-cyan-700 bg-cyan-500/12",
  },
  {
    action: "TeamContainerShowAllStaffInSearch",
    target: "club",
    title: "Hiện mọi nhân sự khi tìm kiếm",
    desc: "Hiển thị toàn bộ HLV, tuyển trạch viên & bác sĩ trong Staff Search.",
    icon: UserSearch,
    tintDark: "text-indigo-300 bg-indigo-500/15",
    tintLight: "text-indigo-700 bg-indigo-500/12",
  },
  {
    action: "TeamContainerAllowSquadRegistrationAnytime",
    target: "club",
    title: "Đăng ký đội hình mọi lúc",
    desc: "Mở khóa quyền chỉnh danh sách đăng ký thi đấu bất kỳ ngày nào trong mùa.",
    icon: ClipboardCheck,
    tintDark: "text-sky-300 bg-sky-500/15",
    tintLight: "text-sky-700 bg-sky-500/12",
    confirm: true,
    warningNote: "Cờ lưu vĩnh viễn vào save",
  },
  {
    action: "TeamContainerAllowSquadNumbersAnytime",
    target: "club",
    title: "Đổi số áo mọi lúc",
    desc: "Cho phép thay đổi số áo cầu thủ tự do ngay cả ngoài kỳ đăng ký.",
    icon: Hash,
    tintDark: "text-rose-300 bg-rose-500/15",
    tintLight: "text-rose-700 bg-rose-500/12",
    confirm: true,
    warningNote: "Cờ lưu vĩnh viễn vào save",
  },
  {
    action: "TeamContainerAllowLicensedKits",
    target: "club",
    title: "Mở khóa sửa áo đấu bản quyền",
    desc: "Bật/tắt tùy chọn áo đấu bản quyền cho CLB đang quản lý. Để xem trạng thái trực tiếp và chỉnh màu áo cho bất kỳ CLB nào, vào CLB → Áo đấu.",
    icon: Shirt,
    tintDark: "text-emerald-300 bg-emerald-500/15",
    tintLight: "text-emerald-700 bg-emerald-500/12",
  },
  {
    action: "ClubRemoveBoardObjective",
    target: "club",
    title: "Xóa mục tiêu Ban lãnh đạo",
    desc: "Gỡ bỏ các kỳ vọng/mục tiêu khắt khe từ Ban lãnh đạo CLB.",
    icon: Target,
    tintDark: "text-amber-300 bg-amber-500/15",
    tintLight: "text-amber-700 bg-amber-500/12",
    confirm: true,
    warningNote: "Thay đổi trực tiếp mục tiêu CLB",
  },
  {
    action: "ClubRemoveSupporterObjective",
    target: "club",
    title: "Xóa mục tiêu Cổ động viên",
    desc: "Gỡ bỏ áp lực và mục tiêu từ hội cổ động viên của CLB.",
    icon: AlertTriangle,
    tintDark: "text-orange-300 bg-orange-500/15",
    tintLight: "text-orange-700 bg-orange-500/12",
    confirm: true,
    warningNote: "Thay đổi trực tiếp mục tiêu CLB",
  },
];

interface ActionPreviewDiffRow {
  subject: string;
  before: string;
  after: string;
}

interface ActionLivePreview {
  scopeLabel: string;
  beforeHeadline: string;
  beforeDetails: string[];
  afterHeadline: string;
  afterDetails: string[];
  affectedRows: ActionPreviewDiffRow[];
  affectedOverflow: number;
  revertNote: string;
}

function buildActionLivePreview(
  spec: ActionSpec,
  ctx: {
    status?: StatusResponse | null;
    squad: SquadPlayer[];
    clubAudit?: ClubAuditResponse | null;
    connected: boolean;
  }
): ActionLivePreview {
  const clubName = ctx.status?.club?.name || "CLB hiện tại";
  const mgrName = ctx.status?.manager?.name || "HLV của bạn";
  const rawDate = ctx.status?.gameDate?.trim() || "";
  const gameDateLabel = rawDate
    ? isValidIsoDate(rawDate)
      ? formatIsoDateDisplay(rawDate)
      : rawDate
    : "Chưa rõ ngày save";
  const squad = ctx.squad;
  const auditPlayers = ctx.clubAudit?.players ?? [];
  const totalPlayers = squad.length || auditPlayers.length || ctx.status?.squadCount || 0;
  const scopeBase =
    spec.target === "manager"
      ? `HLV ${mgrName} · ${clubName}`
      : spec.target === "game"
      ? `Save ${clubName} · ${gameDateLabel}`
      : spec.target === "club"
      ? `CLB ${clubName}${ctx.status?.club?.uid ? ` (#${ctx.status.club.uid})` : ""}`
      : `Đội một ${clubName} · ${totalPlayers} cầu thủ`;

  const nativeNote = spec.warningNote
    ? `${spec.warningNote}. Lệnh chạy trực tiếp trong nhân C++ của FM27 — hãy lưu file save trước nếu muốn quay lại trạng thái cũ.`
    : "Thực thi trực tiếp bằng lệnh gốc của FM27 (không lưu trong Kho gốc — nên lưu file save trước khi chạy).";

  const make = (
    beforeHeadline: string,
    beforeDetails: string[],
    afterHeadline: string,
    afterDetails: string[],
    affectedRows: ActionPreviewDiffRow[] = [],
    affectedOverflow = 0
  ): ActionLivePreview => ({
    scopeLabel: scopeBase,
    beforeHeadline,
    beforeDetails,
    afterHeadline,
    afterDetails,
    affectedRows,
    affectedOverflow,
    revertNote: nativeNote,
  });

  if (!ctx.connected) {
    return make(
      "Chưa kết nối tới Football Manager 27",
      ["Kết nối FM27 và nạp Save để đọc trạng thái trực tiếp trước khi chạy."],
      spec.title,
      [spec.desc]
    );
  }

  switch (spec.action) {
    case "TeamRemoveAllInjuries": {
      const injuredFromAudit = auditPlayers.filter((p) => p.isInjured);
      const injured =
        injuredFromAudit.length > 0
          ? injuredFromAudit.map((p) => ({
              name: p.name,
              pos: p.position,
              detail: p.injuryText?.trim() || "Đang chấn thương",
            }))
          : squad
              .filter((p) => p.isInjured || Boolean(p.injuryText?.trim()))
              .map((p) => ({
                name: p.name,
                pos: p.position,
                detail: p.injuryText?.trim() || "Đang chấn thương",
              }));
      const rows = injured.slice(0, 8).map((p) => ({
        subject: p.pos ? `${p.name} (${p.pos})` : p.name,
        before: p.detail,
        after: "Khỏe mạnh · Sẵn sàng thi đấu",
      }));
      return make(
        injured.length > 0
          ? `${injured.length}/${totalPlayers} cầu thủ đang chấn thương`
          : `0/${totalPlayers} cầu thủ đang chấn thương`,
        injured.length > 0
          ? [
              `Hiện có ${injured.length} ca chấn thương không thể ra sân trong đội một.`,
            ]
          : ["Đội một hiện không ghi nhận ca chấn thương nào."],
        "0 ca chấn thương · Toàn đội khỏe mạnh",
        [
          "Xóa sạch toàn bộ chấn thương hiện có và đưa các cầu thủ trở lại tập luyện/thi đấu ngay lập tức.",
        ],
        rows,
        Math.max(0, injured.length - rows.length)
      );
    }

    case "TeamRemoveAllBans": {
      const bannedFromAudit = auditPlayers.filter((p) => p.suspensions > 0);
      const banned =
        bannedFromAudit.length > 0
          ? bannedFromAudit.map((p) => ({
              name: p.name,
              pos: p.position,
              count: p.suspensions,
            }))
          : squad
              .filter((p) => (p.suspensions ?? 0) > 0)
              .map((p) => ({
                name: p.name,
                pos: p.position,
                count: p.suspensions ?? 1,
              }));
      const rows = banned.slice(0, 8).map((p) => ({
        subject: p.pos ? `${p.name} (${p.pos})` : p.name,
        before: `Treo giò ${p.count} trận`,
        after: "Hết án treo giò (0 trận)",
      }));
      return make(
        banned.length > 0
          ? `${banned.length}/${totalPlayers} cầu thủ đang bị treo giò`
          : `0/${totalPlayers} cầu thủ bị treo giò`,
        banned.length > 0
          ? [`Có ${banned.length} cầu thủ đang nhận án phạt thẻ hoặc kỷ luật.`]
          : ["Hiện không phát hiện cầu thủ nào đang bị treo giò."],
        "Gỡ sạch toàn bộ án treo giò",
        ["Xóa toàn bộ thẻ đỏ, cấm thi đấu và án phạt kỷ luật của toàn đội một."],
        rows,
        Math.max(0, banned.length - rows.length)
      );
    }

    case "TeamRemoveAllUnhappiness":
    case "TeamResolveGroupUnhappiness":
    case "TeamResolvePlayerConcerns": {
      const unhappy = auditPlayers.filter((p) => p.unhappy);
      const rows = unhappy.slice(0, 8).map((p) => ({
        subject: p.position ? `${p.name} (${p.position})` : p.name,
        before: `Đang bất mãn (Tinh thần: ${p.moraleText?.trim() || `${p.morale}/20`})`,
        after: "Hết bất mãn · Hài lòng tại CLB",
      }));
      return make(
        unhappy.length > 0
          ? `${unhappy.length}/${totalPlayers} cầu thủ đang bất mãn`
          : `Không ghi nhận bất mãn nghiêm trọng (${totalPlayers} cầu thủ)`,
        unhappy.length > 0
          ? [
              "Các cầu thủ có vấn đề tâm lý / yêu cầu thời gian thi đấu hoặc hợp đồng đang ảnh hưởng phòng thay đồ.",
            ]
          : [
              "Có thể vẫn còn các lo ngại nhỏ hoặc xung đột nhóm nội bộ trong phòng thay đồ FM27.",
            ],
        spec.action === "TeamResolveGroupUnhappiness"
          ? "Hòa giải toàn bộ xung đột nhóm"
          : spec.action === "TeamResolvePlayerConcerns"
          ? "Dập tắt mọi lo ngại cá nhân"
          : "Xóa sạch toàn bộ bất mãn phòng thay đồ",
        [spec.desc],
        rows,
        Math.max(0, unhappy.length - rows.length)
      );
    }

    case "TeamChangeAllMorale": {
      const src =
        squad.length > 0
          ? squad.map((p) => ({
              name: p.name,
              pos: p.position,
              morale: p.morale ?? 0,
              moraleText: p.moraleText?.trim() || "",
            }))
          : auditPlayers.map((p) => ({
              name: p.name,
              pos: p.position,
              morale: p.morale,
              moraleText: p.moraleText?.trim() || "",
            }));
      const notPeak = src.filter((p) => {
        const norm = normalizeSearch(p.moraleText);
        if (norm && /(tuyet voi|superb|perfec|rat cao)/.test(norm)) return false;
        if (p.morale >= 19) return false;
        return Boolean(p.moraleText || p.morale > 0);
      });
      const rows = notPeak.slice(0, 8).map((p) => ({
        subject: p.pos ? `${p.name} (${p.pos})` : p.name,
        before: p.moraleText || `${p.morale}/20`,
        after: "Tuyệt vời (Max Morale)",
      }));
      return make(
        notPeak.length > 0
          ? `${notPeak.length}/${totalPlayers} cầu thủ chưa đạt Morale tối đa`
          : `Toàn bộ ${totalPlayers} cầu thủ đang có tinh thần tốt`,
        [
          notPeak.length > 0
            ? "Nhiều cầu thủ đang ở mức tinh thần trung bình hoặc thấp, có thể ảnh hưởng phong độ trận đấu."
            : "Tất cả cầu thủ hiện đã có tinh thần khá cao.",
        ],
        `100% đội hình (${totalPlayers} cầu thủ) lên Max Morale`,
        ["Đẩy chỉ số Morale của toàn bộ cầu thủ đội một lên mức hưng phấn cao nhất."],
        rows,
        Math.max(0, notPeak.length - rows.length)
      );
    }

    case "TeamImproveTeamCohesion":
      return make(
        `Độ gắn kết hiện tại của ${clubName}`,
        [
          `Áp dụng cho toàn bộ ${totalPlayers} cầu thủ đội một (Team Cohesion theo tiến trình mùa giải hiện tại).`,
        ],
        "Tăng mạnh Team Cohesion toàn đội",
        ["Đẩy độ ăn ý giữa các tuyến và sự gắn kết phòng thay đồ lên mức tối ưu."],
        [{ subject: `Đội một ${clubName}`, before: "Team Cohesion hiện tại", after: "Gắn kết cao / Tối đa" }]
      );

    case "TeamMaximiseTacticalUnderstanding":
      return make(
        `Độ thông thạo chiến thuật hiện tại của ${clubName}`,
        [
          `Các sơ đồ chiến thuật đang tập của ${totalPlayers} cầu thủ sẽ được cập nhật đồng loạt.`,
        ],
        "Tactical Familiarity → 100%",
        ["Toàn bộ thanh thông thạo chiến thuật (Mentality, Passing, Pressing, Formation...) đạt 100%."],
        [{ subject: `Sơ đồ chiến thuật ${clubName}`, before: "Đang rèn luyện", after: "100% Thông thạo (Fluid)" }]
      );

    case "EventFmxSaveGame":
      return make(
        `Ngày trong save: ${gameDateLabel}`,
        [
          ctx.status?.lastSaveDate
            ? `Lần lưu gần nhất: ${ctx.status.lastSaveDate}`
            : `Đang chơi save CLB ${clubName} (HLV ${mgrName}).`,
        ],
        "Lưu ngay file Save FM27 hiện tại",
        ["Gửi sự kiện lưu game trực tiếp vào FM27 giống thao tác Ctrl+S trong game."]
      );

    case "EventFmxRequestInstantResult":
      return make(
        `Chế độ trận đấu hiện tại · ${gameDateLabel}`,
        ["FM27 sẽ đưa bạn vào màn hình trận đấu 3D bình thường khi nhấn Continue."],
        "Kích hoạt mô phỏng nhanh (Instant Result)",
        ["Bỏ qua màn hình sân 3D và cho nhân FM27 tính ngay kết quả trận đấu kế tiếp."]
      );

    case "EventFmxGoOnHoliday":
      return make(
        `HLV ${mgrName} đang trực tiếp cầm quân`,
        [`Đang điều hành ${clubName} tại ngày ${gameDateLabel}.`],
        "Chuyển sang chế độ Đi nghỉ phép (Go on Holiday)",
        ["Trợ lý HLV sẽ tạm thời tiếp quản lịch thi đấu & nhấn Continue cho đến khi bạn quay lại."]
      );

    case "EventFmxReturnFromHoliday":
      return make(
        `Trạng thái nghỉ phép của HLV ${mgrName}`,
        [`Nếu đang Go on Holiday, trợ lý đang tạm điều hành ${clubName}.`],
        "Kết thúc nghỉ phép · Lấy lại quyền điều hành",
        ["Ngắt ngay chế độ nghỉ phép và trả quyền cầm quân về cho bạn."]
      );

    case "TeamSetRecommendedMentoringGroups":
      return make(
        `Nhóm Mentoring hiện tại của ${clubName}`,
        [`Thiết lập nhóm kèm cặp thủ công hiện có trong đội một (${totalPlayers} cầu thủ).`],
        "Sắp xếp lại nhóm Mentoring tối ưu",
        ["Tự động ghép các trụ cột có tính cách tốt kèm cặp nhóm cầu thủ trẻ theo gợi ý AI FM27."]
      );

    case "TeamSetRecommendedTrainingIntensity":
      return make(
        `Cường độ tập luyện hiện tại của ${clubName}`,
        [`Mức cường độ tập theo từng nấc thể trạng của ${totalPlayers} cầu thủ.`],
        "Tối ưu cường độ tập tự động",
        ["Cân bằng khối lượng tập theo mức Condition nhằm giảm nguy cơ quá tải và chấn thương."]
      );

    case "BecomeUnsackable":
      return make(
        `HLV ${mgrName} · Chế độ tiêu chuẩn`,
        [
          `Ban lãnh đạo ${clubName} vẫn đánh giá niềm tin và có thể sa thải bạn nếu chuỗi kết quả tệ.`,
        ],
        "Bất tử ghế HLV (Unsackable = BẬT)",
        [
          `Gắn cờ Unsackable vĩnh viễn cho HLV ${mgrName} trong file save hiện tại — không bao giờ bị sa thải.`,
        ],
        [{ subject: `Ghế HLV (${mgrName})`, before: "Có thể bị sa thải", after: "Bất tử (Unsackable)" }]
      );

    case "TeamContainerShowAllPlayersInSearch":
      return make(
        "Player Search bị giới hạn theo gói tuyển trạch",
        [`${clubName} chỉ thấy cầu thủ trong phạm vi Scouting Package hiện tại.`],
        "Mở toàn bộ cầu thủ trong Player Search",
        ["Gỡ giới hạn tầm tuyển trạch, hiển thị 100% cầu thủ trong cơ sở dữ liệu khi tìm kiếm."]
      );

    case "TeamContainerShowAllStaffInSearch":
      return make(
        "Staff Search bị giới hạn theo phạm vi CLB",
        [`${clubName} chỉ thấy danh sách nhân sự trong phạm vi tuyển dụng bình thường.`],
        "Mở toàn bộ nhân sự trong Staff Search",
        ["Hiển thị toàn bộ HLV, tuyển trạch viên, bác sĩ & chuyên gia phân tích trong database."]
      );

    case "TeamContainerAllowSquadRegistrationAnytime":
      return make(
        "Đăng ký đội hình bị khóa ngoài kỳ chuyển nhượng",
        [`Chỉ được đổi danh sách đăng ký thi đấu của ${clubName} khi cửa sổ đăng ký mở.`],
        "Mở khóa đăng ký đội hình mọi lúc",
        ["Cho phép chỉnh sửa danh sách đăng ký cầu thủ vào bất kỳ ngày nào trong mùa giải."]
      );

    case "TeamContainerAllowSquadNumbersAnytime":
      return make(
        "Số áo thi đấu bị khóa sau khi nộp danh sách",
        [`Không thể đổi số áo cầu thủ ${clubName} ngoài thời điểm nộp số áo đầu mùa.`],
        "Cho phép đổi số áo mọi lúc",
        ["Mở khóa chỉnh sửa số áo cầu thủ tự do bất cứ lúc nào trong mùa giải."]
      );

    case "TeamContainerAllowLicensedKits":
      return make(
        "Tùy chọn áo đấu bản quyền của CLB",
        [
          `Các CLB có bản quyền như ${clubName} sẽ chặn đổi màu áo khi tùy chọn này đang bật.`,
          "Lệnh này là công tắc bật/tắt. Để xem trạng thái hiện tại và chỉnh màu áo trực tiếp, hãy mở tab CLB → Áo đấu.",
        ],
        "Đảo trạng thái áo đấu bản quyền",
        ["Tắt áo bản quyền để tự do đổi màu áo và áp dụng vào trận 3D (hoặc bật lại mẫu chính thức nếu đã tắt)."]
      );

    case "ClubRemoveBoardObjective":
      return make(
        `Mục tiêu hiện tại của Ban lãnh đạo ${clubName}`,
        ["CLB đang chịu các chỉ tiêu bắt buộc về thứ hạng, danh hiệu và chính sách chuyển nhượng từ BĐH."],
        "Gỡ bỏ mục tiêu Ban lãnh đạo",
        ["Xóa các yêu cầu/mục tiêu khắt khe hiện tại của Ban lãnh đạo CLB."]
      );

    case "ClubRemoveSupporterObjective":
      return make(
        `Mục tiêu hiện tại của Hội CĐV ${clubName}`,
        ["Đội bóng đang chịu áp lực kỳ vọng về lối chơi, derby và thành tích từ cổ động viên."],
        "Gỡ bỏ mục tiêu Cổ động viên",
        ["Xóa bỏ các mục tiêu và áp lực đánh giá từ nhóm CĐV của CLB."]
      );

    default:
      return make(
        `Trạng thái hiện tại · ${scopeBase}`,
        ["Thực thi trực tiếp lên dữ liệu save FM27 đang mở."],
        spec.title,
        [spec.desc]
      );
  }
}

function getPresetFieldCount(p: PresetItem, currencySymbol = "£"): number {
  return getPresetDisplayItems(p, currencySymbol).length;
}

function getCategoryBadgeCls(category: string, dark: boolean): string {
  const c = category.toLowerCase();
  if (c === "club") return "bg-accent-soft text-accent";
  if (c === "staff") {
    return dark
      ? "bg-violet-500/15 text-violet-300"
      : "bg-violet-500/12 text-violet-700";
  }
  if (c === "competition") {
    return dark
      ? "bg-amber-500/15 text-amber-300"
      : "bg-amber-500/12 text-amber-700";
  }
  if (c === "nation") {
    return dark
      ? "bg-teal-500/15 text-teal-300"
      : "bg-teal-500/12 text-teal-700";
  }
  return dark
    ? "bg-sky-500/15 text-sky-300"
    : "bg-sky-500/12 text-sky-700";
}

function matchesActionQuery(spec: ActionSpec, query: string): boolean {
  if (!query.trim()) return true;
  return matchesQuery(
    `${spec.title} ${spec.desc} ${spec.action} ${spec.warningNote ?? ""}`,
    query
  );
}

const BENEFICIAL_ACTION_ID_RX =
  /(heal|removeallinjur|remove.*injur|removeallban|remove.*ban|removeallunhapp|remove.*unhapp|resolve.*unhapp|resolve.*concern|max.*morale|changeallmorale|fitness)/i;

const BENEFICIAL_ACTION_LABEL_RX =
  /(heal|chua chan thuong|xoa bat man|giai quyet bat man|go an treo gio|max.*morale|tinh than.*max|the luc|fitness)/i;

const DESTRUCTIVE_ACTION_ID_RX =
  /(bankrupt|destroy|unhappy|sack|terminate|injure|ban|suspend|swap|move|remove.*objective)/i;

const DESTRUCTIVE_ACTION_LABEL_RX =
  /(bankrupt|destroy|unhappy|sack|terminate|injure|suspend|pha huy|pha san|sa thai|cham dut|bat man|cam thi dau|treo gio|swap|move)/i;

function isDestructiveOrIrreversibleAction(spec: ActionSpec): boolean {
  const normAction = normalizeSearch(spec.action);
  const normLabel = normalizeSearch(spec.title);
  if (
    BENEFICIAL_ACTION_ID_RX.test(normAction) ||
    BENEFICIAL_ACTION_LABEL_RX.test(normLabel)
  ) {
    return false;
  }
  if (
    DESTRUCTIVE_ACTION_ID_RX.test(normAction) ||
    DESTRUCTIVE_ACTION_LABEL_RX.test(normLabel)
  ) {
    return true;
  }
  return Boolean(spec.confirm);
}

function matchesPresetQuery(p: PresetItem, query: string): boolean {
  if (!query.trim()) return true;
  return matchesQuery(`${p.name} ${p.category} ${p.description}`, query);
}

type QuickActionsTab = "commands" | "ram" | "hidden";
const QUICK_ACTIONS_TAB_KEY = "fm27.quickActions.mainTab";

export const QuickActionsView: React.FC<QuickActionsViewProps> = ({
  onRunQuickAction,
  onRunAction,
  presets,
  onDeletePreset,
  onImportPresets,
  onToast,
  dark,
  connected,
  readOnlyMode = false,
  status,
  squad = [],
  clubAudit,
  currencySymbol = "£",
  onRunEvent,
}) => {
  const isOffline = connected === false;
  const isReadOnly = Boolean(readOnlyMode);
  const isExecutionBlocked = isOffline || isReadOnly;
  const rootRef = useRef<HTMLDivElement | null>(null);

  const [activeCategory, setActiveCategory] = useState<FilterCategory>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [runningMap, setRunningMap] = useState<Record<string, boolean>>({});
  const [appliedMap, setAppliedMap] = useState<Record<string, boolean>>({});
  const [confirmAction, setConfirmAction] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [mainTab, setMainTab] = useState<QuickActionsTab>(() => {
    try {
      const saved = window.localStorage.getItem(QUICK_ACTIONS_TAB_KEY);
      if (saved === "commands" || saved === "ram" || saved === "hidden") return saved;
    } catch {
      // ignore storage errors
    }
    return "commands";
  });
  const selectMainTab = (tab: QuickActionsTab) => {
    setMainTab(tab);
    try {
      window.localStorage.setItem(QUICK_ACTIONS_TAB_KEY, tab);
    } catch {
      // ignore storage errors
    }
  };
  const [previewBeforeRun, setPreviewBeforeRun] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem("fm27.quickActions.previewBeforeRun");
      if (saved === "0" || saved === "false") return false;
    } catch {
      // ignore storage errors
    }
    return true;
  });
  const [previewActionSpec, setPreviewActionSpec] = useState<ActionSpec | null>(null);
  const [inspectedPreset, setInspectedPreset] = useState<PresetItem | null>(null);
  const [presetSearch, setPresetSearch] = useState("");
  const [presetGroupFilter, setPresetGroupFilter] = useState<string>("all");
  const [portalAccent, setPortalAccent] = useState<string | undefined>(undefined);

  const syncPortalAccent = () => {
    const accentHost = rootRef.current?.closest("[data-accent]");
    setPortalAccent(accentHost?.getAttribute("data-accent") || undefined);
  };

  const togglePreviewBeforeRun = () => {
    setPreviewBeforeRun((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(
          "fm27.quickActions.previewBeforeRun",
          next ? "1" : "0"
        );
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const openActionPreview = (spec: ActionSpec) => {
    syncPortalAccent();
    setPreviewActionSpec(spec);
  };

  const openPresetDetail = (preset: PresetItem) => {
    syncPortalAccent();
    setPresetSearch("");
    setPresetGroupFilter("all");
    setInspectedPreset(preset);
  };

  const fileInputRef = useRef<HTMLInputElement>(null);
  const timersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const confirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deleteConfirmTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runningRef = useRef<Record<string, boolean>>({});

  useEffect(() => {
    return () => {
      Object.values(timersRef.current).forEach(clearTimeout);
      if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
      if (deleteConfirmTimerRef.current) {
        clearTimeout(deleteConfirmTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isExecutionBlocked) {
      if (confirmTimerRef.current) {
        clearTimeout(confirmTimerRef.current);
        confirmTimerRef.current = null;
      }
      setConfirmAction(null);
    }
  }, [isExecutionBlocked]);

  useEffect(() => {
    if (!confirmAction && !confirmDeleteId && !previewActionSpec && !inspectedPreset) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (inspectedPreset) {
          setInspectedPreset(null);
          return;
        }
        if (previewActionSpec) {
          if (!runningRef.current[previewActionSpec.action]) {
            setPreviewActionSpec(null);
          }
          return;
        }
        if (confirmTimerRef.current) {
          clearTimeout(confirmTimerRef.current);
          confirmTimerRef.current = null;
        }
        if (deleteConfirmTimerRef.current) {
          clearTimeout(deleteConfirmTimerRef.current);
          deleteConfirmTimerRef.current = null;
        }
        setConfirmAction(null);
        setConfirmDeleteId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmAction, confirmDeleteId, previewActionSpec, inspectedPreset]);

  const clearConfirm = () => {
    if (confirmTimerRef.current) {
      clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
    setConfirmAction(null);
  };

  const armConfirm = (actionKey: string) => {
    setConfirmAction(actionKey);
    if (confirmTimerRef.current) clearTimeout(confirmTimerRef.current);
    confirmTimerRef.current = setTimeout(() => {
      confirmTimerRef.current = null;
      setConfirmAction((cur) => (cur === actionKey ? null : cur));
    }, 6000);
  };

  const clearDeleteConfirm = () => {
    if (deleteConfirmTimerRef.current) {
      clearTimeout(deleteConfirmTimerRef.current);
      deleteConfirmTimerRef.current = null;
    }
    setConfirmDeleteId(null);
  };

  const armDeleteConfirm = (id: string) => {
    setConfirmDeleteId(id);
    if (deleteConfirmTimerRef.current) {
      clearTimeout(deleteConfirmTimerRef.current);
    }
    deleteConfirmTimerRef.current = setTimeout(() => {
      deleteConfirmTimerRef.current = null;
      setConfirmDeleteId((cur) => (cur === id ? null : cur));
    }, 6000);
  };

  const executeAction = async (spec: ActionSpec, bypassConfirm = false) => {
    if (isExecutionBlocked || runningRef.current[spec.action]) return;

    if (!bypassConfirm && spec.confirm && confirmAction !== spec.action) {
      armConfirm(spec.action);
      return;
    }

    clearConfirm();
    runningRef.current[spec.action] = true;
    setRunningMap((prev) => ({ ...prev, [spec.action]: true }));
    try {
      if (spec.execType === "event") {
        if (onRunEvent) {
          await onRunEvent(spec.action, spec.title, spec.target);
        } else {
          const res = await bridgeApi.runEvent(spec.action, spec.target);
          if (!res.ok) {
            throw new Error(res.error || "Không thể gửi sự kiện tới FM27");
          }
          onToast(
            spec.title,
            "Đã gửi sự kiện thành công tới nhân FM27.",
            "success"
          );
        }
      } else if (spec.canonical || spec.choiceIndex !== undefined) {
        const actionOpts: { canonical?: boolean; choiceIndex?: number } = {
          ...(spec.canonical !== undefined ? { canonical: spec.canonical } : {}),
          ...(spec.choiceIndex !== undefined
            ? { choiceIndex: spec.choiceIndex }
            : {}),
        };
        if (onRunAction) {
          await onRunAction(
            spec.action,
            spec.title,
            spec.target,
            undefined,
            undefined,
            actionOpts
          );
        } else {
          const res = await bridgeApi.runAction(
            spec.action,
            spec.target,
            undefined,
            undefined,
            actionOpts
          );
          if (!res.ok) {
            throw new Error(res.error || "Không thể thực thi lệnh tới FM27");
          }
          onToast(
            `Đã thực thi: ${spec.title}`,
            res.message || `ActionID: ${spec.action}`,
            "success"
          );
        }
      } else {
        await onRunQuickAction(spec.action, spec.target, spec.title);
      }

      setAppliedMap((prev) => ({ ...prev, [spec.action]: true }));
      if (timersRef.current[spec.action]) {
        clearTimeout(timersRef.current[spec.action]);
      }
      timersRef.current[spec.action] = setTimeout(() => {
        setAppliedMap((prev) => {
          const next = { ...prev };
          delete next[spec.action];
          return next;
        });
      }, 2500);
    } catch (err) {
      // Only show fallback toast if direct bridgeApi fallback failed (App displays toast for onRunQuickAction / onRunAction / onRunEvent)
      const usedDirectEventFallback = spec.execType === "event" && !onRunEvent;
      const usedDirectActionFallback =
        spec.execType !== "event" &&
        (Boolean(spec.canonical) || spec.choiceIndex !== undefined) &&
        !onRunAction;
      if (usedDirectEventFallback || usedDirectActionFallback) {
        onToast(
          `Không thể thực thi: ${spec.title}`,
          err instanceof Error ? err.message : String(err),
          "error"
        );
      }
    } finally {
      runningRef.current[spec.action] = false;
      setRunningMap((prev) => {
        const next = { ...prev };
        delete next[spec.action];
        return next;
      });
    }
  };

  const handleExportPresets = async () => {
    if (presets.length === 0) {
      onToast(
        "Chưa có Preset cá nhân để xuất",
        "Hãy lưu ít nhất 1 Preset từ Trình sửa trước.",
        "info"
      );
      return;
    }
    try {
      const filename = `fm27-studio-presets-${new Date()
        .toISOString()
        .slice(0, 10)}.json`;
      const payload = JSON.stringify(presets, null, 2);
      const res = await desktopApi.exportJsonFile(filename, payload);
      onToast(
        `Đã xuất ${presets.length} Preset ra JSON`,
        res.method === "native" && res.path
          ? `Đã lưu tại: ${res.path}`
          : `${filename} · Bạn có thể chia sẻ hoặc nhập lại bất kỳ lúc nào.`,
        "success"
      );
    } catch (e) {
      onToast(
        "Lỗi xuất Preset",
        e instanceof Error ? e.message : String(e),
        "error"
      );
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : [parsed];
      const valid: PresetItem[] = [];
      let skippedPresets = 0;
      let skippedEmptyEntries = 0;

      const takenIds = new Set<string>([
        ...BUILT_IN_PRESETS.map((p) => p.id),
        ...presets.map((p) => p.id),
      ]);

      const mintUniqueId = (): string => {
        let id = "";
        do {
          id = `pr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        } while (takenIds.has(id));
        return id;
      };

      for (const raw of list) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
          skippedPresets += 1;
          continue;
        }
        const obj = raw as Record<string, unknown>;
        const name = typeof obj.name === "string" ? obj.name.trim() : "";

        // Validate `values` strictly as non-null plain object & reject empty "" values
        const cleanValues: Record<string, string | number | boolean> = {};
        if (
          typeof obj.values === "object" &&
          obj.values !== null &&
          !Array.isArray(obj.values)
        ) {
          for (const [k, v] of Object.entries(
            obj.values as Record<string, unknown>
          )) {
            const key = k.trim();
            if (!key) {
              skippedEmptyEntries += 1;
              continue;
            }
            if (typeof v === "string") {
              const trimmedVal = v.trim();
              if (!trimmedVal) {
                skippedEmptyEntries += 1;
                continue;
              }
              cleanValues[key] = trimmedVal;
            } else if (typeof v === "number") {
              if (!Number.isFinite(v)) {
                skippedEmptyEntries += 1;
                continue;
              }
              cleanValues[key] = v;
            } else if (typeof v === "boolean") {
              cleanValues[key] = v;
            } else {
              skippedEmptyEntries += 1;
            }
          }
        }

        // Sanitize `entries` strictly to valid { name: string, value: non-empty string, path?: string }
        let cleanEntries: PresetEntry[] | undefined;
        if (Array.isArray(obj.entries)) {
          const sanitized: PresetEntry[] = [];
          for (const item of obj.entries) {
            if (!item || typeof item !== "object" || Array.isArray(item)) {
              skippedEmptyEntries += 1;
              continue;
            }
            const rec = item as Record<string, unknown>;
            const entryName =
              typeof rec.name === "string" ? rec.name.trim() : "";
            if (!entryName) {
              skippedEmptyEntries += 1;
              continue;
            }
            if (
              typeof rec.value !== "string" &&
              typeof rec.value !== "number" &&
              typeof rec.value !== "boolean"
            ) {
              skippedEmptyEntries += 1;
              continue;
            }
            if (typeof rec.value === "number" && !Number.isFinite(rec.value)) {
              skippedEmptyEntries += 1;
              continue;
            }
            const entryValue = String(rec.value).trim();
            if (!entryValue) {
              skippedEmptyEntries += 1;
              continue;
            }
            const entryPath =
              typeof rec.path === "string" && rec.path.trim()
                ? rec.path.trim()
                : undefined;
            sanitized.push(
              entryPath
                ? { path: entryPath, name: entryName, value: entryValue }
                : { name: entryName, value: entryValue }
            );
          }
          if (sanitized.length > 0) {
            cleanEntries = sanitized;
          }
        }

        const hasValues = Object.keys(cleanValues).length > 0;
        const hasEntries = Boolean(cleanEntries && cleanEntries.length > 0);
        if (!name || (!hasValues && !hasEntries)) {
          skippedPresets += 1;
          continue;
        }

        const trimmedId = typeof obj.id === "string" ? obj.id.trim() : "";
        const safeId =
          trimmedId &&
          !trimmedId.startsWith("builtin_") &&
          !takenIds.has(trimmedId)
            ? trimmedId
            : mintUniqueId();
        takenIds.add(safeId);

        valid.push({
          id: safeId,
          name,
          category: normalizePresetCategory(obj.category),
          description:
            typeof obj.description === "string" && obj.description.trim()
              ? obj.description.trim()
              : "Nhập từ tệp JSON",
          values: cleanValues,
          entries: cleanEntries,
          builtIn: false,
          created_at:
            typeof obj.created_at === "string" && obj.created_at.trim()
              ? obj.created_at
              : new Date().toISOString(),
        });
      }

      if (valid.length === 0) {
        onToast(
          "Tệp JSON không có Preset hợp lệ",
          `Đã kiểm tra ${list.length} mục, bỏ qua ${skippedPresets} Preset không hợp lệ (thiếu tên hoặc chỉ số khác rỗng).`,
          "warning"
        );
        return;
      }

      try {
        // Pass skipped preset placeholders so parent single summary toast reports exact imported/skipped counts without stacking 2 toasts
        const payloadToImport: PresetItem[] =
          skippedPresets > 0
            ? [
                ...valid,
                ...Array.from({ length: skippedPresets }, (_, idx) => ({
                  id: `skipped_${idx}`,
                  name: "",
                  category: "Player",
                  description: "",
                  values: {},
                  builtIn: false,
                  created_at: "",
                })),
              ]
            : valid;
        await onImportPresets(payloadToImport);
      } catch (saveErr) {
        onToast(
          "Lưu Preset đã nhập thất bại",
          saveErr instanceof Error ? saveErr.message : String(saveErr),
          "error"
        );
      }
    } catch (err) {
      onToast(
        "Không đọc được tệp Preset JSON",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    }
  };

  const handleConfirmDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeletePreset(id);
    } catch (err) {
      onToast(
        "Xóa Preset thất bại",
        err instanceof Error ? err.message : String(err),
        "error"
      );
    } finally {
      setDeletingId(null);
      clearDeleteConfirm();
    }
  };

  // Filtered collections
  const filteredSquad = useMemo(
    () => SQUAD_ACTIONS.filter((a) => matchesActionQuery(a, searchQuery)),
    [searchQuery]
  );
  const filteredGame = useMemo(
    () => GAME_FLOW_TEAM_ACTIONS.filter((a) => matchesActionQuery(a, searchQuery)),
    [searchQuery]
  );
  const filteredAdmin = useMemo(
    () => IGE_ADMIN_ACTIONS.filter((a) => matchesActionQuery(a, searchQuery)),
    [searchQuery]
  );
  const filteredBuiltInPresets = useMemo(
    () => BUILT_IN_PRESETS.filter((p) => matchesPresetQuery(p, searchQuery)),
    [searchQuery]
  );
  const filteredUserPresets = useMemo(
    () => presets.filter((p) => matchesPresetQuery(p, searchQuery)),
    [presets, searchQuery]
  );

  const filteredPresetsTotal =
    filteredBuiltInPresets.length + filteredUserPresets.length;
  const filteredActionsTotal =
    filteredSquad.length + filteredGame.length + filteredAdmin.length;

  const categoryPills: Array<{
    id: FilterCategory;
    label: string;
    count: number;
  }> = [
    {
      id: "all",
      label: "Tất cả",
      count: filteredActionsTotal + filteredPresetsTotal,
    },
    { id: "squad", label: "Đội hình", count: filteredSquad.length },
    { id: "game", label: "Trận đấu & Save", count: filteredGame.length },
    { id: "admin", label: "HLV & CLB", count: filteredAdmin.length },
    { id: "presets", label: "Presets", count: filteredPresetsTotal },
  ];

  const visibleSections = [
    {
      id: "squad" as const,
      label: "Đội hình",
      items: filteredSquad,
      show: activeCategory === "all" || activeCategory === "squad",
    },
    {
      id: "game" as const,
      label: "Trận đấu & Thời gian",
      items: filteredGame,
      show: activeCategory === "all" || activeCategory === "game",
    },
    {
      id: "admin" as const,
      label: "HLV & Câu lạc bộ",
      items: filteredAdmin,
      show: activeCategory === "all" || activeCategory === "admin",
    },
  ].filter((sec) => sec.show && sec.items.length > 0);

  const showPresetsSection =
    activeCategory === "all" || activeCategory === "presets";
  const hasVisiblePresets =
    filteredBuiltInPresets.length > 0 ||
    filteredUserPresets.length > 0 ||
    (!searchQuery.trim() && showPresetsSection);
  const hasAnyVisibleContent =
    visibleSections.length > 0 || (showPresetsSection && hasVisiblePresets);

  const inspectedPresetItems = useMemo<PresetDisplayItem[]>(
    () => (inspectedPreset ? getPresetDisplayItems(inspectedPreset, currencySymbol) : []),
    [inspectedPreset, currencySymbol]
  );

  const inspectedPresetGroups = useMemo(() => {
    const order: string[] = [];
    const counts = new Map<string, number>();
    for (const item of inspectedPresetItems) {
      if (!counts.has(item.group)) order.push(item.group);
      counts.set(item.group, (counts.get(item.group) ?? 0) + 1);
    }
    return order.map((name) => ({ name, count: counts.get(name) ?? 0 }));
  }, [inspectedPresetItems]);

  const filteredPresetItems = useMemo(() => {
    return inspectedPresetItems.filter((item) => {
      if (presetGroupFilter !== "all" && item.group !== presetGroupFilter) {
        return false;
      }
      if (!presetSearch.trim()) return true;
      return matchesQuery(
        `${item.label} ${item.englishAlias ?? ""} ${item.group} ${item.scope ?? ""} ${item.displayValue} ${item.rawValue}`,
        presetSearch
      );
    });
  }, [inspectedPresetItems, presetGroupFilter, presetSearch]);

  const groupedPresetItems = useMemo(() => {
    const groups: Array<{ group: string; items: PresetDisplayItem[] }> = [];
    const map = new Map<string, PresetDisplayItem[]>();
    for (const item of filteredPresetItems) {
      let arr = map.get(item.group);
      if (!arr) {
        arr = [];
        map.set(item.group, arr);
        groups.push({ group: item.group, items: arr });
      }
      arr.push(item);
    }
    return groups;
  }, [filteredPresetItems]);

  const activeActionPreview = useMemo(
    () =>
      previewActionSpec
        ? buildActionLivePreview(previewActionSpec, {
            status,
            squad,
            clubAudit,
            connected: !isOffline,
          })
        : null,
    [previewActionSpec, status, squad, clubAudit, isOffline]
  );

  const renderActionTile = (spec: ActionSpec) => {
    const Icon = spec.icon;
    const isRunning = Boolean(runningMap[spec.action]);
    const isApplied = Boolean(appliedMap[spec.action]);
    const isConfirming = !isExecutionBlocked && confirmAction === spec.action;
    const isIrreversible = isDestructiveOrIrreversibleAction(spec);

    return (
      <div
        key={spec.action}
        role="button"
        tabIndex={0}
        title="Bấm vào thẻ để xem trước thông tin gốc và thay đổi sau khi áp dụng"
        onClick={() => {
          if (isRunning) return;
          openActionPreview(spec);
        }}
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget || isRunning) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            openActionPreview(spec);
          }
        }}
        className={`group rounded-xl px-3 py-2.5 flex items-center justify-between gap-2.5 select-none transition-colors duration-150 min-w-0 ${
          isExecutionBlocked
            ? "bg-[var(--bg-card)] shadow-[var(--shadow-card)] opacity-80 hover:bg-[var(--bg-elevated)] cursor-pointer"
            : isConfirming
            ? "surface-elevated cursor-pointer"
            : "bg-[var(--bg-card)] shadow-[var(--shadow-card)] hover:bg-[var(--bg-elevated)] cursor-pointer"
        }`}
      >
        {/* Left: Colored Icon + 1-Line Title & 1-Line Subtitle */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
              dark ? spec.tintDark : spec.tintLight
            }`}
          >
            <Icon className="w-4 h-4" />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 min-w-0">
              <span className="text-[12.5px] font-bold leading-tight ink-primary truncate">
                {spec.title}
              </span>
              {spec.confirm && !isConfirming && (
                <AlertTriangle
                  className={`w-3 h-3 shrink-0 ${
                    dark ? "text-amber-400/80" : "text-amber-600/80"
                  }`}
                  aria-label={spec.warningNote || "Xác nhận trước khi chạy"}
                />
              )}
            </div>
            <div className="text-[11px] leading-snug ink-muted line-clamp-1 mt-0.5">
              {spec.desc}
            </div>
            {isIrreversible && (
              <div className="mt-1 flex items-center">
                <span
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9.5px] font-semibold leading-none whitespace-nowrap ${
                    dark
                      ? "bg-rose-500/16 text-rose-300"
                      : "bg-rose-500/12 text-rose-700"
                  }`}
                  title="Hành động này không thể hoàn tác qua Vault — hãy lưu file save FM27 trước khi thực thi"
                >
                  <ShieldAlert className="w-2.5 h-2.5 shrink-0" />
                  <span>Không thể hoàn tác qua Vault</span>
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Right: Compact Action Button / Confirm / Spinner / Applied */}
        <div
          className="shrink-0 flex items-center gap-1"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {isRunning ? (
            <span className="h-7 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center justify-center bg-accent-soft text-accent">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            </span>
          ) : isApplied ? (
            <span
              className={`h-7 px-2.5 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1 whitespace-nowrap ${
                dark
                  ? "bg-emerald-500/18 text-emerald-300"
                  : "bg-emerald-500/14 text-emerald-700"
              }`}
            >
              <Check className="w-3.5 h-3.5 stroke-[2.5]" />
              <span>Xong</span>
            </span>
          ) : isConfirming ? (
            <>
              <button
                type="button"
                disabled={isRunning || isExecutionBlocked}
                onClick={() => void executeAction(spec)}
                title={
                  spec.warningNote
                    ? `${spec.warningNote} — bấm để xác nhận`
                    : "Bấm lần nữa để xác nhận thực thi"
                }
                className={`h-7 px-2.5 rounded-lg text-[11.5px] font-bold inline-flex items-center cursor-pointer animate-pulse transition-colors whitespace-nowrap disabled:opacity-50 ${
                  dark
                    ? "bg-amber-500/28 text-amber-200 hover:bg-amber-500/38"
                    : "bg-amber-500/24 text-amber-900 hover:bg-amber-500/34"
                }`}
              >
                Xác nhận?
              </button>
              <button
                type="button"
                onClick={clearConfirm}
                title="Hủy"
                aria-label="Hủy xác nhận"
                className="btn-ghost h-7 w-7 rounded-lg inline-flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={isExecutionBlocked}
              onClick={() => {
                if (isExecutionBlocked) return;
                if (previewBeforeRun || spec.confirm) {
                  openActionPreview(spec);
                } else {
                  void executeAction(spec);
                }
              }}
              title={
                isReadOnly
                  ? "Đang bật Chế độ Chỉ Đọc — tắt khóa Chỉ Đọc để thực thi lệnh"
                  : isOffline
                  ? "Cần kết nối FM27 đang chạy để thực thi lệnh"
                  : previewBeforeRun || spec.confirm
                  ? "Xem trước thay đổi gốc → mới và thực thi"
                  : "Thực thi ngay lệnh này"
              }
              className={`h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
                isExecutionBlocked
                  ? "surface-well ink-muted cursor-not-allowed"
                  : "bg-accent-soft text-accent hover:bg-[var(--accent)] hover:text-[var(--accent-fg)] cursor-pointer"
              }`}
            >
              Chạy
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div ref={rootRef} className="space-y-4 pb-6 min-w-0 animate-enter">
      {/* Hidden JSON Preset File Input (always mounted) */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleImportFile}
        className="hidden"
      />

      {/* Slim Single-Row Header Bar */}
      <header className="surface-card rounded-2xl py-3 px-4 flex flex-wrap items-center gap-2.5 min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <h2 className="text-[15px] font-bold tracking-tight ink-primary whitespace-nowrap">
            1-Click Cheats &amp; Presets
          </h2>
          {isOffline && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold whitespace-nowrap ${
                dark
                  ? "bg-amber-500/16 text-amber-300"
                  : "bg-amber-500/15 text-amber-800"
              }`}
              title="Cần kết nối FM27 đang chạy để thực thi lệnh"
            >
              <WifiOff className="w-3 h-3 shrink-0" />
              Ngoại tuyến
            </span>
          )}
          {isReadOnly && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold whitespace-nowrap ${
                dark
                  ? "bg-amber-500/16 text-amber-300"
                  : "bg-amber-500/15 text-amber-800"
              }`}
              title="Chế độ Chỉ Đọc toàn app đang bật"
            >
              <Lock className="w-3 h-3 shrink-0" />
              Chỉ Đọc
            </span>
          )}
        </div>

        {mainTab === "commands" && (
        <>
        {/* Category Filter Pills */}
        <nav
          aria-label="Lọc danh mục lệnh"
          className="surface-well p-0.5 rounded-xl flex flex-wrap items-center gap-0.5 min-w-0"
        >
          {categoryPills.map((pill) => {
            const active = activeCategory === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setActiveCategory(pill.id)}
                className={`h-7 px-2.5 rounded-[9px] text-[11.5px] font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors tabular-nums ${
                  active
                    ? dark
                      ? "surface-elevated text-accent"
                      : "surface-card text-accent"
                    : "ink-secondary hover:ink-primary"
                }`}
              >
                <span>{pill.label}</span>
                <span className="text-[10.5px] opacity-70">{pill.count}</span>
              </button>
            );
          })}
        </nav>

        {/* Right Controls: Preview Toggle + Quick Search Filter Input */}
        <div className="flex items-center gap-2 ml-auto min-w-0 w-full sm:w-auto">
          <button
            type="button"
            onClick={togglePreviewBeforeRun}
            aria-pressed={previewBeforeRun}
            title={
              previewBeforeRun
                ? "Đang bật: Bấm Chạy sẽ hiển thị thông tin gốc → sau khi đổi trước khi thực thi"
                : "Đang tắt: Bấm Chạy sẽ thực thi ngay (bấm vào thẻ vẫn mở bảng xem trước)"
            }
            className={`h-8 px-2.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition shrink-0 ${
              previewBeforeRun
                ? "bg-accent-soft text-accent"
                : "btn-tonal ink-secondary"
            }`}
          >
            <Eye className="w-3.5 h-3.5 shrink-0" />
            <span>Xem trước</span>
          </button>

          <div className="surface-well rounded-xl h-8 px-2.5 flex items-center gap-1.5 flex-1 sm:w-44 lg:w-52 min-w-0">
            <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm lệnh nhanh..."
              aria-label="Tìm kiếm lệnh nhanh hoặc preset"
              className="w-full min-w-0 bg-transparent text-[12px] ink-primary placeholder:text-[var(--ink-muted)] placeholder:opacity-70 focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Xóa từ khóa tìm kiếm"
                className="btn-ghost rounded-md p-0.5 shrink-0 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
        </>
        )}
      </header>

      {/* Top-level tabs: quick commands vs. RAM Turbo Studio vs. hidden FM27 tools */}
      <div
        role="tablist"
        aria-label="Nhóm tính năng 1-Click"
        className="surface-well rounded-2xl p-1 flex flex-wrap gap-1"
      >
        {(
          [
            { id: "commands", label: "Lệnh nhanh", hint: "Cheat 1-Click & Presets", icon: Zap },
            { id: "ram", label: "Studio Đọc nhanh", hint: "Sửa đa bảng CLB, Quốc gia, SVĐ, Giải đấu", icon: Cpu },
            { id: "hidden", label: "Tính năng ẩn FM27", hint: "Tua ngày, Store, Giải đấu, Lịch tập, Lứa trẻ", icon: Wrench },
          ] as const
        ).map((tab) => {
          const active = mainTab === tab.id;
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectMainTab(tab.id)}
              title={tab.hint}
              className={`flex-1 min-w-[150px] h-9 px-3 rounded-xl text-[12px] font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer transition-all ${
                active ? "surface-card ink-primary" : "btn-ghost ink-secondary"
              }`}
            >
              <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? "text-accent" : ""}`} />
              <span>{tab.label}</span>
              {tab.id === "commands" && (
                <span className="text-[10.5px] opacity-70 tabular-nums">
                  {filteredActionsTotal + filteredPresetsTotal}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Read-Only Lock Banner */}
      {isReadOnly && (
        <div
          role="status"
          className={`rounded-xl px-3.5 py-2 flex items-center gap-2.5 text-[12px] ${
            dark
              ? "bg-amber-500/14 text-amber-200"
              : "bg-amber-500/14 text-amber-900"
          }`}
        >
          <Lock className="w-3.5 h-3.5 shrink-0 opacity-90" />
          <span className="min-w-0 font-medium">
            Đang bật Chế độ Chỉ Đọc — mọi lệnh 1-Click đã được khóa an toàn để
            bảo vệ save
          </span>
        </div>
      )}

      {/* Compact Offline Notice */}
      {isOffline && (
        <div
          className={`rounded-xl px-3.5 py-2 flex items-center gap-2.5 text-[12px] ${
            dark
              ? "bg-amber-500/14 text-amber-200"
              : "bg-amber-500/14 text-amber-900"
          }`}
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0 opacity-85" />
          <span className="min-w-0 truncate">
            <strong>Cần kết nối FM27 đang chạy</strong> để thực thi lệnh trực tiếp. Bạn vẫn có thể xem trước mô tả lệnh, chi tiết Preset và xuất/nhập JSON bên dưới.
          </span>
        </div>
      )}

      {/* Dense 3-Column Action Sections */}
      {mainTab === "commands" && visibleSections.map((section) => (
        <section key={section.id} className="space-y-2 min-w-0">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-1.5">
              <h3 className="text-[11px] font-bold uppercase tracking-wider ink-muted">
                {section.label}
              </h3>
              <span className="text-[10.5px] font-semibold tabular-nums ink-muted opacity-70">
                ({section.items.length})
              </span>
            </div>
            {section.id === visibleSections[0]?.id && (
              <span className="hidden sm:inline text-[10.5px] ink-muted opacity-75">
                Bấm vào thẻ để xem trước thông tin gốc &amp; thay đổi
              </span>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
            {section.items.map(renderActionTile)}
          </div>
        </section>
      ))}

      {/* Extended C++ RAM Turbo Multi-Table Studio (Club, Nation, Stadium, Comp, PersonExt ~1ms) */}
      {mainTab === "ram" && (
        <RamTurboStudioPanel
          dark={dark}
          connected={Boolean(connected)}
          readOnlyMode={Boolean(readOnlyMode)}
          activeClubUid={status?.club?.uid}
          activeClubName={status?.club?.name}
          currencySymbol={currencySymbol}
          onToast={onToast}
        />
      )}

      {/* Hidden FM27 Tools: Run To Date, Store Unlocks, Leagues, Manager, Training & Native Deck A.2-A.5 */}
      {mainTab === "hidden" && (
        <HiddenToolsSection
          dark={dark}
          connected={Boolean(connected)}
          readOnlyMode={Boolean(readOnlyMode)}
          gameDate={status?.gameDate}
          onToast={onToast}
        />
      )}

      {/* Compact Presets Section */}
      {mainTab === "commands" && showPresetsSection && hasVisiblePresets && (
        <section className="space-y-2.5 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <Bookmark className="w-3.5 h-3.5 text-accent shrink-0" />
              <h3 className="text-[11px] font-bold uppercase tracking-wider ink-muted">
                Presets
              </h3>
              <span className="text-[10.5px] font-semibold tabular-nums ink-muted opacity-70">
                ({filteredPresetsTotal})
              </span>
              <span className="hidden sm:inline text-[11px] ink-muted opacity-75 truncate">
                · Bấm vào Preset để xem chi tiết từng chỉ số sẽ thay đổi
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn-tonal inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] cursor-pointer"
              >
                <Upload className="w-3 h-3" />
                <span>Nhập JSON</span>
              </button>
              <button
                type="button"
                onClick={handleExportPresets}
                className="btn-tonal inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11.5px] cursor-pointer"
              >
                <Download className="w-3 h-3" />
                <span>Xuất JSON</span>
              </button>
            </div>
          </div>

          {/* Built-in Presets Grid (Clickable to Inspect Exact Attributes) */}
          {filteredBuiltInPresets.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
              {filteredBuiltInPresets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => openPresetDetail(p)}
                  title={`Bấm để xem chi tiết ${getPresetFieldCount(p, currencySymbol)} chỉ số trong "${p.name}"`}
                  className="group bg-[var(--bg-card)] shadow-[var(--shadow-card)] hover:bg-[var(--bg-elevated)] rounded-xl px-3 py-2.5 flex flex-col justify-between gap-1 text-left transition-colors duration-150 cursor-pointer min-w-0"
                >
                  <div className="flex items-center justify-between gap-2 min-w-0 w-full">
                    <span className="text-[12.5px] font-bold ink-primary group-hover:text-accent transition-colors truncate">
                      {p.name}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${getCategoryBadgeCls(
                          p.category,
                          dark
                        )}`}
                      >
                        {p.category}
                      </span>
                      <span className="surface-well ink-secondary px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums">
                        {getPresetFieldCount(p, currencySymbol)} chỉ số
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-accent-soft text-accent">
                        Sẵn có
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 ink-muted opacity-60 group-hover:opacity-100 group-hover:text-accent group-hover:translate-x-0.5 transition shrink-0" />
                    </div>
                  </div>
                  <p className="text-[11px] ink-muted line-clamp-1 leading-snug w-full">
                    {p.description}
                  </p>
                </button>
              ))}
            </div>
          )}

          {/* Custom User Presets */}
          {filteredUserPresets.length > 0 ? (
            <div className="space-y-1.5">
              <div className="text-[10.5px] font-bold uppercase tracking-wider ink-muted px-1">
                Preset cá nhân ({filteredUserPresets.length})
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                {filteredUserPresets.map((p) => {
                  const confirming = confirmDeleteId === p.id;
                  const deleting = deletingId === p.id;
                  return (
                    <div
                      key={p.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => openPresetDetail(p)}
                      onKeyDown={(e) => {
                        if (e.target !== e.currentTarget) return;
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openPresetDetail(p);
                        }
                      }}
                      title={`Bấm để xem chi tiết ${getPresetFieldCount(p, currencySymbol)} chỉ số trong "${p.name}"`}
                      className="group bg-[var(--bg-card)] shadow-[var(--shadow-card)] hover:bg-[var(--bg-elevated)] rounded-xl px-3 py-2.5 flex items-center justify-between gap-2.5 transition-colors duration-150 cursor-pointer min-w-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[12.5px] font-bold ink-primary group-hover:text-accent transition-colors truncate">
                            {p.name}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold shrink-0 ${getCategoryBadgeCls(
                              p.category,
                              dark
                            )}`}
                          >
                            {p.category}
                          </span>
                          <span className="surface-well ink-secondary px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums shrink-0">
                            {getPresetFieldCount(p, currencySymbol)} chỉ số
                          </span>
                        </div>
                        <div className="text-[11px] ink-muted line-clamp-1 mt-0.5">
                          {p.description}
                        </div>
                      </div>

                      <div
                        className="flex items-center gap-1 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                        onKeyDown={(e) => e.stopPropagation()}
                      >
                        {confirming ? (
                          <>
                            <button
                              type="button"
                              disabled={deleting}
                              onClick={() => void handleConfirmDelete(p.id)}
                              className={`h-7 px-2 rounded-lg text-[11px] font-bold cursor-pointer ${
                                dark
                                  ? "bg-rose-500/25 text-rose-200 hover:bg-rose-500/35"
                                  : "bg-rose-500/18 text-rose-700 hover:bg-rose-500/28"
                              }`}
                            >
                              {deleting ? "..." : "Xóa?"}
                            </button>
                            <button
                              type="button"
                              onClick={clearDeleteConfirm}
                              aria-label="Hủy xóa Preset"
                              className="btn-ghost h-7 w-7 rounded-lg inline-flex items-center justify-center cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => armDeleteConfirm(p.id)}
                              className={`h-7 w-7 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                                dark
                                  ? "text-rose-400 hover:bg-rose-500/15"
                                  : "text-rose-600 hover:bg-rose-500/12"
                              }`}
                              title="Xóa Preset"
                              aria-label={`Xóa Preset ${p.name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                            <ChevronRight className="w-3.5 h-3.5 ink-muted opacity-60 group-hover:opacity-100 group-hover:text-accent transition shrink-0" />
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            !searchQuery.trim() && (
              <div className="surface-well rounded-xl px-3.5 py-2.5 text-[11.5px] ink-secondary flex flex-wrap items-center justify-between gap-2">
                <span>
                  Chưa có Preset cá nhân. Mở Cầu thủ/CLB trong Trình sửa rồi bấm{" "}
                  <strong className="ink-primary">&ldquo;Lưu Preset&rdquo;</strong> hoặc nhập từ tệp JSON.
                </span>
              </div>
            )
          )}
        </section>
      )}

      {/* Empty Search State */}
      {mainTab === "commands" && !hasAnyVisibleContent && (
        <div className="surface-card rounded-2xl px-4 py-8 text-center space-y-2">
          <div className="text-[13px] font-semibold ink-primary">
            Không tìm thấy lệnh hoặc Preset khớp &ldquo;{searchQuery.trim()}&rdquo;
          </div>
          <button
            type="button"
            onClick={() => {
              setSearchQuery("");
              setActiveCategory("all");
            }}
            className="btn-tonal h-8 px-3 rounded-lg text-[11.5px] font-semibold cursor-pointer"
          >
            Xóa bộ lọc
          </button>
        </div>
      )}

      {/* =================================================================
          1-CLICK CHEAT BEFORE -> AFTER LIVE PREVIEW MODAL (Portal)
         ================================================================= */}
      {previewActionSpec &&
        activeActionPreview &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            data-accent={portalAccent}
            className={`${dark ? "dark" : ""} fixed inset-0 z-[120] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 animate-enter`}
            onMouseDown={(e) => {
              if (
                e.target === e.currentTarget &&
                !runningMap[previewActionSpec.action]
              ) {
                setPreviewActionSpec(null);
              }
            }}
          >
            {(() => {
              const Icon = previewActionSpec.icon;
              const isBusy = Boolean(runningMap[previewActionSpec.action]);
              const isPreviewIrreversible =
                isDestructiveOrIrreversibleAction(previewActionSpec);
              return (
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label={`Xem trước ${previewActionSpec.title}`}
                  className="surface-modal rounded-[20px] w-full max-w-[620px] max-h-[85vh] flex flex-col overflow-hidden"
                >
                  {/* Header */}
                  <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
                          dark ? previewActionSpec.tintDark : previewActionSpec.tintLight
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10.5px] font-bold uppercase tracking-wider text-accent">
                            Xem trước thay đổi
                          </span>
                          <span className="surface-well px-1.5 py-0.5 rounded-md font-mono-code text-[10px] ink-muted">
                            {previewActionSpec.action}
                          </span>
                          {isPreviewIrreversible && (
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap ${
                                dark
                                  ? "bg-rose-500/18 text-rose-300"
                                  : "bg-rose-500/14 text-rose-700"
                              }`}
                            >
                              <ShieldAlert className="w-3 h-3 shrink-0" />
                              <span>Không thể hoàn tác qua Vault</span>
                            </span>
                          )}
                        </div>
                        <h3 className="text-[16px] font-bold tracking-[-0.02em] ink-primary mt-0.5">
                          {previewActionSpec.title}
                        </h3>
                        <p className="text-[11.5px] ink-secondary mt-0.5">
                          {activeActionPreview.scopeLabel}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setPreviewActionSpec(null)}
                      aria-label="Đóng hộp xem trước"
                      className="btn-ghost w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-40"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Body: Before vs After Cards + Live Affected Rows */}
                  <div className="px-5 pb-4 overflow-y-auto space-y-3 flex-1 min-h-0">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {/* Left: Original / Current State */}
                      <div className="surface-well rounded-xl p-3 space-y-1.5">
                        <div className="text-[10px] font-bold uppercase tracking-wider ink-muted">
                          Thông tin gốc (Hiện tại)
                        </div>
                        <div className="text-[13px] font-bold ink-primary leading-snug">
                          {activeActionPreview.beforeHeadline}
                        </div>
                        {activeActionPreview.beforeDetails.map((line, i) => (
                          <p
                            key={i}
                            className="text-[11.5px] ink-secondary leading-relaxed"
                          >
                            {line}
                          </p>
                        ))}
                      </div>

                      {/* Right: After Execution */}
                      <div
                        className={`rounded-xl p-3 space-y-1.5 ${
                          dark ? "bg-emerald-500/12" : "bg-emerald-500/10"
                        }`}
                      >
                        <div className="text-[10px] font-bold uppercase tracking-wider text-accent">
                          Sau khi áp dụng (Thay đổi)
                        </div>
                        <div className="text-[13px] font-bold text-accent leading-snug">
                          {activeActionPreview.afterHeadline}
                        </div>
                        {activeActionPreview.afterDetails.map((line, i) => (
                          <p
                            key={i}
                            className="text-[11.5px] ink-primary leading-relaxed"
                          >
                            {line}
                          </p>
                        ))}
                      </div>
                    </div>

                    {/* Specific Live Affected Players / Items */}
                    {activeActionPreview.affectedRows.length > 0 && (
                      <div className="surface-card rounded-xl overflow-hidden">
                        <div className="surface-elevated px-3 py-1.5 flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider ink-muted">
                          <span>Chi tiết đối tượng bị ảnh hưởng</span>
                          <span className="tabular-nums">
                            {activeActionPreview.affectedRows.length +
                              activeActionPreview.affectedOverflow}{" "}
                            mục
                          </span>
                        </div>
                        <div className="p-1.5 space-y-0.5 max-h-[210px] overflow-y-auto">
                          {activeActionPreview.affectedRows.map((row, idx) => (
                            <div
                              key={idx}
                              className="row-zebra rounded-lg px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-[11.5px]"
                            >
                              <span className="font-semibold ink-primary truncate max-w-[200px]">
                                {row.subject}
                              </span>
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="ink-muted truncate max-w-[165px]">
                                  {row.before}
                                </span>
                                <ArrowRight className="w-3 h-3 ink-muted shrink-0" />
                                <span className="text-accent font-semibold truncate max-w-[165px]">
                                  {row.after}
                                </span>
                              </div>
                            </div>
                          ))}
                          {activeActionPreview.affectedOverflow > 0 && (
                            <div className="px-2.5 py-1 text-[11px] ink-muted text-center">
                              … và {activeActionPreview.affectedOverflow} cầu thủ khác trong đội hình
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Warning / Revert Notice */}
                    <div
                      className={`rounded-xl px-3 py-2 flex items-start gap-2 text-[11px] leading-relaxed ${
                        isPreviewIrreversible
                          ? dark
                            ? "bg-rose-500/15 text-rose-200"
                            : "bg-rose-500/12 text-rose-800"
                          : previewActionSpec.confirm
                          ? dark
                            ? "bg-amber-500/14 text-amber-200"
                            : "bg-amber-500/14 text-amber-900"
                          : "surface-well ink-muted"
                      }`}
                    >
                      {isPreviewIrreversible ? (
                        <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      ) : previewActionSpec.confirm ? (
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      ) : (
                        <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 opacity-80" />
                      )}
                      <span>
                        {isPreviewIrreversible ? (
                          <>
                            <strong>Không thể hoàn tác qua Vault</strong> — hãy
                            lưu file save FM27 trước khi thực thi.{" "}
                            {activeActionPreview.revertNote}
                          </>
                        ) : (
                          activeActionPreview.revertNote
                        )}
                      </span>
                    </div>
                  </div>

                  {/* Footer */}
                  <div className="px-5 py-3 surface-well flex items-center justify-between gap-3">
                    <span className="text-[11px] ink-muted truncate">
                      {isReadOnly
                        ? "Đang bật Chế độ Chỉ Đọc — lệnh thực thi đã được khóa an toàn"
                        : isOffline
                        ? "Kết nối FM27 đang chạy để thực thi lệnh này"
                        : "Áp dụng trực tiếp vào file save FM27 đang mở"}
                    </span>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setPreviewActionSpec(null)}
                        className="btn-tonal h-8 px-3.5 rounded-lg text-[12px] font-semibold cursor-pointer disabled:opacity-45"
                      >
                        Đóng
                      </button>
                      <button
                        type="button"
                        disabled={isExecutionBlocked || isBusy}
                        onClick={async () => {
                          if (isExecutionBlocked) return;
                          const targetSpec = previewActionSpec;
                          await executeAction(targetSpec, true);
                          setPreviewActionSpec(null);
                        }}
                        className="btn-primary inline-flex items-center gap-1.5 h-8 px-4 rounded-lg text-[12px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : (
                          <Play className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>
                          {isBusy
                            ? "Đang thực thi..."
                            : previewActionSpec.confirm
                            ? "Xác nhận & Thực thi"
                            : "Thực thi ngay"}
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>,
          document.body
        )}

      {/* =================================================================
          PRESET DETAIL INSPECTOR MODAL (Portal — Exact Attributes & Target Values)
         ================================================================= */}
      {inspectedPreset &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            data-accent={portalAccent}
            className={`${dark ? "dark" : ""} fixed inset-0 z-[120] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 animate-enter`}
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) {
                setInspectedPreset(null);
              }
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={`Chi tiết Preset ${inspectedPreset.name}`}
              className="surface-modal rounded-[20px] w-full max-w-[680px] max-h-[85vh] flex flex-col overflow-hidden"
            >
              {/* Modal Header */}
              <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 text-[10.5px] font-bold uppercase tracking-wider text-accent">
                      <Bookmark className="w-3.5 h-3.5 shrink-0" />
                      Chi tiết Preset
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${getCategoryBadgeCls(
                        inspectedPreset.category,
                        dark
                      )}`}
                    >
                      {inspectedPreset.category}
                    </span>
                    <span className="surface-well ink-secondary px-1.5 py-0.5 rounded-md text-[10px] font-semibold tabular-nums">
                      {inspectedPresetItems.length} chỉ số sẽ đổi
                    </span>
                    <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-accent-soft text-accent">
                      {inspectedPreset.builtIn ? "Sẵn có" : "Cá nhân"}
                    </span>
                  </div>
                  <h3 className="text-[16px] font-bold tracking-[-0.02em] ink-primary mt-1">
                    {inspectedPreset.name}
                  </h3>
                  {inspectedPreset.description && (
                    <p className="text-[11.5px] ink-secondary mt-0.5 leading-snug">
                      {inspectedPreset.description}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setInspectedPreset(null)}
                  aria-label="Đóng chi tiết Preset"
                  className="btn-ghost w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Filter & Search Bar */}
              <div className="px-5 pb-2.5 flex flex-wrap items-center gap-2">
                {inspectedPresetGroups.length > 1 && (
                  <div className="surface-well p-0.5 rounded-lg inline-flex flex-wrap items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => setPresetGroupFilter("all")}
                      className={`h-7 px-2.5 rounded-md text-[11px] font-semibold cursor-pointer transition inline-flex items-center ${
                        presetGroupFilter === "all"
                          ? dark
                            ? "surface-elevated text-accent"
                            : "surface-card text-accent"
                          : "ink-secondary hover:ink-primary"
                      }`}
                    >
                      Tất cả ({inspectedPresetItems.length})
                    </button>
                    {inspectedPresetGroups.map((g) => (
                      <button
                        key={g.name}
                        type="button"
                        onClick={() => setPresetGroupFilter(g.name)}
                        className={`h-7 px-2.5 rounded-md text-[11px] font-semibold cursor-pointer transition inline-flex items-center ${
                          presetGroupFilter === g.name
                            ? dark
                              ? "surface-elevated text-accent"
                              : "surface-card text-accent"
                            : "ink-secondary hover:ink-primary"
                        }`}
                      >
                        {g.name} ({g.count})
                      </button>
                    ))}
                  </div>
                )}

                <div className="surface-well rounded-lg h-8 px-2.5 flex items-center gap-1.5 flex-1 min-w-[170px]">
                  <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                  <input
                    type="text"
                    value={presetSearch}
                    onChange={(e) => setPresetSearch(e.target.value)}
                    placeholder="Tìm chỉ số trong preset..."
                    className="w-full min-w-0 bg-transparent text-[11.5px] ink-primary placeholder:opacity-65 focus:outline-none"
                  />
                  {presetSearch && (
                    <button
                      type="button"
                      onClick={() => setPresetSearch("")}
                      className="btn-ghost p-0.5 rounded cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              {/* Grouped Compact Attribute Diff Grid */}
              <div className="px-5 pb-4 overflow-y-auto space-y-3 flex-1 min-h-0">
                {groupedPresetItems.length === 0 ? (
                  <div className="surface-well rounded-xl py-6 text-center text-[12px] ink-muted">
                    Không có chỉ số nào khớp từ khóa lọc.
                  </div>
                ) : (
                  groupedPresetItems.map((grp) => (
                    <div
                      key={grp.group}
                      className="surface-card rounded-xl overflow-hidden"
                    >
                      <div className="surface-elevated px-3 py-1.5 flex items-center justify-between text-[10.5px] font-bold uppercase tracking-wider ink-secondary">
                        <span>{grp.group}</span>
                        <span className="ink-muted tabular-nums">
                          {grp.items.length} chỉ số
                        </span>
                      </div>
                      <div className="p-1.5 grid grid-cols-1 sm:grid-cols-2 gap-1">
                        {grp.items.map((item) => {
                          const valBadgeCls =
                            item.tone === "accent"
                              ? "bg-accent-soft text-accent"
                              : item.tone === "sky"
                              ? dark
                                ? "bg-sky-500/16 text-sky-300"
                                : "bg-sky-500/14 text-sky-700"
                              : item.tone === "amber"
                              ? dark
                                ? "bg-amber-500/16 text-amber-300"
                                : "bg-amber-500/15 text-amber-700"
                              : item.tone === "rose"
                              ? dark
                                ? "bg-rose-500/16 text-rose-300"
                                : "bg-rose-500/14 text-rose-700"
                              : "surface-well ink-primary";
                          return (
                            <div
                              key={item.key}
                              className="surface-well rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 min-w-0 hover:bg-[var(--bg-row-hover)] transition-colors"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-[12px] font-semibold ink-primary truncate">
                                    {item.label}
                                  </span>
                                  {item.scope && (
                                    <span className="surface-elevated px-1 py-0.5 rounded text-[9px] font-semibold ink-muted shrink-0">
                                      {item.scope}
                                    </span>
                                  )}
                                </div>
                                {item.englishAlias && (
                                  <div className="text-[10px] ink-muted truncate">
                                    {item.englishAlias}
                                  </div>
                                )}
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded-md text-[11.5px] font-mono-code font-bold tabular-nums shrink-0 ${valBadgeCls}`}
                              >
                                → {item.displayValue}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Modal Footer */}
              <div className="px-5 py-3 surface-well flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] ink-muted">
                  Áp dụng nhanh tại <strong className="ink-secondary">Trình sửa → Preset</strong> hoặc{" "}
                  <strong className="ink-secondary">Đội hình → Chọn cầu thủ → Preset</strong> (tự lưu bản gốc vào Kho gốc).
                </span>
                <button
                  type="button"
                  onClick={() => setInspectedPreset(null)}
                  className="btn-primary h-8 px-4 rounded-lg text-[12px] cursor-pointer shrink-0"
                >
                  Đóng
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
