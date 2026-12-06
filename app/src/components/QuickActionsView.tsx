import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  Ban,
  Bookmark,
  Brain,
  Check,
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
  Loader2,
  Plane,
  Save,
  Search,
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
  X,
} from "lucide-react";
import { bridgeApi, desktopApi } from "../api";
import type { PresetEntry, PresetItem, ToastMsg } from "../types";
import { BUILT_IN_PRESETS, normalizePresetCategory } from "../utils/presets";
import { matchesQuery } from "../utils/text";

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
    desc: "Cho phép chỉnh sửa áo đấu của các CLB có bản quyền chính thức.",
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

function getPresetFieldCount(p: PresetItem): number {
  if (Array.isArray(p.entries) && p.entries.length > 0) {
    const uniqueNames = new Set<string>();
    for (const e of p.entries) {
      if (!e || typeof e !== "object" || typeof e.name !== "string") continue;
      uniqueNames.add(`${e.path ?? ""}::${e.value ?? ""}::${e.name}`);
    }
    return uniqueNames.size;
  }
  if (p.values && typeof p.values === "object" && !Array.isArray(p.values)) {
    return Object.keys(p.values).length;
  }
  return 0;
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

function matchesPresetQuery(p: PresetItem, query: string): boolean {
  if (!query.trim()) return true;
  return matchesQuery(`${p.name} ${p.category} ${p.description}`, query);
}

export const QuickActionsView: React.FC<QuickActionsViewProps> = ({
  onRunQuickAction,
  onRunAction,
  presets,
  onDeletePreset,
  onImportPresets,
  onToast,
  dark,
  connected,
  onRunEvent,
}) => {
  const isOffline = connected === false;

  const [activeCategory, setActiveCategory] = useState<FilterCategory>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [runningMap, setRunningMap] = useState<Record<string, boolean>>({});
  const [appliedMap, setAppliedMap] = useState<Record<string, boolean>>({});
  const [confirmAction, setConfirmAction] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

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
    if (isOffline) {
      if (confirmTimerRef.current) {
        clearTimeout(confirmTimerRef.current);
        confirmTimerRef.current = null;
      }
      setConfirmAction(null);
    }
  }, [isOffline]);

  useEffect(() => {
    if (!confirmAction && !confirmDeleteId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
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
  }, [confirmAction, confirmDeleteId]);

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

  const executeAction = async (spec: ActionSpec) => {
    if (isOffline || runningRef.current[spec.action]) return;

    if (spec.confirm && confirmAction !== spec.action) {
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

  const renderActionTile = (spec: ActionSpec) => {
    const Icon = spec.icon;
    const isRunning = Boolean(runningMap[spec.action]);
    const isApplied = Boolean(appliedMap[spec.action]);
    const isConfirming = !isOffline && confirmAction === spec.action;

    return (
      <div
        key={spec.action}
        role="button"
        aria-disabled={isOffline}
        tabIndex={isOffline ? -1 : 0}
        title={
          isOffline
            ? "Cần kết nối FM27 đang chạy để thực thi lệnh"
            : spec.warningNote
            ? `${spec.desc} (${spec.warningNote})`
            : spec.desc
        }
        onClick={() => {
          if (isOffline || isConfirming || isRunning) return;
          void executeAction(spec);
        }}
        onKeyDown={(e) => {
          if (
            isOffline ||
            e.target !== e.currentTarget ||
            isConfirming ||
            isRunning
          ) {
            return;
          }
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            void executeAction(spec);
          }
        }}
        className={`group rounded-xl px-3 py-2.5 flex items-center justify-between gap-2.5 select-none transition-colors duration-150 min-w-0 ${
          isOffline
            ? "surface-card opacity-55 cursor-not-allowed"
            : isConfirming
            ? "surface-elevated"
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
                  aria-label={spec.warningNote || "Xác nhận 2 bước"}
                />
              )}
            </div>
            <div
              className="text-[11px] leading-snug ink-muted line-clamp-1 mt-0.5"
              title={spec.desc}
            >
              {spec.desc}
            </div>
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
                disabled={isRunning || isOffline}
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
              disabled={isOffline}
              onClick={() => void executeAction(spec)}
              className={`h-7 px-2.5 rounded-lg text-[11.5px] font-semibold transition-colors whitespace-nowrap ${
                isOffline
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
    <div className="space-y-4 pb-6 min-w-0 animate-enter">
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
        </div>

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

        {/* Quick Search Filter Input */}
        <div className="surface-well rounded-xl h-8 px-2.5 flex items-center gap-1.5 w-full sm:w-48 lg:w-56 ml-auto min-w-0">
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
      </header>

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
            <strong>Cần kết nối FM27 đang chạy</strong> để thực thi lệnh trực tiếp. Bạn vẫn có thể quản lý và xuất/nhập Preset bên dưới.
          </span>
        </div>
      )}

      {/* Dense 3-Column Action Sections */}
      {visibleSections.map((section) => (
        <section key={section.id} className="space-y-2 min-w-0">
          <div className="flex items-center gap-1.5 px-1">
            <h3 className="text-[11px] font-bold uppercase tracking-wider ink-muted">
              {section.label}
            </h3>
            <span className="text-[10.5px] font-semibold tabular-nums ink-muted opacity-70">
              ({section.items.length})
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
            {section.items.map(renderActionTile)}
          </div>
        </section>
      ))}

      {/* Compact Presets Section */}
      {showPresetsSection && hasVisiblePresets && (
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
                · Áp dụng nhanh trong Trình sửa hoặc Sửa hàng loạt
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

          {/* Built-in Presets Grid */}
          {filteredBuiltInPresets.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
              {filteredBuiltInPresets.map((p) => (
                <div
                  key={p.id}
                  className="surface-card rounded-xl px-3 py-2.5 flex flex-col justify-between gap-1 min-w-0"
                >
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <span
                      className="text-[12.5px] font-bold ink-primary truncate"
                      title={p.name}
                    >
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
                        {getPresetFieldCount(p)} chỉ số
                      </span>
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-accent-soft text-accent">
                        Sẵn có
                      </span>
                    </div>
                  </div>
                  <p
                    className="text-[11px] ink-muted line-clamp-1 leading-snug"
                    title={p.description}
                  >
                    {p.description}
                  </p>
                </div>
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
                      className="surface-card rounded-xl px-3 py-2.5 flex items-center justify-between gap-2.5 min-w-0"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="text-[12.5px] font-bold ink-primary truncate"
                            title={p.name}
                          >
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
                            {getPresetFieldCount(p)} chỉ số
                          </span>
                        </div>
                        <div
                          className="text-[11px] ink-muted line-clamp-1 mt-0.5"
                          title={p.description}
                        >
                          {p.description}
                        </div>
                      </div>

                      {confirming ? (
                        <div className="flex items-center gap-1 shrink-0">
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
                        </div>
                      ) : (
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
                      )}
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
      {!hasAnyVisibleContent && (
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
            className="btn-tonal h-7.5 px-3 rounded-lg text-[11.5px] font-semibold cursor-pointer"
          >
            Xóa bộ lọc
          </button>
        </div>
      )}
    </div>
  );
};
