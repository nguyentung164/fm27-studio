import type { DevSnapshot, EntityResponse, FieldItem } from "../types";
import {
  calcAgeFromIsoDate,
  effectivePotential,
  enrichField,
  isCorePlayerAttr20,
  isRecommendedCaField,
  isValidIsoDate,
} from "./fieldMeta";
import { normalizeSearch } from "./text";

// ---------------------------------------------------------------------------
// FM27 Player Development Tracker Engine
// ---------------------------------------------------------------------------

export const MAX_SNAPSHOTS_PER_PLAYER = 60;
export const MAX_PLAYERS_PER_SAVE = 200;

export interface DevAttrDelta {
  name: string;
  from: number;
  to: number;
  delta: number;
}

export interface DevDiffResult {
  caDelta: number;
  paDelta: number;
  improved: DevAttrDelta[];
  declined: DevAttrDelta[];
  unchangedCount: number;
  netAttrGain: number;
}

export interface DevTimelinePoint {
  gameDate: string;
  label: string;
  ca: number;
  pa: number;
  techAvg: number;
  mentalAvg: number;
  physAvg: number;
  overallAvg: number;
}

const HIDDEN_PATH_RX = /(chi so an|hidden)/i;
const POTENTIAL_NAME_RX = /\b(potential|tiem nang|pa)\b/i;
const AGE_NAME_RX = /^(age|tuoi)$/i;
const DOB_NAME_RX = /\b(date of birth|dob|birthday|ngay sinh)\b/i;

const PHYSICAL_ATTR_RX =
  /^(tang toc|acceleration|linh hoat|kheo leo|agility|thang bang|balance|bat cao|kha nang bat cao|bat nhay|nhay|jumping reach|jumping|the luc tu nhien|the trang tu nhien|natural fitness|toc do|pace|suc ben|the luc|stamina|suc manh|strength)$/i;

const MENTAL_ATTR_RX =
  /^(quyet liet|aggression|phan doan|anticipation|dung cam|bravery|binh tinh|composure|tap trung|concentration|ra quyet dinh|quyet dinh|decisions|quyet tam|determination|ngau hung|dot bien|flair|lanh dao|thu linh|leadership|di chuyen khong bong|chay cho|off the ball|chon vi tri|positioning|dong doi|tinh than dong doi|teamwork|tam nhin|vision|nang no|can cu|cham chi|work rate)$/i;

const TECH_OR_GK_ATTR_RX =
  /^(phat goc|corners|tat bong|crossing|re bong|dribbling|dut diem|finishing|buoc mot|do buoc mot|first touch|da phat|free kick taking|free kicks|danh dau|heading|sut xa|long shots|nem bien|long throws|kem nguoi|marking|chuyen bong|passing|phat den|da phat den|penalty taking|tac bong|xoac bong|tackling|ky thuat|technique|phan xa|reflexes|bat bong|handling|xu ly bong bong|tam voi tren khong|aerial reach|chi huy vong cam|command of area|giao tiep|communication|phat bong|kicking|nem bong|throwing|1 doi 1|mot doi mot|doi mat|one on ones|dam bong|xu huong dam bong|dam bong \(xu huong\)|punching|punching tendency|bang ra|xu huong bang ra|bang ra \(xu huong\)|rushing out|rushing out tendency|lap di|do lap di|eccentricity)$/i;

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function normalizeDateSortKey(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  }
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(trimmed);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }
  return trimmed;
}

export function compareChronological(a: DevSnapshot, b: DevSnapshot): number {
  const dateA = normalizeDateSortKey(a.gameDate);
  const dateB = normalizeDateSortKey(b.gameDate);
  if (dateA !== dateB) {
    return dateA.localeCompare(dateB);
  }
  return (a.capturedAt ?? 0) - (b.capturedAt ?? 0);
}

function formatTimelineLabel(gameDate: string): string {
  const trimmed = (gameDate ?? "").trim();
  if (isValidIsoDate(trimmed)) {
    const [yyyy, mm, dd] = trimmed.split("-");
    return `${dd}/${mm}/${yyyy.slice(-2)}`;
  }
  const ym = /^(\d{4})-(\d{2})$/.exec(trimmed);
  if (ym) {
    return `${ym[2]}/${ym[1].slice(-2)}`;
  }
  return trimmed || "—";
}

function classifyAttrBucket(attrName: string): "tech" | "mental" | "phys" {
  const norm = normalizeSearch(attrName);
  if (PHYSICAL_ATTR_RX.test(norm)) return "phys";
  if (MENTAL_ATTR_RX.test(norm)) return "mental";
  if (TECH_OR_GK_ATTR_RX.test(norm)) return "tech";
  return "tech";
}

/**
 * Captures a clean point-in-time development snapshot from a loaded player EntityResponse.
 * Returns `null` for non-player entities (clubs, staff, competitions, nations).
 */
export function captureEntitySnapshot(
  entity: EntityResponse,
  saveGuid: number,
  gameDate?: string
): DevSnapshot | null {
  if (!entity || entity.kind !== "person" || !entity.isPlayer) {
    return null;
  }

  const fields: FieldItem[] = Array.isArray(entity.fields)
    ? entity.fields.map((f) => (f.semanticType ? f : enrichField(f)))
    : [];

  const normalizedDate =
    (gameDate ?? "").trim() || new Date().toISOString().slice(0, 10);

  let ca =
    typeof entity.ca === "number" && Number.isFinite(entity.ca) && entity.ca > 0
      ? Math.round(entity.ca)
      : 0;
  let pa =
    typeof entity.pa === "number" && Number.isFinite(entity.pa) && entity.pa !== 0
      ? Math.round(entity.pa)
      : 0;
  let age: number | undefined;
  let dobIso: string | undefined;

  const attrs: Record<string, number> = {};

  for (const f of fields) {
    const normName = normalizeSearch(f.name);
    const normPath = normalizeSearch(f.path);

    if (f.semanticType === "ability200" && !isRecommendedCaField(f)) {
      const parsed = parseInt(f.value, 10);
      if (Number.isFinite(parsed)) {
        if (POTENTIAL_NAME_RX.test(normName)) {
          if (pa === 0) pa = parsed;
        } else if (ca === 0 && parsed > 0) {
          ca = parsed;
        }
      }
      continue;
    }

    if (age === undefined && AGE_NAME_RX.test(normName)) {
      const parsed = parseInt(f.value, 10);
      if (Number.isFinite(parsed) && parsed >= 14 && parsed <= 65) {
        age = parsed;
      }
      continue;
    }

    if (
      dobIso === undefined &&
      (f.kind === "date" || f.semanticType === "date") &&
      DOB_NAME_RX.test(normName) &&
      isValidIsoDate(f.value)
    ) {
      dobIso = f.value.trim();
      continue;
    }

    if (isCorePlayerAttr20(f) && !HIDDEN_PATH_RX.test(normPath)) {
      const parsed = Math.round(Number(f.value));
      if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 20) {
        const key = (f.name ?? "").trim();
        if (key) {
          attrs[key] = parsed;
        }
      }
    }
  }

  if (age === undefined && dobIso) {
    const computed = calcAgeFromIsoDate(dobIso, normalizedDate);
    if (computed !== null && computed >= 14 && computed <= 65) {
      age = computed;
    }
  }

  const safeGuid = Number.isFinite(saveGuid) ? saveGuid : 0;

  return {
    id: `${safeGuid}::${entity.uid}::${normalizedDate}`,
    saveGuid: safeGuid,
    uid: entity.uid,
    refKey: entity.refKey,
    name: entity.name,
    gameDate: normalizedDate,
    capturedAt: Date.now(),
    ca,
    pa,
    ...(age !== undefined ? { age } : {}),
    attrs,
  };
}

/**
 * Purely upserts a development snapshot:
 * - Deduplicates on `(saveGuid, uid, gameDate)`
 * - Caps 60 chronological snapshots per player
 * - Caps 200 distinct players per save (evicting least-recently-updated players)
 */
export function upsertDevSnapshot(
  existing: DevSnapshot[],
  next: DevSnapshot
): DevSnapshot[] {
  const list = Array.isArray(existing) ? existing : [];
  const otherSaves: DevSnapshot[] = [];
  const byPlayer = new Map<number, DevSnapshot[]>();

  for (const snap of list) {
    if (!snap) continue;
    if (snap.saveGuid !== next.saveGuid) {
      otherSaves.push(snap);
      continue;
    }
    const arr = byPlayer.get(snap.uid);
    if (arr) {
      arr.push(snap);
    } else {
      byPlayer.set(snap.uid, [snap]);
    }
  }

  const targetDate = (next.gameDate ?? "").trim();
  const currentPlayerSnaps = (byPlayer.get(next.uid) ?? []).filter(
    (s) => (s.gameDate ?? "").trim() !== targetDate
  );
  currentPlayerSnaps.push({
    ...next,
    gameDate: targetDate,
    attrs: { ...(next.attrs ?? {}) },
  });
  currentPlayerSnaps.sort(compareChronological);
  byPlayer.set(
    next.uid,
    currentPlayerSnaps.length > MAX_SNAPSHOTS_PER_PLAYER
      ? currentPlayerSnaps.slice(-MAX_SNAPSHOTS_PER_PLAYER)
      : currentPlayerSnaps
  );

  // Enforce per-player snapshot cap across all players in this save
  for (const [uid, snaps] of byPlayer.entries()) {
    if (uid === next.uid) continue;
    if (snaps.length > MAX_SNAPSHOTS_PER_PLAYER) {
      const sorted = [...snaps].sort(compareChronological);
      byPlayer.set(uid, sorted.slice(-MAX_SNAPSHOTS_PER_PLAYER));
    }
  }

  // Enforce per-save distinct player cap (always retain next.uid)
  if (byPlayer.size > MAX_PLAYERS_PER_SAVE) {
    const playerRecency = Array.from(byPlayer.entries())
      .filter(([uid]) => uid !== next.uid)
      .map(([uid, snaps]) => ({
        uid,
        latestCapturedAt: snaps.reduce(
          (max, s) => Math.max(max, s.capturedAt ?? 0),
          0
        ),
      }))
      .sort((a, b) => b.latestCapturedAt - a.latestCapturedAt);

    const keepUids = new Set<number>([next.uid]);
    for (const item of playerRecency.slice(0, MAX_PLAYERS_PER_SAVE - 1)) {
      keepUids.add(item.uid);
    }
    for (const uid of Array.from(byPlayer.keys())) {
      if (!keepUids.has(uid)) {
        byPlayer.delete(uid);
      }
    }
  }

  const sameSaveFlattened: DevSnapshot[] = [];
  for (const snaps of byPlayer.values()) {
    sameSaveFlattened.push(...snaps);
  }

  return [...otherSaves, ...sameSaveFlattened];
}

/**
 * Filters and sorts all snapshots for a single player within a save chronologically.
 */
export function getPlayerDevSnapshots(
  snapshots: DevSnapshot[],
  saveGuid: number,
  uid: number
): DevSnapshot[] {
  if (!Array.isArray(snapshots)) return [];
  return snapshots
    .filter((s) => s && s.saveGuid === saveGuid && s.uid === uid)
    .sort(compareChronological);
}

/**
 * Computes exact CA, PA, and per-attribute growth/decline between two snapshots.
 */
export function computeDevDiff(
  earlier: DevSnapshot,
  later: DevSnapshot
): DevDiffResult {
  const caDelta = (later?.ca ?? 0) - (earlier?.ca ?? 0);
  const earlyPa = earlier?.pa ?? 0;
  const latePa = later?.pa ?? 0;
  const paDelta =
    earlyPa < 0 || latePa < 0
      ? earlyPa === latePa
        ? 0
        : effectivePotential(latePa) - effectivePotential(earlyPa)
      : latePa - earlyPa;

  const improved: DevAttrDelta[] = [];
  const declined: DevAttrDelta[] = [];
  let unchangedCount = 0;
  let netAttrGain = 0;

  const earlyAttrs = earlier?.attrs ?? {};
  const lateAttrs = later?.attrs ?? {};

  for (const [name, fromVal] of Object.entries(earlyAttrs)) {
    if (!Object.prototype.hasOwnProperty.call(lateAttrs, name)) continue;
    const toVal = lateAttrs[name];
    if (!Number.isFinite(fromVal) || !Number.isFinite(toVal)) continue;

    const delta = toVal - fromVal;
    if (delta > 0) {
      improved.push({ name, from: fromVal, to: toVal, delta });
      netAttrGain += delta;
    } else if (delta < 0) {
      declined.push({ name, from: fromVal, to: toVal, delta });
      netAttrGain += delta;
    } else {
      unchangedCount += 1;
    }
  }

  improved.sort((a, b) => {
    if (b.delta !== a.delta) return b.delta - a.delta;
    return a.name.localeCompare(b.name);
  });

  declined.sort((a, b) => {
    if (a.delta !== b.delta) return a.delta - b.delta;
    return a.name.localeCompare(b.name);
  });

  return {
    caDelta,
    paDelta,
    improved,
    declined,
    unchangedCount,
    netAttrGain,
  };
}

/**
 * Builds chart-ready chronological development timeline points with Tech/Mental/Physical/Overall averages.
 */
export function buildDevTimeline(
  snapshots: DevSnapshot[]
): DevTimelinePoint[] {
  if (!Array.isArray(snapshots) || snapshots.length === 0) return [];

  const sorted = [...snapshots].sort(compareChronological);

  return sorted.map((snap) => {
    let techSum = 0;
    let techCount = 0;
    let mentalSum = 0;
    let mentalCount = 0;
    let physSum = 0;
    let physCount = 0;
    let allSum = 0;
    let allCount = 0;

    for (const [name, val] of Object.entries(snap.attrs ?? {})) {
      if (typeof val !== "number" || !Number.isFinite(val)) continue;
      allSum += val;
      allCount += 1;

      const bucket = classifyAttrBucket(name);
      if (bucket === "phys") {
        physSum += val;
        physCount += 1;
      } else if (bucket === "mental") {
        mentalSum += val;
        mentalCount += 1;
      } else {
        techSum += val;
        techCount += 1;
      }
    }

    return {
      gameDate: snap.gameDate,
      label: formatTimelineLabel(snap.gameDate),
      ca: snap.ca ?? 0,
      pa: snap.pa ?? 0,
      techAvg: techCount > 0 ? round1(techSum / techCount) : 0,
      mentalAvg: mentalCount > 0 ? round1(mentalSum / mentalCount) : 0,
      physAvg: physCount > 0 ? round1(physSum / physCount) : 0,
      overallAvg: allCount > 0 ? round1(allSum / allCount) : 0,
    };
  });
}
