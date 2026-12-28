import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  BedDouble,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCopy,
  ClipboardPaste,
  Compass,
  Copy,
  Crown,
  Dumbbell,
  Flame,
  Footprints,
  GraduationCap,
  HeartHandshake,
  Loader2,
  MessageSquare,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldAlert,
  Sparkles,
  Square,
  Target,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
  Wand2,
  WifiOff,
  Zap,
} from "lucide-react";
import { ClubCrest, GameAvatar } from "./GameAvatar";
import { usePersonContextMenu } from "./context/PersonContextMenu";
import { AppSelect, type AppSelectOption } from "./ui/AppSelect";
import {
  analyzeMentoringGroupHealth,
  classifyTrainingRating,
  computeMentorQualityScore,
  DEFAULT_PRAISE_THRESHOLD,
  DEFAULT_WARN_THRESHOLD,
  filterAndSortTrainingPlayers,
  getPersonalityArchetypeLabel,
  getWeakFootInsight,
  normalizeConditionPct,
  partitionPraiseWarnCandidates,
  type MentoringGroupHealthReport,
  type MentoringPairingRecommendation,
  type TrainingPerformanceTier,
  type TrainingPlayerSortKey,
  type TrainingProPlayer,
  type TrainingProResponse,
  type TrainingUnitSummary,
} from "../utils/trainingPro";

export interface TrainingProViewProps {
  dark: boolean;
  connected: boolean;
  readOnlyMode?: boolean;
  clubName?: string;
  gameDate?: string;
  onLoadData: () => Promise<TrainingProResponse>;
  onRunAction: (
    op: string,
    refKeys?: string[],
    label?: string
  ) => Promise<{
    ok: boolean;
    dispatched?: number;
    succeeded?: number;
    skipped?: number;
    failed?: number;
    results?: Array<{
      refKey: string;
      status: "ok" | "skipped" | "failed";
      line?: string;
      reply?: string;
      reason?: string;
    }>;
    error?: string;
  }>;
  onOpenEntity?: (refKey: string, name: string, uid?: number) => void;
  onToast: (
    title: string,
    detail?: string,
    tone?: "success" | "error" | "info" | "warning"
  ) => void;
}

type SubTabId = "overview" | "individual" | "mentoring";

const PRAISE_THRESHOLD_OPTIONS: ReadonlyArray<AppSelectOption> = [
  { value: "7.75", label: "Ngưỡng ≥ 7.75" },
  { value: "8", label: "Ngưỡng ≥ 8.00" },
  { value: "8.25", label: "Ngưỡng ≥ 8.25" },
  { value: "8.5", label: "Ngưỡng ≥ 8.50" },
];

const WARN_THRESHOLD_OPTIONS: ReadonlyArray<AppSelectOption> = [
  { value: "6", label: "Ngưỡng ≤ 6.00" },
  { value: "6.25", label: "Ngưỡng ≤ 6.25" },
  { value: "6.5", label: "Ngưỡng ≤ 6.50" },
  { value: "6.75", label: "Ngưỡng ≤ 6.75" },
];

const SORT_OPTIONS: ReadonlyArray<AppSelectOption> = [
  { value: "rating_desc", label: "Điểm tập (Cao → Thấp)" },
  { value: "rating_asc", label: "Điểm tập (Thấp → Cao)" },
  { value: "ca_desc", label: "CA (Cao → Thấp)" },
  { value: "ca_asc", label: "CA (Thấp → Cao)" },
  { value: "headroom_desc", label: "Tiềm năng PA − CA (Cao → Thấp)" },
  { value: "headroom_asc", label: "Tiềm năng PA − CA (Thấp → Cao)" },
  { value: "pro_desc", label: "Chuyên nghiệp Pro (Cao → Thấp)" },
  { value: "pro_asc", label: "Chuyên nghiệp Pro (Thấp → Cao)" },
  { value: "det_desc", label: "Quyết tâm Det (Cao → Thấp)" },
  { value: "det_asc", label: "Quyết tâm Det (Thấp → Cao)" },
  { value: "condition_asc", label: "Thể lực (Mệt nhất trước)" },
  { value: "condition_desc", label: "Thể lực (Khỏe nhất trước)" },
  { value: "age_asc", label: "Tuổi (Trẻ → Già)" },
  { value: "age_desc", label: "Tuổi (Già → Trẻ)" },
  { value: "name_asc", label: "Tên (A → Z)" },
  { value: "name_desc", label: "Tên (Z → A)" },
];

function getRatingPillClass(rating: number, dark: boolean, praiseT: number, warnT: number): string {
  if (!rating || rating <= 0) {
    return dark ? "bg-slate-500/18 text-slate-300" : "bg-slate-500/14 text-slate-600";
  }
  const tier = classifyTrainingRating(rating, praiseT, warnT);
  if (tier === "praise") {
    return dark ? "bg-emerald-500/20 text-emerald-300" : "bg-emerald-500/16 text-emerald-700";
  }
  if (tier === "good") {
    return dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/14 text-sky-700";
  }
  if (tier === "warn") {
    return dark ? "bg-rose-500/22 text-rose-300" : "bg-rose-500/16 text-rose-700";
  }
  return dark ? "bg-amber-500/18 text-amber-300" : "bg-amber-500/15 text-amber-700";
}

function getArchetypePillClass(tone: "elite" | "good" | "neutral" | "toxic", dark: boolean): string {
  switch (tone) {
    case "elite":
      return dark ? "bg-emerald-500/20 text-emerald-300" : "bg-emerald-500/15 text-emerald-700";
    case "good":
      return dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/14 text-sky-700";
    case "toxic":
      return dark ? "bg-rose-500/22 text-rose-300" : "bg-rose-500/16 text-rose-700";
    default:
      return dark ? "bg-slate-500/18 text-slate-300" : "bg-slate-500/12 text-slate-600";
  }
}

function getAttrColorClass(v: number, dark: boolean): string {
  if (v <= 0) return "ink-muted";
  if (v >= 16) return dark ? "text-emerald-300" : "text-emerald-700";
  if (v >= 13) return dark ? "text-sky-300" : "text-sky-700";
  if (v <= 7) return dark ? "text-rose-400" : "text-rose-600";
  if (v <= 10) return dark ? "text-amber-300" : "text-amber-700";
  return "ink-primary";
}

const CHECKED_TALKS_STORAGE_KEY = "fm27.training.checkedTalks.v1";

function readCheckedTalkKeys(): Record<string, boolean> {
  try {
    const raw = window.sessionStorage.getItem(CHECKED_TALKS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const out: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (v === true) out[k] = true;
      }
      return out;
    }
  } catch {
    // sessionStorage unavailable
  }
  return {};
}

function isMentoringWarningTip(tip: string): boolean {
  return /(chưa có|thiếu|rủi ro|nguy cơ|loại ngay|cảnh báo|trung bình thấp|yêu cầu tối thiểu)/i.test(
    tip
  );
}

function formatMentoringEffect(raw?: string): string | null {
  const clean = (raw ?? "").trim();
  if (!clean || clean === "0") return null;
  if (clean === "1") return "Ít ảnh hưởng";
  if (clean === "2") return "Ảnh hưởng vừa";
  if (clean === "3") return "Ảnh hưởng lớn";
  if (/^\d+$/.test(clean)) return null;
  return clean;
}

function getUnitAccent(id: string, dark: boolean): { badge: string; iconBg: string } {
  switch (id) {
    case "attacking":
      return {
        badge: dark ? "bg-rose-500/18 text-rose-300" : "bg-rose-500/14 text-rose-700",
        iconBg: dark ? "bg-rose-500/16 text-rose-300" : "bg-rose-500/12 text-rose-600",
      };
    case "midfield":
      return {
        badge: dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/14 text-sky-700",
        iconBg: dark ? "bg-sky-500/16 text-sky-300" : "bg-sky-500/12 text-sky-600",
      };
    case "defending":
      return {
        badge: dark ? "bg-emerald-500/18 text-emerald-300" : "bg-emerald-500/14 text-emerald-700",
        iconBg: dark ? "bg-emerald-500/16 text-emerald-300" : "bg-emerald-500/12 text-emerald-600",
      };
    default:
      return {
        badge: dark ? "bg-amber-500/18 text-amber-300" : "bg-amber-500/14 text-amber-700",
        iconBg: dark ? "bg-amber-500/16 text-amber-300" : "bg-amber-500/12 text-amber-600",
      };
  }
}

export const TrainingProView: React.FC<TrainingProViewProps> = ({
  dark,
  connected,
  readOnlyMode = false,
  clubName,
  gameDate,
  onLoadData,
  onRunAction,
  onOpenEntity,
  onToast,
}) => {
  const personMenu = usePersonContextMenu();
  const [activeTab, setActiveTab] = useState<SubTabId>("overview");
  const [data, setData] = useState<TrainingProResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [busyActionKey, setBusyActionKey] = useState<string | null>(null);

  // Individual tab filter, threshold & honest in-game talk checklist state
  const [praiseThreshold, setPraiseThreshold] = useState<number>(DEFAULT_PRAISE_THRESHOLD);
  const [warnThreshold, setWarnThreshold] = useState<number>(DEFAULT_WARN_THRESHOLD);
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [tierFilter, setTierFilter] = useState<"all" | TrainingPerformanceTier | "unrated">("all");
  const [weakFootOnly, setWeakFootOnly] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<TrainingPlayerSortKey>("rating_desc");
  const [checkedTalkKeys, setCheckedTalkKeys] = useState<Record<string, boolean>>(readCheckedTalkKeys);
  const [talkFeedbackByKey, setTalkFeedbackByKey] = useState<
    Record<string, { status: "ok" | "skipped" | "failed"; text: string }>
  >({});
  const [bulkTalkState, setBulkTalkState] = useState<{
    kind: "praise" | "warn";
    currentIndex: number;
    total: number;
    currentName: string;
    succeeded: number;
    skipped: number;
    failed: number;
  } | null>(null);
  const bulkTalkAbortRef = useRef<boolean>(false);

  const markTalkKeysChecked = useCallback((keys: string[]) => {
    if (keys.length === 0) return;
    setCheckedTalkKeys((prev) => {
      const next = { ...prev };
      for (const k of keys) next[k] = true;
      try {
        window.sessionStorage.setItem(CHECKED_TALKS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage failures
      }
      return next;
    });
  }, []);

  const toggleTalkChecked = useCallback((refKey: string) => {
    setCheckedTalkKeys((prev) => {
      const next = { ...prev };
      if (next[refKey]) {
        delete next[refKey];
      } else {
        next[refKey] = true;
      }
      try {
        window.sessionStorage.setItem(CHECKED_TALKS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage failures
      }
      return next;
    });
  }, []);

  const resetTalkKeys = useCallback((refKeys: string[], label: string) => {
    setCheckedTalkKeys((prev) => {
      const next = { ...prev };
      for (const key of refKeys) {
        delete next[key];
      }
      try {
        window.sessionStorage.setItem(CHECKED_TALKS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage failures
      }
      return next;
    });
    onToastRef.current("Đã đặt lại tiến độ", label, "info");
  }, []);

  const copyTalkChecklist = useCallback(async (title: string, list: TrainingProPlayer[]) => {
    if (list.length === 0) return;
    const text = [
      title,
      ...list.map(
        (p, idx) =>
          `${idx + 1}. ${p.name} (${p.position || "—"}) — ${p.trainingRating.toFixed(2)}`
      ),
    ].join("\n");
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      onToastRef.current(
        "Đã sao chép danh sách",
        `${list.length} cầu thủ — ${title}`,
        "success"
      );
    } catch {
      onToastRef.current(
        "Không thể sao chép danh sách",
        "Vui lòng thử lại.",
        "warning"
      );
    }
  }, []);

  const mountedRef = useRef(true);
  const reqSeqRef = useRef(0);
  const refreshTimerRef = useRef<number | null>(null);

  const onLoadDataRef = useRef(onLoadData);
  onLoadDataRef.current = onLoadData;
  const onRunActionRef = useRef(onRunAction);
  onRunActionRef.current = onRunAction;
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, []);

  const loadTrainingPro = useCallback(
    async (showToastOnErr = false) => {
      if (!connected) return;
      const seq = ++reqSeqRef.current;
      setLoading(true);
      setError(null);
      try {
        const res = await onLoadDataRef.current();
        if (!mountedRef.current || seq !== reqSeqRef.current) return;
        if (!res || !res.ok) {
          const msg = res?.error || "Không thể đọc dữ liệu Tập luyện & Mentoring từ FM27.";
          setError(msg);
          if (showToastOnErr) onToastRef.current("Tải Tập luyện thất bại", msg, "error");
        } else {
          setData(res);
        }
      } catch (e) {
        if (!mountedRef.current || seq !== reqSeqRef.current) return;
        const msg = e instanceof Error ? e.message : String(e);
        setError(msg);
        if (showToastOnErr) onToastRef.current("Lỗi kết nối Bridge", msg, "error");
      } finally {
        if (mountedRef.current && seq === reqSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [connected]
  );

  useEffect(() => {
    if (connected) {
      void loadTrainingPro(false);
    }
  }, [connected, loadTrainingPro]);

  const executeAction = useCallback(
    async (actionKey: string, op: string, refKeys?: string[], label?: string, refreshAfter = false) => {
      if (readOnlyMode) {
        onToastRef.current("Chế độ chỉ đọc đang bật", "Hãy tắt Chế độ Chỉ đọc để gửi lệnh sang FM27.", "warning");
        return;
      }
      if (!connected) {
        onToastRef.current("Chưa kết nối FM27", "Vui lòng kết nối Bridge trước khi thao tác.", "warning");
        return;
      }
      setBusyActionKey(actionKey);
      try {
        const res = await onRunActionRef.current(op, refKeys, label);
        if (!mountedRef.current) return;
        if (res?.ok) {
          const countInfo =
            typeof res.dispatched === "number" && res.dispatched > 0
              ? `Đã gửi lệnh thành công cho ${res.dispatched} cầu thủ.`
              : "Lệnh đã được gửi tới FM27.";
          onToastRef.current(label || "Thao tác thành công", countInfo, "success");
          if (refreshAfter) {
            if (refreshTimerRef.current !== null) {
              window.clearTimeout(refreshTimerRef.current);
            }
            refreshTimerRef.current = window.setTimeout(() => {
              refreshTimerRef.current = null;
              if (mountedRef.current) {
                void loadTrainingPro(false);
              }
            }, 600);
          }
        } else {
          onToastRef.current(
            `${label || "Thao tác"} không thành công`,
            res?.error || "FM27 không chấp nhận lệnh này ở màn hình hiện tại.",
            "error"
          );
        }
      } catch (e) {
        if (!mountedRef.current) return;
        const msg = e instanceof Error ? e.message : String(e);
        onToastRef.current(`Lỗi khi ${label || op}`, msg, "error");
      } finally {
        if (mountedRef.current) {
          setBusyActionKey(null);
        }
      }
    },
    [connected, loadTrainingPro, readOnlyMode]
  );

  const runSingleTrainingTalk = useCallback(
    async (kind: "praise" | "warn", player: TrainingProPlayer) => {
      if (readOnlyMode) {
        onToastRef.current(
          "Đang bật Chế độ Chỉ đọc",
          "Tắt Chế độ Chỉ đọc ở thanh tiêu đề để khen/nhắc trực tiếp vào FM27.",
          "warning"
        );
        return;
      }
      if (!connected) {
        onToastRef.current(
          "Chưa kết nối FM27",
          "Vui lòng kết nối Bridge trước khi thao tác.",
          "warning"
        );
        return;
      }
      const op = kind === "praise" ? "praise_training" : "warn_training";
      const verb = kind === "praise" ? "Khen thưởng" : "Nhắc nhở";
      const key = `talk:${player.refKey}`;
      setBusyActionKey(key);
      try {
        const res = await onRunActionRef.current(op, [player.refKey], `${verb} ${player.name}`);
        if (!mountedRef.current) return;
        const first = Array.isArray(res?.results) && res.results.length > 0 ? res.results[0] : null;
        if (res?.ok || (res?.succeeded ?? 0) > 0 || first?.status === "ok") {
          const replyText = first?.reply || "Đã hoàn tất hội thoại trong FM27.";
          markTalkKeysChecked([player.refKey]);
          setTalkFeedbackByKey((prev) => ({
            ...prev,
            [player.refKey]: { status: "ok", text: replyText },
          }));
          onToastRef.current(`${verb} ${player.name} thành công`, replyText, "success");
          if (refreshTimerRef.current !== null) {
            window.clearTimeout(refreshTimerRef.current);
          }
          refreshTimerRef.current = window.setTimeout(() => {
            refreshTimerRef.current = null;
            if (mountedRef.current) void loadTrainingPro(false);
          }, 700);
        } else if ((res?.skipped ?? 0) > 0 || first?.status === "skipped") {
          const reason =
            first?.reason ||
            res?.error ||
            "Cầu thủ này vừa trao đổi tập luyện gần đây trong FM27.";
          markTalkKeysChecked([player.refKey]);
          setTalkFeedbackByKey((prev) => ({
            ...prev,
            [player.refKey]: { status: "skipped", text: reason },
          }));
          onToastRef.current(`${player.name} đã xử lý gần đây`, reason, "info");
        } else {
          const errMsg = first?.reason || res?.error || "Không thể thực hiện hội thoại lúc này.";
          setTalkFeedbackByKey((prev) => ({
            ...prev,
            [player.refKey]: { status: "failed", text: errMsg },
          }));
          onToastRef.current(`${verb} ${player.name} thất bại`, errMsg, "warning");
        }
      } catch (e) {
        if (!mountedRef.current) return;
        const msg = e instanceof Error ? e.message : String(e);
        onToastRef.current(`Lỗi khi ${verb.toLowerCase()} ${player.name}`, msg, "error");
      } finally {
        if (mountedRef.current) setBusyActionKey(null);
      }
    },
    [connected, loadTrainingPro, markTalkKeysChecked, readOnlyMode]
  );

  const runBulkTrainingTalk = useCallback(
    async (kind: "praise" | "warn", list: TrainingProPlayer[]) => {
      if (readOnlyMode) {
        onToastRef.current(
          "Đang bật Chế độ Chỉ đọc",
          "Tắt Chế độ Chỉ đọc ở thanh tiêu đề để khen/nhắc hàng loạt vào FM27.",
          "warning"
        );
        return;
      }
      if (!connected || list.length === 0) return;

      const unchecked = list.filter((p) => !checkedTalkKeys[p.refKey]);
      const targets = unchecked.length > 0 ? unchecked : list;
      const op = kind === "praise" ? "praise_training" : "warn_training";
      const verb = kind === "praise" ? "Khen thưởng" : "Nhắc nhở";

      bulkTalkAbortRef.current = false;
      let succeeded = 0;
      let skipped = 0;
      let failed = 0;
      let aborted = false;

      for (let i = 0; i < targets.length; i++) {
        if (!mountedRef.current || bulkTalkAbortRef.current) {
          aborted = true;
          break;
        }
        const player = targets[i];
        setBulkTalkState({
          kind,
          currentIndex: i + 1,
          total: targets.length,
          currentName: player.name,
          succeeded,
          skipped,
          failed,
        });

        try {
          const res = await onRunActionRef.current(op, [player.refKey], `${verb} ${player.name}`);
          if (!mountedRef.current) return;
          const first = Array.isArray(res?.results) && res.results.length > 0 ? res.results[0] : null;
          if (res?.ok || (res?.succeeded ?? 0) > 0 || first?.status === "ok") {
            succeeded += 1;
            markTalkKeysChecked([player.refKey]);
            setTalkFeedbackByKey((prev) => ({
              ...prev,
              [player.refKey]: {
                status: "ok",
                text: first?.reply || "Đã hoàn tất hội thoại trong FM27.",
              },
            }));
          } else if ((res?.skipped ?? 0) > 0 || first?.status === "skipped") {
            skipped += 1;
            markTalkKeysChecked([player.refKey]);
            setTalkFeedbackByKey((prev) => ({
              ...prev,
              [player.refKey]: {
                status: "skipped",
                text: first?.reason || res?.error || "Đã trao đổi gần đây (bỏ qua).",
              },
            }));
          } else {
            failed += 1;
            setTalkFeedbackByKey((prev) => ({
              ...prev,
              [player.refKey]: {
                status: "failed",
                text: first?.reason || res?.error || "Không gửi được phản hồi.",
              },
            }));
          }
        } catch (e) {
          failed += 1;
          const msg = e instanceof Error ? e.message : String(e);
          if (mountedRef.current) {
            setTalkFeedbackByKey((prev) => ({
              ...prev,
              [player.refKey]: { status: "failed", text: msg },
            }));
          }
        }
      }

      if (!mountedRef.current) return;
      setBulkTalkState(null);

      const parts: string[] = [];
      if (succeeded > 0) parts.push(`Thành công ${succeeded}`);
      if (skipped > 0) parts.push(`Bỏ qua (vừa trao đổi) ${skipped}`);
      if (failed > 0) parts.push(`Lỗi ${failed}`);
      const summaryText = parts.join(" · ") || "Không có cầu thủ nào được xử lý.";

      onToastRef.current(
        aborted ? `Đã dừng ${verb.toLowerCase()} hàng loạt` : `${verb} hàng loạt hoàn tất`,
        summaryText,
        succeeded > 0 ? "success" : skipped > 0 ? "info" : "warning"
      );

      if (succeeded > 0) {
        if (refreshTimerRef.current !== null) {
          window.clearTimeout(refreshTimerRef.current);
        }
        refreshTimerRef.current = window.setTimeout(() => {
          refreshTimerRef.current = null;
          if (mountedRef.current) void loadTrainingPro(false);
        }, 700);
      }
    },
    [checkedTalkKeys, connected, loadTrainingPro, markTalkKeysChecked, readOnlyMode]
  );

  const players = useMemo(() => data?.players ?? [], [data]);
  const units = useMemo(() => data?.units ?? [], [data]);
  const mentoringGroups = useMemo(() => data?.mentoringGroups ?? [], [data]);

  const partition = useMemo(
    () =>
      partitionPraiseWarnCandidates(players, {
        praiseThreshold,
        warnThreshold,
      }),
    [players, praiseThreshold, warnThreshold]
  );

  const praiseDoneCount = useMemo(
    () => partition.praise.filter((p) => Boolean(checkedTalkKeys[p.refKey])).length,
    [partition.praise, checkedTalkKeys]
  );
  const warnDoneCount = useMemo(
    () => partition.warn.filter((p) => Boolean(checkedTalkKeys[p.refKey])).length,
    [partition.warn, checkedTalkKeys]
  );

  const filteredPlayers = useMemo(
    () =>
      filterAndSortTrainingPlayers(players, {
        query: searchQuery,
        tier: tierFilter,
        weakFootOnly,
        sortBy,
        praiseThreshold,
        warnThreshold,
      }),
    [players, praiseThreshold, searchQuery, sortBy, tierFilter, warnThreshold, weakFootOnly]
  );

  const mentoringHealth = useMemo(
    () => analyzeMentoringGroupHealth(mentoringGroups, players),
    [mentoringGroups, players]
  );

  const displayClubName = data?.clubName || clubName || "Đội một";
  const summary = data?.summary;
  const effectiveAvgRating =
    summary && summary.avgRating > 0 ? summary.avgRating : partition.avgRating;

  const isBusy = (key: string) => busyActionKey === key;

  const toggleColumnSort = useCallback(
    (primary: TrainingPlayerSortKey, secondary: TrainingPlayerSortKey) => {
      setSortBy((prev) => (prev === primary ? secondary : primary));
    },
    []
  );

  const renderSortIcon = (
    ascKey: TrainingPlayerSortKey,
    descKey: TrainingPlayerSortKey
  ) => {
    if (sortBy === ascKey) {
      return <ArrowUp className="w-3 h-3 text-accent shrink-0" />;
    }
    if (sortBy === descKey) {
      return <ArrowDown className="w-3 h-3 text-accent shrink-0" />;
    }
    return (
      <ArrowUpDown className="w-3 h-3 opacity-35 group-hover/sort:opacity-75 shrink-0 transition-opacity" />
    );
  };

  // Disconnected state
  if (!connected) {
    return (
      <div className="p-4 sm:p-5 max-w-5xl mx-auto animate-enter">
        <div className="surface-hero rounded-2xl p-8 text-center flex flex-col items-center gap-3">
          <div
            className={`w-12 h-12 rounded-2xl flex items-center justify-center ${
              dark ? "bg-slate-500/18 text-slate-300" : "bg-slate-500/12 text-slate-600"
            }`}
          >
            <WifiOff className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-bold ink-primary">Chưa kết nối FM27 Bridge</h2>
            <p className="text-xs ink-secondary mt-1 max-w-md mx-auto">
              Hãy mở Football Manager 27 và kết nối Bridge để quản lý Lịch tập Tuần, theo dõi danh sách Khen/Nhắc Tập luyện và tối ưu Mentoring bằng chỉ số ẩn RAM trực tiếp.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-3.5 sm:p-5 max-w-[1440px] mx-auto space-y-4 animate-enter">
      {/* Top Hero Header */}
      <div className="surface-hero rounded-2xl p-4">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <ClubCrest name={displayClubName} size="md" dark={dark} />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-base font-extrabold tracking-tight ink-primary truncate">
                  Training &amp; Mentoring Studio Pro
                </h1>
                {data?.ramTurbo && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                      dark ? "bg-emerald-500/18 text-emerald-300" : "bg-emerald-500/14 text-emerald-700"
                    }`}
                  >
                    <Zap className="w-3 h-3" />
                    RAM Personality Live
                  </span>
                )}
                {readOnlyMode && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                      dark ? "bg-amber-500/18 text-amber-300" : "bg-amber-500/14 text-amber-700"
                    }`}
                  >
                    Chỉ đọc
                  </span>
                )}
              </div>
              <p className="text-xs ink-secondary mt-0.5 truncate">
                {displayClubName}
                {gameDate ? ` · ${gameDate}` : ""}
                {data?.facilities ? ` · ${data.facilities}` : ""}
                {data?.elapsedMs ? ` · ${data.elapsedMs}ms` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Subtab Segmented Pill */}
            <div className="surface-well p-1 rounded-xl inline-flex items-center gap-1">
              {(
                [
                  { id: "overview" as const, label: "Tổng quan & Lịch tuần", icon: Calendar },
                  {
                    id: "individual" as const,
                    label: `Cá nhân & Khen/Nhắc (${players.length})`,
                    icon: Dumbbell,
                  },
                  {
                    id: "mentoring" as const,
                    label: `Mentoring Pro (${mentoringGroups.length})`,
                    icon: HeartHandshake,
                  },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? "bg-accent text-[var(--accent-fg)] shadow-sm"
                        : "ink-secondary hover:ink-primary"
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => void loadTrainingPro(true)}
              disabled={loading}
              className="btn-tonal px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>Làm mới</span>
            </button>
          </div>
        </div>

        {/* Error strip */}
        {error && (
          <div
            className={`mt-3 rounded-xl px-3.5 py-2.5 text-xs flex items-center gap-2 ${
              dark ? "bg-rose-500/18 text-rose-200" : "bg-rose-500/14 text-rose-800"
            }`}
          >
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span className="flex-1">{error}</span>
          </div>
        )}
      </div>

      {/* Initial Loading Skeleton */}
      {loading && !data && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="surface-card rounded-2xl p-3.5 animate-pulse space-y-2.5">
              <div className="h-3 w-24 rounded-full surface-elevated" />
              <div className="h-7 w-20 rounded-xl surface-elevated" />
              <div className="h-3 w-36 rounded-full surface-elevated" />
            </div>
          ))}
        </div>
      )}

      {/* ==================== SUBTAB 1: OVERVIEW & WEEKLY SCHEDULE ==================== */}
      {activeTab === "overview" && (
        <div className="space-y-4 animate-enter">
          {/* 4 Hero KPI Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
            {/* Avg Training Rating */}
            <div className="surface-card rounded-2xl p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                  Điểm tập Trung bình
                </span>
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                    dark ? "bg-emerald-500/16 text-emerald-300" : "bg-emerald-500/12 text-emerald-700"
                  }`}
                >
                  <Activity className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-extrabold tabular-nums font-mono-code ink-primary">
                  {effectiveAvgRating > 0 ? effectiveAvgRating.toFixed(2) : "—"}
                </span>
                {summary?.statusText && (
                  <span
                    className={`px-2 py-0.5 rounded-lg text-[10.5px] font-semibold truncate ${
                      dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/14 text-sky-700"
                    }`}
                  >
                    {summary.statusText}
                  </span>
                )}
              </div>
              <p className="text-[11px] ink-secondary truncate">
                {summary?.monthlyText || `Đang theo dõi ${players.length} cầu thủ đội một`}
              </p>
            </div>

            {/* Improved vs Regressed */}
            <div className="surface-card rounded-2xl p-3.5 flex flex-col justify-between gap-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                  Tiến bộ / Sa sút
                </span>
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                    dark ? "bg-sky-500/16 text-sky-300" : "bg-sky-500/12 text-sky-700"
                  }`}
                >
                  <TrendingUp className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-center gap-4 tabular-nums font-mono-code">
                <div className="flex items-center gap-1">
                  <TrendingUp className={`w-4 h-4 ${dark ? "text-emerald-400" : "text-emerald-600"}`} />
                  <span className={`text-xl font-extrabold ${dark ? "text-emerald-300" : "text-emerald-700"}`}>
                    +{summary?.improvedCount ?? 0}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <TrendingDown className={`w-4 h-4 ${dark ? "text-rose-400" : "text-rose-600"}`} />
                  <span className={`text-xl font-extrabold ${dark ? "text-rose-300" : "text-rose-700"}`}>
                    -{summary?.regressedCount ?? 0}
                  </span>
                </div>
              </div>
              <p className="text-[11px] ink-secondary truncate">
                {summary?.notableDevelopments || "Tổng hợp phát triển chỉ số cá nhân gần đây"}
              </p>
            </div>

            {/* Praise Candidates */}
            <button
              type="button"
              onClick={() => {
                setTierFilter("praise");
                setActiveTab("individual");
              }}
              className="surface-card rounded-2xl p-3.5 text-left flex flex-col justify-between gap-2 hover:brightness-105 transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                  Đáng khen (≥ {praiseThreshold.toFixed(1)})
                </span>
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                    dark ? "bg-emerald-500/18 text-emerald-300" : "bg-emerald-500/14 text-emerald-700"
                  }`}
                >
                  <ThumbsUp className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <span
                  className={`text-2xl font-extrabold tabular-nums font-mono-code ${
                    dark ? "text-emerald-300" : "text-emerald-700"
                  }`}
                >
                  {partition.praise.length}
                </span>
                <span className="text-[11px] ink-secondary">cầu thủ nên khen trong FM27</span>
              </div>
              <p className="text-[11px] text-accent font-semibold">Mở danh sách cần Khen →</p>
            </button>

            {/* Warn Candidates */}
            <button
              type="button"
              onClick={() => {
                setTierFilter("warn");
                setActiveTab("individual");
              }}
              className="surface-card rounded-2xl p-3.5 text-left flex flex-col justify-between gap-2 hover:brightness-105 transition-all cursor-pointer"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider ink-muted">
                  Cần nhắc (≤ {warnThreshold.toFixed(1)})
                </span>
                <div
                  className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                    dark ? "bg-rose-500/18 text-rose-300" : "bg-rose-500/14 text-rose-700"
                  }`}
                >
                  <ThumbsDown className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline gap-2">
                <span
                  className={`text-2xl font-extrabold tabular-nums font-mono-code ${
                    dark ? "text-rose-300" : "text-rose-700"
                  }`}
                >
                  {partition.warn.length}
                </span>
                <span className="text-[11px] ink-secondary">cầu thủ tập luyện dưới mức</span>
              </div>
              <p className={`text-[11px] font-semibold ${dark ? "text-rose-300" : "text-rose-600"}`}>
                Mở danh sách cần Nhắc →
              </p>
            </button>
          </div>

          {/* 1-Click Native Training Toolbar */}
          <div className="surface-card rounded-2xl p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-accent" />
                <h2 className="text-[13px] font-bold ink-primary">Điều khiển Lịch tập &amp; Cường độ Native (1-Click)</h2>
              </div>
              <span className="text-[11px] ink-muted">
                Gửi trực tiếp ActionID / InteropEvent vào FM27
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={readOnlyMode || isBusy("set_recommended_intensity")}
                onClick={() =>
                  void executeAction(
                    "set_recommended_intensity",
                    "set_recommended_intensity",
                    undefined,
                    "Cường độ đề xuất",
                    true
                  )
                }
                className="btn-primary px-3.5 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed"
              >
                {isBusy("set_recommended_intensity") ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Flame className="w-3.5 h-3.5" />
                )}
                <span>Cường độ đề xuất</span>
              </button>

              <button
                type="button"
                disabled={readOnlyMode || isBusy("assistant_assign_individual")}
                onClick={() =>
                  void executeAction(
                    "assistant_assign_individual",
                    "assistant_assign_individual",
                    undefined,
                    "Trợ lý xếp tập cá nhân",
                    true
                  )
                }
                className="btn-tonal px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed"
              >
                {isBusy("assistant_assign_individual") ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <UserCheck className="w-3.5 h-3.5" />
                )}
                <span>Trợ lý xếp tập cá nhân</span>
              </button>

              <button
                type="button"
                disabled={readOnlyMode || isBusy("auto_select_focus")}
                onClick={() =>
                  void executeAction("auto_select_focus", "auto_select_focus", undefined, "Tự chọn Focus tập luyện", true)
                }
                className="btn-tonal px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed"
              >
                {isBusy("auto_select_focus") ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5" />
                )}
                <span>Tự chọn Focus</span>
              </button>

              <div className="flex-1" />

              <button
                type="button"
                disabled={readOnlyMode || isBusy("copy_week")}
                onClick={() => void executeAction("copy_week", "copy_week", undefined, "Sao chép tuần tập")}
                className="btn-tonal px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed"
              >
                {isBusy("copy_week") ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ClipboardCopy className="w-3.5 h-3.5" />
                )}
                <span>Sao chép tuần</span>
              </button>

              <button
                type="button"
                disabled={readOnlyMode || isBusy("paste_week")}
                onClick={() => void executeAction("paste_week", "paste_week", undefined, "Dán tuần tập", true)}
                className="btn-tonal px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed"
              >
                {isBusy("paste_week") ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ClipboardPaste className="w-3.5 h-3.5" />
                )}
                <span>Dán tuần</span>
              </button>

              <button
                type="button"
                disabled={readOnlyMode || isBusy("reset_week")}
                onClick={() => void executeAction("reset_week", "reset_week", undefined, "Reset tuần tập", true)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed ${
                  dark
                    ? "bg-rose-500/18 text-rose-300 hover:bg-rose-500/26"
                    : "bg-rose-500/14 text-rose-700 hover:bg-rose-500/22"
                }`}
              >
                {isBusy("reset_week") ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                <span>Reset tuần</span>
              </button>
            </div>
          </div>

          {/* Weekly Schedule Card */}
          <div className="surface-card rounded-2xl p-3.5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Calendar className="w-4 h-4 text-accent" />
                  <h2 className="text-[13px] font-bold ink-primary">
                    Lịch tập Tuần hiện tại
                    {data?.calendar?.scheduleName ? ` · ${data.calendar.scheduleName}` : ""}
                  </h2>
                  {data?.calendar?.scheduleCategory && (
                    <span className="bg-accent-soft text-accent px-2 py-0.5 rounded-full text-[10.5px] font-semibold">
                      {data.calendar.scheduleCategory}
                    </span>
                  )}
                  {data?.calendar && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-semibold ${
                        data.calendar.humanControlled
                          ? dark
                            ? "bg-emerald-500/18 text-emerald-300"
                            : "bg-emerald-500/14 text-emerald-700"
                          : dark
                            ? "bg-amber-500/18 text-amber-300"
                            : "bg-amber-500/14 text-amber-700"
                      }`}
                    >
                      {data.calendar.humanControlled ? "HLV tự quản lý" : "Trợ lý phụ trách"}
                    </span>
                  )}
                </div>
                {(data?.calendar?.scheduleDescription || data?.calendar?.weekStartDate) && (
                  <p className="text-[11px] ink-secondary mt-0.5">
                    {data.calendar.weekStartDate ? `Bắt đầu tuần: ${data.calendar.weekStartDate}` : ""}
                    {data.calendar.weekStartDate && data.calendar.scheduleDescription ? " · " : ""}
                    {data.calendar.scheduleDescription}
                  </p>
                )}
              </div>

              {(summary?.lastWeekTemplate || summary?.lastWeekCategory) && (
                <div className="surface-elevated rounded-xl px-3 py-1.5 text-[11px]">
                  <span className="ink-muted">Tuần trước: </span>
                  <span className="font-semibold ink-primary">
                    {summary.lastWeekTemplate || summary.lastWeekCategory}
                  </span>
                  {summary.lastWeekTemplate && summary.lastWeekCategory && (
                    <span className="ink-secondary"> ({summary.lastWeekCategory})</span>
                  )}
                </div>
              )}
            </div>

            {data?.calendar?.days && data.calendar.days.length > 0 ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
                {data.calendar.days.map((day, idx) => (
                  <div
                    key={`${day.dayOfWeek}_${idx}`}
                    className={`rounded-xl p-2.5 flex flex-col justify-between gap-1.5 transition-all ${
                      day.isCurrent
                        ? "bg-accent-soft"
                        : day.hasPassed
                          ? "surface-well opacity-75"
                          : "surface-elevated"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-xs font-bold truncate ${
                          day.isCurrent ? "text-accent" : "ink-primary"
                        }`}
                      >
                        {day.dayOfWeek}
                      </span>
                      {day.dayOfMonth && (
                        <span className="text-[10.5px] font-mono-code tabular-nums ink-muted">
                          {day.dayOfMonth}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] ink-secondary line-clamp-3 min-h-[28px]">
                      {day.label || (day.isCurrent ? "Hôm nay" : "Buổi tập thường kỳ")}
                    </p>
                    <div className="flex items-center justify-between">
                      {day.isCurrent ? (
                        <span className="text-[10px] font-bold uppercase tracking-wide text-accent">
                          Hôm nay
                        </span>
                      ) : day.hasPassed ? (
                        <span className="text-[10px] ink-muted">Đã qua</span>
                      ) : (
                        <span className="text-[10px] ink-muted">Sắp tới</span>
                      )}
                      {day.intensity > 0 && (
                        <span className="text-[10px] font-mono-code tabular-nums px-1.5 py-0.5 rounded-md surface-card ink-secondary">
                          {day.intensity.toFixed(1)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="surface-well rounded-xl p-3 text-xs ink-secondary flex items-center justify-between gap-3">
                <span>
                  {data?.calendar?.daysOverviewText ||
                    "Lịch tập chi tiết từng ngày sẽ hiển thị khi màn hình Training Calendar của FM27 được mở hoặc làm mới."}
                </span>
                {data?.calendar?.intensityAverage ? (
                  <span className="font-mono-code tabular-nums font-semibold ink-primary shrink-0">
                    Cường độ TB: {data.calendar.intensityAverage.toFixed(1)}
                  </span>
                ) : null}
              </div>
            )}
          </div>

          {/* 4 Training Units Cards */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-accent" />
                <h2 className="text-[13px] font-bold ink-primary">4 Nhóm tập chuyên môn (Training Units)</h2>
              </div>
              <span className="text-[11px] ink-muted">Attacking · Midfield · Defending · Goalkeeping</span>
            </div>

            {units.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                {units.map((unit: TrainingUnitSummary) => {
                  const tone = getUnitAccent(unit.id, dark);
                  return (
                    <div key={unit.id} className="surface-card rounded-2xl p-3.5 flex flex-col gap-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${tone.iconBg}`}>
                            {unit.id === "goalkeeping" ? (
                              <Shield className="w-4 h-4" />
                            ) : unit.id === "attacking" ? (
                              <Target className="w-4 h-4" />
                            ) : unit.id === "defending" ? (
                              <ShieldAlert className="w-4 h-4" />
                            ) : (
                              <Compass className="w-4 h-4" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <h3 className="text-[13px] font-bold ink-primary truncate">{unit.name}</h3>
                            {unit.type && !/^\d+$/.test(unit.type.trim()) && (
                              <p className="text-[10.5px] ink-muted truncate">{unit.type}</p>
                            )}
                          </div>
                        </div>
                        {unit.involvement && (
                          <span className={`px-2 py-0.5 rounded-lg text-[10.5px] font-semibold shrink-0 ${tone.badge}`}>
                            {unit.involvement}
                          </span>
                        )}
                      </div>

                      {unit.nextWeekInvolvement && (
                        <div className="surface-well rounded-xl px-2.5 py-1.5 text-[11px] flex items-center justify-between">
                          <span className="ink-muted">Tuần tới</span>
                          <span className="font-semibold ink-primary">{unit.nextWeekInvolvement}</span>
                        </div>
                      )}

                      <div className="space-y-1">
                        <span className="text-[10.5px] font-semibold uppercase tracking-wide ink-muted">
                          Chỉ số trọng tâm tuần này
                        </span>
                        {unit.topAttributes.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {unit.topAttributes.slice(0, 6).map((attr) => (
                              <span
                                key={attr}
                                className="surface-elevated px-2 py-0.5 rounded-lg text-[10.5px] font-medium ink-primary"
                              >
                                {attr}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <p className="text-[11px] ink-muted">Chưa có chỉ số nổi bật</p>
                        )}
                      </div>

                      {unit.nextWeekTopAttributes.length > 0 && (
                        <div className="space-y-1">
                          <span className="text-[10px] font-semibold uppercase tracking-wide ink-muted">
                            Trọng tâm tuần tới
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {unit.nextWeekTopAttributes.slice(0, 4).map((attr) => (
                              <span
                                key={attr}
                                className="surface-well px-2 py-0.5 rounded-md text-[10px] ink-secondary"
                              >
                                {attr}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="surface-card rounded-2xl p-5 text-center text-xs ink-secondary">
                FM27 chưa trả về dữ liệu 4 nhóm tập (Attacking / Midfield / Defending / Goalkeeping). Hãy nhấn Làm mới khi đang ở giao diện CLB.
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== SUBTAB 2: INDIVIDUAL TRAINING & BULK PRAISE / WARN ==================== */}
      {activeTab === "individual" && (
        <div className="space-y-3.5 animate-enter">
          {/* Interactive Praise & Warn In-Game Conversation Checklists — Balanced 3-Zone Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-stretch">
            {/* Praise Card — 1-Click Native Bulk Praise */}
            {(() => {
              const praiseTotal = partition.praise.length;
              const praiseAllDone = praiseTotal > 0 && praiseDoneCount === praiseTotal;
              const praiseProgressPct =
                praiseTotal > 0 ? Math.round((praiseDoneCount / praiseTotal) * 100) : 0;
              return (
                <div
                  className={`rounded-2xl p-3.5 flex flex-col gap-2.5 h-full ${
                    dark ? "bg-emerald-500/12" : "bg-emerald-500/10"
                  }`}
                >
                  {/* Zone 1: Aligned Compact Header */}
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          dark
                            ? "bg-emerald-500/22 text-emerald-300"
                            : "bg-emerald-500/20 text-emerald-700"
                        }`}
                      >
                        <ThumbsUp className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h2
                            className={`text-[13px] font-bold leading-tight ${
                              dark ? "text-emerald-100" : "text-emerald-950"
                            }`}
                          >
                            Khen thưởng Tập luyện (≥ {praiseThreshold.toFixed(1)})
                          </h2>
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                              dark
                                ? "bg-emerald-500/20 text-emerald-200"
                                : "bg-white/75 text-emerald-800"
                            }`}
                          >
                            <Zap className="w-2.5 h-2.5" />
                            Tự động FM27
                          </span>
                        </div>
                        <p
                          className={`text-[11px] mt-0.5 leading-snug ${
                            dark ? "text-emerald-200/75" : "text-emerald-900/75"
                          }`}
                        >
                          {bulkTalkState?.kind === "praise"
                            ? `Đang khen ${bulkTalkState.currentIndex}/${bulkTalkState.total}: ${bulkTalkState.currentName}...`
                            : "Hội thoại tự động FM27 · tick sẵn để bỏ qua"}
                        </p>
                      </div>
                    </div>
                    <div className="w-36 shrink-0">
                      <AppSelect
                        value={String(praiseThreshold)}
                        onChange={(v) => setPraiseThreshold(Number(v) || DEFAULT_PRAISE_THRESHOLD)}
                        options={PRAISE_THRESHOLD_OPTIONS}
                        size="sm"
                        aria-label="Ngưỡng khen thưởng"
                      />
                    </div>
                  </div>

                  {/* Symmetrical Progress Track */}
                  <div
                    className={`h-1 w-full rounded-full overflow-hidden ${
                      dark ? "bg-black/25" : "bg-emerald-950/10"
                    }`}
                  >
                    <div
                      className="h-full rounded-full bg-emerald-400 transition-all duration-300"
                      style={{ width: `${praiseProgressPct}%` }}
                    />
                  </div>

                  {/* Zone 2: Uniform Inset Player Tray (Top-Left Anchored) */}
                  <div
                    className={`rounded-xl p-2.5 flex-1 min-h-[112px] lg:h-[126px] lg:flex-none overflow-y-auto flex flex-col justify-between gap-2 ${
                      dark ? "bg-black/22" : "bg-white/55"
                    }`}
                  >
                    {praiseTotal > 0 ? (
                      <>
                        <div className="flex flex-wrap items-start content-start gap-1.5">
                          {partition.praise.map((p) => {
                            const checked = Boolean(checkedTalkKeys[p.refKey]);
                            const fb = talkFeedbackByKey[p.refKey];
                            const isCurrentRunning =
                              bulkTalkState?.kind === "praise" &&
                              bulkTalkState.currentName === p.name;
                            return (
                              <div
                                key={p.refKey}
                                onContextMenu={(e) => personMenu.open(e, { refKey: p.refKey, name: p.name, uid: p.uid, isMine: true })}
                                title={
                                  fb?.text
                                    ? `${p.name}: ${fb.text}`
                                    : checked
                                      ? "Đã khen xong (bấm ô vuông để bỏ tick nếu muốn chạy lại)"
                                      : "Chưa khen — nằm trong danh sách chạy hàng loạt"
                                }
                                className={`inline-flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-lg text-[11px] font-semibold leading-none transition-all ${
                                  isCurrentRunning
                                    ? dark
                                      ? "bg-emerald-400/35 text-emerald-50"
                                      : "bg-emerald-500/30 text-emerald-950"
                                    : checked
                                      ? dark
                                        ? "bg-emerald-500/12 text-emerald-200/70"
                                        : "bg-emerald-500/10 text-emerald-900/65"
                                      : dark
                                        ? "bg-emerald-500/22 text-emerald-50"
                                        : "bg-white/90 text-emerald-950"
                                }`}
                              >
                                <button
                                  type="button"
                                  disabled={bulkTalkState !== null}
                                  onClick={() => toggleTalkChecked(p.refKey)}
                                  aria-label={
                                    checked
                                      ? `Bỏ đánh dấu ${p.name}`
                                      : `Đánh dấu đã khen ${p.name}`
                                  }
                                  className={`w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 transition cursor-pointer disabled:opacity-50 ${
                                    checked
                                      ? "bg-emerald-500 text-slate-950"
                                      : dark
                                        ? "bg-black/35 hover:bg-black/50"
                                        : "bg-emerald-900/15 hover:bg-emerald-900/25"
                                  }`}
                                >
                                  {isCurrentRunning ? (
                                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                  ) : (
                                    checked && <Check className="w-2.5 h-2.5 stroke-[3]" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onOpenEntity?.(p.refKey, p.name, p.uid)}
                                  className={`cursor-pointer hover:underline ${
                                    checked ? "line-through opacity-85" : ""
                                  }`}
                                  title="Mở hồ sơ cầu thủ"
                                >
                                  {p.name}
                                </button>
                                <span className="font-mono-code tabular-nums text-[10.5px] opacity-75">
                                  {p.trainingRating.toFixed(2)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                        {praiseTotal <= 3 && (
                          <p
                            className={`text-[10.5px] leading-snug ${
                              dark ? "text-emerald-200/55" : "text-emerald-900/60"
                            }`}
                          >
                            {praiseAllDone
                              ? `Đã hoàn tất khen thưởng ${praiseTotal}/${praiseTotal} cầu thủ đạt ngưỡng.`
                              : `Có ${praiseTotal} cầu thủ đạt ngưỡng — có thể hạ ngưỡng để khen thêm.`}
                          </p>
                        )}
                      </>
                    ) : (
                      <div className="flex-1 flex items-center justify-center gap-1.5 text-[11.5px] ink-secondary">
                        <ThumbsUp className="w-3.5 h-3.5 opacity-60" />
                        <span>Không có cầu thủ nào đạt ngưỡng ≥ {praiseThreshold.toFixed(1)}</span>
                      </div>
                    )}
                  </div>

                  {/* Zone 3: Pinned Aligned Footer */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 shrink-0">
                    <div className="flex items-center gap-1.5">
                      {bulkTalkState?.kind === "praise" ? (
                        <button
                          type="button"
                          onClick={() => {
                            bulkTalkAbortRef.current = true;
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                            dark
                              ? "bg-rose-500/28 text-rose-200 hover:bg-rose-500/38"
                              : "bg-rose-500/20 text-rose-800 hover:bg-rose-500/30"
                          }`}
                        >
                          <Square className="w-3 h-3 fill-current" />
                          <span>
                            Dừng ({bulkTalkState.currentIndex}/{bulkTalkState.total})
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={
                            readOnlyMode ||
                            !connected ||
                            praiseTotal === 0 ||
                            bulkTalkState !== null ||
                            busyActionKey !== null
                          }
                          onClick={() => void runBulkTrainingTalk("praise", partition.praise)}
                          className={`${
                            praiseAllDone
                              ? dark
                                ? "bg-emerald-500/22 text-emerald-100 hover:bg-emerald-500/32"
                                : "bg-emerald-600/18 text-emerald-900 hover:bg-emerald-600/26"
                              : "btn-primary"
                          } px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed`}
                        >
                          <ThumbsUp className="w-3 h-3" />
                          <span>
                            {praiseAllDone
                              ? `Khen lại (${praiseTotal})`
                              : praiseDoneCount > 0
                                ? `Khen còn lại (${praiseTotal - praiseDoneCount})`
                                : `Khen hàng loạt (${praiseTotal})`}
                          </span>
                        </button>
                      )}

                      <span
                        className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold tabular-nums ${
                          praiseAllDone
                            ? dark
                              ? "bg-emerald-500/26 text-emerald-200"
                              : "bg-emerald-600/18 text-emerald-900"
                            : dark
                              ? "bg-black/25 text-emerald-200"
                              : "bg-white/75 text-emerald-900"
                        }`}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>
                          {praiseAllDone ? `Đã xong ${praiseDoneCount}/${praiseTotal}` : `${praiseDoneCount}/${praiseTotal}`}
                        </span>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={praiseTotal === 0}
                        onClick={() =>
                          void copyTalkChecklist(
                            `Cần khen tập luyện (≥ ${praiseThreshold.toFixed(1)})`,
                            partition.praise
                          )
                        }
                        className="btn-tonal px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Sao chép</span>
                      </button>
                      <button
                        type="button"
                        disabled={praiseDoneCount === 0 || bulkTalkState !== null}
                        onClick={() =>
                          resetTalkKeys(
                            partition.praiseRefKeys,
                            "Đã bỏ tick danh sách cần khen thưởng"
                          )
                        }
                        className="btn-ghost px-2 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Đặt lại</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Warn Card — 1-Click Native Bulk Warn */}
            {(() => {
              const warnTotal = partition.warn.length;
              const warnAllDone = warnTotal > 0 && warnDoneCount === warnTotal;
              const warnProgressPct =
                warnTotal > 0 ? Math.round((warnDoneCount / warnTotal) * 100) : 0;
              return (
                <div
                  className={`rounded-2xl p-3.5 flex flex-col gap-2.5 h-full ${
                    dark ? "bg-rose-500/12" : "bg-rose-500/10"
                  }`}
                >
                  {/* Zone 1: Aligned Compact Header */}
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                          dark
                            ? "bg-rose-500/22 text-rose-300"
                            : "bg-rose-500/20 text-rose-700"
                        }`}
                      >
                        <ThumbsDown className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <h2
                            className={`text-[13px] font-bold leading-tight ${
                              dark ? "text-rose-100" : "text-rose-950"
                            }`}
                          >
                            Nhắc nhở Tập luyện (≤ {warnThreshold.toFixed(1)})
                          </h2>
                          <span
                            className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${
                              dark
                                ? "bg-rose-500/20 text-rose-200"
                                : "bg-white/75 text-rose-800"
                            }`}
                          >
                            <Zap className="w-2.5 h-2.5" />
                            Tự động FM27
                          </span>
                        </div>
                        <p
                          className={`text-[11px] mt-0.5 leading-snug ${
                            dark ? "text-rose-200/75" : "text-rose-900/75"
                          }`}
                        >
                          {bulkTalkState?.kind === "warn"
                            ? `Đang nhắc ${bulkTalkState.currentIndex}/${bulkTalkState.total}: ${bulkTalkState.currentName}...`
                            : "Nhắc trực tiếp FM27 · gọn, không tạo mục tiêu"}
                        </p>
                      </div>
                    </div>
                    <div className="w-36 shrink-0">
                      <AppSelect
                        value={String(warnThreshold)}
                        onChange={(v) => setWarnThreshold(Number(v) || DEFAULT_WARN_THRESHOLD)}
                        options={WARN_THRESHOLD_OPTIONS}
                        size="sm"
                        aria-label="Ngưỡng nhắc nhở"
                      />
                    </div>
                  </div>

                  {/* Symmetrical Progress Track */}
                  <div
                    className={`h-1 w-full rounded-full overflow-hidden ${
                      dark ? "bg-black/25" : "bg-rose-950/10"
                    }`}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        warnAllDone ? "bg-emerald-400" : "bg-rose-400"
                      }`}
                      style={{ width: `${warnProgressPct}%` }}
                    />
                  </div>

                  {/* Zone 2: Uniform Inset Player Tray (Top-Left Anchored) */}
                  <div
                    className={`rounded-xl p-2.5 flex-1 min-h-[112px] lg:h-[126px] lg:flex-none overflow-y-auto flex flex-col justify-between gap-2 ${
                      dark ? "bg-black/22" : "bg-white/55"
                    }`}
                  >
                    {warnTotal > 0 ? (
                      <>
                        <div className="flex flex-wrap items-start content-start gap-1.5">
                          {partition.warn.map((p) => {
                            const checked = Boolean(checkedTalkKeys[p.refKey]);
                            const fb = talkFeedbackByKey[p.refKey];
                            const isCurrentRunning =
                              bulkTalkState?.kind === "warn" &&
                              bulkTalkState.currentName === p.name;
                            return (
                              <div
                                key={p.refKey}
                                onContextMenu={(e) => personMenu.open(e, { refKey: p.refKey, name: p.name, uid: p.uid, isMine: true })}
                                title={
                                  fb?.text
                                    ? `${p.name}: ${fb.text}`
                                    : checked
                                      ? "Đã nhắc nhở xong (bấm ô vuông để bỏ tick nếu muốn chạy lại)"
                                      : "Chưa nhắc — nằm trong danh sách chạy hàng loạt"
                                }
                                className={`inline-flex items-center gap-1.5 pl-1.5 pr-2 py-1 rounded-lg text-[11px] font-semibold leading-none transition-all ${
                                  isCurrentRunning
                                    ? dark
                                      ? "bg-rose-400/35 text-rose-50"
                                      : "bg-rose-500/30 text-rose-950"
                                    : checked
                                      ? dark
                                        ? "bg-rose-500/12 text-rose-200/70"
                                        : "bg-rose-500/10 text-rose-900/65"
                                      : dark
                                        ? "bg-rose-500/22 text-rose-50"
                                        : "bg-white/90 text-rose-950"
                                }`}
                              >
                                <button
                                  type="button"
                                  disabled={bulkTalkState !== null}
                                  onClick={() => toggleTalkChecked(p.refKey)}
                                  aria-label={
                                    checked
                                      ? `Bỏ đánh dấu ${p.name}`
                                      : `Đánh dấu đã nhắc ${p.name}`
                                  }
                                  className={`w-3.5 h-3.5 rounded flex items-center justify-center shrink-0 transition cursor-pointer disabled:opacity-50 ${
                                    checked
                                      ? "bg-rose-500 text-slate-950"
                                      : dark
                                        ? "bg-black/35 hover:bg-black/50"
                                        : "bg-rose-900/15 hover:bg-rose-900/25"
                                  }`}
                                >
                                  {isCurrentRunning ? (
                                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                                  ) : (
                                    checked && <Check className="w-2.5 h-2.5 stroke-[3]" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onOpenEntity?.(p.refKey, p.name, p.uid)}
                                  className={`cursor-pointer hover:underline ${
                                    checked ? "line-through opacity-85" : ""
                                  }`}
                                  title="Mở hồ sơ cầu thủ"
                                >
                                  {p.name}
                                </button>
                                <span className="font-mono-code tabular-nums text-[10.5px] opacity-75">
                                  {p.trainingRating.toFixed(2)}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                        {warnTotal <= 3 && (
                          <p
                            className={`text-[10.5px] leading-snug ${
                              dark ? "text-rose-200/55" : "text-rose-900/60"
                            }`}
                          >
                            {warnAllDone
                              ? `Đã nhắc nhở xong ${warnTotal}/${warnTotal} cầu thủ — phần còn lại tập luyện ổn định.`
                              : `Chỉ ${warnTotal} cầu thủ dưới ngưỡng — phần còn lại tập luyện rất ổn định.`}
                          </p>
                        )}
                      </>
                    ) : (
                      <div className="flex-1 flex items-center justify-center gap-1.5 text-[11.5px] ink-secondary">
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Cả đội đang tập luyện rất tốt!</span>
                      </div>
                    )}
                  </div>

                  {/* Zone 3: Pinned Aligned Footer */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 shrink-0">
                    <div className="flex items-center gap-1.5">
                      {bulkTalkState?.kind === "warn" ? (
                        <button
                          type="button"
                          onClick={() => {
                            bulkTalkAbortRef.current = true;
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                            dark
                              ? "bg-amber-500/28 text-amber-200 hover:bg-amber-500/38"
                              : "bg-amber-500/20 text-amber-900 hover:bg-amber-500/30"
                          }`}
                        >
                          <Square className="w-3 h-3 fill-current" />
                          <span>
                            Dừng ({bulkTalkState.currentIndex}/{bulkTalkState.total})
                          </span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={
                            readOnlyMode ||
                            !connected ||
                            warnTotal === 0 ||
                            bulkTalkState !== null ||
                            busyActionKey !== null
                          }
                          onClick={() => void runBulkTrainingTalk("warn", partition.warn)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed ${
                            warnAllDone
                              ? dark
                                ? "bg-rose-500/20 text-rose-200 hover:bg-rose-500/30"
                                : "bg-rose-600/15 text-rose-900 hover:bg-rose-600/24"
                              : dark
                                ? "bg-rose-500/32 text-rose-50 hover:bg-rose-500/44"
                                : "bg-rose-600/22 text-rose-950 hover:bg-rose-600/32"
                          }`}
                        >
                          <ThumbsDown className="w-3 h-3" />
                          <span>
                            {warnAllDone
                              ? `Nhắc lại (${warnTotal})`
                              : warnDoneCount > 0
                                ? `Nhắc còn lại (${warnTotal - warnDoneCount})`
                                : `Nhắc hàng loạt (${warnTotal})`}
                          </span>
                        </button>
                      )}

                      <span
                        className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11px] font-bold tabular-nums ${
                          warnAllDone
                            ? dark
                              ? "bg-emerald-500/24 text-emerald-200"
                              : "bg-emerald-600/18 text-emerald-900"
                            : dark
                              ? "bg-black/25 text-rose-200"
                              : "bg-white/75 text-rose-900"
                        }`}
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>
                          {warnAllDone ? `Đã xong ${warnDoneCount}/${warnTotal}` : `${warnDoneCount}/${warnTotal}`}
                        </span>
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={warnTotal === 0}
                        onClick={() =>
                          void copyTalkChecklist(
                            `Cần nhắc nhở tập luyện (≤ ${warnThreshold.toFixed(1)})`,
                            partition.warn
                          )
                        }
                        className="btn-tonal px-2.5 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Sao chép</span>
                      </button>
                      <button
                        type="button"
                        disabled={warnDoneCount === 0 || bulkTalkState !== null}
                        onClick={() =>
                          resetTalkKeys(
                            partition.warnRefKeys,
                            "Đã bỏ tick danh sách cần nhắc nhở"
                          )
                        }
                        className="btn-ghost px-2 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Đặt lại</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Balanced 1-Row Search, Tier Filter Chips, Weak Foot Toggle & Sort Bar */}
          <div className="surface-card rounded-2xl px-3 py-2.5 flex flex-wrap xl:flex-nowrap items-center justify-between gap-2">
            <div className="flex flex-wrap xl:flex-nowrap items-center gap-1.5 min-w-0">
              <div className="surface-well rounded-xl px-2.5 py-1.5 inline-flex items-center gap-1.5 w-44 xl:w-52 shrink-0">
                <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm tên, vị trí, tính cách..."
                  className="bg-transparent outline-none text-[11px] ink-primary w-full placeholder:ink-muted"
                />
              </div>

              {(
                [
                  { id: "all" as const, label: `Tất cả (${players.length})` },
                  { id: "praise" as const, label: `Đáng khen (${partition.praise.length})` },
                  { id: "good" as const, label: `Tốt (${partition.good.length})` },
                  { id: "normal" as const, label: `Bình thường (${partition.normal.length})` },
                  { id: "warn" as const, label: `Cần nhắc (${partition.warn.length})` },
                ] as const
              ).map((chip) => {
                const active = tierFilter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setTierFilter(chip.id)}
                    className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                      active ? "bg-accent text-[var(--accent-fg)]" : "surface-elevated ink-secondary hover:ink-primary"
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setWeakFootOnly((prev) => !prev)}
                title="Chỉ hiển thị cầu thủ nên tập chân không thuận"
                className={`px-2.5 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  weakFootOnly
                    ? dark
                      ? "bg-amber-500/24 text-amber-200"
                      : "bg-amber-500/20 text-amber-800"
                    : "surface-elevated ink-secondary hover:ink-primary"
                }`}
              >
                <Footprints className="w-3 h-3 shrink-0" />
                <span>Chân thuận</span>
              </button>
            </div>

            <div className="w-44 xl:w-48 shrink-0">
              <AppSelect
                value={sortBy}
                onChange={(v) => setSortBy(v as TrainingPlayerSortKey)}
                options={SORT_OPTIONS}
                size="sm"
                aria-label="Sắp xếp cầu thủ"
              />
            </div>
          </div>

          {/* Compact & Click-Sortable Squad Individual Training Table */}
          <div className="surface-card rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="surface-well text-[10.5px] font-bold uppercase tracking-wider ink-muted">
                    <th className="py-2 pl-3.5 pr-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleColumnSort("name_asc", "name_desc")}
                        className={`group/sort inline-flex items-center gap-1 cursor-pointer transition-colors ${
                          sortBy === "name_asc" || sortBy === "name_desc"
                            ? "text-accent"
                            : "hover:ink-primary"
                        }`}
                      >
                        <span>Cầu thủ</span>
                        {renderSortIcon("name_asc", "name_desc")}
                      </button>
                    </th>
                    <th className="py-2 px-2.5 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleColumnSort("rating_desc", "rating_asc")}
                        className={`group/sort inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                          sortBy === "rating_desc" || sortBy === "rating_asc"
                            ? "text-accent"
                            : "hover:ink-primary"
                        }`}
                      >
                        <span>Điểm tập</span>
                        {renderSortIcon("rating_asc", "rating_desc")}
                      </button>
                    </th>
                    <th className="py-2 px-2.5 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleColumnSort("ca_desc", "ca_asc")}
                        className={`group/sort inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                          sortBy === "ca_desc" || sortBy === "ca_asc"
                            ? "text-accent"
                            : "hover:ink-primary"
                        }`}
                      >
                        <span>CA / PA</span>
                        {renderSortIcon("ca_asc", "ca_desc")}
                      </button>
                    </th>
                    <th className="py-2 px-2.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleColumnSort("condition_asc", "condition_desc")}
                        className={`group/sort inline-flex items-center gap-1 cursor-pointer transition-colors ${
                          sortBy === "condition_asc" || sortBy === "condition_desc"
                            ? "text-accent"
                            : "hover:ink-primary"
                        }`}
                      >
                        <span>Thể lực &amp; Tải</span>
                        {renderSortIcon("condition_asc", "condition_desc")}
                      </button>
                    </th>
                    <th className="py-2 px-2.5 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => toggleColumnSort("pro_desc", "pro_asc")}
                        className={`group/sort inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                          sortBy === "pro_desc" || sortBy === "pro_asc"
                            ? "text-accent"
                            : "hover:ink-primary"
                        }`}
                      >
                        <span>Det / Pro</span>
                        {renderSortIcon("pro_asc", "pro_desc")}
                      </button>
                    </th>
                    <th className="py-2 px-2.5 whitespace-nowrap">Tính cách &amp; Chân thuận</th>
                    <th className="py-2 pl-2.5 pr-3.5 text-right whitespace-nowrap">Thao tác nhanh</th>
                  </tr>
                </thead>
                <tbody className="text-xs">
                  {filteredPlayers.map((p: TrainingProPlayer) => {
                    const condPct = normalizeConditionPct(p.condition);
                    const archetype = getPersonalityArchetypeLabel(p);
                    const wf = getWeakFootInsight(p.leftFoot, p.rightFoot);
                    const headroom = Math.max(0, p.pa - p.ca);

                    return (
                      <tr
                        key={p.refKey}
                        onContextMenu={(e) => personMenu.open(e, { refKey: p.refKey, name: p.name, uid: p.uid, isMine: true })}
                        className="row-zebra row-interactive transition-colors"
                      >
                        {/* Player identity — crisp 2-line compact */}
                        <td className="py-2 pl-3.5 pr-2.5">
                          <div className="flex items-center gap-2 min-w-[175px]">
                            <GameAvatar uid={p.uid} refKey={p.refKey} name={p.name} kind="person" size="xs" dark={dark} />
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => onOpenEntity?.(p.refKey, p.name, p.uid)}
                                className="text-xs font-semibold ink-primary hover:text-accent transition-colors text-left truncate block max-w-[175px] leading-tight cursor-pointer"
                              >
                                {p.name}
                              </button>
                              <div className="flex items-center gap-1 text-[10.5px] ink-muted leading-tight mt-0.5">
                                <span className="font-medium ink-secondary">{p.position || "—"}</span>
                                <span>·</span>
                                <span className="tabular-nums">{p.age}t</span>
                                {p.injuryPreventingTraining && (
                                  <span
                                    className={`px-1 py-0.2 rounded text-[9.5px] font-bold ${
                                      dark ? "bg-rose-500/22 text-rose-300" : "bg-rose-500/16 text-rose-700"
                                    }`}
                                  >
                                    Chấn thương
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Training rating — compact single-line pill + inline status */}
                        <td className="py-2 px-2.5 text-center whitespace-nowrap">
                          <div className="inline-flex items-center justify-center gap-1.5">
                            <span
                              className={`px-2 py-0.5 rounded-lg font-bold font-mono-code tabular-nums text-[11px] ${getRatingPillClass(
                                p.trainingRating,
                                dark,
                                praiseThreshold,
                                warnThreshold
                              )}`}
                            >
                              {p.trainingRating > 0 ? p.trainingRating.toFixed(2) : "—"}
                            </span>
                            {p.happinessTraining && (
                              <span
                                className="text-[10.5px] ink-muted truncate max-w-[80px]"
                                title={p.happinessTraining}
                              >
                                {p.happinessTraining}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* CA / PA — compact single-line */}
                        <td className="py-2 px-2.5 text-center font-mono-code tabular-nums whitespace-nowrap">
                          {p.ca > 0 || p.pa > 0 ? (
                            <div className="inline-flex items-center justify-center gap-1">
                              <span className="text-xs font-bold ink-primary">
                                {p.ca} / <span className="text-accent">{p.pa}</span>
                              </span>
                              {headroom >= 15 && p.age <= 22 && (
                                <span
                                  title={`Còn +${headroom} điểm tiềm năng`}
                                  className={`text-[10px] font-semibold ${
                                    dark ? "text-emerald-300" : "text-emerald-700"
                                  }`}
                                >
                                  +{headroom}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="ink-muted">—</span>
                          )}
                        </td>

                        {/* Condition & Match Load — slim bar */}
                        <td className="py-2 px-2.5 min-w-[115px] max-w-[150px]">
                          <div className="space-y-1">
                            <div className="flex items-center justify-between gap-1.5 text-[10.5px] tabular-nums leading-none">
                              <span className="font-semibold ink-primary">
                                {condPct > 0 ? `${condPct}%` : "—"}
                              </span>
                              {p.fatigue >= 300 ? (
                                <span
                                  className={`text-[10px] font-semibold truncate ${
                                    p.fatigue >= 500
                                      ? dark
                                        ? "text-rose-300"
                                        : "text-rose-600"
                                      : dark
                                        ? "text-amber-300"
                                        : "text-amber-700"
                                  }`}
                                >
                                  {p.fatigue >= 500 ? "Quá tải" : "Mệt"}
                                </span>
                              ) : p.matchLoad ? (
                                <span className="text-[10px] ink-muted truncate" title={p.matchLoad}>
                                  {p.matchLoad}
                                </span>
                              ) : null}
                            </div>
                            <div className="h-1 rounded-full surface-well overflow-hidden">
                              <div
                                className={`h-full rounded-full transition-all ${
                                  condPct >= 85
                                    ? "bg-emerald-500"
                                    : condPct >= 70
                                      ? "bg-amber-500"
                                      : "bg-rose-500"
                                }`}
                                style={{ width: `${Math.max(4, condPct)}%` }}
                              />
                            </div>
                          </div>
                        </td>

                        {/* Determination / Professionalism — compact */}
                        <td className="py-2 px-2.5 text-center font-mono-code tabular-nums whitespace-nowrap">
                          <div className="inline-flex items-center gap-1 surface-well px-2 py-0.5 rounded-lg text-[11px]">
                            <span className={`font-bold ${getAttrColorClass(p.determination, dark)}`} title="Quyết tâm (Determination)">
                              {p.determination || "—"}
                            </span>
                            <span className="ink-muted">/</span>
                            <span className={`font-bold ${getAttrColorClass(p.professionalism, dark)}`} title="Chuyên nghiệp (Professionalism)">
                              {p.professionalism || "—"}
                            </span>
                          </div>
                        </td>

                        {/* Personality & Weak Foot — compact 1-line */}
                        <td className="py-2 px-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-1.5 flex-nowrap">
                            <span
                              title={archetype.shortNote}
                              className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${getArchetypePillClass(
                                archetype.tone,
                                dark
                              )}`}
                            >
                              {archetype.label}
                            </span>
                            {wf.weakScore > 0 && (
                              <span
                                title={wf.label}
                                className={`px-1.5 py-0.5 rounded-md text-[10px] ${
                                  wf.shouldTrain
                                    ? dark
                                      ? "bg-amber-500/18 text-amber-300 font-semibold"
                                      : "bg-amber-500/15 text-amber-800 font-semibold"
                                    : "surface-well ink-muted"
                                }`}
                              >
                                {wf.shouldTrain
                                  ? wf.weakFoot === "left"
                                    ? `Trái ${wf.weakScore}`
                                    : `Phải ${wf.weakScore}`
                                  : `${p.leftFoot}/${p.rightFoot}`}
                              </span>
                            )}
                          </div>
                        </td>

                        {/* Quick Per-Player Actions — strict single-row compact */}
                        <td className="py-2 pl-2.5 pr-3.5 whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1 flex-nowrap">
                            {(() => {
                              const rowTier =
                                p.trainingRating > 0
                                  ? classifyTrainingRating(
                                      p.trainingRating,
                                      praiseThreshold,
                                      warnThreshold
                                    )
                                  : "normal";
                              const talkDone = Boolean(checkedTalkKeys[p.refKey]);
                              const rowTalkKey = `talk:${p.refKey}`;
                              const rowTalkBusy = busyActionKey === rowTalkKey;
                              const rowFb = talkFeedbackByKey[p.refKey];
                              if (rowTier === "praise") {
                                return (
                                  <button
                                    type="button"
                                    disabled={
                                      readOnlyMode ||
                                      !connected ||
                                      bulkTalkState !== null ||
                                      (busyActionKey !== null && !rowTalkBusy)
                                    }
                                    onClick={() => void runSingleTrainingTalk("praise", p)}
                                    title={
                                      rowFb?.text
                                        ? `${p.name}: ${rowFb.text}`
                                        : talkDone
                                          ? "Đã khen trong FM27 — bấm để kiểm tra/khen lại"
                                          : "Gửi lời khen tập luyện trực tiếp vào FM27"
                                    }
                                    className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                                      talkDone
                                        ? dark
                                          ? "bg-emerald-500/26 text-emerald-200"
                                          : "bg-emerald-500/20 text-emerald-800"
                                        : dark
                                          ? "bg-emerald-500/18 text-emerald-300 hover:bg-emerald-500/28"
                                          : "bg-emerald-500/14 text-emerald-700 hover:bg-emerald-500/22"
                                    }`}
                                  >
                                    {rowTalkBusy ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : talkDone ? (
                                      <CheckCircle2 className="w-3 h-3" />
                                    ) : (
                                      <ThumbsUp className="w-3 h-3" />
                                    )}
                                    <span>{talkDone ? "Đã khen" : "Khen"}</span>
                                  </button>
                                );
                              }
                              if (rowTier === "warn") {
                                return (
                                  <button
                                    type="button"
                                    disabled={
                                      readOnlyMode ||
                                      !connected ||
                                      bulkTalkState !== null ||
                                      (busyActionKey !== null && !rowTalkBusy)
                                    }
                                    onClick={() => void runSingleTrainingTalk("warn", p)}
                                    title={
                                      rowFb?.text
                                        ? `${p.name}: ${rowFb.text}`
                                        : talkDone
                                          ? "Đã nhắc nhở trong FM27 — bấm để kiểm tra lại"
                                          : "Gửi nhắc nhở tập luyện trực tiếp vào FM27"
                                    }
                                    className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed ${
                                      talkDone
                                        ? dark
                                          ? "bg-emerald-500/24 text-emerald-200"
                                          : "bg-emerald-500/18 text-emerald-800"
                                        : dark
                                          ? "bg-rose-500/18 text-rose-300 hover:bg-rose-500/28"
                                          : "bg-rose-500/14 text-rose-700 hover:bg-rose-500/22"
                                    }`}
                                  >
                                    {rowTalkBusy ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : talkDone ? (
                                      <CheckCircle2 className="w-3 h-3" />
                                    ) : (
                                      <ThumbsDown className="w-3 h-3" />
                                    )}
                                    <span>{talkDone ? "Đã nhắc" : "Nhắc"}</span>
                                  </button>
                                );
                              }
                              return (
                                <button
                                  type="button"
                                  onClick={() => toggleTalkChecked(p.refKey)}
                                  title={
                                    talkDone
                                      ? "Đã trao đổi tập luyện trong FM27 (bấm để bỏ tick)"
                                      : "Đánh dấu đã trao đổi tập luyện trong FM27"
                                  }
                                  className={`px-1.5 py-1 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer transition whitespace-nowrap ${
                                    talkDone
                                      ? dark
                                        ? "bg-emerald-500/22 text-emerald-300"
                                        : "bg-emerald-500/16 text-emerald-700"
                                      : "btn-ghost ink-muted hover:ink-primary"
                                  }`}
                                >
                                  <Check className="w-3 h-3" />
                                  {talkDone && <span>Đã nói</span>}
                                </button>
                              );
                            })()}

                            <button
                              type="button"
                              disabled={readOnlyMode || isBusy(`rest_${p.refKey}`)}
                              onClick={() =>
                                void executeAction(
                                  `rest_${p.refKey}`,
                                  "rest_training",
                                  [p.refKey],
                                  `Cho ${p.name} nghỉ tập`
                                )
                              }
                              title="Cho nghỉ tập (PersonRestTrainingSchedule)"
                              className="btn-tonal px-2 py-1 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed"
                            >
                              <BedDouble className="w-3 h-3" />
                              <span>Nghỉ tập</span>
                            </button>

                            <button
                              type="button"
                              disabled={readOnlyMode || isBusy(`trait_${p.refKey}`)}
                              onClick={() =>
                                void executeAction(
                                  `trait_${p.refKey}`,
                                  "train_new_trait",
                                  [p.refKey],
                                  `Tập Trait mới cho ${p.name}`
                                )
                              }
                              title="Tập Player Trait mới (PersonTrainingNewPreferredMove)"
                              className="btn-tonal px-2 py-1 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed"
                            >
                              <Sparkles className="w-3 h-3" />
                              <span>Trait</span>
                            </button>

                            <button
                              type="button"
                              disabled={readOnlyMode || isBusy(`foot_${p.refKey}`)}
                              onClick={() =>
                                void executeAction(
                                  `foot_${p.refKey}`,
                                  "train_footedness",
                                  [p.refKey],
                                  `Tập chân thuận cho ${p.name}`
                                )
                              }
                              title="Tập chân không thuận (PlayerFootednessTraitTraining)"
                              className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed ${
                                wf.shouldTrain
                                  ? dark
                                    ? "bg-amber-500/22 text-amber-200 hover:bg-amber-500/32"
                                    : "bg-amber-500/18 text-amber-800 hover:bg-amber-500/26"
                                  : "btn-ghost ink-secondary"
                              }`}
                            >
                              <Footprints className="w-3 h-3" />
                              <span>Chân yếu</span>
                            </button>

                            <button
                              type="button"
                              disabled={readOnlyMode || isBusy(`pos_${p.refKey}`)}
                              onClick={() =>
                                void executeAction(
                                  `pos_${p.refKey}`,
                                  "train_new_position",
                                  [p.refKey],
                                  `Tập vị trí mới cho ${p.name}`
                                )
                              }
                              title="Tập vị trí mới (PersonTrainingNewPosition)"
                              className="btn-ghost p-1 rounded-lg text-[10.5px] font-semibold inline-flex items-center cursor-pointer disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed"
                            >
                              <Compass className="w-3 h-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}

                  {filteredPlayers.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-10 text-center ink-secondary text-xs">
                        Không tìm thấy cầu thủ nào phù hợp bộ lọc hiện tại.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ==================== SUBTAB 3: MENTORING STUDIO PRO ==================== */}
      {activeTab === "mentoring" && (
        <div className="space-y-4 animate-enter">
          {/* Mentoring Toolbar & Summary */}
          <div className="surface-card rounded-2xl p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <HeartHandshake className="w-4 h-4 text-accent" />
                <h2 className="text-[13px] font-bold ink-primary">Mentoring Studio Pro · Phân tích Tính cách ẩn RAM</h2>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span
                  className={`px-2 py-0.5 rounded-full font-semibold ${
                    dark ? "bg-emerald-500/18 text-emerald-300" : "bg-emerald-500/14 text-emerald-700"
                  }`}
                >
                  {mentoringHealth.optimalCount} nhóm tối ưu
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full font-semibold ${
                    dark ? "bg-amber-500/18 text-amber-300" : "bg-amber-500/14 text-amber-700"
                  }`}
                >
                  {mentoringHealth.warningCount} cần chỉnh
                </span>
                {mentoringHealth.dangerCount > 0 && (
                  <span
                    className={`px-2 py-0.5 rounded-full font-semibold ${
                      dark ? "bg-rose-500/22 text-rose-300" : "bg-rose-500/16 text-rose-700"
                    }`}
                  >
                    {mentoringHealth.dangerCount} cảnh báo độc hại
                  </span>
                )}
                <span className="ink-muted">· {mentoringHealth.unassignedCount} cầu thủ chưa vào nhóm</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={readOnlyMode || isBusy("add_mentoring_group")}
                onClick={() =>
                  void executeAction("add_mentoring_group", "add_mentoring_group", undefined, "Tạo nhóm Mentoring mới", true)
                }
                className="btn-primary px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed"
              >
                {isBusy("add_mentoring_group") ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Plus className="w-3.5 h-3.5" />
                )}
                <span>Tạo nhóm mới</span>
              </button>

              <button
                type="button"
                disabled={readOnlyMode || isBusy("set_recommended_mentoring")}
                onClick={() =>
                  void executeAction(
                    "set_recommended_mentoring",
                    "set_recommended_mentoring",
                    undefined,
                    "Xếp nhóm Mentoring đề xuất FM27",
                    true
                  )
                }
                className="btn-tonal px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed"
              >
                {isBusy("set_recommended_mentoring") ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5" />
                )}
                <span>Đề xuất chuẩn FM27</span>
              </button>
            </div>
          </div>

          {/* Toxic Senior Warning Banner */}
          {(mentoringHealth.toxicAlertsInGroups.length > 0 || mentoringHealth.toxicSquadVeterans.length > 0) && (
            <div
              className={`rounded-2xl p-3.5 space-y-2.5 ${
                dark ? "bg-rose-500/16" : "bg-rose-500/12"
              }`}
            >
              <div className="flex items-center gap-2">
                <ShieldAlert className={`w-4 h-4 shrink-0 ${dark ? "text-rose-300" : "text-rose-700"}`} />
                <div>
                  <h3 className={`text-[13px] font-bold ${dark ? "text-rose-200" : "text-rose-900"}`}>
                    Cảnh báo Đàn anh tính cách xấu (Nguy cơ hỏng Wonderkid!)
                  </h3>
                  <p className={`text-[11px] ${dark ? "text-rose-300/85" : "text-rose-800/80"}`}>
                    Những cầu thủ giàu kinh nghiệm có Chuyên nghiệp &lt; 8, Tham vọng &lt; 7 hoặc Khí chất &lt; 7 sẽ kéo tụt tiềm năng của đàn em nếu xếp chung nhóm Mentoring.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2">
                {[...mentoringHealth.toxicAlertsInGroups, ...mentoringHealth.toxicSquadVeterans]
                  .filter((item, idx, arr) => arr.findIndex((x) => x.uid === item.uid && x.name === item.name) === idx)
                  .slice(0, 6)
                  .map((alert) => (
                    <div
                      key={`${alert.refKey}_${alert.name}`}
                      onContextMenu={(e) => personMenu.open(e, { refKey: alert.refKey, name: alert.name, uid: alert.uid, isMine: true })}
                      className={`rounded-xl p-2.5 flex items-center justify-between gap-2.5 ${
                        dark ? "bg-black/25" : "bg-white/75"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenEntity?.(alert.refKey, alert.name, alert.uid)}
                            className="text-xs font-bold ink-primary hover:text-accent truncate cursor-pointer"
                          >
                            {alert.name}
                          </button>
                          <span className="text-[10.5px] ink-muted">
                            {alert.position} · {alert.age}t
                          </span>
                          {alert.groupName && (
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                dark ? "bg-rose-500/30 text-rose-200" : "bg-rose-500/20 text-rose-800"
                              }`}
                            >
                              Đang ở {alert.groupName}
                            </span>
                          )}
                        </div>
                        <p className={`text-[10.5px] mt-0.5 ${dark ? "text-rose-300" : "text-rose-700"}`}>
                          {alert.reasons.join(" · ")}
                        </p>
                      </div>
                      <div className="text-right font-mono-code text-[10.5px] tabular-nums shrink-0">
                        <div className={getAttrColorClass(alert.professionalism, dark)}>Pro {alert.professionalism}</div>
                        <div className={getAttrColorClass(alert.temperament, dark)}>Tem {alert.temperament}</div>
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          )}

          {/* Live FM27 Mentoring Groups */}
          <div className="space-y-2.5">
            <h3 className="text-[13px] font-bold ink-primary flex items-center gap-2">
              <Users className="w-4 h-4 text-accent" />
              <span>Nhóm Mentoring đang hoạt động trong FM27 ({mentoringHealth.groups.length})</span>
            </h3>

            {mentoringHealth.groups.length > 0 ? (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                {mentoringHealth.groups.map((report: MentoringGroupHealthReport) => {
                  const grp = report.group;
                  const statusTone =
                    report.status === "optimal"
                      ? dark
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-emerald-500/15 text-emerald-700"
                      : report.status === "danger"
                        ? dark
                          ? "bg-rose-500/22 text-rose-300"
                          : "bg-rose-500/16 text-rose-700"
                        : dark
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-amber-500/15 text-amber-700";

                  const statusLabel =
                    report.status === "optimal"
                      ? "Tối ưu"
                      : report.status === "danger"
                        ? "Nguy hiểm"
                        : "Cần chỉnh";

                  return (
                    <div key={grp.refKey} className="surface-card rounded-2xl p-3.5 flex flex-col gap-3">
                      {/* Card Header */}
                      <div className="flex flex-wrap items-start justify-between gap-2.5">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h4 className="text-[13px] font-bold ink-primary">{grp.name}</h4>
                            <span className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${statusTone}`}>
                              {statusLabel} · {report.healthScore}/100
                            </span>
                            <span className="surface-well px-2 py-0.5 rounded-full text-[10.5px] font-mono-code tabular-nums ink-secondary">
                              {grp.members.length}/{grp.maxCount || 6}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2.5 mt-1 text-[11px] ink-secondary tabular-nums">
                            <span>
                              TB Chuyên nghiệp:{" "}
                              <strong className={getAttrColorClass(Math.round(report.avgProfessionalism), dark)}>
                                {report.avgProfessionalism || "—"}
                              </strong>
                            </span>
                            <span>
                              TB Quyết tâm:{" "}
                              <strong className={getAttrColorClass(Math.round(report.avgDetermination), dark)}>
                                {report.avgDetermination || "—"}
                              </strong>
                            </span>
                            <span>
                              TB Áp lực: <strong className="ink-primary">{report.avgPressure || "—"}</strong>
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {grp.canAutoSelect && (
                            <button
                              type="button"
                              disabled={readOnlyMode || isBusy(`auto_${grp.refKey}`)}
                              onClick={() =>
                                void executeAction(
                                  `auto_${grp.refKey}`,
                                  "auto_select_mentoring_players",
                                  [grp.refKey],
                                  `Tự chọn cầu thủ cho ${grp.name}`,
                                  true
                                )
                              }
                              className="btn-tonal px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed"
                            >
                              <Sparkles className="w-3 h-3" />
                              <span>Tự chọn</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={readOnlyMode || isBusy(`del_${grp.refKey}`)}
                            onClick={() =>
                              void executeAction(
                                `del_${grp.refKey}`,
                                "delete_mentoring_group",
                                [grp.refKey],
                                `Xóa ${grp.name}`,
                                true
                              )
                            }
                            title="Xóa nhóm Mentoring này trong FM27"
                            className={`px-2 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed ${
                              dark
                                ? "bg-rose-500/18 text-rose-300 hover:bg-rose-500/28"
                                : "bg-rose-500/12 text-rose-700 hover:bg-rose-500/20"
                            }`}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {/* Member List */}
                      <div className="space-y-1.5">
                        {grp.members.map((m) => {
                          const qm = computeMentorQualityScore(m);
                          const arch = getPersonalityArchetypeLabel(m);
                          const isMentor = m.age >= 24;
                          const isMentee = m.age > 0 && m.age <= 21;

                          return (
                            <div
                              key={`${grp.refKey}_${m.refKey}`}
                              onContextMenu={(e) => personMenu.open(e, { refKey: m.refKey, name: m.name, uid: m.uid, isMine: true })}
                              className="surface-elevated rounded-xl px-3 py-2 flex items-center justify-between gap-2.5"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <GameAvatar uid={m.uid} refKey={m.refKey} name={m.name} kind="person" size="xs" dark={dark} />
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => onOpenEntity?.(m.refKey, m.name, m.uid)}
                                      className="text-xs font-bold ink-primary hover:text-accent truncate cursor-pointer"
                                    >
                                      {m.name}
                                    </button>
                                    <span className="text-[10.5px] ink-muted">
                                      {m.position} · {m.age}t
                                    </span>
                                    {qm.isToxic ? (
                                      <span
                                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                                          dark ? "bg-rose-500/26 text-rose-200" : "bg-rose-500/18 text-rose-700"
                                        }`}
                                      >
                                        Tính cách xấu
                                      </span>
                                    ) : isMentor ? (
                                      <span
                                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold inline-flex items-center gap-1 ${
                                          dark ? "bg-emerald-500/22 text-emerald-300" : "bg-emerald-500/15 text-emerald-700"
                                        }`}
                                      >
                                        <Crown className="w-2.5 h-2.5" />
                                        Đàn anh
                                      </span>
                                    ) : isMentee ? (
                                      <span
                                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold inline-flex items-center gap-1 ${
                                          dark ? "bg-sky-500/22 text-sky-300" : "bg-sky-500/15 text-sky-700"
                                        }`}
                                      >
                                        <GraduationCap className="w-2.5 h-2.5" />
                                        Đàn em
                                      </span>
                                    ) : (
                                      <span className="surface-well px-1.5 py-0.5 rounded-md text-[10px] font-semibold ink-secondary">
                                        Đồng trang lứa
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10.5px] ink-muted">
                                    <span className={getArchetypePillClass(arch.tone, dark) + " px-1.5 py-0.2 rounded-md text-[10px]"}>
                                      {arch.label}
                                    </span>
                                    {(() => {
                                      const effLabel = formatMentoringEffect(m.mentoringEffect);
                                      return effLabel ? <span>Ảnh hưởng: {effLabel}</span> : null;
                                    })()}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-2 font-mono-code tabular-nums text-[10.5px] shrink-0">
                                <div className="text-center">
                                  <div className="text-[9px] ink-muted">PRO</div>
                                  <div className={`font-bold ${getAttrColorClass(m.professionalism, dark)}`}>
                                    {m.professionalism || "—"}
                                  </div>
                                </div>
                                <div className="text-center">
                                  <div className="text-[9px] ink-muted">DET</div>
                                  <div className={`font-bold ${getAttrColorClass(m.determination, dark)}`}>
                                    {m.determination || "—"}
                                  </div>
                                </div>
                                <div className="text-center">
                                  <div className="text-[9px] ink-muted">AMB</div>
                                  <div className={`font-bold ${getAttrColorClass(m.ambition, dark)}`}>
                                    {m.ambition || "—"}
                                  </div>
                                </div>
                                <div className="text-center">
                                  <div className="text-[9px] ink-muted">PRE</div>
                                  <div className={`font-bold ${getAttrColorClass(m.pressure, dark)}`}>
                                    {m.pressure || "—"}
                                  </div>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Advice & Warnings */}
                      {report.advice.length > 0 && (
                        <div className="surface-well rounded-xl p-2.5 space-y-1">
                          {report.advice.map((tip, i) => (
                            <div key={i} className="text-[11px] ink-secondary flex items-start gap-1.5">
                              {isMentoringWarningTip(tip) ? (
                                <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                              ) : (
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                              )}
                              <span>{tip}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="surface-card rounded-2xl p-6 text-center space-y-2">
                <p className="text-[13px] font-semibold ink-primary">CLB hiện chưa có nhóm Mentoring nào đang hoạt động</p>
                <p className="text-xs ink-secondary max-w-lg mx-auto">
                  Sử dụng gợi ý ghép cặp tối ưu bên dưới dựa trên dữ liệu RAM trực tiếp hoặc bấm &ldquo;Tạo nhóm mới&rdquo; để khởi tạo trong FM27.
                </p>
              </div>
            )}
          </div>

          {/* Ideal Mentor + Wonderkid Recommendations */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] font-bold ink-primary flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-accent" />
                <span>Gợi ý ghép nhóm Mentoring tối ưu (Đàn anh mẫu mực ≥24t + Wonderkid ≤21t)</span>
              </h3>
              <span className="text-[11px] ink-muted">Từ các cầu thủ đội một chưa thuộc nhóm nào</span>
            </div>

            {mentoringHealth.recommendations.length > 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {mentoringHealth.recommendations.map((rec: MentoringPairingRecommendation) => (
                  <div key={rec.id} className="surface-card rounded-2xl p-3.5 flex flex-col justify-between gap-3">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="bg-accent-soft text-accent px-2.5 py-0.5 rounded-lg text-xs font-bold">
                            {rec.unitLabel}
                          </span>
                          <span className="text-xs font-bold tabular-nums ink-primary">
                            Tương thích {rec.compatibilityScore}%
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5 text-[10.5px] font-mono-code tabular-nums">
                          {rec.expectedProGain > 0 && (
                            <span
                              className={`px-2 py-0.5 rounded-lg font-bold ${
                                dark ? "bg-emerald-500/18 text-emerald-300" : "bg-emerald-500/14 text-emerald-700"
                              }`}
                            >
                              +{rec.expectedProGain} Pro
                            </span>
                          )}
                          {rec.expectedDetGain > 0 && (
                            <span
                              className={`px-2 py-0.5 rounded-lg font-bold ${
                                dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/14 text-sky-700"
                              }`}
                            >
                              +{rec.expectedDetGain} Det
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Mentors */}
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold uppercase tracking-wider ink-muted">
                          Đàn anh dẫn dắt (Mentor)
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {rec.mentors.map((m) => (
                            <button
                              key={m.refKey}
                              type="button"
                              onContextMenu={(e) => personMenu.open(e, { refKey: m.refKey, name: m.name, uid: m.uid, isMine: true })}
                              onClick={() => onOpenEntity?.(m.refKey, m.name, m.uid)}
                              className={`px-2.5 py-1.5 rounded-xl inline-flex items-center gap-2 text-left cursor-pointer transition-all hover:brightness-105 ${
                                dark ? "bg-emerald-500/16 text-emerald-200" : "bg-emerald-500/12 text-emerald-900"
                              }`}
                            >
                              <GameAvatar uid={m.uid} refKey={m.refKey} name={m.name} kind="person" size="xs" dark={dark} />
                              <div>
                                <div className="text-xs font-bold leading-tight">{m.name}</div>
                                <div className="text-[10px] opacity-80 font-mono-code tabular-nums">
                                  {m.position} · {m.age}t · Pro {m.professionalism} / Det {m.determination}
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Mentees */}
                      <div className="space-y-1">
                        <div className="text-[10px] font-bold uppercase tracking-wider ink-muted">
                          Tài năng trẻ được kèm (Wonderkid / Mentee)
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {rec.mentees.map((y) => (
                            <button
                              key={y.refKey}
                              type="button"
                              onContextMenu={(e) => personMenu.open(e, { refKey: y.refKey, name: y.name, uid: y.uid, isMine: true })}
                              onClick={() => onOpenEntity?.(y.refKey, y.name, y.uid)}
                              className={`px-2.5 py-1.5 rounded-xl inline-flex items-center gap-2 text-left cursor-pointer transition-all hover:brightness-105 ${
                                dark ? "bg-sky-500/16 text-sky-200" : "bg-sky-500/12 text-sky-900"
                              }`}
                            >
                              <GameAvatar uid={y.uid} refKey={y.refKey} name={y.name} kind="person" size="xs" dark={dark} />
                              <div>
                                <div className="text-xs font-bold leading-tight">{y.name}</div>
                                <div className="text-[10px] opacity-80 font-mono-code tabular-nums">
                                  {y.position} · {y.age}t · PA {y.pa || "—"} · Pro {y.professionalism} / Det {y.determination}
                                </div>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Rationale */}
                      <div className="surface-well rounded-xl p-2.5 space-y-1">
                        {rec.rationale.map((line, idx) => (
                          <p key={idx} className="text-[11px] ink-secondary flex items-start gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5" />
                            <span>{line}</span>
                          </p>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-end">
                      <button
                        type="button"
                        disabled={readOnlyMode || isBusy(`create_${rec.id}`)}
                        onClick={() =>
                          void executeAction(
                            `create_${rec.id}`,
                            "add_mentoring_group",
                            undefined,
                            `Tạo nhóm ${rec.unitLabel}`,
                            true
                          )
                        }
                        className="btn-tonal px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 disabled:saturate-50 disabled:cursor-not-allowed"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Tạo nhóm mới trong FM27</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="surface-card rounded-2xl p-5 text-center text-xs ink-secondary">
                Chưa đủ cặp Đàn anh mẫu mực (≥24 tuổi, Chuyên nghiệp ≥12) và Tài năng trẻ (≤21 tuổi) chưa vào nhóm để tạo gợi ý ghép mới.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default TrainingProView;
