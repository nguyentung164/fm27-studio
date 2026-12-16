import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, Loader2 } from "lucide-react";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  icon?: React.ReactNode;
  secondaryAction?: {
    label: string;
    onClick: () => void;
    tone?: "primary" | "danger" | "tonal";
    disabled?: boolean;
  };
  onConfirm: () => void;
  onCancel: () => void;
}

/** Small modal yes/no confirmation (with optional secondary action). Esc / backdrop click cancels. */
export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  open,
  title,
  message,
  confirmLabel = "Xác nhận",
  cancelLabel = "Hủy",
  danger = false,
  busy = false,
  icon,
  secondaryAction,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const secondaryCls =
    secondaryAction?.tone === "danger"
      ? "bg-rose-500/15 text-rose-400 hover:bg-rose-500/25 font-semibold"
      : secondaryAction?.tone === "primary"
      ? "btn-primary font-bold"
      : "btn-tonal font-semibold";

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/55 backdrop-blur-sm animate-enter"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        className="surface-modal rounded-2xl w-full max-w-md overflow-hidden"
      >
        <div className="px-5 pt-5 pb-4 flex gap-3">
          <span
            className={`inline-flex items-center justify-center w-9 h-9 rounded-xl shrink-0 ${
              danger ? "bg-rose-500/15 text-rose-400" : "bg-accent-soft text-accent"
            }`}
          >
            {icon ?? <AlertTriangle className="w-4.5 h-4.5" />}
          </span>
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-bold ink-primary">{title}</h2>
            <div className="text-[12.5px] ink-secondary leading-relaxed">{message}</div>
          </div>
        </div>
        <div className="px-5 py-3 surface-elevated flex flex-wrap justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="btn-ghost h-8 px-3 rounded-lg text-[12px] font-semibold cursor-pointer disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          {secondaryAction && (
            <button
              type="button"
              autoFocus={danger && secondaryAction.tone === "primary"}
              disabled={busy || secondaryAction.disabled}
              onClick={secondaryAction.onClick}
              className={`h-8 px-3 rounded-lg text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${secondaryCls}`}
            >
              {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {secondaryAction.label}
            </button>
          )}
          <button
            type="button"
            autoFocus={!danger}
            disabled={busy}
            onClick={onConfirm}
            className={`h-8 px-3 rounded-lg text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
              danger
                ? "bg-rose-500 text-white hover:bg-rose-600"
                : "btn-primary"
            }`}
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
