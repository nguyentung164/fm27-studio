import { useEffect, useMemo, useRef } from "react";
import type { DevSnapshot, SquadPlayer } from "../types";

// ---------------------------------------------------------------------------
// Monthly Automatic Squad CA/PA Snapshot Hook
// Pure month-key check directly against DevSnapshot[] (zero circular imports)
// ---------------------------------------------------------------------------

const MONTH_ABBR: Readonly<Record<string, number>> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

/**
 * Extracts a canonical `YYYY-MM` month key from FM27 `gameDate` strings
 * (`YYYY-MM-DD`, `YYYY-MM`, `DD/MM/YYYY`, `"15 Mar 2027"`, etc.).
 */
export function extractGameMonthKey(gameDate?: string): string | null {
  const s = (gameDate ?? "").trim();
  if (!s) return null;

  const iso = /^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?(?:[T\s].*)?$/.exec(s);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    if (y >= 1900 && y <= 2200 && m >= 1 && m <= 12) {
      return `${y}-${String(m).padStart(2, "0")}`;
    }
    return null;
  }

  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s);
  if (dmy) {
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (y >= 1900 && y <= 2200 && m >= 1 && m <= 12) {
      return `${y}-${String(m).padStart(2, "0")}`;
    }
    return null;
  }

  const textDate = /([A-Za-z]{3,9})\s+(\d{1,2},?\s+)?(\d{4})/.exec(s);
  if (textDate) {
    const m = MONTH_ABBR[textDate[1].slice(0, 3).toLowerCase()];
    const y = Number(textDate[3]);
    if (m && y >= 1900 && y <= 2200) {
      return `${y}-${String(m).padStart(2, "0")}`;
    }
  }

  return null;
}

/**
 * Normalizes a `gameDate` string to `YYYY-MM-DD` when possible so chronological
 * sorting and `(saveGuid, uid, gameDate)` deduplication remain consistent.
 */
export function normalizeAutoSnapshotDate(gameDate?: string): string | null {
  const s = (gameDate ?? "").trim();
  if (!s) return null;

  const isoFull = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(s);
  if (isoFull) {
    const y = Number(isoFull[1]);
    const m = Number(isoFull[2]);
    const d = Number(isoFull[3]);
    if (y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
    return null;
  }

  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(s);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (y >= 1900 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
    return null;
  }

  const monthKey = extractGameMonthKey(s);
  return monthKey ? `${monthKey}-01` : null;
}

/**
 * Pure check against `devSnapshots` for whether any snapshot already exists
 * for `(saveGuid, YYYY-MM)`.
 */
export function hasMonthlySnapshotForSave(
  devSnapshots: readonly DevSnapshot[],
  saveGuid: number,
  monthKey: string
): boolean {
  if (!Array.isArray(devSnapshots) || !monthKey || !Number.isFinite(saveGuid)) {
    return false;
  }
  for (const snap of devSnapshots) {
    if (!snap || snap.saveGuid !== saveGuid) continue;
    if (extractGameMonthKey(snap.gameDate) === monthKey) {
      return true;
    }
  }
  return false;
}

/**
 * Builds lightweight CA/PA development snapshots for the current squad.
 */
export function buildLightweightSquadSnapshots(
  squad: readonly SquadPlayer[],
  saveGuid: number,
  gameDate: string,
  capturedAt: number = Date.now()
): DevSnapshot[] {
  if (!Array.isArray(squad) || squad.length === 0) return [];
  const safeGuid =
    typeof saveGuid === "number" && Number.isFinite(saveGuid)
      ? Math.trunc(saveGuid)
      : 0;
  if (safeGuid <= 0) return [];

  const normalizedDate = normalizeAutoSnapshotDate(gameDate);
  if (!normalizedDate) return [];

  const seenUids = new Set<number>();
  const snapshots: DevSnapshot[] = [];

  for (const player of squad) {
    if (
      !player ||
      typeof player.uid !== "number" ||
      !Number.isFinite(player.uid) ||
      player.uid <= 0 ||
      !player.refKey
    ) {
      continue;
    }
    const uid = Math.trunc(player.uid);
    if (seenUids.has(uid)) continue;
    seenUids.add(uid);

    const ca =
      typeof player.ca === "number" && Number.isFinite(player.ca)
        ? Math.round(player.ca)
        : 0;
    const pa =
      typeof player.pa === "number" && Number.isFinite(player.pa)
        ? Math.round(player.pa)
        : 0;
    const age =
      typeof player.age === "number" &&
      Number.isFinite(player.age) &&
      player.age > 0
        ? Math.round(player.age)
        : undefined;

    snapshots.push({
      id: `${safeGuid}::${uid}::${normalizedDate}`,
      saveGuid: safeGuid,
      uid,
      refKey: player.refKey,
      name: player.name,
      gameDate: normalizedDate,
      capturedAt,
      ca,
      pa,
      ...(age !== undefined ? { age } : {}),
      attrs: {},
    });
  }

  return snapshots;
}

export interface UseAutoSquadSnapshotOptions {
  enabled: boolean;
  connected: boolean;
  saveGuid?: number;
  gameDate?: string;
  squad: readonly SquadPlayer[];
  devSnapshots: readonly DevSnapshot[];
  onAppendSnapshots: (snapshots: DevSnapshot[]) => void | Promise<void>;
}

export interface UseAutoSquadSnapshotResult {
  currentMonthKey: string | null;
  hasCurrentMonthSnapshot: boolean;
}

/**
 * Checks once per `(saveGuid, YYYY-MM)` whether a monthly auto-snapshot is
 * needed and captures a lightweight squad CA/PA snapshot whenever the in-game
 * calendar advances into a new month.
 */
export function useAutoSquadSnapshot(
  opts: UseAutoSquadSnapshotOptions
): UseAutoSquadSnapshotResult {
  const {
    enabled,
    connected,
    saveGuid,
    gameDate,
    squad,
    devSnapshots,
    onAppendSnapshots,
  } = opts;

  const safeGuid =
    typeof saveGuid === "number" && Number.isFinite(saveGuid) && saveGuid > 0
      ? Math.trunc(saveGuid)
      : 0;

  const currentMonthKey = useMemo(
    () => extractGameMonthKey(gameDate),
    [gameDate]
  );

  const hasCurrentMonthSnapshot = useMemo(() => {
    if (!safeGuid || !currentMonthKey) return false;
    return hasMonthlySnapshotForSave(devSnapshots, safeGuid, currentMonthKey);
  }, [devSnapshots, safeGuid, currentMonthKey]);

  const onAppendRef = useRef(onAppendSnapshots);
  onAppendRef.current = onAppendSnapshots;

  const processedScopeKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!enabled || !connected || !safeGuid || !currentMonthKey || !gameDate) {
      return;
    }
    if (!Array.isArray(squad) || squad.length === 0) {
      return;
    }

    const scopeKey = `${safeGuid}::${currentMonthKey}`;
    if (processedScopeKeysRef.current.has(scopeKey)) {
      return;
    }

    if (hasCurrentMonthSnapshot) {
      processedScopeKeysRef.current.add(scopeKey);
      return;
    }

    const snapshots = buildLightweightSquadSnapshots(
      squad,
      safeGuid,
      gameDate
    );
    if (snapshots.length === 0) {
      return;
    }

    processedScopeKeysRef.current.add(scopeKey);

    Promise.resolve(onAppendRef.current(snapshots)).catch(() => {
      // Allow retry if persistence failed
      processedScopeKeysRef.current.delete(scopeKey);
    });
  }, [
    enabled,
    connected,
    safeGuid,
    currentMonthKey,
    gameDate,
    squad,
    hasCurrentMonthSnapshot,
  ]);

  return {
    currentMonthKey,
    hasCurrentMonthSnapshot,
  };
}
