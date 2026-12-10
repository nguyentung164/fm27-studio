import { describe, expect, it } from "vitest";
import type {
  DbSearchResult,
  EditorTableDetail,
  EditorTableRow,
  FieldItem,
} from "../../types";
import {
  buildTableBaselineKey,
  buildTableRestorePlan,
  captureTableBaseline,
  computeTableSnapshotDiff,
  extractTableSessionPrefix,
  isRecordAlreadyInTable,
  parseDbRefKey,
} from "../tableSnapshot";

function makeCell(
  overrides: Partial<FieldItem> & { id: string; name: string }
): FieldItem {
  return {
    group: "Table",
    path: "Table",
    kind: "number",
    value: "10",
    displayValue: "10",
    isReadOnly: false,
    stableKey: `Table::${overrides.name}`,
    ...overrides,
  };
}

function makeRow(
  overrides: Partial<EditorTableRow> & { rowId: string; index: number }
): EditorTableRow {
  return {
    rowName: "",
    rowString: "",
    isReadOnly: false,
    cells: [],
    ...overrides,
  };
}

function makeTable(
  overrides: Partial<EditorTableDetail> = {}
): EditorTableDetail {
  return {
    ok: true,
    id: "s10_t2",
    name: "Ngôn ngữ",
    path: "General > Languages",
    dbTableType: 8,
    allowSort: true,
    isReadOnly: false,
    columns: ["Ngôn ngữ", "Mức độ"],
    rows: [],
    ...overrides,
  };
}

describe("extractTableSessionPrefix & buildTableBaselineKey", () => {
  it("extracts s<N>_ session prefix or falls back cleanly", () => {
    expect(extractTableSessionPrefix("s42_t7")).toBe("s42_");
    expect(extractTableSessionPrefix("S9_t0")).toBe("s9_");
    expect(extractTableSessionPrefix("custom_table")).toBe("custom_table");
    expect(extractTableSessionPrefix("")).toBe("default");
  });

  it("prefers explicit entityKey and falls back to session prefix", () => {
    const detail = makeTable({
      id: "s15_t3",
      path: "Personal > Languages",
      name: "Languages",
    });
    expect(buildTableBaselineKey(detail, "person:12345")).toBe(
      "person:12345::Personal > Languages::Languages"
    );
    expect(buildTableBaselineKey(detail)).toBe(
      "s15_::Personal > Languages::Languages"
    );
  });
});

describe("parseDbRefKey", () => {
  it("parses dbr_<tt>_<idx>, dbr_<tt>_u_<uid>, and category-prefixed refKeys", () => {
    expect(parseDbRefKey("dbr_8_12")).toEqual({
      refKey: "dbr_8_12",
      dbTableType: 8,
      dbIndex: 12,
    });
    expect(parseDbRefKey("dbr_10_u_9001")).toEqual({
      refKey: "dbr_10_u_9001",
      dbTableType: 10,
      uid: 9001,
    });
    expect(parseDbRefKey("c_680_db_42")).toEqual({
      refKey: "c_680_db_42",
      dbTableType: 3,
      uid: 680,
      dbIndex: 42,
    });
    expect(parseDbRefKey("p_db_55")).toEqual({
      refKey: "p_db_55",
      dbTableType: 1,
      dbIndex: 55,
    });
    expect(parseDbRefKey("nat_90")).toEqual({
      refKey: "nat_90",
      dbTableType: 10,
      uid: 90,
    });
  });
});

describe("isRecordAlreadyInTable", () => {
  it("returns false for undefined or empty tables", () => {
    const item: DbSearchResult = {
      refKey: "dbr_8_12",
      uid: 0,
      name: "Tiếng Anh",
      tableType: 8,
      dbIndex: 12,
    };
    expect(isRecordAlreadyInTable(item, undefined)).toBe(false);
    expect(isRecordAlreadyInTable(item, makeTable({ rows: [] }))).toBe(false);
  });

  it("matches by exact refKey (case-insensitive)", () => {
    const detail = makeTable({
      rows: [
        makeRow({
          rowId: "r0",
          index: 0,
          rowName: "English",
          rowRecordRefKey: "DBR_8_12",
          rowRecordTableType: 8,
        }),
      ],
    });
    const item: DbSearchResult = {
      refKey: "dbr_8_12",
      uid: 0,
      name: "Tiếng Anh",
      tableType: 8,
      dbIndex: 12,
    };
    expect(isRecordAlreadyInTable(item, detail)).toBe(true);
  });

  it("matches by normalized tableType+dbIndex across dbr_<tt>_<idx> and entity refKeys", () => {
    const detail = makeTable({
      dbTableType: 3,
      rows: [
        makeRow({
          rowId: "r0",
          index: 0,
          rowName: "Arsenal",
          rowRecordRefKey: "c_680_db_42",
          rowRecordTableType: 3,
        }),
        makeRow({
          rowId: "r1",
          index: 1,
          rowName: "Chelsea",
          rowRecordRefKey: "dbr_3_99",
          rowRecordTableType: 3,
        }),
      ],
    });

    // Search result using dbr_3_42 matches c_680_db_42 via 3:42
    expect(
      isRecordAlreadyInTable(
        {
          refKey: "dbr_3_42",
          uid: 0,
          name: "Arsenal FC",
          tableType: 3,
          dbIndex: 42,
        },
        detail
      )
    ).toBe(true);

    // Search result using c_680 (uid only) matches c_680_db_42 via 3:u:680
    expect(
      isRecordAlreadyInTable(
        {
          refKey: "c_680",
          uid: 680,
          name: "The Gunners",
          tableType: 3,
        },
        detail
      )
    ).toBe(true);

    // Search result with explicit dbIndex: 99 and different refKey matches dbr_3_99
    expect(
      isRecordAlreadyInTable(
        {
          refKey: "c_630_db_99",
          uid: 630,
          name: "Chelsea FC",
          tableType: 3,
          dbIndex: 99,
        },
        detail
      )
    ).toBe(true);

    // Non-matching club returns false
    expect(
      isRecordAlreadyInTable(
        {
          refKey: "c_676_db_15",
          uid: 676,
          name: "Liverpool",
          tableType: 3,
          dbIndex: 15,
        },
        detail
      )
    ).toBe(false);
  });

  it("matches by rowName, rowString, and DB-record cell displayValue case- and diacritic-insensitively", () => {
    const detail = makeTable({
      dbTableType: 8,
      rows: [
        makeRow({
          rowId: "r0",
          index: 0,
          rowName: "Tiếng Việt",
          rowString: "Tiếng Việt (Bản ngữ)",
        }),
        makeRow({
          rowId: "r1",
          index: 1,
          rowName: "Dòng 2",
          rowString: "Đức",
        }),
        makeRow({
          rowId: "r2",
          index: 2,
          rowName: "Dòng 3",
          rowString: "Ngôn ngữ phụ",
          cells: [
            makeCell({
              id: "c_lang",
              name: "Ngôn ngữ",
              kind: "dbrecord",
              semanticType: "dbrecord",
              dbTableType: 8,
              value: "Tiếng Pháp",
              displayValue: "Tiếng Pháp",
            }),
          ],
        }),
      ],
    });

    // Matches rowName diacritic/case-insensitively
    expect(
      isRecordAlreadyInTable(
        {
          refKey: "dbr_8_90",
          uid: 0,
          name: "tieng viet",
          tableType: 8,
          dbIndex: 90,
        },
        detail
      )
    ).toBe(true);

    // Matches rowString with Vietnamese đ -> d
    expect(
      isRecordAlreadyInTable(
        {
          refKey: "dbr_8_14",
          uid: 0,
          name: "duc",
          tableType: 8,
          dbIndex: 14,
        },
        detail
      )
    ).toBe(true);

    // Matches DB-record cell displayValue
    expect(
      isRecordAlreadyInTable(
        {
          refKey: "dbr_8_33",
          uid: 0,
          name: "TIENG PHAP",
          tableType: 8,
          dbIndex: 33,
        },
        detail
      )
    ).toBe(true);

    // Unrelated language does not match
    expect(
      isRecordAlreadyInTable(
        {
          refKey: "dbr_8_50",
          uid: 0,
          name: "Tiếng Nhật",
          tableType: 8,
          dbIndex: 50,
        },
        detail
      )
    ).toBe(false);
  });

  it("does not falsely flag distinct records with the same name when concrete IDs conflict", () => {
    const detail = makeTable({
      dbTableType: 1,
      rows: [
        makeRow({
          rowId: "r0",
          index: 0,
          rowName: "João Silva",
          rowRecordRefKey: "p_1001_db_10",
          rowRecordTableType: 1,
        }),
      ],
    });

    // Different person with same name has conflicting uid & dbIndex
    expect(
      isRecordAlreadyInTable(
        {
          refKey: "p_2002_db_99",
          uid: 2002,
          name: "Joao Silva",
          tableType: 1,
          dbIndex: 99,
        },
        detail
      )
    ).toBe(false);
  });

  it("ignores DB-record cells of a different dbTableType and placeholder names", () => {
    const detail = makeTable({
      dbTableType: 3,
      rows: [
        makeRow({
          rowId: "r0",
          index: 0,
          rowName: "—",
          cells: [
            makeCell({
              id: "c_nat",
              name: "Quốc gia",
              kind: "dbrecord",
              dbTableType: 10, // Nation, NOT Club (3)
              value: "England",
              displayValue: "England",
            }),
          ],
        }),
      ],
    });

    expect(
      isRecordAlreadyInTable(
        {
          refKey: "c_500_db_10",
          uid: 500,
          name: "England",
          tableType: 3,
          dbIndex: 10,
        },
        detail
      )
    ).toBe(false);

    expect(
      isRecordAlreadyInTable(
        {
          refKey: "c_501_db_11",
          uid: 501,
          name: "—",
          tableType: 3,
          dbIndex: 11,
        },
        detail
      )
    ).toBe(false);
  });
});

describe("captureTableBaseline & computeTableSnapshotDiff", () => {
  it("reports no changes on an unchanged table (including boolean & color formatting variants)", () => {
    const initial = makeTable({
      rows: [
        makeRow({
          rowId: "r0",
          index: 0,
          rowName: "Tiếng Anh",
          rowRecordRefKey: "dbr_8_1",
          rowRecordTableType: 8,
          cells: [
            makeCell({
              id: "f0",
              name: "Mức độ",
              kind: "number",
              value: "20",
              displayValue: "20",
            }),
            makeCell({
              id: "f1",
              name: "Bản ngữ",
              kind: "boolean",
              semanticType: "boolean",
              value: "True",
              displayValue: "Bật",
            }),
            makeCell({
              id: "f2",
              name: "Màu",
              kind: "color",
              semanticType: "color",
              value: "RGBA(255, 0, 128, 255)",
              displayValue: "#FF0080",
            }),
          ],
        }),
      ],
    });

    const baseline = captureTableBaseline(initial);

    // Reloaded table with normalized boolean/hex representations & fresh IDs
    const reloaded = makeTable({
      rows: [
        makeRow({
          rowId: "r0_new",
          index: 0,
          rowName: "Tiếng Anh",
          rowRecordRefKey: "dbr_8_1",
          rowRecordTableType: 8,
          cells: [
            makeCell({
              id: "f0_new",
              name: "Mức độ",
              kind: "number",
              value: "20",
              displayValue: "20",
            }),
            makeCell({
              id: "f1_new",
              name: "Bản ngữ",
              kind: "boolean",
              semanticType: "boolean",
              value: "true",
              displayValue: "Bật",
            }),
            makeCell({
              id: "f2_new",
              name: "Màu",
              kind: "color",
              semanticType: "color",
              value: "#ff0080",
              displayValue: "#FF0080",
            }),
          ],
        }),
      ],
    });

    const diff = computeTableSnapshotDiff(baseline, reloaded);
    expect(diff.hasChanges).toBe(false);
    expect(diff.totalChanges).toBe(0);
    expect(diff.addedRowIndices).toEqual([]);
    expect(diff.missingRecords).toEqual([]);
    expect(diff.modifiedCells).toEqual([]);
  });

  it("detects added rows, deleted DB rows, and modified editable cells while ignoring readonly & dbrecord cells", () => {
    const initial = makeTable({
      rows: [
        makeRow({
          rowId: "r0",
          index: 0,
          rowName: "Tiếng Anh",
          rowRecordRefKey: "dbr_8_1",
          rowRecordTableType: 8,
          cells: [
            makeCell({
              id: "c0_db",
              name: "Ngôn ngữ",
              kind: "dbrecord",
              semanticType: "dbrecord",
              value: "Tiếng Anh",
              displayValue: "Tiếng Anh",
            }),
            makeCell({
              id: "c0_lvl",
              name: "Mức độ",
              kind: "number",
              value: "20",
              displayValue: "20",
            }),
            makeCell({
              id: "c0_ro",
              name: "Chỉ đọc",
              kind: "string",
              value: "orig",
              displayValue: "orig",
              isReadOnly: true,
            }),
          ],
        }),
        makeRow({
          rowId: "r1",
          index: 1,
          rowName: "Tiếng Pháp",
          rowRecordRefKey: "dbr_8_2",
          rowRecordTableType: 8,
          cells: [
            makeCell({
              id: "c1_lvl",
              name: "Mức độ",
              kind: "number",
              value: "15",
              displayValue: "15",
            }),
          ],
        }),
      ],
    });

    const baseline = captureTableBaseline(initial);

    // Current state:
    // - Tiếng Pháp (dbr_8_2) was deleted
    // - Tiếng Tây Ban Nha (dbr_8_3) was added at index 0
    // - Tiếng Anh (dbr_8_1) shifted to index 1, Mức độ changed 20 -> 12, readonly & dbrecord also changed
    // - Tiếng Đức (dbr_8_4) was added at index 2
    const current = makeTable({
      rows: [
        makeRow({
          rowId: "r_es",
          index: 0,
          rowName: "Tiếng Tây Ban Nha",
          rowRecordRefKey: "dbr_8_3",
          rowRecordTableType: 8,
        }),
        makeRow({
          rowId: "r_en_shifted",
          index: 1,
          rowName: "Tiếng Anh",
          rowRecordRefKey: "dbr_8_1",
          rowRecordTableType: 8,
          cells: [
            makeCell({
              id: "c0_db_now",
              name: "Ngôn ngữ",
              kind: "dbrecord",
              semanticType: "dbrecord",
              value: "English UK",
              displayValue: "English UK",
            }),
            makeCell({
              id: "c0_lvl_now",
              name: "Mức độ",
              kind: "number",
              value: "12",
              displayValue: "12",
            }),
            makeCell({
              id: "c0_ro_now",
              name: "Chỉ đọc",
              kind: "string",
              value: "mutated_ro",
              displayValue: "mutated_ro",
              isReadOnly: true,
            }),
          ],
        }),
        makeRow({
          rowId: "r_de",
          index: 2,
          rowName: "Tiếng Đức",
          rowRecordRefKey: "dbr_8_4",
          rowRecordTableType: 8,
        }),
      ],
    });

    const diff = computeTableSnapshotDiff(baseline, current);
    expect(diff.hasChanges).toBe(true);
    expect(diff.addedRowIndices).toEqual([0, 2]);
    expect(diff.missingRecords).toHaveLength(1);
    expect(diff.missingRecords[0]).toMatchObject({
      rowName: "Tiếng Pháp",
      rowRecordRefKey: "dbr_8_2",
      dbTableType: 8,
      dbIndex: 2,
      canAutoRestore: true,
    });
    expect(diff.modifiedCells).toHaveLength(1);
    expect(diff.modifiedCells[0]).toMatchObject({
      rowIndex: 1,
      rowId: "r_en_shifted",
      cellId: "c0_lvl_now",
      cellName: "Mức độ",
      previousValue: "20",
      currentValue: "12",
    });
    expect(diff.totalChanges).toBe(4);
  });

  it("handles duplicated rows with 1-to-1 matching so the extra duplicate is flagged as added", () => {
    const initial = makeTable({
      rows: [
        makeRow({
          rowId: "r0",
          index: 0,
          rowName: "Tiếng Anh",
          rowRecordRefKey: "dbr_8_1",
        }),
      ],
    });
    const baseline = captureTableBaseline(initial);

    const duplicated = makeTable({
      rows: [
        makeRow({
          rowId: "r0",
          index: 0,
          rowName: "Tiếng Anh",
          rowRecordRefKey: "dbr_8_1",
        }),
        makeRow({
          rowId: "r1",
          index: 1,
          rowName: "Tiếng Anh",
          rowRecordRefKey: "dbr_8_1",
        }),
      ],
    });

    const diff = computeTableSnapshotDiff(baseline, duplicated);
    expect(diff.addedRowIndices).toEqual([1]);
    expect(diff.missingRecords).toEqual([]);
    expect(diff.totalChanges).toBe(1);
  });
});

describe("buildTableRestorePlan", () => {
  it("orders deletes in strictly descending rowIndex, followed by missing DB re-adds, then cell restorations", () => {
    const initial = makeTable({
      rows: [
        makeRow({
          rowId: "r0",
          index: 0,
          rowName: "Tiếng Anh",
          rowRecordRefKey: "dbr_8_1",
          cells: [
            makeCell({ id: "c0", name: "Mức độ", value: "20", displayValue: "20" }),
          ],
        }),
        makeRow({
          rowId: "r1",
          index: 1,
          rowName: "Tiếng Pháp",
          rowRecordRefKey: "dbr_8_2",
          cells: [
            makeCell({ id: "c1", name: "Mức độ", value: "16", displayValue: "16" }),
          ],
        }),
        makeRow({
          rowId: "r2",
          index: 2,
          rowName: "Tiếng Ý",
          rowRecordRefKey: "dbr_8_5",
        }),
      ],
    });

    const baseline = captureTableBaseline(initial);

    // Current has:
    // idx 0: Added A (dbr_8_10)
    // idx 1: Tiếng Anh (dbr_8_1) with Mức độ edited 20 -> 5
    // idx 2: Added B (dbr_8_11)
    // idx 3: Added C (dbr_8_12)
    // Missing: Tiếng Pháp (dbr_8_2) and Tiếng Ý (dbr_8_5)
    const current = makeTable({
      rows: [
        makeRow({
          rowId: "cur_0",
          index: 0,
          rowName: "Added A",
          rowRecordRefKey: "dbr_8_10",
        }),
        makeRow({
          rowId: "cur_1",
          index: 1,
          rowName: "Tiếng Anh",
          rowRecordRefKey: "dbr_8_1",
          cells: [
            makeCell({
              id: "cur_c1",
              name: "Mức độ",
              value: "5",
              displayValue: "5",
            }),
          ],
        }),
        makeRow({
          rowId: "cur_2",
          index: 2,
          rowName: "Added B",
          rowRecordRefKey: "dbr_8_11",
        }),
        makeRow({
          rowId: "cur_3",
          index: 3,
          rowName: "Added C",
          rowRecordRefKey: "dbr_8_12",
        }),
      ],
    });

    const plan = buildTableRestorePlan(baseline, current);

    // 1. Delete steps in descending index order: 3 -> 2 -> 0
    expect(plan.deleteSteps.map((s) => s.rowIndex)).toEqual([3, 2, 0]);
    expect(plan.deleteSteps.map((s) => s.rowId)).toEqual([
      "cur_3",
      "cur_2",
      "cur_0",
    ]);

    // 2. Re-add missing DB records in baseline order
    expect(plan.addSteps).toEqual([
      {
        kind: "add_record",
        recordRefKey: "dbr_8_2",
        dbTableType: 8,
        dbIndex: 2,
        label: "Tiếng Pháp",
        baselineRowIndex: 1,
      },
      {
        kind: "add_record",
        recordRefKey: "dbr_8_5",
        dbTableType: 8,
        dbIndex: 5,
        label: "Tiếng Ý",
        baselineRowIndex: 2,
      },
    ]);

    // 3. Cell restoration steps
    expect(plan.cellSteps).toHaveLength(1);
    expect(plan.cellSteps[0]).toMatchObject({
      kind: "set_cell",
      rowIndex: 1,
      rowId: "cur_1",
      cellId: "cur_c1",
      cellName: "Mức độ",
      targetValue: "20",
    });

    // Combined steps order: delete_row -> add_record -> set_cell
    expect(plan.steps.map((s) => s.kind)).toEqual([
      "delete_row",
      "delete_row",
      "delete_row",
      "add_record",
      "add_record",
      "set_cell",
    ]);
    expect(plan.manualNotes).toEqual([]);
  });

  it("handles non-DB-keyed tables gracefully (deletes extra rows, restores cells, notes missing manual rows)", () => {
    const initial = makeTable({
      id: "s5_t1",
      name: "Tài trợ",
      path: "Finances > Sponsorship",
      dbTableType: -1,
      rows: [
        makeRow({
          rowId: "sp0",
          index: 0,
          rowName: "Áo đấu chính",
          cells: [
            makeCell({
              id: "sp0_amt",
              name: "Giá trị",
              kind: "cash",
              value: "5000000",
              displayValue: "£5.00M",
            }),
          ],
        }),
        makeRow({
          rowId: "sp1",
          index: 1,
          rowName: "Sân tập",
          cells: [
            makeCell({
              id: "sp1_amt",
              name: "Giá trị",
              kind: "cash",
              value: "1200000",
              displayValue: "£1.20M",
            }),
          ],
        }),
      ],
    });

    const baseline = captureTableBaseline(initial);

    // User deleted "Sân tập", edited "Áo đấu chính" to 9000000, and added a new row "Biển quảng cáo"
    const current = makeTable({
      id: "s5_t1",
      name: "Tài trợ",
      path: "Finances > Sponsorship",
      dbTableType: -1,
      rows: [
        makeRow({
          rowId: "sp0_now",
          index: 0,
          rowName: "Áo đấu chính",
          cells: [
            makeCell({
              id: "sp0_amt_now",
              name: "Giá trị",
              kind: "cash",
              value: "9000000",
              displayValue: "£9.00M",
            }),
          ],
        }),
        makeRow({
          rowId: "sp_new",
          index: 1,
          rowName: "Biển quảng cáo",
          cells: [
            makeCell({
              id: "sp_new_amt",
              name: "Giá trị",
              kind: "cash",
              value: "300000",
              displayValue: "£300K",
            }),
          ],
        }),
      ],
    });

    // Wait: index 1 was unmatched by name ("Sân tập" vs "Biển quảng cáo") — check positional fallback vs name!
    // Actually in current above, sp0 matched by name; sp1 (baseline idx 1) and sp_new (current idx 1) share index 1!
    // Verify how in-place rename vs delete+add behaves, and also test pure deletion (0 extra rows):
    const deletedOnly = makeTable({
      id: "s5_t1",
      name: "Tài trợ",
      path: "Finances > Sponsorship",
      dbTableType: -1,
      rows: [
        makeRow({
          rowId: "sp0_now",
          index: 0,
          rowName: "Áo đấu chính",
          cells: [
            makeCell({
              id: "sp0_amt_now",
              name: "Giá trị",
              kind: "cash",
              value: "9000000",
              displayValue: "£9.00M",
            }),
          ],
        }),
      ],
    });

    const planDeleted = buildTableRestorePlan(baseline, deletedOnly);
    expect(planDeleted.deleteSteps).toEqual([]);
    expect(planDeleted.addSteps).toEqual([]);
    expect(planDeleted.cellSteps).toHaveLength(1);
    expect(planDeleted.cellSteps[0]).toMatchObject({
      cellId: "sp0_amt_now",
      targetValue: "5000000",
    });
    expect(planDeleted.manualNotes).toHaveLength(1);
    expect(planDeleted.manualNotes[0]).toContain("Sân tập");

    // And adding extra rows at the end of a non-DB table deletes them in descending order
    const addedExtra = makeTable({
      id: "s5_t1",
      name: "Tài trợ",
      path: "Finances > Sponsorship",
      dbTableType: -1,
      rows: [
        ...initial.rows,
        makeRow({ rowId: "sp2", index: 2, rowName: "Thêm 1" }),
        makeRow({ rowId: "sp3", index: 3, rowName: "Thêm 2" }),
      ],
    });

    const planAdded = buildTableRestorePlan(baseline, addedExtra);
    expect(planAdded.deleteSteps.map((s) => s.rowIndex)).toEqual([3, 2]);
    expect(planAdded.addSteps).toEqual([]);
    expect(planAdded.manualNotes).toEqual([]);

    // Ensure current with in-place edit on index 1 also restores its modified cell cleanly
    const planEditedIdx1 = buildTableRestorePlan(baseline, current);
    expect(planEditedIdx1.cellSteps.map((s) => s.targetValue)).toEqual([
      "5000000",
      "1200000",
    ]);
  });

  it("supports two-phase cell restoration after a deleted DB row is re-added with default cell values", () => {
    const initial = makeTable({
      rows: [
        makeRow({
          rowId: "r0",
          index: 0,
          rowName: "Tiếng Pháp",
          rowRecordRefKey: "dbr_8_2",
          cells: [
            makeCell({
              id: "c_orig",
              name: "Mức độ",
              value: "18",
              displayValue: "18",
            }),
          ],
        }),
      ],
    });
    const baseline = captureTableBaseline(initial);

    // Phase 1: table was cleared to 0 rows
    const cleared = makeTable({ rows: [] });
    const phase1Plan = buildTableRestorePlan(baseline, cleared);
    expect(phase1Plan.deleteSteps).toEqual([]);
    expect(phase1Plan.addSteps).toHaveLength(1);
    expect(phase1Plan.addSteps[0].recordRefKey).toBe("dbr_8_2");

    // Phase 2: after add_record + table refresh, FM27 added Tiếng Pháp with default Mức độ = 10
    const afterReAdd = makeTable({
      rows: [
        makeRow({
          rowId: "r0_readded",
          index: 0,
          rowName: "Tiếng Pháp",
          rowRecordRefKey: "dbr_8_2",
          cells: [
            makeCell({
              id: "c_fresh_handle",
              name: "Mức độ",
              value: "10",
              displayValue: "10",
            }),
          ],
        }),
      ],
    });
    const phase2Plan = buildTableRestorePlan(baseline, afterReAdd);
    expect(phase2Plan.deleteSteps).toEqual([]);
    expect(phase2Plan.addSteps).toEqual([]);
    expect(phase2Plan.cellSteps).toHaveLength(1);
    expect(phase2Plan.cellSteps[0]).toMatchObject({
      rowId: "r0_readded",
      cellId: "c_fresh_handle",
      targetValue: "18",
    });
  });

  it("handles empty baseline with added rows and read-only table edge cases", () => {
    const emptyBaseline = captureTableBaseline(makeTable({ rows: [] }));
    const withAdded = makeTable({
      rows: [
        makeRow({ rowId: "r0", index: 0, rowName: "A", rowRecordRefKey: "dbr_8_1" }),
        makeRow({ rowId: "r1", index: 1, rowName: "B", rowRecordRefKey: "dbr_8_2" }),
      ],
    });
    const plan = buildTableRestorePlan(emptyBaseline, withAdded);
    expect(plan.deleteSteps.map((s) => s.rowIndex)).toEqual([1, 0]);
    expect(plan.addSteps).toEqual([]);
    expect(plan.cellSteps).toEqual([]);

    // Read-only current table emits zero cell restoration steps
    const roBaseline = captureTableBaseline(
      makeTable({
        rows: [
          makeRow({
            rowId: "r0",
            index: 0,
            rowName: "A",
            rowRecordRefKey: "dbr_8_1",
            cells: [makeCell({ id: "c0", name: "Mức độ", value: "20" })],
          }),
        ],
      })
    );
    const roCurrent = makeTable({
      isReadOnly: true,
      rows: [
        makeRow({
          rowId: "r0",
          index: 0,
          rowName: "A",
          rowRecordRefKey: "dbr_8_1",
          cells: [makeCell({ id: "c0", name: "Mức độ", value: "5" })],
        }),
      ],
    });
    const roPlan = buildTableRestorePlan(roBaseline, roCurrent);
    expect(roPlan.cellSteps).toEqual([]);
  });
});
