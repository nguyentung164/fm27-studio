import React, { useMemo, useState } from "react";
import appLogo from "../assets/logo.png";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  FolderOpen,
  Gamepad2,
  Loader2,
  Lock,
  Minus,
  PenLine,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  X,
  Zap,
} from "lucide-react";
import type {
  BepInExInstallProgress,
  BridgeSyncStatus,
  StatusResponse,
} from "../types";

export interface OnboardingWizardProps {
  open: boolean;
  appVersion: string;
  dark: boolean;
  isWindows: boolean;
  isMac?: boolean;
  isMaximized?: boolean;
  onMinimizeWindow?: () => void;
  onToggleMaximizeWindow?: () => void;
  onCloseWindow?: () => void;
  bridgeStatus: BridgeSyncStatus | null;
  bridgeBusy: boolean;
  installingBepInEx: boolean;
  bepinexProgress: BepInExInstallProgress | null;
  bridgeErrorMessage?: string | null;
  fmProcessRunning: boolean;
  launchingGame: boolean;
  isConnected: boolean;
  isReady: boolean;
  status: StatusResponse | null;
  onRefreshGameDetection: () => Promise<void>;
  onPickGameFolder: () => Promise<void>;
  onInstallBepInEx: (hideConsole: boolean) => Promise<void>;
  onSyncBridgeNow: () => Promise<void>;
  onSaveAndCloseGame: () => Promise<void>;
  onToggleBepInExConsole?: (hide: boolean) => Promise<void>;
  onLaunchGame?: () => void;
  onComplete: (dontShowAgain: boolean) => void;
}

type WizardStep = 0 | 1 | 2 | 3;

function formatSourceLabel(raw?: string): string {
  const s = (raw ?? "").trim().toLowerCase();
  if (!s) return "Tự động phát hiện";
  if (s.includes("custom")) return "Thư mục tự chọn";
  if (s.includes("steam")) return "Steam";
  if (s.includes("epic")) return "Epic Games";
  if (s.includes("xbox") || s.includes("gamepass")) return "Xbox / Game Pass";
  if (s.includes("shortcut")) return "Lối tắt Windows";
  return raw || "Tự động phát hiện";
}

export const OnboardingWizard: React.FC<OnboardingWizardProps> = ({
  open,
  appVersion,
  dark,
  isWindows,
  isMac = false,
  isMaximized = false,
  onMinimizeWindow,
  onToggleMaximizeWindow,
  onCloseWindow,
  bridgeStatus,
  bridgeBusy,
  installingBepInEx,
  bepinexProgress,
  bridgeErrorMessage,
  fmProcessRunning,
  launchingGame,
  isConnected,
  isReady,
  status,
  onRefreshGameDetection,
  onPickGameFolder,
  onInstallBepInEx,
  onSyncBridgeNow,
  onSaveAndCloseGame,
  onToggleBepInExConsole,
  onLaunchGame,
  onComplete,
}) => {
  const [step, setStep] = useState<WizardStep>(0);
  const [scanning, setScanning] = useState(false);
  const [hideConsole, setHideConsole] = useState(true);
  const [consoleUpdating, setConsoleUpdating] = useState(false);
  const [dontShowAgain, setDontShowAgain] = useState(true);

  const gameRoot = bridgeStatus?.gameRoot?.trim() || "";
  const gameFound = Boolean(gameRoot);
  const bepinexInstalled = Boolean(bridgeStatus?.bepinexInstalled);
  const bridgeUpToDate = Boolean(
    bridgeStatus?.isUpToDate || bridgeStatus?.isAhead
  );
  const bridgeReady = gameFound && bepinexInstalled && bridgeUpToDate;
  const needsBepInEx = gameFound && !bepinexInstalled;
  const needsBridgeSync =
    gameFound && bepinexInstalled && !bridgeUpToDate && !bridgeStatus?.isAhead;

  const progressStage = bepinexProgress?.stage ?? "";
  const installPct = useMemo(() => {
    if (bridgeReady && !installingBepInEx) return 100;
    if (!installingBepInEx) return 0;
    if (typeof bepinexProgress?.percent === "number") {
      if (progressStage === "downloading") {
        return Math.max(4, Math.min(60, Math.round(bepinexProgress.percent * 0.6)));
      }
      return Math.max(0, Math.min(100, bepinexProgress.percent));
    }
    if (progressStage === "verifying") return 72;
    if (progressStage === "syncing_bridge") return 90;
    if (progressStage === "done") return 100;
    return 18;
  }, [bepinexProgress?.percent, bridgeReady, installingBepInEx, progressStage]);

  if (!open) return null;

  const handleAutoScan = async () => {
    if (scanning || bridgeBusy) return;
    setScanning(true);
    try {
      await onRefreshGameDetection();
    } finally {
      setScanning(false);
    }
  };

  const handleToggleConsole = async () => {
    const next = !hideConsole;
    setHideConsole(next);
    if (bepinexInstalled && onToggleBepInExConsole && !consoleUpdating) {
      setConsoleUpdating(true);
      try {
        await onToggleBepInExConsole(next);
      } finally {
        setConsoleUpdating(false);
      }
    }
  };

  const stepItems: Array<{ num: 1 | 2 | 3; title: string; done: boolean }> = [
    { num: 1, title: "Tìm game FM27", done: gameFound && step > 1 },
    { num: 2, title: "Cài BepInEx & Bridge", done: bridgeReady && step > 2 },
    { num: 3, title: "Mở game & Dùng", done: isReady },
  ];

  const instRow1State: "idle" | "active" | "done" =
    bepinexInstalled ||
    progressStage === "verifying" ||
    progressStage === "syncing_bridge" ||
    progressStage === "done"
      ? "done"
      : installingBepInEx
        ? "active"
        : "idle";

  const instRow2State: "idle" | "active" | "done" =
    bepinexInstalled ||
    progressStage === "syncing_bridge" ||
    progressStage === "done"
      ? "done"
      : installingBepInEx && progressStage === "verifying"
        ? "active"
        : "idle";

  const instRow3State: "idle" | "active" | "done" =
    bridgeReady || progressStage === "done"
      ? "done"
      : (installingBepInEx && progressStage === "syncing_bridge") ||
          (bridgeBusy && !installingBepInEx)
        ? "active"
        : "idle";

  const clubInitials = (status?.club?.name || "FM")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("") || "FM";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Hướng dẫn thiết lập FM27 Studio"
      className="fixed inset-0 z-[70] surface-canvas flex flex-col overflow-hidden"
    >
      {/* Minimal Transparent Drag Strip + Native Window Controls Only (Zero Header Bar!) */}
      <div
        data-tauri-drag-region
        className="h-10 shrink-0 w-full flex items-center justify-end px-2.5 select-none"
      >
        {!isMac && (onMinimizeWindow || onToggleMaximizeWindow || onCloseWindow) && (
          <div className="flex items-center gap-1" data-tauri-drag-region="false">
            {onMinimizeWindow && (
              <button
                type="button"
                data-tauri-drag-region="false"
                onClick={onMinimizeWindow}
                className="w-7 h-7 rounded-lg flex items-center justify-center ink-secondary hover:bg-[var(--bg-elevated)] hover:text-[var(--ink-primary)] active:scale-95 transition cursor-pointer"
                title="Thu nhỏ"
                aria-label="Thu nhỏ"
              >
                <Minus className="w-3.5 h-3.5 stroke-[1.75]" />
              </button>
            )}
            {onToggleMaximizeWindow && (
              <button
                type="button"
                data-tauri-drag-region="false"
                onClick={onToggleMaximizeWindow}
                className="w-7 h-7 rounded-lg flex items-center justify-center ink-secondary hover:bg-[var(--bg-elevated)] hover:text-[var(--ink-primary)] active:scale-95 transition cursor-pointer"
                title={isMaximized ? "Khôi phục kích thước" : "Phóng to"}
                aria-label={isMaximized ? "Khôi phục kích thước" : "Phóng to"}
              >
                {isMaximized ? (
                  <Copy className="w-3 h-3 stroke-[1.75]" />
                ) : (
                  <Square className="w-3 h-3 stroke-[1.75]" />
                )}
              </button>
            )}
            {onCloseWindow && (
              <button
                type="button"
                data-tauri-drag-region="false"
                onClick={onCloseWindow}
                className="w-7 h-7 rounded-lg flex items-center justify-center ink-secondary hover:bg-rose-500/85 hover:text-white active:scale-95 transition cursor-pointer"
                title="Đóng"
                aria-label="Đóng"
              >
                <X className="w-3.5 h-3.5 stroke-[1.75]" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Vertically & Horizontally Centered Full-Window Stage */}
      <div className="flex-1 min-h-0 overflow-y-auto flex flex-col">
        <div className="w-full max-w-[780px] mx-auto my-auto px-6 pb-10 pt-2 flex flex-col gap-4 animate-enter">
        {/* Top Context Row */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={appLogo}
              alt="FM27 Studio"
              draggable={false}
              className="w-7 h-7 rounded-lg shrink-0 object-contain shadow-[0_2px_8px_rgba(34,211,107,0.22)] select-none"
            />
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className="text-[14px] font-extrabold ink-primary">
                FM27 Studio
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10.5px] font-mono-code font-bold bg-accent-soft text-accent">
                v{appVersion}
              </span>
              <span className="text-[12px] ink-muted">· Thiết lập lần đầu</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onComplete(dontShowAgain)}
            className="btn-ghost h-8 px-3 rounded-lg text-[12px] font-semibold ink-secondary cursor-pointer inline-flex items-center gap-1"
          >
            <span>Bỏ qua, vào thẳng app</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* 3-Step Progress Stepper (Steps 1..3) */}
        {step >= 1 && (
          <div
            role="tablist"
            aria-label="Các bước thiết lập"
            className="surface-well grid grid-cols-3 gap-1.5 p-1.5 rounded-2xl"
          >
            {stepItems.map((it) => {
              const active = step === it.num;
              return (
                <button
                  key={it.num}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStep(it.num)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-left transition cursor-pointer ${
                    active
                      ? "surface-card ink-primary"
                      : "hover:bg-[var(--bg-elevated)] ink-secondary"
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
                      active
                        ? "bg-accent"
                        : it.done
                          ? "bg-accent-soft text-accent"
                          : "surface-elevated ink-secondary"
                    }`}
                  >
                    {it.done && !active ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      it.num
                    )}
                  </span>
                  <span className="min-w-0 flex flex-col">
                    <span className="text-[9.5px] font-bold uppercase tracking-wider ink-muted leading-tight">
                      Bước {it.num}
                    </span>
                    <span className="text-[12px] font-bold truncate">
                      {it.title}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* ============================================================
            STEP 0: WELCOME & TOOL INFO
            ============================================================ */}
        {step === 0 && (
          <div className="space-y-4 animate-enter">
            <section className="surface-hero rounded-2xl p-6">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full bg-accent-soft text-accent text-[11px] font-bold mb-3">
                    <span className="w-2 h-2 rounded-full bg-[var(--accent)]" />
                    <span>
                      Trợ lý toàn diện cho Football Manager 27 · 100% Tiếng Việt
                    </span>
                  </div>
                  <h1 className="text-[22px] font-extrabold tracking-tight ink-primary leading-tight">
                    Chào mừng đến với FM27 Studio
                  </h1>
                  <p className="text-[13px] ink-secondary mt-2 max-w-[540px] leading-relaxed">
                    Chỉnh sửa thời gian thực, quét Genie Scout 127,000+ nhân sự
                    dưới 1 giây, tối ưu Best XI &amp; Auto-Sim thông minh — thiết
                    lập tự động 100% chỉ trong 3 bước ngắn.
                  </p>
                </div>

                <div
                  aria-hidden="true"
                  className="w-14 h-14 rounded-2xl bg-accent flex flex-col items-center justify-center shrink-0 shadow-lg"
                >
                  <span className="text-[21px] font-black leading-none tracking-tighter">
                    27
                  </span>
                  <span className="text-[8px] font-extrabold uppercase tracking-widest opacity-85 mt-0.5">
                    Studio
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2 mt-4">
                <span className="surface-well px-3 py-1.5 rounded-xl text-[11.5px] font-semibold ink-secondary inline-flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-accent" />
                  Tốc độ RAM Turbo{" "}
                  <strong className="ink-primary font-extrabold">&lt; 1 giây</strong>
                </span>
                <span className="surface-well px-3 py-1.5 rounded-xl text-[11.5px] font-semibold ink-secondary inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-sky-400" />
                  An toàn Save{" "}
                  <strong className="ink-primary font-extrabold">
                    Kho hoàn tác 1 chạm
                  </strong>
                </span>
                <span className="surface-well px-3 py-1.5 rounded-xl text-[11.5px] font-semibold ink-secondary inline-flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                  Chạy cục bộ{" "}
                  <strong className="ink-primary font-extrabold font-mono-code">
                    127.0.0.1
                  </strong>
                </span>
              </div>
            </section>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="surface-card rounded-2xl p-4 flex items-start gap-3">
                <span className="w-9 h-9 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                  <Search className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-[13px] font-bold ink-primary">
                    Genie Scout &amp; Săn Wonderkid
                  </h2>
                  <p className="text-[11.8px] ink-secondary mt-0.5 leading-relaxed">
                    Lọc nhanh 127,000+ cầu thủ, xem CA/PA ẩn, điều khoản giải
                    phóng &amp; cầu thủ sắp hết hợp đồng.
                  </p>
                </div>
              </div>

              <div className="surface-card rounded-2xl p-4 flex items-start gap-3">
                <span
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    dark
                      ? "bg-sky-400/15 text-sky-300"
                      : "bg-sky-500/12 text-sky-600"
                  }`}
                >
                  <PenLine className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-[13px] font-bold ink-primary">
                    Bác sĩ CLB &amp; In-Game Editor
                  </h2>
                  <p className="text-[11.8px] ink-secondary mt-0.5 leading-relaxed">
                    Chữa chấn thương, xóa thẻ phạt, chỉnh chỉ số &amp; ngân sách
                    trực tiếp kèm Kho hoàn tác.
                  </p>
                </div>
              </div>

              <div className="surface-card rounded-2xl p-4 flex items-start gap-3">
                <span
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    dark
                      ? "bg-amber-400/15 text-amber-300"
                      : "bg-amber-500/15 text-amber-700"
                  }`}
                >
                  <Zap className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-[13px] font-bold ink-primary">
                    Tập luyện 1 chạm &amp; Best XI
                  </h2>
                  <p className="text-[11.8px] ink-secondary mt-0.5 leading-relaxed">
                    Khen/nhắc tập luyện hàng loạt không cần Alt+Tab, tự xếp đội
                    hình tối ưu bằng thuật toán.
                  </p>
                </div>
              </div>

              <div className="surface-card rounded-2xl p-4 flex items-start gap-3">
                <span
                  className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                    dark
                      ? "bg-rose-400/15 text-rose-300"
                      : "bg-rose-500/12 text-rose-600"
                  }`}
                >
                  <Bot className="w-4 h-4" />
                </span>
                <div>
                  <h2 className="text-[13px] font-bold ink-primary">
                    Trung tâm Auto-Sim thông minh
                  </h2>
                  <p className="text-[11.8px] ink-secondary mt-0.5 leading-relaxed">
                    Tự chạy ngày, xử lý hộp thư bắt buộc và dừng đúng lúc khi
                    gặp đề nghị chuyển nhượng quan trọng.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <span className="text-[12px] ink-secondary inline-flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 ink-muted" />
                <span>
                  Thiết lập lần đầu:{" "}
                  <strong className="ink-primary">~1–2 phút</strong> (3 bước tự
                  động)
                </span>
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStep(3)}
                  className="btn-tonal h-10 px-4 rounded-xl text-[12.5px] font-bold cursor-pointer"
                >
                  Tôi đã cài sẵn
                </button>
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="btn-primary h-10 px-5 rounded-xl text-[13px] font-bold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <span>Bắt đầu thiết lập</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ============================================================
            STEP 1: DETECT FM27 GAME & PICK FOLDER
            ============================================================ */}
        {step === 1 && (
          <div className="space-y-4 animate-enter">
            <div>
              <h2 className="text-[17px] font-extrabold ink-primary tracking-tight">
                Kiểm tra game Football Manager 27
              </h2>
              <p className="text-[12.5px] ink-secondary mt-0.5">
                FM27 Studio tự động dò thư mục chứa tệp{" "}
                <code className="font-mono-code ink-primary">fm.exe</code> để
                cài cầu nối và đọc sẵn kho ảnh cầu thủ bản quyền.
              </p>
            </div>

            {scanning ? (
              <div className="surface-card rounded-2xl p-4 flex items-start gap-3">
                <span className="w-10 h-10 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center shrink-0">
                  <Loader2 className="w-5 h-5 animate-spin" />
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-[14px] font-bold ink-primary">
                    Đang tự động quét ổ đĩa tìm Football Manager 27…
                  </div>
                  <p className="text-[12px] ink-secondary mt-1">
                    Đang kiểm tra thư viện Steam, Epic Games, Xbox/PC Game Pass
                    và lối tắt Windows…
                  </p>
                </div>
              </div>
            ) : gameFound ? (
              <div className="surface-hero rounded-2xl p-4 flex items-start gap-3">
                <span className="w-10 h-10 rounded-xl bg-accent-soft text-accent flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-5 h-5" />
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center flex-wrap gap-2">
                    <span className="text-[14px] font-extrabold ink-primary">
                      Đã tìm thấy Football Manager 27
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-accent-soft text-accent">
                      {formatSourceLabel(bridgeStatus?.gameSource)}
                    </span>
                  </div>

                  <div className="surface-well mt-2.5 px-3 py-2 rounded-xl font-mono-code text-[11.5px] ink-primary flex items-center justify-between gap-2 break-all">
                    <span>
                      {gameRoot}
                      {isWindows ? "\\fm.exe" : ""}
                    </span>
                    <span className="text-accent font-bold shrink-0">
                      Hợp lệ ✓
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-3">
                    <div className="surface-well rounded-xl px-3 py-2">
                      <div className="text-[10.5px] font-semibold ink-muted">
                        Trạng thái game
                      </div>
                      <div className="mt-0.5 text-[12px] font-bold ink-primary flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            fmProcessRunning ? "bg-amber-400" : "bg-[var(--accent)]"
                          }`}
                        />
                        <span>
                          {fmProcessRunning
                            ? "Đang chạy (cần tắt khi cài)"
                            : "Đang tắt (Sẵn sàng cài)"}
                        </span>
                      </div>
                    </div>

                    <div className="surface-well rounded-xl px-3 py-2">
                      <div className="text-[10.5px] font-semibold ink-muted">
                        BepInEx 6 (IL2CPP)
                      </div>
                      <div className="mt-0.5 text-[12px] font-bold ink-primary flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            bepinexInstalled ? "bg-[var(--accent)]" : "bg-amber-400"
                          }`}
                        />
                        <span>
                          {bepinexInstalled ? "Đã cài đặt" : "Chưa cài (Bước 2)"}
                        </span>
                      </div>
                    </div>

                    <div className="surface-well rounded-xl px-3 py-2">
                      <div className="text-[10.5px] font-semibold ink-muted">
                        FM27StudioBridge.dll
                      </div>
                      <div className="mt-0.5 text-[12px] font-bold ink-primary flex items-center gap-1.5">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            bridgeUpToDate ? "bg-[var(--accent)]" : "bg-amber-400"
                          }`}
                        />
                        <span>
                          {bridgeUpToDate
                            ? `v${bridgeStatus?.installedVersion || appVersion} Khớp bản`
                            : bepinexInstalled
                              ? "Cần đồng bộ (Bước 2)"
                              : "Sẽ cài tự động"}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <div className="surface-card rounded-2xl p-4 flex items-start gap-3">
                <span
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    dark
                      ? "bg-amber-400/15 text-amber-300"
                      : "bg-amber-500/15 text-amber-700"
                  }`}
                >
                  <AlertTriangle className="w-5 h-5" />
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center flex-wrap gap-2">
                    <span className="text-[14px] font-extrabold ink-primary">
                      Chưa tìm thấy thư mục game FM27
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold ${
                        dark
                          ? "bg-amber-400/15 text-amber-300"
                          : "bg-amber-500/15 text-amber-700"
                      }`}
                    >
                      Cần kiểm tra
                    </span>
                  </div>
                  <p className="text-[12px] ink-secondary mt-1.5 leading-relaxed">
                    Nếu bạn cài Football Manager 27 ở ổ đĩa riêng, bấm{" "}
                    <strong className="ink-primary">Chọn thư mục FM27…</strong>{" "}
                    và trỏ tới thư mục chứa{" "}
                    <code className="font-mono-code ink-primary">fm.exe</code>.
                    Nếu máy chưa cài FM27, hãy cài game gốc trước (FM27 Studio
                    chạy kèm game, không bao gồm bộ cài game).
                  </p>
                </div>
              </div>
            )}

            <div className="surface-card rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[12.5px] font-bold ink-primary">
                  Quét lại tự động hoặc chọn thư mục thủ công
                </div>
                <div className="text-[11.5px] ink-secondary mt-0.5">
                  Hỗ trợ Steam, Epic Games, Xbox/PC Game Pass và ổ đĩa tùy chọn.
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={scanning || bridgeBusy}
                  onClick={() => void handleAutoScan()}
                  className="btn-tonal h-9 px-3.5 rounded-xl text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${scanning ? "animate-spin" : ""}`}
                  />
                  <span>Quét tự động</span>
                </button>
                <button
                  type="button"
                  disabled={scanning || bridgeBusy}
                  onClick={() => void onPickGameFolder()}
                  className="btn-primary h-9 px-3.5 rounded-xl text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Chọn thư mục FM27…</span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep(0)}
                className="btn-ghost h-9 px-3 rounded-xl text-[12px] font-semibold ink-secondary cursor-pointer inline-flex items-center gap-1.5"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Giới thiệu</span>
              </button>
              <button
                type="button"
                disabled={!gameFound}
                onClick={() => setStep(2)}
                className="btn-primary h-10 px-5 rounded-xl text-[13px] font-bold cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed"
              >
                <span>Tiếp tục: Cài BepInEx &amp; Bridge</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* ============================================================
            STEP 2: ONE-CLICK INSTALL BEPINEX 6 & BRIDGE DLL
            ============================================================ */}
        {step === 2 && (
          <div className="space-y-4 animate-enter">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[17px] font-extrabold ink-primary tracking-tight">
                  Cài đặt cầu nối tự động (1 chạm)
                </h2>
                <p className="text-[12.5px] ink-secondary mt-0.5">
                  Tự tải bản BepInEx 6 chính thức, xác minh SHA-256 và cài{" "}
                  <code className="font-mono-code ink-primary">
                    FM27StudioBridge.dll
                  </code>{" "}
                  — không sửa đổi tệp gốc của game.
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                  bridgeReady
                    ? "bg-accent-soft text-accent"
                    : installingBepInEx || bridgeBusy
                      ? "bg-sky-500/15 text-sky-400"
                      : "surface-elevated ink-secondary"
                }`}
              >
                {bridgeReady
                  ? "Đã cài xong ✓"
                  : installingBepInEx
                    ? "Đang cài đặt…"
                    : bridgeBusy
                      ? "Đang đồng bộ…"
                      : needsBepInEx
                        ? "Sẵn sàng cài"
                        : "Cần đồng bộ DLL"}
              </span>
            </div>

            {fmProcessRunning && !bridgeReady && (
              <div
                className={`rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                  dark
                    ? "bg-amber-400/12 text-amber-200"
                    : "bg-amber-500/14 text-amber-900"
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
                  <span className="text-[12px] font-semibold">
                    FM27 đang chạy — cần đóng game trước khi cài/cập nhật
                    BepInEx &amp; Bridge.
                  </span>
                </div>
                <button
                  type="button"
                  disabled={bridgeBusy}
                  onClick={() => void onSaveAndCloseGame()}
                  className="btn-tonal h-8 px-3 rounded-lg text-[11.5px] font-bold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Power className="w-3.5 h-3.5" />
                  <span>{isReady ? "Lưu & thoát FM27" : "Đóng FM27"}</span>
                </button>
              </div>
            )}

            {bridgeErrorMessage && !bridgeReady && !installingBepInEx && (
              <div
                className={`rounded-2xl p-3.5 text-[12px] flex items-start gap-2.5 ${
                  dark
                    ? "bg-rose-500/14 text-rose-200"
                    : "bg-rose-500/12 text-rose-800"
                }`}
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                <span>{bridgeErrorMessage}</span>
              </div>
            )}

            <div className="surface-card rounded-2xl p-4 space-y-2.5">
              {(
                [
                  {
                    idx: 1,
                    title: "Tải BepInEx 6.0.0-be.791 & xác minh SHA-256",
                    desc: "Khung nạp plugin Unity IL2CPP x64 chính thức (~18 MB).",
                    state: instRow1State,
                    tag:
                      instRow1State === "done"
                        ? "SHA-256 ✓"
                        : instRow1State === "active"
                          ? "Đang tải…"
                          : "Chờ",
                  },
                  {
                    idx: 2,
                    title: "Giải nén vào thư mục game FM27",
                    desc: gameRoot || "Thư mục cài đặt Football Manager 27",
                    state: instRow2State,
                    tag:
                      instRow2State === "done"
                        ? "Hoàn tất"
                        : instRow2State === "active"
                          ? "Giải nén…"
                          : "Chờ",
                  },
                  {
                    idx: 3,
                    title: `Cài đặt FM27StudioBridge.dll (v${
                      bridgeStatus?.bundledVersion || appVersion
                    })`,
                    desc: "Tự đồng bộ phiên bản đã ký chữ ký số đi kèm FM27 Studio.",
                    state: instRow3State,
                    tag:
                      instRow3State === "done"
                        ? `v${bridgeStatus?.installedVersion || appVersion} ✓`
                        : instRow3State === "active"
                          ? "Đồng bộ…"
                          : "Chờ",
                  },
                ] as const
              ).map((row) => (
                <div
                  key={row.idx}
                  className={`rounded-xl px-3.5 py-2.5 flex items-center gap-3 transition ${
                    row.state === "active" ? "surface-elevated" : "surface-well"
                  }`}
                >
                  <span
                    className={`w-6 h-6 rounded-full text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
                      row.state === "done"
                        ? "bg-accent-soft text-accent"
                        : row.state === "active"
                          ? "bg-sky-500/18 text-sky-400"
                          : "surface-card ink-muted"
                    }`}
                  >
                    {row.state === "done" ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : row.state === "active" ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      row.idx
                    )}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-[12.5px] font-bold ink-primary">
                      {row.title}
                    </div>
                    <div className="text-[11.3px] ink-secondary truncate mt-0.5">
                      {row.desc}
                    </div>
                  </div>
                  <span
                    className={`text-[11px] font-mono-code font-bold shrink-0 ${
                      row.state === "done"
                        ? "text-accent"
                        : row.state === "active"
                          ? "text-sky-400"
                          : "ink-muted"
                    }`}
                  >
                    {row.tag}
                  </span>
                </div>
              ))}

              {(installingBepInEx || bridgeReady) && (
                <div className="pt-1.5 space-y-1.5">
                  <div className="w-full h-2 rounded-full surface-well overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                      style={{ width: `${installPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono-code ink-secondary">
                    <span className="truncate">
                      {installingBepInEx
                        ? bepinexProgress?.message || "Đang cài đặt BepInEx 6…"
                        : "Cài đặt hoàn tất! BepInEx 6 & Bridge DLL đã sẵn sàng."}
                    </span>
                    <span className="text-accent font-bold shrink-0">
                      {installPct}%
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Friendly BepInEx Console Hide Switch */}
            <button
              type="button"
              role="switch"
              aria-checked={hideConsole}
              disabled={installingBepInEx || consoleUpdating}
              onClick={() => void handleToggleConsole()}
              className="w-full surface-card rounded-2xl px-4 py-3 flex items-center justify-between gap-4 text-left cursor-pointer disabled:opacity-60"
            >
              <div>
                <div className="text-[12.5px] font-bold ink-primary">
                  Ẩn cửa sổ dòng lệnh đen (BepInEx Console)
                </div>
                <div className="text-[11.5px] ink-secondary mt-0.5">
                  Khuyên bật cho người mới — tắt khung chữ đen hiện lên mỗi khi
                  mở FM27 (
                  <code className="font-mono-code">Enabled = false</code> trong{" "}
                  <code className="font-mono-code">BepInEx.cfg</code>).
                </div>
              </div>
              <span
                className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 flex items-center ${
                  hideConsole ? "bg-[var(--accent)] justify-end" : "surface-elevated justify-start"
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full shadow-sm ${
                    hideConsole ? "bg-[#04150a]" : "bg-white"
                  }`}
                />
              </span>
            </button>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="button"
                disabled={installingBepInEx}
                onClick={() => setStep(1)}
                className="btn-ghost h-9 px-3 rounded-xl text-[12px] font-semibold ink-secondary cursor-pointer inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Chọn lại thư mục</span>
              </button>

              <div className="flex items-center gap-2">
                {needsBepInEx && (
                  <button
                    type="button"
                    disabled={installingBepInEx || bridgeBusy || fmProcessRunning || !isWindows}
                    onClick={() => void onInstallBepInEx(hideConsole)}
                    className="btn-primary h-10 px-5 rounded-xl text-[13px] font-bold cursor-pointer inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    {installingBepInEx ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Download className="w-4 h-4" />
                    )}
                    <span>
                      {installingBepInEx
                        ? "Đang cài đặt…"
                        : "Cài BepInEx 6 & Bridge (1 chạm)"}
                    </span>
                  </button>
                )}

                {needsBridgeSync && (
                  <button
                    type="button"
                    disabled={bridgeBusy || fmProcessRunning}
                    onClick={() => void onSyncBridgeNow()}
                    className="btn-primary h-10 px-5 rounded-xl text-[13px] font-bold cursor-pointer inline-flex items-center gap-2 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-4 h-4 ${bridgeBusy ? "animate-spin" : ""}`}
                    />
                    <span>Đồng bộ Bridge DLL ngay</span>
                  </button>
                )}

                {bridgeReady && (
                  <button
                    type="button"
                    onClick={() => setStep(3)}
                    className="btn-primary h-10 px-5 rounded-xl text-[13px] font-bold cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <span>Tiếp tục: Mở game FM27</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ============================================================
            STEP 3: LAUNCH FM27, CONNECT LIVE & ENTER APP
            ============================================================ */}
        {step === 3 && (
          <div className="space-y-4 animate-enter">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-[17px] font-extrabold ink-primary tracking-tight">
                  Mở game FM27 &amp; Bắt đầu sử dụng
                </h2>
                <p className="text-[12.5px] ink-secondary mt-0.5">
                  FM27 Studio tự động dò kết nối{" "}
                  <code className="font-mono-code ink-primary">
                    127.0.0.1:27027
                  </code>{" "}
                  ngay khi bạn mở game và nạp file save.
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 ${
                  isReady
                    ? "bg-accent-soft text-accent"
                    : fmProcessRunning || isConnected
                      ? "bg-sky-500/15 text-sky-400"
                      : dark
                        ? "bg-amber-400/15 text-amber-300"
                        : "bg-amber-500/15 text-amber-700"
                }`}
              >
                {isReady
                  ? "● Đã kết nối Live"
                  : fmProcessRunning || isConnected
                    ? "Đang chờ nạp Save…"
                    : "Chờ mở game"}
              </span>
            </div>

            <div className="surface-card rounded-2xl p-4 space-y-2.5">
              {/* Mini-step 1: Launch FM27 */}
              <div
                className={`rounded-xl px-3.5 py-3 flex items-center gap-3 transition ${
                  !fmProcessRunning && !isReady
                    ? "surface-elevated"
                    : "surface-well"
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
                    fmProcessRunning || isReady
                      ? "bg-accent-soft text-accent"
                      : "bg-sky-500/18 text-sky-400"
                  }`}
                >
                  {fmProcessRunning || isReady ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    "1"
                  )}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-[12.5px] font-bold ink-primary">
                    Mở game Football Manager 27
                  </div>
                  <div className="text-[11.3px] ink-secondary mt-0.5">
                    Lần đầu sau khi mới cài BepInEx có thể mất 30–60 giây để
                    khởi tạo — hoàn toàn bình thường.
                  </div>
                </div>
                {onLaunchGame && (
                  <button
                    type="button"
                    disabled={launchingGame}
                    onClick={onLaunchGame}
                    className={`${
                      fmProcessRunning || isReady ? "btn-tonal" : "btn-primary"
                    } h-8 px-3 rounded-lg text-[12px] font-bold cursor-pointer inline-flex items-center gap-1.5 shrink-0`}
                  >
                    {launchingGame ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Gamepad2 className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {launchingGame
                        ? "Đang mở…"
                        : fmProcessRunning
                          ? "Chuyển sang FM27"
                          : "Mở FM27 ngay"}
                    </span>
                  </button>
                )}
              </div>

              {/* Mini-step 2: Load Save */}
              <div
                className={`rounded-xl px-3.5 py-3 flex items-center gap-3 transition ${
                  fmProcessRunning && !isReady
                    ? "surface-elevated"
                    : "surface-well"
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
                    isReady
                      ? "bg-accent-soft text-accent"
                      : fmProcessRunning
                        ? "bg-sky-500/18 text-sky-400"
                        : "surface-card ink-muted"
                  }`}
                >
                  {isReady ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : fmProcessRunning ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    "2"
                  )}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-[12.5px] font-bold ink-primary">
                    Vào hẳn trong file Save của bạn
                  </div>
                  <div className="text-[11.3px] ink-secondary mt-0.5">
                    Chọn <strong>Load Game</strong> hoặc{" "}
                    <strong>Continue Career</strong> (ở ngoài Menu chính game
                    chưa nạp dữ liệu CLB).
                  </div>
                </div>
                <span
                  className={`text-[11px] font-mono-code font-bold shrink-0 ${
                    isReady
                      ? "text-accent"
                      : fmProcessRunning
                        ? "text-sky-400"
                        : "ink-muted"
                  }`}
                >
                  {isReady
                    ? "Đã nạp Save"
                    : fmProcessRunning
                      ? "Đang chờ…"
                      : "Chờ game"}
                </span>
              </div>

              {/* Mini-step 3: Connected Live */}
              <div className="surface-well rounded-xl px-3.5 py-3 flex items-center gap-3">
                <span
                  className={`w-6 h-6 rounded-full text-[11px] font-extrabold flex items-center justify-center shrink-0 ${
                    isReady
                      ? "bg-accent-soft text-accent"
                      : "surface-card ink-muted"
                  }`}
                >
                  {isReady ? <Check className="w-3.5 h-3.5" /> : "3"}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-[12.5px] font-bold ink-primary">
                    Kết nối Live C++ tự động
                  </div>
                  <div className="text-[11.3px] ink-secondary mt-0.5">
                    Chấm xanh{" "}
                    <strong className="ink-primary">
                      Live C++ v{status?.version || appVersion}
                    </strong>{" "}
                    sẽ tự sáng lên mà không cần thao tác thêm.
                  </div>
                </div>
                <span
                  className={`text-[11px] font-mono-code font-bold shrink-0 ${
                    isReady ? "text-accent" : "ink-muted"
                  }`}
                >
                  {isReady ? "Live ✓" : "Chưa kết nối"}
                </span>
              </div>
            </div>

            {isReady && (
              <div className="surface-hero rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-accent font-black text-[13px] flex items-center justify-center shrink-0">
                    {clubInitials}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center flex-wrap gap-2">
                      <strong className="text-[14px] ink-primary truncate">
                        {status?.club?.name || "CLB đang quản lý"}
                      </strong>
                      <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-accent-soft text-accent">
                        ● Live C++ v{status?.version || appVersion}
                      </span>
                    </div>
                    <div className="text-[11.5px] ink-secondary mt-0.5">
                      {status?.manager?.name
                        ? `HLV ${status.manager.name}`
                        : "Đã sẵn sàng đọc dữ liệu"}
                      {status?.ramTurbo?.peopleCount
                        ? ` · ${status.ramTurbo.peopleCount.toLocaleString("vi-VN")} nhân sự sẵn sàng`
                        : ""}
                    </div>
                  </div>
                </div>
                <span className="surface-elevated px-2.5 py-1 rounded-lg font-mono-code text-[11px] font-bold ink-primary inline-flex items-center gap-1">
                  <Sparkles className="w-3 h-3 text-accent" />
                  Ctrl + K tìm nhanh
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <label className="inline-flex items-center gap-2 text-[12px] ink-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={dontShowAgain}
                  onChange={(e) => setDontShowAgain(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[var(--accent)] cursor-pointer"
                />
                <span>Không hiện lại hướng dẫn ở lần mở sau</span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="btn-ghost h-9 px-3 rounded-xl text-[12px] font-semibold ink-secondary cursor-pointer inline-flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Quay lại</span>
                </button>
                <button
                  type="button"
                  onClick={() => onComplete(dontShowAgain)}
                  className="btn-primary h-10 px-5 rounded-xl text-[13px] font-bold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <span>
                    {isReady
                      ? "Vào FM27 Studio ngay"
                      : "Vào FM27 Studio (kết nối sau)"}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
};
