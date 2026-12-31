import { describe, it, expect } from "vitest";
import {
  FORMATIONS,
  TACTICAL_ROLES,
  scorePlayerForRole,
  type FormationId,
  type PlayerAttrs,
  type RoleId,
  type SlotAssignment,
  type TacticalPlayer,
} from "../tacticalFit";
import {
  SYNERGY_AXIS_ORDER,
  buildLanguageMapsFromRamItems,
  computeTacticalSynergy,
  type SynergyAxisId,
} from "../tacticalSynergy";
import type { RamPersonLanguagesItem } from "../../types";

function makeAttrs(base: number, overrides: Partial<PlayerAttrs> = {}): PlayerAttrs {
  return {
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
    acceleration: base,
    agility: base,
    balance: base,
    jumpingReach: base,
    naturalFitness: base,
    pace: base,
    stamina: base,
    strength: base,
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

function makePlayer(
  overrides: Partial<TacticalPlayer> &
    Pick<TacticalPlayer, "refKey" | "uid" | "name" | "position">
): TacticalPlayer {
  return {
    age: 25,
    positions: [],
    isGoalkeeper: false,
    ca: 165,
    pa: 175,
    condition: 96,
    sharpness: 94,
    injured: false,
    suspended: false,
    shirtNumber: 1,
    attrs: makeAttrs(13),
    hasFullAttrs: true,
    ...overrides,
  };
}

function buildAssignments(
  formationId: FormationId,
  slotEntries: Record<
    string,
    { player: TacticalPlayer; roleId?: RoleId }
  >
): SlotAssignment[] {
  const formation = FORMATIONS[formationId];
  return formation.slots.map((slot) => {
    const entry = slotEntries[slot.id];
    const roleId = entry?.roleId ?? slot.defaultRole;
    const role = TACTICAL_ROLES[roleId];
    const starter = entry?.player
      ? scorePlayerForRole(entry.player, roleId, slot.canonicalPos)
      : null;

    return {
      slot,
      roleId,
      role,
      starter,
      backup: null,
      thirdChoice: null,
      topCandidates: [],
      depthStatus: starter ? "adequate" : "critical",
      depthLabelVi: starter ? "Đủ dùng" : "Thiếu cấp bách",
      missingAttrs: [],
    };
  });
}

function buildElite4231Assignments(
  overrides?: Partial<
    Record<string, { player?: Partial<TacticalPlayer>; attrOverrides?: Partial<PlayerAttrs>; roleId?: RoleId }>
  >
): SlotAssignment[] {
  const baseDefs: Record<
    string,
    {
      refKey: string;
      uid: number;
      name: string;
      position: string;
      age: number;
      isGoalkeeper?: boolean;
      roleId: RoleId;
      attrs: Partial<PlayerAttrs>;
    }
  > = {
    GK: {
      refKey: "p_1",
      uid: 1,
      name: "Alisson Becker",
      position: "GK",
      age: 30,
      isGoalkeeper: true,
      roleId: "BPGK",
      attrs: { reflexes: 17, oneOnOnes: 17, communication: 16, leadership: 15, teamwork: 15 },
    },
    DL: {
      refKey: "p_2",
      uid: 2,
      name: "Andrew Robertson",
      position: "DL",
      age: 29,
      roleId: "WB",
      attrs: { pace: 15, stamina: 17, workRate: 17, crossing: 16, leadership: 15, teamwork: 16 },
    },
    DCL: {
      refKey: "p_3",
      uid: 3,
      name: "Virgil van Dijk",
      position: "DC",
      age: 31,
      roleId: "BPCB",
      attrs: {
        marking: 17,
        tackling: 17,
        positioning: 17,
        concentration: 16,
        jumpingReach: 18,
        heading: 17,
        strength: 17,
        pace: 14,
        passing: 15,
        composure: 16,
        leadership: 18,
        teamwork: 16,
      },
    },
    DCR: {
      refKey: "p_4",
      uid: 4,
      name: "William Saliba",
      position: "DC",
      age: 23,
      roleId: "CB",
      attrs: {
        marking: 16,
        tackling: 16,
        positioning: 16,
        concentration: 15,
        jumpingReach: 16,
        heading: 15,
        strength: 16,
        pace: 16,
        passing: 14,
        composure: 15,
        leadership: 13,
        teamwork: 15,
      },
    },
    DR: {
      refKey: "p_5",
      uid: 5,
      name: "Achraf Hakimi",
      position: "DR",
      age: 25,
      roleId: "WB",
      attrs: { pace: 18, stamina: 16, workRate: 15, crossing: 15, teamwork: 14, leadership: 11 },
    },
    DML: {
      refKey: "p_6",
      uid: 6,
      name: "Rodri Hernandez",
      position: "DM",
      age: 27,
      roleId: "DLP",
      attrs: {
        passing: 17,
        vision: 16,
        decisions: 17,
        composure: 17,
        technique: 16,
        tackling: 15,
        positioning: 16,
        stamina: 15,
        workRate: 15,
        leadership: 16,
        teamwork: 17,
      },
    },
    DMR: {
      refKey: "p_7",
      uid: 7,
      name: "Declan Rice",
      position: "DM",
      age: 25,
      roleId: "DM",
      attrs: {
        tackling: 17,
        positioning: 16,
        aggression: 15,
        workRate: 17,
        strength: 16,
        stamina: 17,
        offTheBall: 14,
        pace: 14,
        passing: 14,
        leadership: 16,
        teamwork: 17,
      },
    },
    AML: {
      refKey: "p_8",
      uid: 8,
      name: "Vinicius Junior",
      position: "AML",
      age: 22,
      roleId: "IF",
      attrs: {
        dribbling: 18,
        pace: 18,
        acceleration: 18,
        finishing: 15,
        offTheBall: 16,
        composure: 15,
        flair: 18,
        technique: 16,
        teamwork: 13,
        leadership: 10,
      },
    },
    AMC: {
      refKey: "p_9",
      uid: 9,
      name: "Martin Odegaard",
      position: "AMC",
      age: 25,
      roleId: "AP",
      attrs: {
        vision: 18,
        passing: 17,
        technique: 17,
        flair: 16,
        decisions: 16,
        composure: 16,
        offTheBall: 15,
        stamina: 16,
        workRate: 16,
        pace: 14,
        leadership: 15,
        teamwork: 16,
      },
    },
    AMR: {
      refKey: "p_10",
      uid: 10,
      name: "Bukayo Saka",
      position: "AMR",
      age: 22,
      roleId: "IW",
      attrs: {
        dribbling: 16,
        passing: 16,
        vision: 16,
        technique: 16,
        flair: 15,
        offTheBall: 16,
        pace: 16,
        finishing: 14,
        teamwork: 16,
        leadership: 12,
      },
    },
    ST: {
      refKey: "p_11",
      uid: 11,
      name: "Erling Haaland",
      position: "ST",
      age: 24,
      roleId: "CF",
      attrs: {
        finishing: 18,
        offTheBall: 18,
        composure: 17,
        pace: 17,
        acceleration: 16,
        strength: 17,
        jumpingReach: 16,
        teamwork: 14,
        leadership: 12,
      },
    },
  };

  const entries: Record<string, { player: TacticalPlayer; roleId?: RoleId }> = {};
  for (const [slotId, def] of Object.entries(baseDefs)) {
    const ov = overrides?.[slotId];
    const player = makePlayer({
      refKey: def.refKey,
      uid: def.uid,
      name: def.name,
      position: def.position,
      age: def.age,
      isGoalkeeper: def.isGoalkeeper,
      ...ov?.player,
      attrs: makeAttrs(13, { ...def.attrs, ...ov?.attrOverrides }),
    });
    entries[slotId] = {
      player,
      roleId: ov?.roleId ?? def.roleId,
    };
  }
  return buildAssignments("4-2-3-1-gegenpress", entries);
}

function getAxis(
  axes: ReturnType<typeof computeTacticalSynergy>["axes"],
  id: SynergyAxisId
) {
  const found = axes.find((a) => a.id === id);
  if (!found) throw new Error(`Missing axis ${id}`);
  return found;
}

describe("tacticalSynergy — 6-axis FM27 tactical chemistry engine", () => {
  it("scores a balanced elite XI above 80 with elite grade and canonical 6 axes when language data is unified", () => {
    const assignments = buildElite4231Assignments();
    const languagesByRefKey: Record<string, string[]> = {};
    for (let i = 1; i <= 11; i++) {
      languagesByRefKey[`p_${i}`] = ["English"];
    }

    const report = computeTacticalSynergy({
      formationId: "4-2-3-1-gegenpress",
      assignments,
      languagesByRefKey,
    });

    expect(report.axes.map((a) => a.id)).toEqual([...SYNERGY_AXIS_ORDER]);
    expect(report.overallScore).toBeGreaterThan(80);
    expect(report.overallGrade).toBe("elite");
    expect(report.overallLabel).toBe("Ăn ý Hoàn hảo");
    expect(report.dominantLanguage).toBe("English");
    expect(report.sharedLanguageCoveragePct).toBe(100);
    expect(report.isolatedPlayers).toHaveLength(0);
    expect(report.recommendations.filter((r) => r.severity === "high")).toHaveLength(0);
    for (const axis of report.axes) {
      expect(axis.score).toBeGreaterThanOrEqual(82);
      expect(axis.grade).toBe("elite");
    }
  });

  it("returns neutral 70 baseline for language_chemistry with RAM scan hint when language data is absent", () => {
    const assignments = buildElite4231Assignments();
    const report = computeTacticalSynergy({
      formationId: "4-2-3-1-gegenpress",
      assignments,
    });

    const langAxis = getAxis(report.axes, "language_chemistry");
    expect(langAxis.score).toBe(70);
    expect(langAxis.summary).toContain("Quét lại Ngôn ngữ");
    expect(report.dominantLanguage).toBeNull();
    expect(report.sharedLanguageCoveragePct).toBe(0);
    expect(report.isolatedPlayers).toEqual([]);
    expect(report.overallScore).toBeGreaterThan(80);
    expect(
      report.recommendations.some((r) => r.id === "lang_scan_ram_hint" && r.severity === "low")
    ).toBe(true);
  });

  it("flags slow CB pairing when all centre-backs have pace <= 11", () => {
    const assignments = buildElite4231Assignments({
      DCL: { attrOverrides: { pace: 10, jumpingReach: 17 } },
      DCR: { attrOverrides: { pace: 11, jumpingReach: 16 } },
    });

    const report = computeTacticalSynergy({
      formationId: "4-2-3-1-gegenpress",
      assignments,
    });

    const cbAxis = getAxis(report.axes, "cb_pairing");
    expect(cbAxis.score).toBeLessThan(68);
    expect(cbAxis.warnings.some((w) => w.includes("chậm"))).toBe(true);
    const rec = report.recommendations.find((r) => r.id === "cb_all_slow");
    expect(rec).toBeDefined();
    expect(rec?.severity).toBe("high");
    expect(rec?.affectedPlayers?.map((p) => p.refKey)).toEqual(["p_3", "p_4"]);
  });

  it("flags weak aerial CB pairing when all centre-backs have jumpingReach <= 11", () => {
    const assignments = buildElite4231Assignments({
      DCL: { attrOverrides: { jumpingReach: 10, pace: 16 } },
      DCR: { attrOverrides: { jumpingReach: 11, pace: 15 } },
    });

    const report = computeTacticalSynergy({
      formationId: "4-2-3-1-gegenpress",
      assignments,
    });

    const cbAxis = getAxis(report.axes, "cb_pairing");
    expect(cbAxis.score).toBeLessThan(68);
    expect(cbAxis.warnings.some((w) => w.includes("không chiến"))).toBe(true);
    const rec = report.recommendations.find((r) => r.id === "cb_all_weak_aerial");
    expect(rec).toBeDefined();
    expect(rec?.severity).toBe("high");
  });

  it("drops CB pairing to critical when centre-backs are both slow and weak in the air", () => {
    const assignments = buildElite4231Assignments({
      DCL: { attrOverrides: { pace: 9, jumpingReach: 10 } },
      DCR: { attrOverrides: { pace: 10, jumpingReach: 10 } },
    });

    const report = computeTacticalSynergy({
      formationId: "4-2-3-1-gegenpress",
      assignments,
    });

    const cbAxis = getAxis(report.axes, "cb_pairing");
    expect(cbAxis.grade).toBe("critical");
    expect(cbAxis.score).toBeLessThan(52);
    expect(report.recommendations.some((r) => r.id === "cb_all_slow")).toBe(true);
    expect(report.recommendations.some((r) => r.id === "cb_all_weak_aerial")).toBe(true);
  });

  it("detects same-lane flank crowding for both wide-hugger (WB + W) and inverted (IWB + IF) clashes", () => {
    const assignments = buildElite4231Assignments({
      DL: { roleId: "WB" },
      AML: { roleId: "W" }, // Two wide huggers on Left
      DR: { roleId: "IWB" },
      AMR: { roleId: "IF" }, // Two inverted inside players on Right
    });

    const report = computeTacticalSynergy({
      formationId: "4-2-3-1-gegenpress",
      assignments,
    });

    const flankAxis = getAxis(report.axes, "flank_spacing");
    expect(flankAxis.grade).toBe("critical");
    expect(flankAxis.score).toBeLessThan(52);
    expect(report.recommendations.some((r) => r.id === "flank_wide_clash_left")).toBe(true);
    expect(report.recommendations.some((r) => r.id === "flank_inside_clash_right")).toBe(true);
  });

  it("rewards complementary inverted IWB + touchline Winger flank spacing", () => {
    const assignments = buildElite4231Assignments({
      DL: { roleId: "IWB", attrOverrides: { passing: 16, decisions: 16 } },
      AML: { roleId: "W", attrOverrides: { pace: 17, dribbling: 17, crossing: 16 } },
      DR: { roleId: "WB" },
      AMR: { roleId: "IW" },
    });

    const report = computeTacticalSynergy({
      formationId: "4-2-3-1-gegenpress",
      assignments,
    });

    const flankAxis = getAxis(report.axes, "flank_spacing");
    expect(flankAxis.grade).toBe("elite");
    expect(flankAxis.score).toBeGreaterThanOrEqual(85);
    expect(flankAxis.warnings).toHaveLength(0);
  });

  it("flags unprotected / underpowered single-width flanks in 3-5-2 Wing-Backs", () => {
    const entries: Record<string, { player: TacticalPlayer; roleId?: RoleId }> = {
      GK: { player: makePlayer({ refKey: "g1", uid: 1, name: "Keeper", position: "GK", isGoalkeeper: true }) },
      DCL: { player: makePlayer({ refKey: "c1", uid: 2, name: "CB1", position: "DC", attrs: makeAttrs(15) }) },
      DC: { player: makePlayer({ refKey: "c2", uid: 3, name: "CB2", position: "DC", attrs: makeAttrs(15) }) },
      DCR: { player: makePlayer({ refKey: "c3", uid: 4, name: "CB3", position: "DC", attrs: makeAttrs(15) }) },
      WBL: {
        player: makePlayer({
          refKey: "w1",
          uid: 5,
          name: "Tired Wingback",
          position: "WBL",
          attrs: makeAttrs(12, { stamina: 10, pace: 10, workRate: 10 }),
        }),
        roleId: "WB",
      },
      WBR: {
        player: makePlayer({
          refKey: "w2",
          uid: 6,
          name: "Inverted Solo",
          position: "WBR",
          attrs: makeAttrs(14),
        }),
        roleId: "IWB",
      },
      DM: { player: makePlayer({ refKey: "m1", uid: 7, name: "Holding DM", position: "DM", attrs: makeAttrs(15) }), roleId: "HB" },
      MCL: { player: makePlayer({ refKey: "m2", uid: 8, name: "Channel Mid", position: "MC", attrs: makeAttrs(15) }), roleId: "CHM" },
      MCR: { player: makePlayer({ refKey: "m3", uid: 9, name: "Central Mid", position: "MC", attrs: makeAttrs(15) }), roleId: "CM" },
      STL: { player: makePlayer({ refKey: "s1", uid: 10, name: "CHF1", position: "ST", attrs: makeAttrs(15) }), roleId: "CHF" },
      STR: { player: makePlayer({ refKey: "s2", uid: 11, name: "CF1", position: "ST", attrs: makeAttrs(15) }), roleId: "CF" },
    };

    const report = computeTacticalSynergy({
      formationId: "3-5-2-wingbacks",
      assignments: buildAssignments("3-5-2-wingbacks", entries),
    });

    const flankAxis = getAxis(report.axes, "flank_spacing");
    expect(flankAxis.grade).toBe("critical");
    expect(report.recommendations.some((r) => r.id === "flank_unprotected_solo_left")).toBe(true);
    expect(report.recommendations.some((r) => r.id === "flank_solo_inverted_right")).toBe(true);
  });

  it("flags midfield missing defensive shield / ball-winner", () => {
    const assignments = buildElite4231Assignments({
      DML: {
        roleId: "DLP",
        attrOverrides: { tackling: 8, positioning: 9, aggression: 7, workRate: 11, strength: 8 },
      },
      DMR: {
        roleId: "CM",
        attrOverrides: { tackling: 9, positioning: 9, aggression: 8, workRate: 12, strength: 9 },
      },
      AMC: {
        roleId: "AP",
        attrOverrides: { tackling: 6, positioning: 8, aggression: 6, workRate: 11, strength: 8 },
      },
    });

    const report = computeTacticalSynergy({
      formationId: "4-2-3-1-gegenpress",
      assignments,
    });

    const midAxis = getAxis(report.axes, "midfield_balance");
    expect(midAxis.score).toBeLessThan(68);
    const rec = report.recommendations.find((r) => r.id === "mid_missing_destroyer");
    expect(rec).toBeDefined();
    expect(rec?.severity).toBe("high");
  });

  it("flags midfield with zero creative passer / playmaker", () => {
    const assignments = buildElite4231Assignments({
      DML: {
        roleId: "HB",
        attrOverrides: { passing: 9, vision: 8, decisions: 10, composure: 10, tackling: 17, positioning: 16 },
      },
      DMR: {
        roleId: "DM",
        attrOverrides: { passing: 10, vision: 9, decisions: 10, composure: 10, tackling: 17, aggression: 16 },
      },
      AMC: {
        roleId: "SS",
        attrOverrides: { passing: 10, vision: 9, decisions: 11, composure: 11, offTheBall: 16, stamina: 16 },
      },
    });

    const report = computeTacticalSynergy({
      formationId: "4-2-3-1-gegenpress",
      assignments,
    });

    const midAxis = getAxis(report.axes, "midfield_balance");
    expect(midAxis.score).toBeLessThan(68);
    const rec = report.recommendations.find((r) => r.id === "mid_missing_playmaker");
    expect(rec).toBeDefined();
    expect(rec?.severity).toBe("high");
  });

  it("flags isolated striker when elite finisher receives weak creative supply", () => {
    const weakSupply = { vision: 8, passing: 9, technique: 9, flair: 8 };
    const assignments = buildElite4231Assignments({
      DML: { attrOverrides: weakSupply },
      DMR: { attrOverrides: weakSupply },
      AML: { attrOverrides: weakSupply },
      AMC: { attrOverrides: weakSupply },
      AMR: { attrOverrides: weakSupply },
      ST: { attrOverrides: { finishing: 19, offTheBall: 18, composure: 17, pace: 17 } },
    });

    const report = computeTacticalSynergy({
      formationId: "4-2-3-1-gegenpress",
      assignments,
    });

    const cfAxis = getAxis(report.axes, "creator_finisher");
    expect(cfAxis.score).toBeLessThan(55);
    const rec = report.recommendations.find((r) => r.id === "cf_isolated_striker");
    expect(rec).toBeDefined();
    expect(rec?.severity).toBe("high");
  });

  it("flags pass-only squad with no clinical finisher", () => {
    const assignments = buildElite4231Assignments({
      AML: { roleId: "W", attrOverrides: { finishing: 9, offTheBall: 10, composure: 10 } },
      ST: {
        roleId: "CF",
        attrOverrides: { finishing: 9, offTheBall: 10, composure: 9, pace: 11 },
      },
    });

    const report = computeTacticalSynergy({
      formationId: "4-2-3-1-gegenpress",
      assignments,
    });

    const cfAxis = getAxis(report.axes, "creator_finisher");
    expect(cfAxis.score).toBeLessThan(58);
    const rec = report.recommendations.find((r) => r.id === "cf_no_clinical_finisher");
    expect(rec).toBeDefined();
    expect(rec?.severity).toBe("high");
  });

  it("detects RAM shared language coverage, defensive spine isolation, and filters cannotSpeak entries", () => {
    const assignments = buildElite4231Assignments();
    const ramItems: RamPersonLanguagesItem[] = [
      // GK speaks only Portuguese (isolated!)
      {
        uid: 1,
        dbIndex: 1,
        refKey: "p_1",
        primaryLanguageIndex: 2,
        primaryLanguageName: "Portuguese",
        languages: [
          { dbIndex: 2, uid: 2, name: "Portuguese", refKey: "l_pt", proficiency: 10, cannotSpeak: false },
          { dbIndex: 1, uid: 1, name: "English", refKey: "l_en", proficiency: 1, cannotSpeak: true },
        ],
      },
      // CB1 speaks only Spanish (isolated!)
      {
        uid: 3,
        dbIndex: 3,
        refKey: "p_3",
        primaryLanguageIndex: 3,
        primaryLanguageName: "Spanish",
        languages: [
          { dbIndex: 3, uid: 3, name: "Spanish", refKey: "l_es", proficiency: 10, cannotSpeak: false },
        ],
      },
      // Remaining 9 starters speak English
      ...[2, 4, 5, 6, 7, 8, 9, 10, 11].map((uid) => ({
        uid,
        dbIndex: uid,
        refKey: `p_${uid}`,
        primaryLanguageIndex: 1,
        primaryLanguageName: "English",
        languages: [
          { dbIndex: 1, uid: 1, name: "English", refKey: "l_en", proficiency: 10, cannotSpeak: false },
        ],
      })),
    ];

    const { languagesByRefKey, languagesByUid } = buildLanguageMapsFromRamItems(ramItems);
    const report = computeTacticalSynergy({
      formationId: "4-2-3-1-gegenpress",
      assignments,
      languagesByRefKey,
      languagesByUid,
    });

    const langAxis = getAxis(report.axes, "language_chemistry");
    expect(report.dominantLanguage).toBe("English");
    expect(report.sharedLanguageCoveragePct).toBe(Math.round((9 / 11) * 100));
    expect(report.isolatedPlayers.map((p) => p.refKey)).toEqual(["p_1", "p_3"]);
    expect(langAxis.score).toBeLessThan(68);
    expect(
      report.recommendations.some(
        (r) => r.id === "lang_defense_isolation" && r.severity === "high"
      )
    ).toBe(true);
  });

  it("supports lookup via languagesByUid when languagesByRefKey is omitted", () => {
    const assignments = buildElite4231Assignments();
    const languagesByUid: Record<number, string[]> = {};
    for (let uid = 1; uid <= 10; uid++) {
      languagesByUid[uid] = ["French"];
    }
    languagesByUid[11] = ["Norwegian"]; // Only ST isolated

    const report = computeTacticalSynergy({
      formationId: "4-2-3-1-gegenpress",
      assignments,
      languagesByUid,
    });

    expect(report.dominantLanguage).toBe("French");
    expect(report.isolatedPlayers).toHaveLength(1);
    expect(report.isolatedPlayers[0].refKey).toBe("p_11");
    expect(report.isolatedPlayers[0].languages).toEqual(["Norwegian"]);
  });

  it("flags missing true leaders when no starter has leadership >= 14 and warns on overly young XI", () => {
    const youngNoLeaderOverrides: Record<
      string,
      { player: Partial<TacticalPlayer>; attrOverrides: Partial<PlayerAttrs> }
    > = {};
    for (const slotId of ["GK", "DL", "DCL", "DCR", "DR", "DML", "DMR", "AML", "AMC", "AMR", "ST"]) {
      youngNoLeaderOverrides[slotId] = {
        player: { age: 20 },
        attrOverrides: { leadership: 10, teamwork: 11 },
      };
    }

    const report = computeTacticalSynergy({
      formationId: "4-2-3-1-gegenpress",
      assignments: buildElite4231Assignments(youngNoLeaderOverrides),
    });

    const ageAxis = getAxis(report.axes, "age_leadership");
    expect(ageAxis.grade).toBe("critical");
    expect(ageAxis.score).toBeLessThan(52);
    expect(
      report.recommendations.some(
        (r) => r.id === "age_no_true_leader" && r.severity === "high"
      )
    ).toBe(true);
    expect(report.recommendations.some((r) => r.id === "age_too_young")).toBe(true);
  });

  it("handles empty assignments gracefully and strictly sorts recommendations high -> medium -> low", () => {
    const emptyReport = computeTacticalSynergy({
      formationId: "4-3-3-dm-wide",
      assignments: [],
    });

    expect(emptyReport.axes).toHaveLength(6);
    expect(Number.isNaN(emptyReport.overallScore)).toBe(false);
    expect(emptyReport.overallScore).toBeGreaterThanOrEqual(0);
    expect(emptyReport.overallScore).toBeLessThanOrEqual(100);

    // Mixed severities scenario
    const mixedReport = computeTacticalSynergy({
      formationId: "4-2-3-1-gegenpress",
      assignments: buildElite4231Assignments({
        DCL: { attrOverrides: { pace: 10 } },
        DCR: { attrOverrides: { pace: 10 } },
        GK: { player: { age: 34 } },
        DL: { player: { age: 33 } },
        DR: { player: { age: 33 } },
        DML: { player: { age: 32 } },
        DMR: { player: { age: 32 } },
        AML: { player: { age: 31 } },
        AMC: { player: { age: 31 } },
        AMR: { player: { age: 31 } },
        ST: { player: { age: 30 } },
      }),
    });

    const orderMap = { high: 0, medium: 1, low: 2 } as const;
    for (let i = 1; i < mixedReport.recommendations.length; i++) {
      expect(orderMap[mixedReport.recommendations[i].severity]).toBeGreaterThanOrEqual(
        orderMap[mixedReport.recommendations[i - 1].severity]
      );
    }
    expect(mixedReport.recommendations.some((r) => r.severity === "high")).toBe(true);
    expect(mixedReport.recommendations.some((r) => r.severity === "medium")).toBe(true);
    expect(mixedReport.recommendations.some((r) => r.severity === "low")).toBe(true);
  });
});
