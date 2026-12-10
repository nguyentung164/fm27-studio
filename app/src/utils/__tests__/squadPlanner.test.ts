import { describe, expect, it } from "vitest";
import type { ScanItem, SquadPlayer } from "../../types";
import {
  buildThreeSeasonPlan,
  classifyPlannerLine,
  estimateHomeGrownStatus,
  formatPlannerWage,
  parseContractExpiryYear,
  parseWeeklyWageAmount,
} from "../squadPlanner";

function makeSquadPlayer(
  overrides: Partial<SquadPlayer> & Pick<SquadPlayer, "uid" | "name">
): SquadPlayer {
  return {
    refKey: `p_${overrides.uid}`,
    sortName: overrides.name,
    ca: 150,
    pa: 165,
    height: 181,
    squadNumber: 8,
    position: "MC",
    age: 24,
    nationality: "England",
    wage: 80_000,
    contractExpiry: "2029-06-30",
    isGoalkeeper: false,
    isLoanIn: false,
    isNewgen: false,
    ...overrides,
  };
}

function makeShortlistItem(
  overrides: Partial<ScanItem> & Pick<ScanItem, "uid" | "name">
): ScanItem {
  return {
    index: overrides.uid,
    kind: "player",
    refKey: `p_${overrides.uid}`,
    ca: 165,
    pa: 180,
    age: 21,
    position: "ST (C)",
    nationality: "France",
    clubName: "Olympique Lyon",
    wage: "£110K/w",
    contractExpiry: "2027-06-30",
    isNewgen: false,
    ...overrides,
  };
}

describe("squadPlanner — position classification, expiry parser & Home-Grown heuristic", () => {
  it("classifies English, FM composite, and Vietnamese positions into GK / DEF / MID / ATT", () => {
    expect(classifyPlannerLine("GK")).toBe("GK");
    expect(classifyPlannerLine("Thủ môn")).toBe("GK");
    expect(classifyPlannerLine("MC", true)).toBe("GK");

    expect(classifyPlannerLine("D (C)")).toBe("DEF");
    expect(classifyPlannerLine("D/WB (RL)")).toBe("DEF");
    expect(classifyPlannerLine("Trung vệ")).toBe("DEF");
    expect(classifyPlannerLine("Hậu vệ trái")).toBe("DEF");

    expect(classifyPlannerLine("DM, M (C)")).toBe("MID");
    expect(classifyPlannerLine("AM (C)")).toBe("MID");
    expect(classifyPlannerLine("Tiền vệ trung tâm")).toBe("MID");

    expect(classifyPlannerLine("ST (C)")).toBe("ATT");
    expect(classifyPlannerLine("CF")).toBe("ATT");
    expect(classifyPlannerLine("LW")).toBe("ATT");
    expect(classifyPlannerLine("Tiền đạo")).toBe("ATT");

    expect(classifyPlannerLine("")).toBe("MID");
  });

  it("parses diverse FM27 contract expiry formats cleanly", () => {
    expect(parseContractExpiryYear("2028-06-30")).toBe(2028);
    expect(parseContractExpiryYear("30/06/2027")).toBe(2027);
    expect(parseContractExpiryYear("30/6/2027")).toBe(2027);
    expect(parseContractExpiryYear("Jun 2028")).toBe(2028);
    expect(parseContractExpiryYear("30 June 2029")).toBe(2029);
    expect(parseContractExpiryYear("Th6 2028")).toBe(2028);
    expect(parseContractExpiryYear("06/2030")).toBe(2030);
    expect(parseContractExpiryYear("2031")).toBe(2031);

    expect(parseContractExpiryYear("")).toBeNull();
    expect(parseContractExpiryYear("—")).toBeNull();
    expect(parseContractExpiryYear("Rolling")).toBeNull();
    expect(parseContractExpiryYear("Hàng tháng")).toBeNull();
    expect(parseContractExpiryYear("1900-01-01")).toBeNull();
  });

  it("estimates Home-Grown status using domestic nation aliases and young academy newgens", () => {
    expect(
      estimateHomeGrownStatus({ nationality: "England", age: 26 }, "Anh")
    ).toBe("hg_likely");
    expect(
      estimateHomeGrownStatus(
        { nationality: "Nigeria / England", age: 24 },
        "England"
      )
    ).toBe("hg_likely");
    // Young academy newgen (<= 21) tagged as likely HG even with foreign passport
    expect(
      estimateHomeGrownStatus(
        { nationality: "Brazil", age: 18, isNewgen: true },
        "England"
      )
    ).toBe("hg_likely");
    // Senior foreign player
    expect(
      estimateHomeGrownStatus({ nationality: "Spain", age: 25 }, "England")
    ).toBe("foreign");
    // Missing clubNation or nationality => unknown
    expect(estimateHomeGrownStatus({ nationality: "Spain", age: 25 }, "")).toBe(
      "unknown"
    );
    expect(estimateHomeGrownStatus({ age: 25 }, "England")).toBe("unknown");
  });

  it("parses and formats weekly, monthly, and yearly wages cleanly", () => {
    expect(parseWeeklyWageAmount(150_000)).toBe(150_000);
    expect(parseWeeklyWageAmount("£145K/w")).toBe(145_000);
    expect(parseWeeklyWageAmount("€2.5K/w")).toBe(2_500);
    expect(parseWeeklyWageAmount("£120,000")).toBe(120_000);
    expect(parseWeeklyWageAmount("£150,000 mỗi tuần")).toBe(150_000);
    expect(parseWeeklyWageAmount("£150.000 mỗi tuần")).toBe(150_000);
    expect(parseWeeklyWageAmount("£1.2M/w")).toBe(1_200_000);

    expect(formatPlannerWage(100_000, "£", "weekly")).toBe("£100K/tuần");
    expect(formatPlannerWage(100_000, "£", "yearly", { signed: true })).toBe(
      "+£5.20M/năm"
    );
  });
});

describe("squadPlanner — 3-season projections, contract cliffs & Shortlist Best XI simulator", () => {
  function buildSampleSquad(): SquadPlayer[] {
    return [
      // 2 GK (1 expires 2027, 1 expires 2030)
      makeSquadPlayer({
        uid: 1,
        name: "First GK",
        position: "GK",
        isGoalkeeper: true,
        ca: 162,
        age: 29,
        nationality: "England",
        wage: 120_000,
        contractExpiry: "2030-06-30",
      }),
      makeSquadPlayer({
        uid: 2,
        name: "Backup GK",
        position: "GK",
        isGoalkeeper: true,
        ca: 138,
        age: 33,
        nationality: "England",
        wage: 45_000,
        contractExpiry: "2027-06-30",
      }),
      // 7 DEF (1 loan-in ending 2027, 1 expiring 2028)
      ...Array.from({ length: 5 }, (_, i) =>
        makeSquadPlayer({
          uid: 10 + i,
          name: `Defender ${i + 1}`,
          position: i < 3 ? "DC" : "D/WB (RL)",
          ca: 152 - i * 2,
          age: 24 + i,
          nationality: i < 3 ? "England" : "France",
          wage: 80_000,
          contractExpiry: "2030-06-30",
        })
      ),
      makeSquadPlayer({
        uid: 15,
        name: "Loan Fullback",
        position: "D (L)",
        ca: 146,
        age: 21,
        nationality: "Spain",
        wage: 50_000,
        isLoanIn: true,
        contractExpiry: "2027-06-30",
      }),
      makeSquadPlayer({
        uid: 16,
        name: "Expiring 2028 CB",
        position: "DC",
        ca: 150,
        age: 30,
        nationality: "England",
        wage: 95_000,
        contractExpiry: "30/6/2028",
      }),
      // 6 MID
      ...Array.from({ length: 6 }, (_, i) =>
        makeSquadPlayer({
          uid: 20 + i,
          name: `Midfielder ${i + 1}`,
          position: i % 2 === 0 ? "DM, M (C)" : "MC",
          ca: 156 - i * 3,
          age: 22 + i * 2,
          nationality: i < 3 ? "England" : "Brazil",
          wage: 90_000,
          contractExpiry: "2030-06-30",
        })
      ),
      // 3 ATT (thin vs target 5)
      makeSquadPlayer({
        uid: 30,
        name: "Main Striker",
        position: "ST (C)",
        ca: 158,
        age: 25,
        nationality: "England",
        wage: 140_000,
        contractExpiry: "2029-06-30",
      }),
      makeSquadPlayer({
        uid: 31,
        name: "Young Striker",
        position: "ST (C)",
        ca: 132,
        age: 19,
        nationality: "Argentina",
        isNewgen: true,
        wage: 25_000,
        contractExpiry: "2030-06-30",
      }),
      makeSquadPlayer({
        uid: 32,
        name: "Aging Striker",
        position: "ST (C)",
        ca: 140,
        age: 31,
        nationality: "Germany",
        wage: 100_000,
        contractExpiry: "2027-06-30",
      }),
    ];
  }

  it("projects 3 European seasons, age progression, contract transitions, depth scores, and HG quota", () => {
    const squad = buildSampleSquad();
    const plan = buildThreeSeasonPlan({
      squad,
      currentGameDate: "2026-08-15",
      clubNation: "England",
    });

    expect(plan.seasons.map((s) => s.label)).toEqual([
      "2026/27",
      "2027/28",
      "2028/29",
    ]);

    const [s0, s1, s2] = plan.seasons;

    // Season 0 (2026/27): GK=2(ok), DEF=7(ok), MID=6(ok), ATT=3(thin vs target 5)
    expect(s0.lines.GK.depthStatus).toBe("ok");
    expect(s0.lines.DEF.depthStatus).toBe("ok");
    expect(s0.lines.MID.depthStatus).toBe("ok");
    expect(s0.lines.ATT.depthStatus).toBe("thin");
    expect(s0.expiringSoonCount).toBe(2); // Backup GK + Aging Striker expire 2027
    expect(s0.loanEndingCount).toBe(1); // Loan Fullback ends 2027
    expect(s0.expiredCount).toBe(0);

    // Home-Grown count in Season 0: 2 GK + 4 DEF + 3 MID + 1 English ST + 1 young newgen ST = 11 (>= 8)
    expect(s0.homeGrown.hgCount).toBe(11);
    expect(s0.homeGrown.meetsQuota).toBe(true);
    expect(s0.homeGrown.nonHgOverLimit).toBe(false);

    // Season +1 (2027/28): Backup GK, Loan Fullback, Aging Striker are now EXPIRED
    expect(s1.lines.GK.activeCount).toBe(1);
    expect(s1.lines.GK.depthStatus).toBe("thin");
    expect(s1.lines.DEF.activeCount).toBe(6);
    expect(s1.lines.DEF.depthStatus).toBe("thin");
    expect(s1.lines.ATT.activeCount).toBe(2);
    expect(s1.lines.ATT.depthStatus).toBe("critical"); // 2 < 5-2 = 3
    expect(s1.expiredCount).toBe(3);

    // Expiring 2028 CB: age 30 in S0 -> 31 (veteran) & expiring_soon in S1 -> expired in S2
    const cbS1 = s1.lines.DEF.players.find((p) => p.uid === 16)!;
    expect(cbS1.projectedAge).toBe(31);
    expect(cbS1.ageBand).toBe("veteran");
    expect(cbS1.contractStatus).toBe("expiring_soon");

    // Season +2 (2028/29): First GK is now 31 (veteran), Expiring 2028 CB is expired
    const gkS2 = s2.lines.GK.players.find((p) => p.uid === 1)!;
    expect(gkS2.projectedAge).toBe(31);
    expect(gkS2.ageBand).toBe("veteran");
    expect(s2.lines.DEF.activeCount).toBe(5);
    expect(s2.expiredCount).toBe(4);

    // Spring game date (Feb 2027) still resolves base season as 2026/27
    const springPlan = buildThreeSeasonPlan({
      squad,
      currentGameDate: "2027-02-14",
      clubNation: "England",
    });
    expect(springPlan.seasons[0].label).toBe("2026/27");
  });

  it("simulates Shortlist additions and player sales with exact Best XI CA, age, wage, and depth deltas", () => {
    const squad = buildSampleSquad();
    const shortlistTargets: ScanItem[] = [
      makeShortlistItem({
        uid: 501,
        name: "Elite Striker Target",
        position: "ST (C)",
        ca: 176,
        pa: 185,
        age: 22,
        wage: "£180K/w",
        nationality: "England",
      }),
      makeShortlistItem({
        uid: 502,
        name: "Wonderkid Winger Target",
        position: "LW",
        ca: 164,
        pa: 182,
        age: 20,
        wage: "£70K/w",
        nationality: "Spain",
      }),
      // Already in squad (same uid=30) -> must be ignored as duplicate
      makeShortlistItem({
        uid: 30,
        name: "Main Striker",
        position: "ST (C)",
        ca: 158,
      }),
    ];

    // Simulate selling Aging Striker (uid=32, ca=140, wage=100k, age=31)
    const excluded = new Set<string>(["p_32"]);

    const plan = buildThreeSeasonPlan({
      squad,
      currentGameDate: "2026-08-15",
      clubNation: "England",
      simulatedAdditions: shortlistTargets,
      excludedRefKeys: excluded,
    });

    const impact = plan.currentImpact;
    expect(impact.hasChanges).toBe(true);
    expect(impact.addedCount).toBe(2);
    expect(impact.removedCount).toBe(1);

    // Best XI CA should increase significantly (replacing 132 & 140 forwards with 176 & 164)
    expect(impact.simulatedBestXiCa).toBeGreaterThan(impact.baselineBestXiCa);
    expect(impact.bestXiCaDelta).toBeGreaterThan(0);

    // Weekly wage delta: +180K + 70K - 100K = +150K
    expect(impact.weeklyWageDelta).toBe(150_000);

    // Squad average age should drop (sold 31yo, added 22yo & 20yo)
    expect(impact.avgAgeDelta).toBeLessThan(0);

    // ATT depth moves from 3 (thin) -> 4 (thin) in S0, and in S1 moves from 2 (critical) -> 4 (thin)!
    expect(impact.lineChanges.ATT.baselineCount).toBe(3);
    expect(impact.lineChanges.ATT.simulatedCount).toBe(4);
    expect(impact.lineChanges.ATT.deltaCount).toBe(1);

    expect(plan.seasons[1].impact.lineChanges.ATT.baselineDepth).toBe("critical");
    expect(plan.seasons[1].impact.lineChanges.ATT.simulatedDepth).toBe("thin");
  });
});
