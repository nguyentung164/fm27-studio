import { describe, it, expect } from "vitest";
import {
  analyzeLiveMatchAlerts,
  buildStandbyLiveMatchFromSquad,
  computeStandbyReadiness,
  createDemoLiveMatch,
  formatMatchPeriodLabel,
  type LiveMatchPlayer,
  type LiveMatchResponse,
} from "../liveMatch";
import type { SquadPlayer } from "../../types";

function makeLivePlayer(
  overrides: Partial<LiveMatchPlayer> & Pick<LiveMatchPlayer, "refKey" | "uid" | "name" | "position" | "side">
): LiveMatchPlayer {
  return {
    rating: 7.0,
    condition: 82,
    fatigue: 120,
    goals: 0,
    assists: 0,
    yellowCards: 0,
    redCard: false,
    isSubbedOff: false,
    xg: 0.1,
    isInjured: false,
    ...overrides,
  };
}

function makeLiveMatch(overrides: Partial<LiveMatchResponse> = {}): LiveMatchResponse {
  return {
    ok: true,
    inMatch: true,
    status: "live",
    homeTeamName: "Arsenal",
    awayTeamName: "Chelsea",
    homeScore: 1,
    awayScore: 1,
    minute: 65,
    period: "2H",
    isHomeManaged: true,
    homeXg: 1.9,
    awayXg: 0.8,
    homeShots: 15,
    awayShots: 7,
    homeShotsOnTarget: 6,
    awayShotsOnTarget: 2,
    homePossession: 58,
    awayPossession: 42,
    homeFouls: 6,
    awayFouls: 9,
    momentum: [
      { minute: 55, value: 20 },
      { minute: 60, value: 15 },
      { minute: 65, value: 10 },
    ],
    players: [],
    events: [],
    ...overrides,
  };
}

describe("liveMatch — touchline assistant tactical alert triggers", () => {
  it("returns empty alerts when not in a live match and formats period labels", () => {
    expect(analyzeLiveMatchAlerts(makeLiveMatch({ inMatch: false }))).toEqual([]);
    expect(formatMatchPeriodLabel("1H")).toBe("Hiệp 1");
    expect(formatMatchPeriodLabel("HT")).toBe("Nghỉ giữa hiệp");
    expect(formatMatchPeriodLabel("2H")).toBe("Hiệp 2");
    expect(formatMatchPeriodLabel("ET")).toBe("Hiệp phụ");
    expect(formatMatchPeriodLabel("FT")).toBe("Hết giờ");
  });

  it("triggers critical momentum_swing when last 3 momentum points drop below -35 and stays silent on positive momentum", () => {
    const collapsingMatch = makeLiveMatch({
      momentum: [
        { minute: 50, value: 30 },
        { minute: 55, value: -40 },
        { minute: 60, value: -48 },
        { minute: 65, value: -55 },
      ],
    });
    const alerts = analyzeLiveMatchAlerts(collapsingMatch);
    const swing = alerts.find((a) => a.kind === "momentum_swing");
    expect(swing).toBeDefined();
    expect(swing?.severity).toBe("critical");

    const calmMatch = makeLiveMatch({
      momentum: [
        { minute: 55, value: -42 },
        { minute: 60, value: -10 },
        { minute: 65, value: 25 },
      ],
    });
    expect(analyzeLiveMatchAlerts(calmMatch).some((a) => a.kind === "momentum_swing")).toBe(false);
  });

  it("triggers injury, late-minute fatigue, red-card risk, underperforming (>=50'), and opponent flank targets in priority order", () => {
    const match = makeLiveMatch({
      minute: 72,
      homeFouls: 10,
      momentum: [
        { minute: 62, value: -40 },
        { minute: 67, value: -45 },
        { minute: 72, value: -50 },
      ],
      players: [
        // 1. Injured managed player -> critical injury + fatigue (condition 66)
        makeLivePlayer({
          refKey: "h_inj",
          uid: 1,
          name: "Injured Winger",
          position: "AMR",
          side: "home",
          isInjured: true,
          condition: 66,
          rating: 7.0,
        }),
        // 2. Critically fatigued managed player (< 62%)
        makeLivePlayer({
          refKey: "h_exhausted",
          uid: 2,
          name: "Exhausted Mid",
          position: "MC",
          side: "home",
          condition: 58,
          rating: 6.9,
        }),
        // 3. Booked DM with low rating -> critical red_card_risk
        makeLivePlayer({
          refKey: "h_booked",
          uid: 3,
          name: "Booked Anchor",
          position: "DM",
          side: "home",
          yellowCards: 1,
          rating: 6.4,
          condition: 75,
        }),
        // 4. Underperforming striker at 72' -> warning underperforming
        makeLivePlayer({
          refKey: "h_poor",
          uid: 4,
          name: "Cold Striker",
          position: "ST",
          side: "home",
          rating: 6.1,
          condition: 78,
          xg: 1.25,
          goals: 0,
        }),
        // 5. Subbed-off fatigued player -> MUST BE IGNORED
        makeLivePlayer({
          refKey: "h_subbed",
          uid: 5,
          name: "Already Subbed",
          position: "DL",
          side: "home",
          condition: 45,
          rating: 5.8,
          isInjured: true,
          isSubbedOff: true,
        }),
        // 6. Weak opponent right-back -> opportunity targeting opponent right flank
        makeLivePlayer({
          refKey: "a_dr",
          uid: 6,
          name: "Weak Opp RB",
          position: "DR",
          side: "away",
          rating: 6.1,
          condition: 64,
        }),
        // 7. Weak opponent striker -> NOT a defender/GK, should NOT trigger opponent_target
        makeLivePlayer({
          refKey: "a_st",
          uid: 7,
          name: "Quiet Opp ST",
          position: "ST",
          side: "away",
          rating: 6.0,
          condition: 60,
        }),
      ],
    });

    const alerts = analyzeLiveMatchAlerts(match);

    expect(alerts.some((a) => a.kind === "injury" && a.playerRefKey === "h_inj" && a.canHeal)).toBe(true);
    expect(alerts.some((a) => a.kind === "fatigue" && a.playerRefKey === "h_exhausted" && a.severity === "critical")).toBe(true);
    expect(alerts.some((a) => a.kind === "red_card_risk" && a.playerRefKey === "h_booked" && a.severity === "critical")).toBe(true);
    expect(alerts.some((a) => a.kind === "underperforming" && a.playerRefKey === "h_poor")).toBe(true);
    expect(alerts.some((a) => a.kind === "momentum_swing")).toBe(true);

    // Ignored subbed-off player & non-defender opponent
    expect(alerts.some((a) => a.playerRefKey === "h_subbed")).toBe(false);
    expect(alerts.some((a) => a.playerName === "Quiet Opp ST")).toBe(false);

    // Opponent target points to attacking left wing against weak opp DR
    const oppTarget = alerts.find((a) => a.kind === "opponent_target");
    expect(oppTarget).toBeDefined();
    expect(oppTarget?.severity).toBe("opportunity");
    expect(oppTarget?.playerName).toBe("Weak Opp RB");
    expect(oppTarget?.suggestion).toContain("cánh trái");

    // Verify sorting: all critical alerts come before warning, which come before opportunity
    const sevRank = { critical: 0, warning: 1, opportunity: 2 };
    for (let i = 1; i < alerts.length; i++) {
      expect(sevRank[alerts[i - 1].severity]).toBeLessThanOrEqual(sevRank[alerts[i].severity]);
    }
  });

  it("suppresses underperforming alerts before minute 50 and flips sides when managing away team", () => {
    const earlyAwayMatch = makeLiveMatch({
      minute: 35,
      isHomeManaged: false,
      players: [
        makeLivePlayer({
          refKey: "away_poor",
          uid: 10,
          name: "Early Cold Away ST",
          position: "ST",
          side: "away",
          rating: 5.9,
          condition: 85,
        }),
        makeLivePlayer({
          refKey: "home_gk_weak",
          uid: 11,
          name: "Shaky Home GK",
          position: "GK",
          side: "home",
          rating: 6.2,
          condition: 90,
        }),
      ],
    });

    const alerts = analyzeLiveMatchAlerts(earlyAwayMatch);
    expect(alerts.some((a) => a.kind === "underperforming")).toBe(false);
    const target = alerts.find((a) => a.kind === "opponent_target");
    expect(target?.playerName).toBe("Shaky Home GK");
    expect(target?.side).toBe("home");
    expect(target?.suggestion).toContain("Thủ môn");
  });
});

describe("liveMatch — demo telemetry, xG differential & standby readiness", () => {
  it("creates a rich demo live match with positive xG differential, bounded momentum wave, and live alerts", () => {
    const demo = createDemoLiveMatch([], "Arsenal");
    expect(demo.inMatch).toBe(true);
    expect(demo.isDemo).toBe(true);
    expect(demo.homeTeamName).toBe("Arsenal");
    expect(demo.awayTeamName).toBe("Manchester City");
    expect((demo.homeXg ?? 0) - (demo.awayXg ?? 0)).toBeGreaterThan(0);
    expect((demo.homePossession ?? 0) + (demo.awayPossession ?? 0)).toBe(100);
    expect(demo.players).toHaveLength(22);
    expect(demo.momentum!.length).toBeGreaterThanOrEqual(15);

    for (const pt of demo.momentum!) {
      expect(pt.value).toBeGreaterThanOrEqual(-100);
      expect(pt.value).toBeLessThanOrEqual(100);
    }

    const demoAlerts = analyzeLiveMatchAlerts(demo);
    const kinds = new Set(demoAlerts.map((a) => a.kind));
    expect(kinds.has("fatigue")).toBe(true);
    expect(kinds.has("red_card_risk")).toBe(true);
    expect(kinds.has("underperforming")).toBe(true);
    expect(kinds.has("opponent_target")).toBe(true);
    expect(kinds.has("momentum_swing")).toBe(true);

    // Avoids self-matchup when managed club contains "City"
    const cityDemo = createDemoLiveMatch([], "Manchester City");
    expect(cityDemo.awayTeamName).toBe("Real Madrid");
  });

  it("computes standby pre-match squad readiness accurately including 0..10000 scales and empty squad", () => {
    const empty = computeStandbyReadiness([]);
    expect(empty.totalPlayers).toBe(0);
    expect(empty.readyPct).toBe(0);

    const squad: SquadPlayer[] = [
      {
        refKey: "p1",
        uid: 1,
        name: "Ready Star",
        sortName: "Star",
        ca: 170,
        pa: 175,
        height: 182,
        squadNumber: 7,
        position: "AMR",
        condition: 9400, // 94% on 10k scale
        sharpness: 9000,
        fatigue: 80,
      },
      {
        refKey: "p2",
        uid: 2,
        name: "Fatigued Mid",
        sortName: "Mid",
        ca: 160,
        pa: 165,
        height: 180,
        squadNumber: 8,
        position: "MC",
        condition: 70,
        sharpness: 86,
        fatigue: 260,
      },
      {
        refKey: "p3",
        uid: 3,
        name: "Injured CB",
        sortName: "CB",
        ca: 162,
        pa: 166,
        height: 188,
        squadNumber: 4,
        position: "DC",
        condition: 90,
        sharpness: 80,
        isInjured: true,
        injuryText: "Knee",
      },
      {
        refKey: "p4",
        uid: 4,
        name: "Suspended DM",
        sortName: "DM",
        ca: 165,
        pa: 170,
        height: 185,
        squadNumber: 6,
        position: "DM",
        condition: 96,
        sharpness: 92,
        suspensions: 1,
      },
    ];

    const standby = buildStandbyLiveMatchFromSquad(squad, "Arsenal", "2026-10-05");
    expect(standby.inMatch).toBe(false);
    expect(standby.status).toBe("standby");
    expect(standby.readiness?.totalPlayers).toBe(4);
    expect(standby.readiness?.readyCount).toBe(1);
    expect(standby.readiness?.readyPct).toBe(25);
    expect(standby.readiness?.injuredCount).toBe(1);
    expect(standby.readiness?.suspendedCount).toBe(1);
    expect(standby.readiness?.fatiguedCount).toBe(1);
    expect(standby.readiness?.avgCondition).toBe(Math.round((94 + 70 + 90 + 96) / 4));
  });
});
