import {
  useCallback,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import { bridgeApi, desktopApi } from "../api";
import type {
  DevSnapshot,
  EntityResponse,
  FieldItem,
  PresetCategory,
  PresetItem,
  RamDirectBatchResponse,
  SquadPlayer,
  StatusResponse,
  ToastMsg,
} from "../types";
import {
  isBooleanField,
  isNumericFieldKind,
  parseAndClampNumericField,
  sanitizeOutgoingFieldValue,
} from "../utils/appHelpers";
import {
  captureEntitySnapshot,
  getPlayerDevSnapshots,
  upsertDevSnapshot,
} from "../utils/devTracker";
import {
  isPresetEligibleField,
  normalizeComparableValue,
} from "../utils/fieldMeta";
import {
  buildRamEditsFromSelectiveAttrs,
  deletePlayerTemplate,
  extractTemplateFromEntity,
  loadPlayerTemplates,
  upsertPlayerTemplate,
  type PlayerTemplate,
} from "../utils/playerTemplates";
import { matchPresetToFields, normalizePresetCategory } from "../utils/presets";
import {
  buildSquadSnapshotsFromRoster,
  mergeSquadSnapshots,
} from "../utils/squadGrowth";
import { normalizeBoolString, normalizeSearch } from "../utils/text";

// ---------------------------------------------------------------------------
// FM27 Presets, Player Templates & Development Snapshots Hook
// Presets CRUD/Import + PlayerTemplate Studio CRUD/Apply + Player & Squad DevSnapshots
// ---------------------------------------------------------------------------

export interface TemplateApplyTarget {
  uid: number;
  refKey: string;
  name?: string;
}

export interface TemplateApplyOutcome {
  ok: boolean;
  applied?: number;
  skipped?: number;
  fallbackNeeded?: number;
  elapsedMs?: number;
  error?: string;
  response?: RamDirectBatchResponse;
}

export interface UsePresetsAndTemplatesDeps {
  // Reactive values for derived current-entity snapshot view
  entity: EntityResponse | null;
  currentSaveGuid: number;

  // Live refs (zero stale closures)
  statusRef: MutableRefObject<StatusResponse | null>;
  entityRef: MutableRefObject<EntityResponse | null>;
  squadRef: MutableRefObject<SquadPlayer[]>;
  firstTeamSquadRef: MutableRefObject<SquadPlayer[]>;
  draftsRef: MutableRefObject<Record<string, string>>;
  instantModeRef: MutableRefObject<boolean>;
  instantBaseFieldRef: MutableRefObject<Record<string, FieldItem>>;
  readOnlyModeRef: MutableRefObject<boolean>;
  hydrationPromiseRef: MutableRefObject<Promise<void>>;

  // Shared App callbacks
  getActiveSaveGuid: () => number;
  handleBatchChangeFields: (
    changes: Array<{ field: FieldItem; value: string }>
  ) => void;
  pushToast: (
    title: string,
    detail?: string,
    tone?: ToastMsg["tone"]
  ) => string;
  dismissToast: (id: string) => void;
  runExclusiveBridgeJob?: <T>(job: () => Promise<T>) => Promise<T>;
  onAfterTemplateApplied?: (targets: TemplateApplyTarget[]) => void | Promise<void>;
}

export interface UsePresetsAndTemplatesResult {
  // Presets state & handlers
  presets: PresetItem[];
  setPresets: Dispatch<SetStateAction<PresetItem[]>>;
  hydratePresets: (savedPresets: PresetItem[]) => void;
  handleSavePreset: (name: string) => Promise<void>;
  handleApplyPreset: (preset: PresetItem) => void;
  handleDeletePreset: (id: string) => Promise<void>;
  handleImportPresets: (items: PresetItem[]) => Promise<void>;
  handleQuickActionsToast: (
    title: string,
    detail?: string,
    tone?: ToastMsg["tone"]
  ) => void;

  // Player Templates state, modal controls & CRUD/Apply handlers
  playerTemplates: PlayerTemplate[];
  refreshPlayerTemplates: () => PlayerTemplate[];
  templateModalOpen: boolean;
  setTemplateModalOpen: Dispatch<SetStateAction<boolean>>;
  templateInitial: PlayerTemplate | null;
  setTemplateInitial: Dispatch<SetStateAction<PlayerTemplate | null>>;
  handleOpenTemplateEditor: () => void;
  handleOpenTemplateFromEntity: (ent: EntityResponse) => void;
  handleCloseTemplateModal: () => void;
  handleSaveTemplate: (tpl: PlayerTemplate) => PlayerTemplate[];
  handleDeleteTemplate: (id: string) => PlayerTemplate[];
  handleApplyTemplate: (
    tpl: PlayerTemplate,
    targets?: TemplateApplyTarget[]
  ) => Promise<TemplateApplyOutcome>;

  // Development Snapshots state, refs, persistence & capture/delete/export handlers
  devSnapshots: DevSnapshot[];
  setDevSnapshots: Dispatch<SetStateAction<DevSnapshot[]>>;
  devSnapshotsRef: MutableRefObject<DevSnapshot[]>;
  currentEntityDevSnapshots: DevSnapshot[];
  hydrateDevSnapshots: (savedSnapshots: DevSnapshot[]) => void;
  persistDevSnapshots: (next: DevSnapshot[]) => Promise<void>;
  appendMergedDevSnapshots: (incoming: DevSnapshot[]) => Promise<DevSnapshot[]>;
  autoCapturePlayerSnapshotIfNeeded: (loaded: EntityResponse) => Promise<void>;
  handleCaptureDevSnapshot: (ent: EntityResponse) => Promise<void>;
  handleDeleteDevSnapshot: (snapshotId: string) => Promise<void>;
  handleExportDevSnapshots: (
    ent: EntityResponse,
    snapshots: DevSnapshot[]
  ) => Promise<void>;
  handleCaptureSquadSnapshotsNow: (
    overrideRoster?: SquadPlayer[],
    options?: { silent?: boolean }
  ) => Promise<number>;
}

/**
 * Manages FM27 Studio's Presets, Player Templates (localStorage + modal + RAM
 * apply), and Player / Squad Development Snapshots (including bulk roster
 * snapshot capture & safe merging with detailed EntityEditor attributes).
 */
export function usePresetsAndTemplates(
  deps: UsePresetsAndTemplatesDeps
): UsePresetsAndTemplatesResult {
  const depsRef = useRef<UsePresetsAndTemplatesDeps>(deps);
  depsRef.current = deps;

  const { entity, currentSaveGuid } = deps;

  // Presets state
  const [presets, setPresets] = useState<PresetItem[]>([]);
  const lastPresetImportToastRef = useRef<{
    id: string;
    savedCount: number;
    failedCount: number;
    ts: number;
  } | null>(null);

  // Player Templates state & modal controls
  const [playerTemplates, setPlayerTemplates] = useState<PlayerTemplate[]>(() =>
    loadPlayerTemplates()
  );
  const [templateModalOpen, setTemplateModalOpen] = useState<boolean>(false);
  const [templateInitial, setTemplateInitial] = useState<PlayerTemplate | null>(
    null
  );

  // Development Snapshots state & serialized disk write chain
  const [devSnapshots, setDevSnapshots] = useState<DevSnapshot[]>([]);
  const devSnapshotsRef = useRef<DevSnapshot[]>([]);
  const devSnapSaveChainRef = useRef<Promise<void>>(Promise.resolve());

  devSnapshotsRef.current = devSnapshots;

  // =========================================================================
  // Hydration helpers
  // =========================================================================

  const hydratePresets = useCallback((savedPresets: PresetItem[]) => {
    setPresets(savedPresets);
  }, []);

  const hydrateDevSnapshots = useCallback((savedSnapshots: DevSnapshot[]) => {
    devSnapshotsRef.current = savedSnapshots;
    setDevSnapshots(savedSnapshots);
  }, []);

  // =========================================================================
  // Presets (Fix [C1], [M7] & [L3])
  // =========================================================================

  const handleSavePreset = useCallback(async (name: string) => {
    const d = depsRef.current;
    const currentEntity = d.entityRef.current;
    if (!currentEntity) return;
    const trimmedName = name.trim();
    if (!trimmedName) return;

    const currentDrafts = d.draftsRef.current;
    const rawCategory =
      currentEntity.kind === "club"
        ? "Club"
        : currentEntity.kind === "competition"
        ? "Competition"
        : currentEntity.kind === "nation" ||
          currentEntity.kind === "national_team"
        ? "Nation"
        : currentEntity.isPlayer
        ? "Player"
        : "Staff";
    const category: PresetCategory = normalizePresetCategory(rawCategory);

    const entries: Array<{ path: string; name: string; value: string }> = [];

    // Fix [C1]: Strictly filter fields via isPresetEligibleField(f, category)
    currentEntity.fields.forEach((f) => {
      if (!isPresetEligibleField(f, category)) return;
      let val = currentDrafts[f.id] ?? f.value;
      if (isNumericFieldKind(f)) {
        const parsed = parseAndClampNumericField(f, val);
        if (parsed.ok) {
          val = parsed.value;
        } else {
          // In Instant Mode, if optimistic f.value is invalid ("", "-"), fall back to base field value
          const fallbackVal =
            d.instantBaseFieldRef.current[f.stableKey]?.value ?? f.value;
          const parsedFallback = parseAndClampNumericField(f, fallbackVal);
          if (!parsedFallback.ok) return;
          val = parsedFallback.value;
        }
      } else if (isBooleanField(f)) {
        val = normalizeBoolString(val);
      } else {
        val = (val ?? "").trim();
        if (!val) return;
      }
      entries.push({ path: f.path, name: f.name, value: String(val) });
    });

    if (entries.length === 0) {
      d.pushToast(
        "Không có chỉ số hợp lệ để lưu Preset",
        "Đối tượng hiện tại không có chỉ số cốt lõi nào phù hợp để xuất Preset.",
        "warning"
      );
      return;
    }

    const preset: PresetItem = {
      id: `pr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: trimmedName,
      category,
      description: `Lưu từ ${currentEntity.name}`,
      values: {},
      entries,
      builtIn: false,
      created_at: new Date().toISOString(),
    };

    try {
      const next = await desktopApi.savePreset(preset);
      setPresets(next);
      d.pushToast(
        `Đã lưu Preset "${preset.name}"`,
        `${entries.length} chỉ số · ${category}`,
        "success"
      );
    } catch (e) {
      d.pushToast(
        `Không thể lưu Preset "${preset.name}"`,
        e instanceof Error ? e.message : String(e),
        "error"
      );
    }
  }, []);

  const handleApplyPreset = useCallback((preset: PresetItem) => {
    const d = depsRef.current;
    const currentEntity = d.entityRef.current;
    if (!currentEntity) return;
    const matched = matchPresetToFields(preset, currentEntity.fields);
    if (matched.length === 0) {
      d.pushToast(
        `Preset "${preset.name}" không khớp chỉ số nào`,
        "Hãy kiểm tra loại hồ sơ (Cầu thủ / CLB / HLV) tương ứng.",
        "info"
      );
      return;
    }

    // Fix [M7]: Count actual diffing fields before showing success toast
    const currentDrafts = d.draftsRef.current;
    let diffCount = 0;
    for (const { field, value } of matched) {
      const sanitized = sanitizeOutgoingFieldValue(field, value);
      if (!sanitized.ok) continue;
      const currentEffective = d.instantModeRef.current
        ? d.instantBaseFieldRef.current[field.stableKey]?.value ?? field.value
        : currentDrafts[field.id] ?? field.value;
      if (
        normalizeComparableValue(field, sanitized.value) !==
        normalizeComparableValue(field, currentEffective)
      ) {
        diffCount += 1;
      }
    }

    if (diffCount === 0) {
      d.pushToast(
        `Preset "${preset.name}" không có thay đổi mới`,
        "Tất cả chỉ số khớp đều đã đạt giá trị mục tiêu.",
        "info"
      );
      return;
    }

    d.handleBatchChangeFields(matched);
    if (!d.instantModeRef.current) {
      d.pushToast(
        `Đã nạp Preset "${preset.name}"`,
        `Thay đổi ${diffCount}/${matched.length} chỉ số — bấm Áp dụng (Ctrl+S) để ghi vào FM27.`,
        "info"
      );
    }
  }, []);

  const handleDeletePreset = useCallback(async (id: string) => {
    const d = depsRef.current;
    try {
      const next = await desktopApi.deletePreset(id);
      setPresets(next);
      d.pushToast("Đã xóa Preset", undefined, "info");
    } catch (e) {
      d.pushToast(
        "Không thể xóa Preset",
        e instanceof Error ? e.message : String(e),
        "error"
      );
    }
  }, []);

  const handleImportPresets = useCallback(async (items: PresetItem[]) => {
    if (items.length === 0) return;
    const d = depsRef.current;
    let savedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    let latestList: PresetItem[] | null = null;
    let lastErr = "";

    for (const rawItem of items) {
      const name = (rawItem.name ?? "").trim();
      if (!name) {
        skippedCount += 1;
        continue;
      }

      const category = normalizePresetCategory(rawItem.category);
      const cleanEntries = Array.isArray(rawItem.entries)
        ? rawItem.entries
            .filter(
              (e) =>
                e &&
                typeof e.name === "string" &&
                e.name.trim() !== "" &&
                e.value !== undefined &&
                e.value !== null &&
                String(e.value).trim() !== ""
            )
            .map((e) => ({
              ...(e.path ? { path: String(e.path).trim() } : {}),
              name: e.name.trim(),
              value: String(e.value).trim(),
            }))
        : [];

      const cleanValues: Record<string, string | number | boolean> = {};
      if (
        cleanEntries.length === 0 &&
        rawItem.values &&
        typeof rawItem.values === "object"
      ) {
        for (const [k, v] of Object.entries(rawItem.values)) {
          if (
            k.trim() !== "" &&
            v !== undefined &&
            v !== null &&
            String(v).trim() !== ""
          ) {
            cleanValues[k.trim()] = v;
          }
        }
      }

      if (cleanEntries.length === 0 && Object.keys(cleanValues).length === 0) {
        skippedCount += 1;
        continue;
      }

      const sanitizedPreset: PresetItem = {
        id:
          rawItem.id && rawItem.id.trim()
            ? rawItem.id.trim()
            : `pr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name,
        category,
        description: (rawItem.description ?? "").trim() || `Nhập từ tệp JSON`,
        values: cleanValues,
        ...(cleanEntries.length > 0 ? { entries: cleanEntries } : {}),
        builtIn: false,
        created_at: rawItem.created_at || new Date().toISOString(),
      };

      try {
        // Fix [M7]: Update UI state per saved item so partial failure never desyncs state
        latestList = await desktopApi.savePreset(sanitizedPreset);
        setPresets(latestList);
        savedCount += 1;
      } catch (e) {
        failedCount += 1;
        lastErr = e instanceof Error ? e.message : String(e);
      }
    }

    let toastId = "";
    if (savedCount > 0 && failedCount === 0 && skippedCount === 0) {
      toastId = d.pushToast(
        `Đã nhập ${savedCount} Preset thành công`,
        latestList ? `Hiện có ${latestList.length} Preset cá nhân.` : undefined,
        "success"
      );
    } else if (savedCount > 0) {
      const notes: string[] = [];
      if (skippedCount > 0) notes.push(`bỏ qua ${skippedCount} mục rỗng`);
      if (failedCount > 0) notes.push(`${failedCount} lỗi lưu (${lastErr})`);
      toastId = d.pushToast(
        `Đã nhập ${savedCount}/${items.length} Preset`,
        notes.join(" · "),
        "warning"
      );
    } else {
      toastId = d.pushToast(
        "Không thể nhập Preset",
        lastErr || "Không có Preset hợp lệ (thiếu tên hoặc giá trị rỗng).",
        "error"
      );
    }
    lastPresetImportToastRef.current = {
      id: toastId,
      savedCount,
      failedCount,
      ts: Date.now(),
    };
  }, []);

  // Fix [L3]: Merge QuickActionsView's post-import skipped summary into the single import toast
  const handleQuickActionsToast = useCallback(
    (title: string, detail?: string, tone?: ToastMsg["tone"]) => {
      const d = depsRef.current;
      const last = lastPresetImportToastRef.current;
      if (
        last &&
        Date.now() - last.ts < 800 &&
        tone === "warning" &&
        title.startsWith("Đã xử lý ") &&
        title.includes("Preset")
      ) {
        lastPresetImportToastRef.current = null;
        if (last.savedCount === 0) {
          return;
        }
        d.dismissToast(last.id);
        d.pushToast(
          `Đã nhập ${last.savedCount} Preset${
            last.failedCount > 0 ? ` (${last.failedCount} lỗi)` : ""
          }`,
          detail,
          "warning"
        );
        return;
      }
      d.pushToast(title, detail, tone);
    },
    []
  );

  // =========================================================================
  // Player Templates (CRUD + Modal Controls + Direct RAM Apply)
  // =========================================================================

  const refreshPlayerTemplates = useCallback((): PlayerTemplate[] => {
    const list = loadPlayerTemplates();
    setPlayerTemplates(list);
    return list;
  }, []);

  const handleOpenTemplateEditor = useCallback(() => {
    setTemplateInitial(null);
    setTemplateModalOpen(true);
  }, []);

  const handleOpenTemplateFromEntity = useCallback((ent: EntityResponse) => {
    setTemplateInitial(extractTemplateFromEntity(ent));
    setTemplateModalOpen(true);
  }, []);

  const handleCloseTemplateModal = useCallback(() => {
    setTemplateModalOpen(false);
    setTemplateInitial(null);
  }, []);

  const handleSaveTemplate = useCallback(
    (tpl: PlayerTemplate): PlayerTemplate[] => {
      const next = upsertPlayerTemplate(tpl);
      setPlayerTemplates(next);
      setTemplateModalOpen(false);
      setTemplateInitial(null);
      depsRef.current.pushToast(
        "Đã lưu Mẫu cầu thủ",
        `"${tpl.name}" đã sẵn sàng trong Bulk Edit Studio`,
        "success"
      );
      return next;
    },
    []
  );

  const handleDeleteTemplate = useCallback((id: string): PlayerTemplate[] => {
    const next = deletePlayerTemplate(id);
    setPlayerTemplates(next);
    depsRef.current.pushToast("Đã xóa Mẫu cầu thủ", undefined, "info");
    return next;
  }, []);

  const handleApplyTemplate = useCallback(
    async (
      tpl: PlayerTemplate,
      targets?: TemplateApplyTarget[]
    ): Promise<TemplateApplyOutcome> => {
      const d = depsRef.current;
      if (d.readOnlyModeRef.current) {
        const err = "Chế độ Chỉ Đọc đang bật";
        d.pushToast(
          err,
          "Tắt khóa Chỉ Đọc trước khi áp dụng Mẫu cầu thủ.",
          "error"
        );
        return { ok: false, error: err };
      }

      if (!d.statusRef.current?.ready) {
        const err = "Chưa kết nối FM27 / Chưa nạp Save";
        d.pushToast(
          err,
          "Hãy mở game FM27 và nạp file save trước khi áp dụng Mẫu cầu thủ.",
          "warning"
        );
        return { ok: false, error: err };
      }

      const openEnt = d.entityRef.current;
      const resolvedTargets: TemplateApplyTarget[] =
        Array.isArray(targets) && targets.length > 0
          ? targets
          : openEnt && openEnt.kind === "person" && openEnt.isPlayer
          ? [
              {
                uid: openEnt.uid,
                refKey: openEnt.refKey,
                name: openEnt.name,
              },
            ]
          : [];

      if (resolvedTargets.length === 0) {
        const err = "Chưa có cầu thủ mục tiêu để áp dụng Mẫu.";
        d.pushToast("Không thể áp dụng Mẫu cầu thủ", err, "warning");
        return { ok: false, error: err };
      }

      const ramEdits = buildRamEditsFromSelectiveAttrs(
        resolvedTargets,
        tpl.attributes,
        {
          ca: tpl.ca,
          pa: tpl.pa,
          syncCaToRca: tpl.syncCaToRca,
          positions: tpl.positions,
          isGoalkeeper: tpl.isGoalkeeper,
        }
      );

      if (ramEdits.length === 0) {
        const err = "Mẫu cầu thủ không có chỉ số khả dụng.";
        d.pushToast(`Không thể áp dụng "${tpl.name}"`, err, "warning");
        return { ok: false, error: err };
      }

      const execute = async (): Promise<TemplateApplyOutcome> => {
        try {
          const res = await bridgeApi.ramDirectBatch(ramEdits);
          const live = depsRef.current;
          if (res.ok) {
            live.pushToast(
              `⚡ Áp dụng mẫu "${tpl.name}" (${res.elapsedMs ?? 0}ms)`,
              `Đã ghi ${res.applied} chỉ số · Bỏ qua ${res.skipped} · Fallback ${res.fallbackNeeded}`,
              "success"
            );
            if (live.onAfterTemplateApplied) {
              await live.onAfterTemplateApplied(resolvedTargets);
            }
            return {
              ok: true,
              applied: res.applied,
              skipped: res.skipped,
              fallbackNeeded: res.fallbackNeeded,
              elapsedMs: res.elapsedMs,
              response: res,
            };
          }
          const errMsg = res.error || "Bridge từ chối ghi vào game";
          live.pushToast(`Không thể áp dụng: ${tpl.name}`, errMsg, "error");
          return { ok: false, error: errMsg, response: res };
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          depsRef.current.pushToast(
            `Không thể áp dụng: ${tpl.name}`,
            errMsg,
            "error"
          );
          return { ok: false, error: errMsg };
        }
      };

      return d.runExclusiveBridgeJob
        ? d.runExclusiveBridgeJob(execute)
        : execute();
    },
    []
  );

  // =========================================================================
  // v5.0+ Player & Squad Development Snapshots
  // =========================================================================

  const persistDevSnapshots = useCallback(async (next: DevSnapshot[]) => {
    devSnapshotsRef.current = next;
    setDevSnapshots(next);
    const chained = devSnapSaveChainRef.current
      .catch(() => {})
      .then(async () => {
        await desktopApi
          .saveDevSnapshots(devSnapshotsRef.current)
          .catch(() => {});
      });
    devSnapSaveChainRef.current = chained;
    await chained;
  }, []);

  const appendMergedDevSnapshots = useCallback(
    async (incoming: DevSnapshot[]): Promise<DevSnapshot[]> => {
      if (!Array.isArray(incoming) || incoming.length === 0) {
        return devSnapshotsRef.current;
      }
      await depsRef.current.hydrationPromiseRef.current;
      const merged = mergeSquadSnapshots(devSnapshotsRef.current, incoming);
      await persistDevSnapshots(merged);
      return merged;
    },
    [persistDevSnapshots]
  );

  const autoCapturePlayerSnapshotIfNeeded = useCallback(
    async (loaded: EntityResponse) => {
      if (loaded.kind !== "person" || !loaded.isPlayer) return;
      const d = depsRef.current;
      const saveGuid = d.getActiveSaveGuid();
      if (!saveGuid || saveGuid <= 0) return;

      const liveGameDate = d.statusRef.current?.gameDate?.trim() ?? "";
      if (!liveGameDate) return;

      const snap = captureEntitySnapshot(loaded, saveGuid, liveGameDate);
      if (!snap) return;

      await d.hydrationPromiseRef.current;
      if (depsRef.current.getActiveSaveGuid() !== saveGuid) return;

      const targetDate = (snap.gameDate ?? "").trim();
      const alreadyExists = devSnapshotsRef.current.some(
        (s) =>
          s.saveGuid === saveGuid &&
          s.uid === loaded.uid &&
          (s.gameDate ?? "").trim() === targetDate
      );
      if (alreadyExists) return;

      const next = upsertDevSnapshot(devSnapshotsRef.current, snap);
      await persistDevSnapshots(next);
    },
    [persistDevSnapshots]
  );

  const handleCaptureDevSnapshot = useCallback(
    async (ent: EntityResponse) => {
      const d = depsRef.current;
      await d.hydrationPromiseRef.current;
      const saveGuid = d.getActiveSaveGuid();
      if (!saveGuid || saveGuid <= 0) {
        d.pushToast(
          "Chưa nhận diện được file save để lưu mốc tăng trưởng.",
          "Hãy kết nối FM27 và nạp file save trước khi chụp mốc.",
          "warning"
        );
        return;
      }
      const snap = captureEntitySnapshot(
        ent,
        saveGuid,
        d.statusRef.current?.gameDate
      );
      if (!snap) {
        d.pushToast(
          "Không thể chụp mốc tăng trưởng",
          "Chỉ hỗ trợ chụp mốc phát triển cho cầu thủ.",
          "warning"
        );
        return;
      }
      const next = upsertDevSnapshot(devSnapshotsRef.current, snap);
      await persistDevSnapshots(next);
      d.pushToast(
        "Đã chụp mốc tăng trưởng",
        `${ent.name} · ${snap.gameDate} (CA ${snap.ca} / PA ${snap.pa})`,
        "success"
      );
    },
    [persistDevSnapshots]
  );

  const handleCaptureSquadSnapshotsNow = useCallback(
    async (
      overrideRoster?: SquadPlayer[],
      options?: { silent?: boolean }
    ): Promise<number> => {
      const d = depsRef.current;
      await d.hydrationPromiseRef.current;

      const saveGuid = d.getActiveSaveGuid();
      if (!saveGuid || saveGuid <= 0) {
        if (!options?.silent) {
          d.pushToast(
            "Chưa nhận diện được file save để lưu mốc tăng trưởng.",
            "Hãy kết nối FM27 và nạp file save trước khi chụp mốc toàn đội.",
            "warning"
          );
        }
        return 0;
      }

      let roster: SquadPlayer[] =
        Array.isArray(overrideRoster) && overrideRoster.length > 0
          ? overrideRoster
          : d.firstTeamSquadRef.current.length > 0
          ? d.firstTeamSquadRef.current
          : d.squadRef.current;

      if (roster.length === 0 && d.statusRef.current?.ready) {
        try {
          const fetched = await bridgeApi.getSquad();
          if (Array.isArray(fetched) && fetched.length > 0) {
            roster = fetched;
          }
        } catch {
          // Gracefully handle unavailable Bridge squad endpoint
        }
      }

      if (depsRef.current.getActiveSaveGuid() !== saveGuid) {
        return 0;
      }

      if (roster.length === 0) {
        if (!options?.silent) {
          d.pushToast(
            "Không có cầu thủ trong đội hình để chụp mốc",
            "Hãy làm mới đội hình hoặc kiểm tra kết nối FM27 Bridge.",
            "warning"
          );
        }
        return 0;
      }

      const gameDate =
        depsRef.current.statusRef.current?.gameDate?.trim() ||
        new Date().toISOString().slice(0, 10);

      const incoming = buildSquadSnapshotsFromRoster(
        roster,
        saveGuid,
        gameDate,
        new Date().toISOString(),
        devSnapshotsRef.current
      );

      if (incoming.length === 0) {
        if (!options?.silent) {
          d.pushToast(
            "Không có cầu thủ hợp lệ để chụp mốc tăng trưởng",
            undefined,
            "warning"
          );
        }
        return 0;
      }

      const merged = mergeSquadSnapshots(devSnapshotsRef.current, incoming);
      await persistDevSnapshots(merged);

      if (!options?.silent) {
        const displayDate = incoming[0]?.gameDate || gameDate;
        d.pushToast(
          `Đã chụp mốc tăng trưởng toàn đội (${incoming.length} cầu thủ)`,
          `Ngày game: ${displayDate} · Giữ nguyên các mốc chỉ số chi tiết hiện có.`,
          "success"
        );
      }

      return incoming.length;
    },
    [persistDevSnapshots]
  );

  const handleDeleteDevSnapshot = useCallback(
    async (snapshotId: string) => {
      const d = depsRef.current;
      await d.hydrationPromiseRef.current;
      const prev = devSnapshotsRef.current;
      const next = prev.filter((s) => s.id !== snapshotId);
      if (next.length === prev.length) return;
      await persistDevSnapshots(next);
      d.pushToast("Đã xóa mốc tăng trưởng", undefined, "info");
    },
    [persistDevSnapshots]
  );

  const handleExportDevSnapshots = useCallback(
    async (ent: EntityResponse, snapshots: DevSnapshot[]) => {
      if (!snapshots || snapshots.length === 0) return;
      const d = depsRef.current;
      const saveGuid = d.getActiveSaveGuid();
      const slug =
        normalizeSearch(ent.name || "player")
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "") || "player";
      const filename = `fm27-growth-${slug}-${ent.uid}.json`;
      const payload = JSON.stringify(
        {
          player: ent.name,
          uid: ent.uid,
          saveGuid,
          exportedAt: new Date().toISOString(),
          snapshots,
        },
        null,
        2
      );
      try {
        const res = await desktopApi.exportJsonFile(filename, payload);
        d.pushToast(
          "Đã xuất lịch sử tăng trưởng",
          res.path ? res.path : `${filename} (${snapshots.length} mốc)`,
          "success"
        );
      } catch (e) {
        d.pushToast(
          "Xuất lịch sử tăng trưởng thất bại",
          e instanceof Error ? e.message : String(e),
          "error"
        );
      }
    },
    []
  );

  const currentEntityDevSnapshots = useMemo(() => {
    if (!entity || entity.kind !== "person" || !entity.isPlayer) return [];
    return getPlayerDevSnapshots(devSnapshots, currentSaveGuid, entity.uid);
  }, [devSnapshots, currentSaveGuid, entity]);

  return {
    presets,
    setPresets,
    hydratePresets,
    handleSavePreset,
    handleApplyPreset,
    handleDeletePreset,
    handleImportPresets,
    handleQuickActionsToast,
    playerTemplates,
    refreshPlayerTemplates,
    templateModalOpen,
    setTemplateModalOpen,
    templateInitial,
    setTemplateInitial,
    handleOpenTemplateEditor,
    handleOpenTemplateFromEntity,
    handleCloseTemplateModal,
    handleSaveTemplate,
    handleDeleteTemplate,
    handleApplyTemplate,
    devSnapshots,
    setDevSnapshots,
    devSnapshotsRef,
    currentEntityDevSnapshots,
    hydrateDevSnapshots,
    persistDevSnapshots,
    appendMergedDevSnapshots,
    autoCapturePlayerSnapshotIfNeeded,
    handleCaptureDevSnapshot,
    handleDeleteDevSnapshot,
    handleExportDevSnapshots,
    handleCaptureSquadSnapshotsNow,
  };
}
