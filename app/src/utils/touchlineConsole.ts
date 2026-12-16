// ---------------------------------------------------------------------------
// Types — Live Match Touchline Console & Dugout Advisor
// ---------------------------------------------------------------------------

export type TouchlineActionOp =
  | "shout"
  | "cancel_shout"
  | "select_shout_player"
  | "set_team_instruction"
  | "confirm_tactical_changes"
  | "cancel_tactical_changes"
  | "dugout_confirm"
  | "dugout_ignore"
  | "dugout_dismiss"
  | "skip_replay"
  | "match_continue"
  | "pause_match"
  | "hand_over_talk"
  | "set_next_match_only";

export type TouchlineShoutKey =
  | "encourage"
  | "demand_more"
  | "praise"
  | "focus"
  | "fire_up"
  | "calm_down"
  | "berate"
  | "no_pressure";

export type TouchlineShoutTone =
  | "positive"
  | "assertive"
  | "focused"
  | "intense"
  | "calm"
  | "harsh"
  | "relaxed";

export interface TouchlineShoutOption {
  index: number;
  key: TouchlineShoutKey;
  title: string;
  labelVi: string;
  tone: TouchlineShoutTone;
  bestWhen: string;
  description: string;
  considerations?: string;
  available?: boolean;
}

export interface DugoutTimelineEvent {
  id: string;
  minute: number;
  text: string;
  description?: string;
  propertyValue?: string;
  actionable?: boolean;
}

export interface MatchDugoutResponse {
  ok: boolean;
  inMatch: boolean;
  isViewingMatch?: boolean;
  minute?: number;
  period?: string;
  subsRemaining: number;
  totalSubsAllowed: number;
  stoppagesRemaining: number;
  totalStoppagesAllowed: number;
  hasPendingTacticalChanges?: boolean;
  pendingChangesDescription?: string;
  isInReplay?: boolean;
  replayBannerDescription?: string;
  selectedEventActionable?: boolean;
  dugoutEventCount?: number;
  dugoutEvents: DugoutTimelineEvent[];
  shouts: TouchlineShoutOption[];
  error?: string;
}

export interface TouchlineOnPitchPlayer {
  name: string;
  position: string;
  condition: number;
  rating: number;
  yellowCard?: boolean;
  injured?: boolean;
  uid?: number;
  refKey?: string;
}

export interface TouchlineShoutRecommendation {
  shout: TouchlineShoutOption;
  confidence: "high" | "medium" | "low";
  reasonVi: string;
}

export type SmartSubUrgency = "critical" | "high" | "medium";

export type SmartSubReasonTag =
  | "injured"
  | "fatigue"
  | "yellow_card"
  | "poor_rating";

export interface SmartSubSuggestion {
  name: string;
  position: string;
  condition: number;
  rating: number;
  yellowCard: boolean;
  injured: boolean;
  uid?: number;
  refKey?: string;
  urgency: SmartSubUrgency;
  priorityScore: number;
  primaryTag: SmartSubReasonTag;
  tags: SmartSubReasonTag[];
  reasonVi: string;
  actionHintVi: string;
}

export interface QuickTeamInstructionPreset {
  id: number;
  key: string;
  labelVi: string;
  groupVi: string;
  hintVi: string;
}

// ---------------------------------------------------------------------------
// Canonical FM Touchline Shout Presets (indices 0..7 match Bridge module)
// ---------------------------------------------------------------------------

export const TOUCHLINE_SHOUT_PRESETS: readonly TouchlineShoutOption[] = [
  {
    index: 0,
    key: "encourage",
    title: "Encourage",
    labelVi: "Khích lệ",
    tone: "positive",
    bestWhen: "Hòa hoặc vừa bị dẫn nhẹ — giữ tinh thần tự tin.",
    description:
      "Động viên toàn đội giữ vững nhịp độ và tin tưởng vào lối chơi hiện tại.",
    available: true,
  },
  {
    index: 1,
    key: "demand_more",
    title: "Demand More",
    labelVi: "Đòi hỏi thêm",
    tone: "assertive",
    bestWhen: "Bị dẫn bàn sau phút 60 hoặc đội đang chơi dưới sức.",
    description:
      "Thúc ép cầu thủ nâng cao cường độ pressing và sự quyết tâm tìm bàn thắng.",
    available: true,
  },
  {
    index: 2,
    key: "praise",
    title: "Praise",
    labelVi: "Khen ngợi",
    tone: "positive",
    bestWhen: "Dẫn cách biệt từ 2 bàn trở lên hoặc áp đảo hoàn toàn.",
    description:
      "Ghi nhận màn trình diễn xuất sắc để khuếch đại sự hưng phấn toàn đội.",
    available: true,
  },
  {
    index: 3,
    key: "focus",
    title: "Focus",
    labelVi: "Tập trung",
    tone: "focused",
    bestWhen: "Dẫn sát nút 1 bàn từ phút 75 trở đi hoặc vừa ghi bàn.",
    description:
      "Nhắc nhở giữ chặt cự ly đội hình, hạn chế sai lầm cá nhân cuối trận.",
    available: true,
  },
  {
    index: 4,
    key: "fire_up",
    title: "Fire Up",
    labelVi: "Thúc lửa",
    tone: "intense",
    bestWhen: "Trận đấu bế tắc cuối trận cần tìm bàn thắng quyết định.",
    description:
      "Đẩy cao máu lửa tranh chấp tay đôi và tinh thần chiến đấu trên sân.",
    available: true,
  },
  {
    index: 5,
    key: "calm_down",
    title: "Calm Down",
    labelVi: "Bình tĩnh",
    tone: "calm",
    bestWhen: "Nhiều cầu thủ dính thẻ vàng hoặc phạm lỗi nóng vội.",
    description:
      "Hạ nhiệt cảm xúc để giảm nguy cơ thẻ đỏ và giữ bóng điềm tĩnh hơn.",
    available: true,
  },
  {
    index: 6,
    key: "berate",
    title: "Berate",
    labelVi: "Khiển trách",
    tone: "harsh",
    bestWhen: "Thua cách biệt từ 2 bàn trở lên và điểm trận tụt sâu.",
    description:
      "Cảnh tỉnh mạnh mẽ yêu cầu cầu thủ lập tức thay đổi thái độ thi đấu.",
    available: true,
  },
  {
    index: 7,
    key: "no_pressure",
    title: "No Pressure",
    labelVi: "Giảm áp lực",
    tone: "relaxed",
    bestWhen: "Đội hình trẻ hoặc ở thế cửa dưới chịu áp lực đầu trận.",
    description:
      "Giải tỏa căng thẳng tâm lý giúp cầu thủ xử lý bóng thanh thoát hơn.",
    available: true,
  },
];

export const QUICK_TEAM_INSTRUCTION_PRESETS: readonly QuickTeamInstructionPreset[] = [
  {
    id: 1,
    key: "higher_tempo",
    labelVi: "Đẩy cao nhịp độ (Higher Tempo)",
    groupVi: "Tấn công",
    hintVi: "Tăng tốc luân chuyển bóng khi cần tìm bàn gỡ",
  },
  {
    id: 2,
    key: "more_direct",
    labelVi: "Chuyền trực diện hơn (More Direct)",
    groupVi: "Tấn công",
    hintVi: "Đưa bóng nhanh lên tuyến trên trong những phút cuối",
  },
  {
    id: 3,
    key: "work_ball_into_box",
    labelVi: "Phối hợp vào vòng cấm (Work Ball Into Box)",
    groupVi: "Kiểm soát",
    hintVi: "Hạn chế sút xa vội vàng, chắt chiu cơ hội xG cao",
  },
  {
    id: 4,
    key: "counter_press",
    labelVi: "Áp sát đoạt bóng ngay (Counter-Press)",
    groupVi: "Chuyển trạng thái",
    hintVi: "Gây sức ép tức thì ngay khi mất quyền kiểm soát",
  },
  {
    id: 5,
    key: "regroup",
    labelVi: "Lùi đội hình giữ cự ly (Regroup)",
    groupVi: "Phòng ngự",
    hintVi: "Bảo toàn tỷ số và tiết kiệm thể lực cuối trận",
  },
  {
    id: 6,
    key: "waste_time",
    labelVi: "Câu giờ kiểm soát nhịp (Time Wasting)",
    groupVi: "Phòng ngự",
    hintVi: "Làm chậm trận đấu khi đang dẫn sát nút từ phút 80+",
  },
];

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

function getShoutByKey(key: TouchlineShoutKey): TouchlineShoutOption {
  const found = TOUCHLINE_SHOUT_PRESETS.find((s) => s.key === key);
  return found ?? TOUCHLINE_SHOUT_PRESETS[0];
}

function safeFinite(v: number, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function normalizeConditionPct(raw: number): number {
  const v = safeFinite(raw, 100);
  if (v <= 0) return 0;
  const scaled = v > 100 ? v / 100 : v;
  return Math.max(0, Math.min(100, Math.round(scaled)));
}

function normalizeRating(raw: number): number {
  const v = safeFinite(raw, 0);
  if (v <= 0) return 0;
  const scaled = v > 10 && v <= 100 ? v / 10 : v;
  return Math.max(0, Math.min(10, Number(scaled.toFixed(2))));
}

const AGGRESSIVE_OR_DEFENSIVE_POS_RE =
  /\b(DC|CB|DM|CDM|DR|DL|RB|LB|WB|WBR|WBL|RWB|LWB|FB|BWM|ANC|HB|SW|D\s*\()/i;

function isDefensiveOrTacklingPosition(position: string): boolean {
  const cleaned = (position ?? "").trim();
  if (!cleaned) return false;
  return AGGRESSIVE_OR_DEFENSIVE_POS_RE.test(cleaned);
}

// ---------------------------------------------------------------------------
// Pure Tactical Helpers
// ---------------------------------------------------------------------------

/**
 * Recommends the most effective FM Touchline Shout for the current live match context.
 */
export function recommendTouchlineShout(params: {
  minute: number;
  scoreDiff: number;
  avgRating: number;
  xgDiff: number;
}): TouchlineShoutRecommendation {
  const minute = Math.max(0, Math.min(130, Math.round(safeFinite(params.minute, 0))));
  const scoreDiff = Math.round(safeFinite(params.scoreDiff, 0));
  const avgRating = normalizeRating(params.avgRating);
  const xgDiff = safeFinite(params.xgDiff, 0);

  // 1. Losing by 2+ goals
  if (scoreDiff <= -2) {
    if (minute < 35 && xgDiff >= 0.4) {
      return {
        shout: getShoutByKey("encourage"),
        confidence: "medium",
        reasonVi: `Bị dẫn ${Math.abs(scoreDiff)} bàn sớm nhưng xG trội hơn (+${xgDiff.toFixed(2)}) — khích lệ giữ tinh thần bám đuổi.`,
      };
    }
    return {
      shout: getShoutByKey("berate"),
      confidence: "high",
      reasonVi:
        avgRating > 0 && avgRating < 6.5
          ? `Đang thua cách biệt ${Math.abs(scoreDiff)} bàn và điểm TB tụt xuống ${avgRating.toFixed(1)} — cần khiển trách để sốc lại tinh thần.`
          : `Đang bị dẫn ${Math.abs(scoreDiff)} bàn ở phút ${minute}' — khiển trách mạnh tay để kích phản ứng toàn đội.`,
    };
  }

  // 2. Leading by 2+ goals
  if (scoreDiff >= 2) {
    return {
      shout: getShoutByKey("praise"),
      confidence: "high",
      reasonVi: `Đang dẫn cách biệt +${scoreDiff} bàn — khen ngợi để duy trì hưng phấn và sự tự tin trên sân.`,
    };
  }

  // 3. Leading by 1 goal
  if (scoreDiff === 1) {
    if (minute >= 75) {
      return {
        shout: getShoutByKey("focus"),
        confidence: "high",
        reasonVi: `Đang dẫn sát nút 1 bàn ở phút ${minute}' — yêu cầu tập trung tối đa bảo toàn thành quả.`,
      };
    }
    if (xgDiff <= -0.45 || (avgRating > 0 && avgRating < 6.65)) {
      return {
        shout: getShoutByKey("focus"),
        confidence: "medium",
        reasonVi: `Đang dẫn 1 bàn nhưng đối thủ tạo áp lực xG lớn (${xgDiff.toFixed(2)}) — nhắc nhở tập trung phòng ngự.`,
      };
    }
    if (avgRating >= 7.1 || xgDiff >= 0.65) {
      return {
        shout: getShoutByKey("praise"),
        confidence: "medium",
        reasonVi: `Dẫn trước và áp đảo thế trận (xG ${xgDiff >= 0 ? "+" : ""}${xgDiff.toFixed(2)}) — khen ngợi giữ đà hưng phấn.`,
      };
    }
    return {
      shout: getShoutByKey(minute >= 60 ? "focus" : "encourage"),
      confidence: "medium",
      reasonVi:
        minute >= 60
          ? `Dẫn 1 bàn ở phút ${minute}' — giữ sự tập trung tránh mất lợi thế.`
          : "Đang dẫn nhẹ trong thế trận cân bằng — khích lệ toàn đội tiếp tục tự tin.",
    };
  }

  // 4. Losing by 1 goal
  if (scoreDiff === -1) {
    if (minute >= 60) {
      return {
        shout: getShoutByKey("demand_more"),
        confidence: "high",
        reasonVi: `Đang bị dẫn 1 bàn sau phút ${minute}' — đòi hỏi thêm cường độ để sớm tìm bàn gỡ hòa.`,
      };
    }
    if (avgRating > 0 && avgRating < 6.55) {
      return {
        shout: getShoutByKey("demand_more"),
        confidence: "high",
        reasonVi: `Bị dẫn và điểm TB toàn đội chỉ đạt ${avgRating.toFixed(1)} — đòi hỏi thêm quyết tâm ngay lập tức.`,
      };
    }
    if (xgDiff >= 0.35) {
      return {
        shout: getShoutByKey("encourage"),
        confidence: "medium",
        reasonVi: `Bị dẫn 1 bàn dù tạo xG tốt hơn (+${xgDiff.toFixed(2)}) — khích lệ cầu thủ kiên trì dứt điểm.`,
      };
    }
    return {
      shout: getShoutByKey("fire_up"),
      confidence: "medium",
      reasonVi: `Bị dẫn 1 bàn ở phút ${minute}' — thúc lửa đẩy cao nhiệt huyết tranh chấp.`,
    };
  }

  // 5. Drawing (scoreDiff === 0)
  if (minute >= 75) {
    if (xgDiff >= 0.35) {
      return {
        shout: getShoutByKey("encourage"),
        confidence: "high",
        reasonVi: `Hòa ở phút ${minute}' nhưng vượt trội xG (+${xgDiff.toFixed(2)}) — khích lệ tự tin kết liễu trận đấu.`,
      };
    }
    return {
      shout: getShoutByKey("fire_up"),
      confidence: "high",
      reasonVi: `Hòa bế tắc ở phút ${minute}' — thúc lửa toàn đội bung sức tìm bàn thắng quyết định.`,
    };
  }

  if (minute >= 55 && avgRating > 0 && avgRating < 6.65) {
    return {
      shout: getShoutByKey("demand_more"),
      confidence: "medium",
      reasonVi: `Đang hòa ở phút ${minute}' với điểm TB thấp (${avgRating.toFixed(1)}) — đòi hỏi thêm sự đột biến.`,
    };
  }

  if (minute < 25 && xgDiff <= -0.4) {
    return {
      shout: getShoutByKey("no_pressure"),
      confidence: "medium",
      reasonVi: `Đầu trận bị ép sân (xG ${xgDiff.toFixed(2)}) — giảm áp lực để cầu thủ lấy lại nhịp chơi bóng.`,
    };
  }

  return {
    shout: getShoutByKey("encourage"),
    confidence: "low",
    reasonVi: "Thế trận đang cân bằng — khích lệ để tăng sự tự tin mà không gây áp lực ngược.",
  };
}

/**
 * Ranks up to `maxResults` (default 3) urgent substitution candidates strictly prioritizing:
 *   1. Injured (`injured === true`) -> tier 1000+
 *   2. Low condition (`condition < 68%`) -> tier 600..940
 *   3. Yellow card + defensive/aggressive role or low rating/stamina -> tier 400..540
 *   4. Poor match rating (`rating > 0 && rating < 6.3`) -> tier 220..360
 *   5. General yellow card risk (fresh, solid rating) -> tier 140
 */
export function computeSmartSubSuggestions(
  players: ReadonlyArray<TouchlineOnPitchPlayer>,
  maxResults = 3
): SmartSubSuggestion[] {
  if (!Array.isArray(players) || players.length === 0 || maxResults <= 0) {
    return [];
  }

  const candidates: SmartSubSuggestion[] = [];

  for (const p of players) {
    const name = (p?.name ?? "").trim();
    if (!name) continue;

    const position = (p.position ?? "").trim();
    const condition = normalizeConditionPct(p.condition);
    const rating = normalizeRating(p.rating);
    const yellowCard = Boolean(p.yellowCard);
    const injured = Boolean(p.injured);

    const hasLowCondition = condition > 0 && condition < 68;
    const hasPoorRating = rating > 0 && rating < 6.3;
    const isDefensiveRole = isDefensiveOrTacklingPosition(position);
    const hasHighRiskYellow =
      yellowCard &&
      (isDefensiveRole ||
        (rating > 0 && rating < 6.7) ||
        (condition > 0 && condition < 75));

    const tags: SmartSubReasonTag[] = [];
    const reasonParts: string[] = [];

    if (injured) {
      tags.push("injured");
      reasonParts.push("đang dính chấn thương trên sân");
    }
    if (hasLowCondition) {
      tags.push("fatigue");
      reasonParts.push(`thể lực xuống thấp (${condition}% < 68%)`);
    }
    if (yellowCard) {
      tags.push("yellow_card");
      if (hasHighRiskYellow) {
        reasonParts.push(
          isDefensiveRole
            ? "đã nhận thẻ vàng ở vị trí phòng ngự/tranh chấp dễ ăn thẻ đỏ"
            : "đã nhận thẻ vàng kèm phong độ/thể lực suy giảm"
        );
      } else {
        reasonParts.push("đang mang 1 thẻ vàng");
      }
    }
    if (hasPoorRating) {
      tags.push("poor_rating");
      reasonParts.push(`chấm điểm kém (${rating.toFixed(1)} < 6.3)`);
    }

    if (tags.length === 0) continue;

    const primaryTag = tags[0];
    let priorityScore = 0;
    let urgency: SmartSubUrgency = "medium";
    let actionHintVi = "Cân nhắc rút ra nghỉ sớm";

    if (primaryTag === "injured") {
      // Tier 1000..1150
      priorityScore =
        1000 +
        Math.round((100 - condition) * 0.8) +
        (yellowCard ? 15 : 0) +
        (hasPoorRating ? 10 : 0);
      urgency = "critical";
      actionHintVi = "Thay ngay lập tức để tránh chấn thương nặng hơn";
    } else if (primaryTag === "fatigue") {
      // Tier 600..930 (strictly < 1000 and > 540)
      const fatigueDeficit = Math.max(1, 68 - condition);
      const extraBonus =
        (yellowCard ? 25 : 0) + (hasPoorRating ? 20 : 0);
      priorityScore = 600 + Math.min(272, fatigueDeficit * 4) + extraBonus;
      urgency = condition < 58 ? "critical" : "high";
      actionHintVi =
        condition < 58
          ? "Cạn kiệt thể lực — ưu tiên rút ra ngay ở lượt dừng tới"
          : "Nên thay người làm mới năng lượng khu vực này";
    } else if (hasHighRiskYellow) {
      // Tier 400..535 (strictly < 600 and > 360)
      const ratingPenalty =
        rating > 0 && rating < 6.7 ? Math.min(60, Math.round((6.7 - rating) * 40)) : 0;
      const roleBonus = isDefensiveRole ? 30 : 0;
      const poorBonus = hasPoorRating ? 20 : 0;
      priorityScore = 400 + roleBonus + ratingPenalty + poorBonus;
      urgency = "high";
      actionHintVi = "Nguy cơ thẻ đỏ cao — thay sớm hoặc giảm quyết liệt tranh chấp";
    } else if (hasPoorRating) {
      // Tier 220..355 (strictly < 400 and > 140)
      const ratingDeficit = Math.min(120, Math.round((6.3 - rating) * 60));
      priorityScore = 220 + ratingDeficit;
      urgency = rating < 5.9 ? "high" : "medium";
      actionHintVi = "Thi đấu dưới sức — thay nhân sự mới tạo đột biến";
    } else {
      // Plain yellow card (fresh & performing well): Tier 140
      priorityScore = 140;
      urgency = "medium";
      actionHintVi = "Theo dõi sát thẻ phạt, cân nhắc rút nếu trận đấu căng";
    }

    const formattedReason =
      reasonParts.length > 0
        ? reasonParts[0].charAt(0).toUpperCase() +
          reasonParts[0].slice(1) +
          (reasonParts.length > 1 ? `; ${reasonParts.slice(1).join("; ")}` : "") +
          "."
        : "Nên cân nhắc thay người.";

    candidates.push({
      name,
      position,
      condition,
      rating,
      yellowCard,
      injured,
      uid: p.uid,
      refKey: p.refKey,
      urgency,
      priorityScore,
      primaryTag,
      tags,
      reasonVi: formattedReason,
      actionHintVi,
    });
  }

  candidates.sort((a, b) => {
    if (b.priorityScore !== a.priorityScore) {
      return b.priorityScore - a.priorityScore;
    }
    if (a.condition !== b.condition) return a.condition - b.condition;
    if (a.rating !== b.rating) return a.rating - b.rating;
    return a.name.localeCompare(b.name);
  });

  return candidates.slice(0, maxResults);
}

/**
 * Merges live FM shouts (if bound from bridge) with the 8 canonical Vietnamese presets.
 */
export function mergeLiveShoutsWithPresets(
  liveShouts?: ReadonlyArray<Partial<TouchlineShoutOption>> | null
): TouchlineShoutOption[] {
  if (!liveShouts || liveShouts.length === 0) {
    return TOUCHLINE_SHOUT_PRESETS.map((s) => ({ ...s }));
  }

  const byIndex = new Map<number, TouchlineShoutOption>();
  for (const preset of TOUCHLINE_SHOUT_PRESETS) {
    byIndex.set(preset.index, { ...preset });
  }

  const merged: TouchlineShoutOption[] = [];
  const seenIndices = new Set<number>();

  for (let i = 0; i < liveShouts.length; i++) {
    const raw = liveShouts[i];
    if (!raw) continue;
    const idx =
      typeof raw.index === "number" && Number.isFinite(raw.index)
        ? Math.max(0, Math.trunc(raw.index))
        : i;
    if (seenIndices.has(idx)) continue;
    seenIndices.add(idx);

    const preset =
      byIndex.get(idx) ??
      TOUCHLINE_SHOUT_PRESETS.find(
        (p) =>
          (raw.key && p.key === raw.key) ||
          (raw.title && p.title.toLowerCase() === raw.title.toLowerCase())
      );

    merged.push({
      index: idx,
      key: (raw.key as TouchlineShoutKey) ?? preset?.key ?? "encourage",
      title: raw.title?.trim() || preset?.title || `Shout #${idx + 1}`,
      labelVi: raw.labelVi?.trim() || preset?.labelVi || raw.title?.trim() || `Hét #${idx + 1}`,
      tone: raw.tone ?? preset?.tone ?? "positive",
      bestWhen: raw.bestWhen?.trim() || preset?.bestWhen || "",
      description: raw.description?.trim() || preset?.description || "",
      considerations: raw.considerations?.trim() || undefined,
      available: raw.available ?? true,
    });
  }

  return merged.length > 0
    ? merged
    : TOUCHLINE_SHOUT_PRESETS.map((s) => ({ ...s }));
}

/**
 * Computes average rating across rated on-pitch players (ignores unrated <= 0 entries).
 */
export function computeAveragePlayerRating(
  players?: ReadonlyArray<TouchlineOnPitchPlayer> | null
): number {
  if (!players || players.length === 0) return 0;
  let sum = 0;
  let count = 0;
  for (const p of players) {
    const r = normalizeRating(p?.rating ?? 0);
    if (r > 0) {
      sum += r;
      count++;
    }
  }
  return count > 0 ? Number((sum / count).toFixed(2)) : 0;
}

export function createStandbyDugoutResponse(): MatchDugoutResponse {
  return {
    ok: true,
    inMatch: false,
    isViewingMatch: false,
    minute: 0,
    period: "",
    subsRemaining: 5,
    totalSubsAllowed: 5,
    stoppagesRemaining: 3,
    totalStoppagesAllowed: 3,
    hasPendingTacticalChanges: false,
    pendingChangesDescription: "",
    isInReplay: false,
    replayBannerDescription: "",
    selectedEventActionable: false,
    dugoutEventCount: 0,
    dugoutEvents: [],
    shouts: TOUCHLINE_SHOUT_PRESETS.map((s) => ({ ...s })),
  };
}
