import {
  useCallback,
  useEffect,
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
  bridgeHasRamEnforceExact,
  DEFAULT_SETTINGS,
  desktopApi,
  partitionRamBatchResults,
  resolveFreezeRamBatchMode,
} from "../api";
import {
  buildNativeFreezeSignature,
  canAllowIncreaseOnlyRule,
  type NativeFreezeFallbackRunRecord,
  shouldRunSilentNativeFreezeFallback,
  type SmartFreezePresetId,
} from "../utils/freezeRules";
import type {
  EntityKind,
  EntityResponse,
  FieldItem,
  FreezeRule,
  NavTab,
  RamDirectBatchEdit,
  SquadPlayer,
  StatusResponse,
  ToastMsg,
  VaultRecord,
} from "../types";
import {
  applyWrittenFieldState,
  findMatchingLiveField,
  inferUidFromRefKey,
  isConnectionOrTimeoutError,
  isInverseFreezeField,
  sanitizeOutgoingFieldValue,
  shouldPauseAutoFreeze,
} from "../utils/appHelpers";
import {
  enrichField,
  formatFieldDisplay,
  getEntityCategory,
  normalizeComparableValue,
} from "../utils/fieldMeta";
import { normalizeSearch } from "../utils/text";

// ---------------------------------------------------------------------------
// FM27 Freeze Engine Hook
// Live RAM Verification + Strict Save Isolation + Smart Presets + Auto-Enforce
// ---------------------------------------------------------------------------

export interface FreezeEnforceProgress {
  current: number;
  total: number;
  label: string;
}

export interface AutoFreezePauseState {
  paused: boolean;
  reason: string | null;
}

export interface FreezeCommittedEdit {
  field: FieldItem;
  updatedField?: FieldItem;
  newValue: string;
}

export interface FreezeVaultEdit {
  field: FieldItem;
  updatedField?: FieldItem;
  prevValue: string;
  newValue: string;
}

export interface FreezeRamMutation {
  uid: number;
  refKey?: string;
  fieldPath: string;
  fieldName: string;
  value: string;
  displayValue?: string;
}

export interface UseFreezeEngineDeps {
  // Reactive values used for derived maps/counts & effects
  status: StatusResponse | null;
  entity: EntityResponse | null;
  tab: NavTab;
  currentSaveGuid: number;
  isConnected: boolean;
  isReady: boolean;
  readOnlyMode: boolean;

  // Live refs (zero stale closures across async enforcement & interval ticks)
  statusRef: MutableRefObject<StatusResponse | null>;
  entityRef: MutableRefObject<EntityResponse | null>;
  squadRef: MutableRefObject<SquadPlayer[]>;
  firstTeamSquadRef: MutableRefObject<SquadPlayer[]>;
  draftsRef: MutableRefObject<Record<string, string>>;
  instantTimersRef: MutableRefObject<
    Record<string, ReturnType<typeof setTimeout>>
  >;
  isInstantEditBusy?: () => boolean;
  hydrationPromiseRef: MutableRefObject<Promise<void>>;
  editorScopeDirtyRef: MutableRefObject<boolean>;
  readOnlyModeRef: MutableRefObject<boolean>;
  ramWritesDisabledRef?: MutableRefObject<boolean>;
  applyingRef: MutableRefObject<boolean>;
  massEditingRef: MutableRefObject<boolean>;
  restoringRef: MutableRefObject<boolean>;
  loadingEntityRef: MutableRefObject<boolean>;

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
  syncOpenEntityFromRamMutations: (mutations: FreezeRamMutation[]) => void;
  recordVaultEdits: (
    targetEntity: EntityResponse,
    edits: FreezeVaultEdit[],
    batchMeta?: { batchId: string; batchLabel: string }
  ) => Promise<void>;
  bumpCompareCache: () => void;
  refreshStatus: () => Promise<StatusResponse | null>;
  refreshActiveSquadOrStaff: () => Promise<void>;
  pushToast: (
    title: string,
    detail?: string,
    tone?: ToastMsg["tone"]
  ) => string | void;
}

export interface UseFreezeEngineResult {
  // Core Freeze state & refs
  freezes: FreezeRule[];
  setFreezes: Dispatch<SetStateAction<FreezeRule[]>>;
  freezesRef: MutableRefObject<FreezeRule[]>;
  hydrateFreezes: (savedFreezes: FreezeRule[]) => void;
  replaceFreezes: (nextFreezes: FreezeRule[], persist?: boolean) => Promise<void>;

  // Auto-freeze & match-safety state
  freezeAutoEnabled: boolean;
  setFreezeAutoEnabled: Dispatch<SetStateAction<boolean>>;
  freezeIntervalSec: number;
  setFreezeIntervalSec: Dispatch<SetStateAction<number>>;
  inMatch: boolean;
  inMatchRef: MutableRefObject<boolean>;
  setInMatchSynced: (active: boolean) => void;
  effectiveInMatch: boolean;
  autoFreezePause: AutoFreezePauseState;

  // Enforcement progress state & guard ref
  enforcingFreezes: boolean;
  enforceProgress: FreezeEnforceProgress | null;
  enforcingRef: MutableRefObject<boolean>;

  // Derived save-scoped views
  activeFreezeCount: number;
  entityFreezeMap: Record<string, FreezeRule>;

  // Rule CRUD, editor sync, smart presets & enforcement handlers
  syncFreezeRulesForCommittedEdits: (
    targetEntity: EntityResponse,
    edits: FreezeCommittedEdit[]
  ) => Promise<void>;
  pauseFreezeRulesForRestoredRecords: (
    restoredRecords: VaultRecord[],
    saveGuid: number
  ) => Promise<number>;
  handleToggleFreezeField: (
    field: FieldItem,
    currentValue: string
  ) => Promise<void>;
  handleSetFreezeFields: (
    items: { field: FieldItem; value: string }[],
    freeze: boolean
  ) => Promise<void>;
  handleUpdateFreezeTarget: (
    ruleId: string,
    newValue: string,
    displayValue?: string
  ) => Promise<void>;
  handleToggleFreezeRule: (id: string) => Promise<void>;
  handleToggleFreezeAllowIncrease: (ruleId: string) => Promise<void>;
  handleDeleteFreezeRule: (id: string) => Promise<void>;
  /** Alias of `handleDeleteFreezeRule` for ergonomic wiring */
  handleRemoveFreezeRule: (id: string) => Promise<void>;
  handleClearFreezeRules: () => Promise<void>;
  handleApplySmartFreezePreset: (presetId: SmartFreezePresetId) => Promise<void>;
  handleEnforceFreezes: (
    silent?: boolean,
    filterEntity?: { kind: EntityKind; uid: number }
  ) => Promise<void>;
  /** Convenience manual enforce wrapper (`handleEnforceFreezes(false)`) */
  handleEnforceFreezeNow: () => Promise<void>;
}

function buildSyntheticRamEntityAndEdit(params: {
  openEntity: EntityResponse | null;
  refKey: string;
  uid: number;
  name: string;
  isPlayer: boolean;
  fieldGroup: string;
  fieldPath: string;
  fieldName: string;
  prevValue: string;
  newValue: string;
  displayValue?: string;
}): {
  entity: EntityResponse;
  edit: {
    field: FieldItem;
    updatedField: FieldItem;
    prevValue: string;
    newValue: string;
  };
} {
  const {
    openEntity,
    refKey,
    uid,
    name,
    isPlayer,
    fieldGroup,
    fieldPath,
    fieldName,
    prevValue,
    newValue,
    displayValue,
  } = params;
  const matchesOpen = Boolean(
    openEntity &&
      openEntity.kind === "person" &&
      ((uid > 0 && openEntity.uid === uid) ||
        (Boolean(refKey) && openEntity.refKey === refKey))
  );
  const liveField =
    matchesOpen && openEntity
      ? findMatchingLiveField(openEntity.fields, fieldPath, fieldName)
      : undefined;

  const baseField = liveField
    ? { ...liveField, value: prevValue }
    : enrichField({
        id: `ram_${uid}_${fieldPath}_${fieldName}`,
        group: fieldGroup,
        path: fieldPath,
        name: fieldName,
        kind: "number",
        value: prevValue,
        displayValue: prevValue,
        isReadOnly: false,
      });

  const updatedField = applyWrittenFieldState(baseField, newValue, displayValue);
  const entity: EntityResponse = {
    kind: "person",
    refKey,
    uid,
    name,
    isPlayer,
    fields: [updatedField],
  };

  return {
    entity,
    edit: {
      field: baseField,
      updatedField,
      prevValue,
      newValue: updatedField.value,
    },
  };
}

/**
 * Manages FM27 Studio's complete Freeze Engine: persisted freeze rules,
 * auto-keep interval & match/read-only safety pause, smart freeze presets,
 * EntityEditor committed-edit sync, Vault restore pause, and Hybrid RAM /
 * Native Bridge live enforcement.
 */
export function useFreezeEngine(
  deps: UseFreezeEngineDeps
): UseFreezeEngineResult {
  const depsRef = useRef<UseFreezeEngineDeps>(deps);
  depsRef.current = deps;

  const {
    status,
    entity,
    tab,
    currentSaveGuid,
    isConnected,
    isReady,
    readOnlyMode,
  } = deps;

  // Freeze rules & auto-keep state
  const [freezes, setFreezes] = useState<FreezeRule[]>([]);
  const lastNativeFallbackRunRef =
    useRef<NativeFreezeFallbackRunRecord | null>(null);
  const [freezeAutoEnabled, setFreezeAutoEnabled] = useState<boolean>(
    DEFAULT_SETTINGS.freezeAutoEnabled
  );
  const [freezeIntervalSec, setFreezeIntervalSec] = useState<number>(
    DEFAULT_SETTINGS.freezeIntervalSec
  );
  const [inMatch, setInMatch] = useState<boolean>(false);
  const [enforcingFreezes, setEnforcingFreezes] = useState<boolean>(false);
  const [enforceProgress, setEnforceProgress] =
    useState<FreezeEnforceProgress | null>(null);

  const freezesRef = useRef<FreezeRule[]>([]);
  const freezeAutoEnabledRef = useRef<boolean>(freezeAutoEnabled);
  const inMatchRef = useRef<boolean>(false);
  const enforcingRef = useRef<boolean>(false);

  freezesRef.current = freezes;
  freezeAutoEnabledRef.current = freezeAutoEnabled;

  const ensureAutoKeepEnabledOnFreeze = useCallback((): boolean => {
    if (freezeAutoEnabledRef.current) return false;
    freezeAutoEnabledRef.current = true;
    setFreezeAutoEnabled(true);
    return true;
  }, []);

  const setInMatchSynced = useCallback((active: boolean) => {
    inMatchRef.current = active;
    setInMatch(active);
  }, []);

  const hydrateFreezes = useCallback((savedFreezes: FreezeRule[]) => {
    freezesRef.current = savedFreezes;
    setFreezes(savedFreezes);
  }, []);

  const replaceFreezes = useCallback(
    async (nextFreezes: FreezeRule[], persist = true) => {
      freezesRef.current = nextFreezes;
      setFreezes(nextFreezes);
      if (persist) {
        await desktopApi.saveFreezes(nextFreezes).catch(() => {});
      }
    },
    []
  );

  // Fix [C4]: Keep enabled FreezeRules synced when user commits edits in EntityEditor
  const syncFreezeRulesForCommittedEdits = useCallback(
    async (targetEntity: EntityResponse, edits: FreezeCommittedEdit[]) => {
      if (edits.length === 0) return;
      const d = depsRef.current;
      await d.hydrationPromiseRef.current;

      const currentFreezes = freezesRef.current;
      if (currentFreezes.length === 0) return;

      const activeSaveGuid = d.getActiveSaveGuid();
      const currencySym = d.getActiveCurrencySymbol();
      const editByStable = new Map<string, FreezeCommittedEdit>();
      for (const e of edits) {
        editByStable.set(e.field.stableKey.toLowerCase(), e);
      }

      let changed = false;
      const syncedItems: Array<{ name: string; display: string }> = [];

      const nextFreezes = currentFreezes.map((rule) => {
        if (!rule.enabled) return rule;
        if (
          activeSaveGuid > 0
            ? rule.saveGuid !== activeSaveGuid
            : rule.saveGuid !== 0
        ) {
          return rule;
        }
        const sameEntity =
          rule.entityKind === targetEntity.kind &&
          ((targetEntity.uid > 0 && rule.entityUid === targetEntity.uid) ||
            (Boolean(targetEntity.refKey) &&
              Boolean(rule.entityRefKey) &&
              rule.entityRefKey === targetEntity.refKey));
        if (!sameEntity) return rule;

        const ruleStable = `${rule.fieldPath}::${rule.fieldName}`.toLowerCase();
        const matchedEdit = editByStable.get(ruleStable);
        if (!matchedEdit) return rule;

        const displayField = matchedEdit.updatedField ?? matchedEdit.field;
        if (
          normalizeComparableValue(displayField, rule.targetValue) ===
          normalizeComparableValue(displayField, matchedEdit.newValue)
        ) {
          return rule;
        }

        const nextDisplay = formatFieldDisplay(
          displayField,
          matchedEdit.newValue,
          currencySym
        );
        changed = true;
        syncedItems.push({ name: displayField.name, display: nextDisplay });
        return {
          ...rule,
          entityRefKey: targetEntity.refKey || rule.entityRefKey,
          entityName: targetEntity.name || rule.entityName,
          targetValue: matchedEdit.newValue,
          displayValue: nextDisplay,
        };
      });

      if (!changed) return;

      freezesRef.current = nextFreezes;
      setFreezes(nextFreezes);
      await desktopApi.saveFreezes(nextFreezes).catch(() => {});

      if (syncedItems.length === 1) {
        d.pushToast(
          `Đã cập nhật mốc đóng băng cho ${syncedItems[0].name} → ${syncedItems[0].display}`,
          targetEntity.name,
          "info"
        );
      } else if (syncedItems.length > 1) {
        d.pushToast(
          `Đã cập nhật mốc đóng băng cho ${syncedItems.length} chỉ số`,
          syncedItems
            .slice(0, 3)
            .map((s) => `${s.name} → ${s.display}`)
            .join(" · "),
          "info"
        );
      }
    },
    []
  );

  // Fix [C4]: Pause any enabled FreezeRule matching restored Vault fields so Auto-Freeze doesn't overwrite them
  const pauseFreezeRulesForRestoredRecords = useCallback(
    async (
      restoredRecords: VaultRecord[],
      saveGuid: number
    ): Promise<number> => {
      if (restoredRecords.length === 0) return 0;
      const d = depsRef.current;
      await d.hydrationPromiseRef.current;

      const restoredFreezeKeys = new Set<string>();
      for (const record of restoredRecords) {
        restoredFreezeKeys.add(
          `${record.entityKind}::${record.entityUid}::${record.fieldPath.toLowerCase()}::${record.fieldName.toLowerCase()}`
        );
      }
      let pausedFreezeCount = 0;
      const nextFreezes = freezesRef.current.map((rule) => {
        if (!rule.enabled) return rule;
        if (saveGuid > 0 ? rule.saveGuid !== saveGuid : rule.saveGuid !== 0) {
          return rule;
        }
        const rKey = `${rule.entityKind}::${rule.entityUid}::${rule.fieldPath.toLowerCase()}::${rule.fieldName.toLowerCase()}`;
        if (!restoredFreezeKeys.has(rKey)) return rule;
        pausedFreezeCount += 1;
        return { ...rule, enabled: false };
      });
      if (pausedFreezeCount > 0) {
        freezesRef.current = nextFreezes;
        setFreezes(nextFreezes);
        await desktopApi.saveFreezes(nextFreezes).catch(() => {});
        d.pushToast(
          `Đã tạm dừng ${pausedFreezeCount} quy tắc Đóng băng trùng khớp`,
          "Tránh Auto-Freeze tự ghi đè lại giá trị gốc vừa khôi phục.",
          "warning"
        );
      }
      return pausedFreezeCount;
    },
    []
  );

  // Fix [C4]: Manual sync pill callback for EntityEditor
  const handleUpdateFreezeTarget = useCallback(
    async (ruleId: string, newValue: string, displayValue?: string) => {
      const d = depsRef.current;
      await d.hydrationPromiseRef.current;
      const existing = freezesRef.current.find((r) => r.id === ruleId);
      if (!existing) return;

      const openEnt = d.entityRef.current;
      const liveField =
        openEnt &&
        openEnt.uid === existing.entityUid &&
        openEnt.kind === existing.entityKind
          ? findMatchingLiveField(
              openEnt.fields,
              existing.fieldPath,
              existing.fieldName
            )
          : undefined;

      let finalTarget = (newValue ?? "").trim();
      let finalDisplay = displayValue ?? finalTarget;
      if (liveField) {
        const sanitized = sanitizeOutgoingFieldValue(liveField, finalTarget);
        if (!sanitized.ok) {
          d.pushToast(
            `Không thể cập nhật mốc đóng băng "${existing.fieldName}"`,
            "Giá trị hiện tại trống hoặc không hợp lệ.",
            "warning"
          );
          return;
        }
        finalTarget = sanitized.value;
        finalDisplay =
          displayValue ??
          formatFieldDisplay(liveField, finalTarget, d.getActiveCurrencySymbol());
      } else if (!finalTarget) {
        return;
      }

      const nextFreezes = freezesRef.current.map((r) =>
        r.id === ruleId
          ? {
              ...r,
              targetValue: finalTarget,
              displayValue: finalDisplay,
              enabled: true,
            }
          : r
      );
      const autoTurnedOn = ensureAutoKeepEnabledOnFreeze();
      freezesRef.current = nextFreezes;
      setFreezes(nextFreezes);
      await desktopApi.saveFreezes(nextFreezes).catch(() => {});
      d.pushToast(
        `Đã cập nhật mốc đóng băng cho ${existing.fieldName} → ${finalDisplay}`,
        `${existing.entityName}${autoTurnedOn ? " · Đã tự bật Auto-Keep" : ""}`,
        "info"
      );
    },
    []
  );

  const handleToggleFreezeField = useCallback(
    async (field: FieldItem, currentValue: string) => {
      const d = depsRef.current;
      const currentEntity = d.entityRef.current;
      if (!currentEntity) return;

      await d.hydrationPromiseRef.current;

      const saveGuid = d.getActiveSaveGuid();
      const currencySym = d.getActiveCurrencySymbol();
      const category = getEntityCategory(currentEntity);

      // Fix [M4]: Strictly match saveGuid (only match 0 when saveGuid === 0)
      const isSameRule = (r: FreezeRule) =>
        r.saveGuid === saveGuid &&
        r.entityUid === currentEntity.uid &&
        r.entityKind === currentEntity.kind &&
        r.fieldPath === field.path &&
        r.fieldName === field.name;

      const existingRule = freezesRef.current.find(isSameRule);
      let next: FreezeRule[];

      if (existingRule && existingRule.enabled) {
        next = freezesRef.current.filter((r) => !isSameRule(r));
        d.pushToast(
          `Đã bỏ đóng băng: ${field.name}`,
          currentEntity.name,
          "info"
        );
      } else {
        const trimmedVal = (currentValue ?? "").trim();
        const sanitized = sanitizeOutgoingFieldValue(field, trimmedVal);
        if (!sanitized.ok) {
          d.pushToast(
            `Không thể đóng băng "${field.name}"`,
            "Giá trị hiện tại trống hoặc không hợp lệ.",
            "warning"
          );
          return;
        }
        const targetVal = sanitized.value;
        const displayVal = formatFieldDisplay(field, targetVal, currencySym);

        if (existingRule && !existingRule.enabled) {
          // Fix [M4]: Re-enable paused rule & update its targetValue instead of deleting it
          const autoTurnedOn = ensureAutoKeepEnabledOnFreeze();
          next = freezesRef.current.map((r) =>
            isSameRule(r)
              ? {
                  ...r,
                  entityRefKey: currentEntity.refKey || r.entityRefKey,
                  entityName: currentEntity.name || r.entityName,
                  targetValue: targetVal,
                  displayValue: displayVal,
                  enabled: true,
                }
              : r
          );
          d.pushToast(
            `Đã bật lại đóng băng: ${field.name}`,
            `Khóa ở mức ${displayVal} (${currentEntity.name})${
              autoTurnedOn ? " · Đã tự bật Auto-Keep" : ""
            }`,
            "success"
          );
        } else {
          const autoTurnedOn = ensureAutoKeepEnabledOnFreeze();
          const id = `${saveGuid}::${category}::${currentEntity.uid}::${field.path}::${field.name}`;
          const rule: FreezeRule = {
            id,
            saveGuid,
            entityCategory: category,
            entityKind: currentEntity.kind,
            entityUid: currentEntity.uid,
            entityRefKey: currentEntity.refKey,
            entityName: currentEntity.name,
            fieldPath: field.path,
            fieldName: field.name,
            fieldKind: field.kind,
            targetValue: targetVal,
            displayValue: displayVal,
            enabled: true,
            createdAt: new Date().toISOString(),
          };
          // Default to a growth floor: the stat may still rise, it only can't fall below this value.
          rule.allowIncreaseOnly = canAllowIncreaseOnlyRule(rule);
          next = [rule, ...freezesRef.current.filter((r) => r.id !== id)];
          d.pushToast(
            `Đã đóng băng: ${field.name}`,
            `${
              rule.allowIncreaseOnly
                ? `Chỉ chặn giảm dưới ${rule.displayValue}, vẫn cho phép tăng (${currentEntity.name})`
                : `Khóa ở mức ${rule.displayValue} (${currentEntity.name})`
            }${autoTurnedOn ? " · Đã tự bật Auto-Keep" : ""}`,
            "success"
          );
        }
      }

      freezesRef.current = next;
      setFreezes(next);
      await desktopApi.saveFreezes(next).catch(() => {});
    },
    []
  );

  /**
   * Freeze (or unfreeze) a whole group of fields of the current entity at once,
   * with a single toast and a single persist.
   */
  const handleSetFreezeFields = useCallback(
    async (items: { field: FieldItem; value: string }[], freeze: boolean) => {
      const d = depsRef.current;
      const currentEntity = d.entityRef.current;
      if (!currentEntity || items.length === 0) return;

      await d.hydrationPromiseRef.current;

      const saveGuid = d.getActiveSaveGuid();
      const currencySym = d.getActiveCurrencySymbol();
      const category = getEntityCategory(currentEntity);
      const matches = (r: FreezeRule, field: FieldItem) =>
        r.saveGuid === saveGuid &&
        r.entityUid === currentEntity.uid &&
        r.entityKind === currentEntity.kind &&
        r.fieldPath === field.path &&
        r.fieldName === field.name;

      let next = freezesRef.current;
      let changed = 0;

      if (!freeze) {
        next = next.filter((r) => {
          const hit = items.some(({ field }) => matches(r, field));
          if (hit) changed++;
          return !hit;
        });
      } else {
        const created: FreezeRule[] = [];
        for (const { field, value } of items) {
          const sanitized = sanitizeOutgoingFieldValue(field, (value ?? "").trim());
          if (!sanitized.ok) continue;
          const targetVal = sanitized.value;
          const displayVal = formatFieldDisplay(field, targetVal, currencySym);
          const existing = next.find((r) => matches(r, field));
          if (existing) {
            if (existing.enabled) continue;
            next = next.map((r) =>
              r === existing
                ? { ...r, targetValue: targetVal, displayValue: displayVal, enabled: true }
                : r
            );
            changed++;
            continue;
          }
          const id = `${saveGuid}::${category}::${currentEntity.uid}::${field.path}::${field.name}`;
          const rule: FreezeRule = {
            id,
            saveGuid,
            entityCategory: category,
            entityKind: currentEntity.kind,
            entityUid: currentEntity.uid,
            entityRefKey: currentEntity.refKey,
            entityName: currentEntity.name,
            fieldPath: field.path,
            fieldName: field.name,
            fieldKind: field.kind,
            targetValue: targetVal,
            displayValue: displayVal,
            enabled: true,
            createdAt: new Date().toISOString(),
          };
          rule.allowIncreaseOnly = canAllowIncreaseOnlyRule(rule);
          created.push(rule);
          changed++;
        }
        const createdIds = new Set(created.map((r) => r.id));
        next = [...created, ...next.filter((r) => !createdIds.has(r.id))];
      }

      if (changed === 0) return;
      const autoTurnedOn = freeze ? ensureAutoKeepEnabledOnFreeze() : false;
      freezesRef.current = next;
      setFreezes(next);
      await desktopApi.saveFreezes(next).catch(() => {});
      d.pushToast(
        freeze ? `Đã đóng băng ${changed} chỉ số` : `Đã bỏ đóng băng ${changed} chỉ số`,
        freeze
          ? `${currentEntity.name} — chặn giảm, vẫn cho phép tăng${
              autoTurnedOn ? " · Đã tự bật Auto-Keep" : ""
            }`
          : currentEntity.name,
        freeze ? "success" : "info"
      );
    },
    []
  );

  const handleToggleFreezeRule = useCallback(async (id: string) => {
    const d = depsRef.current;
    await d.hydrationPromiseRef.current;
    const prev = freezesRef.current.find((r) => r.id === id);
    const turningOn = Boolean(prev && !prev.enabled);
    const next = freezesRef.current.map((r) =>
      r.id === id ? { ...r, enabled: !r.enabled } : r
    );
    const autoTurnedOn = turningOn ? ensureAutoKeepEnabledOnFreeze() : false;
    freezesRef.current = next;
    setFreezes(next);
    await desktopApi.saveFreezes(next).catch(() => {});
    if (autoTurnedOn) {
      d.pushToast(
        "Đã tự bật Auto-Keep",
        "Hệ thống sẽ tự động kiểm tra và giữ nguyên các chỉ số đang đóng băng.",
        "info"
      );
    }
  }, [ensureAutoKeepEnabledOnFreeze]);

  const handleToggleFreezeAllowIncrease = useCallback(
    async (ruleId: string) => {
      const d = depsRef.current;
      await d.hydrationPromiseRef.current;
      const target = freezesRef.current.find((r) => r.id === ruleId);
      if (!target) return;
      const nextAllow = !target.allowIncreaseOnly;
      const next = freezesRef.current.map((r) =>
        r.id === ruleId ? { ...r, allowIncreaseOnly: nextAllow } : r
      );
      freezesRef.current = next;
      setFreezes(next);
      await desktopApi.saveFreezes(next).catch(() => {});
      d.pushToast(
        nextAllow
          ? `Bật "Chỉ chặn giảm": ${target.fieldName}`
          : `Khóa cố định tuyệt đối: ${target.fieldName}`,
        nextAllow
          ? `${target.entityName} — cho phép tăng tự nhiên và tự nâng sàn mới.`
          : `${target.entityName} — giữ cố định ở mức ${target.displayValue}.`,
        "info"
      );
    },
    []
  );

  const handleDeleteFreezeRule = useCallback(async (id: string) => {
    const d = depsRef.current;
    await d.hydrationPromiseRef.current;
    const next = freezesRef.current.filter((r) => r.id !== id);
    freezesRef.current = next;
    setFreezes(next);
    await desktopApi.saveFreezes(next).catch(() => {});
    d.pushToast("Đã xóa quy tắc đóng băng", undefined, "info");
  }, []);

  const handleClearFreezeRules = useCallback(async () => {
    const d = depsRef.current;
    await d.hydrationPromiseRef.current;
    const activeSaveGuid = d.getActiveSaveGuid();
    const prev = freezesRef.current;
    const next =
      activeSaveGuid > 0
        ? prev.filter((r) => r.saveGuid !== activeSaveGuid)
        : [];
    const removed = prev.length - next.length;
    if (removed === 0) return;
    freezesRef.current = next;
    setFreezes(next);
    await desktopApi.saveFreezes(next).catch(() => {});
    d.pushToast(
      `Đã xóa ${removed} quy tắc đóng băng`,
      activeSaveGuid > 0
        ? "Quy tắc của các file Save khác vẫn được giữ nguyên."
        : undefined,
      "info"
    );
  }, []);

  const handleApplySmartFreezePreset = useCallback(
    async (presetId: SmartFreezePresetId) => {
      const d = depsRef.current;
      if (!d.statusRef.current?.ready) {
        d.pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy nạp file save trong FM27 trước khi tạo Preset đóng băng.",
          "warning"
        );
        return;
      }
      await d.hydrationPromiseRef.current;
      const saveGuid = d.getActiveSaveGuid();
      const currencySym = d.getActiveCurrencySymbol();
      const nowIso = new Date().toISOString();
      const createdRules: FreezeRule[] = [];

      const ensureSquadList = async (): Promise<SquadPlayer[]> => {
        const current =
          d.firstTeamSquadRef.current.length > 0
            ? d.firstTeamSquadRef.current
            : d.squadRef.current;
        if (current.length > 0) return current;
        try {
          const loaded = await bridgeApi.getSquad();
          return Array.isArray(loaded) ? loaded : [];
        } catch {
          return [];
        }
      };

      if (presetId === "squad_fitness_100") {
        const list = await ensureSquadList();
        const validPlayers = list.filter((p) => p.uid > 0 && p.refKey);
        if (validPlayers.length === 0) {
          d.pushToast("Không tìm thấy cầu thủ trong đội hình", undefined, "warning");
          return;
        }
        const specs: Array<{
          path: string;
          name: string;
          target: string;
          display: string;
        }> = [
          { path: "fitness", name: "condition", target: "10000", display: "10,000" },
          { path: "fitness", name: "sharpness", target: "10000", display: "10,000" },
          { path: "fitness", name: "fatigue", target: "-300", display: "-300" },
          { path: "fitness", name: "morale", target: "20", display: "20" },
        ];
        for (const p of validPlayers) {
          for (const sp of specs) {
            createdRules.push({
              id: `${saveGuid}::player::${p.uid}::${sp.path}::${sp.name}`,
              saveGuid,
              entityCategory: "player",
              entityKind: "person",
              entityUid: p.uid,
              entityRefKey: p.refKey,
              entityName: p.name,
              fieldPath: sp.path,
              fieldName: sp.name,
              fieldKind: "number",
              targetValue: sp.target,
              displayValue: sp.display,
              enabled: true,
              allowIncreaseOnly: false,
              createdAt: nowIso,
            });
          }
        }
      } else if (presetId === "veterans_no_decline") {
        const list = await ensureSquadList();
        const veterans = list.filter(
          (p) => p.uid > 0 && p.refKey && (p.age ?? 0) >= 30
        );
        if (veterans.length === 0) {
          d.pushToast(
            "Không có lão tướng ≥30 tuổi trong đội hình hiện tại",
            "Preset này áp dụng cho các cầu thủ từ 30 tuổi trở lên.",
            "info"
          );
          return;
        }
        const attrSpecs = [
          { name: "pace", label: "Pace" },
          { name: "acceleration", label: "Acceleration" },
          { name: "stamina", label: "Stamina" },
          { name: "natural fitness", label: "Natural Fitness" },
          { name: "agility", label: "Agility" },
          { name: "player_ca", label: "CA" },
        ];
        const readValues = new Map<string, string>();
        if (bridgeHasRamDirectBatch()) {
          try {
            const readEdits: RamDirectBatchEdit[] = [];
            for (const p of veterans) {
              for (const sp of attrSpecs) {
                readEdits.push({
                  key: `${p.uid}::${sp.name}`,
                  refKey: p.refKey,
                  uid: p.uid,
                  sectionGroup: "PlayerAttributeSections",
                  path: "attributes",
                  name: sp.name,
                  value: "",
                  mode: "read",
                });
              }
            }
            const readRes = await bridgeApi.ramDirectBatch(readEdits);
            for (const r of readRes.results ?? []) {
              if (r.ok && r.value && /^\d+$/.test(r.value.trim())) {
                readValues.set(r.key, r.value.trim());
              }
            }
          } catch {
            // Fall back cleanly if RAM Turbo read isn't available yet
          }
        }
        for (const p of veterans) {
          for (const sp of attrSpecs) {
            const liveVal =
              readValues.get(`${p.uid}::${sp.name}`) ??
              (sp.name === "player_ca" && p.ca > 0 ? String(p.ca) : "");
            if (!liveVal) continue;
            createdRules.push({
              id: `${saveGuid}::player::${p.uid}::attributes::${sp.name}`,
              saveGuid,
              entityCategory: "player",
              entityKind: "person",
              entityUid: p.uid,
              entityRefKey: p.refKey,
              entityName: p.name,
              fieldPath: "attributes",
              fieldName: sp.name,
              fieldKind: "number",
              targetValue: liveVal,
              displayValue:
                sp.name === "player_ca" ? `${liveVal}/200` : `${liveVal}/20`,
              enabled: true,
              allowIncreaseOnly: true,
              createdAt: nowIso,
            });
          }
        }
      } else if (presetId === "squad_model_citizen") {
        const list = await ensureSquadList();
        const validPlayers = list.filter((p) => p.uid > 0 && p.refKey);
        if (validPlayers.length === 0) {
          d.pushToast("Không tìm thấy cầu thủ trong đội hình", undefined, "warning");
          return;
        }
        for (const p of validPlayers) {
          createdRules.push(
            {
              id: `${saveGuid}::player::${p.uid}::details::professionalism`,
              saveGuid,
              entityCategory: "player",
              entityKind: "person",
              entityUid: p.uid,
              entityRefKey: p.refKey,
              entityName: p.name,
              fieldPath: "details",
              fieldName: "professionalism",
              fieldKind: "number",
              targetValue: "18",
              displayValue: "18/20",
              enabled: true,
              allowIncreaseOnly: true,
              createdAt: nowIso,
            },
            {
              id: `${saveGuid}::player::${p.uid}::attributes::determination`,
              saveGuid,
              entityCategory: "player",
              entityKind: "person",
              entityUid: p.uid,
              entityRefKey: p.refKey,
              entityName: p.name,
              fieldPath: "attributes",
              fieldName: "determination",
              fieldKind: "number",
              targetValue: "17",
              displayValue: "17/20",
              enabled: true,
              allowIncreaseOnly: true,
              createdAt: nowIso,
            }
          );
        }
      } else if (presetId === "club_finances_lock") {
        try {
          const clubEnt = await bridgeApi.loadEntity({
            target: "club",
            sections: "details",
          });
          d.markBackgroundBridgeEntityLoad(clubEnt);
          const targets = clubEnt.fields.filter((f) => {
            if (f.isReadOnly) return false;
            const n = normalizeSearch(f.name);
            return (
              /\b(balance|so du|ngan quy|transfer budget|ngan sach chuyen nhuong|wage budget|quy luong|ngan sach luong)\b/i.test(
                n
              ) &&
              !/\b(remaining|con lai|spent|da chi|committed|percent|phan tram)\b/i.test(
                n
              )
            );
          });
          if (targets.length === 0) {
            d.pushToast(
              "Không tìm thấy trường Tài chính khả dụng trên CLB hiện tại",
              undefined,
              "warning"
            );
            return;
          }
          for (const f of targets.slice(0, 4)) {
            const val = (f.value ?? "").trim();
            if (!val) continue;
            createdRules.push({
              id: `${saveGuid}::club::${clubEnt.uid}::${f.path}::${f.name}`,
              saveGuid,
              entityCategory: "club",
              entityKind: "club",
              entityUid: clubEnt.uid,
              entityRefKey: clubEnt.refKey,
              entityName: clubEnt.name,
              fieldPath: f.path,
              fieldName: f.name,
              fieldKind: f.kind,
              targetValue: val,
              displayValue: formatFieldDisplay(f, val, currencySym),
              enabled: true,
              allowIncreaseOnly: true,
              createdAt: nowIso,
            });
          }
        } catch (err) {
          d.pushToast(
            "Không thể đọc ngân sách CLB hiện tại",
            err instanceof Error ? err.message : String(err),
            "error"
          );
          return;
        }
      }

      if (createdRules.length === 0) {
        d.pushToast("Không tạo được quy tắc đóng băng mới", undefined, "info");
        return;
      }

      const autoTurnedOn = ensureAutoKeepEnabledOnFreeze();
      const incomingIds = new Set(createdRules.map((r) => r.id));
      const next = [
        ...createdRules,
        ...freezesRef.current.filter((r) => !incomingIds.has(r.id)),
      ];
      freezesRef.current = next;
      setFreezes(next);
      await desktopApi.saveFreezes(next).catch(() => {});
      d.pushToast(
        `Đã thêm ${createdRules.length} quy tắc đóng băng thông minh`,
        autoTurnedOn
          ? "Đã tự động bật Auto-Keep để duy trì chỉ số liên tục."
          : "Auto-Keep sẽ tự động giữ nguyên các chỉ số này khi qua ngày trong FM27.",
        "success"
      );
    },
    []
  );

  const handleEnforceFreezes = useCallback(
    async (
      silent = false,
      filterEntity?: { kind: EntityKind; uid: number }
    ) => {
    const d = depsRef.current;
    if (!d.statusRef.current?.ready) {
      if (!silent) {
        d.pushToast(
          "Chưa kết nối FM27 / Chưa nạp Save",
          "Hãy mở game FM27 và nạp file save trước khi kiểm tra đóng băng.",
          "warning"
        );
      }
      return;
    }
    if (enforcingRef.current) {
      if (!silent) {
        d.pushToast(
          "Đang kiểm tra đóng băng",
          "Lượt Auto-Keep nền đang chạy — vui lòng chờ giây lát.",
          "info"
        );
      }
      return;
    }

    await d.hydrationPromiseRef.current;
    const startSaveGuid = d.getActiveSaveGuid();

    await d.runExclusiveBridgeJob(async () => {
      const live = depsRef.current;
      if (enforcingRef.current) {
      if (!silent) {
        d.pushToast(
          "Đang kiểm tra đóng băng",
          "Lượt Auto-Keep nền đang chạy — vui lòng chờ giây lát.",
          "info"
        );
      }
      return;
    }
      if (!live.statusRef.current?.ready) {
        if (!silent) {
          live.pushToast(
            "Chưa kết nối FM27 / Chưa nạp Save",
            "Mất kết nối FM27 Bridge trước khi kiểm tra đóng băng.",
            "warning"
          );
        }
        return;
      }
      if (startSaveGuid > 0 && live.getActiveSaveGuid() !== startSaveGuid) {
        if (!silent) {
          live.pushToast(
            "Đã chuyển file save",
            "Dừng tiến trình đóng băng hàng loạt để bảo vệ dữ liệu.",
            "warning"
          );
        }
        return;
      }

      // Collect any fields with unsaved local drafts on the open entity so silent Auto-Keep
      // skips ONLY those exact fields instead of stalling globally on unrelated edits.
      const dirtyOpenKeys = new Set<string>();
      const openEntAtStart = live.entityRef.current;
      if (silent && openEntAtStart && Object.keys(live.draftsRef.current).length > 0) {
        for (const f of openEntAtStart.fields) {
          const dv = live.draftsRef.current[f.id];
          if (dv !== undefined && dv !== f.value) {
            dirtyOpenKeys.add(
              `${openEntAtStart.kind}::${openEntAtStart.uid}::${f.path.toLowerCase()}::${f.name.toLowerCase()}`
            );
          }
        }
      }

      const enabledRules = freezesRef.current.filter((r) => {
        if (!r.enabled) return false;
        const saveMatches =
          startSaveGuid === 0 ? r.saveGuid === 0 : r.saveGuid === startSaveGuid;
        if (!saveMatches) return false;
        if (
          filterEntity &&
          (r.entityKind !== filterEntity.kind || r.entityUid !== filterEntity.uid)
        ) {
          return false;
        }
        if (dirtyOpenKeys.size > 0) {
          const rKey = `${r.entityKind}::${r.entityUid}::${r.fieldPath.toLowerCase()}::${r.fieldName.toLowerCase()}`;
          if (dirtyOpenKeys.has(rKey)) return false;
        }
        return true;
      });

      if (enabledRules.length === 0) {
        if (!silent) {
          live.pushToast(
            "Không có quy tắc đóng băng nào đang bật",
            "Hãy bấm biểu tượng bông tuyết ❄ trên chỉ số trong Trình sửa để khóa.",
            "info"
          );
        }
        return;
      }

      enforcingRef.current = true;
      setEnforcingFreezes(true);

      const enforcedTimestamps = new Map<string, string>();
      const raisedFloors = new Map<
        string,
        { targetValue: string; displayValue: string; enforcedAt: string }
      >();
      let driftedFixedCount = 0;
      let raisedFloorCount = 0;
      let verifiedRules = 0;
      let failedGroups = 0;
      let failedWrites = 0;
      let abortedSaveSwitch = false;

      // [v6.2.0] Direct RAM Multi-Person Batch fast path for person freeze rules
      const canUseRamBatch =
        !live.ramWritesDisabledRef?.current && bridgeHasRamDirectBatch();
      const ramCandidateRules: FreezeRule[] = [];
      const nativeFallbackRules: FreezeRule[] = [];
      for (const r of enabledRules) {
        if (canUseRamBatch && r.entityKind === "person") {
          ramCandidateRules.push(r);
        } else {
          nativeFallbackRules.push(r);
        }
      }

      let totalGroupCount = 0;

      try {
        if (ramCandidateRules.length > 0) {
          if (startSaveGuid > 0 && live.getActiveSaveGuid() !== startSaveGuid) {
            abortedSaveSwitch = true;
            if (!silent) {
              live.pushToast(
                "Đã chuyển file save",
                "Dừng tiến trình đóng băng hàng loạt để bảo vệ dữ liệu.",
                "warning"
              );
            }
          } else {
            setEnforceProgress({
              current: 1,
              total: Math.max(1, ramCandidateRules.length),
              label: `Xác minh trực tiếp trong game (${ramCandidateRules.length} quy tắc)...`,
            });

            const modeByRuleId = new Map<
              string,
              ReturnType<typeof resolveFreezeRamBatchMode>
            >();
            const supportsExact = bridgeHasRamEnforceExact();
            const ramEdits: RamDirectBatchEdit[] = ramCandidateRules.map((r) => {
              const isInverse = isInverseFreezeField(r);
              const mode = resolveFreezeRamBatchMode(r, isInverse, supportsExact);
              modeByRuleId.set(r.id, mode);
              const sectionGroup =
                r.entityCategory === "staff"
                  ? "StaffDetailsSections"
                  : r.entityCategory === "player"
                  ? "PlayerAttributeSections"
                  : "";
              return {
                key: r.id,
                refKey: r.entityRefKey || "",
                uid: r.entityUid || inferUidFromRefKey(r.entityRefKey),
                sectionGroup,
                path: r.fieldPath || "",
                name: r.fieldName || "",
                value: String(r.targetValue),
                mode,
                expectedPrev: "",
              };
            });

            try {
              const ramRes = await bridgeApi.ramDirectBatch(ramEdits);
              if (
                startSaveGuid > 0 &&
                live.getActiveSaveGuid() !== startSaveGuid
              ) {
                abortedSaveSwitch = true;
                if (!silent) {
                  live.pushToast(
                    "Đã chuyển file save",
                    "Dừng tiến trình đóng băng hàng loạt để bảo vệ dữ liệu.",
                    "warning"
                  );
                }
              } else {
                const ramNow = new Date().toISOString();
                const currencySym = live.getActiveCurrencySymbol();
                const postRamActiveIds = new Set(
                  freezesRef.current.filter((r) => r.enabled).map((r) => r.id)
                );
                const partition = partitionRamBatchResults(
                  ramCandidateRules,
                  (r) => r.id,
                  ramRes
                );

                const openMutations: FreezeRamMutation[] = [];
                const vaultBatchByEntity = new Map<
                  string,
                  {
                    entity: EntityResponse;
                    edits: Array<{
                      field: FieldItem;
                      updatedField: FieldItem;
                      prevValue: string;
                      newValue: string;
                    }>;
                  }
                >();

                for (const { item: rule, result } of partition.written) {
                  const finalVal =
                    result.value !== undefined && result.value !== ""
                      ? result.value
                      : String(rule.targetValue);
                  const prevVal =
                    result.previousValue !== undefined &&
                    result.previousValue !== ""
                      ? result.previousValue
                      : finalVal;
                  verifiedRules += 1;
                  if (postRamActiveIds.has(rule.id)) {
                    enforcedTimestamps.set(rule.id, ramNow);
                  }
                  // On older Bridges lacking enforce_exact, hard-lock "set" writes even when unchanged;
                  // skip counting no-op rewrites as drifted so Auto-Keep never spams false toasts.
                  if (prevVal.trim() === finalVal.trim()) {
                    continue;
                  }
                  driftedFixedCount += 1;
                  openMutations.push({
                    uid: rule.entityUid,
                    refKey: rule.entityRefKey,
                    fieldPath: rule.fieldPath,
                    fieldName: rule.fieldName,
                    value: finalVal,
                    displayValue: result.displayValue,
                  });

                  const sectionGroup =
                    rule.entityCategory === "staff"
                      ? "StaffDetailsSections"
                      : "PlayerAttributeSections";
                  const built = buildSyntheticRamEntityAndEdit({
                    openEntity: live.entityRef.current,
                    refKey: rule.entityRefKey,
                    uid: rule.entityUid,
                    name: rule.entityName,
                    isPlayer: rule.entityCategory !== "staff",
                    fieldGroup: sectionGroup,
                    fieldPath: rule.fieldPath,
                    fieldName: rule.fieldName,
                    prevValue: prevVal,
                    newValue: finalVal,
                    displayValue: result.displayValue,
                  });
                  const entKey = `${rule.entityCategory}::${rule.entityUid}`;
                  const bucket = vaultBatchByEntity.get(entKey);
                  if (!bucket) {
                    vaultBatchByEntity.set(entKey, {
                      entity: built.entity,
                      edits: [built.edit],
                    });
                  } else {
                    bucket.edits.push(built.edit);
                  }
                }

                for (const { item: rule, result } of partition.skipped) {
                  if (!postRamActiveIds.has(rule.id)) continue;
                  verifiedRules += 1;
                  enforcedTimestamps.set(rule.id, ramNow);

                  const liveValStr =
                    result.value !== undefined && result.value !== ""
                      ? result.value
                      : result.previousValue;

                  // Reconcile open EntityEditor whenever live RAM differs from its displayed value
                  // (prevents false drift alerts after growth floor-raises or stale UI state).
                  const openEntNow = live.entityRef.current;
                  if (
                    liveValStr !== undefined &&
                    liveValStr.trim() !== "" &&
                    openEntNow &&
                    openEntNow.kind === rule.entityKind &&
                    openEntNow.uid === rule.entityUid
                  ) {
                    const openField = findMatchingLiveField(
                      openEntNow.fields,
                      rule.fieldPath,
                      rule.fieldName
                    );
                    if (
                      openField &&
                      normalizeComparableValue(openField, openField.value) !==
                        normalizeComparableValue(openField, liveValStr)
                    ) {
                      openMutations.push({
                        uid: rule.entityUid,
                        refKey: rule.entityRefKey,
                        fieldPath: rule.fieldPath,
                        fieldName: rule.fieldName,
                        value: liveValStr,
                        displayValue: result.displayValue,
                      });
                    }
                  }

                  // Preserve allowIncreaseOnly growth-floor raising when live RAM > locked target
                  if (
                    modeByRuleId.get(rule.id) === "enforce_min" &&
                    !isInverseFreezeField(rule)
                  ) {
                    if (liveValStr !== undefined && liveValStr.trim() !== "") {
                      const liveNum = Number(liveValStr.trim());
                      const targetNum = Number(
                        String(rule.targetValue ?? "").trim()
                      );
                      if (
                        Number.isFinite(liveNum) &&
                        Number.isFinite(targetNum) &&
                        liveNum > targetNum
                      ) {
                        const synthField = enrichField({
                          id: rule.id,
                          group:
                            rule.entityCategory === "staff"
                              ? "StaffDetailsSections"
                              : "PlayerAttributeSections",
                          path: rule.fieldPath,
                          name: rule.fieldName,
                          kind: rule.fieldKind,
                          value: liveValStr,
                          displayValue: result.displayValue ?? liveValStr,
                          isReadOnly: false,
                        });
                        const nextDisplayVal =
                          result.displayValue ||
                          formatFieldDisplay(
                            synthField,
                            liveValStr,
                            currencySym
                          ) ||
                          liveValStr;
                        raisedFloors.set(rule.id, {
                          targetValue: liveValStr,
                          displayValue: nextDisplayVal,
                          enforcedAt: ramNow,
                        });
                        raisedFloorCount += 1;
                      }
                    }
                  }
                }

                for (const { item: rule } of partition.fallback) {
                  if (postRamActiveIds.has(rule.id)) {
                    nativeFallbackRules.push(rule);
                  }
                }

                for (const _rej of partition.rejected) {
                  failedWrites += 1;
                }

                for (const bucket of vaultBatchByEntity.values()) {
                  await live.recordVaultEdits(bucket.entity, bucket.edits);
                }

                if (openMutations.length > 0) {
                  live.syncOpenEntityFromRamMutations(openMutations);
                }
              }
            } catch (err) {
              if (isConnectionOrTimeoutError(err)) {
                failedGroups += 1;
              } else {
                nativeFallbackRules.push(...ramCandidateRules);
              }
            }
          }
        }

        const groups = new Map<
          string,
          {
            entityKind: EntityKind;
            entityUid: number;
            entityRefKey: string;
            entityName: string;
            rules: FreezeRule[];
          }
        >();

        const nativeSig = buildNativeFreezeSignature(
          startSaveGuid,
          live.statusRef.current?.gameDate,
          nativeFallbackRules
        );
        const shouldRunNativeFallback =
          !abortedSaveSwitch &&
          shouldRunSilentNativeFreezeFallback({
            silent,
            rulesCount: nativeFallbackRules.length,
            signature: nativeSig,
            lastRun: lastNativeFallbackRunRef.current,
            nowMs: Date.now(),
          });

        if (shouldRunNativeFallback) {
          for (const r of nativeFallbackRules) {
            const gKey = `${r.entityKind}::${r.entityUid}`;
            const existing = groups.get(gKey);
            if (!existing) {
              groups.set(gKey, {
                entityKind: r.entityKind,
                entityUid: r.entityUid,
                entityRefKey: r.entityRefKey,
                entityName: r.entityName,
                rules: [r],
              });
            } else {
              existing.rules.push(r);
              if (!existing.entityRefKey && r.entityRefKey) {
                existing.entityRefKey = r.entityRefKey;
              }
            }
          }
        }

        const groupList = Array.from(groups.values());
        totalGroupCount = groupList.length;

        for (let i = 0; i < groupList.length; i++) {
          // Fix [C6]: Abort loop immediately on save switch
          if (startSaveGuid > 0 && live.getActiveSaveGuid() !== startSaveGuid) {
            abortedSaveSwitch = true;
            if (!silent) {
              live.pushToast(
                "Đã chuyển file save",
                "Dừng tiến trình đóng băng hàng loạt để bảo vệ dữ liệu.",
                "warning"
              );
            }
            break;
          }

          const group = groupList[i];

          // Re-check live freezesRef before loading (skip rules paused/deleted mid-run)
          const preCheckActiveIds = new Set(
            freezesRef.current.filter((r) => r.enabled).map((r) => r.id)
          );
          const pendingRules = group.rules.filter((r) =>
            preCheckActiveIds.has(r.id)
          );
          if (pendingRules.length === 0) continue;

          setEnforceProgress({
            current: i + 1,
            total: groupList.length,
            label: group.entityName,
          });

          try {
            const params = live.resolveEntityLoadParams(
              group.entityKind,
              group.entityUid,
              group.entityRefKey
            );
            if (!params) {
              failedGroups += 1;
              continue;
            }

            // ALWAYS read live FM27 RAM (never skip fetch using stale React state!)
            // Use sections="all" so PlayerAttributeSections, ClubContractSections & pure-staff
            // StaffDetailsSections are all loaded cleanly during native fallback.
            // During silent Auto-Keep, skip 4.2s+5.2s unnamed retry storms so background checks
            // never hold runExclusiveBridgeJob or flood FM27 with consecutive IGE refreshes.
            const liveEntity = await bridgeApi.loadEntity({
              ...params,
              sections: "all",
              skipUnnamedRetry: silent,
            });
            live.markBackgroundBridgeEntityLoad(liveEntity);

            // Fix [C6]: Re-check saveGuid & verify UID after loadEntity
            if (
              startSaveGuid > 0 &&
              live.getActiveSaveGuid() !== startSaveGuid
            ) {
              abortedSaveSwitch = true;
              if (!silent) {
                live.pushToast(
                  "Đã chuyển file save",
                  "Dừng tiến trình đóng băng hàng loạt để bảo vệ dữ liệu.",
                  "warning"
                );
              }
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

            // Re-check freezesRef AGAIN after awaiting loadEntity
            const postLoadActiveMap = new Map(
              freezesRef.current
                .filter((r) => r.enabled)
                .map((r) => [r.id, r])
            );

            const toWrite: Array<{
              id: string;
              value: string;
              rule: FreezeRule;
              field: FieldItem;
            }> = [];

            const now = new Date().toISOString();
            for (const rule of pendingRules) {
              const liveRule = postLoadActiveMap.get(rule.id);
              if (!liveRule) continue;

              const liveField = findMatchingLiveField(
                liveEntity.fields,
                liveRule.fieldPath,
                liveRule.fieldName
              );
              if (!liveField || liveField.isReadOnly) continue;

              const liveVal = normalizeComparableValue(
                liveField,
                liveField.value
              );
              const targetVal = normalizeComparableValue(
                liveField,
                liveRule.targetValue
              );

              if (liveRule.allowIncreaseOnly) {
                const rawLiveStr = (liveField.value ?? "").trim();
                const rawTargetStr = (liveRule.targetValue ?? "").trim();
                const liveNum =
                  rawLiveStr !== "" ? Number(rawLiveStr) : Number.NaN;
                const targetNum =
                  rawTargetStr !== "" ? Number(rawTargetStr) : Number.NaN;
                const fieldSem =
                  liveField.semanticType ??
                  (liveRule as FreezeRule & { fieldSemanticType?: string })
                    .fieldSemanticType;
                // Fix [HIGH-6]: Never raise growth floor on inverse (lower-is-better) stats or negative dynamic PA (-10/-9/...)
                const canRaiseGrowthFloor =
                  !isInverseFreezeField(liveRule, liveField) &&
                  !(fieldSem === "ability200" && targetNum < 0);

                if (
                  canRaiseGrowthFloor &&
                  Number.isFinite(liveNum) &&
                  Number.isFinite(targetNum)
                ) {
                  if (liveNum > targetNum) {
                    const nextTargetVal = String(liveField.value);
                    const nextDisplayVal =
                      liveField.displayValue ||
                      formatFieldDisplay(
                        liveField,
                        nextTargetVal,
                        live.getActiveCurrencySymbol()
                      ) ||
                      nextTargetVal;
                    raisedFloors.set(liveRule.id, {
                      targetValue: nextTargetVal,
                      displayValue: nextDisplayVal,
                      enforcedAt: now,
                    });
                    enforcedTimestamps.set(liveRule.id, now);
                    raisedFloorCount += 1;
                    verifiedRules += 1;
                    continue;
                  }
                  if (liveNum < targetNum) {
                    toWrite.push({
                      id: liveField.id,
                      value: liveRule.targetValue,
                      rule: liveRule,
                      field: liveField,
                    });
                    continue;
                  }
                  verifiedRules += 1;
                  enforcedTimestamps.set(liveRule.id, now);
                  continue;
                }
              }

              if (liveVal !== targetVal) {
                toWrite.push({
                  id: liveField.id,
                  value: liveRule.targetValue,
                  rule: liveRule,
                  field: liveField,
                });
              } else {
                verifiedRules += 1;
                enforcedTimestamps.set(liveRule.id, now);
              }
            }

            const updatedFieldMap = new Map<string, FieldItem>();
            const overwrittenStableKeys = new Set<string>();
            const enforcedVaultEdits: Array<{
              field: FieldItem;
              updatedField: FieldItem;
              prevValue: string;
              newValue: string;
            }> = [];

            if (toWrite.length > 0) {
              // Fix [C6]: Re-check saveGuid right before batchSetFields
              if (
                startSaveGuid > 0 &&
                live.getActiveSaveGuid() !== startSaveGuid
              ) {
                abortedSaveSwitch = true;
                if (!silent) {
                  live.pushToast(
                    "Đã chuyển file save",
                    "Dừng tiến trình đóng băng hàng loạt để bảo vệ dữ liệu.",
                    "warning"
                  );
                }
                break;
              }

              const res = await bridgeApi.batchSetFields(
                toWrite.map((w) => ({ id: w.id, value: w.value }))
              );
              const resById = new Map(res.results.map((r) => [r.id, r]));
              const ts = new Date().toISOString();

              for (const w of toWrite) {
                const r = resById.get(w.id);
                if (r?.ok) {
                  const finalVal =
                    r.value !== undefined && r.value !== "" ? r.value : w.value;
                  const updatedField = applyWrittenFieldState(
                    w.field,
                    finalVal,
                    r.displayValue
                  );
                  driftedFixedCount += 1;
                  verifiedRules += 1;
                  enforcedTimestamps.set(w.rule.id, ts);
                  updatedFieldMap.set(w.id, updatedField);
                  overwrittenStableKeys.add(w.field.stableKey);
                  enforcedVaultEdits.push({
                    field: w.field,
                    updatedField,
                    prevValue: w.field.value,
                    newValue: updatedField.value,
                  });
                } else {
                  failedWrites += 1;
                }
              }
            }

            // Fix [C4]: Sync Vault when Enforce writes values into RAM so Vault never lies about RAM state
            if (enforcedVaultEdits.length > 0) {
              await live.recordVaultEdits(liveEntity, enforcedVaultEdits);
            }

            // Sync open Editor cleanly (Fix [M6]: defer via editorScopeDirtyRef if instant edits active!)
            if (
              live.entityRef.current &&
              live.entityRef.current.uid === group.entityUid &&
              live.entityRef.current.kind === group.entityKind
            ) {
              if (
                Object.keys(live.instantTimersRef.current).length > 0 ||
                live.isInstantEditBusy?.()
              ) {
                live.editorScopeDirtyRef.current = true;
              } else {
                const nextFields = liveEntity.fields.map(
                  (f) => updatedFieldMap.get(f.id) ?? f
                );
                live.adoptFreshOpenEntity(
                  { ...liveEntity, fields: nextFields },
                  overwrittenStableKeys.size > 0
                    ? overwrittenStableKeys
                    : undefined
                );
              }
            }
          } catch {
            failedGroups += 1;
          }
        }

        if (shouldRunNativeFallback && !abortedSaveSwitch) {
          lastNativeFallbackRunRef.current = {
            sig: nativeSig,
            atMs: Date.now(),
            failed: failedGroups > 0,
          };
        }

        if (enforcedTimestamps.size > 0 || raisedFloors.size > 0) {
          const nextFreezes = freezesRef.current.map((r) => {
            const raised = raisedFloors.get(r.id);
            if (raised) {
              return {
                ...r,
                targetValue: raised.targetValue,
                displayValue: raised.displayValue,
                lastEnforcedAt: raised.enforcedAt,
              };
            }
            return enforcedTimestamps.has(r.id)
              ? { ...r, lastEnforcedAt: enforcedTimestamps.get(r.id)! }
              : r;
          });
          freezesRef.current = nextFreezes;
          setFreezes(nextFreezes);
          await desktopApi.saveFreezes(nextFreezes).catch(() => {});
        }

        if (driftedFixedCount > 0) {
          live.bumpCompareCache();
          void live.refreshStatus();
          void live.refreshActiveSquadOrStaff();
        }

        if (abortedSaveSwitch) {
          // Save switch warning toast already emitted
        } else if (driftedFixedCount > 0) {
          const raisedNote =
            raisedFloorCount > 0
              ? ` · Nâng sàn ${raisedFloorCount} chỉ số tăng tự nhiên`
              : "";
          if (failedGroups > 0 || failedWrites > 0) {
            live.pushToast(
              `Đã khóa lại ${driftedFixedCount} chỉ số bị trôi (có lỗi)`,
              `${
                failedGroups > 0
                  ? `${failedGroups} đối tượng lỗi kết nối`
                  : `${failedWrites} chỉ số ghi thất bại`
              } · Đã xác minh ${verifiedRules} quy tắc${raisedNote}.`,
              "warning"
            );
          } else {
            live.pushToast(
              `Đã khóa lại ${driftedFixedCount} chỉ số bị trôi`,
              `Đã xác minh ${verifiedRules} quy tắc trực tiếp từ game FM27${raisedNote}.`,
              "success"
            );
          }
        } else if (
          raisedFloorCount > 0 &&
          failedGroups === 0 &&
          failedWrites === 0
        ) {
          if (!silent) {
            live.pushToast(
              `Đã nâng sàn ${raisedFloorCount} chỉ số tăng tự nhiên`,
              `Giữ nguyên đà phát triển và xác minh ${verifiedRules} quy tắc từ game FM27.`,
              "success"
            );
          }
        } else if (failedGroups > 0 || failedWrites > 0) {
          if (!silent) {
            live.pushToast(
              "Kiểm tra đóng băng gặp lỗi",
              `Không thể xác minh ${
                failedGroups > 0
                  ? `${failedGroups}/${Math.max(failedGroups, totalGroupCount)} đối tượng`
                  : `${failedWrites} chỉ số`
              }${
                verifiedRules > 0
                  ? ` (đã xác minh ${verifiedRules} quy tắc khác)`
                  : ""
              }.`,
              verifiedRules > 0 ? "warning" : "error"
            );
          }
        } else if (!silent) {
          if (verifiedRules > 0) {
            live.pushToast(
              "Tất cả chỉ số đóng băng đều đang đúng giá trị",
              `Đã xác minh trực tiếp ${verifiedRules} quy tắc từ game FM27.`,
              "info"
            );
          } else {
            live.pushToast(
              "Không xác minh được quy tắc đóng băng nào",
              "Các chỉ số đã khóa hiện không tìm thấy hoặc ở trạng thái chỉ đọc.",
              "warning"
            );
          }
        }
      } finally {
        enforcingRef.current = false;
        setEnforcingFreezes(false);
        setEnforceProgress(null);
        if (live.editorScopeDirtyRef.current && live.entityRef.current) {
          await live.refreshOpenEntityIfDirty();
        }
      }
    });
  }, []);

  const handleEnforceFreezeNow = useCallback(async () => {
    await handleEnforceFreezes(false);
  }, [handleEnforceFreezes]);

  // Derived save-scoped counts & open-entity map
  const activeFreezeCount = useMemo(
    () =>
      freezes.filter(
        (r) =>
          r.enabled && (currentSaveGuid === 0 || r.saveGuid === currentSaveGuid)
      ).length,
    [freezes, currentSaveGuid]
  );

  const entityFreezeMap = useMemo(() => {
    const map: Record<string, FreezeRule> = {};
    if (!entity) return map;
    for (const r of freezes) {
      if (currentSaveGuid !== 0 && r.saveGuid !== currentSaveGuid) continue;
      if (r.entityUid === entity.uid && r.entityKind === entity.kind) {
        const key = `${r.fieldPath}::${r.fieldName}`;
        if (!(key in map)) {
          map[key] = r;
        }
      }
    }
    return map;
  }, [freezes, entity, currentSaveGuid]);

  // Refresh live match status when opening Freeze view with Auto-Freeze active
  useEffect(() => {
    if (tab !== "vault" || !freezeAutoEnabled || !isReady) return;
    let active = true;
    bridgeApi
      .getLiveMatch()
      .then((res) => {
        if (!active) return;
        const matchActive = Boolean(res?.ok && res?.inMatch);
        inMatchRef.current = matchActive;
        setInMatch(matchActive);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [tab, freezeAutoEnabled, isReady]);

  const effectiveInMatch = Boolean(status?.inMatch || inMatch);
  const autoFreezePause = useMemo<AutoFreezePauseState>(
    () =>
      shouldPauseAutoFreeze({
        readOnlyMode,
        inMatch: effectiveInMatch,
        circuitOpen: Boolean(status?.ramTurbo?.circuitOpen),
        connected: isConnected,
        saveReady: isReady,
      }),
    [
      readOnlyMode,
      effectiveInMatch,
      status?.ramTurbo?.circuitOpen,
      isConnected,
      isReady,
    ]
  );

  // Match-exit recovery: when Auto-Keep pauses because FM27 entered a live match,
  // poll /api/live-match periodically (and on gameDate tick) so Auto-Keep resumes automatically once the match ends!
  useEffect(() => {
    if (
      !freezeAutoEnabled ||
      activeFreezeCount === 0 ||
      !isReady ||
      readOnlyMode ||
      status?.ramTurbo?.circuitOpen ||
      !inMatch
    ) {
      return;
    }
    let cancelled = false;
    const probeMatchExit = () => {
      void bridgeApi
        .getLiveMatch()
        .then((res) => {
          if (cancelled || !res?.ok) return;
          if (!res.inMatch && inMatchRef.current) {
            inMatchRef.current = false;
            setInMatch(false);
          }
        })
        .catch(() => {});
    };
    const initial = setTimeout(probeMatchExit, 3000);
    const poll = setInterval(probeMatchExit, 10000);
    return () => {
      cancelled = true;
      clearTimeout(initial);
      clearInterval(poll);
    };
  }, [
    freezeAutoEnabled,
    activeFreezeCount,
    isReady,
    readOnlyMode,
    status?.ramTurbo?.circuitOpen,
    status?.gameDate,
    inMatch,
  ]);

  // Auto-Enforce Interval Timer (strictly skips when user is editing, busy, or safety-paused)
  useEffect(() => {
    if (
      !freezeAutoEnabled ||
      activeFreezeCount === 0 ||
      !isReady ||
      autoFreezePause.paused
    ) {
      return;
    }
    let cancelled = false;
    const ms = Math.max(5, freezeIntervalSec) * 1000;
    const isBlockedNow = (d: UseFreezeEngineDeps) =>
      cancelled ||
      !freezeAutoEnabledRef.current ||
      !d.statusRef.current?.ready ||
      d.readOnlyModeRef.current ||
      Boolean(d.statusRef.current?.ramTurbo?.circuitOpen) ||
      Boolean(d.statusRef.current?.inMatch) ||
      Boolean(d.statusRef.current?.autoSim?.running) ||
      inMatchRef.current ||
      enforcingRef.current ||
      d.applyingRef.current ||
      d.massEditingRef.current ||
      d.restoringRef.current ||
      d.loadingEntityRef.current ||
      Object.keys(d.instantTimersRef.current).length > 0 ||
      Boolean(d.isInstantEditBusy?.());

    const runSafeAutoCheck = () => {
      if (isBlockedNow(depsRef.current)) return;
      void (async () => {
        const liveMatch = await bridgeApi.getLiveMatch().catch(() => null);
        if (cancelled) return;
        if (liveMatch?.ok && liveMatch.inMatch) {
          inMatchRef.current = true;
          setInMatch(true);
          return;
        }
        if (liveMatch?.ok && !liveMatch.inMatch && inMatchRef.current) {
          inMatchRef.current = false;
          setInMatch(false);
        }
        // Re-check every guard after the async round-trip to avoid TOCTOU races with user edits
        if (isBlockedNow(depsRef.current)) return;
        void handleEnforceFreezes(true);
      })();
    };

    // Debounced verification on connect / Auto-Keep activation / in-game date advance.
    // Give initial startup & date-advance reads (squad, teams, staff, audit) clean priority first.
    const immediateTimer = setTimeout(runSafeAutoCheck, 3500);
    const timer = setInterval(runSafeAutoCheck, ms);
    return () => {
      cancelled = true;
      clearTimeout(immediateTimer);
      clearInterval(timer);
    };
  }, [
    freezeAutoEnabled,
    freezeIntervalSec,
    activeFreezeCount,
    isReady,
    autoFreezePause.paused,
    status?.gameDate,
    currentSaveGuid,
    handleEnforceFreezes,
  ]);

  return {
    freezes,
    setFreezes,
    freezesRef,
    hydrateFreezes,
    replaceFreezes,
    freezeAutoEnabled,
    setFreezeAutoEnabled,
    freezeIntervalSec,
    setFreezeIntervalSec,
    inMatch,
    inMatchRef,
    setInMatchSynced,
    effectiveInMatch,
    autoFreezePause,
    enforcingFreezes,
    enforceProgress,
    enforcingRef,
    activeFreezeCount,
    entityFreezeMap,
    syncFreezeRulesForCommittedEdits,
    pauseFreezeRulesForRestoredRecords,
    handleToggleFreezeField,
    handleSetFreezeFields,
    handleUpdateFreezeTarget,
    handleToggleFreezeRule,
    handleToggleFreezeAllowIncrease,
    handleDeleteFreezeRule,
    handleRemoveFreezeRule: handleDeleteFreezeRule,
    handleClearFreezeRules,
    handleApplySmartFreezePreset,
    handleEnforceFreezes,
    handleEnforceFreezeNow,
  };
}
