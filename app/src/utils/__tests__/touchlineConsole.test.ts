import { describe, expect, it } from "vitest";
import {
  QUICK_TEAM_INSTRUCTION_PRESETS,
  TOUCHLINE_SHOUT_PRESETS,
  computeAveragePlayerRating,
  computeSmartSubSuggestions,
  createStandbyDugoutResponse,
  mergeLiveShoutsWithPresets,
  recommendTouchlineShout,
  type TouchlineOnPitchPlayer,
} from "../touchlineConsole";

describe("touchlineConsole — canonical presets & standby helpers", () => {
  it("exposes all 8 canonical FM Touchline Shouts with unique indices 0..7 and Vietnamese copy", () => {
    expect(TOUCHLINE_SHOUT_PRESETS).toHaveLength(8);
    expect(TOUCHLINE_SHOUT_PRESETS.map((s) => s.index)).toEqual([
      0, 1, 2, 3, 4, 5, 6, 7,
    ]);
    expect(TOUCHLINE_SHOUT_PRESETS.map((s) => s.key)).toEqual([
      "encourage",
      "demand_more",
      "praise",
      "focus",
      "fire_up",
      "calm_down",
      "berate",
      "no_pressure",
    ]);

    for (const shout of TOUCHLINE_SHOUT_PRESETS) {
      expect(shout.labelVi.trim().length).toBeGreaterThan(0);
      expect(shout.bestWhen.trim().length).toBeGreaterThan(0);
      expect(shout.description.trim().length).toBeGreaterThan(0);
    }

    expect(QUICK_TEAM_INSTRUCTION_PRESETS.length).toBeGreaterThanOrEqual(4);
  });

  it("merges partial live shouts with Vietnamese presets and falls back cleanly on empty input", () => {
    expect(mergeLiveShoutsWithPresets([])).toHaveLength(8);
    expect(mergeLiveShoutsWithPresets(undefined)).toHaveLength(8);

    const merged = mergeLiveShoutsWithPresets([
      { index: 1, title: "Demand More", considerations: "Đội cần tăng nhịp" },
      { index: 3, title: "Focus" },
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0].key).toBe("demand_more");
    expect(merged[0].labelVi).toBe("Đòi hỏi thêm");
    expect(merged[0].considerations).toBe("Đội cần tăng nhịp");
    expect(merged[1].key).toBe("focus");
    expect(merged[1].labelVi).toBe("Tập trung");
  });

  it("creates a clean standby dugout response and calculates average player rating ignoring unrated entries", () => {
    const standby = createStandbyDugoutResponse();
    expect(standby.ok).toBe(true);
    expect(standby.inMatch).toBe(false);
    expect(standby.subsRemaining).toBe(5);
    expect(standby.stoppagesRemaining).toBe(3);
    expect(standby.shouts).toHaveLength(8);

    expect(
      computeAveragePlayerRating([
        { name: "A", position: "ST", condition: 80, rating: 7.4 },
        { name: "B", position: "MC", condition: 78, rating: 6.8 },
        { name: "Sub", position: "GK", condition: 95, rating: 0 },
      ])
    ).toBe(7.1);
    expect(computeAveragePlayerRating([])).toBe(0);
  });
});

describe("touchlineConsole — recommendTouchlineShout tactical scenarios", () => {
  it("recommends Demand More when losing by 1 after minute 60", () => {
    const rec = recommendTouchlineShout({
      minute: 66,
      scoreDiff: -1,
      avgRating: 6.7,
      xgDiff: 0.1,
    });
    expect(rec.shout.key).toBe("demand_more");
    expect(rec.shout.labelVi).toBe("Đòi hỏi thêm");
    expect(rec.confidence).toBe("high");
  });

  it("recommends Praise when leading by 2 or more goals", () => {
    const rec = recommendTouchlineShout({
      minute: 54,
      scoreDiff: 2,
      avgRating: 7.3,
      xgDiff: 1.2,
    });
    expect(rec.shout.key).toBe("praise");
    expect(rec.shout.labelVi).toBe("Khen ngợi");
    expect(rec.confidence).toBe("high");
  });

  it("recommends Focus when protecting a 1-goal lead late (78'+)", () => {
    const rec = recommendTouchlineShout({
      minute: 80,
      scoreDiff: 1,
      avgRating: 7.0,
      xgDiff: 0.25,
    });
    expect(rec.shout.key).toBe("focus");
    expect(rec.shout.labelVi).toBe("Tập trung");
    expect(rec.confidence).toBe("high");
  });

  it("recommends Encourage when drawing late with superior xG, and Fire Up in a tight late stalemate", () => {
    const dominantDraw = recommendTouchlineShout({
      minute: 82,
      scoreDiff: 0,
      avgRating: 6.9,
      xgDiff: 0.75,
    });
    expect(dominantDraw.shout.key).toBe("encourage");

    const tightDraw = recommendTouchlineShout({
      minute: 82,
      scoreDiff: 0,
      avgRating: 6.8,
      xgDiff: -0.05,
    });
    expect(tightDraw.shout.key).toBe("fire_up");
    expect(tightDraw.shout.labelVi).toBe("Thúc lửa");
  });

  it("recommends Berate when losing heavily by 2+ goals with poor performance", () => {
    const rec = recommendTouchlineShout({
      minute: 58,
      scoreDiff: -2,
      avgRating: 6.2,
      xgDiff: -0.8,
    });
    expect(rec.shout.key).toBe("berate");
    expect(rec.shout.labelVi).toBe("Khiển trách");
    expect(rec.confidence).toBe("high");
  });

  it("recommends No Pressure when under heavy pressure early while level", () => {
    const rec = recommendTouchlineShout({
      minute: 14,
      scoreDiff: 0,
      avgRating: 6.7,
      xgDiff: -0.65,
    });
    expect(rec.shout.key).toBe("no_pressure");
    expect(rec.shout.labelVi).toBe("Giảm áp lực");
  });

  it("recommends Focus when leading by 1 earlier but conceding heavy xG pressure", () => {
    const rec = recommendTouchlineShout({
      minute: 48,
      scoreDiff: 1,
      avgRating: 6.8,
      xgDiff: -0.7,
    });
    expect(rec.shout.key).toBe("focus");
  });

  it("handles NaN and out-of-range inputs safely without throwing", () => {
    const rec = recommendTouchlineShout({
      minute: Number.NaN,
      scoreDiff: Number.POSITIVE_INFINITY,
      avgRating: -5,
      xgDiff: Number.NaN,
    });
    expect(rec.shout.key).toBe("encourage");
    expect(rec.reasonVi.length).toBeGreaterThan(0);
  });
});

describe("touchlineConsole — computeSmartSubSuggestions prioritization", () => {
  it("strictly ranks injured > low condition (<68%) > yellow card + defensive/low rating > poor rating (<6.3)", () => {
    const players: TouchlineOnPitchPlayer[] = [
      {
        name: "Nguyễn Văn Khỏe",
        position: "MC",
        condition: 86,
        rating: 7.4,
      },
      {
        name: "Tiền đạo Dưới Sức",
        position: "ST",
        condition: 82,
        rating: 6.0,
      },
      {
        name: "Trung vệ Thẻ Vàng",
        position: "DC",
        condition: 79,
        rating: 6.6,
        yellowCard: true,
      },
      {
        name: "Hậu vệ Biên Cạn Pin",
        position: "RB",
        condition: 61,
        rating: 6.9,
      },
      {
        name: "Nhạc trưởng Chấn Thương",
        position: "AMC",
        condition: 84,
        rating: 7.2,
        injured: true,
      },
    ];

    const top4 = computeSmartSubSuggestions(players, 4);
    expect(top4.map((s) => s.name)).toEqual([
      "Nhạc trưởng Chấn Thương",
      "Hậu vệ Biên Cạn Pin",
      "Trung vệ Thẻ Vàng",
      "Tiền đạo Dưới Sức",
    ]);

    expect(top4[0].primaryTag).toBe("injured");
    expect(top4[0].urgency).toBe("critical");
    expect(top4[1].primaryTag).toBe("fatigue");
    expect(top4[2].primaryTag).toBe("yellow_card");
    expect(top4[3].primaryTag).toBe("poor_rating");

    // Default cap is strictly top 3 urgent candidates
    const defaultTop3 = computeSmartSubSuggestions(players);
    expect(defaultTop3).toHaveLength(3);
    expect(defaultTop3.map((s) => s.name)).toEqual([
      "Nhạc trưởng Chấn Thương",
      "Hậu vệ Biên Cạn Pin",
      "Trung vệ Thẻ Vàng",
    ]);
  });

  it("prioritizes yellow card + low rating over plain poor rating, while keeping severely fatigued higher", () => {
    const players: TouchlineOnPitchPlayer[] = [
      {
        name: "Cầu thủ Điểm Kém",
        position: "AMR",
        condition: 80,
        rating: 5.8,
      },
      {
        name: "Tiền vệ Thẻ Vàng + Kém",
        position: "MC",
        condition: 78,
        rating: 6.4,
        yellowCard: true,
      },
      {
        name: "Cầu thủ Mệt 66%",
        position: "ML",
        condition: 66,
        rating: 7.1,
      },
    ];

    const ranked = computeSmartSubSuggestions(players, 3);
    expect(ranked.map((s) => s.name)).toEqual([
      "Cầu thủ Mệt 66%",
      "Tiền vệ Thẻ Vàng + Kém",
      "Cầu thủ Điểm Kém",
    ]);
    expect(ranked[0].priorityScore).toBeGreaterThan(ranked[1].priorityScore);
    expect(ranked[1].priorityScore).toBeGreaterThan(ranked[2].priorityScore);
  });

  it("normalizes FM 0..10000 raw condition scale and combines multiple Vietnamese warning tags", () => {
    const ranked = computeSmartSubSuggestions([
      {
        name: "Declan Rice",
        position: "DM",
        condition: 6200,
        rating: 6.1,
        yellowCard: true,
        uid: 12345,
        refKey: "p_12345",
      },
    ]);

    expect(ranked).toHaveLength(1);
    expect(ranked[0].condition).toBe(62);
    expect(ranked[0].tags).toEqual(["fatigue", "yellow_card", "poor_rating"]);
    expect(ranked[0].reasonVi).toContain("62%");
    expect(ranked[0].reasonVi).toContain("thẻ vàng");
    expect(ranked[0].reasonVi).toContain("6.1");
    expect(ranked[0].uid).toBe(12345);
    expect(ranked[0].refKey).toBe("p_12345");
  });

  it("returns empty array when all players are healthy, fresh, unbooked, and playing well", () => {
    const ranked = computeSmartSubSuggestions([
      { name: "Bukayo Saka", position: "AMR", condition: 84, rating: 7.8 },
      { name: "William Saliba", position: "DC", condition: 76, rating: 7.2 },
      { name: "David Raya", position: "GK", condition: 95, rating: 6.9 },
    ]);
    expect(ranked).toEqual([]);
  });

  it("handles empty inputs and skips entries with blank names", () => {
    expect(computeSmartSubSuggestions([])).toEqual([]);
    expect(
      computeSmartSubSuggestions([
        { name: "   ", position: "ST", condition: 40, rating: 5.0, injured: true },
      ])
    ).toEqual([]);
  });
});
