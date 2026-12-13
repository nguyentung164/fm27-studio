import { describe, expect, it } from "vitest";
import type { ScanItem } from "../../types";
import {
  classifyNewgenTier,
  compareIntakeWindows,
  evaluateIntakeCalendar,
  evaluateIntakeWindow,
  formatIntakeWindowRange,
  GLOBAL_YOUTH_INTAKE_CALENDAR,
  parseGameDateParts,
  rankNewgenProspects,
  type YouthIntakeNationWindow,
} from "../youthIntakeCalendar";

function makePlayer(overrides: Partial<ScanItem> = {}): ScanItem {
  return {
    index: 1,
    kind: "player",
    refKey: "p_1001",
    uid: 1001,
    name: "Test Prospect",
    age: 17,
    ca: 95,
    pa: 165,
    position: "AM (C)",
    nationality: "Brazil",
    clubName: "Santos",
    isPlayer: true,
    isNewgen: true,
    ...overrides,
  };
}

describe("youthIntakeCalendar — GLOBAL_YOUTH_INTAKE_CALENDAR", () => {
  it("contains at least 28 major football nations including all required nations", () => {
    expect(GLOBAL_YOUTH_INTAKE_CALENDAR.length).toBeGreaterThanOrEqual(28);

    const requiredNations = [
      "Anh",
      "Tây Ban Nha",
      "Đức",
      "Ý",
      "Pháp",
      "Bồ Đào Nha",
      "Hà Lan",
      "Brazil",
      "Argentina",
      "Bỉ",
      "Croatia",
      "Colombia",
      "Uruguay",
      "Mexico",
      "Mỹ",
      "Nhật Bản",
      "Hàn Quốc",
      "Việt Nam",
      "Đan Mạch",
      "Na Uy",
      "Thụy Điển",
      "Thổ Nhĩ Kỳ",
      "Ba Lan",
      "Serbia",
      "Ukraine",
      "Scotland",
      "Nigeria",
      "Úc",
    ];

    const names = new Set(GLOBAL_YOUTH_INTAKE_CALENDAR.map((n) => n.nation));
    for (const nation of requiredNations) {
      expect(names.has(nation)).toBe(true);
    }
  });

  it("has valid calendar dates and regions on every entry", () => {
    const validRegions = new Set([
      "Châu Âu",
      "Nam Mỹ",
      "Châu Á",
      "Châu Phi",
      "Bắc Mỹ",
    ]);
    for (const win of GLOBAL_YOUTH_INTAKE_CALENDAR) {
      expect(validRegions.has(win.region)).toBe(true);
      expect(win.startMonth).toBeGreaterThanOrEqual(1);
      expect(win.startMonth).toBeLessThanOrEqual(12);
      expect(win.endMonth).toBeGreaterThanOrEqual(1);
      expect(win.endMonth).toBeLessThanOrEqual(12);
      expect(win.startDay).toBeGreaterThanOrEqual(1);
      expect(win.startDay).toBeLessThanOrEqual(31);
      expect(win.endDay).toBeGreaterThanOrEqual(1);
      expect(win.endDay).toBeLessThanOrEqual(31);
      expect(["S", "A", "B"]).toContain(win.youthRatingTier);
    }
  });
});

describe("youthIntakeCalendar — parseGameDateParts & formatIntakeWindowRange", () => {
  it("parses ISO, DMY, and English text dates", () => {
    expect(parseGameDateParts("2027-03-18")).toEqual({ y: 2027, m: 3, d: 18 });
    expect(parseGameDateParts("18/03/2027")).toEqual({ y: 2027, m: 3, d: 18 });
    expect(parseGameDateParts("18 Mar 2027")).toEqual({ y: 2027, m: 3, d: 18 });
    expect(parseGameDateParts("Mar 18, 2027")).toEqual({
      y: 2027,
      m: 3,
      d: 18,
    });
    expect(parseGameDateParts("invalid-date")).toBeNull();
    expect(parseGameDateParts("2027-02-30")).toBeNull();
  });

  it("formats window range cleanly with zero-padded day/month", () => {
    const vietnam = GLOBAL_YOUTH_INTAKE_CALENDAR.find(
      (n) => n.englishName === "Vietnam"
    )!;
    expect(formatIntakeWindowRange(vietnam)).toBe("01/09 – 05/10");
  });
});

describe("youthIntakeCalendar — evaluateIntakeCalendar", () => {
  it("marks active windows with daysAway=0 and sorts active before upcoming and later", () => {
    // On March 20, major European intakes + Argentina + Mexico + Australia are active
    const evaluated = evaluateIntakeCalendar("2027-03-20");

    const england = evaluated.find((n) => n.englishName === "England")!;
    const brazil = evaluated.find((n) => n.englishName === "Brazil")!;
    const australia = evaluated.find((n) => n.englishName === "Australia")!;

    expect(england.status).toBe("active");
    expect(england.daysAway).toBe(0);

    expect(australia.status).toBe("active");
    expect(australia.daysAway).toBe(0);

    expect(brazil.status).toBe("later");
    // 2027-03-20 to 2027-09-15 = 11 + 30 + 31 + 30 + 31 + 31 + 15 = 179 days
    expect(brazil.daysAway).toBe(179);

    // Ordering invariant: all active come before upcoming, which come before later
    const statusRank = { active: 0, upcoming: 1, later: 2 } as const;
    for (let i = 1; i < evaluated.length; i += 1) {
      const prev = evaluated[i - 1];
      const curr = evaluated[i];
      expect(statusRank[prev.status]).toBeLessThanOrEqual(
        statusRank[curr.status]
      );
      if (prev.status === curr.status) {
        expect(prev.daysAway).toBeLessThanOrEqual(curr.daysAway);
      }
    }
  });

  it("identifies upcoming nations within 45 days and wraps accurately across New Year", () => {
    // On Jan 20, Australia (Feb 15) is 26 days away -> upcoming
    // Germany (Mar 10) is 49 days away -> later
    const evaluated = evaluateIntakeCalendar("2027-01-20");
    const australia = evaluated.find((n) => n.englishName === "Australia")!;
    const germany = evaluated.find((n) => n.englishName === "Germany")!;

    expect(australia.status).toBe("upcoming");
    expect(australia.daysAway).toBe(26);
    expect(evaluated[0].englishName).toBe("Australia");

    expect(germany.status).toBe("later");
    expect(germany.daysAway).toBe(49);

    // Circular rollover across year end: Dec 20, 2027 -> Australia Feb 15, 2028 (11 + 31 + 15 = 57 days)
    const decEvaluated = evaluateIntakeCalendar("2027-12-20");
    const ausDec = decEvaluated.find((n) => n.englishName === "Australia")!;
    expect(ausDec.daysAway).toBe(57);
    expect(ausDec.status).toBe("later");

    // Circular rollover across leap year: May 1, 2027 -> England Mar 12, 2028 (2028 is leap year -> 316 days)
    const mayEvaluated = evaluateIntakeCalendar("2027-05-01");
    const engMay = mayEvaluated.find((n) => n.englishName === "England")!;
    expect(engMay.daysAway).toBe(316);
    expect(engMay.status).toBe("later");
  });

  it("handles year-wrapping windows (Dec -> Jan) cleanly on both sides of New Year", () => {
    const wrappingWindow: YouthIntakeNationWindow = {
      nation: "TestWrap",
      englishName: "TestWrap",
      region: "Châu Âu",
      startMonth: 12,
      startDay: 20,
      endMonth: 1,
      endDay: 10,
      youthRatingTier: "A",
    };

    expect(evaluateIntakeWindow(wrappingWindow, "2027-12-25")).toMatchObject({
      status: "active",
      daysAway: 0,
    });
    expect(evaluateIntakeWindow(wrappingWindow, "2028-01-05")).toMatchObject({
      status: "active",
      daysAway: 0,
    });
    expect(evaluateIntakeWindow(wrappingWindow, "2027-12-01")).toMatchObject({
      status: "upcoming",
      daysAway: 19,
    });
  });
});

describe("youthIntakeCalendar — rankNewgenProspects", () => {
  it("filters to isNewgen === true when flagged newgens exist, excludes non-players, and sorts by effective PA desc then headroom desc", () => {
    const items: ScanItem[] = [
      // Club should be ignored
      {
        index: 0,
        kind: "club",
        refKey: "c_1",
        uid: 1,
        name: "FC Barcelona",
        ca: 150,
        pa: 190,
        age: 18,
        isNewgen: true,
      },
      // Real player (not newgen) should be excluded because flagged newgens exist
      makePlayer({
        uid: 10,
        refKey: "p_10",
        name: "Real Wonderkid",
        age: 17,
        ca: 130,
        pa: 195,
        isNewgen: false,
      }),
      // Newgen with dynamic PA -10 (effective PA = 185, headroom = 185 - 90 = 95)
      makePlayer({
        uid: 11,
        refKey: "p_11",
        name: "Dynamic Gem",
        age: 16,
        ca: 90,
        pa: -10,
        isNewgen: true,
      }),
      // Newgen with fixed PA 185, higher CA (headroom = 185 - 125 = 60 -> ranks below Dynamic Gem)
      makePlayer({
        uid: 12,
        refKey: "p_12",
        name: "Ready Newgen",
        age: 18,
        ca: 125,
        pa: 185,
        isNewgen: true,
      }),
      // Elite tier (PA 162, headroom 72)
      makePlayer({
        uid: 13,
        refKey: "p_13",
        name: "Elite Prospect",
        age: 17,
        ca: 90,
        pa: 162,
        isNewgen: true,
      }),
      // Promising tier (PA 145)
      makePlayer({
        uid: 14,
        refKey: "p_14",
        name: "Solid Prospect",
        age: 18,
        ca: 100,
        pa: 145,
        isNewgen: true,
      }),
      // Too old for default maxAge=19
      makePlayer({
        uid: 15,
        refKey: "p_15",
        name: "Older Newgen",
        age: 22,
        ca: 140,
        pa: 180,
        isNewgen: true,
      }),
    ];

    const ranked = rankNewgenProspects(items, { maxAge: 19, minPa: 140 });
    expect(ranked.map((p) => p.name)).toEqual([
      "Dynamic Gem",
      "Ready Newgen",
      "Elite Prospect",
      "Solid Prospect",
    ]);

    expect(ranked[0].headroom).toBe(95);
    expect(ranked[0].tier).toBe("generational");
    expect(ranked[1].headroom).toBe(60);
    expect(ranked[1].tier).toBe("generational");
    expect(ranked[2].headroom).toBe(72);
    expect(ranked[2].tier).toBe("elite");
    expect(ranked[3].headroom).toBe(45);
    expect(ranked[3].tier).toBe("promising");
  });

  it("supports optional fallback when zero players have isNewgen flagged", () => {
    const unflaggedItems: ScanItem[] = [
      makePlayer({
        uid: 21,
        name: "Young Talent A",
        age: 17,
        ca: 100,
        pa: 170,
        isNewgen: undefined,
      }),
      makePlayer({
        uid: 22,
        name: "Young Talent B",
        age: 18,
        ca: 110,
        pa: 150,
        isNewgen: false,
      }),
    ];

    // Fallback enabled by default
    const fallbackRes = rankNewgenProspects(unflaggedItems, {
      maxAge: 19,
      minPa: 140,
    });
    expect(fallbackRes.map((p) => p.name)).toEqual([
      "Young Talent A",
      "Young Talent B",
    ]);

    // Fallback explicitly disabled
    const strictRes = rankNewgenProspects(unflaggedItems, {
      maxAge: 19,
      minPa: 140,
      fallbackWhenNoneFlagged: false,
    });
    expect(strictRes).toEqual([]);
  });

  it("filters by nationQuery across Vietnamese and English aliases", () => {
    const items: ScanItem[] = [
      makePlayer({
        uid: 31,
        name: "English Star",
        nationality: "England",
        pa: 175,
        isNewgen: true,
      }),
      makePlayer({
        uid: 32,
        name: "Spanish Star",
        nationality: "Tây Ban Nha",
        pa: 172,
        isNewgen: true,
      }),
      makePlayer({
        uid: 33,
        name: "Brazilian Star",
        nationality: "Brazil",
        pa: 180,
        isNewgen: true,
      }),
    ];

    expect(
      rankNewgenProspects(items, { nationQuery: "Anh" }).map((p) => p.name)
    ).toEqual(["English Star"]);
    expect(
      rankNewgenProspects(items, { nationQuery: "Spain" }).map((p) => p.name)
    ).toEqual(["Spanish Star"]);
    expect(
      rankNewgenProspects(items, { nationQuery: "brazil" }).map((p) => p.name)
    ).toEqual(["Brazilian Star"]);
  });

  it("classifies prospect tiers accurately at boundaries", () => {
    expect(classifyNewgenTier(175)).toBe("generational");
    expect(classifyNewgenTier(174)).toBe("elite");
    expect(classifyNewgenTier(155)).toBe("elite");
    expect(classifyNewgenTier(154)).toBe("promising");
  });
});

describe("youthIntakeCalendar — compareIntakeWindows", () => {
  const evaluated = evaluateIntakeCalendar("2026-03-15");

  it("sorts by days remaining with active windows first (asc)", () => {
    const sorted = [...evaluated].sort((a, b) =>
      compareIntakeWindows(a, b, "daysAway", "asc")
    );
    const values = sorted.map((w) => (w.status === "active" ? 0 : w.daysAway));
    for (let i = 1; i < values.length; i++) {
      expect(values[i]).toBeGreaterThanOrEqual(values[i - 1]);
    }
  });

  it("sorts tiers best-first in desc and returns 0 on ties", () => {
    const sorted = [...evaluated].sort((a, b) =>
      compareIntakeWindows(a, b, "tier", "desc")
    );
    expect(sorted[0].youthRatingTier).toBe("S");
    expect(sorted[sorted.length - 1].youthRatingTier).toBe("B");
    const s = evaluated.filter((w) => w.youthRatingTier === "S");
    if (s.length >= 2) {
      expect(compareIntakeWindows(s[0], s[1], "tier", "asc")).toBe(0);
    }
  });

  it("sorts by window start date and nation name", () => {
    const byWindow = [...evaluated].sort((a, b) =>
      compareIntakeWindows(a, b, "window", "asc")
    );
    const keys = byWindow.map((w) => w.startMonth * 100 + w.startDay);
    expect([...keys].sort((x, y) => x - y)).toEqual(keys);

    const byNationDesc = [...evaluated].sort((a, b) =>
      compareIntakeWindows(a, b, "nation", "desc")
    );
    expect(
      byNationDesc[0].nation.localeCompare(byNationDesc[1].nation, "vi")
    ).toBeGreaterThanOrEqual(0);
  });
});
