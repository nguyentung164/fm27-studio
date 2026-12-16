import { describe, expect, it } from "vitest";
import {
  AUTO_SIM_PRESETS,
  DEFAULT_AUTO_SIM_CONFIG,
  addDaysToIsoDate,
  computeAutoSimProgressPct,
  computeTargetSummary,
  countActiveAutoPolicies,
  countActiveBuffs,
  countActiveStopTriggers,
  daysBetweenIso,
  describeSimFlowState,
  formatIsoDateVi,
  getAutoSimPresetById,
  prepareAutoPilotStartPayload,
  sanitizeAutoSimConfig,
} from "../autoSim";

describe("autoSim utilities & presets", () => {
  it("defaults all Pre-Match Studio Buffs and Auto-Save Checkpoint to OFF for safe gameplay", () => {
    expect(DEFAULT_AUTO_SIM_CONFIG.buffHealTeam).toBe(false);
    expect(DEFAULT_AUTO_SIM_CONFIG.buffMaxFitness).toBe(false);
    expect(DEFAULT_AUTO_SIM_CONFIG.buffRemoveBans).toBe(false);
    expect(DEFAULT_AUTO_SIM_CONFIG.buffMaxMorale).toBe(false);
    expect(DEFAULT_AUTO_SIM_CONFIG.autoSaveBeforeStart).toBe(false);
    expect(countActiveBuffs(DEFAULT_AUTO_SIM_CONFIG)).toBe(0);
  });

  it("ensures none of the 4 built-in presets secretly enables cheat buffs or auto-save overwrite", () => {
    expect(AUTO_SIM_PRESETS).toHaveLength(4);
    for (const preset of AUTO_SIM_PRESETS) {
      const merged = sanitizeAutoSimConfig({ ...DEFAULT_AUTO_SIM_CONFIG, ...preset.patch });
      expect(countActiveBuffs(merged)).toBe(0);
      expect(merged.autoSaveBeforeStart).toBe(false);
    }
    expect(getAutoSimPresetById("smart_season")?.patch.stopBeforeBigMatch).toBe(true);
    expect(getAutoSimPresetById("unattended_fast")?.patch.unknownTaskFallback).toBe("holiday_1day");
    expect(getAutoSimPresetById("holiday_pro")?.patch.mode).toBe("holiday");
  });

  it("sanitizes and clamps out-of-range numeric fields safely", () => {
    const clean = sanitizeAutoSimConfig({
      targetDays: 99999,
      targetMatches: -5,
      keyPlayerMinCa: 999,
      autoSaveEveryMatches: 120,
      matchPlanIndex: -99,
    });
    expect(clean.targetDays).toBe(1825);
    expect(clean.targetMatches).toBe(1);
    expect(clean.keyPlayerMinCa).toBe(200);
    expect(clean.autoSaveEveryMatches).toBe(50);
    expect(clean.matchPlanIndex).toBe(-1);

    // Holiday mode must coerce unsupported stopMode="matches" back to "days"
    const holCoerced = sanitizeAutoSimConfig({
      mode: "holiday",
      stopMode: "matches",
      matchPlanIndex: 512,
    });
    expect(holCoerced.stopMode).toBe("days");
    expect(holCoerced.matchPlanIndex).toBe(512);
  });

  it("computes ISO date arithmetic, progress percentage, and Vietnamese date formatting accurately", () => {
    expect(addDaysToIsoDate("2026-11-01", 7)).toBe("2026-11-08");
    expect(addDaysToIsoDate("2026-12-30", 5)).toBe("2027-01-04");
    expect(addDaysToIsoDate("", 7)).toBe("");
    expect(daysBetweenIso("2026-11-01", "2026-11-11")).toBe(10);
    expect(computeAutoSimProgressPct({ stopMode: "days", targetDays: 10 }, "2026-11-01", "2026-11-06", 5, 0)).toBe(50);
    expect(computeAutoSimProgressPct({ stopMode: "matches", targetMatches: 4 }, "2026-11-01", "2026-11-15", 14, 3)).toBe(75);
    expect(computeAutoSimProgressPct({ stopMode: "indefinite" }, "2026-11-01", "2026-11-15", 14, 3)).toBeNull();
    expect(formatIsoDateVi("2026-11-08")).toBe("08/11/2026");
    expect(formatIsoDateVi("")).toBe("—");
  });

  it("produces clear Vietnamese target summaries for every stop mode", () => {
    expect(
      computeTargetSummary("2026-11-01", { ...DEFAULT_AUTO_SIM_CONFIG, stopMode: "days", targetDays: 14 })
    ).toBe("+14 ngày (tới 15/11/2026)");
    expect(
      computeTargetSummary("2026-11-01", { ...DEFAULT_AUTO_SIM_CONFIG, stopMode: "matches", targetMatches: 5 })
    ).toBe("Mô phỏng 5 trận đấu");
    expect(
      computeTargetSummary("2026-11-01", { ...DEFAULT_AUTO_SIM_CONFIG, stopMode: "next_match_before" })
    ).toBe("Dừng ngay trước trận tiếp theo");
    expect(
      computeTargetSummary("2026-11-01", { ...DEFAULT_AUTO_SIM_CONFIG, stopMode: "end_of_season" })
    ).toBe("Tới cuối mùa giải (01/06)");
  });

  it("describes live flow states accurately including submit_team instant result readiness", () => {
    const submit = describeSimFlowState("submit_team", "SubmitTeam", "Nộp đội hình");
    expect(submit.canInstantResult).toBe(true);
    expect(submit.tone).toBe("amber");

    const press = describeSimFlowState("press_conference", "NeedAction", "Cần phản hồi", "Họp báo trước trận");
    expect(press.canQuickContinue).toBe(false);
    expect(press.detail).toContain("Họp báo");

    const hol = describeSimFlowState("holiday", "OnHoliday");
    expect(hol.tone).toBe("violet");
    expect(hol.canQuickContinue).toBe(false);

    const ready = describeSimFlowState("can_continue", "Messages", "Tiếp tục");
    expect(ready.canQuickContinue).toBe(true);
    expect(ready.tone).toBe("emerald");

    const penalties = describeSimFlowState("penalty_takers", "PenaltyTakers");
    expect(penalties.canQuickContinue).toBe(false);
    expect(penalties.tone).toBe("rose");

    const noHuman = describeSimFlowState("no_human_manager", "NeedHumanManager");
    expect(noHuman.canQuickContinue).toBe(false);
    expect(noHuman.tone).toBe("rose");

    const disabled = describeSimFlowState("disabled", "Disabled");
    expect(disabled.canQuickContinue).toBe(false);
    expect(disabled.tone).toBe("sky");

    const injury = describeSimFlowState("injury_treatment", "NeedAction", "Xử lý chấn thương", "Amad chấn thương");
    expect(injury.canQuickContinue).toBe(false);
    expect(injury.tone).toBe("amber");
    expect(injury.detail).toContain("Amad");
  });

  it("counts active buffs, triggers, and auto policies accurately", () => {
    const cfg = sanitizeAutoSimConfig({
      ...DEFAULT_AUTO_SIM_CONFIG,
      buffHealTeam: true,
      buffMaxFitness: true,
      stopBeforeBigMatch: true,
      stopOnKeyInjury: true,
      stopOnTransferOffer: true,
      stopOnYouthIntake: true,
    });
    expect(countActiveBuffs(cfg)).toBe(2);
    expect(countActiveStopTriggers(cfg)).toBe(4);
    expect(countActiveAutoPolicies(cfg)).toBeGreaterThanOrEqual(7);
  });

  it("prepares topbar 1-click Auto-Pilot start payload and guards stale date targets", () => {
    const daysPrep = prepareAutoPilotStartPayload(
      { stopMode: "days", targetDays: 10, targetDate: "2025-01-01" },
      "2026-11-05"
    );
    expect(daysPrep.ok).toBe(true);
    if (daysPrep.ok) {
      expect(daysPrep.payload.targetDate).toBe("2026-11-15");
      expect(daysPrep.summary).toContain("+10 ngày");
    }

    const staleDate = prepareAutoPilotStartPayload(
      { stopMode: "date", targetDate: "2026-11-01" },
      "2026-11-05"
    );
    expect(staleDate.ok).toBe(false);
    if (!staleDate.ok) {
      expect(staleDate.needsConfig).toBe(true);
    }

    const validDate = prepareAutoPilotStartPayload(
      { stopMode: "date", targetDate: "2026-12-01" },
      "2026-11-05"
    );
    expect(validDate.ok).toBe(true);
    if (validDate.ok) {
      expect(validDate.payload.targetDate).toBe("2026-12-01");
    }
  });
});
