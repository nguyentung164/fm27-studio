import type { FieldItem } from "../types";
import { extractFootAbility, type FootAbility } from "./footAbility";
import { RAM_PLAYER_FIELD_TEMPLATES } from "./ramEntityHydrator";
import { detectPlayerNaturalPositions, matchFieldToAttrKey, type EditorPositionCode } from "./roleAttributes";
import { ROLES_BY_GROUP, TRAIT_ROLE_CATALOG, type TraitRoleDef, type TraitRoleId } from "./traitRoles";
export { ROLES_BY_GROUP, TRAIT_ROLES, TRAIT_ROLE_CATALOG, getTraitRole, type TraitRoleDef, type TraitRoleId } from "./traitRoles";
import { normalizeBoolString, normalizeSearch } from "./text";

// ============================================================================
// Role-based Player Trait (PPM) suggestions for "Thuộc tính › Đặc điểm cầu thủ"
// Pure helpers — the UI toggles fields through the normal draft/write path.
// ============================================================================

export type TraitId =
  | "getsIntoBox" | "triesKillerBalls" | "shootsFromDistance" | "arguesWithOfficials" | "playsOneTwos"
  | "getsCrowdGoing" | "dribblesDownLeft" | "dribblesDownRight" | "dribblesThroughCentre" | "movesIntoChannels"
  | "getsForward" | "playsShortSimple" | "shootsWithPower" | "placesShots" | "curlsBall" | "roundsKeeper"
  | "beatsOffsideTrap" | "chipsKeeper" | "stopsPlayingThroughBalls" | "dwellsOnBall" | "arrivesLateInBox"
  | "playsOutOfTrouble" | "staysBack" | "divesIntoTackles" | "staysOnFeet" | "hitsFreeKicksWithPower"
  | "runsWithBallOften" | "runsWithBallRarely" | "triesLongRangeFreeKicks" | "cutsInsideBothWings"
  | "comesDeep" | "hugsLine" | "looksForPass" | "marksTightly" | "playsWithBackToGoal" | "longFlatThrows"
  | "slowsPlayDown" | "firstTimeShots" | "dictatesTempo" | "acrobaticShots" | "knocksBallPast"
  | "avoidsWeakFoot" | "triesLongPasses" | "movesBallToWings" | "penaltyBoxPlayer" | "gkLongThrows"
  | "cutsInsideFromLeft" | "cutsInsideFromRight" | "likesBallToFeet" | "crossesEarly" | "bringsBallOutFromBack"
  | "usesOutsideOfFoot" | "windsUpOpponents" | "movesBallToRightFoot" | "movesBallToLeftFoot" | "showboats"
  | "triesTricks" | "demandsFreeKicks" | "demandsPenalties" | "playsWithFeet" | "refrainsFromLongShots";

/** Vietnamese labels as FM27 shows them in "Thuộc tính › Đặc điểm cầu thủ", plus English fallbacks. */
export const TRAIT_LABELS: Readonly<Record<TraitId, readonly string[]>> = {
  getsIntoBox: ["Thường xuyên xâm nhập vòng cấm đối phương", "Gets Into Opposition Area"],
  triesKillerBalls: ["Thường xuyên thử các đường chuyền chọc khe nguy hiểm", "Tries Killer Balls Often"],
  shootsFromDistance: ["Thường xuyên sút xa", "Shoots From Distance"],
  arguesWithOfficials: ["Thường xuyên tranh cãi với trọng tài", "Argues With Officials"],
  playsOneTwos: ["Thường xuyên phối hợp bật tường", "Plays One-Twos"],
  getsCrowdGoing: ["Khuấy động khán giả", "Gets Crowd Going"],
  dribblesDownLeft: ["Thường xuyên dốc bóng dọc cánh trái", "Runs With Ball Down Left"],
  dribblesDownRight: ["Thường xuyên dốc bóng dọc cánh phải", "Runs With Ball Down Right"],
  dribblesThroughCentre: ["Thường xuyên dẫn bóng qua trung lộ", "Runs With Ball Through Centre"],
  movesIntoChannels: ["Thường xuyên di chuyển vào các khoảng trống", "Moves Into Channels"],
  getsForward: ["Thường xuyên dâng cao hỗ trợ tấn công", "Gets Forward Whenever Possible"],
  playsShortSimple: ["Ưu tiên chuyền ngắn đơn giản", "Plays Short Simple Passes"],
  shootsWithPower: ["Thường xuyên sút bóng đầy uy lực", "Shoots With Power"],
  placesShots: ["Sút bóng vào góc hiểm", "Places Shots"],
  curlsBall: ["Thường xuyên cứa lòng", "Curls Ball"],
  roundsKeeper: ["Thường xuyên đi bóng qua thủ môn", "Rounds Keeper"],
  beatsOffsideTrap: ["Thường xuyên tìm cách phá bẫy việt vị", "Tries To Beat Offside Trap"],
  chipsKeeper: ["Thường xuyên lốp bóng qua đầu thủ môn", "Lobs Keeper"],
  stopsPlayingThroughBalls: ["Không chọc khe", "Stops Playing Through Balls"],
  dwellsOnBall: ["Giữ bóng quá lâu", "Dwells On Ball"],
  arrivesLateInBox: ["Thường băng lên muộn vào vòng cấm đối phương", "Arrives Late In Opponents Area"],
  playsOutOfTrouble: ["Cố gắng cầm bóng thoát khỏi tình huống nguy hiểm", "Tries To Play Way Out Of Trouble"],
  staysBack: ["Luôn giữ vị trí phía sau", "Stays Back At All Times"],
  divesIntoTackles: ["Thường xuyên lao vào tắc bóng", "Dives Into Tackles"],
  staysOnFeet: ["Hạn chế lao vào tắc bóng", "Does Not Dive Into Tackles"],
  hitsFreeKicksWithPower: ["Sút phạt đầy uy lực", "Hits Free Kicks With Power"],
  runsWithBallOften: ["Thường xuyên dốc bóng", "Runs With Ball Often"],
  runsWithBallRarely: ["Hiếm khi dốc bóng", "Runs With Ball Rarely"],
  triesLongRangeFreeKicks: ["Thường xuyên thử sút phạt từ xa", "Tries Long Range Free Kicks"],
  cutsInsideBothWings: ["Thường xuyên cắt vào trong từ cả hai cánh", "Cuts Inside From Both Wings"],
  comesDeep: ["Thường xuyên lùi sâu để nhận bóng", "Comes Deep To Get Ball"],
  hugsLine: ["Bám biên", "Hugs Line"],
  looksForPass: ["Ưu tiên chuyền bóng hơn là dứt điểm", "Looks For Pass Rather Than Attempting To Score"],
  marksTightly: ["Theo kèm đối phương sát sao", "Marks Opponent Tightly"],
  playsWithBackToGoal: ["Thường xuyên chơi quay lưng về phía khung thành", "Plays With Back To Goal"],
  longFlatThrows: ["Có khả năng ném biên xa và căng", "Possesses Long Flat Throw"],
  slowsPlayDown: ["Làm chậm nhịp độ trận đấu", "Likes To Slow Play Down"],
  firstTimeShots: ["Thường xuyên sút bóng một chạm", "Attempts First Time Shots"],
  dictatesTempo: ["Điều tiết nhịp độ trận đấu", "Dictates Tempo"],
  acrobaticShots: ["Thường xuyên thử sút kiểu móc bóng", "Attempts Overhead Kicks"],
  knocksBallPast: ["Thường xuyên đẩy bóng vượt qua đối thủ", "Knocks Ball Past Opponent"],
  avoidsWeakFoot: ["Hạn chế sử dụng chân không thuận", "Avoids Using Weaker Foot"],
  triesLongPasses: ["Thường xuyên thử chuyền dài", "Tries Long Range Passes"],
  movesBallToWings: ["Ưu tiên chuyển bóng ra biên", "Likes To Switch Ball To Other Flank"],
  penaltyBoxPlayer: ["Cầu thủ trong vòng cấm", "Penalty Box Player"],
  gkLongThrows: ["Sử dụng những quả ném bóng dài để phát động phản công", "Uses Long Throw To Start Counter Attacks"],
  cutsInsideFromLeft: ["Thường xuyên cắt vào trong từ cánh trái", "Cuts Inside From Left Wing"],
  cutsInsideFromRight: ["Thường xuyên cắt vào trong từ cánh phải", "Cuts Inside From Right Wing"],
  likesBallToFeet: ["Ưu tiên nhận bóng vào chân", "Likes Ball Played Into Feet"],
  crossesEarly: ["Tạt bóng sớm", "Crosses Early"],
  bringsBallOutFromBack: ["Thường xuyên dẫn bóng lên từ hàng thủ", "Brings Ball Out Of Defence"],
  usesOutsideOfFoot: ["Thường xuyên sử dụng má ngoài chân", "Uses Outside Of Foot"],
  windsUpOpponents: ["Thường xuyên khiêu khích đối thủ", "Winds Up Opponents"],
  movesBallToRightFoot: ["Chuyển bóng sang chân phải trước khi đi bóng", "Moves Ball To Right Foot Before Dribble Attempt"],
  movesBallToLeftFoot: ["Chuyển bóng sang chân trái trước khi đi bóng", "Moves Ball To Left Foot Before Dribble Attempt"],
  showboats: ["Thích phô diễn kỹ thuật", "Likes To Showboat"],
  triesTricks: ["Thích qua người liên tục", "Likes To Try Tricks"],
  demandsFreeKicks: ["Đòi thực hiện đá phạt", "Demands Free Kicks"],
  demandsPenalties: ["Đòi thực hiện phạt đền", "Demands Penalties"],
  playsWithFeet: ["Chơi bóng bằng chân", "Plays With Feet"],
  refrainsFromLongShots: ["Hạn chế sút xa", "Refrains From Taking Long Shots"],
};

/** Pairs of traits that contradict each other — enabling one should switch the other off. */
export const TRAIT_CONFLICTS: ReadonlyArray<readonly [TraitId, TraitId]> = [
  ["divesIntoTackles", "staysOnFeet"],
  ["runsWithBallOften", "runsWithBallRarely"],
  ["triesKillerBalls", "stopsPlayingThroughBalls"],
  ["getsForward", "staysBack"],
  ["arrivesLateInBox", "staysBack"],
  ["getsIntoBox", "staysBack"],
  ["cutsInsideFromLeft", "dribblesDownLeft"],
  ["cutsInsideFromRight", "dribblesDownRight"],
  ["hugsLine", "cutsInsideBothWings"],
  ["shootsWithPower", "placesShots"],
  ["playsShortSimple", "triesLongPasses"],
  ["shootsFromDistance", "refrainsFromLongShots"],
  ["arrivesLateInBox", "getsIntoBox"],
  ["comesDeep", "beatsOffsideTrap"],
  ["hugsLine", "cutsInsideFromLeft"],
  ["hugsLine", "cutsInsideFromRight"],
  ["playsShortSimple", "triesKillerBalls"],
];

/** How many top suggestions count as the core set (FM players typically carry 3–6 main traits). */
export const CORE_TRAIT_COUNT = 5;

export type TraitRoleGroup = "GK" | "CB" | "FB" | "WB" | "DM" | "CM" | "WM" | "AM" | "W" | "ST";

export const TRAIT_ROLE_LABELS: Readonly<Record<TraitRoleGroup, string>> = {
  GK: "Thủ môn",
  CB: "Trung vệ",
  FB: "Hậu vệ biên",
  WB: "Hậu vệ cánh",
  DM: "Tiền vệ trụ",
  CM: "Tiền vệ trung tâm",
  WM: "Tiền vệ cánh",
  AM: "Tiền vệ công",
  W: "Tiền đạo cánh",
  ST: "Tiền đạo",
};

interface RoleTraitPlan {
  recommend: readonly TraitId[];
  avoid: readonly TraitId[];
}

/** Broad per-position-group PPM plans (legacy overview; suggestions now use the role catalog in traitRoles.ts). */
export const ROLE_TRAIT_PLANS: Readonly<Record<TraitRoleGroup, RoleTraitPlan>> = {
  GK: {
    recommend: ["playsWithFeet", "gkLongThrows", "playsShortSimple"],
    avoid: ["playsOutOfTrouble", "dwellsOnBall", "showboats", "arguesWithOfficials", "windsUpOpponents"],
  },
  CB: {
    recommend: ["staysBack", "marksTightly", "staysOnFeet", "bringsBallOutFromBack", "triesLongPasses"],
    avoid: ["divesIntoTackles", "playsOutOfTrouble", "dwellsOnBall", "triesTricks", "showboats", "runsWithBallOften", "arguesWithOfficials"],
  },
  FB: {
    recommend: ["staysOnFeet", "marksTightly", "getsForward", "crossesEarly", "playsOneTwos", "longFlatThrows"],
    avoid: ["divesIntoTackles", "dwellsOnBall", "playsOutOfTrouble", "triesTricks", "avoidsWeakFoot"],
  },
  WB: {
    recommend: ["getsForward", "crossesEarly", "hugsLine", "runsWithBallOften", "playsOneTwos", "knocksBallPast"],
    avoid: ["staysBack", "divesIntoTackles", "runsWithBallRarely", "dwellsOnBall", "avoidsWeakFoot"],
  },
  DM: {
    recommend: ["staysBack", "dictatesTempo", "playsShortSimple", "staysOnFeet", "marksTightly"],
    avoid: ["divesIntoTackles", "getsForward", "runsWithBallOften", "dwellsOnBall", "triesTricks", "showboats"],
  },
  CM: {
    recommend: ["dictatesTempo", "triesKillerBalls", "arrivesLateInBox", "playsOneTwos", "shootsFromDistance", "movesBallToWings"],
    avoid: ["dwellsOnBall", "divesIntoTackles", "stopsPlayingThroughBalls", "avoidsWeakFoot", "arguesWithOfficials"],
  },
  WM: {
    recommend: ["hugsLine", "crossesEarly", "getsForward", "runsWithBallOften", "playsOneTwos", "knocksBallPast"],
    avoid: ["staysBack", "runsWithBallRarely", "dwellsOnBall", "avoidsWeakFoot"],
  },
  AM: {
    recommend: ["triesKillerBalls", "arrivesLateInBox", "shootsFromDistance", "curlsBall", "playsOneTwos", "movesIntoChannels"],
    avoid: ["stopsPlayingThroughBalls", "staysBack", "dwellsOnBall", "runsWithBallRarely", "avoidsWeakFoot"],
  },
  W: {
    recommend: ["knocksBallPast", "runsWithBallOften", "curlsBall", "getsIntoBox", "triesKillerBalls", "triesTricks"],
    avoid: ["staysBack", "runsWithBallRarely", "dwellsOnBall", "avoidsWeakFoot", "stopsPlayingThroughBalls"],
  },
  ST: {
    recommend: ["placesShots", "beatsOffsideTrap", "roundsKeeper", "firstTimeShots", "movesIntoChannels", "penaltyBoxPlayer"],
    avoid: ["staysBack", "dwellsOnBall", "avoidsWeakFoot", "looksForPass", "arguesWithOfficials"],
  },
};

const EDITOR_TO_ROLE_GROUP: Readonly<Record<EditorPositionCode, TraitRoleGroup>> = {
  GK: "GK", CB: "CB", FB: "FB", WB: "WB", DM: "DM", CM: "CM", WM: "WM", CAM: "AM", W: "W", ST: "ST",
};

const TRAIT_PATH_RX = /(dac diem|trait|ppm|preferred move)/;
const POSITION_PATH_RX = /(vi tri|position)/;
const LEFT_SIDE_RX = /(\btrai\b|\bleft\b|^(dl|wbl|ml|aml)$)/;
const RIGHT_SIDE_RX = /(\bphai\b|\bright\b|^(dr|wbr|mr|amr)$)/;
const WIDE_ROLE_GROUPS: ReadonlySet<TraitRoleGroup> = new Set(["FB", "WB", "WM", "W"]);

const LABEL_TO_TRAIT: ReadonlyMap<string, TraitId> = new Map(
  (Object.entries(TRAIT_LABELS) as Array<[TraitId, readonly string[]]>).flatMap(([id, labels]) =>
    labels.map((label) => [normalizeSearch(label), id] as const)
  )
);

/** Resolves a trait field label (VI or EN, accent-insensitive) to its TraitId. */
export function traitIdForLabel(label: string): TraitId | null {
  return LABEL_TO_TRAIT.get(normalizeSearch(label)) ?? null;
}

export function isTraitField(field: Pick<FieldItem, "path" | "kind">): boolean {
  return (field.kind === "boolean" || field.kind === "bool") && TRAIT_PATH_RX.test(normalizeSearch(field.path ?? ""));
}

/** Maps trait ids to the entity's actual trait fields. */
export function indexTraitFields(fields: readonly FieldItem[]): Map<TraitId, FieldItem> {
  const index = new Map<TraitId, FieldItem>();
  for (const field of fields) {
    if (!isTraitField(field)) continue;
    const id = traitIdForLabel(field.name);
    if (id && !index.has(id)) index.set(id, field);
  }
  return index;
}

export type PlayerSide = "left" | "right" | "both" | null;

/** Which flank(s) the player is natural (≥ 15) on, judged from the wide position ratings. */
export function detectPlayerSide(
  fields: readonly FieldItem[],
  getValue: (field: FieldItem) => string = (field) => field.value,
): PlayerSide {
  let left = false;
  let right = false;
  for (const field of fields) {
    if (field.kind !== "number" || !POSITION_PATH_RX.test(normalizeSearch(field.path ?? ""))) continue;
    const name = normalizeSearch(field.name);
    if (/^(chan|left foot|right foot)/.test(name)) continue;
    const rating = Number(getValue(field));
    if (!Number.isFinite(rating) || rating < 15) continue;
    if (LEFT_SIDE_RX.test(name)) left = true;
    else if (RIGHT_SIDE_RX.test(name)) right = true;
  }
  if (left && right) return "both";
  return left ? "left" : right ? "right" : null;
}

/** Side/foot-aware extras for wide roles (inverted vs. traditional wide play). */
export function sideTraits(group: TraitRoleGroup, side: PlayerSide, feet: FootAbility): TraitId[] {
  if (!WIDE_ROLE_GROUPS.has(group)) return [];
  const left = feet.left ?? 0;
  const right = feet.right ?? 0;
  const twoFooted = left >= 15 && right >= 15;

  if (group === "W") {
    if (twoFooted) return ["cutsInsideBothWings"];
    if (side === "left") return right > left ? ["cutsInsideFromLeft", "movesBallToRightFoot"] : ["dribblesDownLeft"];
    if (side === "right") return left > right ? ["cutsInsideFromRight", "movesBallToLeftFoot"] : ["dribblesDownRight"];
    return [];
  }
  if (side === "left") return ["dribblesDownLeft"];
  if (side === "right") return ["dribblesDownRight"];
  return [];
}

/** Side/foot-aware extras for a specific role (traditional flank play vs. cutting inside). */
export function sideTraitsForRole(role: TraitRoleDef, group: TraitRoleGroup, side: PlayerSide, feet: FootAbility): TraitId[] {
  if (!role.wide) return [];
  if (role.wide === "auto") return sideTraits(WIDE_ROLE_GROUPS.has(group) ? group : "WM", side, feet);
  if (role.wide === "traditional") {
    if (side === "left") return ["dribblesDownLeft"];
    if (side === "right") return ["dribblesDownRight"];
    return [];
  }
  const left = feet.left ?? 0;
  const right = feet.right ?? 0;
  if ((left >= 15 && right >= 15) || side === "both") return ["cutsInsideBothWings"];
  if (side === "left") return right >= left ? ["cutsInsideFromLeft", "movesBallToRightFoot"] : ["cutsInsideFromLeft"];
  if (side === "right") return left >= right ? ["cutsInsideFromRight", "movesBallToLeftFoot"] : ["cutsInsideFromRight"];
  return [];
}

// ---------------------------------------------------------------------------
// Player attributes (RAM template names + paths, with a VI/EN name fallback)
// ---------------------------------------------------------------------------

const ATTR_SECTION_RX = /(ky thuat|tinh huong co dinh|tinh than|the chat|thu mon)$/;
const GK_PATH_RX = /(thu mon|goalkeep)/;
const lastSegment = (path: string) => normalizeSearch(path.split(">").pop() ?? "");

const TEMPLATE_ATTR_INDEX: ReadonlyMap<string, string> = new Map(
  RAM_PLAYER_FIELD_TEMPLATES
    .filter((tpl) => ATTR_SECTION_RX.test(lastSegment(tpl.path)))
    .map((tpl) => [`${lastSegment(tpl.path)}|${normalizeSearch(tpl.name)}`, tpl.key] as const)
);

const camelToSnake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const GK_FALLBACK_KEYS: Readonly<Record<string, string>> = {
  aerialReach: "gk_aerial_reach", commandOfArea: "gk_command_of_area", communication: "gk_communication",
  eccentricity: "gk_eccentricity", handling: "gk_handling", kicking: "gk_kicking", oneOnOnes: "gk_one_on_ones",
  punching: "gk_punching", reflexes: "gk_reflexes", rushingOut: "gk_rushing_out", throwing: "gk_throwing",
};

function attrKeyForField(field: FieldItem): string | null {
  if (field.kind !== "number" && field.semanticType !== "attr20") return null;
  const section = lastSegment(field.path ?? "");
  const exact = TEMPLATE_ATTR_INDEX.get(`${section}|${normalizeSearch(field.name ?? "")}`);
  if (exact) return exact;
  const fallback = matchFieldToAttrKey(field);
  if (!fallback) return null;
  if (GK_FALLBACK_KEYS[fallback]) return GK_FALLBACK_KEYS[fallback];
  const snake = camelToSnake(fallback);
  return GK_PATH_RX.test(normalizeSearch(field.path ?? "")) && (snake === "passing" || snake === "first_touch") ? `gk_${snake}` : snake;
}

/** Reads the player's 1–20 attributes keyed like RAM_PLAYER_FIELD_TEMPLATES (draft-aware). */
export function extractPlayerAttributes(
  fields: readonly FieldItem[],
  getValue: (field: FieldItem) => string = (field) => field.value,
): Map<string, number> {
  const out = new Map<string, number>();
  for (const field of fields) {
    const key = attrKeyForField(field);
    if (!key || out.has(key)) continue;
    const value = parseFloat((getValue(field) ?? "").trim());
    if (Number.isFinite(value)) out.set(key, Math.max(1, Math.min(20, value)));
  }
  return out;
}

/** Role suitability 0–100 (key attributes weigh double), or null when no attribute is known. */
export function computeTraitRoleFit(role: TraitRoleDef, attrs: ReadonlyMap<string, number>): number | null {
  let sum = 0;
  let weight = 0;
  for (const [list, w] of [[role.key, 2], [role.pref, 1]] as const) {
    for (const key of list) {
      const v = attrs.get(key);
      if (v === undefined) continue;
      sum += v * w;
      weight += w;
    }
  }
  return weight > 0 ? Math.round((sum / weight / 20) * 100) : null;
}

export interface TraitRoleOption {
  id: TraitRoleId;
  name: string;
  nameVi: string;
  /** Natural position group the role was offered for. */
  group: TraitRoleGroup;
  /** 0–100, null when the player's attributes are unknown. */
  fit: number | null;
}

/** Roles available for the given position groups, best fit first (catalog order breaks ties). */
export function rankTraitRoles(
  groups: readonly TraitRoleGroup[],
  attrs: ReadonlyMap<string, number>,
): TraitRoleOption[] {
  const out: TraitRoleOption[] = [];
  const seen = new Set<TraitRoleId>();
  for (const group of groups) {
    for (const id of ROLES_BY_GROUP[group]) {
      if (seen.has(id)) continue;
      seen.add(id);
      const role = TRAIT_ROLE_CATALOG[id];
      out.push({ id, name: role.name, nameVi: role.nameVi, group, fit: computeTraitRoleFit(role, attrs) });
    }
  }
  return out
    .map((option, index) => ({ option, index }))
    .sort((a, b) => (b.option.fit ?? -1) - (a.option.fit ?? -1) || a.index - b.index)
    .map(({ option }) => option);
}

export interface TraitSuggestion {
  id: TraitId;
  label: string;
  field: FieldItem;
  active: boolean;
  /** Role names (Vietnamese) that motivated the suggestion. */
  roles: string[];
  /** Active traits that conflict with this one (switched off when enabling it). */
  conflicts: FieldItem[];
  /** Among the top suggestions for the selected role. */
  core: boolean;
}

export interface TraitSuggestionResult {
  roleGroups: TraitRoleGroup[];
  /** Roles available for the player's natural positions, best fit first. */
  roles: TraitRoleOption[];
  /** The role the suggestions are built for (requested role, else best fit). */
  selectedRole: TraitRoleOption | null;
  recommend: TraitSuggestion[];
  avoid: TraitSuggestion[];
  activeCount: number;
  totalTraits: number;
}

export interface TraitSuggestionOptions {
  getValue?: (field: FieldItem) => string;
  isGk?: boolean;
  /** Role to plan for; ignored when not available for the player's positions. */
  roleId?: string | null;
  /** Max natural position groups to consider. Default 3. */
  maxRoles?: number;
  maxRecommend?: number;
  maxAvoid?: number;
}

function conflictsOf(id: TraitId): TraitId[] {
  const out: TraitId[] = [];
  for (const [a, b] of TRAIT_CONFLICTS) {
    if (a === id) out.push(b);
    else if (b === id) out.push(a);
  }
  return out;
}

/** Picks the role groups to plan for: natural positions first, else the single best rated one. */
export function pickRoleGroups(
  fields: readonly FieldItem[],
  getValue: (field: FieldItem) => string,
  isGk: boolean,
  maxRoles: number,
): TraitRoleGroup[] {
  const positions = detectPlayerNaturalPositions([...fields], getValue, isGk);
  const natural = positions.filter((p) => p.tier === "natural");
  const chosen = (natural.length > 0 ? natural : positions.slice(0, 1)).slice(0, Math.max(1, maxRoles));
  const groups: TraitRoleGroup[] = [];
  for (const p of chosen) {
    const group = EDITOR_TO_ROLE_GROUP[p.code];
    if (!groups.includes(group)) groups.push(group);
  }
  return groups;
}

export function suggestTraitsForPlayer(
  fields: readonly FieldItem[],
  options: TraitSuggestionOptions = {},
): TraitSuggestionResult {
  const getValue = options.getValue ?? ((field: FieldItem) => field.value);
  const traitFields = indexTraitFields(fields);
  const isActive = (field: FieldItem) => normalizeBoolString(getValue(field)) === "true";
  const activeCount = [...traitFields.values()].filter(isActive).length;
  const roleGroups = pickRoleGroups(fields, getValue, options.isGk ?? false, options.maxRoles ?? 3);
  const roles = rankTraitRoles(roleGroups, extractPlayerAttributes(fields, getValue));
  const selectedRole = roles.find((r) => r.id === options.roleId) ?? roles[0] ?? null;

  const base = { roleGroups, roles, selectedRole, activeCount, totalTraits: traitFields.size };
  if (traitFields.size === 0 || !selectedRole) return { ...base, recommend: [], avoid: [] };

  const role = TRAIT_ROLE_CATALOG[selectedRole.id];
  const side = detectPlayerSide(fields, getValue);
  const feet = extractFootAbility(fields, getValue);
  const roleLabel = [role.nameVi];

  // Side extras first, then the role plan; drop picks that contradict a higher-priority one.
  const recommendIds: TraitId[] = [];
  for (const id of [...sideTraitsForRole(role, selectedRole.group, side, feet), ...role.recommend]) {
    if (!traitFields.has(id) || recommendIds.includes(id)) continue;
    if (conflictsOf(id).some((other) => recommendIds.includes(other))) continue;
    recommendIds.push(id);
  }
  const avoidIds = role.avoid.filter((id) => traitFields.has(id) && !recommendIds.includes(id));

  const build = (id: TraitId, core = false): TraitSuggestion => {
    const field = traitFields.get(id)!;
    return {
      id,
      label: field.name,
      field,
      active: isActive(field),
      roles: roleLabel,
      conflicts: conflictsOf(id)
        .map((other) => traitFields.get(other))
        .filter((f): f is FieldItem => f !== undefined && isActive(f)),
      core,
    };
  };

  return {
    ...base,
    recommend: recommendIds
      .slice(0, options.maxRecommend ?? 8)
      .map((id, index) => build(id, index < CORE_TRAIT_COUNT)),
    avoid: avoidIds.slice(0, options.maxAvoid ?? 6).map((id) => build(id)),
  };
}

/**
 * Field changes that turn on every not-yet-active suggestion (optionally only the core set)
 * and switch off whatever active trait contradicts them.
 */
export function enableSuggestionChanges(
  suggestions: readonly TraitSuggestion[],
  options: { coreOnly?: boolean } = {},
): Array<{ field: FieldItem; value: string }> {
  const changes = new Map<FieldItem, string>();
  for (const s of suggestions) {
    if (s.active || s.field.isReadOnly || (options.coreOnly && !s.core)) continue;
    changes.set(s.field, "true");
  }
  for (const s of suggestions) {
    if (!changes.has(s.field)) continue;
    for (const conflict of s.conflicts) {
      if (!conflict.isReadOnly && !changes.has(conflict)) changes.set(conflict, "false");
    }
  }
  return [...changes].map(([field, value]) => ({ field, value }));
}

/** Field changes that switch off every active "avoid" trait. */
export function disableAvoidChanges(avoid: readonly TraitSuggestion[]): Array<{ field: FieldItem; value: string }> {
  return avoid.filter((s) => s.active && !s.field.isReadOnly).map((s) => ({ field: s.field, value: "false" }));
}
