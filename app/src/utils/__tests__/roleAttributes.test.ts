import { describe, expect, it } from "vitest";
import type { FieldItem } from "../../types";
import {
  FM27_IP_ROLES,
  FM27_OOP_ROLES,
} from "../fm27Roles";
import {
  buildAttrDeltaChanges,
  classifyFieldForRole,
  computeRoleHighlightFit,
  countIrrelevantRoleFields,
  detectPlayerNaturalPositions,
  EDITOR_OOP_ROLE_PROFILES,
  EDITOR_POSITIONS,
  EDITOR_ROLE_PROFILES,
  filterColumnFieldsByRole,
  findRoleProfileForHeroLabel,
  getRoleProfileById,
  getRolesForPosition,
  matchFieldToAttrKey,
  pickBestRoleForPosition,
  rankRolesForPosition,
} from "../roleAttributes";
import { TACTICAL_ROLES, TACTICAL_ROLE_LIST } from "../tacticalFit";
import { TRAIT_ROLES } from "../traitRoles";

function makeField(
  overrides: Partial<FieldItem> & { id?: string; name: string; path?: string; value?: string }
): FieldItem {
  return {
    id: overrides.id ?? overrides.name,
    stableKey: overrides.stableKey ?? overrides.name,
    name: overrides.name,
    group: overrides.group ?? "Attributes",
    path: overrides.path ?? "Chỉ số > Chỉ số chính > Chỉ số chính > Kỹ thuật",
    kind: overrides.kind ?? "number",
    semanticType: overrides.semanticType ?? "attr20",
    value: overrides.value ?? "12",
    displayValue: overrides.displayValue ?? overrides.value ?? "12",
    min: overrides.min ?? 1,
    max: overrides.max ?? 20,
    step: overrides.step ?? 1,
    isReadOnly: overrides.isReadOnly ?? false,
  };
}

const REMOVED_LEGACY_FM24_IP_ROLES = [
  "Sweeper Keeper",
  "Central Defender",
  "Ball-Playing Defender",
  "Ball Playing Defender",
  "Libero",
  "Inverted Wing-Back",
  "Inverted Full-Back",
  "No-Nonsense Full-Back",
  "Complete Wing-Back",
  "Ball-Winning Midfielder",
  "Ball Winning Midfielder",
  "Anchor",
  "Regista",
  "Segundo Volante",
  "Mezzala",
  "Carrilero",
  "Inverted Winger",
  "Defensive Winger",
  "Wide Playmaker",
  "Shadow Striker",
  "Trequartista",
  "Enganche",
  "Raumdeuter",
  "Wide Target Forward",
  "Advanced Forward",
  "Complete Forward",
  "Pressing Forward",
] as const;

describe("roleAttributes — Authentic FM27 IP (40) & OOP (39) Role Catalog", () => {
  it("keeps 1-to-1 parity across fm27Roles, traitRoles, tacticalFit, and roleAttributes with zero legacy FM24 IP roles", () => {
    expect(FM27_IP_ROLES).toHaveLength(40);
    expect(FM27_OOP_ROLES).toHaveLength(39);
    expect(TACTICAL_ROLE_LIST).toHaveLength(40);
    expect(TRAIT_ROLES).toHaveLength(40);

    // Every IP role in fm27Roles exists in TRAIT_ROLES and TACTICAL_ROLES
    const traitIds = new Set(TRAIT_ROLES.map((r) => r.id));
    for (const ip of FM27_IP_ROLES) {
      expect(traitIds.has(ip.id), `Missing ${ip.id} in TRAIT_ROLES`).toBe(true);
      expect(TACTICAL_ROLES[ip.code]?.nameEn).toBe(ip.nameEn);
    }

    // No removed FM24 role name leaks into IP editor profiles or tacticalFit
    const ipEditorNames = new Set(
      EDITOR_ROLE_PROFILES.filter((p) => Boolean(p.fm27RoleId)).map((p) => p.nameEn)
    );
    const tacticalNames = new Set(TACTICAL_ROLE_LIST.map((r) => r.nameEn));
    for (const legacy of REMOVED_LEGACY_FM24_IP_ROLES) {
      expect(ipEditorNames.has(legacy), `Legacy IP role leaked into roleAttributes: ${legacy}`).toBe(false);
      expect(tacticalNames.has(legacy), `Legacy IP role leaked into tacticalFit: ${legacy}`).toBe(false);
    }

    // Sweeper Keeper exists strictly in Out-of-Possession (GK OOP), not In-Possession
    const gkIpRoles = getRolesForPosition("GK", "ip").filter((r) => Boolean(r.fm27RoleId));
    const gkOopRoles = getRolesForPosition("GK", "oop").filter((r) => Boolean(r.fm27RoleId));
    expect(gkIpRoles.map((r) => r.nameEn)).toEqual([
      "Goalkeeper",
      "Ball-Playing Goalkeeper",
      "No-Nonsense Goalkeeper",
    ]);
    expect(gkOopRoles.map((r) => r.nameEn)).toEqual([
      "Goalkeeper",
      "Sweeper Keeper",
      "Line Keeper",
    ]);
  });

  it("defines valid IP & OOP role profiles for every one of the 10 positions", () => {
    expect(EDITOR_POSITIONS).toHaveLength(10);
    for (const phase of ["ip", "oop"] as const) {
      for (const pos of EDITOR_POSITIONS) {
        const roles = getRolesForPosition(pos.code, phase);
        expect(roles.length, `${pos.code} (${phase})`).toBeGreaterThanOrEqual(4);
        for (const r of roles) {
          expect(r.position).toBe(pos.code);
          expect(r.phase).toBe(phase);
          expect(r.keyAttrs.length).toBeGreaterThanOrEqual(4);
          expect(r.preferredAttrs.length).toBeGreaterThanOrEqual(3);
          // Key and preferred attributes should not overlap
          const overlap = r.keyAttrs.filter((k) => r.preferredAttrs.includes(k));
          expect(overlap, `${r.id} key/pref overlap`).toEqual([]);
          // Ensure no duplicate English parenthetical text inside nameVi
          expect(r.nameVi.toLowerCase()).not.toContain(r.nameEn.toLowerCase());
        }
      }
    }
    // 10 overviews + 49 position-role entries across 40 unique IP roles
    expect(EDITOR_ROLE_PROFILES).toHaveLength(59);
    // 10 overviews + 39 unique OOP roles
    expect(EDITOR_OOP_ROLE_PROFILES).toHaveLength(49);
  });

  it("matches ALL 47 live FM27 Vietnamese attribute names accurately", () => {
    const liveViCases: Array<[string, string, string]> = [
      // Technical (14)
      ["Tạt bóng", "Chỉ số > Chỉ số chính > Kỹ thuật", "crossing"],
      ["Rê bóng", "Chỉ số > Chỉ số chính > Kỹ thuật", "dribbling"],
      ["Dứt điểm", "Chỉ số > Chỉ số chính > Kỹ thuật", "finishing"],
      ["Bước một", "Chỉ số > Chỉ số chính > Kỹ thuật", "firstTouch"],
      ["Đánh đầu", "Chỉ số > Chỉ số chính > Kỹ thuật", "heading"],
      ["Sút xa", "Chỉ số > Chỉ số chính > Kỹ thuật", "longShots"],
      ["Kèm người", "Chỉ số > Chỉ số chính > Kỹ thuật", "marking"],
      ["Chuyền bóng", "Chỉ số > Chỉ số chính > Kỹ thuật", "passing"],
      ["Tắc bóng", "Chỉ số > Chỉ số chính > Kỹ thuật", "tackling"],
      ["Kỹ thuật", "Chỉ số > Chỉ số chính > Kỹ thuật", "technique"],
      ["Phạt góc", "Chỉ số > Chỉ số chính > Kỹ thuật > Tình huống cố định", "corners"],
      ["Đá phạt", "Chỉ số > Chỉ số chính > Kỹ thuật > Tình huống cố định", "freeKickTaking"],
      ["Ném biên", "Chỉ số > Chỉ số chính > Kỹ thuật > Tình huống cố định", "longThrows"],
      ["Đá phạt đền", "Chỉ số > Chỉ số chính > Kỹ thuật > Tình huống cố định", "penaltyTaking"],
      // Physical (8)
      ["Tăng tốc", "Chỉ số > Chỉ số chính > Thể chất", "acceleration"],
      ["Linh hoạt", "Chỉ số > Chỉ số chính > Thể chất", "agility"],
      ["Thăng bằng", "Chỉ số > Chỉ số chính > Thể chất", "balance"],
      ["Khả năng bật cao", "Chỉ số > Chỉ số chính > Thể chất", "jumpingReach"],
      ["Thể lực tự nhiên", "Chỉ số > Chỉ số chính > Thể chất", "naturalFitness"],
      ["Tốc độ", "Chỉ số > Chỉ số chính > Thể chất", "pace"],
      ["Thể lực", "Chỉ số > Chỉ số chính > Thể chất", "stamina"],
      ["Sức mạnh", "Chỉ số > Chỉ số chính > Thể chất", "strength"],
      // Mental (14)
      ["Quyết liệt", "Chỉ số > Chỉ số chính > Tinh thần", "aggression"],
      ["Phán đoán", "Chỉ số > Chỉ số chính > Tinh thần", "anticipation"],
      ["Dũng cảm", "Chỉ số > Chỉ số chính > Tinh thần", "bravery"],
      ["Bình tĩnh", "Chỉ số > Chỉ số chính > Tinh thần", "composure"],
      ["Tập trung", "Chỉ số > Chỉ số chính > Tinh thần", "concentration"],
      ["Ra quyết định", "Chỉ số > Chỉ số chính > Tinh thần", "decisions"],
      ["Quyết tâm", "Chỉ số > Chỉ số chính > Tinh thần", "determination"],
      ["Ngẫu hứng", "Chỉ số > Chỉ số chính > Tinh thần", "flair"],
      ["Thủ lĩnh", "Chỉ số > Chỉ số chính > Tinh thần", "leadership"],
      ["Chạy chỗ", "Chỉ số > Chỉ số chính > Tinh thần", "offTheBall"],
      ["Chọn vị trí", "Chỉ số > Chỉ số chính > Tinh thần", "positioning"],
      ["Tinh thần đồng đội", "Chỉ số > Chỉ số chính > Tinh thần", "teamwork"],
      ["Tầm nhìn", "Chỉ số > Chỉ số chính > Tinh thần", "vision"],
      ["Chăm chỉ", "Chỉ số > Chỉ số chính > Tinh thần", "workRate"],
      // Goalkeeping (11 unique + shared Passing & First Touch)
      ["Tầm với trên không", "Chỉ số > Chỉ số chính > Thủ môn", "aerialReach"],
      ["Chỉ huy vòng cấm", "Chỉ số > Chỉ số chính > Thủ môn", "commandOfArea"],
      ["Giao tiếp", "Chỉ số > Chỉ số chính > Thủ môn", "communication"],
      ["Độ lập dị", "Chỉ số > Chỉ số chính > Thủ môn", "eccentricity"],
      ["Bắt bóng", "Chỉ số > Chỉ số chính > Thủ môn", "handling"],
      ["Phát bóng", "Chỉ số > Chỉ số chính > Thủ môn", "kicking"],
      ["Đối mặt", "Chỉ số > Chỉ số chính > Thủ môn", "oneOnOnes"],
      ["Đấm bóng (Xu hướng)", "Chỉ số > Chỉ số chính > Thủ môn", "punching"],
      ["Phản xạ", "Chỉ số > Chỉ số chính > Thủ môn", "reflexes"],
      ["Băng ra (Xu hướng)", "Chỉ số > Chỉ số chính > Thủ môn", "rushingOut"],
      ["Ném bóng", "Chỉ số > Chỉ số chính > Thủ môn", "throwing"],
    ];

    for (const [name, path, expectedKey] of liveViCases) {
      const f = makeField({ name, path });
      expect(matchFieldToAttrKey(f), `Failed to match "${name}"`).toBe(expectedKey);
    }
  });

  it("matches English attribute names and excludes positions, hidden, and staff paths", () => {
    expect(matchFieldToAttrKey(makeField({ name: "Finishing", path: "Attributes > Technical" }))).toBe("finishing");
    expect(matchFieldToAttrKey(makeField({ name: "Off The Ball", path: "Attributes > Mental" }))).toBe("offTheBall");
    expect(matchFieldToAttrKey(makeField({ name: "Rushing Out (Tendency)", path: "Attributes > Goalkeeping" }))).toBe("rushingOut");

    // Must exclude non-playing paths
    expect(matchFieldToAttrKey(makeField({ name: "Chọn vị trí", path: "Chỉ số > Vị trí" }))).toBeNull();
    expect(matchFieldToAttrKey(makeField({ name: "Quyết tâm", path: "Chỉ số > Chỉ số ẩn" }))).toBeNull();
    expect(matchFieldToAttrKey(makeField({ name: "Kỹ thuật", path: "Huấn luyện > Kỹ thuật" }))).toBeNull();
  });

  it("classifies Key vs Preferable vs Neutral attributes for ST (CF), CAM (AP), and GK OOP (SK)", () => {
    const cf = getRoleProfileById("st_cf")!;
    expect(classifyFieldForRole(makeField({ name: "Dứt điểm" }), cf)).toBe("key");
    expect(classifyFieldForRole(makeField({ name: "Chạy chỗ", path: "Chỉ số > Tinh thần" }), cf)).toBe("key");
    expect(classifyFieldForRole(makeField({ name: "Tốc độ", path: "Chỉ số > Thể chất" }), cf)).toBe("preferable");
    expect(classifyFieldForRole(makeField({ name: "Tắc bóng" }), cf)).toBeNull();

    const ap = getRoleProfileById("cam_ap")!;
    expect(classifyFieldForRole(makeField({ name: "Tầm nhìn", path: "Chỉ số > Tinh thần" }), ap)).toBe("key");
    expect(classifyFieldForRole(makeField({ name: "Chuyền bóng" }), ap)).toBe("key");
    expect(classifyFieldForRole(makeField({ name: "Rê bóng" }), ap)).toBe("preferable");
    expect(classifyFieldForRole(makeField({ name: "Kèm người" }), ap)).toBeNull();

    const oopSk = getRoleProfileById("gk_oop_sk")!;
    expect(oopSk.phase).toBe("oop");
    expect(oopSk.nameEn).toBe("Sweeper Keeper");
    expect(classifyFieldForRole(makeField({ name: "Băng ra (Xu hướng)", path: "Chỉ số > Thủ môn" }), oopSk)).toBe("key");
    expect(classifyFieldForRole(makeField({ name: "Phản xạ", path: "Chỉ số > Thủ môn" }), oopSk)).toBe("key");
  });

  it("auto-detects natural and accomplished positions from FM27 live position fields", () => {
    const yoroPositions: FieldItem[] = [
      makeField({ name: "Hậu vệ trung tâm", path: "Chỉ số > Vị trí", value: "20" }),
      makeField({ name: "Hậu vệ phải", path: "Chỉ số > Vị trí", value: "15" }),
      makeField({ name: "DM", path: "Chỉ số > Vị trí", value: "10" }),
      makeField({ name: "Chân phải", path: "Chỉ số > Vị trí", value: "20" }),
      makeField({ name: "Tiền đạo", path: "Chỉ số > Vị trí", value: "1" }),
    ];

    const detected = detectPlayerNaturalPositions(yoroPositions);
    expect(detected).toEqual([
      { code: "CB", rating: 20, tier: "natural" },
      { code: "FB", rating: 15, tier: "natural" },
      { code: "DM", rating: 10, tier: "competent" },
    ]);

    // GK fallback when position fields are absent
    expect(detectPlayerNaturalPositions([], (f) => f.value, true)).toEqual([
      { code: "GK", rating: 20, tier: "natural" },
    ]);
  });

  it("computes live role suitability score & picks best role in both IP and OOP phases", () => {
    const strikerFields: FieldItem[] = [
      makeField({ name: "Dứt điểm", value: "18" }),
      makeField({ name: "Rê bóng", value: "17" }),
      makeField({ name: "Bước một", value: "17" }),
      makeField({ name: "Kỹ thuật", value: "16" }),
      makeField({ name: "Bình tĩnh", path: "Chỉ số > Tinh thần", value: "18" }),
      makeField({ name: "Chạy chỗ", path: "Chỉ số > Tinh thần", value: "18" }),
      makeField({ name: "Tăng tốc", path: "Chỉ số > Thể chất", value: "18" }),
      makeField({ name: "Tốc độ", path: "Chỉ số > Thể chất", value: "17" }),
      makeField({ name: "Phán đoán", path: "Chỉ số > Tinh thần", value: "16" }),
      makeField({ name: "Chuyền bóng", value: "10" }),
      makeField({ name: "Tầm nhìn", path: "Chỉ số > Tinh thần", value: "9" }),
      makeField({ name: "Đánh đầu", value: "8" }),
      makeField({ name: "Sức mạnh", path: "Chỉ số > Thể chất", value: "9" }),
    ];

    const cf = getRoleProfileById("st_cf")!;
    const cfFit = computeRoleHighlightFit(strikerFields, (f) => f.value, cf);
    expect(cfFit.matchedKey).toBe(7);
    expect(cfFit.keyAvg).toBeGreaterThanOrEqual(17);
    expect(cfFit.score).toBeGreaterThanOrEqual(78);

    const chf = getRoleProfileById("st_chf")!;
    const chfFit = computeRoleHighlightFit(strikerFields, (f) => f.value, chf);
    expect(chfFit.matchedKey).toBe(8);
    expect(chfFit.keyAvg).toBeGreaterThanOrEqual(17);
    expect(chfFit.score).toBeGreaterThanOrEqual(80);

    const tf = getRoleProfileById("st_tf")!;
    const tfFit = computeRoleHighlightFit(strikerFields, (f) => f.value, tf);
    expect(chfFit.score).toBeGreaterThan(tfFit.score + 10);

    const bestStIp = pickBestRoleForPosition("ST", strikerFields, (f) => f.value, "ip");
    expect(["st_cf", "st_p", "st_chf"]).toContain(bestStIp.id);
    expect(bestStIp.id).not.toBe("st_tf");

    const bestStOop = pickBestRoleForPosition("ST", strikerFields, (f) => f.value, "oop");
    expect(bestStOop.phase).toBe("oop");
    expect(["st_oop_cocf", "st_oop_socf"]).toContain(bestStOop.id);

    const ranked = rankRolesForPosition("ST", strikerFields, (f) => f.value, "ip");
    expect(ranked.length).toBe(getRolesForPosition("ST", "ip").length);
    expect(ranked[ranked.length - 1].isOverview).toBe(true);
    expect(ranked[0].isBestMatch).toBe(true);
    for (let i = 1; i < ranked.length - 1; i++) {
      expect(ranked[i - 1].fit.score).toBeGreaterThanOrEqual(ranked[i].fit.score);
    }
  });

  it("maps authentic FM27 Hero Top Role labels cleanly to EditorRoleProfiles", () => {
    expect(findRoleProfileForHeroLabel("Centre Forward")?.id).toBe("st_cf");
    expect(findRoleProfileForHeroLabel("Advanced Playmaker", "CAM")?.id).toBe("cam_ap");
    expect(findRoleProfileForHeroLabel("Advanced Playmaker", "CM")?.id).toBe("cm_ap");
    expect(findRoleProfileForHeroLabel("Ball-Playing Centre-Back")?.id).toBe("cb_bpcb");
    expect(findRoleProfileForHeroLabel("Ball-Playing Goalkeeper")?.id).toBe("gk_bpgk");
    expect(findRoleProfileForHeroLabel("Sweeper Keeper")?.id).toBe("gk_oop_sk");
    expect(findRoleProfileForHeroLabel("Unknown Role")).toBeNull();
  });
});

describe("buildAttrDeltaChanges (+1 / -1 batch nudging)", () => {
  it("increments and decrements attributes with strict [min, max] clamping and skips read-only / boundary no-ops", () => {
    const fields: FieldItem[] = [
      makeField({ id: "a", name: "Dứt điểm", value: "14", min: 1, max: 20 }),
      makeField({ id: "b", name: "Rê bóng", value: "20", min: 1, max: 20 }),
      makeField({ id: "c", name: "Tắc bóng", value: "1", min: 1, max: 20 }),
      makeField({ id: "d", name: "Khóa", value: "10", min: 1, max: 20, isReadOnly: true }),
    ];

    const plus1 = buildAttrDeltaChanges(fields, (f) => f.value, 1);
    expect(plus1.map((c) => [c.field.id, c.value])).toEqual([
      ["a", "15"],
      ["c", "2"],
    ]);

    const minus1 = buildAttrDeltaChanges(fields, (f) => f.value, -1);
    expect(minus1.map((c) => [c.field.id, c.value])).toEqual([
      ["a", "13"],
      ["b", "19"],
    ]);

    const drafts: Record<string, string> = { a: "15" };
    const plus2 = buildAttrDeltaChanges(fields, (f) => drafts[f.id] ?? f.value, 1);
    expect(plus2.find((c) => c.field.id === "a")?.value).toBe("16");
  });
});

describe("filterColumnFieldsByRole & countIrrelevantRoleFields (dynamic show/hide)", () => {
  const sampleTechFields: FieldItem[] = [
    makeField({ id: "t1", name: "Tạt bóng" }),
    makeField({ id: "t2", name: "Rê bóng" }),
    makeField({ id: "t3", name: "Dứt điểm" }),
    makeField({ id: "t4", name: "Kèm người" }),
    makeField({ id: "t5", name: "Tắc bóng" }),
    makeField({ id: "t6", name: "Đánh đầu" }),
    makeField({ id: "t7", name: "Bước một" }),
    makeField({ id: "t8", name: "Chuyền bóng" }),
  ];

  it("hides non-key/non-preferable attributes and updates dynamically when switching positions/roles", () => {
    const cf = getRoleProfileById("st_cf")!;
    const cb = getRoleProfileById("cb_cb")!;

    expect(filterColumnFieldsByRole(sampleTechFields, cf, false)).toHaveLength(
      sampleTechFields.length
    );

    const cfVisible = filterColumnFieldsByRole(sampleTechFields, cf, true);
    const cfNames = cfVisible.map((f) => f.name);
    expect(cfNames).toContain("Dứt điểm");
    expect(cfNames).toContain("Rê bóng");
    expect(cfNames).toContain("Bước một");
    expect(cfNames).not.toContain("Kèm người");
    expect(cfNames).not.toContain("Tắc bóng");
    expect(countIrrelevantRoleFields(sampleTechFields, cf)).toBe(
      sampleTechFields.length - cfVisible.length
    );

    const cbVisible = filterColumnFieldsByRole(sampleTechFields, cb, true);
    const cbNames = cbVisible.map((f) => f.name);
    expect(cbNames).toContain("Kèm người");
    expect(cbNames).toContain("Tắc bóng");
    expect(cbNames).toContain("Đánh đầu");
    expect(cbNames).not.toContain("Dứt điểm");
    expect(cbNames).not.toContain("Tạt bóng");
    expect(countIrrelevantRoleFields(sampleTechFields, cb)).toBe(
      sampleTechFields.length - cbVisible.length
    );
  });

  it("returns all fields when role profile is null (highlight muted)", () => {
    expect(filterColumnFieldsByRole(sampleTechFields, null, true)).toHaveLength(
      sampleTechFields.length
    );
    expect(countIrrelevantRoleFields(sampleTechFields, null)).toBe(0);
  });
});
