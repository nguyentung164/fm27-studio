import { describe, expect, it } from "vitest";
import type { PartnershipItem } from "../../types";
import {
  getPartnershipStats,
  getPitchPartnershipLinks,
  partnershipKey,
  partnershipRecordKey,
} from "../PartnershipsPanel";

describe("PartnershipsPanel helpers", () => {
  it("selects the strongest role-variant record on the pitch even when a weaker variant precedes it", () => {
    const weakVariant: PartnershipItem = {
      index: 4,
      uid1: 27164470,
      dbIndex1: 8674,
      uid2: 19334410,
      dbIndex2: 7996,
      fields: [6455, 454, 218, 3, 8, 3],
    };
    const strongVariant: PartnershipItem = {
      index: 7,
      uid1: 27164470,
      dbIndex1: 8674,
      uid2: 19334410,
      dbIndex2: 7996,
      fields: [951, 454, 11554, 42, 85, 10],
    };

    const positions = [
      { uid: 27164470, x: 18, y: 76 },
      { uid: 19334410, x: 18, y: 30 },
    ];

    const links = getPitchPartnershipLinks(
      [weakVariant, strongVariant],
      positions,
      null,
      false
    );

    expect(links).toHaveLength(1);
    expect(links[0].item.index).toBe(7);
    expect(links[0].strength).toBe("strong");
    expect(links[0].games).toBe(42);
    expect(partnershipRecordKey(weakVariant)).not.toBe(
      partnershipRecordKey(strongVariant)
    );
    expect(partnershipKey(weakVariant.uid1, weakVariant.uid2)).toBe(
      partnershipKey(strongVariant.uid2, strongVariant.uid1)
    );
  });

  it("classifies partnership strength accurately from games and score average", () => {
    expect(
      getPartnershipStats({
        index: 0,
        uid1: 1,
        dbIndex1: 0,
        uid2: 2,
        dbIndex2: 1,
        fields: [0, 0, 2200, 10, 20, 5],
      }).strength
    ).toBe("strong");

    expect(
      getPartnershipStats({
        index: 1,
        uid1: 1,
        dbIndex1: 0,
        uid2: 2,
        dbIndex2: 1,
        fields: [0, 0, 1500, 7, 10, 4],
      }).strength
    ).toBe("building");

    expect(
      getPartnershipStats({
        index: 2,
        uid1: 1,
        dbIndex1: 0,
        uid2: 2,
        dbIndex2: 1,
        fields: [0, 0, 40000, 40, 20, 5], // > 32767 signed int16 overflow
      }).strength
    ).toBe("low");
  });
});
