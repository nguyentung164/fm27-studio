import { describe, expect, it } from "vitest";
import {
  analyzeMentoringGroupHealth,
  classifyTrainingRating,
  computeMentorQualityScore,
  filterAndSortTrainingPlayers,
  getPersonalityArchetypeLabel,
  getWeakFootInsight,
  normalizeConditionPct,
  partitionPraiseWarnCandidates,
  type MentoringGroupItem,
  type MentoringMemberItem,
  type TrainingProPlayer,
} from "../trainingPro";

function makePlayer(overrides: Partial<TrainingProPlayer> = {}): TrainingProPlayer {
  return {
    refKey: "p_1001",
    uid: 1001,
    name: "Nguyen Van A",
    age: 24,
    position: "MC",
    isGoalkeeper: false,
    trainingRating: 7.5,
    performanceTier: "good",
    happinessTraining: "Hài lòng",
    matchLoad: "Bình thường",
    mentoringEffect: "",
    injuryPreventingTraining: false,
    personality: "Professional",
    socialGroup: "Core",
    hierarchyTier: "Team Leader",
    ca: 145,
    pa: 160,
    morale: 16,
    condition: 94,
    sharpness: 90,
    fatigue: 120,
    leftFoot: 11,
    rightFoot: 20,
    determination: 15,
    leadership: 14,
    professionalism: 16,
    ambition: 14,
    loyalty: 13,
    pressure: 14,
    sportsmanship: 13,
    temperament: 14,
    adaptability: 12,
    controversy: 5,
    consistency: 14,
    importantMatches: 13,
    mentoringScore: 78,
    mentoringFlag: "model_mentor",
    ramEnriched: true,
    ...overrides,
  };
}

function makeMember(overrides: Partial<MentoringMemberItem> = {}): MentoringMemberItem {
  return {
    refKey: "p_2001",
    uid: 2001,
    name: "Mentor Senior",
    age: 29,
    position: "MC",
    ca: 155,
    pa: 158,
    determination: 16,
    leadership: 16,
    professionalism: 18,
    ambition: 15,
    loyalty: 14,
    pressure: 15,
    sportsmanship: 14,
    temperament: 15,
    adaptability: 13,
    controversy: 4,
    personality: "Model Professional",
    hierarchyTier: "Team Leader",
    mentoringEffect: "Significant",
    mentoringScore: 86,
    mentoringFlag: "model_mentor",
    ...overrides,
  };
}

describe("trainingPro — Rating classification & Bulk Praise/Warn partition", () => {
  it("classifies ratings accurately across boundaries", () => {
    expect(classifyTrainingRating(9.15)).toBe("praise");
    expect(classifyTrainingRating(8.0)).toBe("praise");
    expect(classifyTrainingRating(7.99)).toBe("good");
    expect(classifyTrainingRating(7.25)).toBe("good");
    expect(classifyTrainingRating(7.24)).toBe("normal");
    expect(classifyTrainingRating(6.51)).toBe("normal");
    expect(classifyTrainingRating(6.5)).toBe("warn");
    expect(classifyTrainingRating(5.4)).toBe("warn");
    expect(classifyTrainingRating(Number.NaN)).toBe("normal");
  });

  it("partitions praise (>= 8.0) and warn (<= 6.5) with default thresholds and excludes unrated", () => {
    const squad = [
      makePlayer({ refKey: "p_1", uid: 1, name: "Star A", trainingRating: 8.85 }),
      makePlayer({ refKey: "p_2", uid: 2, name: "Star B", trainingRating: 8.0 }),
      makePlayer({ refKey: "p_3", uid: 3, name: "Solid C", trainingRating: 7.45 }),
      makePlayer({ refKey: "p_4", uid: 4, name: "Avg D", trainingRating: 6.9 }),
      makePlayer({ refKey: "p_5", uid: 5, name: "Lazy E", trainingRating: 6.5 }),
      makePlayer({ refKey: "p_6", uid: 6, name: "Slump F", trainingRating: 5.8 }),
      makePlayer({ refKey: "p_7", uid: 7, name: "Unrated G", trainingRating: 0 }),
    ];

    const part = partitionPraiseWarnCandidates(squad);
    expect(part.praise.map((p) => p.refKey)).toEqual(["p_1", "p_2"]);
    expect(part.praiseRefKeys).toEqual(["p_1", "p_2"]);
    expect(part.good.map((p) => p.refKey)).toEqual(["p_3"]);
    expect(part.normal.map((p) => p.refKey)).toEqual(["p_4"]);
    expect(part.warn.map((p) => p.refKey)).toEqual(["p_6", "p_5"]); // ascending worst first
    expect(part.warnRefKeys).toEqual(["p_6", "p_5"]);
    expect(part.unrated.map((p) => p.refKey)).toEqual(["p_7"]);
    expect(part.avgRating).toBeCloseTo(7.25, 2);
  });

  it("supports custom praise/warn thresholds and optional injured exclusion", () => {
    const squad = [
      makePlayer({ refKey: "p_1", name: "High", trainingRating: 8.4 }),
      makePlayer({ refKey: "p_2", name: "Border", trainingRating: 8.1 }),
      makePlayer({ refKey: "p_3", name: "Low", trainingRating: 6.7 }),
      makePlayer({ refKey: "p_4", name: "Injured Low", trainingRating: 5.5, injuryPreventingTraining: true }),
    ];

    const custom = partitionPraiseWarnCandidates(squad, {
      praiseThreshold: 8.25,
      warnThreshold: 6.75,
      excludeInjured: true,
    });
    expect(custom.praiseRefKeys).toEqual(["p_1"]);
    expect(custom.warnRefKeys).toEqual(["p_3"]);
    expect(custom.unrated.map((p) => p.refKey)).toEqual(["p_4"]);
  });
});

describe("trainingPro — Personality archetypes & Mentor quality scoring", () => {
  it("labels elite and toxic personalities in Vietnamese", () => {
    const modelPro = getPersonalityArchetypeLabel({
      professionalism: 19,
      ambition: 15,
      determination: 16,
      pressure: 15,
      sportsmanship: 12,
      temperament: 13,
    });
    expect(modelPro.label).toBe("Hình mẫu chuyên nghiệp");
    expect(modelPro.tone).toBe("elite");

    const modelCitizen = getPersonalityArchetypeLabel({
      professionalism: 19,
      ambition: 16,
      determination: 17,
      pressure: 16,
      sportsmanship: 16,
      temperament: 16,
    });
    expect(modelCitizen.label).toBe("Công dân mẫu mực");
    expect(modelCitizen.tone).toBe("elite");

    const toxic = getPersonalityArchetypeLabel({
      professionalism: 6,
      ambition: 14,
      determination: 15,
      pressure: 12,
      sportsmanship: 11,
      temperament: 12,
    });
    expect(toxic.label).toBe("Cảnh báo tính cách");
    expect(toxic.tone).toBe("toxic");
  });

  it("scores model mentors high and flags toxic veterans regardless of age", () => {
    const model = computeMentorQualityScore({
      age: 29,
      determination: 17,
      professionalism: 18,
      ambition: 15,
      pressure: 15,
      sportsmanship: 14,
      temperament: 15,
    });
    expect(model.flag).toBe("model_mentor");
    expect(model.isToxic).toBe(false);
    expect(model.score).toBeGreaterThanOrEqual(80);

    const lowPro = computeMentorQualityScore({
      age: 30,
      determination: 16,
      professionalism: 7,
      ambition: 14,
      pressure: 12,
      sportsmanship: 12,
      temperament: 12,
    });
    expect(lowPro.flag).toBe("toxic_warning");
    expect(lowPro.isToxic).toBe(true);

    const lowAmb = computeMentorQualityScore({
      age: 27,
      determination: 14,
      professionalism: 13,
      ambition: 6,
      pressure: 12,
      sportsmanship: 12,
      temperament: 12,
    });
    expect(lowAmb.flag).toBe("toxic_warning");

    const lowTem = computeMentorQualityScore({
      age: 26,
      determination: 14,
      professionalism: 13,
      ambition: 12,
      pressure: 12,
      sportsmanship: 12,
      temperament: 6,
    });
    expect(lowTem.flag).toBe("toxic_warning");
  });
});

describe("trainingPro — Mentoring group health & optimal pairing recommendations", () => {
  it("flags toxic mentor clash in active group as danger", () => {
    const toxicGroup: MentoringGroupItem = {
      refKey: "mg_1",
      uid: 1,
      name: "Nhóm Tiền đạo",
      isValid: true,
      count: 3,
      maxCount: 6,
      canAutoSelect: true,
      members: [
        makeMember({
          refKey: "p_tox",
          uid: 301,
          name: "Bad Veteran",
          age: 28,
          professionalism: 6,
          ambition: 6,
          temperament: 5,
          determination: 11,
        }),
        makeMember({
          refKey: "p_kid1",
          uid: 302,
          name: "Wonderkid One",
          age: 18,
          professionalism: 13,
          determination: 15,
        }),
        makeMember({
          refKey: "p_kid2",
          uid: 303,
          name: "Wonderkid Two",
          age: 19,
          professionalism: 12,
          determination: 14,
        }),
      ],
      suggestedPlayers: [],
    };

    const report = analyzeMentoringGroupHealth([toxicGroup], []);
    expect(report.dangerCount).toBe(1);
    expect(report.toxicAlertsInGroups).toHaveLength(1);
    expect(report.toxicAlertsInGroups[0].name).toBe("Bad Veteran");
    expect(report.groups[0].status).toBe("danger");
    expect(report.groups[0].avgProfessionalism).toBeCloseTo(10.3, 1);
    expect(report.groups[0].determinationDrags.length).toBeGreaterThanOrEqual(1);
  });

  it("marks healthy model-mentor group optimal and detects determination drag warnings", () => {
    const cleanGroup: MentoringGroupItem = {
      refKey: "mg_ok",
      uid: 10,
      name: "Nhóm Trung tuyến",
      isValid: true,
      count: 3,
      maxCount: 6,
      canAutoSelect: true,
      members: [
        makeMember({ uid: 401, name: "Captain Pro", age: 30, professionalism: 19, determination: 17 }),
        makeMember({ uid: 402, name: "Youth A", age: 18, professionalism: 12, determination: 13 }),
        makeMember({ uid: 403, name: "Youth B", age: 19, professionalism: 13, determination: 14 }),
      ],
      suggestedPlayers: [],
    };

    const dragGroup: MentoringGroupItem = {
      refKey: "mg_drag",
      uid: 11,
      name: "Nhóm Hậu vệ",
      isValid: true,
      count: 3,
      maxCount: 6,
      canAutoSelect: true,
      members: [
        makeMember({ uid: 411, name: "Calm Mentor", age: 29, professionalism: 15, determination: 10 }),
        makeMember({ uid: 412, name: "Fierce Kid", age: 18, professionalism: 12, determination: 17 }),
        makeMember({ uid: 413, name: "Quiet Kid", age: 19, professionalism: 12, determination: 12 }),
      ],
      suggestedPlayers: [],
    };

    const report = analyzeMentoringGroupHealth([cleanGroup, dragGroup], []);
    expect(report.optimalCount).toBe(1);
    expect(report.warningCount).toBe(1);
    expect(report.groups[0].status).toBe("optimal");
    expect(report.groups[1].status).toBe("warning");
    expect(report.groups[1].determinationDrags).toHaveLength(1);
    expect(report.groups[1].determinationDrags[0].gap).toBe(7);
  });

  it("recommends ideal Mentor + Wonderkid pairings from unassigned squad, separating GK and excluding toxic veterans", () => {
    const assignedGroup: MentoringGroupItem = {
      refKey: "mg_1",
      uid: 1,
      name: "Nhóm Đã Ghép",
      isValid: true,
      count: 3,
      maxCount: 6,
      canAutoSelect: false,
      members: [
        makeMember({ refKey: "p_busy_m", uid: 501, name: "Busy Mentor", age: 29 }),
        makeMember({ refKey: "p_busy_k1", uid: 502, name: "Busy Kid 1", age: 18 }),
        makeMember({ refKey: "p_busy_k2", uid: 503, name: "Busy Kid 2", age: 19 }),
      ],
      suggestedPlayers: [],
    };

    const squad: TrainingProPlayer[] = [
      // Already assigned -> must not appear in recommendations
      makePlayer({ refKey: "p_busy_m", uid: 501, name: "Busy Mentor", age: 29, position: "MC", professionalism: 19 }),
      makePlayer({ refKey: "p_busy_k1", uid: 502, name: "Busy Kid 1", age: 18, position: "MC", ca: 115, pa: 175 }),
      makePlayer({ refKey: "p_busy_k2", uid: 503, name: "Busy Kid 2", age: 19, position: "MC", ca: 118, pa: 170 }),

      // Toxic unassigned veteran -> must NEVER be recommended as mentor, MUST appear in toxicSquadVeterans
      makePlayer({
        refKey: "p_toxic_vet",
        uid: 601,
        name: "Toxic Striker",
        age: 28,
        position: "ST",
        professionalism: 5,
        ambition: 15,
        temperament: 6,
        determination: 15,
      }),

      // Ideal unassigned ATT mentor + 2 ATT wonderkids
      makePlayer({
        refKey: "p_good_st",
        uid: 602,
        name: "Model Striker",
        age: 30,
        position: "ST",
        professionalism: 18,
        determination: 17,
        ambition: 15,
        pressure: 15,
        temperament: 15,
        sportsmanship: 14,
        socialGroup: "Core",
      }),
      makePlayer({
        refKey: "p_wk_st1",
        uid: 603,
        name: "Wonderkid ST 1",
        age: 18,
        position: "ST",
        ca: 115,
        pa: 182,
        professionalism: 11,
        determination: 12,
        socialGroup: "Core",
      }),
      makePlayer({
        refKey: "p_wk_st2",
        uid: 604,
        name: "Wonderkid AMR",
        age: 19,
        position: "AMR",
        ca: 120,
        pa: 176,
        professionalism: 12,
        determination: 13,
      }),

      // Ideal unassigned GK mentor + GK wonderkid (must stay in GK unit)
      makePlayer({
        refKey: "p_gk_vet",
        uid: 701,
        name: "Veteran GK",
        age: 32,
        position: "GK",
        isGoalkeeper: true,
        professionalism: 17,
        determination: 16,
        pressure: 16,
        temperament: 15,
      }),
      makePlayer({
        refKey: "p_gk_kid",
        uid: 702,
        name: "Youth GK",
        age: 18,
        position: "GK",
        isGoalkeeper: true,
        ca: 105,
        pa: 165,
        professionalism: 11,
        determination: 12,
      }),
    ];

    const report = analyzeMentoringGroupHealth([assignedGroup], squad);

    expect(report.unassignedCount).toBe(6);
    expect(report.toxicSquadVeterans.map((v) => v.name)).toEqual(["Toxic Striker"]);

    const attRec = report.recommendations.find((r) => r.unit === "ATT");
    expect(attRec).toBeDefined();
    expect(attRec!.mentors.map((m) => m.name)).toEqual(["Model Striker"]);
    expect(attRec!.mentees.map((m) => m.name)).toContain("Wonderkid ST 1");
    expect(attRec!.mentees.map((m) => m.name)).toContain("Wonderkid AMR");
    expect(attRec!.expectedProGain).toBeGreaterThan(0);

    const gkRec = report.recommendations.find((r) => r.unit === "GK");
    expect(gkRec).toBeDefined();
    expect(gkRec!.mentors.map((m) => m.name)).toEqual(["Veteran GK"]);
    expect(gkRec!.mentees.map((m) => m.name)).toEqual(["Youth GK"]);

    // Verify no assigned or toxic players leaked into any recommendation
    const allRecNames = report.recommendations.flatMap((r) => [...r.mentors, ...r.mentees].map((p) => p.name));
    expect(allRecNames).not.toContain("Busy Mentor");
    expect(allRecNames).not.toContain("Toxic Striker");
  });
});

describe("trainingPro — Weak foot insight, Condition normalization & Filtering", () => {
  it("normalizes both 0-100 and 0-10000 condition scales safely", () => {
    expect(normalizeConditionPct(9450)).toBe(95);
    expect(normalizeConditionPct(88)).toBe(88);
    expect(normalizeConditionPct(12000)).toBe(100);
    expect(normalizeConditionPct(-5)).toBe(0);
    expect(normalizeConditionPct(undefined)).toBe(0);
  });

  it("identifies weak-foot training candidates accurately", () => {
    const weakLeft = getWeakFootInsight(7, 20);
    expect(weakLeft.weakFoot).toBe("left");
    expect(weakLeft.shouldTrain).toBe(true);
    expect(weakLeft.label).toContain("Chân trái yếu");

    const strongBoth = getWeakFootInsight(16, 19);
    expect(strongBoth.weakFoot).toBe("both_strong");
    expect(strongBoth.shouldTrain).toBe(false);
  });

  it("filters by query, tier, weak foot and sorts deterministically", () => {
    const squad = [
      makePlayer({ refKey: "a", name: "Lamine Yamal", position: "AMR", trainingRating: 8.7, leftFoot: 20, rightFoot: 8, ca: 162, pa: 192 }),
      makePlayer({ refKey: "b", name: "Pedri", position: "MC", trainingRating: 7.8, leftFoot: 15, rightFoot: 19, ca: 170, pa: 185 }),
      makePlayer({ refKey: "c", name: "Ferran", position: "ST", trainingRating: 6.2, leftFoot: 9, rightFoot: 18, ca: 148, pa: 155 }),
    ];

    const praiseOnly = filterAndSortTrainingPlayers(squad, {
      query: "",
      tier: "praise",
      sortBy: "rating_desc",
    });
    expect(praiseOnly.map((p) => p.refKey)).toEqual(["a"]);

    const weakFootSortedByHeadroom = filterAndSortTrainingPlayers(squad, {
      query: "",
      tier: "all",
      weakFootOnly: true,
      sortBy: "headroom_desc",
    });
    expect(weakFootSortedByHeadroom.map((p) => p.refKey)).toEqual(["a", "c"]);

    const searchByPos = filterAndSortTrainingPlayers(squad, {
      query: "pedri",
      tier: "all",
      sortBy: "ca_desc",
    });
    expect(searchByPos.map((p) => p.refKey)).toEqual(["b"]);
  });

  it("supports bidirectional column sorting across all sort keys", () => {
    const squad = [
      makePlayer({
        refKey: "a",
        name: "Alpha",
        age: 19,
        trainingRating: 8.6,
        ca: 150,
        pa: 185,
        professionalism: 17,
        determination: 14,
        condition: 78,
      }),
      makePlayer({
        refKey: "b",
        name: "Bravo",
        age: 28,
        trainingRating: 7.4,
        ca: 168,
        pa: 170,
        professionalism: 12,
        determination: 18,
        condition: 96,
      }),
      makePlayer({
        refKey: "c",
        name: "Charlie",
        age: 23,
        trainingRating: 6.3,
        ca: 138,
        pa: 155,
        professionalism: 19,
        determination: 11,
        condition: 88,
      }),
    ];

    const by = (sortBy: Parameters<typeof filterAndSortTrainingPlayers>[1]["sortBy"]) =>
      filterAndSortTrainingPlayers(squad, { query: "", tier: "all", sortBy }).map((p) => p.refKey);

    expect(by("rating_desc")).toEqual(["a", "b", "c"]);
    expect(by("rating_asc")).toEqual(["c", "b", "a"]);

    expect(by("ca_desc")).toEqual(["b", "a", "c"]);
    expect(by("ca_asc")).toEqual(["c", "a", "b"]);

    expect(by("headroom_desc")).toEqual(["a", "c", "b"]);
    expect(by("headroom_asc")).toEqual(["b", "c", "a"]);

    expect(by("pro_desc")).toEqual(["c", "a", "b"]);
    expect(by("pro_asc")).toEqual(["b", "a", "c"]);

    expect(by("det_desc")).toEqual(["b", "a", "c"]);
    expect(by("det_asc")).toEqual(["c", "a", "b"]);

    expect(by("condition_asc")).toEqual(["a", "c", "b"]);
    expect(by("condition_desc")).toEqual(["b", "c", "a"]);

    expect(by("age_asc")).toEqual(["a", "c", "b"]);
    expect(by("age_desc")).toEqual(["b", "c", "a"]);

    expect(by("name_asc")).toEqual(["a", "b", "c"]);
    expect(by("name_desc")).toEqual(["c", "b", "a"]);
  });
});
