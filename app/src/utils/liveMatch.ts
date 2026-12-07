import type { SquadPlayer } from "../types";
import { normalizeFitnessPct } from "./fieldMeta";

// ---------------------------------------------------------------------------
// Types — Live Match 2.0 Telemetry & Touchline Assistant
// ---------------------------------------------------------------------------

export type LiveMatchPeriod = "1H" | "HT" | "2H" | "ET" | "FT";

export type LiveMatchEventType =
  | "goal"
  | "yellow"
  | "red"
  | "sub"
  | "injury"
  | "chance";

export interface LiveMatchPlayer {
  refKey: string;
  uid: number;
  name: string;
  position: string;
  side: "home" | "away";
  rating: number;
  condition: number;
  fatigue: number;
  goals: number;
  assists: number;
  yellowCards: number;
  redCard: boolean;
  isSubbedOff: boolean;
  xg: number;
  isInjured?: boolean;
}

export interface LiveMatchEvent {
  minute: number;
  type: LiveMatchEventType;
  side: "home" | "away";
  text: string;
}

export interface MomentumPoint {
  minute: number;
  /** -100..+100, positive = managed team momentum */
  value: number;
}

export interface NextMatchSummary {
  opponent: string;
  competition: string;
  date: string;
  isHome: boolean;
  venue: string;
}

export interface StandbyReadiness {
  totalPlayers: number;
  readyCount: number;
  readyPct: number;
  avgCondition: number;
  avgSharpness: number;
  injuredCount: number;
  suspendedCount: number;
  yellowCardRiskCount: number;
  fatiguedCount: number;
}

export interface LiveMatchResponse {
  ok: boolean;
  inMatch: boolean;
  status: "live" | "standby" | "offline" | string;
  error?: string;
  gameDate?: string;
  isDemo?: boolean;
  nextMatch?: NextMatchSummary | null;
  readiness?: StandbyReadiness;

  // Live scoreboard & match telemetry (when inMatch === true)
  competition?: string;
  competitionName?: string;
  competitionUid?: number;
  homeTeamUid?: number;
  awayTeamUid?: number;
  homeTeamName?: string;
  awayTeamName?: string;
  homeScore?: number;
  awayScore?: number;
  minute?: number;
  period?: LiveMatchPeriod | string;
  isHomeManaged?: boolean;
  homeXg?: number;
  awayXg?: number;
  homeShots?: number;
  awayShots?: number;
  homeShotsOnTarget?: number;
  awayShotsOnTarget?: number;
  homePossession?: number;
  awayPossession?: number;
  homeCorners?: number;
  awayCorners?: number;
  homeFouls?: number;
  awayFouls?: number;
  momentum?: MomentumPoint[];
  players?: LiveMatchPlayer[];
  events?: LiveMatchEvent[];
}

export type LiveMatchAlertKind =
  | "injury"
  | "fatigue"
  | "red_card_risk"
  | "underperforming"
  | "opponent_target"
  | "momentum_swing";

export type LiveMatchAlertSeverity = "critical" | "warning" | "opportunity";

export interface LiveMatchAlert {
  id: string;
  kind: LiveMatchAlertKind;
  severity: LiveMatchAlertSeverity;
  title: string;
  detail: string;
  suggestion: string;
  playerRefKey?: string;
  playerName?: string;
  playerUid?: number;
  side?: "home" | "away";
  canMaxFitness?: boolean;
  canHeal?: boolean;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function formatMatchPeriodLabel(period?: string): string {
  switch ((period ?? "").toUpperCase()) {
    case "1H":
      return "Hiệp 1";
    case "HT":
      return "Nghỉ giữa hiệp";
    case "2H":
      return "Hiệp 2";
    case "ET":
      return "Hiệp phụ";
    case "FT":
      return "Hết giờ";
    default:
      return "Đang đấu";
  }
}

function isDefenderOrGkPosition(position: string): boolean {
  const pos = (position ?? "").toUpperCase();
  if (!pos) return false;
  return /\b(GK|SW|DC|DR|DL|D|CB|LB|RB|FB|WB|WBR|WBL|RWB|LWB)\b/.test(
    pos.replace(/[(),/]/g, " ")
  );
}

function isHighFoulRiskRole(position: string): boolean {
  const pos = (position ?? "").toUpperCase();
  if (!pos) return false;
  return /\b(DC|DR|DL|D|CB|LB|RB|WB|WBR|WBL|DM|DMC|MC|BWM|CM)\b/.test(
    pos.replace(/[(),/]/g, " ")
  );
}

function describeOpponentFlankHint(position: string): string {
  const pos = (position ?? "").toUpperCase();
  if (pos.includes("GK")) {
    return "Thủ môn đối phương đang mất tập trung — tăng cường sút xa và gây áp lực ở các pha bóng cố định.";
  }
  if (
    /\b(DR|RB|WBR|RWB)\b/.test(pos.replace(/[(),/]/g, " ")) ||
    pos.includes("(R)") ||
    pos.includes("R)")
  ) {
    return "Đẩy mạnh tấn công sang cánh trái của bạn để khoét thẳng vào hành lang cánh phải đang hở của đối thủ.";
  }
  if (
    /\b(DL|LB|WBL|LWB)\b/.test(pos.replace(/[(),/]/g, " ")) ||
    pos.includes("(L)") ||
    pos.includes("L)")
  ) {
    return "Dồn bóng sang cánh phải của bạn để khai thác triệt để cánh trái đang đuối sức của đối thủ.";
  }
  return "Ưu tiên chọc khe trung lộ và pressing trực diện vào trung vệ đang xuống phong độ này.";
}

const SEVERITY_ORDER: Record<LiveMatchAlertSeverity, number> = {
  critical: 0,
  warning: 1,
  opportunity: 2,
};

const KIND_ORDER: Record<LiveMatchAlertKind, number> = {
  injury: 0,
  red_card_risk: 1,
  fatigue: 2,
  momentum_swing: 3,
  underperforming: 4,
  opponent_target: 5,
};

// ---------------------------------------------------------------------------
// Touchline Assistant Engine
// ---------------------------------------------------------------------------

export function analyzeLiveMatchAlerts(
  match: LiveMatchResponse
): LiveMatchAlert[] {
  if (!match || !match.inMatch) return [];

  const alerts: LiveMatchAlert[] = [];
  const managedSide: "home" | "away" =
    match.isHomeManaged === false ? "away" : "home";
  const opponentSide: "home" | "away" =
    managedSide === "home" ? "away" : "home";
  const minute = match.minute ?? 0;
  const players = Array.isArray(match.players) ? match.players : [];
  const managedFouls =
    managedSide === "home" ? (match.homeFouls ?? 0) : (match.awayFouls ?? 0);

  const activeManaged = players.filter(
    (p) => p.side === managedSide && !p.isSubbedOff && !p.redCard
  );
  const activeOpponent = players.filter(
    (p) => p.side === opponentSide && !p.isSubbedOff && !p.redCard
  );

  // 1. On-pitch Injury Alert (managed team)
  for (const p of activeManaged) {
    if (p.isInjured) {
      alerts.push({
        id: `inj-${p.refKey || p.uid || p.name}`,
        kind: "injury",
        severity: "critical",
        title: "Chấn thương trên sân",
        detail: `${p.name} (${p.position || "CT"}) đang bị đau • Thể lực ${Math.round(p.condition)}%`,
        suggestion:
          "Chữa chấn thương ngay từ HUD hoặc rút cầu thủ ra nghỉ để tránh nặng thêm.",
        playerRefKey: p.refKey,
        playerName: p.name,
        playerUid: p.uid,
        side: managedSide,
        canHeal: true,
        canMaxFitness: true,
      });
    }
  }

  // 2. Fatigue Alert — Thay người gấp (managed team condition < 70%)
  for (const p of activeManaged) {
    if (p.condition > 0 && p.condition < 70) {
      const condRounded = Math.round(p.condition);
      alerts.push({
        id: `fat-${p.refKey || p.uid || p.name}`,
        kind: "fatigue",
        severity: condRounded < 62 ? "critical" : "warning",
        title: "Thay người gấp",
        detail: `${p.name} (${p.position || "CT"}) chỉ còn ${condRounded}% thể lực`,
        suggestion:
          condRounded < 62
            ? "Nguy cơ chấn thương và hụt hơi rất cao — thay người ngay hoặc hồi 100% thể lực."
            : "Sức bền đang giảm mạnh — cân nhắc tung cầu thủ dự bị hoặc hồi thể lực.",
        playerRefKey: p.refKey,
        playerName: p.name,
        playerUid: p.uid,
        side: managedSide,
        canMaxFitness: true,
      });
    }
  }

  // 3. Red Card Risk — Nguy cơ thẻ đỏ (already on yellow + low rating or high foul risk)
  for (const p of activeManaged) {
    if (p.yellowCards >= 1) {
      const lowRating = p.rating > 0 && p.rating <= 6.7;
      const highFoulRisk =
        isHighFoulRiskRole(p.position) ||
        (p.condition > 0 && p.condition < 74) ||
        managedFouls >= 8 ||
        minute >= 55;

      if (lowRating || highFoulRisk) {
        const ratingStr = p.rating > 0 ? p.rating.toFixed(1) : "—";
        const critical =
          (p.rating > 0 && p.rating <= 6.5) ||
          (p.condition > 0 && p.condition < 68);
        alerts.push({
          id: `red-${p.refKey || p.uid || p.name}`,
          kind: "red_card_risk",
          severity: critical ? "critical" : "warning",
          title: "Nguy cơ thẻ đỏ",
          detail: `${p.name} đã nhận thẻ vàng • Điểm ${ratingStr} • Thể lực ${Math.round(p.condition)}%`,
          suggestion:
            "Bật 'Ease Off Tackles' (Giảm vào bóng quyết liệt) hoặc rút ra để tránh thẻ vàng thứ hai.",
          playerRefKey: p.refKey,
          playerName: p.name,
          playerUid: p.uid,
          side: managedSide,
          canMaxFitness: p.condition > 0 && p.condition < 82,
        });
      }
    }
  }

  // 4. Underperforming — Phong độ kém (rating > 0 && rating <= 6.3 after minute 50)
  if (minute >= 50) {
    for (const p of activeManaged) {
      if (p.rating > 0 && p.rating <= 6.3) {
        alerts.push({
          id: `perf-${p.refKey || p.uid || p.name}`,
          kind: "underperforming",
          severity: p.rating <= 6.0 ? "critical" : "warning",
          title: "Phong độ kém",
          detail: `${p.name} (${p.position || "CT"}) đang chấm ${p.rating.toFixed(1)} ở phút ${minute}'`,
          suggestion:
            "Điều chỉnh vai trò chiến thuật, hô 'Demand More' hoặc thay nhân tố mới tạo đột biến.",
          playerRefKey: p.refKey,
          playerName: p.name,
          playerUid: p.uid,
          side: managedSide,
          canMaxFitness: p.condition > 0 && p.condition < 80,
        });
      }
    }
  }

  // 5. Opponent Target — Điểm yếu đối thủ đang lộ (opponent defender/GK <= 6.4 or condition < 68%)
  for (const opp of activeOpponent) {
    if (!isDefenderOrGkPosition(opp.position)) continue;
    const weakRating = opp.rating > 0 && opp.rating <= 6.4;
    const weakCond = opp.condition > 0 && opp.condition < 68;
    if (weakRating || weakCond) {
      const reasons: string[] = [];
      if (weakRating) reasons.push(`điểm ${opp.rating.toFixed(1)}`);
      if (weakCond) reasons.push(`thể lực ${Math.round(opp.condition)}%`);
      alerts.push({
        id: `opp-${opp.refKey || opp.uid || opp.name}`,
        kind: "opponent_target",
        severity: "opportunity",
        title: "Điểm yếu đối thủ đang lộ",
        detail: `${opp.name} (${opp.position}) bên đối thủ đang gặp vấn đề (${reasons.join(" • ")})`,
        suggestion: describeOpponentFlankHint(opp.position),
        playerName: opp.name,
        playerUid: opp.uid,
        side: opponentSide,
      });
    }
  }

  // 6. Momentum Swing — Cảnh báo mất thế trận (last 3 momentum points strongly negative < -35)
  const momentum = Array.isArray(match.momentum) ? match.momentum : [];
  if (momentum.length >= 3) {
    const last3 = momentum.slice(-3);
    const allStronglyNegative = last3.every((pt) => pt.value < -35);
    const avgLast3 =
      (last3[0].value + last3[1].value + last3[2].value) / 3;
    if (allStronglyNegative || (avgLast3 < -35 && last3[2].value < -35)) {
      alerts.push({
        id: `mom-${last3[2].minute}`,
        kind: "momentum_swing",
        severity: "critical",
        title: "Cảnh báo mất thế trận",
        detail: `3 nhịp gần nhất bị ép sân liên tục (chỉ số thế trận TB ${Math.round(avgLast3)})`,
        suggestion:
          "Thu hẹp cự ly tuyến giữa, giảm nhịp độ cầm bóng và hô 'Encourage' hoặc 'Demand More' ngay!",
        side: managedSide,
      });
    }
  }

  return alerts.sort((a, b) => {
    const sevDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return KIND_ORDER[a.kind] - KIND_ORDER[b.kind];
  });
}

// ---------------------------------------------------------------------------
// Standby Pre-Match Readiness Builder
// ---------------------------------------------------------------------------

export function computeStandbyReadiness(squad: SquadPlayer[]): StandbyReadiness {
  const list = Array.isArray(squad) ? squad : [];
  const totalPlayers = list.length;
  if (totalPlayers === 0) {
    return {
      totalPlayers: 0,
      readyCount: 0,
      readyPct: 0,
      avgCondition: 0,
      avgSharpness: 0,
      injuredCount: 0,
      suspendedCount: 0,
      yellowCardRiskCount: 0,
      fatiguedCount: 0,
    };
  }

  let condSum = 0;
  let condCount = 0;
  let sharpSum = 0;
  let sharpCount = 0;
  let readyCount = 0;
  let injuredCount = 0;
  let suspendedCount = 0;
  let fatiguedCount = 0;

  for (const p of list) {
    const injured = Boolean(p.isInjured) || Boolean(p.injuryText?.trim());
    const suspended = (p.suspensions ?? 0) > 0;
    const cond = normalizeFitnessPct(p.condition);
    const sharp = normalizeFitnessPct(p.sharpness);
    const fatigued =
      (p.fatigue ?? 0) >= 220 || (cond !== null && cond > 0 && cond < 75);

    if (injured) injuredCount++;
    if (suspended) suspendedCount++;
    if (fatigued) fatiguedCount++;

    if (cond !== null && cond > 0) {
      condSum += cond;
      condCount++;
    }
    if (sharp !== null && sharp > 0) {
      sharpSum += sharp;
      sharpCount++;
    }

    if (!injured && !suspended && cond !== null && cond >= 85) {
      readyCount++;
    }
  }

  const avgCondition = condCount > 0 ? Math.round(condSum / condCount) : 0;
  const avgSharpness = sharpCount > 0 ? Math.round(sharpSum / sharpCount) : 0;
  const readyPct = Math.round((readyCount / totalPlayers) * 100);

  return {
    totalPlayers,
    readyCount,
    readyPct,
    avgCondition,
    avgSharpness,
    injuredCount,
    suspendedCount,
    yellowCardRiskCount: suspendedCount,
    fatiguedCount,
  };
}

export function buildStandbyLiveMatchFromSquad(
  squad: SquadPlayer[],
  clubName: string,
  gameDate: string
): LiveMatchResponse {
  const readiness = computeStandbyReadiness(squad);
  return {
    ok: true,
    inMatch: false,
    status: "standby",
    gameDate: gameDate || "",
    homeTeamName: clubName || "CLB của bạn",
    nextMatch: null,
    readiness,
  };
}

// ---------------------------------------------------------------------------
// Optional Demo Mode Generator (for previewing Live Match 2.0 between matches)
// ---------------------------------------------------------------------------

const DEMO_FALLBACK_HOME: Array<{ name: string; position: string }> = [
  { name: "D. Raya", position: "GK" },
  { name: "B. White", position: "DR" },
  { name: "W. Saliba", position: "DC" },
  { name: "Gabriel", position: "DC" },
  { name: "J. Timber", position: "DL" },
  { name: "D. Rice", position: "DM" },
  { name: "M. Ødegaard", position: "MC" },
  { name: "M. Merino", position: "MC" },
  { name: "B. Saka", position: "AMR" },
  { name: "L. Trossard", position: "AML" },
  { name: "K. Havertz", position: "ST" },
];

const DEMO_OPPONENT_XI: Array<{
  name: string;
  position: string;
  rating: number;
  condition: number;
  goals?: number;
  assists?: number;
  yellowCards?: number;
  xg?: number;
}> = [
  { name: "Ederson", position: "GK", rating: 6.7, condition: 91 },
  { name: "K. Walker", position: "DR", rating: 6.1, condition: 63, yellowCards: 1 },
  { name: "R. Dias", position: "DC", rating: 7.0, condition: 79 },
  { name: "M. Akanji", position: "DC", rating: 6.8, condition: 77 },
  { name: "J. Gvardiol", position: "DL", rating: 6.6, condition: 74 },
  { name: "Rodri", position: "DM", rating: 7.4, condition: 75, assists: 1 },
  { name: "B. Silva", position: "MC", rating: 7.1, condition: 72 },
  { name: "K. De Bruyne", position: "AMC", rating: 7.3, condition: 70, xg: 0.24 },
  { name: "P. Foden", position: "AMR", rating: 6.9, condition: 76, xg: 0.21 },
  { name: "J. Doku", position: "AML", rating: 6.7, condition: 73, xg: 0.14 },
  { name: "E. Haaland", position: "ST", rating: 7.6, condition: 81, goals: 1, xg: 0.58 },
];

export function createDemoLiveMatch(
  squad: SquadPlayer[],
  clubName: string
): LiveMatchResponse {
  const safeClub = (clubName || "").trim() || "CLB của bạn";
  const opponentName = safeClub.toLowerCase().includes("city")
    ? "Real Madrid"
    : "Manchester City";

  // Pick up to 11 active squad players sorted by CA (prefer 1 GK + 10 outfield)
  const healthySquad = [...(Array.isArray(squad) ? squad : [])].sort(
    (a, b) => (b.ca ?? 0) - (a.ca ?? 0)
  );
  const gk = healthySquad.find(
    (p) => p.isGoalkeeper || (p.position ?? "").toUpperCase().includes("GK")
  );
  const outfield = healthySquad
    .filter((p) => p !== gk)
    .slice(0, gk ? 10 : 11);
  const chosenSquad = gk ? [gk, ...outfield] : outfield;

  // Templates calibrated to demonstrate every Touchline Assistant rule clearly
  const homeTemplates: Array<{
    rating: number;
    condition: number;
    fatigue: number;
    goals: number;
    assists: number;
    yellowCards: number;
    xg: number;
  }> = [
    { rating: 7.1, condition: 92, fatigue: 70, goals: 0, assists: 0, yellowCards: 0, xg: 0 },
    { rating: 7.2, condition: 79, fatigue: 165, goals: 0, assists: 1, yellowCards: 0, xg: 0.04 },
    { rating: 7.4, condition: 81, fatigue: 150, goals: 0, assists: 0, yellowCards: 0, xg: 0.08 },
    { rating: 6.5, condition: 73, fatigue: 210, goals: 0, assists: 0, yellowCards: 1, xg: 0.05 }, // Red card risk!
    { rating: 6.9, condition: 76, fatigue: 190, goals: 0, assists: 0, yellowCards: 0, xg: 0.03 },
    { rating: 7.3, condition: 64, fatigue: 295, goals: 0, assists: 0, yellowCards: 1, xg: 0.11 }, // Fatigue + yellow!
    { rating: 7.8, condition: 75, fatigue: 195, goals: 1, assists: 0, yellowCards: 0, xg: 0.42 },
    { rating: 6.2, condition: 67, fatigue: 265, goals: 0, assists: 0, yellowCards: 0, xg: 0.09 }, // Underperforming + fatigue!
    { rating: 7.9, condition: 77, fatigue: 185, goals: 1, assists: 1, yellowCards: 0, xg: 0.56 },
    { rating: 6.8, condition: 74, fatigue: 205, goals: 0, assists: 0, yellowCards: 0, xg: 0.18 },
    { rating: 7.1, condition: 78, fatigue: 180, goals: 0, assists: 0, yellowCards: 0, xg: 0.32 },
  ];

  const homePlayers: LiveMatchPlayer[] = homeTemplates.map((tpl, idx) => {
    const real = chosenSquad[idx];
    const fb = DEMO_FALLBACK_HOME[idx];
    return {
      refKey: real?.refKey || `demo_home_${idx}`,
      uid: real?.uid ?? 900001 + idx,
      name: real?.name || fb.name,
      position: real?.position || fb.position,
      side: "home",
      rating: tpl.rating,
      condition: tpl.condition,
      fatigue: tpl.fatigue,
      goals: tpl.goals,
      assists: tpl.assists,
      yellowCards: tpl.yellowCards,
      redCard: false,
      isSubbedOff: false,
      xg: tpl.xg,
      isInjured: false,
    };
  });

  const awayPlayers: LiveMatchPlayer[] = DEMO_OPPONENT_XI.map((opp, idx) => ({
    refKey: `demo_away_${idx}`,
    uid: 950001 + idx,
    name: opp.name,
    position: opp.position,
    side: "away",
    rating: opp.rating,
    condition: opp.condition,
    fatigue: Math.round((100 - opp.condition) * 8),
    goals: opp.goals ?? 0,
    assists: opp.assists ?? 0,
    yellowCards: opp.yellowCards ?? 0,
    redCard: false,
    isSubbedOff: false,
    xg: opp.xg ?? 0,
    isInjured: false,
  }));

  const scorer1 = homePlayers[8]?.name || "Tiền đạo cánh";
  const scorer2 = homePlayers[6]?.name || "Tiền vệ trung tâm";
  const bookedDef = homePlayers[3]?.name || "Trung vệ";
  const bookedMid = homePlayers[5]?.name || "Tiền vệ trụ";

  const momentum: MomentumPoint[] = [
    { minute: 3, value: 24 },
    { minute: 6, value: 42 },
    { minute: 10, value: 18 },
    { minute: 14, value: -16 },
    { minute: 18, value: 58 },
    { minute: 22, value: 74 },
    { minute: 26, value: 30 },
    { minute: 30, value: -28 },
    { minute: 34, value: -52 },
    { minute: 38, value: -18 },
    { minute: 42, value: 36 },
    { minute: 45, value: 22 },
    { minute: 49, value: 48 },
    { minute: 53, value: 66 },
    { minute: 57, value: 24 },
    { minute: 60, value: -22 },
    { minute: 63, value: -39 },
    { minute: 66, value: -46 },
    { minute: 68, value: -54 },
  ];

  const events: LiveMatchEvent[] = [
    {
      minute: 22,
      type: "goal",
      side: "home",
      text: `${scorer1} dứt điểm chéo góc mở tỷ số (1-0)`,
    },
    {
      minute: 34,
      type: "goal",
      side: "away",
      text: "E. Haaland đệm bóng cận thành gỡ hòa (1-1)",
    },
    {
      minute: 41,
      type: "yellow",
      side: "home",
      text: `${bookedDef} nhận thẻ vàng sau pha cản phá`,
    },
    {
      minute: 53,
      type: "goal",
      side: "home",
      text: `${scorer2} cứa lòng đẹp mắt nâng tỷ số (2-1)`,
    },
    {
      minute: 61,
      type: "yellow",
      side: "home",
      text: `${bookedMid} phạm lỗi chiến thuật giữa sân`,
    },
    {
      minute: 65,
      type: "yellow",
      side: "away",
      text: "K. Walker nhận thẻ vàng vì kéo áo ở biên phải",
    },
  ];

  return {
    ok: true,
    inMatch: true,
    status: "live",
    isDemo: true,
    homeTeamName: safeClub,
    awayTeamName: opponentName,
    homeScore: 2,
    awayScore: 1,
    minute: 68,
    period: "2H",
    isHomeManaged: true,
    homeXg: 1.88,
    awayXg: 1.17,
    homeShots: 14,
    awayShots: 9,
    homeShotsOnTarget: 6,
    awayShotsOnTarget: 4,
    homePossession: 56,
    awayPossession: 44,
    homeCorners: 6,
    awayCorners: 3,
    homeFouls: 10,
    awayFouls: 11,
    momentum,
    players: [...homePlayers, ...awayPlayers],
    events,
  };
}
