import type {
  AiAuthMode,
  AiChatMessage,
  AiCoPilotStore,
  AiProviderId,
  RamReleaseClauseHit,
  SquadPlayer,
} from "../types";
import { parseWeeklyWageNumber } from "./careerChronicle";
import { formatMoney, normalizeSearch } from "./text";

// ---------------------------------------------------------------------------
// Constants & Store Defaults
// ---------------------------------------------------------------------------

export const DEFAULT_COPILOT_STORE: AiCoPilotStore = {
  preferredProvider: "offline",
  preferredAuthMode: "offline",
  models: {},
  apiKeys: {},
  threadsBySave: {},
};

export const AI_COPILOT_SYSTEM_PROMPT = [
  "Bạn là Giám đốc Thể thao (Sporting Director) & Trợ lý Chiến thuật cao cấp của Football Manager 27.",
  "Chuyên môn cốt lõi: phân tích đội hình, chiến thuật, tuyển trạch & chuyển nhượng, tối ưu quỹ lương/FFP, quản lý hợp đồng, xoay tua thể lực và phát triển Wonderkid.",
  "Quy tắc trả lời:",
  "- Luôn trả lời bằng tiếng Việt tự nhiên, súc tích, thực chiến như một Giám đốc Thể thao chuyên nghiệp.",
  "- Trình bày có cấu trúc rõ ràng bằng tiêu đề `###`, gạch đầu dòng `-` và in đậm `**...**` cho tên cầu thủ, chỉ số quan trọng.",
  "- Dựa chặt vào dữ liệu save thực tế được cung cấp (tên cầu thủ, tuổi, CA/PA, lương, hạn hợp đồng, chấn thương, điều khoản phá vỡ). Không bịa số liệu không có trong ngữ cảnh.",
  "- Luôn kết thúc bằng mục `### Bước hành động đề xuất` gồm 2–4 hành động cụ thể làm được ngay trong FM27.",
].join("\n");

export interface AiQuickPrompt {
  id: string;
  label: string;
  category: string;
  prompt: string;
}

export const AI_QUICK_PROMPTS: AiQuickPrompt[] = [
  {
    id: "squad_audit",
    label: "Đánh giá đội hình & điểm yếu",
    category: "Đội hình",
    prompt:
      "Hãy đánh giá toàn diện đội hình hiện tại, chỉ rõ trục xương sống mạnh nhất, các vị trí đang mỏng hoặc yếu CA nhất, và đề xuất thứ tự ưu tiên nâng cấp.",
  },
  {
    id: "transfer_plan",
    label: "Kế hoạch chuyển nhượng & thanh lý",
    category: "Chuyển nhượng",
    prompt:
      "Lập kế hoạch chuyển nhượng cho kỳ tới: những vị trí cần mua ngay theo ngân sách hiện tại, danh sách cầu thủ nên thanh lý hoặc xử lý hợp đồng sắp hết hạn.",
  },
  {
    id: "wage_ffp",
    label: "Tối ưu quỹ lương & FFP",
    category: "Tài chính",
    prompt:
      "Phân tích tình hình tài chính, quỹ lương và rủi ro FFP. Chỉ ra những cầu thủ lương cao so với đóng góp CA/tuổi và cách cắt giảm quỹ lương hiệu quả.",
  },
  {
    id: "injury_rotation",
    label: "Báo cáo chấn thương & xoay tua",
    category: "Thể lực",
    prompt:
      "Tổng hợp danh sách cầu thủ chấn thương, suy giảm thể lực và đề xuất phương án xoay tua đội hình an toàn cho giai đoạn sắp tới.",
  },
  {
    id: "wonderkid_loans",
    label: "Phát triển Wonderkid & Cho mượn",
    category: "Học viện",
    prompt:
      "Đánh giá các cầu thủ trẻ & Wonderkid (U21) có dư địa PA lớn nhất: ai nên giữ đá đội 1, ai nên cho mượn lấy kinh nghiệm và lộ trình phát triển.",
  },
  {
    id: "release_clauses",
    label: "Săn điều khoản phá vỡ HĐ giá hời",
    category: "Săn hàng hời",
    prompt:
      "Phân tích các mục tiêu có điều khoản phá vỡ hợp đồng (Release Clause) giá hời nhất từ dữ liệu RAM hiện có và xếp hạng mức độ đáng kích hoạt theo ngân sách CLB.",
  },
];

export interface SaveContextInput {
  clubName: string;
  managerName?: string;
  gameDate?: string;
  currencySymbol?: string;
  squad: SquadPlayer[];
  clubBalance?: number;
  transferBudget?: number;
  wageBudget?: number;
  releaseClauses?: RamReleaseClauseHit[];
  tacticalFormation?: string;
  nextOpponentName?: string;
}

// ---------------------------------------------------------------------------
// Internal Parsing & Analysis Helpers
// ---------------------------------------------------------------------------

const MAX_COMPACT_CONTEXT_CHARS = 3450;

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

interface YearMonth {
  year: number;
  month: number;
}

function parseYearMonth(raw?: string): YearMonth | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // ISO or YYYY/MM/DD
  const iso = trimmed.match(/^(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    if (year >= 1900 && year <= 2999 && month >= 1 && month <= 12) {
      return { year, month };
    }
  }

  // DD/MM/YYYY or DD-MM-YYYY
  const dmy = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmy) {
    const first = Number(dmy[1]);
    const second = Number(dmy[2]);
    const year = Number(dmy[3]);
    if (year >= 1900 && year <= 2999) {
      const month = second <= 12 ? second : first <= 12 ? first : 0;
      if (month >= 1 && month <= 12) {
        return { year, month };
      }
    }
  }

  // Vietnamese month format: "30 Thg 6 2027" / "30 tháng 6, 2027"
  const vi = trimmed.match(/(?:thg|thang|tháng)\s*(\d{1,2})\D+(\d{4})/i);
  if (vi) {
    const month = Number(vi[1]);
    const year = Number(vi[2]);
    if (year >= 1900 && year <= 2999 && month >= 1 && month <= 12) {
      return { year, month };
    }
  }

  // English month names: "30 Jun 2027", "June 30, 2027"
  const en = trimmed.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b.*?\b(\d{4})\b/i
  );
  if (en) {
    const month = MONTH_NAME_MAP[en[1].toLowerCase()];
    const year = Number(en[2]);
    if (month && year >= 1900 && year <= 2999) {
      return { year, month };
    }
  }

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

function monthsUntilExpiry(
  expiryRaw?: string,
  gameDateRaw?: string
): number | null {
  const exp = parseYearMonth(expiryRaw);
  if (!exp) return null;
  const ref = parseYearMonth(gameDateRaw) ?? {
    year: new Date().getFullYear(),
    month: new Date().getMonth() + 1,
  };
  return (exp.year - ref.year) * 12 + (exp.month - ref.month);
}

type PositionGroupId = "GK" | "DC" | "FB" | "MID" | "WING_AM" | "ST";

interface PositionGroupMeta {
  id: PositionGroupId;
  code: string;
  label: string;
  targetDepth: number;
}

const POSITION_GROUPS: readonly PositionGroupMeta[] = [
  { id: "GK", code: "GK", label: "Thủ môn (GK)", targetDepth: 2 },
  { id: "DC", code: "DC", label: "Trung vệ (DC)", targetDepth: 4 },
  { id: "FB", code: "FB", label: "Hậu vệ biên (DL/DR/WB)", targetDepth: 3 },
  { id: "MID", code: "DM/MC", label: "Tiền vệ trung tâm (DM/MC)", targetDepth: 4 },
  {
    id: "WING_AM",
    code: "AM/W",
    label: "Tiền vệ công & Chạy cánh (AM/W)",
    targetDepth: 4,
  },
  { id: "ST", code: "ST", label: "Tiền đạo cắm (ST)", targetDepth: 2 },
];

function classifyPlayerPositions(player: SquadPlayer): PositionGroupId[] {
  const groups = new Set<PositionGroupId>();
  if (player.isGoalkeeper) {
    groups.add("GK");
  }
  const pos = (player.position ?? "").toUpperCase().trim();
  if (!pos) {
    return groups.size > 0 ? [...groups] : [];
  }

  if (/\b(GK|TM)\b/.test(pos)) groups.add("GK");
  if (/\bST\b|STRIKER|TIỀN ĐẠO|TIEN DAO|\bTĐ\b/.test(pos)) groups.add("ST");

  // Wingers / Attacking Midfielders
  if (/\bAM\b|\bAML\b|\bAMR\b|\bAMC\b|\bML\b|\bMR\b|M\s*\([^)]*[LR][^)]*\)/.test(pos)) {
    groups.add("WING_AM");
  }

  // Central / Defensive Midfielders
  if (/\bDM\b|\bMC\b|M\s*\([^)]*C[^)]*\)|\bCM\b|\bTV\b/.test(pos)) {
    groups.add("MID");
  }

  // Defenders & Wingbacks
  if (/\bWB\b|\bWBL\b|\bWBR\b|\bDL\b|\bDR\b|D(?:\/WB)?\s*\([^)]*[LR][^)]*\)/.test(pos)) {
    groups.add("FB");
  }
  if (/\bDC\b|\bCB\b|D(?:\/WB)?\s*\([^)]*C[^)]*\)/.test(pos)) {
    groups.add("DC");
  }

  // Fallback for generic labels like "D" or "M" or "HV"
  if (groups.size === 0) {
    if (/\bD\b|\bHV\b/.test(pos)) groups.add("DC");
    else if (/\bM\b/.test(pos)) groups.add("MID");
    else if (/\bF\b|\bFW\b/.test(pos)) groups.add("ST");
  }

  return [...groups];
}

function normalizeConditionPct(raw?: number): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
  if (raw > 100) {
    return Math.max(0, Math.min(100, Math.round(raw / 100)));
  }
  return Math.max(0, Math.min(100, Math.round(raw)));
}

function isPlayerInjured(p: SquadPlayer): boolean {
  return Boolean(p.isInjured) || Boolean(p.injuryText && p.injuryText.trim().length > 0);
}

function isPlayerFatigued(p: SquadPlayer): boolean {
  const cond = normalizeConditionPct(p.condition);
  if (cond !== null && cond <= 82) return true;
  if (typeof p.fatigue === "number" && Number.isFinite(p.fatigue) && p.fatigue >= 450) {
    return true;
  }
  return false;
}

interface PositionAudit {
  meta: PositionGroupMeta;
  players: SquadPlayer[];
  count: number;
  avgCa: number;
  topAvgCa: number;
  deficitScore: number;
}

interface AnalyzedSquad {
  squad: SquadPlayer[];
  count: number;
  avgAge: number;
  avgCa: number;
  avgPa: number;
  totalWeeklyWage: number;
  topByCa: SquadPlayer[];
  wonderkids: Array<SquadPlayer & { headroom: number }>;
  injured: SquadPlayer[];
  fatigued: SquadPlayer[];
  suspended: SquadPlayer[];
  expiring: Array<{ player: SquadPlayer; monthsLeft: number }>;
  topEarners: Array<{ player: SquadPlayer; weeklyWage: number }>;
  overpaidCandidates: Array<{
    player: SquadPlayer;
    weeklyWage: number;
    reason: string;
  }>;
  positionAudits: PositionAudit[];
  weakestPositions: PositionAudit[];
  sortedClauses: RamReleaseClauseHit[];
}

function analyzeSaveData(input: SaveContextInput): AnalyzedSquad {
  const squad = Array.isArray(input.squad) ? input.squad : [];
  const count = squad.length;

  let ageSum = 0;
  let ageCount = 0;
  let caSum = 0;
  let caCount = 0;
  let paSum = 0;
  let paCount = 0;
  let totalWeeklyWage = 0;

  const injured: SquadPlayer[] = [];
  const fatigued: SquadPlayer[] = [];
  const suspended: SquadPlayer[] = [];
  const expiring: Array<{ player: SquadPlayer; monthsLeft: number }> = [];
  const wageList: Array<{ player: SquadPlayer; weeklyWage: number }> = [];

  for (const p of squad) {
    if (typeof p.age === "number" && Number.isFinite(p.age) && p.age > 0) {
      ageSum += p.age;
      ageCount += 1;
    }
    if (typeof p.ca === "number" && Number.isFinite(p.ca) && p.ca > 0) {
      caSum += p.ca;
      caCount += 1;
    }
    if (typeof p.pa === "number" && Number.isFinite(p.pa) && p.pa > 0) {
      paSum += p.pa;
      paCount += 1;
    }

    const w = parseWeeklyWageNumber(p.wage);
    if (w > 0) {
      totalWeeklyWage += w;
      wageList.push({ player: p, weeklyWage: w });
    }

    if (isPlayerInjured(p)) {
      injured.push(p);
    }
    if (isPlayerFatigued(p)) {
      fatigued.push(p);
    }
    if (typeof p.suspensions === "number" && p.suspensions > 0) {
      suspended.push(p);
    }

    const mLeft = monthsUntilExpiry(p.contractExpiry, input.gameDate);
    if (mLeft !== null && mLeft <= 12) {
      expiring.push({ player: p, monthsLeft: mLeft });
    }
  }

  const avgAge = ageCount > 0 ? Math.round((ageSum / ageCount) * 10) / 10 : 0;
  const avgCa = caCount > 0 ? Math.round((caSum / caCount) * 10) / 10 : 0;
  const avgPa = paCount > 0 ? Math.round((paSum / paCount) * 10) / 10 : 0;

  const topByCa = [...squad].sort((a, b) => {
    const caDiff = (b.ca || 0) - (a.ca || 0);
    if (caDiff !== 0) return caDiff;
    return (b.pa || 0) - (a.pa || 0);
  });

  const wonderkids = squad
    .filter(
      (p) =>
        typeof p.age === "number" &&
        Number.isFinite(p.age) &&
        p.age > 0 &&
        p.age <= 21
    )
    .map((p) => ({
      ...p,
      headroom: Math.max(0, (p.pa || 0) - (p.ca || 0)),
    }))
    .sort((a, b) => {
      const hDiff = b.headroom - a.headroom;
      if (hDiff !== 0) return hDiff;
      const paDiff = (b.pa || 0) - (a.pa || 0);
      if (paDiff !== 0) return paDiff;
      return (b.ca || 0) - (a.ca || 0);
    });

  expiring.sort((a, b) => {
    if (a.monthsLeft !== b.monthsLeft) return a.monthsLeft - b.monthsLeft;
    return (b.player.ca || 0) - (a.player.ca || 0);
  });

  const topEarners = [...wageList].sort((a, b) => b.weeklyWage - a.weeklyWage);
  const avgWeeklyWage =
    wageList.length > 0 ? totalWeeklyWage / wageList.length : 0;

  // Overpaid / sale candidates: aging or below-average CA earning high wages.
  // Protect elite superstars (CA >= 165 or CA >= avgCa + 14 under age 35) from clearout suggestions.
  const overpaidCandidates = topEarners
    .filter(({ player, weeklyWage }) => {
      const age = player.age ?? 25;
      const ca = player.ca || 0;
      const isEliteStar =
        age < 35 && (ca >= 165 || (avgCa > 0 && ca >= avgCa + 14));
      if (isEliteStar) return false;
      const highWage = avgWeeklyWage > 0 && weeklyWage >= avgWeeklyWage * 1.1;
      const belowAvgCa = avgCa > 0 && ca < avgCa - 4;
      const agingDecline = age >= 30 && ca <= avgCa + 4;
      return (
        (highWage && belowAvgCa) ||
        (highWage && agingDecline) ||
        (age >= 31 && ca <= avgCa + 6 && weeklyWage > 0)
      );
    })
    .map(({ player, weeklyWage }) => {
      const age = player.age ?? 0;
      const ca = player.ca || 0;
      const reasons: string[] = [];
      if (age >= 30) reasons.push(`${age} tuổi`);
      if (avgCa > 0 && ca < avgCa - 4) reasons.push(`CA ${ca} dưới TB đội (${avgCa})`);
      if (avgWeeklyWage > 0 && weeklyWage >= avgWeeklyWage * 1.25) {
        reasons.push("lương vượt trội mức TB");
      }
      if (reasons.length === 0) reasons.push("hiệu suất lương/CA chưa tối ưu");
      return {
        player,
        weeklyWage,
        reason: reasons.join(", "),
      };
    });

  // Position depth & CA strength audit
  const byGroup = new Map<PositionGroupId, SquadPlayer[]>();
  for (const meta of POSITION_GROUPS) {
    byGroup.set(meta.id, []);
  }
  for (const p of squad) {
    const groups = classifyPlayerPositions(p);
    for (const g of groups) {
      byGroup.get(g)?.push(p);
    }
  }

  const positionAudits: PositionAudit[] = POSITION_GROUPS.map((meta) => {
    const list = [...(byGroup.get(meta.id) ?? [])].sort(
      (a, b) => (b.ca || 0) - (a.ca || 0)
    );
    const groupAvgCa =
      list.length > 0
        ? Math.round(
            (list.reduce((s, p) => s + (p.ca || 0), 0) / list.length) * 10
          ) / 10
        : 0;
    const topSlice = list.slice(0, Math.min(2, list.length));
    const topAvgCa =
      topSlice.length > 0
        ? Math.round(
            (topSlice.reduce((s, p) => s + (p.ca || 0), 0) / topSlice.length) *
              10
          ) / 10
        : 0;
    const depthGap = Math.max(0, meta.targetDepth - list.length);
    const caGap = list.length === 0 ? 45 : Math.max(0, avgCa - topAvgCa);
    const deficitScore = depthGap * 18 + caGap;
    return {
      meta,
      players: list,
      count: list.length,
      avgCa: groupAvgCa,
      topAvgCa,
      deficitScore,
    };
  });

  const weakestPositions =
    count > 0
      ? [...positionAudits].sort((a, b) => b.deficitScore - a.deficitScore)
      : [];

  const sortedClauses = Array.isArray(input.releaseClauses)
    ? [...input.releaseClauses]
        .filter((c) => c && typeof c.name === "string" && c.name.trim())
        .sort((a, b) => {
          // Value score: higher PA & headroom, lower release fee
          const feeA = Math.max(100_000, a.releaseFee || 0);
          const feeB = Math.max(100_000, b.releaseFee || 0);
          const scoreA = (a.pa || 0) * 1.4 + (a.headroom || 0) * 0.8 - Math.log10(feeA) * 12;
          const scoreB = (b.pa || 0) * 1.4 + (b.headroom || 0) * 0.8 - Math.log10(feeB) * 12;
          if (Math.abs(scoreB - scoreA) > 0.01) return scoreB - scoreA;
          return feeA - feeB;
        })
    : [];

  return {
    squad,
    count,
    avgAge,
    avgCa,
    avgPa,
    totalWeeklyWage,
    topByCa,
    wonderkids,
    injured,
    fatigued,
    suspended,
    expiring,
    topEarners,
    overpaidCandidates,
    positionAudits,
    weakestPositions,
    sortedClauses,
  };
}

function formatWageShort(
  wage: string | number | undefined,
  currencySymbol: string
): string {
  const num = parseWeeklyWageNumber(wage);
  if (num > 0) return `${formatMoney(num, currencySymbol)}/w`;
  if (typeof wage === "string" && wage.trim()) return wage.trim();
  return "—";
}

function formatPositionShort(raw: string | undefined, maxLen = 22): string {
  const clean = (raw || "").trim().replace(/\s+/g, " ");
  if (!clean) return "?";
  if (clean.length <= maxLen) return clean;
  const parts = clean
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length > 1) {
    let acc = parts[0];
    for (let i = 1; i < parts.length; i++) {
      const candidate = `${acc}, ${parts[i]}`;
      if (candidate.length <= maxLen) {
        acc = candidate;
      } else {
        break;
      }
    }
    if (acc.length <= maxLen) return acc;
  }
  let cut = clean.slice(0, maxLen).trim();
  const openIdx = cut.lastIndexOf("(");
  const closeIdx = cut.lastIndexOf(")");
  if (openIdx > closeIdx) {
    cut = cut.slice(0, openIdx).replace(/[,/\s]+$/, "");
  }
  return cut || clean.slice(0, maxLen);
}

function clampContextLength(lines: string[], maxChars: number): string {
  const joined = lines.join("\n").trim();
  if (joined.length <= maxChars) return joined;

  // Drop lines from the end until under limit, then hard-slice if a single line is oversized
  const out: string[] = [];
  let len = 0;
  const suffix = "\n...(đã rút gọn cho vừa ngữ cảnh)";
  const budget = maxChars - suffix.length;

  for (const line of lines) {
    const nextLen = len + (out.length > 0 ? 1 : 0) + line.length;
    if (nextLen > budget) {
      break;
    }
    out.push(line);
    len = nextLen;
  }

  if (out.length === 0) {
    return `${joined.slice(0, Math.max(0, budget))}${suffix}`;
  }
  return `${out.join("\n")}${suffix}`;
}

// ---------------------------------------------------------------------------
// Public API: buildCompactSaveContext
// ---------------------------------------------------------------------------

export function buildCompactSaveContext(input: SaveContextInput): string {
  const currency = input.currencySymbol || "£";
  const club = (input.clubName || "").trim() || "CLB chưa rõ";
  const analysis = analyzeSaveData(input);
  const lines: string[] = [];

  // 1. Club / Manager / Meta
  const headerParts = [`CLB: ${club}`];
  if (input.managerName?.trim()) headerParts.push(`HLV: ${input.managerName.trim()}`);
  if (input.gameDate?.trim()) headerParts.push(`Ngày: ${input.gameDate.trim()}`);
  if (input.tacticalFormation?.trim()) {
    headerParts.push(`Sơ đồ: ${input.tacticalFormation.trim()}`);
  }
  if (input.nextOpponentName?.trim()) {
    headerParts.push(`Đối thủ tới: ${input.nextOpponentName.trim()}`);
  }
  lines.push(`[SAVE FM27] ${headerParts.join(" | ")}`);

  // 2. Finances
  const finParts: string[] = [];
  if (typeof input.clubBalance === "number" && Number.isFinite(input.clubBalance)) {
    finParts.push(`Số dư: ${formatMoney(input.clubBalance, currency)}`);
  }
  if (
    typeof input.transferBudget === "number" &&
    Number.isFinite(input.transferBudget)
  ) {
    finParts.push(`Ngân sách CN: ${formatMoney(input.transferBudget, currency)}`);
  }
  if (typeof input.wageBudget === "number" && Number.isFinite(input.wageBudget)) {
    finParts.push(`Quỹ lương: ${formatMoney(input.wageBudget, currency)}/w`);
  }
  if (analysis.totalWeeklyWage > 0) {
    const util =
      typeof input.wageBudget === "number" && input.wageBudget > 0
        ? ` (${Math.round((analysis.totalWeeklyWage / input.wageBudget) * 100)}% quỹ)`
        : "";
    finParts.push(
      `Tổng lương đội: ${formatMoney(analysis.totalWeeklyWage, currency)}/w${util}`
    );
  }
  if (finParts.length > 0) {
    lines.push(`[TÀI CHÍNH] ${finParts.join(" | ")}`);
  }

  // 3. Squad Overview
  if (analysis.count === 0) {
    lines.push("[ĐỘI HÌNH] Chưa có dữ liệu cầu thủ (chưa kết nối FM27 hoặc đội trống).");
  } else {
    lines.push(
      `[ĐỘI HÌNH] ${analysis.count} cầu thủ | Tuổi TB: ${analysis.avgAge} | CA TB: ${analysis.avgCa} | PA TB: ${analysis.avgPa} | Chấn thương: ${analysis.injured.length} | Hết HĐ <=12t: ${analysis.expiring.length}`
    );

    // Top 8 players by CA
    lines.push("[TOP 8 TRỤ CỘT THEO CA]");
    for (const p of analysis.topByCa.slice(0, 8)) {
      const name = (p.name || "Unknown").slice(0, 32);
      const pos = formatPositionShort(p.position, 22);
      const ageTxt = p.age ? `${p.age}t` : "?t";
      const wageTxt = formatWageShort(p.wage, currency);
      const expTxt = p.contractExpiry ? `, HĐ:${p.contractExpiry}` : "";
      const injTxt = isPlayerInjured(p)
        ? `, CT:${(p.injuryText || "Chấn thương").slice(0, 22)}`
        : "";
      lines.push(
        `- ${name} (${pos}, ${ageTxt}) CA ${p.ca}/PA ${p.pa}, ${wageTxt}${expTxt}${injTxt}`
      );
    }

    // Top 5 Wonderkids (<= 21 sorted by PA headroom)
    if (analysis.wonderkids.length > 0) {
      lines.push("[TOP 5 WONDERKID <=21T]");
      for (const w of analysis.wonderkids.slice(0, 5)) {
        const name = (w.name || "Unknown").slice(0, 30);
        const pos = formatPositionShort(w.position, 20);
        lines.push(
          `- ${name} (${pos}, ${w.age}t) CA ${w.ca}→PA ${w.pa} (+${w.headroom})`
        );
      }
    }

    // Weakest positions
    const weakList = analysis.weakestPositions.slice(0, 3);
    if (weakList.length > 0) {
      const weakSummary = weakList
        .map(
          (w) =>
            `${w.meta.code}: ${w.count} người (mục tiêu ${w.meta.targetDepth}, CA TB ${w.avgCa})`
        )
        .join(" | ");
      lines.push(`[VỊ TRÍ MỎNG/YẾU] ${weakSummary}`);
    }

    // Injured & Expiring quick lists
    if (analysis.injured.length > 0) {
      const injNames = analysis.injured
        .slice(0, 5)
        .map(
          (p) =>
            `${p.name.slice(0, 24)} (${(p.injuryText || "Chấn thương").slice(0, 24)})`
        )
        .join("; ");
      lines.push(`[CHẤN THƯƠNG] ${injNames}`);
    }

    if (analysis.expiring.length > 0) {
      const expNames = analysis.expiring
        .slice(0, 5)
        .map(
          ({ player, monthsLeft }) =>
            `${player.name.slice(0, 24)} (CA ${player.ca}, còn ~${Math.max(0, monthsLeft)}t, ${player.contractExpiry})`
        )
        .join("; ");
      lines.push(`[HẾT HẠN HĐ <=12T] ${expNames}`);
    }
  }

  // 4. Top 5 Release Clause Gems
  if (analysis.sortedClauses.length > 0) {
    lines.push("[TOP 5 ĐIỀU KHOẢN PHÁ VỠ HĐ (RAM)]");
    for (const rc of analysis.sortedClauses.slice(0, 5)) {
      const name = (rc.name || "Unknown").slice(0, 28);
      const rcClub = (rc.clubName || "CLB?").slice(0, 22);
      lines.push(
        `- ${name} (${rcClub}, ${rc.age}t) CA ${rc.ca}/PA ${rc.pa} (+${rc.headroom}), Phí: ${formatMoney(rc.releaseFee, currency)}, Lương: ${formatMoney(rc.weeklyWage, currency)}/w`
      );
    }
  }

  return clampContextLength(lines, MAX_COMPACT_CONTEXT_CHARS);
}

// ---------------------------------------------------------------------------
// Public API: runOfflineSportingDirector (0ms Deterministic Engine)
// ---------------------------------------------------------------------------

type OfflineIntent =
  | "release_clause"
  | "injury_rotation"
  | "wonderkid_youth"
  | "wage_ffp"
  | "transfer_plan"
  | "tactics_squad"
  | "overview";

function detectOfflineIntent(question: string): OfflineIntent {
  const q = normalizeSearch(question);
  if (!q) return "overview";

  if (
    /(pha vo|release clause|dieu khoan|min fee|gia hoi|bargain|san hang)/.test(q)
  ) {
    return "release_clause";
  }
  if (
    /(chan thuong|the luc|xoay tua|rotation|injur|fatigu|fitness|dinh chi|met moi)/.test(
      q
    )
  ) {
    return "injury_rotation";
  }
  if (
    /(wonderkid|cau thu tre|u21|u19|hoc vien|cho muon|loan|phat trien|youth|newgen|tiem nang)/.test(
      q
    )
  ) {
    return "wonderkid_youth";
  }
  if (
    /(luong|ffp|tai chinh|quy luong|wage|financ|balance|ngan sach luong|cat giam)/.test(
      q
    )
  ) {
    return "wage_ffp";
  }
  if (
    /(chuyen nhuong|mua sam|thanh ly|transfer|recruit|deadwood|gia han|hop dong|contract|ban ai|mua ai)/.test(
      q
    )
  ) {
    return "transfer_plan";
  }
  if (
    /(chien thuat|doi hinh|diem yeu|so do|tactic|formation|squad|audit|danh gia|vi tri|doi thu)/.test(
      q
    )
  ) {
    return "tactics_squad";
  }
  return "overview";
}

export function runOfflineSportingDirector(
  question: string,
  input: SaveContextInput
): string {
  const currency = input.currencySymbol || "£";
  const club = (input.clubName || "").trim() || "CLB của bạn";
  const intent = detectOfflineIntent(question);
  const a = analyzeSaveData(input);

  // Release clause analysis works even if squad hasn't been loaded yet
  if (intent === "release_clause") {
    const out: string[] = [];
    out.push(`### Săn Điều Khoản Phá Vỡ Hợp Đồng — ${club}`);
    if (a.sortedClauses.length === 0) {
      out.push(
        "- Hiện chưa có dữ liệu **Điều khoản phá vỡ HĐ (RAM Release Clauses)** được nạp vào Co-Pilot."
      );
      out.push(
        "- Hãy mở tab **Săn Hàng Hời / Bargains** để quét RAM Release Clauses trước, dữ liệu sẽ tự đồng bộ sang AI Co-Pilot."
      );
      out.push("");
      out.push("### Bước hành động đề xuất");
      out.push(
        "- Quét danh sách Release Clause từ RAM theo ngưỡng PA >= 150 và phí phá vỡ phù hợp ngân sách."
      );
      if (typeof input.transferBudget === "number") {
        out.push(
          `- Ngân sách chuyển nhượng khả dụng hiện tại: **${formatMoney(input.transferBudget, currency)}** — lọc các mục tiêu có phí phá vỡ dưới mức này.`
        );
      }
      return out.join("\n");
    }

    const budget =
      typeof input.transferBudget === "number" && Number.isFinite(input.transferBudget)
        ? input.transferBudget
        : null;
    const affordable =
      budget !== null
        ? a.sortedClauses.filter((c) => c.releaseFee <= budget)
        : a.sortedClauses;

    out.push(
      `- Đã phân tích **${a.sortedClauses.length} mục tiêu Release Clause** từ RAM${
        budget !== null
          ? ` (Ngân sách CN hiện tại: **${formatMoney(budget, currency)}**, đủ sức kích hoạt **${affordable.length}** thương vụ).`
          : "."
      }`
    );
    out.push("");
    out.push("### Top Mục Tiêu Giá Hời Đáng Kích Hoạt");
    for (const rc of a.sortedClauses.slice(0, 6)) {
      const canAfford =
        budget === null
          ? ""
          : rc.releaseFee <= budget
          ? " · **Trong ngân sách**"
          : " · Cần bán bớt/trả góp";
      out.push(
        `- **${rc.name}** (${rc.clubName}, ${rc.age}t) — CA **${rc.ca}** / PA **${rc.pa}** (+${rc.headroom}), Phí phá vỡ: **${formatMoney(rc.releaseFee, currency)}**, Lương: ${formatMoney(rc.weeklyWage, currency)}/w${canAfford}`
      );
    }
    out.push("");
    out.push("### Bước hành động đề xuất");
    const topPick = affordable[0] ?? a.sortedClauses[0];
    out.push(
      `- Ưu tiên kích hoạt ngay **${topPick.name}** (${formatMoney(topPick.releaseFee, currency)}, PA ${topPick.pa}) trước khi CLB chủ quản gia hạn xóa điều khoản.`
    );
    if (a.weakestPositions[0]) {
      out.push(
        `- Đối chiếu vị trí thi đấu với khu vực đang mỏng nhất của đội là **${a.weakestPositions[0].meta.label}** (${a.weakestPositions[0].count} người).`
      );
    }
    out.push(
      "- Kiểm tra thêm chỉ số ẩn Professionalism & Consistency trước khi chốt hợp đồng chính thức."
    );
    return out.join("\n");
  }

  // Empty squad guard for all squad-dependent intents
  if (a.count === 0) {
    const out: string[] = [
      `### Chưa Có Dữ Liệu Đội Hình Trực Tiếp — ${club}`,
      "- Co-Pilot hiện chưa nhận được danh sách cầu thủ từ save FM27 (đội hình đang trống hoặc chưa kết nối Bridge).",
    ];
    if (
      typeof input.clubBalance === "number" ||
      typeof input.transferBudget === "number"
    ) {
      out.push(
        `- Dữ liệu tài chính ghi nhận: Số dư **${formatMoney(input.clubBalance, currency)}** · Ngân sách CN **${formatMoney(input.transferBudget, currency)}** · Quỹ lương **${formatMoney(input.wageBudget, currency)}/w**.`
      );
    }
    out.push("");
    out.push("### Bước hành động đề xuất");
    out.push("- Mở FM27, nạp file save và đảm bảo FM27 Studio đã kết nối xanh.");
    out.push(
      "- Chuyển qua tab **Đội hình** hoặc chờ đồng bộ tự động, sau đó bấm lại câu hỏi để nhận phân tích chi tiết theo từng cầu thủ."
    );
    return out.join("\n");
  }

  // Intent: Squad Audit & Tactics
  if (intent === "tactics_squad") {
    const out: string[] = [];
    out.push(`### Đánh Giá Đội Hình & Điểm Yếu — ${club}`);
    out.push(
      `- Quy mô: **${a.count} cầu thủ** · Tuổi TB: **${a.avgAge}** · CA TB: **${a.avgCa}** · PA TB: **${a.avgPa}**${
        input.tacticalFormation ? ` · Sơ đồ: **${input.tacticalFormation}**` : ""
      }${input.nextOpponentName ? ` · Trận tới gặp **${input.nextOpponentName}**` : ""}.`
    );

    out.push("");
    out.push("### Trục Xương Sống Mạnh Nhất (Top CA)");
    for (const p of a.topByCa.slice(0, 5)) {
      out.push(
        `- **${p.name}** (${p.position || "?"}, ${p.age ?? "?"}t) — CA **${p.ca}** / PA **${p.pa}** · Lương ${formatWageShort(p.wage, currency)}`
      );
    }

    out.push("");
    out.push("### Vị Trí Đang Mỏng & Yếu Nhất");
    for (const w of a.weakestPositions.slice(0, 3)) {
      const gap = Math.max(0, w.meta.targetDepth - w.count);
      const status =
        w.count === 0
          ? "**Trống hoàn toàn — khẩn cấp**"
          : gap > 0
          ? `thiếu ${gap} phương án dự phòng`
          : `CA trung bình (${w.avgCa}) thấp hơn mặt bằng đội (${a.avgCa})`;
      out.push(
        `- **${w.meta.label}**: hiện có **${w.count}** cầu thủ (CA TB **${w.avgCa}**, Top-2 CA **${w.topAvgCa}**) — ${status}.`
      );
    }

    out.push("");
    out.push("### Bước hành động đề xuất");
    if (a.weakestPositions[0]) {
      out.push(
        `- Ưu tiên bổ sung ít nhất 1 cầu thủ chất lượng cho tuyến **${a.weakestPositions[0].meta.label}** (mục tiêu CA >= **${Math.round(a.avgCa + 5)}**).`
      );
    }
    if (a.wonderkids[0]) {
      out.push(
        `- Xây dựng kế hoạch xoay tua tích hợp **${a.wonderkids[0].name}** (${a.wonderkids[0].age}t, CA ${a.wonderkids[0].ca}/PA ${a.wonderkids[0].pa}) quanh nhóm trụ cột.`
      );
    }
    if (a.injured.length > 0) {
      out.push(
        `- Lưu ý đang có **${a.injured.length} ca chấn thương** (${a.injured.slice(0, 2).map((p) => p.name).join(", ")}) — điều chỉnh cường độ pressing khi thi đấu dày.`
      );
    }
    return out.join("\n");
  }

  // Intent: Transfer & Clearout Plan
  if (intent === "transfer_plan") {
    const out: string[] = [];
    out.push(`### Kế Hoạch Chuyển Nhượng & Thanh Lý — ${club}`);
    out.push(
      `- Ngân sách CN: **${formatMoney(input.transferBudget, currency)}** · Số dư: **${formatMoney(input.clubBalance, currency)}** · Quỹ lương: **${formatMoney(input.wageBudget, currency)}/w** (đang chi **${formatMoney(a.totalWeeklyWage, currency)}/w**).`
    );

    out.push("");
    out.push("### Ưu Tiên Mua Sắm Theo Điểm Yếu");
    for (const w of a.weakestPositions.slice(0, 3)) {
      out.push(
        `- **${w.meta.label}**: ${w.count} cầu thủ (mục tiêu ${w.meta.targetDepth}), CA TB **${w.avgCa}** — cần bổ sung cầu thủ CA >= **${Math.max(115, Math.round(a.avgCa + 4))}**.`
      );
    }

    out.push("");
    out.push("### Hợp Đồng Sắp Hết Hạn (<= 12 Tháng)");
    if (a.expiring.length === 0) {
      out.push("- Không phát hiện cầu thủ nào sắp hết hạn hợp đồng trong 12 tháng tới.");
    } else {
      for (const { player, monthsLeft } of a.expiring.slice(0, 6)) {
        const verdict =
          (player.ca || 0) >= a.avgCa
            ? "**Gia hạn gấp** để tránh mất trắng"
            : "**Cân nhắc bán ngay** để thu hồi phí";
        out.push(
          `- **${player.name}** (${player.position || "?"}, ${player.age ?? "?"}t, CA ${player.ca}/PA ${player.pa}) — hết hạn **${player.contractExpiry}** (~${Math.max(0, monthsLeft)} tháng): ${verdict}.`
        );
      }
    }

    out.push("");
    out.push("### Ứng Viên Thanh Lý / Tối Ưu Đội Hình");
    if (a.overpaidCandidates.length === 0) {
      out.push("- Chưa thấy cầu thủ nào mất cân đối nghiêm trọng giữa tuổi/CA và mức lương.");
    } else {
      for (const c of a.overpaidCandidates.slice(0, 5)) {
        out.push(
          `- **${c.player.name}** (${c.player.position || "?"}, CA ${c.player.ca}) — Lương **${formatMoney(c.weeklyWage, currency)}/w** (${c.reason}).`
        );
      }
    }

    out.push("");
    out.push("### Bước hành động đề xuất");
    if (a.expiring[0]) {
      out.push(
        `- Xử lý ngay trường hợp **${a.expiring[0].player.name}** (${a.expiring[0].player.contractExpiry}) trước kỳ chuyển nhượng mở cửa.`
      );
    }
    if (a.overpaidCandidates[0]) {
      out.push(
        `- Đặt **${a.overpaidCandidates[0].player.name}** lên danh sách rao bán (Offer via TransferRoom) để giải phóng **${formatMoney(a.overpaidCandidates[0].weeklyWage, currency)}/w**.`
      );
    }
    if (a.sortedClauses[0]) {
      out.push(
        `- Theo dõi hàng hời Release Clause **${a.sortedClauses[0].name}** (${formatMoney(a.sortedClauses[0].releaseFee, currency)}, PA ${a.sortedClauses[0].pa}).`
      );
    }
    return out.join("\n");
  }

  // Intent: Wage & FFP Optimization
  if (intent === "wage_ffp") {
    const out: string[] = [];
    const wageBudget =
      typeof input.wageBudget === "number" && input.wageBudget > 0
        ? input.wageBudget
        : null;
    const utilPct =
      wageBudget !== null
        ? Math.round((a.totalWeeklyWage / wageBudget) * 100)
        : null;

    out.push(`### Báo Cáo Quỹ Lương & An Toàn FFP — ${club}`);
    out.push(
      `- Số dư CLB: **${formatMoney(input.clubBalance, currency)}** · Ngân sách CN: **${formatMoney(input.transferBudget, currency)}**.`
    );
    out.push(
      `- Tổng lương đội hình: **${formatMoney(a.totalWeeklyWage, currency)}/w** (~**${formatMoney(a.totalWeeklyWage * 52, currency)}/năm**)${
        wageBudget !== null
          ? ` / Quỹ lương **${formatMoney(wageBudget, currency)}/w** (**${utilPct}%** sử dụng).`
          : "."
      }`
    );

    if (utilPct !== null) {
      if (utilPct > 100) {
        out.push(
          `- **Cảnh báo FFP đỏ**: Đang vượt quỹ lương **${formatMoney(a.totalWeeklyWage - wageBudget!, currency)}/w** — cần cắt giảm hoặc chuyển dịch ngân sách CN sang quỹ lương ngay.`
        );
      } else if (utilPct >= 90) {
        out.push(
          `- **Cảnh báo vàng**: Đã dùng **${utilPct}%** quỹ lương, dư địa còn rất hẹp (**${formatMoney(wageBudget! - a.totalWeeklyWage, currency)}/w**).`
        );
      } else {
        out.push(
          `- Quỹ lương đang ở mức lành mạnh, còn dư **${formatMoney(wageBudget! - a.totalWeeklyWage, currency)}/w** để gia hạn hoặc ký tân binh.`
        );
      }
    }

    out.push("");
    out.push("### Top Hưởng Lương Cao Nhất");
    if (a.topEarners.length === 0) {
      out.push("- Chưa có dữ liệu mức lương tuần chi tiết từ các cầu thủ.");
    } else {
      for (const { player, weeklyWage } of a.topEarners.slice(0, 5)) {
        const share =
          a.totalWeeklyWage > 0
            ? Math.round((weeklyWage / a.totalWeeklyWage) * 100)
            : 0;
        out.push(
          `- **${player.name}** (${player.position || "?"}, ${player.age ?? "?"}t, CA ${player.ca}) — **${formatMoney(weeklyWage, currency)}/w** (~${share}% tổng lương đội)`
        );
      }
    }

    if (a.overpaidCandidates.length > 0) {
      out.push("");
      out.push("### Nhóm Cần Tối Ưu Hoặc Cắt Giảm Lương");
      for (const c of a.overpaidCandidates.slice(0, 4)) {
        out.push(
          `- **${c.player.name}**: **${formatMoney(c.weeklyWage, currency)}/w** — ${c.reason}.`
        );
      }
    }

    out.push("");
    out.push("### Bước hành động đề xuất");
    if (a.overpaidCandidates[0]) {
      const annualSave = a.overpaidCandidates[0].weeklyWage * 52;
      out.push(
        `- Thanh lý hoặc cho mượn kèm trả 100% lương đối với **${a.overpaidCandidates[0].player.name}** để tiết kiệm **${formatMoney(annualSave, currency)}/năm**.`
      );
    }
    out.push(
      "- Khi gia hạn hợp đồng, ưu tiên thưởng theo thành tích (Appearance/Goal bonus) thay vì tăng lương cứng và tránh điều khoản tự động tăng lương hàng năm."
    );
    return out.join("\n");
  }

  // Intent: Injuries & Rotation
  if (intent === "injury_rotation") {
    const out: string[] = [];
    out.push(`### Báo Cáo Chấn Thương, Thể Lực & Xoay Tua — ${club}`);
    out.push(
      `- Chấn thương hiện tại: **${a.injured.length}** · Suy giảm thể lực/mệt mỏi: **${a.fatigued.length}** · Treo giò: **${a.suspended.length}** (Tổng đội hình: ${a.count}).`
    );

    out.push("");
    out.push("### Danh Sách Chấn Thương");
    if (a.injured.length === 0) {
      out.push("- Tin vui: **Không có cầu thủ nào đang chấn thương** trong đội hình hiện tại.");
    } else {
      for (const p of a.injured.slice(0, 8)) {
        out.push(
          `- **${p.name}** (${p.position || "?"}, CA ${p.ca}) — **${p.injuryText || "Đang chấn thương"}**`
        );
      }
    }

    out.push("");
    out.push("### Cầu Thủ Cần Nghỉ Ngơi / Xoay Tua");
    if (a.fatigued.length === 0) {
      out.push("- Mặt bằng thể lực toàn đội đang ổn định, chưa có ca báo động mệt mỏi.");
    } else {
      for (const p of a.fatigued.slice(0, 6)) {
        const condPct = normalizeConditionPct(p.condition);
        const condTxt = condPct !== null ? `Thể lực ${condPct}%` : "Quá tải";
        const fatTxt =
          typeof p.fatigue === "number" && p.fatigue > 0
            ? `, Fatigue ${p.fatigue}`
            : "";
        out.push(
          `- **${p.name}** (${p.position || "?"}, CA ${p.ca}) — **${condTxt}${fatTxt}**`
        );
      }
    }

    if (a.suspended.length > 0) {
      out.push("");
      out.push("### Treo Giò");
      for (const p of a.suspended.slice(0, 5)) {
        out.push(
          `- **${p.name}** (${p.position || "?"}) — bị treo giò **${p.suspensions}** trận.`
        );
      }
    }

    out.push("");
    out.push("### Bước hành động đề xuất");
    if (a.fatigued[0]) {
      out.push(
        `- Cho **${a.fatigued[0].name}** nghỉ tập 1–2 ngày (Rest from Training) và rút khỏi đội hình xuất phát trận kế tiếp.`
      );
    }
    if (a.injured[0]) {
      out.push(
        `- Đôn phương án dự phòng thay **${a.injured[0].name}** ở vị trí ${a.injured[0].position || "chính"} và hạ cường độ tập của nhóm cầu thủ phải cày ải liên tục.`
      );
    }
    out.push(
      "- Thiết lập cường độ tập tự động (Training Intensity): Rest khi thể lực < 80%, Half Intensity khi 80–90% để hạn chế chấn thương cơ."
    );
    return out.join("\n");
  }

  // Intent: Wonderkid & Youth Loans
  if (intent === "wonderkid_youth") {
    const out: string[] = [];
    out.push(`### Lộ Trình Phát Triển Wonderkid & Cho Mượn — ${club}`);
    if (a.wonderkids.length === 0) {
      out.push(
        `- Đội hình hiện tại chưa có cầu thủ U21 nào (tuổi TB đội là **${a.avgAge}**).`
      );
      out.push("");
      out.push("### Bước hành động đề xuất");
      out.push(
        "- Kiểm tra đội U21/U19 để đôn tài năng trẻ có PA cao lên tập cùng đội 1 hoặc đi săn Wonderkid tuổi 16–19 có điều khoản phá vỡ thấp."
      );
      return out.join("\n");
    }

    out.push(
      `- Phát hiện **${a.wonderkids.length} cầu thủ U21** trong đội hình (CA TB đội 1 hiện là **${a.avgCa}**).`
    );
    out.push("");
    out.push("### Xếp Hạng Dư Địa Phát Triển (Top Wonderkids)");
    for (const w of a.wonderkids.slice(0, 6)) {
      const readyForFirstTeam = w.ca >= a.avgCa - 10;
      const plan =
        (w.age ?? 20) <= 18 && !readyForFirstTeam
          ? "**Giữ tập học viện / đội 1** (ưu tiên cơ sở tập luyện tốt đến năm 18t)"
          : readyForFirstTeam
          ? "**Giữ đá xoay tua đội 1** (đủ trình độ cạnh tranh)"
          : "**Cho mượn đá chính (Regular Starter)** ở giải đấu vừa sức để kích CA";
      out.push(
        `- **${w.name}** (${w.position || "?"}, ${w.age}t) — CA **${w.ca}** → PA **${w.pa}** (dư địa **+${w.headroom}**): ${plan}`
      );
    }

    out.push("");
    out.push("### Bước hành động đề xuất");
    const topWk = a.wonderkids[0];
    out.push(
      `- Đặt **${topWk.name}** vào nhóm Mentoring cùng các trụ cột có Professionalism cao nhất đội.`
    );
    const loanTarget = a.wonderkids.find(
      (w) => (w.age ?? 0) >= 18 && w.ca < a.avgCa - 10
    );
    if (loanTarget) {
      out.push(
        `- Tìm bến đỗ cho mượn cho **${loanTarget.name}** với điều kiện bắt buộc: vai trò **Regular Starter** và cơ sở tập luyện từ Good trở lên.`
      );
    }
    out.push(
      "- Theo dõi biểu đồ tăng trưởng CA mỗi 3 tháng — nếu trận đấu thực chiến < 15 trận/mùa cho cầu thủ >= 19t thì lập tức gọi về đổi CLB mượn."
    );
    return out.join("\n");
  }

  // Default: Executive Sporting Director Overview
  const out: string[] = [];
  out.push(`### Báo Cáo Tổng Quan Giám Đốc Thể Thao — ${club}`);
  out.push(
    `- Đội hình: **${a.count} cầu thủ** · Tuổi TB **${a.avgAge}** · CA TB **${a.avgCa}** · PA TB **${a.avgPa}**${
      input.gameDate ? ` · Ngày game: **${input.gameDate}**` : ""
    }.`
  );
  if (
    typeof input.clubBalance === "number" ||
    typeof input.transferBudget === "number" ||
    a.totalWeeklyWage > 0
  ) {
    out.push(
      `- Tài chính: Số dư **${formatMoney(input.clubBalance, currency)}** · Ngân sách CN **${formatMoney(input.transferBudget, currency)}** · Tổng lương **${formatMoney(a.totalWeeklyWage, currency)}/w**${
        typeof input.wageBudget === "number" && input.wageBudget > 0
          ? ` / Quỹ ${formatMoney(input.wageBudget, currency)}/w`
          : ""
      }.`
    );
  }
  if (a.topByCa.length > 0) {
    const stars = a.topByCa
      .slice(0, 3)
      .map((p) => `**${p.name}** (${p.position || "?"}, CA ${p.ca})`)
      .join(", ");
    out.push(`- Trụ cột hàng đầu: ${stars}.`);
  }
  if (a.weakestPositions.length > 0) {
    const weak = a.weakestPositions[0];
    out.push(
      `- Khu vực cần gia cố sớm: **${weak.meta.label}** (${weak.count} cầu thủ, CA TB ${weak.avgCa}).`
    );
  }
  if (a.wonderkids.length > 0) {
    const wk = a.wonderkids[0];
    out.push(
      `- Tài năng trẻ sáng giá nhất: **${wk.name}** (${wk.age}t, CA ${wk.ca} → PA ${wk.pa}, dư địa +${wk.headroom}).`
    );
  }
  if (a.injured.length > 0 || a.expiring.length > 0) {
    out.push(
      `- Cảnh báo vận hành: **${a.injured.length}** ca chấn thương · **${a.expiring.length}** hợp đồng sắp hết hạn <= 12 tháng.`
    );
  }
  if (a.sortedClauses.length > 0) {
    const gem = a.sortedClauses[0];
    out.push(
      `- Cơ hội thị trường (RAM Release Clause): **${gem.name}** (${gem.clubName}, PA ${gem.pa}, phí **${formatMoney(gem.releaseFee, currency)}**).`
    );
  }

  out.push("");
  out.push("### Bước hành động đề xuất");
  if (a.weakestPositions[0]) {
    out.push(
      `- Ưu tiên tuyển trạch bổ sung cho vị trí **${a.weakestPositions[0].meta.label}**.`
    );
  }
  if (a.expiring[0]) {
    out.push(
      `- Làm việc ngay về hợp đồng của **${a.expiring[0].player.name}** (hết hạn ${a.expiring[0].player.contractExpiry}).`
    );
  }
  out.push(
    "- Chọn một trong 6 nút gợi ý nhanh phía dưới để phân tích sâu hơn về chuyển nhượng, quỹ lương FFP, chấn thương hoặc Wonderkid."
  );

  return out.join("\n");
}

// ---------------------------------------------------------------------------
// Public API: sanitizeCoPilotStore
// ---------------------------------------------------------------------------

const VALID_PROVIDERS = new Set<AiProviderId>([
  "anthropic",
  "openai",
  "google",
  "offline",
]);

const VALID_AUTH_MODES = new Set<AiAuthMode>([
  "subscription_cli",
  "api_key",
  "offline",
]);

const CLOUD_PROVIDERS = ["anthropic", "openai", "google"] as const;
const MAX_MESSAGES_PER_THREAD = 100;

export function sanitizeCoPilotStore(raw: unknown): AiCoPilotStore {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ...DEFAULT_COPILOT_STORE,
      models: {},
      apiKeys: {},
      threadsBySave: {},
    };
  }

  const obj = raw as Record<string, unknown>;

  const preferredProvider: AiProviderId =
    typeof obj.preferredProvider === "string" &&
    VALID_PROVIDERS.has(obj.preferredProvider as AiProviderId)
      ? (obj.preferredProvider as AiProviderId)
      : DEFAULT_COPILOT_STORE.preferredProvider;

  let preferredAuthMode: AiAuthMode =
    typeof obj.preferredAuthMode === "string" &&
    VALID_AUTH_MODES.has(obj.preferredAuthMode as AiAuthMode)
      ? (obj.preferredAuthMode as AiAuthMode)
      : preferredProvider === "offline"
      ? "offline"
      : "subscription_cli";

  if (preferredProvider === "offline") {
    preferredAuthMode = "offline";
  }

  const models: AiCoPilotStore["models"] = {};
  if (obj.models && typeof obj.models === "object" && !Array.isArray(obj.models)) {
    const rawModels = obj.models as Record<string, unknown>;
    for (const key of CLOUD_PROVIDERS) {
      const val = rawModels[key];
      if (typeof val === "string" && val.trim()) {
        models[key] = val.trim().slice(0, 120);
      }
    }
  }

  const apiKeys: AiCoPilotStore["apiKeys"] = {};
  if (
    obj.apiKeys &&
    typeof obj.apiKeys === "object" &&
    !Array.isArray(obj.apiKeys)
  ) {
    const rawKeys = obj.apiKeys as Record<string, unknown>;
    for (const key of CLOUD_PROVIDERS) {
      const val = rawKeys[key];
      if (typeof val === "string" && val.trim()) {
        apiKeys[key] = val.trim().slice(0, 256);
      }
    }
  }

  const threadsBySave: Record<string, AiChatMessage[]> = {};
  if (
    obj.threadsBySave &&
    typeof obj.threadsBySave === "object" &&
    !Array.isArray(obj.threadsBySave)
  ) {
    const rawThreads = obj.threadsBySave as Record<string, unknown>;
    for (const [saveKey, list] of Object.entries(rawThreads)) {
      const cleanKey = saveKey.trim();
      if (!cleanKey || !Array.isArray(list)) continue;
      const sanitizedMessages: AiChatMessage[] = [];
      for (const item of list) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const m = item as Record<string, unknown>;
        const role =
          m.role === "user" || m.role === "assistant" ? m.role : null;
        const content =
          typeof m.content === "string" ? m.content.trim() : "";
        if (!role || !content) continue;

        const msg: AiChatMessage = {
          id:
            typeof m.id === "string" && m.id.trim()
              ? m.id.trim()
              : `msg_${sanitizedMessages.length}_${Date.now()}`,
          role,
          content,
          createdAt:
            typeof m.createdAt === "string" && m.createdAt.trim()
              ? m.createdAt.trim()
              : new Date().toISOString(),
        };

        if (
          typeof m.provider === "string" &&
          VALID_PROVIDERS.has(m.provider as AiProviderId)
        ) {
          msg.provider = m.provider as AiProviderId;
        }
        if (
          typeof m.authMode === "string" &&
          VALID_AUTH_MODES.has(m.authMode as AiAuthMode)
        ) {
          msg.authMode = m.authMode as AiAuthMode;
        }
        if (typeof m.modelUsed === "string" && m.modelUsed.trim()) {
          msg.modelUsed = m.modelUsed.trim().slice(0, 120);
        }
        if (
          typeof m.elapsedMs === "number" &&
          Number.isFinite(m.elapsedMs) &&
          m.elapsedMs >= 0
        ) {
          msg.elapsedMs = Math.round(m.elapsedMs);
        }

        sanitizedMessages.push(msg);
      }
      if (sanitizedMessages.length > 0) {
        threadsBySave[cleanKey] = sanitizedMessages.slice(
          -MAX_MESSAGES_PER_THREAD
        );
      }
    }
  }

  return {
    preferredProvider,
    preferredAuthMode,
    models,
    apiKeys,
    threadsBySave,
  };
}
