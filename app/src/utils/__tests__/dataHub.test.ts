import { describe, it, expect } from "vitest";
import {
  buildFallbackDataHubFromSquad,
  classifyPositionLine,
  computeChannelThreat,
  computeOverUnderPerformers,
  computePlayerFinishingDelta,
  sortPlayerAnalytics,
  sortXgTable,
  type HeatZoneGrid,
  type PlayerXgMetric,
  type XgLeagueRow,
} from "../dataHub";
import type { SquadPlayer } from "../../types";

function makeXgRow(
  overrides: Partial<XgLeagueRow> & Pick<XgLeagueRow, "name" | "position" | "expectedPosition">
): XgLeagueRow {
  return {
    refKey: overrides.name.toLowerCase(),
    uid: 1,
    played: 20,
    won: 10,
    drawn: 5,
    lost: 5,
    goalsFor: 32,
    goalsAgainst: 22,
    points: 35,
    xgFor: 30,
    xgAgainst: 22,
    expectedPoints: 34,
    isManagedClub: false,
    ...overrides,
  };
}

function makePlayerMetric(
  overrides: Partial<PlayerXgMetric> & Pick<PlayerXgMetric, "name" | "position">
): PlayerXgMetric {
  return {
    refKey: overrides.name.toLowerCase(),
    uid: 1,
    ca: 155,
    appearances: 20,
    minutes: 1700,
    goals: 8,
    xg: 7.5,
    assists: 4,
    xa: 4.2,
    shots: 40,
    shotsOnTarget: 18,
    keyPasses: 24,
    passCompletionPct: 84.5,
    tacklesPer90: 1.4,
    interceptionsPer90: 1.0,
    saves: 0,
    xgPrevented: 0,
    avgRating: 7.15,
    ...overrides,
  };
}

function makeSampleSquad(): SquadPlayer[] {
  const entries: Array<[string, string, number, boolean?]> = [
    ["Raya", "GK", 164, true],
    ["Timber", "DL", 158],
    ["Saliba", "DC", 174],
    ["Gabriel", "DC", 170],
    ["White", "DR", 162],
    ["Rice", "DM", 172],
    ["Odegaard", "MC", 175],
    ["Merino", "MC", 158],
    ["Martinelli", "AML", 160],
    ["Saka", "AMR", 174],
    ["Havertz", "ST", 163],
    ["Trossard", "AML", 156],
  ];
  return entries.map(([name, position, ca, isGoalkeeper], idx) => ({
    refKey: `sq_${idx + 1}`,
    uid: 1000 + idx,
    name,
    sortName: name,
    ca,
    pa: ca + 6,
    height: 182,
    squadNumber: idx + 1,
    position,
    isGoalkeeper,
  }));
}

describe("dataHub — xG league table over/underperformance & sorting", () => {
  it("identifies luckiest, unluckiest, managed club, pointsDelta, rankDelta, and league avg xG", () => {
    const table: XgLeagueRow[] = [
      makeXgRow({
        name: "Clinical United",
        position: 1,
        expectedPosition: 5,
        points: 45,
        expectedPoints: 34.2,
        xgFor: 31.5,
        xgAgainst: 20.5,
      }),
      makeXgRow({
        name: "Managed FC",
        position: 3,
        expectedPosition: 2,
        points: 40,
        expectedPoints: 41.5,
        xgFor: 42.0,
        xgAgainst: 18.0,
        isManagedClub: true,
      }),
      makeXgRow({
        name: "Unlucky Rovers",
        position: 12,
        expectedPosition: 4,
        points: 24,
        expectedPoints: 37.8,
        xgFor: 36.0,
        xgAgainst: 21.0,
      }),
    ];

    const summary = computeOverUnderPerformers(table);
    expect(summary.luckiest?.row.name).toBe("Clinical United");
    expect(summary.luckiest?.pointsDelta).toBeCloseTo(10.8, 2);
    expect(summary.luckiest?.rankDelta).toBe(4);
    expect(summary.luckiest?.xgDiff).toBeCloseTo(11.0, 2);

    expect(summary.unluckiest?.row.name).toBe("Unlucky Rovers");
    expect(summary.unluckiest?.pointsDelta).toBeCloseTo(-13.8, 2);
    expect(summary.unluckiest?.rankDelta).toBe(-8);

    expect(summary.managedClub?.row.name).toBe("Managed FC");
    expect(summary.managedClub?.pointsDelta).toBeCloseTo(-1.5, 2);
    expect(summary.leagueAvgXgFor).toBeCloseTo((31.5 + 42.0 + 36.0) / 3, 2);
  });

  it("sorts xG table by pointsDelta, xgDiff, and name without mutating input", () => {
    const table: XgLeagueRow[] = [
      makeXgRow({ name: "Bravo", position: 2, expectedPosition: 3, points: 36, expectedPoints: 30, xgFor: 28, xgAgainst: 24 }),
      makeXgRow({ name: "Alpha", position: 1, expectedPosition: 1, points: 42, expectedPoints: 41, xgFor: 44, xgAgainst: 15 }),
      makeXgRow({ name: "Charlie", position: 3, expectedPosition: 2, points: 29, expectedPoints: 38, xgFor: 35, xgAgainst: 20 }),
    ];
    const snapshot = table.map((r) => r.name);

    const byDeltaDesc = sortXgTable(table, "pointsDelta", "desc");
    expect(byDeltaDesc.map((r) => r.name)).toEqual(["Bravo", "Alpha", "Charlie"]);

    const byXgDiffDesc = sortXgTable(table, "xgDiff", "desc");
    expect(byXgDiffDesc.map((r) => r.name)).toEqual(["Alpha", "Charlie", "Bravo"]);

    const byNameAsc = sortXgTable(table, "name", "asc");
    expect(byNameAsc.map((r) => r.name)).toEqual(["Alpha", "Bravo", "Charlie"]);

    expect(table.map((r) => r.name)).toEqual(snapshot);
  });
});

describe("dataHub — player finishing deltas & scatter preparation", () => {
  it("computes finishing/creativity deltas, shot accuracy, xG/shot and excludes GK from outfield leaders", () => {
    const players: PlayerXgMetric[] = [
      makePlayerMetric({
        name: "Clinical Striker",
        position: "ST",
        goals: 18,
        xg: 12.4,
        assists: 3,
        xa: 2.5,
        shots: 50,
        shotsOnTarget: 28,
      }),
      makePlayerMetric({
        name: "Wasteful Winger",
        position: "AML",
        goals: 4,
        xg: 9.2,
        assists: 11,
        xa: 10.6,
        shots: 40,
        shotsOnTarget: 12,
      }),
      makePlayerMetric({
        name: "Zero Shot GK",
        position: "GK",
        goals: 0,
        xg: 0,
        assists: 0,
        xa: 0,
        shots: 0,
        shotsOnTarget: 0,
      }),
    ];

    const summary = computePlayerFinishingDelta(players);
    expect(summary.mostClinical?.player.name).toBe("Clinical Striker");
    expect(summary.mostClinical?.finishingDelta).toBeCloseTo(5.6, 2);
    expect(summary.mostClinical?.shotAccuracyPct).toBe(56);
    expect(summary.mostClinical?.xgPerShot).toBe(0.25);

    expect(summary.mostWasteful?.player.name).toBe("Wasteful Winger");
    expect(summary.mostWasteful?.finishingDelta).toBeCloseTo(-5.2, 2);
    expect(summary.topCreator?.player.name).toBe("Wasteful Winger");

    const gkRow = summary.rows.find((r) => r.player.name === "Zero Shot GK");
    expect(gkRow?.shotAccuracyPct).toBe(0);
    expect(gkRow?.xgPerShot).toBe(0);

    expect(summary.totalGoals).toBe(22);
    expect(summary.totalXg).toBeCloseTo(21.6, 2);
    expect(summary.totalAssists).toBe(14);
    expect(summary.totalXa).toBeCloseTo(13.1, 2);

    const sortedByFinishing = sortPlayerAnalytics(players, "finishingDelta", "desc");
    expect(sortedByFinishing.map((p) => p.name)).toEqual([
      "Clinical Striker",
      "Zero Shot GK",
      "Wasteful Winger",
    ]);
  });
});

describe("dataHub — heat zones, shot map, pass map & empty-data safety", () => {
  it("normalizes channel and pitch-third threat percentages to 100% and handles invalid grids safely", () => {
    const leftAttackGrid: HeatZoneGrid = [
      [20, 10, 10, 5],
      [25, 15, 10, 5],
      [50, 25, 20, 10],
      [60, 30, 20, 15],
      [90, 40, 25, 15],
      [95, 45, 25, 10],
    ];
    const threat = computeChannelThreat(leftAttackGrid);
    expect(threat.leftPct + threat.centerPct + threat.rightPct).toBe(100);
    expect(threat.defThirdPct + threat.midThirdPct + threat.attThirdPct).toBe(100);
    expect(threat.leftPct).toBeGreaterThan(threat.rightPct);
    expect(threat.attThirdPct).toBeGreaterThan(threat.defThirdPct);

    // Invalid / empty grids return clean defaults without NaN
    const fallbackThreat = computeChannelThreat([]);
    expect(fallbackThreat.leftPct + fallbackThreat.centerPct + fallbackThreat.rightPct).toBe(100);
    expect(fallbackThreat.defThirdPct + fallbackThreat.midThirdPct + fallbackThreat.attThirdPct).toBe(100);
  });

  it("generates deterministic, well-bounded fallback Data Hub telemetry from a squad", () => {
    const squad = makeSampleSquad();
    const run1 = buildFallbackDataHubFromSquad(squad, "Arsenal", "2026-08-15");
    const run2 = buildFallbackDataHubFromSquad(squad, "Arsenal", "2026-08-15");

    expect(run1).toEqual(run2);
    expect(run1.ok).toBe(true);
    expect(run1.dataSource).toBe("v5_projected");
    expect(run1.xgTable).toHaveLength(16);
    expect(run1.xgTable.filter((r) => r.isManagedClub)).toHaveLength(1);
    expect(run1.xgTable.map((r) => r.position).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 16 }, (_, i) => i + 1)
    );
    expect(run1.xgTable.map((r) => r.expectedPosition).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 16 }, (_, i) => i + 1)
    );

    expect(run1.shotMap.length).toBe(35);
    for (const shot of run1.shotMap) {
      expect(shot.x).toBeGreaterThanOrEqual(12);
      expect(shot.x).toBeLessThanOrEqual(88);
      expect(shot.y).toBeGreaterThanOrEqual(64);
      expect(shot.y).toBeLessThanOrEqual(98);
      expect(shot.xg).toBeGreaterThanOrEqual(0.02);
      expect(shot.xg).toBeLessThanOrEqual(0.78);
    }

    expect(run1.heatZones).toHaveLength(6);
    for (const col of run1.heatZones) {
      expect(col).toHaveLength(4);
      for (const cell of col) {
        expect(cell).toBeGreaterThanOrEqual(14);
        expect(cell).toBeLessThanOrEqual(96);
      }
    }

    expect(run1.passNodes).toHaveLength(11);
    const nodeIds = new Set(run1.passNodes.map((n) => n.id));
    expect(run1.passLinks.length).toBeGreaterThan(0);
    for (const link of run1.passLinks) {
      expect(nodeIds.has(link.from)).toBe(true);
      expect(nodeIds.has(link.to)).toBe(true);
      expect(link.count).toBeGreaterThanOrEqual(5);
    }
  });

  it("handles empty datasets cleanly across all Data Hub helpers", () => {
    expect(classifyPositionLine("GK")).toBe("GK");
    expect(classifyPositionLine("D (RC)")).toBe("DEF");
    expect(classifyPositionLine("ST (C)")).toBe("ATT");
    expect(classifyPositionLine("")).toBe("MID");

    const emptyOverUnder = computeOverUnderPerformers([]);
    expect(emptyOverUnder.luckiest).toBeNull();
    expect(emptyOverUnder.unluckiest).toBeNull();
    expect(emptyOverUnder.managedClub).toBeNull();
    expect(emptyOverUnder.leagueAvgXgFor).toBe(0);

    const emptyFinishing = computePlayerFinishingDelta([]);
    expect(emptyFinishing.rows).toEqual([]);
    expect(emptyFinishing.mostClinical).toBeNull();
    expect(emptyFinishing.totalGoals).toBe(0);

    const emptyHub = buildFallbackDataHubFromSquad([], "", "");
    expect(emptyHub.ok).toBe(true);
    expect(emptyHub.xgTable).toHaveLength(16);
    expect(emptyHub.playerAnalytics).toEqual([]);
    expect(emptyHub.passNodes).toHaveLength(11);
    expect(emptyHub.heatZones).toHaveLength(6);
  });
});
