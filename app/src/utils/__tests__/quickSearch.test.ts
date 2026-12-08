import { describe, expect, it } from "vitest";
import type { GlobalSearchResult, SquadPlayer } from "../../types";
import {
  filterSquadPlayersForQuickSearch,
  isTransientSearchUnavailableError,
  rankAndFilterGlobalSearchResults,
  resolveQuickSearchPanelState,
  SEARCH_RETRY_DELAYS_MS,
} from "../quickSearch";

function makePlayer(
  uid: number,
  name: string,
  ca: number,
  position = "AM (RLC)"
): SquadPlayer {
  return {
    refKey: `p_${uid}`,
    uid,
    name,
    sortName: name,
    position,
    ca,
    pa: Math.min(200, ca + 10),
    height: 180,
    age: 24,
    squadNumber: 10,
    nationality: "England",
  };
}

describe("quickSearch utilities", () => {
  describe("filterSquadPlayersForQuickSearch", () => {
    const squad: SquadPlayer[] = [
      makePlayer(1, "Bruno Fernandes", 178, "M/AM (C)"),
      makePlayer(2, "Benjamin Šeško", 150, "ST (C)"),
      makePlayer(3, "Senne Lammens", 154, "GK"),
      makePlayer(4, "Marcus Rashford", 153, "AM (RL), ST (C)"),
      makePlayer(5, "Lamine Yamal", 180, "AM (R)"),
    ];

    it("matches squad players accent-insensitively (regression for swapped matchesQuery args)", () => {
      expect(
        filterSquadPlayersForQuickSearch(squad, "Bruno").map((p) => p.name)
      ).toEqual(["Bruno Fernandes"]);

      expect(
        filterSquadPlayersForQuickSearch(squad, "sesko").map((p) => p.name)
      ).toEqual(["Benjamin Šeško"]);

      expect(
        filterSquadPlayersForQuickSearch(squad, "Yamal").map((p) => p.name)
      ).toEqual(["Lamine Yamal"]);

      expect(
        filterSquadPlayersForQuickSearch(squad, "GK").map((p) => p.name)
      ).toEqual(["Senne Lammens"]);
    });

    it("returns CA-sorted squad when query is empty", () => {
      const top3 = filterSquadPlayersForQuickSearch(squad, "", 3);
      expect(top3.map((p) => p.name)).toEqual([
        "Lamine Yamal",
        "Bruno Fernandes",
        "Senne Lammens",
      ]);
    });
  });

  describe("rankAndFilterGlobalSearchResults", () => {
    const mixedYamalResults: GlobalSearchResult[] = [
      { refKey: "c_1", uid: 101, name: "Hamar", kind: "club", category: "club" },
      { refKey: "c_2", uid: 102, name: "Damac", kind: "club", category: "club" },
      { refKey: "c_3", uid: 103, name: "KAMAZ", kind: "club", category: "club" },
      {
        refKey: "p_2000256231_db_42667",
        uid: 2000256231,
        name: "Lamine Yamal",
        kind: "person",
        category: "person",
      },
      {
        refKey: "p_91192694_db_1234",
        uid: 91192694,
        name: "Jamal Musiala",
        kind: "person",
        category: "person",
      },
    ];

    it("ranks Lamine Yamal #1 ahead of fuzzy club matches (Hamar/Damac/KAMAZ)", () => {
      const rankedAll = rankAndFilterGlobalSearchResults(
        mixedYamalResults,
        "Yamal",
        "all",
        20
      );
      expect(rankedAll[0]?.name).toBe("Lamine Yamal");
      expect(rankedAll[0]?.kind).toBe("person");

      const rankedPerson = rankAndFilterGlobalSearchResults(
        mixedYamalResults,
        "Yamal",
        "person",
        20
      );
      expect(rankedPerson.map((r) => r.name)).toEqual([
        "Lamine Yamal",
        "Jamal Musiala",
      ]);
    });

    it("ranks exact club matches ahead of partial person matches in 'all' scope", () => {
      const results: GlobalSearchResult[] = [
        {
          refKey: "p_1",
          uid: 1,
          name: "Real Madrid Castilla Coach",
          kind: "person",
        },
        {
          refKey: "c_1736",
          uid: 1736,
          name: "Real Madrid",
          kind: "club",
        },
      ];
      const ranked = rankAndFilterGlobalSearchResults(
        results,
        "Real Madrid",
        "all",
        10
      );
      expect(ranked[0]?.name).toBe("Real Madrid");
    });

    it("deduplicates against excluded squad UIDs and refKeys", () => {
      const ranked = rankAndFilterGlobalSearchResults(
        mixedYamalResults,
        "Yamal",
        "person",
        20,
        { uids: new Set([2000256231]) }
      );
      expect(ranked.map((r) => r.name)).toEqual(["Jamal Musiala"]);
    });

    it("includes national teams under 'club' scope", () => {
      const results: GlobalSearchResult[] = [
        { refKey: "nt_1", uid: 796, name: "Spain", kind: "national_team" },
        { refKey: "p_1", uid: 1, name: "Spain Player", kind: "person" },
      ];
      const ranked = rankAndFilterGlobalSearchResults(results, "Spain", "club");
      expect(ranked.map((r) => r.refKey)).toEqual(["nt_1"]);
    });
  });

  describe("resolveQuickSearchPanelState", () => {
    it("NEVER flashes 'empty' before the current query has settled (debounce / saveGuid reset race)", () => {
      // Transition from "Yama" -> "Yamal" on the render frame before effect runs
      expect(
        resolveQuickSearchPanelState({
          itemCount: 0,
          loading: false,
          error: null,
          connected: true,
          trimmedQuery: "Yamal",
          searchedTerm: "Yama",
          searchedScope: "all",
          activeScope: "all",
        })
      ).toBe("loading");

      // After saveGuid reset wiped searchedTerm to ""
      expect(
        resolveQuickSearchPanelState({
          itemCount: 0,
          loading: false,
          error: null,
          connected: true,
          trimmedQuery: "Yamal",
          searchedTerm: "",
          searchedScope: "all",
          activeScope: "all",
        })
      ).toBe("loading");

      // After scope changed from "all" -> "person" before scoped search completed
      expect(
        resolveQuickSearchPanelState({
          itemCount: 0,
          loading: false,
          error: null,
          connected: true,
          trimmedQuery: "Yamal",
          searchedTerm: "Yamal",
          searchedScope: "all",
          activeScope: "person",
        })
      ).toBe("loading");
    });

    it("shows 'empty' only when the exact (query, scope) has settled with 0 results", () => {
      expect(
        resolveQuickSearchPanelState({
          itemCount: 0,
          loading: false,
          error: null,
          connected: true,
          trimmedQuery: "XyzNotReal",
          searchedTerm: "xyznotreal",
          searchedScope: "person",
          activeScope: "person",
        })
      ).toBe("empty");
    });

    it("keeps 'results' visible while refreshing in background", () => {
      expect(
        resolveQuickSearchPanelState({
          itemCount: 1,
          loading: true,
          error: null,
          connected: true,
          trimmedQuery: "Yamal",
          searchedTerm: "Yama",
          searchedScope: "all",
          activeScope: "all",
        })
      ).toBe("results");
    });

    it("handles error, disconnected, and too_short states cleanly", () => {
      expect(
        resolveQuickSearchPanelState({
          itemCount: 0,
          loading: false,
          error: "FM27 đang bận",
          connected: true,
          trimmedQuery: "Yamal",
          searchedTerm: "Yamal",
          searchedScope: "all",
          activeScope: "all",
        })
      ).toBe("error");

      expect(
        resolveQuickSearchPanelState({
          itemCount: 0,
          loading: false,
          error: null,
          connected: false,
          trimmedQuery: "Yamal",
          searchedTerm: "",
          searchedScope: "all",
          activeScope: "all",
        })
      ).toBe("disconnected");

      expect(
        resolveQuickSearchPanelState({
          itemCount: 0,
          loading: false,
          error: null,
          connected: true,
          trimmedQuery: "Y",
          searchedTerm: "",
          searchedScope: "all",
          activeScope: "all",
        })
      ).toBe("too_short");
    });
  });

  describe("transient search retry helpers", () => {
    it("detects transient game.Search unavailable and busy errors", () => {
      expect(
        isTransientSearchUnavailableError("game.Search reference unavailable")
      ).toBe(true);
      expect(isTransientSearchUnavailableError("Bridge busy")).toBe(true);
      expect(isTransientSearchUnavailableError("HTTP 404")).toBe(false);
    });

    it("covers FM27's ~4.5s post-IGE game.Search blackout window", () => {
      const totalRetryMs = SEARCH_RETRY_DELAYS_MS.reduce((a, b) => a + b, 0);
      expect(totalRetryMs).toBeGreaterThanOrEqual(5000);
    });
  });
});
