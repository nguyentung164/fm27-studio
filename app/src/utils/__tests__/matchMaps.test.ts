import { describe, it, expect } from "vitest";
import {
  buildFallbackMomentumSeries,
  clampNumber,
  computeActionZoneDominance,
  computePassNetworkLayout,
  computePlayerActivitySummary,
  computeShotEfficiencySummary,
  shortPlayerName,
  type MatchAnalyticsMapsResponse,
  type MatchHeatMapPlayer,
  type MatchPassMapData,
  type MatchPassMapLink,
  type MatchPassMapNode,
  type MatchShotMapSummary,
} from "../matchMaps";

function makeNode(
  overrides: Partial<MatchPassMapNode> & Pick<MatchPassMapNode, "id" | "name">
): MatchPassMapNode {
  return {
    uid: 100,
    refKey: `p_${overrides.id}`,
    position: "MC",
    squadNumber: 8,
    x: 50,
    y: 50,
    hasLiveCoords: true,
    passes: 40,
    totalCombinations: 32,
    passMapSize: 32,
    completionPct: 86,
    rating: 7.2,
    isSub: false,
    ...overrides,
  };
}

function makeLink(
  from: string,
  to: string,
  count: number,
  fromName = from,
  toName = to
): MatchPassMapLink {
  return {
    from,
    to,
    fromName,
    toName,
    count,
    size: count,
    colorScale: 75,
  };
}

function makeShotSummary(
  overrides: Partial<MatchShotMapSummary> = {}
): MatchShotMapSummary {
  return {
    expectedGoals: 2.1,
    goals: 2,
    shots: 16,
    shotsOnTarget: 8,
    shotsSaved: 6,
    shotsBlocked: 3,
    shotsMissed: 5,
    withFeet: 12,
    withHead: 4,
    setPiece: 4,
    xgDelta: -0.1,
    conversionPct: 12.5,
    onTargetPct: 50,
    xgPerShot: 0.13,
    clinicalRating: "average",
    performanceSummary: "",
    locations: [],
    assistZones: {
      insideBox: 2,
      outsideBoxCentral: 1,
      outsideBoxLeft: 1,
      outsideBoxRight: 0,
      ownHalf: 0,
    },
    ...overrides,
  };
}

describe("matchMaps — Pass Network Layout, Triangles & Isolated Players", () => {
  it("normalizes 0..1 live coords into 8..92 pitch bounds and detects triangles, hub, and isolated outfielders", () => {
    const passMap: MatchPassMapData = {
      completionPct: 88.4,
      players: [
        makeNode({ id: "gk", name: "David Raya", position: "GK", x: 0.05, y: 0.5, passes: 24, totalCombinations: 12, completionPct: 82 }),
        makeNode({ id: "cb", name: "William Saliba", position: "DC", x: 0.22, y: 0.35, passes: 68, totalCombinations: 52, completionPct: 93 }),
        makeNode({ id: "dm", name: "Declan Rice", position: "DM", x: 0.45, y: 0.5, passes: 84, totalCombinations: 72, completionPct: 91 }),
        makeNode({ id: "am", name: "Martin Odegaard", position: "AMC", x: 0.72, y: 0.62, passes: 76, totalCombinations: 65, completionPct: 89 }),
        makeNode({ id: "rw", name: "Bukayo Saka", position: "AMR", x: 0.78, y: 0.85, passes: 54, totalCombinations: 44, completionPct: 85 }),
        makeNode({ id: "st", name: "Isolated Striker", position: "ST", x: 0.96, y: 0.5, passes: 7, totalCombinations: 4, completionPct: 71 }),
        makeNode({ id: "sub", name: "Late Sub", position: "AML", x: 0.74, y: 0.2, passes: 5, totalCombinations: 3, isSub: true, completionPct: 80 }),
      ],
      links: [
        // Duplicate bidirectional edges should merge cleanly
        makeLink("cb", "dm", 12, "William Saliba", "Declan Rice"),
        makeLink("dm", "cb", 8, "Declan Rice", "William Saliba"),
        // Triangle: dm - am - rw
        makeLink("dm", "am", 18, "Declan Rice", "Martin Odegaard"),
        makeLink("am", "rw", 16, "Martin Odegaard", "Bukayo Saka"),
        makeLink("dm", "rw", 11, "Declan Rice", "Bukayo Saka"),
        makeLink("cb", "am", 9, "William Saliba", "Martin Odegaard"),
        makeLink("gk", "cb", 10, "David Raya", "William Saliba"),
        makeLink("am", "st", 2, "Martin Odegaard", "Isolated Striker"),
        // Self-loop and zero-count link should be stripped
        makeLink("dm", "dm", 99, "Declan Rice", "Declan Rice"),
        makeLink("cb", "st", 0, "William Saliba", "Isolated Striker"),
      ],
    };

    const layout = computePassNetworkLayout(passMap);

    expect(layout.usedFallbackCoords).toBe(false);
    expect(layout.nodes).toHaveLength(7);
    for (const node of layout.nodes) {
      expect(node.layoutX).toBeGreaterThanOrEqual(8);
      expect(node.layoutX).toBeLessThanOrEqual(92);
      expect(node.layoutY).toBeGreaterThanOrEqual(8);
      expect(node.layoutY).toBeLessThanOrEqual(92);
    }

    // Bidirectional CB <-> DM merged to 20 passes
    expect(layout.topPartnerships[0].count).toBe(20);
    expect(layout.links.every((l) => l.from !== l.to && l.count > 0)).toBe(true);

    // Top passing triangles: CB - DM - AM (20 + 18 + 9 = 47), then DM - AM - RW (18 + 16 + 11 = 45)
    expect(layout.topTriangles.length).toBeGreaterThanOrEqual(2);
    expect(layout.topTriangles[0].totalPasses).toBe(47);
    expect(new Set(layout.topTriangles[0].ids)).toEqual(new Set(["cb", "dm", "am"]));
    expect(layout.topTriangles[1].totalPasses).toBe(45);
    expect(new Set(layout.topTriangles[1].ids)).toEqual(new Set(["dm", "am", "rw"]));

    // Declan Rice is the central hub
    expect(layout.hubPlayer?.id).toBe("dm");

    // Isolated striker detected, while GK and Late Sub are NOT falsely flagged
    const isolatedIds = layout.isolatedPlayers.map((p) => p.id);
    expect(isolatedIds).toContain("st");
    expect(isolatedIds).not.toContain("gk");
    expect(isolatedIds).not.toContain("sub");
    expect(layout.teamCompletionPct).toBeCloseTo(88.4, 1);
  });

  it("falls back to positional layout with collision repulsion when FM returns raw 0,0 or collapsed coords", () => {
    const collapsed: MatchPassMapData = {
      completionPct: 0,
      players: [
        makeNode({ id: "p1", name: "GK One", position: "GK", x: 0, y: 0, hasLiveCoords: false, completionPct: 80 }),
        makeNode({ id: "p2", name: "CB Left", position: "DC", x: 0, y: 0, hasLiveCoords: false, completionPct: 90 }),
        makeNode({ id: "p3", name: "CB Right", position: "DC", x: 0, y: 0, hasLiveCoords: false, completionPct: 92 }),
        makeNode({ id: "p4", name: "Mid A", position: "MC", x: 0, y: 0, hasLiveCoords: false, completionPct: 86 }),
        makeNode({ id: "p5", name: "Mid B", position: "MC", x: 0, y: 0, hasLiveCoords: false, completionPct: 84 }),
        makeNode({ id: "p6", name: "Striker", position: "ST", x: 0, y: 0, hasLiveCoords: false, completionPct: 78 }),
      ],
      links: [makeLink("p2", "p4", 14), makeLink("p4", "p6", 9)],
    };

    const layout = computePassNetworkLayout(collapsed);
    expect(layout.usedFallbackCoords).toBe(true);
    expect(layout.teamCompletionPct).toBeCloseTo(85.0, 1);

    // GK should be deepest, Striker furthest forward
    const gk = layout.nodes.find((n) => n.id === "p1")!;
    const st = layout.nodes.find((n) => n.id === "p6")!;
    expect(gk.layoutX).toBeLessThan(25);
    expect(st.layoutX).toBeGreaterThan(75);

    // No two nodes should stack at identical coordinates
    for (let i = 0; i < layout.nodes.length; i++) {
      for (let j = i + 1; j < layout.nodes.length; j++) {
        const dist = Math.hypot(
          layout.nodes[i].layoutX - layout.nodes[j].layoutX,
          layout.nodes[i].layoutY - layout.nodes[j].layoutY
        );
        expect(dist).toBeGreaterThan(6);
      }
    }
  });

  it("scales raw pixel/index coords (>100) cleanly inside 8..92 and handles empty passMap", () => {
    const rawPixelMap: MatchPassMapData = {
      completionPct: 81,
      players: [
        makeNode({ id: "a", name: "Alpha", x: 120, y: 200 }),
        makeNode({ id: "b", name: "Beta", x: 640, y: 500 }),
        makeNode({ id: "c", name: "Gamma", x: 960, y: 310 }),
      ],
      links: [makeLink("a", "b", 12), makeLink("b", "c", 10)],
    };
    const res = computePassNetworkLayout(rawPixelMap);
    expect(res.usedFallbackCoords).toBe(false);
    for (const n of res.nodes) {
      expect(n.layoutX).toBeGreaterThanOrEqual(8);
      expect(n.layoutX).toBeLessThanOrEqual(92);
      expect(n.layoutY).toBeGreaterThanOrEqual(8);
      expect(n.layoutY).toBeLessThanOrEqual(92);
    }

    const empty = computePassNetworkLayout({ players: [], links: [], completionPct: 0 });
    expect(empty.nodes).toEqual([]);
    expect(empty.links).toEqual([]);
    expect(empty.hubPlayer).toBeNull();
  });
});

describe("matchMaps — Shot Efficiency, xG Delta & Open-Play vs Set-Piece Split", () => {
  it("computes clinical over-performance, conversion %, on-target %, and open-play/set-piece split", () => {
    const clinical = computeShotEfficiencySummary(
      makeShotSummary({
        expectedGoals: 1.85,
        goals: 4,
        shots: 16,
        shotsOnTarget: 10,
        shotsSaved: 6,
        shotsBlocked: 2,
        shotsMissed: 4,
        withFeet: 11,
        withHead: 5,
        setPiece: 4,
      })
    );

    expect(clinical.xgDelta).toBeCloseTo(2.15, 2);
    expect(clinical.conversionPct).toBe(25);
    expect(clinical.onTargetPct).toBe(62.5);
    expect(clinical.xgPerShot).toBe(0.12);
    expect(clinical.setPieceShots).toBe(4);
    expect(clinical.openPlayShots).toBe(12);
    expect(clinical.setPiecePct).toBe(25);
    expect(clinical.openPlayPct).toBe(75);
    expect(clinical.clinicalRating).toBe("clinical");
    expect(clinical.zones.length).toBeGreaterThanOrEqual(2);
    expect(clinical.assistTotal).toBe(4);
  });

  it("flags wasteful finishing when high xG produces zero goals and handles empty shot map safely", () => {
    const wasteful = computeShotEfficiencySummary(
      makeShotSummary({
        expectedGoals: 2.65,
        goals: 0,
        shots: 18,
        shotsOnTarget: 4,
        shotsSaved: 4,
        shotsBlocked: 5,
        shotsMissed: 9,
      })
    );
    expect(wasteful.xgDelta).toBeCloseTo(-2.65, 2);
    expect(wasteful.clinicalRating).toBe("wasteful");
    expect(wasteful.verdictVi).toContain("2.65 xG");

    const empty = computeShotEfficiencySummary(
      makeShotSummary({
        expectedGoals: 0,
        goals: 0,
        shots: 0,
        shotsOnTarget: 0,
        shotsSaved: 0,
        shotsBlocked: 0,
        shotsMissed: 0,
        withFeet: 0,
        withHead: 0,
        setPiece: 0,
      })
    );
    expect(empty.clinicalRating).toBe("none");
    expect(empty.conversionPct).toBe(0);
    expect(empty.zones).toEqual([]);
  });
});

describe("matchMaps — Action Zone 3-Third Dominance & Field Tilt", () => {
  it("normalizes raw action zone values to 100%, computes Field Tilt, and produces Vietnamese verdict", () => {
    const dom = computeActionZoneDominance(
      {
        summary: "Đội nhà kiểm soát hoàn toàn 1/3 tấn công.",
        homeZones: [18, 40, 42],
        awayZones: [44, 38, 18],
      },
      "Arsenal",
      "Chelsea"
    );

    expect(dom.hasData).toBe(true);
    expect(
      dom.homeThirds.defensive + dom.homeThirds.middle + dom.homeThirds.attacking
    ).toBeCloseTo(100, 1);
    expect(
      dom.awayThirds.defensive + dom.awayThirds.middle + dom.awayThirds.attacking
    ).toBeCloseTo(100, 1);

    // Home field tilt = 42 / (42 + 18) = 70%
    expect(dom.homeFieldTiltPct).toBeCloseTo(70, 1);
    expect(dom.awayFieldTiltPct).toBeCloseTo(30, 1);
    expect(dom.thirds[2].winner).toBe("home");
    expect(dom.verdictVi).toContain("Arsenal");
    expect(dom.liveSummary).toContain("1/3 tấn công");
  });

  it("handles balanced games and missing action zone data without NaN", () => {
    const even = computeActionZoneDominance(
      {
        summary: "",
        homeZones: [30, 40, 30],
        awayZones: [31, 39, 30],
      },
      "Home FC",
      "Away FC"
    );
    expect(even.homeFieldTiltPct).toBe(50);
    expect(even.thirds[2].winner).toBe("even");
    expect(even.verdictVi).toContain("cân bằng");

    const empty = computeActionZoneDominance({
      summary: "",
      homeZones: [0, 0, 0],
      awayZones: [0, 0, 0],
    });
    expect(empty.hasData).toBe(false);
    expect(empty.homeFieldTiltPct).toBe(50);
  });
});

describe("matchMaps — Fallback Momentum & xG Story + Player Heat Radar", () => {
  it("deterministically builds 18-segment momentum & xG story matching exact final match totals", () => {
    const mockResp: Pick<
      MatchAnalyticsMapsResponse,
      "momentum" | "homeShotMap" | "awayShotMap" | "actionZones" | "fixture"
    > = {
      momentum: [],
      homeShotMap: makeShotSummary({ expectedGoals: 2.75, goals: 3, shots: 19 }),
      awayShotMap: makeShotSummary({ expectedGoals: 0.92, goals: 1, shots: 7 }),
      actionZones: {
        summary: "",
        homeZones: [20, 42, 38],
        awayZones: [40, 39, 21],
      },
      fixture: {
        name: "Arsenal 3-1 Chelsea",
        date: "2026-11-12",
        competition: "Premier League",
        opponent: "Chelsea",
        venue: "Sân nhà",
        homeTeam: "Arsenal",
        awayTeam: "Chelsea",
        homeTeamUid: 602,
        awayTeamUid: 630,
        homeScore: 3,
        awayScore: 1,
        homeShots: 19,
        awayShots: 7,
        homeShotsOnTarget: 9,
        awayShotsOnTarget: 3,
        homePossession: 61,
        awayPossession: 39,
        managedSide: "home",
        potm: "Bukayo Saka",
        potmUid: 29179241,
        potmRefKey: "p_29179241",
        potmRating: 8.9,
        summary: "",
        keyFindings: [],
      },
    };

    const run1 = buildFallbackMomentumSeries(mockResp);
    const run2 = buildFallbackMomentumSeries(mockResp);

    expect(run1).toEqual(run2);
    expect(run1.isLive).toBe(false);
    expect(run1.points).toHaveLength(18);
    expect(run1.points[0].minute).toBe(5);
    const last = run1.points[run1.points.length - 1];
    expect(last.minute).toBe(90);
    expect(last.homeXg).toBeCloseTo(2.75, 2);
    expect(last.awayXg).toBeCloseTo(0.92, 2);
    expect(last.homeGoals).toBe(3);
    expect(last.awayGoals).toBe(1);
    expect(run1.homeDominancePct + run1.awayDominancePct).toBeCloseTo(100, 1);
  });

  it("passes through live momentum points with isLive=true", () => {
    const res = buildFallbackMomentumSeries({
      momentum: [
        { minute: 15, homeMomentum: 72, awayMomentum: 35, delta: 37, homeXg: 0.45, awayXg: 0.1, homeGoals: 1, awayGoals: 0 },
        { minute: 60, homeMomentum: 40, awayMomentum: 78, delta: -38, homeXg: 0.9, awayXg: 0.85, homeGoals: 1, awayGoals: 1 },
      ],
      homeShotMap: makeShotSummary(),
      awayShotMap: makeShotSummary(),
      actionZones: { summary: "", homeZones: [0, 0, 0], awayZones: [0, 0, 0] },
      fixture: {
        name: "Test",
        date: "",
        competition: "",
        opponent: "",
        venue: "",
        homeTeam: "Home",
        awayTeam: "Away",
        homeTeamUid: 0,
        awayTeamUid: 0,
        homeScore: 1,
        awayScore: 1,
        homeShots: 0,
        awayShots: 0,
        homeShotsOnTarget: 0,
        awayShotsOnTarget: 0,
        homePossession: null,
        awayPossession: null,
        managedSide: "home",
        potm: "",
        potmUid: 0,
        potmRefKey: "",
        potmRating: 0,
        summary: "",
        keyFindings: [],
      },
    });

    expect(res.isLive).toBe(true);
    expect(res.peakHomeMinute).toBe(15);
    expect(res.peakAwayMinute).toBe(60);
    expect(res.finalHomeXg).toBeCloseTo(0.9, 2);
  });

  it("summarizes player heat radar grid accurately and synthesizes fallback grid when empty", () => {
    const rightWinger: MatchHeatMapPlayer = {
      side: "home",
      uid: 1001,
      refKey: "p_1001",
      name: "Bukayo Saka",
      position: "AMR",
      squadNumber: 7,
      playerIndex: 9,
      isSub: false,
      avgX: 78,
      avgY: 84,
      passes: 48,
      completionPct: 86,
      rating: 8.4,
      heatGrid: [],
    };
    const radar = computePlayerActivitySummary(rightWinger);
    expect(radar.grid).toHaveLength(6);
    expect(radar.grid[0]).toHaveLength(4);
    expect(radar.attThirdPct).toBeGreaterThan(radar.defThirdPct);
    expect(radar.rightPct).toBeGreaterThan(radar.leftPct);
    expect(radar.primaryThirdVi).toBe("1/3 Tấn công");
    expect(radar.primaryChannelVi).toBe("Hành lang phải");
    expect(clampNumber(Number.NaN, 8, 92)).toBe(8);
    expect(shortPlayerName("Martin Odegaard")).toBe("Odegaard");
  });
});
