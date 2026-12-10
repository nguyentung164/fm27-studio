import { effectivePotential } from "./fieldMeta";

// ============================================================================
// FM27 Studio — Peak CA Projection, Development Probability & Moneyball Engine
// Inspired by FM Genie Scout (GS STATS) & FMDataLab
// ============================================================================

export interface PeakCaInput {
  age: number;
  ca: number;
  pa: number;
  isGoalkeeper?: boolean;
  /** 1–20, default 11 */
  professionalism?: number;
  /** 1–20, default 11 */
  ambition?: number;
  /** 1–20, default 11 */
  determination?: number;
  /** 1–20, default 8 */
  injuryProneness?: number;
  /** 1–20, default 12 */
  naturalFitness?: number;
  /** 1–20, default 14 */
  trainingFacilities?: number;
  weeklyWage?: number;
  askingPrice?: number;
}

export interface PeakAgeCurvePoint {
  age: number;
  projectedCa: number;
  optimisticCa: number;
  pessimisticCa: number;
}

export type MoneyballVerdict =
  | "buy_now"
  | "watch"
  | "hold"
  | "pa_trap"
  | "declining";

export interface PeakCaKeyFactor {
  label: string;
  impact: "positive" | "neutral" | "negative";
  detail: string;
}

export interface PeakCaProjection {
  effectivePa: number;
  realisticPeakCa: number;
  paReachProbability: number;
  peakAge: number;
  declineStartAge: number;
  developmentRateLabel: string;
  verdict: MoneyballVerdict;
  verdictLabel: string;
  verdictReason: string;
  estimatedFairValue: number;
  curve: PeakAgeCurvePoint[];
  keyFactors: PeakCaKeyFactor[];
}

const DECIMAL_DYNAMIC_PA_MAP: Readonly<Record<string, number>> = {
  "-9.5": 175,
  "-8.5": 155,
  "-7.5": 135,
  "-6.5": 115,
  "-5.5": 95,
  "-4.5": 75,
  "-3.5": 60,
  "-2.5": 45,
  "-1.5": 30,
};

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function sanitizeAttr20(value: number | undefined, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return fallback;
  }
  return clamp(Math.round(value), 1, 20);
}

function norm20(value: number): number {
  return clamp((value - 1) / 19, 0, 1);
}

/**
 * Resolve FM27 static or negative dynamic PA (-1..-10, -55..-95, or decimal -8.5/-9.5)
 * into a concrete effective PA ceiling in [ca, 200] without ever producing NaN.
 */
function resolveEffectivePa(rawPa: number, safeCa: number): number {
  if (!Number.isFinite(rawPa) || Number.isNaN(rawPa)) {
    return safeCa;
  }

  let resolved = rawPa;
  if (rawPa < 0) {
    const decimalKey = rawPa.toFixed(1);
    if (DECIMAL_DYNAMIC_PA_MAP[decimalKey] !== undefined) {
      resolved = DECIMAL_DYNAMIC_PA_MAP[decimalKey];
    } else {
      const fromTable = effectivePotential(Math.trunc(rawPa));
      if (fromTable > 0) {
        resolved = fromTable;
      } else {
        // Graceful fallback for non-standard negative dynamic codes
        const mag = Math.abs(rawPa);
        resolved =
          mag <= 10
            ? Math.round(mag * 18.5)
            : clamp(Math.round(mag * 1.85), 25, 190);
      }
    }
  }

  const bounded = clamp(Math.round(resolved), 1, 200);
  return Math.max(safeCa, bounded);
}

/**
 * Relative annual CA development capacity weight by age for outfield vs goalkeeper.
 */
function getAnnualDevWeight(ageYear: number, isGoalkeeper: boolean): number {
  if (isGoalkeeper) {
    if (ageYear <= 20) return 1.2;
    if (ageYear <= 24) return 1.05;
    if (ageYear <= 27) return 0.72;
    if (ageYear <= 29) return 0.36;
    if (ageYear <= 31) return 0.14;
    return 0.04;
  }
  if (ageYear <= 18) return 1.25;
  if (ageYear <= 21) return 1.15;
  if (ageYear <= 23) return 0.85;
  if (ageYear <= 25) return 0.5;
  if (ageYear <= 27) return 0.25;
  if (ageYear <= 29) return 0.08;
  return 0;
}

/**
 * Compute cumulative CA decline after `declineStartAge` for `yearsPast > 0`.
 */
function computeCumulativeDecline(
  yearsPast: number,
  baseAnnualDrop: number
): number {
  if (yearsPast <= 0) return 0;
  return (
    baseAnnualDrop * yearsPast +
    0.35 * yearsPast * Math.max(0, yearsPast - 2)
  );
}

/**
 * Estimate realistic FM27 fair market value (GBP-equivalent) from current CA,
 * realistic peak CA, age, headroom reliability, and GK/outfield market discount.
 */
function estimateFairMarketValue(params: {
  age: number;
  ca: number;
  realisticPeakCa: number;
  paReachProbability: number;
  declineStartAge: number;
  isGoalkeeper: boolean;
}): number {
  const {
    age,
    ca,
    realisticPeakCa,
    paReachProbability,
    declineStartAge,
    isGoalkeeper,
  } = params;

  const probRatio = clamp(paReachProbability / 100, 0, 1);
  // Young high-upside players are priced closer to their realistic peak; older players closer to CA
  const peakWeight =
    age >= declineStartAge ? 0 : age <= 21 ? 0.65 : age <= 24 ? 0.55 : 0.35;
  const blendedCa = ca * (1 - peakWeight) + realisticPeakCa * peakWeight;

  let baseValue: number;
  if (blendedCa <= 75) {
    baseValue = 40_000 + Math.pow(Math.max(0, blendedCa - 35), 2) * 350;
  } else {
    const rawCurve =
      2_100_000 * Math.pow(Math.max(0.2, (blendedCa - 55) / 45), 3.1);
    const eliteBoost = 1 + Math.max(0, blendedCa - 145) * 0.025;
    baseValue = rawCurve * eliteBoost;
  }

  // Age resale curve
  let ageMultiplier = 1.0;
  if (age <= 20) {
    ageMultiplier = 1.1 + probRatio * 0.1;
  } else if (age <= 24) {
    ageMultiplier = 1.08 + probRatio * 0.04;
  } else if (age <= 27) {
    ageMultiplier = 1.0;
  } else if (age < declineStartAge) {
    ageMultiplier = isGoalkeeper ? 0.94 : 0.84;
  } else {
    const yearsDeclining = age - declineStartAge + 1;
    ageMultiplier = Math.max(0.08, 0.72 * Math.pow(0.75, yearsDeclining));
  }

  // Goalkeepers historically trade ~20% cheaper than outfield equivalents
  const positionMultiplier = isGoalkeeper ? 0.8 : 1.0;

  // Extra premium for reliable remaining upside
  const expectedGain = Math.max(0, realisticPeakCa - ca);
  const upsideMultiplier = 1 + Math.min(0.18, expectedGain * 0.003 * probRatio);

  const rawTotal =
    baseValue * ageMultiplier * positionMultiplier * upsideMultiplier;
  if (!Number.isFinite(rawTotal) || rawTotal <= 0) return 0;

  // Clean rounding to realistic market increments
  if (rawTotal >= 10_000_000) {
    return Math.round(rawTotal / 250_000) * 250_000;
  }
  if (rawTotal >= 1_000_000) {
    return Math.round(rawTotal / 50_000) * 50_000;
  }
  if (rawTotal >= 100_000) {
    return Math.round(rawTotal / 10_000) * 10_000;
  }
  return Math.round(rawTotal / 1_000) * 1_000;
}

const VERDICT_LABELS: Readonly<Record<MoneyballVerdict, string>> = {
  buy_now: "Mua ngay",
  watch: "Theo dõi sát",
  hold: "Giữ / Cân nhắc",
  pa_trap: "Bẫy PA ảo",
  declining: "Sắp qua đỉnh",
};

export function getVerdictBadgeStyle(
  verdict: MoneyballVerdict,
  dark: boolean
): string {
  switch (verdict) {
    case "buy_now":
      return dark
        ? "bg-emerald-500/18 text-emerald-300"
        : "bg-emerald-500/14 text-emerald-700";
    case "watch":
      return dark
        ? "bg-sky-500/18 text-sky-300"
        : "bg-sky-500/14 text-sky-700";
    case "hold":
      return dark
        ? "bg-amber-500/18 text-amber-300"
        : "bg-amber-500/15 text-amber-800";
    case "pa_trap":
      return dark
        ? "bg-rose-500/20 text-rose-300"
        : "bg-rose-500/14 text-rose-700";
    case "declining":
      return dark
        ? "bg-zinc-500/22 text-zinc-300"
        : "bg-zinc-500/15 text-zinc-700";
  }
}

export function predictPeakCa(input: PeakCaInput): PeakCaProjection {
  const safeAge = clamp(
    Number.isFinite(input.age) ? Math.round(input.age) : 22,
    14,
    48
  );
  const safeCa = clamp(
    Number.isFinite(input.ca) ? Math.round(input.ca) : 100,
    1,
    200
  );
  const effectivePa = resolveEffectivePa(input.pa, safeCa);
  const isGoalkeeper = Boolean(input.isGoalkeeper);

  const professionalism = sanitizeAttr20(input.professionalism, 11);
  const ambition = sanitizeAttr20(input.ambition, 11);
  const determination = sanitizeAttr20(input.determination, 11);
  const injuryProneness = sanitizeAttr20(input.injuryProneness, 8);
  const naturalFitness = sanitizeAttr20(input.naturalFitness, 12);
  const trainingFacilities = sanitizeAttr20(input.trainingFacilities, 14);

  const gap = Math.max(0, effectivePa - safeCa);

  // 1. Peak Age & Decline Start Age
  const gapAgeShift = gap >= 40 ? 1.0 : gap <= 8 ? -0.8 : 0;
  const proAgeShift = professionalism >= 16 ? -0.5 : professionalism <= 7 ? 0.5 : 0;
  const fitPeakShift = naturalFitness >= 15 ? 0.5 : naturalFitness <= 8 ? -0.5 : 0;

  const peakAge = isGoalkeeper
    ? clamp(Math.round(29.5 + gapAgeShift + proAgeShift + fitPeakShift), 28, 31)
    : clamp(Math.round(25.5 + gapAgeShift + proAgeShift + fitPeakShift), 24, 27);

  const rawDeclineAge = isGoalkeeper
    ? 33.0 +
      (naturalFitness - 12) * 0.35 -
      Math.max(0, injuryProneness - 12) * 0.15
    : 29.5 +
      (naturalFitness - 12) * 0.35 -
      Math.max(0, injuryProneness - 12) * 0.2;

  const declineStartAge = isGoalkeeper
    ? clamp(Math.round(rawDeclineAge), Math.max(32, peakAge + 2), 36)
    : clamp(Math.round(rawDeclineAge), Math.max(28, peakAge + 2), 33);

  // 2. Remaining effective development window
  let effectiveDevYears = 0;
  if (safeAge < declineStartAge) {
    const devStopAge = Math.min(peakAge + 2, declineStartAge - 1);
    for (let y = safeAge; y <= devStopAge; y += 1) {
      effectiveDevYears += getAnnualDevWeight(y, isGoalkeeper);
    }
  }

  // 3. Mentality, Facility & Injury capacity modifiers
  const proNorm = norm20(professionalism);
  const ambNorm = norm20(ambition);
  const detNorm = norm20(determination);

  const mentalityCapacity =
    0.45 + 0.55 * (proNorm * 0.55 + ambNorm * 0.25 + detNorm * 0.2);
  const facilitiesCapacity = 0.82 + norm20(trainingFacilities) * 0.28;
  const injuryCapacity =
    injuryProneness <= 8
      ? 1.0
      : Math.max(0.55, 1.0 - (injuryProneness - 8) * 0.038);

  const maxAnnualCaGain =
    14.5 * mentalityCapacity * facilitiesCapacity * injuryCapacity;
  const maxPhysicalGain = effectiveDevYears * maxAnnualCaGain;

  // 4. PA Reach Probability (0–100%)
  // Core weights: Professionalism 40%, Ambition 20%, Determination 15%, Age/Gap 15%
  // + Training Facilities bonus - Injury Proneness penalty
  let paReachProbability: number;
  if (gap === 0) {
    paReachProbability = 100;
  } else if (safeAge >= declineStartAge || effectiveDevYears <= 0) {
    paReachProbability = 0;
  } else {
    const requiredPace = gap / Math.max(0.25, effectiveDevYears);
    const ageGapScore = clamp(100 - Math.max(0, requiredPace - 6) * 6.5, 5, 100);

    const coreWeighted =
      proNorm * 100 * 0.4 +
      ambNorm * 100 * 0.2 +
      detNorm * 100 * 0.15 +
      ageGapScore * 0.15;

    const facilitiesBonus = (trainingFacilities - 12) * 1.25;
    const injuryAdjustment =
      injuryProneness <= 8
        ? (8 - injuryProneness) * 1.2
        : -(injuryProneness - 8) * 1.9;

    const baseOffset = 3;
    let rawProb = coreWeighted + baseOffset + facilitiesBonus + injuryAdjustment;

    // Physical time feasibility damper when remaining years cannot plausibly bridge the gap
    const timeFeasibility = clamp(maxPhysicalGain / Math.max(1, gap), 0, 1.25);
    if (timeFeasibility < 1.0) {
      rawProb *= 0.22 + 0.78 * timeFeasibility;
    }

    paReachProbability = Math.round(clamp(rawProb, 2, 98));
  }

  // 5. Realistic Peak CA (always >= safeCa and <= effectivePa)
  let realisticPeakCa: number;
  if (gap === 0 || safeAge >= declineStartAge || effectiveDevYears <= 0) {
    realisticPeakCa = safeCa;
  } else {
    const probCapture = clamp(
      0.16 + 0.84 * (paReachProbability / 100),
      0.12,
      0.99
    );
    const projectedGain = Math.min(gap * probCapture, maxPhysicalGain);
    realisticPeakCa = clamp(
      Math.round(safeCa + projectedGain),
      safeCa,
      effectivePa
    );
  }

  // 6. Development Rate Label
  let developmentRateLabel: string;
  if (
    safeAge >= declineStartAge ||
    gap === 0 ||
    (safeAge >= peakAge && realisticPeakCa - safeCa <= 2)
  ) {
    developmentRateLabel = "Đã đạt đỉnh / Qua đỉnh";
  } else if (paReachProbability >= 78 && realisticPeakCa - safeCa >= 10) {
    developmentRateLabel = "Tăng thần tốc";
  } else if (paReachProbability >= 58) {
    developmentRateLabel = "Phát triển tốt";
  } else if (paReachProbability >= 38) {
    developmentRateLabel = "Phát triển trung bình";
  } else {
    developmentRateLabel = "Chậm / Nguy cơ chững";
  }

  // 7. Estimated Fair Value
  const estimatedFairValue = estimateFairMarketValue({
    age: safeAge,
    ca: safeCa,
    realisticPeakCa,
    paReachProbability,
    declineStartAge,
    isGoalkeeper,
  });

  // 8. Moneyball Verdict & Concise Vietnamese Reason
  const askingPrice =
    typeof input.askingPrice === "number" &&
    Number.isFinite(input.askingPrice) &&
    input.askingPrice > 0
      ? input.askingPrice
      : undefined;
  const priceRatio =
    askingPrice !== undefined && estimatedFairValue > 0
      ? askingPrice / estimatedFairValue
      : undefined;

  let verdict: MoneyballVerdict;
  let verdictReason: string;

  if (
    safeAge >= declineStartAge ||
    (safeAge >= declineStartAge - 1 && gap <= 3)
  ) {
    verdict = "declining";
    verdictReason =
      safeAge >= declineStartAge
        ? `Tuổi ${safeAge} đã bước vào giai đoạn suy giảm thể chất (từ tuổi ${declineStartAge}); ưu tiên tối ưu ngắn hạn hoặc thanh lý sớm.`
        : `Sắp chạm ngưỡng tụt dốc ở tuổi ${declineStartAge} với dư địa tăng trưởng gần như đã hết.`;
  } else if (
    (gap >= 20 && paReachProbability < 38) ||
    (gap >= 15 &&
      paReachProbability < 35 &&
      (professionalism <= 8 || injuryProneness >= 15)) ||
    (gap >= 30 && realisticPeakCa <= effectivePa - 30 && paReachProbability < 45)
  ) {
    verdict = "pa_trap";
    const trapCause =
      injuryProneness >= 15 && professionalism <= 8
        ? `Chuyên nghiệp thấp (${professionalism}/20) kèm rủi ro chấn thương cao (${injuryProneness}/20)`
        : professionalism <= 8
        ? `Chuyên nghiệp quá thấp (${professionalism}/20)`
        : injuryProneness >= 15
        ? `nguy cơ chấn thương nặng (${injuryProneness}/20)`
        : `quỹ tuổi phát triển không đủ bù khoảng trống +${gap} CA`;
    verdictReason = `Trần PA ${effectivePa} mang tính ảo — ${trapCause}, đỉnh thực tế dự kiến chỉ quanh ${realisticPeakCa} CA (${paReachProbability}% chạm PA).`;
  } else if (
    (paReachProbability >= 72 && gap >= 12 && realisticPeakCa >= 145) ||
    (safeAge <= 21 &&
      paReachProbability >= 75 &&
      gap >= 10 &&
      realisticPeakCa >= 140) ||
    (priceRatio !== undefined &&
      priceRatio <= 0.78 &&
      paReachProbability >= 58 &&
      realisticPeakCa >= 135)
  ) {
    if (priceRatio !== undefined && priceRatio > 1.45) {
      verdict = "watch";
      verdictReason = `Tiềm năng đạt ${realisticPeakCa}/${effectivePa} CA (${paReachProbability}%), nhưng mức giá đang cao hơn giá trị hợp lý — nên chờ ép giá.`;
    } else {
      verdict = "buy_now";
      verdictReason =
        priceRatio !== undefined && priceRatio <= 0.78
          ? `Món hời Moneyball: giá chào thấp hơn giá trị thực, xác suất chạm PA ${paReachProbability}% với đỉnh dự kiến ${realisticPeakCa} CA.`
          : `Hồ sơ phát triển xuất sắc (${paReachProbability}% chạm PA): dự kiến vươn tới ${realisticPeakCa}/${effectivePa} CA trước tuổi ${peakAge}.`;
    }
  } else if (
    (gap >= 12 && paReachProbability >= 45) ||
    (safeAge <= 22 && realisticPeakCa >= 135 && paReachProbability >= 38)
  ) {
    verdict = "watch";
    verdictReason = `Còn dư địa +${realisticPeakCa - safeCa} CA (đỉnh dự kiến ${realisticPeakCa}/${effectivePa}, xác suất ${paReachProbability}%) — theo dõi thêm đà tiến bộ và mức giá.`;
  } else {
    verdict = "hold";
    verdictReason =
      gap <= 8
        ? `Đã tiệm cận trần năng lực (${safeCa}/${effectivePa} CA), giữ ổn định đỉnh phong độ tới tuổi ${declineStartAge}.`
        : `Đà tăng ở mức vừa phải (đỉnh thực tế ~${realisticPeakCa} CA, xác suất ${paReachProbability}%), chỉ nên đầu tư khi giá hợp lý.`;
  }

  // 9. Age-CA Projection Curve (year-by-year from Math.max(16, Math.min(age, 18)) through 36)
  const startAge = Math.max(16, Math.min(safeAge, 18));
  const endAge = Math.max(36, safeAge);

  const baseAnnualDrop = isGoalkeeper
    ? clamp(
        2.4 -
          (naturalFitness - 12) * 0.14 +
          Math.max(0, injuryProneness - 10) * 0.1,
        1.2,
        4.2
      )
    : clamp(
        3.6 -
          (naturalFitness - 12) * 0.18 +
          Math.max(0, injuryProneness - 10) * 0.14,
        1.8,
        5.8
      );

  const optPeak =
    safeAge >= declineStartAge
      ? safeCa
      : clamp(
          Math.round(
            Math.max(
              realisticPeakCa,
              realisticPeakCa + (effectivePa - realisticPeakCa) * 0.65
            )
          ),
          realisticPeakCa,
          effectivePa
        );
  const pesPeak =
    safeAge >= declineStartAge
      ? safeCa
      : clamp(
          Math.round(safeCa + (realisticPeakCa - safeCa) * 0.55),
          safeCa,
          realisticPeakCa
        );

  // Reconstructed historical peak for players already past declineStartAge
  const historicalPeakForVeteran =
    safeAge > declineStartAge
      ? clamp(
          Math.round(
            safeCa +
              computeCumulativeDecline(
                safeAge - declineStartAge,
                baseAnnualDrop
              )
          ),
          safeCa,
          effectivePa
        )
      : realisticPeakCa;

  const anchorDropAtCurrentAge =
    safeAge > declineStartAge
      ? computeCumulativeDecline(safeAge - declineStartAge, baseAnnualDrop)
      : 0;

  const curve: PeakAgeCurvePoint[] = [];

  for (let a = startAge; a <= endAge; a += 1) {
    let projected: number;
    let optimistic: number;
    let pessimistic: number;

    if (a === safeAge) {
      projected = safeCa;
      optimistic = safeCa;
      pessimistic = safeCa;
    } else if (a < safeAge) {
      // Historical trajectory leading smoothly to current CA at safeAge
      const targetPeakAge = Math.min(peakAge, safeAge);
      const targetPeakCa =
        safeAge > declineStartAge ? historicalPeakForVeteran : safeCa;

      if (a <= targetPeakAge) {
        const span = Math.max(1, targetPeakAge - startAge);
        const t = clamp((a - startAge) / span, 0, 1);
        const startHistCa = clamp(
          Math.round(targetPeakCa - span * (isGoalkeeper ? 4.5 : 5.5)),
          Math.min(targetPeakCa, 45),
          targetPeakCa
        );
        const progress = 1 - Math.pow(1 - t, 1.35);
        projected = Math.round(startHistCa + (targetPeakCa - startHistCa) * progress);
      } else if (a <= declineStartAge) {
        projected = targetPeakCa;
      } else {
        // Between declineStartAge and safeAge (veteran historical decline)
        const drop = computeCumulativeDecline(
          a - declineStartAge,
          baseAnnualDrop
        );
        projected = clamp(
          Math.round(historicalPeakForVeteran - drop),
          safeCa,
          historicalPeakForVeteran
        );
      }
      optimistic = projected;
      pessimistic = projected;
    } else {
      // Future projection (a > safeAge)
      if (a <= peakAge) {
        const span = Math.max(1, peakAge - safeAge);
        const t = clamp((a - safeAge) / span, 0, 1);
        const progress = 1 - Math.pow(1 - t, 1.55);
        const optProgress = Math.min(1, 1 - Math.pow(1 - t, 1.85));
        const pesProgress = 1 - Math.pow(1 - t, 1.25);

        projected = Math.round(safeCa + (realisticPeakCa - safeCa) * progress);
        optimistic = Math.round(safeCa + (optPeak - safeCa) * optProgress);
        pessimistic = Math.round(safeCa + (pesPeak - safeCa) * pesProgress);
      } else if (a <= declineStartAge) {
        if (safeAge >= peakAge && safeAge < declineStartAge) {
          // Late-prime residual gain finishes smoothly into plateau
          const span = Math.max(1, declineStartAge - safeAge);
          const t = clamp((a - safeAge) / span, 0, 1);
          const progress = 1 - Math.pow(1 - t, 1.6);
          projected = Math.round(safeCa + (realisticPeakCa - safeCa) * progress);
          optimistic = Math.round(safeCa + (optPeak - safeCa) * progress);
          pessimistic = Math.round(safeCa + (pesPeak - safeCa) * progress);
        } else {
          projected = realisticPeakCa;
          optimistic = optPeak;
          pessimistic = pesPeak;
        }
      } else {
        // Post-declineStartAge trajectory
        const totalDrop = computeCumulativeDecline(
          a - declineStartAge,
          baseAnnualDrop
        );
        const relativeDrop =
          safeAge > declineStartAge
            ? Math.max(0, totalDrop - anchorDropAtCurrentAge)
            : totalDrop;
        const baseAnchor = safeAge > declineStartAge ? safeCa : realisticPeakCa;
        const optAnchor = safeAge > declineStartAge ? safeCa : optPeak;
        const pesAnchor = safeAge > declineStartAge ? safeCa : pesPeak;

        projected = Math.round(baseAnchor - relativeDrop);
        optimistic = Math.round(optAnchor - relativeDrop * 0.72);
        pessimistic = Math.round(pesAnchor - relativeDrop * 1.28);
      }
    }

    projected = clamp(projected, 1, effectivePa);
    optimistic = clamp(Math.max(projected, optimistic), projected, effectivePa);
    pessimistic = clamp(Math.min(projected, pessimistic), 1, projected);

    curve.push({
      age: a,
      projectedCa: projected,
      optimisticCa: optimistic,
      pessimisticCa: pessimistic,
    });
  }

  // Enforce strict monotonicity across phases (rising to peakAge, non-increasing after declineStartAge)
  for (let i = 1; i < curve.length; i += 1) {
    const prev = curve[i - 1];
    const curr = curve[i];
    if (curr.age <= peakAge) {
      curr.projectedCa = Math.max(prev.projectedCa, curr.projectedCa);
      curr.optimisticCa = clamp(
        Math.max(prev.optimisticCa, curr.projectedCa, curr.optimisticCa),
        curr.projectedCa,
        effectivePa
      );
      curr.pessimisticCa = clamp(
        Math.max(prev.pessimisticCa, Math.min(curr.projectedCa, curr.pessimisticCa)),
        1,
        curr.projectedCa
      );
    } else if (curr.age > declineStartAge) {
      curr.projectedCa = Math.min(prev.projectedCa, curr.projectedCa);
      curr.optimisticCa = clamp(
        Math.min(prev.optimisticCa, Math.max(curr.projectedCa, curr.optimisticCa)),
        curr.projectedCa,
        effectivePa
      );
      curr.pessimisticCa = clamp(
        Math.min(prev.pessimisticCa, curr.projectedCa, curr.pessimisticCa),
        1,
        curr.projectedCa
      );
    }
  }

  // 10. Key Factors
  const keyFactors: PeakCaKeyFactor[] = [];

  if (professionalism >= 16) {
    keyFactors.push({
      label: `Chuyên nghiệp ${professionalism}/20`,
      impact: "positive",
      detail: "Kỷ luật tập luyện xuất sắc — yếu tố quan trọng nhất (40%) để chạm trần PA.",
    });
  } else if (professionalism <= 8) {
    keyFactors.push({
      label: `Chuyên nghiệp ${professionalism}/20`,
      impact: "negative",
      detail: "Thái độ tập luyện kém — nguy cơ rất cao bỏ lỡ phần lớn tiềm năng PA.",
    });
  } else {
    keyFactors.push({
      label: `Chuyên nghiệp ${professionalism}/20`,
      impact: "neutral",
      detail: "Mức chuyên nghiệp trung bình, cần môi trường tốt và thi đấu đều đặn.",
    });
  }

  if (ambition >= 15 || determination >= 15) {
    keyFactors.push({
      label: `Tham vọng ${ambition} · Quyết tâm ${determination}`,
      impact: "positive",
      detail: "Động lực cầu tiến mạnh giúp duy trì nhịp tăng chỉ số qua từng mùa.",
    });
  } else if (ambition <= 8 || determination <= 8) {
    keyFactors.push({
      label: `Tham vọng ${ambition} · Quyết tâm ${determination}`,
      impact: "negative",
      detail: "Động lực thấp làm chậm tốc độ bứt phá từ tiềm năng sang thực lực.",
    });
  }

  if (injuryProneness >= 14) {
    keyFactors.push({
      label: `Chấn thương ${injuryProneness}/20`,
      impact: "negative",
      detail: "Dễ chấn thương dài hạn, gây đứt quãng đà phát triển và mất điểm CA.",
    });
  } else if (injuryProneness <= 6) {
    keyFactors.push({
      label: `Bền bỉ (CT ${injuryProneness}/20)`,
      impact: "positive",
      detail: "Ít chấn thương giúp tích lũy số phút thi đấu tối đa mỗi mùa.",
    });
  }

  if (isGoalkeeper) {
    keyFactors.push({
      label: `Thủ môn (Đỉnh ${peakAge}–${declineStartAge}t)`,
      impact: "positive",
      detail: "Thủ môn đạt đỉnh muộn và duy trì phong độ cao lâu hơn cầu thủ ngoài.",
    });
  } else if (naturalFitness >= 15) {
    keyFactors.push({
      label: `Thể lực TN ${naturalFitness}/20`,
      impact: "positive",
      detail: `Kéo dài thời kỳ đỉnh cao tới tuổi ${declineStartAge} và làm chậm đà tụt thể chất.`,
    });
  } else if (naturalFitness <= 8) {
    keyFactors.push({
      label: `Thể lực TN ${naturalFitness}/20`,
      impact: "negative",
      detail: `Thể chất dễ suy giảm sớm từ khoảng tuổi ${declineStartAge}.`,
    });
  }

  if (trainingFacilities >= 16) {
    keyFactors.push({
      label: `Cơ sở tập ${trainingFacilities}/20`,
      impact: "positive",
      detail: "Hạ tầng huấn luyện hàng đầu giúp đẩy nhanh tốc độ tăng CA.",
    });
  } else if (trainingFacilities <= 9) {
    keyFactors.push({
      label: `Cơ sở tập ${trainingFacilities}/20`,
      impact: "negative",
      detail: "Cơ sở tập luyện hạn chế làm giảm hiệu quả phát triển cầu thủ trẻ.",
    });
  }

  if (input.pa < 0) {
    keyFactors.push({
      label: `PA động ${input.pa} → ${effectivePa}`,
      impact: "neutral",
      detail: `PA âm động được quy đổi sang mức trần kỳ vọng ${effectivePa} CA.`,
    });
  }

  return {
    effectivePa,
    realisticPeakCa,
    paReachProbability,
    peakAge,
    declineStartAge,
    developmentRateLabel,
    verdict,
    verdictLabel: VERDICT_LABELS[verdict],
    verdictReason,
    estimatedFairValue,
    curve,
    keyFactors,
  };
}
