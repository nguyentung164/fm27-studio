import { describe, expect, it } from "vitest";
import type { DevSnapshot, SquadPlayer } from "../../types";
import {
  buildSquadSnapshotsFromRoster,
  computeSquadGrowthLeaderboard,
  extractGameMonthKey,
  MAX_TOTAL_SQUAD_SNAPSHOTS,
  mergeSquadSnapshots,
  normalizeSaveGuid,
  shouldAutoCaptureSquadSnapshot,
} from "../squadGrowth";

function makePlayer(
  overrides: Partial<SquadPlayer> & Pick<SquadPlayer, "uid" | "name">
): SquadPlayer {
  return {
    refKey: `p_${overrides.uid}`,
    sortName: overrides.name,
    ca: 140,
    pa: 165,
    height: 180,
    squadNumber: 10,
    position: "MC",
    age: 22,
    isNewgen: false,
    ...overrides,
  };
}

function makeSnapshot(
  overrides: Partial<DevSnapshot> &
    Pick<DevSnapshot, "saveGuid" | "uid" | "name" | "gameDate">
): DevSnapshot {
  return {
    id: `${overrides.saveGuid}::${overrides.uid}::${overrides.gameDate}`,
    refKey: `p_${overrides.uid}`,
    capturedAt: Date.parse("2026-08-01T12:00:00Z"),
    ca: 140,
    pa: 165,
    age: 22,
    attrs: {},
    ...overrides,
  };
}

describe("squadGrowth — month key extraction & monthly auto-snapshot trigger", () => {
  it("extracts canonical YYYY-MM keys from ISO and DD/MM/YYYY dates and rejects invalid inputs", () => {
    expect(extractGameMonthKey("2026-08-15")).toBe("2026-08");
    expect(extractGameMonthKey("2026-8-5")).toBe("2026-08");
    expect(extractGameMonthKey("2026-08-15T10:30:00Z")).toBe("2026-08");
    expect(extractGameMonthKey("15/08/2026")).toBe("2026-08");
    expect(extractGameMonthKey("5/9/2027")).toBe("2027-09");
    expect(extractGameMonthKey("31.12.2026")).toBe("2026-12");
    expect(extractGameMonthKey("2026-08")).toBe("2026-08");

    expect(extractGameMonthKey(undefined)).toBeNull();
    expect(extractGameMonthKey("")).toBeNull();
    expect(extractGameMonthKey("not-a-date")).toBeNull();
    expect(extractGameMonthKey("2026-13-01")).toBeNull();
    expect(extractGameMonthKey("2026-02-30")).toBeNull();
    expect(extractGameMonthKey("32/01/2026")).toBeNull();
  });

  it("triggers monthly auto-capture only once per save per game month", () => {
    const saveA = "career-save-alpha";
    const saveB = "career-save-beta";
    const guidA = normalizeSaveGuid(saveA);
    const guidB = normalizeSaveGuid(saveB);

    const existing: DevSnapshot[] = [
      makeSnapshot({
        saveGuid: guidA,
        uid: 101,
        name: "Player One",
        gameDate: "2026-08-01",
      }),
      makeSnapshot({
        saveGuid: guidB,
        uid: 201,
        name: "Other Save Player",
        gameDate: "2026-09-02",
      }),
    ];

    // Missing saveGuid or invalid gameDate => false
    expect(shouldAutoCaptureSquadSnapshot(existing, "", "2026-09-01")).toBe(false);
    expect(shouldAutoCaptureSquadSnapshot(existing, "0", "2026-09-01")).toBe(false);
    expect(shouldAutoCaptureSquadSnapshot(existing, saveA, "")).toBe(false);
    expect(shouldAutoCaptureSquadSnapshot(existing, saveA, "bad-date")).toBe(false);

    // Already captured in 2026-08 for saveA (even on a different day / DD/MM/YYYY format)
    expect(shouldAutoCaptureSquadSnapshot(existing, saveA, "2026-08-29")).toBe(false);
    expect(shouldAutoCaptureSquadSnapshot(existing, saveA, "19/08/2026")).toBe(false);

    // New month 2026-09 for saveA (saveB having 2026-09 does NOT block saveA)
    expect(shouldAutoCaptureSquadSnapshot(existing, saveA, "2026-09-05")).toBe(true);
    expect(shouldAutoCaptureSquadSnapshot(existing, saveB, "2026-09-18")).toBe(false);

    // Numeric string and number saveGuid resolve identically
    const numericSnaps = [
      makeSnapshot({
        saveGuid: 555123,
        uid: 1,
        name: "Numeric Save Player",
        gameDate: "2026-10-01",
      }),
    ];
    expect(shouldAutoCaptureSquadSnapshot(numericSnaps, "555123", "2026-10-20")).toBe(false);
    expect(shouldAutoCaptureSquadSnapshot(numericSnaps, "555123", "2026-11-01")).toBe(true);
  });
});

describe("squadGrowth — snapshot building & non-destructive merging", () => {
  it("builds compact roster snapshots and preserves existing detailed attrs on same date", () => {
    const squad: SquadPlayer[] = [
      makePlayer({ uid: 10, name: "Bukayo Saka", ca: 174, pa: 182, age: 25 }),
      makePlayer({ uid: 11, name: "Ethan Nwaneri", ca: 138, pa: -9, age: 19, isNewgen: false }),
      // Duplicate UID should be deduplicated cleanly
      makePlayer({ uid: 10, name: "Bukayo Saka", ca: 174, pa: 182, age: 25 }),
    ];

    const guidNum = normalizeSaveGuid("900100");
    const existingDetailed: DevSnapshot[] = [
      makeSnapshot({
        saveGuid: guidNum,
        uid: 10,
        name: "Bukayo Saka",
        gameDate: "2026-09-01",
        ca: 172,
        pa: 182,
        attrs: { Finishing: 16, Dribbling: 17, Pace: 16 },
      }),
    ];

    const built = buildSquadSnapshotsFromRoster(
      squad,
      "900100",
      "01/09/2026",
      "2026-09-01T08:00:00Z",
      existingDetailed
    );

    expect(built).toHaveLength(2);
    expect(built[0].gameDate).toBe("2026-09-01");
    expect(built[0].capturedAt).toBe(Date.parse("2026-09-01T08:00:00Z"));
    expect(built[0].ca).toBe(174);
    expect(built[0].attrs).toEqual({ Finishing: 16, Dribbling: 17, Pace: 16 });
    expect(built[1].attrs).toEqual({});
    expect(built[1].pa).toBe(-9);
  });

  it("merges compact roster snapshots without wiping detailed EntityEditor attrs and enforces 1200 global cap", () => {
    const guid = 777001;
    const existing: DevSnapshot[] = [
      makeSnapshot({
        saveGuid: guid,
        uid: 50,
        name: "Detailed Wonderkid",
        gameDate: "2026-08-01",
        ca: 130,
        pa: 175,
        capturedAt: 1000,
        attrs: { Passing: 15, Vision: 16, Technique: 15 },
      }),
      makeSnapshot({
        saveGuid: guid,
        uid: 51,
        name: "Compact Player",
        gameDate: "2026-08-01",
        ca: 145,
        pa: 155,
        capturedAt: 1000,
        attrs: {},
      }),
    ];

    const incomingCompact: DevSnapshot[] = [
      makeSnapshot({
        saveGuid: guid,
        uid: 50,
        name: "Detailed Wonderkid",
        gameDate: "2026-08-01",
        ca: 132,
        pa: 175,
        capturedAt: 2000,
        attrs: {},
      }),
      makeSnapshot({
        saveGuid: guid,
        uid: 51,
        name: "Compact Player",
        gameDate: "2026-08-01",
        ca: 145,
        pa: 155,
        capturedAt: 2000,
        attrs: { Tackling: 14, Positioning: 15 },
      }),
    ];

    const merged = mergeSquadSnapshots(existing, incomingCompact);
    expect(merged).toHaveLength(2);

    const p50 = merged.find((s) => s.uid === 50)!;
    expect(p50.ca).toBe(132);
    expect(p50.attrs).toEqual({ Passing: 15, Vision: 16, Technique: 15 });

    const p51 = merged.find((s) => s.uid === 51)!;
    expect(p51.attrs).toEqual({ Tackling: 14, Positioning: 15 });

    // Global 1200 cap test across multiple saves
    const bulkExisting: DevSnapshot[] = [];
    for (let saveIdx = 1; saveIdx <= 5; saveIdx += 1) {
      for (let uid = 1; uid <= 60; uid += 1) {
        for (let m = 1; m <= 5; m += 1) {
          bulkExisting.push(
            makeSnapshot({
              saveGuid: 100000 + saveIdx,
              uid,
              name: `P${saveIdx}-${uid}`,
              gameDate: `2026-0${m}-01`,
              capturedAt: saveIdx * 10000 + m * 100 + uid,
            })
          );
        }
      }
    }
    // 5 * 60 * 5 = 1500 snapshots existing + 10 incoming
    const freshIncoming: DevSnapshot[] = Array.from({ length: 10 }, (_, i) =>
      makeSnapshot({
        saveGuid: 999999,
        uid: i + 1,
        name: `Fresh ${i + 1}`,
        gameDate: "2026-12-01",
        capturedAt: 9999999,
      })
    );

    const capped = mergeSquadSnapshots(bulkExisting, freshIncoming);
    expect(capped.length).toBe(MAX_TOTAL_SQUAD_SNAPSHOTS);
    // All 10 incoming snapshots must be retained
    expect(capped.filter((s) => s.saveGuid === 999999)).toHaveLength(10);
  });
});

describe("squadGrowth — leaderboard calculation & attribute diffs", () => {
  it("computes rising, steady, declining, and new players with top attribute gains/drops and KPI summary", () => {
    const saveGuid = "2026001";
    const guidNum = normalizeSaveGuid(saveGuid);

    const squad: SquadPlayer[] = [
      makePlayer({
        uid: 1,
        name: "Wonderkid Riser",
        position: "AM (C)",
        age: 19,
        ca: 148,
        pa: 180,
        isNewgen: true,
      }),
      makePlayer({
        uid: 2,
        name: "Veteran Decliner",
        position: "D (C)",
        age: 34,
        ca: 146,
        pa: 162,
      }),
      makePlayer({
        uid: 3,
        name: "Steady Midfielder",
        position: "DM, M (C)",
        age: 26,
        ca: 155,
        pa: 160,
      }),
      makePlayer({
        uid: 4,
        name: "Brand New Signing",
        position: "ST (C)",
        age: 21,
        ca: 142,
        pa: -9, // effective PA 165 -> headroom 23
      }),
    ];

    const snapshots: DevSnapshot[] = [
      // Riser: earliest baseline + later detailed snapshot
      makeSnapshot({
        saveGuid: guidNum,
        uid: 1,
        name: "Wonderkid Riser",
        gameDate: "2026-08-01",
        ca: 136,
        pa: 178,
        attrs: {
          Passing: 13,
          Vision: 12,
          Technique: 14,
          Dribbling: 13,
          Strength: 10,
        },
      }),
      makeSnapshot({
        saveGuid: guidNum,
        uid: 1,
        name: "Wonderkid Riser",
        gameDate: "2026-11-01",
        ca: 145,
        pa: 180,
        attrs: {
          Passing: 16, // +3
          Vision: 14, // +2
          Technique: 15, // +1
          Dribbling: 14, // +1
          Strength: 9, // -1
        },
      }),
      // Decliner: baseline higher than live CA
      makeSnapshot({
        saveGuid: guidNum,
        uid: 2,
        name: "Veteran Decliner",
        gameDate: "2026-08-01",
        ca: 152,
        pa: 162,
        attrs: { Pace: 13, Acceleration: 12, Stamina: 14, Positioning: 16 },
      }),
      makeSnapshot({
        saveGuid: guidNum,
        uid: 2,
        name: "Veteran Decliner",
        gameDate: "2026-12-01",
        ca: 146,
        pa: 162,
        attrs: { Pace: 10, Acceleration: 10, Stamina: 12, Positioning: 17 },
      }),
      // Steady: single snapshot matching live CA
      makeSnapshot({
        saveGuid: guidNum,
        uid: 3,
        name: "Steady Midfielder",
        gameDate: "2026-09-01",
        ca: 155,
        pa: 160,
      }),
      // Another save snapshot that MUST be ignored
      makeSnapshot({
        saveGuid: 999999,
        uid: 4,
        name: "Brand New Signing",
        gameDate: "2026-07-01",
        ca: 120,
        pa: 170,
      }),
    ];

    const summary = computeSquadGrowthLeaderboard(squad, snapshots, saveGuid);

    expect(summary.totalSquadCount).toBe(4);
    expect(summary.trackedCount).toBe(3);
    expect(summary.untrackedCount).toBe(1);
    expect(summary.risingCount).toBe(1);
    expect(summary.decliningCount).toBe(1);
    expect(summary.steadyCount).toBe(1);

    // Deltas: +12 (148-136), -6 (146-152), 0 => avg = +2.0
    expect(summary.avgCaDelta).toBe(2);
    expect(summary.biggestRiser?.uid).toBe(1);
    expect(summary.biggestRiser?.deltaCa).toBe(12);
    expect(summary.biggestRiser?.deltaPa).toBe(2);
    expect(summary.biggestRiser?.paHeadroom).toBe(32);
    expect(summary.biggestRiser?.topGains).toHaveLength(3);
    expect(summary.biggestRiser?.topGains[0]).toEqual({
      name: "Passing",
      from: 13,
      to: 16,
      delta: 3,
    });
    expect(summary.biggestRiser?.topDrops).toEqual([
      { name: "Strength", from: 10, to: 9, delta: -1 },
    ]);

    expect(summary.biggestFaller?.uid).toBe(2);
    expect(summary.biggestFaller?.deltaCa).toBe(-6);
    expect(summary.biggestFaller?.topDrops[0]).toEqual({
      name: "Pace",
      from: 13,
      to: 10,
      delta: -3,
    });

    const newRow = summary.rows.find((r) => r.uid === 4)!;
    expect(newRow.trend).toBe("new");
    expect(newRow.snapshotCount).toBe(0);
    expect(newRow.baselineDate).toBeNull();
    expect(newRow.paHeadroom).toBe(23); // effectivePotential(-9) = 165; 165 - 142 = 23

    expect(summary.distinctDates).toEqual([
      "2026-08-01",
      "2026-09-01",
      "2026-11-01",
      "2026-12-01",
    ]);
  });
});
