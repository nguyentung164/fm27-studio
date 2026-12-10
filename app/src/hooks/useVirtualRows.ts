import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type React from "react";

export const DEFAULT_VIRTUAL_OVERSCAN = 10;
export const DEFAULT_VIRTUAL_THRESHOLD = 60;

export interface ComputeVirtualRangeParams {
  totalCount: number;
  scrollTop: number;
  viewportHeight: number;
  rowHeight: number;
  overscan?: number;
  threshold?: number;
}

export interface VirtualRangeResult {
  isVirtualized: boolean;
  startIndex: number;
  endIndex: number;
  topSpacerHeight: number;
  bottomSpacerHeight: number;
  totalHeight: number;
}

/**
 * Pure calculation for fixed-height row virtualization.
 *
 * Bypasses virtualization whenever `totalCount <= threshold`, `viewportHeight <= 0`,
 * or `rowHeight <= 0`, rendering the full `[0, totalCount)` range with zero spacers.
 */
export function computeVirtualRange(
  params: ComputeVirtualRangeParams
): VirtualRangeResult {
  const safeTotal = Number.isFinite(params.totalCount)
    ? Math.max(0, Math.floor(params.totalCount))
    : 0;
  const safeRowHeight =
    Number.isFinite(params.rowHeight) && params.rowHeight > 0
      ? params.rowHeight
      : 0;
  const safeOverscan = Number.isFinite(params.overscan)
    ? Math.max(0, Math.floor(params.overscan!))
    : DEFAULT_VIRTUAL_OVERSCAN;
  const safeThreshold = Number.isFinite(params.threshold)
    ? Math.max(0, Math.floor(params.threshold!))
    : DEFAULT_VIRTUAL_THRESHOLD;
  const safeViewportHeight = Number.isFinite(params.viewportHeight)
    ? params.viewportHeight
    : 0;
  const safeScrollTop = Number.isFinite(params.scrollTop)
    ? Math.max(0, params.scrollTop)
    : 0;

  const totalHeight = safeTotal * safeRowHeight;

  if (
    safeTotal === 0 ||
    safeRowHeight <= 0 ||
    safeTotal <= safeThreshold ||
    safeViewportHeight <= 0
  ) {
    return {
      isVirtualized: false,
      startIndex: 0,
      endIndex: safeTotal,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0,
      totalHeight,
    };
  }

  const startIndex = Math.max(
    0,
    Math.min(safeTotal, Math.floor(safeScrollTop / safeRowHeight) - safeOverscan)
  );
  const endIndex = Math.min(
    safeTotal,
    Math.ceil((safeScrollTop + safeViewportHeight) / safeRowHeight) +
      safeOverscan
  );

  const topSpacerHeight = startIndex * safeRowHeight;
  const bottomSpacerHeight = Math.max(0, (safeTotal - endIndex) * safeRowHeight);

  return {
    isVirtualized: true,
    startIndex,
    endIndex,
    topSpacerHeight,
    bottomSpacerHeight,
    totalHeight,
  };
}

export interface UseVirtualRowsOptions {
  totalCount: number;
  rowHeight: number;
  overscan?: number;
  threshold?: number;
  enabled?: boolean;
}

export interface VirtualContainerRef {
  (node: HTMLDivElement | null): void;
  current: HTMLDivElement | null;
}

export interface UseVirtualRowsResult extends VirtualRangeResult {
  containerRef: VirtualContainerRef;
  onScroll: React.UIEventHandler<HTMLDivElement>;
}

/**
 * Zero-dependency React hook for virtualizing large HTML tables and lists.
 *
 * Uses a callback-backed container ref (also exposing `.current`), ResizeObserver
 * with graceful fallback in non-DOM/test environments, and passive
 * requestAnimationFrame-throttled scroll synchronization.
 */
export function useVirtualRows({
  totalCount,
  rowHeight,
  overscan = DEFAULT_VIRTUAL_OVERSCAN,
  threshold = DEFAULT_VIRTUAL_THRESHOLD,
  enabled = true,
}: UseVirtualRowsOptions): UseVirtualRowsResult {
  const [containerEl, setContainerEl] = useState<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState<number>(0);
  const [viewportHeight, setViewportHeight] = useState<number>(0);

  const rafIdRef = useRef<number | null>(null);
  const pendingScrollTopRef = useRef<number>(0);

  const containerRef = useMemo<VirtualContainerRef>(() => {
    const refFn = ((node: HTMLDivElement | null) => {
      refFn.current = node;
      setContainerEl((prev) => (prev === node ? prev : node));
    }) as VirtualContainerRef;
    refFn.current = null;
    return refFn;
  }, []);

  const scheduleScrollSync = useCallback((nextScrollTop: number) => {
    pendingScrollTopRef.current = Math.max(0, nextScrollTop);
    if (rafIdRef.current !== null) return;

    if (typeof requestAnimationFrame === "function") {
      rafIdRef.current = requestAnimationFrame(() => {
        rafIdRef.current = null;
        const value = pendingScrollTopRef.current;
        setScrollTop((prev) => (prev === value ? prev : value));
      });
    } else {
      const value = pendingScrollTopRef.current;
      setScrollTop((prev) => (prev === value ? prev : value));
    }
  }, []);

  const onScroll = useCallback<React.UIEventHandler<HTMLDivElement>>(
    (e) => {
      scheduleScrollSync(e.currentTarget.scrollTop);
    },
    [scheduleScrollSync]
  );

  const shouldObserve =
    enabled && Number.isFinite(totalCount) && totalCount > threshold;

  useEffect(() => {
    if (!shouldObserve || !containerEl) {
      setViewportHeight((prev) => (prev === 0 ? prev : 0));
      setScrollTop((prev) => (prev === 0 ? prev : 0));
      return;
    }

    const measure = () => {
      const nextHeight = containerEl.clientHeight;
      setViewportHeight((prev) => (prev === nextHeight ? prev : nextHeight));
      const nextScroll = Math.max(0, containerEl.scrollTop);
      setScrollTop((prev) => (prev === nextScroll ? prev : nextScroll));
    };

    measure();

    const handleNativeScroll = () => {
      scheduleScrollSync(containerEl.scrollTop);
    };
    containerEl.addEventListener("scroll", handleNativeScroll, {
      passive: true,
    });

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(() => {
        const nextHeight = containerEl.clientHeight;
        setViewportHeight((prev) => (prev === nextHeight ? prev : nextHeight));
      });
      observer.observe(containerEl);
    } else if (typeof window !== "undefined") {
      window.addEventListener("resize", measure);
    }

    return () => {
      containerEl.removeEventListener("scroll", handleNativeScroll);
      if (observer) {
        observer.disconnect();
      } else if (typeof window !== "undefined") {
        window.removeEventListener("resize", measure);
      }
      if (
        rafIdRef.current !== null &&
        typeof cancelAnimationFrame === "function"
      ) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [containerEl, shouldObserve, totalCount, rowHeight, scheduleScrollSync]);

  const range = useMemo<VirtualRangeResult>(() => {
    if (!enabled) {
      const safeTotal = Number.isFinite(totalCount)
        ? Math.max(0, Math.floor(totalCount))
        : 0;
      const safeRowHeight =
        Number.isFinite(rowHeight) && rowHeight > 0 ? rowHeight : 0;
      return {
        isVirtualized: false,
        startIndex: 0,
        endIndex: safeTotal,
        topSpacerHeight: 0,
        bottomSpacerHeight: 0,
        totalHeight: safeTotal * safeRowHeight,
      };
    }

    return computeVirtualRange({
      totalCount,
      scrollTop,
      viewportHeight,
      rowHeight,
      overscan,
      threshold,
    });
  }, [enabled, totalCount, scrollTop, viewportHeight, rowHeight, overscan, threshold]);

  return {
    containerRef,
    ...range,
    onScroll,
  };
}
