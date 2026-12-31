import type {
  EntityResponse,
  FieldItem,
  RamDirectBatchEdit,
} from "../types";
import {
  effectivePotential,
  isGoalkeeperEntity,
  isRecommendedCaField,
} from "./fieldMeta";
import { normalizeBoolString, normalizeSearch } from "./text";

// ============================================================================
// FM27 Studio — Bulk Edit, Clone & Player Template Engine
// Canonical attribute / position catalogs 100% aligned with HybridRamEngine.cs
// ============================================================================

export const RAM_GROUP_PLAYER = "PlayerAttributeSections";
export const RAM_PATH_ABILITY = "Chỉ số > Chỉ số chính > Năng lực";
export const RAM_PATH_TECH = "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật";
export const RAM_PATH_SET_PIECE =
  "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật > Tình huống cố định";
export const RAM_PATH_MENTAL =
  "Chỉ số > Chỉ số chính > Chỉ số chính > Tinh thần";
export const RAM_PATH_PHYSICAL =
  "Chỉ số > Chỉ số chính > Chỉ số chính > Thể chất";
export const RAM_PATH_GK = "Chỉ số > Chỉ số chính > Chỉ số chính > Thủ môn";
export const RAM_PATH_POSITION = "Chỉ số > Vị trí";
export const RAM_PATH_HIDDEN = "Chỉ số > Chỉ số ẩn > Chỉ số ẩn > Chung";

export type TemplateAttrGroupKey =
  | "technical"
  | "goalkeeping"
  | "mental"
  | "physical"
  | "hidden";

export interface TemplateAttrSpec {
  key: string;
  labelVi: string;
  labelEn: string;
  ramName: string;
  ramPath: string;
  sectionGroup: string;
  group: TemplateAttrGroupKey;
  aliases: readonly string[];
  inverted?: boolean;
}

export interface TemplatePositionSpec {
  code: string;
  ramKey: string;
  labelVi: string;
  shortVi: string;
  labelEn: string;
  ramName: string;
  ramPath: string;
  sectionGroup: string;
  x: number;
  y: number;
  aliases: readonly string[];
}

export interface PlayerTemplate {
  id: string;
  name: string;
  isGoalkeeper: boolean;
  ca: number;
  pa: number;
  syncCaToRca: boolean;
  attributes: Record<string, number>;
  positions: Record<string, number>;
  traits: string[];
  sourcePlayerName?: string;
  createdAt: string;
  updatedAt: string;
  builtIn?: boolean;
}

export interface CloneSections {
  attributes: boolean;
  hidden: boolean;
  positions: boolean;
  caPa: boolean;
  traits: boolean;
}

export interface CloneRamSpec {
  name: string;
  sectionGroup: string;
  path: string;
  value: string;
}

export interface CloneTraitSpec {
  name: string;
  value: string;
}

export interface ClonePlan {
  ramSpecs: CloneRamSpec[];
  traitNames: CloneTraitSpec[];
}

// ----------------------------------------------------------------------------
// 1. Canonical Attribute Catalog (TEMPLATE_ATTR_GROUPS)
// ----------------------------------------------------------------------------

const TECHNICAL_ATTRS: readonly TemplateAttrSpec[] = [
  {
    key: "corners",
    labelVi: "Phạt góc",
    labelEn: "Corners",
    ramName: "Phạt góc",
    ramPath: RAM_PATH_SET_PIECE,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "technical",
    aliases: ["phat goc", "corners", "corner"],
  },
  {
    key: "crossing",
    labelVi: "Tạt bóng",
    labelEn: "Crossing",
    ramName: "Tạt bóng",
    ramPath: RAM_PATH_TECH,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "technical",
    aliases: ["tat bong", "crossing"],
  },
  {
    key: "dribbling",
    labelVi: "Rê bóng",
    labelEn: "Dribbling",
    ramName: "Rê bóng",
    ramPath: RAM_PATH_TECH,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "technical",
    aliases: ["re bong", "dribbling"],
  },
  {
    key: "finishing",
    labelVi: "Dứt điểm",
    labelEn: "Finishing",
    ramName: "Dứt điểm",
    ramPath: RAM_PATH_TECH,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "technical",
    aliases: ["dut diem", "finishing"],
  },
  {
    key: "first_touch",
    labelVi: "Bước một",
    labelEn: "First Touch",
    ramName: "Bước một",
    ramPath: RAM_PATH_TECH,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "technical",
    aliases: ["buoc mot", "do buoc mot", "first touch", "first_touch"],
  },
  {
    key: "free_kick_taking",
    labelVi: "Đá phạt",
    labelEn: "Free Kick Taking",
    ramName: "Đá phạt",
    ramPath: RAM_PATH_SET_PIECE,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "technical",
    aliases: ["da phat", "free kick taking", "free kicks", "free_kick_taking"],
  },
  {
    key: "heading",
    labelVi: "Đánh đầu",
    labelEn: "Heading",
    ramName: "Đánh đầu",
    ramPath: RAM_PATH_TECH,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "technical",
    aliases: ["danh dau", "heading"],
  },
  {
    key: "long_shots",
    labelVi: "Sút xa",
    labelEn: "Long Shots",
    ramName: "Sút xa",
    ramPath: RAM_PATH_TECH,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "technical",
    aliases: ["sut xa", "long shots", "long_shots"],
  },
  {
    key: "long_throws",
    labelVi: "Ném biên",
    labelEn: "Long Throws",
    ramName: "Ném biên",
    ramPath: RAM_PATH_SET_PIECE,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "technical",
    aliases: ["nem bien", "long throws", "long_throws"],
  },
  {
    key: "marking",
    labelVi: "Kèm người",
    labelEn: "Marking",
    ramName: "Kèm người",
    ramPath: RAM_PATH_TECH,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "technical",
    aliases: ["kem nguoi", "marking"],
  },
  {
    key: "passing",
    labelVi: "Chuyền bóng",
    labelEn: "Passing",
    ramName: "Chuyền bóng",
    ramPath: RAM_PATH_TECH,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "technical",
    aliases: ["chuyen bong", "passing"],
  },
  {
    key: "penalty_taking",
    labelVi: "Đá phạt đền",
    labelEn: "Penalty Taking",
    ramName: "Đá phạt đền",
    ramPath: RAM_PATH_SET_PIECE,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "technical",
    aliases: ["da phat den", "phat den", "penalty taking", "penalties", "penalty_taking"],
  },
  {
    key: "tackling",
    labelVi: "Tắc bóng",
    labelEn: "Tackling",
    ramName: "Tắc bóng",
    ramPath: RAM_PATH_TECH,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "technical",
    aliases: ["tac bong", "xoac bong", "tackling"],
  },
  {
    key: "technique",
    labelVi: "Kỹ thuật",
    labelEn: "Technique",
    ramName: "Kỹ thuật",
    ramPath: RAM_PATH_TECH,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "technical",
    aliases: ["ky thuat", "technique"],
  },
];

const GOALKEEPING_ATTRS: readonly TemplateAttrSpec[] = [
  {
    key: "aerial_reach",
    labelVi: "Tầm với trên không",
    labelEn: "Aerial Reach",
    ramName: "Tầm với trên không",
    ramPath: RAM_PATH_GK,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "goalkeeping",
    aliases: ["tam voi tren khong", "xu ly bong bong", "aerial reach", "aerial_reach"],
  },
  {
    key: "command_of_area",
    labelVi: "Chỉ huy vòng cấm",
    labelEn: "Command of Area",
    ramName: "Chỉ huy vòng cấm",
    ramPath: RAM_PATH_GK,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "goalkeeping",
    aliases: ["chi huy vong cam", "command of area", "command_of_area"],
  },
  {
    key: "communication",
    labelVi: "Giao tiếp",
    labelEn: "Communication",
    ramName: "Giao tiếp",
    ramPath: RAM_PATH_GK,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "goalkeeping",
    aliases: ["giao tiep", "communication"],
  },
  {
    key: "eccentricity",
    labelVi: "Độ lập dị",
    labelEn: "Eccentricity",
    ramName: "Độ lập dị",
    ramPath: RAM_PATH_GK,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "goalkeeping",
    aliases: ["do lap di", "lap di", "eccentricity"],
  },
  {
    key: "first_touch",
    labelVi: "Bước một",
    labelEn: "First Touch",
    ramName: "Bước một",
    ramPath: RAM_PATH_GK,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "goalkeeping",
    aliases: ["buoc mot", "do buoc mot", "first touch", "first_touch"],
  },
  {
    key: "handling",
    labelVi: "Bắt bóng",
    labelEn: "Handling",
    ramName: "Bắt bóng",
    ramPath: RAM_PATH_GK,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "goalkeeping",
    aliases: ["bat bong", "handling"],
  },
  {
    key: "kicking",
    labelVi: "Phát bóng",
    labelEn: "Kicking",
    ramName: "Phát bóng",
    ramPath: RAM_PATH_GK,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "goalkeeping",
    aliases: ["phat bong", "kicking"],
  },
  {
    key: "one_on_ones",
    labelVi: "Đối mặt 1v1",
    labelEn: "One on Ones",
    ramName: "Đối mặt",
    ramPath: RAM_PATH_GK,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "goalkeeping",
    aliases: ["doi mat", "1 doi 1", "mot doi mot", "doi mat 1v1", "one on ones", "one_on_ones"],
  },
  {
    key: "passing",
    labelVi: "Chuyền bóng",
    labelEn: "Passing",
    ramName: "Chuyền bóng",
    ramPath: RAM_PATH_GK,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "goalkeeping",
    aliases: ["chuyen bong", "passing"],
  },
  {
    key: "punching",
    labelVi: "Đấm bóng",
    labelEn: "Punching",
    ramName: "Đấm bóng (Xu hướng)",
    ramPath: RAM_PATH_GK,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "goalkeeping",
    aliases: [
      "dam bong (xu huong)",
      "dam bong",
      "xu huong dam bong",
      "punching (tendency)",
      "punching tendency",
      "tendency to punch",
      "punching",
    ],
  },
  {
    key: "reflexes",
    labelVi: "Phản xạ",
    labelEn: "Reflexes",
    ramName: "Phản xạ",
    ramPath: RAM_PATH_GK,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "goalkeeping",
    aliases: ["phan xa", "reflexes", "reflex"],
  },
  {
    key: "rushing_out",
    labelVi: "Băng ra",
    labelEn: "Rushing Out",
    ramName: "Băng ra (Xu hướng)",
    ramPath: RAM_PATH_GK,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "goalkeeping",
    aliases: [
      "bang ra (xu huong)",
      "bang ra",
      "xu huong bang ra",
      "rushing out (tendency)",
      "rushing out tendency",
      "rushing out",
      "rushing_out",
    ],
  },
  {
    key: "throwing",
    labelVi: "Ném bóng",
    labelEn: "Throwing",
    ramName: "Ném bóng",
    ramPath: RAM_PATH_GK,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "goalkeeping",
    aliases: ["nem bong", "throwing"],
  },
];

const MENTAL_ATTRS: readonly TemplateAttrSpec[] = [
  {
    key: "aggression",
    labelVi: "Quyết liệt",
    labelEn: "Aggression",
    ramName: "Quyết liệt",
    ramPath: RAM_PATH_MENTAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "mental",
    aliases: ["quyet liet", "aggression"],
  },
  {
    key: "anticipation",
    labelVi: "Phán đoán",
    labelEn: "Anticipation",
    ramName: "Phán đoán",
    ramPath: RAM_PATH_MENTAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "mental",
    aliases: ["phan doan", "anticipation"],
  },
  {
    key: "bravery",
    labelVi: "Dũng cảm",
    labelEn: "Bravery",
    ramName: "Dũng cảm",
    ramPath: RAM_PATH_MENTAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "mental",
    aliases: ["dung cam", "bravery"],
  },
  {
    key: "composure",
    labelVi: "Bình tĩnh",
    labelEn: "Composure",
    ramName: "Bình tĩnh",
    ramPath: RAM_PATH_MENTAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "mental",
    aliases: ["binh tinh", "composure"],
  },
  {
    key: "concentration",
    labelVi: "Tập trung",
    labelEn: "Concentration",
    ramName: "Tập trung",
    ramPath: RAM_PATH_MENTAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "mental",
    aliases: ["tap trung", "concentration"],
  },
  {
    key: "decisions",
    labelVi: "Ra quyết định",
    labelEn: "Decisions",
    ramName: "Ra quyết định",
    ramPath: RAM_PATH_MENTAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "mental",
    aliases: ["ra quyet dinh", "quyet dinh", "decisions"],
  },
  {
    key: "determination",
    labelVi: "Quyết tâm",
    labelEn: "Determination",
    ramName: "Quyết tâm",
    ramPath: RAM_PATH_MENTAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "mental",
    aliases: ["quyet tam", "determination"],
  },
  {
    key: "flair",
    labelVi: "Ngẫu hứng",
    labelEn: "Flair",
    ramName: "Ngẫu hứng",
    ramPath: RAM_PATH_MENTAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "mental",
    aliases: ["ngau hung", "dot bien", "flair"],
  },
  {
    key: "leadership",
    labelVi: "Thủ lĩnh",
    labelEn: "Leadership",
    ramName: "Thủ lĩnh",
    ramPath: RAM_PATH_MENTAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "mental",
    aliases: ["thu linh", "lanh dao", "leadership"],
  },
  {
    key: "off_the_ball",
    labelVi: "Chạy chỗ",
    labelEn: "Off the Ball",
    ramName: "Chạy chỗ",
    ramPath: RAM_PATH_MENTAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "mental",
    aliases: ["chay cho", "di chuyen khong bong", "off the ball", "movement", "off_the_ball"],
  },
  {
    key: "positioning",
    labelVi: "Chọn vị trí",
    labelEn: "Positioning",
    ramName: "Chọn vị trí",
    ramPath: RAM_PATH_MENTAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "mental",
    aliases: ["chon vi tri", "positioning"],
  },
  {
    key: "teamwork",
    labelVi: "Tinh thần đồng đội",
    labelEn: "Teamwork",
    ramName: "Tinh thần đồng đội",
    ramPath: RAM_PATH_MENTAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "mental",
    aliases: ["tinh than dong doi", "dong doi", "teamwork"],
  },
  {
    key: "vision",
    labelVi: "Tầm nhìn",
    labelEn: "Vision",
    ramName: "Tầm nhìn",
    ramPath: RAM_PATH_MENTAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "mental",
    aliases: ["tam nhin", "vision"],
  },
  {
    key: "work_rate",
    labelVi: "Chăm chỉ",
    labelEn: "Work Rate",
    ramName: "Chăm chỉ",
    ramPath: RAM_PATH_MENTAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "mental",
    aliases: ["cham chi", "nang no", "can cu", "work rate", "work_rate"],
  },
];

const PHYSICAL_ATTRS: readonly TemplateAttrSpec[] = [
  {
    key: "acceleration",
    labelVi: "Tăng tốc",
    labelEn: "Acceleration",
    ramName: "Tăng tốc",
    ramPath: RAM_PATH_PHYSICAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "physical",
    aliases: ["tang toc", "acceleration"],
  },
  {
    key: "agility",
    labelVi: "Linh hoạt",
    labelEn: "Agility",
    ramName: "Linh hoạt",
    ramPath: RAM_PATH_PHYSICAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "physical",
    aliases: ["linh hoat", "kheo leo", "agility"],
  },
  {
    key: "balance",
    labelVi: "Thăng bằng",
    labelEn: "Balance",
    ramName: "Thăng bằng",
    ramPath: RAM_PATH_PHYSICAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "physical",
    aliases: ["thang bang", "balance"],
  },
  {
    key: "jumping_reach",
    labelVi: "Bật cao",
    labelEn: "Jumping Reach",
    ramName: "Khả năng bật cao",
    ramPath: RAM_PATH_PHYSICAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "physical",
    aliases: ["kha nang bat cao", "bat cao", "bat nhay", "nhay", "jumping reach", "jumping_reach"],
  },
  {
    key: "natural_fitness",
    labelVi: "Thể lực tự nhiên",
    labelEn: "Natural Fitness",
    ramName: "Thể lực tự nhiên",
    ramPath: RAM_PATH_PHYSICAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "physical",
    aliases: ["the luc tu nhien", "the trang tu nhien", "natural fitness", "natural_fitness"],
  },
  {
    key: "pace",
    labelVi: "Tốc độ",
    labelEn: "Pace",
    ramName: "Tốc độ",
    ramPath: RAM_PATH_PHYSICAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "physical",
    aliases: ["toc do", "pace"],
  },
  {
    key: "stamina",
    labelVi: "Thể lực",
    labelEn: "Stamina",
    ramName: "Thể lực",
    ramPath: RAM_PATH_PHYSICAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "physical",
    aliases: ["the luc", "suc ben", "stamina"],
  },
  {
    key: "strength",
    labelVi: "Sức mạnh",
    labelEn: "Strength",
    ramName: "Sức mạnh",
    ramPath: RAM_PATH_PHYSICAL,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "physical",
    aliases: ["suc manh", "strength"],
  },
];

const HIDDEN_ATTRS: readonly TemplateAttrSpec[] = [
  {
    key: "consistency",
    labelVi: "Sự ổn định",
    labelEn: "Consistency",
    ramName: "Sự ổn định",
    ramPath: RAM_PATH_HIDDEN,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "hidden",
    aliases: ["su on dinh", "on dinh", "consistency"],
  },
  {
    key: "important_matches",
    labelVi: "Trận cầu lớn",
    labelEn: "Important Matches",
    ramName: "Các trận cầu quan trọng",
    ramPath: RAM_PATH_HIDDEN,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "hidden",
    aliases: [
      "cac tran cau quan trong",
      "tran cau quan trong",
      "tran cau lon",
      "important matches",
      "important_matches",
    ],
  },
  {
    key: "professionalism",
    labelVi: "Sự chuyên nghiệp",
    labelEn: "Professionalism",
    ramName: "Sự chuyên nghiệp",
    ramPath: RAM_PATH_HIDDEN,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "hidden",
    aliases: ["su chuyen nghiep", "chuyen nghiep", "professionalism"],
  },
  {
    key: "ambition",
    labelVi: "Tham vọng",
    labelEn: "Ambition",
    ramName: "Tham vọng",
    ramPath: RAM_PATH_HIDDEN,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "hidden",
    aliases: ["tham vong", "ambition"],
  },
  {
    key: "loyalty",
    labelVi: "Lòng trung thành",
    labelEn: "Loyalty",
    ramName: "Lòng trung thành",
    ramPath: RAM_PATH_HIDDEN,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "hidden",
    aliases: ["long trung thanh", "trung thanh", "loyalty"],
  },
  {
    key: "injury_proneness",
    labelVi: "Dễ chấn thương",
    labelEn: "Injury Proneness",
    ramName: "Khả năng chấn thương",
    ramPath: RAM_PATH_HIDDEN,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "hidden",
    aliases: [
      "kha nang chan thuong",
      "de chan thuong",
      "injury proneness",
      "injury_proneness",
    ],
    inverted: true,
  },
];

// Additional hidden attributes recognized during full Player Clone
const EXTRA_CLONE_HIDDEN_ATTRS: readonly TemplateAttrSpec[] = [
  {
    key: "adaptability",
    labelVi: "Khả năng thích nghi",
    labelEn: "Adaptability",
    ramName: "Khả năng thích nghi",
    ramPath: RAM_PATH_HIDDEN,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "hidden",
    aliases: ["kha nang thich nghi", "thich nghi", "adaptability"],
  },
  {
    key: "pressure",
    labelVi: "Áp lực",
    labelEn: "Pressure",
    ramName: "Áp lực",
    ramPath: RAM_PATH_HIDDEN,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "hidden",
    aliases: ["ap luc", "pressure"],
  },
  {
    key: "sportsmanship",
    labelVi: "Tinh thần thể thao",
    labelEn: "Sportsmanship",
    ramName: "Tinh thần thể thao",
    ramPath: RAM_PATH_HIDDEN,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "hidden",
    aliases: ["tinh than the thao", "sportsmanship"],
  },
  {
    key: "temperament",
    labelVi: "Khí chất",
    labelEn: "Temperament",
    ramName: "Khí chất",
    ramPath: RAM_PATH_HIDDEN,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "hidden",
    aliases: ["khi chat", "temperament"],
  },
  {
    key: "controversy",
    labelVi: "Gây tranh cãi",
    labelEn: "Controversy",
    ramName: "Gây tranh cãi",
    ramPath: RAM_PATH_HIDDEN,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "hidden",
    aliases: ["gay tranh cai", "tranh cai", "controversy"],
    inverted: true,
  },
  {
    key: "dirtiness",
    labelVi: "Độ chơi bẩn",
    labelEn: "Dirtiness",
    ramName: "Độ chơi bẩn",
    ramPath: RAM_PATH_HIDDEN,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "hidden",
    aliases: ["do choi ban", "choi ban", "dirtiness"],
    inverted: true,
  },
  {
    key: "versatility",
    labelVi: "Đa năng",
    labelEn: "Versatility",
    ramName: "Đa năng",
    ramPath: RAM_PATH_HIDDEN,
    sectionGroup: RAM_GROUP_PLAYER,
    group: "hidden",
    aliases: ["da nang", "versatility"],
  },
];

export const TEMPLATE_ATTR_GROUPS: Readonly<
  Record<TemplateAttrGroupKey, readonly TemplateAttrSpec[]>
> = {
  technical: TECHNICAL_ATTRS,
  goalkeeping: GOALKEEPING_ATTRS,
  mental: MENTAL_ATTRS,
  physical: PHYSICAL_ATTRS,
  hidden: HIDDEN_ATTRS,
};

// ----------------------------------------------------------------------------
// 2. Canonical Position Catalog (TEMPLATE_POSITIONS)
// ----------------------------------------------------------------------------

export const TEMPLATE_POSITIONS: readonly TemplatePositionSpec[] = [
  {
    code: "GK",
    ramKey: "pos_gk",
    labelVi: "Thủ môn",
    shortVi: "TM",
    labelEn: "Goalkeeper",
    ramName: "Goalkeeper",
    ramPath: RAM_PATH_POSITION,
    sectionGroup: RAM_GROUP_PLAYER,
    x: 50,
    y: 90,
    aliases: ["gk", "goalkeeper", "goal keeper", "thu mon", "pos_gk"],
  },
  {
    code: "DL",
    ramKey: "pos_dl",
    labelVi: "Hậu vệ trái",
    shortVi: "HVT",
    labelEn: "Defender (Left)",
    ramName: "Hậu vệ trái",
    ramPath: RAM_PATH_POSITION,
    sectionGroup: RAM_GROUP_PLAYER,
    x: 18,
    y: 74,
    aliases: ["dl", "d l", "defender left", "defender (left)", "left back", "hau ve trai", "pos_dl"],
  },
  {
    code: "DC",
    ramKey: "pos_dc",
    labelVi: "Trung vệ",
    shortVi: "TV",
    labelEn: "Defender (Centre)",
    ramName: "Hậu vệ trung tâm",
    ramPath: RAM_PATH_POSITION,
    sectionGroup: RAM_GROUP_PLAYER,
    x: 50,
    y: 76,
    aliases: [
      "dc",
      "d c",
      "cb",
      "defender centre",
      "defender center",
      "defender central",
      "defender (centre)",
      "defender (center)",
      "central defender",
      "hau ve trung tam",
      "trung ve",
      "pos_dc",
    ],
  },
  {
    code: "DR",
    ramKey: "pos_dr",
    labelVi: "Hậu vệ phải",
    shortVi: "HVP",
    labelEn: "Defender (Right)",
    ramName: "Hậu vệ phải",
    ramPath: RAM_PATH_POSITION,
    sectionGroup: RAM_GROUP_PLAYER,
    x: 82,
    y: 74,
    aliases: ["dr", "d r", "defender right", "defender (right)", "right back", "hau ve phai", "pos_dr"],
  },
  {
    code: "WBL",
    ramKey: "pos_wbl",
    labelVi: "Hậu vệ cánh trái",
    shortVi: "WB T",
    labelEn: "Wing Back (Left)",
    ramName: "Hậu vệ cánh trái",
    ramPath: RAM_PATH_POSITION,
    sectionGroup: RAM_GROUP_PLAYER,
    x: 16,
    y: 59,
    aliases: [
      "wbl",
      "wb l",
      "wing back left",
      "wing back (left)",
      "wingback left",
      "hau ve canh trai",
      "hau ve bien trai",
      "hau ve bien tan cong trai",
      "pos_wbl",
    ],
  },
  {
    code: "DM",
    ramKey: "pos_dm",
    labelVi: "Tiền vệ phòng ngự",
    shortVi: "DM",
    labelEn: "Defensive Midfielder",
    ramName: "DM",
    ramPath: RAM_PATH_POSITION,
    sectionGroup: RAM_GROUP_PLAYER,
    x: 50,
    y: 61,
    aliases: [
      "dm",
      "dmc",
      "dm c",
      "defensive midfielder",
      "defensive midfielder centre",
      "defensive midfielder center",
      "tien ve phong ngu",
      "tien ve tru",
      "pos_dm",
    ],
  },
  {
    code: "WBR",
    ramKey: "pos_wbr",
    labelVi: "Hậu vệ cánh phải",
    shortVi: "WB P",
    labelEn: "Wing Back (Right)",
    ramName: "Hậu vệ cánh phải",
    ramPath: RAM_PATH_POSITION,
    sectionGroup: RAM_GROUP_PLAYER,
    x: 84,
    y: 59,
    aliases: [
      "wbr",
      "wb r",
      "wing back right",
      "wing back (right)",
      "wingback right",
      "hau ve canh phai",
      "hau ve bien phai",
      "hau ve bien tan cong phai",
      "pos_wbr",
    ],
  },
  {
    code: "ML",
    ramKey: "pos_ml",
    labelVi: "Tiền vệ trái",
    shortVi: "TV T",
    labelEn: "Midfielder (Left)",
    ramName: "Tiền vệ trái",
    ramPath: RAM_PATH_POSITION,
    sectionGroup: RAM_GROUP_PLAYER,
    x: 18,
    y: 44,
    aliases: ["ml", "m l", "lm", "midfielder left", "midfielder (left)", "tien ve trai", "pos_ml"],
  },
  {
    code: "MC",
    ramKey: "pos_mc",
    labelVi: "Tiền vệ trung tâm",
    shortVi: "MC",
    labelEn: "Midfielder (Centre)",
    ramName: "Tiền vệ trung tâm",
    ramPath: RAM_PATH_POSITION,
    sectionGroup: RAM_GROUP_PLAYER,
    x: 50,
    y: 45,
    aliases: [
      "mc",
      "m c",
      "cm",
      "midfielder centre",
      "midfielder center",
      "midfielder central",
      "midfielder (centre)",
      "midfielder (center)",
      "central midfielder",
      "tien ve trung tam",
      "pos_mc",
    ],
  },
  {
    code: "MR",
    ramKey: "pos_mr",
    labelVi: "Tiền vệ phải",
    shortVi: "TV P",
    labelEn: "Midfielder (Right)",
    ramName: "Tiền vệ phải",
    ramPath: RAM_PATH_POSITION,
    sectionGroup: RAM_GROUP_PLAYER,
    x: 82,
    y: 44,
    aliases: ["mr", "m r", "rm", "midfielder right", "midfielder (right)", "tien ve phai", "pos_mr"],
  },
  {
    code: "AML",
    ramKey: "pos_aml",
    labelVi: "Tiền vệ công trái",
    shortVi: "AML",
    labelEn: "Attacking Midfielder (Left)",
    ramName: "Tiền vệ tấn công trái",
    ramPath: RAM_PATH_POSITION,
    sectionGroup: RAM_GROUP_PLAYER,
    x: 18,
    y: 28,
    aliases: [
      "aml",
      "am l",
      "lw",
      "attacking midfielder left",
      "attacking midfielder (left)",
      "left winger",
      "tien ve tan cong trai",
      "tien ve cong trai",
      "tien dao canh trai",
      "pos_aml",
    ],
  },
  {
    code: "AMC",
    ramKey: "pos_amc",
    labelVi: "Tiền vệ công giữa",
    shortVi: "AMC",
    labelEn: "Attacking Midfielder (Centre)",
    ramName: "Tiền vệ tấn công trung tâm",
    ramPath: RAM_PATH_POSITION,
    sectionGroup: RAM_GROUP_PLAYER,
    x: 50,
    y: 28,
    aliases: [
      "amc",
      "am c",
      "cam",
      "attacking midfielder centre",
      "attacking midfielder center",
      "attacking midfielder central",
      "attacking midfielder (centre)",
      "attacking midfielder (center)",
      "attacking midfielder",
      "tien ve tan cong trung tam",
      "tien ve tan cong giua",
      "tien ve cong trung tam",
      "pos_amc",
    ],
  },
  {
    code: "AMR",
    ramKey: "pos_amr",
    labelVi: "Tiền vệ công phải",
    shortVi: "AMR",
    labelEn: "Attacking Midfielder (Right)",
    ramName: "Tiền vệ tấn công phải",
    ramPath: RAM_PATH_POSITION,
    sectionGroup: RAM_GROUP_PLAYER,
    x: 82,
    y: 28,
    aliases: [
      "amr",
      "am r",
      "rw",
      "attacking midfielder right",
      "attacking midfielder (right)",
      "right winger",
      "tien ve tan cong phai",
      "tien ve cong phai",
      "tien dao canh phai",
      "pos_amr",
    ],
  },
  {
    code: "ST",
    ramKey: "pos_st",
    labelVi: "Tiền đạo cắm",
    shortVi: "ST",
    labelEn: "Striker (Centre)",
    ramName: "Tiền đạo",
    ramPath: RAM_PATH_POSITION,
    sectionGroup: RAM_GROUP_PLAYER,
    x: 50,
    y: 12,
    aliases: [
      "st",
      "stc",
      "st c",
      "cf",
      "striker",
      "striker centre",
      "striker center",
      "striker (centre)",
      "striker (center)",
      "tien dao",
      "tien dao cam",
      "pos_st",
    ],
  },
];

// Curated FM27 Player Traits (Vietnamese UI label + English search keywords)
export interface CuratedPlayerTrait {
  name: string;
  enName: string;
  category: "Tấn công" | "Chuyền & Kiến thiết" | "Di chuyển" | "Phòng ngự" | "Thủ môn & Khác";
}

export const COMMON_PLAYER_TRAITS: readonly CuratedPlayerTrait[] = [
  { name: "Đặt lòng chính xác", enName: "Places Shots", category: "Tấn công" },
  { name: "Sút xoáy", enName: "Curls Ball", category: "Tấn công" },
  { name: "Dứt điểm uy lực", enName: "Shoots With Power", category: "Tấn công" },
  { name: "Lốp bóng qua thủ môn", enName: "Likes To Lob Keeper", category: "Tấn công" },
  { name: "Dứt điểm một chạm", enName: "Attempts First Time Shots", category: "Tấn công" },
  { name: "Sút xa từ cự ly rộng", enName: "Shoots From Distance", category: "Tấn công" },
  { name: "Qua người thủ môn khi đối mặt", enName: "Likes To Round Keeper", category: "Tấn công" },
  { name: "Sút phạt uy lực", enName: "Hits Free Kicks With Power", category: "Tấn công" },
  { name: "Chuyền chọc khe thường xuyên", enName: "Tries Killer Balls Often", category: "Chuyền & Kiến thiết" },
  { name: "Điều tiết nhịp độ", enName: "Dictates Tempo", category: "Chuyền & Kiến thiết" },
  { name: "Chơi bật tường 1-2", enName: "Plays One-Twos", category: "Chuyền & Kiến thiết" },
  { name: "Chuyển cánh dài", enName: "Switches Ball To Other Flank", category: "Chuyền & Kiến thiết" },
  { name: "Chuyền ngắn đơn giản", enName: "Plays Short Simple Passes", category: "Chuyền & Kiến thiết" },
  { name: "Chơi bóng dài phát động tấn công", enName: "Tries Long Range Passes", category: "Chuyền & Kiến thiết" },
  { name: "Ưa chuyền hơn dứt điểm", enName: "Looks For Pass Rather Than Attempting To Score", category: "Chuyền & Kiến thiết" },
  { name: "Phá bẫy việt vị", enName: "Likes To Try To Beat Offside Trap", category: "Di chuyển" },
  { name: "Cắt vào trong từ cánh trái", enName: "Cuts Inside From Left Wing", category: "Di chuyển" },
  { name: "Cắt vào trong từ cánh phải", enName: "Cuts Inside From Right Wing", category: "Di chuyển" },
  { name: "Bám biên", enName: "Hugs Line", category: "Di chuyển" },
  { name: "Lùi sâu nhận bóng", enName: "Comes Deep To Get Ball", category: "Di chuyển" },
  { name: "Xâm nhập vòng cấm muộn", enName: "Arrives Late In Opponent's Area", category: "Di chuyển" },
  { name: "Băng lên mọi lúc có thể", enName: "Gets Forward Whenever Possible", category: "Di chuyển" },
  { name: "Rê bóng xuyên trung lộ", enName: "Runs With Ball Through Centre", category: "Di chuyển" },
  { name: "Tăng tốc dọc biên trái", enName: "Runs With Ball Down Left", category: "Di chuyển" },
  { name: "Tăng tốc dọc biên phải", enName: "Runs With Ball Down Right", category: "Di chuyển" },
  { name: "Đẩy bóng vượt đối thủ bằng tốc độ", enName: "Knocks Ball Past Opponent", category: "Di chuyển" },
  { name: "Giữ bóng làm tường", enName: "Plays With Back To Goal", category: "Di chuyển" },
  { name: "Xoạc bóng quyết liệt", enName: "Dives Into Tackles", category: "Phòng ngự" },
  { name: "Tránh xoạc bóng", enName: "Does Not Dive Into Tackles", category: "Phòng ngự" },
  { name: "Kèm sát đối phương", enName: "Marks Opponent Tightly", category: "Phòng ngự" },
  { name: "Luôn giữ vị trí phòng ngự", enName: "Stays Back At All Times", category: "Phòng ngự" },
  { name: "Ném biên xa uy lực", enName: "Possesses Long Flat Throw", category: "Thủ môn & Khác" },
  { name: "Phát động phản công nhanh bằng tay", enName: "Uses Long Throw To Start Counter Attacks", category: "Thủ môn & Khác" },
  { name: "Tránh dùng chân không thuận", enName: "Avoids Using Weaker Foot", category: "Thủ môn & Khác" },
  { name: "Dùng má ngoài chân thuận", enName: "Tries To Play Way Out Of Trouble", category: "Thủ môn & Khác" },
];

// ----------------------------------------------------------------------------
// 3. Fast Canonical Lookup Indexes
// ----------------------------------------------------------------------------

const OUTFIELD_ATTR_BY_KEY = new Map<string, TemplateAttrSpec>();
const GK_ATTR_BY_KEY = new Map<string, TemplateAttrSpec>();
const HIDDEN_CLONE_ATTR_BY_KEY = new Map<string, TemplateAttrSpec>();
const POSITION_BY_KEY = new Map<string, TemplatePositionSpec>();
const POSITION_BY_ALIAS = new Map<string, TemplatePositionSpec>();

const OUTFIELD_ONLY_KEYS = new Set<string>(
  TECHNICAL_ATTRS.filter((a) => a.key !== "first_touch" && a.key !== "passing").map(
    (a) => a.key
  )
);

const GK_ONLY_KEYS = new Set<string>(
  GOALKEEPING_ATTRS.filter(
    (a) => a.key !== "first_touch" && a.key !== "passing"
  ).map((a) => a.key)
);

const ALL_HIDDEN_KEYS = new Set<string>([
  ...HIDDEN_ATTRS.map((a) => a.key),
  ...EXTRA_CLONE_HIDDEN_ATTRS.map((a) => a.key),
]);

for (const spec of [
  ...TECHNICAL_ATTRS,
  ...MENTAL_ATTRS,
  ...PHYSICAL_ATTRS,
  ...HIDDEN_ATTRS,
  ...EXTRA_CLONE_HIDDEN_ATTRS,
]) {
  OUTFIELD_ATTR_BY_KEY.set(spec.key, spec);
}

for (const spec of [
  ...GOALKEEPING_ATTRS,
  ...MENTAL_ATTRS,
  ...PHYSICAL_ATTRS,
  ...HIDDEN_ATTRS,
  ...EXTRA_CLONE_HIDDEN_ATTRS,
]) {
  GK_ATTR_BY_KEY.set(spec.key, spec);
}

for (const spec of [...HIDDEN_ATTRS, ...EXTRA_CLONE_HIDDEN_ATTRS]) {
  HIDDEN_CLONE_ATTR_BY_KEY.set(spec.key, spec);
}

const ATTR_BY_ALIAS_OUTFIELD = new Map<string, TemplateAttrSpec>();
const ATTR_BY_ALIAS_GK = new Map<string, TemplateAttrSpec>();
const HIDDEN_BY_ALIAS = new Map<string, TemplateAttrSpec>();

function registerAttrAliases(
  target: Map<string, TemplateAttrSpec>,
  spec: TemplateAttrSpec
): void {
  target.set(spec.key.toLowerCase(), spec);
  target.set(normalizeSearch(spec.labelVi), spec);
  target.set(normalizeSearch(spec.labelEn), spec);
  target.set(normalizeSearch(spec.ramName), spec);
  for (const a of spec.aliases) {
    const norm = normalizeSearch(a);
    if (norm) target.set(norm, spec);
  }
}

for (const spec of [...TECHNICAL_ATTRS, ...MENTAL_ATTRS, ...PHYSICAL_ATTRS]) {
  registerAttrAliases(ATTR_BY_ALIAS_OUTFIELD, spec);
}
for (const spec of [...GOALKEEPING_ATTRS, ...MENTAL_ATTRS, ...PHYSICAL_ATTRS]) {
  registerAttrAliases(ATTR_BY_ALIAS_GK, spec);
}
for (const spec of [...HIDDEN_ATTRS, ...EXTRA_CLONE_HIDDEN_ATTRS]) {
  registerAttrAliases(HIDDEN_BY_ALIAS, spec);
}

function normalizePosAlias(raw: string): string {
  return normalizeSearch(raw)
    .replace(/[()[\]{}\-_/.,:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

for (const pos of TEMPLATE_POSITIONS) {
  POSITION_BY_KEY.set(pos.ramKey, pos);
  POSITION_BY_KEY.set(pos.code.toLowerCase(), pos);
  POSITION_BY_KEY.set(pos.code, pos);
  POSITION_BY_ALIAS.set(normalizePosAlias(pos.ramKey), pos);
  POSITION_BY_ALIAS.set(normalizePosAlias(pos.code), pos);
  POSITION_BY_ALIAS.set(normalizePosAlias(pos.ramName), pos);
  POSITION_BY_ALIAS.set(normalizePosAlias(pos.labelVi), pos);
  POSITION_BY_ALIAS.set(normalizePosAlias(pos.labelEn), pos);
  for (const a of pos.aliases) {
    const norm = normalizePosAlias(a);
    if (norm) POSITION_BY_ALIAS.set(norm, pos);
  }
}

export function getTemplateAttrSpec(
  key: string,
  isGoalkeeper = false
): TemplateAttrSpec | undefined {
  if (!key) return undefined;
  const k = key.trim().toLowerCase();
  if (isGoalkeeper) {
    return GK_ATTR_BY_KEY.get(k) ?? OUTFIELD_ATTR_BY_KEY.get(k);
  }
  return OUTFIELD_ATTR_BY_KEY.get(k) ?? GK_ATTR_BY_KEY.get(k);
}

export function getTemplatePositionSpec(
  keyOrCode: string
): TemplatePositionSpec | undefined {
  if (!keyOrCode) return undefined;
  const trimmed = keyOrCode.trim();
  return (
    POSITION_BY_KEY.get(trimmed) ??
    POSITION_BY_KEY.get(trimmed.toLowerCase()) ??
    POSITION_BY_ALIAS.get(normalizePosAlias(trimmed))
  );
}

// ----------------------------------------------------------------------------
// 4. Deterministic Weighted FM-Style RCA Estimator (1..200)
// ----------------------------------------------------------------------------

const OUTFIELD_RCA_WEIGHTS: Readonly<Record<string, number>> = {
  // High-cost Physicals
  pace: 1.85,
  acceleration: 1.85,
  agility: 1.55,
  stamina: 1.55,
  strength: 1.5,
  jumping_reach: 1.5,
  balance: 1.3,
  natural_fitness: 0.25,
  // Core Mentals
  decisions: 1.65,
  anticipation: 1.5,
  composure: 1.45,
  positioning: 1.4,
  off_the_ball: 1.4,
  vision: 1.4,
  concentration: 1.3,
  work_rate: 1.2,
  teamwork: 1.15,
  aggression: 0.45,
  bravery: 0.45,
  flair: 0.45,
  determination: 0.25,
  leadership: 0.3,
  // Outfield Technicals
  passing: 1.45,
  first_touch: 1.45,
  technique: 1.4,
  dribbling: 1.4,
  finishing: 1.4,
  tackling: 1.4,
  marking: 1.4,
  crossing: 1.15,
  heading: 1.25,
  long_shots: 1.0,
  corners: 0.4,
  free_kick_taking: 0.45,
  penalty_taking: 0.35,
  long_throws: 0.35,
};

const GK_RCA_WEIGHTS: Readonly<Record<string, number>> = {
  // High-cost GK core
  reflexes: 1.9,
  handling: 1.8,
  aerial_reach: 1.65,
  command_of_area: 1.6,
  one_on_ones: 1.65,
  kicking: 1.45,
  communication: 1.4,
  throwing: 1.2,
  first_touch: 1.15,
  passing: 1.15,
  rushing_out: 0.45,
  punching: 0.35,
  eccentricity: 0.25,
  // GK Mentals
  positioning: 1.65,
  concentration: 1.55,
  anticipation: 1.5,
  decisions: 1.55,
  composure: 1.35,
  vision: 0.9,
  teamwork: 0.85,
  bravery: 0.65,
  leadership: 0.45,
  determination: 0.25,
  work_rate: 0.35,
  aggression: 0.3,
  flair: 0.25,
  off_the_ball: 0.2,
  // GK Physicals
  agility: 1.7,
  jumping_reach: 1.45,
  balance: 1.2,
  strength: 1.2,
  acceleration: 1.15,
  pace: 0.95,
  stamina: 0.8,
  natural_fitness: 0.25,
};

const POSITION_BONUS_ATTRS: Readonly<Record<string, readonly string[]>> = {
  pos_st: ["finishing", "off_the_ball", "composure", "heading", "acceleration", "pace"],
  pos_aml: ["dribbling", "pace", "acceleration", "crossing", "finishing", "agility"],
  pos_amr: ["dribbling", "pace", "acceleration", "crossing", "finishing", "agility"],
  pos_amc: ["vision", "passing", "first_touch", "technique", "decisions", "off_the_ball"],
  pos_mc: ["passing", "vision", "decisions", "stamina", "first_touch", "teamwork"],
  pos_ml: ["crossing", "dribbling", "pace", "stamina", "work_rate"],
  pos_mr: ["crossing", "dribbling", "pace", "stamina", "work_rate"],
  pos_dm: ["positioning", "tackling", "anticipation", "passing", "decisions", "stamina"],
  pos_dc: ["marking", "tackling", "positioning", "heading", "jumping_reach", "strength"],
  pos_dl: ["tackling", "positioning", "pace", "stamina", "crossing", "marking"],
  pos_dr: ["tackling", "positioning", "pace", "stamina", "crossing", "marking"],
  pos_wbl: ["pace", "acceleration", "stamina", "crossing", "tackling", "work_rate"],
  pos_wbr: ["pace", "acceleration", "stamina", "crossing", "tackling", "work_rate"],
};

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

/**
 * Deterministic FM-style Recommended Current Ability (RCA) estimator (1..200).
 * Uses weighted Physical / Mental / Technical-or-GK loads + position weighting.
 * Hidden attributes never inflate RCA (matching FM27's CA budget engine).
 */
export function computeRecommendedCa(
  attributes: Record<string, number>,
  positions: Record<string, number> = {},
  isGoalkeeper = false
): number {
  if (!attributes || typeof attributes !== "object") return 1;

  // Normalize position ratings map
  const normPos: Record<string, number> = {};
  let naturalCount = 0;
  for (const [rawKey, rawVal] of Object.entries(positions ?? {})) {
    const spec = getTemplatePositionSpec(rawKey);
    if (!spec || !Number.isFinite(rawVal) || rawVal <= 0) continue;
    const clamped = clampInt(rawVal, 1, 20);
    normPos[spec.ramKey] = clamped;
    if (clamped >= 18) naturalCount += 1;
  }

  // Build position-specific bonus multiplier map for outfielders
  const bonusAttrs = new Set<string>();
  if (!isGoalkeeper) {
    for (const [posKey, rating] of Object.entries(normPos)) {
      if (rating >= 15 && POSITION_BONUS_ATTRS[posKey]) {
        for (const attrKey of POSITION_BONUS_ATTRS[posKey]) {
          bonusAttrs.add(attrKey);
        }
      }
    }
  }

  const weights = isGoalkeeper ? GK_RCA_WEIGHTS : OUTFIELD_RCA_WEIGHTS;
  let weightedSum = 0;
  let weightTotal = 0;
  let activeCount = 0;

  for (const [rawKey, rawVal] of Object.entries(attributes)) {
    const key = rawKey.trim().toLowerCase();
    if (!Number.isFinite(rawVal) || Math.round(rawVal) <= 0) continue;
    // Hidden attributes do not consume CA in FM
    if (ALL_HIDDEN_KEYS.has(key)) continue;
    // Exclude irrelevant role-exclusive attributes
    if (isGoalkeeper && OUTFIELD_ONLY_KEYS.has(key)) continue;
    if (!isGoalkeeper && GK_ONLY_KEYS.has(key)) continue;

    const val = clampInt(rawVal, 1, 20);
    let w = weights[key] ?? 1.0;
    if (!isGoalkeeper && bonusAttrs.has(key)) {
      w *= 1.2;
    }
    weightedSum += val * w;
    weightTotal += w;
    activeCount += 1;
  }

  if (activeCount === 0 || weightTotal <= 0) {
    return 1;
  }

  const weightedAvg = weightedSum / weightTotal;
  // Multi-position versatility carries a small CA surcharge (max +4)
  const versatilityBonus =
    !isGoalkeeper && naturalCount >= 3 ? Math.min(4, (naturalCount - 2) * 1.5) : 0;

  // Calibrated FM curve: avg 1 -> ~6, avg 10 -> ~100, avg 15 -> ~153, avg 18 -> ~185, avg 20 -> 200
  const estimated = (weightedAvg - 1) * 10.5 + 6 + versatilityBonus;
  return clampInt(estimated, 1, 200);
}

// ----------------------------------------------------------------------------
// 5. Built-in Starter Templates + localStorage CRUD
// ----------------------------------------------------------------------------

export const PLAYER_TEMPLATES_STORAGE_KEY = "fm27_studio_player_templates_v1";

const BUILTIN_TIMESTAMP = "2026-01-01T00:00:00.000Z";

function makeBuiltInTemplate(params: {
  id: string;
  name: string;
  isGoalkeeper: boolean;
  pa: number;
  attributes: Record<string, number>;
  positions: Record<string, number>;
  traits: string[];
}): PlayerTemplate {
  const rca = computeRecommendedCa(
    params.attributes,
    params.positions,
    params.isGoalkeeper
  );
  return {
    id: params.id,
    name: params.name,
    isGoalkeeper: params.isGoalkeeper,
    ca: rca,
    pa: Math.max(rca, params.pa),
    syncCaToRca: true,
    attributes: { ...params.attributes },
    positions: { ...params.positions },
    traits: [...params.traits],
    createdAt: BUILTIN_TIMESTAMP,
    updatedAt: BUILTIN_TIMESTAMP,
    builtIn: true,
  };
}

export const BUILT_IN_PLAYER_TEMPLATES: readonly PlayerTemplate[] = [
  makeBuiltInTemplate({
    id: "tpl_builtin_worldclass_playmaker",
    name: "Tiền vệ kiến thiết đẳng cấp (World-class Playmaker)",
    isGoalkeeper: false,
    pa: 188,
    positions: {
      pos_mc: 20,
      pos_amc: 19,
      pos_dm: 15,
    },
    attributes: {
      // Technical
      corners: 16,
      crossing: 15,
      dribbling: 17,
      finishing: 13,
      first_touch: 19,
      free_kick_taking: 16,
      heading: 9,
      long_shots: 15,
      long_throws: 8,
      marking: 11,
      passing: 19,
      penalty_taking: 15,
      tackling: 12,
      technique: 19,
      // Mental
      aggression: 11,
      anticipation: 17,
      bravery: 12,
      composure: 18,
      concentration: 16,
      decisions: 18,
      determination: 16,
      flair: 18,
      leadership: 14,
      off_the_ball: 17,
      positioning: 14,
      teamwork: 18,
      vision: 19,
      work_rate: 16,
      // Physical
      acceleration: 15,
      agility: 17,
      balance: 17,
      jumping_reach: 10,
      natural_fitness: 16,
      pace: 14,
      stamina: 16,
      strength: 12,
      // Hidden
      consistency: 17,
      important_matches: 17,
      professionalism: 17,
      ambition: 16,
      loyalty: 14,
      injury_proneness: 5,
    },
    traits: [
      "Chuyền chọc khe thường xuyên",
      "Điều tiết nhịp độ",
      "Chơi bật tường 1-2",
    ],
  }),
  makeBuiltInTemplate({
    id: "tpl_builtin_elite_striker",
    name: "Tiền đạo sát thủ (Elite Striker)",
    isGoalkeeper: false,
    pa: 190,
    positions: {
      pos_st: 20,
      pos_aml: 15,
      pos_amr: 15,
    },
    attributes: {
      // Technical
      corners: 9,
      crossing: 12,
      dribbling: 17,
      finishing: 19,
      first_touch: 17,
      free_kick_taking: 13,
      heading: 16,
      long_shots: 15,
      long_throws: 7,
      marking: 6,
      passing: 14,
      penalty_taking: 17,
      tackling: 7,
      technique: 17,
      // Mental
      aggression: 13,
      anticipation: 18,
      bravery: 14,
      composure: 19,
      concentration: 15,
      decisions: 16,
      determination: 17,
      flair: 16,
      leadership: 12,
      off_the_ball: 19,
      positioning: 8,
      teamwork: 14,
      vision: 14,
      work_rate: 15,
      // Physical
      acceleration: 18,
      agility: 17,
      balance: 16,
      jumping_reach: 16,
      natural_fitness: 17,
      pace: 18,
      stamina: 15,
      strength: 16,
      // Hidden
      consistency: 17,
      important_matches: 18,
      professionalism: 17,
      ambition: 18,
      loyalty: 13,
      injury_proneness: 5,
    },
    traits: [
      "Đặt lòng chính xác",
      "Phá bẫy việt vị",
      "Dứt điểm một chạm",
    ],
  }),
  makeBuiltInTemplate({
    id: "tpl_builtin_ball_playing_cb",
    name: "Trung vệ thép (Ball-Playing CB)",
    isGoalkeeper: false,
    pa: 185,
    positions: {
      pos_dc: 20,
      pos_dm: 14,
    },
    attributes: {
      // Technical
      corners: 7,
      crossing: 10,
      dribbling: 12,
      finishing: 8,
      first_touch: 15,
      free_kick_taking: 9,
      heading: 18,
      long_shots: 9,
      long_throws: 11,
      marking: 18,
      passing: 16,
      penalty_taking: 12,
      tackling: 18,
      technique: 15,
      // Mental
      aggression: 16,
      anticipation: 18,
      bravery: 17,
      composure: 17,
      concentration: 17,
      decisions: 17,
      determination: 17,
      flair: 9,
      leadership: 16,
      off_the_ball: 10,
      positioning: 18,
      teamwork: 16,
      vision: 14,
      work_rate: 15,
      // Physical
      acceleration: 15,
      agility: 14,
      balance: 16,
      jumping_reach: 18,
      natural_fitness: 17,
      pace: 16,
      stamina: 15,
      strength: 18,
      // Hidden
      consistency: 18,
      important_matches: 17,
      professionalism: 18,
      ambition: 16,
      loyalty: 15,
      injury_proneness: 4,
    },
    traits: [
      "Chơi bóng dài phát động tấn công",
      "Kèm sát đối phương",
    ],
  }),
  makeBuiltInTemplate({
    id: "tpl_builtin_sweeper_keeper",
    name: "Thủ môn phát động (Ball-Playing GK)",
    isGoalkeeper: true,
    pa: 184,
    positions: {
      pos_gk: 20,
    },
    attributes: {
      // Goalkeeping
      aerial_reach: 17,
      command_of_area: 17,
      communication: 16,
      eccentricity: 10,
      first_touch: 15,
      handling: 17,
      kicking: 17,
      one_on_ones: 18,
      passing: 16,
      punching: 11,
      reflexes: 18,
      rushing_out: 17,
      throwing: 16,
      // Mental
      aggression: 10,
      anticipation: 17,
      bravery: 16,
      composure: 17,
      concentration: 17,
      decisions: 17,
      determination: 16,
      flair: 8,
      leadership: 15,
      off_the_ball: 6,
      positioning: 17,
      teamwork: 15,
      vision: 15,
      work_rate: 13,
      // Physical
      acceleration: 14,
      agility: 17,
      balance: 15,
      jumping_reach: 16,
      natural_fitness: 17,
      pace: 13,
      stamina: 13,
      strength: 14,
      // Hidden
      consistency: 18,
      important_matches: 17,
      professionalism: 18,
      ambition: 16,
      loyalty: 15,
      injury_proneness: 4,
    },
    traits: ["Phát động phản công nhanh bằng tay"],
  }),
];

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

const memoryFallbackStore = new Map<string, string>();

function getSafeStorage(): StorageLike {
  try {
    if (
      typeof globalThis !== "undefined" &&
      "localStorage" in globalThis &&
      globalThis.localStorage != null &&
      typeof globalThis.localStorage.getItem === "function" &&
      typeof globalThis.localStorage.setItem === "function"
    ) {
      return globalThis.localStorage;
    }
  } catch {
    // Restricted storage context — fall through to in-memory map
  }
  return {
    getItem: (k) => memoryFallbackStore.get(k) ?? null,
    setItem: (k, v) => {
      memoryFallbackStore.set(k, v);
    },
    removeItem: (k) => {
      memoryFallbackStore.delete(k);
    },
  };
}

function cloneTemplate(tpl: PlayerTemplate): PlayerTemplate {
  return {
    ...tpl,
    attributes: { ...(tpl.attributes ?? {}) },
    positions: { ...(tpl.positions ?? {}) },
    traits: Array.isArray(tpl.traits) ? [...tpl.traits] : [],
  };
}

function sanitizeTemplate(raw: unknown): PlayerTemplate | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<PlayerTemplate>;
  if (typeof obj.id !== "string" || !obj.id.trim()) return null;
  if (typeof obj.name !== "string" || !obj.name.trim()) return null;

  const isGoalkeeper = Boolean(obj.isGoalkeeper);
  const attributes: Record<string, number> = {};
  if (obj.attributes && typeof obj.attributes === "object") {
    for (const [k, v] of Object.entries(obj.attributes)) {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0) {
        attributes[k] = clampInt(n, 0, 20);
      }
    }
  }

  const positions: Record<string, number> = {};
  if (obj.positions && typeof obj.positions === "object") {
    for (const [k, v] of Object.entries(obj.positions)) {
      const spec = getTemplatePositionSpec(k);
      const n = Number(v);
      if (spec && Number.isFinite(n) && n >= 0) {
        positions[spec.ramKey] = clampInt(n, 0, 20);
      }
    }
  }

  const traits = Array.isArray(obj.traits)
    ? Array.from(
        new Set(
          obj.traits
            .filter((t): t is string => typeof t === "string")
            .map((t) => t.trim())
            .filter(Boolean)
        )
      )
    : [];

  const syncCaToRca = Boolean(obj.syncCaToRca);
  const rca = computeRecommendedCa(attributes, positions, isGoalkeeper);
  const ca = syncCaToRca
    ? rca
    : clampInt(Number(obj.ca ?? rca) || 1, 1, 200);
  const pa = clampInt(Number(obj.pa ?? Math.max(ca, 150)) || 1, 1, 200);
  const nowIso = new Date().toISOString();

  return {
    id: obj.id.trim(),
    name: obj.name.trim(),
    isGoalkeeper,
    ca,
    pa,
    syncCaToRca,
    attributes,
    positions,
    traits,
    ...(typeof obj.sourcePlayerName === "string" && obj.sourcePlayerName.trim()
      ? { sourcePlayerName: obj.sourcePlayerName.trim() }
      : {}),
    createdAt:
      typeof obj.createdAt === "string" && obj.createdAt
        ? obj.createdAt
        : nowIso,
    updatedAt:
      typeof obj.updatedAt === "string" && obj.updatedAt
        ? obj.updatedAt
        : nowIso,
    ...(obj.builtIn ? { builtIn: true } : {}),
  };
}

export function createBlankPlayerTemplate(isGoalkeeper = false): PlayerTemplate {
  const nowIso = new Date().toISOString();
  return {
    id: `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: "",
    isGoalkeeper,
    ca: 140,
    pa: 170,
    syncCaToRca: true,
    attributes: {},
    positions: isGoalkeeper ? { pos_gk: 20 } : {},
    traits: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function loadPlayerTemplates(): PlayerTemplate[] {
  const storage = getSafeStorage();
  try {
    const raw = storage.getItem(PLAYER_TEMPLATES_STORAGE_KEY);
    if (raw === null) {
      return BUILT_IN_PLAYER_TEMPLATES.map(cloneTemplate);
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return BUILT_IN_PLAYER_TEMPLATES.map(cloneTemplate);
    }
    const list: PlayerTemplate[] = [];
    for (const entry of parsed) {
      const clean = sanitizeTemplate(entry);
      if (clean) list.push(clean);
    }
    return list;
  } catch {
    return BUILT_IN_PLAYER_TEMPLATES.map(cloneTemplate);
  }
}

export function savePlayerTemplates(templates: PlayerTemplate[]): void {
  const storage = getSafeStorage();
  const cleanList: PlayerTemplate[] = [];
  for (const tpl of templates) {
    const clean = sanitizeTemplate(tpl);
    if (clean) cleanList.push(clean);
  }
  try {
    storage.setItem(PLAYER_TEMPLATES_STORAGE_KEY, JSON.stringify(cleanList));
  } catch {
    // Quota exceeded or disabled storage — ignore gracefully
  }
}

export function upsertPlayerTemplate(
  template: PlayerTemplate
): PlayerTemplate[] {
  const current = loadPlayerTemplates();
  const nowIso = new Date().toISOString();
  const idx = current.findIndex((t) => t.id === template.id);

  const prepared: PlayerTemplate = {
    ...cloneTemplate(template),
    id:
      template.id?.trim() ||
      `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: template.name?.trim() || "Mẫu cầu thủ mới",
    createdAt:
      idx >= 0 ? current[idx].createdAt : template.createdAt || nowIso,
    updatedAt: nowIso,
  };

  const clean = sanitizeTemplate(prepared) ?? prepared;
  const next =
    idx >= 0
      ? current.map((t, i) => (i === idx ? clean : t))
      : [clean, ...current];

  savePlayerTemplates(next);
  return next;
}

export function deletePlayerTemplate(id: string): PlayerTemplate[] {
  const current = loadPlayerTemplates();
  const next = current.filter((t) => t.id !== id);
  savePlayerTemplates(next);
  return next;
}

// ----------------------------------------------------------------------------
// 6. Entity Parser ("Start from player" & "Clone from player")
// ----------------------------------------------------------------------------

const STAFF_PATH_EXCLUDE_RX =
  /(huan luyen|coaching|kien thuc|knowledge|y te|medical|xu huong|tendenc|vai tro nhan vien|staff role|nhan vien|staff)/i;
const POSITION_PATH_RX = /(vi tri|position|chan thuan|preferred foot)/i;
const HIDDEN_PATH_RX = /(chi so an|hidden)/i;
const TRAIT_PATH_RX = /(dac diem|trait)/i;
const FITNESS_PATH_RX =
  /(^|>)\s*(the luc|fitness|condition|tinh trang|the trang)\s*$/i;
const PHYSICAL_PATH_RX = /(the chat|physical)/i;

const LEFT_FOOT_RX = /^(chan trai|left foot)$/i;
const RIGHT_FOOT_RX = /^(chan phai|right foot)$/i;

function isStaffField(f: FieldItem): boolean {
  if (f.group === "StaffDetailsSections") return true;
  return STAFF_PATH_EXCLUDE_RX.test(normalizeSearch(f.path));
}

function parseFieldInt(f: FieldItem): number | null {
  const n = parseFloat((f.value ?? "").trim());
  if (!Number.isFinite(n)) return null;
  return Math.round(n);
}

function isPlayerCaField(f: FieldItem): boolean {
  if (isStaffField(f) || isRecommendedCaField(f)) return false;
  const normName = normalizeSearch(f.name);
  if (/\b(potential|tiem nang|pa|danh gia|judg\w*)\b/i.test(normName)) {
    return false;
  }
  return /^(nang luc hien tai|kha nang hien tai|current ability|ca|diem ca)$/i.test(
    normName
  );
}

function isPlayerPaField(f: FieldItem): boolean {
  if (isStaffField(f) || isRecommendedCaField(f)) return false;
  const normName = normalizeSearch(f.name);
  if (/\b(danh gia|judg\w*)\b/i.test(normName)) return false;
  return /^(tiem nang|nang luc tiem nang|kha nang tiem nang|potential ability|pa|diem pa)$/i.test(
    normName
  );
}

function matchPositionField(f: FieldItem): TemplatePositionSpec | null {
  if (isStaffField(f)) return null;
  if (f.kind !== "number" && f.semanticType !== "attr20") return null;
  const normPath = normalizeSearch(f.path);
  const normName = normalizePosAlias(f.name);
  if (!normName) return null;

  const inPosPath = POSITION_PATH_RX.test(normPath);
  const hit = POSITION_BY_ALIAS.get(normName);
  if (!hit) return null;

  // Guard against matching "Thủ môn" / "Goalkeeper" outside the Positions section
  if (hit.ramKey === "pos_gk" && !inPosPath) {
    return null;
  }
  if (!inPosPath && normPath && !/(chi so|attribute)/i.test(normPath)) {
    return null;
  }
  return hit;
}

function matchVisibleAttrField(
  f: FieldItem,
  isGoalkeeper: boolean
): TemplateAttrSpec | null {
  if (isStaffField(f)) return null;
  if (f.kind !== "number" && f.semanticType !== "attr20") return null;

  const normPath = normalizeSearch(f.path);
  const normName = normalizeSearch(f.name);
  if (!normName) return null;
  if (POSITION_PATH_RX.test(normPath) || HIDDEN_PATH_RX.test(normPath)) {
    return null;
  }
  // Guard Vietnamese "Thể lực" (Stamina) from Fitness section ("Chỉ số > Thể lực")
  if (normName === "the luc") {
    if (FITNESS_PATH_RX.test(normPath) && !PHYSICAL_PATH_RX.test(normPath)) {
      return null;
    }
  }
  // Never match Fitness Condition/Sharpness/Morale ("Tinh thần" in Fitness)
  if (FITNESS_PATH_RX.test(normPath) && !PHYSICAL_PATH_RX.test(normPath)) {
    return null;
  }

  const map = isGoalkeeper ? ATTR_BY_ALIAS_GK : ATTR_BY_ALIAS_OUTFIELD;
  return map.get(normName) ?? null;
}

function matchHiddenAttrField(
  f: FieldItem,
  includeExtended: boolean
): TemplateAttrSpec | null {
  if (isStaffField(f)) return null;
  if (f.kind !== "number" && f.semanticType !== "attr20") return null;

  const normPath = normalizeSearch(f.path);
  const normName = normalizeSearch(f.name);
  if (!normName) return null;
  if (POSITION_PATH_RX.test(normPath)) return null;

  const hit = HIDDEN_BY_ALIAS.get(normName);
  if (!hit) return null;
  if (!includeExtended && !HIDDEN_ATTRS.some((h) => h.key === hit.key)) {
    return null;
  }
  return hit;
}

function isActiveTraitField(f: FieldItem): boolean {
  if (isStaffField(f)) return false;
  if (
    f.kind !== "boolean" &&
    f.kind !== "bool" &&
    f.semanticType !== "boolean"
  ) {
    return false;
  }
  const normPath = normalizeSearch(f.path);
  if (!TRAIT_PATH_RX.test(normPath)) return false;
  return normalizeBoolString(f.value) === "true";
}

function resolveEntityAbility(entity: EntityResponse): {
  ca: number;
  pa: number;
  hasCa: boolean;
  hasPa: boolean;
} {
  let ca: number | null = null;
  let pa: number | null = null;

  for (const f of entity.fields ?? []) {
    if (ca === null && isPlayerCaField(f)) {
      const n = parseFieldInt(f);
      if (n !== null && n > 0) ca = clampInt(n, 1, 200);
    }
    if (pa === null && isPlayerPaField(f)) {
      const n = parseFieldInt(f);
      if (n !== null && n !== 0) {
        pa = n < 0 ? clampInt(effectivePotential(n), 1, 200) : clampInt(n, 1, 200);
      }
    }
  }

  if (ca === null && typeof entity.ca === "number" && entity.ca > 0) {
    ca = clampInt(entity.ca, 1, 200);
  }
  if (pa === null && typeof entity.pa === "number" && entity.pa !== 0) {
    pa =
      entity.pa < 0
        ? clampInt(effectivePotential(entity.pa), 1, 200)
        : clampInt(entity.pa, 1, 200);
  }

  return {
    ca: ca ?? 100,
    pa: pa ?? ca ?? 120,
    hasCa: ca !== null,
    hasPa: pa !== null,
  };
}

function detectIsGoalkeeper(
  entity: EntityResponse,
  detectedPositions: Record<string, number>
): boolean {
  const gkRating = detectedPositions.pos_gk ?? 0;
  if (gkRating >= 15) return true;

  let maxOutfieldRating = 0;
  for (const [key, val] of Object.entries(detectedPositions)) {
    if (key === "pos_gk") continue;
    if (val > maxOutfieldRating) maxOutfieldRating = val;
  }

  // If explicit position ratings show a natural/accomplished outfielder (and not GK), trust positions
  if (maxOutfieldRating >= 15) return false;
  if (gkRating > 0 && gkRating < 15 && maxOutfieldRating > gkRating) return false;

  return isGoalkeeperEntity(entity);
}

/**
 * Parse a live `EntityResponse` into an editable `PlayerTemplate` ("Start from player").
 * Matches Vietnamese & English attribute names, positional ratings, traits, CA/PA, and GK status.
 */
export function extractTemplateFromEntity(
  entity: EntityResponse,
  name?: string
): PlayerTemplate {
  const fields = entity?.fields ?? [];
  const positions: Record<string, number> = {};

  for (const f of fields) {
    const posSpec = matchPositionField(f);
    if (!posSpec) continue;
    const n = parseFieldInt(f);
    if (n !== null && n > 0) {
      positions[posSpec.ramKey] = clampInt(n, 1, 20);
    }
  }

  const isGoalkeeper = detectIsGoalkeeper(entity, positions);

  const attributes: Record<string, number> = {};
  const traitsSet = new Set<string>();

  for (const f of fields) {
    // Visible core attributes (Technical or GK + Mental + Physical)
    const visSpec = matchVisibleAttrField(f, isGoalkeeper);
    if (visSpec) {
      const n = parseFieldInt(f);
      if (n !== null && n > 0) {
        attributes[visSpec.key] = clampInt(n, 1, 20);
      }
      continue;
    }

    // 6 editable Hidden attributes
    const hidSpec = matchHiddenAttrField(f, false);
    if (hidSpec) {
      const n = parseFieldInt(f);
      if (n !== null && n > 0) {
        attributes[hidSpec.key] = clampInt(n, 1, 20);
      }
      continue;
    }

    // Active Traits (boolean true)
    if (isActiveTraitField(f)) {
      const traitName = (f.name ?? "").trim();
      if (traitName) traitsSet.add(traitName);
    }
  }

  const ability = resolveEntityAbility(entity);
  const nowIso = new Date().toISOString();
  const resolvedName =
    name && name.trim()
      ? name.trim()
      : `Mẫu từ ${entity?.name?.trim() || `UID #${entity?.uid ?? 0}`}`;

  return {
    id: `tpl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    name: resolvedName,
    isGoalkeeper,
    ca: ability.ca,
    pa: ability.pa,
    syncCaToRca: false,
    attributes,
    positions,
    traits: Array.from(traitsSet),
    sourcePlayerName: entity?.name?.trim() || undefined,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

// ----------------------------------------------------------------------------
// 7. Selective Bulk RAM Batch Builder (0 = untouched!)
// ----------------------------------------------------------------------------

export interface SelectiveRamEditOptions {
  ca?: number;
  pa?: number;
  syncCaToRca?: boolean;
  positions?: Record<string, number>;
  isGoalkeeper?: boolean;
}

/**
 * Generate clean `RamDirectBatchEdit` entries ONLY for non-zero (`1..20`) attributes
 * and positions (plus optional CA/PA or live `syncCaToRca`).
 * Any `0` value is strictly skipped so existing player stats remain completely untouched!
 */
export function buildRamEditsFromSelectiveAttrs(
  targets: Array<{ uid: number; refKey: string }>,
  selectedAttrs: Record<string, number>,
  options?: SelectiveRamEditOptions
): RamDirectBatchEdit[] {
  if (!Array.isArray(targets) || targets.length === 0) return [];

  const isGk = Boolean(options?.isGoalkeeper);
  const attrEntries: Array<{ spec: TemplateAttrSpec; value: number }> = [];
  const seenAttrKeys = new Set<string>();

  for (const [rawKey, rawVal] of Object.entries(selectedAttrs ?? {})) {
    if (!Number.isFinite(rawVal)) continue;
    const rounded = Math.round(rawVal);
    if (rounded <= 0) continue; // 0 = leave existing player stat untouched!
    const spec = getTemplateAttrSpec(rawKey, isGk);
    if (!spec || seenAttrKeys.has(spec.key)) continue;
    seenAttrKeys.add(spec.key);
    attrEntries.push({ spec, value: clampInt(rounded, 1, 20) });
  }

  const posEntries: Array<{ spec: TemplatePositionSpec; value: number }> = [];
  const seenPosKeys = new Set<string>();
  for (const [rawPosKey, rawPosVal] of Object.entries(options?.positions ?? {})) {
    if (!Number.isFinite(rawPosVal)) continue;
    const rounded = Math.round(rawPosVal);
    if (rounded <= 0) continue; // 0 = leave existing position untouched!
    const spec = getTemplatePositionSpec(rawPosKey);
    if (!spec || seenPosKeys.has(spec.ramKey)) continue;
    seenPosKeys.add(spec.ramKey);
    posEntries.push({ spec, value: clampInt(rounded, 1, 20) });
  }

  let resolvedCa: number | null = null;
  if (options?.syncCaToRca) {
    const hasCoreAttr = attrEntries.some((e) => !ALL_HIDDEN_KEYS.has(e.spec.key));
    if (hasCoreAttr) {
      resolvedCa = computeRecommendedCa(
        selectedAttrs,
        options.positions ?? {},
        isGk
      );
    } else if (
      options.ca !== undefined &&
      Number.isFinite(options.ca) &&
      Math.round(options.ca) > 0
    ) {
      resolvedCa = clampInt(options.ca, 1, 200);
    }
  } else if (
    options?.ca !== undefined &&
    Number.isFinite(options.ca) &&
    Math.round(options.ca) > 0
  ) {
    resolvedCa = clampInt(options.ca, 1, 200);
  }

  const resolvedPa =
    options?.pa !== undefined &&
    Number.isFinite(options.pa) &&
    Math.round(options.pa) > 0
      ? clampInt(options.pa, 1, 200)
      : null;

  const edits: RamDirectBatchEdit[] = [];

  for (const target of targets) {
    if (!target) continue;
    const uid = Number.isFinite(target.uid) ? Math.trunc(target.uid) : 0;
    const refKey = (target.refKey ?? "").trim();
    if (uid <= 0 && !refKey) continue;
    const prefix = refKey || `uid_${uid}`;

    if (resolvedCa !== null) {
      edits.push({
        key: `${prefix}::ca`,
        refKey,
        uid,
        sectionGroup: RAM_GROUP_PLAYER,
        path: RAM_PATH_ABILITY,
        name: "Năng lực hiện tại",
        value: String(resolvedCa),
        mode: "set",
      });
    }

    if (resolvedPa !== null) {
      edits.push({
        key: `${prefix}::pa`,
        refKey,
        uid,
        sectionGroup: RAM_GROUP_PLAYER,
        path: RAM_PATH_ABILITY,
        name: "Tiềm năng",
        value: String(resolvedPa),
        mode: "set",
      });
    }

    for (const { spec, value } of attrEntries) {
      edits.push({
        key: `${prefix}::${spec.key}`,
        refKey,
        uid,
        sectionGroup: spec.sectionGroup,
        path: spec.ramPath,
        name: spec.ramName,
        value: String(value),
        mode: "set",
      });
    }

    for (const { spec, value } of posEntries) {
      edits.push({
        key: `${prefix}::${spec.ramKey}`,
        refKey,
        uid,
        sectionGroup: spec.sectionGroup,
        path: spec.ramPath,
        name: spec.ramName,
        value: String(value),
        mode: "set",
      });
    }
  }

  return edits;
}

// ----------------------------------------------------------------------------
// 8. Clone Plan Builder (Player-to-Players RAM + Optional Traits Clone)
// ----------------------------------------------------------------------------

/**
 * Extract RAM write specs and active player traits from a source `EntityResponse`
 * according to selected sections (`attributes`, `hidden`, `positions`, `caPa`, `traits`).
 */
export function buildClonePlanFromEntity(
  sourceEntity: EntityResponse,
  sections: CloneSections
): ClonePlan {
  const ramSpecs: CloneRamSpec[] = [];
  const traitNames: CloneTraitSpec[] = [];
  if (!sourceEntity) return { ramSpecs, traitNames };

  const fields = sourceEntity.fields ?? [];
  const detectedPositions: Record<string, number> = {};
  for (const f of fields) {
    const pos = matchPositionField(f);
    if (pos) {
      const n = parseFieldInt(f);
      if (n !== null && n > 0) detectedPositions[pos.ramKey] = clampInt(n, 1, 20);
    }
  }
  const isGoalkeeper = detectIsGoalkeeper(sourceEntity, detectedPositions);

  const seenRamKeys = new Set<string>();
  const pushRamSpec = (dedupeKey: string, spec: CloneRamSpec) => {
    if (seenRamKeys.has(dedupeKey)) return;
    seenRamKeys.add(dedupeKey);
    ramSpecs.push(spec);
  };

  if (sections.caPa) {
    const ability = resolveEntityAbility(sourceEntity);
    if (ability.hasCa) {
      pushRamSpec("ca", {
        name: "Năng lực hiện tại",
        sectionGroup: RAM_GROUP_PLAYER,
        path: RAM_PATH_ABILITY,
        value: String(ability.ca),
      });
    }
    if (ability.hasPa) {
      pushRamSpec("pa", {
        name: "Tiềm năng",
        sectionGroup: RAM_GROUP_PLAYER,
        path: RAM_PATH_ABILITY,
        value: String(ability.pa),
      });
    }
  }

  if (sections.attributes) {
    for (const f of fields) {
      const spec = matchVisibleAttrField(f, isGoalkeeper);
      if (!spec) continue;
      const n = parseFieldInt(f);
      if (n === null || n <= 0) continue;
      pushRamSpec(`attr::${spec.key}`, {
        name: spec.ramName,
        sectionGroup: spec.sectionGroup,
        path: spec.ramPath,
        value: String(clampInt(n, 1, 20)),
      });
    }
  }

  if (sections.hidden) {
    for (const f of fields) {
      const spec = matchHiddenAttrField(f, true);
      if (!spec) continue;
      const n = parseFieldInt(f);
      if (n === null || n <= 0) continue;
      pushRamSpec(`hidden::${spec.key}`, {
        name: spec.ramName,
        sectionGroup: spec.sectionGroup,
        path: spec.ramPath,
        value: String(clampInt(n, 1, 20)),
      });
    }
  }

  if (sections.positions) {
    for (const f of fields) {
      const posSpec = matchPositionField(f);
      if (posSpec) {
        const n = parseFieldInt(f);
        if (n !== null && n > 0) {
          pushRamSpec(`pos::${posSpec.ramKey}`, {
            name: posSpec.ramName,
            sectionGroup: posSpec.sectionGroup,
            path: posSpec.ramPath,
            value: String(clampInt(n, 1, 20)),
          });
        }
        continue;
      }

      if (!isStaffField(f)) {
        const normName = normalizeSearch(f.name);
        if (LEFT_FOOT_RX.test(normName) || RIGHT_FOOT_RX.test(normName)) {
          const n = parseFieldInt(f);
          if (n !== null && n > 0) {
            const isLeft = LEFT_FOOT_RX.test(normName);
            pushRamSpec(isLeft ? "foot::left" : "foot::right", {
              name: isLeft ? "Chân trái" : "Chân phải",
              sectionGroup: RAM_GROUP_PLAYER,
              path: RAM_PATH_POSITION,
              value: String(clampInt(n, 1, 20)),
            });
          }
        }
      }
    }
  }

  if (sections.traits) {
    const seenTraits = new Set<string>();
    for (const f of fields) {
      if (!isActiveTraitField(f)) continue;
      const rawName = (f.name ?? "").trim();
      const norm = normalizeSearch(rawName);
      if (!rawName || seenTraits.has(norm)) continue;
      seenTraits.add(norm);
      traitNames.push({ name: rawName, value: "true" });
    }
  }

  return { ramSpecs, traitNames };
}

/**
 * Fan out a `ClonePlan`'s `ramSpecs` across N target players into `RamDirectBatchEdit[]`.
 */
export function buildRamEditsFromClonePlan(
  targets: Array<{ uid: number; refKey: string }>,
  plan: ClonePlan
): RamDirectBatchEdit[] {
  if (!Array.isArray(targets) || targets.length === 0 || !plan?.ramSpecs?.length) {
    return [];
  }
  const edits: RamDirectBatchEdit[] = [];
  for (const target of targets) {
    if (!target) continue;
    const uid = Number.isFinite(target.uid) ? Math.trunc(target.uid) : 0;
    const refKey = (target.refKey ?? "").trim();
    if (uid <= 0 && !refKey) continue;
    const prefix = refKey || `uid_${uid}`;

    for (let i = 0; i < plan.ramSpecs.length; i++) {
      const spec = plan.ramSpecs[i];
      edits.push({
        key: `${prefix}::clone_${i}_${normalizeSearch(spec.name).replace(/\s+/g, "_")}`,
        refKey,
        uid,
        sectionGroup: spec.sectionGroup,
        path: spec.path,
        name: spec.name,
        value: spec.value,
        mode: "set",
      });
    }
  }
  return edits;
}

// ----------------------------------------------------------------------------
// 9. Shared Zero-Border Visual Tier Helpers
// ----------------------------------------------------------------------------

export function getAttrInputTierClass(
  value: number,
  dark: boolean,
  inverted = false
): string {
  if (!Number.isFinite(value) || value <= 0) {
    return "surface-well ink-muted";
  }
  const effective = inverted ? 21 - value : value;
  if (effective >= 16) {
    return dark
      ? "bg-emerald-500/20 text-emerald-300"
      : "bg-emerald-500/16 text-emerald-700";
  }
  if (effective >= 12) {
    return dark ? "bg-sky-500/18 text-sky-300" : "bg-sky-500/15 text-sky-700";
  }
  if (effective >= 8) {
    return dark
      ? "bg-amber-500/18 text-amber-300"
      : "bg-amber-500/16 text-amber-800";
  }
  return dark ? "bg-rose-500/18 text-rose-300" : "bg-rose-500/14 text-rose-700";
}

export function getPositionNodeTierClass(value: number, dark: boolean): string {
  if (!Number.isFinite(value) || value <= 0) {
    return dark
      ? "bg-slate-900/75 text-slate-400"
      : "bg-white/80 text-slate-500";
  }
  if (value >= 18) {
    return dark
      ? "bg-emerald-400 text-emerald-950"
      : "bg-emerald-500 text-white";
  }
  if (value >= 15) {
    return dark
      ? "bg-lime-400/90 text-lime-950"
      : "bg-lime-500 text-white";
  }
  if (value >= 10) {
    return dark
      ? "bg-amber-400/90 text-amber-950"
      : "bg-amber-500 text-white";
  }
  return dark
    ? "bg-rose-500/85 text-white"
    : "bg-rose-500 text-white";
}
