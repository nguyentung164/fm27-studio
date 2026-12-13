import type { TraitId, TraitRoleGroup } from "./traitSuggestions";

// ============================================================================
// FM27 in-possession role catalog for role-based trait (PPM) suggestions.
// Role IDs are checked against the installed RolesData asset.
// ============================================================================

export type TraitRoleId =
  | "Goalkeeper" | "BallPlayingGoalkeeper" | "NoNonsenseGoalkeeper"
  | "CentreBack" | "AdvancedCentreBack" | "BallPlayingCentreBack" | "NoNonsenseCentreBack"
  | "WideCentreBack" | "OverlappingCentreBack"
  | "FullBack" | "WingBack" | "AdvancedWingBack" | "InsideWingBack"
  | "InsideFullBack" | "PlaymakingWingBack"
  | "DefensiveMidfielder" | "DeepLyingPlaymaker" | "HalfBack"
  | "CentralMidfielder" | "MidfieldPlaymaker" | "BoxToBoxMidfielder" | "BoxToBoxPlaymaker"
  | "ChannelMidfielder" | "WideCentralMidfielder"
  | "WideMidfielder" | "Winger" | "InsideWinger" | "PlaymakingWinger"
  | "AttackingMidfielder" | "AdvancedPlaymaker" | "FreeRole" | "SecondStriker"
  | "InsideForward" | "WideForward"
  | "CentreForward" | "TargetForward" | "Poacher" | "ChannelForward"
  | "FalseNine" | "DeepLyingForward";

/** Attribute keys as used by RAM_PLAYER_FIELD_TEMPLATES (gk_* for goalkeeping). */
export type RoleAttrKey =
  | "crossing" | "dribbling" | "finishing" | "first_touch" | "heading" | "long_shots" | "marking"
  | "passing" | "tackling" | "technique"
  | "aggression" | "anticipation" | "bravery" | "composure" | "concentration" | "decisions"
  | "determination" | "flair" | "leadership" | "off_the_ball" | "positioning" | "teamwork" | "vision"
  | "work_rate"
  | "acceleration" | "agility" | "balance" | "jumping_reach" | "pace" | "stamina" | "strength"
  | "gk_aerial_reach" | "gk_command_of_area" | "gk_communication" | "gk_first_touch" | "gk_handling"
  | "gk_kicking" | "gk_one_on_ones" | "gk_passing" | "gk_reflexes" | "gk_rushing_out" | "gk_throwing";

/**
 * How a wide role uses the flank:
 * - traditional: stays wide on the natural side (dribbles down that flank)
 * - inverted: cuts inside onto the stronger foot
 * - auto: decided from the stronger foot (legacy group behaviour)
 */
export type RoleWidePlay = "traditional" | "inverted" | "auto";

export interface TraitRoleDef {
  id: TraitRoleId;
  /** English name as FM shows it. */
  name: string;
  nameVi: string;
  /** Position groups offering this role (derived from ROLES_BY_GROUP). */
  groups: TraitRoleGroup[];
  /** Traits worth having, most important first. */
  recommend: readonly TraitId[];
  avoid: readonly TraitId[];
  /** Key attributes (weight 2) for fit scoring. */
  key: readonly RoleAttrKey[];
  /** Useful attributes (weight 1). */
  pref: readonly RoleAttrKey[];
  wide?: RoleWidePlay;
}

type RoleSeed = Omit<TraitRoleDef, "groups">;

const DEF_AVOID: readonly TraitId[] = ["divesIntoTackles", "playsOutOfTrouble", "dwellsOnBall", "triesTricks", "showboats", "arguesWithOfficials"];

const SEEDS: readonly RoleSeed[] = [
  // ---------------------------------------------------------------- GK
  {
    id: "Goalkeeper", name: "Goalkeeper", nameVi: "Thủ môn",
    recommend: ["gkLongThrows", "playsShortSimple", "playsWithFeet", "staysBack"],
    avoid: ["playsOutOfTrouble", "dwellsOnBall", "showboats", "arguesWithOfficials", "windsUpOpponents", "runsWithBallOften"],
    key: ["gk_reflexes", "gk_handling", "gk_aerial_reach", "gk_command_of_area", "positioning", "concentration"],
    pref: ["gk_communication", "gk_kicking", "gk_one_on_ones", "agility", "decisions", "anticipation"],
  },
  {
    id: "BallPlayingGoalkeeper", name: "Ball-Playing Goalkeeper", nameVi: "Thủ môn phát động",
    recommend: ["playsWithFeet", "playsShortSimple", "gkLongThrows", "movesBallToWings", "staysBack"],
    avoid: ["playsOutOfTrouble", "dwellsOnBall", "showboats", "triesLongPasses", "arguesWithOfficials", "windsUpOpponents"],
    key: ["gk_passing", "gk_first_touch", "gk_kicking", "composure", "decisions", "vision"],
    pref: ["gk_reflexes", "gk_handling", "gk_throwing", "gk_rushing_out", "anticipation", "concentration"],
  },
  {
    id: "NoNonsenseGoalkeeper", name: "No-Nonsense Goalkeeper", nameVi: "Thủ môn an toàn",
    recommend: ["triesLongPasses", "gkLongThrows", "staysBack", "movesBallToWings"],
    avoid: ["playsOutOfTrouble", "dwellsOnBall", "playsShortSimple", "showboats", "playsWithFeet", "arguesWithOfficials"],
    key: ["gk_reflexes", "gk_handling", "gk_aerial_reach", "gk_command_of_area", "bravery", "concentration"],
    pref: ["gk_kicking", "gk_communication", "positioning", "jumping_reach", "strength"],
  },

  // ---------------------------------------------------------------- CB
  {
    id: "CentreBack", name: "Centre-Back", nameVi: "Trung vệ",
    recommend: ["staysBack", "marksTightly", "staysOnFeet", "playsShortSimple", "bringsBallOutFromBack"],
    avoid: [...DEF_AVOID, "runsWithBallOften"],
    key: ["marking", "tackling", "heading", "positioning", "jumping_reach", "strength"],
    pref: ["anticipation", "concentration", "composure", "decisions", "bravery", "pace"],
  },
  {
    id: "AdvancedCentreBack", name: "Advanced Centre-Back", nameVi: "Trung vệ dâng cao",
    recommend: ["bringsBallOutFromBack", "triesLongPasses", "staysOnFeet", "dictatesTempo", "marksTightly", "playsOneTwos"],
    avoid: ["staysBack", "divesIntoTackles", "dwellsOnBall", "triesTricks", "runsWithBallRarely", "playsOutOfTrouble"],
    key: ["passing", "first_touch", "composure", "decisions", "tackling", "vision"],
    pref: ["dribbling", "technique", "marking", "positioning", "anticipation", "pace"],
  },
  {
    id: "BallPlayingCentreBack", name: "Ball-Playing Centre-Back", nameVi: "Trung vệ phát động",
    recommend: ["triesLongPasses", "bringsBallOutFromBack", "staysOnFeet", "marksTightly", "movesBallToWings", "staysBack"],
    avoid: ["divesIntoTackles", "dwellsOnBall", "playsOutOfTrouble", "triesTricks", "showboats", "playsShortSimple"],
    key: ["passing", "composure", "marking", "tackling", "heading", "positioning"],
    pref: ["vision", "first_touch", "technique", "decisions", "jumping_reach", "strength"],
  },
  {
    id: "NoNonsenseCentreBack", name: "No-Nonsense Centre-Back", nameVi: "Trung vệ thực dụng",
    recommend: ["staysBack", "marksTightly", "staysOnFeet", "runsWithBallRarely", "playsShortSimple"],
    avoid: ["bringsBallOutFromBack", "runsWithBallOften", ...DEF_AVOID],
    key: ["marking", "tackling", "heading", "strength", "jumping_reach", "positioning"],
    pref: ["bravery", "aggression", "concentration", "anticipation"],
  },
  {
    id: "WideCentreBack", name: "Wide Centre-Back", nameVi: "Trung vệ lệch biên",
    recommend: ["staysOnFeet", "marksTightly", "bringsBallOutFromBack", "movesBallToWings", "crossesEarly"],
    avoid: ["divesIntoTackles", "dwellsOnBall", "playsOutOfTrouble", "triesTricks", "showboats"],
    key: ["marking", "tackling", "positioning", "pace", "stamina", "strength"],
    pref: ["passing", "crossing", "dribbling", "anticipation", "work_rate", "heading"],
  },
  {
    id: "OverlappingCentreBack", name: "Overlapping Centre-Back", nameVi: "Trung vệ chồng biên",
    recommend: ["getsForward", "crossesEarly", "runsWithBallOften", "staysOnFeet", "playsOneTwos", "bringsBallOutFromBack"],
    avoid: ["staysBack", "divesIntoTackles", "runsWithBallRarely", "dwellsOnBall", "playsOutOfTrouble"],
    key: ["crossing", "dribbling", "tackling", "marking", "off_the_ball", "pace", "stamina"],
    pref: ["passing", "work_rate", "acceleration", "heading", "positioning"],
    wide: "traditional",
  },

  // ---------------------------------------------------------------- FB / WB
  {
    id: "FullBack", name: "Full-Back", nameVi: "Hậu vệ biên",
    recommend: ["staysOnFeet", "marksTightly", "getsForward", "crossesEarly", "playsOneTwos", "longFlatThrows"],
    avoid: ["divesIntoTackles", "dwellsOnBall", "playsOutOfTrouble", "triesTricks", "avoidsWeakFoot"],
    key: ["marking", "tackling", "positioning", "concentration", "anticipation", "teamwork"],
    pref: ["crossing", "passing", "pace", "stamina", "work_rate", "decisions"],
    wide: "traditional",
  },
  {
    id: "WingBack", name: "Wing-Back", nameVi: "Hậu vệ cánh",
    recommend: ["getsForward", "crossesEarly", "runsWithBallOften", "playsOneTwos", "staysOnFeet", "knocksBallPast"],
    avoid: ["staysBack", "divesIntoTackles", "runsWithBallRarely", "dwellsOnBall", "avoidsWeakFoot"],
    key: ["crossing", "dribbling", "tackling", "off_the_ball", "work_rate", "stamina", "pace"],
    pref: ["marking", "passing", "acceleration", "teamwork", "positioning", "first_touch"],
    wide: "traditional",
  },
  {
    id: "AdvancedWingBack", name: "Advanced Wing-Back", nameVi: "Hậu vệ cánh tấn công",
    recommend: ["getsForward", "hugsLine", "crossesEarly", "runsWithBallOften", "knocksBallPast", "playsOneTwos", "triesTricks"],
    avoid: ["staysBack", "runsWithBallRarely", "dwellsOnBall", "avoidsWeakFoot", "divesIntoTackles"],
    key: ["crossing", "dribbling", "off_the_ball", "pace", "acceleration", "stamina", "work_rate"],
    pref: ["technique", "first_touch", "flair", "agility", "tackling", "teamwork"],
    wide: "traditional",
  },
  {
    id: "InsideWingBack", name: "Inside Wing-Back", nameVi: "Hậu vệ cánh bó vào trong",
    recommend: ["playsShortSimple", "dictatesTempo", "getsForward", "playsOneTwos", "staysOnFeet", "likesBallToFeet"],
    avoid: ["hugsLine", "divesIntoTackles", "dwellsOnBall", "avoidsWeakFoot", "playsOutOfTrouble"],
    key: ["passing", "first_touch", "decisions", "composure", "tackling", "teamwork"],
    pref: ["technique", "vision", "positioning", "work_rate", "stamina", "anticipation"],
  },
  {
    id: "InsideFullBack", name: "Inside Full-Back", nameVi: "Hậu vệ biên bó trung vệ",
    recommend: ["staysBack", "marksTightly", "staysOnFeet", "playsShortSimple", "bringsBallOutFromBack"],
    avoid: ["getsForward", "runsWithBallOften", "hugsLine", "divesIntoTackles", "dwellsOnBall", "triesTricks"],
    key: ["marking", "tackling", "positioning", "heading", "strength", "concentration"],
    pref: ["passing", "composure", "jumping_reach", "anticipation", "decisions"],
  },
  {
    id: "PlaymakingWingBack", name: "Playmaking Wing-Back", nameVi: "Hậu vệ cánh kiến thiết",
    recommend: ["triesKillerBalls", "getsForward", "playsOneTwos", "triesLongPasses", "crossesEarly", "movesBallToWings"],
    avoid: ["staysBack", "stopsPlayingThroughBalls", "dwellsOnBall", "avoidsWeakFoot", "divesIntoTackles"],
    key: ["passing", "vision", "first_touch", "technique", "decisions", "teamwork"],
    pref: ["crossing", "composure", "stamina", "work_rate", "off_the_ball", "tackling"],
  },

  // ---------------------------------------------------------------- DM
  {
    id: "DefensiveMidfielder", name: "Defensive Midfielder", nameVi: "Tiền vệ phòng ngự",
    recommend: ["staysBack", "playsShortSimple", "staysOnFeet", "marksTightly", "dictatesTempo"],
    avoid: ["divesIntoTackles", "getsForward", "runsWithBallOften", "dwellsOnBall", "triesTricks", "showboats"],
    key: ["tackling", "positioning", "anticipation", "concentration", "teamwork"],
    pref: ["marking", "passing", "decisions", "composure", "work_rate", "strength"],
  },
  {
    id: "DeepLyingPlaymaker", name: "Deep-Lying Playmaker", nameVi: "Kiến thiết lùi sâu",
    recommend: ["dictatesTempo", "triesLongPasses", "triesKillerBalls", "movesBallToWings", "staysOnFeet", "likesBallToFeet"],
    avoid: ["dwellsOnBall", "stopsPlayingThroughBalls", "divesIntoTackles", "runsWithBallOften", "triesTricks"],
    key: ["passing", "vision", "first_touch", "technique", "composure", "decisions"],
    pref: ["teamwork", "positioning", "anticipation", "balance", "tackling"],
  },
  {
    id: "HalfBack", name: "Half-Back", nameVi: "Tiền vệ lùi kẹp trung vệ",
    recommend: ["staysBack", "playsShortSimple", "staysOnFeet", "marksTightly", "bringsBallOutFromBack", "dictatesTempo"],
    avoid: ["getsForward", "runsWithBallOften", "divesIntoTackles", "dwellsOnBall", "triesTricks", "playsOutOfTrouble"],
    key: ["marking", "tackling", "positioning", "composure", "decisions", "concentration"],
    pref: ["passing", "first_touch", "anticipation", "teamwork", "strength", "jumping_reach"],
  },

  // ---------------------------------------------------------------- CM
  {
    id: "CentralMidfielder", name: "Central Midfielder", nameVi: "Tiền vệ trung tâm",
    recommend: ["playsOneTwos", "arrivesLateInBox", "staysOnFeet", "triesKillerBalls", "shootsFromDistance", "movesBallToWings"],
    avoid: ["dwellsOnBall", "divesIntoTackles", "stopsPlayingThroughBalls", "avoidsWeakFoot", "arguesWithOfficials"],
    key: ["passing", "first_touch", "decisions", "teamwork", "tackling"],
    pref: ["technique", "vision", "work_rate", "stamina", "anticipation", "composure"],
  },
  {
    id: "MidfieldPlaymaker", name: "Midfield Playmaker", nameVi: "Tiền vệ kiến thiết",
    recommend: ["dictatesTempo", "triesKillerBalls", "playsOneTwos", "likesBallToFeet", "movesBallToWings", "triesLongPasses"],
    avoid: ["stopsPlayingThroughBalls", "dwellsOnBall", "divesIntoTackles", "avoidsWeakFoot", "arguesWithOfficials"],
    key: ["passing", "vision", "first_touch", "technique", "decisions", "composure"],
    pref: ["teamwork", "off_the_ball", "flair", "anticipation", "balance"],
  },
  {
    id: "BoxToBoxMidfielder", name: "Box-To-Box Midfielder", nameVi: "Tiền vệ con thoi",
    recommend: ["arrivesLateInBox", "getsForward", "shootsFromDistance", "runsWithBallOften", "staysOnFeet", "playsOneTwos"],
    avoid: ["staysBack", "runsWithBallRarely", "dwellsOnBall", "refrainsFromLongShots", "divesIntoTackles"],
    key: ["stamina", "work_rate", "passing", "tackling", "off_the_ball", "teamwork"],
    pref: ["long_shots", "finishing", "first_touch", "decisions", "strength", "pace"],
  },
  {
    id: "BoxToBoxPlaymaker", name: "Box-To-Box Playmaker", nameVi: "Con thoi kiến thiết",
    recommend: ["triesKillerBalls", "arrivesLateInBox", "dictatesTempo", "playsOneTwos", "getsForward", "runsWithBallOften"],
    avoid: ["staysBack", "stopsPlayingThroughBalls", "dwellsOnBall", "runsWithBallRarely", "divesIntoTackles"],
    key: ["passing", "vision", "first_touch", "technique", "stamina", "work_rate", "decisions"],
    pref: ["off_the_ball", "composure", "teamwork", "tackling", "dribbling"],
  },
  {
    id: "ChannelMidfielder", name: "Channel Midfielder", nameVi: "Tiền vệ xẻ nách",
    recommend: ["movesIntoChannels", "runsWithBallOften", "arrivesLateInBox", "knocksBallPast", "playsOneTwos", "triesKillerBalls"],
    avoid: ["staysBack", "runsWithBallRarely", "dwellsOnBall", "comesDeep", "playsShortSimple"],
    key: ["dribbling", "off_the_ball", "first_touch", "acceleration", "anticipation", "stamina"],
    pref: ["passing", "technique", "finishing", "pace", "work_rate", "agility"],
  },
  {
    id: "WideCentralMidfielder", name: "Wide Central Midfielder", nameVi: "Tiền vệ trung tâm dạt biên",
    recommend: ["playsOneTwos", "movesBallToWings", "crossesEarly", "getsForward", "staysOnFeet", "triesLongPasses"],
    avoid: ["dwellsOnBall", "divesIntoTackles", "avoidsWeakFoot", "runsWithBallRarely", "playsOutOfTrouble"],
    key: ["passing", "work_rate", "stamina", "teamwork", "decisions", "crossing"],
    pref: ["tackling", "first_touch", "positioning", "off_the_ball", "vision"],
  },

  // ---------------------------------------------------------------- Wide (WM / W)
  {
    id: "WideMidfielder", name: "Wide Midfielder", nameVi: "Tiền vệ cánh",
    recommend: ["crossesEarly", "playsOneTwos", "getsForward", "staysOnFeet", "movesBallToWings", "longFlatThrows"],
    avoid: ["staysBack", "dwellsOnBall", "avoidsWeakFoot", "runsWithBallRarely", "divesIntoTackles"],
    key: ["passing", "crossing", "work_rate", "stamina", "teamwork", "decisions"],
    pref: ["tackling", "first_touch", "technique", "off_the_ball", "positioning"],
    wide: "auto",
  },
  {
    id: "Winger", name: "Winger", nameVi: "Chạy cánh",
    recommend: ["hugsLine", "crossesEarly", "knocksBallPast", "runsWithBallOften", "triesTricks", "playsOneTwos"],
    avoid: ["staysBack", "runsWithBallRarely", "dwellsOnBall", "avoidsWeakFoot", "cutsInsideBothWings"],
    key: ["crossing", "dribbling", "pace", "acceleration", "agility", "technique"],
    pref: ["first_touch", "flair", "off_the_ball", "balance", "stamina", "passing"],
    wide: "traditional",
  },
  {
    id: "InsideWinger", name: "Inside Winger", nameVi: "Tiền vệ cánh bó vào trong",
    recommend: ["triesKillerBalls", "playsOneTwos", "curlsBall", "runsWithBallOften", "likesBallToFeet", "shootsFromDistance"],
    avoid: ["hugsLine", "runsWithBallRarely", "dwellsOnBall", "stopsPlayingThroughBalls", "avoidsWeakFoot"],
    key: ["dribbling", "passing", "technique", "vision", "acceleration", "agility"],
    pref: ["first_touch", "flair", "long_shots", "composure", "decisions", "crossing"],
    wide: "inverted",
  },
  {
    id: "PlaymakingWinger", name: "Playmaking Winger", nameVi: "Tiền vệ cánh kiến thiết",
    recommend: ["triesKillerBalls", "likesBallToFeet", "playsOneTwos", "curlsBall", "movesBallToWings", "dictatesTempo"],
    avoid: ["hugsLine", "stopsPlayingThroughBalls", "dwellsOnBall", "avoidsWeakFoot", "playsShortSimple"],
    key: ["passing", "vision", "first_touch", "technique", "decisions", "composure"],
    pref: ["flair", "dribbling", "teamwork", "off_the_ball", "agility"],
    wide: "inverted",
  },
  {
    id: "InsideForward", name: "Inside Forward", nameVi: "Tiền đạo cánh bó vào trong",
    recommend: ["getsIntoBox", "placesShots", "curlsBall", "knocksBallPast", "runsWithBallOften", "beatsOffsideTrap"],
    avoid: ["hugsLine", "staysBack", "runsWithBallRarely", "dwellsOnBall", "looksForPass", "avoidsWeakFoot"],
    key: ["finishing", "dribbling", "off_the_ball", "acceleration", "pace", "first_touch"],
    pref: ["technique", "composure", "anticipation", "agility", "long_shots", "flair"],
    wide: "inverted",
  },
  {
    id: "WideForward", name: "Wide Forward", nameVi: "Tiền đạo dạt biên",
    recommend: ["getsIntoBox", "movesIntoChannels", "beatsOffsideTrap", "knocksBallPast", "placesShots", "runsWithBallOften"],
    avoid: ["staysBack", "comesDeep", "dwellsOnBall", "runsWithBallRarely", "looksForPass"],
    key: ["finishing", "off_the_ball", "pace", "acceleration", "anticipation", "dribbling"],
    pref: ["first_touch", "composure", "crossing", "stamina", "work_rate"],
    wide: "auto",
  },

  // ---------------------------------------------------------------- AM
  {
    id: "AttackingMidfielder", name: "Attacking Midfielder", nameVi: "Tiền vệ tấn công",
    recommend: ["arrivesLateInBox", "shootsFromDistance", "triesKillerBalls", "playsOneTwos", "curlsBall", "movesIntoChannels"],
    avoid: ["staysBack", "stopsPlayingThroughBalls", "dwellsOnBall", "refrainsFromLongShots", "avoidsWeakFoot"],
    key: ["first_touch", "passing", "long_shots", "off_the_ball", "technique", "anticipation"],
    pref: ["finishing", "dribbling", "decisions", "flair", "composure", "vision"],
  },
  {
    id: "AdvancedPlaymaker", name: "Advanced Playmaker", nameVi: "Kiến thiết dâng cao",
    recommend: ["triesKillerBalls", "likesBallToFeet", "playsOneTwos", "dictatesTempo", "curlsBall", "triesLongPasses"],
    avoid: ["stopsPlayingThroughBalls", "dwellsOnBall", "playsShortSimple", "staysBack", "avoidsWeakFoot"],
    key: ["passing", "vision", "first_touch", "technique", "decisions", "composure", "flair"],
    pref: ["off_the_ball", "teamwork", "dribbling", "agility", "anticipation"],
  },
  {
    id: "FreeRole", name: "Free Role", nameVi: "Vai trò tự do",
    recommend: ["runsWithBallOften", "triesKillerBalls", "triesTricks", "playsOneTwos", "shootsFromDistance", "knocksBallPast"],
    avoid: ["staysBack", "runsWithBallRarely", "stopsPlayingThroughBalls", "playsShortSimple", "avoidsWeakFoot"],
    key: ["dribbling", "flair", "technique", "first_touch", "vision", "passing"],
    pref: ["off_the_ball", "composure", "decisions", "agility", "acceleration", "finishing"],
  },
  {
    id: "SecondStriker", name: "Second Striker", nameVi: "Hộ công",
    recommend: ["arrivesLateInBox", "beatsOffsideTrap", "placesShots", "firstTimeShots", "playsOneTwos", "movesIntoChannels"],
    avoid: ["staysBack", "comesDeep", "dwellsOnBall", "looksForPass", "avoidsWeakFoot"],
    key: ["finishing", "off_the_ball", "anticipation", "composure", "first_touch", "acceleration"],
    pref: ["dribbling", "passing", "technique", "work_rate", "pace", "agility"],
  },

  // ---------------------------------------------------------------- ST
  {
    id: "CentreForward", name: "Centre Forward", nameVi: "Trung phong",
    recommend: ["placesShots", "movesIntoChannels", "beatsOffsideTrap", "firstTimeShots", "roundsKeeper", "playsOneTwos"],
    avoid: ["staysBack", "dwellsOnBall", "avoidsWeakFoot", "looksForPass", "arguesWithOfficials"],
    key: ["finishing", "off_the_ball", "composure", "first_touch", "anticipation"],
    pref: ["dribbling", "heading", "technique", "acceleration", "strength", "decisions"],
  },
  {
    id: "TargetForward", name: "Target Forward", nameVi: "Tiền đạo mục tiêu",
    recommend: ["playsWithBackToGoal", "penaltyBoxPlayer", "shootsWithPower", "firstTimeShots", "playsOneTwos"],
    avoid: ["runsWithBallOften", "triesTricks", "dwellsOnBall", "showboats", "knocksBallPast", "avoidsWeakFoot"],
    key: ["heading", "strength", "jumping_reach", "bravery", "balance"],
    pref: ["finishing", "first_touch", "teamwork", "aggression", "composure", "off_the_ball"],
  },
  {
    id: "Poacher", name: "Poacher", nameVi: "Sát thủ vòng cấm",
    recommend: ["beatsOffsideTrap", "penaltyBoxPlayer", "placesShots", "firstTimeShots", "roundsKeeper", "refrainsFromLongShots", "chipsKeeper"],
    avoid: ["comesDeep", "staysBack", "shootsFromDistance", "dwellsOnBall", "looksForPass", "avoidsWeakFoot"],
    key: ["finishing", "off_the_ball", "anticipation", "composure"],
    pref: ["first_touch", "acceleration", "decisions", "technique"],
  },
  {
    id: "ChannelForward", name: "Channel Forward", nameVi: "Tiền đạo xẻ nách",
    recommend: ["movesIntoChannels", "beatsOffsideTrap", "knocksBallPast", "runsWithBallOften", "placesShots", "roundsKeeper"],
    avoid: ["comesDeep", "staysBack", "dwellsOnBall", "runsWithBallRarely", "playsWithBackToGoal"],
    key: ["pace", "acceleration", "off_the_ball", "dribbling", "finishing", "stamina"],
    pref: ["first_touch", "anticipation", "work_rate", "composure", "agility"],
  },
  {
    id: "FalseNine", name: "False Nine", nameVi: "Số 9 ảo",
    recommend: ["comesDeep", "triesKillerBalls", "playsOneTwos", "likesBallToFeet", "looksForPass", "dictatesTempo"],
    avoid: ["beatsOffsideTrap", "penaltyBoxPlayer", "stopsPlayingThroughBalls", "dwellsOnBall", "avoidsWeakFoot"],
    key: ["passing", "vision", "first_touch", "technique", "dribbling", "decisions"],
    pref: ["composure", "off_the_ball", "flair", "agility", "finishing"],
  },
  {
    id: "DeepLyingForward", name: "Deep-Lying Forward", nameVi: "Tiền đạo lùi sâu",
    recommend: ["comesDeep", "playsWithBackToGoal", "playsOneTwos", "triesKillerBalls", "likesBallToFeet", "placesShots"],
    avoid: ["beatsOffsideTrap", "runsWithBallOften", "dwellsOnBall", "stopsPlayingThroughBalls", "avoidsWeakFoot"],
    key: ["first_touch", "passing", "technique", "composure", "decisions", "strength"],
    pref: ["teamwork", "vision", "finishing", "off_the_ball", "balance"],
  },
];

/**
 * Which roles each position group offers, in display order (the first one is the
 * default when attributes are unknown). Eligibility source: FM27 27.1.1 role
 * positions at https://fm27database.wiki/roles/.
 */
export const ROLES_BY_GROUP: Readonly<Record<TraitRoleGroup, readonly TraitRoleId[]>> = {
  GK: ["Goalkeeper", "BallPlayingGoalkeeper", "NoNonsenseGoalkeeper"],
  CB: ["CentreBack", "BallPlayingCentreBack", "NoNonsenseCentreBack", "AdvancedCentreBack", "WideCentreBack", "OverlappingCentreBack"],
  FB: ["FullBack", "WingBack", "InsideFullBack", "InsideWingBack", "PlaymakingWingBack"],
  WB: ["WingBack", "AdvancedWingBack", "InsideWingBack", "PlaymakingWingBack"],
  DM: ["DefensiveMidfielder", "DeepLyingPlaymaker", "HalfBack", "BoxToBoxMidfielder", "BoxToBoxPlaymaker"],
  CM: [
    "CentralMidfielder", "MidfieldPlaymaker", "AttackingMidfielder", "AdvancedPlaymaker", "ChannelMidfielder", "WideCentralMidfielder",
  ],
  WM: ["WideMidfielder", "Winger", "InsideWinger", "PlaymakingWinger"],
  AM: ["AttackingMidfielder", "AdvancedPlaymaker", "FreeRole", "SecondStriker", "ChannelMidfielder"],
  W: ["InsideForward", "Winger", "InsideWinger", "PlaymakingWinger", "WideForward"],
  ST: ["CentreForward", "Poacher", "TargetForward", "ChannelForward", "FalseNine", "DeepLyingForward"],
};

function buildCatalog(): Readonly<Record<TraitRoleId, TraitRoleDef>> {
  const out = {} as Record<TraitRoleId, TraitRoleDef>;
  for (const seed of SEEDS) out[seed.id] = { ...seed, groups: [] };
  for (const [group, ids] of Object.entries(ROLES_BY_GROUP) as Array<[TraitRoleGroup, readonly TraitRoleId[]]>) {
    for (const id of ids) out[id].groups.push(group);
  }
  return out;
}

export const TRAIT_ROLE_CATALOG: Readonly<Record<TraitRoleId, TraitRoleDef>> = buildCatalog();

export const TRAIT_ROLES: readonly TraitRoleDef[] = Object.values(TRAIT_ROLE_CATALOG);

export function getTraitRole(id: string | null | undefined): TraitRoleDef | null {
  return id && id in TRAIT_ROLE_CATALOG ? TRAIT_ROLE_CATALOG[id as TraitRoleId] : null;
}
