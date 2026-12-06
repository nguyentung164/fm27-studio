import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  Check,
  Info,
  Loader2,
  Save,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { matchesQuery } from "../utils/text";

export interface ChangeConfirmItem {
  id: string;
  label: string;
  subLabel?: string;
  beforeDisplay: string;
  afterDisplay: string;
  deltaText?: string;
  deltaTone?: "positive" | "negative" | "neutral";
  beforeColorHex?: string;
  afterColorHex?: string;
}

export interface ChangeConfirmRequest {
  eyebrow: string;
  title: string;
  subtitle?: string;
  entityBadge?: string;
  modeBadge?: string;
  confirmLabel?: string;
  note?: string;
  items: ChangeConfirmItem[];
  onConfirm: (selectedIds: string[]) => Promise<void>;
  onCancel?: () => void;
}

export interface ChangeConfirmModalProps {
  request: ChangeConfirmRequest | null;
  dark: boolean;
  accent?: string;
  onClose: () => void;
}

export const ChangeConfirmModal: React.FC<ChangeConfirmModalProps> = ({
  request,
  dark,
  accent,
  onClose,
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [search, setSearch] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);

  // Reset selection & search whenever a new confirmation request opens
  useEffect(() => {
    if (!request) {
      setSelectedIds(new Set());
      setSearch("");
      setSubmitting(false);
      submittingRef.current = false;
      return;
    }
    setSelectedIds(new Set(request.items.map((item) => item.id)));
    setSearch("");
    setSubmitting(false);
    submittingRef.current = false;

    // Blur any underlying input so Enter immediately confirms the modal cleanly
    if (
      document.activeElement instanceof HTMLElement &&
      document.activeElement.tagName !== "BODY"
    ) {
      document.activeElement.blur();
    }
    const timer = window.setTimeout(() => {
      confirmBtnRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [request]);

  const allowToggle = (request?.items.length ?? 0) > 1;
  const showSearch = (request?.items.length ?? 0) >= 10;

  const visibleItems = useMemo(() => {
    if (!request) return [];
    const q = search.trim();
    if (!q) return request.items;
    return request.items.filter((item) =>
      matchesQuery(
        `${item.label} ${item.subLabel ?? ""} ${item.beforeDisplay} ${item.afterDisplay}`,
        q
      )
    );
  }, [request, search]);

  const selectedList = useMemo(() => {
    if (!request) return [];
    return request.items.filter((item) => selectedIds.has(item.id));
  }, [request, selectedIds]);

  const selectedCount = selectedList.length;
  const totalCount = request?.items.length ?? 0;
  const allSelected = totalCount > 0 && selectedCount === totalCount;

  const handleCancel = () => {
    if (submittingRef.current || !request) return;
    const cancelCb = request.onCancel;
    onClose();
    cancelCb?.();
  };

  const handleConfirm = async () => {
    if (submittingRef.current || !request || selectedCount === 0) return;
    submittingRef.current = true;
    setSubmitting(true);
    const chosenIds = selectedList.map((item) => item.id);
    try {
      await request.onConfirm(chosenIds);
      onClose();
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  // Keyboard shortcuts: Escape cancels, Enter confirms (unless typing in search input)
  useEffect(() => {
    if (!request) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        if (!submittingRef.current) {
          e.preventDefault();
          e.stopPropagation();
          handleCancel();
        }
        return;
      }
      if (e.key === "Enter") {
        const activeTag = document.activeElement?.tagName;
        if (activeTag === "INPUT" || activeTag === "TEXTAREA") return;
        if (!submittingRef.current && selectedCount > 0) {
          e.preventDefault();
          e.stopPropagation();
          void handleConfirm();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, selectedCount, selectedList]);

  if (!request || typeof document === "undefined") return null;

  const toggleItem = (id: string) => {
    if (submitting || !allowToggle) return;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (submitting || !allowToggle) return;
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(request.items.map((item) => item.id)));
    }
  };

  const isCompactSingle = totalCount <= 3;

  return createPortal(
    <div
      data-accent={accent}
      className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 animate-enter"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          handleCancel();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={request.title}
        className={`surface-modal rounded-[20px] w-full ${
          isCompactSingle ? "max-w-[520px]" : "max-w-[600px]"
        } max-h-[84vh] flex flex-col overflow-hidden`}
      >
        {/* Header */}
        <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-accent">
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>{request.eyebrow}</span>
              {request.modeBadge && (
                <span className="px-1.5 py-0.5 rounded-md bg-accent-soft text-accent text-[9.5px] font-bold normal-case tracking-normal">
                  {request.modeBadge}
                </span>
              )}
              {request.entityBadge && (
                <span className="px-1.5 py-0.5 rounded-md surface-well ink-secondary text-[9.5px] font-semibold normal-case tracking-normal">
                  {request.entityBadge}
                </span>
              )}
            </div>
            <h3 className="text-[16px] font-bold tracking-[-0.02em] ink-primary mt-1 leading-snug">
              {request.title}
              {totalCount > 1 && (
                <span className="ml-1.5 text-[13.5px] font-semibold ink-secondary tabular-nums">
                  ({selectedCount}/{totalCount})
                </span>
              )}
            </h3>
            {request.subtitle && (
              <p className="text-[11.5px] ink-muted mt-0.5 leading-relaxed">
                {request.subtitle}
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={handleCancel}
            aria-label="Đóng hộp xác nhận"
            className="btn-ghost w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Column Header / Search / Select All Controls */}
        {(showSearch || allowToggle) && (
          <div className="px-5 pb-2 flex flex-wrap items-center justify-between gap-2">
            {showSearch ? (
              <div className="surface-well h-7.5 px-2.5 rounded-lg flex items-center gap-1.5 flex-1 min-w-[180px] max-w-[280px]">
                <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                <input
                  type="text"
                  value={search}
                  disabled={submitting}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={`Lọc trong ${totalCount} thay đổi...`}
                  className="flex-1 min-w-0 bg-transparent outline-none text-[11.5px] ink-primary placeholder:text-[var(--ink-muted)]"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label="Xóa từ khóa lọc"
                    className="btn-ghost p-0.5 rounded-md cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            ) : (
              <span className="text-[10.5px] font-semibold uppercase tracking-wider ink-muted">
                Giá trị ban đầu → Giá trị sửa
              </span>
            )}

            {allowToggle && (
              <button
                type="button"
                disabled={submitting}
                onClick={toggleAll}
                className="btn-ghost px-2 py-0.5 rounded-md text-[11px] font-semibold text-accent cursor-pointer disabled:opacity-45 shrink-0"
              >
                {allSelected ? "Bỏ chọn tất cả" : "Chọn tất cả"}
              </button>
            )}
          </div>
        )}

        {/* Diff Items List */}
        <div className="px-5 pb-3 overflow-y-auto space-y-1.5 flex-1 min-h-0">
          {visibleItems.length === 0 ? (
            <div className="surface-well rounded-xl px-4 py-5 text-center text-[12px] ink-muted">
              Không có mục nào khớp với &ldquo;{search.trim()}&rdquo;.
            </div>
          ) : (
            visibleItems.map((item) => {
              const checked = selectedIds.has(item.id);
              const deltaCls =
                item.deltaTone === "positive"
                  ? dark
                    ? "bg-emerald-500/16 text-emerald-300"
                    : "bg-emerald-500/14 text-emerald-700"
                  : item.deltaTone === "negative"
                  ? dark
                    ? "bg-rose-500/16 text-rose-300"
                    : "bg-rose-500/14 text-rose-700"
                  : "surface-well ink-secondary";

              const RowTag = allowToggle ? "button" : "div";

              return (
                <RowTag
                  key={item.id}
                  {...(allowToggle
                    ? {
                        type: "button" as const,
                        disabled: submitting,
                        onClick: () => toggleItem(item.id),
                      }
                    : {})}
                  className={`w-full text-left rounded-xl px-3 py-2 flex items-center justify-between gap-3 transition ${
                    allowToggle ? "cursor-pointer disabled:cursor-wait" : ""
                  } ${
                    checked
                      ? "surface-elevated"
                      : "surface-well opacity-55 hover:opacity-85"
                  }`}
                >
                  {/* Left: Checkbox (if multi) + Field Name & Sublabel */}
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    {allowToggle && (
                      <span
                        className={`w-4 h-4 rounded-[5px] flex items-center justify-center shrink-0 transition ${
                          checked ? "bg-accent" : "bg-[var(--bg-card)]"
                        }`}
                      >
                        {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <div
                        className="text-[12.5px] font-semibold ink-primary truncate leading-snug"
                        title={item.label}
                      >
                        {item.label}
                      </div>
                      {item.subLabel && (
                        <div
                          className="text-[10.5px] ink-muted truncate leading-tight mt-0.5"
                          title={item.subLabel}
                        >
                          {item.subLabel}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right: Before -> After + Optional Delta Badge */}
                  <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                    <span
                      className="surface-well inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-medium ink-muted line-through max-w-[135px] truncate"
                      title={`Giá trị ban đầu: ${item.beforeDisplay}`}
                    >
                      {item.beforeColorHex && (
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.beforeColorHex }}
                        />
                      )}
                      <span className="truncate">{item.beforeDisplay}</span>
                    </span>

                    <ArrowRight className="w-3 h-3 ink-muted shrink-0 opacity-75" />

                    <span
                      className="bg-accent-soft text-accent inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[12px] font-bold max-w-[145px] truncate"
                      title={`Giá trị mới: ${item.afterDisplay}`}
                    >
                      {item.afterColorHex && (
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: item.afterColorHex }}
                        />
                      )}
                      <span className="truncate">{item.afterDisplay}</span>
                    </span>

                    {item.deltaText && (
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-bold leading-none shrink-0 ${deltaCls}`}
                      >
                        {item.deltaText}
                      </span>
                    )}
                  </div>
                </RowTag>
              );
            })
          )}

          {request.note && (
            <div className="surface-well rounded-xl px-3 py-2 flex items-start gap-2 text-[11px] ink-muted mt-1">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 opacity-80" />
              <span className="leading-relaxed">{request.note}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 surface-well flex items-center justify-between gap-3">
          <span className="text-[11px] ink-muted tabular-nums">
            {submitting
              ? "Đang ghi trực tiếp vào bộ nhớ FM27..."
              : selectedCount > 0
              ? `Nhấn Enter để xác nhận · Esc để hủy`
              : "Chọn ít nhất 1 thay đổi để ghi"}
          </span>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={submitting}
              onClick={handleCancel}
              className="btn-tonal h-8 px-3.5 rounded-lg text-[12px] font-semibold cursor-pointer disabled:opacity-45"
            >
              Hủy
            </button>
            <button
              ref={confirmBtnRef}
              type="button"
              disabled={submitting || selectedCount === 0}
              onClick={() => void handleConfirm()}
              className="btn-primary outline-none inline-flex items-center gap-1.5 h-8 px-4 rounded-lg text-[12px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              ) : (
                <Save className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {submitting
                  ? "Đang ghi..."
                  : request.confirmLabel
                  ? totalCount > 1
                    ? `${request.confirmLabel} (${selectedCount})`
                    : request.confirmLabel
                  : totalCount > 1
                  ? `Xác nhận ghi (${selectedCount})`
                  : "Xác nhận ghi"}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
