import React, { useEffect, useState } from "react";
import {
  Activity,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Gamepad2,
  Image as ImageIcon,
  Keyboard,
  LayoutGrid,
  Loader2,
  Moon,
  Palette,
  PictureInPicture2,
  Pin,
  Power,
  Radar,
  Radio,
  RefreshCw,
  Ruler,
  Save,
  Sparkles,
  Sun,
} from "lucide-react";
import type { ThemeAccent } from "../types";
import { ACCENT_THEMES } from "../utils/appHelpers";
import { UnitPrefsPanel, type UnitPrefsPopoverProps } from "./UnitPrefsPopover";

export interface TitlebarMenuProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  containerRef: React.RefObject<HTMLDivElement | null>;
  isMac: boolean;
  instantMode: boolean;
  onToggleInstantMode: () => void;
  hudMode: boolean;
  onToggleHud: () => void;
  scoutOverlayOpen: boolean;
  onToggleScoutOverlay: () => void;
  alwaysOnTop: boolean;
  onTogglePin: () => void;
  diagnosticsWarning: boolean;
  onOpenDiagnostics: () => void;
  onOpenOnboarding?: () => void;
  appUpdate?: {
    version: string;
    readyVersion?: string;
    busyLabel?: string;
    onCheck: () => void;
  };
  onOpenAssets: () => void;
  onOpenShortcuts: () => void;
  dark: boolean;
  onSetDark: (dark: boolean) => void;
  accent: ThemeAccent;
  onSetAccent: (accent: ThemeAccent) => void;
  unitPrefs: UnitPrefsPopoverProps;
  gameConnected?: boolean;
  gameReady?: boolean;
  fmProcessRunning?: boolean;
  onLaunchGame?: () => void;
  onRequestSaveGame?: () => void;
  onRequestQuitGame?: () => void;
}

type View = "main" | "units" | "theme";

/** One titlebar button that holds the less frequent window, mode and display options. */
export const TitlebarMenu: React.FC<TitlebarMenuProps> = ({
  open,
  onOpenChange,
  containerRef,
  isMac,
  instantMode,
  onToggleInstantMode,
  hudMode,
  onToggleHud,
  scoutOverlayOpen,
  onToggleScoutOverlay,
  alwaysOnTop,
  onTogglePin,
  diagnosticsWarning,
  onOpenDiagnostics,
  onOpenOnboarding,
  appUpdate,
  onOpenAssets,
  onOpenShortcuts,
  dark,
  onSetDark,
  accent,
  onSetAccent,
  unitPrefs,
  gameConnected,
  gameReady,
  fmProcessRunning,
  onLaunchGame,
  onRequestSaveGame,
  onRequestQuitGame,
}) => {
  const [view, setView] = useState<View>("main");
  useEffect(() => {
    if (!open) setView("main");
  }, [open]);

  const mod = isMac ? "⌘⇧" : "Ctrl+Shift+";
  const run = (action: () => void) => () => {
    onOpenChange(false);
    action();
  };

  const item = (
    key: string,
    icon: React.ReactNode,
    label: string,
    onClick: () => void,
    extra?: React.ReactNode,
    disabled = false
  ) => (
    <button
      key={key}
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className="w-full h-8 px-2.5 rounded-lg flex items-center gap-2.5 text-left text-[12px] ink-primary btn-ghost cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
    >
      <span className="w-4 flex justify-center ink-secondary shrink-0">{icon}</span>
      <span className="flex-1 truncate">{label}</span>
      {extra}
    </button>
  );
  const hint = (text: string) => <span className="text-[10.5px] font-mono-code ink-muted shrink-0">{text}</span>;
  const state = (on: boolean, onLabel = "Bật", offLabel = "Tắt") => (
    <span className={`text-[10.5px] font-semibold shrink-0 ${on ? "text-accent" : "ink-muted"}`}>{on ? onLabel : offLabel}</span>
  );
  const back = (title: string) => (
    <button
      type="button"
      onClick={() => setView("main")}
      className="w-full h-8 px-1.5 mb-1 rounded-lg flex items-center gap-1.5 text-[12px] font-semibold ink-primary btn-ghost cursor-pointer"
    >
      <ChevronLeft className="w-3.5 h-3.5" />
      {title}
    </button>
  );

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        data-tauri-drag-region="false"
        onClick={() => onOpenChange(!open)}
        className={`relative w-7 h-7 rounded-lg flex items-center justify-center transition cursor-pointer ${
          open ? "bg-accent-soft text-accent" : "btn-ghost"
        }`}
        title="Chế độ ghi, cửa sổ, công cụ & giao diện"
        aria-label="Mở menu tùy chọn"
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <LayoutGrid className="w-3.5 h-3.5" />
        {(diagnosticsWarning || appUpdate?.readyVersion) && !open && (
          <span
            className={`absolute top-1 right-1 w-1.5 h-1.5 rounded-full ${
              appUpdate?.readyVersion ? "bg-emerald-400" : "bg-amber-400"
            }`}
          />
        )}
      </button>

      {open && (
        <div
          role="menu"
          className="animate-enter surface-modal absolute right-0 top-8 z-50 w-[308px] min-w-[296px] rounded-2xl p-2"
        >
          {view === "main" && (
            <div className="space-y-0.5">
              {(onLaunchGame || onRequestSaveGame || onRequestQuitGame) && (
                <>
                  {onLaunchGame && !gameConnected && (
                    item(
                      "launch-game",
                      <Gamepad2 className="w-3.5 h-3.5 text-accent" />,
                      fmProcessRunning ? "Chuyển sang cửa sổ FM27" : "Mở game FM27",
                      run(onLaunchGame)
                    )
                  )}
                  {onRequestSaveGame && gameReady && (
                    item(
                      "save-game",
                      <Save className="w-3.5 h-3.5 text-emerald-400" />,
                      "Lưu game FM27...",
                      run(onRequestSaveGame)
                    )
                  )}
                  {onRequestQuitGame && (gameConnected || fmProcessRunning) && (
                    item(
                      "quit-game",
                      <Power className="w-3.5 h-3.5 text-rose-400" />,
                      "Thoát game FM27...",
                      run(onRequestQuitGame)
                    )
                  )}
                  <div className="my-1 border-t border-[var(--border-subtle,rgba(127,127,127,0.14))]" />
                </>
              )}
              {item(
                "write-mode",
                <Radio className={`w-3.5 h-3.5 ${instantMode ? "text-accent" : ""}`} />,
                "Chế độ ghi",
                onToggleInstantMode,
                state(instantMode, "Ghi tức thì", "Ghi hàng loạt")
              )}
              <div className="my-1 border-t border-[var(--border-subtle,rgba(127,127,127,0.14))]" />
              {item("hud", <PictureInPicture2 className="w-3.5 h-3.5" />, "Matchday HUD", run(onToggleHud), hudMode ? state(true) : hint(`${mod}H`), gameReady === false && !hudMode)}
              {item("scout", <Radar className="w-3.5 h-3.5" />, "Scout Overlay nổi trên FM27", run(onToggleScoutOverlay), scoutOverlayOpen ? state(true) : hint(`${mod}O`), gameReady === false && !scoutOverlayOpen)}
              {item("pin", <Pin className="w-3.5 h-3.5" />, "Ghim cửa sổ trên FM27", onTogglePin, state(alwaysOnTop))}
              <div className="my-1 border-t border-[var(--border-subtle,rgba(127,127,127,0.14))]" />
              <div className={appUpdate ? "surface-well rounded-xl p-1" : undefined}>
                {appUpdate && (
                  <>
                    <div className="flex items-center justify-between gap-2 px-2.5 pt-1 pb-0.5 text-[10px] ink-muted">
                      <span className="font-semibold uppercase tracking-wider">Hệ thống &amp; Chẩn đoán</span>
                      <span className="font-mono-code">v{appUpdate.version}</span>
                    </div>
                    {item(
                      "app-update",
                      appUpdate.busyLabel
                        ? <Loader2 className="w-3.5 h-3.5 text-accent animate-spin" />
                        : appUpdate.readyVersion
                        ? <RefreshCw className="w-3.5 h-3.5 text-accent" />
                        : <Download className="w-3.5 h-3.5 text-accent" />,
                      appUpdate.busyLabel ??
                        (appUpdate.readyVersion
                          ? `Xem bản cập nhật v${appUpdate.readyVersion}`
                          : "Kiểm tra cập nhật"),
                      run(appUpdate.onCheck),
                      appUpdate.readyVersion && !appUpdate.busyLabel
                        ? <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
                        : undefined,
                      Boolean(appUpdate.busyLabel)
                    )}
                  </>
                )}
                {item(
                  "diagnostics",
                  <Activity className="w-3.5 h-3.5" />,
                  "Chẩn đoán kết nối & Bridge",
                  run(onOpenDiagnostics),
                  diagnosticsWarning ? <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" /> : undefined
                )}
                {onOpenOnboarding &&
                  item(
                    "onboarding",
                    <Sparkles className="w-3.5 h-3.5 text-accent" />,
                    "Hướng dẫn thiết lập lần đầu",
                    run(onOpenOnboarding)
                  )}
              </div>
              {item("assets", <ImageIcon className="w-3.5 h-3.5" />, "Kho ảnh FM27 & Facepack", run(onOpenAssets))}
              {item("shortcuts", <Keyboard className="w-3.5 h-3.5" />, "Phím tắt", run(onOpenShortcuts), hint(isMac ? "⌘/" : "Ctrl+/"))}
              <div className="my-1 border-t border-[var(--border-subtle,rgba(127,127,127,0.14))]" />
              {item("units", <Ruler className="w-3.5 h-3.5" />, "Đơn vị hiển thị", () => setView("units"), <ChevronRight className="w-3.5 h-3.5 ink-muted" />)}
              {item("theme", <Palette className="w-3.5 h-3.5" />, "Giao diện & Màu nhấn", () => setView("theme"), <ChevronRight className="w-3.5 h-3.5 ink-muted" />)}
            </div>
          )}

          {view === "units" && (
            <div className="px-1 pb-1">
              {back("Đơn vị hiển thị")}
              <UnitPrefsPanel {...unitPrefs} />
            </div>
          )}

          {view === "theme" && (
            <div className="px-1 pb-1 space-y-3">
              {back("Giao diện & Màu nhấn")}
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider ink-muted">Chế độ hiển thị</div>
                <div className="surface-well grid grid-cols-2 p-1 rounded-xl gap-1">
                  {([
                    [true, "Tối", <Moon key="m" className="w-3.5 h-3.5" />],
                    [false, "Sáng", <Sun key="s" className="w-3.5 h-3.5" />],
                  ] as const).map(([isDark, label, icon]) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => onSetDark(isDark)}
                      className={`h-7 rounded-lg text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        dark === isDark ? "surface-card ink-primary" : "ink-secondary hover:text-[var(--ink-primary)]"
                      }`}
                    >
                      {icon}
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider ink-muted">Màu nhấn Studio</div>
                <div className="grid grid-cols-2 gap-1.5">
                  {ACCENT_THEMES.map((t) => {
                    const selected = accent === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onSetAccent(t.id)}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-left transition cursor-pointer ${
                          selected ? "surface-elevated ink-primary font-semibold" : "btn-ghost ink-secondary"
                        }`}
                      >
                        <span
                          className="w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0"
                          style={{ backgroundColor: t.swatch }}
                        >
                          {selected && <Check className="w-2.5 h-2.5 text-black stroke-[3]" />}
                        </span>
                        <span className="text-[11.5px] truncate">{t.label.split(" ")[1] || t.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
