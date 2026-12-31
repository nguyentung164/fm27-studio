import type {
  LegendBlueprint,
  RamDirectBatchEdit,
  RamLanguageEntry,
} from "../types";
import { normalizeSearch } from "./text";

// ============================================================================
// FM27 Studio — Legend & Wonderkid Forge ("Xưởng Đúc Huyền thoại")
// Every attribute key is verified 1-to-1 against `RamFieldRegistry` in
// `bridge/Modules/HybridRamEngine.cs` for zero-fallback Direct RAM writes.
// ============================================================================

export type LegendPositionGroup = "ALL" | "GK" | "DEF" | "MID" | "ATT";

export interface LegendForgeOptions {
  /** Attribute scale percentage: 60..100 (100 = Prime Legend, 80 = Wonderkid Prodigy) */
  scalePct: number;
  /** Target Current Ability (1..200) */
  targetCa: number;
  /** Target Potential Ability (1..200, always clamped >= targetCa) */
  targetPa: number;
  /** Also write elite hidden & personality attributes */
  applyHidden: boolean;
  /** Also add recommended spoken languages via RAM language bridge */
  applyLanguages: boolean;
}

export interface LegendForgeTarget {
  uid: number;
  dbIndex?: number;
  refKey: string;
}

export interface ScaledLegendHidden {
  professionalism: number;
  ambition: number;
  pressure: number;
  consistency: number;
  important_matches: number;
  injury_proneness: number;
  loyalty: number;
  temperament: number;
}

export interface ScaledLegendPreview {
  blueprintId: string;
  scalePct: number;
  targetCa: number;
  targetPa: number;
  attributes: Record<string, number>;
  hidden: ScaledLegendHidden;
  applyHidden: boolean;
  applyLanguages: boolean;
  attributeCount: number;
  hiddenCount: number;
  totalRamEdits: number;
}

export interface LegendAttrDiffItem {
  key: string;
  label: string;
  before?: number;
  after: number;
  delta?: number;
}

export interface LegendForgeDiffSummary {
  caBefore?: number;
  caAfter: number;
  caDelta?: number;
  paBefore?: number;
  paAfter: number;
  paDelta?: number;
  attributes: LegendAttrDiffItem[];
  hidden: LegendAttrDiffItem[];
  changedCount: number;
}

export const LEGEND_SCALE_MIN = 60;
export const LEGEND_SCALE_MAX = 100;

const RAM_GROUP_PLAYER = "PlayerAttributeSections";
const PATH_ABILITY = "Chỉ số > Chỉ số chính > Năng lực";
const PATH_TECH = "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật";
const PATH_SET_PIECE =
  "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật > Tình huống cố định";
const PATH_MENTAL = "Chỉ số > Chỉ số chính > Chỉ số chính > Tinh thần";
const PATH_PHYSICAL = "Chỉ số > Chỉ số chính > Chỉ số chính > Thể chất";
const PATH_GK = "Chỉ số > Chỉ số chính > Chỉ số chính > Thủ môn";
const PATH_HIDDEN = "Chỉ số > Chỉ số ẩn > Chỉ số ẩn > Chung";

export interface CanonicalRamFieldMeta {
  key: string;
  sectionGroup: string;
  path: string;
  category: "ability" | "technical" | "set_piece" | "goalkeeping" | "mental" | "physical" | "hidden";
}

/**
 * Exact canonical keys accepted by `RamFieldRegistry.Resolve(...)` in
 * `bridge/Modules/HybridRamEngine.cs`.
 */
export const CANONICAL_RAM_FIELD_META: Readonly<Record<string, CanonicalRamFieldMeta>> = {
  // Ability
  ca: { key: "ca", sectionGroup: RAM_GROUP_PLAYER, path: PATH_ABILITY, category: "ability" },
  pa: { key: "pa", sectionGroup: RAM_GROUP_PLAYER, path: PATH_ABILITY, category: "ability" },

  // Technical (10)
  crossing: { key: "crossing", sectionGroup: RAM_GROUP_PLAYER, path: PATH_TECH, category: "technical" },
  dribbling: { key: "dribbling", sectionGroup: RAM_GROUP_PLAYER, path: PATH_TECH, category: "technical" },
  finishing: { key: "finishing", sectionGroup: RAM_GROUP_PLAYER, path: PATH_TECH, category: "technical" },
  first_touch: { key: "first_touch", sectionGroup: RAM_GROUP_PLAYER, path: PATH_TECH, category: "technical" },
  heading: { key: "heading", sectionGroup: RAM_GROUP_PLAYER, path: PATH_TECH, category: "technical" },
  long_shots: { key: "long_shots", sectionGroup: RAM_GROUP_PLAYER, path: PATH_TECH, category: "technical" },
  marking: { key: "marking", sectionGroup: RAM_GROUP_PLAYER, path: PATH_TECH, category: "technical" },
  passing: { key: "passing", sectionGroup: RAM_GROUP_PLAYER, path: PATH_TECH, category: "technical" },
  tackling: { key: "tackling", sectionGroup: RAM_GROUP_PLAYER, path: PATH_TECH, category: "technical" },
  technique: { key: "technique", sectionGroup: RAM_GROUP_PLAYER, path: PATH_TECH, category: "technical" },

  // Set Pieces (4)
  corners: { key: "corners", sectionGroup: RAM_GROUP_PLAYER, path: PATH_SET_PIECE, category: "set_piece" },
  free_kick_taking: { key: "free_kick_taking", sectionGroup: RAM_GROUP_PLAYER, path: PATH_SET_PIECE, category: "set_piece" },
  long_throws: { key: "long_throws", sectionGroup: RAM_GROUP_PLAYER, path: PATH_SET_PIECE, category: "set_piece" },
  penalty_taking: { key: "penalty_taking", sectionGroup: RAM_GROUP_PLAYER, path: PATH_SET_PIECE, category: "set_piece" },

  // Goalkeeping (11 unique GK keys in RamFieldRegistry — note NO `gk_` prefix!)
  aerial_reach: { key: "aerial_reach", sectionGroup: RAM_GROUP_PLAYER, path: PATH_GK, category: "goalkeeping" },
  command_of_area: { key: "command_of_area", sectionGroup: RAM_GROUP_PLAYER, path: PATH_GK, category: "goalkeeping" },
  communication: { key: "communication", sectionGroup: RAM_GROUP_PLAYER, path: PATH_GK, category: "goalkeeping" },
  eccentricity: { key: "eccentricity", sectionGroup: RAM_GROUP_PLAYER, path: PATH_GK, category: "goalkeeping" },
  handling: { key: "handling", sectionGroup: RAM_GROUP_PLAYER, path: PATH_GK, category: "goalkeeping" },
  kicking: { key: "kicking", sectionGroup: RAM_GROUP_PLAYER, path: PATH_GK, category: "goalkeeping" },
  one_on_ones: { key: "one_on_ones", sectionGroup: RAM_GROUP_PLAYER, path: PATH_GK, category: "goalkeeping" },
  punching: { key: "punching", sectionGroup: RAM_GROUP_PLAYER, path: PATH_GK, category: "goalkeeping" },
  reflexes: { key: "reflexes", sectionGroup: RAM_GROUP_PLAYER, path: PATH_GK, category: "goalkeeping" },
  rushing_out: { key: "rushing_out", sectionGroup: RAM_GROUP_PLAYER, path: PATH_GK, category: "goalkeeping" },
  throwing: { key: "throwing", sectionGroup: RAM_GROUP_PLAYER, path: PATH_GK, category: "goalkeeping" },

  // Mental (14)
  aggression: { key: "aggression", sectionGroup: RAM_GROUP_PLAYER, path: PATH_MENTAL, category: "mental" },
  anticipation: { key: "anticipation", sectionGroup: RAM_GROUP_PLAYER, path: PATH_MENTAL, category: "mental" },
  bravery: { key: "bravery", sectionGroup: RAM_GROUP_PLAYER, path: PATH_MENTAL, category: "mental" },
  composure: { key: "composure", sectionGroup: RAM_GROUP_PLAYER, path: PATH_MENTAL, category: "mental" },
  concentration: { key: "concentration", sectionGroup: RAM_GROUP_PLAYER, path: PATH_MENTAL, category: "mental" },
  decisions: { key: "decisions", sectionGroup: RAM_GROUP_PLAYER, path: PATH_MENTAL, category: "mental" },
  determination: { key: "determination", sectionGroup: RAM_GROUP_PLAYER, path: PATH_MENTAL, category: "mental" },
  flair: { key: "flair", sectionGroup: RAM_GROUP_PLAYER, path: PATH_MENTAL, category: "mental" },
  leadership: { key: "leadership", sectionGroup: RAM_GROUP_PLAYER, path: PATH_MENTAL, category: "mental" },
  off_the_ball: { key: "off_the_ball", sectionGroup: RAM_GROUP_PLAYER, path: PATH_MENTAL, category: "mental" },
  positioning: { key: "positioning", sectionGroup: RAM_GROUP_PLAYER, path: PATH_MENTAL, category: "mental" },
  teamwork: { key: "teamwork", sectionGroup: RAM_GROUP_PLAYER, path: PATH_MENTAL, category: "mental" },
  vision: { key: "vision", sectionGroup: RAM_GROUP_PLAYER, path: PATH_MENTAL, category: "mental" },
  work_rate: { key: "work_rate", sectionGroup: RAM_GROUP_PLAYER, path: PATH_MENTAL, category: "mental" },

  // Physical (8)
  acceleration: { key: "acceleration", sectionGroup: RAM_GROUP_PLAYER, path: PATH_PHYSICAL, category: "physical" },
  agility: { key: "agility", sectionGroup: RAM_GROUP_PLAYER, path: PATH_PHYSICAL, category: "physical" },
  balance: { key: "balance", sectionGroup: RAM_GROUP_PLAYER, path: PATH_PHYSICAL, category: "physical" },
  jumping_reach: { key: "jumping_reach", sectionGroup: RAM_GROUP_PLAYER, path: PATH_PHYSICAL, category: "physical" },
  natural_fitness: { key: "natural_fitness", sectionGroup: RAM_GROUP_PLAYER, path: PATH_PHYSICAL, category: "physical" },
  pace: { key: "pace", sectionGroup: RAM_GROUP_PLAYER, path: PATH_PHYSICAL, category: "physical" },
  stamina: { key: "stamina", sectionGroup: RAM_GROUP_PLAYER, path: PATH_PHYSICAL, category: "physical" },
  strength: { key: "strength", sectionGroup: RAM_GROUP_PLAYER, path: PATH_PHYSICAL, category: "physical" },

  // Hidden & Personality (13)
  adaptability: { key: "adaptability", sectionGroup: RAM_GROUP_PLAYER, path: PATH_HIDDEN, category: "hidden" },
  ambition: { key: "ambition", sectionGroup: RAM_GROUP_PLAYER, path: PATH_HIDDEN, category: "hidden" },
  loyalty: { key: "loyalty", sectionGroup: RAM_GROUP_PLAYER, path: PATH_HIDDEN, category: "hidden" },
  pressure: { key: "pressure", sectionGroup: RAM_GROUP_PLAYER, path: PATH_HIDDEN, category: "hidden" },
  professionalism: { key: "professionalism", sectionGroup: RAM_GROUP_PLAYER, path: PATH_HIDDEN, category: "hidden" },
  sportsmanship: { key: "sportsmanship", sectionGroup: RAM_GROUP_PLAYER, path: PATH_HIDDEN, category: "hidden" },
  temperament: { key: "temperament", sectionGroup: RAM_GROUP_PLAYER, path: PATH_HIDDEN, category: "hidden" },
  controversy: { key: "controversy", sectionGroup: RAM_GROUP_PLAYER, path: PATH_HIDDEN, category: "hidden" },
  consistency: { key: "consistency", sectionGroup: RAM_GROUP_PLAYER, path: PATH_HIDDEN, category: "hidden" },
  important_matches: { key: "important_matches", sectionGroup: RAM_GROUP_PLAYER, path: PATH_HIDDEN, category: "hidden" },
  injury_proneness: { key: "injury_proneness", sectionGroup: RAM_GROUP_PLAYER, path: PATH_HIDDEN, category: "hidden" },
  dirtiness: { key: "dirtiness", sectionGroup: RAM_GROUP_PLAYER, path: PATH_HIDDEN, category: "hidden" },
  versatility: { key: "versatility", sectionGroup: RAM_GROUP_PLAYER, path: PATH_HIDDEN, category: "hidden" },
};

export const CANONICAL_PLAYER_RAM_KEYS: ReadonlySet<string> = new Set(
  Object.keys(CANONICAL_RAM_FIELD_META)
);

/**
 * Clean Vietnamese display labels for all canonical RAM attribute keys.
 */
export const LEGEND_ATTR_LABELS_VI: Record<string, string> = {
  // Ability
  ca: "Năng lực hiện tại (CA)",
  pa: "Tiềm năng (PA)",

  // Technical
  crossing: "Tạt bóng",
  dribbling: "Rê bóng",
  finishing: "Dứt điểm",
  first_touch: "Bước một",
  heading: "Đánh đầu",
  long_shots: "Sút xa",
  marking: "Kèm người",
  passing: "Chuyền bóng",
  tackling: "Tắc bóng",
  technique: "Kỹ thuật",

  // Set pieces
  corners: "Phạt góc",
  free_kick_taking: "Đá phạt",
  long_throws: "Ném biên",
  penalty_taking: "Phạt đền",

  // Goalkeeping
  aerial_reach: "Tầm với trên không",
  command_of_area: "Chỉ huy vòng cấm",
  communication: "Giao tiếp",
  eccentricity: "Độ lập dị",
  handling: "Bắt bóng",
  kicking: "Phát bóng",
  one_on_ones: "Đối mặt 1v1",
  punching: "Đấm bóng",
  reflexes: "Phản xạ",
  rushing_out: "Băng ra",
  throwing: "Ném bóng",

  // Mental
  aggression: "Quyết liệt",
  anticipation: "Phán đoán",
  bravery: "Dũng cảm",
  composure: "Bình tĩnh",
  concentration: "Tập trung",
  decisions: "Ra quyết định",
  determination: "Quyết tâm",
  flair: "Ngẫu hứng",
  leadership: "Thủ lĩnh",
  off_the_ball: "Chạy chỗ",
  positioning: "Chọn vị trí",
  teamwork: "Đồng đội",
  vision: "Tầm nhìn",
  work_rate: "Chăm chỉ",

  // Physical
  acceleration: "Tăng tốc",
  agility: "Linh hoạt",
  balance: "Thăng bằng",
  jumping_reach: "Bật cao",
  natural_fitness: "Thể lực tự nhiên",
  pace: "Tốc độ",
  stamina: "Thể lực",
  strength: "Sức mạnh",

  // Hidden & Personality
  adaptability: "Thích nghi",
  ambition: "Tham vọng",
  loyalty: "Trung thành",
  pressure: "Chịu áp lực",
  professionalism: "Chuyên nghiệp",
  sportsmanship: "Tinh thần thể thao",
  temperament: "Khí chất",
  controversy: "Gây tranh cãi",
  consistency: "Ổn định",
  important_matches: "Trận cầu lớn",
  injury_proneness: "Dễ chấn thương",
  dirtiness: "Độ chơi bẩn",
  versatility: "Đa năng",
};

/**
 * 10 iconic football legends tuned with authentic FM attribute profiles
 * using ONLY verified canonical RAM keys.
 */
export const LEGEND_BLUEPRINTS: LegendBlueprint[] = [
  {
    id: "messi_2012",
    name: "Lionel Messi (2012 — 91 bàn)",
    era: "2011–2012 · FC Barcelona",
    archetype: "Số 10 Thiên tài / False 9",
    primaryPosition: "RW/AMC/ST",
    recommendedAge: 24,
    ca: 198,
    pa: 200,
    description:
      "Mùa giải siêu phàm 91 bàn thắng trong một năm dương lịch: trọng tâm siêu thấp, rê bóng dính chân, nhãn quan siêu thực và khả năng dứt điểm lạnh lùng bậc nhất lịch sử.",
    highlights: ["Rê bóng 20", "Dứt điểm 20", "Tầm nhìn 20", "Thăng bằng 20"],
    attributes: {
      dribbling: 20,
      technique: 20,
      finishing: 20,
      first_touch: 20,
      passing: 19,
      long_shots: 18,
      free_kick_taking: 18,
      penalty_taking: 17,
      crossing: 16,
      vision: 20,
      flair: 20,
      composure: 20,
      off_the_ball: 19,
      decisions: 19,
      anticipation: 19,
      determination: 18,
      teamwork: 16,
      agility: 20,
      balance: 20,
      acceleration: 19,
      pace: 18,
      stamina: 15,
      natural_fitness: 17,
    },
    hidden: {
      professionalism: 18,
      ambition: 19,
      pressure: 19,
      consistency: 19,
      importantMatches: 20,
      injuryProneness: 6,
      loyalty: 18,
      temperament: 17,
    },
    recommendedLanguages: ["Spanish", "Catalan", "English"],
  },
  {
    id: "cr7_2008",
    name: "Cristiano Ronaldo (2008 — Quả bóng Vàng)",
    era: "2007–2008 · Manchester United",
    archetype: "Sát thủ Cánh / Cỗ máy Toàn diện",
    primaryPosition: "LW/ST",
    recommendedAge: 23,
    ca: 196,
    pa: 200,
    description:
      "Phiên bản bùng nổ nhất về tốc độ, sức bật không tưởng, những cú đá phạt knuckleball sấm sét cùng khát khao chinh phục tuyệt đối 20/20.",
    highlights: ["Tốc độ 20", "Chạy chỗ 20", "Quyết tâm 20", "Bật cao 19"],
    attributes: {
      finishing: 19,
      long_shots: 19,
      technique: 19,
      dribbling: 18,
      heading: 19,
      first_touch: 18,
      free_kick_taking: 18,
      penalty_taking: 19,
      crossing: 16,
      passing: 15,
      off_the_ball: 20,
      determination: 20,
      flair: 19,
      composure: 18,
      anticipation: 18,
      decisions: 16,
      bravery: 17,
      pace: 20,
      acceleration: 19,
      jumping_reach: 19,
      stamina: 19,
      natural_fitness: 20,
      agility: 18,
      balance: 17,
      strength: 17,
    },
    hidden: {
      professionalism: 20,
      ambition: 20,
      pressure: 19,
      consistency: 19,
      importantMatches: 20,
      injuryProneness: 5,
      loyalty: 13,
      temperament: 12,
    },
    recommendedLanguages: ["Portuguese", "English", "Spanish"],
  },
  {
    id: "modric_2018",
    name: "Luka Modrić (2018 — Nhạc trưởng Croatia)",
    era: "2017–2018 · Real Madrid & Croatia",
    archetype: "Nhạc trưởng Điều tiết / Midfield Playmaker",
    primaryPosition: "MC/DM",
    recommendedAge: 26,
    ca: 188,
    pa: 192,
    description:
      "Chủ nhân Quả bóng Vàng 2018 với những đường chuyền má ngoài siêu hạng, khả năng thoát pressing bằng một nhịp chạm và nền tảng thể lực bền bỉ suốt 120 phút.",
    highlights: ["Chuyền bóng 20", "Tầm nhìn 19", "Bước một 19", "Chăm chỉ 19"],
    attributes: {
      passing: 20,
      technique: 19,
      first_touch: 19,
      dribbling: 17,
      long_shots: 17,
      tackling: 15,
      corners: 16,
      free_kick_taking: 15,
      vision: 19,
      decisions: 19,
      composure: 19,
      work_rate: 19,
      teamwork: 19,
      anticipation: 18,
      determination: 19,
      off_the_ball: 17,
      positioning: 16,
      flair: 17,
      concentration: 17,
      stamina: 19,
      agility: 18,
      balance: 18,
      natural_fitness: 19,
      acceleration: 15,
    },
    hidden: {
      professionalism: 20,
      ambition: 18,
      pressure: 19,
      consistency: 19,
      importantMatches: 19,
      injuryProneness: 6,
      loyalty: 18,
      temperament: 19,
    },
    recommendedLanguages: ["Croatian", "Spanish", "English"],
  },
  {
    id: "vandijk_2019",
    name: "Virgil van Dijk (2019 — Hòn đá tảng)",
    era: "2018–2019 · Liverpool FC",
    archetype: "Trung vệ Hiện đại / Thủ lĩnh",
    primaryPosition: "DC",
    recommendedAge: 25,
    ca: 190,
    pa: 194,
    description:
      "Bức tường thép gần như bất khả xâm phạm trong các pha 1v1 và không chiến, điềm tĩnh như băng và phát động tấn công bằng những đường chuyền vượt tuyến chuẩn xác.",
    highlights: ["Chọn vị trí 20", "Bật cao 20", "Sức mạnh 20", "Kèm người 19"],
    attributes: {
      marking: 19,
      tackling: 19,
      heading: 19,
      passing: 17,
      first_touch: 16,
      technique: 16,
      positioning: 20,
      composure: 19,
      concentration: 19,
      leadership: 19,
      anticipation: 19,
      decisions: 18,
      bravery: 18,
      determination: 18,
      teamwork: 17,
      jumping_reach: 20,
      strength: 20,
      pace: 17,
      acceleration: 16,
      balance: 18,
      stamina: 17,
      natural_fitness: 18,
    },
    hidden: {
      professionalism: 19,
      ambition: 18,
      pressure: 19,
      consistency: 19,
      importantMatches: 19,
      injuryProneness: 7,
      loyalty: 16,
      temperament: 18,
    },
    recommendedLanguages: ["Dutch", "English"],
  },
  {
    id: "buffon_2006",
    name: "Gianluigi Buffon (2006 — Người gác đền Thế kỷ)",
    era: "2005–2006 · Juventus & ĐT Ý",
    archetype: "Thủ môn Huyền thoại / Thủ lĩnh",
    primaryPosition: "GK",
    isGoalkeeper: true,
    recommendedAge: 26,
    ca: 192,
    pa: 196,
    description:
      "Biểu tượng khung gỗ World Cup 2006 với phản xạ không tưởng, khả năng khép góc 1v1 hoàn hảo, chỉ huy hàng thủ đẳng cấp thủ lĩnh 20/20.",
    highlights: ["Phản xạ 20", "Đối mặt 1v1 20", "Chọn vị trí 20", "Thủ lĩnh 20"],
    attributes: {
      reflexes: 20,
      handling: 19,
      one_on_ones: 20,
      command_of_area: 19,
      aerial_reach: 19,
      communication: 19,
      kicking: 15,
      throwing: 16,
      rushing_out: 16,
      punching: 12,
      eccentricity: 7,
      first_touch: 14,
      passing: 14,
      positioning: 20,
      concentration: 19,
      leadership: 20,
      anticipation: 19,
      composure: 19,
      decisions: 18,
      bravery: 19,
      determination: 19,
      agility: 18,
      jumping_reach: 17,
      balance: 16,
      natural_fitness: 19,
    },
    hidden: {
      professionalism: 19,
      ambition: 18,
      pressure: 20,
      consistency: 20,
      importantMatches: 20,
      injuryProneness: 6,
      loyalty: 20,
      temperament: 17,
    },
    recommendedLanguages: ["Italian", "English", "French"],
  },
  {
    id: "kante_2017",
    name: "N'Golo Kanté (2017 — Máy quét Vĩnh cửu)",
    era: "2016–2017 · Chelsea FC",
    archetype: "Tiền vệ Thu hồi bóng / Động cơ Vĩnh cửu",
    primaryPosition: "DM/MC",
    recommendedAge: 24,
    ca: 185,
    pa: 190,
    description:
      "70% Trái đất được bao phủ bởi nước, phần còn lại do N'Golo Kanté bao quát: đánh chặn không biết mệt, đọc tình huống sắc lẹm và tinh thần đồng đội tuyệt đối.",
    highlights: ["Thể lực 20", "Chăm chỉ 20", "Đồng đội 20", "Tắc bóng 19"],
    attributes: {
      tackling: 19,
      marking: 17,
      passing: 16,
      first_touch: 16,
      technique: 15,
      dribbling: 15,
      work_rate: 20,
      teamwork: 20,
      anticipation: 19,
      positioning: 18,
      concentration: 18,
      bravery: 18,
      determination: 19,
      decisions: 17,
      composure: 16,
      aggression: 15,
      stamina: 20,
      natural_fitness: 19,
      acceleration: 18,
      pace: 17,
      agility: 18,
      balance: 18,
    },
    hidden: {
      professionalism: 20,
      ambition: 16,
      pressure: 18,
      consistency: 19,
      importantMatches: 19,
      injuryProneness: 7,
      loyalty: 18,
      temperament: 20,
    },
    recommendedLanguages: ["French", "English"],
  },
  {
    id: "zidane_2002",
    name: "Zinedine Zidane (2002 — Nghệ sĩ Sân cỏ)",
    era: "2001–2002 · Real Madrid & ĐT Pháp",
    archetype: "Hộ công Nghệ sĩ / Maestro",
    primaryPosition: "AMC/MC",
    recommendedAge: 26,
    ca: 195,
    pa: 200,
    description:
      "Vũ công ballet trên sân cỏ với những pha xoay compa mượt mà, bước một chạm bóng như dán keo, nhãn quan tối thượng và bản lĩnh ghi bàn ở các trận chung kết.",
    highlights: ["Bước một 20", "Kỹ thuật 20", "Tầm nhìn 20", "Bình tĩnh 20"],
    attributes: {
      first_touch: 20,
      technique: 20,
      dribbling: 19,
      passing: 19,
      long_shots: 18,
      finishing: 16,
      heading: 16,
      free_kick_taking: 18,
      penalty_taking: 18,
      crossing: 16,
      vision: 20,
      flair: 20,
      composure: 20,
      decisions: 19,
      anticipation: 18,
      off_the_ball: 18,
      leadership: 18,
      determination: 18,
      teamwork: 17,
      balance: 19,
      strength: 17,
      agility: 17,
      stamina: 16,
      natural_fitness: 17,
    },
    hidden: {
      professionalism: 17,
      ambition: 19,
      pressure: 19,
      consistency: 18,
      importantMatches: 20,
      injuryProneness: 6,
      loyalty: 15,
      temperament: 11,
    },
    recommendedLanguages: ["French", "Spanish", "Italian"],
  },
  {
    id: "r9_1998",
    name: "Ronaldo Nazário R9 (1998 — Người ngoài hành tinh)",
    era: "1997–1998 · Inter Milan & ĐT Brazil",
    archetype: "Trung phong Toàn năng / Hiện tượng",
    primaryPosition: "ST",
    recommendedAge: 21,
    ca: 197,
    pa: 200,
    description:
      "Đỉnh cao tuyệt đối của vị trí tiền đạo cắm: bứt tốc kinh hoàng, rê bóng qua cả thủ môn ở tốc độ tối đa và dứt điểm sắc bén bằng cả hai chân.",
    highlights: ["Tốc độ 20", "Tăng tốc 20", "Rê bóng 20", "Dứt điểm 20"],
    attributes: {
      dribbling: 20,
      finishing: 20,
      technique: 19,
      first_touch: 19,
      long_shots: 16,
      passing: 15,
      heading: 15,
      penalty_taking: 17,
      flair: 20,
      composure: 19,
      off_the_ball: 19,
      anticipation: 18,
      decisions: 17,
      determination: 18,
      pace: 20,
      acceleration: 20,
      agility: 19,
      balance: 18,
      strength: 17,
      stamina: 15,
      natural_fitness: 15,
    },
    hidden: {
      professionalism: 15,
      ambition: 19,
      pressure: 19,
      consistency: 18,
      importantMatches: 20,
      injuryProneness: 10,
      loyalty: 13,
      temperament: 16,
    },
    recommendedLanguages: ["Portuguese", "Spanish", "Italian"],
  },
  {
    id: "kdb_2022",
    name: "Kevin De Bruyne (2022 — Vua Kiến tạo)",
    era: "2021–2022 · Manchester City",
    archetype: "Tiền vệ Kiến tạo Toàn năng / Channel Midfielder",
    primaryPosition: "MC/AMC",
    recommendedAge: 26,
    ca: 191,
    pa: 195,
    description:
      "Cỗ máy kiến tạo hiện đại hoàn hảo nhất: những đường căng ngang vòng cung xoáy chết chóc, chọc khe xé toang khối phòng ngự thấp và sút xa như đại bác bằng cả hai chân.",
    highlights: ["Chuyền bóng 20", "Tầm nhìn 20", "Tạt bóng 20", "Sút xa 19"],
    attributes: {
      passing: 20,
      crossing: 20,
      technique: 19,
      long_shots: 19,
      first_touch: 18,
      finishing: 17,
      dribbling: 16,
      free_kick_taking: 18,
      corners: 18,
      penalty_taking: 17,
      vision: 20,
      decisions: 19,
      work_rate: 18,
      flair: 18,
      off_the_ball: 18,
      anticipation: 18,
      composure: 18,
      teamwork: 18,
      determination: 18,
      stamina: 18,
      pace: 16,
      acceleration: 16,
      balance: 16,
      strength: 16,
      agility: 16,
    },
    hidden: {
      professionalism: 19,
      ambition: 19,
      pressure: 18,
      consistency: 18,
      importantMatches: 19,
      injuryProneness: 9,
      loyalty: 17,
      temperament: 16,
    },
    recommendedLanguages: ["Dutch", "English", "French", "German"],
  },
  {
    id: "quanghai_2019",
    name: "Nguyễn Quang Hải (Prime — Ngôi sao Đông Nam Á)",
    era: "2018–2019 · Hà Nội FC & ĐT Việt Nam",
    archetype: "Số 10 Kèo trái / Chuyên gia Đá phạt",
    primaryPosition: "AMC/RW",
    recommendedAge: 21,
    ca: 152,
    pa: 172,
    description:
      "Quả bóng Vàng Việt Nam thời kỳ đỉnh cao từ Thường Châu đến Asian Cup: cái chân trái ma thuật, siêu phẩm cầu vồng tuyết đá phạt hàng rào và khả năng xoay sở không gian hẹp.",
    highlights: ["Kỹ thuật 17", "Đá phạt 17", "Ngẫu hứng 17", "Bước một 16"],
    attributes: {
      technique: 17,
      free_kick_taking: 17,
      first_touch: 16,
      long_shots: 16,
      passing: 16,
      dribbling: 16,
      corners: 16,
      crossing: 15,
      finishing: 15,
      flair: 17,
      vision: 16,
      composure: 16,
      determination: 17,
      work_rate: 16,
      off_the_ball: 15,
      decisions: 15,
      anticipation: 15,
      teamwork: 16,
      agility: 16,
      balance: 16,
      stamina: 15,
      acceleration: 15,
      pace: 14,
      natural_fitness: 15,
    },
    hidden: {
      professionalism: 17,
      ambition: 18,
      pressure: 17,
      consistency: 16,
      importantMatches: 18,
      injuryProneness: 7,
      loyalty: 16,
      temperament: 17,
    },
    recommendedLanguages: ["Vietnamese", "English", "French"],
  },
];

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

/**
 * Clamp forge scale percentage strictly to `[60..100]`.
 */
export function clampScalePct(scalePct: number): number {
  if (!Number.isFinite(scalePct)) return LEGEND_SCALE_MAX;
  return Math.max(LEGEND_SCALE_MIN, Math.min(LEGEND_SCALE_MAX, Math.round(scalePct)));
}

/**
 * Scale a 1..20 base attribute by `scalePct` (clamped `60..100`), returning an integer in `1..20`.
 */
export function scaleAttributeValue(baseVal: number, scalePct: number): number {
  const safeBase = Number.isFinite(baseVal) ? baseVal : 1;
  const safeScale = clampScalePct(scalePct);
  const scaled = Math.round((safeBase * safeScale) / 100);
  return Math.max(1, Math.min(20, scaled));
}

/**
 * Classify a legend blueprint into its broad position filter group (`GK | DEF | MID | ATT`).
 */
export function getLegendPositionGroup(
  bp: LegendBlueprint
): Exclude<LegendPositionGroup, "ALL"> {
  if (bp.isGoalkeeper) return "GK";
  const pos = (bp.primaryPosition ?? "").toUpperCase();
  const firstToken = pos.split(/[/,\s-]+/).filter(Boolean)[0] ?? "";
  if (firstToken === "GK") return "GK";
  if (/^(DC|DL|DR|WBL|WBR|SW|CB|LB|RB|DEF)$/.test(firstToken)) return "DEF";
  if (/^(ST|CF|LW|RW|AML|AMR|FW|ATT)$/.test(firstToken)) return "ATT";
  return "MID";
}

/**
 * Compute default `LegendForgeOptions` when choosing a blueprint or changing scale preset.
 * Keeps `targetPa` at peak legend potential so 80% Wonderkid Prodigy retains elite ceiling.
 */
export function computeDefaultForgeOptions(
  bp: LegendBlueprint,
  scalePct = 100,
  overrides?: Partial<Pick<LegendForgeOptions, "applyHidden" | "applyLanguages">>
): LegendForgeOptions {
  const safeScale = clampScalePct(scalePct);
  const targetCa = clampInt((bp.ca * safeScale) / 100, 1, 200);
  const targetPa = Math.max(targetCa, clampInt(bp.pa, 1, 200));
  return {
    scalePct: safeScale,
    targetCa,
    targetPa,
    applyHidden: overrides?.applyHidden ?? true,
    applyLanguages: overrides?.applyLanguages ?? false,
  };
}

/**
 * Normalize user-supplied forge options:
 * - `scalePct` clamped `60..100`
 * - `targetCa` clamped `1..200`
 * - `targetPa` clamped `1..200` AND always enforced `>= targetCa`
 */
export function normalizeLegendForgeOptions(
  options: LegendForgeOptions
): LegendForgeOptions {
  const scalePct = clampScalePct(options.scalePct);
  const targetCa = clampInt(options.targetCa, 1, 200);
  const rawPa = clampInt(options.targetPa, 1, 200);
  const targetPa = Math.max(targetCa, rawPa);
  return {
    scalePct,
    targetCa,
    targetPa,
    applyHidden: Boolean(options.applyHidden),
    applyLanguages: Boolean(options.applyLanguages),
  };
}

/**
 * Compute scaled attributes, clamped CA/PA, canonical hidden traits, and exact RAM write count.
 */
export function computeScaledLegendPreview(
  bp: LegendBlueprint,
  options: LegendForgeOptions
): ScaledLegendPreview {
  const norm = normalizeLegendForgeOptions(options);
  const scaledAttrs: Record<string, number> = {};

  for (const [key, baseVal] of Object.entries(bp.attributes ?? {})) {
    if (!CANONICAL_PLAYER_RAM_KEYS.has(key)) continue;
    scaledAttrs[key] = scaleAttributeValue(baseVal, norm.scalePct);
  }

  const hidden: ScaledLegendHidden = {
    professionalism: clampInt(bp.hidden.professionalism, 1, 20),
    ambition: clampInt(bp.hidden.ambition, 1, 20),
    pressure: clampInt(bp.hidden.pressure, 1, 20),
    consistency: clampInt(bp.hidden.consistency, 1, 20),
    important_matches: clampInt(bp.hidden.importantMatches, 1, 20),
    injury_proneness: clampInt(bp.hidden.injuryProneness, 1, 20),
    loyalty: clampInt(bp.hidden.loyalty, 1, 20),
    temperament: clampInt(bp.hidden.temperament, 1, 20),
  };

  const attributeCount = Object.keys(scaledAttrs).length;
  const hiddenCount = Object.keys(hidden).length;
  const totalRamEdits = 2 + attributeCount + (norm.applyHidden ? hiddenCount : 0);

  return {
    blueprintId: bp.id,
    scalePct: norm.scalePct,
    targetCa: norm.targetCa,
    targetPa: norm.targetPa,
    attributes: scaledAttrs,
    hidden,
    applyHidden: norm.applyHidden,
    applyLanguages: norm.applyLanguages,
    attributeCount,
    hiddenCount,
    totalRamEdits,
  };
}

/**
 * Compute a clean before/after diff between a target player's current values
 * and the scaled legend preview.
 */
export function computeLegendForgeDiff(
  preview: ScaledLegendPreview,
  current?: {
    ca?: number;
    pa?: number;
    attributes?: Record<string, number>;
  }
): LegendForgeDiffSummary {
  const currAttrs = current?.attributes ?? {};
  const caBefore =
    typeof current?.ca === "number" && Number.isFinite(current.ca)
      ? Math.round(current.ca)
      : undefined;
  const paBefore =
    typeof current?.pa === "number" && Number.isFinite(current.pa)
      ? Math.round(current.pa)
      : undefined;

  let changedCount = 0;
  const caDelta = caBefore !== undefined ? preview.targetCa - caBefore : undefined;
  const paDelta = paBefore !== undefined ? preview.targetPa - paBefore : undefined;
  if (caDelta === undefined || caDelta !== 0) changedCount += 1;
  if (paDelta === undefined || paDelta !== 0) changedCount += 1;

  const attributes: LegendAttrDiffItem[] = Object.entries(preview.attributes).map(
    ([key, after]) => {
      const rawBefore = currAttrs[key];
      const before =
        typeof rawBefore === "number" && Number.isFinite(rawBefore)
          ? Math.round(rawBefore)
          : undefined;
      const delta = before !== undefined ? after - before : undefined;
      if (delta === undefined || delta !== 0) changedCount += 1;
      return {
        key,
        label: LEGEND_ATTR_LABELS_VI[key] ?? key,
        before,
        after,
        delta,
      };
    }
  );

  const hidden: LegendAttrDiffItem[] = Object.entries(preview.hidden).map(
    ([key, after]) => {
      const rawBefore = currAttrs[key];
      const before =
        typeof rawBefore === "number" && Number.isFinite(rawBefore)
          ? Math.round(rawBefore)
          : undefined;
      const delta = before !== undefined ? after - before : undefined;
      if (preview.applyHidden && (delta === undefined || delta !== 0)) {
        changedCount += 1;
      }
      return {
        key,
        label: LEGEND_ATTR_LABELS_VI[key] ?? key,
        before,
        after,
        delta,
      };
    }
  );

  return {
    caBefore,
    caAfter: preview.targetCa,
    caDelta,
    paBefore,
    paAfter: preview.targetPa,
    paDelta,
    attributes,
    hidden,
    changedCount,
  };
}

/**
 * Build Direct RAM batch edits (`RamDirectBatchEdit[]`) for `POST /api/ram/batch`
 * using ONLY verified canonical `RamFieldRegistry` keys with `mode: "set"`.
 */
export function buildLegendRamEdits(
  target: LegendForgeTarget,
  bp: LegendBlueprint,
  options: LegendForgeOptions
): RamDirectBatchEdit[] {
  if (!target || !bp) return [];
  const uid = Number.isFinite(target.uid) ? Math.trunc(target.uid) : 0;
  let refKey = (target.refKey ?? "").trim();
  if (!refKey && uid > 0) {
    refKey =
      typeof target.dbIndex === "number" &&
      Number.isFinite(target.dbIndex) &&
      target.dbIndex >= 0
        ? `p_${uid}_${Math.trunc(target.dbIndex)}`
        : `p_${uid}`;
  }
  if (uid <= 0 && !refKey) return [];

  const preview = computeScaledLegendPreview(bp, options);
  const keyPrefix = refKey || `uid_${uid}`;
  const edits: RamDirectBatchEdit[] = [];

  const pushCanonicalEdit = (canonicalKey: string, val: number): void => {
    const meta = CANONICAL_RAM_FIELD_META[canonicalKey];
    if (!meta) return;
    edits.push({
      key: `${keyPrefix}::${meta.key}`,
      refKey,
      uid,
      sectionGroup: meta.sectionGroup,
      path: meta.path,
      name: meta.key,
      value: String(val),
      mode: "set",
    });
  };

  // 1. CA & PA (PA guaranteed >= CA)
  pushCanonicalEdit("ca", preview.targetCa);
  pushCanonicalEdit("pa", preview.targetPa);

  // 2. Core Technical / GK / Mental / Physical Attributes
  for (const [attrKey, val] of Object.entries(preview.attributes)) {
    pushCanonicalEdit(attrKey, val);
  }

  // 3. Optional Elite Hidden & Personality Attributes
  if (preview.applyHidden) {
    for (const [hiddenKey, val] of Object.entries(preview.hidden)) {
      pushCanonicalEdit(hiddenKey, val);
    }
  }

  return edits;
}

/**
 * Build read-only `RamDirectBatchEdit[]` to snapshot a target player's current values
 * for the keys affected by `bp` (for instant before/after diff preview).
 */
export function buildLegendRamReadRequests(
  target: LegendForgeTarget,
  bp: LegendBlueprint
): RamDirectBatchEdit[] {
  if (!target || !bp) return [];
  const uid = Number.isFinite(target.uid) ? Math.trunc(target.uid) : 0;
  const refKey = (target.refKey ?? "").trim() || (uid > 0 ? `p_${uid}` : "");
  if (uid <= 0 && !refKey) return [];

  const keys = new Set<string>(["ca", "pa"]);
  for (const k of Object.keys(bp.attributes ?? {})) {
    if (CANONICAL_PLAYER_RAM_KEYS.has(k)) keys.add(k);
  }
  const hiddenKeys = [
    "professionalism",
    "ambition",
    "pressure",
    "consistency",
    "important_matches",
    "injury_proneness",
    "loyalty",
    "temperament",
  ];
  for (const k of hiddenKeys) keys.add(k);

  const edits: RamDirectBatchEdit[] = [];
  for (const k of keys) {
    const meta = CANONICAL_RAM_FIELD_META[k];
    if (!meta) continue;
    edits.push({
      key: meta.key,
      refKey,
      uid,
      sectionGroup: meta.sectionGroup,
      path: meta.path,
      name: meta.key,
      value: "",
      mode: "read",
    });
  }
  return edits;
}

// Bilingual English <-> Vietnamese language name aliases for resolving FM27 RAM languages
const LANGUAGE_MATCH_ALIASES: Readonly<Record<string, readonly string[]>> = {
  english: ["english", "tieng anh", "anh"],
  spanish: ["spanish", "tieng tay ban nha", "tay ban nha"],
  catalan: ["catalan", "tieng catalan", "tieng catala"],
  portuguese: ["portuguese", "tieng bo dao nha", "bo dao nha"],
  croatian: ["croatian", "tieng croatia", "croatia"],
  dutch: ["dutch", "tieng ha lan", "ha lan"],
  italian: ["italian", "tieng y", "tieng italia", "italia"],
  french: ["french", "tieng phap", "phap"],
  german: ["german", "tieng duc", "duc"],
  vietnamese: ["vietnamese", "tieng viet", "viet nam"],
};

/**
 * Resolve blueprint `recommendedLanguages` against live FM27 `RamLanguageEntry[]`
 * across both English and Vietnamese game localizations.
 */
export function matchRecommendedLanguages(
  recommended: readonly string[],
  ramLanguages: readonly RamLanguageEntry[]
): RamLanguageEntry[] {
  if (!Array.isArray(recommended) || recommended.length === 0) return [];
  if (!Array.isArray(ramLanguages) || ramLanguages.length === 0) return [];

  const indexed = ramLanguages.map((lang) => ({
    entry: lang,
    norm: normalizeSearch(lang.name),
  }));

  const matched: RamLanguageEntry[] = [];
  const seenDbIdx = new Set<number>();

  for (const rawTarget of recommended) {
    const targetNorm = normalizeSearch(rawTarget);
    if (!targetNorm) continue;
    const aliases = LANGUAGE_MATCH_ALIASES[targetNorm] ?? [targetNorm];

    // Prefer exact alias match first, then clean substring match
    let found = indexed.find((item) => aliases.includes(item.norm));
    if (!found) {
      found = indexed.find((item) =>
        aliases.some(
          (alias) =>
            alias.length >= 4 &&
            (item.norm === alias ||
              item.norm.startsWith(`${alias} `) ||
              item.norm.endsWith(` ${alias}`))
        )
      );
    }

    if (found && !seenDbIdx.has(found.entry.dbIndex)) {
      seenDbIdx.add(found.entry.dbIndex);
      matched.push(found.entry);
    }
  }

  return matched;
}
