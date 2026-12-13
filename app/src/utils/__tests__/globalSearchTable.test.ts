import { describe, expect, it } from "vitest";
import type { GlobalSearchResult, ScanItem } from "../../types";
import {
  compareGlobalSearchRows,
  parseRefKeyDbIndex,
  resolveRowKind,
  rowPosition,
  scanItemMatchesResult,
  scanTypeForSearchKind,
  type GlobalSearchRow,
} from "../globalSearchTable";

function result(over: Partial<GlobalSearchResult> = {}): GlobalSearchResult {
  return {
    refKey: "p_2000256231_db_42667",
    uid: 2000256231,
    name: "Lamine Yamal",
    kind: "person",
    ...over,
  };
}

function scan(over: Partial<ScanItem> = {}): ScanItem {
  return {
    index: 42667,
    kind: "player",
    refKey: "p_2000256231_db_42667",
    uid: 2000256231,
    name: "Lamine Yamal",
    ...over,
  };
}

function row(
  rank: number,
  detail: ScanItem | null | undefined,
  over: Partial<GlobalSearchResult> = {}
): GlobalSearchRow {
  return { rank, detail, result: result(over) };
}

describe("globalSearchTable — refKey helpers", () => {
  it("parses the DB index from bridge refKeys", () => {
    expect(parseRefKeyDbIndex("p_2000256231_db_42667")).toBe(42667);
    expect(parseRefKeyDbIndex("c_1708_db_1152")).toBe(1152);
    expect(parseRefKeyDbIndex("nat_34_db_0")).toBe(0);
    expect(parseRefKeyDbIndex("dbr_8_23")).toBeNull();
    expect(parseRefKeyDbIndex("")).toBeNull();
    expect(parseRefKeyDbIndex(undefined)).toBeNull();
  });

  it("maps search kinds to scan table types", () => {
    expect(scanTypeForSearchKind("person")).toBe("person");
    expect(scanTypeForSearchKind("staff")).toBe("person");
    expect(scanTypeForSearchKind("club")).toBe("club");
    expect(scanTypeForSearchKind("competition")).toBe("competition");
    expect(scanTypeForSearchKind("nation")).toBe("nation");
    expect(scanTypeForSearchKind("national_team")).toBeNull();
    expect(scanTypeForSearchKind(undefined)).toBeNull();
  });

  it("only accepts scan items for the same record", () => {
    expect(scanItemMatchesResult(scan(), result())).toBe(true);
    expect(
      scanItemMatchesResult(scan({ refKey: "p_1_db_42667", uid: 1 }), result())
    ).toBe(false);
    expect(scanItemMatchesResult(null, result())).toBe(false);
  });
});

describe("globalSearchTable — row kind & position", () => {
  it("refines person into player/staff once enriched", () => {
    expect(resolveRowKind(row(0, undefined))).toBe("person");
    expect(resolveRowKind(row(0, scan({ kind: "player" })))).toBe("player");
    expect(resolveRowKind(row(0, scan({ kind: "staff" })))).toBe("staff");
    expect(resolveRowKind(row(0, null, { kind: "club" }))).toBe("club");
  });

  it("hides positions for staff", () => {
    expect(rowPosition(row(0, scan({ position: "M/AM (R)" })))).toBe("M/AM (R)");
    expect(
      rowPosition(row(0, scan({ kind: "staff", position: "D (C)" })))
    ).toBe("");
  });
});

describe("globalSearchTable — compareGlobalSearchRows", () => {
  const a = row(0, scan({ ca: 180, pa: 195, age: 19, nationality: "Spanish", clubName: "Barcelona" }));
  const b = row(1, scan({ ca: 150, pa: -9, age: 23, nationality: "German", clubName: "" }), {
    name: "Jamal Musiala",
    uid: 28124579,
    refKey: "p_28124579_db_9852",
  });
  const pending = row(2, undefined, { name: "Alpha", uid: 1, refKey: "p_1_db_1" });

  it("sorts numbers both ways and keeps missing values last", () => {
    const byCaDesc = [pending, b, a].sort((x, y) => compareGlobalSearchRows(x, y, "ca", "desc"));
    expect(byCaDesc.map((r) => r.rank)).toEqual([0, 1, 2]);
    const byCaAsc = [pending, a, b].sort((x, y) => compareGlobalSearchRows(x, y, "ca", "asc"));
    expect(byCaAsc.map((r) => r.rank)).toEqual([1, 0, 2]);
  });

  it("sorts strings with blanks last", () => {
    const byClub = [b, a].sort((x, y) => compareGlobalSearchRows(x, y, "club", "asc"));
    expect(byClub[0].rank).toBe(0);
    const byName = [a, b, pending].sort((x, y) => compareGlobalSearchRows(x, y, "name", "asc"));
    expect(byName.map((r) => r.result.name)).toEqual(["Alpha", "Jamal Musiala", "Lamine Yamal"]);
  });

  it("uses effective PA for dynamic potentials and returns 0 on ties", () => {
    // -9 maps to an effective PA well below 195 but above 0.
    expect(compareGlobalSearchRows(a, b, "pa", "desc")).toBeLessThan(0);
    expect(compareGlobalSearchRows(a, a, "age", "asc")).toBe(0);
  });
});
