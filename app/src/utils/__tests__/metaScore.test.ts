import { describe, expect, it } from "vitest";
import type { CustomWeightProfile, FieldItem } from "../../types";
import {
  BUILT_IN_WEIGHT_PROFILES,
  computePlayerMetaScore,
  extractNumericAttrsFromFields,
  getMetaVerdictBadgeClass,
} from "../metaScore";

function makeField(
  name: string,
  value: string,
  overrides: Partial<FieldItem> = {}
): FieldItem {
  return {
    id: `f_${name}`,
    group: "Sections",
    path: "Attributes",
    name,
    kind: "number",
    value,
    displayValue: value,
    isReadOnly: false,
    stableKey: `Attributes::${name}`,
    ...overrides,
  };
}

describe("FM-Arena Meta Score Engine (metaScore.ts)", () => {
  it("CA-145 high Pace/Accel/Stamina player beats slow CA-165 player on metaScore (overperformer vs ca_bloat)", () => {
    const fastCa145 = computePlayerMetaScore({
      ca: 145,
      pa: 155,
      age: 22,
      position: "AML",
      attrs: {
        pace: 18,
        acceleration: 18,
        stamina: 16,
        agility: 16,
        balance: 14,
        jumpingReach: 13,
        strength: 13,
        anticipation: 14,
        concentration: 13,
        workRate: 15,
        decisions: 13,
        composure: 13,
        offTheBall: 15,
        dribbling: 15,
        passing: 12,
        finishing: 13,
        firstTouch: 13,
      },
    });

    const slowCa165 = computePlayerMetaScore({
      ca: 165,
      pa: 170,
      age: 29,
      position: "AMC",
      attrs: {
        pace: 10,
        acceleration: 10,
        stamina: 11,
        agility: 11,
        balance: 12,
        jumpingReach: 9,
        strength: 11,
        anticipation: 16,
        concentration: 15,
        workRate: 11,
        decisions: 17,
        composure: 17,
        vision: 18,
        offTheBall: 16,
        dribbling: 16,
        passing: 18,
        finishing: 15,
        firstTouch: 18,
        technique: 18,
      },
    });

    expect(fastCa145.isEstimated).toBe(false);
    expect(slowCa165.isEstimated).toBe(false);
    expect(fastCa145.metaScore).toBeGreaterThan(slowCa165.metaScore);
    expect(fastCa145.physicalIndex).toBeGreaterThan(slowCa165.physicalIndex);
    expect(fastCa145.efficiencyGap).toBeGreaterThan(4.5);
    expect(slowCa165.efficiencyGap).toBeLessThan(-4.5);
    expect(fastCa145.verdict).toBe("overperformer");
    expect(fastCa145.verdictLabel).toBe("Đá vượt CA");
    expect(slowCa165.verdict).toBe("ca_bloat");
    expect(slowCa165.verdictLabel).toBe("Phồng CA");
  });

  it("classifies world-class physical + mental elite player as meta_monster", () => {
    const monster = computePlayerMetaScore({
      ca: 176,
      age: 24,
      position: "ST (C)",
      attrs: {
        pace: 19,
        acceleration: 19,
        stamina: 17,
        jumpingReach: 17,
        agility: 17,
        balance: 16,
        strength: 17,
        anticipation: 17,
        concentration: 16,
        workRate: 16,
        offTheBall: 18,
        composure: 17,
        dribbling: 17,
        finishing: 18,
        firstTouch: 16,
      },
    });

    expect(monster.metaScore).toBeGreaterThanOrEqual(84);
    expect(monster.verdict).toBe("meta_monster");
    expect(monster.verdictLabel).toBe("Quái vật Meta");
    expect(monster.thresholdWarnings).toHaveLength(0);
  });

  it("classifies a player whose attributes align with CA baseline as balanced", () => {
    const balanced = computePlayerMetaScore({
      ca: 140,
      age: 25,
      position: "M (C)",
      attrs: {
        pace: 13,
        acceleration: 14,
        stamina: 14,
        agility: 13,
        balance: 13,
        strength: 13,
        jumpingReach: 12,
        anticipation: 14,
        concentration: 13,
        workRate: 14,
        decisions: 14,
        passing: 14,
        dribbling: 13,
        tackling: 13,
      },
    });

    expect(balanced.verdict).toBe("balanced");
    expect(balanced.verdictLabel).toBe("Cân bằng");
    expect(Math.abs(balanced.efficiencyGap)).toBeLessThan(4.5);
  });

  it("weights Jumping Reach higher for CB and ST than general midfielders", () => {
    const aerialHeavyAttrs = {
      pace: 14,
      acceleration: 14,
      stamina: 14,
      agility: 14,
      balance: 14,
      strength: 14,
      anticipation: 14,
      concentration: 14,
      workRate: 14,
      dribbling: 14,
      passing: 14,
      finishing: 14,
      tackling: 14,
      jumpingReach: 20,
    };

    const asCb = computePlayerMetaScore({
      ca: 150,
      position: "D (C)",
      attrs: aerialHeavyAttrs,
    });
    const asSt = computePlayerMetaScore({
      ca: 150,
      position: "ST (C)",
      attrs: aerialHeavyAttrs,
    });
    const asMid = computePlayerMetaScore({
      ca: 150,
      position: "M (C)",
      attrs: aerialHeavyAttrs,
    });

    expect(asCb.metaScore).toBeGreaterThan(asMid.metaScore);
    expect(asSt.metaScore).toBeGreaterThan(asMid.metaScore);
  });

  it("uses Goalkeeper meta weights when isGoalkeeper is true or position is GK", () => {
    const eliteGkAttrs = {
      reflexes: 18,
      agility: 17,
      aerialReach: 17,
      oneOnOnes: 17,
      handling: 16,
      concentration: 16,
      positioning: 16,
      acceleration: 14,
      // Outfield stats intentionally awful — must NOT tank GK score
      pace: 6,
      finishing: 2,
      dribbling: 3,
      tackling: 3,
    };

    const byFlag = computePlayerMetaScore({
      ca: 150,
      isGoalkeeper: true,
      attrs: eliteGkAttrs,
    });
    const byPos = computePlayerMetaScore({
      ca: 150,
      position: "GK",
      attrs: eliteGkAttrs,
    });

    expect(byFlag.metaScore).toBeGreaterThanOrEqual(80);
    expect(byPos.metaScore).toBe(byFlag.metaScore);
    expect(byFlag.thresholdWarnings).toHaveLength(0);
    expect(byFlag.topStrengths[0]?.key).toBe("reflexes");
  });

  it("ranks a high-Reflexes/Agility/AerialReach GK higher than a weak-Reflexes GK with higher CA", () => {
    const metaGk = computePlayerMetaScore({
      ca: 142,
      position: "GK",
      attrs: {
        reflexes: 18,
        agility: 17,
        aerialReach: 16,
        oneOnOnes: 16,
        handling: 15,
        concentration: 14,
        positioning: 14,
        acceleration: 14,
      },
    });

    const bloatedGk = computePlayerMetaScore({
      ca: 162,
      position: "GK",
      attrs: {
        reflexes: 11,
        agility: 11,
        aerialReach: 11,
        oneOnOnes: 12,
        handling: 13,
        concentration: 13,
        positioning: 13,
        acceleration: 10,
        kicking: 19,
        throwing: 18,
        passing: 18,
      },
    });

    expect(metaGk.metaScore).toBeGreaterThan(bloatedGk.metaScore);
    expect(metaGk.efficiencyGap).toBeGreaterThan(bloatedGk.efficiencyGap);
  });

  it("computes customScore deterministically when CustomWeightProfile is supplied and omits it when null", () => {
    const playerInput = {
      ca: 150,
      position: "M (C)",
      attrs: {
        passing: 18,
        vision: 16,
        pace: 10,
        acceleration: 10,
        stamina: 12,
        workRate: 12,
      },
    };

    const withoutProfile = computePlayerMetaScore(playerInput, null);
    expect(withoutProfile.customScore).toBeUndefined();

    const passerProfile: CustomWeightProfile = {
      id: "custom_passer",
      name: "Passer Pure",
      positionGroup: "MID",
      weights: {
        passing: 5.0,
        vision: 5.0,
      },
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const withPasser = computePlayerMetaScore(playerInput, passerProfile);
    // Weighted avg = (18*5 + 16*5) / 10 = 17 => 17/20 * 100 = 85.0
    expect(withPasser.customScore).toBe(85);

    const speedProfile: CustomWeightProfile = {
      id: "custom_speed",
      name: "Speed Pure",
      positionGroup: "ALL",
      weights: {
        pace: 5.0,
        acceleration: 5.0,
      },
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const withSpeed = computePlayerMetaScore(playerInput, speedProfile);
    // Weighted avg = (10*5 + 10*5) / 10 = 10 => 10/20 * 100 = 50.0
    expect(withSpeed.customScore).toBe(50);
    // Underlying FM-Arena metaScore remains identical regardless of custom profile
    expect(withPasser.metaScore).toBe(withoutProfile.metaScore);
    expect(withSpeed.metaScore).toBe(withoutProfile.metaScore);
  });

  it("exports 4 built-in profiles that differentiate tactical player archetypes", () => {
    expect(BUILT_IN_WEIGHT_PROFILES).toHaveLength(4);
    const names = BUILT_IN_WEIGHT_PROFILES.map((p) => p.name);
    expect(names).toEqual([
      "FM-Arena Meta Chuẩn",
      "Gegenpress Cường độ cao",
      "Tiki-Taka Kiểm soát",
      "Phòng ngự Phản công",
    ]);

    const tikiTaka = BUILT_IN_WEIGHT_PROFILES.find((p) =>
      p.name.includes("Tiki-Taka")
    )!;
    const gegenpress = BUILT_IN_WEIGHT_PROFILES.find((p) =>
      p.name.includes("Gegenpress")
    )!;

    const maestro = {
      ca: 155,
      position: "M (C)",
      attrs: {
        passing: 19,
        firstTouch: 19,
        technique: 18,
        vision: 19,
        decisions: 18,
        composure: 18,
        pace: 11,
        acceleration: 11,
        stamina: 11,
        workRate: 11,
        aggression: 8,
        tackling: 9,
      },
    };

    const tikiScore = computePlayerMetaScore(maestro, tikiTaka).customScore!;
    const pressScore = computePlayerMetaScore(maestro, gegenpress).customScore!;
    expect(tikiScore).toBeGreaterThan(pressScore);
  });

  it("detects FM-Arena threshold warnings for low Pace, Acceleration, Stamina, WorkRate, Anticipation, and Concentration", () => {
    const res = computePlayerMetaScore({
      ca: 135,
      position: "M (C)",
      attrs: {
        pace: 9,
        acceleration: 10,
        stamina: 8,
        workRate: 9,
        anticipation: 10,
        concentration: 7,
        passing: 16,
        technique: 16,
      },
    });

    const warnedKeys = res.thresholdWarnings.map((w) => w.key);
    expect(warnedKeys).toContain("pace");
    expect(warnedKeys).toContain("acceleration");
    expect(warnedKeys).toContain("stamina");
    expect(warnedKeys).toContain("workRate");
    expect(warnedKeys).toContain("anticipation");
    expect(warnedKeys).toContain("concentration");
    for (const w of res.thresholdWarnings) {
      expect(w.minRecommended).toBe(11);
      expect(w.value).toBeLessThan(11);
      expect(w.labelVi.length).toBeGreaterThan(0);
    }
    // Most severe drop (concentration: 7 -> deficit 4) appears first
    expect(res.thresholdWarnings[0].key).toBe("concentration");
  });

  it("handles CA-only fallback without attrs cleanly (isEstimated: true, no NaN)", () => {
    const estimated = computePlayerMetaScore({
      ca: 148,
      pa: 175,
      age: 20,
      position: "ST (C)",
    });

    expect(estimated.isEstimated).toBe(true);
    expect(Number.isFinite(estimated.metaScore)).toBe(true);
    expect(Number.isNaN(estimated.metaScore)).toBe(false);
    expect(estimated.metaScore).toBeGreaterThan(55);
    expect(estimated.metaScore).toBeLessThanOrEqual(100);
    expect(Number.isFinite(estimated.physicalIndex)).toBe(true);
    expect(Number.isFinite(estimated.caExpectedScore)).toBe(true);
    expect(Number.isFinite(estimated.efficiencyGap)).toBe(true);
    expect(estimated.topStrengths).toEqual([]);
    expect(estimated.thresholdWarnings).toEqual([]);
  });

  it("guards against extreme/invalid inputs without producing NaN", () => {
    const weird = computePlayerMetaScore({
      ca: Number.NaN,
      pa: -10,
      age: 0,
      attrs: {
        pace: Number.NaN,
        acceleration: 0,
        stamina: 999,
      },
    });

    expect(weird.isEstimated).toBe(true);
    expect(Number.isNaN(weird.metaScore)).toBe(false);
    expect(Number.isNaN(weird.physicalIndex)).toBe(false);
    expect(Number.isNaN(weird.caExpectedScore)).toBe(false);
    expect(Number.isNaN(weird.efficiencyGap)).toBe(false);
    expect(weird.metaScore).toBeGreaterThanOrEqual(0);
    expect(weird.metaScore).toBeLessThanOrEqual(100);
  });

  it("extracts canonical AttrKey values from Vietnamese FM27 FieldItems", () => {
    const fields: FieldItem[] = [
      makeField("Tốc độ", "18"),
      makeField("Tăng tốc", "17"),
      makeField("Sức bền", "16"),
      makeField("Bật cao", "15"),
      makeField("Linh hoạt", "15"),
      makeField("Thăng bằng", "14"),
      makeField("Phán đoán", "16"),
      makeField("Tập trung", "14"),
      makeField("Năng nổ", "17"),
      makeField("Rê bóng", "16"),
      makeField("Chuyền bóng", "15"),
      makeField("Dứt điểm", "17"),
      makeField("Tắc bóng", "12"),
      makeField("Phản xạ", "18"),
      makeField("1 đối 1", "16"),
      makeField("Tầm với trên không", "15"),
    ];

    const attrs = extractNumericAttrsFromFields(fields);

    expect(attrs).toMatchObject({
      pace: 18,
      acceleration: 17,
      stamina: 16,
      jumpingReach: 15,
      agility: 15,
      balance: 14,
      anticipation: 16,
      concentration: 14,
      workRate: 17,
      dribbling: 16,
      passing: 15,
      finishing: 17,
      tackling: 12,
      reflexes: 18,
      oneOnOnes: 16,
      aerialReach: 15,
    });
  });

  it("extracts canonical AttrKey values from English FM27 FieldItems and skips invalid/staff fields", () => {
    const fields: FieldItem[] = [
      makeField("Pace", "17"),
      makeField("Acceleration", "18"),
      makeField("Stamina", "15"),
      makeField("Jumping Reach", "14"),
      makeField("Work Rate", "16"),
      makeField("Off The Ball", "15"),
      makeField("First Touch", "16"),
      makeField("Free Kick Taking", "13"),
      makeField("One On Ones", "17"),
      makeField("Aerial Reach", "16"),
      makeField("Reflexes", "18"),
      makeField("Handling", "15"),
      // Should be skipped: staff path, boolean kind, out-of-range
      makeField("Determination", "19", { path: "Staff Role / Coaching" }),
      makeField("Finishing", "true", { kind: "boolean" }),
      makeField("Passing", "180"), // > 20
      makeField("Dribbling", "0"), // < 1
    ];

    const attrs = extractNumericAttrsFromFields(fields);

    expect(attrs).toMatchObject({
      pace: 17,
      acceleration: 18,
      stamina: 15,
      jumpingReach: 14,
      workRate: 16,
      offTheBall: 15,
      firstTouch: 16,
      freeKickTaking: 13,
      oneOnOnes: 17,
      aerialReach: 16,
      reflexes: 18,
      handling: 15,
    });
    expect(attrs.determination).toBeUndefined();
    expect(attrs.finishing).toBeUndefined();
    expect(attrs.passing).toBeUndefined();
    expect(attrs.dribbling).toBeUndefined();
  });

  it("populates topStrengths sorted by attribute value descending with Vietnamese labels", () => {
    const res = computePlayerMetaScore({
      ca: 150,
      position: "ST",
      attrs: {
        pace: 19,
        finishing: 18,
        acceleration: 17,
        stamina: 15,
        passing: 11,
        tackling: 6,
      },
    });

    expect(res.topStrengths).toHaveLength(4);
    expect(res.topStrengths[0]).toEqual({
      key: "pace",
      labelVi: "Tốc độ",
      value: 19,
    });
    expect(res.topStrengths[1]).toEqual({
      key: "finishing",
      labelVi: "Dứt điểm",
      value: 18,
    });
  });

  it("returns valid dark and light tonal badge classes for all verdicts", () => {
    const verdicts = [
      "meta_monster",
      "overperformer",
      "balanced",
      "ca_bloat",
    ] as const;

    for (const v of verdicts) {
      const darkCls = getMetaVerdictBadgeClass(v, true);
      const lightCls = getMetaVerdictBadgeClass(v, false);
      expect(darkCls.length).toBeGreaterThan(5);
      expect(lightCls.length).toBeGreaterThan(5);
      expect(darkCls).not.toBe(lightCls);
    }
  });

  it("does not pollute customScore with GK weights on 47-attr FM27 RAM outfield players or outfield weights on GKs", () => {
    const builtInMeta = BUILT_IN_WEIGHT_PROFILES[0];
    // Full 47-attr FM27 RAM payload: elite CA 196 striker inevitably has 1..3 in GK attrs
    const seskoRam = computePlayerMetaScore(
      {
        ca: 196,
        pa: 198,
        age: 24,
        position: "ST (C)",
        isGoalkeeper: false,
        attrs: {
          pace: 18,
          acceleration: 17,
          stamina: 16,
          jumpingReach: 18,
          agility: 16,
          balance: 16,
          strength: 17,
          naturalFitness: 16,
          anticipation: 17,
          workRate: 16,
          concentration: 15,
          decisions: 16,
          composure: 17,
          offTheBall: 18,
          positioning: 8,
          vision: 14,
          teamwork: 15,
          determination: 16,
          dribbling: 16,
          passing: 14,
          firstTouch: 16,
          technique: 16,
          finishing: 18,
          tackling: 6,
          marking: 5,
          crossing: 11,
          heading: 17,
          // GK attributes present on every FM27 RAM player
          reflexes: 2,
          aerialReach: 2,
          oneOnOnes: 2,
          handling: 2,
          commandOfArea: 2,
          communication: 2,
          kicking: 2,
          throwing: 2,
          rushingOut: 2,
          eccentricity: 2,
          punching: 2,
        },
      },
      builtInMeta
    );

    expect(seskoRam.metaScore).toBeGreaterThanOrEqual(80);
    // Previously dragged down to ~61 by GK weights (14.0 weight at value 2)!
    expect(seskoRam.customScore).toBeGreaterThanOrEqual(78);
    expect(seskoRam.verdict).not.toBe("ca_bloat");

    // Full 47-attr FM27 RAM payload for elite CA 183 goalkeeper
    const lammensRam = computePlayerMetaScore(
      {
        ca: 183,
        pa: 188,
        age: 25,
        position: "GK",
        isGoalkeeper: true,
        attrs: {
          reflexes: 18,
          agility: 17,
          aerialReach: 17,
          oneOnOnes: 17,
          handling: 17,
          concentration: 16,
          positioning: 16,
          acceleration: 14,
          commandOfArea: 16,
          anticipation: 16,
          decisions: 15,
          communication: 15,
          kicking: 15,
          composure: 15,
          rushingOut: 14,
          throwing: 15,
          passing: 14,
          firstTouch: 14,
          jumpingReach: 16,
          balance: 15,
          strength: 15,
          // Outfield attributes present on every FM27 RAM goalkeeper
          pace: 9,
          stamina: 10,
          workRate: 10,
          offTheBall: 2,
          dribbling: 3,
          finishing: 2,
          tackling: 2,
        },
      },
      builtInMeta
    );

    expect(lammensRam.metaScore).toBeGreaterThanOrEqual(80);
    // Previously dragged down to ~64 by outfield weights!
    expect(lammensRam.customScore).toBeGreaterThanOrEqual(79);
    expect(lammensRam.verdict).not.toBe("ca_bloat");
  });

  it("keeps all 4 built-in profiles strictly on 0.5-step weights with complete GK coverage", () => {
    for (const profile of BUILT_IN_WEIGHT_PROFILES) {
      for (const [key, weight] of Object.entries(profile.weights)) {
        expect(weight, `${profile.id}.${key}`).toBeGreaterThan(0);
        expect(weight, `${profile.id}.${key}`).toBeLessThanOrEqual(5);
        expect(
          Math.round(weight * 2) / 2,
          `${profile.id}.${key} must be 0.5 step`
        ).toBe(weight);
      }
      // Every ALL built-in profile must score core GK shot-stopping stats
      expect(profile.weights.reflexes).toBeGreaterThanOrEqual(4.0);
      expect(profile.weights.handling).toBeGreaterThanOrEqual(2.5);
      expect(profile.weights.oneOnOnes).toBeGreaterThanOrEqual(2.5);
      expect(profile.weights.aerialReach).toBeGreaterThanOrEqual(2.0);
    }
  });

  it("honors customProfile.positionGroup and protects hybrid AM/ST + GK players from cross-line distortion", () => {
    const attOnlyProfile: CustomWeightProfile = {
      id: "custom_att_only",
      name: "ATT Specialized",
      positionGroup: "ATT",
      weights: { finishing: 5.0, offTheBall: 5.0, pace: 5.0 },
      updatedAt: "2026-01-01T00:00:00.000Z",
    };

    const mbeumoInput = {
      ca: 194,
      age: 27,
      position: "AM (RLC), ST (C)",
      isGoalkeeper: false,
      attrs: {
        pace: 18,
        acceleration: 18,
        stamina: 17,
        jumpingReach: 6,
        agility: 17,
        balance: 17,
        strength: 11,
        anticipation: 17,
        workRate: 15,
        concentration: 11,
        decisions: 12,
        composure: 18,
        offTheBall: 18,
        positioning: 5,
        teamwork: 12,
        aggression: 12,
        dribbling: 19,
        passing: 17,
        finishing: 18,
        tackling: 4,
        marking: 4,
        firstTouch: 19,
        technique: 19,
        reflexes: 1,
        aerialReach: 3,
        oneOnOnes: 3,
        handling: 2,
      },
    };

    const cbInput = {
      ca: 184,
      age: 20,
      position: "D (C)",
      isGoalkeeper: false,
      attrs: {
        pace: 19,
        acceleration: 15,
        stamina: 14,
        jumpingReach: 18,
        agility: 14,
        balance: 15,
        strength: 17,
        anticipation: 17,
        workRate: 14,
        concentration: 16,
        decisions: 16,
        composure: 18,
        offTheBall: 7,
        positioning: 17,
        teamwork: 14,
        aggression: 17,
        dribbling: 11,
        passing: 16,
        finishing: 5,
        tackling: 18,
        marking: 18,
        firstTouch: 14,
        technique: 13,
      },
    };

    // ATT-only custom profile applies to Mbeumo (AM/ST) but NOT to CB!
    const mbeumoAtt = computePlayerMetaScore(mbeumoInput, attOnlyProfile);
    const cbWithAtt = computePlayerMetaScore(cbInput, attOnlyProfile);
    expect(mbeumoAtt.customScore).toBe(90);
    expect(cbWithAtt.customScore).toBeUndefined();

    // Hybrid winger/AM (AM (RLC), ST (C)) must NOT be misclassified as target-man ST -> no ca_bloat!
    expect(mbeumoAtt.verdict).not.toBe("ca_bloat");
    expect(mbeumoAtt.thresholdWarnings.some((w) => w.key === "jumpingReach")).toBe(false);

    // Built-in Gegenpress & Counter Attack must NOT tank attackers with tackling/positioning or CBs with finishing
    const gegenpress = BUILT_IN_WEIGHT_PROFILES.find((p) => p.id === "builtin_gegenpress")!;
    const counter = BUILT_IN_WEIGHT_PROFILES.find((p) => p.id === "builtin_counter_attack")!;
    expect(mbeumoAtt.metaScore).toBeGreaterThanOrEqual(81);
    expect(computePlayerMetaScore(mbeumoInput, gegenpress).customScore!).toBeGreaterThanOrEqual(78);
    expect(computePlayerMetaScore(mbeumoInput, counter).customScore!).toBeGreaterThanOrEqual(80);
    expect(computePlayerMetaScore(cbInput, counter).customScore!).toBeGreaterThanOrEqual(80);
  });

  it("handles opposite-role-only ALL profiles, GK-specific custom weights, and multi-slash/Vietnamese positions accurately", () => {
    const eliteGkAttrs = {
      reflexes: 18,
      agility: 17,
      aerialReach: 17,
      oneOnOnes: 17,
      handling: 17,
      concentration: 16,
      positioning: 16,
      bravery: 18,
      strength: 16,
      jumpingReach: 16,
      // Outfield technical attributes are naturally 1..2 on a GK
      finishing: 1,
      dribbling: 2,
    };

    // 1. An ALL custom profile containing ONLY outfield technical weights must leave customScore undefined for GKs
    // (views fall back cleanly to positional metaScore rather than scoring a GK ~10/100 on finishing & dribbling!)
    const outfieldOnlyAllProfile: CustomWeightProfile = {
      id: "custom_outfield_only_all",
      name: "Finisher Only",
      positionGroup: "ALL",
      weights: { finishing: 5.0, dribbling: 5.0 },
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const gkWithOutfieldAll = computePlayerMetaScore(
      { ca: 175, position: "GK", isGoalkeeper: true, attrs: eliteGkAttrs },
      outfieldOnlyAllProfile
    );
    expect(gkWithOutfieldAll.customScore).toBeUndefined();
    expect(gkWithOutfieldAll.metaScore).toBeGreaterThanOrEqual(80);

    // 1b. CA-only input without real attributes must NEVER fake customScore = metaScore
    const caOnlyRes = computePlayerMetaScore(
      { ca: 155, pa: 170, age: 23, position: "ST (C)" },
      BUILT_IN_WEIGHT_PROFILES[1]
    );
    expect(caOnlyRes.isEstimated).toBe(true);
    expect(caOnlyRes.customScore).toBeUndefined();

    // 1c. Duplicating a built-in ALL profile (new non-builtin ID) MUST preserve identical scores (no cross-line cliff!)
    // and compute customVerdict from customScore (so a technical maestro under Tiki-Taka is not painted red ca_bloat).
    const counterBuiltIn = BUILT_IN_WEIGHT_PROFILES.find(
      (p) => p.id === "builtin_counter_attack"
    )!;
    const counterClone: CustomWeightProfile = {
      ...counterBuiltIn,
      id: "role_weight_clone_counter",
      name: `${counterBuiltIn.name} (Bản sao)`,
    };
    const strikerSample = {
      ca: 185,
      position: "ST (C)",
      attrs: {
        pace: 18,
        acceleration: 18,
        jumpingReach: 17,
        stamina: 16,
        anticipation: 17,
        concentration: 16,
        offTheBall: 18,
        finishing: 18,
        composure: 17,
        tackling: 4,
        marking: 3,
        positioning: 5,
      },
    };
    expect(computePlayerMetaScore(strikerSample, counterClone).customScore).toBe(
      computePlayerMetaScore(strikerSample, counterBuiltIn).customScore
    );

    const tikiBuiltIn = BUILT_IN_WEIGHT_PROFILES.find(
      (p) => p.id === "builtin_tiki_taka"
    )!;
    const slowMaestroRes = computePlayerMetaScore(
      {
        ca: 160,
        position: "M (C)",
        attrs: {
          pace: 10,
          acceleration: 10,
          stamina: 12,
          agility: 14,
          balance: 14,
          anticipation: 17,
          concentration: 15,
          workRate: 13,
          decisions: 18,
          composure: 18,
          offTheBall: 16,
          positioning: 14,
          vision: 19,
          teamwork: 17,
          passing: 19,
          firstTouch: 19,
          technique: 19,
          dribbling: 16,
        },
      },
      tikiBuiltIn
    );
    expect(slowMaestroRes.customScore!).toBeGreaterThanOrEqual(80);
    expect(slowMaestroRes.customVerdict).not.toBe("ca_bloat");

    // 2. An explicit positionGroup="GK" custom profile MUST keep GK physical/mental choices (bravery, strength, jumpingReach)
    // while still excluding strict outfield technical keys (finishing, dribbling).
    const gkExplicitProfile: CustomWeightProfile = {
      id: "custom_gk_physical",
      name: "Sweeper Brave GK",
      positionGroup: "GK",
      weights: { bravery: 5.0, strength: 5.0, finishing: 5.0 },
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const gkExplicitRes = computePlayerMetaScore(
      { ca: 175, position: "GK", isGoalkeeper: true, attrs: eliteGkAttrs },
      gkExplicitProfile
    );
    // Weighted avg of bravery(18)*5 + strength(16)*5 = 17 => 85.0 (finishing=1 stripped)
    expect(gkExplicitRes.customScore).toBe(85);

    // 3. Multi-slash fullbacks ("D/WB/M/AM (L)" and Vietnamese "HV/HVC/TV/TVTC (T)") match DEF, not ATT,
    // and versatile midfielders ("M (RC)", "M (RLC)", "TV (TG)") + "AM (C)" / "TVTC (G)" match MID.
    const defProfile: CustomWeightProfile = {
      id: "custom_def_check",
      name: "DEF Only",
      positionGroup: "DEF",
      weights: { pace: 5.0, tackling: 5.0 },
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const midProfile: CustomWeightProfile = {
      id: "custom_mid_check",
      name: "MID Only",
      positionGroup: "MID",
      weights: { passing: 5.0, vision: 5.0 },
      updatedAt: "2026-01-01T00:00:00.000Z",
    };
    const genericAttrs = {
      pace: 16,
      acceleration: 16,
      stamina: 16,
      tackling: 16,
      passing: 16,
      vision: 16,
      anticipation: 15,
      concentration: 15,
      workRate: 15,
    };

    expect(
      computePlayerMetaScore({ ca: 160, position: "D/WB/M/AM (L)", attrs: genericAttrs }, defProfile).customScore
    ).toBe(80);
    expect(
      computePlayerMetaScore({ ca: 160, position: "HV/HVC/TV/TVTC (T)", attrs: genericAttrs }, defProfile).customScore
    ).toBe(80);
    expect(
      computePlayerMetaScore({ ca: 160, position: "M (RC)", attrs: genericAttrs }, midProfile).customScore
    ).toBe(80);
    expect(
      computePlayerMetaScore({ ca: 160, position: "M (RLC)", attrs: genericAttrs }, midProfile).customScore
    ).toBe(80);
    expect(
      computePlayerMetaScore({ ca: 160, position: "TV (TG)", attrs: genericAttrs }, midProfile).customScore
    ).toBe(80);
    expect(
      computePlayerMetaScore({ ca: 160, position: "AM (C)", attrs: genericAttrs }, midProfile).customScore
    ).toBe(80);
    expect(
      computePlayerMetaScore({ ca: 160, position: "TVTC (G)", attrs: genericAttrs }, midProfile).customScore
    ).toBe(80);
  });
});
