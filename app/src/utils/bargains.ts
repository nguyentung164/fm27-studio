import type { ScanItem } from "../types";
import { matchesGenderFilter, type GenderFilter } from "./gender";
import { compareBySortRules, type SortDirection, type SortRule } from "./tableSort";
import { matchesQuery } from "./text";

export type BargainMode =
  | "all"
  | "release_clause"
  | "expiring"
  | "free"
  | "unhappy"
  | "undervalued";

export type BargainSortField =
  | "bargainScore"
  | "pa"
  | "ca"
  | "gap"
  | "age"
  | "estimatedValueMax"
  | "releaseClause"
  | "valueDiscountPct"
  | "monthsLeft"
  | "wage";

export interface BargainItem {
  refKey: string;
  uid: number;
  dbIdx: number;
  name: string;
  age: number;
  isFemale?: boolean;
  position: string;
  club: string;
  nationality: string;
  ca: number;
  pa: number;
  gap: number;
  valueRange: string;
  estimatedValueMax: number;
  wage: number;
  contractExpiry: string;
  monthsLeft: number;
  releaseClause: number;
  releaseClauseType: string;
  valueDiscountPct: number;
  isUnhappy: boolean;
  isTransferListed: boolean;
  isFreeAgent: boolean;
  consistency: number;
  importantMatches: number;
  professionalism: number;
  injuryProneness: number;
  bargainScore: number;
  bargainTags: string[];
}

export interface BargainsResponse {
  ok: boolean;
  error?: string;
  mode: BargainMode;
  gameDate: string;
  ramTurbo?: boolean;
  ramScanMs?: number;
  elapsedMs?: number;
  scanned: number;
  count: number;
  items: BargainItem[];
  isFallback?: boolean;
}

export interface ExtendedDbTableMeta {
  tableType: number;
  key: string;
  name: string;
  label: string;
  category: "core" | "extended" | "history";
  icon: string;
  nativeSearch: boolean;
  description: string;
}

export interface BargainFilterState {
  mode: BargainMode;
  query: string;
  gender?: GenderFilter;
  maxAge: number;
  minPa: number;
  maxFee: number;
  contractMonths: number;
  sortBy: BargainSortField;
  sortDir: "asc" | "desc";
  sortRules?: readonly SortRule<BargainSortField>[];
}

export interface BargainSummaryStats {
  totalCount: number;
  releaseClauseCount: number;
  avgDiscountPct: number;
  bestDiscountItem: BargainItem | null;
  expiringCount: number;
  bosmanCount: number;
  freeAgentCount: number;
  unhappyCount: number;
  wonderkidCount: number;
  topScore: number;
  topItem: BargainItem | null;
}

export interface BargainTagMeta {
  label: string;
  shortLabel: string;
  className: string;
}

export type BargainBannerKind = "none" | "legacy_v5" | "v6_error";

export interface BargainBridgeStateInput {
  connected: boolean;
  bridgeVersion?: string;
  liveResponse: BargainsResponse | null;
  scanError?: string | null;
  loading: boolean;
  hasTriggeredLive: boolean;
}

export interface BargainBridgeState {
  isV6Bridge: boolean;
  isLegacyBridge: boolean;
  isLegacyBridgeUnsupported: boolean;
  showLegacyFallbackWarning: boolean;
  bannerKind: BargainBannerKind;
  isInitialScanning: boolean;
  versionBadgeLabel: string;
  releaseClauseEmptySubtitle: string;
}

export function isBridgeV6OrNewer(version?: string): boolean {
  if (!version) return false;
  const match = version.trim().match(/^v?(\d+)/i);
  if (!match) return false;
  return Number(match[1]) >= 6;
}

export function isLegacyBridgeUnsupportedError(error?: string | null): boolean {
  if (!error) return false;
  return /\b404\b|not\s+found|unsupported|unknown\s+endpoint|legacy\s+bridge/i.test(
    error
  );
}

export function resolveBargainBridgeState(
  input: BargainBridgeStateInput
): BargainBridgeState {
  const trimmedVersion = (input.bridgeVersion ?? "").trim();
  const normalizedVersion = trimmedVersion.replace(/^v/i, "");
  const hasKnownVersion = normalizedVersion.length > 0;
  const isV6Bridge = isBridgeV6OrNewer(trimmedVersion);
  const isLegacyBridge = input.connected && hasKnownVersion && !isV6Bridge;

  const liveFailedWithLegacyError =
    Boolean(input.liveResponse && !input.liveResponse.ok) &&
    isLegacyBridgeUnsupportedError(input.liveResponse?.error);
  const scanFailedWithLegacyError = isLegacyBridgeUnsupportedError(
    input.scanError
  );
  const isLegacyBridgeUnsupported =
    !isV6Bridge && (liveFailedWithLegacyError || scanFailedWithLegacyError);

  const showLegacyFallbackWarning =
    !isV6Bridge && (isLegacyBridge || isLegacyBridgeUnsupported);

  const hasLiveV6Data = Boolean(
    input.liveResponse && input.liveResponse.ok && !input.liveResponse.isFallback
  );
  const isInitialScanning = input.loading && !hasLiveV6Data;

  const hasV6ScanProblem =
    isV6Bridge &&
    input.hasTriggeredLive &&
    !input.loading &&
    (Boolean(input.scanError) ||
      Boolean(input.liveResponse && !input.liveResponse.ok));

  const bannerKind: BargainBannerKind = showLegacyFallbackWarning
    ? "legacy_v5"
    : hasV6ScanProblem
      ? "v6_error"
      : "none";

  const versionBadgeLabel = hasKnownVersion
    ? `Live C++ v${normalizedVersion}`
    : "FM27 Studio v6.0";

  let releaseClauseEmptySubtitle: string;
  if (isV6Bridge) {
    if (isInitialScanning) {
      releaseClauseEmptySubtitle = "Đang quét điều khoản phá vỡ từ FM27...";
    } else if (hasLiveV6Data) {
      releaseClauseEmptySubtitle = "Không phát hiện phí phá vỡ phù hợp bộ lọc";
    } else {
      releaseClauseEmptySubtitle = "Nhấn Quét Hàng Hời để quét điều khoản phá vỡ";
    }
  } else {
    releaseClauseEmptySubtitle = "Quét với Bridge v6.0 để hiện phí phá vỡ";
  }

  return {
    isV6Bridge,
    isLegacyBridge,
    isLegacyBridgeUnsupported,
    showLegacyFallbackWarning,
    bannerKind,
    isInitialScanning,
    versionBadgeLabel,
    releaseClauseEmptySubtitle,
  };
}

export const EXTENDED_DB_TABLES: ExtendedDbTableMeta[] = [
  {
    tableType: 21,
    key: "Stadium",
    name: "Stadium",
    label: "Sân vận động",
    category: "extended",
    icon: "building",
    nativeSearch: true,
    description: "Sức chứa, mặt cỏ, năm xây dựng và thông số sân bãi",
  },
  {
    tableType: 0,
    key: "Award",
    name: "Award",
    label: "Giải thưởng",
    category: "extended",
    icon: "trophy",
    nativeSearch: true,
    description: "Quả bóng vàng, Chiếc giày vàng và các danh hiệu giải đấu",
  },
  {
    tableType: 18,
    key: "Derby",
    name: "Derby",
    label: "Cặp trận Derby",
    category: "extended",
    icon: "flame",
    nativeSearch: false,
    description: "Các trận cầu kình địch lịch sử giữa những CLB",
  },
  {
    tableType: 6,
    key: "Injury",
    name: "Injury",
    label: "Loại chấn thương",
    category: "extended",
    icon: "heart-pulse",
    nativeSearch: false,
    description: "Danh mục chấn thương, mức độ nghiêm trọng và thời gian hồi phục",
  },
  {
    tableType: 2,
    key: "City",
    name: "City",
    label: "Thành phố",
    category: "extended",
    icon: "map-pin",
    nativeSearch: false,
    description: "Tọa độ địa lý, dân số, sức hút và khí hậu thành phố",
  },
  {
    tableType: 7,
    key: "MediaSource",
    name: "MediaSource",
    label: "Kênh truyền thông",
    category: "extended",
    icon: "newspaper",
    nativeSearch: true,
    description: "Báo chí, nhà đài và nguồn tin bóng đá trong save",
  },
  {
    tableType: 8,
    key: "Language",
    name: "Language",
    label: "Ngôn ngữ",
    category: "extended",
    icon: "languages",
    nativeSearch: true,
    description: "Danh mục ngôn ngữ ảnh hưởng tới hòa nhập đội hình",
  },
  {
    tableType: 5,
    key: "Continent",
    name: "Continent",
    label: "Châu lục",
    category: "extended",
    icon: "globe",
    nativeSearch: true,
    description: "Liên đoàn châu lục (UEFA, CONMEBOL, AFC, CAF...)",
  },
  {
    tableType: 19,
    key: "Region",
    name: "Region",
    label: "Khu vực địa lý",
    category: "extended",
    icon: "compass",
    nativeSearch: true,
    description: "Phân vùng scouting và khu vực địa lý trên thế giới",
  },
  {
    tableType: 47,
    key: "LocalRegion",
    name: "LocalRegion",
    label: "Vùng địa phương",
    category: "extended",
    icon: "map-pin",
    nativeSearch: false,
    description: "Tiểu vùng địa lý, nơi sinh và nguồn đào tạo cầu thủ địa phương",
  },
  {
    tableType: 27,
    key: "Weather",
    name: "Weather",
    label: "Thời tiết",
    category: "extended",
    icon: "cloud-sun",
    nativeSearch: false,
    description: "Mẫu thời tiết theo mùa ảnh hưởng điều kiện thi đấu",
  },
  {
    tableType: 56,
    key: "Agreement",
    name: "Agreement",
    label: "Hiệp định & Luật",
    category: "extended",
    icon: "file-text",
    nativeSearch: true,
    description: "Hiệp định EU, giấy phép lao động và quy chế chuyển nhượng",
  },
  {
    tableType: 41,
    key: "CurrencyRecord",
    name: "CurrencyRecord",
    label: "Tiền tệ",
    category: "extended",
    icon: "scale",
    nativeSearch: false,
    description: "Đơn vị tiền tệ và tỷ giá hối đoái trong nền kinh tế FM27",
  },
  {
    tableType: 4,
    key: "Colour",
    name: "Colour",
    label: "Bảng màu CLB",
    category: "extended",
    icon: "tag",
    nativeSearch: false,
    description: "Bảng mã màu chuẩn hệ thống dùng cho CLB và giải đấu",
  },
  {
    tableType: 24,
    key: "Team",
    name: "Team",
    label: "Đội bóng (B / U21 / Nữ)",
    category: "core",
    icon: "users",
    nativeSearch: true,
    description: "Từng đội hình riêng biệt (Đội 1, U21, U18, Đội B, Đội nữ)",
  },
  {
    tableType: 1,
    key: "Person",
    name: "Person",
    label: "Cầu thủ & Nhân sự",
    category: "core",
    icon: "users",
    nativeSearch: true,
    description: "Toàn bộ cầu thủ, HLV, tuyển trạch viên và chủ tịch",
  },
  {
    tableType: 3,
    key: "Club",
    name: "Club",
    label: "Câu lạc bộ",
    category: "core",
    icon: "shield",
    nativeSearch: true,
    description: "Tài chính, danh tiếng, cơ sở vật chất và đội hình CLB",
  },
  {
    tableType: 25,
    key: "Comp",
    name: "Comp",
    label: "Giải đấu",
    category: "core",
    icon: "medal",
    nativeSearch: true,
    description: "Giải VĐQG, cúp châu lục và hệ thống giải thưởng",
  },
  {
    tableType: 10,
    key: "Nation",
    name: "Nation",
    label: "Quốc gia",
    category: "core",
    icon: "flag",
    nativeSearch: true,
    description: "Liên đoàn quốc gia, chỉ số đào tạo trẻ và danh tiếng",
  },
  {
    tableType: 9,
    key: "NationalTeamContainer",
    name: "NationalTeamContainer",
    label: "Đội tuyển QG",
    category: "core",
    icon: "flag",
    nativeSearch: true,
    description: "Đội tuyển quốc gia các cấp độ (ĐTQG, U21, U19)",
  },
  {
    tableType: 14,
    key: "PlayingHistory",
    name: "PlayingHistory",
    label: "Lịch sử thi đấu",
    category: "history",
    icon: "file-text",
    nativeSearch: false,
    description: "Bản ghi lịch sử ra sân, bàn thắng và chuyển nhượng theo mùa",
  },
  {
    tableType: 44,
    key: "NonPlayingHistory",
    name: "NonPlayingHistory",
    label: "Lịch sử huấn luyện",
    category: "history",
    icon: "file-text",
    nativeSearch: false,
    description: "Lịch sử dẫn dắt và công tác của HLV/nhân sự qua các mùa",
  },
  {
    tableType: 12,
    key: "AwardHistory",
    name: "AwardHistory",
    label: "Lịch sử giải thưởng",
    category: "history",
    icon: "award",
    nativeSearch: false,
    description: "Danh sách các cá nhân/đội bóng từng giành giải thưởng",
  },
  {
    tableType: 26,
    key: "CompHistory",
    name: "CompHistory",
    label: "Lịch sử giải đấu",
    category: "history",
    icon: "trophy",
    nativeSearch: false,
    description: "Đội vô địch, á quân và bảng vàng lịch sử từng mùa giải",
  },
  {
    tableType: 22,
    key: "StadiumChange",
    name: "StadiumChange",
    label: "Lịch sử đổi sân",
    category: "history",
    icon: "building",
    nativeSearch: false,
    description: "Kế hoạch xây sân mới, mở rộng hoặc chuyển sân vận động",
  },
  {
    tableType: 23,
    key: "StageName",
    name: "StageName",
    label: "Tên vòng đấu",
    category: "history",
    icon: "medal",
    nativeSearch: false,
    description: "Tên các vòng bảng, tứ kết, bán kết, chung kết giải đấu",
  },
  {
    tableType: 57,
    key: "FixtureName",
    name: "FixtureName",
    label: "Tên trận đấu đặc biệt",
    category: "history",
    icon: "flame",
    nativeSearch: false,
    description: "Tên các trận chung kết, siêu cúp và sự kiện đặc biệt",
  },
  {
    tableType: 35,
    key: "PlayerType",
    name: "PlayerType",
    label: "Phân loại cầu thủ",
    category: "history",
    icon: "users",
    nativeSearch: false,
    description: "Các nhóm phân loại cầu thủ nội bộ trong cơ sở dữ liệu",
  },
  {
    tableType: 28,
    key: "RemovedRecord",
    name: "RemovedRecord",
    label: "Bản ghi đã gỡ",
    category: "history",
    icon: "file-text",
    nativeSearch: false,
    description: "Danh mục bản ghi lịch sử đã đánh dấu loại bỏ trong DB",
  },
];

export function resolveEffectivePa(rawPa: number): number {
  if (!Number.isFinite(rawPa)) return 0;
  if (rawPa >= 0) return Math.round(rawPa);
  // FM dynamic PA bands (-10..-1) midpoint mapping
  const dynamicMap: Record<number, number> = {
    [-10]: 185,
    [-95]: 175,
    [-9]: 165,
    [-85]: 155,
    [-8]: 145,
    [-75]: 135,
    [-7]: 125,
    [-65]: 115,
    [-6]: 105,
    [-55]: 95,
    [-5]: 85,
    [-45]: 75,
    [-4]: 65,
    [-35]: 55,
    [-3]: 45,
    [-25]: 35,
    [-2]: 25,
    [-15]: 15,
    [-1]: 10,
  };
  return dynamicMap[Math.round(rawPa)] ?? 130;
}

export function parseMoneySegment(raw: string): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/\u00a0/g, " ").trim();
  if (!cleaned || /^(-|--|none|n\/a|not for sale)$/i.test(cleaned)) return 0;
  const beforeSlash = cleaned.split("/")[0]?.trim() ?? cleaned;
  const match = beforeSlash.match(/(\d+(?:[.,]\d+)?)\s*([BMK])?/i);
  if (!match) return 0;

  let numStr = match[1];
  const suffix = (match[2] ?? "").toUpperCase();
  const mult =
    suffix === "B"
      ? 1_000_000_000
      : suffix === "M"
        ? 1_000_000
        : suffix === "K"
          ? 1_000
          : 1;

  if (numStr.includes(",") && numStr.includes(".")) {
    if (numStr.lastIndexOf(",") > numStr.lastIndexOf(".")) {
      numStr = numStr.replace(/\./g, "").replace(",", ".");
    } else {
      numStr = numStr.replace(/,/g, "");
    }
  } else if (numStr.includes(",")) {
    const parts = numStr.split(",");
    if (parts.length === 2 && parts[1].length <= 2 && mult > 1) {
      numStr = numStr.replace(",", ".");
    } else {
      numStr = numStr.replace(/,/g, "");
    }
  }

  const parsed = Number(numStr);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  return Math.round(parsed * mult);
}

export function parseTransferValueMaxFromText(rangeText?: string): number {
  if (!rangeText) return 0;
  const trimmed = rangeText.trim();
  if (!trimmed || /not for sale/i.test(trimmed)) return 0;
  const segments = trimmed.split(/[-–—]/);
  let maxVal = 0;
  for (const seg of segments) {
    const v = parseMoneySegment(seg);
    if (v > maxVal) maxVal = v;
  }
  return maxVal;
}

const MONTH_ABBR: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

function parseLooseDate(raw?: string): { y: number; m: number; d: number } | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;

  // ISO YYYY-MM-DD
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    if (y >= 2020 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return { y, m, d };
    }
    return null;
  }

  // DD/MM/YYYY
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (y >= 2020 && y <= 2100 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return { y, m, d };
    }
    return null;
  }

  // "30 Jun 2027" or "Jun 2027"
  const textMatch = s.match(/(?:(\d{1,2})\s+)?([A-Za-z]{3,9})\s+(\d{4})/);
  if (textMatch) {
    const d = textMatch[1] ? Number(textMatch[1]) : 30;
    const mKey = textMatch[2].slice(0, 3).toLowerCase();
    const m = MONTH_ABBR[mKey];
    const y = Number(textMatch[3]);
    if (m && y >= 2020 && y <= 2100) {
      return { y, m, d: Math.min(31, Math.max(1, d)) };
    }
  }

  return null;
}

export function computeMonthsLeft(
  contractExpiry?: string,
  gameDate?: string
): number {
  const end = parseLooseDate(contractExpiry);
  if (!end) return -1;
  const ref = parseLooseDate(gameDate) ?? {
    y: new Date().getFullYear(),
    m: new Date().getMonth() + 1,
    d: new Date().getDate(),
  };
  let months = (end.y - ref.y) * 12 + (end.m - ref.m);
  if (end.d < ref.d) months -= 1;
  return Math.max(0, months);
}

function estimateFairMarketValue(ca: number, effPa: number, age: number): number {
  const anchor = Math.max(ca, effPa - 10);
  if (anchor < 110) return 1_000_000;
  let base = 2_000_000;
  if (anchor >= 170) base = 75_000_000;
  else if (anchor >= 160) base = 52_000_000;
  else if (anchor >= 150) base = 34_000_000;
  else if (anchor >= 140) base = 20_000_000;
  else if (anchor >= 130) base = 11_000_000;
  else if (anchor >= 120) base = 5_000_000;

  if (age > 0 && age <= 21 && effPa >= 150) base *= 1.35;
  else if (age >= 31) base *= 0.45;
  else if (age >= 29) base *= 0.7;
  return Math.round(base);
}

/**
 * Smart live fallback when running on Bridge v5.3.x (before restarting FM27 for v6.0).
 * Analyzes live Genie Scout `scanItems` to surface expiring contracts, free agents,
 * undervalued high-PA players, and wonderkid value steals.
 */
export function buildFallbackBargainsFromScan(
  scanItems: ScanItem[],
  gameDate: string
): BargainsResponse {
  const safeGameDate = gameDate || "";
  const players = (scanItems ?? []).filter(
    (it) =>
      it &&
      (it.kind === "player" || it.isPlayer) &&
      (it.ca ?? 0) > 0 &&
      Boolean(it.name)
  );

  const items: BargainItem[] = [];

  for (const p of players) {
    const ca = p.ca ?? 0;
    const rawPa = p.pa ?? ca;
    const effPa = resolveEffectivePa(rawPa);
    const gap = Math.max(0, effPa - ca);
    const age = p.age ?? 0;
    const club = (p.clubName ?? "").trim();
    const contractExpiry = (p.contractExpiry ?? "").trim();
    const isFreeAgent =
      Boolean(p.isUnemployed) || (!club && !contractExpiry);
    const monthsLeft = isFreeAgent
      ? -1
      : computeMonthsLeft(contractExpiry, safeGameDate);
    const valueRange = (p.value ?? "").trim();
    const estimatedValueMax = parseTransferValueMaxFromText(valueRange);
    const wage =
      typeof p.wage === "number"
        ? p.wage
        : parseMoneySegment(String(p.wage ?? ""));

    const consistency = p.consistency ?? 0;
    const importantMatches = p.importantMatches ?? 0;
    const professionalism = p.professionalism ?? 0;
    const injuryProneness = p.injuryProneness ?? 0;

    const fairVal = estimateFairMarketValue(ca, effPa, age);
    const isUndervalued =
      !isFreeAgent &&
      estimatedValueMax > 0 &&
      (effPa >= 125 || ca >= 125) &&
      estimatedValueMax <= fairVal * 0.65;

    const isWonderkid = age > 0 && age <= 21 && effPa >= 150;
    const isExpiring = !isFreeAgent && monthsLeft >= 0 && monthsLeft <= 12;

    const bargainTags: string[] = [];
    if (isFreeAgent) bargainTags.push("free_agent");
    if (isExpiring) bargainTags.push("expiring");
    if (isWonderkid) bargainTags.push("wonderkid");
    if (isUndervalued) bargainTags.push("undervalued");

    // Compute Bargain Score (0..100)
    let score = 0;
    if (effPa >= 180) score += 22;
    else if (effPa >= 170) score += 19;
    else if (effPa >= 160) score += 16;
    else if (effPa >= 150) score += 13;
    else if (effPa >= 140) score += 10;
    else if (effPa >= 130) score += 7;
    else if (effPa >= 120) score += 4;
    else score += 1;

    if (isWonderkid) score += 9;
    else if (age > 0 && age <= 24 && effPa >= 145) score += 6;
    else if (ca >= 145) score += 6;
    else if (ca >= 130) score += 4;

    if (gap >= 25 && age > 0 && age <= 22) score += 4;
    else if (gap >= 15 && age > 0 && age <= 23) score += 2;

    let dealPts = 0;
    if (isFreeAgent) {
      dealPts =
        effPa >= 145 || ca >= 135
          ? 34
          : effPa >= 130 || ca >= 120
            ? 26
            : 16;
    } else if (isExpiring) {
      dealPts = monthsLeft <= 6 ? 30 : 22;
    }
    if (isUndervalued && fairVal > 0 && estimatedValueMax > 0) {
      const ratio = estimatedValueMax / fairVal;
      const uvPts = ratio <= 0.35 ? 25 : ratio <= 0.5 ? 19 : 14;
      dealPts = Math.max(dealPts, uvPts);
    }
    score += Math.min(48, dealPts);

    if (consistency >= 15) score += 5;
    else if (consistency >= 12) score += 2;
    if (importantMatches >= 15) score += 5;
    else if (importantMatches >= 12) score += 2;
    if (professionalism >= 15) score += 6;
    else if (professionalism >= 12) score += 3;
    if (injuryProneness >= 16) score -= 8;
    else if (injuryProneness >= 13) score -= 4;

    score = Math.max(0, Math.min(100, score));

    // Only keep meaningful bargains in fallback mode
    if (bargainTags.length === 0 && score < 50) continue;

    items.push({
      refKey: p.refKey,
      uid: p.uid,
      dbIdx: p.index,
      name: p.name,
      age,
      isFemale: Boolean(p.isFemale),
      position: p.position ?? "",
      club,
      nationality: p.nationality ?? "",
      ca,
      pa: rawPa,
      gap,
      valueRange,
      estimatedValueMax,
      wage,
      contractExpiry,
      monthsLeft,
      releaseClause: 0,
      releaseClauseType: "",
      valueDiscountPct:
        isUndervalued && fairVal > estimatedValueMax
          ? Math.min(95, Math.round(((fairVal - estimatedValueMax) / fairVal) * 100))
          : 0,
      isUnhappy: false,
      isTransferListed: false,
      isFreeAgent,
      consistency,
      importantMatches,
      professionalism,
      injuryProneness,
      bargainScore: score,
      bargainTags,
    });
  }

  items.sort((a, b) => {
    if (b.bargainScore !== a.bargainScore) return b.bargainScore - a.bargainScore;
    if (b.valueDiscountPct !== a.valueDiscountPct)
      return b.valueDiscountPct - a.valueDiscountPct;
    return resolveEffectivePa(b.pa) - resolveEffectivePa(a.pa);
  });

  return {
    ok: true,
    mode: "all",
    gameDate: safeGameDate,
    scanned: players.length,
    count: items.length,
    items,
    isFallback: true,
  };
}

export function filterAndSortBargains(
  items: BargainItem[],
  filter: BargainFilterState
): BargainItem[] {
  const filtered = (items ?? []).filter((item) => {
    if (filter.gender && filter.gender !== "all") {
      if (!matchesGenderFilter({ isFemale: item.isFemale, name: item.name, kind: "person" }, filter.gender)) {
        return false;
      }
    }

    if (filter.maxAge > 0 && item.age > 0 && item.age > filter.maxAge) {
      return false;
    }

    const effPa = resolveEffectivePa(item.pa);
    if (filter.minPa > 0 && effPa < filter.minPa) {
      return false;
    }

    const effectiveFee = item.isFreeAgent
      ? 0
      : item.releaseClause > 0
        ? item.releaseClause
        : item.estimatedValueMax;

    if (
      filter.maxFee > 0 &&
      !item.isFreeAgent &&
      !(item.monthsLeft >= 0 && item.monthsLeft <= 6) &&
      effectiveFee > filter.maxFee
    ) {
      return false;
    }

    switch (filter.mode) {
      case "release_clause":
        if (item.releaseClause <= 0) return false;
        break;
      case "expiring":
        if (
          item.isFreeAgent ||
          item.monthsLeft < 0 ||
          item.monthsLeft > (filter.contractMonths || 12)
        ) {
          return false;
        }
        break;
      case "free":
        if (!item.isFreeAgent) return false;
        break;
      case "unhappy":
        if (!item.isUnhappy && !item.isTransferListed) return false;
        break;
      case "undervalued":
        if (
          !item.bargainTags.includes("undervalued") &&
          item.valueDiscountPct < 15
        ) {
          return false;
        }
        break;
      case "all":
      default:
        break;
    }

    if (filter.query.trim()) {
      const hay = `${item.name} ${item.club} ${item.position} ${item.nationality} ${item.releaseClauseType}`;
      if (!matchesQuery(hay, filter.query)) return false;
    }

    return true;
  });

  const activeRules: readonly SortRule<BargainSortField>[] =
    filter.sortRules && filter.sortRules.length > 0
      ? filter.sortRules
      : [{ key: filter.sortBy, dir: filter.sortDir }];

  const compareField = (
    a: BargainItem,
    b: BargainItem,
    key: BargainSortField,
    dir: SortDirection
  ): number => {
    const sign = dir === "asc" ? 1 : -1;
    let diff = 0;
    switch (key) {
      case "pa":
        diff = resolveEffectivePa(a.pa) - resolveEffectivePa(b.pa);
        break;
      case "ca":
        diff = a.ca - b.ca;
        break;
      case "gap":
        diff = a.gap - b.gap;
        break;
      case "age":
        diff = a.age - b.age;
        break;
      case "estimatedValueMax":
        diff = a.estimatedValueMax - b.estimatedValueMax;
        break;
      case "releaseClause": {
        const av = a.releaseClause > 0 ? a.releaseClause : Number.MAX_SAFE_INTEGER;
        const bv = b.releaseClause > 0 ? b.releaseClause : Number.MAX_SAFE_INTEGER;
        diff = av - bv;
        break;
      }
      case "valueDiscountPct":
        diff = a.valueDiscountPct - b.valueDiscountPct;
        break;
      case "monthsLeft": {
        const am = a.isFreeAgent ? -1 : a.monthsLeft >= 0 ? a.monthsLeft : 9999;
        const bm = b.isFreeAgent ? -1 : b.monthsLeft >= 0 ? b.monthsLeft : 9999;
        diff = am - bm;
        break;
      }
      case "wage":
        diff = a.wage - b.wage;
        break;
      case "bargainScore":
      default:
        diff = a.bargainScore - b.bargainScore;
        break;
    }
    return diff !== 0 ? diff * sign : 0;
  };

  return filtered.sort((a, b) =>
    compareBySortRules(
      a,
      b,
      activeRules,
      compareField,
      (x, y) => y.bargainScore - x.bargainScore || x.uid - y.uid
    )
  );
}

export function computeBargainSummary(
  items: BargainItem[]
): BargainSummaryStats {
  const list = items ?? [];
  let releaseClauseCount = 0;
  let discountSum = 0;
  let discountSamples = 0;
  let bestDiscountItem: BargainItem | null = null;
  let expiringCount = 0;
  let bosmanCount = 0;
  let freeAgentCount = 0;
  let unhappyCount = 0;
  let wonderkidCount = 0;
  let topItem: BargainItem | null = null;

  for (const item of list) {
    if (item.releaseClause > 0) releaseClauseCount += 1;
    if (item.valueDiscountPct > 0) {
      discountSum += item.valueDiscountPct;
      discountSamples += 1;
      if (
        !bestDiscountItem ||
        item.valueDiscountPct > bestDiscountItem.valueDiscountPct ||
        (item.valueDiscountPct === bestDiscountItem.valueDiscountPct &&
          item.bargainScore > bestDiscountItem.bargainScore)
      ) {
        bestDiscountItem = item;
      }
    }
    if (!item.isFreeAgent && item.monthsLeft >= 0 && item.monthsLeft <= 12) {
      expiringCount += 1;
      if (item.monthsLeft <= 6) bosmanCount += 1;
    }
    if (item.isFreeAgent) freeAgentCount += 1;
    if (item.isUnhappy || item.isTransferListed) unhappyCount += 1;
    if (item.bargainTags.includes("wonderkid")) wonderkidCount += 1;
    if (!topItem || item.bargainScore > topItem.bargainScore) {
      topItem = item;
    }
  }

  return {
    totalCount: list.length,
    releaseClauseCount,
    avgDiscountPct:
      discountSamples > 0 ? Math.round(discountSum / discountSamples) : 0,
    bestDiscountItem,
    expiringCount,
    bosmanCount,
    freeAgentCount,
    unhappyCount,
    wonderkidCount,
    topScore: topItem?.bargainScore ?? 0,
    topItem,
  };
}

export function formatGbpCompact(amount: number): string {
  if (!Number.isFinite(amount) || amount <= 0) return "—";
  if (amount >= 1_000_000_000) {
    return `£${(amount / 1_000_000_000).toFixed(2)}B`;
  }
  if (amount >= 1_000_000) {
    const m = amount / 1_000_000;
    return `£${m >= 10 ? m.toFixed(1) : m.toFixed(2)}M`;
  }
  if (amount >= 1_000) {
    return `£${Math.round(amount / 1_000)}K`;
  }
  return `£${Math.round(amount)}`;
}

export function getBargainTagMeta(tag: string, dark: boolean): BargainTagMeta {
  switch (tag) {
    case "release_clause":
      return {
        label: "Phí phá vỡ",
        shortLabel: "Clause",
        className: dark
          ? "bg-amber-500/18 text-amber-300"
          : "bg-amber-500/15 text-amber-700",
      };
    case "expiring":
      return {
        label: "Sắp hết HĐ",
        shortLabel: "Hết HĐ",
        className: dark
          ? "bg-rose-500/18 text-rose-300"
          : "bg-rose-500/14 text-rose-700",
      };
    case "free_agent":
      return {
        label: "Tự do",
        shortLabel: "Free",
        className: dark
          ? "bg-emerald-500/18 text-emerald-300"
          : "bg-emerald-500/14 text-emerald-700",
      };
    case "unhappy":
      return {
        label: "Bất mãn",
        shortLabel: "Bất mãn",
        className: dark
          ? "bg-orange-500/18 text-orange-300"
          : "bg-orange-500/15 text-orange-700",
      };
    case "transfer_listed":
      return {
        label: "Rao bán",
        shortLabel: "Rao bán",
        className: dark
          ? "bg-fuchsia-500/18 text-fuchsia-300"
          : "bg-fuchsia-500/14 text-fuchsia-700",
      };
    case "wonderkid":
      return {
        label: "Wonderkid",
        shortLabel: "WK",
        className: dark
          ? "bg-sky-500/18 text-sky-300"
          : "bg-sky-500/14 text-sky-700",
      };
    case "undervalued":
      return {
        label: "Định giá hời",
        shortLabel: "Giá hời",
        className: dark
          ? "bg-teal-500/18 text-teal-300"
          : "bg-teal-500/14 text-teal-700",
      };
    default:
      return {
        label: tag,
        shortLabel: tag,
        className: "surface-elevated ink-secondary",
      };
  }
}
