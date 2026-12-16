/**
 * Tactical Match Visuals Pro — Pure Types & Analytics Computation Helpers
 * Supports Pass Map, Shot Map, Assist Zones, Action Zones, Heat Radar, Match Momentum & xG Story.
 */

export type MatchMapsSideRequest = "auto" | "home" | "away";
export type MatchMapsSide = "home" | "away";
export type MatchClinicalRating =
  | "clinical"
  | "sharp"
  | "average"
  | "wasteful"
  | "none";

export interface MatchMapsFixtureInfo {
  name: string;
  date: string;
  competition: string;
  opponent: string;
  venue: string;
  homeTeam: string;
  awayTeam: string;
  homeTeamUid: number;
  awayTeamUid: number;
  homeScore: number | null;
  awayScore: number | null;
  homeShots: number;
  awayShots: number;
  homeShotsOnTarget: number;
  awayShotsOnTarget: number;
  homePossession: number | null;
  awayPossession: number | null;
  managedSide: MatchMapsSide;
  potm: string;
  potmUid: number;
  potmRefKey: string;
  potmRating: number;
  summary: string;
  keyFindings: string[];
}

export interface MatchShotLocationPoint {
  zone: string;
  label: string;
  count: number;
  xg: number;
  x?: number;
  y?: number;
  outcome?: "goal" | "saved" | "blocked" | "missed";
  minute?: number;
  playerName?: string;
}

export interface MatchAssistZoneBreakdown {
  insideBox: number;
  outsideBoxCentral: number;
  outsideBoxLeft: number;
  outsideBoxRight: number;
  ownHalf: number;
}

export interface MatchShotMapSummary {
  expectedGoals: number;
  goals: number;
  shots: number;
  shotsOnTarget: number;
  shotsSaved: number;
  shotsBlocked: number;
  shotsMissed: number;
  withFeet: number;
  withHead: number;
  setPiece: number;
  xgDelta: number;
  conversionPct: number;
  onTargetPct: number;
  xgPerShot: number;
  clinicalRating: MatchClinicalRating;
  performanceSummary: string;
  locations: MatchShotLocationPoint[];
  assistZones: MatchAssistZoneBreakdown;
}

export interface MatchPassMapNode {
  id: string;
  uid: number;
  refKey: string;
  name: string;
  position: string;
  squadNumber: number;
  x: number;
  y: number;
  hasLiveCoords?: boolean;
  passes: number;
  totalCombinations: number;
  passMapSize: number;
  completionPct: number;
  rating: number;
  isSub: boolean;
}

export interface MatchPassMapLink {
  from: string;
  to: string;
  fromName: string;
  toName: string;
  count: number;
  size: number;
  colorScale: number;
}

export interface MatchPassMapData {
  players: MatchPassMapNode[];
  links: MatchPassMapLink[];
  completionPct: number;
  playersIncluded?: string;
}

export interface MatchActionZoneThirds {
  defensive: number;
  middle: number;
  attacking: number;
}

export interface MatchActionZoneData {
  summary: string;
  homeZones: number[];
  awayZones: number[];
  homeThirds?: MatchActionZoneThirds;
  awayThirds?: MatchActionZoneThirds;
}

export interface MatchHeatMapPlayer {
  side: MatchMapsSide;
  uid: number;
  refKey: string;
  name: string;
  position: string;
  squadNumber: number;
  playerIndex: number;
  isSub: boolean;
  avgX: number;
  avgY: number;
  passes: number;
  completionPct: number;
  rating: number;
  heatGrid: number[][];
}

export interface MatchMomentumPoint {
  minute: number;
  homeMomentum: number;
  awayMomentum: number;
  delta: number;
  homeXg: number;
  awayXg: number;
  homeGoals: number;
  awayGoals: number;
  event?: string;
}

export interface MatchAnalyticsMapsResponse {
  ok: boolean;
  available: boolean;
  error?: string;
  reason?: string;
  side: MatchMapsSideRequest;
  activeSide: MatchMapsSide;
  fixture: MatchMapsFixtureInfo;
  homeShotMap: MatchShotMapSummary;
  awayShotMap: MatchShotMapSummary;
  homePassMap: MatchPassMapData;
  awayPassMap: MatchPassMapData;
  actionZones: MatchActionZoneData;
  heatMapPlayers: MatchHeatMapPlayer[];
  momentum: MatchMomentumPoint[];
}

// ==================== Computed Analytics Types ====================

export interface LayoutPassNode extends MatchPassMapNode {
  layoutX: number;
  layoutY: number;
  linkVolume: number;
  degree: number;
  radius: number;
  isIsolated: boolean;
  isHub: boolean;
  topPartnerName: string;
  topPartnerCount: number;
}

export interface LayoutPassLink extends MatchPassMapLink {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  thickness: number;
  strengthRatio: number;
}

export interface PassingPartnership {
  fromId: string;
  toId: string;
  fromName: string;
  toName: string;
  count: number;
  sharePct: number;
}

export interface PassingTriangle {
  ids: [string, string, string];
  names: [string, string, string];
  totalPasses: number;
  minEdge: number;
}

export interface PassNetworkLayoutResult {
  nodes: LayoutPassNode[];
  links: LayoutPassLink[];
  topPartnerships: PassingPartnership[];
  topTriangles: PassingTriangle[];
  isolatedPlayers: LayoutPassNode[];
  hubPlayer: LayoutPassNode | null;
  totalLinkPasses: number;
  averageLineHeight: number;
  teamCompletionPct: number;
  usedFallbackCoords: boolean;
}

export interface ShotPitchZoneVisual {
  zone: string;
  label: string;
  count: number;
  xg: number;
  x: number;
  y: number;
  sharePct: number;
}

export interface ShotEfficiencySummary {
  expectedGoals: number;
  goals: number;
  shots: number;
  shotsOnTarget: number;
  shotsSaved: number;
  shotsBlocked: number;
  shotsMissed: number;
  xgDelta: number;
  conversionPct: number;
  onTargetPct: number;
  xgPerShot: number;
  openPlayShots: number;
  setPieceShots: number;
  openPlayPct: number;
  setPiecePct: number;
  withFeet: number;
  withHead: number;
  otherBodyShots: number;
  feetPct: number;
  headPct: number;
  clinicalRating: MatchClinicalRating;
  clinicalLabelVi: string;
  verdictVi: string;
  zones: ShotPitchZoneVisual[];
  assistTotal: number;
  assistZones: MatchAssistZoneBreakdown;
}

export interface ActionZoneThirdComparison {
  key: "defensive" | "middle" | "attacking";
  labelVi: string;
  homePct: number;
  awayPct: number;
  homeSharePct: number;
  awaySharePct: number;
  winner: "home" | "away" | "even";
  diff: number;
}

export interface ActionZoneDominanceResult {
  hasData: boolean;
  homeThirds: MatchActionZoneThirds;
  awayThirds: MatchActionZoneThirds;
  thirds: ActionZoneThirdComparison[];
  homeFieldTiltPct: number;
  awayFieldTiltPct: number;
  dominantZone: "defensive" | "middle" | "attacking";
  verdictVi: string;
  tagsVi: string[];
  liveSummary: string;
}

export interface MomentumSeriesResult {
  points: MatchMomentumPoint[];
  isLive: boolean;
  peakHomeMinute: number;
  peakAwayMinute: number;
  finalHomeXg: number;
  finalAwayXg: number;
  homeDominancePct: number;
  awayDominancePct: number;
}

export interface PlayerActivityRadarSummary {
  grid: number[][];
  peakIntensity: number;
  primaryThirdVi: string;
  primaryChannelVi: string;
  defThirdPct: number;
  midThirdPct: number;
  attThirdPct: number;
  leftPct: number;
  centerPct: number;
  rightPct: number;
}

// ==================== Utility Primitives ====================

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  if (value < min) return min;
  if (value > max) return max;
  return value;
}

export function roundTo(value: number, decimals = 1): number {
  if (!Number.isFinite(value)) return 0;
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

export function shortPlayerName(fullName: string): string {
  const cleaned = (fullName || "").trim();
  if (!cleaned) return "?";
  const parts = cleaned.split(/\s+/);
  const last = parts[parts.length - 1];
  return last.length > 12 ? last.slice(0, 11) + "…" : last;
}

function isGoalkeeperPosition(position: string): boolean {
  const p = (position || "").trim().toUpperCase();
  return p === "GK" || p.startsWith("GK") || p.includes("THỦ MÔN");
}

const DEFAULT_FORMATION_SLOTS: ReadonlyArray<readonly [number, number]> = [
  [11, 50], // GK
  [27, 16], // DL
  [24, 38], // DCL
  [24, 62], // DCR
  [27, 84], // DR
  [43, 50], // DM
  [57, 31], // MCL
  [57, 69], // MCR
  [75, 18], // AML
  [75, 82], // AMR
  [86, 50], // ST
  [65, 24],
  [65, 76],
  [79, 39],
  [79, 61],
  [48, 22],
];

export function inferPositionalCoords(
  position: string,
  slotIndex: number,
  sameRoleCount = 0
): { x: number; y: number } {
  const p = (position || "").trim().toUpperCase();
  const offset = sameRoleCount === 0 ? 0 : sameRoleCount % 2 === 1 ? 14 : -14;

  if (isGoalkeeperPosition(p)) return { x: 11, y: 50 };
  if (p.includes("WBL")) return { x: 37, y: 14 };
  if (p.includes("WBR")) return { x: 37, y: 86 };
  if (p.includes("DL") || p.includes("LB")) return { x: 27, y: 16 };
  if (p.includes("DR") || p.includes("RB")) return { x: 27, y: 84 };
  if (p.includes("DC") || p.includes("CB")) {
    const y = sameRoleCount === 0 ? 38 : sameRoleCount === 1 ? 62 : 50;
    return { x: 24, y };
  }
  if (p.includes("DM")) {
    const y = sameRoleCount === 0 ? 50 : clampNumber(50 + offset, 28, 72);
    return { x: 42, y };
  }
  if (p.includes("AML") || p.includes("LW")) return { x: 75, y: 18 };
  if (p.includes("AMR") || p.includes("RW")) return { x: 75, y: 82 };
  if (p.includes("AMC") || p.includes("AM")) {
    return { x: 71, y: clampNumber(50 + offset, 28, 72) };
  }
  if (p.includes("ML") || p.includes("LM")) return { x: 56, y: 16 };
  if (p.includes("MR") || p.includes("RM")) return { x: 56, y: 84 };
  if (p.includes("MC") || p.includes("CM")) {
    const y = sameRoleCount === 0 ? 35 : sameRoleCount === 1 ? 65 : 50;
    return { x: 56, y };
  }
  if (p.includes("ST") || p.includes("CF") || p.includes("FW")) {
    const y = sameRoleCount === 0 ? 50 : sameRoleCount === 1 ? 37 : 63;
    return { x: 85, y };
  }

  const slot =
    DEFAULT_FORMATION_SLOTS[
      Math.abs(slotIndex) % DEFAULT_FORMATION_SLOTS.length
    ];
  return { x: slot[0], y: slot[1] };
}

function normalizeRawCoordPair(
  rawX: number,
  rawY: number,
  maxAbsX: number,
  maxAbsY: number
): { x: number; y: number } {
  let x = Number.isFinite(rawX) ? rawX : 50;
  let y = Number.isFinite(rawY) ? rawY : 50;

  // Handle normalized 0..1 coordinates
  if (maxAbsX > 0 && maxAbsX <= 1.05 && maxAbsY > 0 && maxAbsY <= 1.05) {
    x *= 100;
    y *= 100;
  } else if (maxAbsX > 100.5 || maxAbsY > 100.5) {
    // Handle raw pitch pixel or index coordinates by scaling against observed max
    if (maxAbsX > 0) x = (x / maxAbsX) * 100;
    if (maxAbsY > 0) y = (y / maxAbsY) * 100;
  }

  return {
    x: clampNumber(x, 8, 92),
    y: clampNumber(y, 8, 92),
  };
}

// ==================== 1. Pass Network Layout & Insights ====================

export function computePassNetworkLayout(
  passMap: MatchPassMapData | null | undefined
): PassNetworkLayoutResult {
  const rawPlayers = passMap?.players ?? [];
  const rawLinks = passMap?.links ?? [];

  if (rawPlayers.length === 0) {
    return {
      nodes: [],
      links: [],
      topPartnerships: [],
      topTriangles: [],
      isolatedPlayers: [],
      hubPlayer: null,
      totalLinkPasses: 0,
      averageLineHeight: 0,
      teamCompletionPct: roundTo(
        clampNumber(passMap?.completionPct ?? 0, 0, 100),
        1
      ),
      usedFallbackCoords: false,
    };
  }

  // Detect whether live coordinates are usable or collapsed/identical/raw indices
  const finiteCoords = rawPlayers.filter(
    (p) =>
      Number.isFinite(p.x) &&
      Number.isFinite(p.y) &&
      (p.hasLiveCoords !== false) &&
      (Math.abs(p.x) > 0.01 || Math.abs(p.y) > 0.01)
  );
  const xs = finiteCoords.map((p) => p.x);
  const ys = finiteCoords.map((p) => p.y);
  const spreadX = xs.length > 1 ? Math.max(...xs) - Math.min(...xs) : 0;
  const spreadY = ys.length > 1 ? Math.max(...ys) - Math.min(...ys) : 0;
  const maxAbsX = xs.length > 0 ? Math.max(...xs.map((v) => Math.abs(v))) : 0;
  const maxAbsY = ys.length > 0 ? Math.max(...ys.map((v) => Math.abs(v))) : 0;

  const hasUsableLiveSpread =
    finiteCoords.length >= Math.max(2, Math.floor(rawPlayers.length * 0.6)) &&
    (spreadX > 0.15 || spreadY > 0.15);

  const roleCounter = new Map<string, number>();
  const positioned = rawPlayers.map((p, idx) => {
    let lx: number;
    let ly: number;
    if (hasUsableLiveSpread && p.hasLiveCoords !== false) {
      const norm = normalizeRawCoordPair(p.x, p.y, maxAbsX, maxAbsY);
      lx = norm.x;
      ly = norm.y;
    } else {
      const roleKey = (p.position || `slot_${idx}`).trim().toUpperCase();
      const seen = roleCounter.get(roleKey) ?? 0;
      roleCounter.set(roleKey, seen + 1);
      const inferred = inferPositionalCoords(p.position, idx, seen);
      lx = clampNumber(inferred.x, 8, 92);
      ly = clampNumber(inferred.y, 8, 92);
    }
    return {
      raw: p,
      x: lx,
      y: ly,
    };
  });

  // Gentle iterative collision repulsion so player circles stay cleanly separated inside [8..92]
  const minDistance = 9.5;
  for (let iter = 0; iter < 12; iter++) {
    let moved = false;
    for (let i = 0; i < positioned.length; i++) {
      for (let j = i + 1; j < positioned.length; j++) {
        const a = positioned[i];
        const b = positioned[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist < minDistance) {
          if (dist < 0.001) {
            dx = (i % 2 === 0 ? 1 : -1) * 0.7;
            dy = (j % 2 === 0 ? 1 : -1) * 0.7;
            dist = Math.hypot(dx, dy);
          }
          const push = (minDistance - dist) * 0.52;
          const ux = dx / dist;
          const uy = dy / dist;
          a.x = clampNumber(a.x - ux * push, 8, 92);
          a.y = clampNumber(a.y - uy * push, 8, 92);
          b.x = clampNumber(b.x + ux * push, 8, 92);
          b.y = clampNumber(b.y + uy * push, 8, 92);
          moved = true;
        }
      }
    }
    if (!moved) break;
  }

  // Deduplicate & index node map
  const nodePosById = new Map<string, { x: number; y: number; name: string }>();
  for (const item of positioned) {
    nodePosById.set(item.raw.id, {
      x: roundTo(item.x, 2),
      y: roundTo(item.y, 2),
      name: item.raw.name,
    });
  }

  // Merge links across undirected pairs and discard invalid/self links
  const mergedEdges = new Map<string, MatchPassMapLink>();
  for (const lnk of rawLinks) {
    if (!lnk.from || !lnk.to || lnk.from === lnk.to) continue;
    if (!nodePosById.has(lnk.from) || !nodePosById.has(lnk.to)) continue;
    const count = Math.max(0, Math.round(Number(lnk.count) || 0));
    if (count <= 0) continue;

    const key =
      lnk.from < lnk.to ? `${lnk.from}::${lnk.to}` : `${lnk.to}::${lnk.from}`;
    const existing = mergedEdges.get(key);
    if (existing) {
      existing.count += count;
      existing.size = Math.max(existing.size, lnk.size || count);
      existing.colorScale = Math.max(existing.colorScale, lnk.colorScale || 0);
    } else {
      mergedEdges.set(key, {
        from: lnk.from,
        to: lnk.to,
        fromName: lnk.fromName || nodePosById.get(lnk.from)?.name || lnk.from,
        toName: lnk.toName || nodePosById.get(lnk.to)?.name || lnk.to,
        count,
        size: lnk.size || count,
        colorScale: lnk.colorScale || 0,
      });
    }
  }

  const edgeList = Array.from(mergedEdges.values()).sort(
    (a, b) => b.count - a.count
  );
  const maxLinkCount = edgeList.length > 0 ? edgeList[0].count : 1;
  const totalLinkPasses = edgeList.reduce((acc, e) => acc + e.count, 0);

  // Per-node adjacency & volume stats
  const adjacency = new Map<string, Map<string, number>>();
  const volumeByNode = new Map<string, number>();
  for (const item of positioned) {
    adjacency.set(item.raw.id, new Map());
    volumeByNode.set(item.raw.id, 0);
  }
  for (const e of edgeList) {
    adjacency.get(e.from)?.set(e.to, e.count);
    adjacency.get(e.to)?.set(e.from, e.count);
    volumeByNode.set(e.from, (volumeByNode.get(e.from) ?? 0) + e.count);
    volumeByNode.set(e.to, (volumeByNode.get(e.to) ?? 0) + e.count);
  }

  // Compute node volumes and isolation threshold (outfield players)
  const effectiveVolumes = positioned.map((item) => {
    const lv = volumeByNode.get(item.raw.id) ?? 0;
    return Math.max(item.raw.passes || 0, item.raw.totalCombinations || 0, lv);
  });
  const maxNodeVolume = Math.max(1, ...effectiveVolumes);
  const outfieldVolumes = positioned
    .map((item, idx) => ({
      isGk: isGoalkeeperPosition(item.raw.position),
      isSub: Boolean(item.raw.isSub),
      vol: effectiveVolumes[idx],
    }))
    .filter((v) => !v.isGk && !v.isSub)
    .map((v) => v.vol);
  const avgOutfieldVol =
    outfieldVolumes.length > 0
      ? outfieldVolumes.reduce((a, b) => a + b, 0) / outfieldVolumes.length
      : 0;
  const isolationThreshold = Math.max(3, avgOutfieldVol * 0.42);

  let hubId = "";
  let hubScore = -1;
  for (let i = 0; i < positioned.length; i++) {
    const item = positioned[i];
    if (isGoalkeeperPosition(item.raw.position)) continue;
    const score =
      effectiveVolumes[i] + (adjacency.get(item.raw.id)?.size ?? 0) * 1.5;
    if (score > hubScore) {
      hubScore = score;
      hubId = item.raw.id;
    }
  }

  const nodes: LayoutPassNode[] = positioned.map((item, idx) => {
    const p = item.raw;
    const neighbors = adjacency.get(p.id);
    const linkVolume = volumeByNode.get(p.id) ?? 0;
    const degree = neighbors ? neighbors.size : 0;
    const vol = effectiveVolumes[idx];

    let topPartnerName = "";
    let topPartnerCount = 0;
    if (neighbors) {
      for (const [peerId, cnt] of neighbors.entries()) {
        if (cnt > topPartnerCount) {
          topPartnerCount = cnt;
          topPartnerName = nodePosById.get(peerId)?.name || peerId;
        }
      }
    }

    const gk = isGoalkeeperPosition(p.position);
    const hasNetwork = edgeList.length > 0 || avgOutfieldVol > 0;
    const isIsolated =
      hasNetwork &&
      !gk &&
      !p.isSub &&
      (vol <= isolationThreshold || (edgeList.length >= 4 && degree <= 1));

    const radius = roundTo(11 + (vol / maxNodeVolume) * 8.5, 2);

    return {
      ...p,
      layoutX: roundTo(item.x, 2),
      layoutY: roundTo(item.y, 2),
      linkVolume,
      degree,
      radius,
      isIsolated,
      isHub: p.id === hubId && hubScore > 0,
      topPartnerName,
      topPartnerCount,
    };
  });

  const links: LayoutPassLink[] = edgeList.map((e) => {
    const fromPos = nodePosById.get(e.from)!;
    const toPos = nodePosById.get(e.to)!;
    const ratio = clampNumber(e.count / maxLinkCount, 0.12, 1);
    return {
      ...e,
      x1: fromPos.x,
      y1: fromPos.y,
      x2: toPos.x,
      y2: toPos.y,
      thickness: roundTo(1.4 + ratio * 5.2, 2),
      strengthRatio: roundTo(ratio, 3),
    };
  });

  const topPartnerships: PassingPartnership[] = edgeList
    .slice(0, 5)
    .map((e) => ({
      fromId: e.from,
      toId: e.to,
      fromName: e.fromName,
      toName: e.toName,
      count: e.count,
      sharePct:
        totalLinkPasses > 0 ? roundTo((e.count / totalLinkPasses) * 100, 1) : 0,
    }));

  // Detect closed passing triangles (A-B-C)
  const triangles: PassingTriangle[] = [];
  const nodeIds = nodes.map((n) => n.id);
  for (let i = 0; i < nodeIds.length; i++) {
    const a = nodeIds[i];
    const adjA = adjacency.get(a);
    if (!adjA || adjA.size < 2) continue;
    for (let j = i + 1; j < nodeIds.length; j++) {
      const b = nodeIds[j];
      const ab = adjA.get(b);
      if (!ab) continue;
      const adjB = adjacency.get(b);
      if (!adjB) continue;
      for (let k = j + 1; k < nodeIds.length; k++) {
        const c = nodeIds[k];
        const ac = adjA.get(c);
        const bc = adjB.get(c);
        if (!ac || !bc) continue;
        triangles.push({
          ids: [a, b, c],
          names: [
            nodePosById.get(a)?.name || a,
            nodePosById.get(b)?.name || b,
            nodePosById.get(c)?.name || c,
          ],
          totalPasses: ab + ac + bc,
          minEdge: Math.min(ab, ac, bc),
        });
      }
    }
  }
  triangles.sort(
    (a, b) => b.totalPasses - a.totalPasses || b.minEdge - a.minEdge
  );

  const isolatedPlayers = nodes
    .filter((n) => n.isIsolated)
    .sort((a, b) => a.linkVolume - b.linkVolume || a.passes - b.passes);

  const hubPlayer = nodes.find((n) => n.isHub) ?? null;

  // Average defensive/outfield line height (excluding GK)
  const outfieldXs = nodes
    .filter((n) => !isGoalkeeperPosition(n.position) && !n.isSub)
    .map((n) => n.layoutX);
  const averageLineHeight =
    outfieldXs.length > 0
      ? roundTo(outfieldXs.reduce((a, b) => a + b, 0) / outfieldXs.length, 1)
      : 50;

  let teamCompletionPct = clampNumber(passMap?.completionPct ?? 0, 0, 100);
  if (teamCompletionPct <= 0) {
    const validPcts = nodes
      .map((n) => n.completionPct)
      .filter((v) => v > 0 && v <= 100);
    if (validPcts.length > 0) {
      teamCompletionPct =
        validPcts.reduce((a, b) => a + b, 0) / validPcts.length;
    }
  }

  return {
    nodes,
    links,
    topPartnerships,
    topTriangles: triangles.slice(0, 3),
    isolatedPlayers,
    hubPlayer,
    totalLinkPasses,
    averageLineHeight,
    teamCompletionPct: roundTo(teamCompletionPct, 1),
    usedFallbackCoords: !hasUsableLiveSpread,
  };
}

// ==================== 2. Shot Efficiency & Zone Breakdown ====================

function mapZoneCoords(zoneKey: string, idx: number): { x: number; y: number } {
  const z = (zoneKey || "").toLowerCase();
  if (z.includes("six_yard") || z.includes("5m50") || z.includes("six"))
    return { x: 50, y: 93 };
  if (z.includes("penalty") || z.includes("inside_box") || z.includes("16m50"))
    return { x: 50, y: 82 };
  if (z.includes("outside_left") || z.includes("left"))
    return { x: 24, y: 69 };
  if (z.includes("outside_right") || z.includes("right"))
    return { x: 76, y: 69 };
  if (z.includes("outside_central") || z.includes("outside"))
    return { x: 50, y: 64 };
  if (z.includes("own_half")) return { x: 50, y: 54 };

  const defaults = [
    { x: 50, y: 92 },
    { x: 38, y: 82 },
    { x: 62, y: 82 },
    { x: 50, y: 65 },
    { x: 26, y: 72 },
    { x: 74, y: 72 },
  ];
  return defaults[idx % defaults.length];
}

export function computeShotEfficiencySummary(
  shotMap: MatchShotMapSummary | null | undefined
): ShotEfficiencySummary {
  const xg = roundTo(clampNumber(shotMap?.expectedGoals ?? 0, 0, 30), 2);
  const goals = Math.max(0, Math.round(shotMap?.goals ?? 0));
  const onTarget = Math.max(goals, Math.round(shotMap?.shotsOnTarget ?? 0));
  const saved = Math.max(
    0,
    Math.round(shotMap?.shotsSaved ?? Math.max(0, onTarget - goals))
  );
  const blocked = Math.max(0, Math.round(shotMap?.shotsBlocked ?? 0));
  const rawShots = Math.max(0, Math.round(shotMap?.shots ?? 0));
  const rawMissed = Math.max(0, Math.round(shotMap?.shotsMissed ?? 0));

  const shots = Math.max(rawShots, onTarget, goals + saved + blocked + rawMissed);
  const missed =
    rawMissed > 0
      ? rawMissed
      : Math.max(0, shots - goals - saved - blocked);

  const xgDelta = roundTo(goals - xg, 2);
  const conversionPct = shots > 0 ? roundTo((goals / shots) * 100, 1) : 0;
  const onTargetPct = shots > 0 ? roundTo((onTarget / shots) * 100, 1) : 0;
  const xgPerShot = shots > 0 ? roundTo(xg / shots, 2) : 0;

  const setPieceShots = clampNumber(
    Math.round(shotMap?.setPiece ?? 0),
    0,
    shots
  );
  const openPlayShots = Math.max(0, shots - setPieceShots);
  const setPiecePct = shots > 0 ? roundTo((setPieceShots / shots) * 100, 1) : 0;
  const openPlayPct = shots > 0 ? roundTo(100 - setPiecePct, 1) : 0;

  const withFeet = clampNumber(Math.round(shotMap?.withFeet ?? 0), 0, shots);
  const withHead = clampNumber(Math.round(shotMap?.withHead ?? 0), 0, shots);
  const bodyTotal = withFeet + withHead;
  const otherBodyShots = Math.max(0, shots - bodyTotal);
  const feetPct =
    bodyTotal > 0 ? roundTo((withFeet / Math.max(shots, bodyTotal)) * 100, 1) : 0;
  const headPct =
    bodyTotal > 0 ? roundTo((withHead / Math.max(shots, bodyTotal)) * 100, 1) : 0;

  let clinicalRating: MatchClinicalRating = "none";
  if (shots > 0 || xg > 0.01 || goals > 0) {
    if (xgDelta >= 0.75 || (goals >= 2 && xgDelta >= 0.45 && onTargetPct >= 45)) {
      clinicalRating = "clinical";
    } else if (xgDelta >= 0.15 || (goals >= 1 && onTargetPct >= 50 && xgDelta >= -0.1)) {
      clinicalRating = "sharp";
    } else if (xgDelta <= -0.75 || (xg >= 1.2 && goals === 0)) {
      clinicalRating = "wasteful";
    } else {
      clinicalRating = "average";
    }
  }

  const clinicalLabelMap: Record<MatchClinicalRating, string> = {
    clinical: "Sát thủ (Vượt kỳ vọng xG)",
    sharp: "Sắc bén & Hiệu quả",
    average: "Đúng kỳ vọng xG",
    wasteful: "Phung phí cơ hội",
    none: "Chưa có dữ liệu dứt điểm",
  };

  let verdictVi = "Chưa có thống kê cú sút cho trận đấu này.";
  if (shots > 0) {
    if (clinicalRating === "clinical") {
      verdictVi = `Dứt điểm cực kỳ lạnh lùng (+${xgDelta.toFixed(2)} so với xG), tỷ lệ trúng đích đạt ${onTargetPct}%.`;
    } else if (clinicalRating === "sharp") {
      verdictVi = `Hiệu suất chuyển hóa cơ hội tốt (${conversionPct}% thành bàn, ${xgPerShot.toFixed(2)} xG/cú sút).`;
    } else if (clinicalRating === "wasteful") {
      verdictVi = `Tạo ra ${xg.toFixed(2)} xG nhưng chỉ ghi ${goals} bàn (${xgDelta.toFixed(2)}) — cần cải thiện độ chính xác khâu kết thúc.`;
    } else {
      verdictVi = `Khâu dứt điểm ở mức cân bằng (${goals} bàn từ ${xg.toFixed(2)} xG, ${onTarget}/${shots} trúng đích).`;
    }
  }

  const rawLocs = shotMap?.locations ?? [];
  let zones: ShotPitchZoneVisual[] = [];
  if (rawLocs.length > 0) {
    const totalLocShots = Math.max(
      1,
      rawLocs.reduce((acc, l) => acc + Math.max(1, l.count), 0)
    );
    zones = rawLocs.map((loc, idx) => {
      const coords =
        loc.x != null && loc.y != null
          ? {
              x: clampNumber(loc.x, 8, 92),
              y: clampNumber(loc.y, 52, 96),
            }
          : mapZoneCoords(loc.zone, idx);
      const count = Math.max(1, loc.count);
      return {
        zone: loc.zone,
        label: loc.label || loc.zone,
        count,
        xg: roundTo(loc.xg || 0, 2),
        x: coords.x,
        y: coords.y,
        sharePct: roundTo((count / totalLocShots) * 100, 1),
      };
    });
  } else if (shots > 0) {
    // Derive tactical shot zones proportionally when FM only returns aggregate shot types
    const closeCount = Math.max(
      goals > 0 ? 1 : 0,
      Math.round(shots * clampNumber(xgPerShot * 1.4, 0.14, 0.36))
    );
    const boxCount = Math.max(
      0,
      Math.round(shots * 0.44) - Math.max(0, closeCount - Math.round(shots * 0.2))
    );
    const outsideCount = Math.max(0, shots - closeCount - boxCount);
    const closeXg = roundTo(xg * 0.46, 2);
    const boxXg = roundTo(xg * 0.41, 2);
    const outsideXg = roundTo(Math.max(0, xg - closeXg - boxXg), 2);
    const entries: Array<{
      zone: string;
      label: string;
      count: number;
      xg: number;
      x: number;
      y: number;
    }> = [
      {
        zone: "six_yard",
        label: "Vòng 5m50",
        count: closeCount,
        xg: closeXg,
        x: 50,
        y: 92,
      },
      {
        zone: "penalty_box",
        label: "Vòng cấm 16m50",
        count: boxCount,
        xg: boxXg,
        x: 50,
        y: 80,
      },
      {
        zone: "outside_box",
        label: "Ngoài vòng cấm",
        count: outsideCount,
        xg: outsideXg,
        x: 50,
        y: 63,
      },
    ].filter((z) => z.count > 0);

    zones = entries.map((e) => ({
      ...e,
      sharePct: roundTo((e.count / shots) * 100, 1),
    }));
  }

  const az: MatchAssistZoneBreakdown = {
    insideBox: Math.max(0, Math.round(shotMap?.assistZones?.insideBox ?? 0)),
    outsideBoxCentral: Math.max(
      0,
      Math.round(shotMap?.assistZones?.outsideBoxCentral ?? 0)
    ),
    outsideBoxLeft: Math.max(
      0,
      Math.round(shotMap?.assistZones?.outsideBoxLeft ?? 0)
    ),
    outsideBoxRight: Math.max(
      0,
      Math.round(shotMap?.assistZones?.outsideBoxRight ?? 0)
    ),
    ownHalf: Math.max(0, Math.round(shotMap?.assistZones?.ownHalf ?? 0)),
  };
  const assistTotal =
    az.insideBox +
    az.outsideBoxCentral +
    az.outsideBoxLeft +
    az.outsideBoxRight +
    az.ownHalf;

  return {
    expectedGoals: xg,
    goals,
    shots,
    shotsOnTarget: onTarget,
    shotsSaved: saved,
    shotsBlocked: blocked,
    shotsMissed: missed,
    xgDelta,
    conversionPct,
    onTargetPct,
    xgPerShot,
    openPlayShots,
    setPieceShots,
    openPlayPct,
    setPiecePct,
    withFeet,
    withHead,
    otherBodyShots,
    feetPct,
    headPct,
    clinicalRating,
    clinicalLabelVi: clinicalLabelMap[clinicalRating],
    verdictVi,
    zones,
    assistTotal,
    assistZones: az,
  };
}

// ==================== 3. Action Zone 3-Third Dominance ====================

function normalizeThirdsTuple(
  rawArr: number[] | undefined,
  rawObj: MatchActionZoneThirds | undefined
): MatchActionZoneThirds {
  const d = Math.max(0, Number(rawObj?.defensive ?? rawArr?.[0] ?? 0) || 0);
  const m = Math.max(0, Number(rawObj?.middle ?? rawArr?.[1] ?? 0) || 0);
  const a = Math.max(0, Number(rawObj?.attacking ?? rawArr?.[2] ?? 0) || 0);
  const sum = d + m + a;
  if (sum <= 0.001) return { defensive: 0, middle: 0, attacking: 0 };
  const def = roundTo((d / sum) * 100, 1);
  const mid = roundTo((m / sum) * 100, 1);
  const att = roundTo(Math.max(0, 100 - def - mid), 1);
  return { defensive: def, middle: mid, attacking: att };
}

export function computeActionZoneDominance(
  actionZones: MatchActionZoneData | null | undefined,
  homeName = "Đội nhà",
  awayName = "Đội khách"
): ActionZoneDominanceResult {
  const homeThirds = normalizeThirdsTuple(
    actionZones?.homeZones,
    actionZones?.homeThirds
  );
  const awayThirds = normalizeThirdsTuple(
    actionZones?.awayZones,
    actionZones?.awayThirds
  );
  const liveSummary = (actionZones?.summary || "").trim();

  const homeSum =
    homeThirds.defensive + homeThirds.middle + homeThirds.attacking;
  const awaySum =
    awayThirds.defensive + awayThirds.middle + awayThirds.attacking;
  const hasData = homeSum > 0 || awaySum > 0;

  const specs: Array<{
    key: "defensive" | "middle" | "attacking";
    labelVi: string;
    h: number;
    a: number;
  }> = [
    {
      key: "defensive",
      labelVi: "1/3 Phòng ngự",
      h: homeThirds.defensive,
      a: awayThirds.defensive,
    },
    {
      key: "middle",
      labelVi: "1/3 Giữa sân",
      h: homeThirds.middle,
      a: awayThirds.middle,
    },
    {
      key: "attacking",
      labelVi: "1/3 Tấn công",
      h: homeThirds.attacking,
      a: awayThirds.attacking,
    },
  ];

  const thirds: ActionZoneThirdComparison[] = specs.map((s) => {
    const pairSum = s.h + s.a;
    const homeSharePct = pairSum > 0 ? roundTo((s.h / pairSum) * 100, 1) : 50;
    const awaySharePct = pairSum > 0 ? roundTo(100 - homeSharePct, 1) : 50;
    const diff = roundTo(s.h - s.a, 1);
    const winner: "home" | "away" | "even" =
      Math.abs(diff) < 2.0 ? "even" : diff > 0 ? "home" : "away";
    return {
      key: s.key,
      labelVi: s.labelVi,
      homePct: s.h,
      awayPct: s.a,
      homeSharePct,
      awaySharePct,
      winner,
      diff,
    };
  });

  // Field tilt: proportion of attacking-third territory controlled by home vs away
  const attTotal = homeThirds.attacking + awayThirds.attacking;
  const homeFieldTiltPct =
    attTotal > 0 ? roundTo((homeThirds.attacking / attTotal) * 100, 1) : 50;
  const awayFieldTiltPct = roundTo(100 - homeFieldTiltPct, 1);

  const avgByZone = [
    { key: "defensive" as const, val: homeThirds.defensive + awayThirds.defensive },
    { key: "middle" as const, val: homeThirds.middle + awayThirds.middle },
    { key: "attacking" as const, val: homeThirds.attacking + awayThirds.attacking },
  ].sort((a, b) => b.val - a.val);
  const dominantZone = hasData ? avgByZone[0].key : "middle";

  const tagsVi: string[] = [];
  let verdictVi =
    "Chưa có dữ liệu phân bổ 3 khu vực sân (Action Zones) cho trận đấu này.";

  if (hasData) {
    if (homeFieldTiltPct >= 58) {
      tagsVi.push(`${homeName} áp đảo Field Tilt (${homeFieldTiltPct}%)`);
      verdictVi = `${homeName} đẩy cao đội hình và kiểm soát tốt 1/3 sân đối phương (Field Tilt ${homeFieldTiltPct}% vs ${awayFieldTiltPct}%).`;
    } else if (awayFieldTiltPct >= 58) {
      tagsVi.push(`${awayName} lấn lướt tấn công (${awayFieldTiltPct}%)`);
      verdictVi = `${awayName} tạo sức ép vượt trội ở khu vực 1/3 cuối sân (${awayThirds.attacking}% hoạt động tấn công).`;
    } else {
      tagsVi.push("Thế trận giằng co cân bằng");
      verdictVi = `Thế trận phân bổ khá cân bằng giữa hai đội (Field Tilt ${homeFieldTiltPct}% - ${awayFieldTiltPct}%).`;
    }

    if (homeThirds.middle >= 42 || awayThirds.middle >= 42) {
      tagsVi.push("Tranh chấp quyết liệt khu trung tuyến");
    }
    if (homeThirds.defensive >= 36) {
      tagsVi.push(`${homeName} phòng ngự sâu`);
    }
    if (awayThirds.defensive >= 36) {
      tagsVi.push(`${awayName} phòng ngự sâu`);
    }
  }

  return {
    hasData,
    homeThirds,
    awayThirds,
    thirds,
    homeFieldTiltPct,
    awayFieldTiltPct,
    dominantZone,
    verdictVi,
    tagsVi,
    liveSummary,
  };
}

// ==================== 4. Match Momentum & xG Story Series ====================

export function buildFallbackMomentumSeries(
  response: Pick<
    MatchAnalyticsMapsResponse,
    "momentum" | "homeShotMap" | "awayShotMap" | "actionZones" | "fixture"
  >
): MomentumSeriesResult {
  const live = response.momentum ?? [];
  if (live.length >= 2) {
    const cleaned: MatchMomentumPoint[] = live
      .map((pt) => ({
        minute: clampNumber(Math.round(pt.minute), 0, 125),
        homeMomentum: roundTo(clampNumber(pt.homeMomentum, 0, 100), 1),
        awayMomentum: roundTo(clampNumber(pt.awayMomentum, 0, 100), 1),
        delta: roundTo(
          clampNumber(
            Number.isFinite(pt.delta)
              ? pt.delta
              : pt.homeMomentum - pt.awayMomentum,
            -100,
            100
          ),
          1
        ),
        homeXg: roundTo(clampNumber(pt.homeXg, 0, 30), 2),
        awayXg: roundTo(clampNumber(pt.awayXg, 0, 30), 2),
        homeGoals: Math.max(0, Math.round(pt.homeGoals)),
        awayGoals: Math.max(0, Math.round(pt.awayGoals)),
        event: pt.event,
      }))
      .sort((a, b) => a.minute - b.minute);

    let peakHome = cleaned[0];
    let peakAway = cleaned[0];
    let homeCount = 0;
    for (const p of cleaned) {
      if (p.delta > peakHome.delta) peakHome = p;
      if (p.delta < peakAway.delta) peakAway = p;
      if (p.delta >= 0) homeCount++;
    }
    const last = cleaned[cleaned.length - 1];
    const homeDomPct = roundTo((homeCount / cleaned.length) * 100, 1);

    return {
      points: cleaned,
      isLive: true,
      peakHomeMinute: peakHome.minute,
      peakAwayMinute: peakAway.minute,
      finalHomeXg: last.homeXg,
      finalAwayXg: last.awayXg,
      homeDominancePct: homeDomPct,
      awayDominancePct: roundTo(100 - homeDomPct, 1),
    };
  }

  // Deterministic 18-segment (5..90') momentum & xG story reconstruction grounded in match stats
  const homeXgTotal = Math.max(0, response.homeShotMap?.expectedGoals ?? 0);
  const awayXgTotal = Math.max(0, response.awayShotMap?.expectedGoals ?? 0);
  const homeGoalsTotal = Math.max(
    0,
    response.fixture?.homeScore ?? response.homeShotMap?.goals ?? 0
  );
  const awayGoalsTotal = Math.max(
    0,
    response.fixture?.awayScore ?? response.awayShotMap?.goals ?? 0
  );
  const homeShots = Math.max(
    0,
    response.homeShotMap?.shots ?? response.fixture?.homeShots ?? 0
  );
  const awayShots = Math.max(
    0,
    response.awayShotMap?.shots ?? response.fixture?.awayShots ?? 0
  );
  const azDom = computeActionZoneDominance(response.actionZones);
  const tiltBias = (azDom.homeFieldTiltPct - 50) * 0.45; // -22..+22

  // Deterministic seed from fixture totals so renders are 100% stable & pure
  const seed =
    Math.round(homeXgTotal * 100) * 13 +
    Math.round(awayXgTotal * 100) * 17 +
    homeShots * 7 +
    awayShots * 11 +
    homeGoalsTotal * 29 +
    awayGoalsTotal * 31;

  const segments = 18; // 5', 10', ..., 90'
  const homeWeights: number[] = [];
  const awayWeights: number[] = [];
  let sumHw = 0;
  let sumAw = 0;

  for (let i = 0; i < segments; i++) {
    const waveA = 0.65 + 0.55 * Math.sin((i + 1) * 0.72 + (seed % 7) * 0.4);
    const waveB = 0.65 + 0.55 * Math.cos((i + 1) * 0.61 + (seed % 11) * 0.35);
    const lateSurge = i >= 14 ? 1.18 : 1.0;
    const hw = Math.max(0.12, waveA * lateSurge);
    const aw = Math.max(0.12, waveB * lateSurge);
    homeWeights.push(hw);
    awayWeights.push(aw);
    sumHw += hw;
    sumAw += aw;
  }

  // Spread goals deterministically across high-weight segments
  const homeGoalSlots = new Set<number>();
  if (homeGoalsTotal > 0) {
    const ranked = homeWeights
      .map((w, i) => ({ w, i }))
      .sort((a, b) => b.w - a.w);
    for (let g = 0; g < Math.min(homeGoalsTotal, segments); g++) {
      homeGoalSlots.add(ranked[g].i);
    }
  }
  const awayGoalSlots = new Set<number>();
  if (awayGoalsTotal > 0) {
    const ranked = awayWeights
      .map((w, i) => ({ w, i }))
      .sort((a, b) => b.w - a.w);
    for (let g = 0; g < Math.min(awayGoalsTotal, segments); g++) {
      awayGoalSlots.add(ranked[g].i);
    }
  }

  let accHomeXg = 0;
  let accAwayXg = 0;
  let accHomeGoals = 0;
  let accAwayGoals = 0;
  const points: MatchMomentumPoint[] = [];

  for (let i = 0; i < segments; i++) {
    const minute = (i + 1) * 5;
    const segHomeXg = (homeWeights[i] / sumHw) * homeXgTotal;
    const segAwayXg = (awayWeights[i] / sumAw) * awayXgTotal;
    accHomeXg = i === segments - 1 ? homeXgTotal : accHomeXg + segHomeXg;
    accAwayXg = i === segments - 1 ? awayXgTotal : accAwayXg + segAwayXg;

    const events: string[] = [];
    if (homeGoalSlots.has(i)) {
      accHomeGoals++;
      events.push(`⚽ ${response.fixture?.homeTeam || "Đội nhà"} ghi bàn`);
    }
    if (awayGoalSlots.has(i)) {
      accAwayGoals++;
      events.push(`⚽ ${response.fixture?.awayTeam || "Đội khách"} ghi bàn`);
    }

    const totalShotScale = Math.max(1, homeShots + awayShots);
    const homeBase =
      28 +
      (homeShots / totalShotScale) * 28 +
      (homeWeights[i] - 0.65) * 32 +
      (homeGoalSlots.has(i) ? 18 : 0) +
      Math.max(0, tiltBias);
    const awayBase =
      28 +
      (awayShots / totalShotScale) * 28 +
      (awayWeights[i] - 0.65) * 32 +
      (awayGoalSlots.has(i) ? 18 : 0) +
      Math.max(0, -tiltBias);

    const hm = roundTo(clampNumber(homeBase, 6, 98), 1);
    const am = roundTo(clampNumber(awayBase, 6, 98), 1);
    const delta = roundTo(clampNumber(hm - am, -100, 100), 1);

    points.push({
      minute,
      homeMomentum: hm,
      awayMomentum: am,
      delta,
      homeXg: roundTo(accHomeXg, 2),
      awayXg: roundTo(accAwayXg, 2),
      homeGoals: accHomeGoals,
      awayGoals: accAwayGoals,
      event: events.length > 0 ? events.join(" · ") : undefined,
    });
  }

  let peakHome = points[0];
  let peakAway = points[0];
  let homeDomCount = 0;
  for (const p of points) {
    if (p.delta > peakHome.delta) peakHome = p;
    if (p.delta < peakAway.delta) peakAway = p;
    if (p.delta >= 0) homeDomCount++;
  }
  const homeDominancePct = roundTo((homeDomCount / points.length) * 100, 1);

  return {
    points,
    isLive: false,
    peakHomeMinute: peakHome.minute,
    peakAwayMinute: peakAway.minute,
    finalHomeXg: roundTo(homeXgTotal, 2),
    finalAwayXg: roundTo(awayXgTotal, 2),
    homeDominancePct,
    awayDominancePct: roundTo(100 - homeDominancePct, 1),
  };
}

// ==================== 5. Player Activity & Heat Radar Summary ====================

export function computePlayerActivitySummary(
  player: MatchHeatMapPlayer | null | undefined
): PlayerActivityRadarSummary {
  const validGrid =
    player?.heatGrid &&
    player.heatGrid.length === 6 &&
    player.heatGrid.every((col) => Array.isArray(col) && col.length === 4);

  let grid: number[][];
  if (validGrid) {
    grid = player.heatGrid.map((col) =>
      col.map((v) => roundTo(clampNumber(Number(v) || 0, 0, 100), 1))
    );
  } else {
    // Build smooth 6x4 activity grid from avgX/avgY
    const cx = clampNumber(player?.avgX ?? 50, 8, 92);
    const cy = clampNumber(player?.avgY ?? 50, 8, 92);
    grid = Array.from({ length: 6 }, (_, c) => {
      const cellX = ((c + 0.5) / 6) * 100;
      return Array.from({ length: 4 }, (_, r) => {
        const cellY = ((r + 0.5) / 4) * 100;
        const dx = (cellX - cx) / 24;
        const dy = (cellY - cy) / 24;
        return roundTo(clampNumber(Math.exp(-0.5 * (dx * dx + dy * dy)) * 92, 0, 100), 1);
      });
    });
  }

  let peakIntensity = 0;
  let defSum = 0;
  let midSum = 0;
  let attSum = 0;
  let leftSum = 0;
  let centerSum = 0;
  let rightSum = 0;

  for (let c = 0; c < 6; c++) {
    for (let r = 0; r < 4; r++) {
      const v = grid[c][r];
      if (v > peakIntensity) peakIntensity = v;
      if (c <= 1) defSum += v;
      else if (c <= 3) midSum += v;
      else attSum += v;

      if (r === 0) leftSum += v;
      else if (r === 3) rightSum += v;
      else centerSum += v;
    }
  }

  const thirdTotal = defSum + midSum + attSum;
  const defThirdPct =
    thirdTotal > 0 ? Math.round((defSum / thirdTotal) * 100) : 33;
  const midThirdPct =
    thirdTotal > 0 ? Math.round((midSum / thirdTotal) * 100) : 34;
  const attThirdPct = Math.max(0, 100 - defThirdPct - midThirdPct);

  const chanTotal = leftSum + centerSum + rightSum;
  const leftPct = chanTotal > 0 ? Math.round((leftSum / chanTotal) * 100) : 33;
  const rightPct = chanTotal > 0 ? Math.round((rightSum / chanTotal) * 100) : 33;
  const centerPct = Math.max(0, 100 - leftPct - rightPct);

  const primaryThirdVi =
    attThirdPct >= midThirdPct && attThirdPct >= defThirdPct
      ? "1/3 Tấn công"
      : defThirdPct >= midThirdPct
      ? "1/3 Phòng ngự"
      : "1/3 Giữa sân";

  const primaryChannelVi =
    leftPct >= centerPct && leftPct >= rightPct
      ? "Hành lang trái"
      : rightPct >= centerPct
      ? "Hành lang phải"
      : "Khu trung lộ";

  return {
    grid,
    peakIntensity: roundTo(peakIntensity, 1),
    primaryThirdVi,
    primaryChannelVi,
    defThirdPct,
    midThirdPct,
    attThirdPct,
    leftPct,
    centerPct,
    rightPct,
  };
}
