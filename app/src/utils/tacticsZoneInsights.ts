import type { TacticsGridCell } from "../types";
import { TACTICAL_ROLES, type RoleId, type SlotAssignment } from "./tacticalFit";

export type TacticsPhase = "ip" | "oop";
export type ZoneSeverity = "major" | "minor" | "clear" | "unknown";
export type DualPhaseStatus =
  | "chronic"
  | "transition_risk"
  | "attack_gap"
  | "balanced"
  | "unknown";

export const ZONE_LANES = [
  "Biên trái",
  "Nách trái",
  "Trung lộ",
  "Nách phải",
  "Biên phải",
] as const;

export const ZONE_DEPTHS = [
  "Trước cầu môn nhà",
  "Tuyến phòng ngự",
  "Giữa sân phần nhà",
  "Giữa sân đối phương",
  "Tuyến tấn công",
  "Vòng cấm đối phương",
] as const;

export function tacticsZoneKey(cell: Pick<TacticsGridCell, "col" | "row">): string {
  return `${cell.col}:${cell.row}`;
}

export function isValidZoneCell(cell: Pick<TacticsGridCell, "col" | "row">): boolean {
  return (
    Number.isInteger(cell.col) &&
    cell.col >= 0 &&
    cell.col < ZONE_DEPTHS.length &&
    Number.isInteger(cell.row) &&
    cell.row >= 0 &&
    cell.row < ZONE_LANES.length
  );
}

export function tacticsZoneName(cell: Pick<TacticsGridCell, "col" | "row">): string {
  const depth = ZONE_DEPTHS[cell.col] ?? `Tuyến ${cell.col + 1}`;
  const lane = ZONE_LANES[cell.row] ?? `Hành lang ${cell.row + 1}`;
  return `${depth} · ${lane}`;
}

export function getZoneSeverity(rating: number): ZoneSeverity {
  if (!Number.isInteger(rating) || rating < 1 || rating > 6) return "unknown";
  if (rating <= 2) return "major";
  if (rating === 3) return "minor";
  return "clear";
}

export function getZoneRatingLabel(rating: number): string {
  if (!Number.isInteger(rating) || rating < 1 || rating > 6) return "Chưa đánh giá";
  if (rating <= 2) return "Vấn đề lớn";
  if (rating === 3) return "Vấn đề nhỏ";
  if (rating === 4) return "Ổn";
  if (rating === 5) return "Tốt";
  return "Rất tốt";
}

/** Pitch percentage coordinates (0..100) for the center of a 5x6 TacticsGrid cell (aligned to 100×126 SVG touchlines). */
export function getZonePitchCenter(col: number, row: number): { x: number; y: number } {
  const x = 2.5 + ((row + 0.5) / ZONE_LANES.length) * 95;
  const y = 2.778 + ((ZONE_DEPTHS.length - 1 - col + 0.5) / ZONE_DEPTHS.length) * 94.444;
  return { x, y };
}

function ratingToHealthWeight(rating: number): number | null {
  switch (rating) {
    case 1:
      return 10;
    case 2:
      return 25;
    case 3:
      return 58;
    case 4:
      return 84;
    case 5:
      return 95;
    case 6:
      return 100;
    default:
      return null;
  }
}

export interface ZoneBandStat {
  label: string;
  pct: number;
  majorCount: number;
  minorCount: number;
  evaluated: number;
}

export interface ZoneHealthSummary {
  total: number;
  evaluated: number;
  majorCount: number;
  minorCount: number;
  clearCount: number;
  strongCount: number;
  unknownCount: number;
  healthPct: number;
  flanks: {
    left: ZoneBandStat;
    center: ZoneBandStat;
    right: ZoneBandStat;
  };
  lines: {
    defense: ZoneBandStat;
    midfield: ZoneBandStat;
    attack: ZoneBandStat;
  };
  lopsidedNote: string | null;
}

function computeBandStat(label: string, subset: readonly TacticsGridCell[]): ZoneBandStat {
  let sum = 0;
  let evaluated = 0;
  let majorCount = 0;
  let minorCount = 0;
  for (const cell of subset) {
    const w = ratingToHealthWeight(cell.rating);
    if (w !== null) {
      sum += w;
      evaluated += 1;
    }
    const sev = getZoneSeverity(cell.rating);
    if (sev === "major") majorCount += 1;
    else if (sev === "minor") minorCount += 1;
  }
  return {
    label,
    pct: evaluated > 0 ? Math.round(sum / evaluated) : 0,
    majorCount,
    minorCount,
    evaluated,
  };
}

export function computeZoneHealth(cells: readonly TacticsGridCell[]): ZoneHealthSummary {
  let sum = 0;
  let evaluated = 0;
  let majorCount = 0;
  let minorCount = 0;
  let clearCount = 0;
  let strongCount = 0;
  let unknownCount = 0;

  for (const cell of cells) {
    const w = ratingToHealthWeight(cell.rating);
    if (w !== null) {
      sum += w;
      evaluated += 1;
    }
    const sev = getZoneSeverity(cell.rating);
    if (sev === "major") majorCount += 1;
    else if (sev === "minor") minorCount += 1;
    else if (sev === "clear") {
      clearCount += 1;
      if (cell.rating >= 5) strongCount += 1;
    } else {
      unknownCount += 1;
    }
  }

  const left = computeBandStat("Cánh trái", cells.filter((c) => c.row <= 1));
  const center = computeBandStat("Trung lộ", cells.filter((c) => c.row === 2));
  const right = computeBandStat("Cánh phải", cells.filter((c) => c.row >= 3));

  const defense = computeBandStat("Phòng ngự", cells.filter((c) => c.col <= 1));
  const midfield = computeBandStat("Tuyến giữa", cells.filter((c) => c.col === 2 || c.col === 3));
  const attack = computeBandStat("Tấn công", cells.filter((c) => c.col >= 4));

  let lopsidedNote: string | null = null;
  if (left.evaluated > 0 && right.evaluated > 0) {
    const diff = left.pct - right.pct;
    const leftIssues = left.majorCount + left.minorCount;
    const rightIssues = right.majorCount + right.minorCount;
    if (diff <= -12 || leftIssues - rightIssues >= 2) {
      lopsidedNote = `Cánh trái đang mỏng hơn cánh phải (${left.pct}% vs ${right.pct}%).`;
    } else if (diff >= 12 || rightIssues - leftIssues >= 2) {
      lopsidedNote = `Cánh phải đang mỏng hơn cánh trái (${right.pct}% vs ${left.pct}%).`;
    }
  }

  return {
    total: cells.length,
    evaluated,
    majorCount,
    minorCount,
    clearCount,
    strongCount,
    unknownCount,
    healthPct: evaluated > 0 ? Math.round(sum / evaluated) : 0,
    flanks: { left, center, right },
    lines: { defense, midfield, attack },
    lopsidedNote,
  };
}

export interface DualPhaseZoneItem {
  key: string;
  col: number;
  row: number;
  ip?: TacticsGridCell;
  oop?: TacticsGridCell;
  status: DualPhaseStatus;
  /** Higher means more urgent to address. */
  priority: number;
}

export interface DualPhaseComparison {
  byKey: Map<string, DualPhaseZoneItem>;
  chronic: DualPhaseZoneItem[];
  transitionRisks: DualPhaseZoneItem[];
  attackGaps: DualPhaseZoneItem[];
}

export function comparePhaseZones(
  ipCells: readonly TacticsGridCell[],
  oopCells: readonly TacticsGridCell[]
): DualPhaseComparison {
  const ipMap = new Map(ipCells.map((c) => [tacticsZoneKey(c), c]));
  const oopMap = new Map(oopCells.map((c) => [tacticsZoneKey(c), c]));
  const allKeys = new Set([...ipMap.keys(), ...oopMap.keys()]);

  const byKey = new Map<string, DualPhaseZoneItem>();
  const chronic: DualPhaseZoneItem[] = [];
  const transitionRisks: DualPhaseZoneItem[] = [];
  const attackGaps: DualPhaseZoneItem[] = [];

  for (const key of allKeys) {
    const ip = ipMap.get(key);
    const oop = oopMap.get(key);
    const ref = ip ?? oop;
    if (!ref) continue;
    const ipSev = ip ? getZoneSeverity(ip.rating) : "unknown";
    const oopSev = oop ? getZoneSeverity(oop.rating) : "unknown";
    const ipWeak = ipSev === "major" || ipSev === "minor";
    const oopWeak = oopSev === "major" || oopSev === "minor";

    let status: DualPhaseStatus = "unknown";
    let priority = 0;

    if (ipSev === "unknown" || oopSev === "unknown") {
      status = "unknown";
    } else if (ipWeak && oopWeak) {
      status = "chronic";
      priority =
        (ipSev === "major" ? 30 : 15) +
        (oopSev === "major" ? 30 : 15) +
        (6 - Math.min(ip!.rating, oop!.rating));
    } else if (!ipWeak && oopWeak) {
      status = "transition_risk";
      priority = (oopSev === "major" ? 25 : 12) + (ip!.rating - oop!.rating);
    } else if (ipWeak && !oopWeak) {
      status = "attack_gap";
      priority = (ipSev === "major" ? 20 : 10) + (oop!.rating - ip!.rating);
    } else {
      status = "balanced";
    }

    const item: DualPhaseZoneItem = {
      key,
      col: ref.col,
      row: ref.row,
      ip,
      oop,
      status,
      priority,
    };
    byKey.set(key, item);
    if (status === "chronic") chronic.push(item);
    else if (status === "transition_risk") transitionRisks.push(item);
    else if (status === "attack_gap") attackGaps.push(item);
  }

  const byUrgency = (a: DualPhaseZoneItem, b: DualPhaseZoneItem) =>
    b.priority - a.priority || b.col - a.col || a.row - b.row;

  chronic.sort(byUrgency);
  transitionRisks.sort(byUrgency);
  attackGaps.sort(byUrgency);

  return { byKey, chronic, transitionRisks, attackGaps };
}

export interface PlayerZoneWorkload {
  uid: number;
  name: string;
  zoneKeys: string[];
  zoneCount: number;
  weakZoneCount: number;
  majorZoneCount: number;
  avgScore: number | null;
  overloaded: boolean;
}

export function computePlayerZoneWorkload(
  cells: readonly TacticsGridCell[]
): PlayerZoneWorkload[] {
  const map = new Map<
    string,
    {
      uid: number;
      name: string;
      zoneSet: Set<string>;
      weakSet: Set<string>;
      majorSet: Set<string>;
      scoreSum: number;
      scoreCount: number;
    }
  >();

  for (const cell of cells) {
    const zKey = tacticsZoneKey(cell);
    const sev = getZoneSeverity(cell.rating);
    const isWeak = sev === "major" || sev === "minor";
    for (const p of cell.players) {
      const trimmed = p.name.trim();
      if (!trimmed && p.uid <= 0) continue;
      const pKey = p.uid > 0 ? `u:${p.uid}` : `n:${trimmed.toLowerCase()}`;
      let entry = map.get(pKey);
      if (!entry) {
        entry = {
          uid: p.uid,
          name: trimmed || `UID #${p.uid}`,
          zoneSet: new Set(),
          weakSet: new Set(),
          majorSet: new Set(),
          scoreSum: 0,
          scoreCount: 0,
        };
        map.set(pKey, entry);
      }
      entry.zoneSet.add(zKey);
      if (isWeak) entry.weakSet.add(zKey);
      if (sev === "major") entry.majorSet.add(zKey);
      if (typeof p.score === "number" && Number.isFinite(p.score)) {
        entry.scoreSum += p.score;
        entry.scoreCount += 1;
      }
    }
  }

  return Array.from(map.values())
    .map((e) => {
      const zoneKeys = Array.from(e.zoneSet);
      const zoneCount = zoneKeys.length;
      const weakZoneCount = e.weakSet.size;
      const majorZoneCount = e.majorSet.size;
      return {
        uid: e.uid,
        name: e.name,
        zoneKeys,
        zoneCount,
        weakZoneCount,
        majorZoneCount,
        avgScore: e.scoreCount > 0 ? e.scoreSum / e.scoreCount : null,
        overloaded: zoneCount >= 6 || majorZoneCount >= 2,
      };
    })
    .sort(
      (a, b) =>
        b.majorZoneCount - a.majorZoneCount ||
        b.weakZoneCount - a.weakZoneCount ||
        b.zoneCount - a.zoneCount ||
        a.name.localeCompare(b.name, "vi")
    );
}

export interface ZoneSnapshotCellDiff {
  key: string;
  ratingDelta: number;
  scoreDelta: number | null;
  status: "improved" | "regressed" | "unchanged";
  prevRating: number;
  nextRating: number;
}

export interface ZoneSnapshotDiff {
  byKey: Map<string, ZoneSnapshotCellDiff>;
  improvedCount: number;
  regressedCount: number;
  unchangedCount: number;
  netDelta: number;
}

export function diffZoneSnapshots(
  baselineCells: readonly TacticsGridCell[],
  currentCells: readonly TacticsGridCell[]
): ZoneSnapshotDiff {
  const baseMap = new Map(baselineCells.map((c) => [tacticsZoneKey(c), c]));
  const byKey = new Map<string, ZoneSnapshotCellDiff>();
  let improvedCount = 0;
  let regressedCount = 0;
  let unchangedCount = 0;
  let netDelta = 0;

  for (const cur of currentCells) {
    const key = tacticsZoneKey(cur);
    const prev = baseMap.get(key);
    if (!prev) continue;
    const prevValid = getZoneSeverity(prev.rating) !== "unknown";
    const curValid = getZoneSeverity(cur.rating) !== "unknown";
    const ratingDelta = prevValid && curValid ? cur.rating - prev.rating : 0;
    const scoreDelta =
      typeof cur.score === "number" &&
      Number.isFinite(cur.score) &&
      typeof prev.score === "number" &&
      Number.isFinite(prev.score)
        ? cur.score - prev.score
        : null;

    const status =
      ratingDelta > 0 ? "improved" : ratingDelta < 0 ? "regressed" : "unchanged";
    if (status === "improved") improvedCount += 1;
    else if (status === "regressed") regressedCount += 1;
    else unchangedCount += 1;
    netDelta += ratingDelta;

    byKey.set(key, {
      key,
      ratingDelta,
      scoreDelta,
      status,
      prevRating: prev.rating,
      nextRating: cur.rating,
    });
  }

  return {
    byKey,
    improvedCount,
    regressedCount,
    unchangedCount,
    netDelta,
  };
}

export interface ZonePatchSuggestion {
  slotId: string;
  slotCode: string;
  slotLabelVi: string;
  starterName: string | null;
  starterRefKey: string | null;
  currentRoleId: RoleId;
  suggestedRoleId: RoleId | null;
  suggestedRoleCode: string | null;
  suggestedRoleNameVi: string | null;
  reasonVi: string;
}

function pickPreferredRole(
  allowed: readonly RoleId[],
  current: RoleId,
  preferredOrder: readonly RoleId[]
): RoleId | null {
  for (const candidate of preferredOrder) {
    if (candidate !== current && allowed.includes(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Maps a weak TacticsGrid cell to the nearest formation slots and concrete role experiments
 * so the manager can act immediately on FM27's zone analysis.
 */
export function suggestZoneFixes(
  cell: TacticsGridCell,
  phase: TacticsPhase,
  slots: readonly SlotAssignment[]
): ZonePatchSuggestion[] {
  if (slots.length === 0) return [];
  const center = getZonePitchCenter(cell.col, cell.row);
  const isWide = cell.row === 0 || cell.row === 4;
  const isHalfSpace = cell.row === 1 || cell.row === 3;
  const isDeep = cell.col <= 1;
  const isMid = cell.col === 2 || cell.col === 3;
  const isHigh = cell.col >= 4;

  const zoneUids = new Set(
    cell.players.map((p) => p.uid).filter((u) => typeof u === "number" && u > 0)
  );
  const isLeftFlank = cell.row <= 1;
  const isRightFlank = cell.row >= 3;

  // Exclude GK unless the zone is literally right in front of own goal (col 0, row 2),
  // avoid opposite-flank slots for wide/half-space zones, weight horizontal corridor strongly,
  // and prioritize starters who actually cover this zone in FM27.
  const candidates = slots
    .filter((s) => {
      if (s.slot.canonicalPos === "GK" && !(cell.col === 0 && cell.row === 2)) {
        return false;
      }
      if (isLeftFlank && s.slot.x > 62) return false;
      if (isRightFlank && s.slot.x < 38) return false;
      return true;
    })
    .map((s) => {
      const dx = (s.slot.x - center.x) * 1.45;
      const dy = s.slot.y - center.y;
      const coversZone =
        s.starter?.player.uid && zoneUids.has(s.starter.player.uid);
      const dist = Math.hypot(dx, dy) - (coversZone ? 14 : 0);
      return { assignment: s, dist };
    })
    .sort((a, b) => a.dist - b.dist)
    .slice(0, 2);

  return candidates.map(({ assignment }) => {
    const allowed = assignment.slot.allowedRoles;
    const current = assignment.roleId;
    let preferred: RoleId[] = [];
    let reasonVi = "";

    if (phase === "oop") {
      if (isWide && (isDeep || isMid)) {
        preferred = ["FB", "IFB", "WB", "WCB", "W", "WM", "WCM"];
        reasonVi = "Gia cố bọc biên và thu hẹp khoảng trống khi mất bóng.";
      } else if (isDeep || isMid) {
        preferred = ["HB", "DM", "CB", "NNCB", "IFB", "BBM", "CM", "FB"];
        reasonVi = "Giữ trục phòng ngự chặt hơn, tránh bị xuyên phá khi chuyển trạng thái.";
      } else {
        preferred = ["CHF", "CF", "BBM", "W", "IW", "WF"];
        reasonVi = "Tăng cường áp sát tuyến đầu để khóa hướng lên bóng đối thủ.";
      }
    } else {
      // In possession
      if (isWide && isHigh) {
        preferred = ["W", "WF", "AWB", "WB", "IW", "CHM"];
        reasonVi = "Mở rộng biên ở 1/3 cuối sân để kéo giãn hàng thủ đối phương.";
      } else if (isWide) {
        preferred = ["WB", "AWB", "W", "WM", "OCB", "WCB", "WCM"];
        reasonVi = "Tạo thêm điểm nhận bóng dọc biên khi triển khai bóng.";
      } else if (isHalfSpace && isHigh) {
        preferred = ["IF", "IW", "CHM", "SS", "AP", "FR"];
        reasonVi = "Khai thác nách trung lộ và đánh vào khoảng trống giữa trung vệ – hậu vệ biên.";
      } else if (isHalfSpace) {
        preferred = ["IWB", "PWB", "CHM", "MP", "DLP", "AP", "BBP", "BBM"];
        reasonVi = "Bổ sung người nhận bóng ở hành lang trong để thoát pressing.";
      } else if (isHigh) {
        preferred = ["CF", "P", "CHF", "SS", "DLF", "F9", "AP"];
        reasonVi = "Tăng hiện diện trong khu vực dứt điểm trung lộ.";
      } else {
        preferred = ["DLP", "BPCB", "ACB", "DM", "IWB", "MP", "CM", "BPGK"];
        reasonVi = "Tăng thêm phương án luân chuyển bóng ở trục giữa.";
      }
    }

    const suggestedRoleId = pickPreferredRole(allowed, current, preferred);
    const roleDef = suggestedRoleId ? TACTICAL_ROLES[suggestedRoleId] : null;

    return {
      slotId: assignment.slot.id,
      slotCode: assignment.slot.code,
      slotLabelVi: assignment.slot.labelVi,
      starterName: assignment.starter?.player.name ?? null,
      starterRefKey: assignment.starter?.player.refKey ?? null,
      currentRoleId: current,
      suggestedRoleId,
      suggestedRoleCode: roleDef?.code ?? null,
      suggestedRoleNameVi: roleDef?.nameVi ?? null,
      reasonVi,
    };
  });
}
