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
  Pin,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Undo2,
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
  onRetryFailed?: (
    failedIds: string[],
    reporter: ChangeConfirmProgressReporter
  ) => Promise<void>;
  onRollbackSaved?: (
    savedIds: string[],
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
type ResultFilter = "all" | "saved" | "error";

function formatDurationMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "";
  if (ms < 1000) return `${Math.max(10, Math.round(ms))}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

export const ChangeConfirmModal: React.FC<ChangeConfirmModalProps> = ({
  request,
  dark,
  accent,
  onClose,
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [search, setSearch] = useState("");
  const [phase, setPhase] = useState<ModalPhase>("review");
  const [resultFilter, setResultFilter] = useState<ResultFilter>("all");
  const [activeRunIds, setActiveRunIds] = useState<string[]>([]);
  const [itemStates, setItemStates] = useState<
    Record<string, ChangeConfirmItemProgress>
  >({});
  const [itemDurations, setItemDurations] = useState<Record<string, number>>({});
  const [elapsedMs, setElapsedMs] = useState(0);
  const [statusMessage, setStatusMessage] = useState("");
  const [autoCloseTotalMs, setAutoCloseTotalMs] = useState<number | null>(null);
  const [autoCloseRemainingMs, setAutoCloseRemainingMs] = useState<number | null>(
    null
  );
  const [autoClosePaused, setAutoClosePaused] = useState(false);
  const [rollingBack, setRollingBack] = useState(false);

  const submittingRef = useRef(false);
  const rollingBackRef = useRef(false);
  const hasReportedProgressRef = useRef(false);
  const itemStatesRef = useRef<Record<string, ChangeConfirmItemProgress>>({});
  const itemStartAtRef = useRef<Record<string, number>>({});
  const runStartAtRef = useRef<number>(0);
  const activeRunIdsRef = useRef<string[]>([]);
  const requestRef = useRef<ChangeConfirmRequest | null>(request);
  const onCloseRef = useRef(onClose);
  const autoClosePausedRef = useRef(false);
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());

  requestRef.current = request;
  onCloseRef.current = onClose;
  autoClosePausedRef.current = autoClosePaused;

  const clearAutoCloseTimer = () => {
    setAutoCloseTotalMs(null);
    setAutoCloseRemainingMs(null);
    setAutoClosePaused(false);
  };

  // Reset state whenever a new confirmation request opens
  useEffect(() => {
    clearAutoCloseTimer();
    if (!request) {
      setSelectedIds(new Set());
      setSearch("");
      setPhase("review");
      setResultFilter("all");
      setActiveRunIds([]);
      activeRunIdsRef.current = [];
      setItemStates({});
      itemStatesRef.current = {};
      setItemDurations({});
      itemStartAtRef.current = {};
      setElapsedMs(0);
      setStatusMessage("");
      setRollingBack(false);
      submittingRef.current = false;
      rollingBackRef.current = false;
      hasReportedProgressRef.current = false;
      return;
    }

    setSelectedIds(new Set(request.items.map((item) => item.id)));
    setSearch("");
    setPhase("review");
    setResultFilter("all");
    setActiveRunIds([]);
    activeRunIdsRef.current = [];
    setItemStates({});
    itemStatesRef.current = {};
    setItemDurations({});
    itemStartAtRef.current = {};
    setElapsedMs(0);
    setStatusMessage("");
    setRollingBack(false);
    submittingRef.current = false;
    rollingBackRef.current = false;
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

  // Smooth live elapsed clock while writing
  useEffect(() => {
    if (phase !== "running") return;
    const tick = window.setInterval(() => {
      if (runStartAtRef.current > 0) {
        setElapsedMs(Math.max(0, performance.now() - runStartAtRef.current));
      }
    }, 100);
    return () => window.clearInterval(tick);
  }, [phase]);

  // Smooth pauseable auto-close countdown after all items save cleanly
  useEffect(() => {
    if (phase !== "done" || autoCloseTotalMs === null) return;
    const curReq = requestRef.current;
    let remaining = autoCloseTotalMs;
    let lastAt = performance.now();
    setAutoCloseRemainingMs(remaining);

    const interval = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.max(0, now - lastAt);
      lastAt = now;
      if (autoClosePausedRef.current) return;

      remaining = Math.max(0, remaining - dt);
      setAutoCloseRemainingMs(remaining);

      if (remaining <= 0) {
        window.clearInterval(interval);
        setAutoCloseTotalMs(null);
        setAutoCloseRemainingMs(null);
        setAutoClosePaused(false);
        if (requestRef.current === curReq) {
          onCloseRef.current();
        }
      }
    }, 100);

    return () => window.clearInterval(interval);
  }, [phase, autoCloseTotalMs]);

  const submitting = phase === "running";
  const busy = submitting || rollingBack;
  const allowToggle = phase === "review" && (request?.items.length ?? 0) > 1;
  const showSearch = phase === "review" && (request?.items.length ?? 0) >= 10;

  const itemById = useMemo(() => {
    const map = new Map<string, ChangeConfirmItem>();
    if (request) {
      for (const item of request.items) map.set(item.id, item);
    }
    return map;
  }, [request]);

  const progressSummary = useMemo(
    () => summarizeConfirmProgress(activeRunIds, itemStates),
    [activeRunIds, itemStates]
  );

  const showResultFilters =
    phase === "done" &&
    progressSummary.total >= 4 &&
    progressSummary.failed > 0 &&
    progressSummary.saved > 0;

  const visibleItems = useMemo(() => {
    if (!request) return [];
    let list = request.items;
    if (phase === "review") {
      const q = search.trim();
      if (q) {
        list = list.filter((item) =>
          matchesQuery(
            `${item.label} ${item.subLabel ?? ""} ${item.beforeDisplay} ${item.afterDisplay}`,
            q
          )
        );
      }
    } else if (showResultFilters && resultFilter !== "all") {
      list = list.filter((item) => {
        const st = itemStates[item.id]?.status;
        return resultFilter === "saved" ? st === "saved" : st === "error";
      });
    }
    return list;
  }, [request, phase, search, showResultFilters, resultFilter, itemStates]);

  const selectedList = useMemo(() => {
    if (!request) return [];
    return request.items.filter((item) => selectedIds.has(item.id));
  }, [request, selectedIds]);

  const selectedCount = selectedList.length;
  const totalCount = request?.items.length ?? 0;
  const allSelected = totalCount > 0 && selectedCount === totalCount;

  // Auto-scroll the currently writing row into view when list is long
  useEffect(() => {
    if (phase !== "running" || !progressSummary.writingId) return;
    const el = rowRefs.current.get(progressSummary.writingId);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }, [phase, progressSummary.writingId]);

  const handleCloseOrCancel = () => {
    if (submittingRef.current || rollingBackRef.current || !request) return;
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
    if (
      submittingRef.current ||
      rollingBackRef.current ||
      !curReq ||
      runIds.length === 0
    ) {
      return;
    }
    clearAutoCloseTimer();
    submittingRef.current = true;
    hasReportedProgressRef.current = isRetry;
    runStartAtRef.current = performance.now();
    setElapsedMs(0);
    setResultFilter("all");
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
      delete itemStartAtRef.current[id];
    }
    itemStatesRef.current = nextStates;
    setItemStates(nextStates);
    if (!isRetry) {
      setItemDurations({});
    }
    setStatusMessage(
      isRetry
        ? `Đang thử ghi lại ${runIds.length} mục lỗi...`
        : `Đang chuẩn bị ghi ${runIds.length} thay đổi vào FM27...`
    );

    const reporter: ChangeConfirmProgressReporter = {
      setItemStatus: (id, status, detail) => {
        if (requestRef.current !== curReq) return;
        hasReportedProgressRef.current = true;
        const now = performance.now();
        if (status === "writing") {
          itemStartAtRef.current[id] = now;
        } else if (
          (status === "saved" || status === "error") &&
          itemStartAtRef.current[id] !== undefined
        ) {
          const dt = Math.max(10, Math.round(now - itemStartAtRef.current[id]));
          delete itemStartAtRef.current[id];
          setItemDurations((prev) => ({ ...prev, [id]: dt }));
        }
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
      if (isRetry && curReq.onRetryFailed) {
        await curReq.onRetryFailed(runIds, reporter);
      } else {
        await curReq.onConfirm(runIds, reporter);
      }
    } catch (err) {
      uncaughtError = err instanceof Error ? err.message : String(err);
    } finally {
      submittingRef.current = false;
      if (runStartAtRef.current > 0) {
        setElapsedMs(Math.max(0, performance.now() - runStartAtRef.current));
      }
    }

    if (requestRef.current !== curReq) return;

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
          ? `Hoàn tất! Đã lưu ${finalSummary.saved}/${finalSummary.total} thay đổi vào FM27`
          : "Không có thay đổi nào cần ghi thêm"
      );
      const delayMs = finalSummary.total <= 1 ? 4000 : 5500;
      setAutoClosePaused(false);
      setAutoCloseTotalMs(delayMs);
      setAutoCloseRemainingMs(delayMs);
    } else {
      setStatusMessage(
        `Hoàn tất một phần · ${finalSummary.saved}/${finalSummary.total} đã lưu, ${finalSummary.failed} mục lỗi`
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
    if (submittingRef.current || rollingBackRef.current || !request) return;
    const failed = progressSummary.failedIds;
    if (failed.length === 0) return;
    await executeRun(failed, true);
  };

  const handleRollbackSaved = async () => {
    const curReq = requestRef.current;
    if (
      submittingRef.current ||
      rollingBackRef.current ||
      !curReq?.onRollbackSaved
    ) {
      return;
    }
    const savedIds = activeRunIdsRef.current.filter(
      (id) => itemStatesRef.current[id]?.status === "saved"
    );
    if (savedIds.length === 0) return;

    clearAutoCloseTimer();
    rollingBackRef.current = true;
    setRollingBack(true);
    setStatusMessage(`Đang hoàn tác ${savedIds.length} mục đã ghi...`);

    const reporter: ChangeConfirmProgressReporter = {
      setItemStatus: (id, status, detail) => {
        if (requestRef.current !== curReq) return;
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

    try {
      await curReq.onRollbackSaved(savedIds, reporter);
    } catch (err) {
      if (requestRef.current === curReq) {
        const msg = err instanceof Error ? err.message : String(err);
        setStatusMessage(`Hoàn tác thất bại: ${msg}`);
      }
    } finally {
      rollingBackRef.current = false;
      if (requestRef.current === curReq) {
        setRollingBack(false);
      }
    }
  };

  // Keyboard shortcuts: Escape closes/cancels when not running; Enter confirms in review or closes when done
  useEffect(() => {
    if (!request) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Escape") {
        if (!submittingRef.current && !rollingBackRef.current) {
          e.preventDefault();
          e.stopPropagation();
          handleCloseOrCancel();
        }
        return;
      }
      if (e.key === "Enter") {
        const activeTag = document.activeElement?.tagName;
        if (activeTag === "INPUT" || activeTag === "TEXTAREA") return;
        if (submittingRef.current || rollingBackRef.current) return;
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
  const autoCloseSeconds = Math.max(
    1,
    Math.ceil((autoCloseRemainingMs ?? 0) / 1000)
  );

  // Proportional multi-segment progress widths
  const segTotal = Math.max(1, progressSummary.total);
  const savedPct = (progressSummary.saved / segTotal) * 100;
  const failedPct = (progressSummary.failed / segTotal) * 100;
  const skippedPct = (progressSummary.skipped / segTotal) * 100;
  const writingPct =
    phase === "running" && progressSummary.completed < progressSummary.total
      ? Math.min(100 - savedPct - failedPct - skippedPct, (0.65 / segTotal) * 100)
      : 0;

  // Dynamic ambient radial aura at the top of the modal
  const ambientGlowStyle: React.CSSProperties =
    phase === "done" && progressSummary.failed > 0 && progressSummary.saved === 0
      ? {
          backgroundImage:
            "radial-gradient(520px 180px at 50% -12%, rgba(244, 63, 94, 0.22), transparent 72%)",
        }
      : phase === "done" && progressSummary.failed > 0
      ? {
          backgroundImage:
            "radial-gradient(520px 180px at 50% -12%, rgba(245, 158, 11, 0.20), transparent 72%)",
        }
      : phase === "done"
      ? {
          backgroundImage:
            "radial-gradient(520px 180px at 50% -12%, rgba(34, 211, 107, 0.22), transparent 72%)",
        }
      : phase === "running"
      ? {
          backgroundImage:
            "radial-gradient(520px 180px at 50% -12%, rgba(var(--accent-rgb), 0.20), transparent 72%)",
        }
      : {
          backgroundImage:
            "radial-gradient(520px 170px at 88% -15%, rgba(var(--accent-rgb), 0.11), transparent 72%)",
        };

  const progressPanelTint =
    phase === "done" && progressSummary.failed > 0 && progressSummary.saved === 0
      ? dark
        ? "bg-rose-500/14"
        : "bg-rose-500/11"
      : phase === "done" && progressSummary.failed > 0
      ? dark
        ? "bg-amber-500/14"
        : "bg-amber-500/11"
      : phase === "done"
      ? dark
        ? "bg-emerald-500/14"
        : "bg-emerald-500/11"
      : "surface-well";

  return createPortal(
    <div
      data-accent={accent}
      className="fixed inset-0 z-[70] bg-black/58 backdrop-blur-md flex items-center justify-center p-4 animate-enter"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) {
          handleCloseOrCancel();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={request.title}
        style={ambientGlowStyle}
        className={`surface-modal rounded-[22px] w-full ${
          isCompactSingle ? "max-w-[548px]" : "max-w-[660px]"
        } max-h-[85vh] flex flex-col overflow-hidden transition-[background-image] duration-500`}
      >
        {/* Header */}
        <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-3 shrink-0">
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
            <h3 className="text-[16.5px] font-bold tracking-[-0.02em] ink-primary mt-1 leading-snug">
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
            disabled={busy}
            onClick={handleCloseOrCancel}
            aria-label="Đóng hộp xác nhận"
            className="btn-ghost w-8 h-8 rounded-xl flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Studio Live Telemetry Progress Card (running & done phases) */}
        {phase !== "review" && (
          <div className="px-5 pb-3 shrink-0">
            <div className={`${progressPanelTint} rounded-2xl px-4 py-3`}>
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  {phase === "running" ? (
                    <span className="w-7 h-7 rounded-xl bg-accent-soft flex items-center justify-center shrink-0">
                      <Loader2 className="w-4 h-4 text-accent animate-spin" />
                    </span>
                  ) : progressSummary.failed > 0 ? (
                    <span
                      className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 confirm-pop ${
                        progressSummary.saved === 0
                          ? dark
                            ? "bg-rose-500/22 text-rose-300"
                            : "bg-rose-500/18 text-rose-600"
                          : dark
                          ? "bg-amber-500/22 text-amber-300"
                          : "bg-amber-500/18 text-amber-700"
                      }`}
                    >
                      <AlertCircle className="w-4 h-4" />
                    </span>
                  ) : (
                    <span
                      className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 confirm-pop ${
                        dark
                          ? "bg-emerald-500/22 text-emerald-300"
                          : "bg-emerald-500/18 text-emerald-600"
                      }`}
                    >
                      <Sparkles className="w-4 h-4" />
                    </span>
                  )}

                  <div className="min-w-0">
                    <div className="text-[12.5px] font-bold ink-primary truncate leading-snug">
                      {phase === "running"
                        ? activeWritingItem
                          ? `Đang ghi ${Math.min(
                              progressSummary.completed + 1,
                              progressSummary.total
                            )}/${progressSummary.total} · ${activeWritingItem.label}`
                          : statusMessage ||
                            `Đang ghi ${progressSummary.completed}/${progressSummary.total}...`
                        : statusMessage}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[10.5px] tabular-nums">
                      {progressSummary.saved > 0 && (
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            dark ? "text-emerald-300" : "text-emerald-700"
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                          {progressSummary.saved} đã lưu
                        </span>
                      )}
                      {progressSummary.failed > 0 && (
                        <span
                          className={`inline-flex items-center gap-1 font-semibold ${
                            dark ? "text-rose-300" : "text-rose-700"
                          }`}
                        >
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-400" />
                          {progressSummary.failed} lỗi
                        </span>
                      )}
                      {progressSummary.skipped > 0 && (
                        <span className="inline-flex items-center gap-1 ink-muted font-medium">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                          {progressSummary.skipped} bỏ qua
                        </span>
                      )}
                      {phase === "running" && progressSummary.pending > 0 && (
                        <span className="ink-muted">
                          · còn {progressSummary.pending} mục chờ
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Right: Live Elapsed Clock + Big % Readout */}
                <div className="flex items-center gap-2 shrink-0 tabular-nums">
                  {elapsedMs > 0 && (
                    <span className="font-mono-code text-[11px] font-semibold px-2 py-0.5 rounded-lg surface-elevated ink-secondary">
                      {(elapsedMs / 1000).toFixed(1)}s
                    </span>
                  )}
                  <span
                    className={`text-[18px] font-extrabold tracking-tight leading-none ${
                      phase === "done" && progressSummary.failed === 0
                        ? dark
                          ? "text-emerald-300"
                          : "text-emerald-600"
                        : phase === "done" && progressSummary.saved === 0
                        ? dark
                          ? "text-rose-300"
                          : "text-rose-600"
                        : "ink-primary"
                    }`}
                  >
                    {progressSummary.percent}%
                  </span>
                </div>
              </div>

              {/* Multi-Segment Luminous Progress Bar */}
              <div
                className={`mt-2.5 h-2 w-full rounded-full overflow-hidden flex ${
                  dark ? "bg-white/10" : "bg-black/10"
                }`}
              >
                {savedPct > 0 && (
                  <div
                    className={`h-full bg-emerald-400 transition-all duration-300 ease-out ${
                      phase === "running" ? "confirm-bar-shimmer" : ""
                    }`}
                    style={{
                      width: `${savedPct}%`,
                      boxShadow: dark
                        ? "0 0 12px rgba(52, 211, 153, 0.55)"
                        : undefined,
                    }}
                  />
                )}
                {failedPct > 0 && (
                  <div
                    className="h-full bg-rose-500 transition-all duration-300 ease-out"
                    style={{ width: `${failedPct}%` }}
                  />
                )}
                {skippedPct > 0 && (
                  <div
                    className="h-full bg-slate-400/70 transition-all duration-300 ease-out"
                    style={{ width: `${skippedPct}%` }}
                  />
                )}
                {writingPct > 0 && (
                  <div
                    className="h-full bg-accent confirm-bar-shimmer transition-all duration-300 ease-out"
                    style={{
                      width: `${writingPct}%`,
                      boxShadow: dark
                        ? "0 0 14px rgba(var(--accent-rgb), 0.7)"
                        : undefined,
                    }}
                  />
                )}
              </div>
            </div>

            {/* Quick Result Filter Pills (when mixed success + failures on 4+ items) */}
            {showResultFilters && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                {(
                  [
                    {
                      id: "all" as const,
                      label: `Tất cả (${progressSummary.total})`,
                    },
                    {
                      id: "saved" as const,
                      label: `Đã lưu (${progressSummary.saved})`,
                    },
                    {
                      id: "error" as const,
                      label: `Lỗi (${progressSummary.failed})`,
                    },
                  ] as const
                ).map((tab) => {
                  const active = resultFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setResultFilter(tab.id)}
                      className={`h-8 px-3 rounded-lg text-[11.5px] font-semibold inline-flex items-center cursor-pointer transition tabular-nums ${
                        active
                          ? tab.id === "error"
                            ? dark
                              ? "bg-rose-500/22 text-rose-200"
                              : "bg-rose-500/18 text-rose-700"
                            : tab.id === "saved"
                            ? dark
                              ? "bg-emerald-500/22 text-emerald-200"
                              : "bg-emerald-500/18 text-emerald-700"
                            : "bg-accent-soft text-accent"
                          : "surface-well ink-secondary hover:ink-primary"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Column Header / Search / Select All Controls (review phase only) */}
        {phase === "review" && (showSearch || allowToggle) && (
          <div className="px-5 pb-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0">
            {showSearch ? (
              <div className="surface-well h-9 px-3 rounded-xl flex items-center gap-2 flex-1 min-w-[180px] max-w-[300px]">
                <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
                <input
                  type="text"
                  value={search}
                  disabled={submitting}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={`Lọc trong ${totalCount} thay đổi...`}
                  className="flex-1 min-w-0 bg-transparent outline-none text-[12px] ink-primary placeholder:text-[var(--ink-muted)]"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    aria-label="Xóa từ khóa lọc"
                    className="btn-ghost w-5 h-5 rounded-md flex items-center justify-center cursor-pointer shrink-0"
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
                className={`btn-ghost inline-flex items-center justify-center font-semibold text-accent cursor-pointer disabled:opacity-45 shrink-0 ${
                  showSearch
                    ? "h-9 px-3 rounded-xl text-[12px]"
                    : "h-8 px-2.5 rounded-lg text-[11.5px]"
                }`}
              >
                {allSelected ? "Bỏ chọn tất cả" : "Chọn tất cả"}
              </button>
            )}
          </div>
        )}

        {/* Diff Items List (hover pauses auto-close; scrolling pins modal open) */}
        <div
          className="px-5 pb-3.5 overflow-y-auto space-y-1.5 flex-1 min-h-0"
          onMouseEnter={() => {
            if (phase === "done" && autoCloseTotalMs !== null) {
              setAutoClosePaused(true);
            }
          }}
          onMouseLeave={() => {
            if (autoClosePaused) setAutoClosePaused(false);
          }}
          onWheel={() => {
            if (phase === "done" && autoCloseTotalMs !== null) {
              clearAutoCloseTimer();
            }
          }}
        >
          {visibleItems.length === 0 ? (
            <div className="surface-well rounded-xl px-4 py-5 text-center text-[12px] ink-muted">
              {phase === "review"
                ? `Không có mục nào khớp với “${search.trim()}”.`
                : "Không có mục nào trong nhóm lọc này."}
            </div>
          ) : (
            visibleItems.map((item) => {
              const checked = selectedIds.has(item.id);
              const inRun = activeRunSet.has(item.id);
              const itemProg = inRun ? itemStates[item.id] : undefined;
              const status: ChangeConfirmItemStatus = itemProg?.status ?? "idle";
              const durationMs = itemDurations[item.id];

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
                  ? "surface-well opacity-38"
                  : status === "writing"
                  ? "confirm-row-writing"
                  : status === "saved"
                  ? dark
                    ? "bg-emerald-500/11"
                    : "bg-emerald-500/9"
                  : status === "error"
                  ? dark
                    ? "bg-rose-500/13"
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
                  className={`w-full text-left rounded-xl px-3 py-2 flex flex-col gap-1.5 transition-all duration-200 ${
                    allowToggle ? "cursor-pointer disabled:cursor-wait" : ""
                  } ${rowSurfaceCls}`}
                >
                  <div className="w-full flex items-center justify-between gap-3">
                    {/* Left: Checkbox (review) OR Live Status Icon (running/done) + Label */}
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
                        <span className="w-5 h-5 rounded-full flex items-center justify-center shrink-0">
                          {!inRun ? (
                            <MinusCircle className="w-3.5 h-3.5 ink-muted opacity-55" />
                          ) : status === "writing" ? (
                            <span className="relative flex items-center justify-center w-5 h-5">
                              <span className="absolute inset-0 rounded-full bg-accent-soft animate-ping opacity-60" />
                              <Loader2 className="w-3.5 h-3.5 text-accent animate-spin relative" />
                            </span>
                          ) : status === "saved" ? (
                            <CheckCircle2
                              className={`w-4 h-4 confirm-pop ${
                                dark ? "text-emerald-300" : "text-emerald-600"
                              }`}
                            />
                          ) : status === "error" ? (
                            <AlertCircle
                              className={`w-4 h-4 confirm-pop ${
                                dark ? "text-rose-300" : "text-rose-600"
                              }`}
                            />
                          ) : status === "skipped" ? (
                            <MinusCircle className="w-3.5 h-3.5 ink-muted" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 ink-muted opacity-65" />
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

                    {/* Right: Before -> After + Delta OR Live Readback + Status Pill + Latency */}
                    <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                      <span
                        className="surface-well inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11.5px] font-medium ink-muted line-through max-w-[105px] truncate"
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

                      <ArrowRight
                        className={`w-3 h-3 shrink-0 transition-transform ${
                          status === "writing"
                            ? "text-accent translate-x-0.5"
                            : "ink-muted opacity-70"
                        }`}
                      />

                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[12px] font-bold max-w-[125px] truncate ${
                          status === "saved"
                            ? dark
                              ? "bg-emerald-500/22 text-emerald-200"
                              : "bg-emerald-500/18 text-emerald-700"
                            : status === "error"
                            ? dark
                              ? "bg-rose-500/20 text-rose-200"
                              : "bg-rose-500/16 text-rose-700"
                            : "bg-accent-soft text-accent"
                        }`}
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
                        <div className="flex items-center justify-end gap-1.5 shrink-0 w-[114px]">
                          <span
                            className={`min-w-[68px] text-center px-2 py-1 rounded-md text-[10.5px] font-bold leading-none shrink-0 ${
                              status === "saved"
                                ? dark
                                  ? "bg-emerald-500/22 text-emerald-300 confirm-pop"
                                  : "bg-emerald-500/18 text-emerald-700 confirm-pop"
                                : status === "error"
                                ? dark
                                  ? "bg-rose-500/22 text-rose-300 confirm-pop"
                                  : "bg-rose-500/18 text-rose-700 confirm-pop"
                                : status === "writing"
                                ? "bg-accent text-[var(--accent-fg)]"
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
                              : "Chờ"}
                          </span>
                          <span className="font-mono-code text-[10px] ink-muted w-[36px] text-right shrink-0">
                            {(status === "saved" || status === "error") &&
                            durationMs !== undefined
                              ? formatDurationMs(durationMs)
                              : "—"}
                          </span>
                        </div>
                      ) : (
                        <div className="flex items-center justify-end shrink-0 w-[114px]">
                          <span className="px-2 py-1 rounded-md text-[10px] font-semibold leading-none shrink-0 surface-well ink-muted">
                            Không chọn
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Per-Row Error / Skip Detail Strip */}
                  {phase !== "review" &&
                    inRun &&
                    (status === "error" || status === "skipped") &&
                    itemProg?.detail && (
                      <div
                        className={`ml-7 px-2.5 py-1.5 rounded-lg text-[11px] leading-snug break-words min-w-0 ${
                          status === "error"
                            ? dark
                              ? "bg-rose-500/15 text-rose-200"
                              : "bg-rose-500/12 text-rose-700"
                            : "surface-well ink-muted"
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

        {/* Footer with Pauseable Smooth Auto-Close Countdown Strip */}
        <div className="surface-well relative shrink-0 overflow-hidden rounded-b-[22px]">
          {autoCloseTotalMs !== null && autoCloseRemainingMs !== null && (
            <div
              className={`absolute top-0 left-0 h-[2.5px] pointer-events-none ${
                autoClosePaused ? "bg-amber-400/90" : "bg-emerald-400/90"
              }`}
              style={{
                width: `${Math.max(
                  0,
                  Math.min(100, (autoCloseRemainingMs / autoCloseTotalMs) * 100)
                )}%`,
                transition: autoClosePaused ? "none" : "width 100ms linear",
              }}
            />
          )}

          <div className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              {phase === "done" &&
              progressSummary.failed === 0 &&
              autoCloseTotalMs !== null &&
              !rollingBack ? (
                <span className="text-[11.5px] ink-muted tabular-nums inline-grid items-center">
                  <span
                    aria-hidden={autoClosePaused}
                    className={`col-start-1 row-start-1 whitespace-nowrap ${
                      autoClosePaused ? "invisible" : ""
                    }`}
                  >
                    {`Tự đóng sau ${autoCloseSeconds}s...`}
                  </span>
                  <span
                    aria-hidden={!autoClosePaused}
                    className={`col-start-1 row-start-1 whitespace-nowrap ${
                      autoClosePaused ? "" : "invisible"
                    }`}
                  >
                    {`Tạm dừng tự đóng (${autoCloseSeconds}s)`}
                  </span>
                </span>
              ) : (
                <span className="text-[11.5px] ink-muted tabular-nums truncate">
                  {phase === "running"
                    ? `Đang đồng bộ trực tiếp vào game FM27 (${progressSummary.completed}/${progressSummary.total})...`
                    : rollingBack
                    ? "Đang hoàn tác các mục đã ghi về giá trị trước đó..."
                    : phase === "done"
                    ? progressSummary.failed > 0
                      ? "Các mục lỗi vẫn giữ nguyên để bạn thử ghi lại ngay."
                      : "Nhấn Enter hoặc Esc để đóng"
                    : selectedCount > 0
                    ? "Nhấn Enter để xác nhận · Esc để hủy"
                    : "Chọn ít nhất 1 thay đổi để ghi"}
                </span>
              )}

              {phase === "done" && autoCloseTotalMs !== null && (
                <button
                  type="button"
                  onClick={clearAutoCloseTimer}
                  onMouseEnter={() => setAutoClosePaused(true)}
                  onMouseLeave={() => setAutoClosePaused(false)}
                  className="btn-ghost inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-[11px] font-semibold text-accent cursor-pointer shrink-0"
                  title="Hủy tự đóng để xem kỹ kết quả"
                >
                  <Pin className="w-3 h-3 shrink-0" />
                  <span>Giữ mở</span>
                </button>
              )}
            </div>

            <div className="flex items-center gap-2 shrink-0 ml-auto">
              {phase === "review" && (
                <>
                  <button
                    type="button"
                    onClick={handleCloseOrCancel}
                    className="btn-tonal inline-flex items-center justify-center h-9 px-4 rounded-xl text-[12.5px] font-semibold whitespace-nowrap cursor-pointer"
                  >
                    Hủy
                  </button>
                  <button
                    ref={confirmBtnRef}
                    type="button"
                    disabled={selectedCount === 0}
                    onClick={() => void handleConfirm()}
                    className="btn-primary outline-none inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl text-[12.5px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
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
                  className="btn-primary inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl text-[12.5px] whitespace-nowrap opacity-80 cursor-wait tabular-nums"
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span>
                    Đang ghi ({progressSummary.completed}/{progressSummary.total})...
                  </span>
                </button>
              )}

              {phase === "done" && (
                <>
                  {progressSummary.saved > 0 && request.onRollbackSaved && (
                    <button
                      type="button"
                      disabled={rollingBack}
                      onMouseEnter={() => {
                        if (autoCloseTotalMs !== null) setAutoClosePaused(true);
                      }}
                      onMouseLeave={() => {
                        if (autoClosePaused) setAutoClosePaused(false);
                      }}
                      onClick={() => void handleRollbackSaved()}
                      className="btn-tonal inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-xl text-[12.5px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-55 disabled:cursor-wait tabular-nums"
                    >
                      {rollingBack ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <Undo2 className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>
                        {rollingBack
                          ? "Đang hoàn tác..."
                          : `Hoàn tác ${progressSummary.saved} mục đã ghi`}
                      </span>
                    </button>
                  )}
                  {progressSummary.failed > 0 && (
                    <button
                      type="button"
                      disabled={rollingBack}
                      onClick={() => void handleRetryFailed()}
                      className="btn-primary inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-xl text-[12.5px] whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed tabular-nums"
                    >
                      <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                      <span>Thử lại {progressSummary.failed} mục lỗi</span>
                    </button>
                  )}
                  <button
                    ref={closeBtnRef}
                    type="button"
                    disabled={rollingBack}
                    onClick={handleCloseOrCancel}
                    className={`${
                      progressSummary.failed > 0 ? "btn-tonal" : "btn-primary"
                    } outline-none inline-flex items-center justify-center h-9 px-4 rounded-xl text-[12.5px] font-semibold whitespace-nowrap cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed`}
                  >
                    Đóng
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
