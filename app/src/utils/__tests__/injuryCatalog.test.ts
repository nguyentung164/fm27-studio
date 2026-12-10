import { describe, expect, it } from "vitest";
import type { RamInjuryEntry } from "../../types";
import {
  classifyInjurySeverity,
  formatInjuryDaysRange,
  getInjuryCategoryLabel,
  matchInjuryEntry,
} from "../injuryCatalog";

function makeInjury(
  overrides: Partial<RamInjuryEntry> & Pick<RamInjuryEntry, "name">
): RamInjuryEntry {
  return {
    dbIndex: 1,
    uid: 500001,
    refKey: "inj_1",
    ...overrides,
  };
}

describe("injuryCatalog — FM27 Injury classification, formatting & matching", () => {
  describe("classifyInjurySeverity", () => {
    it("classifies severity thresholds cleanly based on maxDays", () => {
      expect(classifyInjurySeverity(makeInjury({ name: "ACL Tear", maxDays: 240 })).level).toBe(
        "critical"
      );
      expect(classifyInjurySeverity(makeInjury({ name: "Broken Leg", maxDays: 90 })).level).toBe(
        "critical"
      );
      expect(classifyInjurySeverity(makeInjury({ name: "Torn Hamstring", maxDays: 89 })).level).toBe(
        "severe"
      );
      expect(classifyInjurySeverity(makeInjury({ name: "Ankle Ligaments", maxDays: 30 })).level).toBe(
        "severe"
      );
      expect(classifyInjurySeverity(makeInjury({ name: "Pulled Hamstring", maxDays: 24 })).level).toBe(
        "moderate"
      );
      expect(classifyInjurySeverity(makeInjury({ name: "Groin Strain", maxDays: 10 })).level).toBe(
        "moderate"
      );
      expect(classifyInjurySeverity(makeInjury({ name: "Dead Leg", maxDays: 9 })).level).toBe(
        "mild"
      );
      expect(classifyInjurySeverity(makeInjury({ name: "Bruised Shin", maxDays: 2 })).level).toBe(
        "mild"
      );
    });

    it("derives maxDays from minDays + extraDays when maxDays is omitted", () => {
      expect(
        classifyInjurySeverity(makeInjury({ name: "Fracture", minDays: 60, extraDays: 35 })).level
      ).toBe("critical");
      expect(
        classifyInjurySeverity(makeInjury({ name: "Sprain", minDays: 20, extraDays: 15 })).level
      ).toBe("severe");
      expect(
        classifyInjurySeverity(makeInjury({ name: "Knock", minDays: 5, extraDays: 6 })).level
      ).toBe("moderate");
    });

    it("falls back to seriousness / severity when days are missing", () => {
      expect(
        classifyInjurySeverity(makeInjury({ name: "Unknown Critical", seriousness: 4 })).level
      ).toBe("critical");
      expect(
        classifyInjurySeverity(makeInjury({ name: "Unknown Severe", severity: 4 })).level
      ).toBe("severe");
      expect(
        classifyInjurySeverity(makeInjury({ name: "Unknown Moderate", severity: 2 })).level
      ).toBe("moderate");
      expect(classifyInjurySeverity(makeInjury({ name: "Unknown Mild" })).level).toBe("mild");
    });

    it("returns non-empty Vietnamese label and dark/light tonal classes", () => {
      const meta = classifyInjurySeverity(makeInjury({ name: "ACL", maxDays: 180 }));
      expect(meta.label).toBe("Nghiêm trọng");
      expect(meta.darkClass).toBeTruthy();
      expect(meta.lightClass).toBeTruthy();
    });
  });

  describe("formatInjuryDaysRange", () => {
    it("formats short and medium durations in days", () => {
      expect(formatInjuryDaysRange(makeInjury({ name: "Knock", minDays: 1, maxDays: 1 }))).toBe(
        "1 ngày"
      );
      expect(
        formatInjuryDaysRange(makeInjury({ name: "Strain", minDays: 7, maxDays: 14 }))
      ).toBe("7–14 ngày");
      expect(
        formatInjuryDaysRange(makeInjury({ name: "Pulled Hamstring", minDays: 14, extraDays: 10 }))
      ).toBe("14–24 ngày");
      expect(
        formatInjuryDaysRange(makeInjury({ name: "Ankle Sprain", minDays: 30, maxDays: 45 }))
      ).toBe("30–45 ngày");
    });

    it("formats long-term injuries cleanly in months", () => {
      expect(
        formatInjuryDaysRange(makeInjury({ name: "Broken Ankle", minDays: 90, maxDays: 150 }))
      ).toBe("3–5 tháng");
      expect(
        formatInjuryDaysRange(makeInjury({ name: "Cruciate", minDays: 180, maxDays: 240 }))
      ).toBe("6–8 tháng");
      expect(
        formatInjuryDaysRange(makeInjury({ name: "Surgery", minDays: 90, maxDays: 90 }))
      ).toBe("3 tháng");
      expect(
        formatInjuryDaysRange(makeInjury({ name: "Tear", minDays: 30, maxDays: 60 }))
      ).toBe("1–2 tháng");
    });

    it("handles single maxDays-only or missing days gracefully", () => {
      expect(formatInjuryDaysRange(makeInjury({ name: "Rest", maxDays: 5 }))).toBe("5 ngày");
      expect(formatInjuryDaysRange(makeInjury({ name: "Unknown" }))).toBe("—");
      expect(formatInjuryDaysRange(makeInjury({ name: "Zero", minDays: 0, maxDays: 0 }))).toBe("—");
    });
  });

  describe("getInjuryCategoryLabel", () => {
    it("maps known FM injury categories to readable Vietnamese labels", () => {
      expect(getInjuryCategoryLabel(0)).toBe("Thân trên / Chung");
      expect(getInjuryCategoryLabel(1)).toBe("Bệnh lý / Nhiễm trùng");
      expect(getInjuryCategoryLabel(2)).toBe("Cơ / Chi dưới");
      expect(getInjuryCategoryLabel(3)).toBe("Khớp / Dây chằng");
      expect(getInjuryCategoryLabel(4)).toBe("Xương / Va chạm");
    });

    it("handles unknown and invalid categories gracefully", () => {
      expect(getInjuryCategoryLabel(42)).toBe("Nhóm #42");
      expect(getInjuryCategoryLabel(undefined)).toBe("Chưa phân loại");
      expect(getInjuryCategoryLabel(-1)).toBe("Chưa phân loại");
      expect(getInjuryCategoryLabel(Number.NaN)).toBe("Chưa phân loại");
    });
  });

  describe("matchInjuryEntry", () => {
    const catalog: RamInjuryEntry[] = [
      makeInjury({
        dbIndex: 0,
        uid: 500001,
        name: "Gân kheo",
        maxDays: 10,
      }),
      makeInjury({
        dbIndex: 1,
        uid: 500002,
        name: "Gân kheo bị kéo căng",
        shortName: "kéo căng gân kheo",
        maxDays: 24,
        isRecurring: true,
      }),
      makeInjury({
        dbIndex: 2,
        uid: 500003,
        name: "Pulled Hamstring",
        shortName: "a pulled hamstring",
        maxDays: 21,
      }),
      makeInjury({
        dbIndex: 3,
        uid: 500004,
        name: "Nhiễm virus",
        shortName: "cảm cúm virus",
        maxDays: 8,
        contagious: true,
      }),
      makeInjury({
        dbIndex: 4,
        uid: 500005,
        name: "Đứt dây chằng chéo trước (ACL)",
        maxDays: 240,
      }),
    ];

    it("matches exact normalized name and shortName first (diacritic- and case-insensitive)", () => {
      expect(matchInjuryEntry("Gân kheo bị kéo căng", catalog)?.uid).toBe(500002);
      expect(matchInjuryEntry("gan kheo bi keo cang", catalog)?.uid).toBe(500002);
      expect(matchInjuryEntry("KÉO CĂNG GÂN KHEO", catalog)?.uid).toBe(500002);
      expect(matchInjuryEntry("a pulled hamstring", catalog)?.uid).toBe(500003);
      expect(matchInjuryEntry("Gân kheo", catalog)?.uid).toBe(500001);
    });

    it("matches injury status strings with duration suffix against the longest matching entry", () => {
      expect(matchInjuryEntry("Gân kheo bị kéo căng (2 tuần)", catalog)?.uid).toBe(500002);
      expect(matchInjuryEntry("Bị Gân kheo bị kéo căng nặng - 3 tuần", catalog)?.uid).toBe(
        500002
      );
      expect(matchInjuryEntry("Out with a pulled hamstring (3 weeks)", catalog)?.uid).toBe(
        500003
      );
    });

    it("matches when catalog entry name contains the injury query (vice versa)", () => {
      expect(matchInjuryEntry("dây chằng chéo trước", catalog)?.uid).toBe(500005);
      expect(matchInjuryEntry("virus", catalog)?.uid).toBe(500004);
      expect(matchInjuryEntry("Hamstring", catalog)?.uid).toBe(500003);
    });

    it("returns null for empty, short-noise, unknown, or empty-catalog inputs", () => {
      expect(matchInjuryEntry(undefined, catalog)).toBeNull();
      expect(matchInjuryEntry(null, catalog)).toBeNull();
      expect(matchInjuryEntry("", catalog)).toBeNull();
      expect(matchInjuryEntry("   ", catalog)).toBeNull();
      expect(matchInjuryEntry("a", catalog)).toBeNull();
      expect(matchInjuryEntry("Gãy xương quai xanh", catalog)).toBeNull();
      expect(matchInjuryEntry("Pulled Hamstring", [])).toBeNull();
    });
  });
});
