import { describe, expect, it } from "vitest";
import {
  classifyPromiseActionKind,
  classifyPromiseRisk,
  computeCaptainAgeBonus,
  filterGovernancePromises,
  formatVisionObjectiveMeta,
  GOVERNANCE_BOARD_ACTIONS,
  normalizeTimePassedPct,
  rankCaptainCandidates,
  scoreCaptainCandidate,
  SET_PIECE_SYNC_ACTIONS,
  sortPromisesByUrgency,
  summarizePromiseRisks,
  type CaptainCandidateItem,
  type GovernancePromiseItem,
} from "../clubGovernance";

function makePromise(
  overrides: Partial<GovernancePromiseItem> & { id: string; title: string }
): GovernancePromiseItem {
  return {
    description: "",
    promiser: "Bruno Fernandes",
    promiserRefKey: "p_1",
    promiserUid: 1001,
    targetTitle: "",
    statusText: "Đang thực hiện",
    daysRemaining: 90,
    durationText: "3 tháng",
    timePassedPct: 25,
    ongoing: false,
    startDate: "2026-07-01",
    endDate: "2026-10-01",
    progressFlag: "",
    category: "player",
    risk: "safe",
    ...overrides,
  };
}

function makeCandidate(
  overrides: Partial<CaptainCandidateItem> & { refKey: string; name: string }
): CaptainCandidateItem {
  return {
    uid: 100,
    age: 28,
    position: "MC",
    leadership: 14,
    teamwork: 14,
    determination: 14,
    ...overrides,
  };
}

describe("clubGovernance — Promise Guardian", () => {
  it("classifies promise risk across status keywords, countdown days, progress pct, and ongoing flag", () => {
    expect(classifyPromiseRisk(0, 100, "Completed", false)).toBe("completed");
    expect(classifyPromiseRisk(20, 40, "Đã giữ lời hứa", false)).toBe("completed");
    expect(classifyPromiseRisk(80, 10, "Player is unhappy with progress", false)).toBe("critical");
    expect(classifyPromiseRisk(60, 20, "Lo ngại về tiến độ", false)).toBe("warning");

    // Deadline-driven thresholds for non-ongoing promises
    expect(classifyPromiseRisk(0, 95, "In Progress", false)).toBe("critical");
    expect(classifyPromiseRisk(14, 50, "In Progress", false)).toBe("critical");
    expect(classifyPromiseRisk(15, 50, "In Progress", false)).toBe("warning");
    expect(classifyPromiseRisk(45, 40, "In Progress", false)).toBe("warning");
    expect(classifyPromiseRisk(46, 40, "In Progress", false)).toBe("safe");

    // Elapsed percentage thresholds
    expect(classifyPromiseRisk(90, 88, "In Progress", false)).toBe("critical");
    expect(classifyPromiseRisk(90, 70, "In Progress", false)).toBe("warning");
    expect(classifyPromiseRisk(90, 0.9, "In Progress", false)).toBe("critical");

    // Ongoing promises without fixed deadline should remain safe when daysRemaining <= 0
    expect(classifyPromiseRisk(0, 0, "Ongoing", true)).toBe("safe");
    expect(classifyPromiseRisk(-1, 0, "Ongoing", true)).toBe("safe");
    expect(classifyPromiseRisk(10, 50, "Ongoing", true)).toBe("critical");
  });

  it("normalizes fractional and out-of-range timePassedPct cleanly", () => {
    expect(normalizeTimePassedPct(0.65)).toBe(65);
    expect(normalizeTimePassedPct(74.36)).toBe(74.4);
    expect(normalizeTimePassedPct(-10)).toBe(0);
    expect(normalizeTimePassedPct(140)).toBe(100);
    expect(normalizeTimePassedPct(Number.NaN)).toBe(0);
  });

  it("sorts promises by urgency without mutating input", () => {
    const pCompleted = makePromise({
      id: "p_done",
      title: "Đã hoàn thành",
      risk: "completed",
      daysRemaining: 0,
      timePassedPct: 100,
    });
    const pSafe = makePromise({
      id: "p_safe",
      title: "Gia hạn hợp đồng",
      risk: "safe",
      daysRemaining: 120,
      timePassedPct: 15,
    });
    const pWarnLate = makePromise({
      id: "p_warn_late",
      title: "Tăng cường hàng công",
      risk: "warning",
      daysRemaining: 40,
      timePassedPct: 60,
    });
    const pWarnSoon = makePromise({
      id: "p_warn_soon",
      title: "Trao suất đá chính",
      risk: "warning",
      daysRemaining: 18,
      timePassedPct: 75,
    });
    const pCritOngoing = makePromise({
      id: "p_crit_ongoing",
      title: "Đá đúng vị trí sở trường",
      risk: "critical",
      ongoing: true,
      daysRemaining: -1,
      timePassedPct: 0,
    });
    const pCrit5 = makePromise({
      id: "p_crit_5",
      title: "Nâng cấp đội ngũ HLV",
      risk: "critical",
      daysRemaining: 5,
      timePassedPct: 92,
    });
    const pCrit12 = makePromise({
      id: "p_crit_12",
      title: "Giành vé dự C1",
      risk: "critical",
      daysRemaining: 12,
      timePassedPct: 86,
    });

    const input = [
      pCompleted,
      pSafe,
      pWarnLate,
      pCritOngoing,
      pCrit12,
      pWarnSoon,
      pCrit5,
    ];
    const snapshotIds = input.map((x) => x.id);
    const sorted = sortPromisesByUrgency(input);

    expect(input.map((x) => x.id)).toEqual(snapshotIds);
    expect(sorted.map((x) => x.id)).toEqual([
      "p_crit_5",
      "p_crit_12",
      "p_crit_ongoing",
      "p_warn_soon",
      "p_warn_late",
      "p_safe",
      "p_done",
    ]);
  });

  it("summarizes promise risk counts and reconciles with reported manager totals", () => {
    const items = [
      makePromise({ id: "1", title: "A", risk: "critical" }),
      makePromise({ id: "2", title: "B", risk: "critical" }),
      makePromise({ id: "3", title: "C", risk: "warning" }),
      makePromise({ id: "4", title: "D", risk: "safe" }),
      makePromise({ id: "5", title: "E", risk: "completed" }),
    ];

    const summary = summarizePromiseRisks(items, 7, 12);
    expect(summary).toEqual({
      activeCount: 7,
      completedCount: 12,
      criticalCount: 2,
      warningCount: 1,
      safeCount: 1,
    });

    const fallbackSummary = summarizePromiseRisks(items, 0, 0);
    expect(fallbackSummary.activeCount).toBe(4);
    expect(fallbackSummary.completedCount).toBe(1);
  });

  it("filters promises by category and urgency correctly", () => {
    const items = [
      makePromise({ id: "p1", title: "Player Crit", category: "player", risk: "critical", daysRemaining: 4 }),
      makePromise({ id: "b1", title: "Board Warn", category: "board", risk: "warning", daysRemaining: 25 }),
      makePromise({ id: "b2", title: "Board Safe", category: "board", risk: "safe", daysRemaining: 120 }),
      makePromise({ id: "m1", title: "Manager Done", category: "manager", risk: "completed", daysRemaining: 0 }),
    ];

    expect(filterGovernancePromises(items, "all").map((x) => x.id)).toEqual([
      "p1",
      "b1",
      "b2",
      "m1",
    ]);
    expect(filterGovernancePromises(items, "player").map((x) => x.id)).toEqual(["p1"]);
    expect(filterGovernancePromises(items, "board").map((x) => x.id)).toEqual(["b1", "b2"]);
    expect(filterGovernancePromises(items, "critical").map((x) => x.id)).toEqual(["p1", "b1"]);
    expect(filterGovernancePromises(items, "completed").map((x) => x.id)).toEqual(["m1"]);
  });

  it("classifies contextual promise quick action kinds for player and non-player promises", () => {
    // Loan promises
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "l1", title: "Tìm bến đỗ mới cho cầu thủ", category: "player" })
      )
    ).toBe("loan_list");
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "l2", title: "Đưa đi cho mượn tích lũy kinh nghiệm", category: "player" })
      )
    ).toBe("loan_list");
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "l3", title: "Send player out on loan", description: "Leave on loan", category: "player" })
      )
    ).toBe("loan_list");

    // Transfer / sell promises
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "t1", title: "Chấp nhận để cầu thủ ra đi", category: "player" })
      )
    ).toBe("transfer_list");
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "t2", title: "Bán cầu thủ nếu có đề nghị phù hợp", category: "player" })
      )
    ).toBe("transfer_list");
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "t3", title: "Đưa lên danh sách chuyển nhượng", category: "player" })
      )
    ).toBe("transfer_list");
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "t4", title: "Place on transfer list", category: "player" })
      )
    ).toBe("transfer_list");
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "t5", title: "Allow player to leave", description: "Sell in summer", category: "player" })
      )
    ).toBe("transfer_list");

    // Tactics / playing time promises
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "tac1", title: "Chơi đúng vị trí sở trường", category: "player" })
      )
    ).toBe("tactics");
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "tac2", title: "Trao vai trò đá chính thường xuyên", category: "player" })
      )
    ).toBe("tactics");
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "tac3", title: "Tăng thời gian ra sân thi đấu", category: "player" })
      )
    ).toBe("tactics");
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "tac4", title: "Increase playing time in first team", category: "player" })
      )
    ).toBe("tactics");
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "tac5", title: "Preferred position and role", description: "More starts & appearances", category: "player" })
      )
    ).toBe("tactics");

    // Profile-only promises (non-player categories or generic player promises)
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "p_other", title: "Cải thiện chất lượng đội ngũ HLV", category: "player" })
      )
    ).toBe("profile_only");
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "p_semi", title: "Lọt vào bán kết Champions League", category: "player" })
      )
    ).toBe("profile_only");
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "b1", title: "Send youth players on loan", category: "board" })
      )
    ).toBe("profile_only");
    expect(
      classifyPromiseActionKind(
        makePromise({ id: "m1", title: "Sell players for profit", category: "manager" })
      )
    ).toBe("profile_only");
  });
});

describe("clubGovernance — Captain Candidate Ranking", () => {
  it("computes age maturity bonus peaking in the 28-33 captaincy window", () => {
    expect(computeCaptainAgeBonus(0)).toBe(0);
    expect(computeCaptainAgeBonus(18)).toBe(5);
    expect(computeCaptainAgeBonus(21)).toBe(9);
    expect(computeCaptainAgeBonus(24)).toBe(13);
    expect(computeCaptainAgeBonus(26)).toBe(17);
    expect(computeCaptainAgeBonus(29)).toBe(20);
    expect(computeCaptainAgeBonus(35)).toBe(16);
    expect(computeCaptainAgeBonus(38)).toBe(12);
  });

  it("applies exact weighting: Leadership*0.45 + Determination*0.25 + Teamwork*0.2 + AgeBonus*0.1", () => {
    const res = scoreCaptainCandidate({
      leadership: 18,
      determination: 16,
      teamwork: 15,
      age: 30,
    });
    // 18*0.45 (8.1) + 16*0.25 (4.0) + 15*0.20 (3.0) + 20*0.10 (2.0) = 17.1
    expect(res.ageBonus).toBe(20);
    expect(res.score).toBe(17.1);
    expect(res.scorePct).toBe(86);
  });

  it("ranks candidates prioritizing Leadership then Determination, Teamwork, and Age bonus without mutating input", () => {
    const youngLeader = makeCandidate({
      refKey: "p_young",
      uid: 1,
      name: "Young Prodigy",
      age: 19,
      leadership: 16,
      determination: 16,
      teamwork: 15,
    });
    const primeCaptain = makeCandidate({
      refKey: "p_prime",
      uid: 2,
      name: "Veteran Skipper",
      age: 30,
      leadership: 18,
      determination: 15,
      teamwork: 15,
    });
    const highWorkLowLead = makeCandidate({
      refKey: "p_work",
      uid: 3,
      name: "Workhorse Mid",
      age: 29,
      leadership: 8,
      determination: 18,
      teamwork: 18,
    });
    const sameAttrsVeteran = makeCandidate({
      refKey: "p_vet",
      uid: 4,
      name: "Experienced CB",
      age: 29,
      leadership: 16,
      determination: 16,
      teamwork: 15,
    });

    const input = [highWorkLowLead, youngLeader, sameAttrsVeteran, primeCaptain];
    const originalOrder = input.map((c) => c.refKey);
    const ranked = rankCaptainCandidates(input);

    expect(input.map((c) => c.refKey)).toEqual(originalOrder);
    expect(ranked.map((c) => c.refKey)).toEqual([
      "p_prime",
      "p_vet",
      "p_young",
      "p_work",
    ]);
    // Verify exact weighted scores:
    // p_prime: 18*0.45 + 15*0.25 + 15*0.2 + 20*0.1 = 16.85
    // p_vet:   16*0.45 + 16*0.25 + 15*0.2 + 20*0.1 = 16.2
    // p_young: 16*0.45 + 16*0.25 + 15*0.2 + 5*0.1  = 14.7
    // p_work:  8*0.45  + 18*0.25 + 18*0.2 + 20*0.1 = 13.7
    expect(ranked.map((c) => c.score)).toEqual([16.85, 16.2, 14.7, 13.7]);
    expect(ranked[0].rank).toBe(1);
    expect(ranked[0].tier).toBe("captain");
    expect(ranked[1].rank).toBe(2);
    expect(ranked[1].tier).toBe("vice");
    expect(ranked[1].score).toBeGreaterThan(ranked[2].score);
  });

  it("clamps invalid or out-of-range attributes safely", () => {
    const ranked = rankCaptainCandidates([
      makeCandidate({
        refKey: "p_bad",
        name: "Bad Data",
        age: -5,
        leadership: 99,
        determination: -4,
        teamwork: Number.NaN,
      }),
    ]);

    expect(ranked[0].leadership).toBe(20);
    expect(ranked[0].determination).toBe(0);
    expect(ranked[0].teamwork).toBe(0);
    expect(ranked[0].ageBonus).toBe(0);
    expect(ranked[0].score).toBe(9);
  });
});

describe("clubGovernance — Action Catalogs", () => {
  it("exposes all 10 native board governance actions with unique ops", () => {
    const ops = GOVERNANCE_BOARD_ACTIONS.map((a) => a.op);
    expect(ops).toHaveLength(10);
    expect(new Set(ops).size).toBe(10);
    expect(ops).toContain("make_board_request");
    expect(ops).toContain("request_affiliate");
    expect(ops).toContain("request_senior_affiliate");
    expect(ops).toContain("request_new_contract");
    expect(ops).toContain("adjust_budget_transfer_wage");
    expect(ops).toContain("adjust_budget_scouting");
    expect(ops).toContain("remove_board_objective");
    expect(ops).toContain("place_coach_advert");
    expect(ops).toContain("place_scout_advert");
    expect(ops).toContain("place_medical_advert");
  });

  it("exposes all 7 native set piece & captain sync ops with unique ops", () => {
    const ops = SET_PIECE_SYNC_ACTIONS.map((a) => a.op);
    expect(ops).toHaveLength(7);
    expect(new Set(ops).size).toBe(7);
    expect(ops).toContain("captain_quick_pick");
    expect(ops).toContain("swap_captain_candidates");
    expect(ops).toContain("add_captain_standin");
    expect(ops).toContain("swap_penalty_candidates");
    expect(ops).toContain("refresh_responsibilities");
    expect(ops).toContain("request_tactic_update");
    expect(ops).toContain("confirm_strategy");
  });

  it("formats FM27 Club Vision numeric importance/status/progress codes into readable Vietnamese labels", () => {
    const req = formatVisionObjectiveMeta({
      importance: "5",
      status: "0",
      progress: "6",
      year: "Mùa giải hiện tại",
    });
    expect(req.importanceLabel).toBe("Bắt buộc");
    expect(req.importanceTone).toBe("rose");
    expect(req.statusLabel).toBeNull();
    expect(req.progressLabel).toBeNull();
    expect(req.yearLabel).toBe("Mùa giải hiện tại");

    const imp = formatVisionObjectiveMeta({
      importance: "4",
      status: "Đang đạt",
      progress: "Đang đạt",
      year: "N/A",
    });
    expect(imp.importanceLabel).toBe("Quan trọng");
    expect(imp.importanceTone).toBe("amber");
    expect(imp.statusLabel).toBe("Đang đạt");
    expect(imp.progressLabel).toBeNull();
    expect(imp.yearLabel).toBe("Dài hạn");

    expect(formatVisionObjectiveMeta({ importance: "3" }).importanceLabel).toBe("Ưu tiên");
    expect(formatVisionObjectiveMeta({ importance: "2" }).importanceLabel).toBe("Mong muốn");
    expect(formatVisionObjectiveMeta({ importance: "1" }).importanceLabel).toBe("Tham khảo");
  });
});
