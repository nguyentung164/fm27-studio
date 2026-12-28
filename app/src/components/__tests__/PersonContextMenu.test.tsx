import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  PersonBulkBar,
  pickMenuTargets,
  type PersonMenuTarget,
} from "../context/PersonContextMenu";

const a: PersonMenuTarget = { refKey: "p:1", name: "A" };
const b: PersonMenuTarget = { refKey: "p:2", name: "B" };
const c: PersonMenuTarget = { refKey: "p:3", name: "C" };

describe("pickMenuTargets", () => {
  it("uses the whole selection when the clicked row is selected", () => {
    expect(pickMenuTargets(a, [a, b])).toEqual([a, b]);
  });

  it("uses only the clicked row when it is outside the selection", () => {
    expect(pickMenuTargets(c, [a, b])).toEqual([c]);
  });

  it("uses only the clicked row for a single / empty selection", () => {
    expect(pickMenuTargets(a, [a])).toEqual([a]);
    expect(pickMenuTargets(a, [])).toEqual([a]);
    expect(pickMenuTargets(a, undefined)).toEqual([a]);
  });
});

describe("PersonBulkBar", () => {
  it("renders nothing without selection", () => {
    expect(renderToStaticMarkup(<PersonBulkBar targets={[]} onClear={() => {}} />)).toBe("");
  });

  it("shows the selected count and shortlist action", () => {
    const html = renderToStaticMarkup(
      <PersonBulkBar targets={[a, b]} onClear={() => {}} />
    );
    expect(html).toContain("Đã chọn 2");
    expect(html).toContain("Thêm vào Shortlist");
  });
});
