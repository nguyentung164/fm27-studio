import type { ClubAuditPlayer, SquadPlayer } from "../types";

// ---------------------------------------------------------------------------
// FM27 Dynamics, Personality & Mentoring 5-Star Optimizer Types
// ---------------------------------------------------------------------------

export interface DynamicsMetrics {
  atmosphere: number;
  cohesion: number;
  managerSupport: number;
  boardConfidence: number;
  supporterConfidence: number;
  atmosphereLabel?: string;
  atmosphereDesc?: string;
  cohesionLabel?: string;
  cohesionDesc?: string;
  managerSupportLabel?: string;
  managerSupportDesc?: string;
  supportiveCount?: number;
  neutralCount?: number;
  opposingCount?: number;
  jobSecurityStatus?: number;
}

export interface DynamicsPromise {
  id: string;
  playerName: string;
  playerRefKey: string;
  title: string;
  status: string;
  dueDate: string;
  daysLeft: number;
  risk: "critical" | "warning" | "safe";
}

export interface SocialGroupInfo {
  name: string;
  type: "core" | "secondary" | "other";
  memberCount: number;
  members: string[];
}

export interface MentoringGroupCurrent {
  name: string;
  members: string[];
}

export interface BoardObjectiveItem {
  title: string;
  importance: string;
  status: string;
}

export interface DynamicsPlayer {
  refKey: string;
  uid: number;
  name: string;
  age: number;
  position: string;
  ca: number;
  pa: number;
  morale: number;
  isUnhappy: boolean;
  happiness: string;
  personality: string;
  mediaHandling?: string;
  socialGroup: string;
  squadInfluence?: string;
  hierarchyTier: string;
  trainingRating: number;
  leadership: number;
  determination: number;
  professionalism: number;
  ambition: number;
  loyalty: number;
  pressure: number;
  sportsmanship: number;
  temperament: number;
  controversy: number;
  consistency?: number;
  importantMatches?: number;
  isEstimated?: boolean;
}

export interface DynamicsResponse {
  ok: boolean;
  clubName: string;
  gameDate: string;
  metrics: DynamicsMetrics;
  promises: DynamicsPromise[];
  socialGroups: SocialGroupInfo[];
  mentoringGroups: MentoringGroupCurrent[];
  boardObjectives: BoardObjectiveItem[];
  players: DynamicsPlayer[];
  isFallback?: boolean;
  error?: string;
}

export type PersonalityTier = "elite" | "good" | "neutral" | "risk";

export interface PersonalityArchetype {
  id: string;
  enLabel: string;
  viLabel: string;
  tier: PersonalityTier;
  summary: string;
  mentorFit: number;
}

export type MentoringUnit = "GK" | "DEF" | "ATT_MID";

export interface OptimalMentoringMentor {
  player: DynamicsPlayer;
  archetype: PersonalityArchetype;
  mentorScore: number;
  influenceWeight: number;
  reasons: string[];
}

export interface OptimalMentoringMentee {
  player: DynamicsPlayer;
  archetype: PersonalityArchetype;
  potentialGap: number;
  expectedGains: {
    professionalism: number;
    determination: number;
    pressure: number;
    controversy: number;
  };
  priorityScore: number;
}

export interface OptimalMentoringGroup {
  id: string;
  name: string;
  unit: MentoringUnit;
  unitLabel: string;
  stars: number;
  compatibilityScore: number;
  sharedSocialGroup: string | null;
  mentors: OptimalMentoringMentor[];
  mentees: OptimalMentoringMentee[];
  summaryGains: {
    professionalism: number;
    determination: number;
    pressure: number;
    controversy: number;
  };
  rationale: string[];
}

export interface ToxicInfluenceWarning {
  player: DynamicsPlayer;
  archetype: PersonalityArchetype;
  severity: "critical" | "high" | "medium";
  riskScore: number;
  reasons: string[];
  recommendation: string;
}

// ---------------------------------------------------------------------------
// Archetype Catalog
// ---------------------------------------------------------------------------

const ARCHETYPES: Record<string, PersonalityArchetype> = {
  model_citizen: {
    id: "model_citizen",
    enLabel: "Model Citizen",
    viLabel: "Hình mẫu lý tưởng",
    tier: "elite",
    summary: "Tính cách hoàn hảo nhất FM — chuyên nghiệp, quyết tâm, trung thành và bản lĩnh đỉnh cao.",
    mentorFit: 100,
  },
  perfectionist: {
    id: "perfectionist",
    enLabel: "Perfectionist",
    viLabel: "Người cầu toàn",
    tier: "elite",
    summary: "Chuyên nghiệp, tham vọng và quyết tâm cực cao; hơi nóng tính nhưng kèm Wonderkid cực hiệu quả.",
    mentorFit: 94,
  },
  model_professional: {
    id: "model_professional",
    enLabel: "Model Professional",
    viLabel: "Chuyên nghiệp mẫu mực",
    tier: "elite",
    summary: "Chuyên nghiệp chạm trần (20), tốc độ phát triển và truyền lửa tập luyện hàng đầu.",
    mentorFit: 96,
  },
  resolute: {
    id: "resolute",
    enLabel: "Resolute",
    viLabel: "Kiên định thép",
    tier: "elite",
    summary: "Cả Chuyên nghiệp lẫn Quyết tâm đều từ 15+, cực ổn định và lý tưởng làm Mentor.",
    mentorFit: 92,
  },
  professional: {
    id: "professional",
    enLabel: "Professional",
    viLabel: "Chuyên nghiệp",
    tier: "good",
    summary: "Kỷ luật tập luyện xuất sắc, tiến bộ nhanh và ít gây rắc rối phòng thay đồ.",
    mentorFit: 84,
  },
  driven: {
    id: "driven",
    enLabel: "Driven",
    viLabel: "Đầy khát khao",
    tier: "good",
    summary: "Quyết tâm và tham vọng rất cao, không bao giờ bỏ cuộc khi đội bị dẫn bàn.",
    mentorFit: 80,
  },
  spirited: {
    id: "spirited",
    enLabel: "Spirited",
    viLabel: "Nhiệt huyết",
    tier: "good",
    summary: "Chịu áp lực tốt, tinh thần thi đấu máu lửa và hòa đồng trong phòng thay đồ.",
    mentorFit: 78,
  },
  ambitious: {
    id: "ambitious",
    enLabel: "Ambitious",
    viLabel: "Tham vọng cao",
    tier: "good",
    summary: "Phát triển nhanh nhờ khát khao vươn tầm, nhưng dễ đòi ra đi nếu CLB thiếu danh hiệu.",
    mentorFit: 68,
  },
  balanced: {
    id: "balanced",
    enLabel: "Balanced",
    viLabel: "Cân bằng",
    tier: "neutral",
    summary: "Các chỉ số ẩn hài hòa, không nổi trội đột biến nhưng cũng không gây độc hại.",
    mentorFit: 55,
  },
  fickle: {
    id: "fickle",
    enLabel: "Fickle",
    viLabel: "Dễ dao động",
    tier: "risk",
    summary: "Tham vọng cao nhưng trung thành thấp, dễ đòi tăng lương hoặc gây áp lực chuyển nhượng.",
    mentorFit: 26,
  },
  mercenary: {
    id: "mercenary",
    enLabel: "Mercenary",
    viLabel: "Thực dụng",
    tier: "risk",
    summary: "Chỉ quan tâm tiền bạc và hợp đồng, trung thành cực thấp — tránh cho kèm cầu thủ trẻ.",
    mentorFit: 20,
  },
  casual: {
    id: "casual",
    enLabel: "Casual",
    viLabel: "Hời hợt",
    tier: "risk",
    summary: "Chuyên nghiệp quá thấp, tập luyện thiếu nỗ lực và có thể làm thui chột Wonderkid.",
    mentorFit: 12,
  },
  low_determination: {
    id: "low_determination",
    enLabel: "Low Determination",
    viLabel: "Thiếu quyết tâm",
    tier: "risk",
    summary: "Dễ suy sụp tâm lý khi thua trận và cần được Mentor có Quyết tâm cao kèm cặp gấp.",
    mentorFit: 18,
  },
  volatile: {
    id: "volatile",
    enLabel: "Volatile",
    viLabel: "Nóng nảy bất ổn",
    tier: "risk",
    summary: "Tính khí bộc phát hoặc chỉ số Tranh cãi cao — rủi ro làm nổ phòng thay đồ.",
    mentorFit: 14,
  },
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function formatJobSecurityStatus(
  code?: number
): { label: string; tone: "emerald" | "sky" | "amber" | "rose" | "slate" } | null {
  if (typeof code !== "number" || !Number.isFinite(code) || code < 0) return null;
  switch (Math.trunc(code)) {
    case 0:
      return { label: "Rất nguy hiểm", tone: "rose" };
    case 1:
      return { label: "Bất ổn", tone: "rose" };
    case 2:
      return { label: "Áp lực", tone: "amber" };
    case 3:
      return { label: "Ổn định", tone: "sky" };
    case 4:
      return { label: "An toàn", tone: "emerald" };
    case 5:
      return { label: "Rất an toàn", tone: "emerald" };
    case 6:
      return { label: "Bất khả xâm phạm", tone: "emerald" };
    default:
      return null;
  }
}

export function normalizeMoralePct(morale: number): number {
  if (!Number.isFinite(morale) || morale <= 0) return 0;
  if (morale <= 20) return Math.min(100, Math.round(morale * 5));
  if (morale <= 100) return Math.min(100, Math.round(morale));
  if (morale <= 10000) return Math.min(100, Math.round(morale / 100));
  return 100;
}

export function classifyMentoringUnit(position: string): MentoringUnit {
  const raw = (position || "").toUpperCase().trim();
  if (!raw) return "ATT_MID";
  if (raw === "GK" || raw.startsWith("GK") || raw.includes("GOALKEEPER")) {
    return "GK";
  }
  const tokens = raw.split(/[\s,/()-]+/).filter(Boolean);
  const first = tokens[0] || "";
  if (
    first === "D" ||
    first === "DC" ||
    first === "DL" ||
    first === "DR" ||
    first === "SW" ||
    first === "WB" ||
    first === "WBL" ||
    first === "WBR" ||
    raw.startsWith("D (") ||
    raw.startsWith("WB (")
  ) {
    return "DEF";
  }
  return "ATT_MID";
}

export function getMentoringUnitLabel(unit: MentoringUnit): string {
  switch (unit) {
    case "GK":
      return "Thủ môn";
    case "DEF":
      return "Phòng ngự";
    case "ATT_MID":
      return "Tấn công / Tiền vệ";
  }
}

export function getHierarchyWeight(tier: string, age: number, leadership: number): number {
  const t = (tier || "").toLowerCase();
  if (t.includes("team leader") || t.includes("thủ lĩnh") || t.includes("captain")) return 1.0;
  if (t.includes("highly influential") || t.includes("ảnh hưởng lớn")) return 0.85;
  if (t.includes("influential") || t.includes("có tiếng nói")) return 0.68;
  if (t.includes("other") || t.includes("mới") || t.includes("fringe")) return 0.35;

  // Fallback estimation from age & leadership when engine string is absent
  let score = 0.4;
  if (age >= 28) score += 0.3;
  else if (age >= 24) score += 0.18;
  if (leadership >= 15) score += 0.25;
  else if (leadership >= 12) score += 0.12;
  return Math.min(1.0, score);
}

export function isHighHierarchyPlayer(p: DynamicsPlayer): boolean {
  const t = (p.hierarchyTier || p.squadInfluence || "").toLowerCase();
  return (
    t.includes("team leader") ||
    t.includes("highly influential") ||
    t.includes("influential") ||
    t.includes("thủ lĩnh") ||
    t.includes("ảnh hưởng")
  );
}

function hasHiddenAttributes(p: DynamicsPlayer): boolean {
  return (
    p.professionalism > 0 ||
    p.ambition > 0 ||
    p.loyalty > 0 ||
    p.pressure > 0 ||
    p.sportsmanship > 0 ||
    p.temperament > 0 ||
    p.controversy > 0
  );
}

function classifyFromPersonalityText(raw: string): PersonalityArchetype | null {
  const s = (raw || "").trim().toLowerCase();
  if (!s) return null;
  if (s.includes("model citizen")) return ARCHETYPES.model_citizen;
  if (s.includes("perfectionist")) return ARCHETYPES.perfectionist;
  if (s.includes("model professional")) return ARCHETYPES.model_professional;
  if (s.includes("resolute")) return ARCHETYPES.resolute;
  if (s.includes("professional") || s.includes("fairly professional")) return ARCHETYPES.professional;
  if (s.includes("driven") || s.includes("fairly determined") || s.includes("determined") || s.includes("iron willed")) {
    return ARCHETYPES.driven;
  }
  if (s.includes("spirited") || s.includes("jovial") || s.includes("light-hearted") || s.includes("born leader") || s.includes("leader")) {
    return ARCHETYPES.spirited;
  }
  if (s.includes("mercenary")) return ARCHETYPES.mercenary;
  if (s.includes("fickle")) return ARCHETYPES.fickle;
  if (s.includes("casual") || s.includes("slack") || s.includes("unambitious")) return ARCHETYPES.casual;
  if (s.includes("ambitious")) return ARCHETYPES.ambitious;
  if (s.includes("low determination") || s.includes("spineless") || s.includes("low self-belief")) {
    return ARCHETYPES.low_determination;
  }
  if (s.includes("volatile") || s.includes("temperamental") || s.includes("unsporting") || s.includes("confrontational")) {
    return ARCHETYPES.volatile;
  }
  if (s.includes("balanced") || s.includes("fairly loyal") || s.includes("loyal") || s.includes("fairly sporting")) {
    return ARCHETYPES.balanced;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 1. Authentic FM Personality Classifier
// ---------------------------------------------------------------------------

export function classifyPersonality(p: DynamicsPlayer): PersonalityArchetype {
  // If hidden attributes are available (Bridge v6.0 live read), classify using authentic FM thresholds
  if (hasHiddenAttributes(p)) {
    const prof = p.professionalism;
    const det = p.determination;
    const amb = p.ambition;
    const loy = p.loyalty;
    const pres = p.pressure;
    const sport = p.sportsmanship;
    const temp = p.temperament;
    const cont = p.controversy;

    // Elite archetypes
    if (
      prof >= 15 &&
      det >= 14 &&
      amb >= 12 &&
      loy >= 15 &&
      pres >= 14 &&
      sport >= 15 &&
      temp >= 15
    ) {
      return ARCHETYPES.model_citizen;
    }

    if (prof >= 14 && det >= 14 && amb >= 14 && temp > 0 && temp <= 9) {
      return ARCHETYPES.perfectionist;
    }

    if (prof >= 19 && (temp === 0 || temp >= 10)) {
      return ARCHETYPES.model_professional;
    }

    if (prof >= 15 && det >= 15 && (sport === 0 || sport >= 5)) {
      return ARCHETYPES.resolute;
    }

    // Severe negative / risk archetypes
    if ((temp > 0 && temp <= 5) || cont >= 16) {
      return ARCHETYPES.volatile;
    }

    if (prof > 0 && prof <= 5) {
      return ARCHETYPES.casual;
    }

    if (amb >= 16 && loy > 0 && loy <= 4) {
      return ARCHETYPES.mercenary;
    }

    if (amb >= 15 && loy > 0 && loy <= 6) {
      return ARCHETYPES.fickle;
    }

    if (det > 0 && det <= 5) {
      return ARCHETYPES.low_determination;
    }

    // Good archetypes
    if (prof >= 16 || (prof >= 14 && (temp === 0 || temp >= 10) && cont <= 11)) {
      return ARCHETYPES.professional;
    }

    if (det >= 17 && (amb === 0 || amb >= 12)) {
      return ARCHETYPES.driven;
    }

    if (prof >= 11 && pres >= 15 && (temp === 0 || temp >= 10)) {
      return ARCHETYPES.spirited;
    }

    if (amb >= 16 && (prof === 0 || prof >= 10)) {
      return ARCHETYPES.ambitious;
    }
  }

  // Fallback to raw FM personality text if present
  const byText = classifyFromPersonalityText(p.personality);
  if (byText) return byText;

  return ARCHETYPES.balanced;
}

// ---------------------------------------------------------------------------
// 2. Toxic Influence Detector
// ---------------------------------------------------------------------------

export function detectToxicInfluences(players: DynamicsPlayer[]): ToxicInfluenceWarning[] {
  const warnings: ToxicInfluenceWarning[] = [];

  for (const p of players) {
    const archetype = classifyPersonality(p);
    const reasons: string[] = [];
    let riskScore = 0;

    const seniorOrInfluential = p.age >= 24 || isHighHierarchyPlayer(p);
    const influenceBoost = isHighHierarchyPlayer(p) ? 18 : p.age >= 25 ? 10 : 0;

    if (p.professionalism > 0 && p.professionalism <= 8) {
      reasons.push(`Chuyên nghiệp cực thấp (${p.professionalism}/20) — dễ kéo tụt thái độ tập luyện nhóm trẻ`);
      riskScore += p.professionalism <= 5 ? 38 : 28;
    }

    if (p.controversy >= 15) {
      reasons.push(`Tranh cãi rất cao (${p.controversy}/20) — dễ phát ngôn gây rối và kích động truyền thông`);
      riskScore += p.controversy >= 17 ? 36 : 26;
    }

    if (p.temperament > 0 && p.temperament <= 7) {
      reasons.push(`Tính khí nóng nảy (${p.temperament}/20) — dễ va chạm trong phòng thay đồ`);
      riskScore += p.temperament <= 4 ? 30 : 20;
    }

    if (p.isUnhappy) {
      reasons.push(
        p.happiness
          ? `Đang bất mãn (${p.happiness}) — lan tỏa tâm lý tiêu cực sang đồng đội`
          : "Đang bất mãn — có nguy cơ kéo nhóm xã hội phản đối HLV"
      );
      riskScore += 28;
    }

    if (archetype.tier === "risk" && reasons.length === 0) {
      reasons.push(`Tính cách rủi ro (${archetype.viLabel}) — không phù hợp làm gương cho cầu thủ trẻ`);
      riskScore += 24;
    }

    if (reasons.length === 0) continue;

    // Amplify risk when the player has senior dressing room authority
    if (seniorOrInfluential) {
      riskScore += influenceBoost;
      if (isHighHierarchyPlayer(p)) {
        reasons.push(`Có tiếng nói lớn trong phòng thay đồ (${p.hierarchyTier || "Trụ cột"}) — tốc độ lây lan cao`);
      }
    }

    const clampedRisk = Math.min(100, Math.round(riskScore));
    const severity: ToxicInfluenceWarning["severity"] =
      clampedRisk >= 68 ? "critical" : clampedRisk >= 44 ? "high" : "medium";

    let recommendation = "Loại khỏi mọi nhóm Mentoring để tránh ảnh hưởng xấu đến Wonderkid.";
    if (p.isUnhappy && seniorOrInfluential) {
      recommendation = "Ưu tiên xử lý bất mãn ngay hoặc cân nhắc thanh lý trước khi kéo bè phái chống đối.";
    } else if (p.professionalism > 0 && p.professionalism <= 8 && p.age <= 22) {
      recommendation = "Xếp vào nhóm Mentoring có Mentor Hình mẫu/Chuyên nghiệp 16+ để cải tạo tính cách.";
    } else if (p.controversy >= 15 || (p.temperament > 0 && p.temperament <= 7)) {
      recommendation = "Tuyệt đối không cho kèm trẻ; hạn chế trao băng đội trưởng hoặc vai trò thủ lĩnh.";
    }

    warnings.push({
      player: p,
      archetype,
      severity,
      riskScore: clampedRisk,
      reasons,
      recommendation,
    });
  }

  return warnings.sort((a, b) => b.riskScore - a.riskScore || b.player.age - a.player.age);
}

// ---------------------------------------------------------------------------
// 3. Optimal Mentoring 5-Star Algorithm
// ---------------------------------------------------------------------------

export function computeMentorScore(p: DynamicsPlayer): number {
  const hasHidden = hasHiddenAttributes(p);
  const archetype = classifyPersonality(p);
  const influence = getHierarchyWeight(p.hierarchyTier || p.squadInfluence || "", p.age, p.leadership);

  if (!hasHidden) {
    // Fallback mode (e.g. Bridge v5.3.0 without hidden attrs): use age, CA, morale, and happiness
    const ageScore = Math.min(35, Math.max(0, (p.age - 22) * 5));
    const caScore = Math.min(35, Math.round((p.ca / 180) * 35));
    const moraleScore = Math.round((normalizeMoralePct(p.morale) / 100) * 20);
    const happyBonus = p.isUnhappy ? -25 : 10;
    return Math.max(0, Math.min(100, Math.round(ageScore + caScore + moraleScore + happyBonus)));
  }

  const profPart = (p.professionalism / 20) * 38;
  const detPart = (p.determination / 20) * 22;
  const presPart = (p.pressure / 20) * 14;
  const contPenalty = Math.max(0, p.controversy - 8) * 2.5;
  const tempPart = ((p.temperament || 10) / 20) * 8;
  const influencePart = influence * 12;
  const archetypePart = (archetype.mentorFit / 100) * 6;
  const unhappyPenalty = p.isUnhappy ? 18 : 0;

  return Math.max(
    0,
    Math.min(
      100,
      Math.round(profPart + detPart + presPart + tempPart + influencePart + archetypePart - contPenalty - unhappyPenalty)
    )
  );
}

function roundToHalfStar(raw: number): number {
  const clamped = Math.max(1, Math.min(5, raw));
  return Math.round(clamped * 2) / 2;
}

export function computeOptimalMentoringGroups(players: DynamicsPlayer[]): OptimalMentoringGroup[] {
  if (!players || players.length < 2) return [];

  const anyHidden = players.some(hasHiddenAttributes);
  const toxicSet = new Set(
    detectToxicInfluences(players)
      .filter((w) => w.severity === "critical" || w.player.controversy >= 15 || (w.player.professionalism > 0 && w.player.professionalism <= 8))
      .map((w) => w.player.refKey)
  );

  // Step 1: Identify eligible Mentors
  const mentorCandidates: OptimalMentoringMentor[] = [];
  for (const p of players) {
    if (toxicSet.has(p.refKey)) continue;
    const isSenior = p.age >= 24 || isHighHierarchyPlayer(p);
    if (!isSenior) continue;

    if (anyHidden) {
      if (p.professionalism < 14 || p.determination < 13 || p.controversy > 10) {
        continue;
      }
    } else {
      if (p.age < 25 || p.isUnhappy) continue;
    }

    const archetype = classifyPersonality(p);
    if (archetype.tier === "risk") continue;

    const mentorScore = computeMentorScore(p);
    const influenceWeight = getHierarchyWeight(p.hierarchyTier || p.squadInfluence || "", p.age, p.leadership);
    const reasons: string[] = [];
    if (anyHidden) {
      if (p.professionalism >= 17) reasons.push(`Chuyên nghiệp ưu tú (${p.professionalism})`);
      else reasons.push(`Chuyên nghiệp cao (${p.professionalism})`);
      if (p.determination >= 16) reasons.push(`Quyết tâm thép (${p.determination})`);
      if (p.pressure >= 15) reasons.push(`Chịu áp lực tốt (${p.pressure})`);
      if (p.controversy <= 6) reasons.push("Ít tranh cãi");
    } else {
      reasons.push(`Kinh nghiệm ${p.age} tuổi`);
      if (p.ca >= 145) reasons.push(`Đẳng cấp CA ${p.ca}`);
      reasons.push("Tinh thần ổn định");
    }

    mentorCandidates.push({
      player: p,
      archetype,
      mentorScore,
      influenceWeight,
      reasons,
    });
  }

  mentorCandidates.sort((a, b) => b.mentorScore - a.mentorScore || b.influenceWeight - a.influenceWeight);
  if (mentorCandidates.length === 0) return [];

  const mentorRefSet = new Set(mentorCandidates.map((m) => m.player.refKey));

  // Step 2: Identify eligible Wonderkid / Youth Mentees
  const menteeCandidates: Array<{
    player: DynamicsPlayer;
    archetype: PersonalityArchetype;
    potentialGap: number;
    priorityScore: number;
  }> = [];

  for (const p of players) {
    if (mentorRefSet.has(p.refKey)) continue;
    if (p.age <= 0 || p.age > 22) continue;

    const gap = Math.max(0, p.pa - p.ca);
    const isHighPotential = p.pa >= 135 || gap >= 10 || (p.pa === 0 && p.age <= 21);
    if (!isHighPotential) continue;

    const archetype = classifyPersonality(p);
    const traitDeficit = anyHidden
      ? Math.max(0, 16 - p.professionalism) * 2.2 + Math.max(0, 15 - p.determination) * 1.4 + Math.max(0, 14 - p.pressure)
      : 15;
    const priorityScore = Math.round(
      (p.pa > 0 ? p.pa * 0.45 : 65) + gap * 1.2 + Math.max(0, 22 - p.age) * 3.5 + traitDeficit
    );

    menteeCandidates.push({
      player: p,
      archetype,
      potentialGap: gap,
      priorityScore,
    });
  }

  menteeCandidates.sort((a, b) => b.priorityScore - a.priorityScore || b.player.pa - a.player.pa);
  if (menteeCandidates.length === 0) return [];

  // Step 3: Build unit-matched & social-group-aligned optimal groups (3-4 players per group)
  const units: MentoringUnit[] = ["ATT_MID", "DEF", "GK"];
  const usedMentors = new Set<string>();
  const usedMentees = new Set<string>();
  const groups: OptimalMentoringGroup[] = [];

  const createGroup = (
    unit: MentoringUnit,
    groupMentors: OptimalMentoringMentor[],
    rawMentees: typeof menteeCandidates,
    groupIndex: number
  ): OptimalMentoringGroup => {
    const avgProf =
      groupMentors.reduce((acc, m) => acc + m.player.professionalism, 0) / groupMentors.length;
    const avgDet =
      groupMentors.reduce((acc, m) => acc + m.player.determination, 0) / groupMentors.length;
    const avgPres =
      groupMentors.reduce((acc, m) => acc + m.player.pressure, 0) / groupMentors.length;
    const avgCont =
      groupMentors.reduce((acc, m) => acc + m.player.controversy, 0) / groupMentors.length;
    const avgInfluence =
      groupMentors.reduce((acc, m) => acc + m.influenceWeight, 0) / groupMentors.length;

    const allMembers = [...groupMentors.map((m) => m.player), ...rawMentees.map((m) => m.player)];
    const sgCounts = new Map<string, number>();
    for (const mem of allMembers) {
      const sg = (mem.socialGroup || "").trim();
      if (!sg) continue;
      sgCounts.set(sg, (sgCounts.get(sg) || 0) + 1);
    }
    let sharedSocialGroup: string | null = null;
    let bestSgCount = 0;
    for (const [sg, cnt] of sgCounts.entries()) {
      if (cnt > bestSgCount && cnt >= 2) {
        bestSgCount = cnt;
        sharedSocialGroup = sg;
      }
    }

    const socialMultiplier = sharedSocialGroup ? 1.15 : 1.0;
    const effRate = Math.min(0.55, 0.28 + avgInfluence * 0.22) * socialMultiplier;

    const mentees: OptimalMentoringMentee[] = rawMentees.map((mc) => {
      if (!anyHidden) {
        return {
          ...mc,
          expectedGains: {
            professionalism: 2,
            determination: 2,
            pressure: 1,
            controversy: 0,
          },
        };
      }
      const dProf = Math.max(0, Math.round((avgProf - mc.player.professionalism) * effRate));
      const dDet = Math.max(0, Math.round((avgDet - mc.player.determination) * effRate));
      const dPres = Math.max(0, Math.round((avgPres - mc.player.pressure) * (effRate * 0.85)));
      const dCont =
        mc.player.controversy > avgCont + 2
          ? -Math.max(1, Math.round((mc.player.controversy - avgCont) * 0.3))
          : 0;
      return {
        ...mc,
        expectedGains: {
          professionalism: dProf,
          determination: dDet,
          pressure: dPres,
          controversy: dCont,
        },
      };
    });

    const summaryGains = {
      professionalism: Math.max(...mentees.map((m) => m.expectedGains.professionalism), 0),
      determination: Math.max(...mentees.map((m) => m.expectedGains.determination), 0),
      pressure: Math.max(...mentees.map((m) => m.expectedGains.pressure), 0),
      controversy: Math.min(...mentees.map((m) => m.expectedGains.controversy), 0),
    };

    const avgMentorScore =
      groupMentors.reduce((acc, m) => acc + m.mentorScore, 0) / groupMentors.length;
    const sameUnitRatio =
      allMembers.filter((p) => classifyMentoringUnit(p.position) === unit).length / allMembers.length;
    const socialSynergyRatio = sharedSocialGroup ? bestSgCount / allMembers.length : 0.35;
    const sizeBonus = allMembers.length >= 3 && allMembers.length <= 4 ? 10 : 4;
    const gainBonus = anyHidden
      ? Math.min(12, (summaryGains.professionalism + summaryGains.determination + summaryGains.pressure) * 2)
      : 8;

    const compatibilityScore = Math.max(
      35,
      Math.min(
        100,
        Math.round(avgMentorScore * 0.56 + sameUnitRatio * 18 + socialSynergyRatio * 12 + sizeBonus + gainBonus * 0.5)
      )
    );

    const stars = roundToHalfStar(1 + (compatibilityScore / 100) * 4);

    const rationale: string[] = [];
    rationale.push(`Cùng tuyến tập luyện ${getMentoringUnitLabel(unit)} giúp tối đa hiệu suất truyền đạt tính cách.`);
    if (sharedSocialGroup) {
      rationale.push(`Đồng bộ Nhóm xã hội "${sharedSocialGroup}" (${bestSgCount}/${allMembers.length} cầu thủ) — tăng tốc độ đồng hóa.`);
    }
    if (anyHidden && avgProf >= 16) {
      rationale.push(`Mentor sở hữu Chuyên nghiệp TB ${avgProf.toFixed(1)} & Quyết tâm ${avgDet.toFixed(1)} — cực tốt để kéo Wonderkid chạm trần PA.`);
    } else if (!anyHidden) {
      rationale.push("Gợi ý ghép theo tuyến, độ tuổi & đẳng cấp từ dữ liệu Đội hình hiện tại (nâng Bridge v6.0 để mở full chỉ số ẩn).");
    }

    return {
      id: `opt_${unit.toLowerCase()}_${groupIndex}`,
      name: `Nhóm ${getMentoringUnitLabel(unit)} #${groupIndex}`,
      unit,
      unitLabel: getMentoringUnitLabel(unit),
      stars,
      compatibilityScore,
      sharedSocialGroup,
      mentors: groupMentors,
      mentees,
      summaryGains,
      rationale,
    };
  };

  for (const unit of units) {
    let unitIdx = 1;
    while (true) {
      const unitMentors = mentorCandidates.filter(
        (m) => !usedMentors.has(m.player.refKey) && classifyMentoringUnit(m.player.position) === unit
      );
      const unitMentees = menteeCandidates.filter(
        (m) => !usedMentees.has(m.player.refKey) && classifyMentoringUnit(m.player.position) === unit
      );

      if (unitMentors.length === 0 || unitMentees.length === 0) break;

      const leadMentor = unitMentors[0];
      const leadSg = (leadMentor.player.socialGroup || "").trim().toLowerCase();

      // Prefer mentees who actually benefit from leadMentor AND share social group
      const scoredMentees = unitMentees
        .filter((mc) => {
          if (!anyHidden) return true;
          return (
            mc.player.professionalism < leadMentor.player.professionalism ||
            mc.player.determination < leadMentor.player.determination ||
            mc.player.pressure < leadMentor.player.pressure ||
            mc.player.controversy > leadMentor.player.controversy + 2
          );
        })
        .sort((a, b) => {
          const aSgMatch = leadSg && (a.player.socialGroup || "").trim().toLowerCase() === leadSg ? 20 : 0;
          const bSgMatch = leadSg && (b.player.socialGroup || "").trim().toLowerCase() === leadSg ? 20 : 0;
          return b.priorityScore + bSgMatch - (a.priorityScore + aSgMatch);
        });

      if (scoredMentees.length === 0) {
        // Lead mentor has nothing left to teach remaining mentees in this unit
        usedMentors.add(leadMentor.player.refKey);
        continue;
      }

      // Optimal FM group size: 3-4 players (1-2 elite Mentors + 2-3 Wonderkid Mentees)
      const pickedMentors: OptimalMentoringMentor[] = [leadMentor];
      const maxMentees = unit === "GK" ? 2 : 3;
      const pickedMentees = scoredMentees.slice(0, Math.min(maxMentees, scoredMentees.length));

      // Add a second mentor if we have surplus mentors and total size stays <= 4
      if (unitMentors.length >= 2 && pickedMentees.length <= 2) {
        const secondMentor =
          unitMentors.slice(1).find(
            (m) => leadSg && (m.player.socialGroup || "").trim().toLowerCase() === leadSg
          ) || unitMentors[1];
        if (secondMentor && pickedMentors.length + pickedMentees.length < 4) {
          pickedMentors.push(secondMentor);
        }
      }

      // Ensure FM minimum 3 players for outfield when possible (allow 2 for GK since squads have 2-3 GKs)
      if (unit !== "GK" && pickedMentors.length + pickedMentees.length < 3) {
        break;
      }

      for (const m of pickedMentors) usedMentors.add(m.player.refKey);
      for (const mc of pickedMentees) usedMentees.add(mc.player.refKey);

      groups.push(createGroup(unit, pickedMentors, pickedMentees, unitIdx++));
    }
  }

  // Step 4: Cross-unit salvage group if high-PA wonderkids & elite mentors remain unused
  const leftoverMentors = mentorCandidates.filter(
    (m) => !usedMentors.has(m.player.refKey) && classifyMentoringUnit(m.player.position) !== "GK"
  );
  const leftoverMentees = menteeCandidates.filter(
    (m) => !usedMentees.has(m.player.refKey) && classifyMentoringUnit(m.player.position) !== "GK"
  );

  if (leftoverMentors.length > 0 && leftoverMentees.length >= 2) {
    const pickedMentors = leftoverMentors.slice(0, 1);
    const pickedMentees = leftoverMentees.slice(0, Math.min(3, leftoverMentees.length));
    const dominantUnit = classifyMentoringUnit(pickedMentors[0].player.position);
    groups.push(createGroup(dominantUnit, pickedMentors, pickedMentees, groups.length + 1));
  }

  return groups.sort((a, b) => b.stars - a.stars || b.compatibilityScore - a.compatibilityScore);
}

// ---------------------------------------------------------------------------
// 4. Fallback Dynamics Builder (Works Live on Bridge v5.3.0 Squad + Audit!)
// ---------------------------------------------------------------------------

export function buildFallbackDynamicsFromSquad(
  squad: SquadPlayer[],
  auditPlayers: ClubAuditPlayer[],
  clubName: string,
  gameDate: string
): DynamicsResponse {
  const auditByRef = new Map<string, ClubAuditPlayer>();
  const auditByUid = new Map<number, ClubAuditPlayer>();
  for (const ap of auditPlayers || []) {
    if (ap.refKey) auditByRef.set(ap.refKey, ap);
    if (ap.uid > 0) auditByUid.set(ap.uid, ap);
  }

  const players: DynamicsPlayer[] = [];
  const coreMembers: string[] = [];
  const secondaryMembers: string[] = [];
  const youthMembers: string[] = [];
  const promises: DynamicsPromise[] = [];

  const sortedByCa = [...(squad || [])].sort((a, b) => (b.ca || 0) - (a.ca || 0));
  const topCaThreshold = sortedByCa.length >= 8 ? sortedByCa[Math.min(7, sortedByCa.length - 1)].ca || 130 : 130;

  for (const sp of squad || []) {
    const ap = auditByRef.get(sp.refKey) || (sp.uid > 0 ? auditByUid.get(sp.uid) : undefined);
    const age = ap?.age ?? sp.age ?? 0;
    const morale = ap?.morale ?? sp.morale ?? 0;
    const moralePct = normalizeMoralePct(morale);
    const isUnhappy = Boolean(ap?.unhappy) || (moralePct > 0 && moralePct <= 30);
    const happiness = ap?.moraleText || sp.moraleText || (isUnhappy ? "Bất mãn" : moralePct >= 75 ? "Hưng phấn" : "Ổn định");
    const ca = ap?.ca ?? sp.ca ?? 0;
    const pa = ap?.pa ?? sp.pa ?? 0;

    let socialGroup = "Nhóm Kế cận";
    let hierarchyTier = "Cầu thủ đội một";
    if (age >= 26 && ca >= topCaThreshold) {
      socialGroup = "Nhóm Trụ cột (Core)";
      hierarchyTier = "Thủ lĩnh phòng thay đồ";
      coreMembers.push(sp.name);
    } else if (age > 0 && age <= 21) {
      socialGroup = "Nhóm Tài năng trẻ";
      hierarchyTier = "Cầu thủ trẻ";
      youthMembers.push(sp.name);
    } else {
      socialGroup = "Nhóm Kế cận (Secondary)";
      hierarchyTier = age >= 24 ? "Có tiếng nói" : "Thành viên đội một";
      secondaryMembers.push(sp.name);
    }

    players.push({
      refKey: sp.refKey,
      uid: sp.uid,
      name: sp.name,
      age,
      position: sp.position || ap?.position || "",
      ca,
      pa,
      morale,
      isUnhappy,
      happiness,
      personality: "",
      socialGroup,
      hierarchyTier,
      trainingRating: 0,
      leadership: 0,
      determination: 0,
      professionalism: 0,
      ambition: 0,
      loyalty: 0,
      pressure: 0,
      sportsmanship: 0,
      temperament: 0,
      controversy: 0,
      isEstimated: true,
    });

    // Surface urgent contract / departure risks from Club Audit so Promises tab is immediately actionable
    if (ap && (ap.willLeave || (ap.contractMonthsLeft >= 0 && ap.contractMonthsLeft <= 6))) {
      const daysLeft = Math.max(0, ap.contractMonthsLeft * 30);
      promises.push({
        id: `audit_contract_${sp.uid || sp.refKey}`,
        playerName: sp.name,
        playerRefKey: sp.refKey,
        title: ap.willLeave
          ? "Cảnh báo rời CLB tự do cuối hợp đồng"
          : `Hợp đồng sắp đáo hạn (còn ${ap.contractMonthsLeft} tháng)`,
        status: ap.willLeave ? "Có nguy cơ mất trắng" : "Cần đàm phán gia hạn",
        dueDate: ap.contractExpiry || "",
        daysLeft,
        risk: ap.willLeave || ap.contractMonthsLeft <= 3 ? "critical" : "warning",
      });
    } else if (isUnhappy) {
      promises.push({
        id: `audit_unhappy_${sp.uid || sp.refKey}`,
        playerName: sp.name,
        playerRefKey: sp.refKey,
        title: "Bất mãn trong phòng thay đồ cần xử lý",
        status: happiness || "Đang bất mãn",
        dueDate: "",
        daysLeft: 14,
        risk: "critical",
      });
    }
  }

  const moraleValues = players.map((p) => normalizeMoralePct(p.morale)).filter((m) => m > 0);
  const avgMorale = moraleValues.length > 0
    ? moraleValues.reduce((a, b) => a + b, 0) / moraleValues.length
    : 68;
  const unhappyCount = players.filter((p) => p.isUnhappy).length;
  const happyRatio = players.length > 0 ? (players.length - unhappyCount) / players.length : 1;

  const atmosphere = Math.max(15, Math.min(98, Math.round(avgMorale - unhappyCount * 4)));
  const cohesion = Math.max(25, Math.min(95, Math.round(58 + happyRatio * 24 + (coreMembers.length >= 4 ? 8 : 0))));
  const managerSupport = Math.max(20, Math.min(98, Math.round(avgMorale * 0.65 + happyRatio * 32)));
  const avgCa = players.length > 0 ? players.reduce((acc, p) => acc + p.ca, 0) / players.length : 120;
  const boardConfidence = Math.max(35, Math.min(95, Math.round(52 + (avgCa / 180) * 28 + happyRatio * 12)));
  const supporterConfidence = Math.max(30, Math.min(96, Math.round((atmosphere * 0.55 + boardConfidence * 0.45))));

  const socialGroups: SocialGroupInfo[] = [];
  if (coreMembers.length > 0) {
    socialGroups.push({
      name: "Nhóm Trụ cột (Core)",
      type: "core",
      memberCount: coreMembers.length,
      members: coreMembers,
    });
  }
  if (secondaryMembers.length > 0) {
    socialGroups.push({
      name: "Nhóm Kế cận (Secondary)",
      type: "secondary",
      memberCount: secondaryMembers.length,
      members: secondaryMembers,
    });
  }
  if (youthMembers.length > 0) {
    socialGroups.push({
      name: "Nhóm Tài năng trẻ",
      type: "other",
      memberCount: youthMembers.length,
      members: youthMembers,
    });
  }

  return {
    ok: true,
    clubName: clubName || "CLB hiện tại",
    gameDate: gameDate || "",
    metrics: {
      atmosphere,
      cohesion,
      managerSupport,
      boardConfidence,
      supporterConfidence,
    },
    promises,
    socialGroups,
    mentoringGroups: [],
    boardObjectives: [],
    players,
    isFallback: true,
  };
}
