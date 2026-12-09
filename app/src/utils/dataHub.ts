import type { SquadPlayer } from "../types";
import { compareBySortRules, type SortRule } from "./tableSort";

export type ShotMapOutcome = "goal" | "saved" | "missed" | "blocked";
export type DataHubDataSource = "live_v6" | "v5_projected";
export type DataHubSubTab = "xg_table" | "player_metrics" | "shot_heat" | "pass_map";
export type SortDirection = "asc" | "desc";

export interface XgLeagueRow {
  name: string;
  refKey: string;
  uid: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  points: number;
  xgFor: number;
  xgAgainst: number;
  expectedPoints: number;
  position: number;
  expectedPosition: number;
  isManagedClub: boolean;
}

export interface PlayerXgMetric {
  name: string;
  refKey: string;
  uid: number;
  position: string;
  ca: number;
  appearances: number;
  minutes: number;
  goals: number;
  xg: number;
  assists: number;
  xa: number;
  shots: number;
  shotsOnTarget: number;
  keyPasses: number;
  passCompletionPct: number;
  tacklesPer90: number;
  interceptionsPer90: number;
  saves: number;
  xgPrevented: number;
  avgRating: number;
}

export interface ShotMapPoint {
  x: number;
  y: number;
  xg: number;
  outcome: ShotMapOutcome;
  playerName: string;
  minute: number;
  isFor: boolean;
}

/**
 * 6x4 pitch intensity matrix (0-100):
 * - Outer index [0..5]: defensive third (0-1), middle third (2-3), attacking third (4-5)
 * - Inner index [0..3]: left wing (0), left half-space (1), right half-space (2), right wing (3)
 */
export type HeatZoneGrid = number[][];

export interface PassMapNode {
  id: string;
  name: string;
  position: string;
  x: number;
  y: number;
  touches: number;
  passPct: number;
}

export interface PassMapLink {
  from: string;
  to: string;
  count: number;
}

export interface DataHubResponse {
  ok: boolean;
  error?: string;
  clubName: string;
  competitionName: string;
  gameDate: string;
  preSeason: boolean;
  dataSource: DataHubDataSource;
  xgTable: XgLeagueRow[];
  playerAnalytics: PlayerXgMetric[];
  shotMap: ShotMapPoint[];
  heatZones: HeatZoneGrid;
  passNodes: PassMapNode[];
  passLinks: PassMapLink[];
}

export type XgTableSortKey =
  | "position"
  | "expectedPosition"
  | "name"
  | "played"
  | "goalsFor"
  | "xgFor"
  | "xgAgainst"
  | "xgDiff"
  | "points"
  | "expectedPoints"
  | "pointsDelta";

export type PlayerMetricSortKey =
  | "name"
  | "ca"
  | "appearances"
  | "goals"
  | "xg"
  | "finishingDelta"
  | "assists"
  | "xa"
  | "shots"
  | "keyPasses"
  | "passCompletionPct"
  | "avgRating";

export interface OverUnderTeamItem {
  row: XgLeagueRow;
  pointsDelta: number; // points - expectedPoints (+ = lucky, - = unlucky)
  rankDelta: number; // expectedPosition - position (+ = higher than xG rank)
  xgDiff: number; // xgFor - xgAgainst
}

export interface OverUnderSummary {
  luckiest: OverUnderTeamItem | null;
  unluckiest: OverUnderTeamItem | null;
  managedClub: OverUnderTeamItem | null;
  leagueAvgXgFor: number;
}

export interface PlayerFinishingRow {
  player: PlayerXgMetric;
  finishingDelta: number; // goals - xg
  creativityDelta: number; // assists - xa
  goalContributions: number;
  expectedContributions: number;
  shotAccuracyPct: number;
  xgPerShot: number;
}

export interface PlayerFinishingSummary {
  rows: PlayerFinishingRow[];
  mostClinical: PlayerFinishingRow | null;
  mostWasteful: PlayerFinishingRow | null;
  topCreator: PlayerFinishingRow | null;
  totalGoals: number;
  totalXg: number;
  totalAssists: number;
  totalXa: number;
}

export interface ChannelThreatBreakdown {
  leftPct: number;
  centerPct: number;
  rightPct: number;
  defThirdPct: number;
  midThirdPct: number;
  attThirdPct: number;
}

export type TacticalLine = "GK" | "DEF" | "MID" | "ATT";

// ==================== Deterministic Seeded PRNG ====================

function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h || 1337;
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

// ==================== Position Classification ====================

export function classifyPositionLine(position: string, isGoalkeeper?: boolean): TacticalLine {
  if (isGoalkeeper) return "GK";
  const p = (position || "").toUpperCase().trim();
  if (!p) return "MID";
  if (p.includes("GK") || p.includes("THỦ MÔN") || p.includes("GOALKEEPER")) return "GK";
  if (/\b(ST|CF|SS|AML|AMR|LW|RW|F)\b/.test(p) || p.includes("ST") || p.includes("AM (L") || p.includes("AM (R")) {
    return "ATT";
  }
  if (/\b(DC|DL|DR|CB|LB|RB|WB|WBL|WBR|SW)\b/.test(p) || p.startsWith("D ") || p.startsWith("D(") || p === "D") {
    return "DEF";
  }
  return "MID";
}

function detectSideBias(position: string): "L" | "C" | "R" {
  const p = (position || "").toUpperCase();
  const hasL = /\b(DL|WBL|ML|AML|LW|LB)\b/.test(p) || p.includes("(L") || p.includes("LEFT");
  const hasR = /\b(DR|WBR|MR|AMR|RW|RB)\b/.test(p) || p.includes("R)") || p.includes("RIGHT");
  if (hasL && !hasR) return "L";
  if (hasR && !hasL) return "R";
  return "C";
}

// ==================== Analytical Helpers ====================

export function computeOverUnderPerformers(xgTable: XgLeagueRow[]): OverUnderSummary {
  if (!xgTable || xgTable.length === 0) {
    return {
      luckiest: null,
      unluckiest: null,
      managedClub: null,
      leagueAvgXgFor: 0,
    };
  }

  const enriched: OverUnderTeamItem[] = xgTable.map((row) => ({
    row,
    pointsDelta: round2(row.points - row.expectedPoints),
    rankDelta: row.expectedPosition - row.position,
    xgDiff: round2(row.xgFor - row.xgAgainst),
  }));

  let luckiest = enriched[0];
  let unluckiest = enriched[0];
  let managedClub: OverUnderTeamItem | null = null;
  let xgSum = 0;

  for (const item of enriched) {
    xgSum += item.row.xgFor;
    if (item.pointsDelta > luckiest.pointsDelta) luckiest = item;
    if (item.pointsDelta < unluckiest.pointsDelta) unluckiest = item;
    if (item.row.isManagedClub) managedClub = item;
  }

  return {
    luckiest,
    unluckiest,
    managedClub,
    leagueAvgXgFor: round2(xgSum / enriched.length),
  };
}

export function computePlayerFinishingDelta(players: PlayerXgMetric[]): PlayerFinishingSummary {
  if (!players || players.length === 0) {
    return {
      rows: [],
      mostClinical: null,
      mostWasteful: null,
      topCreator: null,
      totalGoals: 0,
      totalXg: 0,
      totalAssists: 0,
      totalXa: 0,
    };
  }

  let totalGoals = 0;
  let totalXg = 0;
  let totalAssists = 0;
  let totalXa = 0;

  const rows: PlayerFinishingRow[] = players.map((player) => {
    totalGoals += player.goals;
    totalXg += player.xg;
    totalAssists += player.assists;
    totalXa += player.xa;

    const finishingDelta = round2(player.goals - player.xg);
    const creativityDelta = round2(player.assists - player.xa);
    const shotAccuracyPct =
      player.shots > 0 ? round1((player.shotsOnTarget / player.shots) * 100) : 0;
    const xgPerShot = player.shots > 0 ? round2(player.xg / player.shots) : 0;

    return {
      player,
      finishingDelta,
      creativityDelta,
      goalContributions: player.goals + player.assists,
      expectedContributions: round2(player.xg + player.xa),
      shotAccuracyPct,
      xgPerShot,
    };
  });

  const outfield = rows.filter((r) => classifyPositionLine(r.player.position) !== "GK");
  const pool = outfield.length > 0 ? outfield : rows;

  let mostClinical = pool[0] ?? null;
  let mostWasteful = pool[0] ?? null;
  let topCreator = pool[0] ?? null;

  for (const r of pool) {
    if (mostClinical && r.finishingDelta > mostClinical.finishingDelta) mostClinical = r;
    if (mostWasteful && r.finishingDelta < mostWasteful.finishingDelta) mostWasteful = r;
    if (topCreator && r.player.xa > topCreator.player.xa) topCreator = r;
  }

  return {
    rows,
    mostClinical,
    mostWasteful,
    topCreator,
    totalGoals,
    totalXg: round2(totalXg),
    totalAssists,
    totalXa: round2(totalXa),
  };
}

function compareXgField(
  a: XgLeagueRow,
  b: XgLeagueRow,
  key: XgTableSortKey,
  dir: SortDirection
): number {
  const mult = dir === "asc" ? 1 : -1;
  if (key === "name") {
    return a.name.localeCompare(b.name, "vi") * mult;
  }
  const val = (r: XgLeagueRow): number => {
    switch (key) {
      case "position":
        return r.position;
      case "expectedPosition":
        return r.expectedPosition;
      case "played":
        return r.played;
      case "goalsFor":
        return r.goalsFor;
      case "xgFor":
        return r.xgFor;
      case "xgAgainst":
        return r.xgAgainst;
      case "xgDiff":
        return r.xgFor - r.xgAgainst;
      case "points":
        return r.points;
      case "expectedPoints":
        return r.expectedPoints;
      case "pointsDelta":
        return r.points - r.expectedPoints;
    }
  };
  const diff = val(a) - val(b);
  return Math.abs(diff) > 1e-6 ? diff * mult : 0;
}

export function sortXgTable(
  rows: XgLeagueRow[],
  key: XgTableSortKey,
  dir: SortDirection
): XgLeagueRow[] {
  return sortXgTableMulti(rows, [{ key, dir }]);
}

export function sortXgTableMulti(
  rows: XgLeagueRow[],
  rules: readonly SortRule<XgTableSortKey>[]
): XgLeagueRow[] {
  return [...rows].sort((a, b) =>
    compareBySortRules(a, b, rules, compareXgField, (x, y) => x.position - y.position)
  );
}

function comparePlayerAnalyticsField(
  a: PlayerXgMetric,
  b: PlayerXgMetric,
  key: PlayerMetricSortKey,
  dir: SortDirection
): number {
  const mult = dir === "asc" ? 1 : -1;
  if (key === "name") {
    return a.name.localeCompare(b.name, "vi") * mult;
  }
  const val = (p: PlayerXgMetric): number => {
    switch (key) {
      case "ca":
        return p.ca;
      case "appearances":
        return p.appearances;
      case "goals":
        return p.goals;
      case "xg":
        return p.xg;
      case "finishingDelta":
        return p.goals - p.xg;
      case "assists":
        return p.assists;
      case "xa":
        return p.xa;
      case "shots":
        return p.shots;
      case "keyPasses":
        return p.keyPasses;
      case "passCompletionPct":
        return p.passCompletionPct;
      case "avgRating":
        return p.avgRating;
    }
  };
  const diff = val(a) - val(b);
  return Math.abs(diff) > 1e-6 ? diff * mult : 0;
}

export function sortPlayerAnalytics(
  rows: PlayerXgMetric[],
  key: PlayerMetricSortKey,
  dir: SortDirection
): PlayerXgMetric[] {
  return sortPlayerAnalyticsMulti(rows, [{ key, dir }]);
}

export function sortPlayerAnalyticsMulti(
  rows: PlayerXgMetric[],
  rules: readonly SortRule<PlayerMetricSortKey>[]
): PlayerXgMetric[] {
  return [...rows].sort((a, b) =>
    compareBySortRules(a, b, rules, comparePlayerAnalyticsField, (x, y) => y.ca - x.ca)
  );
}

export function computeChannelThreat(heatZones: HeatZoneGrid): ChannelThreatBreakdown {
  if (!heatZones || heatZones.length !== 6) {
    return {
      leftPct: 33,
      centerPct: 34,
      rightPct: 33,
      defThirdPct: 30,
      midThirdPct: 36,
      attThirdPct: 34,
    };
  }

  let leftSum = 0;
  let centerSum = 0;
  let rightSum = 0;
  let defSum = 0;
  let midSum = 0;
  let attSum = 0;

  for (let c = 0; c < 6; c++) {
    const col = heatZones[c] || [0, 0, 0, 0];
    const r0 = col[0] ?? 0;
    const r1 = col[1] ?? 0;
    const r2 = col[2] ?? 0;
    const r3 = col[3] ?? 0;
    const colTotal = r0 + r1 + r2 + r3;

    // Weight attacking columns heavier for channel threat
    const weight = c >= 4 ? 1.5 : c >= 2 ? 1.0 : 0.6;
    leftSum += r0 * weight;
    centerSum += (r1 + r2) * 0.55 * weight;
    rightSum += r3 * weight;

    if (c < 2) defSum += colTotal;
    else if (c < 4) midSum += colTotal;
    else attSum += colTotal;
  }

  const chTotal = leftSum + centerSum + rightSum || 1;
  const thTotal = defSum + midSum + attSum || 1;

  const leftPct = Math.round((leftSum / chTotal) * 100);
  const rightPct = Math.round((rightSum / chTotal) * 100);
  const centerPct = Math.max(0, 100 - leftPct - rightPct);

  const defThirdPct = Math.round((defSum / thTotal) * 100);
  const attThirdPct = Math.round((attSum / thTotal) * 100);
  const midThirdPct = Math.max(0, 100 - defThirdPct - attThirdPct);

  return { leftPct, centerPct, rightPct, defThirdPct, midThirdPct, attThirdPct };
}

// ==================== Pre-Season / v5.3 Diagnostic Fallback Builder ====================

const BENCHMARK_TIERS = [
  { name: "Nhóm Vô địch #1", caDelta: 12 },
  { name: "Nhóm Vô địch #2", caDelta: 9 },
  { name: "Nhóm Top 4 #1", caDelta: 6 },
  { name: "Nhóm Top 4 #2", caDelta: 4 },
  { name: "Nhóm Cúp Châu Âu #1", caDelta: 2 },
  { name: "Nhóm Cúp Châu Âu #2", caDelta: 0 },
  { name: "Nhóm Giữa bảng trên #1", caDelta: -2 },
  { name: "Nhóm Giữa bảng trên #2", caDelta: -4 },
  { name: "Nhóm Giữa bảng #1", caDelta: -6 },
  { name: "Nhóm Giữa bảng #2", caDelta: -8 },
  { name: "Nhóm Giữa bảng dưới #1", caDelta: -10 },
  { name: "Nhóm Giữa bảng dưới #2", caDelta: -13 },
  { name: "Nhóm Đua trụ hạng #1", caDelta: -16 },
  { name: "Nhóm Đua trụ hạng #2", caDelta: -19 },
  { name: "Nhóm Cuối bảng #1", caDelta: -23 },
];

export function buildFallbackDataHubFromSquad(
  squad: SquadPlayer[],
  clubName: string,
  gameDate: string
): DataHubResponse {
  const safeClubName = (clubName || "CLB Đang Quản Lý").trim();
  const safeDate = gameDate || "";
  const sortedSquad = [...(squad || [])].sort((a, b) => (b.ca || 0) - (a.ca || 0));

  const seedStr =
    safeClubName +
    "|" +
    sortedSquad
      .slice(0, 11)
      .map((p) => `${p.uid}:${p.ca}`)
      .join(",");
  const rng = createRng(hashString(seedStr));

  // Derive real squad tactical ratings from live CA
  const top11 = sortedSquad.slice(0, 11);
  const avgSquadCa =
    top11.length > 0
      ? top11.reduce((acc, p) => acc + (p.ca > 0 ? p.ca : 130), 0) / top11.length
      : 142;

  const attackers = sortedSquad.filter((p) => classifyPositionLine(p.position, p.isGoalkeeper) === "ATT");
  const midfielders = sortedSquad.filter((p) => classifyPositionLine(p.position, p.isGoalkeeper) === "MID");
  const defenders = sortedSquad.filter((p) => classifyPositionLine(p.position, p.isGoalkeeper) === "DEF");
  const gks = sortedSquad.filter((p) => classifyPositionLine(p.position, p.isGoalkeeper) === "GK");

  const lineAvg = (arr: SquadPlayer[], fallback: number): number =>
    arr.length > 0
      ? arr.slice(0, 4).reduce((s, p) => s + (p.ca > 0 ? p.ca : fallback), 0) / Math.min(arr.length, 4)
      : fallback;

  const attCa = lineAvg(attackers, avgSquadCa);
  const midCa = lineAvg(midfielders, avgSquadCa);
  const defCa = lineAvg(defenders, avgSquadCa);
  const gkCa = lineAvg(gks, avgSquadCa);

  // 1. Projected 16-Team Benchmark xG League Table (10-match projection window)
  const sampleMatches = 10;
  const leagueBaseCa = clamp(avgSquadCa - 3, 95, 168);

  interface RawTeam {
    name: string;
    isManaged: boolean;
    strength: number;
    attPower: number;
    defPower: number;
    luckNoise: number;
  }

  const rawTeams: RawTeam[] = BENCHMARK_TIERS.map((t, idx) => ({
    name: t.name,
    isManaged: false,
    strength: clamp(leagueBaseCa + t.caDelta, 80, 185),
    attPower: clamp(leagueBaseCa + t.caDelta + (rng() - 0.5) * 6, 80, 185),
    defPower: clamp(leagueBaseCa + t.caDelta + (rng() - 0.5) * 6, 80, 185),
    luckNoise: idx === 1 ? 3.8 : idx === 6 ? -3.6 : (rng() - 0.5) * 4.4,
  }));

  rawTeams.push({
    name: safeClubName,
    isManaged: true,
    strength: avgSquadCa,
    attPower: attCa * 0.65 + midCa * 0.35,
    defPower: defCa * 0.55 + midCa * 0.25 + gkCa * 0.2,
    luckNoise: (rng() - 0.5) * 2.2,
  });

  const xgTable: XgLeagueRow[] = rawTeams.map((t, idx) => {
    const attDelta = (t.attPower - leagueBaseCa) / 14;
    const defDelta = (t.defPower - leagueBaseCa) / 14;
    const xgFor = round2(clamp((1.42 + attDelta * 0.42 + (rng() - 0.5) * 0.16) * sampleMatches, 5.5, 29.5));
    const xgAgainst = round2(clamp((1.38 - defDelta * 0.38 + (rng() - 0.5) * 0.16) * sampleMatches, 5.0, 27.5));
    const xgdPerMatch = (xgFor - xgAgainst) / sampleMatches;
    const expectedPoints = round1(clamp((1.38 + xgdPerMatch * 0.76) * sampleMatches, 4.5, 27.2));

    const actualPtsRaw = Math.round(clamp(expectedPoints + t.luckNoise, 2, sampleMatches * 3));
    const won = clamp(Math.floor(actualPtsRaw / 3), 0, sampleMatches);
    const drawn = clamp(actualPtsRaw - won * 3, 0, sampleMatches - won);
    const lost = Math.max(0, sampleMatches - won - drawn);
    const points = won * 3 + drawn;

    const goalsFor = Math.max(2, Math.round(xgFor + t.luckNoise * 0.65 + (rng() - 0.5) * 2.2));
    const goalsAgainst = Math.max(2, Math.round(xgAgainst - t.luckNoise * 0.45 + (rng() - 0.5) * 2.2));

    return {
      name: t.name,
      refKey: t.isManaged ? "club" : "",
      uid: t.isManaged ? 0 : 99000 + idx,
      played: sampleMatches,
      won,
      drawn,
      lost,
      goalsFor,
      goalsAgainst,
      points,
      xgFor,
      xgAgainst,
      expectedPoints,
      position: 0,
      expectedPosition: 0,
      isManagedClub: t.isManaged,
    };
  });

  // Assign actual position
  xgTable.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    const gdDiff = (b.goalsFor - b.goalsAgainst) - (a.goalsFor - a.goalsAgainst);
    if (gdDiff !== 0) return gdDiff;
    return b.goalsFor - a.goalsFor;
  });
  xgTable.forEach((row, i) => {
    row.position = i + 1;
  });

  // Assign expected position
  const byExpected = [...xgTable].sort((a, b) => {
    if (b.expectedPoints !== a.expectedPoints) return b.expectedPoints - a.expectedPoints;
    return (b.xgFor - b.xgAgainst) - (a.xgFor - a.xgAgainst);
  });
  byExpected.forEach((row, i) => {
    row.expectedPosition = i + 1;
  });

  // 2. Projected Player Analytics from Real Squad Players
  const playerAnalytics: PlayerXgMetric[] = sortedSquad.slice(0, 30).map((p, idx) => {
    const line = classifyPositionLine(p.position, p.isGoalkeeper);
    const ca = p.ca > 0 ? p.ca : 125;
    const quality = clamp((ca - 90) / 90, 0.15, 1.15);
    const isStarter = idx < 11;
    const appearances = isStarter ? clamp(Math.round(8 + rng() * 2), 7, 10) : clamp(Math.round(2 + rng() * 5), 1, 7);
    const minutes = appearances * (isStarter ? Math.round(78 + rng() * 12) : Math.round(32 + rng() * 34));
    const min90 = Math.max(0.5, minutes / 90);

    let xg = 0;
    let goals = 0;
    let xa = 0;
    let assists = 0;
    let shots = 0;
    let shotsOnTarget = 0;
    let keyPasses = 0;
    let passCompletionPct = 78;
    let tacklesPer90 = 1.2;
    let interceptionsPer90 = 0.9;
    let saves = 0;
    let xgPrevented = 0;

    if (line === "GK") {
      passCompletionPct = round1(clamp(68 + quality * 18 + (rng() - 0.5) * 6, 58, 91));
      saves = Math.round(min90 * (2.6 + rng() * 1.4));
      xgPrevented = round2((quality - 0.45) * min90 * 0.45 + (rng() - 0.45) * 1.1);
      tacklesPer90 = 0;
      interceptionsPer90 = round2(0.15 + rng() * 0.25);
    } else if (line === "ATT") {
      const isStriker = (p.position || "").toUpperCase().includes("ST") || (p.position || "").toUpperCase().includes("CF");
      xg = round2(min90 * (isStriker ? 0.42 + quality * 0.34 : 0.24 + quality * 0.26) * (0.82 + rng() * 0.38));
      goals = Math.max(0, Math.round(xg + (rng() - 0.46) * (isStriker ? 2.8 : 2.1)));
      xa = round2(min90 * (isStriker ? 0.12 + quality * 0.14 : 0.22 + quality * 0.24) * (0.8 + rng() * 0.4));
      assists = Math.max(0, Math.round(xa + (rng() - 0.48) * 1.6));
      shots = Math.max(goals, Math.round(xg / (0.11 + rng() * 0.06)));
      shotsOnTarget = Math.min(shots, Math.max(goals, Math.round(shots * (0.36 + quality * 0.16))));
      keyPasses = Math.max(assists, Math.round(xa * (5.2 + rng() * 2.2)));
      passCompletionPct = round1(clamp(72 + quality * 13 + (rng() - 0.5) * 6, 64, 90));
      tacklesPer90 = round2(0.55 + rng() * 0.75);
      interceptionsPer90 = round2(0.35 + rng() * 0.55);
    } else if (line === "MID") {
      xg = round2(min90 * (0.11 + quality * 0.16) * (0.75 + rng() * 0.5));
      goals = Math.max(0, Math.round(xg + (rng() - 0.48) * 1.5));
      xa = round2(min90 * (0.18 + quality * 0.24) * (0.78 + rng() * 0.44));
      assists = Math.max(0, Math.round(xa + (rng() - 0.48) * 1.8));
      shots = Math.max(goals, Math.round(xg / (0.075 + rng() * 0.04)));
      shotsOnTarget = Math.min(shots, Math.max(goals, Math.round(shots * (0.32 + quality * 0.15))));
      keyPasses = Math.max(assists, Math.round(xa * (5.8 + rng() * 2.4)));
      passCompletionPct = round1(clamp(80 + quality * 12 + (rng() - 0.5) * 5, 74, 95));
      tacklesPer90 = round2(1.5 + quality * 1.1 + rng() * 0.9);
      interceptionsPer90 = round2(1.1 + quality * 0.8 + rng() * 0.8);
    } else {
      xg = round2(min90 * (0.04 + quality * 0.06) * (0.7 + rng() * 0.6));
      goals = Math.max(0, Math.round(xg + (rng() - 0.54) * 0.9));
      xa = round2(min90 * (0.06 + quality * 0.11) * (0.75 + rng() * 0.5));
      assists = Math.max(0, Math.round(xa + (rng() - 0.5) * 1.1));
      shots = Math.max(goals, Math.round(xg / (0.08 + rng() * 0.04)));
      shotsOnTarget = Math.min(shots, Math.max(goals, Math.round(shots * 0.34)));
      keyPasses = Math.max(assists, Math.round(xa * (5.5 + rng() * 2)));
      passCompletionPct = round1(clamp(79 + quality * 13 + (rng() - 0.5) * 5, 72, 95));
      tacklesPer90 = round2(1.9 + quality * 1.3 + rng() * 1.0);
      interceptionsPer90 = round2(1.4 + quality * 1.0 + rng() * 0.9);
    }

    const avgRating = round2(
      clamp(6.55 + quality * 0.72 + (goals - xg) * 0.05 + (rng() - 0.45) * 0.35, 6.15, 7.95)
    );

    return {
      name: p.name,
      refKey: p.refKey,
      uid: p.uid,
      position: p.position || (p.isGoalkeeper ? "GK" : "MC"),
      ca,
      appearances,
      minutes,
      goals,
      xg,
      assists,
      xa,
      shots,
      shotsOnTarget,
      keyPasses,
      passCompletionPct,
      tacklesPer90,
      interceptionsPer90,
      saves,
      xgPrevented,
      avgRating,
    };
  });

  // 3. Projected Shot Map (half-pitch coordinates: x in [12..88], y in [64..97], goal at (50, 100))
  const shooterPool = playerAnalytics.filter((p) => classifyPositionLine(p.position) !== "GK").slice(0, 10);
  const shotMap: ShotMapPoint[] = [];
  const totalOwnShots = 26;
  const totalOppShots = 9;

  const makeShot = (isFor: boolean, idx: number): ShotMapPoint => {
    // Cluster shots realistically in the box, half-spaces, and edge of the box
    const isClose = rng() < (isFor ? 0.58 : 0.45);
    const x = round1(
      isClose
        ? clamp(50 + (rng() - 0.5) * 34, 28, 72)
        : clamp(50 + (rng() - 0.5) * 62, 14, 86)
    );
    const y = round1(isClose ? clamp(84 + rng() * 13.5, 83, 97.5) : clamp(67 + rng() * 17, 66, 84));
    const dx = Math.abs(x - 50) * 0.68;
    const dy = Math.max(2, 100 - y) * 1.05;
    const dist = Math.sqrt(dx * dx + dy * dy);
    const xg = round2(clamp(0.68 * Math.exp(-dist / 14.5) + (rng() - 0.45) * 0.07, 0.02, 0.78));

    const roll = rng();
    let outcome: ShotMapOutcome;
    if (roll < xg * (isFor ? 1.08 : 0.88)) outcome = "goal";
    else if (roll < xg + 0.34) outcome = "saved";
    else if (roll < xg + 0.58) outcome = "blocked";
    else outcome = "missed";

    const shooter =
      isFor && shooterPool.length > 0
        ? shooterPool[Math.min(shooterPool.length - 1, Math.floor(Math.pow(rng(), 1.65) * shooterPool.length))]
        : null;

    return {
      x,
      y,
      xg,
      outcome,
      playerName: isFor ? shooter?.name || `Cầu thủ #${idx + 1}` : `Đối thủ #${idx + 1}`,
      minute: clamp(Math.round(3 + rng() * 89), 1, 94),
      isFor,
    };
  };

  for (let i = 0; i < totalOwnShots; i++) shotMap.push(makeShot(true, i));
  for (let i = 0; i < totalOppShots; i++) shotMap.push(makeShot(false, i));

  // 4. Projected 6x4 Action Zone Heat Map from Real Squad Positional Balance
  let leftStrength = 0;
  let centerStrength = 0;
  let rightStrength = 0;
  for (const p of sortedSquad.slice(0, 18)) {
    const bias = detectSideBias(p.position);
    const w = p.ca > 0 ? p.ca : 120;
    if (bias === "L") leftStrength += w;
    else if (bias === "R") rightStrength += w;
    else centerStrength += w * 0.55;
  }
  const sideSum = leftStrength + centerStrength + rightStrength || 1;
  const leftFactor = clamp(0.85 + (leftStrength / sideSum) * 0.9, 0.75, 1.35);
  const centerFactor = clamp(0.9 + (centerStrength / sideSum) * 0.7, 0.85, 1.35);
  const rightFactor = clamp(0.85 + (rightStrength / sideSum) * 0.9, 0.75, 1.35);
  const attTilt = clamp(1 + (attCa - defCa) / 80, 0.85, 1.25);

  const baseGrid: number[][] = [
    [24, 38, 36, 22], // Col 0: Deep defense
    [36, 52, 50, 34], // Col 1: Build-up defense
    [48, 68, 66, 46], // Col 2: Deep midfield
    [56, 76, 74, 54], // Col 3: Advanced midfield
    [64, 80, 78, 60], // Col 4: Final third entry
    [52, 72, 70, 48], // Col 5: Box & byline
  ];

  const heatZones: HeatZoneGrid = baseGrid.map((col, cIdx) => {
    const thirdBoost = cIdx >= 4 ? attTilt : cIdx < 2 ? 2 - attTilt : 1;
    const rowFactors = [leftFactor, centerFactor, centerFactor, rightFactor];
    return col.map((val, rIdx) =>
      Math.round(clamp(val * thirdBoost * rowFactors[rIdx] + (rng() - 0.5) * 9, 14, 96))
    );
  });

  // 5. Projected Pass Map (Best XI average positions + weighted passing links)
  const slots: Array<{
    key: string;
    line: TacticalLine;
    side: "L" | "C" | "R";
    label: string;
    x: number;
    y: number;
  }> = [
    { key: "GK", line: "GK", side: "C", label: "GK", x: 10, y: 50 },
    { key: "DL", line: "DEF", side: "L", label: "DL", x: 31, y: 15 },
    { key: "DCL", line: "DEF", side: "C", label: "DC", x: 26, y: 38 },
    { key: "DCR", line: "DEF", side: "C", label: "DC", x: 26, y: 62 },
    { key: "DR", line: "DEF", side: "R", label: "DR", x: 32, y: 85 },
    { key: "DM", line: "MID", side: "C", label: "DM", x: 45, y: 50 },
    { key: "MCL", line: "MID", side: "L", label: "MC", x: 58, y: 31 },
    { key: "MCR", line: "MID", side: "R", label: "MC", x: 60, y: 69 },
    { key: "AML", line: "ATT", side: "L", label: "AML", x: 76, y: 18 },
    { key: "AMR", line: "ATT", side: "R", label: "AMR", x: 77, y: 82 },
    { key: "ST", line: "ATT", side: "C", label: "ST", x: 85, y: 50 },
  ];

  const usedUids = new Set<string>();
  const pickForSlot = (line: TacticalLine, side: "L" | "C" | "R"): SquadPlayer | null => {
    const unused = sortedSquad.filter((p) => !usedUids.has(p.refKey || String(p.uid) || p.name));
    if (unused.length === 0) return null;

    const exact = unused.find(
      (p) => classifyPositionLine(p.position, p.isGoalkeeper) === line && detectSideBias(p.position) === side
    );
    if (exact) {
      usedUids.add(exact.refKey || String(exact.uid) || exact.name);
      return exact;
    }
    const sameLine = unused.find((p) => classifyPositionLine(p.position, p.isGoalkeeper) === line);
    if (sameLine) {
      usedUids.add(sameLine.refKey || String(sameLine.uid) || sameLine.name);
      return sameLine;
    }
    const fallback = unused.find((p) => !p.isGoalkeeper) || unused[0];
    usedUids.add(fallback.refKey || String(fallback.uid) || fallback.name);
    return fallback;
  };

  const passNodes: PassMapNode[] = slots.map((slot, idx) => {
    const picked = pickForSlot(slot.line, slot.side);
    const ca = picked?.ca || Math.round(avgSquadCa);
    const quality = clamp((ca - 90) / 90, 0.2, 1.1);
    const baseTouches =
      slot.key === "DM" || slot.key === "MCL" || slot.key === "MCR"
        ? 78
        : slot.line === "DEF"
          ? 68
          : slot.line === "ATT"
            ? 48
            : 36;
    const touches = Math.round(baseTouches + quality * 18 + (rng() - 0.5) * 14);
    const passPct = round1(
      clamp(
        (slot.line === "MID" || slot.line === "DEF" ? 82 : slot.line === "GK" ? 74 : 75) +
          quality * 11 +
          (rng() - 0.5) * 5,
        66,
        96
      )
    );

    return {
      id: picked?.refKey || `slot_${idx}`,
      name: picked?.name || `Vị trí ${slot.label}`,
      position: picked?.position || slot.label,
      x: round1(clamp(slot.x + (rng() - 0.5) * 3.6, 8, 92)),
      y: round1(clamp(slot.y + (rng() - 0.5) * 4.0, 10, 90)),
      touches,
      passPct,
    };
  });

  const linkPairs: Array<[number, number, number]> = [
    [0, 2, 12], [0, 3, 11],
    [2, 3, 21], [2, 1, 17], [3, 4, 18],
    [2, 5, 19], [3, 5, 18], [1, 6, 15], [4, 7, 16],
    [5, 6, 22], [5, 7, 21], [6, 7, 16],
    [1, 8, 14], [4, 9, 15],
    [6, 8, 17], [7, 9, 18],
    [6, 10, 13], [7, 10, 14], [5, 8, 9], [5, 9, 9],
    [8, 10, 12], [9, 10, 13],
  ];

  const passLinks: PassMapLink[] = linkPairs
    .filter(([a, b]) => passNodes[a] && passNodes[b])
    .map(([a, b, base]) => ({
      from: passNodes[a].id,
      to: passNodes[b].id,
      count: Math.max(5, Math.round(base + (rng() - 0.45) * 8)),
    }));

  return {
    ok: true,
    clubName: safeClubName,
    competitionName: "Giải VĐQG (Chẩn đoán Dự phóng)",
    gameDate: safeDate,
    preSeason: true,
    dataSource: "v5_projected",
    xgTable,
    playerAnalytics,
    shotMap,
    heatZones,
    passNodes,
    passLinks,
  };
}
