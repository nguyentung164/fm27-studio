import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type SortDirection = "asc" | "desc";

export interface SortRule<K extends string = string> {
  key: K;
  dir: SortDirection;
}

export interface ToggleSortOptions {
  multi: boolean;
  defaultDir: SortDirection;
  maxRules?: number;
}

const DEFAULT_MAX_RULES = 5;

/**
 * Pure multi-sort toggle reducer.
 * - Single mode (`multi: false`):
 *   - Clicking the sole active column flips its direction (`desc <-> asc`).
 *   - Clicking any other column (or clicking while >1 rule is active) switches to a single sort on `key` using `defaultDir`.
 * - Multi mode (`multi: true` via Shift/Ctrl/Meta+Click or Multi-Sort toggle ON):
 *   - If `key` is not in the chain, appends `{ key, dir: defaultDir }` (up to `maxRules`).
 *   - If `key` is in the chain with `defaultDir`, flips it to the opposite direction in place (preserving sort order).
 *   - If `key` is already flipped: removes it if >1 rule exists (re-indexing remaining columns), or flips back if it's the sole rule.
 */
export function applySortToggle<K extends string>(
  current: readonly SortRule<K>[],
  key: K,
  options: ToggleSortOptions
): SortRule<K>[] {
  const { multi, defaultDir, maxRules = DEFAULT_MAX_RULES } = options;
  const oppositeDir: SortDirection = defaultDir === "desc" ? "asc" : "desc";

  if (!multi) {
    if (current.length === 1 && current[0].key === key) {
      return [{ key, dir: current[0].dir === "desc" ? "asc" : "desc" }];
    }
    return [{ key, dir: defaultDir }];
  }

  const idx = current.findIndex((r) => r.key === key);
  if (idx === -1) {
    if (current.length >= maxRules) {
      // Replace the lowest-priority rule when cap is reached
      return [...current.slice(0, maxRules - 1), { key, dir: defaultDir }];
    }
    return [...current, { key, dir: defaultDir }];
  }

  const existing = current[idx];
  if (existing.dir === defaultDir) {
    return current.map((r, i) => (i === idx ? { ...r, dir: oppositeDir } : r));
  }

  // Already flipped once -> remove on 3rd click if another rule remains
  if (current.length > 1) {
    return current.filter((_, i) => i !== idx);
  }
  return [{ key, dir: defaultDir }];
}

/**
 * Flip `asc <-> desc` for a specific column inside the active sort rules.
 */
export function flipSortRule<K extends string>(
  current: readonly SortRule<K>[],
  key: K
): SortRule<K>[] {
  return current.map((r) =>
    r.key === key ? { ...r, dir: r.dir === "desc" ? "asc" : "desc" } : r
  );
}

/**
 * Remove a specific column from the active sort rules, falling back to `fallback` if empty.
 */
export function removeSortRule<K extends string>(
  current: readonly SortRule<K>[],
  key: K,
  fallback: readonly SortRule<K>[]
): SortRule<K>[] {
  const next = current.filter((r) => r.key !== key);
  return next.length > 0 ? next : [...fallback];
}

/**
 * Generic multi-column comparator.
 * `compareField` MUST return `0` on ties (including both-null) so subsequent sort rules break the tie.
 */
export function compareBySortRules<T, K extends string>(
  a: T,
  b: T,
  rules: readonly SortRule<K>[],
  compareField: (a: T, b: T, key: K, dir: SortDirection) => number,
  fallback?: (a: T, b: T) => number
): number {
  for (let i = 0; i < rules.length; i++) {
    const rule = rules[i];
    const diff = compareField(a, b, rule.key, rule.dir);
    if (diff !== 0) return diff;
  }
  return fallback ? fallback(a, b) : 0;
}

/**
 * Helper for comparing nullable numbers while keeping missing values at the bottom
 * and returning `0` when both values are equal or both missing (allowing secondary sort rules to run).
 */
export function compareNullableNumber(
  aVal: number | null | undefined,
  bVal: number | null | undefined,
  dir: SortDirection
): number {
  const aMissing = aVal === null || aVal === undefined || Number.isNaN(aVal);
  const bMissing = bVal === null || bVal === undefined || Number.isNaN(bVal);
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  const d = (aVal as number) - (bVal as number);
  if (d === 0) return 0;
  return dir === "desc" ? -d : d;
}

/**
 * Helper for comparing nullable strings (Vietnamese locale) while keeping blank values at the bottom
 * and returning `0` on ties so subsequent sort rules run.
 */
export function compareNullableString(
  aRaw: string | null | undefined,
  bRaw: string | null | undefined,
  dir: SortDirection,
  locale = "vi"
): number {
  const aStr = (aRaw ?? "").trim();
  const bStr = (bRaw ?? "").trim();
  if (!aStr && !bStr) return 0;
  if (!aStr) return 1;
  if (!bStr) return -1;
  const d = aStr.localeCompare(bStr, locale);
  if (d === 0) return 0;
  return dir === "desc" ? -d : d;
}

/**
 * Safely parse persisted `SortRule<K>[]` from localStorage.
 */
export function parsePersistedSortRules<K extends string>(
  raw: string | null,
  validKeys: ReadonlySet<string>,
  defaultRules: readonly SortRule<K>[],
  maxRules = DEFAULT_MAX_RULES
): SortRule<K>[] {
  if (!raw) return [...defaultRules];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...defaultRules];
    const seen = new Set<string>();
    const clean: SortRule<K>[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Record<string, unknown>;
      const key = rec.key;
      const dir = rec.dir;
      if (
        typeof key === "string" &&
        validKeys.has(key) &&
        !seen.has(key) &&
        (dir === "asc" || dir === "desc")
      ) {
        seen.add(key);
        clean.push({ key: key as K, dir });
        if (clean.length >= maxRules) break;
      }
    }
    return clean.length > 0 ? clean : [...defaultRules];
  } catch {
    return [...defaultRules];
  }
}

export interface UsePersistedMultiSortConfig<K extends string> {
  storageKey: string;
  validKeys: readonly K[];
  defaultRules: readonly SortRule<K>[];
  defaultAscKeys?: readonly K[];
  maxRules?: number;
}

export interface MultiSortController<K extends string> {
  rules: SortRule<K>[];
  multiMode: boolean;
  setMultiMode: (next: boolean | ((prev: boolean) => boolean)) => void;
  getRuleIndex: (key: K) => number;
  getRule: (key: K) => SortRule<K> | undefined;
  onHeaderClick: (
    key: K,
    event?: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }
  ) => void;
  flipKey: (key: K) => void;
  removeKey: (key: K) => void;
  resetSort: () => void;
  isDefault: boolean;
}

/**
 * React hook for persistent multi-column table sorting backed by `localStorage`.
 * Survives tab/page navigation AND app restarts.
 */
export function usePersistedMultiSort<K extends string>({
  storageKey,
  validKeys,
  defaultRules,
  defaultAscKeys = [],
  maxRules = DEFAULT_MAX_RULES,
}: UsePersistedMultiSortConfig<K>): MultiSortController<K> {
  const validSet = useMemo(() => new Set<string>(validKeys), [validKeys]);
  const ascSet = useMemo(() => new Set<string>(defaultAscKeys), [defaultAscKeys]);
  const modeStorageKey = `${storageKey}.multiMode`;

  const readRules = useCallback((): SortRule<K>[] => {
    try {
      return parsePersistedSortRules<K>(
        window.localStorage.getItem(storageKey),
        validSet,
        defaultRules,
        maxRules
      );
    } catch {
      return [...defaultRules];
    }
  }, [storageKey, validSet, defaultRules, maxRules]);

  const readMultiMode = useCallback((): boolean => {
    try {
      return window.localStorage.getItem(modeStorageKey) === "1";
    } catch {
      return false;
    }
  }, [modeStorageKey]);

  const [rules, setRules] = useState<SortRule<K>[]>(readRules);
  const [multiMode, setMultiModeState] = useState<boolean>(readMultiMode);

  // Sync if storageKey switches dynamically
  const prevKeyRef = useRef(storageKey);
  useEffect(() => {
    if (prevKeyRef.current !== storageKey) {
      prevKeyRef.current = storageKey;
      setRules(readRules());
      setMultiModeState(readMultiMode());
    }
  }, [storageKey, readRules, readMultiMode]);

  const persistRules = useCallback(
    (updater: (prev: SortRule<K>[]) => SortRule<K>[]) => {
      setRules((prev) => {
        const next = updater(prev);
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(next));
        } catch {
          // ignore storage quota errors
        }
        return next;
      });
    },
    [storageKey]
  );

  const setMultiMode = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      setMultiModeState((prev) => {
        const resolved = typeof next === "function" ? next(prev) : next;
        try {
          window.localStorage.setItem(modeStorageKey, resolved ? "1" : "0");
        } catch {
          // ignore storage quota errors
        }
        return resolved;
      });
    },
    [modeStorageKey]
  );

  const onHeaderClick = useCallback(
    (
      key: K,
      event?: { shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }
    ) => {
      const useMulti = Boolean(
        multiMode || event?.shiftKey || event?.ctrlKey || event?.metaKey
      );
      const defaultDir: SortDirection = ascSet.has(key) ? "asc" : "desc";
      persistRules((prev) =>
        applySortToggle(prev, key, {
          multi: useMulti,
          defaultDir,
          maxRules,
        })
      );
    },
    [multiMode, ascSet, persistRules, maxRules]
  );

  const flipKey = useCallback(
    (key: K) => {
      persistRules((prev) => flipSortRule(prev, key));
    },
    [persistRules]
  );

  const removeKey = useCallback(
    (key: K) => {
      persistRules((prev) => removeSortRule(prev, key, defaultRules));
    },
    [persistRules, defaultRules]
  );

  const resetSort = useCallback(() => {
    persistRules(() => [...defaultRules]);
  }, [persistRules, defaultRules]);

  const ruleIndexMap = useMemo(() => {
    const map = new Map<K, number>();
    rules.forEach((r, i) => map.set(r.key, i));
    return map;
  }, [rules]);

  const getRuleIndex = useCallback(
    (key: K) => ruleIndexMap.get(key) ?? -1,
    [ruleIndexMap]
  );

  const getRule = useCallback(
    (key: K) => {
      const idx = ruleIndexMap.get(key);
      return idx !== undefined ? rules[idx] : undefined;
    },
    [ruleIndexMap, rules]
  );

  const isDefault = useMemo(() => {
    if (rules.length !== defaultRules.length) return false;
    return rules.every(
      (r, i) => r.key === defaultRules[i].key && r.dir === defaultRules[i].dir
    );
  }, [rules, defaultRules]);

  return {
    rules,
    multiMode,
    setMultiMode,
    getRuleIndex,
    getRule,
    onHeaderClick,
    flipKey,
    removeKey,
    resetSort,
    isDefault,
  };
}
