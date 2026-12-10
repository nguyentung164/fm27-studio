import { describe, expect, it } from "vitest";
import type { BuildANationSnapshot, NationEntry } from "../../types";
import {
  BUILD_A_NATION_PRESETS,
  CLUB_RAM_FIELD_KEYS,
  EMPTY_SCENARIO_STORE,
  buildNationFacilityBatchEdits,
  buildScenarioSnapshot,
  computeLiveVsBaselineDelta,
  computeNationInfraSummary,
  computeNationProgressDelta,
  getSnapshotsForNation,
  matchNationForPreset,
  runWithConcurrency,
  sanitizeScenarioStore,
  type BuildANationClubRow,
} from "../buildANation";

const SAMPLE_NATIONS: NationEntry[] = [
  {
    dbIndex: 90,
    uid: 138,
    name: "Việt Nam",
    shortName: "Việt Nam",
    threeLetter: "VIE",
    reputation: 3800,
    refKey: "n_138_90",
  },
  {
    dbIndex: 105,
    uid: 116,
    name: "Japan",
    shortName: "Japan",
    threeLetter: "JPN",
    reputation: 7200,
    refKey: "n_116_105",
  },
  {
    dbIndex: 145,
    uid: 775,
    name: "Gibraltar",
    shortName: "Gibraltar",
    threeLetter: "GIB",
    reputation: 1500,
    refKey: "n_775_145",
  },
  {
    dbIndex: 158,
    uid: 785,
    name: "Norway",
    shortName: "Norway",
    threeLetter: "NOR",
    reputation: 6800,
    refKey: "n_785_158",
  },
];

const SAMPLE_CLUBS: BuildANationClubRow[] = [
  {
    refKey: "c_1001_10",
    uid: 1001,
    dbIndex: 10,
    name: "Hà Nội FC",
    reputation: 4600,
    balance: 6_000_000,
    trainingFacilities: 14,
    youthFacilities: 13,
    juniorCoaching: 15,
    youthRecruitment: 16,
    loadedRam: true,
  },
  {
    refKey: "c_1002_11",
    uid: 1002,
    dbIndex: 11,
    name: "Thể Công - Viettel",
    reputation: 4400,
    balance: 18_000_000,
    trainingFacilities: 17,
    youthFacilities: 16,
    juniorCoaching: 16,
    youthRecruitment: 17,
    loadedRam: true,
  },
  {
    refKey: "c_1003_12",
    uid: 1003,
    dbIndex: 12,
    name: "Hoàng Anh Gia Lai",
    reputation: 4100,
    balance: 2_500_000,
    trainingFacilities: 11,
    youthFacilities: 14,
    juniorCoaching: 12,
    youthRecruitment: 10,
    loadedRam: true,
  },
];

describe("buildANation utilities", () => {
  it("exposes 4 iconic presets and matches Vietnamese/English nation entries", () => {
    expect(BUILD_A_NATION_PRESETS).toHaveLength(4);
    expect(EMPTY_SCENARIO_STORE).toEqual({ snapshots: [] });

    const vietnam = BUILD_A_NATION_PRESETS.find((p) => p.shortLabel === "Việt Nam");
    const japan = BUILD_A_NATION_PRESETS.find((p) => p.shortLabel === "Nhật Bản");
    const gibraltar = BUILD_A_NATION_PRESETS.find((p) => p.shortLabel === "Gibraltar");
    const norway = BUILD_A_NATION_PRESETS.find((p) => p.shortLabel === "Na Uy");

    expect(vietnam?.targets).toEqual({
      trainingFacilities: 16,
      youthFacilities: 16,
      juniorCoaching: 16,
      youthRecruitment: 16,
    });
    expect(japan?.targets.trainingFacilities).toBe(18);
    expect(gibraltar?.targets.trainingFacilities).toBe(15);
    expect(norway?.targets.trainingFacilities).toBe(18);

    expect(matchNationForPreset(SAMPLE_NATIONS, vietnam!)?.uid).toBe(138);
    expect(matchNationForPreset(SAMPLE_NATIONS, japan!)?.uid).toBe(116);
    expect(matchNationForPreset(SAMPLE_NATIONS, gibraltar!)?.uid).toBe(775);
    expect(matchNationForPreset(SAMPLE_NATIONS, norway!)?.uid).toBe(785);
  });

  it("returns zeroed summary for an empty club list", () => {
    expect(computeNationInfraSummary([])).toEqual({
      clubsLoaded: 0,
      avgTraining: 0,
      avgYouth: 0,
      avgJuniorCoaching: 0,
      avgYouthRecruitment: 0,
      avgReputation: 0,
      totalBalance: 0,
    });
  });

  it("computes accurate infrastructure averages, avgReputation, and totalBalance", () => {
    const summary = computeNationInfraSummary([
      ...SAMPLE_CLUBS,
      {
        refKey: "c_1004_13",
        uid: 1004,
        name: "Unloaded Club",
        reputation: 2900,
        balance: -500_000,
        loadedRam: false,
      },
    ]);

    expect(summary.clubsLoaded).toBe(3);
    // (14 + 17 + 11) / 3 = 14.0
    expect(summary.avgTraining).toBe(14);
    // (13 + 16 + 14) / 3 = 14.333 -> 14.3
    expect(summary.avgYouth).toBe(14.3);
    // (15 + 16 + 12) / 3 = 14.333 -> 14.3
    expect(summary.avgJuniorCoaching).toBe(14.3);
    // (16 + 17 + 10) / 3 = 14.333 -> 14.3
    expect(summary.avgYouthRecruitment).toBe(14.3);
    // (4600 + 4400 + 4100 + 2900) / 4 = 4000
    expect(summary.avgReputation).toBe(4000);
    // 6M + 18M + 2.5M - 0.5M = 26M
    expect(summary.totalBalance).toBe(26_000_000);
  });

  it("generates exact verified Extended RAM keys with enforce_min mode and skips clubs already at/above target", () => {
    const edits = buildNationFacilityBatchEdits(SAMPLE_CLUBS, {
      trainingFacilities: 16,
      youthFacilities: 16,
      juniorCoaching: 16,
      youthRecruitment: 16,
      balanceFloor: 15_000_000,
    });

    // Every emitted field must be a verified ExtendedRamFieldRegistry key for "club"
    const verifiedClubKeys = new Set<string>(Object.values(CLUB_RAM_FIELD_KEYS));
    for (const e of edits) {
      expect(verifiedClubKeys.has(e.field)).toBe(true);
      expect(e.mode).toBe("enforce_min");
    }

    // Club 1002 already has TRN=17, YTH=16, JC=16, YR=17, balance=18M -> ZERO edits!
    expect(edits.filter((e) => e.uid === 1002)).toHaveLength(0);

    // Club 1001 already has YR=16 -> should skip youth_recruitment, emit TRN, YTH, JC, balance
    const c1001Fields = edits
      .filter((e) => e.uid === 1001)
      .map((e) => e.field)
      .sort();
    expect(c1001Fields).toEqual([
      "balance",
      "junior_coaching",
      "training_facilities",
      "youth_facilities",
    ]);

    // Club 1003 needs all 4 facilities + balance
    const c1003Fields = edits
      .filter((e) => e.uid === 1003)
      .map((e) => e.field)
      .sort();
    expect(c1003Fields).toEqual([
      "balance",
      "junior_coaching",
      "training_facilities",
      "youth_facilities",
      "youth_recruitment",
    ]);
  });

  it("clamps facility targets to 1..20, skips invalid UIDs and non-positive balanceFloor", () => {
    const edits = buildNationFacilityBatchEdits(
      [
        {
          refKey: "c_bad",
          uid: 0,
          name: "Invalid",
          trainingFacilities: 5,
        },
        {
          refKey: "c_2001_5",
          uid: 2001,
          dbIndex: 5,
          name: "Test FC",
          trainingFacilities: 10,
          balance: 100_000,
        },
      ],
      {
        trainingFacilities: 25,
        balanceFloor: 0,
      }
    );

    expect(edits).toHaveLength(1);
    expect(edits[0]).toEqual({
      key: "club:2001:training_facilities",
      uid: 2001,
      dbIndex: 5,
      field: "training_facilities",
      value: 20,
      mode: "enforce_min",
    });
  });

  it("handles reputationBoost with 10,000 cap and add fallback when current reputation is unknown", () => {
    const edits = buildNationFacilityBatchEdits(
      [
        { refKey: "c_1", uid: 1, name: "Mid Club", reputation: 9500 },
        { refKey: "c_2", uid: 2, name: "Max Club", reputation: 10000 },
        { refKey: "c_3", uid: 3, name: "Unknown Rep Club" },
      ],
      { reputationBoost: 1000 }
    );

    expect(edits).toEqual([
      {
        key: "club:1:reputation",
        uid: 1,
        field: "reputation",
        value: 10000,
        mode: "enforce_min",
      },
      {
        key: "club:3:reputation",
        uid: 3,
        field: "reputation",
        value: 1000,
        mode: "add",
      },
    ]);
  });

  it("builds a complete BuildANationSnapshot from live clubs and newgen stats", () => {
    const snap = buildScenarioSnapshot({
      id: "snap-1",
      saveGuid: 999111,
      nationUid: 138,
      nationRefKey: "n_138_90",
      nationName: "Việt Nam",
      capturedDate: "2027-06-01",
      capturedAt: "2027-06-01T10:00:00.000Z",
      clubs: SAMPLE_CLUBS,
      domesticNewgenCount: 24,
      avgTopNewgenPa: 148.66,
      notes: "  Kết thúc mùa giải đầu tiên  ",
    });

    expect(snap).toEqual({
      id: "snap-1",
      saveGuid: 999111,
      nationUid: 138,
      nationRefKey: "n_138_90",
      nationName: "Việt Nam",
      capturedDate: "2027-06-01",
      capturedAt: "2027-06-01T10:00:00.000Z",
      clubsTracked: 3,
      avgTrainingFacilities: 14,
      avgYouthFacilities: 14.3,
      avgJuniorCoaching: 14.3,
      avgYouthRecruitment: 14.3,
      domesticNewgenCount: 24,
      avgTopNewgenPa: 148.7,
      notes: "Kết thúc mùa giải đầu tiên",
    });
  });

  it("computes progress delta between earliest and latest snapshots for the same saveGuid and nationUid", () => {
    const snapshots: BuildANationSnapshot[] = [
      {
        id: "s-late",
        saveGuid: 42,
        nationUid: 138,
        nationRefKey: "n_138_90",
        nationName: "Việt Nam",
        capturedDate: "2030-06-01",
        capturedAt: "2030-06-01T00:00:00.000Z",
        clubsTracked: 20,
        avgTrainingFacilities: 16.5,
        avgYouthFacilities: 16.2,
        avgJuniorCoaching: 17.0,
        avgYouthRecruitment: 16.8,
        domesticNewgenCount: 38,
        avgTopNewgenPa: 164.5,
      },
      {
        id: "s-other-nation",
        saveGuid: 42,
        nationUid: 116,
        nationRefKey: "n_116_105",
        nationName: "Japan",
        capturedDate: "2026-06-01",
        capturedAt: "2026-06-01T00:00:00.000Z",
        clubsTracked: 20,
        avgTrainingFacilities: 18,
        avgYouthFacilities: 18,
        avgJuniorCoaching: 18,
        avgYouthRecruitment: 18,
        domesticNewgenCount: 40,
        avgTopNewgenPa: 170,
      },
      {
        id: "s-other-save",
        saveGuid: 99,
        nationUid: 138,
        nationRefKey: "n_138_90",
        nationName: "Việt Nam",
        capturedDate: "2025-06-01",
        capturedAt: "2025-06-01T00:00:00.000Z",
        clubsTracked: 10,
        avgTrainingFacilities: 5,
        avgYouthFacilities: 5,
        avgJuniorCoaching: 5,
        avgYouthRecruitment: 5,
        domesticNewgenCount: 5,
        avgTopNewgenPa: 110,
      },
      {
        id: "s-early",
        saveGuid: 42,
        nationUid: 138,
        nationRefKey: "n_138_90",
        nationName: "Việt Nam",
        capturedDate: "2026-07-01",
        capturedAt: "2026-07-01T00:00:00.000Z",
        clubsTracked: 16,
        avgTrainingFacilities: 11.2,
        avgYouthFacilities: 10.5,
        avgJuniorCoaching: 12.0,
        avgYouthRecruitment: 11.3,
        domesticNewgenCount: 15,
        avgTopNewgenPa: 138.2,
      },
    ];

    const delta = computeNationProgressDelta(snapshots, {
      saveGuid: 42,
      nationUid: 138,
    });

    expect(delta).not.toBeNull();
    expect(delta?.hasBaseline).toBe(true);
    expect(delta?.snapshotCount).toBe(2);
    expect(delta?.earliest.id).toBe("s-early");
    expect(delta?.latest.id).toBe("s-late");
    expect(delta?.deltaTraining).toBe(5.3);
    expect(delta?.deltaYouth).toBe(5.7);
    expect(delta?.deltaJuniorCoaching).toBe(5);
    expect(delta?.deltaYouthRecruitment).toBe(5.5);
    expect(delta?.deltaNewgenCount).toBe(23);
    expect(delta?.deltaAvgTopNewgenPa).toBe(26.3);
    expect(delta?.deltaClubsTracked).toBe(4);

    // Without explicit filter, defaults to latest snapshot's (saveGuid, nationUid) -> (42, 138)
    const autoDelta = computeNationProgressDelta(snapshots);
    expect(autoDelta?.earliest.id).toBe("s-early");
    expect(autoDelta?.latest.id).toBe("s-late");
    expect(getSnapshotsForNation(snapshots, 42, 138).map((s) => s.id)).toEqual([
      "s-early",
      "s-late",
    ]);
  });

  it("handles empty and single-snapshot progress deltas plus live-vs-baseline delta", () => {
    expect(computeNationProgressDelta([])).toBeNull();

    const baseline = buildScenarioSnapshot({
      id: "only-one",
      saveGuid: 7,
      nationUid: 775,
      nationRefKey: "n_775_145",
      nationName: "Gibraltar",
      capturedDate: "2026-08-01",
      capturedAt: "2026-08-01T00:00:00.000Z",
      clubs: [
        {
          refKey: "c_1",
          uid: 1,
          name: "Lincoln Red Imps",
          trainingFacilities: 10,
          youthFacilities: 9,
          juniorCoaching: 8,
          youthRecruitment: 7,
          loadedRam: true,
        },
      ],
    });

    const singleDelta = computeNationProgressDelta([baseline]);
    expect(singleDelta?.hasBaseline).toBe(false);
    expect(singleDelta?.deltaTraining).toBe(0);

    const liveDelta = computeLiveVsBaselineDelta(
      {
        clubsLoaded: 1,
        avgTraining: 14.5,
        avgYouth: 12.0,
        avgJuniorCoaching: 8.0,
        avgYouthRecruitment: 6.5,
        avgReputation: 3000,
        totalBalance: 1_000_000,
      },
      baseline
    );
    expect(liveDelta).toEqual({
      deltaTraining: 4.5,
      deltaYouth: 3,
      deltaJuniorCoaching: 0,
      deltaYouthRecruitment: -0.5,
    });
  });

  it("sanitizes invalid or corrupted ScenarioStore payloads safely", () => {
    expect(sanitizeScenarioStore(null)).toEqual({ snapshots: [] });
    expect(sanitizeScenarioStore("corrupt")).toEqual({ snapshots: [] });
    expect(sanitizeScenarioStore([1, 2, 3])).toEqual({ snapshots: [] });

    const sanitized = sanitizeScenarioStore({
      targetNationRefKey: "  n_138_90 ",
      targetNationName: " Việt Nam ",
      targetNationUid: 138.9,
      snapshots: [
        null,
        { id: "", nationUid: 138, nationName: "No ID" },
        { id: "bad-uid", nationUid: -5, nationName: "Bad UID" },
        {
          id: "snap-b",
          saveGuid: 10,
          nationUid: 138,
          nationRefKey: "n_138_90",
          nationName: "Việt Nam",
          capturedDate: "2028-06-01",
          capturedAt: "2028-06-01T00:00:00.000Z",
          clubsTracked: -3,
          avgTrainingFacilities: 99,
          avgYouthFacilities: -4,
          avgJuniorCoaching: 15.24,
          avgYouthRecruitment: 14.66,
          domesticNewgenCount: 12,
          avgTopNewgenPa: 250,
          notes: "  Note  ",
        },
        {
          // Duplicate id should be dropped
          id: "snap-b",
          saveGuid: 10,
          nationUid: 138,
          nationRefKey: "n_138_90",
          nationName: "Duplicate",
          capturedDate: "2029-06-01",
          capturedAt: "2029-06-01T00:00:00.000Z",
        },
        {
          id: "snap-a",
          saveGuid: 10,
          nationUid: 138,
          nationRefKey: "n_138_90",
          nationName: "Việt Nam",
          capturedDate: "2026-06-01",
          capturedAt: "2026-06-01T00:00:00.000Z",
          clubsTracked: 14,
          avgTrainingFacilities: 11,
          avgYouthFacilities: 10,
          avgJuniorCoaching: 12,
          avgYouthRecruitment: 11,
          domesticNewgenCount: 8,
          avgTopNewgenPa: 130,
        },
      ],
    });

    expect(sanitized.targetNationRefKey).toBe("n_138_90");
    expect(sanitized.targetNationName).toBe("Việt Nam");
    expect(sanitized.targetNationUid).toBe(138);
    expect(sanitized.snapshots.map((s) => s.id)).toEqual(["snap-a", "snap-b"]);
    expect(sanitized.snapshots[1]).toMatchObject({
      clubsTracked: 0,
      avgTrainingFacilities: 20,
      avgYouthFacilities: 0,
      avgJuniorCoaching: 15.2,
      avgYouthRecruitment: 14.7,
      avgTopNewgenPa: 200,
      notes: "Note",
    });
  });

  it("enforces strict concurrency cap of 4 in runWithConcurrency while preserving order", async () => {
    let inFlight = 0;
    let peakInFlight = 0;
    const inputs = Array.from({ length: 14 }, (_, i) => i + 1);

    const results = await runWithConcurrency(inputs, 4, async (n) => {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 4));
      inFlight -= 1;
      return n * 10;
    });

    expect(peakInFlight).toBeLessThanOrEqual(4);
    expect(peakInFlight).toBeGreaterThan(1);
    expect(results).toEqual(inputs.map((n) => n * 10));
  });
});
