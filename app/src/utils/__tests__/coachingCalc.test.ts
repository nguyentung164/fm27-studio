import { describe, expect, it } from "vitest";
import type { StaffCoachingAttrs, StaffMember } from "../../types";
import { buildCoachMatrix, diffCoachMatrix, optimizeCoachingStaff, planCoachingAssignments } from "../coachingCalc";

const maxAttrs: StaffCoachingAttrs = {
  attacking: 20,
  defending: 20,
  fitness: 20,
  goalkeeping: 20,
  gkShotStopping: 20,
  gkHandling: 20,
  tactical: 20,
  technical: 20,
  possession: 20,
  setPieces: 20,
  determination: 20,
  discipline: 20,
  motivating: 20,
};

function coach(uid: number, job: string, overrides: Partial<StaffCoachingAttrs> = {}): StaffMember {
  return {
    uid,
    refKey: `p_${uid}`,
    name: `HLV ${uid}`,
    job,
    age: 40,
    nationality: "",
    ca: 120,
    pa: 150,
    reputation: 0,
    coaching: { ...maxAttrs, ...overrides },
  };
}

describe("planCoachingAssignments", () => {
  it("uses the nine game-visible columns and leaves the legacy ratings intact", () => {
    const staff = [coach(1, "HLV trưởng")];
    const plan = planCoachingAssignments(staff);
    expect(plan.slots.map((slot) => slot.categoryIds)).toEqual([
      ["att_tactical"], ["att_technical"], ["def_tactical"], ["def_technical"],
      ["pos_tactical"], ["pos_technical"], ["gk_shot", "gk_handling"],
      ["fit_quickness", "fit_strength"], ["set_pieces"],
    ]);
    expect(plan.slots.every((slot) => slot.assignedCount === 9)).toBe(true);
    expect(optimizeCoachingStaff(staff).slots).toHaveLength(11);
  });

  it("globally spreads duties and reserves specialists for their valid columns", () => {
    const generalists = Array.from({ length: 6 }, (_, index) => coach(index + 1, "Huấn luyện viên"));
    const staff = [
      ...generalists,
      coach(7, "U21 Huấn luyện viên thủ môn"),
      coach(8, "Fitness Coach"),
      coach(9, "Set Piece Coach"),
      coach(10, "Chuyên viên phân tích hiệu suất"),
    ];
    const plan = planCoachingAssignments(staff);
    expect(plan.slots.slice(6).map((slot) => slot.bestCoach?.uid)).toEqual([7, 8, 9]);
    expect(new Set(plan.slots.map((slot) => slot.bestCoach?.uid)).size).toBe(9);
    expect(plan.slots.every((slot) => slot.assignedCount === 1)).toBe(true);
    expect(plan.slots[0].candidates).toHaveLength(6);
    expect(plan.fiveStarCount).toBe(9);
  });

  it("allows upgrading at 4.5 stars and uses both GK ratings", () => {
    const plan = planCoachingAssignments([
      coach(1, "Huấn luyện viên thủ môn", { gkHandling: 15 }),
      coach(2, "Huấn luyện viên thể lực"),
    ]);
    expect(plan.slots[6]).toMatchObject({ bestStars: 4.5, needsUpgrade: true, assignedCount: 1 });
    expect(plan.slots[7]).toMatchObject({ bestStars: 5, needsUpgrade: false });
    expect(plan.slots[0]).toMatchObject({ bestCoach: null, assignedCount: 0, candidates: [] });
    expect(plan.weakSlotCount).toBe(8);
  });

  it("ignores duplicate coaches and preserves a higher rating when workload is tied", () => {
    const lead = coach(1, "HLV trưởng");
    const plan = planCoachingAssignments([
      lead,
      { ...lead, refKey: "other_ref" },
      coach(2, "Huấn luyện viên thể lực", { fitness: 16 }),
      coach(3, "Huấn luyện viên thể lực"),
    ]);
    expect(plan.slots[7].bestCoach?.uid).toBe(3);
    expect(plan.slots[7].candidates).toHaveLength(3);
    expect(plan.slots[0].candidates).toHaveLength(1);
  });

  it("distributes the unavoidable repeats when the staff list is short", () => {
    const plan = planCoachingAssignments([
      coach(1, "HLV trưởng"),
      coach(2, "Coach", { attacking: 15, defending: 15, possession: 15, fitness: 15 }),
    ]);
    expect(plan.slots.filter((slot) => slot.bestCoach?.uid === 1)).toHaveLength(5);
    expect(plan.slots.filter((slot) => slot.bestCoach?.uid === 2)).toHaveLength(4);
  });
});

describe("buildCoachMatrix", () => {
  it("gives every coach one column and spreads supporters across the least-staffed columns", () => {
    const staff = [
      ...Array.from({ length: 12 }, (_, i) => coach(i + 1, "Huấn luyện viên")),
      coach(20, "Huấn luyện viên thủ môn"),
      coach(21, "Huấn luyện viên thủ môn"),
      coach(30, "Huấn luyện viên thể lực"),
      coach(31, "Huấn luyện viên thể lực"),
    ];
    const matrix = buildCoachMatrix(planCoachingAssignments(staff));
    const all = Object.values(matrix).flat();
    expect(new Set(all).size).toBe(all.length);
    expect(all).toHaveLength(staff.length);
    expect(matrix.goalkeeping.sort()).toEqual([20, 21]);
    expect(matrix.fitness.sort()).toEqual([30, 31]);
    const outfield = ["att_tactical", "att_technical", "def_tactical", "def_technical", "pos_tactical", "pos_technical", "set_pieces"] as const;
    const sizes = outfield.map((id) => matrix[id].length);
    expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
  });
});

describe("diffCoachMatrix", () => {
  it("lists additions before removals", () => {
    const target = buildCoachMatrix(planCoachingAssignments([coach(1, "HLV trưởng")]));
    const changes = diffCoachMatrix({ att_tactical: [9] }, target);
    expect(changes[0]).toMatchObject({ assign: true, uid: 1 });
    expect(changes.at(-1)).toMatchObject({ categoryId: "att_tactical", uid: 9, assign: false });
    expect(changes.filter((c) => c.assign)).toHaveLength(9);
  });
});

describe("planCoachingAssignments with FM27's assignable list", () => {
  it("lets specialists cover any column and fills every column with two coaches", () => {
    const staff = [
      ...Array.from({ length: 8 }, (_, i) => coach(i + 1, "Huấn luyện viên")),
      ...Array.from({ length: 7 }, (_, i) => coach(20 + i, "Huấn luyện viên thể lực")),
      ...Array.from({ length: 3 }, (_, i) => coach(40 + i, "Huấn luyện viên thủ môn")),
    ];
    const plan = planCoachingAssignments(staff, { gameAssignableUids: staff.map((c) => c.uid) });
    const matrix = buildCoachMatrix(plan);
    expect(Object.values(matrix).map((uids) => uids.length)).toEqual(Array(9).fill(2));
    expect(new Set(Object.values(matrix).flat()).size).toBe(18);
  });

  it("drops coaches FM27 does not list", () => {
    const plan = planCoachingAssignments([coach(1, "HLV trưởng"), coach(2, "Huấn luyện viên")], { gameAssignableUids: [2] });
    expect(plan.slots.every((slot) => slot.bestCoach?.uid === 2)).toBe(true);
  });
});
