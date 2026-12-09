export interface MoneyInputOptions {
  allowNegative?: boolean;
  maxDigits?: number;
}

const DEFAULT_MAX_DIGITS = 12;

/**
 * Parse arbitrary user input / pasted currency text into a canonical raw integer string.
 * Examples:
 * - "150,000,000" -> "150000000"
 * - "£1,250.00"   -> "1250"
 * - "150.000.000" -> "150000000"
 * - "-£50,000,000" (allowNegative: true) -> "-50000000"
 * - "-" (allowNegative: true) -> "-"
 * - "" -> ""
 */
export function parseMoneyInput(
  input: string,
  options: MoneyInputOptions = {}
): string {
  const allowNegative = options.allowNegative ?? false;
  const maxDigits = options.maxDigits ?? DEFAULT_MAX_DIGITS;

  if (!input) return "";

  // Normalize Unicode minus/en-dash into ASCII hyphen
  let normalized = input.replace(/[−–]/g, "-").trim();
  if (!normalized) return "";

  const hasLeadingMinus =
    allowNegative &&
    (/^-/.test(normalized) || /^[£€$¥₫₩₹₽]\s*-/.test(normalized));

  // If there is a single decimal point followed by 1-2 fractional digits at the end
  // (e.g. "1,250.50" or "£500.00"), drop the cents so they aren't merged into the integer.
  // Multi-dot strings ("150.000.000") or 3-digit dot groups ("100.000") are thousand separators.
  const dotCount = (normalized.match(/\./g) ?? []).length;
  if (dotCount === 1 && /\.\d{1,2}(?=\D*$)/.test(normalized)) {
    normalized = normalized.replace(/\.\d{1,2}(?=\D*$)/, "");
  }

  let digits = normalized.replace(/\D/g, "");
  if (maxDigits > 0 && digits.length > maxDigits) {
    digits = digits.slice(0, maxDigits);
  }

  // Collapse redundant leading zeros ("000" -> "0", "05" -> "5")
  digits = digits.replace(/^0+(?=\d)/, "");

  if (!digits) {
    return hasLeadingMinus ? "-" : "";
  }

  return hasLeadingMinus ? `-${digits}` : digits;
}

/**
 * Format a canonical raw integer string (or number) with US comma thousand separators.
 * Preserves an existing leading "-" even if allowNegative is false, so negative values
 * read from FM27 never silently display as positive.
 */
export function formatMoneyInput(
  raw: string | number | null | undefined,
  options: MoneyInputOptions = {}
): string {
  if (raw === null || raw === undefined) return "";
  const str = typeof raw === "number" ? (Number.isFinite(raw) ? String(Math.trunc(raw)) : "") : String(raw);
  if (!str.trim()) return "";

  const hasExistingMinus = /^\s*[£€$¥₫₩₹₽]?\s*[-−–]/.test(str);
  const canonical = parseMoneyInput(str, {
    allowNegative: Boolean(options.allowNegative || hasExistingMinus),
    maxDigits: options.maxDigits,
  });

  if (!canonical || canonical === "-") return canonical;

  const isNeg = canonical.startsWith("-");
  const digits = isNeg ? canonical.slice(1) : canonical;
  const grouped = digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

  return isNeg ? `-${grouped}` : grouped;
}

/**
 * Count ASCII digits and whether a minus sign appears before `caretIndex` in `value`.
 */
export function countDigitsBeforeCaret(
  value: string,
  caretIndex: number
): { digits: number; hasMinus: boolean } {
  const clamped = Math.max(0, Math.min(caretIndex, value.length));
  const prefix = value.slice(0, clamped);
  let digits = 0;
  for (let i = 0; i < prefix.length; i++) {
    const c = prefix.charCodeAt(i);
    if (c >= 48 && c <= 57) digits++;
  }
  return {
    digits,
    hasMinus: /[-−–]/.test(prefix),
  };
}

/**
 * Map a `(digitsBefore, hasMinusBefore)` position back onto an index inside `formatted`.
 */
export function computeCaretForDigits(
  formatted: string,
  digitsBefore: number,
  hasMinusBefore: boolean
): number {
  if (digitsBefore <= 0) {
    if (hasMinusBefore && formatted.startsWith("-")) return 1;
    return 0;
  }

  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    const c = formatted.charCodeAt(i);
    if (c >= 48 && c <= 57) {
      seen++;
      if (seen === digitsBefore) {
        return i + 1;
      }
    }
  }
  return formatted.length;
}

/**
 * When pressing Backspace immediately after a comma (`1,|000`) or Delete immediately
 * before a comma (`1|,000`), skip across the separator and delete the adjacent digit
 * so editing never feels stuck on commas.
 */
export function deleteDigitAcrossSeparator(
  formatted: string,
  caretIndex: number,
  direction: "backspace" | "delete"
): { nextText: string; digitsBefore: number; hasMinus: boolean } | null {
  if (direction === "backspace") {
    if (caretIndex <= 0 || formatted[caretIndex - 1] !== ",") return null;
    let target = caretIndex - 2;
    while (target >= 0 && (formatted.charCodeAt(target) < 48 || formatted.charCodeAt(target) > 57)) {
      target--;
    }
    if (target < 0) return null;
    const nextText = formatted.slice(0, target) + formatted.slice(target + 1);
    const before = countDigitsBeforeCaret(formatted, target);
    return { nextText, digitsBefore: before.digits, hasMinus: before.hasMinus };
  }

  if (caretIndex >= formatted.length || formatted[caretIndex] !== ",") return null;
  let target = caretIndex + 1;
  while (
    target < formatted.length &&
    (formatted.charCodeAt(target) < 48 || formatted.charCodeAt(target) > 57)
  ) {
    target++;
  }
  if (target >= formatted.length) return null;
  const nextText = formatted.slice(0, target) + formatted.slice(target + 1);
  const before = countDigitsBeforeCaret(formatted, caretIndex);
  return { nextText, digitsBefore: before.digits, hasMinus: before.hasMinus };
}
