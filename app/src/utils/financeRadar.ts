import type { ClubSummary, SquadPlayer } from "../types";

export type WageTierKey = "superstar" | "core" | "rotation" | "youth";

export interface FinanceSummary {
  balance: number;
  transferBudget: number;
  wageBudget: number;
  weeklyWageBill: number;
  annualWageBill: number;
  wageBudgetRemaining: number;
  transferRevenuePct: number;
  netDebt: number;
  ffpStatus: string;
  ffpMargin: number;
  projectedBalance: number;
  reputation?: number;
  sugarDaddy?: string;
  currencySymbol?: string;
}

export interface SponsorDeal {
  name: string;
  category: string;
  annualAmount: number;
  endDate: string;
}

export interface TransferClauseItem {
  id: string;
  playerName: string;
  playerRefKey: string;
  otherClub: string;
  clauseType: string;
  percentage: number;
  amount: number;
  buyoutValue: number;
  direction: "incoming" | "outgoing";
  expiryDate: string;
  notes: string;
}

export interface WageRosterItem {
  refKey: string;
  uid: number;
  name: string;
  age: number;
  position: string;
  ca: number;
  pa: number;
  weeklyWage: number;
  annualWage: number;
  contractExpiry: string;
  monthsLeft: number;
  valueRange: string;
  estimatedValueMax: number;
  tier: WageTierKey;
  playingTime?: string;
  isLoanIn?: boolean;
}

export interface FinanceDebtItem {
  type: string;
  source: string;
  remainingAmount: number;
  monthlyPayment: number;
  interestRate: number;
  endDate: string;
  notes: string;
}

export interface FinanceRadarResponse {
  ok: boolean;
  clubName: string;
  gameDate: string;
  summary: FinanceSummary;
  sponsors: SponsorDeal[];
  clauses: TransferClauseItem[];
  debts?: FinanceDebtItem[];
  wageRoster: WageRosterItem[];
  isFallback?: boolean;
  error?: string;
}

export type WageAnomalyKind = "burden" | "bargain" | "expiring_high";

export interface WageAnomaly {
  player: WageRosterItem;
  kind: WageAnomalyKind;
  badge: string;
  reason: string;
  severity: "high" | "medium" | "positive";
}

export interface WageTierBreakdown {
  tier: WageTierKey;
  label: string;
  description: string;
  count: number;
  weeklyTotal: number;
  annualTotal: number;
  sharePct: number;
  avgWage: number;
  avgCa: number;
  costPerCa: number;
  players: WageRosterItem[];
  anomalies: WageAnomaly[];
}

export interface ExpiringWageHorizon {
  months: 6 | 12 | 24;
  label: string;
  playerCount: number;
  weeklySavings: number;
  annualSavings: number;
  shareOfWageBillPct: number;
  players: WageRosterItem[];
}

export interface ExpiringWageRelief {
  horizons: ExpiringWageHorizon[];
  knownContractCount: number;
  totalRosterCount: number;
}

export interface WageTierAnalysis {
  tiers: WageTierBreakdown[];
  anomalies: WageAnomaly[];
  anomalyByRefKey: Record<string, WageAnomaly>;
  totalWeekly: number;
  totalAnnual: number;
  avgWeeklyWage: number;
  avgCostPerCa: number;
  expiringRelief: ExpiringWageRelief;
}

export type ClauseAdviceAction = "cashout" | "hold" | "monitor" | "liability";

export interface ClauseAdviceItem {
  clause: TransferClauseItem;
  action: ClauseAdviceAction;
  actionLabel: string;
  rationale: string;
  estimatedValue: number;
  isSellOn: boolean;
  isBuyBack: boolean;
  priority: "high" | "medium" | "low";
}

export interface ClausePortfolioAdvice {
  incoming: ClauseAdviceItem[];
  outgoing: ClauseAdviceItem[];
  totalIncomingPotential: number;
  totalBuyoutAvailable: number;
  totalOutgoingLiability: number;
  cashoutCount: number;
  holdCount: number;
  highLiabilityCount: number;
}

export type FinanceGrade = "A+" | "A" | "B+" | "B" | "C" | "D";

export interface FinanceHealthRecommendation {
  id: string;
  severity: "critical" | "warning" | "positive" | "info";
  title: string;
  detail: string;
}

export interface FinanceHealthScore {
  score: number;
  grade: FinanceGrade;
  label: string;
  wageUtilizationPct: number;
  runwayMonths: number | null;
  ffpStatusLabel: string;
  ffpRisk: "safe" | "watch" | "danger";
  burdenCount: number;
  bargainCount: number;
  recommendations: FinanceHealthRecommendation[];
}

export const WAGE_TIER_META: Record<
  WageTierKey,
  { label: string; description: string; order: number }
> = {
  superstar: {
    label: "Siêu sao",
    description: "Nhóm trần lương cao nhất & ngôi sao chủ lực",
    order: 0,
  },
  core: {
    label: "Trụ cột",
    description: "Đội hình chính thường xuyên đá chính",
    order: 1,
  },
  rotation: {
    label: "Xoay tua",
    description: "Phương án luân phiên & dự bị chiến lược",
    order: 2,
  },
  youth: {
    label: "Dự bị & Trẻ",
    description: "Tài năng trẻ, cầu thủ học viện & quỹ lương thấp",
    order: 3,
  },
};

export function formatCurrencyCompact(
  amount: number,
  currencySymbol = "£",
  suffix = ""
): string {
  if (!Number.isFinite(amount)) return "—";
  const abs = Math.abs(amount);
  const sign = amount < 0 && abs >= 0.5 ? "-" : "";

  if (abs >= 999_950_000) {
    const val = (abs / 1_000_000_000).toFixed(2).replace(/\.?0+$/, "");
    return `${sign}${currencySymbol}${val}B${suffix}`;
  }
  if (abs >= 999_500) {
    const val = (abs / 1_000_000).toFixed(1).replace(/\.0$/, "");
    return `${sign}${currencySymbol}${val}M${suffix}`;
  }
  if (abs >= 1_000) {
    const val =
      abs < 100_000
        ? (abs / 1_000).toFixed(1).replace(/\.0$/, "")
        : Math.round(abs / 1_000).toString();
    return `${sign}${currencySymbol}${val}K${suffix}`;
  }
  return `${sign}${currencySymbol}${Math.round(abs).toLocaleString("en-US")}${suffix}`;
}

export function detectCurrencySymbol(
  ...samples: Array<string | undefined | null>
): string {
  for (const s of samples) {
    if (!s) continue;
    const m = s.match(/[£€$¥₫₩₹₽]/);
    if (m) return m[0];
  }
  return "£";
}

export function parseMoneyAmount(
  raw: string | number | undefined | null
): number {
  if (raw === undefined || raw === null) return 0;
  if (typeof raw === "number") {
    return Number.isFinite(raw) ? raw : 0;
  }
  const trimmed = raw.replace(/\u00A0/g, " ").trim();
  if (!trimmed || trimmed === "-" || trimmed === "--") return 0;
  if (/not for sale|không bán|n\/a|none/i.test(trimmed)) return 0;

  const isNeg =
    /^-|\(-|\u2212/.test(trimmed) ||
    (trimmed.startsWith("(") && trimmed.endsWith(")"));

  const beforeSlash = trimmed.split("/")[0]?.trim() || trimmed;
  const match = beforeSlash.match(/(\d[\d.,]*)\s*([kmbKMB])?/);
  if (!match) return 0;

  let numPart = match[1];
  const suffix = (match[2] || "").toUpperCase();
  let multiplier = 1;
  if (suffix === "B") multiplier = 1_000_000_000;
  else if (suffix === "M") multiplier = 1_000_000;
  else if (suffix === "K") multiplier = 1_000;

  const lastComma = numPart.lastIndexOf(",");
  const lastDot = numPart.lastIndexOf(".");
  if (lastComma >= 0 && lastDot >= 0) {
    if (lastComma > lastDot) {
      numPart = numPart.replace(/\./g, "").replace(",", ".");
    } else {
      numPart = numPart.replace(/,/g, "");
    }
  } else if (lastComma >= 0) {
    const digitsAfter = numPart.length - lastComma - 1;
    const commaCount = (numPart.match(/,/g) || []).length;
    if (commaCount === 1 && digitsAfter <= 2 && multiplier > 1) {
      numPart = numPart.replace(",", ".");
    } else {
      numPart = numPart.replace(/,/g, "");
    }
  } else if (lastDot >= 0) {
    const digitsAfter = numPart.length - lastDot - 1;
    const dotCount = (numPart.match(/\./g) || []).length;
    if (dotCount > 1 || (dotCount === 1 && digitsAfter === 3 && multiplier === 1)) {
      numPart = numPart.replace(/\./g, "");
    }
  }

  const parsed = Number.parseFloat(numPart);
  if (!Number.isFinite(parsed) || parsed <= 0) return 0;
  const scaled = Math.round(parsed * multiplier);
  return isNeg ? -scaled : scaled;
}

export function parseValueRangeMax(rangeText?: string): number {
  if (!rangeText) return 0;
  if (/not for sale|không bán/i.test(rangeText)) return 0;
  const parts = rangeText.split(/[-–—]/).map((s) => s.trim());
  let maxVal = 0;
  for (const part of parts) {
    const v = Math.abs(parseMoneyAmount(part));
    if (v > maxVal) maxVal = v;
  }
  return maxVal;
}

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

function parseFlexibleDate(raw?: string): { y: number; m: number; d: number } | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;

  // ISO YYYY-MM-DD
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) {
    const y = Number(iso[1]);
    const m = Number(iso[2]);
    const d = Number(iso[3]);
    if (y >= 1990 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return { y, m, d };
    }
  }

  // DD/MM/YYYY or DD.MM.YYYY
  const dmy = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/);
  if (dmy) {
    const d = Number(dmy[1]);
    const m = Number(dmy[2]);
    const y = Number(dmy[3]);
    if (y >= 1990 && y <= 2200 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return { y, m, d };
    }
  }

  // "30 Jun 2027" or "Jun 30, 2027"
  const dMonY = s.match(/(\d{1,2})\s+([A-Za-z]+),?\s+(\d{4})/);
  if (dMonY) {
    const d = Number(dMonY[1]);
    const m = MONTH_NAME_MAP[dMonY[2].toLowerCase()];
    const y = Number(dMonY[3]);
    if (m && y >= 1990 && y <= 2200) return { y, m, d };
  }

  const monDY = s.match(/([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
  if (monDY) {
    const m = MONTH_NAME_MAP[monDY[1].toLowerCase()];
    const d = Number(monDY[2]);
    const y = Number(monDY[3]);
    if (m && y >= 1990 && y <= 2200) return { y, m, d };
  }

  // Fallback year-only e.g. "2027" -> June 30 of that year (standard FM contract end)
  const yearOnly = s.match(/\b(20\d{2}|21\d{2})\b/);
  if (yearOnly) {
    return { y: Number(yearOnly[1]), m: 6, d: 30 };
  }

  return null;
}

export function computeMonthsLeft(expiry?: string, gameDate?: string): number {
  const end = parseFlexibleDate(expiry);
  if (!end) return -1;
  const now = parseFlexibleDate(gameDate) ?? {
    y: new Date().getFullYear(),
    m: new Date().getMonth() + 1,
    d: new Date().getDate(),
  };
  let months = (end.y - now.y) * 12 + (end.m - now.m);
  if (end.d < now.d) months -= 1;
  return Math.max(0, months);
}

function classifyRosterTiers(items: WageRosterItem[]): WageRosterItem[] {
  if (items.length === 0) return items;
  const maxWage = items.reduce((m, p) => (p.weeklyWage > m ? p.weeklyWage : m), 0);
  const superstarFloor =
    maxWage > 0
      ? Math.max(Math.round(maxWage * 0.62), Math.min(maxWage, 140_000))
      : 140_000;
  const coreFloor =
    maxWage > 0
      ? Math.max(Math.round(maxWage * 0.30), Math.min(maxWage, 55_000))
      : 55_000;
  const rotationFloor =
    maxWage > 0
      ? Math.max(Math.round(maxWage * 0.12), Math.min(maxWage, 18_000))
      : 18_000;

  return items.map((p) => {
    const pt = (p.playingTime || "").toLowerCase();
    let tier: WageTierKey;
    if (
      p.weeklyWage >= superstarFloor ||
      (p.weeklyWage >= coreFloor && (pt.includes("star") || pt.includes("key")))
    ) {
      tier = "superstar";
    } else if (
      p.weeklyWage >= coreFloor ||
      pt.includes("important") ||
      pt.includes("regular")
    ) {
      tier = "core";
    } else if (
      p.weeklyWage >= rotationFloor ||
      pt.includes("squad") ||
      pt.includes("impact")
    ) {
      tier = "rotation";
    } else {
      tier = "youth";
    }
    return { ...p, tier };
  });
}

export function buildFallbackFinancesFromSquad(
  squad: SquadPlayer[],
  club: ClubSummary | null,
  gameDate: string
): FinanceRadarResponse {
  const currencySymbol = detectCurrencySymbol(
    club?.remainingWageText,
    squad.find((p) => typeof p.wage === "string" && p.wage)?.wage as
      | string
      | undefined,
    squad.find((p) => p.value)?.value
  );

  const rawRoster: WageRosterItem[] = squad.map((p) => {
    const weeklyWage = Math.max(0, Math.abs(parseMoneyAmount(p.wage)));
    const annualWage = weeklyWage * 52;
    const contractExpiry = p.contractExpiry || "";
    const monthsLeft = computeMonthsLeft(contractExpiry, gameDate);
    const valueRange = p.value || "";
    const estimatedValueMax = parseValueRangeMax(valueRange);

    return {
      refKey: p.refKey,
      uid: p.uid,
      name: p.name,
      age: p.age ?? 0,
      position: p.position || "",
      ca: p.ca ?? 0,
      pa: p.pa ?? 0,
      weeklyWage,
      annualWage,
      contractExpiry,
      monthsLeft,
      valueRange,
      estimatedValueMax,
      tier: "rotation",
      isLoanIn: p.isLoanIn,
    };
  });

  const wageRoster = classifyRosterTiers(rawRoster).sort((a, b) => {
    if (b.weeklyWage !== a.weeklyWage) return b.weeklyWage - a.weeklyWage;
    return b.ca - a.ca;
  });

  const weeklyWageBill = wageRoster.reduce((sum, p) => sum + p.weeklyWage, 0);
  const annualWageBill = weeklyWageBill * 52;
  const balance = club?.balance ?? 0;
  const transferBudget = club?.transferBudget ?? 0;
  const wageBudget = club?.wageBudget ?? 0;

  let wageBudgetRemaining = 0;
  if (club?.remainingWageText) {
    const parsedRem = parseMoneyAmount(club.remainingWageText);
    if (parsedRem !== 0 || /\b0\b/.test(club.remainingWageText)) {
      wageBudgetRemaining = parsedRem;
    } else if (wageBudget > 0) {
      wageBudgetRemaining = wageBudget - weeklyWageBill;
    }
  } else if (wageBudget > 0) {
    wageBudgetRemaining = wageBudget - weeklyWageBill;
  }

  const annualSurplus = wageBudgetRemaining * 52;
  const projectedBalance = Math.round(balance + annualSurplus * 0.5);

  let ffpStatus = "An toàn (Ước tính từ đội hình)";
  let ffpMargin = Math.max(0, Math.round(balance * 0.35 + Math.max(0, annualSurplus)));
  if (balance < -25_000_000 || (wageBudget > 0 && weeklyWageBill > wageBudget * 1.15)) {
    ffpStatus = "Cảnh báo FFP/PSR";
    ffpMargin = Math.min(-5_000_000, balance);
  } else if (balance < 0 || wageBudgetRemaining < 0) {
    ffpStatus = "Cần theo dõi dòng tiền";
    ffpMargin = Math.round(balance + annualSurplus);
  }

  return {
    ok: true,
    clubName: club?.name || "CLB hiện tại",
    gameDate: gameDate || "",
    isFallback: true,
    summary: {
      balance,
      transferBudget,
      wageBudget,
      weeklyWageBill,
      annualWageBill,
      wageBudgetRemaining,
      transferRevenuePct: balance >= 0 ? 75 : 40,
      netDebt: balance < 0 ? Math.abs(balance) : 0,
      ffpStatus,
      ffpMargin,
      projectedBalance,
      reputation: club?.reputation ?? 0,
      sugarDaddy: "",
      currencySymbol,
    },
    sponsors: [],
    clauses: [],
    debts: [],
    wageRoster,
  };
}

export function computeExpiringWageRelief(
  roster: WageRosterItem[]
): ExpiringWageRelief {
  const totalWeekly = roster.reduce((s, p) => s + p.weeklyWage, 0);
  const knownContractCount = roster.filter((p) => p.monthsLeft >= 0).length;

  const horizons: ExpiringWageHorizon[] = ([6, 12, 24] as const).map(
    (months) => {
      const players = roster
        .filter((p) => p.monthsLeft >= 0 && p.monthsLeft <= months)
        .sort((a, b) => b.weeklyWage - a.weeklyWage);
      const weeklySavings = players.reduce((s, p) => s + p.weeklyWage, 0);
      const annualSavings = weeklySavings * 52;
      const shareOfWageBillPct =
        totalWeekly > 0 ? (weeklySavings / totalWeekly) * 100 : 0;

      return {
        months,
        label:
          months === 6
            ? "Trong 6 tháng tới"
            : months === 12
            ? "Trong 12 tháng tới"
            : "Trong 24 tháng tới",
        playerCount: players.length,
        weeklySavings,
        annualSavings,
        shareOfWageBillPct,
        players,
      };
    }
  );

  return {
    horizons,
    knownContractCount,
    totalRosterCount: roster.length,
  };
}

export function computeWageTiers(roster: WageRosterItem[]): WageTierAnalysis {
  const normalizedRoster =
    roster.length > 0 && roster.every((p) => !p.tier)
      ? classifyRosterTiers(roster)
      : roster;

  const totalWeekly = normalizedRoster.reduce((s, p) => s + p.weeklyWage, 0);
  const totalAnnual = totalWeekly * 52;
  const paidPlayers = normalizedRoster.filter((p) => p.weeklyWage > 0);
  const avgWeeklyWage =
    paidPlayers.length > 0 ? totalWeekly / paidPlayers.length : 0;

  const caPlayers = paidPlayers.filter((p) => p.ca > 0);
  const avgCaAll =
    caPlayers.length > 0
      ? caPlayers.reduce((s, p) => s + p.ca, 0) / caPlayers.length
      : 0;
  const totalCaPaid = caPlayers.reduce((s, p) => s + p.ca, 0);
  const totalWageForCa = caPlayers.reduce((s, p) => s + p.weeklyWage, 0);
  const avgCostPerCa = totalCaPaid > 0 ? totalWageForCa / totalCaPaid : 0;

  const anomalies: WageAnomaly[] = [];
  const anomalyByRefKey: Record<string, WageAnomaly> = {};

  for (const p of normalizedRoster) {
    if (p.weeklyWage <= 0) continue;

    const costPerCa = p.ca > 0 ? p.weeklyWage / p.ca : 0;
    const isTopFlightHeavy =
      p.weeklyWage >= 120_000 &&
      (p.age >= 31 || (p.ca > 0 && p.ca <= 145) || costPerCa >= 1_250);
    const isRelativeHeavy =
      avgWeeklyWage >= 15_000 &&
      p.weeklyWage >= avgWeeklyWage * 2.1 &&
      (p.age >= 31 || (p.ca > 0 && avgCaAll > 0 && p.ca < avgCaAll - 4));

    if (isTopFlightHeavy || isRelativeHeavy) {
      const reasons: string[] = [];
      if (p.weeklyWage >= 120_000) reasons.push("lương trần ≥ £120K/w");
      if (p.age >= 31) reasons.push(`tuổi cao (${p.age})`);
      if (p.ca > 0 && p.ca <= 145) reasons.push(`CA ${p.ca} chưa tương xứng`);
      if (reasons.length === 0) reasons.push("chi phí/điểm CA vượt ngưỡng CLB");

      const anomaly: WageAnomaly = {
        player: p,
        kind: "burden",
        badge: "Hợp đồng gánh nặng",
        reason: `Cân nhắc thanh lý hoặc giảm lương: ${reasons.join(", ")}.`,
        severity: "high",
      };
      anomalies.push(anomaly);
      anomalyByRefKey[p.refKey] = anomaly;
      continue;
    }

    const highCaYoung =
      p.age > 0 &&
      p.age <= 24 &&
      p.ca > 0 &&
      (p.ca >= 135 || (avgCaAll > 0 && p.ca >= avgCaAll + 4 && p.ca >= 115));
    const lowWage =
      p.weeklyWage <= 45_000 ||
      (avgWeeklyWage > 0 && p.weeklyWage <= avgWeeklyWage * 0.48);

    if (highCaYoung && lowWage) {
      const urgent = p.monthsLeft >= 0 && p.monthsLeft <= 24;
      const anomaly: WageAnomaly = {
        player: p,
        kind: "bargain",
        badge: urgent ? "Siêu hời · Gia hạn gấp" : "Siêu hời",
        reason: urgent
          ? `Tuổi ${p.age}, CA ${p.ca} nhưng lương rất thấp & chỉ còn ${p.monthsLeft} tháng HĐ — cần gia hạn gấp để tránh bị cuỗm.`
          : `Hiệu suất lương cực tốt (tuổi ${p.age}, CA ${p.ca}), nên chủ động khóa HĐ dài hạn.`,
        severity: "positive",
      };
      anomalies.push(anomaly);
      anomalyByRefKey[p.refKey] = anomaly;
      continue;
    }

    if (
      p.monthsLeft >= 0 &&
      p.monthsLeft <= 12 &&
      p.weeklyWage >= Math.max(40_000, avgWeeklyWage)
    ) {
      const anomaly: WageAnomaly = {
        player: p,
        kind: "expiring_high",
        badge: "Sắp hết HĐ · Lương lớn",
        reason: `Còn ${p.monthsLeft} tháng hợp đồng — sắp giải phóng ${formatCurrencyCompact(
          p.weeklyWage,
          "£",
          "/w"
        )} hoặc có nguy cơ mất trắng.`,
        severity: "medium",
      };
      anomalies.push(anomaly);
      anomalyByRefKey[p.refKey] = anomaly;
    }
  }

  const tierOrder: WageTierKey[] = ["superstar", "core", "rotation", "youth"];
  const tiers: WageTierBreakdown[] = tierOrder.map((tierKey) => {
    const players = normalizedRoster
      .filter((p) => (p.tier || "rotation") === tierKey)
      .sort((a, b) => b.weeklyWage - a.weeklyWage);

    const weeklyTotal = players.reduce((s, p) => s + p.weeklyWage, 0);
    const annualTotal = weeklyTotal * 52;
    const sharePct = totalWeekly > 0 ? (weeklyTotal / totalWeekly) * 100 : 0;
    const avgWage = players.length > 0 ? weeklyTotal / players.length : 0;
    const withCa = players.filter((p) => p.ca > 0);
    const avgCa =
      withCa.length > 0
        ? withCa.reduce((s, p) => s + p.ca, 0) / withCa.length
        : 0;
    const tierCaSum = withCa.reduce((s, p) => s + p.ca, 0);
    const tierWageForCa = withCa.reduce((s, p) => s + p.weeklyWage, 0);
    const costPerCa = tierCaSum > 0 ? tierWageForCa / tierCaSum : 0;
    const tierAnomalies = players
      .map((p) => anomalyByRefKey[p.refKey])
      .filter((a): a is WageAnomaly => Boolean(a));

    return {
      tier: tierKey,
      label: WAGE_TIER_META[tierKey].label,
      description: WAGE_TIER_META[tierKey].description,
      count: players.length,
      weeklyTotal,
      annualTotal,
      sharePct,
      avgWage,
      avgCa,
      costPerCa,
      players,
      anomalies: tierAnomalies,
    };
  });

  const expiringRelief = computeExpiringWageRelief(normalizedRoster);

  return {
    tiers,
    anomalies,
    anomalyByRefKey,
    totalWeekly,
    totalAnnual,
    avgWeeklyWage,
    avgCostPerCa,
    expiringRelief,
  };
}

export function computeClauseCashoutAdvice(
  clauses: TransferClauseItem[]
): ClausePortfolioAdvice {
  const incoming: ClauseAdviceItem[] = [];
  const outgoing: ClauseAdviceItem[] = [];

  let totalIncomingPotential = 0;
  let totalBuyoutAvailable = 0;
  let totalOutgoingLiability = 0;
  let cashoutCount = 0;
  let holdCount = 0;
  let highLiabilityCount = 0;

  for (const clause of clauses) {
    const desc = `${clause.clauseType} ${clause.notes}`.toLowerCase();
    const isSellOn =
      desc.includes("sell") ||
      desc.includes("next sale") ||
      desc.includes("profit") ||
      desc.includes("bán lại") ||
      clause.percentage > 0;
    const isBuyBack =
      desc.includes("buy-back") ||
      desc.includes("buy back") ||
      desc.includes("buyback") ||
      desc.includes("mua lại");

    const estimatedValue = Math.max(clause.amount, clause.buyoutValue);

    if (clause.direction === "outgoing") {
      totalOutgoingLiability += estimatedValue;
      const priority: "high" | "medium" | "low" =
        estimatedValue >= 5_000_000 || clause.percentage >= 20
          ? "high"
          : estimatedValue >= 1_000_000 || clause.percentage >= 10
          ? "medium"
          : "low";
      if (priority === "high") highLiabilityCount += 1;

      const rationale = isSellOn
        ? `Phải chia ${clause.percentage > 0 ? `${clause.percentage}%` : "một phần"} phí chuyển nhượng nếu bán cầu thủ này — cân nhắc mua đứt điều khoản trước khi bán giá cao.`
        : `Nghĩa vụ thanh toán trả sau / phụ phí cho ${clause.otherClub || "CLB đối tác"}, cần dự phòng dòng tiền.`;

      outgoing.push({
        clause,
        action: "liability",
        actionLabel: priority === "high" ? "Nghĩa vụ lớn" : "Phí phải trả",
        rationale,
        estimatedValue,
        isSellOn,
        isBuyBack,
        priority,
      });
      continue;
    }

    // Incoming clause
    totalIncomingPotential += estimatedValue;
    if (clause.buyoutValue > 0) {
      totalBuyoutAvailable += clause.buyoutValue;
    }

    if (isSellOn && clause.buyoutValue > 0) {
      const strongCashoutRatio =
        clause.amount > 0 && clause.buyoutValue >= clause.amount * 0.65;
      const substantialBuyout =
        clause.buyoutValue >= 5_000_000 ||
        (clause.percentage > 0 &&
          clause.percentage <= 15 &&
          clause.buyoutValue >= 2_000_000);

      if (strongCashoutRatio || substantialBuyout) {
        cashoutCount += 1;
        incoming.push({
          clause,
          action: "cashout",
          actionLabel: "Nên bán lại điều khoản",
          rationale: `Giá mua đứt ${formatCurrencyCompact(
            clause.buyoutValue
          )} rất hấp dẫn — chốt tiền mặt ngay để bơm ngân sách CN và tránh rủi ro cầu thủ rời tự do.`,
          estimatedValue,
          isSellOn,
          isBuyBack,
          priority: "high",
        });
      } else {
        holdCount += 1;
        incoming.push({
          clause,
          action: "hold",
          actionLabel: "Nên giữ chờ bán giá cao",
          rationale: `Tỷ lệ chia ${
            clause.percentage > 0 ? `${clause.percentage}%` : "sell-on"
          } có tiềm năng vượt xa giá buyout hiện tại (${formatCurrencyCompact(
            clause.buyoutValue
          )}).`,
          estimatedValue,
          isSellOn,
          isBuyBack,
          priority: "medium",
        });
      }
    } else if (isSellOn) {
      holdCount += 1;
      incoming.push({
        clause,
        action: "hold",
        actionLabel: "Đang giữ Sell-on",
        rationale: `Hưởng ${
          clause.percentage > 0 ? `${clause.percentage}%` : "phần trăm"
        } giá trị thương vụ kế tiếp từ ${clause.otherClub || "CLB đối tác"}.`,
        estimatedValue,
        isSellOn,
        isBuyBack,
        priority: clause.percentage >= 20 ? "high" : "medium",
      });
    } else if (isBuyBack) {
      incoming.push({
        clause,
        action: "monitor",
        actionLabel: "Quyền mua lại",
        rationale: `Có thể kích hoạt mua lại với giá ${formatCurrencyCompact(
          clause.amount
        )} nếu cầu thủ phát triển vượt kỳ vọng.`,
        estimatedValue,
        isSellOn,
        isBuyBack,
        priority: "medium",
      });
    } else {
      incoming.push({
        clause,
        action: "monitor",
        actionLabel: "Khoản thu trả sau",
        rationale: `Phụ phí / trả góp dự kiến thu từ ${clause.otherClub || "CLB đối tác"}.`,
        estimatedValue,
        isSellOn,
        isBuyBack,
        priority: estimatedValue >= 3_000_000 ? "high" : "low",
      });
    }
  }

  const priorityRank = { high: 0, medium: 1, low: 2 };
  incoming.sort(
    (a, b) =>
      priorityRank[a.priority] - priorityRank[b.priority] ||
      b.estimatedValue - a.estimatedValue
  );
  outgoing.sort(
    (a, b) =>
      priorityRank[a.priority] - priorityRank[b.priority] ||
      b.estimatedValue - a.estimatedValue
  );

  return {
    incoming,
    outgoing,
    totalIncomingPotential,
    totalBuyoutAvailable,
    totalOutgoingLiability,
    cashoutCount,
    holdCount,
    highLiabilityCount,
  };
}

export function computeFinanceHealth(
  summary: FinanceSummary,
  roster: WageRosterItem[]
): FinanceHealthScore {
  const tierAnalysis = computeWageTiers(roster);
  const burdenCount = tierAnalysis.anomalies.filter(
    (a) => a.kind === "burden"
  ).length;
  const bargainCount = tierAnalysis.anomalies.filter(
    (a) => a.kind === "bargain"
  ).length;

  const weeklyBill =
    summary.weeklyWageBill > 0
      ? summary.weeklyWageBill
      : tierAnalysis.totalWeekly;
  const annualBill = weeklyBill * 52;

  const wageUtilizationPct =
    summary.wageBudget > 0 ? (weeklyBill / summary.wageBudget) * 100 : 0;

  let score = 78;
  const recommendations: FinanceHealthRecommendation[] = [];

  // 1. Club Balance & Cash Runway
  const monthlyWageBurn = annualBill / 12;
  const runwayMonths =
    monthlyWageBurn > 0
      ? Math.round((summary.balance / monthlyWageBurn) * 10) / 10
      : null;

  if (summary.balance < 0) {
    score -= summary.balance < -30_000_000 ? 28 : 16;
    recommendations.push({
      id: "negative-balance",
      severity: "critical",
      title: "Số dư CLB đang âm",
      detail: `CLB đang âm ${formatCurrencyCompact(
        Math.abs(summary.balance),
        summary.currencySymbol
      )}. Cần bán cầu thủ thừa, cắt quỹ lương hoặc tận dụng điều khoản sell-on.`,
    });
  } else if (runwayMonths !== null && runwayMonths < 3) {
    score -= 10;
    recommendations.push({
      id: "low-runway",
      severity: "warning",
      title: "Đệm tiền mặt mỏng",
      detail: `Số dư hiện tại chỉ đủ chi trả khoảng ${runwayMonths} tháng quỹ lương thuần. Hạn chế chi trả trước (upfront) khi mua cầu thủ.`,
    });
  } else if (summary.balance >= 50_000_000) {
    score += 8;
  }

  // 2. Wage Budget Utilization
  if (summary.wageBudget > 0) {
    if (wageUtilizationPct > 105) {
      score -= 22;
      recommendations.push({
        id: "over-wage-budget",
        severity: "critical",
        title: "Vượt ngân sách quỹ lương",
        detail: `Đang dùng ${wageUtilizationPct.toFixed(
          1
        )}% quỹ lương cho phép. Cần điều chuyển ngân sách CN sang quỹ lương hoặc thanh lý hợp đồng gánh nặng.`,
      });
    } else if (wageUtilizationPct > 95) {
      score -= 10;
      recommendations.push({
        id: "near-wage-cap",
        severity: "warning",
        title: "Quỹ lương sát trần",
        detail: `Mức sử dụng đạt ${wageUtilizationPct.toFixed(
          1
        )}% — dư địa gia hạn hợp đồng rất hẹp.`,
      });
    } else if (wageUtilizationPct <= 85) {
      score += 8;
    }
  }

  // 3. Wage Pyramid Concentration
  const superstarTier = tierAnalysis.tiers.find((t) => t.tier === "superstar");
  if (superstarTier && superstarTier.sharePct >= 52 && roster.length >= 12) {
    score -= 8;
    recommendations.push({
      id: "top-heavy-pyramid",
      severity: "warning",
      title: "Kim tự tháp lương mất cân đối ở đỉnh",
      detail: `Nhóm Siêu sao (${superstarTier.count} cầu thủ) chiếm tới ${superstarTier.sharePct.toFixed(
        1
      )}% tổng quỹ lương, dễ tạo hiệu ứng đòi tăng lương dây chuyền.`,
    });
  }

  // 4. Wage Anomalies
  if (burdenCount > 0) {
    score -= Math.min(15, burdenCount * 4);
    recommendations.push({
      id: "wage-burdens",
      severity: burdenCount >= 3 ? "critical" : "warning",
      title: `Phát hiện ${burdenCount} hợp đồng gánh nặng`,
      detail:
        "Các cầu thủ lương trần nhưng tuổi cao hoặc CA suy giảm đang bào mòn quỹ lương. Xem Tab Kim tự tháp để lọc nhanh.",
    });
  }

  if (bargainCount > 0) {
    score += Math.min(6, bargainCount * 2);
    recommendations.push({
      id: "wage-bargains",
      severity: "positive",
      title: `${bargainCount} cầu thủ trẻ siêu hời cần giữ chân`,
      detail:
        "Các trụ cột trẻ đang hưởng mức lương rất thấp so với CA — chủ động gia hạn sớm để khóa điều khoản giải phóng cao.",
    });
  }

  // 5. Net Debt & FFP/PSR
  if (summary.netDebt > 0 && summary.balance > 0 && summary.netDebt > summary.balance * 2) {
    score -= 8;
    recommendations.push({
      id: "high-debt",
      severity: "warning",
      title: "Nợ ròng cao so với số dư",
      detail: `Nợ ròng ${formatCurrencyCompact(
        summary.netDebt,
        summary.currencySymbol
      )} có thể tạo áp lực lãi vay dài hạn.`,
    });
  }

  const ffpRaw = (summary.ffpStatus || "").toLowerCase();
  let ffpRisk: "safe" | "watch" | "danger" = "safe";
  let ffpStatusLabel = summary.ffpStatus || "Đạt chuẩn FFP / PSR";

  if (
    ffpRaw.includes("fail") ||
    ffpRaw.includes("breach") ||
    ffpRaw.includes("vi phạm") ||
    ffpRaw.includes("cảnh báo") ||
    summary.ffpMargin < -10_000_000
  ) {
    ffpRisk = "danger";
    score -= 18;
    if (!summary.ffpStatus) ffpStatusLabel = "Nguy cơ vi phạm FFP / PSR";
    recommendations.push({
      id: "ffp-danger",
      severity: "critical",
      title: "Cảnh báo tuân thủ FFP / PSR",
      detail:
        "Biên độ FFP đang âm hoặc trong vùng nguy hiểm. Ưu tiên bán cầu thủ tự đào tạo (pure profit) trước kỳ chốt sổ.",
    });
  } else if (
    ffpRaw.includes("risk") ||
    ffpRaw.includes("watch") ||
    ffpRaw.includes("theo dõi") ||
    summary.ffpMargin < 0 ||
    summary.projectedBalance < 0
  ) {
    ffpRisk = "watch";
    score -= 8;
    if (!summary.ffpStatus) ffpStatusLabel = "Cần theo dõi FFP / PSR";
  } else {
    score += 4;
  }

  // Expiring 12m wage relief opportunity
  const relief12 = tierAnalysis.expiringRelief.horizons.find(
    (h) => h.months === 12
  );
  if (relief12 && relief12.weeklySavings > 0 && relief12.shareOfWageBillPct >= 15) {
    recommendations.push({
      id: "wage-relief-12m",
      severity: "info",
      title: `Sắp giải phóng ${formatCurrencyCompact(
        relief12.annualSavings,
        summary.currencySymbol
      )}/năm trong 12 tháng`,
      detail: `${relief12.playerCount} cầu thủ sắp đáo hạn (${relief12.shareOfWageBillPct.toFixed(
        1
      )}% quỹ lương) — cơ hội tái cấu trúc quỹ lương.`,
    });
  }

  if (recommendations.length === 0) {
    recommendations.push({
      id: "healthy-club",
      severity: "positive",
      title: "Cấu trúc tài chính rất lành mạnh",
      detail:
        "Số dư ổn định, quỹ lương kiểm soát tốt và chưa phát hiện rủi ro FFP/PSR đáng kể.",
    });
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(score)));
  let grade: FinanceGrade;
  let label: string;

  if (finalScore >= 90) {
    grade = "A+";
    label = "Tài chính xuất sắc";
  } else if (finalScore >= 80) {
    grade = "A";
    label = "Vững mạnh";
  } else if (finalScore >= 70) {
    grade = "B+";
    label = "Ổn định";
  } else if (finalScore >= 58) {
    grade = "B";
    label = "Cân đối nhưng cần lưu ý";
  } else if (finalScore >= 42) {
    grade = "C";
    label = "Áp lực dòng tiền";
  } else {
    grade = "D";
    label = "Báo động tài chính";
  }

  return {
    score: finalScore,
    grade,
    label,
    wageUtilizationPct,
    runwayMonths,
    ffpStatusLabel,
    ffpRisk,
    burdenCount,
    bargainCount,
    recommendations,
  };
}
