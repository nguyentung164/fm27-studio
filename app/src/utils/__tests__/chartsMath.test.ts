import { describe, it, expect } from "vitest";
import { classifyPositionGroup } from "../../components/charts/SquadAgeCurveChart";
import { computeBargainSweetSpot } from "../../components/charts/BargainScatterChart";
import {
  PIZZA_SVG_GEOMETRY,
  benchmarkPercentile,
  cohortPercentile,
  computePizzaData,
  computePizzaLabelPlacements,
  computeSectorSummaries,
} from "../../components/charts/AttributePizzaChart";
import { computeWageRegression } from "../../components/charts/WageValueScatterChart";
import {
  parseDateParts,
  resolveExpiryYear,
} from "../../components/charts/ContractCliffChart";
import { buildSideXgDeltas } from "../../components/charts/XgRaceChart";
import { solveLeaderLabelPlacements } from "../../components/charts/PersonalityScatterChart";
import { buildMonotonePath } from "../../components/charts/FixtureCongestionChart";
import type { EntityResponse, FieldItem } from "../../types";

function makeAttrField(name: string, val: number, path = "Chỉ số kỹ thuật"): FieldItem {
  return {
    id: `${path}::${name}`,
    group: path,
    path,
    name,
    value: String(val),
    displayValue: String(val),
    kind: "number",
    isReadOnly: false,
    stableKey: `${path}::${name}`,
    semanticType: "attr20",
    min: 1,
    max: 20,
  };
}

describe("SquadAgeCurveChart — FM multi-position classification", () => {
  it("classifies FM back-to-front multi-position attackers as fwd", () => {
    expect(classifyPositionGroup({ isGoalkeeper: false, position: "AM (RL), ST (C)" })).toBe("fwd");
    expect(classifyPositionGroup({ isGoalkeeper: false, position: "AM (RLC), ST (C)" })).toBe("fwd");
    expect(classifyPositionGroup({ isGoalkeeper: false, position: "AM (C), ST (C)" })).toBe("fwd");
    expect(classifyPositionGroup({ isGoalkeeper: false, position: "ST (C)" })).toBe("fwd");
    expect(classifyPositionGroup({ isGoalkeeper: false, position: "M (RL), ST (C)" })).toBe("fwd");
  });

  it("classifies attacking WB+AM wingers as mid and pure defenders/WB as def", () => {
    expect(classifyPositionGroup({ isGoalkeeper: false, position: "WB/M (R), AM (RC)" })).toBe("mid");
    expect(classifyPositionGroup({ isGoalkeeper: false, position: "D/WB (L)" })).toBe("def");
    expect(classifyPositionGroup({ isGoalkeeper: false, position: "D (RLC)" })).toBe("def");
    expect(classifyPositionGroup({ isGoalkeeper: false, position: "WB (R)" })).toBe("def");
    expect(classifyPositionGroup({ isGoalkeeper: false, position: "DM, M (C)" })).toBe("mid");
    expect(classifyPositionGroup({ isGoalkeeper: false, position: "M/AM (C)" })).toBe("mid");
  });

  it("classifies goalkeepers by flag or Vietnamese/English position label", () => {
    expect(classifyPositionGroup({ isGoalkeeper: true, position: "" })).toBe("gk");
    expect(classifyPositionGroup({ isGoalkeeper: false, position: "GK" })).toBe("gk");
    expect(classifyPositionGroup({ isGoalkeeper: false, position: "Thủ môn" })).toBe("gk");
  });
});

describe("BargainScatterChart — Sweet Spot outlier immunity", () => {
  it("stays in realistic bargain fee range even with £250M release clause outliers", () => {
    const fees = [
      ...Array.from({ length: 30 }, (_, i) => i * 0.4), // 0..11.6M
      ...Array.from({ length: 50 }, (_, i) => 12 + i * 0.8), // 12..51.2M
      ...Array.from({ length: 19 }, (_, i) => 55 + i * 4), // 55..127M
      250, // giant release clause outlier
    ].sort((a, b) => a - b);
    const pas = Array.from({ length: 100 }, (_, i) => 125 + Math.round((i / 99) * 65));

    const { sweetFeeM, sweetAbilityMin } = computeBargainSweetSpot({
      sortedFeesM: fees,
      sortedYVals: pas,
      xMaxM: 250,
      yMin: 120,
      yMax: 200,
      yMetric: "pa",
    });

    expect(sweetFeeM).toBeGreaterThanOrEqual(5);
    expect(sweetFeeM).toBeLessThanOrEqual(30);
    expect(sweetAbilityMin).toBeGreaterThanOrEqual(155);
    expect(sweetAbilityMin).toBeLessThanOrEqual(190);
  });

  it("handles free-agent-heavy lists without collapsing sweetFeeM to 0", () => {
    const fees = [
      ...Array.from({ length: 60 }, () => 0),
      ...Array.from({ length: 40 }, (_, i) => 2 + i * 1.5),
    ].sort((a, b) => a - b);
    const pas = Array.from({ length: 100 }, () => 155);

    const { sweetFeeM } = computeBargainSweetSpot({
      sortedFeesM: fees,
      sortedYVals: pas,
      xMaxM: 70,
      yMin: 130,
      yMax: 180,
      yMetric: "pa",
    });

    expect(sweetFeeM).toBeGreaterThan(0);
    expect(sweetFeeM).toBeLessThanOrEqual(30);
  });

  it("adapts cleanly when all scanned targets are expensive superstars (>£30M)", () => {
    const fees = [45, 55, 65, 80, 95, 110, 140, 180];
    const cas = [155, 160, 162, 168, 170, 175, 180, 185];

    const { sweetFeeM, sweetAbilityMin } = computeBargainSweetSpot({
      sortedFeesM: fees,
      sortedYVals: cas,
      xMaxM: 200,
      yMin: 150,
      yMax: 190,
      yMetric: "ca",
    });

    expect(sweetFeeM).toBeGreaterThanOrEqual(45);
    expect(sweetFeeM).toBeLessThanOrEqual(100);
    expect(sweetAbilityMin).toBeGreaterThanOrEqual(160);
    expect(sweetAbilityMin).toBeLessThanOrEqual(180);
  });
});

describe("AttributePizzaChart — Percentiles & Vietnamese FM27 extraction", () => {
  it("clamps benchmarkPercentile strictly to [1..99] and increases monotonically", () => {
    expect(benchmarkPercentile(NaN)).toBe(1);
    expect(benchmarkPercentile(-5)).toBe(1);
    expect(benchmarkPercentile(0)).toBe(1);
    expect(benchmarkPercentile(25)).toBe(99);

    let prev = 0;
    for (let v = 1; v <= 20; v++) {
      const p = benchmarkPercentile(v);
      expect(p).toBeGreaterThanOrEqual(1);
      expect(p).toBeLessThanOrEqual(99);
      expect(p).toBeGreaterThanOrEqual(prev);
      prev = p;
    }
  });

  it("computes cohortPercentile cleanly inside [1..99]", () => {
    const dist = [8, 10, 12, 14, 16, 18];
    expect(cohortPercentile(18, dist)).toBeGreaterThan(cohortPercentile(12, dist));
    expect(cohortPercentile(8, dist)).toBeGreaterThanOrEqual(1);
    expect(cohortPercentile(20, dist)).toBeLessThanOrEqual(99);
  });

  it("extracts all 12 Vietnamese live attributes for Outfield & Goalkeeper entities", () => {
    const outfieldEntity: EntityResponse = {
      kind: "person",
      isPlayer: true,
      uid: 1,
      refKey: "player:1",
      name: "Bruno Fernandes",
      fields: [
        makeAttrField("Dứt điểm", 15),
        makeAttrField("Bình tĩnh", 16, "Chỉ số tinh thần"),
        makeAttrField("Di chuyển không bóng", 16, "Chỉ số tinh thần"),
        makeAttrField("Rê bóng", 15),
        makeAttrField("Chuyền bóng", 18),
        makeAttrField("Tầm nhìn", 18, "Chỉ số tinh thần"),
        makeAttrField("Bước một", 17),
        makeAttrField("Kỹ thuật", 17),
        makeAttrField("Tắc bóng", 10),
        makeAttrField("Chọn vị trí", 11, "Chỉ số tinh thần"),
        makeAttrField("Tốc độ", 13, "Chỉ số thể chất"),
        makeAttrField("Sức bền", 17, "Chỉ số thể chất"),
      ],
    };

    const outfieldData = computePizzaData({ entity: outfieldEntity, isGoalkeeper: false });
    expect(outfieldData.isGk).toBe(false);
    expect(outfieldData.slices).toHaveLength(12);
    expect(outfieldData.slices.every((s) => s.rawValue > 0)).toBe(true);
    expect(outfieldData.avgRaw).toBeCloseTo(15.25, 2);

    const gkEntity: EntityResponse = {
      kind: "person",
      isPlayer: true,
      uid: 2,
      refKey: "player:2",
      name: "Tom Heaton",
      fields: [
        makeAttrField("Phản xạ", 14, "Chỉ số thủ môn"),
        makeAttrField("1 đối 1", 13, "Chỉ số thủ môn"),
        makeAttrField("Bắt bóng", 13, "Chỉ số thủ môn"),
        makeAttrField("Linh hoạt", 12, "Chỉ số thể chất"),
        makeAttrField("Chỉ huy vòng cấm", 14, "Chỉ số thủ môn"),
        makeAttrField("Tầm với trên không", 13, "Chỉ số thủ môn"),
        makeAttrField("Phát bóng", 12, "Chỉ số thủ môn"),
        makeAttrField("Ném bóng", 13, "Chỉ số thủ môn"),
        makeAttrField("Giao tiếp", 15, "Chỉ số thủ môn"),
        makeAttrField("Phán đoán", 13, "Chỉ số tinh thần"),
        makeAttrField("Chọn vị trí", 14, "Chỉ số tinh thần"),
        makeAttrField("Tập trung", 14, "Chỉ số tinh thần"),
      ],
    };

    const gkData = computePizzaData({ entity: gkEntity, isGoalkeeper: true });
    expect(gkData.isGk).toBe(true);
    expect(gkData.slices).toHaveLength(12);
    expect(gkData.slices.every((s) => s.rawValue > 0)).toBe(true);
  });

  it("places all 12 dual-line Vietnamese pizza labels inside viewBox with zero overlap and clean halo clearance", () => {
    const placements = computePizzaLabelPlacements(12);
    expect(placements).toHaveLength(12);

    const { vbW, vbH, cx, cy, haloR } = PIZZA_SVG_GEOMETRY;
    const sampleLabels = [
      "Dứt điểm",
      "Bình tĩnh",
      "Chạy chỗ",
      "Rê bóng",
      "Chuyền bóng",
      "Tầm nhìn",
      "Bước một",
      "Kỹ thuật",
      "Tắc bóng",
      "Chọn vị trí",
      "Tốc độ",
      "Sức bền",
    ];

    const boxes = placements.map((p, idx) => {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.yName)).toBe(true);
      expect(Number.isFinite(p.yMetric)).toBe(true);

      const estWidth = Math.max(58, sampleLabels[idx].length * 7.2);
      const left = p.textAnchor === "start" ? p.x : p.x - estWidth;
      const right = left + estWidth;
      const top = p.yName - 10.5;
      const bottom = p.yMetric + 3.5;

      // Must fit strictly inside viewBox with breathing room
      expect(left).toBeGreaterThanOrEqual(4);
      expect(right).toBeLessThanOrEqual(vbW - 4);
      expect(top).toBeGreaterThanOrEqual(4);
      expect(bottom).toBeLessThanOrEqual(vbH - 4);

      // Anchor corner closest to center must clear the outer domain halo arc
      const closestX = Math.max(left, Math.min(cx, right));
      const closestY = Math.max(top, Math.min(cy, bottom));
      const distToCenter = Math.hypot(closestX - cx, closestY - cy);
      expect(distToCenter).toBeGreaterThan(haloR + 4);

      return { left, right, top, bottom };
    });

    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const overlaps = !(
          boxes[i].right <= boxes[j].left ||
          boxes[i].left >= boxes[j].right ||
          boxes[i].bottom <= boxes[j].top ||
          boxes[i].top >= boxes[j].bottom
        );
        expect(overlaps).toBe(false);
      }
    }
  });

  it("computes 3-domain tactical summaries including opponent comparison deltas", () => {
    const entityA: EntityResponse = {
      kind: "person",
      isPlayer: true,
      uid: 10,
      refKey: "player:10",
      name: "Player A",
      fields: [
        makeAttrField("Dứt điểm", 16),
        makeAttrField("Bình tĩnh", 16, "Chỉ số tinh thần"),
        makeAttrField("Di chuyển không bóng", 16, "Chỉ số tinh thần"),
        makeAttrField("Rê bóng", 16),
        makeAttrField("Chuyền bóng", 14),
        makeAttrField("Tầm nhìn", 14, "Chỉ số tinh thần"),
        makeAttrField("Bước một", 14),
        makeAttrField("Kỹ thuật", 14),
        makeAttrField("Tắc bóng", 10),
        makeAttrField("Chọn vị trí", 10, "Chỉ số tinh thần"),
        makeAttrField("Tốc độ", 14, "Chỉ số thể chất"),
        makeAttrField("Sức bền", 14, "Chỉ số thể chất"),
      ],
    };

    const entityB: EntityResponse = {
      kind: "person",
      isPlayer: true,
      uid: 11,
      refKey: "player:11",
      name: "Player B",
      fields: [
        makeAttrField("Dứt điểm", 12),
        makeAttrField("Bình tĩnh", 12, "Chỉ số tinh thần"),
        makeAttrField("Di chuyển không bóng", 12, "Chỉ số tinh thần"),
        makeAttrField("Rê bóng", 12),
        makeAttrField("Chuyền bóng", 16),
        makeAttrField("Tầm nhìn", 16, "Chỉ số tinh thần"),
        makeAttrField("Bước một", 16),
        makeAttrField("Kỹ thuật", 16),
        makeAttrField("Tắc bóng", 10),
        makeAttrField("Chọn vị trí", 10, "Chỉ số tinh thần"),
        makeAttrField("Tốc độ", 14, "Chỉ số thể chất"),
        makeAttrField("Sức bền", 14, "Chỉ số thể chất"),
      ],
    };

    const pizza = computePizzaData({
      entity: entityA,
      compareEntity: entityB,
      isGoalkeeper: false,
    });
    const summaries = computeSectorSummaries(pizza.sectors, pizza.slices);
    expect(summaries).toHaveLength(3);
    expect(summaries[0].avgRaw).toBeCloseTo(16, 4);
    expect(summaries[0].compareAvgRaw).toBeCloseTo(12, 4);
    expect(summaries[0].avgPct).toBeGreaterThan(summaries[0].compareAvgPct!);
    expect(summaries[1].avgPct).toBeLessThan(summaries[1].compareAvgPct!);
    expect(summaries[2].avgPct).toBe(summaries[2].compareAvgPct);
  });
});

describe("WageValueScatterChart — OLS linear regression", () => {
  it("recovers exact slope & intercept on clean linear squad wages", () => {
    const cas = [120, 140, 160, 180];
    const wages = cas.map((c) => 2000 * c - 200_000);
    const { slope, intercept } = computeWageRegression(cas, wages);
    expect(slope).toBeCloseTo(2000, 4);
    expect(intercept).toBeCloseTo(-200_000, 4);
  });

  it("handles zero-variance CA, single-player, and inverted slopes safely without NaN", () => {
    const zeroVar = computeWageRegression([150, 150, 150, 150], [50_000, 80_000, 110_000, 120_000]);
    expect(Number.isFinite(zeroVar.slope)).toBe(true);
    expect(zeroVar.slope).toBeGreaterThan(0);

    const single = computeWageRegression([160], [160_000]);
    expect(single.slope).toBeCloseTo(1000, 4);
    expect(single.intercept).toBe(0);

    const inverted = computeWageRegression([120, 140, 160, 180], [200_000, 150_000, 100_000, 50_000]);
    expect(inverted.slope).toBeGreaterThan(0);
    expect(inverted.intercept).toBe(0);
  });
});

describe("ContractCliffChart — Date parsing & expiry resolution", () => {
  it("parses ISO, DMY, English month, and year-only date strings", () => {
    expect(parseDateParts("2027-06-30")).toEqual({ y: 2027, m: 6, d: 30 });
    expect(parseDateParts("30/06/2028")).toEqual({ y: 2028, m: 6, d: 30 });
    expect(parseDateParts("30 Jun 2029")).toEqual({ y: 2029, m: 6, d: 30 });
    expect(parseDateParts("Jun 30, 2030")).toEqual({ y: 2030, m: 6, d: 30 });
    expect(parseDateParts("2031")).toEqual({ y: 2031, m: 6, d: 30 });
    expect(parseDateParts("")).toBeNull();
  });

  it("falls back to monthsLeft relative to gameDate when expiry string is empty", () => {
    const resolved = resolveExpiryYear(
      {
        uid: 1,
        refKey: "player:1",
        name: "Test",
        position: "MC",
        age: 24,
        ca: 150,
        pa: 165,
        weeklyWage: 80_000,
        annualWage: 80_000 * 52,
        contractExpiry: "",
        monthsLeft: 24,
        valueRange: "£40M–£50M",
        estimatedValueMax: 50_000_000,
        tier: "core",
      },
      { y: 2026, m: 7, d: 13 }
    );
    expect(resolved?.year).toBe(2028);
  });
});

describe("XgRaceChart — Cumulative xG reconciliation & monotonicity", () => {
  it("reconciles exact totalXg with strictly non-negative minute deltas", () => {
    const deltas = buildSideXgDeltas({
      side: "home",
      totalXg: 1.88,
      endMinute: 68,
      events: [
        { minute: 19, side: "home", type: "goal", text: "Sesko 1-0" },
        { minute: 54, side: "home", type: "goal", text: "Fernandes 2-1" },
      ],
      momentum: [
        { minute: 15, value: 45 },
        { minute: 19, value: 70 },
        { minute: 42, value: 38 },
        { minute: 54, value: 64 },
      ],
      isHomeManaged: true,
      shotsCount: 11,
    });

    expect(deltas).toHaveLength(69);
    expect(deltas.every((d) => Number.isFinite(d) && d >= 0)).toBe(true);
    const sum = deltas.reduce((a, b) => a + b, 0);
    expect(sum).toBeCloseTo(1.88, 5);
  });

  it("handles 0 xG and minute 0 cleanly", () => {
    const zero = buildSideXgDeltas({
      side: "away",
      totalXg: 0,
      endMinute: 45,
      events: [],
      momentum: [],
      isHomeManaged: true,
      shotsCount: 0,
    });
    expect(zero.every((d) => d === 0)).toBe(true);

    const min0 = buildSideXgDeltas({
      side: "home",
      totalXg: 0.25,
      endMinute: 0,
      events: [],
      momentum: [],
      isHomeManaged: true,
      shotsCount: 1,
    });
    expect(min0).toEqual([0.25]);
  });
});

describe("PersonalityScatterChart — 2D leader label collision solver", () => {
  it("separates adjacent Team Leaders (Maguire & Fernandes) without overlapping boxes", () => {
    const placed = solveLeaderLabelPlacements(
      [
        { refKey: "p1", name: "Harry Maguire", svgX: 590, svgY: 110, radius: 7.5, health: "mentor" },
        { refKey: "p2", name: "Bruno Fernandes", svgX: 625, svgY: 112, radius: 7.5, health: "mentor" },
        { refKey: "p3", name: "Lisandro Martinez", svgX: 605, svgY: 116, radius: 7.5, health: "solid" },
      ],
      { left: 56, right: 734, top: 26, bottom: 336 }
    );

    expect(placed).toHaveLength(3);

    const boxes = placed.map((lbl) => {
      const w = Math.max(24, lbl.text.length * 9.2 * 0.62 + 6);
      const h = 12.7;
      const left =
        lbl.textAnchor === "start"
          ? lbl.x
          : lbl.textAnchor === "end"
          ? lbl.x - w
          : lbl.x - w / 2;
      return { left, right: left + w, top: lbl.y - 7.8, bottom: lbl.y - 7.8 + h };
    });

    for (let i = 0; i < boxes.length; i++) {
      expect(boxes[i].left).toBeGreaterThanOrEqual(55);
      expect(boxes[i].right).toBeLessThanOrEqual(735);
      for (let j = i + 1; j < boxes.length; j++) {
        const overlaps = !(
          boxes[i].right <= boxes[j].left ||
          boxes[i].left >= boxes[j].right ||
          boxes[i].bottom <= boxes[j].top ||
          boxes[i].top >= boxes[j].bottom
        );
        expect(overlaps).toBe(false);
      }
    }
  });
});

describe("FixtureCongestionChart — Monotone cubic spline path", () => {
  it("builds finite SVG paths for 1, 2, and 10 matches without NaN", () => {
    expect(buildMonotonePath([])).toBe("");
    expect(buildMonotonePath([{ x: 50, y: 120 }])).toBe("M 50.0 120.0");
    expect(buildMonotonePath([{ x: 50, y: 120 }, { x: 110, y: 80 }])).toBe("M 50.0 120.0 L 110.0 80.0");

    const pts = Array.from({ length: 10 }, (_, i) => ({
      x: 50 + i * 65,
      y: 60 + Math.sin(i) * 40,
    }));
    const d = buildMonotonePath(pts);
    expect(d.startsWith("M ")).toBe(true);
    expect(d).toContain(" C ");
    expect(d).not.toContain("NaN");
    expect(d).not.toContain("Infinity");
  });
});
