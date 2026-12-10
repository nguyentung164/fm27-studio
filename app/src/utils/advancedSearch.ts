import type { ScanItem, SpokenLanguageItem } from "../types";
import { inferIsWomenEntity } from "./gender";
import {
  SCOUT_ATTR_OPTIONS,
  serializeAttrRules,
  type ScoutAttrCategory,
} from "./scoutQuery";
import { matchesQuery, normalizeSearch } from "./text";

// ---------------------------------------------------------------------------
// Core Types & Constants
// ---------------------------------------------------------------------------

export type TriStateFilter = "any" | "only" | "exclude";
export type TriStateValue = TriStateFilter;

export type PitchPositionCode =
  | "GK"
  | "DL"
  | "DC"
  | "DR"
  | "WBL"
  | "DM"
  | "WBR"
  | "ML"
  | "MC"
  | "MR"
  | "AML"
  | "AMC"
  | "AMR"
  | "ST";

export const PITCH_POSITION_CODES: readonly PitchPositionCode[] = [
  "GK",
  "DL",
  "DC",
  "DR",
  "WBL",
  "DM",
  "WBR",
  "ML",
  "MC",
  "MR",
  "AML",
  "AMC",
  "AMR",
  "ST",
] as const;

export type AdvancedSearchTarget = "player" | "staff" | "club";
export type ContractExpiryMonthsFilter = "" | "6" | "12" | "18" | "24";

export interface AdvancedSearchFilter {
  target: AdvancedSearchTarget;

  // Personal
  name: string;
  minAge: string;
  maxAge: string;
  nationality: string;
  language: string;
  minHeight: string;
  maxHeight: string;
  female: TriStateFilter;
  newgen: TriStateFilter;
  staff: TriStateFilter;
  unhappy: boolean;
  injured: boolean;
  banned: boolean;

  // International
  minApps: string;
  maxApps: string;
  minGoals: string;
  maxGoals: string;

  // Reputation
  minHomeRep: string;
  maxHomeRep: string;
  minCurrentRep: string;
  maxCurrentRep: string;
  minWorldRep: string;
  maxWorldRep: string;

  // Ability & Positions
  minCa: string;
  maxCa: string;
  minPa: string;
  maxPa: string;
  positions: PitchPositionCode[];
  minLeftFoot: string;
  maxLeftFoot: string;
  minRightFoot: string;
  maxRightFoot: string;

  // Contract
  freeAgent: boolean;
  competition: string;
  club: string;
  futureTransfer: boolean;
  transferListed: boolean;
  loanListed: boolean;
  onLoan: boolean;
  squadStatus: string;
  contractType: string;
  minWage: string;
  maxWage: string;
  minValue: string;
  maxValue: string;
  expiresMonths: ContractExpiryMonthsFilter;
  hasReleaseClause: boolean;

  // Attributes (1..20)
  attrMin: Record<string, string>;
  attrMax: Record<string, string>;

  // Player Traits
  traits: string[];

  // Club-specific (when target === "club")
  clubStatus: string;
  playableOnly: boolean;
  humanOnly: boolean;
  minBudget: string;
  maxBudget: string;
}

export const DEFAULT_ADVANCED_SEARCH_FILTER: AdvancedSearchFilter = {
  target: "player",

  name: "",
  minAge: "",
  maxAge: "",
  nationality: "",
  language: "",
  minHeight: "",
  maxHeight: "",
  female: "any",
  newgen: "any",
  staff: "any",
  unhappy: false,
  injured: false,
  banned: false,

  minApps: "",
  maxApps: "",
  minGoals: "",
  maxGoals: "",

  minHomeRep: "",
  maxHomeRep: "",
  minCurrentRep: "",
  maxCurrentRep: "",
  minWorldRep: "",
  maxWorldRep: "",

  minCa: "",
  maxCa: "",
  minPa: "",
  maxPa: "",
  positions: [],
  minLeftFoot: "",
  maxLeftFoot: "",
  minRightFoot: "",
  maxRightFoot: "",

  freeAgent: false,
  competition: "",
  club: "",
  futureTransfer: false,
  transferListed: false,
  loanListed: false,
  onLoan: false,
  squadStatus: "",
  contractType: "",
  minWage: "",
  maxWage: "",
  minValue: "",
  maxValue: "",
  expiresMonths: "",
  hasReleaseClause: false,

  attrMin: {},
  attrMax: {},

  traits: [],

  clubStatus: "",
  playableOnly: false,
  humanOnly: false,
  minBudget: "",
  maxBudget: "",
};

export function createEmptyAdvancedFilter(
  target: AdvancedSearchTarget = "player"
): AdvancedSearchFilter {
  return {
    ...DEFAULT_ADVANCED_SEARCH_FILTER,
    target,
    positions: [],
    attrMin: {},
    attrMax: {},
    traits: [],
  };
}

export const NEWGEN_UID_THRESHOLD = 2_000_000_000;
export const ADVANCED_SEARCH_STORAGE_KEY = "fm27_advanced_search_filter_v1";

// ---------------------------------------------------------------------------
// Attribute, Trait & Dropdown Catalogs (reusing SCOUT_ATTR_OPTIONS keys)
// ---------------------------------------------------------------------------

export type AdvancedAttrGroup =
  | "technical"
  | "goalkeeping"
  | "hidden"
  | "mental"
  | "physical";

export interface AdvancedAttrDef {
  key: string;
  label: string;
  enLabel: string;
  group: AdvancedAttrGroup;
  /** True when directly filterable via Bridge /api/scout */
  bridgeDirect?: boolean;
  /** Optional top-level ScanItem property alias */
  scanProp?: string;
}

const SCOUT_BY_CATEGORY = (cat: ScoutAttrCategory): AdvancedAttrDef[] =>
  SCOUT_ATTR_OPTIONS.filter((o) => o.category === cat).map((o) => ({
    key: o.key,
    label: o.label,
    enLabel: o.enLabel,
    group: cat,
    bridgeDirect: true,
  }));

export const TECHNICAL_ATTR_DEFS: readonly AdvancedAttrDef[] = [
  ...SCOUT_BY_CATEGORY("technical"),
  { key: "AttributeHeading", label: "Đánh đầu", enLabel: "Heading", group: "technical" },
  { key: "AttributeCorners", label: "Phạt góc", enLabel: "Corners", group: "technical" },
  { key: "AttributeFreeKickTaking", label: "Đá phạt", enLabel: "Free Kick Taking", group: "technical" },
  { key: "AttributePenaltyTaking", label: "Phạt đền", enLabel: "Penalty Taking", group: "technical" },
  { key: "AttributeLongThrows", label: "Ném biên xa", enLabel: "Long Throws", group: "technical" },
];

export const GOALKEEPING_ATTR_DEFS: readonly AdvancedAttrDef[] = [
  ...SCOUT_BY_CATEGORY("goalkeeping"),
  { key: "AttributeCommandOfArea", label: "Làm chủ vòng cấm", enLabel: "Command of Area", group: "goalkeeping" },
  { key: "AttributeCommunication", label: "Chỉ huy hàng thủ", enLabel: "Communication", group: "goalkeeping" },
  { key: "AttributeKicking", label: "Phát bóng", enLabel: "Kicking", group: "goalkeeping" },
  { key: "AttributeThrowing", label: "Ném bóng", enLabel: "Throwing", group: "goalkeeping" },
  { key: "AttributeRushingOut", label: "Băng ra", enLabel: "Rushing Out", group: "goalkeeping" },
];

export const HIDDEN_ATTR_DEFS: readonly AdvancedAttrDef[] = [
  {
    key: "Consistency",
    label: "Ổn định",
    enLabel: "Consistency",
    group: "hidden",
    bridgeDirect: true,
    scanProp: "consistency",
  },
  {
    key: "ImportantMatches",
    label: "Trận đấu lớn",
    enLabel: "Important Matches",
    group: "hidden",
    bridgeDirect: true,
    scanProp: "importantMatches",
  },
  {
    key: "Professionalism",
    label: "Chuyên nghiệp",
    enLabel: "Professionalism",
    group: "hidden",
    bridgeDirect: true,
    scanProp: "professionalism",
  },
  {
    key: "InjuryProneness",
    label: "Dễ chấn thương",
    enLabel: "Injury Proneness",
    group: "hidden",
    bridgeDirect: true,
    scanProp: "injuryProneness",
  },
  { key: "Ambition", label: "Tham vọng", enLabel: "Ambition", group: "hidden", scanProp: "ambition" },
  { key: "Loyalty", label: "Trung thành", enLabel: "Loyalty", group: "hidden", scanProp: "loyalty" },
  { key: "Pressure", label: "Chịu áp lực", enLabel: "Pressure", group: "hidden", scanProp: "pressure" },
  { key: "Sportsmanship", label: "Thể thao", enLabel: "Sportsmanship", group: "hidden", scanProp: "sportsmanship" },
  { key: "Temperament", label: "Kiềm chế", enLabel: "Temperament", group: "hidden", scanProp: "temperament" },
  { key: "Versatility", label: "Đa năng", enLabel: "Versatility", group: "hidden", scanProp: "versatility" },
  { key: "Adaptability", label: "Thích nghi", enLabel: "Adaptability", group: "hidden", scanProp: "adaptability" },
  { key: "Dirtiness", label: "Tiểu xảo", enLabel: "Dirtiness", group: "hidden", scanProp: "dirtiness" },
  { key: "Controversy", label: "Tranh cãi", enLabel: "Controversy", group: "hidden", scanProp: "controversy" },
];

export const MENTAL_ATTR_DEFS: readonly AdvancedAttrDef[] = [
  ...SCOUT_BY_CATEGORY("mental"),
  { key: "AttributeAggression", label: "Quyết liệt", enLabel: "Aggression", group: "mental" },
  { key: "AttributeBravery", label: "Dũng cảm", enLabel: "Bravery", group: "mental" },
  { key: "AttributeConcentration", label: "Tập trung", enLabel: "Concentration", group: "mental" },
  { key: "AttributeFlair", label: "Ngẫu hứng", enLabel: "Flair", group: "mental" },
  { key: "AttributeLeadership", label: "Lãnh đạo", enLabel: "Leadership", group: "mental" },
  { key: "AttributeTeamwork", label: "Đồng đội", enLabel: "Teamwork", group: "mental" },
];

export const PHYSICAL_ATTR_DEFS: readonly AdvancedAttrDef[] = [
  ...SCOUT_BY_CATEGORY("physical"),
  { key: "AttributeBalance", label: "Thăng bằng", enLabel: "Balance", group: "physical" },
  { key: "AttributeNaturalFitness", label: "Thể trạng tự nhiên", enLabel: "Natural Fitness", group: "physical" },
];

export const ALL_ADVANCED_ATTR_DEFS: readonly AdvancedAttrDef[] = [
  ...TECHNICAL_ATTR_DEFS,
  ...GOALKEEPING_ATTR_DEFS,
  ...HIDDEN_ATTR_DEFS,
  ...MENTAL_ATTR_DEFS,
  ...PHYSICAL_ATTR_DEFS,
];

const ATTR_DEF_BY_KEY = new Map<string, AdvancedAttrDef>(
  ALL_ADVANCED_ATTR_DEFS.map((d) => [d.key, d])
);

const SCOUT_DIRECT_ATTR_KEYS = new Set<string>(
  SCOUT_ATTR_OPTIONS.map((o) => o.key)
);

export interface TraitOption {
  id: string;
  label: string;
  enLabel: string;
  category: "attacking" | "passing" | "movement" | "defending" | "misc";
}

export const COMMON_FM_TRAITS: readonly TraitOption[] = [
  // Attacking
  { id: "Places Shots", label: "Đặt lòng hiểm hóc", enLabel: "Places Shots", category: "attacking" },
  { id: "Shoots With Power", label: "Sút uy lực", enLabel: "Shoots With Power", category: "attacking" },
  { id: "Likes To Round Keeper", label: "Thích rê qua thủ môn", enLabel: "Likes To Round Keeper", category: "attacking" },
  { id: "Likes To Lob Keeper", label: "Thích bấm bóng qua thủ môn", enLabel: "Likes To Lob Keeper", category: "attacking" },
  { id: "Attempts Overhead Kicks", label: "Thích móc bóng", enLabel: "Attempts Overhead Kicks", category: "attacking" },
  { id: "Shoots From Distance", label: "Thích sút xa", enLabel: "Shoots From Distance", category: "attacking" },
  { id: "Curls Ball", label: "Cứa lòng xoáy", enLabel: "Curls Ball", category: "attacking" },
  { id: "Hits Free Kicks With Power", label: "Đá phạt căng", enLabel: "Hits Free Kicks With Power", category: "attacking" },
  // Passing
  { id: "Tries Killer Balls Often", label: "Chọc khe sát thủ", enLabel: "Tries Killer Balls Often", category: "passing" },
  { id: "Dictates Tempo", label: "Điều tiết nhịp độ", enLabel: "Dictates Tempo", category: "passing" },
  { id: "Likes To Switch Ball To Other Flank", label: "Chuyển cánh dài", enLabel: "Likes To Switch Ball To Other Flank", category: "passing" },
  { id: "Plays One-Twos", label: "Bật tường 1-2", enLabel: "Plays One-Twos", category: "passing" },
  { id: "Tries Long Range Passes", label: "Chuyền dài vượt tuyến", enLabel: "Tries Long Range Passes", category: "passing" },
  { id: "Plays Short Simple Passes", label: "Chuyền ngắn đơn giản", enLabel: "Plays Short Simple Passes", category: "passing" },
  { id: "Looks For Pass Rather Than Attempting To Score", label: "Ưu tiên chuyền hơn sút", enLabel: "Looks For Pass Rather Than Attempting To Score", category: "passing" },
  // Movement
  { id: "Likes To Try To Beat Offside Trap", label: "Phá bẫy việt vị", enLabel: "Likes To Try To Beat Offside Trap", category: "movement" },
  { id: "Moves Into Channels", label: "Di chuyển vào khoảng trống", enLabel: "Moves Into Channels", category: "movement" },
  { id: "Cuts Inside From Both Wings", label: "Cắt vào trong từ hai cánh", enLabel: "Cuts Inside From Both Wings", category: "movement" },
  { id: "Gets Forward Whenever Possible", label: "Dâng cao tấn công khi có cơ hội", enLabel: "Gets Forward Whenever Possible", category: "movement" },
  { id: "Comes Deep To Get Ball", label: "Lùi sâu nhận bóng", enLabel: "Comes Deep To Get Ball", category: "movement" },
  { id: "Arrives Late In Opponent's Area", label: "Xâm nhập vòng cấm tuyến hai", enLabel: "Arrives Late In Opponent's Area", category: "movement" },
  { id: "Runs With Ball Often", label: "Thường xuyên dốc bóng", enLabel: "Runs With Ball Often", category: "movement" },
  { id: "Knocks Ball Past Opponent", label: "Đẩy bóng dài bứt tốc", enLabel: "Knocks Ball Past Opponent", category: "movement" },
  // Defending
  { id: "Dives Into Tackles", label: "Xoạc bóng quyết liệt", enLabel: "Dives Into Tackles", category: "defending" },
  { id: "Does Not Dive Into Tackles", label: "Giữ vị trí, hạn chế xoạc", enLabel: "Does Not Dive Into Tackles", category: "defending" },
  { id: "Marks Opponent Tightly", label: "Kèm người sát", enLabel: "Marks Opponent Tightly", category: "defending" },
  { id: "Stays Back At All Times", label: "Luôn giữ vị trí phòng ngự", enLabel: "Stays Back At All Times", category: "defending" },
  { id: "Brings Ball Out Of Defence", label: "Kéo bóng từ tuyến dưới", enLabel: "Brings Ball Out Of Defence", category: "defending" },
  // Misc
  { id: "Avoids Using Weaker Foot", label: "Tránh dùng chân không thuận", enLabel: "Avoids Using Weaker Foot", category: "misc" },
  { id: "Uses Outside Of Foot", label: "Vẩy má ngoài", enLabel: "Uses Outside Of Foot", category: "misc" },
  { id: "Possesses Long Flat Throw", label: "Ném biên xa căng", enLabel: "Possesses Long Flat Throw", category: "misc" },
  { id: "Argues With Officials", label: "Hay tranh cãi trọng tài", enLabel: "Argues With Officials", category: "misc" },
];

export const SQUAD_STATUS_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "", label: "Bất kỳ" },
  { value: "Star Player", label: "Ngôi sao (Star Player)" },
  { value: "Important Player", label: "Trụ cột (Important Player)" },
  { value: "Regular Starter", label: "Đá chính thường xuyên" },
  { value: "Squad Player", label: "Xoay tua đội hình" },
  { value: "Impact Sub", label: "Siêu dự bị (Impact Sub)" },
  { value: "Fringe Player", label: "Dự bị ít ra sân" },
  { value: "Emergency Backup", label: "Dự phòng khẩn cấp" },
  { value: "Hot Prospect", label: "Tài năng trẻ (Hot Prospect)" },
  { value: "Youngster", label: "Cầu thủ trẻ (Youngster)" },
  { value: "Surplus to Requirements", label: "Không còn trong kế hoạch" },
];

export const CONTRACT_TYPE_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "", label: "Bất kỳ" },
  { value: "Full-Time", label: "Toàn thời gian (Full-Time)" },
  { value: "Part-Time", label: "Bán thời gian (Part-Time)" },
  { value: "Youth", label: "Hợp đồng trẻ (Youth)" },
  { value: "Amateur", label: "Nghiệp dư (Amateur)" },
  { value: "Non-Contract", label: "Không hợp đồng (Non-Contract)" },
];

export const EXPIRES_MONTHS_OPTIONS: ReadonlyArray<{
  value: ContractExpiryMonthsFilter;
  label: string;
}> = [
  { value: "", label: "Bất kỳ" },
  { value: "6", label: "Trong 6 tháng" },
  { value: "12", label: "Trong 12 tháng" },
  { value: "18", label: "Trong 18 tháng" },
  { value: "24", label: "Trong 24 tháng" },
];

export const CLUB_STATUS_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  { value: "", label: "Bất kỳ" },
  { value: "Professional", label: "Chuyên nghiệp (Professional)" },
  { value: "Semi-Professional", label: "Bán chuyên (Semi-Pro)" },
  { value: "Amateur", label: "Nghiệp dư (Amateur)" },
];

// ---------------------------------------------------------------------------
// Parsing & Matching Helpers
// ---------------------------------------------------------------------------

function hasText(val: string | undefined | null): boolean {
  return typeof val === "string" && val.trim().length > 0;
}

export function parseNumericBound(raw: string | undefined | null): number | null {
  if (!raw || typeof raw !== "string") return null;
  const cleaned = raw.replace(/[,\s£€$¥₫]/g, "").trim();
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parse currency / wage / valuation strings like "£85K/w", "£44M - £73M",
 * "£120,000", "15000000", or raw numbers into a canonical number.
 */
export function parseCurrencyValue(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : null;
  }
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!text) return null;

  // Match numbers with optional K/M/B suffix (e.g. "£44M - £73M", "£85.5K/w", "£120,000")
  const matches = text.match(/\d+(?:[.,]\d+)*\s*[kmbKMB]?/g);
  if (!matches || matches.length === 0) return null;

  const nums: number[] = [];
  for (const token of matches) {
    const m = token.trim().match(/^(\d+(?:[.,]\d+)*)\s*([kmbKMB])?$/);
    if (!m) continue;
    const rawNum = m[1];
    const suffix = (m[2] ?? "").toUpperCase();

    let parsed: number;
    if (suffix) {
      // With K/M/B suffix, a comma is likely decimal ("1,5M") unless 3 digits follow
      const normalized =
        rawNum.includes(",") && !rawNum.includes(".")
          ? rawNum.replace(",", ".")
          : rawNum.replace(/,/g, "");
      parsed = parseFloat(normalized);
      if (suffix === "K") parsed *= 1_000;
      else if (suffix === "M") parsed *= 1_000_000;
      else if (suffix === "B") parsed *= 1_000_000_000;
    } else {
      // Plain number: strip thousands commas ("120,000" -> 120000)
      const normalized = rawNum.replace(/,/g, "");
      parsed = parseFloat(normalized);
    }
    if (Number.isFinite(parsed)) {
      nums.push(parsed);
    }
  }

  if (nums.length === 0) return null;
  if (nums.length === 1) return nums[0];
  // Valuation range ("£40M - £60M") -> midpoint
  return (nums[0] + nums[nums.length - 1]) / 2;
}

function readNumericProp(
  obj: Record<string, unknown>,
  keys: readonly string[]
): number | null {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "") {
      const n = Number(v.replace(/,/g, "").trim());
      if (Number.isFinite(n)) return n;
    }
  }
  return null;
}

function matchesNumericRange(
  value: number | null,
  minRaw: string,
  maxRaw: string
): boolean {
  const min = parseNumericBound(minRaw);
  const max = parseNumericBound(maxRaw);
  if (min === null && max === null) return true;
  if (value === null || !Number.isFinite(value)) return false;
  if (min !== null && value < min) return false;
  if (max !== null && value > max) return false;
  return true;
}

function matchesTriState(actual: boolean, filter: TriStateFilter): boolean {
  if (filter === "any") return true;
  return filter === "only" ? actual : !actual;
}

/**
 * Determine whether a person UID represents a Football Manager Newgen/Regen.
 * Trusts an explicit boolean from Bridge when present; otherwise checks the
 * canonical FM newgen UID threshold (`>= 2,000,000,000`).
 */
export function isLikelyNewgen(uid: number, isNewgen?: boolean): boolean {
  if (typeof isNewgen === "boolean") {
    return isNewgen;
  }
  return Number.isFinite(uid) && uid >= NEWGEN_UID_THRESHOLD;
}

const DIRECT_POS_ALIASES: Readonly<Record<string, PitchPositionCode>> = {
  GK: "GK",
  GOALKEEPER: "GK",
  DL: "DL",
  LB: "DL",
  DC: "DC",
  CB: "DC",
  DR: "DR",
  RB: "DR",
  WBL: "WBL",
  LWB: "WBL",
  WBR: "WBR",
  RWB: "WBR",
  DM: "DM",
  DMC: "DM",
  CDM: "DM",
  ML: "ML",
  LM: "ML",
  MC: "MC",
  CM: "MC",
  MR: "MR",
  RM: "MR",
  AML: "AML",
  LW: "AML",
  AMC: "AMC",
  CAM: "AMC",
  AMR: "AMR",
  RW: "AMR",
  ST: "ST",
  STC: "ST",
  CF: "ST",
};

function expandLineWithSides(
  line: string,
  sides: string,
  out: Set<PitchPositionCode>
): void {
  const upperLine = line.toUpperCase().trim();
  const upperSides = sides.toUpperCase().replace(/[^LRC]/g, "");

  if (upperLine === "GK") {
    out.add("GK");
    return;
  }
  if (upperLine === "DM") {
    out.add("DM");
    return;
  }
  if (upperLine === "ST" || upperLine === "F") {
    out.add("ST");
    return;
  }

  const sideChars = upperSides.length > 0 ? upperSides.split("") : ["L", "C", "R"];
  for (const s of sideChars) {
    if (upperLine === "D") {
      if (s === "L") out.add("DL");
      else if (s === "C") out.add("DC");
      else if (s === "R") out.add("DR");
    } else if (upperLine === "WB") {
      if (s === "L") out.add("WBL");
      else if (s === "R") out.add("WBR");
    } else if (upperLine === "M") {
      if (s === "L") out.add("ML");
      else if (s === "C") out.add("MC");
      else if (s === "R") out.add("MR");
    } else if (upperLine === "AM") {
      if (s === "L") out.add("AML");
      else if (s === "C") out.add("AMC");
      else if (s === "R") out.add("AMR");
    }
  }
}

/**
 * Parse Football Manager position strings such as:
 * - `"D (RLC)"`, `"D/WB (L)"`, `"M/AM (RL), ST (C)"`, `"DM, M (C)"`
 * - `"GK"`, `"DC"`, `"AML, AMR"`, `"ST"`, `"CF"`
 * into a set of canonical 14-slot `PitchPositionCode`s.
 */
export function extractPitchPositions(posStr?: string | null): Set<PitchPositionCode> {
  const out = new Set<PitchPositionCode>();
  if (!posStr || typeof posStr !== "string") return out;

  const segments = posStr.split(/[,;]+/);
  for (const rawSeg of segments) {
    const seg = rawSeg.trim();
    if (!seg) continue;

    // 1. Check FM grouped format: "D/WB (RL)", "AM (RLC)", "ST (C)", "M (C)"
    const grouped = seg.match(/^([A-Za-z/]+)\s*\(([LRC]+)\)$/i);
    if (grouped) {
      const lines = grouped[1].split("/").filter(Boolean);
      const sides = grouped[2];
      for (const line of lines) {
        const direct = DIRECT_POS_ALIASES[line.toUpperCase()];
        if (direct) {
          out.add(direct);
        } else {
          expandLineWithSides(line, sides, out);
        }
      }
      continue;
    }

    // 2. Slash or space separated tokens: "AML/AMR", "DM", "ST", "GK"
    const tokens = seg
      .toUpperCase()
      .replace(/[()]/g, " ")
      .split(/[\s/]+/)
      .filter(Boolean);

    for (const tok of tokens) {
      const direct = DIRECT_POS_ALIASES[tok];
      if (direct) {
        out.add(direct);
      } else if (tok === "D" || tok === "WB" || tok === "M" || tok === "AM") {
        expandLineWithSides(tok, "", out);
      }
    }
  }

  return out;
}

function parseContractExpiryDate(raw: unknown): Date | null {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw;
  }
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s) return null;

  // ISO YYYY-MM-DD
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const d = new Date(
      Date.UTC(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]))
    );
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // DD/MM/YYYY or DD.MM.YYYY
  const dmy = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/);
  if (dmy) {
    const d = new Date(
      Date.UTC(Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]))
    );
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function readAttrValue(
  item: ScanItem & Record<string, unknown>,
  attrKey: string
): number | null {
  const attrValues = item.attrValues;
  if (attrValues && typeof attrValues[attrKey] === "number" && Number.isFinite(attrValues[attrKey])) {
    return attrValues[attrKey];
  }
  const extraAttrs = item.attributes as Record<string, unknown> | undefined;
  if (extraAttrs && typeof extraAttrs === "object") {
    const v = extraAttrs[attrKey];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }

  const def = ATTR_DEF_BY_KEY.get(attrKey);
  if (def?.scanProp) {
    const val = readNumericProp(item, [def.scanProp]);
    if (val !== null) return val;
  }

  // Fallback: direct top-level property (exact key or camelCase without "Attribute" prefix)
  const candidates = [attrKey];
  if (attrKey.startsWith("Attribute") && attrKey.length > 9) {
    const stripped = attrKey.slice(9);
    candidates.push(stripped, stripped[0].toLowerCase() + stripped.slice(1));
  }
  return readNumericProp(item, candidates);
}

/**
 * Find the highest-proficiency spoken language matching `filterQuery`.
 * Excludes entries where `cannotSpeak === true`.
 * Supports case- & diacritic-insensitive matching against `name`, exact `refKey`,
 * or exact numeric `dbIndex` (with optional leading `#`).
 */
export function findMatchingSpokenLanguage(
  languages: SpokenLanguageItem[] | undefined,
  filterQuery: string
): SpokenLanguageItem | null {
  const rawTrimmed = (filterQuery ?? "").trim();
  if (!rawTrimmed || !Array.isArray(languages) || languages.length === 0) {
    return null;
  }

  const normQuery = normalizeSearch(rawTrimmed);
  if (!normQuery) return null;

  const strippedIndexQuery = rawTrimmed.startsWith("#")
    ? rawTrimmed.slice(1).trim()
    : rawTrimmed;

  let bestMatch: SpokenLanguageItem | null = null;

  for (const lang of languages) {
    if (!lang || lang.cannotSpeak) continue;

    let matched = false;
    if (
      typeof lang.name === "string" &&
      lang.name.trim() &&
      matchesQuery(lang.name, rawTrimmed)
    ) {
      matched = true;
    } else if (
      typeof lang.refKey === "string" &&
      lang.refKey.trim() &&
      normalizeSearch(lang.refKey) === normQuery
    ) {
      matched = true;
    } else if (
      typeof lang.dbIndex === "number" &&
      Number.isFinite(lang.dbIndex) &&
      strippedIndexQuery !== "" &&
      strippedIndexQuery === String(lang.dbIndex)
    ) {
      matched = true;
    }

    if (matched) {
      if (
        !bestMatch ||
        (lang.proficiency ?? 0) > (bestMatch.proficiency ?? 0)
      ) {
        bestMatch = lang;
      }
    }
  }

  return bestMatch;
}

/**
 * Pure helper checking whether a person's spoken languages satisfy `filterQuery`.
 * Returns `true` when `filterQuery` is blank; otherwise matches against spoken
 * languages (`!cannotSpeak`) by `name` (case/diacritic-insensitive), `refKey`, or `dbIndex`.
 */
export function matchesItemSpokenLanguage(
  languages: SpokenLanguageItem[] | undefined,
  filterQuery: string
): boolean {
  const rawTrimmed = (filterQuery ?? "").trim();
  if (!rawTrimmed) return true;
  return findMatchingSpokenLanguage(languages, rawTrimmed) !== null;
}

// ---------------------------------------------------------------------------
// Active Filter Counter
// ---------------------------------------------------------------------------

export function countActiveAdvancedFilters(f: AdvancedSearchFilter): number {
  let count = 0;

  // Shared across all targets
  if (hasText(f.name)) count += 1;
  if (hasText(f.nationality)) count += 1;
  if (hasText(f.competition)) count += 1;
  if (hasText(f.minHomeRep) || hasText(f.maxHomeRep)) count += 1;
  if (hasText(f.minCurrentRep) || hasText(f.maxCurrentRep)) count += 1;
  if (hasText(f.minWorldRep) || hasText(f.maxWorldRep)) count += 1;

  if (f.target === "club") {
    if (hasText(f.club)) count += 1;
    if (hasText(f.clubStatus)) count += 1;
    if (f.playableOnly) count += 1;
    if (f.humanOnly) count += 1;
    if (hasText(f.minBudget) || hasText(f.maxBudget)) count += 1;
    return count;
  }

  // Personal
  if (hasText(f.language)) count += 1;
  if (hasText(f.minAge) || hasText(f.maxAge)) count += 1;
  if (hasText(f.minHeight) || hasText(f.maxHeight)) count += 1;
  if (f.female !== "any") count += 1;
  if (f.newgen !== "any") count += 1;
  if (f.staff !== "any") count += 1;
  if (f.unhappy) count += 1;
  if (f.injured) count += 1;
  if (f.banned) count += 1;

  // International
  if (hasText(f.minApps) || hasText(f.maxApps)) count += 1;
  if (hasText(f.minGoals) || hasText(f.maxGoals)) count += 1;

  // Ability & Positions
  if (hasText(f.minCa) || hasText(f.maxCa)) count += 1;
  if (hasText(f.minPa) || hasText(f.maxPa)) count += 1;
  if (f.positions.length > 0) count += 1;
  if (hasText(f.minLeftFoot) || hasText(f.maxLeftFoot)) count += 1;
  if (hasText(f.minRightFoot) || hasText(f.maxRightFoot)) count += 1;

  // Contract
  if (f.freeAgent) count += 1;
  if (hasText(f.club)) count += 1;
  if (f.futureTransfer) count += 1;
  if (f.transferListed) count += 1;
  if (f.loanListed) count += 1;
  if (f.onLoan) count += 1;
  if (hasText(f.squadStatus)) count += 1;
  if (hasText(f.contractType)) count += 1;
  if (hasText(f.minWage) || hasText(f.maxWage)) count += 1;
  if (hasText(f.minValue) || hasText(f.maxValue)) count += 1;
  if (hasText(f.expiresMonths)) count += 1;
  if (f.hasReleaseClause) count += 1;

  // Attributes (count unique keys with active min or max)
  const attrKeys = new Set<string>();
  for (const [k, v] of Object.entries(f.attrMin)) {
    if (hasText(v)) attrKeys.add(k);
  }
  for (const [k, v] of Object.entries(f.attrMax)) {
    if (hasText(v)) attrKeys.add(k);
  }
  count += attrKeys.size;

  // Traits
  count += f.traits.length;

  return count;
}

// ---------------------------------------------------------------------------
// Client-Side Matcher
// ---------------------------------------------------------------------------

export function matchesAdvancedPlayerFilter(
  item: ScanItem & Record<string, unknown>,
  f: AdvancedSearchFilter,
  referenceDate: Date = new Date()
): boolean {
  // 1. Name / UID
  if (hasText(f.name)) {
    const q = f.name.trim();
    const uidText = String(item.uid ?? "");
    const haystack = `${item.name ?? ""} ${uidText}`;
    if (uidText !== q && !matchesQuery(haystack, q)) {
      return false;
    }
  }

  // 2. Nationality
  if (hasText(f.nationality)) {
    const nat = String(item.nationality ?? item.nation ?? "");
    if (!matchesQuery(nat, f.nationality)) return false;
  }

  // 3. Competition
  if (hasText(f.competition)) {
    const comp = String(
      item.competition ?? item.competitionName ?? item.league ?? ""
    );
    if (!matchesQuery(comp, f.competition)) return false;
  }

  // 4. Reputation ranges
  const homeRep = readNumericProp(item, ["homeReputation", "homeRep", "reputation"]);
  if (!matchesNumericRange(homeRep, f.minHomeRep, f.maxHomeRep)) return false;

  const currentRep = readNumericProp(item, [
    "currentReputation",
    "currentRep",
    "reputation",
  ]);
  if (!matchesNumericRange(currentRep, f.minCurrentRep, f.maxCurrentRep)) return false;

  const worldRep = readNumericProp(item, [
    "worldReputation",
    "worldRep",
    "reputation",
  ]);
  if (!matchesNumericRange(worldRep, f.minWorldRep, f.maxWorldRep)) return false;

  // Club target branch
  if (f.target === "club") {
    if (hasText(f.club)) {
      const clubStr = String(item.name ?? item.clubName ?? "");
      if (!matchesQuery(clubStr, f.club)) return false;
    }
    if (hasText(f.clubStatus)) {
      const st = String(item.clubStatus ?? item.status ?? "");
      if (!matchesQuery(st, f.clubStatus)) return false;
    }
    if (f.playableOnly) {
      const playable = Boolean(item.isPlayable ?? item.playable);
      if (!playable) return false;
    }
    if (f.humanOnly) {
      const human = Boolean(
        item.isHuman ?? item.humanManaged ?? item.isManagedByHuman
      );
      if (!human) return false;
    }
    if (hasText(f.minBudget) || hasText(f.maxBudget)) {
      const budget =
        parseCurrencyValue(item.transferBudget) ??
        parseCurrencyValue(item.budget) ??
        parseCurrencyValue(item.balance);
      if (!matchesNumericRange(budget, f.minBudget, f.maxBudget)) return false;
    }
    return true;
  }

  // 5. Personal details
  if (hasText(f.language) && Array.isArray(item.languages)) {
    if (!matchesItemSpokenLanguage(item.languages, f.language)) return false;
  }
  if (!matchesNumericRange(readNumericProp(item, ["age"]), f.minAge, f.maxAge)) {
    return false;
  }
  if (
    !matchesNumericRange(
      readNumericProp(item, ["height", "heightCm"]),
      f.minHeight,
      f.maxHeight
    )
  ) {
    return false;
  }

  // Tri-states: female, newgen, staff
  const isFemale = inferIsWomenEntity(item);
  if (!matchesTriState(isFemale, f.female)) return false;

  const explicitNewgen =
    typeof item.isNewgen === "boolean" ? item.isNewgen : undefined;
  const isNewgen = isLikelyNewgen(item.uid, explicitNewgen);
  if (!matchesTriState(isNewgen, f.newgen)) return false;

  const isStaff = Boolean(
    item.kind === "staff" || item.isNonPlayer === true || item.isStaff === true
  );
  if (f.staff !== "any") {
    if (!matchesTriState(isStaff, f.staff)) return false;
  } else if (f.target === "staff" && !isStaff) {
    return false;
  }

  // Status flags
  if (f.unhappy) {
    const moraleNum = readNumericProp(item, ["morale"]);
    const isUnhappy = Boolean(
      item.isUnhappy || item.unhappy || (moraleNum !== null && moraleNum <= 4)
    );
    if (!isUnhappy) return false;
  }
  if (f.injured) {
    if (!Boolean(item.isInjured || item.injured)) return false;
  }
  if (f.banned) {
    const susp = readNumericProp(item, ["suspensions"]);
    const isBanned = Boolean(
      item.isBanned || item.banned || (susp !== null && susp > 0)
    );
    if (!isBanned) return false;
  }

  // 6. International
  const intlApps = readNumericProp(item, ["intlApps", "caps", "internationalApps"]);
  if (!matchesNumericRange(intlApps, f.minApps, f.maxApps)) return false;

  const intlGoals = readNumericProp(item, ["intlGoals", "internationalGoals"]);
  if (!matchesNumericRange(intlGoals, f.minGoals, f.maxGoals)) return false;

  // 7. Ability & Positions & Feet
  if (!matchesNumericRange(readNumericProp(item, ["ca"]), f.minCa, f.maxCa)) {
    return false;
  }
  if (!matchesNumericRange(readNumericProp(item, ["pa"]), f.minPa, f.maxPa)) {
    return false;
  }

  if (f.positions.length > 0) {
    const itemPos = extractPitchPositions(item.position);
    // Also honor optional numeric positionRatings map (>= 15 = accomplished/natural)
    const ratings = item.positionRatings as Record<string, unknown> | undefined;
    if (ratings && typeof ratings === "object") {
      for (const code of PITCH_POSITION_CODES) {
        const score = ratings[code];
        if (typeof score === "number" && score >= 15) {
          itemPos.add(code);
        }
      }
    }
    const matchedAnyPos = f.positions.some((code) => itemPos.has(code));
    if (!matchedAnyPos) return false;
  }

  const leftFoot =
    readNumericProp(item, ["leftFoot", "footLeft"]) ??
    readAttrValue(item, "LeftFoot");
  if (!matchesNumericRange(leftFoot, f.minLeftFoot, f.maxLeftFoot)) return false;

  const rightFoot =
    readNumericProp(item, ["rightFoot", "footRight"]) ??
    readAttrValue(item, "RightFoot");
  if (!matchesNumericRange(rightFoot, f.minRightFoot, f.maxRightFoot)) return false;

  // 8. Contract
  if (f.freeAgent) {
    const clubName = String(item.clubName ?? item.club ?? "").trim();
    const isFree = Boolean(
      item.isUnemployed || item.freeAgent || clubName === "" || clubName === "—"
    );
    if (!isFree) return false;
  }

  if (hasText(f.club)) {
    const clubName = String(item.clubName ?? item.club ?? "");
    if (!matchesQuery(clubName, f.club)) return false;
  }

  if (f.futureTransfer) {
    if (!Boolean(item.futureTransfer || item.hasFutureTransfer)) return false;
  }
  if (f.transferListed) {
    if (!Boolean(item.transferListed || item.isTransferListed)) return false;
  }
  if (f.loanListed) {
    if (!Boolean(item.loanListed || item.isLoanListed)) return false;
  }
  if (f.onLoan) {
    if (!Boolean(item.onLoan || item.isOnLoan || item.isLoanIn)) return false;
  }
  if (hasText(f.squadStatus)) {
    if (!matchesQuery(String(item.squadStatus ?? ""), f.squadStatus)) return false;
  }
  if (hasText(f.contractType)) {
    if (!matchesQuery(String(item.contractType ?? ""), f.contractType)) return false;
  }

  if (hasText(f.minWage) || hasText(f.maxWage)) {
    const wage = parseCurrencyValue(item.wage);
    if (!matchesNumericRange(wage, f.minWage, f.maxWage)) return false;
  }

  if (hasText(f.minValue) || hasText(f.maxValue)) {
    const val =
      parseCurrencyValue(item.value) ??
      parseCurrencyValue(item.marketValue) ??
      parseCurrencyValue(item.valueNumeric);
    if (!matchesNumericRange(val, f.minValue, f.maxValue)) return false;
  }

  if (hasText(f.expiresMonths)) {
    const maxMonths = parseInt(f.expiresMonths, 10);
    if (Number.isFinite(maxMonths) && maxMonths > 0) {
      const explicitMonths = readNumericProp(item, ["contractMonthsRemaining"]);
      if (explicitMonths !== null) {
        if (explicitMonths > maxMonths) return false;
      } else {
        const expDate = parseContractExpiryDate(item.contractExpiry);
        if (!expDate) return false;
        const limitDate = new Date(referenceDate.getTime());
        limitDate.setUTCMonth(limitDate.getUTCMonth() + maxMonths);
        if (expDate.getTime() > limitDate.getTime()) return false;
      }
    }
  }

  if (f.hasReleaseClause) {
    const clauseAmount = parseCurrencyValue(item.releaseClause);
    const hasClause = Boolean(
      item.hasReleaseClause || (clauseAmount !== null && clauseAmount > 0)
    );
    if (!hasClause) return false;
  }

  // 9. Attributes (min & max)
  const activeAttrKeys = new Set<string>([
    ...Object.keys(f.attrMin),
    ...Object.keys(f.attrMax),
  ]);
  for (const key of activeAttrKeys) {
    const minStr = f.attrMin[key] ?? "";
    const maxStr = f.attrMax[key] ?? "";
    if (!hasText(minStr) && !hasText(maxStr)) continue;
    const val = readAttrValue(item, key);
    if (!matchesNumericRange(val, minStr, maxStr)) return false;
  }

  // 10. Traits
  if (f.traits.length > 0) {
    const rawTraits = item.traits;
    const traitList: string[] = Array.isArray(rawTraits)
      ? rawTraits.map((t) => normalizeSearch(String(t)))
      : typeof rawTraits === "string"
      ? rawTraits
          .split(/[,;]+/)
          .map((t) => normalizeSearch(t))
          .filter(Boolean)
      : [];

    if (traitList.length === 0) return false;
    for (const reqTrait of f.traits) {
      const normReq = normalizeSearch(reqTrait);
      const found = traitList.some(
        (t) => t === normReq || t.includes(normReq)
      );
      if (!found) return false;
    }
  }

  return true;
}

// ---------------------------------------------------------------------------
// Bridge `/api/scout` Parameter Builder
// ---------------------------------------------------------------------------

export interface AdvancedScoutParams {
  query?: string;
  minCa?: number;
  maxCa?: number;
  minPa?: number;
  maxPa?: number;
  minAge?: number;
  maxAge?: number;
  maxWage?: number;
  contractExpiringMonths?: number;
  nationality?: string;
  language?: string;
  gender?: "male" | "female";
  newgen?: "only" | "exclude";
  freeAgent?: boolean;
  role?: "player" | "staff" | "gk";
  position?: string;
  minConsistency?: number;
  minImportantMatches?: number;
  minProfessionalism?: number;
  maxInjuryProneness?: number;
  attrs?: string;
}

export function buildScoutParamsFromAdvanced(
  f: AdvancedSearchFilter
): AdvancedScoutParams {
  const params: AdvancedScoutParams = {};

  if (hasText(f.name)) {
    params.query = f.name.trim();
  }

  const minCa = parseNumericBound(f.minCa);
  if (minCa !== null) params.minCa = Math.trunc(minCa);
  const maxCa = parseNumericBound(f.maxCa);
  if (maxCa !== null) params.maxCa = Math.trunc(maxCa);

  const minPa = parseNumericBound(f.minPa);
  if (minPa !== null) params.minPa = Math.trunc(minPa);
  const maxPa = parseNumericBound(f.maxPa);
  if (maxPa !== null) params.maxPa = Math.trunc(maxPa);

  const minAge = parseNumericBound(f.minAge);
  if (minAge !== null) params.minAge = Math.trunc(minAge);
  const maxAge = parseNumericBound(f.maxAge);
  if (maxAge !== null) params.maxAge = Math.trunc(maxAge);

  const maxWage = parseNumericBound(f.maxWage);
  if (maxWage !== null && maxWage > 0) params.maxWage = Math.round(maxWage);

  if (hasText(f.expiresMonths)) {
    const months = parseInt(f.expiresMonths, 10);
    if (Number.isFinite(months) && months > 0) {
      params.contractExpiringMonths = months;
    }
  }

  if (hasText(f.nationality)) {
    params.nationality = f.nationality.trim();
  }

  if (hasText(f.language)) {
    params.language = f.language.trim();
  }

  if (f.female === "only") {
    params.gender = "female";
  } else if (f.female === "exclude") {
    params.gender = "male";
  }

  if (f.newgen === "only" || f.newgen === "exclude") {
    params.newgen = f.newgen;
  }

  if (f.freeAgent) {
    params.freeAgent = true;
  }

  if (f.target === "staff" || f.staff === "only") {
    params.role = "staff";
  } else if (f.target === "player") {
    if (f.positions.length === 1 && f.positions[0] === "GK") {
      params.role = "gk";
    } else if (f.staff === "exclude" || f.positions.length > 0) {
      params.role = "player";
    }
  }

  if (f.positions.length > 0) {
    params.position = f.positions.join(",");
  }

  // Hidden attribute direct Bridge parameters
  const minConsistency = parseNumericBound(f.attrMin.Consistency);
  if (minConsistency !== null) {
    params.minConsistency = Math.max(1, Math.min(20, Math.round(minConsistency)));
  }
  const minImportantMatches = parseNumericBound(f.attrMin.ImportantMatches);
  if (minImportantMatches !== null) {
    params.minImportantMatches = Math.max(
      1,
      Math.min(20, Math.round(minImportantMatches))
    );
  }
  const minProfessionalism = parseNumericBound(f.attrMin.Professionalism);
  if (minProfessionalism !== null) {
    params.minProfessionalism = Math.max(
      1,
      Math.min(20, Math.round(minProfessionalism))
    );
  }
  const maxInjuryProneness = parseNumericBound(f.attrMax.InjuryProneness);
  if (maxInjuryProneness !== null) {
    params.maxInjuryProneness = Math.max(
      1,
      Math.min(20, Math.round(maxInjuryProneness))
    );
  }

  // Serialize Attribute* minimum filters for Bridge /api/scout
  const attrRules: Array<{ attrKey: string; min: number }> = [];
  for (const [key, rawMin] of Object.entries(f.attrMin)) {
    if (!SCOUT_DIRECT_ATTR_KEYS.has(key) && !key.startsWith("Attribute")) {
      continue;
    }
    const min = parseNumericBound(rawMin);
    if (min !== null && min >= 1) {
      attrRules.push({ attrKey: key, min: Math.min(20, Math.round(min)) });
    }
  }
  const serialized = serializeAttrRules(attrRules);
  if (serialized) {
    params.attrs = serialized;
  }

  return params;
}

// ---------------------------------------------------------------------------
// localStorage Persistence Helpers
// ---------------------------------------------------------------------------

const VALID_TARGETS = new Set<AdvancedSearchTarget>(["player", "staff", "club"]);
const VALID_TRISTATES = new Set<TriStateFilter>(["any", "only", "exclude"]);
const VALID_POSITIONS = new Set<string>(PITCH_POSITION_CODES);
const VALID_EXPIRES = new Set<ContractExpiryMonthsFilter>(["", "6", "12", "18", "24"]);

function sanitizeStringRecord(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string" && v.trim() !== "") {
      out[k] = v.trim();
    }
  }
  return out;
}

export function sanitizeAdvancedSearchFilter(raw: unknown): AdvancedSearchFilter {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ...DEFAULT_ADVANCED_SEARCH_FILTER,
      positions: [],
      attrMin: {},
      attrMax: {},
      traits: [],
    };
  }
  const obj = raw as Record<string, unknown>;
  const str = (key: keyof AdvancedSearchFilter): string =>
    typeof obj[key] === "string" ? (obj[key] as string) : "";
  const bool = (key: keyof AdvancedSearchFilter): boolean =>
    typeof obj[key] === "boolean" ? (obj[key] as boolean) : false;
  const tri = (key: keyof AdvancedSearchFilter): TriStateFilter =>
    typeof obj[key] === "string" && VALID_TRISTATES.has(obj[key] as TriStateFilter)
      ? (obj[key] as TriStateFilter)
      : "any";

  const target: AdvancedSearchTarget =
    typeof obj.target === "string" && VALID_TARGETS.has(obj.target as AdvancedSearchTarget)
      ? (obj.target as AdvancedSearchTarget)
      : "player";

  const expiresMonths: ContractExpiryMonthsFilter =
    typeof obj.expiresMonths === "string" &&
    VALID_EXPIRES.has(obj.expiresMonths as ContractExpiryMonthsFilter)
      ? (obj.expiresMonths as ContractExpiryMonthsFilter)
      : "";

  const positions: PitchPositionCode[] = Array.isArray(obj.positions)
    ? Array.from(
        new Set(
          obj.positions.filter(
            (p): p is PitchPositionCode =>
              typeof p === "string" && VALID_POSITIONS.has(p)
          )
        )
      )
    : [];

  const traits: string[] = Array.isArray(obj.traits)
    ? Array.from(
        new Set(
          obj.traits
            .filter((t): t is string => typeof t === "string" && t.trim().length > 0)
            .map((t) => t.trim())
        )
      )
    : [];

  return {
    target,
    name: str("name"),
    minAge: str("minAge"),
    maxAge: str("maxAge"),
    nationality: str("nationality"),
    language: str("language"),
    minHeight: str("minHeight"),
    maxHeight: str("maxHeight"),
    female: tri("female"),
    newgen: tri("newgen"),
    staff: tri("staff"),
    unhappy: bool("unhappy"),
    injured: bool("injured"),
    banned: bool("banned"),
    minApps: str("minApps"),
    maxApps: str("maxApps"),
    minGoals: str("minGoals"),
    maxGoals: str("maxGoals"),
    minHomeRep: str("minHomeRep"),
    maxHomeRep: str("maxHomeRep"),
    minCurrentRep: str("minCurrentRep"),
    maxCurrentRep: str("maxCurrentRep"),
    minWorldRep: str("minWorldRep"),
    maxWorldRep: str("maxWorldRep"),
    minCa: str("minCa"),
    maxCa: str("maxCa"),
    minPa: str("minPa"),
    maxPa: str("maxPa"),
    positions,
    minLeftFoot: str("minLeftFoot"),
    maxLeftFoot: str("maxLeftFoot"),
    minRightFoot: str("minRightFoot"),
    maxRightFoot: str("maxRightFoot"),
    freeAgent: bool("freeAgent"),
    competition: str("competition"),
    club: str("club"),
    futureTransfer: bool("futureTransfer"),
    transferListed: bool("transferListed"),
    loanListed: bool("loanListed"),
    onLoan: bool("onLoan"),
    squadStatus: str("squadStatus"),
    contractType: str("contractType"),
    minWage: str("minWage"),
    maxWage: str("maxWage"),
    minValue: str("minValue"),
    maxValue: str("maxValue"),
    expiresMonths,
    hasReleaseClause: bool("hasReleaseClause"),
    attrMin: sanitizeStringRecord(obj.attrMin),
    attrMax: sanitizeStringRecord(obj.attrMax),
    traits,
    clubStatus: str("clubStatus"),
    playableOnly: bool("playableOnly"),
    humanOnly: bool("humanOnly"),
    minBudget: str("minBudget"),
    maxBudget: str("maxBudget"),
  };
}

export function loadAdvancedSearchFilter(
  storageKey = ADVANCED_SEARCH_STORAGE_KEY
): AdvancedSearchFilter {
  if (typeof window === "undefined" || !window.localStorage) {
    return sanitizeAdvancedSearchFilter(null);
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return sanitizeAdvancedSearchFilter(null);
    return sanitizeAdvancedSearchFilter(JSON.parse(raw));
  } catch {
    return sanitizeAdvancedSearchFilter(null);
  }
}

export function saveAdvancedSearchFilter(
  filter: AdvancedSearchFilter,
  storageKey = ADVANCED_SEARCH_STORAGE_KEY
): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(filter));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearAdvancedSearchFilter(
  storageKey = ADVANCED_SEARCH_STORAGE_KEY
): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.removeItem(storageKey);
  } catch {
    // Ignore storage errors
  }
}
