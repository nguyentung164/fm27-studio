import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { EntityResponse, FieldItem, RawFieldItem } from "../../types";
import { enrichField } from "../fieldMeta";
import {
  BUILT_IN_PLAYER_TEMPLATES,
  PLAYER_TEMPLATES_STORAGE_KEY,
  RAM_GROUP_PLAYER,
  RAM_PATH_ABILITY,
  RAM_PATH_GK,
  RAM_PATH_HIDDEN,
  RAM_PATH_MENTAL,
  RAM_PATH_PHYSICAL,
  RAM_PATH_POSITION,
  RAM_PATH_SET_PIECE,
  RAM_PATH_TECH,
  TEMPLATE_ATTR_GROUPS,
  TEMPLATE_POSITIONS,
  buildClonePlanFromEntity,
  buildRamEditsFromClonePlan,
  buildRamEditsFromSelectiveAttrs,
  computeRecommendedCa,
  createBlankPlayerTemplate,
  deletePlayerTemplate,
  extractTemplateFromEntity,
  loadPlayerTemplates,
  savePlayerTemplates,
  upsertPlayerTemplate,
} from "../playerTemplates";

function makeField(
  id: string,
  path: string,
  name: string,
  value: string,
  kind: RawFieldItem["kind"] = "number",
  group = "Sections"
): FieldItem {
  return enrichField(
    {
      id,
      group,
      path,
      name,
      kind,
      value,
      displayValue: value,
      isReadOnly: false,
    },
    { isPlayer: true }
  );
}

function createMockLocalStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe("playerTemplates — Canonical Catalog, RCA, Extraction, Bulk RAM & CRUD", () => {
  const originalLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    Object.defineProperty(globalThis, "localStorage", {
      value: createMockLocalStorage(),
      configurable: true,
      writable: true,
    });
  });

  afterEach(() => {
    Object.defineProperty(globalThis, "localStorage", {
      value: originalLocalStorage,
      configurable: true,
      writable: true,
    });
  });

  // -------------------------------------------------------------------------
  // 1. Canonical Attribute & Position Catalogs
  // -------------------------------------------------------------------------

  it("exposes exact canonical counts for all 5 attribute groups and 14 positions", () => {
    expect(TEMPLATE_ATTR_GROUPS.technical).toHaveLength(14);
    expect(TEMPLATE_ATTR_GROUPS.goalkeeping).toHaveLength(13);
    expect(TEMPLATE_ATTR_GROUPS.mental).toHaveLength(14);
    expect(TEMPLATE_ATTR_GROUPS.physical).toHaveLength(8);
    expect(TEMPLATE_ATTR_GROUPS.hidden).toHaveLength(6);
    expect(TEMPLATE_POSITIONS).toHaveLength(14);

    expect(TEMPLATE_POSITIONS.map((p) => p.code)).toEqual([
      "GK",
      "DL",
      "DC",
      "DR",
      "WBL",
      "DM",
      "WBR",
      "ML",
      "MC",
      "MR",
      "AML",
      "AMC",
      "AMR",
      "ST",
    ]);
    expect(TEMPLATE_POSITIONS.map((p) => p.ramKey)).toEqual([
      "pos_gk",
      "pos_dl",
      "pos_dc",
      "pos_dr",
      "pos_wbl",
      "pos_dm",
      "pos_wbr",
      "pos_ml",
      "pos_mc",
      "pos_mr",
      "pos_aml",
      "pos_amc",
      "pos_amr",
      "pos_st",
    ]);
  });

  // -------------------------------------------------------------------------
  // 2. computeRecommendedCa
  // -------------------------------------------------------------------------

  describe("computeRecommendedCa", () => {
    it("is deterministic, bounded 1..200, and increases monotonically with attribute levels", () => {
      const buildUniform = (val: number): Record<string, number> => {
        const out: Record<string, number> = {};
        for (const spec of [
          ...TEMPLATE_ATTR_GROUPS.technical,
          ...TEMPLATE_ATTR_GROUPS.mental,
          ...TEMPLATE_ATTR_GROUPS.physical,
        ]) {
          out[spec.key] = val;
        }
        return out;
      };

      const rcaEmpty = computeRecommendedCa({}, {}, false);
      const rcaLow = computeRecommendedCa(buildUniform(6), { pos_mc: 20 }, false);
      const rcaMid = computeRecommendedCa(buildUniform(12), { pos_mc: 20 }, false);
      const rcaHigh = computeRecommendedCa(buildUniform(17), { pos_mc: 20 }, false);
      const rcaMax = computeRecommendedCa(buildUniform(20), { pos_mc: 20 }, false);

      expect(rcaEmpty).toBe(1);
      expect(rcaLow).toBeGreaterThanOrEqual(1);
      expect(rcaLow).toBeLessThan(rcaMid);
      expect(rcaMid).toBeLessThan(rcaHigh);
      expect(rcaHigh).toBeLessThanOrEqual(rcaMax);
      expect(rcaMax).toBe(200);
      // Deterministic repeatability
      expect(computeRecommendedCa(buildUniform(15), { pos_st: 20 }, false)).toBe(
        computeRecommendedCa(buildUniform(15), { pos_st: 20 }, false)
      );
    });

    it("weights high-cost physical/mental attributes heavier than low-weight mentals and ignores hidden attributes", () => {
      const base = {
        pace: 12,
        acceleration: 12,
        decisions: 12,
        long_throws: 12,
        flair: 12,
        natural_fitness: 12,
      };
      const physicalBoost = computeRecommendedCa(
        { ...base, pace: 20, acceleration: 20 },
        { pos_st: 20 },
        false
      );
      const lowWeightBoost = computeRecommendedCa(
        { ...base, long_throws: 20, natural_fitness: 20 },
        { pos_st: 20 },
        false
      );
      expect(physicalBoost).toBeGreaterThan(lowWeightBoost);

      // Hidden attributes MUST NOT change RCA
      const withoutHidden = computeRecommendedCa(base, { pos_mc: 20 }, false);
      const withMaxHidden = computeRecommendedCa(
        {
          ...base,
          consistency: 20,
          important_matches: 20,
          professionalism: 20,
          ambition: 20,
          loyalty: 20,
          injury_proneness: 1,
        },
        { pos_mc: 20 },
        false
      );
      expect(withMaxHidden).toBe(withoutHidden);
    });

    it("evaluates Goalkeepers using GK attributes while ignoring outfield-only technical stats", () => {
      const gkBase = {
        reflexes: 18,
        handling: 18,
        aerial_reach: 17,
        one_on_ones: 18,
        positioning: 17,
        agility: 17,
        concentration: 17,
      };
      const gkRca = computeRecommendedCa(gkBase, { pos_gk: 20 }, true);
      const gkWithTrashOutfield = computeRecommendedCa(
        { ...gkBase, finishing: 1, tackling: 1, marking: 1, dribbling: 1 },
        { pos_gk: 20 },
        true
      );
      expect(gkRca).toBeGreaterThan(165);
      expect(gkWithTrashOutfield).toBe(gkRca);
    });
  });

  // -------------------------------------------------------------------------
  // 3. extractTemplateFromEntity
  // -------------------------------------------------------------------------

  describe("extractTemplateFromEntity", () => {
    it("extracts Vietnamese outfield attributes, positions, hidden attrs, CA/PA, and active traits", () => {
      const entity: EntityResponse = {
        kind: "person",
        refKey: "p_1001",
        uid: 1001,
        name: "Nguyễn Quang Hải",
        isPlayer: true,
        ca: 145,
        pa: 162,
        fields: [
          makeField("f1", RAM_PATH_ABILITY, "Năng lực hiện tại", "148"),
          makeField("f2", RAM_PATH_ABILITY, "Khả năng hiện tại được đề xuất", "152"),
          makeField("f3", RAM_PATH_ABILITY, "Tiềm năng", "165"),
          makeField("f4", RAM_PATH_TECH, "Dứt điểm", "15"),
          makeField("f5", RAM_PATH_TECH, "Chuyền bóng", "17"),
          makeField("f6", RAM_PATH_SET_PIECE, "Đá phạt", "18"),
          makeField("f7", RAM_PATH_MENTAL, "Tầm nhìn", "17"),
          makeField("f8", RAM_PATH_MENTAL, "Ra quyết định", "16"),
          makeField("f9", RAM_PATH_PHYSICAL, "Thể lực", "14"),
          makeField("f10", "Chỉ số > Thể lực", "Thể lực", "9800"), // Fitness section must NOT overwrite Physical Stamina!
          makeField("f11", RAM_PATH_PHYSICAL, "Tốc độ", "15"),
          makeField("f12", RAM_PATH_HIDDEN, "Sự ổn định", "16"),
          makeField("f13", RAM_PATH_HIDDEN, "Khả năng chấn thương", "6"),
          makeField("f14", RAM_PATH_POSITION, "Goalkeeper", "1"),
          makeField("f15", RAM_PATH_POSITION, "Tiền vệ tấn công trung tâm", "20"),
          makeField("f16", RAM_PATH_POSITION, "Tiền vệ tấn công phải", "17"),
          makeField("f17", "Chỉ số > Đặc điểm cầu thủ", "Sút xoáy", "True", "boolean"),
          makeField("f18", "Chỉ số > Đặc điểm cầu thủ", "Chuyền chọc khe thường xuyên", "true", "boolean"),
          makeField("f19", "Chỉ số > Đặc điểm cầu thủ", "Bám biên", "False", "boolean"),
        ],
      };

      const tpl = extractTemplateFromEntity(entity);
      expect(tpl.name).toBe("Mẫu từ Nguyễn Quang Hải");
      expect(tpl.sourcePlayerName).toBe("Nguyễn Quang Hải");
      expect(tpl.isGoalkeeper).toBe(false);
      expect(tpl.ca).toBe(148); // Uses actual CA, ignores Recommended CA (152)
      expect(tpl.pa).toBe(165);
      expect(tpl.attributes.finishing).toBe(15);
      expect(tpl.attributes.passing).toBe(17);
      expect(tpl.attributes.free_kick_taking).toBe(18);
      expect(tpl.attributes.vision).toBe(17);
      expect(tpl.attributes.decisions).toBe(16);
      expect(tpl.attributes.stamina).toBe(14); // Preserved Physical Stamina, not Fitness 9800
      expect(tpl.attributes.pace).toBe(15);
      expect(tpl.attributes.consistency).toBe(16);
      expect(tpl.attributes.injury_proneness).toBe(6);
      expect(tpl.positions.pos_amc).toBe(20);
      expect(tpl.positions.pos_amr).toBe(17);
      expect(tpl.traits).toEqual(["Sút xoáy", "Chuyền chọc khe thường xuyên"]);
    });

    it("extracts English Goalkeeper entity with custom template name and dynamic negative PA", () => {
      const gkEntity: EntityResponse = {
        kind: "person",
        refKey: "p_2002",
        uid: 2002,
        name: "Diogo Costa",
        isPlayer: true,
        fields: [
          makeField("g1", "Attributes > Ability", "Current Ability", "162"),
          makeField("g2", "Attributes > Ability", "Potential Ability", "-9"),
          makeField("g3", "Attributes > Positions", "Goalkeeper", "20"),
          makeField("g4", "Attributes > Goalkeeping", "Reflexes", "18"),
          makeField("g5", "Attributes > Goalkeeping", "One on Ones", "17"),
          makeField("g6", "Attributes > Goalkeeping", "Kicking", "16"),
          makeField("g7", "Attributes > Goalkeeping", "Passing", "15"),
          makeField("g8", "Attributes > Mental", "Composure", "16"),
          makeField("g9", "Attributes > Physical", "Agility", "17"),
          makeField("g10", "Attributes > Player Traits", "Uses Long Throw To Start Counter Attacks", "true", "boolean"),
        ],
      };

      const tpl = extractTemplateFromEntity(gkEntity, "Thủ môn kiểu Diogo");
      expect(tpl.name).toBe("Thủ môn kiểu Diogo");
      expect(tpl.isGoalkeeper).toBe(true);
      expect(tpl.ca).toBe(162);
      expect(tpl.pa).toBe(165); // effectivePotential(-9) === 165
      expect(tpl.positions.pos_gk).toBe(20);
      expect(tpl.attributes.reflexes).toBe(18);
      expect(tpl.attributes.one_on_ones).toBe(17);
      expect(tpl.attributes.kicking).toBe(16);
      expect(tpl.attributes.passing).toBe(15);
      expect(tpl.attributes.composure).toBe(16);
      expect(tpl.attributes.agility).toBe(17);
      expect(tpl.traits).toEqual(["Uses Long Throw To Start Counter Attacks"]);
    });
  });

  // -------------------------------------------------------------------------
  // 4. buildRamEditsFromSelectiveAttrs (CRITICAL: 0 MUST be skipped!)
  // -------------------------------------------------------------------------

  describe("buildRamEditsFromSelectiveAttrs", () => {
    it("strictly skips 0 values for attributes, positions, and CA/PA while emitting exact Bridge RAM specs for non-zero entries", () => {
      const targets = [
        { uid: 101, refKey: "p_101" },
        { uid: 202, refKey: "p_202" },
      ];

      const edits = buildRamEditsFromSelectiveAttrs(
        targets,
        {
          finishing: 18,
          pace: 0, // MUST BE SKIPPED!
          stamina: 16,
          corners: 0, // MUST BE SKIPPED!
          consistency: 17,
          unknown_fake_attr: 20, // Ignored safely
          dribbling: 25, // Clamped to 20
        },
        {
          ca: 0, // MUST BE SKIPPED!
          pa: 185,
          positions: {
            pos_st: 20,
            pos_dc: 0, // MUST BE SKIPPED!
            AML: 15, // Supports short code too
          },
        }
      );

      // Per target: PA (1) + finishing, stamina, consistency, dribbling (4) + pos_st, pos_aml (2) = 7 edits × 2 targets = 14
      expect(edits).toHaveLength(14);
      expect(edits.some((e) => e.name === "Tốc độ")).toBe(false);
      expect(edits.some((e) => e.name === "Phạt góc")).toBe(false);
      expect(edits.some((e) => e.name === "Năng lực hiện tại")).toBe(false);
      expect(edits.some((e) => e.name === "Hậu vệ trung tâm")).toBe(false);

      const p101Edits = edits.filter((e) => e.uid === 101);
      expect(p101Edits).toHaveLength(7);

      expect(p101Edits.find((e) => e.name === "Tiềm năng")).toMatchObject({
        refKey: "p_101",
        sectionGroup: RAM_GROUP_PLAYER,
        path: RAM_PATH_ABILITY,
        value: "185",
        mode: "set",
      });
      expect(p101Edits.find((e) => e.name === "Dứt điểm")).toMatchObject({
        path: RAM_PATH_TECH,
        value: "18",
      });
      expect(p101Edits.find((e) => e.name === "Thể lực")).toMatchObject({
        path: RAM_PATH_PHYSICAL,
        value: "16",
      });
      expect(p101Edits.find((e) => e.name === "Sự ổn định")).toMatchObject({
        path: RAM_PATH_HIDDEN,
        value: "17",
      });
      expect(p101Edits.find((e) => e.name === "Rê bóng")?.value).toBe("20");
      expect(p101Edits.find((e) => e.name === "Tiền đạo")).toMatchObject({
        path: RAM_PATH_POSITION,
        value: "20",
      });
      expect(
        p101Edits.find((e) => e.name === "Tiền vệ tấn công trái")
      ).toMatchObject({
        path: RAM_PATH_POSITION,
        value: "15",
      });
    });

    it("auto-computes live RCA when syncCaToRca is enabled", () => {
      const attrs = {
        pace: 18,
        acceleration: 18,
        finishing: 19,
        composure: 18,
        decisions: 17,
      };
      const expectedRca = computeRecommendedCa(attrs, { pos_st: 20 }, false);

      const edits = buildRamEditsFromSelectiveAttrs(
        [{ uid: 555, refKey: "p_555" }],
        attrs,
        {
          ca: 99, // Overridden by syncCaToRca!
          syncCaToRca: true,
          positions: { pos_st: 20 },
        }
      );

      const caEdit = edits.find((e) => e.name === "Năng lực hiện tại");
      expect(caEdit).toBeDefined();
      expect(caEdit?.value).toBe(String(expectedRca));
      expect(caEdit?.value).not.toBe("99");
    });

    it("returns empty array when all attributes and options are 0", () => {
      const edits = buildRamEditsFromSelectiveAttrs(
        [{ uid: 1, refKey: "p_1" }],
        { finishing: 0, passing: 0, pace: 0 },
        { ca: 0, pa: 0, positions: { pos_st: 0, pos_gk: 0 } }
      );
      expect(edits).toEqual([]);
    });
  });

  // -------------------------------------------------------------------------
  // 5. buildClonePlanFromEntity & buildRamEditsFromClonePlan
  // -------------------------------------------------------------------------

  describe("buildClonePlanFromEntity", () => {
    const sourcePlayer: EntityResponse = {
      kind: "person",
      refKey: "p_999",
      uid: 999,
      name: "Erling Haaland",
      isPlayer: true,
      ca: 188,
      pa: 195,
      fields: [
        makeField("c1", RAM_PATH_ABILITY, "Năng lực hiện tại", "188"),
        makeField("c2", RAM_PATH_ABILITY, "Tiềm năng", "195"),
        makeField("c3", RAM_PATH_TECH, "Dứt điểm", "20"),
        makeField("c4", RAM_PATH_MENTAL, "Chạy chỗ", "19"),
        makeField("c5", RAM_PATH_PHYSICAL, "Tốc độ", "18"),
        makeField("c6", RAM_PATH_GK, "Phản xạ", "3"), // Ignored for outfield source!
        makeField("c7", RAM_PATH_HIDDEN, "Sự ổn định", "18"),
        makeField("c8", RAM_PATH_HIDDEN, "Áp lực", "17"),
        makeField("c9", RAM_PATH_POSITION, "Tiền đạo", "20"),
        makeField("c10", RAM_PATH_POSITION, "Chân trái", "20"),
        makeField("c11", "Chỉ số > Đặc điểm cầu thủ", "Dứt điểm uy lực", "true", "boolean"),
        makeField("c12", "Chỉ số > Đặc điểm cầu thủ", "Phá bẫy việt vị", "True", "boolean"),
        makeField("c13", "Chỉ số > Đặc điểm cầu thủ", "Bám biên", "false", "boolean"),
      ],
    };

    it("respects every individual section flag accurately", () => {
      const attrsOnly = buildClonePlanFromEntity(sourcePlayer, {
        attributes: true,
        hidden: false,
        positions: false,
        caPa: false,
        traits: false,
      });
      expect(attrsOnly.ramSpecs.map((s) => s.name)).toEqual([
        "Dứt điểm",
        "Chạy chỗ",
        "Tốc độ",
      ]);
      expect(attrsOnly.traitNames).toEqual([]);

      const hiddenOnly = buildClonePlanFromEntity(sourcePlayer, {
        attributes: false,
        hidden: true,
        positions: false,
        caPa: false,
        traits: false,
      });
      expect(hiddenOnly.ramSpecs.map((s) => s.name)).toEqual([
        "Sự ổn định",
        "Áp lực",
      ]);

      const posOnly = buildClonePlanFromEntity(sourcePlayer, {
        attributes: false,
        hidden: false,
        positions: true,
        caPa: false,
        traits: false,
      });
      expect(posOnly.ramSpecs.map((s) => s.name)).toEqual([
        "Tiền đạo",
        "Chân trái",
      ]);

      const caPaOnly = buildClonePlanFromEntity(sourcePlayer, {
        attributes: false,
        hidden: false,
        positions: false,
        caPa: true,
        traits: false,
      });
      expect(caPaOnly.ramSpecs).toEqual([
        {
          name: "Năng lực hiện tại",
          sectionGroup: RAM_GROUP_PLAYER,
          path: RAM_PATH_ABILITY,
          value: "188",
        },
        {
          name: "Tiềm năng",
          sectionGroup: RAM_GROUP_PLAYER,
          path: RAM_PATH_ABILITY,
          value: "195",
        },
      ]);

      const traitsOnly = buildClonePlanFromEntity(sourcePlayer, {
        attributes: false,
        hidden: false,
        positions: false,
        caPa: false,
        traits: true,
      });
      expect(traitsOnly.ramSpecs).toEqual([]);
      expect(traitsOnly.traitNames).toEqual([
        { name: "Dứt điểm uy lực", value: "true" },
        { name: "Phá bẫy việt vị", value: "true" },
      ]);
    });

    it("fans out ClonePlan RAM specs cleanly across multiple target players", () => {
      const plan = buildClonePlanFromEntity(sourcePlayer, {
        attributes: true,
        hidden: false,
        positions: true,
        caPa: true,
        traits: true,
      });
      const edits = buildRamEditsFromClonePlan(
        [
          { uid: 10, refKey: "p_10" },
          { uid: 20, refKey: "p_20" },
          { uid: 30, refKey: "p_30" },
        ],
        plan
      );

      // 2 (CA/PA) + 3 (attrs) + 2 (pos + foot) = 7 specs × 3 targets = 21 edits
      expect(plan.ramSpecs).toHaveLength(7);
      expect(edits).toHaveLength(21);
      expect(new Set(edits.map((e) => e.key)).size).toBe(21);
      expect(edits.every((e) => e.mode === "set")).toBe(true);
    });
  });

  // -------------------------------------------------------------------------
  // 6. Template CRUD (localStorage)
  // -------------------------------------------------------------------------

  describe("localStorage Template CRUD", () => {
    it("seeds built-in starter templates on initial load and supports create, update, delete", () => {
      const initial = loadPlayerTemplates();
      expect(initial).toHaveLength(BUILT_IN_PLAYER_TEMPLATES.length);
      expect(initial.some((t) => t.isGoalkeeper)).toBe(true);
      expect(initial.some((t) => !t.isGoalkeeper)).toBe(true);

      // Create new template
      const custom = {
        ...createBlankPlayerTemplate(false),
        id: "tpl_custom_winger",
        name: "Tiền đạo cánh tốc độ",
        attributes: { pace: 19, acceleration: 19, dribbling: 18, crossing: 16 },
        positions: { pos_aml: 20, pos_amr: 18 },
        traits: ["Cắt vào trong từ cánh trái"],
        syncCaToRca: true,
        pa: 185,
      };
      const afterAdd = upsertPlayerTemplate(custom);
      expect(afterAdd).toHaveLength(BUILT_IN_PLAYER_TEMPLATES.length + 1);
      expect(afterAdd[0].id).toBe("tpl_custom_winger");
      expect(afterAdd[0].ca).toBe(
        computeRecommendedCa(custom.attributes, custom.positions, false)
      );

      // Persists across fresh load
      const reloaded = loadPlayerTemplates();
      expect(reloaded.find((t) => t.id === "tpl_custom_winger")?.name).toBe(
        "Tiền đạo cánh tốc độ"
      );

      // Update existing template in place without duplicating
      const updated = upsertPlayerTemplate({
        ...afterAdd[0],
        name: "Tiền đạo cánh siêu tốc V2",
        pa: 192,
      });
      expect(updated).toHaveLength(BUILT_IN_PLAYER_TEMPLATES.length + 1);
      expect(updated.find((t) => t.id === "tpl_custom_winger")).toMatchObject({
        name: "Tiền đạo cánh siêu tốc V2",
        pa: 192,
      });

      // Delete template persists across reload
      const afterDelete = deletePlayerTemplate("tpl_custom_winger");
      expect(afterDelete).toHaveLength(BUILT_IN_PLAYER_TEMPLATES.length);
      expect(
        loadPlayerTemplates().some((t) => t.id === "tpl_custom_winger")
      ).toBe(false);
    });

    it("recovers gracefully to built-in templates when localStorage contains malformed JSON", () => {
      globalThis.localStorage.setItem(
        PLAYER_TEMPLATES_STORAGE_KEY,
        "{invalid-json!!!"
      );
      const loaded = loadPlayerTemplates();
      expect(loaded).toHaveLength(BUILT_IN_PLAYER_TEMPLATES.length);

      savePlayerTemplates([loaded[0]]);
      expect(loadPlayerTemplates()).toHaveLength(1);
    });
  });
});
