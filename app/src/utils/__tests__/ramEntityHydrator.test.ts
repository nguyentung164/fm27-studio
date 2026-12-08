import { describe, expect, it } from "vitest";
import type { EntityResponse, RamDirectBatchItemResult } from "../../types";
import {
  applyRamReadOverlay,
  assembleRamFastPlayerEntity,
  buildRamPlayerReadRequests,
  isRamFastFieldId,
  RAM_PLAYER_FIELD_TEMPLATES,
  remapDraftsByStableKey,
} from "../ramEntityHydrator";

function makeRamResult(
  key: string,
  value: string,
  ok = true
): RamDirectBatchItemResult {
  return {
    key,
    ok,
    written: false,
    skipped: true,
    fallbackNeeded: !ok,
    previousValue: value,
    value,
    displayValue: value,
  };
}

describe("ramEntityHydrator — Instant 15ms Player Preview & Upgrade", () => {
  it("generates read-mode RAM requests for every canonical player field", () => {
    const reqs = buildRamPlayerReadRequests(28092710, "p_28092710_db_123");
    expect(reqs.length).toBe(RAM_PLAYER_FIELD_TEMPLATES.length);
    expect(reqs.every((r) => r.mode === "read" && r.uid === 28092710)).toBe(true);
    expect(reqs.some((r) => r.name === "Năng lực hiện tại")).toBe(true);
    expect(reqs.some((r) => r.name === "Dứt điểm")).toBe(true);
    expect(reqs.some((r) => r.name === "Phản xạ")).toBe(true);
  });

  it("assembles a full Outfield player entity and excludes GK-only fields", () => {
    const results = RAM_PLAYER_FIELD_TEMPLATES.map((tpl) => {
      if (tpl.key === "ca") return makeRamResult(tpl.key, "153");
      if (tpl.key === "pa") return makeRamResult(tpl.key, "173");
      if (tpl.key === "pos_gk") return makeRamResult(tpl.key, "1");
      if (tpl.key === "pos_st") return makeRamResult(tpl.key, "18");
      if (tpl.key === "finishing") return makeRamResult(tpl.key, "16");
      return makeRamResult(tpl.key, "14");
    });

    const ent = assembleRamFastPlayerEntity({
      uid: 28092710,
      refKey: "p_28092710_db_123",
      name: "Marcus Rashford",
      results,
    });

    expect(ent).not.toBeNull();
    expect(ent!.name).toBe("Marcus Rashford");
    expect(ent!.ca).toBe(153);
    expect(ent!.pa).toBe(173);
    expect(ent!.fields.every((f) => isRamFastFieldId(f.id))).toBe(true);
    // Outfield keeps Finishing, omits GK Reflexes
    expect(ent!.fields.some((f) => f.name === "Dứt điểm" && f.value === "16")).toBe(true);
    expect(ent!.fields.some((f) => f.name === "Phản xạ")).toBe(false);
    // Exact stableKey parity with full FM27 IGE
    const finField = ent!.fields.find((f) => f.name === "Dứt điểm")!;
    expect(finField.stableKey).toBe(
      "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật::Dứt điểm"
    );
  });

  it("assembles a Goalkeeper entity when pos_gk >= 15 and excludes outfield Technical fields", () => {
    const results = RAM_PLAYER_FIELD_TEMPLATES.map((tpl) => {
      if (tpl.key === "ca") return makeRamResult(tpl.key, "154");
      if (tpl.key === "pa") return makeRamResult(tpl.key, "165");
      if (tpl.key === "pos_gk") return makeRamResult(tpl.key, "20");
      if (tpl.key === "gk_reflexes") return makeRamResult(tpl.key, "17");
      return makeRamResult(tpl.key, "12");
    });

    const ent = assembleRamFastPlayerEntity({
      uid: 12345,
      refKey: "p_12345_db_99",
      name: "Senne Lammens",
      results,
    });

    expect(ent).not.toBeNull();
    expect(ent!.fields.some((f) => f.name === "Phản xạ" && f.value === "17")).toBe(true);
    expect(ent!.fields.some((f) => f.name === "Dứt điểm")).toBe(false);
  });

  it("returns null for non-player Staff / Manager responses so caller falls back to full IGE", () => {
    const failed = RAM_PLAYER_FIELD_TEMPLATES.map((tpl) =>
      makeRamResult(tpl.key, "", false)
    );
    expect(
      assembleRamFastPlayerEntity({
        uid: 999,
        refKey: "p_999",
        name: "Pep Guardiola",
        results: failed,
      })
    ).toBeNull();
  });

  it("remaps unsaved drafts losslessly by stableKey when upgrading from RAM-fast to full IGE", () => {
    const results = RAM_PLAYER_FIELD_TEMPLATES.map((tpl) =>
      makeRamResult(tpl.key, tpl.key === "ca" ? "150" : "14")
    );
    const ramEnt = assembleRamFastPlayerEntity({
      uid: 42,
      refKey: "p_42",
      name: "Player",
      results,
    })!;

    const finRam = ramEnt.fields.find((f) => f.name === "Dứt điểm")!;
    const caRam = ramEnt.fields.find((f) => f.name === "Năng lực hiện tại")!;

    // Simulate full IGE entity with real s12_f99 IDs and identical stableKeys
    const igeEnt: EntityResponse = {
      ...ramEnt,
      fields: ramEnt.fields.map((f, i) => ({
        ...f,
        id: `s12_f${i + 1}`,
      })),
    };
    const finIge = igeEnt.fields.find((f) => f.name === "Dứt điểm")!;
    const caIge = igeEnt.fields.find((f) => f.name === "Năng lực hiện tại")!;

    const remapped = remapDraftsByStableKey(ramEnt, igeEnt, {
      [finRam.id]: "18",
      [caRam.id]: "150", // unchanged vs live value -> dropped cleanly
    });

    expect(remapped).toEqual({ [finIge.id]: "18" });
    expect(remapped[caIge.id]).toBeUndefined();
  });

  it("overlays fresh live RAM read results onto a cached entity without mutating unchanged fields", () => {
    const results = RAM_PLAYER_FIELD_TEMPLATES.map((tpl) =>
      makeRamResult(tpl.key, tpl.key === "ca" ? "150" : "14")
    );
    const cached = assembleRamFastPlayerEntity({
      uid: 42,
      refKey: "p_42",
      name: "Player",
      results,
    })!;
    const fin = cached.fields.find((f) => f.name === "Dứt điểm")!;

    const updated = applyRamReadOverlay(cached, [makeRamResult(fin.id, "17")]);
    expect(updated).not.toBe(cached);
    expect(updated.fields.find((f) => f.id === fin.id)?.value).toBe("17");

    // No-op overlay returns exact same object reference
    const same = applyRamReadOverlay(updated, [makeRamResult(fin.id, "17")]);
    expect(same).toBe(updated);
  });
});
