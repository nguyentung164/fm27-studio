import { describe, expect, it } from "vitest";
import {
  classifySugarDaddyTier,
  computeAttributeGapVerdicts,
  filterSugarDaddyClubs,
  formatWeatherSummaryVi,
  normalizeOddsPercentages,
  parseWorkPermitVerdict,
  rankLoanRecallUrgency,
  sortSugarDaddyClubs,
  type LoanWatchPlayer,
  type SecretIntelClubItem,
  type SquadAttributeGapItem,
  type WorkPermitIntelResponse,
} from "../secretIntel";

function makeClub(
  overrides: Partial<SecretIntelClubItem> = {}
): SecretIntelClubItem {
  return {
    refKey: "c_100_1",
    uid: 100,
    dbIndex: 1,
    name: "Sample FC",
    shortName: "Sample",
    nationUid: 765,
    isFemale: false,
    sugarDaddy: 1,
    sugarDaddyLabel: "Foreground (Bơm tiền mạnh)",
    balance: 150_000_000,
    transferBudget: 80_000_000,
    wageBudget: 2_500_000,
    transferEmbargoType: 0,
    transferEmbargoLabel: "Không",
    inAdministration: false,
    reputation: 8500,
    worldReputation: 8400,
    trainingFacilities: 18,
    youthFacilities: 17,
    clubMorale: 16,
    ...overrides,
  };
}

function makeLoanPlayer(
  overrides: Partial<LoanWatchPlayer> = {}
): LoanWatchPlayer {
  return {
    refKey: "p_1000_5",
    uid: 1000,
    name: "Wonderkid A",
    age: 19,
    position: "AM (C)",
    naturalPosition: "AMC",
    ca: 128,
    pa: 172,
    loanClubName: "Brighton",
    loanClubUid: 618,
    loanClubRefKey: "c_618_12",
    appearances: 10,
    goals: 4,
    assists: 3,
    averageRating: 7.12,
    happiness: "Delighted",
    lastPositionPlayed: "AMC",
    reportComments: "Playing regularly",
    canRecall: true,
    alertSeverity: "ok",
    alertReason: "Thi đấu nổi bật",
    ...overrides,
  };
}

describe("secretIntel — Sugar Daddy classification & filtering", () => {
  it("classifies Sugar Daddy codes accurately", () => {
    expect(classifySugarDaddyTier(1)).toMatchObject({
      code: 1,
      tierKey: "foreground",
      shortLabel: "Foreground",
      tone: "amber",
    });
    expect(classifySugarDaddyTier(2)).toMatchObject({
      code: 2,
      tierKey: "background",
      shortLabel: "Background",
      tone: "emerald",
    });
    expect(classifySugarDaddyTier(3)).toMatchObject({
      code: 3,
      tierKey: "underwriter",
      shortLabel: "Underwriter",
      tone: "sky",
    });
    expect(classifySugarDaddyTier(0)).toMatchObject({
      code: 0,
      tierKey: "none",
      tone: "neutral",
    });
    expect(classifySugarDaddyTier(99).tierKey).toBe("none");
  });

  it("filters by tier, gender, budget, accent-insensitive query and sorts by priority", () => {
    const clubs: SecretIntelClubItem[] = [
      makeClub({
        uid: 1,
        name: "Paris Saint-Germain",
        shortName: "PSG",
        sugarDaddy: 1,
        transferBudget: 190_000_000,
        balance: 320_000_000,
        reputation: 9200,
      }),
      makeClub({
        uid: 2,
        name: "Newcastle United",
        shortName: "Newcastle",
        sugarDaddy: 1,
        transferBudget: 210_000_000,
        balance: 260_000_000,
        reputation: 8800,
      }),
      makeClub({
        uid: 3,
        name: "RB Leipzig",
        shortName: "Leipzig",
        sugarDaddy: 2,
        sugarDaddyLabel: "Background (Hậu thuẫn ổn định)",
        transferBudget: 95_000_000,
        balance: 180_000_000,
        reputation: 8600,
      }),
      makeClub({
        uid: 4,
        name: "Olympique Lyonnais Féminin",
        shortName: "OL Nữ",
        sugarDaddy: 3,
        sugarDaddyLabel: "Underwriter (Gánh lỗ cuối mùa)",
        isFemale: true,
        transferBudget: 12_000_000,
        balance: 40_000_000,
        reputation: 7900,
      }),
    ];

    // Default tier sort puts Foreground first, ordered by transferBudget desc
    const defaultSorted = filterSugarDaddyClubs(clubs);
    expect(defaultSorted.map((c) => c.uid)).toEqual([2, 1, 3, 4]);

    // Filter Foreground only
    const fg = filterSugarDaddyClubs(clubs, { tier: "foreground" });
    expect(fg.map((c) => c.uid)).toEqual([2, 1]);

    // Filter female clubs + accent-insensitive search
    const femaleSearch = filterSugarDaddyClubs(clubs, {
      gender: "female",
      query: "feminin",
    });
    expect(femaleSearch.map((c) => c.uid)).toEqual([4]);

    // Sort by balance desc with minTransferBudget
    const richMale = filterSugarDaddyClubs(clubs, {
      gender: "male",
      minTransferBudget: 100_000_000,
      sortBy: "balance",
    });
    expect(richMale.map((c) => c.uid)).toEqual([1, 2]);
  });

  it("supports ascending and descending sorting across all club columns", () => {
    const clubs: SecretIntelClubItem[] = [
      makeClub({
        uid: 1,
        name: "Chelsea",
        sugarDaddy: 2,
        transferBudget: 140_000_000,
        balance: 90_000_000,
        reputation: 8900,
        trainingFacilities: 19,
        youthFacilities: 19,
      }),
      makeClub({
        uid: 2,
        name: "Arsenal",
        sugarDaddy: 3,
        transferBudget: 85_000_000,
        balance: 210_000_000,
        reputation: 9100,
        trainingFacilities: 16,
        youthFacilities: 14,
      }),
      makeClub({
        uid: 3,
        name: "Manchester City",
        sugarDaddy: 1,
        transferBudget: 230_000_000,
        balance: 350_000_000,
        reputation: 9500,
        trainingFacilities: 20,
        youthFacilities: 20,
      }),
      makeClub({
        uid: 4,
        name: "Everton",
        sugarDaddy: 0,
        transferBudget: 15_000_000,
        balance: -40_000_000,
        reputation: 7400,
        trainingFacilities: null,
        youthFacilities: null,
      }),
    ];

    // Name (default asc, toggle desc)
    expect(sortSugarDaddyClubs(clubs, "name").map((c) => c.uid)).toEqual([2, 1, 4, 3]);
    expect(sortSugarDaddyClubs(clubs, "name", "asc").map((c) => c.uid)).toEqual([2, 1, 4, 3]);
    expect(sortSugarDaddyClubs(clubs, "name", "desc").map((c) => c.uid)).toEqual([3, 4, 1, 2]);

    // Tier (desc = Foreground -> Background -> Underwriter -> Standard, asc = reverse)
    expect(sortSugarDaddyClubs(clubs, "tier", "desc").map((c) => c.uid)).toEqual([3, 1, 2, 4]);
    expect(sortSugarDaddyClubs(clubs, "tier", "asc").map((c) => c.uid)).toEqual([4, 2, 1, 3]);

    // Budget (both "budget" alias and "transferBudget")
    expect(sortSugarDaddyClubs(clubs, "budget", "desc").map((c) => c.uid)).toEqual([3, 1, 2, 4]);
    expect(sortSugarDaddyClubs(clubs, "budget", "asc").map((c) => c.uid)).toEqual([4, 2, 1, 3]);
    expect(
      filterSugarDaddyClubs(clubs, { sortBy: "transferBudget", sortDir: "asc" }).map((c) => c.uid)
    ).toEqual([4, 2, 1, 3]);

    // Balance (handles negative balances cleanly)
    expect(sortSugarDaddyClubs(clubs, "balance", "desc").map((c) => c.uid)).toEqual([3, 2, 1, 4]);
    expect(sortSugarDaddyClubs(clubs, "balance", "asc").map((c) => c.uid)).toEqual([4, 1, 2, 3]);

    // Reputation
    expect(sortSugarDaddyClubs(clubs, "reputation", "desc").map((c) => c.uid)).toEqual([3, 2, 1, 4]);
    expect(sortSugarDaddyClubs(clubs, "reputation", "asc").map((c) => c.uid)).toEqual([4, 1, 2, 3]);

    // Facilities (average of training + youth, nulls always pushed to the bottom)
    expect(sortSugarDaddyClubs(clubs, "facilities", "desc").map((c) => c.uid)).toEqual([3, 1, 2, 4]);
    expect(sortSugarDaddyClubs(clubs, "facilities", "asc").map((c) => c.uid)).toEqual([2, 1, 3, 4]);

    // Crisis clubs sort by severity in tier column
    const crisisClubs: SecretIntelClubItem[] = [
      makeClub({ uid: 10, name: "Embargo FC", sugarDaddy: 0, transferEmbargoType: 2, inAdministration: false }),
      makeClub({ uid: 11, name: "Bankrupt FC", sugarDaddy: 0, transferEmbargoType: 0, inAdministration: true }),
      makeClub({ uid: 12, name: "Normal FC", sugarDaddy: 0, transferEmbargoType: 0, inAdministration: false }),
    ];
    expect(sortSugarDaddyClubs(crisisClubs, "tier", "desc").map((c) => c.uid)).toEqual([11, 10, 12]);
    expect(sortSugarDaddyClubs(crisisClubs, "tier", "asc").map((c) => c.uid)).toEqual([12, 10, 11]);
  });
});

describe("secretIntel — Loan Recall alert urgency ranking", () => {
  it("ranks zero-appearance unhappy wonderkid above warning and thriving players", () => {
    const players: LoanWatchPlayer[] = [
      makeLoanPlayer({
        uid: 1,
        name: "Thriving Midfielder",
        appearances: 16,
        averageRating: 7.38,
        alertSeverity: "ok",
        happiness: "Very Happy",
      }),
      makeLoanPlayer({
        uid: 2,
        name: "Benched Wonderkid",
        age: 18,
        pa: 178,
        appearances: 0,
        averageRating: 0,
        happiness: "Unhappy with playing time",
        alertSeverity: "critical",
        alertReason: "Chưa có trận ra sân nào",
        canRecall: true,
      }),
      makeLoanPlayer({
        uid: 3,
        name: "Struggling Striker",
        age: 21,
        pa: 155,
        appearances: 5,
        averageRating: 6.18,
        happiness: "Content",
        alertSeverity: "critical",
        alertReason: "Phong độ rất thấp",
        canRecall: false,
      }),
      makeLoanPlayer({
        uid: 4,
        name: "Fringe Winger",
        age: 20,
        pa: 145,
        appearances: 3,
        averageRating: 6.6,
        happiness: "Content",
        alertSeverity: "warning",
        alertReason: "Ít trận ra sân",
        canRecall: true,
      }),
    ];

    const ranked = rankLoanRecallUrgency(players);
    expect(ranked.map((r) => r.player.uid)).toEqual([2, 3, 4, 1]);
    expect(ranked[0].severity).toBe("critical");
    expect(ranked[0].recommendRecall).toBe(true);
    expect(ranked[0].urgencyScore).toBeGreaterThanOrEqual(80);
    // Struggling striker cannot be recalled right now
    expect(ranked[1].recommendRecall).toBe(false);
    expect(ranked[3].severity).toBe("ok");
  });

  it("supports recallable filter and query search", () => {
    const players: LoanWatchPlayer[] = [
      makeLoanPlayer({ uid: 10, name: "Nguyễn Văn A", canRecall: true, loanClubName: "Leeds" }),
      makeLoanPlayer({ uid: 11, name: "John Smith", canRecall: false, loanClubName: "Leeds" }),
    ];

    const recallable = rankLoanRecallUrgency(players, {
      severity: "recallable",
      query: "nguyen leeds",
    });
    expect(recallable).toHaveLength(1);
    expect(recallable[0].player.uid).toBe(10);
  });
});

describe("secretIntel — Squad Attribute Gap verdicts", () => {
  it("computes deficits, category averages, and recruitment advice accurately", () => {
    const items: SquadAttributeGapItem[] = [
      {
        key: "pace",
        label: "Tốc độ (Pace)",
        category: "physical",
        squadAverage: 12.1,
        benchmark: 14.5,
        gap: -2.4,
        severity: "critical",
        sampleSize: 22,
      },
      {
        key: "acceleration",
        label: "Tăng tốc (Acceleration)",
        category: "physical",
        squadAverage: 13.7,
        benchmark: 14.5,
        gap: -0.8,
        severity: "warning",
        sampleSize: 22,
      },
      {
        key: "passing",
        label: "Chuyền bóng (Passing)",
        category: "technical",
        squadAverage: 15.6,
        benchmark: 14.5,
        gap: 1.1,
        severity: "strength",
        sampleSize: 22,
      },
      {
        key: "decisions",
        label: "Quyết định (Decisions)",
        category: "mental",
        squadAverage: 14.4,
        benchmark: 14.5,
        gap: -0.1,
        severity: "ok",
        sampleSize: 22,
      },
    ];

    const summary = computeAttributeGapVerdicts(items, 14.5);
    expect(summary.criticalCount).toBe(1);
    expect(summary.warningCount).toBe(1);
    expect(summary.strengthCount).toBe(1);
    expect(summary.overallStatus).toBe("needs_reinforcement");
    expect(summary.weakest[0].key).toBe("pace");
    expect(summary.strongest[0].key).toBe("passing");
    expect(summary.categoryAverages.physical).toBe(12.9);
    expect(summary.categoryAverages.technical).toBe(15.6);
    expect(summary.categoryAverages.mental).toBe(14.4);
    expect(summary.recruitmentAdvice).toContain("Tốc độ (Pace)");
  });

  it("recognizes an elite squad when averages exceed benchmark with zero critical gaps", () => {
    const items: SquadAttributeGapItem[] = [
      {
        key: "pace",
        label: "Tốc độ",
        category: "physical",
        squadAverage: 15.5,
        benchmark: 14.5,
        gap: 1.0,
        severity: "strength",
        sampleSize: 20,
      },
      {
        key: "passing",
        label: "Chuyền bóng",
        category: "technical",
        squadAverage: 15.3,
        benchmark: 14.5,
        gap: 0.8,
        severity: "strength",
        sampleSize: 20,
      },
    ];

    const summary = computeAttributeGapVerdicts(items, 14.5);
    expect(summary.overallStatus).toBe("elite");
    expect(summary.criticalCount).toBe(0);
  });

  it("handles empty attribute arrays gracefully", () => {
    const summary = computeAttributeGapVerdicts([]);
    expect(summary.items).toEqual([]);
    expect(summary.averageScore).toBe(0);
    expect(summary.categoryAverages).toEqual({
      physical: null,
      technical: null,
      mental: null,
    });
  });
});

describe("secretIntel — Work Permit verdict parsing", () => {
  it("parses granted GBE 15+ verdict cleanly", () => {
    const intel: Partial<WorkPermitIntelResponse> = {
      ok: true,
      points: 16,
      wouldBeGranted: true,
      status: "Likely",
      workPermitChance: "Very Likely",
      requiresPlayingWorkPermit: true,
      escSlotsAllowed: 4,
      escSlotsEmpty: 2,
      verdict: "granted",
      verdictLabel: "Dự kiến được cấp Work Permit",
      verdictSummary: "Đạt 16/15 điểm GBE",
    };

    const parsed = parseWorkPermitVerdict(intel);
    expect(parsed.verdict).toBe("granted");
    expect(parsed.tone).toBe("emerald");
    expect(parsed.pointsProgressPct).toBe(100);
    expect(parsed.canUseEsc).toBe(false);
  });

  it("detects ESC fallback eligibility when GBE fails and club has empty ESC slots", () => {
    const parsed = parseWorkPermitVerdict({
      ok: true,
      points: 9,
      wouldBeGranted: false,
      status: "Failed GBE — ESC eligible",
      workPermitChance: "ESC Required",
      escSlotsAllowed: 4,
      escSlotsEmpty: 1,
      escSlotsFull: 3,
      verdict: "unknown",
    });

    expect(parsed.verdict).toBe("esc_possible");
    expect(parsed.tone).toBe("amber");
    expect(parsed.canUseEsc).toBe(true);
    expect(parsed.pointsProgressPct).toBe(60);
  });

  it("recognizes players who do not require a Work Permit", () => {
    const parsed = parseWorkPermitVerdict({
      requiresPlayingWorkPermit: false,
      points: null,
      status: "Not required",
      verdict: "unknown",
    });
    expect(parsed.verdict).toBe("not_required");
    expect(parsed.tone).toBe("emerald");
  });

  it("handles denied cases with zero ESC slots", () => {
    const parsed = parseWorkPermitVerdict({
      points: 5,
      wouldBeGranted: false,
      status: "Unlikely to be granted",
      workPermitChance: "Very Unlikely",
      escSlotsAllowed: 4,
      escSlotsEmpty: 0,
      verdict: "denied",
    });
    expect(parsed.verdict).toBe("denied");
    expect(parsed.tone).toBe("rose");
    expect(parsed.canUseEsc).toBe(false);
    expect(parsed.pointsProgressPct).toBe(33);
  });

  it("treats negative GBE sentinel points (-1) as not applicable rather than 0", () => {
    const parsed = parseWorkPermitVerdict({
      points: -1,
      requiresPlayingWorkPermit: false,
      status: "Not required",
      verdict: "not_required",
    });
    expect(parsed.verdict).toBe("not_required");
    expect(parsed.pointsProgressPct).toBe(0);
  });
});

describe("secretIntel — Weather summary & Odds normalization", () => {
  it("sanitizes duplicate degree markers and gives tactical hint for heavy rain", () => {
    const summary = formatWeatherSummaryVi({
      temperatureC: 11,
      description: "11°°C",
      windDescription: "Gió mạnh",
      precipitationIntensity: "Mưa lớn",
      forecast: "Mưa lớn kèm gió giật",
      weatherType: "Heavy Rain",
    });
    expect(summary.tempLabel).toBe("11°C");
    expect(summary.severity).toBe("harsh");
    expect(summary.headline).not.toContain("°°");
    expect(summary.tacticalHint).toContain("chuyền ngắn");
  });

  it("gives calm summary for mild dry weather", () => {
    const summary = formatWeatherSummaryVi({
      temperatureC: 19,
      description: "19°°C",
      windDescription: "Lặng gió",
      precipitationIntensity: "",
      forecast: "",
      weatherType: "Dry",
    });
    expect(summary.severity).toBe("calm");
    expect(summary.tempLabel).toBe("19°C");
    expect(summary.precipLabel).toBe("Khô ráo");
  });

  it("maps bare numeric precipitationIntensity '0' to Khô ráo and ignores numeric forecast", () => {
    const summary = formatWeatherSummaryVi({
      temperatureC: 15,
      description: "15°C",
      windDescription: "Gió nhẹ",
      precipitationIntensity: "0",
      forecast: "2",
      weatherType: "0",
    });
    expect(summary.precipLabel).toBe("Khô ráo");
    expect(summary.detail).not.toBe("2");
    expect(summary.detail).toContain("Khô ráo");
  });

  it("normalizes 1X2 odds percentages and identifies favorite", () => {
    const awayFav = normalizeOddsPercentages({
      homePct: 29,
      drawPct: 26,
      awayPct: 45,
      fansVoted: "1000",
    });
    expect(awayFav.hasOdds).toBe(true);
    expect(awayFav.homePct + awayFav.drawPct + awayFav.awayPct).toBe(100);
    expect(awayFav.favorite).toBe("away");

    const balanced = normalizeOddsPercentages({
      homePct: 35,
      drawPct: 31,
      awayPct: 34,
      fansVoted: "",
    });
    expect(balanced.favorite).toBe("balanced");

    expect(normalizeOddsPercentages(null).hasOdds).toBe(false);
  });
});
