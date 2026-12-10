import type {
  CareerChronicleStore,
  SaveChallengeItem,
  SaveDiaryEntry,
  SeasonArchiveRecord,
  SeasonArchiveTopPlayer,
  SquadPlayer,
  TrophyEntry,
} from "../types";

export const EMPTY_CHRONICLE_STORE: CareerChronicleStore = {
  seasons: [],
  trophies: [],
  diary: [],
  challenges: [],
};

export interface ChallengeTemplateMilestone {
  title: string;
  description: string;
}

export interface ChallengeTemplate {
  id: string;
  title: string;
  description: string;
  difficulty: "hard" | "legendary" | "iconic";
  milestones: ChallengeTemplateMilestone[];
}

export const CHALLENGE_TEMPLATES: readonly ChallengeTemplate[] = [
  {
    id: "youth_academy_only",
    title: "Youth Academy Only",
    description:
      "Không mua bất kỳ cầu thủ nào từ bên ngoài — xây dựng đế chế hoàn toàn bằng lò đào tạo trẻ của CLB.",
    difficulty: "legendary",
    milestones: [
      {
        title: "Youth Academy Only — Không ký hợp đồng ngoài CLB",
        description:
          "Hoàn thành ít nhất 1 mùa giải trọn vẹn chỉ sử dụng cầu thủ có sẵn và sản phẩm học viện.",
      },
      {
        title: "Đội hình 11 cầu thủ cây nhà lá vườn",
        description:
          "Ra sân trận chính thức với toàn bộ 11 vị trí đều trưởng thành từ lò đào tạo CLB.",
      },
      {
        title: "Vô địch giải đấu lớn bằng đội hình Học viện",
        description:
          "Nâng cúp VĐQG hoặc Châu lục mà không phá vỡ quy tắc không chuyển nhượng đến.",
      },
    ],
  },
  {
    id: "invincibles",
    title: "Invincibles (Bất bại cả mùa)",
    description:
      "Kết thúc toàn bộ mùa giải Vô địch Quốc gia với 0 trận thua, tái hiện kỳ tích bất bại huyền thoại.",
    difficulty: "legendary",
    milestones: [
      {
        title: "Invincibles — Bất bại lượt đi",
        description: "Không để thua trận nào suốt nửa đầu mùa giải VĐQG.",
      },
      {
        title: "Invincibles (Bất bại cả mùa)",
        description:
          "Hoàn tất toàn bộ 38 vòng (hoặc trọn mùa VĐQG) với 0 thất bại và đăng quang vô địch.",
      },
    ],
  },
  {
    id: "historic_treble",
    title: "Ăn 3 Lịch sử (Treble)",
    description:
      "Thống trị tuyệt đối trong một mùa giải: Vô địch Quốc gia, Cúp Quốc gia và Cúp Châu lục cao nhất.",
    difficulty: "legendary",
    milestones: [
      {
        title: "Vô địch Quốc gia (League Title)",
        description: "Kết thúc mùa giải ở vị trí số 1 trên bảng xếp hạng VĐQG.",
      },
      {
        title: "Vô địch Cúp Quốc gia (Domestic Cup)",
        description: "Nâng cao danh hiệu Cúp Quốc gia chính thức trong cùng mùa.",
      },
      {
        title: "Vô địch Cúp Châu lục (Continental Crown)",
        description:
          "Đăng quang Champions League / Copa Libertadores / AFC Champions League để hoàn tất cú Ăn 3.",
      },
    ],
  },
  {
    id: "pentagon_challenge",
    title: "Pentagon Challenge (5 Châu lục)",
    description:
      "Bắt đầu tay trắng không bằng cấp và chinh phục danh hiệu Cúp C1 cấp CLB ở cả 5 châu lục.",
    difficulty: "legendary",
    milestones: [
      {
        title: "Châu Phi — CAF Champions League",
        description: "Vô địch giải đấu cấp CLB danh giá nhất châu Phi.",
      },
      {
        title: "Châu Á — AFC Champions League",
        description: "Vô địch giải đấu cấp CLB danh giá nhất châu Á.",
      },
      {
        title: "Bắc Mỹ — CONCACAF Champions Cup",
        description: "Vô địch giải đấu cấp CLB danh giá nhất khu vực CONCACAF.",
      },
      {
        title: "Nam Mỹ — Copa Libertadores",
        description: "Vô địch giải đấu cấp CLB danh giá nhất Nam Mỹ.",
      },
      {
        title: "Châu Âu — UEFA Champions League",
        description: "Hoàn tất Ngũ giác Huyền thoại bằng chiếc cúp tai voi châu Âu.",
      },
    ],
  },
  {
    id: "sir_alex_ferguson",
    title: "Sir Alex Ferguson Challenge",
    description:
      "Tiếp quản đội xếp thứ 19 vào đầu tháng 11, trụ hạng rồi xây dựng triều đại 13 VĐQG & 2 Cúp C1.",
    difficulty: "iconic",
    milestones: [
      {
        title: "Giải cứu trụ hạng mùa đầu tiên",
        description:
          "Tiếp quản CLB đứng áp chót ngày 6/11 và giúp đội trụ hạng thành công.",
      },
      {
        title: "Danh hiệu lớn đầu tiên trong vòng 4 mùa",
        description: "Giành Cúp Quốc gia hoặc VĐQG trong 4 mùa giải đầu tiên.",
      },
      {
        title: "Triều đại thống trị — VĐQG & Cúp Châu lục",
        description:
          "Xây dựng nòng cốt cây nhà lá vườn và chinh phục cả VĐQG lẫn UEFA Champions League.",
      },
    ],
  },
  {
    id: "rtg_lower_to_top",
    title: "Từ hạng thấp lên Vô địch QG",
    description:
      "Road to Glory: dẫn dắt một CLB hạng thấp nhất leo hạng liên tiếp và bước lên đỉnh cao giải VĐQG.",
    difficulty: "hard",
    milestones: [
      {
        title: "Thăng hạng lần đầu tiên",
        description: "Đưa CLB rời khỏi hạng đấu thấp nhất ban đầu.",
      },
      {
        title: "Góp mặt tại hạng đấu cao nhất",
        description: "Chính thức thăng hạng lên giải VĐQG đỉnh cao của quốc gia.",
      },
      {
        title: "Từ hạng thấp lên Vô địch QG",
        description:
          "Hoàn tất câu chuyện cổ tích bằng chức vô địch giải đấu cao nhất quốc gia.",
      },
    ],
  },
];

const VALID_TROPHY_TIERS = new Set<TrophyEntry["tier"]>([
  "continental",
  "domestic_league",
  "domestic_cup",
  "super_cup",
  "international",
  "other",
]);

const VALID_DIARY_CATEGORIES = new Set<SaveDiaryEntry["category"]>([
  "milestone",
  "transfer",
  "tactics",
  "youth",
  "match",
  "note",
]);

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function roundOneDecimal(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

function formatSeasonSpan(startYear: number): string {
  const endTwoDigit = String((startYear + 1) % 100).padStart(2, "0");
  return `${startYear}/${endTwoDigit}`;
}

function parseYearMonth(raw?: string): { year: number; month: number } | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // ISO or YYYY/MM/DD: "2026-08-15", "2026/08/15", "2026-08-15T10:00:00Z"
  const isoMatch = trimmed.match(/^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    if (year >= 1900 && year <= 2999 && month >= 1 && month <= 12) {
      return { year, month };
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY: "15/08/2026"
  const dmyMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const first = Number(dmyMatch[1]);
    const second = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    if (year >= 1900 && year <= 2999) {
      // Prefer DD/MM/YYYY unless second > 12 (MM/DD/YYYY)
      const month = second <= 12 ? second : first <= 12 ? first : 0;
      if (month >= 1 && month <= 12) {
        return { year, month };
      }
    }
  }

  // Vietnamese month notation: "15 Thg 8 2026" or "20 tháng 5, 2027"
  const viMatch = trimmed.match(/(?:thg|thang|tháng)\s*(\d{1,2})\D+(\d{4})/i);
  if (viMatch) {
    const month = Number(viMatch[1]);
    const year = Number(viMatch[2]);
    if (year >= 1900 && year <= 2999 && month >= 1 && month <= 12) {
      return { year, month };
    }
  }

  // English month names: "15 Aug 2026", "August 15, 2026", "May 2027"
  const enMatch = trimmed.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b.*?\b(\d{4})\b/i
  );
  if (enMatch) {
    const month = MONTH_NAME_MAP[enMatch[1].toLowerCase()];
    const year = Number(enMatch[2]);
    if (month && year >= 1900 && year <= 2999) {
      return { year, month };
    }
  }

  // Native Date fallback
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    const year = parsed.getUTCFullYear();
    const month = parsed.getUTCMonth() + 1;
    if (year >= 1900 && year <= 2999) {
      return { year, month };
    }
  }

  return null;
}

/**
 * Derive standard European football season label (e.g. "2026/27") from an in-game date.
 * July..December belongs to `YYYY/(YY+1)`; January..June belongs to `(YYYY-1)/YY`.
 */
export function deriveSeasonLabelFromGameDate(gameDate?: string): string {
  const trimmed = (gameDate ?? "").trim();

  // If caller already passed a season label like "2026/27", normalize & preserve it
  const existingSeason = trimmed.match(/^(\d{4})\s*[/–-]\s*(\d{2}|\d{4})$/);
  if (existingSeason) {
    const startYear = Number(existingSeason[1]);
    if (startYear >= 1900 && startYear <= 2999) {
      return formatSeasonSpan(startYear);
    }
  }

  const ym = parseYearMonth(trimmed);
  if (ym) {
    const startYear = ym.month >= 7 ? ym.year : ym.year - 1;
    return formatSeasonSpan(startYear);
  }

  const now = new Date();
  const fallbackStartYear =
    now.getMonth() + 1 >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  return formatSeasonSpan(fallbackStartYear);
}

/**
 * Extract numeric start year from a season label (e.g. "2026/27" -> 2026) for sorting.
 */
export function parseSeasonStartYear(seasonLabel: string): number {
  const m = (seasonLabel ?? "").trim().match(/^(\d{4})/);
  return m ? Number(m[1]) : 0;
}

/**
 * Parse a player's weekly wage (number or formatted string like "£150,000 p/w", "150K", "€1.2M/w")
 * into a numeric weekly amount. Returns 0 when missing or invalid.
 */
export function parseWeeklyWageNumber(
  rawWeekly: string | number | undefined | null
): number {
  if (rawWeekly === undefined || rawWeekly === null) return 0;
  if (typeof rawWeekly === "number") {
    return Number.isFinite(rawWeekly) && rawWeekly > 0 ? rawWeekly : 0;
  }
  if (typeof rawWeekly !== "string") return 0;
  const trimmed = rawWeekly.trim();
  if (!trimmed || trimmed === "—" || trimmed === "-") return 0;

  const match = trimmed.match(
    /(?:^|[^\d])(-?\d[\d.,\s]*)\s*([kmb])?(?![\p{L}])/iu
  );
  if (!match) return 0;

  const rawNum = match[1].replace(/\s+/g, "").replace(/[.,]+$/, "");
  const suffix = (match[2] ?? "").toUpperCase();
  if (!rawNum || rawNum.startsWith("-")) return 0;

  let normalized = rawNum;
  const hasComma = rawNum.includes(",");
  const hasDot = rawNum.includes(".");

  if (hasComma && hasDot) {
    if (rawNum.lastIndexOf(",") > rawNum.lastIndexOf(".")) {
      normalized = rawNum.replace(/\./g, "").replace(",", ".");
    } else {
      normalized = rawNum.replace(/,/g, "");
    }
  } else if (hasComma) {
    if (/^\d{1,3}(,\d{3})+$/.test(rawNum)) {
      normalized = rawNum.replace(/,/g, "");
    } else {
      normalized = rawNum.replace(",", ".");
    }
  } else if (hasDot) {
    if (!suffix && /^\d{1,3}(\.\d{3})+$/.test(rawNum)) {
      normalized = rawNum.replace(/\./g, "");
    } else if ((rawNum.match(/\./g) ?? []).length > 1) {
      normalized = rawNum.replace(/\./g, "");
    }
  }

  const base = Number(normalized);
  if (!Number.isFinite(base) || base <= 0) return 0;

  const mult =
    suffix === "B"
      ? 1_000_000_000
      : suffix === "M"
      ? 1_000_000
      : suffix === "K"
      ? 1_000
      : 1;
  const total = base * mult;
  return Number.isFinite(total) && total > 0 ? total : 0;
}

export interface BuildSeasonArchiveParams {
  saveGuid: number;
  gameDate?: string;
  clubName: string;
  clubUid?: number;
  managerName?: string;
  squad: SquadPlayer[];
  clubBalance?: number;
  transferBudget?: number;
  leaguePosition?: string;
  notes?: string;
}

export function buildSeasonArchiveFromLiveState(
  params: BuildSeasonArchiveParams
): SeasonArchiveRecord {
  const safeSaveGuid =
    typeof params.saveGuid === "number" &&
    Number.isFinite(params.saveGuid) &&
    params.saveGuid > 0
      ? Math.trunc(params.saveGuid)
      : 0;

  const squad = Array.isArray(params.squad) ? params.squad : [];
  const seasonLabel = deriveSeasonLabelFromGameDate(params.gameDate);
  const nowIso = new Date().toISOString();
  const capturedDate =
    (params.gameDate ?? "").trim() || nowIso.slice(0, 10);

  let caSum = 0;
  let caCount = 0;
  let paSum = 0;
  let paCount = 0;
  let ageSum = 0;
  let ageCount = 0;
  let totalWeeklyWage = 0;

  for (const p of squad) {
    if (!p) continue;
    if (typeof p.ca === "number" && Number.isFinite(p.ca) && p.ca > 0) {
      caSum += p.ca;
      caCount += 1;
    }
    if (typeof p.pa === "number" && Number.isFinite(p.pa) && p.pa > 0) {
      paSum += p.pa;
      paCount += 1;
    }
    if (typeof p.age === "number" && Number.isFinite(p.age) && p.age > 0) {
      ageSum += p.age;
      ageCount += 1;
    }
    totalWeeklyWage += parseWeeklyWageNumber(p.wage);
  }

  const topPlayers: SeasonArchiveTopPlayer[] = [...squad]
    .filter((p): p is SquadPlayer => Boolean(p && typeof p.name === "string"))
    .sort((a, b) => {
      const caDiff = (Number(b.ca) || 0) - (Number(a.ca) || 0);
      if (caDiff !== 0) return caDiff;
      const paDiff = (Number(b.pa) || 0) - (Number(a.pa) || 0);
      if (paDiff !== 0) return paDiff;
      return a.name.localeCompare(b.name);
    })
    .slice(0, 5)
    .map((p) => ({
      uid: Number.isFinite(p.uid) ? Math.trunc(p.uid) : 0,
      refKey: typeof p.refKey === "string" ? p.refKey : "",
      name: p.name.trim() || "Cầu thủ",
      position: (p.position ?? "").trim() || "—",
      ...(typeof p.age === "number" && Number.isFinite(p.age) && p.age > 0
        ? { age: Math.trunc(p.age) }
        : {}),
      ca: Number.isFinite(p.ca) ? Math.round(p.ca) : 0,
      pa: Number.isFinite(p.pa) ? Math.round(p.pa) : 0,
    }));

  const cleanClubName = (params.clubName ?? "").trim() || "CLB của bạn";
  const cleanManager = (params.managerName ?? "").trim();
  const cleanPosition = (params.leaguePosition ?? "").trim();
  const cleanNotes = (params.notes ?? "").trim();
  const randSuffix = Math.random().toString(36).slice(2, 7);

  return {
    id: `season_${safeSaveGuid}_${seasonLabel.replace("/", "-")}_${Date.now()}_${randSuffix}`,
    saveGuid: safeSaveGuid,
    seasonLabel,
    capturedDate,
    capturedAt: nowIso,
    clubName: cleanClubName,
    ...(typeof params.clubUid === "number" &&
    Number.isFinite(params.clubUid) &&
    params.clubUid > 0
      ? { clubUid: Math.trunc(params.clubUid) }
      : {}),
    ...(cleanManager ? { managerName: cleanManager } : {}),
    squadCount: squad.length,
    avgCa: caCount > 0 ? roundOneDecimal(caSum / caCount) : 0,
    avgPa: paCount > 0 ? roundOneDecimal(paSum / paCount) : 0,
    avgAge: ageCount > 0 ? roundOneDecimal(ageSum / ageCount) : 0,
    totalWeeklyWage: Math.round(totalWeeklyWage),
    ...(typeof params.clubBalance === "number" &&
    Number.isFinite(params.clubBalance)
      ? { clubBalance: Math.round(params.clubBalance) }
      : {}),
    ...(typeof params.transferBudget === "number" &&
    Number.isFinite(params.transferBudget)
      ? { transferBudget: Math.round(params.transferBudget) }
      : {}),
    ...(cleanPosition ? { leaguePosition: cleanPosition } : {}),
    topPlayers,
    ...(cleanNotes ? { notes: cleanNotes } : {}),
  };
}

function asNonEmptyString(val: unknown): string {
  return typeof val === "string" ? val.trim() : "";
}

function asFiniteNumber(val: unknown): number | undefined {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  return undefined;
}

function asSafeSaveGuid(val: unknown): number {
  const n = asFiniteNumber(val);
  return n !== undefined && n > 0 ? Math.trunc(n) : 0;
}

function sanitizeTopPlayer(raw: unknown): SeasonArchiveTopPlayer | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const name = asNonEmptyString(obj.name);
  if (!name) return null;

  const uid = asFiniteNumber(obj.uid);
  const age = asFiniteNumber(obj.age);
  const ca = asFiniteNumber(obj.ca) ?? 0;
  const pa = asFiniteNumber(obj.pa) ?? 0;
  const goals = asFiniteNumber(obj.goals);
  const assists = asFiniteNumber(obj.assists);
  const avgRating = asFiniteNumber(obj.avgRating);

  return {
    uid: uid !== undefined ? Math.trunc(uid) : 0,
    refKey: asNonEmptyString(obj.refKey),
    name,
    position: asNonEmptyString(obj.position) || "—",
    ...(age !== undefined && age > 0 ? { age: Math.trunc(age) } : {}),
    ca: Math.round(ca),
    pa: Math.round(pa),
    ...(goals !== undefined && goals >= 0 ? { goals: Math.trunc(goals) } : {}),
    ...(assists !== undefined && assists >= 0
      ? { assists: Math.trunc(assists) }
      : {}),
    ...(avgRating !== undefined && avgRating > 0
      ? { avgRating: roundOneDecimal(avgRating) }
      : {}),
  };
}

function sanitizeSeasonRecord(raw: unknown): SeasonArchiveRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = asNonEmptyString(obj.id);
  const seasonLabel = asNonEmptyString(obj.seasonLabel);
  const clubName = asNonEmptyString(obj.clubName);
  if (!id || !seasonLabel || !clubName) return null;

  const clubUid = asFiniteNumber(obj.clubUid);
  const squadCount = Math.max(0, Math.trunc(asFiniteNumber(obj.squadCount) ?? 0));
  const avgCa = roundOneDecimal(Math.max(0, asFiniteNumber(obj.avgCa) ?? 0));
  const avgPa = roundOneDecimal(Math.max(0, asFiniteNumber(obj.avgPa) ?? 0));
  const avgAge = roundOneDecimal(Math.max(0, asFiniteNumber(obj.avgAge) ?? 0));
  const totalWeeklyWage = asFiniteNumber(obj.totalWeeklyWage);
  const clubBalance = asFiniteNumber(obj.clubBalance);
  const transferBudget = asFiniteNumber(obj.transferBudget);
  const managerName = asNonEmptyString(obj.managerName);
  const leaguePosition = asNonEmptyString(obj.leaguePosition);
  const notes = asNonEmptyString(obj.notes);

  const rawTop = Array.isArray(obj.topPlayers) ? obj.topPlayers : [];
  const topPlayers = rawTop
    .map(sanitizeTopPlayer)
    .filter((p): p is SeasonArchiveTopPlayer => p !== null)
    .slice(0, 10);

  return {
    id,
    saveGuid: asSafeSaveGuid(obj.saveGuid),
    seasonLabel,
    capturedDate: asNonEmptyString(obj.capturedDate),
    capturedAt: asNonEmptyString(obj.capturedAt),
    clubName,
    ...(clubUid !== undefined && clubUid > 0
      ? { clubUid: Math.trunc(clubUid) }
      : {}),
    ...(managerName ? { managerName } : {}),
    squadCount,
    avgCa,
    avgPa,
    avgAge,
    ...(totalWeeklyWage !== undefined && totalWeeklyWage >= 0
      ? { totalWeeklyWage: Math.round(totalWeeklyWage) }
      : {}),
    ...(clubBalance !== undefined ? { clubBalance: Math.round(clubBalance) } : {}),
    ...(transferBudget !== undefined
      ? { transferBudget: Math.round(transferBudget) }
      : {}),
    ...(leaguePosition ? { leaguePosition } : {}),
    topPlayers,
    ...(notes ? { notes } : {}),
  };
}

function sanitizeTrophyEntry(raw: unknown): TrophyEntry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = asNonEmptyString(obj.id);
  const competitionName = asNonEmptyString(obj.competitionName);
  if (!id || !competitionName) return null;

  const rawTier = asNonEmptyString(obj.tier) as TrophyEntry["tier"];
  const tier: TrophyEntry["tier"] = VALID_TROPHY_TIERS.has(rawTier)
    ? rawTier
    : "other";
  const seasonLabel =
    asNonEmptyString(obj.seasonLabel) || deriveSeasonLabelFromGameDate(asNonEmptyString(obj.wonDate));
  const clubName = asNonEmptyString(obj.clubName) || "CLB của bạn";
  const wonDate = asNonEmptyString(obj.wonDate);
  const notes = asNonEmptyString(obj.notes);

  return {
    id,
    saveGuid: asSafeSaveGuid(obj.saveGuid),
    seasonLabel,
    competitionName,
    clubName,
    tier,
    ...(wonDate ? { wonDate } : {}),
    ...(notes ? { notes } : {}),
  };
}

function sanitizeDiaryEntry(raw: unknown): SaveDiaryEntry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = asNonEmptyString(obj.id);
  const title = asNonEmptyString(obj.title);
  if (!id || !title) return null;

  const rawCat = asNonEmptyString(obj.category) as SaveDiaryEntry["category"];
  const category: SaveDiaryEntry["category"] = VALID_DIARY_CATEGORIES.has(rawCat)
    ? rawCat
    : "note";

  return {
    id,
    saveGuid: asSafeSaveGuid(obj.saveGuid),
    gameDate: asNonEmptyString(obj.gameDate),
    createdAt: asNonEmptyString(obj.createdAt),
    title,
    category,
    body: typeof obj.body === "string" ? obj.body.trim() : "",
  };
}

function sanitizeChallengeItem(raw: unknown): SaveChallengeItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = asNonEmptyString(obj.id);
  const title = asNonEmptyString(obj.title);
  if (!id || !title) return null;

  const completed = Boolean(obj.completed);
  const completedDate = asNonEmptyString(obj.completedDate);

  return {
    id,
    saveGuid: asSafeSaveGuid(obj.saveGuid),
    templateId: asNonEmptyString(obj.templateId) || "custom",
    title,
    description: typeof obj.description === "string" ? obj.description.trim() : "",
    completed,
    ...(completed && completedDate ? { completedDate } : {}),
  };
}

function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

/**
 * Defensive disk-hydration sanitizer for `chronicle.json`.
 * Never throws; strips malformed records and normalizes invalid enums/numbers.
 */
export function sanitizeChronicleStore(raw: unknown): CareerChronicleStore {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { seasons: [], trophies: [], diary: [], challenges: [] };
  }
  const obj = raw as Record<string, unknown>;

  const seasons = dedupeById(
    (Array.isArray(obj.seasons) ? obj.seasons : [])
      .map(sanitizeSeasonRecord)
      .filter((x): x is SeasonArchiveRecord => x !== null)
  );

  const trophies = dedupeById(
    (Array.isArray(obj.trophies) ? obj.trophies : [])
      .map(sanitizeTrophyEntry)
      .filter((x): x is TrophyEntry => x !== null)
  );

  const diary = dedupeById(
    (Array.isArray(obj.diary) ? obj.diary : [])
      .map(sanitizeDiaryEntry)
      .filter((x): x is SaveDiaryEntry => x !== null)
  );

  const challenges = dedupeById(
    (Array.isArray(obj.challenges) ? obj.challenges : [])
      .map(sanitizeChallengeItem)
      .filter((x): x is SaveChallengeItem => x !== null)
  );

  return { seasons, trophies, diary, challenges };
}

function compareDateStringsAsc(a?: string, b?: string): number {
  const sa = (a ?? "").trim();
  const sb = (b ?? "").trim();
  if (sa === sb) return 0;
  if (!sa) return -1;
  if (!sb) return 1;
  return sa.localeCompare(sb);
}

function compareSeasonsChronologically(
  a: SeasonArchiveRecord,
  b: SeasonArchiveRecord
): number {
  const yearDiff =
    parseSeasonStartYear(a.seasonLabel) - parseSeasonStartYear(b.seasonLabel);
  if (yearDiff !== 0) return yearDiff;
  const dateDiff = compareDateStringsAsc(a.capturedDate, b.capturedDate);
  if (dateDiff !== 0) return dateDiff;
  return compareDateStringsAsc(a.capturedAt, b.capturedAt);
}

function compareTrophiesChronologically(a: TrophyEntry, b: TrophyEntry): number {
  const yearDiff =
    parseSeasonStartYear(a.seasonLabel) - parseSeasonStartYear(b.seasonLabel);
  if (yearDiff !== 0) return yearDiff;
  const dateDiff = compareDateStringsAsc(a.wonDate, b.wonDate);
  if (dateDiff !== 0) return dateDiff;
  return a.competitionName.localeCompare(b.competitionName);
}

function compareDiaryChronologically(
  a: SaveDiaryEntry,
  b: SaveDiaryEntry
): number {
  const dateDiff = compareDateStringsAsc(a.gameDate, b.gameDate);
  if (dateDiff !== 0) return dateDiff;
  return compareDateStringsAsc(a.createdAt, b.createdAt);
}

/**
 * Return chronicle data strictly filtered by `saveGuid` when `saveGuid > 0`,
 * with seasons, trophies, and diary sorted chronologically (oldest -> newest).
 */
export function getChronicleForSave(
  store: CareerChronicleStore,
  saveGuid: number
): CareerChronicleStore {
  const safeStore = store ?? EMPTY_CHRONICLE_STORE;
  const filterBySave =
    typeof saveGuid === "number" && Number.isFinite(saveGuid) && saveGuid > 0;
  const targetGuid = filterBySave ? Math.trunc(saveGuid) : 0;

  const matchGuid = <T extends { saveGuid: number }>(item: T): boolean =>
    !filterBySave || item.saveGuid === targetGuid;

  return {
    seasons: [...(safeStore.seasons ?? [])]
      .filter(matchGuid)
      .sort(compareSeasonsChronologically),
    trophies: [...(safeStore.trophies ?? [])]
      .filter(matchGuid)
      .sort(compareTrophiesChronologically),
    diary: [...(safeStore.diary ?? [])]
      .filter(matchGuid)
      .sort(compareDiaryChronologically),
    challenges: [...(safeStore.challenges ?? [])].filter(matchGuid),
  };
}

export interface CareerSeasonPoint {
  id: string;
  seasonLabel: string;
  clubName: string;
  avgCa: number;
  avgPa: number;
  avgAge: number;
  clubBalance: number | null;
  leaguePosition?: string;
}

export interface CareerEvolutionMetrics {
  seasonCount: number;
  firstSeasonLabel: string | null;
  latestSeasonLabel: string | null;
  latestAvgCa: number;
  latestAvgPa: number;
  latestAvgAge: number;
  latestBalance: number | null;
  deltaCa: number;
  deltaPa: number;
  deltaAge: number;
  deltaBalance: number | null;
  peakAvgCa: number;
  peakBalance: number | null;
  seasonPoints: CareerSeasonPoint[];
  trophyCount: number;
  trophyTotalsByTier: Record<TrophyEntry["tier"], number>;
  challengesTotal: number;
  challengesCompleted: number;
  challengeCompletionPct: number;
}

/**
 * Compute multi-season evolution trends (delta CA, delta PA, delta age, delta club balance),
 * trophy totals by tier, and challenge completion progress.
 */
export function computeCareerEvolutionMetrics(
  seasons: SeasonArchiveRecord[],
  trophies: TrophyEntry[] = [],
  challenges: SaveChallengeItem[] = []
): CareerEvolutionMetrics {
  const ordered = [...(Array.isArray(seasons) ? seasons : [])].sort(
    compareSeasonsChronologically
  );

  const trophyTotalsByTier: Record<TrophyEntry["tier"], number> = {
    continental: 0,
    domestic_league: 0,
    domestic_cup: 0,
    super_cup: 0,
    international: 0,
    other: 0,
  };
  for (const t of Array.isArray(trophies) ? trophies : []) {
    if (!t) continue;
    const tier = VALID_TROPHY_TIERS.has(t.tier) ? t.tier : "other";
    trophyTotalsByTier[tier] += 1;
  }

  const safeChallenges = Array.isArray(challenges) ? challenges : [];
  const challengesTotal = safeChallenges.length;
  const challengesCompleted = safeChallenges.filter((c) => c?.completed).length;
  const challengeCompletionPct =
    challengesTotal > 0
      ? Math.round((challengesCompleted / challengesTotal) * 100)
      : 0;

  if (ordered.length === 0) {
    return {
      seasonCount: 0,
      firstSeasonLabel: null,
      latestSeasonLabel: null,
      latestAvgCa: 0,
      latestAvgPa: 0,
      latestAvgAge: 0,
      latestBalance: null,
      deltaCa: 0,
      deltaPa: 0,
      deltaAge: 0,
      deltaBalance: null,
      peakAvgCa: 0,
      peakBalance: null,
      seasonPoints: [],
      trophyCount: Array.isArray(trophies) ? trophies.length : 0,
      trophyTotalsByTier,
      challengesTotal,
      challengesCompleted,
      challengeCompletionPct,
    };
  }

  const first = ordered[0];
  const latest = ordered[ordered.length - 1];

  const balances = ordered
    .map((s) =>
      typeof s.clubBalance === "number" && Number.isFinite(s.clubBalance)
        ? s.clubBalance
        : null
    )
    .filter((b): b is number => b !== null);

  const firstBalance = balances.length > 0 ? balances[0] : null;
  const latestBalance =
    balances.length > 0 ? balances[balances.length - 1] : null;
  const deltaBalance =
    firstBalance !== null && latestBalance !== null
      ? Math.round(latestBalance - firstBalance)
      : null;

  const peakAvgCa = ordered.reduce(
    (max, s) => (s.avgCa > max ? s.avgCa : max),
    0
  );
  const peakBalance =
    balances.length > 0 ? Math.max(...balances) : null;

  const seasonPoints: CareerSeasonPoint[] = ordered.map((s) => ({
    id: s.id,
    seasonLabel: s.seasonLabel,
    clubName: s.clubName,
    avgCa: s.avgCa,
    avgPa: s.avgPa,
    avgAge: s.avgAge,
    clubBalance:
      typeof s.clubBalance === "number" && Number.isFinite(s.clubBalance)
        ? s.clubBalance
        : null,
    leaguePosition: s.leaguePosition,
  }));

  return {
    seasonCount: ordered.length,
    firstSeasonLabel: first.seasonLabel,
    latestSeasonLabel: latest.seasonLabel,
    latestAvgCa: latest.avgCa,
    latestAvgPa: latest.avgPa,
    latestAvgAge: latest.avgAge,
    latestBalance,
    deltaCa: roundOneDecimal(latest.avgCa - first.avgCa),
    deltaPa: roundOneDecimal(latest.avgPa - first.avgPa),
    deltaAge: roundOneDecimal(latest.avgAge - first.avgAge),
    deltaBalance,
    peakAvgCa: roundOneDecimal(peakAvgCa),
    peakBalance,
    seasonPoints,
    trophyCount: Array.isArray(trophies) ? trophies.length : 0,
    trophyTotalsByTier,
    challengesTotal,
    challengesCompleted,
    challengeCompletionPct,
  };
}

/**
 * Instantiate SaveChallengeItem milestones from a built-in template for a given save,
 * skipping any milestones that already exist for the same save + template + title.
 */
export function createChallengesFromTemplate(
  template: ChallengeTemplate,
  saveGuid: number,
  existing: SaveChallengeItem[] = []
): SaveChallengeItem[] {
  const safeGuid =
    typeof saveGuid === "number" && Number.isFinite(saveGuid) && saveGuid > 0
      ? Math.trunc(saveGuid)
      : 0;

  const existingKeys = new Set(
    existing
      .filter((item) => item.saveGuid === safeGuid)
      .map((item) => `${item.templateId}::${item.title.trim().toLowerCase()}`)
  );

  const ts = Date.now();
  const created: SaveChallengeItem[] = [];
  template.milestones.forEach((m, idx) => {
    const key = `${template.id}::${m.title.trim().toLowerCase()}`;
    if (existingKeys.has(key)) return;
    existingKeys.add(key);
    created.push({
      id: `chal_${safeGuid}_${template.id}_${idx}_${ts}_${Math.random()
        .toString(36)
        .slice(2, 6)}`,
      saveGuid: safeGuid,
      templateId: template.id,
      title: m.title,
      description: m.description,
      completed: false,
    });
  });

  return created;
}
