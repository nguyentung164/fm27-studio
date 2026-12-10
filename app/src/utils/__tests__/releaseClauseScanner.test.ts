import { describe, expect, it } from "vitest";
import type {
  RamContractClauseEntry,
  RamReleaseClauseHit,
} from "../../types";
import {
  CLAUSE_TYPE_LABELS_VI,
  DEFAULT_RELEASE_CLAUSE_FILTER,
  RELEASE_CLAUSE_PRESETS,
  estimateFairMarketValue,
  filterAndSortReleaseClauses,
  formatClauseSummaryVi,
  getClauseLabelVi,
  scoreReleaseClauseHit,
  summarizeReleaseClauses,
  type ReleaseClauseFilterState,
} from "../releaseClauseScanner";

function makeHit(
  overrides: Partial<RamReleaseClauseHit> = {}
): RamReleaseClauseHit {
  return {
    refKey: "p_1001",
    uid: 1001,
    dbIndex: 10,
    name: "Lamine Yamal",
    age: 19,
    ca: 145,
    pa: 175,
    headroom: 30,
    clubUid: 1708,
    clubDbIndex: 5,
    clubRefKey: "c_1708",
    clubName: "Barcelona",
    weeklyWage: 85_000,
    expiryDateIso: "2029-06-30",
    isNewgen: false,
    clauseTypeId: 1,
    clauseCode: "min_fee_release",
    clauseLabel: "Minimum Fee Release Clause",
    releaseFee: 20_000_000,
    flags: 0,
    professionalism: 16,
    ambition: 15,
    consistency: 15,
    importantMatches: 15,
    injuryProneness: 6,
    ...overrides,
  };
}

function makeClause(
  overrides: Partial<RamContractClauseEntry>
): RamContractClauseEntry {
  return {
    typeId: 1,
    code: "min_fee_release",
    category: "release_clause",
    label: "Minimum Fee Release",
    value: 15_000_000,
    subValue: null,
    flags: 0,
    isReleaseClause: true,
    ...overrides,
  };
}

describe("releaseClauseScanner — Vietnamese Clause Formatting, Valuation & Filtering", () => {
  describe("CLAUSE_TYPE_LABELS_VI & getClauseLabelVi", () => {
    it("maps core FM27 release clauses, wage clauses, extensions, and bonuses to crisp Vietnamese labels", () => {
      expect(CLAUSE_TYPE_LABELS_VI.min_fee_release).toBe(
        "Phá vỡ hợp đồng (Tối thiểu)"
      );
      expect(CLAUSE_TYPE_LABELS_VI.relegation_release).toBe(
        "Phá vỡ khi xuống hạng"
      );
      expect(CLAUSE_TYPE_LABELS_VI.min_fee_release_main_cont).toContain(
        "châu lục"
      );
      expect(CLAUSE_TYPE_LABELS_VI.yearly_wage_rise).toBe(
        "Tăng lương hằng năm"
      );
      expect(CLAUSE_TYPE_LABELS_VI.sell_on_profit_pct).toBe(
        "% Lợi nhuận bán lại"
      );
      expect(CLAUSE_TYPE_LABELS_VI.appearance_bonus).toBe("Thưởng ra sân");
      expect(CLAUSE_TYPE_LABELS_VI.match_highest_earner).toContain("cao nhất");
    });

    it("falls back cleanly to provided label or humanized code when unknown", () => {
      expect(getClauseLabelVi("unknown_custom_code", "Custom Clause")).toBe(
        "Custom Clause"
      );
      expect(getClauseLabelVi("future_clause_x", "")).toBe("Future Clause X");
      expect(getClauseLabelVi("", "")).toBe("Điều khoản khác");
    });
  });

  describe("formatClauseSummaryVi", () => {
    it("formats release clauses and cash bonuses cleanly with currency symbol", () => {
      expect(
        formatClauseSummaryVi(
          makeClause({
            code: "min_fee_release",
            category: "release_clause",
            value: 12_500_000,
          }),
          "£"
        )
      ).toBe("Phá vỡ hợp đồng (Tối thiểu): £12.50M");

      expect(
        formatClauseSummaryVi(
          makeClause({
            code: "relegation_wage_drop_alt",
            category: "wage_clause",
            isReleaseClause: false,
            value: 0,
            subValue: 25,
          }),
          "£"
        )
      ).toBe("Giảm lương khi xuống hạng: -25%");

      expect(
        formatClauseSummaryVi(
          makeClause({
            code: "promotion_wage_rise_alt",
            category: "wage_clause",
            isReleaseClause: false,
            value: 0,
            subValue: 20,
          }),
          "£"
        )
      ).toBe("Tăng lương khi thăng hạng: +20%");

      expect(
        formatClauseSummaryVi(
          makeClause({
            code: "ga_landmark_bonus",
            category: "bonus",
            isReleaseClause: false,
            value: 500_000,
            subValue: 20,
          }),
          "£"
        )
      ).toBe("Thưởng mốc bàn thắng & kiến tạo: £500K (20 bàn + kiến tạo)");

      expect(
        formatClauseSummaryVi(
          makeClause({
            code: "one_year_ext_avoid_rel",
            category: "extension",
            isReleaseClause: false,
            value: 0,
            subValue: 15,
          }),
          "£"
        )
      ).toBe("Gia hạn 1 năm nếu trụ hạng: 15 trận");

      expect(
        formatClauseSummaryVi(
          makeClause({
            code: "appearance_bonus",
            category: "bonus",
            isReleaseClause: false,
            value: 15_000,
          }),
          "€"
        )
      ).toBe("Thưởng ra sân: €15K");

      expect(
        formatClauseSummaryVi(
          makeClause({
            code: "match_highest_earner",
            category: "wage_clause",
            isReleaseClause: false,
            value: 0,
          }),
          "£"
        )
      ).toBe("Bằng lương người cao nhất CLB");
    });

    it("formats percentage clauses from subValue or value with appropriate signs", () => {
      expect(
        formatClauseSummaryVi(
          makeClause({
            code: "yearly_wage_rise",
            category: "wage_clause",
            isReleaseClause: false,
            value: 0,
            subValue: 10,
          }),
          "£"
        )
      ).toBe("Tăng lương hằng năm: +10%");

      expect(
        formatClauseSummaryVi(
          makeClause({
            code: "relegation_wage_drop",
            category: "wage_clause",
            isReleaseClause: false,
            value: 25,
            subValue: null,
          }),
          "£"
        )
      ).toBe("Giảm lương khi xuống hạng: -25%");

      expect(
        formatClauseSummaryVi(
          makeClause({
            code: "sell_on_fee_pct",
            category: "sell_on",
            isReleaseClause: false,
            value: 0,
            subValue: 20,
          }),
          "€"
        )
      ).toBe("% Phí bán lại: 20%");
    });

    it("formats landmark bonuses (goals/assists/games) and contract extensions (years/matches)", () => {
      expect(
        formatClauseSummaryVi(
          makeClause({
            code: "goal_landmark_bonus",
            category: "bonus",
            isReleaseClause: false,
            value: 500_000,
            subValue: 20,
          }),
          "£"
        )
      ).toBe("Thưởng mốc bàn thắng: £500K (20 bàn)");

      expect(
        formatClauseSummaryVi(
          makeClause({
            code: "assist_landmark_bonus",
            category: "bonus",
            isReleaseClause: false,
            value: 250_000,
            subValue: 15,
          }),
          "€"
        )
      ).toBe("Thưởng mốc kiến tạo: €250K (15 kiến tạo)");

      expect(
        formatClauseSummaryVi(
          makeClause({
            code: "club_option_ext",
            category: "extension",
            isReleaseClause: false,
            value: 2,
            subValue: null,
          }),
          "£"
        )
      ).toBe("CLB có quyền gia hạn: +2 năm");

      expect(
        formatClauseSummaryVi(
          makeClause({
            code: "one_year_ext_games",
            category: "extension",
            isReleaseClause: false,
            value: 1,
            subValue: 25,
          }),
          "£"
        )
      ).toBe("Gia hạn 1 năm sau đủ trận: +1 năm (25 trận)");
    });
  });

  describe("estimateFairMarketValue & scoreReleaseClauseHit", () => {
    it("rates a wonderkid with PA 170 and £8M release clause as 'steal'", () => {
      const scored = scoreReleaseClauseHit(
        makeHit({
          name: "Wonderkid Prodigy",
          age: 19,
          ca: 128,
          pa: 170,
          headroom: 42,
          releaseFee: 8_000_000,
        })
      );

      expect(scored.estimatedFairValue).toBeGreaterThan(35_000_000);
      expect(scored.savingsAmount).toBe(
        scored.estimatedFairValue - 8_000_000
      );
      expect(scored.discountPct).toBeGreaterThanOrEqual(75);
      expect(scored.discountPct).toBeLessThanOrEqual(99);
      expect(scored.bargainScore).toBeGreaterThanOrEqual(80);
      expect(scored.verdict).toBe("steal");
      expect(scored.verdictLabel).toBe("Món hời cực lớn");
      expect(scored.clauseLabelVi).toBe("Phá vỡ hợp đồng (Tối thiểu)");
    });

    it("rates a 32yo CA 130 player with £50M release clause as 'overpriced'", () => {
      const scored = scoreReleaseClauseHit(
        makeHit({
          name: "Aging Veteran",
          age: 32,
          ca: 130,
          pa: 132,
          headroom: 2,
          releaseFee: 50_000_000,
        })
      );

      expect(scored.estimatedFairValue).toBeLessThan(12_000_000);
      expect(scored.savingsAmount).toBeLessThan(0);
      expect(scored.discountPct).toBe(-200);
      expect(scored.verdict).toBe("overpriced");
      expect(scored.verdictLabel).toBe("Giá cao");
      expect(scored.bargainScore).toBeLessThan(35);
    });

    it("rewards high hidden professionalism/consistency and low injury proneness in bargainScore", () => {
      const base = makeHit({
        age: 22,
        ca: 142,
        pa: 162,
        releaseFee: 28_000_000,
      });

      const modelPro = scoreReleaseClauseHit({
        ...base,
        professionalism: 19,
        consistency: 18,
        injuryProneness: 3,
      });
      const fragileSlack = scoreReleaseClauseHit({
        ...base,
        professionalism: 5,
        consistency: 6,
        injuryProneness: 18,
      });

      expect(modelPro.bargainScore).toBeGreaterThan(fragileSlack.bargainScore);
      expect(modelPro.bargainScore - fragileSlack.bargainScore).toBeGreaterThanOrEqual(
        8
      );
    });

    it("clamps discountPct strictly within [-200, 99] and assigns fair/bargain tiers accurately", () => {
      const fairEstimate = estimateFairMarketValue(145, 150, 26);

      const fairHit = scoreReleaseClauseHit(
        makeHit({
          age: 26,
          ca: 145,
          pa: 150,
          releaseFee: fairEstimate,
        })
      );
      expect(fairHit.discountPct).toBe(0);
      expect(fairHit.verdict).toBe("fair");
      expect(fairHit.verdictLabel).toBe("Hợp lý");

      const bargainHit = scoreReleaseClauseHit(
        makeHit({
          age: 26,
          ca: 145,
          pa: 150,
          releaseFee: Math.round(fairEstimate * 0.78),
        })
      );
      expect(bargainHit.verdict).toBe("bargain");
      expect(bargainHit.verdictLabel).toBe("Giá phá vỡ tốt");

      const freeLikeHit = scoreReleaseClauseHit(
        makeHit({
          age: 20,
          ca: 150,
          pa: 180,
          releaseFee: 100,
        })
      );
      expect(freeLikeHit.discountPct).toBe(99);
    });
  });

  describe("filterAndSortReleaseClauses", () => {
    const dataset: RamReleaseClauseHit[] = [
      makeHit({
        uid: 1,
        refKey: "p_1",
        name: "João Neves",
        clubName: "Benfica",
        age: 19,
        ca: 142,
        pa: 174,
        releaseFee: 18_000_000,
        clauseCode: "min_fee_release",
        isNewgen: false,
      }),
      makeHit({
        uid: 2,
        refKey: "p_2",
        name: "Nguyễn Minh Khang",
        clubName: "Real Sociedad",
        age: 18,
        ca: 120,
        pa: 168,
        releaseFee: 9_500_000,
        clauseCode: "min_fee_release_main_cont",
        isNewgen: true,
      }),
      makeHit({
        uid: 3,
        refKey: "p_3",
        name: "Marco Rossi",
        clubName: "Lecce",
        age: 24,
        ca: 148,
        pa: 154,
        releaseFee: 14_000_000,
        clauseCode: "relegation_release",
        isNewgen: false,
      }),
      makeHit({
        uid: 4,
        refKey: "p_4",
        name: "Veteran Overpriced",
        clubName: "Al Hilal",
        age: 32,
        ca: 130,
        pa: 132,
        releaseFee: 50_000_000,
        clauseCode: "min_fee_release",
        isNewgen: false,
      }),
    ];

    it("filters by clauseType, maxAge, maxFee, minCa, and minPa", () => {
      const relegationOnly = filterAndSortReleaseClauses(dataset, {
        ...DEFAULT_RELEASE_CLAUSE_FILTER,
        clauseType: "relegation_release",
      });
      expect(relegationOnly.map((x) => x.uid)).toEqual([3]);

      const u20Budget = filterAndSortReleaseClauses(dataset, {
        ...DEFAULT_RELEASE_CLAUSE_FILTER,
        maxAge: 20,
        maxFee: 15_000_000,
        minPa: 160,
      });
      expect(u20Budget.map((x) => x.uid)).toEqual([2]);

      const highCa = filterAndSortReleaseClauses(dataset, {
        ...DEFAULT_RELEASE_CLAUSE_FILTER,
        minCa: 145,
      });
      expect(highCa.map((x) => x.uid)).toEqual([3]);
    });

    it("filters by newgenOnly, onlyBargains, and accent-insensitive query", () => {
      const newgens = filterAndSortReleaseClauses(dataset, {
        ...DEFAULT_RELEASE_CLAUSE_FILTER,
        newgenOnly: true,
      });
      expect(newgens.map((x) => x.uid)).toEqual([2]);

      const bargainsOnly = filterAndSortReleaseClauses(dataset, {
        ...DEFAULT_RELEASE_CLAUSE_FILTER,
        onlyBargains: true,
      });
      expect(bargainsOnly.some((x) => x.uid === 4)).toBe(false);
      expect(bargainsOnly.length).toBe(3);

      const accentInsensitive = filterAndSortReleaseClauses(dataset, {
        ...DEFAULT_RELEASE_CLAUSE_FILTER,
        query: "joao benfica",
      });
      expect(accentInsensitive.map((x) => x.uid)).toEqual([1]);

      const viQuery = filterAndSortReleaseClauses(dataset, {
        ...DEFAULT_RELEASE_CLAUSE_FILTER,
        query: "nguyen khang",
      });
      expect(viQuery.map((x) => x.uid)).toEqual([2]);
    });

    it("supports all 5 sort modes deterministically", () => {
      const byFeeAsc = filterAndSortReleaseClauses(dataset, {
        ...DEFAULT_RELEASE_CLAUSE_FILTER,
        sortBy: "fee_asc",
      });
      expect(byFeeAsc.map((x) => x.uid)).toEqual([2, 3, 1, 4]);

      const byPaDesc = filterAndSortReleaseClauses(dataset, {
        ...DEFAULT_RELEASE_CLAUSE_FILTER,
        sortBy: "pa_desc",
      });
      expect(byPaDesc.map((x) => x.uid)).toEqual([1, 2, 3, 4]);

      const byCaDesc = filterAndSortReleaseClauses(dataset, {
        ...DEFAULT_RELEASE_CLAUSE_FILTER,
        sortBy: "ca_desc",
      });
      expect(byCaDesc.map((x) => x.uid)).toEqual([3, 1, 4, 2]);

      const byAgeAsc = filterAndSortReleaseClauses(dataset, {
        ...DEFAULT_RELEASE_CLAUSE_FILTER,
        sortBy: "age_asc",
      });
      expect(byAgeAsc.map((x) => x.uid)).toEqual([2, 1, 3, 4]);

      const byBargain = filterAndSortReleaseClauses(dataset, {
        ...DEFAULT_RELEASE_CLAUSE_FILTER,
        sortBy: "bargain",
      });
      expect(byBargain[byBargain.length - 1].uid).toBe(4);
      expect(byBargain[0].bargainScore).toBeGreaterThanOrEqual(
        byBargain[1].bargainScore
      );
    });

    it("exposes 4 working 1-click presets matching the expected player profiles", () => {
      expect(RELEASE_CLAUSE_PRESETS).toHaveLength(4);

      const applyPreset = (idx: number): ReleaseClauseFilterState => ({
        ...DEFAULT_RELEASE_CLAUSE_FILTER,
        ...RELEASE_CLAUSE_PRESETS[idx].patch,
      });

      // 1. Wonderkid U21 < 25M
      expect(
        filterAndSortReleaseClauses(dataset, applyPreset(0)).map((x) => x.uid)
      ).toEqual(expect.arrayContaining([1, 2]));
      expect(
        filterAndSortReleaseClauses(dataset, applyPreset(0)).length
      ).toBe(2);

      // 2. Siêu sao PA 160+ giá hời
      expect(
        filterAndSortReleaseClauses(dataset, applyPreset(1)).length
      ).toBe(2);

      // 3. Phá vỡ khi xuống hạng
      expect(
        filterAndSortReleaseClauses(dataset, applyPreset(2)).map((x) => x.uid)
      ).toEqual([3]);

      // 4. CLB cúp châu lục (UCL)
      expect(
        filterAndSortReleaseClauses(dataset, applyPreset(3)).map((x) => x.uid)
      ).toEqual([2]);
    });
  });

  describe("summarizeReleaseClauses", () => {
    it("computes accurate KPI summary metrics across scored items", () => {
      const scored = filterAndSortReleaseClauses(
        [
          makeHit({
            uid: 10,
            age: 19,
            ca: 135,
            pa: 172,
            releaseFee: 12_000_000,
          }),
          makeHit({
            uid: 11,
            age: 20,
            ca: 130,
            pa: 158,
            releaseFee: 9_000_000,
          }),
          makeHit({
            uid: 12,
            age: 32,
            ca: 130,
            pa: 132,
            releaseFee: 50_000_000,
          }),
        ],
        DEFAULT_RELEASE_CLAUSE_FILTER
      );

      const summary = summarizeReleaseClauses(scored);
      expect(summary.total).toBe(3);
      expect(summary.stealCount).toBe(2);
      expect(summary.bargainCount).toBe(2);
      expect(summary.wonderkidCount).toBe(2);
      expect(summary.cheapestEliteFee).toBe(9_000_000);
      expect(Number.isFinite(summary.avgDiscountPct)).toBe(true);
      expect(summary.avgBargainDiscountPct).toBeGreaterThan(35);
    });

    it("handles empty list and lists without PA >= 155 players safely", () => {
      expect(summarizeReleaseClauses([])).toEqual({
        total: 0,
        stealCount: 0,
        bargainCount: 0,
        wonderkidCount: 0,
        cheapestEliteFee: null,
        avgDiscountPct: 0,
        avgBargainDiscountPct: 0,
      });

      const nonElite = filterAndSortReleaseClauses(
        [
          makeHit({
            uid: 20,
            age: 25,
            ca: 135,
            pa: 140,
            releaseFee: 10_000_000,
          }),
        ],
        DEFAULT_RELEASE_CLAUSE_FILTER
      );
      const summary = summarizeReleaseClauses(nonElite);
      expect(summary.total).toBe(1);
      expect(summary.cheapestEliteFee).toBeNull();
      expect(summary.wonderkidCount).toBe(0);
    });
  });
});
