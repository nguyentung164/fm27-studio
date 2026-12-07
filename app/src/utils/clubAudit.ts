import type { ClubAuditPlayer, SquadPlayer } from "../types";
import {
  effectivePotential,
  formatIsoDateDisplay,
  formatPotentialBadge,
  normalizeFitnessPct,
} from "./fieldMeta";
import { formatMoney, normalizeSearch } from "./text";

// ---------------------------------------------------------------------------
// FM27 Club Audit ("Bác sĩ CLB") — Save Health & Squad Risk Diagnostics
// ---------------------------------------------------------------------------

export type AuditIssueSeverity = "critical" | "warning" | "info";

export type AuditIssueCategory =
  | "contract"
  | "injury_risk"
  | "medical"
  | "clause"
  | "morale"
  | "wage";

export type AuditQuickAction =
  | "extend_contract"
  | "peak_fitness"
  | "heal_injury"
  | "remove_ban"
  | "clear_unhappiness"
  | "open_editor";

export interface ClubAuditIssue {
  id: string;
  category: AuditIssueCategory;
  severity: AuditIssueSeverity;
  playerRefKey: string;
  playerUid: number;
  playerName: string;
  position: string;
  title: string;
  detail: string;
  quickAction?: AuditQuickAction;
}

export interface ClubAuditReport {
  hasData: boolean;
  healthScore: number;
  grade: "A+" | "A" | "B" | "C" | "D";
  summary: {
    critical: number;
    warning: number;
    info: number;
    totalPlayers: number;
  };
  issues: ClubAuditIssue[];
}

export const AUDIT_CATEGORY_LABELS: Readonly<Record<AuditIssueCategory, string>> =
  {
    contract: "Hợp đồng",
    medical: "Y tế & Án phạt",
    injury_risk: "Thể lực & Chấn thương",
    clause: "Phí giải phóng",
    morale: "Tinh thần",
    wage: "Quỹ lương",
  };

const SEVERITY_RANK: Readonly<Record<AuditIssueSeverity, number>> = {
  critical: 0,
  warning: 1,
  info: 2,
};

const CATEGORY_RANK: Readonly<Record<AuditIssueCategory, number>> = {
  medical: 0,
  contract: 1,
  clause: 2,
  injury_risk: 3,
  morale: 4,
  wage: 5,
};

const LOW_MORALE_TEXT_RX =
  /\b(abysmal|very poor|poor|fairly poor|low|terrible|rat te|rat kem|te|kem|thap|sa sut)\b/i;
const VERY_LOW_MORALE_TEXT_RX =
  /\b(abysmal|very poor|terrible|rat te|rat kem)\b/i;

function parseWageAmount(raw: string | number | undefined): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  }
  if (typeof raw !== "string") return 0;
  const cleaned = raw.trim().replace(/,/g, "");
  if (!cleaned) return 0;
  const m = cleaned.match(/(\d+(?:\.\d+)?)\s*([kmb])?/i);
  if (!m) return 0;
  const base = Number(m[1]);
  if (!Number.isFinite(base) || base <= 0) return 0;
  const suffix = (m[2] ?? "").toLowerCase();
  if (suffix === "b") return Math.round(base * 1_000_000_000);
  if (suffix === "m") return Math.round(base * 1_000_000);
  if (suffix === "k") return Math.round(base * 1_000);
  return Math.round(base);
}

function adaptFallbackSquad(squad: SquadPlayer[]): ClubAuditPlayer[] {
  return squad.map((sp) => ({
    refKey: sp.refKey,
    uid: sp.uid,
    name: sp.name,
    age: typeof sp.age === "number" ? sp.age : 0,
    position: sp.position ?? "",
    ca: typeof sp.ca === "number" ? sp.ca : 0,
    pa: typeof sp.pa === "number" ? sp.pa : 0,
    condition: typeof sp.condition === "number" ? sp.condition : -1,
    sharpness: typeof sp.sharpness === "number" ? sp.sharpness : -1,
    fatigue: typeof sp.fatigue === "number" ? sp.fatigue : 0,
    morale: typeof sp.morale === "number" ? sp.morale : 15,
    moraleText: sp.moraleText ?? "",
    isInjured: Boolean(sp.isInjured),
    injuryText: sp.injuryText ?? "",
    suspensions: typeof sp.suspensions === "number" ? sp.suspensions : 0,
    injuryProneness: 0,
    wage: parseWageAmount(sp.wage),
    marketValue: 0,
    valueText: sp.value ?? "",
    releaseClause: 0,
    contractExpiry: sp.contractExpiry ?? "",
    // Unknown in fallbackSquad (avoid comparing in-game expiry against real-world clock)
    contractMonthsLeft: -1,
    willLeave: false,
    unhappy: false,
  }));
}

function computeMedian(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function formatExpiry(raw: string): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "chưa rõ";
  return formatIsoDateDisplay(trimmed);
}

function scoreToGrade(score: number): ClubAuditReport["grade"] {
  if (score >= 92) return "A+";
  if (score >= 85) return "A";
  if (score >= 70) return "B";
  if (score >= 50) return "C";
  return "D";
}

/**
 * Computes a complete squad risk audit ("Bác sĩ CLB") across 6 FM27 domains:
 * contract expiry / Bosman risk, medical & bans, fatigue / injury risk,
 * low release clauses, morale / unhappiness, and wage efficiency.
 * Gracefully falls back to `fallbackSquad` when `/api/club/audit` is unavailable.
 */
export function computeClubAuditReport(
  players: ClubAuditPlayer[],
  fallbackSquad?: SquadPlayer[],
  currencySymbol = "£"
): ClubAuditReport {
  const source: ClubAuditPlayer[] =
    Array.isArray(players) && players.length > 0
      ? players
      : Array.isArray(fallbackSquad) && fallbackSquad.length > 0
      ? adaptFallbackSquad(fallbackSquad)
      : [];

  if (source.length === 0) {
    return {
      hasData: false,
      healthScore: 0,
      grade: "D",
      summary: {
        critical: 0,
        warning: 0,
        info: 0,
        totalPlayers: 0,
      },
      issues: [],
    };
  }

  const positiveWages = source
    .map((p) => p.wage)
    .filter((w) => Number.isFinite(w) && w > 0);
  const avgWage =
    positiveWages.length > 0
      ? positiveWages.reduce((s, w) => s + w, 0) / positiveWages.length
      : 0;
  const medianWage = computeMedian(positiveWages);

  const positiveCas = source
    .map((p) => p.ca)
    .filter((c) => Number.isFinite(c) && c > 0);
  const avgCa =
    positiveCas.length > 0
      ? positiveCas.reduce((s, c) => s + c, 0) / positiveCas.length
      : 0;

  const caByUid = new Map<number, number>();
  const issues: ClubAuditIssue[] = [];

  for (const p of source) {
    caByUid.set(p.uid, p.ca ?? 0);
    const effPa = effectivePotential(p.pa);
    const paDisplay = formatPotentialBadge(p.pa).label;

    // 1. Contract expiry & Bosman risk
    const hasMonths =
      typeof p.contractMonthsLeft === "number" &&
      Number.isFinite(p.contractMonthsLeft) &&
      p.contractMonthsLeft >= 0;

    if (p.willLeave || (hasMonths && p.contractMonthsLeft <= 6)) {
      const important = p.willLeave || p.ca >= 120 || effPa >= 145;
      const severity: AuditIssueSeverity = important ? "critical" : "warning";
      const monthsText = hasMonths ? `còn ${p.contractMonthsLeft} tháng` : "sắp hết hạn";
      issues.push({
        id: `contract::${p.uid}::expiring`,
        category: "contract",
        severity,
        playerRefKey: p.refKey,
        playerUid: p.uid,
        playerName: p.name,
        position: p.position,
        title: p.willLeave
          ? "Sắp rời CLB tự do (Bosman)"
          : "Hợp đồng sắp hết hạn",
        detail: `Hợp đồng ${monthsText} (${formatExpiry(
          p.contractExpiry
        )}) — CA ${p.ca}/PA ${paDisplay}. Nguy cơ bị CLB khác ký miễn phí.`,
        quickAction: "extend_contract",
      });
    } else if (hasMonths && p.contractMonthsLeft <= 12) {
      const severity: AuditIssueSeverity =
        p.ca >= 125 || effPa >= 145 ? "warning" : "info";
      issues.push({
        id: `contract::${p.uid}::final_year`,
        category: "contract",
        severity,
        playerRefKey: p.refKey,
        playerUid: p.uid,
        playerName: p.name,
        position: p.position,
        title: `Hợp đồng còn ${p.contractMonthsLeft} tháng`,
        detail: `Hết hạn ${formatExpiry(
          p.contractExpiry
        )} (CA ${p.ca}/PA ${paDisplay}) — nên gia hạn sớm để tránh mất giá trị.`,
        quickAction: "extend_contract",
      });
    }

    // 2. Medical & Suspensions
    if (p.isInjured) {
      const severity: AuditIssueSeverity = p.ca >= 130 ? "critical" : "warning";
      issues.push({
        id: `medical::${p.uid}::injury`,
        category: "medical",
        severity,
        playerRefKey: p.refKey,
        playerUid: p.uid,
        playerName: p.name,
        position: p.position,
        title: "Đang chấn thương",
        detail: p.injuryText?.trim()
          ? `${p.injuryText.trim()} — không thể ra sân thi đấu.`
          : "Cầu thủ đang gặp chấn thương, cần hồi phục y tế.",
        quickAction: "heal_injury",
      });
    }

    if (p.suspensions > 0) {
      const severity: AuditIssueSeverity =
        p.suspensions >= 3 && p.ca >= 130 ? "critical" : "warning";
      issues.push({
        id: `medical::${p.uid}::ban`,
        category: "medical",
        severity,
        playerRefKey: p.refKey,
        playerUid: p.uid,
        playerName: p.name,
        position: p.position,
        title: `Đang bị treo giò (${p.suspensions} trận)`,
        detail: `Vắng mặt ${p.suspensions} trận đấu tới do án phạt thẻ/kỷ luật.`,
        quickAction: "remove_ban",
      });
    }

    // 3. Fatigue, Overload & Injury Proneness Risk (fit players only)
    if (!p.isInjured) {
      const condPct = normalizeFitnessPct(p.condition);
      const sharpPct = normalizeFitnessPct(p.sharpness);
      const hasCondition = condPct !== null && condPct > 0;
      const hasSharpness = sharpPct !== null && sharpPct > 0;
      const highFatigue = p.fatigue >= 450;
      const lowCondition = hasCondition && condPct < 72;
      const fragileUnderLoad =
        p.injuryProneness >= 15 &&
        (p.fatigue >= 200 || (hasCondition && condPct < 82));

      if (highFatigue || lowCondition || fragileUnderLoad) {
        const severe =
          p.fatigue >= 500 ||
          (hasCondition && condPct < 65) ||
          (p.injuryProneness >= 15 && p.fatigue >= 300);
        const parts: string[] = [];
        if (hasCondition && condPct < 85) {
          parts.push(`Thể lực ${condPct}%`);
        }
        if (p.fatigue >= 200) {
          parts.push(`Mệt mỏi ${p.fatigue}`);
        }
        if (p.injuryProneness >= 14) {
          parts.push(`Dễ chấn thương ${p.injuryProneness}/20`);
        }
        issues.push({
          id: `injury_risk::${p.uid}::overload`,
          category: "injury_risk",
          severity: severe ? "critical" : "warning",
          playerRefKey: p.refKey,
          playerUid: p.uid,
          playerName: p.name,
          position: p.position,
          title: "Quá tải & nguy cơ chấn thương cao",
          detail: `${parts.join(" · ")} — cần nghỉ ngơi hoặc hồi phục thể lực ngay.`,
          quickAction: "peak_fitness",
        });
      } else if (p.injuryProneness >= 16 && p.ca >= 120) {
        issues.push({
          id: `injury_risk::${p.uid}::fragile`,
          category: "injury_risk",
          severity: p.injuryProneness >= 18 ? "warning" : "info",
          playerRefKey: p.refKey,
          playerUid: p.uid,
          playerName: p.name,
          position: p.position,
          title: `Thể trạng dễ chấn thương (${p.injuryProneness}/20)`,
          detail: `Chỉ số dễ chấn thương ẩn ở mức ${p.injuryProneness}/20 — nên xoay tua hợp lý.`,
          quickAction: "open_editor",
        });
      } else if (hasSharpness && sharpPct < 60 && p.ca >= 125) {
        issues.push({
          id: `injury_risk::${p.uid}::sharpness`,
          category: "injury_risk",
          severity: "info",
          playerRefKey: p.refKey,
          playerUid: p.uid,
          playerName: p.name,
          position: p.position,
          title: `Thiếu cảm giác bóng (${sharpPct}%)`,
          detail: `Độ sắc bén trận đấu chỉ đạt ${sharpPct}% — nên cho đá giao hữu hoặc hồi phục.`,
          quickAction: "peak_fitness",
        });
      }
    }

    // 4. Release Clause Trap (clause <= market value)
    if (p.releaseClause > 0 && p.marketValue > 0) {
      if (p.releaseClause < p.marketValue * 0.85) {
        const critical =
          p.releaseClause < p.marketValue * 0.65 || p.ca >= 140 || effPa >= 160;
        issues.push({
          id: `clause::${p.uid}::low_clause`,
          category: "clause",
          severity: critical ? "critical" : "warning",
          playerRefKey: p.refKey,
          playerUid: p.uid,
          playerName: p.name,
          position: p.position,
          title: "Điều khoản giải phóng quá thấp",
          detail: `Phí giải phóng ${formatMoney(
            p.releaseClause,
            currencySymbol
          )} thấp hơn giá trị thị trường ${formatMoney(
            p.marketValue,
            currencySymbol
          )} — nguy cơ bị kích hoạt phá vỡ hợp đồng.`,
          quickAction: "open_editor",
        });
      } else if (p.releaseClause <= p.marketValue) {
        const severity: AuditIssueSeverity =
          p.ca >= 135 || effPa >= 155 ? "warning" : "info";
        issues.push({
          id: `clause::${p.uid}::matched_clause`,
          category: "clause",
          severity,
          playerRefKey: p.refKey,
          playerUid: p.uid,
          playerName: p.name,
          position: p.position,
          title: "Phí giải phóng ngang giá thị trường",
          detail: `Điều khoản ${formatMoney(
            p.releaseClause,
            currencySymbol
          )} so với giá trị ${formatMoney(
            p.marketValue,
            currencySymbol
          )} — nên đàm phán nâng mức phí bảo vệ.`,
          quickAction: "open_editor",
        });
      }
    }

    // 5. Morale & Unhappiness (calibrated so preseason morale >= 7 / "Ổn" emits NO false positives)
    const normMoraleText = normalizeSearch(p.moraleText ?? "");
    const hasVeryLowMorale =
      (p.morale > 0 && p.morale <= 4) ||
      (p.morale === 0 && VERY_LOW_MORALE_TEXT_RX.test(normMoraleText));
    const hasBelowAvgMorale =
      (p.morale >= 5 && p.morale <= 6) ||
      (p.morale === 0 && !hasVeryLowMorale && LOW_MORALE_TEXT_RX.test(normMoraleText));

    if (p.unhappy) {
      const severity: AuditIssueSeverity =
        p.ca >= 130 || hasVeryLowMorale ? "critical" : "warning";
      const moraleLabel = p.moraleText?.trim() || `${p.morale}/20`;
      issues.push({
        id: `morale::${p.uid}::unhappy`,
        category: "morale",
        severity,
        playerRefKey: p.refKey,
        playerUid: p.uid,
        playerName: p.name,
        position: p.position,
        title: "Cầu thủ đang bất mãn",
        detail: `Đang có vấn đề tâm lý (Tinh thần: ${moraleLabel}) — có thể ảnh hưởng xấu đến phòng thay đồ.`,
        quickAction: "clear_unhappiness",
      });
    } else if (hasVeryLowMorale) {
      const moraleLabel = p.moraleText?.trim() || `${p.morale}/20`;
      issues.push({
        id: `morale::${p.uid}::low_morale`,
        category: "morale",
        severity: "warning",
        playerRefKey: p.refKey,
        playerUid: p.uid,
        playerName: p.name,
        position: p.position,
        title: `Tinh thần xuống thấp (${moraleLabel})`,
        detail: "Tinh thần thi đấu rất thấp, dễ ảnh hưởng trực tiếp tới phong độ trên sân.",
        quickAction: "clear_unhappiness",
      });
    } else if (hasBelowAvgMorale) {
      const moraleLabel = p.moraleText?.trim() || `${p.morale}/20`;
      issues.push({
        id: `morale::${p.uid}::low_morale`,
        category: "morale",
        severity: "info",
        playerRefKey: p.refKey,
        playerUid: p.uid,
        playerName: p.name,
        position: p.position,
        title: `Tinh thần chưa cao (${moraleLabel})`,
        detail: "Tinh thần dưới mức trung bình — nên khích lệ để sớm lấy lại sự hưng phấn.",
        quickAction: "clear_unhappiness",
      });
    }

    // 6. Wage Efficiency / Overpaid Deadwood
    if (p.wage > 0 && p.ca > 0) {
      const relativeOverpay =
        positiveWages.length >= 4 &&
        p.wage >= Math.max(avgWage * 1.4, medianWage * 1.6) &&
        p.ca < avgCa - 8;
      const ageingOverpay =
        positiveWages.length >= 4 &&
        p.age >= 32 &&
        p.wage >= Math.max(avgWage * 1.25, 40_000) &&
        p.ca <= avgCa;
      const absoluteOverpay = p.wage >= 100_000 && p.ca < 130;

      if (relativeOverpay || ageingOverpay || absoluteOverpay) {
        const heavy =
          (avgWage > 0 && p.wage >= avgWage * 1.8 && p.ca < avgCa - 10) ||
          (p.wage >= 150_000 && p.ca < 130);
        issues.push({
          id: `wage::${p.uid}::overpaid`,
          category: "wage",
          severity: heavy ? "warning" : "info",
          playerRefKey: p.refKey,
          playerUid: p.uid,
          playerName: p.name,
          position: p.position,
          title: "Lương cao hơn năng lực đóng góp",
          detail: `Nhận ${formatMoney(
            p.wage,
            currencySymbol
          )}/tuần (CA ${p.ca}${p.age > 0 ? `, ${p.age} tuổi` : ""}) so với mặt bằng CLB (${formatMoney(
            Math.round(avgWage),
            currencySymbol
          )}/tuần).`,
          quickAction: "open_editor",
        });
      }
    }
  }

  // Sort strictly: critical -> warning -> info, then category priority, then CA desc
  issues.sort((a, b) => {
    const sevDiff = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
    if (sevDiff !== 0) return sevDiff;
    const catDiff = CATEGORY_RANK[a.category] - CATEGORY_RANK[b.category];
    if (catDiff !== 0) return catDiff;
    const caDiff = (caByUid.get(b.playerUid) ?? 0) - (caByUid.get(a.playerUid) ?? 0);
    if (caDiff !== 0) return caDiff;
    return a.playerName.localeCompare(b.playerName);
  });

  let critical = 0;
  let warning = 0;
  let info = 0;
  for (const issue of issues) {
    if (issue.severity === "critical") critical += 1;
    else if (issue.severity === "warning") warning += 1;
    else info += 1;
  }

  // Calibrated diminishing/capped penalty curve:
  // 0 issues = 100 (A+), 7 critical injuries ~= -39 pts instead of collapsing straight to 0.
  const critPenalty =
    critical > 0
      ? Math.min(48, Math.round(48 * (1 - Math.exp(-critical / 4.2))))
      : 0;
  const warnPenalty =
    warning > 0
      ? Math.min(28, Math.round(28 * (1 - Math.exp(-warning / 6.5))))
      : 0;
  const infoPenalty =
    info > 0
      ? Math.min(14, Math.round(14 * (1 - Math.exp(-info / 8.0))))
      : 0;

  const totalPenalty = critPenalty + warnPenalty + infoPenalty;
  const healthScore =
    totalPenalty === 0
      ? 100
      : Math.max(10, Math.min(100, Math.round(100 - totalPenalty)));

  return {
    hasData: true,
    healthScore,
    grade: scoreToGrade(healthScore),
    summary: {
      critical,
      warning,
      info,
      totalPlayers: source.length,
    },
    issues,
  };
}
