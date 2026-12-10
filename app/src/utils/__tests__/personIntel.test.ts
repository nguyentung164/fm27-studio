import { describe, expect, it } from "vitest";
import type {
  RamClubFinancesResponse,
  RamPersonRelationshipEntry,
} from "../../types";
import {
  buildClubFinanceComparison,
  extractPersonIntelExtended,
  formatWageForPeriod,
  getContractJobLabel,
  getContractSquadStatusLabel,
  getContractTransferTypeLabel,
  getRelationshipMeta,
  getSugarDaddyLabel,
  getTransferEmbargoLabel,
} from "../personIntel";

describe("personIntel — Contract, Relationship & Club Finance Helpers", () => {
  describe("getContractSquadStatusLabel", () => {
    it("maps known FM27 squad status codes to Vietnamese labels", () => {
      expect(getContractSquadStatusLabel(1)).toBe("Ngôi sao");
      expect(getContractSquadStatusLabel(2)).toBe("Đá chính quan trọng");
      expect(getContractSquadStatusLabel(3)).toBe("Đá chính thường xuyên");
      expect(getContractSquadStatusLabel(4)).toBe("Xoay tua");
      expect(getContractSquadStatusLabel(5)).toBe("Dự bị ảnh hưởng");
      expect(getContractSquadStatusLabel(6)).toBe("Dự bị");
      expect(getContractSquadStatusLabel(7)).toBe("Khẩn cấp");
      expect(getContractSquadStatusLabel(8)).toBe("Tương lai");
      expect(getContractSquadStatusLabel(9)).toBe("Cầu thủ trẻ");
    });

    it("handles null, undefined, negative, and unknown codes gracefully", () => {
      expect(getContractSquadStatusLabel(null)).toBe("—");
      expect(getContractSquadStatusLabel(undefined)).toBe("—");
      expect(getContractSquadStatusLabel(-1)).toBe("—");
      expect(getContractSquadStatusLabel(Number.NaN)).toBe("—");
      expect(getContractSquadStatusLabel(99)).toBe("Vai trò #99");
    });
  });

  describe("getContractJobLabel", () => {
    it("maps player and staff job codes cleanly", () => {
      expect(getContractJobLabel(1)).toBe("Cầu thủ");
      expect(getContractJobLabel(2)).toBe("Cầu thủ kiêm HLV");
      expect(getContractJobLabel(3)).toBe("HLV trưởng");
      expect(getContractJobLabel(5)).toBe("HLV / Nhân sự");
      expect(getContractJobLabel(null)).toBe("—");
      expect(getContractJobLabel(undefined)).toBe("—");
      expect(getContractJobLabel(42)).toBe("Chức vụ #42");
    });
  });

  describe("getContractTransferTypeLabel", () => {
    it("maps contract transfer types cleanly", () => {
      expect(getContractTransferTypeLabel(0)).toBe("Hợp đồng chính thức");
      expect(getContractTransferTypeLabel(2)).toBe("Nghiệp dư");
      expect(getContractTransferTypeLabel(4)).toBe("Cho mượn");
      expect(getContractTransferTypeLabel(5)).toBe("Thử việc");
      expect(getContractTransferTypeLabel(undefined)).toBe("—");
      expect(getContractTransferTypeLabel(-2)).toBe("—");
      expect(getContractTransferTypeLabel(17)).toBe("Loại HĐ #17");
    });
  });

  describe("formatWageForPeriod", () => {
    it("formats weekly, monthly, and yearly wages accurately", () => {
      expect(formatWageForPeriod(100_000, "£", "weekly")).toBe("£100K/tuần");
      expect(formatWageForPeriod(100_000, "€", "yearly")).toBe("€5.20M/năm");
      expect(formatWageForPeriod(120_000, "$", "monthly")).toBe("$520K/tháng");
      expect(formatWageForPeriod(null, "£", "weekly")).toBe("—");
      expect(formatWageForPeriod(undefined, "£", "yearly")).toBe("—");
    });
  });

  describe("getRelationshipMeta", () => {
    it("maps all 5 valid EntityKind values to jumpKind and returns Vietnamese labels", () => {
      const cases: Array<{
        entry: RamPersonRelationshipEntry;
        jumpKind: ReturnType<typeof getRelationshipMeta>["jumpKind"];
        isNegative: boolean;
      }> = [
        {
          entry: { entityKind: "club", relationshipType: 1, targetUid: 680 },
          jumpKind: "club",
          isNegative: false,
        },
        {
          entry: { entityKind: "person", relationshipType: 5, targetUid: 1001 },
          jumpKind: "person",
          isNegative: false,
        },
        {
          entry: { entityKind: "nation", relationshipType: 10, targetUid: 765 },
          jumpKind: "nation",
          isNegative: false,
        },
        {
          entry: {
            entityKind: "national_team",
            relationshipType: 3,
            targetUid: 765,
          },
          jumpKind: "national_team",
          isNegative: false,
        },
        {
          entry: {
            entityKind: "competition",
            relationshipType: 2,
            targetUid: 11,
          },
          jumpKind: "competition",
          isNegative: false,
        },
      ];

      for (const c of cases) {
        const meta = getRelationshipMeta(c.entry);
        expect(meta.jumpKind).toBe(c.jumpKind);
        expect(meta.isNegative).toBe(c.isNegative);
        expect(meta.label.length).toBeGreaterThan(0);
      }
    });

    it("flags disliked/rival and negative codes as isNegative and sets jumpKind=null for unknown entityKind", () => {
      const rival = getRelationshipMeta({
        entityKind: "club",
        relationshipType: 12,
        targetUid: 679,
      });
      expect(rival.isNegative).toBe(true);
      expect(rival.jumpKind).toBe("club");
      expect(rival.label).toContain("kình địch");

      const dislikedPerson = getRelationshipMeta({
        entityKind: "person",
        relationshipType: 11,
        targetUid: 999,
      });
      expect(dislikedPerson.isNegative).toBe(true);
      expect(dislikedPerson.label).toBe("Người không ưa");

      const unknownKind = getRelationshipMeta({
        entityKind: "unknown",
        relationshipType: -1,
      });
      expect(unknownKind.jumpKind).toBeNull();
      expect(unknownKind.isNegative).toBe(true);
    });
  });

  describe("extractPersonIntelExtended", () => {
    it("extracts personality, hidden player attrs, and caps cleanly", () => {
      const parsed = extractPersonIntelExtended({
        dobIso: "2003-06-29",
        intlCaps: 34,
        intlGoals: 8,
        personality: {
          adaptability: 14,
          ambition: 18,
          loyalty: 12,
          pressure: 17,
          professionalism: 19,
          sportsmanship: 13,
          temperament: 15,
          controversy: 5,
        },
        player: {
          ca: 178,
          pa: 190,
          consistency: 16,
          importantMatches: 17,
          injuryProneness: 6,
          versatility: 14,
          dirtiness: 8,
        },
      });

      expect(parsed.dobIso).toBe("2003-06-29");
      expect(parsed.intlCaps).toBe(34);
      expect(parsed.intlGoals).toBe(8);
      expect(parsed.personality?.professionalism).toBe(19);
      expect(parsed.player?.importantMatches).toBe(17);
      expect(parsed.player?.injuryProneness).toBe(6);
    });

    it("returns safe null sections when extended bag is empty", () => {
      const parsed = extractPersonIntelExtended(undefined);
      expect(parsed.personality).toBeNull();
      expect(parsed.player).toBeNull();
      expect(parsed.intlCaps).toBe(0);
    });
  });

  describe("getSugarDaddyLabel & getTransferEmbargoLabel", () => {
    it("returns proper tones for Sugar Daddy codes", () => {
      expect(getSugarDaddyLabel(0)).toEqual({
        label: "Không có (Tự chủ)",
        tone: "muted",
      });
      expect(getSugarDaddyLabel(1)).toEqual({
        label: "Foreground (Đầu tư mạnh)",
        tone: "emerald",
      });
      expect(getSugarDaddyLabel(2).tone).toBe("amber");
      expect(getSugarDaddyLabel(3).tone).toBe("amber");
      expect(getSugarDaddyLabel(undefined).tone).toBe("muted");
    });

    it("detects active vs inactive transfer embargoes", () => {
      expect(getTransferEmbargoLabel(0)).toEqual({
        label: "Không bị cấm",
        active: false,
      });
      expect(getTransferEmbargoLabel(undefined).active).toBe(false);
      expect(getTransferEmbargoLabel(1).active).toBe(true);
      expect(getTransferEmbargoLabel(2).active).toBe(true);
      expect(getTransferEmbargoLabel(9).active).toBe(true);
    });
  });

  describe("buildClubFinanceComparison", () => {
    const myClub: RamClubFinancesResponse = {
      ok: true,
      clubUid: 680,
      balance: 120_000_000,
      transferBudget: 80_000_000,
      wageBudget: 3_500_000,
      trainingFacilities: 18,
      youthFacilities: 17,
      juniorCoaching: 16,
      youthRecruitment: 16,
      corporateFacilities: 18,
      avgAttendance: 60_000,
      seasonTicketHolders: 45_000,
      socialMediaFollowers: 25_000_000,
      worldReputation: 8800,
    };

    const targetClub: RamClubFinancesResponse = {
      ok: true,
      clubUid: 1736,
      balance: 250_000_000,
      transferBudget: 150_000_000,
      wageBudget: 5_000_000,
      trainingFacilities: 20,
      youthFacilities: 17,
      juniorCoaching: 15,
      youthRecruitment: 18,
      corporateFacilities: 20,
      avgAttendance: 75_000,
      seasonTicketHolders: 50_000,
      socialMediaFollowers: 60_000_000,
      worldReputation: 9400,
    };

    it("builds all 12 comparison rows with accurate deltas and winners", () => {
      const rows = buildClubFinanceComparison(myClub, targetClub);
      expect(rows).toHaveLength(12);

      const byKey = new Map(rows.map((r) => [r.key, r]));

      expect(byKey.get("balance")?.delta).toBe(130_000_000);
      expect(byKey.get("balance")?.winner).toBe("target");

      expect(byKey.get("youthFacilities")?.delta).toBe(0);
      expect(byKey.get("youthFacilities")?.winner).toBe("tie");

      expect(byKey.get("juniorCoaching")?.delta).toBe(-1);
      expect(byKey.get("juniorCoaching")?.winner).toBe("my");

      expect(byKey.get("worldReputation")?.targetValue).toBe(9400);
      expect(byKey.get("worldReputation")?.winner).toBe("target");
    });

    it("handles null myClub and negative sentinel facility values cleanly", () => {
      const rows = buildClubFinanceComparison(null, {
        ok: true,
        balance: -15_000_000,
        transferBudget: 0,
        wageBudget: 500_000,
        trainingFacilities: -1,
        reputation: 6500,
      });
      const byKey = new Map(rows.map((r) => [r.key, r]));

      // Negative balance IS valid financial debt
      expect(byKey.get("balance")?.targetValue).toBe(-15_000_000);
      expect(byKey.get("balance")?.myValue).toBeNull();
      expect(byKey.get("balance")?.winner).toBe("none");

      // -1 on facilities means unavailable
      expect(byKey.get("trainingFacilities")?.targetValue).toBeNull();

      // Falls back to reputation when worldReputation is absent
      expect(byKey.get("worldReputation")?.targetValue).toBe(6500);
    });
  });
});
