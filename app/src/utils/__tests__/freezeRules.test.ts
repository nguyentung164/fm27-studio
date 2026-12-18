import { describe, expect, it } from "vitest";
import type { FreezeRule } from "../../types";
import {
  buildNativeFreezeSignature,
  NATIVE_FREEZE_FALLBACK_COOLDOWN_MS,
  NATIVE_FREEZE_FALLBACK_FAILURE_COOLDOWN_MS,
  shouldRunSilentNativeFreezeFallback,
} from "../freezeRules";

function makeRule(overrides: Partial<FreezeRule> = {}): FreezeRule {
  return {
    id: "r1",
    saveGuid: 4206421,
    entityKind: "club",
    entityCategory: "club",
    entityUid: 680,
    entityRefKey: "c_680",
    entityName: "Man Utd",
    fieldPath: "Chi tiết",
    fieldName: "Danh tiếng",
    fieldKind: "number",
    targetValue: "10000",
    displayValue: "10000",
    enabled: true,
    createdAt: "2026-12-13T00:00:00Z",
    ...overrides,
  };
}

describe("freezeRules silent native fallback throttle", () => {
  it("runs on first silent check and skips redundant same-date polls within cooldown", () => {
    const rules = [
      makeRule({ id: "club_rep", targetValue: "10000" }),
      makeRule({ id: "mgr_amb", entityKind: "person", entityCategory: "staff", entityUid: 2002087937, targetValue: "20" }),
    ];
    const sig = buildNativeFreezeSignature(4206421, "2026-12-13", rules);

    expect(
      shouldRunSilentNativeFreezeFallback({
        silent: true,
        rulesCount: rules.length,
        signature: sig,
        lastRun: null,
        nowMs: 1_000,
      })
    ).toBe(true);

    // 30s later on the exact same gameDate: must skip heavy loadEntity!
    expect(
      shouldRunSilentNativeFreezeFallback({
        silent: true,
        rulesCount: rules.length,
        signature: sig,
        lastRun: { sig, atMs: 1_000 },
        nowMs: 31_000,
      })
    ).toBe(false);

    // After cooldown expires (5m): safety check runs again
    expect(
      shouldRunSilentNativeFreezeFallback({
        silent: true,
        rulesCount: rules.length,
        signature: sig,
        lastRun: { sig, atMs: 1_000 },
        nowMs: 1_000 + NATIVE_FREEZE_FALLBACK_COOLDOWN_MS,
      })
    ).toBe(true);
  });

  it("re-runs immediately when gameDate advances, rules change, or user clicks manual enforce", () => {
    const rules = [makeRule({ id: "club_rep", targetValue: "10000" })];
    const sigDay1 = buildNativeFreezeSignature(4206421, "2026-12-13", rules);
    const sigDay2 = buildNativeFreezeSignature(4206421, "2026-12-14", rules);
    const sigEdited = buildNativeFreezeSignature(4206421, "2026-12-13", [
      makeRule({ id: "club_rep", targetValue: "9500" }),
    ]);

    expect(
      shouldRunSilentNativeFreezeFallback({
        silent: true,
        rulesCount: 1,
        signature: sigDay2,
        lastRun: { sig: sigDay1, atMs: 1_000 },
        nowMs: 5_000,
      })
    ).toBe(true);

    expect(
      shouldRunSilentNativeFreezeFallback({
        silent: true,
        rulesCount: 1,
        signature: sigEdited,
        lastRun: { sig: sigDay1, atMs: 1_000 },
        nowMs: 5_000,
      })
    ).toBe(true);

    expect(
      shouldRunSilentNativeFreezeFallback({
        silent: false,
        rulesCount: 1,
        signature: sigDay1,
        lastRun: { sig: sigDay1, atMs: 1_000 },
        nowMs: 2_000,
      })
    ).toBe(true);
  });

  it("backs off on silent failure instead of retrying every 30s forever, while allowing date-change or manual override", () => {
    const rules = [makeRule({ id: "club_rep", targetValue: "10000" })];
    const sigDay1 = buildNativeFreezeSignature(4206421, "2026-12-13", rules);
    const sigDay2 = buildNativeFreezeSignature(4206421, "2026-12-14", rules);

    // 30s after a failed silent attempt on the same date: must back off!
    expect(
      shouldRunSilentNativeFreezeFallback({
        silent: true,
        rulesCount: 1,
        signature: sigDay1,
        lastRun: { sig: sigDay1, atMs: 1_000, failed: true },
        nowMs: 31_000,
      })
    ).toBe(false);

    // After failure backoff expires (3m), retry cleanly
    expect(
      shouldRunSilentNativeFreezeFallback({
        silent: true,
        rulesCount: 1,
        signature: sigDay1,
        lastRun: { sig: sigDay1, atMs: 1_000, failed: true },
        nowMs: 1_000 + NATIVE_FREEZE_FALLBACK_FAILURE_COOLDOWN_MS,
      })
    ).toBe(true);

    // Date advance or manual click bypasses failure backoff immediately
    expect(
      shouldRunSilentNativeFreezeFallback({
        silent: true,
        rulesCount: 1,
        signature: sigDay2,
        lastRun: { sig: sigDay1, atMs: 1_000, failed: true },
        nowMs: 5_000,
      })
    ).toBe(true);
    expect(
      shouldRunSilentNativeFreezeFallback({
        silent: false,
        rulesCount: 1,
        signature: sigDay1,
        lastRun: { sig: sigDay1, atMs: 1_000, failed: true },
        nowMs: 5_000,
      })
    ).toBe(true);
  });

  it("produces order-independent signatures for identical rule sets", () => {
    const a = makeRule({ id: "a", targetValue: "20" });
    const b = makeRule({ id: "b", targetValue: "18" });
    expect(buildNativeFreezeSignature(1, "2026-12-13", [a, b])).toBe(
      buildNativeFreezeSignature(1, "2026-12-13", [b, a])
    );
  });
});
