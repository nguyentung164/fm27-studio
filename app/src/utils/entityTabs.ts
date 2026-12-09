import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EntityKind } from "../types";

export const ENTITY_TABS_STORAGE_KEY = "fm27.workspace.entityTabs.v1";
export const SELECTED_PLAYERS_STORAGE_KEY = "fm27.workspace.selectedPlayers.v1";
export const DEFAULT_MAX_ENTITY_TABS = 12;

export interface EntityTabItem {
  refKey: string;
  kind: EntityKind;
  name: string;
  uid?: number;
  isFemale?: boolean;
  position?: string;
  ca?: number;
  pa?: number;
  openedAt: number;
}

export type EntityTabInput = Omit<EntityTabItem, "openedAt"> & {
  openedAt?: number;
};

export interface RemoveEntityTabResult {
  tabs: EntityTabItem[];
  nextActiveRefKey: string | null;
}

export interface SelectedPlayerItem {
  refKey: string;
  uid: number;
  name: string;
  position?: string;
  club?: string;
  age?: number;
  ca?: number;
  pa?: number;
  isFemale?: boolean;
  isGoalkeeper?: boolean;
}

export type TriStateValue = "any" | "only" | "exclude";

const VALID_ENTITY_KINDS: ReadonlySet<string> = new Set<EntityKind>([
  "club",
  "person",
  "competition",
  "nation",
  "national_team",
]);

function mergeTabFields(
  existing: EntityTabItem,
  incoming: EntityTabInput
): EntityTabItem {
  const nextName = incoming.name.trim() ? incoming.name : existing.name;
  return {
    refKey: existing.refKey,
    kind: incoming.kind ?? existing.kind,
    name: nextName,
    uid: incoming.uid !== undefined ? incoming.uid : existing.uid,
    isFemale:
      incoming.isFemale !== undefined ? incoming.isFemale : existing.isFemale,
    position:
      incoming.position !== undefined ? incoming.position : existing.position,
    ca: incoming.ca !== undefined ? incoming.ca : existing.ca,
    pa: incoming.pa !== undefined ? incoming.pa : existing.pa,
    openedAt:
      incoming.openedAt !== undefined ? incoming.openedAt : Date.now(),
  };
}

function evictExcessTabs(
  tabs: EntityTabItem[],
  maxTabs: number,
  protectedRefKey: string
): EntityTabItem[] {
  const limit = Math.max(1, Math.floor(maxTabs));
  if (tabs.length <= limit) return tabs;

  const result = [...tabs];
  while (result.length > limit) {
    let evictIdx = -1;
    let oldestOpenedAt = Number.POSITIVE_INFINITY;
    for (let i = 0; i < result.length; i++) {
      const candidate = result[i];
      if (candidate.refKey === protectedRefKey) continue;
      if (candidate.openedAt < oldestOpenedAt) {
        oldestOpenedAt = candidate.openedAt;
        evictIdx = i;
      }
    }
    if (evictIdx < 0) break;
    result.splice(evictIdx, 1);
  }
  return result;
}

/**
 * Insert a new entity tab or update an existing one in-place (preserving tab bar order).
 * When the tab count exceeds `maxTabs`, evicts the least-recently-used tab(s).
 */
export function upsertEntityTab(
  tabs: readonly EntityTabItem[],
  item: EntityTabInput,
  maxTabs = DEFAULT_MAX_ENTITY_TABS
): EntityTabItem[] {
  const refKey = (item.refKey ?? "").trim();
  if (!refKey) return [...tabs];

  const normalizedIncoming: EntityTabInput = {
    ...item,
    refKey,
    openedAt: item.openedAt !== undefined ? item.openedAt : Date.now(),
  };

  const existingIdx = tabs.findIndex((t) => t.refKey === refKey);
  if (existingIdx >= 0) {
    const next = tabs.map((t, idx) =>
      idx === existingIdx ? mergeTabFields(t, normalizedIncoming) : t
    );
    return evictExcessTabs(next, maxTabs, refKey);
  }

  const created: EntityTabItem = {
    refKey,
    kind: normalizedIncoming.kind,
    name: normalizedIncoming.name,
    ...(normalizedIncoming.uid !== undefined
      ? { uid: normalizedIncoming.uid }
      : {}),
    ...(normalizedIncoming.isFemale !== undefined
      ? { isFemale: normalizedIncoming.isFemale }
      : {}),
    ...(normalizedIncoming.position !== undefined
      ? { position: normalizedIncoming.position }
      : {}),
    ...(normalizedIncoming.ca !== undefined ? { ca: normalizedIncoming.ca } : {}),
    ...(normalizedIncoming.pa !== undefined ? { pa: normalizedIncoming.pa } : {}),
    openedAt: normalizedIncoming.openedAt as number,
  };

  return evictExcessTabs([...tabs, created], maxTabs, refKey);
}

/**
 * Remove a tab by `refKey` and compute the next active tab key.
 * Closing the active tab activates its right neighbor (or left neighbor if last).
 */
export function removeEntityTab(
  tabs: readonly EntityTabItem[],
  refKey: string,
  activeRefKey: string | null
): RemoveEntityTabResult {
  const idx = tabs.findIndex((t) => t.refKey === refKey);
  if (idx < 0) {
    return { tabs: [...tabs], nextActiveRefKey: activeRefKey };
  }

  const nextTabs = tabs.filter((t) => t.refKey !== refKey);
  if (activeRefKey !== refKey) {
    return { tabs: nextTabs, nextActiveRefKey: activeRefKey };
  }

  if (nextTabs.length === 0) {
    return { tabs: nextTabs, nextActiveRefKey: null };
  }

  const neighborIdx = Math.min(idx, nextTabs.length - 1);
  return {
    tabs: nextTabs,
    nextActiveRefKey: nextTabs[neighborIdx].refKey,
  };
}

/**
 * Keep only the tab matching `keepRefKey` and discard all others.
 */
export function closeOtherEntityTabs(
  tabs: readonly EntityTabItem[],
  keepRefKey: string
): EntityTabItem[] {
  return tabs.filter((t) => t.refKey === keepRefKey);
}

function mergeSelectedPlayer(
  existing: SelectedPlayerItem,
  incoming: SelectedPlayerItem
): SelectedPlayerItem {
  return {
    refKey: existing.refKey,
    uid: Number.isFinite(incoming.uid) ? incoming.uid : existing.uid,
    name: incoming.name.trim() ? incoming.name : existing.name,
    position:
      incoming.position !== undefined ? incoming.position : existing.position,
    club: incoming.club !== undefined ? incoming.club : existing.club,
    age: incoming.age !== undefined ? incoming.age : existing.age,
    ca: incoming.ca !== undefined ? incoming.ca : existing.ca,
    pa: incoming.pa !== undefined ? incoming.pa : existing.pa,
    isFemale:
      incoming.isFemale !== undefined ? incoming.isFemale : existing.isFemale,
    isGoalkeeper:
      incoming.isGoalkeeper !== undefined
        ? incoming.isGoalkeeper
        : existing.isGoalkeeper,
  };
}

/**
 * Toggle a player inside the cross-search selection basket.
 */
export function toggleSelectedPlayer(
  list: readonly SelectedPlayerItem[],
  item: SelectedPlayerItem
): SelectedPlayerItem[] {
  const refKey = (item.refKey ?? "").trim();
  if (!refKey) return [...list];

  const exists = list.some((entry) => entry.refKey === refKey);
  if (exists) {
    return list.filter((entry) => entry.refKey !== refKey);
  }
  return [...list, { ...item, refKey }];
}

/**
 * Add multiple players to the selection basket, deduplicating by `refKey`
 * and merging updated metadata for already-selected items.
 */
export function addSelectedPlayers(
  list: readonly SelectedPlayerItem[],
  items: readonly SelectedPlayerItem[]
): SelectedPlayerItem[] {
  if (items.length === 0) return [...list];

  const result: SelectedPlayerItem[] = [...list];
  const indexByKey = new Map<string, number>();
  for (let i = 0; i < result.length; i++) {
    indexByKey.set(result[i].refKey, i);
  }

  for (const raw of items) {
    const refKey = (raw.refKey ?? "").trim();
    if (!refKey) continue;
    const normalized: SelectedPlayerItem = { ...raw, refKey };
    const existingIdx = indexByKey.get(refKey);
    if (existingIdx !== undefined) {
      result[existingIdx] = mergeSelectedPlayer(result[existingIdx], normalized);
    } else {
      indexByKey.set(refKey, result.length);
      result.push(normalized);
    }
  }

  return result;
}

/**
 * Remove a single player from the selection basket by `refKey`.
 */
export function removeSelectedPlayer(
  list: readonly SelectedPlayerItem[],
  refKey: string
): SelectedPlayerItem[] {
  return list.filter((entry) => entry.refKey !== refKey);
}

/**
 * Cycle tri-state filter: any -> only -> exclude -> any.
 */
export function cycleTriState(v: TriStateValue): TriStateValue {
  switch (v) {
    case "any":
      return "only";
    case "only":
      return "exclude";
    case "exclude":
      return "any";
  }
}

/**
 * Evaluate whether a boolean entity flag satisfies a tri-state filter.
 */
export function matchesTriState(flag: boolean, state: TriStateValue): boolean {
  if (state === "any") return true;
  if (state === "only") return Boolean(flag);
  return !flag;
}

// ---------------------------------------------------------------------------
// LocalStorage Hydration Helpers
// ---------------------------------------------------------------------------

interface PersistedEntityTabsState {
  tabs: EntityTabItem[];
  activeRefKey: string | null;
}

function isValidTabItem(raw: unknown): raw is EntityTabItem {
  if (!raw || typeof raw !== "object") return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.refKey === "string" &&
    obj.refKey.trim().length > 0 &&
    typeof obj.kind === "string" &&
    VALID_ENTITY_KINDS.has(obj.kind) &&
    typeof obj.name === "string" &&
    typeof obj.openedAt === "number" &&
    Number.isFinite(obj.openedAt)
  );
}

function readPersistedEntityTabs(storageKey: string): PersistedEntityTabsState {
  if (typeof window === "undefined") {
    return { tabs: [], activeRefKey: null };
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return { tabs: [], activeRefKey: null };
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return { tabs: [], activeRefKey: null };
    }
    const obj = parsed as Record<string, unknown>;
    const rawTabs = Array.isArray(obj.tabs) ? obj.tabs : [];
    const seen = new Set<string>();
    const tabs: EntityTabItem[] = [];
    for (const candidate of rawTabs) {
      if (!isValidTabItem(candidate)) continue;
      if (seen.has(candidate.refKey)) continue;
      seen.add(candidate.refKey);
      tabs.push({
        refKey: candidate.refKey,
        kind: candidate.kind,
        name: candidate.name,
        ...(typeof candidate.uid === "number" ? { uid: candidate.uid } : {}),
        ...(typeof candidate.isFemale === "boolean"
          ? { isFemale: candidate.isFemale }
          : {}),
        ...(typeof candidate.position === "string"
          ? { position: candidate.position }
          : {}),
        ...(typeof candidate.ca === "number" ? { ca: candidate.ca } : {}),
        ...(typeof candidate.pa === "number" ? { pa: candidate.pa } : {}),
        openedAt: candidate.openedAt,
      });
    }
    const rawActive =
      typeof obj.activeRefKey === "string" ? obj.activeRefKey : null;
    const activeRefKey = rawActive && seen.has(rawActive) ? rawActive : null;
    return { tabs, activeRefKey };
  } catch {
    return { tabs: [], activeRefKey: null };
  }
}

function writePersistedEntityTabs(
  storageKey: string,
  state: PersistedEntityTabsState
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // ignore storage quota / privacy errors
  }
}

function isValidSelectedPlayer(raw: unknown): raw is SelectedPlayerItem {
  if (!raw || typeof raw !== "object") return false;
  const obj = raw as Record<string, unknown>;
  return (
    typeof obj.refKey === "string" &&
    obj.refKey.trim().length > 0 &&
    typeof obj.uid === "number" &&
    Number.isFinite(obj.uid) &&
    typeof obj.name === "string"
  );
}

function readPersistedSelectedPlayers(
  storageKey: string
): SelectedPlayerItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const items: SelectedPlayerItem[] = [];
    for (const candidate of parsed) {
      if (!isValidSelectedPlayer(candidate)) continue;
      if (seen.has(candidate.refKey)) continue;
      seen.add(candidate.refKey);
      items.push({
        refKey: candidate.refKey,
        uid: candidate.uid,
        name: candidate.name,
        ...(typeof candidate.position === "string"
          ? { position: candidate.position }
          : {}),
        ...(typeof candidate.club === "string" ? { club: candidate.club } : {}),
        ...(typeof candidate.age === "number" ? { age: candidate.age } : {}),
        ...(typeof candidate.ca === "number" ? { ca: candidate.ca } : {}),
        ...(typeof candidate.pa === "number" ? { pa: candidate.pa } : {}),
        ...(typeof candidate.isFemale === "boolean"
          ? { isFemale: candidate.isFemale }
          : {}),
        ...(typeof candidate.isGoalkeeper === "boolean"
          ? { isGoalkeeper: candidate.isGoalkeeper }
          : {}),
      });
    }
    return items;
  } catch {
    return [];
  }
}

function writePersistedSelectedPlayers(
  storageKey: string,
  items: readonly SelectedPlayerItem[]
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(items));
  } catch {
    // ignore storage quota / privacy errors
  }
}

// ---------------------------------------------------------------------------
// React Hooks
// ---------------------------------------------------------------------------

export interface UseEntityTabsResult {
  tabs: EntityTabItem[];
  activeRefKey: string | null;
  openTab: (item: EntityTabInput) => void;
  selectTab: (refKey: string | null) => void;
  closeTab: (refKey: string) => string | null;
  closeOthers: (keepRefKey: string) => void;
  closeAll: () => void;
  updateTabMeta: (
    refKey: string,
    patch: Partial<Omit<EntityTabItem, "refKey">>
  ) => void;
}

/**
 * Persistent multi-entity workspace tab bar hook backed by `localStorage`.
 */
export function useEntityTabs(
  storageKey = ENTITY_TABS_STORAGE_KEY,
  maxTabs = DEFAULT_MAX_ENTITY_TABS
): UseEntityTabsResult {
  const [state, setState] = useState<PersistedEntityTabsState>(() =>
    readPersistedEntityTabs(storageKey)
  );

  const stateRef = useRef(state);
  stateRef.current = state;

  const prevKeyRef = useRef(storageKey);
  useEffect(() => {
    if (prevKeyRef.current !== storageKey) {
      prevKeyRef.current = storageKey;
      const loaded = readPersistedEntityTabs(storageKey);
      stateRef.current = loaded;
      setState(loaded);
    }
  }, [storageKey]);

  const commit = useCallback(
    (next: PersistedEntityTabsState) => {
      stateRef.current = next;
      setState(next);
      writePersistedEntityTabs(storageKey, next);
    },
    [storageKey]
  );

  const openTab = useCallback(
    (item: EntityTabInput) => {
      const refKey = (item.refKey ?? "").trim();
      if (!refKey) return;
      const prev = stateRef.current;
      const nextTabs = upsertEntityTab(prev.tabs, { ...item, refKey }, maxTabs);
      commit({ tabs: nextTabs, activeRefKey: refKey });
    },
    [commit, maxTabs]
  );

  const selectTab = useCallback(
    (refKey: string | null) => {
      const prev = stateRef.current;
      if (refKey === null) {
        if (prev.activeRefKey === null) return;
        commit({ tabs: prev.tabs, activeRefKey: null });
        return;
      }
      const exists = prev.tabs.some((t) => t.refKey === refKey);
      if (!exists) return;
      const now = Date.now();
      const nextTabs = prev.tabs.map((t) =>
        t.refKey === refKey ? { ...t, openedAt: now } : t
      );
      commit({ tabs: nextTabs, activeRefKey: refKey });
    },
    [commit]
  );

  const closeTab = useCallback(
    (refKey: string): string | null => {
      const prev = stateRef.current;
      const { tabs: nextTabs, nextActiveRefKey } = removeEntityTab(
        prev.tabs,
        refKey,
        prev.activeRefKey
      );
      commit({ tabs: nextTabs, activeRefKey: nextActiveRefKey });
      return nextActiveRefKey;
    },
    [commit]
  );

  const closeOthers = useCallback(
    (keepRefKey: string) => {
      const prev = stateRef.current;
      const nextTabs = closeOtherEntityTabs(prev.tabs, keepRefKey);
      const nextActive =
        nextTabs.length > 0 ? nextTabs[0].refKey : null;
      commit({ tabs: nextTabs, activeRefKey: nextActive });
    },
    [commit]
  );

  const closeAll = useCallback(() => {
    commit({ tabs: [], activeRefKey: null });
  }, [commit]);

  const updateTabMeta = useCallback(
    (refKey: string, patch: Partial<Omit<EntityTabItem, "refKey">>) => {
      const prev = stateRef.current;
      const idx = prev.tabs.findIndex((t) => t.refKey === refKey);
      if (idx < 0) return;

      const cur = prev.tabs[idx];
      const updated: EntityTabItem = {
        ...cur,
        ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
        ...(patch.name !== undefined && patch.name.trim()
          ? { name: patch.name }
          : {}),
        ...(patch.uid !== undefined ? { uid: patch.uid } : {}),
        ...(patch.isFemale !== undefined ? { isFemale: patch.isFemale } : {}),
        ...(patch.position !== undefined ? { position: patch.position } : {}),
        ...(patch.ca !== undefined ? { ca: patch.ca } : {}),
        ...(patch.pa !== undefined ? { pa: patch.pa } : {}),
        ...(patch.openedAt !== undefined ? { openedAt: patch.openedAt } : {}),
      };

      const nextTabs = prev.tabs.map((t, i) => (i === idx ? updated : t));
      commit({ tabs: nextTabs, activeRefKey: prev.activeRefKey });
    },
    [commit]
  );

  return {
    tabs: state.tabs,
    activeRefKey: state.activeRefKey,
    openTab,
    selectTab,
    closeTab,
    closeOthers,
    closeAll,
    updateTabMeta,
  };
}

export interface UseSelectedPlayersBasketResult {
  items: SelectedPlayerItem[];
  refKeySet: Set<string>;
  count: number;
  togglePlayer: (item: SelectedPlayerItem) => void;
  addMany: (items: readonly SelectedPlayerItem[]) => void;
  removePlayer: (refKey: string) => void;
  clearAll: () => void;
  isSelected: (refKey: string) => boolean;
}

/**
 * Persistent cross-search selected players basket backed by `localStorage`.
 */
export function useSelectedPlayersBasket(
  storageKey = SELECTED_PLAYERS_STORAGE_KEY
): UseSelectedPlayersBasketResult {
  const [items, setItems] = useState<SelectedPlayerItem[]>(() =>
    readPersistedSelectedPlayers(storageKey)
  );

  const itemsRef = useRef(items);
  itemsRef.current = items;

  const prevKeyRef = useRef(storageKey);
  useEffect(() => {
    if (prevKeyRef.current !== storageKey) {
      prevKeyRef.current = storageKey;
      const loaded = readPersistedSelectedPlayers(storageKey);
      itemsRef.current = loaded;
      setItems(loaded);
    }
  }, [storageKey]);

  const commit = useCallback(
    (next: SelectedPlayerItem[]) => {
      itemsRef.current = next;
      setItems(next);
      writePersistedSelectedPlayers(storageKey, next);
    },
    [storageKey]
  );

  const refKeySet = useMemo(
    () => new Set(items.map((item) => item.refKey)),
    [items]
  );

  const togglePlayer = useCallback(
    (item: SelectedPlayerItem) => {
      commit(toggleSelectedPlayer(itemsRef.current, item));
    },
    [commit]
  );

  const addMany = useCallback(
    (batch: readonly SelectedPlayerItem[]) => {
      commit(addSelectedPlayers(itemsRef.current, batch));
    },
    [commit]
  );

  const removePlayer = useCallback(
    (refKey: string) => {
      commit(removeSelectedPlayer(itemsRef.current, refKey));
    },
    [commit]
  );

  const clearAll = useCallback(() => {
    commit([]);
  }, [commit]);

  const isSelected = useCallback(
    (refKey: string) => refKeySet.has(refKey),
    [refKeySet]
  );

  return {
    items,
    refKeySet,
    count: items.length,
    togglePlayer,
    addMany,
    removePlayer,
    clearAll,
    isSelected,
  };
}
