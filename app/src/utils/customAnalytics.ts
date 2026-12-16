import { classifyPositionLine, type TacticalLine } from "./dataHub";
import { formatMoney } from "./text";

// ============================================================================
// FM27 Studio v7.2 — Custom Scatter Lab & FBref/StatsBomb Percentile Engine
// ============================================================================

export type ScatterPlayerRecord = Record<string, unknown>;

export interface ScatterMetricDef {
  id: string;
  label: string;
  shortLabel: string;
  unit: string;
  higherIsBetter: boolean;
  extract: (p: ScatterPlayerRecord) => number | null;
}

export type ScatterQuadrant =
  | "elite"
  | "value_gem"
  | "volume_only"
  | "below_avg";

export interface CustomScatterPoint {
  id: string;
  uid?: number;
  refKey: string;
  name: string;
  position: string;
  positionGroup: TacticalLine;
  x: number;
  y: number;
  quadrant: ScatterQuadrant;
  raw: ScatterPlayerRecord;
}

export interface CustomScatterResult {
  xMetric: ScatterMetricDef;
  yMetric: ScatterMetricDef;
  points: CustomScatterPoint[];
  xAvg: number;
  yAvg: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
  quadrantCounts: Record<ScatterQuadrant, number>;
}

export interface ScatterPresetDef {
  id: string;
  label: string;
  xMetricId: string;
  yMetricId: string;
}

export type PercentileTier = "elite" | "good" | "avg" | "low";

export interface PercentilePlayerInput {
  uid?: number;
  refKey?: string;
  ca: number;
  pa: number;
  age?: number;
  position?: string;
  isGoalkeeper?: boolean;
  wage?: number | string;
  attrs?: Record<string, number>;
  attrValues?: Record<string, number>;
  stats?: Record<string, number>;
}

export interface PercentileMetricBar {
  key: string;
  label: string;
  rawValue: number;
  formattedValue: string;
  percentile: number;
  tier: PercentileTier;
  group: string;
}

// ---------------------------------------------------------------------------
// Internal Numeric & Field Extraction Helpers
// ---------------------------------------------------------------------------

const NEGATIVE_PA_APPROX: Readonly<Record<number, number>> = {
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
  [-4]: 70,
  [-35]: 60,
  [-3]: 55,
  [-25]: 45,
  [-2]: 40,
  [-15]: 30,
  [-1]: 25,
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function resolveEffectivePaValue(pa: number, _ca?: number): number | null {
  if (!Number.isFinite(pa)) return null;
  if (pa > 0) return Math.min(200, pa);
  const key = Math.trunc(pa);
  if (key in NEGATIVE_PA_APPROX) {
    return NEGATIVE_PA_APPROX[key];
  }
  return null;
}

/**
 * Parse a weekly wage from number or formatted FM string (e.g., "£45K/w", "£120,000 mỗi tuần", "€1.2M").
 */
export function parseWageNumeric(raw: unknown): number | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw >= 0 ? raw : null;
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const match = trimmed.match(/([\d.,]+)(?:\s*([kKmMbB])(?=$|[\s/.,)]))?/);
  if (!match) return null;

  const numPart = match[1];
  const suffix = (match[2] || "").toLowerCase();

  let cleaned = numPart;
  if (numPart.includes(",") && numPart.includes(".")) {
    cleaned = numPart.replace(/,/g, "");
  } else if (numPart.includes(",")) {
    const parts = numPart.split(",");
    if (parts.length === 2 && parts[1].length <= 2 && suffix) {
      cleaned = `${parts[0]}.${parts[1]}`;
    } else {
      cleaned = numPart.replace(/,/g, "");
    }
  }

  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  if (suffix === "b") return parsed * 1_000_000_000;
  if (suffix === "m") return parsed * 1_000_000;
  if (suffix === "k") return parsed * 1_000;
  return parsed;
}

function asNestedRecord(val: unknown): Record<string, unknown> | null {
  if (val && typeof val === "object" && !Array.isArray(val)) {
    return val as Record<string, unknown>;
  }
  return null;
}

function readNum(
  p: ScatterPlayerRecord,
  keys: readonly string[]
): number | null {
  const sources: Array<Record<string, unknown> | null> = [
    p,
    asNestedRecord(p.stats),
    asNestedRecord(p.season),
  ];
  for (const src of sources) {
    if (!src) continue;
    for (const k of keys) {
      const v = src[k];
      if (typeof v === "number" && Number.isFinite(v)) {
        return v;
      }
      if (typeof v === "string" && v.trim() !== "") {
        const parsed = Number(v.trim());
        if (Number.isFinite(parsed)) return parsed;
      }
    }
  }
  return null;
}

function readMinutes(p: ScatterPlayerRecord): number | null {
  const m = readNum(p, ["minutes", "mins", "minutesPlayed"]);
  if (m !== null && m >= 0) return m;
  return null;
}

function derivePer90(
  p: ScatterPlayerRecord,
  directKeys: readonly string[],
  rawTotalKeys: readonly string[]
): number | null {
  const direct = readNum(p, directKeys);
  if (direct !== null) return round2(direct);
  const mins = readMinutes(p);
  if (mins === null || mins <= 0) return null;
  const total = readNum(p, rawTotalKeys);
  if (total === null) return null;
  return round2((total / mins) * 90);
}

// ---------------------------------------------------------------------------
// 1. Scatter Metrics Catalog (16 Metrics incl. Derived p90)
// ---------------------------------------------------------------------------

export const SCATTER_METRICS: ScatterMetricDef[] = [
  {
    id: "goalsPer90",
    label: "Bàn thắng / 90'",
    shortLabel: "G/90",
    unit: "/90",
    higherIsBetter: true,
    extract: (p) => derivePer90(p, ["goalsPer90"], ["goals"]),
  },
  {
    id: "xgPer90",
    label: "xG / 90'",
    shortLabel: "xG/90",
    unit: "/90",
    higherIsBetter: true,
    extract: (p) => derivePer90(p, ["xgPer90", "xGPer90"], ["xg", "xG"]),
  },
  {
    id: "xgOverperf",
    label: "Vượt kỳ vọng (G − xG)",
    shortLabel: "G−xG",
    unit: "",
    higherIsBetter: true,
    extract: (p) => {
      const direct = readNum(p, ["xgOverperf", "finishingDelta"]);
      if (direct !== null) return round2(direct);
      const goals = readNum(p, ["goals"]);
      const xg = readNum(p, ["xg", "xG"]);
      if (goals === null || xg === null) return null;
      return round2(goals - xg);
    },
  },
  {
    id: "assistsPer90",
    label: "Kiến tạo / 90'",
    shortLabel: "A/90",
    unit: "/90",
    higherIsBetter: true,
    extract: (p) => derivePer90(p, ["assistsPer90"], ["assists"]),
  },
  {
    id: "xaPer90",
    label: "xA / 90'",
    shortLabel: "xA/90",
    unit: "/90",
    higherIsBetter: true,
    extract: (p) => derivePer90(p, ["xaPer90", "xAPer90"], ["xa", "xA"]),
  },
  {
    id: "goalInvolvementPer90",
    label: "Góp công (G+A) / 90'",
    shortLabel: "G+A/90",
    unit: "/90",
    higherIsBetter: true,
    extract: (p) => {
      const direct = readNum(p, ["goalInvolvementPer90", "gaPer90"]);
      if (direct !== null) return round2(direct);
      const g90 = derivePer90(p, ["goalsPer90"], ["goals"]);
      const a90 = derivePer90(p, ["assistsPer90"], ["assists"]);
      if (g90 === null && a90 === null) return null;
      return round2((g90 ?? 0) + (a90 ?? 0));
    },
  },
  {
    id: "creativeActionsPer90",
    label: "Hành động sáng tạo / 90'",
    shortLabel: "Creative/90",
    unit: "/90",
    higherIsBetter: true,
    extract: (p) => {
      const direct = readNum(p, ["creativeActionsPer90"]);
      if (direct !== null) return round2(direct);

      const kp90 = readNum(p, ["keyPassesPer90"]);
      const a90 = readNum(p, ["assistsPer90"]);
      const ch90 = readNum(p, ["chancesCreatedPer90"]);
      if (kp90 !== null || ch90 !== null) {
        return round2((kp90 ?? 0) + (a90 ?? 0) + (ch90 ?? 0));
      }

      const mins = readMinutes(p);
      if (mins === null || mins <= 0) return null;
      const keyPasses = readNum(p, ["keyPasses"]);
      const assists = readNum(p, ["assists"]);
      const chances = readNum(p, ["chancesCreated"]);
      if (keyPasses === null && assists === null && chances === null) {
        return null;
      }
      return round2((((keyPasses ?? 0) + (assists ?? 0) + (chances ?? 0)) / mins) * 90);
    },
  },
  {
    id: "defensiveActionsPer90",
    label: "Hành động phòng ngự / 90'",
    shortLabel: "Def/90",
    unit: "/90",
    higherIsBetter: true,
    extract: (p) => {
      const direct = readNum(p, ["defensiveActionsPer90"]);
      if (direct !== null) return round2(direct);

      const t90 = readNum(p, ["tacklesPer90"]);
      const i90 = readNum(p, ["interceptionsPer90"]);
      if (t90 !== null || i90 !== null) {
        return round2((t90 ?? 0) + (i90 ?? 0));
      }

      const mins = readMinutes(p);
      if (mins === null || mins <= 0) return null;
      const tackles = readNum(p, ["tackles", "tacklesWon"]);
      const interceptions = readNum(p, ["interceptions"]);
      if (tackles === null && interceptions === null) return null;
      return round2((((tackles ?? 0) + (interceptions ?? 0)) / mins) * 90);
    },
  },
  {
    id: "shotsPer90",
    label: "Cú sút / 90'",
    shortLabel: "Sh/90",
    unit: "/90",
    higherIsBetter: true,
    extract: (p) => derivePer90(p, ["shotsPer90"], ["shots"]),
  },
  {
    id: "avgRating",
    label: "Điểm trung bình (ĐTB)",
    shortLabel: "ĐTB",
    unit: "",
    higherIsBetter: true,
    extract: (p) => {
      const v = readNum(p, ["avgRating", "averageRating", "rating"]);
      return v !== null && v > 0 ? round2(v) : null;
    },
  },
  {
    id: "passCompletionPct",
    label: "Tỷ lệ chuyền chính xác (%)",
    shortLabel: "Pass%",
    unit: "%",
    higherIsBetter: true,
    extract: (p) => {
      const v = readNum(p, ["passCompletionPct", "passPct"]);
      return v !== null && v >= 0 ? round2(v) : null;
    },
  },
  {
    id: "minutes",
    label: "Số phút thi đấu",
    shortLabel: "Phút",
    unit: "'",
    higherIsBetter: true,
    extract: (p) => readMinutes(p),
  },
  {
    id: "ca",
    label: "Chỉ số hiện tại (CA)",
    shortLabel: "CA",
    unit: "",
    higherIsBetter: true,
    extract: (p) => {
      const v = readNum(p, ["ca", "currentAbility"]);
      return v !== null && v > 0 ? Math.round(v) : null;
    },
  },
  {
    id: "pa",
    label: "Tiềm năng (PA)",
    shortLabel: "PA",
    unit: "",
    higherIsBetter: true,
    extract: (p) => {
      const rawPa = readNum(p, ["pa", "potentialAbility"]);
      if (rawPa === null) return null;
      const ca = readNum(p, ["ca", "currentAbility"]) ?? undefined;
      return resolveEffectivePaValue(rawPa, ca);
    },
  },
  {
    id: "age",
    label: "Tuổi",
    shortLabel: "Tuổi",
    unit: "",
    higherIsBetter: false,
    extract: (p) => {
      const v = readNum(p, ["age"]);
      return v !== null && v > 0 ? Math.round(v) : null;
    },
  },
  {
    id: "weeklyWage",
    label: "Lương tuần",
    shortLabel: "Lương",
    unit: "/w",
    higherIsBetter: false,
    extract: (p) => {
      const direct = parseWageNumeric(p.weeklyWage);
      if (direct !== null && direct > 0) return direct;
      const wage = parseWageNumeric(p.wage);
      if (wage !== null && wage > 0) return wage;
      const stats = asNestedRecord(p.stats);
      if (stats) {
        const sw = parseWageNumeric(stats.weeklyWage ?? stats.wage);
        if (sw !== null && sw > 0) return sw;
      }
      return null;
    },
  },
];

export const SCATTER_PRESETS: readonly ScatterPresetDef[] = [
  {
    id: "finishing",
    label: "Săn bàn: xG/90 vs Bàn/90",
    xMetricId: "xgPer90",
    yMetricId: "goalsPer90",
  },
  {
    id: "creativity",
    label: "Sáng tạo: Creative/90 vs xA/90",
    xMetricId: "creativeActionsPer90",
    yMetricId: "xaPer90",
  },
  {
    id: "defense",
    label: "Phòng ngự: Def Actions/90 vs ĐTB",
    xMetricId: "defensiveActionsPer90",
    yMetricId: "avgRating",
  },
  {
    id: "efficiency",
    label: "Hiệu suất: Tuổi vs CA",
    xMetricId: "age",
    yMetricId: "ca",
  },
  {
    id: "moneyball",
    label: "Moneyball: Lương vs ĐTB",
    xMetricId: "weeklyWage",
    yMetricId: "avgRating",
  },
];

const METRIC_BY_ID = new Map<string, ScatterMetricDef>(
  SCATTER_METRICS.map((m) => [m.id, m])
);

export function getScatterMetricDef(id: string): ScatterMetricDef {
  return METRIC_BY_ID.get(id) ?? SCATTER_METRICS[0];
}

export function formatScatterMetricValue(
  metric: ScatterMetricDef,
  value: number,
  currencySymbol = "£"
): string {
  if (!Number.isFinite(value)) return "—";
  if (metric.id === "weeklyWage") {
    return `${formatMoney(value, currencySymbol)}/w`;
  }
  if (metric.id === "passCompletionPct") {
    return `${value.toFixed(1)}%`;
  }
  if (metric.id === "minutes") {
    return `${Math.round(value).toLocaleString("en-US")}'`;
  }
  if (metric.id === "ca" || metric.id === "pa" || metric.id === "age") {
    return `${Math.round(value)}`;
  }
  if (metric.id === "xgOverperf") {
    const sign = value > 0.004 ? "+" : "";
    return `${sign}${value.toFixed(2)}`;
  }
  return `${value.toFixed(2)}${metric.unit === "/90" ? "" : metric.unit}`;
}

// ---------------------------------------------------------------------------
// 2. Custom Scatter Builder
// ---------------------------------------------------------------------------

export function classifyScatterQuadrant(
  x: number,
  y: number,
  xAvg: number,
  yAvg: number,
  xHigherIsBetter: boolean,
  yHigherIsBetter: boolean
): ScatterQuadrant {
  const xGood = xHigherIsBetter ? x >= xAvg : x <= xAvg;
  const yGood = yHigherIsBetter ? y >= yAvg : y <= yAvg;

  if (xGood && yGood) return "elite";
  if (!xGood && yGood) return "value_gem";
  if (xGood && !yGood) return "volume_only";
  return "below_avg";
}

export function buildCustomScatterPoints(
  players: readonly ScatterPlayerRecord[],
  xMetricId: string,
  yMetricId: string
): CustomScatterResult {
  const xMetric = getScatterMetricDef(xMetricId);
  const yMetric = getScatterMetricDef(yMetricId);

  const quadrantCounts: Record<ScatterQuadrant, number> = {
    elite: 0,
    value_gem: 0,
    volume_only: 0,
    below_avg: 0,
  };

  interface RawExtracted {
    id: string;
    uid?: number;
    refKey: string;
    name: string;
    position: string;
    positionGroup: TacticalLine;
    x: number;
    y: number;
    raw: ScatterPlayerRecord;
  }

  const extracted: RawExtracted[] = [];

  for (let i = 0; i < players.length; i++) {
    const p = players[i];
    if (!p || typeof p !== "object") continue;
    const xVal = xMetric.extract(p);
    const yVal = yMetric.extract(p);
    if (
      xVal === null ||
      yVal === null ||
      !Number.isFinite(xVal) ||
      !Number.isFinite(yVal)
    ) {
      continue;
    }

    const uid =
      typeof p.uid === "number" && Number.isFinite(p.uid) ? p.uid : undefined;
    const refKey =
      typeof p.refKey === "string" && p.refKey.trim()
        ? p.refKey
        : uid !== undefined
          ? `person:${uid}`
          : `idx:${i}`;
    const name =
      typeof p.name === "string" && p.name.trim()
        ? p.name.trim()
        : `Cầu thủ #${i + 1}`;
    const position = typeof p.position === "string" ? p.position : "";
    const isGoalkeeper = Boolean(p.isGoalkeeper);
    const positionGroup = classifyPositionLine(position, isGoalkeeper);

    extracted.push({
      id: `${refKey}::${i}`,
      uid,
      refKey,
      name,
      position,
      positionGroup,
      x: xVal,
      y: yVal,
      raw: p,
    });
  }

  if (extracted.length === 0) {
    return {
      xMetric,
      yMetric,
      points: [],
      xAvg: 0,
      yAvg: 0,
      xMin: 0,
      xMax: 0,
      yMin: 0,
      yMax: 0,
      quadrantCounts,
    };
  }

  let xSum = 0;
  let ySum = 0;
  let xMin = Infinity;
  let xMax = -Infinity;
  let yMin = Infinity;
  let yMax = -Infinity;

  for (const item of extracted) {
    xSum += item.x;
    ySum += item.y;
    if (item.x < xMin) xMin = item.x;
    if (item.x > xMax) xMax = item.x;
    if (item.y < yMin) yMin = item.y;
    if (item.y > yMax) yMax = item.y;
  }

  const xAvg = round2(xSum / extracted.length);
  const yAvg = round2(ySum / extracted.length);

  const points: CustomScatterPoint[] = extracted.map((item) => {
    const quadrant = classifyScatterQuadrant(
      item.x,
      item.y,
      xAvg,
      yAvg,
      xMetric.higherIsBetter,
      yMetric.higherIsBetter
    );
    quadrantCounts[quadrant] += 1;
    return {
      ...item,
      quadrant,
    };
  });

  return {
    xMetric,
    yMetric,
    points,
    xAvg,
    yAvg,
    xMin,
    xMax,
    yMin,
    yMax,
    quadrantCounts,
  };
}

// ---------------------------------------------------------------------------
// 3. FBref / StatsBomb Percentile Engine (0–99th)
// ---------------------------------------------------------------------------

export function computePercentileRank(
  value: number,
  pool: readonly number[],
  higherIsBetter = true
): number {
  if (!Number.isFinite(value)) return 0;
  const valid = pool.filter((n) => typeof n === "number" && Number.isFinite(n));
  const n = valid.length;
  if (n === 0) return 0;

  let worse = 0;
  let equal = 0;
  for (let i = 0; i < n; i++) {
    const v = valid[i];
    if (v === value) {
      equal += 1;
    } else if (higherIsBetter ? v < value : v > value) {
      worse += 1;
    }
  }

  const rawPct = ((worse + 0.5 * equal) / n) * 100;
  return Math.max(0, Math.min(99, Math.round(rawPct)));
}

export function classifyPercentileTier(percentile: number): PercentileTier {
  if (percentile >= 80) return "elite";
  if (percentile >= 60) return "good";
  if (percentile >= 40) return "avg";
  return "low";
}

interface AttrPercentileSpec {
  key: string;
  aliases: readonly string[];
  label: string;
  group: string;
  gkOnly?: boolean;
  outfieldOnly?: boolean;
}

const ATTR_PERCENTILE_SPECS: readonly AttrPercentileSpec[] = [
  // Attacking
  {
    key: "finishing",
    aliases: ["finishing", "attributefinishing"],
    label: "Dứt điểm",
    group: "Tấn công",
    outfieldOnly: true,
  },
  {
    key: "dribbling",
    aliases: ["dribbling", "attributedribbling"],
    label: "Rê bóng",
    group: "Tấn công",
    outfieldOnly: true,
  },
  {
    key: "offTheBall",
    aliases: ["offtheball", "movement", "attributemovement", "attributeofftheball"],
    label: "Chạy chỗ",
    group: "Tấn công",
    outfieldOnly: true,
  },
  {
    key: "composure",
    aliases: ["composure", "attributecomposure"],
    label: "Bình tĩnh",
    group: "Tấn công",
    outfieldOnly: true,
  },
  // Creativity & Technique
  {
    key: "passing",
    aliases: ["passing", "attributepassing"],
    label: "Chuyền bóng",
    group: "Sáng tạo & Kỹ thuật",
  },
  {
    key: "vision",
    aliases: ["vision", "attributevision"],
    label: "Tầm nhìn",
    group: "Sáng tạo & Kỹ thuật",
    outfieldOnly: true,
  },
  {
    key: "technique",
    aliases: ["technique", "attributetechnique"],
    label: "Kỹ thuật",
    group: "Sáng tạo & Kỹ thuật",
    outfieldOnly: true,
  },
  {
    key: "firstTouch",
    aliases: ["firsttouch", "attributefirsttouch"],
    label: "Đỡ bước một",
    group: "Sáng tạo & Kỹ thuật",
    outfieldOnly: true,
  },
  {
    key: "crossing",
    aliases: ["crossing", "attributecrossing"],
    label: "Tạt bóng",
    group: "Sáng tạo & Kỹ thuật",
    outfieldOnly: true,
  },
  // Defense
  {
    key: "tackling",
    aliases: ["tackling", "attributetackling"],
    label: "Tắc bóng",
    group: "Phòng ngự",
    outfieldOnly: true,
  },
  {
    key: "marking",
    aliases: ["marking", "attributemarking"],
    label: "Kèm người",
    group: "Phòng ngự",
    outfieldOnly: true,
  },
  {
    key: "positioning",
    aliases: ["positioning", "attributepositioning"],
    label: "Chọn vị trí",
    group: "Phòng ngự",
  },
  {
    key: "anticipation",
    aliases: ["anticipation", "attributeanticipation"],
    label: "Phán đoán",
    group: "Phòng ngự",
  },
  // Physical & Mental
  {
    key: "pace",
    aliases: ["pace", "attributepace"],
    label: "Tốc độ",
    group: "Thể chất & Tinh thần",
  },
  {
    key: "acceleration",
    aliases: ["acceleration", "attributeacceleration"],
    label: "Tăng tốc",
    group: "Thể chất & Tinh thần",
  },
  {
    key: "stamina",
    aliases: ["stamina", "attributestamina"],
    label: "Sức bền",
    group: "Thể chất & Tinh thần",
    outfieldOnly: true,
  },
  {
    key: "strength",
    aliases: ["strength", "attributestrength"],
    label: "Sức mạnh",
    group: "Thể chất & Tinh thần",
  },
  {
    key: "jumpingReach",
    aliases: ["jumpingreach", "attributejumpingreach"],
    label: "Bật nhảy",
    group: "Thể chất & Tinh thần",
  },
  {
    key: "decisions",
    aliases: ["decisions", "attributedecisions"],
    label: "Quyết định",
    group: "Thể chất & Tinh thần",
  },
  {
    key: "workRate",
    aliases: ["workrate", "attributeworkrate"],
    label: "Chăm chỉ",
    group: "Thể chất & Tinh thần",
    outfieldOnly: true,
  },
  // Goalkeeping
  {
    key: "reflexes",
    aliases: ["reflexes", "attributereflexes"],
    label: "Phản xạ",
    group: "Thủ môn",
    gkOnly: true,
  },
  {
    key: "handling",
    aliases: ["handling", "attributehandling"],
    label: "Bắt bóng",
    group: "Thủ môn",
    gkOnly: true,
  },
  {
    key: "oneOnOnes",
    aliases: ["oneonones", "attributeoneonones"],
    label: "Đối mặt 1v1",
    group: "Thủ môn",
    gkOnly: true,
  },
  {
    key: "aerialReach",
    aliases: ["aerialreach", "attributeaerialreach"],
    label: "Không chiến TM",
    group: "Thủ môn",
    gkOnly: true,
  },
  {
    key: "commandOfArea",
    aliases: ["commandofarea", "attributecommandofarea"],
    label: "Làm chủ vòng cấm",
    group: "Thủ môn",
    gkOnly: true,
  },
];

function extractAttrFromMap(
  player: PercentilePlayerInput,
  aliases: readonly string[]
): number | null {
  const maps = [player.attrs, player.attrValues];
  for (const map of maps) {
    if (!map) continue;
    for (const [k, v] of Object.entries(map)) {
      if (typeof v !== "number" || !Number.isFinite(v)) continue;
      const norm = k.toLowerCase().replace(/[^a-z0-9]/g, "");
      if (aliases.includes(norm)) {
        return v;
      }
    }
  }
  return null;
}

const POSITION_LINE_LABELS: Readonly<Record<TacticalLine, string>> = {
  GK: "Thủ môn (GK)",
  DEF: "Hậu vệ (DEF)",
  MID: "Tiền vệ (MID)",
  ATT: "Tiền đạo (ATT)",
};

export function resolvePercentilePeers(
  target: PercentilePlayerInput,
  pool: readonly PercentilePlayerInput[]
): { peers: PercentilePlayerInput[]; poolLabel: string; line: TacticalLine } {
  const line = classifyPositionLine(target.position || "", target.isGoalkeeper);
  const sameLine = pool.filter(
    (p) => classifyPositionLine(p.position || "", p.isGoalkeeper) === line
  );

  if (sameLine.length >= 2) {
    return {
      peers: sameLine,
      poolLabel: POSITION_LINE_LABELS[line],
      line,
    };
  }

  return {
    peers: [...pool],
    poolLabel: "Toàn bộ nhóm so sánh",
    line,
  };
}

export function computePlayerPercentileProfile(
  target: PercentilePlayerInput,
  pool: readonly PercentilePlayerInput[]
): PercentileMetricBar[] {
  if (!target || !Array.isArray(pool) || pool.length === 0) return [];

  const { peers, line } = resolvePercentilePeers(target, pool);
  const isGk = line === "GK";
  const bars: PercentileMetricBar[] = [];

  const pushMetric = (
    key: string,
    label: string,
    group: string,
    higherIsBetter: boolean,
    extractor: (p: PercentilePlayerInput) => number | null,
    formatter: (v: number) => string
  ) => {
    const rawValue = extractor(target);
    if (rawValue === null || !Number.isFinite(rawValue)) return;

    const peerVals: number[] = [];
    for (const peer of peers) {
      const pv = extractor(peer);
      if (pv !== null && Number.isFinite(pv)) {
        peerVals.push(pv);
      }
    }
    if (peerVals.length === 0) return;

    const percentile = computePercentileRank(rawValue, peerVals, higherIsBetter);
    bars.push({
      key,
      label,
      rawValue,
      formattedValue: formatter(rawValue),
      percentile,
      tier: classifyPercentileTier(percentile),
      group,
    });
  };

  // 1. Core Ability & Profile Overview
  pushMetric(
    "ca",
    "Chỉ số hiện tại (CA)",
    "Tổng quan",
    true,
    (p) => (Number.isFinite(p.ca) && p.ca > 0 ? p.ca : null),
    (v) => `${Math.round(v)}`
  );
  pushMetric(
    "pa",
    "Tiềm năng (PA)",
    "Tổng quan",
    true,
    (p) => resolveEffectivePaValue(p.pa, p.ca),
    (v) => `${Math.round(v)}`
  );
  pushMetric(
    "headroom",
    "Dư địa phát triển (PA−CA)",
    "Tổng quan",
    true,
    (p) => {
      const pa = resolveEffectivePaValue(p.pa, p.ca);
      if (pa === null || !Number.isFinite(p.ca) || p.ca <= 0) return null;
      return Math.max(0, Math.round(pa - p.ca));
    },
    (v) => `+${Math.round(v)}`
  );
  pushMetric(
    "age",
    "Độ trẻ (Tuổi)",
    "Tổng quan",
    false,
    (p) => (typeof p.age === "number" && Number.isFinite(p.age) && p.age > 0 ? p.age : null),
    (v) => `${Math.round(v)} tuổi`
  );
  pushMetric(
    "wage",
    "Hiệu quả lương tuần",
    "Tổng quan",
    false,
    (p) => {
      const w = parseWageNumeric(p.wage);
      return w !== null && w > 0 ? w : null;
    },
    (v) => `${formatMoney(v)}/w`
  );

  // 2. Season Output & Derived Per-90 Stats
  const STAT_BAR_SPECS: Array<{
    metricId: string;
    label: string;
    group: string;
  }> = [
    { metricId: "goalsPer90", label: "Bàn thắng / 90'", group: "Hiệu suất thi đấu" },
    { metricId: "xgPer90", label: "xG / 90'", group: "Hiệu suất thi đấu" },
    { metricId: "assistsPer90", label: "Kiến tạo / 90'", group: "Hiệu suất thi đấu" },
    { metricId: "xaPer90", label: "xA / 90'", group: "Hiệu suất thi đấu" },
    {
      metricId: "goalInvolvementPer90",
      label: "Góp công (G+A) / 90'",
      group: "Hiệu suất thi đấu",
    },
    {
      metricId: "creativeActionsPer90",
      label: "Sáng tạo / 90'",
      group: "Hiệu suất thi đấu",
    },
    {
      metricId: "defensiveActionsPer90",
      label: "Phòng ngự / 90'",
      group: "Hiệu suất thi đấu",
    },
    {
      metricId: "passCompletionPct",
      label: "Chuyền chính xác",
      group: "Hiệu suất thi đấu",
    },
    {
      metricId: "avgRating",
      label: "Điểm trung bình",
      group: "Hiệu suất thi đấu",
    },
  ];

  for (const spec of STAT_BAR_SPECS) {
    const metricDef = getScatterMetricDef(spec.metricId);
    pushMetric(
      spec.metricId,
      spec.label,
      spec.group,
      metricDef.higherIsBetter,
      (p) => (p.stats ? metricDef.extract(p as unknown as ScatterPlayerRecord) : null),
      (v) => formatScatterMetricValue(metricDef, v)
    );
  }

  // 3. Attribute Percentiles (Outfield or GK)
  for (const attrSpec of ATTR_PERCENTILE_SPECS) {
    if (isGk && attrSpec.outfieldOnly) continue;
    if (!isGk && attrSpec.gkOnly) continue;
    pushMetric(
      `attr_${attrSpec.key}`,
      attrSpec.label,
      attrSpec.group,
      true,
      (p) => extractAttrFromMap(p, attrSpec.aliases),
      (v) => `${Math.round(v)}/20`
    );
  }

  return bars;
}
