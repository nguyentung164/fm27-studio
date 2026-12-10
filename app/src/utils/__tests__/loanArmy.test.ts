import { describe, expect, it } from "vitest";
import type {
  DevSnapshot,
  RamClubFinancesResponse,
  RamPersonIntelResponse,
  SquadPlayer,
} from "../../types";
import {
  evaluateLoanArmy,
  extractActiveLoanContract,
  isLongTermInjury,
} from "../loanArmy";

function makePlayer(overrides: Partial<SquadPlayer> = {}): SquadPlayer {
  return {
    refKey: "p_1001",
    uid: 1001,
    name: "Nguyen Van A",
    sortName: "Nguyen Van A",
    ca: 120,
    pa: 165,
    height: 180,
    squadNumber: 21,
    position: "AM (C)",
    age: 19,
    morale: 14,
    isInjured: false,
    ...overrides,
  };
}

function makeSnapshot(overrides: Partial<DevSnapshot> = {}): DevSnapshot {
  return {
    id: "999::1001::2026-08-01",
    saveGuid: 999,
    uid: 1001,
    refKey: "p_1001",
    name: "Nguyen Van A",
    gameDate: "2026-08-01",
    capturedAt: 1700000000000,
    ca: 112,
    pa: 165,
    age: 19,
    attrs: {},
    ...overrides,
  };
}

describe("loanArmy — Loan Army Hub evaluator", () => {
  it("evaluates a thriving loanee using earliest DevSnapshot in the active save and good club facilities", () => {
    const player = makePlayer({ uid: 1001, refKey: "p_1001", ca: 125, pa: 165 });
    const snapshots: DevSnapshot[] = [
      // Later snapshot (must NOT be chosen as earliest)
      makeSnapshot({ gameDate: "2026-12-01", ca: 122 }),
      // Earliest snapshot in this save (CA 115 -> delta +10)
      makeSnapshot({ gameDate: "2026-07-15", ca: 115 }),
      // Snapshot from a DIFFERENT save (must be ignored)
      makeSnapshot({ saveGuid: 12345, gameDate: "2025-01-01", ca: 80 }),
    ];

    const intelByRefKey: Record<string, RamPersonIntelResponse> = {
      p_1001: {
        ok: true,
        uid: 1001,
        contract: { clubUid: 10, contractKind: "full", transferType: 0 },
        secondaryContract: {
          clubUid: 500,
          clubRefKey: "c_500",
          contractKind: "loan",
          transferType: 4,
          expiryDateIso: "2027-06-30",
        },
      },
    };
    const clubFinancesByUid: Record<number, RamClubFinancesResponse> = {
      500: {
        ok: true,
        clubUid: 500,
        trainingFacilities: 17,
        youthFacilities: 16,
      },
    };

    const res = evaluateLoanArmy({
      loanees: [player],
      devSnapshots: snapshots,
      saveGuid: 999,
      intelByRefKey,
      clubFinancesByUid,
    });

    expect(res.rows).toHaveLength(1);
    expect(res.thrivingCount).toBe(1);
    expect(res.warningCount).toBe(0);
    expect(res.recallCount).toBe(0);
    expect(res.avgDeltaCa).toBe(10);

    const row = res.rows[0];
    expect(row.deltaCa).toBe(10);
    expect(row.paHeadroom).toBe(40);
    expect(row.loanClubUid).toBe(500);
    expect(row.loanClubRefKey).toBe("c_500");
    expect(row.loanClubTrainingFacilities).toBe(17);
    expect(row.loanClubYouthFacilities).toBe(16);
    expect(row.loanExpiryIso).toBe("2027-06-30");
    expect(row.status).toBe("thriving");
    expect(row.recommendation).toBe("Giữ tiếp — đang phát triển tốt");
    expect(row.alerts).toEqual([]);
  });

  it("recommends recall when borrowing club training facilities are poor (<12/20)", () => {
    const player = makePlayer({ uid: 2002, refKey: "p_2002", ca: 118, pa: 160 });
    const res = evaluateLoanArmy({
      loanees: [player],
      devSnapshots: [makeSnapshot({ uid: 2002, refKey: "p_2002", ca: 116 })],
      saveGuid: 999,
      intelByRefKey: {
        p_2002: {
          ok: true,
          secondaryContract: {
            clubUid: 777,
            clubRefKey: "c_777",
            transferType: 4,
            expiryDateIso: "2027-05-31",
          },
        },
      },
      clubFinancesByUid: {
        777: { ok: true, clubUid: 777, trainingFacilities: 9, youthFacilities: 8 },
      },
    });

    expect(res.recallCount).toBe(1);
    expect(res.rows[0].status).toBe("recall_recommended");
    expect(res.rows[0].recommendation).toBe(
      "Nên gọi về — CLB mượn tập luyện kém (<12/20)"
    );
    expect(res.rows[0].loanClubTrainingFacilities).toBe(9);
    expect(res.rows[0].alerts.some((a) => a.includes("9/20"))).toBe(true);
  });

  it("recommends recall for a loanee suffering a long-term injury (Vietnamese & English strings)", () => {
    const aclPlayer = makePlayer({
      uid: 3001,
      refKey: "p_3001",
      isInjured: true,
      injuryText: "Đứt dây chằng chéo (6 tháng)",
    });
    const weeksPlayer = makePlayer({
      uid: 3002,
      refKey: "p_3002",
      isInjured: true,
      injuryText: "Hamstring tear (5-7 weeks)",
    });
    const shortTermPlayer = makePlayer({
      uid: 3003,
      refKey: "p_3003",
      isInjured: true,
      injuryText: "Căng cơ nhẹ (5 ngày)",
    });

    expect(isLongTermInjury(aclPlayer)).toBe(true);
    expect(isLongTermInjury(weeksPlayer)).toBe(true);
    expect(isLongTermInjury(shortTermPlayer)).toBe(false);

    const res = evaluateLoanArmy({
      loanees: [aclPlayer, shortTermPlayer],
      devSnapshots: [],
      saveGuid: 999,
      intelByRefKey: {},
      clubFinancesByUid: {},
    });

    const aclRow = res.rows.find((r) => r.player.uid === 3001)!;
    const shortRow = res.rows.find((r) => r.player.uid === 3003)!;

    expect(aclRow.status).toBe("recall_recommended");
    expect(aclRow.recommendation).toBe("Nên gọi về — chấn thương dài hạn");
    expect(shortRow.status).toBe("warning");
    expect(res.recallCount).toBe(1);
    expect(res.warningCount).toBe(1);
  });

  it("flags stagnation as warning when ΔCA is 0 and player still has PA headroom", () => {
    const stagnant = makePlayer({
      uid: 4001,
      refKey: "p_4001",
      ca: 120,
      pa: 155,
    });
    const res = evaluateLoanArmy({
      loanees: [stagnant],
      devSnapshots: [makeSnapshot({ uid: 4001, refKey: "p_4001", ca: 120 })],
      saveGuid: 999,
      intelByRefKey: {
        p_4001: {
          ok: true,
          secondaryContract: { clubUid: 601, transferType: 4 },
        },
      },
      clubFinancesByUid: {
        601: { ok: true, clubUid: 601, trainingFacilities: 15 },
      },
    });

    expect(res.warningCount).toBe(1);
    expect(res.rows[0].deltaCa).toBe(0);
    expect(res.rows[0].status).toBe("warning");
    expect(res.rows[0].recommendation).toBe("Theo dõi — chưa tăng CA");
  });

  it("handles players with no DevSnapshot cleanly (deltaCa = null) and computes dynamic negative PA headroom", () => {
    // Dynamic PA -9 maps to effective midpoint 165 (150–180)
    const wonderkid = makePlayer({
      uid: 5001,
      refKey: "p_5001",
      ca: 110,
      pa: -9,
      age: 18,
    });
    const res = evaluateLoanArmy({
      loanees: [wonderkid],
      devSnapshots: [],
      saveGuid: "save-alpha",
      intelByRefKey: {},
      clubFinancesByUid: {},
    });

    expect(res.rows[0].deltaCa).toBeNull();
    expect(res.rows[0].paHeadroom).toBe(55);
    expect(res.rows[0].status).toBe("steady");
    expect(res.avgDeltaCa).toBe(0);
  });

  it("sorts rows by urgency (recall_recommended -> warning -> thriving -> steady) and computes accurate summary metrics", () => {
    const pRecall = makePlayer({
      uid: 1,
      refKey: "p_1",
      name: "Recall Guy",
      ca: 110,
      pa: 160,
    });
    const pWarn = makePlayer({
      uid: 2,
      refKey: "p_2",
      name: "Warn Guy",
      ca: 115,
      pa: 155,
    });
    const pThrive = makePlayer({
      uid: 3,
      refKey: "p_3",
      name: "Thrive Guy",
      ca: 130,
      pa: 170,
    });
    const pSteady = makePlayer({
      uid: 4,
      refKey: "p_4",
      name: "Steady Guy",
      ca: 140,
      pa: 142,
    });

    const snapshots: DevSnapshot[] = [
      makeSnapshot({ uid: 1, refKey: "p_1", ca: 110 }), // delta 0, poor fac -> recall
      makeSnapshot({ uid: 2, refKey: "p_2", ca: 115 }), // delta 0, headroom 40 -> warning
      makeSnapshot({ uid: 3, refKey: "p_3", ca: 121 }), // delta +9 -> thriving
      makeSnapshot({ uid: 4, refKey: "p_4", ca: 140 }), // delta 0, headroom 2 -> steady
    ];

    const res = evaluateLoanArmy({
      loanees: [pSteady, pThrive, pWarn, pRecall],
      devSnapshots: snapshots,
      saveGuid: 999,
      intelByRefKey: {
        p_1: {
          ok: true,
          secondaryContract: { clubUid: 901, transferType: 4 },
        },
        p_3: {
          ok: true,
          secondaryContract: { clubUid: 903, transferType: 4 },
        },
      },
      clubFinancesByUid: {
        901: { ok: true, clubUid: 901, trainingFacilities: 10 },
        903: { ok: true, clubUid: 903, trainingFacilities: 18 },
      },
    });

    expect(res.rows.map((r) => r.status)).toEqual([
      "recall_recommended",
      "warning",
      "thriving",
      "steady",
    ]);
    expect(res.recallCount).toBe(1);
    expect(res.warningCount).toBe(1);
    expect(res.thrivingCount).toBe(1);
    // Tracked deltas: 0, 0, +9, 0 => avg 9 / 4 = 2.25 -> 2.3
    expect(res.avgDeltaCa).toBe(2.3);
  });

  it("extractActiveLoanContract prioritizes explicit loan contract over primary parent contract", () => {
    const intel: RamPersonIntelResponse = {
      ok: true,
      contract: { clubUid: 100, contractKind: "full", transferType: 0 },
      secondaryContract: {
        clubUid: 200,
        clubRefKey: "c_200",
        contractKind: "loan",
        transferType: 4,
        expiryDateIso: "2027-06-30",
      },
    };
    const picked = extractActiveLoanContract(intel);
    expect(picked?.clubUid).toBe(200);
    expect(picked?.expiryDateIso).toBe("2027-06-30");

    // Also works when loan contract is stored in primary `contract`
    const primaryLoanIntel: RamPersonIntelResponse = {
      ok: true,
      contract: { clubUid: 300, contractKind: "LOAN_CONTRACT", transferType: 4 },
      secondaryContract: null,
    };
    expect(extractActiveLoanContract(primaryLoanIntel)?.clubUid).toBe(300);
  });
});
