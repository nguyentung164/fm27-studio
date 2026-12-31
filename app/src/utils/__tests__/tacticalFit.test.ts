import { describe, it, expect } from "vitest";
import {
  FORMATIONS,
  TACTICAL_ROLES,
  buildFallbackTacticsFromSquad,
  computeOptimalBestXI,
  detectFormationId,
  gradeFromScore,
  normalizePercentStat,
  parsePlayerPositions,
  scorePlayerForRole,
  type PlayerAttrs,
  type RoleId,
  type TacticalPlayer,
} from "../tacticalFit";
import type { SquadPlayer } from "../../types";

function makeFullAttrs(
  base: number,
  overrides: Partial<PlayerAttrs> = {}
): PlayerAttrs {
  return {
    // Technical (14)
    finishing: base,
    firstTouch: base,
    passing: base,
    dribbling: base,
    technique: base,
    crossing: base,
    tackling: base,
    marking: base,
    heading: base,
    longShots: base,
    corners: base,
    freeKickTaking: base,
    penaltyTaking: base,
    longThrows: base,
    // Mental (14)
    anticipation: base,
    bravery: base,
    composure: base,
    concentration: base,
    decisions: base,
    determination: base,
    flair: base,
    leadership: base,
    offTheBall: base,
    positioning: base,
    teamwork: base,
    vision: base,
    workRate: base,
    aggression: base,
    // Physical (8)
    acceleration: base,
    agility: base,
    balance: base,
    jumpingReach: base,
    naturalFitness: base,
    pace: base,
    stamina: base,
    strength: base,
    // Goalkeeping (11)
    reflexes: base,
    oneOnOnes: base,
    handling: base,
    aerialReach: base,
    commandOfArea: base,
    communication: base,
    kicking: base,
    throwing: base,
    rushingOut: base,
    eccentricity: base,
    punching: base,
    ...overrides,
  };
}

function attrsForRole(
  roleId: RoleId,
  keyVal = 17,
  prefVal = 15,
  baseVal = 7
): PlayerAttrs {
  const role = TACTICAL_ROLES[roleId];
  const overrides: Partial<PlayerAttrs> = {};
  for (const attr of role.preferredAttrs) {
    overrides[attr] = prefVal;
  }
  for (const attr of role.keyAttrs) {
    overrides[attr] = keyVal;
  }
  return makeFullAttrs(baseVal, overrides);
}

function makeTacticalPlayer(
  overrides: Partial<TacticalPlayer> & Pick<TacticalPlayer, "refKey" | "uid" | "name" | "position">
): TacticalPlayer {
  return {
    age: 25,
    positions: [],
    isGoalkeeper: false,
    ca: 160,
    pa: 170,
    condition: 96,
    sharpness: 92,
    injured: false,
    suspended: false,
    shirtNumber: 1,
    attrs: makeFullAttrs(10),
    hasFullAttrs: true,
    ...overrides,
  };
}

describe("tacticalFit — position parser & role rating engine", () => {
  it("parses FM composite and Vietnamese position strings accurately", () => {
    const wingback = parsePlayerPositions("D/WB (RL)");
    expect(wingback.has("DL")).toBe(true);
    expect(wingback.has("DR")).toBe(true);
    expect(wingback.has("WBL")).toBe(true);
    expect(wingback.has("WBR")).toBe(true);
    expect(wingback.has("GK")).toBe(false);

    const attacker = parsePlayerPositions("M/AM (RLC), ST (C)");
    expect(attacker.has("ML")).toBe(true);
    expect(attacker.has("MR")).toBe(true);
    expect(attacker.has("MC")).toBe(true);
    expect(attacker.has("AML")).toBe(true);
    expect(attacker.has("AMR")).toBe(true);
    expect(attacker.has("AMC")).toBe(true);
    expect(attacker.has("ST")).toBe(true);

    const vnGk = parsePlayerPositions("Thủ môn");
    expect(vnGk.has("GK")).toBe(true);

    const vnCb = parsePlayerPositions("Trung vệ");
    expect(vnCb.has("DC")).toBe(true);
  });

  it("scores specialists highly across key FM27 roles (GK, BPCB, WB, DLP, BBM, IF, CF) using real 47-attr profiles", () => {
    const cases: Array<{
      roleId: RoleId;
      position: string;
      slotPos: "GK" | "DC" | "DL" | "DM" | "MC" | "AML" | "ST";
      mismatchRole: RoleId;
      isGoalkeeper?: boolean;
    }> = [
      { roleId: "GK", position: "GK", slotPos: "GK", mismatchRole: "CF", isGoalkeeper: true },
      { roleId: "BPCB", position: "DC", slotPos: "DC", mismatchRole: "IF" },
      { roleId: "WB", position: "D/WB (L)", slotPos: "DL", mismatchRole: "CB" },
      { roleId: "DLP", position: "DM", slotPos: "DM", mismatchRole: "GK" },
      { roleId: "BBM", position: "DM", slotPos: "DM", mismatchRole: "GK" },
      { roleId: "IF", position: "AML", slotPos: "AML", mismatchRole: "CB" },
      { roleId: "CF", position: "ST", slotPos: "ST", mismatchRole: "BPCB" },
    ];

    for (const tc of cases) {
      const player = makeTacticalPlayer({
        refKey: `spec_${tc.roleId}`,
        uid: 1000,
        name: `Specialist ${tc.roleId}`,
        position: tc.position,
        isGoalkeeper: tc.isGoalkeeper,
        attrs: attrsForRole(tc.roleId, 17, 15, 6),
      });

      const naturalFit = scorePlayerForRole(player, tc.roleId, tc.slotPos);
      const mismatchFit = scorePlayerForRole(player, tc.mismatchRole);

      expect(naturalFit.isEstimated).toBe(false);
      expect(naturalFit.familiarity).toBe("natural");
      expect(naturalFit.positionBonus).toBe(5);
      expect(naturalFit.score).toBeGreaterThanOrEqual(85);
      expect(naturalFit.grade).toBe("S");
      expect(naturalFit.score).toBeGreaterThan(mismatchFit.score + 20);
    }
  });

  it("heavily penalizes outfielders in GK slot and pure GKs in outfield slots", () => {
    const gk = makeTacticalPlayer({
      refKey: "gk_1",
      uid: 1,
      name: "Alisson",
      position: "GK",
      isGoalkeeper: true,
      attrs: attrsForRole("GK", 18, 16, 6),
    });
    const striker = makeTacticalPlayer({
      refKey: "st_1",
      uid: 2,
      name: "Haaland",
      position: "ST",
      attrs: attrsForRole("CF", 18, 16, 6),
    });

    const gkAsStriker = scorePlayerForRole(gk, "CF", "ST");
    const strikerAsGk = scorePlayerForRole(striker, "GK", "GK");

    expect(gkAsStriker.familiarity).toBe("out_of_position");
    expect(gkAsStriker.positionBonus).toBe(-68);
    expect(gkAsStriker.score).toBeLessThan(30);

    expect(strikerAsGk.familiarity).toBe("out_of_position");
    expect(strikerAsGk.positionBonus).toBe(-68);
    expect(strikerAsGk.score).toBeLessThan(30);
  });

  it("maps scores cleanly to FitGrade tiers", () => {
    expect(gradeFromScore(92)).toBe("S");
    expect(gradeFromScore(85)).toBe("S");
    expect(gradeFromScore(78)).toBe("A");
    expect(gradeFromScore(68)).toBe("B");
    expect(gradeFromScore(56)).toBe("C");
    expect(gradeFromScore(40)).toBe("D");
  });
});

describe("tacticalFit — strengths vs weaknesses non-overlap regression", () => {
  it("never duplicates attribute keys or labels between top strengths and gaps on varied profiles", () => {
    const player = makeTacticalPlayer({
      refKey: "p_varied",
      uid: 201,
      name: "Varied Midfielder",
      position: "MC",
      attrs: makeFullAttrs(12, {
        passing: 19,
        vision: 18,
        technique: 17,
        firstTouch: 16,
        decisions: 15,
        tackling: 8,
        positioning: 7,
        balance: 9,
      }),
    });

    const fit = scorePlayerForRole(player, "DLP", "MC");
    expect(fit.strengths.length).toBe(3);
    expect(fit.gaps.length).toBe(2);

    const strengthKeys = new Set(fit.strengths.map((s) => s.attr));
    const strengthLabels = new Set(fit.strengths.map((s) => s.labelVi));
    for (const gap of fit.gaps) {
      expect(strengthKeys.has(gap.attr)).toBe(false);
      expect(strengthLabels.has(gap.labelVi)).toBe(false);
    }
  });

  it("returns empty gaps with zero overlap when all attributes are flat/uniform", () => {
    const flatPlayer = makeTacticalPlayer({
      refKey: "p_flat",
      uid: 202,
      name: "Uniform Player",
      position: "ST",
      attrs: makeFullAttrs(14),
      hasFullAttrs: true,
    });

    const fit = scorePlayerForRole(flatPlayer, "CF", "ST");
    expect(fit.strengths.length).toBe(3);
    expect(fit.gaps).toEqual([]);
  });

  it("returns empty gaps in CA-estimated fallback mode (no full attributes)", () => {
    const estPlayer = makeTacticalPlayer({
      refKey: "p_est",
      uid: 203,
      name: "Estimated Striker",
      position: "ST",
      ca: 155,
      pa: 170,
      attrs: {},
      hasFullAttrs: false,
    });

    const fit = scorePlayerForRole(estPlayer, "CF", "ST");
    expect(fit.isEstimated).toBe(true);
    expect(fit.gaps).toEqual([]);
  });
});

describe("tacticalFit — Hungarian Best XI 1-column offset regression", () => {
  function buildDistinct433Squad(): TacticalPlayer[] {
    return [
      makeTacticalPlayer({
        refKey: "p_gk",
        uid: 1,
        name: "Natural GK",
        position: "GK",
        isGoalkeeper: true,
        ca: 168,
        attrs: attrsForRole("BPGK", 17, 15, 5),
      }),
      makeTacticalPlayer({
        refKey: "p_dl",
        uid: 2,
        name: "Natural DL",
        position: "DL",
        ca: 162,
        attrs: attrsForRole("WB", 17, 15, 6),
      }),
      makeTacticalPlayer({
        refKey: "p_dcl",
        uid: 3,
        name: "Natural BPCB",
        position: "DC",
        ca: 167,
        attrs: makeFullAttrs(7, {
          ...attrsForRole("BPCB", 17, 15, 7),
          passing: 19,
          composure: 18,
          vision: 17,
        }),
      }),
      makeTacticalPlayer({
        refKey: "p_dcr",
        uid: 4,
        name: "Natural CB",
        position: "DC",
        ca: 165,
        attrs: makeFullAttrs(7, {
          ...attrsForRole("CB", 17, 15, 7),
          passing: 9,
          vision: 8,
          heading: 19,
          marking: 18,
          tackling: 18,
        }),
      }),
      makeTacticalPlayer({
        refKey: "p_dr",
        uid: 5,
        name: "Natural DR",
        position: "DR",
        ca: 163,
        attrs: attrsForRole("FB", 17, 15, 6),
      }),
      makeTacticalPlayer({
        refKey: "p_dm",
        uid: 6,
        name: "Natural DM",
        position: "DM",
        ca: 170,
        attrs: attrsForRole("DM", 17, 15, 6),
      }),
      makeTacticalPlayer({
        refKey: "p_mcl",
        uid: 7,
        name: "Natural CHM",
        position: "MC",
        ca: 166,
        attrs: makeFullAttrs(7, {
          ...attrsForRole("CHM", 17, 15, 7),
          dribbling: 19,
          offTheBall: 19,
          acceleration: 18,
          tackling: 8,
        }),
      }),
      makeTacticalPlayer({
        refKey: "p_mcr",
        uid: 8,
        name: "Natural CM",
        position: "MC",
        ca: 164,
        attrs: makeFullAttrs(7, {
          ...attrsForRole("CM", 17, 15, 7),
          tackling: 19,
          decisions: 19,
          teamwork: 19,
          dribbling: 8,
        }),
      }),
      makeTacticalPlayer({
        refKey: "p_aml",
        uid: 9,
        name: "Natural AML",
        position: "AML",
        ca: 169,
        attrs: attrsForRole("IF", 17, 15, 6),
      }),
      makeTacticalPlayer({
        refKey: "p_amr",
        uid: 10,
        name: "Natural AMR",
        position: "AMR",
        ca: 168,
        attrs: attrsForRole("IW", 17, 15, 6),
      }),
      makeTacticalPlayer({
        refKey: "p_st",
        uid: 11,
        name: "Natural ST",
        position: "ST",
        ca: 172,
        attrs: attrsForRole("CF", 18, 16, 6),
      }),
    ];
  }

  it("assigns all 11 natural players to their EXACT slots with zero 1-column shift (11-man squad)", () => {
    const squad = buildDistinct433Squad();
    const res = computeOptimalBestXI(squad, "4-3-3-dm-wide", true);

    const bySlot = new Map(res.slots.map((s) => [s.slot.id, s]));

    expect(bySlot.get("GK")?.starter?.player.refKey).toBe("p_gk");
    expect(bySlot.get("DL")?.starter?.player.refKey).toBe("p_dl");
    expect(bySlot.get("DCL")?.starter?.player.refKey).toBe("p_dcl");
    expect(bySlot.get("DCR")?.starter?.player.refKey).toBe("p_dcr");
    expect(bySlot.get("DR")?.starter?.player.refKey).toBe("p_dr");
    expect(bySlot.get("DM")?.starter?.player.refKey).toBe("p_dm");
    expect(bySlot.get("MCL")?.starter?.player.refKey).toBe("p_mcl");
    expect(bySlot.get("MCR")?.starter?.player.refKey).toBe("p_mcr");
    expect(bySlot.get("AML")?.starter?.player.refKey).toBe("p_aml");
    expect(bySlot.get("AMR")?.starter?.player.refKey).toBe("p_amr");
    expect(bySlot.get("ST")?.starter?.player.refKey).toBe("p_st");

    const assignedKeys = res.slots
      .map((s) => s.starter?.player.refKey)
      .filter((k): k is string => Boolean(k));
    expect(new Set(assignedKeys).size).toBe(11);
    expect(res.overallFit).toBeGreaterThanOrEqual(88);
    expect(res.overallGrade).toBe("S");
    for (const slot of res.slots) {
      expect(slot.starter?.familiarity).toBe("natural");
    }
  });

  it("remains invariant when squad order is rotated/reversed and bench players are added (15-man rectangular matrix)", () => {
    const starters = buildDistinct433Squad();
    const bench: TacticalPlayer[] = [
      makeTacticalPlayer({
        refKey: "b_gk",
        uid: 101,
        name: "Backup GK",
        position: "GK",
        isGoalkeeper: true,
        ca: 132,
        attrs: attrsForRole("GK", 13, 12, 6),
      }),
      makeTacticalPlayer({
        refKey: "b_dc",
        uid: 102,
        name: "Backup DC",
        position: "DC",
        ca: 134,
        attrs: attrsForRole("CB", 13, 12, 6),
      }),
      makeTacticalPlayer({
        refKey: "b_mc",
        uid: 103,
        name: "Backup MC",
        position: "MC",
        ca: 135,
        attrs: attrsForRole("CM", 13, 12, 6),
      }),
      makeTacticalPlayer({
        refKey: "b_st",
        uid: 104,
        name: "Backup ST",
        position: "ST",
        ca: 136,
        attrs: attrsForRole("CF", 13, 12, 6),
      }),
    ];

    // Rotate & interleave so GK is NOT at column 0 and slots don't align with array index
    const shuffled = [
      bench[0],
      starters[10], // ST
      starters[5], // DM
      bench[1],
      starters[1], // DL
      starters[8], // AML
      starters[0], // GK buried in middle
      starters[4], // DR
      bench[2],
      starters[3], // DCR
      starters[9], // AMR
      starters[2], // DCL
      starters[7], // MCR
      bench[3],
      starters[6], // MCL
    ];

    const res = computeOptimalBestXI(shuffled, "4-3-3-dm-wide", true);
    const bySlot = new Map(res.slots.map((s) => [s.slot.id, s]));

    expect(bySlot.get("GK")?.starter?.player.refKey).toBe("p_gk");
    expect(bySlot.get("DL")?.starter?.player.refKey).toBe("p_dl");
    expect(bySlot.get("DCL")?.starter?.player.refKey).toBe("p_dcl");
    expect(bySlot.get("DCR")?.starter?.player.refKey).toBe("p_dcr");
    expect(bySlot.get("DR")?.starter?.player.refKey).toBe("p_dr");
    expect(bySlot.get("DM")?.starter?.player.refKey).toBe("p_dm");
    expect(bySlot.get("MCL")?.starter?.player.refKey).toBe("p_mcl");
    expect(bySlot.get("MCR")?.starter?.player.refKey).toBe("p_mcr");
    expect(bySlot.get("AML")?.starter?.player.refKey).toBe("p_aml");
    expect(bySlot.get("AMR")?.starter?.player.refKey).toBe("p_amr");
    expect(bySlot.get("ST")?.starter?.player.refKey).toBe("p_st");
    expect(res.benchPlayers.map((p) => p.refKey).sort()).toEqual([
      "b_dc",
      "b_gk",
      "b_mc",
      "b_st",
    ]);
  });

  it("assigns all 11 natural 4-2-3-1 specialists (including AMC & dual DM) without column shift", () => {
    const squad4231: TacticalPlayer[] = [
      makeTacticalPlayer({ refKey: "k_st", uid: 311, name: "CF", position: "ST", attrs: attrsForRole("CF", 18, 16, 6) }),
      makeTacticalPlayer({ refKey: "k_amc", uid: 309, name: "AP", position: "AMC", attrs: attrsForRole("AP", 18, 16, 6) }),
      makeTacticalPlayer({ refKey: "k_aml", uid: 308, name: "IF", position: "AML", attrs: attrsForRole("IF", 18, 16, 6) }),
      makeTacticalPlayer({ refKey: "k_amr", uid: 310, name: "IW", position: "AMR", attrs: attrsForRole("IW", 18, 16, 6) }),
      makeTacticalPlayer({ refKey: "k_dml", uid: 306, name: "DLP", position: "DM", attrs: makeFullAttrs(6, { ...attrsForRole("DLP", 18, 16, 6), vision: 19, passing: 19, tackling: 11 }) }),
      makeTacticalPlayer({ refKey: "k_dmr", uid: 307, name: "DM", position: "DM", attrs: makeFullAttrs(6, { ...attrsForRole("DM", 18, 16, 6), concentration: 19, positioning: 19, tackling: 19, vision: 9 }) }),
      makeTacticalPlayer({ refKey: "k_dl", uid: 302, name: "DL", position: "DL", attrs: attrsForRole("WB", 17, 15, 6) }),
      makeTacticalPlayer({ refKey: "k_dcl", uid: 303, name: "BPCB", position: "DC", attrs: makeFullAttrs(6, { ...attrsForRole("BPCB", 17, 15, 6), passing: 19, composure: 18 }) }),
      makeTacticalPlayer({ refKey: "k_dcr", uid: 304, name: "CB", position: "DC", attrs: makeFullAttrs(6, { ...attrsForRole("CB", 17, 15, 6), passing: 8, heading: 19 }) }),
      makeTacticalPlayer({ refKey: "k_dr", uid: 305, name: "DR", position: "DR", attrs: attrsForRole("WB", 17, 15, 6) }),
      makeTacticalPlayer({ refKey: "k_gk", uid: 301, name: "BPGK", position: "GK", isGoalkeeper: true, attrs: attrsForRole("BPGK", 18, 16, 5) }),
    ];

    const res = computeOptimalBestXI(squad4231, "4-2-3-1-gegenpress", true);
    const bySlot = new Map(res.slots.map((s) => [s.slot.id, s.starter?.player.refKey]));

    expect(bySlot.get("GK")).toBe("k_gk");
    expect(bySlot.get("DL")).toBe("k_dl");
    expect(bySlot.get("DCL")).toBe("k_dcl");
    expect(bySlot.get("DCR")).toBe("k_dcr");
    expect(bySlot.get("DR")).toBe("k_dr");
    expect(bySlot.get("DML")).toBe("k_dml");
    expect(bySlot.get("DMR")).toBe("k_dmr");
    expect(bySlot.get("AML")).toBe("k_aml");
    expect(bySlot.get("AMC")).toBe("k_amc");
    expect(bySlot.get("AMR")).toBe("k_amr");
    expect(bySlot.get("ST")).toBe("k_st");
    expect(res.overallFit).toBeGreaterThanOrEqual(88);
  });
});

describe("tacticalFit — formation switching, overrides & edge cases", () => {
  it("detects formations from raw FM strings with clean default fallback", () => {
    expect(detectFormationId("4-3-3 DM Wide")).toBe("4-3-3-dm-wide");
    expect(detectFormationId("3-4-2-1")).toBe("3-4-2-1-amorim");
    expect(detectFormationId("5-2-2-1 WB")).toBe("3-4-2-1-amorim");
    expect(detectFormationId("4-4-2 Diamond")).toBe("4-4-2-classic");
    expect(detectFormationId("5-3-2 Wingbacks")).toBe("3-5-2-wingbacks");
    expect(detectFormationId("4-2-2-2")).toBe("4-2-2-2-narrow");
    expect(detectFormationId(undefined)).toBe("4-2-3-1-gegenpress");
    expect(detectFormationId("Unknown Formation")).toBe("4-2-3-1-gegenpress");
  });

  it("handles switching formations, role overrides, and excluding injured/suspended players", () => {
    const gk = makeTacticalPlayer({
      refKey: "gk",
      uid: 1,
      name: "GK",
      position: "GK",
      isGoalkeeper: true,
      attrs: attrsForRole("GK", 17, 15, 6),
    });
    const st1 = makeTacticalPlayer({
      refKey: "st1",
      uid: 2,
      name: "Target Man",
      position: "ST",
      attrs: attrsForRole("TF", 18, 15, 6),
    });
    const st2 = makeTacticalPlayer({
      refKey: "st2",
      uid: 3,
      name: "Injured Star",
      position: "ST",
      injured: true,
      attrs: attrsForRole("CF", 19, 17, 8),
    });

    const res442 = computeOptimalBestXI(
      [gk, st1, st2],
      "4-4-2-classic",
      true,
      { STL: "TF" }
    );
    expect(res442.formation.id).toBe(FORMATIONS["4-4-2-classic"].id);
    expect(res442.unavailablePlayers.map((p) => p.refKey)).toEqual(["st2"]);

    const stlSlot = res442.slots.find((s) => s.slot.id === "STL");
    expect(stlSlot?.roleId).toBe("TF");
    expect(stlSlot?.starter?.player.refKey).toBe("st1");

    const gkSlot = res442.slots.find((s) => s.slot.id === "GK");
    expect(gkSlot?.starter?.player.refKey).toBe("gk");

    // Only 2 eligible players -> exactly 2 assigned starters, 9 empty critical slots
    const assigned = res442.slots.filter((s) => s.starter !== null);
    expect(assigned.length).toBe(2);
    expect(res442.criticalCount).toBeGreaterThanOrEqual(9);
  });

  it("handles empty squad safely without throwing", () => {
    const res = computeOptimalBestXI([], "4-2-3-1-gegenpress", true);
    expect(res.slots).toHaveLength(11);
    expect(res.overallFit).toBe(0);
    expect(res.avgCa).toBe(0);
    expect(res.criticalCount).toBe(11);
    expect(res.benchPlayers).toEqual([]);
    expect(res.recruitmentGaps).toHaveLength(11);
  });

  it("adapts SquadPlayer[] via buildFallbackTacticsFromSquad and normalizes 0..10000 stats", () => {
    expect(normalizePercentStat(9400)).toBe(94);
    expect(normalizePercentStat(82)).toBe(82);
    expect(normalizePercentStat(0)).toBe(0);
    expect(normalizePercentStat(undefined)).toBe(0);

    const squad: SquadPlayer[] = [
      {
        refKey: "sq_1",
        uid: 501,
        name: "Declan Rice",
        sortName: "Rice",
        ca: 168,
        pa: 175,
        height: 188,
        squadNumber: 41,
        position: "DM, M (C)",
        age: 26,
        condition: 9300,
        sharpness: 8800,
        isInjured: false,
        suspensions: 1,
      },
    ];

    const fallback = buildFallbackTacticsFromSquad(squad, "Arsenal");
    expect(fallback.ok).toBe(true);
    expect(fallback.source).toBe("fallback");
    expect(fallback.clubName).toBe("Arsenal");
    expect(fallback.players).toHaveLength(1);
    expect(fallback.players[0].condition).toBe(93);
    expect(fallback.players[0].sharpness).toBe(88);
    expect(fallback.players[0].suspended).toBe(true);
    expect(fallback.players[0].positions).toContain("DM");
    expect(fallback.players[0].positions).toContain("MC");
  });
});

describe("tacticalFit — FM27 authentic position familiarity, RAM ratings & footedness", () => {
  it("parses slash multi-clauses and Vietnamese FM27 position notations accurately", () => {
    const slashAtt = parsePlayerPositions("AM (RL) / ST (C)");
    expect(slashAtt.has("AML")).toBe(true);
    expect(slashAtt.has("AMR")).toBe(true);
    expect(slashAtt.has("ST")).toBe(true);
    expect(slashAtt.has("AMC")).toBe(false);

    const slashCbDm = parsePlayerPositions("D (C) / DM");
    expect(slashCbDm.has("DC")).toBe(true);
    expect(slashCbDm.has("DM")).toBe(true);
    expect(slashCbDm.has("DL")).toBe(false);

    const vnCb = parsePlayerPositions("HV (G)");
    expect(vnCb.has("DC")).toBe(true);

    const vnWingSt = parsePlayerPositions("TVTC (TP) / TĐ (G)");
    expect(vnWingSt.has("AML")).toBe(true);
    expect(vnWingSt.has("AMR")).toBe(true);
    expect(vnWingSt.has("ST")).toBe(true);
  });

  it("rejects left-footed LB/LCB (Luke Shaw profile) at DCR in favor of a natural right-footed CB", () => {
    const lukeShaw = makeTacticalPlayer({
      refKey: "p_shaw",
      uid: 901,
      name: "Luke Shaw",
      position: "D (LC), WB (L)",
      naturalPosition: "DL",
      leftFoot: 20,
      rightFoot: 7,
      positionRatings: { DL: 20, WBL: 18, DC: 15, DR: 3 },
      ca: 162,
      attrs: makeFullAttrs(13, {
        ...attrsForRole("BPCB", 15, 14, 13),
        passing: 16,
        composure: 16,
        technique: 15,
      }),
    });

    const rightCb = makeTacticalPlayer({
      refKey: "p_deligt",
      uid: 902,
      name: "Matthijs de Ligt",
      position: "D (C)",
      naturalPosition: "DC",
      leftFoot: 9,
      rightFoot: 20,
      positionRatings: { DC: 20, DL: 4, DR: 6 },
      ca: 158,
      attrs: makeFullAttrs(12, {
        ...attrsForRole("BPCB", 15, 14, 12),
        passing: 14,
        composure: 15,
      }),
    });

    const shawAtDcr = scorePlayerForRole(lukeShaw, "BPCB", "DC", "DCR");
    const cbAtDcr = scorePlayerForRole(rightCb, "BPCB", "DC", "DCR");

    expect(shawAtDcr.familiarity).toBe("accomplished");
    expect(shawAtDcr.positionRating).toBe(15);
    expect(shawAtDcr.isWrongFoot).toBe(true);
    expect(shawAtDcr.footBonus).toBeLessThan(0);

    expect(cbAtDcr.familiarity).toBe("natural");
    expect(cbAtDcr.positionRating).toBe(20);
    expect(cbAtDcr.isWrongFoot).toBe(false);
    expect(cbAtDcr.footBonus).toBeGreaterThan(0);
    expect(cbAtDcr.score).toBeGreaterThan(shawAtDcr.score + 8);

    // Even WITHOUT RAM foot/positionRatings (older Bridge fallback), inferred left-flank Shaw still loses DCR
    const shawLegacy = makeTacticalPlayer({
      refKey: "p_shaw_legacy",
      uid: 903,
      name: "Luke Shaw Legacy",
      position: "D (LC), WB (L)",
      naturalPosition: "DL",
      ca: 162,
      attrs: lukeShaw.attrs,
    });
    const cbLegacy = makeTacticalPlayer({
      refKey: "p_cb_legacy",
      uid: 904,
      name: "Natural CB Legacy",
      position: "D (C)",
      naturalPosition: "DC",
      ca: 158,
      attrs: rightCb.attrs,
    });
    const shawLegacyAtDcr = scorePlayerForRole(shawLegacy, "BPCB", "DC", "DCR");
    const cbLegacyAtDcr = scorePlayerForRole(cbLegacy, "BPCB", "DC", "DCR");
    expect(shawLegacyAtDcr.isWrongFoot).toBe(true);
    expect(cbLegacyAtDcr.score).toBeGreaterThan(shawLegacyAtDcr.score + 6);
  });

  it("places left-footed CB at DCL and right-footed CB at DCR automatically in Best XI", () => {
    const leftCb = makeTacticalPlayer({
      refKey: "p_lcb",
      uid: 911,
      name: "Lisandro Martinez",
      position: "D (C)",
      naturalPosition: "DC",
      leftFoot: 20,
      rightFoot: 8,
      positionRatings: { DC: 20 },
      ca: 164,
      attrs: attrsForRole("BPCB", 16, 15, 11),
    });
    const rightCb = makeTacticalPlayer({
      refKey: "p_rcb",
      uid: 912,
      name: "Leny Yoro",
      position: "D (C)",
      naturalPosition: "DC",
      leftFoot: 8,
      rightFoot: 20,
      positionRatings: { DC: 20 },
      ca: 164,
      attrs: attrsForRole("BPCB", 16, 15, 11),
    });

    const cbPairFormation = {
      id: "4-2-3-1-gegenpress" as const,
      name: "CB Pair Test",
      shortName: "CB",
      styleTagVi: "CB",
      descriptionVi: "CB",
      slots: [
        { id: "DCL", code: "DCL" as const, canonicalPos: "DC" as const, labelVi: "DCL", x: 37, y: 74, defaultRole: "BPCB" as const, allowedRoles: ["BPCB" as const, "CB" as const] },
        { id: "DCR", code: "DCR" as const, canonicalPos: "DC" as const, labelVi: "DCR", x: 63, y: 74, defaultRole: "BPCB" as const, allowedRoles: ["BPCB" as const, "CB" as const] },
      ],
    };

    const res = computeOptimalBestXI(
      [rightCb, leftCb],
      "4-2-3-1-gegenpress",
      true,
      {},
      { customFormation: cbPairFormation }
    );
    expect(res.slots.find((s) => s.slot.id === "DCL")?.starter?.player.refKey).toBe("p_lcb");
    expect(res.slots.find((s) => s.slot.id === "DCR")?.starter?.player.refKey).toBe("p_rcb");
  });

  it("applies authentic FM27 footedness rules for Inverted Forward (IF) vs Touchline Winger (W)", () => {
    const rightFootedAml = makeTacticalPlayer({
      refKey: "p_rf_aml",
      uid: 921,
      name: "Right-Footed AML",
      position: "AM (L)",
      naturalPosition: "AML",
      leftFoot: 7,
      rightFoot: 20,
      positionRatings: { AML: 20 },
      attrs: attrsForRole("IF", 16, 15, 11),
    });
    const leftFootedAml = makeTacticalPlayer({
      refKey: "p_lf_aml",
      uid: 922,
      name: "Left-Footed AML",
      position: "AM (L)",
      naturalPosition: "AML",
      leftFoot: 20,
      rightFoot: 7,
      positionRatings: { AML: 20 },
      attrs: attrsForRole("IF", 16, 15, 11),
    });

    // At AML Inside Forward (IF), right-footed cuts inside (bonus) while pure left-footed is wrong-footed
    const rfAsIf = scorePlayerForRole(rightFootedAml, "IF", "AML", "AML");
    const lfAsIf = scorePlayerForRole(leftFootedAml, "IF", "AML", "AML");
    expect(rfAsIf.footBonus).toBeGreaterThan(0);
    expect(lfAsIf.footBonus).toBeLessThan(0);
    expect(rfAsIf.exactRawScore + rfAsIf.footBonus).toBeGreaterThan(
      lfAsIf.exactRawScore + lfAsIf.footBonus
    );

    // At AML Touchline Winger (W), left-footed crosses naturally while pure right-footed is penalized
    const rfAsW = scorePlayerForRole(rightFootedAml, "W", "AML", "AML");
    const lfAsW = scorePlayerForRole(leftFootedAml, "W", "AML", "AML");
    expect(lfAsW.footBonus).toBeGreaterThan(0);
    expect(rfAsW.footBonus).toBeLessThan(0);
  });

  it("prevents out-of-position superstars from displacing lower-CA natural specialists across strategies", () => {
    const eliteDl = makeTacticalPlayer({
      refKey: "p_elite_dl",
      uid: 931,
      name: "Superstar DL",
      position: "D (L)",
      naturalPosition: "DL",
      leftFoot: 20,
      rightFoot: 6,
      positionRatings: { DL: 20, DR: 3 },
      ca: 192,
      pa: 198,
      age: 20,
      attrs: makeFullAttrs(18),
    });
    const naturalDr = makeTacticalPlayer({
      refKey: "p_nat_dr",
      uid: 932,
      name: "Natural DR",
      position: "D (R)",
      naturalPosition: "DR",
      leftFoot: 8,
      rightFoot: 19,
      positionRatings: { DR: 20, DL: 6 },
      ca: 152,
      pa: 158,
      age: 26,
      attrs: attrsForRole("FB", 15, 14, 11),
    });

    const drOnlyFormation = {
      id: "4-2-3-1-gegenpress" as const,
      name: "DR Slot Test",
      shortName: "DR",
      styleTagVi: "DR",
      descriptionVi: "DR",
      slots: [
        { id: "DR", code: "DR" as const, canonicalPos: "DR" as const, labelVi: "DR", x: 84, y: 74, defaultRole: "FB" as const, allowedRoles: ["FB" as const, "WB" as const] },
      ],
    };

    for (const strategy of ["balanced", "meta", "youth"] as const) {
      const res = computeOptimalBestXI(
        [eliteDl, naturalDr],
        "4-2-3-1-gegenpress",
        true,
        {},
        {
          strategy,
          customFormation: drOnlyFormation,
          metaScoreByRefKey: new Map([
            ["p_elite_dl", 92],
            ["p_nat_dr", 74],
          ]),
        }
      );
      expect(res.slots[0].starter?.player.refKey).toBe("p_nat_dr");
    }
  });
});
