import { describe, expect, it } from "vitest";
import type { SpokenLanguageItem } from "../../types";
import {
  extractUniqueSquadLanguageNames,
  formatProficiencyLabel,
  matchesSpokenLanguage,
  sortSpokenLanguages,
} from "../languageHelpers";

function makeLang(
  overrides: Partial<SpokenLanguageItem> & Pick<SpokenLanguageItem, "name">
): SpokenLanguageItem {
  return {
    dbIndex: 1,
    uid: 1001,
    refKey: "lang_1",
    proficiency: 10,
    cannotSpeak: false,
    ...overrides,
  };
}

describe("languageHelpers — Squad spoken languages utilities", () => {
  describe("formatProficiencyLabel", () => {
    it("returns 'Không thể nói' whenever cannotSpeak is true regardless of proficiency", () => {
      expect(formatProficiencyLabel(10, true)).toBe("Không thể nói");
      expect(formatProficiencyLabel(5, true)).toBe("Không thể nói");
      expect(formatProficiencyLabel(0, true)).toBe("Không thể nói");
    });

    it("maps proficiency thresholds cleanly to Vietnamese labels", () => {
      expect(formatProficiencyLabel(10)).toBe("Lưu loát");
      expect(formatProficiencyLabel(12, false)).toBe("Lưu loát");
      expect(formatProficiencyLabel(9)).toBe("Khá tốt");
      expect(formatProficiencyLabel(7)).toBe("Khá tốt");
      expect(formatProficiencyLabel(6)).toBe("Cơ bản");
      expect(formatProficiencyLabel(4)).toBe("Cơ bản");
      expect(formatProficiencyLabel(3)).toBe("Sơ cấp");
      expect(formatProficiencyLabel(1)).toBe("Sơ cấp");
      expect(formatProficiencyLabel(0)).toBe("Sơ cấp");
      expect(formatProficiencyLabel(Number.NaN)).toBe("Sơ cấp");
    });
  });

  describe("sortSpokenLanguages", () => {
    it("returns empty array for undefined or empty input", () => {
      expect(sortSpokenLanguages(undefined)).toEqual([]);
      expect(sortSpokenLanguages([])).toEqual([]);
    });

    it("places speakable languages before cannotSpeak, ordered by proficiency desc then name asc", () => {
      const input: SpokenLanguageItem[] = [
        makeLang({ name: "Tiếng Nhật", proficiency: 10, cannotSpeak: true, dbIndex: 9 }),
        makeLang({ name: "Tiếng Pháp", proficiency: 7, dbIndex: 2 }),
        makeLang({ name: "Tiếng Anh", proficiency: 10, dbIndex: 1 }),
        makeLang({ name: "Tiếng Đức", proficiency: 7, dbIndex: 3 }),
        makeLang({ name: "Tiếng Bồ Đào Nha", proficiency: 10, dbIndex: 4 }),
        makeLang({ name: "Tiếng Ý", proficiency: 4, cannotSpeak: true, dbIndex: 5 }),
      ];

      const snapshot = input.map((item) => item.name);
      const sorted = sortSpokenLanguages(input);

      // Must not mutate input array
      expect(input.map((item) => item.name)).toEqual(snapshot);

      expect(sorted.map((item) => item.name)).toEqual([
        "Tiếng Anh",
        "Tiếng Bồ Đào Nha",
        "Tiếng Đức",
        "Tiếng Pháp",
        "Tiếng Nhật",
        "Tiếng Ý",
      ]);
    });
  });

  describe("matchesSpokenLanguage", () => {
    const playerLangs: SpokenLanguageItem[] = [
      makeLang({
        name: "Tiếng Tây Ban Nha",
        dbIndex: 12,
        refKey: "lang_es_12",
        proficiency: 10,
      }),
      makeLang({
        name: "Đức",
        dbIndex: 7,
        refKey: "lang_de_7",
        proficiency: 6,
      }),
      makeLang({
        name: "Tiếng Nhật",
        dbIndex: 99,
        refKey: "lang_jp_99",
        proficiency: 10,
        cannotSpeak: true,
      }),
    ];

    it("matches everything when query is empty or whitespace", () => {
      expect(matchesSpokenLanguage(undefined, "")).toBe(true);
      expect(matchesSpokenLanguage([], "   ")).toBe(true);
      expect(matchesSpokenLanguage(playerLangs, "")).toBe(true);
    });

    it("returns false for undefined or empty list with non-empty query", () => {
      expect(matchesSpokenLanguage(undefined, "Tiếng Anh")).toBe(false);
      expect(matchesSpokenLanguage([], "English")).toBe(false);
    });

    it("matches language names case- and Vietnamese-diacritic-insensitively", () => {
      expect(matchesSpokenLanguage(playerLangs, "tieng tay ban nha")).toBe(true);
      expect(matchesSpokenLanguage(playerLangs, "TÂY BAN NHA")).toBe(true);
      expect(matchesSpokenLanguage(playerLangs, "duc")).toBe(true);
      expect(matchesSpokenLanguage(playerLangs, "ĐỨC")).toBe(true);
      expect(matchesSpokenLanguage(playerLangs, "Pháp")).toBe(false);
    });

    it("matches by exact refKey or exact String(dbIndex) without partial ID false positives", () => {
      expect(matchesSpokenLanguage(playerLangs, "lang_es_12")).toBe(true);
      expect(matchesSpokenLanguage(playerLangs, "LANG_DE_7")).toBe(true);
      expect(matchesSpokenLanguage(playerLangs, "lang_es_1")).toBe(false);

      expect(matchesSpokenLanguage(playerLangs, "12")).toBe(true);
      expect(matchesSpokenLanguage(playerLangs, "7")).toBe(true);
      expect(matchesSpokenLanguage(playerLangs, "1")).toBe(false);
      expect(matchesSpokenLanguage(playerLangs, "2")).toBe(false);
    });

    it("ignores languages marked cannotSpeak even when name, refKey, or dbIndex match", () => {
      expect(matchesSpokenLanguage(playerLangs, "Tiếng Nhật")).toBe(false);
      expect(matchesSpokenLanguage(playerLangs, "nhat")).toBe(false);
      expect(matchesSpokenLanguage(playerLangs, "lang_jp_99")).toBe(false);
      expect(matchesSpokenLanguage(playerLangs, "99")).toBe(false);
    });
  });

  describe("extractUniqueSquadLanguageNames", () => {
    it("extracts sorted unique speakable language names across the squad", () => {
      const langMap: Record<string, SpokenLanguageItem[]> = {
        p_1: [
          makeLang({ name: "Tiếng Pháp", dbIndex: 2 }),
          makeLang({ name: "Tiếng Anh", dbIndex: 1 }),
          makeLang({ name: "Tiếng Nhật", dbIndex: 9, cannotSpeak: true }),
        ],
        p_2: [
          makeLang({ name: "  tiếng anh ", dbIndex: 1 }),
          makeLang({ name: "Tiếng Đức", dbIndex: 3 }),
          makeLang({ name: "   ", dbIndex: 4 }),
        ],
        p_3: [
          makeLang({ name: "Tiếng Bồ Đào Nha", dbIndex: 5 }),
          makeLang({ name: "Tiếng Ý", dbIndex: 6, cannotSpeak: true }),
        ],
      };

      expect(extractUniqueSquadLanguageNames(langMap)).toEqual([
        "Tiếng Anh",
        "Tiếng Bồ Đào Nha",
        "Tiếng Đức",
        "Tiếng Pháp",
      ]);
    });

    it("returns empty array for empty map", () => {
      expect(extractUniqueSquadLanguageNames({})).toEqual([]);
    });
  });
});
