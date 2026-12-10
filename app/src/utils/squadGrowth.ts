import type { DevSnapshot, SquadPlayer } from "../types";
import {
  compareChronological,
  computeDevDiff,
  MAX_PLAYERS_PER_SAVE,
  MAX_SNAPSHOTS_PER_PLAYER,
  type DevAttrDelta,
} from "./devTracker";
import { effectivePotential } from "./fieldMeta";

// ---------------------------------------------------------------------------
// FM27 Squad Growth Board & Monthly Auto-Snapshot Engine
// ---------------------------------------------------------------------------

export const MAX_TOTAL_SQUAD_SNAPSHOTS = 1200;

export type SaveGuidInput = string | number;
export type SquadGrowthTrend = "rising" | "steady" | "declining" | "new";

export interface SquadGrowthRow {
  player: SquadPlayer;
  uid: number;
  refKey: string;
  name: string;
  position: string;
  age?: number;
  isNewgen: boolean;
  currentCa: number;
  currentPa: number;
  effectivePa: number;
  baselineDate: string | null;
  baselineCa: number | null;
  baselinePa: number | null;
  latestSnapshotDate: string | null;
  deltaCa: number;
  deltaPa: number;
  paHeadroom: number;
  snapshotCount: number;
  detailedSnapshotCount: number;
  netAttrGain: number;
  topGains: DevAttrDelta[];
  topDrops: DevAttrDelta[];
  trend: SquadGrowthTrend;
}

export interface SquadGrowthSummary {
  rows: SquadGrowthRow[];
  totalSquadCount: number;
  trackedCount: number;
  untrackedCount: number;
  risingCount: number;
  decliningCount: number;
  steadyCount: number;
  avgCaDelta: number;
  biggestRiser: SquadGrowthRow | null;
  biggestFaller: SquadGrowthRow | null;
  distinctDates: string[];
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

/**
 * Normalizes a string or numeric saveGuid into a deterministic positive integer
 * compatible with `DevSnapshot.saveGuid: number`. Returns `0` when missing/invalid.
 */
export function normalizeSaveGuid(
  saveGuid: SaveGuidInput | undefined | null
): number {
  if (typeof saveGuid === "number") {
    return Number.isFinite(saveGuid) && saveGuid > 0
      ? Math.trunc(saveGuid)
      : 0;
  }
  if (typeof saveGuid !== "string") return 0;

  const trimmed = saveGuid.trim();
  if (!trimmed) return 0;

  if (/^\d+$/.test(trimmed)) {
    const parsed = Number(trimmed);
    if (Number.isSafeInteger(parsed) && parsed > 0) {
      return parsed;
    }
    if (parsed === 0) return 0;
  }

  // Deterministic positive 31-bit FNV-1a hash for non-numeric save GUID strings
  let hash = 0x811c9dc5;
  for (let i = 0; i < trimmed.length; i += 1) {
    hash ^= trimmed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const positive = hash & 0x7fffffff;
  return positive > 0 ? positive : 1;
}

function isValidCalendarParts(year: number, month: number, day?: number): boolean {
  if (!Number.isInteger(year) || year < 1900 || year > 2200) return false;
  if (!Number.isInteger(month) || month < 1 || month > 12) return false;
  if (day === undefined) return true;
  if (!Number.isInteger(day) || day < 1 || day > 31) return false;

  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * Normalizes supported date strings (`YYYY-MM-DD`, `YYYY/MM/DD`, `DD/MM/YYYY`, `DD-MM-YYYY`, `DD.MM.YYYY`)
 * into canonical ISO `YYYY-MM-DD` (or `YYYY-MM` if month-only), returning the trimmed raw input as fallback.
 */
export function normalizeGameDateKey(gameDate?: string): string {
  const trimmed = (gameDate ?? "").trim();
  if (!trimmed) return "";

  // ISO YYYY-MM-DD or YYYY/MM/DD (also tolerates trailing timestamp like YYYY-MM-DDTHH:mm:ss)
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(trimmed);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    if (isValidCalendarParts(y, m, d)) {
      return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
    return "";
  }

  // DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(trimmed);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (isValidCalendarParts(y, m, d)) {
      return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
    return "";
  }

  // Month-only YYYY-MM or YYYY/MM
  const ym = /^(\d{4})[-/](\d{1,2})$/.exec(trimmed);
  if (ym) {
    const y = Number(ym[1]);
    const m = Number(ym[2]);
    if (isValidCalendarParts(y, m)) {
      return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
    }
    return "";
  }

  return trimmed;
}

/**
 * Extracts a canonical `"YYYY-MM"` month key from ISO (`YYYY-MM-DD`) or `DD/MM/YYYY` game dates.
 * Returns `null` for empty or invalid date inputs.
 */
export function extractGameMonthKey(gameDate?: string): string | null {
  const trimmed = (gameDate ?? "").trim();
  if (!trimmed) return null;

  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(trimmed);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    if (!isValidCalendarParts(y, m, d)) return null;
    return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
  }

  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(trimmed);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (!isValidCalendarParts(y, m, d)) return null;
    return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
  }

  const ym = /^(\d{4})[-/](\d{1,2})$/.exec(trimmed);
  if (ym) {
    const y = Number(ym[1]);
    const m = Number(ym[2]);
    if (!isValidCalendarParts(y, m)) return null;
    return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
  }

  return null;
}

/**
 * Returns `true` when `saveGuid` and `currentGameDate` are valid AND no snapshot
 * for this save has already been recorded in that `"YYYY-MM"` game month.
 */
export function shouldAutoCaptureSquadSnapshot(
  allSnapshots: DevSnapshot[],
  saveGuid: SaveGuidInput,
  currentGameDate?: string
): boolean {
  const targetGuid = normalizeSaveGuid(saveGuid);
  if (targetGuid <= 0) return false;

  const targetMonth = extractGameMonthKey(currentGameDate);
  if (!targetMonth) return false;

  if (!Array.isArray(allSnapshots) || allSnapshots.length === 0) {
    return true;
  }

  for (const snap of allSnapshots) {
    if (!snap) continue;
    if (normalizeSaveGuid(snap.saveGuid) !== targetGuid) continue;
    const snapMonth = extractGameMonthKey(snap.gameDate);
    if (snapMonth === targetMonth) {
      return false;
    }
  }

  return true;
}

function parseCapturedAtMs(capturedAtIso?: string | number): number {
  if (typeof capturedAtIso === "number" && Number.isFinite(capturedAtIso)) {
    return Math.trunc(capturedAtIso);
  }
  if (typeof capturedAtIso === "string" && capturedAtIso.trim()) {
    const parsed = Date.parse(capturedAtIso.trim());
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return Date.now();
}

function hasDetailedAttrs(attrs?: Record<string, number> | null): boolean {
  if (!attrs || typeof attrs !== "object") return false;
  return Object.keys(attrs).length > 0;
}

/**
 * Builds compact `DevSnapshot` records for every player in `squad` on `gameDate`.
 * If `existingSnapshots` is provided and already contains detailed 1–20 attributes
 * on the same `(saveGuid, uid, gameDate)`, those detailed attributes are preserved.
 */
export function buildSquadSnapshotsFromRoster(
  squad: SquadPlayer[],
  saveGuid: SaveGuidInput,
  gameDate: string,
  capturedAtIso?: string,
  existingSnapshots?: DevSnapshot[]
): DevSnapshot[] {
  if (!Array.isArray(squad) || squad.length === 0) return [];

  const guidNum = normalizeSaveGuid(saveGuid);
  const normalizedDate =
    normalizeGameDateKey(gameDate) || new Date().toISOString().slice(0, 10);
  const capturedAt = parseCapturedAtMs(capturedAtIso);

  const existingAttrsByUid = new Map<number, Record<string, number>>();
  if (Array.isArray(existingSnapshots)) {
    for (const snap of existingSnapshots) {
      if (!snap) continue;
      if (normalizeSaveGuid(snap.saveGuid) !== guidNum) continue;
      if (normalizeGameDateKey(snap.gameDate) !== normalizedDate) continue;
      if (hasDetailedAttrs(snap.attrs)) {
        existingAttrsByUid.set(snap.uid, { ...snap.attrs });
      }
    }
  }

  const seenUids = new Set<number>();
  const out: DevSnapshot[] = [];

  for (const p of squad) {
    if (!p || typeof p.uid !== "number" || !Number.isFinite(p.uid)) continue;
    if (seenUids.has(p.uid)) continue;
    seenUids.add(p.uid);

    const ca =
      typeof p.ca === "number" && Number.isFinite(p.ca) ? Math.round(p.ca) : 0;
    const pa =
      typeof p.pa === "number" && Number.isFinite(p.pa) ? Math.round(p.pa) : 0;
    const age =
      typeof p.age === "number" && Number.isFinite(p.age) && p.age > 0
        ? Math.round(p.age)
        : undefined;
    const preservedAttrs = existingAttrsByUid.get(p.uid);

    out.push({
      id: `${guidNum}::${p.uid}::${normalizedDate}`,
      saveGuid: guidNum,
      uid: p.uid,
      refKey: p.refKey,
      name: p.name,
      gameDate: normalizedDate,
      capturedAt,
      ca,
      pa,
      ...(age !== undefined ? { age } : {}),
      attrs: preservedAttrs ? { ...preservedAttrs } : {},
    });
  }

  return out;
}

function mergeTwoSnapshotsSameKey(
  prev: DevSnapshot,
  inc: DevSnapshot
): DevSnapshot {
  const prevAttrs = prev.attrs ?? {};
  const incAttrs = inc.attrs ?? {};
  const prevHasDetailed = hasDetailedAttrs(prevAttrs);
  const incHasDetailed = hasDetailedAttrs(incAttrs);

  let mergedAttrs: Record<string, number>;
  if (!incHasDetailed && prevHasDetailed) {
    // Compact roster snapshot MUST NOT wipe detailed EntityEditor attribute snapshots
    mergedAttrs = { ...prevAttrs };
  } else if (incHasDetailed && prevHasDetailed) {
    mergedAttrs = { ...prevAttrs, ...incAttrs };
  } else {
    mergedAttrs = { ...incAttrs };
  }

  const guidNum = normalizeSaveGuid(inc.saveGuid || prev.saveGuid);
  const normalizedDate =
    normalizeGameDateKey(inc.gameDate || prev.gameDate) ||
    (inc.gameDate ?? prev.gameDate ?? "").trim();

  const ca =
    typeof inc.ca === "number" && Number.isFinite(inc.ca) && inc.ca > 0
      ? Math.round(inc.ca)
      : prev.ca ?? 0;
  const pa =
    typeof inc.pa === "number" && Number.isFinite(inc.pa) && inc.pa !== 0
      ? Math.round(inc.pa)
      : prev.pa ?? 0;
  const age =
    typeof inc.age === "number" && Number.isFinite(inc.age) && inc.age > 0
      ? Math.round(inc.age)
      : prev.age;

  return {
    id: `${guidNum}::${inc.uid}::${normalizedDate}`,
    saveGuid: guidNum,
    uid: inc.uid,
    refKey: inc.refKey || prev.refKey,
    name: inc.name || prev.name,
    gameDate: normalizedDate,
    capturedAt: Math.max(prev.capturedAt ?? 0, inc.capturedAt ?? 0),
    ca,
    pa,
    ...(age !== undefined ? { age } : {}),
    attrs: mergedAttrs,
  };
}

/**
 * Purely merges incoming squad/player snapshots into existing snapshots using `devTracker`
 * semantics (`(saveGuid, uid, gameDate)` deduplication, per-player & per-save caps),
 * while preserving detailed 1–20 `attrs` captured in `EntityEditor` and capping total
 * snapshots across all saves gracefully at `maxTotalSnapshots` (default 1200).
 */
export function mergeSquadSnapshots(
  existing: DevSnapshot[],
  incoming: DevSnapshot[],
  maxTotalSnapshots = MAX_TOTAL_SQUAD_SNAPSHOTS
): DevSnapshot[] {
  const safeExisting = Array.isArray(existing) ? existing : [];
  const safeIncoming = Array.isArray(incoming) ? incoming : [];
  const cap = Math.max(1, Math.trunc(maxTotalSnapshots));

  // Map by saveGuid -> Map by uid -> Map by normalizedDate -> DevSnapshot
  const bySave = new Map<number, Map<number, Map<string, DevSnapshot>>>();
  const touchedPlayersBySave = new Map<number, Set<number>>();
  const incomingCompositeKeys = new Set<string>();

  const putSnap = (snap: DevSnapshot, isIncoming: boolean) => {
    if (!snap || typeof snap.uid !== "number" || !Number.isFinite(snap.uid)) {
      return;
    }
    const guid = normalizeSaveGuid(snap.saveGuid);
    const normDate =
      normalizeGameDateKey(snap.gameDate) || (snap.gameDate ?? "").trim();
    const compositeKey = `${guid}::${snap.uid}::${normDate}`;

    if (isIncoming) {
      incomingCompositeKeys.add(compositeKey);
      let touched = touchedPlayersBySave.get(guid);
      if (!touched) {
        touched = new Set<number>();
        touchedPlayersBySave.set(guid, touched);
      }
      touched.add(snap.uid);
    }

    let byPlayer = bySave.get(guid);
    if (!byPlayer) {
      byPlayer = new Map();
      bySave.set(guid, byPlayer);
    }
    let byDate = byPlayer.get(snap.uid);
    if (!byDate) {
      byDate = new Map();
      byPlayer.set(snap.uid, byDate);
    }

    const prev = byDate.get(normDate);
    if (prev) {
      byDate.set(normDate, mergeTwoSnapshotsSameKey(prev, snap));
    } else {
      byDate.set(normDate, {
        ...snap,
        id: `${guid}::${snap.uid}::${normDate}`,
        saveGuid: guid,
        gameDate: normDate,
        attrs: { ...(snap.attrs ?? {}) },
      });
    }
  };

  for (const s of safeExisting) putSnap(s, false);
  for (const s of safeIncoming) putSnap(s, true);

  // Enforce devTracker per-player (60) and per-save (200 distinct players) caps
  const allFlattened: DevSnapshot[] = [];
  for (const [guid, byPlayer] of bySave.entries()) {
    const touchedUids = touchedPlayersBySave.get(guid) ?? new Set<number>();

    if (byPlayer.size > MAX_PLAYERS_PER_SAVE) {
      const candidates = Array.from(byPlayer.entries()).map(([uid, dateMap]) => {
        let latestCapturedAt = 0;
        for (const s of dateMap.values()) {
          if ((s.capturedAt ?? 0) > latestCapturedAt) {
            latestCapturedAt = s.capturedAt ?? 0;
          }
        }
        return {
          uid,
          touched: touchedUids.has(uid),
          latestCapturedAt,
        };
      });

      candidates.sort((a, b) => {
        if (a.touched !== b.touched) return a.touched ? -1 : 1;
        return b.latestCapturedAt - a.latestCapturedAt;
      });

      const keepUids = new Set(
        candidates.slice(0, MAX_PLAYERS_PER_SAVE).map((c) => c.uid)
      );
      for (const uid of Array.from(byPlayer.keys())) {
        if (!keepUids.has(uid)) {
          byPlayer.delete(uid);
        }
      }
    }

    for (const dateMap of byPlayer.values()) {
      const sorted = Array.from(dateMap.values()).sort(compareChronological);
      const trimmed =
        sorted.length > MAX_SNAPSHOTS_PER_PLAYER
          ? sorted.slice(-MAX_SNAPSHOTS_PER_PLAYER)
          : sorted;
      allFlattened.push(...trimmed);
    }
  }

  // Enforce global snapshot cap across all saves cleanly
  let finalSnaps = allFlattened;
  if (allFlattened.length > cap) {
    const prioritized = [...allFlattened].sort((a, b) => {
      const keyA = `${a.saveGuid}::${a.uid}::${normalizeGameDateKey(a.gameDate)}`;
      const keyB = `${b.saveGuid}::${b.uid}::${normalizeGameDateKey(b.gameDate)}`;
      const aIncoming = incomingCompositeKeys.has(keyA);
      const bIncoming = incomingCompositeKeys.has(keyB);
      if (aIncoming !== bIncoming) return aIncoming ? -1 : 1;

      const capDiff = (b.capturedAt ?? 0) - (a.capturedAt ?? 0);
      if (capDiff !== 0) return capDiff;

      const chronoDiff = compareChronological(b, a);
      if (chronoDiff !== 0) return chronoDiff;

      return (
        Object.keys(b.attrs ?? {}).length - Object.keys(a.attrs ?? {}).length
      );
    });

    finalSnaps = prioritized.slice(0, cap);
  }

  // Return deterministically ordered by saveGuid, uid, then chronological date
  return [...finalSnaps].sort((a, b) => {
    if (a.saveGuid !== b.saveGuid) return a.saveGuid - b.saveGuid;
    if (a.uid !== b.uid) return a.uid - b.uid;
    return compareChronological(a, b);
  });
}

function computeDeltaPa(earlyPa: number, latePa: number): number {
  if (earlyPa < 0 || latePa < 0) {
    return earlyPa === latePa
      ? 0
      : effectivePotential(latePa) - effectivePotential(earlyPa);
  }
  return latePa - earlyPa;
}

/**
 * Computes the squad-wide development leaderboard by comparing each player's earliest
 * recorded baseline snapshot against their current live `squad` CA/PA and latest detailed
 * attribute snapshot (when available).
 */
export function computeSquadGrowthLeaderboard(
  squad: SquadPlayer[],
  allSnapshots: DevSnapshot[],
  saveGuid: SaveGuidInput
): SquadGrowthSummary {
  const safeSquad = Array.isArray(squad) ? squad : [];
  const safeSnaps = Array.isArray(allSnapshots) ? allSnapshots : [];
  const targetGuid = normalizeSaveGuid(saveGuid);

  const snapsByUid = new Map<number, DevSnapshot[]>();
  const distinctDateSet = new Set<string>();

  if (targetGuid > 0) {
    for (const snap of safeSnaps) {
      if (!snap || typeof snap.uid !== "number") continue;
      if (normalizeSaveGuid(snap.saveGuid) !== targetGuid) continue;

      const normDate = normalizeGameDateKey(snap.gameDate);
      if (normDate) {
        distinctDateSet.add(normDate);
      }

      const arr = snapsByUid.get(snap.uid);
      if (arr) {
        arr.push(snap);
      } else {
        snapsByUid.set(snap.uid, [snap]);
      }
    }
  }

  const rows: SquadGrowthRow[] = safeSquad.map((player) => {
    const playerSnaps = (snapsByUid.get(player.uid) ?? []).sort(
      compareChronological
    );
    const snapshotCount = playerSnaps.length;

    const currentCa =
      typeof player.ca === "number" && Number.isFinite(player.ca)
        ? Math.round(player.ca)
        : 0;
    const currentPa =
      typeof player.pa === "number" && Number.isFinite(player.pa)
        ? Math.round(player.pa)
        : 0;
    const effPa = effectivePotential(currentPa);
    const paHeadroom =
      effPa > 0 && currentCa > 0 ? Math.max(0, Math.round(effPa - currentCa)) : 0;

    if (snapshotCount === 0) {
      return {
        player,
        uid: player.uid,
        refKey: player.refKey,
        name: player.name,
        position: player.position ?? "",
        age: player.age,
        isNewgen: Boolean(player.isNewgen),
        currentCa,
        currentPa,
        effectivePa: effPa,
        baselineDate: null,
        baselineCa: null,
        baselinePa: null,
        latestSnapshotDate: null,
        deltaCa: 0,
        deltaPa: 0,
        paHeadroom,
        snapshotCount: 0,
        detailedSnapshotCount: 0,
        netAttrGain: 0,
        topGains: [],
        topDrops: [],
        trend: "new",
      };
    }

    const baseline = playerSnaps[0];
    const latestSnap = playerSnaps[playerSnaps.length - 1];
    const baselineDate = normalizeGameDateKey(baseline.gameDate) || baseline.gameDate || null;
    const latestSnapshotDate =
      normalizeGameDateKey(latestSnap.gameDate) || latestSnap.gameDate || null;

    const compareCa = currentCa > 0 ? currentCa : latestSnap.ca ?? 0;
    const comparePa = currentPa !== 0 ? currentPa : latestSnap.pa ?? 0;

    const deltaCa = compareCa - (baseline.ca ?? 0);
    const deltaPa = computeDeltaPa(baseline.pa ?? 0, comparePa);

    const detailedSnaps = playerSnaps.filter((s) => hasDetailedAttrs(s.attrs));
    let topGains: DevAttrDelta[] = [];
    let topDrops: DevAttrDelta[] = [];
    let netAttrGain = 0;

    if (detailedSnaps.length >= 2) {
      const diff = computeDevDiff(
        detailedSnaps[0],
        detailedSnaps[detailedSnaps.length - 1]
      );
      topGains = diff.improved.slice(0, 3);
      topDrops = diff.declined.slice(0, 3);
      netAttrGain = diff.netAttrGain;
    }

    const trend: SquadGrowthTrend =
      deltaCa > 0 ? "rising" : deltaCa < 0 ? "declining" : "steady";

    return {
      player,
      uid: player.uid,
      refKey: player.refKey,
      name: player.name,
      position: player.position ?? "",
      age: player.age,
      isNewgen: Boolean(player.isNewgen),
      currentCa: compareCa,
      currentPa: comparePa,
      effectivePa: effectivePotential(comparePa),
      baselineDate,
      baselineCa: baseline.ca ?? 0,
      baselinePa: baseline.pa ?? 0,
      latestSnapshotDate,
      deltaCa,
      deltaPa,
      paHeadroom,
      snapshotCount,
      detailedSnapshotCount: detailedSnaps.length,
      netAttrGain,
      topGains,
      topDrops,
      trend,
    };
  });

  rows.sort((a, b) => {
    const aTracked = a.trend !== "new";
    const bTracked = b.trend !== "new";
    if (aTracked !== bTracked) return aTracked ? -1 : 1;
    if (b.deltaCa !== a.deltaCa) return b.deltaCa - a.deltaCa;
    if (b.currentCa !== a.currentCa) return b.currentCa - a.currentCa;
    return a.name.localeCompare(b.name, "vi", { sensitivity: "base" });
  });

  const trackedRows = rows.filter((r) => r.trend !== "new");
  const trackedCount = trackedRows.length;
  const untrackedCount = rows.length - trackedCount;
  const risingCount = trackedRows.filter((r) => r.trend === "rising").length;
  const decliningCount = trackedRows.filter(
    (r) => r.trend === "declining"
  ).length;
  const steadyCount = trackedRows.filter((r) => r.trend === "steady").length;

  const avgCaDelta =
    trackedCount > 0
      ? round1(
          trackedRows.reduce((sum, r) => sum + r.deltaCa, 0) / trackedCount
        )
      : 0;

  const risers = trackedRows
    .filter((r) => r.deltaCa > 0)
    .sort((a, b) => {
      if (b.deltaCa !== a.deltaCa) return b.deltaCa - a.deltaCa;
      if (b.netAttrGain !== a.netAttrGain) return b.netAttrGain - a.netAttrGain;
      if (b.currentCa !== a.currentCa) return b.currentCa - a.currentCa;
      return a.name.localeCompare(b.name);
    });

  const fallers = trackedRows
    .filter((r) => r.deltaCa < 0)
    .sort((a, b) => {
      if (a.deltaCa !== b.deltaCa) return a.deltaCa - b.deltaCa;
      if (a.netAttrGain !== b.netAttrGain) return a.netAttrGain - b.netAttrGain;
      if (b.currentCa !== a.currentCa) return b.currentCa - a.currentCa;
      return a.name.localeCompare(b.name);
    });

  const distinctDates = Array.from(distinctDateSet).sort((a, b) =>
    a.localeCompare(b)
  );

  return {
    rows,
    totalSquadCount: rows.length,
    trackedCount,
    untrackedCount,
    risingCount,
    decliningCount,
    steadyCount,
    avgCaDelta,
    biggestRiser: risers[0] ?? null,
    biggestFaller: fallers[0] ?? null,
    distinctDates,
  };
}
