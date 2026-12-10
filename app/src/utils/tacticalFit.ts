import type { SquadPlayer } from "../types";
import { normalizeSearch } from "./text";

// ============================================================================
// FM27 Tactical Fit, Role Ratings & Optimal Best XI Engine (v6.0)
// ============================================================================

export interface PlayerAttrs {
  // Technical (14)
  finishing: number;
  firstTouch: number;
  passing: number;
  dribbling: number;
  technique: number;
  crossing: number;
  tackling: number;
  marking: number;
  heading: number;
  longShots: number;
  corners: number;
  freeKickTaking: number;
  penaltyTaking: number;
  longThrows: number;
  // Mental (14)
  anticipation: number;
  bravery: number;
  composure: number;
  concentration: number;
  decisions: number;
  determination: number;
  flair: number;
  leadership: number;
  offTheBall: number;
  positioning: number;
  teamwork: number;
  vision: number;
  workRate: number;
  aggression: number;
  // Physical (8)
  acceleration: number;
  agility: number;
  balance: number;
  jumpingReach: number;
  naturalFitness: number;
  pace: number;
  stamina: number;
  strength: number;
  // Goalkeeping (11)
  reflexes: number;
  oneOnOnes: number;
  handling: number;
  aerialReach: number;
  commandOfArea: number;
  communication: number;
  kicking: number;
  throwing: number;
  rushingOut: number;
  eccentricity: number;
  punching: number;
}

export type AttrKey = keyof PlayerAttrs;

export const ATTR_LABELS_VI: Record<AttrKey, string> = {
  // Technical
  finishing: "Dứt điểm",
  firstTouch: "Chạm bước một",
  passing: "Chuyền bóng",
  dribbling: "Rê bóng",
  technique: "Kỹ thuật",
  crossing: "Tạt bóng",
  tackling: "Tắc bóng",
  marking: "Kèm người",
  heading: "Đánh đầu",
  longShots: "Sút xa",
  corners: "Phạt góc",
  freeKickTaking: "Đá phạt",
  penaltyTaking: "Phạt đền",
  longThrows: "Ném biên xa",
  // Mental
  anticipation: "Đọc tình huống",
  bravery: "Dũng cảm",
  composure: "Bình tĩnh",
  concentration: "Tập trung",
  decisions: "Quyết đoán",
  determination: "Quyết tâm",
  flair: "Ngẫu hứng",
  leadership: "Lãnh đạo",
  offTheBall: "Chạy chỗ",
  positioning: "Chọn vị trí",
  teamwork: "Đồng đội",
  vision: "Tầm nhìn",
  workRate: "Cần cù",
  aggression: "Quyết liệt",
  // Physical
  acceleration: "Tăng tốc",
  agility: "Nhanh nhẹn",
  balance: "Thăng bằng",
  jumpingReach: "Bật nhảy",
  naturalFitness: "Thể chất tự nhiên",
  pace: "Tốc độ",
  stamina: "Thể lực",
  strength: "Sức mạnh",
  // Goalkeeping
  reflexes: "Phản xạ",
  oneOnOnes: "Đối mặt 1v1",
  handling: "Bắt dính bóng",
  aerialReach: "Không chiến TM",
  commandOfArea: "Làm chủ vòng cấm",
  communication: "Chỉ huy hàng thủ",
  kicking: "Phát bóng chân",
  throwing: "Ném bóng",
  rushingOut: "Băng ra",
  eccentricity: "Đột biến TM",
  punching: "Đấm bóng",
};

export interface TacticalPlayer {
  refKey: string;
  uid: number;
  name: string;
  age: number;
  position: string;
  positions: string[];
  isGoalkeeper?: boolean;
  ca: number;
  pa: number;
  condition: number;
  sharpness: number;
  injured: boolean;
  injuryDescription?: string;
  suspended: boolean;
  suspensions?: number;
  shirtNumber: number;
  attrs: Partial<PlayerAttrs>;
  hasFullAttrs?: boolean;
}

export interface TacticsResponse {
  ok: boolean;
  error?: string;
  clubName: string;
  tacticName: string;
  formation: string;
  tacticalStyle: string;
  mentality: string;
  familiarity: number;
  players: TacticalPlayer[];
  source?: "live" | "fallback";
}

export type CanonicalPos =
  | "GK"
  | "DL"
  | "DC"
  | "DR"
  | "WBL"
  | "WBR"
  | "DM"
  | "ML"
  | "MC"
  | "MR"
  | "AML"
  | "AMC"
  | "AMR"
  | "ST";

export type PositionSlotCode =
  | "GK"
  | "DL"
  | "DCL"
  | "DC"
  | "DCR"
  | "DR"
  | "WBL"
  | "WBR"
  | "DM"
  | "DML"
  | "DMR"
  | "ML"
  | "MCL"
  | "MC"
  | "MCR"
  | "MR"
  | "AML"
  | "AMC"
  | "AMR"
  | "STL"
  | "ST"
  | "STR";

export type PositionGroup =
  | "GK"
  | "CB"
  | "FB"
  | "WB"
  | "DM"
  | "CM"
  | "AM"
  | "W"
  | "ST";

export type RoleId =
  | "GK"
  | "SK"
  | "CD"
  | "BPD"
  | "WCB"
  | "FB"
  | "WB"
  | "IWB"
  | "DM"
  | "DLP"
  | "BWM"
  | "A"
  | "BBM"
  | "MEZ"
  | "CM"
  | "AP"
  | "SS"
  | "W"
  | "IW"
  | "IF"
  | "AF"
  | "PF"
  | "DLF"
  | "CF"
  | "TF";

export interface TacticalRoleDef {
  id: RoleId;
  code: string;
  nameVi: string;
  nameEn: string;
  descriptionVi: string;
  group: PositionGroup;
  compatiblePositions: CanonicalPos[];
  keyAttrs: AttrKey[];
  preferredAttrs: AttrKey[];
  weights: Partial<Record<AttrKey, number>>;
}

function buildNormalizedWeights(
  keyAttrs: AttrKey[],
  preferredAttrs: AttrKey[]
): Partial<Record<AttrKey, number>> {
  const raw: Partial<Record<AttrKey, number>> = {};
  let sum = 0;
  for (const attr of keyAttrs) {
    raw[attr] = 1.0;
    sum += 1.0;
  }
  for (const attr of preferredAttrs) {
    if (raw[attr] === undefined) {
      raw[attr] = 0.55;
      sum += 0.55;
    }
  }
  const normalized: Partial<Record<AttrKey, number>> = {};
  if (sum > 0) {
    for (const [k, v] of Object.entries(raw)) {
      if (v !== undefined) {
        normalized[k as AttrKey] = v / sum;
      }
    }
  }
  return normalized;
}

function defineRole(input: {
  id: RoleId;
  nameVi: string;
  nameEn: string;
  descriptionVi: string;
  group: PositionGroup;
  compatiblePositions: CanonicalPos[];
  keyAttrs: AttrKey[];
  preferredAttrs: AttrKey[];
}): TacticalRoleDef {
  return {
    id: input.id,
    code: input.id,
    nameVi: input.nameVi,
    nameEn: input.nameEn,
    descriptionVi: input.descriptionVi,
    group: input.group,
    compatiblePositions: input.compatiblePositions,
    keyAttrs: input.keyAttrs,
    preferredAttrs: input.preferredAttrs,
    weights: buildNormalizedWeights(input.keyAttrs, input.preferredAttrs),
  };
}

// 25 Authentic Football Manager Tactical Roles
export const TACTICAL_ROLES: Record<RoleId, TacticalRoleDef> = {
  // Goalkeepers
  GK: defineRole({
    id: "GK",
    nameVi: "Thủ môn cổ điển",
    nameEn: "Goalkeeper",
    descriptionVi:
      "Tập trung cản phá chắc chắn trong vòng cấm, phát bóng an toàn và làm chủ bóng bổng.",
    group: "GK",
    compatiblePositions: ["GK"],
    keyAttrs: [
      "agility",
      "reflexes",
      "handling",
      "aerialReach",
      "commandOfArea",
      "communication",
      "positioning",
      "concentration",
    ],
    preferredAttrs: ["kicking", "throwing", "oneOnOnes", "anticipation", "decisions"],
  }),
  SK: defineRole({
    id: "SK",
    nameVi: "Thủ môn quét",
    nameEn: "Sweeper Keeper",
    descriptionVi:
      "Băng ra cắt bóng sau lưng hàng thủ dâng cao, xử lý bóng bằng chân và phát động tấn công.",
    group: "GK",
    compatiblePositions: ["GK"],
    keyAttrs: [
      "reflexes",
      "oneOnOnes",
      "rushingOut",
      "kicking",
      "commandOfArea",
      "anticipation",
      "composure",
      "concentration",
      "agility",
    ],
    preferredAttrs: [
      "passing",
      "firstTouch",
      "vision",
      "decisions",
      "acceleration",
      "handling",
      "throwing",
    ],
  }),

  // Centre-Backs
  CD: defineRole({
    id: "CD",
    nameVi: "Trung vệ cổ điển",
    nameEn: "Central Defender",
    descriptionVi:
      "Chặn đứng tiền đạo đối phương, thắng tranh chấp tay đôi và không chiến vững vàng.",
    group: "CB",
    compatiblePositions: ["DC"],
    keyAttrs: [
      "heading",
      "marking",
      "tackling",
      "positioning",
      "jumpingReach",
      "strength",
    ],
    preferredAttrs: [
      "aggression",
      "anticipation",
      "bravery",
      "composure",
      "concentration",
      "decisions",
      "pace",
    ],
  }),
  BPD: defineRole({
    id: "BPD",
    nameVi: "Trung vệ phát động",
    nameEn: "Ball Playing Defender",
    descriptionVi:
      "Phòng ngự chắc chắn đồng thời tung ra đường chuyền xuyên tuyến phát động từ tuyến dưới.",
    group: "CB",
    compatiblePositions: ["DC"],
    keyAttrs: [
      "heading",
      "marking",
      "passing",
      "tackling",
      "composure",
      "positioning",
      "jumpingReach",
      "strength",
    ],
    preferredAttrs: [
      "firstTouch",
      "technique",
      "anticipation",
      "bravery",
      "concentration",
      "decisions",
      "vision",
      "pace",
    ],
  }),
  WCB: defineRole({
    id: "WCB",
    nameVi: "Trung vệ lệch cánh",
    nameEn: "Wide Centre-Back",
    descriptionVi:
      "Trung vệ biên trong sơ đồ 3 hậu vệ, sẵn sàng dâng cao chồng cánh và kéo bóng dọc biên.",
    group: "CB",
    compatiblePositions: ["DC", "DL", "DR"],
    keyAttrs: [
      "heading",
      "marking",
      "tackling",
      "positioning",
      "jumpingReach",
      "strength",
      "pace",
      "stamina",
    ],
    preferredAttrs: [
      "crossing",
      "dribbling",
      "passing",
      "anticipation",
      "composure",
      "decisions",
      "workRate",
      "acceleration",
    ],
  }),

  // Full-Backs & Wing-Backs
  FB: defineRole({
    id: "FB",
    nameVi: "Hậu vệ cánh",
    nameEn: "Full-Back",
    descriptionVi:
      "Cân bằng giữa phòng ngự biên kỷ luật và dâng lên hỗ trợ tạt bóng khi có khoảng trống.",
    group: "FB",
    compatiblePositions: ["DL", "DR", "WBL", "WBR"],
    keyAttrs: [
      "marking",
      "tackling",
      "anticipation",
      "concentration",
      "positioning",
      "teamwork",
    ],
    preferredAttrs: [
      "crossing",
      "passing",
      "decisions",
      "workRate",
      "acceleration",
      "pace",
      "stamina",
    ],
  }),
  WB: defineRole({
    id: "WB",
    nameVi: "Wing-Back",
    nameEn: "Wing-Back",
    descriptionVi:
      "Lên công về thủ toàn hành lang biên, đòi hỏi thể lực bền bỉ, tốc độ và khả năng tạt bóng.",
    group: "WB",
    compatiblePositions: ["WBL", "WBR", "DL", "DR"],
    keyAttrs: [
      "crossing",
      "dribbling",
      "marking",
      "tackling",
      "offTheBall",
      "teamwork",
      "workRate",
      "acceleration",
      "pace",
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
  }),
  IWB: defineRole({
    id: "IWB",
    nameVi: "Hậu vệ cánh bó trong",
    nameEn: "Inverted Wing-Back",
    descriptionVi:
      "Bó vào trung lộ khi kiểm soát bóng để tạo quân số áp đảo ở tuyến giữa và chia bài.",
    group: "FB",
    compatiblePositions: ["DL", "DR", "WBL", "WBR", "DM"],
    keyAttrs: [
      "firstTouch",
      "passing",
      "tackling",
      "decisions",
      "positioning",
      "teamwork",
      "workRate",
      "stamina",
    ],
    preferredAttrs: [
      "dribbling",
      "marking",
      "technique",
      "anticipation",
      "composure",
      "concentration",
      "offTheBall",
      "vision",
      "acceleration",
      "agility",
    ],
  }),

  // Defensive Midfielders
  DM: defineRole({
    id: "DM",
    nameVi: "Tiền vệ trụ",
    nameEn: "Defensive Midfielder",
    descriptionVi:
      "Lá chắn trước bộ tứ vệ, thu hồi bóng, bịt khoảng trống và luân chuyển bóng đơn giản.",
    group: "DM",
    compatiblePositions: ["DM", "MC"],
    keyAttrs: [
      "tackling",
      "anticipation",
      "concentration",
      "positioning",
      "teamwork",
    ],
    preferredAttrs: [
      "marking",
      "passing",
      "aggression",
      "composure",
      "decisions",
      "workRate",
      "stamina",
      "strength",
    ],
  }),
  DLP: defineRole({
    id: "DLP",
    nameVi: "Kiến thiết lùi sâu",
    nameEn: "Deep-Lying Playmaker",
    descriptionVi:
      "Nhạc trưởng điều tiết nhịp độ từ tuyến dưới bằng nhãn quan sắc bén và đường chuyền dài chuẩn xác.",
    group: "DM",
    compatiblePositions: ["DM", "MC"],
    keyAttrs: [
      "firstTouch",
      "passing",
      "technique",
      "composure",
      "decisions",
      "teamwork",
      "vision",
    ],
    preferredAttrs: [
      "tackling",
      "anticipation",
      "offTheBall",
      "positioning",
      "balance",
    ],
  }),
  BWM: defineRole({
    id: "BWM",
    nameVi: "Máy quét",
    nameEn: "Ball Winning Midfielder",
    descriptionVi:
      "Áp sát quyết liệt, cắt bóng không ngừng nghỉ để giành lại quyền kiểm soát ngay lập tức.",
    group: "DM",
    compatiblePositions: ["DM", "MC"],
    keyAttrs: [
      "tackling",
      "aggression",
      "anticipation",
      "teamwork",
      "workRate",
      "stamina",
    ],
    preferredAttrs: [
      "marking",
      "bravery",
      "concentration",
      "positioning",
      "agility",
      "pace",
      "strength",
    ],
  }),
  A: defineRole({
    id: "A",
    nameVi: "Mỏ neo",
    nameEn: "Anchor",
    descriptionVi:
      "Đứng chốt chặt trước trung vệ, hiếm khi dâng cao để bảo vệ tuyệt đối khoảng trống trung lộ.",
    group: "DM",
    compatiblePositions: ["DM"],
    keyAttrs: [
      "marking",
      "tackling",
      "anticipation",
      "concentration",
      "decisions",
      "positioning",
    ],
    preferredAttrs: ["composure", "teamwork", "strength", "passing"],
  }),

  // Central & Attacking Midfielders
  BBM: defineRole({
    id: "BBM",
    nameVi: "Box-to-Box",
    nameEn: "Box-to-Box Midfielder",
    descriptionVi:
      "Con thoi toàn diện từ vòng cấm nhà đến vòng cấm đối thủ, tham gia cả phòng ngự lẫn xâm nhập ghi bàn.",
    group: "CM",
    compatiblePositions: ["MC", "DM"],
    keyAttrs: [
      "passing",
      "tackling",
      "offTheBall",
      "teamwork",
      "workRate",
      "stamina",
    ],
    preferredAttrs: [
      "dribbling",
      "finishing",
      "firstTouch",
      "longShots",
      "technique",
      "aggression",
      "anticipation",
      "composure",
      "decisions",
      "positioning",
      "acceleration",
      "balance",
      "pace",
      "strength",
    ],
  }),
  MEZ: defineRole({
    id: "MEZ",
    nameVi: "Mezzala",
    nameEn: "Mezzala",
    descriptionVi:
      "Tiền vệ trung tâm dạt sang hành lang trong (half-space), phối hợp đột phá và tạo đột biến tấn công.",
    group: "CM",
    compatiblePositions: ["MC", "AMC"],
    keyAttrs: [
      "passing",
      "technique",
      "decisions",
      "offTheBall",
      "workRate",
      "acceleration",
      "stamina",
    ],
    preferredAttrs: [
      "dribbling",
      "firstTouch",
      "longShots",
      "tackling",
      "anticipation",
      "composure",
      "flair",
      "vision",
      "balance",
    ],
  }),
  CM: defineRole({
    id: "CM",
    nameVi: "Tiền vệ trung tâm",
    nameEn: "Central Midfielder",
    descriptionVi:
      "Cầu nối linh hoạt giữa các tuyến, giữ cự ly đội hình và hỗ trợ đều cả công lẫn thủ.",
    group: "CM",
    compatiblePositions: ["MC", "DM", "AMC"],
    keyAttrs: [
      "firstTouch",
      "passing",
      "tackling",
      "decisions",
      "teamwork",
    ],
    preferredAttrs: [
      "technique",
      "anticipation",
      "composure",
      "concentration",
      "offTheBall",
      "vision",
      "workRate",
      "stamina",
    ],
  }),
  AP: defineRole({
    id: "AP",
    nameVi: "Kiến thiết nâng cao",
    nameEn: "Advanced Playmaker",
    descriptionVi:
      "Số 10 sáng tạo tìm khoảng trống giữa các tuyến để chọc khe xé toang hàng phòng ngự.",
    group: "AM",
    compatiblePositions: ["AMC", "MC", "AML", "AMR"],
    keyAttrs: [
      "firstTouch",
      "passing",
      "technique",
      "composure",
      "decisions",
      "flair",
      "offTheBall",
      "teamwork",
      "vision",
    ],
    preferredAttrs: ["dribbling", "anticipation", "agility", "balance"],
  }),
  SS: defineRole({
    id: "SS",
    nameVi: "Tiền đạo ẩn",
    nameEn: "Shadow Striker",
    descriptionVi:
      "Xâm nhập vòng cấm từ tuyến hai như mũi nhọn bí mật, dứt điểm lạnh lùng và pressing tuyến đầu.",
    group: "AM",
    compatiblePositions: ["AMC", "ST"],
    keyAttrs: [
      "dribbling",
      "finishing",
      "firstTouch",
      "anticipation",
      "composure",
      "offTheBall",
      "acceleration",
    ],
    preferredAttrs: [
      "passing",
      "technique",
      "concentration",
      "decisions",
      "workRate",
      "agility",
      "balance",
      "pace",
      "stamina",
    ],
  }),

  // Wingers
  W: defineRole({
    id: "W",
    nameVi: "Chạy cánh cổ điển",
    nameEn: "Winger",
    descriptionVi:
      "Bám biên kéo giãn đội hình, vượt qua hậu vệ bằng tốc độ và tung ra quả tạt chính xác.",
    group: "W",
    compatiblePositions: ["AML", "AMR", "ML", "MR"],
    keyAttrs: [
      "crossing",
      "dribbling",
      "technique",
      "acceleration",
      "agility",
      "pace",
    ],
    preferredAttrs: [
      "firstTouch",
      "passing",
      "flair",
      "offTheBall",
      "balance",
      "stamina",
    ],
  }),
  IW: defineRole({
    id: "IW",
    nameVi: "Tiền vệ cánh nghịch chân",
    nameEn: "Inverted Winger",
    descriptionVi:
      "Cắt từ biên vào trung lộ bằng chân thuận để phối hợp, chọc khe hoặc sút xa hiểm hóc.",
    group: "W",
    compatiblePositions: ["AML", "AMR", "ML", "MR"],
    keyAttrs: [
      "dribbling",
      "passing",
      "technique",
      "acceleration",
      "agility",
    ],
    preferredAttrs: [
      "crossing",
      "firstTouch",
      "longShots",
      "composure",
      "decisions",
      "flair",
      "offTheBall",
      "vision",
      "balance",
      "pace",
    ],
  }),
  IF: defineRole({
    id: "IF",
    nameVi: "Tiền đạo cánh bó trong",
    nameEn: "Inside Forward",
    descriptionVi:
      "Di chuyển chéo vào vòng cấm như tiền đạo thứ hai để nhận bóng và trực tiếp ghi bàn.",
    group: "W",
    compatiblePositions: ["AML", "AMR", "ST"],
    keyAttrs: [
      "dribbling",
      "finishing",
      "firstTouch",
      "technique",
      "anticipation",
      "offTheBall",
      "acceleration",
      "agility",
      "pace",
    ],
    preferredAttrs: [
      "longShots",
      "passing",
      "composure",
      "flair",
      "balance",
    ],
  }),

  // Strikers
  AF: defineRole({
    id: "AF",
    nameVi: "Tiền đạo mũi nhọn",
    nameEn: "Advanced Forward",
    descriptionVi:
      "Chơi cao nhất trên hàng công, bứt tốc phá bẫy việt vị và kết liễu gọn gàng mọi cơ hội.",
    group: "ST",
    compatiblePositions: ["ST"],
    keyAttrs: [
      "dribbling",
      "finishing",
      "firstTouch",
      "technique",
      "composure",
      "offTheBall",
      "acceleration",
    ],
    preferredAttrs: [
      "passing",
      "anticipation",
      "decisions",
      "workRate",
      "agility",
      "balance",
      "pace",
      "stamina",
    ],
  }),
  PF: defineRole({
    id: "PF",
    nameVi: "Tiền đạo pressing",
    nameEn: "Pressing Forward",
    descriptionVi:
      "Gây áp lực không ngừng lên trung vệ đối phương, đoạt bóng tầm cao và chuyển trạng thái cực nhanh.",
    group: "ST",
    compatiblePositions: ["ST"],
    keyAttrs: [
      "aggression",
      "anticipation",
      "bravery",
      "teamwork",
      "workRate",
      "acceleration",
      "pace",
      "stamina",
    ],
    preferredAttrs: [
      "finishing",
      "firstTouch",
      "composure",
      "concentration",
      "decisions",
      "offTheBall",
      "agility",
      "balance",
      "strength",
    ],
  }),
  DLF: defineRole({
    id: "DLF",
    nameVi: "Tiền đạo lùi sâu",
    nameEn: "Deep-Lying Forward",
    descriptionVi:
      "Lùi về kết nối tuyến giữa, làm tường giữ bóng và mở ra hành lang cho vệ tinh băng lên.",
    group: "ST",
    compatiblePositions: ["ST", "AMC"],
    keyAttrs: [
      "firstTouch",
      "passing",
      "technique",
      "composure",
      "decisions",
      "offTheBall",
      "teamwork",
      "strength",
    ],
    preferredAttrs: [
      "dribbling",
      "finishing",
      "anticipation",
      "flair",
      "vision",
      "balance",
    ],
  }),
  CF: defineRole({
    id: "CF",
    nameVi: "Tiền đạo toàn diện",
    nameEn: "Complete Forward",
    descriptionVi:
      "Hội tụ mọi phẩm chất: làm tường, không chiến, rê dắt, kiến tạo và dứt điểm đẳng cấp.",
    group: "ST",
    compatiblePositions: ["ST"],
    keyAttrs: [
      "dribbling",
      "finishing",
      "firstTouch",
      "heading",
      "technique",
      "anticipation",
      "composure",
      "offTheBall",
      "acceleration",
      "agility",
      "strength",
    ],
    preferredAttrs: [
      "longShots",
      "passing",
      "decisions",
      "teamwork",
      "vision",
      "balance",
      "jumpingReach",
      "pace",
      "stamina",
    ],
  }),
  TF: defineRole({
    id: "TF",
    nameVi: "Tiền đạo mục tiêu",
    nameEn: "Target Forward",
    descriptionVi:
      "Điểm đến cho bóng bổng và bóng dài, dùng thể hình áp đảo làm tường cho tuyến hai dứt điểm.",
    group: "ST",
    compatiblePositions: ["ST"],
    keyAttrs: [
      "heading",
      "bravery",
      "teamwork",
      "balance",
      "jumpingReach",
      "strength",
    ],
    preferredAttrs: [
      "finishing",
      "firstTouch",
      "aggression",
      "anticipation",
      "composure",
      "decisions",
      "offTheBall",
    ],
  }),
};

export const TACTICAL_ROLE_LIST: TacticalRoleDef[] = Object.values(TACTICAL_ROLES);

// ============================================================================
// 6 Popular FM Formations with Exact 2D SVG Pitch Coordinates
// ============================================================================

export type FormationId =
  | "4-2-3-1-gegenpress"
  | "4-3-3-dm-wide"
  | "3-4-2-1-amorim"
  | "4-4-2-classic"
  | "3-5-2-wingbacks"
  | "4-2-2-2-narrow";

export interface FormationSlot {
  id: string; // unique within formation, e.g., "GK", "DCL", "ST"
  code: PositionSlotCode;
  canonicalPos: CanonicalPos;
  labelVi: string;
  x: number; // 0..100 (% from left)
  y: number; // 0..100 (% from top, 0 = opponent goal, 100 = own goal)
  defaultRole: RoleId;
  allowedRoles: RoleId[];
}

export interface FormationDef {
  id: FormationId;
  name: string;
  shortName: string;
  styleTagVi: string;
  descriptionVi: string;
  slots: FormationSlot[];
}

export const FORMATIONS: Record<FormationId, FormationDef> = {
  "4-2-3-1-gegenpress": {
    id: "4-2-3-1-gegenpress",
    name: "4-2-3-1 Gegenpress",
    shortName: "4-2-3-1",
    styleTagVi: "Pressing tầm cao",
    descriptionVi:
      "Sơ đồ meta phổ biến nhất FM với cặp tiền vệ trụ kiểm soát, số 10 sáng tạo và 2 mũi cánh bó trong.",
    slots: [
      { id: "GK", code: "GK", canonicalPos: "GK", labelVi: "Thủ môn", x: 50, y: 89, defaultRole: "SK", allowedRoles: ["SK", "GK"] },
      { id: "DL", code: "DL", canonicalPos: "DL", labelVi: "Hậu vệ trái", x: 14, y: 74, defaultRole: "WB", allowedRoles: ["WB", "FB", "IWB"] },
      { id: "DCL", code: "DCL", canonicalPos: "DC", labelVi: "Trung vệ trái", x: 37, y: 76, defaultRole: "BPD", allowedRoles: ["BPD", "CD", "WCB"] },
      { id: "DCR", code: "DCR", canonicalPos: "DC", labelVi: "Trung vệ phải", x: 63, y: 76, defaultRole: "CD", allowedRoles: ["CD", "BPD", "WCB"] },
      { id: "DR", code: "DR", canonicalPos: "DR", labelVi: "Hậu vệ phải", x: 86, y: 74, defaultRole: "WB", allowedRoles: ["WB", "FB", "IWB"] },
      { id: "DML", code: "DML", canonicalPos: "DM", labelVi: "Tiền vệ trụ trái", x: 37, y: 57, defaultRole: "DLP", allowedRoles: ["DLP", "DM", "BWM", "A", "BBM", "CM"] },
      { id: "DMR", code: "DMR", canonicalPos: "DM", labelVi: "Tiền vệ trụ phải", x: 63, y: 57, defaultRole: "BWM", allowedRoles: ["BWM", "DM", "DLP", "A", "BBM", "CM"] },
      { id: "AML", code: "AML", canonicalPos: "AML", labelVi: "Tiền đạo cánh trái", x: 16, y: 33, defaultRole: "IF", allowedRoles: ["IF", "IW", "W", "AP"] },
      { id: "AMC", code: "AMC", canonicalPos: "AMC", labelVi: "Tiền vệ công", x: 50, y: 34, defaultRole: "AP", allowedRoles: ["AP", "SS", "MEZ", "DLF"] },
      { id: "AMR", code: "AMR", canonicalPos: "AMR", labelVi: "Tiền đạo cánh phải", x: 84, y: 33, defaultRole: "IW", allowedRoles: ["IW", "IF", "W", "AP"] },
      { id: "ST", code: "ST", canonicalPos: "ST", labelVi: "Tiền đạo cắm", x: 50, y: 14, defaultRole: "AF", allowedRoles: ["AF", "PF", "CF", "DLF", "TF"] },
    ],
  },
  "4-3-3-dm-wide": {
    id: "4-3-3-dm-wide",
    name: "4-3-3 DM Wide",
    shortName: "4-3-3 DM",
    styleTagVi: "Kiểm soát & Chuyển trạng thái",
    descriptionVi:
      "Tam giác tiền vệ 1 mỏ neo + 2 số 8 cân bằng tuyệt đối giữa kiểm soát bóng và bọc lót phản công.",
    slots: [
      { id: "GK", code: "GK", canonicalPos: "GK", labelVi: "Thủ môn", x: 50, y: 89, defaultRole: "SK", allowedRoles: ["SK", "GK"] },
      { id: "DL", code: "DL", canonicalPos: "DL", labelVi: "Hậu vệ trái", x: 14, y: 74, defaultRole: "WB", allowedRoles: ["WB", "FB", "IWB"] },
      { id: "DCL", code: "DCL", canonicalPos: "DC", labelVi: "Trung vệ trái", x: 37, y: 76, defaultRole: "BPD", allowedRoles: ["BPD", "CD", "WCB"] },
      { id: "DCR", code: "DCR", canonicalPos: "DC", labelVi: "Trung vệ phải", x: 63, y: 76, defaultRole: "CD", allowedRoles: ["CD", "BPD", "WCB"] },
      { id: "DR", code: "DR", canonicalPos: "DR", labelVi: "Hậu vệ phải", x: 86, y: 74, defaultRole: "FB", allowedRoles: ["FB", "WB", "IWB"] },
      { id: "DM", code: "DM", canonicalPos: "DM", labelVi: "Tiền vệ mỏ neo", x: 50, y: 60, defaultRole: "A", allowedRoles: ["A", "DM", "DLP", "BWM"] },
      { id: "MCL", code: "MCL", canonicalPos: "MC", labelVi: "Tiền vệ trái", x: 32, y: 45, defaultRole: "MEZ", allowedRoles: ["MEZ", "BBM", "CM", "AP", "DLP", "BWM"] },
      { id: "MCR", code: "MCR", canonicalPos: "MC", labelVi: "Tiền vệ phải", x: 68, y: 45, defaultRole: "BBM", allowedRoles: ["BBM", "CM", "MEZ", "AP", "DLP", "BWM"] },
      { id: "AML", code: "AML", canonicalPos: "AML", labelVi: "Tiền đạo cánh trái", x: 17, y: 26, defaultRole: "IF", allowedRoles: ["IF", "IW", "W", "AP"] },
      { id: "AMR", code: "AMR", canonicalPos: "AMR", labelVi: "Tiền đạo cánh phải", x: 83, y: 26, defaultRole: "IW", allowedRoles: ["IW", "IF", "W", "AP"] },
      { id: "ST", code: "ST", canonicalPos: "ST", labelVi: "Tiền đạo cắm", x: 50, y: 14, defaultRole: "AF", allowedRoles: ["AF", "CF", "PF", "DLF", "TF"] },
    ],
  },
  "3-4-2-1-amorim": {
    id: "3-4-2-1-amorim",
    name: "3-4-2-1 Amorim",
    shortName: "3-4-2-1",
    styleTagVi: "3 Trung vệ hiện đại",
    descriptionVi:
      "Hệ thống 3 trung vệ linh hoạt, 2 Wing-Back bám biên dâng cao và 2 số 10 hoạt động ở hành lang trong.",
    slots: [
      { id: "GK", code: "GK", canonicalPos: "GK", labelVi: "Thủ môn", x: 50, y: 89, defaultRole: "SK", allowedRoles: ["SK", "GK"] },
      { id: "DCL", code: "DCL", canonicalPos: "DC", labelVi: "Trung vệ lệch trái", x: 24, y: 76, defaultRole: "WCB", allowedRoles: ["WCB", "BPD", "CD"] },
      { id: "DC", code: "DC", canonicalPos: "DC", labelVi: "Trung vệ thòng", x: 50, y: 78, defaultRole: "BPD", allowedRoles: ["BPD", "CD", "WCB"] },
      { id: "DCR", code: "DCR", canonicalPos: "DC", labelVi: "Trung vệ lệch phải", x: 76, y: 76, defaultRole: "WCB", allowedRoles: ["WCB", "BPD", "CD"] },
      { id: "WBL", code: "WBL", canonicalPos: "WBL", labelVi: "Wing-Back trái", x: 12, y: 53, defaultRole: "WB", allowedRoles: ["WB", "FB", "W", "IWB"] },
      { id: "MCL", code: "MCL", canonicalPos: "MC", labelVi: "Tiền vệ trái", x: 37, y: 55, defaultRole: "DLP", allowedRoles: ["DLP", "DM", "BBM", "CM", "BWM"] },
      { id: "MCR", code: "MCR", canonicalPos: "MC", labelVi: "Tiền vệ phải", x: 63, y: 55, defaultRole: "BBM", allowedRoles: ["BBM", "BWM", "CM", "DLP", "DM", "MEZ"] },
      { id: "WBR", code: "WBR", canonicalPos: "WBR", labelVi: "Wing-Back phải", x: 88, y: 53, defaultRole: "WB", allowedRoles: ["WB", "FB", "W", "IWB"] },
      { id: "AML", code: "AML", canonicalPos: "AML", labelVi: "Số 10 lệch trái", x: 32, y: 31, defaultRole: "IF", allowedRoles: ["IF", "AP", "SS", "IW"] },
      { id: "AMR", code: "AMR", canonicalPos: "AMR", labelVi: "Số 10 lệch phải", x: 68, y: 31, defaultRole: "AP", allowedRoles: ["AP", "SS", "IF", "IW"] },
      { id: "ST", code: "ST", canonicalPos: "ST", labelVi: "Tiền đạo cắm", x: 50, y: 14, defaultRole: "PF", allowedRoles: ["PF", "AF", "CF", "DLF", "TF"] },
    ],
  },
  "4-4-2-classic": {
    id: "4-4-2-classic",
    name: "4-4-2 Classic",
    shortName: "4-4-2",
    styleTagVi: "Trực diện 2 tiền đạo",
    descriptionVi:
      "Khối phòng ngự 2 tầng kỷ luật, tấn công biên tốc độ kết hợp cặp tiền đạo ăn ý hỗ trợ nhau.",
    slots: [
      { id: "GK", code: "GK", canonicalPos: "GK", labelVi: "Thủ môn", x: 50, y: 89, defaultRole: "GK", allowedRoles: ["GK", "SK"] },
      { id: "DL", code: "DL", canonicalPos: "DL", labelVi: "Hậu vệ trái", x: 14, y: 74, defaultRole: "FB", allowedRoles: ["FB", "WB", "IWB"] },
      { id: "DCL", code: "DCL", canonicalPos: "DC", labelVi: "Trung vệ trái", x: 37, y: 76, defaultRole: "CD", allowedRoles: ["CD", "BPD", "WCB"] },
      { id: "DCR", code: "DCR", canonicalPos: "DC", labelVi: "Trung vệ phải", x: 63, y: 76, defaultRole: "CD", allowedRoles: ["CD", "BPD", "WCB"] },
      { id: "DR", code: "DR", canonicalPos: "DR", labelVi: "Hậu vệ phải", x: 86, y: 74, defaultRole: "FB", allowedRoles: ["FB", "WB", "IWB"] },
      { id: "ML", code: "ML", canonicalPos: "ML", labelVi: "Tiền vệ trái", x: 14, y: 48, defaultRole: "W", allowedRoles: ["W", "IW", "IF"] },
      { id: "MCL", code: "MCL", canonicalPos: "MC", labelVi: "Tiền vệ trung tâm trái", x: 37, y: 50, defaultRole: "BBM", allowedRoles: ["BBM", "CM", "BWM", "DLP", "MEZ"] },
      { id: "MCR", code: "MCR", canonicalPos: "MC", labelVi: "Tiền vệ trung tâm phải", x: 63, y: 50, defaultRole: "CM", allowedRoles: ["CM", "DLP", "BBM", "BWM", "AP"] },
      { id: "MR", code: "MR", canonicalPos: "MR", labelVi: "Tiền vệ phải", x: 86, y: 48, defaultRole: "W", allowedRoles: ["W", "IW", "IF"] },
      { id: "STL", code: "STL", canonicalPos: "ST", labelVi: "Tiền đạo trái", x: 36, y: 17, defaultRole: "DLF", allowedRoles: ["DLF", "PF", "TF", "CF", "AF"] },
      { id: "STR", code: "STR", canonicalPos: "ST", labelVi: "Tiền đạo phải", x: 64, y: 17, defaultRole: "AF", allowedRoles: ["AF", "CF", "PF", "DLF", "TF"] },
    ],
  },
  "3-5-2-wingbacks": {
    id: "3-5-2-wingbacks",
    name: "3-5-2 Wing-Backs",
    shortName: "3-5-2",
    styleTagVi: "Áp đảo trung lộ",
    descriptionVi:
      "Bộ 3 tiền vệ trung tâm kiểm soát tuyến giữa, 2 Wing-Back cơ động và song sát hủy diệt trong vòng cấm.",
    slots: [
      { id: "GK", code: "GK", canonicalPos: "GK", labelVi: "Thủ môn", x: 50, y: 89, defaultRole: "SK", allowedRoles: ["SK", "GK"] },
      { id: "DCL", code: "DCL", canonicalPos: "DC", labelVi: "Trung vệ lệch trái", x: 24, y: 76, defaultRole: "WCB", allowedRoles: ["WCB", "BPD", "CD"] },
      { id: "DC", code: "DC", canonicalPos: "DC", labelVi: "Trung vệ giữa", x: 50, y: 78, defaultRole: "BPD", allowedRoles: ["BPD", "CD", "WCB"] },
      { id: "DCR", code: "DCR", canonicalPos: "DC", labelVi: "Trung vệ lệch phải", x: 76, y: 76, defaultRole: "WCB", allowedRoles: ["WCB", "BPD", "CD"] },
      { id: "WBL", code: "WBL", canonicalPos: "WBL", labelVi: "Wing-Back trái", x: 12, y: 50, defaultRole: "WB", allowedRoles: ["WB", "FB", "W"] },
      { id: "DM", code: "DM", canonicalPos: "DM", labelVi: "Tiền vệ trụ", x: 50, y: 60, defaultRole: "DLP", allowedRoles: ["DLP", "A", "DM", "BWM"] },
      { id: "MCL", code: "MCL", canonicalPos: "MC", labelVi: "Tiền vệ trái", x: 33, y: 42, defaultRole: "MEZ", allowedRoles: ["MEZ", "BBM", "CM", "AP", "BWM"] },
      { id: "MCR", code: "MCR", canonicalPos: "MC", labelVi: "Tiền vệ phải", x: 67, y: 42, defaultRole: "BBM", allowedRoles: ["BBM", "CM", "MEZ", "AP", "BWM"] },
      { id: "WBR", code: "WBR", canonicalPos: "WBR", labelVi: "Wing-Back phải", x: 88, y: 50, defaultRole: "WB", allowedRoles: ["WB", "FB", "W"] },
      { id: "STL", code: "STL", canonicalPos: "ST", labelVi: "Tiền đạo trái", x: 36, y: 17, defaultRole: "AF", allowedRoles: ["AF", "PF", "DLF", "CF", "TF"] },
      { id: "STR", code: "STR", canonicalPos: "ST", labelVi: "Tiền đạo phải", x: 64, y: 17, defaultRole: "CF", allowedRoles: ["CF", "TF", "DLF", "AF", "PF"] },
    ],
  },
  "4-2-2-2-narrow": {
    id: "4-2-2-2-narrow",
    name: "4-2-2-2 Narrow",
    shortName: "4-2-2-2",
    styleTagVi: "Hộp trung lộ Red Bull",
    descriptionVi:
      "Đội hình khối hộp 4 tiền vệ trung lộ cực mạnh về pressing cướp bóng và phối hợp đánh thẳng trung tâm.",
    slots: [
      { id: "GK", code: "GK", canonicalPos: "GK", labelVi: "Thủ môn", x: 50, y: 89, defaultRole: "SK", allowedRoles: ["SK", "GK"] },
      { id: "DL", code: "DL", canonicalPos: "DL", labelVi: "Hậu vệ trái", x: 14, y: 74, defaultRole: "WB", allowedRoles: ["WB", "FB", "IWB"] },
      { id: "DCL", code: "DCL", canonicalPos: "DC", labelVi: "Trung vệ trái", x: 37, y: 76, defaultRole: "BPD", allowedRoles: ["BPD", "CD", "WCB"] },
      { id: "DCR", code: "DCR", canonicalPos: "DC", labelVi: "Trung vệ phải", x: 63, y: 76, defaultRole: "CD", allowedRoles: ["CD", "BPD", "WCB"] },
      { id: "DR", code: "DR", canonicalPos: "DR", labelVi: "Hậu vệ phải", x: 86, y: 74, defaultRole: "WB", allowedRoles: ["WB", "FB", "IWB"] },
      { id: "DML", code: "DML", canonicalPos: "DM", labelVi: "Tiền vệ trụ trái", x: 36, y: 58, defaultRole: "BWM", allowedRoles: ["BWM", "DM", "DLP", "A", "BBM"] },
      { id: "DMR", code: "DMR", canonicalPos: "DM", labelVi: "Tiền vệ trụ phải", x: 64, y: 58, defaultRole: "DLP", allowedRoles: ["DLP", "DM", "BWM", "A", "BBM"] },
      { id: "AML", code: "AML", canonicalPos: "AMC", labelVi: "Tiền vệ công trái", x: 31, y: 37, defaultRole: "AP", allowedRoles: ["AP", "SS", "MEZ", "IW", "IF"] },
      { id: "AMR", code: "AMR", canonicalPos: "AMC", labelVi: "Tiền vệ công phải", x: 69, y: 37, defaultRole: "SS", allowedRoles: ["SS", "AP", "MEZ", "IF", "IW"] },
      { id: "STL", code: "STL", canonicalPos: "ST", labelVi: "Tiền đạo trái", x: 36, y: 16, defaultRole: "PF", allowedRoles: ["PF", "DLF", "AF", "CF", "TF"] },
      { id: "STR", code: "STR", canonicalPos: "ST", labelVi: "Tiền đạo phải", x: 64, y: 16, defaultRole: "AF", allowedRoles: ["AF", "CF", "PF", "DLF", "TF"] },
    ],
  },
};

export const FORMATION_LIST: FormationDef[] = Object.values(FORMATIONS);

export function detectFormationId(rawFormation?: string): FormationId {
  if (!rawFormation) return "4-2-3-1-gegenpress";
  const norm = rawFormation.toLowerCase().replace(/\s+/g, "");
  if (norm.includes("4-3-3") || norm.includes("433")) return "4-3-3-dm-wide";
  if (norm.includes("3-4-2-1") || norm.includes("3421") || norm.includes("5-2-2-1")) {
    return "3-4-2-1-amorim";
  }
  if (norm.includes("4-4-2") || norm.includes("442")) return "4-4-2-classic";
  if (norm.includes("3-5-2") || norm.includes("352") || norm.includes("5-3-2")) {
    return "3-5-2-wingbacks";
  }
  if (norm.includes("4-2-2-2") || norm.includes("4222")) return "4-2-2-2-narrow";
  return "4-2-3-1-gegenpress";
}

export function getRolesForSlot(slot: FormationSlot): TacticalRoleDef[] {
  return slot.allowedRoles.map((id) => TACTICAL_ROLES[id]);
}

// ============================================================================
// Position String Parser & Familiarity Matrix
// ============================================================================

const ADJACENT_POSITIONS: Record<CanonicalPos, CanonicalPos[]> = {
  GK: [],
  DL: ["WBL", "DC", "DR", "ML"],
  DC: ["DL", "DR", "DM"],
  DR: ["WBR", "DC", "DL", "MR"],
  WBL: ["DL", "ML", "AML", "WBR"],
  WBR: ["DR", "MR", "AMR", "WBL"],
  DM: ["MC", "DC"],
  ML: ["AML", "WBL", "DL", "MR", "MC"],
  MC: ["DM", "AMC", "ML", "MR"],
  MR: ["AMR", "WBR", "DR", "ML", "MC"],
  AML: ["ML", "AMC", "AMR", "ST", "WBL"],
  AMC: ["MC", "AML", "AMR", "ST"],
  AMR: ["MR", "AMC", "AML", "ST", "WBR"],
  ST: ["AMC", "AML", "AMR"],
};

const BAND_NEIGHBORS: Record<CanonicalPos, CanonicalPos[]> = {
  GK: [],
  DL: ["DM", "AML"],
  DC: ["WBL", "WBR", "MC"],
  DR: ["DM", "AMR"],
  WBL: ["DC", "MC"],
  WBR: ["DC", "MC"],
  DM: ["DL", "DR", "AMC"],
  ML: ["AMC", "ST"],
  MC: ["AML", "AMR", "WBL", "WBR"],
  MR: ["AMC", "ST"],
  AML: ["MC", "DL"],
  AMC: ["DM", "ML", "MR"],
  AMR: ["MC", "DR"],
  ST: ["ML", "MR", "MC"],
};

function addSidePositions(
  set: Set<CanonicalPos>,
  base: "D" | "WB" | "M" | "AM",
  sidesRaw: string
): void {
  const s = sidesRaw.toUpperCase();
  const hasL = s.includes("L") || s.includes("T"); // English Left or Vietnamese Trái
  const hasR = s.includes("R") || s.includes("P"); // English Right or Vietnamese Phải
  const hasC = s.includes("C") || s.includes("G"); // English Center or Vietnamese Giữa

  if (base === "D") {
    if (hasL) set.add("DL");
    if (hasR) set.add("DR");
    if (hasC || (!hasL && !hasR)) set.add("DC");
  } else if (base === "WB") {
    if (hasL) set.add("WBL");
    if (hasR) set.add("WBR");
    if (!hasL && !hasR) {
      set.add("WBL");
      set.add("WBR");
    }
  } else if (base === "M") {
    if (hasL) set.add("ML");
    if (hasR) set.add("MR");
    if (hasC || (!hasL && !hasR)) set.add("MC");
  } else if (base === "AM") {
    if (hasL) set.add("AML");
    if (hasR) set.add("AMR");
    if (hasC || (!hasL && !hasR)) set.add("AMC");
  }
}

export function parsePlayerPositions(
  posStr: string,
  explicitPositions?: string[],
  isGoalkeeper?: boolean
): Set<CanonicalPos> {
  const result = new Set<CanonicalPos>();
  if (isGoalkeeper) {
    result.add("GK");
  }

  const combined = [posStr, ...(explicitPositions ?? [])]
    .filter((s) => Boolean(s && s.trim()))
    .join(", ");

  if (!combined) return result;

  const norm = normalizeSearch(combined).toUpperCase();
  if (/\b(GK|GOALKEEPER|TM|THU MON)\b/.test(norm)) {
    result.add("GK");
  }

  // Direct canonical codes (e.g., "AML", "DCL", "WBL", "ST", "DM", "MC")
  const directChecks: Array<[RegExp, CanonicalPos]> = [
    [/\bWBL\b|\bWB\s*\(?L\)?\b|\bWING[\s-]?BACK\s*\(?L/i, "WBL"],
    [/\bWBR\b|\bWB\s*\(?R\)?\b|\bWING[\s-]?BACK\s*\(?R/i, "WBR"],
    [/\bDL\b|\bLB\b|\bDEFENDER\s*\(?L/i, "DL"],
    [/\bDR\b|\bRB\b|\bDEFENDER\s*\(?R/i, "DR"],
    [/\bDC[LR]?\b|\bCB\b|\bSW\b|\bTRUNG VE\b|\bDEFENDER\s*\(?C/i, "DC"],
    [/\bDM[CLR]?\b|\bCDM\b|\bTVPN\b/i, "DM"],
    [/\bAML\b|\bLW\b/i, "AML"],
    [/\bAMR\b|\bRW\b/i, "AMR"],
    [/\bAMC\b|\bCAM\b/i, "AMC"],
    [/\bML\b|\bLM\b/i, "ML"],
    [/\bMR\b|\bRM\b/i, "MR"],
    [/\bMC[LR]?\b|\bCM\b/i, "MC"],
    [/\bST[CLR]?\b|\bCF\b|\bFC\b|\bSTRIKER\b|\bTIEN DAO\b|\bTD\b/i, "ST"],
  ];
  for (const [rx, pos] of directChecks) {
    if (rx.test(norm)) {
      result.add(pos);
    }
  }

  // FM composite notation: "D/WB (RL)", "M/AM (RLC)", "D (RC)", "AM (LC)", "ST (C)"
  const segments = norm.split(/[,;]+/);
  for (const rawSeg of segments) {
    const seg = rawSeg.trim();
    if (!seg) continue;

    // Match e.g. "D/WB (RL)" or "AM (RLC)" or "M (C)"
    const parenMatch = seg.match(
      /^([A-Z/\s]+?)\s*\(([RLCGTP\s/]+)\)$/
    );
    if (parenMatch) {
      const prefixes = parenMatch[1]
        .split("/")
        .map((x) => x.trim())
        .filter(Boolean);
      const sides = parenMatch[2].replace(/[\s/]+/g, "");
      for (const prefix of prefixes) {
        if (prefix === "D" || prefix === "HV" || prefix === "HAU VE") {
          addSidePositions(result, "D", sides);
        } else if (prefix === "WB" || prefix === "HVC") {
          addSidePositions(result, "WB", sides);
        } else if (prefix === "DM") {
          result.add("DM");
        } else if (prefix === "M" || prefix === "TV") {
          addSidePositions(result, "M", sides);
        } else if (prefix === "AM" || prefix === "TVTC") {
          addSidePositions(result, "AM", sides);
        } else if (prefix === "ST" || prefix === "F" || prefix === "TD") {
          result.add("ST");
        }
      }
      continue;
    }

    // Bare tokens without parens like "DM", "ST", "GK"
    if (seg === "DM") result.add("DM");
    if (seg === "ST" || seg === "CF") result.add("ST");
    if (seg === "DC" || seg === "CB") result.add("DC");
    if (seg === "MC" || seg === "CM") result.add("MC");
    if (seg === "AMC") result.add("AMC");
  }

  return result;
}

export type PositionFamiliarity =
  | "natural"
  | "accomplished"
  | "unfamiliar"
  | "out_of_position";

const FAMILIARITY_LABEL_VI: Record<PositionFamiliarity, string> = {
  natural: "Sở trường",
  accomplished: "Đá tốt",
  unfamiliar: "Đá tạm",
  out_of_position: "Trái sở trường",
};

function evaluatePositionFamiliarity(
  playerPositions: Set<CanonicalPos>,
  targetPositions: CanonicalPos[],
  isGkRole: boolean,
  playerIsGk: boolean
): { familiarity: PositionFamiliarity; bonus: number } {
  if (isGkRole) {
    if (playerIsGk || playerPositions.has("GK")) {
      return { familiarity: "natural", bonus: 5 };
    }
    return { familiarity: "out_of_position", bonus: -68 };
  }

  // Non-GK role: heavily penalize pure goalkeepers
  if (playerIsGk && playerPositions.size <= 1) {
    return { familiarity: "out_of_position", bonus: -68 };
  }

  if (playerPositions.size === 0) {
    return { familiarity: "unfamiliar", bonus: -8 };
  }

  for (const target of targetPositions) {
    if (playerPositions.has(target)) {
      return { familiarity: "natural", bonus: 5 };
    }
  }

  for (const target of targetPositions) {
    const adj = ADJACENT_POSITIONS[target] ?? [];
    for (const a of adj) {
      if (playerPositions.has(a)) {
        return { familiarity: "accomplished", bonus: -4 };
      }
    }
  }

  for (const target of targetPositions) {
    const band = BAND_NEIGHBORS[target] ?? [];
    for (const b of band) {
      if (playerPositions.has(b)) {
        return { familiarity: "unfamiliar", bonus: -13 };
      }
    }
  }

  return { familiarity: "out_of_position", bonus: -28 };
}

// ============================================================================
// Role Rating Engine
// ============================================================================

export type FitGrade = "S" | "A" | "B" | "C" | "D";

export interface AttrContribution {
  attr: AttrKey;
  labelVi: string;
  value: number;
  weight: number;
  isKey: boolean;
}

export interface RoleFitScore {
  player: TacticalPlayer;
  roleId: RoleId;
  score: number; // 0..100
  rawAttrScore: number; // 0..100
  positionBonus: number;
  familiarity: PositionFamiliarity;
  familiarityLabelVi: string;
  grade: FitGrade;
  strengths: AttrContribution[]; // Top 3
  gaps: AttrContribution[]; // Top 2
  breakdown: AttrContribution[];
  isEstimated: boolean;
}

export function gradeFromScore(score: number): FitGrade {
  if (score >= 85) return "S";
  if (score >= 75) return "A";
  if (score >= 65) return "B";
  if (score >= 54) return "C";
  return "D";
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function playerHasFullAttrs(player: TacticalPlayer): boolean {
  if (player.hasFullAttrs === true) return true;
  if (!player.attrs) return false;
  let nonZero = 0;
  for (const v of Object.values(player.attrs)) {
    if (typeof v === "number" && v > 0) nonZero++;
    if (nonZero >= 8) return true;
  }
  return false;
}

function estimateAttrFromCa(ca: number, pa: number, age: number): number {
  const effectiveCa =
    ca > 0 ? ca : pa > 0 ? Math.max(80, Math.round(pa * 0.72)) : 110;
  // FM calibration: CA 180 -> ~16.5, CA 150 -> ~14.2, CA 120 -> ~12.0, CA 90 -> ~9.8
  const youthBoost = age > 0 && age <= 21 && pa > effectiveCa + 20 ? 0.35 : 0;
  return clamp(Number((4.0 + (effectiveCa / 200) * 13.6 + youthBoost).toFixed(1)), 5, 19);
}

export function scorePlayerForRole(
  player: TacticalPlayer,
  roleId: RoleId,
  slotCanonicalPos?: CanonicalPos
): RoleFitScore {
  const role = TACTICAL_ROLES[roleId];
  const parsedPos = parsePlayerPositions(
    player.position,
    player.positions,
    player.isGoalkeeper
  );
  const playerIsGk =
    Boolean(player.isGoalkeeper) ||
    (parsedPos.has("GK") && parsedPos.size === 1);
  const targetPositions: CanonicalPos[] = slotCanonicalPos
    ? [slotCanonicalPos]
    : role.compatiblePositions;

  const { familiarity, bonus: positionBonus } = evaluatePositionFamiliarity(
    parsedPos,
    targetPositions,
    role.group === "GK",
    playerIsGk
  );

  const hasFull = playerHasFullAttrs(player);
  const keySet = new Set<AttrKey>(role.keyAttrs);
  const breakdown: AttrContribution[] = [];

  let weightedSum = 0;
  let totalWeight = 0;

  if (hasFull) {
    for (const [k, weight] of Object.entries(role.weights)) {
      if (weight === undefined) continue;
      const attrKey = k as AttrKey;
      const rawVal = player.attrs?.[attrKey];
      const val = typeof rawVal === "number" && rawVal > 0 ? clamp(rawVal, 1, 20) : 8;
      weightedSum += val * weight;
      totalWeight += weight;
      breakdown.push({
        attr: attrKey,
        labelVi: ATTR_LABELS_VI[attrKey],
        value: val,
        weight,
        isKey: keySet.has(attrKey),
      });
    }
  } else {
    const estBase = estimateAttrFromCa(player.ca, player.pa, player.age);
    for (const [k, weight] of Object.entries(role.weights)) {
      if (weight === undefined) continue;
      const attrKey = k as AttrKey;
      const existing = player.attrs?.[attrKey];
      const val =
        typeof existing === "number" && existing > 0
          ? clamp(existing, 1, 20)
          : Math.round(estBase);
      weightedSum += val * weight;
      totalWeight += weight;
      breakdown.push({
        attr: attrKey,
        labelVi: ATTR_LABELS_VI[attrKey],
        value: val,
        weight,
        isKey: keySet.has(attrKey),
      });
    }
  }

  const weightedAvg = totalWeight > 0 ? weightedSum / totalWeight : 10;

  let rawAttrScore: number;
  if (hasFull) {
    // 17.0 avg -> 93, 15.0 -> 82, 13.0 -> 71, 11.0 -> 60, 9.0 -> 49
    rawAttrScore = clamp(Math.round((weightedAvg / 18.2) * 100), 10, 98);
  } else {
    // Fallback CA/PA calibration (CA 175 -> 90, 150 -> 80, 130 -> 72, 110 -> 63)
    const ca = player.ca > 0 ? player.ca : 110;
    const paBonus =
      player.age > 0 && player.age <= 22 && player.pa > ca + 20
        ? Math.min(3, Math.round((player.pa - ca) / 18))
        : 0;
    rawAttrScore = clamp(Math.round(25 + (ca / 200) * 72 + paBonus), 15, 95);
  }

  const finalScore = clamp(Math.round(rawAttrScore + positionBonus), 5, 99);

  // Sort breakdown: key attrs first, then by weight desc
  breakdown.sort((a, b) => {
    if (a.isKey !== b.isKey) return a.isKey ? -1 : 1;
    return b.weight - a.weight || b.value - a.value;
  });

  // Top 3 strengths (highest value, tie-break by weight)
  const strengths = [...breakdown]
    .sort((a, b) => b.value - a.value || b.weight - a.weight)
    .slice(0, 3);

  // Top 2 gaps (lowest value among weighted attrs, never overlapping strengths;
  // omit when attributes are uniform CA-estimated placeholders)
  const strengthAttrs = new Set(strengths.map((s) => s.attr));
  const hasValueSpread =
    hasFull &&
    breakdown.length > 1 &&
    breakdown.some((b) => b.value !== breakdown[0].value);
  const gaps = hasValueSpread
    ? [...breakdown]
        .filter((b) => !strengthAttrs.has(b.attr))
        .sort((a, b) => {
          const aImpact = a.value - (a.isKey ? 1.5 : 0);
          const bImpact = b.value - (b.isKey ? 1.5 : 0);
          return aImpact - bImpact;
        })
        .slice(0, 2)
    : [];

  return {
    player,
    roleId,
    score: finalScore,
    rawAttrScore,
    positionBonus,
    familiarity,
    familiarityLabelVi: FAMILIARITY_LABEL_VI[familiarity],
    grade: gradeFromScore(finalScore),
    strengths,
    gaps,
    breakdown,
    isEstimated: !hasFull,
  };
}

// ============================================================================
// Hungarian Algorithm (Maximum-Weight Bipartite Assignment for Optimal Best XI)
// ============================================================================

/**
 * Solves maximum-weight assignment for rows (slots) x cols (players).
 * Returns an array of length `rows` where `result[r]` is the assigned col index
 * or `-1` if no real player could be assigned.
 */
function solveMaxWeightAssignment(weights: number[][]): number[] {
  const numRows = weights.length;
  if (numRows === 0) return [];
  const numCols = weights[0]?.length ?? 0;
  if (numCols === 0) return new Array<number>(numRows).fill(-1);

  const n = Math.max(numRows, numCols);
  let maxVal = 0;
  for (let i = 0; i < numRows; i++) {
    for (let j = 0; j < numCols; j++) {
      if (weights[i][j] > maxVal) maxVal = weights[i][j];
    }
  }

  // Convert maximization to minimization cost matrix of size n x n (1-indexed for Kuhn-Munkres)
  const dummyPenalty = maxVal + 10000;
  const cost: number[][] = Array.from({ length: n + 1 }, () =>
    new Array<number>(n + 1).fill(0)
  );
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= n; j++) {
      if (i <= numRows && j <= numCols) {
        cost[i][j] = maxVal - weights[i - 1][j - 1];
      } else if (i <= numRows) {
        cost[i][j] = dummyPenalty;
      } else {
        cost[i][j] = 0;
      }
    }
  }

  const u = new Array<number>(n + 1).fill(0);
  const v = new Array<number>(n + 1).fill(0);
  const p = new Array<number>(n + 1).fill(0);
  const way = new Array<number>(n + 1).fill(0);

  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array<number>(n + 1).fill(Infinity);
    const used = new Array<boolean>(n + 1).fill(false);

    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity;
      let j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (!used[j]) {
          const cur = cost[i0][j] - u[i0] - v[j];
          if (cur < minv[j]) {
            minv[j] = cur;
            way[j] = j0;
          }
          if (minv[j] < delta) {
            delta = minv[j];
            j1 = j;
          }
        }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) {
          u[p[j]] += delta;
          v[j] -= delta;
        } else {
          minv[j] -= delta;
        }
      }
      j0 = j1;
    } while (p[j0] !== 0);

    do {
      const j1 = way[j0];
      p[j0] = p[j1];
      j0 = j1;
    } while (j0 !== 0);
  }

  const assignment = new Array<number>(numRows).fill(-1);
  for (let j = 1; j <= n; j++) {
    const row = p[j] - 1;
    const col = j - 1;
    if (row >= 0 && row < numRows && col >= 0 && col < numCols) {
      assignment[row] = col;
    }
  }
  return assignment;
}

// ============================================================================
// Optimal Best XI, Squad Depth Matrix & Recruitment Gap Radar
// ============================================================================

export type DepthStatus = "abundant" | "adequate" | "thin" | "critical";

export const DEPTH_STATUS_LABELS_VI: Record<DepthStatus, string> = {
  abundant: "Dư dả",
  adequate: "Đủ dùng",
  thin: "Mỏng",
  critical: "Thiếu cấp bách",
};

export interface CandidateRankItem {
  fit: RoleFitScore;
  isStarterHere: boolean;
  startingSlotId: string | null;
  startingSlotLabel: string | null;
}

export interface SlotAssignment {
  slot: FormationSlot;
  roleId: RoleId;
  role: TacticalRoleDef;
  starter: RoleFitScore | null;
  backup: CandidateRankItem | null;
  thirdChoice: CandidateRankItem | null;
  topCandidates: CandidateRankItem[];
  depthStatus: DepthStatus;
  depthLabelVi: string;
  missingAttrs: AttrContribution[];
}

export interface RecruitmentGap {
  slotId: string;
  slotCode: PositionSlotCode;
  slotLabelVi: string;
  roleId: RoleId;
  roleNameVi: string;
  severity: "critical" | "thin";
  starterScore: number;
  backupScore: number;
  reasonVi: string;
  targetAttrs: string[];
  suggestedMinCa: number;
}

export interface BestXIResult {
  formation: FormationDef;
  slots: SlotAssignment[];
  overallFit: number;
  overallGrade: FitGrade;
  avgCa: number;
  avgAge: number;
  abundantCount: number;
  adequateCount: number;
  thinCount: number;
  criticalCount: number;
  weakestSlots: SlotAssignment[];
  recruitmentGaps: RecruitmentGap[];
  unavailablePlayers: TacticalPlayer[];
  benchPlayers: TacticalPlayer[];
  isEstimated: boolean;
}

export function normalizePercentStat(raw: number | undefined): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return 0;
  if (raw > 100) {
    // FM27 stores condition/sharpness in 0..10000 scale
    return clamp(Math.round(raw / 100), 0, 100);
  }
  return clamp(Math.round(raw), 0, 100);
}

export function computeOptimalBestXI(
  players: TacticalPlayer[],
  formationId: FormationId,
  excludeUnavailable: boolean,
  roleOverrides?: Partial<Record<string, RoleId>>
): BestXIResult {
  const formation = FORMATIONS[formationId] ?? FORMATIONS["4-2-3-1-gegenpress"];
  const unavailablePlayers = players.filter((p) => p.injured || p.suspended);
  const eligible = excludeUnavailable
    ? players.filter((p) => !p.injured && !p.suspended)
    : [...players];

  const resolvedRoles: RoleId[] = formation.slots.map(
    (slot) => roleOverrides?.[slot.id] ?? slot.defaultRole
  );

  // Score matrix: [slotIdx][playerIdx]
  const scoreGrid: RoleFitScore[][] = formation.slots.map((slot, sIdx) =>
    eligible.map((p) =>
      scorePlayerForRole(p, resolvedRoles[sIdx], slot.canonicalPos)
    )
  );

  // Weight matrix for Hungarian assignment (include subtle CA & condition tie-breakers so identical scores prefer stronger/fitter players)
  const weightMatrix: number[][] = scoreGrid.map((row) =>
    row.map((fit) => {
      const caTie = (fit.player.ca || 100) * 0.015;
      const availPenalty =
        fit.player.injured || fit.player.suspended ? -6 : 0;
      return fit.score * 10 + caTie + availPenalty;
    })
  );

  const assignment = solveMaxWeightAssignment(weightMatrix);

  // Map player key -> starting slot info
  const starterSlotByPlayer = new Map<
    string,
    { slotId: string; slotLabel: string }
  >();
  assignment.forEach((pIdx, sIdx) => {
    if (pIdx >= 0 && eligible[pIdx]) {
      const slot = formation.slots[sIdx];
      starterSlotByPlayer.set(eligible[pIdx].refKey, {
        slotId: slot.id,
        slotLabel: slot.code,
      });
    }
  });

  // Compute average starter CA to help suggest realistic scouting targets
  let starterCaSum = 0;
  let starterCaCount = 0;
  let starterAgeSum = 0;
  let starterAgeCount = 0;
  assignment.forEach((pIdx) => {
    if (pIdx >= 0 && eligible[pIdx]) {
      if (eligible[pIdx].ca > 0) {
        starterCaSum += eligible[pIdx].ca;
        starterCaCount++;
      }
      if (eligible[pIdx].age > 0) {
        starterAgeSum += eligible[pIdx].age;
        starterAgeCount++;
      }
    }
  });
  const avgCa = starterCaCount > 0 ? Math.round(starterCaSum / starterCaCount) : 0;
  const avgAge =
    starterAgeCount > 0
      ? Number((starterAgeSum / starterAgeCount).toFixed(1))
      : 0;

  const slotAssignments: SlotAssignment[] = formation.slots.map((slot, sIdx) => {
    const roleId = resolvedRoles[sIdx];
    const role = TACTICAL_ROLES[roleId];
    const assignedIdx = assignment[sIdx];
    const starter =
      assignedIdx >= 0 && scoreGrid[sIdx][assignedIdx]
        ? scoreGrid[sIdx][assignedIdx]
        : null;

    // Rank all eligible players for this slot
    const rankedAll: CandidateRankItem[] = [...scoreGrid[sIdx]]
      .sort((a, b) => b.score - a.score || b.player.ca - a.player.ca)
      .map((fit) => {
        const startInfo = starterSlotByPlayer.get(fit.player.refKey);
        const isStarterHere = startInfo?.slotId === slot.id;
        return {
          fit,
          isStarterHere,
          startingSlotId: startInfo?.slotId ?? null,
          startingSlotLabel: startInfo?.slotLabel ?? null,
        };
      });

    // Prefer dedicated (non-starting elsewhere) players for Backup & 3rd choice,
    // falling back to versatile starters if no decent dedicated backup exists.
    const nonStartersForSlot = rankedAll.filter(
      (c) => !c.isStarterHere && c.startingSlotId === null
    );
    const otherCandidates = rankedAll.filter((c) => !c.isStarterHere);

    const pickBackup = (): CandidateRankItem | null => {
      const bestBench = nonStartersForSlot[0];
      if (bestBench && bestBench.fit.score >= 52) return bestBench;
      return otherCandidates[0] ?? bestBench ?? null;
    };

    const backup = pickBackup();
    const thirdChoice =
      nonStartersForSlot.find(
        (c) => !backup || c.fit.player.refKey !== backup.fit.player.refKey
      ) ??
      otherCandidates.find(
        (c) => !backup || c.fit.player.refKey !== backup.fit.player.refKey
      ) ??
      null;

    // Top 5 candidates for Inspector Drawer: ensure starter is included, then best others
    const topCandidates = rankedAll.slice(0, 5);
    if (
      starter &&
      !topCandidates.some((c) => c.fit.player.refKey === starter.player.refKey)
    ) {
      topCandidates.splice(0, 0, {
        fit: starter,
        isStarterHere: true,
        startingSlotId: slot.id,
        startingSlotLabel: slot.code,
      });
      topCandidates.pop();
    }

    // Evaluate depth status
    const starterScore = starter?.score ?? 0;
    const dedicatedBackup =
      backup && backup.startingSlotId === null ? backup.fit.score : 0;
    const anyBackupScore = backup?.fit.score ?? 0;
    const thirdScore =
      thirdChoice && thirdChoice.startingSlotId === null
        ? thirdChoice.fit.score
        : 0;

    let depthStatus: DepthStatus;
    if (
      !starter ||
      starterScore < 62 ||
      starter.familiarity === "out_of_position" ||
      (starterScore < 70 && anyBackupScore < 55)
    ) {
      depthStatus = "critical";
    } else if (
      starterScore < 73 ||
      dedicatedBackup < 58 ||
      (backup && backup.startingSlotId !== null && anyBackupScore < 70)
    ) {
      depthStatus = "thin";
    } else if (starterScore >= 79 && dedicatedBackup >= 70 && thirdScore >= 60) {
      depthStatus = "abundant";
    } else {
      depthStatus = "adequate";
    }

    // Missing attributes to scout for
    const missingAttrs: AttrContribution[] = starter
      ? starter.gaps.filter((g) => g.value < 14)
      : role.keyAttrs.slice(0, 3).map((attr) => ({
          attr,
          labelVi: ATTR_LABELS_VI[attr],
          value: 0,
          weight: role.weights[attr] ?? 0.1,
          isKey: true,
        }));

    const finalMissingAttrs =
      missingAttrs.length > 0
        ? missingAttrs
        : starter
        ? starter.gaps
        : [];

    return {
      slot,
      roleId,
      role,
      starter,
      backup,
      thirdChoice,
      topCandidates,
      depthStatus,
      depthLabelVi: DEPTH_STATUS_LABELS_VI[depthStatus],
      missingAttrs: finalMissingAttrs,
    };
  });

  const starterScores = slotAssignments.map((s) => s.starter?.score ?? 0);
  const overallFit =
    starterScores.length > 0
      ? Math.round(
          starterScores.reduce((acc, v) => acc + v, 0) / starterScores.length
        )
      : 0;

  let abundantCount = 0;
  let adequateCount = 0;
  let thinCount = 0;
  let criticalCount = 0;
  for (const s of slotAssignments) {
    if (s.depthStatus === "abundant") abundantCount++;
    else if (s.depthStatus === "adequate") adequateCount++;
    else if (s.depthStatus === "thin") thinCount++;
    else criticalCount++;
  }

  const weakestSlots = [...slotAssignments]
    .sort((a, b) => (a.starter?.score ?? 0) - (b.starter?.score ?? 0))
    .slice(0, 3);

  // Recruitment gap recommendations
  const recruitmentGaps: RecruitmentGap[] = slotAssignments
    .filter((s) => s.depthStatus === "critical" || s.depthStatus === "thin")
    .sort((a, b) => {
      if (a.depthStatus !== b.depthStatus) {
        return a.depthStatus === "critical" ? -1 : 1;
      }
      return (a.starter?.score ?? 0) - (b.starter?.score ?? 0);
    })
    .map((s) => {
      const starterScore = s.starter?.score ?? 0;
      const backupScore =
        s.backup && s.backup.startingSlotId === null ? s.backup.fit.score : 0;

      let reasonVi: string;
      if (!s.starter) {
        reasonVi = `Chưa có cầu thủ khả dụng cho vị trí ${s.slot.code}.`;
      } else if (s.starter.familiarity === "out_of_position") {
        reasonVi = `${s.starter.player.name} đang phải đá trái sở trường (${s.starter.player.position || "không rõ"}).`;
      } else if (starterScore < 65) {
        reasonVi = `Đá chính (${s.starter.player.name}) mới đạt ${starterScore}% độ tương thích cho vai trò ${s.role.code}.`;
      } else if (backupScore < 58) {
        reasonVi = `Thiếu dự bị chuyên biệt chất lượng sau ${s.starter.player.name} (dự bị hiện đạt ${backupScore}%).`;
      } else {
        reasonVi = `Cần nâng cấp chất lượng để đạt chuẩn đá chính cho vai trò ${s.role.nameVi}.`;
      }

      const targetAttrs =
        s.missingAttrs.length > 0
          ? s.missingAttrs.map((m) => m.labelVi)
          : s.role.keyAttrs.slice(0, 3).map((k) => ATTR_LABELS_VI[k]);

      const suggestedMinCa =
        avgCa > 0
          ? clamp(
              s.depthStatus === "critical" ? avgCa - 2 : avgCa - 8,
              95,
              175
            )
          : 130;

      return {
        slotId: s.slot.id,
        slotCode: s.slot.code,
        slotLabelVi: s.slot.labelVi,
        roleId: s.roleId,
        roleNameVi: s.role.nameVi,
        severity: s.depthStatus === "critical" ? "critical" : "thin",
        starterScore,
        backupScore,
        reasonVi,
        targetAttrs,
        suggestedMinCa,
      };
    });

  const benchPlayers = eligible.filter(
    (p) => !starterSlotByPlayer.has(p.refKey)
  );
  const isEstimated =
    eligible.length > 0 && !eligible.some((p) => playerHasFullAttrs(p));

  return {
    formation,
    slots: slotAssignments,
    overallFit,
    overallGrade: gradeFromScore(overallFit),
    avgCa,
    avgAge,
    abundantCount,
    adequateCount,
    thinCount,
    criticalCount,
    weakestSlots,
    recruitmentGaps,
    unavailablePlayers,
    benchPlayers,
    isEstimated,
  };
}

// ============================================================================
// Bridge v5.3.0 Fallback Builder (From SquadPlayer[])
// ============================================================================

export function buildFallbackTacticsFromSquad(
  squad: SquadPlayer[],
  clubName: string
): TacticsResponse {
  const players: TacticalPlayer[] = (squad ?? []).map((p) => {
    const posStr = p.position ?? "";
    const parsed = Array.from(
      parsePlayerPositions(posStr, undefined, p.isGoalkeeper)
    );
    return {
      refKey: p.refKey,
      uid: p.uid,
      name: p.name,
      age: p.age ?? 0,
      position: posStr,
      positions: parsed,
      isGoalkeeper: p.isGoalkeeper,
      ca: p.ca ?? 0,
      pa: p.pa ?? 0,
      condition: normalizePercentStat(p.condition),
      sharpness: normalizePercentStat(p.sharpness),
      injured: Boolean(p.isInjured),
      injuryDescription: p.injuryText ?? "",
      suspended: Boolean((p.suspensions ?? 0) > 0),
      suspensions: p.suspensions ?? 0,
      shirtNumber: p.squadNumber ?? 0,
      attrs: {},
      hasFullAttrs: false,
    };
  });

  return {
    ok: true,
    clubName: clubName || "Đội bóng hiện tại",
    tacticName: "Phân tích đội hình chuẩn",
    formation: "4-2-3-1 Gegenpress",
    tacticalStyle: "Ước tính theo CA/Vị trí",
    mentality: "",
    familiarity: 0,
    players,
    source: "fallback",
  };
}
