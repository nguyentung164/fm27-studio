import { describe, it, expect } from "vitest";
import {
  ACCENT_THEMES,
  areDraftRecordsEqual,
  classifySquadLine,
  inferUidFromRefKey,
  isBridgeV1,
  isInverseFreezeField,
  isSessionEvictedError,
  parseAndClampNumericField,
  summarizeConfirmProgress,
} from "../appHelpers";
import type { FieldItem } from "../../types";
import { chunkBatchEdits, sanitizeFieldMetaOptions } from "../../api";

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
});
