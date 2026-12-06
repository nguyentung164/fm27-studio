import React, { useEffect, useRef, useState } from "react";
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

  const renderActionCard = (spec: ActionSpec) => {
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
        title={isOffline ? "Cần kết nối FM27 đang chạy để thực thi lệnh" : undefined}
        onClick={() => {
          if (isOffline || isConfirming) return;
          executeAction(spec);
        }}
        onKeyDown={(e) => {
          if (isOffline || e.target !== e.currentTarget || isConfirming) return;
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            executeAction(spec);
          }
        }}
        className={`rounded-[15px] p-4 text-left flex flex-col justify-between gap-3 select-none transition-all duration-150 ${
          isOffline
            ? "surface-card opacity-50 cursor-not-allowed"
            : isConfirming
            ? "surface-elevated"
            : "surface-card-interactive cursor-pointer"
        }`}
      >
        <div>
          <div className="flex items-start justify-between gap-2 mb-3">
            <div
              className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 ${
                dark ? spec.tintDark : spec.tintLight
              }`}
            >
              {isRunning ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Icon className="w-4 h-4" />
              )}
            </div>

            {isOffline ? (
              <span className="surface-well inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ink-muted">
                Ngoại tuyến
              </span>
            ) : isRunning ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-accent-soft text-accent">
                Đang chạy...
              </span>
            ) : isApplied ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-accent-soft text-accent">
                <Check className="w-3 h-3" />
                Đã áp dụng ✓
              </span>
            ) : spec.confirm ? (
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                  dark
                    ? "bg-amber-500/15 text-amber-300"
                    : "bg-amber-500/14 text-amber-700"
                }`}
              >
                Xác nhận 2 bước
              </span>
            ) : spec.execType === "event" ? (
              <span className="surface-well inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ink-muted">
                Engine Event
              </span>
            ) : null}
          </div>

          <div className="text-[13.5px] font-semibold ink-primary mb-1">
            {spec.title}
          </div>
          <div className="text-[12px] leading-relaxed ink-secondary">
            {spec.desc}
          </div>
        </div>

        {isConfirming && (
          <div
            className="flex items-center justify-between gap-2 pt-1"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              disabled={isRunning || isOffline}
              onClick={() => executeAction(spec)}
              className="btn-primary flex-1 h-8 px-3 rounded-[9px] text-[12px] cursor-pointer disabled:opacity-50"
            >
              Xác nhận thực thi
            </button>
            <button
              type="button"
              onClick={clearConfirm}
              className="btn-tonal h-8 px-2.5 rounded-[9px] text-[12px] cursor-pointer inline-flex items-center gap-1"
            >
              <X className="w-3.5 h-3.5" />
              Hủy
            </button>
          </div>
        )}

        {!isConfirming && spec.warningNote && (
          <div className="text-[10.5px] ink-muted flex items-center gap-1">
            <AlertTriangle className="w-3 h-3 opacity-70 shrink-0" />
            <span>{spec.warningNote}</span>
          </div>
        )}
      </div>
    );
  };

  const totalNativeCommands =
    SQUAD_ACTIONS.length +
    GAME_FLOW_TEAM_ACTIONS.length +
    IGE_ADMIN_ACTIONS.length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-bold tracking-tight ink-primary">
            Bộ lệnh nhanh 1-Click
          </h2>
          <p className="text-[12.5px] ink-secondary mt-0.5">
            Gọi trực tiếp ActionID & Engine Event native bên trong nhân C++ của FM27 — phản hồi tức thì, tự ghi lịch sử thao tác.
          </p>
        </div>
        <span className="surface-elevated px-3 py-1 rounded-full text-[11.5px] font-semibold ink-secondary tabular-nums">
          {totalNativeCommands} lệnh Native FM27
        </span>
      </div>

      {/* Offline Banner [M8] */}
      {isOffline && (
        <div
          className={`rounded-[15px] px-4 py-3.5 flex flex-wrap items-center gap-3 ${
            dark
              ? "bg-amber-500/14 text-amber-200"
              : "bg-amber-500/14 text-amber-800"
          }`}
        >
          <div
            className={`w-9 h-9 rounded-[10px] flex items-center justify-center shrink-0 ${
              dark
                ? "bg-amber-500/20 text-amber-300"
                : "bg-amber-600/15 text-amber-700"
            }`}
          >
            <WifiOff className="w-4 h-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-bold leading-snug">
              Cần kết nối FM27 đang chạy để thực thi lệnh
            </div>
            <div className="text-[12px] opacity-85 mt-0.5">
              Hãy mở Football Manager 27 và nạp file Save để kích hoạt các lệnh trực tiếp. Bạn vẫn có thể quản lý Thư viện Preset ở bên dưới.
            </div>
          </div>
        </div>
      )}

      {/* Section 1: Đội hình & Phong độ (8) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[13px] font-semibold tracking-wide ink-secondary uppercase">
            Đội hình & Phong độ ({SQUAD_ACTIONS.length})
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {SQUAD_ACTIONS.map(renderActionCard)}
        </div>
      </section>

      {/* Section 2: Điều phối Game & Vận hành Đội bóng (6) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[13px] font-semibold tracking-wide ink-secondary uppercase">
            Điều phối Game & Vận hành Đội ({GAME_FLOW_TEAM_ACTIONS.length})
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {GAME_FLOW_TEAM_ACTIONS.map(renderActionCard)}
        </div>
      </section>

      {/* Section 3: Quyền năng IGE & Quản trị (8) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-[13px] font-semibold tracking-wide ink-secondary uppercase">
            Quyền năng IGE & Quản trị ({IGE_ADMIN_ACTIONS.length})
          </h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {IGE_ADMIN_ACTIONS.map(renderActionCard)}
        </div>
      </section>

      {/* Preset Library */}
      <section className="surface-card rounded-[16px] p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[9px] bg-accent-soft text-accent flex items-center justify-center">
              <Bookmark className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-[15px] font-bold ink-primary">
                Thư viện Preset ({BUILT_IN_PRESETS.length + presets.length})
              </h3>
              <p className="text-[11.5px] ink-secondary">
                Áp dụng nhanh trong Trình sửa hoặc Sửa hàng loạt Đội hình.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-[9px] text-[12px] cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Nhập JSON
            </button>
            <button
              type="button"
              onClick={handleExportPresets}
              className="btn-tonal inline-flex items-center gap-1.5 h-8 px-3 rounded-[9px] text-[12px] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Xuất JSON
            </button>
          </div>
        </div>

        {/* Built-in Presets */}
        <div className="space-y-2.5">
          <div className="text-[11.5px] font-semibold ink-muted uppercase tracking-wide">
            Mẫu sẵn có ({BUILT_IN_PRESETS.length})
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {BUILT_IN_PRESETS.map((p) => (
              <div
                key={p.id}
                className="surface-elevated rounded-[12px] p-3.5 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[13px] font-semibold ink-primary truncate">
                    {p.name}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${getCategoryBadgeCls(
                        p.category,
                        dark
                      )}`}
                    >
                      {p.category}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-accent-soft text-accent">
                      Mẫu sẵn có
                    </span>
                  </div>
                </div>
                <p className="text-[11.5px] ink-secondary leading-relaxed">
                  {p.description}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* User Custom Presets */}
        <div className="space-y-2.5">
          <div className="text-[11.5px] font-semibold ink-muted uppercase tracking-wide">
            Preset cá nhân của bạn ({presets.length})
          </div>
          {presets.length === 0 ? (
            <div className="surface-well rounded-[12px] px-4 py-6 text-center text-[12.5px] ink-secondary">
              Chưa có Preset cá nhân nào. Khi mở Cầu thủ, HLV hoặc CLB trong Trình sửa, bấm{" "}
              <span className="font-semibold ink-primary">&ldquo;Lưu Preset&rdquo;</span>{" "}
              hoặc nhập tệp JSON ở nút phía trên.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {presets.map((p) => {
                const confirming = confirmDeleteId === p.id;
                const deleting = deletingId === p.id;
                return (
                  <div
                    key={p.id}
                    className="surface-elevated rounded-[12px] px-3.5 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-semibold ink-primary truncate">
                          {p.name}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${getCategoryBadgeCls(
                            p.category,
                            dark
                          )}`}
                        >
                          {p.category}
                        </span>
                      </div>
                      <div className="text-[11.5px] ink-secondary mt-0.5 truncate">
                        {getPresetFieldCount(p)} chỉ số · {p.description}
                      </div>
                    </div>

                    {confirming ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => handleConfirmDelete(p.id)}
                          className={`h-7 px-2.5 rounded-[8px] text-[11.5px] font-semibold cursor-pointer ${
                            dark
                              ? "bg-rose-500/25 text-rose-200 hover:bg-rose-500/35"
                              : "bg-rose-500/18 text-rose-700 hover:bg-rose-500/28"
                          }`}
                        >
                          {deleting ? "..." : "Xóa"}
                        </button>
                        <button
                          type="button"
                          onClick={clearDeleteConfirm}
                          className="btn-ghost h-7 px-2 rounded-[8px] text-[11.5px] cursor-pointer"
                        >
                          Hủy
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => armDeleteConfirm(p.id)}
                        className={`p-2 rounded-[9px] transition cursor-pointer shrink-0 ${
                          dark
                            ? "text-rose-400 hover:bg-rose-500/15"
                            : "text-rose-600 hover:bg-rose-500/12"
                        }`}
                        title="Xóa Preset"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
