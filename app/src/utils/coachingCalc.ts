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
