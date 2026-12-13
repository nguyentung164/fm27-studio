import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Database,
  ExternalLink,
  ListOrdered,
  Loader2,
  Lock,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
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
  TableRowMutationResult,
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
import {
  buildTableBaselineKey,
  buildTableRestorePlan,
  captureTableBaseline,
  computeTableSnapshotDiff,
  extractTableSessionPrefix,
  isRecordAlreadyInTable,
  type TableBaselineSnapshot,
} from "../utils/tableSnapshot";
import { MoneyInput } from "./MoneyInput";

export interface DynamicTablesPanelProps {
  tables: EditorTableSummary[];
  dark: boolean;
  connected: boolean;
  currencySymbol: string;
  entityKey?: string;
  entityKind?: EntityKind;
  onLoadTable?: (tableId: string) => Promise<EditorTableDetail>;
  onMutateTableRow?: (
    req: TableRowMutationRequest
  ) => Promise<TableRowMutationResult>;
  onSearchDbRecords?: (
    tableType: number,
    query: string,
    contextMode?: string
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
  initialTableDetails?: Record<string, EditorTableDetail>;
}

type DerivedTableColumn = {
  key: string;
  name: string;
  cellKind: FieldItem["kind"];
  semanticType?: FieldItem["semanticType"];
  dbTableType?: number;
  allReadOnly: boolean;
  isColor: boolean;
  isBoolean: boolean;
  isNumeric: boolean;
  isDate: boolean;
  isDbRecord: boolean;
};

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
  entityKey,
  entityKind,
  onLoadTable,
  onMutateTableRow,
  onSearchDbRecords,
  onSetDbRecordField,
  onSetTableCellField,
  onChangeCellField,
  onOpenRelatedEntity,
  initialTableDetails,
}) => {
  const [tableFilter, setTableFilter] = useState("");
  const [selectedTableId, setSelectedTableId] = useState<string | null>(
    () => tables[0]?.id ?? null
  );
  const [tableDetails, setTableDetails] = useState<
    Record<string, EditorTableDetail>
  >(() => initialTableDetails ?? {});
  const [loadingTableId, setLoadingTableId] = useState<string | null>(null);
  const [tableError, setTableError] = useState<string | null>(null);

  const [mutatingKey, setMutatingKey] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmRestore, setConfirmRestore] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);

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
  const [pickerSelectedMap, setPickerSelectedMap] = useState<
    Map<string, DbSearchResult>
  >(() => new Map());
  const [pickerProgress, setPickerProgress] = useState<{
    current: number;
    total: number;
    label: string;
  } | null>(null);
  const [pickerBatchReport, setPickerBatchReport] = useState<{
    succeeded: string[];
    failed: Array<{ name: string; error: string }>;
  } | null>(null);

  const mountedRef = useRef(true);
  const loadSeqRef = useRef(0);
  const pickerSeqRef = useRef(0);
  const pickerSubmittingRef = useRef(false);
  const restoringRef = useRef(false);
  const baselinesRef = useRef<Record<string, TableBaselineSnapshot>>({});
  const entityKeyRef = useRef(entityKey);
  entityKeyRef.current = entityKey;
  const prevEntityKeyRef = useRef(entityKey);
  const busyCellIdsRef = useRef<Set<string>>(new Set());
  const cellOverridesRef = useRef(cellOverrides);
  cellOverridesRef.current = cellOverrides;
  const selectedKeySignatureRef = useRef<string | null>(null);
  const tablesRef = useRef(tables);
  tablesRef.current = tables;

  // Fit the master/detail panes to the visible height of the scrolling <main>
  // (desktop two-column layout only; stacked layout keeps natural height).
  const fitGridRef = useRef<HTMLDivElement | null>(null);
  const [fitHeight, setFitHeight] = useState<number | null>(null);
  const hasTables = tables.length > 0;
  useEffect(() => {
    if (!hasTables || typeof window === "undefined") return;
    const grid = fitGridRef.current;
    if (!grid) return;
    const scroller = grid.closest("main") as HTMLElement | null;
    const mq = window.matchMedia("(min-width: 1024px)");
    let raf = 0;
    const measure = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (!mq.matches) {
          setFitHeight(null);
          return;
        }
        const gridRect = grid.getBoundingClientRect();
        let available: number;
        if (scroller) {
          const sRect = scroller.getBoundingClientRect();
          const padBottom =
            parseFloat(window.getComputedStyle(scroller).paddingBottom) || 0;
          const topInContent = gridRect.top - sRect.top + scroller.scrollTop;
          available = scroller.clientHeight - topInContent - padBottom;
        } else {
          available = window.innerHeight - (gridRect.top + window.scrollY) - 16;
        }
        const next = Math.max(460, Math.floor(available));
        setFitHeight((prev) => (prev === next ? prev : next));
      });
    };
    measure();
    // Re-measure after the view's enter animation (transform) settles.
    const settleTimer = window.setTimeout(measure, 400);
    window.addEventListener("resize", measure);
    mq.addEventListener?.("change", measure);
    const ro =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (ro) {
      if (scroller) ro.observe(scroller);
      // Content above the grid (e.g. hero card) changing size shifts its top;
      // re-measuring after our own height change is idempotent (same top).
      const content = scroller?.firstElementChild;
      if (content) ro.observe(content);
    }
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(settleTimer);
      window.removeEventListener("resize", measure);
      mq.removeEventListener?.("change", measure);
      ro?.disconnect();
    };
  }, [hasTables]);
  const tableDetailsRef = useRef(tableDetails);
  tableDetailsRef.current = tableDetails;
  const onLoadTableRef = useRef(onLoadTable);
  onLoadTableRef.current = onLoadTable;
  const onSearchDbRecordsRef = useRef(onSearchDbRecords);
  onSearchDbRecordsRef.current = onSearchDbRecords;

  const tablesStructureSignature = useMemo(
    () =>
      `${entityKey ?? ""}||${tables
        .map((t) => `${t.id}:${t.path}:${t.name}`)
        .join("|")}`,
    [tables, entityKey]
  );

  const recordBaselineIfMissing = useCallback((detail: EditorTableDetail) => {
    const key = buildTableBaselineKey(detail, entityKeyRef.current);
    if (baselinesRef.current[key]) return;
    const keys = Object.keys(baselinesRef.current);
    if (keys.length >= 120) {
      keys
        .sort(
          (a, b) =>
            (baselinesRef.current[a]?.capturedAt ?? 0) -
            (baselinesRef.current[b]?.capturedAt ?? 0)
        )
        .slice(0, 40)
        .forEach((k) => {
          delete baselinesRef.current[k];
        });
    }
    baselinesRef.current[key] = captureTableBaseline(detail);
  }, []);

  const carryOverBaselineIfRemapped = useCallback(
    (oldTableId: string, newTableId: string, path: string, name: string) => {
      if (
        !oldTableId ||
        !newTableId ||
        oldTableId === newTableId ||
        entityKeyRef.current
      ) {
        return;
      }
      const oldPrefix = extractTableSessionPrefix(oldTableId);
      const newPrefix = extractTableSessionPrefix(newTableId);
      if (oldPrefix === newPrefix) return;
      const oldKey = `${oldPrefix}::${path}::${name}`;
      const newKey = `${newPrefix}::${path}::${name}`;
      if (baselinesRef.current[oldKey] && !baselinesRef.current[newKey]) {
        baselinesRef.current[newKey] = baselinesRef.current[oldKey];
      }
    },
    []
  );

  const closePicker = useCallback(() => {
    setPickerTarget(null);
    setPickerSelectedMap(new Map());
    setPickerProgress(null);
    setPickerBatchReport(null);
    setPickerSubmitError(null);
  }, []);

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
    const entityChanged = prevEntityKeyRef.current !== entityKey;
    prevEntityKeyRef.current = entityKey;
    const currentTables = tablesRef.current;

    const remapSelectedId = () => {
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
    };

    // During an active multi-add batch or restore on the same entity, preserve in-flight UI state
    if (
      !entityChanged &&
      (pickerSubmittingRef.current || restoringRef.current)
    ) {
      remapSelectedId();
      return;
    }

    loadSeqRef.current += 1;
    pickerSeqRef.current += 1;
    setLoadingTableId(null);
    setPickerSearching(false);
    setTableDetails({});
    tableDetailsRef.current = {};
    setTableError(null);
    setMutationError(null);
    setConfirmClear(false);
    setConfirmRestore(false);
    setRestoreNotice(null);
    setCellDrafts({});
    setCellOverrides({});
    cellOverridesRef.current = {};
    setBusyCellIds({});
    busyCellIdsRef.current.clear();
    closePicker();

    remapSelectedId();
  }, [tablesStructureSignature, entityKey, closePicker]);

  const loadTableDetail = useCallback(
    async (tableId: string): Promise<EditorTableDetail | null> => {
      const loader = onLoadTableRef.current;
      if (!loader) {
        setTableError("Chức năng đọc bảng động chưa được kết nối.");
        return null;
      }
      if (!connected) {
        setTableError("Chưa kết nối FM27 — không thể đọc chi tiết bảng.");
        return null;
      }
      const seq = ++loadSeqRef.current;
      setLoadingTableId(tableId);
      setTableError(null);
      setMutationError(null);
      try {
        const detail = await loader(tableId);
        if (loadSeqRef.current !== seq) return null;
        if (!detail || !detail.ok) {
          setTableError(
            detail?.error?.trim() ||
              "Không thể đọc dữ liệu bảng từ FM27 Bridge."
          );
          return null;
        }
        recordBaselineIfMissing(detail);
        setTableDetails((prev) => {
          const next: Record<string, EditorTableDetail> = {
            ...prev,
            [tableId]: detail,
          };
          if (detail.id && detail.id !== tableId) {
            next[detail.id] = detail;
          }
          tableDetailsRef.current = next;
          return next;
        });
        setCellDrafts({});
        setCellOverrides({});
        cellOverridesRef.current = {};
        return detail;
      } catch (err) {
        if (loadSeqRef.current !== seq) return null;
        setTableError(
          err instanceof Error && err.message.trim()
            ? err.message.trim()
            : "Lỗi khi tải dữ liệu bảng từ FM27 Bridge."
        );
        return null;
      } finally {
        if (loadSeqRef.current === seq) {
          setLoadingTableId((cur) => (cur === tableId ? null : cur));
        }
      }
    },
    [connected, recordBaselineIfMissing]
  );

  // Lazy load whenever selectedTableId or tablesStructureSignature changes and detail isn't cached yet
  useEffect(() => {
    setConfirmClear(false);
    setConfirmRestore(false);
    setRestoreNotice(null);
    setMutationError(null);
    if (!selectedTableId) return;
    const summary = tablesRef.current.find((t) => t.id === selectedTableId);
    if (!summary) return;
    selectedKeySignatureRef.current = `${summary.path}::${summary.name}`;
    if (pickerSubmittingRef.current || restoringRef.current) return;
    if (tableDetailsRef.current[selectedTableId]) {
      setTableError(null);
      return;
    }
    void loadTableDetail(selectedTableId);
  }, [selectedTableId, tablesStructureSignature, loadTableDetail]);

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
        closePicker();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [pickerTarget, pickerSubmitting, closePicker]);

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
        const contextMode =
          dbTableType === 25 &&
          (entityKind === "club" || entityKind === "national_team")
            ? "comp_team"
            : undefined;
        const res = await searcher(dbTableType, query.trim(), contextMode);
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
    [connected, entityKind]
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

  const derivedColumns = useMemo<DerivedTableColumn[]>(() => {
    if (!activeDetail || activeDetail.rows.length === 0) return [];
    const colMap = new Map<string, DerivedTableColumn>();
    const colOrder: string[] = [];

    for (const row of activeDetail.rows) {
      const nameCounts = new Map<string, number>();
      for (const cell of row.cells) {
        const baseName = cell.name?.trim() || "Giá trị";
        const occ = nameCounts.get(baseName) ?? 0;
        nameCounts.set(baseName, occ + 1);
        const colKey = `${baseName}__#${occ}`;
        const existing = colMap.get(colKey);
        const cellIsRo = Boolean(
          cell.isReadOnly || row.isReadOnly || activeDetail.isReadOnly
        );
        if (!existing) {
          const sem = cell.semanticType;
          colOrder.push(colKey);
          colMap.set(colKey, {
            key: colKey,
            name: baseName,
            cellKind: cell.kind,
            semanticType: sem,
            dbTableType: cell.dbTableType,
            allReadOnly: cellIsRo,
            isColor: cell.kind === "color" || sem === "color",
            isBoolean:
              cell.kind === "boolean" ||
              cell.kind === "bool" ||
              sem === "boolean",
            isNumeric:
              cell.kind === "number" ||
              cell.kind === "cash" ||
              cell.kind === "enum",
            isDate: cell.kind === "date" || sem === "date",
            isDbRecord: cell.kind === "dbrecord" || sem === "dbrecord",
          });
        } else {
          if (!cellIsRo) existing.allReadOnly = false;
          if (
            (existing.dbTableType === undefined || existing.dbTableType < 0) &&
            cell.dbTableType !== undefined &&
            cell.dbTableType >= 0
          ) {
            existing.dbTableType = cell.dbTableType;
          }
        }
      }
    }

    return colOrder.map((k) => colMap.get(k)!);
  }, [activeDetail]);

  const showRowSummaryCol = useMemo(() => {
    if (!activeDetail || activeDetail.rows.length === 0) return false;
    if (derivedColumns.length === 0) return true;
    return activeDetail.rows.some((row) => {
      if (row.cells.length === 0) return true;
      const title = (row.rowName || "").trim().toLowerCase();
      if (!title) return false;
      const matchedInCell = row.cells.some((c) => {
        const disp = (c.displayValue ?? "").trim().toLowerCase();
        const val = (c.value ?? "").trim().toLowerCase();
        return disp === title || val === title;
      });
      return !matchedInCell;
    });
  }, [activeDetail, derivedColumns.length]);

  const effectiveDetailForDiff = useMemo(() => {
    if (!activeDetail) return undefined;
    if (Object.keys(cellOverrides).length === 0) return activeDetail;
    return {
      ...activeDetail,
      rows: activeDetail.rows.map((row) => ({
        ...row,
        cells: row.cells.map((cell) => {
          const ov = cellOverrides[cell.id];
          if (!ov) return cell;
          return {
            ...cell,
            value: ov.value,
            displayValue: ov.displayValue ?? cell.displayValue,
          };
        }),
      })),
    };
  }, [activeDetail, cellOverrides]);

  const activeBaseline = useMemo(() => {
    if (!effectiveDetailForDiff) return undefined;
    const key = buildTableBaselineKey(effectiveDetailForDiff, entityKey);
    return baselinesRef.current[key];
  }, [effectiveDetailForDiff, entityKey]);

  const snapshotDiff = useMemo(() => {
    if (!activeBaseline || !effectiveDetailForDiff) return null;
    return computeTableSnapshotDiff(activeBaseline, effectiveDetailForDiff);
  }, [activeBaseline, effectiveDetailForDiff]);

  const pickerDetail = useMemo(() => {
    if (!pickerTarget || pickerTarget.kind !== "add_row") return undefined;
    return (
      tableDetails[pickerTarget.tableId] ??
      (activeDetail && activeDetail.id === pickerTarget.tableId
        ? activeDetail
        : undefined)
    );
  }, [pickerTarget, tableDetails, activeDetail]);

  const isMutating = mutatingKey !== null || pickerSubmitting;

  const getPickerItemKey = (item: DbSearchResult): string =>
    item.refKey ||
    `${item.tableType}_${item.dbIndex ?? item.uid}_${item.name}`;

  const togglePickerSelection = (item: DbSearchResult) => {
    if (pickerSubmittingRef.current || pickerSubmitting) return;
    if (pickerTarget?.kind === "add_row" && isRecordAlreadyInTable(item, pickerDetail)) {
      return;
    }
    const key = getPickerItemKey(item);
    setPickerSelectedMap((prev) => {
      const next = new Map(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.set(key, item);
      }
      return next;
    });
  };

  const executeRowMutation = async (
    key: string,
    req: TableRowMutationRequest
  ) => {
    if (!onMutateTableRow || !connected || isMutating) return;
    setMutatingKey(key);
    setMutationError(null);
    setConfirmClear(false);
    setConfirmRestore(false);
    setRestoreNotice(null);
    try {
      const res = await onMutateTableRow(req);
      if (!res || !res.ok) {
        setMutationError(
          res?.error?.trim() || "Thao tác bảng không thành công trong FM27."
        );
        return;
      }
      const reloadTid = res.tableId || req.tableId;
      const meta = activeDetail ?? selectedSummary;
      if (meta && reloadTid !== req.tableId) {
        carryOverBaselineIfRemapped(req.tableId, reloadTid, meta.path, meta.name);
      }
      if (reloadTid !== selectedTableId) {
        setSelectedTableId(reloadTid);
      }
      await loadTableDetail(reloadTid);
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
    setPickerSelectedMap(new Map());
    setPickerProgress(null);
    setPickerBatchReport(null);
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
    setPickerSelectedMap(new Map());
    setPickerProgress(null);
    setPickerBatchReport(null);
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
    if (
      pickerTarget.kind === "add_row" &&
      isRecordAlreadyInTable(item, pickerDetail)
    ) {
      return;
    }
    pickerSubmittingRef.current = true;
    setPickerSubmitting(true);
    setPickerSubmitError(null);
    setPickerBatchReport(null);
    try {
      if (pickerTarget.kind === "add_row") {
        if (!onMutateTableRow) {
          setPickerSubmitError("Chưa hỗ trợ thêm dòng bản ghi DB.");
          return;
        }
        const res = await onMutateTableRow({
          tableId: pickerTarget.tableId,
          op: "add_record",
          recordRefKey: item.refKey,
          dbTableType: item.tableType ?? pickerTarget.dbTableType,
          dbIndex: item.dbIndex,
        });
        if (!res || !res.ok) {
          setPickerSubmitError(
            res?.error?.trim() || "FM27 từ chối thêm bản ghi này vào bảng."
          );
          return;
        }
        const reloadTid = res.tableId || pickerTarget.tableId;
        const meta = pickerDetail ?? selectedSummary;
        if (meta && reloadTid !== pickerTarget.tableId) {
          carryOverBaselineIfRemapped(
            pickerTarget.tableId,
            reloadTid,
            meta.path,
            meta.name
          );
        }
        closePicker();
        if (reloadTid !== selectedTableId) {
          setSelectedTableId(reloadTid);
        }
        await loadTableDetail(reloadTid);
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
        closePicker();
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

  const handleBatchAddPickerRecords = async () => {
    if (
      !pickerTarget ||
      pickerTarget.kind !== "add_row" ||
      !connected ||
      pickerSubmittingRef.current
    ) {
      return;
    }
    const entries = Array.from(pickerSelectedMap.entries());
    if (entries.length === 0) return;
    if (!onMutateTableRow) {
      setPickerSubmitError("Chưa hỗ trợ thêm dòng bản ghi DB.");
      return;
    }

    pickerSubmittingRef.current = true;
    setPickerSubmitting(true);
    setPickerSubmitError(null);
    setPickerBatchReport(null);

    let currentTableId = pickerTarget.tableId;
    const meta = pickerDetail ?? selectedSummary;
    const succeededKeys = new Set<string>();
    const succeededNames: string[] = [];
    const failedEntries: Array<{ name: string; error: string }> = [];

    try {
      for (let i = 0; i < entries.length; i++) {
        if (!mountedRef.current) return;
        const [selKey, item] = entries[i];
        setPickerProgress({
          current: i + 1,
          total: entries.length,
          label: item.name,
        });
        try {
          const res = await onMutateTableRow({
            tableId: currentTableId,
            op: "add_record",
            recordRefKey: item.refKey,
            dbTableType: item.tableType ?? pickerTarget.dbTableType,
            dbIndex: item.dbIndex,
          });
          if (res?.tableId && res.tableId !== currentTableId) {
            if (meta) {
              carryOverBaselineIfRemapped(
                currentTableId,
                res.tableId,
                meta.path,
                meta.name
              );
            }
            currentTableId = res.tableId;
          }
          if (res && res.ok) {
            succeededKeys.add(selKey);
            succeededNames.push(item.name);
          } else {
            failedEntries.push({
              name: item.name,
              error:
                res?.error?.trim() ||
                "FM27 từ chối thêm bản ghi này vào bảng.",
            });
          }
        } catch (err) {
          failedEntries.push({
            name: item.name,
            error:
              err instanceof Error && err.message.trim()
                ? err.message.trim()
                : "Lỗi kết nối khi thêm bản ghi.",
          });
        }
      }

      if (!mountedRef.current) return;

      if (currentTableId !== selectedTableId) {
        setSelectedTableId(currentTableId);
      }

      // Reload table detail once at the end of the batch
      if (succeededKeys.size > 0 && onLoadTableRef.current) {
        await loadTableDetail(currentTableId);
        if (!mountedRef.current) return;
      }

      if (failedEntries.length === 0) {
        closePicker();
      } else {
        setPickerTarget((prev) =>
          prev && prev.kind === "add_row" && prev.tableId !== currentTableId
            ? { ...prev, tableId: currentTableId }
            : prev
        );
        setPickerSelectedMap((prev) => {
          const next = new Map(prev);
          for (const key of succeededKeys) {
            next.delete(key);
          }
          return next;
        });
        setPickerBatchReport({
          succeeded: succeededNames,
          failed: failedEntries,
        });
      }
    } finally {
      pickerSubmittingRef.current = false;
      if (mountedRef.current) {
        setPickerProgress(null);
        setPickerSubmitting(false);
      }
    }
  };

  const handleRestoreTable = async () => {
    const targetDetail = effectiveDetailForDiff ?? activeDetail;
    if (!targetDetail || !activeBaseline || !connected || isMutating) return;

    const initialPlan = buildTableRestorePlan(activeBaseline, targetDetail);
    setConfirmRestore(false);
    setConfirmClear(false);
    setMutationError(null);
    setRestoreNotice(null);

    if (initialPlan.steps.length === 0) {
      if (initialPlan.manualNotes.length > 0) {
        setRestoreNotice(initialPlan.manualNotes.join(" "));
      }
      return;
    }

    restoringRef.current = true;
    setMutatingKey("restore");

    let currentTableId = targetDetail.id;
    const failures: string[] = [];
    const manualNotes = [...initialPlan.manualNotes];
    let totalSteps = initialPlan.steps.length;
    let doneSteps = 0;

    try {
      // Phase 1: Delete added rows in descending rowIndex order
      if (initialPlan.deleteSteps.length > 0) {
        if (!onMutateTableRow) {
          failures.push("Chưa hỗ trợ xóa dòng để khôi phục.");
        } else {
          for (const step of initialPlan.deleteSteps) {
            if (!mountedRef.current) return;
            doneSteps += 1;
            setRestoreProgress({
              current: doneSteps,
              total: totalSteps,
              label: `Xóa ${step.label}`,
            });
            try {
              const res = await onMutateTableRow({
                tableId: currentTableId,
                op: "delete",
                rowId: step.rowId,
                rowIndex: step.rowIndex,
              });
              if (res?.tableId && res.tableId !== currentTableId) {
                carryOverBaselineIfRemapped(
                  currentTableId,
                  res.tableId,
                  targetDetail.path,
                  targetDetail.name
                );
                currentTableId = res.tableId;
              }
              if (!res || !res.ok) {
                failures.push(
                  `Xóa ${step.label}: ${res?.error?.trim() || "FM27 từ chối"}`
                );
              }
            } catch (err) {
              failures.push(
                `Xóa ${step.label}: ${
                  err instanceof Error && err.message.trim()
                    ? err.message.trim()
                    : "Lỗi kết nối"
                }`
              );
            }
          }
        }
      }

      // Phase 2: Re-add missing DB-record rows
      if (initialPlan.addSteps.length > 0) {
        if (!onMutateTableRow) {
          failures.push("Chưa hỗ trợ thêm lại bản ghi DB.");
        } else {
          for (const step of initialPlan.addSteps) {
            if (!mountedRef.current) return;
            doneSteps += 1;
            setRestoreProgress({
              current: doneSteps,
              total: totalSteps,
              label: `Thêm lại ${step.label}`,
            });
            try {
              const res = await onMutateTableRow({
                tableId: currentTableId,
                op: "add_record",
                recordRefKey: step.recordRefKey,
                dbTableType: step.dbTableType,
                dbIndex: step.dbIndex,
              });
              if (res?.tableId && res.tableId !== currentTableId) {
                carryOverBaselineIfRemapped(
                  currentTableId,
                  res.tableId,
                  targetDetail.path,
                  targetDetail.name
                );
                currentTableId = res.tableId;
              }
              if (!res || !res.ok) {
                failures.push(
                  `Thêm lại ${step.label}: ${
                    res?.error?.trim() || "FM27 từ chối"
                  }`
                );
              }
            } catch (err) {
              failures.push(
                `Thêm lại ${step.label}: ${
                  err instanceof Error && err.message.trim()
                    ? err.message.trim()
                    : "Lỗi kết nối"
                }`
              );
            }
          }
        }
      }

      // Refresh table detail between structural phases and cell-restore phase
      // so rowId / cell.id handles are fresh (and re-added rows' cells are included)
      let cellStepsToRun = initialPlan.cellSteps;
      if (
        (initialPlan.deleteSteps.length > 0 ||
          initialPlan.addSteps.length > 0) &&
        onLoadTableRef.current
      ) {
        if (!mountedRef.current) return;
        setRestoreProgress({
          current: doneSteps,
          total: Math.max(totalSteps, doneSteps),
          label: "Đang đồng bộ lại bảng...",
        });
        const freshDetail = await loadTableDetail(currentTableId);
        if (!mountedRef.current) return;
        if (freshDetail) {
          if (freshDetail.id && freshDetail.id !== currentTableId) {
            carryOverBaselineIfRemapped(
              currentTableId,
              freshDetail.id,
              freshDetail.path,
              freshDetail.name
            );
            currentTableId = freshDetail.id;
          }
          const cellPlan = buildTableRestorePlan(activeBaseline, freshDetail);
          cellStepsToRun = cellPlan.cellSteps;
          totalSteps = doneSteps + cellStepsToRun.length;
        }
      }

      // Phase 3: Restore modified editable non-DB-record cells
      for (const step of cellStepsToRun) {
        if (!mountedRef.current) return;
        doneSteps += 1;
        setRestoreProgress({
          current: doneSteps,
          total: Math.max(totalSteps, doneSteps),
          label: `Ô ${step.cellName}`,
        });
        if (onSetTableCellField) {
          try {
            const res = await onSetTableCellField(
              currentTableId,
              step.cell,
              step.targetValue,
              { rowIndex: step.rowIndex, cellIndex: step.cellIndex }
            );
            if (
              res.reloadedTable?.id &&
              res.reloadedTable.id !== currentTableId
            ) {
              carryOverBaselineIfRemapped(
                currentTableId,
                res.reloadedTable.id,
                res.reloadedTable.path,
                res.reloadedTable.name
              );
              currentTableId = res.reloadedTable.id;
            }
            if (!res.ok) {
              failures.push(
                `${step.label}: ${res.error?.trim() || "FM27 từ chối"}`
              );
            }
          } catch (err) {
            failures.push(
              `${step.label}: ${
                err instanceof Error && err.message.trim()
                  ? err.message.trim()
                  : "Lỗi kết nối"
              }`
            );
          }
        } else {
          onChangeCellField(step.cell, step.targetValue);
        }
      }

      if (!mountedRef.current) return;

      if (currentTableId !== selectedTableId) {
        setSelectedTableId(currentTableId);
      }
      if (onLoadTableRef.current) {
        await loadTableDetail(currentTableId);
      }

      if (!mountedRef.current) return;

      if (failures.length > 0) {
        setMutationError(
          `Khôi phục hoàn tất với ${failures.length} lỗi: ${failures
            .slice(0, 3)
            .join(" • ")}${
            failures.length > 3 ? ` (+${failures.length - 3} lỗi khác)` : ""
          }`
        );
      }
      if (manualNotes.length > 0) {
        setRestoreNotice(manualNotes.join(" "));
      }
    } finally {
      restoringRef.current = false;
      if (mountedRef.current) {
        setRestoreProgress(null);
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
          if (targetId !== tableId) {
            carryOverBaselineIfRemapped(
              tableId,
              targetId,
              freshTable.path,
              freshTable.name
            );
          }
          recordBaselineIfMissing(freshTable);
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
    tableIsReadOnly: boolean,
    colAllReadOnly: boolean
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
      const textVal = colorHex ?? (committedDisplay || committedVal || "—");
      return (
        <div className="flex items-center gap-1.5 min-w-0 opacity-85">
          {colorHex && (
            <span
              className="w-3.5 h-3.5 rounded-[4px] shrink-0"
              style={{
                backgroundColor: colorHex,
                boxShadow: swatchInsetShadow,
              }}
            />
          )}
          <span
            className="text-[12px] font-medium ink-secondary truncate max-w-[240px]"
            title={textVal}
          >
            {textVal}
          </span>
          {!colAllReadOnly && (
            <Lock className="w-2.5 h-2.5 ink-muted opacity-70 shrink-0" />
          )}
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
          className="inline-flex items-center gap-2 whitespace-nowrap"
          title={`${cell.name}: ${checked ? "Đang bật" : "Đang tắt"}`}
        >
          <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label={cell.name}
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
            className={`w-8 h-4.5 rounded-full p-0.5 transition-colors duration-150 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0 ${
              checked
                ? "bg-accent"
                : dark
                ? "bg-white/[0.14]"
                : "bg-slate-900/[0.16]"
            }`}
          >
            <div
              className={`w-3.5 h-3.5 rounded-full bg-white shadow-sm transition-transform duration-150 ${
                checked ? "translate-x-3.5" : "translate-x-0"
              }`}
            />
          </button>
          <span
            className={`text-[11px] font-medium ${
              checked ? "ink-primary" : "ink-muted"
            }`}
          >
            {checked ? "Bật" : "Tắt"}
          </span>
          {isCellBusy && (
            <Loader2 className="w-3 h-3 animate-spin text-accent shrink-0" />
          )}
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
        <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <input
            type="date"
            aria-label={cell.name}
            title={
              isoVal
                ? `${cell.name}: ${formatIsoDateDisplay(isoVal)}`
                : cell.name
            }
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
            className="surface-well w-[132px] h-7 px-2 rounded-md text-[11.5px] font-mono-code font-semibold tabular-nums ink-primary outline-none disabled:opacity-50"
          />
          {isCellBusy && (
            <Loader2 className="w-3 h-3 animate-spin text-accent shrink-0" />
          )}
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
        <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <label
            className="relative w-6.5 h-6.5 rounded-md overflow-hidden shrink-0 cursor-pointer"
            style={{
              backgroundColor: resolvedHex,
              boxShadow: swatchInsetShadow,
            }}
            title={`Chọn màu (${cell.name})`}
          >
            <input
              type="color"
              aria-label={cell.name}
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
            aria-label={`${cell.name} hex`}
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
            className="surface-well w-[82px] h-7 px-2 rounded-md text-[11.5px] font-mono-code font-bold uppercase ink-primary outline-none disabled:opacity-50"
          />
          {isCellBusy && (
            <Loader2 className="w-3 h-3 animate-spin text-accent shrink-0" />
          )}
        </div>
      );
    }

    // 5. DBRecord cell
    if (cell.kind === "dbrecord" || sem === "dbrecord") {
      const hasValue = Boolean(
        (committedDisplay && committedDisplay.trim()) ||
          (committedVal && committedVal.trim())
      );
      return (
        <div className="flex items-center justify-between gap-2 min-w-[145px]">
          <span
            className={`text-[12px] font-semibold truncate max-w-[200px] ${
              hasValue ? "ink-primary" : "ink-muted italic"
            }`}
            title={committedDisplay || "Chưa chọn"}
          >
            {committedDisplay || "Chưa chọn"}
          </span>
          {onSetDbRecordField && onSearchDbRecords && (
            <button
              type="button"
              disabled={cellReadOnly || isMutating}
              onClick={() =>
                openPickerForCell(tableId, row.index, cellIndex, cell)
              }
              title='Đổi bản ghi DB liên kết (để xóa mục này, hãy dùng nút "Xóa" của dòng)'
              className="btn-tonal h-6.5 px-2 rounded-md text-[11px] font-semibold shrink-0 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              Đổi...
            </button>
          )}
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
        <div className="inline-flex items-center gap-1.5 whitespace-nowrap">
          {isCashLike && !isFloat ? (
            <MoneyInput
              aria-label={cell.name}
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
              className="surface-well w-[116px] h-7 px-2 rounded-md text-[12px] font-mono-code font-semibold ink-primary outline-none disabled:opacity-50"
            />
          ) : (
            <input
              type="text"
              aria-label={cell.name}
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
              className={`surface-well h-7 px-2 rounded-md text-[12px] font-mono-code font-semibold tabular-nums ink-primary outline-none disabled:opacity-50 ${
                isFloat || draftVal.length > 5 ? "w-[96px]" : "w-[74px]"
              }`}
            />
          )}
          {isCellBusy ? (
            <Loader2 className="w-3 h-3 animate-spin text-accent shrink-0" />
          ) : badgeText ? (
            <span
              className="text-[10.5px] font-semibold text-accent tabular-nums truncate max-w-[120px]"
              title={badgeText}
            >
              {badgeText}
            </span>
          ) : null}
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
      <div className="flex items-center gap-1.5 min-w-[125px]">
        <input
          type="text"
          aria-label={cell.name}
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
          className="surface-well w-full min-w-[120px] max-w-[240px] h-7 px-2 rounded-md text-[12px] ink-primary outline-none disabled:opacity-50"
        />
        {isCellBusy && (
          <Loader2 className="w-3 h-3 animate-spin text-accent shrink-0" />
        )}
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
  const headerPathClean = effectiveTable?.path
    ? cleanPathLabel(effectiveTable.path)
    : "";
  const hasAnyRowMutation = Boolean(
    activeDetail &&
      !activeDetail.isReadOnly &&
      onMutateTableRow &&
      activeDetail.rows.some((r) => !r.isReadOnly)
  );
  const hasAnyJumpInActions = Boolean(
    activeDetail &&
      !showRowSummaryCol &&
      onOpenRelatedEntity &&
      activeDetail.rows.some((r) =>
        Boolean(
          r.rowRecordRefKey &&
            resolveRelatedEntityKind(
              r.rowRecordTableType ?? activeDetail.dbTableType,
              r.rowRecordRefKey
            )
        )
      )
  );
  const hasActionCol = hasAnyRowMutation || hasAnyJumpInActions;

  return (
    <div className="space-y-2.5 animate-enter min-w-0">
      <div
        ref={fitGridRef}
        style={fitHeight != null ? { height: fitHeight } : undefined}
        className={`grid grid-cols-1 lg:grid-cols-[224px_minmax(0,1fr)] gap-2.5 ${
          fitHeight != null ? "items-stretch" : "items-start"
        }`}
      >
        {/* ===============================================================
            LEFT MASTER LIST: COMPACT TABLE SWITCHER
           =============================================================== */}
        <aside
          className={`surface-card rounded-xl p-3 space-y-2 min-w-0 ${
            fitHeight != null ? "flex flex-col min-h-0" : ""
          }`}
        >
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

          <div
            className={`space-y-0.5 overflow-y-auto pr-0.5 ${
              fitHeight != null ? "flex-1 min-h-0" : "max-h-[540px]"
            }`}
          >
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
            RIGHT DETAIL STAGE: COMPACT TOOLBAR + STANDARD DATA TABLE
           =============================================================== */}
        <section
          className={`surface-card rounded-xl overflow-hidden min-w-0 ${
            fitHeight != null ? "flex flex-col min-h-0" : ""
          }`}
        >
          {effectiveTable && (
            <div className="px-3.5 py-2.5 space-y-2">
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
                  {headerPathClean &&
                    headerPathClean !== effectiveTable.name && (
                      <div className="text-[10.5px] ink-muted truncate mt-0.5">
                        {headerPathClean}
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

                  {snapshotDiff?.hasChanges &&
                    !effectiveTable.isReadOnly &&
                    (onMutateTableRow || onSetTableCellField) && (
                      <button
                        type="button"
                        disabled={!connected || isMutating}
                        title={`Khôi phục ${snapshotDiff.totalChanges} thay đổi về trạng thái ban đầu khi mở bảng`}
                        onClick={() => {
                          if (!confirmRestore) {
                            setConfirmClear(false);
                            setConfirmRestore(true);
                            return;
                          }
                          void handleRestoreTable();
                        }}
                        className={`inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[11px] font-semibold transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          confirmRestore
                            ? "bg-amber-600 text-white hover:bg-amber-500"
                            : dark
                            ? "bg-amber-500/15 text-amber-300 hover:bg-amber-500/24"
                            : "bg-amber-500/14 text-amber-700 hover:bg-amber-500/22"
                        }`}
                      >
                        {mutatingKey === "restore" ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3 h-3" />
                        )}
                        <span>
                          {mutatingKey === "restore" && restoreProgress
                            ? `Đang khôi phục ${restoreProgress.current}/${restoreProgress.total}...`
                            : confirmRestore
                            ? "Xác nhận khôi phục?"
                            : `Khôi phục bảng (${snapshotDiff.totalChanges})`}
                        </span>
                      </button>
                    )}

                  {confirmRestore && (
                    <button
                      type="button"
                      onClick={() => setConfirmRestore(false)}
                      className="btn-ghost h-7 px-2 rounded-lg text-[11px] cursor-pointer"
                    >
                      Hủy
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
                            setConfirmRestore(false);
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

              {/* Restore Progress Banner */}
              {restoreProgress && (
                <div
                  className={`rounded-lg px-2.5 py-1.5 flex items-center gap-2 text-[11.5px] font-medium ${
                    dark
                      ? "bg-amber-500/15 text-amber-300"
                      : "bg-amber-500/14 text-amber-800"
                  }`}
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span className="truncate">
                    Đang khôi phục {restoreProgress.current}/
                    {restoreProgress.total}: {restoreProgress.label}...
                  </span>
                </div>
              )}

              {/* Restore Manual Notice Banner (non-DB missing rows) */}
              {restoreNotice && (
                <div
                  className={`rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11.5px] font-medium ${
                    dark
                      ? "bg-amber-500/15 text-amber-200"
                      : "bg-amber-500/14 text-amber-800"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5 min-w-0">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span className="break-words">{restoreNotice}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setRestoreNotice(null)}
                    className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-black/10 cursor-pointer shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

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

              {/* Inline Table Reload Error Banner (when cached detail still visible) */}
              {tableError && activeDetail && (
                <div
                  className={`rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11.5px] font-medium ${
                    dark
                      ? "bg-rose-500/15 text-rose-300"
                      : "bg-rose-500/12 text-rose-700"
                  }`}
                >
                  <span className="truncate">{tableError}</span>
                  <button
                    type="button"
                    disabled={!connected}
                    onClick={() => void loadTableDetail(activeDetail.id)}
                    className="btn-tonal h-6.5 px-2.5 rounded-md text-[11px] font-semibold cursor-pointer shrink-0"
                  >
                    Thử lại
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Table Detail Content States */}
          {loadingTableId && !activeDetail ? (
            <div className="px-3.5 pb-3.5 space-y-2">
              <div className="surface-elevated h-7 rounded-lg" />
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="grid grid-cols-4 gap-2 px-1 py-1.5"
                >
                  <div className="h-6 rounded-md skeleton" />
                  <div className="h-6 rounded-md skeleton" />
                  <div className="h-6 rounded-md skeleton" />
                  <div className="h-6 rounded-md skeleton" />
                </div>
              ))}
              <div className="flex items-center justify-center gap-2 text-[11px] ink-muted pt-1">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-accent" />
                <span>Đang tải chi tiết bảng từ FM27 Bridge...</span>
              </div>
            </div>
          ) : tableError && !activeDetail ? (
            <div className="px-4 py-6 text-center space-y-2.5">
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
            <div className="py-7 px-4 text-center space-y-2">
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
            <div
              className={
                fitHeight != null
                  ? "flex-1 min-h-0 overflow-auto"
                  : "overflow-x-auto"
              }
            >
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="surface-elevated text-[10.5px] font-semibold uppercase tracking-[0.04em] ink-muted">
                    <th className="py-2 pl-3.5 pr-2 w-10 text-center whitespace-nowrap">
                      #
                    </th>
                    {showRowSummaryCol && (
                      <th className="py-2 px-2.5 whitespace-nowrap min-w-[140px]">
                        Bản ghi
                      </th>
                    )}
                    {derivedColumns.map((col) => (
                      <th
                        key={col.key}
                        className="py-2 px-2.5 whitespace-nowrap"
                      >
                        <span className="inline-flex items-center gap-1">
                          {col.isDbRecord && (
                            <Database className="w-3 h-3 text-accent shrink-0" />
                          )}
                          {col.isColor && (
                            <Palette className="w-3 h-3 text-accent shrink-0" />
                          )}
                          <span>{col.name}</span>
                          {col.allReadOnly && (
                            <Lock className="w-2.5 h-2.5 ink-muted opacity-70 shrink-0" />
                          )}
                          {col.isDbRecord &&
                            col.dbTableType !== undefined &&
                            col.dbTableType >= 0 &&
                            col.dbTableType !== 74 && (
                              <span className="ml-0.5 px-1.5 py-0.5 rounded-full surface-card text-[9px] font-semibold normal-case tracking-normal ink-secondary">
                                {getDbTableTypeLabel(col.dbTableType)}
                              </span>
                            )}
                        </span>
                      </th>
                    ))}
                    {hasActionCol && (
                      <th className="py-2 pl-2.5 pr-3.5 text-right whitespace-nowrap">
                        Thao tác
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {activeDetail.rows.map((row) => {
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

                    const nameCounts = new Map<string, number>();
                    const cellByColKey = new Map<
                      string,
                      { cell: FieldItem; cellIndex: number }
                    >();
                    row.cells.forEach((cell, cellIndex) => {
                      const baseName = cell.name?.trim() || "Giá trị";
                      const occ = nameCounts.get(baseName) ?? 0;
                      nameCounts.set(baseName, occ + 1);
                      cellByColKey.set(`${baseName}__#${occ}`, {
                        cell,
                        cellIndex,
                      });
                    });

                    const jumpButton =
                      row.rowRecordRefKey && jumpKind && onOpenRelatedEntity ? (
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
                          className="inline-flex items-center gap-1 h-6 px-2 rounded-md bg-accent-soft text-accent text-[10.5px] font-semibold cursor-pointer hover:brightness-110 transition shrink-0 whitespace-nowrap"
                        >
                          <span>Mở hồ sơ</span>
                          <ExternalLink className="w-2.5 h-2.5" />
                        </button>
                      ) : null;

                    return (
                      <tr
                        key={`${row.rowId}_${row.index}`}
                        className="row-zebra row-interactive"
                      >
                        {/* Row Index */}
                        <td className="py-1.5 pl-3.5 pr-2 align-middle text-center whitespace-nowrap">
                          <span className="inline-flex items-center justify-center gap-1 text-[11px] font-mono-code font-bold tabular-nums ink-muted">
                            <span>{row.index + 1}</span>
                            {row.isReadOnly && (
                              <Lock className="w-2.5 h-2.5 opacity-70" />
                            )}
                          </span>
                        </td>

                        {/* Row Summary Column (when rowTitle isn't already in cells or row has no cells) */}
                        {showRowSummaryCol && (
                          <td className="py-1.5 px-2.5 align-middle">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <div className="min-w-0">
                                <div
                                  className="text-[12px] font-semibold ink-primary truncate max-w-[220px]"
                                  title={rowTitle}
                                >
                                  {rowTitle}
                                </div>
                                {rowSub && (
                                  <div
                                    className="text-[10.5px] ink-muted truncate max-w-[220px]"
                                    title={rowSub}
                                  >
                                    {rowSub}
                                  </div>
                                )}
                              </div>
                              {jumpButton}
                            </div>
                          </td>
                        )}

                        {/* Derived Data Cells */}
                        {derivedColumns.map((col) => {
                          const entry = cellByColKey.get(col.key);
                          return (
                            <td
                              key={col.key}
                              className="py-1.5 px-2.5 align-middle"
                            >
                              {entry ? (
                                renderEditableCell(
                                  activeDetail.id,
                                  row,
                                  entry.cell,
                                  entry.cellIndex,
                                  activeDetail.isReadOnly,
                                  col.allReadOnly
                                )
                              ) : (
                                <span className="text-[11.5px] ink-muted">
                                  —
                                </span>
                              )}
                            </td>
                          );
                        })}

                        {/* Row Actions Column (ALL buttons preserved!) */}
                        {hasActionCol && (
                          <td className="py-1.5 pl-2.5 pr-3.5 align-middle text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-0.5 whitespace-nowrap">
                              {rowBusy && (
                                <Loader2 className="w-3 h-3 animate-spin text-accent mr-1" />
                              )}
                              {!showRowSummaryCol && jumpButton}
                              {canMutateRow && (
                                <>
                                  <button
                                    type="button"
                                    disabled={
                                      !connected ||
                                      isMutating ||
                                      row.index <= 0
                                    }
                                    onClick={() =>
                                      void executeRowMutation(
                                        `up_${row.rowId}`,
                                        {
                                          tableId: activeDetail.id,
                                          op: "move_up",
                                          rowId: row.rowId,
                                          rowIndex: row.index,
                                        }
                                      )
                                    }
                                    title="Di chuyển lên"
                                    className="btn-ghost h-6.5 px-1.5 rounded-md inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                                  >
                                    <ArrowUp className="w-3 h-3" />
                                    <span>Lên</span>
                                  </button>

                                  <button
                                    type="button"
                                    disabled={
                                      !connected ||
                                      isMutating ||
                                      row.index >= activeDetail.rows.length - 1
                                    }
                                    onClick={() =>
                                      void executeRowMutation(
                                        `down_${row.rowId}`,
                                        {
                                          tableId: activeDetail.id,
                                          op: "move_down",
                                          rowId: row.rowId,
                                          rowIndex: row.index,
                                        }
                                      )
                                    }
                                    title="Di chuyển xuống"
                                    className="btn-ghost h-6.5 px-1.5 rounded-md inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                                  >
                                    <ArrowDown className="w-3 h-3" />
                                    <span>Xuống</span>
                                  </button>

                                  <button
                                    type="button"
                                    disabled={!connected || isMutating}
                                    onClick={() =>
                                      void executeRowMutation(
                                        `dup_${row.rowId}`,
                                        {
                                          tableId: activeDetail.id,
                                          op: "duplicate",
                                          rowId: row.rowId,
                                          rowIndex: row.index,
                                        }
                                      )
                                    }
                                    title="Nhân bản dòng này"
                                    className="btn-ghost h-6.5 px-1.5 rounded-md inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                                  >
                                    <Copy className="w-3 h-3" />
                                    <span>Nhân bản</span>
                                  </button>

                                  <button
                                    type="button"
                                    disabled={!connected || isMutating}
                                    onClick={() =>
                                      void executeRowMutation(
                                        `del_${row.rowId}`,
                                        {
                                          tableId: activeDetail.id,
                                          op: "delete",
                                          rowId: row.rowId,
                                          rowIndex: row.index,
                                        }
                                      )
                                    }
                                    title="Xóa dòng này"
                                    className={`h-6.5 px-1.5 rounded-md inline-flex items-center gap-1 text-[11px] font-semibold transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                                      dark
                                        ? "text-rose-400 hover:bg-rose-500/16"
                                        : "text-rose-600 hover:bg-rose-500/14"
                                    }`}
                                  >
                                    <Trash2 className="w-3 h-3" />
                                    <span>Xóa</span>
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>
      </div>

      {/* =================================================================
          DB RECORD PICKER MODAL (Add DB Row / Batch Add / Change dbrecord Cell)
         ================================================================= */}
      {pickerTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-4"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !pickerSubmitting) {
              closePicker();
            }
          }}
        >
          <div className="surface-modal rounded-2xl w-full max-w-[490px] max-h-[85vh] flex flex-col p-4 space-y-3 animate-enter">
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
                onClick={closePicker}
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
                disabled={pickerSubmitting}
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
                className="flex-1 bg-transparent outline-none text-[12px] ink-primary placeholder:text-[var(--ink-muted)] min-w-0 disabled:opacity-50"
              />
              {pickerQuery && !pickerSubmitting && (
                <button
                  type="button"
                  onClick={() => setPickerQuery("")}
                  className="btn-ghost w-5 h-5 rounded-full flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Selected Multi-Add Chips (persists across queries) */}
            {pickerTarget.kind === "add_row" && pickerSelectedMap.size > 0 && (
              <div className="surface-well rounded-lg px-2 py-1.5 space-y-1">
                <div className="flex items-center justify-between text-[10.5px] font-semibold ink-secondary">
                  <span>Đã chọn ({pickerSelectedMap.size})</span>
                  <span className="text-[10px] ink-muted">
                    Giữ nguyên khi đổi từ khóa tìm kiếm
                  </span>
                </div>
                <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto">
                  {Array.from(pickerSelectedMap.entries()).map(
                    ([selKey, selItem]) => (
                      <span
                        key={selKey}
                        className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-full bg-accent-soft text-accent text-[10.5px] font-semibold max-w-[180px]"
                      >
                        <span className="truncate">{selItem.name}</span>
                        <button
                          type="button"
                          disabled={pickerSubmitting}
                          onClick={() => togglePickerSelection(selItem)}
                          aria-label={`Bỏ chọn ${selItem.name}`}
                          className="w-3.5 h-3.5 rounded-full flex items-center justify-center hover:bg-black/15 cursor-pointer disabled:opacity-45 shrink-0"
                        >
                          <X className="w-2.5 h-2.5" />
                        </button>
                      </span>
                    )
                  )}
                </div>
              </div>
            )}

            {/* Live Batch Progress */}
            {pickerProgress && (
              <div className="rounded-lg px-2.5 py-1.5 bg-accent-soft text-accent flex items-center gap-2 text-[11.5px] font-semibold">
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span className="truncate">
                  Đang thêm {pickerProgress.current}/{pickerProgress.total}:{" "}
                  {pickerProgress.label}...
                </span>
              </div>
            )}

            {/* Single-Add / Validation Error */}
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

            {/* Partial Batch Add Report */}
            {pickerBatchReport && (
              <div
                className={`rounded-lg px-2.5 py-2 space-y-1.5 text-[11px] max-h-28 overflow-y-auto ${
                  dark
                    ? "bg-rose-500/14 text-rose-200"
                    : "bg-rose-500/10 text-rose-800"
                }`}
              >
                {pickerBatchReport.succeeded.length > 0 && (
                  <div
                    className={`font-semibold ${
                      dark ? "text-emerald-300" : "text-emerald-700"
                    }`}
                  >
                    Đã thêm thành công {pickerBatchReport.succeeded.length} bản
                    ghi: {pickerBatchReport.succeeded.join(", ")}
                  </div>
                )}
                {pickerBatchReport.failed.length > 0 && (
                  <div className="space-y-0.5">
                    <div className="font-semibold">
                      Không thể thêm {pickerBatchReport.failed.length} bản ghi:
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {pickerBatchReport.failed.map((f, idx) => (
                        <li key={`${f.name}_${idx}`}>
                          <span className="font-semibold">{f.name}:</span>{" "}
                          <span>{f.error}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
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
                  const isAddRow = pickerTarget.kind === "add_row";
                  const alreadyInTable =
                    isAddRow && isRecordAlreadyInTable(item, pickerDetail);
                  const selKey = getPickerItemKey(item);
                  const isChecked =
                    isAddRow && !alreadyInTable && pickerSelectedMap.has(selKey);

                  if (!isAddRow) {
                    return (
                      <button
                        key={`${item.refKey}_${item.dbIndex ?? item.uid}`}
                        type="button"
                        disabled={pickerSubmitting}
                        onClick={() => void handleSelectPickerRecord(item)}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-left text-[12px] row-interactive ink-primary transition cursor-pointer disabled:opacity-50"
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span className="truncate font-medium">
                            {item.name}
                          </span>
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
                  }

                  return (
                    <div
                      key={`${item.refKey}_${item.dbIndex ?? item.uid}`}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-[12px] transition ${
                        alreadyInTable
                          ? "opacity-50 cursor-not-allowed ink-muted"
                          : isChecked
                          ? "bg-accent-soft ink-primary"
                          : "row-interactive ink-primary"
                      }`}
                    >
                      {/* Checkbox for multi-select */}
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isChecked}
                        aria-label={`Chọn ${item.name}`}
                        disabled={alreadyInTable || pickerSubmitting}
                        onClick={() => togglePickerSelection(item)}
                        className={`w-4 h-4 rounded flex items-center justify-center border transition shrink-0 ${
                          alreadyInTable
                            ? dark
                              ? "border-white/15 bg-white/5 cursor-not-allowed"
                              : "border-slate-300 bg-slate-100 cursor-not-allowed"
                            : isChecked
                            ? "border-transparent bg-accent text-[var(--accent-fg)] cursor-pointer"
                            : dark
                            ? "border-white/25 hover:border-accent cursor-pointer"
                            : "border-slate-400/70 hover:border-accent cursor-pointer"
                        }`}
                      >
                        {isChecked && <Check className="w-3 h-3 stroke-[3]" />}
                      </button>

                      {/* Main clickable row body: 1-click add when nothing is checked, else toggle checkbox */}
                      <button
                        type="button"
                        disabled={alreadyInTable || pickerSubmitting}
                        onClick={() => {
                          if (pickerSelectedMap.size > 0) {
                            togglePickerSelection(item);
                          } else {
                            void handleSelectPickerRecord(item);
                          }
                        }}
                        title={
                          alreadyInTable
                            ? "Bản ghi này đã có trong bảng"
                            : pickerSelectedMap.size > 0
                            ? "Bấm để chọn / bỏ chọn vào danh sách thêm hàng loạt"
                            : "Bấm để thêm nhanh 1 bản ghi này"
                        }
                        className={`flex-1 min-w-0 flex items-center gap-1.5 text-left ${
                          alreadyInTable
                            ? "cursor-not-allowed"
                            : "cursor-pointer"
                        } disabled:cursor-not-allowed`}
                      >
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
                      </button>

                      {/* Right metadata + Duplicate Badge / Quick-Add Button */}
                      <span className="inline-flex items-center gap-1.5 shrink-0 text-[10.5px] font-mono-code tabular-nums ink-muted">
                        {item.uid > 0 ? (
                          <span>#{item.uid}</span>
                        ) : item.dbIndex !== undefined ? (
                          <span>idx {item.dbIndex}</span>
                        ) : null}
                        {alreadyInTable ? (
                          <span
                            className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-sans font-semibold leading-none ${
                              dark
                                ? "bg-white/10 text-slate-300"
                                : "bg-slate-200 text-slate-600"
                            }`}
                          >
                            Đã có
                          </span>
                        ) : (
                          <button
                            type="button"
                            disabled={pickerSubmitting}
                            onClick={() => void handleSelectPickerRecord(item)}
                            title="Thêm ngay bản ghi này"
                            aria-label={`Thêm ngay ${item.name}`}
                            className="btn-ghost w-5 h-5 rounded-md flex items-center justify-center text-accent cursor-pointer disabled:opacity-45"
                          >
                            {pickerSubmitting ? (
                              <Loader2 className="w-3 h-3 animate-spin text-accent" />
                            ) : (
                              <Plus className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            {/* Sticky Modal Footer */}
            <div
              className={`pt-2 border-t flex items-center justify-between gap-2 ${
                dark ? "border-white/10" : "border-slate-900/10"
              }`}
            >
              <div className="min-w-0">
                {pickerTarget.kind === "add_row" &&
                pickerSelectedMap.size > 0 ? (
                  <button
                    type="button"
                    disabled={pickerSubmitting}
                    onClick={() => {
                      setPickerSelectedMap(new Map());
                      setPickerBatchReport(null);
                    }}
                    className="btn-ghost h-7 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer disabled:opacity-45"
                  >
                    Bỏ chọn
                  </button>
                ) : pickerTarget.kind === "add_row" ? (
                  <span className="text-[10.5px] ink-muted">
                    Tích ô để chọn thêm nhiều bản ghi cùng lúc
                  </span>
                ) : null}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={pickerSubmitting}
                  onClick={closePicker}
                  className="btn-tonal h-7 px-3 rounded-lg text-[11.5px] cursor-pointer disabled:opacity-50"
                >
                  Đóng
                </button>
                {pickerTarget.kind === "add_row" &&
                  pickerSelectedMap.size > 0 && (
                    <button
                      type="button"
                      disabled={!connected || pickerSubmitting}
                      onClick={() => void handleBatchAddPickerRecords()}
                      className="btn-primary inline-flex items-center gap-1.5 h-7 px-3 rounded-lg text-[11.5px] font-semibold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                    >
                      {pickerSubmitting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      <span>Thêm {pickerSelectedMap.size} bản ghi</span>
                    </button>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
