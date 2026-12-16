export type PromiseRiskLevel = "critical" | "warning" | "safe" | "completed";
export type PromiseCategory = "player" | "board" | "manager" | "other";
export type PromiseFilterKey =
  | "all"
  | "player"
  | "board"
  | "manager"
  | "critical"
  | "completed";

export interface GovernancePromiseSummary {
  activeCount: number;
  completedCount: number;
  criticalCount: number;
  warningCount: number;
  safeCount: number;
}

export interface GovernancePromiseItem {
  id: string;
  title: string;
  description: string;
  promiser: string;
  promiserRefKey: string;
  promiserUid: number;
  targetTitle: string;
  statusText: string;
  daysRemaining: number;
  durationText: string;
  timePassedPct: number;
  ongoing: boolean;
  startDate: string;
  endDate: string;
  progressFlag: string;
  category: PromiseCategory;
  risk: PromiseRiskLevel;
}

export interface BoardRequestItem {
  id: string;
  name: string;
  status: string;
  outcome: string;
  startDate: string;
  endDate: string;
  isActive: boolean;
}

export interface AffiliateClubItem {
  index: number;
  refKey: string;
  uid: number;
  name: string;
  relationshipType: string;
  description: string;
  fee: string;
  benefits: string;
  canCancel: boolean;
}

export interface CodeOfConductSummary {
  available: boolean;
  status: string;
  statusCode: number;
  offencesThisSeason: string;
  offencesCount: number;
  mostRecentOffence: string;
  canEdit: boolean;
}

export interface ClubClimateSummary {
  clubName: string;
  clubUid: number;
  boardCulture: string;
  supporterBoardInfluence: string;
  isInTakeoverProcess: boolean;
  chairmanLookingToSell: boolean;
  activeBoardRequestsCount: number;
  affiliatedClubsCount: number;
  jobSecurityStatus?: number;
}

export interface ClubVisionObjectiveItem {
  title: string;
  description?: string;
  importance?: string;
  status?: string;
  progress?: string;
  year?: string;
}

export interface CaptainCandidateItem {
  refKey: string;
  uid: number;
  name: string;
  age: number;
  position: string;
  squadNumber?: number;
  leadership: number;
  teamwork: number;
  determination: number;
  ca?: number;
  morale?: number;
  ramEnriched?: boolean;
  isCaptain?: boolean;
  isViceCaptain?: boolean;
}

export interface RankedCaptainCandidate extends CaptainCandidateItem {
  rank: number;
  ageBonus: number;
  score: number;
  scorePct: number;
  tier: "captain" | "vice" | "leader" | "backup";
}

export interface CaptainsSummary {
  captain: CaptainCandidateItem | null;
  viceCaptain: CaptainCandidateItem | null;
  candidates: CaptainCandidateItem[];
}

export interface ClubGovernanceResponse {
  ok: boolean;
  error?: string;
  elapsedMs?: number;
  ramTurbo?: boolean;
  gameDate?: string;
  promisesSummary: GovernancePromiseSummary;
  promises: GovernancePromiseItem[];
  boardRequests: BoardRequestItem[];
  affiliates: AffiliateClubItem[];
  codeOfConduct: CodeOfConductSummary;
  clubClimate: ClubClimateSummary;
  captains: CaptainsSummary;
  visionObjectives?: ClubVisionObjectiveItem[];
}

export type GovernanceActionOp =
  | "make_board_request"
  | "request_affiliate"
  | "request_senior_affiliate"
  | "request_new_contract"
  | "adjust_budget_transfer_wage"
  | "adjust_budget_scouting"
  | "remove_board_objective"
  | "place_coach_advert"
  | "place_scout_advert"
  | "place_medical_advert"
  | "make_captain"
  | "make_vice_captain";

export interface GovernanceBoardActionItem {
  op: GovernanceActionOp;
  label: string;
  shortLabel: string;
  description: string;
  group: "board" | "affiliate" | "budget" | "advert";
  danger?: boolean;
}

export type SetPieceSyncOp =
  | "captain_quick_pick"
  | "swap_captain_candidates"
  | "add_captain_standin"
  | "swap_penalty_candidates"
  | "refresh_responsibilities"
  | "request_tactic_update"
  | "confirm_strategy";

export interface SetPieceSyncActionItem {
  op: SetPieceSyncOp;
  label: string;
  description: string;
  group: "captain" | "setpiece";
  primary?: boolean;
}

export const GOVERNANCE_BOARD_ACTIONS: readonly GovernanceBoardActionItem[] = [
  {
    op: "make_board_request",
    label: "Gửi yêu cầu BLĐ",
    shortLabel: "Yêu cầu BLĐ",
    description: "Mở hộp thoại gửi đề xuất mới trực tiếp tới Ban Lãnh Đạo FM27.",
    group: "board",
  },
  {
    op: "request_affiliate",
    label: "Xin CLB sân sau",
    shortLabel: "CLB sân sau",
    description: "Đề nghị BLĐ tìm kiếm CLB liên kết sân sau (cho mượn & thương mại).",
    group: "affiliate",
  },
  {
    op: "request_senior_affiliate",
    label: "Xin CLB chủ quản",
    shortLabel: "CLB chủ quản",
    description: "Đề nghị BLĐ tìm CLB chủ quản tuyến trên hỗ trợ tài chính & cầu thủ mượn.",
    group: "affiliate",
  },
  {
    op: "adjust_budget_transfer_wage",
    label: "Điều chỉnh quỹ CN/Lương",
    shortLabel: "Quỹ CN / Lương",
    description: "Mở thanh điều chỉnh cân đối ngân sách Chuyển nhượng và Quỹ Lương.",
    group: "budget",
  },
  {
    op: "adjust_budget_scouting",
    label: "Điều chỉnh quỹ Tuyển trạch",
    shortLabel: "Quỹ Tuyển trạch",
    description: "Phân bổ lại ngân sách phục vụ mạng lưới trinh sát (Scouting).",
    group: "budget",
  },
  {
    op: "request_new_contract",
    label: "Xin gia hạn HĐ HLV",
    shortLabel: "Gia hạn HĐ HLV",
    description: "Yêu cầu Ban Lãnh Đạo mở đàm phán hợp đồng mới cho bạn.",
    group: "board",
  },
  {
    op: "remove_board_objective",
    label: "Gỡ mục tiêu BLĐ",
    shortLabel: "Gỡ mục tiêu",
    description: "Yêu cầu BLĐ loại bỏ hoặc nới lỏng mục tiêu trong Club Vision.",
    group: "board",
    danger: true,
  },
  {
    op: "place_coach_advert",
    label: "Đăng tuyển Coach",
    shortLabel: "Tuyển Coach",
    description: "Đăng tin tuyển dụng Huấn luyện viên (Coaching Staff) lên Job Centre.",
    group: "advert",
  },
  {
    op: "place_scout_advert",
    label: "Đăng tuyển Scout",
    shortLabel: "Tuyển Scout",
    description: "Đăng tin tuyển dụng Trinh sát viên (Recruitment / Scouting).",
    group: "advert",
  },
  {
    op: "place_medical_advert",
    label: "Đăng tuyển Y tế",
    shortLabel: "Tuyển Y tế",
    description: "Đăng tin tuyển dụng đội ngũ Y tế & Khoa học thể thao (Medical).",
    group: "advert",
  },
];

export const SET_PIECE_SYNC_ACTIONS: readonly SetPieceSyncActionItem[] = [
  {
    op: "captain_quick_pick",
    label: "Auto-Pick Đội trưởng FM27",
    description: "Để FM27 tự chọn nhanh Đội trưởng & Đội phó tối ưu trực tiếp trong game.",
    group: "captain",
    primary: true,
  },
  {
    op: "swap_captain_candidates",
    label: "Đảo thứ tự Đội trưởng",
    description: "Gửi lệnh hoán đổi ưu tiên ứng viên Ban Cán sự vào FM27.",
    group: "captain",
  },
  {
    op: "add_captain_standin",
    label: "Thêm Đội trưởng dự bị",
    description: "Bổ sung ứng viên vào danh sách đội trưởng dự phòng (Stand-in).",
    group: "captain",
  },
  {
    op: "refresh_responsibilities",
    label: "Làm mới Phân công Cố định",
    description: "Đồng bộ lại phân công phụ trách tình huống cố định (Set Piece Responsibilities).",
    group: "setpiece",
    primary: true,
  },
  {
    op: "request_tactic_update",
    label: "Đồng bộ Chiến thuật Cố định",
    description: "Yêu cầu FM27 cập nhật lại sơ đồ và thói quen đá phạt theo chiến thuật hiện tại.",
    group: "setpiece",
  },
  {
    op: "swap_penalty_candidates",
    label: "Đảo ứng viên Phạt đền",
    description: "Hoán đổi thứ tự danh sách cầu thủ đá Penalty trong Set Pieces.",
    group: "setpiece",
  },
  {
    op: "confirm_strategy",
    label: "Xác nhận Chiến lược Cố định",
    description: "Chốt và áp dụng chiến lược tình huống cố định đang chỉnh sửa trong FM27.",
    group: "setpiece",
  },
];

const RISK_PRIORITY: Record<PromiseRiskLevel, number> = {
  critical: 0,
  warning: 1,
  safe: 2,
  completed: 3,
};

function clampNumber(value: number | undefined | null, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function normalizeTimePassedPct(raw: number | undefined | null): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return 0;
  let v = raw;
  if (v > 0 && v < 1) {
    v = v * 100;
  }
  return Math.round(clampNumber(v, 0, 100) * 10) / 10;
}

export function classifyPromiseRisk(
  daysRemaining: number,
  timePassedPct: number,
  statusText: string,
  ongoing: boolean
): PromiseRiskLevel {
  const s = (statusText || "").trim().toLowerCase();
  const pct = normalizeTimePassedPct(timePassedPct);

  if (
    s.includes("completed") ||
    s.includes("fulfilled") ||
    s.includes("kept") ||
    s.includes("honoured") ||
    s.includes("honored") ||
    s.includes("succeeded") ||
    s.includes("achieved") ||
    s.includes("resolved") ||
    s.includes("hoàn thành") ||
    s.includes("đã giữ") ||
    s.includes("thành công")
  ) {
    return "completed";
  }

  if (
    s.includes("broken") ||
    s.includes("failed") ||
    s.includes("unhappy") ||
    s.includes("furious") ||
    s.includes("angry") ||
    s.includes("critical") ||
    s.includes("urgent") ||
    s.includes("dissatisfied") ||
    s.includes("disappointed") ||
    s.includes("breach") ||
    s.includes("bị phá") ||
    s.includes("thất bại") ||
    s.includes("nguy cấp") ||
    s.includes("không hài lòng")
  ) {
    return "critical";
  }

  if (
    s.includes("concern") ||
    s.includes("warning") ||
    s.includes("risk") ||
    s.includes("behind") ||
    s.includes("doubt") ||
    s.includes("waiting") ||
    s.includes("unconvinced") ||
    s.includes("slow") ||
    s.includes("lo ngại") ||
    s.includes("cảnh báo") ||
    s.includes("chậm tiến độ")
  ) {
    return "warning";
  }

  const safeDays = Number.isFinite(daysRemaining) ? daysRemaining : -1;
  if (!ongoing) {
    if (safeDays >= 0 && safeDays <= 14) return "critical";
    if (pct >= 85) return "critical";
    if (safeDays >= 0 && safeDays <= 45) return "warning";
    if (pct >= 65) return "warning";
  } else {
    if (safeDays > 0 && safeDays <= 14) return "critical";
    if (pct >= 85) return "critical";
    if (safeDays > 0 && safeDays <= 45) return "warning";
    if (pct >= 65) return "warning";
  }

  return "safe";
}

function resolveEffectiveRisk(item: GovernancePromiseItem): PromiseRiskLevel {
  if (
    item.risk === "critical" ||
    item.risk === "warning" ||
    item.risk === "safe" ||
    item.risk === "completed"
  ) {
    return item.risk;
  }
  return classifyPromiseRisk(
    item.daysRemaining,
    item.timePassedPct,
    item.statusText,
    item.ongoing
  );
}

export function sortPromisesByUrgency(
  promises: readonly GovernancePromiseItem[]
): GovernancePromiseItem[] {
  return [...promises].sort((a, b) => {
    const riskA = RISK_PRIORITY[resolveEffectiveRisk(a)] ?? 2;
    const riskB = RISK_PRIORITY[resolveEffectiveRisk(b)] ?? 2;
    if (riskA !== riskB) return riskA - riskB;

    const aHasCountdown = !a.ongoing && Number.isFinite(a.daysRemaining) && a.daysRemaining >= 0;
    const bHasCountdown = !b.ongoing && Number.isFinite(b.daysRemaining) && b.daysRemaining >= 0;
    if (aHasCountdown !== bHasCountdown) {
      return aHasCountdown ? -1 : 1;
    }
    if (aHasCountdown && bHasCountdown && a.daysRemaining !== b.daysRemaining) {
      return a.daysRemaining - b.daysRemaining;
    }

    const pctA = normalizeTimePassedPct(a.timePassedPct);
    const pctB = normalizeTimePassedPct(b.timePassedPct);
    if (pctA !== pctB) return pctB - pctA;

    return (a.title || "").localeCompare(b.title || "", "vi");
  });
}

export function summarizePromiseRisks(
  promises: readonly GovernancePromiseItem[],
  reportedActiveCount?: number,
  reportedCompletedCount?: number
): GovernancePromiseSummary {
  let criticalCount = 0;
  let warningCount = 0;
  let safeCount = 0;
  let completedInList = 0;

  for (const item of promises) {
    const risk = resolveEffectiveRisk(item);
    if (risk === "critical") criticalCount += 1;
    else if (risk === "warning") warningCount += 1;
    else if (risk === "completed") completedInList += 1;
    else safeCount += 1;
  }

  const activeInList = criticalCount + warningCount + safeCount;
  const safeReportedActive =
    typeof reportedActiveCount === "number" && Number.isFinite(reportedActiveCount) && reportedActiveCount > 0
      ? Math.trunc(reportedActiveCount)
      : 0;
  const safeReportedCompleted =
    typeof reportedCompletedCount === "number" &&
    Number.isFinite(reportedCompletedCount) &&
    reportedCompletedCount > 0
      ? Math.trunc(reportedCompletedCount)
      : 0;

  return {
    activeCount: Math.max(activeInList, safeReportedActive),
    completedCount: Math.max(completedInList, safeReportedCompleted),
    criticalCount,
    warningCount,
    safeCount,
  };
}

export type PromiseActionKind = "tactics" | "loan_list" | "transfer_list" | "profile_only";

export function classifyPromiseActionKind(promise: GovernancePromiseItem): PromiseActionKind {
  if (promise.category !== "player") return "profile_only";
  const text = `${promise.title || ""} ${promise.description || ""} ${promise.targetTitle || ""}`
    .trim()
    .toLowerCase();
  if (!text) return "profile_only";

  if (
    text.includes("cho mượn") ||
    text.includes("bến đỗ") ||
    /\bloan(?:ed|ing|s)?\b/i.test(text)
  ) {
    return "loan_list";
  }

  if (
    text.includes("ra đi") ||
    text.includes("chuyển nhượng") ||
    text.includes("transfer list") ||
    /\bsell(?:ing)?\b/i.test(text) ||
    /\bleave\b|\bleaving\b/i.test(text) ||
    /(?:^|[\s,.;:!?()'"/-])bán(?!\s+kết)(?=$|[\s,.;:!?()'"/-])/i.test(text)
  ) {
    return "transfer_list";
  }

  if (
    text.includes("vị trí") ||
    text.includes("vai trò") ||
    text.includes("ra sân") ||
    text.includes("đá chính") ||
    text.includes("thi đấu") ||
    /\bpositions?\b/i.test(text) ||
    /\broles?\b/i.test(text) ||
    text.includes("playing time") ||
    /first[- ]team/i.test(text) ||
    /\bappearances?\b/i.test(text) ||
    /\bstarts?\b/i.test(text)
  ) {
    return "tactics";
  }

  return "profile_only";
}

export function filterGovernancePromises(
  promises: readonly GovernancePromiseItem[],
  filter: PromiseFilterKey
): GovernancePromiseItem[] {
  const sorted = sortPromisesByUrgency(promises);
  if (filter === "all") return sorted;
  if (filter === "critical") {
    return sorted.filter((p) => {
      const r = resolveEffectiveRisk(p);
      return r === "critical" || r === "warning";
    });
  }
  if (filter === "completed") {
    return sorted.filter((p) => resolveEffectiveRisk(p) === "completed");
  }
  return sorted.filter((p) => p.category === filter);
}

/**
 * Maps player age to a 0..20 maturity / leadership authority bonus.
 * Peak captaincy window (28-33) yields maximum 20 points.
 */
export function computeCaptainAgeBonus(age: number): number {
  if (typeof age !== "number" || !Number.isFinite(age) || age <= 0) return 0;
  if (age < 20) return 5;
  if (age <= 22) return 9;
  if (age <= 24) return 13;
  if (age <= 27) return 17;
  if (age <= 33) return 20;
  if (age <= 36) return 16;
  return 12;
}

/**
 * Scores a captain candidate using the exact governance formula:
 * Leadership * 0.45 + Determination * 0.25 + Teamwork * 0.20 + AgeBonus * 0.10
 */
export function scoreCaptainCandidate(candidate: Pick<CaptainCandidateItem, "leadership" | "determination" | "teamwork" | "age">): {
  score: number;
  scorePct: number;
  ageBonus: number;
} {
  const leadership = clampNumber(candidate.leadership, 0, 20);
  const determination = clampNumber(candidate.determination, 0, 20);
  const teamwork = clampNumber(candidate.teamwork, 0, 20);
  const ageBonus = computeCaptainAgeBonus(candidate.age);

  const rawScore =
    leadership * 0.45 +
    determination * 0.25 +
    teamwork * 0.2 +
    ageBonus * 0.1;

  const score = Math.round(rawScore * 100) / 100;
  const scorePct = Math.round(clampNumber(score * 5, 0, 100));
  return { score, scorePct, ageBonus };
}

export function rankCaptainCandidates(
  candidates: readonly CaptainCandidateItem[]
): RankedCaptainCandidate[] {
  const scored = candidates.map((c) => {
    const { score, scorePct, ageBonus } = scoreCaptainCandidate(c);
    return {
      ...c,
      leadership: clampNumber(c.leadership, 0, 20),
      determination: clampNumber(c.determination, 0, 20),
      teamwork: clampNumber(c.teamwork, 0, 20),
      ageBonus,
      score,
      scorePct,
      rank: 0,
      tier: "backup" as RankedCaptainCandidate["tier"],
    };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.leadership !== a.leadership) return b.leadership - a.leadership;
    if (b.determination !== a.determination) return b.determination - a.determination;
    if (b.teamwork !== a.teamwork) return b.teamwork - a.teamwork;
    if (b.age !== a.age) return b.age - a.age;
    return (a.name || "").localeCompare(b.name || "", "vi");
  });

  return scored.map((item, idx) => {
    const rank = idx + 1;
    let tier: RankedCaptainCandidate["tier"] = "backup";
    if (rank === 1 && item.score >= 13) tier = "captain";
    else if (rank <= 2 && item.score >= 11.5) tier = "vice";
    else if (item.score >= 12) tier = "leader";
    return {
      ...item,
      rank,
      tier,
    };
  });
}

export interface FormattedVisionObjectiveMeta {
  importanceLabel: string | null;
  importanceTone: "rose" | "amber" | "sky" | "emerald" | "slate";
  statusLabel: string | null;
  progressLabel: string | null;
  yearLabel: string | null;
}

const BARE_INT_RE = /^-?\d+$/;

export function formatVisionObjectiveMeta(
  obj: Pick<ClubVisionObjectiveItem, "importance" | "status" | "progress" | "year">
): FormattedVisionObjectiveMeta {
  const impRaw = (obj.importance ?? "").trim();
  let importanceLabel: string | null = null;
  let importanceTone: FormattedVisionObjectiveMeta["importanceTone"] = "slate";

  if (impRaw) {
    if (BARE_INT_RE.test(impRaw)) {
      const code = Number(impRaw);
      switch (code) {
        case 5:
          importanceLabel = "Bắt buộc";
          importanceTone = "rose";
          break;
        case 4:
          importanceLabel = "Quan trọng";
          importanceTone = "amber";
          break;
        case 3:
          importanceLabel = "Ưu tiên";
          importanceTone = "sky";
          break;
        case 2:
          importanceLabel = "Mong muốn";
          importanceTone = "emerald";
          break;
        case 1:
          importanceLabel = "Tham khảo";
          importanceTone = "slate";
          break;
        default:
          importanceLabel = null;
          break;
      }
    } else if (impRaw.toUpperCase() !== "N/A") {
      importanceLabel = impRaw;
      importanceTone = "sky";
    }
  }

  const rawStatus = (obj.status ?? "").trim();
  const statusLabel =
    rawStatus && !BARE_INT_RE.test(rawStatus) && rawStatus.toUpperCase() !== "N/A"
      ? rawStatus
      : null;

  const rawProgress = (obj.progress ?? "").trim();
  const progressLabel =
    rawProgress &&
    !BARE_INT_RE.test(rawProgress) &&
    rawProgress.toUpperCase() !== "N/A" &&
    rawProgress !== statusLabel
      ? rawProgress
      : null;

  const rawYear = (obj.year ?? "").trim();
  const yearLabel =
    rawYear && rawYear.toUpperCase() !== "N/A" && rawYear !== "—" ? rawYear : "Dài hạn";

  return {
    importanceLabel,
    importanceTone,
    statusLabel,
    progressLabel,
    yearLabel,
  };
}
