import { describe, expect, it } from "vitest";
import {
  getVerdictBadgeStyle,
  predictPeakCa,
  type MoneyballVerdict,
} from "../peakCaPredictor";

describe("peakCaPredictor", () => {
  it("projects elite 18yo wonderkid (Pro 19, Amb 18, Det 18, InjP 4) as buy_now with >75% reach prob and peak ~180+", () => {
    const res = predictPeakCa({
      age: 18,
      ca: 130,
      pa: 185,
      professionalism: 19,
      ambition: 18,
      determination: 18,
      injuryProneness: 4,
      naturalFitness: 14,
      trainingFacilities: 16,
    });

    expect(res.effectivePa).toBe(185);
    expect(res.paReachProbability).toBeGreaterThan(75);
    expect(res.realisticPeakCa).toBeGreaterThanOrEqual(178);
    expect(res.realisticPeakCa).toBeLessThanOrEqual(185);
    expect(res.verdict).toBe("buy_now");
    expect(res.verdictLabel).toBe("Mua ngay");
    expect(res.developmentRateLabel).toBe("Tăng thần tốc");
    expect(res.estimatedFairValue).toBeGreaterThan(40_000_000);
  });

  it("flags 22yo CA 120 / PA 185 with Pro 5, Amb 6, InjP 18 as pa_trap with <35% reach prob and much lower peak CA", () => {
    const res = predictPeakCa({
      age: 22,
      ca: 120,
      pa: 185,
      professionalism: 5,
      ambition: 6,
      injuryProneness: 18,
    });

    expect(res.effectivePa).toBe(185);
    expect(res.paReachProbability).toBeLessThan(35);
    expect(res.realisticPeakCa).toBeLessThan(150);
    expect(res.realisticPeakCa).toBeGreaterThanOrEqual(120);
    expect(res.verdict).toBe("pa_trap");
    expect(res.verdictLabel).toBe("Bẫy PA ảo");
    expect(res.developmentRateLabel).toBe("Chậm / Nguy cơ chững");
  });

  it("models goalkeepers peaking and declining later than identical outfield players", () => {
    const base = {
      age: 21,
      ca: 132,
      pa: 168,
      professionalism: 15,
      ambition: 14,
      determination: 14,
      injuryProneness: 7,
      naturalFitness: 13,
      trainingFacilities: 15,
    };

    const outfield = predictPeakCa({ ...base, isGoalkeeper: false });
    const gk = predictPeakCa({ ...base, isGoalkeeper: true });

    expect(gk.peakAge).toBeGreaterThan(outfield.peakAge);
    expect(gk.declineStartAge).toBeGreaterThan(outfield.declineStartAge);
    expect(outfield.peakAge).toBeGreaterThanOrEqual(24);
    expect(outfield.peakAge).toBeLessThanOrEqual(27);
    expect(gk.peakAge).toBeGreaterThanOrEqual(28);
    expect(gk.peakAge).toBeLessThanOrEqual(31);
    expect(gk.estimatedFairValue).toBeLessThan(outfield.estimatedFairValue);
  });

  it("marks a 32yo outfield player as declining with realisticPeakCa equal to current CA", () => {
    const res = predictPeakCa({
      age: 32,
      ca: 154,
      pa: 170,
      professionalism: 16,
      ambition: 14,
      determination: 15,
      naturalFitness: 12,
    });

    expect(res.verdict).toBe("declining");
    expect(res.verdictLabel).toBe("Sắp qua đỉnh");
    expect(res.realisticPeakCa).toBe(154);
    expect(res.developmentRateLabel).toBe("Đã đạt đỉnh / Qua đỉnh");
  });

  it("converts negative dynamic PA codes (-8, -85, -9, -95, -10) cleanly without NaN", () => {
    const cases: Array<[number, number]> = [
      [-8, 145],
      [-85, 155],
      [-9, 165],
      [-95, 175],
      [-10, 185],
    ];

    for (const [dynamicPa, expectedEffective] of cases) {
      const res = predictPeakCa({
        age: 17,
        ca: 105,
        pa: dynamicPa,
        professionalism: 15,
        ambition: 15,
        determination: 15,
      });

      expect(Number.isNaN(res.effectivePa)).toBe(false);
      expect(Number.isNaN(res.realisticPeakCa)).toBe(false);
      expect(Number.isNaN(res.paReachProbability)).toBe(false);
      expect(Number.isNaN(res.estimatedFairValue)).toBe(false);
      expect(res.effectivePa).toBe(expectedEffective);
      expect(res.realisticPeakCa).toBeGreaterThanOrEqual(105);
      expect(res.realisticPeakCa).toBeLessThanOrEqual(expectedEffective);
      for (const pt of res.curve) {
        expect(Number.isFinite(pt.projectedCa)).toBe(true);
        expect(Number.isFinite(pt.optimisticCa)).toBe(true);
        expect(Number.isFinite(pt.pessimisticCa)).toBe(true);
      }
    }
  });

  it("produces a monotonically sensible curve from Math.max(16, Math.min(age, 18)) through 36", () => {
    const res = predictPeakCa({
      age: 18,
      ca: 125,
      pa: 180,
      professionalism: 17,
      ambition: 16,
      determination: 16,
      injuryProneness: 6,
      naturalFitness: 13,
      trainingFacilities: 16,
    });

    expect(res.curve[0]?.age).toBe(18);
    expect(res.curve[res.curve.length - 1]?.age).toBe(36);
    expect(res.curve.length).toBe(36 - 18 + 1);

    // Anchored at current age
    const atCurrent = res.curve.find((p) => p.age === 18);
    expect(atCurrent?.projectedCa).toBe(125);

    for (let i = 1; i < res.curve.length; i += 1) {
      const prev = res.curve[i - 1];
      const curr = res.curve[i];

      // Band invariants at every point
      expect(curr.pessimisticCa).toBeLessThanOrEqual(curr.projectedCa);
      expect(curr.projectedCa).toBeLessThanOrEqual(curr.optimisticCa);
      expect(curr.optimisticCa).toBeLessThanOrEqual(res.effectivePa);

      if (curr.age <= res.peakAge) {
        expect(curr.projectedCa).toBeGreaterThanOrEqual(prev.projectedCa);
      } else if (curr.age <= res.declineStartAge) {
        // Plateau around realisticPeakCa
        expect(curr.projectedCa).toBe(res.realisticPeakCa);
      } else {
        expect(curr.projectedCa).toBeLessThanOrEqual(prev.projectedCa);
      }
    }

    // Confirm peak is reached and meaningful decline occurs by 36
    const atPeak = res.curve.find((p) => p.age === res.peakAge);
    const at36 = res.curve.find((p) => p.age === 36);
    expect(atPeak?.projectedCa).toBe(res.realisticPeakCa);
    expect(at36!.projectedCa).toBeLessThan(res.realisticPeakCa);
  });

  it("starts curve at age 16 for a 16yo academy prospect and at 18 for an older player", () => {
    const youth = predictPeakCa({ age: 16, ca: 88, pa: 160 });
    const senior = predictPeakCa({ age: 24, ca: 145, pa: 160 });

    expect(youth.curve[0]?.age).toBe(16);
    expect(youth.curve[youth.curve.length - 1]?.age).toBe(36);
    expect(senior.curve[0]?.age).toBe(18);
    expect(senior.curve[senior.curve.length - 1]?.age).toBe(36);
    expect(senior.curve.find((p) => p.age === 24)?.projectedCa).toBe(145);
  });

  it("weights Professionalism heavily and reflects Training Facilities bonus & Injury Proneness penalty", () => {
    const baseline = {
      age: 19,
      ca: 120,
      pa: 170,
      professionalism: 11,
      ambition: 11,
      determination: 11,
      injuryProneness: 8,
      trainingFacilities: 12,
    };

    const highPro = predictPeakCa({ ...baseline, professionalism: 19 });
    const highDet = predictPeakCa({ ...baseline, determination: 19 });
    const vipFacilities = predictPeakCa({ ...baseline, trainingFacilities: 20 });
    const poorFacilities = predictPeakCa({ ...baseline, trainingFacilities: 4 });
    const injuryProne = predictPeakCa({ ...baseline, injuryProneness: 18 });

    expect(highPro.paReachProbability).toBeGreaterThan(highDet.paReachProbability);
    expect(vipFacilities.paReachProbability).toBeGreaterThan(
      poorFacilities.paReachProbability
    );
    expect(injuryProne.paReachProbability).toBeLessThan(
      predictPeakCa(baseline).paReachProbability
    );
  });

  it("extends declineStartAge and cushions late-career drop when Natural Fitness is high", () => {
    const lowFit = predictPeakCa({
      age: 23,
      ca: 150,
      pa: 165,
      naturalFitness: 6,
      injuryProneness: 8,
    });
    const highFit = predictPeakCa({
      age: 23,
      ca: 150,
      pa: 165,
      naturalFitness: 19,
      injuryProneness: 8,
    });

    expect(highFit.declineStartAge).toBeGreaterThan(lowFit.declineStartAge);
    const lowAt35 = lowFit.curve.find((p) => p.age === 35)!.projectedCa;
    const highAt35 = highFit.curve.find((p) => p.age === 35)!.projectedCa;
    expect(highAt35).toBeGreaterThan(lowAt35);
  });

  it("incorporates askingPrice into Moneyball verdict (bargain buy_now vs overpriced watch)", () => {
    const base = {
      age: 20,
      ca: 132,
      pa: 175,
      professionalism: 17,
      ambition: 16,
      determination: 16,
      injuryProneness: 6,
      trainingFacilities: 15,
    };

    const ref = predictPeakCa(base);
    const bargain = predictPeakCa({
      ...base,
      askingPrice: Math.round(ref.estimatedFairValue * 0.5),
    });
    const overpriced = predictPeakCa({
      ...base,
      askingPrice: Math.round(ref.estimatedFairValue * 2.0),
    });

    expect(bargain.verdict).toBe("buy_now");
    expect(overpriced.verdict).toBe("watch");
  });

  it("handles already-maxed players (ca >= pa) and populates key factors & badge styles cleanly", () => {
    const maxed = predictPeakCa({
      age: 25,
      ca: 165,
      pa: 165,
      professionalism: 15,
      ambition: 15,
      determination: 15,
    });

    expect(maxed.effectivePa).toBe(165);
    expect(maxed.realisticPeakCa).toBe(165);
    expect(maxed.paReachProbability).toBe(100);
    expect(maxed.verdict).toBe("hold");
    expect(maxed.keyFactors.length).toBeGreaterThan(0);

    const verdicts: MoneyballVerdict[] = [
      "buy_now",
      "watch",
      "hold",
      "pa_trap",
      "declining",
    ];
    for (const v of verdicts) {
      const darkStyle = getVerdictBadgeStyle(v, true);
      const lightStyle = getVerdictBadgeStyle(v, false);
      expect(darkStyle.length).toBeGreaterThan(5);
      expect(lightStyle.length).toBeGreaterThan(5);
      expect(darkStyle).not.toBe(lightStyle);
    }
  });
});
