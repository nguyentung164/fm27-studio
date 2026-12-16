import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Activity,
  AlertTriangle,
  Bot,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Crown,
  FastForward,
  Flame,
  Gauge,
  Hash,
  HeartPulse,
  Home,
  Inbox,
  Layers,
  Loader2,
  Lock,
  Megaphone,
  Pause,
  Plane,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SkipForward,
  Sliders,
  Sparkles,
  Square,
  Swords,
  Timer,
  Trash2,
  TrendingDown,
  Trophy,
  UserCheck,
  Users,
  Wand2,
  Zap,
} from "lucide-react";
import { bridgeApi, desktopApi } from "../api";
import type {
  AutoSimConfig,
  AutoSimLineupStrategy,
  AutoSimPresetId,
  AutoSimStateResponse,
  AutoSimStopMode,
  ToastMsg,
} from "../types";
import {
  AUTO_SIM_PRESETS,
  DEFAULT_AUTO_SIM_CONFIG,
  addDaysToIsoDate,
  computeAutoSimProgressPct,
  computeTargetSummary,
  countActiveAutoPolicies,
  countActiveBuffs,
  countActiveStopTriggers,
  describeSimFlowState,
  formatIsoDateVi,
  sanitizeAutoSimConfig,
} from "../utils/autoSim";

export interface AutoSimViewProps {
  dark: boolean;
  connected: boolean;
  readOnlyMode?: boolean;
  saveGuid?: number;
  gameDate?: string;
  clubName?: string;
  onToast: (title: string, detail?: string, tone?: ToastMsg["tone"]) => void;
  onSimActivityChange?: (running: boolean, statusLabel?: string, canInstant?: boolean) => void;
  onRequestRefreshStatus?: () => void;
}

// Module-level snapshot cache keyed by saveGuid so returning to Auto-Sim renders
// instantaneously on Frame 0 with zero blank flash or vertical layout shift.
let cachedSimStateBySave: { saveGuid?: number; state: AutoSimStateResponse } | null = null;

type DeckTab = "matchday" | "policies" | "triggers" | "buffs";

const LINEUP_STRATEGY_OPTIONS: Array<{
  id: AutoSimLineupStrategy;
  label: string;
  desc: string;
  tag?: string;
}> = [
  {
    id: "fix_unavailable",
    label: "Chỉ vá chỗ trống",
    desc: "Rút cầu thủ chấn thương/thẻ phạt & trám đúng vị trí trống — giữ nguyên đội hình chính.",
    tag: "Khuyên dùng",
  },
  {
    id: "smart_opponent",
    label: "Xoay tua theo đối thủ",
    desc: "Trận lớn / Cúp châu lục dùng Best XI; trận nhẹ xoay tua giữ sức trụ cột.",
    tag: "Thông minh",
  },
  {
    id: "best_xi",
    label: "Best XI mạnh nhất",
    desc: "Trợ lý chọn đội hình mạnh nhất hiện sẵn sàng cho mọi trận.",
  },
  {
    id: "keep",
    label: "Giữ nguyên đội hình",
    desc: "Không thay đổi cầu thủ trước khi bấm Đấu nhanh.",
  },
  {
    id: "rotated_slight",
    label: "Xoay tua nhẹ",
    desc: "Thay một vài vị trí mệt mỏi, giữ khung chính ổn định.",
  },
  {
    id: "rotated_more",
    label: "Xoay tua vừa",
    desc: "Ưu tiên cầu thủ dự bị & giảm tải thể lực mùa giải dày.",
  },
  {
    id: "rotated_full",
    label: "Xoay tua toàn bộ (Đội B)",
    desc: "Cho toàn bộ đội hình phụ ra sân (phù hợp cúp nhỏ / giao hữu).",
  },
  {
    id: "youngsters",
    label: "Ưu tiên Tài năng trẻ",
    desc: "Đẩy tối đa cầu thủ trẻ vào đội hình thi đấu để tích kinh nghiệm.",
  },
];

const STOP_MODE_PILLS: Array<{ id: AutoSimStopMode; label: string }> = [
  { id: "next_match_before", label: "Trước trận tới" },
  { id: "next_match_after", label: "Sau trận tới" },
  { id: "days", label: "Sau N ngày" },
  { id: "matches", label: "Sau N trận" },
  { id: "date", label: "Đến ngày..." },
  { id: "transfer_window", label: "Hết kỳ CN" },
  { id: "end_of_season", label: "Cuối mùa" },
  { id: "indefinite", label: "Tới khi dừng" },
];

const TASK_KIND_LABELS: Record<string, string> = {
  injury_treatment: "Xử lý Chấn thương",
  press_conference: "Họp báo / Phỏng vấn",
  squad_numbers: "Xác nhận Số áo",
  squad_registration: "Đăng ký Đội hình Giải đấu",
  cup_draw: "Bốc thăm Cúp Live",
  advice: "Cố vấn Ban huấn luyện",
  transfer_offer: "Đề nghị Chuyển nhượng",
  contract_expiring: "Hợp đồng sắp hết hạn",
  captain_selection: "Chọn Đội trưởng",
  win_bonus: "Thưởng tập thể đầu mùa",
  team_talk: "Team Talk phòng thay đồ",
  forced_screen: "Màn hình thông báo bắt buộc",
  youth_intake: "Lò đào tạo trẻ (Youth Intake)",
  penalty_takers: "Chọn danh sách Đá luân lưu",
  no_human_manager: "Chưa có HLV người chơi",
  disabled: "Nút Tiếp tục tạm khóa",
  unknown_must_respond: "Yêu cầu phản hồi đặc biệt",
};

function resolveAutoPolicyForKind(kind: string, cfg: AutoSimConfig): string {
  switch (kind) {
    case "injury_treatment":
      return cfg.injuryTreatmentPolicy !== "pause" ? cfg.injuryTreatmentPolicy : "physio";
    case "press_conference":
      return cfg.pressPolicy !== "pause" ? cfg.pressPolicy : "assistant";
    case "squad_numbers":
      return "auto_number";
    case "squad_registration":
      return "auto_select";
    case "cup_draw":
      return "draw_all";
    case "advice":
      return cfg.advicePolicy !== "ignore" ? cfg.advicePolicy : "acknowledge";
    case "transfer_offer":
      return cfg.transferOfferPolicy !== "pause" ? cfg.transferOfferPolicy : "delay_week";
    case "contract_expiring":
      return "dof_negotiate";
    case "captain_selection":
      return "quick_pick";
    case "win_bonus":
      return cfg.bonusPolicy !== "pause" ? cfg.bonusPolicy : "normal";
    case "team_talk":
      return "hand_over";
    default:
      return "";
  }
}

interface TonalSelectOption {
  value: number;
  label: string;
}

interface TonalSelectProps {
  value: number;
  options: TonalSelectOption[];
  onChange: (value: number) => void;
  placeholder?: string;
  minWidthClass?: string;
}

const TonalSelect: React.FC<TonalSelectProps> = ({
  value,
  options,
  onChange,
  placeholder = "Chọn tùy chọn",
  minWidthClass = "min-w-[220px]",
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const [portalAccent, setPortalAccent] = useState<string | undefined>(undefined);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selected = useMemo(
    () => options.find((o) => o.value === value),
    [options, value]
  );

  const openMenu = useCallback(() => {
    const btn = triggerRef.current;
    if (!btn) return;
    const host = btn.closest("[data-accent]");
    setPortalAccent(host?.getAttribute("data-accent") || undefined);
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const menuW = Math.max(rect.width, 240);
    const left = Math.max(12, Math.min(vw - menuW - 12, rect.right - menuW));
    const spaceBelow = vh - rect.bottom - 14;
    const spaceAbove = rect.top - 56;
    if (spaceBelow >= 200 || spaceBelow >= spaceAbove) {
      setCoords({
        top: rect.bottom + 6,
        left,
        width: menuW,
        maxHeight: Math.max(160, Math.min(320, Math.floor(spaceBelow))),
      });
    } else {
      setCoords({
        bottom: Math.max(12, vh - rect.top + 6),
        left,
        width: menuW,
        maxHeight: Math.max(160, Math.min(320, Math.floor(spaceAbove))),
      });
    }
    setOpen(true);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    const onScrollOrResize = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("resize", onScrollOrResize);
    window.addEventListener("scroll", onScrollOrResize, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("resize", onScrollOrResize);
      window.removeEventListener("scroll", onScrollOrResize, true);
    };
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openMenu())}
        className={`h-9 px-3 rounded-xl text-[12px] font-semibold inline-flex items-center justify-between gap-2.5 transition cursor-pointer ${minWidthClass} max-w-full ${
          open
            ? "bg-accent-soft text-accent"
            : "surface-card ink-primary hover:bg-[var(--bg-elevated)]"
        }`}
      >
        <span className="truncate">{selected?.label || placeholder}</span>
        <ChevronDown
          className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ${
            open ? "rotate-180 text-accent" : "ink-muted"
          }`}
        />
      </button>

      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={menuRef}
            role="listbox"
            data-accent={portalAccent}
            style={{
              position: "fixed",
              left: coords.left,
              width: coords.width,
              top: coords.top,
              bottom: coords.bottom,
              maxHeight: coords.maxHeight,
            }}
            className="z-[90] surface-modal rounded-2xl p-1.5 overflow-y-auto space-y-0.5 animate-enter select-none"
          >
            {options.map((opt) => {
              const active = opt.value === value;
              return (
                <button
                  key={`${opt.value}-${opt.label}`}
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full px-3 py-2 rounded-xl text-[12px] flex items-center justify-between gap-2 text-left transition cursor-pointer ${
                    active
                      ? "bg-accent-soft text-accent font-bold"
                      : "ink-secondary hover:bg-[var(--bg-elevated)] hover:text-[var(--ink-primary)] font-medium"
                  }`}
                >
                  <span className="truncate">{opt.label}</span>
                  {active && <Check className="w-3.5 h-3.5 shrink-0 text-accent" />}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
};

export const AutoSimView: React.FC<AutoSimViewProps> = ({
  dark,
  connected,
  readOnlyMode = false,
  saveGuid,
  gameDate,
  clubName,
  onToast,
  onSimActivityChange,
  onRequestRefreshStatus,
}) => {
  const [config, setConfig] = useState<AutoSimConfig>(() => ({
    ...DEFAULT_AUTO_SIM_CONFIG,
    targetDate: addDaysToIsoDate(gameDate, 7),
  }));
  const [activePresetId, setActivePresetId] = useState<AutoSimPresetId | null>(null);
  const [deckTab, setDeckTab] = useState<DeckTab>("matchday");
  const [simState, setSimState] = useState<AutoSimStateResponse | null>(() =>
    cachedSimStateBySave && cachedSimStateBySave.saveGuid === saveGuid
      ? cachedSimStateBySave.state
      : null
  );
  const [manualRefreshing, setManualRefreshing] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [armedInstant, setArmedInstant] = useState(false);
  const [bridgeUnsupported, setBridgeUnsupported] = useState(false);

  const hydratedRef = useRef(false);
  const lastDateRef = useRef<string>("");
  const wasRunningRef = useRef(false);
  const simFetchInFlightRef = useRef(false);
  const armedTimerRef = useRef<number | null>(null);
  const onSimActivityChangeRef = useRef(onSimActivityChange);
  onSimActivityChangeRef.current = onSimActivityChange;
  const onRequestRefreshStatusRef = useRef(onRequestRefreshStatus);
  onRequestRefreshStatusRef.current = onRequestRefreshStatus;
  const saveGuidRef = useRef(saveGuid);
  saveGuidRef.current = saveGuid;

  // Load saved Auto-Sim configuration from persistent store
  useEffect(() => {
    let active = true;
    desktopApi
      .loadStudioStore<Partial<AutoSimConfig>>("autosim.json", DEFAULT_AUTO_SIM_CONFIG)
      .then((loaded) => {
        if (!active) return;
        const clean = sanitizeAutoSimConfig(loaded);
        const baseDate = gameDate && /^\d{4}-\d{2}-\d{2}$/.test(gameDate) ? gameDate : "";
        if (baseDate) {
          const isStale = !clean.targetDate || clean.targetDate <= baseDate;
          if (isStale) {
            clean.targetDate = addDaysToIsoDate(baseDate, clean.targetDays || 7);
          }
        }
        setConfig(clean);
        hydratedRef.current = true;
      })
      .catch(() => {
        hydratedRef.current = true;
      });
    return () => {
      active = false;
    };
  }, []);

  // Cleanup armed Instant Result timer on unmount / Escape / lock
  useEffect(() => {
    return () => {
      if (armedTimerRef.current !== null) {
        window.clearTimeout(armedTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if ((!connected || readOnlyMode) && armedInstant) {
      setArmedInstant(false);
      if (armedTimerRef.current !== null) {
        window.clearTimeout(armedTimerRef.current);
        armedTimerRef.current = null;
      }
    }
  }, [connected, readOnlyMode, armedInstant]);

  useEffect(() => {
    if (!armedInstant) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setArmedInstant(false);
        if (armedTimerRef.current !== null) {
          window.clearTimeout(armedTimerRef.current);
          armedTimerRef.current = null;
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [armedInstant]);

  const effectiveDate = simState?.gameDate || gameDate || "";

  // Auto-bump empty or past targetDate whenever gameDate advances or arrives
  useEffect(() => {
    if (!effectiveDate || !/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) return;
    setConfig((prev) => {
      const needsBump =
        !prev.targetDate ||
        (prev.stopMode !== "date" && prev.targetDate <= effectiveDate);
      if (!needsBump) return prev;
      return {
        ...prev,
        targetDate: addDaysToIsoDate(effectiveDate, prev.targetDays || 7),
      };
    });
  }, [effectiveDate]);

  const updateConfig = useCallback(
    (patch: Partial<AutoSimConfig>, clearPreset = true) => {
      setConfig((prev) => {
        const next = sanitizeAutoSimConfig({ ...prev, ...patch });
        if (hydratedRef.current) {
          void desktopApi.saveStudioStore("autosim.json", next);
        }
        return next;
      });
      if (clearPreset) setActivePresetId(null);
    },
    []
  );

  const applyPreset = useCallback(
    (presetId: AutoSimPresetId) => {
      const preset = AUTO_SIM_PRESETS.find((p) => p.id === presetId);
      if (!preset) return;
      const baseDate = simState?.gameDate || gameDate;
      const targetStop = preset.patch.stopMode ?? config.stopMode;
      const nextDays = preset.patch.targetDays ?? config.targetDays;
      const shouldSetTargetDate =
        Boolean(baseDate) && (targetStop === "days" || targetStop === "date");
      updateConfig(
        {
          ...preset.patch,
          ...(shouldSetTargetDate
            ? { targetDate: addDaysToIsoDate(baseDate, nextDays) }
            : {}),
        },
        false
      );
      setActivePresetId(presetId);
      onToast(`Đã áp dụng Preset: ${preset.name}`, preset.subtitle, "info");
    },
    [config.stopMode, config.targetDays, gameDate, onToast, simState?.gameDate, updateConfig]
  );

  const fetchSimState = useCallback(
    async (full = false, userTriggered = false) => {
      if (!connected) return;
      if (simFetchInFlightRef.current && !full) return;
      simFetchInFlightRef.current = true;
      if (userTriggered) setManualRefreshing(true);
      try {
        const res = await bridgeApi.getSimState(full);
        if (!res.ok && res.error?.toLowerCase().includes("unknown endpoint")) {
          setBridgeUnsupported(true);
          return;
        }
        if (res.ok) {
          setBridgeUnsupported(false);
          cachedSimStateBySave = { saveGuid: saveGuidRef.current, state: res };
          setSimState(res);
          const running = Boolean(res.autoPilot?.running || res.isOnHoliday);
          const canInstant = Boolean(
            !res.isOnHoliday &&
              (res.classifiedKind === "submit_team" ||
                res.hasTeamSelectionTask ||
                res.teamSelection?.canConfirm)
          );
          const justStopped = wasRunningRef.current && !running;
          wasRunningRef.current = running;
          onSimActivityChangeRef.current?.(
            running,
            res.autoPilot?.status || res.continueState,
            canInstant
          );
          // Avoid firing global App status/freeze/alert refresh storms on every single simulated day;
          // sync cleanly once when Auto-Sim finishes/pauses, or on manual single-day advances while idle.
          if (
            justStopped ||
            (!running && res.gameDate && lastDateRef.current && res.gameDate !== lastDateRef.current)
          ) {
            onRequestRefreshStatusRef.current?.();
          }
          if (res.gameDate) lastDateRef.current = res.gameDate;
        }
      } catch {
        // Silent retry on next poll
      } finally {
        simFetchInFlightRef.current = false;
        if (userTriggered) setManualRefreshing(false);
      }
    },
    [connected]
  );

  // Full fetch once on connect OR when the active FM27 save changes (never on parent re-renders!)
  useEffect(() => {
    if (!connected) return;
    if (cachedSimStateBySave && cachedSimStateBySave.saveGuid !== saveGuid) {
      cachedSimStateBySave = null;
      setSimState(null);
    }
    lastDateRef.current = "";
    void fetchSimState(true, false);
  }, [connected, saveGuid, fetchSimState]);

  const isActivePolling = Boolean(
    simState?.autoPilot?.running ||
      simState?.isProcessing ||
      simState?.isOnHoliday ||
      simState?.isProcessingInstantResult
  );

  useEffect(() => {
    if (!connected || bridgeUnsupported) return;
    const ms = isActivePolling ? 1600 : 3500;
    const timer = window.setInterval(() => {
      void fetchSimState(false);
    }, ms);
    return () => window.clearInterval(timer);
  }, [bridgeUnsupported, connected, fetchSimState, isActivePolling]);

  const flowBadge = useMemo(
    () =>
      describeSimFlowState(
        simState?.classifiedKind,
        simState?.continueState,
        simState?.continueButtonText,
        simState?.immediateTaskTitle || simState?.autoPilot?.waitingTitle
      ),
    [simState]
  );

  const activeBuffCount = useMemo(() => countActiveBuffs(config), [config]);
  const activeTriggerCount = useMemo(() => countActiveStopTriggers(config), [config]);
  const activePolicyCount = useMemo(() => countActiveAutoPolicies(config), [config]);
  const targetSummary = useMemo(
    () => computeTargetSummary(effectiveDate, config),
    [config, effectiveDate]
  );

  const autoPilot = simState?.autoPilot;
  const isRunning = Boolean(autoPilot?.running && !autoPilot?.paused);
  const isPaused = Boolean(autoPilot?.paused || autoPilot?.status === "waiting_user");
  const isOnHoliday = Boolean(simState?.isOnHoliday);
  const canInstantResultNow = Boolean(
    simState &&
      !isOnHoliday &&
      (flowBadge.canInstantResult ||
        simState.teamSelection?.canConfirm ||
        simState.hasTeamSelectionTask ||
        simState.classifiedKind === "submit_team")
  );
  const canStopNow = Boolean(
    isRunning ||
      isPaused ||
      isOnHoliday ||
      simState?.isProcessing ||
      simState?.isProcessingInstantResult
  );
  const disabledWrites = !connected || readOnlyMode || busyKey !== null;

  // Use the actually running config from Bridge (not local edits) for active banner & progress bar
  const runningConfig = useMemo<AutoSimConfig>(
    () => sanitizeAutoSimConfig(autoPilot?.config ?? config),
    [autoPilot?.config, config]
  );
  const runningSummary = useMemo(
    () => computeTargetSummary(autoPilot?.startDate || effectiveDate, runningConfig),
    [autoPilot?.startDate, effectiveDate, runningConfig]
  );
  const runningProgressPct = useMemo(
    () =>
      computeAutoSimProgressPct(
        runningConfig,
        autoPilot?.startDate,
        effectiveDate,
        autoPilot?.daysAdvanced ?? 0,
        autoPilot?.matchesSimulated ?? 0
      ),
    [
      autoPilot?.daysAdvanced,
      autoPilot?.matchesSimulated,
      autoPilot?.startDate,
      effectiveDate,
      runningConfig,
    ]
  );

  const runAction = async (
    key: string,
    fn: () => Promise<{
      ok: boolean;
      error?: string;
      summary?: string;
      method?: string;
      blocked?: boolean;
      waitingTitle?: string;
      message?: string;
    }>,
    successTitle: string,
    successDetail?: string
  ) => {
    setBusyKey(key);
    try {
      const res = await fn();
      if (res.ok && res.blocked) {
        onToast(
          "FM27 đang chờ xử lý",
          res.waitingTitle ||
            res.message ||
            "Có mục Cần phản hồi / Họp báo / Đội hình đang chờ xử lý.",
          "warning"
        );
        window.setTimeout(() => void fetchSimState(false), 320);
      } else if (res.ok) {
        onToast(successTitle, successDetail || res.summary || res.method, "success");
        window.setTimeout(() => void fetchSimState(false), 320);
      } else {
        onToast(`Không thể thực hiện: ${successTitle}`, res.error || "FM27 từ chối lệnh.", "error");
      }
    } catch (e) {
      onToast(successTitle, e instanceof Error ? e.message : String(e), "error");
    } finally {
      setBusyKey(null);
    }
  };

  const handleStartAutoSim = () => {
    if (config.stopMode === "date") {
      if (!config.targetDate || (effectiveDate && config.targetDate <= effectiveDate)) {
        onToast(
          "Ngày đích chưa hợp lệ",
          effectiveDate
            ? `Hãy chọn ngày lớn hơn ngày hiện tại (${formatIsoDateVi(effectiveDate)}).`
            : "Hãy chọn ngày dừng mục tiêu.",
          "warning"
        );
        return;
      }
    }
    const payload: AutoSimConfig = {
      ...config,
      ...(config.stopMode === "days" && effectiveDate
        ? { targetDate: addDaysToIsoDate(effectiveDate, config.targetDays) }
        : {}),
    };
    void runAction(
      "start_autopilot",
      async () => {
        const res = await bridgeApi.simAutoPilotStart(payload);
        if (res.ok) {
          wasRunningRef.current = true;
          onSimActivityChange?.(true, "running");
        }
        return res;
      },
      payload.mode === "holiday" ? "Đã kích hoạt Go on Holiday Pro" : "Auto-Pilot đã khởi chạy!",
      computeTargetSummary(effectiveDate, payload)
    );
  };

  const handleQuickInstantResultClick = () => {
    if (disabledWrites || isOnHoliday) return;
    if (!armedInstant) {
      setArmedInstant(true);
      if (armedTimerRef.current !== null) {
        window.clearTimeout(armedTimerRef.current);
      }
      armedTimerRef.current = window.setTimeout(() => {
        setArmedInstant(false);
        armedTimerRef.current = null;
      }, 4000);
      return;
    }
    if (armedTimerRef.current !== null) {
      window.clearTimeout(armedTimerRef.current);
      armedTimerRef.current = null;
    }
    setArmedInstant(false);
    void runAction(
      "instant_result",
      () =>
        bridgeApi.simInstantResult({
          lineupStrategy: config.lineupStrategy,
          matchPlanIndex: config.matchPlanIndex,
          applyOppInstructions: config.applyOppInstructions,
          handOverTeamTalk: config.handOverTeamTalk,
          buffHealTeam: config.buffHealTeam,
          buffMaxFitness: config.buffMaxFitness,
          buffRemoveBans: config.buffRemoveBans,
          buffMaxMorale: config.buffMaxMorale,
        }),
      "Đang giả lập kết quả trận đấu (Đấu nhanh)",
      `Chiến lược đội hình: ${LINEUP_STRATEGY_OPTIONS.find((o) => o.id === config.lineupStrategy)?.label || config.lineupStrategy}`
    );
  };

  const tonePillClass = (tone: "emerald" | "sky" | "amber" | "rose" | "violet") => {
    if (tone === "emerald") return dark ? "bg-emerald-500/18 text-emerald-300" : "bg-emerald-500/14 text-emerald-700";
    if (tone === "sky") return dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/14 text-sky-700";
    if (tone === "amber") return dark ? "bg-amber-500/18 text-amber-300" : "bg-amber-500/16 text-amber-800";
    if (tone === "violet") return dark ? "bg-violet-500/18 text-violet-300" : "bg-violet-500/14 text-violet-700";
    return dark ? "bg-rose-500/18 text-rose-300" : "bg-rose-500/14 text-rose-700";
  };

  const toneIconClass = (tone: "emerald" | "sky" | "amber" | "rose" | "violet") => {
    if (tone === "emerald") return dark ? "text-emerald-400" : "text-emerald-600";
    if (tone === "sky") return dark ? "text-sky-400" : "text-sky-600";
    if (tone === "amber") return dark ? "text-amber-400" : "text-amber-600";
    if (tone === "violet") return dark ? "text-violet-400" : "text-violet-600";
    return dark ? "text-rose-400" : "text-rose-600";
  };

  const dotClass = (tone: "emerald" | "sky" | "amber" | "rose" | "violet") => {
    if (tone === "emerald") return "bg-emerald-500";
    if (tone === "sky") return "bg-sky-500";
    if (tone === "amber") return "bg-amber-500";
    if (tone === "violet") return "bg-violet-500";
    return "bg-rose-500";
  };

  const renderToggleRow = (opts: {
    label: string;
    desc: string;
    checked: boolean;
    onChange: (v: boolean) => void;
    accent?: "emerald" | "amber" | "sky" | "violet" | "rose";
    badge?: string;
    disabled?: boolean;
  }) => {
    const activeBg =
      opts.accent === "amber"
        ? "bg-amber-500"
        : opts.accent === "violet"
        ? "bg-violet-500"
        : opts.accent === "rose"
        ? "bg-rose-500"
        : opts.accent === "sky"
        ? "bg-sky-500"
        : "bg-accent";
    return (
      <button
        type="button"
        disabled={opts.disabled}
        onClick={() => opts.onChange(!opts.checked)}
        className={`w-full text-left rounded-xl p-2.5 flex items-center justify-between gap-3 transition cursor-pointer disabled:opacity-45 ${
          opts.checked
            ? "surface-elevated shadow-sm"
            : "surface-well hover:bg-[var(--bg-elevated)]"
        }`}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[12px] font-semibold ink-primary">{opts.label}</span>
            {opts.badge && (
              <span
                className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-bold ${tonePillClass(
                  opts.accent || "sky"
                )}`}
              >
                {opts.badge}
              </span>
            )}
          </div>
          <div className="text-[11px] ink-muted leading-snug mt-0.5">{opts.desc}</div>
        </div>
        <span
          className={`w-9 h-5 rounded-full p-0.5 shrink-0 transition-colors flex items-center ${
            opts.checked
              ? `${activeBg} justify-end`
              : dark
              ? "bg-white/15 justify-start"
              : "bg-black/20 justify-start"
          }`}
        >
          <span className="w-4 h-4 rounded-full bg-white shadow-sm block" />
        </span>
      </button>
    );
  };

  const renderSegmentedPolicy = <T extends string>(opts: {
    icon: React.ElementType;
    label: string;
    sublabel?: string;
    value: T;
    options: Array<{ value: T; label: string }>;
    onChange: (v: T) => void;
    livePill?: string;
    spanFull?: boolean;
  }) => {
    const Icon = opts.icon;
    const colsClass = opts.spanFull
      ? "grid-cols-2 sm:grid-cols-4"
      : opts.options.length === 2
      ? "grid-cols-2"
      : opts.options.length === 3
      ? "grid-cols-3"
      : "grid-cols-4";
    return (
      <div
        className={`surface-well rounded-xl p-3 flex flex-col justify-between gap-2.5 ${
          opts.spanFull ? "sm:col-span-2" : ""
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2 min-w-0">
            <span className="w-6 h-6 rounded-lg surface-card flex items-center justify-center shrink-0 mt-0.5">
              <Icon className="w-3.5 h-3.5 text-accent" />
            </span>
            <div className="min-w-0">
              <div className="text-[12px] font-bold ink-primary truncate leading-snug">
                {opts.label}
              </div>
              {opts.sublabel && (
                <div className="text-[10.5px] ink-muted truncate mt-0.5 leading-snug">
                  {opts.sublabel}
                </div>
              )}
            </div>
          </div>
          {opts.livePill && (
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${tonePillClass("amber")}`}>
              {opts.livePill}
            </span>
          )}
        </div>
        <div className={`surface-card p-1 rounded-xl grid gap-1 ${colsClass}`}>
          {opts.options.map((o) => {
            const active = opts.value === o.value;
            return (
              <button
                key={o.value}
                type="button"
                onClick={() => opts.onChange(o.value)}
                title={o.label}
                className={`h-7 px-2 rounded-lg text-[11px] font-semibold transition cursor-pointer truncate ${
                  active
                    ? "bg-accent text-[var(--accent-fg)] shadow-sm"
                    : "ink-secondary hover:ink-primary hover:bg-[var(--bg-elevated)]"
                }`}
              >
                {o.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const logsReversed = useMemo(
    () => [...(autoPilot?.logs ?? [])].reverse(),
    [autoPilot?.logs]
  );

  const recentForm = simState?.recentForm ?? [];
  const liveNewsButtons = simState?.immediateTaskButtons ?? [];
  const hasLiveMustRespond = Boolean(
    simState &&
      (simState.hasImmediateTask ||
        simState.continueState === "NeedAction" ||
        (simState.mustRespondGrouping ?? 0) > 0 ||
        liveNewsButtons.length > 0)
  );
  const waitingTaskLabel =
    autoPilot?.waitingTitle ||
    simState?.immediateTaskTitle ||
    (autoPilot?.waitingKind ? TASK_KIND_LABELS[autoPilot.waitingKind] || autoPilot.waitingKind : "");

  const renderLiveResponseButtons = (resumeOnClick: boolean) => {
    if (liveNewsButtons.length === 0) return null;
    return (
      <div className="pt-2 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ink-secondary">
            <Inbox className="w-3.5 h-3.5 text-accent" />
            <span>
              Phản hồi trực tiếp vào FM27
              {simState?.immediateTaskTitle ? ` · ${simState.immediateTaskTitle}` : ""}
            </span>
          </div>
          {resumeOnClick && (
            <span className="text-[10.5px] ink-muted">
              Bấm chọn bên dưới để gửi vào game & tự chạy tiếp
            </span>
          )}
        </div>
        {simState?.immediateTaskBody && (
          <p className="text-[11.5px] ink-secondary leading-relaxed">
            {simState.immediateTaskBody}
          </p>
        )}
        <div
          className={`grid gap-2 ${
            liveNewsButtons.length === 1 ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2"
          }`}
        >
          {liveNewsButtons.map((btn) => {
            const lower = `${btn.title} ${btn.subtitle || ""}`.toLowerCase();
            const isInjection =
              lower.includes("tiêm") || lower.includes("inject") || lower.includes("giảm đau");
            const isPhysio =
              lower.includes("vật lý trị liệu") ||
              lower.includes("physio") ||
              lower.includes("miễn phí") ||
              lower.includes("free");
            const isSpecialist =
              lower.includes("chuyên gia") || lower.includes("specialist");
            const isBusyThis = busyKey === `news_resp_${btn.index}`;
            const accentClass = isInjection
              ? dark
                ? "bg-amber-500/14 hover:bg-amber-500/22"
                : "bg-amber-500/12 hover:bg-amber-500/20"
              : isPhysio || isSpecialist
              ? dark
                ? "bg-emerald-500/14 hover:bg-emerald-500/22"
                : "bg-emerald-500/12 hover:bg-emerald-500/20"
              : "surface-card hover:bg-[var(--bg-elevated)]";
            return (
              <button
                key={`${btn.index}-${btn.responseId}-${btn.responseValue}`}
                type="button"
                disabled={disabledWrites}
                onClick={() =>
                  void runAction(
                    `news_resp_${btn.index}`,
                    () =>
                      bridgeApi.simNewsRespond({
                        buttonIndex: btn.index,
                        responseId: btn.responseId,
                        responseValue: btn.responseValue,
                        resumeAutoPilot: resumeOnClick,
                      }),
                    `Đã phản hồi: ${btn.title}`,
                    resumeOnClick ? "Đã gửi lựa chọn vào FM27 & tiếp tục Auto-Pilot." : btn.subtitle
                  )
                }
                className={`rounded-xl px-3.5 py-2.5 text-left transition flex items-center justify-between gap-3 cursor-pointer disabled:opacity-45 ${accentClass}`}
              >
                <div className="min-w-0">
                  <div className="text-[12px] font-bold ink-primary leading-snug">
                    {btn.title}
                  </div>
                  {btn.subtitle && (
                    <div className="text-[11px] ink-secondary leading-snug mt-0.5">
                      {btn.subtitle}
                    </div>
                  )}
                </div>
                <span className="shrink-0">
                  {isBusyThis ? (
                    <Loader2 className="w-4 h-4 animate-spin text-accent" />
                  ) : (
                    <CheckCircle2
                      className={`w-4 h-4 ${
                        isInjection
                          ? toneIconClass("amber")
                          : isPhysio || isSpecialist
                          ? toneIconClass("emerald")
                          : "ink-muted"
                      }`}
                    />
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-4 pb-8 animate-enter">
      {/* Bridge Version Compatibility Notice */}
      {bridgeUnsupported && (
        <div
          className={`rounded-2xl p-4 flex items-center justify-between gap-3 ${
            dark ? "bg-amber-500/14" : "bg-amber-500/12"
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <AlertTriangle className={`w-5 h-5 shrink-0 ${toneIconClass("amber")}`} />
            <div className="min-w-0">
              <div className="text-[13px] font-bold ink-primary">
                Cần cập nhật plugin Bridge trong thư mục game FM27
              </div>
              <div className="text-[11.5px] ink-secondary mt-0.5">
                Phiên bản Bridge đang chạy chưa tích hợp module Auto-Sim. Hãy đóng FM27, triển khai bản Bridge mới nhất rồi mở lại game.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Read-Only Safety Lock Notice */}
      {readOnlyMode && (
        <div
          className={`rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${
            dark ? "bg-amber-500/14" : "bg-amber-500/12"
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Lock className={`w-4 h-4 shrink-0 ${toneIconClass("amber")}`} />
            <div className="text-[12px] ink-primary">
              <span className="font-bold">Chế độ Chỉ đọc đang bật: </span>
              <span className="ink-secondary">
                Các nút Qua ngày, Đấu nhanh và Khởi chạy đã khóa an toàn. Nút Dừng / Thoát Holiday vẫn hoạt động bình thường.
              </span>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 1. HERO MISSION CONTROL STAGE ==================== */}
      <section className="surface-hero rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          {/* Left: Live Clock, Status Pulse, Next Match & Live Form */}
          <div className="space-y-2.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold ${tonePillClass(
                  isRunning ? "sky" : autoPilot?.status === "waiting_user" ? "amber" : flowBadge.tone
                )}`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${dotClass(
                    isRunning ? "sky" : autoPilot?.status === "waiting_user" ? "amber" : flowBadge.tone
                  )} ${isRunning || simState?.isProcessing ? "animate-pulse" : ""}`}
                />
                <span>
                  {isRunning
                    ? runningConfig.mode === "holiday"
                      ? "Go on Holiday đang chạy"
                      : "Auto-Pilot đang vận hành"
                    : autoPilot?.status === "waiting_user"
                    ? "Auto-Pilot đang chờ bạn xử lý"
                    : flowBadge.label}
                </span>
              </span>

              {simState?.detailLevels?.turboActive && (
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold ${tonePillClass("violet")}`}>
                  <Gauge className="w-3 h-3" />
                  <span>Turbo Detail (Tối thiểu)</span>
                </span>
              )}

              {activeBuffCount > 0 && config.mode === "autopilot" && (
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold ${tonePillClass("amber")}`}>
                  <Sparkles className="w-3 h-3" />
                  <span>{activeBuffCount} Buffs trước trận</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <div className="flex items-center gap-2.5">
                <Bot className="w-6 h-6 text-accent shrink-0" />
                <h1 className="text-[20px] sm:text-[22px] font-extrabold tracking-tight ink-primary">
                  Trung tâm Auto-Sim
                </h1>
              </div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl surface-well">
                <CalendarClock className="w-3.5 h-3.5 text-accent" />
                <span className="text-[13px] font-bold font-mono-code tabular-nums ink-primary">
                  {formatIsoDateVi(effectiveDate)}
                </span>
                {clubName && (
                  <span className="text-[11.5px] ink-muted">· {clubName}</span>
                )}
              </div>
            </div>

            {/* Next Match + Recent Form + Unread Inbox Strip (fixed single-row height — zero layout shift!) */}
            <div className="min-h-[34px] flex items-center gap-2 text-[11.5px] overflow-x-auto no-scrollbar">
              {!simState ? (
                <div className="h-[32px] px-3 rounded-xl surface-well inline-flex items-center gap-2 ink-muted shrink-0">
                  <span className="w-2 h-2 rounded-full bg-accent/60 animate-pulse" />
                  <span>Đang đồng bộ lịch thi đấu & trạng thái FM27...</span>
                </div>
              ) : simState.nextMatch?.opponent ? (
                <div className="h-[32px] inline-flex items-center gap-2 px-3 rounded-xl surface-well whitespace-nowrap shrink-0">
                  <Swords className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span className="ink-muted">Trận kế tiếp:</span>
                  <span className="font-bold ink-primary">{simState.nextMatch.opponent}</span>
                  {simState.nextMatch.competition && (
                    <span className="ink-secondary">· {simState.nextMatch.competition}</span>
                  )}
                  {simState.nextMatch.daysText && (
                    <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent font-semibold text-[10.5px]">
                      {simState.nextMatch.daysText}
                    </span>
                  )}
                  {simState.nextMatch.isBigMatch && (
                    <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-extrabold ${tonePillClass("amber")}`}>
                      <Flame className="w-3 h-3" />
                      TRẬN LỚN
                    </span>
                  )}
                </div>
              ) : (
                <div className="h-[32px] inline-flex items-center ink-secondary whitespace-nowrap shrink-0">
                  {flowBadge.detail}
                </div>
              )}

              {simState && recentForm.length > 0 && (
                <div
                  className="h-[32px] inline-flex items-center gap-1.5 px-2.5 rounded-xl surface-well whitespace-nowrap shrink-0"
                  title="Phong độ 5 trận gần nhất (mọi đấu trường)"
                >
                  <span className="text-[10.5px] ink-muted">Phong độ:</span>
                  <div className="inline-flex items-center gap-1">
                    {recentForm.slice(-5).map((code, idx) => (
                      <span
                        key={`${idx}-${code}`}
                        className={`w-4.5 h-4.5 rounded-md text-[10px] font-extrabold inline-flex items-center justify-center leading-none ${
                          code === "W"
                            ? tonePillClass("emerald")
                            : code === "D"
                            ? tonePillClass("amber")
                            : tonePillClass("rose")
                        }`}
                      >
                        {code}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {simState && typeof simState.unreadMessages === "number" && simState.unreadMessages > 0 && (
                <span
                  className="h-[32px] inline-flex items-center gap-1.5 px-2.5 rounded-xl surface-well ink-secondary whitespace-nowrap shrink-0"
                  title={`${simState.unreadMessages} tin nhắn chưa đọc trong Inbox FM27`}
                >
                  <Inbox className={`w-3.5 h-3.5 ${toneIconClass("sky")}`} />
                  <span className="tabular-nums font-semibold ink-primary">{simState.unreadMessages}</span>
                  <span>tin</span>
                </span>
              )}
            </div>
          </div>

          {/* Right: 1-Click Contextual Flow Controls */}
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={disabledWrites || isOnHoliday}
              onClick={() =>
                void runAction(
                  "continue",
                  () => bridgeApi.simContinue({ force: false }),
                  "Đã gửi lệnh Qua ngày (Next Date)"
                )
              }
              className="btn-primary h-10 px-4 rounded-xl text-[12.5px] inline-flex items-center gap-2 cursor-pointer disabled:opacity-45 shadow-sm"
              title="Bấm Qua ngày (Continue) trong FM27 ngay lập tức"
            >
              {busyKey === "continue" ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <SkipForward className="w-4 h-4" />
              )}
              <span>Qua ngày</span>
            </button>

            {canInstantResultNow && (
              <button
                type="button"
                disabled={disabledWrites || isOnHoliday}
                onClick={handleQuickInstantResultClick}
                className="h-10 px-4 rounded-xl text-[12.5px] font-bold inline-flex items-center gap-2 transition cursor-pointer disabled:opacity-45 bg-amber-500 text-slate-950 hover:brightness-105 shadow-md"
                title={
                  armedInstant
                    ? "Bấm thêm lần nữa để xác nhận Đấu nhanh ngay lập tức (Esc để hủy)"
                    : "Đang ở ngày thi đấu — bấm 2 lần để áp dụng chiến lược & giả lập kết quả ngay"
                }
              >
                {busyKey === "instant_result" ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : armedInstant ? (
                  <AlertTriangle className="w-4 h-4" />
                ) : (
                  <FastForward className="w-4 h-4" />
                )}
                <span>{armedInstant ? "Xác nhận đấu?" : "Đấu nhanh"}</span>
                {!armedInstant && (
                  <span className="w-2 h-2 rounded-full bg-slate-950/75" />
                )}
              </button>
            )}

            {canStopNow && (
              <button
                type="button"
                disabled={!connected || (!isRunning && !isPaused && !isOnHoliday && readOnlyMode)}
                onClick={() => {
                  if (isRunning || isPaused) {
                    void runAction(
                      "stop_autopilot",
                      () => bridgeApi.simAutoPilotStop(true),
                      "Đã dừng Auto-Sim & quá trình mô phỏng"
                    );
                  } else if (isOnHoliday) {
                    void runAction(
                      "return_holiday",
                      () => bridgeApi.simHolidayReturn(),
                      "Đã kết thúc Go on Holiday"
                    );
                  } else {
                    void runAction(
                      "break_proc",
                      () => bridgeApi.simContinue({ breakProcessing: true }),
                      "Đã gửi lệnh Dừng xử lý (Break)"
                    );
                  }
                }}
                className={`h-10 px-3.5 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-45 ${
                  dark
                    ? "bg-rose-500/22 text-rose-300 hover:bg-rose-500/32"
                    : "bg-rose-500/16 text-rose-700 hover:bg-rose-500/24"
                }`}
                title="Dừng ngay quá trình chạy ngày / Holiday / Auto-Pilot (luôn khả dụng kể cả khi bật Chỉ đọc)"
              >
                <Square className="w-3.5 h-3.5" />
                <span>{isOnHoliday ? "Thoát Holiday" : "Dừng"}</span>
              </button>
            )}

            <button
              type="button"
              disabled={!connected || manualRefreshing}
              onClick={() => void fetchSimState(true, true)}
              className="btn-tonal w-10 h-10 rounded-xl flex items-center justify-center cursor-pointer disabled:opacity-45"
              title="Đồng bộ thủ công trạng thái mới nhất từ FM27"
            >
              <RefreshCw className={`w-4 h-4 ${manualRefreshing ? "animate-spin" : ""}`} />
            </button>
          </div>
        </div>

        {/* Live Active Mission Telemetry Banner */}
        {(isRunning || isPaused) && autoPilot && (
          <div
            className={`rounded-2xl p-3.5 space-y-2.5 ${
              autoPilot.status === "waiting_user"
                ? dark
                  ? "bg-amber-500/16"
                  : "bg-amber-500/12"
                : dark
                ? "bg-sky-500/14"
                : "bg-sky-500/10"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    autoPilot.status === "waiting_user"
                      ? dark
                        ? "bg-amber-500/25 text-amber-300"
                        : "bg-amber-500/20 text-amber-700"
                      : dark
                      ? "bg-sky-500/25 text-sky-300"
                      : "bg-sky-500/20 text-sky-700"
                  }`}
                >
                  {autoPilot.status === "waiting_user" ? (
                    <AlertTriangle className="w-4.5 h-4.5" />
                  ) : (
                    <Activity className="w-4.5 h-4.5 animate-pulse" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[12.5px] font-bold ink-primary truncate">
                    {autoPilot.status === "waiting_user"
                      ? `Chờ bạn xử lý: ${waitingTaskLabel}`
                      : autoPilot.paused
                      ? `Đang tạm dừng · ${runningSummary}`
                      : `Đang chạy: ${runningSummary}`}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] ink-secondary mt-0.5 tabular-nums">
                    <span>
                      Đã qua: <strong className="ink-primary">+{autoPilot.daysAdvanced} ngày</strong>
                    </span>
                    <span>
                      Đã đấu: <strong className="ink-primary">{autoPilot.matchesSimulated} trận</strong>
                    </span>
                    <span>
                      Tự xử lý: <strong className="ink-primary">{autoPilot.tasksResolved} tác vụ</strong>
                    </span>
                    {autoPilot.startDate && (
                      <span className="ink-muted">
                        Bắt đầu từ {formatIsoDateVi(autoPilot.startDate)}
                      </span>
                    )}
                    {runningProgressPct !== null && (
                      <span className="font-bold text-accent">{runningProgressPct}%</span>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {autoPilot.status === "waiting_user" &&
                  autoPilot.waitingKind &&
                  autoPilot.waitingKind !== "unknown_must_respond" &&
                  autoPilot.waitingKind !== "youth_intake" && (
                    <button
                      type="button"
                      disabled={disabledWrites}
                      onClick={() => {
                        const kind = autoPilot.waitingKind;
                        const pol = resolveAutoPolicyForKind(kind, config);
                        void runAction(
                          "resolve_waiting_task",
                          () =>
                            bridgeApi.simResolveTask({
                              kind,
                              policy: pol || undefined,
                              continueState: simState?.continueState,
                            }),
                          "Đã gửi lệnh tự xử lý tác vụ đang chờ"
                        );
                      }}
                      className="btn-tonal h-8 px-3 rounded-lg text-[11.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                    >
                      <Wand2 className="w-3.5 h-3.5 text-accent" />
                      <span>Thử tự xử lý</span>
                    </button>
                  )}

                {autoPilot.status === "waiting_user" && (
                  <button
                    type="button"
                    disabled={disabledWrites}
                    onClick={() =>
                      void runAction(
                        "bypass_1day",
                        () => bridgeApi.simResolveTask({ kind: "holiday_1day" }),
                        "Bật Holiday 1 ngày vượt qua tác vụ"
                      )
                    }
                    className={`h-8 px-3 rounded-lg text-[11.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 ${tonePillClass("violet")}`}
                  >
                    <Plane className="w-3.5 h-3.5" />
                    <span>Vượt bằng Holiday 1 ngày</span>
                  </button>
                )}

                {isPaused ? (
                  <button
                    type="button"
                    disabled={disabledWrites}
                    onClick={() =>
                      void runAction(
                        "resume_autopilot",
                        () => bridgeApi.simAutoPilotResume(),
                        "Tiếp tục Auto-Pilot"
                      )
                    }
                    className="btn-primary h-8 px-3 rounded-lg text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Tiếp tục chạy</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!connected || busyKey !== null}
                    onClick={() =>
                      void runAction(
                        "pause_autopilot",
                        () => bridgeApi.simAutoPilotPause(),
                        "Đã tạm dừng Auto-Pilot"
                      )
                    }
                    className="btn-tonal h-8 px-3 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    <span>Tạm dừng</span>
                  </button>
                )}
              </div>
            </div>

            {runningProgressPct !== null && (
              <div
                className={`h-1.5 rounded-full overflow-hidden ${
                  dark ? "bg-white/10" : "bg-black/10"
                }`}
              >
                <div
                  className="h-full rounded-full bg-accent transition-all duration-500"
                  style={{ width: `${Math.max(4, runningProgressPct)}%` }}
                />
              </div>
            )}

            {autoPilot.status === "waiting_user" && renderLiveResponseButtons(true)}
          </div>
        )}

        {/* Contextual Must-Respond Quick Action Banner (when idle & blocked) */}
        {!isRunning && !isPaused && hasLiveMustRespond && simState && (
          <div
            className={`rounded-2xl p-3.5 space-y-2.5 ${
              dark ? "bg-amber-500/14" : "bg-amber-500/12"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0 flex-1">
                <ShieldAlert className={`w-4.5 h-4.5 shrink-0 ${toneIconClass("amber")}`} />
                <div className="min-w-0">
                  <div className="text-[12px] font-bold ink-primary truncate">
                    FM27 đang yêu cầu phản hồi:{" "}
                    {simState.immediateTaskTitle ||
                      simState.continueButtonText ||
                      simState.immediateTaskButtonText ||
                      simState.continueState}
                  </div>
                  <div className="text-[11px] ink-secondary truncate">
                    Nhận diện tác vụ:{" "}
                    <strong className="ink-primary">
                      {TASK_KIND_LABELS[simState.classifiedKind] || simState.classifiedKind}
                    </strong>{" "}
                    — bạn có thể xử lý 1 chạm ngay tại đây mà không cần chuyển sang game.
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {simState.classifiedKind !== "unknown_must_respond" &&
                  simState.classifiedKind !== "youth_intake" && (
                    <button
                      type="button"
                      disabled={disabledWrites}
                      onClick={() => {
                        const pol = resolveAutoPolicyForKind(simState.classifiedKind, config);
                        void runAction(
                          "resolve_current",
                          () =>
                            bridgeApi.simResolveTask({
                              kind: simState.classifiedKind,
                              policy: pol || undefined,
                              continueState: simState.continueState,
                            }),
                          "Đã tự xử lý mục yêu cầu phản hồi"
                        );
                      }}
                      className="btn-primary h-8 px-3 rounded-lg text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Tự xử lý ngay</span>
                    </button>
                  )}
                <button
                  type="button"
                  disabled={disabledWrites}
                  onClick={() =>
                    void runAction(
                      "bypass_idle_1day",
                      () => bridgeApi.simResolveTask({ kind: "holiday_1day" }),
                      "Vượt qua bằng Holiday 1 ngày"
                    )
                  }
                  className="btn-tonal h-8 px-3 rounded-lg text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  <Plane className={`w-3.5 h-3.5 ${toneIconClass("violet")}`} />
                  <span>Vượt bằng Holiday 1 ngày</span>
                </button>
              </div>
            </div>

            {renderLiveResponseButtons(false)}
          </div>
        )}
      </section>

      {/* ==================== 2. ONE-CLICK SMART PRESETS ==================== */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        {AUTO_SIM_PRESETS.map((preset) => {
          const active = activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.id)}
              className={`rounded-2xl p-3.5 text-left flex flex-col justify-between gap-2 cursor-pointer transition-all relative overflow-hidden ${
                active
                  ? "bg-accent-soft shadow-md"
                  : "surface-card-interactive"
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${tonePillClass(
                      preset.accent
                    )}`}
                  >
                    {preset.badge}
                  </span>
                  {active && (
                    <span className="w-5 h-5 rounded-full bg-accent text-[var(--accent-fg)] flex items-center justify-center shadow-sm">
                      <Check className="w-3 h-3" />
                    </span>
                  )}
                </div>
                <div className="text-[13px] font-bold ink-primary leading-snug">
                  {preset.name}
                </div>
                <p className="text-[11px] ink-muted leading-relaxed">
                  {preset.subtitle}
                </p>
              </div>
            </button>
          );
        })}
      </section>

      {/* ==================== 3. MAIN 2-COLUMN COMMAND DECK ==================== */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN (7/12): Mode, Stop Target & Smart Option Deck */}
        <div className="xl:col-span-7 space-y-4">
          {/* Launchpad Card: Mode + Stop Destination + Start CTA */}
          <div className="surface-card rounded-2xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[13.5px] font-bold ink-primary">
                  Cấu hình Lịch trình Chạy Tự động
                </div>
                <div className="text-[11px] ink-muted">
                  Chọn động cơ chạy & mốc thời gian dừng mong muốn
                </div>
              </div>

              {/* Engine Switcher: Auto-Pilot vs Native Holiday */}
              <div className="surface-well p-1 rounded-xl inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => updateConfig({ mode: "autopilot" })}
                  className={`h-8 px-3 rounded-lg text-[11.5px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                    config.mode === "autopilot"
                      ? "bg-accent text-[var(--accent-fg)] shadow-sm"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>Auto-Pilot Thông minh</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    updateConfig({
                      mode: "holiday",
                      ...(config.stopMode === "matches" ? { stopMode: "days" } : {}),
                    })
                  }
                  className={`h-8 px-3 rounded-lg text-[11.5px] font-bold inline-flex items-center gap-1.5 transition cursor-pointer ${
                    config.mode === "holiday"
                      ? "bg-amber-500 text-slate-950 shadow-sm"
                      : "ink-secondary hover:ink-primary"
                  }`}
                >
                  <Plane className="w-3.5 h-3.5" />
                  <span>Go on Holiday Native</span>
                </button>
              </div>
            </div>

            {/* Stop Mode Pills */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider ink-muted">
                Mốc dừng mục tiêu
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {STOP_MODE_PILLS.filter(
                  (p) => config.mode !== "holiday" || p.id !== "matches"
                ).map((pill) => {
                  const active = config.stopMode === pill.id;
                  return (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => updateConfig({ stopMode: pill.id })}
                      className={`h-8 px-2.5 rounded-xl text-[11.5px] font-semibold transition cursor-pointer truncate ${
                        active
                          ? "bg-accent text-[var(--accent-fg)] shadow-sm"
                          : "surface-well ink-secondary hover:ink-primary"
                      }`}
                    >
                      {pill.label}
                    </button>
                  );
                })}
              </div>

              {/* Dynamic Stop Parameter Input */}
              {config.stopMode === "days" && (
                <div className="surface-well rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Timer className="w-4 h-4 text-accent" />
                    <span className="text-[12px] font-semibold ink-primary">Số ngày chạy tới:</span>
                    <input
                      type="number"
                      min={1}
                      max={1825}
                      value={config.targetDays}
                      onChange={(e) => {
                        const n = Math.max(1, Math.min(1825, Number(e.target.value) || 1));
                        updateConfig({
                          targetDays: n,
                          targetDate: effectiveDate ? addDaysToIsoDate(effectiveDate, n) : config.targetDate,
                        });
                      }}
                      className="w-20 h-8 px-2.5 rounded-lg surface-card text-[12.5px] font-bold font-mono-code tabular-nums ink-primary outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {[1, 3, 7, 14, 30, 90, 180].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() =>
                          updateConfig({
                            targetDays: d,
                            targetDate: effectiveDate ? addDaysToIsoDate(effectiveDate, d) : config.targetDate,
                          })
                        }
                        className={`h-7 px-2 rounded-lg text-[11px] font-bold tabular-nums cursor-pointer ${
                          config.targetDays === d
                            ? "bg-accent text-[var(--accent-fg)] shadow-sm"
                            : "surface-card ink-secondary hover:ink-primary"
                        }`}
                      >
                        +{d}d
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {config.stopMode === "matches" && config.mode === "autopilot" && (
                <div className="surface-well rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <Trophy className="w-4 h-4 text-accent" />
                    <span className="text-[12px] font-semibold ink-primary">Số trận mô phỏng:</span>
                    <input
                      type="number"
                      min={1}
                      max={100}
                      value={config.targetMatches}
                      onChange={(e) =>
                        updateConfig({
                          targetMatches: Math.max(1, Math.min(100, Number(e.target.value) || 1)),
                        })
                      }
                      className="w-20 h-8 px-2.5 rounded-lg surface-card text-[12.5px] font-bold font-mono-code tabular-nums ink-primary outline-none"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {[1, 3, 5, 10, 20].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => updateConfig({ targetMatches: m })}
                        className={`h-7 px-2.5 rounded-lg text-[11px] font-bold tabular-nums cursor-pointer ${
                          config.targetMatches === m
                            ? "bg-accent text-[var(--accent-fg)] shadow-sm"
                            : "surface-card ink-secondary hover:ink-primary"
                        }`}
                      >
                        {m} trận
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {config.stopMode === "date" && (
                <div className="surface-well rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="w-4 h-4 text-accent" />
                    <span className="text-[12px] font-semibold ink-primary">Ngày dừng mục tiêu:</span>
                    <input
                      type="date"
                      min={simState?.holiday?.earliestDate || effectiveDate || undefined}
                      max={simState?.holiday?.latestDate || undefined}
                      value={config.targetDate}
                      onChange={(e) => updateConfig({ targetDate: e.target.value })}
                      className="h-8 px-2.5 rounded-lg surface-card text-[12px] font-mono-code font-semibold ink-primary outline-none"
                    />
                  </div>
                  {simState?.holiday?.earliestDate && simState?.holiday?.latestDate && (
                    <span className="text-[10.5px] ink-muted font-mono-code">
                      Hợp lệ: {formatIsoDateVi(simState.holiday.earliestDate)} → {formatIsoDateVi(simState.holiday.latestDate)}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Holiday-specific native options when Mode === "holiday" */}
            {config.mode === "holiday" && (
              <div className="space-y-2.5 pt-1">
                <div className="text-[11px] font-bold uppercase tracking-wider ink-muted">
                  Tùy chọn Go on Holiday gốc của FM27
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {renderToggleRow({
                    label: "Giữ chiến thuật hiện tại",
                    desc: "Trợ lý buộc phải thi đấu đúng sơ đồ & chiến thuật bạn đang chọn.",
                    checked: config.holidayUseCurrentTactics,
                    onChange: (v) => updateConfig({ holidayUseCurrentTactics: v }),
                  })}
                  {renderToggleRow({
                    label: "Giữ đội hình đã xếp",
                    desc: "Ưu tiên giữ danh sách đá chính bạn đã chọn khi cầu thủ sẵn sàng.",
                    checked: config.holidayUseTeamSelection,
                    onChange: (v) => updateConfig({ holidayUseTeamSelection: v }),
                  })}
                  {renderToggleRow({
                    label: "Chỉ bán cầu thủ đã rao bán",
                    desc: "Từ chối bán cầu thủ không nằm trong danh sách chuyển nhượng.",
                    checked: config.holidayOnlySellListed,
                    onChange: (v) => updateConfig({ holidayOnlySellListed: v }),
                    accent: "sky",
                  })}
                  {renderToggleRow({
                    label: "Tự ứng tuyển CLB mới",
                    desc: "Bật nếu bạn muốn tự nộp đơn xin việc trong lúc đi nghỉ.",
                    checked: config.holidayApplyForJobs,
                    onChange: (v) => updateConfig({ holidayApplyForJobs: v }),
                    accent: "amber",
                  })}
                </div>

                {config.holidayApplyForJobs && (simState?.holiday?.jobOptions?.length ?? 0) > 0 && (
                  <div className="surface-well rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-[12px] font-semibold ink-primary">
                        Nhóm CLB ưu tiên ứng tuyển
                      </div>
                      <div className="text-[10.5px] ink-muted">
                        Đọc trực tiếp từ danh sách ứng tuyển của FM27
                      </div>
                    </div>
                    <TonalSelect
                      value={config.holidayApplyForJobsOption}
                      onChange={(val) => updateConfig({ holidayApplyForJobsOption: val })}
                      options={(simState?.holiday?.jobOptions ?? []).map((opt) => ({
                        value: opt.value,
                        label: opt.label,
                      }))}
                      minWidthClass="min-w-[230px]"
                    />
                  </div>
                )}

                <div className="surface-well rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[12px] font-semibold ink-primary">
                      Xử lý đề nghị mua cầu thủ khi đi nghỉ
                    </div>
                    <div className="text-[10.5px] ink-muted">
                      Áp dụng cho lời hỏi mua gửi đến CLB trong thời gian Go on Holiday
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {[
                      { val: -1, label: "Giữ mặc định game" },
                      { val: 0, label: "Từ chối tất cả" },
                      { val: 1, label: "Chấp nhận theo giá" },
                    ].map((opt) => (
                      <button
                        key={opt.val}
                        type="button"
                        onClick={() => updateConfig({ holidayTransferOffersType: opt.val })}
                        className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                          config.holidayTransferOffersType === opt.val
                            ? "bg-accent text-[var(--accent-fg)] shadow-sm"
                            : "surface-card ink-secondary hover:ink-primary"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* Primary Launch / Stop CTA */}
            <div className="pt-1 flex flex-wrap items-center gap-2.5">
              {isRunning || isOnHoliday ? (
                <button
                  type="button"
                  disabled={!connected || busyKey !== null}
                  onClick={() => {
                    if (isRunning) {
                      void runAction(
                        "stop_autopilot",
                        () => bridgeApi.simAutoPilotStop(true),
                        "Đã dừng Auto-Sim & quá trình mô phỏng"
                      );
                    } else {
                      void runAction(
                        "return_holiday",
                        () => bridgeApi.simHolidayReturn(),
                        "Đã kết thúc Go on Holiday"
                      );
                    }
                  }}
                  className={`flex-1 min-w-[220px] h-11 px-5 rounded-xl text-[13px] font-extrabold inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-45 shadow-md ${
                    dark
                      ? "bg-rose-500/24 text-rose-200 hover:bg-rose-500/34"
                      : "bg-rose-500/18 text-rose-800 hover:bg-rose-500/26"
                  }`}
                >
                  {busyKey === "stop_autopilot" || busyKey === "return_holiday" ? (
                    <Loader2 className="w-4.5 h-4.5 animate-spin" />
                  ) : (
                    <Square className="w-4 h-4" />
                  )}
                  <span>
                    {isOnHoliday
                      ? "Thoát Go on Holiday ngay"
                      : "Dừng Auto-Pilot ngay"}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={disabledWrites}
                  onClick={handleStartAutoSim}
                  className={`flex-1 min-w-[220px] h-11 px-5 rounded-xl text-[13px] font-extrabold inline-flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-45 shadow-md ${
                    config.mode === "holiday"
                      ? "bg-amber-500 text-slate-950 hover:brightness-105"
                      : "btn-primary"
                  }`}
                >
                  {busyKey === "start_autopilot" ? (
                    <Loader2 className="w-4.5 h-4.5 animate-spin" />
                  ) : config.mode === "holiday" ? (
                    <Plane className="w-4.5 h-4.5" />
                  ) : (
                    <Play className="w-4.5 h-4.5" />
                  )}
                  <span>
                    {config.mode === "holiday"
                      ? `Bắt đầu Go on Holiday · ${targetSummary}`
                      : `Khởi chạy Auto-Pilot · ${targetSummary}`}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const reset = {
                    ...DEFAULT_AUTO_SIM_CONFIG,
                    targetDate: effectiveDate ? addDaysToIsoDate(effectiveDate, 7) : "",
                  };
                  setConfig(reset);
                  setActivePresetId(null);
                  void desktopApi.saveStudioStore("autosim.json", reset);
                  onToast("Đã khôi phục mặc định", "Toàn bộ Buffs trước trận đã tắt về an toàn.", "info");
                }}
                className="btn-tonal h-11 px-3.5 rounded-xl text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                title="Đặt lại toàn bộ cấu hình về mặc định an toàn"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Mặc định</span>
              </button>
            </div>
          </div>

          {/* Detailed Rule Deck: Full 4-tab deck for Auto-Pilot OR Focused Speed & Checkpoint card for Native Holiday */}
          {config.mode === "holiday" ? (
            <div className="surface-card rounded-2xl p-4 space-y-3.5">
              <div className="flex items-start gap-2.5 rounded-xl p-3 surface-well">
                <Plane className={`w-4 h-4 shrink-0 mt-0.5 ${toneIconClass("amber")}`} />
                <div className="text-[11.5px] ink-secondary leading-relaxed">
                  <strong className="ink-primary">Go on Holiday Native</strong> giao toàn bộ việc xử lý hộp thư, họp báo & thi đấu cho nhân C++ gốc của FM27 để đạt tốc độ tối đa và 0% kẹt hội thoại. Khi muốn kiểm soát từng trận bằng Đấu nhanh, Điều kiện dừng hoặc Buffs trước trận, hãy chuyển sang{" "}
                  <button
                    type="button"
                    onClick={() => updateConfig({ mode: "autopilot" })}
                    className="font-bold text-accent hover:underline cursor-pointer"
                  >
                    Auto-Pilot Thông minh
                  </button>
                  .
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider ink-muted flex items-center gap-1.5">
                  <Gauge className={`w-3.5 h-3.5 ${toneIconClass("violet")}`} />
                  <span>Tăng tốc & Checkpoint cho Go on Holiday</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {renderToggleRow({
                    label: "Turbo Detail Level (Tốc độ 2–4×)",
                    desc: "Tự hạ chi tiết mô phỏng CLB & ĐTQG xuống Tối thiểu lúc đi nghỉ và tự trả về mức cũ khi về.",
                    checked: config.turboDetailLevels,
                    onChange: (v) => updateConfig({ turboDetailLevels: v }),
                    accent: "violet",
                    badge: "Siêu nhanh",
                  })}
                  {renderToggleRow({
                    label: "Auto-Save Checkpoint trước khi đi nghỉ",
                    desc: "Tự động lưu game FM27 trước khi kích hoạt Holiday để luôn có mốc quay lại an toàn.",
                    checked: config.autoSaveBeforeStart,
                    onChange: (v) => updateConfig({ autoSaveBeforeStart: v }),
                    accent: "emerald",
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="surface-card rounded-2xl p-4 space-y-4">
              <div className="surface-well p-1 rounded-xl grid grid-cols-2 sm:grid-cols-4 gap-1">
                {(
                  [
                    { id: "matchday", label: "Trận đấu", icon: Swords, count: 0 },
                    { id: "policies", label: "Xử lý Vấn đề", icon: ClipboardCheck, count: activePolicyCount },
                    { id: "triggers", label: "Điều kiện Dừng", icon: Shield, count: activeTriggerCount },
                    { id: "buffs", label: "Buffs & Tốc độ", icon: Zap, count: activeBuffCount },
                  ] as Array<{ id: DeckTab; label: string; icon: React.ElementType; count: number }>
                ).map((t) => {
                  const Icon = t.icon;
                  const active = deckTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setDeckTab(t.id)}
                      className={`h-8.5 px-2.5 rounded-lg text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        active
                          ? "surface-card ink-primary shadow-sm"
                          : "ink-muted hover:ink-primary"
                      }`}
                    >
                      <Icon className={`w-3.5 h-3.5 ${active ? "text-accent" : ""}`} />
                      <span className="truncate">{t.label}</span>
                      {t.count > 0 && (
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[9.5px] tabular-nums leading-none ${
                            t.id === "buffs"
                              ? tonePillClass("amber")
                              : active
                              ? "bg-accent-soft text-accent"
                              : "surface-card ink-muted"
                          }`}
                        >
                          {t.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* TAB 1: MATCHDAY & INSTANT RESULT */}
              {deckTab === "matchday" && (
                <div className="space-y-3.5">
                  {renderToggleRow({
                    label: "Tự động Giả lập kết quả (Đấu nhanh) khi đến trận",
                    desc: "Tắt mục này nếu bạn muốn Auto-Pilot dừng đúng trước màn Nộp đội hình để tự cầm quân.",
                    checked: config.instantResultEnabled,
                    onChange: (v) => updateConfig({ instantResultEnabled: v }),
                  })}

                  <div className="space-y-2">
                    <div className="text-[11px] font-bold uppercase tracking-wider ink-muted">
                      Chiến lược xếp đội hình trước giờ bóng lăn
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {LINEUP_STRATEGY_OPTIONS.map((opt) => {
                        const active = config.lineupStrategy === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => updateConfig({ lineupStrategy: opt.id })}
                            className={`rounded-xl p-2.5 text-left transition cursor-pointer ${
                              active
                                ? "bg-accent-soft shadow-sm"
                                : "surface-well hover:bg-[var(--bg-elevated)]"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span
                                  className={`w-2 h-2 rounded-full shrink-0 ${
                                    active
                                      ? "bg-accent"
                                      : dark
                                      ? "bg-white/20"
                                      : "bg-black/15"
                                  }`}
                                />
                                <span
                                  className={`text-[12px] font-bold truncate ${
                                    active ? "text-accent" : "ink-primary"
                                  }`}
                                >
                                  {opt.label}
                                </span>
                              </div>
                              {opt.tag && (
                                <span className="px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-accent-soft text-accent shrink-0">
                                  {opt.tag}
                                </span>
                              )}
                            </div>
                            <div className="text-[10.5px] ink-muted leading-snug mt-1 pl-3.5">
                              {opt.desc}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Match Plan Selector (populated dynamically from FM27) */}
                  <div className="surface-well rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-[12px] font-semibold ink-primary">
                        Kế hoạch trận đấu (Match Plan)
                      </div>
                      <div className="text-[10.5px] ink-muted">
                        Đọc trực tiếp từ danh sách Match Plan trong save FM27 của bạn
                      </div>
                    </div>
                    <TonalSelect
                      value={config.matchPlanIndex}
                      onChange={(val) => updateConfig({ matchPlanIndex: val })}
                      options={[
                        { value: -1, label: "Mặc định (Không dùng Match Plan)" },
                        ...(simState?.matchPlans ?? [])
                          .filter((mp) => mp.value !== -1)
                          .map((mp) => ({
                            value: mp.value,
                            label: mp.label || `Match Plan #${mp.index + 1}`,
                          })),
                      ]}
                      minWidthClass="min-w-[240px]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {renderToggleRow({
                      label: "Chỉ dẫn đối thủ",
                      desc: "Tự áp dụng chỉ dẫn kèm người từ Trợ lý.",
                      checked: config.applyOppInstructions,
                      onChange: (v) => updateConfig({ applyOppInstructions: v }),
                      accent: "sky",
                    })}
                    {renderToggleRow({
                      label: "Giao Team Talk",
                      desc: "Nhờ Trợ lý nói chuyện phòng thay đồ.",
                      checked: config.handOverTeamTalk,
                      onChange: (v) => updateConfig({ handOverTeamTalk: v }),
                      accent: "sky",
                    })}
                    {renderToggleRow({
                      label: "Tự qua Hậu trận",
                      desc: "Tự bấm qua màn báo cáo & rời sân sau trận.",
                      checked: config.autoSkipPostMatch,
                      onChange: (v) => updateConfig({ autoSkipPostMatch: v }),
                      accent: "emerald",
                    })}
                  </div>
                </div>
              )}

              {/* TAB 2: MUST-RESPOND AUTO POLICIES */}
              {deckTab === "policies" && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {renderSegmentedPolicy({
                      icon: Megaphone,
                      label: "Họp báo & Phỏng vấn",
                      sublabel: "Họp báo trước/sau trận & phỏng vấn đường hầm",
                      value: config.pressPolicy,
                      spanFull: true,
                      options: [
                        { value: "assistant", label: "Gửi Trợ lý" },
                        { value: "no_comment", label: "Miễn bình luận" },
                        { value: "early_exit", label: "Rời sớm" },
                        { value: "pause", label: "Tạm dừng" },
                      ],
                      onChange: (v) => updateConfig({ pressPolicy: v }),
                    })}

                    {renderSegmentedPolicy({
                      icon: HeartPulse,
                      label: "Xử lý Chấn thương",
                      sublabel: "Tự chọn phương án điều trị khi cầu thủ dính chấn thương",
                      value: config.injuryTreatmentPolicy,
                      spanFull: true,
                      livePill:
                        simState?.classifiedKind === "injury_treatment"
                          ? "Đang chờ xử lý"
                          : undefined,
                      options: [
                        { value: "physio", label: "Vật lý trị liệu" },
                        { value: "specialist", label: "Bác sĩ chuyên khoa" },
                        { value: "injection", label: "Tiêm giảm đau" },
                        { value: "pause", label: "Tạm dừng" },
                      ],
                      onChange: (v) => updateConfig({ injuryTreatmentPolicy: v }),
                    })}

                    {renderSegmentedPolicy({
                      icon: Hash,
                      label: "Xác nhận Số áo",
                      sublabel: "Tự gán số cho cầu thủ mới & xác nhận",
                      value: config.squadNumbersPolicy,
                      livePill:
                        simState && simState.playersNeedNumbers > 0
                          ? `${simState.playersNeedNumbers} cần số`
                          : undefined,
                      options: [
                        { value: "auto_number", label: "Tự đánh số" },
                        { value: "pause", label: "Tạm dừng" },
                      ],
                      onChange: (v) => updateConfig({ squadNumbersPolicy: v }),
                    })}

                    {renderSegmentedPolicy({
                      icon: ClipboardCheck,
                      label: "Đăng ký Đội hình Giải đấu",
                      sublabel: simState?.registration?.deadline
                        ? `Hạn kế tiếp: ${formatIsoDateVi(simState.registration.deadline)}`
                        : "Tự dừng an toàn nếu vi phạm quy định giải",
                      value: config.registrationPolicy,
                      livePill: simState?.registration?.windowOpen ? "Đang mở" : undefined,
                      options: [
                        { value: "auto_select", label: "Trợ lý chọn" },
                        { value: "pause", label: "Tạm dừng" },
                      ],
                      onChange: (v) => updateConfig({ registrationPolicy: v }),
                    })}

                    {renderSegmentedPolicy({
                      icon: Trophy,
                      label: "Bốc thăm Cúp Live",
                      sublabel: "Bỏ qua chờ đợi từng lá thăm",
                      value: config.cupDrawPolicy,
                      options: [
                        { value: "draw_all", label: "Tự bốc hết" },
                        { value: "pause", label: "Tạm dừng" },
                      ],
                      onChange: (v) => updateConfig({ cupDrawPolicy: v }),
                    })}

                    {renderSegmentedPolicy({
                      icon: UserCheck,
                      label: "Cố vấn Ban huấn luyện",
                      sublabel: "Đề xuất chiến thuật & tập luyện định kỳ",
                      value: config.advicePolicy,
                      options: [
                        { value: "acknowledge", label: "Xác nhận" },
                        { value: "apply_all", label: "Áp dụng hết" },
                        { value: "ignore", label: "Bỏ qua" },
                      ],
                      onChange: (v) => updateConfig({ advicePolicy: v }),
                    })}

                    {renderSegmentedPolicy({
                      icon: ShieldCheck,
                      label: "Đề nghị Chuyển nhượng",
                      sublabel: "Lời hỏi mua / mượn cầu thủ gửi đến CLB",
                      value: config.transferOfferPolicy,
                      options: [
                        { value: "pause", label: "Tạm dừng" },
                        { value: "delay_week", label: "Hoãn 1 tuần" },
                        { value: "reject_all", label: "Từ chối hết" },
                      ],
                      onChange: (v) => updateConfig({ transferOfferPolicy: v }),
                    })}

                    {renderSegmentedPolicy({
                      icon: Users,
                      label: "Hợp đồng sắp hết hạn",
                      sublabel: "Nhắc nhở cầu thủ sắp hết hợp đồng",
                      value: config.expiringContractPolicy,
                      options: [
                        { value: "ignore", label: "Bỏ qua" },
                        { value: "dof_negotiate", label: "Giao DoF" },
                        { value: "pause", label: "Tạm dừng" },
                      ],
                      onChange: (v) => updateConfig({ expiringContractPolicy: v }),
                    })}

                    {renderSegmentedPolicy({
                      icon: Crown,
                      label: "Chọn Đội trưởng & Đội phó",
                      sublabel: "Sự kiện đầu mùa giải",
                      value: config.captainPolicy,
                      options: [
                        { value: "quick_pick", label: "Trợ lý chọn" },
                        { value: "pause", label: "Tạm dừng" },
                      ],
                      onChange: (v) => updateConfig({ captainPolicy: v }),
                    })}

                    {renderSegmentedPolicy({
                      icon: Sparkles,
                      label: "Thưởng tập thể đầu mùa",
                      sublabel: "Mức thưởng giải đấu & cúp",
                      value: config.bonusPolicy,
                      options: [
                        { value: "normal", label: "Thường" },
                        { value: "high", label: "Cao" },
                        { value: "low", label: "Thấp" },
                        { value: "pause", label: "Dừng" },
                      ],
                      onChange: (v) => updateConfig({ bonusPolicy: v }),
                    })}
                  </div>

                  {/* Unknown Must-Respond / Complex Conversation Fallback */}
                  <div className="surface-well rounded-xl p-3 space-y-2">
                    <div className="text-[11.5px] font-bold ink-primary flex items-center gap-1.5">
                      <ShieldAlert className={`w-3.5 h-3.5 ${toneIconClass("amber")}`} />
                      <span>Khi gặp mục yêu cầu phản hồi lạ hoặc hội thoại phức tạp</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => updateConfig({ unknownTaskFallback: "pause" })}
                        className={`rounded-xl p-2.5 text-left cursor-pointer transition ${
                          config.unknownTaskFallback === "pause"
                            ? "bg-accent-soft shadow-sm"
                            : "surface-card hover:bg-[var(--bg-elevated)]"
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              config.unknownTaskFallback === "pause"
                                ? "bg-accent"
                                : dark
                                ? "bg-white/20"
                                : "bg-black/15"
                            }`}
                          />
                          <span
                            className={`text-[12px] font-bold ${
                              config.unknownTaskFallback === "pause" ? "text-accent" : "ink-primary"
                            }`}
                          >
                            An toàn — Tạm dừng & Báo tôi
                          </span>
                        </div>
                        <div className="text-[10.5px] ink-muted mt-0.5 pl-3.5">
                          Hiện đúng tên sự kiện trên Studio để bạn tự trả lời trong FM27 rồi chạy tiếp.
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => updateConfig({ unknownTaskFallback: "holiday_1day" })}
                        className={`rounded-xl p-2.5 text-left cursor-pointer transition ${
                          config.unknownTaskFallback === "holiday_1day"
                            ? dark
                              ? "bg-violet-500/22 shadow-sm"
                              : "bg-violet-500/16 shadow-sm"
                            : "surface-card hover:bg-[var(--bg-elevated)]"
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              config.unknownTaskFallback === "holiday_1day"
                                ? "bg-violet-500"
                                : dark
                                ? "bg-white/20"
                                : "bg-black/15"
                            }`}
                          />
                          <span
                            className={`text-[12px] font-bold ${
                              config.unknownTaskFallback === "holiday_1day"
                                ? toneIconClass("violet")
                                : "ink-primary"
                            }`}
                          >
                            Xuyên suốt — Holiday 1 ngày vượt rào
                          </span>
                        </div>
                        <div className="text-[10.5px] ink-muted mt-0.5 pl-3.5">
                          Tự bật Holiday 1 ngày (giữ chiến thuật & đội hình) để nhân FM27 vượt qua rồi chạy tiếp.
                        </div>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {renderToggleRow({
                      label: "Tự đóng màn hình thông báo bắt buộc",
                      desc: "Tự tắt các màn hình Hub / Tin tức chắn nút Qua ngày.",
                      checked: config.dismissForcedScreens,
                      onChange: (v) => updateConfig({ dismissForcedScreens: v }),
                    })}
                    {renderToggleRow({
                      label: "Tự đánh dấu đã đọc Hộp thư",
                      desc: "Giữ hộp thư Portal gọn gàng trong quá trình chạy dài ngày.",
                      checked: config.markInboxRead,
                      onChange: (v) => updateConfig({ markInboxRead: v }),
                      accent: "sky",
                    })}
                  </div>
                </div>
              )}

              {/* TAB 3: SMART STOP TRIGGERS */}
              {deckTab === "triggers" && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {renderToggleRow({
                      label: "Dừng trước Trận đấu lớn (Big Match)",
                      desc: "Tự đấu nhanh các trận nhỏ, nhưng dừng ngay trước Cúp C1, Chung kết hoặc đại chiến Top Club.",
                      checked: config.stopBeforeBigMatch,
                      onChange: (v) => updateConfig({ stopBeforeBigMatch: v }),
                      accent: "amber",
                      badge: "Thông minh",
                    })}
                    {renderToggleRow({
                      label: "Dừng khi có Đề nghị Chuyển nhượng",
                      desc: "Ngăn việc bỏ lỡ các lời hỏi mua trụ cột quan trọng trong kỳ chuyển nhượng.",
                      checked: config.stopOnTransferOffer,
                      onChange: (v) => updateConfig({ stopOnTransferOffer: v }),
                      accent: "sky",
                    })}
                    {renderToggleRow({
                      label: "Dừng ngày Youth Intake (Lò đào tạo)",
                      desc: "Dừng ngay khi ứng viên trẻ ra mắt để bạn soi PA thật bằng RAM Turbo.",
                      checked: config.stopOnYouthIntake,
                      onChange: (v) => updateConfig({ stopOnYouthIntake: v }),
                      accent: "emerald",
                    })}
                    {renderToggleRow({
                      label: "Dừng khi xuất hiện Bước ngoặt (Pivotal)",
                      desc: "Dừng ngay khi có tình huống phòng thay đồ hoặc cảnh báo quan trọng.",
                      checked: config.stopOnPivotalMoment,
                      onChange: (v) => updateConfig({ stopOnPivotalMoment: v }),
                      accent: "rose",
                    })}
                  </div>

                  {/* Key Player Injury Guard */}
                  <div className="surface-well rounded-xl p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[12px] font-semibold ink-primary">
                          Cảnh báo Trụ cột Chấn thương mới
                        </div>
                        <div className="text-[10.5px] ink-muted">
                          Soi RAM trực tiếp mỗi ngày — chỉ báo khi xuất hiện ca chấn thương mới đạt ngưỡng CA
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] ink-muted">CA ≥</span>
                        <input
                          type="number"
                          min={80}
                          max={200}
                          value={config.keyPlayerMinCa}
                          onChange={(e) =>
                            updateConfig({
                              keyPlayerMinCa: Math.max(80, Math.min(200, Number(e.target.value) || 140)),
                            })
                          }
                          className="w-16 h-7.5 px-2 rounded-lg surface-card text-[12px] font-bold font-mono-code tabular-nums ink-primary outline-none"
                        />
                      </div>
                    </div>
                    {renderToggleRow({
                      label: `Dừng nếu trụ cột CA ≥ ${config.keyPlayerMinCa} chấn thương`,
                      desc: "Giúp bạn kịp thời điều chỉnh đội hình hoặc xoay tua.",
                      checked: config.stopOnKeyInjury,
                      onChange: (v) => updateConfig({ stopOnKeyInjury: v }),
                      accent: "rose",
                    })}
                  </div>

                  {/* Losing Streak Guard */}
                  <div className="surface-well rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 min-w-0">
                      <TrendingDown className={`w-4 h-4 shrink-0 ${toneIconClass("rose")}`} />
                      <div className="min-w-0">
                        <div className="text-[12px] font-semibold ink-primary">
                          Dừng khi thua liên tiếp (Chuỗi phong độ xấu)
                        </div>
                        <div className="text-[10.5px] ink-muted">
                          Tự động tạm dừng Auto-Pilot nếu đội nhà thua liền N trận gần nhất
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      {[0, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => updateConfig({ stopOnLosingStreak: n })}
                          className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer transition ${
                            config.stopOnLosingStreak === n
                              ? n > 0
                                ? "bg-rose-500 text-white shadow-sm"
                                : "bg-accent text-[var(--accent-fg)] shadow-sm"
                              : "surface-card ink-secondary hover:ink-primary"
                          }`}
                        >
                          {n === 0 ? "Tắt" : `${n} trận`}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 4: PRE-MATCH STUDIO BUFFS & SPEED/SAFETY */}
              {deckTab === "buffs" && (
                <div className="space-y-3.5">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className={`text-[11px] font-bold uppercase tracking-wider flex items-center gap-1.5 ${toneIconClass("amber")}`}>
                        <HeartPulse className="w-3.5 h-3.5" />
                        <span>Buffs trước trận (Tùy chọn — Mặc định TẮT)</span>
                      </div>
                      <span className="text-[10.5px] ink-muted">Chỉ kích hoạt ngay trước khi Đấu nhanh</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {renderToggleRow({
                        label: "Tự chữa chấn thương cả đội (Auto-Heal)",
                        desc: "Xóa chấn thương cho toàn đội trước giờ bóng lăn.",
                        checked: config.buffHealTeam,
                        onChange: (v) => updateConfig({ buffHealTeam: v }),
                        accent: "amber",
                      })}
                      {renderToggleRow({
                        label: "Tự hồi thể lực & độ bén 100% (RAM Turbo)",
                        desc: "Đẩy Thể lực 100%, Độ sắc bén 100%, Mệt mỏi 0 trong <5ms.",
                        checked: config.buffMaxFitness,
                        onChange: (v) => updateConfig({ buffMaxFitness: v }),
                        accent: "amber",
                      })}
                      {renderToggleRow({
                        label: "Tự xóa thẻ phạt / treo giò (No Bans)",
                        desc: "Gỡ án cấm thi đấu của đội trước trận.",
                        checked: config.buffRemoveBans,
                        onChange: (v) => updateConfig({ buffRemoveBans: v }),
                        accent: "amber",
                      })}
                      {renderToggleRow({
                        label: "Tự kéo Tinh thần tối đa (Max Morale)",
                        desc: "Giữ tinh thần cả đội luôn ở mức cao nhất.",
                        checked: config.buffMaxMorale,
                        onChange: (v) => updateConfig({ buffMaxMorale: v }),
                        accent: "amber",
                      })}
                    </div>
                    {config.buffMaxFitness &&
                      renderToggleRow({
                        label: "Chỉ hồi thể lực khi lịch thi đấu dày (≤ 3 ngày/trận)",
                        desc: "Giữ tính chân thực — chỉ hỗ trợ hồi sức ở những tuần đá 2–3 trận liên tiếp.",
                        checked: config.buffOnlyCongested,
                        onChange: (v) => updateConfig({ buffOnlyCongested: v }),
                        accent: "sky",
                      })}
                  </div>

                  <div className="space-y-2 pt-1">
                    <div className="text-[11px] font-bold uppercase tracking-wider ink-muted flex items-center gap-1.5">
                      <Gauge className={`w-3.5 h-3.5 ${toneIconClass("violet")}`} />
                      <span>Tăng tốc Mô phỏng & Lưu Checkpoint An toàn</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {renderToggleRow({
                        label: "Turbo Detail Level (Tốc độ 2–4×)",
                        desc: "Tự hạ mức chi tiết CLB & ĐTQG xuống Tối thiểu lúc sim và tự trả về mức cũ khi dừng.",
                        checked: config.turboDetailLevels,
                        onChange: (v) => updateConfig({ turboDetailLevels: v }),
                        accent: "violet",
                        badge: "Siêu nhanh",
                      })}
                      {renderToggleRow({
                        label: "Auto-Save Checkpoint trước khi chạy",
                        desc: "Tự động lưu game FM27 trước khi bắt đầu Auto-Sim để luôn có điểm quay lại an toàn.",
                        checked: config.autoSaveBeforeStart,
                        onChange: (v) => updateConfig({ autoSaveBeforeStart: v }),
                        accent: "emerald",
                      })}
                    </div>
                    <div className="surface-well rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Save className={`w-3.5 h-3.5 ${toneIconClass("emerald")}`} />
                        <span className="text-[12px] font-semibold ink-primary">
                          Tự lưu định kỳ sau mỗi N trận:
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        {[0, 3, 5, 10].map((n) => (
                          <button
                            key={n}
                            type="button"
                            onClick={() => updateConfig({ autoSaveEveryMatches: n })}
                            className={`h-7 px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                              config.autoSaveEveryMatches === n
                                ? "bg-accent text-[var(--accent-fg)] shadow-sm"
                                : "surface-card ink-secondary hover:ink-primary"
                            }`}
                          >
                            {n === 0 ? "Tắt" : `${n} trận`}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* RIGHT COLUMN (5/12): Live Sim Timeline + 1-Click Cockpit Utilities */}
        <div className="xl:col-span-5 space-y-4">
          {/* 1. Live Simulation Timeline */}
          <div className="surface-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-accent" />
                <div className="text-[13px] font-bold ink-primary">
                  Nhật ký Tự động trực tiếp
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="px-2 py-0.5 rounded-full surface-well text-[10.5px] font-mono-code font-semibold ink-secondary tabular-nums">
                  {logsReversed.length} sự kiện
                </span>
                {logsReversed.length > 0 && (
                  <button
                    type="button"
                    disabled={!connected || busyKey !== null}
                    onClick={() =>
                      void runAction(
                        "clear_logs",
                        () => bridgeApi.simClearLogs(),
                        "Đã xóa nhật ký Auto-Sim"
                      )
                    }
                    className="btn-tonal h-6 px-2 rounded-lg text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-45"
                    title="Xóa danh sách nhật ký hiện tại"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Xóa</span>
                  </button>
                )}
              </div>
            </div>

            {autoPilot?.stopReason && !isRunning && (
              <div className="rounded-xl p-2.5 surface-well flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 text-accent shrink-0 mt-0.5" />
                <div className="text-[11.5px] ink-primary leading-snug">
                  <span className="font-bold">Lần chạy gần nhất: </span>
                  <span className="ink-secondary">{autoPilot.stopReason}</span>
                </div>
              </div>
            )}

            <div className="max-h-[260px] overflow-y-auto space-y-1.5 pr-1">
              {logsReversed.length === 0 ? (
                <div className="surface-well rounded-xl p-5 text-center space-y-1">
                  <div className="text-[12px] font-semibold ink-secondary">
                    Chưa có nhật ký chạy trong phiên này
                  </div>
                  <div className="text-[11px] ink-muted">
                    Bấm <strong>Qua ngày</strong>, <strong>Đấu nhanh</strong> hoặc <strong>Khởi chạy Auto-Pilot</strong> để theo dõi tiến trình theo thời gian thực tại đây.
                  </div>
                </div>
              ) : (
                logsReversed.map((log) => {
                  const badgeTone =
                    log.kind === "match"
                      ? "emerald"
                      : log.kind === "task"
                      ? "sky"
                      : log.kind === "buff"
                      ? "violet"
                      : log.kind === "warn"
                      ? "amber"
                      : log.kind === "stop" || log.kind === "error"
                      ? "rose"
                      : "sky";
                  return (
                    <div
                      key={log.seq}
                      className="surface-well rounded-xl px-2.5 py-2 flex items-start gap-2.5"
                    >
                      <span
                        className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${dotClass(badgeTone)}`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11.5px] font-bold ink-primary truncate">
                            {log.title}
                          </span>
                          <span className="text-[10px] font-mono-code ink-muted shrink-0 tabular-nums">
                            {log.gameDate && log.gameDate !== "1900-01-01"
                              ? formatIsoDateVi(log.gameDate)
                              : log.time}
                          </span>
                        </div>
                        {log.detail && (
                          <div className="text-[10.5px] ink-muted leading-snug mt-0.5 break-words">
                            {log.detail}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* 2. Quick 1-Click Task Resolvers */}
          <div className="surface-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-accent" />
                <div className="text-[13px] font-bold ink-primary">
                  Xử lý nhanh 1 chạm (Không cần bật Auto-Pilot)
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ["press_conference", "assistant", "Gửi Trợ lý Họp báo", Megaphone],
                  ["squad_numbers", "auto_number", "Tự đánh Số áo", Hash],
                  ["squad_registration", "auto_select", "Trợ lý Đăng ký giải", ClipboardCheck],
                  ["cup_draw", "draw_all", "Bốc thăm hết Cúp", Trophy],
                  ["team_talk", "hand_over", "Giao Team Talk BHL", Users],
                  ["advice", "apply_all", "Áp dụng hết Cố vấn", UserCheck],
                ] as Array<[string, string, string, React.ElementType]>
              ).map(([kind, policy, label, Icon]) => (
                <button
                  key={kind}
                  type="button"
                  disabled={disabledWrites}
                  onClick={() =>
                    void runAction(
                      `quick_${kind}`,
                      () =>
                        bridgeApi.simResolveTask({
                          kind,
                          policy,
                          continueState: simState?.continueState,
                        }),
                      label
                    )
                  }
                  className="btn-tonal h-9 px-2.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
                >
                  {busyKey === `quick_${kind}` ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
                  ) : (
                    <Icon className="w-3.5 h-3.5 text-accent shrink-0" />
                  )}
                  <span className="truncate">{label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* 3. Turbo Detail Level & 1-Click Delegation */}
          <div className="surface-card rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <Sliders className={`w-4 h-4 ${toneIconClass("violet")}`} />
                <div className="text-[13px] font-bold ink-primary">
                  Tăng tốc Detail Level & Ủy quyền BHL
                </div>
              </div>
              {simState?.detailLevels && (
                <span className="px-2 py-0.5 rounded-full surface-well text-[10px] font-semibold ink-secondary">
                  CLB: {simState.detailLevels.clubLabel || `#${simState.detailLevels.club}`} · ĐTQG:{" "}
                  {simState.detailLevels.intlLabel || `#${simState.detailLevels.intl}`}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={disabledWrites}
                onClick={() =>
                  void runAction(
                    "detail_turbo",
                    () => bridgeApi.simDetailLevels({ mode: "turbo" }),
                    "Bật Turbo Detail Level (Tối thiểu)"
                  )
                }
                className={`h-8.5 px-2.5 rounded-xl text-[11.5px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 transition ${
                  simState?.detailLevels?.turboActive
                    ? "bg-violet-500 text-white shadow-sm"
                    : tonePillClass("violet")
                }`}
              >
                <Gauge className="w-3.5 h-3.5" />
                <span>Hạ Tối thiểu (Turbo)</span>
              </button>
              <button
                type="button"
                disabled={disabledWrites}
                onClick={() =>
                  void runAction(
                    "detail_restore",
                    () => bridgeApi.simDetailLevels({ mode: "restore" }),
                    "Khôi phục Detail Level"
                  )
                }
                className="btn-tonal h-8.5 px-2.5 rounded-xl text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Khôi phục Mặc định</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                disabled={disabledWrites}
                onClick={() =>
                  void runAction(
                    "resp_delegate",
                    () => bridgeApi.simResponsibilities("delegate_all"),
                    "Đã ủy quyền việc vặt cho BHL"
                  )
                }
                className="btn-tonal h-8.5 px-2 rounded-xl text-[11px] font-semibold cursor-pointer disabled:opacity-45 truncate"
                title="Giao nhóm công việc đề xuất cho Trợ lý & Giám đốc thể thao"
              >
                Ủy quyền BHL
              </button>
              <button
                type="button"
                disabled={disabledWrites}
                onClick={() =>
                  void runAction(
                    "resp_take",
                    () => bridgeApi.simResponsibilities("take_control_all"),
                    "Đã thu hồi toàn quyền điều hành"
                  )
                }
                className="btn-tonal h-8.5 px-2 rounded-xl text-[11px] font-semibold cursor-pointer disabled:opacity-45 truncate"
                title="Tự nắm quyền trở lại"
              >
                Thu hồi quyền
              </button>
              <button
                type="button"
                disabled={disabledWrites}
                onClick={() =>
                  void runAction(
                    "resp_train",
                    () => bridgeApi.simResponsibilities("assign_training_staff"),
                    "BHL tự phân công Tập luyện"
                  )
                }
                className="btn-tonal h-8.5 px-2 rounded-xl text-[11px] font-semibold cursor-pointer disabled:opacity-45 truncate"
                title="Nhờ Trợ lý tự phân công HLV & bài tập cá nhân"
              >
                BHL xếp Tập
              </button>
            </div>
          </div>

          {/* 4. Live Match Assist (when watching a match instead of Instant Result) */}
          <div
            className={`rounded-2xl p-4 space-y-2.5 transition ${
              simState?.isDuringMatch
                ? dark
                  ? "bg-rose-500/12 shadow-sm"
                  : "bg-rose-500/10 shadow-sm"
                : "surface-card"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Radio
                  className={`w-4 h-4 ${
                    simState?.isDuringMatch
                      ? `${toneIconClass("rose")} animate-pulse`
                      : toneIconClass("sky")
                  }`}
                />
                <div className="text-[13px] font-bold ink-primary">
                  Live Match Assist (Xem trận siêu tốc)
                </div>
              </div>
              {simState?.isDuringMatch && (
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${tonePillClass("rose")}`}>
                  LIVE
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {(
                [
                  ["turbo_commentary", "Bình luận ×10"],
                  ["skip_cutscene", "Skip Cutscene"],
                  ["skip_replay", "Skip Replay"],
                  ["hand_over_talk", "Giao Team Talk"],
                  ["dugout_confirm", "Đồng ý Dugout"],
                  ["dugout_dismiss", "Bỏ qua Dugout"],
                  ["match_continue", "Tiếp tục trận"],
                  ["pause_match", "Tạm dừng trận"],
                ] as Array<
                  [
                    | "turbo_commentary"
                    | "skip_cutscene"
                    | "skip_replay"
                    | "hand_over_talk"
                    | "dugout_confirm"
                    | "dugout_dismiss"
                    | "match_continue"
                    | "pause_match",
                    string
                  ]
                >
              ).map(([op, label]) => (
                <button
                  key={op}
                  type="button"
                  disabled={disabledWrites}
                  onClick={() =>
                    void runAction(
                      `lma_${op}`,
                      () => bridgeApi.simLiveMatchAssist(op),
                      label
                    )
                  }
                  className="btn-tonal h-8 px-2 rounded-lg text-[10.5px] font-semibold cursor-pointer disabled:opacity-45 truncate"
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Footer note on Auto-Save / Safety */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] ink-muted">
        <div className="inline-flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-accent" />
          <span>
            Chế độ lưu tự động của FM27:{" "}
            <strong className="ink-secondary">{simState?.autosaveText || "Đang đồng bộ..."}</strong>
          </span>
        </div>
        <div className="inline-flex items-center gap-1.5">
          <Home className="w-3.5 h-3.5" />
          <span>An toàn tuyệt đối: tự dừng khi bật Chỉ đọc, đổi file save hoặc quay về Main Menu.</span>
        </div>
      </div>
    </div>
  );
};
