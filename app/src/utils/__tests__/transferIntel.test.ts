import { describe, expect, it } from "vitest";
import {
  AGENT_QUICK_ACTIONS,
  TRANSFER_INTEL_ACTION_OPS,
  classifyClauseDirection,
  classifyInterestSentiment,
  estimateOfferedFairValue,
  filterAndSortTransferClauses,
  normalizeTransferClauseAction,
  normalizeTransferIntelActionOp,
  parseBuyoutAmount,
  scoreOfferedPlayerValue,
  sortOfferedPlayers,
  summarizeSellableBuyableClauses,
  type TransferClauseItem,
  type TransferOfferedPlayer,
} from "../transferIntel";

function makeClause(
  overrides: Partial<TransferClauseItem> = {}
): TransferClauseItem {
  return {
    id: "cl_1",
    clauseRefKey: "clause_in_0_cl_1",
    direction: "in",
    bucket: "in",
    playerName: "Dominic Solanke",
    playerUid: 29098765,
    playerRefKey: "p_29098765",
    buyingClub: "Tottenham Hotspur",
    sellingClub: "Liverpool",
    clauseType: "Sell-on Percentage",
    title: "20% of Profit From Next Sale",
    description: "Liverpool nhận 20% lợi nhuận từ lần bán kế tiếp",
    progress: "Đang hiệu lực",
    valueString: "20%",
    buyoutString: "£6.5M",
    buyoutCashValue: 6_500_000,
    expiryDate: "2029-06-30",
    monthsLeft: 30,
    paymentsLeft: 0,
    humanIsBuying: false,
    canBuyClause: false,
    canSellClause: true,
    canBuyBackClause: false,
    ...overrides,
  };
}

function makeOffered(
  overrides: Partial<TransferOfferedPlayer> = {}
): TransferOfferedPlayer {
  return {
    refKey: "p_10001",
    uid: 10001,
    name: "Estêvão Willian",
    age: 19,
    position: "AM (R), ST",
    club: "Palmeiras",
    nationality: "Brazil",
    valueRange: "£8M - £11M",
    estimatedValueMax: 11_000_000,
    ca: 142,
    pa: 178,
    headroom: 36,
    professionalism: 16,
    ambition: 16,
    consistency: 15,
    importantMatches: 14,
    injuryProneness: 5,
    source: "agent_tdd",
    sourceLabel: "Agent chào bán",
    isTransferTarget: false,
    ...overrides,
  };
}

describe("transferIntel — Action Normalization, Clauses Manager & Offered Player Valuation", () => {
  describe("normalizeTransferIntelActionOp & AGENT_QUICK_ACTIONS", () => {
    it("normalizes all 11 canonical transfer/agent action ops regardless of casing, hyphens, or whitespace", () => {
      for (const op of TRANSFER_INTEL_ACTION_OPS) {
        expect(normalizeTransferIntelActionOp(op)).toBe(op);
        expect(
          normalizeTransferIntelActionOp(`  ${op.toUpperCase().replace(/_/g, "-")}  `)
        ).toBe(op);
      }

      expect(normalizeTransferIntelActionOp("persuade agent reengage")).toBe(
        "persuade_agent_reengage"
      );
      expect(normalizeTransferIntelActionOp("trigger-auto-extend")).toBe(
        "trigger_auto_extend"
      );
      expect(normalizeTransferIntelActionOp("unknown_op")).toBeNull();
      expect(normalizeTransferIntelActionOp("")).toBeNull();
      expect(normalizeTransferIntelActionOp(null)).toBeNull();
    });

    it("exposes metadata for every supported TransferIntelActionOp with 5 featured actions", () => {
      const opsInMeta = new Set(AGENT_QUICK_ACTIONS.map((a) => a.op));
      for (const op of TRANSFER_INTEL_ACTION_OPS) {
        expect(opsInMeta.has(op)).toBe(true);
      }
      const featured = AGENT_QUICK_ACTIONS.filter((a) => a.featured);
      expect(featured.length).toBe(5);
      expect(featured.map((a) => a.op)).toContain("persuade_agent_reengage");
      expect(featured.map((a) => a.op)).toContain("trigger_auto_extend");
      expect(featured.map((a) => a.op)).toContain("ask_intermediaries_offer");
      expect(featured.map((a) => a.op)).toContain("generate_market_interest");
    });

    it("normalizes clause response action keys safely", () => {
      expect(normalizeTransferClauseAction("buy_clause")).toBe("buy_clause");
      expect(normalizeTransferClauseAction("SELL-CLAUSE")).toBe("sell_clause");
      expect(normalizeTransferClauseAction("  buyback clause ")).toBe(
        "buyback_clause"
      );
      expect(normalizeTransferClauseAction("delete_clause")).toBeNull();
    });
  });

  describe("classifyClauseDirection & parseBuyoutAmount", () => {
    it("classifies in, out, and buyback directions from flags and Vietnamese/English text", () => {
      expect(classifyClauseDirection(makeClause({ bucket: "in", direction: "in" }))).toBe(
        "in"
      );
      expect(
        classifyClauseDirection(
          makeClause({
            bucket: "out",
            direction: "out",
            title: "15% Sell-on Fee",
            description: "Owed to Benfica",
          })
        )
      ).toBe("out");
      expect(
        classifyClauseDirection(
          makeClause({
            bucket: "in",
            direction: "in",
            canBuyBackClause: true,
          })
        )
      ).toBe("buyback");
      expect(
        classifyClauseDirection(
          makeClause({
            bucket: "in",
            direction: "in",
            canBuyBackClause: false,
            title: "Điều khoản mua lại £18M",
          })
        )
      ).toBe("buyback");
    });

    it("parses currency strings in GBP/EUR/USD/VN formats and rejects bare percentages", () => {
      expect(parseBuyoutAmount(4_200_000)).toBe(4_200_000);
      expect(parseBuyoutAmount("£4.2M")).toBe(4_200_000);
      expect(parseBuyoutAmount("€850K")).toBe(850_000);
      expect(parseBuyoutAmount("£2,500,000")).toBe(2_500_000);
      expect(parseBuyoutAmount("€250.000")).toBe(250_000);
      expect(parseBuyoutAmount("€12,5M")).toBe(12_500_000);
      expect(parseBuyoutAmount("£1.2B")).toBe(1_200_000_000);
      expect(parseBuyoutAmount("£2M - £4.5M")).toBe(4_500_000);
      expect(parseBuyoutAmount("15 triệu")).toBe(15_000_000);
      expect(parseBuyoutAmount("20%")).toBe(0);
      expect(parseBuyoutAmount("Not Available")).toBe(0);
    });
  });

  describe("filterAndSortTransferClauses & summarizeSellableBuyableClauses", () => {
    const clauses: TransferClauseItem[] = [
      makeClause({
        id: "in_sellable",
        bucket: "in",
        direction: "in",
        playerName: "Fábio Carvalho",
        buyingClub: "Brentford",
        sellingClub: "Liverpool",
        buyoutCashValue: 5_200_000,
        expiryDate: "2028-06-30",
        canSellClause: true,
        canBuyClause: false,
      }),
      makeClause({
        id: "in_buyback",
        bucket: "in",
        direction: "buyback",
        playerName: "Jarell Quansah",
        buyingClub: "Brighton",
        sellingClub: "Liverpool",
        title: "Buy-Back Price £35M",
        buyoutCashValue: 35_000_000,
        expiryDate: "2027-06-30",
        canSellClause: false,
        canBuyBackClause: true,
      }),
      makeClause({
        id: "out_buyable",
        bucket: "out",
        direction: "out",
        playerName: "Darwin Núñez",
        buyingClub: "Liverpool",
        sellingClub: "Benfica",
        title: "After 50 League Appearances",
        buyoutCashValue: 8_400_000,
        expiryDate: "2027-05-31",
        canSellClause: false,
        canBuyClause: true,
      }),
      makeClause({
        id: "out_passive",
        bucket: "out",
        direction: "out",
        playerName: "Alisson",
        buyingClub: "Liverpool",
        sellingClub: "Roma",
        title: "10% Sell-on Profit",
        buyoutCashValue: 1_500_000,
        expiryDate: "",
        canSellClause: false,
        canBuyClause: false,
      }),
    ];

    it("filters by tab (all, in, out, actionable) accurately", () => {
      expect(filterAndSortTransferClauses(clauses, { tab: "all" })).toHaveLength(4);
      expect(
        filterAndSortTransferClauses(clauses, { tab: "in" }).map((c) => c.id)
      ).toEqual(["in_buyback", "in_sellable"]);
      expect(
        filterAndSortTransferClauses(clauses, { tab: "out" }).map((c) => c.id)
      ).toEqual(["out_buyable", "out_passive"]);
      expect(
        filterAndSortTransferClauses(clauses, { tab: "actionable" }).map(
          (c) => c.id
        )
      ).toEqual(["in_buyback", "out_buyable", "in_sellable"]);
    });

    it("supports accent-insensitive search across player and club names", () => {
      const hit = filterAndSortTransferClauses(clauses, {
        query: "nunez benfica",
      });
      expect(hit).toHaveLength(1);
      expect(hit[0].id).toBe("out_buyable");

      const hit2 = filterAndSortTransferClauses(clauses, { query: "fabio" });
      expect(hit2).toHaveLength(1);
      expect(hit2[0].id).toBe("in_sellable");
    });

    it("sorts by expiry_asc (placing empty expiry last), actionable_first, and player_asc", () => {
      const byExpiry = filterAndSortTransferClauses(clauses, {
        sortBy: "expiry_asc",
      });
      expect(byExpiry.map((c) => c.id)).toEqual([
        "out_buyable",
        "in_buyback",
        "in_sellable",
        "out_passive",
      ]);

      const byPlayer = filterAndSortTransferClauses(clauses, {
        sortBy: "player_asc",
      });
      expect(byPlayer[0].playerName).toBe("Alisson");
    });

    it("summarizes sellable cash recoverable vs buyout cost and net cash position", () => {
      const inItems = clauses.filter((c) => c.bucket === "in");
      const outItems = clauses.filter((c) => c.bucket === "out");

      const localOnly = summarizeSellableBuyableClauses(inItems, outItems);
      expect(localOnly.totalClausesCount).toBe(4);
      expect(localOnly.sellableCount).toBe(1);
      expect(localOnly.sellableCashTotal).toBe(5_200_000);
      expect(localOnly.buyableCount).toBe(1);
      expect(localOnly.buyableCashTotal).toBe(8_400_000);
      expect(localOnly.netCashPosition).toBe(-3_200_000);
      expect(localOnly.buybackCount).toBe(1);
      expect(localOnly.actionableLoadedCount).toBe(3);

      // Reconciles cleanly with full club-wide summary counts when server reports > loaded cap
      const withServer = summarizeSellableBuyableClauses(inItems, outItems, {
        allCount: 193,
        inCount: 77,
        inSellableCount: 5,
        inSellableTotalValue: 18_500_000,
        outCount: 116,
        outBuyableCount: 3,
        outBuyableTotalValue: 11_000_000,
      });
      expect(withServer.totalClausesCount).toBe(193);
      expect(withServer.sellableCount).toBe(5);
      expect(withServer.sellableCashTotal).toBe(18_500_000);
      expect(withServer.buyableCount).toBe(3);
      expect(withServer.buyableCashTotal).toBe(11_000_000);
      expect(withServer.netCashPosition).toBe(7_500_000);
    });
  });

  describe("scoreOfferedPlayerValue & sortOfferedPlayers", () => {
    it("rates an undervalued wonderkid with strong RAM hidden attributes as 'steal'", () => {
      const wonderkid = makeOffered();
      const scored = scoreOfferedPlayerValue(wonderkid);
      expect(scored.tier).toBe("steal");
      expect(scored.score).toBeGreaterThanOrEqual(80);
      expect(scored.headroom).toBe(36);
      expect(scored.tags).toContain("Wonderkid");
      expect(scored.tags).toContain("Giá hời");
      expect(scored.fairValueEstimate).toBeGreaterThan(25_000_000);
    });

    it("rates an expensive aging player with modest ability as lower tier", () => {
      const veteran = makeOffered({
        name: "Aging Striker",
        age: 33,
        ca: 122,
        pa: 125,
        estimatedValueMax: 18_000_000,
        valueRange: "£14M - £18M",
        professionalism: 8,
        consistency: 9,
        importantMatches: 8,
        injuryProneness: 16,
      });
      const scored = scoreOfferedPlayerValue(veteran);
      expect(scored.tier).toBe("overpriced");
      expect(scored.score).toBeLessThan(50);
      expect(scored.tags).toContain("Định giá cao");
      expect(scored.tags).toContain("Dễ chấn thương");
    });

    it("returns 'unknown' cleanly when CA and PA are both 0", () => {
      const unknown = makeOffered({ ca: 0, pa: 0, estimatedValueMax: 0 });
      const scored = scoreOfferedPlayerValue(unknown);
      expect(scored.tier).toBe("unknown");
      expect(scored.score).toBe(0);
      expect(scored.valueRatioPct).toBeNull();
    });

    it("estimates higher fair value for younger high-PA talents than older players at same CA", () => {
      const youngVal = estimateOfferedFairValue(140, 175, 19);
      const oldVal = estimateOfferedFairValue(140, 140, 32);
      expect(youngVal).toBeGreaterThan(oldVal * 3);
    });

    it("sorts offered players cleanly across score_desc, pa_desc, age_asc, and value_asc", () => {
      const p1 = makeOffered({
        refKey: "p_1",
        name: "Cheap Wonderkid",
        age: 18,
        ca: 132,
        pa: 176,
        estimatedValueMax: 5_000_000,
      });
      const p2 = makeOffered({
        refKey: "p_2",
        name: "Prime Star",
        age: 26,
        ca: 165,
        pa: 168,
        estimatedValueMax: 95_000_000,
      });
      const p3 = makeOffered({
        refKey: "p_3",
        name: "Free Veteran",
        age: 31,
        ca: 138,
        pa: 138,
        estimatedValueMax: 0,
        valueRange: "",
      });

      expect(sortOfferedPlayers([p2, p3, p1], "pa_desc")[0].refKey).toBe("p_1");
      expect(sortOfferedPlayers([p2, p3, p1], "ca_desc")[0].refKey).toBe("p_2");
      expect(sortOfferedPlayers([p2, p3, p1], "age_asc")[0].refKey).toBe("p_1");
      expect(sortOfferedPlayers([p2, p3, p1], "value_asc")[0].refKey).toBe("p_1");
      expect(sortOfferedPlayers([p2, p3, p1], "score_desc")[0].refKey).toBe("p_1");
    });
  });

  describe("classifyInterestSentiment", () => {
    it("detects positive, negative, and neutral Agent interest strings in English and Vietnamese", () => {
      expect(classifyInterestSentiment("Extremely Interested")).toBe("positive");
      expect(classifyInterestSentiment("Rất quan tâm gia nhập")).toBe("positive");
      expect(classifyInterestSentiment("Not Interested in joining")).toBe("negative");
      expect(classifyInterestSentiment("Không quan tâm chuyển nhượng")).toBe("negative");
      expect(classifyInterestSentiment("Unsure at the moment")).toBe("neutral");
      expect(classifyInterestSentiment("")).toBe("neutral");
    });
  });
});
