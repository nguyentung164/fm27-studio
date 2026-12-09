import { describe, expect, it } from "vitest";
import {
  computeCaretForDigits,
  countDigitsBeforeCaret,
  deleteDigitAcrossSeparator,
  formatMoneyInput,
  parseMoneyInput,
} from "../moneyInput";

describe("parseMoneyInput", () => {
  it("parses plain and thousand-separated integers", () => {
    expect(parseMoneyInput("")).toBe("");
    expect(parseMoneyInput("   ")).toBe("");
    expect(parseMoneyInput("0")).toBe("0");
    expect(parseMoneyInput("000")).toBe("0");
    expect(parseMoneyInput("05")).toBe("5");
    expect(parseMoneyInput("150,000,000")).toBe("150000000");
    expect(parseMoneyInput("150.000.000")).toBe("150000000");
    expect(parseMoneyInput("100.000")).toBe("100000");
    expect(parseMoneyInput("150 000 000")).toBe("150000000");
  });

  it("strips currency symbols, trailing suffixes, and decimal cents", () => {
    expect(parseMoneyInput("£1,250,000")).toBe("1250000");
    expect(parseMoneyInput("€500,000/w")).toBe("500000");
    expect(parseMoneyInput("£1,250.50")).toBe("1250");
    expect(parseMoneyInput("$500.00")).toBe("500");
    expect(parseMoneyInput("1234.5")).toBe("1234");
    expect(parseMoneyInput("abc")).toBe("");
  });

  it("respects allowNegative option and Unicode minus signs", () => {
    expect(parseMoneyInput("-50,000,000")).toBe("50000000");
    expect(parseMoneyInput("-50,000,000", { allowNegative: true })).toBe("-50000000");
    expect(parseMoneyInput("−50,000,000", { allowNegative: true })).toBe("-50000000");
    expect(parseMoneyInput("-£25,000,000", { allowNegative: true })).toBe("-25000000");
    expect(parseMoneyInput("£-25,000,000", { allowNegative: true })).toBe("-25000000");
    expect(parseMoneyInput("-", { allowNegative: true })).toBe("-");
    expect(parseMoneyInput("-", { allowNegative: false })).toBe("");
  });

  it("enforces maxDigits cap", () => {
    expect(parseMoneyInput("1234567890123456")).toBe("123456789012");
    expect(parseMoneyInput("123456789", { maxDigits: 6 })).toBe("123456");
  });
});

describe("formatMoneyInput", () => {
  it("adds US comma thousand separators cleanly", () => {
    expect(formatMoneyInput("")).toBe("");
    expect(formatMoneyInput(null)).toBe("");
    expect(formatMoneyInput(undefined)).toBe("");
    expect(formatMoneyInput("0")).toBe("0");
    expect(formatMoneyInput("999")).toBe("999");
    expect(formatMoneyInput("1000")).toBe("1,000");
    expect(formatMoneyInput("350000")).toBe("350,000");
    expect(formatMoneyInput("150000000")).toBe("150,000,000");
    expect(formatMoneyInput(2000000000)).toBe("2,000,000,000");
  });

  it("formats negative values and preserves existing minus sign", () => {
    expect(formatMoneyInput("-", { allowNegative: true })).toBe("-");
    expect(formatMoneyInput("-50000000", { allowNegative: true })).toBe("-50,000,000");
    // Negative values read from FM27 stay negative on display even when allowNegative is false
    expect(formatMoneyInput("-50000000", { allowNegative: false })).toBe("-50,000,000");
    expect(formatMoneyInput(-1250000)).toBe("-1,250,000");
  });
});

describe("caret mapping & separator backspace/delete", () => {
  it("preserves caret when inserting digits mid-number", () => {
    // "150,000" -> cursor after "15" -> user types "9" -> "1590,000" (caret at 3)
    const before = countDigitsBeforeCaret("1590,000", 3);
    expect(before).toEqual({ digits: 3, hasMinus: false });
    const formatted = formatMoneyInput("1590000");
    expect(formatted).toBe("1,590,000");
    // Caret should sit right after '9' ("1,59|0,000" -> index 4)
    expect(computeCaretForDigits(formatted, before.digits, before.hasMinus)).toBe(4);
  });

  it("places caret right after minus sign when typing negative prefix", () => {
    const before = countDigitsBeforeCaret("-50,000", 1);
    expect(before).toEqual({ digits: 0, hasMinus: true });
    expect(computeCaretForDigits("-50,000", before.digits, before.hasMinus)).toBe(1);
    expect(computeCaretForDigits("-", 0, true)).toBe(1);
  });

  it("skips comma on Backspace immediately after separator", () => {
    // "1,|000,000" (caret at 2) -> removes '1' -> "000,000" -> parsed "0"
    const res1 = deleteDigitAcrossSeparator("1,000,000", 2, "backspace");
    expect(res1).toEqual({ nextText: ",000,000", digitsBefore: 0, hasMinus: false });

    // "15,|000" (caret at 3) -> removes '5' -> "1,000" with caret after '1'
    const res2 = deleteDigitAcrossSeparator("15,000", 3, "backspace");
    expect(res2).toEqual({ nextText: "1,000", digitsBefore: 1, hasMinus: false });
    const nextRaw = parseMoneyInput(res2!.nextText);
    const nextFmt = formatMoneyInput(nextRaw);
    expect(nextFmt).toBe("1,000");
    expect(computeCaretForDigits(nextFmt, res2!.digitsBefore, res2!.hasMinus)).toBe(1);

    // "-15,|000" (caret at 4) -> removes '5' -> "-1,000" with caret after '1'
    const res3 = deleteDigitAcrossSeparator("-15,000", 4, "backspace");
    expect(res3).toEqual({ nextText: "-1,000", digitsBefore: 1, hasMinus: true });
    expect(computeCaretForDigits("-1,000", res3!.digitsBefore, res3!.hasMinus)).toBe(2);
  });

  it("skips comma on Delete immediately before separator", () => {
    // "15|,000" (caret at 2) -> removes first '0' -> "15,00" -> "1,500"
    const res = deleteDigitAcrossSeparator("15,000", 2, "delete");
    expect(res).toEqual({ nextText: "15,00", digitsBefore: 2, hasMinus: false });
    const nextFmt = formatMoneyInput(parseMoneyInput(res!.nextText));
    expect(nextFmt).toBe("1,500");
    // Caret sits after '5' ("1,5|00" -> index 3)
    expect(computeCaretForDigits(nextFmt, res!.digitsBefore, res!.hasMinus)).toBe(3);
  });

  it("returns null when caret is not adjacent to a comma", () => {
    expect(deleteDigitAcrossSeparator("15,000", 4, "backspace")).toBeNull();
    expect(deleteDigitAcrossSeparator("15,000", 1, "delete")).toBeNull();
  });
});
