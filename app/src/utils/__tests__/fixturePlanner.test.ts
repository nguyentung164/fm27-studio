import { describe, it, expect } from "vitest";
import {
  addDaysIso,
  analyzeFixtureSchedule,
  buildFallbackFixturesFromSquad,
  buildRotationPlan,
  classifyPlayerLines,
  computeFixtureDifficulty,
  createSimulatedCongestionPack,
  diffDaysIso,
  isHighStakesKnockoutMatch,
  parseIsoUtcMs,
  type FixtureItem,
  type SquadReadinessPlayer,
} from "../fixturePlanner";
import type { ClubAuditPlayer, SquadPlayer } from "../../types";

function makeFixture(
  overrides: Partial<FixtureItem> & Pick<FixtureItem, "id" | "date" | "opponentName">
): FixtureItem {
  return {
    competition: "Premier League",
    stage: "Matchday",
    opponentRep: 7000,
    isHome: true,
    isPlayed: false,
    daysRestFromPrev: -1,
    difficulty: 3,
    ...overrides,
  };
}

function makeReadinessPlayer(
  overrides: Partial<SquadReadinessPlayer> &
    Pick<SquadReadinessPlayer, "refKey" | "uid" | "name" | "position" | "ca">
): SquadReadinessPlayer {
  return {
    pa: overrides.ca + 10,
    age: 25,
    condition: 95,
    sharpness: 90,
    fatigue: 10,
    injuryProneness: 8,
    isInjured: false,
    injuryText: "",
    suspensions: 0,
    ...overrides,
  };
}

function buildDeep24Squad(): SquadReadinessPlayer[] {
  const players: SquadReadinessPlayer[] = [];
  let uid = 1;

  // 2 GKs
  players.push(makeReadinessPlayer({ refKey: "gk_a", uid: uid++, name: "GK A", position: "GK", isGoalkeeper: true, ca: 168 }));
  players.push(makeReadinessPlayer({ refKey: "gk_b", uid: uid++, name: "GK B", position: "GK", isGoalkeeper: true, ca: 144, age: 20, pa: 168 }));

  // 8 DEFs (4 elite A-team, 4 younger B-team)
  for (let i = 1; i <= 4; i++) {
    players.push(makeReadinessPlayer({ refKey: `def_a_${i}`, uid: uid++, name: `DEF A${i}`, position: i <= 2 ? "DC" : i === 3 ? "DL" : "DR", ca: 165 - i }));
  }
  for (let i = 1; i <= 4; i++) {
    players.push(makeReadinessPlayer({ refKey: `def_b_${i}`, uid: uid++, name: `DEF B${i}`, position: i <= 2 ? "DC" : i === 3 ? "DL" : "DR", ca: 142 - i, age: 20, pa: 166 }));
  }

  // 7 MIDs (3 elite A-team, 3 B-team, 1 reserve)
  for (let i = 1; i <= 3; i++) {
    players.push(makeReadinessPlayer({ refKey: `mid_a_${i}`, uid: uid++, name: `MID A${i}`, position: i === 1 ? "DM" : "MC", ca: 168 - i }));
  }
  for (let i = 1; i <= 4; i++) {
    players.push(makeReadinessPlayer({ refKey: `mid_b_${i}`, uid: uid++, name: `MID B${i}`, position: "MC", ca: 145 - i, age: 19, pa: 168 }));
  }

  // 7 ATTs (3 elite A-team, 3 B-team, 1 reserve)
  for (let i = 1; i <= 3; i++) {
    players.push(makeReadinessPlayer({ refKey: `att_a_${i}`, uid: uid++, name: `ATT A${i}`, position: i === 1 ? "ST" : i === 2 ? "AML" : "AMR", ca: 170 - i }));
  }
  for (let i = 1; i <= 4; i++) {
    players.push(makeReadinessPlayer({ refKey: `att_b_${i}`, uid: uid++, name: `ATT B${i}`, position: i === 1 ? "ST" : "AML", ca: 143 - i, age: 20, pa: 170 }));
  }

  return players;
}

describe("fixturePlanner — date utils, difficulty & congestion cluster detection", () => {
  it("parses ISO dates strictly in UTC and computes exact day deltas", () => {
    expect(parseIsoUtcMs("2026-10-01")).toBe(Date.UTC(2026, 9, 1));
    expect(parseIsoUtcMs("2026-02-30")).toBeNull();
    expect(diffDaysIso("2026-10-01", "2026-10-04")).toBe(3);
    expect(addDaysIso("2026-10-01", 7)).toBe("2026-10-08");
  });

  it("scores UCL away knockouts as 5/5 high-stakes and home friendlies as 1/5", () => {
    const uclAway = computeFixtureDifficulty({
      opponentRep: 9100,
      isHome: false,
      competition: "UEFA Champions League",
      stage: "Quarter Final",
    });
    expect(uclAway.rating).toBe(5);
    expect(uclAway.isHighStakesKnockout).toBe(true);
    expect(isHighStakesKnockoutMatch({ competition: "UCL", stage: "Semi Final" })).toBe(true);

    const friendly = computeFixtureDifficulty({
      opponentRep: 3500,
      isHome: true,
      competition: "Club Friendly",
    });
    expect(friendly.rating).toBe(1);
    expect(friendly.isHighStakesKnockout).toBe(false);
  });

  it("detects tight 3-day turnaround congestion clusters and flags critical severity", () => {
    const congestedFixtures: FixtureItem[] = [
      makeFixture({ id: "f_played", date: "2026-09-25", opponentName: "Already Played", isPlayed: true }),
      // Deliberately out of chronological order to verify sorting
      makeFixture({ id: "f3", date: "2026-10-07", opponentName: "Liverpool", opponentRep: 8600 }),
      makeFixture({ id: "f1", date: "2026-10-01", opponentName: "Brighton", opponentRep: 6800 }),
      makeFixture({ id: "f2", date: "2026-10-04", opponentName: "Real Madrid", competition: "UEFA Champions League", stage: "Quarter Final", opponentRep: 9200, isHome: false }),
      makeFixture({ id: "f4", date: "2026-10-18", opponentName: "Everton", opponentRep: 6200 }),
    ];

    const analysis = analyzeFixtureSchedule(congestedFixtures, "2026-09-27");
    expect(analysis.fixtures.map((f) => f.id)).toEqual(["f1", "f2", "f3", "f4"]);
    expect(analysis.shortRestCount).toBe(2); // f2 (3d) and f3 (3d)
    expect(analysis.congestionWindows).toHaveLength(1);
    expect(analysis.peakCongestion?.matchCount).toBe(3);
    expect(analysis.peakCongestion?.spanDays).toBe(7);
    expect(analysis.peakCongestion?.minRestDays).toBe(3);
    expect(analysis.peakCongestion?.severity).toBe("critical");
    expect(analysis.congestedFixtureIds).toEqual(["f1", "f2", "f3"]);
    expect(analysis.fixtures[3].inCongestionWindow).toBe(false);
  });

  it("reports zero congestion windows on relaxed 7-day spacing", () => {
    const relaxedFixtures: FixtureItem[] = [
      makeFixture({ id: "r1", date: "2026-10-01", opponentName: "Club A" }),
      makeFixture({ id: "r2", date: "2026-10-08", opponentName: "Club B" }),
      makeFixture({ id: "r3", date: "2026-10-15", opponentName: "Club C" }),
      makeFixture({ id: "r4", date: "2026-10-22", opponentName: "Club D" }),
    ];

    const analysis = analyzeFixtureSchedule(relaxedFixtures, "2026-09-24");
    expect(analysis.congestionWindows).toEqual([]);
    expect(analysis.peakCongestion).toBeNull();
    expect(analysis.shortRestCount).toBe(0);
    expect(analysis.congestedFixtureIds).toEqual([]);
  });
});

describe("fixturePlanner — A/B rotation XI splitting & fatigue/injury risk scoring", () => {
  it("splits deep squad into disjoint A-Team and B-Team, excludes injured/suspended, and plans tiers across fixtures", () => {
    const squad = buildDeep24Squad();
    // Add 1 injured star and 1 suspended star who MUST stay in unavailable
    squad.push(
      makeReadinessPlayer({
        refKey: "inj_star",
        uid: 901,
        name: "Injured Superstar",
        position: "ST",
        ca: 185,
        isInjured: true,
        injuryText: "Hamstring",
      }),
      makeReadinessPlayer({
        refKey: "sus_star",
        uid: 902,
        name: "Suspended Captain",
        position: "DC",
        ca: 182,
        suspensions: 2,
      })
    );

    const fixtures: FixtureItem[] = [
      makeFixture({
        id: "fx_easy_cup",
        date: "2026-10-01",
        opponentName: "Plymouth",
        competition: "FA Cup",
        stage: "Round 3",
        opponentRep: 4400,
        isHome: true,
      }),
      makeFixture({
        id: "fx_ucl",
        date: "2026-10-04",
        opponentName: "Real Madrid",
        competition: "UEFA Champions League",
        stage: "Quarter Final",
        opponentRep: 9300,
        isHome: false,
      }),
      makeFixture({
        id: "fx_mid_short",
        date: "2026-10-07",
        opponentName: "Brentford",
        competition: "Premier League",
        opponentRep: 6400,
        isHome: true,
      }),
    ];

    const plan = buildRotationPlan(fixtures, squad, undefined, { fx_mid_short: "B-Team" }, "2026-09-27");

    // Unavailable isolation
    expect(plan.unavailable.map((u) => u.player.refKey).sort()).toEqual(["inj_star", "sus_star"]);
    const allMatchStarterKeys = new Set(plan.matches.flatMap((m) => m.starters.map((s) => s.refKey)));
    expect(allMatchStarterKeys.has("inj_star")).toBe(false);
    expect(allMatchStarterKeys.has("sus_star")).toBe(false);

    // Disjoint A-Team (11) & B-Team (11) respecting 4-3-3 line counts
    expect(plan.aTeam.players).toHaveLength(11);
    expect(plan.bTeam.players).toHaveLength(11);
    expect(plan.reserves).toHaveLength(2);
    expect(plan.aTeam.lineCounts).toEqual({ GK: 1, DEF: 4, MID: 3, ATT: 3 });
    expect(plan.bTeam.lineCounts).toEqual({ GK: 1, DEF: 4, MID: 3, ATT: 3 });
    expect(plan.aTeam.avgCa).toBeGreaterThan(plan.bTeam.avgCa);

    const aKeys = new Set(plan.aTeam.players.map((p) => p.player.refKey));
    for (const bp of plan.bTeam.players) {
      expect(aKeys.has(bp.player.refKey)).toBe(false);
    }

    // Match tier recommendations & override
    expect(plan.matches[0].recommendedTier).toBe("B-Team"); // Easy cup 3 days before UCL QF
    expect(plan.matches[1].recommendedTier).toBe("A-Team"); // UCL QF away
    expect(plan.matches[2].recommendedTier).toBe("Hybrid"); // Mid-difficulty on 3d short rest
    expect(plan.matches[2].activeTier).toBe("B-Team"); // Overridden
    expect(plan.matches[2].isOverridden).toBe(true);
  });

  it("flags fatigued & injury-prone players with high overloadRisk, mustRest, and critical OverloadAlerts", () => {
    const squad = buildDeep24Squad();
    // Make top striker (ATT A1) tired, old, fatigued, and injury-prone
    const fragileStar = squad.find((p) => p.refKey === "att_a_1")!;
    fragileStar.condition = 74;
    fragileStar.fatigue = 70;
    fragileStar.injuryProneness = 18;
    fragileStar.age = 33;

    // 3 consecutive high-difficulty congested matches force A-Team repeatedly
    const gauntlet: FixtureItem[] = [
      makeFixture({ id: "g1", date: "2026-10-01", opponentName: "Man City", opponentRep: 9000, isHome: false }),
      makeFixture({ id: "g2", date: "2026-10-04", opponentName: "Real Madrid", competition: "UEFA Champions League", stage: "Quarter Final", opponentRep: 9200, isHome: false }),
      makeFixture({ id: "g3", date: "2026-10-07", opponentName: "Liverpool", opponentRep: 8800, isHome: false }),
    ];

    const plan = buildRotationPlan(gauntlet, squad, undefined, undefined, "2026-09-28");
    const fragileProj = plan.playerProjections["att_a_1"];
    expect(fragileProj.overloadRisk).toBe("high");
    expect(fragileProj.mustRest).toBe(true);
    expect(fragileProj.projectedMinCondition).toBeLessThan(68);

    const fragileAlert = plan.overloadAlerts.find((a) => a.player.refKey === "att_a_1");
    expect(fragileAlert).toBeDefined();
    expect(fragileAlert?.severity).toBe("critical");

    // A fresh B-Team player who didn't start in the A-Team gauntlet should remain low risk
    const freshB = plan.playerProjections["att_b_1"];
    expect(freshB.projectedStarts).toBe(0);
    expect(freshB.overloadRisk).toBe("low");
    expect(freshB.mustRest).toBe(false);
  });

  it("rests fatigued/injury-prone A-Team starters in Hybrid rotation matches", () => {
    const squad = buildDeep24Squad();
    const tiredMid = squad.find((p) => p.refKey === "mid_a_1")!;
    tiredMid.condition = 68;
    tiredMid.injuryProneness = 17;
    tiredMid.age = 32;

    const fixtures: FixtureItem[] = [
      makeFixture({
        id: "hyb_1",
        date: "2026-10-01",
        opponentName: "Mid Table FC",
        competition: "Premier League",
        opponentRep: 6400,
        isHome: true,
      }),
    ];

    const plan = buildRotationPlan(fixtures, squad, undefined, { hyb_1: "Hybrid" }, "2026-09-26");
    const match = plan.matches[0];
    expect(match.activeTier).toBe("Hybrid");
    expect(match.starters).toHaveLength(11);
    expect(match.restedKeyPlayers).toContain("MID A1");
    expect(match.starters.some((s) => s.refKey === "mid_a_1")).toBe(false);
  });

  it("respects thin squad depth and builds fallback fixtures & simulated congestion packs cleanly", () => {
    expect(classifyPlayerLines("D/WB (RL)", false)).toEqual(["DEF"]);
    expect(classifyPlayerLines("GK", true)).toEqual(["GK"]);

    const tinySquad = buildDeep24Squad().slice(0, 14);
    const pack = createSimulatedCongestionPack("2026-10-01", []);
    expect(pack).toHaveLength(5);

    const plan = buildRotationPlan(pack, tinySquad, undefined, undefined, "2026-10-01");
    expect(plan.aTeam.players).toHaveLength(11);
    expect(plan.bTeam.players).toHaveLength(3);
    expect(plan.schedule.congestionWindows.length).toBeGreaterThan(0);

    const sqInput: SquadPlayer[] = [
      {
        refKey: "s1",
        uid: 10,
        name: "Player One",
        sortName: "One",
        ca: 150,
        pa: 165,
        height: 180,
        squadNumber: 7,
        position: "AMR",
        condition: 9100,
      },
    ];
    const auditInput: ClubAuditPlayer[] = [
      {
        refKey: "s1",
        uid: 10,
        name: "Player One",
        age: 23,
        position: "AMR",
        ca: 150,
        pa: 165,
        condition: 88,
        sharpness: 85,
        fatigue: 15,
        morale: 80,
        moraleText: "Good",
        isInjured: false,
        injuryText: "",
        suspensions: 0,
        injuryProneness: 16,
        wage: 60000,
        marketValue: 30000000,
        valueText: "£30M",
        releaseClause: 0,
        contractExpiry: "2029-06-30",
        contractMonthsLeft: 30,
        willLeave: false,
        unhappy: false,
      },
    ];
    const fallback = buildFallbackFixturesFromSquad(sqInput, auditInput, "Arsenal", "2026-10-01");
    expect(fallback.ok).toBe(true);
    expect(fallback.squadReadiness).toHaveLength(1);
    expect(fallback.squadReadiness[0].injuryProneness).toBe(16);
  });
});
