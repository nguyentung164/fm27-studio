import type {
  BuildANationSnapshot,
  ExtendedRamBatchItem,
  NationEntry,
  ScenarioStore,
} from "../types";
import { normalizeSearch } from "./text";

/**
 * Disassembly-verified Extended RAM field keys for `ExtendedRamEntityKind = "club"`
 * (from `bridge/Modules/ExtendedRamModule.cs` -> `ExtendedRamFieldRegistry`).
 */
export const CLUB_RAM_FIELD_KEYS = {
  trainingFacilities: "training_facilities",
  youthFacilities: "youth_facilities",
  juniorCoaching: "junior_coaching",
  youthRecruitment: "youth_recruitment",
  balance: "balance",
  transferBudget: "transfer_budget",
  reputation: "reputation",
} as const;

export const EMPTY_SCENARIO_STORE: ScenarioStore = {
  snapshots: [],
};

export interface FacilityBoostTargets {
  trainingFacilities?: number;
  youthFacilities?: number;
  juniorCoaching?: number;
  youthRecruitment?: number;
  balanceFloor?: number;
  reputationBoost?: number;
}

export interface BuildANationPreset {
  id: string;
  title: string;
  shortLabel: string;
  tagline: string;
  matchNames: readonly string[];
  targets: Required<
    Pick<
      FacilityBoostTargets,
      | "trainingFacilities"
      | "youthFacilities"
      | "juniorCoaching"
      | "youthRecruitment"
    >
  >;
  suggestedBalanceFloor?: number;
}

export const BUILD_A_NATION_PRESETS: readonly BuildANationPreset[] = [
  {
    id: "vietnam-world-cup-2034",
    title: "Việt Nam — Giấc mơ World Cup 2034",
    shortLabel: "Việt Nam",
    tagline: "Nâng tầm V-League thành lò đào tạo châu Á, mục tiêu dự World Cup 2034",
    matchNames: ["Vietnam", "Việt Nam", "Viet Nam", "VIE"],
    targets: {
      trainingFacilities: 16,
      youthFacilities: 16,
      juniorCoaching: 16,
      youthRecruitment: 16,
    },
    suggestedBalanceFloor: 15_000_000,
  },
  {
    id: "japan-asia-world-cup",
    title: "Nhật Bản — Thống trị Châu Á & World Cup",
    shortLabel: "Nhật Bản",
    tagline: "Biến J-League thành bệ phóng siêu sao, chinh phục cúp vàng thế giới",
    matchNames: ["Japan", "Nhật Bản", "Nhat Ban", "JPN"],
    targets: {
      trainingFacilities: 18,
      youthFacilities: 18,
      juniorCoaching: 18,
      youthRecruitment: 18,
    },
    suggestedBalanceFloor: 40_000_000,
  },
  {
    id: "gibraltar-zero-to-ucl",
    title: "Gibraltar — Từ Zero Đến Champions League",
    shortLabel: "Gibraltar",
    tagline: "Thử thách huyền thoại: đưa bóng đá Gibraltar từ đáy bảng lên đỉnh châu Âu",
    matchNames: ["Gibraltar", "GIB"],
    targets: {
      trainingFacilities: 15,
      youthFacilities: 15,
      juniorCoaching: 15,
      youthRecruitment: 15,
    },
    suggestedBalanceFloor: 10_000_000,
  },
  {
    id: "norway-golden-generation",
    title: "Na Uy — Kỷ nguyên Thế hệ Vàng",
    shortLabel: "Na Uy",
    tagline: "Nhân bản thế hệ Haaland & Ødegaard trên khắp hệ thống học viện Na Uy",
    matchNames: ["Norway", "Na Uy", "NOR"],
    targets: {
      trainingFacilities: 18,
      youthFacilities: 18,
      juniorCoaching: 18,
      youthRecruitment: 18,
    },
    suggestedBalanceFloor: 35_000_000,
  },
];

export interface BuildANationClubRow {
  refKey: string;
  uid: number;
  dbIndex?: number;
  name: string;
  isFemale?: boolean;
  reputation?: number;
  balance?: number;
  transferBudget?: number;
  trainingFacilities?: number;
  youthFacilities?: number;
  juniorCoaching?: number;
  youthRecruitment?: number;
  loadedRam?: boolean;
}

export interface NationInfraSummary {
  clubsLoaded: number;
  avgTraining: number;
  avgYouth: number;
  avgJuniorCoaching: number;
  avgYouthRecruitment: number;
  avgReputation: number;
  totalBalance: number;
}

export interface BuildScenarioSnapshotParams {
  id?: string;
  saveGuid: number;
  nationUid: number;
  nationRefKey: string;
  nationName: string;
  capturedDate?: string;
  capturedAt?: string;
  clubs: readonly BuildANationClubRow[];
  domesticNewgenCount?: number;
  avgTopNewgenPa?: number;
  notes?: string;
}

export interface NationProgressDelta {
  saveGuid: number;
  nationUid: number;
  nationName: string;
  snapshotCount: number;
  hasBaseline: boolean;
  earliest: BuildANationSnapshot;
  latest: BuildANationSnapshot;
  deltaTraining: number;
  deltaYouth: number;
  deltaJuniorCoaching: number;
  deltaYouthRecruitment: number;
  deltaNewgenCount: number;
  deltaAvgTopNewgenPa: number;
  deltaClubsTracked: number;
}

export interface LiveBaselineDelta {
  deltaTraining: number;
  deltaYouth: number;
  deltaJuniorCoaching: number;
  deltaYouthRecruitment: number;
}

const MIN_FACILITY = 1;
const MAX_FACILITY = 20;
const MAX_BALANCE = 2_000_000_000;
const MAX_REPUTATION = 10_000;

function round1(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 10) / 10;
}

function clampInt(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value)));
}

function isPositiveFinite(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && v > 0;
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/**
 * Find the best matching NationEntry for a Build-a-Nation preset using
 * accent-insensitive matching on `name`, `shortName`, and `threeLetter`.
 */
export function matchNationForPreset(
  nations: readonly NationEntry[],
  preset: BuildANationPreset
): NationEntry | null {
  if (!Array.isArray(nations) || nations.length === 0) return null;
  const targets = preset.matchNames
    .map((n) => normalizeSearch(n))
    .filter(Boolean);
  if (targets.length === 0) return null;

  // Pass 1: exact match on name, shortName, or threeLetter
  for (const nation of nations) {
    const candidates = [
      normalizeSearch(nation.name),
      normalizeSearch(nation.shortName),
      normalizeSearch(nation.threeLetter),
    ].filter(Boolean);
    if (candidates.some((c) => targets.includes(c))) {
      return nation;
    }
  }

  // Pass 2: substring match on name / shortName
  for (const nation of nations) {
    const normName = normalizeSearch(nation.name);
    const normShort = normalizeSearch(nation.shortName);
    if (
      targets.some(
        (t) =>
          t.length >= 4 &&
          (normName.includes(t) || normShort.includes(t))
      )
    ) {
      return nation;
    }
  }

  return null;
}

/**
 * Compute aggregate infrastructure & financial summary across a nation's domestic clubs.
 */
export function computeNationInfraSummary(
  clubs: readonly BuildANationClubRow[]
): NationInfraSummary {
  if (!Array.isArray(clubs) || clubs.length === 0) {
    return {
      clubsLoaded: 0,
      avgTraining: 0,
      avgYouth: 0,
      avgJuniorCoaching: 0,
      avgYouthRecruitment: 0,
      avgReputation: 0,
      totalBalance: 0,
    };
  }

  let clubsLoaded = 0;
  let trnSum = 0;
  let trnCount = 0;
  let ythSum = 0;
  let ythCount = 0;
  let jcSum = 0;
  let jcCount = 0;
  let yrSum = 0;
  let yrCount = 0;
  let repSum = 0;
  let repCount = 0;
  let totalBalance = 0;

  for (const club of clubs) {
    if (!club) continue;
    const hasFacility =
      isPositiveFinite(club.trainingFacilities) ||
      isPositiveFinite(club.youthFacilities) ||
      isPositiveFinite(club.juniorCoaching) ||
      isPositiveFinite(club.youthRecruitment);

    if (club.loadedRam || hasFacility) {
      clubsLoaded += 1;
    }

    if (isPositiveFinite(club.trainingFacilities)) {
      trnSum += club.trainingFacilities;
      trnCount += 1;
    }
    if (isPositiveFinite(club.youthFacilities)) {
      ythSum += club.youthFacilities;
      ythCount += 1;
    }
    if (isPositiveFinite(club.juniorCoaching)) {
      jcSum += club.juniorCoaching;
      jcCount += 1;
    }
    if (isPositiveFinite(club.youthRecruitment)) {
      yrSum += club.youthRecruitment;
      yrCount += 1;
    }
    if (isFiniteNum(club.reputation) && club.reputation >= 0) {
      repSum += club.reputation;
      repCount += 1;
    }
    if (isFiniteNum(club.balance)) {
      totalBalance += club.balance;
    }
  }

  return {
    clubsLoaded,
    avgTraining: trnCount > 0 ? round1(trnSum / trnCount) : 0,
    avgYouth: ythCount > 0 ? round1(ythSum / ythCount) : 0,
    avgJuniorCoaching: jcCount > 0 ? round1(jcSum / jcCount) : 0,
    avgYouthRecruitment: yrCount > 0 ? round1(yrSum / yrCount) : 0,
    avgReputation: repCount > 0 ? Math.round(repSum / repCount) : 0,
    totalBalance: Math.round(totalBalance),
  };
}

/**
 * Build Extended RAM batch edits for domestic clubs using exact verified keys from
 * `ExtendedRamFieldRegistry`. Uses `mode: "enforce_min"` so stronger clubs are never
 * downgraded, and skips clubs already known to be at or above each target.
 */
export function buildNationFacilityBatchEdits(
  clubs: readonly BuildANationClubRow[],
  targets: FacilityBoostTargets
): ExtendedRamBatchItem[] {
  if (!Array.isArray(clubs) || clubs.length === 0 || !targets) {
    return [];
  }

  const facilitySpecs: Array<{
    targetValue: number | undefined;
    currentKey:
      | "trainingFacilities"
      | "youthFacilities"
      | "juniorCoaching"
      | "youthRecruitment";
    ramField: string;
  }> = [
    {
      targetValue: targets.trainingFacilities,
      currentKey: "trainingFacilities",
      ramField: CLUB_RAM_FIELD_KEYS.trainingFacilities,
    },
    {
      targetValue: targets.youthFacilities,
      currentKey: "youthFacilities",
      ramField: CLUB_RAM_FIELD_KEYS.youthFacilities,
    },
    {
      targetValue: targets.juniorCoaching,
      currentKey: "juniorCoaching",
      ramField: CLUB_RAM_FIELD_KEYS.juniorCoaching,
    },
    {
      targetValue: targets.youthRecruitment,
      currentKey: "youthRecruitment",
      ramField: CLUB_RAM_FIELD_KEYS.youthRecruitment,
    },
  ];

  const hasBalanceFloor =
    isFiniteNum(targets.balanceFloor) && targets.balanceFloor > 0;
  const clampedBalanceFloor = hasBalanceFloor
    ? clampInt(targets.balanceFloor!, 1, MAX_BALANCE)
    : 0;

  const hasRepBoost =
    isFiniteNum(targets.reputationBoost) && targets.reputationBoost > 0;
  const clampedRepDelta = hasRepBoost
    ? clampInt(targets.reputationBoost!, 1, MAX_REPUTATION)
    : 0;

  const edits: ExtendedRamBatchItem[] = [];

  for (const club of clubs) {
    if (!club || !isPositiveFinite(club.uid)) continue;
    const uid = Math.trunc(club.uid);
    const dbIndex =
      isFiniteNum(club.dbIndex) && club.dbIndex >= 0
        ? Math.trunc(club.dbIndex)
        : undefined;

    for (const spec of facilitySpecs) {
      if (!isPositiveFinite(spec.targetValue)) continue;
      const target = clampInt(spec.targetValue, MIN_FACILITY, MAX_FACILITY);
      const current = club[spec.currentKey];
      if (isPositiveFinite(current) && current >= target) {
        continue;
      }
      edits.push({
        key: `club:${uid}:${spec.ramField}`,
        uid,
        ...(dbIndex !== undefined ? { dbIndex } : {}),
        field: spec.ramField,
        value: target,
        mode: "enforce_min",
      });
    }

    if (hasBalanceFloor) {
      if (!(isFiniteNum(club.balance) && club.balance >= clampedBalanceFloor)) {
        edits.push({
          key: `club:${uid}:${CLUB_RAM_FIELD_KEYS.balance}`,
          uid,
          ...(dbIndex !== undefined ? { dbIndex } : {}),
          field: CLUB_RAM_FIELD_KEYS.balance,
          value: clampedBalanceFloor,
          mode: "enforce_min",
        });
      }
    }

    if (hasRepBoost) {
      if (isFiniteNum(club.reputation) && club.reputation >= 0) {
        if (club.reputation < MAX_REPUTATION) {
          const targetRep = clampInt(
            club.reputation + clampedRepDelta,
            0,
            MAX_REPUTATION
          );
          if (targetRep > club.reputation) {
            edits.push({
              key: `club:${uid}:${CLUB_RAM_FIELD_KEYS.reputation}`,
              uid,
              ...(dbIndex !== undefined ? { dbIndex } : {}),
              field: CLUB_RAM_FIELD_KEYS.reputation,
              value: targetRep,
              mode: "enforce_min",
            });
          }
        }
      } else {
        edits.push({
          key: `club:${uid}:${CLUB_RAM_FIELD_KEYS.reputation}`,
          uid,
          ...(dbIndex !== undefined ? { dbIndex } : {}),
          field: CLUB_RAM_FIELD_KEYS.reputation,
          value: clampedRepDelta,
          mode: "add",
        });
      }
    }
  }

  return edits;
}

/**
 * Build a persisted `BuildANationSnapshot` from the live domestic clubs & optional newgen probe.
 */
export function buildScenarioSnapshot(
  params: BuildScenarioSnapshotParams
): BuildANationSnapshot {
  const summary = computeNationInfraSummary(params.clubs);
  const nowIso = params.capturedAt?.trim() || new Date().toISOString();
  const capturedDate = params.capturedDate?.trim() || nowIso.slice(0, 10);
  const saveGuid = isFiniteNum(params.saveGuid) ? Math.trunc(params.saveGuid) : 0;
  const nationUid = isFiniteNum(params.nationUid) ? Math.trunc(params.nationUid) : 0;
  const randomSuffix = Math.random().toString(36).slice(2, 7);

  const snapshot: BuildANationSnapshot = {
    id: params.id?.trim() || `ban_${saveGuid}_${nationUid}_${Date.now()}_${randomSuffix}`,
    saveGuid,
    nationUid,
    nationRefKey: params.nationRefKey.trim(),
    nationName: params.nationName.trim(),
    capturedDate,
    capturedAt: nowIso,
    clubsTracked: summary.clubsLoaded > 0 ? summary.clubsLoaded : params.clubs.length,
    avgTrainingFacilities: summary.avgTraining,
    avgYouthFacilities: summary.avgYouth,
    avgJuniorCoaching: summary.avgJuniorCoaching,
    avgYouthRecruitment: summary.avgYouthRecruitment,
    domesticNewgenCount: Math.max(
      0,
      Math.round(isFiniteNum(params.domesticNewgenCount) ? params.domesticNewgenCount : 0)
    ),
    avgTopNewgenPa: round1(
      Math.max(
        0,
        Math.min(200, isFiniteNum(params.avgTopNewgenPa) ? params.avgTopNewgenPa : 0)
      )
    ),
  };

  const trimmedNotes = params.notes?.trim();
  if (trimmedNotes) {
    snapshot.notes = trimmedNotes;
  }

  return snapshot;
}

function compareSnapshotChronology(
  a: BuildANationSnapshot,
  b: BuildANationSnapshot
): number {
  const ta = Date.parse(a.capturedAt || a.capturedDate || "");
  const tb = Date.parse(b.capturedAt || b.capturedDate || "");
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
    return ta - tb;
  }
  const dateCmp = (a.capturedDate || "").localeCompare(b.capturedDate || "");
  if (dateCmp !== 0) return dateCmp;
  return (a.id || "").localeCompare(b.id || "");
}

/**
 * Filter and sort snapshots for a specific `(saveGuid, nationUid)` chronologically.
 */
export function getSnapshotsForNation(
  snapshots: readonly BuildANationSnapshot[],
  saveGuid: number,
  nationUid: number
): BuildANationSnapshot[] {
  if (!Array.isArray(snapshots) || snapshots.length === 0) return [];
  return snapshots
    .filter((s) => s && s.saveGuid === saveGuid && s.nationUid === nationUid)
    .slice()
    .sort(compareSnapshotChronology);
}

/**
 * Compute progression delta between the latest and earliest snapshot for the same
 * `saveGuid` + `nationUid`. If `filter` is omitted and snapshots span multiple nations/saves,
 * uses the latest snapshot's `(saveGuid, nationUid)` pair.
 */
export function computeNationProgressDelta(
  snapshots: readonly BuildANationSnapshot[],
  filter?: { saveGuid?: number; nationUid?: number }
): NationProgressDelta | null {
  if (!Array.isArray(snapshots) || snapshots.length === 0) return null;

  const valid = snapshots.filter(
    (s): s is BuildANationSnapshot => Boolean(s && typeof s.id === "string")
  );
  if (valid.length === 0) return null;

  const sortedAll = valid.slice().sort(compareSnapshotChronology);
  const targetSaveGuid =
    filter?.saveGuid !== undefined
      ? filter.saveGuid
      : sortedAll[sortedAll.length - 1].saveGuid;
  const targetNationUid =
    filter?.nationUid !== undefined
      ? filter.nationUid
      : sortedAll[sortedAll.length - 1].nationUid;

  const scoped = sortedAll.filter(
    (s) => s.saveGuid === targetSaveGuid && s.nationUid === targetNationUid
  );
  if (scoped.length === 0) return null;

  const earliest = scoped[0];
  const latest = scoped[scoped.length - 1];
  const hasBaseline = scoped.length >= 2;

  return {
    saveGuid: latest.saveGuid,
    nationUid: latest.nationUid,
    nationName: latest.nationName,
    snapshotCount: scoped.length,
    hasBaseline,
    earliest,
    latest,
    deltaTraining: round1(latest.avgTrainingFacilities - earliest.avgTrainingFacilities),
    deltaYouth: round1(latest.avgYouthFacilities - earliest.avgYouthFacilities),
    deltaJuniorCoaching: round1(latest.avgJuniorCoaching - earliest.avgJuniorCoaching),
    deltaYouthRecruitment: round1(latest.avgYouthRecruitment - earliest.avgYouthRecruitment),
    deltaNewgenCount: latest.domesticNewgenCount - earliest.domesticNewgenCount,
    deltaAvgTopNewgenPa: round1(latest.avgTopNewgenPa - earliest.avgTopNewgenPa),
    deltaClubsTracked: latest.clubsTracked - earliest.clubsTracked,
  };
}

/**
 * Compute live infrastructure delta against the earliest saved baseline snapshot.
 */
export function computeLiveVsBaselineDelta(
  summary: NationInfraSummary,
  baseline: BuildANationSnapshot | null | undefined
): LiveBaselineDelta | null {
  if (!baseline || summary.clubsLoaded <= 0) return null;
  return {
    deltaTraining: round1(summary.avgTraining - baseline.avgTrainingFacilities),
    deltaYouth: round1(summary.avgYouth - baseline.avgYouthFacilities),
    deltaJuniorCoaching: round1(summary.avgJuniorCoaching - baseline.avgJuniorCoaching),
    deltaYouthRecruitment: round1(summary.avgYouthRecruitment - baseline.avgYouthRecruitment),
  };
}

/**
 * Sanitize untrusted JSON loaded from `scenario.json` into a valid `ScenarioStore`.
 */
export function sanitizeScenarioStore(raw: unknown): ScenarioStore {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { snapshots: [] };
  }

  const obj = raw as Record<string, unknown>;
  const store: ScenarioStore = { snapshots: [] };

  if (typeof obj.targetNationRefKey === "string" && obj.targetNationRefKey.trim()) {
    store.targetNationRefKey = obj.targetNationRefKey.trim();
  }
  if (typeof obj.targetNationName === "string" && obj.targetNationName.trim()) {
    store.targetNationName = obj.targetNationName.trim();
  }
  if (isPositiveFinite(obj.targetNationUid)) {
    store.targetNationUid = Math.trunc(obj.targetNationUid);
  }

  if (Array.isArray(obj.snapshots)) {
    const seenIds = new Set<string>();
    const cleanSnapshots: BuildANationSnapshot[] = [];

    for (const item of obj.snapshots) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue;
      const rec = item as Record<string, unknown>;
      const id = typeof rec.id === "string" ? rec.id.trim() : "";
      const nationName =
        typeof rec.nationName === "string" ? rec.nationName.trim() : "";
      const nationUid = isPositiveFinite(rec.nationUid)
        ? Math.trunc(rec.nationUid)
        : 0;
      if (!id || !nationName || nationUid <= 0 || seenIds.has(id)) continue;
      seenIds.add(id);

      const clampFac = (val: unknown): number => {
        if (!isFiniteNum(val)) return 0;
        return round1(Math.max(0, Math.min(MAX_FACILITY, val)));
      };

      const capturedAt =
        typeof rec.capturedAt === "string" && rec.capturedAt.trim()
          ? rec.capturedAt.trim()
          : new Date(0).toISOString();
      const capturedDate =
        typeof rec.capturedDate === "string" && rec.capturedDate.trim()
          ? rec.capturedDate.trim()
          : capturedAt.slice(0, 10);

      const snap: BuildANationSnapshot = {
        id,
        saveGuid: isFiniteNum(rec.saveGuid) ? Math.trunc(rec.saveGuid) : 0,
        nationUid,
        nationRefKey:
          typeof rec.nationRefKey === "string" ? rec.nationRefKey.trim() : "",
        nationName,
        capturedDate,
        capturedAt,
        clubsTracked: isFiniteNum(rec.clubsTracked)
          ? Math.max(0, Math.trunc(rec.clubsTracked))
          : 0,
        avgTrainingFacilities: clampFac(rec.avgTrainingFacilities),
        avgYouthFacilities: clampFac(rec.avgYouthFacilities),
        avgJuniorCoaching: clampFac(rec.avgJuniorCoaching),
        avgYouthRecruitment: clampFac(rec.avgYouthRecruitment),
        domesticNewgenCount: isFiniteNum(rec.domesticNewgenCount)
          ? Math.max(0, Math.trunc(rec.domesticNewgenCount))
          : 0,
        avgTopNewgenPa: isFiniteNum(rec.avgTopNewgenPa)
          ? round1(Math.max(0, Math.min(200, rec.avgTopNewgenPa)))
          : 0,
      };

      if (typeof rec.notes === "string" && rec.notes.trim()) {
        snap.notes = rec.notes.trim();
      }
      cleanSnapshots.push(snap);
    }

    cleanSnapshots.sort(compareSnapshotChronology);
    store.snapshots = cleanSnapshots;
  }

  return store;
}

/**
 * Execute async workers over `items` with a strict concurrency cap, preserving order.
 */
export async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const limit = Math.max(1, Math.min(Math.trunc(concurrency), items.length));
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function runWorker(): Promise<void> {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= items.length) return;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers: Promise<void>[] = [];
  for (let i = 0; i < limit; i += 1) {
    workers.push(runWorker());
  }
  await Promise.all(workers);
  return results;
}
