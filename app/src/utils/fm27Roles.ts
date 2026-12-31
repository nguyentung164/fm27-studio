// ============================================================================
// FM27 Single Source of Truth — Verified 40 In-Possession + 39 Out-of-Possession Roles
// Verified directly against FM27's RolesData (ui-staticdataentries_assets_all.bundle)
// & FM.UI.dll (FM.UI.InPossessionRole / FM.UI.OutOfPossessionRole) + FM27 27.1.1 eligibility.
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

export type EditorPositionCode =
  | "GK"
  | "CB"
  | "FB"
  | "WB"
  | "DM"
  | "CM"
  | "WM"
  | "CAM"
  | "W"
  | "ST";

export type PositionGroup =
  | "GK"
  | "CB"
  | "FB"
  | "WB"
  | "DM"
  | "CM"
  | "WM"
  | "AM"
  | "W"
  | "ST";

export type RolePhase = "ip" | "oop";

/** Exact 40 active FM27 In-Possession Role IDs (matching FM.UI.InPossessionRole & RolesData). */
export type Fm27IpRoleId =
  | "Goalkeeper"
  | "BallPlayingGoalkeeper"
  | "NoNonsenseGoalkeeper"
  | "CentreBack"
  | "BallPlayingCentreBack"
  | "NoNonsenseCentreBack"
  | "AdvancedCentreBack"
  | "WideCentreBack"
  | "OverlappingCentreBack"
  | "FullBack"
  | "WingBack"
  | "AdvancedWingBack"
  | "InsideFullBack"
  | "InsideWingBack"
  | "PlaymakingWingBack"
  | "DefensiveMidfielder"
  | "DeepLyingPlaymaker"
  | "HalfBack"
  | "BoxToBoxMidfielder"
  | "BoxToBoxPlaymaker"
  | "CentralMidfielder"
  | "MidfieldPlaymaker"
  | "ChannelMidfielder"
  | "WideCentralMidfielder"
  | "WideMidfielder"
  | "Winger"
  | "InsideWinger"
  | "PlaymakingWinger"
  | "InsideForward"
  | "WideForward"
  | "AttackingMidfielder"
  | "AdvancedPlaymaker"
  | "FreeRole"
  | "SecondStriker"
  | "CentreForward"
  | "Poacher"
  | "TargetForward"
  | "ChannelForward"
  | "FalseNine"
  | "DeepLyingForward";

/** Unique short codes for all 40 FM27 In-Possession roles (used as TacticalFit RoleId). */
export type Fm27IpRoleCode =
  | "GK"
  | "BPGK"
  | "NNGK"
  | "CB"
  | "BPCB"
  | "NNCB"
  | "ACB"
  | "WCB"
  | "OCB"
  | "FB"
  | "WB"
  | "AWB"
  | "IFB"
  | "IWB"
  | "PWB"
  | "DM"
  | "DLP"
  | "HB"
  | "BBM"
  | "BBP"
  | "CM"
  | "MP"
  | "CHM"
  | "WCM"
  | "WM"
  | "W"
  | "IW"
  | "PW"
  | "IF"
  | "WF"
  | "AM"
  | "AP"
  | "FR"
  | "SS"
  | "CF"
  | "P"
  | "TF"
  | "CHF"
  | "F9"
  | "DLF";

/** Exact 39 active FM27 Out-of-Possession Role IDs (matching FM.UI.OutOfPossessionRole & RolesData). */
export type Fm27OopRoleId =
  | "OPGoalkeeper"
  | "OPSweeperKeeper"
  | "OPLineKeeper"
  | "OPCentreBack"
  | "OPStoppingCentreBack"
  | "OPCoveringCentreBack"
  | "OPWideCentreBack"
  | "OPStoppingWideCentreBack"
  | "OPCoveringWideCentreBack"
  | "OPFullBack"
  | "OPPressingFullBack"
  | "OPHoldingFullBack"
  | "OPWingBack"
  | "OPPressingWingBack"
  | "OPHoldingWingBack"
  | "OPDefensiveMidfielder"
  | "OPDroppingDefensiveMidfielder"
  | "OPPressingDefensiveMidfielder"
  | "OPScreeningDefensiveMidfielder"
  | "OPWideCoverDefensiveMidfielder"
  | "OPCentralMidfielder"
  | "OPPressingCentralMidfielder"
  | "OPScreeningCentralMidfielder"
  | "OPWideCoverCentralMidfielder"
  | "OPWideMidfielder"
  | "OPTrackingWideMidfielder"
  | "OPWideOutletWideMidfielder"
  | "OPAttackingMidfielder"
  | "OPTrackingAttackingMidfielder"
  | "OPCentralOutletAttackingMidfielder"
  | "OPSplittingOutletAttackingMidfielder"
  | "OPWinger"
  | "OPTrackingWinger"
  | "OPInsideOutletWinger"
  | "OPWideOutletWinger"
  | "OPCentreForward"
  | "OPTrackingCentreForward"
  | "OPCentralOutletCentreForward"
  | "OPSplittingOutletCentreForward";

export interface Fm27IpRoleSpec {
  id: Fm27IpRoleId;
  code: Fm27IpRoleCode;
  phase: "ip";
  nameEn: string;
  nameVi: string;
  descriptionVi: string;
  group: PositionGroup;
  positions: readonly EditorPositionCode[];
  compatiblePositions: readonly CanonicalPos[];
  keyAttrs: readonly AttrKey[];
  preferredAttrs: readonly AttrKey[];
}

export interface Fm27OopRoleSpec {
  id: Fm27OopRoleId;
  code: string;
  phase: "oop";
  nameEn: string;
  nameVi: string;
  descriptionVi: string;
  position: EditorPositionCode;
  keyAttrs: readonly AttrKey[];
  preferredAttrs: readonly AttrKey[];
}

// ============================================================================
// 1. Canonical 40 FM27 In-Possession Roles
// ============================================================================

export const FM27_IP_ROLES: readonly Fm27IpRoleSpec[] = [
  // -------------------- GK (3) --------------------
  {
    id: "Goalkeeper",
    code: "GK",
    phase: "ip",
    nameEn: "Goalkeeper",
    nameVi: "Thủ môn",
    descriptionVi:
      "Tập trung cản phá chắc chắn trong vòng cấm, phát bóng an toàn và làm chủ bóng bổng.",
    group: "GK",
    positions: ["GK"],
    compatiblePositions: ["GK"],
    keyAttrs: [
      "aerialReach",
      "commandOfArea",
      "communication",
      "handling",
      "kicking",
      "reflexes",
      "concentration",
      "positioning",
      "agility",
    ],
    preferredAttrs: ["oneOnOnes", "throwing", "anticipation", "decisions"],
  },
  {
    id: "BallPlayingGoalkeeper",
    code: "BPGK",
    phase: "ip",
    nameEn: "Ball-Playing Goalkeeper",
    nameVi: "Thủ môn phát động",
    descriptionVi:
      "Xử lý bóng bằng chân điềm tĩnh dưới áp lực, luân chuyển bóng ngắn và phát động tấn công từ tuyến dưới.",
    group: "GK",
    positions: ["GK"],
    compatiblePositions: ["GK"],
    keyAttrs: [
      "firstTouch",
      "kicking",
      "passing",
      "throwing",
      "composure",
      "decisions",
      "vision",
      "reflexes",
    ],
    preferredAttrs: [
      "handling",
      "commandOfArea",
      "communication",
      "anticipation",
      "positioning",
      "agility",
    ],
  },
  {
    id: "NoNonsenseGoalkeeper",
    code: "NNGK",
    phase: "ip",
    nameEn: "No-Nonsense Goalkeeper",
    nameVi: "Thủ môn chơi an toàn",
    descriptionVi:
      "Ưu tiên an toàn tuyệt đối, không mạo hiểm cầm bóng mà phất bóng dài ngay lên phía trên khi chịu áp lực.",
    group: "GK",
    positions: ["GK"],
    compatiblePositions: ["GK"],
    keyAttrs: [
      "aerialReach",
      "commandOfArea",
      "handling",
      "reflexes",
      "concentration",
      "positioning",
      "agility",
    ],
    preferredAttrs: [
      "communication",
      "kicking",
      "oneOnOnes",
      "bravery",
      "decisions",
    ],
  },

  // -------------------- CB (6) --------------------
  {
    id: "CentreBack",
    code: "CB",
    phase: "ip",
    nameEn: "Centre-Back",
    nameVi: "Trung vệ",
    descriptionVi:
      "Giữ vị trí chắc chắn ở hàng thủ, luân chuyển bóng đơn giản cho tuyến trên và đảm bảo an toàn khi đội cầm bóng.",
    group: "CB",
    positions: ["CB"],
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
      "passing",
      "aggression",
      "anticipation",
      "bravery",
      "composure",
      "concentration",
      "decisions",
      "pace",
    ],
  },
  {
    id: "BallPlayingCentreBack",
    code: "BPCB",
    phase: "ip",
    nameEn: "Ball-Playing Centre-Back",
    nameVi: "Trung vệ phát động",
    descriptionVi:
      "Vừa giữ cấu trúc hàng thủ vừa tung ra các đường chuyền xuyên tuyến phát động tấn công từ phần sân nhà.",
    group: "CB",
    positions: ["CB"],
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
  },
  {
    id: "NoNonsenseCentreBack",
    code: "NNCB",
    phase: "ip",
    nameEn: "No-Nonsense Centre-Back",
    nameVi: "Trung vệ thực dụng",
    descriptionVi:
      "Xử lý bóng gọn gàng và an toàn tối đa, sẵn sàng phá bóng dài thay vì phối hợp mạo hiểm ở tuyến dưới.",
    group: "CB",
    positions: ["CB"],
    compatiblePositions: ["DC"],
    keyAttrs: [
      "heading",
      "marking",
      "tackling",
      "positioning",
      "jumpingReach",
      "strength",
    ],
    preferredAttrs: ["aggression", "bravery", "concentration", "anticipation", "pace"],
  },
  {
    id: "AdvancedCentreBack",
    code: "ACB",
    phase: "ip",
    nameEn: "Advanced Centre-Back",
    nameVi: "Trung vệ dâng cao",
    descriptionVi:
      "Dâng lên tuyến giữa khi đội kiểm soát bóng để tạo ưu thế quân số, kéo bóng và phân phối như tiền vệ trụ bổ sung.",
    group: "CB",
    positions: ["CB"],
    compatiblePositions: ["DC"],
    keyAttrs: [
      "firstTouch",
      "passing",
      "tackling",
      "anticipation",
      "composure",
      "decisions",
      "positioning",
      "vision",
    ],
    preferredAttrs: [
      "dribbling",
      "heading",
      "marking",
      "technique",
      "concentration",
      "teamwork",
      "pace",
      "stamina",
      "strength",
    ],
  },
  {
    id: "WideCentreBack",
    code: "WCB",
    phase: "ip",
    nameEn: "Wide Centre-Back",
    nameVi: "Trung vệ lệch biên",
    descriptionVi:
      "Tách rộng sang hành lang biên khi triển khai bóng trong sơ đồ 3 trung vệ, hỗ trợ kéo bóng và chuyền dọc biên.",
    group: "CB",
    positions: ["CB"],
    compatiblePositions: ["DC"],
    keyAttrs: [
      "heading",
      "marking",
      "tackling",
      "positioning",
      "jumpingReach",
      "pace",
      "stamina",
      "strength",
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
  },
  {
    id: "OverlappingCentreBack",
    code: "OCB",
    phase: "ip",
    nameEn: "Overlapping Centre-Back",
    nameVi: "Trung vệ chồng biên",
    descriptionVi:
      "Dâng cao vượt tuyến chồng cánh ở hành lang biên khi tấn công, tham gia tạt bóng và kéo giãn hàng thủ đối phương.",
    group: "CB",
    positions: ["CB"],
    compatiblePositions: ["DC"],
    keyAttrs: [
      "crossing",
      "dribbling",
      "heading",
      "marking",
      "tackling",
      "offTheBall",
      "positioning",
      "pace",
      "stamina",
    ],
    preferredAttrs: [
      "passing",
      "anticipation",
      "composure",
      "decisions",
      "workRate",
      "acceleration",
      "jumpingReach",
      "strength",
    ],
  },

  // -------------------- FB / WB (6) --------------------
  {
    id: "FullBack",
    code: "FB",
    phase: "ip",
    nameEn: "Full-Back",
    nameVi: "Hậu vệ biên",
    descriptionVi:
      "Giữ cân bằng bên hành lang biên, luân chuyển bóng chắc chắn và dâng lên hỗ trợ tạt bóng khi có khoảng trống.",
    group: "FB",
    positions: ["FB"],
    compatiblePositions: ["DL", "DR"],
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
      "dribbling",
      "passing",
      "decisions",
      "workRate",
      "acceleration",
      "pace",
      "stamina",
    ],
  },
  {
    id: "WingBack",
    code: "WB",
    phase: "ip",
    nameEn: "Wing-Back",
    nameVi: "Hậu vệ cánh",
    descriptionVi:
      "Dâng cao bám biên dọc toàn bộ hành lang, kéo giãn đội hình đối phương bằng tốc độ, rê dắt và tạt bóng.",
    group: "WB",
    positions: ["FB", "WB"],
    compatiblePositions: ["DL", "DR", "WBL", "WBR"],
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
  },
  {
    id: "AdvancedWingBack",
    code: "AWB",
    phase: "ip",
    nameEn: "Advanced Wing-Back",
    nameVi: "Hậu vệ cánh tấn công",
    descriptionVi:
      "Chơi cực cao như mũi nhọn biên, liên tục đột phá xuống đáy biên và tạo ra các đường tạt hoặc căng ngang nguy hiểm.",
    group: "WB",
    positions: ["WB"],
    compatiblePositions: ["WBL", "WBR"],
    keyAttrs: [
      "crossing",
      "dribbling",
      "firstTouch",
      "technique",
      "offTheBall",
      "workRate",
      "acceleration",
      "pace",
      "stamina",
    ],
    preferredAttrs: [
      "passing",
      "tackling",
      "anticipation",
      "decisions",
      "flair",
      "teamwork",
      "agility",
      "balance",
    ],
  },
  {
    id: "InsideFullBack",
    code: "IFB",
    phase: "ip",
    nameEn: "Inside Full-Back",
    nameVi: "Hậu vệ biên bó trung vệ",
    descriptionVi:
      "Thu hẹp vào trong tạo thành hàng thủ 3 trung vệ khi đội cầm bóng, giúp cánh đối diện tự do dâng cao.",
    group: "FB",
    positions: ["FB"],
    compatiblePositions: ["DL", "DR"],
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
      "anticipation",
      "bravery",
      "composure",
      "decisions",
      "teamwork",
      "pace",
      "stamina",
    ],
  },
  {
    id: "InsideWingBack",
    code: "IWB",
    phase: "ip",
    nameEn: "Inside Wing-Back",
    nameVi: "Hậu vệ cánh bó vào trong",
    descriptionVi:
      "Bó vào trung lộ khi kiểm soát bóng để tăng quân số ở tuyến tiền vệ, kiểm soát nhịp độ và chống phản công.",
    group: "FB",
    positions: ["FB", "WB"],
    compatiblePositions: ["DL", "DR", "WBL", "WBR"],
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
  },
  {
    id: "PlaymakingWingBack",
    code: "PWB",
    phase: "ip",
    nameEn: "Playmaking Wing-Back",
    nameVi: "Hậu vệ cánh kiến thiết",
    descriptionVi:
      "Trở thành nguồn sáng tạo từ hành lang biên hoặc hành lang trong, tung ra đường chuyền đổi cánh và chọc khe sắc bén.",
    group: "WB",
    positions: ["FB", "WB"],
    compatiblePositions: ["DL", "DR", "WBL", "WBR"],
    keyAttrs: [
      "firstTouch",
      "passing",
      "technique",
      "composure",
      "decisions",
      "offTheBall",
      "teamwork",
      "vision",
      "stamina",
    ],
    preferredAttrs: [
      "crossing",
      "dribbling",
      "tackling",
      "anticipation",
      "flair",
      "workRate",
      "acceleration",
      "agility",
    ],
  },

  // -------------------- DM (5) --------------------
  {
    id: "DefensiveMidfielder",
    code: "DM",
    phase: "ip",
    nameEn: "Defensive Midfielder",
    nameVi: "Tiền vệ phòng ngự",
    descriptionVi:
      "Giữ trục cân bằng trước bộ tứ vệ, làm điểm trung chuyển bóng an toàn và bọc lót khi các đồng đội dâng cao.",
    group: "DM",
    positions: ["DM"],
    compatiblePositions: ["DM"],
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
  },
  {
    id: "DeepLyingPlaymaker",
    code: "DLP",
    phase: "ip",
    nameEn: "Deep-Lying Playmaker",
    nameVi: "Kiến thiết lùi sâu",
    descriptionVi:
      "Nhạc trưởng giữ vị trí ở tuyến dưới, điều tiết nhịp độ và tung ra đường chuyền mở bóng bằng nhãn quan sắc bén.",
    group: "DM",
    positions: ["DM"],
    compatiblePositions: ["DM"],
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
  },
  {
    id: "HalfBack",
    code: "HB",
    phase: "ip",
    nameEn: "Half-Back",
    nameVi: "Tiền vệ lùi kẹp trung vệ",
    descriptionVi:
      "Lùi sâu xen giữa hai trung vệ khi triển khai bóng, tạo nền tảng 3 người chắc chắn để hai hậu vệ biên dâng cao.",
    group: "DM",
    positions: ["DM"],
    compatiblePositions: ["DM"],
    keyAttrs: [
      "marking",
      "tackling",
      "anticipation",
      "composure",
      "concentration",
      "decisions",
      "positioning",
      "teamwork",
    ],
    preferredAttrs: [
      "firstTouch",
      "passing",
      "aggression",
      "bravery",
      "workRate",
      "jumpingReach",
      "stamina",
      "strength",
    ],
  },
  {
    id: "BoxToBoxMidfielder",
    code: "BBM",
    phase: "ip",
    nameEn: "Box-To-Box Midfielder",
    nameVi: "Tiền vệ con thoi",
    descriptionVi:
      "Băng lên từ trục tiền vệ trụ để kết nối các tuyến, hỗ trợ kéo bóng và xâm nhập tuyến hai dứt điểm.",
    group: "DM",
    positions: ["DM"],
    compatiblePositions: ["DM"],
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
  },
  {
    id: "BoxToBoxPlaymaker",
    code: "BBP",
    phase: "ip",
    nameEn: "Box-To-Box Playmaker",
    nameVi: "Con thoi kiến thiết",
    descriptionVi:
      "Kết hợp sức bền con thoi với tư duy kiến thiết: tự nhận bóng sâu, kéo bóng vượt tuyến và tung đường chọc khe quyết định.",
    group: "DM",
    positions: ["DM"],
    compatiblePositions: ["DM"],
    keyAttrs: [
      "firstTouch",
      "passing",
      "technique",
      "composure",
      "decisions",
      "offTheBall",
      "teamwork",
      "vision",
      "workRate",
      "stamina",
    ],
    preferredAttrs: ["dribbling", "tackling", "anticipation", "balance"],
  },

  // -------------------- CM (4 unique + AM/AP shared) --------------------
  {
    id: "CentralMidfielder",
    code: "CM",
    phase: "ip",
    nameEn: "Central Midfielder",
    nameVi: "Tiền vệ trung tâm",
    descriptionVi:
      "Cầu nối linh hoạt giữa các tuyến, giữ cự ly đội hình và hỗ trợ luân chuyển bóng đều khắp mặt sân.",
    group: "CM",
    positions: ["CM"],
    compatiblePositions: ["MC"],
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
  },
  {
    id: "MidfieldPlaymaker",
    code: "MP",
    phase: "ip",
    nameEn: "Midfield Playmaker",
    nameVi: "Tiền vệ kiến thiết",
    descriptionVi:
      "Trạm luân chuyển trung tâm ở giữa sân, liên tục tìm khoảng trống nhận bóng để điều tiết nhịp độ và mở khóa hàng thủ.",
    group: "CM",
    positions: ["CM"],
    compatiblePositions: ["MC"],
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
      "dribbling",
      "anticipation",
      "flair",
      "offTheBall",
      "balance",
      "stamina",
    ],
  },
  {
    id: "ChannelMidfielder",
    code: "CHM",
    phase: "ip",
    nameEn: "Channel Midfielder",
    nameVi: "Tiền vệ xẻ nách",
    descriptionVi:
      "Bứt tốc khai thác khe nách giữa trung vệ và hậu vệ biên đối phương, kéo giãn khối phòng ngự và xâm nhập vòng cấm.",
    group: "CM",
    positions: ["CM", "CAM"],
    compatiblePositions: ["MC", "AMC"],
    keyAttrs: [
      "dribbling",
      "firstTouch",
      "passing",
      "technique",
      "anticipation",
      "offTheBall",
      "acceleration",
      "stamina",
    ],
    preferredAttrs: [
      "finishing",
      "composure",
      "decisions",
      "vision",
      "workRate",
      "agility",
      "pace",
    ],
  },
  {
    id: "WideCentralMidfielder",
    code: "WCM",
    phase: "ip",
    nameEn: "Wide Central Midfielder",
    nameVi: "Tiền vệ trung tâm dạt biên",
    descriptionVi:
      "Dạt rộng hỗ trợ hành lang biên khi đội cầm bóng, tạo tam giác phối hợp và che chắn khoảng trống sau lưng hậu vệ cánh.",
    group: "CM",
    positions: ["CM"],
    compatiblePositions: ["MC"],
    keyAttrs: [
      "crossing",
      "passing",
      "decisions",
      "teamwork",
      "workRate",
      "stamina",
    ],
    preferredAttrs: [
      "firstTouch",
      "tackling",
      "technique",
      "anticipation",
      "offTheBall",
      "positioning",
      "vision",
    ],
  },

  // -------------------- WM / W (6) --------------------
  {
    id: "WideMidfielder",
    code: "WM",
    phase: "ip",
    nameEn: "Wide Midfielder",
    nameVi: "Tiền vệ cánh",
    descriptionVi:
      "Cầu thủ biên cân bằng, giữ cự ly tốt, sẵn sàng phối hợp ngắn hoặc tạt sớm khi đồng đội xâm nhập vòng cấm.",
    group: "WM",
    positions: ["WM"],
    compatiblePositions: ["ML", "MR"],
    keyAttrs: [
      "passing",
      "tackling",
      "decisions",
      "teamwork",
      "workRate",
      "stamina",
    ],
    preferredAttrs: [
      "crossing",
      "firstTouch",
      "technique",
      "anticipation",
      "composure",
      "concentration",
      "offTheBall",
      "positioning",
      "vision",
    ],
  },
  {
    id: "Winger",
    code: "W",
    phase: "ip",
    nameEn: "Winger",
    nameVi: "Chạy cánh",
    descriptionVi:
      "Bám sát đường biên dọc kéo giãn chiều rộng sân, vượt qua hậu vệ biên bằng tốc độ và tung ra quả tạt chính xác.",
    group: "W",
    positions: ["WM", "W"],
    compatiblePositions: ["ML", "MR", "AML", "AMR"],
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
  },
  {
    id: "InsideWinger",
    code: "IW",
    phase: "ip",
    nameEn: "Inside Winger",
    nameVi: "Tiền vệ cánh bó vào trong",
    descriptionVi:
      "Cắt từ biên vào hành lang trong bằng chân thuận để phối hợp đập nhả, chọc khe hoặc sút xa tạo đột biến.",
    group: "W",
    positions: ["WM", "W"],
    compatiblePositions: ["ML", "MR", "AML", "AMR"],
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
  },
  {
    id: "PlaymakingWinger",
    code: "PW",
    phase: "ip",
    nameEn: "Playmaking Winger",
    nameVi: "Tiền vệ cánh kiến thiết",
    descriptionVi:
      "Di chuyển từ cánh vào khoảng trống giữa các tuyến để trở thành nhạc trưởng kiến tạo từ hành lang trong.",
    group: "W",
    positions: ["WM", "W"],
    compatiblePositions: ["ML", "MR", "AML", "AMR"],
    keyAttrs: [
      "firstTouch",
      "passing",
      "technique",
      "composure",
      "decisions",
      "flair",
      "teamwork",
      "vision",
    ],
    preferredAttrs: ["dribbling", "anticipation", "offTheBall", "agility", "balance"],
  },
  {
    id: "InsideForward",
    code: "IF",
    phase: "ip",
    nameEn: "Inside Forward",
    nameVi: "Tiền đạo cánh bó vào trong",
    descriptionVi:
      "Băng chéo từ cánh vào thẳng vòng cấm như tiền đạo thứ hai để đón chọc khe và trực tiếp dứt điểm ghi bàn.",
    group: "W",
    positions: ["W"],
    compatiblePositions: ["AML", "AMR"],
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
  },
  {
    id: "WideForward",
    code: "WF",
    phase: "ip",
    nameEn: "Wide Forward",
    nameVi: "Tiền đạo dạt biên",
    descriptionVi:
      "Đứng cao ở hành lang biên tấn công, sẵn sàng bứt tốc phá bẫy việt vị dọc cánh hoặc lao vào cột xa ghi bàn.",
    group: "W",
    positions: ["W"],
    compatiblePositions: ["AML", "AMR"],
    keyAttrs: [
      "dribbling",
      "finishing",
      "anticipation",
      "offTheBall",
      "acceleration",
      "pace",
    ],
    preferredAttrs: [
      "crossing",
      "firstTouch",
      "composure",
      "decisions",
      "workRate",
      "agility",
      "stamina",
    ],
  },

  // -------------------- CAM (4 unique + CHM shared) --------------------
  {
    id: "AttackingMidfielder",
    code: "AM",
    phase: "ip",
    nameEn: "Attacking Midfielder",
    nameVi: "Tiền vệ tấn công",
    descriptionVi:
      "Hoạt động phía sau tiền đạo để kết nối tuyến giữa với hàng công, sút xa và băng lên xâm nhập vòng cấm đúng nhịp.",
    group: "AM",
    positions: ["CM", "CAM"],
    compatiblePositions: ["MC", "AMC"],
    keyAttrs: [
      "firstTouch",
      "longShots",
      "passing",
      "technique",
      "anticipation",
      "decisions",
      "flair",
      "offTheBall",
    ],
    preferredAttrs: [
      "dribbling",
      "finishing",
      "composure",
      "vision",
      "agility",
    ],
  },
  {
    id: "AdvancedPlaymaker",
    code: "AP",
    phase: "ip",
    nameEn: "Advanced Playmaker",
    nameVi: "Kiến thiết nâng cao",
    descriptionVi:
      "Số 10 sáng tạo tìm khoảng trống giữa các tuyến để tung ra những đường chọc khe xé toang hàng thủ đối phương.",
    group: "AM",
    positions: ["CM", "CAM"],
    compatiblePositions: ["MC", "AMC"],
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
  },
  {
    id: "FreeRole",
    code: "FR",
    phase: "ip",
    nameEn: "Free Role",
    nameVi: "Vai trò tự do",
    descriptionVi:
      "Nghệ sĩ tấn công được phép di chuyển tự do khắp 1/3 cuối sân để né kèm người, đột phá và tạo khoảnh khắc thiên tài.",
    group: "AM",
    positions: ["CAM"],
    compatiblePositions: ["AMC"],
    keyAttrs: [
      "dribbling",
      "firstTouch",
      "passing",
      "technique",
      "composure",
      "decisions",
      "flair",
      "vision",
    ],
    preferredAttrs: [
      "finishing",
      "anticipation",
      "offTheBall",
      "acceleration",
      "agility",
      "balance",
    ],
  },
  {
    id: "SecondStriker",
    code: "SS",
    phase: "ip",
    nameEn: "Second Striker",
    nameVi: "Hộ công",
    descriptionVi:
      "Xâm nhập vòng cấm mạnh mẽ từ tuyến hai ngay sau lưng trung phong, tận dụng khoảng trống để dứt điểm lạnh lùng.",
    group: "AM",
    positions: ["CAM"],
    compatiblePositions: ["AMC"],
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
  },

  // -------------------- ST (6) --------------------
  {
    id: "CentreForward",
    code: "CF",
    phase: "ip",
    nameEn: "Centre Forward",
    nameVi: "Trung phong",
    descriptionVi:
      "Mũi nhọn chủ lực dẫn dắt hàng công, vừa chạy chỗ phá bẫy việt vị vừa liên kết phối hợp và kết liễu gọn gàng.",
    group: "ST",
    positions: ["ST"],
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
      "heading",
      "passing",
      "anticipation",
      "decisions",
      "agility",
      "balance",
      "pace",
      "strength",
    ],
  },
  {
    id: "Poacher",
    code: "P",
    phase: "ip",
    nameEn: "Poacher",
    nameVi: "Sát thủ vòng cấm",
    descriptionVi:
      "Tập trung tối đa vào việc rình rập quanh vòng cấm, bứt tốc đúng khoảnh khắc và kết thúc một chạm chuẩn xác.",
    group: "ST",
    positions: ["ST"],
    compatiblePositions: ["ST"],
    keyAttrs: [
      "finishing",
      "anticipation",
      "composure",
      "offTheBall",
    ],
    preferredAttrs: [
      "firstTouch",
      "heading",
      "technique",
      "decisions",
      "acceleration",
    ],
  },
  {
    id: "TargetForward",
    code: "TF",
    phase: "ip",
    nameEn: "Target Forward",
    nameVi: "Tiền đạo mục tiêu",
    descriptionVi:
      "Điểm đến cho bóng bổng và bóng dài, dùng thể hình áp đảo tì đè làm tường mở khoảng trống cho tuyến hai băng lên.",
    group: "ST",
    positions: ["ST"],
    compatiblePositions: ["ST"],
    keyAttrs: [
      "heading",
      "bravery",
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
      "teamwork",
    ],
  },
  {
    id: "ChannelForward",
    code: "CHF",
    phase: "ip",
    nameEn: "Channel Forward",
    nameVi: "Tiền đạo xẻ nách",
    descriptionVi:
      "Di chuyển không ngừng vào khe nách giữa trung vệ và hậu vệ biên, dùng tốc độ kéo dãn hàng thủ rồi ngoặt vào ghi bàn.",
    group: "ST",
    positions: ["ST"],
    compatiblePositions: ["ST"],
    keyAttrs: [
      "dribbling",
      "finishing",
      "firstTouch",
      "anticipation",
      "composure",
      "offTheBall",
      "acceleration",
      "pace",
    ],
    preferredAttrs: [
      "passing",
      "technique",
      "decisions",
      "workRate",
      "agility",
      "balance",
      "stamina",
      "strength",
    ],
  },
  {
    id: "FalseNine",
    code: "F9",
    phase: "ip",
    nameEn: "False Nine",
    nameVi: "Số 9 ảo",
    descriptionVi:
      "Lùi sâu về khu vực số 10 để kéo trung vệ đối phương rời vị trí, mở khoảng trống cho hai cánh băng vào dứt điểm.",
    group: "ST",
    positions: ["ST"],
    compatiblePositions: ["ST"],
    keyAttrs: [
      "dribbling",
      "firstTouch",
      "passing",
      "technique",
      "composure",
      "decisions",
      "offTheBall",
      "vision",
      "acceleration",
      "agility",
    ],
    preferredAttrs: [
      "finishing",
      "anticipation",
      "flair",
      "teamwork",
      "balance",
    ],
  },
  {
    id: "DeepLyingForward",
    code: "DLF",
    phase: "ip",
    nameEn: "Deep-Lying Forward",
    nameVi: "Tiền đạo lùi sâu",
    descriptionVi:
      "Lùi về làm tường giữ bóng quay lưng khung thành, kết nối tuyến giữa và chọc khe cho các vệ tinh bứt tốc.",
    group: "ST",
    positions: ["ST"],
    compatiblePositions: ["ST"],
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
  },
];

/** Exact FM27 27.1.1 In-Possession role eligibility per position group (display order). */
export const FM27_IP_ROLES_BY_POSITION: Readonly<
  Record<EditorPositionCode, readonly Fm27IpRoleId[]>
> = {
  GK: ["Goalkeeper", "BallPlayingGoalkeeper", "NoNonsenseGoalkeeper"],
  CB: [
    "CentreBack",
    "BallPlayingCentreBack",
    "NoNonsenseCentreBack",
    "AdvancedCentreBack",
    "WideCentreBack",
    "OverlappingCentreBack",
  ],
  FB: [
    "FullBack",
    "WingBack",
    "InsideFullBack",
    "InsideWingBack",
    "PlaymakingWingBack",
  ],
  WB: [
    "WingBack",
    "AdvancedWingBack",
    "InsideWingBack",
    "PlaymakingWingBack",
  ],
  DM: [
    "DefensiveMidfielder",
    "DeepLyingPlaymaker",
    "HalfBack",
    "BoxToBoxMidfielder",
    "BoxToBoxPlaymaker",
  ],
  CM: [
    "CentralMidfielder",
    "MidfieldPlaymaker",
    "AttackingMidfielder",
    "AdvancedPlaymaker",
    "ChannelMidfielder",
    "WideCentralMidfielder",
  ],
  WM: ["WideMidfielder", "Winger", "InsideWinger", "PlaymakingWinger"],
  CAM: [
    "AttackingMidfielder",
    "AdvancedPlaymaker",
    "FreeRole",
    "SecondStriker",
    "ChannelMidfielder",
  ],
  W: [
    "InsideForward",
    "Winger",
    "InsideWinger",
    "PlaymakingWinger",
    "WideForward",
  ],
  ST: [
    "CentreForward",
    "Poacher",
    "TargetForward",
    "ChannelForward",
    "FalseNine",
    "DeepLyingForward",
  ],
};

// ============================================================================
// 2. Canonical 39 FM27 Out-of-Possession Roles
// ============================================================================

export const FM27_OOP_ROLES: readonly Fm27OopRoleSpec[] = [
  // -------------------- GK (3) --------------------
  {
    id: "OPGoalkeeper",
    code: "GK",
    phase: "oop",
    nameEn: "Goalkeeper",
    nameVi: "Thủ môn",
    descriptionVi:
      "Cân bằng giữa cản phá trên vạch vôi và ra vào kiểm soát vòng cấm khi đối thủ tổ chức tấn công.",
    position: "GK",
    keyAttrs: [
      "aerialReach",
      "commandOfArea",
      "communication",
      "handling",
      "reflexes",
      "concentration",
      "positioning",
      "agility",
    ],
    preferredAttrs: ["oneOnOnes", "anticipation", "decisions", "rushingOut"],
  },
  {
    id: "OPSweeperKeeper",
    code: "SK",
    phase: "oop",
    nameEn: "Sweeper Keeper",
    nameVi: "Thủ môn quét",
    descriptionVi:
      "Đứng cao sau lưng hàng thủ dâng cao, chủ động băng ra cắt đường chọc khe và cản phá tình huống đối mặt 1v1.",
    position: "GK",
    keyAttrs: [
      "commandOfArea",
      "oneOnOnes",
      "reflexes",
      "rushingOut",
      "anticipation",
      "composure",
      "concentration",
      "positioning",
      "agility",
    ],
    preferredAttrs: [
      "aerialReach",
      "communication",
      "handling",
      "decisions",
      "acceleration",
      "pace",
    ],
  },
  {
    id: "OPLineKeeper",
    code: "LK",
    phase: "oop",
    nameEn: "Line Keeper",
    nameVi: "Thủ môn bám vạch",
    descriptionVi:
      "Bám sát cầu môn để tối đa hóa thời gian phản xạ trước các cú sút tầm gần và bóng bổng trong vòng 5m50.",
    position: "GK",
    keyAttrs: [
      "aerialReach",
      "commandOfArea",
      "handling",
      "oneOnOnes",
      "reflexes",
      "concentration",
      "positioning",
      "agility",
    ],
    preferredAttrs: ["communication", "bravery", "anticipation", "decisions"],
  },

  // -------------------- CB (6) --------------------
  {
    id: "OPCentreBack",
    code: "CB",
    phase: "oop",
    nameEn: "Centre-Back",
    nameVi: "Trung vệ",
    descriptionVi:
      "Giữ cự ly hàng phòng ngự kỷ luật, theo kèm tiền đạo đối phương và tranh chấp không chiến vững vàng.",
    position: "CB",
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
      "concentration",
      "decisions",
      "pace",
    ],
  },
  {
    id: "OPStoppingCentreBack",
    code: "SCB",
    phase: "oop",
    nameEn: "Stopping Centre-Back",
    nameVi: "Trung vệ dập",
    descriptionVi:
      "Chủ động bước ra khỏi hàng thủ áp sát sớm, cắt bóng quyết liệt trước khi tiền đạo đối phương kịp xoay người.",
    position: "CB",
    keyAttrs: [
      "heading",
      "marking",
      "tackling",
      "aggression",
      "bravery",
      "decisions",
      "positioning",
      "jumpingReach",
      "strength",
    ],
    preferredAttrs: ["anticipation", "concentration", "acceleration", "pace"],
  },
  {
    id: "OPCoveringCentreBack",
    code: "CCB",
    phase: "oop",
    nameEn: "Covering Centre-Back",
    nameVi: "Trung vệ bọc lót",
    descriptionVi:
      "Lùi sâu hơn nửa nhịp so với đối tác trung vệ để đọc tình huống và dùng tốc độ quét các pha chọc khe sau lưng.",
    position: "CB",
    keyAttrs: [
      "marking",
      "tackling",
      "anticipation",
      "concentration",
      "decisions",
      "positioning",
      "acceleration",
      "pace",
    ],
    preferredAttrs: ["heading", "bravery", "composure", "jumpingReach", "strength"],
  },
  {
    id: "OPWideCentreBack",
    code: "WCB",
    phase: "oop",
    nameEn: "Wide Centre-Back",
    nameVi: "Trung vệ lệch biên",
    descriptionVi:
      "Phòng ngự khu vực hành lang trong và biên ngoài của hàng thủ 3 trung vệ, cân bằng giữa kèm người và bọc biên.",
    position: "CB",
    keyAttrs: [
      "heading",
      "marking",
      "tackling",
      "positioning",
      "jumpingReach",
      "pace",
      "stamina",
      "strength",
    ],
    preferredAttrs: [
      "aggression",
      "anticipation",
      "bravery",
      "concentration",
      "decisions",
      "workRate",
      "acceleration",
    ],
  },
  {
    id: "OPStoppingWideCentreBack",
    code: "SWCB",
    phase: "oop",
    nameEn: "Stopping Wide Centre-Back",
    nameVi: "Trung vệ lệch biên dập",
    descriptionVi:
      "Dâng sớm áp sát cầu thủ chạy cánh hoặc số 10 lệch biên đối phương nhằm bóp nghẹt pha lên bóng ngay từ biên.",
    position: "CB",
    keyAttrs: [
      "heading",
      "marking",
      "tackling",
      "aggression",
      "bravery",
      "decisions",
      "positioning",
      "pace",
      "strength",
    ],
    preferredAttrs: [
      "anticipation",
      "concentration",
      "workRate",
      "acceleration",
      "jumpingReach",
      "stamina",
    ],
  },
  {
    id: "OPCoveringWideCentreBack",
    code: "CWCB",
    phase: "oop",
    nameEn: "Covering Wide Centre-Back",
    nameVi: "Trung vệ lệch biên bọc lót",
    descriptionVi:
      "Giữ vị trí sâu bọc lót sau lưng hậu vệ cánh và trung vệ giữa, ngăn chặn các pha bứt tốc xẻ nách.",
    position: "CB",
    keyAttrs: [
      "marking",
      "tackling",
      "anticipation",
      "concentration",
      "decisions",
      "positioning",
      "acceleration",
      "pace",
      "stamina",
    ],
    preferredAttrs: [
      "heading",
      "composure",
      "teamwork",
      "workRate",
      "jumpingReach",
      "strength",
    ],
  },

  // -------------------- FB (3) --------------------
  {
    id: "OPFullBack",
    code: "FB",
    phase: "oop",
    nameEn: "Full-Back",
    nameVi: "Hậu vệ biên",
    descriptionVi:
      "Khóa chặt hành lang biên theo khối phòng ngự, giữ cự ly đều với trung vệ và ngăn đối thủ tạt bóng.",
    position: "FB",
    keyAttrs: [
      "marking",
      "tackling",
      "anticipation",
      "concentration",
      "positioning",
      "teamwork",
    ],
    preferredAttrs: ["decisions", "workRate", "acceleration", "pace", "stamina"],
  },
  {
    id: "OPPressingFullBack",
    code: "PFB",
    phase: "oop",
    nameEn: "Pressing Full-Back",
    nameVi: "Hậu vệ biên pressing",
    descriptionVi:
      "Băng lên áp sát rất sớm khi bóng ra biên nhằm cướp bóng tầm cao thay vì lùi về phòng ngự thụ động.",
    position: "FB",
    keyAttrs: [
      "marking",
      "tackling",
      "aggression",
      "anticipation",
      "teamwork",
      "workRate",
      "acceleration",
      "pace",
      "stamina",
    ],
    preferredAttrs: ["bravery", "concentration", "decisions", "positioning", "agility"],
  },
  {
    id: "OPHoldingFullBack",
    code: "HFB",
    phase: "oop",
    nameEn: "Holding Full-Back",
    nameVi: "Hậu vệ biên giữ vị trí",
    descriptionVi:
      "Hạn chế dâng cao áp sát, giữ vị trí sâu và hẹp để bảo vệ cột xa và chống phản công tốc độ.",
    position: "FB",
    keyAttrs: [
      "marking",
      "tackling",
      "anticipation",
      "concentration",
      "decisions",
      "positioning",
      "strength",
    ],
    preferredAttrs: ["heading", "bravery", "teamwork", "jumpingReach", "pace"],
  },

  // -------------------- WB (3) --------------------
  {
    id: "OPWingBack",
    code: "WB",
    phase: "oop",
    nameEn: "Wing-Back",
    nameVi: "Hậu vệ cánh",
    descriptionVi:
      "Lùi về hợp thành hàng thủ 5 người khi mất bóng nhưng vẫn sẵn sàng áp sát cầu thủ biên đối thủ.",
    position: "WB",
    keyAttrs: [
      "marking",
      "tackling",
      "anticipation",
      "positioning",
      "teamwork",
      "workRate",
      "pace",
      "stamina",
    ],
    preferredAttrs: ["concentration", "decisions", "acceleration", "agility", "strength"],
  },
  {
    id: "OPPressingWingBack",
    code: "PRWB",
    phase: "oop",
    nameEn: "Pressing Wing-Back",
    nameVi: "Hậu vệ cánh pressing",
    descriptionVi:
      "Gây sức ép tầm cao liên tục lên hậu vệ biên đối phương ngay khi mất bóng để ép chuyền hỏng.",
    position: "WB",
    keyAttrs: [
      "marking",
      "tackling",
      "aggression",
      "anticipation",
      "teamwork",
      "workRate",
      "acceleration",
      "pace",
      "stamina",
    ],
    preferredAttrs: ["bravery", "concentration", "decisions", "positioning", "agility"],
  },
  {
    id: "OPHoldingWingBack",
    code: "HWB",
    phase: "oop",
    nameEn: "Holding Wing-Back",
    nameVi: "Hậu vệ cánh giữ vị trí",
    descriptionVi:
      "Ưu tiên lùi nhanh về bịt hành lang biên và giữ cấu trúc hàng phòng ngự chắc chắn thay vì lao lên pressing.",
    position: "WB",
    keyAttrs: [
      "marking",
      "tackling",
      "anticipation",
      "concentration",
      "decisions",
      "positioning",
      "teamwork",
      "stamina",
    ],
    preferredAttrs: ["heading", "bravery", "workRate", "pace", "strength"],
  },

  // -------------------- DM (5) --------------------
  {
    id: "OPDefensiveMidfielder",
    code: "DM",
    phase: "oop",
    nameEn: "Defensive Midfielder",
    nameVi: "Tiền vệ phòng ngự",
    descriptionVi:
      "Chốt chặn trước bộ tứ vệ, cân bằng giữa che chắn khoảng trống trung lộ và hỗ trợ tranh chấp bóng.",
    position: "DM",
    keyAttrs: [
      "tackling",
      "marking",
      "anticipation",
      "concentration",
      "positioning",
      "teamwork",
    ],
    preferredAttrs: ["aggression", "decisions", "workRate", "stamina", "strength"],
  },
  {
    id: "OPDroppingDefensiveMidfielder",
    code: "DDM",
    phase: "oop",
    nameEn: "Dropping Defensive Midfielder",
    nameVi: "Tiền vệ phòng ngự lùi sâu",
    descriptionVi:
      "Chủ động lùi sát hàng trung vệ khi đối thủ tấn công để gia tăng quân số phòng ngự trong vòng cấm.",
    position: "DM",
    keyAttrs: [
      "heading",
      "marking",
      "tackling",
      "anticipation",
      "concentration",
      "decisions",
      "positioning",
      "teamwork",
    ],
    preferredAttrs: ["bravery", "composure", "workRate", "jumpingReach", "strength"],
  },
  {
    id: "OPPressingDefensiveMidfielder",
    code: "PDM",
    phase: "oop",
    nameEn: "Pressing Defensive Midfielder",
    nameVi: "Tiền vệ phòng ngự pressing",
    descriptionVi:
      "Săn bóng quyết liệt ở khu vực giữa sân, lập tức áp sát cầu thủ giữ bóng đối phương để thu hồi quyền kiểm soát.",
    position: "DM",
    keyAttrs: [
      "tackling",
      "aggression",
      "anticipation",
      "bravery",
      "teamwork",
      "workRate",
      "stamina",
    ],
    preferredAttrs: [
      "marking",
      "concentration",
      "positioning",
      "acceleration",
      "pace",
      "strength",
    ],
  },
  {
    id: "OPScreeningDefensiveMidfielder",
    code: "SDM",
    phase: "oop",
    nameEn: "Screening Defensive Midfielder",
    nameVi: "Tiền vệ phòng ngự đánh chặn",
    descriptionVi:
      "Giữ vị trí kỷ luật để cắt đường chuyền xuyên tuyến vào chân tiền đạo và số 10 đối phương trước vòng cấm.",
    position: "DM",
    keyAttrs: [
      "marking",
      "tackling",
      "anticipation",
      "concentration",
      "decisions",
      "positioning",
      "teamwork",
    ],
    preferredAttrs: ["aggression", "bravery", "workRate", "stamina", "strength"],
  },
  {
    id: "OPWideCoverDefensiveMidfielder",
    code: "WCDM",
    phase: "oop",
    nameEn: "Wide Covering Defensive Midfielder",
    nameVi: "Tiền vệ phòng ngự bọc biên",
    descriptionVi:
      "Sẵn sàng dạt sang hành lang biên bịt khoảng trống sau lưng hậu vệ cánh khi đội chuyển sang trạng thái phòng ngự.",
    position: "DM",
    keyAttrs: [
      "marking",
      "tackling",
      "anticipation",
      "positioning",
      "teamwork",
      "workRate",
      "pace",
      "stamina",
    ],
    preferredAttrs: ["concentration", "decisions", "acceleration", "agility", "strength"],
  },

  // -------------------- CM (4) --------------------
  {
    id: "OPCentralMidfielder",
    code: "CM",
    phase: "oop",
    nameEn: "Central Midfielder",
    nameVi: "Tiền vệ trung tâm",
    descriptionVi:
      "Giữ cự ly khối tuyến giữa khi không bóng, luân phiên hỗ trợ pressing và lùi về che chắn trung lộ.",
    position: "CM",
    keyAttrs: [
      "tackling",
      "anticipation",
      "decisions",
      "positioning",
      "teamwork",
      "workRate",
      "stamina",
    ],
    preferredAttrs: ["marking", "aggression", "concentration", "pace", "strength"],
  },
  {
    id: "OPPressingCentralMidfielder",
    code: "PCM",
    phase: "oop",
    nameEn: "Pressing Central Midfielder",
    nameVi: "Tiền vệ trung tâm pressing",
    descriptionVi:
      "Áp sát dồn dập lên các tiền vệ làm bóng đối phương nhằm phá nhịp triển khai ngay từ giữa sân.",
    position: "CM",
    keyAttrs: [
      "tackling",
      "aggression",
      "anticipation",
      "bravery",
      "teamwork",
      "workRate",
      "stamina",
    ],
    preferredAttrs: [
      "marking",
      "concentration",
      "positioning",
      "acceleration",
      "pace",
      "strength",
    ],
  },
  {
    id: "OPScreeningCentralMidfielder",
    code: "SCM",
    phase: "oop",
    nameEn: "Screening Central Midfielder",
    nameVi: "Tiền vệ trung tâm đánh chặn",
    descriptionVi:
      "Giữ cấu trúc chặt chẽ, bịt đường chuyền trung lộ và chỉ lao vào tranh chấp khi chắc chắn cắt được bóng.",
    position: "CM",
    keyAttrs: [
      "marking",
      "tackling",
      "anticipation",
      "concentration",
      "decisions",
      "positioning",
      "teamwork",
    ],
    preferredAttrs: ["workRate", "stamina", "strength"],
  },
  {
    id: "OPWideCoverCentralMidfielder",
    code: "WCCM",
    phase: "oop",
    nameEn: "Wide Covering Central Midfielder",
    nameVi: "Tiền vệ trung tâm bọc biên",
    descriptionVi:
      "Dịch chuyển sang hành lang trong và biên để hỗ trợ hậu vệ cánh chống chồng biên hoặc quá tải biên.",
    position: "CM",
    keyAttrs: [
      "tackling",
      "marking",
      "anticipation",
      "positioning",
      "teamwork",
      "workRate",
      "pace",
      "stamina",
    ],
    preferredAttrs: ["concentration", "decisions", "acceleration", "agility"],
  },

  // -------------------- WM (3) --------------------
  {
    id: "OPWideMidfielder",
    code: "WM",
    phase: "oop",
    nameEn: "Wide Midfielder",
    nameVi: "Tiền vệ cánh",
    descriptionVi:
      "Giữ hàng tiền vệ ngang chặt chẽ khi mất bóng, ngăn đối thủ khai thác hành lang biên và khe nách.",
    position: "WM",
    keyAttrs: [
      "marking",
      "tackling",
      "positioning",
      "teamwork",
      "workRate",
      "stamina",
    ],
    preferredAttrs: ["anticipation", "concentration", "decisions", "acceleration", "pace"],
  },
  {
    id: "OPTrackingWideMidfielder",
    code: "TWM",
    phase: "oop",
    nameEn: "Tracking Wide Midfielder",
    nameVi: "Tiền vệ cánh lùi hỗ trợ",
    descriptionVi:
      "Lùi rất sâu theo kèm hậu vệ cánh đối phương tới tận vòng cấm nhà để tạo thế 2 đánh 1 chắc chắn bên cánh.",
    position: "WM",
    keyAttrs: [
      "marking",
      "tackling",
      "anticipation",
      "concentration",
      "positioning",
      "teamwork",
      "workRate",
      "stamina",
    ],
    preferredAttrs: ["aggression", "bravery", "decisions", "acceleration", "pace"],
  },
  {
    id: "OPWideOutletWideMidfielder",
    code: "WOWM",
    phase: "oop",
    nameEn: "Wide Outlet Wide Midfielder",
    nameVi: "Tiền vệ cánh chờ phản công biên",
    descriptionVi:
      "Giữ vị trí cao bên đường biên khi đội phòng ngự để làm điểm phóng bóng chuyển trạng thái phản công nhanh.",
    position: "WM",
    keyAttrs: [
      "dribbling",
      "firstTouch",
      "anticipation",
      "offTheBall",
      "acceleration",
      "pace",
    ],
    preferredAttrs: ["crossing", "passing", "decisions", "workRate", "agility", "stamina"],
  },

  // -------------------- CAM (4) --------------------
  {
    id: "OPAttackingMidfielder",
    code: "AM",
    phase: "oop",
    nameEn: "Attacking Midfielder",
    nameVi: "Tiền vệ tấn công",
    descriptionVi:
      "Cân bằng giữa che chắn tiền vệ trụ đối phương và sẵn sàng lao lên khi đội đoạt lại bóng.",
    position: "CAM",
    keyAttrs: [
      "anticipation",
      "decisions",
      "positioning",
      "teamwork",
      "workRate",
      "stamina",
    ],
    preferredAttrs: [
      "tackling",
      "marking",
      "aggression",
      "concentration",
      "acceleration",
      "pace",
    ],
  },
  {
    id: "OPTrackingAttackingMidfielder",
    code: "TAM",
    phase: "oop",
    nameEn: "Tracking Attacking Midfielder",
    nameVi: "Tiền vệ tấn công lùi hỗ trợ",
    descriptionVi:
      "Lùi sâu nhập vào hàng tiền vệ để theo kèm nhạc trưởng tuyến dưới đối phương và gia cố quân số phòng ngự.",
    position: "CAM",
    keyAttrs: [
      "tackling",
      "marking",
      "anticipation",
      "positioning",
      "teamwork",
      "workRate",
      "stamina",
    ],
    preferredAttrs: ["aggression", "concentration", "decisions", "acceleration", "pace"],
  },
  {
    id: "OPCentralOutletAttackingMidfielder",
    code: "COAM",
    phase: "oop",
    nameEn: "Central Outlet Attacking Midfielder",
    nameVi: "Tiền vệ công chờ phản công trung lộ",
    descriptionVi:
      "Đứng cao ở khu vực trung lộ, ít lùi phòng ngự để lập tức nhận bóng và phát động phản công tốc độ cao.",
    position: "CAM",
    keyAttrs: [
      "firstTouch",
      "passing",
      "dribbling",
      "anticipation",
      "offTheBall",
      "vision",
      "acceleration",
    ],
    preferredAttrs: ["composure", "decisions", "flair", "agility", "pace"],
  },
  {
    id: "OPSplittingOutletAttackingMidfielder",
    code: "SOAM",
    phase: "oop",
    nameEn: "Splitting Outlet Attacking Midfielder",
    nameVi: "Tiền vệ công chờ phản công xẻ biên",
    descriptionVi:
      "Tách rộng sang khoảng trống sau lưng hậu vệ cánh đối phương khi mất bóng để bứt tốc đón đường chuyền phản công.",
    position: "CAM",
    keyAttrs: [
      "dribbling",
      "firstTouch",
      "anticipation",
      "offTheBall",
      "acceleration",
      "pace",
    ],
    preferredAttrs: ["passing", "decisions", "workRate", "agility", "stamina"],
  },

  // -------------------- W (4) --------------------
  {
    id: "OPWinger",
    code: "W",
    phase: "oop",
    nameEn: "Winger",
    nameVi: "Chạy cánh",
    descriptionVi:
      "Giữ vị trí hợp lý bên cánh khi mất bóng, ép đối thủ chuyền vào bẫy pressing nhưng vẫn sẵn sàng phản công.",
    position: "W",
    keyAttrs: [
      "anticipation",
      "positioning",
      "teamwork",
      "workRate",
      "acceleration",
      "pace",
      "stamina",
    ],
    preferredAttrs: ["marking", "tackling", "concentration", "decisions", "agility"],
  },
  {
    id: "OPTrackingWinger",
    code: "TW",
    phase: "oop",
    nameEn: "Tracking Winger",
    nameVi: "Chạy cánh lùi hỗ trợ",
    descriptionVi:
      "Lùi sâu theo sát hậu vệ biên đối phương và hỗ trợ phòng ngự biên không mệt mỏi suốt trận đấu.",
    position: "W",
    keyAttrs: [
      "marking",
      "tackling",
      "anticipation",
      "concentration",
      "positioning",
      "teamwork",
      "workRate",
      "stamina",
    ],
    preferredAttrs: ["aggression", "bravery", "decisions", "acceleration", "pace"],
  },
  {
    id: "OPInsideOutletWinger",
    code: "IOW",
    phase: "oop",
    nameEn: "Inside Outlet Winger",
    nameVi: "Chạy cánh chờ phản công bó trong",
    descriptionVi:
      "Đứng cao ở hành lang trong chờ phản công, sẵn sàng bứt tốc đánh thẳng vào khoảng trống trung lộ sau lưng đối thủ.",
    position: "W",
    keyAttrs: [
      "dribbling",
      "firstTouch",
      "finishing",
      "anticipation",
      "offTheBall",
      "acceleration",
      "pace",
    ],
    preferredAttrs: ["composure", "decisions", "flair", "agility", "balance"],
  },
  {
    id: "OPWideOutletWinger",
    code: "WOW",
    phase: "oop",
    nameEn: "Wide Outlet Winger",
    nameVi: "Chạy cánh chờ phản công biên",
    descriptionVi:
      "Bám biên ở tuyến trên khi đội phòng ngự để nhận đường chuyền thoát pressing và bứt tốc dọc đường biên.",
    position: "W",
    keyAttrs: [
      "dribbling",
      "crossing",
      "firstTouch",
      "anticipation",
      "offTheBall",
      "acceleration",
      "pace",
    ],
    preferredAttrs: ["passing", "decisions", "agility", "balance", "stamina"],
  },

  // -------------------- ST (4) --------------------
  {
    id: "OPCentreForward",
    code: "CF",
    phase: "oop",
    nameEn: "Centre Forward",
    nameVi: "Trung phong",
    descriptionVi:
      "Dẫn dắt tuyến pressing đầu tiên ở mức cân bằng, hướng bóng đối thủ ra biên và giữ sức cho pha chuyển trạng thái.",
    position: "ST",
    keyAttrs: [
      "anticipation",
      "aggression",
      "decisions",
      "teamwork",
      "workRate",
      "acceleration",
      "stamina",
    ],
    preferredAttrs: ["bravery", "concentration", "offTheBall", "pace", "strength"],
  },
  {
    id: "OPTrackingCentreForward",
    code: "TCF",
    phase: "oop",
    nameEn: "Tracking Centre Forward",
    nameVi: "Trung phong lùi hỗ trợ pressing",
    descriptionVi:
      "Lùi sâu áp sát không ngừng lên trung vệ và tiền vệ trụ đối phương để bóp nghẹt khả năng triển khai từ tuyến dưới.",
    position: "ST",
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
      "tackling",
      "concentration",
      "decisions",
      "positioning",
      "strength",
    ],
  },
  {
    id: "OPCentralOutletCentreForward",
    code: "COCF",
    phase: "oop",
    nameEn: "Central Outlet Centre Forward",
    nameVi: "Trung phong chờ phản công trung lộ",
    descriptionVi:
      "Đứng cắm cao nhất ở trục giữa chờ đường chuyền phản công trực diện hoặc giữ bóng làm tường cho đồng đội dâng lên.",
    position: "ST",
    keyAttrs: [
      "finishing",
      "firstTouch",
      "anticipation",
      "composure",
      "offTheBall",
      "acceleration",
      "pace",
    ],
    preferredAttrs: ["dribbling", "heading", "decisions", "balance", "strength"],
  },
  {
    id: "OPSplittingOutletCentreForward",
    code: "SOCF",
    phase: "oop",
    nameEn: "Splitting Outlet Centre Forward",
    nameVi: "Trung phong chờ phản công xẻ biên",
    descriptionVi:
      "Dạt ra hai nách trung vệ khi đội phòng ngự để lập tức bứt tốc đón đường chuyền dài vào khoảng trống biên.",
    position: "ST",
    keyAttrs: [
      "dribbling",
      "firstTouch",
      "anticipation",
      "offTheBall",
      "acceleration",
      "pace",
      "stamina",
    ],
    preferredAttrs: ["finishing", "composure", "decisions", "workRate", "agility"],
  },
];

/** Exact FM27 Out-of-Possession role eligibility per position group (39 roles). */
export const FM27_OOP_ROLES_BY_POSITION: Readonly<
  Record<EditorPositionCode, readonly Fm27OopRoleId[]>
> = {
  GK: ["OPGoalkeeper", "OPSweeperKeeper", "OPLineKeeper"],
  CB: [
    "OPCentreBack",
    "OPStoppingCentreBack",
    "OPCoveringCentreBack",
    "OPWideCentreBack",
    "OPStoppingWideCentreBack",
    "OPCoveringWideCentreBack",
  ],
  FB: ["OPFullBack", "OPPressingFullBack", "OPHoldingFullBack"],
  WB: ["OPWingBack", "OPPressingWingBack", "OPHoldingWingBack"],
  DM: [
    "OPDefensiveMidfielder",
    "OPDroppingDefensiveMidfielder",
    "OPPressingDefensiveMidfielder",
    "OPScreeningDefensiveMidfielder",
    "OPWideCoverDefensiveMidfielder",
  ],
  CM: [
    "OPCentralMidfielder",
    "OPPressingCentralMidfielder",
    "OPScreeningCentralMidfielder",
    "OPWideCoverCentralMidfielder",
  ],
  WM: [
    "OPWideMidfielder",
    "OPTrackingWideMidfielder",
    "OPWideOutletWideMidfielder",
  ],
  CAM: [
    "OPAttackingMidfielder",
    "OPTrackingAttackingMidfielder",
    "OPCentralOutletAttackingMidfielder",
    "OPSplittingOutletAttackingMidfielder",
  ],
  W: [
    "OPWinger",
    "OPTrackingWinger",
    "OPInsideOutletWinger",
    "OPWideOutletWinger",
  ],
  ST: [
    "OPCentreForward",
    "OPTrackingCentreForward",
    "OPCentralOutletCentreForward",
    "OPSplittingOutletCentreForward",
  ],
};

// ============================================================================
// 3. Fast Lookup Maps
// ============================================================================

export const FM27_IP_ROLE_BY_ID: Readonly<Record<Fm27IpRoleId, Fm27IpRoleSpec>> =
  Object.fromEntries(FM27_IP_ROLES.map((r) => [r.id, r])) as Record<
    Fm27IpRoleId,
    Fm27IpRoleSpec
  >;

export const FM27_IP_ROLE_BY_CODE: Readonly<
  Record<Fm27IpRoleCode, Fm27IpRoleSpec>
> = Object.fromEntries(FM27_IP_ROLES.map((r) => [r.code, r])) as Record<
  Fm27IpRoleCode,
  Fm27IpRoleSpec
>;

export const FM27_OOP_ROLE_BY_ID: Readonly<
  Record<Fm27OopRoleId, Fm27OopRoleSpec>
> = Object.fromEntries(FM27_OOP_ROLES.map((r) => [r.id, r])) as Record<
  Fm27OopRoleId,
  Fm27OopRoleSpec
>;

export function getFm27IpCodesForPosition(
  pos: EditorPositionCode
): Fm27IpRoleCode[] {
  return FM27_IP_ROLES_BY_POSITION[pos].map((id) => FM27_IP_ROLE_BY_ID[id].code);
}

// ============================================================================
// 4. Shared Normalized 47-Attribute Name -> AttrKey Matcher (VI + EN)
// ============================================================================

export const FM27_ATTR_NAME_MATCHERS: ReadonlyArray<[AttrKey, RegExp]> = [
  // Technical (14)
  ["crossing", /^(tat bong|crossing)$/i],
  ["dribbling", /^(re bong|dribbling)$/i],
  ["finishing", /^(dut diem|finishing)$/i],
  ["firstTouch", /^(buoc mot|cham buoc mot|first touch)$/i],
  ["heading", /^(danh dau|heading)$/i],
  ["longShots", /^(sut xa|long shots)$/i],
  ["marking", /^(kem nguoi|marking)$/i],
  ["passing", /^(chuyen bong|passing)$/i],
  ["tackling", /^(tac bong|xoac bong|tackling)$/i],
  ["technique", /^(ky thuat|technique)$/i],
  ["corners", /^(phat goc|corners)$/i],
  ["freeKickTaking", /^(da phat|free kick taking|free kicks)$/i],
  ["longThrows", /^(nem bien|nem bien xa|long throws)$/i],
  ["penaltyTaking", /^(da phat den|phat den|penalty taking|penalties)$/i],

  // Physical (8)
  ["acceleration", /^(tang toc|acceleration)$/i],
  ["agility", /^(linh hoat|nhanh nhen|agility)$/i],
  ["balance", /^(thang bang|balance)$/i],
  [
    "jumpingReach",
    /^(kha nang bat cao|bat cao|bat nhay|nhay|jumping reach|jumping)$/i,
  ],
  [
    "naturalFitness",
    /^(the luc tu nhien|the chat tu nhien|the trang tu nhien|natural fitness)$/i,
  ],
  ["pace", /^(toc do|pace)$/i],
  ["stamina", /^(the luc|suc ben|stamina)$/i],
  ["strength", /^(suc manh|strength)$/i],

  // Mental (14)
  ["aggression", /^(quyet liet|aggression)$/i],
  ["anticipation", /^(phan doan|doc tinh huong|anticipation)$/i],
  ["bravery", /^(dung cam|bravery)$/i],
  ["composure", /^(binh tinh|composure)$/i],
  ["concentration", /^(tap trung|concentration)$/i],
  ["decisions", /^(ra quyet dinh|quyet dinh|quyet doan|decisions)$/i],
  ["determination", /^(quyet tam|determination)$/i],
  ["flair", /^(ngau hung|dot bien|flair)$/i],
  ["leadership", /^(thu linh|lanh dao|leadership)$/i],
  ["offTheBall", /^(chay cho|di chuyen khong bong|off the ball)$/i],
  ["positioning", /^(chon vi tri|positioning)$/i],
  ["teamwork", /^(tinh than dong doi|dong doi|teamwork)$/i],
  ["vision", /^(tam nhin|vision)$/i],
  ["workRate", /^(cham chi|nang no|can cu|work rate)$/i],

  // Goalkeeping (11 unique — Passing & First Touch shared above)
  [
    "aerialReach",
    /^(tam voi tren khong|xu ly bong bong|khong chien tm|aerial reach)$/i,
  ],
  ["commandOfArea", /^(chi huy vong cam|lam chu vong cam|command of area)$/i],
  ["communication", /^(giao tiep|chi huy hang thu|communication)$/i],
  ["eccentricity", /^(do lap di|lap di|dot bien tm|eccentricity)$/i],
  ["handling", /^(bat bong|bat dinh bong|handling)$/i],
  ["kicking", /^(phat bong|phat bong chan|kicking)$/i],
  ["oneOnOnes", /^(doi mat|doi mat 1v1|1 doi 1|mot doi mot|one on ones)$/i],
  [
    "punching",
    /^(dam bong \(xu huong\)|dam bong|xu huong dam bong|punching \(tendency\)|punching tendency|punching|tendency to punch)$/i,
  ],
  ["reflexes", /^(phan xa|reflexes)$/i],
  [
    "rushingOut",
    /^(bang ra \(xu huong\)|bang ra|xu huong bang ra|rushing out \(tendency\)|rushing out tendency|rushing out)$/i,
  ],
  ["throwing", /^(nem bong|throwing)$/i],
];

export function matchNormalizedAttrName(normName: string): AttrKey | null {
  if (!normName) return null;
  for (const [key, rx] of FM27_ATTR_NAME_MATCHERS) {
    if (rx.test(normName)) return key;
  }
  return null;
}
