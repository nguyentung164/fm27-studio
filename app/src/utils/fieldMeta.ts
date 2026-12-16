import type {
  EntityKind,
  EntityResponse,
  FieldItem,
  FieldKind,
  FieldSemanticType,
  NationEntry,
  PresetCategory,
  RadarAxis,
  RawEntityResponse,
  RawFieldItem,
  VaultEntityCategory,
} from "../types";
import { formatMoney, normalizeBoolString, normalizeSearch } from "./text";

// ---------------------------------------------------------------------------
// Live Dynamic Nation Map (Bridge v3.0 /api/nations + verified fallbacks)
// ---------------------------------------------------------------------------

const VERIFIED_NATION_INDEX_MAP: Readonly<Record<number, string>> = {
  40: "Nam Phi",
  90: "Việt Nam",
  131: "Bỉ",
  138: "Đan Mạch",
  142: "Phần Lan",
  162: "Bồ Đào Nha",
};

let liveNationMap: Record<number, NationEntry> = {};

export function setLiveNationMap(nations: NationEntry[]): void {
  const next: Record<number, NationEntry> = {};
  if (Array.isArray(nations)) {
    for (const n of nations) {
      if (n && Number.isInteger(n.dbIndex) && n.dbIndex >= 0 && n.name) {
        next[n.dbIndex] = n;
      }
    }
  }
  liveNationMap = next;
}

export function getLiveNationMap(): Record<number, NationEntry> {
  return { ...liveNationMap };
}

export function getLiveNationNameMap(): Record<number, string> {
  const out: Record<number, string> = {};
  for (const [k, v] of Object.entries(liveNationMap)) {
    if (v?.name) out[Number(k)] = v.name;
  }
  return out;
}

export function resolveNationName(
  id: number,
  dynamicMap?: Record<number, string>
): string | null {
  if (!Number.isInteger(id)) return null;
  if (id < 0) return "Chưa chọn";
  if (dynamicMap && dynamicMap[id]) return dynamicMap[id];
  if (liveNationMap[id]?.name) return liveNationMap[id].name;
  return VERIFIED_NATION_INDEX_MAP[id] ?? null;
}

export function formatNationName(id: number | string): string {
  const num =
    typeof id === "number" ? id : parseInt(String(id ?? "").trim(), 10);
  if (Number.isNaN(num)) return String(id ?? "").trim() || "—";
  if (num < 0) return "Chưa chọn";
  if (liveNationMap[num]?.name) return liveNationMap[num].name;
  if (VERIFIED_NATION_INDEX_MAP[num]) return VERIFIED_NATION_INDEX_MAP[num];
  return `#${num}`;
}

// ---------------------------------------------------------------------------
// FM27 Database Table Type Labels (v4.0 DBRecordPicker & Live Table Editor)
// ---------------------------------------------------------------------------

export const DB_TABLE_TYPE_LABELS: Record<number, string> = {
  0: "Giải thưởng",
  1: "Cầu thủ / Nhân sự",
  2: "Thành phố",
  3: "Câu lạc bộ",
  5: "Châu lục",
  6: "Chấn thương",
  7: "Kênh truyền thông",
  8: "Ngôn ngữ",
  9: "Đội tuyển QG",
  10: "Quốc gia",
  18: "Trận Derby",
  19: "Khu vực",
  21: "Sân vận động",
  24: "Đội bóng",
  25: "Giải đấu",
  56: "Thỏa thuận / Hiệp định",
};

export function getDbTableTypeLabel(tableType?: number): string {
  if (
    tableType === undefined ||
    tableType === null ||
    !Number.isFinite(tableType)
  ) {
    return "Bản ghi DB";
  }
  const key = Math.trunc(tableType);
  return DB_TABLE_TYPE_LABELS[key] ?? `Bảng #${key}`;
}

// ---------------------------------------------------------------------------
// Weekly Wage Formatter (Bridge v3.0 numeric OR formatted string wages)
// ---------------------------------------------------------------------------

export function formatWeeklyWage(
  raw: string | number | undefined,
  currencySymbol = "£"
): string | null {
  if (raw === undefined || raw === null) return null;

  const formatNumeric = (num: number): string | null => {
    if (!Number.isFinite(num) || num <= 0) return null;
    if (num >= 1_000_000) {
      return `${currencySymbol}${(num / 1_000_000).toFixed(2)}M/w`;
    }
    if (num >= 1_000) {
      return `${currencySymbol}${Math.round(num / 1_000)}K/w`;
    }
    return `${currencySymbol}${Math.round(num)}/w`;
  };

  if (typeof raw === "number") {
    return formatNumeric(raw);
  }

  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === "0" || trimmed.toLowerCase() === "0/w") {
      return null;
    }
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      return formatNumeric(Number(trimmed));
    }
    return trimmed;
  }

  return null;
}

// ---------------------------------------------------------------------------
// Live FM27 Fitness Scale Normalizer (PersonReference 0..100/-1 vs IGE 0..10000)
// ---------------------------------------------------------------------------

/**
 * Normalizes FM27 Condition/Sharpness values across both live PersonReference (0..100, -1 = unavailable)
 * and IGE EditorField / mock (0..10000) scales into a clean 0..100 percentage, or `null` when unavailable.
 */
export function normalizeFitnessPct(raw: number | undefined | null): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0) return null;
  if (raw === 0) return 0;
  if (raw > 100) return Math.max(0, Math.min(100, Math.round(raw / 100)));
  return Math.max(0, Math.min(100, Math.round(raw)));
}

// ---------------------------------------------------------------------------
// ISO Date & Hex Color Utilities (Bridge v3.0 native date / color support)
// ---------------------------------------------------------------------------

const ISO_DATE_RX = /^(\d{4})-(\d{2})-(\d{2})$/;
const MIN_WRITABLE_GAME_YEAR = 1900;
const MAX_WRITABLE_GAME_YEAR = 2150;

export function isValidIsoDate(val: string): boolean {
  if (typeof val !== "string") return false;
  const trimmed = val.trim();
  const m = ISO_DATE_RX.exec(trimmed);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(0);
  dt.setUTCFullYear(y, mo - 1, d);
  dt.setUTCHours(0, 0, 0, 0);
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === mo - 1 &&
    dt.getUTCDate() === d
  );
}

export function isWritableGameDate(val: string): boolean {
  if (!isValidIsoDate(val)) return false;
  const y = Number(val.trim().slice(0, 4));
  return y >= MIN_WRITABLE_GAME_YEAR && y <= MAX_WRITABLE_GAME_YEAR;
}

export function formatIsoDateDisplay(val: string): string {
  const trimmed = (val ?? "").trim();
  if (!isValidIsoDate(trimmed)) return trimmed || "—";
  const [yyyy, mm, dd] = trimmed.split("-");
  return `${dd}/${mm}/${yyyy}`;
}

export function calcAgeFromIsoDate(
  dob: string,
  refDateOrYear?: number | string
): number | null {
  if (!isValidIsoDate(dob)) return null;
  const [y, m, d] = dob.trim().split("-").map(Number);
  if (typeof refDateOrYear === "string" && isValidIsoDate(refDateOrYear)) {
    const [ry, rm, rd] = refDateOrYear.trim().split("-").map(Number);
    let age = ry - y;
    if (rm < m || (rm === m && rd < d)) {
      age -= 1;
    }
    return age >= 0 ? age : null;
  }
  if (typeof refDateOrYear === "number" && Number.isFinite(refDateOrYear)) {
    const age = Math.floor(refDateOrYear) - y;
    return age >= 0 ? age : null;
  }
  const now = new Date();
  let age = now.getFullYear() - y;
  const curMonth = now.getMonth() + 1;
  const curDay = now.getDate();
  if (curMonth < m || (curMonth === m && curDay < d)) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

export function shiftIsoDateYears(val: string, deltaYears: number): string {
  const trimmed = (val ?? "").trim();
  if (!isValidIsoDate(trimmed) || !Number.isFinite(deltaYears)) {
    return trimmed;
  }
  const [y, m, d] = trimmed.split("-").map(Number);
  const nextYear = Math.max(
    MIN_WRITABLE_GAME_YEAR,
    Math.min(MAX_WRITABLE_GAME_YEAR, y + Math.trunc(deltaYears))
  );
  const maxDayDt = new Date(0);
  maxDayDt.setUTCFullYear(nextYear, m, 0);
  const maxDay = maxDayDt.getUTCDate();
  const nextDay = Math.min(d, maxDay);
  return `${String(nextYear).padStart(4, "0")}-${String(m).padStart(
    2,
    "0"
  )}-${String(nextDay).padStart(2, "0")}`;
}

export function normalizeHexColor(val: string): string | null {
  if (typeof val !== "string") return null;
  const trimmed = val.trim();
  const shortMatch = /^#([0-9a-fA-F]{3})$/.exec(trimmed);
  if (shortMatch) {
    const [r, g, b] = shortMatch[1].split("");
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  const fullMatch = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
  if (fullMatch) {
    return `#${fullMatch[1]}`.toUpperCase();
  }
  return null;
}

function rgbaStringToHex(val: string): string | null {
  const m = (val ?? "").match(/RGBA\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!m) return null;
  const hex = [Number(m[1]), Number(m[2]), Number(m[3])]
    .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0"))
    .join("");
  return `#${hex}`.toUpperCase();
}

// ---------------------------------------------------------------------------
// Negative Dynamic PA Helpers
// ---------------------------------------------------------------------------

const DYNAMIC_PA_TABLE: Readonly<
  Record<number, { effective: number; ceiling: number; rangeText: string }>
> = {
  [-10]: { effective: 185, ceiling: 200, rangeText: "170–200" },
  [-95]: { effective: 175, ceiling: 190, rangeText: "160–190" },
  [-9]: { effective: 165, ceiling: 180, rangeText: "150–180" },
  [-85]: { effective: 155, ceiling: 170, rangeText: "140–170" },
  [-8]: { effective: 145, ceiling: 160, rangeText: "130–160" },
  [-75]: { effective: 135, ceiling: 150, rangeText: "120–150" },
  [-7]: { effective: 125, ceiling: 140, rangeText: "110–140" },
  [-65]: { effective: 115, ceiling: 130, rangeText: "100–130" },
  [-6]: { effective: 105, ceiling: 120, rangeText: "90–120" },
  [-55]: { effective: 95, ceiling: 110, rangeText: "80–110" },
  [-5]: { effective: 85, ceiling: 100, rangeText: "70–100" },
  [-45]: { effective: 75, ceiling: 90, rangeText: "60–90" },
  [-4]: { effective: 70, ceiling: 80, rangeText: "50–90" },
  [-35]: { effective: 60, ceiling: 70, rangeText: "45–75" },
  [-3]: { effective: 55, ceiling: 60, rangeText: "40–70" },
  [-25]: { effective: 45, ceiling: 50, rangeText: "30–60" },
  [-2]: { effective: 40, ceiling: 40, rangeText: "20–60" },
  [-15]: { effective: 30, ceiling: 30, rangeText: "15–45" },
  [-1]: { effective: 25, ceiling: 20, rangeText: "10–40" },
};

export function getDynamicPaCeiling(pa: number): number | null {
  if (!Number.isFinite(pa) || Number.isNaN(pa)) return null;
  const entry = DYNAMIC_PA_TABLE[pa];
  return entry ? entry.ceiling : null;
}

export function effectivePotential(pa: number): number {
  if (!Number.isFinite(pa) || Number.isNaN(pa)) return 0;
  const entry = DYNAMIC_PA_TABLE[pa];
  if (entry) return entry.effective;
  return pa;
}

export function formatPotentialBadge(pa: number): {
  label: string;
  isDynamic: boolean;
  rangeText?: string;
} {
  if (!Number.isFinite(pa) || Number.isNaN(pa)) {
    return { label: "—", isDynamic: false };
  }
  const entry = DYNAMIC_PA_TABLE[pa];
  if (entry) {
    return {
      label: `${pa} (${entry.rangeText})`,
      isDynamic: true,
      rangeText: entry.rangeText,
    };
  }
  if (pa < 0) {
    return { label: String(pa), isDynamic: true };
  }
  return { label: String(pa), isDynamic: false };
}

// ---------------------------------------------------------------------------
// Shared Attribute Exclusion Regexes (exported for EntityEditor Hero Max 20)
// ---------------------------------------------------------------------------

export const NEGATIVE_HIDDEN_ATTR_RX =
  /\b(injury proneness|dirtiness|controversy|de chan thuong|kha nang chan thuong|chan thuong|do choi ban|choi ban|gay tranh cai|tranh cai)\b/i;

export const SKIP_SUPERSTAR_ATTR_RX = /\b(eccentricity|do lap di|lap di)\b/i;

// ---------------------------------------------------------------------------
// Regex libraries (all matched against ASCII-normalized strings via normalizeSearch)
// ---------------------------------------------------------------------------

const ABILITY200_NAME_RX =
  /\b(current ability|potential ability|recommended current ability|recommended ca|nang luc hien tai|nang luc tiem nang|tiem nang|kha nang hien tai|kha nang tiem nang|nang luc de xuat|nang luc hien tai duoc de xuat|ca de xuat|diem ca|diem pa)\b/i;

const ABILITY200_EXACT_RX = /^(ca|pa|rca)$/i;

const ABILITY200_EXCLUDE_RX =
  /\b(danh gia|judg\w*|phat trien|develop\w*|attendance|khan gia)\b/i;
const ABILITY200_EXCLUDE_PATH_RX =
  /(kien thuc|knowledge|tuyen trach|scouting|huan luyen|coaching|chi so an|hidden)/i;

const POTENTIAL_ABILITY_RX = /\b(potential|tiem nang|pa)\b/i;

const REPUTATION10K_NAME_RX = /\b(reputation|danh tieng|uy tin)\b/i;

const FATIGUE_NAME_RX = /\b(fatigue|met moi|do met moi)\b/i;

const FITNESS10K_EXPLICIT_RX =
  /\b(condition|sharpness|match sharpness|match fitness|tinh trang the luc|the trang chung|the trang tran dau|do ben tran dau|do ben|do sac ben|sac ben|cam giac bong|the luc tran dau)\b/i;

const FITNESS10K_CONTEXT_NAME_RX = /^(tinh trang|the trang|fitness)$/i;
const FITNESS10K_EXCLUDE_PATH_RX =
  /(the chat|physical|huan luyen|coaching|nhan vien|staff)/i;
const STAFF_FITNESS_PATH_RX = /(nhan vien|staff|huan luyen|coaching)/i;

const CAPACITY_NAME_RX =
  /\b(capacity|suc chua|attendance|khan gia|cho ngoi|seated|seating|expansion capacity|ve mua|season ticket holders)\b/i;

const HEIGHT_NAME_RX = /\b(chieu cao|height)\b/i;
const WEIGHT_NAME_RX = /\b(can nang|weight)\b/i;
const PITCH_DIM_NAME_RX =
  /\b(chieu dai san|chieu rong san|pitch length|pitch width)\b/i;

const NATION_ID_EXACT_RX =
  /^(nation|nationality|nation id|nationality id|quoc gia|quoc tich|quoc gia chinh|quoc gia thu hai|second nation|declared nation|birth nation|quoc gia noi sinh|id quoc gia|ma quoc gia)$/i;
const NATION_ID_EXCLUDE_RX =
  /\b(caps|goals?|ban thang|khoac ao|danh tieng|reputation|so lan|ngay|date|giai|league|cup|tran|match|noi dia|home|trained|dao tao|chinh sach|policy)\b|(?<!xuong )\bcap\b(?!\s+do\b)/i;

const PERCENTAGE_NAME_RX =
  /\b(muc tang luong|muc giam luong|tang luong khi|giam luong khi|phan tram|percentage|percent|ty le|yearly wage rise|promotion wage rise|relegation wage drop)\b/i;

const CONTRACT_EXT_MATCHES_RX = /\bgia han.*(tran dau|matches|games)\b/i;
const CONTRACT_EXT_YEARS_RX = /\bgia han hop dong\b/i;

// Strictly word-boundary on ASCII-normalized text -> NEVER matches "goalkeeper", "capacity", "captain",
// Vietnamese "cấp độ" ("cap do"), or "xuống cấp" ("xuong cap")
const CAPS_GOALS_NAME_RX =
  /\b(caps|goals?|ban thang|khoac ao)\b|(?<!xuong )\bcap\b(?!\s+do\b)/i;

const SQUAD_NUMBER_NAME_RX =
  /\b(squad number|preferred squad number|shirt number|so ao|so ao ua thich)\b/i;

const YEAR_NAME_RX =
  /\b(year founded|year built|founded year|built year|nam thanh lap|nam xay dung|nam sinh)\b/i;

const AGE_NAME_RX = /^(age|tuoi)$/i;

const EXACT_WEEKLY_WAGE_NAME_RX =
  /^(luong|muc luong|luong tuan|luong co ban|wage|weekly wage|salary)$/i;
const WAGE_BUDGET_NAME_RX = /^(ngan sach luong|quy luong|wage budget)$/i;
const MATCH_BONUS_NAME_RX =
  /\b(tien thuong|bonus|phi ra san|appearance fee|du bi|unused sub|goal bonus|assist bonus|clean sheet|loyalty bonus|agent fee|phi trung thanh)\b/i;
const SCOUTING_BUDGET_NAME_RX =
  /\b(ngan sach tuyen trach|scouting budget)\b/i;

const TICKET_PRICE_NAME_RX =
  /\b(ticket price|season ticket price|gia ve|gia ve mua)\b/i;

const CURRENCY_NAME_RX =
  /\b(balance|so du|ngan sach|budget|quy luong|release clause|dieu khoan giai phong|minimum fee|phi giai phong|transfer fee|phi chuyen nhuong|transfer value|gia tri|asking price|gia yeu cau|debt|khoan no|no nan|sponsorship|tai tro|bank|ngan hang|reserve|du tru|revenue|doanh thu|income|thu nhap|expenditure|chi tieu|fee|phi|cash|tien mat|tien thuong)\b/i;
const CURRENCY_EXCLUDE_NAME_RX =
  /\b(trang thai|status|hao tam|benefactor|sugar daddy|mat san|pitch|ngay|date|phan tram|percentage|ty le|ratio|loai|type|nam|year|so luong|count|so lan|nguoi|holders|so do|doi hinh|formation|uu tien)\b/i;

const BALANCE_NAME_RX = /\b(so du|balance)\b/i;

const COLOR_NAME_RX =
  /\b(color|colour|mau sac|mau ao|mau chu|mau nen|foreground|background|trim|outline)\b/i;

const DATE_NAME_RX =
  /\b(date|dob|birthday|ngay sinh|ngay|het han|expires|joined|gia nhap|bat dau|ket thuc)\b/i;

// Section paths whose numeric fields are strictly 1..20 (or 0..20 for Staff/Hidden) attributes
const ATTR20_PATH_RX =
  /(ky thuat|technical|thu mon|goalkeep|tinh than|mental|the chat|physical|tinh huong co dinh|set piece|chi so an|hidden|vi tri|position|huan luyen|coaching|kien thuc|knowledge|y te|medical|xu huong|tendenc|vai tro nhan vien|staff role|chan thuan|preferred foot|tap luyen|huan luyen tre|co so vat chat dao tao tre|co so vat chat thuong mai|tuyen trach tre)/i;

// Paths where 0 is a valid FM27 attribute value (e.g., Manager Negotiating=0, Physiotherapy=0, Controversy=0)
const ZERO_ALLOWED_ATTR20_PATH_RX =
  /(kien thuc|knowledge|y te|medical|huan luyen|coaching|chi so an|hidden|xu huong|tendenc|vai tro|staff role)/i;

// The 5 club 1..20 facilities (plus English / Vietnamese variants)
const CLUB_FACILITY20_NAME_RX =
  /\b(tap luyen|co so vat chat tap luyen|training facilities|co so vat chat dao tao tre|dao tao tre|youth facilities|co so vat chat thuong mai|thuong mai|corporate facilities)\b/i;
const CLUB_JUNIOR_COACHING_RX =
  /\b(huan luyen (cau thu )?tre|junior coaching|youth coaching)\b/i;
const CLUB_YOUTH_RECRUITMENT_RX =
  /\b(tuyen chon cau thu tre|tuyen trach tre|youth recruitment)\b/i;
const CLUB_FACILITY20_EXACT_RX = /^(training|tap luyen|youth|corporate)$/i;
const CLUB_FACILITY20_EXCLUDE_RX =
  /\b(cost|chi phi|ngan sach|budget|nhan vien|staff|ten|name|nam|year|xuong cap|decay|suc chua|capacity|san van dong|stadium|mat san|pitch|importance|tam quan trong|level|cap do|khat khe|khac nghiet)\b/i;

// Position & foot exclusion helpers for core player attributes
const POSITION_PATH_RX = /(vi tri|position|chan thuan|preferred foot)/i;
const POSITION_OR_FOOT_NAME_RX =
  /^(goalkeeper|thu mon|defender left|hau ve trai|defender central|hau ve trung tam|trung ve|defender right|hau ve phai|wing back left|hau ve canh trai|hau ve bien tan cong trai|dm|defensive midfielder|tien ve phong ngu|wing back right|hau ve canh phai|hau ve bien tan cong phai|midfielder left|tien ve trai|midfielder central|tien ve trung tam|midfielder right|tien ve phai|attacking midfielder left|tien ve tan cong trai|attacking midfielder central|tien ve tan cong trung tam|attacking midfielder right|tien ve tan cong phai|striker|tien dao|left foot|right foot|chan trai|chan phai)$/i;

const CORE_PLAYER_ATTR_PATH_RX =
  /(ky thuat|technical|thu mon|goalkeep|tinh than|mental|the chat|physical|tinh huong co dinh|set piece|chi so an|hidden)/i;

const STAFF_ATTR_PATH_RX =
  /(huan luyen|coaching|kien thuc|knowledge|y te|medical|xu huong|tendenc|vai tro|staff role)/i;

const STAFF_ONLY_PATH_RX =
  /(vai tro nhan vien|staff role|xu huong|tendenc)/i;

const STADIUM_DECAY_RX = /(xuong cap|decay|san van dong|stadium)/i;
const STADIUM_DECAY_FIELD_RX = /\b(xuong cap|stadium decay|decay)\b/i;

// Explicit FM attribute name sets for accurate column routing (handles quirky "Thể chất > Kỹ thuật")
const GK_ATTR_NAME_RX =
  /^(phan xa|reflexes|bat bong|handling|xu ly bong bong|tam voi tren khong|aerial reach|chi huy vong cam|command of area|giao tiep|communication|phat bong|kicking|nem bong|throwing|1 doi 1|mot doi mot|doi mat|one on ones|dam bong|xu huong dam bong|dam bong \(xu huong\)|punching|punching tendency|bang ra|xu huong bang ra|bang ra \(xu huong\)|rushing out|rushing out tendency|lap di|do lap di|eccentricity)$/i;

const PHYSICAL_ATTR_NAME_RX =
  /^(tang toc|acceleration|linh hoat|agility|thang bang|balance|bat cao|kha nang bat cao|nhay|jumping reach|the luc tu nhien|the trang tu nhien|natural fitness|toc do|pace|suc ben|the luc|stamina|suc manh|strength)$/i;

const MENTAL_ATTR_NAME_RX =
  /^(quyet liet|aggression|phan doan|anticipation|dung cam|bravery|binh tinh|composure|tap trung|concentration|ra quyet dinh|quyet dinh|decisions|quyet tam|determination|ngau hung|dot bien|flair|lanh dao|thu linh|leadership|di chuyen khong bong|chay cho|off the ball|chon vi tri|positioning|dong doi|tinh than dong doi|teamwork|tam nhin|vision|nang no|can cu|cham chi|work rate)$/i;

const TECH_ATTR_NAME_RX =
  /^(phat goc|corners|tat bong|crossing|re bong|dribbling|dut diem|finishing|buoc mot|first touch|da phat|free kick taking|danh dau|heading|sut xa|long shots|nem bien|long throws|kem nguoi|marking|chuyen bong|passing|phat den|da phat den|penalty taking|tac bong|xoac bong|tackling|ky thuat|technique)$/i;

// ---------------------------------------------------------------------------
// Field candidate scoring for intelligent deduplication
// ---------------------------------------------------------------------------

function scoreFieldCandidate(f: RawFieldItem): number {
  let score = 0;
  if (!f.isReadOnly) score += 1000;
  if (f.kind !== "null") score += 200;
  if (f.kind !== "ref") score += 100;
  if ((f.value ?? "").trim() !== "") score += 50;
  if ((f.displayValue ?? "").trim() !== "" && f.displayValue !== f.value) {
    score += 25;
  }
  if (f.group === "Sections") score += 10;
  return score;
}

// ---------------------------------------------------------------------------
// Single-field semantic classifier
// ---------------------------------------------------------------------------

interface ClassificationResult {
  kind: FieldKind;
  value: string;
  displayValue: string;
  semanticType: FieldSemanticType;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}

function isPlainNumericDisplay(disp: string): boolean {
  if (!disp) return true;
  return /^[+-]?[\d,.\s]+%?$/.test(disp);
}

export function classifyFieldMeta(
  f: RawFieldItem,
  opts?: { isPlayer?: boolean }
): ClassificationResult {
  const rawName = (f.name ?? "").trim();
  const rawPath = (f.path ?? "").trim();
  const rawVal = (f.value ?? "").trim();
  const rawDisp = (f.displayValue ?? "").trim();
  const normName = normalizeSearch(rawName);
  const normPath = normalizeSearch(rawPath);

  // (A) Null / Unknown
  if (f.kind === "null") {
    return {
      kind: "null",
      value: rawVal,
      displayValue: rawDisp,
      semanticType: "null",
    };
  }

  if (f.kind === "unknown") {
    return {
      kind: "unknown",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "ref",
    };
  }

  // (B) Boolean — always normalize to lowercase "true" | "false"
  if (f.kind === "boolean" || f.kind === "bool") {
    const normalized = normalizeBoolString(rawVal);
    return {
      kind: "boolean",
      value: normalized,
      displayValue: normalized,
      semanticType: "boolean",
    };
  }

  // (B1) Bridge v3.0 native Date field (editable when !isReadOnly)
  if (f.kind === "date") {
    const formattedDisp = isValidIsoDate(rawVal)
      ? rawDisp && !/gamedate/i.test(rawDisp)
        ? rawDisp
        : formatIsoDateDisplay(rawVal)
      : rawDisp || rawVal;
    return {
      kind: "date",
      value: rawVal,
      displayValue: formattedDisp,
      semanticType: "date",
    };
  }

  // (B2) Bridge v3.0 native Color field (editable when !isReadOnly)
  if (f.kind === "color") {
    const normHex =
      normalizeHexColor(rawVal) ??
      rgbaStringToHex(rawVal) ??
      normalizeHexColor(rawDisp) ??
      rgbaStringToHex(rawDisp);
    return {
      kind: "color",
      value: normHex ?? rawVal,
      displayValue: normHex ?? (rawDisp || rawVal),
      semanticType: "color",
    };
  }

  // (B3) Bridge v4.0 native DBRecordPicker field (editable when !isReadOnly)
  if (f.kind === "dbrecord") {
    return {
      kind: "dbrecord",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "dbrecord",
    };
  }

  // (C) RGBA Color ref
  if (
    /RGBA\s*\(\s*\d+/i.test(rawDisp) ||
    /RGBA\s*\(\s*\d+/i.test(rawVal) ||
    (f.kind === "ref" && COLOR_NAME_RX.test(normName))
  ) {
    return {
      kind: f.kind,
      value: rawVal,
      displayValue: rawDisp,
      semanticType: "color",
    };
  }

  // (D) GameDate ref
  if (
    /gamedate/i.test(rawDisp) ||
    /gamedate/i.test(rawVal) ||
    (f.kind === "ref" && DATE_NAME_RX.test(normName))
  ) {
    return {
      kind: f.kind,
      value: rawVal,
      displayValue: rawDisp,
      semanticType: "date",
    };
  }

  // (E) String
  if (f.kind === "string") {
    return {
      kind: "string",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "string",
    };
  }

  // (F) Ref (non-color, non-date)
  if (f.kind === "ref") {
    return {
      kind: "ref",
      value: rawVal,
      displayValue: rawDisp,
      semanticType: "ref",
    };
  }

  // From here, kind is "cash" | "enum" | "number"
  const hasCurrencySymbol = /[£€$¥₫₩₹₽]/.test(rawDisp);

  // (F1) Measurements: Height & Weight (MUST run before cash/enum!)
  if (
    HEIGHT_NAME_RX.test(normName) ||
    (/^\d+(\.\d+)?\s*(cm|ft|in)$/i.test(rawDisp) && !PITCH_DIM_NAME_RX.test(normName))
  ) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || (rawVal ? `${rawVal} cm` : ""),
      semanticType: "measurement",
      min: 140,
      max: 220,
      step: 1,
      unit: "cm",
    };
  }

  if (
    WEIGHT_NAME_RX.test(normName) ||
    /^\d+(\.\d+)?\s*(kg|lbs?)$/i.test(rawDisp)
  ) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || (rawVal ? `${rawVal} kg` : ""),
      semanticType: "measurement",
      min: 45,
      max: 130,
      step: 1,
      unit: "kg",
    };
  }

  if (PITCH_DIM_NAME_RX.test(normName)) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || (rawVal ? `${rawVal} m` : ""),
      semanticType: "measurement",
      min: 50,
      max: 130,
      step: 1,
      unit: "m",
    };
  }

  // (F2) Percentage (must run before currency so "% of Transfer Revenue" is percentage, not currency!)
  if (
    rawDisp.endsWith("%") ||
    rawName.includes("%") ||
    PERCENTAGE_NAME_RX.test(normName)
  ) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || (rawVal ? `${rawVal}%` : ""),
      semanticType: "percentage",
      min: 0,
      max: 100,
      step: 1,
      unit: "%",
    };
  }

  // (F3) Explicit Enum from Bridge v2
  if (f.kind === "enum") {
    return {
      kind: "enum",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "enum",
      min: 0,
      step: 1,
    };
  }

  // (F4) Weekly Wages vs Match Bonuses vs Scouting Budget vs Ticket Price vs General Currency
  const isWeeklyDisplay = /(moi tuan|per week|p\/w|\/w|weekly)/i.test(
    normalizeSearch(rawDisp)
  );
  const isWageBudget = WAGE_BUDGET_NAME_RX.test(normName);
  const isWeeklyWage =
    isWeeklyDisplay || isWageBudget || EXACT_WEEKLY_WAGE_NAME_RX.test(normName);
  const isMatchBonus = !isWeeklyDisplay && MATCH_BONUS_NAME_RX.test(normName);
  const isScoutingBudget = SCOUTING_BUDGET_NAME_RX.test(normName);
  const isTicketPrice = TICKET_PRICE_NAME_RX.test(normName);
  const isCurrencyName =
    CURRENCY_NAME_RX.test(normName) && !CURRENCY_EXCLUDE_NAME_RX.test(normName);
  const isNumericOrRawDisp = isPlainNumericDisplay(rawDisp) || rawDisp === rawVal;

  if (f.kind === "cash") {
    if (isWeeklyWage && (hasCurrencySymbol || isWeeklyDisplay || isNumericOrRawDisp)) {
      return {
        kind: "cash",
        value: rawVal,
        displayValue: rawDisp,
        semanticType: "wage",
        min: 0,
        max: 50_000_000,
        step: isWageBudget ? 50_000 : 5_000,
      };
    }

    if (isMatchBonus && (hasCurrencySymbol || isNumericOrRawDisp)) {
      return {
        kind: "cash",
        value: rawVal,
        displayValue: rawDisp,
        semanticType: "currency",
        min: 0,
        max: 5_000_000,
        step: 5_000,
      };
    }

    if (isScoutingBudget && (hasCurrencySymbol || isNumericOrRawDisp)) {
      return {
        kind: "cash",
        value: rawVal,
        displayValue: rawDisp,
        semanticType: "currency",
        min: 0,
        max: 50_000_000,
        step: 100_000,
      };
    }

    if (isTicketPrice && (hasCurrencySymbol || isNumericOrRawDisp)) {
      return {
        kind: "cash",
        value: rawVal,
        displayValue: rawDisp,
        semanticType: "currency",
        min: 0,
        max: 100_000,
        step: 5,
      };
    }

    if (hasCurrencySymbol || (isCurrencyName && isNumericOrRawDisp)) {
      const isBalance = BALANCE_NAME_RX.test(normName);
      return {
        kind: "cash",
        value: rawVal,
        displayValue: rawDisp,
        semanticType: "currency",
        min: isBalance ? -2_000_000_000 : 0,
        max: 2_000_000_000,
        step: 1_000_000,
      };
    }

    // Bridge v1 emits DisplayValuePair enums as kind="cash" with non-currency text displayValue
    // (Trạng thái, Nhà hảo tâm, Loại mặt sân, Màu tóc, Độ dài tóc, Dáng người, Tình trạng hợp đồng, formations...)
    return {
      kind: "enum",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "enum",
      min: 0,
      step: 1,
    };
  }

  // (F5) Numeric field that actually carries currency or non-numeric DisplayValuePair enum label
  if (hasCurrencySymbol) {
    if (isWeeklyWage) {
      return {
        kind: "cash",
        value: rawVal,
        displayValue: rawDisp,
        semanticType: "wage",
        min: 0,
        max: 50_000_000,
        step: isWageBudget ? 50_000 : 5_000,
      };
    }
    if (isMatchBonus) {
      return {
        kind: "cash",
        value: rawVal,
        displayValue: rawDisp,
        semanticType: "currency",
        min: 0,
        max: 5_000_000,
        step: 5_000,
      };
    }
    if (isScoutingBudget) {
      return {
        kind: "cash",
        value: rawVal,
        displayValue: rawDisp,
        semanticType: "currency",
        min: 0,
        max: 50_000_000,
        step: 100_000,
      };
    }
    const isBalance = BALANCE_NAME_RX.test(normName);
    return {
      kind: "cash",
      value: rawVal,
      displayValue: rawDisp,
      semanticType: "currency",
      min: isBalance ? -2_000_000_000 : 0,
      max: 2_000_000_000,
      step: 1_000_000,
    };
  }

  if (rawDisp !== "" && rawDisp !== rawVal && !isPlainNumericDisplay(rawDisp)) {
    return {
      kind: "enum",
      value: rawVal,
      displayValue: rawDisp,
      semanticType: "enum",
      min: 0,
      step: 1,
    };
  }

  // (G) Strictly bounded numeric semantic types

  // 1. CA / PA / Recommended CA (1..200, PA supports negative -10..-1)
  // Guarded so Staff "Đánh giá tiềm năng cầu thủ" (Judging Player Potential) is NEVER misclassified as ability200!
  if (
    !ABILITY200_EXCLUDE_RX.test(normName) &&
    !ABILITY200_EXCLUDE_PATH_RX.test(normPath) &&
    (ABILITY200_NAME_RX.test(normName) || ABILITY200_EXACT_RX.test(normName))
  ) {
    const isPa = POTENTIAL_ABILITY_RX.test(normName);
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "ability200",
      min: isPa ? -10 : 1,
      max: 200,
      step: 1,
    };
  }

  // 2. Reputation (0..10000, step 100)
  if (REPUTATION10K_NAME_RX.test(normName)) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "reputation10k",
      min: 0,
      max: 10000,
      step: 100,
    };
  }

  // 3. Fatigue (-1000..10000, step 50)
  if (FATIGUE_NAME_RX.test(normName)) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "fatigue",
      min: -1000,
      max: 10000,
      step: 50,
    };
  }

  // 4. Condition / Sharpness (0..10000, step 100) — never matches Stamina or Staff/Coaching Fitness
  const isStaffFitnessField =
    FITNESS10K_CONTEXT_NAME_RX.test(normName) &&
    (opts?.isPlayer === false || STAFF_FITNESS_PATH_RX.test(normPath));

  if (isStaffFitnessField) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "attr20",
      min: 0,
      max: 20,
      step: 1,
    };
  }

  if (
    FITNESS10K_EXPLICIT_RX.test(normName) ||
    (FITNESS10K_CONTEXT_NAME_RX.test(normName) &&
      !FITNESS10K_EXCLUDE_PATH_RX.test(normPath))
  ) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "fitness10k",
      min: 0,
      max: 10000,
      step: 100,
    };
  }

  // 5. Stadium Capacity / Attendance (0..250000, step 1000)
  if (CAPACITY_NAME_RX.test(normName)) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "capacity",
      min: 0,
      max: 250000,
      step: 1000,
    };
  }

  // 5b. Stadium Decay ("Sân vận động xuống cấp", 0..20)
  if (STADIUM_DECAY_FIELD_RX.test(normName)) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "number",
      min: 0,
      max: 20,
      step: 1,
    };
  }

  // 5c. Club Morale ("Chi tiết :: Tinh thần", 1..20)
  if (normPath === "chi tiet" && normName === "tinh than") {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "number",
      min: 1,
      max: 20,
      step: 1,
    };
  }

  // 6. Nation ID (-1 = Chưa chọn, >= 0 = FM27 Nation DB index)
  if (
    NATION_ID_EXACT_RX.test(normName) ||
    (/\b(quoc gia|quoc tich|nation)\b/i.test(normName) &&
      !NATION_ID_EXCLUDE_RX.test(normName) &&
      !ATTR20_PATH_RX.test(normPath))
  ) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "nationId",
      min: -1,
      step: 1,
    };
  }

  // 7. Attributes 1..20 (or 0..20 for Staff/Hidden sections) & the 5 club 1..20 facilities
  const isClubFac =
    (CLUB_FACILITY20_NAME_RX.test(normName) ||
      CLUB_JUNIOR_COACHING_RX.test(normName) ||
      CLUB_YOUTH_RECRUITMENT_RX.test(normName) ||
      (CLUB_FACILITY20_EXACT_RX.test(normName) &&
        /(co so vat chat|facilit)/i.test(normPath))) &&
    !CLUB_FACILITY20_EXCLUDE_RX.test(normName) &&
    !/(xu huong|tendenc)/i.test(normPath);

  const isAttr20Section =
    ATTR20_PATH_RX.test(normPath) &&
    !STADIUM_DECAY_RX.test(normName) &&
    !SQUAD_NUMBER_NAME_RX.test(normName) &&
    !AGE_NAME_RX.test(normName);

  if (isClubFac || isAttr20Section) {
    const allowZero = !isClubFac && ZERO_ALLOWED_ATTR20_PATH_RX.test(normPath);
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "attr20",
      min: allowZero ? 0 : 1,
      max: 20,
      step: 1,
    };
  }

  // 8. Caps / Goals (0..500, strictly excludes Vietnamese "cấp độ" and "xuống cấp")
  if (CAPS_GOALS_NAME_RX.test(normName)) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "number",
      min: 0,
      max: 500,
      step: 1,
    };
  }

  // 8b. Contract extension match count & extension years
  if (CONTRACT_EXT_MATCHES_RX.test(normName)) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "number",
      min: 0,
      max: 100,
      step: 1,
    };
  }

  if (CONTRACT_EXT_YEARS_RX.test(normName)) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "number",
      min: 0,
      max: 10,
      step: 1,
    };
  }

  // 9. Squad Number
  if (SQUAD_NUMBER_NAME_RX.test(normName)) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "number",
      min: 0,
      max: 99,
      step: 1,
    };
  }

  // 10. Explicit Calendar Year / Age / Generic numeric
  if (YEAR_NAME_RX.test(normName)) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "number",
      min: 1850,
      max: 2100,
      step: 1,
    };
  }

  if (AGE_NAME_RX.test(normName)) {
    return {
      kind: "number",
      value: rawVal,
      displayValue: rawDisp || rawVal,
      semanticType: "number",
      min: 14,
      max: 99,
      step: 1,
    };
  }

  return {
    kind: "number",
    value: rawVal,
    displayValue: rawDisp || rawVal,
    semanticType: "number",
    min: 0,
    step: 1,
  };
}

// ---------------------------------------------------------------------------
// Entity enrichment & deduplication
// ---------------------------------------------------------------------------

/**
 * Enrich a raw EntityResponse from Bridge v1.0.0 or v2.0.0:
 * - Deduplicates fields by `${path.toLowerCase()}::${name.toLowerCase()}`,
 *   always keeping the non-read-only & richer candidate.
 * - Computes `stableKey`, normalized booleans, `semanticType`, `min`, `max`, `step`, `unit`.
 */
export function enrichEntity(
  raw: RawEntityResponse | EntityResponse
): EntityResponse {
  if (!raw || !Array.isArray(raw.fields)) {
    return {
      ...(raw as EntityResponse),
      fields: [],
      ...(Array.isArray(raw?.tables) ? { tables: raw.tables } : {}),
    };
  }

  const deduped: RawFieldItem[] = [];
  const indexByKey = new Map<string, number>();

  for (const field of raw.fields) {
    const trimmedPath = (field.path ?? "").trim().toLowerCase();
    const trimmedName = (field.name ?? "").trim().toLowerCase();
    // Never collapse distinct unnamed fields into a single slot if FM27 returned empty labels
    const key = trimmedName
      ? `${trimmedPath}::${trimmedName}`
      : `${trimmedPath}::__unnamed::${field.id}`;
    const existingIdx = indexByKey.get(key);
    if (existingIdx === undefined) {
      indexByKey.set(key, deduped.length);
      deduped.push(field);
    } else if (
      scoreFieldCandidate(field) > scoreFieldCandidate(deduped[existingIdx])
    ) {
      deduped[existingIdx] = field;
    }
  }

  const fieldOpts =
    raw.kind === "person" && typeof raw.isPlayer === "boolean"
      ? { isPlayer: raw.isPlayer }
      : undefined;
  const enrichedFields: FieldItem[] = deduped.map((f) =>
    enrichField(f, fieldOpts)
  );

  return {
    ...raw,
    fields: enrichedFields,
    ...(Array.isArray(raw.tables) ? { tables: raw.tables } : {}),
  };
}

export const classifyField = classifyFieldMeta;

export function enrichField(
  f: RawFieldItem,
  opts?: { isPlayer?: boolean }
): FieldItem {
  const meta = classifyFieldMeta(f, opts);
  const stableKey = `${f.path}::${f.name}`;
  return {
    id: f.id,
    group: f.group,
    path: f.path,
    name: f.name,
    isReadOnly: Boolean(f.isReadOnly),
    ...(f.isOptional !== undefined ? { isOptional: Boolean(f.isOptional) } : {}),
    ...(f.isOptionalFieldTicked !== undefined
      ? { isOptionalFieldTicked: Boolean(f.isOptionalFieldTicked) }
      : {}),
    ...(f.dbTableType !== undefined && Number.isFinite(f.dbTableType)
      ? { dbTableType: f.dbTableType }
      : {}),
    kind: meta.kind,
    value: meta.value,
    displayValue: meta.displayValue,
    stableKey,
    semanticType: meta.semanticType,
    min: meta.min,
    max: meta.max,
    step: meta.step,
    unit: meta.unit,
  };
}

// ---------------------------------------------------------------------------
// Field Display & Comparable Value Normalization (v3.0 Date, Color, Live Nation)
// ---------------------------------------------------------------------------

export function formatFieldDisplay(
  field: FieldItem,
  rawVal: string,
  currencySymbol = "£",
  dynamicNationMap?: Record<number, string>
): string {
  const trimmed = (rawVal ?? "").trim();
  const sem = field.semanticType;

  if (sem === "null" || field.kind === "null") {
    return trimmed || field.displayValue || "—";
  }

  if (sem === "dbrecord" || field.kind === "dbrecord") {
    if (trimmed === field.value && field.displayValue) {
      return field.displayValue;
    }
    return trimmed || field.displayValue || "Chưa chọn";
  }

  if (sem === "string" || field.kind === "string") {
    return trimmed || "—";
  }

  if (
    sem === "boolean" ||
    field.kind === "boolean" ||
    field.kind === "bool"
  ) {
    return normalizeBoolString(trimmed) === "true" ? "Bật" : "Tắt";
  }

  if (sem === "wage") {
    const num = Number(trimmed);
    if (trimmed !== "" && !Number.isNaN(num)) {
      return `${formatMoney(num, currencySymbol)}/tuần`;
    }
    return field.displayValue || trimmed || "—";
  }

  if (
    sem === "currency" ||
    (field.kind === "cash" && sem !== "enum" && sem !== "measurement")
  ) {
    const num = Number(trimmed);
    if (trimmed !== "" && !Number.isNaN(num)) {
      return formatMoney(num, currencySymbol);
    }
    return field.displayValue || trimmed || "—";
  }

  if (sem === "enum" || field.kind === "enum") {
    if (
      trimmed === field.value &&
      field.displayValue &&
      field.displayValue !== trimmed
    ) {
      return field.displayValue;
    }
    return trimmed ? `ID #${trimmed}` : field.displayValue || "—";
  }

  if (sem === "measurement") {
    if (!trimmed) return field.displayValue || "—";
    return field.unit ? `${trimmed} ${field.unit}` : trimmed;
  }

  if (sem === "percentage") {
    return trimmed ? `${trimmed}%` : "—";
  }

  if (sem === "nationId") {
    if (!trimmed) return "—";
    const num = parseInt(trimmed, 10);
    if (!Number.isNaN(num)) {
      if (num < 0) return "Chưa chọn";
      const nation = resolveNationName(num, dynamicNationMap);
      return nation ? `${nation} (#${num})` : `Quốc gia #${num}`;
    }
    return trimmed || "—";
  }

  if (sem === "date" || field.kind === "date") {
    if (isValidIsoDate(trimmed)) {
      return formatIsoDateDisplay(trimmed);
    }
    const candidate =
      trimmed && !/gamedate/i.test(trimmed)
        ? trimmed
        : field.displayValue && !/gamedate/i.test(field.displayValue)
        ? field.displayValue
        : "";
    if (isValidIsoDate(candidate)) {
      return formatIsoDateDisplay(candidate);
    }
    return candidate || "Ngày trong game (GameDate)";
  }

  if (sem === "color" || field.kind === "color") {
    const normHex = normalizeHexColor(trimmed);
    if (normHex) return normHex;
    const src = trimmed || field.displayValue || "";
    const m = src.match(/RGBA\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (m) {
      const r = Number(m[1]);
      const g = Number(m[2]);
      const b = Number(m[3]);
      const hex = `#${[r, g, b]
        .map((v) =>
          Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")
        )
        .join("")}`;
      return `${hex.toUpperCase()} (rgb ${r},${g},${b})`;
    }
    const fallbackHex = normalizeHexColor(src);
    return fallbackHex ?? (src || "—");
  }

  if (sem === "attr20") {
    return trimmed ? `${trimmed}/20` : "—";
  }

  if (sem === "ability200") {
    if (!trimmed) return "—";
    const num = Number(trimmed);
    if (!Number.isNaN(num) && num < 0) {
      return formatPotentialBadge(num).label;
    }
    return `${trimmed}/200`;
  }

  if (
    sem === "reputation10k" ||
    sem === "fitness10k" ||
    sem === "fatigue" ||
    sem === "capacity" ||
    sem === "number" ||
    field.kind === "number"
  ) {
    const num = Number(trimmed);
    if (trimmed !== "" && !Number.isNaN(num)) {
      if (Math.abs(num) >= 1_000) {
        return num.toLocaleString("en-US");
      }
      return String(num);
    }
    return trimmed || "—";
  }

  return trimmed || field.displayValue || "—";
}

export function normalizeComparableValue(
  field: FieldItem,
  val: string
): string {
  if (
    field.kind === "boolean" ||
    field.kind === "bool" ||
    field.semanticType === "boolean"
  ) {
    return normalizeBoolString(val);
  }
  if (field.kind === "color" || field.semanticType === "color") {
    const normHex = normalizeHexColor(val) ?? rgbaStringToHex(val);
    return normHex ?? (val ?? "").trim().toUpperCase();
  }
  if (field.kind === "date" || field.semanticType === "date") {
    return (val ?? "").trim();
  }
  return (val ?? "").trim();
}

// ---------------------------------------------------------------------------
// Entity & attribute predicates
// ---------------------------------------------------------------------------

export function getEntityCategory(
  entity: Pick<EntityResponse, "kind" | "isPlayer">
): VaultEntityCategory {
  if (entity.kind === "club") return "club";
  if (entity.kind === "competition") return "competition";
  if (entity.kind === "nation" || entity.kind === "national_team") {
    return "nation";
  }
  if (entity.kind === "person") return entity.isPlayer ? "player" : "staff";
  return "other";
}

export function isRecommendedCaField(f: FieldItem): boolean {
  const n = normalizeSearch(f.name);
  return /\b(recommended|de xuat|rca)\b/i.test(n);
}

const CONTRACT_EXPIRY_EXCLUDE_NAME_RX =
  /\b(birth|dob|ngay sinh|sinh nhat|joined|gia nhap|start|bat dau|injury|chan thuong|ban|suspens|treo gio|cam thi dau|loan|cho muon|trial|thu viec|work permit|giay phep)\b/i;

const CONTRACT_EXPIRY_EXCLUDE_PATH_RX =
  /\b(injury|chan thuong|ban|suspens|treo gio|cam thi dau|loan|cho muon|trial|thu viec|work permit|giay phep)\b/i;

const CONTRACT_EXPIRY_NAME_RX =
  /\b(hop dong het han|het han hop dong|ngay het han hop dong|contract expir\w*|contract end\w*|expir(?:y|es|ation)(?:\s+date)?|end\s+date|ngay het han|ngay ket thuc)\b/i;

/**
 * True for writable `date` fields representing a person's contract expiry date
 * (e.g., "Hợp đồng hết hạn", "Contract Expiry", "End Date") — used by Universal Mass Edit
 * for +1/+2/+3 year contract extensions without touching DOB, join date, injury, or loan dates.
 */
export function isContractExpiryField(f: FieldItem): boolean {
  if (!f || f.isReadOnly) return false;
  if (f.kind !== "date" && f.semanticType !== "date") return false;
  const normName = normalizeSearch(f.name);
  const normPath = normalizeSearch(f.path);
  if (!normName) return false;
  if (CONTRACT_EXPIRY_EXCLUDE_NAME_RX.test(normName)) return false;
  if (CONTRACT_EXPIRY_EXCLUDE_PATH_RX.test(normPath)) return false;
  if (CONTRACT_EXPIRY_NAME_RX.test(normName)) return true;
  if (
    /^(het han|ket thuc|expires|ends?)$/i.test(normName) &&
    (/(hop dong|contract)/i.test(normPath) || f.group === "ClubContractSections")
  ) {
    return true;
  }
  return false;
}

/**
 * Single source of truth for which fields may be saved into a custom Preset
 * per PresetCategory (fixes [C1] so identity/contract/position fields never leak).
 */
export function isPresetEligibleField(
  field: FieldItem,
  category: PresetCategory
): boolean {
  if (!field || field.isReadOnly) return false;

  if (
    field.kind === "null" ||
    field.kind === "ref" ||
    field.kind === "unknown" ||
    field.kind === "string" ||
    field.kind === "date" ||
    field.kind === "color" ||
    field.kind === "dbrecord"
  ) {
    return false;
  }

  const sem = field.semanticType;
  if (
    sem === "null" ||
    sem === "ref" ||
    sem === "string" ||
    sem === "date" ||
    sem === "color" ||
    sem === "nationId" ||
    sem === "dbrecord" ||
    sem === "measurement" ||
    sem === "enum" ||
    sem === "boolean"
  ) {
    return false;
  }

  if (category === "Player") {
    return (
      isCorePlayerAttr20(field) ||
      (sem === "ability200" && !isRecommendedCaField(field))
    );
  }

  if (category === "Staff") {
    if (sem === "ability200" && !isRecommendedCaField(field)) return true;
    if (sem === "reputation10k") return true;
    if (sem === "attr20") {
      const normPath = normalizeSearch(field.path);
      if (STAFF_ONLY_PATH_RX.test(normPath)) return false;
      if (/(vai tro|role)/i.test(normPath)) return false;
      if (POSITION_PATH_RX.test(normPath)) return false;
      if (STADIUM_DECAY_RX.test(normPath)) return false;
      if (isClubFacility20(field)) return false;
      return /(huan luyen|coaching|tinh than|mental|kien thuc|knowledge|y te|medical|tuyen trach|scouting)/i.test(
        normPath
      );
    }
    return false;
  }

  if (category === "Club") {
    return (
      sem === "currency" ||
      sem === "wage" ||
      isClubFacility20(field) ||
      sem === "reputation10k"
    );
  }

  // Competition / Nation
  return sem === "reputation10k" || sem === "attr20" || isClubFacility20(field);
}

/**
 * Strictly true ONLY for player Technical / Goalkeeping / Mental / Physical / Hidden 1-20 attributes.
 * NEVER matches positions, preferred feet, caps, age, club facilities, or stadium decay!
 */
export function isCorePlayerAttr20(f: FieldItem): boolean {
  if (f.semanticType !== "attr20") return false;
  const normPath = normalizeSearch(f.path);
  const normName = normalizeSearch(f.name);

  if (POSITION_PATH_RX.test(normPath)) return false;
  if (POSITION_OR_FOOT_NAME_RX.test(normName)) return false;
  if (STAFF_ATTR_PATH_RX.test(normPath)) return false;
  if (STADIUM_DECAY_RX.test(normPath) || STADIUM_DECAY_RX.test(normName)) {
    return false;
  }
  if (isClubFacility20(f)) return false;

  return CORE_PLAYER_ATTR_PATH_RX.test(normPath);
}

/**
 * True ONLY for the 5 club 1–20 facility ratings:
 * Training Facilities, Youth Facilities, Junior Coaching, Youth Recruitment, Corporate Facilities.
 */
export function isClubFacility20(f: FieldItem): boolean {
  if (f.semanticType !== "attr20") return false;
  const normName = normalizeSearch(f.name);
  const normPath = normalizeSearch(f.path);

  if (/(xu huong|tendenc)/i.test(normPath)) return false;
  if (CLUB_FACILITY20_EXCLUDE_RX.test(normName)) return false;
  if (
    CLUB_FACILITY20_NAME_RX.test(normName) ||
    CLUB_JUNIOR_COACHING_RX.test(normName) ||
    CLUB_YOUTH_RECRUITMENT_RX.test(normName)
  ) {
    return true;
  }
  if (
    CLUB_FACILITY20_EXACT_RX.test(normName) &&
    /(co so vat chat|facilit)/i.test(normPath)
  ) {
    return true;
  }
  return false;
}

/**
 * Detects whether an entity is a Goalkeeper:
 * true if a `Thủ môn` / `Goalkeeping` attribute section exists OR GK position >= 15.
 */
export function isGoalkeeperEntity(entity: EntityResponse): boolean {
  if (!entity || entity.kind !== "person" || entity.isPlayer === false) {
    return false;
  }

  for (const f of entity.fields) {
    const normPath = normalizeSearch(f.path);
    const normName = normalizeSearch(f.name);

    // 1. Dedicated Goalkeeping attribute section (not inside Positions or Staff Coaching)
    if (
      f.semanticType === "attr20" &&
      /(thu mon|goalkeep)/i.test(normPath) &&
      !POSITION_PATH_RX.test(normPath) &&
      !STAFF_ATTR_PATH_RX.test(normPath)
    ) {
      return true;
    }

    // 2. GK position rating >= 15 (exclude Staff Coaching "Thủ môn" attribute on Player-Coaches!)
    if (
      f.kind === "number" &&
      /^(thu mon|goalkeeper)$/i.test(normName) &&
      !STAFF_ATTR_PATH_RX.test(normPath) &&
      (POSITION_PATH_RX.test(normPath) || f.semanticType === "attr20")
    ) {
      const val = parseInt(f.value || "0", 10);
      if (!Number.isNaN(val) && val >= 15) {
        return true;
      }
    }
  }

  return false;
}

// ---------------------------------------------------------------------------
// Editor tab & attribute column routing
// ---------------------------------------------------------------------------

export function classifyEditorTab(
  f: FieldItem,
  kind: EntityKind,
  isPlayer: boolean
): string {
  const normPath = normalizeSearch(f.path);
  const normName = normalizeSearch(f.name);

  if (kind === "club") {
    if (
      /(tai chinh|financ|ngan sach|budget|so du|balance|khoan no|debt|tai tro|sponsor)/i.test(
        normPath
      ) ||
      f.semanticType === "currency" ||
      f.semanticType === "wage"
    ) {
      return "finances";
    }
    if (
      /(co so vat chat|facilit|san van dong|stadium|tap luyen|training|dao tao tre|youth|thuong mai|corporate)/i.test(
        normPath
      ) ||
      isClubFacility20(f) ||
      f.semanticType === "capacity"
    ) {
      return "facilities";
    }
    return "details";
  }

  if (kind === "competition") {
    if (
      /(tai chinh|financ|tien thuong|prize|ban quyen|tv)/i.test(normPath) ||
      f.semanticType === "currency"
    ) {
      return "finances";
    }
    if (/(luat|rule|quy dinh|dang ky|registration|lich|schedule)/i.test(normPath)) {
      return "rules";
    }
    return "details";
  }

  if (kind === "nation" || kind === "national_team") {
    if (
      /(tai chinh|financ|kinh te|econom)/i.test(normPath) ||
      f.semanticType === "currency"
    ) {
      return "finances";
    }
    if (/(tre|youth|phat trien|develop|xep hang|ranking)/i.test(normPath)) {
      return "youth";
    }
    return "details";
  }

  // Player
  if (isPlayer) {
    if (f.group === "StaffDetailsSections") return "staff";
    if (f.semanticType === "ability200") return "attributes";
    if (
      POSITION_PATH_RX.test(normPath) ||
      /^(left foot|right foot|chan trai|chan phai)$/i.test(normName)
    ) {
      return "positions";
    }
    if (
      /(dac diem|trait|the luc|fitness|chan thuong|injur)/i.test(normPath) ||
      f.semanticType === "fitness10k" ||
      f.semanticType === "fatigue"
    ) {
      return "traits";
    }
    if (/(chi so an|hidden)/i.test(normPath) || f.semanticType === "reputation10k") {
      return "hidden";
    }
    if (
      /(hop dong|contract|chi tiet|detail|quoc gia|nation|ho so|profile|ca nhan|personal|ngoai hinh|appearance|thong tin|info|quan he|relation)/i.test(
        normPath
      ) ||
      f.group === "ClubContractSections" ||
      f.semanticType === "currency" ||
      f.semanticType === "wage" ||
      f.semanticType === "measurement" ||
      f.semanticType === "nationId" ||
      f.semanticType === "date" ||
      f.semanticType === "dbrecord"
    ) {
      return "details";
    }
    if (CORE_PLAYER_ATTR_PATH_RX.test(normPath) || f.semanticType === "attr20") {
      return "attributes";
    }
    if (f.group === "Sections") return "details";
    return "attributes";
  }

  // Staff / Manager
  if (f.semanticType === "ability200") return "coaching";
  if (
    /(chi so an|hidden|xu huong|tendenc)/i.test(normPath) ||
    f.semanticType === "reputation10k"
  ) {
    return "hidden";
  }
  if (/(vai tro|role|cong viec|job)/i.test(normPath)) return "roles";
  if (
    /(huan luyen|coaching|tinh than|mental|kien thuc|knowledge|y te|medical|tuyen trach|scouting)/i.test(
      normPath
    )
  ) {
    return "coaching";
  }
  if (
    /(chi tiet|detail|hop dong|contract|quoc gia|nation|ho so|profile|ca nhan|personal|ngoai hinh|appearance|so do|formation)/i.test(
      normPath
    ) ||
    f.semanticType === "currency" ||
    f.semanticType === "wage" ||
    f.semanticType === "enum" ||
    f.semanticType === "nationId" ||
    f.semanticType === "date" ||
    f.semanticType === "dbrecord"
  ) {
    return "details";
  }
  return "coaching";
}

/**
 * Route an attribute field into the proper inspector column.
 * Handles Goalkeeper's dedicated `gk` (`Thủ môn`) column AND FM27's quirky
 * `"Thể chất > Kỹ thuật"` nested paths cleanly via known attribute names + leaf-segment priority.
 */
export function detectAttributeColumn(
  f: FieldItem,
  isGk: boolean
): "ability" | "gk" | "tech" | "mental" | "physical" | "other" {
  if (f.semanticType === "ability200") return "ability";

  const normName = normalizeSearch(f.name);
  const normPath = normalizeSearch(f.path);
  const segments = normPath
    .split(/\s*[>›]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  const leafSeg = segments[segments.length - 1] ?? "";

  // 1. Goalkeeper attributes (dedicated GK column)
  if (isGk) {
    if (
      GK_ATTR_NAME_RX.test(normName) ||
      (/(thu mon|goalkeep)/i.test(leafSeg) && !POSITION_PATH_RX.test(normPath))
    ) {
      return "gk";
    }
  }

  // 1b. Staff Coaching section (excluding Mental Coaching) MUST run before PHYSICAL_ATTR_NAME_RX
  // so Staff "Huấn luyện :: Thể lực" stays in Coaching ("tech") instead of jumping to Medical ("physical")!
  if (/huan luyen tinh than/i.test(leafSeg) || /huan luyen tinh than/i.test(normPath)) {
    return "mental";
  }
  if (/(huan luyen|coaching)/i.test(leafSeg) || /(huan luyen|coaching)/i.test(normPath)) {
    return "tech";
  }

  // 2. Exact known FM player attribute names (resolves quirky "Thể chất > Kỹ thuật" accurately!)
  if (PHYSICAL_ATTR_NAME_RX.test(normName)) return "physical";
  if (MENTAL_ATTR_NAME_RX.test(normName)) return "mental";
  if (TECH_ATTR_NAME_RX.test(normName)) return "tech";

  // 3. Leaf path segment priority (most specific section wins over parent wrapper)
  if (/(thu mon|goalkeep)/i.test(leafSeg) && !POSITION_PATH_RX.test(normPath)) {
    return isGk ? "gk" : "tech";
  }
  if (/huan luyen tinh than/i.test(leafSeg)) return "mental";
  if (
    /(ky thuat|technical|tinh huong co dinh|set piece|huan luyen|coaching)/i.test(
      leafSeg
    )
  ) {
    return "tech";
  }
  if (/(tinh than|mental|kien thuc|knowledge|tuyen trach|scouting)/i.test(leafSeg)) {
    return "mental";
  }
  if (/(the chat|physical|y te|medical)/i.test(leafSeg)) {
    return "physical";
  }

  // 4. Full path fallback
  if (/(thu mon|goalkeep)/i.test(normPath) && !POSITION_PATH_RX.test(normPath)) {
    return isGk ? "gk" : "tech";
  }
  if (/huan luyen tinh than/i.test(normPath)) return "mental";
  if (
    /(ky thuat|technical|tinh huong co dinh|set piece|huan luyen|coaching)/i.test(
      normPath
    )
  ) {
    return "tech";
  }
  if (/(tinh than|mental|kien thuc|knowledge|tuyen trach|scouting)/i.test(normPath)) {
    return "mental";
  }
  if (/(the chat|physical|y te|medical)/i.test(normPath)) {
    return "physical";
  }

  return "other";
}

// ---------------------------------------------------------------------------
// Live SVG Radar Computation (ZERO fake hardcoded fallbacks!)
// ---------------------------------------------------------------------------

function clamp20(n: number): number {
  if (!Number.isFinite(n) || Number.isNaN(n)) return 0;
  return Math.max(0, Math.min(20, n));
}

function readNum(f: FieldItem, getValue: (f: FieldItem) => string): number {
  const n = parseFloat(getValue(f) || "0");
  return Number.isNaN(n) ? 0 : n;
}

export function computeRadarAxes(
  entity: EntityResponse,
  getValue: (f: FieldItem) => string,
  forceRole?: "gk" | "outfield"
): RadarAxis[] {
  const fields = entity.fields ?? [];

  // Match strictly against normalized field NAME only (no f.path pollution!)
  const avgMatching = (
    pool: FieldItem[],
    rx: RegExp,
    fallback: number
  ): number => {
    const matched = pool.filter((f) => rx.test(normalizeSearch(f.name)));
    if (matched.length === 0) return clamp20(fallback);
    const sum = matched.reduce((acc, f) => acc + readNum(f, getValue), 0);
    return clamp20(sum / matched.length);
  };

  const liveRep20 = (): number => {
    const repField = fields.find((f) => f.semanticType === "reputation10k");
    const rep = repField ? readNum(repField, getValue) : entity.reputation ?? 0;
    return clamp20((rep / 10000) * 20);
  };

  // 1. Club — 100% real 5 facilities + live reputation (NO fake constants!)
  if (entity.kind === "club") {
    const facFields = fields.filter(isClubFacility20);
    const readFac = (rx: RegExp): number => {
      const f = facFields.find((item) => rx.test(normalizeSearch(item.name)));
      return f ? clamp20(readNum(f, getValue)) : 0;
    };

    return [
      {
        label: "Training",
        short: "TRN",
        value: readFac(/\b(tap luyen|training)\b/i),
      },
      {
        label: "Youth",
        short: "YTH",
        value: readFac(/\b(co so vat chat dao tao tre|dao tao tre|youth facilities)\b/i),
      },
      {
        label: "Coaching",
        short: "JNR",
        value: readFac(CLUB_JUNIOR_COACHING_RX),
      },
      {
        label: "Recruit",
        short: "REC",
        value: readFac(CLUB_YOUTH_RECRUITMENT_RX),
      },
      {
        label: "Corporate",
        short: "CRP",
        value: readFac(/\b(thuong mai|corporate)\b/i),
      },
      {
        label: "Prestige",
        short: "PRS",
        value: liveRep20(),
      },
    ];
  }

  // 2. Competition — derived from real fields on the competition
  if (entity.kind === "competition") {
    const prs = liveRep20();
    const attr20s = fields.filter((f) => f.semanticType === "attr20");
    const attrAvg =
      attr20s.length > 0
        ? clamp20(
            attr20s.reduce((s, f) => s + readNum(f, getValue), 0) / attr20s.length
          )
        : 0;

    const moneyFields = fields.filter(
      (f) => f.semanticType === "currency" || f.semanticType === "wage"
    );
    const maxMoney = moneyFields.reduce(
      (m, f) => Math.max(m, Math.max(0, readNum(f, getValue))),
      0
    );
    // Log scale: £10k -> ~6, £1M -> ~12, £100M -> ~18, £500M+ -> 20
    const fin =
      maxMoney > 0 ? clamp20(Math.log10(maxMoney) * 2.2) : 0;

    const capField = fields.find((f) => f.semanticType === "capacity");
    const att = capField ? clamp20((readNum(capField, getValue) / 80000) * 20) : 0;

    const repFields = fields.filter((f) => f.semanticType === "reputation10k");
    const avgRep =
      repFields.length > 0
        ? clamp20(
            (repFields.reduce((s, f) => s + readNum(f, getValue), 0) /
              repFields.length /
              10000) *
              20
          )
        : prs;

    const levelField = fields.find((f) =>
      /\b(level|tier|hang|cap do)\b/i.test(normalizeSearch(f.name))
    );
    const lvl = levelField
      ? clamp20(Math.max(1, 21 - readNum(levelField, getValue)))
      : 0;

    const nonZero = [prs, avgRep, fin, att, lvl, attrAvg].filter((v) => v > 0);
    const ovl =
      nonZero.length > 0
        ? clamp20(nonZero.reduce((a, b) => a + b, 0) / nonZero.length)
        : 0;

    return [
      { label: "Prestige", short: "PRS", value: prs },
      { label: "Reputation", short: "REP", value: avgRep },
      { label: "Finance", short: "FIN", value: fin },
      { label: "Attendance", short: "ATT", value: att },
      { label: "Tier", short: "LVL", value: lvl },
      { label: "Overall", short: "OVL", value: ovl },
    ];
  }

  // 3. Nation / National Team — derived from real nation fields
  if (entity.kind === "nation" || entity.kind === "national_team") {
    const prs = liveRep20();
    const findNationMetric = (rx: RegExp, scaleMax = 20): number => {
      const f = fields.find(
        (item) =>
          item.kind === "number" && rx.test(normalizeSearch(item.name))
      );
      if (!f) return 0;
      const v = readNum(f, getValue);
      const max = f.max ?? (v > 20 ? scaleMax : 20);
      return max > 0 ? clamp20((v / max) * 20) : 0;
    };

    const yth = findNationMetric(/\b(youth rating|chi so tre|dao tao tre)\b/i, 200);
    const imp = findNationMetric(/\b(game importance|tam quan trong)\b/i, 20);
    const dev = findNationMetric(/\b(development|phat trien)\b/i, 20);
    const eco = findNationMetric(/\b(economic|kinh te)\b/i, 20);
    const fa = findNationMetric(/\b(fa|lien doan|patience|financial|tai chinh)\b/i, 20);

    return [
      { label: "Prestige", short: "PRS", value: prs },
      { label: "Youth", short: "YTH", value: yth },
      { label: "Importance", short: "IMP", value: imp },
      { label: "Development", short: "DEV", value: dev },
      { label: "Economy", short: "ECO", value: eco },
      { label: "FA Power", short: "FA", value: fa },
    ];
  }

  // 4. Player (Goalkeeper vs Outfield — strictly excluding positions, hidden attrs, feet!)
  if (entity.isPlayer) {
    const visibleCore = fields.filter(
      (f) =>
        isCorePlayerAttr20(f) &&
        !/(chi so an|hidden)/i.test(normalizeSearch(f.path))
    );
    const baseAvg =
      visibleCore.length > 0
        ? visibleCore.reduce((s, f) => s + readNum(f, getValue), 0) /
          visibleCore.length
        : 0;

    const useGkRadar = forceRole
      ? forceRole === "gk"
      : isGoalkeeperEntity(entity);

    if (useGkRadar) {
      return [
        {
          label: "Reflexes",
          short: "REF",
          value: avgMatching(
            visibleCore,
            /\b(phan xa|reflex|1 doi 1|mot doi mot|doi mat|one on one|linh hoat|agility)\b/i,
            baseAvg
          ),
        },
        {
          label: "Handling",
          short: "HAN",
          value: avgMatching(
            visibleCore,
            /\b(bat bong|handling|buoc mot|first touch|tap trung|concentration)\b/i,
            baseAvg
          ),
        },
        {
          label: "Aerial",
          short: "AER",
          value: avgMatching(
            visibleCore,
            /\b(bong bong|tam voi tren khong|aerial|dam bong|punching|bat cao|nhay|jumping)\b/i,
            baseAvg
          ),
        },
        {
          label: "Command",
          short: "COM",
          value: avgMatching(
            visibleCore,
            /\b(chi huy|command|giao tiep|communication|bang ra|rushing out|chon vi tri|positioning)\b/i,
            baseAvg
          ),
        },
        {
          label: "Kicking",
          short: "KIC",
          value: avgMatching(
            visibleCore,
            /\b(phat bong|kicking|nem bong|throwing|chuyen bong|passing)\b/i,
            baseAvg
          ),
        },
        {
          label: "Mental",
          short: "MEN",
          value: avgMatching(
            visibleCore,
            /\b(phan doan|anticipation|binh tinh|composure|ra quyet dinh|quyet dinh|decisions|tam nhin|vision|quyet tam|determination|dung cam|bravery)\b/i,
            baseAvg
          ),
        },
      ];
    }

    return [
      {
        label: "Technical",
        short: "TEC",
        value: avgMatching(
          visibleCore,
          /\b(ky thuat|technique|re bong|dribbling|chuyen bong|passing|buoc mot|first touch|tat bong|crossing)\b/i,
          baseAvg
        ),
      },
      {
        label: "Attacking",
        short: "ATT",
        value: avgMatching(
          visibleCore,
          /\b(dut diem|finishing|sut xa|long shots|di chuyen khong bong|chay cho|off the ball|binh tinh|composure|ngau hung|dot bien|flair)\b/i,
          baseAvg
        ),
      },
      {
        label: "Speed",
        short: "SPD",
        value: avgMatching(
          visibleCore,
          /\b(toc do|pace|tang toc|acceleration|linh hoat|agility)\b/i,
          baseAvg
        ),
      },
      {
        label: "Physical",
        short: "PHY",
        value: avgMatching(
          visibleCore,
          /\b(suc manh|strength|thang bang|balance|bat cao|nhay|jumping|suc ben|the luc|stamina|the luc tu nhien|natural fitness)\b/i,
          baseAvg
        ),
      },
      {
        label: "Defending",
        short: "DEF",
        value: avgMatching(
          visibleCore,
          /\b(tac bong|xoac bong|tackling|kem nguoi|marking|danh dau|heading|chon vi tri|positioning|dung cam|bravery)\b/i,
          baseAvg
        ),
      },
      {
        label: "Mental",
        short: "MEN",
        value: avgMatching(
          visibleCore,
          /\b(tam nhin|vision|ra quyet dinh|quyet dinh|decisions|phan doan|anticipation|tap trung|concentration|dong doi|teamwork|nang no|can cu|cham chi|work rate|quyet tam|determination)\b/i,
          baseAvg
        ),
      },
    ];
  }

  // 5. Manager / Staff — coaching, mental, knowledge attrs (excluding roles, tendencies, hidden)
  const staffCore = fields.filter((f) => {
    if (f.semanticType !== "attr20") return false;
    const p = normalizeSearch(f.path);
    return (
      !/(chi so an|hidden)/i.test(p) &&
      !STAFF_ONLY_PATH_RX.test(p) &&
      !POSITION_PATH_RX.test(p)
    );
  });
  const staffAvg =
    staffCore.length > 0
      ? staffCore.reduce((s, f) => s + readNum(f, getValue), 0) /
        staffCore.length
      : 0;

  return [
    {
      label: "Attacking",
      short: "ATT",
      value: avgMatching(staffCore, /\b(tan cong|attack)\b/i, staffAvg),
    },
    {
      label: "Defending",
      short: "DEF",
      value: avgMatching(staffCore, /\b(phong ngu|defend)\b/i, staffAvg),
    },
    {
      label: "Tactical",
      short: "TAC",
      value: avgMatching(staffCore, /\b(chien thuat|tactic)\b/i, staffAvg),
    },
    {
      label: "Technical",
      short: "TEC",
      value: avgMatching(
        staffCore,
        /\b(ky thuat|technical|thu mon|goalkeep|the chat|the luc|fitness|kiem soat bong|tinh huong co dinh|set piece)\b/i,
        staffAvg
      ),
    },
    {
      label: "Mental",
      short: "MEN",
      value: avgMatching(
        staffCore,
        /\b(tinh than|mental|quyet tam|determin|dong vien|tao dong luc|motivat|ky luat|quyen han|disciplin|quan ly con nguoi|quan ly nhan su|people management|man management|thich nghi|adaptab)\b/i,
        staffAvg
      ),
    },
    {
      label: "Knowledge",
      short: "KNW",
      value: avgMatching(
        staffCore,
        /\b(danh gia|judg|tuyen trach|scout|tre|youngster|phan tich|analy|kien thuc|knowledge|dam phan|negotiat)\b/i,
        staffAvg
      ),
    },
  ];
}

// ---------------------------------------------------------------------------
// Recommended CA & Tactical Role Balance Estimator (FM27 Attribute Load)
// ---------------------------------------------------------------------------

export interface RoleSuitability {
  role: string;
  score: number;
}

export interface AttributeLoadEstimate {
  avgCore: number;
  estimatedCa: number;
  currentCa: number | null;
  overCaWarning: boolean;
  topRoles: Array<{ role: string; score: number }>;
}

const OUTFIELD_HIGH_CA_WEIGHT_RX =
  /^(toc do|pace|tang toc|acceleration|linh hoat|agility|suc ben|the luc|stamina|suc manh|strength|bat cao|kha nang bat cao|nhay|jumping reach|ra quyet dinh|quyet dinh|decisions|phan doan|anticipation|binh tinh|composure|chon vi tri|positioning|di chuyen khong bong|chay cho|off the ball|tam nhin|vision|chuyen bong|passing|re bong|dribbling|dut diem|finishing|tac bong|xoac bong|tackling|kem nguoi|marking|buoc mot|first touch|ky thuat|technique)$/i;

const OUTFIELD_LOW_CA_WEIGHT_RX =
  /^(phat goc|corners|da phat|free kick taking|nem bien|long throws|phat den|da phat den|penalty taking|ngau hung|dot bien|flair|quyet liet|aggression|lanh dao|thu linh|leadership|dung cam|bravery|quyet tam|determination|the luc tu nhien|the trang tu nhien|natural fitness)$/i;

const GK_HIGH_CA_WEIGHT_RX =
  /^(phan xa|reflexes|bat bong|handling|xu ly bong bong|tam voi tren khong|aerial reach|chi huy vong cam|command of area|1 doi 1|mot doi mot|doi mat|one on ones|linh hoat|agility|chon vi tri|positioning|phan doan|anticipation|tap trung|concentration|ra quyet dinh|quyet dinh|decisions|phat bong|kicking|giao tiep|communication)$/i;

const GK_LOW_CA_WEIGHT_RX =
  /^(lap di|do lap di|eccentricity|dam bong|xu huong dam bong|dam bong \(xu huong\)|punching|punching tendency|bang ra|xu huong bang ra|bang ra \(xu huong\)|rushing out|rushing out tendency|ngau hung|dot bien|flair|quyet tam|determination|lanh dao|thu linh|leadership)$/i;

const GK_KEEP_TECH_ATTR_RX =
  /^(chuyen bong|passing|buoc mot|first touch|phat bong|kicking|da phat|free kick taking|free kicks)$/i;

interface RoleProfile {
  role: string;
  keyAttrs: RegExp[];
  secondaryAttrs: RegExp[];
}

const GK_ROLE_PROFILES: readonly RoleProfile[] = [
  {
    role: "Sweeper Keeper",
    keyAttrs: [
      /^(phan xa|reflexes)$/i,
      /^(1 doi 1|mot doi mot|doi mat|one on ones)$/i,
      /^(phat bong|kicking)$/i,
      /^(bang ra|xu huong bang ra|bang ra \(xu huong\)|rushing out|rushing out tendency)$/i,
      /^(phan doan|anticipation)$/i,
      /^(binh tinh|composure)$/i,
      /^(linh hoat|agility)$/i,
    ],
    secondaryAttrs: [
      /^(chuyen bong|passing)$/i,
      /^(buoc mot|first touch)$/i,
      /^(ra quyet dinh|quyet dinh|decisions)$/i,
      /^(tap trung|concentration)$/i,
      /^(chi huy vong cam|command of area)$/i,
    ],
  },
  {
    role: "Shot Stopper (GK)",
    keyAttrs: [
      /^(phan xa|reflexes)$/i,
      /^(bat bong|handling)$/i,
      /^(xu ly bong bong|tam voi tren khong|aerial reach)$/i,
      /^(1 doi 1|mot doi mot|doi mat|one on ones)$/i,
      /^(chon vi tri|positioning)$/i,
      /^(tap trung|concentration)$/i,
      /^(linh hoat|agility)$/i,
    ],
    secondaryAttrs: [
      /^(chi huy vong cam|command of area)$/i,
      /^(giao tiep|communication)$/i,
      /^(phan doan|anticipation)$/i,
      /^(ra quyet dinh|quyet dinh|decisions)$/i,
    ],
  },
  {
    role: "Ball-Playing GK",
    keyAttrs: [
      /^(phat bong|kicking)$/i,
      /^(nem bong|throwing)$/i,
      /^(chuyen bong|passing)$/i,
      /^(buoc mot|first touch)$/i,
      /^(tam nhin|vision)$/i,
      /^(binh tinh|composure)$/i,
    ],
    secondaryAttrs: [
      /^(ra quyet dinh|quyet dinh|decisions)$/i,
      /^(phan xa|reflexes)$/i,
      /^(bat bong|handling)$/i,
      /^(giao tiep|communication)$/i,
    ],
  },
];

const OUTFIELD_ROLE_PROFILES: readonly RoleProfile[] = [
  {
    role: "Advanced Forward",
    keyAttrs: [
      /^(dut diem|finishing)$/i,
      /^(re bong|dribbling)$/i,
      /^(buoc mot|first touch)$/i,
      /^(di chuyen khong bong|chay cho|off the ball)$/i,
      /^(tang toc|acceleration)$/i,
      /^(toc do|pace)$/i,
      /^(binh tinh|composure)$/i,
    ],
    secondaryAttrs: [
      /^(ky thuat|technique)$/i,
      /^(phan doan|anticipation)$/i,
      /^(ra quyet dinh|quyet dinh|decisions)$/i,
      /^(linh hoat|agility)$/i,
    ],
  },
  {
    role: "Complete Forward",
    keyAttrs: [
      /^(dut diem|finishing)$/i,
      /^(danh dau|heading)$/i,
      /^(re bong|dribbling)$/i,
      /^(buoc mot|first touch)$/i,
      /^(suc manh|strength)$/i,
      /^(di chuyen khong bong|chay cho|off the ball)$/i,
      /^(binh tinh|composure)$/i,
    ],
    secondaryAttrs: [
      /^(bat cao|kha nang bat cao|nhay|jumping reach)$/i,
      /^(tang toc|acceleration)$/i,
      /^(toc do|pace)$/i,
      /^(ky thuat|technique)$/i,
      /^(phan doan|anticipation)$/i,
    ],
  },
  {
    role: "Inside Forward",
    keyAttrs: [
      /^(re bong|dribbling)$/i,
      /^(dut diem|finishing)$/i,
      /^(buoc mot|first touch)$/i,
      /^(ky thuat|technique)$/i,
      /^(tang toc|acceleration)$/i,
      /^(toc do|pace)$/i,
      /^(linh hoat|agility)$/i,
    ],
    secondaryAttrs: [
      /^(di chuyen khong bong|chay cho|off the ball)$/i,
      /^(ngau hung|dot bien|flair)$/i,
      /^(binh tinh|composure)$/i,
      /^(sut xa|long shots)$/i,
    ],
  },
  {
    role: "Winger",
    keyAttrs: [
      /^(tat bong|crossing)$/i,
      /^(re bong|dribbling)$/i,
      /^(ky thuat|technique)$/i,
      /^(tang toc|acceleration)$/i,
      /^(toc do|pace)$/i,
      /^(linh hoat|agility)$/i,
    ],
    secondaryAttrs: [
      /^(di chuyen khong bong|chay cho|off the ball)$/i,
      /^(suc ben|the luc|stamina)$/i,
      /^(ngau hung|dot bien|flair)$/i,
      /^(buoc mot|first touch)$/i,
    ],
  },
  {
    role: "Attacking Playmaker",
    keyAttrs: [
      /^(chuyen bong|passing)$/i,
      /^(ky thuat|technique)$/i,
      /^(buoc mot|first touch)$/i,
      /^(tam nhin|vision)$/i,
      /^(ra quyet dinh|quyet dinh|decisions)$/i,
      /^(ngau hung|dot bien|flair)$/i,
    ],
    secondaryAttrs: [
      /^(di chuyen khong bong|chay cho|off the ball)$/i,
      /^(binh tinh|composure)$/i,
      /^(re bong|dribbling)$/i,
      /^(phan doan|anticipation)$/i,
    ],
  },
  {
    role: "Deep-Lying Playmaker",
    keyAttrs: [
      /^(chuyen bong|passing)$/i,
      /^(buoc mot|first touch)$/i,
      /^(ky thuat|technique)$/i,
      /^(tam nhin|vision)$/i,
      /^(ra quyet dinh|quyet dinh|decisions)$/i,
      /^(binh tinh|composure)$/i,
    ],
    secondaryAttrs: [
      /^(phan doan|anticipation)$/i,
      /^(chon vi tri|positioning)$/i,
      /^(dong doi|tinh than dong doi|teamwork)$/i,
      /^(thang bang|balance)$/i,
    ],
  },
  {
    role: "Box-to-Box Midfielder",
    keyAttrs: [
      /^(suc ben|the luc|stamina)$/i,
      /^(nang no|can cu|cham chi|work rate)$/i,
      /^(dong doi|tinh than dong doi|teamwork)$/i,
      /^(chuyen bong|passing)$/i,
      /^(tac bong|xoac bong|tackling)$/i,
      /^(di chuyen khong bong|chay cho|off the ball)$/i,
    ],
    secondaryAttrs: [
      /^(ra quyet dinh|quyet dinh|decisions)$/i,
      /^(phan doan|anticipation)$/i,
      /^(suc manh|strength)$/i,
      /^(dut diem|finishing)$/i,
    ],
  },
  {
    role: "Ball-Winning Midfielder",
    keyAttrs: [
      /^(tac bong|xoac bong|tackling)$/i,
      /^(kem nguoi|marking)$/i,
      /^(quyet liet|aggression)$/i,
      /^(dung cam|bravery)$/i,
      /^(suc ben|the luc|stamina)$/i,
      /^(nang no|can cu|cham chi|work rate)$/i,
    ],
    secondaryAttrs: [
      /^(dong doi|tinh than dong doi|teamwork)$/i,
      /^(chon vi tri|positioning)$/i,
      /^(suc manh|strength)$/i,
      /^(phan doan|anticipation)$/i,
    ],
  },
  {
    role: "Wing-Back",
    keyAttrs: [
      /^(tat bong|crossing)$/i,
      /^(re bong|dribbling)$/i,
      /^(tac bong|xoac bong|tackling)$/i,
      /^(tang toc|acceleration)$/i,
      /^(toc do|pace)$/i,
      /^(suc ben|the luc|stamina)$/i,
      /^(nang no|can cu|cham chi|work rate)$/i,
    ],
    secondaryAttrs: [
      /^(di chuyen khong bong|chay cho|off the ball)$/i,
      /^(chon vi tri|positioning)$/i,
      /^(dong doi|tinh than dong doi|teamwork)$/i,
      /^(kem nguoi|marking)$/i,
    ],
  },
  {
    role: "Ball-Playing Defender",
    keyAttrs: [
      /^(kem nguoi|marking)$/i,
      /^(tac bong|xoac bong|tackling)$/i,
      /^(danh dau|heading)$/i,
      /^(chon vi tri|positioning)$/i,
      /^(chuyen bong|passing)$/i,
      /^(binh tinh|composure)$/i,
      /^(bat cao|kha nang bat cao|nhay|jumping reach)$/i,
    ],
    secondaryAttrs: [
      /^(ra quyet dinh|quyet dinh|decisions)$/i,
      /^(phan doan|anticipation)$/i,
      /^(suc manh|strength)$/i,
      /^(tap trung|concentration)$/i,
      /^(buoc mot|first touch)$/i,
    ],
  },
  {
    role: "Central Defender",
    keyAttrs: [
      /^(kem nguoi|marking)$/i,
      /^(tac bong|xoac bong|tackling)$/i,
      /^(danh dau|heading)$/i,
      /^(chon vi tri|positioning)$/i,
      /^(bat cao|kha nang bat cao|nhay|jumping reach)$/i,
      /^(suc manh|strength)$/i,
    ],
    secondaryAttrs: [
      /^(dung cam|bravery)$/i,
      /^(tap trung|concentration)$/i,
      /^(phan doan|anticipation)$/i,
      /^(ra quyet dinh|quyet dinh|decisions)$/i,
    ],
  },
];

/**
 * Estimate visible attribute CA load & top 3 tactical roles for a player.
 * Helps warn users when edited visible attributes substantially exceed Current Ability
 * (FM will otherwise decay attributes back down over subsequent weeks).
 */
export function estimateAttributeLoad(
  fields: FieldItem[],
  getValue: (f: FieldItem) => string = (f) => f.value
): AttributeLoadEstimate {
  if (!Array.isArray(fields) || fields.length === 0) {
    return {
      avgCore: 0,
      estimatedCa: 0,
      currentCa: null,
      overCaWarning: false,
      topRoles: [],
    };
  }

  // 1. Read Current Ability (strictly excluding Potential Ability & Recommended CA)
  let currentCa: number | null = null;
  for (const f of fields) {
    if (f.semanticType !== "ability200") continue;
    const normName = normalizeSearch(f.name);
    if (isRecommendedCaField(f) || POTENTIAL_ABILITY_RX.test(normName)) {
      continue;
    }
    if (/\b(current|hien tai|ca)\b/i.test(normName)) {
      const parsed = parseFloat((getValue(f) ?? "").trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        currentCa = Math.round(parsed);
        break;
      }
    }
  }

  // 2. Collect visible core 1..20 attributes (exclude hidden, positions, feet)
  const visibleCore: Array<{ normName: string; normPath: string; value: number }> =
    [];
  let isGk = false;

  for (const f of fields) {
    const normPath = normalizeSearch(f.path);
    const normName = normalizeSearch(f.name);

    if (
      f.kind === "number" &&
      /^(thu mon|goalkeeper)$/i.test(normName) &&
      !STAFF_ATTR_PATH_RX.test(normPath) &&
      (POSITION_PATH_RX.test(normPath) || f.semanticType === "attr20")
    ) {
      const posVal = parseFloat((getValue(f) ?? "").trim());
      if (Number.isFinite(posVal) && posVal >= 15) isGk = true;
    }

    if (
      isCorePlayerAttr20(f) &&
      !/(chi so an|hidden)/i.test(normPath)
    ) {
      if (
        /(thu mon|goalkeep)/i.test(normPath) &&
        !POSITION_PATH_RX.test(normPath) &&
        !STAFF_ATTR_PATH_RX.test(normPath)
      ) {
        isGk = true;
      }
      const raw = parseFloat((getValue(f) ?? "").trim());
      if (Number.isFinite(raw)) {
        visibleCore.push({
          normName,
          normPath,
          value: clamp20(raw),
        });
      }
    }
  }

  if (visibleCore.length === 0) {
    return {
      avgCore: 0,
      estimatedCa: 0,
      currentCa,
      overCaWarning: false,
      topRoles: [],
    };
  }

  // For Goalkeepers, skip irrelevant outfield technical attributes (except Passing / First Touch / Kicking / Free Kicks)
  const caPool = isGk
    ? visibleCore.filter((item) => {
        if (GK_KEEP_TECH_ATTR_RX.test(item.normName)) return true;
        if (TECH_ATTR_NAME_RX.test(item.normName)) return false;
        if (
          /(ky thuat|technical|tinh huong co dinh|set piece)/i.test(item.normPath) &&
          !GK_ATTR_NAME_RX.test(item.normName) &&
          !PHYSICAL_ATTR_NAME_RX.test(item.normName) &&
          !MENTAL_ATTR_NAME_RX.test(item.normName)
        ) {
          return false;
        }
        return true;
      })
    : visibleCore;

  const effectivePool = caPool.length > 0 ? caPool : visibleCore;
  const rawAvg =
    effectivePool.reduce((sum, item) => sum + item.value, 0) / effectivePool.length;
  const avgCore = Math.round(rawAvg * 10) / 10;

  // 3. Weighted attribute CA cost estimate (mirrors FM's heavier physical/key mental cost)
  let weightedSum = 0;
  let weightTotal = 0;
  for (const item of effectivePool) {
    let w = 1.0;
    if (isGk) {
      if (GK_HIGH_CA_WEIGHT_RX.test(item.normName)) w = 1.6;
      else if (GK_LOW_CA_WEIGHT_RX.test(item.normName)) w = 0.35;
    } else {
      if (OUTFIELD_HIGH_CA_WEIGHT_RX.test(item.normName)) w = 1.55;
      else if (OUTFIELD_LOW_CA_WEIGHT_RX.test(item.normName)) w = 0.35;
    }
    weightedSum += item.value * w;
    weightTotal += w;
  }

  const weightedAvg = weightTotal > 0 ? weightedSum / weightTotal : rawAvg;
  const estimatedCa = Math.round(
    Math.max(1, Math.min(200, (weightedAvg - 1) * 11.2 + 5))
  );
  const overCaWarning =
    currentCa !== null &&
    visibleCore.length >= 10 &&
    effectivePool.length >= 10 &&
    estimatedCa > currentCa + 12;

  // 4. Score tactical roles & pick Top 3
  const profiles = isGk ? GK_ROLE_PROFILES : OUTFIELD_ROLE_PROFILES;
  const roleScores: Array<{ role: string; score: number }> = [];

  for (const profile of profiles) {
    let total = 0;
    let totalWeight = 0;
    let matchedCount = 0;

    for (const rx of profile.keyAttrs) {
      const hit = visibleCore.find((c) => rx.test(c.normName));
      if (hit) {
        total += hit.value * 1.5;
        totalWeight += 1.5;
        matchedCount += 1;
      }
    }
    for (const rx of profile.secondaryAttrs) {
      const hit = visibleCore.find((c) => rx.test(c.normName));
      if (hit) {
        total += hit.value * 1.0;
        totalWeight += 1.0;
        matchedCount += 1;
      }
    }

    if (matchedCount >= 3 && totalWeight > 0) {
      const score = Math.round(((total / totalWeight) / 20) * 100);
      roleScores.push({ role: profile.role, score });
    }
  }

  roleScores.sort((a, b) => b.score - a.score || a.role.localeCompare(b.role));

  return {
    avgCore,
    estimatedCa,
    currentCa,
    overCaWarning,
    topRoles: roleScores.slice(0, 3),
  };
}
