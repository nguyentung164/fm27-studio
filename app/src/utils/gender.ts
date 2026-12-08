export type GenderFilter = "all" | "male" | "female";

export interface GenderAwareEntity {
  isFemale?: boolean;
  name?: string;
  kind?: string;
}

// Explicit women's team/competition tokens used ONLY as a graceful fallback
// when an older Bridge DLL does not yet send the authoritative `isFemale` boolean.
const EXPLICIT_WOMEN_NAME_RX =
  /(?:^|[\s(\-[/])(women(?:'s)?|womens|ladies|femeni|femení|femenino|femenina|feminine|féminine|frauen|femminile|damen|kobiety|vrouwen|bóng đá nữ|đội nữ|giải nữ|nữ)(?=$|[\s)\-./])/i;

/**
 * Resolve whether a player, staff member, club, team, or competition belongs to Women's football.
 * Trusts the Bridge's live `isFemale` boolean whenever present, falling back to explicit
 * women's naming conventions only if `isFemale` is absent (older Bridge).
 */
export function inferIsWomenEntity(item: GenderAwareEntity | null | undefined): boolean {
  if (!item) return false;
  if (typeof item.isFemale === "boolean") {
    return item.isFemale;
  }
  if (item.kind === "nation") return false;
  const name = (item.name ?? "").trim();
  if (!name) return false;
  return EXPLICIT_WOMEN_NAME_RX.test(name);
}

/**
 * Context-appropriate Vietnamese pill label for Women's football entities.
 */
export function getWomenBadgeLabel(kind?: string): string {
  switch ((kind ?? "").toLowerCase()) {
    case "club":
    case "team":
    case "national_team":
      return "Đội nữ";
    case "competition":
      return "Giải nữ";
    default:
      return "Nữ";
  }
}

/**
 * Zero-border subtle rose/pink pill styling for Women's football badges.
 */
export function getWomenBadgeClass(dark: boolean): string {
  return dark
    ? "bg-pink-500/18 text-pink-300"
    : "bg-pink-500/14 text-pink-700";
}

/**
 * Map FM27 DatabaseTableType enum values to our normalized entity kind strings.
 */
export function dbTableTypeToKind(tableType?: number): string {
  switch (tableType) {
    case 1:
      return "person";
    case 3:
    case 6:
      return "club";
    case 4:
      return "competition";
    case 5:
      return "nation";
    default:
      return "";
  }
}

/**
 * Client-side gender filter matching (`all` / `male` / `female`).
 */
export function matchesGenderFilter(
  item: GenderAwareEntity | null | undefined,
  filter: GenderFilter
): boolean {
  if (filter === "all") return true;
  if (!item) return false;
  const isWomen = inferIsWomenEntity(item);
  return filter === "female" ? isWomen : !isWomen;
}
