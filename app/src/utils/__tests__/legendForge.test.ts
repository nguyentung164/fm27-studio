import { describe, expect, it } from "vitest";
import {
  buildLegendRamEdits,
  buildLegendRamReadRequests,
  CANONICAL_PLAYER_RAM_KEYS,
  clampScalePct,
  computeDefaultForgeOptions,
  computeLegendForgeDiff,
  computeScaledLegendPreview,
  getLegendPositionGroup,
  LEGEND_ATTR_LABELS_VI,
  LEGEND_BLUEPRINTS,
  matchRecommendedLanguages,
  normalizeLegendForgeOptions,
  scaleAttributeValue,
} from "../legendForge";
import type { RamLanguageEntry } from "../../types";

describe("legendForge — Legend & Wonderkid Forge utilities", () => {
  it("contains all 10 iconic blueprints with unique IDs and valid 1..200 CA/PA", () => {
    expect(LEGEND_BLUEPRINTS).toHaveLength(10);

    const expectedIds = [
      "messi_2012",
      "cr7_2008",
      "modric_2018",
      "vandijk_2019",
      "buffon_2006",
      "kante_2017",
      "zidane_2002",
      "r9_1998",
      "kdb_2022",
      "quanghai_2019",
    ];
    expect(LEGEND_BLUEPRINTS.map((bp) => bp.id)).toEqual(expectedIds);

    for (const bp of LEGEND_BLUEPRINTS) {
      expect(bp.ca).toBeGreaterThanOrEqual(1);
      expect(bp.ca).toBeLessThanOrEqual(200);
      expect(bp.pa).toBeGreaterThanOrEqual(bp.ca);
      expect(bp.pa).toBeLessThanOrEqual(200);
      expect(bp.recommendedAge).toBeGreaterThanOrEqual(15);
      expect(bp.recommendedAge).toBeLessThanOrEqual(35);
      expect(bp.highlights.length).toBeGreaterThanOrEqual(3);
      expect(bp.recommendedLanguages.length).toBeGreaterThanOrEqual(1);
    }
  });

  it("ensures every attribute & hidden value across all 10 blueprints is 1..20 and uses verified canonical RAM keys", () => {
    for (const bp of LEGEND_BLUEPRINTS) {
      const attrEntries = Object.entries(bp.attributes);
      expect(attrEntries.length).toBeGreaterThanOrEqual(15);

      for (const [key, val] of attrEntries) {
        expect(CANONICAL_PLAYER_RAM_KEYS.has(key)).toBe(true);
        expect(LEGEND_ATTR_LABELS_VI[key]).toBeTruthy();
        expect(Number.isInteger(val)).toBe(true);
        expect(val).toBeGreaterThanOrEqual(1);
        expect(val).toBeLessThanOrEqual(20);
        // Never use invalid gk_-prefixed names that RamFieldRegistry would reject
        expect(key.startsWith("gk_")).toBe(false);
      }

      const hiddenVals = Object.values(bp.hidden);
      expect(hiddenVals).toHaveLength(8);
      for (const hVal of hiddenVals) {
        expect(Number.isInteger(hVal)).toBe(true);
        expect(hVal).toBeGreaterThanOrEqual(1);
        expect(hVal).toBeLessThanOrEqual(20);
      }
    }
  });

  it("clamps scalePct strictly to 60..100 and scales attributes cleanly into 1..20", () => {
    expect(clampScalePct(40)).toBe(60);
    expect(clampScalePct(60)).toBe(60);
    expect(clampScalePct(80)).toBe(80);
    expect(clampScalePct(100)).toBe(100);
    expect(clampScalePct(135)).toBe(100);
    expect(clampScalePct(Number.NaN)).toBe(100);

    expect(scaleAttributeValue(20, 100)).toBe(20);
    expect(scaleAttributeValue(20, 80)).toBe(16);
    expect(scaleAttributeValue(20, 60)).toBe(12);
    expect(scaleAttributeValue(20, 20)).toBe(12); // scalePct clamped to 60%
    expect(scaleAttributeValue(20, 200)).toBe(20); // scalePct clamped to 100%
    expect(scaleAttributeValue(1, 60)).toBe(1); // minimum 1
    expect(scaleAttributeValue(19, 80)).toBe(15); // Math.round(15.2) = 15
  });

  it("enforces targetPa >= targetCa and 1..200 bounds in normalizeLegendForgeOptions", () => {
    const normLowPa = normalizeLegendForgeOptions({
      scalePct: 90,
      targetCa: 185,
      targetPa: 160,
      applyHidden: true,
      applyLanguages: false,
    });
    expect(normLowPa.targetCa).toBe(185);
    expect(normLowPa.targetPa).toBe(185);

    const normOutOfRange = normalizeLegendForgeOptions({
      scalePct: 50,
      targetCa: 250,
      targetPa: 5,
      applyHidden: false,
      applyLanguages: true,
    });
    expect(normOutOfRange.scalePct).toBe(60);
    expect(normOutOfRange.targetCa).toBe(200);
    expect(normOutOfRange.targetPa).toBe(200);

    const normZero = normalizeLegendForgeOptions({
      scalePct: 75,
      targetCa: 0,
      targetPa: -10,
      applyHidden: true,
      applyLanguages: false,
    });
    expect(normZero.targetCa).toBe(1);
    expect(normZero.targetPa).toBe(1);
  });

  it("computes Wonderkid 80% defaults with scaled CA while preserving peak legend PA", () => {
    const messi = LEGEND_BLUEPRINTS.find((b) => b.id === "messi_2012")!;
    const wonderkidOpts = computeDefaultForgeOptions(messi, 80);
    expect(wonderkidOpts.scalePct).toBe(80);
    expect(wonderkidOpts.targetCa).toBe(Math.round(198 * 0.8)); // 158
    expect(wonderkidOpts.targetPa).toBe(200);

    const preview = computeScaledLegendPreview(messi, wonderkidOpts);
    expect(preview.attributes.dribbling).toBe(16);
    expect(preview.attributes.finishing).toBe(16);
    expect(preview.attributes.vision).toBe(16);
    expect(preview.hidden.important_matches).toBe(20);
    expect(preview.hidden.injury_proneness).toBe(6);
    expect(preview.totalRamEdits).toBe(2 + preview.attributeCount + 8);
  });

  it("classifies all 10 blueprints into the expected position groups (GK/DEF/MID/ATT)", () => {
    const byId = new Map(LEGEND_BLUEPRINTS.map((bp) => [bp.id, getLegendPositionGroup(bp)]));
    expect(byId.get("buffon_2006")).toBe("GK");
    expect(byId.get("vandijk_2019")).toBe("DEF");
    expect(byId.get("modric_2018")).toBe("MID");
    expect(byId.get("kante_2017")).toBe("MID");
    expect(byId.get("zidane_2002")).toBe("MID");
    expect(byId.get("kdb_2022")).toBe("MID");
    expect(byId.get("quanghai_2019")).toBe("MID");
    expect(byId.get("messi_2012")).toBe("ATT");
    expect(byId.get("cr7_2008")).toBe("ATT");
    expect(byId.get("r9_1998")).toBe("ATT");
  });

  it("builds exact RamDirectBatchEdit payloads with canonical keys and mode='set' (hidden ON vs OFF)", () => {
    const messi = LEGEND_BLUEPRINTS.find((b) => b.id === "messi_2012")!;
    const target = { uid: 7458500, dbIndex: 42, refKey: "p_7458500_42" };

    const editsWithHidden = buildLegendRamEdits(target, messi, {
      scalePct: 100,
      targetCa: 198,
      targetPa: 200,
      applyHidden: true,
      applyLanguages: false,
    });
    const editsWithoutHidden = buildLegendRamEdits(target, messi, {
      scalePct: 100,
      targetCa: 198,
      targetPa: 200,
      applyHidden: false,
      applyLanguages: false,
    });

    expect(editsWithHidden.length - editsWithoutHidden.length).toBe(8);

    const namesWithHidden = new Set(editsWithHidden.map((e) => e.name));
    const namesWithoutHidden = new Set(editsWithoutHidden.map((e) => e.name));

    expect(namesWithHidden.has("ca")).toBe(true);
    expect(namesWithHidden.has("pa")).toBe(true);
    expect(namesWithHidden.has("dribbling")).toBe(true);
    expect(namesWithHidden.has("professionalism")).toBe(true);
    expect(namesWithHidden.has("important_matches")).toBe(true);
    expect(namesWithHidden.has("injury_proneness")).toBe(true);

    expect(namesWithoutHidden.has("professionalism")).toBe(false);
    expect(namesWithoutHidden.has("important_matches")).toBe(false);
    expect(namesWithoutHidden.has("injury_proneness")).toBe(false);

    for (const edit of editsWithHidden) {
      expect(edit.mode).toBe("set");
      expect(edit.uid).toBe(7458500);
      expect(edit.refKey).toBe("p_7458500_42");
      expect(edit.sectionGroup).toBe("PlayerAttributeSections");
      expect(CANONICAL_PLAYER_RAM_KEYS.has(edit.name)).toBe(true);
    }

    const caEdit = editsWithHidden.find((e) => e.name === "ca");
    const paEdit = editsWithHidden.find((e) => e.name === "pa");
    expect(caEdit?.value).toBe("198");
    expect(paEdit?.value).toBe("200");
  });

  it("emits verified Goalkeeping RAM keys (without gk_ prefix) for Gianluigi Buffon", () => {
    const buffon = LEGEND_BLUEPRINTS.find((b) => b.id === "buffon_2006")!;
    expect(buffon.isGoalkeeper).toBe(true);

    const edits = buildLegendRamEdits(
      { uid: 1001, refKey: "p_1001" },
      buffon,
      computeDefaultForgeOptions(buffon, 100, { applyHidden: true })
    );

    const byName = new Map(edits.map((e) => [e.name, e]));
    expect(byName.get("reflexes")?.value).toBe("20");
    expect(byName.get("handling")?.value).toBe("19");
    expect(byName.get("one_on_ones")?.value).toBe("20");
    expect(byName.get("command_of_area")?.value).toBe("19");
    expect(byName.get("aerial_reach")?.value).toBe("19");
    expect(byName.get("communication")?.value).toBe("19");
    expect(byName.get("positioning")?.value).toBe("20");
    expect(byName.get("leadership")?.value).toBe("20");
    expect(byName.get("reflexes")?.path).toContain("Thủ môn");

    // Ensure no bogus gk_* names exist
    expect(edits.some((e) => e.name.startsWith("gk_"))).toBe(false);
  });

  it("handles missing refKey with dbIndex fallback and rejects invalid targets cleanly", () => {
    const kdb = LEGEND_BLUEPRINTS.find((b) => b.id === "kdb_2022")!;
    const opts = computeDefaultForgeOptions(kdb, 90, { applyHidden: false });

    const generated = buildLegendRamEdits({ uid: 555, dbIndex: 9, refKey: "" }, kdb, opts);
    expect(generated.length).toBeGreaterThan(10);
    expect(generated[0].refKey).toBe("p_555_9");

    const invalid = buildLegendRamEdits({ uid: 0, refKey: "" }, kdb, opts);
    expect(invalid).toEqual([]);
  });

  it("computes accurate before/after attribute & CA/PA diffs", () => {
    const qh = LEGEND_BLUEPRINTS.find((b) => b.id === "quanghai_2019")!;
    const preview = computeScaledLegendPreview(qh, {
      scalePct: 100,
      targetCa: 152,
      targetPa: 172,
      applyHidden: true,
      applyLanguages: false,
    });

    const diff = computeLegendForgeDiff(preview, {
      ca: 120,
      pa: 150,
      attributes: {
        technique: 13,
        free_kick_taking: 17, // unchanged
        vision: 12,
        injury_proneness: 14, // lowered to 7 -> -7
      },
    });

    expect(diff.caBefore).toBe(120);
    expect(diff.caAfter).toBe(152);
    expect(diff.caDelta).toBe(32);
    expect(diff.paBefore).toBe(150);
    expect(diff.paAfter).toBe(172);
    expect(diff.paDelta).toBe(22);

    const techDiff = diff.attributes.find((a) => a.key === "technique");
    const fkDiff = diff.attributes.find((a) => a.key === "free_kick_taking");
    const injDiff = diff.hidden.find((h) => h.key === "injury_proneness");

    expect(techDiff?.before).toBe(13);
    expect(techDiff?.after).toBe(17);
    expect(techDiff?.delta).toBe(4);
    expect(fkDiff?.delta).toBe(0);
    expect(injDiff?.delta).toBe(-7);

    // 1 unchanged field (free_kick_taking) means changedCount = totalRamEdits - 1
    expect(diff.changedCount).toBe(preview.totalRamEdits - 1);
  });

  it("builds read-only RAM snapshot requests covering CA, PA, attributes, and hidden traits", () => {
    const vvd = LEGEND_BLUEPRINTS.find((b) => b.id === "vandijk_2019")!;
    const readReqs = buildLegendRamReadRequests({ uid: 2020, refKey: "p_2020" }, vvd);
    expect(readReqs.length).toBe(2 + Object.keys(vvd.attributes).length + 8);
    expect(readReqs.every((r) => r.mode === "read")).toBe(true);
    expect(readReqs.some((r) => r.name === "jumping_reach")).toBe(true);
    expect(readReqs.some((r) => r.name === "important_matches")).toBe(true);
  });

  it("matches recommended languages across both English and Vietnamese FM27 RAM language catalogs", () => {
    const viCatalog: RamLanguageEntry[] = [
      { dbIndex: 1, uid: 101, name: "Tiếng Anh", refKey: "lang_101_1" },
      { dbIndex: 2, uid: 102, name: "Tiếng Việt", refKey: "lang_102_2" },
      { dbIndex: 3, uid: 103, name: "Tiếng Pháp", refKey: "lang_103_3" },
      { dbIndex: 4, uid: 104, name: "Tiếng Tây Ban Nha", refKey: "lang_104_4" },
    ];

    const matchedVi = matchRecommendedLanguages(["Vietnamese", "English", "French"], viCatalog);
    expect(matchedVi.map((l) => l.dbIndex)).toEqual([2, 1, 3]);

    const enCatalog: RamLanguageEntry[] = [
      { dbIndex: 10, uid: 201, name: "Spanish", refKey: "lang_201_10" },
      { dbIndex: 11, uid: 202, name: "Catalan", refKey: "lang_202_11" },
      { dbIndex: 12, uid: 203, name: "English", refKey: "lang_203_12" },
    ];
    const matchedEn = matchRecommendedLanguages(["Spanish", "Catalan", "English"], enCatalog);
    expect(matchedEn.map((l) => l.dbIndex)).toEqual([10, 11, 12]);
  });
});
