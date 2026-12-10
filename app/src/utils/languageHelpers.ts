import type { SpokenLanguageItem } from "../types";
import { normalizeSearch } from "./text";

/**
 * Format FM27 language proficiency (1..10) into a crisp Vietnamese label.
 */
export function formatProficiencyLabel(
  proficiency: number,
  cannotSpeak?: boolean
): string {
  if (cannotSpeak) return "Không thể nói";
  const level = Number.isFinite(proficiency) ? proficiency : 0;
  if (level >= 10) return "Lưu loát";
  if (level >= 7) return "Khá tốt";
  if (level >= 4) return "Cơ bản";
  return "Sơ cấp";
}

/**
 * Return a new array of spoken languages ordered with speakable languages first
 * (proficiency desc, then Vietnamese-aware alphabetical name) and `cannotSpeak` last.
 */
export function sortSpokenLanguages(
  langs: SpokenLanguageItem[] | undefined
): SpokenLanguageItem[] {
  if (!Array.isArray(langs) || langs.length === 0) return [];
  return [...langs].sort((a, b) => {
    const aCannot = Boolean(a.cannotSpeak);
    const bCannot = Boolean(b.cannotSpeak);
    if (aCannot !== bCannot) return aCannot ? 1 : -1;

    const aProf = Number.isFinite(a.proficiency) ? a.proficiency : 0;
    const bProf = Number.isFinite(b.proficiency) ? b.proficiency : 0;
    if (aProf !== bProf) return bProf - aProf;

    return (a.name ?? "").localeCompare(b.name ?? "", "vi", {
      sensitivity: "base",
    });
  });
}

/**
 * Case- and Vietnamese-diacritic-insensitive match against speakable languages
 * (`!cannotSpeak`), matching by language `name`, exact `refKey`, or exact `String(dbIndex)`.
 * An empty/blank query matches all entries.
 */
export function matchesSpokenLanguage(
  langs: SpokenLanguageItem[] | undefined,
  query: string
): boolean {
  const trimmed = (query ?? "").trim();
  if (!trimmed) return true;
  if (!Array.isArray(langs) || langs.length === 0) return false;

  const trimmedLower = trimmed.toLowerCase();
  const normQuery = normalizeSearch(trimmed);

  return langs.some((lang) => {
    if (!lang || lang.cannotSpeak) return false;

    if (lang.refKey && lang.refKey.trim().toLowerCase() === trimmedLower) {
      return true;
    }

    if (
      typeof lang.dbIndex === "number" &&
      Number.isFinite(lang.dbIndex) &&
      String(lang.dbIndex) === trimmed
    ) {
      return true;
    }

    if (normQuery) {
      const normName = normalizeSearch(lang.name ?? "");
      if (normName && normName.includes(normQuery)) {
        return true;
      }
    }

    return false;
  });
}

/**
 * Extract sorted, unique speakable language names across a squad map for filter dropdowns.
 */
export function extractUniqueSquadLanguageNames(
  langMap: Record<string, SpokenLanguageItem[]>
): string[] {
  if (!langMap || typeof langMap !== "object") return [];

  const uniqueByNorm = new Map<string, string>();
  for (const langs of Object.values(langMap)) {
    if (!Array.isArray(langs)) continue;
    for (const lang of langs) {
      if (!lang || lang.cannotSpeak) continue;
      const cleanName = (lang.name ?? "").trim();
      if (!cleanName) continue;
      const normKey = normalizeSearch(cleanName);
      if (!normKey || uniqueByNorm.has(normKey)) continue;
      uniqueByNorm.set(normKey, cleanName);
    }
  }

  return Array.from(uniqueByNorm.values()).sort((a, b) =>
    a.localeCompare(b, "vi", { sensitivity: "base" })
  );
}
