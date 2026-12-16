import { matchesQuery } from "./text";

export type SugarDaddyCode = 0 | 1 | 2 | 3;
export type SugarDaddyFilterMode =
  | "all"
  | "foreground"
  | "background"
  | "underwriter";
export type ClubGenderFilter = "all" | "male" | "female";
export type ClubSortDirection = "asc" | "desc";
export type SugarDaddySortKey =
  | "name"
  | "tier"
  | "sugar_daddy"
  | "transferBudget"
  | "budget"
  | "balance"
  | "reputation"
  | "facilities";
export type LoanAlertSeverity = "critical" | "warning" | "ok";
export type AttributeGapSeverity = "critical" | "warning" | "ok" | "strength";
export type AttributeGapCategory = "physical" | "technical" | "mental";
export type WorkPermitVerdictCode =
  | "granted"
  | "likely"
  | "esc_possible"
  | "uncertain"
  | "unlikely"
  | "denied"
  | "not_required"
  | "unknown";

export type SecretIntelActionOp =
  | "recall_loan"
  | "apply_work_permit"
  | "trigger_sugar_daddy_dump"
  | "trigger_sack_chances_dump"
  | "trigger_takeover_dump";

export interface SecretIntelClubItem {
  refKey: string;
  uid: number;
  dbIndex: number;
  name: string;
  shortName: string;
  nationUid: number;
  isFemale: boolean;
  sugarDaddy: number;
  sugarDaddyLabel: string;
  balance: number;
  transferBudget: number;
  wageBudget: number;
  transferEmbargoType: number;
  transferEmbargoLabel: string;
  inAdministration: boolean;
  reputation: number;
  worldReputation: number;
  trainingFacilities: number | null;
  youthFacilities: number | null;
  clubMorale: number | null;
}

export interface ManagedClubTakeoverIntel {
  name: string;
  uid: number;
  dbIndex: number;
  isInTakeoverProcess: boolean;
  chairmanLookingToSell: boolean;
  isEmergingSugarDaddy: boolean;
  managerMediaSpeculation: string;
  sugarDaddyDebug: string;
  embargoDebug: string;
  escDebugSummary: string;
  playersOutOnLoanCount: number;
}

export interface LoanWatchPlayer {
  refKey: string;
  uid: number;
  name: string;
  age: number;
  position: string;
  naturalPosition: string;
  ca: number;
  pa: number;
  loanClubName: string;
  loanClubUid: number;
  loanClubRefKey: string;
  appearances: number;
  goals: number;
  assists: number;
  averageRating: number;
  happiness: string;
  lastPositionPlayed: string;
  reportComments: string;
  canRecall: boolean;
  alertSeverity: LoanAlertSeverity;
  alertReason: string;
}

export interface SquadAttributeGapItem {
  key: string;
  label: string;
  category: AttributeGapCategory | string;
  squadAverage: number;
  benchmark: number;
  gap: number;
  severity: AttributeGapSeverity;
  sampleSize: number;
}

export interface SquadAttributeGapsSummary {
  benchmark: number;
  sampleSize: number;
  teamName: string;
  items: SquadAttributeGapItem[];
}

export interface SecretIntelRadarResponse {
  ok: boolean;
  elapsedMs?: number;
  ramScanMs?: number;
  ramReady?: boolean;
  ramError?: string;
  clubsScanned?: number;
  managedClub?: ManagedClubTakeoverIntel;
  sugarDaddies: SecretIntelClubItem[];
  crisisClubs: SecretIntelClubItem[];
  richestClubs?: SecretIntelClubItem[];
  loanWatch: LoanWatchPlayer[];
  squadAttributeGaps?: SquadAttributeGapsSummary;
  error?: string;
}

export interface WorkPermitPlayerSummary {
  refKey: string;
  uid: number;
  name: string;
  position: string;
  age: number;
  nationality: string;
  ca: number;
  pa: number;
}

export interface WorkPermitIntelResponse {
  ok: boolean;
  elapsedMs?: number;
  player?: WorkPermitPlayerSummary;
  points: number | null;
  pointsDebug?: string;
  workPermitChance: string;
  requiresPlayingWorkPermit: boolean | null;
  status: string;
  wouldBeGranted: boolean | null;
  feedback: string;
  criteriaIntro: string;
  criteria: string[];
  escExplanation: string;
  escSlotsAllowed: number | null;
  escSlotsEmpty: number | null;
  escSlotsFull: number | null;
  escMatchesPlayed?: number | null;
  escCurrentGamesPct?: number | null;
  escRequiredGamesPct?: number | null;
  applicationCost: string;
  appealCost: string;
  hasCurrentApplication?: boolean;
  currentApplicationStatus?: string;
  currentApplicationDetails?: string;
  daysBeforeAllowed?: number | null;
  endDate?: string;
  verdict: WorkPermitVerdictCode | string;
  verdictLabel: string;
  verdictSummary: string;
  error?: string;
}

export interface FixtureOddsInfo {
  homePct: number | null;
  drawPct: number | null;
  awayPct: number | null;
  fansVoted: string;
}

export interface FixtureWeatherInfo {
  temperatureC: number | null;
  description: string;
  windDescription: string;
  windCode?: number | null;
  precipitationIntensity: string;
  forecast: string;
  weatherType: string;
  temperatureType?: string;
}

export interface FixtureConditionsResponse {
  ok: boolean;
  hasFixture: boolean;
  elapsedMs?: number;
  fixtureName?: string;
  homeTeamName?: string;
  homeTeamUid?: number;
  awayTeamName?: string;
  awayTeamUid?: number;
  competitionName?: string;
  fixtureDate?: string;
  fixtureDateRaw?: string;
  kickoffTime?: string;
  daysUntilMatch?: number | null;
  daysText?: string;
  venue?: string;
  venueShort?: string;
  stadiumName?: string;
  refereeName?: string;
  refereeUid?: number;
  importanceReason?: string;
  odds?: FixtureOddsInfo;
  weather?: FixtureWeatherInfo;
  error?: string;
}

export interface SecretIntelActionResponse {
  ok: boolean;
  op?: string;
  action?: string;
  event?: string;
  target?: string;
  code?: string;
  message?: string;
  error?: string;
}

export interface SugarDaddyTierInfo {
  code: SugarDaddyCode;
  tierKey: "foreground" | "background" | "underwriter" | "none";
  label: string;
  shortLabel: string;
  tone: "amber" | "emerald" | "sky" | "neutral";
}

export interface FilterSugarDaddyOptions {
  tier?: SugarDaddyFilterMode;
  gender?: ClubGenderFilter;
  query?: string;
  minTransferBudget?: number;
  sortBy?: SugarDaddySortKey;
  sortDir?: ClubSortDirection;
}

export interface LoanRecallRankedItem {
  player: LoanWatchPlayer;
  urgencyScore: number;
  severity: LoanAlertSeverity;
  reasons: string[];
  recommendRecall: boolean;
}

export interface RankLoanRecallOptions {
  severity?: "all" | LoanAlertSeverity | "recallable";
  query?: string;
}

export interface AttributeGapEnrichedItem extends SquadAttributeGapItem {
  percentOfBenchmark: number;
  recommendation: string;
}

export interface AttributeGapVerdictSummary {
  benchmark: number;
  overallStatus: "elite" | "competitive" | "needs_reinforcement" | "critical";
  overallLabel: string;
  averageScore: number;
  criticalCount: number;
  warningCount: number;
  strengthCount: number;
  weakest: AttributeGapEnrichedItem[];
  strongest: AttributeGapEnrichedItem[];
  categoryAverages: {
    physical: number | null;
    technical: number | null;
    mental: number | null;
  };
  items: AttributeGapEnrichedItem[];
  recruitmentAdvice: string;
}

export interface ParsedWorkPermitVerdict {
  verdict: WorkPermitVerdictCode;
  label: string;
  summary: string;
  tone: "emerald" | "amber" | "rose" | "sky" | "neutral";
  canUseEsc: boolean;
  pointsProgressPct: number;
  gbeThreshold: number;
}

export interface WeatherSummaryVi {
  headline: string;
  tempLabel: string;
  windLabel: string;
  precipLabel: string;
  detail: string;
  tacticalHint: string;
  severity: "calm" | "caution" | "harsh";
}

export interface NormalizedOdds {
  hasOdds: boolean;
  homePct: number;
  drawPct: number;
  awayPct: number;
  favorite: "home" | "draw" | "away" | "balanced";
}

const DEFAULT_GBE_THRESHOLD = 15;
const DEFAULT_ELITE_BENCHMARK = 14.5;

export function classifySugarDaddyTier(code: number): SugarDaddyTierInfo {
  switch (code) {
    case 1:
      return {
        code: 1,
        tierKey: "foreground",
        label: "Foreground (Bơm tiền mạnh)",
        shortLabel: "Foreground",
        tone: "amber",
      };
    case 2:
      return {
        code: 2,
        tierKey: "background",
        label: "Background (Hậu thuẫn ổn định)",
        shortLabel: "Background",
        tone: "emerald",
      };
    case 3:
      return {
        code: 3,
        tierKey: "underwriter",
        label: "Underwriter (Gánh lỗ cuối mùa)",
        shortLabel: "Underwriter",
        tone: "sky",
      };
    default:
      return {
        code: 0,
        tierKey: "none",
        label: "Không",
        shortLabel: "Thường",
        tone: "neutral",
      };
  }
}

function getClubTierRank(club: SecretIntelClubItem): number {
  const sugarScore =
    club.sugarDaddy === 1
      ? 30
      : club.sugarDaddy === 2
      ? 20
      : club.sugarDaddy === 3
      ? 10
      : 0;
  const crisisScore =
    (club.inAdministration ? 100 : 0) +
    (club.transferEmbargoType > 0 ? 50 + Math.min(20, club.transferEmbargoType) : 0);
  return crisisScore + sugarScore;
}

function getClubFacilitiesScore(club: SecretIntelClubItem): number | null {
  const t =
    typeof club.trainingFacilities === "number" &&
    Number.isFinite(club.trainingFacilities)
      ? club.trainingFacilities
      : null;
  const y =
    typeof club.youthFacilities === "number" &&
    Number.isFinite(club.youthFacilities)
      ? club.youthFacilities
      : null;
  if (t === null && y === null) return null;
  if (t !== null && y !== null) return (t + y) / 2;
  return t ?? y;
}

export function sortSugarDaddyClubs(
  clubs: ReadonlyArray<SecretIntelClubItem>,
  sortBy: SugarDaddySortKey = "tier",
  sortDir?: ClubSortDirection
): SecretIntelClubItem[] {
  const effectiveDir: ClubSortDirection =
    sortDir ?? (sortBy === "name" ? "asc" : "desc");
  const sign = effectiveDir === "desc" ? -1 : 1;

  const sorted = [...(clubs ?? [])];
  sorted.sort((a, b) => {
    const fallbackTie = () =>
      (b.transferBudget ?? 0) - (a.transferBudget ?? 0) ||
      (b.balance ?? 0) - (a.balance ?? 0) ||
      (b.reputation ?? 0) - (a.reputation ?? 0) ||
      (a.name ?? "").localeCompare(b.name ?? "", "vi", { sensitivity: "base" });

    if (sortBy === "name") {
      const cmp = (a.name ?? "").localeCompare(b.name ?? "", "vi", {
        sensitivity: "base",
      });
      return cmp * sign || fallbackTie();
    }

    if (sortBy === "transferBudget" || sortBy === "budget") {
      const diff = (a.transferBudget ?? 0) - (b.transferBudget ?? 0);
      if (diff !== 0) return diff * sign;
      return fallbackTie();
    }

    if (sortBy === "balance") {
      const diff = (a.balance ?? 0) - (b.balance ?? 0);
      if (diff !== 0) return diff * sign;
      return fallbackTie();
    }

    if (sortBy === "reputation") {
      const diff = (a.reputation ?? 0) - (b.reputation ?? 0);
      if (diff !== 0) return diff * sign;
      return fallbackTie();
    }

    if (sortBy === "facilities") {
      const fa = getClubFacilitiesScore(a);
      const fb = getClubFacilitiesScore(b);
      if (fa === null && fb === null) return fallbackTie();
      if (fa === null) return 1;
      if (fb === null) return -1;
      if (fa !== fb) return (fa - fb) * sign;
      const sumA = (a.trainingFacilities ?? 0) + (a.youthFacilities ?? 0);
      const sumB = (b.trainingFacilities ?? 0) + (b.youthFacilities ?? 0);
      if (sumA !== sumB) return (sumA - sumB) * sign;
      return fallbackTie();
    }

    // "tier" / "sugar_daddy": desc = Foreground (30) -> Background (20) -> Underwriter (10) -> Standard (0),
    // and Administration (100+) -> Embargo (50+) for crisis clubs
    const rankDiff = getClubTierRank(a) - getClubTierRank(b);
    if (rankDiff !== 0) return rankDiff * sign;
    return fallbackTie();
  });

  return sorted;
}

export function filterSugarDaddyClubs(
  clubs: ReadonlyArray<SecretIntelClubItem>,
  options: FilterSugarDaddyOptions = {}
): SecretIntelClubItem[] {
  const {
    tier = "all",
    gender = "all",
    query = "",
    minTransferBudget = 0,
    sortBy = "tier",
    sortDir,
  } = options;

  const filtered = (clubs ?? []).filter((club) => {
    if (!club) return false;
    if (tier === "foreground" && club.sugarDaddy !== 1) return false;
    if (tier === "background" && club.sugarDaddy !== 2) return false;
    if (tier === "underwriter" && club.sugarDaddy !== 3) return false;

    if (gender === "male" && club.isFemale) return false;
    if (gender === "female" && !club.isFemale) return false;

    if (minTransferBudget > 0 && (club.transferBudget ?? 0) < minTransferBudget) {
      return false;
    }

    if (query.trim()) {
      const haystack = `${club.name} ${club.shortName} ${club.sugarDaddyLabel} ${club.transferEmbargoLabel}`;
      if (!matchesQuery(haystack, query)) return false;
    }

    return true;
  });

  return sortSugarDaddyClubs(filtered, sortBy, sortDir);
}

const UNHAPPY_PATTERNS = [
  "unhappy",
  "abysmal",
  "poor",
  "disappointed",
  "frustrated",
  "angry",
  "concerned",
  "không hài lòng",
  "bất mãn",
  "thất vọng",
  "tức giận",
  "tồi tệ",
  "lo ngại",
];

function isUnhappyLoanText(text: string): boolean {
  const low = (text ?? "").trim().toLowerCase();
  if (!low) return false;
  return UNHAPPY_PATTERNS.some((kw) => low.includes(kw));
}

export function rankLoanRecallUrgency(
  players: ReadonlyArray<LoanWatchPlayer>,
  options: RankLoanRecallOptions = {}
): LoanRecallRankedItem[] {
  const { severity = "all", query = "" } = options;

  const scored: LoanRecallRankedItem[] = [];
  for (const p of players ?? []) {
    if (!p) continue;
    if (query.trim()) {
      const hay = `${p.name} ${p.loanClubName} ${p.position} ${p.alertReason} ${p.happiness}`;
      if (!matchesQuery(hay, query)) continue;
    }

    let score = 0;
    const reasons: string[] = [];
    const apps = Math.max(0, p.appearances ?? 0);
    const rating =
      typeof p.averageRating === "number" && Number.isFinite(p.averageRating)
        ? p.averageRating
        : 0;
    const unhappy = isUnhappyLoanText(p.happiness);

    if (p.alertSeverity === "critical") score += 45;
    else if (p.alertSeverity === "warning") score += 22;

    if (apps === 0) {
      score += 30;
      reasons.push("Chưa có lần ra sân nào");
    } else if (apps <= 3) {
      score += 18;
      reasons.push(`Ít trận ra sân (${apps} trận)`);
    }

    if (rating > 0 && rating < 6.3) {
      score += 24;
      reasons.push(`Điểm TB rất thấp (${rating.toFixed(2)})`);
    } else if (rating > 0 && rating < 6.65) {
      score += 12;
      reasons.push(`Điểm TB dưới chuẩn (${rating.toFixed(2)})`);
    }

    if (unhappy) {
      score += 18;
      reasons.push("Tâm lý bất mãn");
    }

    // Prioritize high-potential youngsters stalling on loan
    if ((p.pa ?? 0) >= 150 && (p.age ?? 25) <= 22 && score >= 20) {
      score += 10;
      reasons.push(`Tài năng trẻ PA ${p.pa} cần bảo vệ đà phát triển`);
    }

    if (reasons.length === 0 && p.alertReason) {
      reasons.push(p.alertReason);
    }

    const clampedScore = Math.min(100, Math.max(0, Math.round(score)));
    const derivedSeverity: LoanAlertSeverity =
      p.alertSeverity === "critical" || clampedScore >= 60
        ? "critical"
        : p.alertSeverity === "warning" || clampedScore >= 30
        ? "warning"
        : "ok";

    if (severity === "recallable" && !p.canRecall) continue;
    if (
      severity !== "all" &&
      severity !== "recallable" &&
      derivedSeverity !== severity
    ) {
      continue;
    }

    scored.push({
      player: p,
      urgencyScore: clampedScore,
      severity: derivedSeverity,
      reasons,
      recommendRecall: derivedSeverity === "critical" && p.canRecall,
    });
  }

  const sevRank: Record<LoanAlertSeverity, number> = {
    critical: 0,
    warning: 1,
    ok: 2,
  };

  scored.sort(
    (a, b) =>
      sevRank[a.severity] - sevRank[b.severity] ||
      b.urgencyScore - a.urgencyScore ||
      (b.player.pa ?? 0) - (a.player.pa ?? 0) ||
      a.player.name.localeCompare(b.player.name)
  );

  return scored;
}

const ATTRIBUTE_RECRUITMENT_HINTS: Readonly<Record<string, string>> = {
  pace: "Bổ sung cầu thủ chạy cánh/hậu vệ biên tốc độ cao để chống phản công và kéo giãn khối phòng ngự",
  acceleration:
    "Ưu tiên nhân sự bứt tốc nhanh ở hành lang biên và trung vệ bọc lót",
  stamina:
    "Cải thiện nền tảng thể lực hoặc giảm cường độ Pressing cuối trận",
  passing:
    "Tuyển thêm tiền vệ kiến thiết (DLP/AP) có khả năng thoát pressing và phân phối bóng",
  tackling:
    "Bổ sung tiền vệ đánh chặn (BWM/DM) hoặc trung vệ tranh chấp mạnh",
  finishing:
    "Đầu tư trung phong sắc bén hơn để chuyển hóa xG thành bàn thắng",
  decisions:
    "Ưu tiên cầu thủ giàu kinh nghiệm hoặc chỉ số ra quyết định cao ở trục dọc",
  composure:
    "Cần thêm trụ cột bản lĩnh (Composure cao) cho các trận cầu lớn và khâu dứt điểm",
  workRate:
    "Nâng chất lượng pressing bằng các cầu thủ nhiệt huyết cao ở tuyến giữa",
  positioning:
    "Củng cố khả năng chọn vị trí phòng ngự cho hàng thủ và tiền vệ mỏ neo",
};

export function computeAttributeGapVerdicts(
  items: ReadonlyArray<SquadAttributeGapItem>,
  benchmark = DEFAULT_ELITE_BENCHMARK
): AttributeGapVerdictSummary {
  const safeBench =
    typeof benchmark === "number" && Number.isFinite(benchmark) && benchmark > 0
      ? benchmark
      : DEFAULT_ELITE_BENCHMARK;

  const enriched: AttributeGapEnrichedItem[] = (items ?? [])
    .filter((it) => it && typeof it.squadAverage === "number" && it.squadAverage > 0)
    .map((it) => {
      const effBench =
        typeof it.benchmark === "number" && it.benchmark > 0
          ? it.benchmark
          : safeBench;
      const gap = Math.round((it.squadAverage - effBench) * 100) / 100;
      const severity: AttributeGapSeverity =
        gap <= -2.0
          ? "critical"
          : gap < -0.5
          ? "warning"
          : gap >= 0.75
          ? "strength"
          : "ok";
      const pct = Math.max(
        0,
        Math.min(135, Math.round((it.squadAverage / effBench) * 100))
      );
      const recommendation =
        severity === "critical" || severity === "warning"
          ? ATTRIBUTE_RECRUITMENT_HINTS[it.key] ??
            `Ưu tiên nâng cấp chỉ số ${it.label} trong kỳ chuyển nhượng tới`
          : severity === "strength"
          ? `Điểm mạnh vượt chuẩn Elite (+${gap.toFixed(1)}) — tiếp tục khai thác trong chiến thuật`
          : "Đạt mức cân bằng so với chuẩn Elite";

      return {
        ...it,
        benchmark: effBench,
        gap,
        severity,
        percentOfBenchmark: pct,
        recommendation,
      };
    });

  enriched.sort((a, b) => a.gap - b.gap || a.key.localeCompare(b.key));

  const criticalCount = enriched.filter((x) => x.severity === "critical").length;
  const warningCount = enriched.filter((x) => x.severity === "warning").length;
  const strengthCount = enriched.filter((x) => x.severity === "strength").length;

  const averageScore =
    enriched.length > 0
      ? Math.round(
          (enriched.reduce((acc, x) => acc + x.squadAverage, 0) /
            enriched.length) *
            100
        ) / 100
      : 0;

  const avgForCat = (cat: AttributeGapCategory): number | null => {
    const subset = enriched.filter((x) => x.category === cat);
    if (subset.length === 0) return null;
    const total = subset.reduce((acc, x) => acc + x.squadAverage, 0);
    return Math.round((total / subset.length) * 100) / 100;
  };

  let overallStatus: AttributeGapVerdictSummary["overallStatus"] = "competitive";
  let overallLabel = "Đội hình cân bằng, tiệm cận chuẩn Elite";
  if (enriched.length === 0) {
    overallStatus = "competitive";
    overallLabel = "Chưa có dữ liệu chỉ số đội hình";
  } else if (criticalCount >= 3 || averageScore < safeBench - 2.0) {
    overallStatus = "critical";
    overallLabel = "Nhiều lỗ hổng nghiêm trọng so với chuẩn Elite";
  } else if (criticalCount >= 1 || warningCount >= 4) {
    overallStatus = "needs_reinforcement";
    overallLabel = "Cần vá lỗ hổng trọng yếu ở kỳ chuyển nhượng tới";
  } else if (averageScore >= safeBench + 0.3 && criticalCount === 0) {
    overallStatus = "elite";
    overallLabel = "Mặt bằng chỉ số đạt đẳng cấp Elite";
  }

  const weakest = enriched.slice(0, 3);
  const strongest = [...enriched]
    .sort((a, b) => b.gap - a.gap)
    .slice(0, 3);

  const recruitmentAdvice =
    weakest.length > 0 && weakest[0].gap < -0.5
      ? `Ưu tiên số 1: cải thiện ${weakest
          .filter((w) => w.gap < -0.5)
          .map((w) => `${w.label} (${w.gap.toFixed(1)})`)
          .join(", ")}.`
      : "Mặt bằng chỉ số toàn đội rất đồng đều — có thể ưu tiên chiều sâu đội hình và săn wonderkid.";

  return {
    benchmark: safeBench,
    overallStatus,
    overallLabel,
    averageScore,
    criticalCount,
    warningCount,
    strengthCount,
    weakest,
    strongest,
    categoryAverages: {
      physical: avgForCat("physical"),
      technical: avgForCat("technical"),
      mental: avgForCat("mental"),
    },
    items: enriched,
    recruitmentAdvice,
  };
}

export function parseWorkPermitVerdict(
  intel: Partial<WorkPermitIntelResponse> | null | undefined
): ParsedWorkPermitVerdict {
  if (!intel) {
    return {
      verdict: "unknown",
      label: "Chưa kiểm tra Work Permit",
      summary: "Chọn một cầu thủ để phân tích điểm GBE và suất ESC",
      tone: "neutral",
      canUseEsc: false,
      pointsProgressPct: 0,
      gbeThreshold: DEFAULT_GBE_THRESHOLD,
    };
  }

  const points =
    typeof intel.points === "number" &&
    Number.isFinite(intel.points) &&
    intel.points >= 0
      ? intel.points
      : null;
  const pointsProgressPct =
    points !== null
      ? Math.min(100, Math.round((points / DEFAULT_GBE_THRESHOLD) * 100))
      : 0;
  const hasEscEmpty =
    typeof intel.escSlotsEmpty === "number" && intel.escSlotsEmpty > 0;
  const statusLow = (intel.status ?? "").trim().toLowerCase();
  const chanceLow = (intel.workPermitChance ?? "").trim().toLowerCase();

  const knownVerdicts: WorkPermitVerdictCode[] = [
    "granted",
    "likely",
    "esc_possible",
    "uncertain",
    "unlikely",
    "denied",
    "not_required",
    "unknown",
  ];

  let verdict: WorkPermitVerdictCode = knownVerdicts.includes(
    intel.verdict as WorkPermitVerdictCode
  )
    ? (intel.verdict as WorkPermitVerdictCode)
    : "unknown";

  if (verdict === "unknown") {
    if (
      intel.requiresPlayingWorkPermit === false ||
      statusLow.includes("not required") ||
      statusLow.includes("không cần")
    ) {
      verdict = "not_required";
    } else if (intel.wouldBeGranted === true) {
      verdict = "granted";
    } else if (intel.wouldBeGranted === false) {
      if (chanceLow.includes("esc") || statusLow.includes("esc") || hasEscEmpty) {
        verdict = "esc_possible";
      } else if (points !== null && points >= 10) {
        verdict = "uncertain";
      } else {
        verdict = "denied";
      }
    } else if (points !== null) {
      if (points >= DEFAULT_GBE_THRESHOLD) verdict = "granted";
      else if (points >= 10) verdict = "uncertain";
      else verdict = hasEscEmpty ? "esc_possible" : "unlikely";
    } else if (chanceLow.includes("unlikely") || chanceLow.includes("thấp")) {
      verdict = "unlikely";
    } else if (chanceLow.includes("likely") || chanceLow.includes("cao")) {
      verdict = "likely";
    }
  }

  const canUseEsc =
    hasEscEmpty &&
    (verdict === "esc_possible" ||
      verdict === "uncertain" ||
      verdict === "unlikely" ||
      verdict === "denied");

  const toneMap: Record<
    WorkPermitVerdictCode,
    ParsedWorkPermitVerdict["tone"]
  > = {
    granted: "emerald",
    not_required: "emerald",
    likely: "sky",
    esc_possible: "amber",
    uncertain: "amber",
    unlikely: "rose",
    denied: "rose",
    unknown: "neutral",
  };

  const defaultLabelMap: Record<WorkPermitVerdictCode, string> = {
    granted: "Đủ điều kiện cấp Work Permit",
    not_required: "Không cần Work Permit",
    likely: "Khả năng cao được cấp",
    esc_possible: "Có thể dùng suất ESC",
    uncertain: "50/50 — Cần kháng cáo / ESC",
    unlikely: "Khó được cấp Work Permit",
    denied: "Dự kiến bị từ chối",
    unknown: "Chưa đủ dữ liệu đánh giá",
  };

  const label = (intel.verdictLabel ?? "").trim() || defaultLabelMap[verdict];
  const summary =
    (intel.verdictSummary ?? "").trim() ||
    (intel.feedback ?? "").trim() ||
    (points !== null
      ? `Hiện đạt ${points}/${DEFAULT_GBE_THRESHOLD} điểm GBE`
      : "Chưa có nhận định chi tiết từ FM27");

  return {
    verdict,
    label,
    summary,
    tone: toneMap[verdict],
    canUseEsc,
    pointsProgressPct,
    gbeThreshold: DEFAULT_GBE_THRESHOLD,
  };
}

function sanitizeTempText(raw: string): string {
  return (raw ?? "").replace(/°+/g, "°").trim();
}

export function formatWeatherSummaryVi(
  weather: Partial<FixtureWeatherInfo> | null | undefined
): WeatherSummaryVi {
  if (!weather) {
    return {
      headline: "Chưa có dữ liệu thời tiết",
      tempLabel: "—",
      windLabel: "Chưa rõ gió",
      precipLabel: "Khô ráo",
      detail: "Chưa đọc được dự báo thời tiết từ trận đấu sắp tới.",
      tacticalHint: "Triển khai lối chơi tiêu chuẩn theo kế hoạch trận đấu.",
      severity: "calm",
    };
  }

  const tempC =
    typeof weather.temperatureC === "number" &&
    Number.isFinite(weather.temperatureC)
      ? Math.round(weather.temperatureC)
      : null;

  const cleanDescRaw = sanitizeTempText(weather.description ?? "");
  const cleanDesc = /^\d+$/.test(cleanDescRaw) ? "" : cleanDescRaw;
  const tempLabel = tempC !== null ? `${tempC}°C` : cleanDesc || "—";
  const windRaw = (weather.windDescription ?? "").trim();
  const windLabel = (!windRaw || /^\d+$/.test(windRaw)) ? "Gió nhẹ" : windRaw;
  const precipRawTrimmed = (weather.precipitationIntensity ?? "").trim();
  const precipRaw =
    precipRawTrimmed === "0"
      ? ""
      : precipRawTrimmed === "1"
      ? "Mưa nhẹ"
      : precipRawTrimmed === "2"
      ? "Mưa vừa"
      : precipRawTrimmed === "3"
      ? "Mưa lớn"
      : /^\d+$/.test(precipRawTrimmed)
      ? ""
      : precipRawTrimmed;
  const typeRawTrimmed = (weather.weatherType ?? "").trim();
  const typeRaw = /^\d+$/.test(typeRawTrimmed) ? "" : typeRawTrimmed;
  const forecastRawTrimmed = sanitizeTempText(weather.forecast ?? "");
  const forecastRaw = /^\d+$/.test(forecastRawTrimmed) ? "" : forecastRawTrimmed;

  const combinedLow = `${cleanDesc} ${windLabel} ${precipRaw} ${typeRaw} ${forecastRaw}`.toLowerCase();

  const isHeavyRain =
    combinedLow.includes("downpour") ||
    combinedLow.includes("heavy rain") ||
    combinedLow.includes("storm") ||
    combinedLow.includes("mưa to") ||
    combinedLow.includes("mưa lớn") ||
    combinedLow.includes("bão");
  const isRain =
    isHeavyRain ||
    combinedLow.includes("rain") ||
    combinedLow.includes("shower") ||
    combinedLow.includes("drizzle") ||
    combinedLow.includes("wet") ||
    combinedLow.includes("mưa");
  const isSnow =
    combinedLow.includes("snow") ||
    combinedLow.includes("sleet") ||
    combinedLow.includes("hail") ||
    combinedLow.includes("tuyết") ||
    combinedLow.includes("mưa đá");
  const isStrongWind =
    combinedLow.includes("gale") ||
    combinedLow.includes("gusty") ||
    combinedLow.includes("strong wind") ||
    combinedLow.includes("breezy") ||
    combinedLow.includes("gió mạnh") ||
    combinedLow.includes("gió giật") ||
    combinedLow.includes("gió to");
  const isHot = tempC !== null && tempC >= 29;
  const isCold = tempC !== null && tempC <= 3;

  let severity: WeatherSummaryVi["severity"] = "calm";
  if (isHeavyRain || isSnow || (isStrongWind && isRain) || isHot) {
    severity = "harsh";
  } else if (isRain || isStrongWind || isCold) {
    severity = "caution";
  }

  const precipLabel =
    precipRaw ||
    (isSnow
      ? "Có tuyết"
      : isHeavyRain
      ? "Mưa lớn"
      : isRain
      ? "Có mưa"
      : "Khô ráo");

  const headlineParts = [tempLabel];
  if (precipLabel && precipLabel !== "Khô ráo") headlineParts.push(precipLabel);
  if (windLabel) headlineParts.push(windLabel);
  const headline = headlineParts.filter((p) => p && p !== "—").join(" · ") || "Thời tiết ổn định";

  let tacticalHint = "Điều kiện mặt sân thuận lợi — triển khai nhịp độ và cự ly chuyền tiêu chuẩn.";
  if (isSnow || isHeavyRain) {
    tacticalHint =
      "Mặt sân trơn trượt & nặng bóng: ưu tiên chuyền ngắn an toàn, hạn chế rê dắt rủi ro và tăng dứt điểm xa thử vận may.";
  } else if (isStrongWind && isRain) {
    tacticalHint =
      "Gió lớn kèm mưa: bóng bổng khó kiểm soát — giữ bóng sệt (Low Crosses / Work Ball Into Box).";
  } else if (isStrongWind) {
    tacticalHint =
      "Gió mạnh ảnh hưởng quỹ đạo bóng bổng: ưu tiên phối hợp sệt và tạt tầm thấp.";
  } else if (isRain) {
    tacticalHint =
      "Sân ẩm giúp bóng đi nhanh hơn: thuận lợi cho lối đá chuyển trạng thái nhanh và sút chìm.";
  } else if (isHot) {
    tacticalHint =
      "Trời rất nóng (≥29°C): thể lực hao hụt nhanh — cân nhắc giảm tempo pressing và xoay tua sớm từ phút 60.";
  } else if (isCold) {
    tacticalHint =
      "Trời lạnh giá: khởi động kỹ và hạn chế giữ cầu thủ có nguy cơ chấn thương cao đá đủ 90 phút.";
  }

  const detail =
    forecastRaw ||
    [cleanDesc, precipLabel, windLabel].filter(Boolean).join(" • ") ||
    "Điều kiện thi đấu bình thường.";

  return {
    headline,
    tempLabel,
    windLabel,
    precipLabel,
    detail,
    tacticalHint,
    severity,
  };
}

export function normalizeOddsPercentages(
  odds: Partial<FixtureOddsInfo> | null | undefined
): NormalizedOdds {
  if (!odds) {
    return {
      hasOdds: false,
      homePct: 0,
      drawPct: 0,
      awayPct: 0,
      favorite: "balanced",
    };
  }

  const h =
    typeof odds.homePct === "number" && Number.isFinite(odds.homePct) && odds.homePct >= 0
      ? odds.homePct
      : 0;
  const d =
    typeof odds.drawPct === "number" && Number.isFinite(odds.drawPct) && odds.drawPct >= 0
      ? odds.drawPct
      : 0;
  const a =
    typeof odds.awayPct === "number" && Number.isFinite(odds.awayPct) && odds.awayPct >= 0
      ? odds.awayPct
      : 0;

  const total = h + d + a;
  if (total <= 0) {
    return {
      hasOdds: false,
      homePct: 0,
      drawPct: 0,
      awayPct: 0,
      favorite: "balanced",
    };
  }

  const homePct = Math.round((h / total) * 100);
  const drawPct = Math.round((d / total) * 100);
  const awayPct = Math.max(0, 100 - homePct - drawPct);

  let favorite: NormalizedOdds["favorite"] = "balanced";
  if (homePct >= awayPct + 6 && homePct >= drawPct) favorite = "home";
  else if (awayPct >= homePct + 6 && awayPct >= drawPct) favorite = "away";
  else if (drawPct > homePct && drawPct > awayPct) favorite = "draw";

  return {
    hasOdds: true,
    homePct,
    drawPct,
    awayPct,
    favorite,
  };
}
