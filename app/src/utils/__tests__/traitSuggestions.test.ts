import { describe, expect, it } from "vitest";
import type { FieldItem } from "../../types";
import { extractFootAbility, footRatingWord } from "../footAbility";
import { RAM_PLAYER_FIELD_TEMPLATES } from "../ramEntityHydrator";
import {
  ROLES_BY_GROUP,
  ROLE_TRAIT_PLANS,
  TRAIT_ROLES,
  TRAIT_ROLE_LABELS,
  extractPlayerAttributes,
  sideTraitsForRole,
  getTraitRole,
  TRAIT_CONFLICTS,
  TRAIT_LABELS,
  disableAvoidChanges,
  enableSuggestionChanges,
  detectPlayerSide,
  indexTraitFields,
  sideTraits,
  suggestTraitsForPlayer,
  traitIdForLabel,
  type TraitId,
  type TraitSuggestion,
} from "../traitSuggestions";

const POS = "Thuộc tính > Vị trí";
const TRAIT = "Thuộc tính > Đặc điểm cầu thủ";

let seq = 0;
function makeField(path: string, name: string, value: string, kind: FieldItem["kind"]): FieldItem {
  seq += 1;
  return {
    id: `f${seq}`,
    group: "PlayerAttributeSections",
    path,
    name,
    kind,
    value,
    displayValue: value,
    isReadOnly: false,
    stableKey: `${path}::${name}`,
  };
}

const POSITION_NAMES = [
  "Goalkeeper", "Hậu vệ trái", "Hậu vệ trung tâm", "Hậu vệ phải", "Hậu vệ cánh trái", "Hậu vệ cánh phải",
  "DM", "Tiền vệ trái", "Tiền vệ trung tâm", "Tiền vệ phải", "Tiền vệ tấn công trái",
  "Tiền vệ tấn công trung tâm", "Tiền vệ tấn công phải", "Tiền đạo",
];

function makePlayer(
  positions: Record<string, number>,
  opts: { left?: number; right?: number; activeTraits?: TraitId[]; attrs?: Record<string, number> } = {},
): FieldItem[] {
  const fields = POSITION_NAMES.map((name) => makeField(POS, name, String(positions[name] ?? 1), "number"));
  fields.push(makeField(POS, "Chân trái", String(opts.left ?? 8), "number"));
  fields.push(makeField(POS, "Chân phải", String(opts.right ?? 20), "number"));
  for (const [id, labels] of Object.entries(TRAIT_LABELS) as Array<[TraitId, readonly string[]]>) {
    fields.push(makeField(TRAIT, labels[0], opts.activeTraits?.includes(id) ? "True" : "False", "boolean"));
  }
  if (opts.attrs) {
    // Attribute fields exactly as the RAM hydrator names them; unspecified ones default to 10.
    for (const tpl of RAM_PLAYER_FIELD_TEMPLATES) {
      if (!/(Kỹ thuật|Tinh thần|Thể chất)$/.test(tpl.path)) continue;
      fields.push(makeField(tpl.path, tpl.name, String(opts.attrs[tpl.key] ?? 10), "number"));
    }
  }
  return fields;
}

const ids = (list: Array<{ id: TraitId }>) => list.map((s) => s.id);

describe("footAbility", () => {
  it("reads draft-aware foot ratings and ignores non-foot fields", () => {
    const fields = makePlayer({ "Tiền đạo": 20 }, { left: 13, right: 20 });
    expect(extractFootAbility(fields)).toEqual({ left: 13, right: 20 });
    const left = fields.find((f) => f.name === "Chân trái")!;
    expect(extractFootAbility(fields, (f) => (f.id === left.id ? "17" : f.value))).toEqual({ left: 17, right: 20 });
    expect(extractFootAbility([makeField(TRAIT, "Bám biên", "true", "boolean")])).toEqual({ left: null, right: null });
  });

  it("maps 1–20 to FM-style words", () => {
    expect(footRatingWord(20)).toBe("Rất mạnh");
    expect(footRatingWord(15)).toBe("Mạnh");
    expect(footRatingWord(12)).toBe("Khá mạnh");
    expect(footRatingWord(9)).toBe("Tạm được");
    expect(footRatingWord(5)).toBe("Yếu");
    expect(footRatingWord(1)).toBe("Rất yếu");
  });
});

describe("trait catalog", () => {
  it("covers all 61 FM27 traits with unique, resolvable labels", () => {
    expect(Object.keys(TRAIT_LABELS)).toHaveLength(61);
    for (const [id, labels] of Object.entries(TRAIT_LABELS)) {
      for (const label of labels) expect(traitIdForLabel(label)).toBe(id);
    }
    expect(traitIdForLabel("thuong xuyen sut bong day uy luc")).toBe("shootsWithPower");
    expect(traitIdForLabel("Không tồn tại")).toBeNull();
  });

  it("only indexes boolean fields under the traits section", () => {
    const fields = [
      makeField(TRAIT, "Bám biên", "false", "boolean"),
      makeField("Thuộc tính > Thể lực", "Bám biên", "false", "boolean"),
      makeField(TRAIT, "Bám biên 2", "false", "boolean"),
    ];
    const index = indexTraitFields(fields);
    expect([...index.keys()]).toEqual(["hugsLine"]);
    expect(index.get("hugsLine")?.id).toBe(fields[0].id);
  });

  it("never recommends and avoids the same trait within a role plan", () => {
    for (const plan of Object.values(ROLE_TRAIT_PLANS)) {
      expect(plan.recommend.filter((id) => plan.avoid.includes(id))).toEqual([]);
      for (const [a, b] of TRAIT_CONFLICTS) {
        expect(plan.recommend.includes(a) && plan.recommend.includes(b)).toBe(false);
      }
    }
  });
});

describe("detectPlayerSide / sideTraits", () => {
  it("detects natural flank from wide position ratings", () => {
    expect(detectPlayerSide(makePlayer({ "Tiền vệ tấn công trái": 18 }))).toBe("left");
    expect(detectPlayerSide(makePlayer({ "Hậu vệ phải": 16 }))).toBe("right");
    expect(detectPlayerSide(makePlayer({ "Tiền vệ trái": 15, "Tiền vệ phải": 15 }))).toBe("both");
    expect(detectPlayerSide(makePlayer({ "Tiền đạo": 20 }))).toBeNull();
  });

  it("suggests inverted vs traditional winger moves by stronger foot", () => {
    expect(sideTraits("W", "left", { left: 8, right: 20 })).toContain("cutsInsideFromLeft");
    expect(sideTraits("W", "left", { left: 20, right: 8 })).toEqual(["dribblesDownLeft"]);
    expect(sideTraits("W", "right", { left: 19, right: 6 })).toContain("cutsInsideFromRight");
    expect(sideTraits("W", "both", { left: 16, right: 18 })).toEqual(["cutsInsideBothWings"]);
    expect(sideTraits("FB", "right", { left: 5, right: 20 })).toEqual(["dribblesDownRight"]);
    expect(sideTraits("ST", "left", { left: 5, right: 20 })).toEqual([]);
  });
});

describe("suggestTraitsForPlayer", () => {
  it("gives finisher traits to a striker and flags harmful ones", () => {
    const result = suggestTraitsForPlayer(makePlayer({ "Tiền đạo": 20 }));
    expect(result.roleGroups).toEqual(["ST"]);
    expect(ids(result.recommend)).toEqual(expect.arrayContaining(["placesShots", "beatsOffsideTrap", "roundsKeeper"]));
    expect(ids(result.avoid)).toEqual(expect.arrayContaining(["staysBack", "avoidsWeakFoot"]));
    expect(result.totalTraits).toBe(61);
  });

  it("gives defensive traits to a centre-back", () => {
    const result = suggestTraitsForPlayer(makePlayer({ "Hậu vệ trung tâm": 20 }));
    expect(result.roleGroups).toEqual(["CB"]);
    expect(ids(result.recommend)).toEqual(expect.arrayContaining(["staysBack", "marksTightly", "staysOnFeet"]));
    expect(ids(result.avoid)).toContain("divesIntoTackles");
  });

  it("gives a goalkeeper keeper-specific traits", () => {
    const result = suggestTraitsForPlayer(makePlayer({ Goalkeeper: 20 }));
    expect(result.roleGroups).toEqual(["GK"]);
    expect(ids(result.recommend)).toEqual(expect.arrayContaining(["playsWithFeet", "gkLongThrows"]));
  });

  it("covers DM, CM, AM, fullback and winger plans", () => {
    expect(ids(suggestTraitsForPlayer(makePlayer({ DM: 19 })).recommend)).toContain("dictatesTempo");
    expect(ids(suggestTraitsForPlayer(makePlayer({ "Tiền vệ trung tâm": 19 })).recommend)).toContain("triesKillerBalls");
    expect(ids(suggestTraitsForPlayer(makePlayer({ "Tiền vệ tấn công trung tâm": 19 })).recommend)).toContain("arrivesLateInBox");
    const fb = suggestTraitsForPlayer(makePlayer({ "Hậu vệ trái": 18 }, { left: 20, right: 6 }));
    expect(fb.roleGroups).toEqual(["FB"]);
    expect(ids(fb.recommend)).toEqual(expect.arrayContaining(["dribblesDownLeft", "getsForward"]));
    const inverted = suggestTraitsForPlayer(makePlayer({ "Tiền vệ tấn công trái": 20 }, { left: 7, right: 20 }));
    expect(ids(inverted.recommend)[0]).toBe("cutsInsideFromLeft");
  });

  it("merges up to two natural positions without contradictions", () => {
    // Bruno Fernandes-like: AMC 20 / MC 17, right-footed.
    const result = suggestTraitsForPlayer(makePlayer({ "Tiền vệ tấn công trung tâm": 20, "Tiền vệ trung tâm": 17, DM: 13 }));
    expect(result.roleGroups).toEqual(["AM", "CM"]);
    expect(result.roles.map((r) => r.group)).toEqual(expect.arrayContaining(["AM", "CM"]));
    expect(result.selectedRole?.id).toBe("AttackingMidfielder");
    const recommended = ids(result.recommend);
    expect(recommended[0]).toBe("arrivesLateInBox");
    expect(result.recommend[0].roles).toEqual(["Tiền vệ tấn công"]);
    expect(recommended.length).toBeLessThanOrEqual(8);
    for (const [a, b] of TRAIT_CONFLICTS) {
      expect(recommended.includes(a) && recommended.includes(b)).toBe(false);
    }
    expect(ids(result.avoid).some((id) => recommended.includes(id))).toBe(false);
  });

  it("reports active state, active conflicts and active count from drafts", () => {
    const fields = makePlayer({ "Hậu vệ trung tâm": 20 }, { activeTraits: ["divesIntoTackles"] });
    const staysBack = fields.find((f) => f.name === TRAIT_LABELS.staysBack[0])!;
    const result = suggestTraitsForPlayer(fields, {
      getValue: (f) => (f.id === staysBack.id ? "true" : f.value),
    });
    expect(result.activeCount).toBe(2);
    expect(result.recommend.find((s) => s.id === "staysBack")?.active).toBe(true);
    const staysOnFeet = result.recommend.find((s) => s.id === "staysOnFeet")!;
    expect(staysOnFeet.active).toBe(false);
    expect(staysOnFeet.conflicts.map((f) => f.name)).toEqual([TRAIT_LABELS.divesIntoTackles[0]]);
    expect(result.avoid.find((s) => s.id === "divesIntoTackles")?.active).toBe(true);
  });

  it("returns nothing when the entity has no trait fields", () => {
    const fields = makePlayer({ "Tiền đạo": 20 }).filter((f) => f.path !== TRAIT);
    const result = suggestTraitsForPlayer(fields);
    expect(result.recommend).toEqual([]);
    expect(result.avoid).toEqual([]);
    expect(result.totalTraits).toBe(0);
  });
});

describe("bulk trait changes", () => {
  const field = (name: string, value = "false") =>
    ({ stableKey: name, name, path: "Thuộc tính > Đặc điểm cầu thủ", kind: "boolean", value }) as unknown as FieldItem;
  const sug = (f: FieldItem, extra: Partial<TraitSuggestion> = {}): TraitSuggestion =>
    ({ id: "placesShots", label: f.name, field: f, active: f.value === "true", roles: ["Tiền đạo"], conflicts: [], core: false, ...extra });

  it("enables inactive suggestions and switches off their active conflicts", () => {
    const power = field("Sút bóng đầy uy lực", "true");
    const placed = field("Sút bóng vào góc hiểm");
    const already = field("Thường xuyên sút xa", "true");
    const changes = enableSuggestionChanges([sug(placed, { conflicts: [power], core: true }), sug(already)]);
    expect(changes).toEqual([{ field: placed, value: "true" }, { field: power, value: "false" }]);
  });

  it("limits to the core set when asked", () => {
    const a = field("A");
    const b = field("B");
    expect(enableSuggestionChanges([sug(a, { core: true }), sug(b)], { coreOnly: true })).toEqual([{ field: a, value: "true" }]);
  });

  it("turns off only active avoid traits", () => {
    const on = field("Giữ bóng quá lâu", "true");
    const off = field("Không chọc khe");
    expect(disableAvoidChanges([sug(on), sug(off)])).toEqual([{ field: on, value: "false" }]);
  });
});

describe("role catalog", () => {
  const validIds = new Set(Object.keys(TRAIT_LABELS));

  it("has sane, conflict-free plans with valid trait ids", () => {
    expect(TRAIT_ROLES).toHaveLength(40);
    for (const role of TRAIT_ROLES) {
      expect(role.recommend.length, role.id).toBeGreaterThanOrEqual(4);
      expect(role.groups.length, role.id).toBeGreaterThan(0);
      expect(role.key.length, role.id).toBeGreaterThanOrEqual(4);
      expect(new Set(role.recommend).size, role.id).toBe(role.recommend.length);
      for (const id of [...role.recommend, ...role.avoid]) expect(validIds.has(id), `${role.id}:${id}`).toBe(true);
      expect(role.recommend.filter((id) => role.avoid.includes(id)), role.id).toEqual([]);
      for (const [a, b] of TRAIT_CONFLICTS) {
        expect(role.recommend.includes(a) && role.recommend.includes(b), `${role.id}: ${a}/${b}`).toBe(false);
      }
    }
  });

  it("offers at least one role per position group and only known roles", () => {
    for (const group of Object.keys(TRAIT_ROLE_LABELS) as Array<keyof typeof ROLES_BY_GROUP>) {
      expect(ROLES_BY_GROUP[group].length, group).toBeGreaterThan(0);
      for (const id of ROLES_BY_GROUP[group]) expect(getTraitRole(id)?.groups).toContain(group);
    }
    expect(getTraitRole("Poacher")?.name).toBe("Poacher");
    expect(getTraitRole("Nope")).toBeNull();
  });

  it.each([
    ["AdvancedWingBack", ["WB"]],
    ["InsideWingBack", ["FB", "WB"]],
    ["PlaymakingWingBack", ["FB", "WB"]],
    ["BoxToBoxMidfielder", ["DM"]],
    ["BoxToBoxPlaymaker", ["DM"]],
    ["AttackingMidfielder", ["CM", "AM"]],
    ["AdvancedPlaymaker", ["CM", "AM"]],
    ["WideCentralMidfielder", ["CM"]],
    ["ChannelMidfielder", ["CM", "AM"]],
    ["FreeRole", ["AM"]],
    ["SecondStriker", ["AM"]],
  ])("offers %s only for the eligible FM27 groups", (id, groups) => {
    expect(getTraitRole(id)?.groups).toEqual(groups);
  });

  it("keeps role side extras free of conflicts with the role plan", () => {
    for (const role of TRAIT_ROLES) {
      for (const side of ["left", "right", "both"] as const) {
        for (const feet of [{ left: 6, right: 20 }, { left: 20, right: 6 }, { left: 16, right: 17 }]) {
          const extras = sideTraitsForRole(role, role.groups[0], side, feet);
          for (const [a, b] of TRAIT_CONFLICTS) {
            expect(extras.includes(a) && extras.includes(b)).toBe(false);
          }
        }
      }
    }
    const inside = getTraitRole("InsideForward")!;
    expect(sideTraitsForRole(inside, "W", "left", { left: 6, right: 20 })).toEqual(["cutsInsideFromLeft", "movesBallToRightFoot"]);
    expect(sideTraitsForRole(getTraitRole("Winger")!, "W", "right", { left: 20, right: 6 })).toEqual(["dribblesDownRight"]);
    expect(sideTraitsForRole(getTraitRole("CentreForward")!, "ST", "left", { left: 6, right: 20 })).toEqual([]);
  });
});

describe("role fit", () => {
  const poacherAttrs = {
    finishing: 19, off_the_ball: 18, anticipation: 18, composure: 17, first_touch: 15, acceleration: 15, decisions: 14,
    heading: 7, strength: 7, jumping_reach: 6, bravery: 8, balance: 9,
  };
  const targetAttrs = {
    heading: 19, strength: 19, jumping_reach: 18, bravery: 17, balance: 16, finishing: 13, aggression: 15, teamwork: 14,
    off_the_ball: 11, anticipation: 11, composure: 11, pace: 8, acceleration: 8, dribbling: 7,
  };
  const creativeAttrs = {
    passing: 19, vision: 19, technique: 18, first_touch: 18, decisions: 17, composure: 17, flair: 17,
    finishing: 8, pace: 9, acceleration: 9, strength: 7, heading: 6, tackling: 5,
  };

  it("reads attributes by RAM template name + section", () => {
    const attrs = extractPlayerAttributes(makePlayer({ "Tiền đạo": 20 }, { attrs: { finishing: 18, off_the_ball: 16 } }));
    expect(attrs.get("finishing")).toBe(18);
    expect(attrs.get("off_the_ball")).toBe(16);
    expect(attrs.get("jumping_reach")).toBe(10);
  });

  it("ranks Poacher above Target Forward for a box finisher", () => {
    const result = suggestTraitsForPlayer(makePlayer({ "Tiền đạo": 20 }, { attrs: poacherAttrs }));
    const order = result.roles.map((r) => r.id);
    expect(order.indexOf("Poacher")).toBeLessThan(order.indexOf("TargetForward"));
    expect(order[0]).toBe("Poacher");
    expect(result.selectedRole?.id).toBe("Poacher");
    expect(ids(result.recommend)).toEqual(expect.arrayContaining(["beatsOffsideTrap", "penaltyBoxPlayer"]));
    for (let i = 1; i < result.roles.length; i++) {
      expect(result.roles[i - 1].fit!).toBeGreaterThanOrEqual(result.roles[i].fit!);
    }
  });

  it("ranks Target Forward first for a tall, strong striker", () => {
    const result = suggestTraitsForPlayer(makePlayer({ "Tiền đạo": 20 }, { attrs: targetAttrs }));
    expect(result.roles[0].id).toBe("TargetForward");
    expect(ids(result.recommend)[0]).toBe("playsWithBackToGoal");
  });

  it("ranks a playmaker role first for a creative AM", () => {
    const result = suggestTraitsForPlayer(makePlayer({ "Tiền vệ tấn công trung tâm": 20 }, { attrs: creativeAttrs }));
    expect(result.roles[0].id).toBe("AdvancedPlaymaker");
    expect(result.roles.map(({ id }) => id)).not.toContain("Enganche");
  });

  it("only offers roles for the player's natural positions", () => {
    const result = suggestTraitsForPlayer(makePlayer({ "Tiền đạo": 20 }, { attrs: poacherAttrs }));
    expect(result.roles.every((r) => r.group === "ST")).toBe(true);
    expect(result.roles.map(({ id }) => id).sort()).toEqual([
      "CentreForward", "ChannelForward", "DeepLyingForward", "FalseNine", "Poacher", "TargetForward",
    ]);
  });

  it("switches suggestions when another role is selected", () => {
    const fields = makePlayer({ "Tiền đạo": 20 }, { attrs: poacherAttrs });
    const poacher = suggestTraitsForPlayer(fields);
    const falseNine = suggestTraitsForPlayer(fields, { roleId: "FalseNine" });
    expect(falseNine.selectedRole?.id).toBe("FalseNine");
    expect(ids(falseNine.recommend)).toContain("comesDeep");
    expect(ids(falseNine.recommend)).not.toContain("beatsOffsideTrap");
    expect(ids(falseNine.avoid)).toContain("beatsOffsideTrap");
    expect(ids(poacher.recommend)).not.toEqual(ids(falseNine.recommend));
    expect(falseNine.recommend.filter((s) => s.core)).toHaveLength(5);
    // Unknown / unavailable role ids fall back to the best fit.
    expect(suggestTraitsForPlayer(fields, { roleId: "CentreBack" }).selectedRole?.id).toBe("Poacher");
  });
});
