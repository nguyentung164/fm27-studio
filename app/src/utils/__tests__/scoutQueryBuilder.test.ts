import { describe, expect, it } from "vitest";
import type { ScoutQueryGroup } from "../../types";
import {
  BUILT_IN_SAVED_FILTERS,
  createEmptyScoutRule,
  evaluateScoutQueryGroup,
  getDefaultOpForField,
  getValidOpsForField,
  isBuiltInSavedFilter,
  type EvaluableScoutItem,
} from "../scoutQueryBuilder";

function makePlayer(overrides: Partial<EvaluableScoutItem> = {}): EvaluableScoutItem {
  return {
    index: 0,
    kind: "player",
    refKey: "person:1001",
    uid: 1001,
    name: "Test Player",
    age: 22,
    ca: 140,
    pa: 160,
    position: "MC",
    nationality: "Brazil",
    clubName: "Benfica",
    wage: 35_000,
    isNewgen: false,
    contractMonths: 24,
    metaScore: 78,
    attrs: {
      pace: 14,
      jumpingReach: 13,
      finishing: 12,
    },
    ...overrides,
  };
}

describe("scoutQueryBuilder — BUILT_IN_SAVED_FILTERS & factories", () => {
  it("provides all 5 curated built-in saved filter presets with valid queryGroups", () => {
    expect(BUILT_IN_SAVED_FILTERS).toHaveLength(5);
    const names = BUILT_IN_SAVED_FILTERS.map((f) => f.name);
    expect(names).toEqual([
      "Wonderkid U19 PA≥160",
      "Tiền đạo tốc độ cao (Pace≥15)",
      "Trung vệ không chiến (JR≥15)",
      "Hàng hời sắp hết HĐ (≤12 thg)",
      "Newgen tiềm năng (+25 PA)",
    ]);

    for (const f of BUILT_IN_SAVED_FILTERS) {
      expect(isBuiltInSavedFilter(f.id)).toBe(true);
      expect(f.queryGroup?.rules.length).toBeGreaterThanOrEqual(2);
    }
    expect(isBuiltInSavedFilter("user_custom_1")).toBe(false);
  });

  it("creates unique empty scout rules with valid default field & operator", () => {
    const r1 = createEmptyScoutRule();
    const r2 = createEmptyScoutRule();
    expect(r1.id).not.toBe(r2.id);
    expect(r1.field).toBe("pa");
    expect(r1.op).toBe("gte");
    expect(r1.value).toBe("");
  });

  it("returns appropriate operators for numeric, string, and boolean fields", () => {
    expect(getValidOpsForField("isNewgen")).toEqual(["is_true", "is_false"]);
    expect(getDefaultOpForField("isNewgen")).toBe("is_true");

    expect(getValidOpsForField("club")).toEqual(["contains", "eq", "neq"]);
    expect(getDefaultOpForField("club")).toBe("contains");

    expect(getValidOpsForField("ca")).toEqual(["gte", "lte", "eq", "neq"]);
    expect(getDefaultOpForField("ca")).toBe("gte");
  });
});

describe("scoutQueryBuilder — evaluateScoutQueryGroup logic & fields", () => {
  it("returns true when queryGroup is undefined, empty, or contains only blank rules", () => {
    const p = makePlayer();
    expect(evaluateScoutQueryGroup(p, undefined)).toBe(true);
    expect(evaluateScoutQueryGroup(p, { logic: "AND", rules: [] })).toBe(true);
    expect(
      evaluateScoutQueryGroup(p, {
        logic: "AND",
        rules: [createEmptyScoutRule()],
      })
    ).toBe(true);
  });

  it("evaluates built-in preset #1: Wonderkid U19 PA>=160", () => {
    const preset = BUILT_IN_SAVED_FILTERS[0].queryGroup;
    expect(evaluateScoutQueryGroup(makePlayer({ age: 18, pa: 172 }), preset)).toBe(
      true
    );
    expect(evaluateScoutQueryGroup(makePlayer({ age: 19, pa: -9 }), preset)).toBe(
      true
    );
    expect(evaluateScoutQueryGroup(makePlayer({ age: 20, pa: 180 }), preset)).toBe(
      false
    );
    expect(evaluateScoutQueryGroup(makePlayer({ age: 17, pa: 155 }), preset)).toBe(
      false
    );
  });

  it("evaluates built-in preset #2 & #3: Fast Striker (ST + Pace>=15) and Aerial CB (DC + JR>=15)", () => {
    const fastStrikerGroup = BUILT_IN_SAVED_FILTERS[1].queryGroup;
    const aerialCbGroup = BUILT_IN_SAVED_FILTERS[2].queryGroup;

    const striker = makePlayer({
      position: "AM (R), ST (C)",
      attrs: { pace: 16 },
    });
    const slowStriker = makePlayer({
      position: "ST",
      attrs: { pace: 13 },
    });
    expect(evaluateScoutQueryGroup(striker, fastStrikerGroup)).toBe(true);
    expect(evaluateScoutQueryGroup(slowStriker, fastStrikerGroup)).toBe(false);

    // FM bracket notation "D (LC)" must match "DC" via smart position token matching,
    // and ScanItem.attrValues with "AttributeJumpingReach" must also resolve!
    const aerialCb = makePlayer({
      position: "D (LC)",
      attrs: undefined,
      attrValues: { AttributeJumpingReach: 17 },
    });
    const shortCb = makePlayer({
      position: "D (C)",
      attrs: { jumpingReach: 12 },
    });
    expect(evaluateScoutQueryGroup(aerialCb, aerialCbGroup)).toBe(true);
    expect(evaluateScoutQueryGroup(shortCb, aerialCbGroup)).toBe(false);
  });

  it("evaluates built-in preset #4 & #5: Expiring Bargain (<=12m & CA>=120) and Newgen (+25 PA)", () => {
    const expiringGroup = BUILT_IN_SAVED_FILTERS[3].queryGroup;
    const newgenGroup = BUILT_IN_SAVED_FILTERS[4].queryGroup;

    expect(
      evaluateScoutQueryGroup(
        makePlayer({ contractMonths: 6, ca: 135 }),
        expiringGroup
      )
    ).toBe(true);
    expect(
      evaluateScoutQueryGroup(
        makePlayer({ contractMonths: 18, ca: 150 }),
        expiringGroup
      )
    ).toBe(false);

    expect(
      evaluateScoutQueryGroup(
        makePlayer({ isNewgen: true, ca: 120, pa: 155 }),
        newgenGroup
      )
    ).toBe(true);
    expect(
      evaluateScoutQueryGroup(
        makePlayer({ isNewgen: false, ca: 120, pa: 170 }),
        newgenGroup
      )
    ).toBe(false);
    expect(
      evaluateScoutQueryGroup(
        makePlayer({ isNewgen: true, ca: 140, pa: 155 }),
        newgenGroup
      )
    ).toBe(false);
  });

  it("supports AND vs OR logic accurately on multi-rule groups", () => {
    const p = makePlayer({ age: 27, ca: 165, pa: 168 });

    const andGroup: ScoutQueryGroup = {
      logic: "AND",
      rules: [
        { id: "r1", field: "age", op: "lte", value: "21" },
        { id: "r2", field: "ca", op: "gte", value: "160" },
      ],
    };
    const orGroup: ScoutQueryGroup = {
      ...andGroup,
      logic: "OR",
    };

    expect(evaluateScoutQueryGroup(p, andGroup)).toBe(false);
    expect(evaluateScoutQueryGroup(p, orGroup)).toBe(true);
  });

  it("supports all numeric operators (gte, lte, eq, neq) across wage, metaScore, and headroom", () => {
    const p = makePlayer({
      wage: "£45K/w",
      metaScore: 82,
      ca: 130,
      pa: 160, // headroom = 30
    });

    expect(
      evaluateScoutQueryGroup(p, {
        logic: "AND",
        rules: [
          { id: "1", field: "wage", op: "lte", value: "50000" },
          { id: "2", field: "metaScore", op: "eq", value: "82" },
          { id: "3", field: "headroom", op: "gte", value: "30" },
          { id: "4", field: "ca", op: "neq", value: "150" },
        ],
      })
    ).toBe(true);

    expect(
      evaluateScoutQueryGroup(p, {
        logic: "AND",
        rules: [{ id: "5", field: "ca", op: "neq", value: "130" }],
      })
    ).toBe(false);
  });

  it("supports accent-insensitive string matching (contains, eq, neq) on nationality and club", () => {
    const p = makePlayer({
      nationality: "Việt Nam",
      clubName: "São Paulo FC",
    });

    expect(
      evaluateScoutQueryGroup(p, {
        logic: "AND",
        rules: [
          { id: "n1", field: "nationality", op: "eq", value: "viet nam" },
          { id: "c1", field: "club", op: "contains", value: "sao paulo" },
          { id: "c2", field: "club", op: "neq", value: "chelsea" },
        ],
      })
    ).toBe(true);

    expect(
      evaluateScoutQueryGroup(p, {
        logic: "AND",
        rules: [{ id: "n2", field: "nationality", op: "neq", value: "Việt Nam" }],
      })
    ).toBe(false);
  });

  it("supports is_true and is_false boolean operators on isNewgen", () => {
    const newgen = makePlayer({ isNewgen: true });
    const realPlayer = makePlayer({ isNewgen: false });

    const onlyNewgen: ScoutQueryGroup = {
      logic: "AND",
      rules: [{ id: "b1", field: "isNewgen", op: "is_true", value: "" }],
    };
    const onlyReal: ScoutQueryGroup = {
      logic: "AND",
      rules: [{ id: "b2", field: "isNewgen", op: "is_false", value: "" }],
    };

    expect(evaluateScoutQueryGroup(newgen, onlyNewgen)).toBe(true);
    expect(evaluateScoutQueryGroup(realPlayer, onlyNewgen)).toBe(false);
    expect(evaluateScoutQueryGroup(realPlayer, onlyReal)).toBe(true);
    expect(evaluateScoutQueryGroup(newgen, onlyReal)).toBe(false);
  });

  it("resolves hidden ScanItem attributes (consistency, importantMatches, professionalism, injuryProneness) via attr field", () => {
    const reliable = makePlayer({
      consistency: 17,
      importantMatches: 16,
      injuryProneness: 4,
    });

    expect(
      evaluateScoutQueryGroup(reliable, {
        logic: "AND",
        rules: [
          { id: "h1", field: "attr", attrKey: "consistency", op: "gte", value: "15" },
          { id: "h2", field: "attr", attrKey: "injuryProneness", op: "lte", value: "6" },
        ],
      })
    ).toBe(true);
  });

  it("falls back to estimating contractMonths from ISO contractExpiry when contractMonths is absent", () => {
    const soon = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(); // ~3 months
    const far = new Date(Date.now() + 900 * 24 * 60 * 60 * 1000).toISOString(); // ~30 months

    const group: ScoutQueryGroup = {
      logic: "AND",
      rules: [{ id: "cm1", field: "contractMonths", op: "lte", value: "6" }],
    };

    expect(
      evaluateScoutQueryGroup(
        makePlayer({ contractMonths: undefined, contractExpiry: soon }),
        group
      )
    ).toBe(true);
    expect(
      evaluateScoutQueryGroup(
        makePlayer({ contractMonths: undefined, contractExpiry: far }),
        group
      )
    ).toBe(false);
  });

  it("handles FM composite slash positions, Vietnamese positions, eq/neq on position, and avoids substring false positives", () => {
    // Composite slash positions
    expect(
      evaluateScoutQueryGroup(makePlayer({ position: "D/WB (L)" }), {
        logic: "AND",
        rules: [{ id: "p1", field: "position", op: "contains", value: "DL" }],
      })
    ).toBe(true);
    expect(
      evaluateScoutQueryGroup(makePlayer({ position: "D/WB/M (R)" }), {
        logic: "AND",
        rules: [{ id: "p2", field: "position", op: "contains", value: "RWB" }],
      })
    ).toBe(true);
    expect(
      evaluateScoutQueryGroup(makePlayer({ position: "M/AM (C)" }), {
        logic: "AND",
        rules: [{ id: "p3", field: "position", op: "contains", value: "MC" }],
      })
    ).toBe(true);
    expect(
      evaluateScoutQueryGroup(makePlayer({ position: "D (C)" }), {
        logic: "AND",
        rules: [{ id: "p4", field: "position", op: "contains", value: "D (C)" }],
      })
    ).toBe(true);

    // No substring false positives: AM (C) must NOT match MC; AM (L) must NOT match ML; DM must NOT match D/M
    expect(
      evaluateScoutQueryGroup(makePlayer({ position: "AM (C)" }), {
        logic: "AND",
        rules: [{ id: "fp1", field: "position", op: "contains", value: "MC" }],
      })
    ).toBe(false);
    expect(
      evaluateScoutQueryGroup(makePlayer({ position: "AM (L)" }), {
        logic: "AND",
        rules: [{ id: "fp2", field: "position", op: "contains", value: "ML" }],
      })
    ).toBe(false);
    expect(
      evaluateScoutQueryGroup(makePlayer({ position: "DM" }), {
        logic: "AND",
        rules: [{ id: "fp3", field: "position", op: "contains", value: "D" }],
      })
    ).toBe(false);

    // eq & neq use structured token matching ("ST (C)" == "ST", neq "ST" excludes "ST (C)")
    expect(
      evaluateScoutQueryGroup(makePlayer({ position: "ST (C)" }), {
        logic: "AND",
        rules: [{ id: "eq1", field: "position", op: "eq", value: "ST" }],
      })
    ).toBe(true);
    expect(
      evaluateScoutQueryGroup(makePlayer({ position: "AM (RL), ST (C)" }), {
        logic: "AND",
        rules: [{ id: "eq2", field: "position", op: "eq", value: "ST" }],
      })
    ).toBe(false);
    expect(
      evaluateScoutQueryGroup(makePlayer({ position: "ST (C)" }), {
        logic: "AND",
        rules: [{ id: "neq1", field: "position", op: "neq", value: "ST" }],
      })
    ).toBe(false);
    expect(
      evaluateScoutQueryGroup(makePlayer({ position: "D (C)" }), {
        logic: "AND",
        rules: [{ id: "neq2", field: "position", op: "neq", value: "ST" }],
      })
    ).toBe(true);

    // Vietnamese localized positions + space-insensitive nationality ("Việt Nam" <-> "Vietnam")
    expect(
      evaluateScoutQueryGroup(
        makePlayer({ position: "TVTC (TP) / TĐ (G)", nationality: "Vietnam" }),
        {
          logic: "AND",
          rules: [
            { id: "vn1", field: "position", op: "contains", value: "ST" },
            { id: "vn2", field: "nationality", op: "eq", value: "Việt Nam" },
          ],
        }
      )
    ).toBe(true);
  });

  it("parses FM27 DD/MM/YYYY EndDateShortText in contractMonths rules", () => {
    const soonDate = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
    const soonDmy = `${soonDate.getUTCDate()}/${soonDate.getUTCMonth() + 1}/${soonDate.getUTCFullYear()}`;
    const farDate = new Date(Date.now() + 900 * 24 * 60 * 60 * 1000);
    const farDmy = `${farDate.getUTCDate()}/${farDate.getUTCMonth() + 1}/${farDate.getUTCFullYear()}`;

    const group: ScoutQueryGroup = {
      logic: "AND",
      rules: [{ id: "cm_dmy", field: "contractMonths", op: "lte", value: "6" }],
    };

    expect(
      evaluateScoutQueryGroup(
        makePlayer({ contractMonths: undefined, contractExpiry: soonDmy }),
        group
      )
    ).toBe(true);
    expect(
      evaluateScoutQueryGroup(
        makePlayer({ contractMonths: undefined, contractExpiry: farDmy }),
        group
      )
    ).toBe(false);
  });
});
