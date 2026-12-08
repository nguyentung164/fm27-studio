import { useCallback, useEffect, useRef } from "react";
import type { RefObject } from "react";
import { bridgeApi } from "../api";
import type { StatusResponse } from "../types";

export const DEFAULT_ANALYTICS_TTL_MS = 45_000;

/**
 * Builds the cache scope key for analytics endpoints.
 * Automatically invalidates cached analytics whenever the active save,
 * in-game date, or managed club changes.
 */
export function buildAnalyticsScopeKey(status: StatusResponse | null): string {
  if (!status) return "";
  return `${status.saveGuid ?? 0}:${status.gameDate ?? ""}:${status.club?.uid ?? 0}:${status.club?.name ?? ""}`;
}

export interface AnalyticsFetchContext {
  signal: AbortSignal;
  cancelRequestId?: string;
}

export interface AnalyticsFetchOptions {
  cancelRequestId?: string;
}

interface AnalyticsCacheEntry {
  scopeKey: string;
  ts: number;
  data: unknown;
}

interface AnalyticsInflightEntry {
  scopeKey: string;
  seq: number;
  controller: AbortController;
  cancelRequestId?: string;
  cancelled: boolean;
  promise: Promise<unknown>;
}

export interface UseAnalyticsCacheResult {
  fetchCached: <T>(
    endpoint: string,
    fetcher: (ctx: AnalyticsFetchContext) => Promise<T | null>,
    force?: boolean,
    options?: AnalyticsFetchOptions
  ) => Promise<T | null>;
  getCached: <T>(endpoint: string) => T | null;
  invalidate: (endpoint?: string) => void;
  cancel: (endpoint?: string) => void;
}

export interface AnalyticsCacheController extends UseAnalyticsCacheResult {
  dispose: () => void;
  resetActive: () => void;
}

/**
 * Pure controller powering `useAnalyticsCache`: scope-keyed TTL cache, in-flight
 * deduplication, superseding/unmount AbortController + sequence cancellation, and
 * best-effort Bridge `/api/cancel` dispatch when `cancelRequestId` is supplied.
 */
export function createAnalyticsCacheController(
  getStatus: () => StatusResponse | null,
  ttlMs: number | (() => number) = DEFAULT_ANALYTICS_TTL_MS,
  cancelBridgeRequest: (reqId: string) => Promise<void> = bridgeApi.cancelRequest
): AnalyticsCacheController {
  const cache = new Map<string, AnalyticsCacheEntry>();
  const inflight = new Map<string, AnalyticsInflightEntry>();
  const latestSeqByEndpoint = new Map<string, number>();
  let seqCounter = 0;
  let disposed = false;

  const resolveTtl = (): number =>
    typeof ttlMs === "function" ? ttlMs() : ttlMs;

  const cancelEntry = (entry: AnalyticsInflightEntry): void => {
    if (entry.cancelled) return;
    entry.cancelled = true;
    entry.controller.abort();
    if (entry.cancelRequestId) {
      Promise.resolve(cancelBridgeRequest(entry.cancelRequestId)).catch(() => {
        // Best-effort cancellation; never surface cancel errors
      });
    }
  };

  const cancel = (endpoint?: string): void => {
    if (endpoint) {
      const existing = inflight.get(endpoint);
      if (existing) {
        cancelEntry(existing);
        inflight.delete(endpoint);
      }
      seqCounter += 1;
      latestSeqByEndpoint.set(endpoint, seqCounter);
      return;
    }
    for (const entry of inflight.values()) {
      cancelEntry(entry);
    }
    inflight.clear();
    seqCounter += 1;
    for (const key of latestSeqByEndpoint.keys()) {
      latestSeqByEndpoint.set(key, seqCounter);
    }
  };

  const invalidate = (endpoint?: string): void => {
    if (endpoint) {
      cache.delete(endpoint);
      cancel(endpoint);
    } else {
      cache.clear();
      cancel();
    }
  };

  const getCached = <T,>(endpoint: string): T | null => {
    const st = getStatus();
    if (!st?.ready) return null;
    const scopeKey = buildAnalyticsScopeKey(st);
    const hit = cache.get(endpoint);
    if (hit && hit.scopeKey === scopeKey && Date.now() - hit.ts < resolveTtl()) {
      return hit.data as T;
    }
    return null;
  };

  const fetchCached = async <T,>(
    endpoint: string,
    fetcher: (ctx: AnalyticsFetchContext) => Promise<T | null>,
    force = false,
    options?: AnalyticsFetchOptions
  ): Promise<T | null> => {
    if (disposed) return null;
    const st = getStatus();
    if (!st?.ready) return null;

    const scopeKey = buildAnalyticsScopeKey(st);
    const now = Date.now();

    if (!force) {
      const hit = cache.get(endpoint);
      if (hit && hit.scopeKey === scopeKey && now - hit.ts < resolveTtl()) {
        return hit.data as T;
      }
      const existing = inflight.get(endpoint);
      if (existing && !existing.cancelled && existing.scopeKey === scopeKey) {
        return (await existing.promise) as T | null;
      }
    }

    // Supersede any existing in-flight request for this endpoint (force reload or scope change)
    const previous = inflight.get(endpoint);
    if (previous) {
      cancelEntry(previous);
      inflight.delete(endpoint);
    }

    seqCounter += 1;
    const reqSeq = seqCounter;
    latestSeqByEndpoint.set(endpoint, reqSeq);

    const controller = new AbortController();
    const cancelRequestId =
      typeof options?.cancelRequestId === "string" &&
      options.cancelRequestId.trim()
        ? options.cancelRequestId.trim()
        : undefined;

    const inflightEntry: AnalyticsInflightEntry = {
      scopeKey,
      seq: reqSeq,
      controller,
      cancelRequestId,
      cancelled: false,
      promise: Promise.resolve(null),
    };

    const isStale = (): boolean =>
      disposed ||
      inflightEntry.cancelled ||
      controller.signal.aborted ||
      latestSeqByEndpoint.get(endpoint) !== reqSeq;

    const promise = (async (): Promise<T | null> => {
      try {
        const res = await fetcher({
          signal: controller.signal,
          cancelRequestId,
        });
        if (isStale()) {
          return null;
        }
        const latestStatus = getStatus();
        const stillSameScope =
          Boolean(latestStatus?.ready) &&
          buildAnalyticsScopeKey(latestStatus) === scopeKey;
        if (
          stillSameScope &&
          res &&
          typeof res === "object" &&
          (res as { ok?: boolean }).ok !== false
        ) {
          cache.set(endpoint, {
            scopeKey,
            ts: Date.now(),
            data: res,
          });
        }
        return res;
      } catch (err) {
        if (isStale()) {
          return null;
        }
        throw err;
      } finally {
        if (inflight.get(endpoint) === inflightEntry) {
          inflight.delete(endpoint);
        }
      }
    })();

    inflightEntry.promise = promise;
    inflight.set(endpoint, inflightEntry);
    return promise;
  };

  const dispose = (): void => {
    disposed = true;
    cancel();
  };

  const resetActive = (): void => {
    disposed = false;
  };

  return {
    fetchCached,
    getCached,
    invalidate,
    cancel,
    dispose,
    resetActive,
  };
}

/**
 * Scope-keyed TTL cache with in-flight promise deduplication and cancellation
 * for FM27 analytics views (tactics, datahub, finances, dynamics, fixtures).
 */
export function useAnalyticsCache(
  statusRef: RefObject<StatusResponse | null>,
  ttlMs: number = DEFAULT_ANALYTICS_TTL_MS
): UseAnalyticsCacheResult {
  const statusRefHolder = useRef(statusRef);
  statusRefHolder.current = statusRef;

  const ttlRef = useRef(ttlMs);
  ttlRef.current = ttlMs;

  const controllerRef = useRef<AnalyticsCacheController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createAnalyticsCacheController(
      () => statusRefHolder.current.current,
      () => ttlRef.current
    );
  }

  useEffect(() => {
    const ctrl = controllerRef.current;
    ctrl?.resetActive();
    return () => {
      ctrl?.dispose();
    };
  }, []);

  const fetchCached = useCallback(
    <T,>(
      endpoint: string,
      fetcher: (ctx: AnalyticsFetchContext) => Promise<T | null>,
      force = false,
      options?: AnalyticsFetchOptions
    ): Promise<T | null> => {
      return controllerRef.current!.fetchCached(
        endpoint,
        fetcher,
        force,
        options
      );
    },
    []
  );

  const getCached = useCallback(<T,>(endpoint: string): T | null => {
    return controllerRef.current!.getCached<T>(endpoint);
  }, []);

  const invalidate = useCallback((endpoint?: string) => {
    controllerRef.current!.invalidate(endpoint);
  }, []);

  const cancel = useCallback((endpoint?: string) => {
    controllerRef.current!.cancel(endpoint);
  }, []);

  return { fetchCached, getCached, invalidate, cancel };
}
