import { describe, expect, it } from "vitest";
import type { ScanItem, SpokenLanguageItem } from "../../types";
import {
  buildScoutParamsFromAdvanced,
  countActiveAdvancedFilters,
  createEmptyAdvancedFilter,
  DEFAULT_ADVANCED_SEARCH_FILTER,
  extractPitchPositions,
  findMatchingSpokenLanguage,
  isLikelyNewgen,
  loadAdvancedSearchFilter,
  matchesAdvancedPlayerFilter,
  matchesItemSpokenLanguage,
  NEWGEN_UID_THRESHOLD,
  parseCurrencyValue,
  sanitizeAdvancedSearchFilter,
  saveAdvancedSearchFilter,
  type AdvancedSearchFilter,
} from "../advancedSearch";

function makeFilter(
  overrides: Partial<AdvancedSearchFilter> = {}
): AdvancedSearchFilter {
  return {
    ...DEFAULT_ADVANCED_SEARCH_FILTER,
    positions: [],
    attrMin: {},
    attrMax: {},
    traits: [],
    ...overrides,
  };
}

function makeItem(
  overrides: Partial<ScanItem> & Record<string, unknown> = {}
): ScanItem & Record<string, unknown> {
  return {
    index: 0,
    kind: "player",
    refKey: "p_1001",
    uid: 1001,
    name: "Lamine Yamal",
    ca: 162,
    pa: 192,
    age: 19,
    reputation: 7800,
    position: "AM (RL), ST (C)",
    nationality: "Spain",
    clubName: "Barcelona",
    isPlayer: true,
    isNonPlayer: false,
    isUnemployed: false,
    isInjured: false,
    isFemale: false,
    wage: 85_000,
    value: "£90M - £110M",
    contractExpiry: "2027-06-30",
    consistency: 15,
    importantMatches: 16,
    professionalism: 14,
    injuryProneness: 6,
    height: 180,
    leftFoot: 20,
    rightFoot: 11,
    intlApps: 22,
    intlGoals: 5,
    competition: "LaLiga",
    squadStatus: "Star Player",
    contractType: "Full-Time",
    hasReleaseClause: true,
    attrValues: {
      AttributePace: 16,
      AttributeDribbling: 18,
      AttributeFinishing: 14,
      AttributeVision: 16,
    },
    traits: ["Cuts Inside From Both Wings", "Curls Ball"],
    ...overrides,
  };
}

describe("isLikelyNewgen", () => {
  it("prioritizes explicit isNewgen boolean over UID threshold", () => {
    expect(isLikelyNewgen(500, true)).toBe(true);
    expect(isLikelyNewgen(NEWGEN_UID_THRESHOLD + 42, false)).toBe(false);
  });

  it("uses canonical FM newgen UID threshold when explicit flag is absent", () => {
    expect(isLikelyNewgen(1_999_999_999)).toBe(false);
    expect(isLikelyNewgen(NEWGEN_UID_THRESHOLD)).toBe(true);
    expect(isLikelyNewgen(2_002_123_456)).toBe(true);
    expect(isLikelyNewgen(Number.NaN)).toBe(false);
  });
});

describe("extractPitchPositions", () => {
  it("parses FM grouped, slashed, and shorthand position formats accurately", () => {
    expect(Array.from(extractPitchPositions("GK"))).toEqual(["GK"]);

    const multiDef = extractPitchPositions("D/WB (RL)");
    expect(Array.from(multiDef).sort()).toEqual(["DL", "DR", "WBL", "WBR"]);

    const wingStriker = extractPitchPositions("M/AM (RL), ST (C)");
    expect(Array.from(wingStriker).sort()).toEqual([
      "AML",
      "AMR",
      "ML",
      "MR",
      "ST",
    ]);

    const dmCm = extractPitchPositions("DM, M (C)");
    expect(Array.from(dmCm).sort()).toEqual(["DM", "MC"]);

    const shortCodes = extractPitchPositions("DC, LB, CAM, CF");
    expect(Array.from(shortCodes).sort()).toEqual(["AMC", "DC", "DL", "ST"]);
  });
});

describe("parseCurrencyValue", () => {
  it("parses numeric, formatted, suffix, and range values", () => {
    expect(parseCurrencyValue(50_000)).toBe(50_000);
    expect(parseCurrencyValue("£85K/w")).toBe(85_000);
    expect(parseCurrencyValue("£120,000")).toBe(120_000);
    expect(parseCurrencyValue("£40M - £60M")).toBe(50_000_000);
    expect(parseCurrencyValue("€1.5B")).toBe(1_500_000_000);
    expect(parseCurrencyValue("")).toBeNull();
  });
});

describe("countActiveAdvancedFilters", () => {
  it("returns 0 for default filter", () => {
    expect(countActiveAdvancedFilters(DEFAULT_ADVANCED_SEARCH_FILTER)).toBe(0);
  });

  it("counts ranges, tri-states, booleans, positions, attributes, and traits accurately", () => {
    const f = makeFilter({
      name: "Yamal",
      minAge: "16",
      maxAge: "21", // 1 range
      female: "exclude", // 1
      newgen: "only", // 1
      injured: true, // 1
      minCa: "140", // 1 range
      positions: ["AMR", "ST"], // 1 group
      minWage: "10000",
      maxWage: "100000", // 1 range
      expiresMonths: "12", // 1
      attrMin: { AttributePace: "15", Consistency: "14" },
      attrMax: { AttributePace: "20", InjuryProneness: "10" }, // 3 unique keys
      traits: ["Curls Ball", "Places Shots"], // 2 traits
    });
    expect(countActiveAdvancedFilters(f)).toBe(14);
  });

  it("scopes count to club-specific fields when target is club", () => {
    const f = makeFilter({
      target: "club",
      name: "Arsenal",
      nationality: "England",
      minCa: "170", // ignored in club mode
      positions: ["ST"], // ignored in club mode
      clubStatus: "Professional",
      playableOnly: true,
      humanOnly: true,
      minBudget: "50000000",
    });
    expect(countActiveAdvancedFilters(f)).toBe(6);
  });

  it("counts language filter for player & staff targets and ignores it for club", () => {
    expect(DEFAULT_ADVANCED_SEARCH_FILTER.language).toBe("");
    expect(createEmptyAdvancedFilter().language).toBe("");
    expect(createEmptyAdvancedFilter("staff").language).toBe("");

    expect(
      countActiveAdvancedFilters(makeFilter({ language: "   " }))
    ).toBe(0);
    expect(
      countActiveAdvancedFilters(makeFilter({ target: "player", language: "Tiếng Việt" }))
    ).toBe(1);
    expect(
      countActiveAdvancedFilters(makeFilter({ target: "staff", language: "Spanish" }))
    ).toBe(1);
    expect(
      countActiveAdvancedFilters(makeFilter({ target: "club", language: "English" }))
    ).toBe(0);
  });
});

describe("matchesItemSpokenLanguage", () => {
  const sampleLanguages: SpokenLanguageItem[] = [
    {
      dbIndex: 7,
      uid: 7001,
      name: "Tiếng Anh",
      refKey: "dbr_8_7",
      proficiency: 10,
      cannotSpeak: false,
    },
    {
      dbIndex: 23,
      uid: 7023,
      name: "Tiếng Việt",
      refKey: "dbr_8_23",
      proficiency: 4,
      cannotSpeak: false,
    },
    {
      dbIndex: 42,
      uid: 7042,
      name: "Tiếng Bồ Đào Nha",
      refKey: "dbr_8_42",
      proficiency: 0,
      cannotSpeak: true,
    },
  ];

  it("returns true for empty or whitespace filter queries regardless of languages", () => {
    expect(matchesItemSpokenLanguage(undefined, "")).toBe(true);
    expect(matchesItemSpokenLanguage([], "   ")).toBe(true);
    expect(matchesItemSpokenLanguage(sampleLanguages, "")).toBe(true);
  });

  it("matches fluent and basic spoken languages while excluding cannotSpeak entries", () => {
    // Fluent (proficiency 10)
    expect(matchesItemSpokenLanguage(sampleLanguages, "Tiếng Anh")).toBe(true);
    // Basic (proficiency 4)
    expect(matchesItemSpokenLanguage(sampleLanguages, "Tiếng Việt")).toBe(true);
    // cannotSpeak: true must be excluded even on exact name, refKey, or dbIndex
    expect(matchesItemSpokenLanguage(sampleLanguages, "Tiếng Bồ Đào Nha")).toBe(false);
    expect(matchesItemSpokenLanguage(sampleLanguages, "bo dao nha")).toBe(false);
    expect(matchesItemSpokenLanguage(sampleLanguages, "dbr_8_42")).toBe(false);
    expect(matchesItemSpokenLanguage(sampleLanguages, "42")).toBe(false);
  });

  it("supports Vietnamese diacritic & case insensitivity", () => {
    expect(matchesItemSpokenLanguage(sampleLanguages, "tieng viet")).toBe(true);
    expect(matchesItemSpokenLanguage(sampleLanguages, "VIET")).toBe(true);
    expect(matchesItemSpokenLanguage(sampleLanguages, "tieng anh")).toBe(true);

    const portugueseSpeaker: SpokenLanguageItem[] = [
      {
        dbIndex: 42,
        uid: 7042,
        name: "Tiếng Bồ Đào Nha",
        refKey: "dbr_8_42",
        proficiency: 10,
        cannotSpeak: false,
      },
    ];
    expect(matchesItemSpokenLanguage(portugueseSpeaker, "bo dao nha")).toBe(true);
    expect(matchesItemSpokenLanguage(portugueseSpeaker, "ĐÀO NHA")).toBe(true);
  });

  it("supports exact matching by refKey and dbIndex without partial digit false positives", () => {
    expect(matchesItemSpokenLanguage(sampleLanguages, "dbr_8_7")).toBe(true);
    expect(matchesItemSpokenLanguage(sampleLanguages, "DBR_8_23")).toBe(true);
    expect(matchesItemSpokenLanguage(sampleLanguages, "23")).toBe(true);
    expect(matchesItemSpokenLanguage(sampleLanguages, "#7")).toBe(true);
    // Partial digit "2" must not match dbIndex 23
    expect(matchesItemSpokenLanguage(sampleLanguages, "2")).toBe(false);
    expect(matchesItemSpokenLanguage(undefined, "Tiếng Anh")).toBe(false);
    expect(matchesItemSpokenLanguage([], "Tiếng Anh")).toBe(false);

    const best = findMatchingSpokenLanguage(sampleLanguages, "tieng");
    expect(best?.name).toBe("Tiếng Anh"); // highest proficiency among matches
  });
});

describe("matchesAdvancedPlayerFilter", () => {
  it("matches name/UID accent-insensitively and handles personal ranges", () => {
    const vnPlayer = makeItem({
      uid: 901234,
      name: "Nguyễn Quang Hải",
      age: 26,
      height: 168,
      nationality: "Việt Nam",
    });

    expect(
      matchesAdvancedPlayerFilter(
        vnPlayer,
        makeFilter({ name: "nguyen quang hai", nationality: "viet nam" })
      )
    ).toBe(true);
    expect(
      matchesAdvancedPlayerFilter(vnPlayer, makeFilter({ name: "901234" }))
    ).toBe(true);
    expect(
      matchesAdvancedPlayerFilter(
        vnPlayer,
        makeFilter({ minAge: "20", maxAge: "25" })
      )
    ).toBe(false);
    expect(
      matchesAdvancedPlayerFilter(
        vnPlayer,
        makeFilter({ minHeight: "175" })
      )
    ).toBe(false);
  });

  it("enforces tri-state filters for female, newgen, and staff", () => {
    const maleRealPlayer = makeItem({
      uid: 12345,
      isFemale: false,
      isNonPlayer: false,
    });
    const femaleNewgen = makeItem({
      uid: 2_000_555_001,
      name: "Aitana Regen",
      isFemale: true,
      isNonPlayer: false,
    });
    const staffCoach = makeItem({
      uid: 777,
      kind: "staff",
      isPlayer: false,
      isNonPlayer: true,
    });

    // Female tri-state
    expect(
      matchesAdvancedPlayerFilter(femaleNewgen, makeFilter({ female: "only" }))
    ).toBe(true);
    expect(
      matchesAdvancedPlayerFilter(maleRealPlayer, makeFilter({ female: "only" }))
    ).toBe(false);
    expect(
      matchesAdvancedPlayerFilter(femaleNewgen, makeFilter({ female: "exclude" }))
    ).toBe(false);
    expect(
      matchesAdvancedPlayerFilter(maleRealPlayer, makeFilter({ female: "exclude" }))
    ).toBe(true);

    // Newgen tri-state
    expect(
      matchesAdvancedPlayerFilter(femaleNewgen, makeFilter({ newgen: "only" }))
    ).toBe(true);
    expect(
      matchesAdvancedPlayerFilter(maleRealPlayer, makeFilter({ newgen: "only" }))
    ).toBe(false);
    expect(
      matchesAdvancedPlayerFilter(femaleNewgen, makeFilter({ newgen: "exclude" }))
    ).toBe(false);

    // Staff tri-state
    expect(
      matchesAdvancedPlayerFilter(staffCoach, makeFilter({ staff: "only" }))
    ).toBe(true);
    expect(
      matchesAdvancedPlayerFilter(maleRealPlayer, makeFilter({ staff: "only" }))
    ).toBe(false);
    expect(
      matchesAdvancedPlayerFilter(staffCoach, makeFilter({ staff: "exclude" }))
    ).toBe(false);
  });

  it("filters by positions, CA/PA, preferred feet, and international/reputation stats", () => {
    const player = makeItem();

    expect(
      matchesAdvancedPlayerFilter(player, makeFilter({ positions: ["AMR"] }))
    ).toBe(true);
    expect(
      matchesAdvancedPlayerFilter(player, makeFilter({ positions: ["GK", "DC"] }))
    ).toBe(false);
    expect(
      matchesAdvancedPlayerFilter(
        player,
        makeFilter({
          minCa: "160",
          maxCa: "170",
          minPa: "185",
          minLeftFoot: "18",
          maxRightFoot: "12",
          minApps: "20",
          minGoals: "5",
          minCurrentRep: "7000",
        })
      )
    ).toBe(true);
    expect(
      matchesAdvancedPlayerFilter(player, makeFilter({ minRightFoot: "15" }))
    ).toBe(false);
  });

  it("filters by contract flags, wage/value ranges, contract expiry, and release clause", () => {
    const refDate = new Date(Date.UTC(2026, 11, 1)); // 2026-12-01
    const player = makeItem({
      wage: "£85K/w",
      value: "£90M - £110M",
      contractExpiry: "2027-06-30", // ~7 months from refDate
      isTransferListed: true,
      hasReleaseClause: true,
    });

    expect(
      matchesAdvancedPlayerFilter(
        player,
        makeFilter({
          club: "Barcelona",
          competition: "LaLiga",
          transferListed: true,
          hasReleaseClause: true,
          minWage: "50000",
          maxWage: "100000",
          minValue: "80000000",
          maxValue: "120000000",
          expiresMonths: "12",
        }),
        refDate
      )
    ).toBe(true);

    // 7 months > 6 months -> should fail expiresMonths: "6"
    expect(
      matchesAdvancedPlayerFilter(
        player,
        makeFilter({ expiresMonths: "6" }),
        refDate
      )
    ).toBe(false);

    // Free agent check
    const freePlayer = makeItem({ clubName: "", isUnemployed: true });
    expect(
      matchesAdvancedPlayerFilter(freePlayer, makeFilter({ freeAgent: true }))
    ).toBe(true);
    expect(
      matchesAdvancedPlayerFilter(player, makeFilter({ freeAgent: true }))
    ).toBe(false);
  });

  it("filters by attributes (technical/physical/hidden) and player traits", () => {
    const player = makeItem();

    expect(
      matchesAdvancedPlayerFilter(
        player,
        makeFilter({
          attrMin: { AttributeDribbling: "17", Consistency: "15" },
          attrMax: { InjuryProneness: "8" },
          traits: ["Curls Ball"],
        })
      )
    ).toBe(true);

    expect(
      matchesAdvancedPlayerFilter(
        player,
        makeFilter({ attrMin: { AttributeFinishing: "17" } })
      )
    ).toBe(false);

    expect(
      matchesAdvancedPlayerFilter(
        player,
        makeFilter({ traits: ["Places Shots"] })
      )
    ).toBe(false);
  });

  it("filters club target criteria when target === 'club'", () => {
    const club = makeItem({
      kind: "club",
      name: "Arsenal",
      nationality: "England",
      competition: "Premier League",
      reputation: 8800,
      transferBudget: 120_000_000,
      clubStatus: "Professional",
      isPlayable: true,
      isHuman: true,
    });

    expect(
      matchesAdvancedPlayerFilter(
        club,
        makeFilter({
          target: "club",
          clubStatus: "Professional",
          playableOnly: true,
          humanOnly: true,
          minBudget: "100000000",
          maxBudget: "150000000",
        })
      )
    ).toBe(true);

    expect(
      matchesAdvancedPlayerFilter(
        club,
        makeFilter({ target: "club", minBudget: "200000000" })
      )
    ).toBe(false);
  });

  it("filters by spoken language when item.languages is present and ignores when absent", () => {
    const languages: SpokenLanguageItem[] = [
      {
        dbIndex: 1,
        uid: 101,
        name: "Tiếng Tây Ban Nha",
        refKey: "dbr_8_1",
        proficiency: 10,
        cannotSpeak: false,
      },
      {
        dbIndex: 2,
        uid: 102,
        name: "Tiếng Pháp",
        refKey: "dbr_8_2",
        proficiency: 0,
        cannotSpeak: true,
      },
    ];
    const hydratedPlayer = makeItem({ languages });
    const unhydratedPlayer = makeItem(); // languages is undefined
    const silentPlayer = makeItem({ languages: [] });

    expect(
      matchesAdvancedPlayerFilter(
        hydratedPlayer,
        makeFilter({ language: "tay ban nha" })
      )
    ).toBe(true);
    expect(
      matchesAdvancedPlayerFilter(
        hydratedPlayer,
        makeFilter({ language: "Tiếng Pháp" })
      )
    ).toBe(false);
    expect(
      matchesAdvancedPlayerFilter(
        hydratedPlayer,
        makeFilter({ language: "Tiếng Đức" })
      )
    ).toBe(false);
    expect(
      matchesAdvancedPlayerFilter(
        silentPlayer,
        makeFilter({ language: "tay ban nha" })
      )
    ).toBe(false);
    // When item.languages is undefined (not yet hydrated from RAM), do not prematurely reject
    expect(
      matchesAdvancedPlayerFilter(
        unhydratedPlayer,
        makeFilter({ language: "Tiếng Đức" })
      )
    ).toBe(true);
  });
});

describe("buildScoutParamsFromAdvanced", () => {
  it("maps active advanced filters cleanly to Bridge /api/scout query parameters", () => {
    const params = buildScoutParamsFromAdvanced(
      makeFilter({
        name: "Bellingham",
        minCa: "150",
        maxCa: "190",
        minPa: "175",
        maxPa: "200",
        minAge: "17",
        maxAge: "23",
        nationality: "England",
        female: "exclude",
        freeAgent: true,
        positions: ["MC", "AMC"],
        maxWage: "120000",
        expiresMonths: "12",
        attrMin: {
          AttributePace: "15",
          AttributeVision: "16",
          Consistency: "14",
          ImportantMatches: "15",
          Professionalism: "13",
        },
        attrMax: {
          InjuryProneness: "9",
        },
      })
    );

    expect(params).toEqual({
      query: "Bellingham",
      minCa: 150,
      maxCa: 190,
      minPa: 175,
      maxPa: 200,
      minAge: 17,
      maxAge: 23,
      maxWage: 120000,
      contractExpiringMonths: 12,
      nationality: "England",
      gender: "male",
      freeAgent: true,
      role: "player",
      position: "MC,AMC",
      minConsistency: 14,
      minImportantMatches: 15,
      minProfessionalism: 13,
      maxInjuryProneness: 9,
      attrs: "AttributePace:15,AttributeVision:16",
    });
  });

  it("maps single GK position to role='gk', female='only' to gender='female', and staff to role='staff'", () => {
    const gkParams = buildScoutParamsFromAdvanced(
      makeFilter({ positions: ["GK"], female: "only" })
    );
    expect(gkParams.role).toBe("gk");
    expect(gkParams.gender).toBe("female");
    expect(gkParams.position).toBe("GK");

    const staffParams = buildScoutParamsFromAdvanced(
      makeFilter({ target: "staff" })
    );
    expect(staffParams.role).toBe("staff");
  });

  it("omits empty parameters on default filter", () => {
    expect(buildScoutParamsFromAdvanced(DEFAULT_ADVANCED_SEARCH_FILTER)).toEqual(
      {}
    );
  });

  it("includes trimmed language in scout params when non-empty", () => {
    expect(
      buildScoutParamsFromAdvanced(makeFilter({ language: "  Tiếng Việt  " }))
    ).toEqual({ language: "Tiếng Việt" });
    expect(
      buildScoutParamsFromAdvanced(makeFilter({ language: "   " }))
    ).toEqual({});
  });
});

describe("persistence & sanitization", () => {
  it("sanitizes corrupted or partial JSON cleanly", () => {
    const cleaned = sanitizeAdvancedSearchFilter({
      target: "invalid_target",
      female: "only",
      newgen: "bogus",
      positions: ["ST", "INVALID", "ST", "GK"],
      attrMin: { AttributePace: "15", Empty: "" },
      traits: ["Places Shots", "", "Places Shots"],
      freeAgent: true,
    });

    expect(cleaned.target).toBe("player");
    expect(cleaned.female).toBe("only");
    expect(cleaned.newgen).toBe("any");
    expect(cleaned.positions).toEqual(["ST", "GK"]);
    expect(cleaned.attrMin).toEqual({ AttributePace: "15" });
    expect(cleaned.traits).toEqual(["Places Shots"]);
    expect(cleaned.freeAgent).toBe(true);
  });

  it("round-trips saveAdvancedSearchFilter and loadAdvancedSearchFilter when window.localStorage is available", () => {
    const store = new Map<string, string>();
    const prevWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      value: {
        localStorage: {
          getItem: (k: string) => store.get(k) ?? null,
          setItem: (k: string, v: string) => void store.set(k, v),
          removeItem: (k: string) => void store.delete(k),
        },
      },
      configurable: true,
      writable: true,
    });

    try {
      const sample = makeFilter({
        minCa: "155",
        language: "Tiếng Việt",
        positions: ["DC", "DM"],
        female: "only",
      });
      saveAdvancedSearchFilter(sample, "test_adv_key");
      const loaded = loadAdvancedSearchFilter("test_adv_key");
      expect(loaded).toEqual(sample);

      // Backwards-compatible loading of legacy saved filters lacking `language`
      const legacyWithoutLanguage = { ...sample } as Record<string, unknown>;
      delete legacyWithoutLanguage.language;
      store.set("legacy_adv_key", JSON.stringify(legacyWithoutLanguage));
      const loadedLegacy = loadAdvancedSearchFilter("legacy_adv_key");
      expect(loadedLegacy.language).toBe("");
      expect(loadedLegacy.minCa).toBe("155");
      expect(loadedLegacy.positions).toEqual(["DC", "DM"]);
      expect(loadedLegacy.female).toBe("only");
    } finally {
      Object.defineProperty(globalThis, "window", {
        value: prevWindow,
        configurable: true,
        writable: true,
      });
    }
  });
});
