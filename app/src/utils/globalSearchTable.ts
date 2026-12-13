import type { GlobalSearchResult, ScanEntityType, ScanItem } from "../types";
import { effectivePotential } from "./fieldMeta";
import {
  compareNullableNumber,
  compareNullableString,
  type SortDirection,
} from "./tableSort";

// ---------------------------------------------------------------------------
// "Tìm nhanh" (Database → global search) result table helpers.
//
// `/api/search` only returns { refKey, uid, name, kind, isFemale }. Every
// search refKey embeds the DB table index (`p_<uid>_db_<idx>`), and
// `/api/scan?type=<kind>&start=<idx>&count=1` returns the full ScanItem for
// exactly that record (position, age, nationality, club, CA/PA, reputation)
// in ~100–180ms — read-only, no IGE entity load. Rows are enriched lazily.
// ---------------------------------------------------------------------------

export type GlobalSearchSortKey =
  | "name"
  | "kind"
  | "position"
  | "age"
  | "nationality"
  | "club"
  | "ca"
  | "pa"
  | "reputation"
  | "uid";

export interface GlobalSearchRow {
  result: GlobalSearchResult;
  /** Scan detail for the record, `null` when lookup failed, `undefined` while pending. */
  detail?: ScanItem | null;
  /** Original search rank (relevance order from the bridge). */
  rank: number;
}

/** Extracts the DB table index from a bridge refKey such as `p_123_db_456`. */
export function parseRefKeyDbIndex(refKey: string | null | undefined): number | null {
  const m = /_db_(\d+)$/.exec((refKey ?? "").trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) && n >= 0 ? n : null;
}

/** Maps a global-search kind to the `/api/scan` table type (or null when unsupported). */
export function scanTypeForSearchKind(kind: string | undefined): ScanEntityType | null {
  switch (kind) {
    case "person":
    case "player":
    case "staff":
      return "person";
    case "club":
      return "club";
    case "competition":
      return "competition";
    case "nation":
      return "nation";
    default:
      return null;
  }
}

/** True when a scan item is the same DB record as the search hit (guards against index drift). */
export function scanItemMatchesResult(
  item: ScanItem | null | undefined,
  result: GlobalSearchResult
): boolean {
  if (!item) return false;
  if (item.refKey && result.refKey) return item.refKey === result.refKey;
  return item.uid > 0 && item.uid === result.uid;
}

function positiveOrNull(v: number | undefined | null): number | null {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

/** Display kind: refines generic "person" into "player"/"staff" once enriched. */
export function resolveRowKind(row: GlobalSearchRow): string {
  const d = row.detail;
  if (row.result.kind === "person" && d) {
    if (d.kind === "player" || d.kind === "staff") return d.kind;
    if (d.isPlayer) return "player";
    if (d.isNonPlayer) return "staff";
  }
  return row.result.kind;
}

/** Positions are only meaningful for players (staff carry ex-player ratings). */
export function rowPosition(row: GlobalSearchRow): string {
  const d = row.detail;
  if (!d) return "";
  if (resolveRowKind(row) === "staff") return "";
  return (d.position ?? "").trim();
}

export function rowClubName(row: GlobalSearchRow): string {
  return (row.detail?.clubName ?? "").trim();
}

export function compareGlobalSearchRows(
  a: GlobalSearchRow,
  b: GlobalSearchRow,
  key: GlobalSearchSortKey,
  dir: SortDirection
): number {
  switch (key) {
    case "name":
      return compareNullableString(a.result.name, b.result.name, dir);
    case "kind":
      return compareNullableString(resolveRowKind(a), resolveRowKind(b), dir);
    case "position":
      return compareNullableString(rowPosition(a), rowPosition(b), dir);
    case "age":
      return compareNullableNumber(
        positiveOrNull(a.detail?.age),
        positiveOrNull(b.detail?.age),
        dir
      );
    case "nationality":
      return compareNullableString(
        a.detail?.nationality,
        b.detail?.nationality,
        dir
      );
    case "club":
      return compareNullableString(rowClubName(a), rowClubName(b), dir);
    case "ca":
      return compareNullableNumber(
        positiveOrNull(a.detail?.ca),
        positiveOrNull(b.detail?.ca),
        dir
      );
    case "pa":
      // Dynamic PA (-1..-10) is mapped to its effective value.
      return compareNullableNumber(
        a.detail?.pa ? positiveOrNull(effectivePotential(a.detail.pa)) : null,
        b.detail?.pa ? positiveOrNull(effectivePotential(b.detail.pa)) : null,
        dir
      );
    case "reputation":
      return compareNullableNumber(
        positiveOrNull(a.detail?.reputation),
        positiveOrNull(b.detail?.reputation),
        dir
      );
    case "uid":
      return compareNullableNumber(a.result.uid, b.result.uid, dir);
  }
}
