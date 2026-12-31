import type { FieldItem } from "../types";
import {
  FM27_IP_ROLE_BY_ID,
  FM27_IP_ROLES_BY_POSITION,
  FM27_OOP_ROLE_BY_ID,
  FM27_OOP_ROLES_BY_POSITION,
  matchNormalizedAttrName,
  type AttrKey,
  type EditorPositionCode,
  type Fm27IpRoleId,
  type Fm27OopRoleId,
  type RolePhase,
} from "./fm27Roles";
import { normalizeSearch } from "./text";

// ============================================================================
// FM27 Position & Role Attribute Highlighting + Batch Delta Helpers
// Backed 100% by the verified 40 In-Possession + 39 Out-of-Possession FM27 catalog.
// ============================================================================

export type { EditorPositionCode, RolePhase };

export type AttrHighlightTier = "key" | "preferable";

export interface EditorRoleProfile {
  id: string;
  code: string;
  position: EditorPositionCode;
  phase: RolePhase;
  fm27RoleId?: Fm27IpRoleId | Fm27OopRoleId;
  nameVi: string;
  nameEn: string;
  keyAttrs: readonly AttrKey[];
  preferredAttrs: readonly AttrKey[];
}

export interface EditorPositionMeta {
  code: EditorPositionCode;
  shortLabel: string;
  fmLabel: string;
  nameVi: string;
}

export interface PlayerPositionRating {
  code: EditorPositionCode;
  rating: number;
  tier: "natural" | "accomplished" | "competent";
}

export interface RoleHighlightFit {
  score: number;
  keyAvg: number;
  prefAvg: number;
  matchedKey: number;
  matchedPref: number;
}

export interface RankedRoleOption {
  profile: EditorRoleProfile;
  fit: RoleHighlightFit;
  isOverview: boolean;
  isBestMatch: boolean;
}

export const EDITOR_POSITIONS: readonly EditorPositionMeta[] = [
  { code: "GK", shortLabel: "GK", fmLabel: "GK", nameVi: "Thủ môn" },
  { code: "CB", shortLabel: "CB", fmLabel: "DC", nameVi: "Trung vệ" },
  { code: "FB", shortLabel: "FB", fmLabel: "DL/DR", nameVi: "Hậu vệ biên" },
  { code: "WB", shortLabel: "WB", fmLabel: "WBL/WBR", nameVi: "Hậu vệ cánh" },
  { code: "DM", shortLabel: "DM", fmLabel: "DM", nameVi: "Tiền vệ phòng ngự" },
  { code: "CM", shortLabel: "CM", fmLabel: "MC", nameVi: "Tiền vệ trung tâm" },
  { code: "WM", shortLabel: "WM", fmLabel: "ML/MR", nameVi: "Tiền vệ cánh" },
  { code: "CAM", shortLabel: "CAM", fmLabel: "AMC", nameVi: "Tiền vệ tấn công" },
  { code: "W", shortLabel: "W", fmLabel: "AML/AMR", nameVi: "Tiền đạo cánh" },
  { code: "ST", shortLabel: "ST", fmLabel: "ST", nameVi: "Tiền đạo" },
];

// Position Overview profiles (used as fallback & "Tổng quan vị trí" option per position)
const POSITION_OVERVIEW_SEEDS: Readonly<
  Record<
    EditorPositionCode,
    {
      code: string;
      nameVi: string;
      nameEn: string;
      keyAttrs: readonly AttrKey[];
      preferredAttrs: readonly AttrKey[];
    }
  >
> = {
  GK: {
    code: "GK+",
    nameVi: "Tổng quan Thủ môn",
    nameEn: "Goalkeeper Overview",
    keyAttrs: [
      "reflexes",
      "handling",
      "aerialReach",
      "commandOfArea",
      "oneOnOnes",
      "positioning",
      "concentration",
      "agility",
    ],
    preferredAttrs: [
      "kicking",
      "throwing",
      "communication",
      "anticipation",
      "composure",
      "decisions",
      "rushingOut",
      "passing",
    ],
  },
  CB: {
    code: "CB+",
    nameVi: "Tổng quan Trung vệ",
    nameEn: "Centre-Back Overview",
    keyAttrs: [
      "heading",
      "marking",
      "tackling",
      "positioning",
      "concentration",
      "jumpingReach",
      "strength",
    ],
    preferredAttrs: [
      "passing",
      "aggression",
      "anticipation",
      "bravery",
      "composure",
      "decisions",
      "pace",
      "acceleration",
    ],
  },
  FB: {
    code: "FB+",
    nameVi: "Tổng quan Hậu vệ biên",
    nameEn: "Full-Back Overview",
    keyAttrs: [
      "marking",
      "tackling",
      "crossing",
      "positioning",
      "anticipation",
      "concentration",
      "teamwork",
      "stamina",
    ],
    preferredAttrs: [
      "dribbling",
      "passing",
      "decisions",
      "workRate",
      "acceleration",
      "pace",
      "offTheBall",
    ],
  },
  WB: {
    code: "WB+",
    nameVi: "Tổng quan Hậu vệ cánh",
    nameEn: "Wing-Back Overview",
    keyAttrs: [
      "crossing",
      "dribbling",
      "tackling",
      "marking",
      "offTheBall",
      "workRate",
      "teamwork",
      "pace",
      "acceleration",
      "stamina",
    ],
    preferredAttrs: [
      "firstTouch",
      "passing",
      "technique",
      "anticipation",
      "decisions",
      "positioning",
      "agility",
      "balance",
    ],
  },
  DM: {
    code: "DM+",
    nameVi: "Tổng quan Tiền vệ phòng ngự",
    nameEn: "Defensive Midfielder Overview",
    keyAttrs: [
      "tackling",
      "marking",
      "passing",
      "positioning",
      "anticipation",
      "concentration",
      "decisions",
      "teamwork",
    ],
    preferredAttrs: [
      "firstTouch",
      "composure",
      "workRate",
      "aggression",
      "vision",
      "stamina",
      "strength",
    ],
  },
  CM: {
    code: "CM+",
    nameVi: "Tổng quan Tiền vệ trung tâm",
    nameEn: "Central Midfielder Overview",
    keyAttrs: [
      "firstTouch",
      "passing",
      "technique",
      "decisions",
      "teamwork",
      "workRate",
      "stamina",
    ],
    preferredAttrs: [
      "tackling",
      "anticipation",
      "composure",
      "offTheBall",
      "positioning",
      "vision",
      "balance",
    ],
  },
  WM: {
    code: "WM+",
    nameVi: "Tổng quan Tiền vệ cánh",
    nameEn: "Wide Midfielder Overview",
    keyAttrs: [
      "crossing",
      "dribbling",
      "passing",
      "technique",
      "teamwork",
      "workRate",
      "stamina",
    ],
    preferredAttrs: [
      "firstTouch",
      "tackling",
      "anticipation",
      "decisions",
      "offTheBall",
      "acceleration",
      "pace",
    ],
  },
  CAM: {
    code: "CAM+",
    nameVi: "Tổng quan Tiền vệ tấn công",
    nameEn: "Attacking Midfielder Overview",
    keyAttrs: [
      "firstTouch",
      "passing",
      "technique",
      "dribbling",
      "vision",
      "decisions",
      "composure",
      "offTheBall",
    ],
    preferredAttrs: [
      "finishing",
      "longShots",
      "flair",
      "anticipation",
      "teamwork",
      "agility",
      "acceleration",
    ],
  },
  W: {
    code: "W+",
    nameVi: "Tổng quan Tiền đạo cánh",
    nameEn: "Winger & Inside Forward Overview",
    keyAttrs: [
      "dribbling",
      "crossing",
      "firstTouch",
      "technique",
      "offTheBall",
      "acceleration",
      "pace",
      "agility",
    ],
    preferredAttrs: [
      "finishing",
      "passing",
      "flair",
      "composure",
      "anticipation",
      "balance",
      "stamina",
    ],
  },
  ST: {
    code: "ST+",
    nameVi: "Tổng quan Tiền đạo",
    nameEn: "Striker Overview",
    keyAttrs: [
      "finishing",
      "firstTouch",
      "dribbling",
      "composure",
      "offTheBall",
      "anticipation",
      "acceleration",
      "pace",
    ],
    preferredAttrs: [
      "heading",
      "technique",
      "passing",
      "decisions",
      "strength",
      "agility",
      "balance",
      "jumpingReach",
    ],
  },
};

function buildPhaseProfiles(phase: RolePhase): EditorRoleProfile[] {
  const out: EditorRoleProfile[] = [];
  for (const posMeta of EDITOR_POSITIONS) {
    const pos = posMeta.code;
    const posKey = pos.toLowerCase();
    const ov = POSITION_OVERVIEW_SEEDS[pos];
    out.push({
      id: phase === "ip" ? `${posKey}_overview` : `${posKey}_oop_overview`,
      code: ov.code,
      position: pos,
      phase,
      nameVi: ov.nameVi,
      nameEn: ov.nameEn,
      keyAttrs: ov.keyAttrs,
      preferredAttrs: ov.preferredAttrs,
    });

    if (phase === "ip") {
      for (const roleId of FM27_IP_ROLES_BY_POSITION[pos]) {
        const spec = FM27_IP_ROLE_BY_ID[roleId];
        out.push({
          id: `${posKey}_${spec.code.toLowerCase()}`,
          code: spec.code,
          position: pos,
          phase: "ip",
          fm27RoleId: spec.id,
          nameVi: spec.nameVi,
          nameEn: spec.nameEn,
          keyAttrs: spec.keyAttrs,
          preferredAttrs: spec.preferredAttrs,
        });
      }
    } else {
      for (const roleId of FM27_OOP_ROLES_BY_POSITION[pos]) {
        const spec = FM27_OOP_ROLE_BY_ID[roleId];
        out.push({
          id: `${posKey}_oop_${spec.code.toLowerCase()}`,
          code: spec.code,
          position: pos,
          phase: "oop",
          fm27RoleId: spec.id,
          nameVi: spec.nameVi,
          nameEn: spec.nameEn,
          keyAttrs: spec.keyAttrs,
          preferredAttrs: spec.preferredAttrs,
        });
      }
    }
  }
  return out;
}

/** Authentic FM27 In-Possession Role Highlight profiles (10 overviews + 49 position-role slots across all 40 IP roles). */
export const EDITOR_ROLE_PROFILES: readonly EditorRoleProfile[] =
  buildPhaseProfiles("ip");

/** Authentic FM27 Out-of-Possession Role Highlight profiles (10 overviews + 39 OOP roles). */
export const EDITOR_OOP_ROLE_PROFILES: readonly EditorRoleProfile[] =
  buildPhaseProfiles("oop");

const IP_ROLES_BY_POSITION_MAP: Record<EditorPositionCode, EditorRoleProfile[]> = {
  GK: [],
  CB: [],
  FB: [],
  WB: [],
  DM: [],
  CM: [],
  WM: [],
  CAM: [],
  W: [],
  ST: [],
};

const OOP_ROLES_BY_POSITION_MAP: Record<EditorPositionCode, EditorRoleProfile[]> = {
  GK: [],
  CB: [],
  FB: [],
  WB: [],
  DM: [],
  CM: [],
  WM: [],
  CAM: [],
  W: [],
  ST: [],
};

const ROLE_BY_ID_MAP = new Map<string, EditorRoleProfile>();

for (const profile of EDITOR_ROLE_PROFILES) {
  IP_ROLES_BY_POSITION_MAP[profile.position].push(profile);
  ROLE_BY_ID_MAP.set(profile.id, profile);
}
for (const profile of EDITOR_OOP_ROLE_PROFILES) {
  OOP_ROLES_BY_POSITION_MAP[profile.position].push(profile);
  ROLE_BY_ID_MAP.set(profile.id, profile);
}

export function getRolesForPosition(
  pos: EditorPositionCode,
  phase: RolePhase = "ip"
): readonly EditorRoleProfile[] {
  const map = phase === "oop" ? OOP_ROLES_BY_POSITION_MAP : IP_ROLES_BY_POSITION_MAP;
  return map[pos] ?? [];
}

export function getRoleProfileById(
  roleId: string | null | undefined
): EditorRoleProfile | null {
  if (!roleId) return null;
  return ROLE_BY_ID_MAP.get(roleId) ?? null;
}

// ============================================================================
// Exact Live FM27 Vietnamese & English Attribute Name -> AttrKey Matcher
// Verified against all 47 live FM27 fields (Outfield 36 + Goalkeeper 11)
// ============================================================================

const EXCLUDE_ATTR_PATH_RX =
  /(vi tri|position|chi so an|hidden|vai tro|staff role|xu huong|tendenc|huan luyen|coaching|kien thuc|knowledge|y te|medical|tuyen trach|scouting)/i;

export function matchFieldToAttrKey(field: FieldItem): AttrKey | null {
  if (field.kind !== "number" && field.semanticType !== "attr20") return null;
  const normPath = normalizeSearch(field.path ?? "");
  if (EXCLUDE_ATTR_PATH_RX.test(normPath)) return null;
  const normName = normalizeSearch(field.name ?? "");
  return matchNormalizedAttrName(normName);
}

export function classifyFieldForRole(
  field: FieldItem,
  roleProfile: EditorRoleProfile | null
): AttrHighlightTier | null {
  if (!roleProfile) return null;
  const key = matchFieldToAttrKey(field);
  if (!key) return null;
  if (roleProfile.keyAttrs.includes(key)) return "key";
  if (roleProfile.preferredAttrs.includes(key)) return "preferable";
  return null;
}

// ============================================================================
// Live FM27 Player Position Auto-Detection (reads "Chỉ số > Vị trí" ratings)
// ============================================================================

const POSITION_PATH_MATCH_RX = /(vi tri|position)/i;

const POSITION_FIELD_MATCHERS: ReadonlyArray<[EditorPositionCode, RegExp]> = [
  ["GK", /^(goalkeeper|thu mon|gk)$/i],
  [
    "CB",
    /^(hau ve trung tam|trung ve|defender \(centre\)|defender centre|central defender|centre-back|center-back|dc|cb)$/i,
  ],
  [
    "FB",
    /^(hau ve trai|hau ve phai|defender \(left\)|defender \(right\)|defender left|defender right|full back|dl|dr|lb|rb)$/i,
  ],
  [
    "WB",
    /^(hau ve canh trai|hau ve canh phai|wing back \(left\)|wing back \(right\)|wing back left|wing back right|wbl|wbr|wb)$/i,
  ],
  ["DM", /^(dm|cdm|tien ve phong ngu|tien ve tru|defensive midfielder)$/i],
  [
    "CM",
    /^(tien ve trung tam|midfielder \(centre\)|midfielder centre|central midfielder|mc|cm)$/i,
  ],
  [
    "WM",
    /^(tien ve trai|tien ve phai|midfielder \(left\)|midfielder \(right\)|midfielder left|midfielder right|ml|mr|lm|rm)$/i,
  ],
  [
    "CAM",
    /^(tien ve tan cong trung tam|tien ve cong|attacking midfielder \(centre\)|attacking midfielder centre|attacking midfielder|amc|cam)$/i,
  ],
  [
    "W",
    /^(tien ve tan cong trai|tien ve tan cong phai|attacking midfielder \(left\)|attacking midfielder \(right\)|attacking midfielder left|attacking midfielder right|aml|amr|lw|rw)$/i,
  ],
  ["ST", /^(tien dao|striker|forward|st|stc)$/i],
];

export function detectPlayerNaturalPositions(
  fields: FieldItem[],
  getValue: (f: FieldItem) => string = (f) => f.value,
  isGk = false
): PlayerPositionRating[] {
  const bestByPos = new Map<EditorPositionCode, number>();

  for (const f of fields) {
    if (f.kind !== "number") continue;
    const normPath = normalizeSearch(f.path ?? "");
    if (!POSITION_PATH_MATCH_RX.test(normPath)) continue;
    const normName = normalizeSearch(f.name ?? "");
    if (
      !normName ||
      /^(chan trai|chan phai|left foot|right foot)$/i.test(normName)
    ) {
      continue;
    }

    const raw = parseFloat((getValue(f) ?? "").trim());
    if (!Number.isFinite(raw) || raw < 10) continue;
    const rating = Math.max(1, Math.min(20, Math.round(raw)));

    for (const [posCode, rx] of POSITION_FIELD_MATCHERS) {
      if (rx.test(normName)) {
        const prev = bestByPos.get(posCode) ?? 0;
        if (rating > prev) bestByPos.set(posCode, rating);
        break;
      }
    }
  }

  if (bestByPos.size === 0 && isGk) {
    bestByPos.set("GK", 20);
  }

  const results: PlayerPositionRating[] = [];
  for (const [code, rating] of bestByPos.entries()) {
    const tier: PlayerPositionRating["tier"] =
      rating >= 15 ? "natural" : rating >= 12 ? "accomplished" : "competent";
    results.push({ code, rating, tier });
  }

  results.sort((a, b) => b.rating - a.rating);
  return results;
}

// ============================================================================
// Live Role Suitability Calculation for Currently Edited Player Attributes
// ============================================================================

export function computeRoleHighlightFit(
  fields: FieldItem[],
  getValue: (f: FieldItem) => string,
  roleProfile: EditorRoleProfile
): RoleHighlightFit {
  const valueByKey = new Map<AttrKey, number>();

  for (const f of fields) {
    const key = matchFieldToAttrKey(f);
    if (!key) continue;
    const raw = parseFloat((getValue(f) ?? "").trim());
    if (!Number.isFinite(raw)) continue;
    const clamped = Math.max(1, Math.min(20, raw));
    if (!valueByKey.has(key)) {
      valueByKey.set(key, clamped);
    }
  }

  let keySum = 0;
  let matchedKey = 0;
  for (const attr of roleProfile.keyAttrs) {
    const v = valueByKey.get(attr);
    if (v !== undefined) {
      keySum += v;
      matchedKey++;
    }
  }

  let prefSum = 0;
  let matchedPref = 0;
  for (const attr of roleProfile.preferredAttrs) {
    const v = valueByKey.get(attr);
    if (v !== undefined) {
      prefSum += v;
      matchedPref++;
    }
  }

  const keyAvg =
    matchedKey > 0 ? Math.round((keySum / matchedKey) * 10) / 10 : 0;
  const prefAvg =
    matchedPref > 0 ? Math.round((prefSum / matchedPref) * 10) / 10 : 0;

  const weightedSum = keySum * 1.5 + prefSum * 1.0;
  const weightedDenom = matchedKey * 1.5 + matchedPref * 1.0;
  const score =
    weightedDenom > 0
      ? Math.round((weightedSum / weightedDenom / 20) * 100)
      : 0;

  return { score, keyAvg, prefAvg, matchedKey, matchedPref };
}

/**
 * Pick the best role profile inside a position & phase for the current player's attributes.
 * Falls back to the position's overview profile when attribute data is incomplete.
 */
export function pickBestRoleForPosition(
  pos: EditorPositionCode,
  fields: FieldItem[],
  getValue: (f: FieldItem) => string,
  phase: RolePhase = "ip"
): EditorRoleProfile {
  const roles = getRolesForPosition(pos, phase);
  const overview = roles[0];
  if (roles.length <= 1) return overview;

  let best = roles[1];
  let bestScore = -1;
  for (let i = 1; i < roles.length; i++) {
    const fit = computeRoleHighlightFit(fields, getValue, roles[i]);
    if (fit.matchedKey >= 3 && fit.score > bestScore) {
      bestScore = fit.score;
      best = roles[i];
    }
  }
  return bestScore >= 0 ? best : overview;
}

/**
 * Rank all roles within a position & phase by live suitability score (specific roles sorted highest->lowest,
 * with the #1 specific role flagged as `isBestMatch`, and the Overview profile cleanly separated at the end).
 */
export function rankRolesForPosition(
  pos: EditorPositionCode,
  fields: FieldItem[],
  getValue: (f: FieldItem) => string,
  phase: RolePhase = "ip"
): RankedRoleOption[] {
  const roles = getRolesForPosition(pos, phase);
  if (roles.length === 0) return [];

  const overviewProfile = roles[0];
  const specificEntries = roles.slice(1).map((profile) => ({
    profile,
    fit: computeRoleHighlightFit(fields, getValue, profile),
  }));

  specificEntries.sort((a, b) => {
    if (b.fit.score !== a.fit.score) return b.fit.score - a.fit.score;
    return b.fit.keyAvg - a.fit.keyAvg;
  });

  const bestId =
    specificEntries.length > 0 && specificEntries[0].fit.matchedKey >= 3
      ? specificEntries[0].profile.id
      : null;

  const ranked: RankedRoleOption[] = specificEntries.map((entry) => ({
    profile: entry.profile,
    fit: entry.fit,
    isOverview: false,
    isBestMatch: entry.profile.id === bestId,
  }));

  ranked.push({
    profile: overviewProfile,
    fit: computeRoleHighlightFit(fields, getValue, overviewProfile),
    isOverview: true,
    isBestMatch: false,
  });

  return ranked;
}

/**
 * Map a Hero Card Top Role label (from fieldMeta.estimateAttributeLoad) to the exact FM27 EditorRoleProfile.
 * Matches exact FM27 English/Vietnamese role names (IP first, then OOP), honoring `preferredPosition`
 * when a role exists at multiple positions (e.g. Advanced Playmaker at CM vs CAM, Winger at WM vs W).
 */
export function findRoleProfileForHeroLabel(
  label: string,
  preferredPosition?: EditorPositionCode | null
): EditorRoleProfile | null {
  const norm = normalizeSearch(label ?? "");
  if (!norm) return null;

  const pools: readonly EditorRoleProfile[][] = [
    EDITOR_ROLE_PROFILES as EditorRoleProfile[],
    EDITOR_OOP_ROLE_PROFILES as EditorRoleProfile[],
  ];

  for (const pool of pools) {
    const matches = pool.filter(
      (p) =>
        Boolean(p.fm27RoleId) &&
        (normalizeSearch(p.nameEn) === norm ||
          normalizeSearch(p.nameVi) === norm ||
          normalizeSearch(p.fm27RoleId ?? "") === norm)
    );
    if (matches.length > 0) {
      if (preferredPosition) {
        const byPos = matches.find((m) => m.position === preferredPosition);
        if (byPos) return byPos;
      }
      return matches[0];
    }
  }
  return null;
}

// ============================================================================
// Pure Batch Delta Helper (+1 / -1) for Columns, Buckets & Role Attributes
// ============================================================================

export function buildAttrDeltaChanges(
  fields: readonly FieldItem[],
  getValue: (f: FieldItem) => string,
  delta: number
): Array<{ field: FieldItem; value: string }> {
  if (!delta || !Number.isFinite(delta) || fields.length === 0) return [];
  const changes: Array<{ field: FieldItem; value: string }> = [];

  for (const field of fields) {
    if (field.isReadOnly) continue;
    const minVal = field.min ?? (field.semanticType === "attr20" ? 1 : 0);
    const maxVal = field.max ?? 20;
    const raw = parseInt((getValue(field) ?? "").trim(), 10);
    const current = Number.isNaN(raw) ? minVal : raw;
    const next = Math.max(minVal, Math.min(maxVal, current + delta));
    if (next !== current) {
      changes.push({ field, value: String(next) });
    }
  }
  return changes;
}

/**
 * Filter a column's attribute fields to keep only Key + Preferable attributes
 * for the active position/role profile when `hideIrrelevant` is enabled.
 * Automatically returns all fields when `hideIrrelevant` is false or no role profile is active.
 */
export function filterColumnFieldsByRole(
  fields: readonly FieldItem[],
  profile: EditorRoleProfile | null,
  hideIrrelevant: boolean
): FieldItem[] {
  if (!hideIrrelevant || !profile) {
    return fields.slice();
  }
  return fields.filter((f) => classifyFieldForRole(f, profile) !== null);
}

/**
 * Count how many attribute fields in a list are neither Key nor Preferable for `profile`.
 */
export function countIrrelevantRoleFields(
  fields: readonly FieldItem[],
  profile: EditorRoleProfile | null
): number {
  if (!profile || fields.length === 0) return 0;
  let hidden = 0;
  for (const f of fields) {
    if (classifyFieldForRole(f, profile) === null) hidden++;
  }
  return hidden;
}
