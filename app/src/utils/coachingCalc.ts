import type { StaffCoachingAttrs, StaffMember } from "../types";
import { normalizeSearch } from "./text";

// ---------------------------------------------------------------------------
// FM27 Coaching Categories & 5-Star Rating Formula
// ---------------------------------------------------------------------------

export type CoachingCategoryId =
  | "gk_shot"
  | "gk_handling"
  | "fit_quickness"
  | "fit_strength"
  | "def_tactical"
  | "def_technical"
  | "pos_tactical"
  | "pos_technical"
  | "att_tactical"
  | "att_technical"
  | "set_pieces";

export type CoachingCategoryGroup =
  | "goalkeeping"
  | "fitness"
  | "defending"
  | "possession"
  | "attacking"
  | "set_pieces";

export interface CoachingCategoryDef {
  id: CoachingCategoryId;
  group: CoachingCategoryGroup;
  label: string;
  shortLabel: string;
  enLabel: string;
  primaryKey: keyof StaffCoachingAttrs;
  secondaryKey?: keyof StaffCoachingAttrs;
  formulaKind: "goalkeeping" | "fitness" | "outfield";
  maxScore: number;
  accent: string;
}

export interface CoachCategoryRating {
  stars: number;
  score: number;
  maxScore: number;
  pct: number;
}

export interface CoachingSlotResult {
  category: CoachingCategoryDef;
  bestCoach: StaffMember | null;
  bestStars: number;
  score: number;
  runnerUp: { coach: StaffMember; stars: number } | null;
  needsUpgrade: boolean;
}

export interface CoachingOptimizationResult {
  slots: CoachingSlotResult[];
  avgStars: number;
  fiveStarCount: number;
  weakSlotCount: number;
  hasCoachingData: boolean;
}

export interface CoachingAssignmentCandidate {
  coach: StaffMember;
  stars: number;
  score: number;
  assignedCount: number;
}

export interface CoachingAssignmentSlot extends CoachingSlotResult {
  categoryIds: readonly CoachingCategoryId[];
  candidates: CoachingAssignmentCandidate[];
  assignedCount: number;
}

export interface CoachingAssignmentPlan extends CoachingOptimizationResult {
  slots: CoachingAssignmentSlot[];
}

export const COACHING_CATEGORIES: readonly CoachingCategoryDef[] = [
  {
    id: "gk_shot",
    group: "goalkeeping",
    label: "Thủ môn — Chặn sút",
    shortLabel: "TM Chặn sút",
    enLabel: "GK — Shot Stopping",
    primaryKey: "gkShotStopping",
    formulaKind: "goalkeeping",
    maxScore: 240,
    accent: "amber",
  },
  {
    id: "gk_handling",
    group: "goalkeeping",
    label: "Thủ môn — Xử lý bóng",
    shortLabel: "TM Xử lý",
    enLabel: "GK — Handling",
    primaryKey: "gkHandling",
    formulaKind: "goalkeeping",
    maxScore: 240,
    accent: "amber",
  },
  {
    id: "fit_quickness",
    group: "fitness",
    label: "Thể lực — Tốc độ",
    shortLabel: "TL Tốc độ",
    enLabel: "Fitness — Quickness",
    primaryKey: "fitness",
    formulaKind: "fitness",
    maxScore: 300,
    accent: "emerald",
  },
  {
    id: "fit_strength",
    group: "fitness",
    label: "Thể lực — Sức mạnh",
    shortLabel: "TL Sức mạnh",
    enLabel: "Fitness — Strength",
    primaryKey: "fitness",
    formulaKind: "fitness",
    maxScore: 300,
    accent: "emerald",
  },
  {
    id: "def_tactical",
    group: "defending",
    label: "Phòng ngự — Chiến thuật",
    shortLabel: "PN Chiến thuật",
    enLabel: "Defending — Tactical",
    primaryKey: "defending",
    secondaryKey: "tactical",
    formulaKind: "outfield",
    maxScore: 300,
    accent: "sky",
  },
  {
    id: "def_technical",
    group: "defending",
    label: "Phòng ngự — Kỹ thuật",
    shortLabel: "PN Kỹ thuật",
    enLabel: "Defending — Technical",
    primaryKey: "defending",
    secondaryKey: "technical",
    formulaKind: "outfield",
    maxScore: 300,
    accent: "sky",
  },
  {
    id: "pos_tactical",
    group: "possession",
    label: "Kiểm soát — Chiến thuật",
    shortLabel: "KS Chiến thuật",
    enLabel: "Possession — Tactical",
    primaryKey: "possession",
    secondaryKey: "tactical",
    formulaKind: "outfield",
    maxScore: 300,
    accent: "violet",
  },
  {
    id: "pos_technical",
    group: "possession",
    label: "Kiểm soát — Kỹ thuật",
    shortLabel: "KS Kỹ thuật",
    enLabel: "Possession — Technical",
    primaryKey: "possession",
    secondaryKey: "technical",
    formulaKind: "outfield",
    maxScore: 300,
    accent: "violet",
  },
  {
    id: "att_tactical",
    group: "attacking",
    label: "Tấn công — Chiến thuật",
    shortLabel: "TC Chiến thuật",
    enLabel: "Attacking — Tactical",
    primaryKey: "attacking",
    secondaryKey: "tactical",
    formulaKind: "outfield",
    maxScore: 300,
    accent: "rose",
  },
  {
    id: "att_technical",
    group: "attacking",
    label: "Tấn công — Kỹ thuật",
    shortLabel: "TC Kỹ thuật",
    enLabel: "Attacking — Technical",
    primaryKey: "attacking",
    secondaryKey: "technical",
    formulaKind: "outfield",
    maxScore: 300,
    accent: "rose",
  },
  {
    id: "set_pieces",
    group: "set_pieces",
    label: "Tình huống cố định",
    shortLabel: "Cố định",
    enLabel: "Set Pieces",
    primaryKey: "setPieces",
    secondaryKey: "tactical",
    formulaKind: "outfield",
    maxScore: 300,
    accent: "cyan",
  },
];

const CATEGORY_MAP: Readonly<Record<CoachingCategoryId, CoachingCategoryDef>> =
  Object.fromEntries(COACHING_CATEGORIES.map((c) => [c.id, c])) as Record<
    CoachingCategoryId,
    CoachingCategoryDef
  >;

const NON_COACH_JOB_RX =
  /\b(scout|tuyen trach|physio|vat ly tri lieu|doctor|bac si|medical|y te|sports scientist|khoa hoc the thao|analyst|phan tich|loan manager|quan ly cho muon|director of football|giam doc bong da|technical director|giam doc ky thuat|managing director|chairman|owner|chu tich|board|ban lanh dao)\b/i;

const COACH_JOB_RX =
  /\b(coach|hlv|huan luyen|assistant manager|tro ly|caretaker|interim)\b/i;

function clampAttr(val: number | undefined): number {
  if (typeof val !== "number" || !Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(20, val));
}

function scoreToStars(score: number, maxScore: number): number {
  if (!Number.isFinite(score) || score <= 0 || maxScore <= 0) return 0;
  const step = maxScore / 10; // 30 for 300-scale, 24 for 240-scale (GK)
  const tier = Math.floor(score / step);
  return Math.min(5, Math.max(0.5, tier * 0.5 + 0.5));
}

/**
 * Official FM coaching star calculator for a single training category.
 * - Fitness: `fitness * 9 + ddm * 2` (max 300, 5★ >= 270)
 * - Goalkeeping: `gkAttr * 6 + ddm * 2` (max 240, 5★ >= 216)
 * - Outfield / Set Pieces: `primary * 6 + secondary * 3 + ddm * 2` (max 300, 5★ >= 270)
 */
export function calcCoachCategoryStars(
  attrs: StaffCoachingAttrs,
  categoryId: CoachingCategoryId
): CoachCategoryRating {
  const cat = CATEGORY_MAP[categoryId];
  if (!cat || !attrs) {
    return { stars: 0, score: 0, maxScore: 300, pct: 0 };
  }

  const ddm =
    clampAttr(attrs.determination) +
    clampAttr(attrs.discipline) +
    clampAttr(attrs.motivating);

  let score = 0;
  if (cat.formulaKind === "fitness") {
    score = clampAttr(attrs.fitness) * 9 + ddm * 2;
  } else if (cat.formulaKind === "goalkeeping") {
    const specialized =
      categoryId === "gk_shot"
        ? clampAttr(attrs.gkShotStopping)
        : clampAttr(attrs.gkHandling);
    const gkAttr = specialized > 0 ? specialized : clampAttr(attrs.goalkeeping);
    score = gkAttr * 6 + ddm * 2;
  } else {
    const primary = clampAttr(attrs[cat.primaryKey]);
    const secondary = cat.secondaryKey ? clampAttr(attrs[cat.secondaryKey]) : 0;
    score = primary * 6 + secondary * 3 + ddm * 2;
  }

  const stars = scoreToStars(score, cat.maxScore);
  const pct =
    cat.maxScore > 0
      ? Math.max(0, Math.min(100, Math.round((score / cat.maxScore) * 100)))
      : 0;

  return {
    stars,
    score: Math.round(score),
    maxScore: cat.maxScore,
    pct,
  };
}

/**
 * True when a staff member has real non-zero coaching attributes and is not
 * a board member, scout, physio, sports scientist, or pure analyst.
 */
export function isEligibleCoachingStaff(member: StaffMember): boolean {
  if (!member || member.isBoard) return false;
  const c = member.coaching;
  if (!c) return false;

  const coreSum =
    clampAttr(c.attacking) +
    clampAttr(c.defending) +
    clampAttr(c.fitness) +
    clampAttr(c.goalkeeping) +
    clampAttr(c.gkShotStopping) +
    clampAttr(c.gkHandling) +
    clampAttr(c.tactical) +
    clampAttr(c.technical) +
    clampAttr(c.possession) +
    clampAttr(c.setPieces);

  if (coreSum <= 0) return false;

  const normJob = normalizeSearch(member.job ?? "");
  if (normJob && NON_COACH_JOB_RX.test(normJob) && !COACH_JOB_RX.test(normJob)) {
    return false;
  }

  return true;
}

/**
 * Returns a coach's top training specialties sorted by star rating then percentage.
 */
export function getCoachTopSpecialties(
  attrs: StaffCoachingAttrs,
  topN = 3
): Array<{ category: CoachingCategoryDef; rating: CoachCategoryRating }> {
  return COACHING_CATEGORIES.map((category) => ({
    category,
    rating: calcCoachCategoryStars(attrs, category.id),
  }))
    .sort((a, b) => {
      if (b.rating.stars !== a.rating.stars) {
        return b.rating.stars - a.rating.stars;
      }
      if (b.rating.pct !== a.rating.pct) {
        return b.rating.pct - a.rating.pct;
      }
      return b.rating.score - a.rating.score;
    })
    .slice(0, Math.max(1, topN));
}

/**
 * Optimal coaching staff solver across all FM training categories.
 * Maximizes star rating for every slot while balancing workload on same-star ties.
 */
export function optimizeCoachingStaff(
  staff: StaffMember[]
): CoachingOptimizationResult {
  const list = Array.isArray(staff) ? staff : [];
  const eligible = list.filter(isEligibleCoachingStaff);
  const hasCoachingData = eligible.length > 0;

  if (!hasCoachingData) {
    const emptySlots: CoachingSlotResult[] = COACHING_CATEGORIES.map(
      (category) => ({
        category,
        bestCoach: null,
        bestStars: 0,
        score: 0,
        runnerUp: null,
        needsUpgrade: true,
      })
    );
    return {
      slots: emptySlots,
      avgStars: 0,
      fiveStarCount: 0,
      weakSlotCount: emptySlots.length,
      hasCoachingData: false,
    };
  }

  // Solve specialist categories first so GK/Fitness/Set Pieces coaches claim their
  // primary slots before outfield tie-breakers distribute workload.
  const solveOrder: CoachingCategoryId[] = [
    "gk_shot",
    "gk_handling",
    "fit_quickness",
    "fit_strength",
    "set_pieces",
    "def_tactical",
    "def_technical",
    "pos_tactical",
    "pos_technical",
    "att_tactical",
    "att_technical",
  ];

  const assignments = new Map<string, number>();
  const coachKey = (m: StaffMember): string =>
    m.refKey ? m.refKey : `uid:${m.uid}`;

  const solvedById = new Map<CoachingCategoryId, CoachingSlotResult>();

  for (const catId of solveOrder) {
    const category = CATEGORY_MAP[catId];
    const ranked = eligible
      .map((coach) => ({
        coach,
        rating: calcCoachCategoryStars(coach.coaching!, category.id),
      }))
      .sort((a, b) => {
        if (b.rating.stars !== a.rating.stars) {
          return b.rating.stars - a.rating.stars;
        }
        const loadA = assignments.get(coachKey(a.coach)) ?? 0;
        const loadB = assignments.get(coachKey(b.coach)) ?? 0;
        if (loadA !== loadB) {
          return loadA - loadB;
        }
        if (b.rating.score !== a.rating.score) {
          return b.rating.score - a.rating.score;
        }
        if ((b.coach.ca ?? 0) !== (a.coach.ca ?? 0)) {
          return (b.coach.ca ?? 0) - (a.coach.ca ?? 0);
        }
        return (a.coach.name ?? "").localeCompare(b.coach.name ?? "");
      });

    const best = ranked[0] ?? null;
    const runner = ranked[1] ?? null;

    if (best) {
      const k = coachKey(best.coach);
      assignments.set(k, (assignments.get(k) ?? 0) + 1);
    }

    const bestStars = best ? best.rating.stars : 0;
    solvedById.set(catId, {
      category,
      bestCoach: best ? best.coach : null,
      bestStars,
      score: best ? best.rating.score : 0,
      runnerUp: runner
        ? { coach: runner.coach, stars: runner.rating.stars }
        : null,
      needsUpgrade: bestStars < 4,
    });
  }

  const slots: CoachingSlotResult[] = COACHING_CATEGORIES.map(
    (cat) => solvedById.get(cat.id)!
  );

  const totalStars = slots.reduce((sum, slot) => sum + slot.bestStars, 0);
  const avgStars =
    slots.length > 0 ? Math.round((totalStars / slots.length) * 100) / 100 : 0;
  const fiveStarCount = slots.filter((slot) => slot.bestStars >= 5).length;
  const weakSlotCount = slots.filter((slot) => slot.needsUpgrade).length;

  return {
    slots,
    avgStars,
    fiveStarCount,
    weakSlotCount,
    hasCoachingData: true,
  };
}

export function formatCoachingStars(stars: number): string {
  if (!Number.isFinite(stars) || stars <= 0) return "0★";
  return `${Number.isInteger(stars) ? stars : stars.toFixed(1)}★`;
}

interface AssignmentCategory {
  category: CoachingCategoryDef;
  categoryIds: readonly CoachingCategoryId[];
}

const ASSIGNMENT_CATEGORIES: readonly AssignmentCategory[] = [
  ...([
    "att_tactical", "att_technical", "def_tactical", "def_technical", "pos_tactical", "pos_technical",
  ] as const).map((id) => ({ category: CATEGORY_MAP[id], categoryIds: [id] })),
  {
    category: { ...CATEGORY_MAP.gk_shot, label: "Thủ môn", shortLabel: "Thủ môn", enLabel: "Goalkeeping" },
    categoryIds: ["gk_shot", "gk_handling"],
  },
  {
    category: { ...CATEGORY_MAP.fit_quickness, label: "Thể lực", shortLabel: "Thể lực", enLabel: "Fitness" },
    categoryIds: ["fit_quickness", "fit_strength"],
  },
  { category: CATEGORY_MAP.set_pieces, categoryIds: ["set_pieces"] },
];

const FITNESS_COACH_RX = /\b(fitness coach|strength and conditioning coach|huan luyen vien the luc|hlv the luc)\b/i;
const GOALKEEPING_COACH_RX = /\b(goalkeeping coach|goalkeeper coach|gk coach|huan luyen vien thu mon|hlv thu mon)\b/i;
const SET_PIECE_COACH_RX = /\b(set pieces? coach|huan luyen vien tinh huong co dinh|hlv tinh huong co dinh)\b/i;
const MANAGER_JOB_RX = /^(?:u\d+ )?(?:manager|first team manager)$/i;

function getAssignmentGroups(member: StaffMember): "all" | CoachingCategoryGroup | null {
  if (!isEligibleCoachingStaff(member)) return null;
  const job = normalizeSearch(member.job ?? "");
  if (NON_COACH_JOB_RX.test(job)) return null;
  if (FITNESS_COACH_RX.test(job)) return "fitness";
  if (GOALKEEPING_COACH_RX.test(job)) return "goalkeeping";
  if (SET_PIECE_COACH_RX.test(job)) return "set_pieces";
  return COACH_JOB_RX.test(job) || MANAGER_JOB_RX.test(job) ? "all" : null;
}

/** Rectangular minimum-cost matching. Each row must have a feasible column. */
function matchAssignmentCosts(costs: number[][]): number[] {
  if (costs.length === 0) return [];
  const columnCount = costs[0].length;
  const rowPotential = Array<number>(costs.length + 1).fill(0);
  const columnPotential = Array<number>(columnCount + 1).fill(0);
  const assignedRow = Array<number>(columnCount + 1).fill(0);
  const previousColumn = Array<number>(columnCount + 1).fill(0);

  for (let row = 1; row <= costs.length; row++) {
    assignedRow[0] = row;
    const bestCosts = Array<number>(columnCount + 1).fill(Infinity);
    const visited = Array<boolean>(columnCount + 1).fill(false);
    let column = 0;

    do {
      visited[column] = true;
      const currentRow = assignedRow[column];
      let nextColumn = 0;
      let delta = Infinity;
      for (let candidate = 1; candidate <= columnCount; candidate++) {
        if (visited[candidate]) continue;
        const cost = costs[currentRow - 1][candidate - 1] - rowPotential[currentRow] - columnPotential[candidate];
        if (cost < bestCosts[candidate]) {
          bestCosts[candidate] = cost;
          previousColumn[candidate] = column;
        }
        if (bestCosts[candidate] < delta) {
          delta = bestCosts[candidate];
          nextColumn = candidate;
        }
      }
      for (let candidate = 0; candidate <= columnCount; candidate++) {
        if (visited[candidate]) {
          rowPotential[assignedRow[candidate]] += delta;
          columnPotential[candidate] -= delta;
        } else {
          bestCosts[candidate] -= delta;
        }
      }
      column = nextColumn;
    } while (assignedRow[column] !== 0);

    do {
      const next = previousColumn[column];
      assignedRow[column] = assignedRow[next];
      column = next;
    } while (column !== 0);
  }

  const assignedColumn = Array<number>(costs.length).fill(-1);
  for (let column = 1; column <= columnCount; column++) {
    if (assignedRow[column]) assignedColumn[assignedRow[column] - 1] = column - 1;
  }
  return assignedColumn;
}

/**
 * Plans the nine columns displayed in FM. Spread head-coach assignments first,
 * then maximize five-star coverage and the remaining ratings. These counts are
 * for the proposed leads only; the game calculates the actual workload.
 */
export function planCoachingAssignments(
  staff: StaffMember[],
  options: { gameAssignableUids?: readonly number[] } = {}
): CoachingAssignmentPlan {
  const coachKey = (coach: StaffMember) => coach.uid > 0 ? `uid:${coach.uid}` : coach.refKey;
  // FM27 lets any coach in its assignment table cover any category; job titles only guess that otherwise.
  const gameAssignable = options.gameAssignableUids?.length ? new Set(options.gameAssignableUids) : null;
  const eligible = staff.flatMap((coach) => {
    const group = gameAssignable
      ? (gameAssignable.has(coach.uid) ? "all" : null)
      : getAssignmentGroups(coach);
    return group && coach.coaching ? [{ coach, group, attrs: coach.coaching }] : [];
  });
  const coaches = [...new Map(eligible.map((entry) => [coachKey(entry.coach), entry])).values()]
    .sort((a, b) => b.coach.ca - a.coach.ca || a.coach.name.localeCompare(b.coach.name, "vi"));
  const ratings = ASSIGNMENT_CATEGORIES.map(({ category, categoryIds }) =>
    coaches.map(({ group, attrs }) => {
      if (group !== "all" && group !== category.group) return undefined;
      // A combined column is only predicted at 5★ when both underlying skills reach 5★.
      return categoryIds.map((id) => calcCoachCategoryStars(attrs, id))
        .reduce((lowest, rating) => rating.score < lowest.score ? rating : lowest);
    })
  );
  const availableSlots = ratings.flatMap((values, index) => values.some(Boolean) ? [index] : []);
  const slotCount = availableSlots.length;
  const coachCapacity = coaches.flatMap((_, coachIndex) =>
    Array.from({ length: slotCount }, (_, repeatIndex) => ({ coachIndex, repeatIndex }))
  );
  // Each priority outweighs the largest total difference in the lower priorities.
  const starTierWeight = slotCount * 100 + 1;
  const fiveStarWeight = slotCount * (10 * starTierWeight + 100) + 1;
  const repeatPenalty = slotCount * (fiveStarWeight + 10 * starTierWeight + 100) + 1;
  const costs = availableSlots.map((slot) => coachCapacity.map(({ coachIndex, repeatIndex }) => {
    const rating = ratings[slot][coachIndex];
    if (!rating) return Infinity;
    return repeatIndex * repeatPenalty - (
      (rating.stars === 5 ? fiveStarWeight : 0) + 2 * rating.stars * starTierWeight + rating.pct
    );
  }));
  const assignedCoaches = new Map<number, number>();
  const coachLoads = Array<number>(coaches.length).fill(0);
  matchAssignmentCosts(costs).forEach((column, row) => {
    const { coachIndex } = coachCapacity[column];
    assignedCoaches.set(availableSlots[row], coachIndex);
    coachLoads[coachIndex]++;
  });

  const slots = ASSIGNMENT_CATEGORIES.map((assignment, slotIndex): CoachingAssignmentSlot => {
    const assignedIndex = assignedCoaches.get(slotIndex);
    const rating = assignedIndex === undefined ? undefined : ratings[slotIndex][assignedIndex];
    const bestCoach = assignedIndex === undefined ? null : coaches[assignedIndex].coach;
    const candidates = ratings[slotIndex].flatMap((candidate, coachIndex) => candidate ? [{
      coach: coaches[coachIndex].coach,
      stars: candidate.stars,
      score: candidate.score,
      assignedCount: coachLoads[coachIndex],
    }] : []).sort((a, b) => b.stars - a.stars || a.assignedCount - b.assignedCount || b.score - a.score);
    const runnerUp = candidates.find((candidate) => candidate.coach !== bestCoach) ?? null;
    return {
      ...assignment,
      bestCoach,
      bestStars: rating?.stars ?? 0,
      score: rating?.score ?? 0,
      assignedCount: assignedIndex === undefined ? 0 : coachLoads[assignedIndex],
      runnerUp,
      needsUpgrade: (rating?.stars ?? 0) < 5,
      candidates,
    };
  });

  return {
    slots,
    avgStars: Math.round(slots.reduce((sum, slot) => sum + slot.bestStars, 0) * 100 / slots.length) / 100,
    fiveStarCount: slots.filter((slot) => slot.bestStars === 5).length,
    weakSlotCount: slots.filter((slot) => slot.needsUpgrade).length,
    hasCoachingData: slotCount > 0,
  };
}

/** FM27 coach-table column ids, in the same order as the planner's slots. */
export const COACH_TABLE_CATEGORY_IDS = [
  "att_tactical", "att_technical", "def_tactical", "def_technical",
  "pos_tactical", "pos_technical", "goalkeeping", "fitness", "set_pieces",
] as const;
export type CoachTableCategoryId = (typeof COACH_TABLE_CATEGORY_IDS)[number];

/** Coach uids per FM27 column. */
export type CoachMatrix = Record<CoachTableCategoryId, number[]>;

const emptyMatrix = (): CoachMatrix =>
  Object.fromEntries(COACH_TABLE_CATEGORY_IDS.map((id) => [id, [] as number[]])) as unknown as CoachMatrix;

/**
 * Turns the lead plan into a full assignment. FM27 lowers a coach's rating for every
 * extra category they cover, and a category's workload drops as more coaches share it,
 * so every remaining coach joins exactly one category: the least-staffed one they suit.
 */
export function buildCoachMatrix(plan: CoachingAssignmentPlan): CoachMatrix {
  const matrix = emptyMatrix();
  const leads = new Set<number>();
  plan.slots.forEach((slot, index) => {
    const uid = slot.bestCoach?.uid;
    if (uid && uid > 0) {
      matrix[COACH_TABLE_CATEGORY_IDS[index]].push(uid);
      leads.add(uid);
    }
  });

  const options = new Map<number, Array<{ index: number; stars: number }>>();
  plan.slots.forEach((slot, index) => {
    for (const { coach, stars } of slot.candidates) {
      if (!(coach.uid > 0) || leads.has(coach.uid)) continue;
      const list = options.get(coach.uid) ?? [];
      list.push({ index, stars });
      options.set(coach.uid, list);
    }
  });

  // Specialists (fewest valid columns) first so generalists fill what is left.
  const supporters = [...options.entries()].sort(
    (a, b) => a[1].length - b[1].length || Math.max(...b[1].map((o) => o.stars)) - Math.max(...a[1].map((o) => o.stars)) || a[0] - b[0]
  );
  for (const [uid, choices] of supporters) {
    const best = [...choices].sort(
      (a, b) =>
        matrix[COACH_TABLE_CATEGORY_IDS[a.index]].length - matrix[COACH_TABLE_CATEGORY_IDS[b.index]].length ||
        b.stars - a.stars ||
        a.index - b.index
    )[0];
    matrix[COACH_TABLE_CATEGORY_IDS[best.index]].push(uid);
  }
  return matrix;
}

export interface CoachAssignmentChange {
  categoryId: CoachTableCategoryId;
  uid: number;
  assign: boolean;
}

/** Assignments first, then removals, so no column is ever left empty mid-way. */
export function diffCoachMatrix(current: Partial<CoachMatrix>, target: CoachMatrix): CoachAssignmentChange[] {
  const adds: CoachAssignmentChange[] = [];
  const removes: CoachAssignmentChange[] = [];
  for (const categoryId of COACH_TABLE_CATEGORY_IDS) {
    const now = new Set(current[categoryId] ?? []);
    const next = new Set(target[categoryId]);
    for (const uid of next) if (!now.has(uid)) adds.push({ categoryId, uid, assign: true });
    for (const uid of now) if (!next.has(uid)) removes.push({ categoryId, uid, assign: false });
  }
  return [...adds, ...removes];
}

export const COACH_TABLE_CATEGORY_LABELS: Readonly<Record<CoachTableCategoryId, string>> = {
  att_tactical: "Tấn công — Chiến thuật",
  att_technical: "Tấn công — Kỹ thuật",
  def_tactical: "Phòng ngự — Chiến thuật",
  def_technical: "Phòng ngự — Kỹ thuật",
  pos_tactical: "Kiểm soát — Chiến thuật",
  pos_technical: "Kiểm soát — Kỹ thuật",
  goalkeeping: "Thủ môn",
  fitness: "Thể lực",
  set_pieces: "Tình huống cố định",
};
