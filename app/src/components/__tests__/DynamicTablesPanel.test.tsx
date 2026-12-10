import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type {
  EditorTableDetail,
  EditorTableSummary,
  FieldItem,
} from "../../types";
import { getDbTableTypeLabel } from "../../utils/fieldMeta";
import {
  buildTableRestorePlan,
  captureTableBaseline,
  computeTableSnapshotDiff,
  isRecordAlreadyInTable,
} from "../../utils/tableSnapshot";
import { cleanPathLabel } from "../../utils/text";
import {
  DynamicTablesPanel,
  type DynamicTablesPanelProps,
} from "../DynamicTablesPanel";

function makeTableSummary(
  overrides: Partial<EditorTableSummary> = {}
): EditorTableSummary {
  return {
    id: "s1_t1",
    path: "Cá nhân > Ngôn ngữ",
    name: "Ngôn ngữ bổ sung",
    dbTableType: 8,
    allowSort: true,
    isReadOnly: false,
    rowCount: 1,
    columns: ["Ngôn ngữ", "Mức độ"],
    ...overrides,
  };
}

function makeBaseProps(
  overrides: Partial<DynamicTablesPanelProps> = {}
): DynamicTablesPanelProps {
  return {
    tables: [makeTableSummary()],
    dark: true,
    connected: true,
    currencySymbol: "£",
    entityKey: "person:1001",
    entityKind: "person",
    onLoadTable: vi.fn(),
    onMutateTableRow: vi.fn(),
    onSearchDbRecords: vi.fn(),
    onSetDbRecordField: vi.fn(),
    onSetTableCellField: vi.fn(),
    onChangeCellField: vi.fn(),
    ...overrides,
  };
}

function makeCell(
  overrides: Partial<FieldItem> & { id: string; name: string }
): FieldItem {
  return {
    group: "Table",
    path: "Cá nhân > Ngôn ngữ",
    kind: "number",
    value: "10",
    displayValue: "10",
    isReadOnly: false,
    stableKey: `Cá nhân > Ngôn ngữ::${overrides.name}`,
    ...overrides,
  };
}

describe("DynamicTablesPanel", () => {
  it("renders the Vietnamese empty state when tables is empty", () => {
    const html = renderToStaticMarkup(
      <DynamicTablesPanel {...makeBaseProps({ tables: [] })} />
    );

    expect(html).toContain("Không có bảng dữ liệu động");
    expect(html).toContain("ngôn ngữ");
    expect(html).not.toContain("Bảng dữ liệu</span>");
    expect(html).not.toContain("Thêm dòng");
  });

  it("renders table list items, DB type badges, row count, and action toolbar cleanly", () => {
    const tables: EditorTableSummary[] = [
      makeTableSummary({
        id: "s1_t1",
        name: "Ngôn ngữ bổ sung",
        path: "Cá nhân > Ngôn ngữ",
        dbTableType: 8,
        rowCount: 1,
        allowSort: true,
        isReadOnly: false,
      }),
      makeTableSummary({
        id: "s1_t2",
        name: "Lịch sử chấn thương",
        path: "Thể lực > Chấn thương",
        dbTableType: 6,
        rowCount: 3,
        allowSort: false,
        isReadOnly: false,
      }),
      makeTableSummary({
        id: "s1_t3",
        name: "Điều khoản hợp đồng",
        path: "Hợp đồng > Điều khoản",
        dbTableType: 74, // sentinel non-DB table type should hide DB pill
        rowCount: 2,
        allowSort: false,
        isReadOnly: false,
      }),
    ];

    const html = renderToStaticMarkup(
      <DynamicTablesPanel {...makeBaseProps({ tables })} />
    );

    expect(html).toContain("Bảng dữ liệu");
    expect(html).toContain("Ngôn ngữ bổ sung");
    expect(html).toContain("Ngôn ngữ");
    expect(html).toContain("1 dòng");
    expect(html).toContain(cleanPathLabel("Cá nhân > Ngôn ngữ"));
    expect(html).toContain("Lịch sử chấn thương");
    expect(html).toContain("Chấn thương");
    expect(html).toContain("Điều khoản hợp đồng");
    expect(html).not.toContain("Bảng #74");

    // Editable toolbar buttons rendered and enabled
    expect(html).toContain("Thêm dòng");
    expect(html).toContain("Sắp xếp");
    expect(html).toContain("Tải lại");
    expect(html).not.toContain("Chỉ đọc");
    expect(html).not.toContain('placeholder="Lọc bảng..."');
  });

  it("renders table search filter when more than 6 tables are present", () => {
    const tables = Array.from({ length: 7 }, (_, i) =>
      makeTableSummary({
        id: `s1_t${i}`,
        name: `Bảng dữ liệu ${i + 1}`,
        path: `Mục ${i + 1}`,
        rowCount: i,
      })
    );

    const html = renderToStaticMarkup(
      <DynamicTablesPanel {...makeBaseProps({ tables })} />
    );

    expect(html).toContain('placeholder="Lọc bảng..."');
    expect(html).toContain(">7<");
  });

  it("hides add, sort, and clear controls and displays read-only badge for read-only tables", () => {
    const html = renderToStaticMarkup(
      <DynamicTablesPanel
        {...makeBaseProps({
          tables: [
            makeTableSummary({
              id: "s2_t1",
              name: "Ngôn ngữ bổ sung",
              dbTableType: 8,
              rowCount: 2,
              allowSort: true,
              isReadOnly: true,
            }),
          ],
        })}
      />
    );

    expect(html).toContain("Chỉ đọc");
    expect(html).toContain("2 dòng");
    expect(html).not.toContain("Thêm dòng");
    expect(html).not.toContain("Sắp xếp");
    expect(html).not.toContain("Xóa hết");
    // Reload button remains available
    expect(html).toContain("Tải lại");
  });

  it("handles offline (connected=false) state without crashing and disables write & reload buttons", () => {
    const darkHtml = renderToStaticMarkup(
      <DynamicTablesPanel {...makeBaseProps({ connected: false, dark: true })} />
    );
    const lightHtml = renderToStaticMarkup(
      <DynamicTablesPanel
        {...makeBaseProps({ connected: false, dark: false })}
      />
    );

    for (const html of [darkHtml, lightHtml]) {
      expect(html).toContain("Ngôn ngữ bổ sung");
      expect(html).toContain('title="Chưa kết nối FM27"');
      expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?Thêm dòng/);
      expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?Sắp xếp/);
      expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?Tải lại/);
    }
  });

  it("disables adding DB-keyed rows when onSearchDbRecords is not provided", () => {
    const html = renderToStaticMarkup(
      <DynamicTablesPanel
        {...makeBaseProps({
          connected: true,
          onSearchDbRecords: undefined,
        })}
      />
    );

    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[\s\S]*?Thêm dòng/);
  });

  it("never renders a broken cell-level 'Xóa' clear button for DB-record tables and keeps restore/diff row-scoped", () => {
    // 1) Component markup assertion: DB-keyed table with onSetDbRecordField + onSearchDbRecords
    const html = renderToStaticMarkup(
      <DynamicTablesPanel
        {...makeBaseProps({
          tables: [
            makeTableSummary({
              id: "s1_t1",
              name: "Ngôn ngữ bổ sung",
              dbTableType: 8,
              rowCount: 1,
            }),
          ],
        })}
      />
    );

    expect(html).not.toContain(">Xóa<");
    expect(html).not.toContain("Xóa ô");
    expect(getDbTableTypeLabel(8)).toBe("Ngôn ngữ");

    // 2) Helper integration: DB-record cells are excluded from scalar cell clear/restore mutations;
    //    removal & re-addition operate strictly at the row level (delete_row / add_record).
    const initialDetail: EditorTableDetail = {
      ok: true,
      id: "s1_t1",
      name: "Ngôn ngữ bổ sung",
      path: "Cá nhân > Ngôn ngữ",
      dbTableType: 8,
      allowSort: true,
      isReadOnly: false,
      columns: ["Ngôn ngữ", "Mức độ"],
      rows: [
        {
          rowId: "r0",
          index: 0,
          rowName: "Tiếng Anh",
          rowString: "Tiếng Anh (Lưu loát)",
          rowRecordRefKey: "dbr_8_7",
          rowRecordTableType: 8,
          isReadOnly: false,
          cells: [
            makeCell({
              id: "c_lang",
              name: "Ngôn ngữ",
              kind: "dbrecord",
              semanticType: "dbrecord",
              dbTableType: 8,
              value: "dbr_8_7",
              displayValue: "Tiếng Anh",
            }),
            makeCell({
              id: "c_prof",
              name: "Mức độ",
              kind: "number",
              value: "10",
              displayValue: "10",
            }),
          ],
        },
      ],
    };

    expect(
      isRecordAlreadyInTable(
        {
          refKey: "dbr_8_7",
          uid: 0,
          name: "Tieng Anh",
          tableType: 8,
          dbIndex: 7,
        },
        initialDetail
      )
    ).toBe(true);

    const baseline = captureTableBaseline(initialDetail);
    const mutatedDetail: EditorTableDetail = {
      ...initialDetail,
      rows: [
        {
          ...initialDetail.rows[0],
          cells: [
            // Even if a DB-record cell's string drifts, cell-level clear/restore never touches it
            makeCell({
              id: "c_lang",
              name: "Ngôn ngữ",
              kind: "dbrecord",
              semanticType: "dbrecord",
              dbTableType: 8,
              value: "",
              displayValue: "",
            }),
            makeCell({
              id: "c_prof",
              name: "Mức độ",
              kind: "number",
              value: "6",
              displayValue: "6",
            }),
          ],
        },
        {
          rowId: "r1",
          index: 1,
          rowName: "Tiếng Việt",
          rowString: "Tiếng Việt (Lưu loát)",
          rowRecordRefKey: "dbr_8_90",
          rowRecordTableType: 8,
          isReadOnly: false,
          cells: [],
        },
      ],
    };

    const diff = computeTableSnapshotDiff(baseline, mutatedDetail);
    expect(diff.addedRowIndices).toEqual([1]);
    expect(diff.modifiedCells).toHaveLength(1);
    expect(diff.modifiedCells[0]?.cellName).toBe("Mức độ");

    const plan = buildTableRestorePlan(baseline, mutatedDetail);
    expect(plan.deleteSteps).toHaveLength(1);
    expect(plan.deleteSteps[0]?.rowIndex).toBe(1);
    expect(plan.cellSteps.every((step) => step.cellName !== "Ngôn ngữ")).toBe(
      true
    );
  });

  it("renders a compact standard HTML table with all column headers, inline cell editors, and complete row/toolbar buttons", () => {
    const detail: EditorTableDetail = {
      ok: true,
      id: "s1_t1",
      name: "Ngôn ngữ bổ sung",
      path: "Ngôn ngữ bổ sung",
      dbTableType: 8,
      allowSort: true,
      isReadOnly: false,
      columns: ["Ngôn ngữ", "Mô tả mức độ thành thạo", "Không thể nói ngôn ngữ này"],
      rows: [
        {
          rowId: "r0",
          index: 0,
          rowName: "Tiếng Việt",
          rowString: "Tiếng Việt",
          rowRecordRefKey: "dbr_8_90",
          rowRecordTableType: 8,
          isReadOnly: false,
          cells: [
            makeCell({
              id: "c_prof",
              name: "Sự thành thạo",
              kind: "number",
              value: "10",
              displayValue: "10",
            }),
            makeCell({
              id: "c_desc",
              name: "Mô tả mức độ thành thạo",
              kind: "string",
              value: "Lưu loát",
              displayValue: "Lưu loát",
              isReadOnly: true,
            }),
            makeCell({
              id: "c_lang",
              name: "Ngôn ngữ",
              kind: "dbrecord",
              semanticType: "dbrecord",
              dbTableType: 8,
              value: "dbr_8_90",
              displayValue: "Tiếng Việt",
            }),
            makeCell({
              id: "c_cant",
              name: "Không thể nói ngôn ngữ này",
              kind: "boolean",
              semanticType: "boolean",
              value: "false",
              displayValue: "false",
            }),
          ],
        },
      ],
    };

    const html = renderToStaticMarkup(
      <DynamicTablesPanel
        {...makeBaseProps({
          tables: [
            makeTableSummary({
              id: "s1_t1",
              name: "Ngôn ngữ bổ sung",
              path: "Ngôn ngữ bổ sung",
              dbTableType: 8,
              allowSort: true,
              rowCount: 1,
            }),
          ],
          initialTableDetails: { s1_t1: detail },
        })}
      />
    );

    // Standard HTML table structure
    expect(html).toContain("<table");
    expect(html).toContain("<thead");
    expect(html).toContain("<tbody");
    expect(html).toContain("<th");
    expect(html).toContain("<td");

    // All 4 real cells from row.cells become columns (including Sự thành thạo missing from detail.columns)
    expect(html).toContain("Sự thành thạo");
    expect(html).toContain("Mô tả mức độ thành thạo");
    expect(html).toContain("Ngôn ngữ");
    expect(html).toContain("Không thể nói ngôn ngữ này");
    expect(html).toContain("Thao tác");
    // No redundant Bản ghi column because Tiếng Việt already appears in the Ngôn ngữ cell
    expect(html).not.toContain(">Bản ghi<");

    // Inline editors rendered cleanly
    expect(html).toContain('value="10"');
    expect(html).toContain("Lưu loát");
    expect(html).toContain("Tiếng Việt");
    expect(html).toContain('role="switch"');

    // ALL toolbar + cell + row buttons preserved (nothing omitted)
    expect(html).toContain("Thêm dòng");
    expect(html).toContain("Sắp xếp");
    expect(html).toContain("Xóa hết");
    expect(html).toContain("Tải lại");
    expect(html).toContain("Đổi...");
    expect(html).toContain(">Lên<");
    expect(html).toContain(">Xuống<");
    expect(html).toContain(">Nhân bản<");
    expect(html).toContain(">Xóa<");

    // Exactly ONE row-level Xóa button (never a second cell-level Xóa button on dbrecord)
    expect(html.match(/>Xóa</g)).toHaveLength(1);
  });

  it("renders related-entity 'Mở hồ sơ' button and 'Bản ghi' column when rows have jumpable refs or no child cells", () => {
    const clubDetail: EditorTableDetail = {
      ok: true,
      id: "s1_t2",
      name: "CLB yêu thích",
      path: "Quan hệ > CLB yêu thích",
      dbTableType: 3,
      allowSort: false,
      isReadOnly: false,
      columns: [],
      rows: [
        {
          rowId: "r0",
          index: 0,
          rowName: "Man Utd",
          rowString: "Man Utd (100)",
          rowRecordRefKey: "c_680",
          rowRecordTableType: 3,
          isReadOnly: false,
          cells: [],
        },
      ],
    };

    const html = renderToStaticMarkup(
      <DynamicTablesPanel
        {...makeBaseProps({
          tables: [
            makeTableSummary({
              id: "s1_t2",
              name: "CLB yêu thích",
              path: "Quan hệ > CLB yêu thích",
              dbTableType: 3,
              allowSort: false,
              rowCount: 1,
            }),
          ],
          onOpenRelatedEntity: vi.fn(),
          initialTableDetails: { s1_t2: clubDetail },
        })}
      />
    );

    expect(html).toContain(">Bản ghi<");
    expect(html).toContain("Man Utd");
    expect(html).toContain("Mở hồ sơ");
    expect(html).toContain(">Lên<");
    expect(html).toContain(">Xuống<");
    expect(html).toContain(">Nhân bản<");
    expect(html).toContain(">Xóa<");
  });
});
