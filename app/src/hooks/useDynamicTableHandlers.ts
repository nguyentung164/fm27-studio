import {
  useCallback,
  useRef,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { bridgeApi } from "../api";
import type {
  DbSearchResult,
  EditorTableDetail,
  EntityResponse,
  FieldItem,
  PersonSeasonStats,
  SetFieldResponse,
  ShortlistResponse,
  StatusResponse,
  SwapPlayersRequest,
  TableRowMutationRequest,
  TableRowMutationResult,
  ToastMsg,
  YouthIntakeInfo,
} from "../types";
import {
  applyWrittenFieldState,
  findRemappedTableCell,
  isSessionEvictedError,
  sanitizeOutgoingFieldValue,
  syncEntitySummary,
  type TeamScopeState,
} from "../utils/appHelpers";
import { formatFieldDisplay } from "../utils/fieldMeta";
import type { AppendActionLogInput, VaultEditInput } from "./useVaultAndHistory";

// ---------------------------------------------------------------------------
// FM27 Bridge v4.0 Dynamic Tables, DBRecordPicker, Swap, Stats, Intake & Compare Hook
// Extracted 1:1 from App.tsx lines 6068-7164 with zero stale-closure risk
// ---------------------------------------------------------------------------

export interface TableCellEditMeta {
  rowIndex?: number;
  cellIndex?: number;
}

export interface TableCellEditResult {
  ok: boolean;
  value?: string;
  displayValue?: string;
  error?: string;
  reloadedTable?: EditorTableDetail;
}

export interface SetDbRecordFieldParams {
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

export interface UseDynamicTableHandlersDeps {
  // Live refs
  statusRef: MutableRefObject<StatusResponse | null>;
  entityRef: MutableRefObject<EntityResponse | null>;
  entityRequestSeqRef: MutableRefObject<number>;
  editorScopeDirtyRef: MutableRefObject<boolean>;
  draftsRef: MutableRefObject<Record<string, string>>;
  instantTimersRef: MutableRefObject<
    Record<string, ReturnType<typeof setTimeout>>
  >;
  activeTeamScopeRef: MutableRefObject<TeamScopeState>;

  // Open editor state setter
  setEntity: Dispatch<SetStateAction<EntityResponse | null>>;

  // Shared App & Vault/History callbacks
  getActiveSaveGuid: () => number;
  getActiveCurrencySymbol: () => string;
  runExclusiveBridgeJob: <T>(job: () => Promise<T>) => Promise<T>;
  refreshOpenEntityIfDirty: (options?: {
    force?: boolean;
    allowPendingInstant?: boolean;
  }) => Promise<void>;
  markBackgroundBridgeEntityLoad: (
    loaded: Pick<EntityResponse, "kind" | "uid">
  ) => void;
  recordVaultEdits: (
    targetEntity: EntityResponse,
    edits: VaultEditInput[],
    batchMeta?: { batchId: string; batchLabel: string }
  ) => Promise<void>;
  appendActionLog: (input: AppendActionLogInput) => Promise<void>;
  bumpCompareCache: () => void;
  refreshStatus: () => Promise<StatusResponse | null>;
  refreshActiveSquadOrStaff: () => Promise<void>;
  refreshFirstTeamSquadBackground: () => Promise<void>;
  pushToast: (
    title: string,
    detail?: string,
    tone?: ToastMsg["tone"]
  ) => string | void;
}

export interface UseDynamicTableHandlersResult {
  handleLoadTable: (tableId: string) => Promise<EditorTableDetail>;
  handleMutateTableRow: (
    req: TableRowMutationRequest
  ) => Promise<TableRowMutationResult>;
  handleSetTableCellField: (
    tableId: string,
    cell: FieldItem,
    value: string,
    meta?: TableCellEditMeta
  ) => Promise<TableCellEditResult>;
  handleSearchDbRecords: (
    tableType: number,
    query: string,
    contextMode?: "move_club" | "comp_team" | string
  ) => Promise<DbSearchResult[]>;
  handleSetDbRecordField: (
    field: FieldItem,
    params: SetDbRecordFieldParams
  ) => Promise<void>;
  handleSwapPlayers: (req: SwapPlayersRequest) => Promise<boolean>;
  handleLoadPersonStats: (refKey: string) => Promise<PersonSeasonStats>;
  handleLoadYouthIntake: (refKey?: string) => Promise<YouthIntakeInfo>;
  handleLoadShortlists: (
    kind: "player" | "staff",
    index?: number
  ) => Promise<ShortlistResponse>;
  handleLoadCompareEntity: (refKey: string) => Promise<EntityResponse>;
}

/**
 * Encapsulates Bridge v4.0 dynamic editor table, DBRecord picker, player swap,
 * season stats, youth intake, shortlists, and CompareView loader handlers with
 * exclusive Bridge queuing, session-evicted recovery, and stale-request guards.
 */
export function useDynamicTableHandlers(
  deps: UseDynamicTableHandlersDeps
): UseDynamicTableHandlersResult {
  const depsRef = useRef<UseDynamicTableHandlersDeps>(deps);
  depsRef.current = deps;

  const handleLoadTable = useCallback(
    async (tableId: string): Promise<EditorTableDetail> => {
      const d = depsRef.current;
      const summary = d.entityRef.current?.tables?.find((t) => t.id === tableId);
      const emptyTable = (error?: string): EditorTableDetail => ({
        ok: false,
        id: tableId,
        name: summary?.name ?? "",
        path: summary?.path ?? "",
        dbTableType: summary?.dbTableType ?? -1,
        allowSort: summary?.allowSort ?? false,
        isReadOnly: summary?.isReadOnly ?? true,
        columns: summary?.columns ?? [],
        rows: [],
        error,
      });

      if (!d.statusRef.current?.ready || !tableId) {
        return emptyTable("Chưa kết nối FM27 Bridge");
      }

      const startSeq = d.entityRequestSeqRef.current;
      const targetPath = summary?.path;
      const targetName = summary?.name;

      return d.runExclusiveBridgeJob(async () => {
        const live = depsRef.current;
        if (live.entityRequestSeqRef.current !== startSeq) {
          return emptyTable("Phiên Editor đã đổi đối tượng");
        }
        try {
          if (live.editorScopeDirtyRef.current && live.entityRef.current) {
            await live.refreshOpenEntityIfDirty({ allowPendingInstant: true });
          }
          if (live.entityRequestSeqRef.current !== startSeq) {
            return emptyTable("Phiên Editor đã đổi đối tượng");
          }

          const resolveLiveTableId = (): string => {
            const tables = live.entityRef.current?.tables;
            if (!tables || tables.length === 0) return tableId;
            if (targetPath !== undefined && targetName !== undefined) {
              const matched = tables.find(
                (t) => t.path === targetPath && t.name === targetName
              );
              if (matched) return matched.id;
            }
            return tables.find((t) => t.id === tableId)?.id ?? tableId;
          };

          const liveId = resolveLiveTableId();
          let res: EditorTableDetail | null = null;
          let evictedOnFirstTry = false;

          try {
            res = await bridgeApi.getTable(liveId);
            if (!res.ok && isSessionEvictedError(res.code, res.error)) {
              evictedOnFirstTry = true;
            }
          } catch (err) {
            if (isSessionEvictedError(undefined, err)) {
              evictedOnFirstTry = true;
            } else {
              throw err;
            }
          }

          if (evictedOnFirstTry && live.entityRef.current) {
            await live.refreshOpenEntityIfDirty({
              force: true,
              allowPendingInstant: true,
            });
            if (live.entityRequestSeqRef.current !== startSeq) {
              return emptyTable("Phiên Editor đã đổi đối tượng");
            }
            const retryId = resolveLiveTableId();
            res = await bridgeApi.getTable(retryId);
          }

          return res ?? emptyTable("Không thể tải bảng dữ liệu từ FM27 Bridge");
        } catch (e) {
          return emptyTable(e instanceof Error ? e.message : String(e));
        }
      });
    },
    []
  );

  const handleMutateTableRow = useCallback(
    async (req: TableRowMutationRequest): Promise<TableRowMutationResult> => {
      const d = depsRef.current;
      if (!d.statusRef.current?.ready) {
        const msg =
          "Hãy mở game FM27 và nạp file save trước khi chỉnh sửa bảng.";
        d.pushToast("Chưa kết nối FM27 / Chưa nạp Save", msg, "warning");
        return { ok: false, tableId: req.tableId, error: msg };
      }

      const capturedOpenEnt = d.entityRef.current;
      const matchedSummary = capturedOpenEnt?.tables?.find(
        (t) => t.id === req.tableId
      );
      const tableName = matchedSummary?.name || "Bảng dữ liệu";
      const opLabelMap: Record<TableRowMutationRequest["op"], string> = {
        add: "Đã thêm dòng mới",
        add_record: "Đã thêm bản ghi vào bảng",
        delete: "Đã xóa dòng",
        duplicate: "Đã nhân bản dòng",
        move_up: "Đã di chuyển dòng lên",
        move_down: "Đã di chuyển dòng xuống",
        sort: "Đã sắp xếp bảng",
        clear: "Đã xóa toàn bộ bảng",
      };
      const label = opLabelMap[req.op] ?? "Đã cập nhật bảng";
      const startSeq = d.entityRequestSeqRef.current;
      const isRowTargetedDestructiveOp =
        req.op === "delete" || req.op === "duplicate";

      return d.runExclusiveBridgeJob(
        async (): Promise<TableRowMutationResult> => {
          const live = depsRef.current;
          try {
            let effectiveReq = req;
            if (
              live.editorScopeDirtyRef.current &&
              live.entityRef.current &&
              live.entityRequestSeqRef.current === startSeq
            ) {
              await live.refreshOpenEntityIfDirty({
                allowPendingInstant: true,
              });
              // Fix [HIGH-4]: Never blindly resend stale rowId for delete/duplicate after session refresh
              if (isRowTargetedDestructiveOp) {
                const warnMsg =
                  "Phiên bảng vừa làm mới — hãy tải lại bảng và xác nhận lại thao tác để tránh xóa nhầm dòng.";
                live.pushToast(
                  warnMsg,
                  capturedOpenEnt
                    ? `${tableName} · ${capturedOpenEnt.name}`
                    : tableName,
                  "warning"
                );
                return {
                  ok: false,
                  tableId: effectiveReq.tableId,
                  error: warnMsg,
                };
              }
              if (matchedSummary) {
                const remapped = live.entityRef.current?.tables?.find(
                  (t) =>
                    t.path === matchedSummary.path &&
                    t.name === matchedSummary.name
                );
                if (remapped) {
                  effectiveReq = { ...req, tableId: remapped.id };
                }
              }
            }

            let res: TableRowMutationResult | null = null;
            let evictedOnFirstTry = false;
            try {
              res = await bridgeApi.mutateTableRow(effectiveReq);
              if (!res.ok && isSessionEvictedError(res.code, res.error)) {
                evictedOnFirstTry = true;
              }
            } catch (err) {
              if (isSessionEvictedError(undefined, err)) {
                evictedOnFirstTry = true;
              } else {
                throw err;
              }
            }

            if (
              evictedOnFirstTry &&
              live.entityRef.current &&
              live.entityRequestSeqRef.current === startSeq
            ) {
              await live.refreshOpenEntityIfDirty({
                force: true,
                allowPendingInstant: true,
              });
              // Fix [HIGH-4]: Never blindly resend stale rowId for delete/duplicate after session_evicted refresh
              if (isRowTargetedDestructiveOp) {
                const warnMsg =
                  "Phiên bảng vừa làm mới — hãy tải lại bảng và xác nhận lại thao tác để tránh xóa nhầm dòng.";
                live.pushToast(
                  warnMsg,
                  capturedOpenEnt
                    ? `${tableName} · ${capturedOpenEnt.name}`
                    : tableName,
                  "warning"
                );
                return {
                  ok: false,
                  tableId: effectiveReq.tableId,
                  error: warnMsg,
                };
              }
              if (matchedSummary) {
                const remapped = live.entityRef.current?.tables?.find(
                  (t) =>
                    t.path === matchedSummary.path &&
                    t.name === matchedSummary.name
                );
                if (remapped) {
                  effectiveReq = { ...req, tableId: remapped.id };
                  res = await bridgeApi.mutateTableRow(effectiveReq);
                }
              }
            }

            if (!res || !res.ok) {
              const errMsg =
                res?.error?.trim() || "FM27 Bridge từ chối thay đổi dòng bảng.";
              live.pushToast(`Lỗi thao tác bảng (${tableName})`, errMsg, "error");
              return {
                ok: false,
                tableId: res?.tableId || effectiveReq.tableId,
                beforeRowCount: res?.beforeRowCount,
                rowCount: res?.rowCount,
                code: res?.code,
                error: errMsg,
              };
            }

            const finalTableId = res.tableId || effectiveReq.tableId;
            if (
              typeof res.rowCount === "number" &&
              Number.isFinite(res.rowCount) &&
              live.entityRequestSeqRef.current === startSeq
            ) {
              const nextCount = res.rowCount;
              live.setEntity((prev) => {
                if (!prev || !Array.isArray(prev.tables)) return prev;
                const updated = {
                  ...prev,
                  tables: prev.tables.map((t) =>
                    t.id === finalTableId || t.id === req.tableId
                      ? { ...t, rowCount: nextCount }
                      : t
                  ),
                };
                live.entityRef.current = updated;
                return updated;
              });
            }

            await live.appendActionLog({
              idPrefix: "tbl",
              action: `TableRow:${req.op}`,
              label: `${label} (${tableName})`,
              target: "table",
              entityName: capturedOpenEnt?.name || tableName,
              entityUid: capturedOpenEnt?.uid,
            });

            live.bumpCompareCache();
            live.pushToast(
              label,
              capturedOpenEnt
                ? `${tableName} · ${capturedOpenEnt.name}`
                : tableName,
              "success"
            );
            void live.refreshStatus();
            if (capturedOpenEnt?.kind === "person") {
              void live.refreshActiveSquadOrStaff();
            }
            return {
              ok: true,
              op: res.op ?? req.op,
              tableId: finalTableId,
              beforeRowCount: res.beforeRowCount,
              rowCount: res.rowCount,
            };
          } catch (e) {
            const errMsg = e instanceof Error ? e.message : String(e);
            live.pushToast(`Lỗi thao tác bảng (${tableName})`, errMsg, "error");
            return { ok: false, tableId: req.tableId, error: errMsg };
          }
        }
      );
    },
    []
  );

  // Fix [CRITICAL-1 & CRITICAL-3]: Dedicated table-cell writer (sanitized, exclusive queue, session_evicted remap, ActionLog-only)
  const handleSetTableCellField = useCallback(
    async (
      tableId: string,
      cell: FieldItem,
      value: string,
      meta?: TableCellEditMeta
    ): Promise<TableCellEditResult> => {
      const d = depsRef.current;
      if (!d.statusRef.current?.ready) {
        const msg = "Chưa kết nối FM27.";
        d.pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy mở game FM27 và nạp file save trước khi sửa ô bảng.",
          "warning"
        );
        return { ok: false, error: msg };
      }
      if (cell.isReadOnly) {
        const msg = "Ô dữ liệu hiện ở trạng thái chỉ đọc.";
        d.pushToast(`Không thể sửa ${cell.name}`, msg, "error");
        return { ok: false, error: msg };
      }

      const sanitized = sanitizeOutgoingFieldValue(cell, value);
      if (!sanitized.ok) {
        const msg = "Giá trị trống hoặc không hợp lệ.";
        d.pushToast(`Giá trị không hợp lệ: ${cell.name}`, msg, "error");
        return { ok: false, error: msg };
      }
      const sanitizedVal = sanitized.value;

      const startSeq = d.entityRequestSeqRef.current;
      const capturedOpenEnt = d.entityRef.current;
      const matchedSummary = capturedOpenEnt?.tables?.find(
        (t) => t.id === tableId
      );
      const tableName = matchedSummary?.name || "Bảng dữ liệu";

      return d.runExclusiveBridgeJob(async () => {
        const live = depsRef.current;
        if (!live.statusRef.current?.ready) {
          const msg = "Chưa kết nối FM27.";
          live.pushToast("Mất kết nối FM27 Bridge", msg, "error");
          return { ok: false, error: msg };
        }
        if (live.entityRequestSeqRef.current !== startSeq) {
          return { ok: false, error: "Phiên Editor đã đổi đối tượng." };
        }

        const refreshAndReloadTable = async (
          forceRefresh: boolean
        ): Promise<EditorTableDetail | null> => {
          if (!live.entityRef.current) return null;
          await live.refreshOpenEntityIfDirty({
            force: forceRefresh,
            allowPendingInstant: true,
          });
          if (
            live.entityRequestSeqRef.current !== startSeq ||
            !live.entityRef.current
          ) {
            return null;
          }
          const tables = live.entityRef.current.tables ?? [];
          const remappedSummary = matchedSummary
            ? tables.find(
                (t) =>
                  t.path === matchedSummary.path &&
                  t.name === matchedSummary.name
              ) ?? tables.find((t) => t.id === tableId)
            : tables.find((t) => t.id === tableId);
          const nextTableId = remappedSummary?.id ?? tableId;
          const tbl = await bridgeApi.getTable(nextTableId);
          return tbl.ok ? tbl : null;
        };

        try {
          let reloadedTable: EditorTableDetail | undefined;
          let liveCell: FieldItem = cell;
          let liveRowIdx: number | null = null;
          let liveCellIdx: number | null = null;

          if (live.editorScopeDirtyRef.current && live.entityRef.current) {
            const freshTable = await refreshAndReloadTable(false);
            if (live.entityRequestSeqRef.current !== startSeq) {
              return { ok: false, error: "Phiên Editor đã đổi đối tượng." };
            }
            if (freshTable) {
              reloadedTable = freshTable;
              const found = findRemappedTableCell(freshTable, cell, meta);
              if (!found) {
                throw new Error(
                  "Không tìm thấy ô dữ liệu sau khi làm mới phiên bảng."
                );
              }
              if (found.field.isReadOnly) {
                throw new Error("Ô dữ liệu hiện ở trạng thái chỉ đọc.");
              }
              liveCell = found.field;
              liveRowIdx = found.rowIdx;
              liveCellIdx = found.cellIdx;
            }
          }

          let res: SetFieldResponse | null = null;
          let evictedOnFirstTry = false;
          try {
            res = await bridgeApi.setField(liveCell.id, sanitizedVal);
            if (!res.ok && isSessionEvictedError(res.code, res.error)) {
              evictedOnFirstTry = true;
            }
          } catch (err) {
            if (isSessionEvictedError(undefined, err)) {
              evictedOnFirstTry = true;
            } else {
              throw err;
            }
          }

          if (
            evictedOnFirstTry &&
            live.entityRequestSeqRef.current === startSeq &&
            live.entityRef.current
          ) {
            const freshTable = await refreshAndReloadTable(true);
            if (live.entityRequestSeqRef.current !== startSeq) {
              return { ok: false, error: "Phiên Editor đã đổi đối tượng." };
            }
            if (freshTable) {
              reloadedTable = freshTable;
              const found = findRemappedTableCell(freshTable, cell, meta);
              if (!found) {
                throw new Error(
                  "Không tìm thấy ô dữ liệu sau khi làm mới phiên bảng."
                );
              }
              if (found.field.isReadOnly) {
                throw new Error("Ô dữ liệu hiện ở trạng thái chỉ đọc.");
              }
              liveCell = found.field;
              liveRowIdx = found.rowIdx;
              liveCellIdx = found.cellIdx;
              res = await bridgeApi.setField(liveCell.id, sanitizedVal);
            }
          }

          if (!res || !res.ok) {
            throw new Error(
              res?.error || "FM27 Bridge từ chối cập nhật ô bảng."
            );
          }

          const finalVal =
            res.value !== undefined && res.value !== ""
              ? res.value
              : sanitizedVal;
          const updatedCell = applyWrittenFieldState(
            liveCell,
            finalVal,
            res.displayValue
          );
          const currencySym = live.getActiveCurrencySymbol();
          const displayValue =
            res.displayValue !== undefined
              ? res.displayValue
              : formatFieldDisplay(updatedCell, updatedCell.value, currencySym);

          if (
            reloadedTable &&
            liveRowIdx !== null &&
            liveCellIdx !== null &&
            reloadedTable.rows[liveRowIdx]?.cells[liveCellIdx]
          ) {
            reloadedTable = {
              ...reloadedTable,
              rows: reloadedTable.rows.map((r, ri) =>
                ri !== liveRowIdx
                  ? r
                  : {
                      ...r,
                      cells: r.cells.map((c, ci) =>
                        ci !== liveCellIdx
                          ? c
                          : {
                              ...c,
                              value: updatedCell.value,
                              displayValue: updatedCell.displayValue,
                            }
                      ),
                    }
              ),
            };
          }

          const logDisplay = displayValue || updatedCell.value || "Trống";
          await live.appendActionLog({
            idPrefix: "tcell",
            action: "SetTableCellField",
            label: `Sửa ô bảng: ${cell.name} → ${logDisplay}`,
            target: "table",
            entityName: capturedOpenEnt?.name || tableName,
            entityUid: capturedOpenEnt?.uid,
          });

          live.bumpCompareCache();
          if (live.entityRequestSeqRef.current === startSeq) {
            live.pushToast(
              `Đã sửa ô bảng: ${cell.name}`,
              `${tableName} → ${logDisplay}`,
              "success"
            );
          }
          void live.refreshStatus();
          if (capturedOpenEnt?.kind === "person") {
            void live.refreshActiveSquadOrStaff();
          }

          return {
            ok: true,
            value: updatedCell.value,
            displayValue,
            ...(reloadedTable ? { reloadedTable } : {}),
          };
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          if (live.entityRequestSeqRef.current === startSeq) {
            live.pushToast(`Lỗi sửa ô bảng: ${cell.name}`, errMsg, "error");
          }
          return { ok: false, error: errMsg };
        }
      });
    },
    []
  );

  const handleSearchDbRecords = useCallback(
    async (
      tableType: number,
      query: string,
      contextMode?: "move_club" | "comp_team" | string
    ): Promise<DbSearchResult[]> => {
      if (!depsRef.current.statusRef.current?.ready) {
        throw new Error("Chưa kết nối FM27 đang chạy.");
      }
      try {
        const res = await bridgeApi.searchDbRecords(
          tableType,
          query.trim(),
          40,
          undefined,
          contextMode
        );
        if (!res.ok) {
          const errMsg = res.error || "Tìm kiếm bản ghi DB thất bại.";
          if (/404|not found|unknown/i.test(errMsg)) {
            throw new Error(
              "Tìm kiếm bản ghi DB cần Bridge v4.0.0+ (FM27StudioBridge.dll)."
            );
          }
          throw new Error(errMsg);
        }
        return res.results;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/404|not found|unknown/i.test(msg)) {
          throw new Error(
            "Tìm kiếm bản ghi DB cần Bridge v4.0.0+ (FM27StudioBridge.dll)."
          );
        }
        throw e instanceof Error
          ? e
          : new Error(msg || "Tìm kiếm bản ghi DB thất bại.");
      }
    },
    []
  );

  const handleSetDbRecordField = useCallback(
    async (field: FieldItem, params: SetDbRecordFieldParams): Promise<void> => {
      const d = depsRef.current;
      if (!d.statusRef.current?.ready) {
        const msg =
          "Hãy kiểm tra kết nối FM27 Bridge trước khi gán bản ghi DB.";
        d.pushToast("Chưa kết nối FM27 / Chưa nạp Save", msg, "warning");
        throw new Error(msg);
      }

      const startSeq = d.entityRequestSeqRef.current;
      const targetStableKey = field.stableKey;
      const capturedOpenEnt = d.entityRef.current;
      const tableCtx = params.tableContext;
      const isTableCell = Boolean(tableCtx);
      const matchedTableSummary = tableCtx
        ? capturedOpenEnt?.tables?.find((t) => t.id === tableCtx.tableId)
        : undefined;
      const bridgeParams = {
        ...(params.recordRefKey !== undefined
          ? { recordRefKey: params.recordRefKey }
          : {}),
        ...(params.clear !== undefined ? { clear: params.clear } : {}),
        ...(params.dbTableType !== undefined
          ? { dbTableType: params.dbTableType }
          : {}),
        ...(params.dbIndex !== undefined ? { dbIndex: params.dbIndex } : {}),
      };

      await d.runExclusiveBridgeJob(async () => {
        const live = depsRef.current;
        if (live.entityRequestSeqRef.current !== startSeq) return;

        const remapTableCellAfterRefresh = async (
          forceRefresh: boolean
        ): Promise<FieldItem | null> => {
          if (!tableCtx || !live.entityRef.current) return null;
          await live.refreshOpenEntityIfDirty({
            force: forceRefresh,
            allowPendingInstant: true,
          });
          if (
            live.entityRequestSeqRef.current !== startSeq ||
            !live.entityRef.current
          ) {
            return null;
          }
          const tables = live.entityRef.current.tables ?? [];
          const remappedSummary = matchedTableSummary
            ? tables.find(
                (t) =>
                  t.path === matchedTableSummary.path &&
                  t.name === matchedTableSummary.name
              ) ?? tables.find((t) => t.id === tableCtx.tableId)
            : tables.find((t) => t.id === tableCtx.tableId);
          const nextTableId = remappedSummary?.id ?? tableCtx.tableId;
          const tbl = await bridgeApi.getTable(nextTableId);
          if (!tbl.ok) return null;
          const found = findRemappedTableCell(tbl, field, tableCtx);
          return found ? found.field : null;
        };

        try {
          let liveField: FieldItem = field;

          if (live.editorScopeDirtyRef.current && live.entityRef.current) {
            if (isTableCell) {
              const remappedCell = await remapTableCellAfterRefresh(false);
              if (live.entityRequestSeqRef.current !== startSeq) return;
              if (!remappedCell) {
                throw new Error(
                  "Không tìm thấy ô bản ghi DB sau khi làm mới phiên bảng."
                );
              }
              liveField = remappedCell;
            } else {
              await live.refreshOpenEntityIfDirty({
                allowPendingInstant: true,
              });
              if (live.entityRequestSeqRef.current !== startSeq) return;
              liveField =
                live.entityRef.current?.fields.find(
                  (f) => f.stableKey === targetStableKey
                ) ?? field;
            }
          } else if (!isTableCell) {
            const activeEntity = live.entityRef.current ?? capturedOpenEnt;
            liveField =
              activeEntity?.fields.find(
                (f) => f.stableKey === targetStableKey
              ) ?? field;
          }

          const origField = liveField;

          let res: SetFieldResponse | null = null;
          let evictedOnFirstTry = false;
          try {
            res = await bridgeApi.setDbRecordField(liveField.id, bridgeParams);
            if (!res.ok && isSessionEvictedError(res.code, res.error)) {
              evictedOnFirstTry = true;
            }
          } catch (err) {
            if (isSessionEvictedError(undefined, err)) {
              evictedOnFirstTry = true;
            } else {
              throw err;
            }
          }

          if (evictedOnFirstTry && live.entityRef.current) {
            if (isTableCell) {
              const retryCell = await remapTableCellAfterRefresh(true);
              if (live.entityRequestSeqRef.current !== startSeq) return;
              if (retryCell) {
                liveField = retryCell;
                res = await bridgeApi.setDbRecordField(
                  retryCell.id,
                  bridgeParams
                );
              }
            } else {
              await live.refreshOpenEntityIfDirty({
                force: true,
                allowPendingInstant: true,
              });
              if (live.entityRequestSeqRef.current !== startSeq) return;
              const retryField = live.entityRef.current?.fields.find(
                (f) => f.stableKey === targetStableKey
              );
              if (retryField) {
                liveField = retryField;
                res = await bridgeApi.setDbRecordField(
                  retryField.id,
                  bridgeParams
                );
              }
            }
          }

          if (!res || !res.ok) {
            throw new Error(
              res?.error || "FM27 Bridge từ chối cập nhật bản ghi DB"
            );
          }

          const activeEntity = live.entityRef.current ?? capturedOpenEnt;

          const finalVal =
            res.value !== undefined && res.value !== ""
              ? res.value
              : params.clear
              ? ""
              : res.displayValue !== undefined && res.displayValue !== ""
              ? res.displayValue
              : params.recordRefKey ?? "";
          const finalDisplay =
            res.displayValue !== undefined
              ? res.displayValue
              : params.clear
              ? ""
              : finalVal;

          const updatedField: FieldItem = {
            ...liveField,
            value: finalVal,
            displayValue: finalDisplay,
          };

          const prevRawValue = origField.value || origField.displayValue || "";
          const origVaultField: FieldItem = {
            ...origField,
            value: prevRawValue,
            displayValue: origField.displayValue || prevRawValue,
          };

          // Fix [CRITICAL-4]: Only record Vault for entity-level dbrecord fields (restorable via searchDbRecords/setDbRecordField);
          // skip Vault for table-cell dbrecords since table cells live outside entity.fields.
          const isEntityField =
            !isTableCell &&
            Boolean(
              activeEntity?.fields.some((f) => f.stableKey === targetStableKey)
            );
          if (isEntityField && activeEntity) {
            await live.recordVaultEdits(activeEntity, [
              {
                field: origVaultField,
                updatedField,
                prevValue: prevRawValue,
                newValue: updatedField.value,
              },
            ]);
          }

          const displayLabel =
            finalDisplay ||
            (params.clear ? "Chưa chọn" : finalVal || "Đã cập nhật");
          await live.appendActionLog({
            idPrefix: "dbr",
            action: params.clear ? "ClearDbRecordField" : "SetDbRecordField",
            label: `${field.name} → ${displayLabel}`,
            target: isTableCell ? "table" : "ref",
            entityName: activeEntity?.name || "Đối tượng hiện tại",
            entityUid: activeEntity?.uid,
          });

          live.bumpCompareCache();

          if (live.entityRequestSeqRef.current !== startSeq) return;

          if (!isTableCell) {
            live.setEntity((prev) => {
              if (!prev) return prev;
              if (!prev.fields.some((f) => f.stableKey === targetStableKey)) {
                return prev;
              }
              const nextFields = prev.fields.map((f) =>
                f.stableKey === targetStableKey
                  ? {
                      ...f,
                      value: updatedField.value,
                      displayValue: updatedField.displayValue,
                    }
                  : f
              );
              const synced = syncEntitySummary(prev, nextFields);
              live.entityRef.current = synced;
              return synced;
            });
          }

          live.pushToast(
            params.clear
              ? `Đã xóa liên kết: ${field.name}`
              : `Đã gán ${field.name}`,
            params.clear ? activeEntity?.name : `→ ${displayLabel}`,
            "success"
          );
          void live.refreshStatus();
          if (activeEntity?.kind === "person") {
            void live.refreshActiveSquadOrStaff();
          }
        } catch (e) {
          if (live.entityRequestSeqRef.current === startSeq) {
            live.pushToast(
              `Lỗi cập nhật ${field.name}`,
              e instanceof Error ? e.message : String(e),
              "error"
            );
          }
          throw e;
        }
      });
    },
    []
  );

  const handleSwapPlayers = useCallback(
    async (req: SwapPlayersRequest): Promise<boolean> => {
      const d = depsRef.current;
      if (!d.statusRef.current?.ready) {
        d.pushToast(
          "Không thể đổi ngang cầu thủ",
          "Chưa kết nối FM27 / Chưa nạp Save.",
          "warning"
        );
        return false;
      }

      const capturedOpenEnt = d.entityRef.current;

      return d.runExclusiveBridgeJob(async () => {
        const live = depsRef.current;
        try {
          const res = await bridgeApi.swapPlayers(req);
          if (!res.ok) {
            live.pushToast(
              "Đổi ngang cầu thủ thất bại",
              res.error || "FM27 Bridge từ chối hoán đổi cầu thủ.",
              "error"
            );
            return false;
          }

          const nameA =
            res.personAName || capturedOpenEnt?.name || req.personARefKey;
          const nameB = res.personBName || req.personBRefKey;
          const clubsDetail =
            res.clubAName && res.clubBName
              ? `${res.clubAName} ⇄ ${res.clubBName}`
              : undefined;

          await live.appendActionLog({
            idPrefix: "swp",
            action: "SwapPlayers",
            label: `Đổi ngang ${nameA} ⇄ ${nameB}`,
            target: "ref",
            entityName: nameA,
            entityUid: capturedOpenEnt?.uid,
          });

          live.bumpCompareCache();
          live.pushToast(
            `Đã đổi ngang ${nameA} ⇄ ${nameB}`,
            clubsDetail,
            "success"
          );

          if (
            live.entityRef.current &&
            (live.entityRef.current.refKey === req.personARefKey ||
              live.entityRef.current.refKey === req.personBRefKey ||
              (capturedOpenEnt &&
                live.entityRef.current.uid === capturedOpenEnt.uid))
          ) {
            if (
              Object.keys(live.draftsRef.current).length === 0 &&
              Object.keys(live.instantTimersRef.current).length === 0
            ) {
              live.editorScopeDirtyRef.current = true;
              await live.refreshOpenEntityIfDirty();
            } else {
              live.editorScopeDirtyRef.current = true;
            }
          }

          void live.refreshStatus();
          await live.refreshActiveSquadOrStaff();
          if (
            live.activeTeamScopeRef.current.scope !== "first" ||
            (live.activeTeamScopeRef.current.teamIndex ?? 0) !== 0
          ) {
            void live.refreshFirstTeamSquadBackground();
          }
          return true;
        } catch (e) {
          live.pushToast(
            "Lỗi đổi ngang cầu thủ",
            e instanceof Error ? e.message : String(e),
            "error"
          );
          return false;
        }
      });
    },
    []
  );

  const handleLoadPersonStats = useCallback(
    async (refKey: string): Promise<PersonSeasonStats> => {
      const d = depsRef.current;
      if (!d.statusRef.current?.ready) {
        throw new Error("Chưa kết nối FM27 đang chạy.");
      }
      if (!refKey || !refKey.trim()) {
        throw new Error("Thiếu định danh cầu thủ (refKey).");
      }
      return d.runExclusiveBridgeJob(async () => {
        if (!depsRef.current.statusRef.current?.ready) {
          throw new Error("Chưa kết nối FM27 đang chạy.");
        }
        try {
          const res = await bridgeApi.getPersonStats(refKey.trim());
          if (!res.ok) {
            const errMsg = res.error || "Không thể tải thống kê mùa giải.";
            if (/404|not found|unknown/i.test(errMsg)) {
              throw new Error(
                "Thống kê mùa giải cần Bridge v4.0.0+ (FM27StudioBridge.dll)."
              );
            }
            throw new Error(errMsg);
          }
          return res;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (/404|not found|unknown/i.test(msg)) {
            throw new Error(
              "Thống kê mùa giải cần Bridge v4.0.0+ (FM27StudioBridge.dll)."
            );
          }
          throw e instanceof Error
            ? e
            : new Error(msg || "Không thể tải thống kê mùa giải.");
        }
      });
    },
    []
  );

  const handleLoadYouthIntake = useCallback(
    async (refKey?: string): Promise<YouthIntakeInfo> => {
      const d = depsRef.current;
      if (!d.statusRef.current?.ready) {
        throw new Error("Chưa kết nối FM27 đang chạy.");
      }
      return d.runExclusiveBridgeJob(async () => {
        if (!depsRef.current.statusRef.current?.ready) {
          throw new Error("Chưa kết nối FM27 đang chạy.");
        }
        try {
          const res = await bridgeApi.getYouthIntake(refKey);
          if (!res.ok) {
            const errMsg =
              res.error || "Không thể tải thông tin Lò đào tạo trẻ.";
            if (/404|not found|unknown/i.test(errMsg)) {
              throw new Error(
                "Xem trước Lò đào tạo trẻ cần Bridge v4.0.0+ (FM27StudioBridge.dll)."
              );
            }
            throw new Error(errMsg);
          }
          return res;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (/404|not found|unknown/i.test(msg)) {
            throw new Error(
              "Xem trước Lò đào tạo trẻ cần Bridge v4.0.0+ (FM27StudioBridge.dll)."
            );
          }
          throw e instanceof Error
            ? e
            : new Error(msg || "Không thể tải thông tin Lò đào tạo trẻ.");
        }
      });
    },
    []
  );

  const handleLoadShortlists = useCallback(
    async (
      kind: "player" | "staff",
      index?: number
    ): Promise<ShortlistResponse> => {
      const d = depsRef.current;
      if (!d.statusRef.current?.ready) {
        throw new Error("Chưa kết nối FM27 đang chạy.");
      }
      return d.runExclusiveBridgeJob(async () => {
        if (!depsRef.current.statusRef.current?.ready) {
          throw new Error("Chưa kết nối FM27 đang chạy.");
        }
        try {
          const res = await bridgeApi.getShortlists(kind, index);
          if (!res.ok) {
            const errMsg = res.error || "Không thể tải Shortlist trong game.";
            if (/404|not found|unknown/i.test(errMsg)) {
              throw new Error(
                "Shortlist trong game cần Bridge v4.0.0+ (FM27StudioBridge.dll)."
              );
            }
            throw new Error(errMsg);
          }
          return res;
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          if (/404|not found|unknown/i.test(msg)) {
            throw new Error(
              "Shortlist trong game cần Bridge v4.0.0+ (FM27StudioBridge.dll)."
            );
          }
          throw e instanceof Error
            ? e
            : new Error(msg || "Không thể tải Shortlist trong game.");
        }
      });
    },
    []
  );

  // Fix [C3]: Exclusive Bridge loader for CompareView
  const handleLoadCompareEntity = useCallback(
    async (refKey: string): Promise<EntityResponse> => {
      return depsRef.current.runExclusiveBridgeJob(async () => {
        const loaded = await bridgeApi.loadEntity({
          refKey,
          sections: "details",
        });
        depsRef.current.markBackgroundBridgeEntityLoad(loaded);
        return loaded;
      });
    },
    []
  );

  return {
    handleLoadTable,
    handleMutateTableRow,
    handleSetTableCellField,
    handleSearchDbRecords,
    handleSetDbRecordField,
    handleSwapPlayers,
    handleLoadPersonStats,
    handleLoadYouthIntake,
    handleLoadShortlists,
    handleLoadCompareEntity,
  };
}
