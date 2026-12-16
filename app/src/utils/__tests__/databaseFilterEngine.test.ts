import { describe, expect, it } from "vitest";
import type { ScanItem, ScoutQueryGroup } from "../../types";
import { effectivePotential } from "../fieldMeta";
import { resolveEffectivePaValue } from "../customAnalytics";
import { parseNaturalScoutQuery, SCOUT_ATTR_OPTIONS } from "../scoutQuery";
import {
  applyNaturalQueryToUnifiedFilters,
  applyPostScanFilters,
  buildActiveDetailChips,
  buildPositionScoutFilters,
  buildUnifiedSearchSignature,
  canonicalizePositionForBridge,
  compileBridgeScoutParams,
  countAllActiveUnifiedFilters,
  countDetailUnifiedFilters,
  DEFAULT_SCOUT_LIMIT,
  EMPTY_QUERY_GROUP,
  EMPTY_UNIFIED_FILTERS,
  estimateInGameContractMonths,
  formatPositionString,
  getShortlistUnsupportedFilterLabels,
  hasActiveUnifiedFilters,
  MAX_BRIDGE_ATTR_FILTERS,
  matchesUnifiedBaseFiltersInMemory,
  normalizeUnifiedFilters,
  overlayNaturalQueryOntoUnifiedFilters,
  parseOptionalBound,
  parsePositionTokens,
  parseSavedBaseFiltersToUnified,
  parseStrictPositiveInt,
  setPitchPositionsInString,
  togglePitchPositionInString,
  UNIFIED_SCOUT_PRESETS,
  unifiedFiltersEqual,
  WIDE_POST_FILTER_SCOUT_LIMIT,
  type UnifiedScoutFilters,
} from "../databaseFilterEngine";

function makeItem(overrides: Partial<ScanItem> = {}): ScanItem {
  return {
    index: 1,
    kind: "player",
    refKey: "p_1001_1",
    uid: 1001,
    name: "Test Player",
    ca: 145,
    pa: 172,
    age: 19,
    position: "ST (C)",
    nationality: "Brazil",
    clubName: "Benfica",
    isPlayer: true,
    isNonPlayer: false,
    isInjured: false,
    isFemale: false,
    isNewgen: false,
    wage: "£25,000",
    contractExpiry: "2033-06-30",
    ...overrides,
  };
}

describe("databaseFilterEngine", () => {
  describe("normalization & position pitch sync", () => {
    it("swaps inverted numeric bounds and clamps attribute rules to 1..20", () => {
      const norm = normalizeUnifiedFilters({
        ...EMPTY_UNIFIED_FILTERS,
        minAge: "25",
        maxAge: "18",
        minCa: "180",
        maxCa: "140",
        minPa: "190",
        maxPa: "150",
        attrRules: [
          { attrKey: "AttributePace", min: 25 },
          { attrKey: "AttributePace", min: 14 },
          { attrKey: "AttributeInvalidFake", min: 15 },
        ],
      });

      expect(norm.minAge).toBe("18");
      expect(norm.maxAge).toBe("25");
      expect(norm.minCa).toBe("140");
      expect(norm.maxCa).toBe("180");
      expect(norm.minPa).toBe("150");
      expect(norm.maxPa).toBe("190");
      expect(norm.attrRules).toEqual([{ attrKey: "AttributePace", min: 20 }]);
    });

    it("maps common position aliases (CB, LB, LW, CAM, CF) to canonical 14-pos Mini-Pitch codes", () => {
      const parsed = parsePositionTokens("cb, lw, cam, cf, am");
      expect(parsed.pitchCodes).toEqual(["DC", "AML", "AMC", "ST"]);
      expect(parsed.extraTokens).toEqual(["AM"]);

      const toggledOff = togglePitchPositionInString("DC, ST, AM", "ST");
      expect(toggledOff).toBe("DC, AM");

      const toggledOn = togglePitchPositionInString("DC, AM", "GK");
      expect(toggledOn).toBe("GK, DC, AM");

      const replaced = setPitchPositionsInString("DC, AM", ["DL", "DR"]);
      expect(replaced).toBe("DL, DR, AM");
      expect(formatPositionString(["ST", "GK"])).toBe("GK, ST");
    });

    it("hydrates legacy SavedScoutFilter.baseFilters with newgenOnly: true cleanly", () => {
      const hydrated = parseSavedBaseFiltersToUnified({
        role: "player",
        maxAge: 20,
        minPa: "160",
        newgenOnly: true,
        club: "Ajax",
        injuredOnly: true,
        attrRules: [{ attrKey: "AttributePace", min: 16 }],
      });

      expect(hydrated).not.toBeNull();
      expect(hydrated?.newgen).toBe("only");
      expect(hydrated?.maxAge).toBe("20");
      expect(hydrated?.minPa).toBe("160");
      expect(hydrated?.club).toBe("Ajax");
      expect(hydrated?.injuredOnly).toBe(true);
      expect(hydrated?.attrRules).toEqual([{ attrKey: "AttributePace", min: 16 }]);
    });

    it("counts detail filters vs all active filters accurately", () => {
      const filters: UnifiedScoutFilters = {
        ...EMPTY_UNIFIED_FILTERS,
        role: "player",
        maxAge: "21",
        minPa: "160",
        nationality: "Brazil",
        language: "Portuguese",
        club: "Flamengo",
        attrRules: [
          { attrKey: "AttributePace", min: 15 },
          { attrKey: "AttributeFinishing", min: 14 },
        ],
      };

      expect(hasActiveUnifiedFilters(filters)).toBe(true);
      expect(countDetailUnifiedFilters(filters)).toBe(5); // nationality + language + club + 2 attrs
      expect(countAllActiveUnifiedFilters(filters)).toBe(8); // + role + maxAge + minPa
    });
  });

  describe("compileBridgeScoutParams", () => {
    it("compiles core UnifiedScoutFilters into exact Bridge /api/scout params", () => {
      const filters: UnifiedScoutFilters = {
        ...EMPTY_UNIFIED_FILTERS,
        role: "player",
        gender: "female",
        newgen: "only",
        maxAge: "21",
        minPa: "165",
        position: "ST, AML",
        attrRules: [{ attrKey: "AttributePace", min: 16 }],
      };

      const compiled = compileBridgeScoutParams(filters, EMPTY_QUERY_GROUP, "Silva");
      expect(compiled.params).toEqual({
        query: "Silva",
        role: "player",
        gender: "female",
        newgen: "only",
        maxAge: 21,
        minPa: 165,
        position: "AML, ST",
        attrs: "AttributePace:16",
      });
      expect(compiled.recommendedLimit).toBe(DEFAULT_SCOUT_LIMIT);
      expect(compiled.hasServerCriteria).toBe(true);
      expect(compiled.hasPostScanCriteria).toBe(false);
    });

    it("folds compatible AND Query Builder rules straight into Bridge /api/scout params", () => {
      const queryGroup: ScoutQueryGroup = {
        logic: "AND",
        rules: [
          { id: "r1", field: "position", op: "contains", value: "ST" },
          {
            id: "r2",
            field: "attr",
            attrKey: "AttributePace",
            op: "gte",
            value: "15",
          },
          { id: "r3", field: "age", op: "lte", value: "20" },
          { id: "r4", field: "pa", op: "gte", value: "160" },
          { id: "r5", field: "headroom", op: "gte", value: "25" },
          { id: "r6", field: "isNewgen", op: "is_true", value: "" },
          {
            id: "r7",
            field: "attr",
            attrKey: "consistency",
            op: "gte",
            value: "14",
          },
          {
            id: "r8",
            field: "attr",
            attrKey: "injuryProneness",
            op: "lte",
            value: "8",
          },
        ],
      };

      const compiled = compileBridgeScoutParams(
        EMPTY_UNIFIED_FILTERS,
        queryGroup
      );

      expect(compiled.params).toEqual({
        position: "ST",
        attrs: "AttributePace:15",
        maxAge: 20,
        minPa: 160,
        minGap: 25,
        newgen: "only",
        minConsistency: 14,
        maxInjuryProneness: 8,
      });
      expect(compiled.unfoldedQueryRules).toHaveLength(0);
      expect(compiled.recommendedLimit).toBe(DEFAULT_SCOUT_LIMIT);
    });

    it("requests attr >= 1 when AND Query Builder uses lte/neq so Bridge populates attrValues", () => {
      const queryGroup: ScoutQueryGroup = {
        logic: "AND",
        rules: [
          {
            id: "r1",
            field: "attr",
            attrKey: "AttributePace",
            op: "lte",
            value: "10",
          },
        ],
      };

      const compiled = compileBridgeScoutParams(
        EMPTY_UNIFIED_FILTERS,
        queryGroup
      );

      expect(compiled.params.attrs).toBe("AttributePace:1");
      expect(compiled.unfoldedQueryRules).toHaveLength(1);
      expect(compiled.recommendedLimit).toBe(WIDE_POST_FILTER_SCOUT_LIMIT);
    });

    it("widens limit without over-constraining Bridge on multi-rule OR groups or post-scan filters", () => {
      const orGroup: ScoutQueryGroup = {
        logic: "OR",
        rules: [
          { id: "r1", field: "pa", op: "gte", value: "175" },
          { id: "r2", field: "metaScore", op: "gte", value: "82" },
        ],
      };

      const compiled = compileBridgeScoutParams(
        { ...EMPTY_UNIFIED_FILTERS, role: "player", language: "Spanish" },
        orGroup
      );

      expect(compiled.params.minPa).toBeUndefined();
      expect(compiled.params.role).toBe("player");
      expect(compiled.recommendedLimit).toBe(WIDE_POST_FILTER_SCOUT_LIMIT);
      expect(compiled.hasPostScanCriteria).toBe(true);
      expect(compiled.unfoldedQueryRules).toHaveLength(2);
    });

    it("preserves existing filters.position when queryGroup adds another position rule", () => {
      const compiled = compileBridgeScoutParams(
        { ...EMPTY_UNIFIED_FILTERS, position: "AMC" },
        {
          logic: "AND",
          rules: [{ id: "r1", field: "position", op: "contains", value: "ST" }],
        }
      );

      expect(compiled.params.position).toBe("AMC");
      expect(compiled.unfoldedQueryRules).toHaveLength(1);
    });

    it("compiles every UNIFIED_SCOUT_PRESETS item cleanly with valid Bridge params", () => {
      for (const preset of UNIFIED_SCOUT_PRESETS) {
        const compiled = compileBridgeScoutParams(preset.filters);
        expect(compiled.hasServerCriteria).toBe(true);
        expect(unifiedFiltersEqual(preset.filters, normalizeUnifiedFilters(preset.filters))).toBe(true);
      }
    });
  });

  describe("applyPostScanFilters (zero silent wipes + full diagnostics)", () => {
    it("NEVER silently wipes loaded staff results when user edits server-scan filters before rescanning", () => {
      const staffItems = [
        makeItem({
          refKey: "p_1_1",
          uid: 1,
          kind: "staff",
          name: "Pep Guardiola",
          isPlayer: false,
          isNonPlayer: true,
          isFemale: false,
          isNewgen: false,
        }),
        makeItem({
          refKey: "p_2_2",
          uid: 2,
          kind: "staff",
          name: "Jurgen Klopp",
          isPlayer: false,
          isNonPlayer: true,
          isFemale: false,
          isNewgen: false,
        }),
      ];

      // Regression guard for Screenshot 1 bug: changing role/gender/newgen/minCa
      // in the filter bar must NOT turn 80 loaded staff into 0/80 before Quét lại!
      const res = applyPostScanFilters(staffItems, {
        scanKind: "person",
        filters: {
          ...EMPTY_UNIFIED_FILTERS,
          role: "player",
          gender: "female",
          newgen: "only",
          minCa: "170",
        },
        queryGroup: EMPTY_QUERY_GROUP,
        chipFilter: "all",
        personLanguagesMap: {},
        hasPendingLanguageLookup: false,
      });

      expect(res.items).toHaveLength(2);
      expect(res.hiddenCount).toBe(0);
      expect(res.blockingReasons).toHaveLength(0);
    });

    it("filters by club, injuredOnly, language, queryGroup and explains EVERY blocking reason", () => {
      const items = [
        makeItem({
          refKey: "p_1_1",
          uid: 1,
          name: "Alpha",
          clubName: "Ajax",
          isInjured: true,
          languages: [
            { dbIndex: 1, uid: 1, refKey: "l_1_1", name: "Dutch", proficiency: 10, cannotSpeak: false },
          ],
        }),
        makeItem({
          refKey: "p_2_2",
          uid: 2,
          name: "Beta",
          clubName: "Benfica",
          isInjured: false,
          languages: [
            { dbIndex: 2, uid: 2, refKey: "l_2_2", name: "Portuguese", proficiency: 10, cannotSpeak: false },
          ],
        }),
      ];

      const res = applyPostScanFilters(items, {
        scanKind: "person",
        filters: {
          ...EMPTY_UNIFIED_FILTERS,
          club: "Real Madrid",
        },
        queryGroup: EMPTY_QUERY_GROUP,
        chipFilter: "all",
        personLanguagesMap: {},
        hasPendingLanguageLookup: false,
      });

      expect(res.items).toHaveLength(0);
      expect(res.hiddenCount).toBe(2);
      expect(res.blockingReasons).toHaveLength(1);
      expect(res.blockingReasons[0].kind).toBe("club");
      expect(res.blockingReasons[0].label).toContain("Real Madrid");

      const matched = applyPostScanFilters(items, {
        scanKind: "person",
        filters: {
          ...EMPTY_UNIFIED_FILTERS,
          club: "ajax",
          injuredOnly: true,
          language: "Dutch",
        },
        queryGroup: EMPTY_QUERY_GROUP,
        chipFilter: "all",
        personLanguagesMap: {},
        hasPendingLanguageLookup: false,
      });
      expect(matched.items.map((x) => x.name)).toEqual(["Alpha"]);
      expect(matched.hiddenCount).toBe(1);
    });

    it("uses in-game gameDate (not real-world Date.now) for Query Builder contractMonths rules", () => {
      // Save is in year 2032, contract expires in 10 months (2033-05-01)
      expect(estimateInGameContractMonths("2033-05-01", "2032-07-01")).toBe(10);

      const items = [
        makeItem({
          refKey: "p_10_1",
          uid: 10,
          name: "Expiring 2033",
          ca: 145,
          contractExpiry: "2033-05-01",
        }),
        makeItem({
          refKey: "p_11_2",
          uid: 11,
          name: "Long Contract 2036",
          ca: 145,
          contractExpiry: "2036-06-30",
        }),
      ];

      const res = applyPostScanFilters(items, {
        scanKind: "person",
        filters: EMPTY_UNIFIED_FILTERS,
        queryGroup: {
          logic: "AND",
          rules: [{ id: "exp", field: "contractMonths", op: "lte", value: "12" }],
        },
        chipFilter: "all",
        personLanguagesMap: {},
        hasPendingLanguageLookup: false,
        gameDate: "2032-07-01",
      });

      expect(res.items.map((x) => x.name)).toEqual(["Expiring 2033"]);
      expect(res.blockingReasons[0]?.kind).toBe("queryGroup");
    });

    it("keeps unhydrated items visible while RAM language lookup is pending", () => {
      const items = [makeItem({ refKey: "p_99_1", languages: undefined })];

      const pending = applyPostScanFilters(items, {
        scanKind: "person",
        filters: { ...EMPTY_UNIFIED_FILTERS, language: "Vietnamese" },
        queryGroup: EMPTY_QUERY_GROUP,
        chipFilter: "all",
        personLanguagesMap: {},
        hasPendingLanguageLookup: true,
      });
      expect(pending.items).toHaveLength(1);

      const resolved = applyPostScanFilters(items, {
        scanKind: "person",
        filters: { ...EMPTY_UNIFIED_FILTERS, language: "Vietnamese" },
        queryGroup: EMPTY_QUERY_GROUP,
        chipFilter: "all",
        personLanguagesMap: {
          p_99_1: [
            { dbIndex: 3, uid: 3, refKey: "l_3_3", name: "English", proficiency: 10, cannotSpeak: false },
          ],
        },
        hasPendingLanguageLookup: false,
      });
      expect(resolved.items).toHaveLength(0);
      expect(resolved.blockingReasons[0]?.kind).toBe("language");
    });
  });

  describe("FMRTE NL parsing, signatures & active detail chips", () => {
    it("converts parsed FMRTE natural language command into clean UnifiedScoutFilters", () => {
      const parsed = parseNaturalScoutQuery("wonderkid ST pace>15 pa>=165 exp<=12m");
      const { filters, residualQuery } = applyNaturalQueryToUnifiedFilters(parsed);

      expect(filters.position).toContain("ST");
      expect(filters.minPa).toBe("165");
      expect(filters.contractExpiringMonths).toBe("12");
      expect(filters.attrRules).toEqual([{ attrKey: "AttributePace", min: 16 }]);
      expect(residualQuery).toBe("");
    });

    it("changes search signature when server-foldable Query Builder rules change", () => {
      const sig1 = buildUnifiedSearchSignature(
        "person",
        "",
        EMPTY_UNIFIED_FILTERS,
        EMPTY_QUERY_GROUP
      );
      const sig2 = buildUnifiedSearchSignature("person", "", EMPTY_UNIFIED_FILTERS, {
        logic: "AND",
        rules: [
          {
            id: "r1",
            field: "attr",
            attrKey: "AttributePace",
            op: "gte",
            value: "16",
          },
        ],
      });
      expect(sig1).not.toBe(sig2);
    });

    it("builds dismissible active detail chips for detail, post-scan, and query rules", () => {
      const chips = buildActiveDetailChips(
        {
          ...EMPTY_UNIFIED_FILTERS,
          minGap: "25",
          nationality: "Vietnam",
          language: "Vietnamese",
          club: "Arsenal",
          injuredOnly: true,
          attrRules: [{ attrKey: "AttributeFinishing", min: 16 }],
        },
        {
          logic: "AND",
          rules: [{ id: "q1", field: "metaScore", op: "gte", value: "80" }],
        },
        "£"
      );

      expect(chips.map((c) => c.id)).toEqual([
        "minGap",
        "nationality",
        "attr_AttributeFinishing",
        "language",
        "club",
        "injuredOnly",
        "qrule_q1",
      ]);
      expect(chips.find((c) => c.id === "nationality")?.removePatch).toEqual({
        nationality: "",
      });
      expect(chips.find((c) => c.id === "attr_AttributeFinishing")?.removeAttrKey).toBe(
        "AttributeFinishing"
      );
      expect(chips.find((c) => c.id === "qrule_q1")?.removeQueryRuleId).toBe("q1");
    });
  });

  describe("critic review regression suite", () => {
    it("parses FM bracket notation (D (RLC), D/WB (L), AM (RL), ST (C)) without stranding parens", () => {
      const p1 = parsePositionTokens("D (RLC)");
      expect(p1.pitchCodes).toEqual(["DL", "DC", "DR"]);
      expect(p1.extraTokens).toEqual([]);

      const p2 = parsePositionTokens("D/WB (L), AM (RL), ST (C)");
      expect(p2.pitchCodes).toEqual(["DL", "WBL", "AML", "AMR", "ST"]);
      expect(p2.extraTokens).toEqual([]);

      const toggled = togglePitchPositionInString("ST (C)", "AML");
      expect(toggled).toBe("AML, ST");
      expect(toggled).not.toContain("(C)");

      expect(canonicalizePositionForBridge("cdm, cb, fw, stc")).toBe(
        "DC, DM, ST"
      );
    });

    it("rejects 0 as empty in parseStrictPositiveInt / normalizeUnifiedFilters (never clamps 0 to 14 or £1)", () => {
      expect(parseStrictPositiveInt("0")).toBeUndefined();
      expect(parseOptionalBound("0", 14, 65)).toBeUndefined();

      const norm = normalizeUnifiedFilters({
        ...EMPTY_UNIFIED_FILTERS,
        maxAge: "0",
        maxWage: "0",
        minCa: "0",
      });
      expect(norm.maxAge).toBe("");
      expect(norm.maxWage).toBe("");
      expect(norm.minCa).toBe("");
    });

    it("hydrates visible attrs (min=1) for multi-rule OR Query Builder so Bridge returns attrValues", () => {
      const orGroup: ScoutQueryGroup = {
        logic: "OR",
        rules: [
          {
            id: "r1",
            field: "attr",
            attrKey: "AttributePace",
            op: "gte",
            value: "17",
          },
          {
            id: "r2",
            field: "attr",
            attrKey: "AttributeFinishing",
            op: "gte",
            value: "17",
          },
        ],
      };

      const compiled = compileBridgeScoutParams(EMPTY_UNIFIED_FILTERS, orGroup);
      expect(compiled.params.attrs).toBe("AttributeFinishing:1,AttributePace:1");
      expect(compiled.recommendedLimit).toBe(WIDE_POST_FILTER_SCOUT_LIMIT);

      // Should not inject player attrs when role === "staff"
      const staffCompiled = compileBridgeScoutParams(
        { ...EMPTY_UNIFIED_FILTERS, role: "staff" },
        orGroup
      );
      expect(staffCompiled.params.attrs).toBeUndefined();
    });

    it("parses suffixed wage rules (50k, £1.5M) accurately in compileBridgeScoutParams", () => {
      const compiled = compileBridgeScoutParams(EMPTY_UNIFIED_FILTERS, {
        logic: "AND",
        rules: [{ id: "w1", field: "wage", op: "lte", value: "50k" }],
      });
      expect(compiled.params.maxWage).toBe(50_000);
    });

    it("preserves half-step negative dynamic PAs (-95, -85) in Query Builder pa & headroom rules", () => {
      const wonderkids = [
        makeItem({ refKey: "p_95", uid: 95, name: "Dyn -95", ca: 135, pa: -95 }),
        makeItem({ refKey: "p_85", uid: 85, name: "Dyn -85", ca: 130, pa: -85 }),
      ];

      const res = applyPostScanFilters(wonderkids, {
        scanKind: "person",
        filters: EMPTY_UNIFIED_FILTERS,
        queryGroup: {
          logic: "AND",
          rules: [
            { id: "pa", field: "pa", op: "gte", value: "160" },
            { id: "gap", field: "headroom", op: "gte", value: "30" },
          ],
        },
        chipFilter: "all",
        personLanguagesMap: {},
        hasPendingLanguageLookup: false,
      });

      expect(res.items.map((x) => x.name)).toEqual(["Dyn -95"]);
    });

    it("matches comma-separated position & nationality values in Query Builder post-scan", () => {
      const pool = [
        makeItem({ refKey: "p_1", uid: 1, name: "ST Brazil", position: "ST (C)", nationality: "Brazil" }),
        makeItem({ refKey: "p_2", uid: 2, name: "DC Arg", position: "D (C)", nationality: "Argentina" }),
        makeItem({ refKey: "p_3", uid: 3, name: "GK Eng", position: "GK", nationality: "England" }),
      ];

      const res = applyPostScanFilters(pool, {
        scanKind: "person",
        filters: EMPTY_UNIFIED_FILTERS,
        queryGroup: {
          logic: "AND",
          rules: [
            { id: "pos", field: "position", op: "contains", value: "ST, DC" },
            { id: "nat", field: "nationality", op: "contains", value: "Brazil, Argentina" },
          ],
        },
        chipFilter: "all",
        personLanguagesMap: {},
        hasPendingLanguageLookup: false,
      });

      expect(res.items.map((x) => x.name)).toEqual(["ST Brazil", "DC Arg"]);
    });

    it("keeps buildUnifiedSearchSignature stable when adding/removing pure post-scan filters", () => {
      const base = { ...EMPTY_UNIFIED_FILTERS, role: "player" as const, minPa: "160" };
      const withPost = { ...base, club: "Ajax", language: "Dutch", injuredOnly: true };

      expect(buildUnifiedSearchSignature("person", "", base, EMPTY_QUERY_GROUP)).toBe(
        buildUnifiedSearchSignature("person", "", withPost, EMPTY_QUERY_GROUP)
      );
      expect(buildUnifiedSearchSignature("club", "Ajax", { ...EMPTY_UNIFIED_FILTERS, gender: "female" })).not.toBe(
        buildUnifiedSearchSignature("club", "Ajax", { ...EMPTY_UNIFIED_FILTERS, gender: "all" })
      );
    });

    it("reports Bridge error clearly when personLanguagesFailed is true", () => {
      const items = [makeItem({ refKey: "p_err", languages: undefined })];
      const res = applyPostScanFilters(items, {
        scanKind: "person",
        filters: { ...EMPTY_UNIFIED_FILTERS, language: "Vietnamese" },
        queryGroup: EMPTY_QUERY_GROUP,
        chipFilter: "all",
        personLanguagesMap: {},
        hasPendingLanguageLookup: false,
        personLanguagesFailed: true,
      });
      expect(res.items).toHaveLength(0);
      expect(res.blockingReasons[0]?.detail).toContain("FM27 Bridge");
    });

    it("renders Vietnamese labels for hidden attrs in Query Builder chips", () => {
      const chips = buildActiveDetailChips(EMPTY_UNIFIED_FILTERS, {
        logic: "AND",
        rules: [
          { id: "h1", field: "attr", attrKey: "importantMatches", op: "gte", value: "15" },
          { id: "h2", field: "attr", attrKey: "injuryProneness", op: "lte", value: "8" },
        ],
      });
      expect(chips.map((c) => c.label)).toEqual([
        "Trận đấu lớn ≥ 15",
        "Dễ chấn thương ≤ 8",
      ]);
    });

    it("evaluates saved Genie Scout baseFilters in-memory for Shortlist mode", () => {
      const savedBase: UnifiedScoutFilters = {
        ...EMPTY_UNIFIED_FILTERS,
        role: "player",
        maxAge: "21",
        minPa: "160",
        position: "DC",
        contractExpiringMonths: "12",
      };
      const match = makeItem({
        age: 19,
        pa: -95,
        position: "D (RLC)",
        contractExpiry: "2033-05-01",
      });
      const nonMatch = makeItem({
        age: 26,
        pa: 170,
        position: "ST (C)",
        contractExpiry: "2036-06-30",
      });

      expect(matchesUnifiedBaseFiltersInMemory(match, savedBase, "2032-07-01")).toBe(true);
      expect(matchesUnifiedBaseFiltersInMemory(nonMatch, savedBase, "2032-07-01")).toBe(false);
    });

    it("handles non-person club filtering with gender + rep7000 chip & multiple blocking reasons", () => {
      const clubs = [
        makeItem({ refKey: "c_1", uid: 1, kind: "club", name: "Arsenal", reputation: 8500, isFemale: false }),
        makeItem({ refKey: "c_2", uid: 2, kind: "club", name: "Arsenal Women", reputation: 6500, isFemale: true }),
      ];

      const res = applyPostScanFilters(clubs, {
        scanKind: "club",
        filters: { ...EMPTY_UNIFIED_FILTERS, gender: "female" },
        queryGroup: EMPTY_QUERY_GROUP,
        chipFilter: "rep7000",
        personLanguagesMap: {},
        hasPendingLanguageLookup: false,
      });

      expect(res.items).toHaveLength(0);
      expect(res.blockingReasons.map((r) => r.kind)).toEqual(["gender", "chip"]);
    });
  });

  describe("round-2 adversarial audit regression suite", () => {
    it("parses slash-separated multi-clause positions, Vietnamese positions, and never emits WBC", () => {
      expect(parsePositionTokens("AM (RL) / ST (C)")).toEqual({
        pitchCodes: ["AML", "AMR", "ST"],
        extraTokens: [],
      });
      expect(parsePositionTokens("D (C) / DM")).toEqual({
        pitchCodes: ["DC", "DM"],
        extraTokens: [],
      });
      expect(parsePositionTokens("D (RL) / WB (R)")).toEqual({
        pitchCodes: ["DL", "DR", "WBR"],
        extraTokens: [],
      });
      expect(parsePositionTokens("D/WB (RLC)")).toEqual({
        pitchCodes: ["DL", "DC", "DR", "WBL", "WBR"],
        extraTokens: [],
      });
      expect(parsePositionTokens("LIB")).toEqual({
        pitchCodes: [],
        extraTokens: ["SW"],
      });
      // Vietnamese FM27 localization
      expect(parsePositionTokens("HV (G)")).toEqual({
        pitchCodes: ["DC"],
        extraTokens: [],
      });
      expect(parsePositionTokens("HVC (T)")).toEqual({
        pitchCodes: ["WBL"],
        extraTokens: [],
      });
      expect(parsePositionTokens("TVTC (TP) / TĐ (G)")).toEqual({
        pitchCodes: ["AML", "AMR", "ST"],
        extraTokens: [],
      });
      expect(parsePositionTokens("TM, TVPN, HV/HVC (P)")).toEqual({
        pitchCodes: ["GK", "DR", "DM", "WBR"],
        extraTokens: [],
      });
    });

    it("parses FM27 DD/MM/YYYY EndDateShortText in estimateInGameContractMonths", () => {
      expect(estimateInGameContractMonths("30/6/2027", "01/07/2026")).toBe(12);
      expect(estimateInGameContractMonths("30/06/2027", "2026-07-01")).toBe(12);
      expect(estimateInGameContractMonths("05/06/2027", "2026-06-05")).toBe(12);
      expect(estimateInGameContractMonths("6/30/2027", "2026-07-01")).toBe(12);
    });

    it("preserves existing manual filters when overlayNaturalQueryOntoUnifiedFilters parses partial NL input", () => {
      const manual: UnifiedScoutFilters = {
        ...EMPTY_UNIFIED_FILTERS,
        gender: "female",
        nationality: "Vietnam",
        minPa: "155",
        language: "Vietnamese",
        club: "Arsenal",
        attrRules: [{ attrKey: "AttributeFinishing", min: 15 }],
      };
      const parsed = parseNaturalScoutQuery("ST pace>16");
      const { filters, residualQuery } = overlayNaturalQueryOntoUnifiedFilters(
        manual,
        parsed
      );
      expect(residualQuery).toBe("");
      expect(filters.position).toBe("ST");
      expect(filters.gender).toBe("female");
      expect(filters.nationality).toBe("Vietnam");
      expect(filters.minPa).toBe("155");
      expect(filters.language).toBe("Vietnamese");
      expect(filters.club).toBe("Arsenal");
      expect(filters.attrRules).toEqual([
        { attrKey: "AttributeFinishing", min: 15 },
        { attrKey: "AttributePace", min: 17 },
      ]);
    });

    it("enforces Bridge 20-attribute cap and guards OR attr hydration when role is empty with non-player branch", () => {
      const all27 = SCOUT_ATTR_OPTIONS.map((o) => ({ attrKey: o.key, min: 14 }));
      const compiled27 = compileBridgeScoutParams({
        ...EMPTY_UNIFIED_FILTERS,
        attrRules: all27,
      });
      expect(compiled27.effectiveAttrRules).toHaveLength(MAX_BRIDGE_ATTR_FILTERS);

      const mixedOr: ScoutQueryGroup = {
        logic: "OR",
        rules: [
          { id: "a1", field: "attr", attrKey: "AttributePace", op: "gte", value: "17" },
          { id: "n1", field: "isNewgen", op: "is_true", value: "" },
        ],
      };
      // role="" with non-player OR branch must NOT inject player attr filter (would drop staff newgens)
      const compiledMixedAll = compileBridgeScoutParams(EMPTY_UNIFIED_FILTERS, mixedOr);
      expect(compiledMixedAll.params.attrs).toBeUndefined();

      // role="player" with same OR group safely hydrates AttributePace:1
      const compiledMixedPlayer = compileBridgeScoutParams(
        { ...EMPTY_UNIFIED_FILTERS, role: "player" },
        mixedOr
      );
      expect(compiledMixedPlayer.params.attrs).toBe("AttributePace:1");
    });

    it("guards Shortlist maxCa/maxPa, missing hidden attrs, DD/MM/YYYY expiry, Vietnamese nationality, and reports unsupported criteria", () => {
      const savedBase: UnifiedScoutFilters = {
        ...EMPTY_UNIFIED_FILTERS,
        maxCa: "150",
        maxPa: "180",
        position: "D/WB (L)",
        nationality: "Việt Nam",
        contractExpiringMonths: "12",
        minConsistency: "15",
        language: "Vietnamese",
        attrRules: [{ attrKey: "AttributePace", min: 15 }],
      };

      // Shortlist item without hidden attrs populated should NOT be silently wiped to 0
      const shortlistHit = makeItem({
        ca: 140,
        pa: 170,
        position: "D (L)",
        nationality: "Vietnam",
        contractExpiry: "30/6/2027",
        consistency: undefined,
        attrValues: undefined,
      });
      expect(
        matchesUnifiedBaseFiltersInMemory(shortlistHit, savedBase, "2026-07-01")
      ).toBe(true);

      // Missing/0 CA must not pass maxCa
      expect(
        matchesUnifiedBaseFiltersInMemory(
          { ...shortlistHit, ca: 0 },
          savedBase,
          "2026-07-01"
        )
      ).toBe(false);

      // Bidirectional zone matching (DC matches bare "D")
      expect(
        matchesUnifiedBaseFiltersInMemory(
          { ...shortlistHit, position: "D" },
          { ...EMPTY_UNIFIED_FILTERS, position: "DC" }
        )
      ).toBe(true);

      const unsupported = getShortlistUnsupportedFilterLabels(savedBase);
      expect(unsupported).toEqual([
        "Chỉ số RAM (1)",
        "Ngôn ngữ (Vietnamese)",
        "Chỉ số ẩn",
      ]);
    });

    it("aligns half-step negative PAs (-45, -35, -25, -15) identically across fieldMeta, customAnalytics, and C# Bridge", () => {
      const expected: Array<[number, number]> = [
        [-45, 75],
        [-35, 60],
        [-25, 45],
        [-15, 30],
      ];
      for (const [negPa, eff] of expected) {
        expect(effectivePotential(negPa)).toBe(eff);
        expect(resolveEffectivePaValue(negPa)).toBe(eff);
      }
    });

    it("builds calibrated Genie Scout filters for 1-click position/role scouting across all 4 profile modes", () => {
      const amlIf = buildPositionScoutFilters({
        positions: ["AML"],
        slotCode: "AML",
        roleCode: "IF",
        keyAttrKeys: ["dribbling", "finishing", "offTheBall", "pace"],
        referenceCa: 165,
      });
      expect(amlIf.role).toBe("player");
      expect(amlIf.position).toBe("AML");
      expect(amlIf.minCa).toBe("140");
      expect(amlIf.attrRules).toEqual([
        { attrKey: "AttributeDribbling", min: 13 },
        { attrKey: "AttributeFinishing", min: 13 },
      ]);

      const starter = buildPositionScoutFilters(
        {
          positions: ["DL"],
          keyAttrKeys: ["pace", "crossing", "stamina"],
          referenceCa: 155,
        },
        "starter"
      );
      expect(starter.minCa).toBe("145");
      expect(starter.attrRules).toHaveLength(3);

      const wk = buildPositionScoutFilters(
        {
          positions: ["GK"],
          keyAttrKeys: ["reflexes", "oneOnOnes"],
          referenceCa: 150,
        },
        "wonderkid"
      );
      expect(wk.role).toBe("gk");
      expect(wk.position).toBe("GK");
      expect(wk.maxAge).toBe("22");
      expect(wk.minPa).toBe("155");
      expect(wk.minCa).toBe("");
      expect(wk.attrRules).toEqual([
        { attrKey: "AttributeOneOnOnes", min: 11 },
        { attrKey: "AttributeReflexes", min: 11 },
      ]);

      const bargain = buildPositionScoutFilters(
        {
          positions: ["DL", "DC", "DR", "WBL", "WBR"],
          referenceCa: 150,
        },
        "bargain"
      );
      expect(bargain.position).toBe("DL,DC,DR,WBL,WBR");
      expect(bargain.contractExpiringMonths).toBe("12");
      expect(bargain.minCa).toBe("128");
    });
  });
});
