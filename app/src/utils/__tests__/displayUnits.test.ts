import { describe, expect, it } from "vitest";
import type { AppSettings } from "../../types";
import {
  DEFAULT_DISPLAY_UNITS,
  convertWeeklyWage,
  formatHeightByUnit,
  formatWageByPeriod,
  formatWeightByUnit,
  getDisplayUnits,
  getWagePeriodLabel,
  getWagePeriodSuffix,
} from "../displayUnits";

describe("displayUnits — Wage period, Height & Weight formatting utilities", () => {
  describe("DEFAULT_DISPLAY_UNITS & getDisplayUnits", () => {
    it("exposes expected metric/weekly defaults", () => {
      expect(DEFAULT_DISPLAY_UNITS).toEqual({
        wagePeriod: "weekly",
        heightUnit: "cm",
        weightUnit: "kg",
      });
    });

    it("falls back to defaults when settings are omitted or partial", () => {
      expect(getDisplayUnits()).toEqual(DEFAULT_DISPLAY_UNITS);
      expect(getDisplayUnits({})).toEqual(DEFAULT_DISPLAY_UNITS);
      expect(getDisplayUnits({ wagePeriod: "yearly" })).toEqual({
        wagePeriod: "yearly",
        heightUnit: "cm",
        weightUnit: "kg",
      });
    });

    it("reads valid custom units and ignores invalid runtime values", () => {
      expect(
        getDisplayUnits({
          wagePeriod: "monthly",
          heightUnit: "ft",
          weightUnit: "lbs",
        })
      ).toEqual({
        wagePeriod: "monthly",
        heightUnit: "ft",
        weightUnit: "lbs",
      });

      const malformed = {
        wagePeriod: "biweekly",
        heightUnit: "meters",
        weightUnit: "stones",
      } as unknown as Partial<AppSettings>;
      expect(getDisplayUnits(malformed)).toEqual(DEFAULT_DISPLAY_UNITS);
    });
  });

  describe("convertWeeklyWage, getWagePeriodSuffix & getWagePeriodLabel", () => {
    it("converts weekly wages accurately for weekly, monthly (52/12), and yearly (52)", () => {
      expect(convertWeeklyWage(12_000, "weekly")).toBe(12_000);
      expect(convertWeeklyWage(12_000, "monthly")).toBeCloseTo(52_000, 6);
      expect(convertWeeklyWage(12_000, "yearly")).toBe(624_000);
      expect(convertWeeklyWage(0, "yearly")).toBe(0);
    });

    it("returns 0 for non-finite inputs", () => {
      expect(convertWeeklyWage(Number.NaN, "weekly")).toBe(0);
      expect(convertWeeklyWage(Number.POSITIVE_INFINITY, "yearly")).toBe(0);
    });

    it("returns concise suffixes and Vietnamese labels", () => {
      expect(getWagePeriodSuffix("weekly")).toBe("/w");
      expect(getWagePeriodSuffix("monthly")).toBe("/thg");
      expect(getWagePeriodSuffix("yearly")).toBe("/năm");

      expect(getWagePeriodLabel("weekly")).toBe("Tuần");
      expect(getWagePeriodLabel("monthly")).toBe("Tháng");
      expect(getWagePeriodLabel("yearly")).toBe("Năm");
    });
  });

  describe("formatWageByPeriod", () => {
    it("formats raw weekly numbers across weekly, monthly, and yearly periods", () => {
      expect(formatWageByPeriod(150_000, "£", "weekly")).toBe("£150K/w");
      expect(formatWageByPeriod(150_000, "£", "monthly")).toBe("£650K/thg");
      expect(formatWageByPeriod(150_000, "£", "yearly")).toBe("£7.80M/năm");
      expect(formatWageByPeriod(850, "€", "weekly")).toBe("€850/w");
      expect(formatWageByPeriod(1_500, "$", "weekly")).toBe("$1.5K/w");
    });

    it("parses numeric strings and formatted currency/unit strings cleanly", () => {
      expect(formatWageByPeriod("150000", "£", "weekly")).toBe("£150K/w");
      expect(formatWageByPeriod("150,000", "£", "monthly")).toBe("£650K/thg");
      expect(formatWageByPeriod("150.000", "£", "yearly")).toBe("£7.80M/năm");
      expect(formatWageByPeriod("£150,000 p/w", "£", "weekly")).toBe("£150K/w");
      expect(formatWageByPeriod("£150,000 p/w", "£", "yearly")).toBe("£7.80M/năm");
      expect(formatWageByPeriod("150K", "£", "monthly")).toBe("£650K/thg");
      expect(formatWageByPeriod("€1.2M/w", "€", "weekly")).toBe("€1.20M/w");
      expect(formatWageByPeriod("£85.5K p/w", "£", "weekly")).toBe("£85.5K/w");
      expect(formatWageByPeriod("£150,000 mỗi tuần", "£", "weekly")).toBe("£150K/w");
      expect(formatWageByPeriod("£150,000.00 p/w", "£", "weekly")).toBe("£150K/w");
    });

    it("uses default currency symbol £ and weekly period when omitted", () => {
      expect(formatWageByPeriod(200_000)).toBe("£200K/w");
      expect(formatWageByPeriod("150K")).toBe("£150K/w");
    });

    it("returns null for missing, zero, negative, or non-numeric inputs", () => {
      expect(formatWageByPeriod(undefined)).toBeNull();
      expect(formatWageByPeriod(null)).toBeNull();
      expect(formatWageByPeriod("")).toBeNull();
      expect(formatWageByPeriod("   ")).toBeNull();
      expect(formatWageByPeriod("—")).toBeNull();
      expect(formatWageByPeriod(0)).toBeNull();
      expect(formatWageByPeriod(-5000)).toBeNull();
      expect(formatWageByPeriod(Number.NaN)).toBeNull();
      expect(formatWageByPeriod("0")).toBeNull();
      expect(formatWageByPeriod("£0 p/w")).toBeNull();
      expect(formatWageByPeriod("Chưa có hợp đồng")).toBeNull();
    });
  });

  describe("formatHeightByUnit", () => {
    it("formats metric centimeters and imperial feet/inches accurately", () => {
      expect(formatHeightByUnit(182, "cm")).toBe("182 cm");
      expect(formatHeightByUnit(182, "ft")).toBe(`6'0"`);
      expect(formatHeightByUnit(180, "ft")).toBe(`5'11"`);
      expect(formatHeightByUnit(175, "ft")).toBe(`5'9"`);
      expect(formatHeightByUnit(200, "ft")).toBe(`6'7"`);
    });

    it("handles string inputs including unit suffixes and defaults to cm", () => {
      expect(formatHeightByUnit("182")).toBe("182 cm");
      expect(formatHeightByUnit("182 cm", "ft")).toBe(`6'0"`);
      expect(formatHeightByUnit("182.4", "cm")).toBe("182 cm");
    });

    it("returns '—' for 0, negative, missing, or invalid height values", () => {
      expect(formatHeightByUnit(0, "cm")).toBe("—");
      expect(formatHeightByUnit(0, "ft")).toBe("—");
      expect(formatHeightByUnit(-180, "cm")).toBe("—");
      expect(formatHeightByUnit(undefined, "cm")).toBe("—");
      expect(formatHeightByUnit(null, "ft")).toBe("—");
      expect(formatHeightByUnit("", "cm")).toBe("—");
      expect(formatHeightByUnit("N/A", "ft")).toBe("—");
      expect(formatHeightByUnit(Number.NaN, "cm")).toBe("—");
    });
  });

  describe("formatWeightByUnit", () => {
    it("formats metric kilograms and imperial pounds accurately", () => {
      expect(formatWeightByUnit(76, "kg")).toBe("76 kg");
      expect(formatWeightByUnit(76, "lbs")).toBe("168 lbs");
      expect(formatWeightByUnit(70, "lbs")).toBe("154 lbs");
      expect(formatWeightByUnit(85, "lbs")).toBe("187 lbs");
    });

    it("handles string inputs including unit suffixes and defaults to kg", () => {
      expect(formatWeightByUnit("76")).toBe("76 kg");
      expect(formatWeightByUnit("76 kg", "lbs")).toBe("168 lbs");
      expect(formatWeightByUnit("76.2", "kg")).toBe("76 kg");
    });

    it("returns '—' for 0, negative, missing, or invalid weight values", () => {
      expect(formatWeightByUnit(0, "kg")).toBe("—");
      expect(formatWeightByUnit(0, "lbs")).toBe("—");
      expect(formatWeightByUnit(-70, "kg")).toBe("—");
      expect(formatWeightByUnit(undefined, "kg")).toBe("—");
      expect(formatWeightByUnit(null, "lbs")).toBe("—");
      expect(formatWeightByUnit("", "kg")).toBe("—");
      expect(formatWeightByUnit("unknown", "lbs")).toBe("—");
      expect(formatWeightByUnit(Number.NaN, "lbs")).toBe("—");
    });
  });
});
