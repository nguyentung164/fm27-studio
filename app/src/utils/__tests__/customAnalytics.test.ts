import { describe, expect, it } from "vitest";
import {
  buildCustomScatterPoints,
  classifyPercentileTier,
  computePercentileRank,
  computePlayerPercentileProfile,
  formatScatterMetricValue,
  getScatterMetricDef,
  parseWageNumeric,
  SCATTER_METRICS,
  SCATTER_PRESETS,
  type PercentilePlayerInput,
} from "../customAnalytics";

describe("customAnalytics — SCATTER_METRICS & derived p90 extraction", () => {
  it("exposes at least 14 scatter metrics including all required derived p90 metrics", () => {
    const ids = new Set(SCATTER_METRICS.map((m) => m.id));
    expect(SCATTER_METRICS.length).toBeGreaterThanOrEqual(14);
    const requiredIds = [
      "goalsPer90",
      "xgPer90",
      "xgOverperf",
      "assistsPer90",
      "xaPer90",
      "goalInvolvementPer90",
      "creativeActionsPer90",
      "defensiveActionsPer90",
      "avgRating",
      "passCompletionPct",
      "minutes",
      "ca",
      "pa",
      "age",
      "weeklyWage",
    ];
    for (const reqId of requiredIds) {
      expect(ids.has(reqId)).toBe(true);
    }
    expect(SCATTER_PRESETS.length).toBe(5);
  });

  it("derives per-90 metrics accurately from season totals and minutes", () => {
    const player = {
      uid: 101,
      refKey: "person:101",
      name: "Erling Haaland",
      position: "ST (C)",
      minutes: 1800, // 20 full 90s
      goals: 18,
      xg: 14.0,
      assists: 4,
      xa: 3.0,
      keyPasses: 20,
      chancesCreated: 6,
      tackles: 10,
      interceptions: 10,
      avgRating: 7.85,
      passCompletionPct: 79.5,
      ca: 188,
      pa: 195,
      age: 25,
      wage: "£375K mỗi tuần",
    };

    expect(getScatterMetricDef("goalsPer90").extract(player)).toBe(0.9);
    expect(getScatterMetricDef("xgPer90").extract(player)).toBe(0.7);
    expect(getScatterMetricDef("xgOverperf").extract(player)).toBe(4);
    expect(getScatterMetricDef("assistsPer90").extract(player)).toBe(0.2);
    expect(getScatterMetricDef("xaPer90").extract(player)).toBe(0.15);
    expect(getScatterMetricDef("goalInvolvementPer90").extract(player)).toBe(1.1);
    // (20 + 4 + 6) / 1800 * 90 = 1.5
    expect(getScatterMetricDef("creativeActionsPer90").extract(player)).toBe(1.5);
    // (10 + 10) / 1800 * 90 = 1.0
    expect(getScatterMetricDef("defensiveActionsPer90").extract(player)).toBe(1);
    expect(getScatterMetricDef("avgRating").extract(player)).toBe(7.85);
    expect(getScatterMetricDef("passCompletionPct").extract(player)).toBe(79.5);
    expect(getScatterMetricDef("weeklyWage").extract(player)).toBe(375_000);
  });

  it("uses pre-computed tacklesPer90 + interceptionsPer90 from DataHub PlayerXgMetric records", () => {
    const dataHubPlayer = {
      name: "Rodri",
      refKey: "person:202",
      uid: 202,
      position: "DM, M (C)",
      ca: 182,
      minutes: 2700,
      goals: 6,
      xg: 4.5,
      assists: 9,
      xa: 7.5,
      keyPasses: 51,
      passCompletionPct: 92.4,
      tacklesPer90: 2.45,
      interceptionsPer90: 1.85,
      avgRating: 7.72,
    };

    expect(getScatterMetricDef("defensiveActionsPer90").extract(dataHubPlayer)).toBe(
      4.3
    );
    // (51 + 9) / 2700 * 90 = 2.0
    expect(getScatterMetricDef("creativeActionsPer90").extract(dataHubPlayer)).toBe(
      2
    );
  });

  it("parses formatted weekly wage strings cleanly across currencies and suffixes", () => {
    expect(parseWageNumeric(85_000)).toBe(85_000);
    expect(parseWageNumeric("£45K/w")).toBe(45_000);
    expect(parseWageNumeric("€1.2M")).toBe(1_200_000);
    expect(parseWageNumeric("£120,500 mỗi tuần")).toBe(120_500);
    expect(parseWageNumeric("")).toBeNull();
    expect(parseWageNumeric("không rõ")).toBeNull();
  });

  it("resolves negative dynamic PA codes (-10..-1) on PA metric extraction", () => {
    const wonderkid = { name: "Lamine", ca: 148, pa: -10 };
    const prospect = { name: "Endrick", ca: 132, pa: -9 };
    expect(getScatterMetricDef("pa").extract(wonderkid)).toBe(185);
    expect(getScatterMetricDef("pa").extract(prospect)).toBe(165);
  });

  it("returns null for derived p90 metrics when minutes is 0 or missing", () => {
    const unusedSub = { name: "Bench GK", minutes: 0, goals: 0, xg: 0 };
    expect(getScatterMetricDef("goalsPer90").extract(unusedSub)).toBeNull();
    expect(getScatterMetricDef("xgPer90").extract(unusedSub)).toBeNull();
  });
});

describe("customAnalytics — buildCustomScatterPoints & quadrant logic", () => {
  it("computes exact averages, bounds, and 4 quadrant classifications for higherIsBetter axes", () => {
    const players = [
      // avg x = (0.8 + 0.2 + 0.8 + 0.2)/4 = 0.5; avg y = (0.9 + 0.7 + 0.3 + 0.1)/4 = 0.5
      { uid: 1, refKey: "p:1", name: "Elite ST", position: "ST", xgPer90: 0.8, goalsPer90: 0.9 },
      { uid: 2, refKey: "p:2", name: "Clinical Gem", position: "ST", xgPer90: 0.2, goalsPer90: 0.7 },
      { uid: 3, refKey: "p:3", name: "Wasteful Vol", position: "ST", xgPer90: 0.8, goalsPer90: 0.3 },
      { uid: 4, refKey: "p:4", name: "Struggling", position: "ST", xgPer90: 0.2, goalsPer90: 0.1 },
    ];

    const res = buildCustomScatterPoints(players, "xgPer90", "goalsPer90");

    expect(res.points).toHaveLength(4);
    expect(res.xAvg).toBe(0.5);
    expect(res.yAvg).toBe(0.5);
    expect(res.xMin).toBe(0.2);
    expect(res.xMax).toBe(0.8);
    expect(res.yMin).toBe(0.1);
    expect(res.yMax).toBe(0.9);

    const byName = new Map(res.points.map((pt) => [pt.name, pt.quadrant]));
    expect(byName.get("Elite ST")).toBe("elite");
    expect(byName.get("Clinical Gem")).toBe("value_gem");
    expect(byName.get("Wasteful Vol")).toBe("volume_only");
    expect(byName.get("Struggling")).toBe("below_avg");
    expect(res.quadrantCounts).toEqual({
      elite: 1,
      value_gem: 1,
      volume_only: 1,
      below_avg: 1,
    });
  });

  it("respects higherIsBetter = false on X axis (e.g. Moneyball: weeklyWage vs avgRating)", () => {
    // avg wage = 100k, avg rating = 7.0
    const players = [
      { uid: 1, name: "Moneyball Star", position: "MC", weeklyWage: 40_000, avgRating: 7.6 },
      { uid: 2, name: "Pricey Star", position: "MC", weeklyWage: 160_000, avgRating: 7.4 },
      { uid: 3, name: "Cheap Youth", position: "MC", weeklyWage: 40_000, avgRating: 6.4 },
      { uid: 4, name: "Overpaid Flop", position: "MC", weeklyWage: 160_000, avgRating: 6.6 },
    ];

    const res = buildCustomScatterPoints(players, "weeklyWage", "avgRating");
    const byName = new Map(res.points.map((pt) => [pt.name, pt.quadrant]));

    expect(byName.get("Moneyball Star")).toBe("elite");
    expect(byName.get("Pricey Star")).toBe("value_gem");
    expect(byName.get("Cheap Youth")).toBe("volume_only");
    expect(byName.get("Overpaid Flop")).toBe("below_avg");
  });

  it("skips players missing either axis metric and handles empty input gracefully", () => {
    const partial = [
      { uid: 1, name: "Valid", ca: 150, age: 22 },
      { uid: 2, name: "Missing Age", ca: 160 },
      { uid: 3, name: "Missing CA", age: 19 },
    ];
    const res = buildCustomScatterPoints(partial, "age", "ca");
    expect(res.points).toHaveLength(1);
    expect(res.points[0].name).toBe("Valid");

    const emptyRes = buildCustomScatterPoints([], "age", "ca");
    expect(emptyRes.points).toEqual([]);
    expect(emptyRes.xAvg).toBe(0);
    expect(emptyRes.yAvg).toBe(0);
  });

  it("formats scatter values cleanly for currency, percentage, signed delta, and minutes", () => {
    expect(
      formatScatterMetricValue(getScatterMetricDef("weeklyWage"), 75_000, "£")
    ).toBe("£75K/w");
    expect(
      formatScatterMetricValue(getScatterMetricDef("passCompletionPct"), 88.4)
    ).toBe("88.4%");
    expect(
      formatScatterMetricValue(getScatterMetricDef("xgOverperf"), 2.35)
    ).toBe("+2.35");
    expect(
      formatScatterMetricValue(getScatterMetricDef("minutes"), 1620)
    ).toBe("1,620'");
  });
});

describe("customAnalytics — FBref computePercentileRank & computePlayerPercentileProfile", () => {
  it("computes integer 0–99 percentiles monotonically and handles higherIsBetter = false", () => {
    const pool = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

    const pLow = computePercentileRank(10, pool, true);
    const pMid = computePercentileRank(55, pool, true);
    const pHigh = computePercentileRank(100, pool, true);
    const pAboveMax = computePercentileRank(150, pool, true);
    const pBelowMin = computePercentileRank(0, pool, true);

    expect(Number.isInteger(pLow)).toBe(true);
    expect(pBelowMin).toBe(0);
    expect(pLow).toBeLessThan(pMid);
    expect(pMid).toBeLessThan(pHigh);
    expect(pHigh).toBeGreaterThanOrEqual(90);
    expect(pAboveMax).toBe(99);

    // Inverted metric (e.g., age or wage: lower is better)
    expect(computePercentileRank(10, pool, false)).toBeGreaterThanOrEqual(90);
    expect(computePercentileRank(100, pool, false)).toBeLessThanOrEqual(10);
  });

  it("returns 50 for completely tied pools and 0 for empty pools", () => {
    expect(computePercentileRank(15, [15, 15, 15, 15], true)).toBe(50);
    expect(computePercentileRank(15, [], true)).toBe(0);
    expect(classifyPercentileTier(85)).toBe("elite");
    expect(classifyPercentileTier(65)).toBe("good");
    expect(classifyPercentileTier(45)).toBe("avg");
    expect(classifyPercentileTier(20)).toBe("low");
  });

  it("compares target against same-position peers and computes Overview + Stats + Attributes bars", () => {
    const target: PercentilePlayerInput = {
      uid: 1,
      refKey: "p:1",
      ca: 175,
      pa: 185,
      age: 21,
      position: "ST (C)",
      wage: 60_000,
      attrs: { finishing: 18, pace: 17, dribbling: 16, passing: 13 },
      stats: { minutes: 1800, goals: 20, xg: 15, assists: 6, xa: 4.5, avgRating: 7.9 },
    };

    const pool: PercentilePlayerInput[] = [
      target,
      {
        uid: 2,
        ca: 140,
        pa: 150,
        age: 26,
        position: "ST",
        wage: 95_000,
        attrs: { finishing: 14, pace: 13, dribbling: 13, passing: 12 },
        stats: { minutes: 1800, goals: 10, xg: 10, assists: 3, xa: 3, avgRating: 7.0 },
      },
      {
        uid: 3,
        ca: 130,
        pa: 140,
        age: 29,
        position: "AML, ST",
        wage: 120_000,
        attrs: { finishing: 12, pace: 12, dribbling: 12, passing: 11 },
        stats: { minutes: 1800, goals: 6, xg: 8, assists: 2, xa: 2, avgRating: 6.7 },
      },
      // Defenders with super-high CA that should be EXCLUDED from ATT peer comparison!
      {
        uid: 4,
        ca: 199,
        pa: 200,
        age: 18,
        position: "D (C)",
        wage: 5_000,
        attrs: { finishing: 20, pace: 20, dribbling: 20, passing: 20 },
      },
      {
        uid: 5,
        ca: 198,
        pa: 200,
        age: 18,
        position: "D (C)",
        wage: 5_000,
        attrs: { finishing: 20, pace: 20, dribbling: 20, passing: 20 },
      },
    ];

    const bars = computePlayerPercentileProfile(target, pool);
    const byKey = new Map(bars.map((b) => [b.key, b]));

    // Target is #1 among the 3 ATT peers (ignoring the 2 DC outliers)
    expect(byKey.get("ca")?.percentile).toBeGreaterThanOrEqual(80);
    expect(byKey.get("ca")?.tier).toBe("elite");
    expect(byKey.get("age")?.percentile).toBeGreaterThanOrEqual(80);
    expect(byKey.get("wage")?.percentile).toBeGreaterThanOrEqual(80);
    expect(byKey.get("goalsPer90")?.percentile).toBeGreaterThanOrEqual(80);
    expect(byKey.get("attr_finishing")?.rawValue).toBe(18);
    expect(byKey.get("attr_finishing")?.formattedValue).toBe("18/20");
    expect(byKey.get("attr_finishing")?.group).toBe("Tấn công");
  });

  it("emits goalkeeper-specific attributes for GK targets and omits outfield-only attributes", () => {
    const gkTarget: PercentilePlayerInput = {
      uid: 10,
      ca: 165,
      pa: 175,
      position: "GK",
      isGoalkeeper: true,
      attrs: {
        AttributeReflexes: 18,
        AttributeHandling: 16,
        AttributeOneOnOnes: 17,
        AttributeFinishing: 3,
      },
    };
    const gkPeer: PercentilePlayerInput = {
      uid: 11,
      ca: 135,
      pa: 145,
      position: "GK",
      isGoalkeeper: true,
      attrs: {
        AttributeReflexes: 13,
        AttributeHandling: 13,
        AttributeOneOnOnes: 12,
        AttributeFinishing: 2,
      },
    };

    const bars = computePlayerPercentileProfile(gkTarget, [gkTarget, gkPeer]);
    const keys = bars.map((b) => b.key);

    expect(keys).toContain("attr_reflexes");
    expect(keys).toContain("attr_handling");
    expect(keys).toContain("attr_oneOnOnes");
    expect(keys).not.toContain("attr_finishing");
  });
});
