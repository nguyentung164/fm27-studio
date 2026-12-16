import { describe, it, expect } from "vitest";
import {
  buildFallbackDynamicsFromSquad,
  classifyMentoringUnit,
  classifyPersonality,
  computeMentorScore,
  computeOptimalMentoringGroups,
  detectToxicInfluences,
  formatJobSecurityStatus,
  getHierarchyWeight,
  normalizeMoralePct,
  type DynamicsPlayer,
} from "../dynamicsOptimizer";
import type { ClubAuditPlayer, SquadPlayer } from "../../types";

function makeDynamicsPlayer(
  overrides: Partial<DynamicsPlayer> &
    Pick<DynamicsPlayer, "refKey" | "uid" | "name" | "age" | "position">
): DynamicsPlayer {
  return {
    ca: 145,
    pa: 160,
    morale: 80,
    isUnhappy: false,
    happiness: "Ổn định",
    personality: "Balanced",
    socialGroup: "Nhóm Trụ cột (Core)",
    hierarchyTier: "Influential Player",
    trainingRating: 7.4,
    leadership: 12,
    determination: 14,
    professionalism: 14,
    ambition: 14,
    loyalty: 13,
    pressure: 14,
    sportsmanship: 13,
    temperament: 13,
    controversy: 6,
    ...overrides,
  };
}

describe("dynamicsOptimizer — personality & toxic influence detection", () => {
  it("classifies authentic FM personality archetypes from hidden attributes and text fallback", () => {
    const modelCitizen = makeDynamicsPlayer({
      refKey: "mc",
      uid: 1,
      name: "Captain Model",
      age: 30,
      position: "MC",
      professionalism: 18,
      determination: 17,
      ambition: 16,
      loyalty: 17,
      pressure: 17,
      sportsmanship: 17,
      temperament: 17,
      controversy: 3,
    });
    expect(classifyPersonality(modelCitizen).id).toBe("model_citizen");
    expect(classifyPersonality(modelCitizen).tier).toBe("elite");

    const resolute = makeDynamicsPlayer({
      refKey: "res",
      uid: 2,
      name: "Resolute CB",
      age: 29,
      position: "DC",
      professionalism: 16,
      determination: 16,
      loyalty: 11,
      sportsmanship: 10,
      temperament: 12,
    });
    expect(classifyPersonality(resolute).id).toBe("resolute");

    const lowDetTextOnly = makeDynamicsPlayer({
      refKey: "ld",
      uid: 3,
      name: "Low Det Text",
      age: 28,
      position: "ST",
      personality: "Low Determination",
      professionalism: 0,
      ambition: 0,
      loyalty: 0,
      pressure: 0,
      sportsmanship: 0,
      temperament: 0,
      controversy: 0,
      determination: 4,
    });
    expect(classifyPersonality(lowDetTextOnly).id).toBe("low_determination");
    expect(classifyPersonality(lowDetTextOnly).tier).toBe("risk");

    const casualTextOnly = makeDynamicsPlayer({
      refKey: "casual",
      uid: 4,
      name: "Casual Vet",
      age: 29,
      position: "MC",
      personality: "Casual",
      professionalism: 0,
      ambition: 0,
      loyalty: 0,
      pressure: 0,
      sportsmanship: 0,
      temperament: 0,
      controversy: 0,
    });
    expect(classifyPersonality(casualTextOnly).id).toBe("casual");
    expect(classifyPersonality(casualTextOnly).tier).toBe("risk");

    // Regression: "Unambitious" contains substring "ambitious" and must map to casual (risk), NOT ambitious (good)
    const unambitiousTextOnly = makeDynamicsPlayer({
      refKey: "unamb",
      uid: 40,
      name: "Unambitious Vet",
      age: 29,
      position: "MC",
      personality: "Unambitious",
      professionalism: 0,
      ambition: 0,
      loyalty: 0,
      pressure: 0,
      sportsmanship: 0,
      temperament: 0,
      controversy: 0,
    });
    expect(classifyPersonality(unambitiousTextOnly).id).toBe("casual");
    expect(classifyPersonality(unambitiousTextOnly).tier).toBe("risk");

    const ambitiousTextOnly = makeDynamicsPlayer({
      refKey: "amb",
      uid: 41,
      name: "Ambitious Mid",
      age: 25,
      position: "MC",
      personality: "Fairly Ambitious",
      professionalism: 0,
      ambition: 0,
      loyalty: 0,
      pressure: 0,
      sportsmanship: 0,
      temperament: 0,
      controversy: 0,
    });
    expect(classifyPersonality(ambitiousTextOnly).id).toBe("ambitious");
    expect(classifyPersonality(ambitiousTextOnly).tier).toBe("good");

    const temperamentalTextOnly = makeDynamicsPlayer({
      refKey: "temp",
      uid: 5,
      name: "Temperamental Vet",
      age: 29,
      position: "DC",
      personality: "Temperamental",
      professionalism: 0,
      ambition: 0,
      loyalty: 0,
      pressure: 0,
      sportsmanship: 0,
      temperament: 0,
      controversy: 0,
    });
    expect(classifyPersonality(temperamentalTextOnly).id).toBe("volatile");
    expect(classifyPersonality(temperamentalTextOnly).tier).toBe("risk");
  });

  it("flags toxic veterans with severity amplification for dressing room leaders", () => {
    const toxicLeader = makeDynamicsPlayer({
      refKey: "tox_1",
      uid: 10,
      name: "Toxic Captain",
      age: 31,
      position: "MC",
      hierarchyTier: "Team Leader",
      professionalism: 4,
      temperament: 4,
      controversy: 18,
      isUnhappy: true,
      happiness: "Đòi ra đi",
    });
    const cleanStar = makeDynamicsPlayer({
      refKey: "clean_1",
      uid: 11,
      name: "Clean Pro",
      age: 28,
      position: "MC",
      professionalism: 18,
      determination: 17,
      temperament: 15,
      controversy: 4,
    });
    const mildRiskYouth = makeDynamicsPlayer({
      refKey: "tox_2",
      uid: 12,
      name: "Lazy Teen",
      age: 19,
      position: "ST",
      hierarchyTier: "Other",
      professionalism: 7,
      temperament: 12,
      controversy: 7,
    });

    const warnings = detectToxicInfluences([cleanStar, mildRiskYouth, toxicLeader]);
    expect(warnings).toHaveLength(2);
    expect(warnings[0].player.refKey).toBe("tox_1");
    expect(warnings[0].severity).toBe("critical");
    expect(warnings[0].riskScore).toBeGreaterThanOrEqual(80);
    expect(warnings[1].player.refKey).toBe("tox_2");
    expect(warnings[1].severity).toBe("medium");
  });
});

describe("dynamicsOptimizer — 5-star mentoring group optimizer", () => {
  it("pairs elite veteran mentors with high-PA wonderkids by positional unit and rejects toxic mentors", () => {
    const squad: DynamicsPlayer[] = [
      // Elite ATT_MID mentor (Model Citizen, Team Leader)
      makeDynamicsPlayer({
        refKey: "mentor_att",
        uid: 1,
        name: "Bruno Model",
        age: 30,
        position: "AMC",
        ca: 172,
        pa: 175,
        socialGroup: "Core Group",
        hierarchyTier: "Team Leader",
        leadership: 18,
        professionalism: 19,
        determination: 19,
        ambition: 18,
        loyalty: 17,
        pressure: 18,
        sportsmanship: 16,
        temperament: 16,
        controversy: 3,
      }),
      // Toxic ATT_MID veterans that MUST be rejected
      makeDynamicsPlayer({
        refKey: "bad_low_det",
        uid: 2,
        name: "Low Det Veteran",
        age: 31,
        position: "ST",
        hierarchyTier: "Team Leader",
        personality: "Low Determination",
        professionalism: 15,
        determination: 4,
        ambition: 12,
        controversy: 6,
      }),
      makeDynamicsPlayer({
        refKey: "bad_unambitious",
        uid: 3,
        name: "Unambitious Veteran",
        age: 30,
        position: "MC",
        hierarchyTier: "Highly Influential",
        personality: "Unambitious",
        professionalism: 5,
        determination: 14,
        ambition: 4,
        controversy: 6,
      }),
      makeDynamicsPlayer({
        refKey: "bad_temperamental",
        uid: 4,
        name: "Temperamental Veteran",
        age: 29,
        position: "AML",
        hierarchyTier: "Highly Influential",
        personality: "Temperamental",
        professionalism: 15,
        determination: 16,
        temperament: 4,
        controversy: 17,
      }),
      // ATT_MID Wonderkids needing mentoring
      makeDynamicsPlayer({
        refKey: "wk_att_1",
        uid: 5,
        name: "Wonderkid ST",
        age: 18,
        position: "ST",
        ca: 126,
        pa: 178,
        socialGroup: "Core Group",
        hierarchyTier: "Other",
        professionalism: 10,
        determination: 11,
        pressure: 10,
        controversy: 10,
      }),
      makeDynamicsPlayer({
        refKey: "wk_att_2",
        uid: 6,
        name: "Wonderkid AMC",
        age: 19,
        position: "AMC",
        ca: 132,
        pa: 174,
        socialGroup: "Core Group",
        hierarchyTier: "Other",
        professionalism: 11,
        determination: 12,
        pressure: 11,
        controversy: 8,
      }),
      // Elite DEF mentor + 2 DEF wonderkids
      makeDynamicsPlayer({
        refKey: "mentor_def",
        uid: 7,
        name: "Virgil Mentor",
        age: 31,
        position: "DC",
        ca: 174,
        pa: 176,
        socialGroup: "Core Group",
        hierarchyTier: "Team Leader",
        leadership: 19,
        professionalism: 18,
        determination: 18,
        ambition: 16,
        loyalty: 16,
        pressure: 18,
        sportsmanship: 16,
        temperament: 16,
        controversy: 4,
      }),
      makeDynamicsPlayer({
        refKey: "wk_def_1",
        uid: 8,
        name: "Wonderkid CB",
        age: 18,
        position: "DC",
        ca: 122,
        pa: 172,
        socialGroup: "Core Group",
        hierarchyTier: "Other",
        professionalism: 10,
        determination: 11,
        pressure: 10,
        controversy: 7,
      }),
      makeDynamicsPlayer({
        refKey: "wk_def_2",
        uid: 9,
        name: "Wonderkid LB",
        age: 19,
        position: "DL",
        ca: 128,
        pa: 168,
        socialGroup: "Core Group",
        hierarchyTier: "Other",
        professionalism: 11,
        determination: 12,
        pressure: 11,
        controversy: 6,
      }),
      // GK mentor + 1 GK wonderkid (GK groups allow size 2)
      makeDynamicsPlayer({
        refKey: "mentor_gk",
        uid: 10,
        name: "Veteran GK",
        age: 32,
        position: "GK",
        ca: 165,
        pa: 165,
        socialGroup: "Core Group",
        hierarchyTier: "Highly Influential",
        professionalism: 18,
        determination: 17,
        pressure: 17,
        controversy: 4,
      }),
      makeDynamicsPlayer({
        refKey: "wk_gk_1",
        uid: 11,
        name: "Wonderkid GK",
        age: 18,
        position: "GK",
        ca: 118,
        pa: 166,
        socialGroup: "Core Group",
        hierarchyTier: "Other",
        professionalism: 10,
        determination: 11,
        pressure: 10,
        controversy: 5,
      }),
    ];

    const groups = computeOptimalMentoringGroups(squad);
    expect(groups.length).toBe(3);

    const allMentorKeys = groups.flatMap((g) => g.mentors.map((m) => m.player.refKey));
    expect(allMentorKeys).toContain("mentor_att");
    expect(allMentorKeys).toContain("mentor_def");
    expect(allMentorKeys).toContain("mentor_gk");
    expect(allMentorKeys).not.toContain("bad_low_det");
    expect(allMentorKeys).not.toContain("bad_unambitious");
    expect(allMentorKeys).not.toContain("bad_temperamental");

    const attGroup = groups.find((g) => g.unit === "ATT_MID");
    expect(attGroup).toBeDefined();
    expect(attGroup!.stars).toBeGreaterThanOrEqual(4.5);
    expect(attGroup!.sharedSocialGroup).toBe("Core Group");
    expect(attGroup!.mentees.map((m) => m.player.refKey).sort()).toEqual([
      "wk_att_1",
      "wk_att_2",
    ]);
    expect(attGroup!.summaryGains.professionalism).toBeGreaterThan(0);
    expect(attGroup!.summaryGains.determination).toBeGreaterThan(0);

    const defGroup = groups.find((g) => g.unit === "DEF");
    expect(defGroup).toBeDefined();
    expect(defGroup!.mentors[0].player.refKey).toBe("mentor_def");
    expect(defGroup!.mentees.map((m) => m.player.refKey).sort()).toEqual([
      "wk_def_1",
      "wk_def_2",
    ]);

    const gkGroup = groups.find((g) => g.unit === "GK");
    expect(gkGroup).toBeDefined();
    expect(gkGroup!.mentors[0].player.refKey).toBe("mentor_gk");
    expect(gkGroup!.mentees.map((m) => m.player.refKey)).toEqual(["wk_gk_1"]);
  });

  it("scores happy elite mentors higher than unhappy or fallback mentors", () => {
    const happyElite = makeDynamicsPlayer({
      refKey: "m1",
      uid: 1,
      name: "Happy Pro",
      age: 30,
      position: "MC",
      hierarchyTier: "Team Leader",
      professionalism: 19,
      determination: 18,
      pressure: 18,
      controversy: 3,
      isUnhappy: false,
    });
    const unhappySame = { ...happyElite, refKey: "m2", isUnhappy: true };

    expect(computeMentorScore(happyElite)).toBeGreaterThan(85);
    expect(computeMentorScore(happyElite)).toBeGreaterThan(
      computeMentorScore(unhappySame)
    );
  });
});

describe("dynamicsOptimizer — dressing room health, morale & promise risk", () => {
  it("normalizes morale across 0..20, 0..100, and 0..10000 scales and classifies units/hierarchy", () => {
    expect(normalizeMoralePct(0)).toBe(0);
    expect(normalizeMoralePct(-5)).toBe(0);
    expect(normalizeMoralePct(18)).toBe(90);
    expect(normalizeMoralePct(74)).toBe(74);
    expect(normalizeMoralePct(8600)).toBe(86);

    expect(classifyMentoringUnit("GK")).toBe("GK");
    expect(classifyMentoringUnit("D (RLC)")).toBe("DEF");
    expect(classifyMentoringUnit("WBR")).toBe("DEF");
    expect(classifyMentoringUnit("DM, MC")).toBe("ATT_MID");
    expect(classifyMentoringUnit("ST")).toBe("ATT_MID");

    expect(getHierarchyWeight("Team Leader", 29, 17)).toBe(1.0);
    expect(getHierarchyWeight("Highly Influential", 27, 14)).toBe(0.85);
    expect(getHierarchyWeight("", 29, 16)).toBeGreaterThanOrEqual(0.9);
  });

  it("computes dressing room metrics, social groups, and promise urgency risks cleanly", () => {
    const squad: SquadPlayer[] = [
      {
        refKey: "p1",
        uid: 1,
        name: "Core Captain",
        sortName: "Captain",
        ca: 165,
        pa: 170,
        height: 185,
        squadNumber: 4,
        position: "DC",
        age: 29,
        morale: 88,
      },
      {
        refKey: "p2",
        uid: 2,
        name: "Expiring Star",
        sortName: "Star",
        ca: 160,
        pa: 165,
        height: 180,
        squadNumber: 10,
        position: "AMC",
        age: 27,
        morale: 75,
      },
      {
        refKey: "p3",
        uid: 3,
        name: "Mid Term Contract",
        sortName: "Mid",
        ca: 148,
        pa: 155,
        height: 178,
        squadNumber: 8,
        position: "MC",
        age: 24,
        morale: 80,
      },
      {
        refKey: "p4",
        uid: 4,
        name: "Unhappy Wonderkid",
        sortName: "Kid",
        ca: 130,
        pa: 175,
        height: 176,
        squadNumber: 21,
        position: "ST",
        age: 19,
        morale: 20,
      },
    ];

    const audit: ClubAuditPlayer[] = [
      {
        refKey: "p2",
        uid: 2,
        name: "Expiring Star",
        age: 27,
        position: "AMC",
        ca: 160,
        pa: 165,
        condition: 90,
        sharpness: 90,
        fatigue: 10,
        morale: 75,
        moraleText: "Ổn định",
        isInjured: false,
        injuryText: "",
        suspensions: 0,
        injuryProneness: 8,
        wage: 120000,
        marketValue: 40000000,
        valueText: "£40M",
        releaseClause: 0,
        contractExpiry: "2027-06-30",
        contractMonthsLeft: 2,
        willLeave: true,
        unhappy: false,
      },
      {
        refKey: "p3",
        uid: 3,
        name: "Mid Term Contract",
        age: 24,
        position: "MC",
        ca: 148,
        pa: 155,
        condition: 90,
        sharpness: 90,
        fatigue: 10,
        morale: 80,
        moraleText: "Ổn định",
        isInjured: false,
        injuryText: "",
        suspensions: 0,
        injuryProneness: 8,
        wage: 70000,
        marketValue: 25000000,
        valueText: "£25M",
        releaseClause: 0,
        contractExpiry: "2027-10-30",
        contractMonthsLeft: 5,
        willLeave: false,
        unhappy: false,
      },
      {
        refKey: "p4",
        uid: 4,
        name: "Unhappy Wonderkid",
        age: 19,
        position: "ST",
        ca: 130,
        pa: 175,
        condition: 92,
        sharpness: 85,
        fatigue: 10,
        morale: 20,
        moraleText: "Muốn đá chính nhiều hơn",
        isInjured: false,
        injuryText: "",
        suspensions: 0,
        injuryProneness: 7,
        wage: 15000,
        marketValue: 20000000,
        valueText: "£20M",
        releaseClause: 0,
        contractExpiry: "2030-06-30",
        contractMonthsLeft: 36,
        willLeave: false,
        unhappy: true,
      },
    ];

    const res = buildFallbackDynamicsFromSquad(squad, audit, "Arsenal", "2027-04-30");
    expect(res.ok).toBe(true);
    expect(res.socialGroups.map((g) => g.type)).toEqual(["core", "secondary", "other"]);

    // Promises risk classification
    const p2Promise = res.promises.find((p) => p.playerRefKey === "p2");
    const p3Promise = res.promises.find((p) => p.playerRefKey === "p3");
    const p4Promise = res.promises.find((p) => p.playerRefKey === "p4");
    const p1Promise = res.promises.find((p) => p.playerRefKey === "p1");

    expect(p2Promise?.risk).toBe("critical");
    expect(p2Promise?.daysLeft).toBe(60);
    expect(p3Promise?.risk).toBe("warning");
    expect(p3Promise?.daysLeft).toBe(150);
    expect(p4Promise?.risk).toBe("critical");
    expect(p1Promise).toBeUndefined();
  });

  it("handles missing/0% morale and empty squads without NaN in cohesion or managerSupport", () => {
    const zeroMoraleSquad: SquadPlayer[] = [
      {
        refKey: "z1",
        uid: 100,
        name: "Zero Morale A",
        sortName: "A",
        ca: 140,
        pa: 150,
        height: 180,
        squadNumber: 1,
        position: "MC",
        age: 26,
        morale: 0,
      },
      {
        refKey: "z2",
        uid: 101,
        name: "Zero Morale B",
        sortName: "B",
        ca: 135,
        pa: 145,
        height: 181,
        squadNumber: 2,
        position: "DC",
        age: 22,
        morale: 0,
      },
    ];

    const resZero = buildFallbackDynamicsFromSquad(zeroMoraleSquad, [], "Test FC", "2026-08-01");
    expect(Number.isFinite(resZero.metrics.atmosphere)).toBe(true);
    expect(Number.isFinite(resZero.metrics.cohesion)).toBe(true);
    expect(Number.isFinite(resZero.metrics.managerSupport)).toBe(true);
    expect(resZero.metrics.cohesion).toBeGreaterThanOrEqual(25);
    expect(resZero.metrics.managerSupport).toBeGreaterThanOrEqual(20);

    const resEmpty = buildFallbackDynamicsFromSquad([], [], "Empty FC", "2026-08-01");
    expect(resEmpty.players).toEqual([]);
    expect(resEmpty.promises).toEqual([]);
    expect(resEmpty.metrics.cohesion).toBeGreaterThan(0);
    expect(resEmpty.metrics.managerSupport).toBeGreaterThan(0);
    expect(computeOptimalMentoringGroups([])).toEqual([]);
  });

  it("maps FM27 jobSecurityStatus codes (0..6) to localized Vietnamese labels & tones and rejects invalid codes", () => {
    expect(formatJobSecurityStatus(0)).toEqual({ label: "Rất nguy hiểm", tone: "rose" });
    expect(formatJobSecurityStatus(1)).toEqual({ label: "Bất ổn", tone: "rose" });
    expect(formatJobSecurityStatus(2)).toEqual({ label: "Áp lực", tone: "amber" });
    expect(formatJobSecurityStatus(3)).toEqual({ label: "Ổn định", tone: "sky" });
    expect(formatJobSecurityStatus(4)).toEqual({ label: "An toàn", tone: "emerald" });
    expect(formatJobSecurityStatus(5)).toEqual({ label: "Rất an toàn", tone: "emerald" });
    expect(formatJobSecurityStatus(6)).toEqual({ label: "Bất khả xâm phạm", tone: "emerald" });

    expect(formatJobSecurityStatus(undefined)).toBeNull();
    expect(formatJobSecurityStatus(-1)).toBeNull();
    expect(formatJobSecurityStatus(7)).toBeNull();
    expect(formatJobSecurityStatus(Number.NaN)).toBeNull();
  });
});
