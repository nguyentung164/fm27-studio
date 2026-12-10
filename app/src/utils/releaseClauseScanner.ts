import type {
  RamContractClauseEntry,
  RamReleaseClauseHit,
} from "../types";
import { formatMoney, matchesQuery } from "./text";

// ============================================================================
// FM27 Studio — Release Clause Scanner & Contract Clause Decoder Utilities
// ============================================================================

export const CLAUSE_TYPE_LABELS_VI: Record<string, string> = {
  // Release clauses
  min_fee_release: "Phá vỡ hợp đồng (Tối thiểu)",
  relegation_release: "Phá vỡ khi xuống hạng",
  non_promotion_release: "Phá vỡ nếu không thăng hạng",
  min_fee_release_foreign: "Phá vỡ (CLB nước ngoài)",
  min_fee_release_higher_div: "Phá vỡ (CLB hạng trên)",
  min_fee_release_domestic: "Phá vỡ (CLB trong nước)",
  min_fee_release_main_cont: "Phá vỡ (CLB cúp C1 / châu lục chính)",
  min_fee_release_any_cont: "Phá vỡ (CLB dự cúp châu lục)",
  min_fee_release_continental: "Phá vỡ (CLB dự cúp châu lục)",
  min_fee_release_domestic_higher: "Phá vỡ (CLB hạng trên trong nước)",
  min_fee_release_foreign_higher: "Phá vỡ (CLB hạng trên nước ngoài)",
  manager_release_clause: "Phá vỡ HĐ HLV",
  buy_back_clause: "Điều khoản mua lại",

  // Wage clauses
  yearly_wage_rise: "Tăng lương hằng năm",
  promotion_wage_rise: "Tăng lương khi thăng hạng",
  promotion_wage_rise_alt: "Tăng lương khi thăng hạng",
  relegation_wage_drop: "Giảm lương khi xuống hạng",
  relegation_wage_drop_alt: "Giảm lương khi xuống hạng",
  wage_rise_league_games: "Tăng lương sau số trận VĐQG",
  wage_rise_intl_caps: "Tăng lương sau số trận ĐTQG",
  wage_after_league_games: "Tăng lương sau số trận VĐQG",
  wage_after_intl_apps: "Tăng lương sau số trận ĐTQG",
  sponsor_wage_pct: "% Lương do nhà tài trợ trả",
  gate_receipts_pct: "% Doanh thu bán vé cho cầu thủ",
  match_highest_earner: "Bằng lương người cao nhất CLB",
  top_earner_clause: "Bằng lương người cao nhất CLB",
  signing_on_fee: "Phí lót tay ký HĐ",
  loyalty_bonus: "Thưởng trung thành",
  agent_fee: "Phí môi giới",

  // Sell-on & compensation clauses
  sell_on_fee_pct: "% Phí bán lại",
  sell_on_profit_pct: "% Lợi nhuận bán lại",
  sell_on_fee_percentage: "% Phí bán lại",
  sell_on_profit_percentage: "% Lợi nhuận bán lại",
  compensation_leave_pct: "% Bồi thường khi rời CLB",

  // Extension clauses
  club_option_ext: "CLB có quyền gia hạn",
  one_year_ext_games: "Gia hạn 1 năm sau đủ trận",
  one_year_ext_promoted: "Gia hạn 1 năm nếu thăng hạng",
  one_year_ext_avoid_rel: "Gia hạn 1 năm nếu trụ hạng",
  auto_ext_promoted: "Tự động gia hạn khi thăng hạng",
  ext_after_league_games: "Tự động gia hạn sau số trận",
  ext_after_promotion: "Tự động gia hạn khi thăng hạng",
  ext_avoid_relegation: "Tự động gia hạn khi trụ hạng",
  optional_contract_extension: "Quyền gia hạn hợp đồng",

  // Special / other clauses
  non_playing_job_release: "Giải phóng nếu nhận việc HLV/BHL",
  release_any_time: "Được phép ra đi bất cứ lúc nào",
  waive_manager_comp: "Miễn bồi thường nếu nhận ghế HLV",
  mls_guaranteed: "Hợp đồng đảm bảo MLS",
  injury_release: "Giải phóng hợp đồng khi chấn thương",

  // Match & landmark bonuses
  appearance_bonus: "Thưởng ra sân",
  goal_bonus: "Thưởng ghi bàn",
  clean_sheet_bonus: "Thưởng giữ sạch lưới",
  assist_bonus: "Thưởng kiến tạo",
  unused_sub_bonus: "Thưởng dự bị không vào sân",
  intl_cap_bonus: "Thưởng khoác áo ĐTQG",
  goal_landmark_bonus: "Thưởng mốc bàn thắng",
  assist_landmark_bonus: "Thưởng mốc kiến tạo",
  ga_landmark_bonus: "Thưởng mốc bàn thắng & kiến tạo",
  season_bonus_35: "Thưởng mốc mùa giải",
  season_bonus_36: "Thưởng thành tích giải đấu",
  clean_sheet_landmark_bonus: "Thưởng mốc giữ sạch lưới",
  apps_landmark_bonus: "Thưởng mốc ra sân",
  seasonal_landmark_goals: "Thưởng mốc bàn thắng mùa giải",
  seasonal_landmark_assists: "Thưởng mốc kiến tạo mùa giải",
  seasonal_landmark_clean_sheets: "Thưởng mốc giữ sạch lưới mùa giải",
  top_scorer_bonus: "Thưởng Vua phá lưới",
  team_of_year_bonus: "Thưởng Đội hình tiêu biểu",
  league_win_bonus: "Thưởng vô địch VĐQG",
  cup_win_bonus: "Thưởng vô địch Cúp",
  continental_win_bonus: "Thưởng vô địch châu lục",
  promotion_bonus: "Thưởng thăng hạng",
  avoid_relegation_bonus: "Thưởng trụ hạng",
  ucl_qualification_bonus: "Thưởng giành vé cúp châu lục",
};

export const RELEASE_CLAUSE_TYPE_OPTIONS: ReadonlyArray<{
  code: string;
  label: string;
}> = [
  { code: "all", label: "Mọi loại điều khoản" },
  { code: "min_fee_release", label: CLAUSE_TYPE_LABELS_VI.min_fee_release },
  { code: "relegation_release", label: CLAUSE_TYPE_LABELS_VI.relegation_release },
  {
    code: "non_promotion_release",
    label: CLAUSE_TYPE_LABELS_VI.non_promotion_release,
  },
  {
    code: "min_fee_release_foreign",
    label: CLAUSE_TYPE_LABELS_VI.min_fee_release_foreign,
  },
  {
    code: "min_fee_release_higher_div",
    label: CLAUSE_TYPE_LABELS_VI.min_fee_release_higher_div,
  },
  {
    code: "min_fee_release_domestic",
    label: CLAUSE_TYPE_LABELS_VI.min_fee_release_domestic,
  },
  {
    code: "min_fee_release_main_cont",
    label: CLAUSE_TYPE_LABELS_VI.min_fee_release_main_cont,
  },
  {
    code: "min_fee_release_any_cont",
    label: CLAUSE_TYPE_LABELS_VI.min_fee_release_any_cont,
  },
];

const PERCENTAGE_CLAUSE_CODES = new Set<string>([
  "yearly_wage_rise",
  "promotion_wage_rise",
  "promotion_wage_rise_alt",
  "relegation_wage_drop",
  "relegation_wage_drop_alt",
  "sponsor_wage_pct",
  "gate_receipts_pct",
  "compensation_leave_pct",
  "sell_on_fee_pct",
  "sell_on_profit_pct",
  "sell_on_fee_percentage",
  "sell_on_profit_percentage",
]);

function normalizeClauseCode(code?: string): string {
  return (code ?? "").trim().toLowerCase();
}

export function getClauseLabelVi(
  code?: string,
  fallbackLabel?: string
): string {
  const norm = normalizeClauseCode(code);
  if (norm && CLAUSE_TYPE_LABELS_VI[norm]) {
    return CLAUSE_TYPE_LABELS_VI[norm];
  }
  const cleanFallback = (fallbackLabel ?? "").trim();
  if (cleanFallback) return cleanFallback;
  if (norm) {
    return norm
      .split("_")
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  }
  return "Điều khoản khác";
}

function getLandmarkUnitVi(code: string): string {
  if (code === "ga_landmark_bonus" || code.startsWith("ga_")) {
    return "bàn + kiến tạo";
  }
  if (code.includes("clean_sheet")) return "trận sạch lưới";
  if (code.includes("goal")) return "bàn";
  if (code.includes("assist")) return "kiến tạo";
  if (
    code.includes("game") ||
    code.includes("app") ||
    code.includes("cap") ||
    code.includes("match")
  ) {
    return "trận";
  }
  return "mốc";
}

/**
 * Format a decoded FM27 contract clause or bonus into a concise Vietnamese summary.
 */
export function formatClauseSummaryVi(
  clause: RamContractClauseEntry,
  currencySymbol = "£"
): string {
  const code = normalizeClauseCode(clause.code);
  const label = getClauseLabelVi(code, clause.label);
  const value =
    typeof clause.value === "number" && Number.isFinite(clause.value)
      ? clause.value
      : 0;
  const subValue =
    typeof clause.subValue === "number" && Number.isFinite(clause.subValue)
      ? clause.subValue
      : null;

  // Match highest earner — typically no cash amount needed
  if (code === "match_highest_earner" || code === "top_earner_clause") {
    return value > 0
      ? `${label} (${formatMoney(value, currencySymbol)}/tuần)`
      : label;
  }

  // Percentage clauses (sell-on & wage rise/drop)
  const isPctClause =
    clause.category === "sell_on" ||
    PERCENTAGE_CLAUSE_CODES.has(code) ||
    code.endsWith("_pct") ||
    code.endsWith("_percentage");

  if (isPctClause) {
    const pct =
      subValue !== null && subValue > 0
        ? subValue
        : value > 0 && value <= 100
        ? value
        : null;
    if (pct !== null) {
      const sign = code.includes("drop")
        ? "-"
        : code.includes("rise")
        ? "+"
        : "";
      return `${label}: ${sign}${Math.round(pct)}%`;
    }
    if (value > 100) {
      return `${label}: ${formatMoney(value, currencySymbol)}`;
    }
    return label;
  }

  // Extension clauses (years + optional match trigger)
  if (
    clause.category === "extension" ||
    code.includes("_ext") ||
    code.startsWith("ext_") ||
    code.includes("extension")
  ) {
    const isGameTriggered =
      code.includes("game") ||
      code.includes("app") ||
      code.includes("match") ||
      code === "one_year_ext_promoted" ||
      code === "one_year_ext_avoid_rel";

    if (isGameTriggered) {
      const games =
        subValue !== null && subValue > 0
          ? Math.trunc(subValue)
          : value > 5
          ? Math.trunc(value)
          : 0;
      const years =
        value > 0 && value <= 5 && subValue !== null && subValue > 0
          ? Math.trunc(value)
          : 0;
      if (years > 0 && games > 0) {
        return `${label}: +${years} năm (${games} trận)`;
      }
      if (games > 0) {
        return `${label}: ${games} trận`;
      }
      return label;
    }

    const years =
      subValue !== null && subValue > 0 && subValue <= 10
        ? Math.trunc(subValue)
        : value > 0 && value <= 10
        ? Math.trunc(value)
        : 0;
    if (years > 0) {
      return `${label}: +${years} năm`;
    }
    return label;
  }

  // Wage increase after X games / caps
  if (
    code === "wage_after_league_games" ||
    code === "wage_after_intl_apps" ||
    code === "wage_rise_league_games" ||
    code === "wage_rise_intl_caps"
  ) {
    const parts: string[] = [];
    if (value > 0) parts.push(`${formatMoney(value, currencySymbol)}/tuần`);
    if (subValue !== null && subValue > 0) {
      parts.push(`sau ${Math.trunc(subValue)} trận`);
    }
    return parts.length > 0 ? `${label}: ${parts.join(" ")}` : label;
  }

  // Cash value + optional landmark threshold (goals, assists, clean sheets, games)
  if (value > 0 && subValue !== null && subValue > 0) {
    const unit = getLandmarkUnitVi(code);
    return `${label}: ${formatMoney(value, currencySymbol)} (${Math.trunc(
      subValue
    )} ${unit})`;
  }

  if (value > 0) {
    return `${label}: ${formatMoney(value, currencySymbol)}`;
  }

  if (subValue !== null && subValue > 0) {
    const unit = getLandmarkUnitVi(code);
    return `${label}: ${Math.trunc(subValue)} ${unit}`;
  }

  return label;
}

// ---------------------------------------------------------------------------
// Valuation & Bargain Scoring Engine
// ---------------------------------------------------------------------------

export type ReleaseClauseVerdict = "steal" | "bargain" | "fair" | "overpriced";

export const VERDICT_LABELS_VI: Readonly<Record<ReleaseClauseVerdict, string>> =
  {
    steal: "Món hời cực lớn",
    bargain: "Giá phá vỡ tốt",
    fair: "Hợp lý",
    overpriced: "Giá cao",
  };

export interface ScoredReleaseClauseHit extends RamReleaseClauseHit {
  estimatedFairValue: number;
  savingsAmount: number;
  discountPct: number;
  bargainScore: number;
  verdict: ReleaseClauseVerdict;
  verdictLabel: string;
  clauseLabelVi: string;
}

export type ReleaseClauseSortBy =
  | "bargain"
  | "fee_asc"
  | "pa_desc"
  | "ca_desc"
  | "age_asc";

export interface ReleaseClauseFilterState {
  query: string;
  maxFee: number;
  minCa: number;
  minPa: number;
  maxAge: number;
  clauseType: string;
  newgenOnly: boolean;
  onlyBargains: boolean;
  gender?: "all" | "male" | "female";
  sortBy: ReleaseClauseSortBy;
}

export const DEFAULT_RELEASE_CLAUSE_FILTER: ReleaseClauseFilterState = {
  query: "",
  maxFee: 0,
  minCa: 0,
  minPa: 0,
  maxAge: 0,
  clauseType: "all",
  newgenOnly: false,
  onlyBargains: false,
  gender: "all",
  sortBy: "bargain",
};

export interface ReleaseClausePreset {
  id: string;
  label: string;
  description: string;
  patch: Partial<ReleaseClauseFilterState>;
}

export const RELEASE_CLAUSE_PRESETS: readonly ReleaseClausePreset[] = [
  {
    id: "wonderkid_u21",
    label: "Wonderkid U21 < 25M",
    description: "Tài năng trẻ ≤ 21 tuổi, PA ≥ 145, phí phá vỡ ≤ 25M",
    patch: {
      maxAge: 21,
      minPa: 145,
      maxFee: 25_000_000,
      clauseType: "all",
      onlyBargains: false,
      sortBy: "bargain",
    },
  },
  {
    id: "superstar_pa160",
    label: "Siêu sao PA 160+ giá hời",
    description: "Đẳng cấp thế giới PA ≥ 160, phí phá vỡ ≤ 65M",
    patch: {
      minPa: 160,
      maxFee: 65_000_000,
      maxAge: 0,
      clauseType: "all",
      onlyBargains: false,
      sortBy: "bargain",
    },
  },
  {
    id: "relegation_release",
    label: "Phá vỡ khi xuống hạng",
    description: "Điều khoản giải phóng kích hoạt khi CLB xuống hạng",
    patch: {
      clauseType: "relegation_release",
      maxFee: 0,
      minPa: 0,
      maxAge: 0,
      onlyBargains: false,
      sortBy: "bargain",
    },
  },
  {
    id: "ucl_release",
    label: "CLB cúp châu lục (UCL)",
    description: "Điều khoản chỉ dành cho các CLB dự cúp châu lục chính",
    patch: {
      clauseType: "min_fee_release_main_cont",
      maxFee: 0,
      minPa: 0,
      maxAge: 0,
      onlyBargains: false,
      sortBy: "bargain",
    },
  },
];

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function getYouthPaWeight(age: number): number {
  if (age <= 19) return 0.72;
  if (age === 20) return 0.62;
  if (age === 21) return 0.52;
  if (age === 22) return 0.4;
  if (age === 23) return 0.28;
  if (age === 24) return 0.16;
  if (age === 25) return 0.08;
  return 0;
}

function getAgeValuationMultiplier(age: number): number {
  if (age <= 18) return 1.18;
  if (age === 19) return 1.2;
  if (age === 20) return 1.22;
  if (age === 21) return 1.2;
  if (age === 22) return 1.16;
  if (age === 23) return 1.12;
  if (age === 24) return 1.08;
  if (age === 25) return 1.05;
  if (age === 26) return 1.0;
  if (age === 27) return 0.94;
  if (age === 28) return 0.85;
  if (age === 29) return 0.74;
  if (age === 30) return 0.62;
  if (age === 31) return 0.5;
  if (age === 32) return 0.38;
  if (age === 33) return 0.28;
  if (age === 34) return 0.2;
  return 0.13;
}

/**
 * Deterministic FM27 market fair-value estimator driven by CA, PA, and Age.
 * Peak prime players and high-PA youth wonderkids receive smooth valuation multipliers.
 */
export function estimateFairMarketValue(
  ca: number,
  pa: number,
  age: number
): number {
  const safeCa = clamp(Number.isFinite(ca) ? ca : 0, 1, 200);
  const safePa = clamp(
    Number.isFinite(pa) ? Math.max(safeCa, pa) : safeCa,
    1,
    200
  );
  const safeAge =
    Number.isFinite(age) && age > 0 ? clamp(Math.trunc(age), 15, 45) : 24;

  const headroom = Math.max(0, safePa - safeCa);
  const effectiveAbility = safeCa + headroom * getYouthPaWeight(safeAge);

  let baseValue: number;
  if (effectiveAbility <= 90) {
    baseValue = 200_000 + Math.max(0, effectiveAbility - 55) * 22_000;
  } else {
    baseValue = 1_000_000 * Math.pow(1.0615, effectiveAbility - 90);
  }

  const rawValue = Math.min(
    220_000_000,
    baseValue * getAgeValuationMultiplier(safeAge)
  );

  if (rawValue >= 1_000_000) {
    return Math.round(rawValue / 50_000) * 50_000;
  }
  return Math.max(100_000, Math.round(rawValue / 10_000) * 10_000);
}

function computeHiddenMentalReliabilityPoints(
  professionalism?: number,
  consistency?: number,
  injuryProneness?: number
): number {
  const hasProf =
    typeof professionalism === "number" &&
    Number.isFinite(professionalism) &&
    professionalism > 0;
  const hasCons =
    typeof consistency === "number" &&
    Number.isFinite(consistency) &&
    consistency > 0;
  const hasInj =
    typeof injuryProneness === "number" &&
    Number.isFinite(injuryProneness) &&
    injuryProneness > 0;

  if (!hasProf && !hasCons && !hasInj) {
    return 6;
  }

  const profDelta = hasProf
    ? ((clamp(professionalism!, 1, 20) - 10) / 10) * 4
    : 0;
  const consDelta = hasCons
    ? ((clamp(consistency!, 1, 20) - 10) / 10) * 4
    : 0;
  const injDelta = hasInj
    ? ((10 - clamp(injuryProneness!, 1, 20)) / 10) * 4
    : 0;

  return clamp(6 + profDelta + consDelta + injDelta, 0, 12);
}

/**
 * Score a raw RAM release clause hit with estimated fair value, savings,
 * clamped discount percentage (-200..99), bargain score (0..100), and Vietnamese verdict.
 */
export function scoreReleaseClauseHit(
  hit: RamReleaseClauseHit
): ScoredReleaseClauseHit {
  const safeFee =
    typeof hit.releaseFee === "number" && Number.isFinite(hit.releaseFee)
      ? Math.max(0, hit.releaseFee)
      : 0;
  const safeAge =
    typeof hit.age === "number" && Number.isFinite(hit.age) && hit.age > 0
      ? Math.trunc(hit.age)
      : 24;
  const safeCa =
    typeof hit.ca === "number" && Number.isFinite(hit.ca) ? hit.ca : 0;
  const safePa =
    typeof hit.pa === "number" && Number.isFinite(hit.pa)
      ? Math.max(safeCa, hit.pa)
      : safeCa;

  const estimatedFairValue = estimateFairMarketValue(safeCa, safePa, safeAge);
  const savingsAmount = estimatedFairValue - safeFee;

  const rawDiscountPct =
    estimatedFairValue > 0
      ? Math.round(((estimatedFairValue - safeFee) / estimatedFairValue) * 100)
      : 0;
  const discountPct = clamp(rawDiscountPct, -200, 99);

  // Bargain score components (0..100 total):
  // 1. Discount ratio: 0..50
  const discountPoints =
    discountPct >= 0
      ? clamp(22 + discountPct * 0.42, 0, 50)
      : clamp(22 + discountPct * 0.25, 0, 22);

  // 2. PA quality: 0..25
  const paPoints = clamp(((safePa - 110) / 75) * 25, 0, 25);

  // 3. Age upside: 0..13
  let agePoints = 0;
  if (safeAge <= 20) agePoints = 13;
  else if (safeAge <= 23) agePoints = 10;
  else if (safeAge <= 26) agePoints = 7;
  else if (safeAge <= 29) agePoints = 3;

  // 4. Hidden mental & physical reliability: 0..12
  const hiddenPoints = computeHiddenMentalReliabilityPoints(
    hit.professionalism,
    hit.consistency,
    hit.injuryProneness
  );

  const bargainScore = Math.round(
    clamp(discountPoints + paPoints + agePoints + hiddenPoints, 0, 100)
  );

  let verdict: ReleaseClauseVerdict;
  if (discountPct >= 35 || (discountPct >= 25 && bargainScore >= 78)) {
    verdict = "steal";
  } else if (discountPct >= 15 || (discountPct >= 8 && bargainScore >= 65)) {
    verdict = "bargain";
  } else if (discountPct >= -15) {
    verdict = "fair";
  } else {
    verdict = "overpriced";
  }

  return {
    ...hit,
    estimatedFairValue,
    savingsAmount,
    discountPct,
    bargainScore,
    verdict,
    verdictLabel: VERDICT_LABELS_VI[verdict],
    clauseLabelVi: getClauseLabelVi(hit.clauseCode, hit.clauseLabel),
  };
}

/**
 * Filter, score, and sort raw release clause hits according to the active scanner filter state.
 */
export function filterAndSortReleaseClauses(
  hits: readonly RamReleaseClauseHit[],
  filter: ReleaseClauseFilterState
): ScoredReleaseClauseHit[] {
  if (!Array.isArray(hits) || hits.length === 0) return [];

  const normClauseType = normalizeClauseCode(filter.clauseType);
  const hasClauseFilter = Boolean(normClauseType && normClauseType !== "all");
  const query = (filter.query ?? "").trim();

  const scored: ScoredReleaseClauseHit[] = [];

  for (const hit of hits) {
    if (!hit) continue;

    if (filter.maxFee > 0 && hit.releaseFee > filter.maxFee) continue;
    if (filter.minCa > 0 && hit.ca < filter.minCa) continue;
    if (filter.minPa > 0 && hit.pa < filter.minPa) continue;
    if (filter.maxAge > 0 && hit.age > filter.maxAge) continue;
    if (filter.newgenOnly && !hit.isNewgen) continue;
    if (filter.gender === "male" && hit.isFemale) continue;
    if (filter.gender === "female" && !hit.isFemale) continue;

    if (hasClauseFilter) {
      if (normalizeClauseCode(hit.clauseCode) !== normClauseType) continue;
    }

    const item = scoreReleaseClauseHit(hit);

    if (
      filter.onlyBargains &&
      item.verdict !== "steal" &&
      item.verdict !== "bargain"
    ) {
      continue;
    }

    if (query) {
      const haystack = `${item.name} ${item.clubName} ${item.clauseLabelVi} ${item.clauseCode} ${item.uid}`;
      if (!matchesQuery(haystack, query)) continue;
    }

    scored.push(item);
  }

  scored.sort((a, b) => {
    switch (filter.sortBy) {
      case "fee_asc":
        return (
          a.releaseFee - b.releaseFee ||
          b.pa - a.pa ||
          b.bargainScore - a.bargainScore
        );
      case "pa_desc":
        return (
          b.pa - a.pa ||
          b.bargainScore - a.bargainScore ||
          a.releaseFee - b.releaseFee
        );
      case "ca_desc":
        return (
          b.ca - a.ca ||
          b.pa - a.pa ||
          a.releaseFee - b.releaseFee
        );
      case "age_asc":
        return (
          a.age - b.age ||
          b.pa - a.pa ||
          a.releaseFee - b.releaseFee
        );
      case "bargain":
      default:
        return (
          b.bargainScore - a.bargainScore ||
          b.discountPct - a.discountPct ||
          b.pa - a.pa ||
          a.releaseFee - b.releaseFee
        );
    }
  });

  return scored;
}

export interface ReleaseClauseSummary {
  total: number;
  stealCount: number;
  bargainCount: number;
  wonderkidCount: number;
  cheapestEliteFee: number | null;
  avgDiscountPct: number;
  avgBargainDiscountPct: number;
}

/**
 * Summarize KPI statistics across a list of scored release clauses.
 */
export function summarizeReleaseClauses(
  items: readonly ScoredReleaseClauseHit[]
): ReleaseClauseSummary {
  if (!Array.isArray(items) || items.length === 0) {
    return {
      total: 0,
      stealCount: 0,
      bargainCount: 0,
      wonderkidCount: 0,
      cheapestEliteFee: null,
      avgDiscountPct: 0,
      avgBargainDiscountPct: 0,
    };
  }

  let stealCount = 0;
  let bargainCount = 0;
  let bargainDiscountSum = 0;
  let wonderkidCount = 0;
  let cheapestEliteFee: number | null = null;
  let discountSum = 0;

  for (const item of items) {
    if (item.verdict === "steal") stealCount += 1;
    if (item.verdict === "steal" || item.verdict === "bargain") {
      bargainCount += 1;
      bargainDiscountSum += item.discountPct;
    }
    if (item.age > 0 && item.age <= 21 && item.pa >= 145) {
      wonderkidCount += 1;
    }
    if (item.pa >= 155 && item.releaseFee > 0) {
      if (cheapestEliteFee === null || item.releaseFee < cheapestEliteFee) {
        cheapestEliteFee = item.releaseFee;
      }
    }
    discountSum += item.discountPct;
  }

  return {
    total: items.length,
    stealCount,
    bargainCount,
    wonderkidCount,
    cheapestEliteFee,
    avgDiscountPct: Math.round(discountSum / items.length),
    avgBargainDiscountPct:
      bargainCount > 0 ? Math.round(bargainDiscountSum / bargainCount) : 0,
  };
}
