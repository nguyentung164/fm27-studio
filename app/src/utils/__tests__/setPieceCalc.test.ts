import { describe, expect, it } from "vitest";
import {
  computeSetPieceLab,
  inferPreferredFootFromRatings,
  isAerialGiant,
  isGoalkeeperPlayer,
  type SetPieceCategoryId,
  type SetPiecePlayerInput,
} from "../setPieceCalc";

function makePlayer(
  overrides: Partial<SetPiecePlayerInput> & { refKey: string; name: string }
): SetPiecePlayerInput {
  return {
    uid: 1000,
    position: "MC",
    age: 25,
    ca: 150,
    height: 180,
    isGoalkeeper: false,
    preferredFoot: "right",
    attrs: {
      penaltyTaking: 12,
      composure: 12,
      finishing: 12,
      technique: 12,
      corners: 12,
      passing: 12,
      crossing: 12,
      vision: 12,
      freeKickTaking: 12,
      longShots: 12,
      longThrows: 10,
      strength: 12,
      balance: 12,
      stamina: 12,
      jumpingReach: 11,
      heading: 11,
      bravery: 12,
      offTheBall: 12,
      pace: 13,
      acceleration: 13,
      tackling: 12,
      positioning: 12,
      anticipation: 12,
    },
    ...overrides,
  };
}

describe("setPieceCalc — Set Piece Takers Lab", () => {
  it("boosts penalty takers with high penaltyTaking, pressure, and importantMatches", () => {
    const clutchStriker = makePlayer({
      refKey: "p_1",
      uid: 1,
      name: "Clutch Striker",
      position: "ST (C)",
      attrs: {
        penaltyTaking: 17,
        composure: 16,
        finishing: 16,
        technique: 15,
      },
      pressure: 19,
      importantMatches: 18,
    });

    const nervousStriker = makePlayer({
      refKey: "p_2",
      uid: 2,
      name: "Nervous Striker",
      position: "ST (C)",
      attrs: {
        penaltyTaking: 17,
        composure: 16,
        finishing: 16,
        technique: 15,
      },
      pressure: 6,
      importantMatches: 5,
    });

    const lowPenMid = makePlayer({
      refKey: "p_3",
      uid: 3,
      name: "Midfielder",
      position: "MC",
      attrs: {
        penaltyTaking: 9,
        composure: 12,
        finishing: 8,
        technique: 13,
      },
      pressure: 18,
      importantMatches: 18,
    });

    const report = computeSetPieceLab([
      nervousStriker,
      lowPenMid,
      clutchStriker,
    ]);

    expect(report.categories.penalties[0].player.refKey).toBe("p_1");
    expect(report.categories.penalties[1].player.refKey).toBe("p_2");
    expect(report.categories.penalties[0].score).toBeGreaterThan(
      report.categories.penalties[1].score + 10
    );
    expect(report.summaryRecommendations.penalties).toContain("Clutch Striker");
  });

  it("falls back cleanly to neutral 11 for missing hidden pressure & importantMatches", () => {
    const player = makePlayer({
      refKey: "p_neutral",
      uid: 10,
      name: "No Hidden Intel",
      attrs: {
        penaltyTaking: 16,
        composure: 15,
        finishing: 14,
        technique: 14,
      },
    });

    const report = computeSetPieceLab([player]);
    const top = report.categories.penalties[0];
    expect(top).toBeDefined();
    expect(Number.isFinite(top.score)).toBe(true);

    const pressureItem = top.breakdown.find((b) => b.label === "Chịu áp lực");
    const impMItem = top.breakdown.find((b) => b.label === "Trận lớn");
    expect(pressureItem?.value).toBe(11);
    expect(impMItem?.value).toBe(11);
  });

  it("prefers right-footed taker on left corner in inswing mode and left-footed in outswing mode", () => {
    const identicalAttrs = {
      corners: 16,
      passing: 15,
      technique: 15,
      crossing: 15,
      vision: 15,
      jumpingReach: 10,
    };

    const rightFooter = makePlayer({
      refKey: "p_right",
      uid: 11,
      name: "Right Footer",
      height: 178,
      preferredFoot: "right",
      attrs: identicalAttrs,
    });

    const leftFooter = makePlayer({
      refKey: "p_left",
      uid: 12,
      name: "Left Footer",
      height: 178,
      preferredFoot: "left",
      attrs: identicalAttrs,
    });

    const inswingReport = computeSetPieceLab([leftFooter, rightFooter], {
      swingMode: "inswing",
    });
    expect(inswingReport.categories.corners_left[0].player.refKey).toBe(
      "p_right"
    );
    expect(inswingReport.categories.corners_left[0].footSwingTag).toBe(
      "Xoáy vào (In-swinger)"
    );
    expect(inswingReport.categories.corners_left[1].footSwingTag).toBe(
      "Xoáy ra (Out-swinger)"
    );
    expect(inswingReport.categories.corners_left[0].score).toBeGreaterThan(
      inswingReport.categories.corners_left[1].score
    );

    const outswingReport = computeSetPieceLab([leftFooter, rightFooter], {
      swingMode: "outswing",
    });
    expect(outswingReport.categories.corners_left[0].player.refKey).toBe(
      "p_left"
    );
    expect(outswingReport.categories.corners_left[0].footSwingTag).toBe(
      "Xoáy ra (Out-swinger)"
    );
    expect(outswingReport.categories.corners_left[0].score).toBeGreaterThan(
      outswingReport.categories.corners_left[1].score
    );
  });

  it("prefers left-footed taker on right corner in inswing mode and right-footed in outswing mode", () => {
    const identicalAttrs = {
      corners: 15,
      passing: 15,
      technique: 15,
      crossing: 15,
      vision: 15,
      jumpingReach: 9,
    };

    const rightFooter = makePlayer({
      refKey: "p_r",
      uid: 21,
      name: "Right Winger",
      height: 176,
      preferredFoot: "right",
      attrs: identicalAttrs,
    });
    const leftFooter = makePlayer({
      refKey: "p_l",
      uid: 22,
      name: "Left Winger",
      height: 176,
      preferredFoot: "left",
      attrs: identicalAttrs,
    });

    const inswingReport = computeSetPieceLab([rightFooter, leftFooter], {
      swingMode: "inswing",
    });
    expect(inswingReport.categories.corners_right[0].player.refKey).toBe("p_l");
    expect(inswingReport.categories.corners_right[0].footSwingTag).toBe(
      "Xoáy vào (In-swinger)"
    );

    const outswingReport = computeSetPieceLab([rightFooter, leftFooter], {
      swingMode: "outswing",
    });
    expect(outswingReport.categories.corners_right[0].player.refKey).toBe(
      "p_r"
    );
    expect(outswingReport.categories.corners_right[0].footSwingTag).toBe(
      "Xoáy ra (Out-swinger)"
    );
  });

  it("tags two-footed ('either') players as 'Hai chân' and grants swing bonus on both corners", () => {
    const baseAttrs = {
      corners: 15,
      passing: 15,
      technique: 15,
      crossing: 15,
      vision: 15,
      jumpingReach: 9,
    };
    const twoFooted = makePlayer({
      refKey: "p_both",
      uid: 30,
      name: "Santi Cazorla",
      height: 168,
      preferredFoot: "either",
      attrs: baseAttrs,
    });
    const unknownFoot = makePlayer({
      refKey: "p_unk",
      uid: 31,
      name: "Unknown Foot",
      height: 175,
      preferredFoot: "unknown",
      attrs: baseAttrs,
    });

    const report = computeSetPieceLab([unknownFoot, twoFooted], {
      swingMode: "inswing",
    });
    expect(report.categories.corners_left[0].player.refKey).toBe("p_both");
    expect(report.categories.corners_left[0].footSwingTag).toBe("Hai chân");
    expect(report.categories.corners_right[0].player.refKey).toBe("p_both");
    expect(report.categories.corners_right[0].footSwingTag).toBe("Hai chân");
    expect(report.categories.corners_left[0].score).toBeGreaterThan(
      report.categories.corners_left[1].score
    );
  });

  it("penalizes tall aerial CB on corners when reserveAerialGiants is true and ranks them #1 in aerial_threats", () => {
    const giantCb = makePlayer({
      refKey: "p_cb",
      uid: 40,
      name: "Virgil Tower",
      position: "D (C)",
      height: 194,
      preferredFoot: "right",
      attrs: {
        corners: 16,
        passing: 15,
        technique: 14,
        crossing: 13,
        vision: 14,
        jumpingReach: 18,
        heading: 18,
        bravery: 17,
        strength: 18,
        offTheBall: 12,
      },
    });

    const playmaker = makePlayer({
      refKey: "p_amc",
      uid: 41,
      name: "Bruno Creator",
      position: "AM (C)",
      height: 179,
      preferredFoot: "right",
      attrs: {
        corners: 15,
        passing: 15,
        technique: 15,
        crossing: 14,
        vision: 15,
        jumpingReach: 9,
        heading: 9,
        bravery: 11,
        strength: 10,
        offTheBall: 15,
      },
    });

    expect(isAerialGiant(giantCb)).toBe(true);
    expect(isAerialGiant(playmaker)).toBe(false);

    const reservedReport = computeSetPieceLab([giantCb, playmaker], {
      swingMode: "inswing",
      reserveAerialGiants: true,
    });

    expect(reservedReport.cornerTakerConflictResolved).toBe(true);
    // Playmaker wins left corner because giantCb gets -22% aerial reserve penalty
    expect(reservedReport.categories.corners_left[0].player.refKey).toBe(
      "p_amc"
    );
    const cbLeftCandidate = reservedReport.categories.corners_left.find(
      (c) => c.player.refKey === "p_cb"
    );
    expect(cbLeftCandidate?.aerialReservePenalty).toBe(true);
    // Giant CB is #1 aerial threat
    expect(reservedReport.categories.aerial_threats[0].player.refKey).toBe(
      "p_cb"
    );
    expect(reservedReport.summaryRecommendations.aerialTargets).toContain(
      "Virgil Tower"
    );

    // When reserveAerialGiants is disabled, no penalty is applied
    const unreservedReport = computeSetPieceLab([giantCb, playmaker], {
      swingMode: "inswing",
      reserveAerialGiants: false,
    });
    expect(unreservedReport.cornerTakerConflictResolved).toBe(false);
    const cbUnreserved = unreservedReport.categories.corners_left.find(
      (c) => c.player.refKey === "p_cb"
    );
    expect(cbUnreserved?.aerialReservePenalty).toBeUndefined();
    expect(cbUnreserved!.score).toBeGreaterThan(cbLeftCandidate!.score);
  });

  it("excludes goalkeepers from outfield box targets, corners, and all outfield set-piece categories", () => {
    const gkFlag = makePlayer({
      refKey: "p_gk1",
      uid: 50,
      name: "Giant Keeper Flag",
      position: "GK",
      isGoalkeeper: true,
      height: 199,
      attrs: {
        jumpingReach: 20,
        heading: 20,
        corners: 20,
        penaltyTaking: 20,
        freeKickTaking: 20,
        longThrows: 20,
        pace: 20,
      },
    });

    const gkByPos = makePlayer({
      refKey: "p_gk2",
      uid: 51,
      name: "Keeper By Position",
      position: "GK",
      isGoalkeeper: false,
      height: 196,
      attrs: {
        jumpingReach: 19,
        heading: 19,
        corners: 19,
        penaltyTaking: 19,
      },
    });

    const outfield = makePlayer({
      refKey: "p_out",
      uid: 52,
      name: "Outfield Regular",
      position: "D (C)",
      isGoalkeeper: false,
      height: 184,
      attrs: {
        jumpingReach: 14,
        heading: 14,
        corners: 11,
      },
    });

    expect(isGoalkeeperPlayer(gkFlag)).toBe(true);
    expect(isGoalkeeperPlayer(gkByPos)).toBe(true);
    expect(isGoalkeeperPlayer(outfield)).toBe(false);

    const report = computeSetPieceLab([gkFlag, gkByPos, outfield]);
    const allCategories: SetPieceCategoryId[] = [
      "penalties",
      "corners_left",
      "corners_right",
      "free_kicks_direct",
      "free_kicks_indirect",
      "long_throws",
      "aerial_threats",
      "stay_back",
    ];

    for (const cat of allCategories) {
      const ids = report.categories[cat].map((c) => c.player.refKey);
      expect(ids).not.toContain("p_gk1");
      expect(ids).not.toContain("p_gk2");
      expect(ids).toEqual(["p_out"]);
    }
  });

  it("distinguishes Direct Free Kick snipers from Indirect Free Kick creators", () => {
    const directSniper = makePlayer({
      refKey: "p_sniper",
      uid: 60,
      name: "Deadball Sniper",
      attrs: {
        freeKickTaking: 18,
        technique: 17,
        longShots: 19,
        composure: 16,
        finishing: 16,
        passing: 10,
        crossing: 9,
        vision: 10,
      },
    });

    const indirectCreator = makePlayer({
      refKey: "p_creator",
      uid: 61,
      name: "Deep Playmaker",
      attrs: {
        freeKickTaking: 17,
        technique: 16,
        longShots: 8,
        composure: 14,
        finishing: 8,
        passing: 19,
        crossing: 18,
        vision: 19,
      },
    });

    const report = computeSetPieceLab([directSniper, indirectCreator]);
    expect(report.categories.free_kicks_direct[0].player.refKey).toBe(
      "p_sniper"
    );
    expect(report.categories.free_kicks_indirect[0].player.refKey).toBe(
      "p_creator"
    );
  });

  it("ranks long throw specialists using longThrows, strength, balance, and stamina", () => {
    const throwSpecialist = makePlayer({
      refKey: "p_delap",
      uid: 70,
      name: "Rory Delap",
      position: "D/WB (R)",
      attrs: {
        longThrows: 19,
        strength: 17,
        balance: 15,
        stamina: 16,
      },
    });

    const averagePlayer = makePlayer({
      refKey: "p_avg",
      uid: 71,
      name: "Average Fullback",
      position: "D (L)",
      attrs: {
        longThrows: 9,
        strength: 12,
        balance: 13,
        stamina: 14,
      },
    });

    const report = computeSetPieceLab([averagePlayer, throwSpecialist]);
    expect(report.categories.long_throws[0].player.refKey).toBe("p_delap");
    expect(report.categories.long_throws[0].score).toBeGreaterThan(80);
  });

  it("prefers fast non-aerial defenders for stay_back so aerial giants attack the box", () => {
    const fastFullback = makePlayer({
      refKey: "p_fb",
      uid: 80,
      name: "Kyle Walker",
      position: "D (R)",
      height: 178,
      attrs: {
        pace: 17,
        acceleration: 16,
        tackling: 15,
        positioning: 14,
        anticipation: 15,
        jumpingReach: 11,
      },
    });

    const giantFastCb = makePlayer({
      refKey: "p_cb_fast",
      uid: 81,
      name: "Giant CB",
      position: "D (C)",
      height: 193,
      attrs: {
        pace: 16,
        acceleration: 15,
        tackling: 16,
        positioning: 16,
        anticipation: 16,
        jumpingReach: 18,
        heading: 17,
      },
    });

    const report = computeSetPieceLab([giantFastCb, fastFullback]);
    expect(report.categories.stay_back[0].player.refKey).toBe("p_fb");
    const cbStayBack = report.categories.stay_back.find(
      (c) => c.player.refKey === "p_cb_fast"
    );
    expect(cbStayBack?.aerialReservePenalty).toBe(true);
    expect(report.categories.aerial_threats[0].player.refKey).toBe("p_cb_fast");
  });

  it("handles partial, missing, or NaN attrs gracefully without NaN scores and caps at top 6", () => {
    const partialPlayers: SetPiecePlayerInput[] = [
      {
        refKey: "p_empty",
        uid: 90,
        name: "No Attrs Player",
        position: "MC",
        ca: Number.NaN,
      },
      {
        refKey: "p_nan",
        uid: 91,
        name: "NaN Attrs Player",
        position: "ST",
        ca: 130,
        height: Number.NaN,
        pressure: Number.NaN,
        importantMatches: undefined,
        attrs: {
          penaltyTaking: Number.NaN,
          corners: 16,
          jumpingReach: undefined,
        },
      },
      ...Array.from({ length: 8 }, (_, idx) =>
        makePlayer({
          refKey: `p_extra_${idx}`,
          uid: 100 + idx,
          name: `Squad Player ${idx + 1}`,
          ca: 120 + idx * 5,
          attrs: {
            penaltyTaking: 10 + idx,
            corners: 10 + (idx % 6),
            freeKickTaking: 11 + (idx % 5),
            longThrows: 8 + idx,
            jumpingReach: 10 + (idx % 4),
            pace: 12 + (idx % 5),
          },
        })
      ),
    ];

    const report = computeSetPieceLab(partialPlayers);
    const allCategories: SetPieceCategoryId[] = [
      "penalties",
      "corners_left",
      "corners_right",
      "free_kicks_direct",
      "free_kicks_indirect",
      "long_throws",
      "aerial_threats",
      "stay_back",
    ];

    for (const cat of allCategories) {
      const list = report.categories[cat];
      expect(list.length).toBeLessThanOrEqual(6);
      expect(list.length).toBe(6);
      for (let i = 0; i < list.length; i += 1) {
        expect(Number.isNaN(list[i].score)).toBe(false);
        expect(list[i].score).toBeGreaterThanOrEqual(0);
        expect(list[i].score).toBeLessThanOrEqual(100);
        if (i > 0) {
          expect(list[i - 1].score).toBeGreaterThanOrEqual(list[i].score);
        }
      }
    }

    // Empty squad produces empty categories & safe summary strings
    const emptyReport = computeSetPieceLab([]);
    expect(emptyReport.categories.penalties).toEqual([]);
    expect(emptyReport.cornerTakerConflictResolved).toBe(false);
    expect(emptyReport.summaryRecommendations.penalties.length).toBeGreaterThan(
      0
    );
  });

  it("infers foot preference cleanly from FM 1-20 leftFoot and rightFoot ratings", () => {
    expect(inferPreferredFootFromRatings(18, 17)).toBe("either");
    expect(inferPreferredFootFromRatings(19, 8)).toBe("left");
    expect(inferPreferredFootFromRatings(9, 20)).toBe("right");
    expect(inferPreferredFootFromRatings(14, 13)).toBe("either");
    expect(inferPreferredFootFromRatings(null, undefined)).toBe("unknown");
  });
});
