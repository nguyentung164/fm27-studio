import type { AttrFilterRule, PersonSeasonStats } from "../types";
import { formatMoney, normalizeSearch } from "./text";

// ---------------------------------------------------------------------------
// 1. Curated FM27 Scout Attribute Catalog (PersonReference properties)
// ---------------------------------------------------------------------------

export type ScoutAttrCategory =
  | "physical"
  | "technical"
  | "mental"
  | "goalkeeping";

export interface ScoutAttrOption {
  key: string;
  label: string;
  enLabel: string;
  category: ScoutAttrCategory;
  aliases: string[];
}

export const SCOUT_ATTR_OPTIONS: readonly ScoutAttrOption[] = [
  // Physical
  {
    key: "AttributePace",
    label: "Tốc độ",
    enLabel: "Pace",
    category: "physical",
    aliases: ["pace", "pac", "speed", "spd", "toc do", "tocdo"],
  },
  {
    key: "AttributeAcceleration",
    label: "Tăng tốc",
    enLabel: "Acceleration",
    category: "physical",
    aliases: ["acc", "accel", "acceleration", "tang toc", "tangtoc"],
  },
  {
    key: "AttributeStamina",
    label: "Sức bền",
    enLabel: "Stamina",
    category: "physical",
    aliases: ["sta", "stam", "stamina", "suc ben", "sucben", "the luc"],
  },
  {
    key: "AttributeStrength",
    label: "Sức mạnh",
    enLabel: "Strength",
    category: "physical",
    aliases: ["str", "strength", "suc manh", "sucmanh"],
  },
  {
    key: "AttributeAgility",
    label: "Khéo léo",
    enLabel: "Agility",
    category: "physical",
    aliases: ["agi", "agility", "kheo leo", "linh hoat"],
  },
  {
    key: "AttributeJumpingReach",
    label: "Bật nhảy",
    enLabel: "Jumping Reach",
    category: "physical",
    aliases: [
      "jmp",
      "jump",
      "jumping",
      "jumping reach",
      "bat nhay",
      "bat cao",
      "kha nang bat cao",
    ],
  },

  // Technical
  {
    key: "AttributeFinishing",
    label: "Dứt điểm",
    enLabel: "Finishing",
    category: "technical",
    aliases: ["fin", "finish", "finishing", "dut diem", "dutdiem"],
  },
  {
    key: "AttributeDribbling",
    label: "Rê bóng",
    enLabel: "Dribbling",
    category: "technical",
    aliases: ["drib", "dri", "dribble", "dribbling", "re bong", "rebong"],
  },
  {
    key: "AttributePassing",
    label: "Chuyền bóng",
    enLabel: "Passing",
    category: "technical",
    aliases: ["pass", "pas", "passing", "chuyen bong", "chuyenbong", "chuyen"],
  },
  {
    key: "AttributeTechnique",
    label: "Kỹ thuật",
    enLabel: "Technique",
    category: "technical",
    aliases: ["tech", "tec", "technique", "ky thuat", "kythuat"],
  },
  {
    key: "AttributeFirstTouch",
    label: "Đỡ bước một",
    enLabel: "First Touch",
    category: "technical",
    aliases: [
      "ft",
      "firsttouch",
      "first touch",
      "do buoc mot",
      "buoc mot",
      "do buoc 1",
      "buoc 1",
    ],
  },
  {
    key: "AttributeTackling",
    label: "Tắc bóng",
    enLabel: "Tackling",
    category: "technical",
    aliases: ["tac", "tackle", "tackling", "tac bong", "xoac bong"],
  },
  {
    key: "AttributeMarking",
    label: "Kèm người",
    enLabel: "Marking",
    category: "technical",
    aliases: ["mar", "mark", "marking", "kem nguoi", "kemnguoi"],
  },
  {
    key: "AttributeCrossing",
    label: "Tạt bóng",
    enLabel: "Crossing",
    category: "technical",
    aliases: ["cro", "cross", "crossing", "tat bong", "tatbong"],
  },
  {
    key: "AttributeLongShots",
    label: "Sút xa",
    enLabel: "Long Shots",
    category: "technical",
    aliases: ["ls", "longshots", "long shots", "sut xa", "sutxa"],
  },

  // Mental
  {
    key: "AttributeVision",
    label: "Tầm nhìn",
    enLabel: "Vision",
    category: "mental",
    aliases: ["vis", "vision", "tam nhin", "tamnhin"],
  },
  {
    key: "AttributeDecisions",
    label: "Quyết định",
    enLabel: "Decisions",
    category: "mental",
    aliases: [
      "dec",
      "decision",
      "decisions",
      "ra quyet dinh",
      "quyet dinh",
      "quyetdinh",
    ],
  },
  {
    key: "AttributeDetermination",
    label: "Quyết tâm",
    enLabel: "Determination",
    category: "mental",
    aliases: ["det", "determination", "quyet tam", "quyettam"],
  },
  {
    key: "AttributeWorkRate",
    label: "Chăm chỉ",
    enLabel: "Work Rate",
    category: "mental",
    aliases: ["wr", "workrate", "work rate", "cham chi", "nang no", "can cu"],
  },
  {
    key: "AttributePositioning",
    label: "Chọn vị trí",
    enLabel: "Positioning",
    category: "mental",
    aliases: ["pos", "positioning", "chon vi tri"],
  },
  {
    key: "AttributeAnticipation",
    label: "Phán đoán",
    enLabel: "Anticipation",
    category: "mental",
    aliases: ["ant", "anticipation", "phan doan", "phandoan"],
  },
  {
    key: "AttributeComposure",
    label: "Bình tĩnh",
    enLabel: "Composure",
    category: "mental",
    aliases: ["comp", "cmp", "composure", "binh tinh", "binhtinh"],
  },
  {
    key: "AttributeMovement",
    label: "Di chuyển không bóng",
    enLabel: "Off the Ball",
    category: "mental",
    aliases: [
      "otb",
      "offtheball",
      "off the ball",
      "movement",
      "di chuyen khong bong",
      "chay cho",
      "chaycho",
    ],
  },

  // Goalkeeping
  {
    key: "AttributeReflexes",
    label: "Phản xạ",
    enLabel: "Reflexes",
    category: "goalkeeping",
    aliases: ["ref", "reflex", "reflexes", "phan xa", "phanxa"],
  },
  {
    key: "AttributeHandling",
    label: "Bắt bóng",
    enLabel: "Handling",
    category: "goalkeeping",
    aliases: ["han", "handling", "bat bong", "batbong"],
  },
  {
    key: "AttributeOneOnOnes",
    label: "Đối mặt 1v1",
    enLabel: "One on Ones",
    category: "goalkeeping",
    aliases: [
      "1v1",
      "1on1",
      "oneonones",
      "one on ones",
      "doi mat 1v1",
      "doi mat",
      "1 doi 1",
      "mot doi mot",
    ],
  },
  {
    key: "AttributeAerialReach",
    label: "Không chiến TM",
    enLabel: "Aerial Reach",
    category: "goalkeeping",
    aliases: [
      "aer",
      "aerial",
      "aerial reach",
      "khong chien tm",
      "khong chien",
      "tam voi tren khong",
      "xu ly bong bong",
    ],
  },
];

const ATTR_BY_KEY = new Map<string, ScoutAttrOption>();
const ATTR_BY_NORM_ALIAS = new Map<string, ScoutAttrOption>();

for (const opt of SCOUT_ATTR_OPTIONS) {
  ATTR_BY_KEY.set(opt.key, opt);
  ATTR_BY_NORM_ALIAS.set(opt.key.toLowerCase(), opt);
  ATTR_BY_NORM_ALIAS.set(normalizeSearch(opt.label), opt);
  ATTR_BY_NORM_ALIAS.set(normalizeSearch(opt.enLabel), opt);
  for (const alias of opt.aliases) {
    ATTR_BY_NORM_ALIAS.set(normalizeSearch(alias), opt);
  }
}

export function getScoutAttrOption(
  keyOrAlias: string
): ScoutAttrOption | undefined {
  if (!keyOrAlias) return undefined;
  return (
    ATTR_BY_KEY.get(keyOrAlias) ??
    ATTR_BY_NORM_ALIAS.get(normalizeSearch(keyOrAlias))
  );
}

export function serializeAttrRules(rules: AttrFilterRule[]): string {
  if (!Array.isArray(rules) || rules.length === 0) return "";
  const merged = new Map<string, number>();
  for (const r of rules) {
    if (!r || !r.attrKey || !Number.isFinite(r.min)) continue;
    const min = Math.max(1, Math.round(r.min));
    const prev = merged.get(r.attrKey);
    if (prev === undefined || min > prev) {
      merged.set(r.attrKey, min);
    }
  }
  return Array.from(merged.entries())
    .map(([key, min]) => `${key}:${min}`)
    .join(",");
}

// ---------------------------------------------------------------------------
// 2. Natural-Language Quick Scout Query Parser (Vietnamese & English)
// ---------------------------------------------------------------------------

export interface ParsedScoutQuery {
  minCa?: number;
  maxCa?: number;
  minPa?: number;
  maxPa?: number;
  minAge?: number;
  maxAge?: number;
  minGap?: number;
  maxWage?: number;
  contractExpiringMonths?: number;
  nationality?: string;
  gender?: "male" | "female";
  freeAgent?: boolean;
  role?: "player" | "staff" | "gk";
  position?: string;
  minConsistency?: number;
  minImportantMatches?: number;
  minProfessionalism?: number;
  maxInjuryProneness?: number;
  attrRules: AttrFilterRule[];
  residualQuery: string;
  summaryChips: string[];
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function clampInt(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeCharForMap(ch: string): string {
  if (/\s/.test(ch)) return " ";
  return ch
    .toLowerCase()
    .replace(/[đð]/g, "d")
    .replace(/þ/g, "th")
    .replace(/ø/g, "o")
    .replace(/ł/g, "l")
    .replace(/ı/g, "i")
    .replace(/ß/g, "ss")
    .replace(/æ/g, "ae")
    .replace(/œ/g, "oe")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

interface QueryBuffer {
  raw: string;
  work: string;
  origMap: number[];
  consumed: boolean[];
}

function createQueryBuffer(raw: string): QueryBuffer {
  let work = "";
  const origMap: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    const norm = normalizeCharForMap(raw[i]);
    for (let j = 0; j < norm.length; j++) {
      work += norm[j];
      origMap.push(i);
    }
  }
  return {
    raw,
    work,
    origMap,
    consumed: new Array<boolean>(raw.length).fill(false),
  };
}

function consumeSpan(buf: QueryBuffer, start: number, end: number): void {
  const safeStart = Math.max(0, start);
  const safeEnd = Math.min(buf.work.length, end);
  if (safeEnd <= safeStart) return;
  for (let i = safeStart; i < safeEnd; i++) {
    const origIdx = buf.origMap[i];
    if (origIdx !== undefined && origIdx >= 0 && origIdx < buf.consumed.length) {
      buf.consumed[origIdx] = true;
    }
  }
  buf.work =
    buf.work.slice(0, safeStart) +
    " ".repeat(safeEnd - safeStart) +
    buf.work.slice(safeEnd);
}

function extractOriginalSlice(
  buf: QueryBuffer,
  workStart: number,
  workEnd: number
): string {
  if (workEnd <= workStart || workStart < 0 || workEnd > buf.origMap.length) {
    return buf.work.slice(workStart, workEnd);
  }
  const origStart = buf.origMap[workStart];
  const origEnd = buf.origMap[workEnd - 1] + 1;
  return buf.raw.slice(origStart, origEnd);
}

function consumeMatches(
  buf: QueryBuffer,
  rx: RegExp,
  onMatch: (match: RegExpExecArray) => boolean | void
): void {
  const flags = rx.flags.includes("g") ? rx.flags : `${rx.flags}g`;
  const re = new RegExp(rx.source, flags);
  let m: RegExpExecArray | null;
  const spans: Array<[number, number]> = [];

  while ((m = re.exec(buf.work)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex += 1;
      continue;
    }
    const keep = onMatch(m);
    if (keep !== false) {
      spans.push([m.index, m.index + m[0].length]);
    }
  }

  for (const [start, end] of spans) {
    consumeSpan(buf, start, end);
  }
}

const SORTED_ATTR_ALIASES: Array<{ alias: string; attrKey: string }> = (() => {
  const seen = new Map<string, string>();
  for (const opt of SCOUT_ATTR_OPTIONS) {
    seen.set(opt.key.toLowerCase(), opt.key);
    for (const a of [opt.label, opt.enLabel, ...opt.aliases]) {
      const norm = normalizeSearch(a);
      if (norm && !seen.has(norm)) {
        seen.set(norm, opt.key);
      }
    }
  }
  return Array.from(seen.entries())
    .map(([alias, attrKey]) => ({ alias, attrKey }))
    .sort((a, b) => b.alias.length - a.alias.length);
})();

const POSITION_CODE_MAP: Readonly<Record<string, string>> = {
  st: "ST",
  cf: "ST",
  dc: "DC",
  cb: "DC",
  dl: "DL",
  lb: "DL",
  dr: "DR",
  rb: "DR",
  wbl: "WBL",
  lwb: "WBL",
  wbr: "WBR",
  rwb: "WBR",
  dm: "DM",
  cdm: "DM",
  dmc: "DM",
  mc: "MC",
  cm: "MC",
  ml: "ML",
  lm: "ML",
  mr: "MR",
  rm: "MR",
  amc: "AMC",
  cam: "AMC",
  aml: "AML",
  lw: "AML",
  amr: "AMR",
  rw: "AMR",
};

const MULTIWORD_POSITIONS: ReadonlyArray<{ phrase: string; pos: string }> = [
  { phrase: "tien ve tan cong trung tam", pos: "AMC" },
  { phrase: "tien ve tan cong trai", pos: "AML" },
  { phrase: "tien ve tan cong phai", pos: "AMR" },
  { phrase: "tien dao canh trai", pos: "AML" },
  { phrase: "tien dao canh phai", pos: "AMR" },
  { phrase: "tien ve canh trai", pos: "AML" },
  { phrase: "tien ve canh phai", pos: "AMR" },
  { phrase: "tien ve phong ngu", pos: "DM" },
  { phrase: "tien ve trung tam", pos: "MC" },
  { phrase: "tien ve tan cong", pos: "AMC" },
  { phrase: "tien ve cong", pos: "AMC" },
  { phrase: "tien ve canh", pos: "AML,AMR" },
  { phrase: "hau ve canh trai", pos: "WBL" },
  { phrase: "hau ve canh phai", pos: "WBR" },
  { phrase: "hau ve trung tam", pos: "DC" },
  { phrase: "hau ve trai", pos: "DL" },
  { phrase: "hau ve phai", pos: "DR" },
  { phrase: "hau ve canh", pos: "DL,DR" },
  { phrase: "hau ve bien", pos: "DL,DR" },
  { phrase: "defensive midfielder", pos: "DM" },
  { phrase: "attacking midfielder", pos: "AMC" },
  { phrase: "central midfielder", pos: "MC" },
  { phrase: "left wing back", pos: "WBL" },
  { phrase: "right wing back", pos: "WBR" },
  { phrase: "left winger", pos: "AML" },
  { phrase: "right winger", pos: "AMR" },
  { phrase: "center back", pos: "DC" },
  { phrase: "centre back", pos: "DC" },
  { phrase: "left back", pos: "DL" },
  { phrase: "right back", pos: "DR" },
  { phrase: "full back", pos: "DL,DR" },
  { phrase: "fullback", pos: "DL,DR" },
  { phrase: "canh trai", pos: "AML" },
  { phrase: "canh phai", pos: "AMR" },
  { phrase: "chay canh", pos: "AML,AMR" },
  { phrase: "trung phong", pos: "ST" },
  { phrase: "tien dao", pos: "ST" },
  { phrase: "trung ve", pos: "DC" },
  { phrase: "tien ve", pos: "MC" },
  { phrase: "hau ve", pos: "D" },
  { phrase: "striker", pos: "ST" },
  { phrase: "forward", pos: "ST" },
  { phrase: "winger", pos: "AML,AMR" },
  { phrase: "playmaker", pos: "AMC" },
  { phrase: "midfielder", pos: "MC" },
  { phrase: "defender", pos: "D" },
];

const STANDALONE_NATIONALITIES: ReadonlyArray<{
  phrase: string;
  label: string;
}> = [
  { phrase: "tay ban nha", label: "Spain" },
  { phrase: "bo dao nha", label: "Portugal" },
  { phrase: "south korea", label: "South Korea" },
  { phrase: "ivory coast", label: "Ivory Coast" },
  { phrase: "united states", label: "USA" },
  { phrase: "tho nhi ky", label: "Turkey" },
  { phrase: "viet nam", label: "Vietnam" },
  { phrase: "nhat ban", label: "Japan" },
  { phrase: "han quoc", label: "South Korea" },
  { phrase: "dan mach", label: "Denmark" },
  { phrase: "thuy dien", label: "Sweden" },
  { phrase: "thuy si", label: "Switzerland" },
  { phrase: "ha lan", label: "Netherlands" },
  { phrase: "na uy", label: "Norway" },
  { phrase: "ba lan", label: "Poland" },
  { phrase: "argentina", label: "Argentina" },
  { phrase: "netherlands", label: "Netherlands" },
  { phrase: "switzerland", label: "Switzerland" },
  { phrase: "australia", label: "Australia" },
  { phrase: "portugal", label: "Portugal" },
  { phrase: "colombia", label: "Colombia" },
  { phrase: "scotland", label: "Scotland" },
  { phrase: "cameroon", label: "Cameroon" },
  { phrase: "vietnam", label: "Vietnam" },
  { phrase: "england", label: "England" },
  { phrase: "germany", label: "Germany" },
  { phrase: "belgium", label: "Belgium" },
  { phrase: "croatia", label: "Croatia" },
  { phrase: "uruguay", label: "Uruguay" },
  { phrase: "nigeria", label: "Nigeria" },
  { phrase: "morocco", label: "Morocco" },
  { phrase: "senegal", label: "Senegal" },
  { phrase: "denmark", label: "Denmark" },
  { phrase: "austria", label: "Austria" },
  { phrase: "ukraine", label: "Ukraine" },
  { phrase: "ireland", label: "Ireland" },
  { phrase: "ecuador", label: "Ecuador" },
  { phrase: "romania", label: "Romania" },
  { phrase: "hungary", label: "Hungary" },
  { phrase: "finland", label: "Finland" },
  { phrase: "czechia", label: "Czechia" },
  { phrase: "brazil", label: "Brazil" },
  { phrase: "france", label: "France" },
  { phrase: "mexico", label: "Mexico" },
  { phrase: "sweden", label: "Sweden" },
  { phrase: "norway", label: "Norway" },
  { phrase: "poland", label: "Poland" },
  { phrase: "serbia", label: "Serbia" },
  { phrase: "turkey", label: "Turkey" },
  { phrase: "canada", label: "Canada" },
  { phrase: "greece", label: "Greece" },
  { phrase: "spain", label: "Spain" },
  { phrase: "italy", label: "Italy" },
  { phrase: "japan", label: "Japan" },
  { phrase: "ghana", label: "Ghana" },
  { phrase: "egypt", label: "Egypt" },
  { phrase: "wales", label: "Wales" },
  { phrase: "chile", label: "Chile" },
  { phrase: "phap", label: "France" },
];

const MULTIWORD_NATIONALITIES: ReadonlyArray<{
  phrase: string;
  label: string;
}> = STANDALONE_NATIONALITIES.filter((n) => n.phrase.includes(" ")).sort(
  (a, b) => b.phrase.length - a.phrase.length
);

function parseWageValue(numText: string, unitRaw?: string): number | null {
  const num = parseFloat(numText.replace(",", "."));
  if (!Number.isFinite(num) || num <= 0) return null;
  const u = (unitRaw ?? "").toLowerCase();
  if (u === "m" || u === "tr" || u === "trieu") {
    return Math.round(num * 1_000_000);
  }
  if (u === "k" || u === "nghin" || u === "ngan") {
    return Math.round(num * 1_000);
  }
  return Math.round(num);
}

function appendPosition(existing: string | undefined, nextPos: string): string {
  const set = new Set<string>();
  const addAll = (s: string) => {
    for (const part of s.split(",")) {
      const p = part.trim();
      if (p) set.add(p);
    }
  };
  if (existing) addAll(existing);
  addAll(nextPos);
  return Array.from(set).join(",");
}

function titleCaseNation(s: string): string {
  const trimmed = s.trim();
  if (!trimmed) return "";
  if (trimmed !== trimmed.toLowerCase()) return trimmed;
  return trimmed
    .split(/\s+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ");
}

export function parseNaturalScoutQuery(input: string): ParsedScoutQuery {
  const raw = (input ?? "").trim();
  if (!raw) {
    return {
      attrRules: [],
      residualQuery: "",
      summaryChips: [],
    };
  }

  const buf = createQueryBuffer(raw);
  const result: ParsedScoutQuery = {
    attrRules: [],
    residualQuery: "",
    summaryChips: [],
  };
  const attrMap = new Map<string, number>();

  const setAttrMin = (attrKey: string, val: number) => {
    // Do NOT clamp strict bounds like `pace>20` (val=21) down to 20
    const nextMin = Math.max(1, Math.round(val));
    const prev = attrMap.get(attrKey);
    if (prev === undefined || nextMin > prev) {
      attrMap.set(attrKey, nextMin);
    }
  };

  // --- PASS 1: Explicit structured expressions & numeric comparisons ---

  // 1a. Contract expiry ("exp<=6m", "exp<6m", "exp<=1y", "hết hạn 6 tháng", "còn 6 tháng hợp đồng")
  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:hop dong het han|het han hop dong|het han|expir(?:y|es|ing)?|exp|contract)\s*(trong|sau|duoi)?\s*(<=|<|=|:)?\s*(\d+(?:\.\d+)?)\s*(thang|th|months?|mos?|m|nam|years?|yrs?|y)(?![a-z0-9])/gi,
    (m) => {
      const prep = (m[1] ?? "").toLowerCase();
      const op = m[2] ?? "";
      const num = parseFloat(m[3]);
      const unit = m[4].toLowerCase();
      if (!Number.isFinite(num) || num <= 0) return false;
      const rawMonths =
        unit === "nam" || unit.startsWith("y") ? num * 12 : num;
      const isStrictLt = op === "<" || (op === "" && prep === "duoi");
      const months = isStrictLt ? Math.round(rawMonths) - 1 : rawMonths;
      result.contractExpiringMonths = clampInt(months, 1, 60);
    }
  );

  consumeMatches(
    buf,
    /(?<![a-z0-9])(con|duoi)\s*(\d+(?:\.\d+)?)\s*(thang|th|nam)\s*hop dong(?![a-z0-9])/gi,
    (m) => {
      const prep = m[1].toLowerCase();
      const num = parseFloat(m[2]);
      const unit = m[3].toLowerCase();
      if (!Number.isFinite(num) || num <= 0) return false;
      const rawMonths = unit === "nam" ? num * 12 : num;
      const months = prep === "duoi" ? Math.round(rawMonths) - 1 : rawMonths;
      result.contractExpiringMonths = clampInt(months, 1, 60);
    }
  );

  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:expir(?:y|es)?|exp|contract)\s*(<=|<|=|:)\s*(\d+)(?![a-z0-9])/gi,
    (m) => {
      const op = m[1];
      const num = parseInt(m[2], 10);
      if (!Number.isFinite(num) || num <= 0) return false;
      const months = op === "<" ? num - 1 : num;
      result.contractExpiringMonths = clampInt(months, 1, 60);
    }
  );

  // 1b. Max Wage ("lương<100k", "wage<50k", "wage<=50k", "wage<=£80k/w")
  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:maxwage|wage|salary|luong tuan|muc luong|luong)\s*(<=|<|=|:|duoi)\s*[£€$¥₫]?\s*(\d+(?:[.,]\d+)?)\s*(k|m|tr|trieu|nghin|ngan)?(?:\s*\/\s*(?:w|wk|tuan))?(?![a-z0-9])/gi,
    (m) => {
      const op = m[1].toLowerCase();
      const parsed = parseWageValue(m[2], m[3]);
      if (parsed === null) return false;
      const effectiveWage =
        op === "<" || op === "duoi" ? Math.max(1, parsed - 1) : parsed;
      result.maxWage =
        result.maxWage !== undefined
          ? Math.min(result.maxWage, effectiveWage)
          : effectiveWage;
    }
  );

  // 1c. Explicit nationality prefix ('nat:"South Korea"', 'quốc tịch:"Việt Nam"', "nat:Brazil", "quoc tich:Phap")
  // 1c-i: Quoted nationality (supports multi-word names, diacritics, ASCII & curly quotes)
  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:nationality|nation|nat|quoc tich|quoc gia)\s*(?:=|:)\s*(?:"([^"]+)"|'([^']+)'|\u201c([^\u201d]+)\u201d|\u2018([^\u2019]+)\u2019)/gi,
    (m) => {
      const normVal = (m[1] || m[2] || m[3] || m[4] || "")
        .trim()
        .replace(/\s+/g, " ");
      if (!normVal) return false;
      const matchedNat = STANDALONE_NATIONALITIES.find(
        (n) => n.phrase === normVal.toLowerCase()
      );
      if (matchedNat) {
        result.nationality = matchedNat.label;
      } else {
        const rawSlice = extractOriginalSlice(
          buf,
          m.index,
          m.index + m[0].length
        );
        const quoteMatch =
          /"([^"]+)"|'([^']+)'|\u201c([^\u201d]+)\u201d|\u2018([^\u2019]+)\u2019/.exec(
            rawSlice
          );
        const rawVal = (
          quoteMatch?.[1] ??
          quoteMatch?.[2] ??
          quoteMatch?.[3] ??
          quoteMatch?.[4] ??
          normVal
        )
          .trim()
          .replace(/\s+/g, " ");
        result.nationality = titleCaseNation(rawVal);
      }
    }
  );

  // 1c-ii: Unquoted known multi-word nationality ("nat:South Korea", "quốc tịch:Việt Nam")
  if (MULTIWORD_NATIONALITIES.length > 0) {
    const multiNatAlt = MULTIWORD_NATIONALITIES.map((n) =>
      escapeRegExp(n.phrase)
    ).join("|");
    consumeMatches(
      buf,
      new RegExp(
        `(?<![a-z0-9])(?:nationality|nation|nat|quoc tich|quoc gia)\\s*(?:=|:)\\s*(${multiNatAlt})(?![a-z0-9])`,
        "gi"
      ),
      (m) => {
        const normVal = (m[1] || "").trim().replace(/\s+/g, " ").toLowerCase();
        const matchedNat = MULTIWORD_NATIONALITIES.find(
          (n) => n.phrase === normVal
        );
        if (!matchedNat) return false;
        result.nationality = matchedNat.label;
      }
    );
  }

  // 1c-iii: Unquoted single-word nationality ("nat:Brazil", "nat:USA", "quoc tich:Phap")
  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:nationality|nation|nat|quoc tich|quoc gia)\s*(?:=|:)\s*([a-z][a-z\-]+)(?![a-z0-9])/gi,
    (m) => {
      const normVal = (m[1] || "").trim();
      if (!normVal) return false;
      const matchedNat = STANDALONE_NATIONALITIES.find(
        (n) => n.phrase === normVal.toLowerCase()
      );
      if (matchedNat) {
        result.nationality = matchedNat.label;
      } else {
        const valWorkStart = m.index + m[0].length - m[1].length;
        const rawVal = extractOriginalSlice(
          buf,
          valWorkStart,
          valWorkStart + m[1].length
        ).trim();
        result.nationality = titleCaseNation(rawVal || normVal);
      }
    }
  );

  // 1d. Explicit gender prefix ("gender:female", "gioi tinh:nu")
  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:gender|sex|gioi tinh)\s*(?:=|:)\s*(female|women|woman|nu|male|men|man|nam)(?![a-z0-9])/gi,
    (m) => {
      const v = m[1].toLowerCase();
      result.gender =
        v === "female" || v === "women" || v === "woman" || v === "nu"
          ? "female"
          : "male";
    }
  );

  // 1e. Explicit role / position prefix ("role:gk", "pos:ST,AML")
  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:role|vai tro)\s*(?:=|:)\s*(gk|goalkeeper|thu mon|staff|hlv|player|cau thu)(?![a-z0-9])/gi,
    (m) => {
      const v = m[1].toLowerCase();
      if (v === "gk" || v === "goalkeeper" || v === "thu mon") {
        result.role = "gk";
      } else if (v === "staff" || v === "hlv") {
        result.role = "staff";
      } else {
        result.role = "player";
      }
    }
  );

  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:position|pos|vi tri)\s*(?:=|:)\s*([a-z][a-z/,|]*)(?![a-z0-9])/gi,
    (m) => {
      const rawTokens = m[1].split(/[/,|]+/).filter(Boolean);
      const mapped: string[] = [];
      for (const tok of rawTokens) {
        const lower = tok.toLowerCase();
        if (lower === "gk") {
          result.role = "gk";
        } else {
          mapped.push(POSITION_CODE_MAP[lower] ?? tok.toUpperCase());
        }
      }
      if (mapped.length > 0) {
        result.position = appendPosition(result.position, mapped.join(","));
        if (!result.role) result.role = "player";
      }
    }
  );

  // 1f. Hidden attribute comparisons
  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:su on dinh|on dinh|consistency|cons)\s*(>=|>|=|:)\s*(\d+)(?![a-z0-9])/gi,
    (m) => {
      const op = m[1];
      const v = parseInt(m[2], 10);
      if (!Number.isFinite(v)) return false;
      const min = clampInt(op === ">" ? v + 1 : v, 1, 20);
      result.minConsistency =
        result.minConsistency !== undefined
          ? Math.max(result.minConsistency, min)
          : min;
    }
  );

  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:cac tran cau quan trong|tran cau quan trong|tran cau lon|tran lon|important matches|big matches|big|imp)\s*(>=|>|=|:)\s*(\d+)(?![a-z0-9])/gi,
    (m) => {
      const op = m[1];
      const v = parseInt(m[2], 10);
      if (!Number.isFinite(v)) return false;
      const min = clampInt(op === ">" ? v + 1 : v, 1, 20);
      result.minImportantMatches =
        result.minImportantMatches !== undefined
          ? Math.max(result.minImportantMatches, min)
          : min;
    }
  );

  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:su chuyen nghiep|chuyen nghiep|professionalism|prof|pro)\s*(>=|>|=|:)\s*(\d+)(?![a-z0-9])/gi,
    (m) => {
      const op = m[1];
      const v = parseInt(m[2], 10);
      if (!Number.isFinite(v)) return false;
      const min = clampInt(op === ">" ? v + 1 : v, 1, 20);
      result.minProfessionalism =
        result.minProfessionalism !== undefined
          ? Math.max(result.minProfessionalism, min)
          : min;
    }
  );

  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:kha nang chan thuong|de chan thuong|chan thuong|injury proneness|injury|inj)\s*(<=|<|=|:)\s*(\d+)(?![a-z0-9])/gi,
    (m) => {
      const op = m[1];
      const v = parseInt(m[2], 10);
      if (!Number.isFinite(v)) return false;
      const max = clampInt(op === "<" ? v - 1 : v, 1, 20);
      result.maxInjuryProneness =
        result.maxInjuryProneness !== undefined
          ? Math.min(result.maxInjuryProneness, max)
          : max;
    }
  );

  // 1g. Scout attribute comparisons (longest alias first: "tốc độ>16", "fin>=14", "1v1>=15")
  for (const { alias, attrKey } of SORTED_ATTR_ALIASES) {
    const rx = new RegExp(
      `(?<![a-z0-9])${escapeRegExp(alias)}\\s*(>=|>|=|:)\\s*(\\d+)(?![a-z0-9])`,
      "gi"
    );
    consumeMatches(buf, rx, (m) => {
      const op = m[1];
      const v = parseInt(m[2], 10);
      if (!Number.isFinite(v)) return false;
      setAttrMin(attrKey, op === ">" ? v + 1 : v);
    });
  }

  // 1h. Potential Gap ("gap>=25", "pa-ca>20", "du dia>=30")
  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:pa\s*-\s*ca|tiem nang con|du dia|gap|room|growth)\s*(>=|>|=|:)\s*(\d+)(?![a-z0-9])/gi,
    (m) => {
      const op = m[1];
      const v = parseInt(m[2], 10);
      if (!Number.isFinite(v)) return false;
      const min = clampInt(op === ">" ? v + 1 : v, 1, 200);
      result.minGap =
        result.minGap !== undefined ? Math.max(result.minGap, min) : min;
    }
  );

  // 1i. CA / PA / Age ranges ("ca 140-170", "age 18-21")
  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:current ability|nang luc hien tai|ca)\s*(?:=|:)?\s*(\d+)\s*(?:-|to|\.\.)\s*(\d+)(?![a-z0-9])/gi,
    (m) => {
      const lo = clampInt(parseInt(m[1], 10), 1, 200);
      const hi = clampInt(parseInt(m[2], 10), 1, 200);
      result.minCa = Math.min(lo, hi);
      result.maxCa = Math.max(lo, hi);
    }
  );

  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:potential ability|potential|tiem nang|pa)\s*(?:=|:)?\s*(\d+)\s*(?:-|to|\.\.)\s*(\d+)(?![a-z0-9])/gi,
    (m) => {
      const lo = clampInt(parseInt(m[1], 10), 1, 200);
      const hi = clampInt(parseInt(m[2], 10), 1, 200);
      result.minPa = Math.min(lo, hi);
      result.maxPa = Math.max(lo, hi);
    }
  );

  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:age|tuoi)\s*(?:=|:)?\s*(\d+)\s*(?:-|to|\.\.)\s*(\d+)(?![a-z0-9])/gi,
    (m) => {
      const lo = clampInt(parseInt(m[1], 10), 14, 65);
      const hi = clampInt(parseInt(m[2], 10), 14, 65);
      result.minAge = Math.min(lo, hi);
      result.maxAge = Math.max(lo, hi);
    }
  );

  // 1j. Single CA / PA / Age comparators
  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:current ability|nang luc hien tai|ca)\s*(>=|>|<=|<|=|:)\s*(\d+)(?![a-z0-9])/gi,
    (m) => {
      const op = m[1];
      const v = parseInt(m[2], 10);
      if (!Number.isFinite(v)) return false;
      if (op === "<=" || op === "<") {
        const max = clampInt(op === "<" ? v - 1 : v, 1, 200);
        result.maxCa =
          result.maxCa !== undefined ? Math.min(result.maxCa, max) : max;
      } else if (op === ">=" || op === ">") {
        const min = clampInt(op === ">" ? v + 1 : v, 1, 200);
        result.minCa =
          result.minCa !== undefined ? Math.max(result.minCa, min) : min;
      } else {
        const exact = clampInt(v, 1, 200);
        result.minCa = exact;
        result.maxCa = exact;
      }
    }
  );

  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:potential ability|potential|tiem nang|pa)\s*(>=|>|<=|<|=|:)\s*(\d+)(?![a-z0-9])/gi,
    (m) => {
      const op = m[1];
      const v = parseInt(m[2], 10);
      if (!Number.isFinite(v)) return false;
      if (op === "<=" || op === "<") {
        const max = clampInt(op === "<" ? v - 1 : v, 1, 200);
        result.maxPa =
          result.maxPa !== undefined ? Math.min(result.maxPa, max) : max;
      } else if (op === ">=" || op === ">") {
        const min = clampInt(op === ">" ? v + 1 : v, 1, 200);
        result.minPa =
          result.minPa !== undefined ? Math.max(result.minPa, min) : min;
      } else {
        const exact = clampInt(v, 1, 200);
        result.minPa = exact;
        result.maxPa = exact;
      }
    }
  );

  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:age|tuoi)\s*(>=|>|<=|<|=|:)\s*(\d+)(?![a-z0-9])/gi,
    (m) => {
      const op = m[1];
      const v = parseInt(m[2], 10);
      if (!Number.isFinite(v)) return false;
      if (op === "<=" || op === "<") {
        const max = clampInt(op === "<" ? v - 1 : v, 14, 65);
        result.maxAge =
          result.maxAge !== undefined ? Math.min(result.maxAge, max) : max;
      } else if (op === ">=" || op === ">") {
        const min = clampInt(op === ">" ? v + 1 : v, 14, 65);
        result.minAge =
          result.minAge !== undefined ? Math.max(result.minAge, min) : min;
      } else {
        const exact = clampInt(v, 14, 65);
        result.minAge = exact;
        result.maxAge = exact;
      }
    }
  );

  // Shorthand U18 / U19 / U21 / U23 & "dưới 21 tuổi"
  consumeMatches(
    buf,
    /(?<![a-z0-9])u(1[6-9]|2[0-3])(?![a-z0-9])/gi,
    (m) => {
      const max = clampInt(parseInt(m[1], 10), 14, 65);
      result.maxAge =
        result.maxAge !== undefined ? Math.min(result.maxAge, max) : max;
    }
  );

  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:duoi\s*(\d{2})\s*tuoi|under\s*(\d{2}))(?![a-z0-9])/gi,
    (m) => {
      const v = parseInt(m[1] || m[2], 10);
      if (!Number.isFinite(v) || v < 15 || v > 50) return false;
      const max = clampInt(v - 1, 14, 65);
      result.maxAge =
        result.maxAge !== undefined ? Math.min(result.maxAge, max) : max;
    }
  );

  // --- PASS 2: Standalone flags, nationalities, gender, roles, positions & archetypes ---

  // 2a. Free agent keywords
  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:cau thu tu do|free[\s-]agent|unemployed|that nghiep|khong clb|khong doi|tu do|mien phi|free)(?![a-z0-9])/gi,
    () => {
      result.freeAgent = true;
    }
  );

  // 2b. Standalone expiring contract keywords (when no explicit months given)
  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:hop dong sap het han|het han hop dong|sap het han|expiring)(?![a-z0-9])/gi,
    () => {
      if (result.contractExpiringMonths === undefined) {
        result.contractExpiringMonths = 6;
      }
    }
  );

  // 2c. Standalone nationalities (longest first)
  for (const nat of STANDALONE_NATIONALITIES) {
    if (result.nationality) break;
    const rx = new RegExp(
      `(?<![a-z0-9])${escapeRegExp(nat.phrase)}(?![a-z0-9])`,
      "gi"
    );
    consumeMatches(buf, rx, () => {
      if (!result.nationality) {
        result.nationality = nat.label;
        return true;
      }
      return false;
    });
  }

  // 2d. Standalone gender keywords (diacritic-safe Vietnamese "nữ" + explicit phrases)
  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:cau thu nu|bong da nu|female|women|woman)(?![a-z0-9])/gi,
    () => {
      result.gender = "female";
    }
  );

  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:cau thu nam|bong da nam|male|men)(?![a-z0-9])/gi,
    () => {
      result.gender = "male";
    }
  );

  // Match standalone Vietnamese "nữ" (with diacritic) so "nữ tiền đạo" works without false-matching "Nuno"
  {
    const rawLower = raw.toLowerCase();
    const nuRx = /(^|[^a-zA-Z0-9\u00C0-\u024F\u1E00-\u1EFF])nữ(?=$|[^a-zA-Z0-9\u00C0-\u024F\u1E00-\u1EFF])/g;
    let nm: RegExpExecArray | null;
    while ((nm = nuRx.exec(rawLower)) !== null) {
      const tokStart = nm.index + nm[1].length;
      const tokEnd = tokStart + 2;
      if (!buf.consumed[tokStart] && !buf.consumed[tokStart + 1]) {
        result.gender = "female";
        // Find matching span in buf.work via origMap
        const workIndices: number[] = [];
        for (let wi = 0; wi < buf.origMap.length; wi++) {
          if (buf.origMap[wi] >= tokStart && buf.origMap[wi] < tokEnd) {
            workIndices.push(wi);
          }
        }
        if (workIndices.length > 0) {
          consumeSpan(
            buf,
            workIndices[0],
            workIndices[workIndices.length - 1] + 1
          );
        }
      }
    }
  }

  // 2e. Roles (Goalkeeper & Staff)
  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:thu mon|goalkeeper|keeper|gk)(?![a-z0-9])/gi,
    () => {
      result.role = "gk";
    }
  );

  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:huan luyen vien|tuyen trach vien|nhan vien|tro ly|hlv|staff|coach|manager)(?![a-z0-9])/gi,
    () => {
      if (result.role !== "gk") result.role = "staff";
    }
  );

  // 2f. Slash/comma position combos ("ST/AML", "DL/DR", "LB/RB")
  consumeMatches(
    buf,
    /(?<![a-z0-9])((?:st|cf|dc|cb|dl|lb|dr|rb|wbl|lwb|wbr|rwb|dm|cdm|dmc|mc|cm|ml|lm|mr|rm|amc|cam|aml|lw|amr|rw)(?:[/,](?:st|cf|dc|cb|dl|lb|dr|rb|wbl|lwb|wbr|rwb|dm|cdm|dmc|mc|cm|ml|lm|mr|rm|amc|cam|aml|lw|amr|rw))+)(?![a-z0-9])/gi,
    (m) => {
      const parts = m[1].toLowerCase().split(/[/,]+/);
      const mapped = parts
        .map((p) => POSITION_CODE_MAP[p])
        .filter((p): p is string => Boolean(p));
      if (mapped.length === 0) return false;
      result.position = appendPosition(result.position, mapped.join(","));
      if (!result.role) result.role = "player";
    }
  );

  // 2g. Multi-word & named positions (longest first)
  for (const item of MULTIWORD_POSITIONS) {
    const rx = new RegExp(
      `(?<![a-z0-9])${escapeRegExp(item.phrase)}(?![a-z0-9])`,
      "gi"
    );
    consumeMatches(buf, rx, () => {
      result.position = appendPosition(result.position, item.pos);
      if (!result.role) result.role = "player";
    });
  }

  // 2h. Single FM position codes ("ST", "CB", "DM", "AMC", "LB", "RW", ...)
  consumeMatches(
    buf,
    /(?<![a-z0-9])(st|cf|dc|cb|dl|lb|dr|rb|wbl|lwb|wbr|rwb|dm|cdm|dmc|mc|cm|ml|lm|mr|rm|amc|cam|aml|lw|amr|rw)(?![a-z0-9])/gi,
    (m) => {
      const canonical = POSITION_CODE_MAP[m[1].toLowerCase()];
      if (!canonical) return false;
      result.position = appendPosition(result.position, canonical);
      if (!result.role) result.role = "player";
    }
  );

  // 2i. Scout archetype shorthands (only fill unset bounds so explicit bounds always win!)
  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:wonderkids?|than dong)(?![a-z0-9])/gi,
    () => {
      if (result.maxAge === undefined) result.maxAge = 21;
      if (result.minPa === undefined) result.minPa = 150;
      if (!result.role) result.role = "player";
    }
  );

  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:superstars?|sieu sao|world class)(?![a-z0-9])/gi,
    () => {
      if (result.minCa === undefined) result.minCa = 165;
      if (!result.role) result.role = "player";
    }
  );

  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:cau thu tre|young|youth|teen|tre)(?![a-z0-9])/gi,
    () => {
      if (result.maxAge === undefined) result.maxAge = 21;
      if (!result.role) result.role = "player";
    }
  );

  consumeMatches(
    buf,
    /(?<![a-z0-9])(?:cau thu|player)(?![a-z0-9])/gi,
    () => {
      if (!result.role) result.role = "player";
    }
  );

  // --- Finalize attribute rules ---
  result.attrRules = Array.from(attrMap.entries()).map(([attrKey, min]) => ({
    attrKey,
    min,
  }));

  // --- Reconstruct clean residualQuery from unconsumed original characters ---
  let residual = "";
  for (let i = 0; i < raw.length; i++) {
    residual += buf.consumed[i] ? " " : raw[i];
  }
  result.residualQuery = residual
    .replace(/^[\s,;|]+|[\s,;|]+$/g, "")
    .replace(/\s*[,;|]+\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  // --- Build human-readable summaryChips ---
  const chips: string[] = [];
  if (result.role === "gk") chips.push("Thủ môn");
  else if (result.role === "staff") chips.push("HLV / Nhân viên");
  else if (result.role === "player") chips.push("Cầu thủ");

  if (result.position) chips.push(`Vị trí: ${result.position}`);
  if (result.freeAgent) chips.push("Tự do");
  if (result.gender === "female") chips.push("Nữ");
  else if (result.gender === "male") chips.push("Nam");
  if (result.nationality) chips.push(`Quốc tịch: ${result.nationality}`);

  if (result.minCa !== undefined && result.maxCa !== undefined) {
    chips.push(
      result.minCa === result.maxCa
        ? `CA ${result.minCa}`
        : `CA ${result.minCa}–${result.maxCa}`
    );
  } else if (result.minCa !== undefined) {
    chips.push(`CA ≥ ${result.minCa}`);
  } else if (result.maxCa !== undefined) {
    chips.push(`CA ≤ ${result.maxCa}`);
  }

  if (result.minPa !== undefined && result.maxPa !== undefined) {
    chips.push(
      result.minPa === result.maxPa
        ? `PA ${result.minPa}`
        : `PA ${result.minPa}–${result.maxPa}`
    );
  } else if (result.minPa !== undefined) {
    chips.push(`PA ≥ ${result.minPa}`);
  } else if (result.maxPa !== undefined) {
    chips.push(`PA ≤ ${result.maxPa}`);
  }

  if (result.minAge !== undefined && result.maxAge !== undefined) {
    chips.push(
      result.minAge === result.maxAge
        ? `Tuổi ${result.minAge}`
        : `Tuổi ${result.minAge}–${result.maxAge}`
    );
  } else if (result.minAge !== undefined) {
    chips.push(`Tuổi ≥ ${result.minAge}`);
  } else if (result.maxAge !== undefined) {
    chips.push(`Tuổi ≤ ${result.maxAge}`);
  }

  if (result.minGap !== undefined) chips.push(`PA−CA ≥ ${result.minGap}`);
  if (result.maxWage !== undefined) {
    chips.push(`Lương ≤ ${formatMoney(result.maxWage)}/w`);
  }
  if (result.contractExpiringMonths !== undefined) {
    chips.push(`Hết hạn ≤ ${result.contractExpiringMonths} tháng`);
  }
  if (result.minConsistency !== undefined) {
    chips.push(`Ổn định ≥ ${result.minConsistency}`);
  }
  if (result.minImportantMatches !== undefined) {
    chips.push(`Trận lớn ≥ ${result.minImportantMatches}`);
  }
  if (result.minProfessionalism !== undefined) {
    chips.push(`Chuyên nghiệp ≥ ${result.minProfessionalism}`);
  }
  if (result.maxInjuryProneness !== undefined) {
    chips.push(`Chấn thương ≤ ${result.maxInjuryProneness}`);
  }

  for (const rule of result.attrRules) {
    const opt = ATTR_BY_KEY.get(rule.attrKey);
    chips.push(`${opt?.label ?? rule.attrKey} ≥ ${rule.min}`);
  }

  result.summaryChips = chips;
  return result;
}

// ---------------------------------------------------------------------------
// 3. Season Performance Report Card Grader (FMRTE 27-style Analytics)
// ---------------------------------------------------------------------------

export type SeasonReportGrade =
  | "A+"
  | "A"
  | "A-"
  | "B+"
  | "B"
  | "C+"
  | "C"
  | "D"
  | "F"
  | "N/A";

export interface SeasonReportRadarAxis {
  label: string;
  value: number; // 0..100
  rawText: string;
}

export interface SeasonReportCard {
  grade: SeasonReportGrade;
  score: number; // 0..100
  radarAxes: SeasonReportRadarAxis[];
  highlights: string[];
  concerns: string[];
}

function safeNum(n: unknown): number {
  return typeof n === "number" && Number.isFinite(n) ? n : 0;
}

function scale0100(val: number, low: number, high: number): number {
  if (!Number.isFinite(val) || high <= low) return 0;
  const pct = ((val - low) / (high - low)) * 100;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

function lerpCurve(
  val: number,
  points: ReadonlyArray<readonly [number, number]>
): number {
  if (!Number.isFinite(val) || points.length === 0) return 0;
  if (val <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    if (val <= x1) {
      const t = (val - x0) / (x1 - x0);
      return y0 + t * (y1 - y0);
    }
  }
  return points[points.length - 1][1];
}

const FM_RATING_CURVE: ReadonlyArray<readonly [number, number]> = [
  [5.7, 5],
  [6.0, 20],
  [6.3, 38],
  [6.6, 55],
  [6.85, 67],
  [7.05, 75],
  [7.25, 83],
  [7.5, 91],
  [7.75, 97],
  [8.0, 100],
];

function scoreToGrade(score: number): SeasonReportGrade {
  if (score >= 93) return "A+";
  if (score >= 87) return "A";
  if (score >= 82) return "A-";
  if (score >= 76) return "B+";
  if (score >= 70) return "B";
  if (score >= 64) return "C+";
  if (score >= 57) return "C";
  if (score >= 48) return "D";
  return "F";
}

export function computeSeasonReportCard(
  stats: PersonSeasonStats
): SeasonReportCard {
  const isGk = Boolean(stats?.isGoalkeeper);
  const s = stats?.season;
  const apps = safeNum(s?.apps);
  const minutes = safeNum(s?.minutes);

  if (!stats || !stats.ok || !s || (apps <= 0 && minutes <= 0)) {
    const emptyAxes: SeasonReportRadarAxis[] = isGk
      ? [
          { label: "Phong độ", value: 0, rawText: "—" },
          { label: "Cản phá", value: 0, rawText: "—" },
          { label: "Sạch lưới", value: 0, rawText: "—" },
          { label: "Ngăn bàn (xGP)", value: 0, rawText: "—" },
          { label: "Phát bóng", value: 0, rawText: "—" },
          { label: "Thủ chắc", value: 0, rawText: "—" },
        ]
      : [
          { label: "Phong độ", value: 0, rawText: "—" },
          { label: "Ghi bàn", value: 0, rawText: "—" },
          { label: "Kiến tạo", value: 0, rawText: "—" },
          { label: "Chuyền bóng", value: 0, rawText: "—" },
          { label: "Đột phá", value: 0, rawText: "—" },
          { label: "Phòng ngự", value: 0, rawText: "—" },
        ];
    return {
      grade: "N/A",
      score: 0,
      radarAxes: emptyAxes,
      highlights: [],
      concerns: ["Chưa ra sân trận nào trong mùa giải hiện tại."],
    };
  }

  const effectiveApps = Math.max(1, apps);
  const effectiveMinutes = minutes > 0 ? minutes : effectiveApps * 65;
  const effective90s = Math.max(0.5, effectiveMinutes / 90);

  const avgRating = safeNum(s.avgRating);
  const goals = safeNum(s.goals);
  const assists = safeNum(s.assists);
  const xg = safeNum(s.xg);
  const xa = safeNum(s.xa);
  const g90 =
    safeNum(s.goalsPer90) > 0
      ? safeNum(s.goalsPer90)
      : goals / effective90s;
  const a90 =
    safeNum(s.assistsPer90) > 0
      ? safeNum(s.assistsPer90)
      : assists / effective90s;
  const potm = safeNum(s.potm);
  const yellowCards = safeNum(s.yellowCards);
  const redCards = safeNum(s.redCards);
  const passPct = safeNum(s.passPct);
  const shotOnTargetPct = safeNum(s.shotOnTargetPct);
  const tacklePct = safeNum(s.tacklePct);
  const headerPct = safeNum(s.headerPct);
  const keyPasses = safeNum(s.keyPasses);
  const chancesCreated = safeNum(s.chancesCreated);
  const dribbles = safeNum(s.dribbles);
  const interceptions = safeNum(s.interceptions);
  const clearances = safeNum(s.clearances);
  const cleanSheets = safeNum(s.cleanSheets);
  const conceded = safeNum(s.conceded);
  const totalSaves = safeNum(s.totalSaves);
  const savePct = safeNum(s.savePct);
  const xgPrevented = safeNum(s.xgPrevented);
  const penaltiesSaved = safeNum(s.penaltiesSaved);

  const last5Rating = safeNum(stats.lastFive?.rating);
  const seasonIntlApps = safeNum(stats.career?.seasonIntlApps);
  const seasonIntlGoals = safeNum(stats.career?.seasonIntlGoals);

  const highlights: string[] = [];
  const concerns: string[] = [];
  let radarAxes: SeasonReportRadarAxis[];
  let specialistAvg: number;
  let impactBonus = 0;

  if (isGk) {
    const csRate = (cleanSheets / effectiveApps) * 100;
    const xgpPer90 = xgPrevented / effective90s;
    const concPer90 = conceded / effective90s;

    const ratingAxis = avgRating > 0 ? scale0100(avgRating, 6.2, 7.6) : 0;
    const saveAxis = savePct > 0 ? scale0100(savePct, 55, 86) : 0;
    const csAxis = scale0100(csRate, 10, 60);
    const xgpAxis = scale0100(xgpPer90, -0.25, 0.3);
    const passAxis = passPct > 0 ? scale0100(passPct, 55, 92) : 0;
    const solidityAxis = scale0100(2.2 - concPer90, 0, 1.8);

    radarAxes = [
      {
        label: "Phong độ",
        value: ratingAxis,
        rawText: avgRating > 0 ? avgRating.toFixed(2) : "—",
      },
      {
        label: "Cản phá",
        value: saveAxis,
        rawText: `${Math.round(savePct)}% (${totalSaves})`,
      },
      {
        label: "Sạch lưới",
        value: csAxis,
        rawText: `${cleanSheets}/${effectiveApps} (${Math.round(csRate)}%)`,
      },
      {
        label: "Ngăn bàn (xGP)",
        value: xgpAxis,
        rawText: `${xgPrevented >= 0 ? "+" : ""}${xgPrevented.toFixed(2)} xGP`,
      },
      {
        label: "Phát bóng",
        value: passAxis,
        rawText: passPct > 0 ? `${Math.round(passPct)}%` : "—",
      },
      {
        label: "Thủ chắc",
        value: solidityAxis,
        rawText: `${concPer90.toFixed(2)} bàn/90`,
      },
    ];

    specialistAvg = (saveAxis + csAxis + xgpAxis + passAxis + solidityAxis) / 5;

    if (xgPrevented >= 3.0 || savePct >= 80) impactBonus += 3.5;
    else if (xgPrevented >= 1.5 || savePct >= 75) impactBonus += 1.5;

    if (savePct >= 78 && totalSaves >= 15) {
      highlights.push(
        `Tỷ lệ cản phá ấn tượng ${Math.round(savePct)}% (${totalSaves} pha cứu thua)`
      );
    }
    if (xgPrevented >= 2.0) {
      highlights.push(
        `Cứu thua vượt kỳ vọng +${xgPrevented.toFixed(2)} xG ngăn chặn`
      );
    }
    if (cleanSheets >= 5 && csRate >= 40) {
      highlights.push(
        `Giữ sạch lưới ${cleanSheets}/${effectiveApps} trận (${Math.round(csRate)}%)`
      );
    }
    if (penaltiesSaved >= 1) {
      highlights.push(`Cản phá thành công ${penaltiesSaved} quả phạt đền`);
    }

    if (savePct > 0 && savePct < 65 && effectiveApps >= 5) {
      concerns.push(`Tỷ lệ cản phá thấp (${Math.round(savePct)}%)`);
    }
    if (xgPrevented <= -2.0) {
      concerns.push(
        `Thủng lưới nhiều hơn kỳ vọng (${xgPrevented.toFixed(2)} xGP)`
      );
    }
    if (concPer90 >= 1.6 && effectiveApps >= 5) {
      concerns.push(
        `Trung bình thủng lưới cao (${concPer90.toFixed(2)} bàn/90 phút)`
      );
    }
  } else {
    const ratingAxis = avgRating > 0 ? scale0100(avgRating, 6.2, 7.8) : 0;

    const g90Score = scale0100(g90, 0, 0.75);
    const sotScore = shotOnTargetPct > 0 ? scale0100(shotOnTargetPct, 20, 65) : 0;
    const goalAxis =
      g90 > 0 || shotOnTargetPct > 0
        ? Math.round(0.75 * g90Score + 0.25 * sotScore)
        : 0;

    const a90Score = scale0100(a90, 0, 0.45);
    const kpScore = scale0100(keyPasses / effective90s, 0, 3.0);
    const ccScore = scale0100(chancesCreated / effective90s, 0, 1.2);
    const assistAxis =
      a90 > 0 || keyPasses > 0 || chancesCreated > 0
        ? Math.round(0.5 * a90Score + 0.3 * kpScore + 0.2 * ccScore)
        : 0;

    const passAxis = passPct > 0 ? scale0100(passPct, 65, 93) : 0;

    const drib90 = dribbles / effective90s;
    const dribbleAxis = dribbles > 0 ? scale0100(drib90, 0, 3.5) : 0;

    const tacScore = tacklePct > 0 ? scale0100(tacklePct, 45, 90) : 0;
    const defAct90 = (interceptions + clearances) / effective90s;
    const defActScore = scale0100(defAct90, 0, 6.0);
    const hdrScore = headerPct > 0 ? scale0100(headerPct, 30, 80) : tacScore;
    const defenseAxis =
      tacklePct > 0 || interceptions > 0 || clearances > 0
        ? Math.round(0.4 * tacScore + 0.4 * defActScore + 0.2 * hdrScore)
        : 0;

    radarAxes = [
      {
        label: "Phong độ",
        value: ratingAxis,
        rawText: avgRating > 0 ? avgRating.toFixed(2) : "—",
      },
      {
        label: "Ghi bàn",
        value: goalAxis,
        rawText: `${goals} bàn (${g90.toFixed(2)}/90)`,
      },
      {
        label: "Kiến tạo",
        value: assistAxis,
        rawText: `${assists} KT (${a90.toFixed(2)}/90)`,
      },
      {
        label: "Chuyền bóng",
        value: passAxis,
        rawText: passPct > 0 ? `${Math.round(passPct)}%` : "—",
      },
      {
        label: "Đột phá",
        value: dribbleAxis,
        rawText: `${drib90.toFixed(2)}/90`,
      },
      {
        label: "Phòng ngự",
        value: defenseAxis,
        rawText: `${Math.round(tacklePct)}% tắc · ${interceptions + clearances} cắt/phá`,
      },
    ];

    // Top-3 specialist axes fairly reward role excellence (ST vs Playmaker vs CB)
    const specialistScores = [
      goalAxis,
      assistAxis,
      passAxis,
      dribbleAxis,
      defenseAxis,
    ].sort((a, b) => b - a);
    specialistAvg =
      (specialistScores[0] + specialistScores[1] + specialistScores[2]) / 3;

    if (g90 + a90 >= 0.8 || (xg > 0 && goals - xg >= 2.5)) impactBonus += 3.5;
    else if (g90 + a90 >= 0.5 || (xa > 0 && assists - xa >= 2.0)) {
      impactBonus += 1.5;
    }

    if (goals >= 10 || (effectiveApps >= 5 && g90 >= 0.55)) {
      highlights.push(
        `Hiệu suất ghi bàn ấn tượng: ${goals} bàn (${g90.toFixed(2)}/90 phút)`
      );
    }
    if (xg > 0 && goals - xg >= 2.0) {
      highlights.push(
        `Dứt điểm sắc bén, vượt xG +${(goals - xg).toFixed(2)} (${goals} bàn / ${xg.toFixed(1)} xG)`
      );
    }
    if (assists >= 8 || (effectiveApps >= 5 && a90 >= 0.35)) {
      highlights.push(
        `Sáng tạo nổi bật với ${assists} kiến tạo (${a90.toFixed(2)}/90 phút)`
      );
    }
    if (passPct >= 88 && effectiveApps >= 5) {
      highlights.push(`Chuyền bóng chính xác cao (${Math.round(passPct)}%)`);
    }
    if (tacklePct >= 82 && interceptions + clearances >= 20) {
      highlights.push(
        `Phòng ngự chắc chắn: ${Math.round(tacklePct)}% tắc bóng thành công, ${interceptions} cắt bóng`
      );
    }
    if (xg >= 4 && xg - goals >= 2.5) {
      concerns.push(
        `Bỏ lỡ nhiều cơ hội: chỉ ghi ${goals} bàn trên ${xg.toFixed(1)} xG`
      );
    }
    if (passPct > 0 && passPct < 72 && effectiveApps >= 5) {
      concerns.push(`Tỷ lệ chuyền chính xác thấp (${Math.round(passPct)}%)`);
    }
    if (tacklePct > 0 && tacklePct < 60 && effectiveApps >= 5) {
      concerns.push(`Tỷ lệ tắc bóng thành công thấp (${Math.round(tacklePct)}%)`);
    }
  }

  // Shared highlights & concerns
  if (avgRating >= 7.4) {
    highlights.unshift(
      `Phong độ xuất sắc với điểm trung bình ${avgRating.toFixed(2)} qua ${effectiveApps} trận`
    );
  }
  if (last5Rating >= 7.35) {
    highlights.push(
      `Phong độ 5 trận gần nhất bùng nổ (${last5Rating.toFixed(2)})`
    );
  }
  if (potm >= 3) {
    highlights.push(
      `${potm} lần giành danh hiệu Cầu thủ xuất sắc nhất trận (POTM)`
    );
  }
  if (seasonIntlGoals >= 3) {
    highlights.push(
      `Tỏa sáng ở ĐTQG mùa này (${seasonIntlGoals} bàn / ${seasonIntlApps} trận)`
    );
  }

  if (avgRating > 0 && avgRating < 6.6) {
    concerns.unshift(
      `Điểm trung bình thấp (${avgRating.toFixed(2)}), phong độ chưa đạt yêu cầu`
    );
  }
  if (last5Rating > 0 && last5Rating < 6.5) {
    concerns.push(
      `Phong độ 5 trận gần nhất sa sút (${last5Rating.toFixed(2)})`
    );
  }
  if (redCards >= 1) {
    concerns.push(`Nhận ${redCards} thẻ đỏ — cần lưu ý kỷ luật thi đấu`);
  }
  if (
    yellowCards >= 8 ||
    (effectiveApps >= 8 && yellowCards / effectiveApps >= 0.35)
  ) {
    concerns.push(`Nhận nhiều thẻ vàng (${yellowCards} thẻ / ${effectiveApps} trận)`);
  }
  if (effectiveApps < 5) {
    concerns.push(
      `Mẫu dữ liệu còn ít (mới ra sân ${effectiveApps} trận, ${minutes} phút)`
    );
  }

  // Composite score (0..100)
  const ratingScore =
    avgRating > 0 ? lerpCurve(avgRating, FM_RATING_CURVE) : specialistAvg;
  const formScore =
    last5Rating > 0 ? lerpCurve(last5Rating, FM_RATING_CURVE) : ratingScore;
  const potmBonus = Math.min(4, potm * 0.8);
  const disciplinePenalty =
    Math.min(10, redCards * 4) +
    (effectiveApps >= 6 && yellowCards / effectiveApps > 0.35 ? 3 : 0);

  let rawScore =
    ratingScore * 0.58 +
    specialistAvg * 0.32 +
    formScore * 0.1 +
    potmBonus +
    impactBonus -
    disciplinePenalty;

  // Mild regression toward 65 when sample size < 5 matches
  if (effectiveApps < 5) {
    const sampleWeight = effectiveApps / 5;
    rawScore = rawScore * sampleWeight + 65 * (1 - sampleWeight);
  }

  const score = Math.max(0, Math.min(100, Math.round(rawScore)));
  const grade = scoreToGrade(score);

  return {
    grade,
    score,
    radarAxes,
    highlights: highlights.slice(0, 5),
    concerns: concerns.slice(0, 5),
  };
}
