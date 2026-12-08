import type { FieldItem } from "../types";
import type { AttrKey } from "./tacticalFit";
import { normalizeSearch } from "./text";

// ============================================================================
// FM27 Position & Role Attribute Highlighting + Batch Delta Helpers
// ============================================================================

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

export type AttrHighlightTier = "key" | "preferable";

export interface EditorRoleProfile {
  id: string;
  code: string;
  position: EditorPositionCode;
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
  { code: "FB", shortLabel: "FB", fmLabel: "DL/DR", nameVi: "Hậu vệ cánh" },
  { code: "WB", shortLabel: "WB", fmLabel: "WBL/WBR", nameVi: "Wing-Back" },
  { code: "DM", shortLabel: "DM", fmLabel: "CDM/DM", nameVi: "Tiền vệ trụ" },
  { code: "CM", shortLabel: "CM", fmLabel: "MC", nameVi: "Tiền vệ trung tâm" },
  { code: "WM", shortLabel: "WM", fmLabel: "ML/MR", nameVi: "Tiền vệ cánh" },
  { code: "CAM", shortLabel: "CAM", fmLabel: "AMC", nameVi: "Tiền vệ công" },
  { code: "W", shortLabel: "W", fmLabel: "AML/AMR", nameVi: "Tiền đạo cánh" },
  { code: "ST", shortLabel: "ST", fmLabel: "ST", nameVi: "Tiền đạo" },
];

// Authentic FM26/FM27 Role Key & Preferable Attributes
export const EDITOR_ROLE_PROFILES: readonly EditorRoleProfile[] = [
  // ==================== GK ====================
  {
    id: "gk_overview",
    code: "GK+",
    position: "GK",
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
  {
    id: "gk_classic",
    code: "GK",
    position: "GK",
    nameVi: "Thủ môn cổ điển",
    nameEn: "Goalkeeper",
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
    id: "gk_sk",
    code: "SK",
    position: "GK",
    nameVi: "Thủ môn quét",
    nameEn: "Sweeper Keeper",
    keyAttrs: [
      "commandOfArea",
      "kicking",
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
      "firstTouch",
      "handling",
      "passing",
      "throwing",
      "decisions",
      "vision",
      "acceleration",
    ],
  },
  {
    id: "gk_bp",
    code: "BPGK",
    position: "GK",
    nameVi: "Thủ môn phát động",
    nameEn: "Ball-Playing Goalkeeper",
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
    id: "gk_nn",
    code: "NNGK",
    position: "GK",
    nameVi: "Thủ môn chơi an toàn",
    nameEn: "No-Nonsense Goalkeeper",
    keyAttrs: [
      "aerialReach",
      "commandOfArea",
      "handling",
      "reflexes",
      "concentration",
      "positioning",
      "agility",
    ],
    preferredAttrs: ["communication", "kicking", "oneOnOnes", "bravery", "decisions"],
  },

  // ==================== CB (DC) ====================
  {
    id: "cb_overview",
    code: "CB+",
    position: "CB",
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
  {
    id: "cb_cd",
    code: "CD",
    position: "CB",
    nameVi: "Trung vệ cổ điển",
    nameEn: "Central Defender",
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
  },
  {
    id: "cb_bpd",
    code: "BPD",
    position: "CB",
    nameVi: "Trung vệ phát động",
    nameEn: "Ball-Playing Defender",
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
      "aggression",
      "anticipation",
      "bravery",
      "concentration",
      "decisions",
      "vision",
      "pace",
    ],
  },
  {
    id: "cb_ncb",
    code: "NCB",
    position: "CB",
    nameVi: "Trung vệ dập / quét thuần",
    nameEn: "No-Nonsense Centre-Back",
    keyAttrs: [
      "heading",
      "marking",
      "tackling",
      "positioning",
      "jumpingReach",
      "strength",
    ],
    preferredAttrs: ["aggression", "bravery", "concentration", "pace"],
  },
  {
    id: "cb_wcb",
    code: "WCB",
    position: "CB",
    nameVi: "Trung vệ lệch cánh",
    nameEn: "Wide Centre-Back",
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
      "bravery",
      "composure",
      "concentration",
      "decisions",
      "workRate",
      "acceleration",
    ],
  },
  {
    id: "cb_lib",
    code: "LIB",
    position: "CB",
    nameVi: "Trung vệ tự do",
    nameEn: "Libero",
    keyAttrs: [
      "firstTouch",
      "heading",
      "marking",
      "passing",
      "tackling",
      "anticipation",
      "composure",
      "concentration",
      "decisions",
      "positioning",
      "teamwork",
    ],
    preferredAttrs: [
      "dribbling",
      "technique",
      "bravery",
      "vision",
      "jumpingReach",
      "pace",
      "stamina",
      "strength",
    ],
  },
  {
    id: "cb_ocb",
    code: "OCB",
    position: "CB",
    nameVi: "Trung vệ chồng biên",
    nameEn: "Overlapping Centre-Back",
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

  // ==================== FB (DL/DR) ====================
  {
    id: "fb_overview",
    code: "FB+",
    position: "FB",
    nameVi: "Tổng quan Hậu vệ cánh",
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
  {
    id: "fb_fb",
    code: "FB",
    position: "FB",
    nameVi: "Hậu vệ cánh cổ điển",
    nameEn: "Full-Back",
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
    id: "fb_wb",
    code: "WB",
    position: "FB",
    nameVi: "Hậu vệ biên công thủ",
    nameEn: "Wing-Back",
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
      "concentration",
      "decisions",
      "positioning",
      "agility",
      "balance",
    ],
  },
  {
    id: "fb_iwb",
    code: "IWB",
    position: "FB",
    nameVi: "Hậu vệ cánh bó trong",
    nameEn: "Inverted Wing-Back",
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
    id: "fb_ifb",
    code: "IFB",
    position: "FB",
    nameVi: "Hậu vệ cánh bó trung vệ",
    nameEn: "Inverted Full-Back",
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
    id: "fb_nfb",
    code: "NFB",
    position: "FB",
    nameVi: "Hậu vệ biên phòng ngự thuần",
    nameEn: "No-Nonsense Full-Back",
    keyAttrs: [
      "marking",
      "tackling",
      "concentration",
      "positioning",
      "strength",
    ],
    preferredAttrs: [
      "heading",
      "aggression",
      "anticipation",
      "bravery",
      "teamwork",
      "pace",
    ],
  },

  // ==================== WB (WBL/WBR) ====================
  {
    id: "wb_overview",
    code: "WB+",
    position: "WB",
    nameVi: "Tổng quan Wing-Back",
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
  {
    id: "wb_cwb",
    code: "CWB",
    position: "WB",
    nameVi: "Wing-Back toàn diện",
    nameEn: "Complete Wing-Back",
    keyAttrs: [
      "crossing",
      "dribbling",
      "firstTouch",
      "passing",
      "technique",
      "decisions",
      "offTheBall",
      "teamwork",
      "workRate",
      "acceleration",
      "pace",
      "stamina",
    ],
    preferredAttrs: [
      "marking",
      "tackling",
      "anticipation",
      "composure",
      "flair",
      "agility",
      "balance",
    ],
  },
  {
    id: "wb_pwb",
    code: "PWB",
    position: "WB",
    nameVi: "Wing-Back kiến thiết",
    nameEn: "Playmaking Wing-Back",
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
  {
    id: "wb_iwb",
    code: "IWB",
    position: "WB",
    nameVi: "Wing-Back bó trong",
    nameEn: "Inverted Wing-Back",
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
      "offTheBall",
      "vision",
      "acceleration",
    ],
  },

  // ==================== DM (CDM) ====================
  {
    id: "dm_overview",
    code: "DM+",
    position: "DM",
    nameVi: "Tổng quan Tiền vệ trụ",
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
  {
    id: "dm_dm",
    code: "DM",
    position: "DM",
    nameVi: "Tiền vệ trụ",
    nameEn: "Defensive Midfielder",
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
    id: "dm_dlp",
    code: "DLP",
    position: "DM",
    nameVi: "Kiến thiết lùi sâu",
    nameEn: "Deep-Lying Playmaker",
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
    id: "dm_bwm",
    code: "BWM",
    position: "DM",
    nameVi: "Máy quét",
    nameEn: "Ball-Winning Midfielder",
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
  },
  {
    id: "dm_anchor",
    code: "A",
    position: "DM",
    nameVi: "Mỏ neo",
    nameEn: "Anchor",
    keyAttrs: [
      "marking",
      "tackling",
      "anticipation",
      "concentration",
      "decisions",
      "positioning",
    ],
    preferredAttrs: ["composure", "teamwork", "strength", "passing"],
  },
  {
    id: "dm_hb",
    code: "HB",
    position: "DM",
    nameVi: "Tiền vệ lùi kẹp trung vệ",
    nameEn: "Half-Back",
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
    id: "dm_reg",
    code: "REG",
    position: "DM",
    nameVi: "Nhạc trưởng lùi sâu tự do",
    nameEn: "Regista",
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
    preferredAttrs: ["dribbling", "longShots", "anticipation", "balance"],
  },
  {
    id: "dm_sv",
    code: "SV",
    position: "DM",
    nameVi: "Tiền vệ trụ băng lên ghi bàn",
    nameEn: "Segundo Volante",
    keyAttrs: [
      "finishing",
      "firstTouch",
      "passing",
      "tackling",
      "anticipation",
      "offTheBall",
      "positioning",
      "workRate",
      "pace",
      "stamina",
    ],
    preferredAttrs: [
      "longShots",
      "marking",
      "composure",
      "concentration",
      "decisions",
      "acceleration",
      "balance",
      "strength",
    ],
  },

  // ==================== CM (MC) ====================
  {
    id: "cm_overview",
    code: "CM+",
    position: "CM",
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
  {
    id: "cm_cm",
    code: "CM",
    position: "CM",
    nameVi: "Tiền vệ trung tâm",
    nameEn: "Central Midfielder",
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
    id: "cm_bbm",
    code: "BBM",
    position: "CM",
    nameVi: "Tiền vệ con thoi",
    nameEn: "Box-to-Box Midfielder",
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
    id: "cm_mez",
    code: "MEZ",
    position: "CM",
    nameVi: "Tiền vệ hành lang trong",
    nameEn: "Mezzala",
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
  },
  {
    id: "cm_dlp",
    code: "DLP",
    position: "CM",
    nameVi: "Kiến thiết lùi sâu",
    nameEn: "Deep-Lying Playmaker",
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
    id: "cm_ap",
    code: "AP",
    position: "CM",
    nameVi: "Kiến thiết nâng cao",
    nameEn: "Advanced Playmaker",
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
    id: "cm_car",
    code: "CAR",
    position: "CM",
    nameVi: "Tiền vệ bọc lót cánh",
    nameEn: "Carrilero",
    keyAttrs: [
      "firstTouch",
      "passing",
      "tackling",
      "decisions",
      "positioning",
      "teamwork",
      "stamina",
    ],
    preferredAttrs: [
      "technique",
      "anticipation",
      "composure",
      "concentration",
      "offTheBall",
      "vision",
      "workRate",
    ],
  },
  {
    id: "cm_bbp",
    code: "BBP",
    position: "CM",
    nameVi: "Con thoi kiến thiết",
    nameEn: "Box-to-Box Playmaker",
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
  {
    id: "cm_bwm",
    code: "BWM",
    position: "CM",
    nameVi: "Máy quét",
    nameEn: "Ball-Winning Midfielder",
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
  },

  // ==================== WM (ML/MR) ====================
  {
    id: "wm_overview",
    code: "WM+",
    position: "WM",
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
  {
    id: "wm_wm",
    code: "WM",
    position: "WM",
    nameVi: "Tiền vệ cánh cân bằng",
    nameEn: "Wide Midfielder",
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
    id: "wm_w",
    code: "W",
    position: "WM",
    nameVi: "Chạy cánh cổ điển",
    nameEn: "Winger",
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
    id: "wm_iw",
    code: "IW",
    position: "WM",
    nameVi: "Tiền vệ cánh nghịch chân",
    nameEn: "Inverted Winger",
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
    id: "wm_dw",
    code: "DW",
    position: "WM",
    nameVi: "Tiền vệ cánh phòng ngự",
    nameEn: "Defensive Winger",
    keyAttrs: [
      "crossing",
      "dribbling",
      "technique",
      "offTheBall",
      "teamwork",
      "workRate",
      "stamina",
    ],
    preferredAttrs: [
      "firstTouch",
      "marking",
      "passing",
      "tackling",
      "aggression",
      "anticipation",
      "composure",
      "concentration",
      "decisions",
      "positioning",
      "acceleration",
    ],
  },
  {
    id: "wm_wp",
    code: "WP",
    position: "WM",
    nameVi: "Kiến thiết dạt biên",
    nameEn: "Wide Playmaker",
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
    preferredAttrs: ["dribbling", "offTheBall", "agility", "balance"],
  },

  // ==================== CAM (AMC) ====================
  {
    id: "cam_overview",
    code: "CAM+",
    position: "CAM",
    nameVi: "Tổng quan Tiền vệ công",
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
  {
    id: "cam_am",
    code: "AM",
    position: "CAM",
    nameVi: "Tiền vệ tấn công",
    nameEn: "Attacking Midfielder",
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
    id: "cam_ap",
    code: "AP",
    position: "CAM",
    nameVi: "Kiến thiết nâng cao",
    nameEn: "Advanced Playmaker",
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
    id: "cam_ss",
    code: "SS",
    position: "CAM",
    nameVi: "Tiền đạo ẩn",
    nameEn: "Shadow Striker",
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
  {
    id: "cam_treq",
    code: "TREQ",
    position: "CAM",
    nameVi: "Nghệ sĩ tự do",
    nameEn: "Trequartista",
    keyAttrs: [
      "dribbling",
      "firstTouch",
      "passing",
      "technique",
      "anticipation",
      "composure",
      "decisions",
      "flair",
      "offTheBall",
      "vision",
      "acceleration",
      "agility",
    ],
    preferredAttrs: ["finishing", "balance"],
  },
  {
    id: "cam_eng",
    code: "ENG",
    position: "CAM",
    nameVi: "Trạm luân chuyển số 10",
    nameEn: "Enganche",
    keyAttrs: [
      "firstTouch",
      "passing",
      "technique",
      "composure",
      "decisions",
      "flair",
      "vision",
    ],
    preferredAttrs: [
      "dribbling",
      "anticipation",
      "offTheBall",
      "teamwork",
      "agility",
    ],
  },
  {
    id: "cam_chm",
    code: "CHM",
    position: "CAM",
    nameVi: "Tiền vệ xẻ nách",
    nameEn: "Channel Midfielder",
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

  // ==================== W (AML/AMR) ====================
  {
    id: "w_overview",
    code: "W+",
    position: "W",
    nameVi: "Tổng quan Tiền đạo cánh",
    nameEn: "Winger / Inside Forward Overview",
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
  {
    id: "w_if",
    code: "IF",
    position: "W",
    nameVi: "Tiền đạo cánh bó trong",
    nameEn: "Inside Forward",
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
    id: "w_w",
    code: "W",
    position: "W",
    nameVi: "Chạy cánh cổ điển",
    nameEn: "Winger",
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
    id: "w_iw",
    code: "IW",
    position: "W",
    nameVi: "Tiền vệ cánh nghịch chân",
    nameEn: "Inverted Winger",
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
    id: "w_rmd",
    code: "RMD",
    position: "W",
    nameVi: "Kẻ đánh cắp không gian",
    nameEn: "Raumdeuter",
    keyAttrs: [
      "finishing",
      "anticipation",
      "composure",
      "concentration",
      "decisions",
      "offTheBall",
      "balance",
    ],
    preferredAttrs: [
      "firstTouch",
      "technique",
      "workRate",
      "acceleration",
      "stamina",
    ],
  },
  {
    id: "w_wtf",
    code: "WTF",
    position: "W",
    nameVi: "Tiền đạo cánh làm tường",
    nameEn: "Wide Target Forward",
    keyAttrs: [
      "heading",
      "bravery",
      "teamwork",
      "jumpingReach",
      "strength",
    ],
    preferredAttrs: [
      "crossing",
      "firstTouch",
      "anticipation",
      "offTheBall",
      "workRate",
      "balance",
      "stamina",
    ],
  },
  {
    id: "w_ap",
    code: "AP",
    position: "W",
    nameVi: "Kiến thiết dạt biên",
    nameEn: "Playmaking Winger",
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

  // ==================== ST ====================
  {
    id: "st_overview",
    code: "ST+",
    position: "ST",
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
  {
    id: "st_af",
    code: "AF",
    position: "ST",
    nameVi: "Tiền đạo mũi nhọn",
    nameEn: "Advanced / Centre Forward",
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
  },
  {
    id: "st_cf",
    code: "CF",
    position: "ST",
    nameVi: "Tiền đạo toàn diện",
    nameEn: "Complete Forward",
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
  },
  {
    id: "st_dlf",
    code: "DLF",
    position: "ST",
    nameVi: "Tiền đạo lùi sâu",
    nameEn: "Deep-Lying Forward",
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
  {
    id: "st_pf",
    code: "PF",
    position: "ST",
    nameVi: "Tiền đạo pressing",
    nameEn: "Pressing Forward",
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
  },
  {
    id: "st_poacher",
    code: "P",
    position: "ST",
    nameVi: "Săn bàn vòng cấm",
    nameEn: "Poacher",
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
    id: "st_tf",
    code: "TF",
    position: "ST",
    nameVi: "Tiền đạo mục tiêu",
    nameEn: "Target Forward",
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
    id: "st_f9",
    code: "F9",
    position: "ST",
    nameVi: "Số 9 ảo",
    nameEn: "False Nine",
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
    id: "st_chf",
    code: "CHF",
    position: "ST",
    nameVi: "Tiền đạo xẻ nách",
    nameEn: "Channel Forward",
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
];

const ROLES_BY_POSITION_MAP: Record<EditorPositionCode, EditorRoleProfile[]> = {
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
  ROLES_BY_POSITION_MAP[profile.position].push(profile);
  ROLE_BY_ID_MAP.set(profile.id, profile);
}

export function getRolesForPosition(pos: EditorPositionCode): readonly EditorRoleProfile[] {
  return ROLES_BY_POSITION_MAP[pos] ?? [];
}

export function getRoleProfileById(roleId: string | null | undefined): EditorRoleProfile | null {
  if (!roleId) return null;
  return ROLE_BY_ID_MAP.get(roleId) ?? null;
}

// ============================================================================
// Exact Live FM27 Vietnamese & English Attribute Name -> AttrKey Matcher
// Verified against all 47 live FM27 fields (Outfield 36 + Goalkeeper 11)
// ============================================================================

const EXCLUDE_ATTR_PATH_RX =
  /(vi tri|position|chi so an|hidden|vai tro|staff role|xu huong|tendenc|huan luyen|coaching|kien thuc|knowledge|y te|medical|tuyen trach|scouting)/i;

const ATTR_MATCHERS: ReadonlyArray<[AttrKey, RegExp]> = [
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
  ["jumpingReach", /^(kha nang bat cao|bat cao|bat nhay|nhay|jumping reach|jumping)$/i],
  ["naturalFitness", /^(the luc tu nhien|the chat tu nhien|natural fitness)$/i],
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
  ["aerialReach", /^(tam voi tren khong|xu ly bong bong|khong chien tm|aerial reach)$/i],
  ["commandOfArea", /^(chi huy vong cam|lam chu vong cam|command of area)$/i],
  ["communication", /^(giao tiep|chi huy hang thu|communication)$/i],
  ["eccentricity", /^(do lap di|dot bien tm|eccentricity)$/i],
  ["handling", /^(bat bong|bat dinh bong|handling)$/i],
  ["kicking", /^(phat bong|phat bong chan|kicking)$/i],
  ["oneOnOnes", /^(doi mat|doi mat 1v1|1 doi 1|mot doi mot|one on ones)$/i],
  ["punching", /^(dam bong \(xu huong\)|dam bong|xu huong dam bong|punching \(tendency\)|punching|tendency to punch)$/i],
  ["reflexes", /^(phan xa|reflexes)$/i],
  ["rushingOut", /^(bang ra \(xu huong\)|bang ra|xu huong bang ra|rushing out \(tendency\)|rushing out|rushing out tendency)$/i],
  ["throwing", /^(nem bong|throwing)$/i],
];

export function matchFieldToAttrKey(field: FieldItem): AttrKey | null {
  if (field.kind !== "number" && field.semanticType !== "attr20") return null;
  const normPath = normalizeSearch(field.path ?? "");
  if (EXCLUDE_ATTR_PATH_RX.test(normPath)) return null;
  const normName = normalizeSearch(field.name ?? "");
  if (!normName) return null;

  for (const [key, rx] of ATTR_MATCHERS) {
    if (rx.test(normName)) return key;
  }
  return null;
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
  ["CB", /^(hau ve trung tam|trung ve|defender \(centre\)|defender centre|central defender|dc|cb)$/i],
  ["FB", /^(hau ve trai|hau ve phai|defender \(left\)|defender \(right\)|defender left|defender right|full back|dl|dr|lb|rb)$/i],
  ["WB", /^(hau ve canh trai|hau ve canh phai|wing back \(left\)|wing back \(right\)|wing back left|wing back right|wbl|wbr|wb)$/i],
  ["DM", /^(dm|cdm|tien ve phong ngu|tien ve tru|defensive midfielder)$/i],
  ["CM", /^(tien ve trung tam|midfielder \(centre\)|midfielder centre|central midfielder|mc|cm)$/i],
  ["WM", /^(tien ve trai|tien ve phai|midfielder \(left\)|midfielder \(right\)|midfielder left|midfielder right|ml|mr|lm|rm)$/i],
  ["CAM", /^(tien ve tan cong trung tam|tien ve cong|attacking midfielder \(centre\)|attacking midfielder centre|attacking midfielder|amc|cam)$/i],
  ["W", /^(tien ve tan cong trai|tien ve tan cong phai|attacking midfielder \(left\)|attacking midfielder \(right\)|attacking midfielder left|attacking midfielder right|aml|amr|lw|rw)$/i],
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
    if (!normName || /^(chan trai|chan phai|left foot|right foot)$/i.test(normName)) continue;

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

  const keyAvg = matchedKey > 0 ? Math.round((keySum / matchedKey) * 10) / 10 : 0;
  const prefAvg = matchedPref > 0 ? Math.round((prefSum / matchedPref) * 10) / 10 : 0;

  const weightedSum = keySum * 1.5 + prefSum * 1.0;
  const weightedDenom = matchedKey * 1.5 + matchedPref * 1.0;
  const score =
    weightedDenom > 0
      ? Math.round(((weightedSum / weightedDenom) / 20) * 100)
      : 0;

  return { score, keyAvg, prefAvg, matchedKey, matchedPref };
}

/**
 * Pick the best role profile inside a position for the current player's attributes.
 * Falls back to the position's overview profile when attribute data is incomplete.
 */
export function pickBestRoleForPosition(
  pos: EditorPositionCode,
  fields: FieldItem[],
  getValue: (f: FieldItem) => string
): EditorRoleProfile {
  const roles = getRolesForPosition(pos);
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
 * Rank all roles within a position by live suitability score (specific roles sorted highest->lowest,
 * with the #1 specific role flagged as `isBestMatch`, and the Overview profile cleanly separated at the end).
 */
export function rankRolesForPosition(
  pos: EditorPositionCode,
  fields: FieldItem[],
  getValue: (f: FieldItem) => string
): RankedRoleOption[] {
  const roles = getRolesForPosition(pos);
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
 * Map a Hero Card Top Role label (from fieldMeta.estimateAttributeLoad) to our exact EditorRoleProfile.
 */
const HERO_ROLE_NAME_MAP: ReadonlyArray<[RegExp, string]> = [
  [/sweeper keeper/i, "gk_sk"],
  [/shot stopper|goalkeeper/i, "gk_classic"],
  [/ball[- ]playing gk/i, "gk_bp"],
  [/advanced forward/i, "st_af"],
  [/complete forward/i, "st_cf"],
  [/inside forward/i, "w_if"],
  [/^winger$/i, "w_w"],
  [/attacking playmaker/i, "cam_ap"],
  [/deep[- ]lying playmaker/i, "dm_dlp"],
  [/box[- ]to[- ]box/i, "cm_bbm"],
  [/ball[- ]winning/i, "dm_bwm"],
  [/wing[- ]back/i, "wb_overview"],
  [/ball[- ]playing defender/i, "cb_bpd"],
  [/central defender/i, "cb_cd"],
];

export function findRoleProfileForHeroLabel(label: string): EditorRoleProfile | null {
  const trimmed = (label ?? "").trim();
  if (!trimmed) return null;
  for (const [rx, id] of HERO_ROLE_NAME_MAP) {
    if (rx.test(trimmed)) return getRoleProfileById(id);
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
