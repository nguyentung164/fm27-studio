import { describe, expect, it } from "vitest";
import type { PresetItem, RamDirectBatchItemResult } from "../../types";
import { BUILT_IN_PRESETS } from "../presets";
import {
  RAM_PATH_FITNESS,
  buildDryRunPreviewRows,
  buildMassEditRamReadRequests,
  buildRamEditsFromMassRules,
  computeMassEditNextValue,
  extractPresetMassRules,
  filterMassEditTargets,
  formatMassRuleOperation,
  hasActiveMassEditFilter,
  parseMassEditRamReadResults,
  parsePresetEntryToMassRule,
  type MassEditNumericRule,
  type MassEditTargetLike,
} from "../massEditEngine";
import {
  RAM_GROUP_PLAYER,
  RAM_PATH_ABILITY,
  RAM_PATH_TECH,
} from "../playerTemplates";

describe("massEditEngine — Relative Math, Clamps, Filtering, Presets & Dry-Run", () => {
  // -------------------------------------------------------------------------
  // 1. computeMassEditNextValue (set / add / percent + min/max clamps)
  // -------------------------------------------------------------------------

  it("computes 'set' mode accurately and clamps to [minClamp, maxClamp]", () => {
    expect(computeMassEditNextValue(12, "set", 18, 1, 20)).toBe(18);
    expect(computeMassEditNextValue(12, "set", 25, 1, 20)).toBe(20);
    expect(computeMassEditNextValue(12, "set", -4, 1, 20)).toBe(1);
    expect(computeMassEditNextValue(120, "set", 185, 50, 180)).toBe(180);
    expect(computeMassEditNextValue(120, "set", 30, 50, 180)).toBe(50);
  });

  it("computes 'add' mode with positive deltas and clamps at maxClamp", () => {
    expect(computeMassEditNextValue(14, "add", 3, 1, 20)).toBe(17);
    expect(computeMassEditNextValue(18, "add", 5, 1, 20)).toBe(20);
    expect(computeMassEditNextValue(150, "add", 25, 1, 170)).toBe(170);
  });

  it("computes 'add' mode with negative deltas and clamps at minClamp", () => {
    expect(computeMassEditNextValue(14, "add", -4, 1, 20)).toBe(10);
    expect(computeMassEditNextValue(3, "add", -10, 1, 20)).toBe(1);
    expect(computeMassEditNextValue(100, "add", -40, 80, 200)).toBe(80);
    // Negative clamp ranges (e.g. Fatigue -1000..2000)
    expect(computeMassEditNextValue(200, "add", -500, -1000, 2000)).toBe(-300);
    expect(computeMassEditNextValue(-800, "add", -500, -1000, 2000)).toBe(-1000);
  });

  it("computes 'percent' mode with positive and negative percentages with rounding & clamping", () => {
    expect(computeMassEditNextValue(100, "percent", 15, 1, 200)).toBe(115);
    expect(computeMassEditNextValue(100, "percent", -20, 1, 200)).toBe(80);
    // Math.round(15 * 1.1) = Math.round(16.5) = 17
    expect(computeMassEditNextValue(15, "percent", 10, 1, 20)).toBe(17);
    // Math.round(15 * 0.85) = Math.round(12.75) = 13
    expect(computeMassEditNextValue(15, "percent", -15, 1, 20)).toBe(13);
    // Clamped at upper & lower bounds
    expect(computeMassEditNextValue(180, "percent", 25, 1, 200)).toBe(200);
    expect(computeMassEditNextValue(10, "percent", -95, 5, 20)).toBe(5);
  });

  it("handles reversed minClamp > maxClamp and non-finite inputs safely", () => {
    expect(computeMassEditNextValue(10, "add", 5, 20, 1)).toBe(15);
    expect(computeMassEditNextValue(10, "set", 99, 20, 1)).toBe(20);
    expect(computeMassEditNextValue(Number.NaN, "add", 5, 1, 20)).toBe(5);
    expect(computeMassEditNextValue(12, "set", Number.NaN, 1, 20)).toBe(1);
  });

  // -------------------------------------------------------------------------
  // 2. filterMassEditTargets (Age, CA, PA, Position, Newgen)
  // -------------------------------------------------------------------------

  const sampleSquad: MassEditTargetLike[] = [
    {
      refKey: "p_1",
      uid: 1,
      name: "Wonderkid ST",
      age: 18,
      ca: 132,
      pa: 188,
      position: "ST (C), AM (L)",
      isNewgen: true,
    },
    {
      refKey: "p_2",
      uid: 2,
      name: "Prime Midfielder",
      age: 25,
      ca: 168,
      pa: 175,
      position: "DM, M (C)",
      isNewgen: false,
    },
    {
      refKey: "p_3",
      uid: 3,
      name: "Veteran GK",
      age: 33,
      ca: 155,
      pa: 158,
      position: "GK",
      isNewgen: false,
    },
    {
      refKey: "p_4",
      uid: 4,
      name: "Academy CB",
      age: 19,
      ca: 112,
      pa: 165,
      position: "D (C)",
      isNewgen: true,
    },
    {
      refKey: "p_5",
      uid: 5,
      name: "Unknown Meta Player",
      ca: 140,
      pa: 160,
      position: "AM (RC)",
    },
  ];

  it("filters targets by minAge and maxAge cleanly", () => {
    const u21 = filterMassEditTargets(sampleSquad, { maxAge: 21 });
    expect(u21.map((p) => p.uid)).toEqual([1, 4]);

    const range = filterMassEditTargets(sampleSquad, { minAge: 20, maxAge: 30 });
    expect(range.map((p) => p.uid)).toEqual([2]);
  });

  it("filters targets by minCa/maxCa and minPa/maxPa ranges", () => {
    const highPa = filterMassEditTargets(sampleSquad, { minPa: 170 });
    expect(highPa.map((p) => p.uid)).toEqual([1, 2]);

    const midCa = filterMassEditTargets(sampleSquad, { minCa: 130, maxCa: 160 });
    expect(midCa.map((p) => p.uid)).toEqual([1, 3, 5]);

    const cappedPa = filterMassEditTargets(sampleSquad, { maxPa: 165 });
    expect(cappedPa.map((p) => p.uid)).toEqual([3, 4, 5]);
  });

  it("filters targets by positionContains (case-insensitive & multi-token) and newgenOnly", () => {
    const strikers = filterMassEditTargets(sampleSquad, { positionContains: "st" });
    expect(strikers.map((p) => p.uid)).toEqual([1]);

    const gkOrDc = filterMassEditTargets(sampleSquad, { positionContains: "GK, D (C)" });
    expect(gkOrDc.map((p) => p.uid)).toEqual([3, 4]);

    const newgens = filterMassEditTargets(sampleSquad, { newgenOnly: true });
    expect(newgens.map((p) => p.uid)).toEqual([1, 4]);

    // Combined multi-criteria filter
    const youngHighPaNewgen = filterMassEditTargets(sampleSquad, {
      maxAge: 20,
      minPa: 180,
      positionContains: "ST",
      newgenOnly: true,
    });
    expect(youngHighPaNewgen.map((p) => p.uid)).toEqual([1]);
  });

  it("reports filter activity accurately and returns shallow copy when empty", () => {
    expect(hasActiveMassEditFilter({})).toBe(false);
    expect(hasActiveMassEditFilter({ positionContains: "   ", newgenOnly: false })).toBe(false);
    expect(hasActiveMassEditFilter({ minPa: 150 })).toBe(true);
    expect(hasActiveMassEditFilter({ newgenOnly: true })).toBe(true);

    const unfiltered = filterMassEditTargets(sampleSquad, {});
    expect(unfiltered).toHaveLength(sampleSquad.length);
    expect(unfiltered).not.toBe(sampleSquad);
  });

  // -------------------------------------------------------------------------
  // 3. parsePresetEntryToMassRule & extractPresetMassRules
  // -------------------------------------------------------------------------

  it("parses absolute preset entry ('18') to set mode with 1..20 bounds", () => {
    const rule = parsePresetEntryToMassRule({ name: "Passing", value: "18" });
    expect(rule).not.toBeNull();
    expect(rule?.fieldKey).toBe("passing");
    expect(rule?.op).toBe("set");
    expect(rule?.amount).toBe(18);
    expect(rule?.minClamp).toBe(1);
    expect(rule?.maxClamp).toBe(20);
    expect(rule?.path).toBe(RAM_PATH_TECH);
    expect(rule?.sectionGroup).toBe(RAM_GROUP_PLAYER);
  });

  it("parses positive relative preset entry ('+20') on CA with 1..200 bounds", () => {
    const rule = parsePresetEntryToMassRule({ name: "Current Ability", value: "+20" });
    expect(rule).not.toBeNull();
    expect(rule?.fieldKey).toBe("ca");
    expect(rule?.op).toBe("add");
    expect(rule?.amount).toBe(20);
    expect(rule?.minClamp).toBe(1);
    expect(rule?.maxClamp).toBe(200);
    expect(rule?.path).toBe(RAM_PATH_ABILITY);
  });

  it("parses negative relative preset entry ('-3') on attributes to add -3", () => {
    const rule = parsePresetEntryToMassRule({ name: "Dứt điểm", value: "-3" });
    expect(rule).not.toBeNull();
    expect(rule?.fieldKey).toBe("finishing");
    expect(rule?.op).toBe("add");
    expect(rule?.amount).toBe(-3);
    expect(rule?.minClamp).toBe(1);
    expect(rule?.maxClamp).toBe(20);
  });

  it("parses percentage preset entries ('+15%' and '-10%') cleanly", () => {
    const paPct = parsePresetEntryToMassRule({ name: "Tiềm năng", value: "+15%" });
    expect(paPct).not.toBeNull();
    expect(paPct?.fieldKey).toBe("pa");
    expect(paPct?.op).toBe("percent");
    expect(paPct?.amount).toBe(15);
    expect(paPct?.minClamp).toBe(1);
    expect(paPct?.maxClamp).toBe(200);

    const pacePct = parsePresetEntryToMassRule({ name: "Pace", value: "-10%" });
    expect(pacePct).not.toBeNull();
    expect(pacePct?.fieldKey).toBe("pace");
    expect(pacePct?.op).toBe("percent");
    expect(pacePct?.amount).toBe(-10);
    expect(pacePct?.minClamp).toBe(1);
    expect(pacePct?.maxClamp).toBe(20);
  });

  it("ignores non-numeric and staff-coaching-scoped entries in player mass parsing", () => {
    expect(parsePresetEntryToMassRule({ name: "Passing", value: "abc" })).toBeNull();
    expect(parsePresetEntryToMassRule({ name: "", value: "15" })).toBeNull();
    expect(
      parsePresetEntryToMassRule({ path: "Huấn luyện", name: "Tấn công", value: "20" })
    ).toBeNull();
  });

  it("extracts deduplicated rules from BUILT_IN_PRESETS including Iron Man fitness bounds", () => {
    const ironMan = BUILT_IN_PRESETS.find((p) => p.id === "builtin_player_iron_man");
    expect(ironMan).toBeDefined();
    const rules = extractPresetMassRules(ironMan);

    const condRule = rules.find((r) => r.fieldKey === "condition");
    const fatigueRule = rules.find((r) => r.fieldKey === "fatigue");
    const staminaRule = rules.find((r) => r.fieldKey === "stamina");

    expect(condRule?.op).toBe("set");
    expect(condRule?.amount).toBe(10000);
    expect(condRule?.path).toBe(RAM_PATH_FITNESS);
    expect(condRule?.maxClamp).toBe(10000);

    // Built-in Iron Man sets fatigue to -500 (absolute fresh target)
    expect(fatigueRule?.op).toBe("set");
    expect(fatigueRule?.amount).toBe(-500);
    expect(fatigueRule?.minClamp).toBe(-1000);
    expect(fatigueRule?.maxClamp).toBe(2000);

    expect(staminaRule?.op).toBe("set");
    expect(staminaRule?.amount).toBe(20);

    // Deduplicated: no duplicate fieldKeys across bilingual aliases
    const keys = rules.map((r) => r.fieldKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("extracts custom relative presets using legacy values fallback when entries are absent", () => {
    const customPreset: PresetItem = {
      id: "custom_boost",
      name: "Boost +10%",
      category: "Player",
      description: "Boost CA/PA +10% and Pace +2",
      values: {
        CA: "+10%",
        PA: "+15",
        Pace: "+2",
      },
      created_at: "2026-01-01T00:00:00.000Z",
    };
    const rules = extractPresetMassRules(customPreset);
    expect(rules).toHaveLength(3);
    expect(rules.find((r) => r.fieldKey === "ca")).toMatchObject({
      op: "percent",
      amount: 10,
      minClamp: 1,
      maxClamp: 200,
    });
    expect(rules.find((r) => r.fieldKey === "pa")).toMatchObject({
      op: "add",
      amount: 15,
    });
    expect(rules.find((r) => r.fieldKey === "pace")).toMatchObject({
      op: "add",
      amount: 2,
      minClamp: 1,
      maxClamp: 20,
    });
  });

  // -------------------------------------------------------------------------
  // 4. buildDryRunPreviewRows & RAM Read/Write Builders
  // -------------------------------------------------------------------------

  it("builds accurate per-player Dry-Run Before -> After preview rows with clamping and pending reads", () => {
    const rules: MassEditNumericRule[] = [
      {
        fieldKey: "ca",
        label: "CA",
        sectionGroup: RAM_GROUP_PLAYER,
        path: RAM_PATH_ABILITY,
        name: "Năng lực hiện tại",
        op: "add",
        amount: 25,
        minClamp: 1,
        maxClamp: 170,
      },
      {
        fieldKey: "pa",
        label: "PA",
        sectionGroup: RAM_GROUP_PLAYER,
        path: RAM_PATH_ABILITY,
        name: "Tiềm năng",
        op: "percent",
        amount: 10,
        minClamp: 1,
        maxClamp: 200,
      },
      {
        fieldKey: "finishing",
        label: "Dứt điểm",
        sectionGroup: RAM_GROUP_PLAYER,
        path: RAM_PATH_TECH,
        name: "Dứt điểm",
        op: "add",
        amount: 3,
        minClamp: 1,
        maxClamp: 20,
      },
    ];

    const liveValues = {
      p_1: { finishing: 18 },
      // p_2 intentionally missing finishing -> flagged as needsRamRead
    };

    const rows = buildDryRunPreviewRows(sampleSquad.slice(0, 2), rules, liveValues);
    expect(rows).toHaveLength(2);

    // Player 1: CA 132 + 25 = 157; PA round(188 * 1.1) = 207 -> clamped 200; Finishing 18 + 3 = 21 -> clamped 20
    expect(rows[0].caBefore).toBe(132);
    expect(rows[0].caAfter).toBe(157);
    expect(rows[0].paBefore).toBe(188);
    expect(rows[0].paAfter).toBe(200);
    expect(rows[0].pendingReadCount).toBe(0);
    expect(rows[0].changes[1].clamped).toBe(true);
    expect(rows[0].changes[2]).toMatchObject({
      before: 18,
      after: 20,
      delta: 2,
      clamped: true,
      needsRamRead: false,
    });

    // Player 2: CA 168 + 25 = 193 -> clamped 170; PA round(175 * 1.1) = 193; Finishing needs RAM read
    expect(rows[1].caBefore).toBe(168);
    expect(rows[1].caAfter).toBe(170);
    expect(rows[1].changes[0].clamped).toBe(true);
    expect(rows[1].paAfter).toBe(193);
    expect(rows[1].pendingReadCount).toBe(1);
    expect(rows[1].changes[2]).toMatchObject({
      before: null,
      after: null,
      needsRamRead: true,
    });
  });

  it("generates RAM read requests, parses read responses, and builds clamped RAM write edits", () => {
    const targets: MassEditTargetLike[] = [
      { refKey: "p_10", uid: 10, name: "Player A", ca: 140 },
      { refKey: "p_11", uid: 11, name: "Player B", ca: 190 },
    ];
    const rules: MassEditNumericRule[] = [
      {
        fieldKey: "ca",
        label: "CA",
        sectionGroup: RAM_GROUP_PLAYER,
        path: RAM_PATH_ABILITY,
        name: "Năng lực hiện tại",
        op: "add",
        amount: 20,
        minClamp: 1,
        maxClamp: 200,
      },
      {
        fieldKey: "pace",
        label: "Tốc độ",
        sectionGroup: RAM_GROUP_PLAYER,
        path: "Chỉ số > Chỉ số chính > Chỉ số chính > Thể chất",
        name: "Tốc độ",
        op: "percent",
        amount: 20,
        minClamp: 1,
        maxClamp: 20,
      },
    ];

    // CA is already known on targets -> only pace needs RAM read
    const readReqs = buildMassEditRamReadRequests(targets, rules, undefined, {
      onlyRelative: true,
    });
    expect(readReqs).toHaveLength(2);
    expect(readReqs.every((r) => r.mode === "read" && r.name === "Tốc độ")).toBe(true);

    // Simulate Bridge RAM read response
    const mockReadResults: RamDirectBatchItemResult[] = [
      {
        key: readReqs[0].key,
        ok: true,
        written: false,
        skipped: true,
        fallbackNeeded: false,
        value: "15",
      },
      {
        key: readReqs[1].key,
        ok: true,
        written: false,
        skipped: true,
        fallbackNeeded: false,
        value: "18",
      },
    ];
    const parsedMap = parseMassEditRamReadResults(mockReadResults);
    expect(parsedMap["p_10"]?.pace).toBe(15);
    expect(parsedMap["p_11"]?.pace).toBe(18);

    // Build final write batch
    const { edits, skippedMissingCurrent } = buildRamEditsFromMassRules(
      targets,
      rules,
      parsedMap
    );
    expect(skippedMissingCurrent).toBe(0);
    expect(edits).toHaveLength(4);
    // p_10: CA 140+20=160, Pace round(15*1.2)=18
    expect(edits.find((e) => e.uid === 10 && e.name === "Năng lực hiện tại")?.value).toBe("160");
    expect(edits.find((e) => e.uid === 10 && e.name === "Tốc độ")?.value).toBe("18");
    // p_11: CA 190+20=210->200, Pace round(18*1.2)=22->20
    expect(edits.find((e) => e.uid === 11 && e.name === "Năng lực hiện tại")?.value).toBe("200");
    expect(edits.find((e) => e.uid === 11 && e.name === "Tốc độ")?.value).toBe("20");
    expect(formatMassRuleOperation(rules[0])).toBe("+20");
    expect(formatMassRuleOperation(rules[1])).toBe("+20%");
  });
});
