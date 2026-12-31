import { describe, expect, it } from "vitest";
import type { TacticsGridCell } from "../../types";
import {
  computeLiveLineupFit,
  computeOptimalBestXI,
  decodeFmPositionMask,
  extractLiveLineupFromGrid,
  extractRoleLabelFromGridTexts,
  type TacticalPlayer,
} from "../tacticalFit";
import {
  comparePhaseZones,
  computePlayerZoneWorkload,
  computeZoneHealth,
  diffZoneSnapshots,
  getZonePitchCenter,
  suggestZoneFixes,
  tacticsZoneKey,
} from "../tacticsZoneInsights";

function makeCell(
  col: number,
  row: number,
  rating: number,
  players: TacticsGridCell["players"] = [],
  score: number | null = rating * 2
): TacticsGridCell {
  return {
    col,
    row,
    rating,
    score,
    secondary: null,
    flag: false,
    summary: "",
    players,
  };
}

describe("tacticsZoneInsights", () => {
  it("computes zone health, flank/line balance, and lopsided warning", () => {
    const cells: TacticsGridCell[] = [];
    for (let col = 0; col < 6; col++) {
      for (let row = 0; row < 5; row++) {
        // Make left flank (row 0,1) weak and right flank (row 3,4) strong
        const rating = row <= 1 ? 2 : row === 2 ? 4 : 5;
        cells.push(makeCell(col, row, rating));
      }
    }

    const health = computeZoneHealth(cells);
    expect(health.total).toBe(30);
    expect(health.evaluated).toBe(30);
    expect(health.majorCount).toBe(12);
    expect(health.clearCount).toBe(18);
    expect(health.strongCount).toBe(12);
    expect(health.flanks.left.pct).toBeLessThan(health.flanks.right.pct);
    expect(health.lopsidedNote).toContain("Cánh trái");
  });

  it("classifies chronic holes, transition risks, and attack gaps across IP and OOP", () => {
    const ip = [
      makeCell(4, 0, 2), // weak IP + weak OOP -> chronic
      makeCell(2, 4, 5), // strong IP + weak OOP -> transition_risk
      makeCell(5, 2, 3), // weak IP + strong OOP -> attack_gap
      makeCell(1, 2, 5), // strong both -> balanced
    ];
    const oop = [
      makeCell(4, 0, 2),
      makeCell(2, 4, 2),
      makeCell(5, 2, 5),
      makeCell(1, 2, 5),
    ];

    const cmp = comparePhaseZones(ip, oop);
    expect(cmp.chronic.map((x) => x.key)).toEqual(["4:0"]);
    expect(cmp.transitionRisks.map((x) => x.key)).toEqual(["2:4"]);
    expect(cmp.attackGaps.map((x) => x.key)).toEqual(["5:2"]);
    expect(cmp.byKey.get("1:2")?.status).toBe("balanced");
  });

  it("aggregates player zone workload and flags overloaded players", () => {
    const cells: TacticsGridCell[] = [
      makeCell(1, 0, 2, [{ uid: 10, name: "Patrick Dorgu", score: 5.5, position: 0, text: "" }]),
      makeCell(2, 0, 2, [{ uid: 10, name: "Patrick Dorgu", score: 6.5, position: 0, text: "" }]),
      makeCell(3, 0, 4, [
        { uid: 10, name: "Patrick Dorgu", score: 7.5, position: 0, text: "" },
        { uid: 20, name: "Kobbie Mainoo", score: 8.0, position: 0, text: "" },
      ]),
    ];

    const workload = computePlayerZoneWorkload(cells);
    expect(workload).toHaveLength(2);
    expect(workload[0].uid).toBe(10);
    expect(workload[0].zoneCount).toBe(3);
    expect(workload[0].majorZoneCount).toBe(2);
    expect(workload[0].overloaded).toBe(true);
    expect(workload[0].avgScore).toBeCloseTo(6.5);
    expect(workload[1].uid).toBe(20);
    expect(workload[1].overloaded).toBe(false);
  });

  it("diffs before/after snapshots accurately", () => {
    const base = [makeCell(4, 0, 2), makeCell(4, 4, 4), makeCell(2, 2, 4)];
    const next = [makeCell(4, 0, 4), makeCell(4, 4, 3), makeCell(2, 2, 4)];

    const diff = diffZoneSnapshots(base, next);
    expect(diff.improvedCount).toBe(1);
    expect(diff.regressedCount).toBe(1);
    expect(diff.unchangedCount).toBe(1);
    expect(diff.netDelta).toBe(1);
    expect(diff.byKey.get("4:0")?.ratingDelta).toBe(2);
    expect(diff.byKey.get("4:4")?.ratingDelta).toBe(-1);
  });

  it("maps pitch centers and suggests concrete role tweaks for nearest slots", () => {
    const topLeft = getZonePitchCenter(5, 0);
    // Matches 100x126 pitch touchlines: x in [2.5, 97.5], y in [2.778, 97.222]
    expect(topLeft.x).toBeCloseTo(12.0, 2);
    expect(topLeft.y).toBeCloseTo(10.648, 2);

    const bottomRight = getZonePitchCenter(0, 4);
    expect(bottomRight.x).toBeCloseTo(88.0, 2);
    expect(bottomRight.y).toBeCloseTo(89.352, 2);

    const center = topLeft;
    expect(center.x).toBeLessThan(20);
    expect(center.y).toBeLessThan(20);

    const mockPlayers: TacticalPlayer[] = [
      { refKey: "p1", uid: 1, name: "Wing Left", position: "AM (L)", positions: ["AML"], ca: 150, pa: 160, age: 23, condition: 95, sharpness: 95, shirtNumber: 11, isGoalkeeper: false, injured: false, suspended: false, attrs: {} },
      { refKey: "p2", uid: 2, name: "Fullback Left", position: "D (L)", positions: ["DL"], ca: 145, pa: 155, age: 22, condition: 95, sharpness: 95, shirtNumber: 3, isGoalkeeper: false, injured: false, suspended: false, attrs: {} },
    ];
    const xi = computeOptimalBestXI(mockPlayers, "4-2-3-1-gegenpress", false, {});
    const suggestions = suggestZoneFixes(makeCell(4, 0, 2), "ip", xi.slots);
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions[0].slotCode).toBe("AML");
    // Default AML in 4-2-3-1 is IF, so wide high IP gap should suggest W (Winger)
    expect(suggestions[0].suggestedRoleId).toBe("W");
    expect(tacticsZoneKey(makeCell(4, 0, 2))).toBe("4:0");
  });

  it("decodes FM27 TacticsGrid position bitmasks, roles, and real 4-2-3-1 lineup", () => {
    expect(decodeFmPositionMask(0x1)?.code).toBe("GK");
    expect(decodeFmPositionMask(0x4)?.code).toBe("DR");
    expect(decodeFmPositionMask(0x8)?.code).toBe("DL");
    expect(decodeFmPositionMask(0x100010)?.code).toBe("DCL");
    expect(decodeFmPositionMask(0x200010)?.code).toBe("DCR");
    expect(decodeFmPositionMask(0x100080)?.code).toBe("DML");
    expect(decodeFmPositionMask(0x200080)?.code).toBe("DMR");
    expect(decodeFmPositionMask(0x800)?.code).toBe("AMR");
    expect(decodeFmPositionMask(0x1000)?.code).toBe("AML");
    expect(decodeFmPositionMask(0x2000)?.code).toBe("AMC");
    expect(decodeFmPositionMask(0x4000)?.code).toBe("ST");

    expect(
      extractRoleLabelFromGridTexts([
        "Leny Yoro phụ trách khu vực này trên sân và vừa rất phù hợp với vai trò ball-playing centre-back vừa phù hợp để ra sân.",
      ])
    ).toBe("ball-playing centre-back");

    const liveCells: TacticsGridCell[] = [
      makeCell(0, 2, 5, [
        { uid: 1, name: "Senne Lammens", score: 8, position: 0x1, text: "phù hợp với vai trò ball-playing goalkeeper và rất thích hợp." },
      ]),
      makeCell(1, 0, 4, [
        { uid: 2, name: "Patrick Dorgu", score: 7, position: 0x8, text: "phù hợp với vai trò Inside full-back và rất phù hợp." },
      ]),
      makeCell(1, 1, 5, [
        { uid: 3, name: "Ayden Heaven", score: 8, position: 0x100010, text: "phù hợp với vai trò Centre-Back và rất phù hợp." },
      ]),
      makeCell(1, 3, 5, [
        { uid: 4, name: "Leny Yoro", score: 8, position: 0x200010, text: "phù hợp với vai trò ball-playing centre-back vừa phù hợp." },
      ]),
      makeCell(1, 4, 4, [
        { uid: 5, name: "Diogo Dalot", score: 7, position: 0x4, text: "phù hợp với vai trò Playmaking Wing-Back vừa phù hợp." },
      ]),
      makeCell(2, 1, 5, [
        { uid: 6, name: "Carlos Baleba", score: 8, position: 0x100080, text: "phù hợp với vai trò tiền vệ phòng ngự vừa rất thích hợp." },
      ]),
      makeCell(2, 3, 5, [
        { uid: 7, name: "Kobbie Mainoo", score: 8, position: 0x200080, text: "phù hợp với vai trò Box-to-Box Midfielder và rất phù hợp." },
      ]),
      makeCell(4, 0, 4, [
        { uid: 8, name: "Matheus Cunha", score: 8, position: 0x1000, text: "phù hợp với vai trò Wide Forward vừa phù hợp." },
      ]),
      makeCell(4, 2, 5, [
        { uid: 9, name: "Bruno Fernandes", score: 9, position: 0x2000, text: "phù hợp với vai trò Advanced Playmaker vừa rất thích hợp." },
      ]),
      makeCell(4, 4, 5, [
        { uid: 10, name: "Bryan Mbeumo", score: 8, position: 0x800, text: "phù hợp với vai trò tiền vệ cánh vừa phù hợp." },
      ]),
      makeCell(5, 2, 5, [
        { uid: 11, name: "Benjamin Šeško", score: 9, position: 0x4000, text: "phù hợp với vai trò centre forward vừa rất thích hợp." },
      ]),
    ];

    const extracted = extractLiveLineupFromGrid(liveCells, "4-2-3-1 Gegenpress");
    expect(extracted).not.toBeNull();
    expect(extracted!.formation.shortName).toBe("4-2-3-1");
    expect(extracted!.starters).toHaveLength(11);
    const byUid = new Map(extracted!.starters.map((s) => [s.uid, s]));
    // Every single live FM27 role maps 1-to-1 to its exact authentic FM27 IP RoleId!
    expect(byUid.get(1)?.inferredRoleId).toBe("BPGK");
    expect(byUid.get(2)?.inferredRoleId).toBe("IFB");
    expect(byUid.get(3)?.inferredRoleId).toBe("CB");
    expect(byUid.get(4)?.inferredRoleId).toBe("BPCB");
    expect(byUid.get(5)?.inferredRoleId).toBe("PWB");
    expect(byUid.get(6)?.inferredRoleId).toBe("DM");
    expect(byUid.get(7)?.inferredRoleId).toBe("BBM");
    expect(byUid.get(8)?.inferredRoleId).toBe("WF");
    expect(byUid.get(9)?.slotId).toBe("AMC");
    expect(byUid.get(9)?.inferredRoleId).toBe("AP");
    expect(byUid.get(9)?.liveRoleLabel).toBe("Advanced Playmaker");
    expect(byUid.get(10)?.inferredRoleId).toBe("W");
    expect(byUid.get(11)?.inferredRoleId).toBe("CF");

    const fit = computeLiveLineupFit(liveCells, "4-2-3-1", [], true);
    expect(fit).not.toBeNull();
    expect(fit!.slots).toHaveLength(11);
    expect(fit!.slots.find((s) => s.slot.id === "AMC")?.starter?.player.name).toBe("Bruno Fernandes");
    expect(fit!.slots.find((s) => s.slot.id === "DCR")?.starter?.player.name).toBe("Leny Yoro");
    expect(fit!.slots.find((s) => s.slot.id === "AMR")?.starter?.player.name).toBe("Bryan Mbeumo");
  });

  it("breaks 99% ceiling ties and honors BestXIStrategy (balanced, meta, chemistry, matchday, youth)", () => {
    const mk = (
      uid: number,
      name: string,
      position: string,
      ca: number,
      pa: number,
      age: number,
      condition: number,
      attrVal: number,
      extraAttrs: Record<string, number> = {}
    ): TacticalPlayer => ({
      refKey: `p_${uid}`,
      uid,
      name,
      position,
      positions: [],
      ca,
      pa,
      age,
      condition,
      sharpness: 95,
      shirtNumber: uid,
      isGoalkeeper: position === "GK",
      injured: false,
      suspended: false,
      hasFullAttrs: true,
      attrs: {
        finishing: attrVal, firstTouch: attrVal, passing: attrVal, dribbling: attrVal,
        technique: attrVal, crossing: attrVal, tackling: attrVal, marking: attrVal,
        heading: attrVal, longShots: attrVal, anticipation: attrVal, bravery: attrVal,
        composure: attrVal, concentration: attrVal, decisions: attrVal, determination: attrVal,
        flair: attrVal, offTheBall: attrVal, positioning: attrVal, teamwork: attrVal,
        vision: attrVal, workRate: attrVal, aggression: attrVal, acceleration: attrVal,
        agility: attrVal, balance: attrVal, jumpingReach: attrVal, naturalFitness: attrVal,
        pace: attrVal, stamina: attrVal, strength: attrVal,
        ...extraAttrs,
      },
    });

    // Both hit 99% display ceiling at AMC, but Superstar has CA 193 & avg 19 vs Good CA 175 & avg 17.5
    const starAmc = mk(1, "Superstar AMC", "AM (C)", 193, 200, 26, 98, 19);
    const goodAmc = mk(2, "Good AMC", "AM (C)", 175, 185, 25, 98, 17, { vision: 19, passing: 18 });
    const tiredStar = mk(3, "Tired ST", "ST (C)", 188, 195, 27, 72, 18);
    const freshSt = mk(4, "Fresh ST", "ST (C)", 178, 185, 24, 100, 17);
    const wonderkidSt = mk(5, "Wonderkid ST", "ST (C)", 162, 198, 19, 98, 15);

    // Use a focused 2-slot customFormation (AMC + ST) so players genuinely compete for their natural slots
    const twoSlotFormation = {
      id: "4-2-3-1-gegenpress" as const,
      name: "Test 2-slot",
      shortName: "Test",
      styleTagVi: "Test",
      descriptionVi: "Test",
      slots: [
        { id: "AMC", code: "AMC" as const, canonicalPos: "AMC" as const, labelVi: "AMC", x: 50, y: 34, defaultRole: "AP" as const, allowedRoles: ["AP" as const] },
        { id: "ST", code: "ST" as const, canonicalPos: "ST" as const, labelVi: "ST", x: 50, y: 14, defaultRole: "CF" as const, allowedRoles: ["CF" as const] },
      ],
    };

    const balanced = computeOptimalBestXI(
      [goodAmc, starAmc, freshSt],
      "4-2-3-1-gegenpress",
      true,
      {},
      { strategy: "balanced", customFormation: twoSlotFormation }
    );
    expect(balanced.slots.find((s) => s.slot.id === "AMC")?.starter?.player.uid).toBe(1);

    const matchday = computeOptimalBestXI(
      [starAmc, tiredStar, freshSt],
      "4-2-3-1-gegenpress",
      true,
      {},
      { strategy: "matchday", customFormation: twoSlotFormation }
    );
    expect(matchday.slots.find((s) => s.slot.id === "ST")?.starter?.player.uid).toBe(4);

    const youth = computeOptimalBestXI(
      [starAmc, tiredStar, wonderkidSt],
      "4-2-3-1-gegenpress",
      true,
      {},
      { strategy: "youth", customFormation: twoSlotFormation }
    );
    expect(youth.slots.find((s) => s.slot.id === "ST")?.starter?.player.uid).toBe(5);

    const closeStarAmc = mk(6, "Close Unlinked AMC", "AM (C)", 186, 192, 25, 98, 18);
    const linkedAmc = mk(7, "Linked AMC", "AM (C)", 182, 190, 26, 98, 17, { passing: 19, vision: 19, technique: 19 });

    const chemistry = computeOptimalBestXI(
      [linkedAmc, closeStarAmc, freshSt],
      "4-2-3-1-gegenpress",
      true,
      {},
      {
        strategy: "chemistry",
        customFormation: twoSlotFormation,
        partnerships: [{ index: 0, uid1: 7, dbIndex1: 7, uid2: 4, dbIndex2: 4, fields: [0, 0, 11400, 40, 80, 10] }],
        liveSlotByUid: new Map([[7, "AMC"]]),
      }
    );
    expect(chemistry.slots.find((s) => s.slot.id === "AMC")?.starter?.player.uid).toBe(7);

    // Manual playerOverride in computeOptimalBestXI locks chosen player and keeps natural specialists in position
    const locked = computeOptimalBestXI(
      [goodAmc, starAmc, freshSt],
      "4-2-3-1-gegenpress",
      true,
      {},
      {
        strategy: "balanced",
        customFormation: twoSlotFormation,
        playerOverrides: { AMC: goodAmc.refKey },
      }
    );
    expect(locked.slots.find((s) => s.slot.id === "AMC")?.starter?.player.uid).toBe(2);
    // Pure AM (C) without ST familiarity must NOT displace natural ST (uid 4)
    expect(locked.slots.find((s) => s.slot.id === "ST")?.starter?.player.uid).toBe(4);
    expect(locked.slots.find((s) => s.slot.id === "AMC")?.allCandidates?.length).toBe(3);

    // Versatile AM (C) / ST (C) star displaced from AMC cleanly re-optimizes into ST
    const hybridStar = mk(8, "Hybrid AMC/ST", "AM (C), ST (C)", 193, 200, 26, 98, 19);
    const lockedHybrid = computeOptimalBestXI(
      [goodAmc, hybridStar, freshSt],
      "4-2-3-1-gegenpress",
      true,
      {},
      {
        strategy: "balanced",
        customFormation: twoSlotFormation,
        playerOverrides: { AMC: goodAmc.refKey },
      }
    );
    expect(lockedHybrid.slots.find((s) => s.slot.id === "AMC")?.starter?.player.uid).toBe(2);
    expect(lockedHybrid.slots.find((s) => s.slot.id === "ST")?.starter?.player.uid).toBe(8);
  });

  it("suggestZoneFixes filters opposite-flank slots and prioritizes zone-covering starters", () => {
    const leftFlankWeakCell = makeCell(3, 0, 2, [
      { uid: 101, name: "Left Winger", score: 4, position: 0x1000, text: "" },
    ]);
    const assignments = [
      {
        slot: {
          id: "AML",
          code: "AML",
          canonicalPos: "AML",
          labelVi: "Cánh trái",
          x: 18,
          y: 34,
          defaultRole: "IF",
          allowedRoles: ["W", "IF", "IW"],
        },
        roleId: "IF",
        starter: { player: { uid: 101, name: "Left Winger" } },
      },
      {
        slot: {
          id: "AMR",
          code: "AMR",
          canonicalPos: "AMR",
          labelVi: "Cánh phải",
          x: 82,
          y: 34,
          defaultRole: "IF",
          allowedRoles: ["W", "IF", "IW"],
        },
        roleId: "IF",
        starter: { player: { uid: 202, name: "Right Winger" } },
      },
      {
        slot: {
          id: "DL",
          code: "DL",
          canonicalPos: "DL",
          labelVi: "Hậu vệ trái",
          x: 16,
          y: 74,
          defaultRole: "FB",
          allowedRoles: ["FB", "WB", "IWB"],
        },
        roleId: "FB",
        starter: { player: { uid: 103, name: "Left Back" } },
      },
    ] as unknown as Parameters<typeof suggestZoneFixes>[2];

    const fixes = suggestZoneFixes(leftFlankWeakCell, "ip", assignments);
    expect(fixes.length).toBeGreaterThan(0);
    // Right-flank AMR must NEVER be suggested for a left-flank (row 0) gap
    expect(fixes.some((f) => f.slotId === "AMR")).toBe(false);
    // Starter actually present in the cell (AML) should be prioritized first
    expect(fixes[0].slotId).toBe("AML");
  });
});
