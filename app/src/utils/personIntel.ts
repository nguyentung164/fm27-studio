import type {
  EntityKind,
  RamClubFinancesResponse,
  RamPersonRelationshipEntry,
  WagePeriod,
} from "../types";
import { formatMoney } from "./text";

// ============================================================================
// FM27 Studio — Person RAM Intel & World Club Finance Utilities
// ============================================================================

const SQUAD_STATUS_LABELS: Readonly<Record<number, string>> = {
  0: "Chưa thiết lập",
  1: "Ngôi sao",
  2: "Đá chính quan trọng",
  3: "Đá chính thường xuyên",
  4: "Xoay tua",
  5: "Dự bị ảnh hưởng",
  6: "Dự bị",
  7: "Khẩn cấp",
  8: "Tương lai",
  9: "Cầu thủ trẻ",
  10: "Dư thừa",
  11: "Không nằm trong kế hoạch",
};

const CONTRACT_JOB_LABELS: Readonly<Record<number, string>> = {
  0: "Không xác định",
  1: "Cầu thủ",
  2: "Cầu thủ kiêm HLV",
  3: "HLV trưởng",
  4: "Trợ lý HLV",
  5: "HLV / Nhân sự",
  6: "Giám đốc bóng đá",
  7: "Trưởng tuyển trạch",
  8: "Tuyển trạch viên",
  9: "Bác sĩ / Y tế",
  10: "Ban lãnh đạo",
  11: "HLV đội trẻ",
  12: "HLV thủ môn",
  13: "HLV thể lực",
  14: "Chuyên viên phân tích",
};

const CONTRACT_TRANSFER_TYPE_LABELS: Readonly<Record<number, string>> = {
  0: "Hợp đồng chính thức",
  1: "Bán chuyên",
  2: "Nghiệp dư",
  3: "Đào tạo trẻ",
  4: "Cho mượn",
  5: "Thử việc",
  6: "Không hợp đồng",
};

const VALID_ENTITY_KINDS: ReadonlySet<EntityKind> = new Set<EntityKind>([
  "club",
  "person",
  "nation",
  "national_team",
  "competition",
]);

const ENTITY_KIND_LABELS: Readonly<Record<EntityKind, string>> = {
  club: "CLB",
  person: "Nhân sự",
  nation: "Quốc gia",
  national_team: "ĐTQG",
  competition: "Giải đấu",
};

/**
 * Map FM27 `FULL_CONTRACT.SquadStatus` (`PMsq`) code to a Vietnamese playing-time label.
 */
export function getContractSquadStatusLabel(code?: number | null): string {
  if (code === undefined || code === null || !Number.isFinite(code)) {
    return "—";
  }
  const intCode = Math.trunc(code);
  if (intCode < 0) return "—";
  return SQUAD_STATUS_LABELS[intCode] ?? `Vai trò #${intCode}`;
}

/**
 * Map FM27 `FULL_CONTRACT.Job` (`Sjob`) code to a Vietnamese role/job title.
 */
export function getContractJobLabel(code?: number | null): string {
  if (code === undefined || code === null || !Number.isFinite(code)) {
    return "—";
  }
  const intCode = Math.trunc(code);
  if (intCode < 0) return "—";
  return CONTRACT_JOB_LABELS[intCode] ?? `Chức vụ #${intCode}`;
}

/**
 * Map FM27 `CONTRACT.TransferType` (`CtrT`) code to a Vietnamese contract type label.
 */
export function getContractTransferTypeLabel(code?: number): string {
  if (code === undefined || code === null || !Number.isFinite(code)) {
    return "—";
  }
  const intCode = Math.trunc(code);
  if (intCode < 0) return "—";
  return CONTRACT_TRANSFER_TYPE_LABELS[intCode] ?? `Loại HĐ #${intCode}`;
}

/**
 * Convert a weekly wage into the user's preferred wage display period
 * (`weekly`: ×1, `monthly`: ×52/12, `yearly`: ×52).
 */
export function formatWageForPeriod(
  weeklyWage: number | undefined | null,
  currencySymbol = "£",
  wagePeriod: WagePeriod = "weekly"
): string {
  if (
    weeklyWage === undefined ||
    weeklyWage === null ||
    !Number.isFinite(weeklyWage)
  ) {
    return "—";
  }
  if (wagePeriod === "yearly") {
    return `${formatMoney(weeklyWage * 52, currencySymbol)}/năm`;
  }
  if (wagePeriod === "monthly") {
    return `${formatMoney((weeklyWage * 52) / 12, currencySymbol)}/tháng`;
  }
  return `${formatMoney(weeklyWage, currencySymbol)}/tuần`;
}

export interface RelationshipMeta {
  label: string;
  isNegative: boolean;
  jumpKind: EntityKind | null;
}

/**
 * Resolve an `EntityKind | null` and Vietnamese relationship description from a RAM
 * `RamPersonRelationshipEntry`.
 */
export function getRelationshipMeta(
  entry: RamPersonRelationshipEntry
): RelationshipMeta {
  const rawKind = (entry?.entityKind ?? "").trim().toLowerCase();
  const jumpKind: EntityKind | null = VALID_ENTITY_KINDS.has(
    rawKind as EntityKind
  )
    ? (rawKind as EntityKind)
    : null;

  const relType =
    typeof entry?.relationshipType === "number" &&
    Number.isFinite(entry.relationshipType)
      ? Math.trunc(entry.relationshipType)
      : null;

  const noun =
    jumpKind === "club"
      ? "CLB"
      : jumpKind === "person"
      ? "người"
      : jumpKind === "nation"
      ? "quốc gia"
      : jumpKind === "national_team"
      ? "ĐTQG"
      : jumpKind === "competition"
      ? "giải đấu"
      : "đối tượng";

  if (relType === null) {
    return {
      label: jumpKind ? `Liên kết ${ENTITY_KIND_LABELS[jumpKind]}` : "Liên kết",
      isNegative: false,
      jumpKind,
    };
  }

  if (relType < 0) {
    return {
      label: `Không ưa ${noun}`,
      isNegative: true,
      jumpKind,
    };
  }

  switch (relType) {
    case 0:
      return { label: "Thân thiết", isNegative: false, jumpKind };
    case 1:
      return {
        label:
          jumpKind === "club"
            ? "CLB yêu thích"
            : jumpKind === "person"
            ? "Người yêu thích"
            : "Yêu thích",
        isNegative: false,
        jumpKind,
      };
    case 2:
      return { label: "Biểu tượng", isNegative: false, jumpKind };
    case 3:
      return { label: "Huyền thoại", isNegative: false, jumpKind };
    case 4:
      return { label: "Thần tượng", isNegative: false, jumpKind };
    case 5:
      return { label: "Bạn thân", isNegative: false, jumpKind };
    case 6:
      return { label: "Đồng đội thân thiết", isNegative: false, jumpKind };
    case 7:
      return { label: "HLV ưa thích", isNegative: false, jumpKind };
    case 8:
      return { label: "Gia đình / Người thân", isNegative: false, jumpKind };
    case 9:
      return { label: "Đồng nghiệp / Đại diện", isNegative: false, jumpKind };
    case 10:
      return { label: "Gắn bó đặc biệt", isNegative: false, jumpKind };
    case 11:
      return {
        label:
          jumpKind === "club"
            ? "CLB không ưa"
            : jumpKind === "person"
            ? "Người không ưa"
            : "Không ưa",
        isNegative: true,
        jumpKind,
      };
    case 12:
      return { label: "Đối thủ kình địch", isNegative: true, jumpKind };
    case 13:
      return { label: "Kình địch gay gắt", isNegative: true, jumpKind };
    case 14:
      return { label: "Bất hòa HLV", isNegative: true, jumpKind };
    case 15:
      return { label: "Mâu thuẫn cá nhân", isNegative: true, jumpKind };
    case 16:
      return { label: "Không muốn trở lại", isNegative: true, jumpKind };
    default:
      return {
        label: jumpKind
          ? `${ENTITY_KIND_LABELS[jumpKind]} · Quan hệ #${relType}`
          : `Quan hệ #${relType}`,
        isNegative: false,
        jumpKind,
      };
  }
}

export function getEntityKindShortLabel(kind: EntityKind | null): string {
  if (!kind) return "Khác";
  return ENTITY_KIND_LABELS[kind];
}

// ---------------------------------------------------------------------------
// Extended Person Intel Extractor (typed safe reader for `extended` bag)
// ---------------------------------------------------------------------------

export interface PersonIntelPersonality {
  adaptability: number;
  ambition: number;
  loyalty: number;
  pressure: number;
  professionalism: number;
  sportsmanship: number;
  temperament: number;
  controversy: number;
}

export interface PersonIntelPlayerHidden {
  ca?: number;
  pa?: number;
  consistency: number;
  importantMatches: number;
  injuryProneness: number;
  versatility: number;
  dirtiness: number;
}

export interface ExtractedPersonIntelExtended {
  dobIso?: string;
  intlCaps: number;
  intlGoals: number;
  u21Caps: number;
  u21Goals: number;
  personality: PersonIntelPersonality | null;
  player: PersonIntelPlayerHidden | null;
}

function readOptionalInt(obj: Record<string, unknown>, key: string): number | null {
  const val = obj[key];
  if (typeof val === "number" && Number.isFinite(val)) return Math.trunc(val);
  return null;
}

export function extractPersonIntelExtended(
  raw: Record<string, unknown> | undefined | null
): ExtractedPersonIntelExtended {
  const empty: ExtractedPersonIntelExtended = {
    intlCaps: 0,
    intlGoals: 0,
    u21Caps: 0,
    u21Goals: 0,
    personality: null,
    player: null,
  };
  if (!raw || typeof raw !== "object") return empty;

  const dobIso =
    typeof raw.dobIso === "string" && raw.dobIso.trim()
      ? raw.dobIso.trim()
      : undefined;
  const intlCaps = Math.max(0, readOptionalInt(raw, "intlCaps") ?? 0);
  const intlGoals = Math.max(0, readOptionalInt(raw, "intlGoals") ?? 0);
  const u21Caps = Math.max(0, readOptionalInt(raw, "u21Caps") ?? 0);
  const u21Goals = Math.max(0, readOptionalInt(raw, "u21Goals") ?? 0);

  let personality: PersonIntelPersonality | null = null;
  if (raw.personality && typeof raw.personality === "object") {
    const p = raw.personality as Record<string, unknown>;
    const adaptability = readOptionalInt(p, "adaptability");
    const ambition = readOptionalInt(p, "ambition");
    const loyalty = readOptionalInt(p, "loyalty");
    const pressure = readOptionalInt(p, "pressure");
    const professionalism = readOptionalInt(p, "professionalism");
    const sportsmanship = readOptionalInt(p, "sportsmanship");
    const temperament = readOptionalInt(p, "temperament");
    const controversy = readOptionalInt(p, "controversy");
    if (
      adaptability !== null ||
      ambition !== null ||
      loyalty !== null ||
      pressure !== null ||
      professionalism !== null ||
      sportsmanship !== null ||
      temperament !== null ||
      controversy !== null
    ) {
      personality = {
        adaptability: adaptability ?? 0,
        ambition: ambition ?? 0,
        loyalty: loyalty ?? 0,
        pressure: pressure ?? 0,
        professionalism: professionalism ?? 0,
        sportsmanship: sportsmanship ?? 0,
        temperament: temperament ?? 0,
        controversy: controversy ?? 0,
      };
    }
  }

  let player: PersonIntelPlayerHidden | null = null;
  if (raw.player && typeof raw.player === "object") {
    const pl = raw.player as Record<string, unknown>;
    const consistency = readOptionalInt(pl, "consistency");
    const importantMatches = readOptionalInt(pl, "importantMatches");
    const injuryProneness = readOptionalInt(pl, "injuryProneness");
    const versatility = readOptionalInt(pl, "versatility");
    const dirtiness = readOptionalInt(pl, "dirtiness");
    if (
      consistency !== null ||
      importantMatches !== null ||
      injuryProneness !== null ||
      versatility !== null ||
      dirtiness !== null
    ) {
      const ca = readOptionalInt(pl, "ca");
      const pa = readOptionalInt(pl, "pa");
      player = {
        ...(ca !== null ? { ca } : {}),
        ...(pa !== null ? { pa } : {}),
        consistency: consistency ?? 0,
        importantMatches: importantMatches ?? 0,
        injuryProneness: injuryProneness ?? 0,
        versatility: versatility ?? 0,
        dirtiness: dirtiness ?? 0,
      };
    }
  }

  return {
    ...(dobIso ? { dobIso } : {}),
    intlCaps,
    intlGoals,
    u21Caps,
    u21Goals,
    personality,
    player,
  };
}

// ---------------------------------------------------------------------------
// Club Finances & Comparator Helpers
// ---------------------------------------------------------------------------

export interface SugarDaddyInfo {
  label: string;
  tone: "emerald" | "amber" | "muted";
}

/**
 * Map FM27 `CLUB_FINANCE.SugarDaddy` code to Vietnamese label and visual tone.
 */
export function getSugarDaddyLabel(code?: number): SugarDaddyInfo {
  if (code === undefined || code === null || !Number.isFinite(code)) {
    return { label: "Không có (Tự chủ)", tone: "muted" };
  }
  const intCode = Math.trunc(code);
  switch (intCode) {
    case 0:
      return { label: "Không có (Tự chủ)", tone: "muted" };
    case 1:
      return { label: "Foreground (Đầu tư mạnh)", tone: "emerald" };
    case 2:
      return { label: "Background (Hỗ trợ ngầm)", tone: "amber" };
    case 3:
      return { label: "Underwriter (Bảo lãnh nợ)", tone: "amber" };
    default:
      if (intCode < 0) {
        return { label: "Không có (Tự chủ)", tone: "muted" };
      }
      return { label: `Nhà hảo tâm (#${intCode})`, tone: "amber" };
  }
}

export interface TransferEmbargoInfo {
  label: string;
  active: boolean;
}

/**
 * Map FM27 `CLUB_FINANCE.TransferEmbargoType` code to Vietnamese status & active flag.
 */
export function getTransferEmbargoLabel(code?: number): TransferEmbargoInfo {
  if (code === undefined || code === null || !Number.isFinite(code)) {
    return { label: "Không bị cấm", active: false };
  }
  const intCode = Math.trunc(code);
  if (intCode <= 0) {
    return { label: "Không bị cấm", active: false };
  }
  switch (intCode) {
    case 1:
      return { label: "Cấm chuyển nhượng (Đang tiếp quản)", active: true };
    case 2:
      return { label: "Cấm chuyển nhượng (Tài chính / FFP)", active: true };
    case 3:
      return { label: "Cấm chuyển nhượng (Kỷ luật)", active: true };
    case 4:
      return { label: "Cấm chuyển nhượng (Phá sản / Quản trị)", active: true };
    default:
      return { label: `Cấm chuyển nhượng (#${intCode})`, active: true };
  }
}

export type ClubFinanceMetricFormat =
  | "money"
  | "wage"
  | "rating20"
  | "count"
  | "reputation";

export interface ClubFinanceMetricRow {
  key: string;
  label: string;
  section: "finance" | "facilities" | "club";
  format: ClubFinanceMetricFormat;
  myValue: number | null;
  targetValue: number | null;
  /** `targetValue - myValue` when both values are present */
  delta: number | null;
  winner: "my" | "target" | "tie" | "none";
  maxScale?: number;
}

function readMetricNumber(
  val: number | undefined | null,
  allowNegative: boolean
): number | null {
  if (typeof val !== "number" || !Number.isFinite(val)) return null;
  if (!allowNegative && val < 0) return null;
  return val;
}

function resolveClubReputation(
  club: RamClubFinancesResponse | null
): number | null {
  if (!club) return null;
  const worldRep = readMetricNumber(club.worldReputation, false);
  if (worldRep !== null && worldRep > 0) return worldRep;
  const mainRep = readMetricNumber(club.reputation, false);
  if (mainRep !== null && mainRep > 0) return mainRep;
  return worldRep ?? mainRep;
}

/**
 * Build structured comparison rows across Finance, 5 Facilities (/20), Attendance,
 * Season Tickets, Social Followers, and World Reputation between `myClub` and `targetClub`.
 */
export function buildClubFinanceComparison(
  myClub: RamClubFinancesResponse | null,
  targetClub: RamClubFinancesResponse
): ClubFinanceMetricRow[] {
  const specs: Array<{
    key: string;
    label: string;
    section: ClubFinanceMetricRow["section"];
    format: ClubFinanceMetricFormat;
    allowNegative?: boolean;
    maxScale?: number;
    read: (c: RamClubFinancesResponse | null) => number | null;
  }> = [
    {
      key: "balance",
      label: "Số dư ngân hàng",
      section: "finance",
      format: "money",
      allowNegative: true,
      read: (c) => (c ? readMetricNumber(c.balance, true) : null),
    },
    {
      key: "transferBudget",
      label: "Quỹ chuyển nhượng",
      section: "finance",
      format: "money",
      read: (c) => (c ? readMetricNumber(c.transferBudget, false) : null),
    },
    {
      key: "wageBudget",
      label: "Quỹ lương",
      section: "finance",
      format: "wage",
      read: (c) => (c ? readMetricNumber(c.wageBudget, false) : null),
    },
    {
      key: "trainingFacilities",
      label: "Cơ sở tập luyện",
      section: "facilities",
      format: "rating20",
      maxScale: 20,
      read: (c) => (c ? readMetricNumber(c.trainingFacilities, false) : null),
    },
    {
      key: "youthFacilities",
      label: "Đào tạo trẻ",
      section: "facilities",
      format: "rating20",
      maxScale: 20,
      read: (c) => (c ? readMetricNumber(c.youthFacilities, false) : null),
    },
    {
      key: "juniorCoaching",
      label: "Huấn luyện trẻ",
      section: "facilities",
      format: "rating20",
      maxScale: 20,
      read: (c) => (c ? readMetricNumber(c.juniorCoaching, false) : null),
    },
    {
      key: "youthRecruitment",
      label: "Tuyển trạch trẻ",
      section: "facilities",
      format: "rating20",
      maxScale: 20,
      read: (c) => (c ? readMetricNumber(c.youthRecruitment, false) : null),
    },
    {
      key: "corporateFacilities",
      label: "Cơ sở thương mại",
      section: "facilities",
      format: "rating20",
      maxScale: 20,
      read: (c) => (c ? readMetricNumber(c.corporateFacilities, false) : null),
    },
    {
      key: "avgAttendance",
      label: "Khán giả trung bình",
      section: "club",
      format: "count",
      read: (c) => (c ? readMetricNumber(c.avgAttendance, false) : null),
    },
    {
      key: "seasonTicketHolders",
      label: "Vé cả mùa",
      section: "club",
      format: "count",
      read: (c) => (c ? readMetricNumber(c.seasonTicketHolders, false) : null),
    },
    {
      key: "socialMediaFollowers",
      label: "Người theo dõi MXH",
      section: "club",
      format: "count",
      read: (c) => (c ? readMetricNumber(c.socialMediaFollowers, false) : null),
    },
    {
      key: "worldReputation",
      label: "Danh tiếng thế giới",
      section: "club",
      format: "reputation",
      maxScale: 10000,
      read: (c) => resolveClubReputation(c),
    },
  ];

  return specs.map((spec) => {
    const myValue = spec.read(myClub);
    const targetValue = spec.read(targetClub);
    let delta: number | null = null;
    let winner: ClubFinanceMetricRow["winner"] = "none";

    if (myValue !== null && targetValue !== null) {
      delta = targetValue - myValue;
      if (targetValue > myValue) winner = "target";
      else if (myValue > targetValue) winner = "my";
      else winner = "tie";
    }

    return {
      key: spec.key,
      label: spec.label,
      section: spec.section,
      format: spec.format,
      myValue,
      targetValue,
      delta,
      winner,
      ...(spec.maxScale !== undefined ? { maxScale: spec.maxScale } : {}),
    };
  });
}
