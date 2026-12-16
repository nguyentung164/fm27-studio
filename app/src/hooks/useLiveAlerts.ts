import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { bridgeApi, desktopApi } from "../api";
import type {
  DevSnapshot,
  LiveAlertCategory,
  LiveAlertItem,
  LiveAlertPrefs,
  RamReleaseClauseHit,
  SquadPlayer,
} from "../types";
import {
  DEFAULT_LIVE_ALERT_PREFS,
  evaluateLiveAlerts,
  sanitizeLiveAlertPrefs,
} from "../utils/liveAlerts";

export interface UseLiveAlertsParams {
  connected: boolean;
  saveGuid?: number;
  currentGameDate?: string;
  currencySymbol?: string;
  squad: SquadPlayer[];
  devSnapshots?: DevSnapshot[];
  pauseAutoScan?: boolean;
}

export interface UseLiveAlertsResult {
  alerts: LiveAlertItem[];
  unreadCount: number;
  prefs: LiveAlertPrefs;
  loadingClauses: boolean;
  markRead: (id: string) => void;
  markAllRead: () => void;
  dismissAlert: (id: string) => void;
  resetDismissed: () => void;
  updatePrefs: (
    patch:
      | Partial<LiveAlertPrefs>
      | ((prev: LiveAlertPrefs) => LiveAlertPrefs)
  ) => void;
  toggleCategory: (category: LiveAlertCategory) => void;
  refreshReleaseClauseAlerts: () => Promise<number>;
}

const AUTO_SCAN_DEBOUNCE_MS = 900;

export function useLiveAlerts({
  connected,
  saveGuid,
  currentGameDate,
  currencySymbol = "£",
  squad,
  devSnapshots,
  pauseAutoScan = false,
}: UseLiveAlertsParams): UseLiveAlertsResult {
  const [prefs, setPrefs] = useState<LiveAlertPrefs>(() =>
    sanitizeLiveAlertPrefs(DEFAULT_LIVE_ALERT_PREFS)
  );
  const [hydrated, setHydrated] = useState(false);
  const [releaseClauses, setReleaseClauses] = useState<RamReleaseClauseHit[]>(
    []
  );
  const [loadingClauses, setLoadingClauses] = useState(false);

  const hydratedRef = useRef(false);
  const lastAutoScanKeyRef = useRef<string | null>(null);
  const scanSeqRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // 1. Hydrate LiveAlertPrefs from studio store ("alerts.json")
  useEffect(() => {
    let active = true;
    desktopApi
      .loadStudioStore<LiveAlertPrefs>("alerts.json", DEFAULT_LIVE_ALERT_PREFS)
      .then((loaded) => {
        if (!active) return;
        setPrefs(sanitizeLiveAlertPrefs(loaded));
        hydratedRef.current = true;
        setHydrated(true);
      })
      .catch(() => {
        if (!active) return;
        hydratedRef.current = true;
        setHydrated(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // 2. Auto-persist preference updates once hydrated
  const persistPrefs = useCallback((next: LiveAlertPrefs) => {
    if (!hydratedRef.current) return;
    desktopApi.saveStudioStore("alerts.json", next).catch(() => {
      // Ignore transient disk write failures; localStorage mirror is updated inside api.ts
    });
  }, []);

  const updatePrefs = useCallback(
    (
      patch:
        | Partial<LiveAlertPrefs>
        | ((prev: LiveAlertPrefs) => LiveAlertPrefs)
    ) => {
      setPrefs((prev) => {
        const merged =
          typeof patch === "function"
            ? patch(prev)
            : {
                ...prev,
                ...patch,
                categories: patch.categories
                  ? { ...prev.categories, ...patch.categories }
                  : prev.categories,
              };
        const sanitized = sanitizeLiveAlertPrefs(merged);
        persistPrefs(sanitized);
        return sanitized;
      });
    },
    [persistPrefs]
  );

  // 3. Lightweight guarded RAM release-clause scanner
  const runReleaseClauseScan = useCallback(
    async (maxFee: number, minPa: number): Promise<number> => {
      if (!connected) return 0;
      const seq = ++scanSeqRef.current;
      setLoadingClauses(true);
      try {
        const res = await bridgeApi.getRamReleaseClauses({
          maxFee,
          minPa,
          limit: 40,
        });
        if (!mountedRef.current || seq !== scanSeqRef.current) return 0;
        if (res && res.ok && Array.isArray(res.items)) {
          setReleaseClauses(res.items);
          return res.items.length;
        }
        return 0;
      } catch {
        return 0;
      } finally {
        if (mountedRef.current && seq === scanSeqRef.current) {
          setLoadingClauses(false);
        }
      }
    },
    [connected]
  );

  const normalizedSaveGuid =
    typeof saveGuid === "number" && Number.isFinite(saveGuid)
      ? Math.trunc(saveGuid)
      : 0;
  const normalizedGameDate = (currentGameDate ?? "").trim();

  // Reset scan cache when disconnecting or switching saves
  useEffect(() => {
    if (!connected) {
      lastAutoScanKeyRef.current = null;
      return;
    }
    setReleaseClauses([]);
    lastAutoScanKeyRef.current = null;
  }, [connected, normalizedSaveGuid]);

  // Single debounced background scan per (saveGuid, currentGameDate, thresholds)
  useEffect(() => {
    if (
      !connected ||
      !hydrated ||
      pauseAutoScan ||
      !prefs.enabled ||
      !prefs.categories.release_clause
    ) {
      return;
    }

    const scanKey = `${normalizedSaveGuid}::${normalizedGameDate}::${prefs.maxReleaseFee}::${prefs.minReleaseClausePa}`;
    if (lastAutoScanKeyRef.current === scanKey) {
      return;
    }

    const timer = window.setTimeout(() => {
      lastAutoScanKeyRef.current = scanKey;
      void runReleaseClauseScan(prefs.maxReleaseFee, prefs.minReleaseClausePa);
    }, AUTO_SCAN_DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
    };
  }, [
    connected,
    hydrated,
    pauseAutoScan,
    normalizedSaveGuid,
    normalizedGameDate,
    prefs.enabled,
    prefs.categories.release_clause,
    prefs.maxReleaseFee,
    prefs.minReleaseClausePa,
    runReleaseClauseScan,
  ]);

  const refreshReleaseClauseAlerts = useCallback(async (): Promise<number> => {
    if (!connected) return 0;
    const scanKey = `${normalizedSaveGuid}::${normalizedGameDate}::${prefs.maxReleaseFee}::${prefs.minReleaseClausePa}`;
    lastAutoScanKeyRef.current = scanKey;
    return runReleaseClauseScan(prefs.maxReleaseFee, prefs.minReleaseClausePa);
  }, [
    connected,
    normalizedSaveGuid,
    normalizedGameDate,
    prefs.maxReleaseFee,
    prefs.minReleaseClausePa,
    runReleaseClauseScan,
  ]);

  // 4. Evaluate deterministic alerts across all 5 categories
  const alerts = useMemo<LiveAlertItem[]>(() => {
    return evaluateLiveAlerts({
      saveGuid: normalizedSaveGuid,
      currentGameDate: normalizedGameDate || undefined,
      currencySymbol,
      squad,
      devSnapshots,
      releaseClauses,
      prefs,
    });
  }, [
    normalizedSaveGuid,
    normalizedGameDate,
    currencySymbol,
    squad,
    devSnapshots,
    releaseClauses,
    prefs,
  ]);

  const unreadCount = useMemo(() => {
    if (!prefs.enabled || alerts.length === 0) return 0;
    const readSet = new Set(prefs.readIds);
    let count = 0;
    for (const item of alerts) {
      if (!readSet.has(item.id)) count += 1;
    }
    return count;
  }, [alerts, prefs.enabled, prefs.readIds]);

  const markRead = useCallback(
    (id: string) => {
      const cleanId = id.trim();
      if (!cleanId) return;
      updatePrefs((prev) => {
        if (prev.readIds.includes(cleanId)) return prev;
        return {
          ...prev,
          readIds: [...prev.readIds, cleanId],
        };
      });
    },
    [updatePrefs]
  );

  const markAllRead = useCallback(() => {
    if (alerts.length === 0) return;
    const activeIds = alerts.map((a) => a.id);
    updatePrefs((prev) => ({
      ...prev,
      readIds: Array.from(new Set([...prev.readIds, ...activeIds])),
    }));
  }, [alerts, updatePrefs]);

  const dismissAlert = useCallback(
    (id: string) => {
      const cleanId = id.trim();
      if (!cleanId) return;
      updatePrefs((prev) => ({
        ...prev,
        dismissedIds: prev.dismissedIds.includes(cleanId)
          ? prev.dismissedIds
          : [...prev.dismissedIds, cleanId],
        readIds: prev.readIds.includes(cleanId)
          ? prev.readIds
          : [...prev.readIds, cleanId],
      }));
    },
    [updatePrefs]
  );

  const resetDismissed = useCallback(() => {
    updatePrefs((prev) => ({
      ...prev,
      dismissedIds: [],
    }));
  }, [updatePrefs]);

  const toggleCategory = useCallback(
    (category: LiveAlertCategory) => {
      updatePrefs((prev) => ({
        ...prev,
        categories: {
          ...prev.categories,
          [category]: !prev.categories[category],
        },
      }));
    },
    [updatePrefs]
  );

  return {
    alerts,
    unreadCount,
    prefs,
    loadingClauses,
    markRead,
    markAllRead,
    dismissAlert,
    resetDismissed,
    updatePrefs,
    toggleCategory,
    refreshReleaseClauseAlerts,
  };
}
