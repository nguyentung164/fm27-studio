import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Info,
  Loader2,
  MinusCircle,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { matchesQuery } from "../utils/text";
import {
  summarizeConfirmProgress,
  type ConfirmItemProgressState,
  type ConfirmItemProgressStatus,
} from "../utils/appHelpers";

export type ChangeConfirmItemStatus = ConfirmItemProgressStatus;
export type ChangeConfirmItemProgress = ConfirmItemProgressState;

export interface ChangeConfirmProgressReporter {
  setItemStatus: (
    id: string,
    status: ChangeConfirmItemStatus,
    detail?: string
  ) => void;
  setStatusMessage: (message: string) => void;
}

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
  onConfirm: (
    selectedIds: string[],
    reporter: ChangeConfirmProgressReporter
  ) => Promise<void>;
  onCancel?: () => void;
}

export interface ChangeConfirmModalProps {
  request: ChangeConfirmRequest | null;
  dark: boolean;
  accent?: string;
  onClose: () => void;
}

type ModalPhase = "review" | "running" | "done";

export const ChangeConfirmModal: React.FC<ChangeConfirmModalProps> = ({
  request,
  dark,
  accent,
  onClose,
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [search, setSearch] = useState("");
  const [phase, setPhase] = useState<ModalPhase>("review");
  const [activeRunIds, setActiveRunIds] = useState<string[]>([]);
  const [itemStates, setItemStates] = useState<
    Record<string, ChangeConfirmItemProgress>
  >({});
  const [statusMessage, setStatusMessage] = useState("");
  const [autoClosePending, setAutoClosePending] = useState(false);

  const submittingRef = useRef(false);
  const hasReportedProgressRef = useRef(false);
  const itemStatesRef = useRef<Record<string, ChangeConfirmItemProgress>>({});
  const activeRunIdsRef = useRef<string[]>([]);
  const requestRef = useRef<ChangeConfirmRequest | null>(request);
  const autoCloseTimerRef = useRef<number | null>(null);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());

  requestRef.current = request;

  const clearAutoCloseTimer = () => {
    if (autoCloseTimerRef.current !== null) {
      window.clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = null;
    }
    setAutoClosePending(false);
  };

  // Reset state whenever a new confirmation request opens
  useEffect(() => {
    clearAutoCloseTimer();
    if (!request) {
      setSelectedIds(new Set());
      setSearch("");
      setPhase("review");
      setActiveRunIds([]);
      activeRunIdsRef.current = [];
      setItemStates({});
      itemStatesRef.current = {};
      setStatusMessage("");
      submittingRef.current = false;
      hasReportedProgressRef.current = false;
      return;
    }

    setSelectedIds(new Set(request.items.map((item) => item.id)));
    setSearch("");
    setPhase("review");
    setActiveRunIds([]);
    activeRunIdsRef.current = [];
    setItemStates({});
    itemStatesRef.current = {};
    setStatusMessage("");
    submittingRef.current = false;
    hasReportedProgressRef.current = false;

    // Blur any underlying input so Enter immediately confirms cleanly
    if (
      document.activeElement instanceof HTMLElement &&
      document.activeElement.tagName !== "BODY"
    ) {
      document.activeElement.blur();
    }
    const timer = window.setTimeout(() => {
      confirmBtnRef.current?.focus();
    }, 30);
    return () => {
      window.clearTimeout(timer);
      clearAutoCloseTimer();
    };
  }, [request]);

  const submitting = phase === "running";
  const allowToggle = phase === "review" && (request?.items.length ?? 0) > 1;
  const showSearch = phase === "review" && (request?.items.length ?? 0) >= 10;

  const itemById = useMemo(() => {
    const map = new Map<string, ChangeConfirmItem>();
    if (request) {
      for (const item of request.items) map.set(item.id, item);
    }
    return map;
  }, [request]);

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

  const progressSummary = useMemo(
    () => summarizeConfirmProgress(activeRunIds, itemStates),
    [activeRunIds, itemStates]
  );

  // Auto-scroll the currently writing row into view when list is long
  useEffect(() => {
    if (phase !== "running" || !progressSummary.writingId) return;
    const el = rowRefs.current.get(progressSummary.writingId);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [phase, progressSummary.writingId]);

  const handleCloseOrCancel = () => {
    if (submittingRef.current || !request) return;
    clearAutoCloseTimer();
    const shouldCallCancel = phase === "review";
    const cancelCb = request.onCancel;
    onClose();
    if (shouldCallCancel) {
      cancelCb?.();
    }
  };

  const executeRun = async (runIds: string[], isRetry: boolean) => {
    const curReq = requestRef.current;
    if (submittingRef.current || !curReq || runIds.length === 0) return;
    clearAutoCloseTimer();
    submittingRef.current = true;
    hasReportedProgressRef.current = isRetry;
    setPhase("running");
    setSearch("");

    const fullRunIds = isRetry ? activeRunIdsRef.current : runIds;
    activeRunIdsRef.current = fullRunIds;
    setActiveRunIds(fullRunIds);

    const nextStates: Record<string, ChangeConfirmItemProgress> = isRetry
      ? { ...itemStatesRef.current }
      : {};
    for (const id of runIds) {
      nextStates[id] = { status: "pending" };
    }
    itemStatesRef.current = nextStates;
    setItemStates(nextStates);
    setStatusMessage(
      isRetry
        ? `Đang thử ghi lại ${runIds.length} mục lỗi...`
        : `Đang chuẩn bị ghi ${runIds.length} thay đổi vào FM27...`
    );

    const reporter: ChangeConfirmProgressReporter = {
      setItemStatus: (id, status, detail) => {
        if (requestRef.current !== curReq) return;
        hasReportedProgressRef.current = true;
        const updated: Record<string, ChangeConfirmItemProgress> = {
          ...itemStatesRef.current,
          [id]: { status, detail },
        };
        itemStatesRef.current = updated;
        setItemStates(updated);
      },
      setStatusMessage: (message) => {
        if (requestRef.current !== curReq) return;
        setStatusMessage(message);
      },
    };

    let uncaughtError: string | null = null;
    try {
      await curReq.onConfirm(runIds, reporter);
    } catch (err) {
      uncaughtError = err instanceof Error ? err.message : String(err);
    } finally {
      submittingRef.current = false;
    }

    if (requestRef.current !== curReq) return;

    // If caller threw unexpectedly, fail any still-pending/writing entries cleanly
    if (uncaughtError) {
      hasReportedProgressRef.current = true;
      const failedStates = { ...itemStatesRef.current };
      for (const id of runIds) {
        const curSt = failedStates[id]?.status;
        if (!curSt || curSt === "pending" || curSt === "writing") {
          failedStates[id] = { status: "error", detail: uncaughtError };
        }
      }
      itemStatesRef.current = failedStates;
      setItemStates(failedStates);
      setStatusMessage(uncaughtError);
    }

    // Legacy fallback: if caller never reported per-item progress and didn't throw, close cleanly
    if (!hasReportedProgressRef.current) {
      onClose();
      return;
    }

    // Settle any items still stuck in pending/writing (e.g. aborted mid-run on save switch)
    const settledStates = { ...itemStatesRef.current };
    let changedSettled = false;
    for (const id of runIds) {
      const curSt = settledStates[id]?.status;
      if (!curSt || curSt === "pending" || curSt === "writing") {
        settledStates[id] = { status: "skipped", detail: "Đã dừng" };
        changedSettled = true;
      }
    }
    if (changedSettled) {
      itemStatesRef.current = settledStates;
      setItemStates(settledStates);
    }

    const finalSummary = summarizeConfirmProgress(
      activeRunIdsRef.current,
      itemStatesRef.current
    );
    setPhase("done");

    if (finalSummary.failed === 0) {
      setStatusMessage(
        finalSummary.saved > 0
          ? `Hoàn tất! Đã lưu ${finalSummary.saved}/${finalSummary.total} thay đổi vào FM27.`
          : "Không có thay đổi nào cần ghi thêm."
      );
      setAutoClosePending(true);
      const delayMs = finalSummary.total <= 1 ? 650 : 1450;
      autoCloseTimerRef.current = window.setTimeout(() => {
        autoCloseTimerRef.current = null;
        setAutoClosePending(false);
        if (requestRef.current === curReq) {
          onClose();
        }
      }, delayMs);
    } else {
      setStatusMessage(
        `Đã lưu ${finalSummary.saved}/${finalSummary.total} · ${finalSummary.failed} mục gặp lỗi.`
      );
      window.setTimeout(() => {
        closeBtnRef.current?.focus();
      }, 30);
    }
  };

  const handleConfirm = async () => {
    if (submittingRef.current || !request || selectedCount === 0) return;
    await executeRun(
      selectedList.map((item) => item.id),
      false
    );
  };

  const handleRetryFailed = async () => {
    if (submittingRef.current || !request) return;
    const failed = progressSummary.failedIds;
    if (failed.length === 0) return;
    await executeRun(failed, true);
  };

  // Keyboard shortcuts: Escape closes/cancels when not running; Enter confirms in review or closes when done
  useEffect(() => {
    if (!request) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        if (!submittingRef.current) {
          e.preventDefault();
          e.stopPropagation();
          handleCloseOrCancel();
        }
        return;
      }
      if (e.key === "Enter") {
        const activeTag = document.activeElement?.tagName;
        if (activeTag === "INPUT" || activeTag === "TEXTAREA") return;
        if (submittingRef.current) return;
        if (phase === "review" && selectedCount > 0) {
          e.preventDefault();
          e.stopPropagation();
          void handleConfirm();
        } else if (phase === "done") {
          e.preventDefault();
          e.stopPropagation();
          handleCloseOrCancel();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request, phase, selectedCount, selectedList]);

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
  const activeWritingItem = progressSummary.writingId
    ? itemById.get(progressSummary.writingId)
    : null;
  const activeRunSet = new Set(activeRunIds);

  const progressBarTone =
    phase === "done" && progressSummary.failed > 0 && progressSummary.saved === 0
      ? "bg-rose-500"
      : phase === "done" && progressSummary.failed > 0
      ? "bg-amber-500"
      : phase === "done"
      ? "bg-emerald-500"
      : "bg-accent";

  const progressPanelTint =
    phase === "done" && progressSummary.failed > 0 && progressSummary.saved === 0
      ? dark
        ? "bg-rose-500/12"
        : "bg-rose-500/10"
      : phase === "done" && progressSummary.failed > 0
      ? dark
        ? "bg-amber-500/12"
        : "bg-amber-500/10"
      : phase === "done"
      ? dark
        ? "bg-emerald-500/12"
        : "bg-emerald-500/10"
      : "surface-well";

  return createPortal(
    <div
      data-accent={accent}
      className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-sm flex items-center justify-center p-4 animate-enter"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) {
          handleCloseOrCancel();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={request.title}
        className={`surface-modal rounded-[20px] w-full ${
          isCompactSingle ? "max-w-[540px]" : "max-w-[640px]"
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
                  {phase === "review"
                    ? `(${selectedCount}/${totalCount})`
                    : `(${progressSummary.completed}/${progressSummary.total})`}
                </span>
              )}
            </h3>
            {request.subtitle && phase === "review" && (
              <p className="text-[11.5px] ink-muted mt-0.5 leading-relaxed">
                {request.subtitle}
              </p>
            )}
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={handleCloseOrCancel}
            aria-label="Đóng hộp xác nhận"
            className="btn-ghost w-7 h-7 rounded-lg flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Progress Banner (visible during running & done phases) */}
        {phase !== "review" && (
          <div className="px-5 pb-3">
            <div className={`${progressPanelTint} rounded-xl px-3.5 py-2.5`}>
              <div className="flex items-center justify-between gap-2 text-[12px]">
                <div className="flex items-center gap-2 min-w-0">
                  {phase === "running" ? (
                    <Loader2 className="w-4 h-4 text-accent animate-spin shrink-0" />
                  ) : progressSummary.failed > 0 ? (
                    <AlertCircle
                      className={`w-4 h-4 shrink-0 ${
                        dark ? "text-amber-300" : "text-amber-600"
                      }`}
                    />
                  ) : (
                    <CheckCircle2
                      className={`w-4 h-4 shrink-0 ${
                        dark ? "text-emerald-300" : "text-emerald-600"
                      }`}
                    />
                  )}
                  <span className="font-semibold ink-primary truncate">
                    {phase === "running"
                      ? activeWritingItem
                        ? `Đang ghi ${Math.min(
                            progressSummary.completed + 1,
                            progressSummary.total
                          )}/${progressSummary.total} · ${activeWritingItem.label}`
                        : statusMessage ||
                          `Đang ghi ${progressSummary.completed}/${progressSummary.total}...`
                      : statusMessage}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 tabular-nums text-[11px] font-bold">
                  {progressSummary.saved > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-md ${
                        dark
                          ? "bg-emerald-500/18 text-emerald-300"
                          : "bg-emerald-500/15 text-emerald-700"
                      }`}
                    >
                      {progressSummary.saved} đã lưu
                    </span>
                  )}
                  {progressSummary.failed > 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-md ${
                        dark
                          ? "bg-rose-500/18 text-rose-300"
                          : "bg-rose-500/15 text-rose-700"
                      }`}
                    >
                      {progressSummary.failed} lỗi
                    </span>
                  )}
                  {progressSummary.skipped > 0 && (
                    <span className="px-1.5 py-0.5 rounded-md surface-elevated ink-muted">
                      {progressSummary.skipped} bỏ qua
                    </span>
                  )}
                  <span className="ink-secondary ml-0.5">
                    {progressSummary.percent}%
                  </span>
                </div>
              </div>

              {/* Smooth Progress Bar */}
              <div
                className={`mt-2 h-1.5 w-full rounded-full overflow-hidden ${
                  dark ? "bg-white/10" : "bg-black/12"
                }`}
              >
                <div
                  className={`h-full rounded-full transition-all duration-300 ease-out ${progressBarTone}`}
                  style={{
                    width: `${
                      phase === "running" && progressSummary.percent === 0
                        ? Math.max(6, Math.round(50 / Math.max(1, progressSummary.total)))
                        : progressSummary.percent
                    }%`,
                  }}
                />
              </div>
            </div>
          </div>
        )}

        {/* Column Header / Search / Select All Controls (review phase only) */}
        {phase === "review" && (showSearch || allowToggle) && (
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
              const inRun = activeRunSet.has(item.id);
              const itemProg = inRun ? itemStates[item.id] : undefined;
              const status: ChangeConfirmItemStatus = itemProg?.status ?? "idle";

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

              const rowSurfaceCls =
                phase === "review"
                  ? checked
                    ? "surface-elevated"
                    : "surface-well opacity-55 hover:opacity-85"
                  : !inRun
                  ? "surface-well opacity-40"
                  : status === "writing"
                  ? "bg-accent-soft/45"
                  : status === "saved"
                  ? dark
                    ? "bg-emerald-500/10"
                    : "bg-emerald-500/8"
                  : status === "error"
                  ? dark
                    ? "bg-rose-500/12"
                    : "bg-rose-500/10"
                  : "surface-elevated";

              const RowTag = allowToggle ? "button" : "div";

              return (
                <RowTag
                  key={item.id}
                  ref={(node: HTMLElement | null) => {
                    if (node) rowRefs.current.set(item.id, node);
                    else rowRefs.current.delete(item.id);
                  }}
                  {...(allowToggle
                    ? {
                        type: "button" as const,
                        disabled: submitting,
                        onClick: () => toggleItem(item.id),
                      }
                    : {})}
                  className={`w-full text-left rounded-xl px-3 py-2 flex flex-col gap-1 transition ${
                    allowToggle ? "cursor-pointer disabled:cursor-wait" : ""
                  } ${rowSurfaceCls}`}
                >
                  <div className="w-full flex items-center justify-between gap-3">
                    {/* Left: Checkbox (review) OR Status Icon (running/done) + Label */}
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      {phase === "review" ? (
                        allowToggle && (
                          <span
                            className={`w-4 h-4 rounded-[5px] flex items-center justify-center shrink-0 transition ${
                              checked ? "bg-accent" : "bg-[var(--bg-card)]"
                            }`}
                          >
                            {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                          </span>
                        )
                      ) : (
                        <span className="w-4 h-4 flex items-center justify-center shrink-0">
                          {!inRun ? (
                            <MinusCircle className="w-3.5 h-3.5 ink-muted opacity-60" />
                          ) : status === "writing" ? (
                            <Loader2 className="w-3.5 h-3.5 text-accent animate-spin" />
                          ) : status === "saved" ? (
                            <CheckCircle2
                              className={`w-4 h-4 ${
                                dark ? "text-emerald-300" : "text-emerald-600"
                              }`}
                            />
                          ) : status === "error" ? (
                            <AlertCircle
                              className={`w-4 h-4 ${
                                dark ? "text-rose-300" : "text-rose-600"
                              }`}
                            />
                          ) : status === "skipped" ? (
                            <MinusCircle className="w-3.5 h-3.5 ink-muted" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 ink-muted opacity-70" />
                          )}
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

                    {/* Right: Before -> After + Delta or Live Status Pill */}
                    <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                      <span
                        className="surface-well inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-medium ink-muted line-through max-w-[115px] truncate"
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
                        className="bg-accent-soft text-accent inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[12px] font-bold max-w-[125px] truncate"
                        title={`Giá trị mới: ${
                          status === "saved" && itemProg?.detail
                            ? itemProg.detail
                            : item.afterDisplay
                        }`}
                      >
                        {item.afterColorHex && (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{ backgroundColor: item.afterColorHex }}
                          />
                        )}
                        <span className="truncate">
                          {status === "saved" && itemProg?.detail
                            ? itemProg.detail
                            : item.afterDisplay}
                        </span>
                      </span>

                      {phase === "review" ? (
                        item.deltaText && (
                          <span
                            className={`px-1.5 py-0.5 rounded-md text-[10.5px] font-bold leading-none shrink-0 ${deltaCls}`}
                          >
                            {item.deltaText}
                          </span>
                        )
                      ) : inRun ? (
                        <span
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold leading-none shrink-0 ${
                            status === "saved"
                              ? dark
                                ? "bg-emerald-500/20 text-emerald-300"
                                : "bg-emerald-500/16 text-emerald-700"
                              : status === "error"
                              ? dark
                                ? "bg-rose-500/20 text-rose-300"
                                : "bg-rose-500/16 text-rose-700"
                              : status === "writing"
                              ? "bg-accent-soft text-accent"
                              : "surface-well ink-muted"
                          }`}
                        >
                          {status === "saved"
                            ? "Đã lưu"
                            : status === "error"
                            ? "Lỗi"
                            : status === "writing"
                            ? "Đang ghi..."
                            : status === "skipped"
                            ? "Bỏ qua"
                            : "Chờ ghi"}
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold leading-none shrink-0 surface-well ink-muted">
                          Không chọn
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Per-Row Error / Skip Detail Line */}
                  {phase !== "review" &&
                    inRun &&
                    (status === "error" || status === "skipped") &&
                    itemProg?.detail && (
                      <div
                        className={`pl-6 text-[11px] leading-snug ${
                          status === "error"
                            ? dark
                              ? "text-rose-300"
                              : "text-rose-700"
                            : "ink-muted"
                        }`}
                      >
                        {itemProg.detail}
                      </div>
                    )}
                </RowTag>
              );
            })
          )}

          {request.note && phase === "review" && (
            <div className="surface-well rounded-xl px-3 py-2 flex items-start gap-2 text-[11px] ink-muted mt-1">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 opacity-80" />
              <span className="leading-relaxed">{request.note}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 surface-well flex items-center justify-between gap-3">
          <span className="text-[11px] ink-muted tabular-nums truncate">
            {phase === "running"
              ? `Đang đồng bộ trực tiếp vào RAM FM27 (${progressSummary.completed}/${progressSummary.total})...`
              : phase === "done"
              ? progressSummary.failed > 0
                ? "Các mục lỗi vẫn được giữ lại để bạn thử ghi lại."
                : autoClosePending
                ? "Tất cả đã lưu thành công · Đang tự đóng..."
                : "Nhấn Enter hoặc Esc để đóng"
              : selectedCount > 0
              ? "Nhấn Enter để xác nhận · Esc để hủy"
              : "Chọn ít nhất 1 thay đổi để ghi"}
          </span>

          <div className="flex items-center gap-2 shrink-0">
            {phase === "review" && (
              <>
                <button
                  type="button"
                  onClick={handleCloseOrCancel}
                  className="btn-tonal h-8 px-3.5 rounded-lg text-[12px] font-semibold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  ref={confirmBtnRef}
                  type="button"
                  disabled={selectedCount === 0}
                  onClick={() => void handleConfirm()}
                  className="btn-primary outline-none inline-flex items-center gap-1.5 h-8 px-4 rounded-lg text-[12px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <Save className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {request.confirmLabel
                      ? totalCount > 1
                        ? `${request.confirmLabel} (${selectedCount})`
                        : request.confirmLabel
                      : totalCount > 1
                      ? `Xác nhận ghi (${selectedCount})`
                      : "Xác nhận ghi"}
                  </span>
                </button>
              </>
            )}

            {phase === "running" && (
              <button
                type="button"
                disabled
                className="btn-primary inline-flex items-center gap-1.5 h-8 px-4 rounded-lg text-[12px] opacity-75 cursor-wait tabular-nums"
              >
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>
                  Đang ghi ({progressSummary.completed}/{progressSummary.total})...
                </span>
              </button>
            )}

            {phase === "done" && (
              <>
                {progressSummary.failed > 0 && (
                  <button
                    type="button"
                    onClick={() => void handleRetryFailed()}
                    className="btn-primary inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg text-[12px] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                    <span>Thử ghi lại ({progressSummary.failed})</span>
                  </button>
                )}
                <button
                  ref={closeBtnRef}
                  type="button"
                  onClick={handleCloseOrCancel}
                  className={`${
                    progressSummary.failed > 0 ? "btn-tonal" : "btn-primary"
                  } outline-none h-8 px-4 rounded-lg text-[12px] font-semibold cursor-pointer`}
                >
                  Đóng
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
