import { describe, it, expect, vi } from "vitest";
import {
  ACCENT_THEMES,
  areDraftRecordsEqual,
  classifySquadLine,
  computePersistentCareerId,
  formatCareerSaveLabel,
  inferUidFromRefKey,
  isBridgeV1,
  isInverseFreezeField,
  isSessionEvictedError,
  migrateLegacyCareerRecords,
  parseAndClampNumericField,
  summarizeConfirmProgress,
} from "../appHelpers";
import type {
  ActionLogEntry,
  DevSnapshot,
  FieldItem,
  FreezeRule,
  RamDirectBatchEdit,
  RamDirectBatchResponse,
  VaultRecord,
} from "../../types";
import {
  bridgeApi,
  bridgeHasRamDirectBatch,
  chunkBatchEdits,
  partitionRamBatchResults,
  RAM_DIRECT_BATCH_CHUNK_SIZE,
  resolveBatchWaveSize,
  resolveFreezeRamBatchMode,
  sanitizeFieldMetaOptions,
} from "../../api";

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

    // Negative dynamic PA (-9) stays on strict "set" rather than enforce_min
    expect(
      resolveFreezeRamBatchMode(
        { fieldName: "Potential Ability", targetValue: "-9", allowIncreaseOnly: true },
        isInverseFreezeField({ fieldName: "Potential Ability" })
      )
    ).toBe("set");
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
});
