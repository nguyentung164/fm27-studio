import type { AppSettings, HeightUnit, WagePeriod, WeightUnit } from "../types";
import { formatMoney } from "./text";

export interface DisplayUnitsConfig {
  wagePeriod: WagePeriod;
  heightUnit: HeightUnit;
  weightUnit: WeightUnit;
}

export const DEFAULT_DISPLAY_UNITS: DisplayUnitsConfig = {
  wagePeriod: "weekly",
  heightUnit: "cm",
  weightUnit: "kg",
};

const VALID_WAGE_PERIODS = new Set<WagePeriod>(["weekly", "monthly", "yearly"]);
const VALID_HEIGHT_UNITS = new Set<HeightUnit>(["cm", "ft"]);
const VALID_WEIGHT_UNITS = new Set<WeightUnit>(["kg", "lbs"]);

const CM_PER_INCH = 2.54;
const LBS_PER_KG = 2.20462262185;

/**
 * Resolve normalized display units from partial AppSettings, falling back
 * cleanly to DEFAULT_DISPLAY_UNITS when fields are missing or invalid.
 */
export function getDisplayUnits(
  settings?: Partial<AppSettings>
): DisplayUnitsConfig {
  const wagePeriod =
    settings?.wagePeriod && VALID_WAGE_PERIODS.has(settings.wagePeriod)
      ? settings.wagePeriod
      : DEFAULT_DISPLAY_UNITS.wagePeriod;

  const heightUnit =
    settings?.heightUnit && VALID_HEIGHT_UNITS.has(settings.heightUnit)
      ? settings.heightUnit
      : DEFAULT_DISPLAY_UNITS.heightUnit;

  const weightUnit =
    settings?.weightUnit && VALID_WEIGHT_UNITS.has(settings.weightUnit)
      ? settings.weightUnit
      : DEFAULT_DISPLAY_UNITS.weightUnit;

  return { wagePeriod, heightUnit, weightUnit };
}

/**
 * Convert a weekly wage amount to weekly (×1), monthly (×52/12), or yearly (×52).
 */
export function convertWeeklyWage(weekly: number, period: WagePeriod): number {
  if (typeof weekly !== "number" || !Number.isFinite(weekly)) {
    return 0;
  }
  switch (period) {
    case "monthly":
      return weekly * (52 / 12);
    case "yearly":
      return weekly * 52;
    case "weekly":
    default:
      return weekly;
  }
}

export function getWagePeriodSuffix(period: WagePeriod): string {
  switch (period) {
    case "monthly":
      return "/thg";
    case "yearly":
      return "/năm";
    case "weekly":
    default:
      return "/w";
  }
}

export function getWagePeriodLabel(period: WagePeriod): string {
  switch (period) {
    case "monthly":
      return "Tháng";
    case "yearly":
      return "Năm";
    case "weekly":
    default:
      return "Tuần";
  }
}

/**
 * Parse a raw weekly wage input (number, numeric string, or formatted string
 * such as "£150,000 p/w", "150K", "€1.25M/w", "£150.000 mỗi tuần") into a
 * finite numeric weekly amount, or null when missing / unparseable / non-positive.
 */
function parseWeeklyWageAmount(
  rawWeekly: string | number | undefined | null
): number | null {
  if (rawWeekly === undefined || rawWeekly === null) return null;

  if (typeof rawWeekly === "number") {
    if (!Number.isFinite(rawWeekly) || rawWeekly <= 0) return null;
    return rawWeekly;
  }

  if (typeof rawWeekly !== "string") return null;
  const trimmed = rawWeekly.trim();
  if (!trimmed || trimmed === "—" || trimmed === "-") return null;

  // Match the first numeric token with an optional K/M/B magnitude suffix.
  // Negative lookahead (?![\p{L}]) prevents matching leading letters of words
  // like "mỗi tuần" or "monthly" as "M" (millions).
  const match = trimmed.match(
    /(?:^|[^\d])(-?\d[\d.,\s]*)\s*([kmb])?(?![\p{L}])/iu
  );
  if (!match) return null;

  const rawNum = match[1].replace(/\s+/g, "").replace(/[.,]+$/, "");
  const suffix = (match[2] ?? "").toUpperCase();
  if (!rawNum) return null;

  const isNeg = rawNum.startsWith("-");
  const unsigned = isNeg ? rawNum.slice(1) : rawNum;
  if (!unsigned) return null;

  let normalizedNumStr = unsigned;
  const hasComma = unsigned.includes(",");
  const hasDot = unsigned.includes(".");

  if (hasComma && hasDot) {
    // Whichever separator appears last is the decimal mark.
    if (unsigned.lastIndexOf(",") > unsigned.lastIndexOf(".")) {
      normalizedNumStr = unsigned.replace(/\./g, "").replace(",", ".");
    } else {
      normalizedNumStr = unsigned.replace(/,/g, "");
    }
  } else if (hasComma) {
    if (/^\d{1,3}(,\d{3})+$/.test(unsigned)) {
      normalizedNumStr = unsigned.replace(/,/g, "");
    } else {
      normalizedNumStr = unsigned.replace(",", ".");
    }
  } else if (hasDot) {
    if (!suffix && /^\d{1,3}(\.\d{3})+$/.test(unsigned)) {
      normalizedNumStr = unsigned.replace(/\./g, "");
    } else if ((unsigned.match(/\./g) ?? []).length > 1) {
      normalizedNumStr = unsigned.replace(/\./g, "");
    }
  }

  const base = Number(isNeg ? `-${normalizedNumStr}` : normalizedNumStr);
  if (!Number.isFinite(base) || base <= 0) return null;

  const multiplier =
    suffix === "B"
      ? 1_000_000_000
      : suffix === "M"
      ? 1_000_000
      : suffix === "K"
      ? 1_000
      : 1;

  const total = base * multiplier;
  return Number.isFinite(total) && total > 0 ? total : null;
}

/**
 * Format a weekly wage into the active display period (weekly / monthly / yearly).
 * Handles raw numbers, numeric strings, and formatted strings like "£150,000 p/w" or "150K".
 */
export function formatWageByPeriod(
  rawWeekly: string | number | undefined | null,
  currencySymbol = "£",
  period: WagePeriod = "weekly"
): string | null {
  const weeklyAmount = parseWeeklyWageAmount(rawWeekly);
  if (weeklyAmount === null) return null;

  const converted = convertWeeklyWage(weeklyAmount, period);
  if (!Number.isFinite(converted) || converted <= 0) return null;

  return `${formatMoney(converted, currencySymbol)}${getWagePeriodSuffix(period)}`;
}

/**
 * Parse a positive measurement value from a number or string (e.g. 182, "182", "182 cm").
 */
function parsePositiveMeasurement(
  raw: number | string | undefined | null
): number | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const match = trimmed.match(/(-?\d+(?:[.,]\d+)?)/);
  if (!match) return null;
  const parsed = Number(match[1].replace(",", "."));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/**
 * Format height in cm ("182 cm") or imperial feet & inches ("6'0\"").
 * Returns "—" for 0, negative, or missing values.
 */
export function formatHeightByUnit(
  cm: number | string | undefined | null,
  unit: HeightUnit = "cm"
): string {
  const val = parsePositiveMeasurement(cm);
  if (val === null) return "—";

  if (unit === "ft") {
    const totalInches = Math.round(val / CM_PER_INCH);
    const feet = Math.floor(totalInches / 12);
    const inches = totalInches % 12;
    return `${feet}'${inches}"`;
  }

  return `${Math.round(val)} cm`;
}

/**
 * Format weight in kg ("76 kg") or imperial pounds ("168 lbs").
 * Returns "—" for 0, negative, or missing values.
 */
export function formatWeightByUnit(
  kg: number | string | undefined | null,
  unit: WeightUnit = "kg"
): string {
  const val = parsePositiveMeasurement(kg);
  if (val === null) return "—";

  if (unit === "lbs") {
    return `${Math.round(val * LBS_PER_KG)} lbs`;
  }

  return `${Math.round(val)} kg`;
}
