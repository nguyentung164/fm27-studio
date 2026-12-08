import { describe, expect, it } from "vitest";
import {
  dbTableTypeToKind,
  getWomenBadgeClass,
  getWomenBadgeLabel,
  inferIsWomenEntity,
  matchesGenderFilter,
} from "../gender";

describe("gender — Women's Football detection, badges & filtering", () => {
  it("trusts authoritative Bridge isFemale boolean even when name has no women token", () => {
    expect(
      inferIsWomenEntity({
        name: "Barcelona",
        kind: "club",
        isFemale: true,
      })
    ).toBe(true);
    expect(
      inferIsWomenEntity({
        name: "Aitana Bonmatí",
        kind: "person",
        isFemale: true,
      })
    ).toBe(true);
    expect(
      inferIsWomenEntity({
        name: "Barcelona Women",
        kind: "club",
        isFemale: false,
      })
    ).toBe(false);
  });

  it("falls back to explicit women's tokens only when isFemale is undefined", () => {
    expect(inferIsWomenEntity({ name: "Arsenal Women", kind: "club" })).toBe(
      true
    );
    expect(
      inferIsWomenEntity({ name: "FC Barcelona Femení", kind: "club" })
    ).toBe(true);
    expect(
      inferIsWomenEntity({ name: "Barclays Women's Super League", kind: "competition" })
    ).toBe(true);
    expect(
      inferIsWomenEntity({ name: "Bayern München Frauen", kind: "club" })
    ).toBe(true);
    expect(
      inferIsWomenEntity({ name: "Olympique Lyonnais Féminine", kind: "club" })
    ).toBe(true);
    expect(
      inferIsWomenEntity({ name: "Giải nữ VĐQG", kind: "competition" })
    ).toBe(true);
    expect(inferIsWomenEntity({ name: "Chelsea Ladies", kind: "club" })).toBe(
      true
    );
  });

  it("avoids false positives on men's entities, nations, and empty names", () => {
    expect(inferIsWomenEntity({ name: "Manchester United", kind: "club" })).toBe(
      false
    );
    expect(inferIsWomenEntity({ name: "Lamine Yamal", kind: "person" })).toBe(
      false
    );
    expect(inferIsWomenEntity({ name: "Barcelona", kind: "club" })).toBe(false);
    expect(
      inferIsWomenEntity({ name: "Womenia Nation", kind: "nation" })
    ).toBe(false);
    expect(inferIsWomenEntity({ name: "", kind: "club" })).toBe(false);
    expect(inferIsWomenEntity(null)).toBe(false);
    expect(inferIsWomenEntity(undefined)).toBe(false);
  });

  it("returns context-appropriate Vietnamese badge labels and zero-border tonal classes", () => {
    expect(getWomenBadgeLabel("club")).toBe("Đội nữ");
    expect(getWomenBadgeLabel("team")).toBe("Đội nữ");
    expect(getWomenBadgeLabel("national_team")).toBe("Đội nữ");
    expect(getWomenBadgeLabel("competition")).toBe("Giải nữ");
    expect(getWomenBadgeLabel("person")).toBe("Nữ");
    expect(getWomenBadgeLabel("player")).toBe("Nữ");
    expect(getWomenBadgeLabel(undefined)).toBe("Nữ");

    const darkCls = getWomenBadgeClass(true);
    const lightCls = getWomenBadgeClass(false);
    expect(darkCls).not.toMatch(/\b(border|divide|ring)\b/);
    expect(lightCls).not.toMatch(/\b(border|divide|ring)\b/);
  });

  it("maps FM27 DatabaseTableType enum IDs to entity kinds", () => {
    expect(dbTableTypeToKind(1)).toBe("person");
    expect(dbTableTypeToKind(3)).toBe("club");
    expect(dbTableTypeToKind(4)).toBe("competition");
    expect(dbTableTypeToKind(5)).toBe("nation");
    expect(dbTableTypeToKind(6)).toBe("club");
    expect(dbTableTypeToKind(99)).toBe("");
  });

  it("filters Men vs Women entities accurately", () => {
    const menClub = { name: "Barcelona", kind: "club", isFemale: false };
    const womenClub = { name: "Barcelona", kind: "club", isFemale: true };
    const fallbackWomenComp = { name: "Women's Super League", kind: "competition" };

    expect(matchesGenderFilter(menClub, "all")).toBe(true);
    expect(matchesGenderFilter(womenClub, "all")).toBe(true);

    expect(matchesGenderFilter(menClub, "male")).toBe(true);
    expect(matchesGenderFilter(womenClub, "male")).toBe(false);
    expect(matchesGenderFilter(fallbackWomenComp, "male")).toBe(false);

    expect(matchesGenderFilter(menClub, "female")).toBe(false);
    expect(matchesGenderFilter(womenClub, "female")).toBe(true);
    expect(matchesGenderFilter(fallbackWomenComp, "female")).toBe(true);
    expect(matchesGenderFilter(null, "female")).toBe(false);
  });
});
