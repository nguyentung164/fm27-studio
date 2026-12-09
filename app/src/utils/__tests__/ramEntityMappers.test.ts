import { describe, expect, it } from "vitest";
import {
  buildNationDualDataFromRam,
  buildRamItemsFromNationDualChanges,
  NATION_DEVELOPMENT_OPTIONS,
  NATION_IMPORTANCE_OPTIONS,
} from "../ramEntityMappers";

describe("ramEntityMappers (Nation Dual Men/Women RAM)", () => {
  it("maps Men's + Women's NTC RAM fields cleanly and enforces 1..3 / 1..4 option domains", () => {
    expect(NATION_DEVELOPMENT_OPTIONS.map((o) => o.value)).toEqual(["1", "2", "3"]);
    expect(NATION_IMPORTANCE_OPTIONS.map((o) => o.value)).toEqual(["1", "2", "3", "4"]);

    const dual = buildNationDualDataFromRam(765, "England", {
      population: "56000000",
      no_dual_nationality: "0",
      gain_nationality_type: "2",
      state_of_development: "1",
      years_to_gain_nationality: "5",
      economic_factor: "18",
      youth_rating: "155",
      reputation: "8900",
      game_importance: "1",
      fa_financial_power: "19",
      max_youth_age: "21",
      fa_patience: "12",
      foreign_mgr_likelihood: "9",
      fifa_ranking_points: "1820.5",
      avg_attendance: "70000",
      min_attendance: "45000",
      max_attendance: "90000",
      women_youth_rating: "170",
      women_reputation: "8500",
      women_game_importance: "2",
      women_fifa_ranking_points: "2040.25",
      women_avg_attendance: "45000",
    });

    expect(dual.population).toBe(56000000);
    expect(dual.stateOfDevelopment).toBe("1");
    expect(dual.men.youthRating).toBe(155);
    expect(dual.men.fifaPoints).toBe(1820.5);
    expect(dual.women).not.toBeNull();
    expect(dual.women?.youthRating).toBe(170);
    expect(dual.women?.fifaPoints).toBe(2040.25);
    expect(dual.women?.avgAttendance).toBe(45000);
  });

  it("returns women = null when nation lacks a Women's NTC pointer", () => {
    const dual = buildNationDualDataFromRam(123, "Test Nation", {
      youth_rating: "80",
      game_importance: "2",
      state_of_development: "2",
    });
    expect(dual.women).toBeNull();
  });

  it("emits RAM write items only for writable changed paths (never population)", () => {
    const base = buildNationDualDataFromRam(765, "England", {
      population: "56000000",
      state_of_development: "2",
      no_dual_nationality: "0",
      youth_rating: "140",
      women_youth_rating: "150",
      women_fifa_ranking_points: "1900",
    });
    const updated = {
      ...base,
      population: 99999999,
      stateOfDevelopment: "1",
      disallowDualNationality: true,
      men: { ...base.men, youthRating: 200 },
      women: base.women
        ? { ...base.women, youthRating: 195, fifaPoints: 2050.5 }
        : null,
    };

    const items = buildRamItemsFromNationDualChanges(765, updated, [
      "population",
      "stateOfDevelopment",
      "disallowDualNationality",
      "men.youthRating",
      "women.youthRating",
      "women.fifaPoints",
    ]);

    expect(items.map((i) => `${i.field}=${i.value}`)).toEqual([
      "state_of_development=1",
      "no_dual_nationality=1",
      "youth_rating=200",
      "women_youth_rating=195",
      "women_fifa_ranking_points=2050.5",
    ]);
  });
});
