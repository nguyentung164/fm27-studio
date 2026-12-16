import type {
  PartnershipItem,
  SquadPlayer,
  TacticsGridCell,
} from "../types";
import { extractCanonicalPositionTokens } from "./scoutQueryBuilder";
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
  /** Primary natural position(s) from FM27 NaturalPositionShortString when available. */
  naturalPosition?: string;
  positions: string[];
  /** Exact 1..20 per-position proficiency ratings read directly from FM27 RAM (PLAYING_DATA[0..14]). */
  positionRatings?: Partial<Record<CanonicalPos | "SW", number>>;
  /** Exact 1..20 left/right foot ratings read from FM27 RAM (PLAYING_DATA[39..40]). */
  leftFoot?: number;
  rightFoot?: number;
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
  /** Team cohesion 0–100 from FM27 (null/undefined when unknown). */
  cohesion?: number | null;
  /** Name of the team the tactics belong to (e.g. "Man Utd U21s"). */
  teamName?: string;
  players: TacticalPlayer[];
  source?: "live" | "fallback";
}

/** A team whose tactics can be read/edited: managed club teams or managed national teams. */
export interface TacticsTeamOption {
  scope: "club" | "nation";
  index: number;
  name: string;
  label: string;
  clubName: string;
  playerCount: number;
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
  | "AMCL"
  | "AMC"
  | "AMCR"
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
      { id: "AML", code: "AML", canonicalPos: "AML", labelVi: "Tiền đạo cánh trái", x: 16, y: 28, defaultRole: "IF", allowedRoles: ["IF", "IW", "W", "AP"] },
      { id: "AMC", code: "AMC", canonicalPos: "AMC", labelVi: "Tiền vệ công", x: 50, y: 30, defaultRole: "AP", allowedRoles: ["AP", "SS", "MEZ", "DLF"] },
      { id: "AMR", code: "AMR", canonicalPos: "AMR", labelVi: "Tiền đạo cánh phải", x: 84, y: 28, defaultRole: "IW", allowedRoles: ["IW", "IF", "W", "AP"] },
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
      { id: "ML", code: "ML", canonicalPos: "ML", labelVi: "Tiền vệ trái", x: 14, y: 45, defaultRole: "W", allowedRoles: ["W", "IW", "IF"] },
      { id: "MCL", code: "MCL", canonicalPos: "MC", labelVi: "Tiền vệ trung tâm trái", x: 37, y: 46, defaultRole: "BBM", allowedRoles: ["BBM", "CM", "BWM", "DLP", "MEZ"] },
      { id: "MCR", code: "MCR", canonicalPos: "MC", labelVi: "Tiền vệ trung tâm phải", x: 63, y: 46, defaultRole: "CM", allowedRoles: ["CM", "DLP", "BBM", "BWM", "AP"] },
      { id: "MR", code: "MR", canonicalPos: "MR", labelVi: "Tiền vệ phải", x: 86, y: 45, defaultRole: "W", allowedRoles: ["W", "IW", "IF"] },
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
      { id: "WBL", code: "WBL", canonicalPos: "WBL", labelVi: "Wing-Back trái", x: 13, y: 54, defaultRole: "WB", allowedRoles: ["WB", "FB", "W"] },
      { id: "DM", code: "DM", canonicalPos: "DM", labelVi: "Tiền vệ trụ", x: 50, y: 60, defaultRole: "DLP", allowedRoles: ["DLP", "A", "DM", "BWM"] },
      { id: "MCL", code: "MCL", canonicalPos: "MC", labelVi: "Tiền vệ trái", x: 33, y: 42, defaultRole: "MEZ", allowedRoles: ["MEZ", "BBM", "CM", "AP", "BWM"] },
      { id: "MCR", code: "MCR", canonicalPos: "MC", labelVi: "Tiền vệ phải", x: 67, y: 42, defaultRole: "BBM", allowedRoles: ["BBM", "CM", "MEZ", "AP", "BWM"] },
      { id: "WBR", code: "WBR", canonicalPos: "WBR", labelVi: "Wing-Back phải", x: 87, y: 54, defaultRole: "WB", allowedRoles: ["WB", "FB", "W"] },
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
      { id: "AML", code: "AML", canonicalPos: "AMC", labelVi: "Tiền vệ công trái", x: 31, y: 30, defaultRole: "AP", allowedRoles: ["AP", "SS", "MEZ", "IW", "IF"] },
      { id: "AMR", code: "AMR", canonicalPos: "AMC", labelVi: "Tiền vệ công phải", x: 69, y: 30, defaultRole: "SS", allowedRoles: ["SS", "AP", "MEZ", "IF", "IW"] },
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
// Position String Parser, RAM 1..20 Familiarity & Footedness Matrix
// ============================================================================

const CANONICAL_POS_SET = new Set<string>([
  "GK",
  "DL",
  "DC",
  "DR",
  "WBL",
  "WBR",
  "DM",
  "ML",
  "MC",
  "MR",
  "AML",
  "AMC",
  "AMR",
  "ST",
]);

/**
 * Same-corridor vertical neighbors (e.g. DL <-> WBL, DM <-> MC, ML <-> AML).
 * Only used as fallback when exact FM27 RAM `positionRatings` are unavailable.
 * Deliberately excludes cross-flank (DL <-> DR) and cross-role (DL <-> DC, AMC <-> ST)
 * so specialists are never displaced by out-of-position stars.
 */
const VERTICAL_NEIGHBORS: Record<CanonicalPos, CanonicalPos[]> = {
  GK: [],
  DL: ["WBL"],
  DC: [],
  DR: ["WBR"],
  WBL: ["DL", "ML"],
  WBR: ["DR", "MR"],
  DM: ["MC"],
  ML: ["AML", "WBL"],
  MC: ["DM", "AMC"],
  MR: ["AMR", "WBR"],
  AML: ["ML"],
  AMC: ["MC"],
  AMR: ["MR"],
  ST: [],
};

/**
 * Cross-corridor emergency shifts (still clearly out_of_position with heavy penalty,
 * distinguishable only from completely unrelated lines like ST at DC).
 */
const CROSS_CORRIDOR_NEIGHBORS: Record<CanonicalPos, CanonicalPos[]> = {
  GK: [],
  DL: ["DC", "DR", "ML"],
  DC: ["DL", "DR", "DM"],
  DR: ["DC", "DL", "MR"],
  WBL: ["AML", "WBR"],
  WBR: ["AMR", "WBL"],
  DM: ["DC"],
  ML: ["DL", "MR", "MC"],
  MC: ["ML", "MR"],
  MR: ["DR", "ML", "MC"],
  AML: ["AMC", "AMR", "ST", "WBL"],
  AMC: ["AML", "AMR", "ST"],
  AMR: ["AMC", "AML", "ST", "WBR"],
  ST: ["AMC", "AML", "AMR"],
};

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

  // Use the unified canonical position extractor (handles slash multi-clauses,
  // FM composite notation, and Vietnamese FM27 localization seamlessly).
  const extracted = extractCanonicalPositionTokens(combined);
  for (const tok of extracted) {
    if (tok === "SW") {
      result.add("DC");
    } else if (CANONICAL_POS_SET.has(tok)) {
      result.add(tok as CanonicalPos);
    } else if (tok === "D") {
      result.add("DC");
    } else if (tok === "WB") {
      result.add("WBL");
      result.add("WBR");
    } else if (tok === "M") {
      result.add("MC");
    } else if (tok === "AM") {
      result.add("AMC");
    }
  }

  // Fallback for verbose prose phrases (e.g. "Trung vệ", "Defender (Left)", "Wing-Back (R)")
  const norm = normalizeSearch(combined).toUpperCase();
  if (/\b(GK|GOALKEEPER|TM|THU MON)\b/.test(norm)) result.add("GK");
  if (/\bWING[\s-]?BACK\s*\(?L/i.test(norm)) result.add("WBL");
  if (/\bWING[\s-]?BACK\s*\(?R/i.test(norm)) result.add("WBR");
  if (/\bDEFENDER\s*\(?L/i.test(norm)) result.add("DL");
  if (/\bDEFENDER\s*\(?R/i.test(norm)) result.add("DR");
  if (/\bTRUNG VE\b|\bDEFENDER\s*\(?C/i.test(norm)) result.add("DC");
  if (/\bDCL\b|\bDCR\b/i.test(norm)) result.add("DC");
  if (/\bDML\b|\bDMR\b/i.test(norm)) result.add("DM");
  if (/\bMCL\b|\bMCR\b/i.test(norm)) result.add("MC");
  if (/\bAMCL\b|\bAMCR\b/i.test(norm)) result.add("AMC");
  if (/\bSTL\b|\bSTR\b/i.test(norm)) result.add("ST");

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

function resolveBestRamPositionRating(
  ratings: Partial<Record<CanonicalPos | "SW", number>> | undefined,
  targetPositions: CanonicalPos[]
): number | undefined {
  if (!ratings) return undefined;
  let hasAny = false;
  let best = 0;
  for (const v of Object.values(ratings)) {
    if (typeof v === "number" && Number.isFinite(v) && v > 0) {
      hasAny = true;
      break;
    }
  }
  if (!hasAny) return undefined;

  for (const target of targetPositions) {
    const val = ratings[target];
    if (typeof val === "number" && Number.isFinite(val) && val > best) {
      best = val;
    }
    if (target === "DC") {
      const sw = ratings.SW;
      if (typeof sw === "number" && Number.isFinite(sw) && sw > best) {
        best = sw;
      }
    }
  }
  return best > 0 ? clamp(Math.round(best), 1, 20) : 1;
}

function evaluatePositionFamiliarity(
  player: TacticalPlayer,
  playerPositions: Set<CanonicalPos>,
  targetPositions: CanonicalPos[],
  isGkRole: boolean,
  playerIsGk: boolean
): {
  familiarity: PositionFamiliarity;
  bonus: number;
  exactBonus: number;
  positionRating?: number;
} {
  const ramRating = resolveBestRamPositionRating(
    player.positionRatings,
    targetPositions
  );

  if (isGkRole) {
    if (ramRating !== undefined) {
      if (ramRating >= 18) {
        return {
          familiarity: "natural",
          bonus: 5,
          exactBonus: 5 + (ramRating - 18) * 0.6,
          positionRating: ramRating,
        };
      }
      if (ramRating >= 15) {
        return {
          familiarity: "accomplished",
          bonus: -1 + (ramRating - 15) * 1.5,
          exactBonus: -1 + (ramRating - 15) * 1.5,
          positionRating: ramRating,
        };
      }
      return {
        familiarity: "out_of_position",
        bonus: -68,
        exactBonus: -68,
        positionRating: ramRating,
      };
    }
    if (playerIsGk || playerPositions.has("GK")) {
      return { familiarity: "natural", bonus: 5, exactBonus: 5 };
    }
    return { familiarity: "out_of_position", bonus: -68, exactBonus: -68 };
  }

  // Non-GK role: heavily penalize pure goalkeepers
  if (playerIsGk && playerPositions.size <= 1 && (ramRating === undefined || ramRating < 12)) {
    return {
      familiarity: "out_of_position",
      bonus: -68,
      exactBonus: -68,
      positionRating: ramRating,
    };
  }

  // 1. Primary path: Exact FM27 1..20 RAM Position Ratings (100% authentic!)
  if (ramRating !== undefined) {
    if (ramRating >= 18) {
      return {
        familiarity: "natural",
        bonus: 5,
        exactBonus: 5 + (ramRating - 18) * 0.7, // 20 -> +6.4, 19 -> +5.7, 18 -> +5.0
        positionRating: ramRating,
      };
    }
    if (ramRating >= 15) {
      // Accomplished secondary (15..17): clearly below a 20/20 Natural specialist
      const b = -2 + (ramRating - 15) * 1.5; // 15 -> -2.0, 16 -> -0.5, 17 -> +1.0
      return {
        familiarity: "accomplished",
        bonus: Math.round(b),
        exactBonus: b,
        positionRating: ramRating,
      };
    }
    if (ramRating >= 12) {
      // Competent emergency cover (12..14)
      const b = -13 + (ramRating - 12) * 2; // 12 -> -13, 13 -> -11, 14 -> -9
      return {
        familiarity: "unfamiliar",
        bonus: b,
        exactBonus: b,
        positionRating: ramRating,
      };
    }
    if (ramRating >= 9) {
      // Awkward (9..11)
      const b = -26 + (ramRating - 9) * 3; // 9 -> -26, 10 -> -23, 11 -> -20
      return {
        familiarity: "out_of_position",
        bonus: b,
        exactBonus: b,
        positionRating: ramRating,
      };
    }
    // Unplayable (1..8)
    return {
      familiarity: "out_of_position",
      bonus: -42,
      exactBonus: -42,
      positionRating: ramRating,
    };
  }

  // 2. Fallback path: Position strings (with naturalPosition vs secondary separation)
  if (playerPositions.size === 0) {
    return { familiarity: "unfamiliar", bonus: -12, exactBonus: -12 };
  }

  const naturalPositions = player.naturalPosition
    ? parsePlayerPositions(player.naturalPosition, undefined, player.isGoalkeeper)
    : null;
  const hasDistinctNatural = Boolean(naturalPositions && naturalPositions.size > 0);

  if (hasDistinctNatural) {
    for (const target of targetPositions) {
      if (naturalPositions!.has(target)) {
        return { familiarity: "natural", bonus: 5, exactBonus: 5.8 };
      }
    }
  }

  for (const target of targetPositions) {
    if (playerPositions.has(target)) {
      if (hasDistinctNatural) {
        // Explicitly listed secondary position (not primary naturalPosition)
        return { familiarity: "accomplished", bonus: -1, exactBonus: -1.5 };
      }
      return { familiarity: "natural", bonus: 5, exactBonus: 5 };
    }
  }

  // Unlisted same-corridor vertical neighbor (e.g. DL -> WBL, DM -> MC)
  for (const target of targetPositions) {
    const vert = VERTICAL_NEIGHBORS[target] ?? [];
    for (const v of vert) {
      if (playerPositions.has(v)) {
        return { familiarity: "unfamiliar", bonus: -14, exactBonus: -14 };
      }
    }
  }

  // Unlisted cross-corridor shift (e.g. DL -> DC/DR, AMC -> ST): strictly out of position
  for (const target of targetPositions) {
    const cross = CROSS_CORRIDOR_NEIGHBORS[target] ?? [];
    for (const c of cross) {
      if (playerPositions.has(c)) {
        return { familiarity: "out_of_position", bonus: -28, exactBonus: -28 };
      }
    }
  }

  return { familiarity: "out_of_position", bonus: -42, exactBonus: -42 };
}

/**
 * Evaluates Left/Right footedness & flank-side affinity for a specific pitch slot & role.
 * Prevents putting pure left-footed players at DCR (e.g. Luke Shaw at Right CB) or wrong-footed
 * fullbacks/wingers, while rewarding authentic FM inverted/touchline combinations.
 */
function evaluateFootednessFit(
  player: TacticalPlayer,
  roleId: RoleId,
  slotCode: PositionSlotCode | undefined,
  parsedPositions: Set<CanonicalPos>
): { bonus: number; noteVi?: string; isWrongFoot: boolean } {
  if (!slotCode || slotCode === "GK" || slotCode === "DC" || slotCode === "DM" || slotCode === "MC" || slotCode === "AMC" || slotCode === "ST") {
    return { bonus: 0, isWrongFoot: false };
  }

  const L = typeof player.leftFoot === "number" && player.leftFoot > 0 ? player.leftFoot : 0;
  const R = typeof player.rightFoot === "number" && player.rightFoot > 0 ? player.rightFoot : 0;

  if (L > 0 && R > 0) {
    // Truly two-footed players thrive on either side
    if (L >= 15 && R >= 15) {
      return { bonus: 2, noteVi: "Thuận hai chân", isWrongFoot: false };
    }

    const leftStrong = L >= 15 && L > R;
    const rightStrong = R >= 15 && R > L;
    const rightWeak = R <= 10;
    const leftWeak = L <= 10;

    if (slotCode === "DCR") {
      if (rightStrong) return { bonus: 2, noteVi: "Chân phải · Hợp DCR", isWrongFoot: false };
      if (leftStrong) {
        const isBallPlaying = roleId === "BPD" || roleId === "WCB";
        const penalty = rightWeak ? (isBallPlaying ? -7.5 : -6) : -3.5;
        return {
          bonus: penalty,
          noteVi: rightWeak
            ? "Thuận chân trái · Trái kèo DCR"
            : "Thiên chân trái · Hơi trái kèo DCR",
          isWrongFoot: true,
        };
      }
      return { bonus: 0, isWrongFoot: false };
    }

    if (slotCode === "DCL") {
      if (leftStrong) return { bonus: 2.5, noteVi: "Chân trái · Rất hợp DCL", isWrongFoot: false };
      return { bonus: 0, isWrongFoot: false };
    }

    if (slotCode === "DL" || slotCode === "WBL" || slotCode === "ML") {
      if (roleId === "IWB") {
        if (rightStrong) return { bonus: 2.5, noteVi: "Chân phải · Hợp IWB trái", isWrongFoot: false };
        if (leftStrong && rightWeak) return { bonus: -2, noteVi: "IWB trái ưu tiên chân phải", isWrongFoot: false };
        return { bonus: 0, isWrongFoot: false };
      }
      if (leftStrong) return { bonus: 2.5, noteVi: "Chân trái · Hợp hành lang trái", isWrongFoot: false };
      if (rightStrong) {
        return {
          bonus: leftWeak ? -6 : -3,
          noteVi: "Chân phải · Trái kèo biên trái",
          isWrongFoot: true,
        };
      }
      return { bonus: 0, isWrongFoot: false };
    }

    if (slotCode === "DR" || slotCode === "WBR" || slotCode === "MR") {
      if (roleId === "IWB") {
        if (leftStrong) return { bonus: 2.5, noteVi: "Chân trái · Hợp IWB phải", isWrongFoot: false };
        if (rightStrong && leftWeak) return { bonus: -2, noteVi: "IWB phải ưu tiên chân trái", isWrongFoot: false };
        return { bonus: 0, isWrongFoot: false };
      }
      if (rightStrong) return { bonus: 2.5, noteVi: "Chân phải · Hợp hành lang phải", isWrongFoot: false };
      if (leftStrong) {
        return {
          bonus: rightWeak ? -6 : -3,
          noteVi: "Chân trái · Trái kèo biên phải",
          isWrongFoot: true,
        };
      }
      return { bonus: 0, isWrongFoot: false };
    }

    if (slotCode === "AML") {
      if (roleId === "IF" || roleId === "IW") {
        if (rightStrong) return { bonus: 2.5, noteVi: "Chân phải · Hợp cắt trong cánh trái", isWrongFoot: false };
        if (leftStrong && rightWeak) return { bonus: -2.5, noteVi: "IF/IW trái ưu tiên chân phải", isWrongFoot: false };
        return { bonus: 0, isWrongFoot: false };
      }
      if (roleId === "W") {
        if (leftStrong) return { bonus: 2.5, noteVi: "Chân trái · Hợp bám biên trái", isWrongFoot: false };
        if (rightStrong && leftWeak) return { bonus: -4, noteVi: "Winger trái ưu tiên chân trái", isWrongFoot: true };
        return { bonus: 0, isWrongFoot: false };
      }
      return { bonus: 0, isWrongFoot: false };
    }

    if (slotCode === "AMR") {
      if (roleId === "IF" || roleId === "IW") {
        if (leftStrong) return { bonus: 2.5, noteVi: "Chân trái · Hợp cắt trong cánh phải", isWrongFoot: false };
        if (rightStrong && leftWeak) return { bonus: -2.5, noteVi: "IF/IW phải ưu tiên chân trái", isWrongFoot: false };
        return { bonus: 0, isWrongFoot: false };
      }
      if (roleId === "W") {
        if (rightStrong) return { bonus: 2.5, noteVi: "Chân phải · Hợp bám biên phải", isWrongFoot: false };
        if (leftStrong && rightWeak) return { bonus: -4, noteVi: "Winger phải ưu tiên chân phải", isWrongFoot: true };
        return { bonus: 0, isWrongFoot: false };
      }
      return { bonus: 0, isWrongFoot: false };
    }

    if (slotCode === "DML" || slotCode === "MCL" || slotCode === "AMCL" || slotCode === "STL") {
      return leftStrong ? { bonus: 1.2, isWrongFoot: false } : { bonus: 0, isWrongFoot: false };
    }
    if (slotCode === "DMR" || slotCode === "MCR" || slotCode === "AMCR" || slotCode === "STR") {
      if (rightStrong) return { bonus: 1.0, isWrongFoot: false };
      if (leftStrong && rightWeak) return { bonus: -1.5, isWrongFoot: false };
      return { bonus: 0, isWrongFoot: false };
    }
    return { bonus: 0, isWrongFoot: false };
  }

  // Fallback when RAM foot bytes aren't loaded yet: infer side affinity from wing/fullback positions
  const hasLeftDef =
    parsedPositions.has("DL") ||
    parsedPositions.has("WBL") ||
    (player.positionRatings?.DL ?? 0) >= 15 ||
    (player.positionRatings?.WBL ?? 0) >= 15;
  const hasRightDef =
    parsedPositions.has("DR") ||
    parsedPositions.has("WBR") ||
    (player.positionRatings?.DR ?? 0) >= 15 ||
    (player.positionRatings?.WBR ?? 0) >= 15;

  if (slotCode === "DCR") {
    if (hasLeftDef && !hasRightDef) {
      return {
        bonus: -5.5,
        noteVi: "Thiên cánh trái · Trái kèo DCR",
        isWrongFoot: true,
      };
    }
    if (hasRightDef && !hasLeftDef) {
      return { bonus: 1.5, noteVi: "Quen cánh phải · Hợp DCR", isWrongFoot: false };
    }
  }
  if (slotCode === "DCL") {
    if (hasLeftDef && !hasRightDef) {
      return { bonus: 1.5, noteVi: "Quen cánh trái · Hợp DCL", isWrongFoot: false };
    }
    if (hasRightDef && !hasLeftDef) {
      return {
        bonus: -2.5,
        noteVi: "Thiên cánh phải · Hợp DCR hơn",
        isWrongFoot: true,
      };
    }
  }

  return { bonus: 0, isWrongFoot: false };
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
  score: number; // 0..100 display score
  /** Uncapped continuous 0..100 attribute score so 180-200 CA stars don't collapse at 99%. */
  exactRawScore: number;
  rawAttrScore: number; // 0..100
  positionBonus: number;
  /** Continuous position bonus (differentiates RAM 20 vs 18 vs 15 vs 12) for Hungarian tie-breaking. */
  exactPositionBonus: number;
  /** Exact 1..20 FM27 RAM rating at this slot position when available. */
  positionRating?: number;
  /** Footedness & flank-side tactical modifier (e.g. Left foot at DCR penalty). */
  footBonus: number;
  /** Human-readable Vietnamese footedness/side note for Inspector transparency. */
  footNoteVi?: string;
  isWrongFoot: boolean;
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
  slotCanonicalPos?: CanonicalPos,
  slotCode?: PositionSlotCode
): RoleFitScore {
  const role = TACTICAL_ROLES[roleId];
  const parsedPos = parsePlayerPositions(
    player.position,
    player.positions,
    player.isGoalkeeper
  );
  const playerIsGk =
    Boolean(player.isGoalkeeper) ||
    (player.positionRatings?.GK ?? 0) >= 15 ||
    (parsedPos.has("GK") && parsedPos.size === 1);
  const targetPositions: CanonicalPos[] = slotCanonicalPos
    ? [slotCanonicalPos]
    : role.compatiblePositions;

  const {
    familiarity,
    bonus: positionBonus,
    exactBonus: exactPositionBonus,
    positionRating,
  } = evaluatePositionFamiliarity(
    player,
    parsedPos,
    targetPositions,
    role.group === "GK",
    playerIsGk
  );

  const footEval = evaluateFootednessFit(player, roleId, slotCode, parsedPos);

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
  let exactRawScore: number;
  if (hasFull) {
    // 17.0 avg -> 93, 15.0 -> 82, 13.0 -> 71, 11.0 -> 60, 9.0 -> 49
    rawAttrScore = clamp(Math.round((weightedAvg / 18.2) * 100), 10, 98);
    exactRawScore = clamp((weightedAvg / 20) * 100, 5, 100);
  } else {
    // Fallback CA/PA calibration (CA 175 -> 90, 150 -> 80, 130 -> 72, 110 -> 63)
    const ca = player.ca > 0 ? player.ca : 110;
    const paBonus =
      player.age > 0 && player.age <= 22 && player.pa > ca + 20
        ? Math.min(3, Math.round((player.pa - ca) / 18))
        : 0;
    const fallbackRaw = 25 + (ca / 200) * 72 + paBonus;
    rawAttrScore = clamp(Math.round(fallbackRaw), 15, 95);
    exactRawScore = clamp(fallbackRaw, 15, 100);
  }

  const finalScore = clamp(
    Math.round(rawAttrScore + positionBonus + footEval.bonus),
    5,
    99
  );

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
    exactRawScore,
    rawAttrScore,
    positionBonus,
    exactPositionBonus,
    ...(positionRating !== undefined ? { positionRating } : {}),
    footBonus: footEval.bonus,
    ...(footEval.noteVi ? { footNoteVi: footEval.noteVi } : {}),
    isWrongFoot: footEval.isWrongFoot,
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
  /** Exact in-game FM27 role label when reading live TacticsGrid lineup (e.g. "Playmaking Wing-Back"). */
  liveRoleLabel?: string;
  starter: RoleFitScore | null;
  backup: CandidateRankItem | null;
  thirdChoice: CandidateRankItem | null;
  topCandidates: CandidateRankItem[];
  /** Full squad ranked by fit for this slot (used by the manual player swap picker). */
  allCandidates?: CandidateRankItem[];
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

function finalizeLineupResult(
  formation: FormationDef,
  eligible: TacticalPlayer[],
  unavailablePlayers: TacticalPlayer[],
  resolvedRoles: RoleId[],
  scoreGrid: RoleFitScore[][],
  assignment: number[],
  liveRoleLabels?: (string | undefined)[]
): BestXIResult {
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

    // Rank all eligible players for this slot (break 99% ties with uncapped attribute, position & foot score)
    const rankedAll: CandidateRankItem[] = [...scoreGrid[sIdx]]
      .sort(
        (a, b) =>
          b.score - a.score ||
          b.exactPositionBonus + b.footBonus - (a.exactPositionBonus + a.footBonus) ||
          b.exactRawScore - a.exactRawScore ||
          b.player.ca - a.player.ca
      )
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
      liveRoleLabel: liveRoleLabels?.[sIdx],
      starter,
      backup,
      thirdChoice,
      topCandidates,
      allCandidates: rankedAll,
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

export type BestXIStrategy =
  | "balanced"
  | "meta"
  | "chemistry"
  | "matchday"
  | "youth";

export const BEST_XI_STRATEGIES: ReadonlyArray<{
  id: BestXIStrategy;
  labelVi: string;
  descVi: string;
}> = [
  {
    id: "balanced",
    labelVi: "Toàn diện",
    descVi: "Cân bằng Chỉ số vai trò (không bị trần 99%), FM-Arena Meta và đẳng cấp CA",
  },
  {
    id: "meta",
    labelVi: "Meta FM-Arena",
    descVi: "Ưu tiên tối đa tốc độ, bứt tốc, không chiến & các chỉ số Meta thắng trận",
  },
  {
    id: "chemistry",
    labelVi: "Giữ ăn ý",
    descVi: "Ưu tiên giữ các cặp có liên kết ăn ý và ít xáo trộn vị trí đang đá trong FM27",
  },
  {
    id: "matchday",
    labelVi: "Thể lực thi đấu",
    descVi: "Ưu tiên cầu thủ đạt thể trạng & cảm giác bóng tốt nhất cho trận kế tiếp",
  },
  {
    id: "youth",
    labelVi: "Ươm mầm U23",
    descVi: "Ưu tiên tài năng trẻ U23 có tiềm năng PA cao mà vẫn đảm bảo độ hợp vai trò",
  },
];

export interface BestXIOptions {
  strategy?: BestXIStrategy;
  /** Optional precomputed FM-Arena Meta (or custom weight) score 0..100 keyed by player refKey. */
  metaScoreByRefKey?: ReadonlyMap<string, number>;
  partnerships?: readonly PartnershipItem[];
  /** Current in-game slotId by player UID so tied wingers/CBs keep their real FM27 side. */
  liveSlotByUid?: ReadonlyMap<number, string>;
  /** Optional custom formation geometry (e.g. FM27's active formation). */
  customFormation?: FormationDef | null;
  /** Manual player locks (slotId -> player.refKey); remaining slots re-optimize around them. */
  playerOverrides?: Partial<Record<string, string>>;
}

function estimateFallbackMetaScore(p: TacticalPlayer): number {
  const a = p.attrs;
  if (!a || Object.keys(a).length === 0) {
    return p.ca > 0 ? clamp((p.ca / 200) * 100, 20, 100) : 60;
  }
  const vals = p.isGoalkeeper
    ? [
        (a.reflexes ?? 10) * 0.25,
        (a.agility ?? 10) * 0.2,
        (a.aerialReach ?? 10) * 0.2,
        (a.oneOnOnes ?? 10) * 0.15,
        (a.anticipation ?? 10) * 0.1,
        (a.concentration ?? 10) * 0.1,
      ]
    : [
        (a.pace ?? 10) * 0.22,
        (a.acceleration ?? 10) * 0.22,
        (a.jumpingReach ?? 10) * 0.14,
        (a.dribbling ?? 10) * 0.12,
        (a.anticipation ?? 10) * 0.1,
        (a.concentration ?? 10) * 0.1,
        (a.agility ?? 10) * 0.05,
        (a.balance ?? 10) * 0.05,
      ];
  const avg20 = vals.reduce((s, v) => s + v, 0);
  return clamp((avg20 / 20) * 100, 10, 100);
}

export function computeOptimalBestXI(
  players: TacticalPlayer[],
  formationId: FormationId,
  excludeUnavailable: boolean,
  roleOverrides?: Partial<Record<string, RoleId>>,
  options?: BestXIOptions
): BestXIResult {
  const formation =
    options?.customFormation ??
    FORMATIONS[formationId] ??
    FORMATIONS["4-2-3-1-gegenpress"];
  const strategy: BestXIStrategy = options?.strategy ?? "balanced";
  const unavailablePlayers = players.filter((p) => p.injured || p.suspended);
  const overrideRefKeys = new Set(
    Object.values(options?.playerOverrides ?? {}).filter(
      (rk): rk is string => Boolean(rk)
    )
  );
  const eligible = excludeUnavailable
    ? players.filter(
        (p) => (!p.injured && !p.suspended) || overrideRefKeys.has(p.refKey)
      )
    : [...players];

  const resolvedRoles: RoleId[] = formation.slots.map(
    (slot) => roleOverrides?.[slot.id] ?? slot.defaultRole
  );

  // Score matrix: [slotIdx][playerIdx] (passes full slot.code for DCL/DCR & wing footedness!)
  const scoreGrid: RoleFitScore[][] = formation.slots.map((slot, sIdx) =>
    eligible.map((p) =>
      scorePlayerForRole(p, resolvedRoles[sIdx], slot.canonicalPos, slot.code)
    )
  );

  // Resolve FM-Arena Meta score (0..100) per eligible player (no circular import with metaScore.ts)
  const metaByPlayerIdx = eligible.map((p) => {
    const provided = options?.metaScoreByRefKey?.get(p.refKey);
    return typeof provided === "number" && Number.isFinite(provided)
      ? provided
      : estimateFallbackMetaScore(p);
  });

  // Precompute active strong partnership count per UID (only among eligible squadmates)
  const strongPartnerCountByUid = new Map<number, number>();
  if (options?.partnerships && options.partnerships.length > 0) {
    const eligibleUids = new Set(eligible.map((p) => p.uid).filter((u) => u > 0));
    for (const pair of options.partnerships) {
      if (
        pair.uid1 === pair.uid2 ||
        !eligibleUids.has(pair.uid1) ||
        !eligibleUids.has(pair.uid2)
      ) {
        continue;
      }
      const games = pair.fields[3] ?? 0;
      const totalScore = pair.fields[2] ?? 0;
      const avg = games > 0 && totalScore <= 32767 ? totalScore / games : 0;
      if (games >= 10 && avg >= 200) {
        strongPartnerCountByUid.set(
          pair.uid1,
          (strongPartnerCountByUid.get(pair.uid1) ?? 0) + 1
        );
        strongPartnerCountByUid.set(
          pair.uid2,
          (strongPartnerCountByUid.get(pair.uid2) ?? 0) + 1
        );
      }
    }
  }

  // Multi-factor continuous Hungarian weight matrix (no 99% ceiling collapse!)
  const weightMatrix: number[][] = scoreGrid.map((row, sIdx) => {
    const slotId = formation.slots[sIdx].id;
    return row.map((fit, pIdx) => {
      const p = fit.player;
      const exactRaw = fit.exactRawScore;
      const posBonus = fit.exactPositionBonus;
      const footBonus = fit.footBonus;
      const isOutOfPos = fit.familiarity === "out_of_position";
      const metaVal = metaByPlayerIdx[pIdx] ?? exactRaw;
      const caScore = p.ca > 0 ? clamp((p.ca / 200) * 100, 20, 100) : exactRaw;
      const paScore = p.pa > 0 ? clamp((p.pa / 200) * 100, 20, 100) : caScore;
      const cond = normalizePercentStat(p.condition) || 95;
      const sharp = normalizePercentStat(p.sharpness) || 90;
      const availPenalty = p.injured || p.suspended ? -14 : 0;
      const partnerCount = isOutOfPos ? 0 : strongPartnerCountByUid.get(p.uid) ?? 0;
      const sameLiveSlot =
        !isOutOfPos &&
        options?.liveSlotByUid &&
        p.uid > 0
          ? options.liveSlotByUid.get(p.uid) === slotId
          : false;

      let composite: number;
      switch (strategy) {
        case "meta":
          // Heavy FM-Arena Meta priority while strictly preserving positional & footedness integrity
          composite =
            exactRaw * 0.35 +
            metaVal * 0.55 +
            caScore * 0.1 +
            posBonus +
            footBonus +
            (sameLiveSlot ? 0.6 : 0);
          break;
        case "chemistry":
          // Preserve active FM27 partnership links & current lineup roles
          composite =
            exactRaw * 0.52 +
            metaVal * 0.22 +
            caScore * 0.26 +
            posBonus +
            footBonus +
            Math.min(8, partnerCount * 3.8) +
            (sameLiveSlot ? 3.2 : 0);
          break;
        case "matchday": {
          // Strongly penalize tired/unsharp players for next-match readiness
          const fitnessDelta = (cond - 90) * 0.65 + (sharp - 85) * 0.2;
          composite =
            exactRaw * 0.52 +
            metaVal * 0.24 +
            caScore * 0.24 +
            posBonus +
            footBonus +
            fitnessDelta +
            (sameLiveSlot ? 0.8 : 0);
          break;
        }
        case "youth": {
          const age = p.age > 0 ? p.age : 25;
          const rawYouthBonus =
            age <= 20
              ? 10
              : age <= 22
              ? 7.5
              : age <= 24
              ? 3.5
              : age >= 30
              ? -4
              : 0;
          const rawUpsideBonus =
            age <= 24 && p.pa > p.ca ? Math.min(6, (p.pa - p.ca) * 0.18) : 0;
          // Dampen youth bonus when out of position so wonderkids don't play wrong positions
          const youthScale = isOutOfPos ? 0.2 : 1;
          composite =
            exactRaw * 0.48 +
            metaVal * 0.2 +
            paScore * 0.32 +
            posBonus +
            footBonus +
            rawYouthBonus * youthScale +
            rawUpsideBonus * youthScale;
          break;
        }
        case "balanced":
        default:
          // Balanced: Uncapped Role Fit + FM-Arena Meta + CA quality + position/foot integrity
          composite =
            exactRaw * 0.54 +
            metaVal * 0.24 +
            caScore * 0.22 +
            posBonus +
            footBonus +
            Math.min(2.5, partnerCount * 1.1) +
            (sameLiveSlot ? 1.2 : 0);
          break;
      }

      return (composite + availPenalty) * 10;
    });
  });

  // Apply manual player locks (slotId -> player.refKey) so Hungarian keeps locked picks
  // and optimally fills every other slot around them.
  if (options?.playerOverrides) {
    const eligibleIdxByRefKey = new Map(eligible.map((p, idx) => [p.refKey, idx]));
    const lockedPlayerIdxs = new Set<number>();
    const lockedSlots = new Map<number, number>();
    formation.slots.forEach((slot, sIdx) => {
      const targetRef = options.playerOverrides?.[slot.id];
      if (!targetRef) return;
      const pIdx = eligibleIdxByRefKey.get(targetRef);
      if (pIdx === undefined || lockedPlayerIdxs.has(pIdx)) return;
      lockedPlayerIdxs.add(pIdx);
      lockedSlots.set(sIdx, pIdx);
    });
    for (const [sIdx, pIdx] of lockedSlots) {
      weightMatrix[sIdx][pIdx] = 1_000_000;
      for (let otherRow = 0; otherRow < weightMatrix.length; otherRow++) {
        if (otherRow !== sIdx) {
          weightMatrix[otherRow][pIdx] = -500_000;
        }
      }
    }
  }

  const assignment = solveMaxWeightAssignment(weightMatrix);
  return finalizeLineupResult(
    formation,
    eligible,
    unavailablePlayers,
    resolvedRoles,
    scoreGrid,
    assignment
  );
}

// ============================================================================
// Live FM27 Starting XI Decoder (from TacticsGrid position bitmasks & role texts)
// ============================================================================

const FM_POS_LEFT_SIDE = 0x100000;
const FM_POS_RIGHT_SIDE = 0x200000;

interface DecodedFmSlot {
  code: PositionSlotCode;
  canonicalPos: CanonicalPos;
  labelVi: string;
  x: number;
  y: number;
  lineBand: 0 | 1 | 2 | 3 | 4 | 5; // 0=GK, 1=DEF, 2=WB/DM, 3=MID, 4=AM/W, 5=ST
  defaultRole: RoleId;
  allowedRoles: RoleId[];
}

export function decodeFmPositionMask(mask: number): DecodedFmSlot | null {
  if (!Number.isFinite(mask) || mask <= 0) return null;
  const base = mask & 0xffff;
  const isLeft = (mask & FM_POS_LEFT_SIDE) !== 0;
  const isRight = (mask & FM_POS_RIGHT_SIDE) !== 0;

  if (base & 0x0001) {
    return {
      code: "GK",
      canonicalPos: "GK",
      labelVi: "Thủ môn",
      x: 50,
      y: 89,
      lineBand: 0,
      defaultRole: "SK",
      allowedRoles: ["SK", "GK"],
    };
  }
  if (base & 0x0008) {
    return {
      code: "DL",
      canonicalPos: "DL",
      labelVi: "Hậu vệ trái",
      x: 14,
      y: 74,
      lineBand: 1,
      defaultRole: "FB",
      allowedRoles: ["WB", "FB", "IWB"],
    };
  }
  if (base & 0x0004) {
    return {
      code: "DR",
      canonicalPos: "DR",
      labelVi: "Hậu vệ phải",
      x: 86,
      y: 74,
      lineBand: 1,
      defaultRole: "FB",
      allowedRoles: ["WB", "FB", "IWB"],
    };
  }
  if (base & 0x0012) {
    // DC (0x10) or legacy SW (0x02)
    return {
      code: isLeft ? "DCL" : isRight ? "DCR" : "DC",
      canonicalPos: "DC",
      labelVi: isLeft ? "Trung vệ trái" : isRight ? "Trung vệ phải" : "Trung vệ giữa",
      x: isLeft ? 37 : isRight ? 63 : 50,
      y: 76,
      lineBand: 1,
      defaultRole: "CD",
      allowedRoles: ["BPD", "CD", "WCB"],
    };
  }
  if (base & 0x0040) {
    return {
      code: "WBL",
      canonicalPos: "WBL",
      labelVi: "Hậu vệ cánh trái",
      x: 14,
      y: 57,
      lineBand: 2,
      defaultRole: "WB",
      allowedRoles: ["WB", "FB", "IWB"],
    };
  }
  if (base & 0x0020) {
    return {
      code: "WBR",
      canonicalPos: "WBR",
      labelVi: "Hậu vệ cánh phải",
      x: 86,
      y: 57,
      lineBand: 2,
      defaultRole: "WB",
      allowedRoles: ["WB", "FB", "IWB"],
    };
  }
  if (base & 0x0080) {
    return {
      code: isLeft ? "DML" : isRight ? "DMR" : "DM",
      canonicalPos: "DM",
      labelVi: isLeft
        ? "Tiền vệ trụ trái"
        : isRight
        ? "Tiền vệ trụ phải"
        : "Tiền vệ trụ",
      x: isLeft ? 37 : isRight ? 63 : 50,
      y: 57,
      lineBand: 2,
      defaultRole: "DM",
      allowedRoles: ["DM", "DLP", "BWM", "A", "BBM", "CM"],
    };
  }
  if (base & 0x0200) {
    return {
      code: "ML",
      canonicalPos: "ML",
      labelVi: "Tiền vệ cánh trái",
      x: 14,
      y: 45,
      lineBand: 3,
      defaultRole: "W",
      allowedRoles: ["W", "IW", "IF", "AP"],
    };
  }
  if (base & 0x0100) {
    return {
      code: "MR",
      canonicalPos: "MR",
      labelVi: "Tiền vệ cánh phải",
      x: 86,
      y: 45,
      lineBand: 3,
      defaultRole: "W",
      allowedRoles: ["W", "IW", "IF", "AP"],
    };
  }
  if (base & 0x0400) {
    return {
      code: isLeft ? "MCL" : isRight ? "MCR" : "MC",
      canonicalPos: "MC",
      labelVi: isLeft
        ? "Tiền vệ trung tâm trái"
        : isRight
        ? "Tiền vệ trung tâm phải"
        : "Tiền vệ trung tâm",
      x: isLeft ? 34 : isRight ? 66 : 50,
      y: 45,
      lineBand: 3,
      defaultRole: "CM",
      allowedRoles: ["BBM", "CM", "MEZ", "AP", "DLP", "BWM"],
    };
  }
  if (base & 0x1000) {
    return {
      code: "AML",
      canonicalPos: "AML",
      labelVi: "Tiền đạo cánh trái",
      x: 16,
      y: 28,
      lineBand: 4,
      defaultRole: "IF",
      allowedRoles: ["IF", "IW", "W", "AP"],
    };
  }
  if (base & 0x0800) {
    return {
      code: "AMR",
      canonicalPos: "AMR",
      labelVi: "Tiền đạo cánh phải",
      x: 84,
      y: 28,
      lineBand: 4,
      defaultRole: "IW",
      allowedRoles: ["IW", "IF", "W", "AP"],
    };
  }
  if (base & 0x2000) {
    return {
      code: isLeft ? "AMCL" : isRight ? "AMCR" : "AMC",
      canonicalPos: "AMC",
      labelVi: isLeft
        ? "Tiền vệ công trái"
        : isRight
        ? "Tiền vệ công phải"
        : "Tiền vệ công",
      x: isLeft ? 36 : isRight ? 64 : 50,
      y: 30,
      lineBand: 4,
      defaultRole: "AP",
      allowedRoles: ["AP", "SS", "MEZ", "DLF"],
    };
  }
  if (base & 0x4000) {
    return {
      code: isLeft ? "STL" : isRight ? "STR" : "ST",
      canonicalPos: "ST",
      labelVi: isLeft ? "Tiền đạo trái" : isRight ? "Tiền đạo phải" : "Tiền đạo cắm",
      x: isLeft ? 38 : isRight ? 62 : 50,
      y: 14,
      lineBand: 5,
      defaultRole: "AF",
      allowedRoles: ["AF", "PF", "CF", "DLF", "TF"],
    };
  }
  return null;
}

export function extractRoleLabelFromGridTexts(texts: readonly string[]): string | undefined {
  for (const raw of texts) {
    const text = (raw || "").trim();
    if (!text) continue;
    // Vietnamese FM27 phrasing: "phù hợp với vai trò <ROLE> và/vừa..."
    const viRole = text.match(/với vai trò\s+([^.,]+?)(?:\s+(?:và|vừa|nhưng|khi|để)\b|[.,]|$)/i);
    if (viRole?.[1]) return viRole[1].trim();
    // "khi chơi ở vị trí <ROLE>."
    const viPos = text.match(/chơi ở (?:vị trí|vai trò)\s+([^.,]+?)(?:\s+(?:và|vừa|nhưng)\b|[.,]|$)/i);
    if (viPos?.[1]) return viPos[1].trim();
    // "nhiệm vụ (của vai trò )?<ROLE> để"
    const viDuty = text.match(/nhiệm vụ\s+(?:của vai trò\s+)?([^.,]+?)\s+để/i);
    if (viDuty?.[1]) return viDuty[1].trim();
    // English FM27 phrasing: "suited to the <ROLE> role" / "as a <ROLE>"
    const enRole = text.match(/(?:suited to the|playing in the|in the)\s+([^.,]+?)\s+role/i);
    if (enRole?.[1]) return enRole[1].trim();
  }
  return undefined;
}

function mapLiveRoleTextToRoleId(
  roleText: string | undefined,
  allowed: readonly RoleId[],
  fallback: RoleId
): RoleId {
  if (!roleText) return fallback;
  const norm = normalizeSearch(roleText);
  const pick = (...ids: RoleId[]): RoleId =>
    ids.find((id) => allowed.includes(id)) ?? fallback;

  if (norm.includes("sweeper") || norm.includes("ball-playing goalkeeper") || norm.includes("ball playing goalkeeper")) {
    return pick("SK", "GK");
  }
  if (norm.includes("goalkeeper") || norm.includes("thu mon")) {
    return pick("GK", "SK");
  }
  if (norm.includes("ball-playing") || norm.includes("ball playing")) {
    return pick("BPD", "CD");
  }
  if (norm.includes("wide centre") || norm.includes("wide center") || norm.includes("overlapping centre")) {
    return pick("WCB", "BPD", "CD");
  }
  if (norm.includes("centre-back") || norm.includes("center-back") || norm.includes("central defender") || norm.includes("trung ve")) {
    return pick("CD", "BPD");
  }
  if (norm.includes("inside full") || norm.includes("inverted wing") || norm.includes("inverted full")) {
    return pick("IWB", "FB", "WB");
  }
  if (norm.includes("wing-back") || norm.includes("wing back")) {
    return pick("WB", "IWB", "FB");
  }
  if (norm.includes("full-back") || norm.includes("full back") || norm.includes("hau ve bien")) {
    return pick("FB", "WB");
  }
  if (norm.includes("box-to-box") || norm.includes("box to box")) {
    return pick("BBM", "CM", "DM");
  }
  if (norm.includes("mezzala")) {
    return pick("MEZ", "CM", "AP");
  }
  if (norm.includes("ball winning") || norm.includes("ball-winning")) {
    return pick("BWM", "DM", "CM");
  }
  if (norm.includes("anchor") || norm.includes("half-back") || norm.includes("half back")) {
    return pick("A", "DM");
  }
  if (norm.includes("deep-lying playmaker") || norm.includes("deep lying playmaker") || norm.includes("regista")) {
    return pick("DLP", "DM", "CM");
  }
  if (norm.includes("advanced playmaker") || norm.includes("free-roaming playmaker") || norm.includes("playmaker")) {
    return pick("AP", "DLP", "CM");
  }
  if (norm.includes("shadow striker") || norm.includes("second striker")) {
    return pick("SS", "AP");
  }
  if (norm.includes("inside forward") || norm.includes("wide forward") || norm.includes("inside winger")) {
    return pick("IF", "IW", "W");
  }
  if (norm.includes("inverted winger")) {
    return pick("IW", "IF", "W");
  }
  if (norm.includes("winger") || norm.includes("tien ve canh")) {
    return pick("W", "IW", "IF");
  }
  if (norm.includes("pressing forward")) {
    return pick("PF", "AF", "CF");
  }
  if (norm.includes("deep-lying forward") || norm.includes("deep lying forward") || norm.includes("false nine")) {
    return pick("DLF", "CF", "AF");
  }
  if (norm.includes("target forward") || norm.includes("target man")) {
    return pick("TF", "CF", "AF");
  }
  if (norm.includes("centre forward") || norm.includes("center forward") || norm.includes("complete forward")) {
    return pick("CF", "AF");
  }
  if (norm.includes("advanced forward") || norm.includes("poacher") || norm.includes("channel forward")) {
    return pick("AF", "CF", "PF");
  }
  if (norm.includes("defensive midfielder") || norm.includes("tien ve phong ngu") || norm.includes("holding")) {
    return pick("DM", "A", "DLP");
  }
  return fallback;
}

export interface LiveLineupExtract {
  formation: FormationDef;
  starters: Array<{
    slotId: string;
    uid: number;
    name: string;
    liveRoleLabel?: string;
    inferredRoleId: RoleId;
  }>;
}

/**
 * Extracts FM27's actual active Starting XI, formation geometry, and per-player roles
 * directly from `/api/tactics/grid` cells without guessing via Hungarian assignment.
 */
export function extractLiveLineupFromGrid(
  cells: readonly TacticsGridCell[],
  tacticName?: string
): LiveLineupExtract | null {
  if (!cells || cells.length === 0) return null;

  const byUid = new Map<
    number,
    { uid: number; name: string; position: number; texts: string[] }
  >();

  for (const cell of cells) {
    for (const p of cell.players) {
      if (!p.uid || p.uid <= 0 || !p.position) continue;
      let entry = byUid.get(p.uid);
      if (!entry) {
        entry = {
          uid: p.uid,
          name: p.name?.trim() || `UID #${p.uid}`,
          position: p.position,
          texts: [],
        };
        byUid.set(p.uid, entry);
      }
      if (p.text && !entry.texts.includes(p.text)) {
        entry.texts.push(p.text);
      }
    }
  }

  if (byUid.size < 7) return null;

  const rawEntries = Array.from(byUid.values())
    .map((entry) => {
      const decoded = decodeFmPositionMask(entry.position);
      return decoded ? { entry, decoded } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (rawEntries.length < 7) return null;

  // Evenly distribute x-coordinates within every crowded lineBand (3..5 players)
  // so 5-back, 5-mid, 3-DM, 3-AMC, and 3-ST formations never overlap cards on the pitch.
  const entriesByBand = new Map<number, typeof rawEntries>();
  for (const e of rawEntries) {
    const band = e.decoded.lineBand;
    const list = entriesByBand.get(band);
    if (list) list.push(e);
    else entriesByBand.set(band, [e]);
  }
  for (const [band, group] of entriesByBand) {
    if (band === 0 || group.length < 3) continue;
    group.sort((a, b) => a.decoded.x - b.decoded.x);
    const hasWide = group.some((e) => e.decoded.x <= 18 || e.decoded.x >= 82);
    if (group.length >= 5) {
      const spanMin = 12;
      const spanMax = 88;
      group.forEach((e, idx) => {
        e.decoded.x = Math.round(
          spanMin + (idx / (group.length - 1)) * (spanMax - spanMin)
        );
      });
    } else if (group.length === 4) {
      const xs = hasWide ? [14, 38, 62, 86] : [20, 40, 60, 80];
      group.forEach((e, idx) => {
        e.decoded.x = xs[idx];
      });
    } else if (group.length === 3) {
      const xs = hasWide ? [16, 50, 84] : [24, 50, 76];
      group.forEach((e, idx) => {
        e.decoded.x = xs[idx];
      });
    }
  }

  // Sort from GK -> DEF -> DM -> MID -> AM -> ST, left to right
  rawEntries.sort(
    (a, b) => a.decoded.lineBand - b.decoded.lineBand || a.decoded.x - b.decoded.x
  );

  // Build unique slot IDs and resolve duplicate positions gracefully
  const usedIds = new Set<string>();
  const slots: FormationSlot[] = [];
  const starters: LiveLineupExtract["starters"] = [];
  const bandCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

  for (const { entry, decoded } of rawEntries) {
    if (decoded.lineBand >= 1 && decoded.lineBand <= 5) {
      bandCounts[decoded.lineBand] = (bandCounts[decoded.lineBand] ?? 0) + 1;
    }
    let slotId: string = decoded.code;
    let suffix = 2;
    while (usedIds.has(slotId)) {
      slotId = `${decoded.code}_${suffix++}`;
    }
    usedIds.add(slotId);

    const liveRoleLabel = extractRoleLabelFromGridTexts(entry.texts);
    const inferredRoleId = mapLiveRoleTextToRoleId(
      liveRoleLabel,
      decoded.allowedRoles,
      decoded.defaultRole
    );

    slots.push({
      id: slotId,
      code: decoded.code,
      canonicalPos: decoded.canonicalPos,
      labelVi: decoded.labelVi,
      x: decoded.x,
      y: decoded.y,
      defaultRole: inferredRoleId,
      allowedRoles: decoded.allowedRoles,
    });
    starters.push({
      slotId,
      uid: entry.uid,
      name: entry.name,
      liveRoleLabel,
      inferredRoleId,
    });
  }

  const formationNumbers = [1, 2, 3, 4, 5]
    .map((band) => bandCounts[band])
    .filter((n) => n > 0)
    .join("-");

  const cleanTacticName = (tacticName ?? "").trim();
  const displayName = formationNumbers || "Đội hình FM27";

  const formation: FormationDef = {
    id: detectFormationId(displayName),
    name: cleanTacticName ? `${displayName} · ${cleanTacticName}` : `${displayName} (FM27)`,
    shortName: displayName,
    styleTagVi: "Đội hình thực tế FM27",
    descriptionVi:
      "Đội hình 11 cầu thủ đang được bố trí thực tế trong màn Chiến thuật của FM27.",
    slots,
  };

  return { formation, starters };
}

/**
 * Evaluates FM27's actual in-game Starting XI using the same 47-attribute Fit %,
 * Depth Matrix, and Top 5 Candidates scoring engine as Best XI.
 */
export function computeLiveLineupFit(
  cells: readonly TacticsGridCell[],
  tacticName: string | undefined,
  players: TacticalPlayer[],
  excludeUnavailable: boolean,
  roleOverrides?: Partial<Record<string, RoleId>>,
  playerOverrides?: Partial<Record<string, string>>
): BestXIResult | null {
  const extracted = extractLiveLineupFromGrid(cells, tacticName);
  if (!extracted) return null;

  const { formation, starters } = extracted;
  const unavailablePlayers = players.filter((p) => p.injured || p.suspended);
  const overrideRefKeys = new Set(
    Object.values(playerOverrides ?? {}).filter(
      (rk): rk is string => Boolean(rk)
    )
  );

  const playerByUid = new Map<number, TacticalPlayer>();
  const playerByNormName = new Map<string, TacticalPlayer>();
  for (const p of players) {
    if (p.uid > 0) playerByUid.set(p.uid, p);
    if (p.name) playerByNormName.set(normalizeSearch(p.name), p);
  }

  // Ensure every live starter and manually picked override is present in the candidate pool
  const poolMap = new Map<string, TacticalPlayer>();
  for (const p of players) {
    if (
      !excludeUnavailable ||
      (!p.injured && !p.suspended) ||
      overrideRefKeys.has(p.refKey)
    ) {
      poolMap.set(p.refKey, p);
    }
  }

  const matchedStarters: TacticalPlayer[] = starters.map((st, idx) => {
    const slot = formation.slots[idx];
    const existing =
      playerByUid.get(st.uid) ?? playerByNormName.get(normalizeSearch(st.name));
    if (existing) {
      poolMap.set(existing.refKey, existing);
      return existing;
    }
    const synthetic: TacticalPlayer = {
      refKey: `person_uid_${st.uid}`,
      uid: st.uid,
      name: st.name,
      age: 0,
      position: slot.canonicalPos,
      positions: [slot.canonicalPos],
      isGoalkeeper: slot.canonicalPos === "GK",
      ca: 0,
      pa: 0,
      condition: 100,
      sharpness: 100,
      injured: false,
      suspended: false,
      shirtNumber: 0,
      attrs: {},
      hasFullAttrs: false,
    };
    poolMap.set(synthetic.refKey, synthetic);
    return synthetic;
  });

  const eligible = Array.from(poolMap.values());
  const indexByRefKey = new Map(eligible.map((p, i) => [p.refKey, i]));

  const resolvedRoles: RoleId[] = formation.slots.map(
    (slot) => roleOverrides?.[slot.id] ?? slot.defaultRole
  );
  const scoreGrid: RoleFitScore[][] = formation.slots.map((slot, sIdx) =>
    eligible.map((p) =>
      scorePlayerForRole(p, resolvedRoles[sIdx], slot.canonicalPos, slot.code)
    )
  );
  const assignment = matchedStarters.map(
    (starter) => indexByRefKey.get(starter.refKey) ?? -1
  );

  // Apply manual slot player swaps/overrides without introducing duplicate starters
  if (playerOverrides) {
    const slotIdxById = new Map(formation.slots.map((s, i) => [s.id, i]));
    const lockedSlots = new Set<number>();
    for (const [slotId, targetRefKey] of Object.entries(playerOverrides)) {
      if (!targetRefKey) continue;
      const sIdx = slotIdxById.get(slotId);
      const targetIdx = indexByRefKey.get(targetRefKey);
      if (sIdx === undefined || targetIdx === undefined) continue;
      const existingSlot = assignment.indexOf(targetIdx);
      if (existingSlot >= 0 && existingSlot !== sIdx && !lockedSlots.has(existingSlot)) {
        // Swap displaced starter into the vacated slot
        assignment[existingSlot] = assignment[sIdx];
      }
      assignment[sIdx] = targetIdx;
      lockedSlots.add(sIdx);
    }
  }

  const liveRoleLabels = starters.map((s) => s.liveRoleLabel);

  return finalizeLineupResult(
    formation,
    eligible,
    unavailablePlayers,
    resolvedRoles,
    scoreGrid,
    assignment,
    liveRoleLabels
  );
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
