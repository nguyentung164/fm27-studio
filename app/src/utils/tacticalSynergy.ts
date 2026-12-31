import type { RamPersonLanguagesItem } from "../types";
import {
  type AttrKey,
  type CanonicalPos,
  type FormationId,
  type RoleId,
  type SlotAssignment,
  type TacticalPlayer,
} from "./tacticalFit";
import { normalizeSearch } from "./text";

// ============================================================================
// FM27 Tactical Synergy & Lineup Chemistry Engine (6 Tactical Axes)
// ============================================================================

export type SynergyAxisId =
  | "cb_pairing"
  | "flank_spacing"
  | "midfield_balance"
  | "creator_finisher"
  | "language_chemistry"
  | "age_leadership";

export type SynergyGrade = "elite" | "good" | "warning" | "critical";

export interface SynergyAxisScore {
  id: SynergyAxisId;
  label: string;
  shortLabel: string;
  score: number; // 0..100
  grade: SynergyGrade;
  summary: string;
  highlights: string[];
  warnings: string[];
}

export interface SynergyRecommendation {
  id: string;
  severity: "high" | "medium" | "low";
  axisId: SynergyAxisId;
  title: string;
  detail: string;
  affectedPlayers?: Array<{ refKey: string; name: string }>;
}

export interface IsolatedLanguagePlayer {
  refKey: string;
  name: string;
  position: string;
  languages: string[];
}

export interface TacticalSynergyReport {
  overallScore: number; // 0..100
  overallGrade: SynergyGrade;
  overallLabel: string;
  formationId: FormationId;
  axes: SynergyAxisScore[];
  recommendations: SynergyRecommendation[];
  sharedLanguageCoveragePct: number;
  dominantLanguage: string | null;
  isolatedPlayers: IsolatedLanguagePlayer[];
}

export interface ComputeTacticalSynergyParams {
  formationId: FormationId;
  assignments: SlotAssignment[];
  allPlayers?: TacticalPlayer[];
  languagesByRefKey?: Record<string, string[]>;
  languagesByUid?: Record<number, string[]>;
}

export const SYNERGY_AXIS_ORDER: readonly SynergyAxisId[] = [
  "cb_pairing",
  "flank_spacing",
  "midfield_balance",
  "creator_finisher",
  "language_chemistry",
  "age_leadership",
] as const;

const AXIS_WEIGHTS: Record<SynergyAxisId, number> = {
  cb_pairing: 0.2,
  flank_spacing: 0.18,
  midfield_balance: 0.22,
  creator_finisher: 0.18,
  language_chemistry: 0.1,
  age_leadership: 0.12,
};

const SEVERITY_RANK: Record<SynergyRecommendation["severity"], number> = {
  high: 0,
  medium: 1,
  low: 2,
};

const DEFENSIVE_SPINE_POSITIONS = new Set<CanonicalPos>([
  "GK",
  "DC",
  "DL",
  "DR",
  "WBL",
  "WBR",
  "DM",
]);

interface AssignedStarter {
  assignment: SlotAssignment;
  player: TacticalPlayer;
  roleId: RoleId;
  canonicalPos: CanonicalPos;
  slotCode: string;
}

// ============================================================================
// Internal Math & Attribute Helpers
// ============================================================================

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function roundScore(value: number): number {
  return clamp(Math.round(value), 0, 100);
}

function linearScale(
  value: number,
  inMin: number,
  inMax: number,
  outMin: number,
  outMax: number
): number {
  if (inMax <= inMin) return outMin;
  const ratio = clamp((value - inMin) / (inMax - inMin), 0, 1);
  return outMin + ratio * (outMax - outMin);
}

export function gradeFromSynergyScore(score: number): SynergyGrade {
  if (score >= 82) return "elite";
  if (score >= 68) return "good";
  if (score >= 52) return "warning";
  return "critical";
}

export function overallLabelFromGrade(grade: SynergyGrade): string {
  switch (grade) {
    case "elite":
      return "Ăn ý Hoàn hảo";
    case "good":
      return "Cân bằng Tốt";
    case "warning":
      return "Có Lỗ hổng Chiến thuật";
    case "critical":
      return "Mất Cân bằng Nghiêm trọng";
  }
}

function estimateAttrFallback(player: TacticalPlayer): number {
  const effectiveCa =
    player.ca > 0
      ? player.ca
      : player.pa > 0
      ? Math.max(80, Math.round(player.pa * 0.72))
      : 110;
  return clamp(Number((4.0 + (effectiveCa / 200) * 13.4).toFixed(1)), 6, 18);
}

function getAttr(player: TacticalPlayer, key: AttrKey): number {
  const raw = player.attrs?.[key];
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return clamp(raw, 1, 20);
  }
  return estimateAttrFallback(player);
}

const SURNAME_PARTICLES = new Set([
  "de",
  "del",
  "della",
  "der",
  "den",
  "van",
  "von",
  "da",
  "di",
  "do",
  "dos",
  "du",
  "la",
  "le",
  "el",
  "al",
  "bin",
  "ibn",
]);

function shortName(fullName: string): string {
  const trimmed = (fullName || "").trim();
  if (!trimmed) return "Cầu thủ";
  const parts = trimmed.split(/\s+/);
  if (parts.length <= 2) return trimmed;
  const secondLast = parts[parts.length - 2].toLowerCase();
  if (SURNAME_PARTICLES.has(secondLast)) {
    return `${parts[parts.length - 2]} ${parts[parts.length - 1]}`;
  }
  return parts[parts.length - 1];
}

function dedupePlayerRefs(
  players: TacticalPlayer[]
): Array<{ refKey: string; name: string }> {
  const seen = new Set<string>();
  const out: Array<{ refKey: string; name: string }> = [];
  for (const p of players) {
    if (!p?.refKey || seen.has(p.refKey)) continue;
    seen.add(p.refKey);
    out.push({ refKey: p.refKey, name: p.name });
  }
  return out;
}

function extractAssignedStarters(assignments: SlotAssignment[]): AssignedStarter[] {
  const result: AssignedStarter[] = [];
  for (const assignment of assignments ?? []) {
    const starter = assignment?.starter;
    if (!starter?.player) continue;
    const slot = assignment.slot;
    result.push({
      assignment,
      player: starter.player,
      roleId: assignment.roleId ?? slot.defaultRole,
      canonicalPos: slot.canonicalPos,
      slotCode: slot.code ?? slot.id,
    });
  }
  return result;
}

/**
 * Helper for UI / tests to convert Bridge RAM language rows into lookup maps
 * accepted by `computeTacticalSynergy`.
 */
export function buildLanguageMapsFromRamItems(
  items: RamPersonLanguagesItem[] | undefined | null
): {
  languagesByRefKey: Record<string, string[]>;
  languagesByUid: Record<number, string[]>;
} {
  const languagesByRefKey: Record<string, string[]> = {};
  const languagesByUid: Record<number, string[]> = {};

  if (!Array.isArray(items)) {
    return { languagesByRefKey, languagesByUid };
  }

  for (const item of items) {
    if (!item) continue;
    const seenNorm = new Set<string>();
    const names: string[] = [];

    const pushName = (raw: string | undefined) => {
      const cleaned = (raw ?? "").trim();
      if (!cleaned) return;
      const norm = normalizeSearch(cleaned);
      if (!norm || seenNorm.has(norm)) return;
      seenNorm.add(norm);
      names.push(cleaned);
    };

    if (Array.isArray(item.languages)) {
      for (const lang of item.languages) {
        if (!lang || lang.cannotSpeak) continue;
        pushName(lang.name);
      }
    }
    pushName(item.primaryLanguageName);

    if (item.refKey && item.refKey.trim()) {
      languagesByRefKey[item.refKey.trim()] = names;
    }
    if (typeof item.uid === "number" && Number.isFinite(item.uid) && item.uid > 0) {
      languagesByUid[Math.trunc(item.uid)] = names;
    }
  }

  return { languagesByRefKey, languagesByUid };
}

// ============================================================================
// Axis 1: Centre-Back Pairing (Cặp Trung vệ)
// ============================================================================

function evaluateCbPairing(
  starters: AssignedStarter[]
): { axis: SynergyAxisScore; recommendations: SynergyRecommendation[] } {
  const recs: SynergyRecommendation[] = [];
  const highlights: string[] = [];
  const warnings: string[] = [];

  const cbs = starters.filter(
    (s) =>
      s.canonicalPos === "DC" ||
      s.slotCode === "DC" ||
      s.slotCode === "DCL" ||
      s.slotCode === "DCR"
  );

  if (cbs.length === 0) {
    recs.push({
      id: "cb_missing_all",
      severity: "high",
      axisId: "cb_pairing",
      title: "Chưa bố trí trung vệ đá chính",
      detail:
        "Sơ đồ hiện chưa có trung vệ nào được gán vào đội hình xuất phát — hàng thủ trung lộ hoàn toàn bỏ trống.",
    });
    return {
      axis: {
        id: "cb_pairing",
        label: "Cặp Trung vệ",
        shortLabel: "Trung vệ",
        score: 20,
        grade: "critical",
        summary: "Chưa có trung vệ nào được bố trí trong đội hình xuất phát.",
        highlights: [],
        warnings: ["Thiếu hoàn toàn trung vệ trung tâm."],
      },
      recommendations: recs,
    };
  }

  if (cbs.length === 1) {
    const solo = cbs[0];
    recs.push({
      id: "cb_single_only",
      severity: "high",
      axisId: "cb_pairing",
      title: "Chỉ có 1 trung vệ đá chính",
      detail: `${solo.player.name} đang phải gánh toàn bộ trung lộ một mình. Cần bổ sung tối thiểu 1 đối tác trung vệ.`,
      affectedPlayers: dedupePlayerRefs([solo.player]),
    });
    return {
      axis: {
        id: "cb_pairing",
        label: "Cặp Trung vệ",
        shortLabel: "Trung vệ",
        score: 48,
        grade: "critical",
        summary: `Chỉ có 1 trung vệ (${shortName(solo.player.name)}) — thiếu đối tác bọc lót trung lộ.`,
        highlights: [],
        warnings: ["Thiếu đối tác trung vệ để tạo cặp chốt chặn."],
      },
      recommendations: recs,
    };
  }

  const metrics = cbs.map((cb) => {
    const pace = getAttr(cb.player, "pace");
    const jumpingReach = getAttr(cb.player, "jumpingReach");
    const heading = getAttr(cb.player, "heading");
    const marking = getAttr(cb.player, "marking");
    const tackling = getAttr(cb.player, "tackling");
    const positioning = getAttr(cb.player, "positioning");
    const concentration = getAttr(cb.player, "concentration");
    const passing = getAttr(cb.player, "passing");
    const composure = getAttr(cb.player, "composure");
    const strength = getAttr(cb.player, "strength");
    const defCore = (marking + tackling + positioning + concentration) / 4;
    const stopperIndex =
      jumpingReach * 0.4 + heading * 0.25 + strength * 0.2 + tackling * 0.15;
    const coverBallIndex =
      pace * 0.45 + passing * 0.3 + composure * 0.25;
    return {
      cb,
      pace,
      jumpingReach,
      heading,
      marking,
      tackling,
      positioning,
      concentration,
      passing,
      composure,
      strength,
      defCore,
      stopperIndex,
      coverBallIndex,
    };
  });

  const bestAerial = [...metrics].sort(
    (a, b) => b.jumpingReach - a.jumpingReach || b.heading - a.heading
  )[0];
  const fastest = [...metrics].sort((a, b) => b.pace - a.pace)[0];
  const bestBallPlayer = [...metrics].sort(
    (a, b) =>
      b.passing + b.composure - (a.passing + a.composure)
  )[0];

  const maxJumping = bestAerial.jumpingReach;
  const maxPace = fastest.pace;
  const maxPassing = bestBallPlayer.passing;
  const maxComposure = bestBallPlayer.composure;
  const avgDefCore =
    metrics.reduce((sum, m) => sum + m.defCore, 0) / metrics.length;

  const allSlow = metrics.every((m) => m.pace <= 11);
  const allWeakAerial = metrics.every((m) => m.jumpingReach <= 11);
  const hasBallPlayingCb = cbs.some(
    (c) =>
      c.roleId === "BPCB" ||
      c.roleId === "ACB" ||
      c.roleId === "WCB" ||
      c.roleId === "OCB"
  );
  const hasPureCb = cbs.some((c) => c.roleId === "CB" || c.roleId === "NNCB");
  const hasRoleVariety = hasBallPlayingCb && (hasPureCb || cbs.length >= 3);
  const hasBallProgressor = maxPassing >= 13 && maxComposure >= 13;

  // Base defensive solidity (max 52)
  let rawScore = linearScale(avgDefCore, 7, 17.5, 18, 52);

  // Aerial dominance (max 18)
  if (maxJumping >= 16) {
    rawScore += 18;
    highlights.push(
      `Thống trị không chiến: ${shortName(bestAerial.cb.player.name)} (Bật nhảy ${Math.round(maxJumping)}/20, Đánh đầu ${Math.round(bestAerial.heading)}/20).`
    );
  } else if (maxJumping >= 15) {
    rawScore += 16;
    highlights.push(
      `Không chiến đạt chuẩn: ${shortName(bestAerial.cb.player.name)} (Bật nhảy ${Math.round(maxJumping)}/20).`
    );
  } else if (maxJumping >= 13) {
    rawScore += 11;
  } else if (maxJumping === 12) {
    rawScore += 5;
    warnings.push(
      `Không chiến trung vệ chỉ ở mức trung bình (Bật nhảy cao nhất ${Math.round(maxJumping)}/20).`
    );
  } else {
    // allWeakAerial (maxJumping <= 11)
    rawScore -= 16;
    warnings.push(
      `Toàn bộ trung vệ đều yếu không chiến (Bật nhảy cao nhất chỉ ${Math.round(maxJumping)}/20).`
    );
    recs.push({
      id: "cb_all_weak_aerial",
      severity: "high",
      axisId: "cb_pairing",
      title: "Hàng trung vệ yếu không chiến toàn diện",
      detail: `Không trung vệ nào đạt Bật nhảy ≥ 12 (cao nhất ${shortName(bestAerial.cb.player.name)}: ${Math.round(maxJumping)}/20). Rất dễ thủng lưới trước tiền đạo mục tiêu (TF) và bóng cố định — hãy bổ sung 1 trung vệ cao to (Bật nhảy ≥ 15).`,
      affectedPlayers: dedupePlayerRefs(cbs.map((c) => c.player)),
    });
  }

  // Covering speed (max 16)
  if (maxPace >= 15) {
    rawScore += 16;
    highlights.push(
      `Tốc độ bọc lót xuất sắc: ${shortName(fastest.cb.player.name)} (Tốc độ ${Math.round(maxPace)}/20).`
    );
  } else if (maxPace >= 14) {
    rawScore += 14;
    highlights.push(
      `Có trung vệ bọc lót đủ tốc độ: ${shortName(fastest.cb.player.name)} (Tốc độ ${Math.round(maxPace)}/20).`
    );
  } else if (maxPace === 13) {
    rawScore += 9;
  } else if (maxPace === 12) {
    rawScore += 4;
    warnings.push(
      `Tốc độ bọc lót trung vệ hơi hạn chế (Tốc độ cao nhất ${Math.round(maxPace)}/20).`
    );
  } else {
    // allSlow (maxPace <= 11)
    rawScore -= 16;
    warnings.push(
      `Cả nhóm trung vệ đều chậm (Tốc độ cao nhất chỉ ${Math.round(maxPace)}/20) — cực kỳ dễ bị chọc khe sau lưng.`
    );
    recs.push({
      id: "cb_all_slow",
      severity: "high",
      axisId: "cb_pairing",
      title: "Thiếu trung vệ tốc độ để bọc lót tuyến cao",
      detail: `Tất cả trung vệ đều có Tốc độ ≤ 11 (nhanh nhất ${shortName(fastest.cb.player.name)}: ${Math.round(maxPace)}/20). Tránh dâng bẫy việt vị quá cao hoặc bổ sung 1 trung vệ bọc lót có Tốc độ ≥ 14.`,
      affectedPlayers: dedupePlayerRefs(cbs.map((c) => c.player)),
    });
  }

  // Complementary Stopper/Aerial + Cover/Ball-Playing (max 14)
  let compPoints = 0;
  if (!allSlow && !allWeakAerial && maxJumping >= 14 && maxPace >= 14) {
    compPoints += 7;
    if (bestAerial.cb.player.refKey !== fastest.cb.player.refKey) {
      compPoints += 1;
      highlights.push(
        `Phân vai bổ trợ lý tưởng: ${shortName(bestAerial.cb.player.name)} (Không chiến) + ${shortName(fastest.cb.player.name)} (Bọc lót tốc độ).`
      );
    }
  } else if (!allSlow && !allWeakAerial) {
    compPoints += 3;
  }

  if (hasBallProgressor) {
    compPoints += hasRoleVariety ? 6 : 4;
    highlights.push(
      `Phát động từ tuyến dưới tốt nhờ ${shortName(bestBallPlayer.cb.player.name)} (Chuyền ${Math.round(maxPassing)}, Bình tĩnh ${Math.round(maxComposure)}).`
    );
  } else if (maxPassing <= 10) {
    compPoints -= 4;
    warnings.push(
      `Thiếu trung vệ chơi chân phát động (Chuyền cao nhất chỉ ${Math.round(maxPassing)}/20).`
    );
    recs.push({
      id: "cb_low_ball_playing",
      severity: "medium",
      axisId: "cb_pairing",
      title: "Hàng trung vệ hạn chế khả năng thoát pressing",
      detail: `Chuyền bóng cao nhất ở nhóm trung vệ mới đạt ${Math.round(maxPassing)}/20. Nên bố trí ít nhất 1 Ball-Playing Centre-Back (Chuyền ≥ 13) hoặc cho DM lùi sâu nhận bóng.`,
      affectedPlayers: dedupePlayerRefs(cbs.map((c) => c.player)),
    });
  } else {
    compPoints += hasRoleVariety ? 3 : 1;
  }

  // Flag mis-assigned BPCB/ACB with poor passing/composure
  const riskyBpds = metrics.filter(
    (m) =>
      (m.cb.roleId === "BPCB" || m.cb.roleId === "ACB") &&
      (m.passing < 11 || m.composure < 11)
  );
  if (riskyBpds.length > 0) {
    rawScore -= 6;
    const names = riskyBpds.map((m) => shortName(m.cb.player.name)).join(", ");
    warnings.push(
      `${names} đá BPCB/ACB nhưng Chuyền/Bình tĩnh dưới 11 — dễ mất bóng nguy hiểm trước vòng cấm.`
    );
    recs.push({
      id: "cb_risky_bpd",
      severity: "medium",
      axisId: "cb_pairing",
      title: "Trung vệ phát động (BPCB) thiếu độ an toàn khi cầm bóng",
      detail: `${names} đang nhận vai trò phát động dù chỉ số Chuyền bóng hoặc Bình tĩnh thấp (< 11). Nên chuyển sang vai trò Trung vệ (CB) hoặc Thực dụng (NNCB) để giảm rủi ro.`,
      affectedPlayers: dedupePlayerRefs(riskyBpds.map((m) => m.cb.player)),
    });
  }

  const score = roundScore(rawScore + compPoints);
  const grade = gradeFromSynergyScore(score);

  const cbNames = cbs.map((c) => shortName(c.player.name)).join(" + ");
  let summary: string;
  if (allSlow && allWeakAerial) {
    summary = `${cbNames} vừa chậm (Tốc độ ≤ ${Math.round(maxPace)}) vừa yếu không chiến (Bật nhảy ≤ ${Math.round(maxJumping)}) — điểm yếu chí mạng ở trung lộ.`;
  } else if (allSlow) {
    summary = `${cbNames} thiếu tốc độ bọc lót (Tốc độ cao nhất ${Math.round(maxPace)}/20), dễ tổn thương trước pha phản công tốc độ.`;
  } else if (allWeakAerial) {
    summary = `${cbNames} thiếu chiều cao không chiến (Bật nhảy cao nhất ${Math.round(maxJumping)}/20), dễ bị khai thác bóng bổng.`;
  } else if (score >= 82) {
    summary = `${cbNames} tạo thành bộ chốt chặn toàn diện: không chiến ${Math.round(maxJumping)}/20, bọc lót tốc độ ${Math.round(maxPace)}/20 và phát động ổn định.`;
  } else if (score >= 68) {
    summary = `${cbNames} phối hợp khá chắc chắn (Bật nhảy max ${Math.round(maxJumping)}, Tốc độ max ${Math.round(maxPace)}), còn dư địa nâng cấp khả năng phát động.`;
  } else {
    summary = `${cbNames} chưa đạt độ cân bằng lý tưởng giữa tranh chấp, không chiến (${Math.round(maxJumping)}) và tốc độ bọc lót (${Math.round(maxPace)}).`;
  }

  return {
    axis: {
      id: "cb_pairing",
      label: "Cặp Trung vệ",
      shortLabel: "Trung vệ",
      score,
      grade,
      summary,
      highlights,
      warnings,
    },
    recommendations: recs,
  };
}

// ============================================================================
// Axis 2: Flank Spacing (Hành lang Trái & Phải)
// ============================================================================

type BackLaneMode = "wide_overlap" | "balanced_wide" | "inverted";
type FrontLaneMode = "touchline_wide" | "cut_inside";

function classifyBackRole(roleId: RoleId): BackLaneMode {
  if (roleId === "IWB") return "inverted";
  if (roleId === "WB" || roleId === "AWB" || roleId === "PWB" || roleId === "W") {
    return "wide_overlap";
  }
  return "balanced_wide";
}

function classifyFrontRole(roleId: RoleId): FrontLaneMode {
  if (roleId === "W" || roleId === "WM") return "touchline_wide";
  return "cut_inside";
}

interface FlankEvalResult {
  score: number;
  hasSevereIssue: boolean;
  highlights: string[];
  warnings: string[];
  recommendations: SynergyRecommendation[];
  verdictBit: string;
}

function evaluateSingleFlank(
  sideKey: "left" | "right",
  sideVi: string,
  back: AssignedStarter | undefined,
  front: AssignedStarter | undefined,
  cbCount: number
): FlankEvalResult {
  const highlights: string[] = [];
  const warnings: string[] = [];
  const recommendations: SynergyRecommendation[] = [];

  if (!back && !front) {
    warnings.push(`Bỏ trống hoàn toàn hành lang cánh ${sideVi}.`);
    recommendations.push({
      id: `flank_empty_${sideKey}`,
      severity: "high",
      axisId: "flank_spacing",
      title: `Hành lang cánh ${sideVi} không có nhân sự`,
      detail: `Không có hậu vệ biên hay cầu thủ chạy cánh nào đảm nhiệm cánh ${sideVi}, khiến đội hình mất hoàn toàn chiều rộng.`,
    });
    return {
      score: 25,
      hasSevereIssue: true,
      highlights,
      warnings,
      recommendations,
      verdictBit: `Cánh ${sideVi} bỏ trống`,
    };
  }

  if (back && front) {
    const backMode = classifyBackRole(back.roleId);
    const frontMode = classifyFrontRole(front.roleId);
    const bName = shortName(back.player.name);
    const fName = shortName(front.player.name);

    const bPace = getAttr(back.player, "pace");
    const bStamina = getAttr(back.player, "stamina");
    const bCrossing = getAttr(back.player, "crossing");
    const bPassing = getAttr(back.player, "passing");
    const bDecisions = getAttr(back.player, "decisions");

    const fPace = getAttr(front.player, "pace");
    const fDribbling = getAttr(front.player, "dribbling");
    const fOffTheBall = getAttr(front.player, "offTheBall");
    const fCrossing = getAttr(front.player, "crossing");

    // 1. Complementary: Wide Overlap WB + Cut-Inside IF/IW/AP/SS
    if (backMode === "wide_overlap" && frontMode === "cut_inside") {
      const qualityAvg =
        (bPace + bStamina + bCrossing + fDribbling + fOffTheBall) / 5;
      const delta = linearScale(qualityAvg, 10, 17, -6, 8);
      const score = roundScore(90 + delta);
      highlights.push(
        `Cánh ${sideVi} bổ trợ chuẩn: ${bName} (${back.roleId}) chồng biên kết hợp ${fName} (${front.roleId}) bó trong.`
      );
      return {
        score,
        hasSevereIssue: false,
        highlights,
        warnings,
        recommendations,
        verdictBit: `Cánh ${sideVi} chồng biên ăn ý (${back.roleId}+${front.roleId})`,
      };
    }

    // 2. Complementary: Inverted IWB + Touchline Winger
    if (backMode === "inverted" && frontMode === "touchline_wide") {
      const qualityAvg =
        (bPassing + bDecisions + fPace + fDribbling + fCrossing) / 5;
      const delta = linearScale(qualityAvg, 10, 17, -6, 8);
      const score = roundScore(90 + delta);
      highlights.push(
        `Cánh ${sideVi} tách làn tối ưu: ${bName} (IWB) bó vào tuyến giữa, nhường biên cho ${fName} (W) kéo giãn.`
      );
      return {
        score,
        hasSevereIssue: false,
        highlights,
        warnings,
        recommendations,
        verdictBit: `Cánh ${sideVi} tách làn tốt (IWB+W)`,
      };
    }

    // 3. Complementary: Balanced FB + Cut-Inside IF/IW/AP/SS
    if (backMode === "balanced_wide" && frontMode === "cut_inside") {
      const qualityAvg = (bPace + bStamina + fDribbling + fOffTheBall) / 4;
      const delta = linearScale(qualityAvg, 10, 17, -5, 7);
      const score = roundScore(83 + delta);
      highlights.push(
        `Cánh ${sideVi} cân bằng công thủ: ${bName} (${back.roleId}) hỗ trợ biên khi ${fName} (${front.roleId}) xâm nhập trung lộ.`
      );
      return {
        score,
        hasSevereIssue: false,
        highlights,
        warnings,
        recommendations,
        verdictBit: `Cánh ${sideVi} cân bằng (${back.roleId}+${front.roleId})`,
      };
    }

    // 4. Traditional conservative: Balanced FB + Touchline Winger
    if (backMode === "balanced_wide" && frontMode === "touchline_wide") {
      const qualityAvg = (bStamina + bPassing + fPace + fCrossing) / 4;
      const delta = linearScale(qualityAvg, 10, 17, -5, 6);
      const score = roundScore(76 + delta);
      highlights.push(
        `Cánh ${sideVi} đá biên cổ điển: ${bName} (${back.roleId}) giữ vị trí bọc lót cho ${fName} (W).`
      );
      return {
        score,
        hasSevereIssue: false,
        highlights,
        warnings,
        recommendations,
        verdictBit: `Cánh ${sideVi} cổ điển (FB+W)`,
      };
    }

    // 5. Same-lane crowding: Wide Overlap WB + Touchline Winger
    if (backMode === "wide_overlap" && frontMode === "touchline_wide") {
      const qualityAvg = (bPace + bCrossing + fPace + fCrossing) / 4;
      const delta = linearScale(qualityAvg, 10, 17, -4, 4);
      const score = roundScore(42 + delta);
      warnings.push(
        `Chồng chéo hành lang biên ${sideVi}: ${bName} (${back.roleId}) và ${fName} (W) cùng bám vạch vôi, giẫm chân nhau.`
      );
      recommendations.push({
        id: `flank_wide_clash_${sideKey}`,
        severity: "high",
        axisId: "flank_spacing",
        title: `Chồng chéo biên ${sideVi}: ${back.roleId} + W cùng bám biên`,
        detail: `${bName} (${back.roleId}) và ${fName} (W) đều dạt sát đường biên dọc cùng một hành lang. Hãy đổi ${fName} sang IW/IF bó trong hoặc chuyển ${bName} sang IWB/FB để tách làn chạy.`,
        affectedPlayers: dedupePlayerRefs([back.player, front.player]),
      });
      return {
        score,
        hasSevereIssue: true,
        highlights,
        warnings,
        recommendations,
        verdictBit: `Cánh ${sideVi} giẫm chân biên (${back.roleId}+W)`,
      };
    }

    // 6. Same-lane crowding: Inverted IWB + Cut-Inside IF/IW/AP/SS (zero width!)
    const qualityAvg = (bPassing + bDecisions + fDribbling + fOffTheBall) / 4;
    const delta = linearScale(qualityAvg, 10, 17, -4, 4);
    const score = roundScore(38 + delta);
    warnings.push(
      `Tắc nghẽn hành lang trong cánh ${sideVi}: cả ${bName} (IWB) và ${fName} (${front.roleId}) cùng bó trung lộ, bỏ trống vạch vôi.`
    );
    recommendations.push({
      id: `flank_inside_clash_${sideKey}`,
      severity: "high",
      axisId: "flank_spacing",
      title: `Mất chiều rộng cánh ${sideVi}: IWB + ${front.roleId} cùng bó trong`,
      detail: `${bName} (IWB) và ${fName} (${front.roleId}) đều có xu hướng cắt vào trung lộ, gây chật chội và thiếu người kéo giãn biên ${sideVi}. Đổi ${bName} sang WB/FB hoặc chuyển ${fName} sang Winger (W).`,
      affectedPlayers: dedupePlayerRefs([back.player, front.player]),
    });
    return {
      score,
      hasSevereIssue: true,
      highlights,
      warnings,
      recommendations,
      verdictBit: `Cánh ${sideVi} tắc trung lộ (IWB+${front.roleId})`,
    };
  }

  // Case B: Single-width flank — only Back (e.g., 3-5-2 Wing-Backs)
  if (back && !front) {
    const bName = shortName(back.player.name);
    const backMode = classifyBackRole(back.roleId);
    const stamina = getAttr(back.player, "stamina");
    const workRate = getAttr(back.player, "workRate");
    const pace = getAttr(back.player, "pace");
    const crossing = getAttr(back.player, "crossing");

    if (backMode === "inverted") {
      warnings.push(
        `Cánh ${sideVi} chỉ có 1 người (${bName}) nhưng lại đá IWB bó vào trong — hoàn toàn mất biên ${sideVi}.`
      );
      recommendations.push({
        id: `flank_solo_inverted_${sideKey}`,
        severity: "high",
        axisId: "flank_spacing",
        title: `Cánh đơn ${sideVi} bỏ trống biên do dùng IWB`,
        detail: `${bName} là cầu thủ biên duy nhất bên cánh ${sideVi} nhưng vai trò IWB kéo cầu thủ vào trung lộ. Bắt buộc đổi sang WB để giữ chiều rộng.`,
        affectedPlayers: dedupePlayerRefs([back.player]),
      });
      return {
        score: 34,
        hasSevereIssue: true,
        highlights,
        warnings,
        recommendations,
        verdictBit: `Cánh ${sideVi} đơn độc bị mất biên`,
      };
    }

    const engineAvg = (stamina + workRate + pace + crossing) / 4;
    const hasThreeCbs = cbCount >= 3;
    const isEnduranceReady = stamina >= 14 && pace >= 13 && workRate >= 13;

    if (hasThreeCbs && backMode === "wide_overlap" && isEnduranceReady) {
      const score = roundScore(linearScale(engineAvg, 12.5, 17, 80, 89));
      highlights.push(
        `Cánh đơn ${sideVi}: ${bName} (${back.roleId}, Thể lực ${Math.round(stamina)}, Tốc độ ${Math.round(pace)}) đủ sức bao trọn hành lang nhờ 3 trung vệ bọc lót.`
      );
      return {
        score,
        hasSevereIssue: false,
        highlights,
        warnings,
        recommendations,
        verdictBit: `Cánh ${sideVi} Wing-Back đơn mạnh`,
      };
    }

    const unprotectedScore = hasThreeCbs
      ? roundScore(linearScale(engineAvg, 9, 15, 44, 66))
      : roundScore(linearScale(engineAvg, 9, 15, 36, 54));
    warnings.push(
      `Hành lang đơn cánh ${sideVi} thiếu bọc lót: ${bName} (${back.roleId}, Thể lực ${Math.round(stamina)}, Tốc độ ${Math.round(pace)}) phải gánh cả cánh một mình.`
    );
    recommendations.push({
      id: `flank_unprotected_solo_${sideKey}`,
      severity: unprotectedScore < 52 ? "high" : "medium",
      axisId: "flank_spacing",
      title: `Hành lang đơn cánh ${sideVi} dễ hở sườn`,
      detail: `${bName} đang đơn độc bao cánh ${sideVi} với Thể lực ${Math.round(stamina)}/20 & Tốc độ ${Math.round(pace)}/20${hasThreeCbs ? "" : " trong sơ đồ dưới 3 trung vệ"}. Cần Wing-Back thể lực ≥ 14 hoặc bố trí thêm cầu thủ chạy cánh hỗ trợ.`,
      affectedPlayers: dedupePlayerRefs([back.player]),
    });
    return {
      score: unprotectedScore,
      hasSevereIssue: unprotectedScore < 55,
      highlights,
      warnings,
      recommendations,
      verdictBit: `Cánh ${sideVi} đơn độc dễ hở sườn`,
    };
  }

  // Case C: Only Front wide player, no Back!
  const soloFront = front!;
  const fName = shortName(soloFront.player.name);
  warnings.push(
    `Cánh ${sideVi} không có hậu vệ biên bọc lót sau lưng ${fName} (${soloFront.roleId}).`
  );
  recommendations.push({
    id: `flank_no_fullback_${sideKey}`,
    severity: "high",
    axisId: "flank_spacing",
    title: `Thiếu hậu vệ biên bọc lót cánh ${sideVi}`,
    detail: `Cánh ${sideVi} chỉ có ${fName} ở tuyến trên mà không có DL/DR hoặc WBL/WBR phía sau — cực kỳ hở sườn khi mất bóng.`,
    affectedPlayers: dedupePlayerRefs([soloFront.player]),
  });
  return {
    score: 38,
    hasSevereIssue: true,
    highlights,
    warnings,
    recommendations,
    verdictBit: `Cánh ${sideVi} thiếu hậu vệ biên`,
  };
}

function evaluateFlankSpacing(
  starters: AssignedStarter[]
): { axis: SynergyAxisScore; recommendations: SynergyRecommendation[] } {
  const cbCount = starters.filter(
    (s) =>
      s.canonicalPos === "DC" ||
      s.slotCode === "DC" ||
      s.slotCode === "DCL" ||
      s.slotCode === "DCR"
  ).length;

  const leftBack = starters.find(
    (s) => s.canonicalPos === "DL" || s.canonicalPos === "WBL"
  );
  const leftFront = starters.find(
    (s) =>
      s.canonicalPos === "ML" ||
      s.canonicalPos === "AML" ||
      s.slotCode === "AML" ||
      s.slotCode === "ML"
  );

  const rightBack = starters.find(
    (s) => s.canonicalPos === "DR" || s.canonicalPos === "WBR"
  );
  const rightFront = starters.find(
    (s) =>
      s.canonicalPos === "MR" ||
      s.canonicalPos === "AMR" ||
      s.slotCode === "AMR" ||
      s.slotCode === "MR"
  );

  const leftEval = evaluateSingleFlank("left", "Trái", leftBack, leftFront, cbCount);
  const rightEval = evaluateSingleFlank(
    "right",
    "Phải",
    rightBack,
    rightFront,
    cbCount
  );

  const minFlank = Math.min(leftEval.score, rightEval.score);
  const maxFlank = Math.max(leftEval.score, rightEval.score);
  let combined =
    minFlank < 55
      ? minFlank * 0.62 + maxFlank * 0.38
      : (leftEval.score + rightEval.score) / 2;

  if (leftEval.hasSevereIssue && rightEval.hasSevereIssue) {
    combined -= 6;
  }

  const score = roundScore(combined);
  const grade = gradeFromSynergyScore(score);

  const summary = `${leftEval.verdictBit}; ${rightEval.verdictBit}.`;

  return {
    axis: {
      id: "flank_spacing",
      label: "Hành lang Trái & Phải",
      shortLabel: "Hai cánh",
      score,
      grade,
      summary,
      highlights: [...leftEval.highlights, ...rightEval.highlights],
      warnings: [...leftEval.warnings, ...rightEval.warnings],
    },
    recommendations: [
      ...leftEval.recommendations,
      ...rightEval.recommendations,
    ],
  };
}

// ============================================================================
// Axis 3: Midfield Balance (Cân bằng Tuyến giữa — Destroyer / Controller / Runner)
// ============================================================================

const DESTROYER_ROLES = new Set<RoleId>(["DM", "HB"]);
const CONTROLLER_ROLES = new Set<RoleId>(["DLP", "MP", "AP", "BBP", "FR"]);
const RUNNER_ROLES = new Set<RoleId>(["BBM", "BBP", "CM", "CHM", "WCM", "AM", "SS"]);

function evaluateMidfieldBalance(
  starters: AssignedStarter[]
): { axis: SynergyAxisScore; recommendations: SynergyRecommendation[] } {
  const highlights: string[] = [];
  const warnings: string[] = [];
  const recs: SynergyRecommendation[] = [];

  const mids = starters.filter(
    (s) =>
      s.canonicalPos === "DM" ||
      s.canonicalPos === "MC" ||
      s.canonicalPos === "AMC"
  );

  if (mids.length === 0) {
    recs.push({
      id: "mid_empty",
      severity: "high",
      axisId: "midfield_balance",
      title: "Chưa có nhân sự tuyến giữa",
      detail:
        "Không có tiền vệ DM/MC/AMC nào trong đội hình xuất phát — đội bóng mất hoàn toàn khả năng kiểm soát khu trung tuyến.",
    });
    return {
      axis: {
        id: "midfield_balance",
        label: "Cân bằng Tuyến giữa",
        shortLabel: "Tuyến giữa",
        score: 20,
        grade: "critical",
        summary: "Chưa bố trí tiền vệ trung tâm nào trong đội hình xuất phát.",
        highlights: [],
        warnings: ["Thiếu hoàn toàn trục tiền vệ trung tâm."],
      },
      recommendations: recs,
    };
  }

  const evaluated = mids.map((m) => {
    const tackling = getAttr(m.player, "tackling");
    const positioning = getAttr(m.player, "positioning");
    const aggression = getAttr(m.player, "aggression");
    const workRate = getAttr(m.player, "workRate");
    const strength = getAttr(m.player, "strength");

    const passing = getAttr(m.player, "passing");
    const vision = getAttr(m.player, "vision");
    const decisions = getAttr(m.player, "decisions");
    const composure = getAttr(m.player, "composure");

    const stamina = getAttr(m.player, "stamina");
    const offTheBall = getAttr(m.player, "offTheBall");
    const pace = getAttr(m.player, "pace");

    const destroyerBase =
      tackling * 0.3 +
      positioning * 0.25 +
      aggression * 0.2 +
      workRate * 0.15 +
      strength * 0.1;
    const destroyerScore =
      destroyerBase + (DESTROYER_ROLES.has(m.roleId) ? 1.4 : 0);

    const controllerBase =
      passing * 0.3 + vision * 0.25 + decisions * 0.25 + composure * 0.2;
    const controllerScore =
      controllerBase + (CONTROLLER_ROLES.has(m.roleId) ? 1.4 : 0);

    const runnerBase =
      stamina * 0.3 + workRate * 0.25 + offTheBall * 0.25 + pace * 0.2;
    const runnerScore =
      runnerBase + (RUNNER_ROLES.has(m.roleId) ? 1.2 : 0);

    return {
      m,
      tackling,
      positioning,
      passing,
      vision,
      stamina,
      workRate,
      destroyerBase,
      destroyerScore,
      controllerBase,
      controllerScore,
      runnerBase,
      runnerScore,
    };
  });

  const bestDestroyer = [...evaluated].sort(
    (a, b) => b.destroyerScore - a.destroyerScore
  )[0];
  const bestController = [...evaluated].sort(
    (a, b) => b.controllerScore - a.controllerScore
  )[0];
  const bestRunner = [...evaluated].sort(
    (a, b) => b.runnerScore - a.runnerScore
  )[0];

  const hasDefensiveRole = mids.some((m) => DESTROYER_ROLES.has(m.roleId));
  const hasPlaymakerRole = mids.some((m) => CONTROLLER_ROLES.has(m.roleId));
  const hasIwbSupport = starters.some((s) => s.roleId === "IWB");

  const missingShield =
    bestDestroyer.destroyerBase < 12.2 &&
    !(hasDefensiveRole && bestDestroyer.tackling >= 12 && bestDestroyer.positioning >= 12);
  const missingPlaymaker =
    bestController.controllerBase < 12.2 &&
    !(hasPlaymakerRole && bestController.passing >= 12 && bestController.vision >= 12);
  const missingRunner = bestRunner.runnerBase < 12.0;

  let score =
    linearScale(bestDestroyer.destroyerScore, 8, 17.5, 2, 30) +
    linearScale(bestController.controllerScore, 8, 17.5, 2, 30) +
    linearScale(bestRunner.runnerScore, 8, 17.5, 2, 30);

  // Distinct role coverage bonus across triangle pillars
  const pillarLeaders = new Set([
    bestDestroyer.m.player.refKey,
    bestController.m.player.refKey,
    bestRunner.m.player.refKey,
  ]);
  if (!missingShield && !missingPlaymaker && !missingRunner) {
    score += pillarLeaders.size >= 2 ? 10 : 6;
  } else if (
    Number(!missingShield) +
      Number(!missingPlaymaker) +
      Number(!missingRunner) ===
    2
  ) {
    score += 3;
  }

  if (hasIwbSupport && !missingShield) {
    score += 2;
  }

  // Highlights & Warnings per triangle pillar
  if (missingShield) {
    score -= 18;
    warnings.push(
      `Thiếu lá chắn phòng ngự tuyến giữa: không có máy quét/mỏ neo thực thụ (Tắc bóng cao nhất ${Math.round(bestDestroyer.tackling)}/20, Chọn vị trí ${Math.round(bestDestroyer.positioning)}/20).`
    );
    recs.push({
      id: "mid_missing_destroyer",
      severity: "high",
      axisId: "midfield_balance",
      title: "Tuyến giữa thiếu lá chắn thu hồi bóng (DM / HB)",
      detail: `Không có tiền vệ trung tâm nào đảm nhiệm tốt vai trò đánh chặn (tốt nhất là ${shortName(bestDestroyer.m.player.name)} chỉ đạt Tắc bóng ${Math.round(bestDestroyer.tackling)} & Chọn vị trí ${Math.round(bestDestroyer.positioning)}). Dễ bị đâm thẳng trung lộ khi phản công.`,
      affectedPlayers: dedupePlayerRefs(mids.map((m) => m.player)),
    });
  } else {
    highlights.push(
      `Thu hồi bóng: ${shortName(bestDestroyer.m.player.name)} (${bestDestroyer.m.roleId}, Tắc ${Math.round(bestDestroyer.tackling)}, Vị trí ${Math.round(bestDestroyer.positioning)}).`
    );
  }

  if (missingPlaymaker) {
    score -= 16;
    warnings.push(
      `Thiếu nhạc trưởng điều tiết bóng: Chuyền (${Math.round(bestController.passing)}) & Tầm nhìn (${Math.round(bestController.vision)}) tuyến giữa quá thấp.`
    );
    recs.push({
      id: "mid_missing_playmaker",
      severity: "high",
      axisId: "midfield_balance",
      title: "Tuyến giữa thiếu chân chuyền sáng tạo (DLP / AP)",
      detail: `Chưa có cầu thủ cầm nhịp ở trung tuyến (tốt nhất ${shortName(bestController.m.player.name)}: Chuyền ${Math.round(bestController.passing)}, Tầm nhìn ${Math.round(bestController.vision)}). Bóng sẽ khó luân chuyển lên tuyến trên trước khối phòng ngự lùi sâu.`,
      affectedPlayers: dedupePlayerRefs(mids.map((m) => m.player)),
    });
  } else {
    highlights.push(
      `Điều tiết bóng: ${shortName(bestController.m.player.name)} (${bestController.m.roleId}, Chuyền ${Math.round(bestController.passing)}, Tầm nhìn ${Math.round(bestController.vision)}).`
    );
  }

  if (missingRunner) {
    score -= 10;
    warnings.push(
      `Tuyến giữa thiếu con thoi cơ động (Thể lực ${Math.round(bestRunner.stamina)}, Cần cù ${Math.round(bestRunner.workRate)}).`
    );
    recs.push({
      id: "mid_missing_runner",
      severity: "medium",
      axisId: "midfield_balance",
      title: "Tuyến giữa thiếu tiền vệ con thoi (BBM / CHM)",
      detail: `Cả tuyến giữa đều thiên về đá tĩnh, thiếu người kéo bóng và xâm nhập tuyến hai (cơ động nhất ${shortName(bestRunner.m.player.name)} có Thể lực ${Math.round(bestRunner.stamina)}, Cần cù ${Math.round(bestRunner.workRate)}).`,
      affectedPlayers: dedupePlayerRefs(mids.map((m) => m.player)),
    });
  } else {
    highlights.push(
      `Cơ động Box-to-Box: ${shortName(bestRunner.m.player.name)} (${bestRunner.m.roleId}, Thể lực ${Math.round(bestRunner.stamina)}, Cần cù ${Math.round(bestRunner.workRate)}).`
    );
  }

  // Flag pure playmaker overload without defensive anchor
  const playmakerCount = mids.filter((m) => CONTROLLER_ROLES.has(m.roleId)).length;
  if (playmakerCount >= 2 && !hasDefensiveRole && bestDestroyer.destroyerBase < 13.5) {
    score -= 6;
    warnings.push(
      `Quá nhiều vai trò Playmaker (${playmakerCount} người) mà không có tiền vệ trụ chuyên biệt.`
    );
  }

  const finalScore = roundScore(score);
  const grade = gradeFromSynergyScore(finalScore);

  let summary: string;
  if (missingShield && missingPlaymaker) {
    summary = "Tuyến giữa mất cân bằng nặng: thiếu cả lá chắn thu hồi bóng lẫn nhạc trưởng chia bài.";
  } else if (missingShield) {
    summary = `Tuyến giữa thiên tấn công, thiếu lá chắn thu hồi bóng trước hàng thủ (tốt nhất chỉ là ${shortName(bestDestroyer.m.player.name)}).`;
  } else if (missingPlaymaker) {
    summary = `Tuyến giữa giàu cơ bắp nhưng thiếu bộ não điều tiết (Chuyền max ${Math.round(bestController.passing)}, Tầm nhìn max ${Math.round(bestController.vision)}).`;
  } else if (missingRunner) {
    summary = `Có kiểm soát và đánh chặn nhưng tuyến giữa hơi tĩnh, thiếu con thoi kết nối tuyến trên.`;
  } else if (finalScore >= 82) {
    summary = `Tam giác tuyến giữa hoàn chỉnh: ${shortName(bestDestroyer.m.player.name)} (Thu hồi) · ${shortName(bestController.m.player.name)} (Điều tiết) · ${shortName(bestRunner.m.player.name)} (Con thoi).`;
  } else {
    summary = `Tuyến giữa có đủ 3 nhóm vai trò nhưng chất lượng chỉ số vẫn ở mức khá (${finalScore}/100).`;
  }

  return {
    axis: {
      id: "midfield_balance",
      label: "Cân bằng Tuyến giữa",
      shortLabel: "Tuyến giữa",
      score: finalScore,
      grade,
      summary,
      highlights,
      warnings,
    },
    recommendations: recs,
  };
}

// ============================================================================
// Axis 4: Creator-to-Finisher Pipeline (Cầu nối Kiến tạo → Dứt điểm)
// ============================================================================

const CREATOR_POSITIONS = new Set<CanonicalPos>([
  "DM",
  "MC",
  "AMC",
  "ML",
  "MR",
  "AML",
  "AMR",
]);
const CREATOR_BONUS_ROLES = new Set<RoleId>([
  "AP",
  "DLP",
  "MP",
  "BBP",
  "IW",
  "PW",
  "W",
  "FR",
  "CHM",
  "PWB",
]);
const FINISHER_ROLES = new Set<RoleId>([
  "CF",
  "P",
  "CHF",
  "DLF",
  "TF",
  "F9",
  "IF",
  "WF",
  "SS",
]);

function evaluateCreatorFinisher(
  starters: AssignedStarter[]
): { axis: SynergyAxisScore; recommendations: SynergyRecommendation[] } {
  const highlights: string[] = [];
  const warnings: string[] = [];
  const recs: SynergyRecommendation[] = [];

  const creatorCandidates = starters.filter(
    (s) =>
      CREATOR_POSITIONS.has(s.canonicalPos) ||
      s.roleId === "DLF" ||
      s.roleId === "F9" ||
      s.roleId === "CF"
  );
  const finisherCandidates = starters.filter(
    (s) =>
      s.canonicalPos === "ST" ||
      s.roleId === "IF" ||
      s.roleId === "WF" ||
      s.roleId === "SS"
  );

  if (creatorCandidates.length === 0 || finisherCandidates.length === 0) {
    const missingLabel =
      finisherCandidates.length === 0
        ? "không có tiền đạo/mũi nhọn dứt điểm"
        : "không có tiền vệ/cánh làm bóng";
    recs.push({
      id: "cf_missing_pool",
      severity: "high",
      axisId: "creator_finisher",
      title: `Đứt gãy cầu nối tấn công (${missingLabel})`,
      detail:
        "Đội hình cần đồng thời nhóm cầu thủ làm bóng (MID/WING/AM) và mũi nhọn kết thúc (ST/IF/SS) để tạo đầu ra bàn thắng ổn định.",
    });
    return {
      axis: {
        id: "creator_finisher",
        label: "Cầu nối Kiến tạo → Dứt điểm",
        shortLabel: "Kiến tạo & Sút",
        score: 24,
        grade: "critical",
        summary: `Hàng công mất kết nối do ${missingLabel}.`,
        highlights: [],
        warnings: [`Đội hình ${missingLabel}.`],
      },
      recommendations: recs,
    };
  }

  const creators = creatorCandidates
    .map((s) => {
      const vision = getAttr(s.player, "vision");
      const passing = getAttr(s.player, "passing");
      const technique = getAttr(s.player, "technique");
      const flair = getAttr(s.player, "flair");
      const base =
        vision * 0.32 + passing * 0.3 + technique * 0.2 + flair * 0.18;
      const roleBoost = CREATOR_BONUS_ROLES.has(s.roleId) ? 0.6 : 0;
      return { s, vision, passing, technique, flair, base, index: base + roleBoost };
    })
    .sort((a, b) => b.index - a.index);

  const finishers = finisherCandidates
    .map((s) => {
      const finishing = getAttr(s.player, "finishing");
      const offTheBall = getAttr(s.player, "offTheBall");
      const composure = getAttr(s.player, "composure");
      const pace = getAttr(s.player, "pace");
      const base =
        finishing * 0.34 +
        offTheBall * 0.26 +
        composure * 0.22 +
        pace * 0.18;
      const roleBoost = FINISHER_ROLES.has(s.roleId) ? 0.6 : 0;
      return { s, finishing, offTheBall, composure, pace, base, index: base + roleBoost };
    })
    .sort((a, b) => b.index - a.index);

  const topCreator = creators[0];
  const secondCreator = creators[1];
  const topFinisher = finishers[0];
  const secondFinisher = finishers[1];

  const creatorMetric = secondCreator
    ? topCreator.index * 0.62 + secondCreator.index * 0.38
    : topCreator.index;
  const finisherMetric = secondFinisher
    ? Math.max(
        topFinisher.index * 0.94,
        topFinisher.index * 0.68 + secondFinisher.index * 0.32
      )
    : topFinisher.index;

  const supplyPct = linearScale(creatorMetric, 7.5, 17.8, 12, 96);
  const conversionPct = linearScale(finisherMetric, 7.5, 17.8, 12, 96);

  // Weakest-link coupling: imbalance lowers the pipeline score sharply
  let score =
    0.5 * ((supplyPct + conversionPct) / 2) +
    0.5 * Math.min(supplyPct, conversionPct);

  const strongCreatorsCount = creators.filter((c) => c.base >= 13.5).length;
  const strongFinishersCount = finishers.filter((f) => f.base >= 13.5).length;
  if (strongCreatorsCount >= 2 && strongFinishersCount >= 2) {
    score += 5;
  }

  const lowSupply = topCreator.base < 12.2 || creatorMetric < 12.0;
  const lowFinishing =
    topFinisher.base < 12.2 || topFinisher.finishing <= 11;

  if (!lowSupply) {
    highlights.push(
      `Nguồn cấp bóng: ${shortName(topCreator.s.player.name)} (Tầm nhìn ${Math.round(topCreator.vision)}, Chuyền ${Math.round(topCreator.passing)}, Kỹ thuật ${Math.round(topCreator.technique)})${
        secondCreator && secondCreator.base >= 13
          ? ` & ${shortName(secondCreator.s.player.name)}`
          : ""
      }.`
    );
  }
  if (!lowFinishing) {
    highlights.push(
      `Mũi nhọn kết liễu: ${shortName(topFinisher.s.player.name)} (Dứt điểm ${Math.round(topFinisher.finishing)}, Chạy chỗ ${Math.round(topFinisher.offTheBall)}, Bình tĩnh ${Math.round(topFinisher.composure)}).`
    );
  }

  if (lowSupply && !lowFinishing) {
    score -= 14;
    warnings.push(
      `Tiền đạo bị cô lập: ${shortName(topFinisher.s.player.name)} dứt điểm tốt (${Math.round(topFinisher.finishing)}/20) nhưng nguồn kiến tạo quá yếu (cao nhất ${shortName(topCreator.s.player.name)}: Tầm nhìn ${Math.round(topCreator.vision)}, Chuyền ${Math.round(topCreator.passing)}).`
    );
    recs.push({
      id: "cf_isolated_striker",
      severity: "high",
      axisId: "creator_finisher",
      title: "Tiền đạo mũi nhọn bị đói bóng do thiếu người kiến tạo",
      detail: `${topFinisher.s.player.name} đủ sắc bén để ghi bàn, nhưng các vệ tinh xung quanh thiếu Tầm nhìn & Chuyền bóng (tốt nhất mới là ${topCreator.s.player.name}: ${topCreator.base.toFixed(1)}/20). Cần bổ sung 1 chân chuyền AP/DLP/IW có Tầm nhìn ≥ 14.`,
      affectedPlayers: dedupePlayerRefs([
        topFinisher.s.player,
        topCreator.s.player,
      ]),
    });
  } else if (lowFinishing && !lowSupply) {
    score -= 14;
    warnings.push(
      `Chuyền nhiều nhưng thiếu sát thủ kết liễu: ${shortName(topCreator.s.player.name)} kiến tạo tốt nhưng ${shortName(topFinisher.s.player.name)} có Dứt điểm chỉ ${Math.round(topFinisher.finishing)}/20.`
    );
    recs.push({
      id: "cf_no_clinical_finisher",
      severity: "high",
      axisId: "creator_finisher",
      title: "Nhiều chân chuyền nhưng thiếu sát thủ vòng cấm",
      detail: `Đội hình tạo bóng tốt nhờ ${topCreator.s.player.name}, nhưng mũi nhọn ${topFinisher.s.player.name} chỉ đạt Dứt điểm ${Math.round(topFinisher.finishing)}/20 & Chạy chỗ ${Math.round(topFinisher.offTheBall)}/20 — dễ lãng phí xG. Nên nâng cấp tiền đạo cắm hoặc bổ sung Inside Forward/Second Striker ghi bàn.`,
      affectedPlayers: dedupePlayerRefs([
        topFinisher.s.player,
        topCreator.s.player,
      ]),
    });
  } else if (lowSupply && lowFinishing) {
    score -= 12;
    warnings.push(
      `Cả khâu kiến tạo (${topCreator.base.toFixed(1)}/20) lẫn dứt điểm (${topFinisher.base.toFixed(1)}/20) đều dưới chuẩn.`
    );
    recs.push({
      id: "cf_both_weak",
      severity: "high",
      axisId: "creator_finisher",
      title: "Hàng công thiếu cả nguồn sáng tạo lẫn hỏa lực ghi bàn",
      detail: `Cầu nối từ tuyến hai (${topCreator.s.player.name}) lên tiền đạo (${topFinisher.s.player.name}) đều yếu. Ưu tiên bổ sung ít nhất 1 nhạc trưởng sáng tạo và 1 tiền đạo dứt điểm ≥ 14.`,
      affectedPlayers: dedupePlayerRefs([
        topCreator.s.player,
        topFinisher.s.player,
      ]),
    });
  } else if (strongFinishersCount === 1 && finishers.length === 1) {
    warnings.push(
      `Hỏa lực phụ thuộc vào 1 mũi nhọn duy nhất (${shortName(topFinisher.s.player.name)}) — thiếu vệ tinh IF/SS chia lửa ghi bàn.`
    );
    recs.push({
      id: "cf_single_goal_threat",
      severity: "low",
      axisId: "creator_finisher",
      title: "Đầu ra bàn thắng phụ thuộc vào 1 mũi nhọn",
      detail: `Chỉ có ${topFinisher.s.player.name} là nguồn ghi bàn chính. Cân nhắc bố trí thêm 1 Inside Forward (IF) hoặc Second Striker (SS) để đa dạng hóa hỏa lực.`,
      affectedPlayers: dedupePlayerRefs([topFinisher.s.player]),
    });
  }

  const finalScore = roundScore(score);
  const grade = gradeFromSynergyScore(finalScore);

  let summary: string;
  if (lowSupply && !lowFinishing) {
    summary = `${shortName(topFinisher.s.player.name)} nguy cơ bị cô lập vì tuyến cấp bóng thiếu sáng tạo (Tầm nhìn max ${Math.round(topCreator.vision)}).`;
  } else if (lowFinishing && !lowSupply) {
    summary = `${shortName(topCreator.s.player.name)} làm bóng tốt nhưng thiếu sát thủ dứt điểm lạnh lùng (Dứt điểm max ${Math.round(topFinisher.finishing)}).`;
  } else if (finalScore >= 82) {
    summary = `Cầu nối tấn công sắc bén: ${shortName(topCreator.s.player.name)} châm ngòi cho ${shortName(topFinisher.s.player.name)} (${Math.round(topFinisher.finishing)} Dứt điểm) cùng ${strongFinishersCount} mũi ghi bàn.`;
  } else {
    summary = `Kết nối ${shortName(topCreator.s.player.name)} → ${shortName(topFinisher.s.player.name)} ở mức ${finalScore}/100 (Kiến tạo ${topCreator.base.toFixed(1)} · Dứt điểm ${topFinisher.base.toFixed(1)}).`;
  }

  return {
    axis: {
      id: "creator_finisher",
      label: "Cầu nối Kiến tạo → Dứt điểm",
      shortLabel: "Kiến tạo & Sút",
      score: finalScore,
      grade,
      summary,
      highlights,
      warnings,
    },
    recommendations: recs,
  };
}

// ============================================================================
// Axis 5: Language Chemistry (Ngôn ngữ chung Hàng thủ & Đội hình)
// ============================================================================

interface LanguageEvalResult {
  axis: SynergyAxisScore;
  recommendations: SynergyRecommendation[];
  sharedLanguageCoveragePct: number;
  dominantLanguage: string | null;
  isolatedPlayers: IsolatedLanguagePlayer[];
}

function getNormalizedPlayerLanguages(
  player: TacticalPlayer,
  languagesByRefKey?: Record<string, string[]>,
  languagesByUid?: Record<number, string[]>
): { hasEntry: boolean; list: Array<{ norm: string; display: string }> } {
  let raw: string[] | undefined;
  let hasEntry = false;

  if (languagesByRefKey && Object.prototype.hasOwnProperty.call(languagesByRefKey, player.refKey)) {
    raw = languagesByRefKey[player.refKey];
    hasEntry = true;
  } else if (
    languagesByUid &&
    player.uid > 0 &&
    Object.prototype.hasOwnProperty.call(languagesByUid, player.uid)
  ) {
    raw = languagesByUid[player.uid];
    hasEntry = true;
  }

  if (!Array.isArray(raw)) {
    return { hasEntry, list: [] };
  }

  const seen = new Set<string>();
  const list: Array<{ norm: string; display: string }> = [];
  for (const item of raw) {
    const display = String(item ?? "").trim();
    if (!display) continue;
    const norm = normalizeSearch(display);
    if (!norm || seen.has(norm)) continue;
    seen.add(norm);
    list.push({ norm, display });
  }
  return { hasEntry, list };
}

function evaluateLanguageChemistry(
  starters: AssignedStarter[],
  languagesByRefKey?: Record<string, string[]>,
  languagesByUid?: Record<number, string[]>
): LanguageEvalResult {
  const highlights: string[] = [];
  const warnings: string[] = [];
  const recs: SynergyRecommendation[] = [];

  if (starters.length === 0) {
    return {
      axis: {
        id: "language_chemistry",
        label: "Ngôn ngữ chung Hàng thủ & Đội hình",
        shortLabel: "Ngôn ngữ",
        score: 70,
        grade: "good",
        summary: "Chưa có cầu thủ đá chính để kiểm tra ngôn ngữ chung.",
        highlights: [],
        warnings: [],
      },
      recommendations: [],
      sharedLanguageCoveragePct: 0,
      dominantLanguage: null,
      isolatedPlayers: [],
    };
  }

  const starterLangRows = starters.map((s) => {
    const resolved = getNormalizedPlayerLanguages(
      s.player,
      languagesByRefKey,
      languagesByUid
    );
    return {
      s,
      isDefSpine: DEFENSIVE_SPINE_POSITIONS.has(s.canonicalPos),
      isGk: s.canonicalPos === "GK",
      hasEntry: resolved.hasEntry,
      langs: resolved.list,
      langNormSet: new Set(resolved.list.map((l) => l.norm)),
    };
  });

  const anyPopulatedLang = starterLangRows.some((r) => r.langs.length > 0);
  if (!anyPopulatedLang) {
    recs.push({
      id: "lang_scan_ram_hint",
      severity: "low",
      axisId: "language_chemistry",
      title: "Quét Ngôn ngữ để phân tích giao tiếp hàng thủ",
      detail:
        "Chưa có dữ liệu ngôn ngữ thực tế từ game FM27 — trục Ngôn ngữ đang tạm giữ mức trung tính 70đ. Nhấn 'Quét lại Ngôn ngữ' để kiểm tra rào cản giao tiếp giữa Thủ môn, Hàng thủ và toàn đội.",
    });
    return {
      axis: {
        id: "language_chemistry",
        label: "Ngôn ngữ chung Hàng thủ & Đội hình",
        shortLabel: "Ngôn ngữ",
        score: 70,
        grade: "good",
        summary:
          "Chưa nạp dữ liệu ngôn ngữ (mức trung tính 70đ). Nhấn 'Quét lại Ngôn ngữ' để phân tích giao tiếp thực tế.",
        highlights: [
          "Đang áp dụng mốc trung tính 70đ cho đến khi đọc ngôn ngữ từ game FM27.",
        ],
        warnings: [],
      },
      recommendations: recs,
      sharedLanguageCoveragePct: 0,
      dominantLanguage: null,
      isolatedPlayers: [],
    };
  }

  // Find dominant language across XI (tie-break by GK+Defense spine count, then alpha)
  const freqMap = new Map<
    string,
    { display: string; totalCount: number; defCount: number }
  >();
  for (const row of starterLangRows) {
    for (const lang of row.langs) {
      const prev = freqMap.get(lang.norm);
      if (prev) {
        prev.totalCount += 1;
        if (row.isDefSpine) prev.defCount += 1;
      } else {
        freqMap.set(lang.norm, {
          display: lang.display,
          totalCount: 1,
          defCount: row.isDefSpine ? 1 : 0,
        });
      }
    }
  }

  const sortedLangs = Array.from(freqMap.entries()).sort((a, b) => {
    if (b[1].totalCount !== a[1].totalCount) {
      return b[1].totalCount - a[1].totalCount;
    }
    if (b[1].defCount !== a[1].defCount) {
      return b[1].defCount - a[1].defCount;
    }
    return a[1].display.localeCompare(b[1].display, "vi");
  });

  const [dominantNorm, dominantInfo] = sortedLangs[0];
  const dominantLanguage = dominantInfo.display;

  const xiSharedCount = starterLangRows.filter((r) =>
    r.langNormSet.has(dominantNorm)
  ).length;
  const sharedLanguageCoveragePct = Math.round(
    (xiSharedCount / starterLangRows.length) * 100
  );

  const defRows = starterLangRows.filter((r) => r.isDefSpine);
  const defSharedCount = defRows.filter((r) =>
    r.langNormSet.has(dominantNorm)
  ).length;
  const defCoveragePct =
    defRows.length > 0
      ? Math.round((defSharedCount / defRows.length) * 100)
      : sharedLanguageCoveragePct;

  const isolatedRows = starterLangRows.filter(
    (r) => !r.langNormSet.has(dominantNorm)
  );
  const isolatedDefRows = isolatedRows.filter((r) => r.isDefSpine);
  const gkIsolated = isolatedRows.some((r) => r.isGk);

  const isolatedPlayers: IsolatedLanguagePlayer[] = isolatedRows.map((r) => ({
    refKey: r.s.player.refKey,
    name: r.s.player.name,
    position: r.s.slotCode || r.s.player.position || "—",
    languages: r.langs.map((l) => l.display),
  }));

  let rawScore = sharedLanguageCoveragePct * 0.45 + defCoveragePct * 0.55;
  if (isolatedRows.length === 0) {
    rawScore += 4;
    highlights.push(
      `100% đội hình xuất phát (${xiSharedCount}/${starterLangRows.length}) giao tiếp trôi chảy bằng ${dominantLanguage}.`
    );
  } else {
    rawScore -= isolatedRows.length * 4;
    if (gkIsolated) {
      rawScore -= 8;
      warnings.push(
        `Thủ môn không nói được ngôn ngữ chung (${dominantLanguage}) — ảnh hưởng lớn đến chỉ huy hàng thủ.`
      );
    }
    if (isolatedDefRows.length > 0) {
      rawScore -= isolatedDefRows.length * 4;
      const defNames = isolatedDefRows
        .map((r) => `${shortName(r.s.player.name)} (${r.s.slotCode})`)
        .join(", ");
      warnings.push(
        `Rào cản giao tiếp hàng thủ/DM: ${defNames} chưa nói được ${dominantLanguage}.`
      );
      recs.push({
        id: "lang_defense_isolation",
        severity: "high",
        axisId: "language_chemistry",
        title: `${isolatedDefRows.length} chốt chặn hàng thủ không chung ngôn ngữ ${dominantLanguage}`,
        detail: `${defNames} chưa sử dụng được ngôn ngữ chung ${dominantLanguage} (Hàng thủ chỉ đạt ${defSharedCount}/${defRows.length}). Hãy cho học ngôn ngữ hoặc dùng Bulk Add Language trong Quản lý đội hình.`,
        affectedPlayers: dedupePlayerRefs(
          isolatedDefRows.map((r) => r.s.player)
        ),
      });
    } else {
      const attNames = isolatedRows
        .map((r) => `${shortName(r.s.player.name)} (${r.s.slotCode})`)
        .join(", ");
      warnings.push(
        `${isolatedRows.length} cầu thủ tuyến trên chưa nói được ${dominantLanguage}: ${attNames}.`
      );
      recs.push({
        id: "lang_attack_isolation",
        severity: isolatedRows.length >= 2 ? "medium" : "low",
        axisId: "language_chemistry",
        title: `${isolatedRows.length} cầu thủ chưa giao tiếp bằng ${dominantLanguage}`,
        detail: `${attNames} không chung ngôn ngữ chủ đạo ${dominantLanguage} của đội hình (${sharedLanguageCoveragePct}% XI). Cân nhắc mở khóa ngôn ngữ chung để tăng độ gắn kết chiến thuật.`,
        affectedPlayers: dedupePlayerRefs(isolatedRows.map((r) => r.s.player)),
      });
    }

    if (defCoveragePct === 100 && defRows.length > 0) {
      highlights.push(
        `Trục GK + Hàng thủ + DM đạt 100% đồng bộ ngôn ngữ ${dominantLanguage} (${defSharedCount}/${defRows.length}).`
      );
    }
  }

  const score = roundScore(rawScore);
  const grade = gradeFromSynergyScore(score);

  const summary =
    isolatedPlayers.length === 0
      ? `Ngôn ngữ chủ đạo ${dominantLanguage} phủ 100% đội hình & hàng thủ — giao tiếp trên sân hoàn hảo.`
      : `Ngôn ngữ chung ${dominantLanguage}: ${sharedLanguageCoveragePct}% XI (${xiSharedCount}/${starterLangRows.length}) · Hàng thủ & GK đạt ${defCoveragePct}% (${defSharedCount}/${defRows.length}), có ${isolatedPlayers.length} cầu thủ bị cô lập ngôn ngữ.`;

  return {
    axis: {
      id: "language_chemistry",
      label: "Ngôn ngữ chung Hàng thủ & Đội hình",
      shortLabel: "Ngôn ngữ",
      score,
      grade,
      summary,
      highlights,
      warnings,
    },
    recommendations: recs,
    sharedLanguageCoveragePct,
    dominantLanguage,
    isolatedPlayers,
  };
}

// ============================================================================
// Axis 6: Age, Experience & Leadership (Độ tuổi, Kinh nghiệm & Thủ lĩnh)
// ============================================================================

function evaluateAgeLeadership(
  starters: AssignedStarter[]
): { axis: SynergyAxisScore; recommendations: SynergyRecommendation[] } {
  const highlights: string[] = [];
  const warnings: string[] = [];
  const recs: SynergyRecommendation[] = [];

  if (starters.length === 0) {
    return {
      axis: {
        id: "age_leadership",
        label: "Độ tuổi, Kinh nghiệm & Thủ lĩnh",
        shortLabel: "Tuổi & Thủ lĩnh",
        score: 20,
        grade: "critical",
        summary: "Chưa có cầu thủ đá chính để đánh giá độ tuổi và thủ lĩnh.",
        highlights: [],
        warnings: ["Chưa có nhân sự đá chính."],
      },
      recommendations: [],
    };
  }

  const ages = starters
    .map((s) => s.player.age)
    .filter((a) => typeof a === "number" && Number.isFinite(a) && a > 0);
  const avgAge =
    ages.length > 0
      ? ages.reduce((sum, a) => sum + a, 0) / ages.length
      : 25;

  const youngCount = ages.filter((a) => a <= 22).length;
  const primeCount = ages.filter((a) => a >= 23 && a <= 27).length;
  const veteranCount = ages.filter((a) => a >= 28).length;
  const agingCount = ages.filter((a) => a >= 31).length;

  const leadershipRows = starters
    .map((s) => ({
      s,
      leadership: getAttr(s.player, "leadership"),
      teamwork: getAttr(s.player, "teamwork"),
    }))
    .sort((a, b) => b.leadership - a.leadership);

  const avgLeadership =
    leadershipRows.reduce((sum, r) => sum + r.leadership, 0) /
    leadershipRows.length;
  const avgTeamwork =
    leadershipRows.reduce((sum, r) => sum + r.teamwork, 0) /
    leadershipRows.length;
  const topLeader = leadershipRows[0];
  const trueLeaders = leadershipRows.filter((r) => r.leadership >= 14);

  // 1. Average age score (0..32)
  let ageScore: number;
  if (avgAge >= 23.0 && avgAge <= 28.0) {
    const distFromCenter = Math.abs(avgAge - 25.5);
    ageScore = 32 - distFromCenter * 0.8;
    highlights.push(
      `Độ tuổi trung bình lý tưởng: ${avgAge.toFixed(1)} tuổi (vùng đỉnh cao 23–28).`
    );
  } else if (avgAge < 23.0) {
    ageScore = linearScale(avgAge, 18.5, 23.0, 10, 26);
    if (avgAge < 21.5) {
      warnings.push(
        `Đội hình rất trẻ (tuổi TB ${avgAge.toFixed(1)}) — dễ dao động tâm lý trước áp lực lớn.`
      );
      recs.push({
        id: "age_too_young",
        severity: "medium",
        axisId: "age_leadership",
        title: "Đội hình quá non trẻ, thiếu kinh nghiệm trận mạc",
        detail: `Tuổi trung bình XI chỉ là ${avgAge.toFixed(1)} (${youngCount} cầu thủ ≤ 22 tuổi, ${veteranCount} lão tướng ≥ 28 tuổi). Nên giữ ít nhất 1–2 trụ cột giàu kinh nghiệm ở trục dọc GK/CB/DM.`,
      });
    }
  } else {
    // avgAge > 28.0
    ageScore = linearScale(34 - avgAge, 0, 6, 10, 26);
    if (avgAge > 29.5) {
      warnings.push(
        `Đội hình già hóa (tuổi TB ${avgAge.toFixed(1)}, ${agingCount} cầu thủ ≥ 31 tuổi) — rủi ro hụt thể lực cuối mùa.`
      );
      recs.push({
        id: "age_too_old",
        severity: "medium",
        axisId: "age_leadership",
        title: "Đội hình già hóa, cần trẻ hóa năng lượng",
        detail: `Tuổi trung bình XI lên tới ${avgAge.toFixed(1)} với ${agingCount} cầu thủ từ 31 tuổi trở lên. Cần cài cắm sức trẻ (≤ 22 tuổi) ở các vị trí chạy nhiều như Wing-Back hoặc Box-to-Box.`,
      });
    }
  }

  // 2. Generational mix score (0..18)
  let mixScore = 10;
  if (youngCount >= 1 && veteranCount >= 1) {
    mixScore = 18;
    highlights.push(
      `Cơ cấu thế hệ hài hòa: ${youngCount} sức trẻ (≤22) · ${primeCount} độ chín (23–27) · ${veteranCount} kinh nghiệm (≥28).`
    );
  } else if (youngCount >= 7 && veteranCount === 0) {
    mixScore = 4;
    warnings.push(
      `Không có lão tướng (≥28 tuổi) kèm cặp ${youngCount} cầu thủ trẻ.`
    );
  } else if (agingCount >= 5 && youngCount === 0) {
    mixScore = 4;
    warnings.push(
      `Thiếu hoàn toàn sức trẻ (≤22 tuổi) để xoay tua cường độ cao.`
    );
  } else if (primeCount >= 6) {
    mixScore = 14;
  }

  // 3. Leadership score (0..28)
  let leadershipScore: number;
  if (trueLeaders.length >= 2) {
    leadershipScore = avgLeadership >= 11.5 ? 28 : 24;
    const leaderNames = trueLeaders
      .slice(0, 3)
      .map((l) => `${shortName(l.s.player.name)} (${Math.round(l.leadership)})`)
      .join(", ");
    highlights.push(
      `Có ${trueLeaders.length} thủ lĩnh thực thụ (Lãnh đạo ≥ 14): ${leaderNames}.`
    );
  } else if (trueLeaders.length === 1) {
    leadershipScore = avgLeadership >= 11 ? 22 : 18;
    highlights.push(
      `Điểm tựa tinh thần: ${shortName(topLeader.s.player.name)} (Lãnh đạo ${Math.round(topLeader.leadership)}/20).`
    );
    if (avgLeadership < 10.5) {
      warnings.push(
        `Chỉ có 1 thủ lĩnh duy nhất (${shortName(topLeader.s.player.name)}) — dễ mất phương hướng khi cầu thủ này rời sân.`
      );
    }
  } else {
    // ZERO true leaders with leadership >= 14
    leadershipScore = linearScale(topLeader.leadership, 6, 13, -4, 4);
    warnings.push(
      `Không có thủ lĩnh thực thụ nào trên sân (Lãnh đạo cao nhất chỉ là ${shortName(topLeader.s.player.name)}: ${Math.round(topLeader.leadership)}/20, cần ≥ 14).`
    );
    recs.push({
      id: "age_no_true_leader",
      severity: "high",
      axisId: "age_leadership",
      title: "Đội hình thiếu thủ lĩnh thực thụ trên sân (Leadership ≥ 14)",
      detail: `Không cầu thủ đá chính nào đạt Lãnh đạo ≥ 14 (cao nhất ${topLeader.s.player.name}: ${Math.round(topLeader.leadership)}/20, TB toàn đội ${avgLeadership.toFixed(1)}/20). Dễ sụp đổ tinh thần khi bị dẫn bàn — hãy bổ sung 1 đội trưởng có Lãnh đạo ≥ 15.`,
      affectedPlayers: dedupePlayerRefs([topLeader.s.player]),
    });
  }

  // 4. Teamwork score (0..22)
  const teamworkScore = linearScale(avgTeamwork, 8, 16.5, 4, 22);
  if (avgTeamwork >= 14) {
    highlights.push(
      `Tinh thần đồng đội cao: Đồng đội TB ${avgTeamwork.toFixed(1)}/20.`
    );
  } else if (avgTeamwork < 11.5) {
    warnings.push(
      `Chỉ số Đồng đội trung bình thấp (${avgTeamwork.toFixed(1)}/20) — dễ đá cá nhân, rời rạc cự ly.`
    );
    recs.push({
      id: "age_low_teamwork",
      severity: "medium",
      axisId: "age_leadership",
      title: "Tính đồng đội (Teamwork) toàn đội hình thấp",
      detail: `Chỉ số Đồng đội trung bình XI chỉ đạt ${avgTeamwork.toFixed(1)}/20. Các hệ thống pressing và kiểm soát đòi hỏi nhiều cầu thủ có Đồng đội ≥ 13.`,
    });
  }

  // Extra penalty when there is zero leader so the axis always reflects a visible warning
  const zeroLeaderPenalty = trueLeaders.length === 0 ? 8 : 0;
  const finalScore = roundScore(
    ageScore + mixScore + leadershipScore + teamworkScore - zeroLeaderPenalty
  );
  const grade = gradeFromSynergyScore(finalScore);

  let summary: string;
  if (trueLeaders.length === 0) {
    summary = `Tuổi TB ${avgAge.toFixed(1)} · Đồng đội TB ${avgTeamwork.toFixed(1)}, nhưng thiếu hoàn toàn thủ lĩnh trên sân (Lãnh đạo max ${Math.round(topLeader.leadership)}/20).`;
  } else if (finalScore >= 82) {
    summary = `Đội hình chín muồi (tuổi TB ${avgAge.toFixed(1)}), có ${trueLeaders.length} thủ lĩnh (dẫn đầu ${shortName(topLeader.s.player.name)} ${Math.round(topLeader.leadership)}/20) và Đồng đội TB ${avgTeamwork.toFixed(1)}/20.`;
  } else {
    summary = `Tuổi TB ${avgAge.toFixed(1)} (${youngCount} trẻ · ${veteranCount} kinh nghiệm), Lãnh đạo TB ${avgLeadership.toFixed(1)} · Đồng đội TB ${avgTeamwork.toFixed(1)}.`;
  }

  return {
    axis: {
      id: "age_leadership",
      label: "Độ tuổi, Kinh nghiệm & Thủ lĩnh",
      shortLabel: "Tuổi & Thủ lĩnh",
      score: finalScore,
      grade,
      summary,
      highlights,
      warnings,
    },
    recommendations: recs,
  };
}

// ============================================================================
// Main Orchestrator
// ============================================================================

export function computeTacticalSynergy(
  params: ComputeTacticalSynergyParams
): TacticalSynergyReport {
  const {
    formationId,
    assignments,
    languagesByRefKey,
    languagesByUid,
  } = params;

  const starters = extractAssignedStarters(assignments ?? []);

  const cbRes = evaluateCbPairing(starters);
  const flankRes = evaluateFlankSpacing(starters);
  const midRes = evaluateMidfieldBalance(starters);
  const cfRes = evaluateCreatorFinisher(starters);
  const langRes = evaluateLanguageChemistry(
    starters,
    languagesByRefKey,
    languagesByUid
  );
  const ageRes = evaluateAgeLeadership(starters);

  const axisById: Record<SynergyAxisId, SynergyAxisScore> = {
    cb_pairing: cbRes.axis,
    flank_spacing: flankRes.axis,
    midfield_balance: midRes.axis,
    creator_finisher: cfRes.axis,
    language_chemistry: langRes.axis,
    age_leadership: ageRes.axis,
  };

  const axes: SynergyAxisScore[] = SYNERGY_AXIS_ORDER.map((id) => axisById[id]);

  let weightedSum = 0;
  let weightTotal = 0;
  for (const axis of axes) {
    const w = AXIS_WEIGHTS[axis.id];
    weightedSum += axis.score * w;
    weightTotal += w;
  }

  const overallScore = roundScore(weightTotal > 0 ? weightedSum / weightTotal : 0);
  const overallGrade = gradeFromSynergyScore(overallScore);
  const overallLabel = overallLabelFromGrade(overallGrade);

  const recommendations: SynergyRecommendation[] = [
    ...cbRes.recommendations,
    ...flankRes.recommendations,
    ...midRes.recommendations,
    ...cfRes.recommendations,
    ...langRes.recommendations,
    ...ageRes.recommendations,
  ].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);

  return {
    overallScore,
    overallGrade,
    overallLabel,
    formationId,
    axes,
    recommendations,
    sharedLanguageCoveragePct: langRes.sharedLanguageCoveragePct,
    dominantLanguage: langRes.dominantLanguage,
    isolatedPlayers: langRes.isolatedPlayers,
  };
}
