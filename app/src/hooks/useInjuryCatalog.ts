import { useCallback, useEffect, useRef, useState } from "react";
import { bridgeApi } from "../api";
import type { RamInjuryEntry } from "../types";

export interface UseInjuryCatalogResult {
  injuries: RamInjuryEntry[];
  loading: boolean;
  error: string | null;
  refresh: () => Promise<RamInjuryEntry[]>;
}

/**
 * Loads and caches the RAM injury catalog (`bridgeApi.getRamInjuries()`) once
 * when `connected` becomes true, handling errors gracefully and exposing a
 * manual `refresh()` trigger.
 */
export function useInjuryCatalog(connected: boolean): UseInjuryCatalogResult {
  const [injuries, setInjuries] = useState<RamInjuryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const loadedForConnectionRef = useRef(false);
  const reqSeqRef = useRef(0);
  const injuriesRef = useRef<RamInjuryEntry[]>(injuries);
  injuriesRef.current = injuries;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchCatalog = useCallback(async (): Promise<RamInjuryEntry[]> => {
    reqSeqRef.current += 1;
    const seq = reqSeqRef.current;

    if (mountedRef.current) {
      setLoading(true);
      setError(null);
    }

    try {
      const res = await bridgeApi.getRamInjuries();
      if (!mountedRef.current || reqSeqRef.current !== seq) {
        return injuriesRef.current;
      }

      if (res.ok) {
        const list = Array.isArray(res.injuries) ? res.injuries : [];
        setInjuries(list);
        setError(null);
        loadedForConnectionRef.current = true;
        return list;
      }

      setError(res.error || "Không thể tải danh mục chấn thương từ game.");
      loadedForConnectionRef.current = true;
      return injuriesRef.current;
    } catch (e) {
      if (!mountedRef.current || reqSeqRef.current !== seq) {
        return injuriesRef.current;
      }
      setError(
        e instanceof Error
          ? e.message
          : "Không thể tải danh mục chấn thương từ Bridge."
      );
      loadedForConnectionRef.current = true;
      return injuriesRef.current;
    } finally {
      if (mountedRef.current && reqSeqRef.current === seq) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!connected) {
      loadedForConnectionRef.current = false;
      return;
    }
    if (loadedForConnectionRef.current) {
      return;
    }
    loadedForConnectionRef.current = true;
    void fetchCatalog();
  }, [connected, fetchCatalog]);

  const refresh = useCallback(async (): Promise<RamInjuryEntry[]> => {
    if (!connected) {
      return injuriesRef.current;
    }
    return fetchCatalog();
  }, [connected, fetchCatalog]);

  return { injuries, loading, error, refresh };
}
