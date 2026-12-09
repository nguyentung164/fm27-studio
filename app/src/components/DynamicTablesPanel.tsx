import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Database,
  ExternalLink,
  ListOrdered,
  Loader2,
  Lock,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import type {
  DbSearchResult,
  EditorTableDetail,
  EditorTableRow,
  EditorTableSummary,
  EntityKind,
  FieldItem,
  TableRowMutationRequest,
} from "../types";
import {
  formatFieldDisplay,
  formatIsoDateDisplay,
  getDbTableTypeLabel,
  isValidIsoDate,
  isWritableGameDate,
  normalizeHexColor,
} from "../utils/fieldMeta";
import {
  cleanPathLabel,
  formatMoney,
  matchesQuery,
  normalizeBoolString,
} from "../utils/text";
import {
  dbTableTypeToKind,
  getWomenBadgeClass,
  getWomenBadgeLabel,
  inferIsWomenEntity,
} from "../utils/gender";
import { MoneyInput } from "./MoneyInput";

export interface DynamicTablesPanelProps {
  tables: EditorTableSummary[];
  dark: boolean;
  connected: boolean;
  currencySymbol: string;
  onLoadTable?: (tableId: string) => Promise<EditorTableDetail>;
  onMutateTableRow?: (req: TableRowMutationRequest) => Promise<boolean>;
  onSearchDbRecords?: (
    tableType: number,
    query: string
  ) => Promise<DbSearchResult[]>;
  onSetDbRecordField?: (
    field: FieldItem,
    params: {
      recordRefKey?: string;
      clear?: boolean;
      dbTableType?: number;
      dbIndex?: number;
      tableContext?: {
        tableId: string;
        rowIndex?: number;
        cellIndex?: number;
        cellName?: string;
      };
    }
  ) => Promise<void>;
  onSetTableCellField?: (
    tableId: string,
    cell: FieldItem,
    value: string,
    meta?: { rowIndex?: number; cellIndex?: number }
  ) => Promise<{
    ok: boolean;
    value?: string;
    displayValue?: string;
    error?: string;
    reloadedTable?: EditorTableDetail;
  }>;
  onChangeCellField: (f: FieldItem, nextVal: string) => void;
  onOpenRelatedEntity?: (
    refKey: string,
    kind: EntityKind,
    name: string,
    uid?: number
  ) => void;
}

type PickerTarget =
  | {
      kind: "add_row";
      tableId: string;
      tableName: string;
      dbTableType: number;
    }
  | {
      kind: "cell_field";
      tableId: string;
      rowIndex: number;
      cellIndex: number;
      field: FieldItem;
      dbTableType: number;
    };

function resolveRelatedEntityKind(
  tableType?: number,
  refKey?: string
): EntityKind | null {
  switch (tableType) {
    case 1:
      return "person";
    case 3:
      return "club";
    case 9:
      return "national_team";
    case 10:
      return "nation";
    case 25:
      return "competition";
    default:
      break;
  }
  const rk = (refKey ?? "").trim().toLowerCase();
  if (rk.startsWith("p_")) return "person";
  if (rk.startsWith("c_")) return "club";
  if (rk.startsWith("comp_")) return "competition";
  if (rk.startsWith("nat_")) return "nation";
  if (rk.startsWith("ntc_")) return "national_team";
  return null;
}

function inferUidFromRef(refKey?: string): number | undefined {
  if (!refKey) return undefined;
  const m = refKey.trim().match(/^(?:p|c|comp|nat|ntc)_(\d+)(?:_.*)?$/i);
  if (!m) return undefined;
  const num = Number(m[1]);
  return Number.isFinite(num) && num > 0 ? num : undefined;
}

function isFloatCell(f: FieldItem): boolean {
  if (f.step !== undefined && !Number.isInteger(f.step)) return true;
  return /^-?\d+\.\d+$/.test((f.value ?? "").trim());
}

function clampCellNumeric(
  raw: string,
  fallback: string,
  f: FieldItem
): string {
  const trimmed = raw.trim();
  if (
    trimmed === "" ||
    trimmed === "-" ||
    trimmed === "+" ||
    trimmed === "." ||
    trimmed === "-."
  ) {
    return fallback;
  }
  const isFloat = isFloatCell(f);
  const parsed = isFloat ? parseFloat(trimmed) : parseInt(trimmed, 10);
  if (Number.isNaN(parsed) || !Number.isFinite(parsed)) return fallback;
  let next = parsed;
  if (f.min !== undefined) next = Math.max(f.min, next);
  if (f.max !== undefined) next = Math.min(f.max, next);
  return String(next);
}

function parseCellRgbaHex(src: string): string | null {
  const direct = normalizeHexColor(src);
  if (direct) return direct;
  const m = (src ?? "").match(/RGBA\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (!m) return null;
  const hex = [Number(m[1]), Number(m[2]), Number(m[3])]
    .map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0"))
    .join("");
  return `#${hex}`.toUpperCase();
}

export const DynamicTablesPanel: React.FC<DynamicTablesPanelProps> = ({
  tables,
  dark,
  connected,
  currencySymbol,
  onLoadTable,
  onMutateTableRow,
  onSearchDbRecords,
  onSetDbRecordField,
  onSetTableCellField,
  onChangeCellField,
  onOpenRelatedEntity,
}) => {
  const [tableFilter, setTableFilter] = useState("");
  const [selectedTableId, setSelectedTableId] = useState<string | null>(
    () => tables[0]?.id ?? null
  );
  const [tableDetails, setTableDetails] = useState<
    Record<string, EditorTableDetail>
  >({});
  const [loadingTableId, setLoadingTableId] = useState<string | null>(null);
  const [tableError, setTableError] = useState<string | null>(null);

  const [mutatingKey, setMutatingKey] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const [collapsedRows, setCollapsedRows] = useState<Record<string, boolean>>(
    {}
  );
  const [cellDrafts, setCellDrafts] = useState<Record<string, string>>({});
  const [cellOverrides, setCellOverrides] = useState<
    Record<string, { value: string; displayValue?: string }>
  >({});
  const [busyCellIds, setBusyCellIds] = useState<Record<string, boolean>>({});

  // DB Record Picker modal state (shared for add_record & dbrecord cells)
  const [pickerTarget, setPickerTarget] = useState<PickerTarget | null>(null);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerResults, setPickerResults] = useState<DbSearchResult[]>([]);
  const [pickerSearching, setPickerSearching] = useState(false);
  const [pickerError, setPickerError] = useState<string | null>(null);
  const [pickerSubmitError, setPickerSubmitError] = useState<string | null>(
    null
  );
  const [pickerSubmitting, setPickerSubmitting] = useState(false);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const pickerSeqRef = useRef(0);
  const pickerSubmittingRef = useRef(false);
  const busyCellIdsRef = useRef<Set<string>>(new Set());
  const cellOverridesRef = useRef(cellOverrides);
  cellOverridesRef.current = cellOverrides;
  const selectedKeySignatureRef = useRef<string | null>(null);
  const tablesRef = useRef(tables);
  tablesRef.current = tables;
  const tableDetailsRef = useRef(tableDetails);
  tableDetailsRef.current = tableDetails;
  const onLoadTableRef = useRef(onLoadTable);
  onLoadTableRef.current = onLoadTable;
  const onSearchDbRecordsRef = useRef(onSearchDbRecords);
  onSearchDbRecordsRef.current = onSearchDbRecords;

  const tablesSignature = useMemo(
    () => tables.map((t) => `${t.id}:${t.rowCount}`).join("|"),
    [tables]
  );

  // Invalidate any in-flight table/picker requests on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      loadSeqRef.current += 1;
      pickerSeqRef.current += 1;
    };
  }, []);

  // Keep selectedTableId valid across entity reloads (prefer matching path::name)
  useEffect(() => {
    loadSeqRef.current += 1;
    pickerSeqRef.current += 1;
    const currentTables = tablesRef.current;
    setLoadingTableId(null);
    setPickerSearching(false);
    setTableDetails({});
    tableDetailsRef.current = {};
    setTableError(null);
    setMutationError(null);
    setConfirmClear(false);
    setCellDrafts({});
    setCellOverrides({});
    cellOverridesRef.current = {};
    setBusyCellIds({});
    busyCellIdsRef.current.clear();
    setPickerTarget(null);

    if (currentTables.length === 0) {
      setSelectedTableId(null);
      selectedKeySignatureRef.current = null;
      return;
    }

    setSelectedTableId((prevId) => {
      if (prevId && currentTables.some((t) => t.id === prevId)) {
        const hit = currentTables.find((t) => t.id === prevId);
        if (hit) selectedKeySignatureRef.current = `${hit.path}::${hit.name}`;
        return prevId;
      }
      if (selectedKeySignatureRef.current) {
        const bySig = currentTables.find(
          (t) => `${t.path}::${t.name}` === selectedKeySignatureRef.current
        );
        if (bySig) return bySig.id;
      }
      selectedKeySignatureRef.current = `${currentTables[0].path}::${currentTables[0].name}`;
      return currentTables[0].id;
    });
  }, [tablesSignature]);

  const loadTableDetail = useCallback(
    async (tableId: string) => {
      const loader = onLoadTableRef.current;
      if (!loader) {
        setTableError("Chức năng đọc bảng động chưa được kết nối.");
        return;
      }
      if (!connected) {
        setTableError("Chưa kết nối FM27 — không thể đọc chi tiết bảng.");
        return;
      }
      const seq = ++loadSeqRef.current;
      setLoadingTableId(tableId);
      setTableError(null);
      setMutationError(null);
      try {
        const detail = await loader(tableId);
        if (loadSeqRef.current !== seq) return;
        if (!detail || !detail.ok) {
          setTableError(
            detail?.error?.trim() ||
              "Không thể đọc dữ liệu bảng từ FM27 Bridge."
          );
          return;
        }
        setTableDetails((prev) => {
          const next = { ...prev, [tableId]: detail };
          tableDetailsRef.current = next;
          return next;
        });
        setCellDrafts({});
        setCellOverrides({});
        cellOverridesRef.current = {};
        // Auto-expand all rows when <= 12, collapse rows past 6 for large tables
        const nextCollapsed: Record<string, boolean> = {};
        if (detail.rows.length > 12) {
          detail.rows.forEach((r, idx) => {
            if (idx >= 6) nextCollapsed[r.rowId] = true;
          });
        }
        setCollapsedRows(nextCollapsed);
      } catch (err) {
        if (loadSeqRef.current !== seq) return;
        setTableError(
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : "Lỗi khi tải dữ liệu bảng từ FM27 Bridge."
        );
      } finally {
        if (loadSeqRef.current === seq) {
          setLoadingTableId((cur) => (cur === tableId ? null : cur));
        }
      }
    },
    [connected]
  );

  // Lazy load whenever selectedTableId or tablesSignature changes and detail isn't cached yet
  useEffect(() => {
    setConfirmClear(false);
    setMutationError(null);
    if (!selectedTableId) return;
    const summary = tablesRef.current.find((t) => t.id === selectedTableId);
    if (!summary) return;
    selectedKeySignatureRef.current = `${summary.path}::${summary.name}`;
    if (tableDetailsRef.current[selectedTableId]) {
      setTableError(null);
      return;
    }
    void loadTableDetail(selectedTableId);
  }, [selectedTableId, tablesSignature, loadTableDetail]);

  // Dismiss DB Record Picker modal on Escape
  useEffect(() => {
    if (!pickerTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (
        e.key === "Escape" &&
        !pickerSubmittingRef.current &&
        !pickerSubmitting
      ) {
        setPickerTarget(null);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [pickerTarget, pickerSubmitting]);

  const runDbPickerSearch = useCallback(
    async (dbTableType: number, query: string) => {
      const searcher = onSearchDbRecordsRef.current;
      if (!searcher) {
        setPickerResults([]);
        setPickerError("Chưa hỗ trợ tìm kiếm bản ghi DB.");
        return;
      }
      if (!connected) {
        setPickerResults([]);
        setPickerError("Chưa kết nối FM27 — không thể tìm kiếm bản ghi.");
        return;
      }
      const seq = ++pickerSeqRef.current;
      setPickerSearching(true);
      setPickerError(null);
      try {
        const res = await searcher(dbTableType, query.trim());
        if (pickerSeqRef.current !== seq) return;
        setPickerResults(Array.isArray(res) ? res : []);
      } catch (err) {
        if (pickerSeqRef.current !== seq) return;
        setPickerResults([]);
        setPickerError(
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : "Không thể tìm kiếm bản ghi DB từ FM27 Bridge."
        );
      } finally {
        if (pickerSeqRef.current === seq) {
          setPickerSearching(false);
        }
      }
    },
    [connected]
  );

  // Debounced live search when DB Record Picker is open
  useEffect(() => {
    if (!pickerTarget) return;
    const delay = pickerQuery.trim() === "" ? 40 : 220;
    const timer = setTimeout(() => {
      void runDbPickerSearch(pickerTarget.dbTableType, pickerQuery);
    }, delay);
    return () => clearTimeout(timer);
  }, [pickerTarget, pickerQuery, runDbPickerSearch]);

  const filteredTables = useMemo(() => {
    if (!tableFilter.trim()) return tables;
    return tables.filter((t) =>
      matchesQuery(
        `${t.name} ${t.path} ${cleanPathLabel(t.path)} ${
          t.dbTableType >= 0 && t.dbTableType !== 74
            ? getDbTableTypeLabel(t.dbTableType)
            : ""
        }`,
        tableFilter
      )
    );
  }, [tables, tableFilter]);

  const selectedSummary = useMemo(
    () => tables.find((t) => t.id === selectedTableId) ?? null,
    [tables, selectedTableId]
  );
  const activeDetail = selectedTableId ? tableDetails[selectedTableId] : undefined;

  const isMutating = mutatingKey !== null || pickerSubmitting;

  const executeRowMutation = async (
    key: string,
    req: TableRowMutationRequest
  ) => {
    if (!onMutateTableRow || !connected || isMutating) return;
    setMutatingKey(key);
    setMutationError(null);
    setConfirmClear(false);
    try {
      const ok = await onMutateTableRow(req);
      if (!ok) {
        setMutationError("Thao tác bảng không thành công trong FM27.");
        return;
      }
      await loadTableDetail(req.tableId);
    } catch (err) {
      setMutationError(
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : "Không thể thực hiện thao tác trên bảng."
      );
    } finally {
      setMutatingKey(null);
    }
  };

  const openPickerForAddRow = (summary: EditorTableSummary) => {
    setPickerQuery("");
    setPickerResults([]);
    setPickerError(null);
    setPickerSubmitError(null);
    setPickerTarget({
      kind: "add_row",
      tableId: summary.id,
      tableName: summary.name,
      dbTableType: summary.dbTableType,
    });
  };

  const openPickerForCell = (
    tableId: string,
    rowIndex: number,
    cellIndex: number,
    field: FieldItem
  ) => {
    setPickerQuery("");
    setPickerResults([]);
    setPickerError(null);
    setPickerSubmitError(null);
    setPickerTarget({
      kind: "cell_field",
      tableId,
      rowIndex,
      cellIndex,
      field,
      dbTableType:
        field.dbTableType !== undefined && field.dbTableType >= 0
          ? field.dbTableType
          : 3,
    });
  };

  const handleSelectPickerRecord = async (item: DbSearchResult) => {
    if (!pickerTarget || !connected || pickerSubmittingRef.current) return;
    pickerSubmittingRef.current = true;
    setPickerSubmitting(true);
    setPickerSubmitError(null);
    try {
      if (pickerTarget.kind === "add_row") {
        if (!onMutateTableRow) {
          setPickerSubmitError("Chưa hỗ trợ thêm dòng bản ghi DB.");
          return;
        }
        const ok = await onMutateTableRow({
          tableId: pickerTarget.tableId,
          op: "add_record",
          recordRefKey: item.refKey,
          dbTableType: item.tableType ?? pickerTarget.dbTableType,
          dbIndex: item.dbIndex,
        });
        if (!ok) {
          setPickerSubmitError("FM27 từ chối thêm bản ghi này vào bảng.");
          return;
        }
        const tid = pickerTarget.tableId;
        setPickerTarget(null);
        await loadTableDetail(tid);
      } else {
        if (!onSetDbRecordField) {
          setPickerSubmitError("Chưa hỗ trợ cập nhật ô bản ghi DB.");
          return;
        }
        const tid = pickerTarget.tableId;
        await onSetDbRecordField(pickerTarget.field, {
          recordRefKey: item.refKey,
          dbTableType: item.tableType ?? pickerTarget.dbTableType,
          dbIndex: item.dbIndex,
          tableContext: {
            tableId: tid,
            rowIndex: pickerTarget.rowIndex,
            cellIndex: pickerTarget.cellIndex,
            cellName: pickerTarget.field.name,
          },
        });
        if (!mountedRef.current) return;
        const nextOverride = {
          value: item.name,
          displayValue: item.name,
        };
        cellOverridesRef.current = {
          ...cellOverridesRef.current,
          [pickerTarget.field.id]: nextOverride,
        };
        setCellOverrides((prev) => ({
          ...prev,
          [pickerTarget.field.id]: nextOverride,
        }));
        setPickerTarget(null);
        if (onLoadTable) {
          await loadTableDetail(tid);
        }
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setPickerSubmitError(
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : "Không thể áp dụng bản ghi đã chọn."
      );
    } finally {
      pickerSubmittingRef.current = false;
      if (mountedRef.current) {
        setPickerSubmitting(false);
      }
    }
  };

  const handleClearDbCell = async (
    tableId: string,
    rowIndex: number,
    cellIndex: number,
    cell: FieldItem
  ) => {
    if (!onSetDbRecordField || !connected || isMutating) return;
    const key = `clear_cell_${cell.id}`;
    setMutatingKey(key);
    setMutationError(null);
    try {
      await onSetDbRecordField(cell, {
        clear: true,
        tableContext: {
          tableId,
          rowIndex,
          cellIndex,
          cellName: cell.name,
        },
      });
      if (!mountedRef.current) return;
      const cleared = { value: "", displayValue: "" };
      cellOverridesRef.current = {
        ...cellOverridesRef.current,
        [cell.id]: cleared,
      };
      setCellOverrides((prev) => ({
        ...prev,
        [cell.id]: cleared,
      }));
      if (onLoadTable) {
        await loadTableDetail(tableId);
      }
    } catch (err) {
      if (!mountedRef.current) return;
      setMutationError(
        err instanceof Error && err.message.trim()
          ? err.message.trim()
          : "Không thể xóa liên kết bản ghi."
      );
    } finally {
      if (mountedRef.current) {
        setMutatingKey(null);
      }
    }
  };

  const commitCellValue = async (
    tableId: string,
    rowIndex: number,
    cellIndex: number,
    cell: FieldItem,
    nextVal: string
  ) => {
    const baseVal = cellOverridesRef.current[cell.id]?.value ?? cell.value;
    setCellDrafts((prev) => {
      if (!(cell.id in prev)) return prev;
      const next = { ...prev };
      delete next[cell.id];
      return next;
    });
    if (nextVal === baseVal) return;

    // Direct Bridge commit for table cells (bypasses Batch Mode drafts, patches readback, reverts on failure)
    if (onSetTableCellField) {
      if (!connected || busyCellIdsRef.current.has(cell.id)) return;
      const prevOverride = cellOverridesRef.current[cell.id];
      const seq = loadSeqRef.current;
      const optimistic = { value: nextVal, displayValue: nextVal };

      busyCellIdsRef.current.add(cell.id);
      setBusyCellIds((prev) => ({ ...prev, [cell.id]: true }));
      cellOverridesRef.current = {
        ...cellOverridesRef.current,
        [cell.id]: optimistic,
      };
      setCellOverrides((prev) => ({
        ...prev,
        [cell.id]: optimistic,
      }));
      setMutationError(null);

      const revertOptimistic = () => {
        setCellOverrides((prev) => {
          const next = { ...prev };
          if (prevOverride !== undefined) {
            next[cell.id] = prevOverride;
          } else {
            delete next[cell.id];
          }
          cellOverridesRef.current = next;
          return next;
        });
      };

      try {
        const res = await onSetTableCellField(tableId, cell, nextVal, {
          rowIndex,
          cellIndex,
        });
        if (!mountedRef.current) return;

        if (res.reloadedTable) {
          const freshTable = res.reloadedTable;
          const targetId = freshTable.id || tableId;
          setTableDetails((prev) => {
            const next = { ...prev };
            if (targetId !== tableId) {
              delete next[tableId];
            }
            next[targetId] = freshTable;
            if (
              targetId !== tableId &&
              tablesRef.current.some((t) => t.id === tableId)
            ) {
              next[tableId] = freshTable;
            }
            tableDetailsRef.current = next;
            return next;
          });
          if (
            targetId !== tableId &&
            tablesRef.current.some((t) => t.id === targetId)
          ) {
            setSelectedTableId(targetId);
          }
          setCellOverrides({});
          cellOverridesRef.current = {};
          setCellDrafts({});
          if (!res.ok) {
            setMutationError(
              res.error?.trim() || "Không thể cập nhật ô dữ liệu trong FM27."
            );
          }
        } else if (res.ok) {
          const resolvedValue = res.value ?? nextVal;
          const resolvedDisplay = res.displayValue ?? res.value ?? nextVal;
          if (loadSeqRef.current === seq) {
            setTableDetails((prev) => {
              const detail = prev[tableId];
              if (!detail) return prev;
              let updated = false;
              const nextRows = detail.rows.map((r) => {
                const rowMatches = r.index === rowIndex;
                let rowChanged = false;
                const nextCells = r.cells.map((c, ci) => {
                  if (c.id === cell.id || (rowMatches && ci === cellIndex)) {
                    rowChanged = true;
                    updated = true;
                    return {
                      ...c,
                      value: resolvedValue,
                      displayValue: resolvedDisplay,
                    };
                  }
                  return c;
                });
                return rowChanged ? { ...r, cells: nextCells } : r;
              });
              if (!updated) return prev;
              const next = {
                ...prev,
                [tableId]: { ...detail, rows: nextRows },
              };
              tableDetailsRef.current = next;
              return next;
            });
          }
          setCellOverrides((prev) => {
            if (!(cell.id in prev)) return prev;
            const next = { ...prev };
            delete next[cell.id];
            cellOverridesRef.current = next;
            return next;
          });
        } else {
          revertOptimistic();
          if (res.error?.trim()) {
            setMutationError(res.error.trim());
          }
        }
      } catch (err) {
        if (!mountedRef.current) return;
        revertOptimistic();
        setMutationError(
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : "Không thể cập nhật ô dữ liệu trong FM27."
        );
      } finally {
        busyCellIdsRef.current.delete(cell.id);
        if (mountedRef.current) {
          setBusyCellIds((prev) => {
            if (!(cell.id in prev)) return prev;
            const next = { ...prev };
            delete next[cell.id];
            return next;
          });
        }
      }
      return;
    }

    // Legacy fallback if onSetTableCellField is not supplied
    const fallbackOverride = { value: nextVal };
    cellOverridesRef.current = {
      ...cellOverridesRef.current,
      [cell.id]: fallbackOverride,
    };
    setCellOverrides((prev) => ({
      ...prev,
      [cell.id]: fallbackOverride,
    }));
    onChangeCellField(cell, nextVal);
  };

  const swatchInsetShadow = dark
    ? "inset 0 0 0 1px rgba(255,255,255,0.22)"
    : "inset 0 0 0 1px rgba(15,23,42,0.22)";

  if (tables.length === 0) {
    return (
      <div className="surface-card rounded-xl py-8 px-4 text-center animate-enter">
        <div className="w-10 h-10 rounded-xl surface-elevated mx-auto mb-2.5 flex items-center justify-center">
          <Table2 className="w-4 h-4 ink-muted" />
        </div>
        <div className="text-[13.5px] font-semibold ink-primary">
          Không có bảng dữ liệu động
        </div>
        <div className="text-[11.5px] ink-muted mt-1 max-w-md mx-auto">
          Đối tượng này không có danh sách động khả dụng (quan hệ, kình địch,
          tài trợ, nợ, điều khoản, ngôn ngữ, chấn thương, án phạt...).
        </div>
      </div>
    );
  }

  const renderEditableCell = (
    tableId: string,
    row: EditorTableRow,
    cell: FieldItem,
    cellIndex: number,
    tableIsReadOnly: boolean
  ) => {
    const isCellBusy = Boolean(busyCellIds[cell.id]);
    const cellReadOnly =
      cell.isReadOnly ||
      row.isReadOnly ||
      tableIsReadOnly ||
      !connected ||
      isCellBusy;
    const override = cellOverrides[cell.id];
    const committedVal = override ? override.value : cell.value;
    const committedDisplay =
      override?.displayValue !== undefined
        ? override.displayValue
        : override
        ? formatFieldDisplay(cell, override.value, currencySymbol)
        : cell.displayValue;
    const sem = cell.semanticType;

    // 1. Read-only cell
    if (cell.isReadOnly || row.isReadOnly || tableIsReadOnly) {
      const colorHex =
        cell.kind === "color" || sem === "color"
          ? parseCellRgbaHex(committedVal || committedDisplay || "")
          : null;
      return (
        <div
          key={cell.id}
          className="surface-well rounded-lg px-2.5 py-1.5 flex flex-col justify-between gap-0.5 opacity-80 min-w-0"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span
              className="text-[10.5px] font-semibold ink-muted truncate"
              title={cell.name}
            >
              {cell.name}
            </span>
            <Lock className="w-2.5 h-2.5 ink-muted shrink-0" />
          </div>
          <div className="flex items-center gap-1.5 min-w-0">
            {colorHex && (
              <span
                className="w-3 h-3 rounded-[4px] shrink-0"
                style={{
                  backgroundColor: colorHex,
                  boxShadow: swatchInsetShadow,
                }}
              />
            )}
            <span
              className="text-[12px] font-medium ink-secondary truncate"
              title={committedDisplay || committedVal || "—"}
            >
              {colorHex ?? (committedDisplay || committedVal || "—")}
            </span>
          </div>
        </div>
      );
    }

    // 2. Boolean toggle switch
    if (
      cell.kind === "boolean" ||
      cell.kind === "bool" ||
      sem === "boolean"
    ) {
      const checked = normalizeBoolString(committedVal) === "true";
      return (
        <div
          key={cell.id}
          className="surface-well rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 min-w-0"
        >
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 min-w-0">
              <div
                className="text-[11px] font-semibold ink-primary truncate"
                title={cell.name}
              >
                {cell.name}
              </div>
              {isCellBusy && (
                <Loader2 className="w-3 h-3 animate-spin text-accent shrink-0" />
              )}
            </div>
            <div className="text-[10px] ink-muted">
              {checked ? "Đang bật" : "Đang tắt"}
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={checked}
            disabled={cellReadOnly}
            onClick={() =>
              void commitCellValue(
                tableId,
                row.index,
                cellIndex,
                cell,
                checked ? "false" : "true"
              )
            }
            className={`w-9 h-5 rounded-full p-0.5 transition-colors duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0 ${
              checked
                ? "bg-accent"
                : dark
                ? "bg-white/[0.14]"
                : "bg-slate-900/[0.16]"
            }`}
          >
            <div
              className={`w-4 h-4 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                checked ? "translate-x-4" : "translate-x-0"
              }`}
            />
          </button>
        </div>
      );
    }

    // 3. Date cell
    if (cell.kind === "date" || sem === "date") {
      const isoVal = isValidIsoDate(committedVal.trim())
        ? committedVal.trim()
        : "";
      const draftDate =
        cellDrafts[cell.id] !== undefined ? cellDrafts[cell.id] : isoVal;
      return (
        <div
          key={cell.id}
          className="surface-well rounded-lg px-2.5 py-1.5 flex flex-col gap-1 min-w-0"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span
              className="text-[10.5px] font-semibold ink-secondary truncate"
              title={cell.name}
            >
              {cell.name}
            </span>
            {isCellBusy ? (
              <Loader2 className="w-3 h-3 animate-spin text-accent shrink-0" />
            ) : isoVal ? (
              <span className="text-[10px] font-mono-code ink-muted tabular-nums shrink-0">
                {formatIsoDateDisplay(isoVal)}
              </span>
            ) : null}
          </div>
          <input
            type="date"
            min="1900-01-01"
            max="2150-12-31"
            disabled={cellReadOnly}
            value={draftDate}
            onChange={(e) => {
              const nextDate = e.target.value;
              if (nextDate && isWritableGameDate(nextDate)) {
                void commitCellValue(
                  tableId,
                  row.index,
                  cellIndex,
                  cell,
                  nextDate
                );
              } else {
                setCellDrafts((prev) => ({ ...prev, [cell.id]: nextDate }));
              }
            }}
            onBlur={() => {
              setCellDrafts((prev) => {
                if (!(cell.id in prev)) return prev;
                const next = { ...prev };
                delete next[cell.id];
                return next;
              });
            }}
            style={{ colorScheme: dark ? "dark" : "light" }}
            className="surface-card w-full h-6.5 px-2 rounded-md text-[11.5px] font-mono-code font-semibold tabular-nums ink-primary outline-none disabled:opacity-50"
          />
        </div>
      );
    }

    // 4. Color cell
    if (cell.kind === "color" || sem === "color") {
      const resolvedHex =
        parseCellRgbaHex(committedVal || committedDisplay || "") ?? "#111827";
      const hexDraft =
        cellDrafts[cell.id] !== undefined ? cellDrafts[cell.id] : resolvedHex;
      const commitHex = (rawText: string) => {
        const trimmed = rawText.trim();
        const candidate = trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
        const norm = normalizeHexColor(candidate);
        if (norm) {
          void commitCellValue(tableId, row.index, cellIndex, cell, norm);
        } else {
          setCellDrafts((prev) => {
            if (!(cell.id in prev)) return prev;
            const next = { ...prev };
            delete next[cell.id];
            return next;
          });
        }
      };

      return (
        <div
          key={cell.id}
          className="surface-well rounded-lg px-2.5 py-1.5 flex flex-col gap-1 min-w-0"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span
              className="inline-flex items-center gap-1 text-[10.5px] font-semibold ink-secondary truncate"
              title={cell.name}
            >
              <Palette className="w-3 h-3 text-accent shrink-0" />
              <span className="truncate">{cell.name}</span>
            </span>
            {isCellBusy ? (
              <Loader2 className="w-3 h-3 animate-spin text-accent shrink-0" />
            ) : (
              <span className="text-[10px] font-mono-code ink-muted">
                {resolvedHex}
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            <label
              className="relative w-6.5 h-6.5 rounded-md overflow-hidden shrink-0 cursor-pointer"
              style={{
                backgroundColor: resolvedHex,
                boxShadow: swatchInsetShadow,
              }}
              title="Chọn màu"
            >
              <input
                type="color"
                disabled={cellReadOnly}
                value={resolvedHex}
                onChange={(e) => {
                  const norm = normalizeHexColor(e.target.value);
                  if (norm) {
                    void commitCellValue(
                      tableId,
                      row.index,
                      cellIndex,
                      cell,
                      norm
                    );
                  }
                }}
                className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
              />
            </label>
            <input
              type="text"
              maxLength={7}
              disabled={cellReadOnly}
              value={hexDraft}
              onChange={(e) => {
                const up = e.target.value.toUpperCase();
                if (/^#?[0-9A-F]{0,6}$/.test(up)) {
                  setCellDrafts((prev) => ({ ...prev, [cell.id]: up }));
                }
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitHex(hexDraft);
                  e.currentTarget.blur();
                }
              }}
              onBlur={() => commitHex(hexDraft)}
              className="surface-card flex-1 min-w-0 h-6.5 px-2 rounded-md text-[11.5px] font-mono-code font-bold uppercase ink-primary outline-none disabled:opacity-50"
            />
          </div>
        </div>
      );
    }

    // 5. DBRecord cell
    if (cell.kind === "dbrecord" || sem === "dbrecord") {
      const hasValue = Boolean(
        (committedDisplay && committedDisplay.trim()) ||
          (committedVal && committedVal.trim())
      );
      const isClearing = mutatingKey === `clear_cell_${cell.id}`;
      return (
        <div
          key={cell.id}
          className="surface-well rounded-lg px-2.5 py-1.5 flex flex-col gap-1 min-w-0"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span
              className="inline-flex items-center gap-1 text-[10.5px] font-semibold ink-secondary truncate"
              title={cell.name}
            >
              <Database className="w-3 h-3 text-accent shrink-0" />
              <span className="truncate">{cell.name}</span>
            </span>
            {cell.dbTableType !== undefined &&
              cell.dbTableType >= 0 &&
              cell.dbTableType !== 74 && (
                <span className="px-1.5 py-0.5 rounded-full surface-elevated text-[9.5px] font-semibold ink-muted shrink-0">
                  {getDbTableTypeLabel(cell.dbTableType)}
                </span>
              )}
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span
              className={`text-[11.5px] font-semibold truncate flex-1 min-w-0 ${
                hasValue ? "ink-primary" : "ink-muted italic"
              }`}
              title={committedDisplay || "Chưa chọn"}
            >
              {committedDisplay || "Chưa chọn"}
            </span>
            <div className="flex items-center gap-1 shrink-0">
              {onSetDbRecordField && onSearchDbRecords && (
                <button
                  type="button"
                  disabled={cellReadOnly || isMutating}
                  onClick={() =>
                    openPickerForCell(tableId, row.index, cellIndex, cell)
                  }
                  className="btn-tonal h-6 px-2 rounded-md text-[10.5px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  Đổi...
                </button>
              )}
              {onSetDbRecordField && hasValue && (
                <button
                  type="button"
                  disabled={cellReadOnly || isMutating}
                  onClick={() =>
                    void handleClearDbCell(tableId, row.index, cellIndex, cell)
                  }
                  className={`h-6 px-2 rounded-md text-[10.5px] font-semibold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    dark
                      ? "bg-rose-500/15 text-rose-300 hover:bg-rose-500/24"
                      : "bg-rose-500/14 text-rose-700 hover:bg-rose-500/22"
                  }`}
                >
                  {isClearing ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    "Xóa"
                  )}
                </button>
              )}
            </div>
          </div>
        </div>
      );
    }

    // 6. Number / Cash / Enum cell (commit on blur / Enter)
    if (
      cell.kind === "number" ||
      cell.kind === "cash" ||
      cell.kind === "enum"
    ) {
      const isFloat = isFloatCell(cell);
      const draftVal =
        cellDrafts[cell.id] !== undefined ? cellDrafts[cell.id] : committedVal;
      const parsedNum = isFloat
        ? parseFloat(draftVal || "0")
        : parseInt(draftVal || "0", 10);
      const isCashLike =
        cell.kind === "cash" || sem === "currency" || sem === "wage";
      const badgeText =
        isCashLike && !Number.isNaN(parsedNum)
          ? sem === "wage"
            ? `${formatMoney(parsedNum, currencySymbol)}/w`
            : formatMoney(parsedNum, currencySymbol)
          : cell.kind === "enum" &&
            committedDisplay &&
            committedDisplay !== committedVal &&
            draftVal === committedVal
          ? committedDisplay
          : cell.unit
          ? cell.unit
          : null;

      const handleCommitNum = () => {
        const clamped = clampCellNumeric(draftVal, committedVal, cell);
        void commitCellValue(tableId, row.index, cellIndex, cell, clamped);
      };

      return (
        <div
          key={cell.id}
          className="surface-well rounded-lg px-2.5 py-1.5 flex flex-col gap-1 min-w-0"
        >
          <div className="flex items-center justify-between gap-1.5">
            <span
              className="text-[10.5px] font-semibold ink-secondary truncate"
              title={cell.name}
            >
              {cell.name}
            </span>
            {isCellBusy ? (
              <Loader2 className="w-3 h-3 animate-spin text-accent shrink-0" />
            ) : badgeText ? (
              <span className="text-[10px] font-semibold text-accent tabular-nums truncate max-w-[110px]">
                {badgeText}
              </span>
            ) : null}
          </div>
          {isCashLike && !isFloat ? (
            <MoneyInput
              disabled={cellReadOnly}
              value={draftVal}
              allowNegative={(cell.min ?? -1) < 0 || draftVal.startsWith("-")}
              onValueChange={(raw) =>
                setCellDrafts((prev) => ({ ...prev, [cell.id]: raw }))
              }
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleCommitNum();
                  e.currentTarget.blur();
                }
              }}
              onBlur={handleCommitNum}
              className="surface-card w-full h-6.5 px-2 rounded-md text-[12px] font-mono-code font-semibold ink-primary outline-none disabled:opacity-50"
            />
          ) : (
            <input
              type="text"
              inputMode={isFloat ? "decimal" : "numeric"}
              disabled={cellReadOnly}
              value={draftVal}
              onChange={(e) => {
                const v = e.target.value;
                const rx = isFloat ? /^-?\d*\.?\d*$/ : /^-?\d*$/;
                if (rx.test(v)) {
                  setCellDrafts((prev) => ({ ...prev, [cell.id]: v }));
                }
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleCommitNum();
                  e.currentTarget.blur();
                }
              }}
              onBlur={handleCommitNum}
              className="surface-card w-full h-6.5 px-2 rounded-md text-[12px] font-mono-code font-semibold tabular-nums ink-primary outline-none disabled:opacity-50"
            />
          )}
        </div>
      );
    }

    // 7. String / Fallback editable text cell (commit on blur / Enter)
    const textDraft =
      cellDrafts[cell.id] !== undefined ? cellDrafts[cell.id] : committedVal;
    const handleCommitText = () => {
      void commitCellValue(tableId, row.index, cellIndex, cell, textDraft);
    };

    return (
      <div
        key={cell.id}
        className="surface-well rounded-lg px-2.5 py-1.5 flex flex-col gap-1 min-w-0"
      >
        <div className="flex items-center justify-between gap-1.5">
          <span
            className="text-[10.5px] font-semibold ink-secondary truncate"
            title={cell.name}
          >
            {cell.name}
          </span>
          {isCellBusy && (
            <Loader2 className="w-3 h-3 animate-spin text-accent shrink-0" />
          )}
        </div>
        <input
          type="text"
          disabled={cellReadOnly}
          value={textDraft}
          onChange={(e) =>
            setCellDrafts((prev) => ({ ...prev, [cell.id]: e.target.value }))
          }
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === "Enter") {
              e.preventDefault();
              handleCommitText();
              e.currentTarget.blur();
            }
          }}
          onBlur={handleCommitText}
          className="surface-card w-full h-6.5 px-2 rounded-md text-[12px] ink-primary outline-none disabled:opacity-50"
        />
      </div>
    );
  };

  const effectiveTable = activeDetail ?? selectedSummary;
  const effectiveRows = activeDetail?.rows ?? [];
  const isDbKeyedTable = Boolean(
    effectiveTable &&
      effectiveTable.dbTableType >= 0 &&
      effectiveTable.dbTableType !== 74
  );
  const allCollapsed =
    effectiveRows.length > 0 &&
    effectiveRows.every((r) => collapsedRows[r.rowId]);

  return (
    <div className="space-y-2.5 animate-enter min-w-0">
      <div className="grid grid-cols-1 lg:grid-cols-[224px_minmax(0,1fr)] gap-2.5 items-start">
        {/* ===============================================================
            LEFT MASTER LIST: COMPACT TABLE SWITCHER
           =============================================================== */}
        <aside className="surface-card rounded-xl p-3 space-y-2 min-w-0">
          <div className="flex items-center justify-between px-0.5">
            <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider ink-secondary">
              <Table2 className="w-3.5 h-3.5 text-accent" />
              <span>Bảng dữ liệu</span>
            </div>
            <span className="px-1.5 py-0.5 rounded-full surface-elevated text-[10px] font-bold tabular-nums ink-secondary">
              {tables.length}
            </span>
          </div>

          {tables.length > 6 && (
            <div className="surface-well flex items-center gap-1.5 h-7 px-2 rounded-lg">
              <Search className="w-3 h-3 ink-muted shrink-0" />
              <input
                type="text"
                value={tableFilter}
                onChange={(e) => setTableFilter(e.target.value)}
                placeholder="Lọc bảng..."
                className="flex-1 bg-transparent outline-none text-[11.5px] ink-primary placeholder:text-[var(--ink-muted)] min-w-0"
              />
              {tableFilter && (
                <button
                  type="button"
                  onClick={() => setTableFilter("")}
                  aria-label="Xóa bộ lọc bảng"
                  className="btn-ghost w-4 h-4 rounded-full flex items-center justify-center cursor-pointer"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          )}

          <div className="space-y-0.5 max-h-[540px] overflow-y-auto pr-0.5">
            {filteredTables.length === 0 ? (
              <div className="py-5 text-center text-[11px] ink-muted">
                Không tìm thấy bảng phù hợp
              </div>
            ) : (
              filteredTables.map((t) => {
                const active = t.id === selectedTableId;
                const loadedDetail = tableDetails[t.id];
                const liveCount = loadedDetail
                  ? loadedDetail.rows.length
                  : t.rowCount;
                const pathClean = cleanPathLabel(t.path);
                const showDbPill = t.dbTableType >= 0 && t.dbTableType !== 74;

                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedTableId(t.id)}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg transition cursor-pointer ${
                      active
                        ? "bg-accent-soft text-accent"
                        : "row-interactive ink-primary"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[12px] font-semibold truncate">
                        {t.name}
                      </span>
                      <span className="inline-flex items-center gap-1 shrink-0">
                        {t.isReadOnly && (
                          <Lock className="w-2.5 h-2.5 opacity-60" />
                        )}
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-bold tabular-nums leading-none ${
                            active
                              ? "bg-accent text-[var(--accent-fg)]"
                              : "surface-elevated ink-secondary"
                          }`}
                        >
                          {liveCount}
                        </span>
                      </span>
                    </div>

                    {(pathClean || showDbPill) && (
                      <div className="flex items-center justify-between gap-1.5 mt-0.5">
                        <span
                          className={`text-[10px] truncate ${
                            active ? "opacity-80" : "ink-muted"
                          }`}
                        >
                          {pathClean && pathClean !== t.name ? pathClean : ""}
                        </span>
                        {showDbPill && (
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[9px] font-semibold shrink-0 leading-none ${
                              active
                                ? "surface-card text-accent"
                                : "surface-well ink-secondary"
                            }`}
                          >
                            {getDbTableTypeLabel(t.dbTableType)}
                          </span>
                        )}
                      </div>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* ===============================================================
            RIGHT DETAIL STAGE: COMPACT TOOLBAR + EXPANDABLE ROWS
           =============================================================== */}
        <section className="space-y-2.5 min-w-0">
          {effectiveTable && (
            <div className="surface-card rounded-xl p-3 space-y-2">
              {/* Header Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-[14px] font-bold ink-primary truncate">
                      {effectiveTable.name}
                    </h3>
                    <span className="px-2 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-bold tabular-nums">
                      {activeDetail
                        ? activeDetail.rows.length
                        : selectedSummary?.rowCount ?? 0}{" "}
                      dòng
                    </span>
                    {isDbKeyedTable && (
                      <span className="px-2 py-0.5 rounded-full surface-elevated text-[10px] font-semibold ink-secondary">
                        {getDbTableTypeLabel(effectiveTable.dbTableType)}
                      </span>
                    )}
                    {effectiveTable.isReadOnly && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full surface-well text-[10px] font-semibold ink-muted">
                        <Lock className="w-2.5 h-2.5" /> Chỉ đọc
                      </span>
                    )}
                  </div>
                  {effectiveTable.path && (
                    <div className="text-[10.5px] ink-muted truncate mt-0.5">
                      {cleanPathLabel(effectiveTable.path)}
                    </div>
                  )}
                </div>

                {/* Slim Toolbar Buttons */}
                <div className="flex flex-wrap items-center gap-1 shrink-0">
                  {!effectiveTable.isReadOnly && onMutateTableRow && (
                    <button
                      type="button"
                      disabled={
                        !connected ||
                        isMutating ||
                        (isDbKeyedTable && !onSearchDbRecords)
                      }
                      title={
                        !connected
                          ? "Chưa kết nối FM27"
                          : isDbKeyedTable
                          ? `Tìm và thêm ${getDbTableTypeLabel(
                              effectiveTable.dbTableType
                            )}`
                          : "Thêm dòng mới vào bảng"
                      }
                      onClick={() => {
                        if (!selectedSummary) return;
                        if (isDbKeyedTable) {
                          openPickerForAddRow(selectedSummary);
                        } else {
                          void executeRowMutation("add", {
                            tableId: effectiveTable.id,
                            op: "add",
                          });
                        }
                      }}
                      className="btn-primary inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[11px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {mutatingKey === "add" ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Plus className="w-3 h-3" />
                      )}
                      <span>Thêm dòng</span>
                    </button>
                  )}

                  {effectiveTable.allowSort &&
                    !effectiveTable.isReadOnly &&
                    onMutateTableRow && (
                      <button
                        type="button"
                        disabled={!connected || isMutating}
                        onClick={() =>
                          void executeRowMutation("sort", {
                            tableId: effectiveTable.id,
                            op: "sort",
                          })
                        }
                        className="btn-tonal inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        {mutatingKey === "sort" ? (
                          <Loader2 className="w-3 h-3 animate-spin text-accent" />
                        ) : (
                          <ListOrdered className="w-3 h-3" />
                        )}
                        <span>Sắp xếp</span>
                      </button>
                    )}

                  {!effectiveTable.isReadOnly &&
                    onMutateTableRow &&
                    effectiveRows.length > 0 && (
                      <button
                        type="button"
                        disabled={!connected || isMutating}
                        onClick={() => {
                          if (!confirmClear) {
                            setConfirmClear(true);
                            return;
                          }
                          void executeRowMutation("clear", {
                            tableId: effectiveTable.id,
                            op: "clear",
                          });
                        }}
                        className={`inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11px] font-semibold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          confirmClear
                            ? "bg-rose-500 text-white"
                            : dark
                            ? "bg-rose-500/15 text-rose-300 hover:bg-rose-500/24"
                            : "bg-rose-500/14 text-rose-700 hover:bg-rose-500/22"
                        }`}
                      >
                        {mutatingKey === "clear" ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Trash2 className="w-3 h-3" />
                        )}
                        <span>
                          {confirmClear ? "Xác nhận xóa hết?" : "Xóa hết"}
                        </span>
                      </button>
                    )}

                  {confirmClear && (
                    <button
                      type="button"
                      onClick={() => setConfirmClear(false)}
                      className="btn-ghost h-7 px-2 rounded-lg text-[11px] cursor-pointer"
                    >
                      Hủy
                    </button>
                  )}

                  {effectiveRows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (allCollapsed) {
                          setCollapsedRows({});
                        } else {
                          const next: Record<string, boolean> = {};
                          for (const r of effectiveRows) next[r.rowId] = true;
                          setCollapsedRows(next);
                        }
                      }}
                      className="btn-ghost h-7 px-2 rounded-lg text-[11px] font-semibold cursor-pointer"
                    >
                      {allCollapsed ? "Mở tất cả" : "Thu gọn"}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={!connected || loadingTableId === effectiveTable.id}
                    onClick={() => void loadTableDetail(effectiveTable.id)}
                    className="btn-tonal inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    title="Tải lại bảng từ FM27"
                  >
                    <RefreshCw
                      className={`w-3 h-3 ${
                        loadingTableId === effectiveTable.id
                          ? "animate-spin text-accent"
                          : ""
                      }`}
                    />
                    <span>Tải lại</span>
                  </button>
                </div>
              </div>

              {/* Mutation Error Banner */}
              {mutationError && (
                <div
                  className={`rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11.5px] font-medium ${
                    dark
                      ? "bg-rose-500/15 text-rose-300"
                      : "bg-rose-500/12 text-rose-700"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{mutationError}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setMutationError(null)}
                    className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-black/10 cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Table Detail Content States */}
          {loadingTableId && !activeDetail ? (
            <div className="surface-card rounded-xl p-3 space-y-2">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="surface-well rounded-xl p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="h-3.5 w-40 rounded skeleton" />
                    <div className="h-5 w-24 rounded-md skeleton" />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                    <div className="h-10 rounded-lg skeleton" />
                    <div className="h-10 rounded-lg skeleton" />
                    <div className="h-10 rounded-lg skeleton" />
                  </div>
                </div>
              ))}
              <div className="flex items-center justify-center gap-2 text-[11px] ink-muted pt-0.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                <span>Đang tải chi tiết bảng từ FM27 Bridge...</span>
              </div>
            </div>
          ) : tableError && !activeDetail ? (
            <div className="surface-card rounded-xl p-6 text-center space-y-2.5">
              <AlertTriangle
                className={`w-6 h-6 mx-auto ${
                  dark ? "text-rose-400" : "text-rose-600"
                }`}
              />
              <div
                className={`text-[12.5px] font-semibold ${
                  dark ? "text-rose-400" : "text-rose-600"
                }`}
              >
                {tableError}
              </div>
              {selectedTableId && (
                <button
                  type="button"
                  disabled={!connected}
                  onClick={() => void loadTableDetail(selectedTableId)}
                  className="btn-tonal inline-flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11.5px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Thử lại</span>
                </button>
              )}
            </div>
          ) : activeDetail && activeDetail.rows.length === 0 ? (
            <div className="surface-card rounded-xl py-7 px-4 text-center space-y-2">
              <div className="text-[13px] font-semibold ink-primary">
                Bảng này hiện đang trống (0 dòng)
              </div>
              <div className="text-[11.5px] ink-muted">
                {activeDetail.isReadOnly
                  ? "Bảng chỉ đọc và chưa có mục dữ liệu nào."
                  : isDbKeyedTable
                  ? `Bấm "Thêm dòng" để tìm và gắn ${getDbTableTypeLabel(
                      activeDetail.dbTableType
                    )} vào bảng này.`
                  : 'Bấm "Thêm dòng" để tạo mục dữ liệu mới trong FM27.'}
              </div>
              {!activeDetail.isReadOnly &&
                onMutateTableRow &&
                selectedSummary && (
                  <button
                    type="button"
                    disabled={
                      !connected ||
                      isMutating ||
                      (isDbKeyedTable && !onSearchDbRecords)
                    }
                    onClick={() => {
                      if (isDbKeyedTable) {
                        openPickerForAddRow(selectedSummary);
                      } else {
                        void executeRowMutation("add", {
                          tableId: activeDetail.id,
                          op: "add",
                        });
                      }
                    }}
                    className="btn-primary inline-flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11.5px] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Thêm dòng đầu tiên</span>
                  </button>
                )}
            </div>
          ) : activeDetail ? (
            <div className="space-y-2">
              {tableError && (
                <div
                  className={`rounded-xl px-3 py-2 flex items-center justify-between gap-2 text-[11.5px] font-medium ${
                    dark
                      ? "bg-rose-500/15 text-rose-300"
                      : "bg-rose-500/12 text-rose-700"
                  }`}
                >
                  <span>{tableError}</span>
                  <button
                    type="button"
                    disabled={!connected}
                    onClick={() => void loadTableDetail(activeDetail.id)}
                    className="btn-tonal h-7 px-2.5 rounded-md text-[11px] font-semibold cursor-pointer shrink-0"
                  >
                    Thử lại
                  </button>
                </div>
              )}

              {activeDetail.rows.map((row) => {
                const isCollapsed = Boolean(collapsedRows[row.rowId]);
                const rowTitle =
                  row.rowName || row.rowString || `Dòng #${row.index + 1}`;
                const rowSub =
                  row.rowName &&
                  row.rowString &&
                  row.rowString.trim() !== row.rowName.trim()
                    ? row.rowString
                    : "";
                const jumpKind = row.rowRecordRefKey
                  ? resolveRelatedEntityKind(
                      row.rowRecordTableType ?? activeDetail.dbTableType,
                      row.rowRecordRefKey
                    )
                  : null;
                const canMutateRow =
                  !activeDetail.isReadOnly &&
                  !row.isReadOnly &&
                  Boolean(onMutateTableRow);
                const rowBusy =
                  mutatingKey === `up_${row.rowId}` ||
                  mutatingKey === `down_${row.rowId}` ||
                  mutatingKey === `dup_${row.rowId}` ||
                  mutatingKey === `del_${row.rowId}`;

                return (
                  <div
                    key={`${row.rowId}_${row.index}`}
                    className="surface-card rounded-xl overflow-hidden"
                  >
                    {/* Compact Row Header */}
                    <div className="surface-elevated px-2.5 py-1.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() =>
                            setCollapsedRows((prev) => ({
                              ...prev,
                              [row.rowId]: !prev[row.rowId],
                            }))
                          }
                          aria-label={isCollapsed ? "Mở rộng dòng" : "Thu gọn dòng"}
                          className="btn-ghost w-5 h-5 rounded-md flex items-center justify-center cursor-pointer shrink-0"
                        >
                          {isCollapsed ? (
                            <ChevronRight className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                        </button>

                        <span className="px-1.5 py-0.5 rounded-full surface-card text-[10px] font-mono-code font-bold tabular-nums ink-secondary shrink-0">
                          #{row.index + 1}
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span
                              className="text-[12.5px] font-semibold ink-primary truncate"
                              title={rowTitle}
                            >
                              {rowTitle}
                            </span>
                            {row.isReadOnly && (
                              <Lock className="w-2.5 h-2.5 ink-muted shrink-0" />
                            )}
                            {row.rowRecordRefKey &&
                              jumpKind &&
                              onOpenRelatedEntity && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenRelatedEntity(
                                      row.rowRecordRefKey!,
                                      jumpKind,
                                      rowTitle,
                                      inferUidFromRef(row.rowRecordRefKey)
                                    )
                                  }
                                  title={`Mở hồ sơ ${rowTitle}`}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-accent-soft text-accent text-[10px] font-semibold cursor-pointer hover:brightness-110 transition shrink-0"
                                >
                                  <span>Mở hồ sơ</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </button>
                              )}
                          </div>
                          {rowSub && (
                            <div className="text-[10.5px] ink-muted truncate">
                              {rowSub}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Slim Row Controls */}
                      {canMutateRow && (
                        <div className="flex items-center gap-0.5 shrink-0">
                          {rowBusy && (
                            <Loader2 className="w-3 h-3 animate-spin text-accent mr-1" />
                          )}
                          <button
                            type="button"
                            disabled={
                              !connected || isMutating || row.index <= 0
                            }
                            onClick={() =>
                              void executeRowMutation(`up_${row.rowId}`, {
                                tableId: activeDetail.id,
                                op: "move_up",
                                rowId: row.rowId,
                                rowIndex: row.index,
                              })
                            }
                            title="Di chuyển lên"
                            className="btn-ghost h-6 px-1.5 rounded-md inline-flex items-center gap-1 text-[10.5px] font-medium cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                          >
                            <ArrowUp className="w-3 h-3" />
                            <span className="hidden sm:inline">Lên</span>
                          </button>

                          <button
                            type="button"
                            disabled={
                              !connected ||
                              isMutating ||
                              row.index >= activeDetail.rows.length - 1
                            }
                            onClick={() =>
                              void executeRowMutation(`down_${row.rowId}`, {
                                tableId: activeDetail.id,
                                op: "move_down",
                                rowId: row.rowId,
                                rowIndex: row.index,
                              })
                            }
                            title="Di chuyển xuống"
                            className="btn-ghost h-6 px-1.5 rounded-md inline-flex items-center gap-1 text-[10.5px] font-medium cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                          >
                            <ArrowDown className="w-3 h-3" />
                            <span className="hidden sm:inline">Xuống</span>
                          </button>

                          <button
                            type="button"
                            disabled={!connected || isMutating}
                            onClick={() =>
                              void executeRowMutation(`dup_${row.rowId}`, {
                                tableId: activeDetail.id,
                                op: "duplicate",
                                rowId: row.rowId,
                                rowIndex: row.index,
                              })
                            }
                            title="Nhân bản dòng này"
                            className="btn-ghost h-6 px-1.5 rounded-md inline-flex items-center gap-1 text-[10.5px] font-medium cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                          >
                            <Copy className="w-3 h-3" />
                            <span className="hidden sm:inline">Nhân bản</span>
                          </button>

                          <button
                            type="button"
                            disabled={!connected || isMutating}
                            onClick={() =>
                              void executeRowMutation(`del_${row.rowId}`, {
                                tableId: activeDetail.id,
                                op: "delete",
                                rowId: row.rowId,
                                rowIndex: row.index,
                              })
                            }
                            title="Xóa dòng này"
                            className={`h-6 px-1.5 rounded-md inline-flex items-center gap-1 text-[10.5px] font-semibold transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                              dark
                                ? "text-rose-400 hover:bg-rose-500/16"
                                : "text-rose-600 hover:bg-rose-500/14"
                            }`}
                          >
                            <Trash2 className="w-3 h-3" />
                            <span className="hidden sm:inline">Xóa</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Editable Cells Compact Grid */}
                    {!isCollapsed && (
                      <div className="p-2.5">
                        {row.cells.length === 0 ? (
                          <div className="text-[11px] ink-muted px-1 py-0.5">
                            Dòng này không có trường con bổ sung.
                          </div>
                        ) : (
                          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-1.5">
                            {row.cells.map((cell, cellIndex) =>
                              renderEditableCell(
                                activeDetail.id,
                                row,
                                cell,
                                cellIndex,
                                activeDetail.isReadOnly
                              )
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : null}
        </section>
      </div>

      {/* =================================================================
          DB RECORD PICKER MODAL (Add DB Row / Change dbrecord Cell)
         ================================================================= */}
      {pickerTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !pickerSubmitting) {
              setPickerTarget(null);
            }
          }}
        >
          <div className="surface-modal rounded-2xl w-full max-w-[470px] max-h-[85vh] flex flex-col p-4 space-y-3 animate-enter">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wider text-accent">
                    Chọn bản ghi cơ sở dữ liệu
                  </span>
                  <span className="px-1.5 py-0.5 rounded-full bg-accent-soft text-accent text-[10px] font-bold">
                    {getDbTableTypeLabel(pickerTarget.dbTableType)}
                  </span>
                </div>
                <h3 className="text-[15px] font-bold ink-primary truncate mt-0.5">
                  {pickerTarget.kind === "add_row"
                    ? `Thêm vào "${pickerTarget.tableName}"`
                    : `Đổi "${pickerTarget.field.name}"`}
                </h3>
              </div>
              <button
                type="button"
                disabled={pickerSubmitting}
                onClick={() => setPickerTarget(null)}
                className="btn-ghost w-7 h-7 rounded-full flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Search Input */}
            <div className="surface-well flex items-center gap-2 h-8 px-2.5 rounded-lg">
              {pickerSearching ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-accent shrink-0" />
              ) : (
                <Search className="w-3.5 h-3.5 ink-muted shrink-0" />
              )}
              <input
                type="text"
                autoFocus
                value={pickerQuery}
                onChange={(e) => setPickerQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    void runDbPickerSearch(
                      pickerTarget.dbTableType,
                      pickerQuery
                    );
                  }
                }}
                placeholder={`Tìm ${getDbTableTypeLabel(
                  pickerTarget.dbTableType
                ).toLowerCase()}...`}
                className="flex-1 bg-transparent outline-none text-[12px] ink-primary placeholder:text-[var(--ink-muted)] min-w-0"
              />
              {pickerQuery && (
                <button
                  type="button"
                  onClick={() => setPickerQuery("")}
                  className="btn-ghost w-5 h-5 rounded-full flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {pickerSubmitError && (
              <div
                className={`rounded-lg px-2.5 py-1.5 text-[11.5px] font-medium ${
                  dark
                    ? "bg-rose-500/15 text-rose-300"
                    : "bg-rose-500/12 text-rose-700"
                }`}
              >
                {pickerSubmitError}
              </div>
            )}

            {/* Results List */}
            <div className="surface-well rounded-xl p-1 flex-1 min-h-[180px] max-h-[320px] overflow-y-auto space-y-0.5">
              {pickerSearching ? (
                <div className="py-8 flex items-center justify-center gap-2 text-[11.5px] ink-muted">
                  <Loader2 className="w-4 h-4 animate-spin text-accent" />
                  <span>Đang tìm trong cơ sở dữ liệu FM27...</span>
                </div>
              ) : pickerError ? (
                <div className="py-6 px-4 text-center space-y-2">
                  <div
                    className={`text-[11.5px] font-medium ${
                      dark ? "text-rose-400" : "text-rose-600"
                    }`}
                  >
                    {pickerError}
                  </div>
                  <button
                    type="button"
                    disabled={!connected}
                    onClick={() =>
                      void runDbPickerSearch(
                        pickerTarget.dbTableType,
                        pickerQuery
                      )
                    }
                    className="btn-tonal inline-flex items-center gap-1.5 h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-45"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Thử lại</span>
                  </button>
                </div>
              ) : pickerResults.length === 0 ? (
                <div className="py-8 px-4 text-center text-[11.5px] ink-muted">
                  {pickerQuery.trim()
                    ? `Không tìm thấy kết quả khớp "${pickerQuery}"`
                    : "Nhập từ khóa để tìm bản ghi trong cơ sở dữ liệu FM27."}
                </div>
              ) : (
                pickerResults.map((item) => {
                  const itemKind = dbTableTypeToKind(
                    item.tableType ?? pickerTarget?.dbTableType
                  );
                  return (
                    <button
                      key={`${item.refKey}_${item.dbIndex ?? item.uid}`}
                      type="button"
                      disabled={pickerSubmitting}
                      onClick={() => void handleSelectPickerRecord(item)}
                      className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-[12px] row-interactive ink-primary transition cursor-pointer disabled:opacity-50"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate font-medium">{item.name}</span>
                        {inferIsWomenEntity({
                          name: item.name,
                          kind: itemKind,
                          isFemale: item.isFemale,
                        }) && (
                          <span
                            title="Bóng đá nữ (Women's Football)"
                            className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-semibold leading-none shrink-0 whitespace-nowrap ${getWomenBadgeClass(
                              dark
                            )}`}
                          >
                            {getWomenBadgeLabel(itemKind)}
                          </span>
                        )}
                      </span>
                      <span className="inline-flex items-center gap-1.5 shrink-0 text-[10.5px] font-mono-code tabular-nums ink-muted">
                        {item.uid > 0 ? (
                          <span>#{item.uid}</span>
                        ) : item.dbIndex !== undefined ? (
                          <span>idx {item.dbIndex}</span>
                        ) : null}
                        {pickerSubmitting ? (
                          <Loader2 className="w-3 h-3 animate-spin text-accent" />
                        ) : (
                          <Check className="w-3.5 h-3.5 text-accent opacity-70" />
                        )}
                      </span>
                    </button>
                  );
                })
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={pickerSubmitting}
                onClick={() => setPickerTarget(null)}
                className="btn-tonal h-7 px-3.5 rounded-lg text-[11.5px] cursor-pointer disabled:opacity-50"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
