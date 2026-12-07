import { useCallback, useRef } from "react";
import type { RefObject } from "react";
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

interface AnalyticsCacheEntry {
  scopeKey: string;
  ts: number;
  data: unknown;
}

interface AnalyticsInflightEntry {
  scopeKey: string;
  promise: Promise<unknown>;
}

export interface UseAnalyticsCacheResult {
  fetchCached: <T>(
    endpoint: string,
    fetcher: () => Promise<T | null>,
    force?: boolean
  ) => Promise<T | null>;
  getCached: <T>(endpoint: string) => T | null;
  invalidate: (endpoint?: string) => void;
}

/**
 * Scope-keyed TTL cache with in-flight promise deduplication for FM27 analytics views
 * (tactics, datahub, finances, dynamics, fixtures).
 */
export function useAnalyticsCache(
  statusRef: RefObject<StatusResponse | null>,
  ttlMs: number = DEFAULT_ANALYTICS_TTL_MS
): UseAnalyticsCacheResult {
  const cacheRef = useRef<Map<string, AnalyticsCacheEntry>>(new Map());
  const inflightRef = useRef<Map<string, AnalyticsInflightEntry>>(new Map());

  const invalidate = useCallback((endpoint?: string) => {
    if (endpoint) {
      cacheRef.current.delete(endpoint);
      inflightRef.current.delete(endpoint);
    } else {
      cacheRef.current.clear();
      inflightRef.current.clear();
    }
  }, []);

  const getCached = useCallback(
    <T,>(endpoint: string): T | null => {
      const st = statusRef.current;
      if (!st?.ready) return null;
      const scopeKey = buildAnalyticsScopeKey(st);
      const hit = cacheRef.current.get(endpoint);
      if (hit && hit.scopeKey === scopeKey && Date.now() - hit.ts < ttlMs) {
        return hit.data as T;
      }
      return null;
    },
    [statusRef, ttlMs]
  );

  const fetchCached = useCallback(
    async <T,>(
      endpoint: string,
      fetcher: () => Promise<T | null>,
      force = false
    ): Promise<T | null> => {
      const st = statusRef.current;
      if (!st?.ready) return null;

      const scopeKey = buildAnalyticsScopeKey(st);
      const now = Date.now();

      if (!force) {
        const hit = cacheRef.current.get(endpoint);
        if (hit && hit.scopeKey === scopeKey && now - hit.ts < ttlMs) {
          return hit.data as T;
        }
        const inflight = inflightRef.current.get(endpoint);
        if (inflight && inflight.scopeKey === scopeKey) {
          return (await inflight.promise) as T | null;
        }
      }

      const inflightEntry: AnalyticsInflightEntry = {
        scopeKey,
        promise: Promise.resolve(null),
      };

      const promise = (async (): Promise<T | null> => {
        try {
          const res = await fetcher();
          const latestStatus = statusRef.current;
          const stillSameScope =
            Boolean(latestStatus?.ready) &&
            buildAnalyticsScopeKey(latestStatus) === scopeKey;
          if (
            stillSameScope &&
            res &&
            typeof res === "object" &&
            (res as { ok?: boolean }).ok !== false
          ) {
            cacheRef.current.set(endpoint, {
              scopeKey,
              ts: Date.now(),
              data: res,
            });
          }
          return res;
        } finally {
          if (inflightRef.current.get(endpoint) === inflightEntry) {
            inflightRef.current.delete(endpoint);
          }
        }
      })();

      inflightEntry.promise = promise;
      inflightRef.current.set(endpoint, inflightEntry);
      return promise;
    },
    [statusRef, ttlMs]
  );

  return { fetchCached, getCached, invalidate };
}
