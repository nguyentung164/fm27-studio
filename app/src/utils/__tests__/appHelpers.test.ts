import { describe, it, expect } from "vitest";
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
import type { ActionLogEntry, DevSnapshot, FieldItem, FreezeRule, VaultRecord } from "../../types";
import { chunkBatchEdits, resolveBatchWaveSize, sanitizeFieldMetaOptions } from "../../api";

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
});
