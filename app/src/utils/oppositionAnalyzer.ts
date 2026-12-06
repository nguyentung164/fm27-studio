import type { OppositionPlayer, OppositionScoutResponse } from "../types";
import { normalizeFitnessPct } from "./fieldMeta";
import { normalizeSearch } from "./text";

// ---------------------------------------------------------------------------
// FM27 Opposition Scout & Pre-Match Tactical Analyzer
// ---------------------------------------------------------------------------

export type OppositionLine = "GK" | "DEF" | "MID" | "ATT";

export interface OppositionBestXISlot {
  line: OppositionLine;
  player: OppositionPlayer;
  naturalFit: boolean;
  isAvailable: boolean;
}

export interface OppositionWeaknessTag {
  attr: "composure" | "concentration" | "bravery";
  label: string;
  value: number;
  tip: string;
}

export interface OppositionWeakLink {
  player: OppositionPlayer;
  mentalComposite: number;
  inBestXI: boolean;
  weaknesses: OppositionWeaknessTag[];
}

export interface OppositionKeyThreat {
  player: OppositionPlayer;
  threatScore: number;
  inBestXI: boolean;
  threatTags: string[];
  counterTip: string;
}

export interface OppositionAbsentee {
  player: OppositionPlayer;
  reason: "injured" | "suspended" | "both";
  detail: string;
}

export interface OppositionAlerts {
  absentees: OppositionAbsentee[];
  fatigued: OppositionPlayer[];
  cardProne: OppositionPlayer[];
}

export type OppositionDangerLevel = "extreme" | "high" | "moderate" | "low";

export interface OppositionAnalysis {
  club: OppositionScoutResponse["club"];
  totalPlayers: number;
  availableCount: number;
  bestXI: OppositionBestXISlot[];
  bestXIAvgCa: number;
  weakLinks: OppositionWeakLink[];
  keyThreats: OppositionKeyThreat[];
  alerts: OppositionAlerts;
  dangerScore: number;
  dangerLevel: OppositionDangerLevel;
  dangerLabel: string;
  tacticalTips: string[];
}

interface PositionFlags {
  isGk: boolean;
  isDef: boolean;
  isMid: boolean;
  isCentralMid: boolean;
  isWideAm: boolean;
  isNaturalSt: boolean;
}

const GK_POS_RX = /\b(gk|tm|thu mon|goalkeeper)\b/i;
const DEF_POS_RX =
  /(?:^|[\s,/])(?:d|dc|dl|dr|wb|wbl|wbr|sw|cb|lb|rb|hv|hvc|hau ve|trung ve)(?=$|[\s,/(])/i;
const MID_POS_RX =
  /(?:^|[\s,/])(?:dm|m|mc|ml|mr|am|amc|aml|amr|cm|cdm|cam|tv|tvpn|tvtc|tien ve)(?=$|[\s,/(])/i;
const CENTRAL_MID_RX =
  /(?:^|[\s,/])(?:dm|mc|cm|cdm|tvpn)(?=$|[\s,/(])|(?:^|[\s,/])(?:m|tv)\s*\([^)]*c[^)]*\)|(?:^|[\s,/])(?:m|tv)\s*\(\s*tr\s*\)/i;
const WIDE_AM_RX =
  /(?:^|[\s,/])(?:am|aml|amr|lw|rw|tvtc)(?=$|[\s,/(])/i;
const NATURAL_ST_RX =
  /(?:^|[\s,/])(?:st|stc|cf|fc|striker|forward|tien dao|td)(?=$|[\s,/(])/i;

function classifyPosition(p: OppositionPlayer): PositionFlags {
  const norm = normalizeSearch(p.position ?? "");
  const isGk = Boolean(p.isGoalkeeper) || GK_POS_RX.test(norm);
  const isDef = !isGk && DEF_POS_RX.test(norm);
  const isMid = !isGk && MID_POS_RX.test(norm);
  const isNaturalSt = !isGk && NATURAL_ST_RX.test(norm);
  const isWideAm = !isGk && WIDE_AM_RX.test(norm);
  const isCentralMid =
    !isGk && (CENTRAL_MID_RX.test(norm) || (isMid && !isWideAm && !isNaturalSt));

  return {
    isGk,
    isDef,
    isMid,
    isCentralMid,
    isWideAm,
    isNaturalSt,
  };
}

function isPlayerAvailable(p: OppositionPlayer): boolean {
  return !p.isInjured && (p.suspensions ?? 0) <= 0;
}

function compareMatchStrength(a: OppositionPlayer, b: OppositionPlayer): number {
  if ((b.ca ?? 0) !== (a.ca ?? 0)) return (b.ca ?? 0) - (a.ca ?? 0);
  const rawCondA = normalizeFitnessPct(a.condition);
  const rawCondB = normalizeFitnessPct(b.condition);
  const condA = rawCondA !== null && rawCondA > 0 ? rawCondA : 100;
  const condB = rawCondB !== null && rawCondB > 0 ? rawCondB : 100;
  if (condB !== condA) return condB - condA;
  return (a.name ?? "").localeCompare(b.name ?? "");
}

const LINE_ORDER: Readonly<Record<OppositionLine, number>> = {
  GK: 0,
  DEF: 1,
  MID: 2,
  ATT: 3,
};

export function oppositionPlayerKey(p: OppositionPlayer): string {
  return p.refKey || (p.uid > 0 ? `uid:${p.uid}` : p.name);
}

function buildBestXI(players: OppositionPlayer[]): OppositionBestXISlot[] {
  if (players.length === 0) return [];

  const available = players.filter(isPlayerAvailable).sort(compareMatchStrength);
  const unavailable = players
    .filter((p) => !isPlayerAvailable(p))
    .sort(compareMatchStrength);

  const flagsByKey = new Map<string, PositionFlags>();
  for (const p of players) {
    flagsByKey.set(oppositionPlayerKey(p), classifyPosition(p));
  }

  const used = new Set<string>();
  const lineSlots: Record<OppositionLine, OppositionBestXISlot[]> = {
    GK: [],
    DEF: [],
    MID: [],
    ATT: [],
  };
  const targets: Record<OppositionLine, number> = {
    GK: 1,
    DEF: 4,
    MID: 3,
    ATT: 3,
  };

  const pickFrom = (
    pool: OppositionPlayer[],
    predicate: (p: OppositionPlayer, f: PositionFlags) => boolean
  ): OppositionPlayer | null => {
    for (const p of pool) {
      const key = oppositionPlayerKey(p);
      if (used.has(key)) continue;
      const f = flagsByKey.get(key)!;
      if (predicate(p, f)) {
        used.add(key);
        return p;
      }
    }
    return null;
  };

  const fillNaturalPass = (
    pool: OppositionPlayer[],
    isAvailable: boolean
  ): void => {
    // 1. GK natural fit
    while (lineSlots.GK.length < targets.GK) {
      const p = pickFrom(pool, (_p, f) => f.isGk);
      if (!p) break;
      lineSlots.GK.push({
        line: "GK",
        player: p,
        naturalFit: true,
        isAvailable,
      });
    }

    // 2. DEF natural fits
    while (lineSlots.DEF.length < targets.DEF) {
      const p = pickFrom(pool, (_p, f) => f.isDef);
      if (!p) break;
      lineSlots.DEF.push({
        line: "DEF",
        player: p,
        naturalFit: true,
        isAvailable,
      });
    }

    // 3. MID natural fits (prefer central mids first so wingers remain for ATT)
    const midPreds: Array<(p: OppositionPlayer, f: PositionFlags) => boolean> =
      [
        (_p, f) => f.isCentralMid,
        (_p, f) => f.isMid && !f.isNaturalSt,
        (_p, f) => f.isMid,
      ];
    while (lineSlots.MID.length < targets.MID) {
      let picked: OppositionPlayer | null = null;
      for (const pred of midPreds) {
        picked = pickFrom(pool, pred);
        if (picked) break;
      }
      if (!picked) break;
      lineSlots.MID.push({
        line: "MID",
        player: picked,
        naturalFit: true,
        isAvailable,
      });
    }

    // 4. ATT natural fits (first slot prefers central striker; remaining slots take ST or wide AM)
    while (lineSlots.ATT.length < targets.ATT) {
      const attPreds =
        lineSlots.ATT.length === 0
          ? [
              (_p: OppositionPlayer, f: PositionFlags) => f.isNaturalSt,
              (_p: OppositionPlayer, f: PositionFlags) => f.isWideAm,
            ]
          : [
              (_p: OppositionPlayer, f: PositionFlags) =>
                f.isNaturalSt || f.isWideAm,
            ];
      let picked: OppositionPlayer | null = null;
      for (const pred of attPreds) {
        picked = pickFrom(pool, pred);
        if (picked) break;
      }
      if (!picked) break;
      lineSlots.ATT.push({
        line: "ATT",
        player: picked,
        naturalFit: true,
        isAvailable,
      });
    }
  };

  const fillFallbackPass = (
    pool: OppositionPlayer[],
    isAvailable: boolean
  ): void => {
    const fallbackOrder: Array<{
      line: OppositionLine;
      preds: Array<(p: OppositionPlayer, f: PositionFlags) => boolean>;
    }> = [
      { line: "GK", preds: [() => true] },
      {
        line: "DEF",
        preds: [(_p, f) => f.isCentralMid, (_p, f) => f.isMid, (_p, f) => !f.isGk, () => true],
      },
      {
        line: "MID",
        preds: [(_p, f) => f.isDef || f.isWideAm, (_p, f) => !f.isGk, () => true],
      },
      {
        line: "ATT",
        preds: [(_p, f) => f.isMid, (_p, f) => !f.isGk, () => true],
      },
    ];

    for (const { line, preds } of fallbackOrder) {
      while (lineSlots[line].length < targets[line]) {
        let picked: OppositionPlayer | null = null;
        for (const pred of preds) {
          picked = pickFrom(pool, pred);
          if (picked) break;
        }
        if (!picked) break;
        lineSlots[line].push({
          line,
          player: picked,
          naturalFit: false,
          isAvailable,
        });
      }
    }
  };

  // Pass 1: Assign all available natural fits first (prevents DEF from stealing top MID/ATT)
  fillNaturalPass(available, true);
  // Pass 2: Fill remaining open slots using available out-of-position backups
  fillFallbackPass(available, true);
  // Pass 3 & 4: Emergency unavailable backfill only if squad has < 11 fit players
  const totalPicked = () =>
    lineSlots.GK.length +
    lineSlots.DEF.length +
    lineSlots.MID.length +
    lineSlots.ATT.length;
  if (totalPicked() < Math.min(11, players.length)) {
    fillNaturalPass(unavailable, false);
    fillFallbackPass(unavailable, false);
  }

  return [
    ...lineSlots.GK,
    ...lineSlots.DEF,
    ...lineSlots.MID,
    ...lineSlots.ATT,
  ].sort((a, b) => LINE_ORDER[a.line] - LINE_ORDER[b.line]);
}

function computeWeakLinks(
  players: OppositionPlayer[],
  bestXIKeys: Set<string>
): OppositionWeakLink[] {
  const results: OppositionWeakLink[] = [];

  for (const p of players) {
    if (!isPlayerAvailable(p)) continue;

    const weaknesses: OppositionWeaknessTag[] = [];
    const validMetrics: number[] = [];

    if (p.composure > 0) {
      validMetrics.push(p.composure);
      if (p.composure <= 11) {
        weaknesses.push({
          attr: "composure",
          label: `Bình tĩnh ${p.composure}`,
          value: p.composure,
          tip: "Áp sát gắt (Trigger Press) ép chuyền hỏng",
        });
      }
    }

    if (p.concentration > 0) {
      validMetrics.push(p.concentration);
      if (p.concentration <= 11) {
        weaknesses.push({
          attr: "concentration",
          label: `Tập trung ${p.concentration}`,
          value: p.concentration,
          tip: "Khai thác khoảng trống sau lưng & bóng hai",
        });
      }
    }

    if (p.bravery > 0) {
      validMetrics.push(p.bravery);
      if (p.bravery <= 11) {
        weaknesses.push({
          attr: "bravery",
          label: `Dũng cảm ${p.bravery}`,
          value: p.bravery,
          tip: "Vào bóng quyết liệt (Tackle Harder)",
        });
      }
    }

    if (weaknesses.length === 0 || validMetrics.length === 0) continue;

    const avg =
      validMetrics.reduce((sum, v) => sum + v, 0) / validMetrics.length;
    results.push({
      player: p,
      mentalComposite: Math.round(avg * 10) / 10,
      inBestXI: bestXIKeys.has(oppositionPlayerKey(p)),
      weaknesses,
    });
  }

  results.sort((a, b) => {
    if (a.mentalComposite !== b.mentalComposite) {
      return a.mentalComposite - b.mentalComposite;
    }
    if (b.weaknesses.length !== a.weaknesses.length) {
      return b.weaknesses.length - a.weaknesses.length;
    }
    if (a.inBestXI !== b.inBestXI) {
      return a.inBestXI ? -1 : 1;
    }
    return (b.player.ca ?? 0) - (a.player.ca ?? 0);
  });

  return results;
}

function computeThreatScore(p: OppositionPlayer): number {
  const caPart = (Math.max(0, Math.min(200, p.ca ?? 0)) / 200) * 60;
  const paceBonus =
    p.pace >= 15 ? Math.min(10, (p.pace - 13) * 2) : 0;
  const accelBonus =
    p.acceleration >= 15 ? Math.min(4, (p.acceleration - 14) * 1) : 0;
  const speedPart = Math.min(14, paceBonus + accelBonus);
  const finishingPart =
    p.finishing >= 15 ? Math.min(12, (p.finishing - 13) * 2.2) : 0;
  const bigMatchPart =
    p.importantMatches >= 15 ? Math.min(8, (p.importantMatches - 13) * 1.4) : 0;
  const consistencyPart =
    p.consistency >= 15 ? Math.min(6, (p.consistency - 13) * 1.1) : 0;

  return Math.max(
    0,
    Math.min(
      100,
      Math.round(
        caPart + speedPart + finishingPart + bigMatchPart + consistencyPart
      )
    )
  );
}

function computeKeyThreats(
  players: OppositionPlayer[],
  bestXIKeys: Set<string>
): OppositionKeyThreat[] {
  const available = players.filter(isPlayerAvailable);
  const pool = available.length >= 5 ? available : players;

  return pool
    .map((p) => {
      const threatScore = computeThreatScore(p);
      const threatTags: string[] = [];

      if (p.pace >= 15 || p.acceleration >= 15) {
        threatTags.push("Tốc độ bứt phá");
      }
      if (p.finishing >= 15) {
        threatTags.push("Sát thủ vòng cấm");
      }
      if (p.importantMatches >= 15) {
        threatTags.push("Trận cầu lớn");
      }
      if (p.consistency >= 15) {
        threatTags.push("Ổn định cao");
      }
      if (p.isGoalkeeper && p.ca >= 145) {
        threatTags.push("Thủ môn chốt chặn");
      } else if (p.ca >= 160) {
        threatTags.push("Ngôi sao chủ lực");
      }

      let counterTip = "Kèm chặt (Tight Marking) và cắt nguồn cung cấp bóng.";
      if (p.isGoalkeeper) {
        counterTip = "Ưu tiên dứt điểm góc gần/đệm bóng cận thành, tránh sút xa cầu may.";
      } else if (p.pace >= 15 && p.finishing >= 15) {
        counterTip =
          "Hạ thấp tuyến phòng ngự, tránh dâng bẫy việt vị và luôn có trung vệ bọc lót.";
      } else if (p.pace >= 15 || p.acceleration >= 15) {
        counterTip =
          "Không dâng hàng thủ quá cao, ép dạt biên vào chân không thuận.";
      } else if (p.finishing >= 15) {
        counterTip =
          "Kèm người sát (Tight Marking) trong vòng cấm và phong tỏa các đường căng ngang.";
      } else if (p.importantMatches >= 15) {
        counterTip =
          "Bố trí tiền vệ đánh chặn theo sát (Man Mark) ngay từ đầu trận.";
      }

      return {
        player: p,
        threatScore,
        inBestXI: bestXIKeys.has(oppositionPlayerKey(p)),
        threatTags,
        counterTip,
      };
    })
    .sort((a, b) => {
      if (b.threatScore !== a.threatScore) return b.threatScore - a.threatScore;
      return (b.player.ca ?? 0) - (a.player.ca ?? 0);
    })
    .slice(0, 5);
}

function computeAlerts(players: OppositionPlayer[]): OppositionAlerts {
  const absentees: OppositionAbsentee[] = [];
  const fatigued: OppositionPlayer[] = [];
  const cardProne: OppositionPlayer[] = [];

  for (const p of players) {
    const injured = Boolean(p.isInjured);
    const banned = (p.suspensions ?? 0) > 0;

    if (injured || banned) {
      const reason: OppositionAbsentee["reason"] =
        injured && banned ? "both" : injured ? "injured" : "suspended";
      const parts: string[] = [];
      if (injured) {
        parts.push(p.injuryText?.trim() || "Chấn thương");
      }
      if (banned) {
        parts.push(`Treo giò ${p.suspensions} trận`);
      }
      absentees.push({
        player: p,
        reason,
        detail: parts.join(" · "),
      });
      continue;
    }

    const condPct = normalizeFitnessPct(p.condition);
    if (p.fatigue >= 220 || (condPct !== null && condPct > 0 && condPct < 82)) {
      fatigued.push(p);
    }

    if (p.dirtiness >= 14) {
      cardProne.push(p);
    }
  }

  absentees.sort((a, b) => (b.player.ca ?? 0) - (a.player.ca ?? 0));

  fatigued.sort((a, b) => {
    const condA = normalizeFitnessPct(a.condition);
    const condB = normalizeFitnessPct(b.condition);
    const strainA =
      Math.max(0, a.fatigue) +
      (condA !== null && condA > 0 ? Math.max(0, 100 - condA) * 20 : 0);
    const strainB =
      Math.max(0, b.fatigue) +
      (condB !== null && condB > 0 ? Math.max(0, 100 - condB) * 20 : 0);
    return strainB - strainA;
  });

  cardProne.sort((a, b) => {
    if (b.dirtiness !== a.dirtiness) return b.dirtiness - a.dirtiness;
    return (b.ca ?? 0) - (a.ca ?? 0);
  });

  return { absentees, fatigued, cardProne };
}

function getDangerMeta(score: number): {
  level: OppositionDangerLevel;
  label: string;
} {
  if (score >= 80) return { level: "extreme", label: "Cực kỳ nguy hiểm" };
  if (score >= 65) return { level: "high", label: "Nguy hiểm cao" };
  if (score >= 45) return { level: "moderate", label: "Mức trung bình" };
  return { level: "low", label: "Dễ kiểm soát" };
}

/**
 * Full pre-match opposition intelligence engine:
 * - Projected Best XI (1 GK + 4 DEF + 3 MID + 3 ATT, prioritizing fit/available players)
 * - Pressing Targets (low composure/concentration/bravery weak links)
 * - Key Threats (top 5 danger men)
 * - Medical, Bans, Fatigue & Card-Prone alerts
 * - Calibrated Opposition Danger Score (0–100) & Vietnamese tactical tips
 */
export function analyzeOpposition(
  data: OppositionScoutResponse
): OppositionAnalysis {
  const club = data?.club ?? {
    refKey: "",
    uid: 0,
    name: "",
    reputation: 0,
    managerName: "",
    managerCa: 0,
  };
  const players = Array.isArray(data?.players) ? data.players : [];

  if (players.length === 0) {
    return {
      club,
      totalPlayers: 0,
      availableCount: 0,
      bestXI: [],
      bestXIAvgCa: 0,
      weakLinks: [],
      keyThreats: [],
      alerts: { absentees: [], fatigued: [], cardProne: [] },
      dangerScore: 0,
      dangerLevel: "low",
      dangerLabel: "Chưa có dữ liệu",
      tacticalTips: [
        "Chưa có dữ liệu cầu thủ của đối thủ để lập báo cáo chiến thuật.",
      ],
    };
  }

  const availableCount = players.filter(isPlayerAvailable).length;
  const bestXI = buildBestXI(players);
  const bestXIKeys = new Set(bestXI.map((s) => oppositionPlayerKey(s.player)));

  const bestXIAvgCa =
    bestXI.length > 0
      ? Math.round(
          (bestXI.reduce((sum, s) => sum + (s.player.ca ?? 0), 0) /
            bestXI.length) *
            10
        ) / 10
      : 0;

  const weakLinks = computeWeakLinks(players, bestXIKeys);
  const keyThreats = computeKeyThreats(players, bestXIKeys);
  const alerts = computeAlerts(players);

  // Calibrated Danger Score (0..100)
  const caScore = Math.min(65, (bestXIAvgCa / 185) * 65);
  const repScore =
    (Math.max(0, Math.min(10000, club.reputation ?? 0)) / 10000) * 15;
  const mgrScore =
    (Math.max(0, Math.min(200, club.managerCa ?? 0)) / 200) * 10;

  const topThreatAvg =
    keyThreats.length > 0
      ? keyThreats.reduce((s, t) => s + t.threatScore, 0) / keyThreats.length
      : 0;
  const threatBonus = Math.min(10, Math.max(0, (topThreatAvg - 45) * 0.25));

  const fatiguedInXI = bestXI.filter((s) => {
    if (!s.isAvailable) return false;
    const condPct = normalizeFitnessPct(s.player.condition);
    return (
      s.player.fatigue >= 220 ||
      (condPct !== null && condPct > 0 && condPct < 82)
    );
  }).length;
  const keyAbsentCount = alerts.absentees.filter(
    (a) => a.player.ca >= bestXIAvgCa - 5
  ).length;
  const penalty = Math.min(12, fatiguedInXI * 1.5 + keyAbsentCount * 2.5);

  const dangerScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(caScore + repScore + mgrScore + threatBonus - penalty)
    )
  );
  const { level: dangerLevel, label: dangerLabel } = getDangerMeta(dangerScore);

  // Build concise, data-driven Vietnamese tactical tips
  const tacticalTips: string[] = [];

  const weakStarters = weakLinks.filter((w) => w.inBestXI);
  const primaryWeak = weakStarters[0] ?? weakLinks[0];
  if (primaryWeak) {
    const names = (weakStarters.length > 0 ? weakStarters : weakLinks)
      .slice(0, 2)
      .map((w) => w.player.name)
      .join(", ");
    tacticalTips.push(
      `Tập trung Pressing & áp sát vào ${names} (tâm lý trung bình ${primaryWeak.mentalComposite}/20) để ép chuyền sai.`
    );
  }

  const topThreat = keyThreats[0];
  if (topThreat) {
    if (topThreat.player.pace >= 15 || topThreat.player.acceleration >= 15) {
      tacticalTips.push(
        `Cảnh giác tốc độ của ${topThreat.player.name} (Tốc độ ${topThreat.player.pace}/Tăng tốc ${topThreat.player.acceleration}) — tránh dâng hàng thủ quá cao.`
      );
    } else if (topThreat.player.finishing >= 15) {
      tacticalTips.push(
        `Khóa chặt ${topThreat.player.name} (Dứt điểm ${topThreat.player.finishing}, CA ${topThreat.player.ca}) bằng Tight Marking trong vòng cấm.`
      );
    } else {
      tacticalTips.push(
        `Chủ động cắt liên lạc với ngòi nổ ${topThreat.player.name} (CA ${topThreat.player.ca}, điểm nguy hiểm ${topThreat.threatScore}/100).`
      );
    }
  }

  if (fatiguedInXI >= 2 || alerts.fatigued.length >= 3) {
    tacticalTips.push(
      `Đối thủ có ${alerts.fatigued.length} cầu thủ đang xuống sức (${fatiguedInXI} đá chính) — đẩy cao nhịp độ & Gegenpress từ phút 60 trở đi.`
    );
  }

  if (alerts.cardProne.length > 0) {
    const topDirty = alerts.cardProne[0];
    tacticalTips.push(
      `${topDirty.name} dễ dính thẻ (Chơi bẩn ${topDirty.dirtiness}/20) — khuyến khích rê bóng vỗ mặt để câu thẻ phạt.`
    );
  }

  if (keyAbsentCount > 0) {
    const topAbsent = alerts.absentees[0];
    tacticalTips.push(
      `Lợi thế nhân sự: đối thủ vắng ${alerts.absentees.length} cầu thủ, đáng chú ý là ${topAbsent.player.name} (CA ${topAbsent.player.ca} — ${topAbsent.detail}).`
    );
  }

  if (tacticalTips.length === 0) {
    tacticalTips.push(
      "Đội hình đối thủ khá cân bằng và sung sức — duy trì cự ly đội hình chặt chẽ và tận dụng tình huống cố định."
    );
  }

  return {
    club,
    totalPlayers: players.length,
    availableCount,
    bestXI,
    bestXIAvgCa,
    weakLinks,
    keyThreats,
    alerts,
    dangerScore,
    dangerLevel,
    dangerLabel,
    tacticalTips,
  };
}
