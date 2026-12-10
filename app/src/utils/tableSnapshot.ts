import type {
  DbSearchResult,
  EditorTableDetail,
  EditorTableRow,
  FieldItem,
} from "../types";
import { normalizeBoolString, normalizeSearch } from "./text";

export interface ParsedDbRefIdentity {
  refKey?: string;
  dbTableType?: number;
  dbIndex?: number;
  uid?: number;
}

export interface SnapshotCellValue {
  cellIndex: number;
  name: string;
  kind: FieldItem["kind"];
  semanticType?: FieldItem["semanticType"];
  value: string;
  displayValue: string;
  isDbRecord: boolean;
}

export interface SnapshotRowRecord {
  initialIndex: number;
  rowId: string;
  rowName: string;
  rowString: string;
  rowRecordRefKey?: string;
  rowRecordTableType?: number;
  dbIndex?: number;
  uid?: number;
  /** Canonical DB identity key when the row maps to a DB record, else null */
  recordKey: string | null;
  /** Normalized DB-record cell display values captured for fallback matching */
  dbCellNames: string[];
  isReadOnly: boolean;
  /** Editable non-readonly cells captured at initial table load */
  cells: SnapshotCellValue[];
}

export interface TableBaselineSnapshot {
  tablePath: string;
  tableName: string;
  dbTableType: number;
  isDbKeyed: boolean;
  capturedAt: number;
  rows: SnapshotRowRecord[];
}

export interface SnapshotMissingRecord {
  baselineIndex: number;
  rowName: string;
  rowString: string;
  rowRecordRefKey?: string;
  dbTableType?: number;
  dbIndex?: number;
  canAutoRestore: boolean;
  cells: SnapshotCellValue[];
}

export interface SnapshotModifiedCell {
  rowIndex: number;
  rowId: string;
  rowName: string;
  rowRecordRefKey?: string;
  baselineRowIndex: number;
  cellIndex: number;
  cellId: string;
  cellName: string;
  cell: FieldItem;
  previousValue: string;
  previousDisplay: string;
  currentValue: string;
  currentDisplay: string;
}

export interface TableSnapshotDiff {
  hasChanges: boolean;
  totalChanges: number;
  addedRowIndices: number[];
  missingRecords: SnapshotMissingRecord[];
  modifiedCells: SnapshotModifiedCell[];
}

export type TableRestoreStep =
  | {
      kind: "delete_row";
      rowIndex: number;
      rowId?: string;
      label: string;
    }
  | {
      kind: "add_record";
      recordRefKey?: string;
      dbTableType?: number;
      dbIndex?: number;
      label: string;
      baselineRowIndex: number;
    }
  | {
      kind: "set_cell";
      rowIndex: number;
      rowId: string;
      rowName: string;
      rowRecordRefKey?: string;
      cellIndex: number;
      cellId: string;
      cellName: string;
      cell: FieldItem;
      targetValue: string;
      label: string;
    };

export interface TableRestorePlan {
  steps: TableRestoreStep[];
  deleteSteps: Extract<TableRestoreStep, { kind: "delete_row" }>[];
  addSteps: Extract<TableRestoreStep, { kind: "add_record" }>[];
  cellSteps: Extract<TableRestoreStep, { kind: "set_cell" }>[];
  manualNotes: string[];
  diff: TableSnapshotDiff;
}

const IGNORED_NAME_VALUES = new Set([
  "",
  "-",
  "—",
  "chua chon",
  "none",
  "null",
  "n/a",
]);

const CATEGORY_PREFIX_TABLE_TYPE: ReadonlyArray<[string, number]> = [
  ["nationalteam_", 9],
  ["competition_", 25],
  ["person_", 1],
  ["nation_", 10],
  ["club_", 3],
  ["comp_", 25],
  ["ntc_", 9],
  ["nat_", 10],
  ["p_", 1],
  ["c_", 3],
];

export function isValidDbTableType(
  tableType?: number
): tableType is number {
  return (
    typeof tableType === "number" &&
    Number.isInteger(tableType) &&
    tableType >= 0 &&
    tableType !== 74
  );
}

export function extractTableSessionPrefix(tableId?: string): string {
  const trimmed = (tableId ?? "").trim();
  if (!trimmed) return "default";
  const match = trimmed.match(/^(s\d+_)/i);
  return match ? match[1].toLowerCase() : trimmed;
}

export function buildTableBaselineKey(
  detail: Pick<EditorTableDetail, "id" | "path" | "name">,
  entityKey?: string
): string {
  const scope =
    (entityKey ?? "").trim() || extractTableSessionPrefix(detail.id);
  return `${scope}::${detail.path ?? ""}::${detail.name ?? ""}`;
}

export function parseDbRefKey(
  refKey?: string,
  fallbackTableType?: number
): ParsedDbRefIdentity {
  const trimmed = (refKey ?? "").trim();
  const fallbackTt = isValidDbTableType(fallbackTableType)
    ? fallbackTableType
    : undefined;
  if (!trimmed) {
    return fallbackTt !== undefined ? { dbTableType: fallbackTt } : {};
  }

  const lower = trimmed.toLowerCase();

  // dbr_<tt>_<idx>
  const dbrIdx = lower.match(/^dbr_(\d+)_(\d+)$/);
  if (dbrIdx) {
    const tt = Number(dbrIdx[1]);
    const idx = Number(dbrIdx[2]);
    return {
      refKey: lower,
      dbTableType: isValidDbTableType(tt) ? tt : fallbackTt,
      dbIndex: Number.isInteger(idx) && idx >= 0 ? idx : undefined,
    };
  }

  // dbr_<tt>_u_<uid>
  const dbrUid = lower.match(/^dbr_(\d+)_u_(\d+)$/);
  if (dbrUid) {
    const tt = Number(dbrUid[1]);
    const uid = Number(dbrUid[2]);
    return {
      refKey: lower,
      dbTableType: isValidDbTableType(tt) ? tt : fallbackTt,
      uid: Number.isInteger(uid) && uid > 0 ? uid : undefined,
    };
  }

  // dbr_<tt>_s_<suffix>
  const dbrSuffix = lower.match(/^dbr_(\d+)_s_.+$/);
  if (dbrSuffix) {
    const tt = Number(dbrSuffix[1]);
    return {
      refKey: lower,
      dbTableType: isValidDbTableType(tt) ? tt : fallbackTt,
    };
  }

  // Category-prefixed refKeys: p_123_db_45, c_db_42, comp_100, nat_90, ntc_5_db_2, ...
  for (const [prefix, catTt] of CATEGORY_PREFIX_TABLE_TYPE) {
    if (!lower.startsWith(prefix)) continue;
    const rest = lower.slice(prefix.length);
    const uidAndIdx = rest.match(/^(\d+)_db_(\d+)$/);
    if (uidAndIdx) {
      const uid = Number(uidAndIdx[1]);
      const idx = Number(uidAndIdx[2]);
      return {
        refKey: lower,
        dbTableType: catTt,
        uid: uid > 0 ? uid : undefined,
        dbIndex: idx >= 0 ? idx : undefined,
      };
    }
    const onlyIdx = rest.match(/^db_(\d+)$/);
    if (onlyIdx) {
      const idx = Number(onlyIdx[1]);
      return {
        refKey: lower,
        dbTableType: catTt,
        dbIndex: idx >= 0 ? idx : undefined,
      };
    }
    const onlyUid = rest.match(/^(\d+)$/);
    if (onlyUid) {
      const uid = Number(onlyUid[1]);
      return {
        refKey: lower,
        dbTableType: catTt,
        uid: uid > 0 ? uid : undefined,
      };
    }
    return {
      refKey: lower,
      dbTableType: catTt,
    };
  }

  return {
    refKey: lower,
    ...(fallbackTt !== undefined ? { dbTableType: fallbackTt } : {}),
  };
}

function normalizeMeaningfulName(raw?: string): string {
  const norm = normalizeSearch(raw ?? "");
  return IGNORED_NAME_VALUES.has(norm) ? "" : norm;
}

function identitiesMatch(
  a: ParsedDbRefIdentity,
  b: ParsedDbRefIdentity
): boolean {
  if (a.refKey && b.refKey && a.refKey === b.refKey) {
    return true;
  }
  if (
    a.dbTableType !== undefined &&
    b.dbTableType !== undefined &&
    a.dbTableType === b.dbTableType
  ) {
    if (
      a.dbIndex !== undefined &&
      b.dbIndex !== undefined &&
      a.dbIndex === b.dbIndex
    ) {
      return true;
    }
    if (
      a.uid !== undefined &&
      b.uid !== undefined &&
      a.uid > 0 &&
      b.uid > 0 &&
      a.uid === b.uid
    ) {
      return true;
    }
  }
  return false;
}

function identitiesConflict(
  a: ParsedDbRefIdentity,
  b: ParsedDbRefIdentity
): boolean {
  if (
    a.dbTableType !== undefined &&
    b.dbTableType !== undefined &&
    a.dbTableType === b.dbTableType
  ) {
    if (
      a.dbIndex !== undefined &&
      b.dbIndex !== undefined &&
      a.dbIndex !== b.dbIndex
    ) {
      return true;
    }
    if (
      a.uid !== undefined &&
      b.uid !== undefined &&
      a.uid > 0 &&
      b.uid > 0 &&
      a.uid !== b.uid
    ) {
      return true;
    }
  }
  return false;
}

function buildCanonicalRecordKey(id: ParsedDbRefIdentity): string | null {
  if (id.dbTableType !== undefined && id.dbIndex !== undefined) {
    return `pair:${id.dbTableType}:${id.dbIndex}`;
  }
  if (id.dbTableType !== undefined && id.uid !== undefined && id.uid > 0) {
    return `uid:${id.dbTableType}:${id.uid}`;
  }
  if (id.refKey) {
    return `ref:${id.refKey}`;
  }
  return null;
}

function getRowIdentity(
  row: Pick<EditorTableRow, "rowRecordRefKey" | "rowRecordTableType">,
  tableDbType: number
): ParsedDbRefIdentity {
  const fallbackTt = isValidDbTableType(row.rowRecordTableType)
    ? row.rowRecordTableType
    : isValidDbTableType(tableDbType)
    ? tableDbType
    : undefined;
  return parseDbRefKey(row.rowRecordRefKey, fallbackTt);
}

function isDbRecordCell(cell: FieldItem): boolean {
  return cell.kind === "dbrecord" || cell.semanticType === "dbrecord";
}

function parseColorHex(raw: string): string | null {
  const trimmed = (raw ?? "").trim();
  const hexMatch = trimmed.match(/^#?([0-9a-f]{6})$/i);
  if (hexMatch) {
    return `#${hexMatch[1].toUpperCase()}`;
  }
  const rgbaMatch = trimmed.match(
    /RGBA\s*\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i
  );
  if (rgbaMatch) {
    const hex = [
      Number(rgbaMatch[1]),
      Number(rgbaMatch[2]),
      Number(rgbaMatch[3]),
    ]
      .map((v) =>
        Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")
      )
      .join("");
    return `#${hex.toUpperCase()}`;
  }
  return null;
}

function normalizeCellValueForDiff(
  value: string,
  kind: FieldItem["kind"],
  semanticType?: FieldItem["semanticType"]
): string {
  if (kind === "boolean" || kind === "bool" || semanticType === "boolean") {
    return normalizeBoolString(value);
  }
  if (kind === "color" || semanticType === "color") {
    return parseColorHex(value) ?? (value ?? "").trim().toLowerCase();
  }
  return (value ?? "").trim();
}

/**
 * Checks whether a DB search result already exists in a hydrated EditorTableDetail.
 * Matches across:
 * 1) Exact normalized `rowRecordRefKey`
 * 2) Normalized `dbTableType:dbIndex` / `dbTableType:u:uid` parsed from `dbr_<tt>_<idx>` and entity refKeys
 * 3) DB-record cell values (`value` refKey or normalized `displayValue`/`value`)
 * 4) Case- and diacritic-insensitive normalized `rowName` / `rowString`
 */
export function isRecordAlreadyInTable(
  item: DbSearchResult,
  detail: EditorTableDetail | undefined
): boolean {
  if (!detail || !Array.isArray(detail.rows) || detail.rows.length === 0) {
    return false;
  }

  const parsedItem = parseDbRefKey(item.refKey, item.tableType);
  const itemIdentity: ParsedDbRefIdentity = {
    refKey: parsedItem.refKey,
    dbTableType: isValidDbTableType(item.tableType)
      ? item.tableType
      : parsedItem.dbTableType,
    dbIndex:
      typeof item.dbIndex === "number" &&
      Number.isInteger(item.dbIndex) &&
      item.dbIndex >= 0
        ? item.dbIndex
        : parsedItem.dbIndex,
    uid:
      typeof item.uid === "number" && Number.isInteger(item.uid) && item.uid > 0
        ? item.uid
        : parsedItem.uid,
  };
  const itemNameNorm = normalizeMeaningfulName(item.name);

  for (const row of detail.rows) {
    const rowIdentity = getRowIdentity(row, detail.dbTableType);
    if (identitiesMatch(itemIdentity, rowIdentity)) {
      return true;
    }

    const rowConflicts = identitiesConflict(itemIdentity, rowIdentity);

    // Inspect DB-record cells inside the row
    for (const cell of row.cells ?? []) {
      if (!isDbRecordCell(cell)) continue;
      const cellFallbackTt = isValidDbTableType(cell.dbTableType)
        ? cell.dbTableType
        : rowIdentity.dbTableType;
      const cellValIdentity = parseDbRefKey(cell.value, cellFallbackTt);
      if (identitiesMatch(itemIdentity, cellValIdentity)) {
        return true;
      }

      if (!rowConflicts && itemNameNorm) {
        const cellTypeConflicts =
          isValidDbTableType(cell.dbTableType) &&
          itemIdentity.dbTableType !== undefined &&
          cell.dbTableType !== itemIdentity.dbTableType;
        if (!cellTypeConflicts) {
          if (
            normalizeMeaningfulName(cell.displayValue) === itemNameNorm ||
            normalizeMeaningfulName(cell.value) === itemNameNorm
          ) {
            return true;
          }
        }
      }
    }

    // Fallback to rowName / rowString when row has no conflicting concrete ID
    if (!rowConflicts && itemNameNorm) {
      if (
        normalizeMeaningfulName(row.rowName) === itemNameNorm ||
        normalizeMeaningfulName(row.rowString) === itemNameNorm
      ) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Captures an immutable baseline snapshot of a table on its first hydrated load.
 */
export function captureTableBaseline(
  detail: EditorTableDetail
): TableBaselineSnapshot {
  const isDbKeyed = isValidDbTableType(detail.dbTableType);
  const rows: SnapshotRowRecord[] = (detail.rows ?? []).map((row) => {
    const rowIdInfo = getRowIdentity(row, detail.dbTableType);
    const cells: SnapshotCellValue[] = [];
    const dbCellNames: string[] = [];

    (row.cells ?? []).forEach((cell, cellIndex) => {
      const dbRec = isDbRecordCell(cell);
      if (dbRec) {
        const dispNorm = normalizeMeaningfulName(
          cell.displayValue || cell.value
        );
        if (dispNorm) dbCellNames.push(dispNorm);
      }
      if (detail.isReadOnly || row.isReadOnly || cell.isReadOnly) {
        return;
      }
      cells.push({
        cellIndex,
        name: cell.name ?? "",
        kind: cell.kind,
        semanticType: cell.semanticType,
        value: cell.value ?? "",
        displayValue: cell.displayValue ?? "",
        isDbRecord: dbRec,
      });
    });

    const trimmedRef = (row.rowRecordRefKey ?? "").trim() || undefined;
    return {
      initialIndex: row.index,
      rowId: row.rowId,
      rowName: row.rowName ?? "",
      rowString: row.rowString ?? "",
      rowRecordRefKey: trimmedRef,
      rowRecordTableType: rowIdInfo.dbTableType,
      dbIndex: rowIdInfo.dbIndex,
      uid: rowIdInfo.uid,
      recordKey: buildCanonicalRecordKey(rowIdInfo),
      dbCellNames,
      isReadOnly: Boolean(row.isReadOnly),
      cells,
    };
  });

  return {
    tablePath: detail.path ?? "",
    tableName: detail.name ?? "",
    dbTableType: detail.dbTableType,
    isDbKeyed,
    capturedAt: Date.now(),
    rows,
  };
}

function getBaselineRowIdentity(row: SnapshotRowRecord): ParsedDbRefIdentity {
  return {
    refKey: row.rowRecordRefKey?.trim().toLowerCase() || undefined,
    dbTableType: row.rowRecordTableType,
    dbIndex: row.dbIndex,
    uid: row.uid,
  };
}

function getCurrentRowDbCellNames(row: EditorTableRow): string[] {
  const names: string[] = [];
  for (const cell of row.cells ?? []) {
    if (!isDbRecordCell(cell)) continue;
    const norm = normalizeMeaningfulName(cell.displayValue || cell.value);
    if (norm) names.push(norm);
  }
  return names;
}

function findMatchingCurrentCell(
  currentRow: EditorTableRow,
  baselineCell: SnapshotCellValue
): { cell: FieldItem; cellIndex: number } | null {
  const cells = currentRow.cells ?? [];
  const baseNameNorm = normalizeSearch(baselineCell.name);

  // 1. Exact cell index + matching name
  const direct = cells[baselineCell.cellIndex];
  if (
    direct &&
    !direct.isReadOnly &&
    !isDbRecordCell(direct) &&
    normalizeSearch(direct.name) === baseNameNorm
  ) {
    return { cell: direct, cellIndex: baselineCell.cellIndex };
  }

  // 2. Name match elsewhere in the row (e.g. if columns shifted)
  if (baseNameNorm) {
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (c.isReadOnly || isDbRecordCell(c)) continue;
      if (normalizeSearch(c.name) === baseNameNorm) {
        return { cell: c, cellIndex: i };
      }
    }
  }

  // 3. Fallback to same cellIndex if baseline name was empty
  if (!baseNameNorm && direct && !direct.isReadOnly && !isDbRecordCell(direct)) {
    return { cell: direct, cellIndex: baselineCell.cellIndex };
  }

  return null;
}

/**
 * Computes structural and editable-cell differences between a baseline snapshot
 * and the current hydrated table state.
 */
export function computeTableSnapshotDiff(
  baseline: TableBaselineSnapshot,
  current: EditorTableDetail
): TableSnapshotDiff {
  const baseRows = baseline.rows;
  const curRows = current.rows ?? [];

  const matchedBase = new Set<number>(); // indices into baseRows
  const matchedCur = new Set<number>(); // indices into curRows
  const pairs: Array<{ basePos: number; curPos: number }> = [];

  const curIdentities = curRows.map((r) =>
    getRowIdentity(r, current.dbTableType)
  );
  const baseIdentities = baseRows.map((r) => getBaselineRowIdentity(r));

  const tryMatch = (
    predicate: (bPos: number, cPos: number) => boolean,
    preferSameIndex: boolean
  ) => {
    // Pass A (optional): prefer same row index first so duplicate names keep positional pairing
    if (preferSameIndex) {
      for (let bPos = 0; bPos < baseRows.length; bPos++) {
        if (matchedBase.has(bPos)) continue;
        const targetIdx = baseRows[bPos].initialIndex;
        for (let cPos = 0; cPos < curRows.length; cPos++) {
          if (matchedCur.has(cPos)) continue;
          if (curRows[cPos].index !== targetIdx) continue;
          if (predicate(bPos, cPos)) {
            matchedBase.add(bPos);
            matchedCur.add(cPos);
            pairs.push({ basePos: bPos, curPos: cPos });
            break;
          }
        }
      }
    }
    // Pass B: match across shifted indices
    for (let bPos = 0; bPos < baseRows.length; bPos++) {
      if (matchedBase.has(bPos)) continue;
      for (let cPos = 0; cPos < curRows.length; cPos++) {
        if (matchedCur.has(cPos)) continue;
        if (predicate(bPos, cPos)) {
          matchedBase.add(bPos);
          matchedCur.add(cPos);
          pairs.push({ basePos: bPos, curPos: cPos });
          break;
        }
      }
    }
  };

  // Pass 1: Strong DB-record identity match
  tryMatch(
    (bPos, cPos) => identitiesMatch(baseIdentities[bPos], curIdentities[cPos]),
    true
  );

  // Pass 2: Normalized rowName / rowString / DB-record cell display name match
  const baseNames = baseRows.map((r) => normalizeMeaningfulName(r.rowName));
  const curNames = curRows.map((r) => normalizeMeaningfulName(r.rowName));
  const baseStrings = baseRows.map((r) => normalizeMeaningfulName(r.rowString));
  const curStrings = curRows.map((r) => normalizeMeaningfulName(r.rowString));
  const curDbCellNames = curRows.map((r) => getCurrentRowDbCellNames(r));

  tryMatch((bPos, cPos) => {
    if (identitiesConflict(baseIdentities[bPos], curIdentities[cPos])) {
      return false;
    }
    if (baseNames[bPos] && curNames[cPos] && baseNames[bPos] === curNames[cPos]) {
      return true;
    }
    if (
      !baseNames[bPos] &&
      !curNames[cPos] &&
      baseStrings[bPos] &&
      curStrings[cPos] &&
      baseStrings[bPos] === curStrings[cPos]
    ) {
      return true;
    }
    if (baseline.isDbKeyed) {
      const bCells = baseRows[bPos].dbCellNames;
      const cCells = curDbCellNames[cPos];
      if (bCells.length > 0 && cCells.length > 0) {
        return bCells.some((name) => cCells.includes(name));
      }
    }
    return false;
  }, true);

  // Pass 3: Positional fallback for non-DB-keyed tables (e.g., rows edited in-place or unnamed rows)
  if (!baseline.isDbKeyed) {
    tryMatch((bPos, cPos) => {
      if (baseRows[bPos].recordKey !== null) return false;
      if (buildCanonicalRecordKey(curIdentities[cPos]) !== null) return false;
      return baseRows[bPos].initialIndex === curRows[cPos].index;
    }, false);
  }

  // Unmatched current rows => added rows
  const addedRowIndices: number[] = [];
  for (let cPos = 0; cPos < curRows.length; cPos++) {
    if (!matchedCur.has(cPos)) {
      addedRowIndices.push(curRows[cPos].index);
    }
  }
  addedRowIndices.sort((a, b) => a - b);

  // Unmatched baseline rows => missing records
  const missingRecords: SnapshotMissingRecord[] = [];
  for (let bPos = 0; bPos < baseRows.length; bPos++) {
    if (matchedBase.has(bPos)) continue;
    const b = baseRows[bPos];
    const hasRefKey = Boolean(b.rowRecordRefKey && b.rowRecordRefKey.trim());
    const hasDbPair =
      isValidDbTableType(b.rowRecordTableType) &&
      typeof b.dbIndex === "number" &&
      b.dbIndex >= 0;
    missingRecords.push({
      baselineIndex: b.initialIndex,
      rowName: b.rowName,
      rowString: b.rowString,
      rowRecordRefKey: b.rowRecordRefKey,
      dbTableType: b.rowRecordTableType,
      dbIndex: b.dbIndex,
      canAutoRestore: hasRefKey || hasDbPair,
      cells: b.cells,
    });
  }

  // Matched pairs => modified editable non-DB-record cells
  const modifiedCells: SnapshotModifiedCell[] = [];
  if (!current.isReadOnly) {
    pairs.sort((a, b) => curRows[a.curPos].index - curRows[b.curPos].index);
    for (const { basePos, curPos } of pairs) {
      const b = baseRows[basePos];
      const c = curRows[curPos];
      if (c.isReadOnly) continue;

      for (const bc of b.cells) {
        if (bc.isDbRecord) continue;
        const found = findMatchingCurrentCell(c, bc);
        if (!found) continue;

        const baseNorm = normalizeCellValueForDiff(
          bc.value,
          bc.kind,
          bc.semanticType
        );
        const curNorm = normalizeCellValueForDiff(
          found.cell.value,
          found.cell.kind,
          found.cell.semanticType
        );

        if (baseNorm !== curNorm) {
          modifiedCells.push({
            rowIndex: c.index,
            rowId: c.rowId,
            rowName: c.rowName || c.rowString || `Dòng #${c.index + 1}`,
            rowRecordRefKey: c.rowRecordRefKey,
            baselineRowIndex: b.initialIndex,
            cellIndex: found.cellIndex,
            cellId: found.cell.id,
            cellName: found.cell.name,
            cell: found.cell,
            previousValue: bc.value,
            previousDisplay: bc.displayValue,
            currentValue: found.cell.value,
            currentDisplay: found.cell.displayValue,
          });
        }
      }
    }
  }

  const totalChanges =
    addedRowIndices.length + missingRecords.length + modifiedCells.length;

  return {
    hasChanges: totalChanges > 0,
    totalChanges,
    addedRowIndices,
    missingRecords,
    modifiedCells,
  };
}

/**
 * Builds an ordered, safe restoration plan:
 * 1. Delete added rows in strictly descending rowIndex order (prevents index shifting).
 * 2. Re-add missing DB-record rows via `add_record`.
 * 3. Restore modified editable non-DB-record cells via `onSetTableCellField`.
 * Non-DB missing rows are recorded in `manualNotes`.
 */
export function buildTableRestorePlan(
  baseline: TableBaselineSnapshot,
  current: EditorTableDetail
): TableRestorePlan {
  const diff = computeTableSnapshotDiff(baseline, current);
  const curRowByIndex = new Map<number, EditorTableRow>();
  for (const row of current.rows ?? []) {
    curRowByIndex.set(row.index, row);
  }

  // Phase 1: Delete added rows in DESCENDING rowIndex order
  const deleteSteps: Extract<TableRestoreStep, { kind: "delete_row" }>[] = [
    ...diff.addedRowIndices,
  ]
    .sort((a, b) => b - a)
    .map((rowIndex) => {
      const row = curRowByIndex.get(rowIndex);
      const label =
        row?.rowName || row?.rowString || `Dòng #${rowIndex + 1}`;
      return {
        kind: "delete_row" as const,
        rowIndex,
        rowId: row?.rowId,
        label,
      };
    });

  // Phase 2: Re-add missing DB-record rows & note non-DB missing rows
  const addSteps: Extract<TableRestoreStep, { kind: "add_record" }>[] = [];
  const manualNotes: string[] = [];

  for (const rec of diff.missingRecords) {
    const label =
      rec.rowName || rec.rowString || `Dòng #${rec.baselineIndex + 1}`;
    if (rec.canAutoRestore) {
      addSteps.push({
        kind: "add_record",
        recordRefKey: rec.rowRecordRefKey,
        dbTableType: rec.dbTableType,
        dbIndex: rec.dbIndex,
        label,
        baselineRowIndex: rec.baselineIndex,
      });
    } else {
      manualNotes.push(
        `Dòng "${label}" không có mã bản ghi DB nên không thể tự khôi phục — hãy dùng "Thêm dòng" để thêm lại thủ công.`
      );
    }
  }

  // Phase 3: Restore modified editable non-DB-record cell values
  const cellSteps: Extract<TableRestoreStep, { kind: "set_cell" }>[] =
    diff.modifiedCells.map((mc) => ({
      kind: "set_cell",
      rowIndex: mc.rowIndex,
      rowId: mc.rowId,
      rowName: mc.rowName,
      rowRecordRefKey: mc.rowRecordRefKey,
      cellIndex: mc.cellIndex,
      cellId: mc.cellId,
      cellName: mc.cellName,
      cell: mc.cell,
      targetValue: mc.previousValue,
      label: `${mc.rowName} · ${mc.cellName}`,
    }));

  return {
    steps: [...deleteSteps, ...addSteps, ...cellSteps],
    deleteSteps,
    addSteps,
    cellSteps,
    manualNotes,
    diff,
  };
}
