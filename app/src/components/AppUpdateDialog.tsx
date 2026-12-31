import { useEffect, useId, useMemo, useRef } from "react";
import {
  AlertCircle, ArrowRight, CalendarDays, ExternalLink, Gamepad2, Loader2,
  RefreshCw, ShieldCheck, Sparkles, X,
} from "lucide-react";
import appIcon from "../../src-tauri/icons/128x128.png";
import type { AppUpdateNoticeState } from "../hooks/useAppUpdater";

interface AppUpdateDialogProps {
  notice: AppUpdateNoticeState;
  fmProcessRunning: boolean;
  onCheck: () => void;
  onInstall: () => void;
  onOpenReleases: () => void;
  onDismiss: () => void;
}

const statusLabels: Record<AppUpdateNoticeState["kind"], string> = {
  checking: "Đang kiểm tra phiên bản mới…",
  "check-error": "Không kiểm tra được bản cập nhật. Hãy thử lại.",
  downloading: "Đang tải bản cập nhật…",
  verifying: "Đang xác minh chữ ký bản cập nhật…",
  ready: "Đã tải và xác minh bản cập nhật",
  installing: "Đang cài đặt và khởi động lại…",
  "download-error": "Không tải hoặc xác minh được bản cập nhật. Hãy thử lại.",
  "install-error": "Không cài được bản cập nhật. Hãy thử lại.",
};

function renderInline(text: string) {
  const labelText = text.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, "$1");
  return labelText.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, index) => {
    if (index % 2 === 0) return part;
    if (part.startsWith("**")) return <strong key={index}>{part.slice(2, -2)}</strong>;
    return <code key={index} className="surface-elevated rounded px-1">{part.slice(1, -1)}</code>;
  });
}

function ReleaseNotes({ notes }: { notes: string }) {
  const lines = notes.replace(/<!--[^]*?-->/g, "").split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const sections: Array<{ kind: "heading" | "paragraph"; text: string } | { kind: "list"; items: string[] }> = [];
  for (const line of lines) {
    const bullet = line.match(/^(?:[-*+•]|\d+\.)\s+(.+)/);
    if (bullet) {
      const previous = sections.at(-1);
      if (previous?.kind === "list") previous.items.push(bullet[1]);
      else sections.push({ kind: "list", items: [bullet[1]] });
    } else if (/^#{1,6}\s+/.test(line)) {
      sections.push({ kind: "heading", text: line.replace(/^#{1,6}\s+/, "") });
    } else {
      sections.push({ kind: "paragraph", text: line });
    }
  }

  if (sections.length === 0) return <p>Xem ghi chú phát hành trên GitHub.</p>;
  return sections.map((section, index) => {
    if (section.kind === "heading") {
      return <h4 key={index} className="pt-2 font-semibold ink-primary first:pt-0">{renderInline(section.text)}</h4>;
    }
    if (section.kind === "list") {
      return (
        <ul key={index} className="list-disc space-y-1.5 pl-5 marker:text-accent">
          {section.items.map((item, itemIndex) => <li key={itemIndex}>{renderInline(item)}</li>)}
        </ul>
      );
    }
    return <p key={index}>{renderInline(section.text)}</p>;
  });
}

export function AppUpdateDialog({
  notice, fmProcessRunning, onCheck, onInstall, onOpenReleases, onDismiss,
}: AppUpdateDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  const statusId = useId();
  const release = "version" in notice ? notice : undefined;
  const timestamp = Date.parse(release?.date ?? "");
  const date = Number.isFinite(timestamp) ? new Date(timestamp).toLocaleDateString("vi-VN") : null;
  const ready = notice.kind === "ready";
  const installing = notice.kind === "installing";
  const installError = notice.kind === "install-error";
  const error = installError || notice.kind === "check-error" || notice.kind === "download-error";
  const downloading = notice.kind === "downloading";
  const percent = downloading ? notice.percent : undefined;
  const Icon = error ? AlertCircle : ready ? ShieldCheck : Loader2;
  const notes = useMemo(() => <ReleaseNotes notes={release?.body ?? ""} />, [release?.body]);
  const releaseLink = (
    <button
      type="button" onClick={onOpenReleases}
      className="btn-ghost inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium"
    >
      GitHub Releases <ExternalLink className="size-3.5" aria-hidden="true" />
    </button>
  );

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    titleRef.current?.focus({ preventScroll: true });
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      aria-describedby={statusId}
      onCancel={(event) => {
        event.preventDefault();
        if (!installing) onDismiss();
      }}
      className="app-update-dialog pointer-events-auto fixed inset-0 m-auto max-h-[calc(100%_-_2rem)] w-[calc(100%_-_2rem)] max-w-[36rem] overflow-y-auto overscroll-contain rounded-3xl border-0 surface-modal ink-primary p-0 backdrop:bg-black/55 backdrop:backdrop-blur-sm"
    >
      <header className="app-update-hero relative px-4 py-5 sm:px-6 sm:py-6">
        <div className="flex min-h-11 items-center gap-3 pr-10 sm:gap-4">
          <img src={appIcon} alt="" width={52} height={52} className="size-11 shrink-0 sm:size-[52px]" />
          <div className="min-w-0">
            <h2 ref={titleRef} id={titleId} tabIndex={-1} className="text-lg leading-tight font-extrabold tracking-tight outline-none sm:text-xl">
              Cập nhật FM27 Studio
            </h2>
            {date && (
              <time dateTime={release?.date} className="mt-1 inline-flex items-center gap-1.5 text-xs ink-secondary">
                <CalendarDays className="size-3.5" aria-hidden="true" />
                Phát hành {date}
              </time>
            )}
          </div>
        </div>
        {release && (
          <div className="mt-4 flex flex-wrap items-center gap-2 sm:pl-[68px]">
            <span className="surface-elevated inline-flex max-w-full items-baseline gap-2 rounded-full px-3 py-1.5 text-xs ink-secondary">
              Hiện tại <span className="font-mono-code break-all font-semibold ink-primary">v{release.currentVersion}</span>
            </span>
            <ArrowRight className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span className="bg-accent-soft inline-flex max-w-full items-baseline gap-2 rounded-full px-3 py-1.5 text-xs ink-primary">
              Bản mới <span className="font-mono-code break-all font-bold">v{release.version}</span>
            </span>
          </div>
        )}
        <button
          type="button" disabled={installing} onClick={onDismiss}
          className="btn-ghost absolute top-4 right-4 grid size-9 place-items-center rounded-xl disabled:opacity-40"
          aria-label="Đóng dialog cập nhật"
        >
          <X className="size-[18px]" aria-hidden="true" />
        </button>
      </header>

      <div className="space-y-3 p-4 sm:space-y-4 sm:px-6 sm:py-5">
        <section
          data-tone={error ? "error" : ready ? "ready" : "working"}
          className="app-update-status space-y-3 rounded-2xl px-3.5 py-3"
        >
          <div className="flex items-center gap-2.5">
            <span className="app-update-status-icon grid size-8 shrink-0 place-items-center rounded-[10px]" aria-hidden="true">
              <Icon className={`size-4 ${error || ready ? "" : "motion-safe:animate-spin"}`} />
            </span>
            <p id={statusId} role="status" className="min-w-0 flex-1 text-[13px] leading-snug font-semibold">
              {statusLabels[notice.kind]}
            </p>
            {percent !== undefined && (
              <span className="font-mono-code shrink-0 text-xs tabular-nums ink-secondary">{percent}%</span>
            )}
          </div>
          {downloading && (
            <progress aria-label="Tiến độ tải bản cập nhật" className="app-update-progress block h-2 w-full" max={100} value={percent} />
          )}
        </section>

        {release && (
          <section className="rounded-2xl bg-[var(--bg-canvas)] px-3.5 pt-2 pb-4 sm:px-4">
            <div className="mb-1 flex flex-wrap items-center justify-between gap-x-2">
              <h3 className="inline-flex min-h-9 items-center gap-2 text-[13px] font-bold">
                <Sparkles className="size-4 text-accent" aria-hidden="true" />
                Điểm mới
              </h3>
              {releaseLink}
            </div>
            <div role="region" tabIndex={0} aria-label="Ghi chú phát hành" className="max-h-48 space-y-2.5 overflow-y-auto break-words px-0.5 pr-2 text-[13px] leading-relaxed ink-secondary sm:max-h-52">
              {notes}
            </div>
          </section>
        )}

        {(ready || installError) && fmProcessRunning && (
          <p className="flex items-start gap-2.5 rounded-xl bg-amber-500/12 px-3.5 py-3 text-xs leading-relaxed ink-primary">
            <Gamepad2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span><strong>FM27 đang chạy.</strong> Lưu game rồi đóng FM27 để Studio có thể đồng bộ Bridge DLL sau khi cập nhật.</span>
          </p>
        )}
      </div>

      {(ready || error || !release) && (
        <footer className="flex flex-wrap items-center gap-2 bg-[var(--bg-canvas)] px-4 py-3.5 sm:px-6">
          {!release && releaseLink}
          {(ready || error) && (
            <div className="ml-auto flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:justify-end">
              {ready && (
                <button type="button" onClick={onDismiss} className="btn-tonal min-h-10 rounded-xl px-3.5 py-2 text-[13px]">
                  Cài ngầm khi đóng app
                </button>
              )}
              <button
                type="button" onClick={ready || installError ? onInstall : onCheck}
                className="btn-primary inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-[13px]"
              >
                <RefreshCw className="size-4 shrink-0" aria-hidden="true" />
                {ready ? "Khởi động lại & cập nhật ngay" : "Thử lại"}
              </button>
            </div>
          )}
        </footer>
      )}
    </dialog>
  );
}
