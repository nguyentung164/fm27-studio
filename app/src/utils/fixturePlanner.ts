import type { ClubAuditPlayer, SquadPlayer } from "../types";
import { normalizeFitnessPct } from "./fieldMeta";

// ---------------------------------------------------------------------------
// Types & Interfaces (FM27 Studio v6.0 — Fixture Planner & A/B Rotation)
// ---------------------------------------------------------------------------

export type RotationSquadTier = "A-Team" | "Hybrid" | "B-Team";

export type RotationLine = "GK" | "DEF" | "MID" | "ATT";

export type FormationSlots = Record<RotationLine, number>;

export interface FormationPreset {
  id: string;
  label: string;
  slots: FormationSlots;
}

export const DEFAULT_FORMATION_SLOTS: FormationSlots = {
  GK: 1,
  DEF: 4,
  MID: 3,
  ATT: 3,
};

export const FORMATION_PRESETS: FormationPreset[] = [
  { id: "4-3-3", label: "4-3-3 (1/4/3/3)", slots: { GK: 1, DEF: 4, MID: 3, ATT: 3 } },
  { id: "4-2-3-1", label: "4-2-3-1 (1/4/5/1)", slots: { GK: 1, DEF: 4, MID: 5, ATT: 1 } },
  { id: "4-4-2", label: "4-4-2 (1/4/4/2)", slots: { GK: 1, DEF: 4, MID: 4, ATT: 2 } },
  { id: "3-5-2", label: "3-5-2 (1/3/5/2)", slots: { GK: 1, DEF: 3, MID: 5, ATT: 2 } },
];

export interface FixtureItem {
  id: string;
  date: string; // YYYY-MM-DD
  competition: string;
  stage?: string;
  opponentName: string;
  opponentRefKey?: string;
  opponentUid?: number;
  opponentRep: number;
  isHome: boolean;
  isPlayed?: boolean;
  score?: string;
  daysRestFromPrev: number; // -1 if unknown
  difficulty: number; // 1..5
  isSimulated?: boolean;
}

export interface SquadReadinessPlayer {
  refKey: string;
  uid: number;
  name: string;
  position: string;
  isGoalkeeper?: boolean;
  ca: number;
  pa: number;
  age: number;
  condition: number;
  sharpness: number;
  fatigue: number;
  injuryProneness: number; // 1..20 (0 if unknown)
  isInjured: boolean;
  injuryText: string;
  suspensions: number;
}

export interface FixturesResponse {
  ok: boolean;
  clubName: string;
  gameDate: string;
  count: number;
  fixtures: FixtureItem[];
  squadReadiness: SquadReadinessPlayer[];
  error?: string;
  isFallback?: boolean;
}

export interface CongestionWindow {
  id: string;
  startIndex: number;
  endIndex: number;
  startDate: string;
  endDate: string;
  matchCount: number;
  spanDays: number;
  minRestDays: number;
  severity: "critical" | "warning";
  label: string;
  fixtureIds: string[];
}

export interface AnalyzedFixtureItem extends FixtureItem {
  computedDifficulty: number; // 1..5 integer
  difficultyScore: number; // 1.0..5.0 float
  isHighStakesKnockout: boolean;
  isShortRest: boolean; // <= 3 days rest from previous match
  inCongestionWindow: boolean;
  congestionLabel?: string;
}

export interface FixtureScheduleAnalysis {
  fixtures: AnalyzedFixtureItem[];
  congestionWindows: CongestionWindow[];
  peakCongestion: CongestionWindow | null;
  avgDifficulty: number;
  shortRestCount: number;
  congestedFixtureIds: string[];
}

export interface RotationPlayerEntry {
  player: SquadReadinessPlayer;
  assignedLine: RotationLine;
  tier: "A-Team" | "B-Team" | "Reserve" | "Unavailable";
  conditionPct: number; // 0..100 normalized
  sharpnessPct: number; // 0..100 normalized
  fatiguePct: number; // 0..100 normalized
  isU21: boolean;
  isInjuryProne: boolean; // injuryProneness >= 15
  projectedMinCondition: number;
  projectedStarts: number;
  overloadRisk: "high" | "medium" | "low";
  mustRest: boolean;
  restReason?: string;
}

export interface RotationTeamSheet {
  tier: "A-Team" | "B-Team";
  players: RotationPlayerEntry[];
  avgCa: number;
  avgConditionPct: number;
  avgAge: number;
  u21Count: number;
  injuryProneCount: number;
  lineCounts: Record<RotationLine, number>;
}

export interface RotationPlanMatch {
  fixture: AnalyzedFixtureItem;
  recommendedTier: RotationSquadTier;
  activeTier: RotationSquadTier;
  isOverridden: boolean;
  tierLabel: string;
  reason: string;
  starters: Array<{
    refKey: string;
    name: string;
    line: RotationLine;
    ca: number;
    projectedPreCondition: number;
    projectedPostCondition: number;
    riskFlag: boolean;
  }>;
  avgStarterCa: number;
  avgPreCondition: number;
  atRiskCount: number;
  restedKeyPlayers: string[];
}

export interface OverloadAlert {
  player: SquadReadinessPlayer;
  tier: "A-Team" | "B-Team" | "Reserve";
  conditionPct: number;
  projectedMinCondition: number;
  injuryProneness: number;
  projectedStarts: number;
  severity: "critical" | "warning";
  reason: string;
}

export interface RotationPlanResult {
  schedule: FixtureScheduleAnalysis;
  matches: RotationPlanMatch[];
  aTeam: RotationTeamSheet;
  bTeam: RotationTeamSheet;
  reserves: RotationPlayerEntry[];
  unavailable: RotationPlayerEntry[];
  overloadAlerts: OverloadAlert[];
  playerProjections: Record<string, RotationPlayerEntry>;
}

// ---------------------------------------------------------------------------
// Date Utilities (Pure UTC, locale-independent)
// ---------------------------------------------------------------------------

const ISO_DATE_RX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseIsoUtcMs(iso: string | undefined | null): number | null {
  if (!iso) return null;
  const m = ISO_DATE_RX.exec(iso.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== mo - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return dt.getTime();
}

export function diffDaysIso(
  fromIso: string | undefined | null,
  toIso: string | undefined | null
): number | null {
  const a = parseIsoUtcMs(fromIso);
  const b = parseIsoUtcMs(toIso);
  if (a === null || b === null) return null;
  return Math.round((b - a) / 86_400_000);
}

export function addDaysIso(baseIso: string, deltaDays: number): string {
  const ms = parseIsoUtcMs(baseIso);
  const startMs = ms !== null ? ms : Date.UTC(2026, 7, 15);
  const dt = new Date(startMs + deltaDays * 86_400_000);
  const yyyy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

const VN_WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"] as const;

export function formatFixtureDateShort(iso: string | undefined | null): string {
  const ms = parseIsoUtcMs(iso);
  if (ms === null) return (iso ?? "").trim() || "Chưa rõ ngày";
  const dt = new Date(ms);
  const wd = VN_WEEKDAYS[dt.getUTCDay()];
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  return `${wd}, ${dd}/${mm}`;
}

export function formatFixtureDateFull(iso: string | undefined | null): string {
  const ms = parseIsoUtcMs(iso);
  if (ms === null) return (iso ?? "").trim() || "—";
  const dt = new Date(ms);
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = dt.getUTCFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

// ---------------------------------------------------------------------------
// Position & Fitness Normalization Helpers
// ---------------------------------------------------------------------------

function normalizeConditionValue(raw: number | undefined | null): number {
  const pct = normalizeFitnessPct(raw);
  if (pct === null || pct === 0) return 92; // clean neutral fallback when Bridge hasn't populated live fitness
  return pct;
}

function normalizeSharpnessValue(raw: number | undefined | null): number {
  const pct = normalizeFitnessPct(raw);
  if (pct === null) return 80;
  return pct;
}

function normalizeFatiguePct(raw: number | undefined | null): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return 0;
  if (raw > 100) {
    // FM internal fatigue often sits on 0..1000 or 0..10000 scale
    if (raw > 1000) return Math.min(100, Math.round(raw / 100));
    return Math.min(100, Math.round(raw / 10));
  }
  return Math.min(100, Math.round(raw));
}

export function classifyPlayerLines(
  position: string | undefined,
  isGoalkeeper?: boolean
): RotationLine[] {
  const pos = (position ?? "").toUpperCase();
  if (isGoalkeeper || /\bGK\b/.test(pos)) return ["GK"];

  const lines: RotationLine[] = [];
  const hasAtt =
    /\bST\b|\bSC\b|\bCF\b|\bFW\b|\bS\s*\(/.test(pos) ||
    /\bAML\b|\bAMR\b|\bLW\b|\bRW\b/.test(pos) ||
    /AM\s*\([^)]*[RL][^)]*\)/.test(pos);
  const hasMid =
    /\bDM\b|\bCM\b|\bAMC\b|\bAM\b|\bML\b|\bMR\b|\bMC\b|\bM\s*\(/.test(pos) ||
    /\bMID\b/.test(pos);
  const hasDef =
    /\bDC\b|\bDL\b|\bDR\b|\bCB\b|\bLB\b|\bRB\b|\bWB\b|\bD\s*\(|\bD\/WB\b/.test(
      pos
    ) || /\bDEF\b/.test(pos);

  // Order by primary natural position appearance in FM string
  const tokens: Array<{ line: RotationLine; idx: number }> = [];
  if (hasDef) {
    const m = pos.match(/\b(D\/WB|D\s*\(|DC|DL|DR|CB|LB|RB|WB|DEF)\b/);
    tokens.push({ line: "DEF", idx: m?.index ?? 99 });
  }
  if (hasMid) {
    const m = pos.match(/\b(DM|M\s*\(|MC|ML|MR|CM|AMC|AM|MID)\b/);
    tokens.push({ line: "MID", idx: m?.index ?? 99 });
  }
  if (hasAtt) {
    const m = pos.match(/\b(ST|SC|CF|FW|S\s*\(|AML|AMR|LW|RW)\b/);
    tokens.push({ line: "ATT", idx: m?.index ?? 99 });
  }

  tokens.sort((a, b) => a.idx - b.idx);
  for (const t of tokens) {
    if (!lines.includes(t.line)) lines.push(t.line);
  }

  return lines.length > 0 ? lines : ["MID"];
}

// ---------------------------------------------------------------------------
// Difficulty & Congestion Analyzer
// ---------------------------------------------------------------------------

export function isHighStakesKnockoutMatch(fixture: {
  competition?: string;
  stage?: string;
}): boolean {
  const comp = (fixture.competition ?? "").toLowerCase();
  const stage = (fixture.stage ?? "").toLowerCase();

  const isKnockoutStage =
    stage.includes("final") ||
    stage.includes("chung kết") ||
    stage.includes("semi") ||
    stage.includes("bán kết") ||
    stage.includes("quarter") ||
    stage.includes("tứ kết") ||
    stage.includes("knockout") ||
    stage.includes("vòng 1/8") ||
    stage.includes("round of 16") ||
    stage.includes("play-off");

  const isEliteEuro =
    comp.includes("champions league") ||
    comp.includes("cúp c1") ||
    comp.includes("ucl") ||
    comp.includes("libertadores") ||
    comp.includes("club world cup");

  if (isEliteEuro && isKnockoutStage) return true;
  if (stage.includes("final") || stage.includes("chung kết")) return true;
  return false;
}

export function computeFixtureDifficulty(fixture: {
  opponentRep?: number;
  isHome: boolean;
  competition?: string;
  stage?: string;
  difficulty?: number;
}): { rating: number; score: number; isHighStakesKnockout: boolean } {
  const rep = Number(fixture.opponentRep ?? 0);
  let score: number;

  if (rep >= 8300) score = 4.65;
  else if (rep >= 7400) score = 3.95;
  else if (rep >= 6400) score = 3.2;
  else if (rep >= 5200) score = 2.45;
  else if (rep >= 3800) score = 1.85;
  else if (rep > 0) score = 1.3;
  else if (
    typeof fixture.difficulty === "number" &&
    fixture.difficulty >= 1 &&
    fixture.difficulty <= 5
  ) {
    score = fixture.difficulty;
  } else {
    score = 2.8;
  }

  // Home/Away factor (+0.5 away penalty)
  if (!fixture.isHome) score += 0.5;
  else score -= 0.15;

  const comp = (fixture.competition ?? "").toLowerCase();
  const stage = (fixture.stage ?? "").toLowerCase();
  const highStakesKnockout = isHighStakesKnockoutMatch(fixture);

  const isKnockoutStage =
    stage.includes("final") ||
    stage.includes("chung kết") ||
    stage.includes("semi") ||
    stage.includes("bán kết") ||
    stage.includes("quarter") ||
    stage.includes("tứ kết") ||
    stage.includes("knockout") ||
    stage.includes("round of");

  if (
    comp.includes("champions league") ||
    comp.includes("cúp c1") ||
    comp.includes("ucl") ||
    comp.includes("libertadores")
  ) {
    score += isKnockoutStage ? 0.85 : 0.45;
  } else if (
    comp.includes("europa") ||
    comp.includes("cúp c2") ||
    comp.includes("conference")
  ) {
    score += isKnockoutStage ? 0.45 : 0.15;
  } else if (comp.includes("derby") || comp.includes("siêu cúp") || comp.includes("super cup")) {
    score += 0.45;
  } else if (
    comp.includes("friendly") ||
    comp.includes("giao hữu") ||
    comp.includes("pre-season")
  ) {
    score -= 1.15;
  } else if (
    comp.includes("premier") ||
    comp.includes("ngoại hạng") ||
    comp.includes("la liga") ||
    comp.includes("bundesliga") ||
    comp.includes("serie a") ||
    comp.includes("ligue 1") ||
    comp.includes("v-league")
  ) {
    score += 0.2;
  } else if (
    comp.includes("cup") ||
    comp.includes("cúp") ||
    comp.includes("copa") ||
    comp.includes("pokal") ||
    comp.includes("coupe")
  ) {
    score += isKnockoutStage ? 0.2 : -0.25;
  }

  const clampedScore = Math.max(1, Math.min(5, Math.round(score * 10) / 10));
  const rating = Math.max(1, Math.min(5, Math.round(clampedScore)));
  return { rating, score: clampedScore, isHighStakesKnockout: highStakesKnockout };
}

export function analyzeFixtureSchedule(
  fixtures: FixtureItem[],
  gameDate?: string
): FixtureScheduleAnalysis {
  const upcoming = (fixtures ?? [])
    .filter((f) => f && !f.isPlayed)
    .map((f, idx) => ({ item: f, idx }));

  // Sort chronologically by date
  upcoming.sort((a, b) => {
    const msA = parseIsoUtcMs(a.item.date);
    const msB = parseIsoUtcMs(b.item.date);
    if (msA !== null && msB !== null && msA !== msB) return msA - msB;
    if (msA !== null && msB === null) return -1;
    if (msA === null && msB !== null) return 1;
    return a.idx - b.idx;
  });

  const analyzed: AnalyzedFixtureItem[] = [];
  let prevDateIso: string | null = parseIsoUtcMs(gameDate) !== null ? gameDate! : null;

  for (let i = 0; i < upcoming.length; i++) {
    const raw = upcoming[i].item;
    let daysRest = raw.daysRestFromPrev;

    if (prevDateIso && parseIsoUtcMs(raw.date) !== null) {
      const diff = diffDaysIso(prevDateIso, raw.date);
      if (diff !== null && diff >= 0) {
        daysRest = diff;
      }
    } else if (i === 0 && !prevDateIso) {
      daysRest = raw.daysRestFromPrev >= 0 ? raw.daysRestFromPrev : -1;
    }

    if (parseIsoUtcMs(raw.date) !== null) {
      prevDateIso = raw.date;
    }

    const diffCalc = computeFixtureDifficulty(raw);
    const isShortRest = i > 0 && daysRest >= 0 && daysRest <= 3;

    analyzed.push({
      ...raw,
      daysRestFromPrev: daysRest,
      difficulty: diffCalc.rating,
      computedDifficulty: diffCalc.rating,
      difficultyScore: diffCalc.score,
      isHighStakesKnockout: diffCalc.isHighStakesKnockout,
      isShortRest,
      inCongestionWindow: false,
    });
  }

  // Detect Congestion Windows:
  // 1) 3+ matches in <= 8 calendar days (endDate - startDate <= 7, i.e. inclusive span <= 8 days)
  // 2) Back-to-back <= 3 days rest clusters
  const windows: CongestionWindow[] = [];
  const congestedSet = new Set<string>();

  for (let start = 0; start < analyzed.length; start++) {
    const startMs = parseIsoUtcMs(analyzed[start].date);
    if (startMs === null) continue;

    let end = start;
    while (end + 1 < analyzed.length) {
      const nextMs = parseIsoUtcMs(analyzed[end + 1].date);
      if (nextMs === null) break;
      const deltaDays = Math.round((nextMs - startMs) / 86_400_000);
      if (deltaDays <= 7) {
        end++;
      } else {
        break;
      }
    }

    const matchCount = end - start + 1;
    if (matchCount >= 3) {
      const endMs = parseIsoUtcMs(analyzed[end].date)!;
      const spanDays = Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1);

      let minRest = 99;
      const ids: string[] = [];
      for (let k = start; k <= end; k++) {
        ids.push(analyzed[k].id);
        if (k > start && analyzed[k].daysRestFromPrev >= 0) {
          minRest = Math.min(minRest, analyzed[k].daysRestFromPrev);
        }
      }

      // Skip if completely subsumed by the immediately preceding window
      const prevWin = windows[windows.length - 1];
      if (prevWin && prevWin.startIndex <= start && prevWin.endIndex >= end) {
        continue;
      }

      const severity: "critical" | "warning" =
        matchCount >= 4 || spanDays <= 7 || minRest <= 2 ? "critical" : "warning";
      const label = `${matchCount} trận / ${spanDays} ngày`;

      windows.push({
        id: `cong_${start}_${end}`,
        startIndex: start,
        endIndex: end,
        startDate: analyzed[start].date,
        endDate: analyzed[end].date,
        matchCount,
        spanDays,
        minRestDays: minRest === 99 ? 0 : minRest,
        severity,
        label,
        fixtureIds: ids,
      });

      for (let k = start; k <= end; k++) {
        congestedSet.add(analyzed[k].id);
        analyzed[k].inCongestionWindow = true;
        if (!analyzed[k].congestionLabel) {
          analyzed[k].congestionLabel = label;
        }
      }
    }
  }

  // Also capture standalone back-to-back <= 3 days rest pairs not already inside a 3+ window
  for (let i = 1; i < analyzed.length; i++) {
    const cur = analyzed[i];
    const prev = analyzed[i - 1];
    if (cur.daysRestFromPrev >= 0 && cur.daysRestFromPrev <= 3) {
      if (!congestedSet.has(cur.id)) {
        const spanDays = cur.daysRestFromPrev + 1;
        const label = `2 trận / ${spanDays} ngày`;
        windows.push({
          id: `b2b_${i - 1}_${i}`,
          startIndex: i - 1,
          endIndex: i,
          startDate: prev.date,
          endDate: cur.date,
          matchCount: 2,
          spanDays,
          minRestDays: cur.daysRestFromPrev,
          severity: cur.daysRestFromPrev <= 2 ? "critical" : "warning",
          label,
          fixtureIds: [prev.id, cur.id],
        });
        congestedSet.add(prev.id);
        congestedSet.add(cur.id);
        prev.inCongestionWindow = true;
        cur.inCongestionWindow = true;
        if (!cur.congestionLabel) cur.congestionLabel = label;
      }
    }
  }

  // Pick peak congestion window (most matches per day density, tie-break by matchCount)
  let peakCongestion: CongestionWindow | null = null;
  for (const w of windows) {
    if (!peakCongestion) {
      peakCongestion = w;
      continue;
    }
    const curDensity = w.matchCount / Math.max(1, w.spanDays);
    const bestDensity =
      peakCongestion.matchCount / Math.max(1, peakCongestion.spanDays);
    if (
      w.matchCount > peakCongestion.matchCount ||
      (w.matchCount === peakCongestion.matchCount && curDensity > bestDensity)
    ) {
      peakCongestion = w;
    }
  }

  const avgDifficulty =
    analyzed.length > 0
      ? Math.round(
          (analyzed.reduce((acc, f) => acc + f.difficultyScore, 0) /
            analyzed.length) *
            10
        ) / 10
      : 0;

  const shortRestCount = analyzed.filter((f) => f.isShortRest).length;

  return {
    fixtures: analyzed,
    congestionWindows: windows,
    peakCongestion,
    avgDifficulty,
    shortRestCount,
    congestedFixtureIds: Array.from(congestedSet),
  };
}

// ---------------------------------------------------------------------------
// Automatic A-Team / B-Team Rotation Engine
// ---------------------------------------------------------------------------

const LINE_ORDER: RotationLine[] = ["GK", "DEF", "MID", "ATT"];

function buildTeamSheetFromPool(
  pool: SquadReadinessPlayer[],
  slots: FormationSlots,
  tier: "A-Team" | "B-Team",
  usedKeys: Set<string>
): RotationPlayerEntry[] {
  const selected: RotationPlayerEntry[] = [];
  const lineFilled: Record<RotationLine, number> = { GK: 0, DEF: 0, MID: 0, ATT: 0 };

  const scoreCandidate = (
    p: SquadReadinessPlayer,
    targetLine: RotationLine,
    primaryBonus: boolean
  ): number => {
    const cond = normalizeConditionValue(p.condition);
    let score = (p.ca || 0) * 1.0;

    if (tier === "A-Team") {
      // Pure strongest XI by CA with mild readiness tie-breaker
      score += (cond - 80) * 0.12;
      score += primaryBonus ? 4 : -6;
    } else {
      // B-Team: solid rotation CA + U21 youth development boost + freshness bonus
      const isU21 = p.age > 0 && p.age <= 21;
      const youthUpside = isU21 && p.pa >= 135 ? Math.min(12, (p.pa - p.ca) * 0.25 + 5) : isU21 ? 4 : 0;
      score += youthUpside;
      score += (cond - 75) * 0.18;
      score += primaryBonus ? 4 : -5;
    }

    // Avoid putting non-GKs in GK unless strictly necessary
    const lines = classifyPlayerLines(p.position, p.isGoalkeeper);
    if (targetLine === "GK" && !lines.includes("GK")) score -= 200;
    if (targetLine !== "GK" && lines[0] === "GK") score -= 200;

    return score;
  };

  // Pass 1: Fill each line strictly with matching natural/secondary players
  for (const line of LINE_ORDER) {
    const needed = Math.max(0, slots[line] ?? 0);
    for (let s = 0; s < needed; s++) {
      let best: SquadReadinessPlayer | null = null;
      let bestScore = -Infinity;

      for (const p of pool) {
        if (usedKeys.has(p.refKey)) continue;
        const lines = classifyPlayerLines(p.position, p.isGoalkeeper);
        if (!lines.includes(line)) continue;
        const sc = scoreCandidate(p, line, lines[0] === line);
        if (sc > bestScore) {
          bestScore = sc;
          best = p;
        }
      }

      if (best) {
        usedKeys.add(best.refKey);
        lineFilled[line]++;
        selected.push(makeInitialEntry(best, line, tier));
      }
    }
  }

  // Pass 2: Fill any still-open outfield slots with best remaining outfielders
  for (const line of LINE_ORDER) {
    const needed = Math.max(0, slots[line] ?? 0);
    while (lineFilled[line] < needed) {
      let best: SquadReadinessPlayer | null = null;
      let bestScore = -Infinity;

      for (const p of pool) {
        if (usedKeys.has(p.refKey)) continue;
        const lines = classifyPlayerLines(p.position, p.isGoalkeeper);
        // Never force an outfielder into GK if any GK exists, and never force GK into outfield unless pool exhausted
        if (line === "GK" && !lines.includes("GK")) continue;
        if (line !== "GK" && lines[0] === "GK") continue;
        const sc = scoreCandidate(p, line, false);
        if (sc > bestScore) {
          bestScore = sc;
          best = p;
        }
      }

      if (!best) break;
      usedKeys.add(best.refKey);
      lineFilled[line]++;
      selected.push(makeInitialEntry(best, line, tier));
    }
  }

  // Sort by GK -> DEF -> MID -> ATT, then CA descending
  selected.sort((a, b) => {
    const li = LINE_ORDER.indexOf(a.assignedLine) - LINE_ORDER.indexOf(b.assignedLine);
    if (li !== 0) return li;
    return (b.player.ca || 0) - (a.player.ca || 0);
  });

  return selected;
}

function makeInitialEntry(
  player: SquadReadinessPlayer,
  assignedLine: RotationLine,
  tier: "A-Team" | "B-Team" | "Reserve" | "Unavailable"
): RotationPlayerEntry {
  const condPct = normalizeConditionValue(player.condition);
  const sharpPct = normalizeSharpnessValue(player.sharpness);
  const fatPct = normalizeFatiguePct(player.fatigue);
  const isU21 = player.age > 0 && player.age <= 21;
  const isInjuryProne = player.injuryProneness >= 15;

  return {
    player,
    assignedLine,
    tier,
    conditionPct: condPct,
    sharpnessPct: sharpPct,
    fatiguePct: fatPct,
    isU21,
    isInjuryProne,
    projectedMinCondition: condPct,
    projectedStarts: 0,
    overloadRisk: "low",
    mustRest: false,
  };
}

function summarizeTeamSheet(
  tier: "A-Team" | "B-Team",
  players: RotationPlayerEntry[]
): RotationTeamSheet {
  const n = players.length;
  const lineCounts: Record<RotationLine, number> = { GK: 0, DEF: 0, MID: 0, ATT: 0 };
  let sumCa = 0;
  let sumCond = 0;
  let sumAge = 0;
  let u21Count = 0;
  let injuryProneCount = 0;

  for (const e of players) {
    lineCounts[e.assignedLine]++;
    sumCa += e.player.ca || 0;
    sumCond += e.conditionPct;
    sumAge += e.player.age || 0;
    if (e.isU21) u21Count++;
    if (e.isInjuryProne) injuryProneCount++;
  }

  return {
    tier,
    players,
    avgCa: n > 0 ? Math.round((sumCa / n) * 10) / 10 : 0,
    avgConditionPct: n > 0 ? Math.round(sumCond / n) : 0,
    avgAge: n > 0 ? Math.round((sumAge / n) * 10) / 10 : 0,
    u21Count,
    injuryProneCount,
    lineCounts,
  };
}

function recommendTierForFixture(
  fixtures: AnalyzedFixtureItem[],
  idx: number
): { tier: RotationSquadTier; reason: string } {
  const cur = fixtures[idx];
  const next = idx + 1 < fixtures.length ? fixtures[idx + 1] : null;
  const daysToNext =
    next && parseIsoUtcMs(cur.date) !== null && parseIsoUtcMs(next.date) !== null
      ? diffDaysIso(cur.date, next.date)
      : next && next.daysRestFromPrev >= 0
      ? next.daysRestFromPrev
      : null;

  const compLower = (cur.competition ?? "").toLowerCase();
  const isFriendly =
    compLower.includes("friendly") ||
    compLower.includes("giao hữu") ||
    compLower.includes("pre-season");

  const nextIsBig =
    next !== null && (next.computedDifficulty >= 4 || next.isHighStakesKnockout);
  const nextIsSoon = daysToNext !== null && daysToNext >= 0 && daysToNext <= 4;

  // Rule 1: High difficulty >= 4 or Champions League / Cup knockout -> A-Team
  if (cur.computedDifficulty >= 4 || cur.isHighStakesKnockout) {
    const label = cur.isHighStakesKnockout
      ? "Trận knock-out sinh tử — tung đội hình mạnh nhất"
      : `Độ khó ${cur.computedDifficulty}/5 (${cur.isHome ? "Sân nhà" : "Sân khách"}) — ưu tiên toàn lực Đội A`;
    return { tier: "A-Team", reason: label };
  }

  // Rule 2: Friendly -> B-Team
  if (isFriendly) {
    return {
      tier: "B-Team",
      reason: "Trận giao hữu — xoay tua Đội B & tạo cơ hội cho cầu thủ U21",
    };
  }

  // Rule 3: Low difficulty <= 2 followed within <= 4 days by Difficulty >= 4 -> B-Team
  if (cur.computedDifficulty <= 2 && nextIsBig && nextIsSoon) {
    return {
      tier: "B-Team",
      reason: `Giữ chân hoàn toàn cho đại chiến gặp ${next!.opponentName} sau ${daysToNext} ngày`,
    };
  }

  // Rule 4: Very easy match (difficulty === 1) -> B-Team
  if (cur.computedDifficulty <= 1) {
    return {
      tier: "B-Team",
      reason: "Đối thủ yếu — xoay tua toàn diện giữ thể lực trụ cột",
    };
  }

  // Rule 5: Mid-difficulty (2..3) with short rest <= 3 days OR right before a big match -> Hybrid
  if (cur.isShortRest || (nextIsBig && nextIsSoon)) {
    const reason = cur.isShortRest
      ? `Nghỉ chỉ ${cur.daysRestFromPrev} ngày — xoay tua 4–5 vị trí mệt nhất`
      : `Trận bản lề trước cuộc đối đầu ${next!.opponentName} (${daysToNext} ngày) — xoay tua có chọn lọc`;
    return { tier: "Hybrid", reason };
  }

  // Rule 6: Difficulty 2 with normal rest -> Hybrid to keep B-team sharp
  if (cur.computedDifficulty === 2) {
    return {
      tier: "Hybrid",
      reason: "Trận vừa sức — kết hợp khung Đội A và 4–5 cầu thủ Đội B giữ cảm giác bóng",
    };
  }

  // Default: Difficulty 3 with comfortable rest -> A-Team
  return {
    tier: "A-Team",
    reason: "Lịch nghỉ thoáng — dùng Đội A đảm bảo 3 điểm",
  };
}

export function getTierVietnameseLabel(tier: RotationSquadTier): string {
  switch (tier) {
    case "A-Team":
      return "Đội A (Mạnh nhất)";
    case "Hybrid":
      return "Hybrid (Xoay 4–5 vị trí)";
    case "B-Team":
      return "Đội B (Xoay tua giữ chân)";
  }
}

export function buildRotationPlan(
  fixtures: FixtureItem[],
  squadPlayers: SquadReadinessPlayer[],
  formationSlots?: Partial<FormationSlots>,
  tierOverrides?: Record<string, RotationSquadTier>,
  gameDate?: string
): RotationPlanResult {
  const slots: FormationSlots = {
    GK: formationSlots?.GK ?? DEFAULT_FORMATION_SLOTS.GK,
    DEF: formationSlots?.DEF ?? DEFAULT_FORMATION_SLOTS.DEF,
    MID: formationSlots?.MID ?? DEFAULT_FORMATION_SLOTS.MID,
    ATT: formationSlots?.ATT ?? DEFAULT_FORMATION_SLOTS.ATT,
  };

  const schedule = analyzeFixtureSchedule(fixtures, gameDate);

  const available: SquadReadinessPlayer[] = [];
  const unavailable: RotationPlayerEntry[] = [];

  for (const p of squadPlayers ?? []) {
    if (!p || !p.name) continue;
    const isOut = Boolean(p.isInjured) || (p.suspensions ?? 0) > 0;
    if (isOut) {
      const primaryLine = classifyPlayerLines(p.position, p.isGoalkeeper)[0];
      const entry = makeInitialEntry(p, primaryLine, "Unavailable");
      entry.mustRest = true;
      entry.overloadRisk = "high";
      entry.restReason = p.isInjured
        ? p.injuryText || "Đang chấn thương"
        : `Đang bị treo giò (${p.suspensions} trận)`;
      unavailable.push(entry);
    } else {
      available.push(p);
    }
  }

  // Split available squad into A-Team (11) -> B-Team (11) -> Reserves
  const usedKeys = new Set<string>();
  const aEntries = buildTeamSheetFromPool(available, slots, "A-Team", usedKeys);
  const bEntries = buildTeamSheetFromPool(available, slots, "B-Team", usedKeys);

  const reserves: RotationPlayerEntry[] = [];
  for (const p of available) {
    if (usedKeys.has(p.refKey)) continue;
    const primaryLine = classifyPlayerLines(p.position, p.isGoalkeeper)[0];
    reserves.push(makeInitialEntry(p, primaryLine, "Reserve"));
  }
  reserves.sort((a, b) => (b.player.ca || 0) - (a.player.ca || 0));

  // Map every entry by refKey for stamina simulation
  const allActive = [...aEntries, ...bEntries, ...reserves];
  const entryMap: Record<string, RotationPlayerEntry> = {};
  const simCond: Record<string, number> = {};
  const simFatigue: Record<string, number> = {};
  const minCondTrack: Record<string, number> = {};
  const startsTrack: Record<string, number> = {};
  const congestedStartsTrack: Record<string, number> = {};

  for (const e of allActive) {
    entryMap[e.player.refKey] = e;
    simCond[e.player.refKey] = e.conditionPct;
    simFatigue[e.player.refKey] = e.fatiguePct;
    minCondTrack[e.player.refKey] = e.conditionPct;
    startsTrack[e.player.refKey] = 0;
    congestedStartsTrack[e.player.refKey] = 0;
  }

  // Project stamina across upcoming matches (focus deeply on next 8 fixtures, plan all)
  const simHorizon = Math.min(schedule.fixtures.length, 8);
  const matches: RotationPlanMatch[] = [];

  for (let i = 0; i < schedule.fixtures.length; i++) {
    const fx = schedule.fixtures[i];
    const rec = recommendTierForFixture(schedule.fixtures, i);
    const override = tierOverrides?.[fx.id];
    const activeTier: RotationSquadTier = override ?? rec.tier;
    const isOverridden = Boolean(override && override !== rec.tier);

    // Recover stamina between matches before kick-off (within simulation horizon)
    if (i > 0 && i < simHorizon) {
      const restDays = fx.daysRestFromPrev >= 0 ? fx.daysRestFromPrev : 5;
      for (const e of allActive) {
        const key = e.player.refKey;
        const agePenalty = e.player.age >= 32 ? 0.78 : e.player.age >= 30 ? 0.88 : 1.0;
        const fatPenalty = simFatigue[key] >= 60 ? 0.82 : 1.0;
        const recovery = restDays * 4.6 * agePenalty * fatPenalty;
        simCond[key] = Math.min(100, Math.round(simCond[key] + recovery));
        simFatigue[key] = Math.max(0, Math.round(simFatigue[key] - restDays * 3.5));
      }
    }

    // Select 11 starters for this match according to activeTier
    let chosenEntries: RotationPlayerEntry[] = [];
    const restedKeyPlayers: string[] = [];

    if (activeTier === "A-Team") {
      chosenEntries = aEntries.slice();
    } else if (activeTier === "B-Team") {
      chosenEntries = bEntries.length >= 7 ? bEntries.slice() : [...bEntries, ...reserves].slice(0, 11);
      for (const ae of aEntries.slice(0, 5)) {
        restedKeyPlayers.push(ae.player.name);
      }
    } else {
      // Hybrid: keep 6 freshest A-Team core players, swap 5 most fatigued / injury-prone slots with B-Team
      const aSortedByNeedRest = aEntries
        .map((e) => ({
          entry: e,
          restPriority:
            (100 - (simCond[e.player.refKey] ?? e.conditionPct)) +
            (e.isInjuryProne ? 16 : 0) +
            (e.player.age >= 31 ? 8 : 0) +
            (e.assignedLine === "GK" ? -35 : 0),
        }))
        .sort((x, y) => y.restPriority - x.restPriority);

      const swapCount = Math.min(5, Math.min(aEntries.length, bEntries.length));
      const restedSet = new Set(
        aSortedByNeedRest.slice(0, swapCount).map((x) => x.entry.player.refKey)
      );

      for (const ae of aEntries) {
        if (restedSet.has(ae.player.refKey)) {
          restedKeyPlayers.push(ae.player.name);
        } else {
          chosenEntries.push(ae);
        }
      }

      // Fill swapped spots with matching-line B-Team players first
      const usedInMatch = new Set(chosenEntries.map((x) => x.player.refKey));
      for (const rested of aSortedByNeedRest.slice(0, swapCount)) {
        const sub =
          bEntries.find(
            (be) =>
              !usedInMatch.has(be.player.refKey) &&
              be.assignedLine === rested.entry.assignedLine
          ) ??
          bEntries.find((be) => !usedInMatch.has(be.player.refKey)) ??
          reserves.find((re) => !usedInMatch.has(re.player.refKey));

        if (sub) {
          usedInMatch.add(sub.player.refKey);
          chosenEntries.push(sub);
        }
      }
    }

    const starters: RotationPlanMatch["starters"] = [];
    let sumCa = 0;
    let sumPreCond = 0;
    let atRiskCount = 0;

    for (const st of chosenEntries) {
      const key = st.player.refKey;
      const preCond = simCond[key] ?? st.conditionPct;

      // Match stamina drain depends on position, difficulty, age, injury proneness
      const isGk = st.assignedLine === "GK";
      const baseDrain = isGk ? 7 : 13 + fx.computedDifficulty * 1.6;
      const ageDrain = st.player.age >= 32 ? 2.5 : st.player.age >= 30 ? 1.2 : 0;
      const proneDrain = st.isInjuryProne ? 2.0 : 0;
      const drain = Math.round(baseDrain + ageDrain + proneDrain);
      const postCond = Math.max(35, preCond - drain);

      const riskFlag =
        preCond < 78 ||
        postCond < 65 ||
        (st.isInjuryProne && preCond < 85 && (fx.isShortRest || fx.inCongestionWindow));

      if (riskFlag) atRiskCount++;
      sumCa += st.player.ca || 0;
      sumPreCond += preCond;

      starters.push({
        refKey: key,
        name: st.player.name,
        line: st.assignedLine,
        ca: st.player.ca || 0,
        projectedPreCondition: preCond,
        projectedPostCondition: postCond,
        riskFlag,
      });

      if (i < simHorizon) {
        simCond[key] = postCond;
        simFatigue[key] = Math.min(100, (simFatigue[key] ?? 0) + (isGk ? 4 : 11));
        minCondTrack[key] = Math.min(minCondTrack[key] ?? preCond, postCond);
        startsTrack[key] = (startsTrack[key] ?? 0) + 1;
        if (fx.isShortRest || fx.inCongestionWindow) {
          congestedStartsTrack[key] = (congestedStartsTrack[key] ?? 0) + 1;
        }
      }
    }

    const nStarters = starters.length;
    matches.push({
      fixture: fx,
      recommendedTier: rec.tier,
      activeTier,
      isOverridden,
      tierLabel: getTierVietnameseLabel(activeTier),
      reason: isOverridden ? `Bạn đã tuỳ chỉnh sang ${getTierVietnameseLabel(activeTier)}` : rec.reason,
      starters,
      avgStarterCa: nStarters > 0 ? Math.round((sumCa / nStarters) * 10) / 10 : 0,
      avgPreCondition: nStarters > 0 ? Math.round(sumPreCond / nStarters) : 0,
      atRiskCount,
      restedKeyPlayers,
    });
  }

  // Finalize per-player overload & injury risk flags
  const overloadAlerts: OverloadAlert[] = [];

  for (const e of allActive) {
    const key = e.player.refKey;
    e.projectedMinCondition = minCondTrack[key] ?? e.conditionPct;
    e.projectedStarts = startsTrack[key] ?? 0;
    const congestedStarts = congestedStartsTrack[key] ?? 0;

    const reasons: string[] = [];
    let severityScore = 0;

    if (e.conditionPct < 78) {
      reasons.push(`Thể lực hiện tại thấp (${e.conditionPct}%)`);
      severityScore += 3;
    } else if (e.conditionPct < 84) {
      reasons.push(`Thể lực dưới ngưỡng tối ưu (${e.conditionPct}%)`);
      severityScore += 1;
    }

    if (e.projectedMinCondition < 68 && e.projectedStarts > 0) {
      reasons.push(`Dự báo tụt xuống ${e.projectedMinCondition}% sau chuỗi ${e.projectedStarts} trận`);
      severityScore += 3;
    } else if (e.projectedMinCondition < 74 && e.projectedStarts >= 2) {
      reasons.push(`Thể lực dự báo giảm về ${e.projectedMinCondition}%`);
      severityScore += 2;
    }

    if (e.isInjuryProne) {
      if (congestedStarts >= 2 || e.conditionPct < 86 || e.projectedMinCondition < 75) {
        reasons.push(`Dễ chấn thương (${e.player.injuryProneness}/20)`);
        severityScore += 2;
      }
    }

    if (e.fatiguePct >= 65) {
      reasons.push(`Mệt mỏi tích luỹ cao (${e.fatiguePct}%)`);
      severityScore += 2;
    }

    if (severityScore >= 3) {
      e.overloadRisk = "high";
      e.mustRest = true;
      e.restReason = reasons.join(" • ");
      if (e.tier !== "Unavailable") {
        overloadAlerts.push({
          player: e.player,
          tier: e.tier,
          conditionPct: e.conditionPct,
          projectedMinCondition: e.projectedMinCondition,
          injuryProneness: e.player.injuryProneness,
          projectedStarts: e.projectedStarts,
          severity: severityScore >= 4 ? "critical" : "warning",
          reason: e.restReason,
        });
      }
    } else if (severityScore >= 2) {
      e.overloadRisk = "medium";
      e.mustRest = false;
      e.restReason = reasons.join(" • ");
    } else {
      e.overloadRisk = "low";
      e.mustRest = false;
    }
  }

  overloadAlerts.sort((a, b) => {
    if (a.severity !== b.severity) return a.severity === "critical" ? -1 : 1;
    return a.projectedMinCondition - b.projectedMinCondition;
  });

  // Include unavailable players in projection map as well
  for (const u of unavailable) {
    entryMap[u.player.refKey] = u;
  }

  return {
    schedule,
    matches,
    aTeam: summarizeTeamSheet("A-Team", aEntries),
    bTeam: summarizeTeamSheet("B-Team", bEntries),
    reserves,
    unavailable,
    overloadAlerts,
    playerProjections: entryMap,
  };
}

// ---------------------------------------------------------------------------
// Fallback Builder (Bridge v5.3 Compatibility) & Interactive Match Simulator
// ---------------------------------------------------------------------------

export function buildFallbackFixturesFromSquad(
  squad: SquadPlayer[],
  auditPlayers: ClubAuditPlayer[],
  clubName: string,
  gameDate: string
): FixturesResponse {
  const auditByRef = new Map<string, ClubAuditPlayer>();
  const auditByUid = new Map<number, ClubAuditPlayer>();

  for (const ap of auditPlayers ?? []) {
    if (!ap) continue;
    if (ap.refKey) auditByRef.set(ap.refKey, ap);
    if (ap.uid > 0) auditByUid.set(ap.uid, ap);
  }

  const seen = new Set<string>();
  const readiness: SquadReadinessPlayer[] = [];

  for (const sp of squad ?? []) {
    if (!sp || !sp.name) continue;
    const key = sp.refKey || `p_${sp.uid}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const ap = auditByRef.get(sp.refKey) ?? (sp.uid > 0 ? auditByUid.get(sp.uid) : undefined);

    readiness.push({
      refKey: key,
      uid: sp.uid || ap?.uid || 0,
      name: sp.name,
      position: sp.position || ap?.position || "",
      isGoalkeeper: sp.isGoalkeeper ?? /\bGK\b/i.test(sp.position || ap?.position || ""),
      ca: sp.ca || ap?.ca || 0,
      pa: sp.pa || ap?.pa || 0,
      age: sp.age ?? ap?.age ?? 24,
      condition: ap?.condition ?? sp.condition ?? 92,
      sharpness: ap?.sharpness ?? sp.sharpness ?? 82,
      fatigue: ap?.fatigue ?? sp.fatigue ?? 0,
      injuryProneness: ap?.injuryProneness ?? 0,
      isInjured: Boolean(ap?.isInjured ?? sp.isInjured),
      injuryText: ap?.injuryText ?? sp.injuryText ?? "",
      suspensions: ap?.suspensions ?? sp.suspensions ?? 0,
    });
  }

  // If squad was empty but auditPlayers had entries, include them
  if (readiness.length === 0 && Array.isArray(auditPlayers)) {
    for (const ap of auditPlayers) {
      if (!ap || !ap.name) continue;
      const key = ap.refKey || `p_${ap.uid}`;
      if (seen.has(key)) continue;
      seen.add(key);
      readiness.push({
        refKey: key,
        uid: ap.uid || 0,
        name: ap.name,
        position: ap.position || "",
        isGoalkeeper: /\bGK\b/i.test(ap.position || ""),
        ca: ap.ca || 0,
        pa: ap.pa || 0,
        age: ap.age || 24,
        condition: ap.condition ?? 92,
        sharpness: ap.sharpness ?? 82,
        fatigue: ap.fatigue ?? 0,
        injuryProneness: ap.injuryProneness ?? 0,
        isInjured: Boolean(ap.isInjured),
        injuryText: ap.injuryText ?? "",
        suspensions: ap.suspensions ?? 0,
      });
    }
  }

  return {
    ok: true,
    clubName: clubName || "Câu lạc bộ của bạn",
    gameDate: gameDate || "",
    count: 0,
    fixtures: [],
    squadReadiness: readiness,
    isFallback: true,
  };
}

export interface SimulatedFixtureDraft {
  opponentName: string;
  competition: string;
  stage?: string;
  opponentRep: number;
  isHome: boolean;
  daysAfterLast: number;
}

export const SIMULATED_FIXTURE_PRESETS: Array<{
  id: string;
  label: string;
  draft: SimulatedFixtureDraft;
}> = [
  {
    id: "ucl_ko",
    label: "Cúp C1 Knock-out (Khách)",
    draft: {
      opponentName: "Real Madrid",
      competition: "UEFA Champions League",
      stage: "Quarter Final",
      opponentRep: 9200,
      isHome: false,
      daysAfterLast: 3,
    },
  },
  {
    id: "league_big",
    label: "Đại chiến VĐQG (Nhà)",
    draft: {
      opponentName: "Man City",
      competition: "Premier League",
      stage: "Vòng 28",
      opponentRep: 8800,
      isHome: true,
      daysAfterLast: 3,
    },
  },
  {
    id: "league_mid",
    label: "Giải VĐQG — Đội giữa bảng",
    draft: {
      opponentName: "Brighton",
      competition: "Premier League",
      stage: "Vòng 29",
      opponentRep: 6800,
      isHome: false,
      daysAfterLast: 4,
    },
  },
  {
    id: "cup_easy",
    label: "Cúp Quốc gia — Hạng dưới (Nhà)",
    draft: {
      opponentName: "Plymouth Argyle",
      competition: "FA Cup",
      stage: "Round 4",
      opponentRep: 4600,
      isHome: true,
      daysAfterLast: 3,
    },
  },
];

export function createSimulatedFixture(
  existingFixtures: FixtureItem[],
  gameDate: string,
  draft: SimulatedFixtureDraft
): FixtureItem {
  const validDates = existingFixtures
    .map((f) => f.date)
    .filter((d) => parseIsoUtcMs(d) !== null)
    .sort();

  const anchorDate =
    validDates.length > 0
      ? validDates[validDates.length - 1]
      : parseIsoUtcMs(gameDate) !== null
      ? gameDate
      : "2026-09-12";

  const delta = Math.max(1, Math.min(21, Math.round(draft.daysAfterLast || 3)));
  const date = addDaysIso(anchorDate, delta);
  const diff = computeFixtureDifficulty({
    opponentRep: draft.opponentRep,
    isHome: draft.isHome,
    competition: draft.competition,
    stage: draft.stage,
  });

  return {
    id: `sim_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    date,
    competition: draft.competition.trim() || "Giải VĐQG",
    stage: draft.stage?.trim() || "",
    opponentName: draft.opponentName.trim() || "Đối thủ mô phỏng",
    opponentRefKey: "",
    opponentUid: 0,
    opponentRep: Math.max(1000, Math.min(10000, Math.round(draft.opponentRep || 6500))),
    isHome: Boolean(draft.isHome),
    isPlayed: false,
    score: "",
    daysRestFromPrev: delta,
    difficulty: diff.rating,
    isSimulated: true,
  };
}

export function createSimulatedCongestionPack(
  gameDate: string,
  existingFixtures: FixtureItem[]
): FixtureItem[] {
  const packDrafts: SimulatedFixtureDraft[] = [
    {
      opponentName: "Plymouth Argyle",
      competition: "FA Cup",
      stage: "Round 4",
      opponentRep: 4500,
      isHome: true,
      daysAfterLast: 3,
    },
    {
      opponentName: "Real Madrid",
      competition: "UEFA Champions League",
      stage: "Quarter Final",
      opponentRep: 9200,
      isHome: false,
      daysAfterLast: 3,
    },
    {
      opponentName: "Liverpool",
      competition: "Premier League",
      stage: "Vòng 29",
      opponentRep: 8600,
      isHome: true,
      daysAfterLast: 3,
    },
    {
      opponentName: "Crystal Palace",
      competition: "Premier League",
      stage: "Vòng 30",
      opponentRep: 6400,
      isHome: false,
      daysAfterLast: 4,
    },
    {
      opponentName: "Real Madrid",
      competition: "UEFA Champions League",
      stage: "Quarter Final",
      opponentRep: 9200,
      isHome: true,
      daysAfterLast: 3,
    },
  ];

  const acc = [...existingFixtures];
  const created: FixtureItem[] = [];
  for (const d of packDrafts) {
    const fx = createSimulatedFixture(acc, gameDate, d);
    acc.push(fx);
    created.push(fx);
  }
  return created;
}
