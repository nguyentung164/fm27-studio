import { describe, expect, it } from "vitest";
import {
  classifyEditorTab,
  computeRadarAxes,
  enrichEntity,
  estimateAttributeLoad,
} from "../fieldMeta";
import { findRoleProfileForHeroLabel } from "../roleAttributes";

it("routes marked kit colours separately from the club's general colours", () => {
  const { fields } = enrichEntity({
    kind: "club",
    refKey: "c_10",
    uid: 10,
    name: "Test Club",
    fields: [
      {
        id: "kit_color",
        group: "Sections",
        path: "Bộ đồ thi đấu và màu sắc > Sân nhà",
        name: "Màu chính",
        kind: "color",
        value: "RGBA(255, 0, 0, 255)",
        displayValue: "",
        isReadOnly: true,
        isKitColor: true,
      },
      {
        id: "club_color",
        group: "Sections",
        path: "Chi tiết",
        name: "Màu chính",
        kind: "color",
        value: "#0000FF",
        displayValue: "",
        isReadOnly: false,
      },
    ],
  });

  expect(fields[0]).toMatchObject({
    isKitColor: true,
    isReadOnly: true,
    value: "#FF0000",
    semanticType: "color",
  });
  expect(fields[1].isKitColor).toBeUndefined();
  expect(fields.map((field) => classifyEditorTab(field, "club", false))).toEqual([
    "club_kits",
    "details",
  ]);
});

describe("club facility radar", () => {
  it.each([
    ["Huấn luyện cầu thủ trẻ", "Tuyển chọn cầu thủ trẻ"],
    ["Huấn luyện trẻ", "Tuyển trạch trẻ"],
    ["Junior Coaching", "Youth Recruitment"],
  ])("reads %s and %s from the club editor", (coaching, recruitment) => {
    const club = enrichEntity({
      kind: "club",
      refKey: "c_10",
      uid: 10,
      name: "Test Club",
      fields: [coaching, recruitment].map((name, index) => ({
        id: String(index),
        group: "Cơ sở vật chất",
        path: "Cơ sở vật chất",
        name,
        kind: "number",
        value: "18",
        displayValue: "18",
        isReadOnly: false,
      })),
    });

    expect(club.fields).toMatchObject([
      { semanticType: "attr20", min: 1, max: 20 },
      { semanticType: "attr20", min: 1, max: 20 },
    ]);

    const youthAxes = (axes: ReturnType<typeof computeRadarAxes>) =>
      axes.filter(({ short }) => short === "JNR" || short === "REC");

    expect(youthAxes(computeRadarAxes(club, (field) => field.value))).toMatchObject([
      { short: "JNR", value: 18 },
      { short: "REC", value: 18 },
    ]);
    expect(youthAxes(computeRadarAxes(club, (field) => field.id === "0" ? "20" : "19"))).toMatchObject([
      { short: "JNR", value: 20 },
      { short: "REC", value: 19 },
    ]);
  });
});

describe("estimateAttributeLoad — authentic FM27 Hero Top Roles", () => {
  it("scores Goalkeepers strictly with FM27 IP GK roles (never legacy Sweeper Keeper / Shot Stopper)", () => {
    const gk = enrichEntity({
      kind: "person",
      isPlayer: true,
      refKey: "p_gk_1",
      uid: 1001,
      name: "Test GK",
      fields: [
        { id: "pos_gk", group: "PlayerAttributeSections", path: "Chỉ số > Vị trí", name: "Goalkeeper", kind: "number", value: "20", displayValue: "20", isReadOnly: false },
        { id: "a1", group: "PlayerAttributeSections", path: "Chỉ số > Thủ môn", name: "Phản xạ", kind: "number", value: "16", displayValue: "16", isReadOnly: false },
        { id: "a2", group: "PlayerAttributeSections", path: "Chỉ số > Thủ môn", name: "Phát bóng", kind: "number", value: "19", displayValue: "19", isReadOnly: false },
        { id: "a3", group: "PlayerAttributeSections", path: "Chỉ số > Thủ môn", name: "Chuyền bóng", kind: "number", value: "19", displayValue: "19", isReadOnly: false },
        { id: "a4", group: "PlayerAttributeSections", path: "Chỉ số > Thủ môn", name: "Bước một", kind: "number", value: "18", displayValue: "18", isReadOnly: false },
        { id: "a5", group: "PlayerAttributeSections", path: "Chỉ số > Thủ môn", name: "Ném bóng", kind: "number", value: "18", displayValue: "18", isReadOnly: false },
        { id: "a6", group: "PlayerAttributeSections", path: "Chỉ số > Tinh thần", name: "Bình tĩnh", kind: "number", value: "19", displayValue: "19", isReadOnly: false },
        { id: "a7", group: "PlayerAttributeSections", path: "Chỉ số > Tinh thần", name: "Tầm nhìn", kind: "number", value: "18", displayValue: "18", isReadOnly: false },
        { id: "a8", group: "PlayerAttributeSections", path: "Chỉ số > Tinh thần", name: "Ra quyết định", kind: "number", value: "18", displayValue: "18", isReadOnly: false },
        { id: "a9", group: "PlayerAttributeSections", path: "Chỉ số > Thủ môn", name: "Bắt bóng", kind: "number", value: "12", displayValue: "12", isReadOnly: false },
        { id: "a10", group: "PlayerAttributeSections", path: "Chỉ số > Thủ môn", name: "Tầm với trên không", kind: "number", value: "11", displayValue: "11", isReadOnly: false },
        { id: "a11", group: "PlayerAttributeSections", path: "Chỉ số > Thủ môn", name: "Chỉ huy vòng cấm", kind: "number", value: "12", displayValue: "12", isReadOnly: false },
        { id: "a12", group: "PlayerAttributeSections", path: "Chỉ số > Tinh thần", name: "Tập trung", kind: "number", value: "12", displayValue: "12", isReadOnly: false },
        { id: "a13", group: "PlayerAttributeSections", path: "Chỉ số > Tinh thần", name: "Chọn vị trí", kind: "number", value: "12", displayValue: "12", isReadOnly: false },
      ],
    });

    const load = estimateAttributeLoad(gk.fields);
    expect(load.topRoles.length).toBeGreaterThan(0);
    expect(load.topRoles[0].role).toBe("Ball-Playing Goalkeeper");
    for (const r of load.topRoles) {
      expect(["Goalkeeper", "Ball-Playing Goalkeeper", "No-Nonsense Goalkeeper"]).toContain(r.role);
      expect(findRoleProfileForHeroLabel(r.role, "GK")).not.toBeNull();
    }
  });

  it("restricts outfield Hero Top Roles to playable FM27 positions and resolves every badge 1-to-1", () => {
    const striker = enrichEntity({
      kind: "person",
      isPlayer: true,
      refKey: "p_st_1",
      uid: 1002,
      name: "Test ST",
      fields: [
        { id: "pos_st", group: "PlayerAttributeSections", path: "Chỉ số > Vị trí", name: "Tiền đạo", kind: "number", value: "20", displayValue: "20", isReadOnly: false },
        { id: "a1", group: "PlayerAttributeSections", path: "Chỉ số > Kỹ thuật", name: "Dứt điểm", kind: "number", value: "19", displayValue: "19", isReadOnly: false },
        { id: "a2", group: "PlayerAttributeSections", path: "Chỉ số > Tinh thần", name: "Chạy chỗ", kind: "number", value: "19", displayValue: "19", isReadOnly: false },
        { id: "a3", group: "PlayerAttributeSections", path: "Chỉ số > Tinh thần", name: "Phán đoán", kind: "number", value: "18", displayValue: "18", isReadOnly: false },
        { id: "a4", group: "PlayerAttributeSections", path: "Chỉ số > Tinh thần", name: "Bình tĩnh", kind: "number", value: "18", displayValue: "18", isReadOnly: false },
        { id: "a5", group: "PlayerAttributeSections", path: "Chỉ số > Thể chất", name: "Tăng tốc", kind: "number", value: "16", displayValue: "16", isReadOnly: false },
        { id: "a6", group: "PlayerAttributeSections", path: "Chỉ số > Kỹ thuật", name: "Bước một", kind: "number", value: "16", displayValue: "16", isReadOnly: false },
      ],
    });

    const load = estimateAttributeLoad(striker.fields);
    expect(load.topRoles.length).toBeGreaterThan(0);
    const validStRoles = [
      "Centre Forward",
      "Poacher",
      "Target Forward",
      "Channel Forward",
      "False Nine",
      "Deep-Lying Forward",
    ];
    for (const r of load.topRoles) {
      expect(validStRoles).toContain(r.role);
      const matched = findRoleProfileForHeroLabel(r.role, "ST");
      expect(matched?.position).toBe("ST");
      expect(matched?.phase).toBe("ip");
    }
  });
});
