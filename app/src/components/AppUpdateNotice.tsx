import { AlertCircle, Download, Loader2, X } from "lucide-react";
import type { AppUpdateNoticeState } from "../hooks/useAppUpdater";

interface AppUpdateNoticeProps {
  notice: AppUpdateNoticeState;
  onCheck: () => void;
  onInstall: () => void;
  onOpenReleases: () => void;
  onDismiss: () => void;
}

function getUpdateTitle(notice: AppUpdateNoticeState) {
  switch (notice.kind) {
    case "checking": return "Đang kiểm tra bản cập nhật";
    case "check-error": return "Không lấy được thông tin cập nhật";
    case "available": return `Có bản mới v${notice.version}`;
    case "downloading": return `Đang tải bản v${notice.version}`;
    case "installing": return "Đang xác minh và cài bản cập nhật";
  }
}

export function AppUpdateNotice({
  notice, onCheck, onInstall, onOpenReleases, onDismiss,
}: AppUpdateNoticeProps) {
  const available = notice.kind === "available";
  const checkError = notice.kind === "check-error";
  const downloading = notice.kind === "downloading";
  const busy = !available && !checkError;
  const Icon = busy ? Loader2 : checkError || (available && notice.failed) ? AlertCircle : Download;

  return (
    <div className="pointer-events-auto animate-enter surface-modal rounded-[13px] px-3.5 py-2.5 w-[min(360px,calc(100vw-2.5rem))] flex items-start gap-2.5">
      <span className="w-6 h-6 rounded-[7px] flex items-center justify-center shrink-0 mt-0.5 bg-accent-soft text-accent">
        <Icon className={`w-3.5 h-3.5 ${busy ? "animate-spin" : ""}`} aria-hidden="true" />
      </span>
      <div className="flex-1 min-w-0">
        <div role="status">
          <div className="text-[12.5px] font-semibold ink-primary leading-snug">{getUpdateTitle(notice)}</div>
          {available && (
            <p className="text-[11.5px] ink-secondary mt-0.5 leading-snug">
              {notice.failed
                ? "Chưa cài được bản cập nhật. Bạn có thể thử lại hoặc tải bộ cài trên GitHub."
                : "App sẽ khởi động lại sau khi cài. Tải Bridge DLL cùng phiên bản trên GitHub và thay khi FM27 đã tắt."}
            </p>
          )}
          {checkError && (
            <p className="text-[11.5px] ink-secondary mt-0.5 leading-snug">
              Thử lại hoặc xem bản phát hành trên GitHub.
            </p>
          )}
        </div>
        {downloading && (
          <div className="flex items-center gap-2 mt-1.5">
            <progress
              className="w-full h-1.5 accent-[var(--accent)]"
              aria-label="Tiến độ tải bản cập nhật"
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
            <button
              type="button"
              className="btn-primary rounded-md px-2.5 py-1 text-[11px] font-semibold"
              onClick={available ? onInstall : onCheck}
            >
              {available && !notice.failed ? "Cập nhật ngay" : "Thử lại"}
            </button>
            <button
              type="button"
              className="btn-ghost rounded-md px-2.5 py-1 text-[11px] ink-secondary"
              onClick={onOpenReleases}
            >
              Mở GitHub Releases
            </button>
          </div>
        )}
      </div>
      {!busy && (
        <button
          type="button"
          onClick={onDismiss}
          className="btn-ghost p-1 rounded-[6px] shrink-0 cursor-pointer"
          aria-label="Đóng thông báo cập nhật"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
