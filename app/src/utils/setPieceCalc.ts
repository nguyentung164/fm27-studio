// ============================================================================
// FM27 Studio — Set Piece Takers Lab (Phân công Cố định)
// Inspired by FMST26 & elite Football Manager tactical guides.
// Pure, deterministic set-piece scoring engine with In/Out-swing awareness,
// hidden-attribute penalty weighting (Pressure / Important Matches),
// and Aerial Tower box-preservation conflict resolution.
// ============================================================================

export type SetPieceCategoryId =
  | "penalties"
  | "corners_left"
  | "corners_right"
  | "free_kicks_direct"
  | "free_kicks_indirect"
  | "long_throws"
  | "aerial_threats"
  | "stay_back";

export type FootPreference = "left" | "right" | "either" | "unknown";

export type CornerSwingMode = "inswing" | "outswing";

export type FootSwingTag =
  | "Xoáy vào (In-swinger)"
  | "Xoáy ra (Out-swinger)"
  | "Hai chân";

export interface SetPiecePlayerInput {
  refKey: string;
  uid: number;
  name: string;
  position: string;
  age?: number;
  ca: number;
  height?: number;
  isGoalkeeper?: boolean;
  preferredFoot?: FootPreference;
  attrs?: Partial<Record<string, number>>;
  pressure?: number;
  importantMatches?: number;
}

export interface SetPieceBreakdownItem {
  label: string;
  value: number;
  weight: number;
}

export interface SetPieceCandidate {
  player: SetPiecePlayerInput;
  score: number;
  breakdown: Array<{ label: string; value: number; weight: number }>;
  footSwingTag?: FootSwingTag;
  aerialReservePenalty?: boolean;
  note?: string;
}

export interface SetPieceSummaryRecommendations {
  penalties: string;
  cornersLeft: string;
  cornersRight: string;
  freeKicksDirect: string;
  aerialTargets: string;
  stayBack: string;
}

export interface SetPieceLabReport {
  categories: Record<SetPieceCategoryId, SetPieceCandidate[]>;
  cornerTakerConflictResolved: boolean;
  summaryRecommendations: SetPieceSummaryRecommendations;
}

export interface SetPieceLabOptions {
  swingMode?: CornerSwingMode;
  reserveAerialGiants?: boolean;
}

export interface SetPieceCategoryMeta {
  id: SetPieceCategoryId;
  label: string;
  shortLabel: string;
  description: string;
}

export const SET_PIECE_CATEGORY_LIST: readonly SetPieceCategoryMeta[] = [
  {
    id: "penalties",
    label: "Penalty",
    shortLabel: "Penalty",
    description:
      "Ưu tiên Phạt đền, Bình tĩnh, Dứt điểm và 2 chỉ số ẩn cực quan trọng: Chịu áp lực & Trận lớn.",
  },
  {
    id: "corners_left",
    label: "Phạt góc Trái",
    shortLabel: "Góc Trái",
    description:
      "Ưu tiên Phạt góc, Chuyền bóng, Kỹ thuật, Tạt bóng, Tầm nhìn; cộng thưởng chân thuận theo chế độ xoáy.",
  },
  {
    id: "corners_right",
    label: "Phạt góc Phải",
    shortLabel: "Góc Phải",
    description:
      "Ưu tiên Phạt góc, Chuyền bóng, Kỹ thuật, Tạt bóng, Tầm nhìn; cộng thưởng chân thuận theo chế độ xoáy.",
  },
  {
    id: "free_kicks_direct",
    label: "Đá phạt Trực tiếp",
    shortLabel: "ĐP Trực tiếp",
    description:
      "Tối ưu khả năng dứt điểm thẳng khung thành từ Đá phạt, Kỹ thuật, Sút xa, Bình tĩnh & Dứt điểm.",
  },
  {
    id: "free_kicks_indirect",
    label: "Đá phạt Gián tiếp",
    shortLabel: "ĐP Gián tiếp",
    description:
      "Tối ưu đường treo bóng / phối hợp từ Đá phạt, Chuyền bóng, Tạt bóng, Tầm nhìn & Kỹ thuật.",
  },
  {
    id: "long_throws",
    label: "Ném biên xa",
    shortLabel: "Ném biên xa",
    description:
      "Vũ khí ném thẳng vào vòng cấm dựa trên Ném biên xa, Sức mạnh, Thăng bằng & Thể lực.",
  },
  {
    id: "aerial_threats",
    label: "Không chiến",
    shortLabel: "Không chiến",
    description:
      "Mục tiêu đánh đầu cọc gần / cọc xa dựa trên Bật nhảy, Đánh đầu, Dũng cảm, Sức mạnh, Chạy chỗ & chiều cao.",
  },
  {
    id: "stay_back",
    label: "Chống phản công",
    shortLabel: "Chống phản công",
    description:
      "Chốt chặn bọc lót sân nhà: ưu tiên cầu thủ nhanh nhẹn, tắc bóng & đọc tình huống tốt để giải phóng các tòa tháp lên đánh đầu.",
  },
] as const;

const TOP_CANDIDATES_LIMIT = 6;
const NEUTRAL_ATTR_FALLBACK = 10;
const NEUTRAL_HIDDEN_FALLBACK = 11;
const CORNER_SWING_BONUS_MULTIPLIER = 1.08;
const AERIAL_TOWER_CORNER_PENALTY_MULTIPLIER = 0.78; // -22%
const AERIAL_TOWER_STAY_BACK_PENALTY_MULTIPLIER = 0.85; // -15%
const AERIAL_GIANT_JUMPING_THRESHOLD = 15;
const AERIAL_GIANT_HEIGHT_CM_THRESHOLD = 188;

interface WeightedAttrSpec {
  key: string;
  label: string;
  weight: number;
  fallback?: number;
  hidden?: boolean;
}

const PENALTY_SPECS: readonly WeightedAttrSpec[] = [
  { key: "penaltyTaking", label: "Phạt đền", weight: 3.5 },
  { key: "composure", label: "Bình tĩnh", weight: 2.5 },
  { key: "finishing", label: "Dứt điểm", weight: 1.5 },
  { key: "technique", label: "Kỹ thuật", weight: 1.0 },
  {
    key: "pressure",
    label: "Chịu áp lực",
    weight: 1.5,
    fallback: NEUTRAL_HIDDEN_FALLBACK,
    hidden: true,
  },
  {
    key: "importantMatches",
    label: "Trận lớn",
    weight: 1.0,
    fallback: NEUTRAL_HIDDEN_FALLBACK,
    hidden: true,
  },
];

const CORNER_SPECS: readonly WeightedAttrSpec[] = [
  { key: "corners", label: "Phạt góc", weight: 3.5 },
  { key: "passing", label: "Chuyền bóng", weight: 1.8 },
  { key: "technique", label: "Kỹ thuật", weight: 1.8 },
  { key: "crossing", label: "Tạt bóng", weight: 1.5 },
  { key: "vision", label: "Tầm nhìn", weight: 1.4 },
];

const DIRECT_FK_SPECS: readonly WeightedAttrSpec[] = [
  { key: "freeKickTaking", label: "Đá phạt", weight: 3.8 },
  { key: "technique", label: "Kỹ thuật", weight: 2.2 },
  { key: "longShots", label: "Sút xa", weight: 2.0 },
  { key: "composure", label: "Bình tĩnh", weight: 1.0 },
  { key: "finishing", label: "Dứt điểm", weight: 1.0 },
];

const INDIRECT_FK_SPECS: readonly WeightedAttrSpec[] = [
  { key: "freeKickTaking", label: "Đá phạt", weight: 3.0 },
  { key: "passing", label: "Chuyền bóng", weight: 2.2 },
  { key: "crossing", label: "Tạt bóng", weight: 1.8 },
  { key: "vision", label: "Tầm nhìn", weight: 1.8 },
  { key: "technique", label: "Kỹ thuật", weight: 1.2 },
];

const LONG_THROW_SPECS: readonly WeightedAttrSpec[] = [
  { key: "longThrows", label: "Ném biên xa", weight: 4.2 },
  { key: "strength", label: "Sức mạnh", weight: 2.0 },
  { key: "balance", label: "Thăng bằng", weight: 1.0 },
  { key: "stamina", label: "Thể lực", weight: 0.8 },
];

const AERIAL_SPECS: readonly WeightedAttrSpec[] = [
  { key: "jumpingReach", label: "Bật nhảy", weight: 3.8 },
  { key: "heading", label: "Đánh đầu", weight: 2.8 },
  { key: "bravery", label: "Dũng cảm", weight: 1.8 },
  { key: "strength", label: "Sức mạnh", weight: 1.8 },
  { key: "offTheBall", label: "Chạy chỗ", weight: 1.2 },
];

const STAY_BACK_SPECS: readonly WeightedAttrSpec[] = [
  { key: "pace", label: "Tốc độ", weight: 3.0 },
  { key: "acceleration", label: "Tăng tốc", weight: 2.6 },
  { key: "tackling", label: "Tắc bóng", weight: 2.2 },
  { key: "positioning", label: "Chọn vị trí", weight: 2.0 },
  { key: "anticipation", label: "Đọc tình huống", weight: 1.8 },
];

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

function readValidAttr(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) {
    return null;
  }
  return clamp(raw, 1, 20);
}

function readPlayerAttr(
  player: SetPiecePlayerInput,
  spec: WeightedAttrSpec
): number {
  const fallback = spec.fallback ?? NEUTRAL_ATTR_FALLBACK;
  if (spec.hidden) {
    if (spec.key === "pressure") {
      const direct = readValidAttr(player.pressure);
      if (direct !== null) return direct;
    } else if (spec.key === "importantMatches") {
      const direct = readValidAttr(player.importantMatches);
      if (direct !== null) return direct;
    }
  }
  const fromAttrs = readValidAttr(player.attrs?.[spec.key]);
  return fromAttrs !== null ? fromAttrs : fallback;
}

/**
 * Determine whether a player should be treated as a Goalkeeper and excluded
 * from outfield set-piece assignments.
 */
export function isGoalkeeperPlayer(player: SetPiecePlayerInput): boolean {
  if (player.isGoalkeeper === true) return true;
  const pos = (player.position ?? "").trim().toUpperCase();
  if (!pos) return false;
  if (pos === "GK" || pos === "TM") return true;
  // Pure goalkeeper string like "GK (C)" without outfield slash/comma positions
  if (/^GK(\s|\(|$)/.test(pos) && !/[,/]/.test(pos)) return true;
  return false;
}

/**
 * Determine whether an outfield player qualifies as an "Aerial Tower"
 * (`jumpingReach >= 15` or `height >= 188cm`) that should stay in the box
 * to attack crosses rather than take corners or stay back.
 */
export function isAerialGiant(player: SetPiecePlayerInput): boolean {
  const jr = readValidAttr(player.attrs?.jumpingReach);
  if (jr !== null && jr >= AERIAL_GIANT_JUMPING_THRESHOLD) return true;
  if (
    typeof player.height === "number" &&
    Number.isFinite(player.height) &&
    player.height >= AERIAL_GIANT_HEIGHT_CM_THRESHOLD
  ) {
    return true;
  }
  return false;
}

/**
 * Infer a normalized FootPreference from FM27 1..20 leftFoot / rightFoot ratings.
 */
export function inferPreferredFootFromRatings(
  leftFoot?: number | null,
  rightFoot?: number | null
): FootPreference {
  const lf = readValidAttr(leftFoot);
  const rf = readValidAttr(rightFoot);
  if (lf === null && rf === null) return "unknown";
  if (lf !== null && rf !== null) {
    if (lf >= 15 && rf >= 15) return "either";
    if (Math.abs(lf - rf) <= 2 && Math.max(lf, rf) >= 13) return "either";
    return lf > rf ? "left" : "right";
  }
  return lf !== null ? "left" : "right";
}

function normalizeFootPreference(foot?: FootPreference | string): FootPreference {
  const v = (foot ?? "").toString().trim().toLowerCase();
  if (v === "left" || v === "l") return "left";
  if (v === "right" || v === "r") return "right";
  if (v === "either" || v === "both") return "either";
  return "unknown";
}

function evaluateWeightedSpecs(
  player: SetPiecePlayerInput,
  specs: readonly WeightedAttrSpec[]
): { baseScore: number; breakdown: SetPieceBreakdownItem[] } {
  let weightedSum = 0;
  let totalWeight = 0;
  const breakdown: SetPieceBreakdownItem[] = [];

  for (const spec of specs) {
    const val = readPlayerAttr(player, spec);
    weightedSum += val * spec.weight;
    totalWeight += spec.weight;
    breakdown.push({
      label: spec.label,
      value: Math.round(val),
      weight: spec.weight,
    });
  }

  const baseScore =
    totalWeight > 0 ? (weightedSum / (totalWeight * 20)) * 100 : 0;

  return { baseScore, breakdown };
}

function computeHeightBonus(height?: number): number {
  if (typeof height !== "number" || !Number.isFinite(height) || height <= 0) {
    return 0;
  }
  // Baseline 180 cm; +0.4 pts per cm above 180 (e.g. 194cm -> +5.6, 200cm -> +8.0)
  return clamp((height - 180) * 0.4, -4, 8);
}

interface InternalRankedCandidate {
  candidate: SetPieceCandidate;
  rawScore: number;
}

function sortAndSliceCandidates(
  entries: InternalRankedCandidate[]
): SetPieceCandidate[] {
  return entries
    .slice()
    .sort((a, b) => {
      if (Math.abs(b.rawScore - a.rawScore) > 1e-6) {
        return b.rawScore - a.rawScore;
      }
      const caA = Number.isFinite(a.candidate.player.ca)
        ? a.candidate.player.ca
        : 0;
      const caB = Number.isFinite(b.candidate.player.ca)
        ? b.candidate.player.ca
        : 0;
      if (caB !== caA) return caB - caA;
      return (a.candidate.player.name || "").localeCompare(
        b.candidate.player.name || ""
      );
    })
    .slice(0, TOP_CANDIDATES_LIMIT)
    .map((entry) => entry.candidate);
}

function scoreCornerCandidate(
  player: SetPiecePlayerInput,
  side: "left" | "right",
  swingMode: CornerSwingMode,
  reserveAerialGiants: boolean
): { entry: InternalRankedCandidate; penalizedAerialGiant: boolean } {
  const { baseScore, breakdown } = evaluateWeightedSpecs(player, CORNER_SPECS);
  const foot = normalizeFootPreference(player.preferredFoot);

  let footSwingTag: FootSwingTag | undefined;
  let matchesSwing = false;

  if (foot === "either") {
    footSwingTag = "Hai chân";
    matchesSwing = true;
  } else if (side === "left") {
    if (foot === "right") {
      footSwingTag = "Xoáy vào (In-swinger)";
      matchesSwing = swingMode === "inswing";
    } else if (foot === "left") {
      footSwingTag = "Xoáy ra (Out-swinger)";
      matchesSwing = swingMode === "outswing";
    }
  } else {
    // Right corner
    if (foot === "left") {
      footSwingTag = "Xoáy vào (In-swinger)";
      matchesSwing = swingMode === "inswing";
    } else if (foot === "right") {
      footSwingTag = "Xoáy ra (Out-swinger)";
      matchesSwing = swingMode === "outswing";
    }
  }

  let rawScore = baseScore;
  const notes: string[] = [];

  if (matchesSwing) {
    rawScore *= CORNER_SWING_BONUS_MULTIPLIER;
    notes.push(
      foot === "either"
        ? "Đá tốt cả 2 chân (+8%)"
        : swingMode === "inswing"
        ? "Khớp chân xoáy vào (+8%)"
        : "Khớp chân xoáy ra (+8%)"
    );
  }

  const giant = isAerialGiant(player);
  let aerialReservePenalty = false;
  if (reserveAerialGiants && giant) {
    rawScore *= AERIAL_TOWER_CORNER_PENALTY_MULTIPLIER;
    aerialReservePenalty = true;
    notes.push("Giữ trong vòng cấm đánh đầu (-22%)");
  }

  const candidate: SetPieceCandidate = {
    player,
    score: round1(clamp(rawScore, 0, 100)),
    breakdown,
    ...(footSwingTag ? { footSwingTag } : {}),
    ...(aerialReservePenalty ? { aerialReservePenalty: true } : {}),
    ...(notes.length > 0 ? { note: notes.join(" · ") } : {}),
  };

  return {
    entry: { candidate, rawScore },
    penalizedAerialGiant: aerialReservePenalty,
  };
}

function formatQuickPickLine(
  candidates: SetPieceCandidate[],
  emptyText: string,
  includeFoot = false
): string {
  if (candidates.length === 0) return emptyText;
  const first = candidates[0];
  const second = candidates[1];
  const footPart =
    includeFoot && first.footSwingTag ? ` · ${first.footSwingTag}` : "";
  const backupPart = second ? ` | Dự phòng: ${second.player.name}` : "";
  return `#1 ${first.player.name} (${first.score.toFixed(1)}đ${footPart})${backupPart}`;
}

function formatAerialSummaryLine(candidates: SetPieceCandidate[]): string {
  if (candidates.length === 0) return "Chưa có mục tiêu không chiến";
  const near = candidates[0];
  const far = candidates[1];
  if (!far) {
    return `Cọc gần: ${near.player.name} (${near.score.toFixed(1)}đ)`;
  }
  return `Cọc gần: ${near.player.name} (${near.score.toFixed(1)}đ) · Cọc xa: ${far.player.name} (${far.score.toFixed(1)}đ)`;
}

/**
 * Compute full Set Piece Takers Lab rankings across all 8 tactical categories.
 */
export function computeSetPieceLab(
  players: SetPiecePlayerInput[],
  options?: SetPieceLabOptions
): SetPieceLabReport {
  const swingMode: CornerSwingMode = options?.swingMode ?? "inswing";
  const reserveAerialGiants: boolean = options?.reserveAerialGiants ?? true;

  const safePlayers = Array.isArray(players) ? players : [];
  const outfieldPlayers = safePlayers.filter((p) => p && !isGoalkeeperPlayer(p));

  let cornerTakerConflictResolved = false;

  // 1. Penalties
  const penaltyEntries: InternalRankedCandidate[] = outfieldPlayers.map(
    (player) => {
      const { baseScore, breakdown } = evaluateWeightedSpecs(
        player,
        PENALTY_SPECS
      );
      const hasLivePressure = readValidAttr(player.pressure) !== null || readValidAttr(player.attrs?.pressure) !== null;
      const hasLiveImpM = readValidAttr(player.importantMatches) !== null || readValidAttr(player.attrs?.importantMatches) !== null;
      const note =
        hasLivePressure && hasLiveImpM
          ? "Đã tính Pressure & Trận lớn (RAM)"
          : hasLivePressure || hasLiveImpM
          ? "Một phần chỉ số ẩn (mặc định 11 nếu thiếu)"
          : "Ước tính trung tính (11) cho chỉ số ẩn";
      return {
        rawScore: baseScore,
        candidate: {
          player,
          score: round1(clamp(baseScore, 0, 100)),
          breakdown,
          note,
        },
      };
    }
  );

  // 2. Left Corners & 3. Right Corners
  const leftCornerEntries: InternalRankedCandidate[] = [];
  const rightCornerEntries: InternalRankedCandidate[] = [];

  for (const player of outfieldPlayers) {
    const leftRes = scoreCornerCandidate(
      player,
      "left",
      swingMode,
      reserveAerialGiants
    );
    leftCornerEntries.push(leftRes.entry);
    if (leftRes.penalizedAerialGiant) {
      cornerTakerConflictResolved = true;
    }

    const rightRes = scoreCornerCandidate(
      player,
      "right",
      swingMode,
      reserveAerialGiants
    );
    rightCornerEntries.push(rightRes.entry);
    if (rightRes.penalizedAerialGiant) {
      cornerTakerConflictResolved = true;
    }
  }

  // 4. Direct Free Kicks
  const directFkEntries: InternalRankedCandidate[] = outfieldPlayers.map(
    (player) => {
      const { baseScore, breakdown } = evaluateWeightedSpecs(
        player,
        DIRECT_FK_SPECS
      );
      const fk = readValidAttr(player.attrs?.freeKickTaking) ?? NEUTRAL_ATTR_FALLBACK;
      const ls = readValidAttr(player.attrs?.longShots) ?? NEUTRAL_ATTR_FALLBACK;
      const note =
        fk >= 15 && ls >= 14
          ? "Chuyên gia sút phạt trực tiếp"
          : fk >= 14
          ? "Sút phạt hàng rào ổn định"
          : undefined;
      return {
        rawScore: baseScore,
        candidate: {
          player,
          score: round1(clamp(baseScore, 0, 100)),
          breakdown,
          ...(note ? { note } : {}),
        },
      };
    }
  );

  // 5. Indirect Free Kicks
  const indirectFkEntries: InternalRankedCandidate[] = outfieldPlayers.map(
    (player) => {
      const { baseScore, breakdown } = evaluateWeightedSpecs(
        player,
        INDIRECT_FK_SPECS
      );
      return {
        rawScore: baseScore,
        candidate: {
          player,
          score: round1(clamp(baseScore, 0, 100)),
          breakdown,
        },
      };
    }
  );

  // 6. Long Throws
  const longThrowEntries: InternalRankedCandidate[] = outfieldPlayers.map(
    (player) => {
      const { baseScore, breakdown } = evaluateWeightedSpecs(
        player,
        LONG_THROW_SPECS
      );
      const lt = readValidAttr(player.attrs?.longThrows) ?? NEUTRAL_ATTR_FALLBACK;
      const note =
        lt >= 15
          ? "Vũ khí ném biên thẳng vòng cấm"
          : lt >= 13
          ? "Ném biên xa tốt"
          : undefined;
      return {
        rawScore: baseScore,
        candidate: {
          player,
          score: round1(clamp(baseScore, 0, 100)),
          breakdown,
          ...(note ? { note } : {}),
        },
      };
    }
  );

  // 7. Aerial Threats (Box Targets — excludes GKs)
  const aerialEntries: InternalRankedCandidate[] = outfieldPlayers.map(
    (player) => {
      const { baseScore, breakdown } = evaluateWeightedSpecs(
        player,
        AERIAL_SPECS
      );
      const heightBonus = computeHeightBonus(player.height);
      const rawScore = baseScore + heightBonus;
      const enrichedBreakdown =
        typeof player.height === "number" &&
        Number.isFinite(player.height) &&
        player.height > 0
          ? [
              ...breakdown,
              {
                label: "Chiều cao (cm)",
                value: Math.round(player.height),
                weight: 1.0,
              },
            ]
          : breakdown;
      const giant = isAerialGiant(player);
      return {
        rawScore,
        candidate: {
          player,
          score: round1(clamp(rawScore, 0, 100)),
          breakdown: enrichedBreakdown,
          ...(giant ? { note: "Tòa tháp không chiến trong vòng cấm" } : {}),
        },
      };
    }
  );

  // 8. Stay Back (Counter-Attack Stoppers — prefers fast non-aerial players)
  const stayBackEntries: InternalRankedCandidate[] = outfieldPlayers.map(
    (player) => {
      const { baseScore, breakdown } = evaluateWeightedSpecs(
        player,
        STAY_BACK_SPECS
      );
      const giant = isAerialGiant(player);
      let rawScore = baseScore;
      let aerialReservePenalty = false;
      let note: string | undefined;

      if (giant) {
        rawScore *= AERIAL_TOWER_STAY_BACK_PENALTY_MULTIPLIER;
        aerialReservePenalty = true;
        note = "Nên dâng lên vòng cấm đánh đầu (-15% chốt chặn)";
      } else {
        const pace = readValidAttr(player.attrs?.pace) ?? NEUTRAL_ATTR_FALLBACK;
        const acc =
          readValidAttr(player.attrs?.acceleration) ?? NEUTRAL_ATTR_FALLBACK;
        if (pace >= 15 && acc >= 15) {
          note = "Tốc độ bọc lót chống phản công lý tưởng";
        }
      }

      return {
        rawScore,
        candidate: {
          player,
          score: round1(clamp(rawScore, 0, 100)),
          breakdown,
          ...(aerialReservePenalty ? { aerialReservePenalty: true } : {}),
          ...(note ? { note } : {}),
        },
      };
    }
  );

  const categories: Record<SetPieceCategoryId, SetPieceCandidate[]> = {
    penalties: sortAndSliceCandidates(penaltyEntries),
    corners_left: sortAndSliceCandidates(leftCornerEntries),
    corners_right: sortAndSliceCandidates(rightCornerEntries),
    free_kicks_direct: sortAndSliceCandidates(directFkEntries),
    free_kicks_indirect: sortAndSliceCandidates(indirectFkEntries),
    long_throws: sortAndSliceCandidates(longThrowEntries),
    aerial_threats: sortAndSliceCandidates(aerialEntries),
    stay_back: sortAndSliceCandidates(stayBackEntries),
  };

  // Refine top 2 aerial target notes into Near Post / Far Post cues
  if (categories.aerial_threats[0]) {
    categories.aerial_threats[0] = {
      ...categories.aerial_threats[0],
      note: "Mục tiêu Cọc gần (Near Post) số 1",
    };
  }
  if (categories.aerial_threats[1]) {
    categories.aerial_threats[1] = {
      ...categories.aerial_threats[1],
      note: "Mục tiêu Cọc xa (Far Post) số 2",
    };
  }

  const summaryRecommendations: SetPieceSummaryRecommendations = {
    penalties: formatQuickPickLine(
      categories.penalties,
      "Chưa có cầu thủ đá phạt đền"
    ),
    cornersLeft: formatQuickPickLine(
      categories.corners_left,
      "Chưa có cầu thủ đá phạt góc trái",
      true
    ),
    cornersRight: formatQuickPickLine(
      categories.corners_right,
      "Chưa có cầu thủ đá phạt góc phải",
      true
    ),
    freeKicksDirect: formatQuickPickLine(
      categories.free_kicks_direct,
      "Chưa có cầu thủ đá phạt trực tiếp"
    ),
    aerialTargets: formatAerialSummaryLine(categories.aerial_threats),
    stayBack: formatQuickPickLine(
      categories.stay_back,
      "Chưa có chốt chặn chống phản công"
    ),
  };

  return {
    categories,
    cornerTakerConflictResolved,
    summaryRecommendations,
  };
}
