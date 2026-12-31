import { AlertCircle, ArrowUpRight, CheckCircle2, Download, FolderOpen, Gamepad2, Loader2, RefreshCw, X } from "lucide-react";
import type { BridgeSyncNoticeState } from "../hooks/useBridgeSync";

interface AppUpdateNoticeProps {
  version: string;
  onOpenDetails: () => void;
  onDismiss: () => void;
}

export function AppUpdateNotice({ version, onOpenDetails, onDismiss }: AppUpdateNoticeProps) {
  return (
    <div className="pointer-events-auto motion-safe:[animation:fadeUp_220ms_ease-out_both] surface-modal flex w-[min(360px,calc(100vw-2.5rem))] items-start gap-3 rounded-2xl p-3.5">
      <span className="bg-accent-soft text-accent grid size-9 shrink-0 place-items-center rounded-xl">
        <CheckCircle2 className="size-[18px]" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p role="status" className="text-sm font-bold ink-primary">Bản v{version} đã sẵn sàng</p>
        <p className="mt-0.5 text-xs leading-relaxed ink-secondary">Studio sẽ cập nhật khi bạn đóng ứng dụng.</p>
        <button type="button" onClick={onOpenDetails} className="btn-tonal mt-2.5 inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs">
          Xem chi tiết cập nhật <ArrowUpRight className="size-3.5" aria-hidden="true" />
        </button>
      </div>
      <button type="button" onClick={onDismiss} className="btn-ghost grid size-7 shrink-0 place-items-center rounded-lg" aria-label="Đóng thông báo cập nhật">
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  );
}

interface BridgeSyncNoticeProps {
  notice: BridgeSyncNoticeState;
  canSaveAndQuit: boolean;
  onSaveAndCloseThenSync?: () => void;
  onInstallBepInEx?: () => void;
  onRetrySync: () => void;
  onPickGameFolder: () => void;
  onLaunchGame?: () => void;
  onDismiss: () => void;
}

export function BridgeSyncNotice({
  notice,
  canSaveAndQuit,
  onSaveAndCloseThenSync,
  onInstallBepInEx,
  onRetrySync,
  onPickGameFolder,
  onLaunchGame,
  onDismiss,
}: BridgeSyncNoticeProps) {
  const syncing = notice.kind === "syncing";
  const installingBepInEx = notice.kind === "installing-bepinex";
  const needsBepInEx = notice.kind === "needs-bepinex";
  const bepinexInstalled = notice.kind === "bepinex-installed";
  const waiting = notice.kind === "waiting-game-close";
  const readyLaunch = notice.kind === "synced-ready-launch";
  const isError = notice.kind === "error";
  const saving = waiting && Boolean(notice.saving);
  const busy = syncing || installingBepInEx;
  const Icon =
    busy || saving
      ? Loader2
      : readyLaunch || bepinexInstalled
      ? CheckCircle2
      : needsBepInEx
      ? Download
      : isError
      ? AlertCircle
      : RefreshCw;

  const title = installingBepInEx
    ? "Đang cài BepInEx 6 & Bridge"
    : needsBepInEx
    ? "Chưa cài BepInEx 6 cho FM27"
    : bepinexInstalled
    ? `Đã cài BepInEx 6 & Bridge v${notice.version}`
    : syncing
    ? `Đang cập nhật Bridge DLL v${notice.version}`
    : readyLaunch
    ? `Đã cập nhật Bridge DLL v${notice.version}`
    : isError
    ? "Chưa cập nhật được Bridge DLL"
    : `Cần cập nhật Bridge DLL v${notice.version}`;

  const desc = installingBepInEx
    ? notice.message
    : needsBepInEx
    ? notice.message || (onInstallBepInEx
      ? "Bấm một chạm để tự tải & cài BepInEx 6 (33 MB) kèm FM27StudioBridge.dll vào thư mục FM27."
      : "Cài BepInEx 6 thủ công trong thư mục FM27, sau đó kiểm tra lại.")
    : bepinexInstalled
    ? "Sẵn sàng mở game FM27. Lần đầu khởi động sau khi cài BepInEx có thể mất 30–60 giây để khởi tạo."
    : waiting
    ? saving
      ? "Đang lưu & thoát FM27… App sẽ tự cập nhật Bridge ngay khi game đóng xong."
      : "FM27 đang mở nên chưa thể thay file. Đóng FM27 để app tự động cập nhật Bridge ngay."
    : readyLaunch
    ? "FM27StudioBridge.dll đã đồng bộ với app. Bạn có thể mở lại FM27 ngay."
    : isError
    ? notice.message
    : "";

  return (
    <div className="pointer-events-auto animate-enter surface-modal rounded-[13px] px-3.5 py-2.5 w-[min(372px,calc(100vw-2.5rem))] flex items-start gap-2.5">
      <span className="w-6 h-6 rounded-[7px] flex items-center justify-center shrink-0 mt-0.5 bg-accent-soft text-accent">
        <Icon className={`w-3.5 h-3.5 ${busy || saving ? "animate-spin" : ""}`} aria-hidden="true" />
      </span>
      <div className="flex-1 min-w-0">
        <div role="status">
          <div className="text-[12.5px] font-semibold ink-primary leading-snug">{title}</div>
          {desc && (
            <p className="text-[11.5px] ink-secondary mt-0.5 leading-snug">{desc}</p>
          )}
        </div>
        {installingBepInEx && (
          <div className="flex items-center gap-2 mt-1.5">
            <progress
              className="w-full h-1.5 accent-[var(--accent)]"
              aria-label="Tiến độ cài đặt BepInEx 6"
              max={100}
              value={notice.percent}
            />
            {notice.percent !== undefined && (
              <span className="text-[10.5px] tabular-nums ink-muted">{notice.percent}%</span>
            )}
          </div>
        )}
        {!busy && (
          <div className="flex flex-wrap items-center gap-1.5 mt-2">
            {needsBepInEx && (
              <>
                {onInstallBepInEx ? (
                  <button
                    type="button"
                    className="btn-primary rounded-md px-2.5 py-1 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    onClick={onInstallBepInEx}
                  >
                    <Download className="w-3 h-3" aria-hidden="true" />
                    <span>Cài BepInEx 6 &amp; Bridge</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-primary rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                    onClick={onRetrySync}
                  >
                    Kiểm tra lại
                  </button>
                )}
                <button
                  type="button"
                  className="btn-ghost rounded-md px-2.5 py-1 text-[11px] ink-secondary inline-flex items-center gap-1 cursor-pointer"
                  onClick={onPickGameFolder}
                >
                  <FolderOpen className="w-3 h-3" aria-hidden="true" />
                  <span>Chọn thư mục khác</span>
                </button>
              </>
            )}
            {waiting && onSaveAndCloseThenSync && (
              <button
                type="button"
                disabled={saving}
                className="btn-primary rounded-md px-2.5 py-1 text-[11px] font-semibold disabled:opacity-60 cursor-pointer"
                onClick={onSaveAndCloseThenSync}
              >
                {saving
                  ? "Đang chờ FM27 đóng…"
                  : canSaveAndQuit
                  ? "Lưu & thoát FM27"
                  : "Đóng FM27 & cập nhật"}
              </button>
            )}
            {(readyLaunch || bepinexInstalled) && onLaunchGame && (
              <button
                type="button"
                className="btn-primary rounded-md px-2.5 py-1 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                onClick={() => {
                  onDismiss();
                  onLaunchGame();
                }}
              >
                <Gamepad2 className="w-3 h-3" aria-hidden="true" />
                <span>{bepinexInstalled ? "Mở game FM27" : "Mở lại FM27"}</span>
              </button>
            )}
            {isError && (
              <>
                <button
                  type="button"
                  className="btn-primary rounded-md px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                  onClick={onRetrySync}
                >
                  Thử lại
                </button>
                <button
                  type="button"
                  className="btn-ghost rounded-md px-2.5 py-1 text-[11px] ink-secondary inline-flex items-center gap-1 cursor-pointer"
                  onClick={onPickGameFolder}
                >
                  <FolderOpen className="w-3 h-3" aria-hidden="true" />
                  <span>Chọn thư mục FM27</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>
      {!busy && (
        <button
          type="button"
          onClick={onDismiss}
          className="btn-ghost p-1 rounded-[6px] shrink-0 cursor-pointer"
          aria-label="Đóng thông báo Bridge"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
