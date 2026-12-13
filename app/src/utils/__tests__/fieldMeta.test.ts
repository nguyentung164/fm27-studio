import { describe, expect, it } from "vitest";
import { computeRadarAxes, enrichEntity } from "../fieldMeta";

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
