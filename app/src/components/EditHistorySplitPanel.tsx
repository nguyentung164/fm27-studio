import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  Check,
  CheckCircle2,
  Clock,
  History,
  Loader2,
  RotateCcw,
  Save,
  X,
} from "lucide-react";
import type { FieldItem, VaultRecord } from "../types";
import { formatFieldDisplay, formatRelativeTime } from "../utils/text";

export interface AppliedEditEntry {
  id: string;
  refKey: string;
  entityName: string;
  fieldId?: string;
  stableKey?: string;
  fieldName: string;
  oldDisplay: string;
  newDisplay: string;
  oldValue: string;
  timestamp?: string;
}

export interface PendingEditEntry {
  fieldId: string;
  fieldName: string;
  oldDisplay: string;
  newDisplay: string;
}

export interface EditHistorySplitPanelProps {
  appliedEntries: readonly AppliedEditEntry[];
  pendingEntries: readonly PendingEditEntry[];
  onUndoApplied: (entry: AppliedEditEntry) => Promise<void> | void;
  onDiscardPending: (fieldId: string) => void;
  onApplyAllPending?: () => Promise<void> | void;
  onDiscardAllPending?: () => void;
  /** Optional externally controlled ID of the applied entry currently being undone */
  undoingId?: string | null;
  /** Optional externally controlled applying state for pending batch */
  applying?: boolean;
  /** Render inline (default), centered modal, or right-side slide-over drawer */
  mode?: "inline" | "modal" | "drawer";
  /** Controls visibility when `mode` is `"modal"` or `"drawer"` */
  open?: boolean;
  onClose?: () => void;
  /** Optional heading override & active entity name badge */
  title?: string;
  entityName?: string;
  /** Theme flags (auto-detects document html.dark when omitted) */
  dark?: boolean;
  accent?: string;
  className?: string;
}

/**
 * Helper: convert active (non-restored) `VaultRecord`s into `AppliedEditEntry` rows
 * sorted from newest to oldest.
 */
export function vaultRecordsToAppliedEntries(
  records: readonly VaultRecord[]
): AppliedEditEntry[] {
  return records
    .filter((rec) => !rec.restored)
    .slice()
    .sort((a, b) => (b.lastEditedAt || "").localeCompare(a.lastEditedAt || ""))
    .map((rec) => ({
      id: rec.id,
      refKey: rec.entityRefKey,
      entityName: rec.entityName,
      stableKey: `${rec.fieldPath}::${rec.fieldName}`,
      fieldName: rec.fieldName,
      oldDisplay: rec.originalDisplay || rec.originalValue,
      newDisplay: rec.currentDisplay || rec.currentValue,
      oldValue: rec.originalValue,
      timestamp: rec.lastEditedAt,
    }));
}

/**
 * Helper: convert pending editor `drafts` + `FieldItem[]` into `PendingEditEntry` rows
 * using FM27 Studio's `formatFieldDisplay`.
 */
export function draftsToPendingEntries(
  fields: readonly FieldItem[],
  drafts: Readonly<Record<string, string>>,
  currencySymbol = "£",
  dynamicNationMap?: Record<number, string>
): PendingEditEntry[] {
  const fieldById = new Map<string, FieldItem>();
  for (const field of fields) {
    fieldById.set(field.id, field);
  }

  const entries: PendingEditEntry[] = [];
  for (const [fieldId, nextRaw] of Object.entries(drafts)) {
    const field = fieldById.get(fieldId);
    if (!field) continue;
    entries.push({
      fieldId,
      fieldName: field.name,
      oldDisplay: formatFieldDisplay(
        field,
        field.value,
        currencySymbol,
        dynamicNationMap
      ),
      newDisplay: formatFieldDisplay(
        field,
        nextRaw,
        currencySymbol,
        dynamicNationMap
      ),
    });
  }
  return entries;
}

function resolveDark(dark?: boolean): boolean {
  if (typeof dark === "boolean") return dark;
  if (typeof document !== "undefined") {
    return document.documentElement.classList.contains("dark");
  }
  return true;
}

export const EditHistorySplitPanel: React.FC<EditHistorySplitPanelProps> = ({
  appliedEntries,
  pendingEntries,
  onUndoApplied,
  onDiscardPending,
  onApplyAllPending,
  onDiscardAllPending,
  undoingId = null,
  applying = false,
  mode = "inline",
  open = true,
  onClose,
  title = "Lịch sử chỉnh sửa & Chờ ghi",
  entityName,
  dark,
  accent,
  className = "",
}) => {
  const [localUndoingId, setLocalUndoingId] = useState<string | null>(null);
  const [localApplying, setLocalApplying] = useState(false);

  const activeUndoingId = undoingId ?? localUndoingId;
  const isApplying = Boolean(applying || localApplying);
  const isAnyBusy = Boolean(activeUndoingId) || isApplying;
  const isOverlay = mode === "modal" || mode === "drawer";

  useEffect(() => {
    if (!isOverlay || !open || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isAnyBusy) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOverlay, open, onClose, isAnyBusy]);

  if (isOverlay && (!open || typeof document === "undefined")) {
    return null;
  }

  const isDark = resolveDark(dark);
  const pendingCount = pendingEntries.length;
  const appliedCount = appliedEntries.length;

  const handleUndo = async (entry: AppliedEditEntry) => {
    if (isAnyBusy) return;
    setLocalUndoingId(entry.id);
    try {
      await onUndoApplied(entry);
    } finally {
      setLocalUndoingId((cur) => (cur === entry.id ? null : cur));
    }
  };

  const handleApplyAll = async () => {
    if (!onApplyAllPending || isAnyBusy || pendingCount === 0) return;
    setLocalApplying(true);
    try {
      await onApplyAllPending();
    } finally {
      setLocalApplying(false);
    }
  };

  const emeraldText = isDark ? "text-emerald-300" : "text-emerald-700";
  const emeraldBadge = isDark
    ? "bg-emerald-500/18 text-emerald-300"
    : "bg-emerald-500/14 text-emerald-700";
  const emeraldRowTint = isDark
    ? "bg-emerald-500/[0.06] hover:bg-emerald-500/[0.11]"
    : "bg-emerald-500/[0.06] hover:bg-emerald-500/[0.11]";

  const amberText = isDark ? "text-amber-300" : "text-amber-700";
  const amberBadge = isDark
    ? "bg-amber-500/18 text-amber-300"
    : "bg-amber-500/15 text-amber-800";
  const amberRowTint = isDark
    ? "bg-amber-500/[0.07] hover:bg-amber-500/[0.13]"
    : "bg-amber-500/[0.07] hover:bg-amber-500/[0.13]";

  const panelBody = (
    <div
      className={`${
        isOverlay
          ? "flex flex-col flex-1 min-h-0"
          : `surface-card rounded-2xl p-4 flex flex-col gap-3 ${className}`
      }`.trim()}
    >
      {/* Top header + summary strip */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2.5 shrink-0 ${
          isOverlay ? "px-5 pt-4 pb-3" : ""
        }`}
      >
        <div className="min-w-0 flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-accent-soft text-accent shrink-0">
              <History className="w-3.5 h-3.5" />
            </span>
            <h3 className="text-[14px] font-bold tracking-[-0.015em] ink-primary truncate">
              {title}
            </h3>
            {entityName && (
              <span className="px-2 py-0.5 rounded-md surface-well ink-secondary text-[11px] font-semibold truncate max-w-[220px]">
                {entityName}
              </span>
            )}
          </div>

          <div className="text-[12px] ink-secondary tabular-nums flex flex-wrap items-center gap-1.5">
            <span>
              Chờ ghi:{" "}
              <strong
                className={pendingCount > 0 ? amberText : "ink-primary"}
              >
                {pendingCount}
              </strong>
            </span>
            <span className="ink-muted">·</span>
            <span>
              Đã ghi (có thể hoàn tác):{" "}
              <strong
                className={appliedCount > 0 ? emeraldText : "ink-primary"}
              >
                {appliedCount}
              </strong>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {pendingCount > 0 && onApplyAllPending && (
            <button
              type="button"
              disabled={isAnyBusy}
              onClick={() => void handleApplyAll()}
              className="btn-primary h-8 px-3 rounded-lg text-[11.5px] inline-flex items-center gap-1.5 cursor-pointer outline-none disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {isApplying ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Save className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>Áp dụng tất cả</span>
            </button>
          )}

          {pendingCount > 0 && onDiscardAllPending && (
            <button
              type="button"
              disabled={isAnyBusy}
              onClick={onDiscardAllPending}
              className="btn-tonal h-8 px-2.5 rounded-lg text-[11.5px] ink-secondary hover:ink-primary inline-flex items-center gap-1.5 cursor-pointer outline-none disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" />
              <span>Hủy chờ ghi</span>
            </button>
          )}

          {isOverlay && onClose && (
            <button
              type="button"
              disabled={isAnyBusy}
              onClick={onClose}
              aria-label="Đóng bảng lịch sử chỉnh sửa"
              title="Đóng (Esc)"
              className="btn-ghost w-8 h-8 rounded-lg inline-flex items-center justify-center cursor-pointer outline-none disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* 2-Column Split Body */}
      <div
        className={`grid grid-cols-1 md:grid-cols-2 gap-3 min-h-0 ${
          isOverlay ? "flex-1 overflow-hidden px-5 pb-5" : ""
        }`}
      >
        {/* Left Column: Đã ghi — Undo từng dòng */}
        <section
          aria-label="Đã ghi — Undo từng dòng"
          className="surface-well rounded-xl p-3 flex flex-col gap-2 min-h-0"
        >
          <div className="flex items-center justify-between gap-2 shrink-0 px-0.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <CheckCircle2 className={`w-3.5 h-3.5 shrink-0 ${emeraldText}`} />
              <h4 className="text-[12px] font-bold ink-primary truncate">
                Đã ghi — Undo từng dòng
              </h4>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums shrink-0 ${
                appliedCount > 0
                  ? emeraldBadge
                  : "surface-elevated ink-muted"
              }`}
            >
              {appliedCount}
            </span>
          </div>

          <div
            className={`flex flex-col gap-1.5 overflow-y-auto pr-0.5 ${
              isOverlay ? "flex-1 min-h-0" : "max-h-[320px]"
            }`}
          >
            {appliedCount === 0 ? (
              <div className="surface-card rounded-xl py-8 px-4 flex flex-col items-center justify-center text-center gap-1.5">
                <span className="w-8 h-8 rounded-full surface-elevated ink-muted inline-flex items-center justify-center">
                  <History className="w-4 h-4" />
                </span>
                <p className="text-[12px] font-semibold ink-secondary">
                  Chưa có thay đổi nào đã ghi
                </p>
                <p className="text-[11px] ink-muted max-w-[260px]">
                  Các trường sau khi ghi vào game sẽ hiện ở đây để bạn hoàn tác
                  từng dòng.
                </p>
              </div>
            ) : (
              appliedEntries.map((entry) => {
                const isRowBusy = activeUndoingId === entry.id;
                return (
                  <div
                    key={entry.id}
                    className={`rounded-xl px-3 py-2 flex items-center justify-between gap-2.5 transition ${emeraldRowTint}`}
                  >
                    <div className="min-w-0 flex-1">
                      <div
                        className={`text-[12px] leading-snug break-words ${emeraldText}`}
                      >
                        <span className="font-semibold">{entry.fieldName}</span>
                        <span className="opacity-75">: </span>
                        <span className="line-through opacity-70 tabular-nums">
                          {entry.oldDisplay}
                        </span>
                        <span className="mx-1 opacity-75">→</span>
                        <span className="font-bold tabular-nums">
                          {entry.newDisplay}
                        </span>
                      </div>

                      {(entry.entityName || entry.timestamp) && (
                        <div className="mt-0.5 text-[10.5px] ink-muted flex items-center gap-1.5 truncate">
                          {entry.entityName && (
                            <span className="truncate">{entry.entityName}</span>
                          )}
                          {entry.entityName && entry.timestamp && (
                            <span>·</span>
                          )}
                          {entry.timestamp && (
                            <span className="shrink-0 tabular-nums">
                              {formatRelativeTime(entry.timestamp)}
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={isAnyBusy}
                      onClick={() => void handleUndo(entry)}
                      aria-label={`Hoàn tác ${entry.fieldName} về ${entry.oldDisplay}`}
                      title={`Hoàn tác "${entry.fieldName}" về ${entry.oldDisplay}`}
                      className={`w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0 text-[13px] font-bold transition cursor-pointer outline-none disabled:opacity-45 disabled:cursor-not-allowed ${
                        isRowBusy
                          ? emeraldBadge
                          : "btn-tonal ink-primary hover:bg-emerald-500/20"
                      }`}
                    >
                      {isRowBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <span aria-hidden="true">↩</span>
                      )}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Right Column: Chờ ghi — Bỏ từng dòng */}
        <section
          aria-label="Chờ ghi — Bỏ từng dòng"
          className="surface-well rounded-xl p-3 flex flex-col gap-2 min-h-0"
        >
          <div className="flex items-center justify-between gap-2 shrink-0 px-0.5">
            <div className="flex items-center gap-1.5 min-w-0">
              <Clock className={`w-3.5 h-3.5 shrink-0 ${amberText}`} />
              <h4 className="text-[12px] font-bold ink-primary truncate">
                Chờ ghi — Bỏ từng dòng
              </h4>
            </div>
            <span
              className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold tabular-nums shrink-0 ${
                pendingCount > 0
                  ? amberBadge
                  : "surface-elevated ink-muted"
              }`}
            >
              {pendingCount}
            </span>
          </div>

          <div
            className={`flex flex-col gap-1.5 overflow-y-auto pr-0.5 ${
              isOverlay ? "flex-1 min-h-0" : "max-h-[320px]"
            }`}
          >
            {pendingCount === 0 ? (
              <div className="surface-card rounded-xl py-8 px-4 flex flex-col items-center justify-center text-center gap-1.5">
                <span className="w-8 h-8 rounded-full surface-elevated ink-muted inline-flex items-center justify-center">
                  <Check className="w-4 h-4" />
                </span>
                <p className="text-[12px] font-semibold ink-secondary">
                  Không có chỉnh sửa chờ ghi
                </p>
                <p className="text-[11px] ink-muted max-w-[260px]">
                  Mọi thay đổi nháp sẽ xuất hiện tại đây để bạn kiểm tra hoặc bỏ
                  từng dòng trước khi lưu.
                </p>
              </div>
            ) : (
              pendingEntries.map((entry) => (
                <div
                  key={entry.fieldId}
                  className={`rounded-xl px-3 py-2 flex items-center justify-between gap-2.5 transition ${amberRowTint}`}
                >
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-[12px] leading-snug break-words ${amberText}`}
                    >
                      <span className="font-semibold">{entry.fieldName}</span>
                      <span className="opacity-75">: </span>
                      <span className="line-through opacity-70 tabular-nums">
                        {entry.oldDisplay}
                      </span>
                      <span className="mx-1 opacity-75">→</span>
                      <span className="font-bold tabular-nums">
                        {entry.newDisplay}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isApplying}
                    onClick={() => onDiscardPending(entry.fieldId)}
                    aria-label={`Bỏ thay đổi chờ ghi ${entry.fieldName}`}
                    title={`Bỏ thay đổi "${entry.fieldName}"`}
                    className="btn-tonal w-7 h-7 rounded-lg inline-flex items-center justify-center shrink-0 text-[14px] font-bold ink-secondary hover:ink-primary hover:bg-rose-500/18 transition cursor-pointer outline-none disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );

  if (mode === "inline") {
    return panelBody;
  }

  if (mode === "drawer") {
    return createPortal(
      <div
        data-accent={accent}
        className="fixed inset-0 z-[65] bg-black/50 backdrop-blur-sm flex justify-end animate-enter"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget && !isAnyBusy && onClose) {
            onClose();
          }
        }}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className={`surface-modal rounded-l-[22px] w-full max-w-[780px] h-full flex flex-col overflow-hidden ${className}`.trim()}
        >
          {panelBody}
        </div>
      </div>,
      document.body
    );
  }

  return createPortal(
    <div
      data-accent={accent}
      className="fixed inset-0 z-[65] bg-black/58 backdrop-blur-md flex items-center justify-center p-4 animate-enter"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !isAnyBusy && onClose) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`surface-modal rounded-[22px] w-full max-w-[820px] max-h-[82vh] flex flex-col overflow-hidden ${className}`.trim()}
      >
        {panelBody}
      </div>
    </div>,
    document.body
  );
};
