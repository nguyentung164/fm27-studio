import type { CustomWeightProfile, FieldItem } from "../types";
import { ATTR_LABELS_VI, type AttrKey } from "./tacticalFit";
import { normalizeSearch } from "./text";

// ============================================================================
// FM27 Studio — FM-Arena Meta Score & Custom Role Weighting Engine
// ============================================================================

export type MetaVerdict =
  | "meta_monster"
  | "overperformer"
  | "balanced"
  | "ca_bloat";

export interface MetaStrengthItem {
  key: string;
  labelVi: string;
  value: number;
}

export interface MetaThresholdWarning {
  key: string;
  labelVi: string;
  value: number;
  minRecommended: number;
}

export interface MetaScoreResult {
  metaScore: number; // 0-100
  customScore?: number; // 0-100 when a CustomWeightProfile matches & has real attributes
  customEfficiencyGap?: number; // customScore - caExpectedScore
  customVerdict?: MetaVerdict;
  customVerdictLabel?: string;
  physicalIndex: number; // 0-100
  caExpectedScore: number; // baseline expected score from CA
  efficiencyGap: number; // metaScore - caExpectedScore
  verdict: MetaVerdict;
  verdictLabel: string;
  isEstimated: boolean;
  topStrengths: MetaStrengthItem[];
  thresholdWarnings: MetaThresholdWarning[];
}

export interface MetaScoreInput {
  ca: number;
  pa?: number;
  age?: number;
  position?: string;
  isGoalkeeper?: boolean;
  attrs?: Partial<Record<string, number>>;
}

export interface MetaAttrCategoryGroup {
  id: "physical" | "mental" | "technical" | "goalkeeping";
  labelVi: string;
  subtitleVi: string;
  keys: AttrKey[];
}

export const META_ATTR_CATEGORIES: readonly MetaAttrCategoryGroup[] = [
  {
    id: "physical",
    labelVi: "Thể chất (FM-Arena Meta)",
    subtitleVi: "Nhóm chỉ số tác động mạnh nhất đến Match Engine",
    keys: [
      "pace",
      "acceleration",
      "stamina",
      "jumpingReach",
      "agility",
      "balance",
      "strength",
      "naturalFitness",
    ],
  },
  {
    id: "mental",
    labelVi: "Tinh thần",
    subtitleVi: "Tư duy chiến thuật, phản ứng và tính ổn định",
    keys: [
      "anticipation",
      "concentration",
      "workRate",
      "decisions",
      "composure",
      "offTheBall",
      "positioning",
      "vision",
      "teamwork",
      "determination",
      "bravery",
      "aggression",
      "flair",
      "leadership",
    ],
  },
  {
    id: "technical",
    labelVi: "Kỹ thuật",
    subtitleVi: "Kỹ năng xử lý bóng, dứt điểm và tranh chấp",
    keys: [
      "dribbling",
      "passing",
      "finishing",
      "tackling",
      "marking",
      "firstTouch",
      "technique",
      "crossing",
      "heading",
      "longShots",
      "corners",
      "freeKickTaking",
      "penaltyTaking",
      "longThrows",
    ],
  },
  {
    id: "goalkeeping",
    labelVi: "Thủ môn",
    subtitleVi: "Chuyên biệt cho vị trí Thủ môn (GK)",
    keys: [
      "reflexes",
      "oneOnOnes",
      "handling",
      "aerialReach",
      "commandOfArea",
      "communication",
      "kicking",
      "throwing",
      "rushingOut",
      "punching",
      "eccentricity",
    ],
  },
];

// Core FM-Arena Match-Engine Meta Weights (Outfield Baseline — exact 0.5-step scale matching Rating Editor)
// Calibrated to empirical FM-Arena Match Engine testing:
// Tier 1: Pace & Acceleration (dominant); Tier 2: Jumping Reach (CB/ST #1 aerial), Stamina, Agility,
// Balance, Anticipation, Concentration, Dribbling; Tier 3: Decisions, Composure, Work Rate, Off The Ball, Positioning, Passing.
export const FM_ARENA_OUTFIELD_WEIGHTS: Readonly<Partial<Record<AttrKey, number>>> = {
  // Physical (Engine-proven dominant tier)
  pace: 5.0,
  acceleration: 5.0,
  stamina: 3.0,
  jumpingReach: 2.5, // Upgraded to 4.5 for CB & 4.0 for ST, toned to 1.0 for Wingers/AMs
  agility: 3.0,
  balance: 2.5,
  strength: 1.5,
  naturalFitness: 0.5,
  // Mental
  anticipation: 3.0,
  concentration: 2.5,
  workRate: 1.5,
  decisions: 1.5,
  composure: 1.5,
  offTheBall: 1.5,
  positioning: 1.5,
  vision: 1.0,
  teamwork: 0.5,
  determination: 0.5,
  // Technical
  dribbling: 2.5,
  passing: 1.5,
  firstTouch: 1.5,
  technique: 1.0,
  finishing: 1.0,
  tackling: 1.0,
  marking: 0.5,
  crossing: 0.5,
  heading: 0.5,
};

// Core FM-Arena Match-Engine Meta Weights (Goalkeeper — exact 0.5-step scale)
// Calibrated to FM-Arena GK testing: Reflexes, Agility & One On Ones overwhelmingly dominate shot-stopping,
// followed by Handling, Concentration, Positioning & Anticipation; distribution/aerial are secondary.
export const FM_ARENA_GK_WEIGHTS: Readonly<Partial<Record<AttrKey, number>>> = {
  reflexes: 5.0,
  agility: 4.5,
  oneOnOnes: 3.5,
  handling: 2.5,
  concentration: 2.5,
  positioning: 2.5,
  anticipation: 2.0,
  aerialReach: 2.0,
  commandOfArea: 1.5,
  acceleration: 1.5,
  decisions: 1.0,
  communication: 1.0,
  kicking: 1.0,
  composure: 1.0,
  rushingOut: 1.0,
  throwing: 0.5,
  passing: 0.5,
  firstTouch: 0.5,
};

// Physical-only index weights
const OUTFIELD_PHYSICAL_WEIGHTS: Readonly<Partial<Record<AttrKey, number>>> = {
  pace: 5.0,
  acceleration: 5.0,
  stamina: 3.0,
  jumpingReach: 2.5,
  agility: 3.0,
  balance: 2.5,
  strength: 1.5,
  naturalFitness: 0.5,
};

const GK_PHYSICAL_WEIGHTS: Readonly<Partial<Record<AttrKey, number>>> = {
  agility: 4.5,
  aerialReach: 2.5,
  acceleration: 1.5,
  jumpingReach: 1.5,
  balance: 1.0,
  strength: 1.0,
  naturalFitness: 0.5,
  stamina: 0.5,
  pace: 0.5,
};

type PositionBucket = "GK" | "CB" | "FB" | "MID" | "WING_AM" | "ST" | "GENERAL";

const POSITION_TUNING_OVERRIDES: Record<
  Exclude<PositionBucket, "GK" | "GENERAL">,
  Partial<Record<AttrKey, number>>
> = {
  CB: {
    jumpingReach: 4.5,
    acceleration: 4.5,
    pace: 4.0,
    strength: 2.5,
    tackling: 2.5,
    marking: 2.0,
    positioning: 2.5,
    heading: 1.5,
    finishing: 0,
    crossing: 0,
    offTheBall: 0,
    dribbling: 1.0,
  },
  FB: {
    stamina: 3.5,
    crossing: 1.5,
    tackling: 2.0,
    positioning: 1.5,
    marking: 1.5,
    dribbling: 2.0,
    finishing: 0,
    heading: 0.5,
  },
  MID: {
    passing: 2.5,
    vision: 2.0,
    firstTouch: 2.0,
    decisions: 2.0,
    workRate: 2.0,
    tackling: 1.5,
    positioning: 1.5,
    jumpingReach: 1.5,
    finishing: 0.5,
    crossing: 0.5,
  },
  WING_AM: {
    dribbling: 3.0,
    passing: 2.0,
    offTheBall: 2.0,
    finishing: 2.0,
    crossing: 1.5,
    vision: 1.5,
    firstTouch: 2.0,
    jumpingReach: 1.0,
    tackling: 0,
    marking: 0,
    positioning: 0,
  },
  ST: {
    jumpingReach: 4.0,
    finishing: 2.5,
    offTheBall: 2.5,
    composure: 2.0,
    heading: 1.5,
    firstTouch: 1.5,
    tackling: 0,
    marking: 0,
    positioning: 0,
    crossing: 0,
  },
};

const OUTFIELD_THRESHOLDS: ReadonlyArray<{ key: AttrKey; minRecommended: number }> = [
  { key: "pace", minRecommended: 11 },
  { key: "acceleration", minRecommended: 11 },
  { key: "stamina", minRecommended: 11 },
  { key: "workRate", minRecommended: 11 },
  { key: "anticipation", minRecommended: 11 },
  { key: "concentration", minRecommended: 11 },
];

const AERIAL_POSITION_THRESHOLDS: ReadonlyArray<{ key: AttrKey; minRecommended: number }> = [
  { key: "jumpingReach", minRecommended: 11 },
];

const GK_THRESHOLDS: ReadonlyArray<{ key: AttrKey; minRecommended: number }> = [
  { key: "reflexes", minRecommended: 11 },
  { key: "agility", minRecommended: 11 },
  { key: "aerialReach", minRecommended: 11 },
  { key: "oneOnOnes", minRecommended: 11 },
  { key: "handling", minRecommended: 11 },
  { key: "concentration", minRecommended: 11 },
  { key: "positioning", minRecommended: 11 },
];

const VERDICT_LABELS: Record<MetaVerdict, string> = {
  meta_monster: "Quái vật Meta",
  overperformer: "Đá vượt CA",
  balanced: "Cân bằng",
  ca_bloat: "Phồng CA",
};

// ---------------------------------------------------------------------------
// Built-in Custom Weight Profiles (4 ready-to-use FM-Arena & tactical presets)
// ---------------------------------------------------------------------------

const BUILT_IN_TIMESTAMP = "2026-01-01T00:00:00.000Z";

export const BUILT_IN_WEIGHT_PROFILES: CustomWeightProfile[] = [
  {
    id: "builtin_fm_arena_meta",
    name: "FM-Arena Meta Chuẩn",
    description:
      "Mô hình chuẩn FM-Arena Match Engine (bước 0.5): ưu tiên Tốc độ, Tăng tốc, Thể lực, Phán đoán, Bật nhảy, Nhanh nhẹn, Thăng bằng & Tập trung (GK ưu tiên Phản xạ + Nhanh nhẹn + 1 đối 1).",
    positionGroup: "ALL",
    autoRoleFilter: true,
    weights: {
      pace: 5.0,
      acceleration: 5.0,
      stamina: 3.0,
      jumpingReach: 2.5,
      agility: 3.0,
      balance: 2.5,
      strength: 1.5,
      naturalFitness: 0.5,
      anticipation: 3.0,
      concentration: 2.5,
      workRate: 1.5,
      decisions: 1.5,
      composure: 1.5,
      offTheBall: 1.5,
      positioning: 1.5,
      vision: 1.0,
      teamwork: 0.5,
      determination: 0.5,
      dribbling: 2.5,
      passing: 1.5,
      firstTouch: 1.5,
      technique: 1.0,
      finishing: 1.0,
      tackling: 1.0,
      marking: 0.5,
      crossing: 0.5,
      heading: 0.5,
      reflexes: 5.0,
      oneOnOnes: 3.5,
      handling: 2.5,
      aerialReach: 2.0,
      commandOfArea: 1.5,
      communication: 1.0,
      kicking: 1.0,
      rushingOut: 1.0,
      throwing: 0.5,
    },
    updatedAt: BUILT_IN_TIMESTAMP,
  },
  {
    id: "builtin_gegenpress",
    name: "Gegenpress Cường độ cao",
    description:
      "Tối ưu pressing tầm cao toàn sân: đẩy mạnh Thể lực, Cần cù, Tốc độ, Tăng tốc, Phán đoán, Đồng đội, Quyết liệt và Thủ môn quét (OOP Sweeper Keeper) băng ra cắt bóng.",
    positionGroup: "ALL",
    weights: {
      pace: 4.5,
      acceleration: 4.5,
      stamina: 5.0,
      workRate: 4.5,
      teamwork: 3.5,
      aggression: 2.5,
      anticipation: 3.5,
      concentration: 2.5,
      agility: 2.5,
      balance: 2.0,
      strength: 2.0,
      naturalFitness: 2.0,
      tackling: 2.0,
      positioning: 2.0,
      offTheBall: 2.5,
      decisions: 2.0,
      passing: 2.0,
      dribbling: 2.0,
      firstTouch: 2.0,
      reflexes: 4.5,
      rushingOut: 3.5,
      oneOnOnes: 3.5,
      handling: 2.5,
      aerialReach: 2.0,
      commandOfArea: 2.0,
      kicking: 2.0,
    },
    updatedAt: BUILT_IN_TIMESTAMP,
  },
  {
    id: "builtin_tiki_taka",
    name: "Tiki-Taka Kiểm soát",
    description:
      "Đề cao kiểm soát bóng và phối hợp nhóm nhỏ: Chuyền bóng, Bước một, Tầm nhìn, Kỹ thuật, Quyết đoán, Bình tĩnh, Chạy chỗ và thủ môn phát bóng chân tốt.",
    positionGroup: "ALL",
    weights: {
      passing: 5.0,
      firstTouch: 4.5,
      vision: 4.5,
      technique: 4.0,
      decisions: 4.0,
      composure: 4.0,
      anticipation: 3.5,
      offTheBall: 3.5,
      teamwork: 3.5,
      dribbling: 3.0,
      agility: 3.0,
      balance: 2.5,
      stamina: 2.5,
      pace: 2.5,
      acceleration: 3.0,
      workRate: 2.5,
      concentration: 2.5,
      positioning: 2.0,
      finishing: 2.0,
      reflexes: 4.0,
      kicking: 3.5,
      throwing: 2.5,
      handling: 2.5,
      oneOnOnes: 2.5,
      aerialReach: 2.0,
      commandOfArea: 2.0,
    },
    updatedAt: BUILT_IN_TIMESTAMP,
  },
  {
    id: "builtin_counter_attack",
    name: "Phòng ngự Phản công",
    description:
      "Khối phòng ngự chặt chuyển trạng thái siêu tốc: Tốc độ, Tăng tốc, Chọn vị trí, Tập trung, Bật nhảy, Tắc bóng, Chạy chỗ và Dứt điểm.",
    positionGroup: "ALL",
    weights: {
      pace: 5.0,
      acceleration: 5.0,
      positioning: 3.5,
      concentration: 3.5,
      anticipation: 3.5,
      jumpingReach: 3.5,
      strength: 3.0,
      tackling: 3.0,
      marking: 3.0,
      stamina: 3.0,
      workRate: 3.0,
      offTheBall: 3.5,
      finishing: 3.0,
      composure: 2.5,
      dribbling: 2.5,
      passing: 2.0,
      agility: 2.0,
      balance: 2.0,
      reflexes: 5.0,
      oneOnOnes: 3.5,
      handling: 3.0,
      aerialReach: 3.0,
      commandOfArea: 2.5,
      throwing: 2.0,
      kicking: 2.0,
    },
    updatedAt: BUILT_IN_TIMESTAMP,
  },
];

const BUILT_IN_ID_SET = new Set(BUILT_IN_WEIGHT_PROFILES.map((p) => p.id));

export function isBuiltInWeightProfile(id: string): boolean {
  return BUILT_IN_ID_SET.has(id);
}

// ---------------------------------------------------------------------------
// Helpers: Clamping, Rounding, Position & GK Detection
// ---------------------------------------------------------------------------

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function round1(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 10) / 10;
}

function isGoalkeeperPositionText(position?: string): boolean {
  if (!position) return false;
  const norm = normalizeSearch(position);
  if (!norm) return false;
  return (
    /(^|[\s,/(])gk([\s,/)]|$)/i.test(norm) ||
    /(^|[\s,/(])tm([\s,/)]|$)/i.test(norm) ||
    norm.includes("goalkeeper") ||
    norm.includes("thu mon")
  );
}

function classifyPositionClause(normClause: string): PositionBucket | null {
  if (!normClause) return null;
  if (
    /(^|[\s,/(])gk([\s,/)]|$)/i.test(normClause) ||
    /(^|[\s,/(])tm([\s,/)]|$)/i.test(normClause) ||
    normClause.includes("goalkeeper") ||
    normClause.includes("thu mon")
  ) {
    return "GK";
  }
  // Center Back (check before FB so "D (RC)" / "D (LC)" / "D (C)" classify as CB)
  if (
    /\bdc\b/.test(normClause) ||
    /\bcb\b/.test(normClause) ||
    /\bd\s*\(\s*c\s*\)/.test(normClause) ||
    /\bd\s*\([lrc]*c[lrc]*\)/.test(normClause) ||
    /\bhv\s*\([gtp]*g[gtp]*\)/.test(normClause) ||
    normClause.includes("trung ve") ||
    normClause.includes("hau ve trung tam") ||
    normClause.includes("center back") ||
    normClause.includes("centre back")
  ) {
    return "CB";
  }
  // Fullback / Wingback (supports multi-slash FM27 strings like "D/WB/M/AM (L)", "WB/AM (R)", "HV/HVC/TV/TVTC (T)")
  if (
    /\b(dl|dr|wbl|wbr|fb|lb|rb)\b/.test(normClause) ||
    /\b(d|wb)(\s*\/\s*(wb|m|am))*\s*\(\s*[lr]+\s*\)/.test(normClause) ||
    /\bhv(c)?(\s*\/\s*(hvc|tv|tvtc))*\s*\(\s*[tp]+\s*\)/.test(normClause) ||
    normClause.includes("hau ve canh") ||
    normClause.includes("wing back") ||
    normClause.includes("full back")
  ) {
    return "FB";
  }
  // Winger / Attacking Mid (check on primary clause so "AM (RLC), ST (C)" classifies as WING_AM, not ST!)
  if (
    /\b(aml|amr|amc|am|ml|mr|lw|rw|tvtc)\b/.test(normClause) ||
    /\bm\s*\(\s*[lr]+\s*\)/.test(normClause) ||
    /\btv\s*\(\s*[tp]+\s*\)/.test(normClause) ||
    normClause.includes("chay canh") ||
    normClause.includes("winger") ||
    normClause.includes("tien ve cong") ||
    normClause.includes("tien ve tan cong")
  ) {
    return "WING_AM";
  }
  // Striker / Forward
  if (
    /\b(st|cf|td)\b/.test(normClause) ||
    normClause.includes("striker") ||
    normClause.includes("tien dao") ||
    normClause.includes("trung phong")
  ) {
    return "ST";
  }
  // Central / Defensive Mid (covers "M (C)", "M (RC)", "M (LC)", "M (RLC)", "TV (G)", "TV (TG/PG/TPG)")
  if (
    /\b(dm|mc|cm|cdm|tvpn)\b/.test(normClause) ||
    /\bm\s*\(\s*[lrc]*c[lrc]*\s*\)/.test(normClause) ||
    /\btv\s*\(\s*[gtp]*g[gtp]*\s*\)/.test(normClause) ||
    normClause.includes("tien ve") ||
    normClause.includes("midfield")
  ) {
    return "MID";
  }
  return null;
}

function detectPositionBucket(
  position?: string,
  isGoalkeeper?: boolean,
  normalizedAttrs?: Partial<Record<AttrKey, number>>
): PositionBucket {
  if (isGoalkeeper === true) return "GK";
  if (isGoalkeeper !== false && isGoalkeeperPositionText(position)) {
    return "GK";
  }

  const norm = normalizeSearch(position ?? "");
  if (norm) {
    // Evaluate comma-separated clauses in order so primary position ("AM (RLC), ST (C)")
    // takes precedence over secondary versatility instead of misclassifying wingers as target-man STs.
    const clauses = norm
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean);
    for (const clause of clauses) {
      const hit = classifyPositionClause(clause);
      if (hit) return hit;
    }
    const whole = classifyPositionClause(norm);
    if (whole) return whole;
  }

  // Fallback GK inference if explicit flag absent and only GK-specific attrs exist
  if (isGoalkeeper === undefined && normalizedAttrs) {
    const gkSignals =
      (normalizedAttrs.reflexes !== undefined ? 1 : 0) +
      (normalizedAttrs.handling !== undefined ? 1 : 0) +
      (normalizedAttrs.aerialReach !== undefined ? 1 : 0) +
      (normalizedAttrs.oneOnOnes !== undefined ? 1 : 0);
    const outfieldSignals =
      (normalizedAttrs.finishing !== undefined ? 1 : 0) +
      (normalizedAttrs.dribbling !== undefined ? 1 : 0) +
      (normalizedAttrs.tackling !== undefined ? 1 : 0) +
      (normalizedAttrs.crossing !== undefined ? 1 : 0);
    if (gkSignals >= 2 && outfieldSignals === 0) {
      return "GK";
    }
  }

  return "GENERAL";
}

// ---------------------------------------------------------------------------
// Canonical AttrKey Alias Map (Vietnamese + English + CamelCase + RAM keys)
// ---------------------------------------------------------------------------

const CANONICAL_ATTR_KEYS = new Set<string>(Object.keys(ATTR_LABELS_VI));

const ATTR_ALIAS_MAP: Readonly<Record<string, AttrKey>> = {
  // Physical
  pace: "pace",
  "toc do": "pace",
  "toc do chay": "pace",
  acceleration: "acceleration",
  "tang toc": "acceleration",
  "kha nang tang toc": "acceleration",
  stamina: "stamina",
  "suc ben": "stamina",
  "the luc": "stamina",
  "jumping reach": "jumpingReach",
  jumpingreach: "jumpingReach",
  jumping: "jumpingReach",
  "bat cao": "jumpingReach",
  "kha nang bat cao": "jumpingReach",
  "bat nhay": "jumpingReach",
  nhay: "jumpingReach",
  agility: "agility",
  "linh hoat": "agility",
  "nhanh nhen": "agility",
  "kheo leo": "agility",
  balance: "balance",
  "thang bang": "balance",
  strength: "strength",
  "suc manh": "strength",
  "natural fitness": "naturalFitness",
  naturalfitness: "naturalFitness",
  "the luc tu nhien": "naturalFitness",
  "the trang tu nhien": "naturalFitness",
  "the chat tu nhien": "naturalFitness",

  // Mental
  anticipation: "anticipation",
  "phan doan": "anticipation",
  "doc tinh huong": "anticipation",
  bravery: "bravery",
  "dung cam": "bravery",
  composure: "composure",
  "binh tinh": "composure",
  concentration: "concentration",
  "tap trung": "concentration",
  decisions: "decisions",
  "ra quyet dinh": "decisions",
  "quyet dinh": "decisions",
  "quyet doan": "decisions",
  determination: "determination",
  "quyet tam": "determination",
  flair: "flair",
  "ngau hung": "flair",
  "dot bien": "flair",
  leadership: "leadership",
  "lanh dao": "leadership",
  "thu linh": "leadership",
  "off the ball": "offTheBall",
  offtheball: "offTheBall",
  "di chuyen khong bong": "offTheBall",
  "chay cho": "offTheBall",
  movement: "offTheBall",
  positioning: "positioning",
  "chon vi tri": "positioning",
  teamwork: "teamwork",
  "dong doi": "teamwork",
  "tinh than dong doi": "teamwork",
  vision: "vision",
  "tam nhin": "vision",
  "work rate": "workRate",
  workrate: "workRate",
  "nang no": "workRate",
  "can cu": "workRate",
  "cham chi": "workRate",
  aggression: "aggression",
  "quyet liet": "aggression",

  // Technical
  finishing: "finishing",
  "dut diem": "finishing",
  "first touch": "firstTouch",
  firsttouch: "firstTouch",
  "buoc mot": "firstTouch",
  "cham buoc mot": "firstTouch",
  passing: "passing",
  "chuyen bong": "passing",
  dribbling: "dribbling",
  "re bong": "dribbling",
  technique: "technique",
  "ky thuat": "technique",
  crossing: "crossing",
  "tat bong": "crossing",
  tackling: "tackling",
  "tac bong": "tackling",
  "xoac bong": "tackling",
  marking: "marking",
  "kem nguoi": "marking",
  heading: "heading",
  "danh dau": "heading",
  "long shots": "longShots",
  longshots: "longShots",
  "sut xa": "longShots",
  corners: "corners",
  "phat goc": "corners",
  "free kick taking": "freeKickTaking",
  freekicktaking: "freeKickTaking",
  "free kicks": "freeKickTaking",
  freekicks: "freeKickTaking",
  "da phat": "freeKickTaking",
  "penalty taking": "penaltyTaking",
  penaltytaking: "penaltyTaking",
  penalties: "penaltyTaking",
  "phat den": "penaltyTaking",
  "da phat den": "penaltyTaking",
  "long throws": "longThrows",
  longthrows: "longThrows",
  "nem bien": "longThrows",
  "nem bien xa": "longThrows",

  // Goalkeeping
  reflexes: "reflexes",
  "phan xa": "reflexes",
  "one on ones": "oneOnOnes",
  oneonones: "oneOnOnes",
  "1 doi 1": "oneOnOnes",
  "mot doi mot": "oneOnOnes",
  "doi mat": "oneOnOnes",
  "doi mat 1v1": "oneOnOnes",
  handling: "handling",
  "bat bong": "handling",
  "bat dinh bong": "handling",
  "aerial reach": "aerialReach",
  aerialreach: "aerialReach",
  "tam voi tren khong": "aerialReach",
  "khong chien tm": "aerialReach",
  "xu ly bong bong": "aerialReach",
  "tam voi": "aerialReach",
  "command of area": "commandOfArea",
  commandofarea: "commandOfArea",
  "chi huy vong cam": "commandOfArea",
  "lam chu vong cam": "commandOfArea",
  communication: "communication",
  "giao tiep": "communication",
  "chi huy hang thu": "communication",
  kicking: "kicking",
  "phat bong": "kicking",
  "phat bong chan": "kicking",
  throwing: "throwing",
  "nem bong": "throwing",
  "rushing out": "rushingOut",
  "rushing out tendency": "rushingOut",
  rushingout: "rushingOut",
  rushingouttendency: "rushingOut",
  "bang ra": "rushingOut",
  "xu huong bang ra": "rushingOut",
  "bang ra (xu huong)": "rushingOut",
  eccentricity: "eccentricity",
  "lap di": "eccentricity",
  "do lap di": "eccentricity",
  "dot bien tm": "eccentricity",
  punching: "punching",
  "punching tendency": "punching",
  punchingtendency: "punching",
  "dam bong": "punching",
  "xu huong dam bong": "punching",
  "dam bong (xu huong)": "punching",
};

const STAFF_ONLY_PATH_RX = /(vai tro nhan vien|staff role|non.?player|huan luyen)/i;

export function resolveCanonicalAttrKey(rawKey: string): AttrKey | null {
  const trimmed = (rawKey ?? "").trim();
  if (!trimmed) return null;
  if (CANONICAL_ATTR_KEYS.has(trimmed)) {
    return trimmed as AttrKey;
  }

  // Strip common prefixes like "Attribute" or "attr_"
  const stripped = trimmed.replace(/^(attribute[_\s-]?|attr[_\s-]?)/i, "");
  if (CANONICAL_ATTR_KEYS.has(stripped)) {
    return stripped as AttrKey;
  }

  // Normalize accents and spaces (e.g., "Tốc độ" -> "toc do", "Jumping_Reach" -> "jumping reach")
  const norm = normalizeSearch(stripped.replace(/[_-]+/g, " "));
  if (ATTR_ALIAS_MAP[norm]) {
    return ATTR_ALIAS_MAP[norm];
  }

  // Compact alphanumeric lookup (e.g. "JumpingReach" -> "jumpingreach")
  const compact = norm.replace(/[^a-z0-9]/g, "");
  if (ATTR_ALIAS_MAP[compact]) {
    return ATTR_ALIAS_MAP[compact];
  }

  return null;
}

function normalizeAttrMap(
  raw?: Partial<Record<string, number>>
): Partial<Record<AttrKey, number>> {
  const out: Partial<Record<AttrKey, number>> = {};
  if (!raw || typeof raw !== "object") return out;

  for (const [k, v] of Object.entries(raw)) {
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    if (v <= 0 || v > 20) continue;
    const canonical = resolveCanonicalAttrKey(k);
    if (canonical) {
      out[canonical] = clamp(v, 1, 20);
    }
  }
  return out;
}

/**
 * Extracts canonical 1..20 FM attribute numbers from Vietnamese or English `FieldItem` arrays.
 */
export function extractNumericAttrsFromFields(
  fields: FieldItem[]
): Partial<Record<string, number>> {
  const out: Partial<Record<string, number>> = {};
  if (!Array.isArray(fields) || fields.length === 0) return out;

  for (const field of fields) {
    if (!field || !field.name) continue;
    if (
      field.kind &&
      field.kind !== "number" &&
      field.kind !== "unknown" &&
      field.kind !== "string"
    ) {
      continue;
    }

    const normPath = normalizeSearch(field.path ?? "");
    if (normPath && STAFF_ONLY_PATH_RX.test(normPath)) {
      continue;
    }

    const canonical = resolveCanonicalAttrKey(field.name);
    if (!canonical) continue;

    const rawStr = (field.value ?? "").trim() || (field.displayValue ?? "").trim();
    if (!rawStr) continue;

    // Parse clean numeric value (handles "16", "16.0", "16 / 20" not matched strictly unless numeric)
    if (!/^[+-]?\d+(?:\.\d+)?$/.test(rawStr)) continue;
    const num = Number(rawStr);
    if (!Number.isFinite(num) || num < 1 || num > 20) continue;

    // Prefer writable / first valid attr20 value if duplicate field names exist
    if (out[canonical] === undefined || !field.isReadOnly) {
      out[canonical] = num;
    }
  }

  return out;
}

// ---------------------------------------------------------------------------
// Core Weighted Score & Meta Engine Computation
// ---------------------------------------------------------------------------

function buildMetaWeightsForBucket(
  bucket: PositionBucket
): Partial<Record<AttrKey, number>> {
  if (bucket === "GK") {
    return { ...FM_ARENA_GK_WEIGHTS };
  }
  const base: Partial<Record<AttrKey, number>> = { ...FM_ARENA_OUTFIELD_WEIGHTS };
  if (bucket !== "GENERAL") {
    const overrides = POSITION_TUNING_OVERRIDES[bucket];
    for (const [k, w] of Object.entries(overrides)) {
      base[k as AttrKey] = w;
    }
  }
  return base;
}

function computeWeightedScore100(
  attrs: Partial<Record<AttrKey, number>>,
  weights: Partial<Record<string, number>>
): { score: number; matchedCount: number; totalWeight: number } {
  let weightedSum = 0;
  let totalWeight = 0;
  let matchedCount = 0;

  for (const [rawKey, weight] of Object.entries(weights)) {
    if (typeof weight !== "number" || !Number.isFinite(weight) || weight <= 0) {
      continue;
    }
    const key = resolveCanonicalAttrKey(rawKey);
    if (!key) continue;
    const val = attrs[key];
    if (typeof val !== "number" || !Number.isFinite(val) || val <= 0) {
      continue;
    }
    weightedSum += val * weight;
    totalWeight += weight;
    matchedCount += 1;
  }

  if (totalWeight <= 0) {
    return { score: 0, matchedCount: 0, totalWeight: 0 };
  }

  const avg20 = weightedSum / totalWeight;
  const score = clamp((avg20 / 20) * 100, 0, 100);
  return { score, matchedCount, totalWeight };
}

const GK_ONLY_ATTR_KEY_SET = new Set<AttrKey>(META_ATTR_CATEGORIES[3].keys);
// Strictly outfield technical/attacking stats excluded for GKs even in GK-scoped profiles
const STRICT_OUTFIELD_TECH_KEY_SET = new Set<AttrKey>([
  "finishing",
  "dribbling",
  "crossing",
  "marking",
  "tackling",
  "heading",
  "longShots",
  "corners",
  "freeKickTaking",
  "penaltyTaking",
  "longThrows",
  "offTheBall",
  "flair",
]);
// Additional outfield-biased physical/mental stats excluded for GKs on mixed ALL profiles
// (so outfield Gegenpress/Counter weights like aggression/workRate/stamina/balance don't tank elite GKs),
// while user-created positionGroup="GK" profiles can explicitly tune strength/balance/bravery/jumpingReach if desired.
const ALL_PROFILE_GK_EXCLUDED_KEY_SET = new Set<AttrKey>([
  ...STRICT_OUTFIELD_TECH_KEY_SET,
  "workRate",
  "stamina",
  "pace",
  "aggression",
  "balance",
  "strength",
  "teamwork",
  "naturalFitness",
  "jumpingReach",
  "technique",
  "vision",
  "bravery",
]);

const ATTACKER_EXCLUDED_ALL_KEYS = new Set<AttrKey>([
  "tackling",
  "marking",
  "positioning",
]);
const CB_EXCLUDED_ALL_KEYS = new Set<AttrKey>([
  "finishing",
  "crossing",
  "offTheBall",
]);

export function matchesCustomWeightPositionGroup(
  positionGroup: CustomWeightProfile["positionGroup"] | undefined,
  bucket: PositionBucket,
  position?: string
): boolean {
  if (!positionGroup || positionGroup === "ALL") return true;
  if (positionGroup === "GK") return bucket === "GK";
  if (positionGroup === "DEF") return bucket === "CB" || bucket === "FB";
  if (positionGroup === "MID") {
    if (bucket === "MID") return true;
    // Allow attacking-midfield CAMs ("AM (C)" / "TVTC (G)") whose primary clause is central AM,
    // without misclassifying fullbacks ("D (L), M (L)") or pure strikers ("ST (C), AM (C)") as MID.
    if (bucket === "WING_AM") {
      const firstClause = normalizeSearch((position ?? "").split(",")[0] ?? "");
      return (
        /\bamc\b/.test(firstClause) ||
        /\bam\s*\([^)]*c[^)]*\)/.test(firstClause) ||
        /\btvtc\s*\([^)]*g[^)]*\)/.test(firstClause)
      );
    }
    return false;
  }
  if (positionGroup === "ATT") {
    return bucket === "ST" || bucket === "WING_AM";
  }
  return true;
}

function filterCustomWeightsForPlayerRole(
  weights: Partial<Record<string, number>>,
  bucket: PositionBucket,
  positionGroup: CustomWeightProfile["positionGroup"] | undefined,
  applyAllRoleFilter: boolean
): Partial<Record<string, number>> {
  const isGk = bucket === "GK";
  const gkExcludeSet =
    positionGroup === "GK"
      ? STRICT_OUTFIELD_TECH_KEY_SET
      : ALL_PROFILE_GK_EXCLUDED_KEY_SET;
  const filtered: Partial<Record<string, number>> = {};

  for (const [rawKey, weight] of Object.entries(weights)) {
    if (typeof weight !== "number" || !Number.isFinite(weight) || weight <= 0) {
      continue;
    }
    const key = resolveCanonicalAttrKey(rawKey);
    if (!key) continue;
    if (!isGk && GK_ONLY_ATTR_KEY_SET.has(key)) continue;
    if (isGk && gkExcludeSet.has(key)) continue;

    let effectiveWeight = weight;
    if (applyAllRoleFilter) {
      // Consistently prevent ALL profiles (built-in AND duplicated/custom) from penalizing
      // attackers on defensive stats, center backs on finishing/off-the-ball, or GKs on sprint acceleration.
      if (isGk) {
        if (key === "acceleration") effectiveWeight = Math.min(weight, 1.5);
        else if (key === "agility") effectiveWeight = Math.max(weight, 3.5);
      } else if (bucket === "ST" || bucket === "WING_AM") {
        if (ATTACKER_EXCLUDED_ALL_KEYS.has(key)) continue;
        if (bucket === "WING_AM" && key === "jumpingReach") {
          effectiveWeight = Math.min(weight, 1.0);
        }
      } else if (bucket === "CB") {
        if (CB_EXCLUDED_ALL_KEYS.has(key)) continue;
      } else if (bucket === "FB") {
        if (key === "finishing") continue;
      }
    }

    filtered[key] = effectiveWeight;
  }

  return filtered;
}

function computeCaExpectedScore(ca: number): number {
  const safeCa = clamp(Number.isFinite(ca) ? ca : 0, 0, 200);
  if (safeCa <= 0) return 35;
  // Linear baseline up to CA 165, with realistic diminishing returns above CA 165
  // so elite CA 180-200 superstars aren't unfairly flagged as CA bloat.
  const expected =
    safeCa <= 165
      ? 22 + safeCa * 0.325
      : 22 + 165 * 0.325 + (safeCa - 165) * 0.16;
  return round1(clamp(expected, 15, 92));
}

function estimateFallbackPhysicalIndex(ca: number, age?: number): number {
  const base = computeCaExpectedScore(ca);
  let ageMod = 0;
  if (typeof age === "number" && Number.isFinite(age) && age > 0) {
    if (age >= 19 && age <= 26) ageMod = 2.0;
    else if (age >= 27 && age <= 30) ageMod = 0.5;
    else if (age >= 31 && age <= 33) ageMod = -2.5;
    else if (age >= 34) ageMod = -6.0;
    else if (age < 19) ageMod = -1.5;
  }
  return round1(clamp(base + ageMod, 15, 95));
}

function estimateFallbackMetaScore(
  ca: number,
  pa?: number,
  age?: number
): number {
  const base = computeCaExpectedScore(ca);
  let delta = 0;

  if (typeof age === "number" && Number.isFinite(age) && age > 0) {
    if (age >= 18 && age <= 24) delta += 1.0;
    else if (age >= 33) delta -= 2.5;
  }

  if (
    typeof pa === "number" &&
    Number.isFinite(pa) &&
    pa > ca &&
    typeof age === "number" &&
    age <= 22
  ) {
    delta += Math.min(1.5, (pa - ca) * 0.03);
  }

  return round1(clamp(base + delta, 15, 95));
}

function resolveVerdict(metaScore: number, efficiencyGap: number): MetaVerdict {
  if (metaScore >= 84 || (metaScore >= 81 && efficiencyGap >= 4)) {
    return "meta_monster";
  }
  if (efficiencyGap >= 4.5) {
    return "overperformer";
  }
  if (efficiencyGap <= -4.5) {
    return "ca_bloat";
  }
  return "balanced";
}

export function computePlayerMetaScore(
  input: MetaScoreInput,
  customProfile?: CustomWeightProfile | null
): MetaScoreResult {
  const safeCa = clamp(
    typeof input.ca === "number" && Number.isFinite(input.ca) ? input.ca : 0,
    0,
    200
  );
  const normalizedAttrs = normalizeAttrMap(input.attrs);
  const bucket = detectPositionBucket(
    input.position,
    input.isGoalkeeper,
    normalizedAttrs
  );
  const isGk = bucket === "GK";

  const metaWeights = buildMetaWeightsForBucket(bucket);
  const caExpectedScore = computeCaExpectedScore(safeCa);

  // 1. Threshold warnings (FM-Arena critical attribute drops below 11)
  const thresholdSpecs = isGk
    ? GK_THRESHOLDS
    : bucket === "CB" || bucket === "ST"
      ? [...OUTFIELD_THRESHOLDS, ...AERIAL_POSITION_THRESHOLDS]
      : OUTFIELD_THRESHOLDS;

  const thresholdWarnings: MetaThresholdWarning[] = [];
  for (const spec of thresholdSpecs) {
    const val = normalizedAttrs[spec.key];
    if (typeof val === "number" && val < spec.minRecommended) {
      thresholdWarnings.push({
        key: spec.key,
        labelVi: ATTR_LABELS_VI[spec.key] ?? spec.key,
        value: val,
        minRecommended: spec.minRecommended,
      });
    }
  }
  thresholdWarnings.sort((a, b) => {
    const gapDiff =
      b.minRecommended - b.value - (a.minRecommended - a.value);
    if (gapDiff !== 0) return gapDiff;
    const wA = metaWeights[a.key as AttrKey] ?? 0;
    const wB = metaWeights[b.key as AttrKey] ?? 0;
    return wB - wA;
  });

  // 2. Meta Score computation (with CA-only fallback when full attrs absent)
  const weightedMeta = computeWeightedScore100(normalizedAttrs, metaWeights);
  const isEstimated = weightedMeta.matchedCount < 3;

  let metaScore: number;
  if (weightedMeta.matchedCount === 0) {
    metaScore = estimateFallbackMetaScore(safeCa, input.pa, input.age);
  } else {
    // Apply subtle FM-Arena engine penalty when key thresholds drop below 11
    let thresholdPenalty = 0;
    for (const warn of thresholdWarnings) {
      const deficit = warn.minRecommended - warn.value;
      const isTopPhysical =
        warn.key === "pace" ||
        warn.key === "acceleration" ||
        warn.key === "reflexes";
      thresholdPenalty += deficit * (isTopPhysical ? 0.65 : 0.35);
    }
    thresholdPenalty = Math.min(8, thresholdPenalty);

    const rawMeta = clamp(weightedMeta.score - thresholdPenalty, 0, 100);
    if (isEstimated) {
      const fallback = estimateFallbackMetaScore(safeCa, input.pa, input.age);
      const blendRatio = weightedMeta.matchedCount / 3;
      metaScore = round1(rawMeta * blendRatio + fallback * (1 - blendRatio));
    } else {
      metaScore = round1(rawMeta);
    }
  }

  // 3. Physical Index (0-100)
  const physWeights = isGk
    ? GK_PHYSICAL_WEIGHTS
    : bucket === "CB" || bucket === "ST"
      ? { ...OUTFIELD_PHYSICAL_WEIGHTS, jumpingReach: 3.5 }
      : bucket === "WING_AM"
        ? { ...OUTFIELD_PHYSICAL_WEIGHTS, jumpingReach: 1.0 }
        : OUTFIELD_PHYSICAL_WEIGHTS;
  const weightedPhys = computeWeightedScore100(normalizedAttrs, physWeights);
  const physicalIndex =
    weightedPhys.matchedCount > 0
      ? round1(weightedPhys.score)
      : estimateFallbackPhysicalIndex(safeCa, input.age);

  // 4. Custom Weight Profile score (0-100 when active, positionGroup matches, AND real attrs match)
  // Never fake customScore = metaScore when attributes are missing (e.g. CA-only list rows),
  // and apply smart cross-line filtering consistently to ALL profiles (built-in OR duplicated).
  let customScore: number | undefined;
  let customEfficiencyGap: number | undefined;
  let customVerdict: MetaVerdict | undefined;
  let customVerdictLabel: string | undefined;
  if (
    customProfile &&
    customProfile.weights &&
    matchesCustomWeightPositionGroup(
      customProfile.positionGroup,
      bucket,
      input.position
    )
  ) {
    const applyAllRoleFilter =
      customProfile.positionGroup === "ALL" &&
      customProfile.autoRoleFilter !== false;
    const roleScopedWeights = filterCustomWeightsForPlayerRole(
      customProfile.weights,
      bucket,
      customProfile.positionGroup,
      applyAllRoleFilter
    );
    const weightedCustom = computeWeightedScore100(
      normalizedAttrs,
      roleScopedWeights
    );
    if (weightedCustom.matchedCount > 0) {
      customScore = round1(weightedCustom.score);
      customEfficiencyGap = round1(customScore - caExpectedScore);
      customVerdict = resolveVerdict(customScore, customEfficiencyGap);
      customVerdictLabel = VERDICT_LABELS[customVerdict];
    }
  }

  // 5. Efficiency Gap & Verdict
  const efficiencyGap = round1(metaScore - caExpectedScore);
  const verdict = resolveVerdict(metaScore, efficiencyGap);
  const verdictLabel = VERDICT_LABELS[verdict];

  // 6. Top Strengths (top 4 relevant attributes by value then meta importance)
  const topStrengths: MetaStrengthItem[] = Object.entries(normalizedAttrs)
    .filter(([k]) => {
      const key = k as AttrKey;
      const isGkAttr = META_ATTR_CATEGORIES[3].keys.includes(key);
      return isGk ? isGkAttr || (FM_ARENA_GK_WEIGHTS[key] ?? 0) > 0 : !isGkAttr;
    })
    .map(([k, v]) => ({
      key: k,
      labelVi: ATTR_LABELS_VI[k as AttrKey] ?? k,
      value: v as number,
    }))
    .sort((a, b) => {
      if (b.value !== a.value) return b.value - a.value;
      const wA = metaWeights[a.key as AttrKey] ?? 0;
      const wB = metaWeights[b.key as AttrKey] ?? 0;
      return wB - wA;
    })
    .slice(0, 4);

  return {
    metaScore,
    ...(customScore !== undefined
      ? {
          customScore,
          customEfficiencyGap,
          customVerdict,
          customVerdictLabel,
        }
      : {}),
    physicalIndex,
    caExpectedScore,
    efficiencyGap,
    verdict,
    verdictLabel,
    isEstimated,
    topStrengths,
    thresholdWarnings,
  };
}

/**
 * Returns borderless tonal badge classes for a MetaScoreResult verdict.
 */
export function getMetaVerdictBadgeClass(
  verdict: MetaScoreResult["verdict"],
  dark: boolean
): string {
  switch (verdict) {
    case "meta_monster":
      return dark
        ? "bg-emerald-500/20 text-emerald-300"
        : "bg-emerald-500/15 text-emerald-700";
    case "overperformer":
      return dark
        ? "bg-sky-500/20 text-sky-300"
        : "bg-sky-500/15 text-sky-700";
    case "ca_bloat":
      return dark
        ? "bg-rose-500/20 text-rose-300"
        : "bg-rose-500/15 text-rose-700";
    case "balanced":
    default:
      return dark
        ? "bg-slate-500/20 text-slate-300"
        : "bg-slate-500/15 text-slate-700";
  }
}
