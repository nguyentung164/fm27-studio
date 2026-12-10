import { describe, expect, it } from "vitest";
import type { SquadPlayer } from "../../types";
import {
  extractSquadWeeklyWages,
  parsePlayerWeeklyWage,
  simulateContractImpact,
  type ContractSimInput,
} from "../contractAdvisor";

function baseInput(overrides: Partial<ContractSimInput> = {}): ContractSimInput {
  return {
    transferFee: 40_000_000,
    proposedWeeklyWage: 100_000,
    contractYears: 4,
    signingBonus: 2_000_000,
    agentFee: 2_000_000,
    appearanceFee: 10_000,
    expectedAppsPerSeason: 35,
    goalBonus: 5_000,
    expectedGoalsPerSeason: 10,
    existingSquadWeeklyWages: [200_000, 180_000, 160_000, 120_000, 80_000],
    clubWeeklyWageBudget: 1_500_000,
    clubCurrentWeeklyWageBill: 740_000,
    clubBalance: 120_000_000,
    ...overrides,
  };
}

describe("contractAdvisor — Contract & UEFA FFP Amortization Simulator", () => {
  it("computes exact annual FFP cost, component breakdown, and total contract commitment", () => {
    const res = simulateContractImpact(baseInput());

    // Amortization: 40M / 4 = 10M
    expect(res.amortizationPerYear).toBe(10_000_000);
    // Annual base wage: 100k * 52 = 5.2M
    expect(res.annualBaseWage).toBe(5_200_000);
    // Upfront amortized: (2M + 2M) / 4 = 1M
    expect(res.annualUpfrontAmortized).toBe(1_000_000);
    // Variable bonuses: 10k*35 + 5k*10 = 400k
    expect(res.annualVariableBonuses).toBe(400_000);
    // Total Annual FFP: 10M + 5.2M + 1M + 0.4M = 16.6M
    expect(res.totalAnnualFfpCost).toBe(16_600_000);
    // Total 4-year commitment: 40M + 4M + (5.2M + 0.4M)*4 = 66.4M
    expect(res.totalContractCommitment).toBe(66_400_000);
    expect(res.netWeeklyWageDelta).toBe(100_000);
    expect(res.riskLevel).toBe("safe");
    expect(res.breaksWageStructure).toBe(false);
  });

  it("enforces the UEFA FFP maximum 5-year amortization cap even on 7-year or 8-year deals", () => {
    const res = simulateContractImpact(
      baseInput({
        transferFee: 100_000_000,
        contractYears: 8,
        signingBonus: 8_000_000,
        agentFee: 0,
        appearanceFee: 0,
        goalBonus: 0,
        clubBalance: 300_000_000,
      })
    );

    // Must amortize 100M over max 5 years (= 20M/yr), NOT 8 years (= 12.5M/yr)
    expect(res.amortizationPerYear).toBe(20_000_000);
    // Upfront amortized across contract years: 8M / 8 = 1M
    expect(res.annualUpfrontAmortized).toBe(1_000_000);
    // Total commitment reflects full 8-year wages + fees: 100M + 8M + (5.2M * 8) = 149.6M
    expect(res.totalContractCommitment).toBe(149_600_000);
    expect(res.warnings.some((w) => w.includes("5 năm"))).toBe(true);
    expect(res.riskLevel).toBe("caution");
  });

  it("subtracts currentPlayerWeeklyWage on renewals for net delta and avoids double-counting rank", () => {
    const res = simulateContractImpact(
      baseInput({
        transferFee: 0,
        signingBonus: 1_000_000,
        agentFee: 500_000,
        currentPlayerWeeklyWage: 120_000,
        proposedWeeklyWage: 150_000,
        existingSquadWeeklyWages: [200_000, 180_000, 160_000, 120_000, 80_000],
        clubWeeklyWageBudget: 1_000_000,
        clubCurrentWeeklyWageBill: 740_000,
      })
    );

    expect(res.amortizationPerYear).toBe(0);
    // Net weekly increase is only +30k (150k - 120k), not +150k
    expect(res.netWeeklyWageDelta).toBe(30_000);
    // Projected wage bill = 740k + 30k = 770k / 1,000k = 77.0%
    expect(res.wageBudgetUtilizationAfterPct).toBe(77);
    // Peers after removing player's old 120k: [200k, 180k, 160k, 80k] -> 3 higher => rank #4 of 5
    expect(res.newClubWageRank).toBe(4);
    expect(res.totalSquadCompared).toBe(5);
    expect(res.breaksWageStructure).toBe(false);
    expect(res.riskLevel).toBe("safe");
  });

  it("detects wage structure break when proposed wage exceeds the club's highest earner", () => {
    const res = simulateContractImpact(
      baseInput({
        proposedWeeklyWage: 250_000,
        existingSquadWeeklyWages: [200_000, 180_000, 160_000, 120_000],
        clubWeeklyWageBudget: 2_000_000,
      })
    );

    expect(res.newClubWageRank).toBe(1);
    expect(res.totalSquadCompared).toBe(5);
    expect(res.breaksWageStructure).toBe(true);
    expect(res.riskLevel).toBe("danger");
    expect(res.warnings.some((w) => /phá trần lương/i.test(w))).toBe(true);
  });

  it("detects wage structure break when proposed wage exceeds 1.25x of Top-3 average even below max earner", () => {
    // Top 3 = [260k, 100k, 90k] -> avg = 150k -> 1.25x = 187.5k
    // Proposed = 210k (< 260k max, but > 187.5k threshold!)
    const res = simulateContractImpact(
      baseInput({
        transferFee: 0,
        proposedWeeklyWage: 210_000,
        existingSquadWeeklyWages: [260_000, 100_000, 90_000, 60_000],
        clubWeeklyWageBudget: 2_000_000,
        clubCurrentWeeklyWageBill: 510_000,
      })
    );

    expect(res.newClubWageRank).toBe(2);
    expect(res.breaksWageStructure).toBe(true);
    expect(res.riskLevel).toBe("caution");
    expect(res.warnings.some((w) => w.includes("125%"))).toBe(true);
  });

  it("flags danger when projected wage bill exceeds 100% of club weekly wage budget", () => {
    const res = simulateContractImpact(
      baseInput({
        transferFee: 0,
        proposedWeeklyWage: 120_000,
        existingSquadWeeklyWages: [200_000, 180_000, 160_000],
        clubWeeklyWageBudget: 950_000,
        clubCurrentWeeklyWageBill: 900_000,
      })
    );

    // Projected = 1,020,000 / 950,000 = 107.4%
    expect(res.wageBudgetUtilizationAfterPct).toBe(107.4);
    expect(res.riskLevel).toBe("danger");
    expect(res.warnings.some((w) => w.includes("Vượt trần quỹ lương"))).toBe(true);
  });

  it("flags caution when wage budget utilization lands between 90% and 100%", () => {
    const res = simulateContractImpact(
      baseInput({
        transferFee: 0,
        proposedWeeklyWage: 80_000,
        signingBonus: 0,
        agentFee: 0,
        appearanceFee: 0,
        goalBonus: 0,
        existingSquadWeeklyWages: [200_000, 180_000, 160_000],
        clubWeeklyWageBudget: 1_000_000,
        clubCurrentWeeklyWageBill: 850_000,
      })
    );

    // Projected = 930k / 1,000k = 93.0%
    expect(res.wageBudgetUtilizationAfterPct).toBe(93);
    expect(res.riskLevel).toBe("caution");
  });

  it("flags danger when upfront cash exceeds club balance or balance is negative", () => {
    const cashCrunch = simulateContractImpact(
      baseInput({
        transferFee: 50_000_000,
        signingBonus: 5_000_000,
        agentFee: 3_000_000,
        clubBalance: 40_000_000,
      })
    );
    expect(cashCrunch.riskLevel).toBe("danger");
    expect(
      cashCrunch.warnings.some((w) => w.includes("vượt số dư ngân hàng"))
    ).toBe(true);

    const negativeBalance = simulateContractImpact(
      baseInput({
        transferFee: 0,
        signingBonus: 0,
        agentFee: 0,
        clubBalance: -15_000_000,
      })
    );
    expect(negativeBalance.riskLevel).toBe("danger");
    expect(
      negativeBalance.warnings.some((w) => w.includes("âm số dư ngân hàng"))
    ).toBe(true);
  });

  it("returns null wageBudgetUtilizationAfterPct when club budget is omitted and handles empty squad wages", () => {
    const res = simulateContractImpact({
      transferFee: 0,
      proposedWeeklyWage: 50_000,
      contractYears: 0, // clamped to 1
      signingBonus: 0,
      agentFee: 0,
      appearanceFee: 0,
      expectedAppsPerSeason: 35,
      goalBonus: 0,
      expectedGoalsPerSeason: 10,
      existingSquadWeeklyWages: [],
    });

    expect(res.wageBudgetUtilizationAfterPct).toBeNull();
    expect(res.newClubWageRank).toBe(1);
    expect(res.totalSquadCompared).toBe(1);
    expect(res.breaksWageStructure).toBe(false);
    expect(res.annualBaseWage).toBe(2_600_000);
    expect(res.riskLevel).toBe("safe");
  });

  it("parses formatted Vietnamese and English SquadPlayer weekly wages safely without misreading 'mỗi tuần' as Millions", () => {
    expect(parsePlayerWeeklyWage(150_000)).toBe(150_000);
    expect(parsePlayerWeeklyWage("£150,000 p/w")).toBe(150_000);
    expect(parsePlayerWeeklyWage("€120.000 mỗi tuần")).toBe(120_000);
    expect(parsePlayerWeeklyWage("85K/w")).toBe(85_000);
    expect(parsePlayerWeeklyWage("£1.2M")).toBe(1_200_000);
    expect(parsePlayerWeeklyWage("—")).toBe(0);

    const mockSquad = [
      { wage: "£200,000 mỗi tuần" },
      { wage: 95_000 },
      { wage: "—" },
    ] as SquadPlayer[];
    expect(extractSquadWeeklyWages(mockSquad)).toEqual([200_000, 95_000]);
  });
});
