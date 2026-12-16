import { describe, it, expect, vi } from "vitest";
import {
  ACCENT_THEMES,
  areDraftRecordsEqual,
  classifySquadLine,
  computePersistentCareerId,
  formatCareerSaveLabel,
  groupVaultBatchSnapshots,
  inferUidFromRefKey,
  isBridgeV1,
  isDestructiveAction,
  isInverseFreezeField,
  isSessionEvictedError,
  migrateLegacyCareerRecords,
  parseAndClampNumericField,
  SAFE_MAX_CLUB_MONEY,
  SAFE_MIN_CLUB_MONEY,
  shouldPauseAutoFreeze,
  summarizeConfirmProgress,
  validateSafeMoneyValue,
} from "../appHelpers";
import type {
  ActionLogEntry,
  DevSnapshot,
  FieldItem,
  FreezeRule,
  RamDirectBatchEdit,
  RamDirectBatchResponse,
  StatusResponse,
  VaultRecord,
} from "../../types";
import {
  bridgeApi,
  bridgeHasRamDirectBatch,
  bridgeHasRamEnforceExact,
  chunkBatchEdits,
  clearClientBridgeTelemetry,
  DEFAULT_SETTINGS,
  desktopApi,
  getActiveExpectedSaveGuid,
  getClientBridgeTelemetry,
  getClientReadOnlyMode,
  isSessionEvictedError as isApiSessionEvictedError,
  normalizeRamSectionGroupForMeta,
  partitionRamBatchResults,
  RAM_DIRECT_BATCH_CHUNK_SIZE,
  resolveBatchWaveSize,
  resolveFreezeRamBatchMode,
  sanitizeFieldMetaOptions,
  setActiveExpectedSaveGuid,
  setClientReadOnlyMode,
} from "../../api";
import {
  buildAnalyticsScopeKey,
  createAnalyticsCacheController,
} from "../../hooks/useAnalyticsCache";

function makeField(overrides: Partial<FieldItem>): FieldItem {
  return {
    id: "f_1",
    group: "Attributes",
    name: "Finishing",
    path: "Attributes / Technical",
    kind: "number",
    value: "15",
    displayValue: "15",
    stableKey: "Attributes / Technical::Finishing",
    isReadOnly: false,
    ...overrides,
  };
}

describe("appHelpers — extracted pure utilities", () => {
  it("infers numeric UIDs from refKeys cleanly and ignores non-numeric keys", () => {
    expect(inferUidFromRefKey("p_28108498")).toBe(28108498);
    expect(inferUidFromRefKey("c_680")).toBe(680);
    expect(inferUidFromRefKey("comp_11")).toBe(11);
    expect(inferUidFromRefKey("club_current")).toBe(0);
    expect(inferUidFromRefKey("")).toBe(0);
    expect(inferUidFromRefKey(undefined)).toBe(0);
  });

  it("classifies player positions into GK / DEF / MID / ATT buckets accurately", () => {
    expect(classifySquadLine("GK")).toBe("GK");
    expect(classifySquadLine("MC", true)).toBe("GK");
    expect(classifySquadLine("D (C)")).toBe("DEF");
    expect(classifySquadLine("D/WB (L)")).toBe("DEF");
    expect(classifySquadLine("DM, M (C)")).toBe("MID");
    expect(classifySquadLine("AM (RL), ST (C)")).toBe("MID");
    expect(classifySquadLine("ST (C)")).toBe("ATT");
  });

  it("parses and clamps numeric field values within min/max bounds", () => {
    const attrField = makeField({ min: 1, max: 20, semanticType: "attr20" });
    expect(parseAndClampNumericField(attrField, "25")).toEqual({ ok: true, value: "20" });
    expect(parseAndClampNumericField(attrField, "0")).toEqual({ ok: true, value: "1" });
    expect(parseAndClampNumericField(attrField, "16.4")).toEqual({ ok: true, value: "16" });

    // Negative PA skips 0 -> 1
    const paField = makeField({ min: -10, max: 200, semanticType: "ability200" });
    expect(parseAndClampNumericField(paField, "0")).toEqual({ ok: true, value: "1" });

    expect(parseAndClampNumericField(attrField, "not-a-number")).toEqual({ ok: false });
  });

  it("detects legacy Bridge v1 versions, session eviction errors, and inverse freeze fields", () => {
    expect(isBridgeV1("1.0.0")).toBe(true);
    expect(isBridgeV1("1.9.4")).toBe(true);
    expect(isBridgeV1(undefined)).toBe(true);
    expect(isBridgeV1("6.0.3")).toBe(false);

    expect(isSessionEvictedError("session_evicted")).toBe(true);
    expect(isSessionEvictedError(undefined, new Error("Session expired or evicted"))).toBe(true);
    expect(isSessionEvictedError("timeout")).toBe(false);

    expect(isInverseFreezeField({ fieldName: "Fatigue" })).toBe(true);
    expect(isInverseFreezeField({ fieldName: "Injury Proneness" })).toBe(true);
    expect(isInverseFreezeField({ fieldName: "Any", fieldSemanticType: "fatigue" })).toBe(true);
    expect(isInverseFreezeField({ fieldName: "Finishing" })).toBe(false);
  });

  it("compares draft records accurately and exposes all 4 accent themes", () => {
    expect(areDraftRecordsEqual({ a: "1", b: "2" }, { b: "2", a: "1" })).toBe(true);
    expect(areDraftRecordsEqual({ a: "1" }, { a: "2" })).toBe(false);
    expect(areDraftRecordsEqual({ a: "1" }, { a: "1", b: "2" })).toBe(false);
    expect(ACCENT_THEMES.map((t) => t.id)).toEqual([
      "emerald",
      "sapphire",
      "gold",
      "crimson",
    ]);
  });

  it("sanitizes empty Bridge enum options and chunks multi-write batches cleanly", () => {
    expect(
      sanitizeFieldMetaOptions([
        { value: "", label: "" },
        { value: "  ", label: "" },
      ])
    ).toEqual([]);

    expect(
      sanitizeFieldMetaOptions([
        { value: "0", label: "Tóc đen" },
        { value: "2", label: "Tóc nâu" },
        { value: "2", label: "Tóc nâu" },
        { value: "", label: "" },
        { value: "3", label: "" },
      ])
    ).toEqual([
      { value: "0", label: "Tóc đen" },
      { value: "2", label: "Tóc nâu" },
      { value: "3", label: "3" },
    ]);

    const items = Array.from({ length: 19 }, (_, i) => ({ id: `f_${i}`, value: "20" }));
    const waves = chunkBatchEdits(items, 8);
    expect(waves.map((w) => w.length)).toEqual([8, 8, 3]);
    expect(chunkBatchEdits([], 8)).toEqual([]);

    expect(resolveBatchWaveSize(new Set(["multi_write_refresh"]))).toBe(5);
    expect(resolveBatchWaveSize(new Set(["multi_write_refresh", "hybrid_ram_turbo"]))).toBe(50);
  });

  it("summarizes live confirm modal write progress, errors, and retry IDs accurately", () => {
    const ids = ["gk", "ball", "sp", "tac", "tec", "yng"];

    // Mid-run: 2 saved, 1 error, 1 currently writing, 2 pending
    const mid = summarizeConfirmProgress(ids, {
      gk: { status: "saved", detail: "20/20" },
      ball: { status: "saved", detail: "20/20" },
      sp: { status: "error", detail: "Timeout" },
      tac: { status: "writing" },
      tec: { status: "pending" },
      yng: { status: "pending" },
    });
    expect(mid).toEqual({
      total: 6,
      completed: 3,
      saved: 2,
      failed: 1,
      skipped: 0,
      pending: 2,
      writingId: "tac",
      failedIds: ["sp"],
      percent: 50,
    });

    // Completed with 1 skipped and 1 failed
    const donePartial = summarizeConfirmProgress(ids, {
      gk: { status: "saved" },
      ball: { status: "saved" },
      sp: { status: "error", detail: "Read-only" },
      tac: { status: "saved" },
      tec: { status: "skipped", detail: "Không đổi" },
      yng: { status: "saved" },
    });
    expect(donePartial.completed).toBe(6);
    expect(donePartial.percent).toBe(100);
    expect(donePartial.saved).toBe(4);
    expect(donePartial.failed).toBe(1);
    expect(donePartial.skipped).toBe(1);
    expect(donePartial.failedIds).toEqual(["sp"]);
    expect(donePartial.writingId).toBeNull();

    // Empty run
    expect(summarizeConfirmProgress([], {}).percent).toBe(0);
  });

  it("computes a stable language-independent persistent Career Save ID across FM27 restarts and autosaves", () => {
    const session1 = computePersistentCareerId({
      saveGuid: 9503428,
      manager: { name: "Nguyen Tung", uid: 2002087937, ca: 122, pa: 200 },
      gameStartDate: "Anh - 13/7/2026",
    });
    const session2AfterRestart = computePersistentCareerId({
      saveGuid: 1623020,
      manager: { name: "Nguyen Tung", uid: 2002087937, ca: 122, pa: 200 },
      gameStartDate: "Anh - 13/7/2026",
    });
    const session3EnglishUi = computePersistentCareerId({
      saveGuid: 863256,
      manager: { name: "Nguyen Tung", uid: 2002087937, ca: 130, pa: 200 },
      gameStartDate: "England - 13/7/2026",
    });
    const differentCareer = computePersistentCareerId({
      saveGuid: 1623020,
      manager: { name: "Other Boss", uid: 2002099999, ca: 100, pa: 200 },
      gameStartDate: "Anh - 13/7/2026",
    });

    expect(session1).toBeGreaterThanOrEqual(100_000_000);
    expect(session2AfterRestart).toBe(session1);
    expect(session3EnglishUi).toBe(session1);
    expect(differentCareer).not.toBe(session1);
    expect(
      formatCareerSaveLabel({
        manager: { name: "Nguyen Tung", uid: 2002087937, ca: 122, pa: 200 },
        gameStartDate: "Anh - 13/7/2026",
      })
    ).toBe("Nguyen Tung · 13/7/2026");
  });

  it("migrates legacy ephemeral saveGuids belonging to the active career while preserving unrelated saves", () => {
    const careerId = computePersistentCareerId({
      saveGuid: 1623020,
      manager: { name: "Nguyen Tung", uid: 2002087937, ca: 122, pa: 200 },
      gameStartDate: "Anh - 13/7/2026",
    });

    const vault: VaultRecord[] = [
      {
        id: "863256::club::680::Cơ sở vật chất::Tập luyện",
        saveGuid: 863256,
        entityCategory: "club",
        entityKind: "club",
        entityUid: 680,
        entityRefKey: "c_680_db_408",
        entityName: "Man Utd",
        fieldGroup: "Sections",
        fieldPath: "Cơ sở vật chất",
        fieldName: "Tập luyện",
        fieldKind: "number",
        originalValue: "19",
        originalDisplay: "19/20",
        currentValue: "20",
        currentDisplay: "20/20",
        editCount: 1,
        firstEditedAt: "2026-12-07T17:07:41.098Z",
        lastEditedAt: "2026-12-07T17:07:41.098Z",
        restored: false,
      },
      {
        id: "9503428::player::62246208::Năng lực::Tiềm năng",
        saveGuid: 9503428,
        entityCategory: "player",
        entityKind: "person",
        entityUid: 62246208,
        entityRefKey: "p_62246208_db_20097",
        entityName: "Benjamin Šeško",
        fieldGroup: "Sections",
        fieldPath: "Năng lực",
        fieldName: "Tiềm năng",
        fieldKind: "number",
        originalValue: "170",
        originalDisplay: "170/200",
        currentValue: "190",
        currentDisplay: "190/200",
        editCount: 1,
        firstEditedAt: "2026-12-07T14:54:32.198Z",
        lastEditedAt: "2026-12-07T14:54:32.198Z",
        restored: false,
      },
      {
        id: "863256::player::62246208::Năng lực::Tiềm năng",
        saveGuid: 863256,
        entityCategory: "player",
        entityKind: "person",
        entityUid: 62246208,
        entityRefKey: "p_62246208_db_20097",
        entityName: "Benjamin Šeško",
        fieldGroup: "Sections",
        fieldPath: "Năng lực",
        fieldName: "Tiềm năng",
        fieldKind: "number",
        originalValue: "190",
        originalDisplay: "190/200",
        currentValue: "200",
        currentDisplay: "200/200",
        editCount: 1,
        firstEditedAt: "2026-12-07T17:10:00.000Z",
        lastEditedAt: "2026-12-07T17:10:00.000Z",
        restored: false,
      },
      {
        id: "777777::club::1708::Cơ sở vật chất::Tập luyện",
        saveGuid: 777777,
        entityCategory: "club",
        entityKind: "club",
        entityUid: 1708,
        entityRefKey: "c_1708_db_1",
        entityName: "Barcelona (Other Career)",
        fieldGroup: "Sections",
        fieldPath: "Cơ sở vật chất",
        fieldName: "Tập luyện",
        fieldKind: "number",
        originalValue: "18",
        originalDisplay: "18/20",
        currentValue: "20",
        currentDisplay: "20/20",
        editCount: 1,
        firstEditedAt: "2026-12-06T10:00:00.000Z",
        lastEditedAt: "2026-12-06T10:00:00.000Z",
        restored: false,
      },
    ];
    const actionLog: ActionLogEntry[] = [
      {
        id: "act_1",
        saveGuid: 6868149,
        action: "PlayerRemoveAllInjuries",
        label: "Đã chữa chấn thương",
        target: "ref",
        entityName: "Benjamin Šeško",
        entityUid: 62246208,
        timestamp: "2026-12-08T00:44:05.085Z",
      },
    ];
    const freezes: FreezeRule[] = [];
    const devSnapshots: DevSnapshot[] = [
      {
        id: "snap_1",
        saveGuid: 863256,
        uid: 62246208,
        refKey: "p_62246208_db_20097",
        name: "Benjamin Šeško",
        gameDate: "2026-07-19",
        capturedAt: 1796662800000,
        ca: 156,
        pa: 200,
        attrs: {},
      },
    ];

    const res = migrateLegacyCareerRecords({
      careerId,
      managerUid: 2002087937,
      clubUid: 680,
      squadUids: [62246208, 43124203],
      vault,
      actionLog,
      freezes,
      devSnapshots,
    });

    expect(res.changed).toBe(true);
    expect(res.vaultChanged).toBe(true);
    expect(res.actionLogChanged).toBe(true);
    expect(res.devSnapshotsChanged).toBe(true);
    expect(res.migratedGuids.sort((a, b) => a - b)).toEqual([863256, 6868149, 9503428]);

    // Merged duplicate Šeško record preserves earliest original (170) & latest current (200)
    const sesko = res.vault.find((r) => r.entityUid === 62246208);
    expect(sesko?.saveGuid).toBe(careerId);
    expect(sesko?.originalValue).toBe("170");
    expect(sesko?.currentValue).toBe("200");
    expect(sesko?.editCount).toBe(2);

    // Man Utd migrated to careerId, while unrelated Barcelona save stays isolated!
    expect(res.vault.find((r) => r.entityUid === 680)?.saveGuid).toBe(careerId);
    expect(res.vault.find((r) => r.entityUid === 1708)?.saveGuid).toBe(777777);
    expect(res.actionLog[0].saveGuid).toBe(careerId);
    expect(res.devSnapshots[0].saveGuid).toBe(careerId);
  });

  it("selects RAM Direct Batch mode accurately for Freeze rules (set / enforce_min / enforce_max)", () => {
    expect(bridgeHasRamDirectBatch(new Set(["hybrid_ram_turbo"]))).toBe(false);
    expect(bridgeHasRamDirectBatch(new Set(["hybrid_ram_turbo", "ram_direct_batch"]))).toBe(true);

    // Strict freeze (allowIncreaseOnly false/omitted) always uses "set"
    expect(
      resolveFreezeRamBatchMode(
        { fieldName: "Finishing", targetValue: "18", allowIncreaseOnly: false },
        isInverseFreezeField({ fieldName: "Finishing" })
      )
    ).toBe("set");

    // Normal attribute with allowIncreaseOnly uses "enforce_min"
    expect(
      resolveFreezeRamBatchMode(
        { fieldName: "Passing", targetValue: "17", allowIncreaseOnly: true },
        isInverseFreezeField({ fieldName: "Passing" })
      )
    ).toBe("enforce_min");

    // Inverse attributes (Fatigue, Injury Proneness) with allowIncreaseOnly use "enforce_max"
    expect(
      resolveFreezeRamBatchMode(
        { fieldName: "Fatigue", targetValue: "0", allowIncreaseOnly: true },
        isInverseFreezeField({ fieldName: "Fatigue" })
      )
    ).toBe("enforce_max");
    expect(
      resolveFreezeRamBatchMode(
        { fieldName: "Khả năng chấn thương", targetValue: "3", allowIncreaseOnly: true },
        isInverseFreezeField({ fieldName: "Khả năng chấn thương" })
      )
    ).toBe("enforce_max");

    // Negative dynamic PA (-9) stays on strict "set" (or "enforce_exact" when Bridge supports it) rather than enforce_min
    expect(
      resolveFreezeRamBatchMode(
        { fieldName: "Potential Ability", targetValue: "-9", allowIncreaseOnly: true },
        isInverseFreezeField({ fieldName: "Potential Ability" })
      )
    ).toBe("set");

    // When Bridge advertises ram_enforce_exact, strict locks use enforce_exact to skip unchanged RAM writes
    expect(bridgeHasRamEnforceExact(new Set(["ram_direct_batch"]))).toBe(false);
    expect(bridgeHasRamEnforceExact(new Set(["ram_direct_batch", "ram_enforce_exact"]))).toBe(true);
    expect(
      resolveFreezeRamBatchMode(
        { fieldName: "Finishing", targetValue: "18", allowIncreaseOnly: false },
        false,
        true
      )
    ).toBe("enforce_exact");
    expect(
      resolveFreezeRamBatchMode(
        { fieldName: "Potential Ability", targetValue: "-9", allowIncreaseOnly: true },
        false,
        true
      )
    ).toBe("enforce_exact");
    // Fresh installs default Auto-Keep ON so freezing an attribute actively protects it
    expect(DEFAULT_SETTINGS.freezeAutoEnabled).toBe(true);
  });

  it("partitions RAM Direct Batch results into written, skipped, fallback, and write_rejected cleanly", () => {
    const items = [
      { id: "r_written", label: "Passing" },
      { id: "r_skipped", label: "Stamina" },
      { id: "r_fallback", label: "Contract Expiry" },
      { id: "r_rejected", label: "Human Manager Locked Field" },
      { id: "r_missing", label: "Omitted From Response" },
    ];

    const response: RamDirectBatchResponse = {
      ok: true,
      applied: 1,
      skipped: 1,
      fallbackNeeded: 1,
      total: 5,
      elapsedMs: 3,
      results: [
        {
          key: "r_written",
          ok: true,
          written: true,
          skipped: false,
          fallbackNeeded: false,
          previousValue: "16",
          value: "20",
          displayValue: "20",
          engine: "ram",
        },
        {
          key: "r_skipped",
          ok: true,
          written: false,
          skipped: true,
          fallbackNeeded: false,
          previousValue: "20",
          value: "20",
          displayValue: "20",
          engine: "ram",
        },
        {
          key: "r_fallback",
          ok: false,
          written: false,
          skipped: false,
          fallbackNeeded: true,
          code: "fallback_needed",
          error: "Non-RAM field",
        },
        {
          key: "r_rejected",
          ok: false,
          written: false,
          skipped: false,
          fallbackNeeded: false,
          code: "write_rejected",
          error: "FM27 locked-zero human manager field",
        },
      ],
    };

    const part = partitionRamBatchResults(items, (x) => x.id, response);
    expect(part.succeeded.map((x) => x.item.id)).toEqual(["r_written", "r_skipped"]);
    expect(part.written.map((x) => x.item.id)).toEqual(["r_written"]);
    expect(part.skipped.map((x) => x.item.id)).toEqual(["r_skipped"]);
    expect(part.fallback.map((x) => x.item.id)).toEqual(["r_fallback", "r_missing"]);
    expect(part.rejected.map((x) => x.item.id)).toEqual(["r_rejected"]);
    expect(part.rejected[0].result.code).toBe("write_rejected");
    expect(part.rejected[0].result.fallbackNeeded).toBe(false);
  });

  it("chunks >150 ramDirectBatch edits into waves and falls back gracefully on 404 / Unknown endpoint", async () => {
    const makeEdits = (count: number): RamDirectBatchEdit[] =>
      Array.from({ length: count }, (_, i) => ({
        key: `k_${i}`,
        refKey: `p_${1000 + i}`,
        uid: 1000 + i,
        sectionGroup: "PlayerAttributeSections",
        path: "Năng lực",
        name: "Tiềm năng",
        value: "190",
        mode: "enforce_min",
      }));

    // 1. Chunking 320 edits into 150 + 150 + 20 waves + preserving write_rejected
    const waveSizes: number[] = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? "{}")) as {
        edits: RamDirectBatchEdit[];
      };
      waveSizes.push(body.edits.length);
      const results = body.edits.map((e, idx) => {
        if (e.key === "k_2") {
          return {
            key: e.key,
            ok: false,
            written: false,
            skipped: false,
            fallbackNeeded: false,
            code: "write_rejected",
            error: "Locked zero",
          };
        }
        if (e.key === "k_3") {
          return {
            key: e.key,
            ok: false,
            written: false,
            skipped: false,
            fallbackNeeded: true,
            code: "fallback_needed",
            error: "Unsupported",
          };
        }
        const isSkipped = idx % 5 === 0;
        return {
          key: e.key,
          ok: true,
          written: !isSkipped,
          skipped: isSkipped,
          fallbackNeeded: false,
          previousValue: isSkipped ? "195" : "160",
          value: isSkipped ? "195" : "190",
          displayValue: isSkipped ? "195" : "190",
          engine: "ram",
        };
      });
      return {
        ok: true,
        status: 200,
        text: async () =>
          JSON.stringify({
            ok: true,
            applied: results.filter((r) => r.written).length,
            skipped: results.filter((r) => r.skipped).length,
            fallbackNeeded: results.filter((r) => r.fallbackNeeded).length,
            total: results.length,
            elapsedMs: 2,
            results,
          }),
      };
    });

    vi.stubGlobal("fetch", fetchMock);
    try {
      const edits320 = makeEdits(RAM_DIRECT_BATCH_CHUNK_SIZE * 2 + 20);
      const res = await bridgeApi.ramDirectBatch(edits320);
      expect(waveSizes).toEqual([150, 150, 20]);
      expect(res.total).toBe(320);
      expect(res.elapsedMs).toBe(6);
      expect(res.fallbackNeeded).toBe(1);
      expect(res.results.find((r) => r.key === "k_2")?.code).toBe("write_rejected");
      expect(res.results.find((r) => r.key === "k_2")?.fallbackNeeded).toBe(false);
      expect(res.results.find((r) => r.key === "k_3")?.fallbackNeeded).toBe(true);

      // 2. HTTP 404 graceful fallback (does not throw; marks every edit fallbackNeeded: true)
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => "Not Found",
      });
      const res404 = await bridgeApi.ramDirectBatch(makeEdits(3));
      expect(res404.ok).toBe(false);
      expect(res404.fallbackNeeded).toBe(3);
      expect(res404.results.every((r) => r.fallbackNeeded && !r.ok)).toBe(true);

      // 3. JSON "Unknown endpoint" graceful fallback
      fetchMock.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ ok: false, error: "Unknown endpoint" }),
      });
      const resUnknown = await bridgeApi.ramDirectBatch(makeEdits(2));
      expect(resUnknown.ok).toBe(false);
      expect(resUnknown.fallbackNeeded).toBe(2);
      expect(resUnknown.results.every((r) => r.fallbackNeeded && !r.ok)).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("detects session_evicted errors and normalizes RAM sectionGroup metadata accurately (v6.3.0)", () => {
    // isSessionEvictedError from api.ts
    expect(isApiSessionEvictedError("session_evicted")).toBe(true);
    expect(isApiSessionEvictedError("  SESSION_EVICTED  ")).toBe(true);
    expect(isApiSessionEvictedError(undefined, "Session was evicted by another load")).toBe(true);
    expect(isApiSessionEvictedError(undefined, "Session expired; please refresh")).toBe(true);
    expect(isApiSessionEvictedError(undefined, "Please reload entity before writing")).toBe(true);
    expect(isApiSessionEvictedError("write_rejected", "Locked zero field")).toBe(false);
    expect(isApiSessionEvictedError(undefined, undefined)).toBe(false);

    // normalizeRamSectionGroupForMeta
    expect(
      normalizeRamSectionGroupForMeta({
        refKey: "p_12345",
        group: "StaffDetailsSections",
        path: "Chỉ số > Huấn luyện",
      })
    ).toBe("StaffDetailsSections");
    expect(
      normalizeRamSectionGroupForMeta({
        refKey: "p_12345",
        group: "PlayerAttributeSections",
        path: "Chỉ số > Kỹ thuật",
      })
    ).toBe("PlayerAttributeSections");
    expect(
      normalizeRamSectionGroupForMeta({
        refKey: "p_12345",
        group: "Sections",
        path: "Chỉ số > Chỉ số chính > Kỹ thuật",
      })
    ).toBe("PlayerAttributeSections");
    expect(
      normalizeRamSectionGroupForMeta({
        refKey: "p_12345",
        group: "",
        path: "Năng lực",
      })
    ).toBe("PlayerAttributeSections");
    // Details path on person stays "Sections"
    expect(
      normalizeRamSectionGroupForMeta({
        refKey: "p_12345",
        group: "Sections",
        path: "Chi tiết",
      })
    ).toBe("Sections");
    expect(
      normalizeRamSectionGroupForMeta({
        refKey: "p_12345",
        group: "Sections",
        path: "Details",
      })
    ).toBe("Sections");
    // Non-person entities (clubs) keep original group untouched
    expect(
      normalizeRamSectionGroupForMeta({
        refKey: "c_680",
        group: "Sections",
        path: "Cơ sở vật chất",
      })
    ).toBe("Sections");
  });

  it("maintains a 40-entry client bridge telemetry ring buffer and deduplicates concurrent read-only GETs (P3)", async () => {
    clearClientBridgeTelemetry();
    expect(getClientBridgeTelemetry()).toEqual([]);

    let releaseFirstStatus!: () => void;
    const firstStatusGate = new Promise<void>((resolve) => {
      releaseFirstStatus = resolve;
    });

    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/api/status")) {
        await firstStatusGate;
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              connected: true,
              ready: true,
              version: "6.3.0",
              capabilities: ["multi_write_refresh", "hybrid_ram_turbo", "ram_direct_batch"],
            }),
        };
      }
      if (url.includes("/api/tactics")) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              ok: true,
              clubName: "Man Utd",
              tacticName: "Gegenpress",
              formation: "4-2-3-1",
              tacticalStyle: "Gegenpress",
              mentality: "Positive",
              familiarity: 90,
              players: [],
              ramTurbo: true,
              elapsedMs: 4,
            }),
        };
      }
      if (url.includes("/api/cancel")) {
        return {
          ok: false,
          status: 404,
          text: async () => "Not Found",
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ ok: true, count: 0, lines: [] }),
      };
    });

    vi.stubGlobal("fetch", fetchMock);
    try {
      // Concurrent identical GETs to /api/status must share ONE in-flight fetch
      const p1 = bridgeApi.getStatus();
      const p2 = bridgeApi.getStatus();
      releaseFirstStatus();
      const [s1, s2] = await Promise.all([p1, p2]);
      expect(s1.version).toBe("6.3.0");
      expect(s2.version).toBe("6.3.0");
      expect(
        fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/api/status")).length
      ).toBe(1);

      // Subsequent GET after completion triggers a fresh request
      await bridgeApi.getStatus();
      expect(
        fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/api/status")).length
      ).toBe(2);

      // Tactics preserves dynamic ramTurbo & elapsedMs and records ramTurbo in telemetry
      const tac = await bridgeApi.getTactics();
      expect(tac?.ramTurbo).toBe(true);
      expect(tac?.elapsedMs).toBe(4);

      // cancelRequest swallows HTTP 404 silently
      await expect(bridgeApi.cancelRequest("req_stale_1")).resolves.toBeUndefined();

      // Ring buffer caps at 40 entries
      for (let i = 0; i < 45; i += 1) {
        await bridgeApi.getBridgeLogs(10);
      }
      const entries = getClientBridgeTelemetry();
      expect(entries.length).toBe(40);
      expect(entries[entries.length - 1].path).toBe("/api/logs?tail=10");
      expect(entries[entries.length - 1].ok).toBe(true);
      expect(entries[entries.length - 1].method).toBe("GET");

      clearClientBridgeTelemetry();
      expect(getClientBridgeTelemetry()).toEqual([]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("auto-rehydrates session_evicted edits via RAM fast path (Attempt 1) and transparent reload (Attempt 2) (P1)", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/api/status")) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              connected: true,
              ready: true,
              version: "6.3.0",
              capabilities: ["multi_write_refresh", "hybrid_ram_turbo", "ram_direct_batch"],
            }),
        };
      }
      if (url.includes("/api/entity?")) {
        const isReload = fetchMock.mock.calls.filter(([u]) => String(u).includes("/api/entity?")).length > 1;
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              kind: "person",
              refKey: "p_99001",
              uid: 99001,
              name: "Test Player",
              isPlayer: true,
              fields: [
                {
                  id: isReload ? "f_fin_v2" : "f_fin_v1",
                  group: "Sections",
                  path: "Chỉ số > Kỹ thuật",
                  name: "Finishing",
                  kind: "number",
                  value: "15",
                  displayValue: "15",
                  isReadOnly: false,
                },
                {
                  id: isReload ? "f_name_v2" : "f_name_v1",
                  group: "Sections",
                  path: "Chi tiết",
                  name: "Nickname",
                  kind: "string",
                  value: "Old",
                  displayValue: "Old",
                  isReadOnly: false,
                },
              ],
            }),
        };
      }
      if (url.endsWith("/api/field/set")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { id: string; value: string };
        if (body.id === "f_fin_v1" || body.id === "f_name_v1") {
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({ ok: false, code: "session_evicted", error: "Session evicted" }),
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({ ok: true, id: body.id, value: body.value, displayValue: body.value }),
        };
      }
      if (url.endsWith("/api/ram/batch")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { edits: RamDirectBatchEdit[] };
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              ok: true,
              applied: body.edits.length,
              skipped: 0,
              fallbackNeeded: 0,
              total: body.edits.length,
              elapsedMs: 1,
              results: body.edits.map((e) => ({
                key: e.key,
                ok: true,
                written: true,
                skipped: false,
                fallbackNeeded: false,
                value: e.value,
                displayValue: e.value,
                engine: "ram",
              })),
            }),
        };
      }
      return { ok: false, status: 404, text: async () => "Not Found" };
    });

    vi.stubGlobal("fetch", fetchMock);
    try {
      await bridgeApi.getStatus();
      await bridgeApi.loadEntity({ refKey: "p_99001", sections: "details", skipCooldown: true });

      // Attempt 1: integer person field recovers in 1ms via /api/ram/batch WITHOUT reloading entity
      const ramRecovered = await bridgeApi.setField("f_fin_v1", 20);
      expect(ramRecovered.ok).toBe(true);
      expect(ramRecovered.value).toBe("20");
      expect(
        fetchMock.mock.calls.filter(([u]) => String(u).endsWith("/api/ram/batch")).length
      ).toBe(1);
      expect(
        fetchMock.mock.calls.filter(([u]) => String(u).includes("/api/entity?")).length
      ).toBe(1);

      // Attempt 2: string field cannot use RAM -> transparently reloads entity, remaps to f_name_v2, retries ONCE
      const reloadRecovered = await bridgeApi.setField("f_name_v1", "Wonderkid");
      expect(reloadRecovered.ok).toBe(true);
      expect(reloadRecovered.value).toBe("Wonderkid");
      expect(
        fetchMock.mock.calls.filter(([u]) => String(u).includes("/api/entity?")).length
      ).toBe(2);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("uses Single-Entity RAM Batch fast path in batchSetFields while preserving order and write_rejected semantics (P2)", async () => {
    const fieldSetIds: string[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url.endsWith("/api/status")) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              connected: true,
              ready: true,
              version: "6.3.0",
              capabilities: ["multi_write_refresh", "hybrid_ram_turbo", "ram_direct_batch"],
            }),
        };
      }
      if (url.includes("/api/entity?")) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              kind: "person",
              refKey: "p_88001",
              uid: 88001,
              name: "Batch Player",
              isPlayer: true,
              fields: [
                { id: "b_fin", group: "PlayerAttributeSections", path: "Technical", name: "Finishing", kind: "number", value: "14", displayValue: "14", isReadOnly: false },
                { id: "b_nick", group: "Sections", path: "Details", name: "Nickname", kind: "string", value: "A", displayValue: "A", isReadOnly: false },
                { id: "b_pass", group: "PlayerAttributeSections", path: "Technical", name: "Passing", kind: "number", value: "15", displayValue: "15", isReadOnly: false },
                { id: "b_lock", group: "StaffDetailsSections", path: "Knowledge", name: "Negotiation", kind: "number", value: "0", displayValue: "0", isReadOnly: false },
                { id: "b_fb", group: "PlayerAttributeSections", path: "Contract", name: "Clause", kind: "number", value: "10", displayValue: "10", isReadOnly: false },
              ],
            }),
        };
      }
      if (url.endsWith("/api/ram/batch")) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              ok: true,
              applied: 1,
              skipped: 1,
              fallbackNeeded: 1,
              total: 4,
              elapsedMs: 2,
              results: [
                { key: "b_fin", ok: true, written: true, skipped: false, fallbackNeeded: false, value: "20", displayValue: "20" },
                { key: "b_pass", ok: true, written: false, skipped: true, fallbackNeeded: false, value: "15", displayValue: "15" },
                { key: "b_lock", ok: false, written: false, skipped: false, fallbackNeeded: false, code: "write_rejected", error: "Locked zero" },
                { key: "b_fb", ok: false, written: false, skipped: false, fallbackNeeded: true, code: "fallback_needed", error: "Contract field" },
              ],
            }),
        };
      }
      if (url.endsWith("/api/field/set")) {
        const body = JSON.parse(String(init?.body ?? "{}")) as { id: string; value: string };
        fieldSetIds.push(body.id);
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ ok: true, id: body.id, value: body.value, displayValue: body.value }),
        };
      }
      return { ok: false, status: 404, text: async () => "Not Found" };
    });

    vi.stubGlobal("fetch", fetchMock);
    try {
      await bridgeApi.getStatus();
      await bridgeApi.loadEntity({ refKey: "p_88001", sections: "details", skipCooldown: true });

      const started: string[] = [];
      const finished: string[] = [];
      const res = await bridgeApi.batchSetFields(
        [
          { id: "b_fin", value: "20" },
          { id: "b_nick", value: "Ace" },
          { id: "b_pass", value: "15" },
          { id: "b_lock", value: "18" },
          { id: "b_fb", value: "50" },
        ],
        {
          onItemStart: (id) => started.push(id),
          onItemResult: (r) => finished.push(r.id),
        }
      );

      // Exact original edits order preserved
      expect(res.results.map((r) => r.id)).toEqual(["b_fin", "b_nick", "b_pass", "b_lock", "b_fb"]);
      expect(res.results[0].ok).toBe(true);
      expect(res.results[1].ok).toBe(true);
      expect(res.results[2].ok).toBe(true);
      expect(res.results[3].ok).toBe(false);
      expect(res.results[3].code).toBe("write_rejected");
      expect(res.results[4].ok).toBe(true);
      expect(res.applied).toBe(4);
      expect(res.total).toBe(5);

      // write_rejected NEVER falls back to /api/field/set; only non-RAM (b_nick) & fallbackNeeded (b_fb) do
      expect(fieldSetIds).toEqual(["b_nick", "b_fb"]);
      expect(started.length).toBe(5);
      expect(finished.length).toBe(5);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("supports Diagnostics & Storage Health APIs gracefully across legacy and v6.3.0 bridges (P4)", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith("/api/ram/diag")) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              ok: true,
              ready: true,
              moduleBase: "0x7FF00000",
              resolutionMs: 12,
              databaseRva: "0x1234",
              personTableOffset: 104,
              personTableVecOffset: 16,
              peopleCount: 42000,
              writes: 15,
              fallbacks: 1,
              error: "",
              lastFallback: "",
              circuitOpen: false,
              quarantineCount: 0,
              quarantinedFields: [],
            }),
        };
      }
      if (url.endsWith("/api/ram/reset")) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ ok: true }),
        };
      }
      if (url.includes("/api/logs")) {
        return {
          ok: true,
          status: 200,
          text: async () => JSON.stringify({ ok: false, error: "Unknown endpoint" }),
        };
      }
      return { ok: false, status: 404, text: async () => "Not Found" };
    });

    vi.stubGlobal("fetch", fetchMock);
    try {
      const diag = await bridgeApi.getRamDiagnostics();
      expect(diag?.ready).toBe(true);
      expect(diag?.peopleCount).toBe(42000);
      expect(diag?.circuitOpen).toBe(false);

      const reset = await bridgeApi.resetRamCircuit();
      expect(reset).toEqual({ ok: true });

      // Unknown endpoint returns null cleanly
      const logs = await bridgeApi.getBridgeLogs(50);
      expect(logs).toBeNull();

      // Outside Tauri, Rust telemetry & storage health return null cleanly
      expect(await desktopApi.getBridgeTelemetry()).toBeNull();
      expect(await desktopApi.getStorageHealth()).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("deduplicates in-flight analytics fetches, aborts superseded waves, and cancels on unmount", async () => {
    const status: StatusResponse = {
      connected: true,
      ready: true,
      saveGuid: 1001,
      gameDate: "2026-08-01",
      club: {
        name: "Man Utd",
        uid: 680,
        reputation: 9000,
        balance: 100_000_000,
        transferBudget: 50_000_000,
        wageBudget: 3_000_000,
        remainingWageText: "500k",
      },
    };
    expect(buildAnalyticsScopeKey(status)).toBe("1001:2026-08-01:680:Man Utd");

    const cancelledReqIds: string[] = [];
    const ctrl = createAnalyticsCacheController(
      () => status,
      60_000,
      async (reqId) => {
        cancelledReqIds.push(reqId);
      }
    );

    // 1. In-flight deduplication for same endpoint & scope
    let resolveWave1!: (val: { ok: boolean; wave: number }) => void;
    let wave1Signal: AbortSignal | undefined;
    const wave1Promise = new Promise<{ ok: boolean; wave: number }>((resolve) => {
      resolveWave1 = resolve;
    });
    const fetcher1 = vi.fn(({ signal }) => {
      wave1Signal = signal;
      return wave1Promise;
    });

    const a = ctrl.fetchCached("tactics", fetcher1, false, { cancelRequestId: "tac_wave_1" });
    const b = ctrl.fetchCached("tactics", fetcher1, false, { cancelRequestId: "tac_wave_1" });
    expect(fetcher1).toHaveBeenCalledTimes(1);

    // 2. Superseding wave1 via force=true aborts wave1's signal & dispatches bridge cancel
    let resolveWave2!: (val: { ok: boolean; wave: number }) => void;
    const wave2Promise = new Promise<{ ok: boolean; wave: number }>((resolve) => {
      resolveWave2 = resolve;
    });
    const c = ctrl.fetchCached("tactics", () => wave2Promise, true, {
      cancelRequestId: "tac_wave_2",
    });

    expect(wave1Signal?.aborted).toBe(true);
    expect(cancelledReqIds).toEqual(["tac_wave_1"]);

    // Resolving superseded wave1 returns null and does NOT poison cache
    resolveWave1({ ok: true, wave: 1 });
    expect(await a).toBeNull();
    expect(await b).toBeNull();
    expect(ctrl.getCached("tactics")).toBeNull();

    // Resolving wave2 populates cache
    resolveWave2({ ok: true, wave: 2 });
    expect(await c).toEqual({ ok: true, wave: 2 });
    expect(ctrl.getCached("tactics")).toEqual({ ok: true, wave: 2 });

    // 3. Unmount dispose() aborts any active wave and notifies bridge cancelRequest
    let finSignal: AbortSignal | undefined;
    let resolveFin!: (val: { ok: boolean }) => void;
    const finPromise = ctrl.fetchCached(
      "finances",
      ({ signal }) => {
        finSignal = signal;
        return new Promise<{ ok: boolean }>((resolve) => {
          resolveFin = resolve;
        });
      },
      true,
      { cancelRequestId: "fin_wave_1" }
    );

    ctrl.dispose();
    expect(finSignal?.aborted).toBe(true);
    expect(cancelledReqIds).toEqual(["tac_wave_1", "fin_wave_1"]);

    resolveFin({ ok: true });
    expect(await finPromise).toBeNull();
  });

  // =========================================================================
  // v6.3.1 Fortress Safety Tests
  // =========================================================================

  it("validates safe club money bounds (±1.9B) across cash kinds, Vietnamese/English names, and currency strings (v6.3.1)", () => {
    expect(SAFE_MAX_CLUB_MONEY).toBe(1_900_000_000);
    expect(SAFE_MIN_CLUB_MONEY).toBe(-1_900_000_000);

    // Exact boundary values allowed
    expect(validateSafeMoneyValue("cash", "Overall Balance", 1_900_000_000)).toEqual({ ok: true });
    expect(validateSafeMoneyValue("cash", "Overall Balance", -1_900_000_000)).toEqual({ ok: true });
    expect(validateSafeMoneyValue("cash", "Balance", "£1,900,000,000")).toEqual({ ok: true });

    // Overflowing positive and negative values rejected with clamped bounds
    const overPos = validateSafeMoneyValue("cash", "Transfer Budget", 2_500_000_000);
    expect(overPos.ok).toBe(false);
    if (!overPos.ok) {
      expect(overPos.clamped).toBe(SAFE_MAX_CLUB_MONEY);
      expect(overPos.error).toContain("±1.9 tỷ");
    }

    const overNeg = validateSafeMoneyValue("number", "Số dư", -2_500_000_000);
    expect(overNeg.ok).toBe(false);
    if (!overNeg.ok) {
      expect(overNeg.clamped).toBe(SAFE_MIN_CLUB_MONEY);
      expect(overNeg.error).toContain("±1.9 tỷ");
    }

    // Formatted currency strings (£, $, €, commas, spaces)
    expect(validateSafeMoneyValue("number", "Ngân sách chuyển nhượng", "£2,500,000,000").ok).toBe(false);
    expect(validateSafeMoneyValue("number", "Quỹ lương", "-£2,500,000,000").ok).toBe(false);
    expect(validateSafeMoneyValue("number", "Transfer Fee", "€ 2,100,000,000").ok).toBe(false);
    expect(validateSafeMoneyValue("number", "Weekly Wage", "$500,000").ok).toBe(true);
    expect(validateSafeMoneyValue("number", "Phí chuyển nhượng", "£1,200,000,000").ok).toBe(true);

    // Non-money fields are ignored even with huge numbers
    expect(validateSafeMoneyValue("number", "Unique ID", 2_500_000_000)).toEqual({ ok: true });
    expect(validateSafeMoneyValue("string", "Player Name", "9999999999")).toEqual({ ok: true });
    expect(validateSafeMoneyValue("cash", "Balance", true)).toEqual({ ok: true });
  });

  it("classifies destructive 1-click actions accurately without false-flagging beneficial actions (v6.3.1)", () => {
    // Destructive actions MUST return true
    expect(isDestructiveAction("DestroyMorale")).toBe(true);
    expect(isDestructiveAction("destroy_morale")).toBe(true);
    expect(isDestructiveAction("BankruptClub")).toBe(true);
    expect(isDestructiveAction("MovePlayer")).toBe(true);
    expect(isDestructiveAction("move_player")).toBe(true);
    expect(isDestructiveAction("TerminateContract")).toBe(true);
    expect(isDestructiveAction("PersonTerminateNationContract")).toBe(true);
    expect(isDestructiveAction("CustomAction", "Phá hủy tinh thần")).toBe(true);
    expect(isDestructiveAction("CustomAction", "Phá sản CLB")).toBe(true);
    expect(isDestructiveAction("CustomAction", "Sa thải HLV")).toBe(true);
    expect(isDestructiveAction("CustomAction", "Chấm dứt hợp đồng")).toBe(true);
    expect(isDestructiveAction("remove_contract")).toBe(true);
    expect(isDestructiveAction("SwapPlayers")).toBe(true);
    expect(isDestructiveAction("InjurePlayer")).toBe(true);
    expect(isDestructiveAction("BanPlayer")).toBe(true);
    expect(isDestructiveAction("SuspendPlayer")).toBe(true);
    expect(isDestructiveAction("MakeUnhappy")).toBe(true);
    expect(isDestructiveAction("CustomAction", "Gây chấn thương")).toBe(true);
    expect(isDestructiveAction("CustomAction", "Cấm thi đấu")).toBe(true);

    // Beneficial actions MUST return false
    expect(isDestructiveAction("HealTeam")).toBe(false);
    expect(isDestructiveAction("RemoveAllInjuries")).toBe(false);
    expect(isDestructiveAction("TeamRemoveAllInjuries", "Chữa chấn thương cả đội")).toBe(false);
    expect(isDestructiveAction("PlayerRemoveAllInjuries", "Chữa chấn thương")).toBe(false);
    expect(isDestructiveAction("TeamRemoveAllUnhappiness", "Xóa bất mãn")).toBe(false);
    expect(isDestructiveAction("TeamResolveGroupUnhappiness", "Giải quyết bất mãn nhóm")).toBe(false);
    expect(isDestructiveAction("TeamRemoveAllBans", "Gỡ án treo giò cả đội")).toBe(false);
    expect(isDestructiveAction("MaxMorale")).toBe(false);
    expect(isDestructiveAction("BoostFitness")).toBe(false);
    expect(isDestructiveAction("Inspire")).toBe(false);
    expect(isDestructiveAction("BecomeUnsackable", "Bất tử ghế HLV (Unsackable)")).toBe(false);
    expect(isDestructiveAction("TeamContainerAllowLicensedKits", "Mở khóa sửa áo đấu bản quyền")).toBe(false);
    expect(isDestructiveAction("ClubRemoveBoardObjective", "Xóa mục tiêu Ban lãnh đạo")).toBe(false);
  });

  it("evaluates shouldPauseAutoFreeze across all 5 priority states accurately (v6.3.1)", () => {
    // 1. Read-Only Mode takes highest priority even if disconnected, inMatch, and circuitOpen
    expect(
      shouldPauseAutoFreeze({
        readOnlyMode: true,
        connected: false,
        saveReady: false,
        inMatch: true,
        circuitOpen: true,
      })
    ).toEqual({ paused: true, reason: "Đang bật Chế độ Chỉ Đọc" });

    // 2. Disconnected / save not ready takes 2nd priority
    expect(
      shouldPauseAutoFreeze({
        readOnlyMode: false,
        connected: false,
        saveReady: true,
        inMatch: true,
        circuitOpen: true,
      })
    ).toEqual({ paused: true, reason: "Chờ kết nối save FM27" });
    expect(
      shouldPauseAutoFreeze({
        readOnlyMode: false,
        connected: true,
        saveReady: false,
        inMatch: true,
      })
    ).toEqual({ paused: true, reason: "Chờ kết nối save FM27" });

    // 3. Live match takes 3rd priority over circuitOpen
    expect(
      shouldPauseAutoFreeze({
        readOnlyMode: false,
        connected: true,
        saveReady: true,
        inMatch: true,
        circuitOpen: true,
      })
    ).toEqual({ paused: true, reason: "Đang trong trận đấu trực tiếp" });

    // 4. RAM Circuit Breaker open takes 4th priority
    expect(
      shouldPauseAutoFreeze({
        readOnlyMode: false,
        connected: true,
        saveReady: true,
        inMatch: false,
        circuitOpen: true,
      })
    ).toEqual({ paused: true, reason: "Ngắt an toàn đang bật" });

    // 5. All clear -> active
    expect(
      shouldPauseAutoFreeze({
        readOnlyMode: false,
        connected: true,
        saveReady: true,
        inMatch: false,
        circuitOpen: false,
      })
    ).toEqual({ paused: false, reason: null });
  });

  it("groups active Vault batch snapshots newest-first, ignores restored/non-batch items, and caps at maxGroups (v6.3.1)", () => {
    const makeVaultRec = (overrides: Partial<VaultRecord>): VaultRecord => ({
      id: "v_1",
      saveGuid: 100_000_001,
      entityCategory: "player",
      entityKind: "person",
      entityUid: 1001,
      entityRefKey: "p_1001",
      entityName: "Player A",
      fieldGroup: "Sections",
      fieldPath: "Technical",
      fieldName: "Finishing",
      fieldKind: "number",
      originalValue: "14",
      originalDisplay: "14/20",
      currentValue: "20",
      currentDisplay: "20/20",
      editCount: 1,
      firstEditedAt: "2026-12-08T10:00:00.000Z",
      lastEditedAt: "2026-12-08T10:00:00.000Z",
      restored: false,
      ...overrides,
    });

    const records: VaultRecord[] = [
      // Batch 1 (oldest, 2 records across 2 distinct entities)
      makeVaultRec({
        id: "r1",
        entityUid: 101,
        batchId: "b_old",
        batchLabel: "Boost CA +10",
        lastEditedAt: "2026-12-08T08:00:00.000Z",
      }),
      makeVaultRec({
        id: "r2",
        entityUid: 102,
        batchId: "b_old",
        batchLabel: "Boost CA +10",
        lastEditedAt: "2026-12-08T08:05:00.000Z",
      }),
      // Batch 2 (middle, missing batchLabel -> fallback "Đợt chỉnh sửa", same entity edited twice)
      makeVaultRec({
        id: "r3",
        entityUid: 201,
        batchId: "b_mid",
        lastEditedAt: "2026-12-08T09:00:00.000Z",
      }),
      makeVaultRec({
        id: "r4",
        entityUid: 201,
        batchId: "b_mid",
        lastEditedAt: "2026-12-08T09:10:00.000Z",
      }),
      // Batch 3 (newest)
      makeVaultRec({
        id: "r5",
        entityUid: 301,
        batchId: "b_new",
        batchLabel: "Preset Wonderkid",
        lastEditedAt: "2026-12-08T11:30:00.000Z",
      }),
      // Restored batch record -> MUST be ignored
      makeVaultRec({
        id: "r6",
        entityUid: 401,
        batchId: "b_restored",
        batchLabel: "Already Undone",
        lastEditedAt: "2026-12-08T12:00:00.000Z",
        restored: true,
      }),
      // Non-batch record -> MUST be ignored
      makeVaultRec({
        id: "r7",
        entityUid: 501,
        lastEditedAt: "2026-12-08T13:00:00.000Z",
      }),
    ];

    const allGroups = groupVaultBatchSnapshots(records, 5);
    expect(allGroups.map((g) => g.batchId)).toEqual(["b_new", "b_mid", "b_old"]);
    expect(allGroups[0]).toMatchObject({
      batchId: "b_new",
      batchLabel: "Preset Wonderkid",
      createdAt: "2026-12-08T11:30:00.000Z",
      activeCount: 1,
      entityCount: 1,
    });
    expect(allGroups[1]).toMatchObject({
      batchId: "b_mid",
      batchLabel: "Đợt chỉnh sửa",
      createdAt: "2026-12-08T09:10:00.000Z",
      activeCount: 2,
      entityCount: 1,
    });
    expect(allGroups[2]).toMatchObject({
      batchId: "b_old",
      batchLabel: "Boost CA +10",
      createdAt: "2026-12-08T08:05:00.000Z",
      activeCount: 2,
      entityCount: 2,
    });

    // Respects maxGroups cap
    const capped = groupVaultBatchSnapshots(records, 2);
    expect(capped.map((g) => g.batchId)).toEqual(["b_new", "b_mid"]);
  });

  it("enforces clientReadOnlyMode, expectedSaveGuid injection, money overflow guard, and /api/safety controls in bridgeApi (v6.3.1)", async () => {
    expect(DEFAULT_SETTINGS.readOnlyMode).toBe(false);
    expect(DEFAULT_SETTINGS.ramWritesDisabled).toBe(false);

    const postedBodies: Array<{ path: string; body: Record<string, unknown> }> = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const path = String(url).replace(/^https?:\/\/[^/]+/, "");
      if (init?.method === "POST" && typeof init.body === "string") {
        postedBodies.push({
          path,
          body: JSON.parse(init.body) as Record<string, unknown>,
        });
      }
      if (path === "/api/status") {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              connected: true,
              ready: true,
              saveGuid: 7654321,
              version: "6.3.1",
              capabilities: ["multi_write_refresh", "hybrid_ram_turbo", "ram_direct_batch"],
              safety: { readOnlyMode: false, ramWritesDisabled: false },
              inMatch: false,
            }),
        };
      }
      if (path.startsWith("/api/entity?")) {
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              kind: "club",
              refKey: "c_680",
              uid: 680,
              name: "Man Utd",
              fields: [
                {
                  id: "f_balance",
                  group: "Sections",
                  path: "Tài chính",
                  name: "Overall Balance",
                  kind: "cash",
                  value: "100000000",
                  displayValue: "£100M",
                  isReadOnly: false,
                },
              ],
            }),
        };
      }
      if (path === "/api/ram/batch") {
        const parsed = JSON.parse(String(init?.body ?? "{}")) as {
          edits: RamDirectBatchEdit[];
        };
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              ok: true,
              applied: 0,
              skipped: parsed.edits.length,
              fallbackNeeded: 0,
              total: parsed.edits.length,
              elapsedMs: 1,
              results: parsed.edits.map((e) => ({
                key: e.key,
                ok: true,
                written: false,
                skipped: true,
                fallbackNeeded: false,
                value: "15",
                displayValue: "15",
                engine: "ram",
              })),
            }),
        };
      }
      if (path === "/api/safety") {
        if (init?.method === "POST") {
          const parsed = JSON.parse(String(init.body ?? "{}")) as {
            readOnlyMode?: boolean;
            ramWritesDisabled?: boolean;
          };
          return {
            ok: true,
            status: 200,
            text: async () =>
              JSON.stringify({
                ok: true,
                readOnlyMode: Boolean(parsed.readOnlyMode),
                ramWritesDisabled: Boolean(parsed.ramWritesDisabled),
              }),
          };
        }
        return {
          ok: true,
          status: 200,
          text: async () =>
            JSON.stringify({
              ok: true,
              readOnlyMode: false,
              ramWritesDisabled: true,
            }),
        };
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ ok: true, id: "f_balance", value: "500000000" }),
      };
    });

    vi.stubGlobal("fetch", fetchMock);
    try {
      setClientReadOnlyMode(false);
      setActiveExpectedSaveGuid(0);

      // 1. getStatus automatically tracks activeExpectedSaveGuid
      await bridgeApi.getStatus();
      expect(getActiveExpectedSaveGuid()).toBe(7654321);

      // 2. Load club entity so fieldMetaByBridgeId knows f_balance is cash
      await bridgeApi.loadEntity({ refKey: "c_680", sections: "details", skipCooldown: true });

      // 3. Money overflow guard blocks setField BEFORE HTTP
      const fetchCountBeforeOverflow = fetchMock.mock.calls.length;
      const overflowRes = await bridgeApi.setField("f_balance", 2_500_000_000);
      expect(overflowRes.ok).toBe(false);
      expect(overflowRes.code).toBe("money_overflow");
      expect(overflowRes.error).toContain("±1.9 tỷ");
      expect(fetchMock.mock.calls.length).toBe(fetchCountBeforeOverflow);

      // 4. Valid write injects expectedSaveGuid automatically into JSON body
      const okWrite = await bridgeApi.setField("f_balance", 500_000_000);
      expect(okWrite.ok).toBe(true);
      expect(postedBodies[postedBodies.length - 1]).toEqual({
        path: "/api/field/set",
        body: {
          id: "f_balance",
          value: "500000000",
          expectedSaveGuid: 7654321,
        },
      });

      // 5. Enable clientReadOnlyMode: blocks setField, mutating ramDirectBatch, and other write APIs WITHOUT sending HTTP
      setClientReadOnlyMode(true);
      expect(getClientReadOnlyMode()).toBe(true);
      const callsBeforeReadOnly = fetchMock.mock.calls.length;

      const roSetField = await bridgeApi.setField("f_balance", 100);
      expect(roSetField.ok).toBe(false);
      expect(roSetField.code).toBe("read_only_mode");

      const roBatch = await bridgeApi.batchSetFields([{ id: "f_balance", value: "100" }]);
      expect(roBatch.ok).toBe(false);
      expect(roBatch.code).toBe("read_only_mode");

      const roRamWrite = await bridgeApi.ramDirectBatch([
        {
          key: "k1",
          refKey: "p_1001",
          uid: 1001,
          sectionGroup: "PlayerAttributeSections",
          path: "Technical",
          name: "Finishing",
          value: "20",
          mode: "set",
        },
      ]);
      expect(roRamWrite.ok).toBe(false);
      expect(roRamWrite.code).toBe("read_only_mode");
      expect(roRamWrite.results[0].fallbackNeeded).toBe(false);

      const roAction = await bridgeApi.runAction("TeamRemoveAllInjuries", "team");
      expect(roAction.ok).toBe(false);
      expect(roAction.code).toBe("read_only_mode");

      const roEvent = await bridgeApi.runEvent("EventFmxSaveGame", "game");
      expect(roEvent.ok).toBe(false);
      expect(roEvent.code).toBe("read_only_mode");

      const roMove = await bridgeApi.movePerson({
        personRefKey: "p_1",
        clubRefKey: "c_2",
        mode: "permanent",
      });
      expect(roMove.ok).toBe(false);
      expect(roMove.code).toBe("read_only_mode");

      const roSwap = await bridgeApi.swapPlayers({
        personARefKey: "p_1",
        personBRefKey: "p_2",
      });
      expect(roSwap.ok).toBe(false);
      expect(roSwap.code).toBe("read_only_mode");

      const roDbRec = await bridgeApi.setDbRecordField("f_rec", { recordRefKey: "c_1" });
      expect(roDbRec.ok).toBe(false);
      expect(roDbRec.code).toBe("read_only_mode");

      const roOpt = await bridgeApi.setFieldOptional("f_opt", true);
      expect(roOpt.ok).toBe(false);
      expect(roOpt.code).toBe("read_only_mode");

      const roRow = await bridgeApi.mutateTableRow({ tableId: "t_1", op: "delete", rowIndex: 0 });
      expect(roRow.ok).toBe(false);
      expect(roRow.code).toBe("read_only_mode");

      // Zero HTTP requests were sent for any of the blocked writes!
      expect(fetchMock.mock.calls.length).toBe(callsBeforeReadOnly);

      // 6. Pure mode: "read" ramDirectBatch MUST still succeed under clientReadOnlyMode (and omit expectedSaveGuid)!
      const roRamRead = await bridgeApi.ramDirectBatch([
        {
          key: "r1",
          refKey: "p_1001",
          uid: 1001,
          sectionGroup: "PlayerAttributeSections",
          path: "Technical",
          name: "Finishing",
          value: "",
          mode: "read",
        },
      ]);
      expect(roRamRead.ok).toBe(true);
      expect(roRamRead.results[0].ok).toBe(true);
      expect(fetchMock.mock.calls.length).toBe(callsBeforeReadOnly + 1);
      expect(postedBodies[postedBodies.length - 1].body).not.toHaveProperty("expectedSaveGuid");

      // 7. getSafetySettings & setSafetySettings sync clientReadOnlyMode
      const fetchedSafety = await bridgeApi.getSafetySettings();
      expect(fetchedSafety).toEqual({
        ok: true,
        readOnlyMode: false,
        ramWritesDisabled: true,
      });

      const updatedSafety = await bridgeApi.setSafetySettings({
        readOnlyMode: false,
        ramWritesDisabled: false,
      });
      expect(updatedSafety).toEqual({
        ok: true,
        readOnlyMode: false,
        ramWritesDisabled: false,
      });
      expect(getClientReadOnlyMode()).toBe(false);

      // 8. Legacy bridge 404 returns null cleanly on getSafetySettings/setSafetySettings
      fetchMock.mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => "Not Found",
      });
      expect(await bridgeApi.getSafetySettings()).toBeNull();
    } finally {
      setClientReadOnlyMode(false);
      setActiveExpectedSaveGuid(0);
      vi.unstubAllGlobals();
    }
  });
});
