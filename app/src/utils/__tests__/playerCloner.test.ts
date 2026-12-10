import { describe, expect, it } from "vitest";
import type { FieldItem, SpokenLanguageItem } from "../../types";
import {
  CLONE_CATEGORIES,
  buildCloneBatchEdits,
  classifyFieldCloneCategory,
  countSourceFieldsByCategory,
  type CloneCategoryId,
} from "../playerCloner";

function makeField(
  overrides: Partial<FieldItem> & Pick<FieldItem, "path" | "name" | "value">
): FieldItem {
  return {
    id: `f_${overrides.name}`,
    group: "Sections",
    kind: "number",
    displayValue: overrides.value,
    isReadOnly: false,
    stableKey: `${overrides.path}::${overrides.name}`,
    semanticType: "attr20",
    ...overrides,
  };
}

describe("playerCloner — Field Classification & Direct RAM Batch Cloning", () => {
  describe("CLONE_CATEGORIES", () => {
    it("exports all 7 expected clone categories in order", () => {
      expect(CLONE_CATEGORIES.map((c) => c.id)).toEqual([
        "technical",
        "mental",
        "physical",
        "goalkeeping",
        "positions",
        "hidden",
        "languages",
      ]);
    });
  });

  describe("classifyFieldCloneCategory", () => {
    it("classifies Vietnamese FM27 player fields accurately", () => {
      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật",
            name: "Dứt điểm",
            value: "18",
          })
        )
      ).toBe("technical");

      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật > Tình huống cố định",
            name: "Đá phạt",
            value: "16",
          })
        )
      ).toBe("technical");

      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Chỉ số > Chỉ số chính > Chỉ số chính > Tinh thần",
            name: "Ra quyết định",
            value: "17",
          })
        )
      ).toBe("mental");

      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Chỉ số > Chỉ số chính > Chỉ số chính > Thể chất",
            name: "Tốc độ",
            value: "19",
          })
        )
      ).toBe("physical");

      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Chỉ số > Chỉ số chính > Chỉ số chính > Thủ môn",
            name: "Phản xạ",
            value: "18",
          })
        )
      ).toBe("goalkeeping");

      // GK's Passing inside Goalkeeping section stays under goalkeeping!
      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Chỉ số > Chỉ số chính > Chỉ số chính > Thủ môn",
            name: "Chuyền bóng",
            value: "15",
          })
        )
      ).toBe("goalkeeping");

      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Chỉ số > Vị trí",
            name: "Tiền đạo",
            value: "20",
          })
        )
      ).toBe("positions");

      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Chỉ số > Vị trí",
            name: "Chân phải",
            value: "20",
          })
        )
      ).toBe("positions");

      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Chỉ số > Chỉ số ẩn > Chỉ số ẩn > Chung",
            name: "Sự chuyên nghiệp",
            value: "18",
          })
        )
      ).toBe("hidden");
    });

    it("classifies English FM27 player fields accurately", () => {
      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Attributes > Technical",
            name: "Passing",
            value: "18",
          })
        )
      ).toBe("technical");

      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Attributes > Mental",
            name: "Composure",
            value: "17",
          })
        )
      ).toBe("mental");

      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Attributes > Physical",
            name: "Acceleration",
            value: "19",
          })
        )
      ).toBe("physical");

      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Attributes > Goalkeeping",
            name: "One on Ones",
            value: "16",
          })
        )
      ).toBe("goalkeeping");

      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Positions",
            name: "Goalkeeper",
            value: "20",
          })
        )
      ).toBe("positions");

      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Hidden",
            name: "Important Matches",
            value: "18",
          })
        )
      ).toBe("hidden");
    });

    it("handles FM27 quirky nested path 'Thể chất > Kỹ thuật' using attribute name priority", () => {
      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Thể chất > Kỹ thuật",
            name: "Chuyền bóng",
            value: "16",
          })
        )
      ).toBe("technical");

      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Thể chất > Kỹ thuật",
            name: "Tăng tốc",
            value: "18",
          })
        )
      ).toBe("physical");
    });

    it("excludes CA/PA, reputation, fitness, staff, contracts, and non-numeric fields", () => {
      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Chỉ số > Chỉ số chính > Năng lực",
            name: "Năng lực hiện tại",
            value: "180",
            semanticType: "ability200",
          })
        )
      ).toBeNull();

      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Chỉ số > Chỉ số ẩn > Danh tiếng",
            name: "Danh tiếng thế giới",
            value: "9000",
            semanticType: "reputation10k",
          })
        )
      ).toBeNull();

      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Chỉ số > Thể lực",
            name: "Thể trạng chung",
            value: "10000",
            semanticType: "fitness10k",
          })
        )
      ).toBeNull();

      expect(
        classifyFieldCloneCategory(
          makeField({
            group: "StaffDetailsSections",
            path: "Huấn luyện",
            name: "Tấn công",
            value: "18",
          })
        )
      ).toBeNull();

      expect(
        classifyFieldCloneCategory(
          makeField({
            path: "Chi tiết",
            name: "Tên",
            kind: "string",
            value: "Mbappe",
            semanticType: "string",
          })
        )
      ).toBeNull();
    });
  });

  describe("countSourceFieldsByCategory & buildCloneBatchEdits", () => {
    const sampleFields: FieldItem[] = [
      makeField({
        path: "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật",
        name: "Dứt điểm",
        value: "18",
      }),
      makeField({
        path: "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật",
        name: "Chuyền bóng",
        value: "15",
      }),
      makeField({
        path: "Chỉ số > Chỉ số chính > Chỉ số chính > Tinh thần",
        name: "Bình tĩnh",
        value: "20",
      }),
      makeField({
        path: "Chỉ số > Chỉ số chính > Chỉ số chính > Thể chất",
        name: "Tốc độ",
        value: "10",
      }),
      makeField({
        path: "Chỉ số > Vị trí",
        name: "Tiền đạo",
        value: "20",
      }),
      makeField({
        path: "Chỉ số > Chỉ số ẩn > Chỉ số ẩn > Chung",
        name: "Sự ổn định",
        value: "16",
      }),
      // Read-only field should be skipped
      makeField({
        path: "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật",
        name: "Rê bóng",
        value: "19",
        isReadOnly: true,
      }),
      // Non-clonable CA field should be skipped
      makeField({
        path: "Chỉ số > Chỉ số chính > Năng lực",
        name: "Năng lực hiện tại",
        value: "185",
        semanticType: "ability200",
      }),
    ];

    const sampleLanguages: SpokenLanguageItem[] = [
      {
        dbIndex: 1,
        uid: 101,
        name: "Tiếng Anh",
        refKey: "lang_1",
        proficiency: 10,
        cannotSpeak: false,
      },
      {
        dbIndex: 2,
        uid: 102,
        name: "Tiếng Pháp",
        refKey: "lang_2",
        proficiency: 4,
        cannotSpeak: true,
      },
    ];

    it("counts clonable source fields per category and speakable languages accurately", () => {
      const counts = countSourceFieldsByCategory(sampleFields, sampleLanguages);
      expect(counts).toEqual({
        technical: 2,
        mental: 1,
        physical: 1,
        goalkeeping: 0,
        positions: 1,
        hidden: 1,
        languages: 1,
      });
    });

    it("builds scaled & clamped RamDirectBatchEdit entries with set/enforce_min modes", () => {
      const targets = [
        { refKey: "p_2001", uid: 2001, name: "Player A" },
        { refKey: "p_2002", uid: 2002, name: "Player B" },
      ];

      // Overwrite at 110% (20 * 1.1 -> clamped to 20; 18 * 1.1 = 19.8 -> 20; 15 * 1.1 = 16.5 -> 17)
      const overwriteEdits = buildCloneBatchEdits(
        sampleFields,
        targets,
        new Set<CloneCategoryId>(["technical", "mental"]),
        { mode: "overwrite", scalePct: 110 }
      );

      expect(overwriteEdits).toHaveLength(6); // 3 fields × 2 targets
      expect(overwriteEdits.every((e) => e.mode === "set")).toBe(true);
      expect(
        overwriteEdits.every((e) => e.sectionGroup === "PlayerAttributeSections")
      ).toBe(true);

      const finishingA = overwriteEdits.find(
        (e) => e.uid === 2001 && e.name === "Dứt điểm"
      );
      const passingA = overwriteEdits.find(
        (e) => e.uid === 2001 && e.name === "Chuyền bóng"
      );
      const composureB = overwriteEdits.find(
        (e) => e.uid === 2002 && e.name === "Bình tĩnh"
      );
      expect(finishingA?.value).toBe("20");
      expect(passingA?.value).toBe("17");
      expect(composureB?.value).toBe("20");

      // Boost-only at 50% (10 * 0.5 = 5; clamp minimum at 1)
      const boostEdits = buildCloneBatchEdits(
        [
          makeField({
            path: "Chỉ số > Chỉ số chính > Chỉ số chính > Thể chất",
            name: "Tốc độ",
            value: "1",
          }),
          ...sampleFields.filter((f) => f.name === "Sự ổn định"),
        ],
        [targets[0]],
        new Set<CloneCategoryId>(["physical", "hidden", "languages"]),
        { mode: "boost_only", scalePct: 50 }
      );

      // languages does not emit RamDirectBatchEdit entries
      expect(boostEdits).toHaveLength(2);
      expect(boostEdits.every((e) => e.mode === "enforce_min")).toBe(true);
      expect(boostEdits.find((e) => e.name === "Tốc độ")?.value).toBe("1");
      expect(boostEdits.find((e) => e.name === "Sự ổn định")?.value).toBe("8");
    });

    it("returns empty array when no categories or no targets are selected", () => {
      expect(
        buildCloneBatchEdits(sampleFields, [], new Set(["technical"]), {
          mode: "overwrite",
          scalePct: 100,
        })
      ).toEqual([]);
      expect(
        buildCloneBatchEdits(
          sampleFields,
          [{ refKey: "p_1", uid: 1, name: "A" }],
          new Set(),
          { mode: "overwrite", scalePct: 100 }
        )
      ).toEqual([]);
    });
  });
});
