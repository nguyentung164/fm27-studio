import type React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RamLanguageEntry } from "../../types";

vi.mock("react-dom", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-dom")>();
  return {
    ...actual,
    createPortal: (node: React.ReactNode) => node,
  };
});

import {
  BulkLanguageModal,
  type BulkLanguageModalProps,
} from "../BulkLanguageModal";

const SAMPLE_LANGUAGES: RamLanguageEntry[] = [
  { dbIndex: 90, uid: 1090, name: "Tiếng Việt", refKey: "dbr_8_90" },
  { dbIndex: 7, uid: 1007, name: "Tiếng Anh", refKey: "dbr_8_7" },
  { dbIndex: 12, uid: 1012, name: "Tiếng Tây Ban Nha", refKey: "dbr_8_12" },
];

const SELECTED_TARGETS = [
  { refKey: "p_1001", name: "Nguyễn Quang Hải" },
  { refKey: "p_1002", name: "Bukayo Saka" },
];

const ALL_TARGETS = [
  { refKey: "p_1001", name: "Nguyễn Quang Hải" },
  { refKey: "p_1002", name: "Bukayo Saka" },
  { refKey: "p_1003", name: "Martin Ødegaard" },
  { refKey: "p_1004", name: "Declan Rice" },
  { refKey: "p_1005", name: "William Saliba" },
];

function makeProps(
  overrides: Partial<BulkLanguageModalProps> = {}
): BulkLanguageModalProps {
  return {
    open: true,
    dark: true,
    connected: true,
    selectedTargets: SELECTED_TARGETS,
    allTargets: ALL_TARGETS,
    defaultScope: "selected",
    languagesCatalog: SAMPLE_LANGUAGES,
    onClose: vi.fn(),
    onCompleted: vi.fn(),
    ...overrides,
  };
}

describe("BulkLanguageModal", () => {
  beforeEach(() => {
    vi.stubGlobal("document", {
      body: {},
      querySelector: () => null,
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders empty string when open is false", () => {
    const html = renderToStaticMarkup(
      <BulkLanguageModal {...makeProps({ open: false })} />
    );
    expect(html).toBe("");
  });

  it("renders empty string safely when document is unavailable (SSR guard)", () => {
    vi.stubGlobal("document", undefined);
    const html = renderToStaticMarkup(
      <BulkLanguageModal {...makeProps({ open: true })} />
    );
    expect(html).toBe("");
  });

  it("renders scope pills, language catalog, proficiency controls, and submit label when open", () => {
    const html = renderToStaticMarkup(
      <BulkLanguageModal {...makeProps({ open: true, defaultScope: "selected" })} />
    );

    expect(html).toContain('role="dialog"');
    expect(html).toContain("Học ngôn ngữ hàng loạt");

    // Scope toggle pills
    expect(html).toContain("Đang chọn (2)");
    expect(html).toContain("Toàn đội (5)");
    expect(html).toContain("2 cầu thủ");

    // Language catalog items (sorted alphabetically in Vietnamese)
    expect(html).toContain("Từ game · 3 ngôn ngữ");
    expect(html).toContain("Tiếng Anh");
    expect(html).toContain("Tiếng Việt");
    expect(html).toContain("Tiếng Tây Ban Nha");
    expect(html).toContain("#7");
    expect(html).toContain("#90");

    // Proficiency controls (default 10 = Lưu loát)
    expect(html).toContain("Trình độ (1 – 10)");
    expect(html).toContain("10/10 · Lưu loát");
    expect(html).toContain("10 Lưu loát");
    expect(html).toContain("7 Khá");
    expect(html).toContain("4 Cơ bản");
    expect(html).toContain('type="range"');
    expect(html).toContain('value="10"');

    // Submit button reflects selected scope target count (and starts disabled until a language is picked)
    expect(html).toContain("Áp dụng cho 2 người");
    expect(html).toMatch(
      /<button[^>]*disabled=""[^>]*>[\s\S]*?Áp dụng cho 2 người/
    );
  });

  it("uses defaultScope='all', shows 5 targets, and disables 'Đang chọn' when selectedTargets is empty", () => {
    const html = renderToStaticMarkup(
      <BulkLanguageModal
        {...makeProps({
          open: true,
          defaultScope: "all",
          selectedTargets: [],
          allTargets: ALL_TARGETS,
        })}
      />
    );

    expect(html).toContain("Đang chọn (0)");
    expect(html).toContain("Toàn đội (5)");
    expect(html).toContain("Áp dụng cho 5 người");
    expect(html).toContain("và +1 cầu thủ khác");

    // 'Đang chọn (0)' tab button must be disabled while 'Toàn đội (5)' is selected
    expect(html).toMatch(
      /<button[^>]*role="tab"[^>]*aria-selected="false"[^>]*disabled=""[^>]*>[\s\S]*?Đang chọn \(0\)/
    );
    expect(html).toMatch(
      /<button[^>]*role="tab"[^>]*aria-selected="true"[^>]*>[\s\S]*?Toàn đội \(5\)/
    );
  });

  it("renders offline warning banner and respects document data-accent theme", () => {
    vi.stubGlobal("document", {
      body: {},
      querySelector: (selector: string) =>
        selector === "[data-accent]"
          ? { getAttribute: () => "sapphire" }
          : null,
    });

    const html = renderToStaticMarkup(
      <BulkLanguageModal {...makeProps({ connected: false, dark: false })} />
    );

    expect(html).toContain('data-accent="sapphire"');
    expect(html).toContain(
      "Chưa kết nối FM27 Bridge — không thể thêm ngôn ngữ lúc này."
    );
  });
});
