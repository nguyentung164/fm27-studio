import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  EyeOff,
  FastForward,
  Flame,
  HeartHandshake,
  HeartPulse,
  Loader2,
  Lock,
  Megaphone,
  MessageSquareText,
  Pause,
  Play,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Target,
  ThumbsUp,
  Undo2,
  UserCheck,
  Users,
  Wind,
  Zap,
} from "lucide-react";
import {
  QUICK_TEAM_INSTRUCTION_PRESETS,
  computeAveragePlayerRating,
  computeSmartSubSuggestions,
  createStandbyDugoutResponse,
  mergeLiveShoutsWithPresets,
  recommendTouchlineShout,
  type MatchDugoutResponse,
  type SmartSubSuggestion,
  type TouchlineActionOp,
  type TouchlineOnPitchPlayer,
  type TouchlineShoutKey,
  type TouchlineShoutOption,
  type TouchlineShoutTone,
} from "../utils/touchlineConsole";
import { GameAvatar } from "./GameAvatar";
import { AppSelect, type AppSelectOption } from "./ui/AppSelect";

export interface TouchlineConsolePanelProps {
  dark: boolean;
  connected: boolean;
  demoMode?: boolean;
  readOnlyMode?: boolean;
  compact?: boolean;
  inMatch?: boolean;
  minute?: number;
  scoreDiff?: number;
  xgDiff?: number;
  onPitchPlayers?: Array<{
    name: string;
    position: string;
    condition: number;
    rating: number;
    yellowCard?: boolean;
    injured?: boolean;
    uid?: number;
    refKey?: string;
  }>;
  onLoadDugout: () => Promise<MatchDugoutResponse>;
  onRunTouchlineAction: (
    op: TouchlineActionOp,
    value?: string | number,
    label?: string,
    refKey?: string
  ) => Promise<{ ok: boolean; error?: string }>;
  onToast?: (
    title: string,
    detail?: string,
    tone?: "success" | "error" | "info" | "warning"
  ) => void;
}

const DUGOUT_POLL_MS = 5000;

function renderShoutIcon(key: TouchlineShoutKey, className: string) {
  switch (key) {
    case "encourage":
      return <HeartHandshake className={className} />;
    case "demand_more":
      return <Zap className={className} />;
    case "praise":
      return <ThumbsUp className={className} />;
    case "focus":
      return <Target className={className} />;
    case "fire_up":
      return <Flame className={className} />;
    case "calm_down":
      return <Wind className={className} />;
    case "berate":
      return <AlertTriangle className={className} />;
    case "no_pressure":
      return <Shield className={className} />;
    default:
      return <Megaphone className={className} />;
  }
}

function getShoutToneClasses(
  tone: TouchlineShoutTone,
  dark: boolean,
  highlighted: boolean
): { card: string; iconBg: string; badge: string } {
  if (highlighted) {
    return {
      card: "bg-accent-soft",
      iconBg: "bg-accent text-[var(--accent-fg)]",
      badge: "bg-accent text-[var(--accent-fg)]",
    };
  }

  switch (tone) {
    case "positive":
      return {
        card: "surface-elevated",
        iconBg: dark
          ? "bg-emerald-500/18 text-emerald-300"
          : "bg-emerald-500/14 text-emerald-700",
        badge: dark
          ? "bg-emerald-500/20 text-emerald-300"
          : "bg-emerald-500/14 text-emerald-700",
      };
    case "assertive":
      return {
        card: "surface-elevated",
        iconBg: dark
          ? "bg-amber-500/18 text-amber-300"
          : "bg-amber-500/15 text-amber-700",
        badge: dark
          ? "bg-amber-500/20 text-amber-300"
          : "bg-amber-500/15 text-amber-700",
      };
    case "focused":
      return {
        card: "surface-elevated",
        iconBg: dark
          ? "bg-sky-500/18 text-sky-300"
          : "bg-sky-500/14 text-sky-700",
        badge: dark
          ? "bg-sky-500/20 text-sky-300"
          : "bg-sky-500/14 text-sky-700",
      };
    case "intense":
      return {
        card: "surface-elevated",
        iconBg: dark
          ? "bg-orange-500/18 text-orange-300"
          : "bg-orange-500/15 text-orange-700",
        badge: dark
          ? "bg-orange-500/20 text-orange-300"
          : "bg-orange-500/15 text-orange-700",
      };
    case "calm":
      return {
        card: "surface-elevated",
        iconBg: dark
          ? "bg-cyan-500/18 text-cyan-300"
          : "bg-cyan-500/14 text-cyan-700",
        badge: dark
          ? "bg-cyan-500/20 text-cyan-300"
          : "bg-cyan-500/14 text-cyan-700",
      };
    case "harsh":
      return {
        card: "surface-elevated",
        iconBg: dark
          ? "bg-rose-500/20 text-rose-300"
          : "bg-rose-500/15 text-rose-700",
        badge: dark
          ? "bg-rose-500/20 text-rose-300"
          : "bg-rose-500/15 text-rose-700",
      };
    case "relaxed":
    default:
      return {
        card: "surface-elevated",
        iconBg: dark
          ? "bg-violet-500/18 text-violet-300"
          : "bg-violet-500/14 text-violet-700",
        badge: dark
          ? "bg-violet-500/20 text-violet-300"
          : "bg-violet-500/14 text-violet-700",
      };
  }
}

function getUrgencyBadge(
  urgency: SmartSubSuggestion["urgency"],
  dark: boolean
): { cls: string; label: string } {
  if (urgency === "critical") {
    return {
      cls: dark
        ? "bg-rose-500/22 text-rose-300"
        : "bg-rose-500/15 text-rose-700",
      label: "Khẩn cấp",
    };
  }
  if (urgency === "high") {
    return {
      cls: dark
        ? "bg-amber-500/22 text-amber-300"
        : "bg-amber-500/15 text-amber-700",
      label: "Ưu tiên cao",
    };
  }
  return {
    cls: dark ? "bg-sky-500/20 text-sky-300" : "bg-sky-500/14 text-sky-700",
    label: "Theo dõi",
  };
}

function getConditionBarClass(condition: number): string {
  if (condition >= 76) return "bg-emerald-500";
  if (condition >= 68) return "bg-amber-500";
  return "bg-rose-500";
}

function getRatingChipClass(rating: number, dark: boolean): string {
  if (rating <= 0) return "surface-well ink-muted";
  if (rating >= 7.2) {
    return dark
      ? "bg-emerald-500/20 text-emerald-300"
      : "bg-emerald-500/14 text-emerald-700";
  }
  if (rating >= 6.5) {
    return dark ? "bg-sky-500/20 text-sky-300" : "bg-sky-500/14 text-sky-700";
  }
  if (rating >= 6.3) {
    return dark
      ? "bg-amber-500/20 text-amber-300"
      : "bg-amber-500/15 text-amber-700";
  }
  return dark ? "bg-rose-500/22 text-rose-300" : "bg-rose-500/15 text-rose-700";
}

function QuotaPips({
  remaining,
  total,
  accentClass,
}: {
  remaining: number;
  total: number;
  accentClass: string;
}) {
  const safeTotal = Math.max(1, Math.min(total, 10));
  const safeRem = Math.max(0, Math.min(remaining, safeTotal));
  return (
    <span className="inline-flex items-center gap-0.5" aria-hidden="true">
      {Array.from({ length: safeTotal }).map((_, i) => (
        <span
          key={i}
          className={`h-1.5 w-2.5 rounded-full transition-colors ${
            i < safeRem ? accentClass : "bg-current opacity-15"
          }`}
        />
      ))}
    </span>
  );
}

export function TouchlineConsolePanel({
  dark,
  connected,
  demoMode = false,
  readOnlyMode = false,
  compact = false,
  inMatch,
  minute,
  scoreDiff = 0,
  xgDiff = 0,
  onPitchPlayers,
  onLoadDugout,
  onRunTouchlineAction,
  onToast,
}: TouchlineConsolePanelProps) {
  const [dugout, setDugout] = useState<MatchDugoutResponse>(() =>
    createStandbyDugoutResponse()
  );
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [lastShoutKey, setLastShoutKey] = useState<TouchlineShoutKey | null>(
    null
  );
  const [selectedInstructionId, setSelectedInstructionId] = useState<string>(
    String(QUICK_TEAM_INSTRUCTION_PRESETS[0].id)
  );
  const [selectedPlayerTarget, setSelectedPlayerTarget] =
    useState<string>("__team__");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    tone: "ok" | "err";
    text: string;
  } | null>(null);

  const mountedRef = useRef(true);
  const busyRef = useRef(false);
  const feedbackTimerRef = useRef<number | null>(null);

  const onLoadDugoutRef = useRef(onLoadDugout);
  onLoadDugoutRef.current = onLoadDugout;
  const onRunTouchlineActionRef = useRef(onRunTouchlineAction);
  onRunTouchlineActionRef.current = onRunTouchlineAction;
  const onToastRef = useRef(onToast);
  onToastRef.current = onToast;

  const showInlineFeedback = useCallback((tone: "ok" | "err", text: string) => {
    if (!mountedRef.current) return;
    setActionFeedback({ tone, text });
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      feedbackTimerRef.current = null;
      if (mountedRef.current) setActionFeedback(null);
    }, 4500);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
        feedbackTimerRef.current = null;
      }
    };
  }, []);

  const effectiveConnected = connected || demoMode;

  const refreshDugout = useCallback(
    async (silent = false) => {
      if (!effectiveConnected) return;
      if (demoMode) {
        setDugout({
          ...createStandbyDugoutResponse(),
          inMatch: true,
        });
        setLoadError(null);
        return;
      }
      if (!silent) setLoading(true);
      try {
        const res = await onLoadDugoutRef.current();
        if (!mountedRef.current) return;
        if (res && res.ok) {
          setDugout(res);
          setLoadError(null);
        } else if (res && res.error) {
          setLoadError(res.error);
        }
      } catch (err) {
        if (!mountedRef.current) return;
        const msg =
          err instanceof Error ? err.message : "Không thể tải dữ liệu Dugout";
        setLoadError(msg);
        if (!silent) {
          onToastRef.current?.("Lỗi tải Dugout", msg, "error");
        }
      } finally {
        if (mountedRef.current && !silent) {
          setLoading(false);
        }
      }
    },
    [effectiveConnected, demoMode]
  );

  useEffect(() => {
    if (demoMode) {
      setDugout({
        ...createStandbyDugoutResponse(),
        inMatch: true,
      });
      setLoadError(null);
      return;
    }
    if (!connected) {
      setDugout(createStandbyDugoutResponse());
      setLoadError(null);
      return;
    }
    void refreshDugout(true);
  }, [connected, demoMode, refreshDugout]);

  const effectiveInMatch = Boolean(inMatch ?? dugout.inMatch);
  const effectiveMinute =
    typeof minute === "number" && Number.isFinite(minute) && minute > 0
      ? Math.round(minute)
      : dugout.minute ?? 0;

  useEffect(() => {
    if (!connected || demoMode || !effectiveInMatch) return;
    const timer = window.setInterval(() => {
      void refreshDugout(true);
    }, DUGOUT_POLL_MS);
    return () => window.clearInterval(timer);
  }, [connected, demoMode, effectiveInMatch, refreshDugout]);

  const shouts = useMemo<TouchlineShoutOption[]>(
    () => mergeLiveShoutsWithPresets(dugout.shouts),
    [dugout.shouts]
  );

  const avgRating = useMemo(
    () => computeAveragePlayerRating(onPitchPlayers),
    [onPitchPlayers]
  );

  const recommendation = useMemo(
    () =>
      recommendTouchlineShout({
        minute: effectiveMinute,
        scoreDiff,
        avgRating,
        xgDiff,
      }),
    [effectiveMinute, scoreDiff, avgRating, xgDiff]
  );

  const subSuggestions = useMemo(
    () => computeSmartSubSuggestions(onPitchPlayers ?? [], 3),
    [onPitchPlayers]
  );

  const instructionOptions = useMemo<AppSelectOption[]>(
    () =>
      QUICK_TEAM_INSTRUCTION_PRESETS.map((item) => ({
        value: String(item.id),
        label: item.labelVi,
        group: item.groupVi,
        hint: item.hintVi,
      })),
    []
  );

  const playerTargetOptions = useMemo<AppSelectOption[]>(() => {
    const base: AppSelectOption[] = [
      {
        value: "__team__",
        label: "Cả đội (Team Shout)",
        hint: "Áp dụng toàn sân",
      },
    ];
    if (!onPitchPlayers || onPitchPlayers.length === 0) return base;
    for (let i = 0; i < onPitchPlayers.length; i++) {
      const p: TouchlineOnPitchPlayer = onPitchPlayers[i];
      if (!p?.name?.trim()) continue;
      const validRefKey = p.refKey?.trim();
      const validUid =
        typeof p.uid === "number" && Number.isFinite(p.uid) && p.uid > 0
          ? Math.trunc(p.uid)
          : 0;
      const val = validRefKey || (validUid > 0 ? `p_${validUid}` : "");
      if (!val) continue;
      base.push({
        value: val,
        label: p.name,
        hint: p.position ? `${p.position} · ${Math.round(p.condition)}%` : undefined,
      });
    }
    return base;
  }, [onPitchPlayers]);

  useEffect(() => {
    if (
      selectedPlayerTarget !== "__team__" &&
      !playerTargetOptions.some((o) => o.value === selectedPlayerTarget)
    ) {
      setSelectedPlayerTarget("__team__");
    }
  }, [playerTargetOptions, selectedPlayerTarget]);

  const controlsDisabled =
    (!effectiveConnected) || (readOnlyMode && !demoMode) || busyKey !== null;

  const dispatchAction = useCallback(
    async (
      actionKey: string,
      op: TouchlineActionOp,
      value?: string | number,
      label?: string,
      onSuccess?: () => void
    ) => {
      if (!effectiveConnected) {
        const msg = "Kết nối FM27 Bridge trước khi gửi lệnh.";
        showInlineFeedback("err", msg);
        onToastRef.current?.("Chưa kết nối Bridge", msg, "warning");
        return;
      }
      if (readOnlyMode && !demoMode) {
        const msg = "Tắt chế độ Chỉ đọc để điều khiển trận đấu.";
        showInlineFeedback("err", msg);
        onToastRef.current?.("Đang ở chế độ Chỉ đọc", msg, "warning");
        return;
      }
      if (busyRef.current) return;

      busyRef.current = true;
      setBusyKey(actionKey);
      try {
        const res = await onRunTouchlineActionRef.current(op, value, label);
        if (!mountedRef.current) return;
        if (res?.ok) {
          onSuccess?.();
          const okText = demoMode
            ? `[Mô phỏng] ${label || "Đã thực thi lệnh chỉ đạo"}`
            : label || "Đã gửi lệnh chỉ đạo";
          showInlineFeedback("ok", okText);
          onToastRef.current?.(
            okText,
            demoMode
              ? "Chế độ mô phỏng — không gửi lệnh tới FM27."
              : "FM27 đã tiếp nhận chỉ thị từ Ghế Chỉ đạo.",
            "success"
          );
          if (!demoMode) void refreshDugout(true);
        } else {
          const errMsg =
            res?.error || "Trò chơi chưa sẵn sàng tiếp nhận thao tác này.";
          showInlineFeedback("err", errMsg);
          onToastRef.current?.("Không thể thực hiện lệnh", errMsg, "error");
        }
      } catch (err) {
        if (!mountedRef.current) return;
        const msg = err instanceof Error ? err.message : "Lỗi kết nối Bridge";
        showInlineFeedback("err", msg);
        onToastRef.current?.("Lỗi điều khiển Touchline", msg, "error");
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusyKey(null);
      }
    },
    [effectiveConnected, demoMode, readOnlyMode, refreshDugout, showInlineFeedback]
  );

  const handleTriggerShout = useCallback(
    async (shout: TouchlineShoutOption) => {
      if (!effectiveConnected) {
        const msg = "Kết nối FM27 Bridge trước khi gửi lệnh.";
        showInlineFeedback("err", msg);
        onToastRef.current?.("Chưa kết nối Bridge", msg, "warning");
        return;
      }
      if (readOnlyMode && !demoMode) {
        const msg = "Tắt chế độ Chỉ đọc để điều khiển trận đấu.";
        showInlineFeedback("err", msg);
        onToastRef.current?.("Đang ở chế độ Chỉ đọc", msg, "warning");
        return;
      }
      if (busyRef.current) return;

      busyRef.current = true;
      setBusyKey(`shout_${shout.key}`);
      try {
        if (selectedPlayerTarget !== "__team__") {
          const selRes = await onRunTouchlineActionRef.current(
            "select_shout_player",
            selectedPlayerTarget,
            "Chọn mục tiêu chỉ đạo",
            selectedPlayerTarget
          );
          if (!mountedRef.current) return;
          if (!selRes?.ok) {
            const errMsg =
              selRes?.error || "Không tìm thấy mục tiêu cầu thủ trong trận.";
            showInlineFeedback("err", errMsg);
            onToastRef.current?.(
              "Không thể chọn cầu thủ chỉ đạo",
              errMsg,
              "error"
            );
            return;
          }
        }

        const res = await onRunTouchlineActionRef.current(
          "shout",
          shout.index,
          `Touchline Shout: ${shout.labelVi}`
        );
        if (!mountedRef.current) return;
        if (res?.ok) {
          setLastShoutKey(shout.key);
          const okTitle = demoMode
            ? `[Mô phỏng] Hét: ${shout.labelVi}`
            : `Touchline Shout: ${shout.labelVi}`;
          showInlineFeedback("ok", okTitle);
          onToastRef.current?.(
            okTitle,
            demoMode
              ? "Chế độ mô phỏng — không gửi lệnh tới FM27."
              : selectedPlayerTarget === "__team__"
              ? "Đã phát khẩu lệnh chỉ đạo toàn đội."
              : "Đã phát khẩu lệnh chỉ đạo tới cầu thủ đã chọn.",
            "success"
          );
          if (!demoMode) void refreshDugout(true);
        } else {
          const errMsg =
            res?.error || "Trò chơi chưa sẵn sàng tiếp nhận khẩu lệnh.";
          showInlineFeedback("err", errMsg);
          onToastRef.current?.("Không thể phát Touchline Shout", errMsg, "error");
        }
      } catch (err) {
        if (!mountedRef.current) return;
        const msg = err instanceof Error ? err.message : "Lỗi kết nối Bridge";
        showInlineFeedback("err", msg);
        onToastRef.current?.("Lỗi Touchline Shout", msg, "error");
      } finally {
        busyRef.current = false;
        if (mountedRef.current) setBusyKey(null);
      }
    },
    [
      effectiveConnected,
      demoMode,
      readOnlyMode,
      selectedPlayerTarget,
      refreshDugout,
      showInlineFeedback,
    ]
  );

  const confidenceMeta = useMemo(() => {
    if (recommendation.confidence === "high") {
      return {
        label: "Rất nên dùng",
        cls: dark
          ? "bg-emerald-500/20 text-emerald-300"
          : "bg-emerald-500/15 text-emerald-700",
      };
    }
    if (recommendation.confidence === "medium") {
      return {
        label: "Khuyên dùng",
        cls: dark ? "bg-sky-500/20 text-sky-300" : "bg-sky-500/15 text-sky-700",
      };
    }
    return {
      label: "Gợi ý cân bằng",
      cls: "surface-elevated ink-secondary",
    };
  }, [recommendation.confidence, dark]);

  const subsRemaining = dugout.subsRemaining ?? 5;
  const totalSubsAllowed = Math.max(1, dugout.totalSubsAllowed ?? 5);
  const stoppagesRemaining = dugout.stoppagesRemaining ?? 3;
  const totalStoppagesAllowed = Math.max(1, dugout.totalStoppagesAllowed ?? 3);

  return (
    <section
      className={`animate-enter ${
        compact ? "space-y-2.5" : "space-y-3.5"
      }`}
      aria-label="Ghế Chỉ đạo Trực tiếp"
    >
      {/* 1. Header & Live Quotas */}
      <div
        className={`surface-hero rounded-2xl ${
          compact ? "p-3 space-y-2.5" : "p-4 space-y-3"
        }`}
      >
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-accent-soft text-accent shrink-0">
              <Megaphone className="w-4 h-4" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3
                  className={`font-bold tracking-tight ink-primary truncate ${
                    compact ? "text-xs" : "text-sm"
                  }`}
                >
                  Ghế Chỉ đạo Trực tiếp
                </h3>
                {demoMode ? (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      dark
                        ? "bg-amber-500/20 text-amber-300"
                        : "bg-amber-500/16 text-amber-700"
                    }`}
                  >
                    Mô phỏng
                  </span>
                ) : !connected ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold surface-elevated ink-muted">
                    Ngoại tuyến
                  </span>
                ) : effectiveInMatch ? (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      dark
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-emerald-500/15 text-emerald-700"
                    }`}
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    Đang thi đấu
                    {effectiveMinute > 0 ? ` · ${effectiveMinute}'` : ""}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold surface-elevated ink-secondary">
                    <Clock className="w-3 h-3" />
                    Chờ trận đấu
                  </span>
                )}
                {readOnlyMode && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      dark
                        ? "bg-amber-500/18 text-amber-300"
                        : "bg-amber-500/15 text-amber-700"
                    }`}
                  >
                    <Lock className="w-2.5 h-2.5" />
                    Chỉ đọc
                  </span>
                )}
              </div>
              {!compact && (
                <p className="text-[11px] ink-secondary truncate mt-0.5">
                  Hét chỉ đạo 1 chạm, điều phối Dugout, theo dõi quyền thay người & gợi ý chiến thuật trực tiếp
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void refreshDugout(false)}
            disabled={!connected || demoMode || loading}
            className="btn-ghost px-2.5 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            title="Làm mới dữ liệu Dugout & Quyền thay người"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`}
            />
            {!compact && <span>Làm mới</span>}
          </button>
        </div>

        {/* Live Subs & Stoppages Counter Pills */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="surface-well rounded-xl px-2.5 py-1.5 inline-flex items-center gap-2">
            <ArrowLeftRight className="w-3.5 h-3.5 text-accent shrink-0" />
            <span className="text-[11px] ink-secondary">Thay người:</span>
            <span className="text-xs font-bold ink-primary tabular-nums font-mono-code">
              {subsRemaining}/{totalSubsAllowed}
            </span>
            <QuotaPips
              remaining={subsRemaining}
              total={totalSubsAllowed}
              accentClass={subsRemaining > 0 ? "bg-emerald-500" : "bg-rose-500"}
            />
          </div>

          <div className="surface-well rounded-xl px-2.5 py-1.5 inline-flex items-center gap-2">
            <Activity className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            <span className="text-[11px] ink-secondary">Lượt dừng:</span>
            <span className="text-xs font-bold ink-primary tabular-nums font-mono-code">
              {stoppagesRemaining}/{totalStoppagesAllowed}
            </span>
            <QuotaPips
              remaining={stoppagesRemaining}
              total={totalStoppagesAllowed}
              accentClass={stoppagesRemaining > 0 ? "bg-sky-500" : "bg-rose-500"}
            />
          </div>

          {dugout.isInReplay && (
            <button
              type="button"
              onClick={() =>
                void dispatchAction(
                  "skip_replay_pill",
                  "skip_replay",
                  undefined,
                  "Bỏ qua Replay"
                )
              }
              disabled={controlsDisabled}
              className={`px-2.5 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 transition-opacity disabled:opacity-50 ${
                dark
                  ? "bg-amber-500/22 text-amber-300"
                  : "bg-amber-500/16 text-amber-700"
              }`}
            >
              <FastForward className="w-3.5 h-3.5" />
              <span>Đang phát lại · Bỏ qua</span>
            </button>
          )}
        </div>

        {/* Pending Tactical Changes Notice */}
        {dugout.hasPendingTacticalChanges && (
          <div
            className={`rounded-xl px-3 py-2 flex items-center justify-between gap-2 flex-wrap ${
              dark ? "bg-amber-500/14" : "bg-amber-500/10"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <SlidersHorizontal
                className={`w-3.5 h-3.5 shrink-0 ${
                  dark ? "text-amber-300" : "text-amber-700"
                }`}
              />
              <span className="text-[11px] font-semibold ink-primary truncate">
                {dugout.pendingChangesDescription?.trim() ||
                  "Có thay đổi chiến thuật đang chờ xác nhận trên sân"}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void dispatchAction(
                    "confirm_tactic_banner",
                    "confirm_tactical_changes",
                    undefined,
                    "Xác nhận chiến thuật"
                  )
                }
                disabled={controlsDisabled}
                className="btn-primary px-2.5 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
              >
                <Check className="w-3 h-3" />
                <span>Xác nhận</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void dispatchAction(
                    "cancel_tactic_banner",
                    "cancel_tactical_changes",
                    undefined,
                    "Hủy thay đổi chiến thuật"
                  )
                }
                disabled={controlsDisabled}
                className="btn-tonal px-2 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
              >
                <Undo2 className="w-3 h-3" />
                <span>Hủy</span>
              </button>
            </div>
          </div>
        )}

        {actionFeedback && (
          <div
            className={`rounded-xl px-3 py-1.5 text-[11px] font-semibold flex items-center gap-2 ${
              actionFeedback.tone === "ok"
                ? dark
                  ? "bg-emerald-500/16 text-emerald-300"
                  : "bg-emerald-500/14 text-emerald-700"
                : dark
                ? "bg-rose-500/16 text-rose-300"
                : "bg-rose-500/12 text-rose-700"
            }`}
          >
            {actionFeedback.tone === "ok" ? (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="truncate">{actionFeedback.text}</span>
          </div>
        )}

        {loadError && (
          <div
            className={`rounded-xl px-3 py-2 text-[11px] flex items-center gap-2 ${
              dark
                ? "bg-rose-500/14 text-rose-300"
                : "bg-rose-500/10 text-rose-700"
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{loadError}</span>
          </div>
        )}
      </div>

      {/* 2. Smart Shout Recommendation + 8-Button Touchline Shout Deck */}
      <div className={`surface-card rounded-2xl ${compact ? "p-3 space-y-2.5" : "p-4 space-y-3"}`}>
        {/* Smart Advisor Banner */}
        <div className="bg-accent-soft rounded-xl p-2.5 flex items-center justify-between gap-2.5 flex-wrap">
          <div className="flex items-start gap-2 min-w-0 flex-1">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-accent text-[var(--accent-fg)] shrink-0 mt-0.5">
              <Sparkles className="w-3.5 h-3.5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-[11px] font-bold text-accent">
                  Gợi ý Hét chỉ đạo thông minh: {recommendation.shout.labelVi}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold ${confidenceMeta.cls}`}
                >
                  {confidenceMeta.label}
                </span>
              </div>
              <p className="text-[11px] ink-secondary mt-0.5 leading-snug">
                {recommendation.reasonVi}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleTriggerShout(recommendation.shout)}
            disabled={controlsDisabled}
            className="btn-primary px-3 py-1.5 rounded-xl text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-50"
          >
            {busyKey === `shout_${recommendation.shout.key}` ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Megaphone className="w-3.5 h-3.5" />
            )}
            <span>Hét ngay</span>
          </button>
        </div>

        {/* Shout Deck Header + Target Picker */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <Megaphone className="w-3.5 h-3.5 text-accent" />
            <span className="text-xs font-bold ink-primary">
              Bảng Touchline Shout (8 khẩu lệnh)
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {!compact && playerTargetOptions.length > 1 && (
              <div className="w-48">
                <AppSelect
                  size="sm"
                  value={selectedPlayerTarget}
                  onChange={setSelectedPlayerTarget}
                  options={playerTargetOptions}
                  icon={<Users className="w-3.5 h-3.5 ink-muted" />}
                  aria-label="Chọn đối tượng hét chỉ đạo"
                />
              </div>
            )}
            <button
              type="button"
              onClick={() =>
                void dispatchAction(
                  "cancel_shout",
                  "cancel_shout",
                  undefined,
                  "Hủy Touchline Shout",
                  () => setLastShoutKey(null)
                )
              }
              disabled={controlsDisabled}
              className="btn-ghost px-2 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
              title="Hủy khẩu lệnh Touchline Shout đang chờ phát"
            >
              {busyKey === "cancel_shout" ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Ban className="w-3 h-3" />
              )}
              <span>Hủy lệnh hét</span>
            </button>
          </div>
        </div>

        {/* 8-Button Touchline Shout Grid */}
        <div
          className={`grid gap-2 ${
            compact ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"
          }`}
        >
          {shouts.map((shout) => {
            const isRecommended = shout.key === recommendation.shout.key;
            const isLastSent = lastShoutKey === shout.key;
            const isBusy = busyKey === `shout_${shout.key}`;
            const toneCls = getShoutToneClasses(shout.tone, dark, isRecommended);

            return (
              <button
                key={`${shout.index}_${shout.key}`}
                type="button"
                onClick={() => void handleTriggerShout(shout)}
                disabled={controlsDisabled || shout.available === false}
                title={`${shout.title} — ${shout.bestWhen}`}
                className={`${toneCls.card} row-interactive rounded-xl text-left transition-all disabled:opacity-50 ${
                  compact ? "p-2" : "p-2.5"
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <span
                    className={`inline-flex items-center justify-center w-6 h-6 rounded-lg shrink-0 ${toneCls.iconBg}`}
                  >
                    {isBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      renderShoutIcon(shout.key, "w-3.5 h-3.5")
                    )}
                  </span>

                  {isRecommended ? (
                    <span
                      className={`px-1.5 py-0.5 rounded-md text-[9px] font-bold uppercase tracking-wide ${toneCls.badge}`}
                    >
                      Gợi ý
                    </span>
                  ) : isLastSent ? (
                    <span className="px-1.5 py-0.5 rounded-md text-[9px] font-semibold surface-well ink-secondary">
                      Vừa hét
                    </span>
                  ) : null}
                </div>

                <div className="mt-1.5">
                  <div className="text-xs font-bold ink-primary leading-tight truncate">
                    {shout.labelVi}
                  </div>
                  {!compact && (
                    <div className="text-[10px] ink-muted mt-0.5 line-clamp-2 leading-snug">
                      {shout.bestWhen || shout.description}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. Quick Match Controls & Live Team Instructions */}
      <div className={`surface-card rounded-2xl ${compact ? "p-3 space-y-2" : "p-4 space-y-3"}`}>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-accent" />
            <span className="text-xs font-bold ink-primary">
              Điều khiển Trận đấu & Dugout Nhanh
            </span>
          </div>
          {!compact && (
            <span className="text-[10px] ink-muted">
              Gửi trực tiếp tới Match Engine FM27
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() =>
              void dispatchAction(
                "confirm_tactical_changes",
                "confirm_tactical_changes",
                undefined,
                "Xác nhận chiến thuật"
              )
            }
            disabled={controlsDisabled}
            className="btn-primary px-2.5 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {busyKey === "confirm_tactical_changes" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5" />
            )}
            <span>Xác nhận chiến thuật</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void dispatchAction(
                "cancel_tactical_changes",
                "cancel_tactical_changes",
                undefined,
                "Hủy thay đổi chiến thuật"
              )
            }
            disabled={controlsDisabled}
            className="btn-tonal px-2.5 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {busyKey === "cancel_tactical_changes" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Undo2 className="w-3.5 h-3.5" />
            )}
            <span>Hủy thay đổi</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void dispatchAction(
                "dugout_confirm",
                "dugout_confirm",
                undefined,
                "Xác nhận gợi ý Dugout"
              )
            }
            disabled={controlsDisabled}
            className="btn-tonal px-2.5 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {busyKey === "dugout_confirm" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Check className="w-3.5 h-3.5" />
            )}
            <span>Xác nhận Dugout</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void dispatchAction(
                "dugout_ignore",
                "dugout_ignore",
                undefined,
                "Bỏ qua gợi ý Dugout"
              )
            }
            disabled={controlsDisabled}
            className="btn-ghost px-2.5 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {busyKey === "dugout_ignore" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            <span>Bỏ qua Dugout</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void dispatchAction(
                "skip_replay",
                "skip_replay",
                undefined,
                "Bỏ qua Replay"
              )
            }
            disabled={controlsDisabled}
            className="btn-tonal px-2.5 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {busyKey === "skip_replay" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FastForward className="w-3.5 h-3.5" />
            )}
            <span>Bỏ qua Replay</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void dispatchAction(
                "match_continue",
                "match_continue",
                undefined,
                "Tiếp tục trận đấu"
              )
            }
            disabled={controlsDisabled}
            className="btn-tonal px-2.5 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {busyKey === "match_continue" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5" />
            )}
            <span>Tiếp tục</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void dispatchAction(
                "pause_match",
                "pause_match",
                undefined,
                "Tạm dừng trận đấu"
              )
            }
            disabled={controlsDisabled}
            className="btn-ghost px-2.5 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {busyKey === "pause_match" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Pause className="w-3.5 h-3.5" />
            )}
            <span>Tạm dừng</span>
          </button>

          <button
            type="button"
            onClick={() =>
              void dispatchAction(
                "hand_over_talk",
                "hand_over_talk",
                undefined,
                "Giao Team Talk Trợ lý"
              )
            }
            disabled={controlsDisabled}
            className="btn-tonal px-2.5 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {busyKey === "hand_over_talk" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <UserCheck className="w-3.5 h-3.5" />
            )}
            <span>Giao Team Talk Trợ lý</span>
          </button>
        </div>

        {/* Live Team Instruction Quick Tweak Bar (full mode) */}
        {!compact && (
          <div className="surface-well rounded-xl p-2.5 flex items-center gap-2 flex-wrap">
            <span className="text-[11px] font-semibold ink-secondary shrink-0">
              Chỉ thị Đội bóng nhanh:
            </span>
            <div className="flex-1 min-w-[200px]">
              <AppSelect
                size="sm"
                value={selectedInstructionId}
                onChange={setSelectedInstructionId}
                options={instructionOptions}
                aria-label="Chọn chỉ thị chiến thuật đội bóng"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                const preset = QUICK_TEAM_INSTRUCTION_PRESETS.find(
                  (p) => String(p.id) === selectedInstructionId
                );
                void dispatchAction(
                  "set_team_instruction",
                  "set_team_instruction",
                  Number(selectedInstructionId),
                  `Chỉ thị đội: ${preset?.labelVi ?? selectedInstructionId}`
                );
              }}
              disabled={controlsDisabled}
              className="btn-primary px-3 py-1.5 rounded-xl text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {busyKey === "set_team_instruction" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Zap className="w-3.5 h-3.5" />
              )}
              <span>Áp dụng</span>
            </button>
            <button
              type="button"
              onClick={() =>
                void dispatchAction(
                  "set_next_match_only",
                  "set_next_match_only",
                  undefined,
                  "Áp dụng chiến thuật chỉ cho trận tới"
                )
              }
              disabled={controlsDisabled}
              className="btn-ghost px-2.5 py-1.5 rounded-xl text-[11px] font-semibold disabled:opacity-50"
              title="Chỉ áp dụng điều chỉnh chiến thuật cho trận hiện tại / kế tiếp"
            >
              Chỉ trận này
            </button>
          </div>
        )}
      </div>

      {/* 4. Smart Sub Radar & Dugout Events Timeline */}
      <div
        className={`grid gap-3 ${
          compact ? "grid-cols-1" : "grid-cols-1 lg:grid-cols-2"
        }`}
      >
        {/* Smart Sub Radar */}
        <div className={`surface-card rounded-2xl ${compact ? "p-3 space-y-2" : "p-4 space-y-2.5"}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <HeartPulse className="w-3.5 h-3.5 text-rose-400" />
              <span className="text-xs font-bold ink-primary">
                Gợi ý Thay người Thông minh (Smart Sub Radar)
              </span>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold surface-elevated ink-secondary tabular-nums">
              {subSuggestions.length}/3
            </span>
          </div>

          {subSuggestions.length === 0 ? (
            <div className="surface-well rounded-xl p-3 text-center">
              <p className="text-[11px] font-medium ink-secondary">
                {onPitchPlayers && onPitchPlayers.length > 0
                  ? "Đội hình trên sân đang ổn định — chưa phát hiện cầu thủ cần thay gấp."
                  : "Chưa có dữ liệu cầu thủ trên sân để quét thể lực & thẻ phạt."}
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {subSuggestions.map((sub, idx) => {
                const urg = getUrgencyBadge(sub.urgency, dark);
                return (
                  <div
                    key={`${sub.refKey ?? sub.uid ?? sub.name}_${idx}`}
                    className="surface-elevated rounded-xl p-2.5 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <GameAvatar
                          uid={sub.uid}
                          refKey={sub.refKey}
                          name={sub.name}
                          kind="person"
                          size="sm"
                          dark={dark}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold ink-primary truncate">
                              {sub.name}
                            </span>
                            {sub.position && (
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold surface-well ink-secondary font-mono-code">
                                {sub.position}
                              </span>
                            )}
                            {sub.injured && (
                              <span
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                                  dark
                                    ? "bg-rose-500/22 text-rose-300"
                                    : "bg-rose-500/15 text-rose-700"
                                }`}
                              >
                                Chấn thương
                              </span>
                            )}
                            {sub.yellowCard && (
                              <span
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${
                                  dark
                                    ? "bg-amber-500/22 text-amber-300"
                                    : "bg-amber-500/16 text-amber-700"
                                }`}
                              >
                                Thẻ vàng
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold tabular-nums font-mono-code ${getRatingChipClass(
                            sub.rating,
                            dark
                          )}`}
                        >
                          {sub.rating > 0 ? sub.rating.toFixed(1) : "--"}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold ${urg.cls}`}
                        >
                          {urg.label}
                        </span>
                      </div>
                    </div>

                    {/* Condition Progress Bar */}
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] ink-muted w-12 shrink-0">
                        Thể lực
                      </span>
                      <div className="flex-1 h-1.5 rounded-full surface-well overflow-hidden">
                        <div
                          className={`h-full rounded-full ${getConditionBarClass(
                            sub.condition
                          )}`}
                          style={{ width: `${Math.max(4, sub.condition)}%` }}
                        />
                      </div>
                      <span className="text-[10px] font-bold ink-primary tabular-nums font-mono-code w-8 text-right">
                        {sub.condition}%
                      </span>
                    </div>

                    <p className="text-[11px] ink-secondary leading-snug">
                      {sub.reasonVi}
                    </p>
                    {!compact && (
                      <p className="text-[10px] font-semibold text-accent">
                        → {sub.actionHintVi}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Dugout Events Timeline */}
        <div className={`surface-card rounded-2xl ${compact ? "p-3 space-y-2" : "p-4 space-y-2.5"}`}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <MessageSquareText className="w-3.5 h-3.5 text-sky-400" />
              <span className="text-xs font-bold ink-primary">
                Nhật ký Dugout Trợ lý (Dugout Timeline)
              </span>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold surface-elevated ink-secondary tabular-nums">
              {dugout.dugoutEvents.length}
            </span>
          </div>

          {dugout.dugoutEvents.length === 0 ? (
            <div className="surface-well rounded-xl p-3 text-center">
              <p className="text-[11px] font-medium ink-secondary">
                {effectiveInMatch
                  ? "Trợ lý chưa gửi cảnh báo Dugout mới — theo dõi trực tiếp khi trận đấu diễn ra."
                  : "Nhật ký Dugout sẽ tự động cập nhật ngay khi bạn bước vào trận đấu FM27."}
              </p>
            </div>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
              {dugout.dugoutEvents.map((ev, idx) => (
                <div
                  key={ev.id || `ev_${idx}`}
                  className={`rounded-xl p-2.5 space-y-1 ${
                    idx % 2 === 0 ? "surface-elevated" : "surface-well"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-accent-soft text-accent tabular-nums font-mono-code shrink-0">
                        {ev.minute > 0 ? `${ev.minute}'` : "LIVE"}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold ink-primary leading-snug">
                          {ev.text}
                        </div>
                        {ev.description && ev.description !== ev.text && (
                          <div className="text-[10px] ink-secondary mt-0.5 leading-snug">
                            {ev.description}
                          </div>
                        )}
                      </div>
                    </div>

                    {ev.actionable && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void dispatchAction(
                              `dugout_confirm_${ev.id}`,
                              "dugout_confirm",
                              undefined,
                              "Xác nhận gợi ý Dugout"
                            )
                          }
                          disabled={controlsDisabled}
                          className="btn-primary px-2 py-1 rounded-lg text-[10px] font-bold disabled:opacity-50"
                          title="Chấp nhận gợi ý của Trợ lý"
                        >
                          Duyệt
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void dispatchAction(
                              `dugout_ignore_${ev.id}`,
                              "dugout_ignore",
                              undefined,
                              "Bỏ qua gợi ý Dugout"
                            )
                          }
                          disabled={controlsDisabled}
                          className="btn-ghost px-1.5 py-1 rounded-lg text-[10px] font-semibold disabled:opacity-50"
                          title="Bỏ qua loại cảnh báo này"
                        >
                          Ẩn
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
