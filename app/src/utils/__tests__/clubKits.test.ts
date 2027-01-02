import { describe, expect, it } from "vitest";
import type { ActionInspectResponse, FieldItem } from "../../types";
import {
  groupClubKitFields,
  isKitBackStyleField,
  isKitStyleField,
  KIT_STYLE_FIELD_TYPE,
  parseBackStyleMode,
  parseKitStyleNumber,
  parseLicensedKitsInspectResponse,
  recolourFm27KitMask,
  resolveKitPreviewColors,
} from "../clubKits";

function makeKitField(
  id: string,
  path: string,
  name: string,
  value: string,
  isReadOnly = false
): FieldItem {
  return {
    id,
    stableKey: `k_${id}`,
    group: "Bộ đồ thi đấu và màu sắc",
    path,
    name,
    kind: "color",
    value,
    displayValue: value,
    isReadOnly,
    isKitColor: true,
    semanticType: "color",
  };
}

describe("parseLicensedKitsInspectResponse", () => {
  it("detects licensed=true (locked) from live FM27 inspect payload", () => {
    const res: ActionInspectResponse = {
      ok: true,
      inspect: true,
      action: "TeamContainerAllowLicensedKits",
      items: [
        {
          text: { type: "String", str: "Cho phép sử dụng Bộ đồ thi đấu có bản quyền" },
          even: { type: "DynamicNumber", str: "44", num: 44 },
          "726j": { type: "Boolean", str: "False" },
          tick: { type: "Boolean", str: "True" },
          hint: { type: "String", str: "" },
        },
      ],
    };

    expect(parseLicensedKitsInspectResponse(res)).toEqual({
      status: "licensed",
      canToggle: true,
      disabled: false,
      hint: "",
      actionLabel: "Cho phép sử dụng Bộ đồ thi đấu có bản quyền",
    });
  });

  it("detects custom mode (tick=False) and allows re-enabling licensed kits", () => {
    const res: ActionInspectResponse = {
      ok: true,
      inspect: true,
      action: "TeamContainerAllowLicensedKits",
      items: [
        {
          text: { type: "String", str: "Allow Licensed Kits" },
          even: { type: "DynamicNumber", num: 44 },
          "726j": { type: "Boolean", str: "False" },
          tick: { type: "Boolean", str: "False" },
        },
      ],
    };

    expect(parseLicensedKitsInspectResponse(res)).toEqual({
      status: "custom",
      canToggle: true,
      disabled: false,
      hint: "",
      actionLabel: "Allow Licensed Kits",
    });
  });

  it("falls back to acdt.tick and respects FM27 disabled flag + hint", () => {
    const res: ActionInspectResponse = {
      ok: true,
      inspect: true,
      items: [
        {
          text: { str: "Allow Licensed Kits" },
          even: { str: "44" },
          "726j": { str: "True" },
          hint: { str: "Không thể đổi trong trận đấu" },
          acdt: { tick: { str: "True" } },
        },
      ],
    };

    expect(parseLicensedKitsInspectResponse(res)).toEqual({
      status: "licensed",
      canToggle: false,
      disabled: true,
      hint: "Không thể đổi trong trận đấu",
      actionLabel: "Allow Licensed Kits",
    });
  });

  it("returns unavailable when action failed or items are empty", () => {
    expect(
      parseLicensedKitsInspectResponse({
        ok: false,
        code: "action_unavailable",
        error: "FM27 không cung cấp lệnh này",
      })
    ).toEqual({
      status: "unavailable",
      message: "FM27 không cung cấp lệnh này",
    });

    expect(
      parseLicensedKitsInspectResponse({
        ok: true,
        items: [],
      }).status
    ).toBe("unavailable");
  });
});

describe("groupClubKitFields & resolveKitPreviewColors", () => {
  it("sorts Vietnamese kit sets (Home -> Away -> Third -> GK) and sub-parts (Shirt -> Shorts -> Socks -> Text -> Icon)", () => {
    const fields: FieldItem[] = [
      makeKitField(
        "1",
        "Bộ đồ thi đấu và màu sắc > Bộ đồ thủ môn sân khách > Tất thi đấu (4)",
        "Màu nền",
        "#112233"
      ),
      makeKitField(
        "2",
        "Bộ đồ thi đấu và màu sắc > Bộ đồ sân khách > Áo thi đấu (1)",
        "Màu nền",
        "#0050B8"
      ),
      makeKitField(
        "3",
        "Bộ đồ thi đấu và màu sắc > Bộ đồ sân nhà > Biểu tượng (3)",
        "Màu nền",
        "#C00020"
      ),
      makeKitField(
        "4",
        "Bộ đồ thi đấu và màu sắc > Bộ đồ sân nhà > Quần thi đấu (4)",
        "Màu nền",
        "#F8F8F8"
      ),
      makeKitField(
        "5",
        "Bộ đồ thi đấu và màu sắc > Bộ đồ sân nhà > Tất thi đấu (5)",
        "Màu nền",
        "#080808"
      ),
      makeKitField(
        "6",
        "Bộ đồ thi đấu và màu sắc > Bộ đồ sân nhà > Áo thi đấu (1)",
        "Màu nền",
        "#C00020"
      ),
      makeKitField(
        "7",
        "Bộ đồ thi đấu và màu sắc > Bộ đồ sân nhà > Áo thi đấu (1)",
        "Màu tiền cảnh",
        "#F8F8F8"
      ),
      makeKitField(
        "8",
        "Bộ đồ thi đấu và màu sắc > Bộ đồ sân nhà > Áo thi đấu (1)",
        "Màu viền",
        "#101010"
      ),
      makeKitField(
        "9",
        "Bộ đồ thi đấu và màu sắc > Bộ đồ sân nhà > Áo thi đấu (1)",
        "Màu số áo",
        "#FFFFFF"
      ),
      makeKitField(
        "10",
        "Bộ đồ thi đấu và màu sắc > Bộ đồ sân nhà > Chữ (2)",
        "Màu nền",
        "#C00020"
      ),
      makeKitField(
        "11",
        "Bộ đồ thi đấu và màu sắc > Bộ đồ thứ ba > Áo thi đấu (1)",
        "Màu nền",
        "#181818"
      ),
      makeKitField(
        "12",
        "Bộ đồ thi đấu và màu sắc > Bộ đồ thủ môn sân nhà > Áo thi đấu (1)",
        "Màu nền",
        "#16A34A"
      ),
    ];

    const grouped = groupClubKitFields(fields);
    expect(grouped.map((g) => g.key)).toEqual([
      "home",
      "away",
      "third",
      "gk_home",
      "gk_away",
    ]);

    const home = grouped[0];
    expect(home.shortLabel).toBe("Sân nhà");
    expect(home.parts.map((p) => p.kind)).toEqual([
      "shirt",
      "shorts",
      "socks",
      "text",
      "icon",
    ]);
    expect(home.parts.map((p) => p.label)).toEqual([
      "Áo thi đấu",
      "Quần thi đấu",
      "Tất thi đấu",
      "Chữ",
      "Biểu tượng",
    ]);

    const preview = resolveKitPreviewColors(home, (f) => f.value);
    expect(preview).toMatchObject({
      shirtMain: "#C00020",
      shirtForeground: "#F8F8F8",
      shirtOutline: "#101010",
      shirtNumber: "#FFFFFF",
      shirtStyleId: 1,
      backStyleMode: "same",
      shortsMain: "#F8F8F8",
      shortsTrim: "#C00020",
      socksMain: "#080808",
      socksTrim: "#F8F8F8",
      hasTextPart: true,
      hasIconPart: true,
    });
  });

  it("handles English FM27 paths and preserves unknown custom kit groups", () => {
    const fields: FieldItem[] = [
      makeKitField("e1", "Kits and Colours > Special Kit > Shirt (1)", "Background", "#FF00AA"),
      makeKitField("e2", "Kits and Colours > Goalkeeper Home > Shirt (1)", "Background", "#22C55E"),
      makeKitField("e3", "Kits and Colours > Home > Shirt (1)", "Background", "#DC2626"),
      makeKitField("e4", "Kits and Colours > Home > Shorts (4)", "Background", "#FFFFFF"),
    ];

    const grouped = groupClubKitFields(fields);
    expect(grouped.map((g) => g.key)).toEqual(["home", "gk_home", "kit_special kit"]);
    expect(grouped[0].parts.map((p) => p.kind)).toEqual(["shirt", "shorts"]);
    expect(grouped[2].fields).toHaveLength(1);
  });

  it("classifies kit style & back style fields and extracts style index cleanly", () => {
    const styleField: FieldItem = {
      id: "st1",
      stableKey: "k_st1",
      group: "Bộ đồ thi đấu và màu sắc",
      path: "Bộ đồ thi đấu và màu sắc > Bộ đồ sân nhà > Áo thi đấu (1)",
      name: "Phong cách",
      kind: "number",
      value: "25",
      displayValue: "Sọc ngang lớn (Phía trên)",
      isReadOnly: false,
      isKitField: true,
      fieldType: KIT_STYLE_FIELD_TYPE,
    };
    const backField: FieldItem = {
      id: "bk1",
      stableKey: "k_bk1",
      group: "Bộ đồ thi đấu và màu sắc",
      path: "Bộ đồ thi đấu và màu sắc > Bộ đồ sân nhà > Áo thi đấu (1)",
      name: "Kiểu mặt sau áo",
      kind: "number",
      value: "0",
      displayValue: "Trơn (Màu nền)",
      isReadOnly: false,
      isKitField: true,
    };
    const bgField = makeKitField(
      "bg1",
      "Bộ đồ thi đấu và màu sắc > Bộ đồ sân nhà > Áo thi đấu (1)",
      "Màu nền",
      "#C00020"
    );

    expect(isKitStyleField(styleField)).toBe(true);
    expect(isKitStyleField(backField)).toBe(false);
    expect(isKitBackStyleField(backField)).toBe(true);
    expect(parseKitStyleNumber("25")).toBe(25);
    expect(parseBackStyleMode("Giống mặt trước")).toBe("same");
    expect(parseBackStyleMode("Trơn (Màu nền)")).toBe("plain_bg");
    expect(parseBackStyleMode("Ô vuông số áo")).toBe("box");

    const grouped = groupClubKitFields([bgField, backField, styleField]);
    expect(grouped[0].parts[0].fields.map((f) => f.id)).toEqual([
      "st1",
      "bk1",
      "bg1",
    ]);
    const preview = resolveKitPreviewColors(grouped[0], (f) => f.value);
    expect(preview.shirtStyleId).toBe(25);
    expect(preview.backStyleMode).toBe("plain_bg");
  });

  it("recolours FM27 3-channel RGB kit masks accurately with optional effect shading", () => {
    // 4 pixels: pure Red (bg), pure Green (fg), pure Blue (outline), transparent
    const mask = new Uint8ClampedArray([
      255, 0, 0, 255,
      0, 255, 0, 255,
      0, 0, 255, 255,
      100, 100, 100, 0,
    ]);
    const out = recolourFm27KitMask(mask, "#C00020", "#FFFFFF", "#102030");
    expect(Array.from(out)).toEqual([
      0xc0, 0x00, 0x20, 255,
      0xff, 0xff, 0xff, 255,
      0x10, 0x20, 0x30, 255,
      0, 0, 0, 0,
    ]);

    // With 50% grayscale shading effect overlay (128/255 alpha=255)
    const effect = new Uint8ClampedArray([
      128, 128, 128, 255,
      255, 255, 255, 255,
      0, 0, 0, 0,
      0, 0, 0, 0,
    ]);
    const shaded = recolourFm27KitMask(mask, "#C00020", "#FFFFFF", "#102030", effect);
    expect(shaded[0]).toBe(Math.round(0xc0 * (128 / 255)));
    expect(shaded[4]).toBe(255);
    expect(shaded[8]).toBe(0x10);
  });
});
