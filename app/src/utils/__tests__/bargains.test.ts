import { describe, it, expect } from "vitest";
import {
  buildFallbackBargainsFromScan,
  computeBargainSummary,
  computeMonthsLeft,
  filterAndSortBargains,
  formatGbpCompact,
  parseMoneySegment,
  parseTransferValueMaxFromText,
  resolveEffectivePa,
  type BargainFilterState,
  type BargainItem,
} from "../bargains";
import type { ScanItem } from "../../types";

function makeBargain(
  overrides: Partial<BargainItem> & Pick<BargainItem, "refKey" | "uid" | "name">
): BargainItem {
  return {
    dbIdx: overrides.uid,
    age: 22,
    position: "MC",
    club: "Benfica",
    nationality: "Portugal",
    ca: 145,
    pa: 170,
    gap: 25,
    valueRange: "£25M - £35M",
    estimatedValueMax: 35_000_000,
    wage: 45_000,
    contractExpiry: "2028-06-30",
    monthsLeft: 24,
    releaseClause: 0,
    releaseClauseType: "",
    valueDiscountPct: 0,
    isUnhappy: false,
    isTransferListed: false,
    isFreeAgent: false,
    consistency: 14,
    importantMatches: 14,
    professionalism: 15,
    injuryProneness: 7,
    bargainScore: 70,
    bargainTags: [],
    ...overrides,
  };
}

function makeFilter(overrides: Partial<BargainFilterState> = {}): BargainFilterState {
  return {
    mode: "all",
    query: "",
    maxAge: 0,
    minPa: 0,
    maxFee: 0,
    contractMonths: 12,
    sortBy: "bargainScore",
    sortDir: "desc",
    ...overrides,
  };
}

describe("bargains — PA resolution, money parsing & summary statistics", () => {
  it("resolves static and FM dynamic negative PA bands accurately", () => {
    expect(resolveEffectivePa(174)).toBe(174);
    expect(resolveEffectivePa(-10)).toBe(185);
    expect(resolveEffectivePa(-95)).toBe(175);
    expect(resolveEffectivePa(-9)).toBe(165);
    expect(resolveEffectivePa(-8)).toBe(145);
    expect(resolveEffectivePa(Number.NaN)).toBe(0);
  });

  it("parses transfer value ranges, money segments, GBP compact formatting, and months left", () => {
    expect(parseMoneySegment("£14.5M")).toBe(14_500_000);
    expect(parseMoneySegment("€650K/w")).toBe(650_000);
    expect(parseMoneySegment("Not for sale")).toBe(0);
    expect(parseTransferValueMaxFromText("£12M - £18.5M")).toBe(18_500_000);
    expect(parseTransferValueMaxFromText("Not for sale")).toBe(0);

    expect(formatGbpCompact(1_150_000_000)).toBe("£1.15B");
    expect(formatGbpCompact(25_400_000)).toBe("£25.4M");
    expect(formatGbpCompact(4_250_000)).toBe("£4.25M");
    expect(formatGbpCompact(350_000)).toBe("£350K");
    expect(formatGbpCompact(0)).toBe("—");

    expect(computeMonthsLeft("2027-06-30", "2026-12-30")).toBe(6);
    expect(computeMonthsLeft("30/06/2027", "30/06/2026")).toBe(12);
    expect(computeMonthsLeft("30 Jun 2027", "2027-01-30")).toBe(5);
  });

  it("computes release clause counts, average discount %, Bosman count, and top bargain", () => {
    const items: BargainItem[] = [
      makeBargain({
        refKey: "b1",
        uid: 1,
        name: "Release Clause Gem",
        estimatedValueMax: 60_000_000,
        releaseClause: 24_000_000,
        valueDiscountPct: 60,
        bargainScore: 92,
        bargainTags: ["release_clause", "wonderkid"],
      }),
      makeBargain({
        refKey: "b2",
        uid: 2,
        name: "Bosman Expiring",
        monthsLeft: 5,
        valueDiscountPct: 40,
        bargainScore: 84,
        bargainTags: ["expiring"],
      }),
      makeBargain({
        refKey: "b3",
        uid: 3,
        name: "Free Agent Vet",
        isFreeAgent: true,
        monthsLeft: -1,
        isUnhappy: true,
        bargainScore: 76,
        bargainTags: ["free_agent", "unhappy"],
      }),
    ];

    const stats = computeBargainSummary(items);
    expect(stats.totalCount).toBe(3);
    expect(stats.releaseClauseCount).toBe(1);
    expect(stats.avgDiscountPct).toBe(50);
    expect(stats.bestDiscountItem?.refKey).toBe("b1");
    expect(stats.expiringCount).toBe(1);
    expect(stats.bosmanCount).toBe(1);
    expect(stats.freeAgentCount).toBe(1);
    expect(stats.unhappyCount).toBe(1);
    expect(stats.wonderkidCount).toBe(1);
    expect(stats.topScore).toBe(92);
    expect(stats.topItem?.refKey).toBe("b1");
  });
});

describe("bargains — fallback scan adapter (buildFallbackBargainsFromScan)", () => {
  it("scores free agents, expiring Bosmans, undervalued wonderkids, applies injury penalty, and ignores non-players", () => {
    const scanItems: ScanItem[] = [
      {
        index: 1,
        kind: "club",
        refKey: "club_1",
        uid: 10,
        name: "Should Be Ignored FC",
        ca: 180,
      },
      {
        index: 2,
        kind: "player",
        isPlayer: true,
        refKey: "wk_steal",
        uid: 20,
        name: "Undervalued Wonderkid",
        age: 19,
        position: "AMC",
        clubName: "River Plate",
        nationality: "Argentina",
        ca: 142,
        pa: 182,
        value: "£8M - £10M",
        wage: "£12K/w",
        contractExpiry: "2027-06-30",
        consistency: 16,
        importantMatches: 16,
        professionalism: 17,
        injuryProneness: 6,
      },
      {
        index: 3,
        kind: "player",
        isPlayer: true,
        refKey: "fragile_clone",
        uid: 21,
        name: "Injury-Prone Twin",
        age: 19,
        position: "AMC",
        clubName: "River Plate",
        nationality: "Argentina",
        ca: 142,
        pa: 182,
        value: "£8M - £10M",
        wage: "£12K/w",
        contractExpiry: "2027-06-30",
        consistency: 16,
        importantMatches: 16,
        professionalism: 17,
        injuryProneness: 18,
      },
      {
        index: 4,
        kind: "player",
        isPlayer: true,
        refKey: "free_star",
        uid: 22,
        name: "Free Agent Midfielder",
        age: 26,
        position: "DM",
        clubName: "",
        isUnemployed: true,
        ca: 152,
        pa: 158,
        value: "",
        wage: 0,
        contractExpiry: "",
      },
      {
        index: 5,
        kind: "player",
        isPlayer: true,
        refKey: "overpriced_avg",
        uid: 23,
        name: "Overpriced Average",
        age: 28,
        position: "DC",
        clubName: "Rich FC",
        ca: 120,
        pa: 122,
        value: "£25M - £30M",
        contractExpiry: "2030-06-30",
      },
    ];

    const res = buildFallbackBargainsFromScan(scanItems, "2026-12-30");
    expect(res.ok).toBe(true);
    expect(res.isFallback).toBe(true);
    expect(res.scanned).toBe(4); // club ignored
    expect(res.items.find((i) => i.refKey === "overpriced_avg")).toBeUndefined();

    const wk = res.items.find((i) => i.refKey === "wk_steal");
    const fragile = res.items.find((i) => i.refKey === "fragile_clone");
    const free = res.items.find((i) => i.refKey === "free_star");

    expect(wk).toBeDefined();
    expect(wk!.bargainTags).toEqual(
      expect.arrayContaining(["expiring", "wonderkid", "undervalued"])
    );
    expect(wk!.monthsLeft).toBe(6);
    expect(wk!.valueDiscountPct).toBeGreaterThan(50);

    expect(fragile).toBeDefined();
    expect(wk!.bargainScore).toBeGreaterThan(fragile!.bargainScore);

    expect(free).toBeDefined();
    expect(free!.isFreeAgent).toBe(true);
    expect(free!.bargainTags).toContain("free_agent");

    // Sorted descending by bargainScore
    for (let i = 1; i < res.items.length; i++) {
      expect(res.items[i - 1].bargainScore).toBeGreaterThanOrEqual(res.items[i].bargainScore);
    }
  });
});

describe("bargains — mode filtering & sorting (filterAndSortBargains)", () => {
  const dataset: BargainItem[] = [
    makeBargain({
      refKey: "rc",
      uid: 1,
      name: "Benjamin Šeško",
      age: 22,
      club: "RB Leipzig",
      pa: 176,
      estimatedValueMax: 65_000_000,
      releaseClause: 22_000_000,
      valueDiscountPct: 66,
      bargainScore: 91,
      bargainTags: ["release_clause", "undervalued"],
    }),
    makeBargain({
      refKey: "exp",
      uid: 2,
      name: "Jonathan David",
      age: 25,
      club: "Lille",
      pa: 162,
      estimatedValueMax: 45_000_000,
      monthsLeft: 5,
      bargainScore: 84,
      bargainTags: ["expiring"],
    }),
    makeBargain({
      refKey: "free",
      uid: 3,
      name: "Adrien Rabiot",
      age: 29,
      club: "",
      pa: 158,
      isFreeAgent: true,
      monthsLeft: -1,
      bargainScore: 79,
      bargainTags: ["free_agent"],
    }),
    makeBargain({
      refKey: "unhappy",
      uid: 4,
      name: "Disgruntled Winger",
      age: 24,
      club: "Chelsea",
      pa: -95, // dynamic effective PA = 175
      estimatedValueMax: 30_000_000,
      isUnhappy: true,
      isTransferListed: true,
      monthsLeft: 24,
      bargainScore: 77,
      bargainTags: ["unhappy"],
    }),
  ];

  it("filters cleanly by every BargainMode, maxFee (honoring release clause & Bosman/free), and accent-insensitive query", () => {
    // Release clause mode + maxFee 25M passes Šeško despite £65M market value because releaseClause is £22M
    const rcOnly = filterAndSortBargains(
      dataset,
      makeFilter({ mode: "release_clause", maxFee: 25_000_000 })
    );
    expect(rcOnly.map((i) => i.refKey)).toEqual(["rc"]);

    // Expiring mode excludes free agents and respects contractMonths
    const expOnly = filterAndSortBargains(
      dataset,
      makeFilter({ mode: "expiring", contractMonths: 6, maxFee: 10_000_000 })
    );
    expect(expOnly.map((i) => i.refKey)).toEqual(["exp"]);

    // Free mode
    const freeOnly = filterAndSortBargains(
      dataset,
      makeFilter({ mode: "free", maxFee: 1_000_000 })
    );
    expect(freeOnly.map((i) => i.refKey)).toEqual(["free"]);

    // Unhappy mode
    const unhappyOnly = filterAndSortBargains(dataset, makeFilter({ mode: "unhappy" }));
    expect(unhappyOnly.map((i) => i.refKey)).toEqual(["unhappy"]);

    // Undervalued mode
    const undervaluedOnly = filterAndSortBargains(dataset, makeFilter({ mode: "undervalued" }));
    expect(undervaluedOnly.map((i) => i.refKey)).toEqual(["rc"]);

    // Accent-insensitive query ("sesko" -> "Benjamin Šeško")
    const searched = filterAndSortBargains(dataset, makeFilter({ query: "sesko" }));
    expect(searched.map((i) => i.refKey)).toEqual(["rc"]);
  });

  it("sorts accurately by effective PA (including negative dynamic PA), releaseClause, and monthsLeft", () => {
    const byPaDesc = filterAndSortBargains(
      dataset,
      makeFilter({ sortBy: "pa", sortDir: "desc" })
    );
    // 176 (rc), 175 (-95 unhappy), 162 (exp), 158 (free)
    expect(byPaDesc.map((i) => i.refKey)).toEqual(["rc", "unhappy", "exp", "free"]);

    const byClauseAsc = filterAndSortBargains(
      dataset,
      makeFilter({ sortBy: "releaseClause", sortDir: "asc" })
    );
    expect(byClauseAsc[0].refKey).toBe("rc");

    const byMonthsAsc = filterAndSortBargains(
      dataset,
      makeFilter({ sortBy: "monthsLeft", sortDir: "asc" })
    );
    expect(byMonthsAsc[0].refKey).toBe("free");
    expect(byMonthsAsc[1].refKey).toBe("exp");
  });
});
