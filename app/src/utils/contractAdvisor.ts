import type { SquadPlayer } from "../types";
import { formatMoney } from "./text";

// ---------------------------------------------------------------------------
// FM27 Contract Negotiator & UEFA FFP Amortization Advisor
// ---------------------------------------------------------------------------

export type ContractRiskLevel = "safe" | "caution" | "danger";

export interface ContractSimInput {
  /** Transfer fee upfront (0 for renewal / free agent) */
  transferFee: number;
  /** Proposed weekly wage */
  proposedWeeklyWage: number;
  /** Contract length in years (UEFA FFP caps transfer amortization at max 5 years) */
  contractYears: number;
  /** Signing-on fee paid to the player */
  signingBonus: number;
  /** Agent commission fee */
  agentFee: number;
  /** Bonus paid per appearance */
  appearanceFee: number;
  /** Expected appearances per season (default 35) */
  expectedAppsPerSeason: number;
  /** Bonus paid per goal */
  goalBonus: number;
  /** Expected goals per season (default 10) */
  expectedGoalsPerSeason: number;
  /** Existing squad weekly wages for wage pyramid & structure analysis */
  existingSquadWeeklyWages: number[];
  /** Club weekly wage budget (optional) */
  clubWeeklyWageBudget?: number;
  /** Club current weekly wage bill (optional; falls back to sum of existingSquadWeeklyWages) */
  clubCurrentWeeklyWageBill?: number;
  /** Club current bank balance (optional) */
  clubBalance?: number;
  /** Current player's weekly wage if simulating a contract renewal (subtracted from net delta) */
  currentPlayerWeeklyWage?: number;
}

export interface ContractSimResult {
  amortizationPerYear: number;
  annualBaseWage: number;
  annualUpfrontAmortized: number;
  annualVariableBonuses: number;
  totalAnnualFfpCost: number;
  totalContractCommitment: number;
  netWeeklyWageDelta: number;
  newClubWageRank: number;
  totalSquadCompared: number;
  breaksWageStructure: boolean;
  wageBudgetUtilizationAfterPct: number | null;
  riskLevel: ContractRiskLevel;
  verdictLabel: string;
  warnings: string[];
}

export const UEFA_FFP_MAX_AMORTIZATION_YEARS = 5;

function safeNonNeg(n: number | undefined | null): number {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return 0;
  return n;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

/**
 * Safely parses a SquadPlayer weekly wage (number, numeric string, or formatted
 * currency string like "£150,000 p/w", "150K", "£120.000 mỗi tuần") into a
 * non-negative numeric weekly wage.
 */
export function parsePlayerWeeklyWage(
  raw: string | number | undefined | null
): number {
  if (raw === undefined || raw === null) return 0;
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 0;
  }
  if (typeof raw !== "string") return 0;
  const trimmed = raw.replace(/\u00A0/g, " ").trim();
  if (!trimmed || trimmed === "-" || trimmed === "—") return 0;

  // Negative lookahead (?![\p{L}]) avoids misreading "mỗi tuần" / "monthly" as "M" (millions)
  const match = trimmed.match(
    /(?:^|[^\d])(-?\d[\d.,\s]*)\s*([kmb])?(?![\p{L}])/iu
  );
  if (!match) return 0;

  const rawNum = match[1].replace(/\s+/g, "").replace(/[.,]+$/, "");
  const suffix = (match[2] ?? "").toUpperCase();
  if (!rawNum || rawNum.startsWith("-")) return 0;

  let normalized = rawNum;
  const hasComma = rawNum.includes(",");
  const hasDot = rawNum.includes(".");

  if (hasComma && hasDot) {
    if (rawNum.lastIndexOf(",") > rawNum.lastIndexOf(".")) {
      normalized = rawNum.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = rawNum.replace(/,/g, "");
    }
  } else if (hasComma) {
    if (/^\d{1,3}(,\d{3})+$/.test(rawNum)) {
      normalized = rawNum.replace(/,/g, "");
    } else {
      normalized = rawNum.replace(",", ".");
    }
  } else if (hasDot) {
    if (!suffix && /^\d{1,3}(\.\d{3})+$/.test(rawNum)) {
      normalized = rawNum.replace(/\./g, "");
    } else if ((rawNum.match(/\./g) ?? []).length > 1) {
      normalized = rawNum.replace(/\./g, "");
    }
  }

  const base = Number(normalized);
  if (!Number.isFinite(base) || base <= 0) return 0;

  const mult =
    suffix === "B"
      ? 1_000_000_000
      : suffix === "M"
      ? 1_000_000
      : suffix === "K"
      ? 1_000
      : 1;

  return Math.round(base * mult);
}

/**
 * Extracts all positive weekly wages from a squad roster.
 */
export function extractSquadWeeklyWages(squad: SquadPlayer[]): number[] {
  if (!Array.isArray(squad)) return [];
  const wages: number[] = [];
  for (const p of squad) {
    const w = parsePlayerWeeklyWage(p?.wage);
    if (w > 0) wages.push(w);
  }
  return wages;
}

/**
 * Simulates the true annual UEFA FFP cost, total contract commitment, wage
 * pyramid impact, and wage-budget utilization of a proposed transfer or
 * contract renewal.
 */
export function simulateContractImpact(
  input: ContractSimInput
): ContractSimResult {
  const transferFee = safeNonNeg(input.transferFee);
  const proposedWeeklyWage = safeNonNeg(input.proposedWeeklyWage);
  const rawYears =
    typeof input.contractYears === "number" &&
    Number.isFinite(input.contractYears)
      ? input.contractYears
      : 1;
  const contractYears = Math.max(1, rawYears);
  const effectiveAmortYears = Math.min(
    UEFA_FFP_MAX_AMORTIZATION_YEARS,
    contractYears
  );

  const signingBonus = safeNonNeg(input.signingBonus);
  const agentFee = safeNonNeg(input.agentFee);
  const appearanceFee = safeNonNeg(input.appearanceFee);
  const expectedAppsPerSeason =
    typeof input.expectedAppsPerSeason === "number" &&
    Number.isFinite(input.expectedAppsPerSeason)
      ? Math.max(0, input.expectedAppsPerSeason)
      : 35;
  const goalBonus = safeNonNeg(input.goalBonus);
  const expectedGoalsPerSeason =
    typeof input.expectedGoalsPerSeason === "number" &&
    Number.isFinite(input.expectedGoalsPerSeason)
      ? Math.max(0, input.expectedGoalsPerSeason)
      : 10;
  const currentPlayerWeeklyWage = safeNonNeg(input.currentPlayerWeeklyWage);

  // Core FFP & cash commitment calculations
  const amortizationPerYear = transferFee / effectiveAmortYears;
  const annualBaseWage = proposedWeeklyWage * 52;
  const annualUpfrontAmortized = (signingBonus + agentFee) / contractYears;
  const annualVariableBonuses =
    appearanceFee * expectedAppsPerSeason +
    goalBonus * expectedGoalsPerSeason;

  const totalAnnualFfpCost =
    amortizationPerYear +
    annualBaseWage +
    annualUpfrontAmortized +
    annualVariableBonuses;

  const totalContractCommitment =
    transferFee +
    signingBonus +
    agentFee +
    (annualBaseWage + annualVariableBonuses) * contractYears;

  const netWeeklyWageDelta = proposedWeeklyWage - currentPlayerWeeklyWage;

  // Existing squad wage pyramid analysis
  const sortedExisting = (
    Array.isArray(input.existingSquadWeeklyWages)
      ? input.existingSquadWeeklyWages
      : []
  )
    .filter((w) => typeof w === "number" && Number.isFinite(w) && w > 0)
    .sort((a, b) => b - a);

  // Build peer wages (remove one occurrence of the player's old wage on renewal so they aren't double-counted)
  const peerWages = [...sortedExisting];
  if (currentPlayerWeeklyWage > 0) {
    const oldIdx = peerWages.findIndex(
      (w) => Math.abs(w - currentPlayerWeeklyWage) < 1
    );
    if (oldIdx >= 0) {
      peerWages.splice(oldIdx, 1);
    }
  }

  const newClubWageRank =
    peerWages.filter((w) => w > proposedWeeklyWage).length + 1;
  const totalSquadCompared = peerWages.length + 1;

  let maxExistingWage = 0;
  let top3AvgWage = 0;
  let breaksWageStructure = false;

  if (sortedExisting.length > 0 && proposedWeeklyWage > 0) {
    maxExistingWage = sortedExisting[0];
    const top3 = sortedExisting.slice(0, Math.min(3, sortedExisting.length));
    top3AvgWage = top3.reduce((sum, w) => sum + w, 0) / top3.length;

    const exceedsMax = proposedWeeklyWage > maxExistingWage;
    const exceedsTop3Threshold = proposedWeeklyWage > top3AvgWage * 1.25;
    breaksWageStructure = exceedsMax || exceedsTop3Threshold;
  }

  // Wage budget utilization after signing
  let wageBudgetUtilizationAfterPct: number | null = null;
  const clubWeeklyWageBudget =
    typeof input.clubWeeklyWageBudget === "number" &&
    Number.isFinite(input.clubWeeklyWageBudget) &&
    input.clubWeeklyWageBudget > 0
      ? input.clubWeeklyWageBudget
      : null;

  if (clubWeeklyWageBudget !== null) {
    const baseWeeklyBill =
      typeof input.clubCurrentWeeklyWageBill === "number" &&
      Number.isFinite(input.clubCurrentWeeklyWageBill) &&
      input.clubCurrentWeeklyWageBill >= 0
        ? input.clubCurrentWeeklyWageBill
        : sortedExisting.reduce((sum, w) => sum + w, 0);

    const projectedBill = Math.max(0, baseWeeklyBill + netWeeklyWageDelta);
    wageBudgetUtilizationAfterPct = round1(
      (projectedBill / clubWeeklyWageBudget) * 100
    );
  }

  // Warnings & Risk classification
  const warnings: string[] = [];
  const upfrontCash = transferFee + signingBonus + agentFee;
  const hasClubBalance =
    typeof input.clubBalance === "number" && Number.isFinite(input.clubBalance);
  const clubBalance = hasClubBalance ? (input.clubBalance as number) : 0;

  let hasDanger = false;
  let hasCaution = false;

  if (wageBudgetUtilizationAfterPct !== null) {
    if (wageBudgetUtilizationAfterPct > 100) {
      hasDanger = true;
      warnings.push(
        `Vượt trần quỹ lương CLB (${wageBudgetUtilizationAfterPct.toFixed(1)}% quỹ lương sau khi ký)`
      );
    } else if (wageBudgetUtilizationAfterPct >= 90) {
      hasCaution = true;
      warnings.push(
        `Quỹ lương tiệm cận trần (${wageBudgetUtilizationAfterPct.toFixed(1)}%), dư địa xoay trở rất hẹp`
      );
    }
  }

  if (breaksWageStructure) {
    if (proposedWeeklyWage > maxExistingWage) {
      hasDanger = true;
      warnings.push(
        `Phá trần lương CLB — vượt mức cao nhất hiện tại (${formatMoney(maxExistingWage)}/w), dễ kéo theo yêu cầu tăng lương dây chuyền`
      );
    } else {
      hasCaution = true;
      warnings.push(
        `Phá cấu trúc lương — vượt >125% trung bình Top 3 lương cao nhất (${formatMoney(top3AvgWage)}/w)`
      );
    }
  }

  if (hasClubBalance) {
    if (clubBalance < 0 && totalAnnualFfpCost > 0) {
      hasDanger = true;
      warnings.push(
        "CLB đang âm số dư ngân hàng — thương vụ tạo áp lực lớn lên FFP"
      );
    } else if (upfrontCash > 0 && upfrontCash > clubBalance) {
      hasDanger = true;
      warnings.push(
        "Chi phí trả trước (Phí CN + Thưởng ký + Đại diện) vượt số dư ngân hàng hiện tại"
      );
    } else if (upfrontCash > 0 && clubBalance > 0 && upfrontCash > clubBalance * 0.65) {
      hasCaution = true;
      warnings.push(
        `Chi phí trả trước chiếm ${Math.round((upfrontCash / clubBalance) * 100)}% số dư ngân hàng`
      );
    }
  }

  if (rawYears > UEFA_FFP_MAX_AMORTIZATION_YEARS && transferFee > 0) {
    hasCaution = true;
    warnings.push(
      `Quy tắc UEFA FFP giới hạn khấu hao phí chuyển nhượng tối đa ${UEFA_FFP_MAX_AMORTIZATION_YEARS} năm (dù HĐ dài ${rawYears} năm)`
    );
  }

  if (
    annualVariableBonuses > 0 &&
    annualBaseWage > 0 &&
    annualVariableBonuses / annualBaseWage >= 0.35
  ) {
    hasCaution = true;
    warnings.push(
      `Thưởng biến đổi chiếm ${Math.round((annualVariableBonuses / annualBaseWage) * 100)}% lương cơ bản — cân nhắc cắt giảm thưởng ra sân/bàn thắng`
    );
  }

  const riskLevel: ContractRiskLevel = hasDanger
    ? "danger"
    : hasCaution
    ? "caution"
    : "safe";

  let verdictLabel: string;
  if (riskLevel === "danger") {
    if (
      wageBudgetUtilizationAfterPct !== null &&
      wageBudgetUtilizationAfterPct > 100
    ) {
      verdictLabel = "Rủi ro cao — Vượt trần quỹ lương & áp lực FFP";
    } else if (breaksWageStructure) {
      verdictLabel = "Rủi ro cao — Phá vỡ cấu trúc lương CLB";
    } else {
      verdictLabel = "Rủi ro cao — Gánh nặng lớn lên ngân quỹ & FFP";
    }
  } else if (riskLevel === "caution") {
    verdictLabel = "Cần cân nhắc — Áp lực quỹ lương / điều khoản hợp đồng";
  } else {
    verdictLabel = "An toàn — Cân đối tài chính & chuẩn FFP";
  }

  return {
    amortizationPerYear,
    annualBaseWage,
    annualUpfrontAmortized,
    annualVariableBonuses,
    totalAnnualFfpCost,
    totalContractCommitment,
    netWeeklyWageDelta,
    newClubWageRank,
    totalSquadCompared,
    breaksWageStructure,
    wageBudgetUtilizationAfterPct,
    riskLevel,
    verdictLabel,
    warnings,
  };
}
