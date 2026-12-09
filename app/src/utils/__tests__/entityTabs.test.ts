import { describe, expect, it } from "vitest";
import {
  addSelectedPlayers,
  closeOtherEntityTabs,
  cycleTriState,
  DEFAULT_MAX_ENTITY_TABS,
  matchesTriState,
  removeEntityTab,
  removeSelectedPlayer,
  toggleSelectedPlayer,
  upsertEntityTab,
  type EntityTabItem,
  type SelectedPlayerItem,
} from "../entityTabs";

const makeTab = (
  refKey: string,
  name: string,
  openedAt: number,
  extra: Partial<EntityTabItem> = {}
): EntityTabItem => ({
  refKey,
  kind: "person",
  name,
  openedAt,
  ...extra,
});

const makePlayer = (
  refKey: string,
  uid: number,
  name: string,
  extra: Partial<SelectedPlayerItem> = {}
): SelectedPlayerItem => ({
  refKey,
  uid,
  name,
  ...extra,
});

describe("entityTabs — pure reducers", () => {
  describe("upsertEntityTab", () => {
    it("inserts new tabs in order without mutating input", () => {
      const initial: EntityTabItem[] = [];
      const first = upsertEntityTab(
        initial,
        makeTab("person:1", "Lamine Yamal", 100, { uid: 1, ca: 162, pa: 194 })
      );
      const second = upsertEntityTab(
        first,
        makeTab("club:10", "FC Barcelona", 200, { kind: "club", uid: 10 })
      );

      expect(initial).toHaveLength(0);
      expect(first).toHaveLength(1);
      expect(second.map((t) => t.refKey)).toEqual(["person:1", "club:10"]);
      expect(second[0]).toMatchObject({
        refKey: "person:1",
        name: "Lamine Yamal",
        ca: 162,
        pa: 194,
        openedAt: 100,
      });
    });

    it("updates existing tab in-place, preserving tab position and merging metadata", () => {
      const tabs = [
        makeTab("person:1", "Pedri", 100, {
          uid: 1,
          position: "MC",
          ca: 168,
          isFemale: false,
        }),
        makeTab("person:2", "Aitana Bonmatí", 200, {
          uid: 2,
          isFemale: true,
        }),
      ];

      const updated = upsertEntityTab(tabs, {
        refKey: "person:1",
        kind: "person",
        name: "Pedri González",
        pa: 185,
        openedAt: 500,
      });

      expect(updated).toHaveLength(2);
      expect(updated.map((t) => t.refKey)).toEqual(["person:1", "person:2"]);
      expect(updated[0]).toEqual({
        refKey: "person:1",
        kind: "person",
        name: "Pedri González",
        uid: 1,
        position: "MC",
        ca: 168,
        pa: 185,
        isFemale: false,
        openedAt: 500,
      });
    });

    it("evicts the least-recently-opened tab when exceeding maxTabs", () => {
      let tabs: EntityTabItem[] = [
        makeTab("person:1", "Alpha", 100),
        makeTab("person:2", "Beta", 200),
        makeTab("person:3", "Gamma", 300),
      ];

      // Re-open Alpha so Beta (openedAt: 200) becomes the oldest
      tabs = upsertEntityTab(tabs, makeTab("person:1", "Alpha", 450), 3);
      // Insert Delta -> Beta should be evicted, order of remaining preserved
      tabs = upsertEntityTab(tabs, makeTab("person:4", "Delta", 500), 3);

      expect(tabs.map((t) => t.refKey)).toEqual([
        "person:1",
        "person:3",
        "person:4",
      ]);
    });

    it("enforces default maxTabs limit (12)", () => {
      let tabs: EntityTabItem[] = [];
      for (let i = 1; i <= DEFAULT_MAX_ENTITY_TABS + 3; i++) {
        tabs = upsertEntityTab(
          tabs,
          makeTab(`person:${i}`, `Player ${i}`, i * 10)
        );
      }

      expect(tabs).toHaveLength(DEFAULT_MAX_ENTITY_TABS);
      expect(tabs[0].refKey).toBe("person:4");
      expect(tabs[tabs.length - 1].refKey).toBe(
        `person:${DEFAULT_MAX_ENTITY_TABS + 3}`
      );
    });

    it("ignores empty or whitespace-only refKey", () => {
      const tabs = [makeTab("person:1", "Yamal", 100)];
      const next = upsertEntityTab(tabs, {
        refKey: "   ",
        kind: "person",
        name: "Invalid",
        openedAt: 200,
      });
      expect(next).toEqual(tabs);
      expect(next).not.toBe(tabs);
    });
  });

  describe("removeEntityTab", () => {
    const threeTabs = [
      makeTab("person:1", "One", 100),
      makeTab("person:2", "Two", 200),
      makeTab("person:3", "Three", 300),
    ];

    it("activates right neighbor when closing an active middle tab", () => {
      const res = removeEntityTab(threeTabs, "person:2", "person:2");
      expect(res.tabs.map((t) => t.refKey)).toEqual(["person:1", "person:3"]);
      expect(res.nextActiveRefKey).toBe("person:3");
    });

    it("activates left neighbor when closing the active last tab", () => {
      const res = removeEntityTab(threeTabs, "person:3", "person:3");
      expect(res.tabs.map((t) => t.refKey)).toEqual(["person:1", "person:2"]);
      expect(res.nextActiveRefKey).toBe("person:2");
    });

    it("activates next tab when closing the active first tab", () => {
      const res = removeEntityTab(threeTabs, "person:1", "person:1");
      expect(res.tabs.map((t) => t.refKey)).toEqual(["person:2", "person:3"]);
      expect(res.nextActiveRefKey).toBe("person:2");
    });

    it("returns null nextActiveRefKey when closing the only open tab", () => {
      const single = [makeTab("person:1", "Only", 100)];
      const res = removeEntityTab(single, "person:1", "person:1");
      expect(res.tabs).toEqual([]);
      expect(res.nextActiveRefKey).toBeNull();
    });

    it("preserves activeRefKey when closing an inactive tab (or when activeRefKey is null)", () => {
      const keepActive = removeEntityTab(threeTabs, "person:2", "person:1");
      expect(keepActive.tabs.map((t) => t.refKey)).toEqual([
        "person:1",
        "person:3",
      ]);
      expect(keepActive.nextActiveRefKey).toBe("person:1");

      const keepNull = removeEntityTab(threeTabs, "person:2", null);
      expect(keepNull.tabs.map((t) => t.refKey)).toEqual([
        "person:1",
        "person:3",
      ]);
      expect(keepNull.nextActiveRefKey).toBeNull();
    });

    it("is a no-op when refKey does not exist", () => {
      const res = removeEntityTab(threeTabs, "person:999", "person:2");
      expect(res.tabs).toEqual(threeTabs);
      expect(res.nextActiveRefKey).toBe("person:2");
    });
  });

  describe("closeOtherEntityTabs", () => {
    it("keeps only the target tab", () => {
      const tabs = [
        makeTab("person:1", "One", 100),
        makeTab("club:2", "Arsenal", 200, { kind: "club" }),
        makeTab("nation:3", "Việt Nam", 300, { kind: "nation" }),
      ];

      expect(closeOtherEntityTabs(tabs, "club:2").map((t) => t.refKey)).toEqual(
        ["club:2"]
      );
      expect(closeOtherEntityTabs(tabs, "missing")).toEqual([]);
    });
  });
});

describe("selectedPlayersBasket — pure reducers", () => {
  describe("toggleSelectedPlayer", () => {
    it("adds a player if absent and removes them if already selected", () => {
      const p1 = makePlayer("person:1", 1, "Jude Bellingham", {
        position: "MC",
        ca: 175,
        pa: 188,
      });
      const p2 = makePlayer("person:2", 2, "Bukayo Saka", {
        position: "AMR",
        ca: 170,
        pa: 182,
      });

      const afterAdd1 = toggleSelectedPlayer([], p1);
      expect(afterAdd1).toEqual([p1]);

      const afterAdd2 = toggleSelectedPlayer(afterAdd1, p2);
      expect(afterAdd2.map((p) => p.refKey)).toEqual(["person:1", "person:2"]);

      const afterRemove1 = toggleSelectedPlayer(afterAdd2, p1);
      expect(afterRemove1.map((p) => p.refKey)).toEqual(["person:2"]);
    });

    it("ignores empty refKey without mutating the original list", () => {
      const initial = [makePlayer("person:1", 1, "Saka")];
      const next = toggleSelectedPlayer(initial, makePlayer("  ", 2, "Ghost"));
      expect(next).toEqual(initial);
      expect(next).not.toBe(initial);
    });
  });

  describe("addSelectedPlayers", () => {
    it("appends unique players, deduplicates incoming batch, and merges metadata for existing entries", () => {
      const existing = [
        makePlayer("person:1", 1, "Endrick", { club: "Real Madrid", age: 18 }),
      ];

      const next = addSelectedPlayers(existing, [
        makePlayer("person:1", 1, "Endrick", { ca: 145, pa: 184 }),
        makePlayer("person:2", 2, "Estêvão", { position: "AMR", ca: 142 }),
        makePlayer("person:2", 2, "Estêvão", { pa: 186 }),
        makePlayer("  ", 3, "Blank"),
      ]);

      expect(next).toHaveLength(2);
      expect(next[0]).toEqual({
        refKey: "person:1",
        uid: 1,
        name: "Endrick",
        club: "Real Madrid",
        age: 18,
        ca: 145,
        pa: 184,
      });
      expect(next[1]).toEqual({
        refKey: "person:2",
        uid: 2,
        name: "Estêvão",
        position: "AMR",
        ca: 142,
        pa: 186,
      });
    });
  });

  describe("removeSelectedPlayer", () => {
    it("removes only the specified refKey", () => {
      const list = [
        makePlayer("person:1", 1, "One"),
        makePlayer("person:2", 2, "Two"),
      ];
      expect(removeSelectedPlayer(list, "person:1").map((p) => p.refKey)).toEqual(
        ["person:2"]
      );
      expect(removeSelectedPlayer(list, "person:999")).toEqual(list);
    });
  });
});

describe("tri-state filters — cycleTriState & matchesTriState", () => {
  it("cycles cleanly: any -> only -> exclude -> any", () => {
    expect(cycleTriState("any")).toBe("only");
    expect(cycleTriState("only")).toBe("exclude");
    expect(cycleTriState("exclude")).toBe("any");
  });

  it("matches boolean flags accurately for all three states", () => {
    expect(matchesTriState(true, "any")).toBe(true);
    expect(matchesTriState(false, "any")).toBe(true);

    expect(matchesTriState(true, "only")).toBe(true);
    expect(matchesTriState(false, "only")).toBe(false);

    expect(matchesTriState(true, "exclude")).toBe(false);
    expect(matchesTriState(false, "exclude")).toBe(true);
  });
});
