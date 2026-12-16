import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import {
  bridgeApi,
  bridgeHasRamDirectBatch,
  desktopApi,
  partitionRamBatchResults,
} from "../api";
import type {
  ActionLogEntry,
  EntityKind,
  EntityResponse,
  FieldItem,
  RamDirectBatchEdit,
  SetFieldResponse,
  StatusResponse,
  ToastMsg,
  VaultRecord,
} from "../types";
import {
  applyWrittenFieldState,
  findMatchingLiveField,
  inferUidFromRefKey,
  isConnectionOrTimeoutError,
  syncEntitySummary,
} from "../utils/appHelpers";
import {
  enrichField,
  formatFieldDisplay,
  getEntityCategory,
  normalizeComparableValue,
} from "../utils/fieldMeta";
import { normalizeSearch } from "../utils/text";

// ---------------------------------------------------------------------------
// FM27 Original Values Vault & Action Log Engine Hook
// True-original tracking, RAM/Native/DBRecord batch restore, and 200-item ActionLog
// ---------------------------------------------------------------------------

export const MAX_ACTION_LOG_ENTRIES = 200;

export interface VaultRestoreProgress {
  active: boolean;
  current: number;
  total: number;
  label: string;
}

export interface VaultEditInput {
  field: FieldItem;
  updatedField?: FieldItem;
  prevValue: string;
  newValue: string;
}

export interface VaultBatchMeta {
  batchId: string;
  batchLabel: string;
}

export type AppendActionLogInput = Omit<
  ActionLogEntry,
  "id" | "saveGuid" | "timestamp"
> & {
  id?: string;
  idPrefix?: string;
  saveGuid?: number;
  timestamp?: string;
};

export interface VaultRamMutation {
  uid: number;
  refKey?: string;
  fieldPath: string;
  fieldName: string;
  value: string;
  displayValue?: string;
}

export interface UseVaultAndHistoryDeps {
  // Reactive values for save-scoped derived counts & entity vault lookup map
  entity: EntityResponse | null;
  currentSaveGuid: number;

  // Live refs (zero stale closures across async restores)
  statusRef: MutableRefObject<StatusResponse | null>;
  entityRef: MutableRefObject<EntityResponse | null>;
  draftsRef: MutableRefObject<Record<string, string>>;
  hydrationPromiseRef: MutableRefObject<Promise<void>>;
  editorScopeDirtyRef: MutableRefObject<boolean>;
  ramWritesDisabledRef: MutableRefObject<boolean>;

  // State setters owned by App editor
  setEntity: Dispatch<SetStateAction<EntityResponse | null>>;
  setDrafts: Dispatch<SetStateAction<Record<string, string>>>;

  // Shared App orchestrator callbacks
  getActiveSaveGuid: () => number;
  getActiveCurrencySymbol: () => string;
  runExclusiveBridgeJob: <T>(job: () => Promise<T>) => Promise<T>;
  resolveEntityLoadParams: (
    kind: EntityKind,
    uid: number,
    refKey?: string
  ) => { target?: string; refKey?: string } | null;
  markBackgroundBridgeEntityLoad: (
    loaded: Pick<EntityResponse, "kind" | "uid">
  ) => void;
  adoptFreshOpenEntity: (
    freshEntity: EntityResponse,
    clearStableKeys?: Set<string>
  ) => void;
  refreshOpenEntityIfDirty: (options?: {
    force?: boolean;
    allowPendingInstant?: boolean;
  }) => Promise<void>;
  syncOpenEntityFromRamMutations: (mutations: VaultRamMutation[]) => void;
  pruneFieldIdsFromUndoStack: (fieldIds: Iterable<string>) => void;
  clearAllInstantTimers: (rollback?: boolean) => void;
  bumpCompareCache: () => void;
  refreshStatus: () => Promise<StatusResponse | null>;
  refreshActiveSquadOrStaff: () => Promise<void>;
  pushToast: (
    title: string,
    detail?: string,
    tone?: ToastMsg["tone"]
  ) => string | void;

  /**
   * Fix [C4]: Invoked right after Vault records are successfully restored so
   * `useFreezeEngine` can pause any enabled FreezeRules matching restored fields.
   */
  onPauseFreezesForRestoredRecords?: (
    restoredRecords: VaultRecord[],
    saveGuid: number
  ) => Promise<number | void>;
}

export interface UseVaultAndHistoryResult {
  // Persisted store states & live refs
  vault: VaultRecord[];
  setVault: Dispatch<SetStateAction<VaultRecord[]>>;
  vaultRef: MutableRefObject<VaultRecord[]>;
  actionLog: ActionLogEntry[];
  setActionLog: Dispatch<SetStateAction<ActionLogEntry[]>>;
  actionLogRef: MutableRefObject<ActionLogEntry[]>;

  // Hydration & migration helpers
  hydrateVaultAndActionLog: (
    savedVault: VaultRecord[],
    savedActionLog: ActionLogEntry[]
  ) => void;
  replaceVault: (nextVault: VaultRecord[], persist?: boolean) => Promise<void>;
  replaceActionLog: (
    nextLog: ActionLogEntry[],
    persist?: boolean
  ) => Promise<void>;

  // Restore progress state & concurrency guard ref
  restoringIds: Set<string>;
  restoreProgress: VaultRestoreProgress | null;
  restoringRef: MutableRefObject<boolean>;

  // Derived save-scoped views
  activeVaultCount: number;
  entityVaultMap: Record<string, VaultRecord>;

  // Core Vault & ActionLog operations
  recordVaultEdits: (
    targetEntity: EntityResponse,
    edits: VaultEditInput[],
    batchMeta?: VaultBatchMeta
  ) => Promise<void>;
  handleRestoreVaultRecords: (
    recordsToRestore: VaultRecord[]
  ) => Promise<void>;
  handleClearRestoredVault: () => Promise<void>;
  appendActionLog: (input: AppendActionLogInput) => Promise<void>;
  appendActionLogEntries: (inputs: AppendActionLogInput[]) => Promise<void>;
  handleClearActionLog: () => Promise<void>;
}

function normalizeActionLogEntry(
  input: AppendActionLogInput,
  activeSaveGuid: number
): ActionLogEntry {
  const prefix = input.idPrefix?.trim() || "act";
  return {
    id:
      input.id && input.id.trim()
        ? input.id
        : `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    saveGuid: input.saveGuid !== undefined ? input.saveGuid : activeSaveGuid,
    action: input.action,
    label: input.label,
    target: input.target,
    entityName: input.entityName,
    ...(input.entityUid !== undefined ? { entityUid: input.entityUid } : {}),
    timestamp: input.timestamp || new Date().toISOString(),
  };
}

/**
 * Manages FM27 Studio's Original Values Vault (recording edits, RAM/Native/
 * DBRecord restoration, clearing restored records) and the 200-entry Action Log.
 */
export function useVaultAndHistory(
  deps: UseVaultAndHistoryDeps
): UseVaultAndHistoryResult {
  const depsRef = useRef<UseVaultAndHistoryDeps>(deps);
  depsRef.current = deps;

  const { entity, currentSaveGuid } = deps;

  const [vault, setVault] = useState<VaultRecord[]>([]);
  const [actionLog, setActionLog] = useState<ActionLogEntry[]>([]);
  const [restoringIds, setRestoringIds] = useState<Set<string>>(
    () => new Set()
  );
  const [restoreProgress, setRestoreProgress] =
    useState<VaultRestoreProgress | null>(null);

  const vaultRef = useRef<VaultRecord[]>([]);
  const actionLogRef = useRef<ActionLogEntry[]>([]);
  const restoringRef = useRef<boolean>(false);

  vaultRef.current = vault;
  actionLogRef.current = actionLog;

  const hydrateVaultAndActionLog = useCallback(
    (savedVault: VaultRecord[], savedActionLog: ActionLogEntry[]) => {
      const sortedVault = [...savedVault].sort((a, b) =>
        (b.lastEditedAt || "").localeCompare(a.lastEditedAt || "")
      );
      vaultRef.current = sortedVault;
      actionLogRef.current = savedActionLog;
      setVault(sortedVault);
      setActionLog(savedActionLog);
    },
    []
  );

  const replaceVault = useCallback(
    async (nextVault: VaultRecord[], persist = true) => {
      vaultRef.current = nextVault;
      setVault(nextVault);
      if (persist) {
        await desktopApi.saveVault(nextVault).catch(() => {});
      }
    },
    []
  );

  const replaceActionLog = useCallback(
    async (nextLog: ActionLogEntry[], persist = true) => {
      actionLogRef.current = nextLog;
      setActionLog(nextLog);
      if (persist) {
        await desktopApi.saveActionLog(nextLog).catch(() => {});
      }
    },
    []
  );

  const recordVaultEdits = useCallback(
    async (
      targetEntity: EntityResponse,
      edits: VaultEditInput[],
      batchMeta?: VaultBatchMeta
    ) => {
      if (edits.length === 0) return;

      const d = depsRef.current;
      await d.hydrationPromiseRef.current;

      const saveGuid = d.getActiveSaveGuid();
      const currencySym = d.getActiveCurrencySymbol();
      const category = getEntityCategory(targetEntity);
      const now = new Date().toISOString();

      const nextList = [...vaultRef.current];
      const idxById = new Map<string, number>();
      nextList.forEach((r, idx) => idxById.set(r.id, idx));

      let mutated = false;

      for (const { field, updatedField, prevValue, newValue } of edits) {
        const key = `${saveGuid}::${category}::${targetEntity.uid}::${field.path}::${field.name}`;
        const existingIdx = idxById.get(key);
        const existing =
          existingIdx !== undefined ? nextList[existingIdx] : undefined;

        const normPrev = normalizeComparableValue(field, prevValue);
        const normNew = normalizeComparableValue(field, newValue);

        // Fix [H2]: Do NOT skip prevValue === newValue when an existing active Vault record
        // has a stale currentValue !== newValue (e.g., rapid Instant Mode net-zero bounce!)
        const activeVaultOutOfSync = Boolean(
          existing &&
            !existing.restored &&
            normalizeComparableValue(field, existing.currentValue) !== normNew
        );

        if (normPrev === normNew && !activeVaultOutOfSync) {
          continue;
        }

        mutated = true;
        const displaySource = updatedField ?? field;
        const newDisplay = formatFieldDisplay(
          displaySource,
          newValue,
          currencySym
        );

        if (existing && !existing.restored) {
          // Preserve true original value untouched!
          const backToOriginal =
            normNew === normalizeComparableValue(field, existing.originalValue);
          nextList[existingIdx!] = {
            ...existing,
            entityRefKey: targetEntity.refKey || existing.entityRefKey,
            entityName: targetEntity.name || existing.entityName,
            currentValue: newValue,
            currentDisplay: backToOriginal
              ? existing.originalDisplay
              : newDisplay,
            editCount: existing.editCount + 1,
            lastEditedAt: now,
            restored: backToOriginal,
            ...(batchMeta && !backToOriginal
              ? { batchId: batchMeta.batchId, batchLabel: batchMeta.batchLabel }
              : {}),
          };
        } else {
          const freshRecord: VaultRecord = {
            id: key,
            saveGuid,
            entityCategory: category,
            entityKind: targetEntity.kind,
            entityUid: targetEntity.uid,
            entityRefKey: targetEntity.refKey,
            entityName: targetEntity.name,
            fieldGroup: field.group,
            fieldPath: field.path,
            fieldName: field.name,
            fieldKind: field.kind,
            originalValue: prevValue,
            originalDisplay: formatFieldDisplay(field, prevValue, currencySym),
            currentValue: newValue,
            currentDisplay: newDisplay,
            editCount: 1,
            firstEditedAt: now,
            lastEditedAt: now,
            restored: false,
            ...(batchMeta
              ? { batchId: batchMeta.batchId, batchLabel: batchMeta.batchLabel }
              : {}),
          };
          if (existingIdx !== undefined) {
            nextList[existingIdx] = freshRecord;
          } else {
            idxById.set(key, nextList.length);
            nextList.push(freshRecord);
          }
        }
      }

      if (!mutated) return;

      nextList.sort((a, b) =>
        (b.lastEditedAt || "").localeCompare(a.lastEditedAt || "")
      );
      vaultRef.current = nextList;
      setVault(nextList);
      await desktopApi.saveVault(nextList).catch(() => {});
    },
    []
  );

  const handleRestoreVaultRecords = useCallback(
    async (recordsToRestore: VaultRecord[]) => {
      const d = depsRef.current;
      if (!d.statusRef.current?.ready) {
        d.pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy mở game FM27 và nạp file save trước khi khôi phục Kho gốc.",
          "warning"
        );
        return;
      }

      await d.hydrationPromiseRef.current;

      const startSaveGuid = d.getActiveSaveGuid();
      const nonRestored = recordsToRestore.filter((r) => !r.restored);
      if (nonRestored.length === 0) return;

      const skippedCrossSave =
        startSaveGuid > 0
          ? nonRestored.filter((r) => r.saveGuid !== startSaveGuid)
          : [];
      const activeTargets =
        startSaveGuid > 0
          ? nonRestored.filter((r) => r.saveGuid === startSaveGuid)
          : nonRestored;

      if (activeTargets.length === 0) {
        d.pushToast(
          "Không thể khôi phục bản ghi của file Save khác",
          `Các mục đã chọn không thuộc Save hiện tại (#${startSaveGuid}).`,
          "warning"
        );
        return;
      }

      if (skippedCrossSave.length > 0) {
        d.pushToast(
          `Đã bỏ qua ${skippedCrossSave.length} mục thuộc Save khác`,
          "Chỉ khôi phục các chỉ số khớp với file Save FM27 đang mở.",
          "warning"
        );
      }

      // Cancel pending instant-mode writes before restoring
      d.clearAllInstantTimers(true);

      await d.runExclusiveBridgeJob(async () => {
        const live = depsRef.current;
        if (!live.statusRef.current?.ready) {
          live.pushToast(
            "Chưa kết nối FM27 / Chưa nạp Save",
            "Mất kết nối Bridge trước khi bắt đầu khôi phục.",
            "error"
          );
          return;
        }
        if (startSaveGuid > 0 && live.getActiveSaveGuid() !== startSaveGuid) {
          live.pushToast(
            "Đã chuyển file save",
            "Dừng tiến trình khôi phục hàng loạt để bảo vệ dữ liệu.",
            "warning"
          );
          return;
        }

        restoringRef.current = true;

        const idsBeingRestored = new Set(activeTargets.map((r) => r.id));
        setRestoringIds((prev) => new Set([...prev, ...idsBeingRestored]));

        let totalSucceeded = 0;
        const totalAttempted = activeTargets.length;
        let failedGroups = 0;
        let abortedSaveSwitch = false;
        const succeededRecordUpdates = new Map<
          string,
          {
            value: string;
            display?: string;
            restoredAt: string;
            record: VaultRecord;
          }
        >();

        // [v6.2.0] Direct RAM Multi-Person Batch fast path for numeric person fields
        const canUseRamBatch =
          !live.ramWritesDisabledRef.current && bridgeHasRamDirectBatch();
        const ramEligibleRecords: VaultRecord[] = [];
        const nativeFallbackRecords: VaultRecord[] = [];
        for (const r of activeTargets) {
          if (
            canUseRamBatch &&
            r.entityKind === "person" &&
            r.fieldKind === "number"
          ) {
            ramEligibleRecords.push(r);
          } else {
            nativeFallbackRecords.push(r);
          }
        }

        try {
          if (ramEligibleRecords.length > 0) {
            if (
              startSaveGuid > 0 &&
              live.getActiveSaveGuid() !== startSaveGuid
            ) {
              abortedSaveSwitch = true;
              live.pushToast(
                "Đã chuyển file save",
                "Dừng tiến trình khôi phục hàng loạt để bảo vệ dữ liệu.",
                "warning"
              );
            } else {
              setRestoreProgress({
                active: true,
                current: 1,
                total: Math.max(1, ramEligibleRecords.length),
                label: `Khôi phục trực tiếp vào game (${ramEligibleRecords.length} chỉ số)...`,
              });

              const ramEdits: RamDirectBatchEdit[] = ramEligibleRecords.map(
                (r) => {
                  const rawGrp = (r.fieldGroup || "").trim();
                  const normPath = normalizeSearch(r.fieldPath || "");
                  const isDetailsPath =
                    normPath === "chi tiet" ||
                    normPath === "details" ||
                    normPath === "general";
                  let sectionGroup = rawGrp;
                  if (!rawGrp || rawGrp.toLowerCase() === "sections") {
                    if (r.entityCategory === "staff") {
                      sectionGroup = "StaffDetailsSections";
                    } else if (
                      r.entityCategory === "player" &&
                      !isDetailsPath
                    ) {
                      sectionGroup = "PlayerAttributeSections";
                    }
                  }
                  return {
                    key: r.id,
                    refKey: r.entityRefKey || "",
                    uid: r.entityUid || inferUidFromRefKey(r.entityRefKey),
                    sectionGroup,
                    path: r.fieldPath || "",
                    name: r.fieldName || "",
                    value: r.originalValue,
                    mode: "set",
                    expectedPrev: "",
                  };
                }
              );

              try {
                const ramRes = await bridgeApi.ramDirectBatch(ramEdits);
                if (
                  startSaveGuid > 0 &&
                  live.getActiveSaveGuid() !== startSaveGuid
                ) {
                  abortedSaveSwitch = true;
                  live.pushToast(
                    "Đã chuyển file save",
                    "Dừng tiến trình khôi phục hàng loạt để bảo vệ dữ liệu.",
                    "warning"
                  );
                } else {
                  const ramNow = new Date().toISOString();
                  const currencySym = live.getActiveCurrencySymbol();
                  const partition = partitionRamBatchResults(
                    ramEligibleRecords,
                    (r) => r.id,
                    ramRes
                  );
                  const openMutations: VaultRamMutation[] = [];

                  for (const { item: rec, result } of partition.succeeded) {
                    const finalVal =
                      result.value !== undefined && result.value !== ""
                        ? result.value
                        : rec.originalValue;
                    const syntheticField = enrichField({
                      id: rec.id,
                      group: rec.fieldGroup,
                      path: rec.fieldPath,
                      name: rec.fieldName,
                      kind: rec.fieldKind,
                      value: finalVal,
                      displayValue: result.displayValue ?? finalVal,
                      isReadOnly: false,
                    });
                    const finalDisplay =
                      formatFieldDisplay(
                        syntheticField,
                        finalVal,
                        currencySym
                      ) ||
                      result.displayValue ||
                      rec.originalDisplay;
                    totalSucceeded += 1;
                    succeededRecordUpdates.set(rec.id, {
                      value: finalVal,
                      display: finalDisplay,
                      restoredAt: ramNow,
                      record: rec,
                    });
                    openMutations.push({
                      uid: rec.entityUid,
                      refKey: rec.entityRefKey,
                      fieldPath: rec.fieldPath,
                      fieldName: rec.fieldName,
                      value: finalVal,
                      displayValue: result.displayValue,
                    });
                  }

                  for (const { item: rec } of partition.fallback) {
                    nativeFallbackRecords.push(rec);
                  }

                  if (openMutations.length > 0) {
                    live.syncOpenEntityFromRamMutations(openMutations);
                  }
                }
              } catch (err) {
                if (isConnectionOrTimeoutError(err)) {
                  failedGroups += 1;
                } else {
                  nativeFallbackRecords.push(...ramEligibleRecords);
                }
              }
            }
          }

          // Group remaining records by entity for Native Bridge fallback
          const groups = new Map<
            string,
            {
              entityKind: EntityKind;
              entityUid: number;
              entityRefKey: string;
              entityName: string;
              records: VaultRecord[];
            }
          >();

          if (!abortedSaveSwitch) {
            for (const r of nativeFallbackRecords) {
              const gKey = `${r.entityKind}::${r.entityUid}`;
              const existing = groups.get(gKey);
              if (!existing) {
                groups.set(gKey, {
                  entityKind: r.entityKind,
                  entityUid: r.entityUid,
                  entityRefKey: r.entityRefKey,
                  entityName: r.entityName,
                  records: [r],
                });
              } else {
                existing.records.push(r);
                if (!existing.entityRefKey && r.entityRefKey) {
                  existing.entityRefKey = r.entityRefKey;
                }
              }
            }
          }

          let openEntityFresh = !live.editorScopeDirtyRef.current;
          const groupList = Array.from(groups.values());

          // Process currently open entity FIRST while its Bridge scope is still fresh
          const openAtStart = live.entityRef.current;
          if (openEntityFresh && openAtStart && groupList.length > 0) {
            const openIdx = groupList.findIndex(
              (g) =>
                g.entityUid === openAtStart.uid &&
                g.entityKind === openAtStart.kind
            );
            if (openIdx > 0) {
              const [openGroup] = groupList.splice(openIdx, 1);
              groupList.unshift(openGroup);
            }
          }

          if (groupList.length > 0) {
            setRestoreProgress({
              active: true,
              current: 0,
              total: groupList.length,
              label: groupList[0]?.entityName || "",
            });
          }

          for (let gi = 0; gi < groupList.length; gi++) {
            // Fix [C6]: Abort loop immediately if FM27 save switched
            if (
              startSaveGuid > 0 &&
              live.getActiveSaveGuid() !== startSaveGuid
            ) {
              abortedSaveSwitch = true;
              live.pushToast(
                "Đã chuyển file save",
                "Dừng tiến trình khôi phục hàng loạt để bảo vệ dữ liệu.",
                "warning"
              );
              break;
            }

            const group = groupList[gi];
            setRestoreProgress({
              active: true,
              current: gi + 1,
              total: groupList.length,
              label: group.entityName,
            });

            try {
              const currentOpen = live.entityRef.current;
              const matchesOpen = Boolean(
                currentOpen &&
                  currentOpen.uid === group.entityUid &&
                  currentOpen.kind === group.entityKind
              );
              const useOpenEntity = openEntityFresh && matchesOpen;

              let liveEntity: EntityResponse;
              if (useOpenEntity && currentOpen) {
                liveEntity = currentOpen;
              } else {
                const params = live.resolveEntityLoadParams(
                  group.entityKind,
                  group.entityUid,
                  group.entityRefKey
                );
                if (!params) {
                  throw new Error(`Không có refKey cho ${group.entityName}`);
                }
                liveEntity = await bridgeApi.loadEntity({
                  ...params,
                  sections: "details",
                });
                openEntityFresh = false;
                live.markBackgroundBridgeEntityLoad(liveEntity);
              }

              // Fix [C6]: Re-check saveGuid & verify UID after loadEntity
              if (
                startSaveGuid > 0 &&
                live.getActiveSaveGuid() !== startSaveGuid
              ) {
                abortedSaveSwitch = true;
                live.pushToast(
                  "Đã chuyển file save",
                  "Dừng tiến trình khôi phục hàng loạt để bảo vệ dữ liệu.",
                  "warning"
                );
                break;
              }
              if (
                group.entityUid > 0 &&
                liveEntity.uid > 0 &&
                liveEntity.uid !== group.entityUid
              ) {
                failedGroups += 1;
                continue;
              }

              const batchEdits: Array<{
                id: string;
                value: string;
                record: VaultRecord;
                field: FieldItem;
              }> = [];
              const dbRecordRestores: Array<{
                id: string;
                record: VaultRecord;
                field: FieldItem;
              }> = [];

              for (const rec of group.records) {
                const liveField = findMatchingLiveField(
                  liveEntity.fields,
                  rec.fieldPath,
                  rec.fieldName
                );
                if (!liveField || liveField.isReadOnly) continue;
                if (
                  rec.fieldKind === "dbrecord" ||
                  liveField.kind === "dbrecord"
                ) {
                  dbRecordRestores.push({
                    id: liveField.id,
                    record: rec,
                    field: liveField,
                  });
                } else {
                  batchEdits.push({
                    id: liveField.id,
                    value: rec.originalValue,
                    record: rec,
                    field: liveField,
                  });
                }
              }

              if (batchEdits.length === 0 && dbRecordRestores.length === 0) {
                if (!useOpenEntity && matchesOpen) {
                  live.adoptFreshOpenEntity(liveEntity);
                }
                continue;
              }

              const restoredFieldMap = new Map<string, FieldItem>();
              const restoredStableKeys = new Set<string>();
              const now = new Date().toISOString();

              if (batchEdits.length > 0) {
                // Fix [C6]: Re-check saveGuid right before batchSetFields
                if (
                  startSaveGuid > 0 &&
                  live.getActiveSaveGuid() !== startSaveGuid
                ) {
                  abortedSaveSwitch = true;
                  live.pushToast(
                    "Đã chuyển file save",
                    "Dừng tiến trình khôi phục hàng loạt để bảo vệ dữ liệu.",
                    "warning"
                  );
                  break;
                }

                const res = await bridgeApi.batchSetFields(
                  batchEdits.map((b) => ({ id: b.id, value: b.value }))
                );

                const resultById = new Map(res.results.map((r) => [r.id, r]));

                for (const item of batchEdits) {
                  const r = resultById.get(item.id);
                  if (r?.ok) {
                    const finalVal =
                      r.value !== undefined && r.value !== ""
                        ? r.value
                        : item.value;
                    const updatedField = applyWrittenFieldState(
                      item.field,
                      finalVal,
                      r.displayValue
                    );
                    totalSucceeded += 1;
                    succeededRecordUpdates.set(item.record.id, {
                      value: updatedField.value,
                      restoredAt: now,
                      record: item.record,
                    });
                    restoredFieldMap.set(item.id, updatedField);
                    restoredStableKeys.add(item.field.stableKey);
                  }
                }
              }

              // Fix [CRITICAL-4]: Restore entity-level dbrecord Vault records via setDbRecordField / searchDbRecords
              if (dbRecordRestores.length > 0) {
                const emptyDbValRx = /^(none|null|\(none\)|chưa chọn|—)$/i;
                const refKeyPattern = /^[a-z]+_\d+(?:_.*)?$/i;

                for (const item of dbRecordRestores) {
                  if (
                    startSaveGuid > 0 &&
                    live.getActiveSaveGuid() !== startSaveGuid
                  ) {
                    abortedSaveSwitch = true;
                    live.pushToast(
                      "Đã chuyển file save",
                      "Dừng tiến trình khôi phục hàng loạt để bảo vệ dữ liệu.",
                      "warning"
                    );
                    break;
                  }

                  const rawOrig = (item.record.originalValue ?? "").trim();
                  const origDisp = (item.record.originalDisplay ?? "").trim();
                  const isClear = rawOrig === "" || emptyDbValRx.test(rawOrig);

                  try {
                    let r: SetFieldResponse | null = null;

                    if (isClear) {
                      r = await bridgeApi.setDbRecordField(item.id, {
                        clear: true,
                      });
                    } else {
                      const tableType = item.field.dbTableType;
                      if (
                        typeof tableType === "number" &&
                        Number.isFinite(tableType) &&
                        tableType >= 0
                      ) {
                        const searchRes = await bridgeApi.searchDbRecords(
                          tableType,
                          rawOrig,
                          10
                        );
                        const rawLower = rawOrig.toLowerCase();
                        let match = searchRes.ok
                          ? searchRes.results.find(
                              (cand) =>
                                cand.name.trim().toLowerCase() === rawLower
                            )
                          : undefined;

                        if (
                          !match &&
                          origDisp &&
                          origDisp.toLowerCase() !== rawLower &&
                          !emptyDbValRx.test(origDisp)
                        ) {
                          const dispRes = await bridgeApi.searchDbRecords(
                            tableType,
                            origDisp,
                            10
                          );
                          const dispLower = origDisp.toLowerCase();
                          match = dispRes.ok
                            ? dispRes.results.find(
                                (cand) =>
                                  cand.name.trim().toLowerCase() === dispLower
                              )
                            : undefined;
                        }

                        if (match) {
                          r = await bridgeApi.setDbRecordField(item.id, {
                            recordRefKey: match.refKey,
                            dbTableType: match.tableType,
                            dbIndex: match.dbIndex,
                          });
                        } else if (refKeyPattern.test(rawOrig)) {
                          r = await bridgeApi.setDbRecordField(item.id, {
                            recordRefKey: rawOrig,
                            dbTableType: tableType,
                          });
                        }
                      } else if (refKeyPattern.test(rawOrig)) {
                        r = await bridgeApi.setDbRecordField(item.id, {
                          recordRefKey: rawOrig,
                        });
                      }
                    }

                    if (r?.ok) {
                      const finalVal =
                        r.value !== undefined && r.value !== ""
                          ? r.value
                          : isClear
                          ? ""
                          : r.displayValue || rawOrig;
                      const finalDisplay =
                        r.displayValue !== undefined
                          ? r.displayValue
                          : isClear
                          ? ""
                          : origDisp || finalVal;
                      const updatedField: FieldItem = {
                        ...item.field,
                        value: finalVal,
                        displayValue: finalDisplay,
                      };
                      totalSucceeded += 1;
                      succeededRecordUpdates.set(item.record.id, {
                        value: updatedField.value,
                        restoredAt: now,
                        record: item.record,
                      });
                      restoredFieldMap.set(item.id, updatedField);
                      restoredStableKeys.add(item.field.stableKey);
                    }
                  } catch (err) {
                    if (isConnectionOrTimeoutError(err)) {
                      throw err;
                    }
                  }
                }

                if (abortedSaveSwitch) {
                  break;
                }
              }

              // Update currently open entity immediately if it matches
              if (
                live.entityRef.current &&
                live.entityRef.current.uid === group.entityUid &&
                live.entityRef.current.kind === group.entityKind
              ) {
                if (useOpenEntity) {
                  if (restoredFieldMap.size > 0) {
                    live.setEntity((prev) => {
                      if (
                        !prev ||
                        prev.uid !== group.entityUid ||
                        prev.kind !== group.entityKind
                      ) {
                        return prev;
                      }
                      const nextFields = prev.fields.map(
                        (f) => restoredFieldMap.get(f.id) ?? f
                      );
                      const synced = syncEntitySummary(prev, nextFields);
                      live.entityRef.current = synced;
                      return synced;
                    });
                    const nextDrafts = { ...live.draftsRef.current };
                    const removedIds: string[] = [];
                    for (const fid of restoredFieldMap.keys()) {
                      if (fid in nextDrafts) {
                        delete nextDrafts[fid];
                        removedIds.push(fid);
                      }
                    }
                    if (removedIds.length > 0) {
                      live.draftsRef.current = nextDrafts;
                      live.setDrafts(nextDrafts);
                    }
                    live.pruneFieldIdsFromUndoStack(restoredFieldMap.keys());
                  }
                } else {
                  const updatedFields = liveEntity.fields.map(
                    (f) => restoredFieldMap.get(f.id) ?? f
                  );
                  live.adoptFreshOpenEntity(
                    { ...liveEntity, fields: updatedFields },
                    restoredStableKeys
                  );
                }
              }
            } catch {
              failedGroups += 1;
            }
          }

          if (succeededRecordUpdates.size > 0) {
            const nextVault = vaultRef.current.map((r) => {
              const upd = succeededRecordUpdates.get(r.id);
              if (!upd) return r;
              return {
                ...r,
                currentValue: upd.value,
                currentDisplay: upd.display || r.originalDisplay,
                lastEditedAt: upd.restoredAt,
                restored: true,
              };
            });
            vaultRef.current = nextVault;
            setVault(nextVault);
            await desktopApi.saveVault(nextVault).catch(() => {});

            // Fix [C4]: Pause any enabled FreezeRule matching restored fields so Auto-Freeze doesn't overwrite them!
            if (live.onPauseFreezesForRestoredRecords) {
              const restoredRecords = Array.from(
                succeededRecordUpdates.values(),
                (v) => v.record
              );
              await live.onPauseFreezesForRestoredRecords(
                restoredRecords,
                startSaveGuid
              );
            }

            live.bumpCompareCache();
            void live.refreshStatus();
            void live.refreshActiveSquadOrStaff();
          }

          if (abortedSaveSwitch) {
            // Save switch warning toast already emitted
          } else if (totalSucceeded === totalAttempted && failedGroups === 0) {
            live.pushToast(
              `Đã khôi phục ${totalSucceeded} chỉ số về giá trị gốc`,
              "Đồng bộ trực tiếp xuống FM27 thành công.",
              "success"
            );
          } else if (totalSucceeded > 0) {
            live.pushToast(
              `Khôi phục ${totalSucceeded}/${totalAttempted} chỉ số`,
              failedGroups > 0
                ? `${failedGroups} đối tượng lỗi kết nối hoặc thiếu định danh.`
                : "Một số chỉ số không tìm thấy hoặc chỉ đọc trên đối tượng hiện tại.",
              "warning"
            );
          } else {
            live.pushToast(
              "Không thể khôi phục chỉ số đã chọn",
              "Kiểm tra kết nối FM27 Bridge và chắc chắn đúng file save.",
              "error"
            );
          }
        } finally {
          restoringRef.current = false;
          setRestoringIds((prev) => {
            const next = new Set(prev);
            for (const id of idsBeingRestored) next.delete(id);
            return next;
          });
          setRestoreProgress(null);
          if (live.editorScopeDirtyRef.current && live.entityRef.current) {
            await live.refreshOpenEntityIfDirty();
          }
        }
      });
    },
    []
  );

  const handleClearRestoredVault = useCallback(async () => {
    const d = depsRef.current;
    await d.hydrationPromiseRef.current;
    const activeSaveGuid = d.getActiveSaveGuid();
    const prev = vaultRef.current;
    const next = prev.filter((r) => {
      if (!r.restored) return true;
      if (activeSaveGuid > 0 && r.saveGuid !== activeSaveGuid) return true;
      return false;
    });
    const removed = prev.length - next.length;
    vaultRef.current = next;
    setVault(next);
    await desktopApi.saveVault(next).catch(() => {});
    if (removed > 0) {
      d.pushToast(
        `Đã dọn ${removed} mục đã khôi phục khỏi Kho gốc`,
        activeSaveGuid > 0
          ? "Dữ liệu các file Save khác vẫn được giữ nguyên."
          : undefined,
        "info"
      );
    }
  }, []);

  const appendActionLog = useCallback(async (input: AppendActionLogInput) => {
    const d = depsRef.current;
    await d.hydrationPromiseRef.current;
    const entry = normalizeActionLogEntry(input, d.getActiveSaveGuid());
    const nextLog = [entry, ...actionLogRef.current].slice(
      0,
      MAX_ACTION_LOG_ENTRIES
    );
    actionLogRef.current = nextLog;
    setActionLog(nextLog);
    desktopApi.saveActionLog(nextLog).catch(() => {});
  }, []);

  const appendActionLogEntries = useCallback(
    async (inputs: AppendActionLogInput[]) => {
      if (inputs.length === 0) return;
      const d = depsRef.current;
      await d.hydrationPromiseRef.current;
      const activeSaveGuid = d.getActiveSaveGuid();
      const normalized = inputs.map((item) =>
        normalizeActionLogEntry(item, activeSaveGuid)
      );
      const nextLog = [...normalized.reverse(), ...actionLogRef.current].slice(
        0,
        MAX_ACTION_LOG_ENTRIES
      );
      actionLogRef.current = nextLog;
      setActionLog(nextLog);
      desktopApi.saveActionLog(nextLog).catch(() => {});
    },
    []
  );

  const handleClearActionLog = useCallback(async () => {
    const d = depsRef.current;
    await d.hydrationPromiseRef.current;
    const activeSaveGuid = d.getActiveSaveGuid();
    const prev = actionLogRef.current;
    const next =
      activeSaveGuid > 0
        ? prev.filter((entry) => entry.saveGuid !== activeSaveGuid)
        : [];
    const removed = prev.length - next.length;
    actionLogRef.current = next;
    setActionLog(next);
    await desktopApi.saveActionLog(next).catch(() => {});
    if (removed > 0) {
      d.pushToast(
        `Đã xóa ${removed} mục lịch sử lệnh 1-Click`,
        activeSaveGuid > 0
          ? "Lịch sử các file Save khác vẫn được giữ nguyên."
          : undefined,
        "info"
      );
    }
  }, []);

  // Derived save-scoped counts & open-entity map
  const activeVaultCount = useMemo(
    () =>
      vault.filter(
        (r) =>
          !r.restored &&
          (currentSaveGuid === 0 || r.saveGuid === currentSaveGuid)
      ).length,
    [vault, currentSaveGuid]
  );

  const entityVaultMap = useMemo(() => {
    const map: Record<string, VaultRecord> = {};
    if (!entity) return map;
    for (const r of vault) {
      if (r.restored) continue;
      if (currentSaveGuid !== 0 && r.saveGuid !== currentSaveGuid) continue;
      if (r.entityUid === entity.uid && r.entityKind === entity.kind) {
        const key = `${r.fieldPath}::${r.fieldName}`;
        // vault is sorted newest-first -> never let older records overwrite newer ones
        if (!(key in map)) {
          map[key] = r;
        }
      }
    }
    return map;
  }, [vault, entity, currentSaveGuid]);

  return {
    vault,
    setVault,
    vaultRef,
    actionLog,
    setActionLog,
    actionLogRef,
    hydrateVaultAndActionLog,
    replaceVault,
    replaceActionLog,
    restoringIds,
    restoreProgress,
    restoringRef,
    activeVaultCount,
    entityVaultMap,
    recordVaultEdits,
    handleRestoreVaultRecords,
    handleClearRestoredVault,
    appendActionLog,
    appendActionLogEntries,
    handleClearActionLog,
  };
}
