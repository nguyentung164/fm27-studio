// ---------------------------------------------------------------------------
// FM27 Training, Individual Focus & Mentoring Studio Pro — Types & Pure Logic
// ---------------------------------------------------------------------------

export type TrainingPerformanceTier = "praise" | "good" | "normal" | "warn";

export type MentoringFlag =
  | "model_mentor"
  | "solid_mentor"
  | "mentee_prospect"
  | "neutral"
  | "toxic_warning";

export interface TrainingProSummary {
  avgRating: number;
  statusText: string;
  monthlyText: string;
  lastWeekTemplate: string;
  lastWeekCategory: string;
  improvedCount: number;
  regressedCount: number;
  notableDevelopments?: string;
  praiseCount: number;
  warnCount: number;
}

export interface TrainingCalendarDay {
  dayOfWeek: string;
  dayOfMonth?: string;
  label: string;
  isCurrent: boolean;
  hasPassed: boolean;
  intensity: number;
}

export interface TrainingCalendarInfo {
  title: string;
  humanControlled: boolean;
  scheduleName: string;
  scheduleCategory: string;
  scheduleDescription: string;
  weekStartDate: string;
  weekOverrideText: string;
  canEdit: boolean;
  canReset: boolean;
  intensityAverage: number;
  impactAverage: number;
  daysOverviewText: string;
  days: TrainingCalendarDay[];
}

export interface TrainingUnitSummary {
  id: string;
  name: string;
  type: string;
  involvement: string;
  nextWeekInvolvement: string;
  topAttributes: string[];
  nextWeekTopAttributes: string[];
}

export interface MentoringMemberItem {
  refKey: string;
  uid: number;
  name: string;
  age: number;
  position: string;
  ca: number;
  pa: number;
  determination: number;
  leadership: number;
  professionalism: number;
  ambition: number;
  loyalty: number;
  pressure: number;
  sportsmanship: number;
  temperament: number;
  adaptability: number;
  controversy: number;
  personality: string;
  hierarchyTier: string;
  mentoringEffect: string;
  mentoringScore: number;
  mentoringFlag: MentoringFlag | string;
}

export interface MentoringSuggestedPlayer {
  refKey: string;
  uid: number;
  name: string;
  age: number;
  position: string;
  professionalism?: number;
  determination?: number;
}

export interface MentoringGroupItem {
  refKey: string;
  uid: number;
  name: string;
  isValid: boolean;
  count: number;
  maxCount: number;
  canAutoSelect: boolean;
  members: MentoringMemberItem[];
  suggestedPlayers: MentoringSuggestedPlayer[];
}

export interface TrainingProPlayer {
  refKey: string;
  uid: number;
  name: string;
  age: number;
  position: string;
  isGoalkeeper: boolean;
  trainingRating: number;
  performanceTier: TrainingPerformanceTier | string;
  happinessTraining: string;
  matchLoad: string;
  mentoringEffect: string;
  injuryPreventingTraining: boolean;
  personality: string;
  socialGroup: string;
  hierarchyTier: string;
  ca: number;
  pa: number;
  morale: number;
  condition: number;
  sharpness: number;
  fatigue: number;
  leftFoot: number;
  rightFoot: number;
  determination: number;
  leadership: number;
  professionalism: number;
  ambition: number;
  loyalty: number;
  pressure: number;
  sportsmanship: number;
  temperament: number;
  adaptability: number;
  controversy: number;
  consistency: number;
  importantMatches: number;
  mentoringScore: number;
  mentoringFlag: MentoringFlag | string;
  ramEnriched: boolean;
}

export interface TrainingProResponse {
  ok: boolean;
  ramTurbo?: boolean;
  elapsedMs?: number;
  clubName?: string;
  facilities?: string;
  summary: TrainingProSummary;
  calendar?: TrainingCalendarInfo;
  units: TrainingUnitSummary[];
  mentoringGroups: MentoringGroupItem[];
  players: TrainingProPlayer[];
  error?: string;
}

export interface PraiseWarnPartitionOptions {
  praiseThreshold?: number;
  warnThreshold?: number;
  excludeInjured?: boolean;
}

export interface PraiseWarnPartition {
  praiseThreshold: number;
  warnThreshold: number;
  praise: TrainingProPlayer[];
  good: TrainingProPlayer[];
  normal: TrainingProPlayer[];
  warn: TrainingProPlayer[];
  unrated: TrainingProPlayer[];
  praiseRefKeys: string[];
  warnRefKeys: string[];
  avgRating: number;
}

export interface PersonalityArchetypeBadge {
  code: string;
  label: string;
  tone: "elite" | "good" | "neutral" | "toxic";
  shortNote: string;
}

export interface MentorQualityResult {
  score: number;
  flag: MentoringFlag;
  isToxic: boolean;
  toxicReasons: string[];
}

export interface ToxicMentorAlert {
  refKey: string;
  uid: number;
  name: string;
  age: number;
  position: string;
  professionalism: number;
  ambition: number;
  temperament: number;
  controversy: number;
  groupName?: string;
  reasons: string[];
  severity: "critical" | "warning";
}

export interface DeterminationDragWarning {
  mentorName: string;
  mentorDetermination: number;
  menteeName: string;
  menteeDetermination: number;
  gap: number;
}

export interface MentoringGroupHealthReport {
  group: MentoringGroupItem;
  status: "optimal" | "warning" | "danger";
  healthScore: number;
  avgProfessionalism: number;
  avgDetermination: number;
  avgAmbition: number;
  avgPressure: number;
  mentors: MentoringMemberItem[];
  mentees: MentoringMemberItem[];
  peers: MentoringMemberItem[];
  toxicMentors: ToxicMentorAlert[];
  determinationDrags: DeterminationDragWarning[];
  advice: string[];
}

export interface MentoringPairingRecommendation {
  id: string;
  unit: "GK" | "DEF" | "MID" | "ATT";
  unitLabel: string;
  mentors: TrainingProPlayer[];
  mentees: TrainingProPlayer[];
  compatibilityScore: number;
  avgMentorProfessionalism: number;
  avgMentorDetermination: number;
  expectedProGain: number;
  expectedDetGain: number;
  rationale: string[];
}

export interface MentoringHealthAnalysis {
  groups: MentoringGroupHealthReport[];
  optimalCount: number;
  warningCount: number;
  dangerCount: number;
  toxicAlertsInGroups: ToxicMentorAlert[];
  toxicSquadVeterans: ToxicMentorAlert[];
  unassignedCount: number;
  recommendations: MentoringPairingRecommendation[];
}

export interface WeakFootInsight {
  weakFoot: "left" | "right" | "both_strong";
  weakScore: number;
  strongScore: number;
  shouldTrain: boolean;
  label: string;
}

export type TrainingPlayerSortKey =
  | "rating_desc"
  | "rating_asc"
  | "ca_desc"
  | "ca_asc"
  | "headroom_desc"
  | "headroom_asc"
  | "pro_desc"
  | "pro_asc"
  | "det_desc"
  | "det_asc"
  | "condition_asc"
  | "condition_desc"
  | "age_asc"
  | "age_desc"
  | "name_asc"
  | "name_desc";

export interface TrainingPlayerFilterState {
  query: string;
  tier: "all" | TrainingPerformanceTier | "unrated";
  weakFootOnly?: boolean;
  toxicOnly?: boolean;
  sortBy: TrainingPlayerSortKey;
  praiseThreshold?: number;
  warnThreshold?: number;
}

export const DEFAULT_PRAISE_THRESHOLD = 8.0;
export const DEFAULT_WARN_THRESHOLD = 6.5;

// ---------------------------------------------------------------------------
// Core Pure Helpers
// ---------------------------------------------------------------------------

function clampAttr20(v: number | undefined | null): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return 0;
  return Math.min(20, Math.round(v));
}

export function normalizeConditionPct(raw: number | undefined | null): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return 0;
  const pct = raw > 100 ? Math.round(raw / 100) : Math.round(raw);
  return Math.max(0, Math.min(100, pct));
}

export function classifyTrainingRating(
  rating: number,
  praiseThreshold = DEFAULT_PRAISE_THRESHOLD,
  warnThreshold = DEFAULT_WARN_THRESHOLD
): TrainingPerformanceTier {
  if (typeof rating !== "number" || !Number.isFinite(rating)) return "normal";
  if (rating >= praiseThreshold) return "praise";
  if (rating <= warnThreshold) return "warn";
  if (rating >= 7.25) return "good";
  return "normal";
}

export function computeMentorQualityScore(p: {
  age: number;
  determination: number;
  professionalism: number;
  ambition: number;
  pressure: number;
  sportsmanship: number;
  temperament: number;
}): MentorQualityResult {
  const det = clampAttr20(p.determination);
  const pro = clampAttr20(p.professionalism);
  const amb = clampAttr20(p.ambition);
  const pre = clampAttr20(p.pressure);
  const spo = clampAttr20(p.sportsmanship);
  const tem = clampAttr20(p.temperament);

  let weighted =
    (pro / 20) * 35 +
    (det / 20) * 20 +
    (amb / 20) * 15 +
    (pre / 20) * 12 +
    (tem / 20) * 10 +
    (spo / 20) * 8;

  if (p.age >= 28) weighted += 8;
  else if (p.age >= 24) weighted += 5;
  else if (p.age > 0 && p.age < 22) weighted -= 15;

  const score = Math.max(0, Math.min(100, Math.round(weighted)));

  const toxicReasons: string[] = [];
  const hasPersonalityData = pro > 0 || amb > 0 || tem > 0 || det > 0;
  if (hasPersonalityData) {
    if (pro > 0 && pro < 8) toxicReasons.push(`Chuyên nghiệp thấp (${pro}/20)`);
    if (amb > 0 && amb < 7) toxicReasons.push(`Tham vọng thấp (${amb}/20)`);
    if (tem > 0 && tem < 7) toxicReasons.push(`Khí chất nóng nảy (${tem}/20)`);
  }

  if (toxicReasons.length > 0) {
    return { score, flag: "toxic_warning", isToxic: true, toxicReasons };
  }
  if (p.age >= 24 && pro >= 14 && det >= 13 && pre >= 11 && score >= 72) {
    return { score, flag: "model_mentor", isToxic: false, toxicReasons: [] };
  }
  if (p.age > 0 && p.age <= 21) {
    return { score, flag: "mentee_prospect", isToxic: false, toxicReasons: [] };
  }
  if (score >= 60) {
    return { score, flag: "solid_mentor", isToxic: false, toxicReasons: [] };
  }
  return { score, flag: "neutral", isToxic: false, toxicReasons: [] };
}

export function getPersonalityArchetypeLabel(p: {
  professionalism: number;
  ambition: number;
  determination: number;
  pressure: number;
  sportsmanship: number;
  temperament: number;
  loyalty?: number;
  controversy?: number;
  age?: number;
}): PersonalityArchetypeBadge {
  const pro = clampAttr20(p.professionalism);
  const amb = clampAttr20(p.ambition);
  const det = clampAttr20(p.determination);
  const pre = clampAttr20(p.pressure);
  const spo = clampAttr20(p.sportsmanship);
  const tem = clampAttr20(p.temperament);
  const con = clampAttr20(p.controversy);

  const hasData = pro > 0 || amb > 0 || det > 0 || tem > 0;
  if (!hasData) {
    return {
      code: "unknown",
      label: "Chưa đọc RAM",
      tone: "neutral",
      shortNote: "Chưa có chỉ số tính cách ẩn từ RAM",
    };
  }

  if ((pro > 0 && pro < 8) || (amb > 0 && amb < 7) || (tem > 0 && tem < 7)) {
    const issues: string[] = [];
    if (pro > 0 && pro < 8) issues.push(`Pro ${pro}`);
    if (amb > 0 && amb < 7) issues.push(`Amb ${amb}`);
    if (tem > 0 && tem < 7) issues.push(`Tem ${tem}`);
    return {
      code: "toxic_warning",
      label: "Cảnh báo tính cách",
      tone: "toxic",
      shortNote: `Rủi ro lây lan tính cách xấu (${issues.join(", ")})`,
    };
  }

  if (pro >= 18 && det >= 15 && amb >= 14 && pre >= 14 && spo >= 14 && tem >= 14) {
    return {
      code: "model_citizen",
      label: "Công dân mẫu mực",
      tone: "elite",
      shortNote: "Tất cả chỉ số ẩn tinh thần đều ở đẳng cấp cao nhất",
    };
  }

  if (pro >= 18 || (pro >= 16 && det >= 15 && pre >= 13)) {
    return {
      code: "model_professional",
      label: "Hình mẫu chuyên nghiệp",
      tone: "elite",
      shortNote: "Phát triển tập luyện tối đa và kèm cặp đàn em lý tưởng",
    };
  }

  if (pro >= 15 && det >= 14) {
    return {
      code: "resolute_professional",
      label: "Chuyên nghiệp & Kiên định",
      tone: "elite",
      shortNote: "Rất ổn định trên sân tập, phù hợp làm đàn anh Mentoring",
    };
  }

  if (pro >= 14) {
    return {
      code: "professional",
      label: "Chuyên nghiệp",
      tone: "good",
      shortNote: "Thái độ tập luyện tốt, tăng trưởng chỉ số đều",
    };
  }

  if (det >= 16 && amb >= 14) {
    return {
      code: "driven",
      label: "Kiên định & Tham vọng",
      tone: "good",
      shortNote: "Khát khao tiến bộ mạnh mẽ, cần thêm sự chuyên nghiệp",
    };
  }

  if (det >= 15) {
    return {
      code: "determined",
      label: "Quyết tâm cao",
      tone: "good",
      shortNote: "Ý chí bền bỉ, khó bị tụt tinh thần khi tập nặng",
    };
  }

  if (con >= 15) {
    return {
      code: "controversial",
      label: "Dễ gây tranh cãi",
      tone: "toxic",
      shortNote: `Controversy cao (${con}/20), hạn chế giao vai trò đàn anh`,
    };
  }

  return {
    code: "balanced",
    label: "Cân bằng",
    tone: "neutral",
    shortNote: "Tính cách trung tính, có thể cải thiện qua Mentoring",
  };
}

export function partitionPraiseWarnCandidates(
  players: TrainingProPlayer[],
  options?: PraiseWarnPartitionOptions
): PraiseWarnPartition {
  const praiseThreshold =
    typeof options?.praiseThreshold === "number" && Number.isFinite(options.praiseThreshold)
      ? options.praiseThreshold
      : DEFAULT_PRAISE_THRESHOLD;
  const warnThreshold =
    typeof options?.warnThreshold === "number" && Number.isFinite(options.warnThreshold)
      ? options.warnThreshold
      : DEFAULT_WARN_THRESHOLD;
  const excludeInjured = options?.excludeInjured ?? false;

  const praise: TrainingProPlayer[] = [];
  const good: TrainingProPlayer[] = [];
  const normal: TrainingProPlayer[] = [];
  const warn: TrainingProPlayer[] = [];
  const unrated: TrainingProPlayer[] = [];

  let sum = 0;
  let ratedCount = 0;

  for (const p of players) {
    if (excludeInjured && p.injuryPreventingTraining) {
      unrated.push(p);
      continue;
    }

    const r = typeof p.trainingRating === "number" && Number.isFinite(p.trainingRating) ? p.trainingRating : 0;
    if (r <= 0) {
      unrated.push(p);
      continue;
    }

    sum += r;
    ratedCount++;

    if (r >= praiseThreshold) {
      praise.push(p);
    } else if (r <= warnThreshold) {
      warn.push(p);
    } else if (r >= 7.25) {
      good.push(p);
    } else {
      normal.push(p);
    }
  }

  praise.sort((a, b) => b.trainingRating - a.trainingRating || a.name.localeCompare(b.name));
  good.sort((a, b) => b.trainingRating - a.trainingRating || a.name.localeCompare(b.name));
  normal.sort((a, b) => b.trainingRating - a.trainingRating || a.name.localeCompare(b.name));
  warn.sort((a, b) => a.trainingRating - b.trainingRating || a.name.localeCompare(b.name));

  return {
    praiseThreshold,
    warnThreshold,
    praise,
    good,
    normal,
    warn,
    unrated,
    praiseRefKeys: praise.map((p) => p.refKey).filter(Boolean),
    warnRefKeys: warn.map((p) => p.refKey).filter(Boolean),
    avgRating: ratedCount > 0 ? Math.round((sum / ratedCount) * 100) / 100 : 0,
  };
}

// ---------------------------------------------------------------------------
// Mentoring Group Health & Ideal Pairing Optimizer
// ---------------------------------------------------------------------------

function inferPlayerUnit(position: string, isGoalkeeper?: boolean): "GK" | "DEF" | "MID" | "ATT" {
  const pos = (position || "").toUpperCase();
  if (isGoalkeeper || pos === "GK" || pos.includes("GK") || pos.includes("THỦ MÔN")) {
    return "GK";
  }
  if (/\b(ST|AMC|AML|AMR|AM|CF|WF)\b/.test(pos) || pos.includes("TIỀN ĐẠO")) {
    return "ATT";
  }
  if (/\b(DM|MC|ML|MR|M\(|M )/.test(pos) || pos.includes("TIỀN VỆ")) {
    return "MID";
  }
  if (/\b(DC|DL|DR|WB|WBL|WBR|SW|D\(|D )/.test(pos) || pos.includes("HẬU VỆ")) {
    return "DEF";
  }
  return "MID";
}

function getUnitLabelVi(unit: "GK" | "DEF" | "MID" | "ATT"): string {
  switch (unit) {
    case "GK":
      return "Nhóm Thủ môn";
    case "DEF":
      return "Nhóm Hàng thủ";
    case "MID":
      return "Nhóm Tuyến giữa";
    case "ATT":
      return "Nhóm Hàng công";
  }
}

function normalizeNameKey(name: string): string {
  return (name || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function detectToxicAlert(
  p: {
    refKey: string;
    uid: number;
    name: string;
    age: number;
    position: string;
    professionalism: number;
    ambition: number;
    temperament: number;
    controversy: number;
  },
  groupName?: string
): ToxicMentorAlert | null {
  const pro = clampAttr20(p.professionalism);
  const amb = clampAttr20(p.ambition);
  const tem = clampAttr20(p.temperament);
  const con = clampAttr20(p.controversy);

  const hasData = pro > 0 || amb > 0 || tem > 0;
  if (!hasData) return null;

  const reasons: string[] = [];
  if (pro > 0 && pro < 8) reasons.push(`Chuyên nghiệp rất thấp (${pro}/20)`);
  if (amb > 0 && amb < 7) reasons.push(`Tham vọng thấp (${amb}/20)`);
  if (tem > 0 && tem < 7) reasons.push(`Khí chất dễ mất kiểm soát (${tem}/20)`);
  if (con >= 16) reasons.push(`Tranh cãi rất cao (${con}/20)`);

  if (reasons.length === 0) return null;

  const severity: "critical" | "warning" =
    (pro > 0 && pro < 8) || reasons.length >= 2 ? "critical" : "warning";

  return {
    refKey: p.refKey,
    uid: p.uid,
    name: p.name,
    age: p.age,
    position: p.position,
    professionalism: pro,
    ambition: amb,
    temperament: tem,
    controversy: con,
    groupName,
    reasons,
    severity,
  };
}

export function analyzeMentoringGroupHealth(
  groups: MentoringGroupItem[],
  squad: TrainingProPlayer[]
): MentoringHealthAnalysis {
  const assignedUids = new Set<number>();
  const assignedRefKeys = new Set<string>();
  const assignedNames = new Set<string>();

  const squadByUid = new Map<number, TrainingProPlayer>();
  const squadByRef = new Map<string, TrainingProPlayer>();
  for (const sp of squad) {
    if (sp.uid > 0) squadByUid.set(sp.uid, sp);
    if (sp.refKey) squadByRef.set(sp.refKey, sp);
  }

  const groupReports: MentoringGroupHealthReport[] = [];
  const toxicAlertsInGroups: ToxicMentorAlert[] = [];

  for (const grp of groups) {
    // Hydrate member RAM metrics from squad if a member snapshot lacked RAM fields
    const members: MentoringMemberItem[] = (grp.members || []).map((m) => {
      if (m.uid > 0) assignedUids.add(m.uid);
      if (m.refKey) assignedRefKeys.add(m.refKey);
      if (m.name) assignedNames.add(normalizeNameKey(m.name));

      const sp = (m.uid > 0 ? squadByUid.get(m.uid) : undefined) || squadByRef.get(m.refKey);
      if (sp && m.professionalism === 0 && sp.professionalism > 0) {
        return {
          ...m,
          ca: m.ca || sp.ca,
          pa: m.pa || sp.pa,
          determination: sp.determination,
          leadership: sp.leadership,
          professionalism: sp.professionalism,
          ambition: sp.ambition,
          loyalty: sp.loyalty,
          pressure: sp.pressure,
          sportsmanship: sp.sportsmanship,
          temperament: sp.temperament,
          adaptability: sp.adaptability,
          controversy: sp.controversy,
          mentoringScore: sp.mentoringScore,
          mentoringFlag: sp.mentoringFlag,
        };
      }
      return m;
    });

    const mentors: MentoringMemberItem[] = [];
    const mentees: MentoringMemberItem[] = [];
    const peers: MentoringMemberItem[] = [];

    for (const m of members) {
      if (m.age >= 24) mentors.push(m);
      else if (m.age > 0 && m.age <= 21) mentees.push(m);
      else peers.push(m);
    }

    const withRam = members.filter((m) => m.professionalism > 0 || m.determination > 0);
    const avgOf = (fn: (m: MentoringMemberItem) => number) =>
      withRam.length > 0
        ? Math.round((withRam.reduce((acc, m) => acc + fn(m), 0) / withRam.length) * 10) / 10
        : 0;

    const avgProfessionalism = avgOf((m) => m.professionalism);
    const avgDetermination = avgOf((m) => m.determination);
    const avgAmbition = avgOf((m) => m.ambition);
    const avgPressure = avgOf((m) => m.pressure);

    const toxicMentors: ToxicMentorAlert[] = [];
    const seniorCandidates = mentors.length > 0 ? mentors : members.filter((m) => m.age >= 22);
    for (const senior of seniorCandidates) {
      const alert = detectToxicAlert(senior, grp.name);
      if (alert) {
        toxicMentors.push(alert);
        toxicAlertsInGroups.push(alert);
      }
    }

    // Detect Determination drag: a mentor with significantly lower Determination than a Wonderkid mentee
    const determinationDrags: DeterminationDragWarning[] = [];
    for (const mentor of mentors) {
      if (mentor.determination <= 0) continue;
      for (const mentee of mentees) {
        if (mentee.determination <= 0) continue;
        const gap = mentee.determination - mentor.determination;
        if (gap >= 4) {
          determinationDrags.push({
            mentorName: mentor.name,
            mentorDetermination: mentor.determination,
            menteeName: mentee.name,
            menteeDetermination: mentee.determination,
            gap,
          });
        }
      }
    }

    const advice: string[] = [];
    let healthScore = 80;

    if (members.length < 3) {
      healthScore -= 18;
      advice.push("FM27 yêu cầu tối thiểu 3 cầu thủ để nhóm Mentoring hoạt động hiệu quả.");
    }
    if (mentors.length === 0 && members.length > 0) {
      healthScore -= 22;
      advice.push("Thiếu đàn anh kinh nghiệm (≥24 tuổi) để dẫn dắt tính cách cho nhóm.");
    }
    if (mentees.length === 0 && members.length > 0) {
      healthScore -= 12;
      advice.push("Chưa có tài năng trẻ (≤21 tuổi) trong nhóm để hưởng lợi từ Mentoring.");
    }
    if (toxicMentors.length > 0) {
      healthScore -= 38 * toxicMentors.length;
      for (const tm of toxicMentors) {
        advice.push(`Loại ngay ${tm.name} khỏi nhóm — ${tm.reasons.join(", ")}.`);
      }
    }
    if (determinationDrags.length > 0) {
      healthScore -= Math.min(20, determinationDrags.length * 10);
      const worst = determinationDrags[0];
      advice.push(
        `Nguy cơ tụt Quyết tâm: ${worst.mentorName} (${worst.mentorDetermination}) thấp hơn đàn em ${worst.menteeName} (${worst.menteeDetermination}).`
      );
    }
    if (avgProfessionalism >= 15 && toxicMentors.length === 0) {
      healthScore += 14;
      advice.push(`Môi trường cực kỳ chuyên nghiệp (TB Pro ${avgProfessionalism}/20).`);
    } else if (avgProfessionalism > 0 && avgProfessionalism < 11) {
      healthScore -= 15;
      advice.push(`Chuyên nghiệp trung bình thấp (${avgProfessionalism}/20) — nên thay đàn anh chất lượng hơn.`);
    }

    healthScore = Math.max(0, Math.min(100, Math.round(healthScore)));

    const status: "optimal" | "warning" | "danger" =
      toxicMentors.length > 0 || healthScore < 45
        ? "danger"
        : determinationDrags.length > 0 || mentors.length === 0 || members.length < 3 || healthScore < 72
          ? "warning"
          : "optimal";

    groupReports.push({
      group: { ...grp, members },
      status,
      healthScore,
      avgProfessionalism,
      avgDetermination,
      avgAmbition,
      avgPressure,
      mentors,
      mentees,
      peers,
      toxicMentors,
      determinationDrags,
      advice,
    });
  }

  // Toxic veterans across the whole squad (so manager knows who NEVER to place as mentor)
  const toxicSquadVeterans: ToxicMentorAlert[] = [];
  for (const sp of squad) {
    if (sp.age >= 23) {
      const alert = detectToxicAlert(sp);
      if (alert) toxicSquadVeterans.push(alert);
    }
  }
  toxicSquadVeterans.sort((a, b) => a.professionalism - b.professionalism);

  // Unassigned players for ideal Mentor + Wonderkid recommendations
  const unassigned = squad.filter((sp) => {
    if (sp.uid > 0 && assignedUids.has(sp.uid)) return false;
    if (sp.refKey && assignedRefKeys.has(sp.refKey)) return false;
    if (sp.name && assignedNames.has(normalizeNameKey(sp.name))) return false;
    return true;
  });

  const recommendations = buildIdealMentoringRecommendations(unassigned);

  return {
    groups: groupReports,
    optimalCount: groupReports.filter((g) => g.status === "optimal").length,
    warningCount: groupReports.filter((g) => g.status === "warning").length,
    dangerCount: groupReports.filter((g) => g.status === "danger").length,
    toxicAlertsInGroups,
    toxicSquadVeterans,
    unassignedCount: unassigned.length,
    recommendations,
  };
}

function buildIdealMentoringRecommendations(
  unassigned: TrainingProPlayer[]
): MentoringPairingRecommendation[] {
  if (unassigned.length < 2) return [];

  // Partition into GK and Outfield tactical units (GK must mentor GK; outfield prefers same tactical line)
  const unitBuckets: Record<"GK" | "DEF" | "MID" | "ATT", TrainingProPlayer[]> = {
    GK: [],
    DEF: [],
    MID: [],
    ATT: [],
  };
  for (const p of unassigned) {
    unitBuckets[inferPlayerUnit(p.position, p.isGoalkeeper)].push(p);
  }

  const isEligibleMentor = (p: TrainingProPlayer): boolean => {
    if (p.age < 24) return false;
    const q = computeMentorQualityScore(p);
    if (q.isToxic) return false;
    if (p.professionalism > 0 && p.professionalism < 12) return false;
    if (p.determination > 0 && p.determination < 11) return false;
    if (p.controversy >= 15) return false;
    return q.score >= 60 || (p.professionalism >= 14 && p.determination >= 12);
  };

  const isEligibleMentee = (p: TrainingProPlayer): boolean => {
    if (p.age <= 0 || p.age > 21) return false;
    const headroom = Math.max(0, p.pa - p.ca);
    return p.pa >= 125 || headroom >= 15 || (p.professionalism > 0 && p.professionalism < 15);
  };

  const rankMentors = (list: TrainingProPlayer[]) =>
    [...list].sort((a, b) => {
      const qa = computeMentorQualityScore(a).score;
      const qb = computeMentorQualityScore(b).score;
      return qb - qa || b.professionalism - a.professionalism || b.determination - a.determination;
    });

  const rankMentees = (list: TrainingProPlayer[]) =>
    [...list].sort((a, b) => {
      const upsideA = Math.max(0, a.pa - a.ca) + Math.max(0, 18 - a.professionalism) * 3;
      const upsideB = Math.max(0, b.pa - b.ca) + Math.max(0, 18 - b.professionalism) * 3;
      return upsideB - upsideA || b.pa - a.pa || a.age - b.age;
    });

  const recommendations: MentoringPairingRecommendation[] = [];
  const usedMentorKeys = new Set<string>();
  const usedMenteeKeys = new Set<string>();
  const playerKey = (p: TrainingProPlayer) => (p.uid > 0 ? `u_${p.uid}` : p.refKey || p.name);

  const unitsOrder: Array<"GK" | "DEF" | "MID" | "ATT"> = ["ATT", "MID", "DEF", "GK"];

  for (const unit of unitsOrder) {
    const bucket = unitBuckets[unit];
    const mentors = rankMentors(bucket.filter((p) => isEligibleMentor(p) && !usedMentorKeys.has(playerKey(p))));
    const mentees = rankMentees(bucket.filter((p) => isEligibleMentee(p) && !usedMenteeKeys.has(playerKey(p))));

    if (mentors.length === 0 || mentees.length === 0) continue;

    // Pick 1-2 top mentors and up to 3 mentees (avoiding severe determination drag when possible)
    const pickedMentors = mentors.slice(0, Math.min(2, mentors.length));
    const avgMentorPro =
      Math.round((pickedMentors.reduce((s, m) => s + m.professionalism, 0) / pickedMentors.length) * 10) / 10;
    const avgMentorDet =
      Math.round((pickedMentors.reduce((s, m) => s + m.determination, 0) / pickedMentors.length) * 10) / 10;

    // Prefer mentees who benefit from mentors without huge determination loss
    const sortedMentees = [...mentees].sort((a, b) => {
      const dragA = a.determination > avgMentorDet + 3 ? 1 : 0;
      const dragB = b.determination > avgMentorDet + 3 ? 1 : 0;
      if (dragA !== dragB) return dragA - dragB;
      const gainA = Math.max(0, avgMentorPro - a.professionalism) + Math.max(0, a.pa - a.ca) * 0.25;
      const gainB = Math.max(0, avgMentorPro - b.professionalism) + Math.max(0, b.pa - b.ca) * 0.25;
      return gainB - gainA;
    });

    const maxMentees = pickedMentors.length >= 2 ? 3 : 2;
    const pickedMentees = sortedMentees.slice(0, Math.min(maxMentees, sortedMentees.length));

    // Only recommend if total group size >= 3, OR if 1 mentor + 1 elite wonderkid (note FM recommends >= 3)
    const totalSize = pickedMentors.length + pickedMentees.length;
    if (totalSize < 2) continue;

    pickedMentors.forEach((m) => usedMentorKeys.add(playerKey(m)));
    pickedMentees.forEach((m) => usedMenteeKeys.add(playerKey(m)));

    const avgMenteePro =
      pickedMentees.reduce((s, m) => s + m.professionalism, 0) / pickedMentees.length;
    const avgMenteeDet =
      pickedMentees.reduce((s, m) => s + m.determination, 0) / pickedMentees.length;

    const expectedProGain = Math.max(0, Math.round((avgMentorPro - avgMenteePro) * 0.45 * 10) / 10);
    const expectedDetGain = Math.max(0, Math.round((avgMentorDet - avgMenteeDet) * 0.4 * 10) / 10);

    const sameSocial =
      pickedMentors.some(
        (m) =>
          m.socialGroup &&
          pickedMentees.some((y) => y.socialGroup && y.socialGroup.toLowerCase() === m.socialGroup.toLowerCase())
      );

    const avgMentorScore =
      pickedMentors.reduce((s, m) => s + computeMentorQualityScore(m).score, 0) / pickedMentors.length;

    let compat = Math.round(avgMentorScore * 0.72 + (totalSize >= 3 ? 16 : 6) + (sameSocial ? 8 : 0) + Math.min(10, expectedProGain * 2.5));
    compat = Math.max(40, Math.min(99, compat));

    const rationale: string[] = [];
    rationale.push(
      `Đàn anh đạt Chuyên nghiệp TB ${avgMentorPro}/20 và Quyết tâm TB ${avgMentorDet}/20 (an toàn tuyệt đối, không chỉ số xấu).`
    );
    if (expectedProGain >= 1) {
      rationale.push(`Dự kiến nâng Chuyên nghiệp cho nhóm trẻ thêm +${expectedProGain} điểm.`);
    }
    if (expectedDetGain >= 1) {
      rationale.push(`Dự kiến nâng Quyết tâm cho nhóm trẻ thêm +${expectedDetGain} điểm.`);
    }
    if (sameSocial) {
      rationale.push("Có chung nhóm Xã hội (Social Group) giúp tăng tốc độ ảnh hưởng Mentoring.");
    }
    if (totalSize < 3) {
      rationale.push("Gợi ý thêm 1 cầu thủ cùng tuyến để đạt đủ tối thiểu 3 thành viên chuẩn FM27.");
    }

    recommendations.push({
      id: `rec_${unit.toLowerCase()}_${recommendations.length + 1}`,
      unit,
      unitLabel: getUnitLabelVi(unit),
      mentors: pickedMentors,
      mentees: pickedMentees,
      compatibilityScore: compat,
      avgMentorProfessionalism: avgMentorPro,
      avgMentorDetermination: avgMentorDet,
      expectedProGain,
      expectedDetGain,
      rationale,
    });
  }

  // Fallback cross-line outfield recommendation if no same-line pair was formed but outfield mentors & wonderkids exist
  if (recommendations.filter((r) => r.unit !== "GK").length === 0) {
    const outfield = unassigned.filter((p) => inferPlayerUnit(p.position, p.isGoalkeeper) !== "GK");
    const mentors = rankMentors(outfield.filter((p) => isEligibleMentor(p) && !usedMentorKeys.has(playerKey(p))));
    const mentees = rankMentees(outfield.filter((p) => isEligibleMentee(p) && !usedMenteeKeys.has(playerKey(p))));
    if (mentors.length > 0 && mentees.length > 0) {
      const pickedMentors = mentors.slice(0, Math.min(2, mentors.length));
      const pickedMentees = mentees.slice(0, Math.min(2, mentees.length));
      const avgMentorPro =
        Math.round((pickedMentors.reduce((s, m) => s + m.professionalism, 0) / pickedMentors.length) * 10) / 10;
      const avgMentorDet =
        Math.round((pickedMentors.reduce((s, m) => s + m.determination, 0) / pickedMentors.length) * 10) / 10;
      const avgMenteePro =
        pickedMentees.reduce((s, m) => s + m.professionalism, 0) / pickedMentees.length;
      const avgMenteeDet =
        pickedMentees.reduce((s, m) => s + m.determination, 0) / pickedMentees.length;
      const expectedProGain = Math.max(0, Math.round((avgMentorPro - avgMenteePro) * 0.4 * 10) / 10);
      const expectedDetGain = Math.max(0, Math.round((avgMentorDet - avgMenteeDet) * 0.35 * 10) / 10);

      recommendations.push({
        id: "rec_outfield_mix",
        unit: "MID",
        unitLabel: "Nhóm Cầu thủ Sân (Liên tuyến)",
        mentors: pickedMentors,
        mentees: pickedMentees,
        compatibilityScore: Math.min(92, Math.max(55, Math.round(avgMentorPro * 4.5))),
        avgMentorProfessionalism: avgMentorPro,
        avgMentorDetermination: avgMentorDet,
        expectedProGain,
        expectedDetGain,
        rationale: [
          `Ghép đàn anh mẫu mực (Pro TB ${avgMentorPro}/20) với Wonderkid chưa có nhóm ở tuyến ngoài.`,
          "Cùng tập nhóm cầu thủ sân (Outfield) giúp lan tỏa tinh thần chuyên nghiệp đều đặn.",
        ],
      });
    }
  }

  recommendations.sort((a, b) => b.compatibilityScore - a.compatibilityScore);
  return recommendations;
}

// ---------------------------------------------------------------------------
// Footedness & Table Filtering Helpers
// ---------------------------------------------------------------------------

export function getWeakFootInsight(leftFoot: number, rightFoot: number): WeakFootInsight {
  const lf = clampAttr20(leftFoot);
  const rf = clampAttr20(rightFoot);
  if (lf <= 0 && rf <= 0) {
    return {
      weakFoot: "both_strong",
      weakScore: 0,
      strongScore: 0,
      shouldTrain: false,
      label: "—",
    };
  }
  const weakScore = Math.min(lf, rf);
  const strongScore = Math.max(lf, rf);
  if (weakScore >= 13) {
    return {
      weakFoot: "both_strong",
      weakScore,
      strongScore,
      shouldTrain: false,
      label: `2 chân tốt (${lf}/${rf})`,
    };
  }
  const weakFoot = lf < rf ? "left" : "right";
  const shouldTrain = weakScore > 0 && weakScore <= 10;
  const label =
    weakFoot === "left"
      ? `Chân trái yếu (${lf}/20)`
      : `Chân phải yếu (${rf}/20)`;
  return { weakFoot, weakScore, strongScore, shouldTrain, label };
}

export function filterAndSortTrainingPlayers(
  players: TrainingProPlayer[],
  filters: TrainingPlayerFilterState
): TrainingProPlayer[] {
  const praiseThreshold = filters.praiseThreshold ?? DEFAULT_PRAISE_THRESHOLD;
  const warnThreshold = filters.warnThreshold ?? DEFAULT_WARN_THRESHOLD;
  const q = normalizeNameKey(filters.query);

  const filtered = players.filter((p) => {
    if (q) {
      const hay = normalizeNameKey(`${p.name} ${p.position} ${p.personality} ${p.happinessTraining}`);
      if (!hay.includes(q)) return false;
    }

    if (filters.tier && filters.tier !== "all") {
      if (filters.tier === "unrated") {
        if (p.trainingRating > 0) return false;
      } else {
        if (p.trainingRating <= 0) return false;
        const tier = classifyTrainingRating(p.trainingRating, praiseThreshold, warnThreshold);
        if (tier !== filters.tier) return false;
      }
    }

    if (filters.weakFootOnly) {
      const wf = getWeakFootInsight(p.leftFoot, p.rightFoot);
      if (!wf.shouldTrain) return false;
    }

    if (filters.toxicOnly) {
      const qm = computeMentorQualityScore(p);
      if (!qm.isToxic) return false;
    }

    return true;
  });

  filtered.sort((a, b) => {
    switch (filters.sortBy) {
      case "rating_asc":
        return (a.trainingRating || 99) - (b.trainingRating || 99) || a.name.localeCompare(b.name);
      case "ca_desc":
        return b.ca - a.ca || b.trainingRating - a.trainingRating || a.name.localeCompare(b.name);
      case "ca_asc":
        return (a.ca || 999) - (b.ca || 999) || a.trainingRating - b.trainingRating || a.name.localeCompare(b.name);
      case "headroom_desc":
        return (b.pa - b.ca) - (a.pa - a.ca) || b.pa - a.pa || a.name.localeCompare(b.name);
      case "headroom_asc":
        return (a.pa - a.ca) - (b.pa - b.ca) || a.pa - b.pa || a.name.localeCompare(b.name);
      case "pro_desc":
        return b.professionalism - a.professionalism || b.determination - a.determination || a.name.localeCompare(b.name);
      case "pro_asc":
        return (a.professionalism || 99) - (b.professionalism || 99) || (a.determination || 99) - (b.determination || 99) || a.name.localeCompare(b.name);
      case "det_desc":
        return b.determination - a.determination || b.professionalism - a.professionalism || a.name.localeCompare(b.name);
      case "det_asc":
        return (a.determination || 99) - (b.determination || 99) || (a.professionalism || 99) - (b.professionalism || 99) || a.name.localeCompare(b.name);
      case "condition_asc":
        return (normalizeConditionPct(a.condition) || 999) - (normalizeConditionPct(b.condition) || 999) || b.fatigue - a.fatigue || a.name.localeCompare(b.name);
      case "condition_desc":
        return normalizeConditionPct(b.condition) - normalizeConditionPct(a.condition) || a.fatigue - b.fatigue || a.name.localeCompare(b.name);
      case "age_asc":
        return (a.age || 99) - (b.age || 99) || b.pa - a.pa || a.name.localeCompare(b.name);
      case "age_desc":
        return b.age - a.age || b.ca - a.ca || a.name.localeCompare(b.name);
      case "name_asc":
        return a.name.localeCompare(b.name);
      case "name_desc":
        return b.name.localeCompare(a.name);
      case "rating_desc":
      default:
        return b.trainingRating - a.trainingRating || b.ca - a.ca || a.name.localeCompare(b.name);
    }
  });

  return filtered;
}
