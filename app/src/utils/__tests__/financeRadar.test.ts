import { describe, it, expect } from "vitest";
import {
  buildFallbackFinancesFromSquad,
  computeClauseCashoutAdvice,
  computeExpiringWageRelief,
  computeFinanceHealth,
  computeMonthsLeft,
  computeWageTiers,
  formatCurrencyCompact,
  parseMoneyAmount,
  parseValueRangeMax,
  type FinanceSummary,
  type TransferClauseItem,
  type WageRosterItem,
  type WageTierKey,
} from "../financeRadar";
import type { ClubSummary, SquadPlayer } from "../../types";

function makeWagePlayer(
  overrides: Partial<WageRosterItem> &
    Pick<WageRosterItem, "refKey" | "uid" | "name" | "weeklyWage">
): WageRosterItem {
  const weeklyWage = overrides.weeklyWage;
  return {
    age: 26,
    position: "MC",
    ca: 150,
    pa: 160,
    annualWage: weeklyWage * 52,
    contractExpiry: "2029-06-30",
    monthsLeft: 36,
    valueRange: "£30M - £40M",
    estimatedValueMax: 40_000_000,
    tier: "core",
    ...overrides,
  };
}

function makeSummary(overrides: Partial<FinanceSummary> = {}): FinanceSummary {
  return {
    balance: 80_000_000,
    transferBudget: 50_000_000,
    wageBudget: 2_500_000,
    weeklyWageBill: 1_800_000,
    annualWageBill: 1_800_000 * 52,
    wageBudgetRemaining: 700_000,
    transferRevenuePct: 80,
    netDebt: 0,
    ffpStatus: "Đạt chuẩn FFP / PSR",
    ffpMargin: 35_000_000,
    projectedBalance: 95_000_000,
    currencySymbol: "£",
    ...overrides,
  };
}

describe("financeRadar — money parsing, formatting & date helpers", () => {
  it("parses money amounts, value ranges, compact currency, and months left", () => {
    expect(parseMoneyAmount("£150K/w")).toBe(150_000);
    expect(parseMoneyAmount("€12.5M")).toBe(12_500_000);
    expect(parseMoneyAmount("-£4.2M")).toBe(-4_200_000);
    expect(parseMoneyAmount("Not for sale")).toBe(0);

    expect(parseValueRangeMax("£18M - £24.5M")).toBe(24_500_000);
    expect(parseValueRangeMax("Không bán")).toBe(0);

    expect(formatCurrencyCompact(1_250_000_000, "£")).toBe("£1.25B");
    expect(formatCurrencyCompact(42_500_000, "£")).toBe("£42.5M");
    expect(formatCurrencyCompact(185_000, "£", "/w")).toBe("£185K/w");

    expect(computeMonthsLeft("2027-06-30", "2026-12-30")).toBe(6);
    expect(computeMonthsLeft("30 Jun 2028", "2026-06-30")).toBe(24);
    expect(computeMonthsLeft("", "2026-06-30")).toBe(-1);
  });
});

describe("financeRadar — wage pyramid tiers & anomaly detection", () => {
  it("classifies superstar/core/rotation/youth tiers via fallback builder and sums sharePct to 100%", () => {
    const squad: SquadPlayer[] = [
      {
        refKey: "s1",
        uid: 1,
        name: "Superstar #1",
        sortName: "S1",
        ca: 175,
        pa: 180,
        height: 182,
        squadNumber: 10,
        position: "AMC",
        age: 27,
        wage: "£300K/w",
        contractExpiry: "2029-06-30",
      },
      {
        refKey: "c1",
        uid: 2,
        name: "Core Starter",
        sortName: "C1",
        ca: 158,
        pa: 162,
        height: 184,
        squadNumber: 6,
        position: "DC",
        age: 26,
        wage: "£120K/w",
        contractExpiry: "2028-06-30",
      },
      {
        refKey: "r1",
        uid: 3,
        name: "Rotation Mid",
        sortName: "R1",
        ca: 142,
        pa: 148,
        height: 179,
        squadNumber: 14,
        position: "MC",
        age: 25,
        wage: "£45K/w",
        contractExpiry: "2027-06-30",
      },
      {
        refKey: "y1",
        uid: 4,
        name: "Academy Youth",
        sortName: "Y1",
        ca: 120,
        pa: 168,
        height: 176,
        squadNumber: 42,
        position: "ST",
        age: 18,
        wage: "£8K/w",
        contractExpiry: "2029-06-30",
      },
    ];
    const club: ClubSummary = {
      name: "Arsenal",
      uid: 602,
      reputation: 8800,
      balance: 90_000_000,
      transferBudget: 60_000_000,
      wageBudget: 700_000,
      remainingWageText: "£227K/w",
    };

    const fallback = buildFallbackFinancesFromSquad(squad, club, "2026-06-30");
    const byKey = new Map(fallback.wageRoster.map((p) => [p.refKey, p]));
    expect(byKey.get("s1")?.tier).toBe("superstar");
    expect(byKey.get("c1")?.tier).toBe("core");
    expect(byKey.get("r1")?.tier).toBe("rotation");
    expect(byKey.get("y1")?.tier).toBe("youth");

    const analysis = computeWageTiers(fallback.wageRoster);
    expect(analysis.tiers.map((t) => t.tier)).toEqual([
      "superstar",
      "core",
      "rotation",
      "youth",
    ]);
    const shareSum = analysis.tiers.reduce((acc, t) => acc + t.sharePct, 0);
    expect(shareSum).toBeCloseTo(100, 5);
    expect(analysis.totalWeekly).toBe(473_000);
    expect(analysis.totalAnnual).toBe(473_000 * 52);

    // Auto-classification when incoming roster lacks tier labels
    const untiered = fallback.wageRoster.map((p) => ({
      ...p,
      tier: "" as WageTierKey,
    }));
    const reclassified = computeWageTiers(untiered);
    expect(reclassified.tiers.find((t) => t.tier === "superstar")?.count).toBe(1);
    expect(reclassified.tiers.find((t) => t.tier === "youth")?.count).toBe(1);
  });

  it("detects burden, bargain, and expiring_high wage anomalies accurately", () => {
    const roster: WageRosterItem[] = [
      // Burden: high wage (£200k) + low CA (136) + age 33
      makeWagePlayer({
        refKey: "p_burden",
        uid: 1,
        name: "Overpaid Veteran",
        age: 33,
        ca: 136,
        weeklyWage: 200_000,
        tier: "superstar",
        monthsLeft: 24,
      }),
      // Bargain: young (20) + high CA (152) + low wage (£25k) + expiring soon (18m)
      makeWagePlayer({
        refKey: "p_bargain",
        uid: 2,
        name: "Underpaid Wonderkid",
        age: 20,
        ca: 152,
        pa: 180,
        weeklyWage: 25_000,
        tier: "rotation",
        monthsLeft: 18,
      }),
      // Expiring high earner: solid CA (158), age 27, £110k/w (>= avg wage), only 8 months left
      makeWagePlayer({
        refKey: "p_expiring",
        uid: 3,
        name: "Expiring Core",
        age: 27,
        ca: 158,
        weeklyWage: 110_000,
        tier: "core",
        monthsLeft: 8,
      }),
      // Normal healthy contract: no anomaly
      makeWagePlayer({
        refKey: "p_normal",
        uid: 4,
        name: "Balanced Starter",
        age: 26,
        ca: 156,
        weeklyWage: 80_000,
        tier: "core",
        monthsLeft: 36,
      }),
    ];

    const analysis = computeWageTiers(roster);

    expect(analysis.anomalyByRefKey["p_burden"]?.kind).toBe("burden");
    expect(analysis.anomalyByRefKey["p_burden"]?.severity).toBe("high");

    expect(analysis.anomalyByRefKey["p_bargain"]?.kind).toBe("bargain");
    expect(analysis.anomalyByRefKey["p_bargain"]?.severity).toBe("positive");
    expect(analysis.anomalyByRefKey["p_bargain"]?.badge).toContain("Gia hạn gấp");

    expect(analysis.anomalyByRefKey["p_expiring"]?.kind).toBe("expiring_high");
    expect(analysis.anomalyByRefKey["p_expiring"]?.severity).toBe("medium");

    expect(analysis.anomalyByRefKey["p_normal"]).toBeUndefined();
  });

  it("computes expiring wage relief across 6, 12, and 24 month horizons", () => {
    const roster: WageRosterItem[] = [
      makeWagePlayer({ refKey: "m4", uid: 1, name: "4m Left", weeklyWage: 100_000, monthsLeft: 4 }),
      makeWagePlayer({ refKey: "m10", uid: 2, name: "10m Left", weeklyWage: 80_000, monthsLeft: 10 }),
      makeWagePlayer({ refKey: "m20", uid: 3, name: "20m Left", weeklyWage: 60_000, monthsLeft: 20 }),
      makeWagePlayer({ refKey: "m36", uid: 4, name: "36m Left", weeklyWage: 160_000, monthsLeft: 36 }),
      makeWagePlayer({ refKey: "unk", uid: 5, name: "Unknown", weeklyWage: 100_000, monthsLeft: -1 }),
    ];

    const relief = computeExpiringWageRelief(roster);
    expect(relief.totalRosterCount).toBe(5);
    expect(relief.knownContractCount).toBe(4);

    const [h6, h12, h24] = relief.horizons;
    expect(h6.months).toBe(6);
    expect(h6.playerCount).toBe(1);
    expect(h6.weeklySavings).toBe(100_000);
    expect(h6.annualSavings).toBe(100_000 * 52);
    expect(h6.shareOfWageBillPct).toBeCloseTo(20, 5);

    expect(h12.months).toBe(12);
    expect(h12.playerCount).toBe(2);
    expect(h12.weeklySavings).toBe(180_000);

    expect(h24.months).toBe(24);
    expect(h24.playerCount).toBe(3);
    expect(h24.weeklySavings).toBe(240_000);
    expect(h24.shareOfWageBillPct).toBeCloseTo(48, 5);
  });
});

describe("financeRadar — transfer clause advisor & finance health grade", () => {
  it("advises cashout, hold, monitor, and liability across incoming and outgoing clauses", () => {
    const clauses: TransferClauseItem[] = [
      {
        id: "c_cashout",
        playerName: "Ex-Youth Star",
        playerRefKey: "p1",
        otherClub: "Brighton",
        clauseType: "Percentage of Next Sale",
        percentage: 20,
        amount: 10_000_000,
        buyoutValue: 7_500_000,
        direction: "incoming",
        expiryDate: "2029-06-30",
        notes: "20% sell-on",
      },
      {
        id: "c_hold",
        playerName: "Rising Striker",
        playerRefKey: "p2",
        otherClub: "Bologna",
        clauseType: "Percentage of Profit",
        percentage: 25,
        amount: 12_000_000,
        buyoutValue: 1_500_000,
        direction: "incoming",
        expiryDate: "2029-06-30",
        notes: "",
      },
      {
        id: "c_buyback",
        playerName: "Academy Grad",
        playerRefKey: "p3",
        otherClub: "Girona",
        clauseType: "Buy-Back Clause",
        percentage: 0,
        amount: 15_000_000,
        buyoutValue: 0,
        direction: "incoming",
        expiryDate: "2028-06-30",
        notes: "Buy-back option",
      },
      {
        id: "c_out_high",
        playerName: "Big Signing",
        playerRefKey: "p4",
        otherClub: "Benfica",
        clauseType: "Next Sale Percentage",
        percentage: 20,
        amount: 8_000_000,
        buyoutValue: 0,
        direction: "outgoing",
        expiryDate: "2030-06-30",
        notes: "20% sell-on owed",
      },
      {
        id: "c_out_low",
        playerName: "Squad Player",
        playerRefKey: "p5",
        otherClub: "Leeds",
        clauseType: "Appearance Add-on",
        percentage: 0,
        amount: 500_000,
        buyoutValue: 0,
        direction: "outgoing",
        expiryDate: "2028-06-30",
        notes: "",
      },
    ];

    const portfolio = computeClauseCashoutAdvice(clauses);
    expect(portfolio.incoming).toHaveLength(3);
    expect(portfolio.outgoing).toHaveLength(2);
    expect(portfolio.cashoutCount).toBe(1);
    expect(portfolio.holdCount).toBe(1);
    expect(portfolio.highLiabilityCount).toBe(1);
    expect(portfolio.totalIncomingPotential).toBe(37_000_000);
    expect(portfolio.totalBuyoutAvailable).toBe(9_000_000);
    expect(portfolio.totalOutgoingLiability).toBe(8_500_000);

    const cashoutItem = portfolio.incoming.find((i) => i.clause.id === "c_cashout");
    expect(cashoutItem?.action).toBe("cashout");
    expect(cashoutItem?.isSellOn).toBe(true);

    const holdItem = portfolio.incoming.find((i) => i.clause.id === "c_hold");
    expect(holdItem?.action).toBe("hold");
    expect(holdItem?.isSellOn).toBe(true);

    const buybackItem = portfolio.incoming.find((i) => i.clause.id === "c_buyback");
    expect(buybackItem?.action).toBe("monitor");
    expect(buybackItem?.isBuyBack).toBe(true);

    expect(portfolio.outgoing[0].clause.id).toBe("c_out_high");
    expect(portfolio.outgoing[0].action).toBe("liability");
    expect(portfolio.outgoing[0].priority).toBe("high");
  });

  it("assigns finance health grades spanning A+ down to D based on balance, wages, burdens, and FFP", () => {
    const eliteRoster: WageRosterItem[] = [
      makeWagePlayer({ refKey: "b1", uid: 1, name: "Bargain 1", age: 20, ca: 150, weeklyWage: 25_000, tier: "rotation" }),
      makeWagePlayer({ refKey: "b2", uid: 2, name: "Bargain 2", age: 21, ca: 148, weeklyWage: 30_000, tier: "rotation" }),
      makeWagePlayer({ refKey: "c1", uid: 3, name: "Core 1", age: 26, ca: 162, weeklyWage: 90_000, tier: "core" }),
    ];
    const eliteHealth = computeFinanceHealth(
      makeSummary({
        balance: 150_000_000,
        wageBudget: 2_000_000,
        weeklyWageBill: 1_200_000,
        ffpStatus: "Đạt chuẩn FFP",
        ffpMargin: 60_000_000,
      }),
      eliteRoster
    );
    expect(eliteHealth.grade).toBe("A+");
    expect(eliteHealth.score).toBeGreaterThanOrEqual(90);
    expect(eliteHealth.ffpRisk).toBe("safe");
    expect(eliteHealth.bargainCount).toBe(2);

    const crisisRoster: WageRosterItem[] = Array.from({ length: 12 }, (_, idx) =>
      makeWagePlayer({
        refKey: `cr_${idx}`,
        uid: 100 + idx,
        name: `Player ${idx}`,
        age: idx < 4 ? 33 : 24,
        ca: idx < 4 ? 135 : 140,
        weeklyWage: idx < 4 ? 220_000 : 25_000,
        tier: idx < 4 ? "superstar" : "youth",
      })
    );
    const crisisHealth = computeFinanceHealth(
      makeSummary({
        balance: -45_000_000,
        wageBudget: 900_000,
        weeklyWageBill: 1_080_000,
        ffpStatus: "FFP Breach Warning",
        ffpMargin: -18_000_000,
        projectedBalance: -60_000_000,
      }),
      crisisRoster
    );
    expect(crisisHealth.grade).toBe("D");
    expect(crisisHealth.score).toBeLessThan(42);
    expect(crisisHealth.ffpRisk).toBe("danger");
    expect(crisisHealth.burdenCount).toBe(4);
    expect(crisisHealth.recommendations.some((r) => r.id === "negative-balance")).toBe(true);
    expect(crisisHealth.recommendations.some((r) => r.id === "over-wage-budget")).toBe(true);
    expect(crisisHealth.recommendations.some((r) => r.id === "ffp-danger")).toBe(true);
    expect(crisisHealth.recommendations.some((r) => r.id === "top-heavy-pyramid")).toBe(true);

    // Mid-range club (near wage cap, FFP watch, low runway) -> B or C
    const midHealth = computeFinanceHealth(
      makeSummary({
        balance: 5_000_000,
        wageBudget: 1_000_000,
        weeklyWageBill: 980_000,
        ffpStatus: "Needs watch",
        ffpMargin: -2_000_000,
        projectedBalance: -3_000_000,
      }),
      [makeWagePlayer({ refKey: "m1", uid: 50, name: "Mid", age: 26, ca: 150, weeklyWage: 80_000, tier: "core" })]
    );
    expect(["B", "C"]).toContain(midHealth.grade);
    expect(midHealth.ffpRisk).toBe("watch");
  });
});
