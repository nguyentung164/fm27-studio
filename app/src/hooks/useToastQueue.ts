import { useCallback, useEffect, useRef, useState } from "react";
import type { ToastMsg } from "../types";

export const DEFAULT_TOAST_MAX_VISIBLE = 4;

export function getToastDurationMs(tone: ToastMsg["tone"]): number {
  return tone === "error" ? 6000 : tone === "warning" ? 4800 : 3600;
}

export interface UseToastQueueResult {
  toasts: ToastMsg[];
  pushToast: (
    title: string,
    detail?: string,
    tone?: ToastMsg["tone"]
  ) => string;
  dismissToast: (id: string) => void;
  clearToasts: () => void;
}

/**
 * Manages interactive dismissible toast notifications with per-tone auto-dismiss
 * durations, capped stack length, and leak-free unmount timer cleanup.
 */
export function useToastQueue(
  maxVisible: number = DEFAULT_TOAST_MAX_VISIBLE
): UseToastQueueResult {
  const [toasts, setToasts] = useState<ToastMsg[]>([]);
  const timersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current[id];
    if (timer) {
      clearTimeout(timer);
      delete timersRef.current[id];
    }
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const clearToasts = useCallback(() => {
    Object.values(timersRef.current).forEach(clearTimeout);
    timersRef.current = {};
    setToasts([]);
  }, []);

  const pushToast = useCallback(
    (
      title: string,
      detail?: string,
      tone: ToastMsg["tone"] = "info"
    ): string => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => {
        const next = [{ id, title, detail, tone }, ...prev];
        if (next.length > maxVisible) {
          for (const evicted of next.slice(maxVisible)) {
            const evictedTimer = timersRef.current[evicted.id];
            if (evictedTimer) {
              clearTimeout(evictedTimer);
              delete timersRef.current[evicted.id];
            }
          }
          return next.slice(0, maxVisible);
        }
        return next;
      });

      const duration = getToastDurationMs(tone);
      timersRef.current[id] = setTimeout(() => {
        delete timersRef.current[id];
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);

      return id;
    },
    [maxVisible]
  );

  useEffect(() => {
    return () => {
      Object.values(timersRef.current).forEach(clearTimeout);
      timersRef.current = {};
    };
  }, []);

  return { toasts, pushToast, dismissToast, clearToasts };
}
