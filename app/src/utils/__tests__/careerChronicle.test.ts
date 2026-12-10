import { describe, expect, it } from "vitest";
import type {
  CareerChronicleStore,
  SaveChallengeItem,
  SeasonArchiveRecord,
  SquadPlayer,
  TrophyEntry,
} from "../../types";
import {
  CHALLENGE_TEMPLATES,
  EMPTY_CHRONICLE_STORE,
  buildSeasonArchiveFromLiveState,
  computeCareerEvolutionMetrics,
  createChallengesFromTemplate,
  deriveSeasonLabelFromGameDate,
  getChronicleForSave,
  parseWeeklyWageNumber,
  sanitizeChronicleStore,
} from "../careerChronicle";

function makePlayer(overrides: Partial<SquadPlayer> = {}): SquadPlayer {
  return {
    refKey: "p_1",
    uid: 1,
    name: "Test Player",
    sortName: "Player, Test",
    ca: 140,
    pa: 165,
    height: 180,
    squadNumber: 10,
    position: "AMC",
    age: 23,
    wage: "£80,000 p/w",
    ...overrides,
  };
}

describe("careerChronicle — Season Archive, Trophy Room, Diary & Challenges", () => {
  describe("EMPTY_CHRONICLE_STORE & CHALLENGE_TEMPLATES", () => {
    it("exports an empty chronicle store with all four collections", () => {
      expect(EMPTY_CHRONICLE_STORE).toEqual({
        seasons: [],
        trophies: [],
        diary: [],
        challenges: [],
      });
    });

    it("includes all 6 iconic FM challenge templates with milestones", () => {
      const titles = CHALLENGE_TEMPLATES.map((t) => t.title);
      expect(titles).toContain("Youth Academy Only");
      expect(titles).toContain("Invincibles (Bất bại cả mùa)");
      expect(titles).toContain("Ăn 3 Lịch sử (Treble)");
      expect(titles).toContain("Pentagon Challenge (5 Châu lục)");
      expect(titles).toContain("Sir Alex Ferguson Challenge");
      expect(titles).toContain("Từ hạng thấp lên Vô địch QG");
      expect(CHALLENGE_TEMPLATES.length).toBeGreaterThanOrEqual(6);

      for (const tpl of CHALLENGE_TEMPLATES) {
        expect(tpl.id).toBeTruthy();
        expect(tpl.description.length).toBeGreaterThan(10);
        expect(tpl.milestones.length).toBeGreaterThanOrEqual(2);
      }
    });
  });

  describe("deriveSeasonLabelFromGameDate", () => {
    it("maps August and May of the same campaign to identical YYYY/YY label", () => {
      expect(deriveSeasonLabelFromGameDate("2026-08-15")).toBe("2026/27");
      expect(deriveSeasonLabelFromGameDate("2027-05-20")).toBe("2026/27");
    });

    it("handles the exact June 30 / July 1 European season rollover boundary", () => {
      expect(deriveSeasonLabelFromGameDate("2027-06-30")).toBe("2026/27");
      expect(deriveSeasonLabelFromGameDate("2027-07-01")).toBe("2027/28");
      expect(deriveSeasonLabelFromGameDate("2027-01-01")).toBe("2026/27");
      expect(deriveSeasonLabelFromGameDate("2027-12-31")).toBe("2027/28");
    });

    it("formats century rollover cleanly (2099/00)", () => {
      expect(deriveSeasonLabelFromGameDate("2099-09-10")).toBe("2099/00");
      expect(deriveSeasonLabelFromGameDate("2100-04-12")).toBe("2099/00");
    });

    it("supports DD/MM/YYYY, English/Vietnamese month strings, and already-formatted labels", () => {
      expect(deriveSeasonLabelFromGameDate("15/08/2026")).toBe("2026/27");
      expect(deriveSeasonLabelFromGameDate("20/05/2027")).toBe("2026/27");
      expect(deriveSeasonLabelFromGameDate("15 Aug 2026")).toBe("2026/27");
      expect(deriveSeasonLabelFromGameDate("20 May 2027")).toBe("2026/27");
      expect(deriveSeasonLabelFromGameDate("15 Thg 8 2028")).toBe("2028/29");
      expect(deriveSeasonLabelFromGameDate("2025/26")).toBe("2025/26");
    });

    it("falls back to a valid YYYY/YY format when gameDate is missing or invalid", () => {
      expect(deriveSeasonLabelFromGameDate(undefined)).toMatch(/^\d{4}\/\d{2}$/);
      expect(deriveSeasonLabelFromGameDate("")).toMatch(/^\d{4}\/\d{2}$/);
      expect(deriveSeasonLabelFromGameDate("not-a-date")).toMatch(
        /^\d{4}\/\d{2}$/
      );
    });
  });

  describe("parseWeeklyWageNumber & buildSeasonArchiveFromLiveState", () => {
    it("parses numeric and formatted weekly wage strings cleanly", () => {
      expect(parseWeeklyWageNumber(150_000)).toBe(150_000);
      expect(parseWeeklyWageNumber("£150,000 p/w")).toBe(150_000);
      expect(parseWeeklyWageNumber("€1.2M/w")).toBe(1_200_000);
      expect(parseWeeklyWageNumber("85.5K")).toBe(85_500);
      expect(parseWeeklyWageNumber("—")).toBe(0);
      expect(parseWeeklyWageNumber(undefined)).toBe(0);
    });

    it("computes averages, total weekly wage, and top 5 players sorted by CA desc", () => {
      const squad: SquadPlayer[] = [
        makePlayer({ uid: 1, refKey: "p_1", name: "Star C", ca: 160, pa: 170, age: 25, wage: "£120,000 p/w", position: "MC" }),
        makePlayer({ uid: 2, refKey: "p_2", name: "Star A", ca: 180, pa: 190, age: 24, wage: 250_000, position: "ST" }),
        makePlayer({ uid: 3, refKey: "p_3", name: "Youth F", ca: 110, pa: 175, age: 18, wage: "15K", position: "RW" }),
        makePlayer({ uid: 4, refKey: "p_4", name: "Star B", ca: 175, pa: 185, age: 27, wage: "£200K/w", position: "DC" }),
        makePlayer({ uid: 5, refKey: "p_5", name: "Star D", ca: 155, pa: 165, age: 22, wage: "£90,000 mỗi tuần", position: "GK" }),
        makePlayer({ uid: 6, refKey: "p_6", name: "Star E", ca: 155, pa: 180, age: 20, wage: "£75,000 p/w", position: "AMR" }),
        makePlayer({ uid: 7, refKey: "p_7", name: "Backup G", ca: 130, pa: 140, age: 29, wage: "£50,000 p/w", position: "DL" }),
      ];

      const record = buildSeasonArchiveFromLiveState({
        saveGuid: 998877,
        gameDate: "2027-05-24",
        clubName: "Arsenal",
        clubUid: 602,
        managerName: "Mikel Arteta",
        squad,
        clubBalance: 145_000_000,
        transferBudget: 82_000_000,
        leaguePosition: "#1 Vô địch",
        notes: "Mùa giải bất bại ấn tượng",
      });

      expect(record.saveGuid).toBe(998877);
      expect(record.seasonLabel).toBe("2026/27");
      expect(record.capturedDate).toBe("2027-05-24");
      expect(record.clubName).toBe("Arsenal");
      expect(record.clubUid).toBe(602);
      expect(record.managerName).toBe("Mikel Arteta");
      expect(record.squadCount).toBe(7);
      expect(record.avgCa).toBe(152.1); // 1065 / 7 = 152.14 -> 152.1
      expect(record.avgPa).toBe(172.1); // 1205 / 7 = 172.14 -> 172.1
      expect(record.avgAge).toBe(23.6); // 165 / 7 = 23.57 -> 23.6
      expect(record.totalWeeklyWage).toBe(800_000);
      expect(record.clubBalance).toBe(145_000_000);
      expect(record.transferBudget).toBe(82_000_000);
      expect(record.leaguePosition).toBe("#1 Vô địch");
      expect(record.notes).toBe("Mùa giải bất bại ấn tượng");

      expect(record.topPlayers).toHaveLength(5);
      expect(record.topPlayers.map((p) => p.name)).toEqual([
        "Star A",
        "Star B",
        "Star C",
        "Star E", // tied CA 155, higher PA 180 > 165
        "Star D",
      ]);
    });

    it("handles an empty squad safely with zeroed metrics", () => {
      const record = buildSeasonArchiveFromLiveState({
        saveGuid: 1234,
        gameDate: "2026-08-10",
        clubName: "V.League FC",
        squad: [],
      });

      expect(record.seasonLabel).toBe("2026/27");
      expect(record.squadCount).toBe(0);
      expect(record.avgCa).toBe(0);
      expect(record.avgPa).toBe(0);
      expect(record.avgAge).toBe(0);
      expect(record.totalWeeklyWage).toBe(0);
      expect(record.topPlayers).toEqual([]);
    });
  });

  describe("sanitizeChronicleStore", () => {
    it("returns an empty store for null, undefined, primitives, or arrays", () => {
      expect(sanitizeChronicleStore(null)).toEqual(EMPTY_CHRONICLE_STORE);
      expect(sanitizeChronicleStore(undefined)).toEqual(EMPTY_CHRONICLE_STORE);
      expect(sanitizeChronicleStore("corrupt")).toEqual(EMPTY_CHRONICLE_STORE);
      expect(sanitizeChronicleStore([1, 2, 3])).toEqual(EMPTY_CHRONICLE_STORE);
    });

    it("filters broken records, deduplicates IDs, and normalizes invalid enums/numbers", () => {
      const dirty = {
        seasons: [
          null,
          { id: "", seasonLabel: "2026/27", clubName: "Missing ID" },
          {
            id: "s1",
            saveGuid: 42.9,
            seasonLabel: "2026/27",
            capturedDate: "2027-05-20",
            capturedAt: "2027-05-20T12:00:00Z",
            clubName: "FC Porto",
            squadCount: 25,
            avgCa: 145.67,
            avgPa: Number.NaN,
            avgAge: 24.33,
            clubBalance: Number.POSITIVE_INFINITY,
            topPlayers: [
              null,
              { uid: 7, refKey: "p_7", name: "Diogo", position: "GK", ca: 162, pa: 175 },
            ],
          },
          {
            id: "s1", // duplicate ID should be dropped
            saveGuid: 42,
            seasonLabel: "2099/00",
            clubName: "Duplicate",
          },
        ],
        trophies: [
          {
            id: "t1",
            saveGuid: 42,
            seasonLabel: "2026/27",
            competitionName: "Liga Portugal",
            clubName: "FC Porto",
            tier: "unknown_bogus_tier",
          },
          { id: "t_invalid", competitionName: "" },
        ],
        diary: [
          {
            id: "d1",
            saveGuid: 42,
            gameDate: "2026-09-01",
            createdAt: "2026-09-01T00:00:00Z",
            title: "Ký siêu sao",
            category: "invalid_cat",
            body: "Thương vụ kỷ lục",
          },
        ],
        challenges: [
          {
            id: "c1",
            saveGuid: 42,
            templateId: "",
            title: "Win UCL",
            description: "Lift big ears",
            completed: 1,
            completedDate: "2027-05-30",
          },
        ],
      };

      const clean = sanitizeChronicleStore(dirty);

      expect(clean.seasons).toHaveLength(1);
      expect(clean.seasons[0].saveGuid).toBe(42);
      expect(clean.seasons[0].avgCa).toBe(145.7);
      expect(clean.seasons[0].avgPa).toBe(0);
      expect(clean.seasons[0].clubBalance).toBeUndefined();
      expect(clean.seasons[0].topPlayers).toHaveLength(1);

      expect(clean.trophies).toHaveLength(1);
      expect(clean.trophies[0].tier).toBe("other");

      expect(clean.diary).toHaveLength(1);
      expect(clean.diary[0].category).toBe("note");

      expect(clean.challenges).toHaveLength(1);
      expect(clean.challenges[0].templateId).toBe("custom");
      expect(clean.challenges[0].completed).toBe(true);
      expect(clean.challenges[0].completedDate).toBe("2027-05-30");
    });
  });

  describe("getChronicleForSave", () => {
    const store: CareerChronicleStore = {
      seasons: [
        {
          id: "s2",
          saveGuid: 100,
          seasonLabel: "2028/29",
          capturedDate: "2029-05-20",
          capturedAt: "2029-05-20T10:00:00Z",
          clubName: "Club A",
          squadCount: 25,
          avgCa: 155,
          avgPa: 170,
          avgAge: 24,
          topPlayers: [],
        },
        {
          id: "s_other",
          saveGuid: 200,
          seasonLabel: "2026/27",
          capturedDate: "2027-05-20",
          capturedAt: "2027-05-20T10:00:00Z",
          clubName: "Club B",
          squadCount: 22,
          avgCa: 120,
          avgPa: 135,
          avgAge: 26,
          topPlayers: [],
        },
        {
          id: "s1",
          saveGuid: 100,
          seasonLabel: "2026/27",
          capturedDate: "2027-05-20",
          capturedAt: "2027-05-20T10:00:00Z",
          clubName: "Club A",
          squadCount: 24,
          avgCa: 140,
          avgPa: 162,
          avgAge: 25.5,
          topPlayers: [],
        },
      ],
      trophies: [
        {
          id: "t2",
          saveGuid: 100,
          seasonLabel: "2028/29",
          competitionName: "Champions League",
          clubName: "Club A",
          tier: "continental",
        },
        {
          id: "t1",
          saveGuid: 100,
          seasonLabel: "2026/27",
          competitionName: "Premier League",
          clubName: "Club A",
          tier: "domestic_league",
        },
        {
          id: "t_other",
          saveGuid: 200,
          seasonLabel: "2026/27",
          competitionName: "FA Cup",
          clubName: "Club B",
          tier: "domestic_cup",
        },
      ],
      diary: [
        {
          id: "d2",
          saveGuid: 100,
          gameDate: "2028-02-14",
          createdAt: "2028-02-14T10:00:00Z",
          title: "Later",
          category: "match",
          body: "Win",
        },
        {
          id: "d1",
          saveGuid: 100,
          gameDate: "2026-08-01",
          createdAt: "2026-08-01T10:00:00Z",
          title: "Start",
          category: "milestone",
          body: "Day 1",
        },
      ],
      challenges: [
        {
          id: "c1",
          saveGuid: 100,
          templateId: "invincibles",
          title: "Unbeaten",
          description: "0 losses",
          completed: true,
        },
        {
          id: "c_other",
          saveGuid: 200,
          templateId: "custom",
          title: "Other Save",
          description: "Ignore",
          completed: false,
        },
      ],
    };

    it("filters strictly by saveGuid when saveGuid > 0 and sorts chronologically", () => {
      const save100 = getChronicleForSave(store, 100);
      expect(save100.seasons.map((s) => s.id)).toEqual(["s1", "s2"]);
      expect(save100.trophies.map((t) => t.id)).toEqual(["t1", "t2"]);
      expect(save100.diary.map((d) => d.id)).toEqual(["d1", "d2"]);
      expect(save100.challenges.map((c) => c.id)).toEqual(["c1"]);
    });

    it("returns all saves combined when saveGuid is 0 or negative", () => {
      const all = getChronicleForSave(store, 0);
      expect(all.seasons).toHaveLength(3);
      expect(all.trophies).toHaveLength(3);
      expect(all.challenges).toHaveLength(2);
    });
  });

  describe("computeCareerEvolutionMetrics", () => {
    it("returns clean empty metrics when no seasons are archived", () => {
      const metrics = computeCareerEvolutionMetrics([]);
      expect(metrics.seasonCount).toBe(0);
      expect(metrics.firstSeasonLabel).toBeNull();
      expect(metrics.latestSeasonLabel).toBeNull();
      expect(metrics.deltaCa).toBe(0);
      expect(metrics.deltaBalance).toBeNull();
      expect(metrics.trophyCount).toBe(0);
      expect(metrics.challengeCompletionPct).toBe(0);
    });

    it("computes multi-season CA & balance deltas, peaks, trophy tier counts, and challenge progress", () => {
      const unsortedSeasons: SeasonArchiveRecord[] = [
        {
          id: "s3",
          saveGuid: 1,
          seasonLabel: "2028/29",
          capturedDate: "2029-05-25",
          capturedAt: "2029-05-25T00:00:00Z",
          clubName: "Club X",
          squadCount: 25,
          avgCa: 158.4,
          avgPa: 174.2,
          avgAge: 23.1,
          clubBalance: 240_000_000,
          leaguePosition: "#1",
          topPlayers: [],
        },
        {
          id: "s1",
          saveGuid: 1,
          seasonLabel: "2026/27",
          capturedDate: "2027-05-25",
          capturedAt: "2027-05-25T00:00:00Z",
          clubName: "Club X",
          squadCount: 25,
          avgCa: 138.2,
          avgPa: 159.0,
          avgAge: 25.6,
          clubBalance: 45_000_000,
          leaguePosition: "#6",
          topPlayers: [],
        },
        {
          id: "s2",
          saveGuid: 1,
          seasonLabel: "2027/28",
          capturedDate: "2028-05-25",
          capturedAt: "2028-05-25T00:00:00Z",
          clubName: "Club X",
          squadCount: 25,
          avgCa: 149.0,
          avgPa: 168.5,
          avgAge: 24.4,
          clubBalance: 120_000_000,
          leaguePosition: "#2",
          topPlayers: [],
        },
      ];

      const trophies: TrophyEntry[] = [
        { id: "t1", saveGuid: 1, seasonLabel: "2027/28", competitionName: "FA Cup", clubName: "Club X", tier: "domestic_cup" },
        { id: "t2", saveGuid: 1, seasonLabel: "2028/29", competitionName: "Premier League", clubName: "Club X", tier: "domestic_league" },
        { id: "t3", saveGuid: 1, seasonLabel: "2028/29", competitionName: "UCL", clubName: "Club X", tier: "continental" },
        { id: "t4", saveGuid: 1, seasonLabel: "2028/29", competitionName: "Super Cup", clubName: "Club X", tier: "super_cup" },
      ];

      const challenges: SaveChallengeItem[] = [
        { id: "c1", saveGuid: 1, templateId: "historic_treble", title: "League", description: "", completed: true },
        { id: "c2", saveGuid: 1, templateId: "historic_treble", title: "Cup", description: "", completed: true },
        { id: "c3", saveGuid: 1, templateId: "historic_treble", title: "UCL", description: "", completed: false },
        { id: "c4", saveGuid: 1, templateId: "custom", title: "Youth", description: "", completed: true },
      ];

      const metrics = computeCareerEvolutionMetrics(
        unsortedSeasons,
        trophies,
        challenges
      );

      expect(metrics.seasonCount).toBe(3);
      expect(metrics.firstSeasonLabel).toBe("2026/27");
      expect(metrics.latestSeasonLabel).toBe("2028/29");
      expect(metrics.seasonPoints.map((p) => p.seasonLabel)).toEqual([
        "2026/27",
        "2027/28",
        "2028/29",
      ]);
      expect(metrics.deltaCa).toBe(20.2);
      expect(metrics.deltaPa).toBe(15.2);
      expect(metrics.deltaAge).toBe(-2.5);
      expect(metrics.deltaBalance).toBe(195_000_000);
      expect(metrics.peakAvgCa).toBe(158.4);
      expect(metrics.peakBalance).toBe(240_000_000);

      expect(metrics.trophyCount).toBe(4);
      expect(metrics.trophyTotalsByTier).toEqual({
        continental: 1,
        domestic_league: 1,
        domestic_cup: 1,
        super_cup: 1,
        international: 0,
        other: 0,
      });

      expect(metrics.challengesTotal).toBe(4);
      expect(metrics.challengesCompleted).toBe(3);
      expect(metrics.challengeCompletionPct).toBe(75);
    });
  });

  describe("createChallengesFromTemplate", () => {
    it("instantiates milestones and prevents duplicates for the same save", () => {
      const tpl = CHALLENGE_TEMPLATES[0];
      const firstBatch = createChallengesFromTemplate(tpl, 777, []);
      expect(firstBatch).toHaveLength(tpl.milestones.length);
      expect(firstBatch.every((c) => c.saveGuid === 777 && !c.completed)).toBe(
        true
      );

      const secondBatch = createChallengesFromTemplate(tpl, 777, firstBatch);
      expect(secondBatch).toHaveLength(0);

      const otherSaveBatch = createChallengesFromTemplate(tpl, 888, firstBatch);
      expect(otherSaveBatch).toHaveLength(tpl.milestones.length);
    });
  });
});
