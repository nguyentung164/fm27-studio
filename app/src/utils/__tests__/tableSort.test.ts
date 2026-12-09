import { describe, expect, it } from "vitest";
import {
  applySortToggle,
  compareBySortRules,
  compareNullableNumber,
  compareNullableString,
  flipSortRule,
  parsePersistedSortRules,
  removeSortRule,
  type SortRule,
} from "../tableSort";

type Col = "ca" | "pa" | "age" | "name" | "wage";

describe("applySortToggle", () => {
  it("toggles direction on single-column re-click and replaces on another column", () => {
    const r0: SortRule<Col>[] = [{ key: "ca", dir: "desc" }];
    const r1 = applySortToggle(r0, "ca", { multi: false, defaultDir: "desc" });
    expect(r1).toEqual([{ key: "ca", dir: "asc" }]);

    const r2 = applySortToggle(r1, "pa", { multi: false, defaultDir: "desc" });
    expect(r2).toEqual([{ key: "pa", dir: "desc" }]);

    // Plain click when multi-sort is active resets to single primary sort
    const multi: SortRule<Col>[] = [
      { key: "pa", dir: "desc" },
      { key: "ca", dir: "desc" },
    ];
    expect(applySortToggle(multi, "age", { multi: false, defaultDir: "asc" })).toEqual([
      { key: "age", dir: "asc" },
    ]);
  });

  it("appends columns in order (1, 2, 3), flips in place, and removes on 3rd click in multi mode", () => {
    let rules: SortRule<Col>[] = [{ key: "pa", dir: "desc" }];

    // Add 2nd sort column (CA desc)
    rules = applySortToggle(rules, "ca", { multi: true, defaultDir: "desc" });
    expect(rules).toEqual([
      { key: "pa", dir: "desc" },
      { key: "ca", dir: "desc" },
    ]);

    // Add 3rd sort column (Age asc)
    rules = applySortToggle(rules, "age", { multi: true, defaultDir: "asc" });
    expect(rules).toEqual([
      { key: "pa", dir: "desc" },
      { key: "ca", dir: "desc" },
      { key: "age", dir: "asc" },
    ]);

    // Click #2 (CA) again -> flips to asc while preserving order #2
    rules = applySortToggle(rules, "ca", { multi: true, defaultDir: "desc" });
    expect(rules).toEqual([
      { key: "pa", dir: "desc" },
      { key: "ca", dir: "asc" },
      { key: "age", dir: "asc" },
    ]);

    // Click #2 (CA) a 3rd time -> removes CA, promoting Age to #2
    rules = applySortToggle(rules, "ca", { multi: true, defaultDir: "desc" });
    expect(rules).toEqual([
      { key: "pa", dir: "desc" },
      { key: "age", dir: "asc" },
    ]);
  });

  it("never leaves the sort list empty when clicking the sole rule in multi mode", () => {
    let rules: SortRule<Col>[] = [{ key: "pa", dir: "desc" }];
    rules = applySortToggle(rules, "pa", { multi: true, defaultDir: "desc" });
    expect(rules).toEqual([{ key: "pa", dir: "asc" }]);
    rules = applySortToggle(rules, "pa", { multi: true, defaultDir: "desc" });
    expect(rules).toEqual([{ key: "pa", dir: "desc" }]);
  });

  it("enforces maxRules cap cleanly", () => {
    const rules: SortRule<Col>[] = [
      { key: "pa", dir: "desc" },
      { key: "ca", dir: "desc" },
    ];
    expect(
      applySortToggle(rules, "age", { multi: true, defaultDir: "asc", maxRules: 2 })
    ).toEqual([
      { key: "pa", dir: "desc" },
      { key: "age", dir: "asc" },
    ]);
  });
});

describe("flipSortRule & removeSortRule", () => {
  it("flips in place and removes with fallback", () => {
    const start: SortRule<Col>[] = [
      { key: "pa", dir: "desc" },
      { key: "age", dir: "asc" },
    ];
    expect(flipSortRule(start, "age")).toEqual([
      { key: "pa", dir: "desc" },
      { key: "age", dir: "desc" },
    ]);
    expect(removeSortRule(start, "pa", [{ key: "ca", dir: "desc" }])).toEqual([
      { key: "age", dir: "asc" },
    ]);
    expect(
      removeSortRule([{ key: "pa", dir: "desc" }], "pa", [{ key: "ca", dir: "desc" }])
    ).toEqual([{ key: "ca", dir: "desc" }]);
  });
});

describe("compareBySortRules", () => {
  interface MockPlayer {
    name: string;
    pa: number;
    ca: number;
    age: number | null;
  }

  const players: MockPlayer[] = [
    { name: "Charlie", pa: 190, ca: 150, age: 24 },
    { name: "Alpha", pa: 190, ca: 165, age: 21 },
    { name: "Beta", pa: 190, ca: 165, age: 19 },
    { name: "Delta", pa: 180, ca: 175, age: null },
  ];

  const compareField = (
    a: MockPlayer,
    b: MockPlayer,
    key: "pa" | "ca" | "age" | "name",
    dir: "asc" | "desc"
  ) => {
    switch (key) {
      case "pa":
        return compareNullableNumber(a.pa, b.pa, dir);
      case "ca":
        return compareNullableNumber(a.ca, b.ca, dir);
      case "age":
        return compareNullableNumber(a.age, b.age, dir);
      case "name":
        return compareNullableString(a.name, b.name, dir);
    }
  };

  it("applies 1st -> 2nd -> 3rd sort rules cleanly to break ties", () => {
    const rules: SortRule<"pa" | "ca" | "age" | "name">[] = [
      { key: "pa", dir: "desc" },
      { key: "ca", dir: "desc" },
      { key: "age", dir: "asc" },
    ];
    const sorted = [...players].sort((a, b) =>
      compareBySortRules(a, b, rules, compareField)
    );
    expect(sorted.map((p) => p.name)).toEqual(["Beta", "Alpha", "Charlie", "Delta"]);
  });

  it("keeps null/missing values at the bottom for both asc and desc", () => {
    const asc = [...players].sort((a, b) =>
      compareBySortRules(a, b, [{ key: "age", dir: "asc" }], compareField)
    );
    expect(asc.map((p) => p.name)).toEqual(["Beta", "Alpha", "Charlie", "Delta"]);

    const desc = [...players].sort((a, b) =>
      compareBySortRules(a, b, [{ key: "age", dir: "desc" }], compareField)
    );
    expect(desc.map((p) => p.name)).toEqual(["Charlie", "Alpha", "Beta", "Delta"]);
  });
});

describe("parsePersistedSortRules", () => {
  const valid = new Set<string>(["ca", "pa", "age", "name", "wage"]);
  const defaults: SortRule<Col>[] = [{ key: "ca", dir: "desc" }];

  it("restores valid persisted multi-sort rules and strips invalid/duplicate entries", () => {
    const raw = JSON.stringify([
      { key: "pa", dir: "desc" },
      { key: "unknown", dir: "asc" },
      { key: "pa", dir: "asc" },
      { key: "age", dir: "asc" },
      { key: "wage", dir: "bad" },
    ]);
    expect(parsePersistedSortRules<Col>(raw, valid, defaults)).toEqual([
      { key: "pa", dir: "desc" },
      { key: "age", dir: "asc" },
    ]);
  });

  it("falls back to defaults on null, empty, or corrupted JSON", () => {
    expect(parsePersistedSortRules<Col>(null, valid, defaults)).toEqual(defaults);
    expect(parsePersistedSortRules<Col>("{bad json", valid, defaults)).toEqual(defaults);
    expect(parsePersistedSortRules<Col>("[]", valid, defaults)).toEqual(defaults);
  });
});
