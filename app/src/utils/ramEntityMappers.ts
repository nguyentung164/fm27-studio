import type { ExtendedRamBatchItem } from "../types";
import type {
  NationDualData,
  NationFootballProfile,
  NationSelectOption,
} from "../components/NationDualFootballPanel";

export const NATION_RAM_READ_FIELDS: readonly string[] = [
  "population",
  "no_dual_nationality",
  "gain_nationality_type",
  "state_of_development",
  "years_to_gain_nationality",
  "economic_factor",
  "youth_rating",
  "reputation",
  "game_importance",
  "allow_multi_asst_mgrs",
  "fifa_full_member",
  "fa_financial_power",
  "max_youth_age",
  "fa_patience",
  "foreign_mgr_likelihood",
  "fifa_ranking_points",
  "avg_attendance",
  "min_attendance",
  "max_attendance",
  "women_youth_rating",
  "women_reputation",
  "women_game_importance",
  "women_allow_multi_asst_mgrs",
  "women_fifa_full_member",
  "women_fa_financial_power",
  "women_max_youth_age",
  "women_fa_patience",
  "women_foreign_mgr_likelihood",
  "women_fifa_ranking_points",
  "women_avg_attendance",
  "women_min_attendance",
  "women_max_attendance",
];

export const NATION_DEVELOPMENT_OPTIONS: readonly NationSelectOption[] = [
  { value: "1", label: "1 — Phát triển (Developed)" },
  { value: "2", label: "2 — Đang phát triển (Developing)" },
  { value: "3", label: "3 — Kém phát triển (Underdeveloped)" },
];

export const NATION_IMPORTANCE_OPTIONS: readonly NationSelectOption[] = [
  { value: "1", label: "1 — Rất quan trọng (Very Important)" },
  { value: "2", label: "2 — Quan trọng (Important)" },
  { value: "3", label: "3 — Ít quan trọng (Unimportant)" },
  { value: "4", label: "4 — Không đáng kể (Completely Unimportant)" },
];

export const NATION_GAIN_TYPE_OPTIONS: readonly NationSelectOption[] = [
  { value: "0", label: "0 — Không cho nhập tịch (None)" },
  { value: "1", label: "1 — Tích lũy (Accumulated)" },
  { value: "2", label: "2 — Liên tục (Continuous)" },
  { value: "3", label: "3 — Liên tục đặc biệt (Special)" },
];

function num(map: Record<string, string>, key: string, fallback = 0): number {
  const raw = map[key];
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function clampStr(map: Record<string, string>, key: string, fallback: string): string {
  const raw = map[key];
  return raw !== undefined && raw !== "" ? String(raw) : fallback;
}

export function buildNationDualDataFromRam(
  uid: number,
  name: string,
  map: Record<string, string>,
  meta?: { code?: string; continent?: string }
): NationDualData {
  const hasWomen =
    map.women_youth_rating !== undefined ||
    map.women_game_importance !== undefined ||
    map.women_reputation !== undefined;

  const men: NationFootballProfile = {
    importance: clampStr(map, "game_importance", "2"),
    fifaPoints: num(map, "fifa_ranking_points", 0),
    reputation: num(map, "reputation", 0),
    faFinancialPower: num(map, "fa_financial_power", 10),
    faPatience: num(map, "fa_patience", 10),
    foreignManagerLikelihood: num(map, "foreign_mgr_likelihood", 10),
    youthRating: num(map, "youth_rating", 100),
    maxYouthAge: num(map, "max_youth_age", 21),
    avgAttendance: num(map, "avg_attendance", 0),
    minAttendance: num(map, "min_attendance", 0),
    maxAttendance: num(map, "max_attendance", 0),
  };

  const women: NationFootballProfile | null = hasWomen
    ? {
        importance: clampStr(map, "women_game_importance", "2"),
        fifaPoints: num(map, "women_fifa_ranking_points", 0),
        reputation: num(map, "women_reputation", 0),
        faFinancialPower: num(map, "women_fa_financial_power", 10),
        faPatience: num(map, "women_fa_patience", 10),
        foreignManagerLikelihood: num(map, "women_foreign_mgr_likelihood", 10),
        youthRating: num(map, "women_youth_rating", 100),
        maxYouthAge: num(map, "women_max_youth_age", 21),
        avgAttendance: num(map, "women_avg_attendance", 0),
        minAttendance: num(map, "women_min_attendance", 0),
        maxAttendance: num(map, "women_max_attendance", 0),
      }
    : null;

  return {
    uid,
    fullName: name || `Nation #${uid}`,
    code: meta?.code ?? "",
    continent: meta?.continent ?? "",
    population: num(map, "population", 0),
    stateOfDevelopment: clampStr(map, "state_of_development", "1"),
    economicFactor: num(map, "economic_factor", 10),
    yearsToGainNationality: num(map, "years_to_gain_nationality", 5),
    disallowDualNationality: map.no_dual_nationality === "1",
    nationalityGainType: clampStr(map, "gain_nationality_type", "2"),
    men,
    women,
  };
}

export function buildRamItemsFromNationDualChanges(
  uid: number,
  updated: NationDualData,
  changedPaths: string[],
  dbIndex?: number
): ExtendedRamBatchItem[] {
  const items: ExtendedRamBatchItem[] = [];
  const push = (field: string, value: string | number | boolean) => {
    items.push({
      uid,
      ...(dbIndex !== undefined && dbIndex >= 0 ? { dbIndex } : {}),
      field,
      mode: "set",
      value: typeof value === "boolean" ? (value ? 1 : 0) : value,
    });
  };

  for (const p of changedPaths) {
    switch (p) {
      case "stateOfDevelopment":
        push("state_of_development", updated.stateOfDevelopment);
        break;
      case "economicFactor":
        push("economic_factor", updated.economicFactor);
        break;
      case "yearsToGainNationality":
        push("years_to_gain_nationality", updated.yearsToGainNationality);
        break;
      case "disallowDualNationality":
        push("no_dual_nationality", updated.disallowDualNationality ? 1 : 0);
        break;
      case "nationalityGainType":
        push("gain_nationality_type", updated.nationalityGainType);
        break;
      case "men.importance":
        push("game_importance", updated.men.importance);
        break;
      case "men.fifaPoints":
        push("fifa_ranking_points", updated.men.fifaPoints);
        break;
      case "men.reputation":
        push("reputation", updated.men.reputation);
        break;
      case "men.faFinancialPower":
        push("fa_financial_power", updated.men.faFinancialPower);
        break;
      case "men.faPatience":
        push("fa_patience", updated.men.faPatience);
        break;
      case "men.foreignManagerLikelihood":
        push("foreign_mgr_likelihood", updated.men.foreignManagerLikelihood);
        break;
      case "men.youthRating":
        push("youth_rating", updated.men.youthRating);
        break;
      case "men.maxYouthAge":
        push("max_youth_age", updated.men.maxYouthAge);
        break;
      case "men.avgAttendance":
        push("avg_attendance", updated.men.avgAttendance);
        break;
      case "men.minAttendance":
        push("min_attendance", updated.men.minAttendance);
        break;
      case "men.maxAttendance":
        push("max_attendance", updated.men.maxAttendance);
        break;
      case "women.importance":
        if (updated.women) push("women_game_importance", updated.women.importance);
        break;
      case "women.fifaPoints":
        if (updated.women) push("women_fifa_ranking_points", updated.women.fifaPoints);
        break;
      case "women.reputation":
        if (updated.women) push("women_reputation", updated.women.reputation);
        break;
      case "women.faFinancialPower":
        if (updated.women) push("women_fa_financial_power", updated.women.faFinancialPower);
        break;
      case "women.faPatience":
        if (updated.women) push("women_fa_patience", updated.women.faPatience);
        break;
      case "women.foreignManagerLikelihood":
        if (updated.women) push("women_foreign_mgr_likelihood", updated.women.foreignManagerLikelihood);
        break;
      case "women.youthRating":
        if (updated.women) push("women_youth_rating", updated.women.youthRating);
        break;
      case "women.maxYouthAge":
        if (updated.women) push("women_max_youth_age", updated.women.maxYouthAge);
        break;
      case "women.avgAttendance":
        if (updated.women) push("women_avg_attendance", updated.women.avgAttendance);
        break;
      case "women.minAttendance":
        if (updated.women) push("women_min_attendance", updated.women.minAttendance);
        break;
      case "women.maxAttendance":
        if (updated.women) push("women_max_attendance", updated.women.maxAttendance);
        break;
      default:
        break;
    }
  }
  return items;
}
