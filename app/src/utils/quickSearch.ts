import type { EntityKind, GlobalSearchResult, SquadPlayer } from "../types";
import { matchesQuery, normalizeSearch } from "./text";

export type QuickSearchScope = "all" | "person" | "club";

export interface QuickSearchOptions {
  scope?: QuickSearchScope;
  shouldAbort?: () => boolean;
}

/**
 * Retry delays (total ~5.65s) covering FM27's ~4.5s post-IGE `game.Search` bind blackout
 * while remaining instantaneously cancellable via `shouldAbort` between ticks.
 */
export const SEARCH_RETRY_DELAYS_MS: readonly number[] = [
  550, 900, 1200, 1400, 1600,
];

export function isTransientSearchUnavailableError(
  errText?: string | null
): boolean {
  return /Search reference unavailable|busy/i.test(errText ?? "");
}

export function matchesQuickSearchScope(
  kind: EntityKind,
  scope: QuickSearchScope
): boolean {
  if (scope === "all") return true;
  if (scope === "person") return kind === "person";
  return kind === "club" || kind === "national_team";
}

function computeNameRelevanceScore(
  name: string,
  uid: number,
  normQuery: string,
  tokens: string[]
): number {
  if (!normQuery) return 0;
  const normName = normalizeSearch(name);
  if (!normName) return 0;

  if (normName === normQuery) return 500;
  if (uid > 0 && String(uid) === normQuery) return 480;
  if (normName.startsWith(normQuery)) return 440;

  const words = normName.split(" ").filter(Boolean);
  if (words.some((w) => w === normQuery)) return 430;
  if (words.some((w) => w.startsWith(normQuery))) return 400;

  if (normName.includes(normQuery)) return 340;

  if (tokens.length > 1 && tokens.every((t) => normName.includes(t))) {
    const allWordPrefix = tokens.every((t) =>
      words.some((w) => w.startsWith(t))
    );
    return allWordPrefix ? 360 : 300;
  }

  return 0;
}

/**
 * Instant accent-insensitive local squad matcher for TitlebarQuickSearch.
 * Fixes reversed `matchesQuery(haystack, query)` ordering and ranks direct
 * name matches ahead of secondary matches, breaking ties by CA descending.
 */
export function filterSquadPlayersForQuickSearch(
  squad: SquadPlayer[],
  query: string,
  cap?: number
): SquadPlayer[] {
  const trimmed = query.trim();
  const normQ = normalizeSearch(trimmed);
  const tokens = normQ ? normQ.split(" ").filter(Boolean) : [];
  const limit = cap ?? (trimmed ? 8 : 12);

  const matched = trimmed
    ? squad.filter((p) =>
        matchesQuery(`${p.name} ${p.position || ""} ${p.uid || ""}`, trimmed)
      )
    : squad.slice();

  matched.sort((a, b) => {
    if (normQ) {
      const sa = computeNameRelevanceScore(a.name, a.uid, normQ, tokens);
      const sb = computeNameRelevanceScore(b.name, b.uid, normQ, tokens);
      if (sb !== sa) return sb - sa;
    }
    return (b.ca || 0) - (a.ca || 0);
  });

  return matched.slice(0, limit);
}

/**
 * Deduplicate, scope-filter, and relevance-rank FM27 Global Search results so
 * exact / word-prefix / substring matches (e.g. "Lamine Yamal" for "Yamal")
 * always appear above FM27's fuzzy club noise ("Hamar", "Damac", "KAMAZ").
 */
export function rankAndFilterGlobalSearchResults(
  results: GlobalSearchResult[],
  query: string,
  scope: QuickSearchScope,
  limit = 20,
  exclude?: { uids?: Set<number>; refKeys?: Set<string> }
): GlobalSearchResult[] {
  if (!Array.isArray(results) || results.length === 0 || limit <= 0) {
    return [];
  }

  const trimmed = query.trim();
  const normQ = normalizeSearch(trimmed);
  const tokens = normQ ? normQ.split(" ").filter(Boolean) : [];

  const seenUids = new Set<number>(exclude?.uids);
  const seenRefKeys = new Set<string>(exclude?.refKeys);
  const candidates: Array<{
    item: GlobalSearchResult;
    score: number;
    idx: number;
  }> = [];

  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    if (!r || !matchesQuickSearchScope(r.kind, scope)) continue;
    if (r.kind === "person" && r.uid > 0 && seenUids.has(r.uid)) continue;
    if (r.refKey && seenRefKeys.has(r.refKey)) continue;
    if (r.refKey) seenRefKeys.add(r.refKey);
    if (r.kind === "person" && r.uid > 0) seenUids.add(r.uid);

    const textScore = computeNameRelevanceScore(r.name, r.uid, normQ, tokens);
    // Slight preference for people on ties inside "all" scope, while still allowing
    // exact club matches (e.g. "Real Madrid" = 510) to rank above partial person hits (430).
    const kindBonus =
      scope === "all"
        ? r.kind === "person"
          ? 30
          : r.kind === "club"
          ? 10
          : 5
        : 0;

    candidates.push({
      item: r,
      score: textScore + kindBonus,
      idx: i,
    });
  }

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.idx - b.idx;
  });

  return candidates.slice(0, limit).map((c) => c.item);
}

export type QuickSearchPanelState =
  | "results"
  | "error"
  | "disconnected"
  | "too_short"
  | "loading"
  | "empty";

/**
 * Deterministic UI state resolver for TitlebarQuickSearch.
 * Guarantees "Không tìm thấy" is NEVER shown while a debounce timer or search
 * for the active (trimmedQuery, activeScope) pair has not yet settled.
 */
export function resolveQuickSearchPanelState(params: {
  itemCount: number;
  loading: boolean;
  error: string | null;
  connected: boolean;
  trimmedQuery: string;
  searchedTerm: string;
  searchedScope: QuickSearchScope;
  activeScope: QuickSearchScope;
}): QuickSearchPanelState {
  if (params.itemCount > 0) return "results";
  if (params.error) return "error";
  if (!params.connected) return "disconnected";
  if (params.trimmedQuery.length < 2) return "too_short";
  if (params.loading) return "loading";

  const settledForCurrentQuery =
    normalizeSearch(params.searchedTerm) ===
      normalizeSearch(params.trimmedQuery) &&
    params.searchedScope === params.activeScope;

  if (!settledForCurrentQuery) {
    return "loading";
  }
  return "empty";
}
